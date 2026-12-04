import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {mkdtemp, realpath, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createLocalModelRegistryAdapter} from "../../../../adapters/persistence/model";
import {AuthorizeOperationService, createOrganizationAuthorizationPolicy} from "../../../../application/services/security";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {composeServerHost} from "../composeServerHost";

import { UI_CONTROL_VERSION, readUiControlObservation, viewForUiPresentationIntent, type HeadlessHostIncarnationId, type HeadlessWindowRequest } from "../../../../contracts/headless";
import { createOrganizationId } from "../../../../contracts/organization";
import { createWorkspaceId } from "../../../../contracts/workspace";
import { composeManagedBrowserConsent } from "../composeManagedBrowserConsent";
import {createAssetWindowContentsFixture} from "../../../../application/use-cases/asset/tests/asset-window-contents-fixture";
import {designFixture} from "../../../../application/use-cases/system-builder/tests/headless-system-design-preparation.fixture";
import {ReadSystemWindowContentsUseCase} from "../../../../application/use-cases/system-builder/read-system-window-contents.use-case";

const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId;
const workspaceId = createWorkspaceId("fixture-workspace");
const organizationId = createOrganizationId("fixture-org");
const principalId = "fixture-principal";
const binding = {sameCredential(other: unknown) { return binding === other; }};
const browser = {purpose: "browser" as const, organizationId, principalId, registeredClientId: randomUUID(),
  isCurrent: () => true, credentialBinding: binding};
const agent = {purpose: "agent" as const, organizationId, principalId, registeredClientId: randomUUID(),
  isCurrent: () => true, agentSessionId: randomUUID()};
const active = () => true;

test("Managed Asset resolver receives exact lease identity on submit, browser pull and context, and denies late revocation", async () => {
  const intent = {action: "show-asset", assetTarget: {kind: "derived-draft", customizationId: "customization.report", expectedRevision: 3}} as const;
  const seen: {target: unknown; passive: boolean; current: () => boolean}[] = [];
  let revoke: (() => Promise<unknown>) | undefined;
  const service = composeManagedBrowserConsent({hostIncarnationId, authorize: async () => true,
    nativeAssetPresentation: true,
    async resolvePresentation(principal, workspace, actualIntent, mode) {
      assert.equal(principal.organizationId, organizationId); assert.equal(principal.principalId, principalId);
      assert.equal(workspace, workspaceId); assert.deepEqual(actualIntent, intent);
      assert.ok(mode.isCurrent()); seen.push({target: mode.target, passive: mode.passive, current: mode.isCurrent});
      await revoke?.();
      return {title: "Studio", summary: "Saved customization revision 3"};
    }});
  try {
    const registered = await service.register(browser, workspaceId, active); assert.ok(registered?.target);
    const window = registered.target, document = {target: window, proof: registered.proof, identity: browser};
    const requested = await service.execute({version: UI_CONTROL_VERSION, operation: "window.request", input: {
      target: window, taskId: randomUUID(), requestKey: randomUUID()}}, agent, active);
    assert.ok(requested.ok && requested.value.kind === "request");
    const accepted = await service.consent(document, requested.value.request.target, "accept", active); assert.ok(accepted);
    const target = accepted.target; assert.ok(await service.consent(document, target, "ready", active));
    const present = {version: UI_CONTROL_VERSION, operation: "window.present", input: {target, intent, commandId: randomUUID()}} as const;
    const queued = await service.execute(present, agent, active); assert.ok(queued.ok);
    assert.ok((await service.pullPresentation(document, {target, sequence: 1}, active))?.canPublish());
    const read = {version: UI_CONTROL_VERSION, operation: "window.context", input: {target}} as const;
    const pending = service.execute(read, agent, active);
    const challenge = await service.readContextChallenge(document, target, active); assert.ok(challenge?.result);
    assert.equal((await service.publishContext(document, {target, challenge: challenge.result,
      context: {view: "asset", ready: true, dirtyNavigationBlocked: false, selection: intent}}, active))?.result, true);
    const context = await pending; assert.ok(context.ok && context.value.kind === "context");
    assert.deepEqual(seen.map(row => row.passive), [false, true, false, false]);
    for (const row of seen) assert.deepEqual(row.target, target);
    revoke = async () => service.revoke(document, target, active);
    assert.deepEqual(await service.execute({...present, input: {...present.input, commandId: randomUUID()}}, agent, active),
      {ok: false, code: "headless.forbidden"});
    assert.equal(seen[seen.length - 1]?.current(), false);
    assert.equal(service.canPublish(present, queued, agent), false);
    const count = seen.length;
    assert.equal(await service.pullPresentation(document, {target, sequence: 1}, active), undefined);
    assert.equal(seen.length, count);
  } finally {service.close();}
});

