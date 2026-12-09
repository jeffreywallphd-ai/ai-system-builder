import assert from "node:assert/strict";
import {test as nodeTest, type TestContext} from "node:test";
import {mkdir, mkdtemp, readdir, realpath, rm, stat} from "node:fs/promises";
import {join, resolve} from "node:path";
import {PrepareTrainingDatasetFromArtifactsUseCase, type PrepareTrainingDatasetFromArtifactsCommand} from "../prepare-training-dataset-from-artifacts.use-case";
import type {RuntimeTaskRegistryPort} from "../../ports/runtime";
import {OwnedTaskReconcilerService} from "../../services/runtime/owned-task-reconciler.service";
import type {OriginalDatasetPreparationOptions} from "../original-dataset-preparation";

const test = (name: string, run: (t: TestContext) => Promise<void>) => nodeTest(name, {timeout: 5000}, run);
const context = {workspaceId: "workspace.invocation", principalId: "synthetic.operator"};
const command = (): PrepareTrainingDatasetFromArtifactsCommand => ({sourceArtifactIds: ["source.original"], recipe: {
  normalization: {targetFormat: "markdown"}, chunking: {strategy: "character", chunkSize: 500, chunkOverlap: 0},
  task: {taskType: "llm-instruction", textInputMode: "generate"},
  generation: {mode: "qa", model: {provider: "transformers", modelId: "synthetic/model"}, promptTemplate: "x".repeat(4000)}},
  split: {trainRatio: 0.8, testRatio: 0.2}, output: {format: "jsonl"}});
const deferred = () => {let release!: () => void; const promise = new Promise<void>(resolve => {release = resolve;}); return {promise, release};};

async function fixture(t: TestContext, configured = true) {
  const tempRoot = resolve(".local-codex/t"); await mkdir(tempRoot, {recursive: true});
  const root = await mkdtemp(join(tempRoot, "dataset-invocation-")), identity = await stat(root), canonical = await realpath(root);
  const prior = {TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR};
  process.env.TEMP = process.env.TMP = process.env.TMPDIR = root;
  let admissions = 0, warming = 0, reads = 0, prepared = 0, ids = 0, allowed = true;
  let hook: (() => Promise<void> | void) | undefined, capturedCommand: Readonly<PrepareTrainingDatasetFromArtifactsCommand> | undefined;
  const reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  const registry: RuntimeTaskRegistryPort = {async startTask() {throw new Error("No generic model fallback.");},
    async getTaskStatus() {throw new Error("No generic task discovery.");}, async cancelTask() {throw new Error("No generic cancellation.");},
    async listTasks() {throw new Error("No generic listing.");}, async prepareDatasetTask() {prepared++; throw new Error("No native model in this fixture.");}};
  const options: OriginalDatasetPreparationOptions = {createId() {ids++; return "dataset.original.invocation";}, async prepareAdmission(value, actor) {
    admissions++; capturedCommand = value; assert.equal(actor.principalId, context.principalId); await hook?.();
    return {assertCurrent() {}, async assertAllowed() {if (!allowed) throw new Error("Private policy diagnostic.");}};
  }};
  const useCase = new PrepareTrainingDatasetFromArtifactsUseCase({runtimeTaskRegistry: registry, taskReconciler: reconciler,
    ...(configured ? {originalDatasetPreparation: options} : {}),
    runtimeCapabilityGuard: {async requireCapabilityReady() {warming++; return {capabilityId: "dataset-preparation", status: "ready"};}},
    storageBindings: {async readArtifactStorageBindings() {reads++; return {ok: false, error: {code: "not-found", message: "Synthetic source is missing."}};},
      async upsertArtifactStorageBinding() {throw new Error("No binding write.");}, async deleteArtifactStorageBindings() {throw new Error("No binding deletion.");}},
    storage: {async retrieveArtifact() {throw new Error("No source bytes.");}, async storeArtifact() {throw new Error("No output write.");},
      async hasArtifact() {throw new Error("No artifact lookup.");}, async deleteArtifact() {throw new Error("No artifact deletion.");}},
    taskPowerLifecycle: {async startTask() {}, async completeTask() {}},
  });
  t.after(async () => {
    reconciler.stopObservation();
    for (const [name, value] of Object.entries(prior)) {if (value === undefined) delete process.env[name]; else process.env[name] = value;}
    assert.equal(await realpath(root), canonical); const info = await stat(root); assert.equal(info.ino, identity.ino); assert.equal(info.dev, identity.dev);
    await rm(root, {recursive: true, force: true});
  });
  return {useCase, options, registry, root, reconciler, command: () => capturedCommand,
    counts: () => ({admissions, warming, reads, prepared, ids}), hook(value: typeof hook) {hook = value;}, deny() {allowed = false;}};
}

test("Dataset invocation preparation and repeated observation perform no admission, IO or warming", async t => {
  const f = await fixture(t), invocation = f.useCase.prepareOriginalStartInvocation(command(), context); assert.ok(invocation);
  assert.equal(invocation.usesModel, true); assert.ok(Object.isFrozen(invocation));
  for (let n = 0; n < 5; n++) assert.equal(await invocation.isSettled(), false);
  assert.deepEqual(f.counts(), {admissions: 0, warming: 0, reads: 0, prepared: 0, ids: 0}); assert.deepEqual(await readdir(f.root), []);
});

