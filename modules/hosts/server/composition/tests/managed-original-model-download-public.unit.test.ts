// @vitest-environment node
import assert from "node:assert/strict";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {afterEach, it, onTestFinished, vi} from "vitest";
import {composeServerHost} from "../composeServerHost";
import {trainingPublicFixture} from "../../../shared/composition/tests/headless-model-training-public-fixture";
import {createInMemoryStructuredDocumentStore, createOrganizationContextStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {AuthorizeOperationService, createOrganizationAuthorizationPolicy} from "../../../../application/services/security";
import type {PythonRuntimePort, PreparedPythonModelDownloadTask} from "../../../../application/ports/runtime";

const controlled = vi.hoisted(() => ({foundation: vi.fn()}));
vi.mock("../../../../adapters/runtime/python", async original => ({
  ...await original<typeof import("../../../../adapters/runtime/python")>(), createPythonRuntimeAdapterFoundation: controlled.foundation,
}));
afterEach(() => vi.clearAllMocks());

async function actualRoot(configured = true, legacy = false) {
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
  const host = composeServerHost({env: {NODE_ENV: "test", HF_HOME: f.cacheRoot, HF_HUB_CACHE: f.cacheRoot},
    persistence: {documents: f.documents, organizationDocuments: createOrganizationContextStructuredDocumentStore(f.documents, contexts)},
    organizationContextProvider: contexts, organizationAuthorizer: authorize,
    ...(configured ? {originalModelDownloads: {placement}} : {}),
    pythonRuntimeEnvironmentPreparer: forbidden,
    artifactRepo: {providerCredentialRootDirectory: join(f.folder, "provider-credentials"), huggingFaceTokenConfigFilePath: join(f.folder, "no-token.json")}, logSink() {}});
  f.attachHost({shutdownBackgroundTasks: () => host.shutdownBackgroundTasks()});
  const posts = new Map<string, (request: any, response: any) => unknown>();
  host.registerApi({app: {get() {}, post(path, handler) {posts.set(path, handler);}, patch() {}, delete() {}},
    storageRootDirectory: f.folder, runtimeRootDirectory: join(f.folder, "runtime")});
  await host.waitForAssetFoundation();
  const command = () => ({workspaceId: f.workspaceId, provider: "huggingface", modelId: "fixture/model", modelRecordId: "model.managed-download", revision: "a".repeat(40)});
  return {f, host, initial, command, context(value: typeof context) {context = value;},
    facts: () => ({starts, generic, startup, resolutions, direct}),
    hasRegisteredRoute: (path: string) => posts.has(path),
    async send(operation: string, body: unknown) {
      const handler = posts.get("/api/model/download" + operation); assert.ok(handler);
      let statusCode = 200, value: any;
      const response = {status(code: number) {statusCode = code; return response;}, json(data: unknown) {value = data;}};
      await handler({body, headers: {}, requestId: "request.managed-model"}, response);
      return {statusCode, body: value};
    }};
}

it("actual Managed Root registers queued download controls on original ownership and strips private API paths", async () => {
  const r = await actualRoot(), started = await r.send("/start", r.command());
  assert.equal(started.body.ok, true, JSON.stringify({response: started.body, facts: r.facts()})); const input = {workspaceId: r.f.workspaceId, requestId: started.body.value.activity.requestId};
  assert.equal(r.facts().starts, 1); assert.equal(r.facts().generic, 0); assert.equal(r.facts().direct, 0);
  const read = await r.send("/read", input); assert.equal(read.body.ok, true); assert.equal(r.facts().resolutions, 0);
  const saved = await r.send("/complete", input); assert.equal(saved.body.ok, true);
  assert.equal(saved.body.value.activity.model.modelRecordId, "model.managed-download");
  assert.doesNotMatch(JSON.stringify(saved.body), /localPath|synthetic-model-cache/);
  assert.equal(r.facts().resolutions, 1);
});

it("actual Managed imperative route reuses the original task and retains filesystem redaction", async () => {
  const r = await actualRoot(), result = await r.send("", r.command());
  assert.equal(result.body.ok, true, JSON.stringify({response: result.body, facts: r.facts()})); assert.equal(r.facts().starts, 1); assert.equal(r.facts().generic + r.facts().direct, 0);
  assert.equal(result.body.value.model.localFilesAvailable, true);
  assert.doesNotMatch(JSON.stringify(result.body), /localPath|synthetic-model-cache/);
});

it("actual configured Root refuses missing request authority without starting the old direct path", async () => {
  const r = await actualRoot(); r.context(undefined);
  const result = await r.send("", r.command()); assert.equal(result.body.ok, false);
  assert.equal(r.facts().starts + r.facts().generic + r.facts().direct, 0);
});

it("actual Managed legacy capability absence keeps guarded download compatibility", async () => {
  const r = await actualRoot(true, true), result = await r.send("", r.command());
  assert.equal(result.body.ok, true, JSON.stringify({response: result.body, facts: r.facts()})); assert.equal(r.facts().generic, 1); assert.equal(r.facts().direct, 0);
});

it("unconfigured actual Root keeps its existing imperative runtime contract", async () => {
  const r = await actualRoot(false), result = await r.send("", r.command());
  assert.equal(result.body.ok, true, JSON.stringify({response: result.body, facts: r.facts()})); assert.equal(r.facts().direct, 1); assert.equal(r.facts().starts + r.facts().generic, 0);
});

for (const configured of [false, true]) it(`actual Managed Root with download selection ${configured} has no unbound normal training or validation route`, async () => {
  const r = await actualRoot(configured);
  assert.equal(r.hasRegisteredRoute("/api/model/download"), true);
  assert.equal(r.hasRegisteredRoute("/api/model/train"), false);
  assert.equal(r.hasRegisteredRoute("/api/model/validate"), false);
  assert.deepEqual(r.facts(), {starts: 0, generic: 0, startup: 0, resolutions: 0, direct: 0});
});
