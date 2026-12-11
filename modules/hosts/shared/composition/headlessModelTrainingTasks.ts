/** Private original-task controls. No Root, worker or generic task fallback. */
import {isDeepStrictEqual, types} from "node:util";
import {isOriginalNativePromise, observeOriginalHeadlessPromise} from "./originalHeadlessPromise";
import {createHash} from "node:crypto";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {readStructuredOwnedTrainingPlanTask, readStructuredOwnedTrainingPlanTaskByPlan,
  readStructuredOwnedTrainingPlanTaskProposalDigest, readStructuredTrainingPlanTaskLineage} from "../../../adapters/persistence/system-builder/createStructuredHeadlessTrainingPlanTaskStore";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import type {HeadlessAutomationInvocation} from "../../../application/ports/headless-automation";
import type {ApprovedLocalTrainingControl, ApprovedLocalTrainingTask, ApprovedLocalTrainingCompletionReview,
  ApprovedLocalTrainingCandidateReview, TrainingResultVerifiedFiles, ApprovedLocalTrainingSaveRequest,
  ApprovedLocalTrainingSaveSession, ReviewedGeneratedModelControl} from "../../../application/ports/model";
import {isDesktopHeadlessClientId, isHeadlessHostIncarnationId, readHeadlessTrainingTaskRequest,
  readHeadlessTrainingTaskValue, isHeadlessModelRecordId, isHeadlessModelTimestamp,
  readHeadlessTrainingCompletionRequest, readHeadlessTrainingCompletionResult, type HeadlessTrainingCompletionResult,
  readHeadlessModelTrainingSavePlanRequest, type HeadlessTrainingTaskResult,
  type HeadlessTrainingTaskValue, type HeadlessTrainingTaskReadRequest} from "../../../contracts/headless";