async function savedAssetBrowser(nativeAssetPresentation?: boolean) {
  const f = await createAssetWindowContentsFixture();
  const identity = {...browser, organizationId: f.documents.organizationId!, principalId: "fixture.reader"};
  const actor = {...agent, organizationId: identity.organizationId, principalId: identity.principalId};
  let finishRead: (() => Promise<void>) | undefined;
  const service = composeManagedBrowserConsent({hostIncarnationId, nativeAssetPresentation,
    authorize: async () => f.state.allowed,
    resolvePresentation: async () => ({title: "Saved asset"}),
    assetWindowContents: {async execute(selected, authority) {
      const result = await f.owner.execute(selected, authority); await finishRead?.(); return result;
    }},
  });
  const registered = await service.register(identity, f.workspaceA, active); assert.ok(registered?.target);
  const document = {target: registered.target, proof: registered.proof, identity};
  const request = await service.execute({version: UI_CONTROL_VERSION, operation: "window.request", input: {
    target: registered.target, taskId: randomUUID(), requestKey: randomUUID()}}, actor, active);
  assert.ok(request.ok && request.value.kind === "request");
  const accepted = await service.consent(document, request.value.request.target, "accept", active); assert.ok(accepted);
  assert.ok(await service.consent(document, accepted.target, "ready", active));
  return {f, service, document, actor, target: accepted.target, hold(read: () => Promise<void>) {finishRead = read;}};
}

async function savedSystemBrowser(nativeSystemPresentation?: boolean) {
  const f = await designFixture(), identity = {...browser, organizationId: f.organizationId, principalId: "principal.design"};
  const actor = {...agent, organizationId: identity.organizationId, principalId: identity.principalId};
  const state = {allowed: true, reads: 0, finish: undefined as undefined | (() => Promise<void>)};
  const source = new ReadSystemWindowContentsUseCase({organizationId: f.organizationId,
    workspaceAccess: {async authorize() {if (!state.allowed) throw Error("Synthetic private source denial.");}},
    resourceAccess: {async authorize() {}}, readers: {
      async readRecord(...args) {state.reads++; return f.repository.readRecord(...args);},
      async readRevision(...args) {state.reads++; return f.repository.readRevision(...args);},
    }});
  const service = composeManagedBrowserConsent({hostIncarnationId, nativeSystemPresentation,
    authorize: async () => state.allowed, resolvePresentation: async () => ({title: "Saved System"}),
    systemWindowContents: {async execute(selected, authority) {const value = await source.execute(selected, authority); await state.finish?.(); return value;}},
  });
  const registered = await service.register(identity, f.workspaceId, active); assert.ok(registered?.target);
  const document = {target: registered.target, proof: registered.proof, identity};
  const requested = await service.execute({version: UI_CONTROL_VERSION, operation: "window.request", input: {
    target: registered.target, taskId: randomUUID(), requestKey: randomUUID()}}, actor, active);
  assert.ok(requested.ok && requested.value.kind === "request");
  const accepted = await service.consent(document, requested.value.request.target, "accept", active); assert.ok(accepted);
  assert.ok(await service.consent(document, accepted.target, "ready", active));
  const intent = {action: "open-system", systemId: f.revision.systemId, revisionId: f.revision.revisionId} as const, target = accepted.target;
  const commandId = randomUUID(), input = {target, sequence: 1, commandId};
  const submitted = await service.execute({version: UI_CONTROL_VERSION, operation: "window.present", input: {target, commandId, intent}}, actor, active);
  assert.ok(submitted.ok); assert.equal(state.reads, nativeSystemPresentation === true ? 4 : 0); state.reads = 0;
  return {f, state, service, document, actor, intent, target, input, submitted};
}

test("Managed private System body uses the exact authenticated delivered command and original saved source", async () => {
  const x = await savedSystemBrowser(true), {service, document, target, input, state, f} = x;
  const before = JSON.stringify(await f.repository.readRevision(f.workspaceId, f.revision.systemId, f.revision.revisionId));
  try {
    assert.equal(await service.readSystemContents(document, input, active), undefined); assert.equal(state.reads, 0);
    const delivered = await service.pullPresentation(document, {target, sequence: 1}, active); assert.equal(delivered?.result.status, "command");
    for (const invalid of [{...input, systemId: "system.caller"}, {...input, revisionId: "revision.caller"}, {...input, sequence: 2}, {...input, commandId: randomUUID()}])
      assert.equal(await service.readSystemContents(document, invalid, active), undefined);
    assert.equal(await service.readSystemContents({...document, proof: "b".repeat(43)}, input, active), undefined);
    assert.equal(await service.readSystemContents(document, input, () => false), undefined); assert.equal(state.reads, 4, "Pull preparation uses the original saved source too.");
    const read = await service.readSystemContents(document, input, active); assert.ok(read); assert.ok(read.canPublish());
    assert.deepEqual(read.result?.target, x.intent); assert.deepEqual(read.result?.revision, f.revision);
    assert.ok(read.result!.revision.instances.length >= 3); assert.equal(await service.readAssetContents(document, input, active), undefined);
    assert.doesNotMatch(JSON.stringify([x.submitted, delivered]), /PRIVATE existing name|instances|selectedConfiguration/);
    assert.equal(JSON.stringify(await f.repository.readRevision(f.workspaceId, f.revision.systemId, f.revision.revisionId)), before);
    assert.equal(await service.revoke(document, target, active), true); assert.equal(read.canPublish(), false);
    assert.equal(await service.readSystemContents(document, input, active), undefined);
  } finally {service.close();}
});

