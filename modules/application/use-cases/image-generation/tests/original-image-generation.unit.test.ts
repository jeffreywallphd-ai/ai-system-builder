import assert from "node:assert/strict";
import {test} from "node:test";
import {GenerateImageUseCase} from "../generate-image.use-case";
import {ImageGenerationTaskAuthorityService} from "../../../services/image/image-generation-task-authority.service";
import {OwnedTaskReconcilerService} from "../../../services/runtime/owned-task-reconciler.service";
import {createComfyUiImageGenerationRuntimeAdapter} from "../../../../adapters/runtime/comfyui/createComfyUiImageGenerationRuntimeAdapter";
import {createRuntimeCapabilityStatus} from "../../../../contracts/runtime";
import type {ApplicationRequestContext} from "../../../ports";
import type {ApprovedImageGenerationAdmission} from "../../../ports/image/approved-image-generation.port";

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

function approvedSourceFixture() {
  const f = fixture();
  const state = {current: true, closed: false, resolutions: 0, runtimeEntries: 0, policies: 0,
    wait: undefined as Promise<void> | undefined, afterResolve: () => {}, prepare: async (): Promise<any> => undefined};
  const resolveCheckpoint: ApprovedImageGenerationAdmission["resolveCheckpoint"] = async () => {
    state.resolutions++;
    try {await state.wait; state.afterResolve(); return {checkpoint: "synthetic.safetensors"};}
    finally {state.closed = true;}
  };
  const source = {resolveCheckpoint, isResolutionSettled: () => state.closed};
  const admission: {-readonly [K in keyof ApprovedImageGenerationAdmission]: ApprovedImageGenerationAdmission[K]} = {
    isCurrent: () => state.current, async authorize() {state.policies++; return state.current;},
    resolveCheckpoint, originalCheckpointSource: source};
  const useCase = new GenerateImageUseCase({...f.dependencies, installedImageTaskPreparation: {
    async prepareImageTask() {state.runtimeEntries++; return state.prepare();}}});
  return {...f, state, source, admission, useCase,
    prepare: () => useCase.prepareApprovedImageGenerationInvocation(request, context, admission)};
}

test("exact original source closes refused no-start setup after foreground closure, without renewed permission or IO", async () => {
  const f = approvedSourceFixture(), wait = deferred<void>(); f.state.wait = wait.promise;
  f.state.afterResolve = () => {f.state.current = false;};
  const original = f.prepare(); assert.ok(original);
  const run = original.invoke(); await tick(); assert.equal(f.state.resolutions, 1);
  assert.equal(await original.isSettled(), false);
  wait.resolve(); await assert.rejects(run);
  const policies = f.state.policies;
  assert.equal(await original.isSettled(), true); assert.equal(await original.isSettled(), true);
  assert.equal(f.state.policies, policies); assert.equal(f.state.runtimeEntries, 0);
  assert.equal(f.state.resolutions, 1); assert.equal(f.counters().submissions, 0);
});

test("generic resolution completion still cannot prove no-start closure", async () => {
  const f = approvedSourceFixture(); delete f.admission.originalCheckpointSource;
  f.state.afterResolve = () => {f.state.current = false;};
  const original = f.prepare(); assert.ok(original); await assert.rejects(original.invoke());
  assert.equal(f.state.closed, true); assert.equal(await original.isSettled(), false);
});

test("entered runtime preparation stays unknown despite a closed source and absent, failed or opaque child", async () => {
  for (const prepare of [async () => undefined, async () => {throw Error("synthetic");}, async () => ({}),
    () => {throw Error("synthetic synchronous handoff");}]) {
    const f = approvedSourceFixture(); f.state.prepare = prepare;
    const original = f.prepare(); assert.ok(original); await assert.rejects(original.invoke());
    assert.equal(f.state.closed, true); assert.equal(f.state.runtimeEntries, 1);
    assert.equal(await original.isSettled(), false); assert.equal(f.counters().submissions, 0);
  }
});

test("source substitution, active/nonboolean witnesses and witness reentry never retire no-start ownership", async () => {
  for (const mode of ["pair", "resolver", "observer", "promise", "nonboolean", "reentry"] as const) {
    const f = approvedSourceFixture(); let original: ReturnType<typeof f.prepare>;
    f.state.afterResolve = () => {
      f.state.current = false;
      if (mode === "pair") f.admission.originalCheckpointSource = {...f.source};
      if (mode === "resolver") f.source.resolveCheckpoint = async () => ({checkpoint: "foreign.safetensors"});
      if (mode === "observer") f.source.isResolutionSettled = () => true;
    };
    if (mode === "promise") f.source.isResolutionSettled = (() => Promise.resolve(true)) as never;
    if (mode === "nonboolean") f.source.isResolutionSettled = (() => 1) as never;
    if (mode === "reentry") f.source.isResolutionSettled = () => {void original!.isSettled(); return true;};
    original = f.prepare(); assert.ok(original); await assert.rejects(original.invoke());
    assert.equal(await original.isSettled(), false, mode);
    f.source.isResolutionSettled = () => true;
    assert.equal(await original.isSettled(), false, mode + " stays unknown");
    assert.equal(f.state.runtimeEntries, 0);
  }
});

test("an unpaired or active source is refused inertly, without invoking supplied hooks", () => {
  for (const mode of ["foreign", "getter", "proxy"] as const) {
    const f = approvedSourceFixture(); let hooks = 0;
    if (mode === "foreign") f.source.resolveCheckpoint = async () => ({checkpoint: "foreign.safetensors"});
    if (mode === "getter") Object.defineProperty(f.source, "isResolutionSettled", {get() {hooks++; return () => true;}});
    if (mode === "proxy") f.admission.originalCheckpointSource = new Proxy(f.source, {ownKeys() {hooks++; return [];}});
    assert.equal(f.prepare(), undefined, mode); assert.equal(hooks, 0);
    assert.equal(f.state.resolutions, 0); assert.equal(f.state.policies, 0);
  }
});

test("opaque or hooked original resolution cannot borrow a positive closure witness", async () => {
  for (const mode of ["thenable", "own-then", "sync-throw"] as const) {
    const f = approvedSourceFixture(); let hooks = 0;
    const promise = Promise.resolve({checkpoint: "synthetic.safetensors"});
    Object.defineProperty(promise, "then", {get() {hooks++; return Promise.prototype.then;}});
    f.source.resolveCheckpoint = f.admission.resolveCheckpoint = (() => {
      if (mode === "sync-throw") throw Error("unknown source handoff");
      return mode === "own-then" ? promise : {then() {hooks++;}};
    }) as never;
    f.source.isResolutionSettled = () => true;
    const original = f.prepare(); assert.ok(original); await assert.rejects(original.invoke());
    assert.equal(await original.isSettled(), false, mode); assert.equal(hooks, 0);
    assert.equal(f.state.runtimeEntries, 0);
  }
});
