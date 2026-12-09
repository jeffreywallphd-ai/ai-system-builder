import assert from "node:assert/strict";
import {mkdtemp, readFile, readdir, realpath, rm, stat, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, relative, isAbsolute} from "node:path";
import {test as nodeTest, type TestContext} from "node:test";
import fs from "node:fs";
import {syncBuiltinESMExports} from "node:module";
import {TaskType, type RuntimeTaskRecord, type StartRuntimeTaskRequest} from "../../../contracts/runtime";
import {createWorkspaceId} from "../../../contracts/workspace";
import type {PreparedRuntimeDatasetTask, RuntimeTaskRegistryPort} from "../../ports/runtime";
import {OwnedTaskReconcilerService} from "../../services/runtime/owned-task-reconciler.service";
import {createDefaultDatasetQualityPolicyProvider} from "../../services/dataset-preparation/default-dataset-quality-policy-provider.service";
import type {ArtifactObjectStoragePort} from "../../ports/storage";
import {DatasetVersionFinalizationService} from "../../services/dataset-version/dataset-version-finalization.service";
import {createStructuredDatasetVersionRepository} from "../../../adapters/persistence/dataset-version";
import {createInMemoryStructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createSha256DatasetVersionHasher} from "../../../adapters/storage/dataset-version";
import type {OriginalDatasetSettlementWitness} from "../original-dataset-preparation";
import {PrepareTrainingDatasetFromArtifactsUseCase, type PrepareTrainingDatasetFromArtifactsCommand} from "../prepare-training-dataset-from-artifacts.use-case";

const test = (name: string, run: (t: TestContext) => Promise<void>) => nodeTest(name, {timeout: 5000}, run);
const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
const context = {workspaceId: createWorkspaceId("workspace.dataset.application"), principalId: "principal.synthetic"};
const command = () => ({sourceArtifactIds: ["source.1"], recipe: {
  normalization: {targetFormat: "markdown" as const},
  chunking: {strategy: "character" as const, chunkSize: 500, chunkOverlap: 0},
  task: {taskType: "llm-instruction" as const, textInputMode: "generate" as const},
  generation: {mode: "qa" as const, model: {provider: "transformers" as const, modelId: "synthetic/model"}}},
  split: {trainRatio: 0.8, testRatio: 0.2}, output: {format: "jsonl" as const, destinations: {local: {enabled: true}}}});
const row = JSON.stringify({instruction: "When does the library close?", input: "", output: "At 6 PM.", sourceArtifactId: "source.1"}) + "\n";
async function exists(path: string) {try {await stat(path); return true;} catch (e: any) {if (e.code === "ENOENT") return false; throw e;}}

