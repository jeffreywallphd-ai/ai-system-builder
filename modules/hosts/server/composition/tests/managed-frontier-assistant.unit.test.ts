import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {HeadlessHostIncarnationId} from "../../../../contracts/headless";
import {FRONTIER_ASSISTANT_VERSION as version, createFrontierAssistantRequest, readAssistantOwnedTask, type FrontierAssistantCommand} from "../../../../contracts/frontier-assistant";
import type {InAppAssistantCaller, InAppAssistantPreparedSource, InAppAssistantSourceFactory} from "../../../../application/ports/frontier-assistant";
import type {VerifiedOidcCredentialBinding} from "../../../../adapters/security/oidc/createOidcBearerTokenVerifierAdapter";
import type {FrontierAssistantApiDocumentControl} from "../../../../adapters/transport/api-express/frontier-assistant/registerFrontierAssistantApiRoutes";
import type {ManagedHeadlessBrowserIdentity} from "../../security/resolveManagedHeadlessClientPolicy";
import {composeManagedFrontierAssistant} from "../composeManagedFrontierAssistant";

function credential(): VerifiedOidcCredentialBinding {
  const own = Object.freeze({sameCredential(other: VerifiedOidcCredentialBinding) {return other === own;}});
  return own;
}
function fixture(options: {alias?: boolean; uncertain?: boolean; tasks?: boolean} = {}) {
  const organizationId = createOrganizationId("managed-assistant"), workspaceId = createWorkspaceId("managed-assistant"),
    hostIncarnationId = randomUUID() as HeadlessHostIncarnationId;
  const state = {open: true, browser: true, allowed: true, physical: true, prepares: 0, stops: 0, submits: 0,
    onPolicy: async () => {}, onObserve: async () => {}, taskReads: 0, taskControls: 0};
  const taskId = randomUUID();
  const card = () => {
    const value = readAssistantOwnedTask({id: taskId, revision: state.physical ? 2 : 1, family: "model-training", state: state.physical ? "failed" : "running",
      percent: 25, sourceStatus: "current", canStop: !state.physical, stopState: "not-requested", settlement: state.physical ? "confirmed" : "not-confirmed",
      retry: state.physical ? "new-plan-required" : "unavailable", review: null, plan: {fingerprint: "a".repeat(64), step: 1}});
    assert.ok(value); return value;
  };
  const sources: InAppAssistantPreparedSource[] = [];
  const factory: InAppAssistantSourceFactory = {async prepare() {state.prepares++;
    if (options.alias && sources[0]) return {kind: "prepared", source: sources[0]};
    const source: InAppAssistantPreparedSource = {selection: {provider: "openai", modelId: "synthetic/model"},
      async submit() {state.submits++; return options.uncertain ? {kind: "unconfirmed", code: "assistant.unavailable"} : {kind: "message", text: "Synthetic public reply."};},
      stop() {state.stops++;}, async observeOriginalSettlement() {await state.onObserve(); return state.physical;}, isPublicText: () => true,
      async decide() {return {kind: "not-dispatched"};},
      ...(options.tasks ? {async readTasks() {state.taskReads++; return {kind: "observed" as const, tasks: [card()]};},
        async controlTask() {state.taskControls++; return {kind: "observed" as const, tasks: [card()]};}} : {})};
    sources.push(source); return {kind: "prepared", source};
  }};
  const owner = composeManagedFrontierAssistant({hostIncarnationId, workspaces: {async readWorkspace(id) {
    return {workspaceId: id, organizationId, displayName: "Synthetic workspace", status: "active",
      createdAt: "2026-12-10T00:00:00Z", updatedAt: "2026-12-10T00:00:00Z"};}},
    authorization: {async authorizeWorkspaceOperation() {await state.onPolicy(); if (!state.allowed) throw new Error("Synthetic denied policy.");}},
    factory, isOpen: () => state.open});
  const browser: ManagedHeadlessBrowserIdentity = Object.freeze({purpose: "browser", organizationId,
    principalId: "synthetic-operator", registeredClientId: randomUUID(), credentialBinding: credential(), isCurrent: () => state.browser});
  const control = (kind: FrontierAssistantApiDocumentControl["kind"], proof?: string) => {
    const delivery = {current: true, published: undefined as string | undefined};
    const frame: FrontierAssistantApiDocumentControl = Object.freeze({kind, proof, isCurrent: () => delivery.current,
      publishProof(value: string) {if (!delivery.current || delivery.published) return false; delivery.published = value; return true;}});
    return {delivery, frame};
  };
  const execute = (caller: InAppAssistantCaller, command: Record<string, unknown>) => owner.port.execute(createFrontierAssistantRequest(
    {version, workspaceId, ...command} as FrontierAssistantCommand, randomUUID()), caller);
  async function open() {
    const entry = control("open"), caller = await owner.resolveCaller(browser, workspaceId, entry.frame); assert.ok(caller);
    const result = await execute(caller, {kind: "open"}); assert.ok(result.ok); assert.ok(entry.delivery.published);
    return {...entry, caller, proof: entry.delivery.published, sessionId: result.value.sessionId};
  }
  return {owner, browser, organizationId, workspaceId, state, control, execute, open, taskId};
}

