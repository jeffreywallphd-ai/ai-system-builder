import {createDownloadModelIpcHandler} from "../../../../adapters/transport/ipc-electron/model/registerModelManagementIpc";
import {createDesktopModelDownloadRequest} from "../../../../contracts/ipc";
import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {readFileSync} from "node:fs";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {initializeLocalIdentityProfile} from "../../../../adapters/security/local-identity";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {OwnedTaskReconcilerService} from "../../../../application/services/runtime/owned-task-reconciler.service";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {TaskType, createRuntimeCapabilityStatus} from "../../../../contracts/runtime";
import {composeDesktopModelFeature} from "../composeDesktopModelFeature";
import {composeDesktopWorkspaceAuthorization} from "../composeDesktopWorkspaceAuthorization";
import {composeDesktopModelValidation} from "../composeDesktopModelValidation";
import {createStartModelDownloadIpcHandler, createReadModelDownloadIpcHandler, createCompleteModelDownloadIpcHandler,
  createListModelDownloadsIpcHandler, createCancelModelDownloadIpcHandler} from "../../../../adapters/transport/ipc-electron/model/registerModelManagementIpc";
import {createDesktopModelDownloadStartRequest, createDesktopModelDownloadReadRequest, createDesktopModelDownloadCompleteRequest,
  createDesktopModelDownloadListRequest, createDesktopModelDownloadCancelRequest} from "../../../../contracts/ipc";

const workspaceId = createWorkspaceId("workspace.desktop-download"), at = "2026-12-07T00:00:00.000Z";
async function fixture(t: TestContext, legacy = false) {
  const platform = createInMemoryStructuredDocumentStore(); let ids = 0, starts = 0, reads = 0, generic = 0, cancelled = 0, resolutions = 0, results = 0, physical = false;
  const identity = await initializeLocalIdentityProfile({documents: platform, organizationDisplayName: "Synthetic", principalDisplayName: "Synthetic", now: () => at, createId: () => "synthetic." + ++ids});
  const documents = platform.forOrganization(identity.organizationId), rootDirectory = "/synthetic/desktop-download";
  const workspaces = createLocalWorkspaceRepository({rootDirectory, documents});
  await workspaces.saveWorkspace({workspaceId, organizationId: identity.organizationId, displayName: "Synthetic", status: "active", createdAt: at, updatedAt: at});
  const authorization = composeDesktopWorkspaceAuthorization({documents: platform, localIdentity: identity});
  const taskReconciler = new OwnedTaskReconcilerService({setTimeout: (() => ({unref() {}})) as never, clearTimeout: (() => {}) as never});
  const runtimeTaskRegistry = {async startTask() {generic++; return {requestId: "legacy.1", status: "running"};},
    async getTaskStatus(id: string) {if (!legacy) throw new Error("No generic read"); return {requestId: id, workspaceId, taskType: TaskType.MODEL_DOWNLOAD, status: "succeeded", concurrencyClass: "io"};}, async cancelTask() {throw new Error("No generic cancel");}, async listTasks() {return [];},
    ...(!legacy ? {async prepareModelDownloadTask(request: any) {
      return {async start() {starts++; return {requestId: request.requestId, status: "running"};},
        async read() {reads++; return {requestId: request.requestId, workspaceId, taskType: TaskType.MODEL_DOWNLOAD,
          concurrencyClass: "io", status: "succeeded"};},
        async readCompleted() {results++; return {provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40),
          downloaded: true, fromCache: false, localPath: "/synthetic/cache/model"};},
        async cancel() {cancelled++; return {requestId: request.requestId, status: "running", cancelled: false};},
        isSettled() {return physical;}, async refreshSettlement() {return physical;}, releaseUnused() {return starts === 0;}};
    }} : {})};
  t.after(() => taskReconciler.stopObservation());
  const options = {storageRootDirectory: rootDirectory, now: () => at, documents, tokenProvider: () => undefined, taskReconciler,
    validation: {identity, platform, workspaces, authorization}, async getArtifacts() {throw new Error("No Artifact initialization");},
    async getRuntimeTaskFeatures() {resolutions++; return {runtimeTaskRegistry, modelDownloadCompletionPort: {async readCompletedModelDownload() {
        if (!legacy) throw new Error("No generic completion"); results++; return {provider: "transformers", modelId: "synthetic/model",
          revision: "a".repeat(40), downloaded: true, fromCache: false, localPath: "/synthetic/cache/model"};}}, runtimeCapabilityGuard: {
      async requireCapabilityReady(capabilityId: any) {return createRuntimeCapabilityStatus({capabilityId, status: "ready"});}}};},
    async getPythonRuntimeFoundation() {throw new Error("No Python startup");}};
  const feature = composeDesktopModelFeature(options);
  return {feature, options, platform, documents, identity, taskReconciler, workspaces, runtimeTaskRegistry,
    finish() {physical = true;}, facts: () => ({starts, reads, generic, cancelled, resolutions, results}),
    async revoke() {const repositories = createStructuredOrganizationRepositories(platform);
      const membership = await repositories.memberships.readMembership(identity); assert.ok(membership);
      await repositories.memberships.saveMembership({...membership, status: "suspended"});}};
}

