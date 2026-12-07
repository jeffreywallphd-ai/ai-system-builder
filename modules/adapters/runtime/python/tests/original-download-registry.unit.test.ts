import assert from "node:assert/strict";
import test from "node:test";
import {createPythonRuntimeTaskRegistryAdapter} from "../createPythonRuntimeTaskRegistryAdapter";
import type {PythonRuntimePort, PythonModelDownloadTaskAdmission, PreparedPythonModelDownloadTask} from "../../../../application/ports/runtime";
import {TaskType} from "../../../../contracts/runtime";
import {createWorkspaceId} from "../../../../contracts/workspace";
const workspaceId = createWorkspaceId("workspace.download");
const command = (requestId = "download.original") => ({requestId, workspaceId, taskType: TaskType.MODEL_DOWNLOAD,
  payload: {provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40)}, metadata: {organizationId: "org.synthetic"}});
const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
function fixture() {
  let allowed = true, physical = false, captured: any, starts = 0, reads = 0, ready = 0, generic = 0, resolutions = 0;
  let hook: ((kind: string) => void | Promise<void>) | undefined;
  let admission: PythonModelDownloadTaskAdmission | undefined;
  const unavailable = async (): Promise<never> => {throw new Error("No unrelated operation");};
  const cap: PreparedPythonModelDownloadTask = {
    async start() {assert.equal(this, cap); starts++; await hook?.("start"); return {requestId: captured.requestId,
      taskType: captured.taskType, accepted: true, status: "running", metadata: captured.metadata};},
    async read() {assert.equal(this, cap); reads++; await hook?.("read"); return {requestId: captured.requestId,
      taskType: captured.taskType, status: "succeeded", data: {provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40), downloaded: true, fromCache: false, modelHandle: "synthetic-cache/model"}, metadata: captured.metadata};},
    async cancel() {assert.equal(this, cap); await hook?.("cancel"); return {requestId: captured.requestId, taskType: captured.taskType, status: "running", cancelled: false};},
    isSettled() {assert.equal(this, cap); return physical;},
    async refreshSettlement() {assert.equal(this, cap); await hook?.("refresh"); return physical;},
    releaseUnused() {assert.equal(this, cap); if (starts) return false; physical = true; return true;},
  };
  const runtime: PythonRuntimePort = {getHealthStatus: unavailable, getCapabilities: unavailable, getModelStatus: unavailable, unloadModels: unavailable,
    ensureModelDownloaded: unavailable, async resolveModelDownloadTaskResult(data) {assert.equal(this, runtime); resolutions++; await hook?.("resolve"); assert.equal((data as any).modelId, "synthetic/model"); return {provider: "transformers" as const, modelId: "synthetic/model", revision: "a".repeat(40), downloaded: true, fromCache: false, localPath: "/synthetic/cache/model"};},
    async startTask(input) {generic++; return {requestId: input.requestId, taskType: input.taskType, accepted: true, status: "running"};},
    async readTaskStatus(id) {generic++; return {requestId: id, taskType: "ensure-model-download", status: "running"};},
    async cancelTask(id) {generic++; return {requestId: id, status: "running", cancelled: false};},
    async prepareModelDownloadTask(input, control) {assert.equal(this, runtime); captured = input; admission = control; await hook?.("prepare"); return cap;},
  };
  const registry = createPythonRuntimeTaskRegistryAdapter(runtime, {async ensureRuntimeReady() {ready++; await hook?.("ready");}});
  const control = {assertCurrent() {if (!allowed) throw new Error("Original actor denied");}, async assertAllowed() {if (!allowed) throw new Error("Original policy denied");}};
  return {runtime, registry, cap, control, captured: () => captured, admission: () => admission!,
    prepare: async (input = command()) => {const task = await registry.prepareModelDownloadTask!(input, control); assert.ok(task); return task;},
    hook(value: typeof hook) {hook = value;}, deny() {allowed = false;}, allow() {allowed = true;}, finish() {physical = true;},
    facts: () => ({starts, reads, ready, generic, resolutions})};
}

test("download registry snapshots request, reserves identity before ordinary readiness and never uses generic dispatch", async () => {
  const f = fixture(), held = deferred(), entered = deferred(), raw = command();
  f.hook(async kind => {if (kind === "ready") {entered.release(); await held.promise;}});
  const preparing = f.prepare(raw); await entered.promise; raw.payload.modelId = "synthetic/changed";
  await assert.rejects(f.registry.startTask(command())); held.release(); const task = await preparing;
  assert.equal(f.captured().payload.modelId, "synthetic/model");
  assert.equal(f.captured().metadata.workspaceId, workspaceId); assert.equal(f.facts().ready, 1); assert.equal(f.facts().generic, 0);
  assert.equal(task.releaseUnused(), true); assert.equal(task.releaseUnused(), true); await assert.rejects(task.start());
});

