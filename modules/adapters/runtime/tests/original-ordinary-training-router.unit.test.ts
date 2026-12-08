import assert from "node:assert/strict";
import test from "node:test";
import type {PreparedRuntimeOrdinaryTrainingTask, RuntimeTaskRegistryPort, PythonRuntimePort, PreparedPythonOrdinaryTrainingTask} from "../../../application/ports/runtime";
import {TaskType} from "../../../contracts/runtime";
import {createWorkspaceId} from "../../../contracts/workspace";
import {createRuntimeTaskRegistryRouter} from "../createRuntimeTaskRegistryRouter";
import {createDesktopRuntimeTaskRegistry} from "../../../hosts/desktop/composition/composeDesktopRuntimeTaskRegistry";
import {createPythonRuntimeTaskRegistryAdapter} from "../python/createPythonRuntimeTaskRegistryAdapter";
import {captureModelOrdinaryTrainingPayload, capturePassiveModelData} from "../modelTaskData";

const workspaceId = createWorkspaceId("workspace.training");
const command = (requestId = "training.original") => ({requestId, workspaceId, taskType: TaskType.MODEL_TRAINING,
  payload: {baseModel: {provider: "transformers", localPath: "/synthetic/model"},
    datasets: [{artifactId: "dataset", splitRole: "train", path: "/synthetic/dataset.jsonl"}],
    method: "full-finetune", commonParameters: {maxSteps: 1}, output: {outputModelName: "synthetic-trained"}}});
const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
function fixture(desktop = false) {
  let live = true, physical = false, starts = 0, reads = 0, generic = 0, imageCalls = 0, prepared = 0;
  let captured = command(), hook: ((kind: string) => void | Promise<void>) | undefined;
  const cap: PreparedRuntimeOrdinaryTrainingTask = {
    async start() {assert.equal(this, cap); starts++; await hook?.("start"); return {requestId: captured.requestId, status: "running"};},
    async read() {assert.equal(this, cap); reads++; await hook?.("read"); return {requestId: captured.requestId, workspaceId,
      taskType: TaskType.MODEL_TRAINING, concurrencyClass: "cpu-light", status: "succeeded", data: {runId: captured.requestId, status: "succeeded"}};},
    async cancel() {assert.equal(this, cap); await hook?.("cancel"); return {requestId: captured.requestId, status: "running", cancelled: false};},
    isSettled() {assert.equal(this, cap); return physical;},
    async refreshSettlement() {assert.equal(this, cap); await hook?.("refresh"); return physical;},
    releaseUnused() {assert.equal(this, cap); if (starts) return false; physical = true; return true;},
  };
  const python: RuntimeTaskRegistryPort = {
    async startTask(input) {generic++; return {requestId: input.requestId!, status: "queued"};},
    async getTaskStatus(requestId) {generic++; return {recordType: "not-found", requestId, status: "unknown", concurrencyClass: "unknown",
      error: {code: "runtime_task_not_found", message: "Synthetic missing task", retryable: false}};},
    async cancelTask(requestId) {generic++; return {requestId, status: "unknown", cancelled: false};},
    async listTasks() {generic++; return {tasks: []};},
    async prepareOrdinaryTrainingTask(input) {assert.equal(this, python); prepared++; captured = input as typeof captured;
      await hook?.("prepare"); return cap;},
  };
  const image: RuntimeTaskRegistryPort = {
    async startTask(input) {imageCalls++; return {requestId: input.requestId!, status: "queued"};},
    async getTaskStatus(requestId) {imageCalls++; return {recordType: "not-found", requestId, status: "unknown", concurrencyClass: "unknown",
      error: {code: "runtime_task_not_found", message: "Synthetic missing image", retryable: false}};},
    async cancelTask(requestId) {imageCalls++; return {requestId, status: "unknown", cancelled: false};},
    async listTasks() {imageCalls++; return {tasks: []};},
  };
  const router = desktop ? createDesktopRuntimeTaskRegistry({pythonRuntimeTaskRegistry: python, imageRuntimeTaskRegistry: image})
    : createRuntimeTaskRegistryRouter({python, image});
  const admission = {assertCurrent() {if (!live) throw new Error("Retired original actor");},
    async assertAllowed() {if (!live) throw new Error("Original policy denied");}};
  return {python, image, router, admission, cap, captured: () => captured,
    async prepare(input = command()) {const task = await router.prepareOrdinaryTrainingTask!(input, admission); assert.ok(task); return task;},
    hook(value: typeof hook) {hook = value;}, deny() {live = false;}, allow() {live = true;}, finish() {physical = true;},
    facts: () => ({starts, reads, generic, imageCalls, prepared})};
}

