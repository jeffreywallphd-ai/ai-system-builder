import {DownloadModelUseCase} from "../download-model.use-case";
import {OriginalModelDownloadWait} from "../original-model-download-wait";
import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {OriginalModelDownloadTasks, type OriginalModelDownloadOptions} from "../original-model-download";
import {OwnedTaskReconcilerService} from "../../../services/runtime/owned-task-reconciler.service";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {createOrganizationId} from "../../../../contracts/organization";
import {TaskType} from "../../../../contracts/runtime";
import type {PreparedRuntimeModelDownloadTask, RuntimeTaskRegistryPort, PythonRuntimePort, PreparedPythonModelDownloadTask} from "../../../ports/runtime";
import {createPythonRuntimeTaskRegistryAdapter} from "../../../../adapters/runtime/python/createPythonRuntimeTaskRegistryAdapter";
import {createRuntimeTaskRegistryRouter} from "../../../../adapters/runtime/createRuntimeTaskRegistryRouter";
import {createLocalModelRegistryAdapter} from "../../../../adapters/persistence/model/createLocalModelRegistryAdapter";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";

import {ModelDownloadTasksUseCase} from "../model-download-tasks.use-case";
import type {ModelDownloadCompletionPort, ApprovedModelSourceDownloadPort} from "../../../ports/model";
import {readModelDownloadSource} from "../../../../contracts/model";
import {createHash} from "node:crypto";

const workspaceId = createWorkspaceId("workspace.original-download"), organizationId = createOrganizationId("org.original-download");
const actor = () => ({organizationId, principalId: "principal.synthetic", modelWriteAuthorized: true});
const command = () => ({workspaceId, modelRecordId: "model.1", modelId: "synthetic/model", provider: "huggingface" as const,
  revision: "a".repeat(40), displayName: "Synthetic", metadata: {note: "Original"}});
