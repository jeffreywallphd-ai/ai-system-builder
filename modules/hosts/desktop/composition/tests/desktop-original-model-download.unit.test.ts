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
import {OriginalModelSettlementGroupService} from "../../../../application/services/headless-automation/original-model-settlement-group.service";
import type {OriginalModelDownloadOptions} from "../../../../application/use-cases/model/original-model-download";
import {createStartModelDownloadIpcHandler, createReadModelDownloadIpcHandler, createCompleteModelDownloadIpcHandler,
  createListModelDownloadsIpcHandler, createCancelModelDownloadIpcHandler} from "../../../../adapters/transport/ipc-electron/model/registerModelManagementIpc";
import {createDesktopModelDownloadStartRequest, createDesktopModelDownloadReadRequest, createDesktopModelDownloadCompleteRequest,
  createDesktopModelDownloadListRequest, createDesktopModelDownloadCancelRequest} from "../../../../contracts/ipc";

const workspaceId = createWorkspaceId("workspace.desktop-download"), at = "2026-12-07T00:00:00.000Z";
async function fixture(t: TestContext, legacy = false, retainSettlement?: OriginalModelDownloadOptions["retainSettlement"]) {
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
    validation: {identity, platform, workspaces, authorization,
      ...(retainSettlement ? {retainOriginalDownloadSettlement: retainSettlement} : {})}, async getArtifacts() {throw new Error("No Artifact initialization");},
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

test("Desktop captures the original download completion without expanding result permissions", async t => {
  const group = new OriginalModelSettlementGroupService(); let registrations = 0;
  const f = await fixture(t, false, witness => {registrations++; const ok = group.registerOriginal(witness); group.seal(); return ok;});
  assert.equal(registrations, 0); assert.equal(f.facts().resolutions, 0);
  const start = await f.feature.modelDownloadTasksUseCase.start(command()); assert.equal(registrations, 1);
  assert.equal(group.isSettled(), false); await f.revoke(); f.finish(); await f.taskReconciler.reconcileNow();
  const before = f.facts(); assert.equal(group.isSettled(), true); assert.deepEqual(f.facts(), before);
  await assert.rejects(f.feature.modelDownloadTasksUseCase.read({workspaceId, requestId: start.activity.requestId}));
  assert.equal(f.facts().generic, 0);
});

test("Desktop configured download retention refuses unbound fallback and callback replacement", async t => {
  const f = await fixture(t, true, () => true);
  await assert.rejects(f.feature.modelDownloadTasksUseCase.start(command())); assert.equal(f.facts().generic, 0);
  let replacements = 0; f.options.validation.retainOriginalDownloadSettlement = () => {replacements++; return true;};
  await assert.rejects(f.feature.modelDownloadTasksUseCase.start(command()));
  assert.equal(replacements + f.facts().generic + f.facts().starts, 0);
});

test("Desktop normal controls lazily use original download ownership and explicit guarded completion", async t => {
  const f = await fixture(t), owner = f.feature.modelDownloadTasksUseCase;
  assert.equal(f.facts().resolutions, 0);
  const started = await owner.start(command()), request = {workspaceId, requestId: started.activity.requestId};
  assert.equal(started.activity.startedAt, at); assert.equal(f.facts().starts, 1); assert.equal(f.facts().generic, 0);
  assert.equal((await owner.read(request)).activity.model, undefined);
  await f.taskReconciler.reconcileNow(); assert.equal(f.facts().results, 0);
  assert.equal(await f.feature.modelRegistry.readRecordedModel(workspaceId, "model.1"), undefined);
  const completed = await owner.complete(request);
  assert.equal(completed.activity.model.modelId, "synthetic/model"); assert.equal("localPath" in completed.activity.model, false);
  assert.equal((await f.feature.modelRegistry.readRecordedModel(workspaceId, "model.1")).localPath, "/synthetic/cache/model");
  assert.equal(await f.platform.readDocument("model-registry", "models.json"), undefined);
  assert.equal(f.taskReconciler.status.pending, 1); await f.taskReconciler.settleAfterRuntimeStop(["python"]);
  assert.equal(f.taskReconciler.status.pending, 1); f.finish(); await f.taskReconciler.reconcileNow();
  assert.equal(f.taskReconciler.status.pending, 0); assert.equal(f.facts().results, 1);
});

test("existing Desktop IPC envelopes work without renderer actor fields or permission grants", async t => {
  const f = await fixture(t), owner = f.feature.modelDownloadTasksUseCase;
  const started = await createStartModelDownloadIpcHandler(owner)({}, createDesktopModelDownloadStartRequest(command()));
  assert.equal(started.ok, true); if (!started.ok) throw new Error("Expected Desktop start.");
  const request = {workspaceId, requestId: started.value.activity.requestId};
  const read = await createReadModelDownloadIpcHandler(owner)({}, createDesktopModelDownloadReadRequest(request));
  assert.equal(read.ok, true); assert.equal(f.facts().results, 0);
  const listed = await createListModelDownloadsIpcHandler(owner)({}, createDesktopModelDownloadListRequest({workspaceId, includeCompleted: true}));
  assert.equal(listed.ok, true);
  const saved = await createCompleteModelDownloadIpcHandler(owner)({}, createDesktopModelDownloadCompleteRequest(request));
  assert.equal(saved.ok, true); if (!saved.ok) throw new Error("Expected Desktop completion.");
  assert.equal(saved.value.activity.model?.modelRecordId, "model.1");
  assert.doesNotMatch(JSON.stringify(saved), /synthetic\/cache|localPath/);
  const cancelled = await createCancelModelDownloadIpcHandler(owner)({}, createDesktopModelDownloadCancelRequest(request));
  assert.equal(cancelled.ok, true); assert.equal(f.facts().cancelled, 1); assert.equal(f.facts().generic, 0);
});

test("current stored Desktop permission denies original issue and Model saving without blocking physical observation", async t => {
  const f = await fixture(t); await f.revoke();
  await assert.rejects(f.feature.modelDownloadTasksUseCase.start(command()));
  assert.equal(f.facts().starts + f.facts().generic, 0); assert.equal(f.taskReconciler.status.pending, 0);
  const g = await fixture(t), owner = g.feature.modelDownloadTasksUseCase;
  const request = {workspaceId, requestId: (await owner.start(command())).activity.requestId};
  await g.revoke(); await assert.rejects(owner.read(request)); await assert.rejects(owner.complete(request));
  assert.equal(await g.feature.modelRegistry.readRecordedModel(workspaceId, "model.1"), undefined);
  assert.equal(g.facts().results, 0); g.finish(); await g.taskReconciler.reconcileNow();
  assert.equal(g.taskReconciler.status.pending, 0); assert.equal(g.facts().generic, 0);
});

test("Desktop Model registration rereads membership queued before the actual owned transaction", async t => {
  const f = await fixture(t), composition = composeDesktopModelValidation({configuration: f.options.validation,
    documents: f.documents, rootDirectory: f.options.storageRootDirectory, taskReconciler: f.taskReconciler,
    resolveTasks: async () => {throw new Error("No runtime initialization.");}});
  const control = await composition.originalDownload.prepareAdmission(command(), {...f.identity, modelWriteAuthorized: true});
  await control.assertAllowed();
  const selection = await f.feature.modelRegistry.readModelDownloadRegistrationSelection({workspaceId, modelRecordId: "model.1",
    provider: "huggingface", modelId: "synthetic/model"});
  let enter!: () => void, release!: () => void;
  const entered = new Promise<void>(r => {enter = r;}), held = new Promise<void>(r => {release = r;});
  const blocker = f.platform.runInTransaction(async owner => {
    enter(); await held;
    const repositories = createStructuredOrganizationRepositories(owner), membership = await repositories.memberships.readMembership(f.identity);
    assert.ok(membership); await repositories.memberships.saveMembership({...membership, status: "suspended"});
  });
  await entered;
  const pending = f.feature.modelRegistry.registerDownloadedModelIfCurrent({selection, control, request: {
    ...command(), source: "huggingface", artifactForm: "full-model", localPath: "/synthetic/cache/model"}});
  release(); await blocker; await assert.rejects(pending);
  assert.equal(await f.feature.modelRegistry.readRecordedModel(workspaceId, "model.1"), undefined);
  assert.equal(f.facts().resolutions, 0);
});

test("Desktop binding rejects explicit foreign or active authority and preserves explicit readonly calls", async t => {
  const f = await fixture(t), owner = f.feature.modelDownloadTasksUseCase;
  await assert.rejects(owner.start(command(), {organizationId: f.identity.organizationId, principalId: "principal.other", modelWriteAuthorized: true}));
  let getters = 0;
  await assert.rejects(owner.start(command(), {get principalId() {getters++; return f.identity.principalId;}}));
  assert.equal(getters, 0); assert.equal(f.facts().starts + f.facts().generic, 0);
  const request = {workspaceId, requestId: (await owner.start(command())).activity.requestId};
  await assert.rejects(owner.complete(request, {modelWriteAuthorized: false}));
  await assert.rejects(owner.cancel(request, {modelWriteAuthorized: false}));
  await owner.read(request, {modelWriteAuthorized: false}); assert.equal(f.facts().results, 0);
});

test("Desktop lifecycle shutdown and changed identity cannot turn host stop into original settlement", async t => {
  const f = await fixture(t), owner = f.feature.modelDownloadTasksUseCase;
  const request = {workspaceId, requestId: (await owner.start(command())).activity.requestId};
  await f.taskReconciler.cancelAndReconcile(); assert.equal(f.facts().cancelled, 1);
  await f.taskReconciler.settleAfterRuntimeStop(["python"]); assert.equal(f.taskReconciler.status.pending, 1);
  await assert.rejects(owner.read(request)); f.finish(); await f.taskReconciler.reconcileNow();
  assert.equal(f.taskReconciler.status.pending, 0);
  const g = await fixture(t); g.options.validation.identity = {...g.identity};
  await assert.rejects(g.feature.modelDownloadTasksUseCase.start(command())); assert.equal(g.facts().resolutions, 0);
});

test("Desktop healthy legacy download absence preserves guarded completion with current local policy", async t => {
  const f = await fixture(t, true), owner = f.feature.modelDownloadTasksUseCase;
  const request = {workspaceId, requestId: (await owner.start(command())).activity.requestId};
  assert.equal(f.facts().starts, 0); assert.equal(f.facts().generic, 1);
  assert.equal((await owner.read(request)).activity.model, undefined);
  assert.equal((await owner.complete(request)).activity.model.modelId, "synthetic/model");
  await owner.complete(request); assert.equal(f.facts().results, 1);
  const g = await fixture(t, true); await g.revoke(); await assert.rejects(g.feature.modelDownloadTasksUseCase.start(command()));
  assert.equal(g.facts().generic, 0);
});

test("Desktop archived workspace denies download before runtime resolution", async t => {
  const f = await fixture(t), workspace = (await f.workspaces.readWorkspace(workspaceId))!;
  await f.workspaces.saveWorkspace({...workspace, status: "archived"});
  await assert.rejects(f.feature.modelDownloadTasksUseCase.start(command()));
  assert.equal(f.facts().resolutions, 0); assert.equal(f.facts().starts + f.facts().generic, 0);
});

test("Desktop legacy fallback cannot dispatch after stored membership withdraws during lazy runtime selection", async t => {
  const f = await fixture(t, true), original = f.options.getRuntimeTaskFeatures;
  let selections = 0, revoked = false;
  f.options.getRuntimeTaskFeatures = async function () {
    const value = await original.call(f.options);
    selections++;
    if (selections === 2) {await f.revoke(); revoked = true;}
    return value;
  };
  await assert.rejects(f.feature.modelDownloadTasksUseCase.start(command()));
  assert.equal(revoked, true, "Actual membership withdrawal must precede the legacy delegate call");
  assert.equal(f.facts().generic, 0, "Legacy start dispatched after its stored authorization was withdrawn");
  assert.equal(f.facts().starts, 0);
});

test("a trusted legacy ACK still reaches its application observer when shutdown starts during issue", async t => {
  const f = await fixture(t, true), start = f.runtimeTaskRegistry.startTask;
  f.runtimeTaskRegistry.startTask = async function () {
    const reply = await start.call(f.runtimeTaskRegistry); f.taskReconciler.stopAccepting(); return reply;
  };
  await assert.rejects(f.feature.modelDownloadTasksUseCase.start(command()));
  assert.equal(f.facts().generic, 1); assert.equal(f.taskReconciler.status.pending, 1);
  await f.taskReconciler.settleAfterRuntimeStop(["python"]);
  assert.equal(f.taskReconciler.status.pending, 0); // Established acknowledged legacy-stop behavior only.
  assert.equal(f.facts().results, 0);
});

test("the fixed legacy download adapter refuses another task family before runtime lookup", async t => {
  const f = await fixture(t); let resolutions = 0;
  const policy = composeDesktopModelValidation({configuration: f.options.validation, documents: f.documents,
    rootDirectory: f.options.storageRootDirectory, taskReconciler: f.taskReconciler,
    resolveTasks: async () => {resolutions++; throw new Error("No unrelated runtime lookup.");}});
  await assert.rejects(policy.startLegacyDownload({workspaceId, taskType: TaskType.MODEL_VALIDATION, payload: {}}));
  assert.equal(resolutions, 0); assert.equal(f.facts().starts + f.facts().generic, 0);
});
