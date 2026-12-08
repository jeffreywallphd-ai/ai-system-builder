import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {DurableAutomationAdmissionService} from "../../../../application/services/headless-automation/durable-automation-admission.service";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../../adapters/persistence/headless-automation";
import {createSqliteStructuredDocumentStore, migrateLocalSqliteDatabase} from "../../../../adapters/persistence/sqlite/sqlite-database";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {initializeLocalIdentityProfile} from "../../../../adapters/security/local-identity";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {OwnedTaskReconcilerService} from "../../../../application/services/runtime/owned-task-reconciler.service";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {TaskType, createRuntimeCapabilityStatus} from "../../../../contracts/runtime";
import type {RuntimeTaskRegistryPort, PreparedRuntimeModelDownloadTask} from "../../../../application/ports/runtime";
import type {HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";
import {composeDesktopModelFeature} from "../composeDesktopModelFeature";
import {composeDesktopWorkspaceAuthorization} from "../composeDesktopWorkspaceAuthorization";
import {composeDesktopModelValidation} from "../composeDesktopModelValidation";

const workspaceId = createWorkspaceId("workspace.normal-download"), at = "2026-12-08T00:00:00.000Z";
const command = () => ({workspaceId, provider: "huggingface" as const, modelId: "synthetic/model", modelRecordId: "model.1", revision: "a".repeat(40)});
function deferred() {let release!: () => void; const promise = new Promise<void>(done => {release = done;}); return {promise, release};}
async function fixture(t: TestContext, db?: DatabaseSync, mode: "normal" | "legacy" | "unknown" | "wrong-ack" = "normal") {
  const platform = createInMemoryStructuredDocumentStore(); let ids = 0, starts = 0, reads = 0, results = 0, cancelled = 0, generic = 0, resolutions = 0, physical = false;
  const identity = await initializeLocalIdentityProfile({documents: platform, organizationDisplayName: "Synthetic", principalDisplayName: "Synthetic", now: () => at, createId: () => "synthetic." + ++ids});
  const documents = platform.forOrganization(identity.organizationId), rootDirectory = "/synthetic/normal-download";
  const workspaces = createLocalWorkspaceRepository({rootDirectory, documents});
  await workspaces.saveWorkspace({workspaceId, organizationId: identity.organizationId, displayName: "Synthetic", status: "active", createdAt: at, updatedAt: at});
  const authorization = composeDesktopWorkspaceAuthorization({documents: platform, localIdentity: identity});
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  if (db) migrateLocalSqliteDatabase(db);
  const state = createStructuredAutomationAdmissionStateAdapter({documents: db ? createSqliteStructuredDocumentStore(db) : platform, hostIncarnationId: host, isHostCurrent: () => true});
  const admission = new DurableAutomationAdmissionService({hostIncarnationId: host, state, isAdmissionReady: () => true});
  const ordinaryQueuedDownloadAdmission = {admission, hostIncarnationId: host, registeredClientId: "normal-download-client"};
  const taskReconciler = new OwnedTaskReconcilerService({setTimeout: (() => ({unref() {}})) as never, clearTimeout: (() => {}) as never});
  t.after(() => taskReconciler.stopObservation());
  let hook: ((stage: string) => void | Promise<void>) | undefined;
  const forbidden = async (): Promise<never> => {generic++; throw new Error("No generic owner.");};
  const runtime: RuntimeTaskRegistryPort = {startTask: forbidden, getTaskStatus: forbidden, cancelTask: forbidden, listTasks: forbidden,
    ...(mode !== "legacy" ? {async prepareModelDownloadTask(request): Promise<PreparedRuntimeModelDownloadTask> {
      await hook?.("prepare"); if (mode === "unknown") throw new Error("Lost synthetic preparation reply.");
      let issued = false;
      return {async start() {issued = true; starts++; await hook?.("start"); return {requestId: mode === "wrong-ack" ? "foreign" : request.requestId!, status: "running"};},
        async read() {reads++; await hook?.("read"); return {requestId: request.requestId!, workspaceId, taskType: TaskType.MODEL_DOWNLOAD, concurrencyClass: "io", status: "succeeded"};},
        async readCompleted() {results++; await hook?.("result"); return {provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40), downloaded: true, fromCache: false, localPath: "/synthetic/cache/model"};},
        async cancel() {cancelled++; await hook?.("cancel"); return {requestId: request.requestId!, status: "running", cancelled: false};},
        isSettled() {return physical;}, async refreshSettlement() {return physical;}, releaseUnused() {return !issued;}};
    }} satisfies Pick<RuntimeTaskRegistryPort, "prepareModelDownloadTask"> : {})};
  const options = {ordinaryQueuedDownloadAdmission, storageRootDirectory: rootDirectory, now: () => at, documents,
    tokenProvider: () => undefined, taskReconciler, validation: {identity, platform, workspaces, authorization},
    async getArtifacts() {throw new Error("No Artifact startup.");}, async getPythonRuntimeFoundation() {throw new Error("No Python startup.");},
    async getRuntimeTaskFeatures() {resolutions++; return {runtimeTaskRegistry: runtime, modelDownloadCompletionPort: {readCompletedModelDownload: forbidden}, runtimeCapabilityGuard: {
      async requireCapabilityReady(capabilityId: any) {return createRuntimeCapabilityStatus({capabilityId, status: "ready"});}}};}};
  const feature = composeDesktopModelFeature(options);
  return {feature, options, platform, documents, taskReconciler, host, admission, identity,
    hook(value: typeof hook) {hook = value;}, finish() {physical = true;},
    facts: () => ({starts, reads, results, cancelled, generic, resolutions}),
    async revoke() {const repositories = createStructuredOrganizationRepositories(platform);
      const membership = await repositories.memberships.readMembership(identity); assert.ok(membership);
      await repositories.memberships.saveMembership({...membership, status: "suspended"});}};
}
function otherOwner(f: Awaited<ReturnType<typeof fixture>>): HeadlessAutomationOwner {
  return {hostIncarnationId: f.host, registeredClientId: "external-client", organizationId: f.identity.organizationId,
    principalId: f.identity.principalId, workspaceId, automationId: randomUUID(), isCurrent: () => true};
}

