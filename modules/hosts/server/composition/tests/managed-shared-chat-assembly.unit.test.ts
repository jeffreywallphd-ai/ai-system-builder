// Configured Root/API tests use inert original Python capabilities. No provider, installer or model job is allowed.
import {composeHeadlessHostAutomation} from "../../../shared/composition/composeHeadlessHostAutomation";
import {hostAutomationFixture} from "../../../shared/composition/tests/headless-host-automation.fixture";
import {createOrganizationId} from "../../../../contracts/organization";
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
  const assemblyFixture = hostAutomationFixture(f.documents);
  const assembly = composeHeadlessHostAutomation(assemblyFixture.options);
  const reservation = configured && competing ? await assembly.admission.acquire({hostIncarnationId: assembly.hostIncarnationId,
    organizationId: initial.organizationId, principalId: initial.principalId, workspaceId: f.workspaceId,
    registeredClientId: "synthetic-other", automationId: randomUUID(), isCurrent: () => true}) : undefined;
  assert(!reservation || reservation.kind === "admitted");
  const options: ComposeServerHostOptions = {env: {NODE_ENV: "test", COMFYUI_AUTO_INSTALL: "0", COMFYUI_INSTALL_ROOT: join(f.folder, "absent-image-runtime"), HF_HOME: f.cacheRoot, HF_HUB_CACHE: f.cacheRoot},
    persistence: {documents: f.documents, organizationDocuments: createOrganizationContextStructuredDocumentStore(f.documents, contexts)},
    organizationContextProvider: contexts, organizationAuthorizer: authorize,
    originalModelDownloads: {placement},
    headlessHostAutomation: {assembly, registeredClientId: "synthetic-server"},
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
  return {f, host, initial, command, options, assembly,
    context(value: typeof context) {context = value;},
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


it("actual Managed Root preserves the original shared assembly across normal API and conversation entry",async()=>{
  const r=await actualRoot();
  const profiles=controlled.conversations.mock.calls.map(([value])=>value.ordinaryConversationAdmission).filter(Boolean);
  assert.equal(profiles.length,1);const profile=profiles[0];
  assert.equal(profile.hostIncarnationId,r.assembly.hostIncarnationId);assert.equal(profile.registeredClientId,"synthetic-server");
  assert.equal((await profile.admission.acquire({hostIncarnationId:r.assembly.hostIncarnationId,organizationId:r.initial.organizationId,
    principalId:r.initial.principalId,workspaceId:r.f.workspaceId,registeredClientId:"synthetic-server",automationId:randomUUID(),isCurrent:()=>true})).kind,"busy");
  for(const operation of ["/api/model/download/start","/api/model/download"])
    assert.equal((await r.send(operation,r.command())).body.ok,false);
  assert.deepEqual(r.facts(),{starts:0,generic:0,startup:0,resolutions:0,direct:0});
  assert.equal((await r.assembly.inspect()).phase,"reserved");
  await r.host.shutdownBackgroundTasks();
  assert.equal((await r.assembly.admission.acquire({hostIncarnationId:r.assembly.hostIncarnationId,organizationId:r.initial.organizationId,
    principalId:r.initial.principalId,workspaceId:r.f.workspaceId,registeredClientId:"synthetic-server",automationId:randomUUID(),isCurrent:()=>true})).kind,"unavailable");
});

it("Managed Root shared selection keeps current authoritative actor and rejects later selection replacement",async()=>{
  const r=await actualRoot();
  const profile=controlled.conversations.mock.calls.map(([value])=>value.ordinaryConversationAdmission).find(Boolean);assert.ok(profile);
  assert.equal(profile.getAuthoritativeContext().principalId,r.initial.principalId);
  r.context({...r.initial,principalId:"changed-actor"});assert.equal(profile.getAuthoritativeContext().principalId,"changed-actor");
  r.options.headlessHostAutomation={assembly:r.assembly,registeredClientId:"replaced"};
  assert.equal(profile.isHostCurrent(),false);assert.equal(profile.getAuthoritativeContext(),undefined);
  assert.equal((await r.assembly.admission.acquire({hostIncarnationId:r.assembly.hostIncarnationId,organizationId:r.initial.organizationId,
    principalId:r.initial.principalId,workspaceId:r.f.workspaceId,registeredClientId:"synthetic-server",automationId:randomUUID(),isCurrent:()=>true})).kind,"unavailable");
  assert.deepEqual(r.facts(),{starts:0,generic:0,startup:0,resolutions:0,direct:0});
});
