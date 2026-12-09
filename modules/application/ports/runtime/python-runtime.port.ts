import {
  CancelPythonRuntimeTaskResult,
  PythonRuntimeCapabilitiesResult,
  PythonRuntimeHealthCheckResult,
  PythonRuntimeModelStatusResult,
  PythonRuntimeTaskStatusResult,
  StartPythonRuntimeTaskRequest,
  StartPythonRuntimeTaskResult,
  PythonRuntimeUnloadModelsResult
} from "../../../contracts/runtime";
import type { CompletedModelDownload } from "../model";
import type {ModelDownloadSource} from "../../../contracts/model";

/** Trusted in-process business admission. Physical observation never renews it. */
export interface PythonConversationTaskAdmission {
  assertCurrent(): void;
  assertAllowed(): Promise<void>;
}
/** One original operation, captured before dispatch; never serialize or adopt by ID. */
export interface PreparedPythonConversationTask {
  start(): Promise<StartPythonRuntimeTaskResult>;
  read(): Promise<PythonRuntimeTaskStatusResult>;
  cancel(): Promise<CancelPythonRuntimeTaskResult>;
  isSettled(): boolean;
  refreshSettlement(): Promise<boolean>;
  /** Close only genuinely unissued preparation, without IO or cancellation. */
  releaseUnused(): boolean;
}

/** Fixed Context purpose; supplied only through trusted in-process composition. */
export interface PythonContextTaskAdmission extends PythonConversationTaskAdmission {}
/** Original Context model/resource completion, separate from approved result access. */
export interface PreparedPythonContextTask extends PreparedPythonConversationTask {}

/** Fixed structural-validation purpose, never supplied in client JSON. */
export interface PythonValidationTaskAdmission extends PythonConversationTaskAdmission {}
export interface PreparedPythonValidationTask extends PreparedPythonConversationTask {}

/** Fixed ordinary-download purpose; approved source transfer remains a separate owner. */
export interface PythonModelDownloadTaskAdmission extends PythonConversationTaskAdmission {}
export interface PreparedPythonModelDownloadTask extends PreparedPythonConversationTask {}

/** Fixed normal-training purpose; the approved-local channel stays distinct. */
export interface PythonOrdinaryTrainingTaskAdmission extends PythonConversationTaskAdmission {}
export interface PreparedPythonOrdinaryTrainingTask extends PreparedPythonConversationTask {}

/** Fixed ordinary Dataset preparation; approved-local admission remains distinct. */
export interface PythonDatasetTaskAdmission extends PythonConversationTaskAdmission {}
export interface PreparedPythonDatasetTask extends PreparedPythonConversationTask {}

export interface PythonRuntimePort {
  prepareDatasetTask?(request: StartPythonRuntimeTaskRequest, admission: PythonDatasetTaskAdmission):
    Promise<PreparedPythonDatasetTask | undefined>;
  prepareOrdinaryTrainingTask?(request: StartPythonRuntimeTaskRequest, admission: PythonOrdinaryTrainingTaskAdmission):
    Promise<PreparedPythonOrdinaryTrainingTask | undefined>;
  prepareModelDownloadTask?(request: StartPythonRuntimeTaskRequest, admission: PythonModelDownloadTaskAdmission):
    Promise<PreparedPythonModelDownloadTask | undefined>;
  prepareValidationTask?(request: StartPythonRuntimeTaskRequest, admission: PythonValidationTaskAdmission):
    Promise<PreparedPythonValidationTask | undefined>;
  /** Missing/healthy legacy capability grants no physical completion credit. */
  prepareContextTask?(request: StartPythonRuntimeTaskRequest, admission: PythonContextTaskAdmission):
    Promise<PreparedPythonContextTask | undefined>;
  /** Undefined denotes explicit legacy support only, with no physical credit. */
  prepareConversationTask?(request: StartPythonRuntimeTaskRequest, admission: PythonConversationTaskAdmission):
    Promise<PreparedPythonConversationTask | undefined>;
  startTask(request: StartPythonRuntimeTaskRequest): Promise<StartPythonRuntimeTaskResult>;
  /** Internal Context start preserving noninstalling policy through owned recovery. */
  startTaskWithoutInstalling?(request: StartPythonRuntimeTaskRequest): Promise<StartPythonRuntimeTaskResult>;
  readTaskStatus(requestId: string): Promise<PythonRuntimeTaskStatusResult>;
  cancelTask(requestId: string): Promise<CancelPythonRuntimeTaskResult>;
  getHealthStatus(): Promise<PythonRuntimeHealthCheckResult>;
  getCapabilities(): Promise<PythonRuntimeCapabilitiesResult>;
  ensureModelDownloaded(request: {
    provider: "transformers";
    modelId: string;
    revision?: string;
    sourceManifest?: {readonly source: ModelDownloadSource; readonly manifestDigest: string};
    inferenceMode?: string;
    taskTags?: string[];
    artifactForm?: string;
  }): Promise<{
    provider: "transformers";
    modelId: string;
    revision?: string;
    verifiedManifestDigest?: string;
    downloaded: boolean;
    fromCache: boolean;
    localPath?: string;
  }>;
  /** Manifest tasks require their exact trusted accepted-start expectation. */
  resolveModelDownloadTaskResult(payload: unknown,
    expectedManifest?: {readonly source: ModelDownloadSource; readonly manifestDigest: string}): Promise<CompletedModelDownload>;
  getModelStatus(): Promise<PythonRuntimeModelStatusResult>;
  unloadModels(): Promise<PythonRuntimeUnloadModelsResult>;
}