for (const backend of ["memory", "sqlite"] as const) test(`${backend}: actual Desktop queued download retains capacity after ACK and result registration until original physical settlement`, async t => {
  const db = backend === "sqlite" ? new DatabaseSync(":memory:") : undefined;
  try {
    const f = await fixture(t, db); assert.equal(f.facts().resolutions, 0);
    const started = await f.feature.modelDownloadTasksUseCase.start(command());
    assert.equal(started.activity.modelId, "synthetic/model"); assert.equal(started.activity.status, "running");
    const id = {workspaceId, requestId: started.activity.requestId};
    assert.equal((await f.admission.acquire(otherOwner(f))).kind, "busy");
    const complete = await f.feature.modelDownloadTasksUseCase.complete(id);
    assert.equal(complete.activity.status, "succeeded"); assert.equal(complete.activity.model.modelRecordId, "model.1");
    assert.equal((await f.feature.modelDownloadTasksUseCase.list({workspaceId, includeCompleted: true})).activities.length, 1);
    assert.equal((await f.feature.modelRegistry.readRecordedModel(workspaceId, "model.1")).modelId, "synthetic/model");
    assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), false);
    f.finish(); await f.taskReconciler.reconcileNow(); assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), true);
    const next = await f.admission.acquire(otherOwner(f)); assert.equal(next.kind, "admitted");
    if (next.kind === "admitted") assert.equal(await next.lease.retire(), "retired");
    assert.equal(f.facts().starts, 1); assert.equal(f.facts().generic, 0);
  } finally {db?.close();}
});

test("an active external owner denies normal queued download before runtime lookup", async t => {
  const f = await fixture(t), lease = await f.admission.acquire(otherOwner(f)); assert.equal(lease.kind, "admitted");
  await assert.rejects(f.feature.modelDownloadTasksUseCase.start(command()));
  assert.equal(f.facts().resolutions + f.facts().starts + f.facts().generic, 0);
  if (lease.kind === "admitted") assert.equal(await lease.lease.retire(), "retired");
});

test("private lineage change during native preparation denies Start and closes only unused ownership", async t => {
  const f = await fixture(t); f.hook(stage => {if (stage === "prepare") f.options.ordinaryQueuedDownloadAdmission.registeredClientId = "changed";});
  await assert.rejects(f.feature.modelDownloadTasksUseCase.start(command()));
  assert.equal(f.facts().starts + f.facts().generic, 0); assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), true);
});