const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
async function fixture(t: TestContext) {
  const root = createInMemoryStructuredDocumentStore(), documents = root.forOrganization(organizationId);
  await root.writeDocument("download-policy", "allowed", {allowed: true});
  let allowed = true, physical = false, starts = 0, reads = 0, completions = 0, writes = 0, prepared = 0, generic = 0, serial = 0;
  let mode: "normal" | "legacy" | "malformed" | "unknown" | "wrong-ack" = "normal";
  let status: "running" | "succeeded" | "failed" | "cancelled" = "succeeded", cancels = 0;
  let hook: ((kind: string) => void | Promise<void>) | undefined, captured: any;
  let progress: any, selectedRuntime: RuntimeTaskRegistryPort | undefined;
  const models = createLocalModelRegistryAdapter({filePath: "/synthetic/never-used/models.json", documents, discovery: {enabled: false},
    now: () => "2026-12-07T00:00:00.000Z", validationPlatform: {documents: root, organizationId},
    validationPolicyContext(reader) {return {workspaces: {async readWorkspace() {return undefined;}},
      authorization: {async authorizeWorkspaceOperation() {
        if (!(await reader.readDocument<{allowed: boolean}>("download-policy", "allowed"))?.value.allowed) throw new Error("Synthetic stored policy denied.");
      }}};}});
  const write = models.registerDownloadedModelIfCurrent!;
  models.registerDownloadedModelIfCurrent = async function (input) {
    assert.equal(this, models); writes++; await hook?.("before-write");
    const result = await write.call(models, input); await hook?.("after-write"); return result;
  };
  const tasks = new OwnedTaskReconcilerService({setTimeout: (() => ({unref() {}})) as any, clearTimeout: (() => {}) as any});
  t.after(() => tasks.stopObservation());
  const denied = async (): Promise<never> => {generic++; throw new Error("No generic task adoption.");};
  const runtime: RuntimeTaskRegistryPort = {startTask: denied, getTaskStatus: denied, cancelTask: denied, listTasks: denied,
    async prepareModelDownloadTask(request) {
      assert.equal(this, runtime); prepared++; captured = structuredClone(request); await hook?.("prepare");
      if (mode === "legacy") return undefined;
      if (mode === "malformed") return null as never;
      if (mode === "unknown") throw new Error("Synthetic lost preparation reply.");
      let issued = false;
      const cap: PreparedRuntimeModelDownloadTask = {
        async start() {assert.equal(this, cap); issued = true; starts++; await hook?.("start");
          return {requestId: mode === "wrong-ack" ? "foreign" : request.requestId!, status: "running", metadata: {workspaceId}};},
        async read() {assert.equal(this, cap); reads++; await hook?.("read"); return {requestId: request.requestId!, workspaceId,
          taskType: TaskType.MODEL_DOWNLOAD, status, concurrencyClass: "io", progress};},
        async readCompleted() {assert.equal(this, cap); completions++; await hook?.("completed");
          return {provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40), downloaded: true,
            fromCache: false, localPath: "/synthetic/cache/model"};},
        async cancel() {assert.equal(this, cap); cancels++; await hook?.("cancel"); return {requestId: request.requestId!, status: "running", cancelled: false};},
        isSettled() {assert.equal(this, cap); return physical;}, async refreshSettlement() {assert.equal(this, cap); await hook?.("refresh"); return physical;},
        releaseUnused() {assert.equal(this, cap); return !issued;},
      }; return cap;
    }};
  const options: OriginalModelDownloadOptions = {taskReconciler: tasks, createId: () => "original.download." + (++serial),
    now: () => "2026-12-07T00:00:00.000Z", async resolveTasks() {await hook?.("resolve"); return selectedRuntime ?? runtime;},
    async prepareAdmission(_request, identity) {
      assert.equal(identity.organizationId, organizationId); assert.equal(identity.principalId, actor().principalId); await hook?.("admission");
      return {assertCurrent() {if (!allowed) throw new Error("Synthetic actor retired.");}, async assertAllowed(context) {
        await hook?.("allowed"); if (!allowed) throw new Error("Synthetic actor denied.");
        if (context) await context.authorization.authorizeWorkspaceOperation({workspace: {} as never, operation: "model.download", requiredScopes: ["model:write"]});
        else if (!(await root.readDocument<{allowed: boolean}>("download-policy", "allowed"))?.value.allowed) throw new Error("Synthetic policy denied.");
      }};
    }};
  const completion: ModelDownloadCompletionPort = {readCompletedModelDownload: denied};
  const makeUseCase = (overrides: Partial<OriginalModelDownloadOptions> = {}, source?: ApprovedModelSourceDownloadPort) => new ModelDownloadTasksUseCase({
    taskReconciler: tasks, runtimeTaskRegistry: runtime, modelRegistry: models, modelDownloadCompletion: completion,
    originalDownload: {...options, ...overrides}, approvedModelSourceDownload: source});
  const owner = makeUseCase();
  const start = () => owner.start(command(), actor());
  const read = (id: string) => owner.read({workspaceId, requestId: id}, actor());
  return {root, documents, models, tasks, runtime, options, completion, makeUseCase, owner, start, read, captured: () => captured,
    hook(value: typeof hook) {hook = value;}, mode(value: typeof mode) {mode = value;}, status(value: typeof status) {status = value;},
    useRuntime(value: RuntimeTaskRegistryPort) {selectedRuntime = value;},
    progress(value: any) {progress = value;}, deny() {allowed = false;}, allow() {allowed = true;}, finish() {physical = true;},
    facts: () => ({starts, reads, completions, writes, prepared, generic, cancels})};
}
function legacy(f: Awaited<ReturnType<typeof fixture>>, id = "legacy.download") {
  let starts = 0, reads = 0, completions = 0, cancels = 0;
  f.mode("legacy");
  f.runtime.startTask = async () => {starts++; return {requestId: id, status: "running"};};
  f.runtime.getTaskStatus = async requestId => {reads++; return {requestId, workspaceId, taskType: TaskType.MODEL_DOWNLOAD, status: "succeeded", concurrencyClass: "io"};};
  f.runtime.cancelTask = async requestId => {cancels++; return {requestId, status: "succeeded", cancelled: false};};
  f.runtime.listTasks = async () => ({tasks: [{requestId: id, workspaceId, taskType: TaskType.MODEL_DOWNLOAD, status: "succeeded", concurrencyClass: "io"}]});
  f.completion.readCompletedModelDownload = async () => {completions++; return {provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40),
    downloaded: true, fromCache: false, localPath: "/synthetic/cache/model"};};
  return () => ({starts, reads, completions, cancels});
}

