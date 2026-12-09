import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {PassThrough} from "node:stream";
import test, {type TestContext} from "node:test";
import {createPythonRuntimeAdapterFoundation} from "../createPythonRuntimePort";
import {OWNED_RUNTIME_READY_PREFIX} from "../supervisor/ownedPythonRuntimeProof";
import {ORIGINAL_DATASET_CAPABILITY} from "../client/originalDatasetTaskSession";
import type {PreparedPythonDatasetTask} from "../../../../application/ports/runtime";
import type {StartPythonRuntimeTaskRequest, ExampleGenerationConfig} from "../../../../contracts/runtime";

const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
const workspaceId = "workspace.original";
const generationSettings = () => ({mode: "qa", model: {provider: "transformers", modelId: "synthetic/model",
  inferenceMode: "causal", device: "cpu"}, promptTemplate: "x".repeat(4000)} satisfies ExampleGenerationConfig);
const command = () => ({requestId: "dataset.original", taskType: "prepare-training-dataset", timeoutMs: 1000,
  payload: {workspaceId, sourceInputs: [{artifactId: "source.1", localPath: "/synthetic/source.csv", mediaType: "text/csv"}],
    recipe: {task: {taskType: "llm-instruction", textInputMode: "provided"}},
    split: {trainRatio: 0.8, testRatio: 0.2, seed: 7}, output: {format: "jsonl"},
    runtime: {runtimeWorkingDirectory: "/synthetic/output"}},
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
        capabilities: ["prepare-training-dataset", ...(options.legacy ? [] : [ORIGINAL_DATASET_CAPABILITY])]});
      if (path === "/tasks/start") tasks.set(body.requestId, body);
      const answer = await hook?.(path, body); if (answer) return answer;
      if (path === "/tasks/start") return Response.json({requestId: body.requestId, taskType: body.taskType,
        accepted: true, status: "running", metadata: {workspaceId: body.metadata.workspaceId, runtimeId: runtime.runtimeId}});
      if (path.endsWith("/dataset/completion")) {
        const issue = tasks.get(body.requestId); assert.equal(body.token, issue.originalCompletion.token);
        const {release, ...binding} = body; return Response.json({...binding, settled: physical, released: release && physical});
      }
      if (path.endsWith("/dataset/read")) return Response.json({requestId: body.requestId, taskType: tasks.get(body.requestId).taskType,
        status: "succeeded", data: {runId: body.requestId, status: "succeeded"}, metadata: {workspaceId: body.workspaceId, runtimeId: runtime.runtimeId}});
      if (path.endsWith("/dataset/cancel")) return Response.json({requestId: body.requestId, status: "running", cancelled: false,
        metadata: {runtimeId: runtime.runtimeId}});
      if (path.endsWith("/cancel")) return Response.json({requestId: path.split("/").at(-2), status: "running", cancelled: false});
      const requestId = path.split("/").at(-1)!;
      return Response.json({requestId, taskType: tasks.get(requestId)?.taskType ?? "prepare-training-dataset", status: "running"});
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
  const prepare = async (input: StartPythonRuntimeTaskRequest = command()): Promise<PreparedPythonDatasetTask> => {
    const task = await foundation.runtimePort.prepareDatasetTask!(input, admission); assert.ok(task);
    // This convenience helper requires an open preparation. Production callers
    // receive closed unused handles too; validate their permanent refusal and
    // original proof before reporting the refused setup to these older tests.
    if (task.isSettled() === true && task.releaseUnused() === true) {
      await assert.rejects(task.start()); await assert.rejects(task.read());
      assert.equal(task.releaseUnused(), true);
      throw new Error("Dataset preparation is unavailable; its original request is unused.");
    }
    return task;
  };
  return {foundation, calls, tasks, admission, prepare,
    finish() {physical = true;}, deny() {allowed = false;}, allow() {allowed = true;}, closeHost() {host = false;},
    hook(value: typeof hook) {hook = value;}, permissionHook(value: typeof permissionHook) {permissionHook = value;},
    currentHook(value: typeof currentHook) {currentHook = value;},
    facts: () => ({ordinary, installed, launches})};
}

