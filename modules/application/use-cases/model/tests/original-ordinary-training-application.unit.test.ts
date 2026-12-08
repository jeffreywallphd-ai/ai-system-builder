import assert from "node:assert/strict";
import {lstat, mkdir, mkdtemp, realpath, readdir, rename, rm, rmdir, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";
import test, {type TestContext} from "node:test";
import {TrainModelUseCase} from "../train-model.use-case";
import {OwnedTaskReconcilerService} from "../../../services/runtime/owned-task-reconciler.service";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {TaskType, type RuntimeTaskRecord, type StartRuntimeTaskRequest} from "../../../../contracts/runtime";
import type {ModelTrainingRequest} from "../../../../contracts/model";
import type {RuntimeTaskRegistryPort, PreparedRuntimeOrdinaryTrainingTask} from "../../../ports/runtime";
import type {ModelRegistryPort} from "../../../ports/model";
import type {OriginalOrdinaryTrainingOptions, OriginalTrainingSettlementWitness} from "../original-ordinary-training";
import {OriginalModelSettlementGroupService} from "../../../services/headless-automation/original-model-settlement-group.service";
import {OriginalOrdinaryTrainingSession} from "../original-ordinary-training";
import {randomUUID} from "node:crypto";
import {createOrganizationId} from "../../../../contracts/organization";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {DurableAutomationAdmissionService} from "../../../services/headless-automation/durable-automation-admission.service";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../../adapters/persistence/headless-automation";

const exists = async (value?: string) => !!value && !!await lstat(value).catch(() => undefined);
const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
async function fixture(t: TestContext) {
  const boundary = await realpath(tmpdir()), root = await realpath(await mkdtemp(join(boundary, "ordinary-training-app-")));
  const identity = await lstat(root, {bigint: true}), old = {TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR};
  process.env.TEMP = root; process.env.TMP = root; process.env.TMPDIR = root;
  const releases: (() => void)[] = [], pending = new Set<Promise<unknown>>();
  const reconciler = new OwnedTaskReconcilerService({setTimeout: (() => ({unref() {}})) as unknown as typeof setTimeout,
    clearTimeout: (() => {}) as typeof clearTimeout});
  t.after(async () => {
    reconciler.stopObservation(); releases.forEach(release => release()); await Promise.allSettled([...pending]);
    const current = await lstat(root, {bigint: true});
    assert.ok(current.isDirectory() && !current.isSymbolicLink()); assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
    assert.equal(await realpath(root), root); assert.equal(dirname(root), boundary);
    // Exclusive synthetic fixture, no real model, worker or historical storage.
    await rm(root, {recursive: true});
    for (const key of ["TEMP", "TMP", "TMPDIR"] as const) {if (old[key] === undefined) delete process.env[key]; else process.env[key] = old[key];}
  });
  const workspaceId = createWorkspaceId("workspace.ordinary-training"), requestId = "training.original.application";
  const state = {allowed: true, current: true, native: false, starts: 0, prepares: 0, reads: 0, cancels: 0, refreshes: 0,
    generic: 0, stores: 0, registrations: 0, powers: 0, cancelAck: false, unsupported: false, wrongStart: false,
    status: "failed" as RuntimeTaskRecord["status"], error: undefined as RuntimeTaskRecord["error"], onAdmission: undefined as (() => Promise<void>) | undefined,
    onPrepare: undefined as (() => Promise<void>) | undefined,
    onStart: undefined as (() => Promise<void>) | undefined, onRead: undefined as (() => Promise<void>) | undefined,
    onPowerStart: undefined as (() => Promise<void>) | undefined,
    onRefresh: undefined as (() => Promise<void>) | undefined, onStore: undefined as (() => Promise<void>) | undefined,
    image: false, bindings: [] as string[], contents: [] as string[],
    onBinding: undefined as ((id: string) => Promise<void>) | undefined,
    onContent: undefined as ((key: string) => Promise<void>) | undefined};
  let command: StartRuntimeTaskRequest | undefined;
  const output = () => (command?.payload as any)?.output.outputDirectory as string | undefined;
  const input = () => (command?.payload as any)?.datasets[0]?.path as string | undefined;
  const cap: PreparedRuntimeOrdinaryTrainingTask = {
    async start() {state.starts++; await state.onStart?.(); return {requestId: state.wrongStart ? "foreign" : requestId, status: "running"};},
    async read() {
      state.reads++; await state.onRead?.();
      return {requestId, workspaceId, taskType: TaskType.MODEL_TRAINING, concurrencyClass: "cpu-heavy", status: state.status, error: state.error,
        ...(state.status === "succeeded" ? {data: {runId: requestId, status: "succeeded", outputDirectory: output(),
          generatedModelCandidate: {displayName: "Synthetic trained model", localPath: output(), provider: "huggingface", artifactForm: "full-model"}}} : {})};
    },
    async cancel() {state.cancels++; return {requestId, status: state.cancelAck ? "cancelled" : "running", cancelled: state.cancelAck};},
    isSettled() {return state.native;}, async refreshSettlement() {state.refreshes++; await state.onRefresh?.(); return state.native;},
    releaseUnused() {return state.starts === 0;},
  };
  const denyGeneric = async (): Promise<never> => {state.generic++; throw new Error("Generic training path must not be used.");};
  const runtime: RuntimeTaskRegistryPort = {startTask: denyGeneric, getTaskStatus: denyGeneric, cancelTask: denyGeneric,
    listTasks: async () => ({tasks: []}), async prepareOrdinaryTrainingTask(value) {state.prepares++; command = value;
      assert.equal(this, runtime); await state.onPrepare?.(); return state.unsupported ? undefined : cap;}};
  const options: OriginalOrdinaryTrainingOptions = {createId: () => requestId, async prepareAdmission() {
    await state.onAdmission?.();
    return {assertCurrent() {if (!state.current) throw new Error("Original host changed.");},
      async assertAllowed() {if (!state.allowed) throw new Error("Original permission withdrawn.");}};
  }};
  const unused = async (): Promise<never> => {throw new Error("Unrelated model operation.");};
  const models: ModelRegistryPort = {listModels: unused, getModelRecord: unused, saveModelReference: unused, registerDownloadedModel: unused,
    updateModelRecord: unused, deleteModelRecord: unused, async registerGeneratedModel(value: any) {
      state.registrations++; return {model: {modelRecordId: "model.synthetic.generated", displayName: value.displayName,
        source: "generated", provider: "huggingface", lifecycleStatus: "generated", artifactForm: "full-model", localPath: value.localPath, createdAt: "2026-12-08T00:00:00Z"}};
    }};
  const request: ModelTrainingRequest = {workspaceId, trainingTask: "llm-classification",
    baseModel: {modelId: "synthetic/base", provider: "huggingface"}, datasets: [{artifactId: "dataset", splitRole: "train"}],
    method: "full-finetune", commonParameters: {maxSteps: 1}, output: {outputModelName: "Synthetic trained model", destination: {local: {enabled: true}}}};
  const useCase = new TrainModelUseCase({runtimeTaskRegistry: runtime, originalOrdinaryTraining: options, taskReconciler: reconciler,
    modelRegistry: models, storageBindings: {async readArtifactStorageBindings({artifactId}) {
      state.bindings.push(artifactId); await state.onBinding?.(artifactId);
      return {ok: true, value: {bindings: [
      {artifactId, workspaceId, role: "primary", backing: {kind: "artifact-object", provider: "local-filesystem",
        locator: artifactId === "dataset" ? "datasets/input.parquet" : `sources/${artifactId}.png`}}]}};}},
    storage: {async retrieveArtifact<TContent = Uint8Array>({key}: {key: string}) {
      state.contents.push(key); await state.onContent?.(key);
      return {ok: true, value: {descriptor: {key, mediaType: key.startsWith("sources/") ? "image/png" : "application/x-parquet",
      metadata: {structuredOutput: {schemaFingerprint: "a".repeat(64), purposePaths: {text: ["result", "body"], label: ["result", "category"]}},
        ...(state.image && key === "datasets/input.parquet" ? {sourceArtifactIds: ["source-one", "source-two"]} : {})}},
      content: new TextEncoder().encode("Synthetic dataset bytes") as TContent}};}},
    generatedModelStorage: {async storeGeneratedModel() {state.stores++; await state.onStore?.(); const saved = join(root, "saved");
      await mkdir(saved, {recursive: true}); await writeFile(join(saved, "synthetic.txt"), "Synthetic saved bytes"); return {localPath: saved};}},
    taskPowerLifecycle: {async startTask() {await state.onPowerStart?.();}, async completeTask() {state.powers++;}},
  });
  return {root, requestId, workspaceId, request, state, useCase, runtime, options, cap, reconciler, output, input,
    command: () => command!, hold() {const value = deferred(); releases.push(value.release); return value;},
    track<T>(value: Promise<T>) {pending.add(value); void value.then(() => pending.delete(value), () => pending.delete(value)); return value;}};
}

test("normal original invocation preparation is inert, snapshots input and invokes the same runner once", async t => {
  const f = await fixture(t); let ids = 0, admissions = 0;
  f.options.createId = () => {ids++; return f.requestId;}; f.state.onAdmission = async () => {admissions++;};
  const original = f.useCase.prepareOrdinaryTrainingInvocation(f.request); assert.ok(original); assert(Object.isFrozen(original));
  assert.equal(ids + admissions + f.state.prepares + f.state.starts, 0);
  assert.equal(f.reconciler.status.pending, 0); assert.deepEqual(await readdir(f.root), []);
  assert.equal(await original.isSettled(), false); f.request.datasets[0].artifactId = "foreign-after-preparation";
  assert.equal((await original.invoke()).runId, f.requestId);
  assert.equal(ids, 1); assert.equal(admissions, 1); assert.equal(f.state.starts, 1); assert.equal(f.state.bindings[0], "dataset");
  assert.equal(await original.isSettled(), false); await assert.rejects(original.invoke()); assert.equal(f.state.starts, 1);
});

test("original normal invocation cannot complete while admission or its start frame is open", async t => {
  const f = await fixture(t), entered = deferred(), held = f.hold();
  f.state.onAdmission = async () => {entered.release(); await held.promise;};
  const original = f.useCase.prepareOrdinaryTrainingInvocation(f.request); assert.ok(original);
  const running = f.track(original.invoke()); await entered.promise;
  assert.equal(await original.isSettled(), false); assert.equal(f.state.prepares + f.state.starts, 0);
  held.release(); await running;
  f.state.cancelAck = true; await f.useCase.cancel(f.requestId, f.workspaceId);
  assert.equal(await original.isSettled(), false, "A cancel acknowledgement is not original execution completion");
  f.state.allowed = false; f.state.current = false;
  f.state.native = true; await f.reconciler.reconcileNow();
  const before = [f.state.reads, f.state.refreshes, f.state.prepares, f.state.starts];
  assert.equal(await original.isSettled(), true); assert.equal(await original.isSettled(), true);
  assert.deepEqual([f.state.reads, f.state.refreshes, f.state.prepares, f.state.starts], before);
  await assert.rejects(f.useCase.read(f.requestId, f.workspaceId));
});

test("changed original preparation methods fence unused work without invoking a replacement", async t => {
  const f = await fixture(t); let replacements = 0;
  const original = f.useCase.prepareOrdinaryTrainingInvocation(f.request); assert.ok(original);
  f.options.prepareAdmission = async () => {replacements++; throw Error("must not enter replacement");};
  await assert.rejects(original.invoke()); assert.equal(await original.isSettled(), true);
  assert.equal(replacements + f.state.prepares + f.state.starts + f.state.generic, 0);
  assert.deepEqual(await readdir(f.root), []);
});

test("unsupported native preparation and permission denial retain actual original unused proof", async t => {
  for (const mode of ["unsupported", "permission"] as const) await t.test(mode, async nested => {
    const f = await fixture(nested); if (mode === "unsupported") f.state.unsupported = true; else f.state.allowed = false;
    const original = f.useCase.prepareOrdinaryTrainingInvocation(f.request); assert.ok(original);
    await assert.rejects(original.invoke()); assert.equal(await original.isSettled(), true);
    assert.equal(f.state.starts + f.state.generic, 0); assert.deepEqual(await readdir(f.root), []);
  });
});

test("private normal preparation refuses active inputs and an unconfigured legacy fallback", async t => {
  const f = await fixture(t); let hooks = 0;
  const active = {...f.request}; Object.defineProperty(active, "datasets", {enumerable: true, get() {hooks++; return [];}});
  assert.equal(f.useCase.prepareOrdinaryTrainingInvocation(active), undefined);
  assert.equal(f.useCase.prepareOrdinaryTrainingInvocation(new Proxy(f.request, {ownKeys() {hooks++; return [];}})), undefined);
  Object.defineProperty(f.options, "retainSettlement", {get() {hooks++; return undefined;}});
  assert.equal(f.useCase.prepareOrdinaryTrainingInvocation(f.request), undefined);
  const legacy = new TrainModelUseCase({...((f.useCase as any).dependencies), originalOrdinaryTraining: undefined});
  assert.equal(legacy.prepareOrdinaryTrainingInvocation(f.request), undefined);
  assert.equal(hooks + f.state.prepares + f.state.starts + f.state.generic, 0);
});

test("missing original execution ownership cannot be reconstructed from no native starts", async t => {
  const f = await fixture(t), leases = Array.from({length: 256}, () => f.reconciler.reserve("python"));
  try {
    const original = f.useCase.prepareOrdinaryTrainingInvocation(f.request); assert.ok(original);
    await assert.rejects(original.invoke()); assert.equal(await original.isSettled(), false);
    assert.equal(f.state.prepares + f.state.starts + f.state.generic, 0);
  } finally {for (const lease of leases) lease.release();}
});

test("normal preparation does not read active dependency or configuration fields", async t => {
  for (const field of ["runtimeTaskRegistry", "originalOrdinaryTraining"] as const) await t.test(field, async nested => {
    const f = await fixture(nested); let hooks = 0;
    if (field === "runtimeTaskRegistry") Object.defineProperty((f.useCase as any).dependencies, field,
      {get() {hooks++; return f.runtime;}});
    else Object.defineProperty(f.useCase, field, {get() {hooks++; return f.options;}});
    assert.equal(f.useCase.prepareOrdinaryTrainingInvocation(f.request), undefined);
    assert.equal(hooks + f.state.prepares + f.state.starts + f.state.generic, 0);
  });
});

test("changed original session cache methods never become completion credit", async t => {
  const f = await fixture(t), original = f.useCase.prepareOrdinaryTrainingInvocation(f.request); assert.ok(original);
  await original.invoke(); const method = OriginalOrdinaryTrainingSession.prototype.isSettled; let replacement = 0;
  try {
    OriginalOrdinaryTrainingSession.prototype.isSettled = function () {replacement++; return true;};
    assert.equal(await original.isSettled(), false); assert.equal(replacement, 0);
  } finally {OriginalOrdinaryTrainingSession.prototype.isSettled = method;}
  f.state.native = true; await f.reconciler.reconcileNow();
  assert.equal(await original.isSettled(), false, "Restoring a changed method does not silently adopt the compromised source");
});

test("actual durable admission retains the normal original job until its own cache confirms", async t => {
  const f = await fixture(t), host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  const state = createStructuredAutomationAdmissionStateAdapter({documents: createInMemoryStructuredDocumentStore(),
    hostIncarnationId: host, isHostCurrent: () => true});
  const service = new DurableAutomationAdmissionService({state, hostIncarnationId: host, isAdmissionReady: () => true});
  const owner = {hostIncarnationId: host, organizationId: createOrganizationId("normal-invocation-fixture"), workspaceId: f.workspaceId,
    principalId: "synthetic-operator", registeredClientId: "synthetic-client", automationId: randomUUID(), isCurrent: () => f.state.allowed};
  const admitted = await service.acquire(owner); assert.equal(admitted.kind, "admitted"); assert("lease" in admitted);
  const original = f.useCase.prepareOrdinaryTrainingInvocation(f.request); assert.ok(original);
  assert.deepEqual(await admitted.lease.call(original, new AbortController().signal), {kind: "unconfirmed"});
  assert.equal(f.state.starts, 1); assert.equal(await admitted.lease.retire(), "unconfirmed");
  assert.deepEqual(await service.acquire(owner), {kind: "busy"});
  f.state.native = true; await f.reconciler.reconcileNow(); f.state.allowed = false;
  assert.equal(await admitted.lease.retire(), "retired"); assert.equal((await state.inspect()).phase, "idle");
  assert.equal(f.state.starts, 1); await assert.rejects(original.invoke());
});

test("normal application keeps terminal files and model lease until original execution confirms", async t => {
  const f = await fixture(t); assert.equal((await f.useCase.execute(f.request)).runId, f.requestId);
  const source = f.input(), output = f.output(); assert.ok(await exists(source)); assert.ok(await exists(output));
  const outcome = await f.useCase.read(f.requestId, f.workspaceId);
  assert.equal(outcome.status, "failed"); assert.match(outcome.progress?.message ?? "", /not yet confirmed/);
  assert.ok(await exists(source)); assert.ok(await exists(output)); assert.equal(f.state.powers, 0);
  await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 1);
  f.state.native = true;
  assert.equal((await f.useCase.read(f.requestId, f.workspaceId)).status, "failed");
  assert.equal(await exists(source), false); assert.equal(await exists(output), false);
  await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0); assert.equal(f.state.generic, 0);
});