const waitPolicy = () => ({timeoutMs: 2000, pollIntervalMs: 10});
const direct = (f: Awaited<ReturnType<typeof fixture>>, request = command()) => f.owner.downloadDirect(request, actor(), waitPolicy());

test("imperative execution reuses one original task and returns its full acknowledged Model and download", async t => {
  const f = await fixture(t), value = await direct(f);
  assert.equal(value.model.localPath, "/synthetic/cache/model");
  assert.equal(value.download.localPath, "/synthetic/cache/model");
  assert.equal(value.download.revision, command().revision);
  assert.equal(value.model.metadata?.note, "Original");
  assert.equal(f.facts().starts, 1); assert.equal(f.facts().writes, 1); assert.equal(f.facts().generic, 0);
  const id = "original.download.1";
  const activity = (await f.owner.read({workspaceId, requestId: id}, actor())).activity;
  assert.equal("localPath" in activity.model!, false);
  assert.equal("validationReportPath" in activity.model!, false);
  assert.equal(f.tasks.status.pending, 1);
  f.finish(); await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 0);
});

test("the existing imperative facade optionally uses the same owner without calling the old downloader or unguarded writer", async t => {
  const f = await fixture(t);
  const useCase = new DownloadModelUseCase({modelRegistry: f.models,
    modelDownloader: {async ensureModelDownloaded() {throw new Error("Old downloader must not run.");}},
    originalDownload: {owner: f.owner, authority: actor(), wait: waitPolicy()}});
  assert.equal((await useCase.execute(command())).model.modelRecordId, "model.1");
  assert.equal(f.facts().starts, 1); assert.equal(f.facts().writes, 1);
});

test("healthy legacy capability absence retains full results and one guarded write", async t => {
  const f = await fixture(t), counts = legacy(f), value = await direct(f);
  assert.equal(value.model.localPath, "/synthetic/cache/model"); assert.equal(value.download.localPath, value.model.localPath);
  assert.equal(f.facts().writes, 1); assert.equal(counts().starts, 1);
  const rows = (await f.owner.list({workspaceId, includeCompleted: true}, actor())).activities;
  assert.equal(rows.length, 1); assert.equal("localPath" in rows[0].model!, false);
});

test("configured direct execution rejects missing workspace, foreign authority, read-only and active input before effects", async t => {
  const f = await fixture(t);
  await assert.rejects(f.owner.downloadDirect({...command(), workspaceId: undefined}, actor(), waitPolicy()));
  await assert.rejects(f.owner.downloadDirect(command(), {...actor(), modelWriteAuthorized: false}, waitPolicy()));
  await assert.rejects(f.owner.downloadDirect(command(), {...actor(), principalId: "foreign"}, waitPolicy()));
  let touched = 0;
  await assert.rejects(f.owner.downloadDirect({...command(), metadata: {get note() {touched++; return "active";}}}, actor(), waitPolicy()));
  assert.equal(touched, 0); assert.equal(f.facts().starts, 0); assert.equal(f.facts().writes, 0);
});

