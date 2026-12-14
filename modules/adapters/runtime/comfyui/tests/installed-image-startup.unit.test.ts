import assert from "node:assert/strict";
import {test} from "node:test";
import {EventEmitter} from "node:events";
import {PassThrough} from "node:stream";
import type {ChildProcess} from "node:child_process";
import type {RuntimeInstallerPort} from "../../../../application/ports/runtime-installer";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {TaskType} from "../../../../contracts/runtime";
import {DEFAULT_COMFYUI_REPOSITORY_URL} from "../../installer/comfyui/createComfyUiRuntimeInstaller";
import {createComfyUiRuntimeSupervisor, type CreateComfyUiRuntimeSupervisorOptions} from "../createComfyUiRuntimeSupervisor";
import {createComfyUiImageGenerationRuntimeAdapter} from "../createComfyUiImageGenerationRuntimeAdapter";

const root = "/controlled/managed-comfy";
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => {resolve = done;});
  return {promise, resolve};
}
function fixture() {
  let permitted = true, spawnCount = 0, statusReads = 0, healthReads = 0, installs = 0, repairs = 0, kills = 0;
  let onHealth: () => Promise<void> = async () => {};
  let onCurrent: () => void = () => {};
  let onAllowed: () => Promise<void> = async () => {};
  let onLog: (message: string) => void = () => {};
  let terminate = true;
  const children: ChildProcess[] = [], spawnOptions: unknown[] = [];
  const status = {targetId: "comfyui", status: "installed", installRoot: root, requestedRef: "pinned-ref",
    source: {type: "git", repositoryUrl: DEFAULT_COMFYUI_REPOSITORY_URL}};
  const installer = {
    async getInstallStatus() {statusReads++; return status;},
    async ensureInstalled() {installs++; throw new Error("Unexpected installation");},
    async repairInstall() {repairs++; throw new Error("Unexpected repair");},
  };
  const admission = {
    assertCurrent() {onCurrent(); if (!permitted) throw new Error("withdrawn");},
    async assertAllowed() {await onAllowed(); if (!permitted) throw new Error("withdrawn");},
  };
  const options: CreateComfyUiRuntimeSupervisorOptions = {
    workingDirectory: "/different/ordinary-directory", installRoot: root, installSourceRef: "pinned-ref",
    installer: installer as unknown as RuntimeInstallerPort, autoInstall: true,
    startupTimeoutMs: 40, healthCheckIntervalMs: 1,
    spawnImplementation: ((...args: unknown[]) => {
      spawnCount++; spawnOptions.push(args[2]);
      const child = new EventEmitter() as ChildProcess;
      Object.assign(child, {stdout: new PassThrough(), stderr: new PassThrough(), exitCode: null, signalCode: null,
        kill() {kills++; if (!terminate) return false; Object.assign(child, {exitCode: 0}); child.emit("exit", 0, null); child.emit("close", 0, null); return true;}});
      children.push(child); return child;
    }) as CreateComfyUiRuntimeSupervisorOptions["spawnImplementation"],
    fetchImplementation: async () => {healthReads++; await onHealth(); return new Response(JSON.stringify({devices: []}));},
    logging: {log(entry) {onLog(entry.message);}},
  };
  const supervisor = createComfyUiRuntimeSupervisor(options);
  const start = () => supervisor.startWithoutInstalling!(admission);
  return {supervisor, start, installer, admission, options, status, children, spawnOptions,
    deny() {permitted = false;}, health(fn: () => Promise<void>) {onHealth = fn;}, current(fn: () => void) {onCurrent = fn;},
    allowed(fn: () => Promise<void>) {onAllowed = fn;}, log(fn: (message: string) => void) {onLog = fn;},
    termination(value: boolean) {terminate = value;}, counters: () => ({spawnCount, statusReads, healthReads, installs, repairs, kills})};
}

test("installed startup checks the existing managed source, launches that exact folder and shares original Stop", async () => {
  const f = fixture();
  await f.start();
  assert.equal(f.supervisor.getStatus(), "ready");
  assert.deepEqual(f.counters(), {spawnCount: 1, statusReads: 1, healthReads: 1, installs: 0, repairs: 0, kills: 0});
  assert.equal((f.spawnOptions[0] as {cwd: string}).cwd, root);
  assert.equal((f.spawnOptions[0] as {windowsHide: boolean}).windowsHide, true);
  await f.start();
  assert.equal(f.counters().spawnCount, 1); assert.equal(f.counters().healthReads, 2, "Reused process must still prove readiness");
  await f.supervisor.stop();
  assert.equal(f.counters().kills, 1); assert.equal(f.supervisor.getStatus(), "stopped");
});