test("selected training sends the same worker recipe without generic-only workspace/runtime fields", async t => {
  const f = await fixture(t); await f.useCase.execute(f.request);
  const payload = f.command().payload as any;
  assert.equal(f.command().requestId, f.requestId); assert.equal(payload.method, "full-finetune");
  assert.equal(payload.baseModel.modelId, "synthetic/base"); assert.equal(payload.datasets[0].artifactId, "dataset");
  assert.equal("workspaceId" in payload, false); assert.equal("runtimeMetadata" in payload, false);
  assert.equal(payload.runMetadata.trainingTask, "llm-classification"); assert.equal(f.state.generic, 0);
});

test("withdrawal after dataset metadata prevents the next content read", async t => {
  const f = await fixture(t); f.state.onBinding = async () => {f.state.allowed = false;};
  await assert.rejects(f.useCase.execute(f.request));
  assert.deepEqual(f.state.bindings, ["dataset"]); assert.deepEqual(f.state.contents, []);
  assert.equal(f.state.starts, 0); assert.equal(f.state.generic, 0);
  assert.equal(f.reconciler.status.pending, 0); assert.deepEqual(await readdir(f.root), []);
});

test("withdrawal after dataset content prevents staging and dispatch", async t => {
  const f = await fixture(t); f.state.onContent = async () => {f.state.allowed = false;};
  await assert.rejects(f.useCase.execute(f.request));
  assert.deepEqual(f.state.contents, ["datasets/input.parquet"]);
  assert.equal(f.state.starts, 0); assert.equal(f.state.generic, 0);
  assert.equal(f.reconciler.status.pending, 0); assert.deepEqual(await readdir(f.root), []);
});

