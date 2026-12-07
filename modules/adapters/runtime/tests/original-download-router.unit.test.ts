import assert from "node:assert/strict";
import test from "node:test";
import type {PreparedRuntimeModelDownloadTask, RuntimeTaskRegistryPort, PythonRuntimePort, PreparedPythonModelDownloadTask} from "../../../application/ports/runtime";
import {TaskType} from "../../../contracts/runtime";
import {createWorkspaceId} from "../../../contracts/workspace";
import {createRuntimeTaskRegistryRouter} from "../createRuntimeTaskRegistryRouter";
import {createDesktopRuntimeTaskRegistry} from "../../../hosts/desktop/composition/composeDesktopRuntimeTaskRegistry";
import {createPythonRuntimeTaskRegistryAdapter} from "../python/createPythonRuntimeTaskRegistryAdapter";
import {captureModelDownloadPayload, capturePassiveModelData} from "../modelTaskData";

const workspaceId = createWorkspaceId("workspace.download");
const command = (requestId = "download.original") => ({requestId, workspaceId, taskType: TaskType.MODEL_DOWNLOAD,
  payload: {provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40)}});
const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
function fixture(desktop = false) {
  let live = true, physical = false, starts = 0, reads = 0, generic = 0, imageCalls = 0, prepared = 0;
  let captured = command(), hook: ((kind: string) => void | Promise<void>) | undefined;
  const cap: PreparedRuntimeModelDownloadTask = {
    async start() {assert.equal(this, cap); starts++; await hook?.("start"); return {requestId: captured.requestId, status: "running"};},
    async read() {assert.equal(this, cap); reads++; await hook?.("read"); return {requestId: captured.requestId, workspaceId,
      taskType: TaskType.MODEL_DOWNLOAD, concurrencyClass: "cpu-light", status: "succeeded", data: {provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40), downloaded: true, fromCache: false, modelHandle: "synthetic-cache/model"}};},
    async cancel() {assert.equal(this, cap); await hook?.("cancel"); return {requestId: captured.requestId, status: "running", cancelled: false};},
    isSettled() {assert.equal(this, cap); return physical;},
    async refreshSettlement() {assert.equal(this, cap); await hook?.("refresh"); return physical;},
    readCompleted: async function () {assert.equal(this, cap); await hook?.("completed"); return {provider: "transformers" as const, modelId: "synthetic/model", revision: "a".repeat(40), downloaded: true, fromCache: false, localPath: "/synthetic/cache/model"};},
    releaseUnused() {assert.equal(this, cap); if (starts) return false; physical = true; return true;},
  };
  const python: RuntimeTaskRegistryPort = {
    async startTask(input) {generic++; return {requestId: input.requestId!, status: "queued"};},
    async getTaskStatus(requestId) {generic++; return {recordType: "not-found", requestId, status: "unknown", concurrencyClass: "unknown",
      error: {code: "runtime_task_not_found", message: "Synthetic missing task", retryable: false}};},
    async cancelTask(requestId) {generic++; return {requestId, status: "unknown", cancelled: false};},
    async listTasks() {generic++; return {tasks: []};},
    async prepareModelDownloadTask(input) {assert.equal(this, python); prepared++; captured = input as typeof captured;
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
    async prepare(input = command()) {const task = await router.prepareModelDownloadTask!(input, admission); assert.ok(task); return task;},
    hook(value: typeof hook) {hook = value;}, deny() {live = false;}, allow() {live = true;}, finish() {physical = true;},
    facts: () => ({starts, reads, generic, imageCalls, prepared})};
}

test("shared and Desktop download routers preserve exact original request and separate physical proof from result custody", async () => {
  for (const desktop of [false, true]) {
    const f = fixture(desktop), task = await f.prepare(); await task.start();
    assert.equal(f.captured().taskType, TaskType.MODEL_DOWNLOAD);
    assert.equal((await task.read()).status, "succeeded"); assert.equal(task.isSettled(), false);
    assert.equal((await f.router.getTaskStatus(command().requestId)).status, "unknown");
    assert.equal((await f.router.cancelTask(command().requestId)).cancelled, false);
    assert.equal(f.facts().generic + f.facts().imageCalls, 0);
    f.finish(); assert.equal(await task.refreshSettlement(), true); assert.equal(task.releaseUnused(), false);
  }
});