test("missing, wrong, failed or unreadable managed installation refuses before spawn without installation", async () => {
  for (const change of ["status", "root", "source", "ref", "error", "getter", "proxy", "missing"] as const) {
    const f = fixture();
    if (change === "status") f.status.status = "not-installed";
    if (change === "root") f.status.installRoot = "/different/root";
    if (change === "source") f.status.source.repositoryUrl = "https://invalid.test/foreign";
    if (change === "ref") f.status.requestedRef = "foreign-ref";
    if (change === "error") Object.assign(f.status, {error: {code: "synthetic", message: "Unavailable"}});
    let hooks = 0;
    if (change === "getter") Object.defineProperty(f.status, "status", {enumerable: true, get() {hooks++; return "installed";}});
    if (change === "proxy") f.status.source = new Proxy(f.status.source, {get() {hooks++; return undefined;}});
    if (change === "missing") f.options.installer = undefined;
    await assert.rejects(f.start(), Error, change);
    assert.equal(hooks, 0, change); assert.equal(f.counters().spawnCount, 0, change);
    assert.equal(f.counters().installs + f.counters().repairs, 0, change);
  }
});

test("a reused process that exits during health or the final log cannot supply readiness", async () => {
  for (const moment of ["health", "log"] as const) {
    const f = fixture(); await f.start();
    const health = deferred<void>();
    if (moment === "health") f.health(() => health.promise);
    else f.log(message => {if (message.includes("start skipped")) f.children[0].emit("exit", 1, null);});
    const start = f.start(), refused = assert.rejects(start); await tick();
    if (moment === "health") {f.children[0].emit("exit", 1, null); health.resolve();}
    await refused; assert.equal(f.supervisor.isRunning(), false); assert.equal(f.counters().spawnCount, 1);
  }
});

test("unknown installation/control returns do not run hooks or become reusable startup proof", async () => {
  for (const location of ["status", "permission"] as const) for (const kind of ["thenable", "then", "constructor", "proxy"] as const) {
    const f = fixture(); let hooks = 0;
    const promise = Promise.resolve(location === "status" ? f.status : undefined);
    let result: unknown = promise;
    if (kind === "thenable") result = {then() {hooks++;}};
    if (kind === "then" || kind === "constructor") Object.defineProperty(promise, kind, {get() {hooks++; return () => {};}});
    if (kind === "proxy") result = new Proxy(promise, {get() {hooks++; return undefined;}});
    if (location === "status") f.installer.getInstallStatus = (() => result) as typeof f.installer.getInstallStatus;
    else f.admission.assertAllowed = (() => result) as typeof f.admission.assertAllowed;
    await assert.rejects(f.start()); await assert.rejects(f.start());
    assert.equal(hooks, 0); assert.equal(f.counters().spawnCount, 0); assert.equal(f.counters().installs, 0);
  }
});

test("withdrawal and source replacement during the status wait and final startup callback prevent spawn", async () => {
  for (const change of ["withdraw", "method", "option", "callback"] as const) {
    const f = fixture(), wait = deferred<typeof f.status>(); let foreign = 0;
    f.installer.getInstallStatus = () => wait.promise;
    const start = f.start(); await tick();
    if (change === "withdraw") f.deny();
    if (change === "method") f.installer.getInstallStatus = async () => {foreign++; return f.status;};
    if (change === "option") f.options.installRoot = "/changed/root";
    if (change === "callback") f.current(() => {f.options.spawnImplementation = (() => {foreign++;}) as never;});
    wait.resolve(f.status); await assert.rejects(start);
    assert.equal(foreign, 0); assert.equal(f.counters().spawnCount, 0);
  }
});

test("permission withdrawal at the last pre-spawn log cannot start a child", async () => {
  const f = fixture();
  f.log(message => {if (message === "Starting ComfyUI runtime process.") f.deny();});
  await assert.rejects(f.start()); assert.equal(f.counters().spawnCount, 0);
});

test("installed startup cannot join an ordinary or differently authorized startup flight", async () => {
  const f = fixture(), health = deferred<void>(); f.health(() => health.promise);
  const first = f.start(); await tick();
  await assert.rejects(f.supervisor.startWithoutInstalling!({...f.admission}));
  health.resolve(); await first; await f.supervisor.stop();
  const ordinary = fixture(), install = deferred<never>();
  ordinary.installer.ensureInstalled = () => install.promise;
  const active = ordinary.supervisor.start(); await tick();
  await assert.rejects(ordinary.start()); install.promise.catch(() => {});
  ordinary.deny();
  // Resolve with the original expected status without allowing a native child.
  ordinary.options.spawnImplementation = (() => {throw new Error("unused");}) as never;
  await ordinary.supervisor.stop();
  install.resolve(undefined as never);
  await assert.rejects(active);
});