test("withdrawal after source metadata prevents its content read and cleans unissued staging", async t => {
  const f = await fixture(t); f.state.image = true; f.request.trainingTask = "diffusion-lora";
  f.state.onBinding = async id => {if (id === "source-one") f.state.allowed = false;};
  await assert.rejects(f.useCase.execute(f.request));
  assert.deepEqual(f.state.bindings, ["dataset", "source-one"]);
  assert.deepEqual(f.state.contents, ["datasets/input.parquet"]);
  assert.equal(f.state.starts, 0); assert.equal(f.state.generic, 0);
  assert.equal(f.reconciler.status.pending, 0); assert.deepEqual(await readdir(f.root), []);
});

test("withdrawal after source content prevents another source effect and native dispatch", async t => {
  const f = await fixture(t); f.state.image = true; f.request.trainingTask = "diffusion-lora";
  f.state.onContent = async key => {if (key.startsWith("sources/")) f.state.allowed = false;};
  await assert.rejects(f.useCase.execute(f.request));
  assert.deepEqual(f.state.bindings, ["dataset", "source-one"]);
  assert.deepEqual(f.state.contents, ["datasets/input.parquet", "sources/source-one.png"]);
  assert.equal(f.state.starts, 0); assert.equal(f.state.generic, 0);
  assert.equal(f.reconciler.status.pending, 0); assert.deepEqual(await readdir(f.root), []);
});