/** Tiny real staging and artifact IO; no worker, provider, model or timer is started. */
async function fixture(t: TestContext, options: {versioning?: boolean} = {}) {
  const parent = await mkdtemp(join(tmpdir(), "original-dataset-application-")), identity = await stat(parent), canonical = await realpath(parent);
  const prior = {TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR};
  process.env.TEMP = process.env.TMP = process.env.TMPDIR = parent;
  const reconciler = new OwnedTaskReconcilerService({setTimeout: (() => ({unref() {}})) as any, clearTimeout: (() => {}) as any});
  let allowed = true, current = true, native = false, request: StartRuntimeTaskRequest | undefined;
  let witness: OriginalDatasetSettlementWitness | undefined, terminal: RuntimeTaskRecord["status"] = "succeeded";
  let reviewData: any;
  let starts = 0, reads = 0, cancels = 0, prepares = 0, refreshes = 0, activated = 0, retrieved = 0, powerStarted = 0, powerCompleted = 0;
  let hook: ((kind: string) => Promise<void> | void) | undefined;
  const input = Buffer.from("The city library closes at 6 PM."), descriptor = {key: "source.1", mediaType: "text/markdown", metadata: {originalName: "source.md"}};
  const saved = new Map<string, {descriptor: any; content: Uint8Array}>();
  const gates: Array<ReturnType<typeof deferred>> = [];
  t.signal.addEventListener("abort", () => {for (const gate of gates) gate.release();}, {once: true});
  const requestId = "dataset.application.original";
  const root = () => (request!.payload as any).runtime.runtimeWorkingDirectory as string;
  const cap: PreparedRuntimeDatasetTask = {
    async start() {assert.equal(this, cap); starts++; await hook?.("start"); await writeFile(join(root(), "d.jsonl"), row);
      return {requestId, status: "running"};},
    async read() {assert.equal(this, cap); reads++; await hook?.("read"); return {requestId, workspaceId: context.workspaceId,
      taskType: TaskType.DATASET_PREPARATION, status: terminal, concurrencyClass: "cpu-heavy", data: reviewData ?? {outputs: [
        {name: "d", role: "dataset", outputHandle: "d.jsonl", mediaType: "application/x-ndjson"}],
      summary: {sourceDocumentCount: 1, normalizedDocumentCount: 1, skippedDocumentCount: 0, chunkCount: 1,
        generatedExampleCount: 1, datasetRowCount: 1, trainRowCount: 1, testRowCount: 0}}};},
    async cancel() {assert.equal(this, cap); cancels++; await hook?.("cancel"); return {requestId, cancelled: true, status: "cancelled"};},
    async refreshSettlement() {assert.equal(this, cap); refreshes++; await hook?.("refresh"); return native;},
    isSettled() {assert.equal(this, cap); return native;}, releaseUnused() {assert.equal(this, cap); return starts === 0;},
  };
  const generic = async (): Promise<never> => {throw new Error("Unexpected generic task access.");};
  const registry: RuntimeTaskRegistryPort = {startTask: generic, getTaskStatus: generic, cancelTask: generic, listTasks: generic,
    async prepareDatasetTask(value) {assert.equal(this, registry); prepares++; request = value; await hook?.("prepare"); return cap;}};
  const storage: ArtifactObjectStoragePort = {async retrieveArtifact(value) {retrieved++; await hook?.("retrieve"); return {ok: true, value: saved.get(value.key) ?? {descriptor, content: input}} as any;},
    async storeArtifact(value) {await hook?.("store"); assert.ok(value.descriptor.key);
      const descriptor = {...value.descriptor, key: value.descriptor.key};
      saved.set(descriptor.key, {descriptor, content: new Uint8Array(value.content as Uint8Array)});
      return {ok: true, value: descriptor};},
    async hasArtifact(value) {await hook?.("has"); return {ok: true, value: {exists: saved.has(value.key)}};},
    async deleteArtifact(value) {saved.delete(value.key); return {ok: true, value: {deleted: true}};}};
  const versions = createStructuredDatasetVersionRepository(createInMemoryStructuredDocumentStore()), hasher = createSha256DatasetVersionHasher();
  const useCase = new PrepareTrainingDatasetFromArtifactsUseCase({taskReconciler: reconciler, runtimeTaskRegistry: registry,
    originalDatasetPreparation: {createId: () => requestId, async prepareAdmission(value, actor) {
      await hook?.("admit"); assert.ok(Object.isFrozen(value)); assert.equal(actor.principalId, context.principalId);
      return {assertCurrent() {if (!current) throw new Error("Synthetic owner retired.");},
        async assertAllowed() {await hook?.("allowed"); if (!allowed) throw new Error("Synthetic private policy detail.");}};
    }, retainSettlement(value) {witness = value; return true;}},
    runtimeCapabilityGuard: {async requireCapabilityReady() {activated++; await hook?.("activate"); return {capabilityId: "dataset-preparation", status: "ready"};}},
    datasetQualityPolicyProvider: createDefaultDatasetQualityPolicyProvider(),
    storageBindings: {async readArtifactStorageBindings() {await hook?.("binding"); return {ok: true, value: {bindings: [
      {workspaceId: context.workspaceId, artifactId: "source.1", role: "primary", backing: {kind: "artifact-object", provider: "local-filesystem", locator: "source.1"}}]}} as any;},
      async upsertArtifactStorageBinding() {throw new Error("Unexpected source localization.");},
      async deleteArtifactStorageBindings() {throw new Error("Unexpected source binding deletion.");}},
    storage,
    ...(options.versioning ? {datasetVersioning: {hasher, finalizer: new DatasetVersionFinalizationService({repository: versions, artifacts: storage, hasher})}} : {}),
    artifactCatalog: {async readArtifactCatalogRecord() {await hook?.("catalog"); return {ok: true, value: {record: {
      workspaceId: context.workspaceId, storageKey: "source.1", mediaType: "text/markdown", originalName: "source.md"}}} as any;}} as any,
    taskPowerLifecycle: {async startTask() {powerStarted++;}, async completeTask() {powerCompleted++;}},
  });
  t.after(async () => {
    for (const gate of gates) gate.release(); reconciler.stopObservation();
    native = true;
    try {await reconciler.settleAfterRuntimeStop(["python"]);} catch { /* Test failures preserve assertions; only the exact fixture tree is removed below. */ }
    for (const [name, value] of Object.entries(prior)) {if (value === undefined) delete process.env[name]; else process.env[name] = value;}
    assert.equal(await realpath(parent), canonical); const found = await stat(parent); assert.equal(found.dev, identity.dev); assert.equal(found.ino, identity.ino);
    if (request) {const child = relative(parent, root()); assert.ok(child && !isAbsolute(child) && child !== ".." && !child.startsWith("..\\") && !child.startsWith("../"));}
    await rm(parent, {recursive: true, force: true});
  });
  return {useCase, reconciler, registry, cap, parent, root, input, descriptor, saved, versions, requestId, request: () => request!, witness: () => witness!,
    start: (value: PrepareTrainingDatasetFromArtifactsCommand = command(), actor = {...context}) => useCase.startPrepareTrainingDataset(value, actor),
    read: (actor = {...context}) => useCase.readPrepareTrainingDataset(requestId, actor),
    cancel: (actor = {...context}) => useCase.cancelPrepareTrainingDataset(requestId, actor),
    finish() {native = true;}, deny() {allowed = false;}, allow() {allowed = true;}, retire() {current = false;},
    terminal(value: typeof terminal) {terminal = value;}, hook(value: typeof hook) {hook = value;},
    gate() {const gate = deferred(); gates.push(gate); return gate;},
    async finishForReview() {
      const reportFingerprint = "a".repeat(64), payload = request!.payload as any;
      const qualityReport = {schemaVersion: "1", status: "ready", reportFingerprint, policy: payload.quality.effectivePolicy,
        mapping: {taskType: "llm-instruction", status: "complete", mappedFields: ["instruction", "output"], missingRequiredFields: []},
        fields: [], distributions: {sources: [{label: "source.1", count: 1}]}, counts: {inputRows: 1, acceptedRows: 1, quarantinedRows: 0},
        reasonCounts: {}, samples: [], reviewRequired: true, approvalAllowed: true};
      const outputs = ["dataset", "train", "report", "review"].map(role => ({name: "synthetic-" + role, role,
        outputHandle: role + (role === "report" ? ".json" : ".jsonl"), mediaType: role === "report" ? "application/json" : "application/x-ndjson",
        ...(role === "review" ? {metadata: {rowCount: 1, reportFingerprint}} : {})}));
      for (const output of outputs) await writeFile(join(root(), output.outputHandle), output.role === "report" ? JSON.stringify(qualityReport) : row);
      reviewData = {outputs, qualityReport, summary: {sourceDocumentCount: 1, normalizedDocumentCount: 1, skippedDocumentCount: 0,
        chunkCount: 1, generatedExampleCount: 1, datasetRowCount: 1, trainRowCount: 1, validationRowCount: 0, testRowCount: 0,
        acceptedRowCount: 1, quarantinedRowCount: 0}};
      native = true;
    },
    facts: () => ({starts, reads, cancels, prepares, refreshes, activated, retrieved, powerStarted, powerCompleted})};
}