test("Dataset reserves original identity before permission awaits and preserves permanent unused proof", async t => {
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

test("terminal Dataset result is separate from original native completion and generic ID access", async t => {
  const f = await fixture(t), task = await f.prepare(); await task.start();
  assert.equal((await task.read()).status, "succeeded"); assert.equal(task.isSettled(), false);
  await assert.rejects(f.foundation.runtimePort.readTaskStatus(command().requestId), /captured original Dataset/);
  await assert.rejects(f.foundation.runtimePort.cancelTask(command().requestId), /captured original Dataset/);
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

test("lost Dataset ACK retains the original issue and never resubmits the model operation", async t => {
  const f = await fixture(t), task = await f.prepare();
  f.hook(path => {if (path === "/tasks/start") throw new Error("PRIVATE lost acknowledgement"); return undefined;});
  await assert.rejects(task.start()); assert.equal(task.isSettled(), false); assert.equal(task.releaseUnused(), false);
  await assert.rejects(task.start()); assert.equal(f.tasks.size, 1);
  assert.equal(await task.refreshSettlement(), false); f.finish(); assert.equal(await task.refreshSettlement(), true);
  assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 1);
});

test("permission withdrawal denies result publication while physical observation remains available", async t => {
  const f = await fixture(t), task = await f.prepare(); await task.start(); f.finish();
  f.hook(path => {if (path.endsWith("/dataset/read")) f.deny(); return undefined;});
  await assert.rejects(task.read()); assert.equal(await task.refreshSettlement(), true);
  assert.equal(task.isSettled(), true); assert.equal(task.releaseUnused(), false);
  await assert.rejects(f.foundation.runtimePort.readTaskStatus(command().requestId), /captured original Dataset/);
  assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 1);
});

test("stopping the runtime is not an original Dataset completion proof", async t => {
  const f = await fixture(t), task = await f.prepare(); await task.start();
  await f.foundation.supervisor.stop();
  assert.equal(task.isSettled(), false); await assert.rejects(task.refreshSettlement());
  assert.equal(task.isSettled(), false); assert.equal(task.releaseUnused(), false);
  await assert.rejects(f.foundation.runtimePort.startTask(command()));
});

test("known refused preparation closes only its own unused capability and cannot start", async t => {
  const f = await fixture(t); f.deny();
  const task = await f.foundation.runtimePort.prepareDatasetTask!(command(), f.admission);
  assert.ok(task); assert.equal(task.isSettled(), true); assert.equal(task.releaseUnused(), true);
  await assert.rejects(task.start()); await assert.rejects(task.read());
  assert.equal((await task.cancel()).cancelled, true); assert.equal(f.tasks.size, 0);
});

test("only explicit healthy older Dataset capability absence supplies a legacy selection", async t => {
  const f = await fixture(t, {legacy: true});
  assert.equal(await f.foundation.runtimePort.prepareDatasetTask!(command(), f.admission), undefined);
  assert.equal(f.tasks.size, 0); assert.equal(f.facts().ordinary, 0);
});

test("cached original error DTO stays immutable, permission-guarded and separate from physical proof", async t => {
  const f = await fixture(t), task = await f.prepare(); await task.start();
  f.hook((path, body) => path.endsWith("/dataset/read") ? Response.json({requestId: body.requestId,
    taskType: "prepare-training-dataset", status: "failed", error: {code: "synthetic_training_failed",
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
  assert.equal(f.calls.filter(c => c.path.endsWith("/dataset/read")).length, 1);
  assert.equal(task.releaseUnused(), false);
});

test("denied terminal publication preserves retrievable original result after legal native pruning", async t => {
 const f = await fixture(t), task = await f.prepare(); await task.start(); f.finish();
 let deniedOnce = false, pruned = false;
 f.hook((path, body) => {
  if (path.endsWith("/dataset/read")) {
   if (pruned) return Response.json({error: {code: "original_training_unconfirmed", message: "Synthetic pruned original row."}}, {status: 409});
   if (!deniedOnce) {deniedOnce = true; f.deny();}
  }
  if (path.endsWith("/dataset/completion") && body.release) {
   const {release, ...binding} = body; pruned = true; f.tasks.delete(body.requestId);
   return Response.json({...binding, settled: true, released: true});
  }
  return undefined;
 });
 await assert.rejects(task.read()); assert.equal(await task.refreshSettlement(), true);
 assert.equal(task.isSettled(), true); assert.equal(task.releaseUnused(), false);
 await assert.rejects(f.foundation.runtimePort.readTaskStatus(command().requestId), /captured original Dataset/);
 f.allow();
 const recovered = await task.read();
 assert.equal(recovered.status, "succeeded"); assert.deepEqual(recovered.data, {runId: command().requestId, status: "succeeded"});
 assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 1);
});

test("Dataset input is captured before permission awaits and cannot change the eventual native request", async t => {
  const f = await fixture(t), held = deferred(), entered = deferred(), input = command();
  let first = true;
  f.permissionHook(async () => {if (first) {first = false; entered.release(); await held.promise;}});
  const preparation = f.prepare(input); await entered.promise;
  input.payload.sourceInputs[0].localPath = "/synthetic/changed"; input.payload.split.seed = 99;
  input.metadata.workspaceId = "workspace.changed";
  held.release(); const task = await preparation; await task.start();
  const issued = f.calls.find(c => c.path === "/tasks/start")!.body;
  assert.equal(issued.payload.sourceInputs[0].localPath, "/synthetic/source.csv");
  assert.equal(issued.payload.split.seed, 7);
  assert.equal(issued.metadata.workspaceId, "workspace.original");
});

test("source selectors and active input cannot enter Dataset permission or dispatch", async t => {
  const f = await fixture(t); let permissions = 0, active = 0;
  f.permissionHook(async () => {permissions++;});
  const accessor = Object.defineProperty({}, "modelId", {enumerable: true, get() {active++; return "synthetic/model";}});
  const proxy = new Proxy(command().payload, {ownKeys() {active++; return [];}});
  for (const payload of [accessor, proxy, {...command().payload, sourceManifest: null},
    {...command().payload, sourceTransfer: {}}, {...command().payload, approvedLocal: {}}])
    await assert.rejects(f.foundation.runtimePort.prepareDatasetTask!({...command(), payload}, f.admission));
  assert.equal(permissions, 0); assert.equal(active, 0); assert.equal(f.tasks.size, 0);
});

test("a prepared Dataset reserves its ID against other original families without granting their completion", async t => {
  const f = await fixture(t), task = await f.prepare();
  const validation = await f.foundation.runtimePort.prepareValidationTask!({...command(), taskType: "validate-model",
    payload: {modelRecordId: "model.1", modelPath: "/synthetic/registered-model"}}, f.admission);
  assert.ok(validation); assert.equal(validation.releaseUnused(), true);
  await assert.rejects(validation.start()); assert.equal(task.isSettled(), false);
  await task.start(); assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 1);
});

test("missing original host admission supplies only a permanently unissued Dataset handle", async t => {
  const f = await fixture(t, {bound: false});
  const task = await f.foundation.runtimePort.prepareDatasetTask!(command(), f.admission);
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
  await assert.rejects(f.foundation.runtimePort.cancelTask(command().requestId), /captured original Dataset/);
  assert.equal(next.isSettled(), false); assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 1);
});

test("Dataset workspace mismatch never asks permission or issues a worker request", async t => {
  const f = await fixture(t); let checks = 0;
  f.permissionHook(async () => {checks++;});
  await assert.rejects(f.foundation.runtimePort.prepareDatasetTask!({...command(),
    payload: {...command().payload, workspaceId: "workspace.other"}}, f.admission));
  assert.equal(checks, 0); assert.equal(f.tasks.size, 0);
});

test("Dataset long prompt and private request metadata do not widen the worker's safe Start acknowledgement", async t => {
  const f = await fixture(t), input: any = command();
  input.payload.recipe = {task: {taskType: "llm-instruction", textInputMode: "generate"}, generation: generationSettings()};
  input.metadata.note = "m".repeat(4000);
  const task = await f.prepare(input), started = await task.start();
  assert.equal(started.accepted, true);
  assert.deepEqual(started.metadata, {workspaceId, runtimeId: "python-sidecar"});
  const issued = f.calls.find(c => c.path === "/tasks/start")!.body;
  assert.deepEqual(issued.payload.recipe, input.payload.recipe);
  assert.equal(issued.metadata.note, input.metadata.note);
  assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 1);
});