test("current original permission preserves multi-source staging and the worker recipe", async t => {
  const f = await fixture(t); f.state.image = true; f.request.trainingTask = "diffusion-lora";
  await f.useCase.execute(f.request);
  const dataset = (f.command().payload as any).datasets[0];
  assert.deepEqual(f.state.contents, ["datasets/input.parquet", "sources/source-one.png", "sources/source-two.png"]);
  assert.deepEqual(dataset.metadata.sourceArtifactIds, ["source-one", "source-two"]);
  for (const value of Object.values(dataset.metadata.stagedSourceArtifactPaths)) assert.ok(await exists(value as string));
  assert.equal(f.state.starts, 1); assert.equal(f.state.generic, 0);
});

test("a successful terminal result waits for native proof before result review or Save", async t => {
  const f = await fixture(t); f.state.status = "succeeded"; await f.useCase.execute(f.request);
  assert.equal((await f.useCase.read(f.requestId, f.workspaceId)).status, "running");
  await assert.rejects(f.useCase.save(f.requestId, f.workspaceId)); assert.equal(f.state.stores, 0);
  f.state.native = true; const ready = await f.useCase.read(f.requestId, f.workspaceId);
  assert.equal(ready.status, "succeeded"); assert.ok(await exists(f.output()));
  assert.equal(f.state.stores, 0); assert.equal(f.state.registrations, 0);
});