const command = () => ({workspaceId, provider: "huggingface" as const, modelRecordId: "model.1", modelId: "synthetic/model",
  revision: "a".repeat(40), displayName: "Synthetic download"});


test("Desktop imperative downloads use the same original task owner and preserve the full existing response", async t => {
  const f = await fixture(t); assert.equal(f.facts().resolutions, 0);
  const result = await f.feature.downloadModelUseCase.execute(command());
  assert.equal(result.model.localPath, "/synthetic/cache/model"); assert.equal(result.download.localPath, result.model.localPath);
  assert.equal(f.facts().generic, 0); assert.equal(f.facts().starts, 1); assert.equal(f.facts().results, 1);
  const rows = (await f.feature.modelDownloadTasksUseCase.list({workspaceId, includeCompleted: true})).activities;
  assert.equal(rows.length, 1); assert.equal("localPath" in rows[0].model, false);
  assert.equal((await f.feature.modelRegistry.readRecordedModel(workspaceId, "model.1")).localPath, result.model.localPath);
  assert.equal(f.taskReconciler.status.pending, 1); f.finish(); await f.taskReconciler.reconcileNow();
  assert.equal(f.taskReconciler.status.pending, 0);
});

test("the existing imperative IPC handler preserves its authorized full response with original ownership", async t => {
  const f = await fixture(t);
  const result = await createDownloadModelIpcHandler(f.feature.downloadModelUseCase)({}, createDesktopModelDownloadRequest(command()));
  assert.equal(result.ok, true); if (!result.ok) throw new Error("Expected original Desktop result.");
  assert.equal(result.value.model.modelRecordId, "model.1"); assert.equal(result.value.download.localPath, "/synthetic/cache/model");
  assert.equal(f.facts().starts, 1); assert.equal(f.facts().generic, 0);
});

test("stored Desktop membership denies imperative issue and result saving after revocation", async t => {
  const f = await fixture(t); await f.revoke();
  await assert.rejects(f.feature.downloadModelUseCase.execute(command())); assert.equal(f.facts().starts + f.facts().generic, 0);
  const g = await fixture(t), prepare = g.runtimeTaskRegistry.prepareModelDownloadTask!;
  g.runtimeTaskRegistry.prepareModelDownloadTask = async request => {
    const task = await prepare(request), completed = task.readCompleted;
    task.readCompleted = async () => {const value = await completed(); await g.revoke(); return value;}; return task;
  };
  await assert.rejects(g.feature.downloadModelUseCase.execute(command()));
  assert.equal(await g.feature.modelRegistry.readRecordedModel(workspaceId, "model.1"), undefined);
  assert.equal(g.taskReconciler.status.pending, 1); g.finish(); await g.taskReconciler.reconcileNow();
  assert.equal(g.taskReconciler.status.pending, 0);
});

test("Desktop binds and seals the imperative owner and rejects foreign, readonly and missing-scope calls", async t => {
  const f = await fixture(t), owner = f.feature.modelDownloadTasksUseCase, policy = {timeoutMs: 2000, pollIntervalMs: 10};
  const property = Object.getOwnPropertyDescriptor(owner, "downloadDirect"); assert.equal(property?.writable, false); assert.equal(property?.configurable, false);
  await assert.rejects(owner.downloadDirect(command(), {organizationId: f.identity.organizationId, principalId: "foreign", modelWriteAuthorized: true}, policy));
  await assert.rejects(owner.downloadDirect(command(), {modelWriteAuthorized: false}, policy));
  await assert.rejects(f.feature.downloadModelUseCase.execute({...command(), workspaceId: undefined}));
  assert.equal(f.facts().starts + f.facts().generic, 0);
});

test("healthy legacy Desktop capability absence keeps one guarded imperative result", async t => {
  const f = await fixture(t, true), value = await f.feature.downloadModelUseCase.execute(command());
  assert.equal(value.model.localPath, "/synthetic/cache/model"); assert.equal(value.download.localPath, value.model.localPath);
  assert.equal(f.facts().generic, 1); assert.equal(f.facts().results, 1);
});

test("an unconfigured Desktop feature preserves the old direct runtime path", async t => {
  const f = await fixture(t); let calls = 0, startup = 0;
  const {validation, ...options} = f.options;
  const feature = composeDesktopModelFeature({...options, async getPythonRuntimeFoundation() {return {
    supervisor: {async start() {startup++;}}, runtimePort: {async ensureModelDownloaded() {calls++; return {
      provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40), downloaded: true,
      fromCache: false, localPath: "/synthetic/cache/model"};}}};}});
  assert.equal((await feature.downloadModelUseCase.execute(command())).model.localPath, "/synthetic/cache/model");
  assert.equal(calls, 1); assert.equal(startup, 1); assert.equal(f.facts().starts + f.facts().generic, 0);
});

test("Desktop preserves the existing twelve-hour caller deadline", async t => {
  const f = await fixture(t), original = globalThis.setTimeout, delays: number[] = [];
  globalThis.setTimeout = ((callback: any, delay: number, ...args: any[]) => {
    delays.push(delay); return Reflect.apply(original, globalThis, [callback, delay, ...args]);
  }) as typeof original;
  try {await f.feature.downloadModelUseCase.execute(command());} finally {globalThis.setTimeout = original;}
  assert.ok(delays.includes(12 * 60 * 60 * 1000));
});
