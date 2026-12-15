import assert from "node:assert/strict";
import {test, type TestContext} from "node:test";
import {createHash, randomUUID} from "node:crypto";
import {mkdtemp, rm, mkdir, writeFile, realpath, lstat} from "node:fs/promises";
import {dirname, join, resolve} from "node:path";
import {composeDesktopImageGenerationFeature} from "../composeDesktopImageGenerationFeature";
import {createComfyUiImageGenerationRuntimeAdapter} from "../../../../adapters/runtime/comfyui/createComfyUiImageGenerationRuntimeAdapter";
import {ImageGenerationTaskAuthorityService} from "../../../../application/services/image/image-generation-task-authority.service";
import {OwnedTaskReconcilerService} from "../../../../application/services/runtime/owned-task-reconciler.service";
import {DurableAutomationAdmissionService} from "../../../../application/services/headless-automation/durable-automation-admission.service";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../../adapters/persistence/headless-automation";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import type {HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";
import {GenerateImageUseCase} from "../../../../application/use-cases/image-generation/generate-image.use-case";
import type {ApprovedImageGenerationAdmission} from "../../../../application/ports/image/approved-image-generation.port";
import type {RuntimeImageTaskAdmission} from "../../../../application/ports/runtime";
import {generatedPng} from "../../../shared/composition/tests/headless-image-output-import.fixture";
import {composeDesktopComfyUiImageRuntimeFeature, type ComposeDesktopComfyUiImageRuntimeFeatureOptions, type DesktopComfyUiImageRuntimeFactories} from "../composeDesktopComfyUiImageRuntimeFeature";
import type {RuntimeInstallerPort} from "../../../../application/ports/runtime-installer";
import type {ComfyUiRuntimeSupervisor, ComfyUiRuntimeStatus} from "../../../../adapters/runtime/comfyui";
import {DEFAULT_COMFYUI_REPOSITORY_URL} from "../../../../adapters/runtime/installer/comfyui/createComfyUiRuntimeInstaller";

/** Constructor, installer-status and native supervisor effects are controlled.
 * No file, GPU process, engine, installer, HTTP request or model is started. */
function desktopImageProducerFixture(t: TestContext, guarded = true, synchronousLogging = false) {
  const keys = ["COMFYUI_INSTALL_ROOT", "COMFYUI_AUTO_INSTALL", "COMFYUI_RUNTIME_DEVICE_MODE", "COMFYUI_ACCELERATOR"];
  const before = keys.map(key => process.env[key]);
  process.env.COMFYUI_INSTALL_ROOT = resolve(".local-codex/t", "controlled-image-" + randomUUID()); process.env.COMFYUI_AUTO_INSTALL = "1";
  delete process.env.COMFYUI_RUNTIME_DEVICE_MODE; delete process.env.COMFYUI_ACCELERATOR;
  const releases: (() => void)[] = [];
  const gate = () => {let release!: () => void; const promise = new Promise<void>(resolve => {release = resolve;}); releases.push(release); return {promise, release};};
  const state = {accepting: true, allowed: true, gpu: "cpu", reads: 0, factories: 0, ordinary: 0, installed: 0, stops: 0, installs: 0,
    settingsWait: undefined as Promise<void> | undefined, installerWait: undefined as Promise<void> | undefined,
    nativeWait: undefined as Promise<void> | undefined, stopWait: undefined as Promise<void> | undefined,
    status: "stopped" as ComfyUiRuntimeStatus, missingInstalled: false, nonvoidStop: false,
    onLog: () => {}, nativeResult: undefined as (() => Promise<void>) | undefined};
  const supervisors: ComfyUiRuntimeSupervisor[] = [];
  const installer: RuntimeInstallerPort = {async ensureInstalled() {state.installs++; throw Error("Installation is forbidden");},
    async repairInstall() {state.installs++; throw Error("Repair is forbidden");},
    async getInstallStatus(request) {return {targetId: request.targetId, installRoot: request.installRoot, status: "installed",
      source: {type: "git", repositoryUrl: DEFAULT_COMFYUI_REPOSITORY_URL}};}};
  const factories: DesktopComfyUiImageRuntimeFactories = {
    detectGpu: () => false,
    async createInstaller() {await state.installerWait; return installer;},
    createSupervisor() {
      state.factories++;
      const original: ComfyUiRuntimeSupervisor = {
        async start() {state.ordinary++; state.status = "ready";},
        ...(state.missingInstalled ? {} : {startWithoutInstalling: state.nativeResult ?? (async (admission: RuntimeImageTaskAdmission) => {
          await admission.assertAllowed(); admission.assertCurrent(); await state.nativeWait; admission.assertCurrent();
          state.installed++; state.status = "ready";
        })}),
        async stop() {state.stops++; await state.stopWait; state.status = "stopped"; if (state.nonvoidStop) return 1 as never;},
        getStatus: () => state.status, isRunning: () => state.status === "ready", async getHealth() {return {status: state.status, url: "http://controlled.invalid", port: 8188, lastCheckAt: 0};},
        getRecentRuntimeOutput: () => [], getRuntimeDeviceMode: () => "cpu"};
      supervisors.push(original); return original;
    }};
  const options: ComposeDesktopComfyUiImageRuntimeFeatureOptions = {
    runtimeRootDirectory: resolve(".local-codex/t"),
    loggingPort: {log: synchronousLogging ? () => {state.onLog();} : async () => {state.onLog();}} as never,
    applicationSettings: {async readValues() {state.reads++; await state.settingsWait; return [{key: "image.gpuType", value: state.gpu}];}} as never,
    async readRuntimeSettingString() {return undefined;}, async getArtifacts() {throw Error("Artifacts are forbidden");},
    ...(guarded ? {assertAccepting() {if (!state.accepting) throw Error("Synthetic host closure");}} : {})};
  const feature = composeDesktopComfyUiImageRuntimeFeature(options, factories);
  const admission: RuntimeImageTaskAdmission = {assertCurrent() {if (!state.allowed) throw Error("Synthetic withdrawal");},
    async assertAllowed() {if (!state.allowed) throw Error("Synthetic withdrawal");}};
  t.after(async () => {
    for (const release of releases) release();
    // Only synthetic in-memory supervisor effects exist. Unknown outcomes stay
    // unknown in production; no native/file cleanup is claimed by this fixture.
    try {await feature.supervisorPort.stop();} catch {}
    keys.forEach((key, index) => {if (before[index] === undefined) delete process.env[key]; else process.env[key] = before[index];});
  });
  return {state, gate, options, factories, feature, admission, supervisors};
}