test("revoked, stopped and failed health startup retain original termination and never repair", async () => {
  for (const change of ["withdraw", "stop", "failure", "unconfirmed-stop"] as const) {
    const f = fixture(), health = deferred<void>(); f.health(() => health.promise);
    const start = f.start(); await tick();
    assert.equal(f.counters().spawnCount, 1);
    if (change === "withdraw") f.deny();
    if (change === "stop") await f.supervisor.stop();
    if (change === "unconfirmed-stop") f.termination(false);
    if (change === "failure" || change === "unconfirmed-stop") f.health(async () => {throw new Error("synthetic health failure");});
    if (change === "unconfirmed-stop") f.deny();
    if (change === "failure") f.children[0].stderr!.emit("data", "torchaudio DLL load failed");
    health.resolve();
    if (change === "failure") {
      // The held first response succeeded; a subsequent installed start must reject failed health without repair.
      await start;
      await assert.rejects(f.start());
      await f.supervisor.stop();
    } else await assert.rejects(start);
    assert.equal(f.counters().installs + f.counters().repairs, 0, change);
    if (change === "unconfirmed-stop") {
      assert.equal(f.supervisor.isRunning(), true); await assert.rejects(f.start());
      f.termination(true); await f.supervisor.stop();
    }
    assert.equal(f.supervisor.isRunning(), false, change);
  }
});

function adapterFixture(strict = true) {
  let normal = 0, installed = 0, submissions = 0, terminal = false, cleanup = 0;
  let onCleanup: () => Promise<void> = async () => {};
  const supervisor = {async start() {normal++;}, ...(strict ? {async startWithoutInstalling(admission: {assertCurrent(): void; assertAllowed(): Promise<void>}) {
    installed++; await admission.assertAllowed(); admission.assertCurrent();
  }} : {})};
  const client = {async submitPrompt() {submissions++; return {prompt_id: "installed.prompt", number: 1};},
    async getQueue() {return {queue_running: terminal ? [] : [[0, "installed.prompt"]], queue_pending: []};},
    async getHistory() {return terminal ? {"installed.prompt": {outputs: {image: {images: [{filename: "synthetic.png"}]}}}} : {};},
    async cancelPrompt() {return {cancelled: false};}};
  const reference = {imageName: "prepared.png", async cleanup() {await onCleanup(); cleanup++;}};
  const adapter = createComfyUiImageGenerationRuntimeAdapter({client, supervisor, mapperOptions: {defaultCheckpoint: "synthetic.safetensors"},
    maximumActiveTasks: 1, async prepareLatentReferenceImage() {return reference;}});
  const request = {workspaceId: createWorkspaceId("workspace.installed-image"), requestId: "installed.image", taskType: TaskType.IMAGE_GENERATION,
    payload: {prompt: "synthetic image", width: 64, height: 64, steps: 1, latentSource: {kind: "artifact", artifactId: "reference"}}};
  const admission = {assertCurrent() {}, async assertAllowed() {}};
  return {adapter, supervisor, request, admission, reference, client, terminal() {terminal = true;}, cleanup(fn: () => Promise<void>) {onCleanup = fn;},
    counters: () => ({normal, installed, submissions, cleanup})};
}

test("private installed preparation is inert and keeps the original task, read and held cleanup custody", async () => {
  const f = adapterFixture(), held = deferred<void>();
  const task = await f.adapter.installedImageTaskPreparation!.prepareImageTask(f.request, f.admission); assert.ok(task);
  assert.deepEqual(f.counters(), {normal: 0, installed: 0, submissions: 0, cleanup: 0});
  assert.equal((await task.start()).status, "queued");
  assert.equal(f.counters().normal, 0); assert.equal(f.counters().installed, 1); assert.equal(f.counters().submissions, 1);
  f.cleanup(() => held.promise); f.terminal();
  const read = task.read(); await tick();
  assert.equal(task.isSettled(), false); assert.equal(f.counters().cleanup, 0);
  held.resolve(); assert.equal((await read).status, "succeeded");
  assert.equal(task.isSettled(), true); assert.equal(f.counters().cleanup, 1);
});