test("original Dataset application waits for execution and real staging cleanup before releasing the lane", async t => {
  const f = await fixture(t); assert.equal((await f.start()).ok, true); const root = f.root();
  const pending = await f.read(); assert.equal(pending.ok, true); if (pending.ok) {assert.equal(pending.value.status, "running"); assert.equal("result" in pending.value, false); assert.equal("data" in pending.value, false);}
  assert.equal(await exists(root), true); assert.equal(f.saved.size, 0); assert.equal(f.facts().powerCompleted, 0);
  assert.equal(f.witness().isSettled(), false); assert.equal(f.reconciler.status.pending, 1);
  f.finish(); await f.reconciler.reconcileNow();
  assert.equal(f.reconciler.status.pending, 0); assert.equal(f.witness().isSettled(), true); assert.equal(await exists(root), false);
  assert.equal(f.saved.size, 1); assert.equal(Buffer.from([...f.saved.values()][0].content).toString(), row);
  const result = await f.read(); assert.equal(result.ok, true); if (result.ok) assert.equal(result.value.status, "succeeded");
  assert.equal(f.facts().reads, 1); assert.equal(f.facts().starts, 1); assert.equal(f.facts().prepares, 1);
});

test("Dataset cancellation acknowledgement does not release power, data or staging before physical exit", async t => {
  const f = await fixture(t); f.terminal("running"); assert.equal((await f.start()).ok, true);
  const cancel = await f.cancel(); assert.equal(cancel.ok, true); if (cancel.ok) {assert.equal(cancel.value.status, "running"); assert.equal(cancel.value.cancelled, false);}
  assert.equal(f.facts().powerCompleted, 0); assert.equal(await exists(f.root()), true); assert.equal(f.witness().isSettled(), false);
  f.terminal("cancelled"); f.finish(); await f.reconciler.reconcileNow();
  assert.equal(await exists(f.root()), false); assert.equal(f.saved.size, 0); assert.equal(f.reconciler.status.pending, 0);
});

