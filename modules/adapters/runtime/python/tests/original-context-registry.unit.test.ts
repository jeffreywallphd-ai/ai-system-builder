import assert from "node:assert/strict";
import test from "node:test";
import {createPythonRuntimeTaskRegistryAdapter} from "../createPythonRuntimeTaskRegistryAdapter";
import type {CreatePythonRuntimeTaskRegistryAdapterOptions} from "../createPythonRuntimeTaskRegistryAdapter";
import type {PythonRuntimePort, PythonContextTaskAdmission, PreparedPythonContextTask} from "../../../../application/ports/runtime";
import {TaskType} from "../../../../contracts/runtime";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {EventEmitter} from "node:events";
import {PassThrough} from "node:stream";
import {createPythonRuntimeAdapterFoundation} from "../createPythonRuntimePort";
import {OWNED_RUNTIME_READY_PREFIX} from "../supervisor/ownedPythonRuntimeProof";
import {ORIGINAL_CONTEXT_CAPABILITY} from "../client/originalContextTaskSession";

const deferred = () => {let release!: () => void; const promise = new Promise<void>(resolve => {release = resolve;}); return {promise, release};};
const workspaceId = createWorkspaceId("workspace.original");
const command = (id = "context.original") => ({requestId: id, workspaceId, taskType: TaskType.CONTEXT_GENERATION,
  payload: {workspaceId, kind: "markdown-context-pack", name: "Synthetic Context", sources: [],
    manualEntries: [{id: "entry.1", title: "Synthetic", content: "Synthetic source", digest: "sha256:" + "a".repeat(64)}],
    chunking: {strategy: "fixed-length", chunkCharacters: 128, overlapCharacters: 0},
    contextPack: {inputMode: "manual", method: "none"}, runtime: {runtimeWorkingDirectory: "synthetic-owned"}},
  metadata: {organizationId: "org.original"}});