for (const flag of [undefined, false, "true" as unknown as boolean]) test(`Managed private System connection stays strict/default-off: ${String(flag)}`, async () => {
  const x = await savedSystemBrowser(flag);
  try {
    assert.equal((await x.service.pullPresentation(x.document, {target: x.target, sequence: 1}, active))?.result.status, "command");
    assert.equal(await x.service.readSystemContents(x.document, x.input, active), undefined); assert.equal(x.state.reads, 0);
  } finally {x.service.close();}
});

for (const change of ["policy", "actor", "revoke"] as const) test(`Managed private System reply is withheld after late ${change}`, async () => {
  const x = await savedSystemBrowser(true), entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  try {
    assert.equal((await x.service.pullPresentation(x.document, {target: x.target, sequence: 1}, active))?.result.status, "command");
    x.state.finish = async () => {entered.resolve(); await release.promise;};
    const pending = x.service.readSystemContents(x.document, x.input, active); await entered.promise;
    if (change === "policy") x.state.allowed = false;
    if (change === "actor") Reflect.set(x.document.identity, "principalId", "foreign-principal");
    if (change === "revoke") await x.service.revoke(x.document, x.target, active);
    release.resolve(); assert.equal(await pending, undefined); assert.ok(x.state.reads > 0);
  } finally {release.resolve(); x.service.close();}
});

for (const index of [0, 1, 2, 3, 4, 5, 6]) test(`private Managed saved Asset ${index} uses the original reader and exact delivered command`, async () => {
  const {f, service, document, actor, target} = await savedAssetBrowser(true);
  try {
    const selected = f.targets[index]!;
    const command = {target, commandId: randomUUID(), intent: {action: "show-asset", assetTarget: selected}} as const;
    assert.equal(await service.readAssetContents(document, {...command, sequence: 1}, active), undefined);
    const submitted = await service.execute({version: UI_CONTROL_VERSION, operation: "window.present", input: command}, actor, active);
    assert.ok(submitted.ok && submitted.value.kind === "command");
    const input = {target, sequence: 1, commandId: command.commandId};
    assert.equal(await service.readAssetContents(document, input, active), undefined, "Queued is not delivered.");
    const delivered = await service.pullPresentation(document, {target, sequence: 1}, active);
    assert.equal(delivered?.result.status, "command");
    for (const bad of [{...input, commandId: randomUUID()}, {...input, sequence: 2},
      {...input, target: {...target, workspaceId: f.workspaceB}}, {...input, assetTarget: f.targets[(index + 1) % 7]}]) {
      assert.equal(await service.readAssetContents(document, bad, active), undefined);
    }
    assert.equal(await service.readAssetContents({...document, proof: "b".repeat(43)}, input, active), undefined);
    const read = await service.readAssetContents(document, input, active);
    assert.ok(read); assert.ok(read.canPublish()); assert.deepEqual(read.result?.target, selected);
    assert.deepEqual(read.result, await f.owner.execute(selected, {...f.authority, target}));
    assert.equal(f.state.writes, 0);
    assert.doesNotMatch(JSON.stringify([submitted, delivered]), /original saved report|actual saved overlay/);
    assert.equal(await service.revoke(document, target, active), true);
    assert.equal(read.canPublish(), false);
    assert.equal(await service.readAssetContents(document, input, active), undefined);
  } finally {service.close();}
});

for (const flag of [undefined, false, "true" as unknown as boolean]) test(`Managed native Asset preparation and reads default off: ${String(flag)}`, async () => {
  const {f, service, document, actor, target} = await savedAssetBrowser(flag);
  try {
    const input = {target, commandId: randomUUID(), intent: {action: "show-asset", assetTarget: f.targets[0]!}} as const;
    assert.deepEqual(await service.execute({version: UI_CONTROL_VERSION, operation: "window.present", input}, actor, active),
      {ok: false, code: "headless.forbidden"});
    assert.equal(await service.readAssetContents(document, {target, sequence: 1, commandId: input.commandId}, active), undefined);
    assert.deepEqual(f.state.reads, []);
  } finally {service.close();}
});

