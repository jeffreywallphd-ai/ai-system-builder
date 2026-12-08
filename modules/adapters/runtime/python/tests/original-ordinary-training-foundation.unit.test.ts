import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {PassThrough} from "node:stream";
import test, {type TestContext} from "node:test";
import {createPythonRuntimeAdapterFoundation} from "../createPythonRuntimePort";
import {OWNED_RUNTIME_READY_PREFIX} from "../supervisor/ownedPythonRuntimeProof";
import {ORIGINAL_ORDINARY_TRAINING_CAPABILITY} from "../client/originalOrdinaryTrainingTaskSession";
import type {PreparedPythonOrdinaryTrainingTask} from "../../../../application/ports/runtime";
import type {StartPythonRuntimeTaskRequest} from "../../../../contracts/runtime";

const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
const command = () => ({requestId: "training.original", taskType: "train-model", timeoutMs: 1000,
  payload: {baseModel: {provider: "transformers", localPath: "/synthetic/model"},
    datasets: [{artifactId: "dataset", splitRole: "train", path: "/synthetic/dataset.jsonl"}],
    method: "full-finetune", commonParameters: {maxSteps: 1, seed: 7}, output: {outputModelName: "synthetic-trained"}},
  metadata: {workspaceId: "workspace.original"}});

async function fixture(t: TestContext, options: {legacy?: boolean; bound?: boolean} = {}) {
  let alive = false, allowed = true, host = true, physical = false;
  const calls: {path: string; body?: any}[] = [], tasks = new Map<string, any>();
  let hook: ((path: string, body: any) => Promise<Response | undefined> | Response | undefined) | undefined;
  let permissionHook: (() => Promise<void>) | undefined;
  let currentHook: (() => void) | undefined;
  let ordinary = 0, installed = 0, launches = 0;
  const runtime = {runtimeId: "python-sidecar", workerStartedAt: "2026-12-07T00:00:00.000Z"};
  const foundation = createPythonRuntimeAdapterFoundation({client: {baseUrl: "http://127.0.0.1:43111",
    fetchImplementation: (async (url: unknown, init?: RequestInit) => {
      const path = new URL(String(url)).pathname, body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({path, body});
      if (path === "/health") return Response.json(alive ? {healthy: true, status: {status: "ready", ...runtime}} : {}, {status: alive ? 200 : 401});
      if (path === "/capabilities") return Response.json({runtimeId: runtime.runtimeId,
        capabilities: ["train-model", ...(options.legacy ? [] : [ORIGINAL_ORDINARY_TRAINING_CAPABILITY])]});
      if (path === "/tasks/start") tasks.set(body.requestId, body);
      const answer = await hook?.(path, body); if (answer) return answer;
      if (path === "/tasks/start") return Response.json({requestId: body.requestId, taskType: body.taskType,
        accepted: true, status: "running", metadata: {...body.metadata, runtimeId: runtime.runtimeId}});
      if (path.endsWith("/training/completion")) {
        const issue = tasks.get(body.requestId); assert.equal(body.token, issue.originalCompletion.token);
        const {release, ...binding} = body; return Response.json({...binding, settled: physical, released: release && physical});
      }
      if (path.endsWith("/training/read")) return Response.json({requestId: body.requestId, taskType: tasks.get(body.requestId).taskType,
        status: "succeeded", data: {runId: body.requestId, status: "succeeded"}, metadata: {workspaceId: body.workspaceId, runtimeId: runtime.runtimeId}});
      if (path.endsWith("/training/cancel")) return Response.json({requestId: body.requestId, status: "running", cancelled: false,
        metadata: {runtimeId: runtime.runtimeId}});
      if (path.endsWith("/cancel")) return Response.json({requestId: path.split("/").at(-2), status: "running", cancelled: false});
      const requestId = path.split("/").at(-1)!;
      return Response.json({requestId, taskType: tasks.get(requestId)?.taskType ?? "train-model", status: "running"});
    }) as never},
    supervisor: {command: "synthetic-python", startupTimeoutMs: 100, healthCheckIntervalMs: 1,
      async verifyRuntimeEnvironment() {installed++; return true;}, async prepareRuntimeEnvironment() {ordinary++;},
      spawnImplementation: ((_command: string, _args: readonly string[], options: {env?: NodeJS.ProcessEnv}) => {
        launches++; alive = true;
        const child = new EventEmitter() as EventEmitter & {stdout: PassThrough; stderr: PassThrough; kill(): boolean};
        child.stdout = new PassThrough(); child.stderr = new PassThrough();
        child.kill = () => {alive = false; queueMicrotask(() => {child.emit("exit", 0); child.stdout.end(); child.stderr.end(); child.emit("close", 0);}); return true;};
        queueMicrotask(() => child.stdout.write(OWNED_RUNTIME_READY_PREFIX + options.env?.PYTHON_RUNTIME_STARTUP_PROOF + " 127.0.0.1:43111\n"));
        return child;
      }) as never}});
  if (options.bound !== false) foundation.bindHostAdmission(() => {if (!host) throw new Error("Host closed.");});
  await foundation.supervisor.startWithoutInstalling!();
  t.after(async () => {await foundation.supervisor.stop();});
  const admission = Object.freeze({assertCurrent() {currentHook?.(); if (!allowed) throw new Error("Original actor retired.");},
    async assertAllowed() {await permissionHook?.(); if (!allowed) throw new Error("Original policy denied.");}});
  const prepare = async (input: StartPythonRuntimeTaskRequest = command()): Promise<PreparedPythonOrdinaryTrainingTask> => {
    const task = await foundation.runtimePort.prepareOrdinaryTrainingTask!(input, admission); assert.ok(task);
    // This convenience helper requires an open preparation. Production callers
    // receive closed unused handles too; validate their permanent refusal and
    // original proof before reporting the refused setup to these older tests.
    if (task.isSettled() === true && task.releaseUnused() === true) {
      await assert.rejects(task.start()); await assert.rejects(task.read());
      assert.equal(task.releaseUnused(), true);
      throw new Error("Training preparation is unavailable; its original request is unused.");
    }
    return task;
  };
  return {foundation, calls, tasks, admission, prepare,
    finish() {physical = true;}, deny() {allowed = false;}, allow() {allowed = true;}, closeHost() {host = false;},
    hook(value: typeof hook) {hook = value;}, permissionHook(value: typeof permissionHook) {permissionHook = value;},
    currentHook(value: typeof currentHook) {currentHook = value;},
    facts: () => ({ordinary, installed, launches})};
}

