import assert from "node:assert/strict";
import test from "node:test";
import type {PreparedRuntimeDatasetTask, RuntimeTaskRegistryPort, PythonRuntimePort, PreparedPythonDatasetTask} from "../../../application/ports/runtime";
import {TaskType, type ExampleGenerationConfig} from "../../../contracts/runtime";
import {createWorkspaceId} from "../../../contracts/workspace";
import {createRuntimeTaskRegistryRouter} from "../createRuntimeTaskRegistryRouter";
import {createDesktopRuntimeTaskRegistry} from "../../../hosts/desktop/composition/composeDesktopRuntimeTaskRegistry";
import {createPythonRuntimeTaskRegistryAdapter} from "../python/createPythonRuntimeTaskRegistryAdapter";
import {captureDatasetPreparationPayload, captureDatasetTaskData} from "../datasetTaskData";

const workspaceId = createWorkspaceId("workspace.dataset");
const generationSettings = () => ({mode: "qa", model: {provider: "transformers", modelId: "synthetic/model",
  inferenceMode: "causal", device: "cpu"}, promptTemplate: "x".repeat(4000)} satisfies ExampleGenerationConfig);
const command = (requestId = "dataset.original") => ({requestId, workspaceId, taskType: TaskType.DATASET_PREPARATION,
  payload: {workspaceId, sourceInputs: [{artifactId: "source.1", localPath: "/synthetic/source.csv", mediaType: "text/csv"}],
    recipe: {task: {taskType: "llm-instruction", textInputMode: "provided"}},
    split: {trainRatio: 0.8, testRatio: 0.2, seed: 7}, output: {format: "jsonl"},
    runtime: {runtimeWorkingDirectory: "/synthetic/output"}}});