test("shared and Desktop training routers preserve exact original request and separate physical proof from result custody", async () => {
  for (const desktop of [false, true]) {
    const f = fixture(desktop), task = await f.prepare(); await task.start();
    assert.equal(f.captured().taskType, TaskType.MODEL_TRAINING);
    assert.equal((await task.read()).status, "succeeded"); assert.equal(task.isSettled(), false);
    assert.equal((await f.router.getTaskStatus(command().requestId)).status, "unknown");
    assert.equal((await f.router.cancelTask(command().requestId)).cancelled, false);
    assert.equal(f.facts().generic + f.facts().imageCalls, 0);
    f.finish(); assert.equal(await task.refreshSettlement(), true); assert.equal(task.releaseUnused(), false);
  }
});

test("training router preserves original terminal bytes across withdrawn publication and retired lower custody", async () => {
  const f = fixture(), task = await f.prepare(); await task.start(); f.finish();
  f.hook(kind => {if (kind === "read") {if (f.facts().reads > 1) throw new Error("Lower result retired"); f.deny();}});
  await assert.rejects(task.read()); assert.equal(await task.refreshSettlement(), true);
  assert.equal((await f.router.getTaskStatus(command().requestId)).status, "unknown");
  await assert.rejects(f.router.startTask(command()));
  f.allow(); const result = await task.read(); assert.ok(!("recordType" in result));
  assert.deepEqual(result.data, {runId: command().requestId, status: "succeeded"});
  assert.ok(Object.isFrozen(result)); assert.ok(Object.isFrozen(result.data));
  assert.equal(f.facts().reads, 1); assert.equal(f.facts().starts, 1);
});

test("training identity is reserved before preparation; snapshots and generic barriers survive an awaited handoff", async () => {
  const f = fixture(), held = deferred(), entered = deferred(), input = command();
  f.hook(async kind => {if (kind === "prepare") {entered.release(); await held.promise;}});
  const preparing = f.prepare(input); await entered.promise; input.payload.baseModel.localPath = "/synthetic/changed";
  await assert.rejects(f.router.startTask(command()));
  assert.equal((await f.router.getTaskStatus(command().requestId)).status, "unknown");
  assert.equal((await f.router.cancelTask(command().requestId)).cancelled, false);
  held.release(); const task = await preparing; assert.equal(f.captured().payload.baseModel.localPath, "/synthetic/model");
  assert.equal(task.releaseUnused(), true); assert.equal(f.facts().generic + f.facts().imageCalls, 0);
});

test("pending training start, read, cancel and settlement frames retain the original router association", async () => {
  for (const kind of ["start", "read", "cancel", "refresh"] as const) {
    const f = fixture(), task = await f.prepare(), held = deferred(), entered = deferred();
    if (kind !== "start") await task.start();
    f.hook(async operation => {if (operation === kind) {entered.release(); await held.promise;}});
    const operation = kind === "refresh" ? task.refreshSettlement() : task[kind](); await entered.promise; f.finish();
    assert.equal(task.isSettled(), false); await assert.rejects(f.router.startTask(command()));
    held.release(); await operation;
    if (!task.isSettled()) await task.refreshSettlement(); assert.equal(task.isSettled(), true);
  }
});

test("lost training ACK retains only original cancellation and physical observation without generic fallback", async () => {
  const f = fixture(), task = await f.prepare();
  f.hook(kind => {if (kind === "start") throw new Error("Synthetic lost ACK");});
  await assert.rejects(task.start()); f.deny(); await assert.rejects(task.read());
  assert.equal((await task.cancel()).cancelled, false); assert.equal(task.isSettled(), false);
  f.finish(); assert.equal(await task.refreshSettlement(), true); await assert.rejects(f.router.startTask(command()));
  f.allow(); assert.equal((await task.read()).status, "succeeded");
  assert.equal(f.facts().starts, 1); assert.equal(f.facts().generic + f.facts().imageCalls, 0);
});