function fixture(config: {legacy?: boolean; noPrepare?: boolean; noInstalled?: boolean; noNormalReady?: boolean} = {}) {
  let live = true, physical = false, normal = 0, installed = 0, prepared = 0, starts = 0, generic = 0, unused = 0;
  let readyHook: (() => Promise<void>) | undefined, preparationHook: (() => void) | undefined;
  let operationHook: ((kind: string) => Promise<void>) | undefined;
  let captured: any, control: PythonContextTaskAdmission | undefined;
  const denied = async (): Promise<never> => {assert.fail("No unrelated operation.");};
  const cap: PreparedPythonContextTask = {
    async start() {assert.equal(this, cap); starts++; await operationHook?.("start");
      return {requestId: captured.requestId, taskType: captured.taskType, accepted: true, status: "running", metadata: captured.metadata};},
    async read() {assert.equal(this, cap); await operationHook?.("read");
      return {requestId: captured.requestId, taskType: captured.taskType, status: "succeeded", metadata: captured.metadata,
        data: {artifactPath: "synthetic-context.zip"}, progress: {message: "Synthetic completed Context"}};},
    async cancel() {assert.equal(this, cap); await operationHook?.("cancel");
      return {requestId: captured.requestId, taskType: captured.taskType, status: "running", cancelled: false, metadata: captured.metadata};},
    isSettled() {assert.equal(this, cap); return physical;},
    async refreshSettlement() {assert.equal(this, cap); await operationHook?.("refresh"); return physical;},
    releaseUnused() {assert.equal(this, cap); unused++; if (starts) return false; physical = true; return true;},
  };
  const runtime: PythonRuntimePort = {getHealthStatus: denied, getCapabilities: denied, ensureModelDownloaded: denied,
    resolveModelDownloadTaskResult: denied, getModelStatus: denied, unloadModels: denied,
    async startTask(input) {assert.equal(this, runtime); generic++;
      return {requestId: input.requestId, taskType: input.taskType, accepted: true, status: "running", metadata: input.metadata};},
    async readTaskStatus(id) {await operationHook?.("generic-read"); return {requestId: id, taskType: "generate-context-artifact", status: "running"};},
    async cancelTask(id) {await operationHook?.("generic-cancel"); return {requestId: id, status: "running", cancelled: false};},
    ...(!config.noInstalled ? {startTaskWithoutInstalling: denied} : {}),
    ...(!config.noPrepare ? {async prepareContextTask(input: any, admission: PythonContextTaskAdmission) {
      assert.equal(this, runtime); prepared++; captured = input; control = admission; preparationHook?.(); return config.legacy ? undefined : cap;
    }} : {}),
  };
  const options: CreatePythonRuntimeTaskRegistryAdapterOptions = {
    ...(!config.noNormalReady ? {async ensureRuntimeReady() {assert.equal(this, options); normal++; await readyHook?.();}} : {}),
    async ensureRuntimeReadyWithoutInstalling() {assert.equal(this, options); installed++; await readyHook?.();},
  };
  const registry = createPythonRuntimeTaskRegistryAdapter(runtime, options);
  const admission = {assertCurrent() {if (!live) throw new Error("Retired actor.");}, async assertAllowed() {if (!live) throw new Error("Permission denied.");}};
  const prepare = async (input = command(), existingOnly = false) => {
    const method = existingOnly ? registry.prepareContextTaskWithoutInstalling : registry.prepareContextTask;
    assert.ok(method); const task = await method(input, admission); assert.ok(task);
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
  return {runtime, options, registry, admission, cap, prepare, captured: () => captured, control: () => control!,
    finish() {physical = true;}, deny() {live = false;}, readyHook(hook: typeof readyHook) {readyHook = hook;},
    preparationHook(hook: typeof preparationHook) {preparationHook = hook;}, operationHook(hook: typeof operationHook) {operationHook = hook;},
    facts: () => ({normal, installed, prepared, starts, generic, unused})};
}

test("normal and installed-only preparation capture original receivers and never interchange readiness", async () => {
  for (const installedOnly of [false, true]) {
    const f = fixture(), task = await f.prepare(command(), installedOnly);
    assert.equal(f.facts().normal, installedOnly ? 0 : 1); assert.equal(f.facts().installed, installedOnly ? 1 : 0);
    assert.equal(f.facts().starts + f.facts().generic, 0);
    assert.equal(f.captured().metadata.workspaceId, workspaceId); assert.equal(f.captured().metadata.organizationId, "org.original");
    assert.equal(task.releaseUnused(), true); assert.equal(task.isSettled(), true);
  }
});

test("exact identity is reserved before readiness IO and generic APIs cannot adopt it", async () => {
  const f = fixture(), held = deferred(), entered = deferred();
  f.readyHook(async () => {entered.release(); await held.promise;});
  const preparation = f.prepare(); await entered.promise;
  await assert.rejects(f.prepare()); await assert.rejects(f.registry.startTask(command()));
  assert.equal((await f.registry.startTaskWithoutInstalling!(command())).kind, "unavailable");
  await assert.rejects(f.registry.getTaskStatus(command().requestId)); await assert.rejects(f.registry.cancelTask(command().requestId));
  assert.deepEqual((await f.registry.listTasks({workspaceId})).tasks, []);
  held.release(); assert.equal((await preparation).releaseUnused(), true);
});

test("large Unicode input is captured before readiness without borrowing the legacy one-MiB copier", async () => {
  const f = fixture(), input = command(), held = deferred(), entered = deferred();
  input.payload.manualEntries[0].content = "界".repeat(200_000);
  for (let at = 1; at < 5; at++) input.payload.manualEntries.push({...input.payload.manualEntries[0], id: "entry." + at});
  f.readyHook(async () => {entered.release(); await held.promise;}); const preparation = f.prepare(input); await entered.promise;
  input.payload.manualEntries[0].content = "Changed"; input.metadata.organizationId = "foreign";
  held.release(); const task = await preparation;
  assert.equal(f.captured().payload.manualEntries[0].content, "界".repeat(200_000));
  assert.equal(f.captured().metadata.organizationId, "org.original"); task.releaseUnused();
});

test("permission withdrawal during readiness starts no Context operation", async () => {
  const f = fixture(); f.readyHook(async () => {f.deny();}); await assert.rejects(f.prepare());
  assert.equal(f.facts().prepared + f.facts().starts, 0); await f.registry.startTask(command()); assert.equal(f.facts().generic, 1);
});

test("method substitution during readiness cannot choose a replacement producer", async () => {
  const f = fixture(); let replacement = 0;
  f.readyHook(async () => {f.runtime.prepareContextTask = async () => {replacement++; return f.cap;};});
  await assert.rejects(f.prepare()); assert.equal(replacement + f.facts().prepared, 0);
});

test("healthy legacy absence returns no proof and absent structural support invokes no readiness", async () => {
  const old = fixture({legacy: true}); assert.equal(await old.registry.prepareContextTask!(command(), old.admission), undefined);
  await old.registry.startTask(command()); assert.equal(old.facts().generic, 1);
  const missing = fixture({noPrepare: true}); assert.equal(missing.registry.prepareContextTask, undefined);
  assert.equal(missing.registry.prepareContextTaskWithoutInstalling, undefined); assert.equal(missing.facts().normal + missing.facts().installed, 0);
});

test("installed-only requires the existing verifier-backed capability and has no ordinary fallback", async () => {
  const missing = fixture({noInstalled: true}); assert.equal(missing.registry.prepareContextTaskWithoutInstalling, undefined);
  const f = fixture(); f.readyHook(async () => {throw new Error("Installed environment unavailable.");});
  await assert.rejects(f.prepare(command(), true)); assert.equal(f.facts().installed, 1);
  assert.equal(f.facts().normal + f.facts().prepared + f.facts().generic, 0);
});

test("unknown original dispatch stays retained while metadata observation survives business revocation", async () => {
  const f = fixture(), task = await f.prepare();
  f.operationHook(async kind => {if (kind === "start") throw new Error("Synthetic lost ACK.");});
  await assert.rejects(task.start()); assert.equal(task.isSettled(), false);
  await assert.rejects(f.registry.startTask(command())); await assert.rejects(f.prepare());
  f.deny(); await assert.rejects(task.read()); assert.equal((await task.cancel()).cancelled, false);
  f.finish(); assert.equal(await task.refreshSettlement(), true); assert.equal(task.isSettled(), true);
  assert.equal(f.facts().starts, 1);
});

test("positive physical cache cannot discard an unread original business result", async () => {
  const f = fixture(), task = await f.prepare(); await task.start(); f.finish();
  assert.equal(await task.refreshSettlement(), true); await assert.rejects(f.registry.getTaskStatus(command().requestId));
  const result = await task.read(); assert.ok(!("recordType" in result));
  assert.equal(result.taskType, TaskType.CONTEXT_GENERATION); assert.equal(result.workspaceId, workspaceId);
  assert.deepEqual(result.data, {artifactPath: "synthetic-context.zip"});
  await f.registry.startTask(command()); assert.equal(f.facts().generic, 1);
});

test("pending start/read/cancel continuations prevent first cache publication", async () => {
  for (const kind of ["start", "read", "cancel"] as const) {
    const f = fixture(), task = await f.prepare(), held = deferred(), entered = deferred();
    if (kind !== "start") await task.start();
    f.operationHook(async operation => {if (operation === kind) {entered.release(); await held.promise;}});
    const operation = task[kind](); await entered.promise; f.finish();
    assert.equal(await task.refreshSettlement(), false); assert.equal(task.isSettled(), false);
    held.release(); await operation; assert.equal(task.isSettled(), true);
  }
});

test("withdrawn preparation handoff closes only the exact unissued original capability", async () => {
  const f = fixture(); f.preparationHook(() => f.deny()); await assert.rejects(f.prepare());
  assert.equal(f.facts().unused, 1); assert.equal(f.facts().starts, 0);
  await f.registry.startTask(command()); assert.equal(f.facts().generic, 1);
});

test("unissued cancellation closes preparation without invoking the model or original cancel", async () => {
  const f = fixture(), task = await f.prepare();
  f.operationHook(async () => {assert.fail("No original operation.");});
  assert.equal((await task.cancel()).cancelled, true); assert.equal(task.isSettled(), true); await assert.rejects(task.start());
});

test("the existing bounded capacity counts private preparations and releases only their own unused slot", async () => {
  const f = fixture(), tasks = [];
  for (let at = 0; at < 256; at++) tasks.push(await f.prepare(command("context." + at)));
  const count = f.facts().normal; await assert.rejects(f.prepare(command("overflow"))); assert.equal(f.facts().normal, count);
  assert.equal(tasks[0].releaseUnused(), true); assert.ok(await f.prepare(command("fresh")));
});

test("active request fields and runtime preparation getters cannot run during capture", async () => {
  const f = fixture(); let getters = 0;
  const input = command(); Object.defineProperty(input, "payload", {get() {getters++; throw new Error("Never evaluate.");}});
  await assert.rejects(f.prepare(input)); assert.equal(getters + f.facts().normal + f.facts().prepared, 0);
  Object.defineProperty(f.runtime, "prepareContextTask", {get() {getters++; throw new Error("Never evaluate.");}});
  assert.throws(() => createPythonRuntimeTaskRegistryAdapter(f.runtime, f.options)); assert.equal(getters, 0);
});

test("generic observations started earlier cannot publish or adopt a newly reserved private owner", async () => {
  for (const kind of ["generic-read", "generic-cancel"]) {
    const f = fixture(), held = deferred(), entered = deferred();
    f.operationHook(async operation => {if (operation === kind) {entered.release(); await held.promise;}});
    const observation = kind === "generic-read" ? f.registry.getTaskStatus(command().requestId) : f.registry.cancelTask(command().requestId);
    await entered.promise; const task = await f.prepare(); held.release(); await assert.rejects(observation);
    assert.deepEqual((await f.registry.listTasks({workspaceId})).tasks, []); assert.equal(task.releaseUnused(), true);
  }
});

test("registry composes the real Foundation and private HTTP session under both readiness policies", async t => {
  for (const installedOnly of [false, true]) {
    let alive = false, physical = false, ordinary = 0, installed = 0;
    const calls: string[] = [];
    const runtime = {runtimeId: "python-sidecar", workerStartedAt: "2026-12-07T00:00:00.000Z"};
    const foundation = createPythonRuntimeAdapterFoundation({client: {baseUrl: "http://127.0.0.1:43111",
      fetchImplementation: (async (url: unknown, init?: RequestInit) => {
        const path = new URL(String(url)).pathname; calls.push(path);
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        if (path === "/health") return Response.json(alive ? {healthy: true, status: {status: "ready", ...runtime}} : {}, {status: alive ? 200 : 401});
        if (path === "/capabilities") return Response.json({runtimeId: runtime.runtimeId, capabilities: [ORIGINAL_CONTEXT_CAPABILITY]});
        if (path === "/tasks/start") return Response.json({requestId: body.requestId, taskType: body.taskType, accepted: true,
          status: "running", metadata: {...body.metadata, runtimeId: runtime.runtimeId}});
        if (path.endsWith("/context/completion")) {
          const {release, ...binding} = body; return Response.json({...binding, settled: physical, released: release && physical});
        }
        if (path.endsWith("/context/read")) return Response.json({requestId: body.requestId, taskType: "generate-context-artifact",
          status: "succeeded", metadata: {workspaceId, runtimeId: runtime.runtimeId}, data: {artifactPath: "synthetic-context.zip"}});
        assert.fail("No generic task or unrelated endpoint: " + path);
      }) as never}, supervisor: {command: "synthetic-python", startupTimeoutMs: 100, healthCheckIntervalMs: 1,
      async verifyRuntimeEnvironment() {installed++; return true;}, async prepareRuntimeEnvironment() {ordinary++;},
      spawnImplementation: ((_command: string, _args: readonly string[], options: {env?: NodeJS.ProcessEnv}) => {
        alive = true;
        const child = new EventEmitter() as EventEmitter & {stdout: PassThrough; stderr: PassThrough; kill(): boolean};
        child.stdout = new PassThrough(); child.stderr = new PassThrough();
        child.kill = () => {alive = false; queueMicrotask(() => {child.emit("exit", 0); child.stdout.end(); child.stderr.end(); child.emit("close", 0);}); return true;};
        queueMicrotask(() => child.stdout.write(OWNED_RUNTIME_READY_PREFIX + options.env?.PYTHON_RUNTIME_STARTUP_PROOF + " 127.0.0.1:43111\n")); return child;
      }) as never}});
    foundation.bindHostAdmission(() => {}); t.after(async () => {await foundation.supervisor.stop();});
    const registry = createPythonRuntimeTaskRegistryAdapter(foundation.runtimePort, {
      ensureRuntimeReady: async () => {await foundation.supervisor.start();},
      ensureRuntimeReadyWithoutInstalling: async () => {await foundation.supervisor.startWithoutInstalling!();},
    });
    const admission = {assertCurrent() {}, async assertAllowed() {}};
    const task = await (installedOnly ? registry.prepareContextTaskWithoutInstalling! : registry.prepareContextTask!)(command(), admission);
    assert.ok(task); await task.start(); assert.equal((await task.read()).status, "succeeded");
    assert.equal(await task.refreshSettlement(), false); physical = true;
    assert.equal(await task.refreshSettlement(), true); assert.equal(task.isSettled(), true);
    assert.equal(ordinary, installedOnly ? 0 : 1); assert.equal(installed, installedOnly ? 1 : 0);
    assert.equal(calls.filter(path => path === "/tasks/start").length, 1);
  }
});

test("generic start cannot publish a reply naming an existing private Context owner", async () => {
  const f = fixture(), original = await f.prepare();
  f.runtime.startTask = async input => ({requestId: command().requestId, taskType: input.taskType, accepted: true, status: "running", metadata: input.metadata});
  await assert.rejects(f.registry.startTask(command("generic.other")));
  assert.deepEqual((await f.registry.listTasks({workspaceId})).tasks, []);
  assert.equal(original.releaseUnused(), true);
});
test("known original pre-dispatch closure releases only its unused private registry association", async t => {
  for (const installedOnly of [false, true]) {
    let alive = false, physical = false, ordinary = 0, installed = 0;
    const calls: string[] = [];
    const runtime = {runtimeId: "python-sidecar", workerStartedAt: "2026-12-07T00:00:00.000Z"};
    const foundation = createPythonRuntimeAdapterFoundation({client: {baseUrl: "http://127.0.0.1:43111",
      fetchImplementation: (async (url: unknown, init?: RequestInit) => {
        const path = new URL(String(url)).pathname; calls.push(path);
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        if (path === "/health") return Response.json(alive ? {healthy: true, status: {status: "ready", ...runtime}} : {}, {status: alive ? 200 : 401});
        if (path === "/capabilities") return Response.json({runtimeId: runtime.runtimeId, capabilities: [ORIGINAL_CONTEXT_CAPABILITY]});
        if (path === "/tasks/start") return Response.json({requestId: body.requestId, taskType: body.taskType, accepted: true,
          status: "running", metadata: {...body.metadata, runtimeId: runtime.runtimeId}});
        if (path.endsWith("/context/completion")) {
          const {release, ...binding} = body; return Response.json({...binding, settled: physical, released: release && physical});
        }
        if (path.endsWith("/context/read")) return Response.json({requestId: body.requestId, taskType: "generate-context-artifact",
          status: "succeeded", metadata: {workspaceId, runtimeId: runtime.runtimeId}, data: {artifactPath: "synthetic-context.zip"}});
        assert.fail("No generic task or unrelated endpoint: " + path);
      }) as never}, supervisor: {command: "synthetic-python", startupTimeoutMs: 100, healthCheckIntervalMs: 1,
      async verifyRuntimeEnvironment() {installed++; return true;}, async prepareRuntimeEnvironment() {ordinary++;},
      spawnImplementation: ((_command: string, _args: readonly string[], options: {env?: NodeJS.ProcessEnv}) => {
        alive = true;
        const child = new EventEmitter() as EventEmitter & {stdout: PassThrough; stderr: PassThrough; kill(): boolean};
        child.stdout = new PassThrough(); child.stderr = new PassThrough();
        child.kill = () => {alive = false; queueMicrotask(() => {child.emit("exit", 0); child.stdout.end(); child.stderr.end(); child.emit("close", 0);}); return true;};
        queueMicrotask(() => child.stdout.write(OWNED_RUNTIME_READY_PREFIX + options.env?.PYTHON_RUNTIME_STARTUP_PROOF + " 127.0.0.1:43111\n")); return child;
      }) as never}});
    foundation.bindHostAdmission(() => {}); t.after(async () => {await foundation.supervisor.stop();});
    let live = true;
    const prepareOriginal = foundation.runtimePort.prepareContextTask!;
    foundation.runtimePort.prepareContextTask = async function(input, control) {
      const cap = await prepareOriginal.call(foundation.runtimePort, input, control); assert.ok(cap);
      return Object.freeze({...cap, async start() {live = false; return cap.start();}});
    };
    const registry = createPythonRuntimeTaskRegistryAdapter(foundation.runtimePort, {
      ensureRuntimeReady: async () => {await foundation.supervisor.start();},
      ensureRuntimeReadyWithoutInstalling: async () => {await foundation.supervisor.startWithoutInstalling!();},
    });
    const admission = {assertCurrent() {if (!live) throw new Error("Synthetic withdrawn actor.");}, async assertAllowed() {}};
    const task = await (installedOnly ? registry.prepareContextTaskWithoutInstalling! : registry.prepareContextTask!)(command(), admission);
    assert.ok(task); await assert.rejects(task.start());
    assert.equal(calls.filter(path => path === "/tasks/start").length, 0);
    assert.equal(task.isSettled(), true); live = true;
    assert.equal(task.releaseUnused(), true, "Original no-effect closure must not strand its registry capacity.");
    const replacement = await registry.prepareContextTask!(command(), admission); assert.ok(replacement);
    assert.equal(replacement.releaseUnused(), true);
  }
});
