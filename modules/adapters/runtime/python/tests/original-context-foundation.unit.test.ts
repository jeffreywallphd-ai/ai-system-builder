import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {PassThrough} from "node:stream";
import test, {type TestContext} from "node:test";
import {createPythonRuntimeAdapterFoundation} from "../createPythonRuntimePort";
import {OWNED_RUNTIME_READY_PREFIX} from "../supervisor/ownedPythonRuntimeProof";
import {ORIGINAL_CONTEXT_CAPABILITY} from "../client/originalContextTaskSession";
import type {PreparedPythonContextTask} from "../../../../application/ports/runtime";
import type {StartPythonRuntimeTaskRequest} from "../../../../contracts/runtime";

const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
const command = () => ({requestId: "context.original", taskType: "generate-context-artifact", timeoutMs: 1000,
  payload: {workspaceId: "workspace.original", kind: "markdown-context-pack", name: "Synthetic Context", sources: [],
    manualEntries: [{id: "entry.1", title: "Synthetic", content: "Synthetic source", digest: "sha256:" + "a".repeat(64)}],
    chunking: {strategy: "fixed-length", chunkCharacters: 128, overlapCharacters: 0},
    contextPack: {inputMode: "manual", method: "none"}, runtime: {runtimeWorkingDirectory: "synthetic-owned"}},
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
        capabilities: ["generate-context-artifact", ...(options.legacy ? [] : [ORIGINAL_CONTEXT_CAPABILITY])]});
      if (path === "/tasks/start") tasks.set(body.requestId, body);
      const answer = await hook?.(path, body); if (answer) return answer;
      if (path === "/tasks/start") return Response.json({requestId: body.requestId, taskType: body.taskType,
        accepted: true, status: "running", metadata: {...body.metadata, runtimeId: runtime.runtimeId}});
      if (path.endsWith("/context/completion")) {
        const issue = tasks.get(body.requestId); assert.equal(body.token, issue.originalCompletion.token);
        const {release, ...binding} = body; return Response.json({...binding, settled: physical, released: release && physical});
      }
      if (path.endsWith("/context/read")) return Response.json({requestId: body.requestId, taskType: tasks.get(body.requestId).taskType,
        status: "succeeded", data: {artifactPath: "synthetic-context.zip"}, metadata: {workspaceId: body.workspaceId, runtimeId: runtime.runtimeId}});
      if (path.endsWith("/context/cancel")) return Response.json({requestId: body.requestId, status: "running", cancelled: false,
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
  const prepare = async (input: StartPythonRuntimeTaskRequest = command()): Promise<PreparedPythonContextTask> => {
    const task = await foundation.runtimePort.prepareContextTask!(input, admission); assert.ok(task);
    // This convenience helper requires an open preparation. Production callers
    // receive closed unused handles too; validate their permanent refusal and
    // original proof before reporting the refused setup to these older tests.
    if (task.isSettled() === true && task.releaseUnused() === true) {
      await assert.rejects(task.start()); await assert.rejects(task.read());
      assert.equal(task.releaseUnused(), true);
      throw new Error("Context preparation is unavailable; its original request is unused.");
    }
    return task;
  };
  return {foundation, calls, tasks, admission, prepare,
    finish() {physical = true;}, deny() {allowed = false;}, closeHost() {host = false;},
    hook(value: typeof hook) {hook = value;}, permissionHook(value: typeof permissionHook) {permissionHook = value;},
    currentHook(value: typeof currentHook) {currentHook = value;},
    facts: () => ({ordinary, installed, launches})};
}

test("preparation reserves the exact original identity before permission awaits, without model dispatch", async t => {
  const f = await fixture(t), held = deferred(), entered = deferred();
  f.permissionHook(async () => {entered.release(); await held.promise;});
  const preparation = f.prepare(); await entered.promise;
  await assert.rejects(f.foundation.runtimePort.startTask(command()), /already known/);
  await assert.rejects(f.prepare(), /unavailable/);
  assert.equal(f.tasks.size, 0); held.release(); const task = await preparation;
  assert.equal(task.isSettled(), false); assert.equal(task.releaseUnused(), true); assert.equal(task.isSettled(), true);
  assert.equal(task.releaseUnused(), true);
  await assert.rejects(task.start()); assert.equal(f.tasks.size, 0);
  assert.equal(f.facts().ordinary, 0); assert.equal(f.facts().launches, 1);
});

test("normal terminal result cannot release native proof or let generic task APIs adopt the private owner", async t => {
  const f = await fixture(t), task = await f.prepare(); await task.start();
  assert.equal((await task.read()).status, "succeeded"); assert.equal(task.isSettled(), false);
  await assert.rejects(f.foundation.runtimePort.readTaskStatus(command().requestId), /captured original Context task/);
  await assert.rejects(f.foundation.runtimePort.cancelTask(command().requestId), /captured original Context task/);
  assert.equal(await task.refreshSettlement(), false); assert.equal(task.isSettled(), false);
  f.finish(); assert.equal(await task.refreshSettlement(), true); assert.equal(task.isSettled(), true);
  await assert.rejects(task.start()); assert.equal(f.tasks.size, 1);
});

test("physical completion preserves the original business result until its caller reads it", async t => {
  const f = await fixture(t), task = await f.prepare(); await task.start(); f.finish();
  assert.equal(await task.refreshSettlement(), true); assert.equal(task.isSettled(), true);
  assert.equal(f.calls.filter(c => c.path.endsWith("/completion") && c.body.release).length, 0);
  assert.equal(task.releaseUnused(), false); // Preserve unread result custody.
  assert.equal((await task.read()).status, "succeeded");
  assert.equal(f.calls.filter(c => c.path.endsWith("/completion") && c.body.release).length, 1);
  assert.equal(task.isSettled(), true);
});

test("unknown issue keeps its original owner; later physical observation needs no renewed business permission", async t => {
  const f = await fixture(t), task = await f.prepare();
  f.hook(path => {if (path === "/tasks/start") throw new Error("Synthetic lost reply."); return undefined;});
  await assert.rejects(task.start()); assert.equal(task.isSettled(), false);
  await assert.rejects(f.foundation.runtimePort.startTask(command()), /already known/);
  f.deny(); await assert.rejects(task.read()); f.finish();
  assert.equal(await task.refreshSettlement(), true); assert.equal(task.isSettled(), true);
  assert.equal(task.releaseUnused(), false); // A settled lost ACK is not proof of non-dispatch.
  assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 1);
  assert.equal(f.calls.filter(c => c.path.endsWith("/context/read")).length, 0);
});