test("Desktop producer exposes installed-only startup before adapter capture and reuses one original supervisor", async t => {
  const f = desktopImageProducerFixture(t);
  assert.ok(f.feature.imageRuntimeTaskRegistry.installedImageTaskPreparation);
  await f.feature.supervisorPort.startWithoutInstalling(f.admission);
  await f.feature.supervisorPort.startWithoutInstalling(f.admission);
  assert.deepEqual([f.state.factories, f.state.installed, f.state.ordinary, f.state.installs], [1, 2, 0, 0]);
  assert.equal(f.feature.supervisorPort.getLifecycleState(), "ready");
});

test("Desktop producer without a complete Root guard preserves ordinary startup and omits approved preparation", async t => {
  const f = desktopImageProducerFixture(t, false);
  assert.equal(f.feature.supervisorPort.startWithoutInstalling, undefined);
  assert.equal(f.feature.imageRuntimeTaskRegistry.installedImageTaskPreparation, undefined);
  await f.feature.supervisorPort.start(); assert.equal(f.state.ordinary, 1); assert.equal(f.state.installed, 0);
});

for (const installed of [false, true]) test(`Desktop ${installed ? "installed-only" : "ordinary"} startup accepts a valid synchronous logger`, async t => {
  const f = desktopImageProducerFixture(t, true, true);
  if (installed) await f.feature.supervisorPort.startWithoutInstalling(f.admission);
  else await f.feature.supervisorPort.start();
  assert.equal(f.state.ordinary, installed ? 0 : 1); assert.equal(f.state.installed, installed ? 1 : 0);
  assert.equal(f.state.installs, 0); assert.equal(f.feature.supervisorPort.getLifecycleState(), "ready");
  await f.feature.supervisorPort.stop(); assert.equal(f.feature.supervisorPort.getLifecycleState(), "stopped");
});

for (const stage of ["settings", "installer", "native"] as const) test(`Desktop installed producer rechecks withdrawal after ${stage} wait`, async t => {
  const f = desktopImageProducerFixture(t), gate = f.gate();
  if (stage === "settings") f.state.settingsWait = gate.promise;
  if (stage === "installer") f.state.installerWait = gate.promise;
  if (stage === "native") f.state.nativeWait = gate.promise;
  const run = f.feature.supervisorPort.startWithoutInstalling(f.admission);
  await new Promise<void>(resolve => setImmediate(resolve)); f.state.allowed = false; gate.release();
  await assert.rejects(run); assert.equal(f.state.installed + f.state.ordinary + f.state.installs, 0);
  if (stage !== "native") assert.equal(f.state.factories, 0);
});

