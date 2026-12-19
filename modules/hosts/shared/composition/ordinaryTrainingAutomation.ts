import {types} from "node:util";
import type {HeadlessToolCallOutcome} from "../../../application/ports/headless-tools";
import {HEADLESS_TOOL_RESULT_BYTES} from "../../../adapters/transport/headless-mcp/headlessToolCatalogLimits";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {ModelTrainingResult, ValidateModelResult, StartModelDownloadTaskResult, DownloadModelResult} from "../../../contracts/model";
import {normalizeModelInventoryRecord, type ModelInventoryRecord} from "../../../contracts/model";
import {isWorkspaceId} from "../../../contracts/workspace";
import type {DurableAutomationAdmissionPort, DurableAutomationLease, HeadlessAutomationInvocation,
  HeadlessAutomationOwner} from "../../../application/ports/headless-automation";
import {captureOriginalModelData, originalModelServiceMethod} from "../../../application/use-cases/model/original-model-task-support";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";
import type {ContractResult} from "../../../contracts/shared";
import type {StartContextGenerationValue} from "../../../application/use-cases/context-management/context-generation.use-case";
import type {ConversationTurnInvocationOutcome} from "../../../application/ports/conversational-execution";
import type {StartRuntimeTaskResult} from "../../../contracts/runtime";
import type {PrepareTrainingDatasetFromArtifactsUseCase} from "../../../application/use-cases/prepare-training-dataset-from-artifacts.use-case";
import {captureOriginalDatasetData} from "../../../application/use-cases/original-dataset-data";
import {MAX_ASSISTANT_RESPONSE_LENGTH} from "../../../contracts/conversations";

const unavailable = () => new Error("The original model admission is unavailable.");
type Delivery<T> = {readonly kind: "started"; readonly acknowledgement: Readonly<T>}
  | {readonly kind: "failed"; readonly error: unknown};
type Method = (...args: any[]) => any;
const method = (owner: object, key: string): Method => {
  const value = originalModelServiceMethod(owner, key, unavailable);
  if (!value) throw unavailable(); return value as Method;
};

/** Only fixed consumers of an original native Promise. No caller then hooks. */
function originalReturn<T>(value: unknown, accept: (value: unknown) => T): Promise<T> {
  let supported = false;
  const observed = observeOriginalHeadlessPromise(value, result => {
    if (!supported) throw unavailable(); return accept(result);
  }, error => {throw supported ? error : unavailable();});
  supported = !!observed && !Object.getOwnPropertyDescriptor(value, "then");
  if (!supported) {if (observed) void Promise.prototype.then.call(observed, undefined, () => {}); throw unavailable();}
  return observed as Promise<T>;
}

function queuedAcknowledgement(value: unknown): Readonly<ModelTrainingResult> {
  if (types.isProxy(value)) throw unavailable();
  const row = readStrictPassiveRecord(value, ["runId", "status"]);
  if (Object.keys(row).length !== 2 || row.status !== "queued" || typeof row.runId !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(row.runId)) throw unavailable();
  return Object.freeze({runId: row.runId, status: "queued"});
}

/** Shared private normal-UI start owner. A queued ACK is not model completion.
 * Original invocation, durable service and business policy remain authorities.
 * Concrete consumers provide fixed family-specific acknowledgement parsers. */
class OrdinaryModelAutomation<T> {
  private readonly acquire: Method;
  private active = false;
  private uncertain = false;
  private pending?: {readonly lease: DurableAutomationLease; readonly retire: Method; attemptedUnknown: boolean};
  private retiring = false;
  public constructor(private readonly admission: DurableAutomationAdmissionPort,
    private readonly captureAcknowledgement: (value: unknown) => Readonly<T>) {
    this.acquire = method(admission, "acquire");
  }

  /** Sweep only the retained original lease after the whole normal delivery
   * frame has closed. Never discover/adopt ownership from a task ID or row. */
  public async observeOriginalSettlement(): Promise<boolean> {
    if (this.active || this.retiring || this.uncertain) return false;
    const pending = this.pending;
    if (!pending) return true;
    if (pending.attemptedUnknown) return false;
    this.retiring = true;
    try {
      if (method(pending.lease, "retire") !== pending.retire) {pending.attemptedUnknown = true; return false;}
      const result = await originalReturn(Reflect.apply(pending.retire, pending.lease, []), value => value);
      if (result === "retired") {if (this.pending !== pending) {this.uncertain = true; return false;} this.pending = undefined; return true;}
      // "unconfirmed" may mean the original physical work is still pending;
      // its original durable owner alone decides whether another observation
      // is legal. It never retries an unknown metadata acknowledgement.
      if (result !== "unconfirmed") pending.attemptedUnknown = true;
      return false;
    } catch {pending.attemptedUnknown = true; return false;}
    finally {this.retiring = false;}
  }