test("held original ACK and business read continuations prevent first publication", async t => {
  for (const operation of ["start", "read"] as const) {
    const f = await fixture(t), task = await f.prepare(), held = deferred(), entered = deferred();
    if (operation === "read") await task.start();
    f.hook(async path => {if (path === "/tasks/start" && operation === "start" || path.endsWith("/context/read") && operation === "read") {
      entered.release(); await held.promise;
    } return undefined;});
    const business = operation === "start" ? task.start() : task.read(); await entered.promise; f.finish();
    assert.equal(await task.refreshSettlement(), false); assert.equal(task.isSettled(), false);
    held.release(); await business; assert.equal(task.isSettled(), true);
  }
});

test("worker exit/status/stop cannot supply missing original backend proof or free its tracker", async t => {
  const f = await fixture(t), task = await f.prepare(); await task.start();
  await f.foundation.supervisor.stop(); assert.equal(task.isSettled(), false);
  await assert.rejects(task.refreshSettlement()); assert.equal(task.isSettled(), false);
  await assert.rejects(f.foundation.runtimePort.startTask(command()), /already known/);
  assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 1);
});

test("explicit healthy legacy capability absence returns no witness and starts no model", async t => {
  const f = await fixture(t, {legacy: true});
  assert.equal(await f.foundation.runtimePort.prepareContextTask!(command(), f.admission), undefined);
  assert.equal(f.tasks.size, 0); await f.foundation.runtimePort.startTask(command()); assert.equal(f.tasks.size, 1);
});