test("a cancellation acknowledgment does not authorize terminal cleanup without native proof", async t => {
  const f = await fixture(t); f.state.status = "running"; f.state.cancelAck = true; await f.useCase.execute(f.request);
  assert.equal((await f.useCase.cancel(f.requestId, f.workspaceId)).status, "running");
  assert.ok(await exists(f.input())); assert.ok(await exists(f.output()));
  f.state.native = true;
  assert.equal((await f.useCase.cancel(f.requestId, f.workspaceId)).status, "cancelled");
  assert.equal(await exists(f.input()), false); assert.equal(await exists(f.output()), false); assert.equal(f.state.generic, 0);
});

test("unsupported original preparation proves nonissue and cleans only its new staging", async t => {
  const f = await fixture(t); f.state.unsupported = true; await assert.rejects(f.useCase.execute(f.request));
  assert.equal(f.state.starts, 0); assert.equal(f.state.generic, 0); assert.equal(f.reconciler.status.pending, 0);
  assert.deepEqual(await readdir(f.root), []);
});

test("an uncertain start retains files and cannot repeat, poll or cancel by a guessed generic ID", async t => {
  const f = await fixture(t); f.state.onStart = async () => {throw new Error("Synthetic lost start reply.");};
  await assert.rejects(f.useCase.execute(f.request)); assert.ok(await exists(f.input())); assert.ok(await exists(f.output()));
  await assert.rejects(f.useCase.execute(f.request)); assert.equal(f.state.starts, 1); assert.equal(f.state.generic, 0);
  assert.equal(f.reconciler.status.pending, 1);
});

test("wrong original start identity retains staging and never uses generic control", async t => {
  const f = await fixture(t); f.state.wrongStart = true; await assert.rejects(f.useCase.execute(f.request));
  assert.ok(await exists(f.input())); assert.ok(await exists(f.output())); assert.equal(f.state.generic, 0);
  assert.equal(f.reconciler.status.pending, 1);
});

test("result permission can withdraw while physical observation closes execution without exposing result", async t => {
  const f = await fixture(t); await f.useCase.execute(f.request); f.state.allowed = false; f.state.native = true;
  await assert.rejects(f.useCase.read(f.requestId, f.workspaceId));
  await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
  assert.equal(await exists(f.input()), false); assert.ok(await exists(f.output()));
  f.state.allowed = true; assert.equal((await f.useCase.read(f.requestId, f.workspaceId)).status, "failed");
});

test("cached successful result, Save and discard all require current original permission", async t => {
  const f = await fixture(t); f.state.status = "succeeded"; f.state.native = true; await f.useCase.execute(f.request);
  await f.useCase.read(f.requestId, f.workspaceId); f.state.allowed = false;
  await assert.rejects(f.useCase.read(f.requestId, f.workspaceId)); await assert.rejects(f.useCase.save(f.requestId, f.workspaceId));
  await assert.rejects(f.useCase.discard(f.requestId, f.workspaceId));
  assert.equal(f.state.stores, 0); assert.equal(f.state.registrations, 0); assert.ok(await exists(f.output()));
  f.state.allowed = true; assert.equal((await f.useCase.discard(f.requestId, f.workspaceId)).status, "cancelled");
  assert.equal(await exists(f.output()), false);
});