test("Managed private contents withhold a completed read after revocation and policy denial", async () => {
  const {f, service, document, actor, target, hold} = await savedAssetBrowser(true);
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  try {
    const commandId = randomUUID(), intent = {action: "show-asset", assetTarget: f.targets[2]!} as const;
    assert.ok((await service.execute({version: UI_CONTROL_VERSION, operation: "window.present", input: {target, commandId, intent}}, actor, active)).ok);
    assert.equal((await service.pullPresentation(document, {target, sequence: 1}, active))?.result.status, "command");
    hold(async () => {entered.resolve(); await release.promise;});
    const waiting = service.readAssetContents(document, {target, sequence: 1, commandId}, active);
    await entered.promise;
    f.state.allowed = false;
    await service.revoke(document, target, active);
    release.resolve();
    assert.equal(await waiting, undefined);
    assert.equal(f.state.writes, 0);
  } finally {release.resolve(); service.close();}
});

test("Managed Root composes exact recorded Model display with fresh ModelRead and separate browser consent", {timeout: 30_000}, async t => {
  const parent = await realpath(tmpdir()), folder = await realpath(await mkdtemp(path.join(parent, "model-window-root-")));
  const documents = createInMemoryStructuredDocumentStore(), partition = documents.forOrganization(organizationId);
  const repositories = createStructuredOrganizationRepositories(documents), at = "2026-11-28T00:00:00.000Z";
  await repositories.organizations.saveOrganization({organizationId, displayName: "Synthetic", status: "active", createdAt: at, updatedAt: at});
  await repositories.memberships.saveMembership({organizationId, principalId, role: "owner", status: "active", createdAt: at, updatedAt: at});
  await createLocalWorkspaceRepository({rootDirectory: folder, documents: partition}).saveWorkspace({workspaceId, organizationId,
    displayName: "Synthetic", status: "active", createdAt: at, updatedAt: at});
  await createLocalModelRegistryAdapter({documents: partition, rootDirectory: folder,
    filePath: path.join(folder, "model-registry/models.json"), discovery: {enabled: false}, now: () => at})
    .registerDownloadedModel({workspaceId, modelRecordId: "model.saved", displayName: "Private model label", provider: "huggingface",
      source: "local", artifactForm: "full-model", localPath: "private/model", taskTags: ["text-generation"]});
  let modelAllowed = false, modelChecks = 0, runtimeStarts = 0;
  const original = AuthorizeOperationService.prototype.execute;
  t.mock.method(AuthorizeOperationService.prototype, "execute", async function(this: AuthorizeOperationService, input: Parameters<AuthorizeOperationService["execute"]>[0]) {
    if (input.requiredScopes.includes("model:read")) {modelChecks++; if (!modelAllowed) throw new Error("Synthetic ModelRead refusal.");}
    return original.call(this, input);
  });
  const placement = createTenantPlacementConfig({mode: "dedicated", organizationId});
  const authorize = new AuthorizeOperationService(createOrganizationAuthorizationPolicy({...repositories, tenantPlacement: placement}),
    {createEventId: randomUUID, now: () => at});
  const host = composeServerHost({env: {NODE_ENV: "test"}, persistence: {documents, organizationDocuments: partition},
    organizationContextProvider: {getCurrentOrganizationContext: () => ({organizationId, principalId})}, organizationAuthorizer: authorize,
    managedSavedState: {authorize, listActiveSystems: async () => []},
    managedHeadlessAgent: {placement, browserObservationAuthorizer: authorize},
    pythonRuntimeEnvironmentPreparer: async () => {runtimeStarts++; throw new Error("Display must not start a runtime.");},
    settings: {localSettingsFilePath: path.join(folder, "settings.json")},
    artifactRepo: {providerCredentialRootDirectory: path.join(folder, "credentials"), huggingFaceTokenConfigFilePath: path.join(folder, "no-token.json")},
    now: () => at, logSink() {},
  });
  try {
    host.registerApi({app: {get() {}, post() {}, patch() {}, delete() {}}, storageRootDirectory: folder, runtimeRootDirectory: path.join(folder, "runtime")});
    await host.waitForAssetFoundation();
    const service = host.getManagedBrowserConsent(); assert.ok(service);
    const document = await service.register(browser, workspaceId, active); assert.ok(document?.target && document.proof);
    const tab = {target: document.target, proof: document.proof, identity: browser};
    const request = await service.execute({version: UI_CONTROL_VERSION, operation: "window.request", input: {
      target: document.target, taskId: randomUUID(), requestKey: randomUUID(),
    }}, agent, active);
    assert.ok(request.ok && request.value.kind === "request");
    const reserved = await service.consent(tab, request.value.request.target, "accept", active); assert.ok(reserved);
    const target = reserved.target, intent = {action: "show-model", modelRecordId: "model.saved", modelUpdatedAt: at} as const;
    const present = {version: UI_CONTROL_VERSION, operation: "window.present", input: {target, intent, commandId: randomUUID()}} as const;
    assert.deepEqual(await service.execute(present, agent, active), {ok: false, code: "headless.forbidden"});
    assert.ok(await service.consent(tab, target, "ready", active));
    assert.deepEqual(await service.execute(present, agent, active), {ok: false, code: "headless.forbidden"});
    assert.ok(modelChecks > 0, "The actual Root must require ModelRead before its recorded reader.");
    modelAllowed = true;
    const queued = await service.execute(present, agent, active); assert.ok(queued.ok && queued.value.kind === "command");
    const delivered = await service.pullPresentation(tab, {target, sequence: 1}, active);
    assert.ok(delivered?.result.status === "command" && delivered.canPublish());
    assert.deepEqual(delivered.result.command.intent, intent);
    assert.equal(delivered.result.detail.title, "Saved model");
    assert.doesNotMatch(JSON.stringify(delivered.result), /private\/model|Private model label/);
    modelAllowed = false;
    const refused = await service.pullPresentation(tab, {target, sequence: 1}, active);
    assert.ok(!refused || refused.result.status !== "command");
    modelAllowed = true;
    assert.deepEqual(await service.execute({...present, input: {...present.input, commandId: randomUUID(),
      intent: {...intent, modelUpdatedAt: "2026-11-27T00:00:00.000Z"}}}, agent, active), {ok: false, code: "headless.forbidden"});
    assert.equal(await service.revoke(tab, target, active), true);
    assert.deepEqual(await service.execute(present, agent, active), {ok: false, code: "headless.forbidden"});
    assert.equal(runtimeStarts, 0);
  } finally {
    await host.closeRuntimeDatabases();
    const target = await realpath(folder); assert.equal(target, folder); assert.equal(path.dirname(target), parent);
    await rm(target, {recursive: true, force: true});
  }
});