test("training router rejects active methods, inherited producers and ungranted payload before invoking them", async () => {
  const f = fixture(); let getters = 0;
  await assert.rejects(f.prepare({...command(), payload: {...command().payload, reportOutputDirectory: "/synthetic/ungranted"}} as any));
  assert.equal(f.facts().prepared, 0);
  Object.defineProperty(f.python, "prepareOrdinaryTrainingTask", {get() {getters++; return undefined;}});
  assert.throws(() => createRuntimeTaskRegistryRouter({python: f.python, image: f.image})); assert.equal(getters, 0);
  const g = fixture(), inherited = Object.create({prepareOrdinaryTrainingTask: g.python.prepareOrdinaryTrainingTask});
  Object.assign(inherited, {startTask: g.python.startTask, getTaskStatus: g.python.getTaskStatus,
    cancelTask: g.python.cancelTask, listTasks: g.python.listTasks});
  assert.throws(() => createRuntimeTaskRegistryRouter({python: inherited, image: g.image}));
});

test("composed Python registry and shared router keep the fixed worker training family and original receiver", async () => {
  let captured: any, starts = 0, physical = false;
  const unavailable = async (): Promise<never> => {throw new Error("No generic or unrelated operation");};
  const cap: PreparedPythonOrdinaryTrainingTask = {async start() {assert.equal(this, cap); starts++; return {requestId: captured.requestId, taskType: captured.taskType, accepted: true, status: "running"};},
    async read() {assert.equal(this, cap); return {requestId: captured.requestId, taskType: captured.taskType, status: "succeeded" as const,
      metadata: captured.metadata, data: {runId: captured.requestId, status: "succeeded"}};},
    cancel: unavailable, isSettled: () => physical, refreshSettlement: async () => physical, releaseUnused: () => starts === 0};
  const runtime: PythonRuntimePort = {getHealthStatus: unavailable, getCapabilities: unavailable, getModelStatus: unavailable,
    unloadModels: unavailable, ensureModelDownloaded: unavailable, resolveModelDownloadTaskResult: unavailable,
    startTask: unavailable, readTaskStatus: unavailable, cancelTask: unavailable,
    async prepareOrdinaryTrainingTask(input) {assert.equal(this, runtime); captured = input; return cap;}};
  const registry = createPythonRuntimeTaskRegistryAdapter(runtime, {ensureRuntimeReady: async () => {}}), image = fixture().image;
  const router = createRuntimeTaskRegistryRouter({python: registry, image});
  const task = await router.prepareOrdinaryTrainingTask!(command(), {assertCurrent() {}, async assertAllowed() {}}); assert.ok(task);
  await task.start(); assert.equal(captured.taskType, "train-model"); assert.equal(captured.metadata.workspaceId, workspaceId);
  const result = await task.read(); assert.ok(!("recordType" in result));
  assert.equal(result.taskType, TaskType.MODEL_TRAINING); assert.equal(result.workspaceId, workspaceId);
  assert.equal(task.isSettled(), false); physical = true; assert.equal(await task.refreshSettlement(), true); assert.equal(starts, 1);
});

test("neutral Model codec preserves bounded normal training recipes and rejects private selectors", () => {
  const payload = captureModelOrdinaryTrainingPayload(command().payload); assert.ok(Object.isFrozen(payload));
  for (const extra of [{approvedLocal: {}}, {sourceTransfer: {}}, {originalCompletion: {}}, {method: "other"},
    {datasets: [{artifactId: "dataset", splitRole: "other"}]}, {baseModel: null}, {output: null}])
    assert.throws(() => captureModelOrdinaryTrainingPayload({...command().payload, ...extra}));
  for (const method of ["lora", "qlora", "full-finetune"])
    assert.equal(captureModelOrdinaryTrainingPayload({...command().payload, method}).method, method);
  assert.throws(() => capturePassiveModelData({text: "x".repeat(2049)}));
  assert.throws(() => capturePassiveModelData({items: Array.from({length: 4097}, () => 0)}));
  let getters = 0; assert.throws(() => captureModelOrdinaryTrainingPayload({...command().payload,
    get runMetadata() {getters++; return {};}})); assert.equal(getters, 0);
});

test("shared and Desktop normal training routes reject other families before calling any delegate", async () => {
  for (const desktop of [false, true]) {
    const f = fixture(desktop);
    for (const taskType of [TaskType.MODEL_DOWNLOAD, TaskType.MODEL_VALIDATION, TaskType.CONTEXT_GENERATION])
      await assert.rejects(f.router.prepareOrdinaryTrainingTask!({...command(), taskType}, f.admission));
    assert.equal(f.facts().prepared, 0); assert.equal(f.facts().generic + f.facts().imageCalls, 0);
  }
});
