import assert from "node:assert/strict";
import {test} from "node:test";
import {randomUUID} from "node:crypto";
import {mkdtemp, rm} from "node:fs/promises";
import {basename, dirname, join, resolve} from "node:path";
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

for (const configured of [false, true]) test(`Desktop image feature: ${configured ? "shared original admission" : "default compatibility"}`, async () => {
  const parent = resolve(".local-codex/t"), directory = await mkdtemp(join(parent, "original-image-desktop-"));
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  const actor = {organizationId: createOrganizationId("org.desktop-image"), principalId: "synthetic.operator", workspaceId: createWorkspaceId("workspace.desktop-image")};
  let terminal = false, prepares = 0, submitted = 0;
  const supervisor = {async start() {prepares++;}};
  const native = createComfyUiImageGenerationRuntimeAdapter({supervisor, mapperOptions: {},
    client: {async submitPrompt() {submitted++;return {prompt_id: "desktop.prompt", number: 1};},
      async getQueue() {return {queue_pending: [], queue_running: terminal ? [] : [[0, "desktop.prompt"]]};},
      async getHistory() {return terminal ? {"desktop.prompt": {outputs: {image: {images: [{filename: "synthetic.png"}]}}}} : {};},
      async cancelPrompt() {return {cancelled: false};}}});
  const reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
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
    runtime: {runtimeTaskRegistry: native, taskReconciler: reconciler}, comfyUi: {installRoot: directory, supervisorPort: supervisor},
    ...(configured ? {ordinaryImageGenerationAdmission: {admission, hostIncarnationId: host, registeredClientId: "ordinary.desktop-image", getAuthoritativeContext: () => actor, isHostCurrent: () => true}} : {})});
  try {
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
  } finally {
    await native.settleAfterRuntimeStop(); await reconciler.reconcileNow(); reconciler.stopObservation();
    const target = resolve(directory); assert.equal(dirname(target), parent); assert.ok(basename(target).startsWith("original-image-desktop-"));
    await rm(target, {recursive: true, force: true});
  }
});