test("only observations use the passive workspace authorizer and its denial retires the document", async () => {
  let normalReads = 0;
  let passiveReads = 0;
  let observePermitted = true;
  const service = composeManagedBrowserConsent({hostIncarnationId, async authorize() {normalReads++; return true;},
    async authorizeObservation() {passiveReads++; return observePermitted;}});
  try {
    const registered = await service.register(browser, workspaceId, active);
    assert.ok(registered?.target);
    const document = {...registered, identity:browser};
    assert.deepEqual(await service.observe(document, active), {status:"ready"});
    assert.deepEqual([normalReads, passiveReads], [1,1]);
    const request = {version:UI_CONTROL_VERSION, operation:"window.request",
      input:{target:registered.target,taskId:randomUUID(),requestKey:randomUUID()}} as const;
    const result = await service.execute(request, agent, active);
    assert.ok(result.ok && result.value.kind === "request");
    assert.ok(await service.consent(document, result.value.request.target, "accept", active));
    assert.ok(normalReads > 1);
    assert.equal(passiveReads, 1);
    observePermitted = false;
    assert.deepEqual(await service.observe(document, active), {status:"unavailable"});
    assert.equal(passiveReads, 2);
    assert.equal(await service.consent(document, result.value.request.target, "accept", active), undefined);
  } finally {service.close();}
});