test("withdrawal after accepted storage prevents another effect and recovers the same stored output", async t => {
  const f = await fixture(t); f.state.status = "succeeded"; f.state.native = true; await f.useCase.execute(f.request);
  await f.useCase.read(f.requestId, f.workspaceId); f.state.onStore = async () => {f.state.allowed = false;};
  await assert.rejects(f.useCase.save(f.requestId, f.workspaceId));
  assert.equal(f.state.stores, 1); assert.equal(f.state.registrations, 0); assert.ok(await exists(f.output()));
  f.state.allowed = true; f.state.onStore = undefined;
  assert.equal((await f.useCase.save(f.requestId, f.workspaceId)).status, "succeeded");
  assert.equal(f.state.stores, 1); assert.equal(f.state.registrations, 1);
});

test("pending original read cannot be bypassed by the proved-host-stop cleanup continuation", async t => {
  const f = await fixture(t); f.state.status = "running"; await f.useCase.execute(f.request);
  const entered = f.hold(), held = f.hold(); f.state.onRead = async () => {entered.release(); await held.promise;};
  const reading = f.track(f.useCase.read(f.requestId, f.workspaceId)); await entered.promise;
  await f.reconciler.settleAfterRuntimeStop(["python"]);
  assert.ok(await exists(f.input())); assert.ok(await exists(f.output())); assert.equal(f.reconciler.status.pending, 1);
  held.release(); await assert.rejects(reading);
  await f.reconciler.settleAfterRuntimeStop(["python"]);
  assert.equal(await exists(f.input()), false); assert.equal(await exists(f.output()), false);
  assert.equal(f.reconciler.status.pending, 0);
});

test("request snapshot precedes the admission await and cannot change the native recipe", async t => {
  const f = await fixture(t), entered = f.hold(), held = f.hold();
  f.state.onAdmission = async () => {entered.release(); await held.promise;};
  const starting = f.track(f.useCase.execute(f.request)); await entered.promise;
  f.request.baseModel.modelId = "synthetic/changed"; f.request.commonParameters.maxSteps = 999;
  held.release(); await starting;
  assert.equal((f.command().payload as any).baseModel.modelId, "synthetic/base");
  assert.equal((f.command().payload as any).commonParameters.maxSteps, 1);
});

test("permission withdrawal during a terminal read retains the exact private result for later delivery", async t => {
  const f = await fixture(t); f.state.status = "succeeded"; f.state.native = true; await f.useCase.execute(f.request);
  f.state.onRead = async () => {f.state.allowed = false;};
  await assert.rejects(f.useCase.read(f.requestId, f.workspaceId));
  assert.ok(await exists(f.output())); assert.equal(f.state.stores, 0);
  f.state.allowed = true; f.state.onRead = undefined;
  assert.equal((await f.useCase.read(f.requestId, f.workspaceId)).status, "succeeded");
  assert.equal(f.state.reads, 1); assert.equal(f.state.starts, 1);
});

test("an actual cleanup identity failure is not swallowed as a permission denial", async t => {
  const f = await fixture(t), group = new OriginalModelSettlementGroupService();
  f.options.retainSettlement = witness => {const ok = group.registerOriginal(witness); group.seal(); return ok;};
  f.state.native = true; const original = f.useCase.prepareOrdinaryTrainingInvocation(f.request); assert.ok(original); await original.invoke();
  const output = f.output()!; assert.equal(dirname(output), f.root);
  const retained = join(f.root, "retained-output"); assert.equal(dirname(retained), f.root);
  await rename(output, retained); await mkdir(output); await writeFile(join(output, "replacement.txt"), "Synthetic replacement");
  await assert.rejects(f.useCase.read(f.requestId, f.workspaceId));
  await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 1);
  assert.equal(group.isSettled(), false); assert.equal(await original.isSettled(), false);
  assert.ok(await exists(retained)); assert.ok(await exists(join(output, "replacement.txt")));
  assert.equal(f.state.starts, 1); assert.equal(f.state.generic, 0);
});

test("both original completion witnesses stay pending through held reconciliation cleanup", async t => {
  const f = await fixture(t), group = new OriginalModelSettlementGroupService();
  f.options.retainSettlement = witness => {const ok = group.registerOriginal(witness); group.seal(); return ok;};
  const original = f.useCase.prepareOrdinaryTrainingInvocation(f.request); assert.ok(original); await original.invoke();
  const entered = f.hold(), held = f.hold(); f.state.native = true;
  f.state.onRead = async () => {entered.release(); await held.promise;};
  const cleanup = f.track(f.reconciler.reconcileNow()); await entered.promise;
  assert.equal(group.isSettled(), false); assert.equal(await original.isSettled(), false);
  assert.ok(await exists(f.input()));
  held.release(); await cleanup;
  assert.equal(await exists(f.input()), false); assert.equal(await exists(f.output()), false);
  assert.equal(group.isSettled(), true); assert.equal(await original.isSettled(), true);
});