test("Desktop normal starts join one frame while an overlapping installed start cannot gain a second owner", async t => {
  const f = desktopImageProducerFixture(t), gate = f.gate(); f.state.settingsWait = gate.promise;
  const first = f.feature.supervisorPort.start(), second = f.feature.supervisorPort.start(); assert.equal(first, second);
  await assert.rejects(f.feature.supervisorPort.startWithoutInstalling(f.admission));
  gate.release(); await first; assert.deepEqual([f.state.reads, f.state.factories, f.state.ordinary, f.state.installed], [1, 1, 1, 0]);
});

test("Desktop Stop waits for a pending original setup frame and prevents later native handoff", async t => {
  const f = desktopImageProducerFixture(t), gate = f.gate(); f.state.settingsWait = gate.promise;
  const run = f.feature.supervisorPort.startWithoutInstalling(f.admission);
  await new Promise<void>(resolve => setImmediate(resolve)); let closed = false;
  f.state.accepting = false; const stop = f.feature.supervisorPort.stop().then(() => {closed = true;});
  await new Promise<void>(resolve => setImmediate(resolve)); assert.equal(closed, false);
  gate.release(); await assert.rejects(run); await stop;
  assert.equal(f.state.factories + f.state.installed + f.state.ordinary, 0);
  await assert.rejects(f.feature.supervisorPort.startWithoutInstalling(f.admission));
});

test("Desktop mode change replaces only an original supervisor whose Stop returned a known void completion", async t => {
  const f = desktopImageProducerFixture(t);
  await f.feature.supervisorPort.startWithoutInstalling(f.admission); f.state.gpu = "nvidia";
  await f.feature.supervisorPort.startWithoutInstalling(f.admission);
  assert.deepEqual([f.state.factories, f.state.installed, f.state.stops, f.state.ordinary, f.state.installs], [2, 2, 1, 0, 0]);
});

test("Desktop uncertain Stop retains the original supervisor and refuses another startup", async t => {
  const f = desktopImageProducerFixture(t);
  await f.feature.supervisorPort.startWithoutInstalling(f.admission); f.state.gpu = "nvidia"; f.state.nonvoidStop = true;
  await assert.rejects(f.feature.supervisorPort.startWithoutInstalling(f.admission));
  assert.equal(f.state.factories, 1); assert.equal(f.feature.supervisorPort.getLifecycleState(), "unhealthy");
  await assert.rejects(f.feature.supervisorPort.start()); assert.equal(f.state.factories, 1);
  f.state.nonvoidStop = false;
  await assert.rejects(f.feature.supervisorPort.stop()); assert.equal(f.feature.supervisorPort.getLifecycleState(), "unhealthy");
});

test("Desktop a refused original Promise retains startup uncertainty even after a later Stop acknowledgement", async t => {
  const f = desktopImageProducerFixture(t), gate = f.gate(); let hooks = 0, entered = 0;
  const pending = gate.promise;
  Object.defineProperty(pending, "then", {get() {hooks++; return Promise.prototype.then;}});
  f.state.nativeResult = () => {entered++; return pending;};
  await assert.rejects(f.feature.supervisorPort.startWithoutInstalling(f.admission));
  assert.equal(entered, 1); assert.equal(hooks, 0); assert.equal(f.feature.supervisorPort.getLifecycleState(), "unhealthy");
  await assert.rejects(f.feature.supervisorPort.stop());
  gate.release(); await new Promise<void>(resolve => setImmediate(resolve));
  await assert.rejects(f.feature.supervisorPort.start()); assert.equal(f.state.factories, 1); assert.equal(hooks, 0);
});

test("Desktop missing installed-only support never falls back to ordinary startup", async t => {
  const f = desktopImageProducerFixture(t); f.state.missingInstalled = true;
  await assert.rejects(f.feature.supervisorPort.startWithoutInstalling(f.admission));
  assert.equal(f.state.installed + f.state.ordinary + f.state.installs, 0);
  await f.feature.supervisorPort.start(); assert.equal(f.state.ordinary, 1);
});