for (const kind of ["saved", "query", "model"] as const) test(`only the active managed lease receives ${kind} presentation and fresh minimal context`, async () => {
  const intent = kind === "model" ? {action: "show-model", modelRecordId: "model.saved", modelUpdatedAt: "2026-11-28T00:00:00.000Z"} as const :
    kind === "query" ? {action: "show-context-query", taskId: randomUUID()} as const : {action:"open-system", systemId:"fixture.saved", revisionId:"revision-1"} as const;
  let resourceAllowed = true;
  const resourcePolicyModes: boolean[] = [];
  let now = 0;
  const service = composeManagedBrowserConsent({hostIncarnationId, authorize:async () => true, now:() => now,
    async resolvePresentation(principal, workspace, input, {passive}) {
      assert.equal(principal.organizationId, organizationId);
      assert.equal(principal.principalId, principalId);
      assert.equal(workspace, workspaceId);
      resourcePolicyModes.push(passive);
      return resourceAllowed && JSON.stringify(input) === JSON.stringify(intent) ? {title:"Saved metadata"} : undefined;
    }});
  try {
    const registered = await service.register(browser, workspaceId, active);
    const foreign = await service.register(browser, workspaceId, active);
    assert.ok(registered?.target && foreign?.target);
    const tab = {...registered, identity:browser};
    const request = await service.execute({version:UI_CONTROL_VERSION, operation:"window.request", input:{target:registered.target,
      taskId:randomUUID(),requestKey:randomUUID()}}, agent, active);
    assert.ok(request.ok && request.value.kind === "request");
    const reserved = await service.consent(tab, request.value.request.target,"accept",active);
    assert.ok(reserved);
    const {target} = reserved;
    const present = {version:UI_CONTROL_VERSION,operation:"window.present",input:{target,intent,commandId:randomUUID()}} as const;
    assert.deepEqual(await service.execute(present,agent,active),{ok:false,code:"headless.forbidden"});
    assert.ok(await service.consent(tab,target,"ready",active));
    const queued = await service.execute(present,agent,active);
    assert.ok(queued.ok && queued.value.kind === "command" && queued.value.receipt.status === "accepted");
    assert.equal(service.canPublish(present,queued,agent),true);
    const pull = {target,sequence:1};
    assert.equal(await service.pullPresentation({...foreign,identity:browser},pull,active),undefined);
    const delivered = await service.pullPresentation(tab,pull,active);
    assert.ok(delivered?.result.status === "command" && delivered.result.detail.title === "Saved metadata");
    assert.equal(delivered.canPublish(), true);
    const repeated = await service.pullPresentation(tab, pull, active);
    assert.ok(repeated?.canPublish());
    assert.deepEqual(resourcePolicyModes,[false,true,true]);
    now = 5_001;
    const unconfirmed = await service.pullPresentation(tab, pull, active);
    assert.ok(unconfirmed?.result.status === "terminal" && unconfirmed.result.receipt.status === "unconfirmed");
    assert.equal(unconfirmed.canPublish(), true);
    assert.equal((await service.acknowledgePresentation(tab,{target,receipt:{...queued.value.receipt,status:"applied"}},active))?.result,true);
    assert.equal(delivered.canPublish(), false);
    assert.equal(unconfirmed.canPublish(), false);
    const confirmed = await service.pullPresentation(tab, pull, active);
    assert.ok(confirmed?.result.status === "terminal" && confirmed.result.receipt.status === "applied");
    assert.equal(confirmed.canPublish(), true);
    const read = {version:UI_CONTROL_VERSION,operation:"window.context",input:{target}} as const;
    const openContext = service.execute(read,agent,active);
    const challengeResponse = await service.readContextChallenge(tab,target,active);
    const challenge = challengeResponse?.result;
    assert.ok(challenge && challengeResponse.canPublish());
    const context = {view:viewForUiPresentationIntent(intent),ready:true,dirtyNavigationBlocked:false,selection:intent};
    assert.equal((await service.publishContext(tab,{target,challenge,context},active))?.result,true);
    assert.equal(challengeResponse.canPublish(), false);
    const response = await openContext;
    assert.deepEqual(response,{ok:true,value:{kind:"context",context}});
    assert.equal(service.canPublish(read,response,agent),true);
    if (kind !== "saved") {
      resourceAllowed = false;
      const deniedRead = service.execute(read, agent, active);
      const deniedChallenge = await service.readContextChallenge(tab, target, active);
      assert.ok(deniedChallenge?.result);
      assert.equal((await service.publishContext(tab, {target, challenge: deniedChallenge.result, context}, active))?.result, true);
      assert.deepEqual(await deniedRead, {ok: false, code: "headless.forbidden"}, "Resource policy withdrawal must deny fresh query context after an earlier successful display.");
      resourceAllowed = true;
    }

    const pending = service.execute(read,agent,active);
    const pendingChallenge = await service.readContextChallenge(tab,target,active);
    assert.ok(pendingChallenge?.result && pendingChallenge.canPublish());
    assert.equal(await service.revoke(tab,target,active),true);
    assert.equal(pendingChallenge.canPublish(), false);
    assert.deepEqual(await pending,{ok:false,code:"headless.unavailable"});
    assert.equal(service.canPublish(read,response,agent),false);
    assert.equal(await service.pullPresentation(tab,pull,active),undefined);

    const replacement = await service.execute({version:UI_CONTROL_VERSION, operation:"window.request",
      input:{target:registered.target, taskId:randomUUID(), requestKey:randomUUID()}}, agent, active);
    assert.ok(replacement.ok && replacement.value.kind === "request");
    const next = await service.consent(tab, replacement.value.request.target, "accept", active);
    assert.ok(next && await service.consent(tab, next.target, "ready", active));
    const nextCommand = {...present, input:{target:next.target, intent, commandId:randomUUID()}};
    const nextReceipt = await service.execute(nextCommand, agent, active);
    assert.ok(nextReceipt.ok && nextReceipt.value.kind === "command");
    const nextRead = service.execute({...read, input:{target:next.target}}, agent, active);
    const nextChallenge = (await service.readContextChallenge(tab, next.target, active))?.result;
    assert.ok(nextChallenge);
    assert.equal(await service.revoke(tab, request.value.request.target, active), true);
    const nextDelivery = await service.pullPresentation(tab, {target:next.target, sequence:1}, active);
    assert.ok(nextDelivery?.result.status === "command" && nextDelivery.result.command.commandId === nextCommand.input.commandId);
    assert.equal((await service.publishContext(tab, {target:next.target, challenge:nextChallenge, context}, active))?.result, true);
    assert.deepEqual(await nextRead, {ok:true,value:{kind:"context",context}});
  } finally {service.close();}
});