test("training reserves original identity before permission awaits and preserves permanent unused proof", async t => {
  const f = await fixture(t), held = deferred(), entered = deferred();
  f.permissionHook(async () => {entered.release(); await held.promise;});
  const preparation = f.prepare(); await entered.promise;
  await assert.rejects(f.foundation.runtimePort.startTask(command()), /already known/);
  await assert.rejects(f.prepare(), /unavailable/);
  assert.equal(f.tasks.size, 0); held.release(); const task = await preparation;
  assert.equal(task.releaseUnused(), true); assert.equal(task.releaseUnused(), true);
  assert.equal(task.isSettled(), true); await assert.rejects(task.start()); await assert.rejects(task.read());
  assert.equal(f.tasks.size, 0); assert.equal(f.facts().ordinary, 0);
});

test("terminal training result is separate from original native completion and generic ID access", async t => {
  const f = await fixture(t), task = await f.prepare(); await task.start();
  assert.equal((await task.read()).status, "succeeded"); assert.equal(task.isSettled(), false);
  await assert.rejects(f.foundation.runtimePort.readTaskStatus(command().requestId), /captured original training/);
  await assert.rejects(f.foundation.runtimePort.cancelTask(command().requestId), /captured original training/);
  assert.equal(await task.refreshSettlement(), false);
  f.finish(); assert.equal(await task.refreshSettlement(), true); assert.equal(task.isSettled(), true);
  await assert.rejects(task.start()); assert.equal(f.tasks.size, 1);
});

test("native completion cannot bypass an original pending start acknowledgement", async t => {
  const f = await fixture(t), task = await f.prepare(), held = deferred(), entered = deferred();
  f.hook(async path => {if (path === "/tasks/start") {entered.release(); await held.promise;} return undefined;});
  const start = task.start(); await entered.promise; f.finish();
  assert.equal(await task.refreshSettlement(), false); assert.equal(task.isSettled(), false);
  held.release(); await start; assert.equal(task.isSettled(), true);
  assert.equal(task.releaseUnused(), false);
});

