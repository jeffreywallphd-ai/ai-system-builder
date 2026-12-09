import assert from "node:assert/strict";
import {test} from "node:test";
import {GenerateImageUseCase} from "../generate-image.use-case";
import {ImageGenerationTaskAuthorityService} from "../../../services/image/image-generation-task-authority.service";
import {OwnedTaskReconcilerService} from "../../../services/runtime/owned-task-reconciler.service";
import {createComfyUiImageGenerationRuntimeAdapter} from "../../../../adapters/runtime/comfyui/createComfyUiImageGenerationRuntimeAdapter";
import {createRuntimeCapabilityStatus} from "../../../../contracts/runtime";
import type {ApplicationRequestContext} from "../../../ports";

const context: ApplicationRequestContext = {workspaceId: "workspace.original-image", organizationId: "org.image" as never, principalId: "synthetic.user"};
const request = {prompt: "synthetic image", model: "registered.model", width: 64, height: 64, steps: 1,
  latentSource: {kind: "artifact" as const, artifactId: "synthetic.reference"}};
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
function deferred<T>() {let resolve!: (value: T) => void;const promise = new Promise<T>(done => {resolve = done;});return {promise, resolve};}
function fixture() {
  let write = true, read = true, terminal = false, models = 0, submissions = 0, cleaned = 0;
  let modelWait: Promise<void> | undefined, cleanupWait: Promise<void> | undefined;
  const authority = new ImageGenerationTaskAuthorityService({
    organizationContextProvider: {getCurrentOrganizationContext: () => ({organizationId: context.organizationId, principalId: context.principalId})} as never,
    workspaceRepository: {readWorkspace: async (workspaceId: string) => ({workspaceId, status: "active"})} as never,
    workspaceAuthorization: {async authorizeWorkspaceOperation(input) {
      if (input.operation === "image-generation.read" ? !read : !write) throw new Error("Synthetic permission withdrawal");
    }},
  });
  const runtime = createComfyUiImageGenerationRuntimeAdapter({
    supervisor: {async start() {}}, mapperOptions: {defaultCheckpoint: "synthetic.safetensors"},
    async prepareLatentReferenceImage() {return {imageName: "synthetic.png", async cleanup() {await cleanupWait; cleaned++;}};},
    client: {async submitPrompt() {submissions++;return {prompt_id: "original.prompt", number: 1};},
      async getQueue() {return {queue_pending: [], queue_running: terminal ? [] : [[0, "original.prompt"]]};},
      async getHistory() {return terminal ? {"original.prompt": {outputs: {image: {images: [{filename: "synthetic.png"}]}}}} : {};},
      async cancelPrompt() {return {cancelled: false};}},
  });
  const reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  const dependencies = {runtimeTaskRegistry: runtime, taskAuthority: authority, taskReconciler: reconciler, createRequestId: () => "original.image",
    modelCheckpointResolver: {async resolveCheckpoint() {models++;await modelWait;return {checkpoint: "synthetic.safetensors"};}},
    runtimeCapabilityGuard: {async requireCapabilityReady() {return createRuntimeCapabilityStatus({capabilityId: "image-generation", status: "ready"});}},
  };
  const useCase = new GenerateImageUseCase(dependencies);
  return {runtime, dependencies, useCase, reconciler, terminal() {terminal = true;}, denyWrite() {write = false;}, denyRead() {read = false;},
    modelWait(value: Promise<void>) {modelWait = value;}, cleanupWait(value: Promise<void>) {cleanupWait = value;},
    counters: () => ({models, submissions, cleaned})};
}