test("the agent requests, the exact browser consents and confirms readiness, and revoke returns to manual", async () => {
  const service = composeManagedBrowserConsent({hostIncarnationId, async authorize(principal, id) {
    return principal.organizationId === organizationId && id === workspaceId;
  }});
  try {
    const a = await service.register(browser, workspaceId, active);
    const b = await service.register(browser, workspaceId, active);
    assert.ok(a?.target && b?.target);
    const tabA = {...a, identity: browser};
    const tabB = {...b, identity: browser};
    const list = {version: UI_CONTROL_VERSION, operation: "window.list", input: {hostIncarnationId, workspaceId}} as const;
    assert.deepEqual(await service.execute(list, agent, active), {ok: true, value: {kind: "windows", windows: [a.target, b.target]}});
    assert.deepEqual(await service.execute(list, {...agent, principalId: "different-user"}, active), {ok: true, value: {kind: "windows", windows: []}});
    assert.deepEqual(await service.execute(list, {...agent, organizationId: createOrganizationId("other-org")}, active), {ok: false, code: "headless.forbidden"});
    const request = {version: UI_CONTROL_VERSION, operation: "window.request",
      input: {target: a.target, taskId: randomUUID(), requestKey: randomUUID()}} as const;
    const requested = await service.execute(request, agent, active);
    assert.ok(requested.ok && requested.value.kind === "request");
    const pending = requested.value.request;
    const status = {version: UI_CONTROL_VERSION, operation: "window.status", input: {target: pending.target}} as const;
    assert.equal(pending.status, "pending");
    assert.deepEqual(readUiControlObservation(await service.observe(tabA, active)), {status: "ready", request: pending});
    assert.deepEqual(await service.observe(tabB, active), {status: "ready"});
    assert.equal(await service.consent(tabB, pending.target, "accept", active), undefined);
    assert.equal(await service.consent(tabA, pending.target, "ready", active), undefined);
    const accepted = await service.consent(tabA, pending.target, "accept", active);
    assert.ok(accepted);
    const waiting = await service.execute(status, agent, active);
    assert.ok(waiting.ok && waiting.value.kind === "request" && waiting.value.request.status === "awaiting-readiness" && !waiting.value.lease);
    assert.deepEqual(await service.execute(status, {...agent, agentSessionId: randomUUID()}, active), {ok: false, code: "headless.forbidden"});
    const ready = await service.consent(tabA, accepted.target, "ready", active);
    assert.ok(ready && ready.remainingMs <= 15_000);
    const live = await service.execute(status, agent, active);
    assert.ok(live.ok && live.value.kind === "request" && live.value.request.status === "active");
    assert.deepEqual(live.value.lease, ready.target);
    assert.equal(service.canPublish(status, live, agent), true);
    for (const descriptor of [{agentSessionId: randomUUID()}, {taskId: randomUUID()}, {expiresAt: live.value.request.expiresAt + 5}]) {
      assert.equal(service.canPublish(status, {ok:true, value:{...live.value, request:{...live.value.request, ...descriptor}}}, agent), false);
    }
    assert.equal(service.canPublish(status, {ok:true, value:{kind:"request", request:live.value.request, lease:{...ready.target, leaseId:randomUUID()}}}, agent), false);
    assert.equal(service.canPublish(status, {ok:true, value:{kind:"request", request:live.value.request, lease:{...ready.target, generation:ready.target.generation + 1}}}, agent), false);
    assert.equal(service.canPublish(status, {ok:true, value:{kind:"request", request:live.value.request}}, agent), false);
    assert.equal(await service.revoke(tabB, ready.target, active), false);
    assert.equal(await service.revoke(tabA, {...ready.target, generation: ready.target.generation + 1}, active), false);
    assert.equal(await service.revoke(tabA, ready.target, active), true);
    assert.equal(service.canPublish(status, live, agent), false);
    assert.deepEqual(await service.execute(status, agent, active), {ok: true, value: {kind: "ended"}});
    assert.deepEqual(await service.execute(request, agent, active), {ok: true, value: {kind: "ended"}});
    assert.deepEqual(await service.observe(tabA, active), {status: "ready"});
    assert.equal(service.disconnect(tabA), true);
    assert.deepEqual(await service.execute(list, agent, active), {ok: true, value: {kind: "windows", windows: [b.target]}});
  } finally { service.close(); }
});