test("download registry keeps original native proof separate from terminal status and generic APIs", async () => {
  const f = fixture(), task = await f.prepare(); await task.start();
  assert.equal((await task.read()).status, "succeeded"); assert.equal(task.isSettled(), false);
  await assert.rejects(f.registry.getTaskStatus(command().requestId)); await assert.rejects(f.registry.cancelTask(command().requestId));
  assert.deepEqual((await f.registry.listTasks({workspaceId})).tasks, []);
  assert.equal(await task.refreshSettlement(), false); f.finish(); assert.equal(await task.refreshSettlement(), true);
  assert.equal(f.facts().starts, 1); assert.equal(f.facts().generic, 0);
});

test("download registry retains terminal data after denied publication and lower retirement without reissue", async () => {
  const f = fixture(), task = await f.prepare(); await task.start(); f.finish();
  f.hook(kind => {if (kind === "read") {if (f.facts().reads > 1) throw new Error("Original lower receiver retired"); f.deny();}});
  await assert.rejects(task.read()); assert.equal(await task.refreshSettlement(), true);
  await assert.rejects(f.registry.getTaskStatus(command().requestId));
  f.allow(); const result = await task.read(); assert.ok(!("recordType" in result));
  assert.deepEqual(result.data, {provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40), downloaded: true, fromCache: false, modelHandle: "synthetic-cache/model"});
  assert.ok(Object.isFrozen(result)); assert.ok(Object.isFrozen(result.data)); assert.ok(Object.isFrozen(result.metadata));
  assert.equal(f.facts().reads, 1); assert.equal(f.facts().starts, 1); assert.equal(task.releaseUnused(), false);
});

test("download registry holds original pending start frame even after native proof arrives", async () => {
  const f = fixture(), task = await f.prepare(), held = deferred(), entered = deferred();
  f.hook(async kind => {if (kind === "start") {entered.release(); await held.promise;}});
  const starting = task.start(); await entered.promise; f.finish();
  assert.equal(await task.refreshSettlement(), false); assert.equal(task.isSettled(), false);
  held.release(); await starting; assert.equal(task.isSettled(), true);
});

test("malformed lower preparation stays retained and cannot authorize generic adoption", async () => {
  const f = fixture(); f.runtime.prepareModelDownloadTask = async () => null as never;
  const registry = createPythonRuntimeTaskRegistryAdapter(f.runtime, {ensureRuntimeReady: async () => {}});
  await assert.rejects(registry.prepareModelDownloadTask!(command(), f.control));
  await assert.rejects(registry.startTask(command())); await assert.rejects(registry.getTaskStatus(command().requestId));
  assert.equal(f.facts().generic, 0);
});

test("fixed download registry rejects ungranted payload fields and readiness method substitution", async () => {
  const f = fixture();
  await assert.rejects(f.prepare({...command(), payload: {...command().payload, reportOutputDirectory: "/synthetic/ungranted"}} as any));
  const g = fixture(); g.hook(kind => {if (kind === "ready") g.runtime.prepareModelDownloadTask = async () => {assert.fail("Substituted method");};});
  const task = await g.prepare(); assert.equal(task.isSettled(), true); assert.equal(task.releaseUnused(), true);
  await assert.rejects(task.start()); assert.equal(g.facts().starts, 0);
});

test("completed download paths remain private to the captured receiver after status and physical settlement", async () => {
  const f = fixture(), task = await f.prepare(); await task.start();
  const record = await task.read(); assert.ok(!("recordType" in record));
  assert.equal((record.data as any).localPath, undefined);
  f.finish(); assert.equal(await task.refreshSettlement(), true);
  assert.equal(await f.registry.readCompletedModelDownload(command().requestId), undefined);
  await assert.rejects(f.registry.startTask(command()));
  const result = await task.readCompleted(); assert.ok(result); assert.ok(Object.isFrozen(result));
  assert.equal(result.localPath, "/synthetic/cache/model"); assert.equal(result.modelId, "synthetic/model");
  assert.equal(f.facts().resolutions, 1); assert.equal(f.facts().generic, 0);
});

test("withdrawal after private resolution preserves exact completed bytes without a second resolver or native read", async () => {
  const f = fixture(), task = await f.prepare(); await task.start(); f.finish();
  f.hook(kind => {if (kind === "resolve") f.deny();});
  await assert.rejects(task.readCompleted()); assert.equal(f.facts().resolutions, 1);
  await task.refreshSettlement(); await assert.rejects(f.registry.startTask(command()));
  f.allow(); const result = await task.readCompleted(); assert.equal(result?.modelId, "synthetic/model");
  assert.equal(f.facts().resolutions, 1); assert.equal(f.facts().reads, 1);
});