const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
function fixture(desktop = false) {
  let live = true, physical = false, starts = 0, reads = 0, generic = 0, imageCalls = 0, prepared = 0;
  let captured = command(), hook: ((kind: string) => void | Promise<void>) | undefined;
  const cap: PreparedRuntimeDatasetTask = {
    async start() {assert.equal(this, cap); starts++; await hook?.("start"); return {requestId: captured.requestId, status: "running"};},
    async read() {assert.equal(this, cap); reads++; await hook?.("read"); return {requestId: captured.requestId, workspaceId,
      taskType: TaskType.DATASET_PREPARATION, concurrencyClass: "cpu-light", status: "succeeded", data: {runId: captured.requestId, status: "succeeded"}};},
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
    async prepareDatasetTask(input) {assert.equal(this, python); prepared++; captured = input as typeof captured;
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
    async prepare(input = command()) {const task = await router.prepareDatasetTask!(input, admission); assert.ok(task); return task;},
    hook(value: typeof hook) {hook = value;}, deny() {live = false;}, allow() {live = true;}, finish() {physical = true;},
    facts: () => ({starts, reads, generic, imageCalls, prepared})};
}

test("shared and Desktop Dataset routers preserve exact original request and separate physical proof from result custody", async () => {
  for (const desktop of [false, true]) {
    const f = fixture(desktop), task = await f.prepare(); await task.start();
    assert.equal(f.captured().taskType, TaskType.DATASET_PREPARATION);
    assert.equal((await task.read()).status, "succeeded"); assert.equal(task.isSettled(), false);
    assert.equal((await f.router.getTaskStatus(command().requestId)).status, "unknown");
    assert.equal((await f.router.cancelTask(command().requestId)).cancelled, false);
    assert.equal(f.facts().generic + f.facts().imageCalls, 0);
    f.finish(); assert.equal(await task.refreshSettlement(), true); assert.equal(task.releaseUnused(), false);
  }
});

test("Dataset router preserves original terminal bytes across withdrawn publication and retired lower custody", async () => {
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

test("Dataset identity is reserved before preparation; snapshots and generic barriers survive an awaited handoff", async () => {
  const f = fixture(), held = deferred(), entered = deferred(), input = command();
  f.hook(async kind => {if (kind === "prepare") {entered.release(); await held.promise;}});
  const preparing = f.prepare(input); await entered.promise; input.payload.sourceInputs[0].localPath = "/synthetic/changed";
  await assert.rejects(f.router.startTask(command()));
  assert.equal((await f.router.getTaskStatus(command().requestId)).status, "unknown");
  assert.equal((await f.router.cancelTask(command().requestId)).cancelled, false);
  held.release(); const task = await preparing; assert.equal(f.captured().payload.sourceInputs[0].localPath, "/synthetic/source.csv");
  assert.equal(task.releaseUnused(), true); assert.equal(f.facts().generic + f.facts().imageCalls, 0);
});

test("pending Dataset start, read, cancel and settlement frames retain the original router association", async () => {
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

test("lost Dataset ACK retains only original cancellation and physical observation without generic fallback", async () => {
  const f = fixture(), task = await f.prepare();
  f.hook(kind => {if (kind === "start") throw new Error("Synthetic lost ACK");});
  await assert.rejects(task.start()); f.deny(); await assert.rejects(task.read());
  assert.equal((await task.cancel()).cancelled, false); assert.equal(task.isSettled(), false);
  f.finish(); assert.equal(await task.refreshSettlement(), true); await assert.rejects(f.router.startTask(command()));
  f.allow(); assert.equal((await task.read()).status, "succeeded");
  assert.equal(f.facts().starts, 1); assert.equal(f.facts().generic + f.facts().imageCalls, 0);
});

test("Dataset router rejects active methods, inherited producers and ungranted payload before invoking them", async () => {
  const f = fixture(); let getters = 0;
  await assert.rejects(f.prepare({...command(), payload: {...command().payload, reportOutputDirectory: "/synthetic/ungranted"}} as any));
  assert.equal(f.facts().prepared, 0);
  Object.defineProperty(f.python, "prepareDatasetTask", {get() {getters++; return undefined;}});
  assert.throws(() => createRuntimeTaskRegistryRouter({python: f.python, image: f.image})); assert.equal(getters, 0);
  const g = fixture(), inherited = Object.create({prepareDatasetTask: g.python.prepareDatasetTask});
  Object.assign(inherited, {startTask: g.python.startTask, getTaskStatus: g.python.getTaskStatus,
    cancelTask: g.python.cancelTask, listTasks: g.python.listTasks});
  assert.throws(() => createRuntimeTaskRegistryRouter({python: inherited, image: g.image}));
});

test("composed Python registry and shared router keep the fixed worker Dataset family and original receiver", async () => {
  let captured: any, starts = 0, physical = false;
  const unavailable = async (): Promise<never> => {throw new Error("No generic or unrelated operation");};
  const cap: PreparedPythonDatasetTask = {async start() {assert.equal(this, cap); starts++; return {requestId: captured.requestId, taskType: captured.taskType, accepted: true, status: "running"};},
    async read() {assert.equal(this, cap); return {requestId: captured.requestId, taskType: captured.taskType, status: "succeeded" as const,
      metadata: captured.metadata, data: {runId: captured.requestId, status: "succeeded"}};},
    cancel: unavailable, isSettled: () => physical, refreshSettlement: async () => physical, releaseUnused: () => starts === 0};
  const runtime: PythonRuntimePort = {getHealthStatus: unavailable, getCapabilities: unavailable, getModelStatus: unavailable,
    unloadModels: unavailable, ensureModelDownloaded: unavailable, resolveModelDownloadTaskResult: unavailable,
    startTask: unavailable, readTaskStatus: unavailable, cancelTask: unavailable,
    async prepareDatasetTask(input) {assert.equal(this, runtime); captured = input; return cap;}};
  const registry = createPythonRuntimeTaskRegistryAdapter(runtime, {ensureRuntimeReady: async () => {}}), image = fixture().image;
  const router = createRuntimeTaskRegistryRouter({python: registry, image});
  const task = await router.prepareDatasetTask!(command(), {assertCurrent() {}, async assertAllowed() {}}); assert.ok(task);
  await task.start(); assert.equal(captured.taskType, "prepare-training-dataset"); assert.equal(captured.metadata.workspaceId, workspaceId);
  const result = await task.read(); assert.ok(!("recordType" in result));
  assert.equal(result.taskType, TaskType.DATASET_PREPARATION); assert.equal(result.workspaceId, workspaceId);
  assert.equal(task.isSettled(), false); physical = true; assert.equal(await task.refreshSettlement(), true); assert.equal(starts, 1);
});

test("Dataset-only codec preserves long structured recipes and output formats without widening Model bounds", () => {
  for (const format of ["jsonl", "json", "csv", "parquet"]) {
    const input = {...command().payload, output: {format}, recipe: {task: {taskType: "llm-instruction", textInputMode: "generate"},
      generation: generationSettings()}};
    const payload = captureDatasetPreparationPayload(input);
    assert.ok(Object.isFrozen(payload)); assert.deepEqual(payload, input);
  }
  for (const extra of [{approvedLocal: {}}, {originalCompletion: {}}, {runtime: null}, {output: {format: "exe"}}])
    assert.throws(() => captureDatasetPreparationPayload({...command().payload, ...extra}));
  assert.throws(() => captureDatasetTaskData({text: "x".repeat(32769)}));
  let getters = 0; assert.throws(() => captureDatasetPreparationPayload({...command().payload,
    get quality() {getters++; return {};}})); assert.equal(getters, 0);
});

test("shared and Desktop normal Dataset routes reject other families before calling any delegate", async () => {
  for (const desktop of [false, true]) {
    const f = fixture(desktop);
    for (const taskType of [TaskType.MODEL_DOWNLOAD, TaskType.MODEL_VALIDATION, TaskType.CONTEXT_GENERATION])
      await assert.rejects(f.router.prepareDatasetTask!({...command(), taskType}, f.admission));
    assert.equal(f.facts().prepared, 0); assert.equal(f.facts().generic + f.facts().imageCalls, 0);
  }
});

test("Dataset router rejects inconsistent workspaces before delegating and preserves long generation settings", async () => {
  for (const desktop of [false, true]) {
    const f = fixture(desktop);
    await assert.rejects(f.prepare({...command(), payload: {...command().payload, workspaceId: "workspace.other"}} as any));
    assert.equal(f.facts().prepared, 0);
    const raw: any = command();
    raw.payload.recipe.generation = generationSettings();
    raw.payload.recipe.task.textInputMode = "generate";
    const task = await f.prepare(raw); await task.start();
    assert.deepEqual(f.captured().payload, raw.payload); assert.ok(Object.isFrozen(f.captured().payload));
    assert.equal(f.facts().generic + f.facts().imageCalls, 0);
  }
});