test("retired transports cannot create a prompt or consent after a held application policy check", async () => {
  let authorityReads = 0;
  let holdAt = 0;
  let entered = Promise.withResolvers<void>();
  let release = Promise.withResolvers<void>();
  let requestIsCurrent = true;
  const service = composeManagedBrowserConsent({hostIncarnationId, async authorize() {
    if (++authorityReads === holdAt) {entered.resolve(); await release.promise;}
    return true;
  }});
  const current = () => requestIsCurrent;
  try {
    const a = await service.register(browser, workspaceId, active);
    assert.ok(a?.target);
    const tab = {...a, identity: browser};
    const request: HeadlessWindowRequest = {version: UI_CONTROL_VERSION, operation: "window.request",
      input: {target: a.target, taskId: randomUUID(), requestKey: randomUUID()}};
    holdAt = authorityReads + 2;
    const staleRequest = service.execute(request, agent, current);
    await entered.promise;
    requestIsCurrent = false;
    release.resolve();
    assert.deepEqual(await staleRequest, {ok: false, code: "headless.forbidden"});
    assert.deepEqual(await service.observe(tab, active), {status: "ready"});

    requestIsCurrent = true;
    const requested = await service.execute(request, agent, current);
    assert.ok(requested.ok && requested.value.kind === "request");
    const {target} = requested.value.request;
    holdAt = authorityReads + 2;
    entered = Promise.withResolvers<void>();
    release = Promise.withResolvers<void>();
    const staleConsent = service.consent(tab, target, "accept", current);
    await entered.promise;
    requestIsCurrent = false;
    release.resolve();
    assert.equal(await staleConsent, undefined);
    const state = await service.observe(tab, active);
    assert.ok(state.status === "ready" && state.request?.status === "pending");
    assert.equal(service.disconnect(tab), true);
    assert.equal(await service.consent(tab, target, "accept", active), undefined);
  } finally { release.resolve(); service.close(); }
});

test("a retired observe cannot renew a document, and a retired status denial cannot end an active consent", async () => {
  let time = 5_000;
  let policyReads = 0;
  let holdAt = 0;
  let current = true;
  let resultWhenHeld = true;
  let entered = Promise.withResolvers<void>();
  let release = Promise.withResolvers<void>();
  const service = composeManagedBrowserConsent({hostIncarnationId, now: () => time, async authorize() {
    if (++policyReads !== holdAt) return true;
    entered.resolve();
    await release.promise;
    return resultWhenHeld;
  }});
  try {
    const first = await service.register(browser, workspaceId, active);
    assert.ok(first?.target);
    time += 11_000;
    holdAt = policyReads + 1;
    const observe = service.observe({...first, identity: browser}, () => current);
    await entered.promise;
    current = false;
    release.resolve();
    assert.equal((await observe).status, "unavailable");
    time += 1_000;
    const list = {version: UI_CONTROL_VERSION, operation: "window.list", input: {hostIncarnationId, workspaceId}} as const;
    assert.deepEqual(await service.execute(list, agent, active), {ok: true, value: {kind: "windows", windows: []}});

    current = true;
    const second = await service.register(browser, workspaceId, active);
    assert.ok(second?.target);
    const document = {...second, identity: browser};
    const requested = await service.execute({version: UI_CONTROL_VERSION, operation: "window.request",
      input: {target: second.target, taskId: randomUUID(), requestKey: randomUUID()}}, agent, active);
    assert.ok(requested.ok && requested.value.kind === "request");
    const accepted = await service.consent(document, requested.value.request.target, "accept", active);
    assert.ok(accepted);
    assert.ok(await service.consent(document, accepted.target, "ready", active));
    const status = {version: UI_CONTROL_VERSION, operation: "window.status", input: {target: requested.value.request.target}} as const;
    entered = Promise.withResolvers<void>();
    release = Promise.withResolvers<void>();
    holdAt = policyReads + 2;
    resultWhenHeld = false;
    const pendingStatus = service.execute(status, agent, () => current);
    await entered.promise;
    current = false;
    release.resolve();
    assert.deepEqual(await pendingStatus, {ok: false, code: "headless.forbidden"});
    const stillActive = await service.execute(status, agent, active);
    assert.ok(stillActive.ok && stillActive.value.kind === "request" && stillActive.value.request.status === "active");
  } finally { release.resolve(); service.close(); }
});
