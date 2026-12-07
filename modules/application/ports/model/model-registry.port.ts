import type {
  DeleteModelRecordRequest,
  DeleteModelRecordResult,
  ListModelsRequest,
  ListModelsResult,
  ModelInventoryRecord,
  RegisterDownloadedModelRequest,
  RegisterDownloadedModelResult,
  RegisterGeneratedModelRequest,
  RegisterGeneratedModelResult,
  SaveModelReferenceRequest,
  SaveModelReferenceResult,
  UpdateModelRecordRequest,
  UpdateModelRecordResult,
  ValidateModelResult,
} from "../../../contracts/model";
import type { WorkspaceId } from "../../../contracts/workspace";
import type {WorkspaceRepository} from "../workspace";
import type {WorkspaceOperationAuthorizationPort} from "../security";

/** Original attempt-local domain policy ports; never a native database/transaction. */
export interface ModelValidationPolicyContext {
  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">;
  readonly authorization: WorkspaceOperationAuthorizationPort;
}

/** Private persisted-record selection; the revision is metadata, never file custody. */
export interface ModelValidationRecordSelection {
  readonly model: ModelInventoryRecord;
  readonly revision: string;
}
export interface ApplyModelValidationResultRequest {
  readonly workspaceId: WorkspaceId;
  readonly modelRecordId: string;
  readonly expectedRevision: string;
  readonly result: ValidateModelResult;
  /** Original internal actor/host control; never a client or persisted field. */
  readonly control: {assertCurrent(): void; assertAllowed(context?: ModelValidationPolicyContext): Promise<void>};
}

export interface ModelRegistryPort {
  /** Recorded metadata only; no model discovery or runtime initialization. */
  readModelValidationSelection?(workspaceId: WorkspaceId, modelRecordId: string): Promise<ModelValidationRecordSelection | undefined>;
  /** Compare the original complete record within the existing atomic write boundary. */
  applyValidationResultIfCurrent?(request: ApplyModelValidationResultRequest): Promise<UpdateModelRecordResult>;
  /** Persisted workspace metadata only. Never discover files or resolve a runtime. */
  readRecordedModel?(workspaceId: WorkspaceId, modelRecordId: string): Promise<ModelInventoryRecord | undefined>;
  readModelSummary?(workspaceId: WorkspaceId): Promise<{readonly modelsInstalled: number; readonly modelsTrained: number}>;
  listModels(request: ListModelsRequest): Promise<ListModelsResult>;
  getModelRecord(workspaceId: WorkspaceId, modelRecordId: string): Promise<ModelInventoryRecord | undefined>;
  saveModelReference(request: SaveModelReferenceRequest): Promise<SaveModelReferenceResult>;
  registerDownloadedModel(request: RegisterDownloadedModelRequest): Promise<RegisterDownloadedModelResult>;
  registerGeneratedModel(request: RegisterGeneratedModelRequest): Promise<RegisterGeneratedModelResult>;
  updateModelRecord(request: UpdateModelRecordRequest): Promise<UpdateModelRecordResult>;
  deleteModelRecord(request: DeleteModelRecordRequest): Promise<DeleteModelRecordResult>;
}