test("Managed task delivery retains the presented original proof after Stop and native completion", async t => {
  const f = fixture({tasks: true}); t.after(() => f.owner.port.close()); f.state.physical = false;
  const chat = await f.open();
  assert.equal((await f.execute(chat.caller, {kind: "read", sessionId: chat.sessionId})).ok, true);
  assert.equal((await f.execute(chat.caller, {kind: "stop", sessionId: chat.sessionId})).ok, true);
  f.state.physical = true;
  const delivery = f.control("task", chat.proof), caller = await f.owner.resolveCaller(f.browser, f.workspaceId, delivery.frame);
  assert.ok(caller); assert.equal(caller.key, chat.caller.key); assert.equal(f.state.prepares, 1);
  const result = await f.execute(caller, {kind: "task", sessionId: chat.sessionId,
    control: {taskId: f.taskId, expectedTaskRevision: 1, action: "read"}});
  assert.ok(result.ok); assert.equal(result.value.tasks?.[0].retry, "new-plan-required"); assert.equal(f.state.taskControls, 1);
  assert.equal(await f.owner.resolveCaller(f.browser, f.workspaceId, f.control("task").frame), undefined);
  assert.equal(await f.owner.resolveCaller(f.browser, f.workspaceId, f.control("task", "f".repeat(43)).frame), undefined);
  const before = f.state.taskControls; f.state.allowed = false;
  assert.equal((await f.execute(caller, {kind: "task", sessionId: chat.sessionId,
    control: {taskId: f.taskId, expectedTaskRevision: 2, action: "read"}})).ok, false);
  assert.equal(f.state.taskControls, before); f.state.allowed = true;
  const nextCaller = await f.owner.resolveCaller(f.browser, f.workspaceId, f.control("open", chat.proof).frame); assert.ok(nextCaller);
  const next = await f.execute(nextCaller, {kind: "open"}); assert.ok(next.ok);
  assert.notEqual(next.value.sessionId, chat.sessionId); assert.equal(f.state.prepares, 2);
});

function wait() {let release!: () => void; const promise = new Promise<void>(done => {release = done;}); return {promise, release};}