  public async start(owner: HeadlessAutomationOwner, invocation: HeadlessAutomationInvocation<T>,
    deliver: (outcome: Delivery<T>) => Promise<T>): Promise<T> {
    if (this.active || this.retiring || this.uncertain) throw unavailable();
    // Fence before callbacks/awaits; no overlapping starts or early sweep.
    this.active = true;
    try {
      const invoke = method(invocation, "invoke"), settled = method(invocation, "isSettled"),
        captureAcknowledgement = this.captureAcknowledgement;
      // The previous frame is already closed. Keep the start fence while
      // temporarily permitting only that original retirement observation.
      if (this.pending) {
        this.active = false;
        const retirement = this.observeOriginalSettlement();
        this.active = true;
        if (!await retirement || this.pending) throw unavailable();
      }
      if (method(this.admission, "acquire") !== this.acquire) throw unavailable();
      let admitted: Awaited<ReturnType<DurableAutomationAdmissionPort["acquire"]>>;
      try {admitted = await originalReturn(Reflect.apply(this.acquire, this.admission, [owner]), value => value as typeof admitted);}
      catch {this.uncertain = true; throw unavailable();}
      let admission: Record<string, unknown>;
      try {if (types.isProxy(admitted)) throw unavailable(); admission = readStrictPassiveRecord(admitted, ["kind", "lease"]);}
      catch {this.uncertain = true; throw unavailable();}
      if (admission.kind !== "admitted") {
        if (Object.keys(admission).length !== 1 || !["busy", "unavailable"].includes(admission.kind as string)) this.uncertain = true;
        throw unavailable();
      }
      if (Object.keys(admission).length !== 2) {this.uncertain = true; throw unavailable();}
      const lease = admission.lease as DurableAutomationLease;
      let call: Method, retire: Method;
      try {call = method(lease, "call"); retire = method(lease, "retire");}
      catch {this.uncertain = true; throw unavailable();}
      this.pending = {lease, retire, attemptedUnknown: false};
      let delivery: Delivery<T> | undefined, invoked = false;
      const original = Object.freeze({
        invoke: () => {
          if (invoked || method(invocation, "invoke") !== invoke || method(invocation, "isSettled") !== settled) throw unavailable();
          invoked = true;
          return originalReturn(Reflect.apply(invoke, invocation, []), value => {
            const acknowledgement = captureAcknowledgement(value);
            delivery = {kind: "started", acknowledgement}; return acknowledgement;
          }).catch(error => {delivery = {kind: "failed", error}; throw error;});
        },
        // Forward the raw original return. Local admission validates its
        // native Promise/strict Boolean; an async wrapper would launder it.
        isSettled: () => {
          if (method(invocation, "isSettled") !== settled) throw unavailable();
          return Reflect.apply(settled, invocation, []);
        },
      });
      try {
        const outcome = await originalReturn(Reflect.apply(call, lease, [original, new AbortController().signal]), value => {
          if (types.isProxy(value)) throw unavailable();
          return readStrictPassiveRecord(value, ["kind", "value"]);
        });
        if (outcome.kind === "settled" ? Object.keys(outcome).length !== 2 || delivery?.kind !== "started" ||
            outcome.value !== delivery.acknowledgement : outcome.kind !== "unconfirmed" || Object.keys(outcome).length !== 1)
          throw unavailable();
      }
      catch {throw unavailable();}
      if (!delivery) throw unavailable();
      // This callback records original routing and rechecks business access.
      // Hold the same outer frame until disclosure succeeds or fails.
      return await deliver(delivery);
    } finally {this.active = false;}
  }
}

function validationAcknowledgement(value: unknown): Readonly<ValidateModelResult> {
  if (types.isProxy(value)) throw unavailable();
  const row = readStrictPassiveRecord(value, ["requestId", "modelRecordId", "status"]);
  if (Object.keys(row).length !== 3 || row.status !== "unknown" || typeof row.requestId !== "string" ||
      !/^[A-Za-z0-9._:-]{1,128}$/.test(row.requestId) || [".", ".."].includes(row.requestId) ||
      typeof row.modelRecordId !== "string" || !row.modelRecordId.trim() || row.modelRecordId.length > 32_768) throw unavailable();
  return Object.freeze({requestId: row.requestId, modelRecordId: row.modelRecordId, status: "unknown"});
}