test("lost training ACK retains the original issue and never resubmits the model operation", async t => {
  const f = await fixture(t), task = await f.prepare();
  f.hook(path => {if (path === "/tasks/start") throw new Error("PRIVATE lost acknowledgement"); return undefined;});
  await assert.rejects(task.start()); assert.equal(task.isSettled(), false); assert.equal(task.releaseUnused(), false);
  await assert.rejects(task.start()); assert.equal(f.tasks.size, 1);
  assert.equal(await task.refreshSettlement(), false); f.finish(); assert.equal(await task.refreshSettlement(), true);
  assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 1);
});

test("permission withdrawal denies result publication while physical observation remains available", async t => {
  const f = await fixture(t), task = await f.prepare(); await task.start(); f.finish();
  f.hook(path => {if (path.endsWith("/training/read")) f.deny(); return undefined;});
  await assert.rejects(task.read()); assert.equal(await task.refreshSettlement(), true);
  assert.equal(task.isSettled(), true); assert.equal(task.releaseUnused(), false);
  await assert.rejects(f.foundation.runtimePort.readTaskStatus(command().requestId), /captured original training/);
  assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 1);
});

test("stopping the runtime is not an original training completion proof", async t => {
  const f = await fixture(t), task = await f.prepare(); await task.start();
  await f.foundation.supervisor.stop();
  assert.equal(task.isSettled(), false); await assert.rejects(task.refreshSettlement());
  assert.equal(task.isSettled(), false); assert.equal(task.releaseUnused(), false);
  await assert.rejects(f.foundation.runtimePort.startTask(command()));
});

test("known refused preparation closes only its own unused capability and cannot start", async t => {
  const f = await fixture(t); f.deny();
  const task = await f.foundation.runtimePort.prepareOrdinaryTrainingTask!(command(), f.admission);
  assert.ok(task); assert.equal(task.isSettled(), true); assert.equal(task.releaseUnused(), true);
  await assert.rejects(task.start()); await assert.rejects(task.read());
  assert.equal((await task.cancel()).cancelled, true); assert.equal(f.tasks.size, 0);
});

test("only explicit healthy older training capability absence supplies a legacy selection", async t => {
  const f = await fixture(t, {legacy: true});
  assert.equal(await f.foundation.runtimePort.prepareOrdinaryTrainingTask!(command(), f.admission), undefined);
  assert.equal(f.tasks.size, 0); assert.equal(f.facts().ordinary, 0);
});

test("cached original error DTO stays immutable, permission-guarded and separate from physical proof", async t => {
  const f = await fixture(t), task = await f.prepare(); await task.start();
  f.hook((path, body) => path.endsWith("/training/read") ? Response.json({requestId: body.requestId,
    taskType: "train-model", status: "failed", error: {code: "synthetic_training_failed",
      message: "Synthetic failure", details: {diagnosticClass: "Synthetic"}},
    metadata: {workspaceId: body.workspaceId, runtimeId: "python-sidecar"}}) : undefined);
  const value = await task.read();
  assert.ok(Object.isFrozen(value)); assert.ok(Object.isFrozen(value.error));
  assert.ok(Object.isFrozen(value.error!.details)); assert.ok(Object.isFrozen(value.metadata));
  assert.equal(Reflect.set(value, "status", "succeeded"), false);
  assert.equal(Reflect.set(value.error!, "message", "Forged"), false);
  assert.equal(Reflect.set(value.error!.details!, "diagnosticClass", "Forged"), false);
  assert.equal(task.isSettled(), false); assert.equal(await task.refreshSettlement(), false);
  f.deny(); await assert.rejects(task.read());
  assert.equal(f.calls.filter(c => c.path.endsWith("/training/read")).length, 1);
  assert.equal(task.releaseUnused(), false);
});

