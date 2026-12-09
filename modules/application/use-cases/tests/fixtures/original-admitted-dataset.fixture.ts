import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {mkdir, mkdtemp, readFile, realpath, rm, stat} from "node:fs/promises";
import {join, resolve} from "node:path";
import type {TestContext} from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {TaskType, type RuntimeTaskRecord, type StartRuntimeTaskRequest} from "../../../../contracts/runtime";
import type {LocalDatasetPreparationAdmission, RuntimeTaskRegistryPort} from "../../../ports/runtime";
import {OwnedTaskReconcilerService} from "../../../services/runtime/owned-task-reconciler.service";
import {createDefaultDatasetQualityPolicyProvider} from "../../../services/dataset-preparation/default-dataset-quality-policy-provider.service";
import {PrepareTrainingDatasetFromArtifactsUseCase, type PrepareTrainingDatasetFromArtifactsCommand} from "../../prepare-training-dataset-from-artifacts.use-case";

export const deferredDataset = () => {let release!: () => void; const promise = new Promise<void>(resolve => {release = resolve;}); return {promise, release};};

/** Actual application + local source staging; native capabilities are inert and
 * controlled. This fixture grants no worker, model or host qualification. */
export async function originalAdmittedDatasetFixture(t: TestContext, options: {externalAdmission?: boolean; allowLegacy?: boolean; beforeCleanup?: () => Promise<void>} = {}) {
  const parent = resolve(".local-codex/t"); await mkdir(parent, {recursive: true});
  const directory = await realpath(await mkdtemp(join(parent, "original-provided-"))), identity = await stat(directory);
  const previous = {TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR};
  process.env.TEMP = process.env.TMP = process.env.TMPDIR = directory;
  const context = {organizationId: createOrganizationId("org.provided"), principalId: "synthetic.operator", workspaceId: createWorkspaceId("workspace.provided")};
  const source = Buffer.from("question,answer\nWhere is Help?,Open Help.\nHow do I save?,Use Save.\n");
  const sha = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}` as const;
  const calls = {prepare: 0, start: 0, read: 0, cancel: 0, refresh: 0, cache: 0, issue: 0, bytes: 0, warming: 0};
  const state = {allowed: true, physical: false, corrupt: false, terminal: false,
    issue: "issued" as "issued" | "denied" | "unconfirmed",
    startWait: undefined as ReturnType<typeof deferredDataset> | undefined,
    readWait: undefined as ReturnType<typeof deferredDataset> | undefined,
    cancelWait: undefined as ReturnType<typeof deferredDataset> | undefined,
    withdrawOnStart: false};
  const reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  let captured: StartRuntimeTaskRequest | undefined;
  const admission: LocalDatasetPreparationAdmission = {taskId: randomUUID(), sources: [{artifactId: "source.one", storageKey: "source.one",
    mediaType: "text/csv", format: "csv", sizeBytes: source.length, digest: sha(source)}],
    isCurrent() {assert.equal(this, admission); return state.allowed;},
    async stillAllowed() {assert.equal(this, admission); return state.allowed;},
    async issue() {assert.equal(this, admission); calls.issue++; return state.issue;}};
  const taskId = () => options.externalAdmission ? captured!.requestId! : admission.taskId;
  const taskRecord = (): RuntimeTaskRecord => ({requestId: taskId(), workspaceId: context.workspaceId,
    taskType: TaskType.DATASET_PREPARATION, status: state.terminal ? "failed" : "running", concurrencyClass: "cpu-heavy", data: {},
    ...(state.terminal ? {error: {message: "Synthetic task failure."}} : {})} as RuntimeTaskRecord);
  const verifyInput = async (request: StartRuntimeTaskRequest) => {
    captured = request; if (!options.externalAdmission) assert.equal(request.requestId, admission.taskId);
    assert.equal(request.taskType, TaskType.DATASET_PREPARATION);
    const payload = request.payload as {recipe: {task: {textInputMode: string}; generation?: unknown}; sourceInputs: {localPath: string}[]};
    assert.equal(payload.recipe.task.textInputMode, "provided"); assert.equal(payload.recipe.generation, undefined);
    assert.deepEqual(await readFile(payload.sourceInputs[0].localPath), source);
  };
  const performStart = async () => {
    calls.start++; if (!options.externalAdmission) assert.equal(calls.issue, 1);
    await state.startWait?.promise; if (state.withdrawOnStart) state.allowed = false;
    return {requestId: taskId(), status: "queued" as const};
  };
  const registry: RuntimeTaskRegistryPort = {
    async startTask(request) {if (!options.allowLegacy) assert.fail("No ordinary Start fallback."); await verifyInput(request); return performStart();},
    async getTaskStatus() {if (!options.allowLegacy) assert.fail("No ordinary status adoption."); calls.read++; return taskRecord();},
    async cancelTask() {assert.fail("No ordinary cancel fallback.");},
    async listTasks() {assert.fail("No discovery.");},
    async prepareDatasetTask(request) {
      assert.equal(this, registry); calls.prepare++; await verifyInput(request);
      let entered = false;
      const cap = Object.freeze({async start() {
        assert.equal(this, cap); assert.equal(entered, false); entered = true; return performStart();
      }, async read() {
        assert.equal(this, cap); calls.read++; await state.readWait?.promise;
        return taskRecord();
      }, async cancel() {
        assert.equal(this, cap); calls.cancel++; await state.cancelWait?.promise;
        return {requestId: taskId(), cancelled: true, status: "cancelled" as const};
      }, isSettled() {assert.equal(this, cap); calls.cache++; return state.physical;},
      async refreshSettlement() {assert.equal(this, cap); calls.refresh++; return state.physical;},
      releaseUnused() {assert.equal(this, cap); return !entered;}});
      return cap;
    },
  };
  const useCase = new PrepareTrainingDatasetFromArtifactsUseCase({runtimeTaskRegistry: registry, taskReconciler: reconciler,
    storageBindings: {async readArtifactStorageBindings() {return {ok: true, value: {bindings: [{workspaceId: context.workspaceId,
      artifactId: "source.one", role: "primary", backing: {kind: "artifact-object", provider: "local-filesystem", locator: "source.one"}}]}} as never;},
      async upsertArtifactStorageBinding() {assert.fail("No binding write.");}, async deleteArtifactStorageBindings() {assert.fail("No binding deletion.");}},
    storage: {async retrieveArtifact() {calls.bytes++; return {ok: true, value: {descriptor: {key: "source.one", mediaType: "text/csv",
      metadata: {originalName: "source.csv"}}, content: state.corrupt ? Buffer.from("changed") : source}} as never;},
      async storeArtifact() {assert.fail("Separate Save only.");}, async deleteArtifact() {assert.fail("No source deletion.");},
      async hasArtifact() {assert.fail("No source discovery.");}},
    artifactCatalog: {async readArtifactCatalogRecord() {return {ok: true, value: {record: {workspaceId: context.workspaceId,
      storageKey: "source.one", mediaType: "text/csv", originalName: "source.csv"}}} as never;}} as never,
    taskPowerLifecycle: {async startTask() {}, async completeTask() {}},
    sourceIntegrityHasher: {digest(bytes) {return sha(bytes);}}, datasetQualityPolicyProvider: createDefaultDatasetQualityPolicyProvider(),
    runtimeCapabilityGuard: {async requireCapabilityReady() {calls.warming++; if (!options.externalAdmission) assert.equal(calls.issue, 1);
      return {capabilityId: "dataset-preparation", status: "ready"} as const;}},
  });
  const command = (): PrepareTrainingDatasetFromArtifactsCommand => ({sourceArtifactIds: ["source.one"],
    recipe: {task: {taskType: "llm-instruction", textInputMode: "provided", promptStyle: "instruction-response",
      providedRowMapping: {instructionColumn: "question", outputColumn: "answer"}, sourceContextPolicy: "omit"}},
    split: {trainRatio: 0.8, validationRatio: 0.1, testRatio: 0.1, seed: 42, shuffle: true},
    output: {format: "jsonl", destinations: {local: {enabled: true}}},
    quality: {policy: {preset: "recommended", maxRowsPerSource: 1000}, reviewRequired: true}});
  t.after(async () => {
    state.startWait?.release(); state.readWait?.release(); state.cancelWait?.release();
    await new Promise<void>(resolve => setImmediate(resolve)); reconciler.stopObservation();
    await reconciler.settleAfterRuntimeStop(["python"]); await options.beforeCleanup?.();
    for (const [key, value] of Object.entries(previous)) {if (value === undefined) delete process.env[key]; else process.env[key] = value;}
    assert.equal(await realpath(directory), directory); assert.ok(directory.startsWith(parent + "\\") || directory.startsWith(parent + "/"));
    const current = await stat(directory); assert.equal(current.ino, identity.ino); assert.equal(current.dev, identity.dev);
    await rm(directory, {recursive: true, force: true});
  });
  return {useCase, command, context, admission, registry, reconciler, directory, calls, state, sourceDigest: sha(source), sourceSizeBytes: source.length, captured: () => captured,
    async finish() {state.physical = true; state.terminal = true; reconciler.stopObservation(); await reconciler.reconcileNow();}};
}