test("download router preserves original terminal bytes across withdrawn publication and retired lower custody", async () => {
  const f = fixture(), task = await f.prepare(); await task.start(); f.finish();
  f.hook(kind => {if (kind === "read") {if (f.facts().reads > 1) throw new Error("Lower result retired"); f.deny();}});
  await assert.rejects(task.read()); assert.equal(await task.refreshSettlement(), true);
  assert.equal((await f.router.getTaskStatus(command().requestId)).status, "unknown");
  await assert.rejects(f.router.startTask(command()));
  f.allow(); const result = await task.read(); assert.ok(!("recordType" in result));
  assert.deepEqual(result.data, {provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40), downloaded: true, fromCache: false, modelHandle: "synthetic-cache/model"});
  assert.ok(Object.isFrozen(result)); assert.ok(Object.isFrozen(result.data));
  assert.equal(f.facts().reads, 1); assert.equal(f.facts().starts, 1);
});

test("download identity is reserved before preparation; snapshots and generic barriers survive an awaited handoff", async () => {
  const f = fixture(), held = deferred(), entered = deferred(), input = command();
  f.hook(async kind => {if (kind === "prepare") {entered.release(); await held.promise;}});
  const preparing = f.prepare(input); await entered.promise; input.payload.modelId = "synthetic/changed";
  await assert.rejects(f.router.startTask(command()));
  assert.equal((await f.router.getTaskStatus(command().requestId)).status, "unknown");
  assert.equal((await f.router.cancelTask(command().requestId)).cancelled, false);
  held.release(); const task = await preparing; assert.equal(f.captured().payload.modelId, "synthetic/model");
  assert.equal(task.releaseUnused(), true); assert.equal(f.facts().generic + f.facts().imageCalls, 0);
});