test("the actual installed supervisor and original adapter compose without ordinary startup or hidden setup", async () => {
  const native = fixture(), image = adapterFixture(); let ordinaryStarts = 0;
  native.supervisor.start = async () => {ordinaryStarts++; throw new Error("Unexpected ordinary start");};
  const adapter = createComfyUiImageGenerationRuntimeAdapter({supervisor: native.supervisor, client: image.client,
    mapperOptions: {defaultCheckpoint: "synthetic.safetensors"}});
  const task = await adapter.installedImageTaskPreparation!.prepareImageTask({...image.request, payload: {prompt: "synthetic"}}, image.admission);
  assert.ok(task); assert.equal((await task.start()).status, "queued");
  assert.equal(native.counters().spawnCount, 1); assert.equal(native.counters().installs + native.counters().repairs + ordinaryStarts, 0);
  image.terminal(); assert.equal((await task.read()).status, "succeeded"); assert.equal(task.isSettled(), true);
  await native.supervisor.stop(); assert.equal(native.counters().kills, 1);
});

test("missing or substituted installed preparation never falls back to ordinary startup", async () => {
  const missing = adapterFixture(false); assert.equal(missing.adapter.installedImageTaskPreparation, undefined);
  const f = adapterFixture(); let foreign = 0;
  f.supervisor.startWithoutInstalling = async () => {foreign++;};
  assert.equal(await f.adapter.installedImageTaskPreparation!.prepareImageTask(f.request, f.admission), undefined);
  assert.equal(foreign, 0); assert.equal(f.counters().normal, 0);
  const ordinary = await missing.adapter.prepareImageTask!(missing.request, missing.admission); assert.ok(ordinary);
  await ordinary.start(); assert.equal(missing.counters().normal, 1);
});

test("unknown installed-start returns never invoke hooks or grant original completion", async () => {
  for (const kind of ["thenable", "then", "constructor", "proxy"] as const) {
    const f = adapterFixture(); let hooks = 0;
    // Install the controlled original implementation before constructing the adapter.
    const promise = Promise.resolve(); let returned: unknown = promise;
    if (kind === "thenable") returned = {then() {hooks++;}};
    if (kind === "then" || kind === "constructor") Object.defineProperty(promise, kind, {get() {hooks++; return () => {};}});
    if (kind === "proxy") returned = new Proxy(promise, {get() {hooks++; return undefined;}});
    f.supervisor.startWithoutInstalling = (() => returned) as NonNullable<typeof f.supervisor.startWithoutInstalling>;
    const adapter = createComfyUiImageGenerationRuntimeAdapter({supervisor: f.supervisor, client: f.client, mapperOptions: {defaultCheckpoint: "synthetic.safetensors"}});
    const task = await adapter.installedImageTaskPreparation!.prepareImageTask({...f.request, payload: {prompt: "synthetic"}}, f.admission); assert.ok(task);
    await assert.rejects(task.start()); assert.equal(hooks, 0); assert.equal(f.counters().submissions, 0);
    assert.equal(task.isSettled(), false); assert.equal(await task.refreshSettlement(), false);
  }
});

test("fresh ready publication rechecks withdrawal, original child exit and Stop before success", async () => {
  for (const change of ["withdraw", "exit", "stop"] as const) {
    const f = fixture(); let stopped: Promise<void> | undefined;
    f.log(message => {
      if (message !== "ComfyUI runtime is ready.") return;
      if (change === "withdraw") f.deny();
      if (change === "exit") f.children[0].emit("exit", 1, null);
      if (change === "stop") stopped = f.supervisor.stop();
    });
    await assert.rejects(f.start()); await stopped;
    assert.equal(f.counters().spawnCount, 1); assert.equal(f.supervisor.isRunning(), false);
    assert.notEqual(f.supervisor.getStatus(), "ready");
    if (change !== "exit") assert.equal(f.counters().kills, 1);
  }
});

test("synchronous installed startup reentry joins the published original flight and Stop owns the only child", async () => {
  const f = fixture(); let reentered = false, second: Promise<void> | undefined;
  f.current(() => {if (!reentered) {reentered = true; second = f.start();}});
  await f.start(); assert.ok(second); await second;
  assert.equal(f.counters().spawnCount, 1); assert.equal(f.supervisor.getStatus(), "ready");
  await f.supervisor.stop(); assert.equal(f.counters().kills, 1); assert.equal(f.supervisor.isRunning(), false);
});

test("Stop inside the final supplied pre-spawn current callback prevents every native spawn", async () => {
  const f = fixture(); let stopped: Promise<void> | undefined;
  f.log(message => {
    if (message === "Starting ComfyUI runtime process.") f.current(() => {stopped ??= f.supervisor.stop();});
  });
  await assert.rejects(f.start()); await stopped;
  assert.ok(stopped); assert.equal(f.counters().spawnCount, 0); assert.equal(f.counters().healthReads, 0);
  assert.equal(f.supervisor.isRunning(), false); assert.notEqual(f.supervisor.getStatus(), "ready");
});