test("Dataset invocation keeps its own known unused source through one Start and real stage cleanup", async t => {
  const f = await fixture(t), invocation = f.useCase.prepareOriginalStartInvocation(command(), context); assert.ok(invocation);
  assert.equal((await invocation.invoke()).ok, false); assert.equal(await invocation.isSettled(), true);
  await assert.rejects(invocation.invoke()); assert.equal(f.counts().admissions, 1); assert.equal(f.counts().reads, 1);
  assert.equal(f.counts().prepared, 0); assert.deepEqual(await readdir(f.root), []); assert.equal(f.reconciler.status.pending, 0);
});

test("Dataset invocation captures long commands and original actor before an admission wait", async t => {
  const f = await fixture(t), raw = command(), actor = {...context}, entered = deferred(), held = deferred();
  t.signal.addEventListener("abort", held.release, {once: true}); f.hook(async () => {entered.release(); await held.promise;});
  const invocation = f.useCase.prepareOriginalStartInvocation(raw, actor); assert.ok(invocation);
  raw.sourceArtifactIds[0] = "source.changed"; raw.recipe.generation!.promptTemplate = "changed"; actor.principalId = "changed";
  const starting = invocation.invoke(); await entered.promise; assert.equal(await invocation.isSettled(), false);
  assert.deepEqual(f.command()!.sourceArtifactIds, ["source.original"]); assert.equal(f.command()!.recipe.generation!.promptTemplate, "x".repeat(4000));
  assert.ok(Object.isFrozen(f.command()!.recipe)); held.release(); assert.equal((await starting).ok, false); assert.equal(await invocation.isSettled(), true);
});

test("Dataset invocation early permission refusal closes its own unused source without warming", async t => {
  const f = await fixture(t); f.deny(); const invocation = f.useCase.prepareOriginalStartInvocation(command(), context); assert.ok(invocation);
  assert.equal((await invocation.invoke()).ok, false); assert.equal(await invocation.isSettled(), true);
  assert.equal(f.counts().warming, 0); assert.equal(f.counts().reads, 0); assert.equal(f.counts().prepared, 0);
});

test("changed original Dataset registry binding refuses before invocation entry and does not adopt another task", async t => {
  const f = await fixture(t), invocation = f.useCase.prepareOriginalStartInvocation(command(), context); assert.ok(invocation);
  f.registry.prepareDatasetTask = async () => {assert.fail("Replacement must not run.");};
  await assert.rejects(invocation.invoke()); assert.equal(await invocation.isSettled(), true);
  assert.equal(f.counts().admissions, 0); assert.equal(f.counts().warming, 0);
});

test("model-backed private Dataset preparation requires configured original support", async t => {
  const f = await fixture(t, false); assert.equal(f.useCase.prepareOriginalStartInvocation(command(), context), undefined);
  assert.equal(f.counts().warming, 0); assert.equal(f.counts().prepared, 0);
});

test("changed original Dataset admission callback cannot replace a prepared invocation", async t => {
  const f = await fixture(t), invocation = f.useCase.prepareOriginalStartInvocation(command(), context); assert.ok(invocation);
  f.options.prepareAdmission = async () => {assert.fail("A replacement admission must not run.");};
  await assert.rejects(invocation.invoke()); assert.equal(await invocation.isSettled(), true);
  assert.equal(f.counts().admissions, 0); assert.equal(f.counts().warming, 0);
});

test("provided data and canonical validation refusal positively report no model work", async t => {
  const f = await fixture(t, false), provided: PrepareTrainingDatasetFromArtifactsCommand = {...command(),
    preparation: {schemaVersion: "1", inputIntent: "use-existing-dataset", method: "validate-and-split", sourceKinds: ["structured"], generationMode: "none"},
    recipe: {task: {taskType: "llm-instruction", textInputMode: "provided", providedRowMapping: {instructionColumn: "instruction", outputColumn: "output"}}}};
  const original = f.useCase.prepareOriginalStartInvocation(provided, context); assert.ok(original); assert.equal(original.usesModel, false);
  assert.equal((await original.invoke()).ok, false); assert.equal(await original.isSettled(), true);
  const invalid = f.useCase.prepareOriginalStartInvocation({...command(), sourceArtifactIds: []}, context);
  assert.ok(invalid); assert.equal(invalid.usesModel, false); assert.equal((await invalid.invoke()).ok, false);
  assert.equal(f.counts().prepared, 0);
});

test("active Dataset inputs refuse without invoking getters or effects", async t => {
  const f = await fixture(t); let getters = 0; const raw = command();
  Object.defineProperty(raw, "sourceArtifactIds", {get() {getters++; return ["source.original"];}, enumerable: true});
  assert.equal(f.useCase.prepareOriginalStartInvocation(raw, context), undefined); assert.equal(getters, 0);
  assert.deepEqual(f.counts(), {admissions: 0, warming: 0, reads: 0, prepared: 0, ids: 0});
});