test("a frozen browser record cannot hide replacement of its mutable credential child", async t => {
  const f=fixture();t.after(()=>f.owner.port.close());
  const binding={sameCredential(other:object){return other===binding;}},browser=Object.freeze({...f.browser,credentialBinding:binding});
  const opening=f.control("open"),caller=await f.owner.resolveCaller(browser,f.workspaceId,opening.frame);assert.ok(caller);
  const opened=await f.execute(caller,{kind:"open"});assert.ok(opened.ok);assert.ok(opening.delivery.published);
  assert.equal(caller.isCurrent(),true);Object.defineProperty(binding,"sameCredential",{value:()=>true});
  assert.equal(caller.isCurrent(),false);
  assert.equal(await f.owner.resolveCaller(browser,f.workspaceId,f.control("read",opening.delivery.published).frame),undefined);
});
for (const held of ["policy", "physical"] as const) test(`Managed stopped history survives denied fresh Open after held ${held} check`, async t => {
  const f = fixture(); t.after(() => f.owner.port.close()); const chat = await f.open();
  await f.execute(chat.caller, {kind: "stop", sessionId: chat.sessionId});
  const entered = wait(), finish = wait(), hold = async () => {entered.release(); await finish.promise;};
  if (held === "policy") f.state.onPolicy = hold; else f.state.onObserve = hold;
  const fresh = f.owner.resolveCaller(f.browser, f.workspaceId, f.control("open").frame);
  await entered.promise; f.state.allowed = false; finish.release(); assert.equal(await fresh, undefined);
  f.state.allowed = true; f.state.onPolicy = f.state.onObserve = async () => {};
  const same = await f.owner.resolveCaller(f.browser, f.workspaceId, f.control("read", chat.proof).frame);
  assert.ok(same); assert.equal(same.key, chat.caller.key); assert.equal(f.state.prepares, 1);
});
for (const reentry of ["read", "new-session"] as const) test(`Managed reclaim cannot borrow proof across original ${reentry} reentry`, async t => {
  const f = fixture(); t.after(() => f.owner.port.close()); const chat = await f.open();
  await f.execute(chat.caller, {kind: "stop", sessionId: chat.sessionId}); let once = false;
  f.state.onPolicy = async () => {
    if (once) return; once = true;
    const caller = await f.owner.resolveCaller(f.browser, f.workspaceId, f.control(reentry === "read" ? "read" : "open", chat.proof).frame); assert.ok(caller);
    if (reentry === "read") assert.equal((await f.execute(caller, {kind: "read", sessionId: chat.sessionId})).ok, true);
    else {const next = await f.execute(caller, {kind: "open"}); assert.ok(next.ok); assert.notEqual(next.value.sessionId, chat.sessionId);
      f.state.physical = false; assert.equal((await f.execute(caller, {kind: "stop", sessionId: next.value.sessionId})).ok, true);}
  };
  assert.ok(await f.owner.resolveCaller(f.browser, f.workspaceId, f.control("open").frame));
  f.state.onPolicy = async () => {};
  const same = await f.owner.resolveCaller(f.browser, f.workspaceId, f.control("read", chat.proof).frame);
  assert.ok(same); assert.equal(same.key, chat.caller.key); assert.equal(f.state.prepares, reentry === "read" ? 1 : 2);
  if (reentry === "new-session") assert.equal(await f.owner.port.observeOriginalSettlement(), false);
});

test("Managed documents require original credential and private proof, not chat or client IDs", async t => {
  const f = fixture(); t.after(() => f.owner.port.close()); const first = await f.open();
  const read = f.control("read", first.proof);
  assert.ok(await f.owner.resolveCaller(f.browser, f.workspaceId, read.frame));
  assert.equal(await f.owner.resolveCaller(f.browser, f.workspaceId, f.control("read").frame), undefined);
  for (const other of [{...f.browser, credentialBinding: credential()}, {...f.browser, registeredClientId: randomUUID()},
    {...f.browser, principalId: "another-operator"}, {...f.browser, organizationId: createOrganizationId("other-org")},
    {...f.browser, purpose: "agent"}] as ManagedHeadlessBrowserIdentity[])
    assert.equal(await f.owner.resolveCaller(other, f.workspaceId, read.frame), undefined);
  assert.equal(await f.owner.resolveCaller(f.browser, createWorkspaceId("other-workspace"), read.frame), undefined);
  assert.equal(await f.owner.resolveCaller(f.browser, f.workspaceId, f.control("read", "x".repeat(43)).frame), undefined);
  assert.equal(f.state.prepares, 1);
  assert.equal(f.owner.containsProtectedContent("prefix" + first.proof + "suffix"), true);
  assert.equal(f.owner.containsProtectedContent("Synthetic ordinary text."), false);
});