test("completed cleanup cannot bypass the original held application-start frame", async t => {
  const f = await fixture(t), group = new OriginalModelSettlementGroupService();
  f.options.retainSettlement = witness => {const ok = group.registerOriginal(witness); group.seal(); return ok;};
  const entered = f.hold(), held = f.hold();
  f.state.onPowerStart = async () => {entered.release(); await held.promise;};
  const original = f.useCase.prepareOrdinaryTrainingInvocation(f.request); assert.ok(original);
  const starting = f.track(original.invoke()); await entered.promise;
  f.state.native = true; await f.useCase.read(f.requestId, f.workspaceId);
  assert.equal(await exists(f.input()), false);
  assert.equal(group.isSettled(), false); assert.equal(await original.isSettled(), false);
  held.release(); await starting;
  assert.equal(group.isSettled(), true); assert.equal(await original.isSettled(), true);
});

test("known-unused native preparation still requires successful original staged-file cleanup", async t => {
  const f = await fixture(t), group = new OriginalModelSettlementGroupService();
  f.options.retainSettlement = witness => {const ok = group.registerOriginal(witness); group.seal(); return ok;};
  const retained = join(f.root, "retained-unused-output"); let output!: string;
  f.state.unsupported = true; f.state.onPrepare = async () => {
    output = f.output()!; assert.equal(dirname(output), f.root);
    await rename(output, retained); await mkdir(output); await writeFile(join(output, "replacement.txt"), "Synthetic replacement");
  };
  const original = f.useCase.prepareOrdinaryTrainingInvocation(f.request); assert.ok(original);
  await assert.rejects(original.invoke());
  assert.equal(f.state.starts + f.state.generic, 0);
  assert.equal(group.isSettled(), false); assert.equal(await original.isSettled(), false);
  await f.reconciler.reconcileNow(); assert.equal(group.isSettled(), false);
  // Only this test's exact synthetic replacement; preserve the original stage.
  await rm(join(output, "replacement.txt")); await rmdir(output); await rename(retained, output);
  await f.reconciler.settleAfterRuntimeStop(["python"]);
  assert.deepEqual(await readdir(f.root), []);
  assert.equal(group.isSettled(), true); assert.equal(await original.isSettled(), true);
});

test("missing original preparation and active request data fail before staging or generic fallback", async t => {
  const f = await fixture(t); f.runtime.prepareOrdinaryTrainingTask = undefined;
  await assert.rejects(f.useCase.execute(f.request)); assert.deepEqual(await readdir(f.root), []);
  assert.equal(f.state.starts, 0); assert.equal(f.state.generic, 0); assert.equal(f.reconciler.status.pending, 0);
  let getters = 0;
  const active = {...f.request, get baseModel() {getters++; return f.request.baseModel;}};
  await assert.rejects(f.useCase.execute(active)); assert.equal(getters, 0);
});

test("withdrawn currentness cannot erase an original returned proof of nonissue", async t => {
  const f = await fixture(t); f.state.onPrepare = async () => {f.state.current = false;};
  await assert.rejects(f.useCase.execute(f.request));
  assert.equal(f.state.starts, 0); assert.equal(f.state.generic, 0);
  assert.equal(f.reconciler.status.pending, 0); assert.deepEqual(await readdir(f.root), []);
});

test("original failure details stay private while the business outcome and cleanup state remain clear", async t => {
  const f = await fixture(t); f.state.error = {code: "runtime_task_failed", message: "PRIVATE_SYNTHETIC_FAILURE_DETAIL at /synthetic/private-output",
    details: {exceptionType: "ValueError", failureStage: "model-load"}};
  await f.useCase.execute(f.request);
  const pending = await f.useCase.read(f.requestId, f.workspaceId);
  assert.equal(pending.status, "failed"); assert.match(pending.progress?.message ?? "", /not yet confirmed/);
  assert.equal(JSON.stringify(pending).includes("PRIVATE_SYNTHETIC_FAILURE_DETAIL"), false); assert.ok(await exists(f.input()));
  f.state.native = true; const completed = await f.useCase.read(f.requestId, f.workspaceId);
  assert.equal(completed.status, "failed"); assert.equal(JSON.stringify(completed).includes("PRIVATE_SYNTHETIC_FAILURE_DETAIL"), false);
});