/** Existing training API, using the same original lease/delivery engine. */
export class OrdinaryTrainingAutomation extends OrdinaryModelAutomation<ModelTrainingResult> {
  constructor(admission: DurableAutomationAdmissionPort) {super(admission, queuedAcknowledgement);}
}

/** Private validation start acknowledgement; no report or model content. */
export class OrdinaryValidationAutomation extends OrdinaryModelAutomation<ValidateModelResult> {
  constructor(admission: DurableAutomationAdmissionPort) {super(admission, validationAcknowledgement);}
}

/** The original download owner supplies the public activity, including a result
 * if it finished before Start returned. Preserve that public contract; neither
 * visible status nor result presence is physical settlement evidence. */
function downloadAcknowledgement(value: unknown): Readonly<StartModelDownloadTaskResult> {
  const captured = captureOriginalModelData(value, unavailable);
  const row = readStrictPassiveRecord(captured, ["activity"]);
  if (Object.keys(row).length !== 1) throw unavailable();
  const activity = readStrictPassiveRecord(row.activity, ["requestId", "workspaceId", "modelId", "displayName", "status",
    "progress", "error", "model", "startedAt", "updatedAt", "completedAt"]);
  if (typeof activity.requestId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(activity.requestId) ||
      [".", ".."].includes(activity.requestId) || !isWorkspaceId(activity.workspaceId) ||
      typeof activity.modelId !== "string" || !activity.modelId.trim() ||
      typeof activity.displayName !== "string" || !activity.displayName.trim() ||
      !["queued", "running", "succeeded", "failed", "cancelled", "unknown"].includes(activity.status as string)) throw unavailable();
  return captured as Readonly<StartModelDownloadTaskResult>;
}

/** Private normal-UI download Start; controls keep the same original owner. */
export class OrdinaryDownloadAutomation extends OrdinaryModelAutomation<StartModelDownloadTaskResult> {
  constructor(admission: DurableAutomationAdmissionPort) {super(admission, downloadAcknowledgement);}
}

/** The same original owner already authorizes this full private response.
 * Capture passive data without converting it to the redacted queued view.
 * Its contents never establish native settlement or grant result rights. */
function directDownloadAcknowledgement(value: unknown): Readonly<DownloadModelResult> {
  const captured = captureOriginalModelData(value, unavailable);
  const row = readStrictPassiveRecord(captured, ["model", "download"]);
  if (Object.keys(row).length !== 2) throw unavailable();
  const model = readStrictPassiveRecord(row.model, ["workspaceId", "modelRecordId", "displayName", "source", "lifecycleStatus",
    "artifactForm", "provider", "modelId", "localPath", "createdAt", "updatedAt", "taskTags", "inferenceMode",
    "serializationFormat", "parameterCount", "sizeBytes", "baseModelId", "generatedFromRunId", "adapterOfModelId",
    "backingArtifactIds", "primaryArtifactId", "validationStatus", "validationReportPath", "published", "storageScope", "metadata"]);
  const download = readStrictPassiveRecord(row.download, ["provider", "modelId", "revision", "verifiedManifestDigest", "downloaded", "fromCache", "localPath"]);
  const text = (value: unknown) => typeof value === "string" && !!value.trim();
  if (!isWorkspaceId(model.workspaceId) || !text(model.modelRecordId) || !text(model.modelId) || !text(model.localPath) ||
      !text(model.displayName) || !text(model.createdAt) || download.provider !== "transformers" ||
      download.modelId !== model.modelId || !text(download.localPath) ||
      typeof download.downloaded !== "boolean" || typeof download.fromCache !== "boolean" ||
      download.revision !== undefined && !text(download.revision) ||
      download.verifiedManifestDigest !== undefined && !text(download.verifiedManifestDigest)) throw unavailable();
  try {normalizeModelInventoryRecord(row.model as ModelInventoryRecord);} catch {throw unavailable();}
  return captured as Readonly<DownloadModelResult>;
}

export class OrdinaryDirectDownloadAutomation extends OrdinaryModelAutomation<DownloadModelResult> {
  constructor(admission: DurableAutomationAdmissionPort) {super(admission, directDownloadAcknowledgement);}
}

