// Configured Root/API tests use inert original Python capabilities. No provider, installer or model job is allowed.
import {composeHostAutomationAdmission} from "../../../shared/composition/composeHostAutomationAdmission";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import type {DurableAutomationAdmissionPort, DurableAutomationAdmissionResult, HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";
import {setExpressAuthContext} from "../../../../adapters/transport/api-express/security/expressAuthContext";
import {setExpressOrganizationContext} from "../../../../adapters/transport/api-express/security/expressOrganizationContext";
// @vitest-environment node
import assert from "node:assert/strict";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {afterEach, it, onTestFinished, vi} from "vitest";
import {composeServerHost, type ComposeServerHostOptions} from "../composeServerHost";
import {trainingPublicFixture} from "../../../shared/composition/tests/headless-model-training-public-fixture";
import {createInMemoryStructuredDocumentStore, createOrganizationContextStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {AuthorizeOperationService, createOrganizationAuthorizationPolicy} from "../../../../application/services/security";
import type {PythonRuntimePort, PreparedPythonModelDownloadTask} from "../../../../application/ports/runtime";

const controlled = vi.hoisted(() => ({foundation: vi.fn(), conversations: vi.fn()}));
vi.mock("../../../shared/composition/composeConversationExecutionServices", async original => {
  const actual = await original<typeof import("../../../shared/composition/composeConversationExecutionServices")>();
  return {...actual, composeConversationExecutionServices: (...args: Parameters<typeof actual.composeConversationExecutionServices>) => {
    controlled.conversations(...args); return actual.composeConversationExecutionServices(...args);
  }};
});
vi.mock("../../../../adapters/runtime/python", async original => ({
  ...await original<typeof import("../../../../adapters/runtime/python")>(), createPythonRuntimeAdapterFoundation: controlled.foundation,
}));
afterEach(() => vi.clearAllMocks());

async function actualRoot(configured = true, legacy = false, competing = true) {
  const f = await trainingPublicFixture(cleanup => onTestFinished(cleanup), false, false,
    async () => ({documents: createInMemoryStructuredDocumentStore(), close() {}}));
  const actual = await vi.importActual<typeof import("../../../../adapters/runtime/python")>("../../../../adapters/runtime/python");
  const initial = {organizationId: f.identity.organizationId, principalId: f.identity.principalId, requestId: "request.managed-model"};
  let context: typeof initial | undefined = initial, physical = false;
  let hostAdmission: (() => void) | undefined;
  let starts = 0, generic = 0, startup = 0, resolutions = 0, direct = 0;
  const native = new Map<string, Parameters<PythonRuntimePort["startTask"]>[0]>();
  const forbidden = async (): Promise<never> => {throw new Error("No external provider, installer or model process in this fixture.");};
  const completion = () => ({provider: "transformers" as const, modelId: "fixture/model", revision: "a".repeat(40),
    downloaded: true, fromCache: false, localPath: join(f.folder, "synthetic-model-cache")});
  const status = (id: string) => {
    const request = native.get(id); assert.ok(request);
    return {requestId: id, taskType: request.taskType, status: "succeeded" as const, metadata: request.metadata,
      data: {provider: "transformers", modelId: "fixture/model", revision: "a".repeat(40), downloaded: true,
        fromCache: false, modelHandle: "synthetic/model"}};
  };
  const runtime: PythonRuntimePort = {
    async getHealthStatus() {return {healthy: true, status: {runtimeId: "python-sidecar", status: "ready"}};},
    async getCapabilities() {return {runtimeId: "python-sidecar", capabilities: ["model-download"]};},
    getModelStatus: forbidden, unloadModels: forbidden,
    async ensureModelDownloaded() {direct++; return completion();},
    async resolveModelDownloadTaskResult() {resolutions++; return completion();},
    async startTask(request) {hostAdmission?.(); generic++; native.set(request.requestId, request);
      return {requestId: request.requestId, taskType: request.taskType, accepted: true, status: "running"};},
    async readTaskStatus(id) {return status(id);},
    async cancelTask(id) {return {requestId: id, status: "running", cancelled: false};},
    async prepareContextTask() {return undefined;},
    async prepareDatasetTask() {return undefined;},
    ...(!legacy ? {async prepareModelDownloadTask(request: Parameters<NonNullable<PythonRuntimePort["prepareModelDownloadTask"]>>[0]) {
      let issued = false;
      const cap: PreparedPythonModelDownloadTask = {
        async start() {hostAdmission?.(); starts++; issued = true; native.set(request.requestId, request);
          return {requestId: request.requestId, taskType: request.taskType, accepted: true, status: "running", metadata: request.metadata};},
        async read() {return status(request.requestId);},
        async cancel() {return {requestId: request.requestId, status: "running", cancelled: false};},
        isSettled: () => physical, async refreshSettlement() {return physical;}, releaseUnused: () => !issued,
      }; return cap;
    }} : {}),
  };
  controlled.foundation.mockImplementation((options: any) => {
    const original = actual.createPythonRuntimeAdapterFoundation({...options, client: {...options.client, fetchImplementation: forbidden}});
    return {...original, runtimePort: runtime,
      bindHostAdmission(check: () => void) {hostAdmission = check; original.bindHostAdmission(check);},
      supervisor: {async start() {hostAdmission?.(); startup++;}, async startWithoutInstalling() {hostAdmission?.(); startup++;},
        getStatus: () => "ready", async stop() {physical = true;}}};
  });
  const contexts = {getCurrentOrganizationContext: () => context};
  const placement = createTenantPlacementConfig({mode: "dedicated", organizationId: initial.organizationId});
  const authorize = new AuthorizeOperationService(createOrganizationAuthorizationPolicy({...f.repositories, tenantPlacement: placement}),
    {createEventId: randomUUID, now: () => "2026-12-07T00:00:00.000Z"});
  const hostId = randomUUID(); assert(isHeadlessHostIncarnationId(hostId));
  const assembly = composeHostAutomationAdmission({documents: f.documents, hostIncarnationId: hostId,
    isHostCurrent: () => true, isAdmissionReady: () => true});
  const reservation = configured && competing ? await assembly.admission.acquire({hostIncarnationId: hostId,
    organizationId: initial.organizationId, principalId: initial.principalId, workspaceId: f.workspaceId,
    registeredClientId: "synthetic-other", automationId: randomUUID(), isCurrent: () => true}) : undefined;
  assert(!reservation || reservation.kind === "admitted");
  const observed: HeadlessAutomationOwner[] = [], acquisitionKinds: string[] = [];
  type Admitted = Extract<DurableAutomationAdmissionResult, {kind: "admitted"}>;
  let hook: ((result: Admitted) => Promise<DurableAutomationAdmissionResult | void>) | undefined;
  const port: DurableAutomationAdmissionPort = {async acquire(owner) {assert.equal(this, port); observed.push(owner);
    const result = await assembly.admission.acquire(owner); acquisitionKinds.push(result.kind);
    return result.kind === "admitted" ? await hook?.(result) ?? result : result;}};
  const options: ComposeServerHostOptions = {env: {NODE_ENV: "test", COMFYUI_AUTO_INSTALL: "0", COMFYUI_INSTALL_ROOT: join(f.folder, "absent-image-runtime"), HF_HOME: f.cacheRoot, HF_HUB_CACHE: f.cacheRoot},
    persistence: {documents: f.documents, organizationDocuments: createOrganizationContextStructuredDocumentStore(f.documents, contexts)},
    organizationContextProvider: contexts, organizationAuthorizer: authorize,
    originalModelDownloads: {placement},
    ...(configured ? {ordinaryModelAutomationAdmission: {admission: port, hostIncarnationId: hostId, registeredClientId: "synthetic-server"}} : {}),
    pythonRuntimeEnvironmentPreparer: forbidden,
    artifactRepo: {providerCredentialRootDirectory: join(f.folder, "provider-credentials"), huggingFaceTokenConfigFilePath: join(f.folder, "no-token.json")}, logSink() {}};
  const host = composeServerHost(options);
  f.attachHost({async shutdownBackgroundTasks() {
    if (reservation?.kind === "admitted") assert.equal(await reservation.lease.retire(), "retired");
    await host.shutdownBackgroundTasks();
  }});
  const posts = new Map<string, (request: any, response: any) => unknown>();
  host.registerApi({app: {get() {}, post(path, handler) {posts.set(path, handler);}, patch() {}, delete() {}},
    storageRootDirectory: f.folder, runtimeRootDirectory: join(f.folder, "runtime")});
  await host.waitForAssetFoundation();
  const command = () => ({workspaceId: f.workspaceId, provider: "huggingface", modelId: "fixture/model", modelRecordId: "model.managed-download", revision: "a".repeat(40)});
  return {f, host, initial, command, options, observed, assembly, acquisitionKinds,
    onAcquired(value: typeof hook) {hook = value;}, context(value: typeof context) {context = value;},
    facts: () => ({starts, generic, startup, resolutions, direct}),
    hasRegisteredRoute: (path: string) => posts.has(path),
    async send(operation: string, body: unknown) {
      const handler = posts.get(operation); assert.ok(handler);
      let statusCode = 200, value: any;
      const response = {status(code: number) {statusCode = code; return response;}, json(data: unknown) {value = data;}};
      const request: any = {body, headers: {}, requestId: "request.managed-model"};
      setExpressAuthContext(request, {authenticated: true, authMethod: "oidc-bearer", principal: {principalId: context?.principalId ?? initial.principalId,
        kind: "user", roles: [], scopes: ["model:read", "model:write", "artifact:read", "artifact:write", "runtime:read"]}});
      if (context) setExpressOrganizationContext(request, context);
      await handler(request, response);
      return {statusCode, body: value};
    }};
}

const chunking = {strategy: "fixed-length", chunkCharacters: 256, overlapCharacters: 32};
function entries(r: Awaited<ReturnType<typeof actualRoot>>) {
  const context = (command: {action: string; [key: string]: unknown}) => r.send("/api/context-management/read",
    {workspaceId: r.f.workspaceId, command});
  return {
    Downloads: [() => r.send("/api/model/download/start", r.command()), () => r.send("/api/model/download", r.command())],
    Context: [
      () => context({action: "generation-start", command: {kind: "rag-database", name: "Synthetic knowledge",
        sources: [{artifactId: "source.synthetic"}], chunking, embedding: {provider: "transformers", modelId: "fixture/context"}}}),
      () => context({action: "source-inspect", artifactId: "source.synthetic", chunking}),
      () => context({action: "browser-detail", artifactId: "context.synthetic"}),
      () => context({action: "browser-query", request: {artifactId: "context.synthetic", query: "Synthetic question", maximumResults: 3}}),
    ],
    Dataset: [() => r.send("/api/dataset-preparation/start", {workspaceId: r.f.workspaceId, command: {
      sourceArtifactIds: ["source.synthetic"], recipe: {task: {taskType: "llm-instruction", textInputMode: "generate"},
      normalization: {targetFormat: "markdown"}, chunking: {strategy: "character", chunkSize: 500, chunkOverlap: 0},
      generation: {mode: "qa", model: {provider: "transformers", modelId: "fixture/dataset"}}},
      split: {trainRatio: 0.8, testRatio: 0.2}, output: {format: "jsonl"}}})],
    Image: [() => r.send("/api/image-generation/start", {workspaceId: r.f.workspaceId, prompt: "Synthetic diagram",
      model: "absent.safetensors", width: 64, height: 64, steps: 1})],
  };
}
for (const family of ["Downloads", "Context", "Dataset", "Image"] as const)
it(`actual Managed Root ${family} entry shares the occupied original reservation before model effects`, async () => {
  const r = await actualRoot(), commands = entries(r)[family];
  for (const enter of commands) assert.equal((await enter()).body.ok, false);
  assert.equal(r.observed.length, commands.length);
  for (const owner of r.observed) {
    assert.equal(owner.organizationId, r.initial.organizationId); assert.equal(owner.principalId, r.initial.principalId);
    assert.equal(owner.workspaceId, r.f.workspaceId); assert.equal(owner.registeredClientId, "synthetic-server");
  }
  assert.deepEqual(r.facts(), {starts: 0, generic: 0, startup: 0, resolutions: 0, direct: 0});
  assert.equal((await r.assembly.inspect()).phase, "reserved");
});

it("actual Managed Root keeps intentionally unsupported normal training/validation routes absent", async () => {
  const r = await actualRoot(); assert.equal(r.hasRegisteredRoute("/api/model/train"), false);
  assert.equal(r.hasRegisteredRoute("/api/model/validate"), false);
});

it("normal conversation uses the same original profile and current workspace/Model policy", async () => {
  const r = await actualRoot();
  const configured = controlled.conversations.mock.calls.map(([input]) => input.ordinaryConversationAdmission).filter(Boolean);
  assert.equal(configured.length, 1);
  const profile = configured[0], scope = {source: {workspaceId: r.f.workspaceId}, runtime: {selectedModelRecordId: r.f.model.modelRecordId}};
  assert.equal(profile.registeredClientId, "synthetic-server");
  assert.equal(await profile.checkAllowed(scope), true);
  assert.equal(await profile.checkAllowed({...scope, runtime: {selectedModelRecordId: "model.missing"}}), false);
  await r.f.repositories.memberships.saveMembership({...r.f.membership, status: "suspended"});
  assert.equal(await profile.checkAllowed(scope), false);
  assert.equal(r.observed.length, 0); assert.equal(r.facts().startup, 0);
});

it("known-unused original Context, Dataset and image work retires across families without model effects", async () => {
  const r = await actualRoot(true, false, false);
  r.onAcquired(async () => {await r.f.repositories.memberships.saveMembership({...r.f.membership, status: "suspended"});});
  const commands = entries(r);
  for (const enter of [commands.Context[0], commands.Dataset[0], commands.Image[0], commands.Downloads[0]]) {
    await r.f.repositories.memberships.saveMembership({...r.f.membership, status: "active"});
    assert.equal((await enter()).body.ok, false);
  }
  assert.deepEqual(r.acquisitionKinds, ["admitted", "admitted", "admitted", "admitted"]);
  r.context(undefined); await r.host.shutdownBackgroundTasks();
  assert.equal((await r.assembly.inspect()).phase, "idle"); assert.equal(r.facts().startup, 0);
});

it("held original proof excludes another family until that same owner qualifies closure", async () => {
  const r = await actualRoot(true, false, false); let proof = false;
  r.onAcquired(async result => {
    await r.f.repositories.memberships.saveMembership({...r.f.membership, status: "suspended"});
    const lease = result.lease;
    return {kind: "admitted", lease: {call(invocation, signal) {
      return lease.call({invoke: () => invocation.invoke(), isSettled: async () => proof && await invocation.isSettled()}, signal);
    }, retire: () => lease.retire()}};
  });
  const commands = entries(r);
  assert.equal((await commands.Context[0]()).body.ok, false);
  await r.f.repositories.memberships.saveMembership({...r.f.membership, status: "active"});
  assert.equal((await commands.Image[0]()).body.ok, false);
  assert.deepEqual(r.acquisitionKinds, ["admitted", "busy"]);
  assert.equal((await r.assembly.inspect()).phase, "unconfirmed");
  proof = true; r.context(undefined); await r.host.shutdownBackgroundTasks();
  assert.equal((await r.assembly.inspect()).phase, "idle"); assert.equal(r.facts().startup, 0);
});

for (const changed of ["missing", "other-organization", "suspended"] as const)
it(`current ${changed} request authority refuses every normal family before admission`, async () => {
  const r = await actualRoot();
  if (changed === "missing") r.context(undefined);
  else if (changed === "other-organization") r.context({...r.initial, organizationId: createOrganizationId("org.other")});
  else await r.f.repositories.memberships.saveMembership({...r.f.membership, status: "suspended"});
  for (const enter of Object.values(entries(r)).flat()) assert.equal((await enter()).body.ok, false);
  assert.equal(r.observed.length, 0); assert.equal(r.facts().startup, 0);
});

it("changed original context-provider selection cannot redirect configured server work", async () => {
  const r = await actualRoot(); r.options.organizationContextProvider = {getCurrentOrganizationContext: () => r.initial};
  for (const enter of Object.values(entries(r)).flat()) assert.equal((await enter()).body.ok, false);
  assert.equal(r.observed.length, 0); assert.equal(r.facts().startup, 0);
});
