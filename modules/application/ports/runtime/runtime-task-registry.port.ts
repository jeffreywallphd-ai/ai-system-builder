import type {CompletedModelDownload} from "../model";
import type {
  CancelRuntimeTaskResult,
  RuntimeTaskListRequest,
  RuntimeTaskListResult,
  RuntimeTaskStatusRecord,
  StartRuntimeTaskRequest,
  StartRuntimeTaskResult,
} from "../../../contracts/runtime";

/** Unavailable proves no business task dispatch; thrown/unknown outcomes do not. */
export type InstalledRuntimeTaskStart =
  | { kind: "accepted"; value: StartRuntimeTaskResult }
  | { kind: "unavailable" }
  | { kind: "unconfirmed" };

/** Original trusted business admission, never serialized or reconstructed from an ID. */
export interface RuntimeContextTaskAdmission {
  assertCurrent(): void;
  assertAllowed(): Promise<void>;
}
/** One original Context operation; physical completion is separate from result access. */
export interface PreparedRuntimeContextTask {
  start(): Promise<StartRuntimeTaskResult>;
  read(): Promise<RuntimeTaskStatusRecord>;
  cancel(): Promise<CancelRuntimeTaskResult>;
  isSettled(): boolean;
  refreshSettlement(): Promise<boolean>;
  releaseUnused(): boolean;
}

/** Fixed original structural validation; no serialized authority or purpose. */
export interface RuntimeValidationTaskAdmission extends RuntimeContextTaskAdmission {}
export interface PreparedRuntimeValidationTask extends PreparedRuntimeContextTask {}

/** Fixed ordinary download; the local-path result stays on this private handle. */
export interface RuntimeModelDownloadTaskAdmission extends RuntimeContextTaskAdmission {}
export interface PreparedRuntimeModelDownloadTask extends PreparedRuntimeContextTask {
  readCompleted(): Promise<CompletedModelDownload | undefined>;
}

/** Fixed normal training; private approved-local sessions stay separate. */
export interface RuntimeOrdinaryTrainingTaskAdmission extends RuntimeContextTaskAdmission {}
export interface PreparedRuntimeOrdinaryTrainingTask extends PreparedRuntimeContextTask {}

/** Existing image runtime only. The original handle owns physical completion;
 * public status and cancellation replies cannot replace its cached witness. */
export interface RuntimeImageTaskAdmission extends RuntimeContextTaskAdmission {}
export interface PreparedRuntimeImageTask extends PreparedRuntimeContextTask {}

/** Fixed original Dataset preparation, with no artifact/review/Save authority. */
export interface RuntimeDatasetTaskAdmission extends RuntimeContextTaskAdmission {}
export interface PreparedRuntimeDatasetTask extends PreparedRuntimeContextTask {}

export interface RuntimeTaskRegistryPort {
  prepareDatasetTask?(request: StartRuntimeTaskRequest, admission: RuntimeDatasetTaskAdmission): Promise<PreparedRuntimeDatasetTask | undefined>;
  prepareImageTask?(request: StartRuntimeTaskRequest, admission: RuntimeImageTaskAdmission): Promise<PreparedRuntimeImageTask | undefined>;
  prepareOrdinaryTrainingTask?(request: StartRuntimeTaskRequest, admission: RuntimeOrdinaryTrainingTaskAdmission): Promise<PreparedRuntimeOrdinaryTrainingTask | undefined>;
  prepareModelDownloadTask?(request: StartRuntimeTaskRequest, admission: RuntimeModelDownloadTaskAdmission): Promise<PreparedRuntimeModelDownloadTask | undefined>;
  prepareValidationTask?(request: StartRuntimeTaskRequest, admission: RuntimeValidationTaskAdmission): Promise<PreparedRuntimeValidationTask | undefined>;
  /** Ordinary readiness policy; absent support supplies no completion proof. */
  prepareContextTask?(request: StartRuntimeTaskRequest, admission: RuntimeContextTaskAdmission): Promise<PreparedRuntimeContextTask | undefined>;
  /** Existing environment only, with no ordinary-readiness or install fallback. */
  prepareContextTaskWithoutInstalling?(request: StartRuntimeTaskRequest, admission: RuntimeContextTaskAdmission): Promise<PreparedRuntimeContextTask | undefined>;
  startTask(request: StartRuntimeTaskRequest): Promise<StartRuntimeTaskResult>;
  /** Internal existing-environment capability, never a client install-policy flag. */
  startTaskWithoutInstalling?(request: StartRuntimeTaskRequest): Promise<InstalledRuntimeTaskStart>;
  getTaskStatus(requestId: string): Promise<RuntimeTaskStatusRecord>;
  cancelTask(requestId: string): Promise<CancelRuntimeTaskResult>;
  listTasks(request: RuntimeTaskListRequest): Promise<RuntimeTaskListResult>;
}