test("a trusted current decision delivery is separate from background business authority", async t => {
  const f = fixture(); t.after(() => f.owner.port.close()); const first = await f.open(); first.delivery.current = false;
  assert.equal(first.caller.isCurrent(), true); assert.equal(await first.caller.authorize("decide"), false);
  const decision = f.control("decide", first.proof);
  const deciding = await f.owner.resolveCaller(f.browser, f.workspaceId, decision.frame); assert.ok(deciding);
  assert.equal(await deciding.authorize("decide"), true);
  decision.delivery.current = false;
  assert.equal(await deciding.authorize("decide"), false);
  assert.equal(first.caller.isCurrent(), true); assert.equal(f.state.stops, 0);
});

test("revoked stored permission and expired original browser authority deny publication", async t => {
  const f = fixture(); t.after(() => f.owner.port.close()); const first = await f.open();
  f.state.allowed = false;
  assert.equal((await f.execute(first.caller, {kind: "read", sessionId: first.sessionId})).ok, false);
  assert.equal(await f.owner.resolveCaller(f.browser, f.workspaceId, f.control("read", first.proof).frame), undefined);
  f.state.allowed = true; f.state.browser = false;
  assert.equal(first.caller.isCurrent(), false);
  assert.equal(await f.owner.resolveCaller(f.browser, f.workspaceId, f.control("open").frame), undefined);
});

test("Stop keeps original unknown work readable and occupied; known closure permits only a fresh document", async t => {
  const f = fixture({uncertain: true}); t.after(() => f.owner.port.close()); f.state.physical = false;
  const chats = [];
  for (let n = 0; n < 8; n++) {
    const chat = await f.open(); chats.push(chat);
    await f.execute(chat.caller, {kind: "submit", sessionId: chat.sessionId, turnId: randomUUID(), text: "Bounded synthetic task."});
    await new Promise<void>(done => setImmediate(done));
    await f.execute(chat.caller, {kind: "stop", sessionId: chat.sessionId});
  }
  const first = chats[0];
  const retained = await f.owner.resolveCaller(f.browser, f.workspaceId, f.control("read", first.proof).frame); assert.ok(retained);
  assert.equal(retained.key, first.caller.key);
  assert.equal(await f.owner.resolveCaller(f.browser, f.workspaceId, f.control("open").frame), undefined);
  assert.equal(await f.owner.port.observeOriginalSettlement(), false);
  f.state.physical = true;
  const next = await f.open(); assert.notEqual(next.caller.key, first.caller.key);
  assert.equal(await f.owner.resolveCaller(f.browser, f.workspaceId, f.control("read", first.proof).frame), undefined);
  assert.equal((await f.execute(next.caller, {kind: "read", sessionId: first.sessionId})).ok, false);
});

test("a cached original source cannot move between authenticated browser documents", async t => {
  const f = fixture({alias: true}); t.after(() => f.owner.port.close()); await f.open();
  const frame = f.control("open"), caller = await f.owner.resolveCaller(f.browser, f.workspaceId, frame.frame); assert.ok(caller);
  assert.equal((await f.execute(caller, {kind: "open"})).ok, false);
  assert.equal(f.state.stops, 0);
});

test("withdrawal during document authorization cannot issue proof or late authority", async t => {
  const f = fixture(); t.after(() => f.owner.port.close()); const frame = f.control("open");
  f.state.onPolicy = async () => {frame.delivery.current = false;};
  assert.equal(await f.owner.resolveCaller(f.browser, f.workspaceId, frame.frame), undefined);
  assert.equal(frame.delivery.published, undefined); assert.equal(f.state.prepares, 0);
  assert.equal(await f.owner.port.observeOriginalSettlement(), true);
});