test("original application preparation is inert and original model/start/native/cleanup frames all close", async () => {
  const f = fixture(), model = deferred<void>(), cleanup = deferred<void>(); f.modelWait(model.promise); f.cleanupWait(cleanup.promise);
  const invocation = f.useCase.prepareOriginalImageGenerationInvocation(request, context); assert.ok(invocation);
  assert.deepEqual(f.counters(), {models: 0, submissions: 0, cleaned: 0}); assert.equal(await invocation.isSettled(), false);
  const start = invocation.invoke(); await tick(); assert.equal(f.counters().models, 1); assert.equal(await invocation.isSettled(), false);
  model.resolve(); assert.equal((await start).status, "queued"); assert.equal(await invocation.isSettled(), false);
  await assert.rejects(invocation.invoke()); f.terminal();
  const observed = invocation.isSettled(); await tick(); assert.equal(f.counters().cleaned, 0);
  cleanup.resolve(); assert.equal(await observed, true); assert.equal(await invocation.isSettled(), true);
  await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
  assert.deepEqual(f.counters(), {models: 1, submissions: 1, cleaned: 1});
});

test("read permission remains distinct from start/Stop authority and native observation", async () => {
  const f = fixture(), invocation = f.useCase.prepareOriginalImageGenerationInvocation(request, context)!;
  const ack = await invocation.invoke(); f.denyWrite();
  assert.equal((await f.useCase.readImageGeneration(ack.requestId, context)).status, "running");
  await assert.rejects(f.useCase.cancelImageGeneration(ack.requestId, context));
  assert.equal(await invocation.isSettled(), false); f.terminal(); assert.equal(await invocation.isSettled(), true);
  f.denyRead(); await assert.rejects(f.useCase.readImageGeneration(ack.requestId, context));
  await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
});

test("a queued public acknowledgement and unconfirmed Stop do not retire original image work", async () => {
  const f = fixture(), invocation = f.useCase.prepareOriginalImageGenerationInvocation(request, context)!;
  const ack = await invocation.invoke(); assert.equal((await f.useCase.cancelImageGeneration(ack.requestId, context)).cancelled, false);
  assert.equal(await invocation.isSettled(), false); await f.runtime.settleAfterRuntimeStop();
  assert.equal(await invocation.isSettled(), true); await f.reconciler.reconcileNow();
});

test("a changed original dependency or withdrawn actor before entry runs no model preparation", async () => {
  for (const mode of ["source", "actor"] as const) {
    const f = fixture(); let current = true;
    const invocation = f.useCase.prepareOriginalImageGenerationInvocation(request, context, {
      assertCurrent() {if (!current) throw new Error("Synthetic actor withdrawal");}, async assertAllowed() {},
    })!;
    if (mode === "source") f.dependencies.modelCheckpointResolver = {async resolveCheckpoint() {throw new Error("must not run");}};
    else current = false;
    await assert.rejects(invocation.invoke()); assert.equal(await invocation.isSettled(), true);
    assert.deepEqual(f.counters(), {models: 0, submissions: 0, cleaned: 0});
  }
});

test("lost original runtime preparation stays unknown and never enters legacy Start", async () => {
  const f = fixture(); f.runtime.prepareImageTask = async () => {throw new Error("Synthetic lost preparation");};
  const invocation = f.useCase.prepareOriginalImageGenerationInvocation(request, context)!;
  await assert.rejects(invocation.invoke()); assert.equal(await invocation.isSettled(), false);
  assert.equal(f.counters().submissions, 0); assert.equal(f.reconciler.status.pending, 0);
});

test("an early permission denial closes unused model admission before any runtime preparation", async () => {
  const f = fixture(), invocation = f.useCase.prepareOriginalImageGenerationInvocation(request, context)!;
  f.denyWrite(); await assert.rejects(invocation.invoke()); assert.equal(await invocation.isSettled(), true);
  assert.deepEqual(f.counters(), {models: 0, submissions: 0, cleaned: 0});
});

test("missing original runtime preparation is unavailable while default image behavior stays supported", async () => {
  const f = fixture(); f.runtime.prepareImageTask = undefined;
  assert.equal(f.useCase.prepareOriginalImageGenerationInvocation(request, context), undefined);
  const ack = await f.useCase.startImageGeneration(request, context); assert.equal(ack.status, "queued");
  f.terminal(); await f.reconciler.reconcileNow(); assert.equal(f.counters().cleaned, 1);
});
