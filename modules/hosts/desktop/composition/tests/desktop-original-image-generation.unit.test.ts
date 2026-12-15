import assert from "node:assert/strict";
import {test} from "node:test";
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