import {isWorkspaceId} from "../../../contracts/workspace";
import {isOrganizationId} from "../../../contracts/organization";
import {MODEL_TRAINING_STATUSES, MODEL_TRAINING_METHODS, readModelTrainingExecutionHistory, type ModelTrainingStatus} from "../../../contracts/model";
import {DATASET_PREPARATION_TASK_TYPES} from "../../../contracts/runtime";
import {normalizeDatasetId, normalizeDatasetVersionId, normalizeDatasetVersionDigest} from "../../../contracts/dataset";
import {copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";
import {copyHeadlessModelPlanData} from "./headlessModelDownloadReview";
import {runPreparedHeadlessModelTraining, type RetainedHeadlessTrainingTask, type StartHeadlessModelTraining} from "./headlessModelTrainingExecution";

type Run = Parameters<typeof runPreparedHeadlessModelTraining>[0];
type Selection = RetainedHeadlessTrainingTask["selection"];
export type OriginalTrainingRunOptions = Omit<Run, "retainTask">;
/** Trusted original-task callback, captured by read composition before waits.
 * No factory/setup fallback; its reply still needs independent closed decoding.
 * The original owner can observe existing work and retire its owned lifecycle. */
export type OwnedHeadlessTrainingTaskReader = (query: {readonly scope: HeadlessOperationScope;
  readonly selection: HeadlessTrainingTaskReadRequest["input"]["selection"];
  readonly isCurrent: () => boolean}) => Promise<unknown>;
/** Cache-only unless current-files is explicit; no task observation or fallback. */
export type OwnedHeadlessTrainingCompletionReader = (query: Parameters<OwnedHeadlessTrainingTaskReader>[0] &
  {readonly mode?: "current-files"}) => Promise<unknown>;
export interface OriginalTrainingTaskQuery {
  readonly documents: StructuredDocumentStore;
  readonly hostIncarnationId: string;
  readonly scope: HeadlessOperationScope;
  readonly request: unknown;
  readonly isCurrent: () => boolean;
  readonly authorize: (owner: StructuredDocumentStore, scope: HeadlessOperationScope, action: "read" | "cancel") => Promise<boolean>;
}
/** Internal host result only. This is not a public tool/transport response. */
export type OriginalTrainingCompletionQueryResult = {readonly ok: true; readonly value: ApprovedLocalTrainingCompletionReview} |
  Extract<HeadlessTrainingTaskResult, {ok: false}>;
/** Private current observation. Inventory locators must never cross transport. */
export type OriginalTrainingCandidateQueryResult = {readonly ok: true; readonly value: ApprovedLocalTrainingCandidateReview} |
  Extract<HeadlessTrainingTaskResult, {ok: false}>;
/** Private capability only. Never serialize this result or infer file closure. */
export type OriginalTrainingSaveQueryResult = {readonly ok: true; readonly value: ApprovedLocalTrainingSaveSession} |
  Extract<HeadlessTrainingTaskResult, {ok: false}>;
interface SaveBinding {readonly request: ApprovedLocalTrainingSaveRequest; readonly control: ReviewedGeneratedModelControl;}
interface Slot {
  readonly scope: HeadlessOperationScope;
  readonly selection: Selection;
  readonly binding: Run["prepared"]["binding"];
  readonly request: Run["prepared"]["request"];
  mayHaveStarted: boolean;
  expectedTaskId?: string;
  proposalDigest?: string;
  task?: ApprovedLocalTrainingTask;
  cancellationAttempted: boolean;
  candidateRead?: {pending: boolean; unknown: boolean; original?: Promise<ApprovedLocalTrainingCandidateReview>;
    observation?: Promise<unknown>};
  saveBinding?: {original?: unknown; observation?: unknown; session?: ApprovedLocalTrainingSaveSession};
}
const forbidden = {ok: false, code: "headless.forbidden"} as const;
const unavailable = {ok: false, code: "headless.unavailable"} as const;
const unconfirmed = {ok: false, code: "headless.operation-unconfirmed"} as const;
const failed = () => new Error("The original approved training task is unavailable.");
function need(value: unknown): void {if (value !== true) throw failed();}
function record(raw: unknown, keys: readonly string[]) {if (types.isProxy(raw)) throw failed(); return readStrictPassiveRecord(raw, keys);}
function copy<T>(raw: T): T {return copyBoundedPassiveData(raw) as T;}
function capture<Fn extends (...args: any[]) => any>(owner: object, key: string): Fn {
  need(!!owner && !types.isProxy(owner));
  for (let at: object | null = owner, depth = 0; at && at !== Object.prototype && depth < 8; at = Object.getPrototypeOf(at), depth++) {
    need(!types.isProxy(at)); const descriptor = Object.getOwnPropertyDescriptor(at, key);
    if (!descriptor) continue;
    need("value" in descriptor && typeof descriptor.value === "function" && !types.isProxy(descriptor.value));
    const method = descriptor.value;
    return ((...args: unknown[]) => Reflect.apply(method, owner, args)) as Fn;
  }
  throw failed();
}
function optionalRead(owner: ApprovedLocalTrainingTask, key: "reviewCompletion"): ApprovedLocalTrainingTask["reviewCompletion"];
function optionalRead(owner: ApprovedLocalTrainingTask, key: "reviewCandidate"): ApprovedLocalTrainingTask["reviewCandidate"];
function optionalRead(owner: ApprovedLocalTrainingTask, key: "createSaveSession"): ApprovedLocalTrainingTask["createSaveSession"];
function optionalRead(owner: ApprovedLocalTrainingTask, key: "isSettled"): ApprovedLocalTrainingTask["isSettled"];
function optionalRead(owner: ApprovedLocalTrainingTask, key: "reviewCompletion" | "reviewCandidate" | "createSaveSession" | "isSettled") {
  for (let at: object | null = owner, depth = 0; at && at !== Object.prototype && depth < 8; at = Object.getPrototypeOf(at), depth++) {
    need(!types.isProxy(at));
    if (Object.getOwnPropertyDescriptor(at, key))
      return capture<NonNullable<ApprovedLocalTrainingTask[typeof key]>>(owner, key);
  }
  return undefined;
}
/** Observe only an ordinary native rejection, without invoking supplied hooks.
 * An unsupported return stays retained and can never earn retry/cleanup credit. */
export function observeMalformedOriginalTrainingSaveReturn(value: unknown): unknown {
  return observeOriginalHeadlessPromise(value, () => undefined, () => undefined);
}
function completion(raw: unknown, taskId: string, workspaceId: string, proposalDigest: string): ApprovedLocalTrainingCompletionReview {
  const full = (value: unknown, fields: readonly string[]) => {
    const result = record(value, fields); need(Object.keys(result).length === fields.length); return result;
  };
  const row = record(raw, ["kind", "requestId", "workspaceId", "provenance", "candidate", "comparison", "verification", "registration"]);
  if (row.kind === "not-ready") {need(Object.keys(row).length === 1); return {kind: "not-ready"};}
  need(row.kind === "ready" && Object.keys(row).length === 8 && row.requestId === taskId && row.workspaceId === workspaceId &&
    row.registration === "requires-separate-approval");
  const provenance = full(row.provenance, ["modelRecordId", "modelUpdatedAt", "datasetId", "versionId", "versionDigest", "recipeDigest", "proposalDigest",
    "trainingTask", "method", "trainingInputCount", "validationInputCount", "inputBytes", "recipeBytes"]);
  need(isHeadlessModelRecordId(provenance.modelRecordId) && isHeadlessModelTimestamp(provenance.modelUpdatedAt) &&
    typeof provenance.datasetId === "string" && normalizeDatasetId(provenance.datasetId) === provenance.datasetId &&
    typeof provenance.versionId === "string" && normalizeDatasetVersionId(provenance.versionId) === provenance.versionId &&
    typeof provenance.versionDigest === "string" && normalizeDatasetVersionDigest(provenance.versionDigest) === provenance.versionDigest && provenance.proposalDigest === proposalDigest &&
    typeof provenance.recipeDigest === "string" && /^sha256:[a-f0-9]{64}$/.test(provenance.recipeDigest) &&
    MODEL_TRAINING_METHODS.includes(provenance.method as never) && DATASET_PREPARATION_TASK_TYPES.includes(provenance.trainingTask as never));
  const integer = (value: unknown, minimum: number, maximum: number): value is number => Number.isSafeInteger(value) && (value as number) >= minimum && (value as number) <= maximum;
  need(integer(provenance.trainingInputCount, 1, 16) && integer(provenance.validationInputCount, 0, 16) &&
    provenance.trainingInputCount + provenance.validationInputCount <= 16 && integer(provenance.inputBytes, 1, 256 * 1024 ** 2) &&
    integer(provenance.recipeBytes, 1, 512 * 1024) && provenance.inputBytes + provenance.recipeBytes <= 256 * 1024 ** 2);
  const candidate = full(row.candidate, ["requestedName", "artifactForm", "serializationFormat", "recordedSizeBytes"]);
  need([provenance.modelRecordId, provenance.datasetId, provenance.versionId, candidate.requestedName]
    .every(value => typeof value === "string" && !hasKnownPassiveCredential(value)));
  need(typeof candidate.requestedName === "string" && candidate.requestedName.length > 0 && candidate.requestedName.length <= 200 &&
    !/[\x00-\x1f\x7f]/.test(candidate.requestedName) &&
    [null, "adapter", "merged-model", "full-model", "checkpoint"].includes(candidate.artifactForm as never) &&
    [null, "safetensors", "sharded-safetensors", "adapter-safetensors"].includes(candidate.serializationFormat as never) &&
    (candidate.recordedSizeBytes === null || integer(candidate.recordedSizeBytes, 0, Number.MAX_SAFE_INTEGER)));
  const comparison = record(row.comparison, ["state", "report"]);
  if (comparison.state === "not-recorded") need(Object.keys(comparison).length === 1);
  else {
    need(comparison.state === "recorded" && Object.keys(comparison).length === 2);
    const report = full(comparison.report, ["protocol", "maximumRows", "sampleCount", "baselineLoss", "trainedLoss", "lossDelta", "interpretation"]);
    const loss = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
    need(report.protocol === "fixed-first-32-validation-loss-v1" && report.maximumRows === 32 && integer(report.sampleCount, 1, 32) &&
      loss(report.baselineLoss) && loss(report.trainedLoss) && typeof report.lossDelta === "number" && Number.isFinite(report.lossDelta) &&
      report.lossDelta === report.trainedLoss - report.baselineLoss && report.interpretation === "measurement-only");
  }
  const verification = full(row.verification, ["inputs", "retainedFiles", "runtimeReadiness", "hardware", "outputQuality"]);
  need(verification.inputs === "recorded-not-rechecked" && verification.retainedFiles === "not-checked" && verification.runtimeReadiness === "not-checked" &&
    verification.hardware === "not-recorded" && verification.outputQuality === "not-evaluated");
  return row as unknown as ApprovedLocalTrainingCompletionReview;
}
function scope(raw: unknown): HeadlessOperationScope {
  const value = record(copy(raw), ["organizationId", "principalId", "workspaceId", "registeredClientId"]);
  need(Object.keys(value).length === 4 && isOrganizationId(value.organizationId) && isWorkspaceId(value.workspaceId) &&
    isDesktopHeadlessClientId(value.registeredClientId) && typeof value.principalId === "string" && value.principalId.length > 0 &&
    value.principalId.length <= 160 && !/[\x00-\x1f\x7f]/.test(value.principalId) && !hasKnownPassiveCredential(value.principalId));
  return Object.freeze(value) as unknown as HeadlessOperationScope;
}
function currentCandidate(raw: unknown, taskId: string, owner: HeadlessOperationScope, host: string,
  proposalDigest: string, original: Pick<Slot, "binding" | "request">): ApprovedLocalTrainingCandidateReview {
  const row = record(raw, ["kind", "requestId", "workspaceId", "history", "retainedFiles", "candidateDigest", "execution"]);
  if (row.kind === "not-ready") {need(Object.keys(row).length === 1); return {kind: "not-ready"};}
  const execution = row.execution === undefined ? undefined : readModelTrainingExecutionHistory(row.execution);
  need((row.execution === undefined || execution) && row.kind === "ready" && Object.keys(row).length === (execution ? 7 : 6) &&
    row.requestId === taskId && row.workspaceId === owner.workspaceId);
  const history = completion(row.history, taskId, owner.workspaceId, proposalDigest);
  need(history.kind === "ready"); if (history.kind !== "ready") throw failed();
  const source = original.request.input, inputs = original.binding.inputs;
  need(history.provenance.modelRecordId === source.model.modelRecordId && history.provenance.modelUpdatedAt === source.model.updatedAt &&
    history.provenance.datasetId === source.dataset.datasetId && history.provenance.versionId === source.dataset.versionId &&
    history.provenance.versionDigest === source.dataset.versionDigest && history.provenance.recipeDigest === inputs.dataset.version.recipeDigest &&
    history.provenance.trainingTask === source.training.trainingTask && history.provenance.method === source.training.method &&
    history.candidate.requestedName === source.name);
  const adapter = ["lora", "qlora"].includes(history.provenance.method);
  need(history.candidate.artifactForm === (adapter ? "adapter" : "full-model") &&
    (history.candidate.serializationFormat === null || history.candidate.serializationFormat === (adapter ? "adapter-safetensors" : "safetensors")));
  const inventory = record(row.retainedFiles, ["schema", "publicationId", "totalBytes", "files", "verification", "manifestDigest"]);
  need(Object.keys(inventory).length === 6 && inventory.schema === "training-result-finalized-files-v1" &&
    inventory.verification === "sha256-current-local-v1" && typeof inventory.publicationId === "string" &&
    /^[a-f0-9]{32}$/.test(inventory.publicationId) && Array.isArray(inventory.files) && inventory.files.length > 0 && inventory.files.length <= 256);
  const names = new Set(["config.json", "generation_config.json", "tokenizer.json", "tokenizer_config.json", "special_tokens_map.json",
    "added_tokens.json", "vocab.json", "merges.txt", "model.safetensors", "adapter_config.json", "adapter_model.safetensors",
    "serialization_manifest.json", "training-run.json"]);
  let total = 0, group = 0; const seen = new Set<string>();
  const files: TrainingResultVerifiedFiles["files"] = (inventory.files as unknown[]).map((item, index) => {
    const file = record(item, ["fileIndex", "groupIndex", "name", "role", "mediaType", "expectedSizeBytes", "expectedSha256", "key"]);
    need(Object.keys(file).length === 8 && file.fileIndex === index && typeof file.groupIndex === "number" &&
      Number.isSafeInteger(file.groupIndex) && file.groupIndex >= 0 && file.groupIndex <= 255 &&
      (file.groupIndex === group || index > 0 && file.groupIndex === group + 1) && typeof file.name === "string" && names.has(file.name) &&
      ["checkpoint", "candidate"].includes(file.role as string) && file.mediaType === ((file.name as string).endsWith(".json") ? "application/json" : "application/octet-stream") &&
      typeof file.expectedSizeBytes === "number" && Number.isSafeInteger(file.expectedSizeBytes) && file.expectedSizeBytes > 0 &&
      file.expectedSizeBytes <= Number.MAX_SAFE_INTEGER - total && typeof file.expectedSha256 === "string" && /^sha256:[a-f0-9]{64}$/.test(file.expectedSha256) &&
      file.key === `workspaces/${owner.workspaceId}/artifacts/training-results/${inventory.publicationId}/${index}`);
    group = file.groupIndex as number; total += file.expectedSizeBytes as number;
    const unique = `${group}/${file.name}`; need(!seen.has(unique)); seen.add(unique);
    return {fileIndex: index, groupIndex: group, name: file.name as string, role: file.role as "checkpoint" | "candidate",
      mediaType: file.mediaType as "application/json" | "application/octet-stream", expectedSizeBytes: file.expectedSizeBytes as number,
      expectedSha256: file.expectedSha256 as string, key: file.key as string};
  });
  need(inventory.totalBytes === total && files.every(file => file.role === (file.groupIndex === group ? "candidate" : "checkpoint")));
  const candidate = new Set(files.filter(file => file.groupIndex === group).map(file => file.name));
  need((adapter ? ["adapter_config.json", "adapter_model.safetensors", "tokenizer.json"] : ["config.json", "model.safetensors", "tokenizer.json"])
    .every(name => candidate.has(name)) && !(adapter ? ["config.json", "model.safetensors"] : ["adapter_config.json", "adapter_model.safetensors"])
    .some(name => candidate.has(name)));
  const snapshot = {schema: "training-result-finalized-files-v1" as const, publicationId: inventory.publicationId as string, totalBytes: total, files};
  const hash = (value: unknown) => "sha256:" + createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const manifestDigest = hash(snapshot); need(inventory.manifestDigest === manifestDigest);
  const candidateDigest = hash({requestId: taskId, workspaceId: owner.workspaceId,
    owner: {organizationId: owner.organizationId, principalId: owner.principalId, clientId: owner.registeredClientId, hostIncarnationId: host}, history,
    ...(execution ? {execution} : {}), manifestDigest});
  need(row.candidateDigest === candidateDigest);
  return {kind: "ready", requestId: taskId, workspaceId: owner.workspaceId, history,
    retainedFiles: {...snapshot, verification: "sha256-current-local-v1", manifestDigest}, ...(execution ? {execution} : {}), candidateDigest};
}
function key(owner: HeadlessOperationScope, host: string, fingerprint: string, step: number) {
  need(isHeadlessHostIncarnationId(host) && /^[a-f0-9]{64}$/.test(fingerprint) && Number.isSafeInteger(step) && step > 0);
  // Same point identity as the dedicated ledger; approval revisions cannot adopt
  // another accepted task/proposal for this original client and plan step.
  return JSON.stringify([owner.organizationId, owner.principalId, owner.workspaceId, owner.registeredClientId, host, fingerprint, step]);
}
function summarize(raw: unknown, taskId: string, owner: HeadlessOperationScope, plan: {fingerprint: string; step: number}): HeadlessTrainingTaskValue {
  const value = record(raw, ["runId", "status", "reviewPending", "progress", "outputDirectory", "outputModelName", "outputModel",
    "generatedModelCandidate", "metrics", "checkpoints", "logs", "validationReportPath", "warnings", "error"]);
  need(value.runId === taskId && MODEL_TRAINING_STATUSES.includes(value.status as ModelTrainingStatus));
  need(value.reviewPending === undefined || typeof value.reviewPending === "boolean");
  const progress = value.progress === undefined ? {} : record(value.progress, ["stage", "message", "epoch", "totalEpochs", "batch", "totalBatches"]);
  const number = (name: string): number | null => {
    const fact = progress[name]; if (fact === undefined) return null;
    need(Number.isSafeInteger(fact) && (fact as number) >= 0); return fact as number;
  };
  const facts = {epoch: number("epoch"), totalEpochs: number("totalEpochs"), batch: number("batch"), totalBatches: number("totalBatches")};
  need(facts.totalEpochs === null || facts.totalEpochs === 0 || facts.epoch === null || facts.epoch <= facts.totalEpochs);
  need(facts.totalBatches === null || facts.totalBatches === 0 || facts.batch === null || facts.batch <= facts.totalBatches);
  const percent = facts.batch !== null && facts.totalBatches !== null && facts.totalBatches > 0 ? facts.batch / facts.totalBatches * 100 : null;
  // Deliberately do not inspect or copy candidate fields, paths, errors, logs,
  // metadata, raw training material or metrics (including loss/accuracy).
  const candidate = value.generatedModelCandidate;
  const pending = value.status === "succeeded" && value.reviewPending === true && candidate !== null && typeof candidate === "object" && !types.isProxy(candidate);
  const summary = {workspaceId: owner.workspaceId, taskId, plan, state: value.status as ModelTrainingStatus, percent, progress: facts,
    resultReview: pending ? "pending" as const : "not-ready" as const, registration: "requires-separate-approval" as const,
    runtimeReadiness: "not-checked" as const, outputQuality: "not-evaluated" as const};
  need(!!readHeadlessTrainingTaskValue(summary)); return summary;
}

const originalTrainingTaskOwners = new WeakSet<object>();
export type OriginalHeadlessTrainingTaskOwner = ReturnType<typeof createOriginalHeadlessTrainingTaskOwner>;
/** Host-private identity capture only. A copy cannot acquire the original book. */
export function captureOriginalHeadlessTrainingTaskOwner(value: unknown): OriginalHeadlessTrainingTaskOwner | undefined {
  return value !== null && typeof value === "object" && !types.isProxy(value) && originalTrainingTaskOwners.has(value)
    ? value as OriginalHeadlessTrainingTaskOwner : undefined;
}
/** An explicitly supplied selection must be an own original capability. */
export function captureOriginalHeadlessTrainingTaskOwnerOption(options: unknown): OriginalHeadlessTrainingTaskOwner | undefined {
  need(options !== null && typeof options === "object" && !types.isProxy(options));
  const descriptor = Object.getOwnPropertyDescriptor(options, "originalTrainingTaskOwner");
  for (let at = Object.getPrototypeOf(options), depth = 0; at !== null; at = Object.getPrototypeOf(at)) {
    need(depth++ < 8 && !types.isProxy(at));
    need(Object.getOwnPropertyDescriptor(at, "originalTrainingTaskOwner") === undefined);
  }
  if (!descriptor) return undefined;
  need("value" in descriptor && descriptor.enumerable);
  const original = captureOriginalHeadlessTrainingTaskOwner(descriptor.value);
  need(original !== undefined); return original;
}

export function createOriginalHeadlessTrainingTaskOwner(options: {readonly maximumRetainedTasks?: number} = {}) {
  const configuration = record(copy(options), ["maximumRetainedTasks"]);
  const maximum = (configuration.maximumRetainedTasks ?? 256) as number;
  need(Number.isSafeInteger(maximum) && maximum >= 1 && maximum <= 256);
  const slots = new Map<string, Slot>();
  const locallyUnissued = new WeakSet<Slot>();
  const runOriginal = runPreparedHeadlessModelTraining;

  /** Private original invocation; no task ID or public status selects its owner. */
  function prepareInvocation(raw: OriginalTrainingRunOptions): HeadlessAutomationInvocation<Awaited<ReturnType<typeof runOriginal>>> | undefined {
    try {
      const fields = record(raw, ["prepared", "request", "context", "canUse", "isHostCurrent", "stillBusinessAllowed", "getReaders", "resolveStart"]);
      const prepared = fields.prepared as Run["prepared"];
      const dataKeys = ["kind", "request", "binding", "scope", "selection", "expiresAt"] as const;
      const methods = ["isCurrent", "isStartCurrent", "stillAllowed", "inspect", "reserve", "issue", "accept",
        "recordNotStarted", "readReceipt", "publishIfCurrent"] as const;
      const metadata = record(prepared, [...dataKeys, ...methods]);
      const snapshot = copyHeadlessModelPlanData(Object.fromEntries(dataKeys.map(name => [name, metadata[name]])));
      need(methods.every(name => typeof metadata[name] === "function" && !types.isProxy(metadata[name])));
      const currentPrepared = () => {
        try {
          const current = record(prepared, [...dataKeys, ...methods]);
          return methods.every(name => current[name] === metadata[name]) &&
            isDeepStrictEqual(copyHeadlessModelPlanData(Object.fromEntries(dataKeys.map(name => [name, current[name]]))), snapshot);
        } catch {return false;}
      };
      const captured = Object.freeze({prepared,
        request: copyHeadlessModelPlanData(fields.request) as Run["request"], context: copyHeadlessModelPlanData(fields.context) as Run["context"],
        canUse: capture<Run["canUse"]>(raw, "canUse"), isHostCurrent: capture<Run["isHostCurrent"]>(raw, "isHostCurrent"),
        stillBusinessAllowed: capture<Run["stillBusinessAllowed"]>(raw, "stillBusinessAllowed"),
        getReaders: capture<Run["getReaders"]>(raw, "getReaders"), resolveStart: capture<Run["resolveStart"]>(raw, "resolveStart")});
      let entered = false, invoking = false, returned = false, uncertain = false, confirmed = false;
      let originalSlot: Slot | undefined;
      let observation: Promise<boolean> | undefined;
      const retainSlot = (slot: Slot) => {
        if (originalSlot && originalSlot !== slot) {uncertain = true; return;}
        originalSlot = slot;
      };
      return Object.freeze({
        async invoke() {
          if (entered) throw failed();
          entered = invoking = true;
          try {
            if (!currentPrepared()) {uncertain = true; return {result: unconfirmed};}
            return await runOwned(captured, retainSlot);
          } finally {invoking = false; returned = true;}
        },
        async isSettled() {
          if (confirmed) return true;
          if (!entered || invoking || !returned || uncertain || !originalSlot) return false;
          if (observation) return observation;
          const slot = originalSlot;
          // Only this wrapper's fenced lack of entry can prove unused work.
          // A ledger not-started row after possible entry never supplies proof.
          if (locallyUnissued.has(slot)) {confirmed = true; return true;}
          const task = slot.task;
          if (!slot.mayHaveStarted || !task?.isSettled) return false;
          const method = task.isSettled;
          const same = () => originalSlot === slot && slot.task === task && task.isSettled === method;
          let positive = false;
          observation = Promise.resolve().then(async () => {
            if (!same()) {uncertain = true; return false;}
            const pending: unknown = Reflect.apply(method, task, []);
            if (!isOriginalNativePromise(pending)) {uncertain = true; return false;}
            const tracked = new Promise<{ok: true; value: unknown} | {ok: false}>(resolve => {
              if (!observeOriginalHeadlessPromise(pending, value => resolve({ok: true, value}), () => resolve({ok: false}))) resolve({ok: false});
            });
            if (Object.getOwnPropertyDescriptor(pending, "then")) uncertain = true;
            const value = await tracked;
            if (!value.ok || typeof value.value !== "boolean" || !same() || invoking || uncertain) {uncertain = true; return false;}
            positive = value.value === true; return positive;
          }).catch(() => {uncertain = true; return false;}).finally(() => {
            observation = undefined;
            if (positive && !uncertain && !invoking && same()) confirmed = true;
          });
          return observation;
        },
      });
    } catch {return undefined;}
  }

  function runPrepared(raw: OriginalTrainingRunOptions): ReturnType<typeof runPreparedHeadlessModelTraining> {return runOwned(raw);}

  async function runOwned(raw: OriginalTrainingRunOptions, retainSlot?: (slot: Slot) => void): ReturnType<typeof runPreparedHeadlessModelTraining> {
    let originalSlot: Slot | undefined, slotKey: string | undefined;
    try {
      const fields = record(raw, ["prepared", "request", "context", "canUse", "isHostCurrent", "stillBusinessAllowed", "getReaders", "resolveStart"]);
      const prepared = fields.prepared as Run["prepared"];
      const metadata = record(prepared, ["kind", "request", "binding", "scope", "selection", "expiresAt", "isCurrent", "isStartCurrent", "stillAllowed",
        "inspect", "reserve", "issue", "accept", "recordNotStarted", "readReceipt", "publishIfCurrent"]);
      const originalScope = scope(metadata.scope), selection = Object.freeze(copy(metadata.selection)) as Selection;
      slotKey = key(originalScope, selection.hostIncarnationId, selection.fingerprint, selection.step);
      const inspect = capture<Run["prepared"]["inspect"]>(prepared, "inspect");
      const resolveStart = capture<Run["resolveStart"]>(raw, "resolveStart");
      const getReaders = capture<Run["getReaders"]>(raw, "getReaders");
      const canUse = capture<Run["canUse"]>(raw, "canUse");
      const isHostCurrent = capture<Run["isHostCurrent"]>(raw, "isHostCurrent");
      const stillBusinessAllowed = capture<Run["stillBusinessAllowed"]>(raw, "stillBusinessAllowed");
      const capturedRequest = copy(fields.request) as Run["request"], context = copy(fields.context) as Run["context"];
      const originalBinding = copy(metadata.binding) as Slot["binding"], originalRequest = copy(metadata.request) as Slot["request"];
      const previous = slots.get(slotKey);
      if (previous && isDeepStrictEqual(previous.scope, originalScope) && isDeepStrictEqual(previous.selection, selection) &&
          isDeepStrictEqual(previous.binding, originalBinding) && isDeepStrictEqual(previous.request, originalRequest)) retainSlot?.(previous);
      const result = await runOriginal({prepared, request: capturedRequest, context, canUse, isHostCurrent, stillBusinessAllowed, getReaders,
        async resolveStart() {
          // The original runner calls this only for an absent admitted effect.
          // Reserve BEFORE the resolver's first await, not after the task ACK.
          if (slots.has(slotKey!) || slots.size >= maximum) return undefined;
          originalSlot = {scope: originalScope, selection, binding: originalBinding, request: originalRequest,
            mayHaveStarted: false, cancellationAttempted: false};
          slots.set(slotKey!, originalSlot);
          retainSlot?.(originalSlot);
          const start = await resolveStart();
          if (typeof start !== "function" || types.isProxy(start)) return undefined;
          const capturedSlot = originalSlot;
          return (async (...args: Parameters<StartHeadlessModelTraining>) => {
            need(slots.get(slotKey!) === capturedSlot && !capturedSlot.mayHaveStarted);
            const admission = args[1]; need(!!admission && !types.isProxy(admission));
            const task = Object.getOwnPropertyDescriptor(admission, "requestId"), proposal = Object.getOwnPropertyDescriptor(admission, "proposalDigest");
            need(!!task && "value" in task && isHeadlessHostIncarnationId(task.value) && !!proposal && "value" in proposal &&
              typeof proposal.value === "string" && /^sha256:[a-f0-9]{64}$/.test(proposal.value));
            capturedSlot.expectedTaskId = task!.value; capturedSlot.proposalDigest = proposal!.value;
            capturedSlot.mayHaveStarted = true;
            return Reflect.apply(start, undefined, args) as ReturnType<StartHeadlessModelTraining>;
          }) as StartHeadlessModelTraining;
        },
        retainTask(value: RetainedHeadlessTrainingTask) {
          const slot = originalSlot;
          if (!slot || slots.get(slotKey!) !== slot || slot.task || !slot.mayHaveStarted) return false;
          const retained = record(value, ["scope", "selection", "proposalDigest", "task"]);
          if (!isDeepStrictEqual(copy(retained.scope), slot.scope) || !isDeepStrictEqual(copy(retained.selection), slot.selection) || retained.proposalDigest !== slot.proposalDigest) return false;
          const task = retained.task as ApprovedLocalTrainingTask;
          const identity = record(task, ["requestId", "workspaceId", "read", "cancel", "reviewCompletion", "reviewCandidate", "createSaveSession", "isSettled"]);
          if (identity.requestId !== slot.expectedTaskId || identity.workspaceId !== slot.scope.workspaceId) return false;
          // Custody only; never renew the ended outward caller's admission here.
          const reviewCompletion = optionalRead(task, "reviewCompletion"), reviewCandidate = optionalRead(task, "reviewCandidate"), createSaveSession = optionalRead(task, "createSaveSession"), isSettled = optionalRead(task, "isSettled");
          slot.task = Object.freeze({requestId: task.requestId, workspaceId: task.workspaceId,
            read: capture<ApprovedLocalTrainingTask["read"]>(task, "read"), cancel: capture<ApprovedLocalTrainingTask["cancel"]>(task, "cancel"),
            ...(isSettled ? {isSettled} : {}),
            ...(reviewCompletion ? {reviewCompletion} : {}), ...(reviewCandidate ? {reviewCandidate} : {}), ...(createSaveSession ? {createSaveSession} : {})});
          return true;
        },
      });
      if (originalSlot && !originalSlot.task && originalSlot.mayHaveStarted) {
        // Only the captured original metadata owner can prove known non-start.
        const observed = await inspect();
        if (observed?.kind === "not-started" && slots.get(slotKey) === originalSlot) slots.delete(slotKey);
      }
      return result;
    } catch {return {result: unconfirmed};}
    finally {
      // This only releases host metadata capacity. The trusted resolver cannot
      // itself start tasks/acquire native custody; this is NOT IO retirement.
      if (originalSlot && !originalSlot.mayHaveStarted && !originalSlot.task && slots.get(slotKey!) === originalSlot) {
        slots.delete(slotKey!); locallyUnissued.add(originalSlot);
      }
    }
  }

  function control(raw: OriginalTrainingTaskQuery, action: "review"): Promise<OriginalTrainingCompletionQueryResult>;
  function control(raw: OriginalTrainingTaskQuery, action: "review-candidate"): Promise<OriginalTrainingCandidateQueryResult>;
  function control(raw: OriginalTrainingTaskQuery, action: "read-completion"): Promise<HeadlessTrainingCompletionResult>;
  function control(raw: OriginalTrainingTaskQuery, action: "bind-save", binding: SaveBinding): Promise<OriginalTrainingSaveQueryResult>;
  function control(raw: OriginalTrainingTaskQuery, action: "read" | "cancel"): Promise<HeadlessTrainingTaskResult>;
  async function control(raw: OriginalTrainingTaskQuery, action: "read" | "cancel" | "review" | "read-completion" | "review-candidate" | "bind-save",
    rawBinding?: SaveBinding): Promise<HeadlessTrainingTaskResult | OriginalTrainingCompletionQueryResult | OriginalTrainingCandidateQueryResult | HeadlessTrainingCompletionResult | OriginalTrainingSaveQueryResult> {
    let effectPossible = false;
    try {
      let save: ApprovedLocalTrainingSaveRequest | undefined, saveControl: ReviewedGeneratedModelControl | undefined;
      if (action === "bind-save") {
        const binding = record(rawBinding, ["request", "control"]); need(Object.keys(binding).length === 2);
        const request = record(copyHeadlessModelPlanData(binding.request), ["saveId", "candidateDigest", "name"]);
        need(Object.keys(request).length === 3);
        save = Object.freeze(request) as unknown as ApprovedLocalTrainingSaveRequest;
        const owner = binding.control as ReviewedGeneratedModelControl;
        need(Object.keys(record(owner, ["isCurrent", "stillAllowed", "mayDiscard"])).length === 3);
        saveControl = Object.freeze({isCurrent: capture<ReviewedGeneratedModelControl["isCurrent"]>(owner, "isCurrent"),
          stillAllowed: capture<ReviewedGeneratedModelControl["stillAllowed"]>(owner, "stillAllowed"),
          mayDiscard: capture<ReviewedGeneratedModelControl["mayDiscard"]>(owner, "mayDiscard")});
      }
      const fields = record(raw, ["documents", "hostIncarnationId", "scope", "request", "isCurrent", "authorize"]);
      const originalScope = scope(fields.scope), host = fields.hostIncarnationId;
      if (!isHeadlessHostIncarnationId(host)) return forbidden;
      const parsed = action === "read-completion" ? readHeadlessTrainingCompletionRequest(fields.request, host)
        : readHeadlessTrainingTaskRequest(fields.request, host);
      if (!parsed.ok) return parsed;
      if (parsed.request.input.workspaceId !== originalScope.workspaceId || parsed.request.operation !== (action === "cancel" ? "models.cancel-training" : action === "read-completion" ? "models.review-training" : "models.training-task")) return forbidden;
      const documents = fields.documents as StructuredDocumentStore;
      const currentMethod = capture<OriginalTrainingTaskQuery["isCurrent"]>(raw, "isCurrent");
      const authorize = capture<OriginalTrainingTaskQuery["authorize"]>(raw, "authorize");
      const current = () => isHeadlessReadCurrent(currentMethod);
      if (!current() || documents.organizationId !== undefined) return forbidden;
      const transaction = capture<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(documents, "runInOwnedTransaction");
      const selected = parsed.request.input.selection;
      const fence = () => need(current());
      const admit = () => transaction(async owner => {
        if (!current() || await authorize(owner, originalScope, action === "cancel" ? "cancel" : "read") !== true || !current()) return;
        const partition = owner.forOrganization(originalScope.organizationId);
        const reference = selected.kind === "task" ? await readStructuredOwnedTrainingPlanTask(partition, originalScope, host, selected.taskId)
          : await readStructuredOwnedTrainingPlanTaskByPlan(partition, originalScope, host, selected.fingerprint, selected.step);
        if (!reference || !current()) return;
        const proposalDigest = await readStructuredOwnedTrainingPlanTaskProposalDigest(partition, originalScope, host, reference.taskId);
        const lineage = await readStructuredTrainingPlanTaskLineage(partition, originalScope, host, reference.taskId);
        if (!proposalDigest || !lineage || !current() || lineage.proposalDigest !== proposalDigest ||
            (selected.kind === "plan-step" && (lineage.target.fingerprint !== selected.fingerprint || lineage.step !== selected.step))) return;
        return {reference, proposalDigest, plan: {fingerprint: lineage.target.fingerprint, step: lineage.step}};
      }, fence);
      const admitted = await admit(); if (!admitted || !current()) return forbidden;
      const originalKey = key(originalScope, host, admitted.plan.fingerprint, admitted.plan.step);
      const slot = slots.get(originalKey), task = slot?.task;
      if (!slot || !task || slot.expectedTaskId !== admitted.reference.taskId || slot.proposalDigest !== admitted.proposalDigest) return unavailable;
      const same = () => current() && slots.get(originalKey) === slot && slot.task === task;
      const fresh = async () => {const value = await admit(); return !!value && same() && isDeepStrictEqual(value, admitted);};
      const caller: ApprovedLocalTrainingControl = Object.freeze({isCurrent: same, stillAllowed: fresh});
      if (action === "bind-save") {
        if (!save || !saveControl || !task.createSaveSession || slot.saveBinding) return unavailable;
        const parsedSave = readHeadlessModelTrainingSavePlanRequest({version: parsed.request.version, operation: "models.save-training",
          input: {hostIncarnationId: host, workspaceId: originalScope.workspaceId, taskId: task.requestId,
            idempotencyKey: save.saveId, candidateDigest: save.candidateDigest, name: save.name}}, host);
        if (!parsedSave.ok) return parsedSave;
        const currentSave = saveControl.isCurrent, allowedSave = saveControl.stillAllowed, cleanup = saveControl.mayDiscard;
        let bindingOpen = true;
        const live = () => bindingOpen && same() && isHeadlessReadCurrent(currentSave);
        const allowed = async () => live() && await fresh() && await allowedSave() === true && live();
        if (!await allowed() || !live()) return forbidden;
        // Claim the original binding only after policy, but before its factory.
        // Reentrant/concurrent callers cannot renew a possibly consumed attempt.
        if (slot.saveBinding) return unavailable;
        const retained: NonNullable<Slot["saveBinding"]> = {}; slot.saveBinding = retained;
        let session: ApprovedLocalTrainingSaveSession | undefined;
        try {
          const original = task.createSaveSession(save, Object.freeze({isCurrent: live, stillAllowed: allowed, mayDiscard: cleanup}));
          retained.original = original;
          if (original && types.isPromise(original)) retained.observation = observeMalformedOriginalTrainingSaveReturn(original);
          else if (original) {
            need(Object.keys(record(original, ["write", "fence", "isCurrent", "inspect", "discard"])).length === 5);
            const write = capture<ApprovedLocalTrainingSaveSession["write"]>(original, "write"), fence = capture<ApprovedLocalTrainingSaveSession["fence"]>(original, "fence"),
              inspect = capture<ApprovedLocalTrainingSaveSession["inspect"]>(original, "inspect"), discard = capture<ApprovedLocalTrainingSaveSession["discard"]>(original, "discard"),
              sessionCurrent = capture<ApprovedLocalTrainingSaveSession["isCurrent"]>(original, "isCurrent");
            session = Object.freeze({write() {need(live()); return write();}, inspect,
              fence() {bindingOpen = false; return fence();},
              discard() {bindingOpen = false; return discard();},
              isCurrent: () => live() && isHeadlessReadCurrent(sessionCurrent)});
          }
        } catch { /* Retain the consumed factory attempt; no closure inference. */ }
        if (!session) {bindingOpen = false; return unavailable;}
        retained.session = session;
        if (!live()) {session.fence(); return forbidden;}
        return {ok: true, value: session};
      }
      const currentMode = action === "read-completion" && "mode" in parsed.request.input && parsed.request.input.mode === "current-files";
      if (action === "review-candidate" || currentMode) {
        if (!task.reviewCandidate || slot.candidateRead) return unavailable;
        const reading: NonNullable<Slot["candidateRead"]> = {pending: true, unknown: false}; slot.candidateRead = reading;
        let operation: Promise<ApprovedLocalTrainingCandidateReview>;
        try {
          operation = task.reviewCandidate(caller); reading.original = operation;
          need(types.isPromise(operation) && !types.isProxy(operation) && Object.getPrototypeOf(operation) === Promise.prototype &&
            !Object.getOwnPropertyDescriptor(operation, "constructor"));
        } catch {reading.unknown = true; throw failed();}
        const observation = (async () => {try {return {ok: true as const, value: await operation};}
          catch {return {ok: false as const};} finally {reading.pending = false;}})();
        reading.observation = observation;
        if (Object.getOwnPropertyDescriptor(operation, "then")) {reading.unknown = true; throw failed();}
        let owned: unknown;
        try {const result = await observation; need(result.ok); owned = copyHeadlessModelPlanData(result.ok ? result.value : undefined);}
        finally {if (!reading.pending && !reading.unknown && slot.candidateRead === reading) slot.candidateRead = undefined;}
        if (!await fresh() || !same()) return forbidden;
        const value = currentCandidate(owned, task.requestId, originalScope, host, admitted.proposalDigest, slot);
        if (!await fresh() || !same()) return forbidden;
        if (currentMode) {
          if (value.kind !== "ready") return {ok: false, code: "headless.source-not-ready"};
          const {kind: _kind, requestId: _requestId, ...history} = value.history;
          const files = value.retainedFiles;
          return readHeadlessTrainingCompletionResult({ok: true, operation: "models.review-training",
            value: {...history, taskId: task.requestId, plan: admitted.plan, currentCandidate: {
              verification: files.verification, candidateDigest: value.candidateDigest, manifestDigest: files.manifestDigest,
              fileCount: files.files.length, candidateFileCount: files.files.filter(file => file.role === "candidate").length,
              totalBytes: files.totalBytes, execution: value.execution ? {state: "recorded", report: value.execution} : {state: "not-recorded"}}}}, parsed.request.input);
        }
        return {ok: true, value};
      }
      if (action === "review" || action === "read-completion") {
        if (!task.reviewCompletion) return unavailable; // No ordinary read or runtime fallback.
        const owned = copyHeadlessModelPlanData(await task.reviewCompletion(caller)); // Reject proxies; own reply BEFORE policy waits.
        if (!await fresh() || !same()) return forbidden;
        const value = completion(owned, task.requestId, originalScope.workspaceId, admitted.proposalDigest);
        if (!await fresh() || !same()) return forbidden;
        if (action === "review") return {ok: true, value};
        if (value.kind === "not-ready") return {ok: false, code: "headless.source-not-ready"};
        const {kind: _kind, requestId: _requestId, ...history} = value;
        // The accepted ledger supplies plan/task identity. Never use caller data
        // to fill a missing cache or poll/settle the original runtime here.
        return readHeadlessTrainingCompletionResult({ok: true, operation: "models.review-training",
          value: {...history, taskId: task.requestId, plan: admitted.plan}}, parsed.request.input);
      }
      let result: unknown;
      if (action === "cancel") {
        if (slot.cancellationAttempted) return unconfirmed;
        slot.cancellationAttempted = true; effectPossible = true;
        result = await task.cancel(caller);
        // An ACK never releases this slot or establishes physical settlement.
      } else result = await task.read(caller);
      if (!await fresh() || !same()) return effectPossible ? unconfirmed : forbidden;
      const summary = summarize(result, task.requestId, originalScope, admitted.plan);
      if (!await fresh() || !same()) return effectPossible ? unconfirmed : forbidden;
      return action === "read" ? {ok: true, operation: "models.training-task", value: summary}
        : {ok: true, operation: "models.cancel-training", value: {...summary, cancellation: "requested-unconfirmed"}};
    } catch {return effectPossible ? unconfirmed : unavailable;}
  }
  const owner = Object.freeze({runPrepared, prepareInvocation, read: (query: OriginalTrainingTaskQuery) => control(query, "read"),
    cancel: (query: OriginalTrainingTaskQuery) => control(query, "cancel"),
    readCompletion: (query: OriginalTrainingTaskQuery) => control(query, "read-completion"),
    reviewCompletion: (query: OriginalTrainingTaskQuery) => control(query, "review"),
    reviewCandidate: (query: OriginalTrainingTaskQuery) => control(query, "review-candidate"),
    bindSave: (query: OriginalTrainingTaskQuery, request: ApprovedLocalTrainingSaveRequest, controlOwner: ReviewedGeneratedModelControl) =>
      control(query, "bind-save", {request, control: controlOwner})});
  originalTrainingTaskOwners.add(owner);
  return owner;
}