test("denied terminal publication preserves retrievable original result after legal native pruning", async t => {
 const f = await fixture(t), task = await f.prepare(); await task.start(); f.finish();
 let deniedOnce = false, pruned = false;
 f.hook((path, body) => {
  if (path.endsWith("/training/read")) {
   if (pruned) return Response.json({error: {code: "original_training_unconfirmed", message: "Synthetic pruned original row."}}, {status: 409});
   if (!deniedOnce) {deniedOnce = true; f.deny();}
  }
  if (path.endsWith("/training/completion") && body.release) {
   const {release, ...binding} = body; pruned = true; f.tasks.delete(body.requestId);
   return Response.json({...binding, settled: true, released: true});
  }
  return undefined;
 });
 await assert.rejects(task.read()); assert.equal(await task.refreshSettlement(), true);
 assert.equal(task.isSettled(), true); assert.equal(task.releaseUnused(), false);
 await assert.rejects(f.foundation.runtimePort.readTaskStatus(command().requestId), /captured original training/);
 f.allow();
 const recovered = await task.read();
 assert.equal(recovered.status, "succeeded"); assert.deepEqual(recovered.data, {runId: command().requestId, status: "succeeded"});
 assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 1);
});

test("training input is captured before permission awaits and cannot change the eventual native request", async t => {
  const f = await fixture(t), held = deferred(), entered = deferred(), input = command();
  let first = true;
  f.permissionHook(async () => {if (first) {first = false; entered.release(); await held.promise;}});
  const preparation = f.prepare(input); await entered.promise;
  input.payload.baseModel.localPath = "/synthetic/changed"; input.payload.commonParameters.seed = 99;
  input.metadata.workspaceId = "workspace.changed";
  held.release(); const task = await preparation; await task.start();
  const issued = f.calls.find(c => c.path === "/tasks/start")!.body;
  assert.equal(issued.payload.baseModel.localPath, "/synthetic/model");
  assert.equal(issued.payload.commonParameters.seed, 7);
  assert.equal(issued.metadata.workspaceId, "workspace.original");
});

test("source selectors and active input cannot enter training permission or dispatch", async t => {
  const f = await fixture(t); let permissions = 0, active = 0;
  f.permissionHook(async () => {permissions++;});
  const accessor = Object.defineProperty({}, "modelId", {enumerable: true, get() {active++; return "synthetic/model";}});
  const proxy = new Proxy(command().payload, {ownKeys() {active++; return [];}});
  for (const payload of [accessor, proxy, {...command().payload, sourceManifest: null},
    {...command().payload, sourceTransfer: {}}, {...command().payload, approvedLocal: {}}])
    await assert.rejects(f.foundation.runtimePort.prepareOrdinaryTrainingTask!({...command(), payload}, f.admission));
  assert.equal(permissions, 0); assert.equal(active, 0); assert.equal(f.tasks.size, 0);
});

test("a prepared training reserves its ID against other original families without granting their completion", async t => {
  const f = await fixture(t), task = await f.prepare();
  const validation = await f.foundation.runtimePort.prepareValidationTask!({...command(), taskType: "validate-model",
    payload: {modelRecordId: "model.1", modelPath: "/synthetic/registered-model"}}, f.admission);
  assert.ok(validation); assert.equal(validation.releaseUnused(), true);
  await assert.rejects(validation.start()); assert.equal(task.isSettled(), false);
  await task.start(); assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 1);
});

test("missing original host admission supplies only a permanently unissued training handle", async t => {
  const f = await fixture(t, {bound: false});
  const task = await f.foundation.runtimePort.prepareOrdinaryTrainingTask!(command(), f.admission);
  assert.ok(task); assert.equal(task.isSettled(), true); assert.equal(task.releaseUnused(), true);
  await assert.rejects(task.start()); await assert.rejects(task.read());
  assert.equal((await task.cancel()).cancelled, true);
  assert.equal(f.calls.some(c => c.path === "/tasks/start"), false);
  assert.equal(f.facts().ordinary, 0);
});

test("cancel before issue closes only that original preparation, not a later job with the same ID", async t => {
  const f = await fixture(t), old = await f.prepare();
  assert.equal((await old.cancel()).cancelled, true); assert.equal(old.releaseUnused(), true);
  const next = await f.prepare();
  assert.equal(old.releaseUnused(), true); await assert.rejects(old.start());
  assert.equal(next.isSettled(), false); assert.equal((await next.start()).accepted, true);
  await assert.rejects(f.foundation.runtimePort.cancelTask(command().requestId), /captured original training/);
  assert.equal(next.isSettled(), false); assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 1);
});