test("Dataset start detaches actor, recipe and source bytes across actual asynchronous source reads", async t => {
  const f = await fixture(t), held = f.gate(), entered = f.gate(), raw = command(), actor = {...context};
  f.hook(async kind => {if (kind === "admit") {entered.release(); await held.promise;} if (kind === "catalog") {f.input.fill(0); f.descriptor.mediaType = "application/pdf";}});
  const start = f.start(raw, actor); await entered.promise;
  actor.workspaceId = createWorkspaceId("workspace.other"); actor.principalId = "principal.other";
  raw.sourceArtifactIds[0] = "source.other"; raw.recipe.generation.model.modelId = "other/model";
  held.release(); assert.equal((await start).ok, true);
  const payload = f.request().payload as any; assert.equal(payload.recipe.generation.model.modelId, "synthetic/model");
  assert.equal(payload.sourceInputs[0].artifactId, "source.1"); assert.equal(payload.sourceInputs[0].mediaType, "text/markdown");
  assert.equal((await readFile(payload.sourceInputs[0].localPath)).toString(), "The city library closes at 6 PM.");
  assert.equal((await f.read(actor)).ok, false); assert.equal(f.facts().reads, 0);
});

test("original Dataset early policy denial performs no warming, source IO or runtime work", async t => {
  const f = await fixture(t); f.deny(); const result = await f.start(); assert.equal(result.ok, false);
  assert.deepEqual(f.facts(), {starts: 0, reads: 0, cancels: 0, prepares: 0, refreshes: 0, activated: 0, retrieved: 0, powerStarted: 0, powerCompleted: 0});
  assert.deepEqual(await readdir(f.parent), []); assert.equal(f.reconciler.status.pending, 0);
});