test("pending download start, read, cancel and settlement frames retain the original router association", async () => {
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

test("lost download ACK retains only original cancellation and physical observation without generic fallback", async () => {
  const f = fixture(), task = await f.prepare();
  f.hook(kind => {if (kind === "start") throw new Error("Synthetic lost ACK");});
  await assert.rejects(task.start()); f.deny(); await assert.rejects(task.read());
  assert.equal((await task.cancel()).cancelled, false); assert.equal(task.isSettled(), false);
  f.finish(); assert.equal(await task.refreshSettlement(), true); await assert.rejects(f.router.startTask(command()));
  f.allow(); assert.equal((await task.read()).status, "succeeded");
  assert.equal(f.facts().starts, 1); assert.equal(f.facts().generic + f.facts().imageCalls, 0);
});

test("download router rejects active methods, inherited producers and ungranted payload before invoking them", async () => {
  const f = fixture(); let getters = 0;
  await assert.rejects(f.prepare({...command(), payload: {...command().payload, reportOutputDirectory: "/synthetic/ungranted"}} as any));
  assert.equal(f.facts().prepared, 0);
  Object.defineProperty(f.python, "prepareModelDownloadTask", {get() {getters++; return undefined;}});
  assert.throws(() => createRuntimeTaskRegistryRouter({python: f.python, image: f.image})); assert.equal(getters, 0);
  const g = fixture(), inherited = Object.create({prepareModelDownloadTask: g.python.prepareModelDownloadTask});
  Object.assign(inherited, {startTask: g.python.startTask, getTaskStatus: g.python.getTaskStatus,
    cancelTask: g.python.cancelTask, listTasks: g.python.listTasks});
  assert.throws(() => createRuntimeTaskRegistryRouter({python: inherited, image: g.image}));
});

test("composed Python registry and shared router keep the fixed native download family and original receiver", async () => {
  let captured: any, starts = 0, physical = false;
  const unavailable = async (): Promise<never> => {throw new Error("No generic or unrelated operation");};
  const cap: PreparedPythonModelDownloadTask = {async start() {assert.equal(this, cap); starts++; return {requestId: captured.requestId, taskType: captured.taskType, accepted: true, status: "running"};},
    async read() {assert.equal(this, cap); return {requestId: captured.requestId, taskType: captured.taskType, status: "succeeded" as const,
      metadata: captured.metadata, data: {provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40), downloaded: true, fromCache: false, modelHandle: "synthetic-cache/model"}};},
    cancel: unavailable, isSettled: () => physical, refreshSettlement: async () => physical, releaseUnused: () => starts === 0};
  const runtime: PythonRuntimePort = {getHealthStatus: unavailable, getCapabilities: unavailable, getModelStatus: unavailable,
    unloadModels: unavailable, ensureModelDownloaded: unavailable, resolveModelDownloadTaskResult: async () => ({provider: "transformers" as const, modelId: "synthetic/model", revision: "a".repeat(40), downloaded: true, fromCache: false, localPath: "/synthetic/cache/model"}),
    startTask: unavailable, readTaskStatus: unavailable, cancelTask: unavailable,
    async prepareModelDownloadTask(input) {assert.equal(this, runtime); captured = input; return cap;}};
  const registry = createPythonRuntimeTaskRegistryAdapter(runtime, {ensureRuntimeReady: async () => {}}), image = fixture().image;
  const router = createRuntimeTaskRegistryRouter({python: registry, image});
  const task = await router.prepareModelDownloadTask!(command(), {assertCurrent() {}, async assertAllowed() {}}); assert.ok(task);
  await task.start(); assert.equal(captured.taskType, "ensure-model-download"); assert.equal(captured.metadata.workspaceId, workspaceId);
  const result = await task.read(); assert.ok(!("recordType" in result));
  assert.equal(result.taskType, TaskType.MODEL_DOWNLOAD); assert.equal(result.workspaceId, workspaceId);
  assert.equal(task.isSettled(), false); physical = true; assert.equal(await task.refreshSettlement(), true); assert.equal(starts, 1);
});

test("neutral Model codec retains passive limits and download's fixed closed payload", () => {
  const payload = captureModelDownloadPayload(command().payload); assert.ok(Object.isFrozen(payload));
  assert.throws(() => captureModelDownloadPayload({...command().payload, modelPath: "bad\0path"}));
  assert.throws(() => captureModelDownloadPayload({...command().payload, expectedLoRA: "true"}));
  assert.throws(() => captureModelDownloadPayload({...command().payload, downloadStrictness: "weakened"}));
  assert.throws(() => capturePassiveModelData({text: "x".repeat(2049)}));
  assert.throws(() => capturePassiveModelData({items: Array.from({length: 4097}, () => 0)}));
  let getters = 0; assert.throws(() => capturePassiveModelData({get input() {getters++; return "active";}})); assert.equal(getters, 0);
});

test("the router retains private completed download custody after terminal status and physical proof", async () => {
  for (const desktop of [false, true]) {
    const f = fixture(desktop), task = await f.prepare(); await task.start(); await task.read(); f.finish();
    assert.equal(await task.refreshSettlement(), true); await assert.rejects(f.router.startTask(command()));
    assert.equal((await f.router.getTaskStatus(command().requestId)).status, "unknown");
    const result = await task.readCompleted(); assert.equal(result?.localPath, "/synthetic/cache/model");
    assert.ok(Object.isFrozen(result)); assert.equal(f.facts().generic + f.facts().imageCalls, 0);
  }
});

test("a denied completed-result publication retains its exact returned bytes without re-entering the lower receiver", async () => {
  const f = fixture(), task = await f.prepare(); let completions = 0; await task.start(); f.finish();
  f.hook(kind => {if (kind === "completed") {completions++; f.deny();}});
  await assert.rejects(task.readCompleted()); await task.refreshSettlement();
  f.allow(); assert.equal((await task.readCompleted())?.modelId, "synthetic/model"); assert.equal(completions, 1);
});

test("router download preparation refuses a six-method lower capability and source crossover", async () => {
  const f = fixture(); await assert.rejects(f.prepare({...command(), payload: {...command().payload, sourceManifest: null}} as any));
  assert.equal(f.facts().prepared, 0);
  const g = fixture(); delete (g.cap as any).readCompleted;
  const refused = await g.prepare();
  assert.equal(refused.releaseUnused(), true); assert.equal(refused.isSettled(), true);
  await assert.rejects(refused.start()); assert.equal(await refused.readCompleted(), undefined);
  assert.equal(g.facts().generic + g.facts().imageCalls, 0);
});

test("private result recovery after a denied terminal status retires only a physically settled router owner", async () => {
  const f = fixture(), task = await f.prepare(); await task.start();
  let denied = false;
  f.hook(kind => {if (kind === "read" && !denied) {denied = true; f.deny();}});
  await assert.rejects(task.read()); f.finish(); await task.refreshSettlement();
  await assert.rejects(f.router.startTask(command())); f.allow();
  assert.equal((await task.readCompleted())?.modelId, "synthetic/model");
  assert.ok(await f.prepare()); // A second preparation proves the old association retired.
  assert.equal(f.facts().prepared, 2); assert.equal(f.facts().starts, 1);
  assert.equal(f.facts().generic + f.facts().imageCalls, 0);
});