test("request and authority snapshots survive mutation while original admission is awaited", async t => {
  const f = await fixture(t), request = command(), identity = actor(), held = deferred(), entered = deferred();
  f.hook(async kind => {if (kind === "resolve") {entered.release(); await held.promise;}});
  const downloading = f.owner.downloadDirect(request, identity, waitPolicy()); await entered.promise;
  request.metadata.note = "changed"; identity.principalId = "foreign"; request.modelId = "foreign/model";
  held.release(); const value = await downloading;
  assert.equal(value.model.modelId, "synthetic/model"); assert.equal(value.model.metadata?.note, "Original");
});

test("a timeout during a stuck original status read only requests the exact owner's Cancel and retains native work", async t => {
  const f = await fixture(t), held = deferred();
  f.hook(async kind => {if (kind === "read") await held.promise;});
  try {
    await assert.rejects(f.owner.downloadDirect(command(), actor(), {timeoutMs: 1000, pollIntervalMs: 10}), /timed out/);
    await new Promise<void>(r => setImmediate(r));
    assert.equal(f.facts().cancels, 1); assert.equal(f.facts().writes, 0); assert.equal(f.tasks.status.pending, 1);
  } finally {held.release();}
  await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 1);
  f.finish(); await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 0);
});

test("a timeout during private result retrieval cannot abandon its original frame or publish a result", async t => {
  const f = await fixture(t), held = deferred(), entered = deferred();
  f.hook(async kind => {if (kind === "completed") {entered.release(); await held.promise;}});
  const downloading = f.owner.downloadDirect(command(), actor(), {timeoutMs: 1000, pollIntervalMs: 10});
  const rejected = assert.rejects(downloading, /timed out/);
  await entered.promise; f.finish(); assert.equal(f.tasks.status.pending, 1);
  try {await rejected; assert.equal(f.tasks.status.pending, 1);}
  finally {held.release();}
  await new Promise<void>(r => setImmediate(r)); await f.tasks.reconcileNow();
  assert.equal(f.tasks.status.pending, 0);
});

test("post-write permission denial preserves the acknowledged result without repeating registration", async t => {
  const f = await fixture(t);
  f.hook(kind => {if (kind === "after-write") f.deny();});
  await assert.rejects(direct(f)); assert.equal(f.facts().writes, 1);
  f.hook(undefined); f.allow();
  const result = await f.owner.complete({workspaceId, requestId: "original.download.1"}, actor());
  assert.equal(result.activity.model?.modelRecordId, "model.1"); assert.equal(f.facts().writes, 1);
});

test("an unknown write remains sticky and the direct operation does not retry or adopt a shared Model row", async t => {
  const f = await fixture(t); f.hook(kind => {if (kind === "after-write") throw new Error("Lost stored reply.");});
  await assert.rejects(direct(f)); f.hook(undefined);
  await assert.rejects(f.owner.complete({workspaceId, requestId: "original.download.1"}, actor()));
  assert.equal(f.facts().writes, 1); assert.equal(f.tasks.status.pending, 1);
});

test("a failed original task never produces a saved Model", async t => {
  const f = await fixture(t); f.status("failed"); await assert.rejects(direct(f), /could not be completed/);
  assert.equal(f.facts().writes, 0); assert.equal(f.facts().completions, 0); assert.equal(f.tasks.status.pending, 1);
});

test("active direct results cannot be evicted by history pressure after another reader completes them", async t => {
  const f = await fixture(t), entered = deferred(); f.status("running");
  f.hook(kind => {if (kind === "read") entered.release();});
  const downloading = f.owner.downloadDirect(command(), actor(), {timeoutMs: 5000, pollIntervalMs: 500});
  await entered.promise; await new Promise<void>(r => setImmediate(r));
  f.status("succeeded"); f.finish();
  await f.owner.complete({workspaceId, requestId: "original.download.1"}, actor()); await f.tasks.reconcileNow();
  for (let n = 0; n < 103; n++) {
    const id = (await f.start()).activity.requestId;
    await f.owner.complete({workspaceId, requestId: id}, actor()); await f.tasks.reconcileNow();
  }
  const first = await downloading; assert.equal(first.model.localPath, "/synthetic/cache/model");
  assert.equal(f.facts().writes, 104);
});

