import assert from "node:assert/strict";
import test from "node:test";
import {createPythonRuntimeTaskRegistryAdapter, type CreatePythonRuntimeTaskRegistryAdapterOptions} from "../python/createPythonRuntimeTaskRegistryAdapter";
import type {RuntimeTaskRegistryPort, PythonRuntimePort, PythonContextTaskAdmission, PreparedPythonContextTask} from "../../../application/ports/runtime";
import {TaskType} from "../../../contracts/runtime";
import {createWorkspaceId} from "../../../contracts/workspace";
import {copyBoundedPassiveData} from "../../../contracts/shared";
import {captureContextTaskData} from "../contextTaskData";
import {createRuntimeTaskRegistryRouter} from "../createRuntimeTaskRegistryRouter";
import {createDesktopRuntimeTaskRegistry} from "../../../hosts/desktop/composition/composeDesktopRuntimeTaskRegistry";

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
    finish() {physical = true;}, deny() {live = false;}, allow() {live = true;}, readyHook(hook: typeof readyHook) {readyHook = hook;},
    preparationHook(hook: typeof preparationHook) {preparationHook = hook;}, operationHook(hook: typeof operationHook) {operationHook = hook;},
    facts: () => ({normal, installed, prepared, starts, generic, unused})};
}

function routerFixture(config: Parameters<typeof fixture>[0] = {}, desktop = false) {
  const f = fixture(config); let imageCalls = 0;
  const image: RuntimeTaskRegistryPort = {
    async startTask(request) {imageCalls++; return {requestId: request.requestId ?? "image.legacy", status: "queued"};},
    async getTaskStatus(requestId) {imageCalls++; return {recordType: "not-found", requestId, status: "unknown", concurrencyClass: "unknown",
      error: {code: "runtime_task_not_found", message: "Synthetic missing task", retryable: false}};},
    async cancelTask(requestId) {imageCalls++; return {requestId, status: "unknown", cancelled: false,
      message: "Runtime task was not found in this task registry delegate."};},
    async listTasks() {imageCalls++; return {tasks: []};},
  };
  const router = desktop ? createDesktopRuntimeTaskRegistry({pythonRuntimeTaskRegistry: f.registry, imageRuntimeTaskRegistry: image})
    : createRuntimeTaskRegistryRouter({python: f.registry, image});
  const prepare = async (input = command(), installed = false) => {
    const method = installed ? router.prepareContextTaskWithoutInstalling : router.prepareContextTask;
    assert.ok(method); const task = await method(input, f.admission); assert.ok(task);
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
  return {...f, image, router, prepare, imageCalls: () => imageCalls};
}

test("shared and Desktop-composed routers forward exact normal/installed Context capabilities and separate unread custody", async () => {
  for (const desktop of [false, true]) for (const installed of [false, true]) {
    const f = routerFixture({}, desktop), task = await f.prepare(command(), installed);
    assert.equal(f.facts().normal, installed ? 0 : 1); assert.equal(f.facts().installed, installed ? 1 : 0);
    assert.equal((await task.start()).requestId, command().requestId); f.finish();
    assert.equal(await task.refreshSettlement(), true);
    assert.equal((await f.router.getTaskStatus(command().requestId)).status, "unknown");
    assert.equal(f.imageCalls(), 0); // No generic discovery of the unread result.
    const result = await task.read(); assert.ok(!("recordType" in result));
    assert.equal(result.workspaceId, workspaceId); assert.equal(result.taskType, TaskType.CONTEXT_GENERATION);
    assert.deepEqual(result.data, {artifactPath: "synthetic-context.zip"});
    assert.equal(f.facts().starts, 1); assert.equal(task.releaseUnused(), false);
    await f.router.startTask(command()); assert.equal(f.facts().generic, 1);
  }
});

test("shared router preserves the fixed Context retrieval query family and workspace", async () => {
  const f = routerFixture();
  const request = {requestId: "context:query", workspaceId, taskType: TaskType.CONTEXT_RETRIEVAL,
    payload: {workspaceId, operation: "query", artifactId: "context.synthetic", localPath: "synthetic-owned/context.zip",
      mediaType: "application/zip", digest: "sha256:" + "b".repeat(64), sizeBytes: 32,
      runtime: {runtimeWorkingDirectory: "synthetic-owned"}, query: "Synthetic question", maximumResults: 3}};
  const task = await f.router.prepareContextTask!(request, f.admission); assert.ok(task); await task.start();
  assert.equal(f.captured().taskType, "context-artifact-operation"); assert.equal(f.captured().payload.operation, "query");
  const result = await task.read(); assert.ok(!("recordType" in result)); assert.equal(result.taskType, TaskType.CONTEXT_RETRIEVAL);
  assert.equal(result.workspaceId, workspaceId); f.finish(); assert.equal(await task.refreshSettlement(), true);
});

test("original Context router snapshots legal large Unicode input before readiness and does not widen generic data", async () => {
  const f = routerFixture(), held = deferred(), entered = deferred(), input = command();
  input.payload.manualEntries[0].content = "\u754c".repeat(200_000);
  for (let index = 1; index < 5; index++) input.payload.manualEntries.push({...input.payload.manualEntries[0], id: "entry." + index});
  f.readyHook(async () => {entered.release(); await held.promise;});
  const preparing = f.prepare(input); await entered.promise;
  input.payload.manualEntries[0].content = "Changed"; input.metadata.organizationId = "foreign";
  held.release(); const task = await preparing;
  assert.equal(f.captured().payload.manualEntries[0].content, "\u754c".repeat(200_000));
  assert.equal(f.captured().metadata.organizationId, "org.original"); assert.equal(task.releaseUnused(), true);
  assert.throws(() => copyBoundedPassiveData({text: "x".repeat(2049)}));
  assert.throws(() => captureContextTaskData({entries: Array.from({length: 20}, () => "\u754c".repeat(200_000))}));
  let getters = 0; assert.throws(() => captureContextTaskData({get text() {getters++; return "forbidden";}})); assert.equal(getters, 0);
});

test("private Context identity is reserved before readiness and cannot enter generic start/read/cancel/list", async () => {
  const f = routerFixture(), held = deferred(), entered = deferred();
  f.readyHook(async () => {entered.release(); await held.promise;});
  const preparing = f.prepare(); await entered.promise;
  await assert.rejects(f.prepare()); await assert.rejects(f.router.startTask(command()));
  assert.equal((await f.router.startTaskWithoutInstalling!(command())).kind, "unavailable");
  assert.equal((await f.router.getTaskStatus(command().requestId)).status, "unknown");
  assert.equal((await f.router.cancelTask(command().requestId)).cancelled, false); assert.equal(f.imageCalls(), 0);
  f.image.listTasks = async () => ({tasks: [{requestId: command().requestId, workspaceId, taskType: TaskType.IMAGE_GENERATION,
    status: "running", concurrencyClass: "gpu-exclusive", data: {private: true}}]});
  assert.deepEqual((await f.router.listTasks({workspaceId})).tasks, []);
  held.release(); const task = await preparing; assert.equal(task.releaseUnused(), true);
});

test("lost ACK and withdrawn business permission keep original cancellation and physical observation without fallback", async () => {
  const f = routerFixture(), task = await f.prepare();
  f.operationHook(async kind => {if (kind === "start") throw new Error("Synthetic lost ACK.");});
  await assert.rejects(task.start()); f.deny(); await assert.rejects(task.read());
  assert.equal((await task.cancel()).cancelled, false); assert.equal(task.isSettled(), false);
  f.finish(); assert.equal(await task.refreshSettlement(), true);
  assert.equal((await f.router.getTaskStatus(command().requestId)).status, "unknown");
  await assert.rejects(f.router.startTask(command())); assert.equal(f.facts().generic + f.imageCalls(), 0);
  f.allow(); assert.ok(!("recordType" in await task.read()));
});

test("known legacy absence and structural unsupported paths preserve existing behavior without modern fallback", async () => {
  const legacy = routerFixture({legacy: true});
  assert.equal(await legacy.router.prepareContextTask!(command(), legacy.admission), undefined);
  await legacy.router.startTask(command()); assert.equal(legacy.facts().generic, 1);
  const missing = routerFixture({noPrepare: true}); assert.equal(missing.router.prepareContextTask, undefined);
  assert.equal(missing.router.prepareContextTaskWithoutInstalling, undefined);
  const noInstalled = routerFixture({noInstalled: true}); assert.equal(noInstalled.router.prepareContextTaskWithoutInstalling, undefined);
  assert.equal(noInstalled.facts().normal + noInstalled.facts().installed, 0);
  const unknown = routerFixture(); unknown.registry.prepareContextTask = async () => {throw new Error("Synthetic replacement.");};
  // Capture the unknown producer in a new router, then retain its entered failure.
  const router = createRuntimeTaskRegistryRouter({python: unknown.registry, image: unknown.image});
  await assert.rejects(router.prepareContextTask!(command(), unknown.admission));
  await assert.rejects(router.startTask(command())); assert.equal((await router.getTaskStatus(command().requestId)).status, "unknown");
  assert.equal(unknown.facts().generic + unknown.imageCalls(), 0);
});

test("replacement producer and admission getters cannot enter original preparation", async () => {
  const f = routerFixture(); let replacement = 0;
  const control = {assertCurrent() {}, async assertAllowed() {f.registry.prepareContextTask = async () => {replacement++; return undefined;};}};
  const refused = await f.router.prepareContextTask!(command(), control); assert.ok(refused);
  await assert.rejects(refused.start()); await assert.rejects(refused.read());
  assert.equal(refused.releaseUnused(), true); assert.equal(f.facts().prepared + replacement, 0);
  let getters = 0;
  const bad = {assertCurrent() {}, get assertAllowed() {getters++; return async () => {};}};
  await assert.rejects(f.router.prepareContextTask!(command(), bad)); assert.equal(getters, 0);
  Object.defineProperty(f.registry, "prepareContextTask", {get() {getters++; return undefined;}});
  assert.throws(() => createRuntimeTaskRegistryRouter({python: f.registry, image: f.image})); assert.equal(getters, 0);
});

test("original no-dispatch proof survives an outer denied start and stays idempotent", async () => {
  const f = routerFixture(), task = await f.prepare(); f.deny();
  await assert.rejects(task.start()); assert.equal(f.facts().starts, 0);
  assert.equal(task.releaseUnused(), true); assert.equal(task.releaseUnused(), true); assert.equal(task.isSettled(), true);
  await f.router.startTask(command()); assert.equal(f.facts().generic, 1);
});

test("pending original start/read/cancel/refresh frames delay the first router completion cache", async () => {
  for (const kind of ["start", "read", "cancel", "refresh"] as const) {
    const f = routerFixture(), task = await f.prepare(), held = deferred(), entered = deferred();
    if (kind !== "start") await task.start();
    f.operationHook(async name => {if (name === kind) {entered.release(); await held.promise;}});
    const operation = kind === "refresh" ? task.refreshSettlement() : task[kind](); await entered.promise; f.finish();
    assert.equal(task.isSettled(), false); await assert.rejects(f.router.startTask(command()));
    held.release(); await operation;
    if (!task.isSettled()) await task.refreshSettlement(); assert.equal(task.isSettled(), true);
  }
});

test("in-flight generic observation prevents adopting that identity as a new original task", async () => {
  const f = routerFixture(), held = deferred(), entered = deferred();
  const originalRead = f.image.getTaskStatus;
  f.image.getTaskStatus = async id => {entered.release(); await held.promise; return originalRead.call(f.image, id);};
  f.registry.getTaskStatus = id => originalRead.call(f.image, id);
  const reading = f.router.getTaskStatus(command().requestId); await entered.promise;
  await assert.rejects(f.prepare()); assert.equal(f.facts().prepared, 0);
  held.release(); assert.equal((await reading).status, "unknown");
  const task = await f.prepare(); assert.equal(task.releaseUnused(), true);
});

test("generic start cannot publish a private Context ID returned after its await", async () => {
  const f = routerFixture(), held = deferred(), entered = deferred();
  f.image.startTask = async () => {entered.release(); await held.promise; return {requestId: command().requestId, status: "queued"};};
  const starting = f.router.startTask({requestId: "image.outer", workspaceId, taskType: TaskType.IMAGE_GENERATION, payload: {prompt: "Synthetic"}});
  await entered.promise; const task = await f.prepare(); held.release(); await assert.rejects(starting);
  assert.equal((await f.router.getTaskStatus(command().requestId)).status, "unknown");
  await task.start(); assert.equal(f.facts().starts, 1); f.finish(); await task.read();
});

test("generic read and cancellation cannot expose a private Context ID through another identity", async () => {
  for (const kind of ["read", "cancel"] as const) {
    const f = routerFixture(), held = deferred(), entered = deferred();
    if (kind === "read") f.image.getTaskStatus = async () => {entered.release(); await held.promise; return {requestId: command().requestId,
      workspaceId, taskType: TaskType.CONTEXT_GENERATION, status: "succeeded", concurrencyClass: "cpu-light", data: {private: true}};};
    else f.image.cancelTask = async () => {entered.release(); await held.promise; return {requestId: command().requestId, status: "cancelled", cancelled: true};};
    const observing = kind === "read" ? f.router.getTaskStatus("other.identity") : f.router.cancelTask("other.identity");
    await entered.promise; const task = await f.prepare(); held.release(); const result = await observing;
    assert.equal(result.requestId, "other.identity"); assert.equal(result.status, "unknown"); assert.equal("data" in result, false);
    assert.equal(task.releaseUnused(), true);
  }
});

test("a contradictory generic ACK cannot free its originally dispatched identity for Context preparation", async () => {
 const f = routerFixture();
 f.image.startTask = async () => ({requestId: "image.other", status: "queued"});
 await f.router.startTask({requestId: command().requestId, workspaceId, taskType: TaskType.IMAGE_GENERATION, payload: {prompt: "Synthetic"}});
 await assert.rejects(f.prepare(), "A contradictory reply is not proof that the requested identity was never dispatched.");
 assert.equal(f.facts().prepared, 0);
});

test("a captured Context preparation method cannot enter with a substituted delegate receiver", async () => {
 const f = routerFixture(); let foreign = 0;
 const originalPrepare = f.registry.prepareContextTask!;
 const python: RuntimeTaskRegistryPort = {...f.registry, async prepareContextTask(request, admission) {
   if (this !== python) foreign++;
   return originalPrepare.call(this, request, admission);
 }};
 const delegates = {python, image: f.image}; const router = createRuntimeTaskRegistryRouter(delegates);
 const replacement: RuntimeTaskRegistryPort = {...python};
 const control = {assertCurrent() {}, async assertAllowed() {delegates.python = replacement;}};
 const task = await router.prepareContextTask!(command(), control);
 assert.ok(task); assert.equal(task.releaseUnused(), true);
 assert.equal(f.facts().prepared, 1, "The captured original producer remains usable.");
 assert.equal(foreign, 0, "Only the actual original producer receiver may be invoked after admission awaits.");
});
