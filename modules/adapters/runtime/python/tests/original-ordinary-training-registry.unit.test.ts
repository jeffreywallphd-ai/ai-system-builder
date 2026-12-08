import assert from "node:assert/strict";
import test from "node:test";
import {createPythonRuntimeTaskRegistryAdapter} from "../createPythonRuntimeTaskRegistryAdapter";
import type {PythonRuntimePort, PythonOrdinaryTrainingTaskAdmission, PreparedPythonOrdinaryTrainingTask} from "../../../../application/ports/runtime";
import {TaskType} from "../../../../contracts/runtime";
import {createWorkspaceId} from "../../../../contracts/workspace";
const workspaceId = createWorkspaceId("workspace.training");
const command = (requestId = "training.original") => ({requestId, workspaceId, taskType: TaskType.MODEL_TRAINING,
  payload: {baseModel: {provider: "transformers", localPath: "/synthetic/model"},
    datasets: [{artifactId: "dataset", splitRole: "train", path: "/synthetic/dataset.jsonl"}],
    method: "full-finetune", commonParameters: {maxSteps: 1}, output: {outputModelName: "synthetic-trained"}}, metadata: {organizationId: "org.synthetic"}});
const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
function fixture() {
  let allowed = true, physical = false, captured: any, starts = 0, reads = 0, ready = 0, generic = 0;
  let hook: ((kind: string) => void | Promise<void>) | undefined;
  let admission: PythonOrdinaryTrainingTaskAdmission | undefined;
  const unavailable = async (): Promise<never> => {throw new Error("No unrelated operation");};
  const cap: PreparedPythonOrdinaryTrainingTask = {
    async start() {assert.equal(this, cap); starts++; await hook?.("start"); return {requestId: captured.requestId,
      taskType: captured.taskType, accepted: true, status: "running", metadata: captured.metadata};},
    async read() {assert.equal(this, cap); reads++; await hook?.("read"); return {requestId: captured.requestId,
      taskType: captured.taskType, status: "succeeded", data: {runId: captured.requestId, status: "succeeded"}, metadata: captured.metadata};},
    async cancel() {assert.equal(this, cap); await hook?.("cancel"); return {requestId: captured.requestId, taskType: captured.taskType, status: "running", cancelled: false};},
    isSettled() {assert.equal(this, cap); return physical;},
    async refreshSettlement() {assert.equal(this, cap); await hook?.("refresh"); return physical;},
    releaseUnused() {assert.equal(this, cap); if (starts) return false; physical = true; return true;},
  };
  const runtime: PythonRuntimePort = {getHealthStatus: unavailable, getCapabilities: unavailable, getModelStatus: unavailable, unloadModels: unavailable,
    ensureModelDownloaded: unavailable, resolveModelDownloadTaskResult: unavailable,
    async startTask(input) {generic++; return {requestId: input.requestId, taskType: input.taskType, accepted: true, status: "running"};},
    async readTaskStatus(id) {generic++; return {requestId: id, taskType: "train-model", status: "running"};},
    async cancelTask(id) {generic++; return {requestId: id, status: "running", cancelled: false};},
    async prepareOrdinaryTrainingTask(input, control) {assert.equal(this, runtime); captured = input; admission = control; await hook?.("prepare"); return cap;},
  };
  const registry = createPythonRuntimeTaskRegistryAdapter(runtime, {async ensureRuntimeReady() {ready++; await hook?.("ready");}});
  const control = {assertCurrent() {if (!allowed) throw new Error("Original actor denied");}, async assertAllowed() {if (!allowed) throw new Error("Original policy denied");}};
  return {runtime, registry, cap, control, captured: () => captured, admission: () => admission!,
    prepare: async (input = command()) => {const task = await registry.prepareOrdinaryTrainingTask!(input, control); assert.ok(task); return task;},
    hook(value: typeof hook) {hook = value;}, deny() {allowed = false;}, allow() {allowed = true;}, finish() {physical = true;},
    facts: () => ({starts, reads, ready, generic})};
}