test("wrong original native Model identity is rejected before cache resolution", async () => {
  for (const change of [{modelId: "synthetic/other"}, {revision: "b".repeat(40)}, {verifiedManifestDigest: "sha256:" + "a".repeat(64)}]) {
    const f = fixture(); f.cap.read = async () => ({requestId: f.captured().requestId, taskType: "ensure-model-download",
      status: "succeeded", metadata: f.captured().metadata, data: {provider: "transformers", modelId: "synthetic/model",
        revision: "a".repeat(40), downloaded: true, fromCache: false, modelHandle: "synthetic-cache/model", ...change}});
    const task = await f.prepare(); await task.start();
    await assert.rejects(task.readCompleted()); assert.equal(f.facts().resolutions, 0);
    await assert.rejects(f.registry.startTask(command()));
  }
});

test("unrelated private completed result, active resolver and relative path cannot grant completion", async () => {
  for (const change of [{modelId: "synthetic/other"}, {revision: "b".repeat(40)}, {localPath: "relative/model"},
    {verifiedManifestDigest: "sha256:" + "a".repeat(64)}]) {
    const f = fixture(); f.runtime.resolveModelDownloadTaskResult = async () => ({provider: "transformers", modelId: "synthetic/model",
      revision: "a".repeat(40), downloaded: true, fromCache: false, localPath: "/synthetic/cache/model", ...change});
    const registry = createPythonRuntimeTaskRegistryAdapter(f.runtime, {ensureRuntimeReady: async () => {}});
    const task = await registry.prepareModelDownloadTask!(command(), f.control); assert.ok(task); await task.start();
    await assert.rejects(task.readCompleted()); await assert.rejects(registry.startTask(command()));
  }
  const f = fixture(); let getters = 0;
  Object.defineProperty(f.runtime, "resolveModelDownloadTaskResult", {get() {getters++; return () => undefined;}});
  const registry = createPythonRuntimeTaskRegistryAdapter(f.runtime, {ensureRuntimeReady: async () => {}});
  await assert.rejects(registry.prepareModelDownloadTask!(command(), f.control)); assert.equal(getters, 0);
});

test("private completion coalesces concurrent reads and retains ownership through the final permission check", async () => {
  const f = fixture(), task = await f.prepare(), held = deferred(), entered = deferred(); await task.start(); f.finish();
  f.hook(async kind => {if (kind === "resolve") {entered.release(); await held.promise;}});
  const first = task.readCompleted(); await entered.promise; const second = task.readCompleted();
  assert.equal(first, second); await task.refreshSettlement(); assert.equal(task.isSettled(), false);
  await assert.rejects(f.registry.startTask(command())); held.release();
  assert.equal((await first)?.modelId, "synthetic/model"); assert.equal(await second, await first);
  assert.equal(task.isSettled(), true); assert.equal(f.facts().resolutions, 1);
});

test("a failed or unissued download cannot resolve a private completed Model", async () => {
  const unused = fixture(); unused.deny(); const refused = await unused.prepare();
  assert.equal(refused.releaseUnused(), true); assert.equal(await refused.readCompleted(), undefined);
  await assert.rejects(refused.start()); assert.equal(unused.facts().resolutions, 0);
  const failed = fixture(); failed.cap.read = async () => ({requestId: failed.captured().requestId,
    taskType: "ensure-model-download", status: "failed", metadata: failed.captured().metadata});
  const task = await failed.prepare(); await task.start(); failed.finish();
  assert.equal(await task.readCompleted(), undefined); assert.equal(failed.facts().resolutions, 0);
  assert.equal(await task.refreshSettlement(), true);
});

test("authorized private result after a denied terminal status retires a physically settled original association", async () => {
  const f = fixture(), task = await f.prepare(); await task.start();
  let denied = false;
  f.hook(kind => {if (kind === "read" && !denied) {denied = true; f.deny();}});
  await assert.rejects(task.read()); f.finish(); await task.refreshSettlement();
  await assert.rejects(f.registry.startTask(command()));
  f.allow(); assert.equal((await task.readCompleted())?.modelId, "synthetic/model");
  assert.equal(f.facts().reads, 1); assert.equal(f.facts().resolutions, 1);
  assert.ok(await f.prepare()); // Observe a new preparation only; start no second download.
  assert.equal(f.facts().ready, 2); assert.equal(f.facts().starts, 1);
});

test("a delivered private result still cannot retire a running original native download", async () => {
  const f = fixture(), task = await f.prepare(); await task.start();
  assert.equal((await task.readCompleted())?.modelId, "synthetic/model");
  assert.equal(task.isSettled(), false); assert.equal(await task.refreshSettlement(), false);
  await assert.rejects(f.registry.startTask(command()));
  f.finish(); assert.equal(await task.refreshSettlement(), true);
  assert.ok(await f.prepare()); // No second model start or physical resource is created.
  assert.equal(f.facts().starts, 1);
});