test("Desktop source and admission changes cannot enter a replacement callback", async t => {
  const f = desktopImageProducerFixture(t); let hooks = 0;
  const proxy = new Proxy(f.admission, {ownKeys() {hooks++; return [];}});
  await assert.rejects(f.feature.supervisorPort.startWithoutInstalling(proxy)); assert.equal(hooks, 0); assert.equal(f.state.reads, 0);
  f.state.onLog = () => {f.supervisors[0].startWithoutInstalling = async () => {hooks++;};};
  await assert.rejects(f.feature.supervisorPort.startWithoutInstalling(f.admission)); assert.equal(hooks, 0); assert.equal(f.state.installed, 0);
  await assert.rejects(f.feature.supervisorPort.startWithoutInstalling(f.admission)); assert.equal(hooks, 0);
});

test("Desktop an active currentness callback cannot clear its pending original IO through Stop", async t => {
  const f = desktopImageProducerFixture(t), gate = f.gate();
  f.admission.assertCurrent = (() => gate.promise) as never;
  await assert.rejects(f.feature.supervisorPort.startWithoutInstalling(f.admission));
  assert.equal(f.state.factories + f.state.installed + f.state.ordinary, 0);
  await assert.rejects(f.feature.supervisorPort.stop());
  gate.release(); await new Promise<void>(resolve => setImmediate(resolve));
  await assert.rejects(f.feature.supervisorPort.start()); assert.equal(f.feature.supervisorPort.getLifecycleState(), "unhealthy");
});

for (const install of ["local", "relative", "unc"] as const) for (const configured of [false, true]) test(
  `Desktop image feature: ${configured ? "shared original admission" : "default compatibility"}${install === "local" ? "" : ` (${install} install root)`}`, async t => {
  const parent = await realpath(resolve(".local-codex/t"));
  const directory = await realpath(await mkdtemp(join(parent, "original-image-desktop-")));
  const identity = await lstat(directory, {bigint: true});
  let terminal = false, prepares = 0, submitted = 0;
  let retainedNative: ReturnType<typeof createComfyUiImageGenerationRuntimeAdapter> | undefined;
  let retainedReconciler: OwnedTaskReconcilerService | undefined;
  t.after(async () => {
    terminal = true;
    await retainedNative?.settleAfterRuntimeStop();
    await retainedReconciler?.reconcileNow();
    retainedReconciler?.stopObservation();
    const current = await lstat(directory, {bigint: true});
    assert.equal(dirname(directory), parent); assert.equal(await realpath(directory), directory);
    assert.ok(current.isDirectory() && !current.isSymbolicLink()); assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
    await rm(directory, {recursive: true});
  });
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  const actor = {organizationId: createOrganizationId("org.desktop-image"), principalId: "synthetic.operator", workspaceId: createWorkspaceId("workspace.desktop-image")};
  const supervisor = {async start() {prepares++;}, ...(install === "local" ? {} : {
    async startWithoutInstalling() {throw Error("Unsupported private image preparation must not start");},
  })};
  const native = retainedNative = createComfyUiImageGenerationRuntimeAdapter({supervisor, mapperOptions: {},
    client: {async submitPrompt() {submitted++;return {prompt_id: "desktop.prompt", number: 1};},
      async getQueue() {return {queue_pending: [], queue_running: terminal ? [] : [[0, "desktop.prompt"]]};},
      async getHistory() {return terminal ? {"desktop.prompt": {outputs: {image: {images: [{filename: "synthetic.png"}]}}}} : {};},
      async cancelPrompt() {return {cancelled: false};}}});
  const reconciler = retainedReconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  const taskAuthority = new ImageGenerationTaskAuthorityService({
    organizationContextProvider: {getCurrentOrganizationContext: () => actor} as never,
    workspaceRepository: {readWorkspace: async (workspaceId: string) => ({workspaceId, status: "active"})} as never,
    workspaceAuthorization: {async authorizeWorkspaceOperation() {}},
  });
  const admission = new DurableAutomationAdmissionService({hostIncarnationId: host, isAdmissionReady: () => true,
    state: createStructuredAutomationAdmissionStateAdapter({documents: createInMemoryStructuredDocumentStore(), hostIncarnationId: host, isHostCurrent: () => true})});
  const owner: HeadlessAutomationOwner = {...actor, hostIncarnationId: host, registeredClientId: "external.agent", automationId: randomUUID(), isCurrent: () => true};
  const feature = composeDesktopImageGenerationFeature({storageRootDirectory: directory, taskAuthority,
    loggingPort: {async log() {}} as never, now: () => "2026-12-09T00:00:00.000Z", recordRuntimeLog() {},
    artifacts: {artifactCatalog: {}, artifactBindings: {}}, assets: {modelRegistry: {async listModels() {throw new Error("No checkpoint lookup expected");}}, imageAssetRegistry: {}},
    runtime: {runtimeTaskRegistry: native, taskReconciler: reconciler}, comfyUi: {
      installRoot: install === "relative" ? join("relative-runtime", "comfyui") : install === "unc" ? "\\\\synthetic.invalid\\share\\comfyui" : directory,
      supervisorPort: supervisor, ...(install === "local" ? {} : {imageRuntimeTaskRegistry: native}),
    },
    ...(configured ? {ordinaryImageGenerationAdmission: {admission, hostIncarnationId: host, registeredClientId: "ordinary.desktop-image", getAuthoritativeContext: () => actor, isHostCurrent: () => true}} : {})});
  if (install !== "local") {
    assert.equal(feature.originalImageGeneration.prepareApprovedImageGenerationInvocation(
      {prompt: "unsupported private reader", model: "synthetic.safetensors", width: 64, height: 64, steps: 1, numImages: 1}, actor,
      {isCurrent: () => true, authorize: async () => true, resolveCheckpoint: async () => {throw Error("No private checkpoint lookup expected");}}), undefined);
  }
    const request = {prompt: "synthetic image", model: "synthetic.safetensors", width: 64, height: 64, steps: 1};
    const ack = await feature.generateImageUseCase.startImageGeneration(request, actor);
    assert.equal(ack.status, "queued"); assert.equal(submitted, 1);
    if (configured) {
      assert.equal((await admission.acquire(owner)).kind, "busy"); const before = prepares;
      await assert.rejects(feature.generateImageUseCase.startImageGeneration(request, actor));
      assert.equal(prepares, before); assert.equal(submitted, 1);
      assert.equal(await feature.observeOriginalImageSettlement(), false);
    } else assert.equal(feature.observeOriginalImageSettlement, undefined);
    assert.equal((await feature.generateImageUseCase.readImageGeneration(ack.requestId, actor)).status, "running");
    assert.equal((await feature.generateImageUseCase.cancelImageGeneration(ack.requestId, actor)).cancelled, false);
    terminal = true;
    if (configured) assert.equal(await feature.observeOriginalImageSettlement(), true);
    await reconciler.reconcileNow(); assert.equal(reconciler.status.pending, 0);
});