test("withdrawn Dataset source policy denies the next effect and cleans the genuinely unused stage", async t => {
  const f = await fixture(t); f.hook(kind => {if (kind === "retrieve") f.deny();});
  const result = await f.start(); assert.equal(result.ok, false); assert.equal(f.facts().starts, 0); assert.equal(f.facts().prepares, 0);
  assert.deepEqual(await readdir(f.parent), []); assert.equal(f.witness().isSettled(), true); assert.equal(f.reconciler.status.pending, 0);
});

test("lost Dataset start acknowledgement keeps original files and private controls until physical cleanup", async t => {
  const f = await fixture(t); f.hook(kind => {if (kind === "start") throw new Error("Synthetic lost private ACK.");});
  const result = await f.start(); assert.equal(result.ok, false); assert.equal(await exists(f.root()), true);
  assert.equal(f.reconciler.status.pending, 1); assert.equal(f.witness().isSettled(), false);
  await f.reconciler.reconcileNow(); assert.equal(await exists(f.root()), true); assert.equal(f.facts().starts, 1);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(await exists(f.root()), false); assert.equal(f.witness().isSettled(), true);
  assert.equal(f.reconciler.status.pending, 0); assert.equal(f.saved.size, 0); assert.equal(f.facts().starts, 1);
});

test("pending original Dataset start and read frames cannot settle the cached witness", async t => {
  const f = await fixture(t), held = f.gate(), entered = f.gate();
  f.hook(async kind => {if (kind === "start") {entered.release(); await held.promise;}});
  const start = f.start(); await entered.promise; f.finish(); await f.reconciler.reconcileNow();
  assert.equal(f.witness().isSettled(), false); assert.equal(await exists(f.root()), true); held.release(); assert.equal((await start).ok, true);
  const reading = f.gate(), readEntered = f.gate(); f.hook(async kind => {if (kind === "read") {readEntered.release(); await reading.promise;}});
  const result = f.read(); await readEntered.promise; assert.equal(f.witness().isSettled(), false);
  assert.equal(await exists(f.root()), true); reading.release(); assert.equal((await result).ok, true);
  assert.equal(f.witness().isSettled(), true); await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
});

test("wrong Dataset actor cannot read, cancel or approve an original operation", async t => {
  const f = await fixture(t); assert.equal((await f.start()).ok, true); const foreign = {...context, principalId: "principal.other"};
  assert.equal((await f.read(foreign)).ok, false); assert.equal((await f.cancel(foreign)).ok, false);
  assert.equal((await f.useCase.approvePreparedTrainingDataset({requestId: f.requestId, reportFingerprint: "a".repeat(64)}, foreign)).ok, false);
  assert.equal(f.facts().reads, 0); assert.equal(f.facts().cancels, 0); assert.equal(f.saved.size, 0);
});

test("original Dataset cleanup failure retains the lane and retries cleanup without rematerializing", async t => {
  const f = await fixture(t); assert.equal((await f.start()).ok, true); f.finish(); const root = f.root();
  const originalRm = fs.promises.rm; let failed = false;
  t.mock.method(fs.promises, "rm", async (path: any, options: any) => {
    if (path === root && !failed) {failed = true; throw new Error("Synthetic cleanup IO failure.");}
    return originalRm(path, options);
  }); syncBuiltinESMExports();
  t.after(() => {t.mock.restoreAll(); syncBuiltinESMExports();});
  await f.reconciler.reconcileNow(); assert.equal(failed, true); assert.equal(f.saved.size, 1);
  assert.equal(f.reconciler.status.pending, 1); assert.equal(f.witness().isSettled(), false); assert.equal(await exists(root), true);
  await f.reconciler.reconcileNow(); assert.equal(f.saved.size, 1); assert.equal(f.facts().reads, 1);
  assert.equal(f.reconciler.status.pending, 0); assert.equal(f.witness().isSettled(), true); assert.equal(await exists(root), false);
});

