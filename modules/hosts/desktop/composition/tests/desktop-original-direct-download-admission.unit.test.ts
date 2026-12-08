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
  const ordinaryDirectDownloadAdmission = {...ordinaryQueuedDownloadAdmission, registeredClientId: "normal-direct-download-client"};
  const taskReconciler = new OwnedTaskReconcilerService({setTimeout: (() => ({unref() {}})) as never, clearTimeout: (() => {}) as never});
  t.after(() => taskReconciler.stopObservation());
  let hook: ((stage: string) => void | Promise<void>) | undefined;
  let status: "running" | "succeeded" | "failed" | "cancelled" = "succeeded";
  const forbidden = async (): Promise<never> => {generic++; throw new Error("No generic owner.");};
  const runtime: RuntimeTaskRegistryPort = {startTask: forbidden, getTaskStatus: forbidden, cancelTask: forbidden, listTasks: forbidden,
    ...(mode !== "legacy" ? {async prepareModelDownloadTask(request): Promise<PreparedRuntimeModelDownloadTask> {
      await hook?.("prepare"); if (mode === "unknown") throw new Error("Lost synthetic preparation reply.");
      let issued = false;
      return {async start() {issued = true; starts++; await hook?.("start"); return {requestId: mode === "wrong-ack" ? "foreign" : request.requestId!, status: "running"};},
        async read() {reads++; await hook?.("read"); return {requestId: request.requestId!, workspaceId, taskType: TaskType.MODEL_DOWNLOAD, concurrencyClass: "io", status};},
        async readCompleted() {results++; await hook?.("result"); return {provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40), downloaded: true, fromCache: false, localPath: "/synthetic/cache/model"};},
        async cancel() {cancelled++; await hook?.("cancel"); return {requestId: request.requestId!, status: "running", cancelled: false};},
        isSettled() {return physical;}, async refreshSettlement() {return physical;}, releaseUnused() {return !issued;}};
    }} satisfies Pick<RuntimeTaskRegistryPort, "prepareModelDownloadTask"> : {})};
  const options = {ordinaryDirectDownloadAdmission, ordinaryQueuedDownloadAdmission, storageRootDirectory: rootDirectory, now: () => at, documents,
    tokenProvider: () => undefined, taskReconciler, validation: {identity, platform, workspaces, authorization},
    async getArtifacts() {throw new Error("No Artifact startup.");}, async getPythonRuntimeFoundation() {throw new Error("No Python startup.");},
    async getRuntimeTaskFeatures() {resolutions++; return {runtimeTaskRegistry: runtime, modelDownloadCompletionPort: {readCompletedModelDownload: forbidden}, runtimeCapabilityGuard: {
      async requireCapabilityReady(capabilityId: any) {return createRuntimeCapabilityStatus({capabilityId, status: "ready"});}}};}};
  const feature = composeDesktopModelFeature(options);
  return {feature, options, platform, documents, taskReconciler, host, admission, identity,
    hook(value: typeof hook) {hook = value;}, status(value: typeof status) {status = value;}, finish() {physical = true;},
    facts: () => ({starts, reads, results, cancelled, generic, resolutions}),
    async revoke() {const repositories = createStructuredOrganizationRepositories(platform);
      const membership = await repositories.memberships.readMembership(identity); assert.ok(membership);
      await repositories.memberships.saveMembership({...membership, status: "suspended"});}};
}
function otherOwner(f: Awaited<ReturnType<typeof fixture>>): HeadlessAutomationOwner {
  return {hostIncarnationId: f.host, registeredClientId: "external-client", organizationId: f.identity.organizationId,
    principalId: f.identity.principalId, workspaceId, automationId: randomUUID(), isCurrent: () => true};
}

for (const backend of ["memory", "sqlite"] as const) test(`${backend}: Desktop direct response preserves authorized full data while physical work retains capacity`, async t => {
  const db = backend === "sqlite" ? new DatabaseSync(":memory:") : undefined;
  try {
    const f = await fixture(t, db); assert.equal(f.facts().resolutions, 0);
    const result = await f.feature.downloadModelUseCase.execute(command());
    assert.equal(result.model.modelRecordId, "model.1"); assert.equal(result.model.localPath, "/synthetic/cache/model");
    assert.equal(result.download.localPath, result.model.localPath);
    assert.equal((await f.feature.modelRegistry.readRecordedModel(workspaceId, "model.1")).localPath, result.model.localPath);
    const rows = (await f.feature.modelDownloadTasksUseCase.list({workspaceId, includeCompleted: true})).activities;
    assert.equal(rows.length, 1); assert.equal("localPath" in rows[0].model, false);
    assert.equal((await f.admission.acquire(otherOwner(f))).kind, "busy");
    assert.equal(await f.feature.observeOriginalOrdinaryDirectDownloadSettlement(), false);
    f.finish(); await f.taskReconciler.reconcileNow(); assert.equal(await f.feature.observeOriginalOrdinaryDirectDownloadSettlement(), true);
    const next = await f.admission.acquire(otherOwner(f)); assert.equal(next.kind, "admitted");
    if (next.kind === "admitted") assert.equal(await next.lease.retire(), "retired");
    assert.equal(f.facts().starts, 1); assert.equal(f.facts().generic, 0);
  } finally {db?.close();}
});

test("active external automation denies direct download before any runtime lookup", async t => {
  const f = await fixture(t), active = await f.admission.acquire(otherOwner(f)); assert.equal(active.kind, "admitted");
  await assert.rejects(f.feature.downloadModelUseCase.execute(command()));
  assert.equal(f.facts().resolutions + f.facts().starts + f.facts().generic, 0);
  if (active.kind === "admitted") assert.equal(await active.lease.retire(), "retired");
});