// Component evidence only. Native HTTP and checkpoint admission are controlled;
// this exercises the actual Desktop factory, application and output-file reader.
for (const mode of ["installed", "missing", "revoked", "withdrawn-after-checkpoint"] as const) test(`Desktop approved image provider: ${mode}`, async t => {
  const parent = await realpath(resolve(".local-codex/t"));
  const directory = await realpath(await mkdtemp(join(parent, "approved-image-desktop-")));
  const identity = await lstat(directory, {bigint: true});
  let terminal = false, ordinaryStarts = 0, installedStarts = 0, submissions = 0, resolutions = 0;
  let allowed = mode !== "revoked";
  let retainedNative: ReturnType<typeof createComfyUiImageGenerationRuntimeAdapter> | undefined;
  let retainedReconciler: OwnedTaskReconcilerService | undefined;
  t.after(async () => {
    terminal = true;
    await retainedNative?.settleAfterRuntimeStop();
    await retainedReconciler?.reconcileNow();
    retainedReconciler?.stopObservation();
    const current = await lstat(directory, {bigint: true});
    assert.equal(dirname(directory), parent); assert.equal(await realpath(directory), directory);
    assert.ok(current.isDirectory() && !current.isSymbolicLink()); assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
    await rm(directory, {recursive: true});
  });
  const output = join(directory, "output"); await mkdir(output);
  const png = generatedPng(); await writeFile(join(output, "synthetic.png"), png);
  const actor = {organizationId: createOrganizationId("org.desktop-approved-image"), principalId: "synthetic.operator", workspaceId: createWorkspaceId("workspace.desktop-approved-image")};
  const supervisor = {async start() {ordinaryStarts++; throw Error("Ordinary activation must not run");},
    ...(mode !== "missing" ? {async startWithoutInstalling(admission: RuntimeImageTaskAdmission) {
      await admission.assertAllowed(); admission.assertCurrent(); installedStarts++;
    }} : {})};
  const native = retainedNative = createComfyUiImageGenerationRuntimeAdapter({supervisor, mapperOptions: {},
    client: {async submitPrompt() {submissions++; return {prompt_id: "desktop.approved-image", number: 1};},
      async getQueue() {return {queue_pending: [], queue_running: terminal ? [] : [[0, "desktop.approved-image"]]};},
      async getHistory() {return terminal ? {"desktop.approved-image": {outputs: {image: {images: [{filename: "synthetic.png"}]}}}} : {};},
      async cancelPrompt() {return {cancelled: false};}}});
  const reconciler = retainedReconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  const taskAuthority = new ImageGenerationTaskAuthorityService({
    organizationContextProvider: {getCurrentOrganizationContext: () => actor} as never,
    workspaceRepository: {readWorkspace: async (workspaceId: string) => ({workspaceId, status: "active"})} as never,
    workspaceAuthorization: {async authorizeWorkspaceOperation() {}}});
  const feature = composeDesktopImageGenerationFeature({storageRootDirectory: directory, taskAuthority,
    loggingPort: {async log() {}} as never, now: () => "2026-12-14T00:00:00.000Z", recordRuntimeLog() {},
    artifacts: {artifactCatalog: {}, artifactBindings: {}}, assets: {modelRegistry: {async listModels() {throw Error("No ordinary model lookup expected");}}, imageAssetRegistry: {}},
    runtime: {runtimeTaskRegistry: native, taskReconciler: reconciler, runtimeCapabilityGuard: {async requireCapabilityReady() {throw Error("Ordinary readiness must not activate");}}},
    comfyUi: {installRoot: directory, supervisorPort: supervisor, imageRuntimeTaskRegistry: native}});
  const generation: GenerateImageUseCase = feature.originalImageGeneration;
  assert.equal(Object.getPrototypeOf(generation), GenerateImageUseCase.prototype);
  assert.equal(generation, feature.generateImageUseCase, "The unconfigured normal entry is the same original application owner");
  const admission: ApprovedImageGenerationAdmission = {isCurrent: () => true, authorize: async () => allowed,
    async resolveCheckpoint(request, fence) {
      await fence.authorize(); fence.assertCurrent(); resolutions++;
      assert.equal(request.workspaceId, actor.workspaceId); assert.equal(request.selectedModel, "model.synthetic-image");
      if (mode === "withdrawn-after-checkpoint") allowed = false;
      return {checkpoint: "synthetic.safetensors"};
    }};
  const original = generation.prepareApprovedImageGenerationInvocation({prompt: "synthetic private image", model: "model.synthetic-image",
    width: 64, height: 64, steps: 1, numImages: 1, cfg: 1, seed: 1}, actor, admission);
  assert.deepEqual([ordinaryStarts, installedStarts, submissions, resolutions], [0, 0, 0, 0], "Preparation is inert");
  if (mode === "missing") {assert.equal(original, undefined); return;}
  assert.ok(original);
  if (mode === "revoked") {
    await assert.rejects(original.invoke());
    assert.deepEqual([ordinaryStarts, installedStarts, submissions, resolutions], [0, 0, 0, 0]);
    assert.equal(await original.isSettled(), true);
    return;
  }
  if (mode === "withdrawn-after-checkpoint") {
    await assert.rejects(original.invoke());
    assert.deepEqual([ordinaryStarts, installedStarts, submissions, resolutions], [0, 0, 0, 1]);
    // The resolver callback supplies no physical source-closure witness.
    // A refused start must retain unknown preparation ownership.
    assert.equal(await original.isSettled(), false);
    return;
  }
  const started = await original.invoke();
  assert.equal(started.status, "queued"); assert.deepEqual([ordinaryStarts, installedStarts, submissions, resolutions], [0, 1, 1, 1]);
  assert.equal(await taskAuthority.allowsAutomaticFinalization(started.requestId, actor.workspaceId), false);
  terminal = true;
  const read = generation.prepareApprovedImageOutputReview(original, {isCurrent: () => true, authorize: async () => true});
  assert.ok(read);
  const reviewed = await read.invoke();
  assert.equal(reviewed.images.length, 1); assert.equal(reviewed.images[0].image.byteLength, png.length);
  assert.equal(reviewed.images[0].image.sha256, createHash("sha256").update(png).digest("hex"));
  assert.equal(await read.isSettled(), true); assert.equal(await original.isSettled(), true);
});