test("revoked Start disclosure retains the original download without retry", async t => {
  const f = await fixture(t); f.hook(stage => stage === "start" ? f.revoke() : undefined);
  await assert.rejects(f.feature.modelDownloadTasksUseCase.start(command()));
  assert.equal(f.facts().starts, 1); assert.equal((await f.admission.acquire(otherOwner(f))).kind, "busy");
  assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), false);
  f.finish(); await f.taskReconciler.reconcileNow(); assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), true);
  assert.equal(f.facts().starts, 1);
});

test("original Cancel frame retains capacity even after native work becomes idle", async t => {
  const f = await fixture(t), started = await f.feature.modelDownloadTasksUseCase.start(command()), entered = deferred(), gate = deferred();
  f.hook(stage => {if (stage === "cancel") {entered.release(); return gate.promise;}});
  const cancelled = f.feature.modelDownloadTasksUseCase.cancel({workspaceId, requestId: started.activity.requestId});
  await entered.promise;
  try {f.finish(); assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), false);
    assert.equal((await f.admission.acquire(otherOwner(f))).kind, "busy");}
  finally {gate.release();}
  assert.equal((await cancelled).cancelled, false); await f.taskReconciler.reconcileNow();
  assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), true); assert.equal(f.facts().cancelled, 1);
});

test("unknown original preparation and wrong Start acknowledgement do not release or fall back", async t => {
  for (const mode of ["unknown", "wrong-ack"] as const) {
    const f = await fixture(t, undefined, mode); await assert.rejects(f.feature.modelDownloadTasksUseCase.start(command()));
    f.finish(); await f.taskReconciler.reconcileNow();
    assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), mode === "wrong-ack");
    assert.equal(f.facts().starts, Number(mode === "wrong-ack")); assert.equal(f.facts().generic, 0);
  }
});

test("unsupported private original runner refuses legacy execution", async t => {
  const f = await fixture(t, undefined, "legacy"); await assert.rejects(f.feature.modelDownloadTasksUseCase.start(command()));
  assert.equal(f.facts().generic + f.facts().starts, 0); assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), true);
});

test("foreign authority, missing workspace and unauthorized write deny before runtime/admission", async t => {
  for (const change of ["authority", "workspace", "write"] as const) {
    const f = await fixture(t);
    const request = {...command(), ...(change === "workspace" ? {workspaceId: createWorkspaceId("workspace.foreign")} : {})};
    await assert.rejects(f.feature.modelDownloadTasksUseCase.start(request,
      change === "authority" ? {principalId: "foreign"} : change === "write" ? {modelWriteAuthorized: false} : {}));
    assert.equal(f.facts().resolutions + f.facts().starts + f.facts().generic, 0);
    const lease = await f.admission.acquire(otherOwner(f)); assert.equal(lease.kind, "admitted");
    if (lease.kind === "admitted") assert.equal(await lease.lease.retire(), "retired");
  }
});

test("changed or asynchronous private download fence denies without running native work", async t => {
  const f = await fixture(t); let hooks = 0;
  const input = {configuration: f.options.validation, documents: f.documents, rootDirectory: f.options.storageRootDirectory,
    taskReconciler: f.taskReconciler, resolveTasks: async () => (await f.options.getRuntimeTaskFeatures()).runtimeTaskRegistry,
    assertDownloadCurrent() {hooks++;}};
  const selected = composeDesktopModelValidation(input); input.assertDownloadCurrent = () => {hooks++;};
  const authority = {...f.identity, modelWriteAuthorized: true};
  const access = await selected.originalDownload.prepareAdmission(command(), authority); await assert.rejects(access.assertAllowed()); assert.equal(hooks, 0);
  const asynchronous = composeDesktopModelValidation({...input, assertDownloadCurrent: () => Promise.reject(new Error("Bad private fence.")) as never});
  const denied = await asynchronous.originalDownload.prepareAdmission(command(), authority); await assert.rejects(denied.assertAllowed());
  await new Promise<void>(done => setImmediate(done)); assert.equal(f.facts().resolutions + f.facts().starts, 0);
});