test("original preparation needs a bound live host and uses only the installed worker", async t => {
  const unbound = await fixture(t, {bound: false}); await assert.rejects(unbound.prepare()); assert.equal(unbound.tasks.size, 0);
  const closed = await fixture(t); closed.closeHost(); await assert.rejects(closed.prepare()); assert.equal(closed.tasks.size, 0);
  assert.equal(unbound.facts().ordinary + closed.facts().ordinary, 0);
});

test("permission withdrawal during preparation is no model issue and does not poison a fresh identity", async t => {
  const f = await fixture(t); let once = false;
  f.permissionHook(async () => {if (!once) {once = true; f.deny();}});
  await assert.rejects(f.prepare()); assert.equal(f.tasks.size, 0);
  await f.foundation.runtimePort.startTask(command()); assert.equal(f.tasks.size, 1);
});

test("known final-fence no-dispatch denial releases the unused original tracker", async t => {
  const f = await fixture(t), task = await f.prepare(); let checks = 0;
  // The original callback denies only the final dispatch fence, after the
  // start frame's own preflight guards. No fetch or native job is entered.
  f.currentHook(() => {if (++checks === 4) f.deny();});
  await assert.rejects(task.start()); assert.equal(f.tasks.size, 0); assert.equal(task.isSettled(), true);
  assert.equal(task.releaseUnused(), true); assert.equal(task.releaseUnused(), true);
  f.currentHook(undefined);
  await f.foundation.runtimePort.startTask(command()); assert.equal(f.tasks.size, 1);
});

test("all fixed Context operations retain native task and suboperation binding", async t => {
  for (const operation of ["inspect-source", "inspect-artifact", "query"]) {
    const f = await fixture(t);
    const input = {requestId: "context." + operation, taskType: "context-artifact-operation",
      payload: {operation, workspaceId: "workspace.original", localPath: "synthetic-owned.zip",
        ...(operation === "query" ? {query: "Synthetic query", maximumResults: 2} : {})}, metadata: {workspaceId: "workspace.original"}};
    const task = await f.prepare(input); await task.start();
    const issue = f.tasks.get(input.requestId);
    assert.equal(issue.originalCompletion.taskType, input.taskType);
    assert.equal(issue.originalCompletion.operation, operation);
    assert.equal((await task.read()).taskType, input.taskType);
    f.finish(); assert.equal(await task.refreshSettlement(), true);
    assert.equal(f.calls.filter(c => c.path.includes("/conversation/")).length, 0);
  }
});

test("large manual content is snapshotted before an admission await", async t => {
  const f = await fixture(t), input = command(), held = deferred(), entered = deferred();
  input.payload.manualEntries[0].content = "界".repeat(200_000);
  f.permissionHook(async () => {entered.release(); await held.promise;});
  const preparation = f.prepare(input); await entered.promise;
  input.payload.manualEntries[0].content = "Changed after capture";
  held.release(); const task = await preparation; await task.start();
  assert.equal(f.tasks.get(input.requestId).payload.manualEntries[0].content, "界".repeat(200_000));
});

test("original cancellation remains observation-only after permission withdrawal", async t => {
  const f = await fixture(t), task = await f.prepare(); await task.start(); f.deny();
  assert.equal((await task.cancel()).cancelled, false);
  assert.equal(task.isSettled(), false); await assert.rejects(task.read());
  f.finish(); assert.equal(await task.refreshSettlement(), true);
  assert.equal(f.calls.filter(c => c.path.endsWith("/context/read")).length, 0);
});

test("a pending original cancel continuation cannot publish first completion", async t => {
  const f = await fixture(t), task = await f.prepare(), held = deferred(), entered = deferred(); await task.start();
  f.hook(async path => {if (path.endsWith("/context/cancel")) {entered.release(); await held.promise;} return undefined;});
  const cancellation = task.cancel(); await entered.promise; f.finish();
  assert.equal(await task.refreshSettlement(), false); assert.equal(task.isSettled(), false);
  held.release(); await cancellation; assert.equal(task.isSettled(), true);
});