test("Dataset shutdown waits for a pending original cancellation before cleaning its staging", async t => {
  const f = await fixture(t); f.terminal("running"); assert.equal((await f.start()).ok, true);
  const entered = f.gate(), held = f.gate(); f.hook(async kind => {if (kind === "cancel") {entered.release(); await held.promise;}});
  const cancellation = f.cancel(); await entered.promise; f.finish(); const reconciliation = f.reconciler.reconcileNow();
  assert.equal(f.witness().isSettled(), false); assert.equal(await exists(f.root()), true);
  held.release(); assert.equal((await cancellation).ok, true); assert.equal(await exists(f.root()), false);
  await reconciliation; assert.equal(f.reconciler.status.pending, 0);
});

test("Dataset missing original capability is unissued and retires its own staging", async t => {
  const f = await fixture(t); f.registry.prepareDatasetTask = async () => undefined;
  assert.equal((await f.start()).ok, false); assert.equal(f.facts().starts, 0);
  assert.equal(f.witness().isSettled(), true); assert.equal(f.reconciler.status.pending, 0); assert.deepEqual(await readdir(f.parent), []);
});

test("unknown Dataset preparation retains staging until the trusted original runtime stop", async t => {
  const f = await fixture(t); f.hook(kind => {if (kind === "prepare") throw new Error("Synthetic lost preparation reply.");});
  assert.equal((await f.start()).ok, false); assert.equal(f.facts().starts, 0); assert.equal(await exists(f.root()), true);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(f.witness().isSettled(), false); assert.equal(await exists(f.root()), true);
  await f.reconciler.settleAfterRuntimeStop(["image"]); assert.equal(await exists(f.root()), true);
  await f.reconciler.settleAfterRuntimeStop(["python"]); assert.equal(await exists(f.root()), false);
  assert.equal(f.witness().isSettled(), true); assert.equal(f.reconciler.status.pending, 0);
});

test("Dataset policy withdrawal during an output store withholds its reply and permits only cleanup", async t => {
  const f = await fixture(t); assert.equal((await f.start()).ok, true); f.finish();
  f.hook(kind => {if (kind === "store") f.deny();}); const result = await f.read();
  assert.equal(result.ok, false); assert.equal(JSON.stringify(result).includes("private"), false);
  assert.equal(f.saved.size, 1); assert.equal(await exists(f.root()), false); assert.equal(f.witness().isSettled(), true);
  const before = f.facts(); for (let n = 0; n < 5; n++) assert.equal(f.witness().isSettled(), true); assert.deepEqual(f.facts(), before);
  f.allow(); const restored = await f.read(); assert.equal(restored.ok, true); assert.equal(f.saved.size, 1);
});

test("Dataset retired source admission prevents runtime preparation and keeps private errors out of results", async t => {
  const f = await fixture(t); f.hook(kind => {if (kind === "catalog") f.retire();});
  const result = await f.start(); assert.equal(result.ok, false); assert.equal(f.facts().prepares, 0);
  assert.equal(JSON.stringify(result).includes("Synthetic owner"), false); assert.equal(f.witness().isSettled(), true);
  assert.equal(f.reconciler.status.pending, 0); assert.deepEqual(await readdir(f.parent), []);
});

test("Dataset duplicate IDs cannot adopt an existing operation or re-enter the original runtime", async t => {
  const f = await fixture(t); assert.equal((await f.start()).ok, true);
  const witness = f.witness(); assert.equal((await f.start()).ok, false);
  assert.equal(f.witness(), witness); assert.equal(witness.isSettled(), false); assert.equal(f.facts().starts, 1);
  assert.equal(f.reconciler.status.pending, 1); assert.equal(await exists(f.root()), true);
});

test("Dataset terminal failure requires physical exit and never materializes an output", async t => {
  const f = await fixture(t); f.terminal("failed"); assert.equal((await f.start()).ok, true);
  assert.equal((await f.read()).ok, true); assert.equal(await exists(f.root()), true); assert.equal(f.saved.size, 0);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(await exists(f.root()), false);
  assert.equal(f.saved.size, 0); assert.equal(f.witness().isSettled(), true); assert.equal(f.reconciler.status.pending, 0);
});