function contextGenerationAcknowledgement(value: unknown): Readonly<ContractResult<StartContextGenerationValue>> {
  const captured = captureOriginalModelData(value, unavailable);
  const row = readStrictPassiveRecord(captured, ["ok", "value", "error", "requestId", "correlationId"]);
  for (const key of ["requestId", "correlationId"]) if (row[key] !== undefined &&
      (typeof row[key] !== "string" || !(row[key] as string).trim())) throw unavailable();
  if (row.ok === true && !("error" in row)) {
    const result = readStrictPassiveRecord(row.value, ["requestId", "taskType", "accepted", "status"]);
    if (Object.keys(result).length !== 4 || typeof result.requestId !== "string" ||
        !/^[A-Za-z0-9._:-]{1,128}$/.test(result.requestId) || [".", ".."].includes(result.requestId) ||
        result.taskType !== "generate-context-artifact" || result.accepted !== true ||
        !["queued", "running"].includes(result.status as string)) throw unavailable();
  } else if (row.ok === false && !("value" in row)) {
    const error = readStrictPassiveRecord(row.error, ["code", "message", "details", "requestId", "correlationId"]);
    if (!["validation", "unauthorized", "forbidden", "not-found", "conflict", "not-supported", "rate-limited",
      "timeout", "cancelled", "unavailable", "internal", "unknown"].includes(error.code as string) ||
        typeof error.message !== "string" || !error.message.trim()) throw unavailable();
  } else throw unavailable();
  return captured as Readonly<ContractResult<StartContextGenerationValue>>;
}

/** Normal Context starts preserve their original contract, never result bytes. */
export class OrdinaryContextGenerationAutomation extends OrdinaryModelAutomation<ContractResult<StartContextGenerationValue>> {
  constructor(admission: DurableAutomationAdmissionPort) {super(admission, contextGenerationAcknowledgement);}
}

/** Trusted Context composition supplies its fixed passive result parser. */
export class OrdinaryContextOperationAutomation<T> extends OrdinaryModelAutomation<ContractResult<T>> {
  constructor(admission: DurableAutomationAdmissionPort, capture: (value: unknown) => Readonly<ContractResult<T>>) {super(admission, capture);}
}

export function captureOriginalConversationOutcome(raw: unknown): ConversationTurnInvocationOutcome {
  if (types.isProxy(raw)) throw unavailable();
  const row = readStrictPassiveRecord(raw, ["status", "assistantResponseText", "code"]);
  if (row.status === "completed") {
    if (Object.keys(row).length !== 2 || typeof row.assistantResponseText !== "string" || !row.assistantResponseText.trim() ||
        row.assistantResponseText.length > MAX_ASSISTANT_RESPONSE_LENGTH) throw unavailable();
    return Object.freeze({status: "completed", assistantResponseText: row.assistantResponseText});
  }
  if (row.status === "failed") {
    if (Object.keys(row).length !== 2 || !["internal", "validation", "runtime-error"].includes(row.code as string)) throw unavailable();
    return Object.freeze({status: "failed", code: row.code as "internal" | "validation" | "runtime-error"});
  }
  if (Object.keys(row).length !== 1 || !["cancelled", "timed-out", "unavailable", "not-ready", "unsupported", "blocked"].includes(row.status as string)) throw unavailable();
  return Object.freeze({status: row.status}) as ConversationTurnInvocationOutcome;
}

/** Same original durable delivery engine, preserving the bounded chat result. */
export class OrdinaryConversationAutomation extends OrdinaryModelAutomation<ConversationTurnInvocationOutcome> {
  constructor(admission: DurableAutomationAdmissionPort) {super(admission, captureOriginalConversationOutcome);}
}

/** Preserve existing image Start data, without treating its queued reply as
 * original completion or accepting private prompt/reference metadata. */
