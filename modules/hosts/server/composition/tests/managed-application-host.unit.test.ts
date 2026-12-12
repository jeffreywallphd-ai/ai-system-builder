// @vitest-environment node
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {join} from "node:path";
import {readFileSync} from "node:fs";
import {it, onTestFinished, vi} from "vitest";
import {composeManagedApplicationHost} from "../composeManagedApplicationHost";
import type {ComposeServerHostOptions} from "../composeServerHost";
import type {composeHeadlessHostAutomation} from "../../../shared/composition/composeHeadlessHostAutomation";
import {trainingPublicFixture} from "../../../shared/composition/tests/headless-model-training-public-fixture";
import {createInMemoryStructuredDocumentStore, createOrganizationContextStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {AuthorizeOperationService, createOrganizationAuthorizationPolicy} from "../../../../application/services/security";
import {ASSISTANT_DEFAULT_MODEL_SETTING} from "../../../../contracts/settings";
import {FRONTIER_ASSISTANT_VERSION as version, createFrontierAssistantRequest, type FrontierAssistantCommand} from "../../../../contracts/frontier-assistant";
import type {VerifiedOidcCredentialBinding} from "../../../../adapters/security/oidc/createOidcBearerTokenVerifierAdapter";
import {HEADLESS_CONTRACT_VERSION} from "../../../../contracts/headless";
import type {composeManagedFrontierAssistantForward} from "../composeManagedFrontierAssistantForward";

// Observe only the original Root's bootstrap input; all handlers and owners
// below are the production implementation, not a replacement chat controller.
const captured = vi.hoisted(() => ({options: undefined as ComposeServerHostOptions | undefined}));
const appForward = vi.hoisted(() => ({options: undefined as Parameters<typeof composeManagedFrontierAssistantForward>[0] | undefined}));
vi.mock("../composeServerHost", async original => {
  const actual = await original<typeof import("../composeServerHost")>();
  return {...actual, composeServerHost(options: ComposeServerHostOptions) {
    captured.options = options; return actual.composeServerHost(options);
  }};
});
vi.mock("../composeManagedFrontierAssistantForward", async original => {
  const actual = await original<typeof import("../composeManagedFrontierAssistantForward")>();
  return {...actual, composeManagedFrontierAssistantForward(...args: Parameters<typeof actual.composeManagedFrontierAssistantForward>) {
    appForward.options = args[0]; return actual.composeManagedFrontierAssistantForward(...args);
  }};
});

async function fixture() {
  const f = await trainingPublicFixture(cleanup => onTestFinished(cleanup), false, false,
    async () => ({documents: createInMemoryStructuredDocumentStore(), close() {}}));
  const identity = {organizationId: f.identity.organizationId, principalId: f.identity.principalId, requestId: "synthetic-default-assistant"};
  let current: typeof identity | undefined;
  const contexts = {getCurrentOrganizationContext: () => current};
  const placement = createTenantPlacementConfig({mode: "dedicated", organizationId: identity.organizationId});
  const authorizer = new AuthorizeOperationService(createOrganizationAuthorizationPolicy({...f.repositories, tenantPlacement: placement}),
    {createEventId: randomUUID, now: () => "2026-12-11T00:00:00.000Z"});
  let runtimeCalls = 0;
  const options: Parameters<typeof composeManagedApplicationHost>[0] = {
    env: {NODE_ENV: "test", COMFYUI_AUTO_INSTALL: "0", COMFYUI_INSTALL_ROOT: join(f.folder, "absent-image-runtime"),
      HF_HOME: f.cacheRoot, HF_HUB_CACHE: f.cacheRoot},
    persistence: {documents: f.documents, organizationDocuments: createOrganizationContextStructuredDocumentStore(f.documents, contexts)},
    organizationContextProvider: contexts, organizationAuthorizer: authorizer,
    managedSavedState: {authorize: authorizer, listActiveSystems: async () => []}, originalModelDownloads: {placement},
    managedHeadlessAgent: {placement, browserObservationAuthorizer: authorizer},
    pythonRuntimeEnvironmentPreparer: async () => {runtimeCalls++; throw new Error("No runtime execution in this test.");},
    artifactRepo: {providerCredentialRootDirectory: join(f.folder, "provider-credentials"), huggingFaceTokenConfigFilePath: join(f.folder, "no-token.json")},
    logSink() {},
  };
  const start = () => {
    const host = composeManagedApplicationHost(options); f.attachHost(host);
    return host;
  };
  return {f, identity, options, start, runtimeCalls: () => runtimeCalls,
    context(value: typeof current) {current = value;}};
}

it("normal shared Managed host preserves original authenticated external discovery", async () => {
  const r = await fixture();
  const host = r.start();
  host.registerApi({app: {get() {}, post() {}, patch() {}, delete() {}},
    storageRootDirectory: r.f.folder, runtimeRootDirectory: join(r.f.folder, "runtime")});
  await host.waitForAssetFoundation();
  const external = host.getManagedHeadlessAgent(); assert.ok(external);
  r.context(r.identity);
  const result = await external.read({version: HEADLESS_CONTRACT_VERSION, operation: "host.describe", input: {}},
    {...r.identity, purpose: "agent", registeredClientId: randomUUID()}, () => true);
  assert.equal(result.ok, true, "An original authorized external client must retain ordinary host discovery.");
  if (result.ok) assert.equal(result.operation, "host.describe");
  r.context(undefined);
  assert.deepEqual(await external.read({version: HEADLESS_CONTRACT_VERSION, operation: "host.describe", input: {}},
    {...r.identity, purpose: "agent", registeredClientId: randomUUID()}, () => true), {ok: false, code: "headless.forbidden"});
  assert.equal(r.runtimeCalls(), 0);
  await host.shutdownBackgroundTasks();
}, 45000);

it("normal Managed app has a private plan owner without configuring an external plan client", async () => {
  appForward.options = undefined;
  const r = await fixture();
  assert.equal(r.options.managedHeadlessAgent?.planReviewClientId, undefined);
  const host = r.start();
  host.registerApi({app: {get() {}, post() {}, patch() {}, delete() {}},
    storageRootDirectory: r.f.folder, runtimeRootDirectory: join(r.f.folder, "runtime")});
  await host.waitForAssetFoundation();
  const external = host.getManagedHeadlessAgent(); assert.ok(external);
  assert.equal(external.planReview, undefined, "No external plan role is silently created.");
  const privateForward = appForward.options as Parameters<typeof composeManagedFrontierAssistantForward>[0] | undefined;
  const originalPrivate = privateForward?.getHandlers();
  assert.ok(originalPrivate?.planReview, "The private app plan owner must not depend on an external client ID.");
  assert.notEqual(originalPrivate, external);
  r.context(r.identity);
  assert.deepEqual(await originalPrivate.read({version: HEADLESS_CONTRACT_VERSION, operation: "host.describe", input: {}},
    {...r.identity, purpose: "agent", registeredClientId: randomUUID()}, () => true), {ok: false, code: "headless.unavailable"},
    "Private app reads still require their original invocation frame.");
  assert.equal(r.runtimeCalls(), 0);
  await host.shutdownBackgroundTasks();
}, 45000);

it("refuses proxy and caller-selected competing assemblies before constructing any Root", () => {
  for (const value of [new Proxy({}, {}), {headlessHostAutomation: undefined},
    Object.create({ordinaryModelAutomationAdmission: undefined}), {persistence: new Proxy({}, {})}])
    assert.throws(() => composeManagedApplicationHost(value), /configuration is unavailable/);
});

it("normal server startup calls the application composition without a public assistant switch", () => {
  const source = readFileSync("apps/server/src/createServer.ts", "utf8");
  assert.match(source, /const serverHost = composeManagedApplicationHost\(\{/);
  assert.doesNotMatch(source, /const serverHost = composeServerHost\(\{/);
  assert.doesNotMatch(source, /headlessHostAutomation\s*:/);
});

for (const profile of ["incomplete", "same-store", "concrete-partition"] as const)
it("preserves the original base host for the " + profile + " persistence profile", async () => {
  const r = await fixture();
  if (profile === "incomplete") delete r.options.managedHeadlessAgent;
  else r.options.persistence!.organizationDocuments = profile === "same-store" ? r.f.documents :
    r.f.documents.forOrganization(r.identity.organizationId);
  const host = r.start();
  assert.equal(captured.options, r.options);
  assert.equal(host.getFrontierAssistant(), undefined);
  assert.equal(r.runtimeCalls(), 0);
  await host.shutdownBackgroundTasks();
});

it("normal Managed bootstrap selects one inert original assembly and current protected app owners", async () => {
  const r = await fixture();
  const host = r.start();
  assert.equal(r.runtimeCalls(), 0);
  assert.equal(host.getFrontierAssistant(), undefined);
  if (process.platform !== "win32") {
    assert.equal(captured.options, r.options); await host.shutdownBackgroundTasks(); return;
  }
  const configured = captured.options!;
  assert.ok(Object.isFrozen(configured)); assert.ok(Object.isFrozen(configured.headlessHostAutomation));
  const assembly = configured.headlessHostAutomation!.assembly as ReturnType<typeof composeHeadlessHostAutomation>;
  assert.equal(configured.persistence?.documents, r.f.documents);
  assert.equal(configured.organizationContextProvider, r.options.organizationContextProvider);
  assert.equal(configured.ordinaryModelAutomationAdmission, undefined);
  const posts = new Map<string, (request: any, response: any) => unknown>();
  host.registerApi({app: {get() {}, post(path, handler) {posts.set(path, handler);}, patch() {}, delete() {}},
    storageRootDirectory: r.f.folder, runtimeRootDirectory: join(r.f.folder, "runtime")});
  await host.waitForAssetFoundation();
  const app = host.getFrontierAssistant(); assert.ok(app);
  const binding: VerifiedOidcCredentialBinding = Object.freeze({sameCredential(other: VerifiedOidcCredentialBinding) {return other === binding;}});
  const browser = Object.freeze({purpose: "browser" as const, organizationId: r.identity.organizationId, principalId: r.identity.principalId,
    registeredClientId: randomUUID(), credentialBinding: binding, isCurrent: () => true});
  let proof: string | undefined;
  const frame = {kind: "open" as const, proof: undefined, isCurrent: () => true,
    publishProof(value: string) {proof = value; return true;}};
  // No ambient organization exists at construction or registration. Identity
  // becomes authoritative only in the original request context.
  assert.equal(await app.resolveCaller(browser, r.f.workspaceId, frame), undefined);
  r.context(r.identity);
  const caller = await app.resolveCaller(browser, r.f.workspaceId, frame); assert.ok(caller);
  const execute = (command: Record<string, unknown>) => app.port.execute(createFrontierAssistantRequest(
    {version, workspaceId: r.f.workspaceId, ...command} as FrontierAssistantCommand, randomUUID()), caller);
  const missing = await execute({kind: "open"}); assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.error.details?.assistantCode, "assistant.key-required");
  async function settings(path: string, body: unknown) {
    const handler = posts.get(path); assert.ok(handler);
    let value: any; const response = {status() {return response;}, json(data: unknown) {value = data;}};
    await handler({body, headers: {}}, response); assert.ok(value?.ok);
  }
  await settings("/api/application-settings/update", {key: ASSISTANT_DEFAULT_MODEL_SETTING, value: {provider: "openai", modelId: "synthetic/assistant"}});
  await settings("/api/application-settings/update", {key: "assistant.openai.apiKey", value: "synthetic-default-managed-key"});
  try {
    const opened = await execute({kind: "open"}); assert.ok(opened.ok); assert.ok(proof);
    const owner = {hostIncarnationId: assembly.hostIncarnationId, organizationId: r.identity.organizationId,
      principalId: r.identity.principalId, workspaceId: r.f.workspaceId, registeredClientId: "synthetic-competing", automationId: randomUUID(), isCurrent: () => true};
    const held = await assembly.admission.acquire(owner); assert.equal(held.kind, "admitted");
    try {
      const submitted = await execute({kind: "submit", sessionId: opened.value.sessionId, turnId: randomUUID(), text: "Describe available features."});
      assert.ok(submitted.ok); // The transport acknowledges the queued turn.
      let refused = await execute({kind: "read", sessionId: opened.value.sessionId});
      for (let tries = 0; tries < 100 && refused.ok && refused.value.phase === "running"; tries++) {
        await new Promise(done => setTimeout(done, 20)); refused = await execute({kind: "read", sessionId: opened.value.sessionId});
      }
      assert.ok(refused.ok); assert.equal(refused.value.turn?.code, "assistant.busy");
      assert.equal(refused.value.approval, undefined);
      assert.equal((await assembly.inspect()).phase, "reserved");
    } finally {if (held.kind === "admitted") assert.equal(await held.lease.retire(), "retired");}
    assert.equal((await execute({kind: "stop", sessionId: opened.value.sessionId})).ok, true);
    const fresh = await execute({kind: "open"}); assert.ok(fresh.ok);
    assert.equal((await execute({kind: "submit", sessionId: fresh.value.sessionId, turnId: randomUUID(), text: "Describe available features."})).ok, true);
    let latest = await execute({kind: "read", sessionId: fresh.value.sessionId});
    for (let tries = 0; tries < 100 && latest.ok && latest.value.phase === "running"; tries++) {
      await new Promise(done => setTimeout(done, 20)); latest = await execute({kind: "read", sessionId: fresh.value.sessionId});
    }
    assert.ok(latest.ok); assert.equal(latest.value.phase, "approval-required");
    assert.equal(latest.value.approval?.permissions.provider, "openai");
    assert.equal((await execute({kind: "stop", sessionId: fresh.value.sessionId})).ok, true);
    r.context(undefined); assert.equal(await caller.authorize("read"), false);
  } finally {
    r.context(r.identity); await settings("/api/application-settings/clear", {key: "assistant.openai.apiKey"});
  }
  assert.equal(r.runtimeCalls(), 0);
  await host.shutdownBackgroundTasks();
  assert.equal((await assembly.admission.acquire({hostIncarnationId: assembly.hostIncarnationId, organizationId: r.identity.organizationId,
    principalId: r.identity.principalId, workspaceId: r.f.workspaceId, registeredClientId: "after-shutdown", automationId: randomUUID(), isCurrent: () => true})).kind, "unavailable");
}, 45000);