test("withdrawn Dataset result permission withholds publication; trusted owner shutdown still cleans its stage", async t => {
  const f = await fixture(t); assert.equal((await f.start()).ok, true); f.deny(); f.finish();
  await f.reconciler.reconcileNow(); assert.equal(f.saved.size, 0); assert.equal(f.witness().isSettled(), false);
  assert.equal((await f.read()).ok, false); assert.equal((await f.cancel()).ok, false); assert.equal(f.facts().reads, 0);
  await f.reconciler.settleAfterRuntimeStop(["python"]); assert.equal(f.saved.size, 0);
  assert.equal(await exists(f.root()), false); assert.equal(f.witness().isSettled(), true); assert.equal(f.reconciler.status.pending, 0);
});

const qualityCommand = (): PrepareTrainingDatasetFromArtifactsCommand => ({...command(),
  quality: {policy: {preset: "recommended"}, reviewRequired: true}});
const approval = (requestId: string) => ({requestId, reportFingerprint: "a".repeat(64)});

test("original Dataset retains its review stage until an exact separately allowed Save", async t => {
  const f = await fixture(t); assert.equal((await f.start(qualityCommand())).ok, true); await f.finishForReview();
  const result = await f.read(); assert.equal(result.ok, true, JSON.stringify(result)); if (result.ok) assert.equal(result.value.status, "review-required");
  assert.equal(f.witness().isSettled(), false); assert.equal(await exists(f.root()), true);
  const before = f.saved.size;
  assert.equal((await f.useCase.approvePreparedTrainingDataset({...approval(f.requestId), reportFingerprint: "b".repeat(64)}, context)).ok, false);
  f.deny(); assert.equal((await f.useCase.approvePreparedTrainingDataset(approval(f.requestId), context)).ok, false);
  assert.equal(f.saved.size, before); assert.equal(await exists(f.root()), true);
  f.allow(); const saved = await f.useCase.approvePreparedTrainingDataset(approval(f.requestId), context);
  assert.equal(saved.ok, true, JSON.stringify(saved)); assert.equal(f.witness().isSettled(), true); assert.equal(await exists(f.root()), false);
  const count = f.saved.size; assert.equal((await f.useCase.approvePreparedTrainingDataset(approval(f.requestId), context)).ok, true);
  assert.equal(f.saved.size, count); await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
});

test("original Dataset review cancellation discards evidence and closes only its own stage", async t => {
  const f = await fixture(t); assert.equal((await f.start(qualityCommand())).ok, true); await f.finishForReview();
  assert.equal((await f.read()).ok, true); assert.ok(f.saved.size > 0);
  assert.equal((await f.cancel()).ok, true); assert.equal(f.saved.size, 0); assert.equal(await exists(f.root()), false);
  assert.equal(f.witness().isSettled(), true); await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
});

for (const withdraw of [false, true]) test(`original Dataset review page detaches its input and ${withdraw ? "denies withdrawn" : "preserves original"} permission`, async t => {
  const f = await fixture(t); assert.equal((await f.start(qualityCommand())).ok, true); await f.finishForReview();
  assert.equal((await f.read()).ok, true);
  const input = {...approval(f.requestId), lineId: "ready" as const, page: 0}, actor = {...context};
  const entered = f.gate(), held = f.gate(); f.hook(async kind => {if (kind === "retrieve") {entered.release(); await held.promise;}});
  const reading = f.useCase.readPreparedDatasetQualityReviewPage(input, actor); await entered.promise;
  input.page = 999; input.reportFingerprint = "b".repeat(64); actor.principalId = "principal.other";
  if (withdraw) f.deny(); held.release(); const result = await reading;
  assert.equal(result.ok, !withdraw, JSON.stringify(result));
  if (result.ok) {assert.equal(result.value.page, 0); assert.equal(result.value.rows[0].values.output, "At 6 PM.");}
  else assert.equal(JSON.stringify(result).includes("At 6 PM"), false);
  assert.equal(f.witness().isSettled(), false); assert.equal(await exists(f.root()), true);
});