function imageAcknowledgement(raw: unknown): Readonly<StartRuntimeTaskResult> {
  const captured = captureOriginalModelData(raw, unavailable);
  const row = readStrictPassiveRecord(captured, ["requestId", "status", "metadata"]);
  if (typeof row.requestId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(row.requestId) ||
      !["queued", "running"].includes(row.status as string)) throw unavailable();
  if (row.metadata !== undefined) {
    const metadata = readStrictPassiveRecord(row.metadata, ["workspaceId", "engine", "submittedAt", "runtimeDeviceMode"]);
    if (metadata.workspaceId !== undefined && !isWorkspaceId(metadata.workspaceId) || metadata.engine !== undefined && metadata.engine !== "comfyui") throw unavailable();
    for (const key of ["submittedAt", "runtimeDeviceMode"]) if (metadata[key] !== undefined &&
        (typeof metadata[key] !== "string" || !(metadata[key] as string).trim() || (metadata[key] as string).length > 80)) throw unavailable();
  }
  return captured as Readonly<StartRuntimeTaskResult>;
}
export class OrdinaryImageGenerationAutomation extends OrdinaryModelAutomation<StartRuntimeTaskResult> {
  constructor(admission: DurableAutomationAdmissionPort) {super(admission, imageAcknowledgement);}
}

/** Fixed private finite-tool foreground acknowledgment. The original producer
 * validates the operation result and the Root must repeat its request/policy checks
 * before delivery. This envelope grants no permission or physical completion. */
function finiteToolAcknowledgement(raw: unknown): Readonly<HeadlessToolCallOutcome> {
  if (!raw || typeof raw !== "object" || types.isProxy(raw) || ![Object.prototype, null].includes(Object.getPrototypeOf(raw))) throw unavailable();
  const row = readStrictPassiveRecord(raw, ["kind", "resultJson", "isError", "code"]);
  if (row.kind === "reply" && Object.keys(row).length === 3 && typeof row.resultJson === "string" &&
      Buffer.byteLength(row.resultJson, "utf8") <= HEADLESS_TOOL_RESULT_BYTES && typeof row.isError === "boolean")
    return Object.freeze({kind: "reply", resultJson: row.resultJson, isError: row.isError});
  if (row.kind === "not-dispatched" && Object.keys(row).length === 2 &&
      ["headless.unavailable", "headless.invalid-request", "headless.busy"].includes(row.code as string))
    return Object.freeze({kind: "not-dispatched", code: row.code as Extract<HeadlessToolCallOutcome, {kind: "not-dispatched"}>["code"]});
  if (row.kind === "unconfirmed" && Object.keys(row).length === 2 && row.code === "headless.unavailable")
    return Object.freeze({kind: "unconfirmed", code: row.code});
  throw unavailable();
}
export class OrdinaryFiniteToolAutomation extends OrdinaryModelAutomation<HeadlessToolCallOutcome> {
  constructor(admission: DurableAutomationAdmissionPort) {super(admission, finiteToolAcknowledgement);}
}

export class OrdinaryImageToolAutomation extends OrdinaryFiniteToolAutomation {}

type DatasetStartOutcome = Awaited<ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["startPrepareTrainingDataset"]>>;
function datasetAcknowledgement(raw: unknown): Readonly<DatasetStartOutcome> {
  const captured = captureOriginalDatasetData(raw);
  const row = readStrictPassiveRecord(captured, ["ok", "value", "error", "requestId", "correlationId"]);
  for (const key of ["requestId", "correlationId"]) if (row[key] !== undefined &&
      (typeof row[key] !== "string" || !(row[key] as string).trim() || (row[key] as string).length > 200)) throw unavailable();
  if (row.ok === true && !("error" in row)) {
    const value = readStrictPassiveRecord(row.value, ["requestId", "taskType", "accepted", "status"]);
    if (Object.keys(value).length !== 4 || typeof value.requestId !== "string" ||
        !/^[A-Za-z0-9._:-]{1,128}$/.test(value.requestId) || [".", ".."].includes(value.requestId) ||
        value.taskType !== "prepare-training-dataset" || value.accepted !== true || !["queued", "running"].includes(value.status as string)) throw unavailable();
  } else if (row.ok === false && !("value" in row)) {
    const error = readStrictPassiveRecord(row.error, ["code", "message", "details", "requestId", "correlationId"]);
    if (!["validation", "unauthorized", "forbidden", "not-found", "conflict", "not-supported", "rate-limited", "timeout",
      "cancelled", "unavailable", "internal", "unknown"].includes(error.code as string) || typeof error.message !== "string" || !error.message.trim()) throw unavailable();
  } else throw unavailable();
  return captured as Readonly<DatasetStartOutcome>;
}
/** Same original durable delivery, with the existing bounded Dataset Start DTO. */
export class OrdinaryDatasetPreparationAutomation extends OrdinaryModelAutomation<DatasetStartOutcome> {
  constructor(admission: DurableAutomationAdmissionPort) {super(admission, datasetAcknowledgement);}
}