test("actual Desktop queued and direct modes cannot issue in parallel", async t => {
  const f = await fixture(t), first = await f.feature.modelDownloadTasksUseCase.start(command());
  await assert.rejects(f.feature.downloadModelUseCase.execute(command())); assert.equal(f.facts().starts, 1);
  await f.feature.modelDownloadTasksUseCase.complete({workspaceId, requestId: first.activity.requestId});
  f.finish(); await f.taskReconciler.reconcileNow(); assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), true);
  const result = await f.feature.downloadModelUseCase.execute(command()); assert.equal(result.model.modelRecordId, "model.1");
  await assert.rejects(f.feature.modelDownloadTasksUseCase.start(command())); assert.equal(f.facts().starts, 2);
  assert.equal(await f.feature.observeOriginalOrdinaryDirectDownloadSettlement(), true);
});

test("held private result keeps its original direct pins and blocks queued issue", async t => {
  const f = await fixture(t), entered = deferred(), held = deferred();
  f.hook(stage => {if (stage === "result") {entered.release(); return held.promise;}});
  const pending = f.feature.downloadModelUseCase.execute(command()); await entered.promise;
  try {f.finish(); assert.equal(await f.feature.observeOriginalOrdinaryDirectDownloadSettlement(), false);
    await assert.rejects(f.feature.modelDownloadTasksUseCase.start(command())); assert.equal(f.facts().starts, 1);}
  finally {held.release();}
  assert.equal((await pending).model.modelRecordId, "model.1"); await f.taskReconciler.reconcileNow();
  assert.equal(await f.feature.observeOriginalOrdinaryDirectDownloadSettlement(), true); assert.equal(f.facts().results, 1);
});

test("caller timeout retains the original pending status frame and invokes only its original Cancel", async t => {
  const f = await fixture(t), entered = deferred(), held = deferred();
  f.hook(stage => {if (stage === "read") {entered.release(); return held.promise;}});
  const pending = f.feature.modelDownloadTasksUseCase.downloadDirect(command(), {}, {timeoutMs: 1000, pollIntervalMs: 10});
  const denied = assert.rejects(pending, /timed out/); await entered.promise; await denied;
  try {f.finish(); assert.equal(await f.feature.observeOriginalOrdinaryDirectDownloadSettlement(), false);
    await assert.rejects(f.feature.modelDownloadTasksUseCase.start(command())); assert.equal(f.facts().starts, 1);}
  finally {held.release();}
  for (let i = 0; i < 80 && f.facts().cancelled === 0; i++) await new Promise<void>(done => setImmediate(done));
  await f.taskReconciler.reconcileNow(); assert.equal(f.facts().cancelled, 1);
  assert.equal(await f.feature.observeOriginalOrdinaryDirectDownloadSettlement(), true); assert.equal(f.facts().generic, 0);
});

test("wait policy and request are detached before the first authorization wait", async t => {
  const f = await fixture(t), policy = {timeoutMs: 2000, pollIntervalMs: 10}, request = command();
  const read = f.platform.readDocument.bind(f.platform); let changed = false;
  f.platform.readDocument = async function <T>(namespace: string, key: string) {
    const result = await read<T>(namespace, key);
    if (!changed) {changed = true; policy.timeoutMs = 0; policy.pollIntervalMs = 0; request.modelId = "changed/model";}
    return result;
  };
  const result = await f.feature.modelDownloadTasksUseCase.downloadDirect(request, {}, policy);
  assert.equal(changed, true); assert.equal(result.download.modelId, "synthetic/model"); assert.equal(f.facts().starts, 1);
});

test("native preparation refuses a changed private direct client before issue", async t => {
  const f = await fixture(t); f.hook(stage => {if (stage === "prepare") f.options.ordinaryDirectDownloadAdmission.registeredClientId = "changed";});
  await assert.rejects(f.feature.downloadModelUseCase.execute(command())); assert.equal(f.facts().starts + f.facts().generic, 0);
  assert.equal(await f.feature.observeOriginalOrdinaryDirectDownloadSettlement(), true);
});

test("permission loss at result retrieval prevents its save and disclosure but retains physical ownership", async t => {
  const f = await fixture(t); f.hook(stage => stage === "result" ? f.revoke() : undefined);
  await assert.rejects(f.feature.downloadModelUseCase.execute(command()));
  assert.equal(await f.feature.modelRegistry.readRecordedModel(workspaceId, "model.1"), undefined);
  assert.equal(await f.feature.observeOriginalOrdinaryDirectDownloadSettlement(), false);
  f.finish(); await f.taskReconciler.reconcileNow(); assert.equal(await f.feature.observeOriginalOrdinaryDirectDownloadSettlement(), true);
  assert.equal(f.facts().starts, 1); assert.equal(f.facts().generic, 0);
});

test("unavailable and unknown private preparations never adopt the legacy executor", async t => {
  for (const mode of ["legacy", "unknown", "wrong-ack"] as const) {
    const f = await fixture(t, undefined, mode); await assert.rejects(f.feature.downloadModelUseCase.execute(command()));
    assert.equal(f.facts().generic, 0); assert.equal(f.facts().starts, Number(mode === "wrong-ack"));
    f.finish(); await f.taskReconciler.reconcileNow();
    assert.equal(await f.feature.observeOriginalOrdinaryDirectDownloadSettlement(), mode !== "unknown");
  }
});