test("saved Dataset keeps its original admission after a later Start is rejected", async t => {
  const f = await fixture(t); assert.equal((await f.start()).ok, true); f.finish(); assert.equal((await f.read()).ok, true);
  assert.equal(f.witness().isSettled(), true); f.deny(); assert.equal((await f.read()).ok, false);
  assert.equal((await f.start()).ok, false); assert.equal((await f.read()).ok, false, "A later Start cannot remove a saved result's policy.");
  f.allow(); assert.equal((await f.read()).ok, true); assert.equal(f.facts().starts, 1);
});

test("Dataset version finalization cannot start after permission withdrawal during output storage", async t => {
  const f = await fixture(t, {versioning: true}); assert.equal((await f.start()).ok, true); f.finish();
  let stores = 0, versionReads = 0;
  f.hook(kind => {if (kind === "store") {stores++; f.deny();} if (kind === "has") versionReads++;});
  assert.equal((await f.read()).ok, false); assert.equal((await f.versions.listVersions(context.workspaceId)).length, 0);
  assert.equal(stores, 1); assert.equal(versionReads, 0); assert.equal(await exists(f.root()), false);
});

for (const review of [false, true]) test(`original Dataset saves one immutable version ${review ? "after quality review" : "without required review"}`, async t => {
  const f = await fixture(t, {versioning: true}); assert.equal((await f.start(review ? qualityCommand() : command())).ok, true);
  if (review) await f.finishForReview(); else f.finish();
  const read = await f.read(); assert.equal(read.ok, true, JSON.stringify(read));
  const saved = review ? await f.useCase.approvePreparedTrainingDataset(approval(f.requestId), context) : read;
  assert.equal(saved.ok, true, JSON.stringify(saved)); if (saved.ok) assert.equal(saved.value.status, "succeeded");
  const versions = await f.versions.listVersions(context.workspaceId); assert.equal(versions.length, 1);
  for (const artifact of versions[0].artifacts) assert.ok(f.saved.has(artifact.artifactKey));
  assert.equal((await f.read()).ok, true); assert.equal((await f.versions.listVersions(context.workspaceId)).length, 1);
  assert.equal(f.witness().isSettled(), true); assert.equal(await exists(f.root()), false);
});

test("Dataset Save cannot finalize a version after withdrawal during its final output write", async t => {
  const f = await fixture(t, {versioning: true}); assert.equal((await f.start(qualityCommand())).ok, true); await f.finishForReview();
  assert.equal((await f.read()).ok, true); let stores = 0;
  f.hook(kind => {if (kind === "store" && ++stores === 2) f.deny();});
  assert.equal((await f.useCase.approvePreparedTrainingDataset(approval(f.requestId), context)).ok, false);
  assert.equal(stores, 2); assert.equal((await f.versions.listVersions(context.workspaceId)).length, 0);
});

test("Dataset reply withdrawal after version commit does not delete referenced artifact bytes", async t => {
  const f = await fixture(t, {versioning: true}); assert.equal((await f.start()).ok, true); f.finish();
  const commit = f.versions.createVersion.bind(f.versions); let commits = 0;
  f.versions.createVersion = async version => {commits++; const saved = await commit(version); f.deny(); return saved;};
  assert.equal((await f.read()).ok, false); const versions = await f.versions.listVersions(context.workspaceId);
  assert.equal(commits, 1); assert.equal(versions.length, 1);
  for (const artifact of versions[0].artifacts) assert.ok(f.saved.has(artifact.artifactKey));
  assert.equal(await exists(f.root()), false); assert.equal((await f.read()).ok, false);
});