test("training registry snapshots request, reserves identity before ordinary readiness and never uses generic dispatch", async () => {
  const f = fixture(), held = deferred(), entered = deferred(), raw = command();
  f.hook(async kind => {if (kind === "ready") {entered.release(); await held.promise;}});
  const preparing = f.prepare(raw); await entered.promise; raw.payload.baseModel.localPath = "/synthetic/changed";
  await assert.rejects(f.registry.startTask(command())); held.release(); const task = await preparing;
  assert.equal(f.captured().payload.baseModel.localPath, "/synthetic/model");
  assert.equal(f.captured().metadata.workspaceId, workspaceId); assert.equal(f.facts().ready, 1); assert.equal(f.facts().generic, 0);
  assert.equal(task.releaseUnused(), true); assert.equal(task.releaseUnused(), true); await assert.rejects(task.start());
});

test("training registry keeps original native proof separate from terminal status and generic APIs", async () => {
  const f = fixture(), task = await f.prepare(); await task.start();
  assert.equal((await task.read()).status, "succeeded"); assert.equal(task.isSettled(), false);
  await assert.rejects(f.registry.getTaskStatus(command().requestId)); await assert.rejects(f.registry.cancelTask(command().requestId));
  assert.deepEqual((await f.registry.listTasks({workspaceId})).tasks, []);
  assert.equal(await task.refreshSettlement(), false); f.finish(); assert.equal(await task.refreshSettlement(), true);
  assert.equal(f.facts().starts, 1); assert.equal(f.facts().generic, 0);
});

test("training registry retains terminal data after denied publication and lower retirement without reissue", async () => {
  const f = fixture(), task = await f.prepare(); await task.start(); f.finish();
  f.hook(kind => {if (kind === "read") {if (f.facts().reads > 1) throw new Error("Original lower receiver retired"); f.deny();}});
  await assert.rejects(task.read()); assert.equal(await task.refreshSettlement(), true);
  await assert.rejects(f.registry.getTaskStatus(command().requestId));
  f.allow(); const result = await task.read(); assert.ok(!("recordType" in result));
  assert.deepEqual(result.data, {runId: command().requestId, status: "succeeded"});
  assert.ok(Object.isFrozen(result)); assert.ok(Object.isFrozen(result.data)); assert.ok(Object.isFrozen(result.metadata));
  assert.equal(f.facts().reads, 1); assert.equal(f.facts().starts, 1); assert.equal(task.releaseUnused(), false);
});

test("training registry holds original pending start frame even after native proof arrives", async () => {
  const f = fixture(), task = await f.prepare(), held = deferred(), entered = deferred();
  f.hook(async kind => {if (kind === "start") {entered.release(); await held.promise;}});
  const starting = task.start(); await entered.promise; f.finish();
  assert.equal(await task.refreshSettlement(), false); assert.equal(task.isSettled(), false);
  held.release(); await starting; assert.equal(task.isSettled(), true);
});

test("malformed lower preparation stays retained and cannot authorize generic adoption", async () => {
  const f = fixture(); f.runtime.prepareOrdinaryTrainingTask = async () => null as never;
  const registry = createPythonRuntimeTaskRegistryAdapter(f.runtime, {ensureRuntimeReady: async () => {}});
  await assert.rejects(registry.prepareOrdinaryTrainingTask!(command(), f.control));
  await assert.rejects(registry.startTask(command())); await assert.rejects(registry.getTaskStatus(command().requestId));
  assert.equal(f.facts().generic, 0);
});

test("fixed training registry rejects ungranted payload fields and readiness method substitution", async () => {
  const f = fixture();
  await assert.rejects(f.prepare({...command(), payload: {...command().payload, reportOutputDirectory: "/synthetic/ungranted"}} as any));
  const g = fixture(); g.hook(kind => {if (kind === "ready") g.runtime.prepareOrdinaryTrainingTask = async () => {assert.fail("Substituted method");};});
  const task = await g.prepare(); assert.equal(task.isSettled(), true); assert.equal(task.releaseUnused(), true);
  await assert.rejects(task.start()); assert.equal(g.facts().starts, 0);
});

test("normal training registry rejects other valid task families before readiness or dispatch", async () => {
  const f = fixture();
  for (const taskType of [TaskType.MODEL_DOWNLOAD, TaskType.MODEL_VALIDATION, TaskType.CONTEXT_GENERATION])
    await assert.rejects(f.registry.prepareOrdinaryTrainingTask!({...command(), taskType}, f.control));
  assert.equal(f.facts().ready, 0); assert.equal(f.facts().starts, 0); assert.equal(f.facts().generic, 0);
});