test("normal training retains its original pure completion witness before native preparation", async t => {
  const f = await fixture(t), group = new OriginalModelSettlementGroupService(); let registrations = 0;
  f.options.retainSettlement = function(witness) {
    assert.equal(this, f.options); registrations++;
    assert.equal(f.state.prepares + f.state.starts, 0); assert.equal(witness.isSettled(), false);
    assert.deepEqual(Object.keys(witness), ["isSettled"]); assert.ok(Object.isFrozen(witness));
    const retained = group.registerOriginal(witness); group.seal(); return retained;
  };
  await f.useCase.execute(f.request); assert.equal(registrations, 1); assert.equal(group.isSettled(), false);
  await f.useCase.read(f.requestId, f.workspaceId); assert.equal(group.isSettled(), false);
  f.state.cancelAck = true; await f.useCase.cancel(f.requestId, f.workspaceId); assert.equal(group.isSettled(), false);
  f.state.native = true; await f.reconciler.reconcileNow(); assert.equal(group.isSettled(), true);
  const reads = f.state.reads, refreshes = f.state.refreshes;
  f.state.allowed = false; assert.equal(group.isSettled(), true);
  assert.equal(f.state.reads, reads); assert.equal(f.state.refreshes, refreshes);
  await assert.rejects(f.useCase.save(f.requestId, f.workspaceId));
});

test("original normal completion stays pending through its first held business frame", async t => {
  const f = await fixture(t), group = new OriginalModelSettlementGroupService();
  f.options.retainSettlement = witness => {const retained = group.registerOriginal(witness); group.seal(); return retained;};
  await f.useCase.execute(f.request);
  const entered = f.hold(), held = f.hold();
  f.state.onRead = async () => {entered.release(); await held.promise;}; f.state.native = true;
  const reading = f.track(f.useCase.read(f.requestId, f.workspaceId)); await entered.promise;
  assert.equal(group.isSettled(), false); held.release(); await reading;
  assert.equal(group.isSettled(), true);
});

test("literal retention denial prevents preparation and proves only local nonissue", async t => {
  const f = await fixture(t); let witness: OriginalTrainingSettlementWitness | undefined;
  f.options.retainSettlement = original => {witness = original; return false;};
  await assert.rejects(f.useCase.execute(f.request)); assert.ok(witness);
  assert.equal(f.state.prepares + f.state.starts + f.state.generic, 0);
  assert.equal(witness.isSettled(), true); assert.deepEqual(await readdir(f.root), []);
});

test("malformed or throwing retention cannot create native work or completion credit", async t => {
  for (const kind of ["promise", "string", "throw"] as const) await t.test(kind, async t => {
    const f = await fixture(t); let witness: OriginalTrainingSettlementWitness | undefined;
    f.options.retainSettlement = ((original: OriginalTrainingSettlementWitness) => {
      witness = original;
      if (kind === "throw") throw new Error("Synthetic registration failure.");
      return kind === "promise" ? Promise.resolve(true) : "true";
    }) as unknown as OriginalOrdinaryTrainingOptions["retainSettlement"];
    await assert.rejects(f.useCase.execute(f.request)); assert.ok(witness);
    assert.equal(f.state.prepares + f.state.starts + f.state.generic, 0);
    assert.equal(witness.isSettled(), false); assert.deepEqual(await readdir(f.root), []);
  });
});

test("changed, active or proxy retention methods cannot enter native training", async t => {
  for (const kind of ["changed", "getter", "proxy"] as const) await t.test(kind, async t => {
    const f = await fixture(t); let calls = 0;
    const original = () => {calls++; return true;};
    f.options.retainSettlement = original;
    if (kind === "changed") f.state.onContent = async () => {f.options.retainSettlement = () => true;};
    else if (kind === "getter") Object.defineProperty(f.options, "retainSettlement", {get() {calls++; return original;}});
    else f.options.retainSettlement = new Proxy(original, {apply() {calls++; return true;}});
    await assert.rejects(f.useCase.execute(f.request));
    assert.equal(calls, 0); assert.equal(f.state.prepares + f.state.starts + f.state.generic, 0);
    assert.deepEqual(await readdir(f.root), []);
  });
});

test("registration grants no permission for the next native preparation", async t => {
  const f = await fixture(t), group = new OriginalModelSettlementGroupService();
  f.options.retainSettlement = witness => {
    const retained = group.registerOriginal(witness); group.seal(); f.state.allowed = false; return retained;
  };
  await assert.rejects(f.useCase.execute(f.request));
  assert.equal(f.state.prepares + f.state.starts + f.state.generic, 0);
  assert.equal(group.isSettled(), true); assert.deepEqual(await readdir(f.root), []);
});

test("private retention failure details do not escape through the training caller", async t => {
  const f = await fixture(t); let witness: OriginalTrainingSettlementWitness | undefined;
  const privateError = new Error("SYNTHETIC_PRIVATE_RETENTION_DETAIL");
  f.options.retainSettlement = original => {witness = original; throw privateError;};
  await assert.rejects(f.useCase.execute(f.request), error => {
    assert.ok(error instanceof Error); assert.notEqual(error, privateError);
    assert.equal(error.message, "The original training operation could not be confirmed.");
    assert.equal(Object.hasOwn(error, "cause"), false); return true;
  });
  assert.ok(witness); assert.equal(witness.isSettled(), false);
  assert.equal(f.state.prepares + f.state.starts + f.state.generic, 0);
  assert.deepEqual(await readdir(f.root), []);
});