for (const competing of [false, true]) test("a withdrawn decision cannot borrow a sibling delivery (" + competing + ")", async t => {
  const f = fixture(); t.after(() => f.owner.port.close()); const first = await f.open();
  const original = f.control("decide", first.proof), caller = await f.owner.resolveCaller(f.browser, f.workspaceId, original.frame); assert.ok(caller);
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  f.state.onPolicy = async () => {entered.resolve(); await release.promise;};
  const pending = caller.authorize("decide"); await entered.promise; original.delivery.current = false;
  if (competing) {f.state.onPolicy = async () => {}; assert.ok(await f.owner.resolveCaller(f.browser, f.workspaceId, f.control("decide", first.proof).frame));}
  release.resolve(); assert.equal(await pending, false); assert.equal(f.state.prepares, 1);
});

test("actual Managed Root uses its original app settings/key owner and tenant sharing policy", {timeout: 45000}, async t => {
  const {join} = await import("node:path");
  const {trainingPublicFixture} = await import("../../../shared/composition/tests/headless-model-training-public-fixture");
  const {hostAutomationFixture} = await import("../../../shared/composition/tests/headless-host-automation.fixture");
  const {composeHeadlessHostAutomation} = await import("../../../shared/composition/composeHeadlessHostAutomation");
  const {composeServerHost} = await import("../composeServerHost");
  const {createOrganizationContextStructuredDocumentStore} = await import("../../../../adapters/persistence/shared");
  const {createTenantPlacementConfig} = await import("../../../../contracts/config");
  const {AuthorizeOperationService, createOrganizationAuthorizationPolicy} = await import("../../../../application/services/security");
  const {ASSISTANT_DEFAULT_MODEL_SETTING} = await import("../../../../contracts/settings");
  const f = await trainingPublicFixture(cleanup => t.after(cleanup));
  const identity = {organizationId: f.identity.organizationId, principalId: f.identity.principalId, requestId: "synthetic-assistant"};
  let current: typeof identity | undefined = identity;
  const contexts = {getCurrentOrganizationContext: () => current};
  const placement = createTenantPlacementConfig({mode: "dedicated", organizationId: identity.organizationId});
  const authorizer = new AuthorizeOperationService(createOrganizationAuthorizationPolicy({...f.repositories, tenantPlacement: placement}),
    {createEventId: randomUUID, now: () => "2026-12-10T00:00:00.000Z"});
  const original = hostAutomationFixture(f.documents), assembly = composeHeadlessHostAutomation(original.options);
  const host = composeServerHost({env: {NODE_ENV: "test", COMFYUI_AUTO_INSTALL: "0", COMFYUI_INSTALL_ROOT: join(f.folder, "absent-image-runtime"),
      HF_HOME: f.cacheRoot, HF_HUB_CACHE: f.cacheRoot},
    persistence: {documents: f.documents, organizationDocuments: createOrganizationContextStructuredDocumentStore(f.documents, contexts)},
    organizationContextProvider: contexts, organizationAuthorizer: authorizer,
    managedSavedState: {authorize: authorizer, listActiveSystems: async () => []},
    originalModelDownloads: {placement},
    managedHeadlessAgent: {placement, browserObservationAuthorizer: authorizer},
    headlessHostAutomation: {assembly, registeredClientId: "synthetic-server-assistant"},
    pythonRuntimeEnvironmentPreparer: async () => {throw new Error("No runtime/provider/installer execution is permitted.");},
    artifactRepo: {providerCredentialRootDirectory: join(f.folder, "provider-credentials"), huggingFaceTokenConfigFilePath: join(f.folder, "no-token.json")},
    logSink() {}});
  f.attachHost(host);
  assert.equal(host.getFrontierAssistant(), undefined);
  const posts = new Map<string, (request: any, response: any) => unknown>();
  host.registerApi({app: {get() {}, post(path, handler) {posts.set(path, handler);}, patch() {}, delete() {}},
    storageRootDirectory: f.folder, runtimeRootDirectory: join(f.folder, "runtime")});
  await host.waitForAssetFoundation();
  if (process.platform !== "win32") {assert.equal(host.getFrontierAssistant(), undefined); return;}
  assert.ok(host.getManagedHeadlessAgent(), "The actual Managed handlers must be constructed.");
  assert.ok(host.getManagedBrowserConsent(), "The original browser review owner must be constructed.");
  const app = host.getFrontierAssistant(); assert.ok(app);
  const binding = credential(), browser = Object.freeze({purpose: "browser" as const, ...identity,
    registeredClientId: randomUUID(), credentialBinding: binding, isCurrent: () => current === identity});
  // Pass only the verified browser identity's closed fields to the private Root owner.
  const {requestId: _requestId, ...verified} = browser;
  const state = {proof: undefined as string | undefined};
  const control: FrontierAssistantApiDocumentControl = {kind: "open", proof: undefined, isCurrent: () => true,
    publishProof(value) {state.proof = value; return true;}};
  const caller = await app.resolveCaller(verified, f.workspaceId, control); assert.ok(caller);
  const execute = (command: Record<string, unknown>) => app.port.execute(createFrontierAssistantRequest(
    {version, workspaceId: f.workspaceId, ...command} as FrontierAssistantCommand, randomUUID()), caller);
  const missing = await execute({kind: "open"}); assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.error.details?.assistantCode, "assistant.key-required");
  async function settings(path: string, body: unknown) {
    const handler = posts.get(path); assert.ok(handler);
    let value: any; const response = {status(_code: number) {return response;}, json(data: unknown) {value = data;}};
    await handler({body, headers: {}}, response); assert.ok(value?.ok, "Original Settings handler must accept this authorized synthetic update.");
  }
  await settings("/api/application-settings/update", {key: ASSISTANT_DEFAULT_MODEL_SETTING, value: {provider: "openai", modelId: "synthetic/assistant"}});
  await settings("/api/application-settings/update", {key: "assistant.openai.apiKey", value: "synthetic-managed-app-key"});
  try {
    const opened = await execute({kind: "open"}); assert.ok(opened.ok); const sessionId = opened.value.sessionId;
    assert.equal(original.state.reads, 0);
    assert.equal((await execute({kind: "submit", sessionId, turnId: randomUUID(), text: "Describe available features."})).ok, true);
    let latest = await execute({kind: "read", sessionId});
    for (let tries = 0; tries < 100 && latest.ok && latest.value.phase === "running"; tries++) {
      await new Promise(done => setTimeout(done, 20)); latest = await execute({kind: "read", sessionId});
    }
    assert.ok(latest.ok); assert.equal(latest.value.phase, "approval-required");
    assert.equal(latest.value.approval?.permissions.provider, "openai");
    assert.deepEqual([original.state.forwards, original.state.reviews], [0, 0]);
    assert.ok(state.proof); assert.ok(latest.value.approval);
    let decisionCurrent = true;
    const decisionFrame: FrontierAssistantApiDocumentControl = {kind: "decide", proof: state.proof, isCurrent: () => decisionCurrent,
      publishProof() {assert.fail("An existing document cannot publish a new proof.");}};
    const decisionCaller = await app.resolveCaller(verified, f.workspaceId, decisionFrame); assert.ok(decisionCaller);
    const decisionRequest = () => createFrontierAssistantRequest({version, workspaceId: f.workspaceId, kind: "decide", sessionId,
      fingerprint: latest.ok ? latest.value.approval!.fingerprint : "", expectedRevision: latest.ok ? latest.value.approval!.revision : 0,
      decision: {kind: "deny"}}, randomUUID());
    decisionCurrent = false;
    assert.equal((await app.port.execute(decisionRequest(), decisionCaller)).ok, false);
    const freshDecisionCaller = await app.resolveCaller(verified, f.workspaceId, {...decisionFrame, isCurrent: () => true}); assert.ok(freshDecisionCaller);
    assert.equal((await app.port.execute(decisionRequest(), freshDecisionCaller)).ok, true);
    assert.deepEqual([original.state.forwards, original.state.reviews], [0, 0]); // Denial cannot dispatch a provider/tool action.
    assert.equal((await execute({kind: "stop", sessionId})).ok, true);
    current = undefined; assert.equal(await caller.authorize("read"), false);
  } finally {current = identity; await settings("/api/application-settings/clear", {key: "assistant.openai.apiKey"});}
});