test("invalid trusted wait settings fail before starting any work", async t => {
  const f = await fixture(t);
  for (const value of [{timeoutMs: 0, pollIntervalMs: 10}, {timeoutMs: 2147483648, pollIntervalMs: 10},
    {timeoutMs: 1000, pollIntervalMs: 0}, {timeoutMs: 1000, pollIntervalMs: 10001}])
    await assert.rejects(f.owner.downloadDirect(command(), actor(), value));
  assert.equal(f.facts().starts, 0);
  assert.throws(() => new OriginalModelDownloadWait({timeoutMs: 1000, get pollIntervalMs(): number {throw new Error("Active");}}));
});

test("active legacy direct call uses its acknowledged cached result after native history retirement", async t => {
  const f = await fixture(t), counts = legacy(f), firstRead = deferred(); let initial = true;
  f.runtime.getTaskStatus = async requestId => {
    if (initial) {initial = false; firstRead.release(); return {requestId, workspaceId, taskType: TaskType.MODEL_DOWNLOAD, status: "running", concurrencyClass: "io"};}
    return {requestId, workspaceId, taskType: TaskType.MODEL_DOWNLOAD, status: "succeeded", concurrencyClass: "io"};
  };
  const downloading = f.owner.downloadDirect(command(), actor(), {timeoutMs: 2000, pollIntervalMs: 200});
  const result = assert.doesNotReject(async () => {
    const value = await downloading;
    assert.equal(value.download.localPath, "/synthetic/cache/model");
    assert.equal(value.model.localPath, value.download.localPath);
  });
  await firstRead.promise; await new Promise<void>(resolve => setImmediate(resolve));
  await f.owner.complete({workspaceId, requestId: "legacy.download"}, actor());
  assert.equal(f.facts().writes, 1);
  f.runtime.getTaskStatus = async () => {throw new Error("Original native history retired after acknowledged completion");};
  f.completion.readCompletedModelDownload = async () => {throw new Error("Original native completion retired after acknowledged completion");};
  await result; assert.equal(f.facts().writes, 1); assert.equal(counts().starts, 1);
});

test("legacy completion acknowledged during the final status reply needs no further native lookup", async t => {
  const f = await fixture(t), counts = legacy(f); let first = true;
  f.runtime.getTaskStatus = async requestId => {
    if (first) {
      first = false; await f.owner.complete({workspaceId, requestId}, actor());
      f.runtime.getTaskStatus = async () => {throw new Error("Retired history");};
      f.completion.readCompletedModelDownload = async () => {throw new Error("Retired completion");};
    }
    return {requestId, workspaceId, taskType: TaskType.MODEL_DOWNLOAD, status: "succeeded", concurrencyClass: "io"};
  };
  assert.equal((await direct(f)).model.localPath, "/synthetic/cache/model");
  assert.equal(f.facts().writes, 1); assert.equal(counts().starts, 1);
});

test("retained legacy results still require current permission before delivery", async t => {
  const f = await fixture(t); legacy(f); const firstRead = deferred(); let initial = true;
  f.runtime.getTaskStatus = async requestId => {
    const status = initial ? "running" : "succeeded"; initial = false; firstRead.release();
    return {requestId, workspaceId, taskType: TaskType.MODEL_DOWNLOAD, status, concurrencyClass: "io"};
  };
  const downloading = f.owner.downloadDirect(command(), actor(), {timeoutMs: 2000, pollIntervalMs: 200});
  const denied = assert.rejects(downloading);
  await firstRead.promise; await new Promise<void>(resolve => setImmediate(resolve));
  await f.owner.complete({workspaceId, requestId: "legacy.download"}, actor()); f.deny();
  await denied; assert.equal(f.facts().writes, 1);
});
