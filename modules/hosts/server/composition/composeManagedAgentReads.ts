import {composeOriginalHeadlessReadLifetime} from "../../shared/composition/composeOriginalHeadlessReadLifetime";
import type {OriginalModelInvocationCapture} from "../../shared/composition/originalModelInvocationScope";
import {isHeadlessSystemOperationReadOperation, HEADLESS_SYSTEM_OPERATION_READ_OPERATIONS} from "../../../contracts/headless";
import {captureHeadlessSystemOperationReadRequest, composeHeadlessSystemOperationRead, type GetHeadlessSystemOperationReadMetadata} from "../../shared/composition/headlessSystemOperationRead";
import {isHeadlessSystemReleaseReadOperation} from "../../../contracts/headless";
import {captureHeadlessSystemReleaseReadRequest, composeHeadlessSystemReleaseRead, type GetHeadlessSystemReleasePreparation} from "../../shared/composition/headlessSystemReleasePreparation";
import {captureHeadlessSystemDesignPreparationRequest, composeHeadlessSystemDesignRead, type GetHeadlessSystemDesignPreparation} from "../../shared/composition/headlessSystemDesignChanges";
import {captureHeadlessSystemBuildPreparationRequest, composeHeadlessSystemBuildRead, type GetHeadlessSystemBuildPreparation} from "../../shared/composition/headlessSystemBuildPreparation";
import {captureHeadlessSystemLifecycleInputsRequest, composeHeadlessSystemLifecycleRead, type GetHeadlessSystemLifecycleInputs} from "../../shared/composition/headlessSystemLifecycleInputs";
import {captureHeadlessAssetTrustRequest, type ReadHeadlessAssetTrustUseCase} from "../../../application/use-cases/asset/headless-asset-trust.use-case";
import {HEADLESS_ASSET_TRUST_OPERATION} from "../../../contracts/headless";
import {readHeadlessAssetTrustResult} from "../../shared/composition/headlessAssetTrust";
import {captureHeadlessAssetDraftReadRequest, type ReadHeadlessAssetDraftInputsUseCase} from "../../../application/use-cases/asset/headless-asset-draft-inputs.use-case";
import {isHeadlessAssetDraftInputOperation, HEADLESS_ASSET_DRAFT_INPUT_OPERATIONS} from "../../../contracts/headless";
import {readHeadlessAssetDraftInputsResult} from "../../shared/composition/headlessAssetDraftInputs";
import type {GetHeadlessModelTrainingInputs} from "../../shared/composition/headlessModelTrainingReview";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {captureHeadlessAssetMetadataRequest, type ReadHeadlessAssetMetadataUseCase} from "../../../application/use-cases/asset/headless-asset-metadata.use-case";
import {captureHeadlessAssetPlanningReadRequest, type ReadHeadlessAssetPlanInputsUseCase} from "../../../application/use-cases/asset/headless-asset-plan-inputs.use-case";
import {HEADLESS_ASSET_PLAN_INPUT_OPERATIONS, isHeadlessAssetPlanInputOperation} from "../../../contracts/headless";
import {readHeadlessAssetPlanInputsResult} from "../../shared/composition/headlessAssetPlanInputs";
import {isHeadlessAssetReadOperation} from "../../../contracts/headless";
import {readHeadlessAssetMetadataResult} from "../../shared/composition/headlessAssetMetadata";
import {captureHeadlessAssetCompositionPreviewRequest, type PreviewHeadlessAssetCompositionUseCase} from "../../../application/use-cases/asset/headless-asset-composition-preview.use-case";
import {HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION, headlessAssetPreviewNeedsModelRead} from "../../../contracts/headless";
import {readHeadlessAssetCompositionPreviewResult} from "../../shared/composition/headlessAssetCompositionPreview";
import {captureHeadlessTrainingMethod} from "../../shared/composition/headlessTrainingPlanInputs";
import {readHeadlessModelTrainingInputsRequest, readHeadlessModelTrainingInputsResult} from "../../../contracts/headless";
import type {PreviewHeadlessContextInputsUseCase} from "../../../application/use-cases/context-management/headless-context-preview.use-case";
import type {ReadHeadlessContextTaskUseCase} from "../../../application/use-cases/context-management";
import type {ReadHeadlessContextSavedUseCase} from "../../../application/use-cases/context-management";
import type {ReadHeadlessContextRebuildUseCase} from "../../../application/use-cases/context-management";
import type {PreviewHeadlessContextQueryUseCase} from "../../../application/use-cases/context-management";
import {isHeadlessContextReadOperation, readHeadlessContextModels, readHeadlessContextPreview} from "../../../contracts/headless";
import {isHeadlessModelReadOperation, readHeadlessModelMetadataRequest, readHeadlessModelInventory, readHeadlessModelRecord} from "../../../contracts/headless";
import type {ReadHeadlessModelMetadataUseCase} from "../../../application/use-cases/model";
import type {PreviewHeadlessModelSourceUseCase} from "../../../application/use-cases/model";
import {readHeadlessModelSourcePreviewRequest} from "../../../contracts/headless";
import {readVerifiedHeadlessModelSourcePreview} from "../../shared/composition/headlessModelSourcePreview";
import {isHeadlessReadCurrent} from "../../shared/composition/headlessReadCurrent";
import {readHeadlessModelTaskRequest, readHeadlessModelTaskValue, isHeadlessModelTaskReadOperation,
  readHeadlessModelDownloadReviewRequest, readHeadlessModelDownloadReviewResult} from "../../../contracts/headless";
import type {OwnedHeadlessModelTaskReader, OwnedHeadlessModelCompletionReader} from "../../shared/composition/headlessModelDownloadTasks";
import type {OwnedHeadlessTrainingTaskReader, OwnedHeadlessTrainingCompletionReader} from "../../shared/composition/headlessModelTrainingTasks";
import {copyHeadlessModelPlanData} from "../../shared/composition/headlessModelDownloadReview";
import {readHeadlessTrainingTaskReadRequest, readHeadlessTrainingTaskReadResult, readHeadlessTrainingCompletionRequest, readHeadlessTrainingCompletionResult} from "../../../contracts/headless";
import type { OrganizationRequestContextProviderPort } from "../../../application/ports/organization";
import type { WorkspaceOperationAuthorizationPort } from "../../../application/ports/security";
import type { WorkspaceRepository } from "../../../application/ports/workspace";
import type {ReadHeadlessSettingsReadinessUseCase} from "../../../application/use-cases/workspace/read-headless-settings-readiness.use-case";
import {readHeadlessSettingsReadinessValue} from "../../../contracts/headless";
import { ReadHeadlessIngestionStatusUseCase } from "../../../application/use-cases/ingestion-acquisition/headless-ingestion-status.use-case";
import type { ReadHeadlessDatasetMetadataUseCase } from "../../../application/use-cases/dataset-version/headless-dataset-metadata.use-case";
import type {PrepareHeadlessDatasetInputsUseCase} from "../../../application/use-cases/ingestion-acquisition/headless-dataset-preparation.use-case";
import type {ReadHeadlessDatasetTaskStatusUseCase} from "../../../application/use-cases/ingestion-acquisition/headless-dataset-task-status.use-case";
import type {ReadHeadlessDatasetTaskReviewUseCase} from "../../../application/use-cases/ingestion-acquisition/headless-dataset-task-review.use-case";
import { HEADLESS_CONTRACT_VERSION, isHeadlessDataReadOperation, readHeadlessDatasetPreparationPreview, type HeadlessHostIncarnationId, type HeadlessReadRequest,
  type HeadlessReadResult, type HeadlessSystemManagementRequest } from "../../../contracts/headless";
import type { OrganizationRequestContext } from "../../../contracts/organization";
import type { WorkspaceId } from "../../../contracts/workspace";
import type { SystemBuilderCompositionRoot } from "../../shared/composition/composeSystemBuilder";
import type {HeadlessWorkflowMetadataUseCase} from "../../../application/use-cases/system-run-workflow/headless-workflow-metadata.use-case";
import type {HeadlessConversationStatusUseCase} from "../../../application/use-cases/system-run-workflow/headless-conversation-status.use-case";
import type {OrganizationRole} from "../../../contracts/organization";
import {isDesktopHeadlessClientId, parseHeadlessReadRequest} from "../../../contracts/headless";
import {HEADLESS_IMAGE_OPERATIONS,type HeadlessImageOperation} from "../../../contracts/headless";
import {originalModelMethod,observeOriginalModelPromise} from "../../../application/use-cases/model/original-model-task-support";
import {SYSTEM_FOUNDATION_CURRENT_PACK_VERSION, SYSTEM_FOUNDATION_PACK_ID}
  from "../../../application/services/asset-packs/system-packs/system-foundation-pack.constants";

const denied = {ok: false, code: "headless.forbidden"} as const;
const unavailable = {ok: false, code: "headless.unavailable"} as const;
function isWorkflowRead(operation: HeadlessReadRequest["operation"]):
  operation is "workflows.list" | "workflows.prepare" | "conversation-tasks.read" {
  return operation === "workflows.list" || operation === "workflows.prepare" || operation === "conversation-tasks.read";
}

export function composeManagedAgentReads(options: {
  readonly originalModelInvocationCapture?: OriginalModelInvocationCapture;
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">;
  readonly contexts: OrganizationRequestContextProviderPort;
  readonly authorization: WorkspaceOperationAuthorizationPort;
  readonly systems: Pick<SystemBuilderCompositionRoot["useCases"], "listTemplates" | "read">;
  readonly allowWorkspaceActions?: boolean;
  readonly settingsReadiness?: Pick<ReadHeadlessSettingsReadinessUseCase, "execute">;
  readonly getImageOperations?:()=>readonly HeadlessImageOperation[]|undefined;
  /** Original read projections only; these factories must not start runtime work. */
  readonly getWorkflowMetadata?: () => Promise<Pick<HeadlessWorkflowMetadataUseCase, "list" | "prepare">>;
  readonly readWorkflowRole?: (identity: Pick<OrganizationRequestContext, "organizationId" | "principalId">) => Promise<OrganizationRole | undefined>;
  readonly canDiscoverApprovedTurns?: (workspaceId: WorkspaceId,
    identity: Pick<OrganizationRequestContext, "organizationId" | "principalId"> & { readonly purpose?: "agent" | "plan-review"; readonly registeredClientId?: string },
    current: () => boolean) => Promise<boolean>;
  readonly getConversationStatus?: () => Promise<Pick<HeadlessConversationStatusUseCase, "read">>;
  readonly ingestionTasks?: ConstructorParameters<typeof ReadHeadlessIngestionStatusUseCase>[0];
  readonly getDatasetQueries?: () => Promise<Pick<ReadHeadlessDatasetMetadataUseCase, "execute">>;
  readonly getContextInputs?: () => Promise<Pick<PreviewHeadlessContextInputsUseCase, "execute">>;
  readonly getModelMetadata?: () => Promise<Pick<ReadHeadlessModelMetadataUseCase, "execute">>;
  readonly getSystemLifecycleInputs?: GetHeadlessSystemLifecycleInputs;
  readonly getSystemDesignPreparation?: GetHeadlessSystemDesignPreparation;
  readonly getSystemBuildPreparation?: GetHeadlessSystemBuildPreparation;
  readonly getSystemReleasePreparation?: GetHeadlessSystemReleasePreparation;
  readonly getSystemOperationMetadata?: GetHeadlessSystemOperationReadMetadata;
  readonly getAssetMetadata?: () => Promise<Pick<ReadHeadlessAssetMetadataUseCase, "execute">>;
  readonly getAssetCompositionPreview?: () => Promise<Pick<PreviewHeadlessAssetCompositionUseCase, "execute">>;
  readonly getAssetPlanInputs?: () => Promise<Pick<ReadHeadlessAssetPlanInputsUseCase, "execute">>;
  readonly getAssetTrust?: () => Promise<Pick<ReadHeadlessAssetTrustUseCase, "execute">>;
  readonly getAssetDraftInputs?: () => Promise<Pick<ReadHeadlessAssetDraftInputsUseCase, "execute">>;
  readonly readModelTask?: OwnedHeadlessModelTaskReader;
  readonly readModelCompletion?: OwnedHeadlessModelCompletionReader;
  readonly getTrainingInputs?: GetHeadlessModelTrainingInputs;
  readonly readTrainingTask?: OwnedHeadlessTrainingTaskReader;
  readonly readTrainingReview?: OwnedHeadlessTrainingCompletionReader;
  readonly getModelSource?: () => Promise<Pick<PreviewHeadlessModelSourceUseCase, "execute">>;
  readonly getContextTask?: () => Promise<Pick<ReadHeadlessContextTaskUseCase, "execute">>;
  readonly getContextSaved?: () => Promise<Pick<ReadHeadlessContextSavedUseCase, "execute">>;
  readonly getContextRebuildInputs?: () => Promise<Pick<ReadHeadlessContextRebuildUseCase, "execute">>;
  readonly getContextQueryPreview?: () => Promise<Pick<PreviewHeadlessContextQueryUseCase, "execute">>;
  readonly getDatasetInputs?: () => Promise<Pick<PrepareHeadlessDatasetInputsUseCase, "execute">>;
  readonly getDatasetTaskStatus?: () => Promise<Pick<ReadHeadlessDatasetTaskStatusUseCase, "execute">>;
  readonly getDatasetTaskReview?: () => Promise<Pick<ReadHeadlessDatasetTaskReviewUseCase, "execute">>;
}) {
  const workspaceActions = options.allowWorkspaceActions === true;
  const settingsReadiness = options.settingsReadiness?.execute.bind(options.settingsReadiness);
  const getTrainingInputs = captureHeadlessTrainingMethod<GetHeadlessModelTrainingInputs>(options, "getTrainingInputs");
  const getImageOperations=originalModelMethod(options,"getImageOperations");
  const getSystemLifecycleInputs = captureHeadlessTrainingMethod<GetHeadlessSystemLifecycleInputs>(options, "getSystemLifecycleInputs");
  const readSystemLifecycle = composeHeadlessSystemLifecycleRead({hostIncarnationId: options.hostIncarnationId, getInputs: getSystemLifecycleInputs, workspaces: options.workspaces, authorization: options.authorization});
  const getSystemDesignPreparation = captureHeadlessTrainingMethod<GetHeadlessSystemDesignPreparation>(options, "getSystemDesignPreparation");
  const getSystemBuildPreparation = captureHeadlessTrainingMethod<GetHeadlessSystemBuildPreparation>(options, "getSystemBuildPreparation");
  const getSystemReleasePreparation = captureHeadlessTrainingMethod<GetHeadlessSystemReleasePreparation>(options, "getSystemReleasePreparation");
  const getSystemOperationMetadata = captureHeadlessTrainingMethod<GetHeadlessSystemOperationReadMetadata>(options, "getSystemOperationMetadata");
  const readSystemOperation = composeHeadlessSystemOperationRead({hostIncarnationId: options.hostIncarnationId, getMetadata: getSystemOperationMetadata, workspaces: options.workspaces, authorization: options.authorization});
  const readSystemDesign = composeHeadlessSystemDesignRead({hostIncarnationId: options.hostIncarnationId, getPreparation: getSystemDesignPreparation, workspaces: options.workspaces, authorization: options.authorization});
  const readSystemBuild = composeHeadlessSystemBuildRead({hostIncarnationId: options.hostIncarnationId, getPreparation: getSystemBuildPreparation, workspaces: options.workspaces, authorization: options.authorization});
  const readSystemRelease = composeHeadlessSystemReleaseRead({hostIncarnationId: options.hostIncarnationId, getPreparation: getSystemReleasePreparation, workspaces: options.workspaces, authorization: options.authorization});
  const getAssetMetadata = captureHeadlessTrainingMethod<NonNullable<typeof options.getAssetMetadata>>(options, "getAssetMetadata");
  const getAssetCompositionPreview = captureHeadlessTrainingMethod<NonNullable<typeof options.getAssetCompositionPreview>>(options, "getAssetCompositionPreview");
  const getAssetPlanInputs = captureHeadlessTrainingMethod<NonNullable<typeof options.getAssetPlanInputs>>(options, "getAssetPlanInputs");
  const getAssetTrust = captureHeadlessTrainingMethod<NonNullable<typeof options.getAssetTrust>>(options, "getAssetTrust");
  const getAssetDraftInputs = captureHeadlessTrainingMethod<NonNullable<typeof options.getAssetDraftInputs>>(options, "getAssetDraftInputs");
  const trainingContext = captureHeadlessTrainingMethod<OrganizationRequestContextProviderPort["getCurrentOrganizationContext"]>(options.contexts, "getCurrentOrganizationContext");
  const readModelTask = options.readModelTask;
  const readModelCompletion = options.readModelCompletion;
  const trainingReader = options.readTrainingTask;
  const readTrainingTask = trainingReader?.bind(options);
  const completionReader = options.readTrainingReview;
  const readTrainingReview = completionReader?.bind(options);
  const getWorkflowMetadata = options.getWorkflowMetadata?.bind(options);
  const readWorkflowRole = options.readWorkflowRole?.bind(options);
  const canDiscoverApprovedTurns = options.canDiscoverApprovedTurns?.bind(options);
  const getConversationStatus = options.getConversationStatus?.bind(options);
  return composeOriginalHeadlessReadLifetime(options, async (request: HeadlessReadRequest, suppliedIdentity: Pick<OrganizationRequestContext, "principalId" | "organizationId"> &
    { readonly purpose?: "agent" | "plan-review"; readonly registeredClientId?: string; readonly modelSourceRead?: true },
    isCurrent: () => boolean): Promise<HeadlessReadResult> => {
    try {
      if (types.isProxy(request)) return {ok: false, code: "headless.invalid-request"};
      const envelope = readStrictPassiveRecord(request, ["version", "operation", "input"]);
      if (envelope.operation === "workspaces.status" || envelope.operation === "plan.capabilities" || envelope.operation === "settings.readiness") {
        if (envelope.operation === "settings.readiness" && types.isProxy(envelope.input)) return {ok: false, code: "headless.invalid-request"};
        const parsed = parseHeadlessReadRequest(request, options.hostIncarnationId);
        if (!parsed.ok) return parsed;
        request = parsed.request;
      } else if (isHeadlessSystemOperationReadOperation(envelope.operation)) {
        const parsed = captureHeadlessSystemOperationReadRequest(request, options.hostIncarnationId);
        if (!parsed.ok) return parsed; request = parsed.request;
      } else if (isHeadlessSystemReleaseReadOperation(envelope.operation)) {
        const parsed = captureHeadlessSystemReleaseReadRequest(request, options.hostIncarnationId);
        if (!parsed.ok) return parsed; request = parsed.request;
      } else if (envelope.operation === "systems.prepare-build") {
        const parsed = captureHeadlessSystemBuildPreparationRequest(request, options.hostIncarnationId);
        if (!parsed.ok) return parsed; request = parsed.request;
      } else if (envelope.operation === "systems.prepare-design-change") {
        const parsed = captureHeadlessSystemDesignPreparationRequest(request, options.hostIncarnationId);
        if (!parsed.ok) return parsed; request = parsed.request;
      } else if (envelope.operation === "systems.lifecycle-inputs") {
        const parsed = captureHeadlessSystemLifecycleInputsRequest(request, options.hostIncarnationId);
        if (!parsed.ok) return parsed; request = parsed.request;
      } else if (envelope.operation === HEADLESS_ASSET_TRUST_OPERATION) {
        const parsed = captureHeadlessAssetTrustRequest(request, options.hostIncarnationId);
        if (!parsed.ok) return parsed; request = parsed.request;
      } else if (isHeadlessAssetDraftInputOperation(envelope.operation)) {
        const parsed = captureHeadlessAssetDraftReadRequest(request, options.hostIncarnationId);
        if (!parsed.ok) return parsed; request = parsed.request;
      } else if (isHeadlessAssetPlanInputOperation(envelope.operation)) {
        const parsed = captureHeadlessAssetPlanningReadRequest(request, options.hostIncarnationId);
        if (!parsed.ok) return parsed;
        request = parsed.request;
      } else if (envelope.operation === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION) {
        const parsed = captureHeadlessAssetCompositionPreviewRequest(request, options.hostIncarnationId);
        if (!parsed.ok) return parsed;
        request = parsed.request;
      } else if (isHeadlessAssetReadOperation(envelope.operation)) {
        const parsed = captureHeadlessAssetMetadataRequest(request, options.hostIncarnationId);
        if (!parsed.ok) return parsed;
        request = parsed.request;
        if (request.operation === "assets.read") Object.freeze(request.input.definitionRef);
        Object.freeze(request.input); Object.freeze(request);
      }
    } catch {return {ok: false, code: "headless.invalid-request"};}
    const identity = {organizationId: suppliedIdentity.organizationId, principalId: suppliedIdentity.principalId,
      purpose: suppliedIdentity.purpose, registeredClientId: suppliedIdentity.registeredClientId, modelSourceRead: suppliedIdentity.modelSourceRead};
    const sameIdentity = () => suppliedIdentity.organizationId === identity.organizationId && suppliedIdentity.principalId === identity.principalId &&
      suppliedIdentity.purpose === identity.purpose && suppliedIdentity.registeredClientId === identity.registeredClientId && suppliedIdentity.modelSourceRead === identity.modelSourceRead;
    const current = () => {
      if (!sameIdentity() || !isHeadlessReadCurrent(isCurrent)) return false;
      const context = options.contexts.getCurrentOrganizationContext();
      return sameIdentity() && context?.principalId === identity.principalId && context.organizationId === identity.organizationId;
    };
    if (!current()) return denied;
    let workflowRequest: ReturnType<typeof parseHeadlessReadRequest> | undefined;
    if (isWorkflowRead(request.operation)) {
      try {workflowRequest = parseHeadlessReadRequest(copyHeadlessModelPlanData(request), options.hostIncarnationId);}
      catch {return unavailable;}
      if (!workflowRequest.ok) return workflowRequest;
      if (workflowRequest.request.operation === "workflows.prepare") Object.freeze(workflowRequest.request.input.source);
      Object.freeze(workflowRequest.request.input); Object.freeze(workflowRequest.request);
    }
    let trainingInputsRequest: ReturnType<typeof readHeadlessModelTrainingInputsRequest> | undefined;
    if (request.operation === "models.preview-training-inputs") {
      try {trainingInputsRequest = readHeadlessModelTrainingInputsRequest(copyHeadlessModelPlanData(request), options.hostIncarnationId);}
      catch {return unavailable;}
      if (!trainingInputsRequest.ok) return trainingInputsRequest;
      Object.freeze(trainingInputsRequest.request.input.model);
      Object.freeze(trainingInputsRequest.request.input.dataset);
      Object.freeze(trainingInputsRequest.request.input); Object.freeze(trainingInputsRequest.request);
    }
    const trainingRequest = request.operation === "models.review-training"
      ? readHeadlessTrainingCompletionRequest(copyHeadlessModelPlanData(request), options.hostIncarnationId) : request.operation === "models.training-task"
      ? readHeadlessTrainingTaskReadRequest(copyHeadlessModelPlanData(request), options.hostIncarnationId) : undefined;
    if (trainingRequest && !trainingRequest.ok) return trainingRequest;
    const taskRequest = request.operation === "models.task" ? readHeadlessModelTaskRequest(request, options.hostIncarnationId) : undefined;
    if (taskRequest && !taskRequest.ok) return taskRequest;
    const reviewRequest = request.operation === "models.review-download" ? readHeadlessModelDownloadReviewRequest(request, options.hostIncarnationId) : undefined;
    if (reviewRequest && !reviewRequest.ok) return reviewRequest;
    const modelRequest = isHeadlessModelReadOperation(request.operation) ? readHeadlessModelMetadataRequest(request, options.hostIncarnationId) : undefined;
    const sourceRequest = request.operation === "models.preview-source" ? readHeadlessModelSourcePreviewRequest(request, options.hostIncarnationId) : undefined;
    if (sourceRequest && !sourceRequest.ok) return sourceRequest;
    if (sourceRequest?.ok) {Object.freeze(sourceRequest.request.input); Object.freeze(sourceRequest.request);}
    if (modelRequest && !modelRequest.ok) return modelRequest;
    if (modelRequest?.ok) {
      Object.freeze(modelRequest.request.input);
      Object.freeze(modelRequest.request);
    }
    const capturedRequest = trainingInputsRequest?.ok ? trainingInputsRequest.request : workflowRequest?.ok ? workflowRequest.request : trainingRequest?.ok ? trainingRequest.request : reviewRequest?.ok ? reviewRequest.request : taskRequest?.ok ? taskRequest.request : sourceRequest?.ok ? sourceRequest.request : modelRequest?.ok ? modelRequest.request : request;
    const {operation, input} = capturedRequest;
    const previewNeedsModel = capturedRequest.operation === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION && headlessAssetPreviewNeedsModelRead(capturedRequest.input.selection);
    if (operation === "host.describe") {
      let imageOperations:HeadlessImageOperation[]|undefined;
      if(identity.purpose==="plan-review"&&isDesktopHeadlessClientId(identity.registeredClientId)&&getImageOperations){
        let raw:unknown;
        try{
          if(originalModelMethod(options,"getImageOperations")!==getImageOperations)return denied;
          raw=Reflect.apply(getImageOperations,options,[]);
          if(raw!==undefined){const copied=copyHeadlessModelPlanData(raw);
            if(!Array.isArray(copied)||copied.length>HEADLESS_IMAGE_OPERATIONS.length||new Set(copied).size!==copied.length||
                copied.some(value=>!HEADLESS_IMAGE_OPERATIONS.some(operation=>operation===value)))return unavailable;
            imageOperations=HEADLESS_IMAGE_OPERATIONS.filter(operation=>copied.includes(operation)&&
              (operation!=="models.preview-image-inputs"||identity.modelSourceRead===true));
          }
        }catch{observeOriginalModelPromise(raw,()=>undefined,()=>undefined);return unavailable;}
        if(!current()||originalModelMethod(options,"getImageOperations")!==getImageOperations)return denied;
      }
      // Discovery gives the host identity only. Operator configuration supplies
      // the exact workspace for later requests without enumerating tenant data.
      return {ok: true, operation, value: {version: HEADLESS_CONTRACT_VERSION, hostIncarnationId: options.hostIncarnationId,
        workspaces: [], ...(imageOperations?.length?{imageOperations}:{}), operations: [
          ...(identity.purpose === "agent" && isDesktopHeadlessClientId(identity.registeredClientId) && getWorkflowMetadata && readWorkflowRole ? ["workflows.list", "workflows.prepare"] as const : []),
          ...(identity.purpose === "agent" && isDesktopHeadlessClientId(identity.registeredClientId) && getConversationStatus ? ["conversation-tasks.read"] as const : []),
          ...(identity.purpose === "plan-review" && options.getModelMetadata ? ["models.inventory", "models.record"] as const : []),
          ...(identity.purpose === "plan-review" && getSystemLifecycleInputs ? ["systems.lifecycle-inputs"] as const : []),
          ...(identity.purpose === "plan-review" && getSystemDesignPreparation ? ["systems.prepare-design-change"] as const : []),
          ...(identity.purpose === "plan-review" && getSystemBuildPreparation ? ["systems.prepare-build"] as const : []),
          ...(identity.purpose === "plan-review" && getSystemOperationMetadata ? HEADLESS_SYSTEM_OPERATION_READ_OPERATIONS : []),
          ...(identity.purpose === "plan-review" && getSystemReleasePreparation ? ["systems.prepare-release", "systems.compare-releases"] as const : []),
          ...(identity.purpose === "plan-review" && getAssetMetadata ? ["assets.list", "assets.read"] as const : []),
          ...(identity.purpose === "plan-review" && getAssetCompositionPreview ? [HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION] : []),
          ...(identity.purpose === "plan-review" && getAssetPlanInputs ? HEADLESS_ASSET_PLAN_INPUT_OPERATIONS : []),
          ...(identity.purpose === "plan-review" && getAssetTrust ? [HEADLESS_ASSET_TRUST_OPERATION] : []),
          ...(identity.purpose === "plan-review" && getAssetDraftInputs ? HEADLESS_ASSET_DRAFT_INPUT_OPERATIONS : []),
          ...(identity.purpose === "plan-review" && readModelTask ? ["models.task"] as const : []),
          ...(identity.purpose === "plan-review" && getTrainingInputs && trainingContext ? ["models.preview-training-inputs"] as const : []),
          ...(identity.purpose === "plan-review" && readTrainingTask ? ["models.training-task"] as const : []),
          ...(identity.purpose === "plan-review" && readTrainingReview ? ["models.review-training"] as const : []),
          ...(identity.purpose === "plan-review" && readModelCompletion ? ["models.review-download"] as const : []),
          ...(identity.purpose === "plan-review" && identity.modelSourceRead === true && options.getModelSource ? ["models.preview-source"] as const : []),
          ...(identity.purpose === "plan-review" && options.getContextInputs ? ["context.models", "context.preview-generation"] as const : []),
          ...(identity.purpose === "plan-review" && options.getContextTask ? ["context.task"] as const : []),"host.describe", "templates.list", "systems.read",
          ...(identity.purpose === "plan-review" && options.getContextSaved ? ["context.saved"] as const : []),
          ...(identity.purpose === "plan-review" && options.getContextRebuildInputs ? ["context.preview-rebuild"] as const : []),
          ...(identity.purpose === "plan-review" && options.getContextQueryPreview ? ["context.preview-query"] as const : []),
          ...(identity.purpose === "plan-review" && options.ingestionTasks ? ["data.ingestion-status" as const] : []),
          ...(identity.purpose === "plan-review" && options.getDatasetQueries ? ["data.dataset-versions", "data.compare-dataset-versions"] as const : []),
          ...(identity.purpose === "plan-review" && options.getDatasetInputs ? ["data.preview-dataset-preparation"] as const : []),
          ...(identity.purpose === "plan-review" && options.getDatasetTaskStatus ? ["data.dataset-task-status"] as const : []),
          ...(identity.purpose === "plan-review" && options.getDatasetTaskReview ? ["data.dataset-task-review"] as const : [])]}};
    }
    if (operation !== "settings.readiness" && operation !== "workspaces.status" && operation !== "systems.read-lifecycle" && operation !== "systems.prepare-operation" && operation !== "systems.prepare-release" && operation !== "systems.compare-releases" && operation !== "systems.prepare-build" && operation !== "systems.prepare-design-change" && operation !== "systems.lifecycle-inputs" && operation !== HEADLESS_ASSET_TRUST_OPERATION && operation !== "assets.draft-inputs" && operation !== "assets.prepare-draft-change" && operation !== "assets.prepare-draft-transition" && operation !== "assets.plan-inputs" && operation !== "assets.prepare-plan-change" && operation !== HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION && operation !== "assets.list" && operation !== "assets.read" && operation !== "models.preview-training-inputs" && operation !== "workflows.list" && operation !== "workflows.prepare" && operation !== "conversation-tasks.read" && operation !== "models.review-training" && operation !== "models.training-task" && operation !== "models.task" && operation !== "models.review-download" && operation !== "models.preview-source" && operation !== "models.inventory" && operation !== "models.record" && operation !== "context.preview-query" && operation !== "context.preview-rebuild" && operation !== "context.saved" && operation !== "context.task" && operation !== "context.models" && operation !== "context.preview-generation" && operation !== "templates.list" && operation !== "systems.read" && operation !== "plan.capabilities" &&
        operation !== "data.ingestion-status" && operation !== "data.dataset-versions" && operation !== "data.compare-dataset-versions" &&
        operation !== "data.preview-dataset-preparation" && operation !== "data.dataset-task-status" && operation !== "data.dataset-task-review")
      return {ok: false, code: "headless.unsupported-operation"};
    if (operation === "settings.readiness" && (!settingsReadiness || identity.purpose !== "plan-review" ||
        !isDesktopHeadlessClientId(identity.registeredClientId))) return denied;
    if (isWorkflowRead(operation) && (identity.purpose !== "agent" || !isDesktopHeadlessClientId(identity.registeredClientId))) return denied;
    if ((isHeadlessSystemOperationReadOperation(operation) || (operation === "systems.prepare-release" || operation === "systems.compare-releases") || operation === "systems.prepare-build" || operation === "systems.prepare-design-change" || operation === "systems.lifecycle-inputs" || operation === HEADLESS_ASSET_TRUST_OPERATION || isHeadlessAssetDraftInputOperation(operation) || isHeadlessAssetPlanInputOperation(operation) || operation === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION || isHeadlessAssetReadOperation(operation) || operation === "models.preview-training-inputs" || isHeadlessModelTaskReadOperation(operation) || operation === "models.preview-source" || isHeadlessModelReadOperation(operation) || isHeadlessDataReadOperation(operation) || isHeadlessContextReadOperation(operation) || operation === "context.task" || operation === "context.saved" || operation === "context.preview-query" || operation === "context.preview-rebuild") && identity.purpose !== "plan-review") return denied;
    if (operation === "models.preview-source" && identity.modelSourceRead !== true) return denied;
    if (input.hostIncarnationId !== options.hostIncarnationId) return {ok: false, code: "headless.host-changed"};
    const authorized = async (workspaceId: WorkspaceId,
      requestedOperation: HeadlessReadRequest["operation"] | HeadlessSystemManagementRequest["operation"] | "workspaces.plan-capabilities" = operation,
      requiresEdit = operation === "assets.prepare-plan-change" || (operation === "assets.prepare-draft-change" || operation === "assets.prepare-draft-transition"), queryModel = false) => {
      if (!current()) return false;
      const workspace = await options.workspaces.readWorkspace(workspaceId);
      if (!current() || workspace?.workspaceId !== workspaceId || workspace.organizationId !== identity.organizationId || workspace.status !== "active")
        return false;
      try {
        await options.authorization.authorizeWorkspaceOperation({
          workspace, operation: `headless.${requestedOperation}`,
          requiredScopes: requestedOperation === "workspaces.plan-capabilities" ? ["workspace:read", "workspace:write"]
            : previewNeedsModel ? ["workspace:read", "asset:read", "model:read"] : operation === "models.preview-training-inputs" ? ["workspace:read", "artifact:read", "model:read"] : isWorkflowRead(operation) ? ["workspace:read", "asset:read", "runtime:read"] : operation === "models.preview-source" ? ["workspace:read", "model:read", "provider-credential:use"] : queryModel ? ["workspace:read", "artifact:read", "model:read"] : requiresEdit ? ["workspace:read", "asset:read", "asset:write"]
            : operation === "context.models" || isHeadlessModelTaskReadOperation(operation) || isHeadlessModelReadOperation(operation) ? ["workspace:read", "model:read"]
            : operation === "context.preview-generation" || operation === "context.preview-query" || operation === "context.preview-rebuild" ? ["workspace:read", "artifact:read", "model:read"]
            : operation === "context.task" || operation === "context.saved" ? ["workspace:read", "artifact:read"]
            : isHeadlessDataReadOperation(operation) ? ["workspace:read", "artifact:read"]
            : operation === "settings.readiness" ? ["workspace:read", "settings:read", "runtime:read"]
            : operation === "workspaces.status" ? ["workspace:read"] : ["workspace:read", "asset:read"],
        });
        return current();
      } catch { return false; }
    };
    try {
      if (!await authorized(input.workspaceId) || !current()) return denied;
      if (operation === "workspaces.status") {
        return {ok: true, operation, value: {hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId, status: "active"}};
      }
      if (operation === "settings.readiness" && settingsReadiness) {
        const result = await settingsReadiness(input, () => authorized(input.workspaceId));
        if (!await authorized(input.workspaceId)) return denied;
        if (!result.ok) return result;
        const value = readHeadlessSettingsReadinessValue(result.value, input);
        return value ? {ok: true, operation, value} : unavailable;
      }
      if (operation === "workflows.list" || operation === "workflows.prepare") {
        if (!getWorkflowMetadata || !readWorkflowRole) return {ok: false, code: "headless.unsupported-operation"};
        const actor = Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId});
        const role = await readWorkflowRole(actor);
        if (!role || !current() || !await authorized(input.workspaceId)) return denied;
        const workflows = await getWorkflowMetadata();
        const list = workflows.list.bind(workflows), prepare = workflows.prepare.bind(workflows);
        const allowed = async (id: WorkspaceId) => id === input.workspaceId && current() &&
          await authorized(id) && await readWorkflowRole(actor) === role && current();
        if (!await allowed(input.workspaceId)) return denied;
        const canConverse = async (id: WorkspaceId) => identity.purpose === "agent" &&
          isDesktopHeadlessClientId(identity.registeredClientId) && await allowed(id) &&
          await canDiscoverApprovedTurns?.(id, Object.freeze({ ...identity }), current) === true && await allowed(id);
        const access = {context: {actorId: identity.principalId, organizationId: identity.organizationId,
          authenticated: true, roles: [role]}, canRead: allowed, ...(canDiscoverApprovedTurns ? { canDiscoverApprovedTurns: canConverse } : {})};
        if (operation === "workflows.list") {
          const result = await list(input.workspaceId, input.sourceKind, access);
          return await allowed(input.workspaceId) ? result.ok ? {ok: true, operation, value: result.value} : result : denied;
        }
        const result = await prepare(input.workspaceId, {profileId: input.profileId, source: input.source}, access);
        if (!await allowed(input.workspaceId)) return denied;
        // Metadata read permission is not the separate conversation grant.
        if (result.ok && result.value.approvedSessionIds !== undefined && !await canConverse(input.workspaceId)) return unavailable;
        return result.ok ? {ok: true, operation, value: result.value} : result;
      }
      if (operation === "conversation-tasks.read") {
        if (!getConversationStatus) return {ok: false, code: "headless.unsupported-operation"};
        const status = await getConversationStatus();
        const read = status.read.bind(status);
        const allowed = async () => current() && await authorized(input.workspaceId) && current();
        if (!await allowed()) return denied;
        const result = await read(input.workspaceId, input.sessionId, input.turnId, allowed);
        return await allowed() ? result.ok ? {ok: true, operation, value: result.value} : result : denied;
      }
      if (operation === "models.preview-training-inputs") {
        if (!getTrainingInputs || !trainingContext) return unavailable;
        if (!isDesktopHeadlessClientId(identity.registeredClientId)) return denied;
        const scope = Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId,
          workspaceId: input.workspaceId, registeredClientId: identity.registeredClientId});
        let live = true;
        const active = () => {
          try {
            const observed = trainingContext();
            return live = live && current() && observed?.organizationId === scope.organizationId && observed.principalId === scope.principalId;
          } catch {return live = false;}
        };
        const allowed = async () => (live = active() && await authorized(input.workspaceId) && active());
        if (!await allowed()) return denied;
        const owner = await getTrainingInputs(scope);
        const execute = captureHeadlessTrainingMethod<NonNullable<Awaited<ReturnType<GetHeadlessModelTrainingInputs>>>["execute"]>(owner, "execute");
        if (!await allowed()) return denied;
        if (!execute) return unavailable;
        const result = readHeadlessModelTrainingInputsResult(copyHeadlessModelPlanData(await execute(capturedRequest, {
          hostIncarnationId: options.hostIncarnationId, context: {organizationId: scope.organizationId,
            principalId: scope.principalId, workspaceId: scope.workspaceId}, clientId: scope.registeredClientId,
          stillAllowed: allowed, isCurrent: active})), input);
        return await allowed() ? result : denied;
      }
      if (operation === "models.training-task" || operation === "models.review-training") {
        const reader = operation === "models.review-training" ? readTrainingReview : readTrainingTask;
        const decode = operation === "models.review-training" ? readHeadlessTrainingCompletionResult : readHeadlessTrainingTaskReadResult;
        if (!reader) return {ok: false, code: "headless.unsupported-operation"};
        if (!identity.registeredClientId) return denied;
        let live = true;
        const trainingCurrent = () => (live = live && current());
        const allowed = async () => (live = trainingCurrent() && await authorized(input.workspaceId) && trainingCurrent());
        if (!await allowed()) return denied;
        const result = decode(copyHeadlessModelPlanData(await reader({
          scope: Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId,
            workspaceId: input.workspaceId, registeredClientId: identity.registeredClientId}),
          selection: input.selection, isCurrent: trainingCurrent,
          ...(operation === "models.review-training" && "mode" in input && input.mode === "current-files" ? {mode: "current-files" as const} : {})})), input);
        return await allowed() ? result : denied;
      }
      if (operation === "models.review-download") {
        if (!readModelCompletion) return {ok: false, code: "headless.unsupported-operation"};
        if (!identity.registeredClientId) return denied;
        const result = readHeadlessModelDownloadReviewResult(await readModelCompletion({scope: Object.freeze({
          organizationId: identity.organizationId, principalId: identity.principalId, workspaceId: input.workspaceId,
          registeredClientId: identity.registeredClientId}), selection: input.selection, isCurrent: current}), input);
        return current() && await authorized(input.workspaceId) && current() ? result : denied;
      }
      if (operation === "models.task") {
        if (!readModelTask) return {ok: false, code: "headless.unsupported-operation"};
        if (!identity.registeredClientId) return denied;
        const result = await readModelTask({scope: Object.freeze({organizationId: identity.organizationId,
          principalId: identity.principalId, workspaceId: input.workspaceId, registeredClientId: identity.registeredClientId}),
          selection: input.selection, isCurrent: current});
        if (!current() || !await authorized(input.workspaceId) || !current()) return denied;
        if (!result.ok) return result.code === "headless.forbidden" ? denied : unavailable;
        const value = readHeadlessModelTaskValue(result.value, input);
        return value ? {ok: true, operation, value} : unavailable;
      }
      if (operation === "models.preview-source") {
        if (identity.modelSourceRead !== true) return denied;
        if (!options.getModelSource) return {ok: false, code: "headless.unsupported-operation"};
        if (!identity.registeredClientId) return denied;
        const owner = await options.getModelSource();
        const allowed = async () => current() && await authorized(input.workspaceId) && current();
        if (!await allowed() || !current()) return denied;
        const result = await owner.execute(capturedRequest, {hostIncarnationId: options.hostIncarnationId,
          context: {organizationId: identity.organizationId, principalId: identity.principalId, workspaceId: input.workspaceId},
          clientId: identity.registeredClientId, modelSourceRead: true, stillAllowed: allowed, isCurrent: current});
        if (!await allowed() || !current()) return denied;
        if (!result.ok) return result.code === "headless.forbidden" ? denied : unavailable;
        if (result.operation !== operation || capturedRequest.operation !== operation) return unavailable;
        const value = readVerifiedHeadlessModelSourcePreview(result.value, capturedRequest.input);
        return value ? {ok: true, operation, value} : unavailable;
      }
      if (operation === HEADLESS_ASSET_TRUST_OPERATION) {
        if (capturedRequest.operation !== HEADLESS_ASSET_TRUST_OPERATION) return unavailable;
        if (identity.purpose !== "plan-review" || !isDesktopHeadlessClientId(identity.registeredClientId) || !trainingContext) return denied;
        if (!getAssetTrust) return {ok: false, code: "headless.unsupported-operation"};
        let live = true;
        const currentAsset = () => {try {
          const observed = trainingContext();
          return live = live && current() && Boolean(observed && !types.isProxy(observed) &&
            Object.getOwnPropertyDescriptor(observed, "organizationId")?.value === identity.organizationId &&
            Object.getOwnPropertyDescriptor(observed, "principalId")?.value === identity.principalId);
        } catch {return live = false;}};
        const allowed = async () => (live = currentAsset() && await authorized(input.workspaceId) && currentAsset());
        if (!await allowed() || !currentAsset()) return denied;
        const owner = await getAssetTrust();
        const execute = captureHeadlessTrainingMethod<ReadHeadlessAssetTrustUseCase["execute"]>(owner, "execute");
        if (!await allowed() || !currentAsset()) return denied;
        if (!execute) return unavailable;
        const raw = await execute(capturedRequest, {hostIncarnationId: options.hostIncarnationId, clientId: identity.registeredClientId,
          context: Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId, workspaceId: input.workspaceId}),
          stillAllowed: allowed, isCurrent: currentAsset});
        if (!currentAsset()) return denied;
        const result = readHeadlessAssetTrustResult(raw, capturedRequest);
        if (!await allowed() || !currentAsset()) return denied;
        return currentAsset() ? result : denied;
      }
      if (operation === "assets.draft-inputs" || (operation === "assets.prepare-draft-change" || operation === "assets.prepare-draft-transition")) {
        if ((capturedRequest.operation !== "assets.draft-inputs" && capturedRequest.operation !== "assets.prepare-draft-change" && capturedRequest.operation !== "assets.prepare-draft-transition") || capturedRequest.operation !== operation) return unavailable;
        if (identity.purpose !== "plan-review" || !isDesktopHeadlessClientId(identity.registeredClientId) || !trainingContext) return denied;
        if (!getAssetDraftInputs) return {ok: false, code: "headless.unsupported-operation"};
        let live = true;
        const currentAsset = () => {try {
          const observed = trainingContext();
          return live = live && current() && Boolean(observed && !types.isProxy(observed) &&
            Object.getOwnPropertyDescriptor(observed, "organizationId")?.value === identity.organizationId &&
            Object.getOwnPropertyDescriptor(observed, "principalId")?.value === identity.principalId);
        } catch {return live = false;}};
        const allowed = async () => (live = currentAsset() && await authorized(input.workspaceId) && currentAsset());
        if (!await allowed() || !currentAsset()) return denied;
        const owner = await getAssetDraftInputs();
        const execute = captureHeadlessTrainingMethod<ReadHeadlessAssetDraftInputsUseCase["execute"]>(owner, "execute");
        if (!await allowed() || !currentAsset()) return denied;
        if (!execute) return unavailable;
        const raw = await execute(capturedRequest, {hostIncarnationId: options.hostIncarnationId, clientId: identity.registeredClientId,
          context: Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId, workspaceId: input.workspaceId}),
          stillAllowed: allowed, isCurrent: currentAsset});
        if (!currentAsset()) return denied;
        const result = readHeadlessAssetDraftInputsResult(raw, capturedRequest);
        if (!await allowed() || !currentAsset()) return denied;
        return currentAsset() ? result : denied;
      }
      if (operation === "systems.prepare-design-change") {
        if (capturedRequest.operation !== operation || !isDesktopHeadlessClientId(identity.registeredClientId) || !trainingContext) return denied;
        return readSystemDesign(capturedRequest, {hostIncarnationId: options.hostIncarnationId, clientId: identity.registeredClientId,
          context: Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId, workspaceId: input.workspaceId}),
          isCurrent: () => {try {const observed = trainingContext(); return current() && Boolean(observed && !types.isProxy(observed) &&
            Object.getOwnPropertyDescriptor(observed, "organizationId")?.value === identity.organizationId &&
            Object.getOwnPropertyDescriptor(observed, "principalId")?.value === identity.principalId);} catch {return false;}},
          stillAllowed: async () => current()});
      }
      if (isHeadlessSystemOperationReadOperation(operation)) {
        if (!isHeadlessSystemOperationReadOperation(capturedRequest.operation) || capturedRequest.operation !== operation || !isDesktopHeadlessClientId(identity.registeredClientId) || !trainingContext) return denied;
        return readSystemOperation(capturedRequest, {hostIncarnationId: options.hostIncarnationId, clientId: identity.registeredClientId,
          context: Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId, workspaceId: input.workspaceId}),
          isCurrent: () => {try {const observed = trainingContext(); return current() && Boolean(observed && !types.isProxy(observed) &&
            Object.getOwnPropertyDescriptor(observed, "organizationId")?.value === identity.organizationId &&
            Object.getOwnPropertyDescriptor(observed, "principalId")?.value === identity.principalId);} catch {return false;}},
          stillAllowed: async () => current()});
      }
      if ((operation === "systems.prepare-release" || operation === "systems.compare-releases")) {
        if (capturedRequest.operation !== operation || !isDesktopHeadlessClientId(identity.registeredClientId) || !trainingContext) return denied;
        return readSystemRelease(capturedRequest, {hostIncarnationId: options.hostIncarnationId, clientId: identity.registeredClientId,
          context: Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId, workspaceId: input.workspaceId}),
          isCurrent: () => {try {const observed = trainingContext(); return current() && Boolean(observed && !types.isProxy(observed) &&
            Object.getOwnPropertyDescriptor(observed, "organizationId")?.value === identity.organizationId &&
            Object.getOwnPropertyDescriptor(observed, "principalId")?.value === identity.principalId);} catch {return false;}},
          stillAllowed: async () => current()});
      }
      if (operation === "systems.prepare-build") {
        if (capturedRequest.operation !== operation || !isDesktopHeadlessClientId(identity.registeredClientId) || !trainingContext) return denied;
        return readSystemBuild(capturedRequest, {hostIncarnationId: options.hostIncarnationId, clientId: identity.registeredClientId,
          context: Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId, workspaceId: input.workspaceId}),
          isCurrent: () => {try {const observed = trainingContext(); return current() && Boolean(observed && !types.isProxy(observed) &&
            Object.getOwnPropertyDescriptor(observed, "organizationId")?.value === identity.organizationId &&
            Object.getOwnPropertyDescriptor(observed, "principalId")?.value === identity.principalId);} catch {return false;}},
          stillAllowed: async () => current()});
      }
      if (operation === "systems.lifecycle-inputs") {
        if (capturedRequest.operation !== operation || !isDesktopHeadlessClientId(identity.registeredClientId) || !trainingContext) return denied;
        return readSystemLifecycle(capturedRequest, {hostIncarnationId: options.hostIncarnationId, clientId: identity.registeredClientId,
          context: Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId, workspaceId: input.workspaceId}),
          isCurrent: () => {try {const observed = trainingContext(); return current() && Boolean(observed && !types.isProxy(observed) &&
            Object.getOwnPropertyDescriptor(observed, "organizationId")?.value === identity.organizationId &&
            Object.getOwnPropertyDescriptor(observed, "principalId")?.value === identity.principalId);} catch {return false;}},
          stillAllowed: async () => current()});
      }
      if (operation === "assets.plan-inputs" || operation === "assets.prepare-plan-change") {
        if ((capturedRequest.operation !== "assets.plan-inputs" && capturedRequest.operation !== "assets.prepare-plan-change") || capturedRequest.operation !== operation) return unavailable;
        if (identity.purpose !== "plan-review" || !isDesktopHeadlessClientId(identity.registeredClientId) || !trainingContext) return denied;
        if (!getAssetPlanInputs) return {ok: false, code: "headless.unsupported-operation"};
        let live = true;
        const currentAsset = () => {try {
          const observed = trainingContext();
          return live = live && current() && Boolean(observed && !types.isProxy(observed) &&
            Object.getOwnPropertyDescriptor(observed, "organizationId")?.value === identity.organizationId &&
            Object.getOwnPropertyDescriptor(observed, "principalId")?.value === identity.principalId);
        } catch {return live = false;}};
        const allowed = async () => (live = currentAsset() && await authorized(input.workspaceId) && currentAsset());
        if (!await allowed() || !currentAsset()) return denied;
        const owner = await getAssetPlanInputs();
        const execute = captureHeadlessTrainingMethod<ReadHeadlessAssetPlanInputsUseCase["execute"]>(owner, "execute");
        if (!await allowed() || !currentAsset()) return denied;
        if (!execute) return unavailable;
        const raw = await execute(capturedRequest, {hostIncarnationId: options.hostIncarnationId, clientId: identity.registeredClientId,
          context: Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId, workspaceId: input.workspaceId}),
          stillAllowed: allowed, isCurrent: currentAsset});
        if (!currentAsset()) return denied;
        const result = readHeadlessAssetPlanInputsResult(raw, capturedRequest);
        if (!await allowed() || !currentAsset()) return denied;
        return currentAsset() ? result : denied;
      }
      if (operation === "assets.preview-composition" && capturedRequest.operation === operation) {
        if (identity.purpose !== "plan-review") return denied;
        if (!getAssetCompositionPreview) return {ok: false, code: "headless.unsupported-operation"};
        let live = true;
        const currentPreview = () => (live = live && current());
        const allowed = async () => (live = currentPreview() && await authorized(input.workspaceId) && currentPreview());
        if (!await allowed() || !currentPreview()) return denied;
        const owner = await getAssetCompositionPreview();
        const execute = captureHeadlessTrainingMethod<PreviewHeadlessAssetCompositionUseCase["execute"]>(owner, "execute");
        if (!await allowed() || !currentPreview()) return denied;
        if (!execute) return unavailable;
        const raw = await execute(capturedRequest, {hostIncarnationId: options.hostIncarnationId,
          context: Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId, workspaceId: input.workspaceId}),
          stillAllowed: allowed, isCurrent: currentPreview});
        if (!currentPreview()) return denied;
        const result = readHeadlessAssetCompositionPreviewResult(raw, capturedRequest);
        if (!await allowed() || !currentPreview()) return denied;
        return currentPreview() ? result : denied;
      }
      if (operation === "assets.list" || operation === "assets.read") {
        if (identity.purpose !== "plan-review") return denied;
        if (!getAssetMetadata) return {ok: false, code: "headless.unsupported-operation"};
        let live = true;
        const currentAsset = () => (live = live && current());
        const allowed = async () => (live = currentAsset() && await authorized(input.workspaceId) && currentAsset());
        if (!await allowed() || !currentAsset()) return denied;
        const owner = await getAssetMetadata();
        const execute = captureHeadlessTrainingMethod<ReadHeadlessAssetMetadataUseCase["execute"]>(owner, "execute");
        if (!await allowed() || !currentAsset()) return denied;
        if (!execute) return unavailable;
        const raw = await execute(capturedRequest, {hostIncarnationId: options.hostIncarnationId,
          context: Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId, workspaceId: input.workspaceId}),
          stillAllowed: allowed, isCurrent: currentAsset});
        if (!currentAsset()) return denied;
        const result = readHeadlessAssetMetadataResult(raw, capturedRequest);
        if (!await allowed() || !currentAsset()) return denied;
        return currentAsset() ? result : denied;
      }
      if (operation === "models.inventory" || operation === "models.record") {
        if (!options.getModelMetadata) return {ok: false, code: "headless.unsupported-operation"};
        const metadata = await options.getModelMetadata();
        const allowed = async () => current() && await authorized(input.workspaceId) && current();
        if (!await allowed() || !current()) return denied;
        const result = await metadata.execute(capturedRequest, {hostIncarnationId: options.hostIncarnationId,
          context: {workspaceId: input.workspaceId, organizationId: identity.organizationId, principalId: identity.principalId},
          stillAllowed: allowed, isCurrent: current});
        if (!await allowed() || !current()) return denied;
        if (!result.ok) return result.code === "headless.forbidden" ? denied
          : result.code === "headless.not-found" ? {ok: false, code: "headless.not-found"} : unavailable;
        if (operation === "models.inventory" && result.operation === operation) {
          const value = readHeadlessModelInventory(result.value, input);
          return value ? {ok: true, operation, value} : unavailable;
        }
        if (operation === "models.record" && result.operation === operation && capturedRequest.operation === operation) {
          const value = readHeadlessModelRecord(result.value, capturedRequest.input);
          return value ? {ok: true, operation, value} : unavailable;
        }
        return unavailable;
      }
      if (operation === "context.preview-query") {
        if (!options.getContextQueryPreview) return {ok: false, code: "headless.unsupported-operation"};
        if (!identity.registeredClientId) return denied;
        const query = await options.getContextQueryPreview();
        if (!current() || !await authorized(input.workspaceId)) return denied;
        const result = await query.execute({version: HEADLESS_CONTRACT_VERSION, operation, input}, {context: {
          workspaceId: input.workspaceId, organizationId: identity.organizationId, principalId: identity.principalId},
          clientId: identity.registeredClientId, isCurrent: current,
          stillAllowed: async () => current() && await authorized(input.workspaceId)});
        return current() && await authorized(input.workspaceId) && current() ? result : denied;
      }
      if (operation === "context.preview-rebuild") {
        if (!options.getContextRebuildInputs) return {ok: false, code: "headless.unsupported-operation"};
        if (!identity.registeredClientId) return denied;
        const rebuild = await options.getContextRebuildInputs();
        if (!current() || !await authorized(input.workspaceId)) return denied;
        const result = await rebuild.execute({version: HEADLESS_CONTRACT_VERSION, operation, input}, {context: {
          workspaceId: input.workspaceId, organizationId: identity.organizationId, principalId: identity.principalId},
          clientId: identity.registeredClientId, isCurrent: current,
          stillAllowed: async () => current() && await authorized(input.workspaceId)});
        return current() && await authorized(input.workspaceId) ? result : denied;
      }
      if (operation === "context.saved") {
        if (!options.getContextSaved) return {ok: false, code: "headless.unsupported-operation"};
        if (!identity.registeredClientId) return denied;
        const saved = await options.getContextSaved();
        if (!current() || !await authorized(input.workspaceId)) return denied;
        const result = await saved.execute({version: HEADLESS_CONTRACT_VERSION, operation, input}, {context: {
          workspaceId: input.workspaceId, organizationId: identity.organizationId, principalId: identity.principalId},
          clientId: identity.registeredClientId, stillAllowed: async () => current() && await authorized(input.workspaceId)});
        return current() && await authorized(input.workspaceId) ? result : denied;
      }
      if (operation === "context.task") {
        if (!options.getContextTask) return {ok: false, code: "headless.unsupported-operation"};
        if (!identity.registeredClientId) return denied;
        const task = await options.getContextTask();
        if (!current() || !await authorized(input.workspaceId)) return denied;
        const result = await task.execute({version: HEADLESS_CONTRACT_VERSION, operation, input}, {context: {
          workspaceId: input.workspaceId, organizationId: identity.organizationId, principalId: identity.principalId},
          clientId: identity.registeredClientId, isCurrent: current,
          queryStillAllowed: async () => current() && await authorized(input.workspaceId, operation, false, true), stillAllowed: async () => current() && await authorized(input.workspaceId)});
        const queryResult = result.ok && "query" in result.value;
        return current() && await authorized(input.workspaceId, operation, false, queryResult) && current() ? result : denied;
      }
      if (operation === "context.models" || operation === "context.preview-generation") {
        if (!options.getContextInputs) return {ok: false, code: "headless.unsupported-operation"};
        const inputs = await options.getContextInputs();
        const result = await inputs.execute(capturedRequest, {hostIncarnationId: options.hostIncarnationId,
          context: {workspaceId: input.workspaceId, organizationId: identity.organizationId, principalId: identity.principalId},
          stillAllowed: () => authorized(input.workspaceId)});
        if (!current() || !await authorized(input.workspaceId)) return denied;
        if (!result.ok) return result;
        if (operation === "context.models" && result.operation === operation) {
          const value = readHeadlessContextModels(result.value, input.workspaceId);
          return value ? {ok: true, operation, value} : unavailable;
        }
        if (operation === "context.preview-generation" && result.operation === operation) {
          const value = readHeadlessContextPreview(result.prepared.preview, input);
          return value ? {ok: true, operation, value} : unavailable;
        }
        return unavailable;
      }
      if (operation === "data.dataset-task-review") {
        if (!options.getDatasetTaskReview) return {ok: false, code: "headless.unsupported-operation"};
        if (!identity.registeredClientId) return denied;
        const review = await options.getDatasetTaskReview();
        const result = await review.execute({version: HEADLESS_CONTRACT_VERSION, operation, input}, {context: {workspaceId: input.workspaceId,
          organizationId: identity.organizationId, principalId: identity.principalId}, clientId: identity.registeredClientId,
          stillAllowed: async () => current() && await authorized(input.workspaceId)});
        return current() && await authorized(input.workspaceId) ? result : denied;
      }
      if (operation === "data.dataset-task-status") {
        if (!options.getDatasetTaskStatus) return {ok: false, code: "headless.unsupported-operation"};
        if (!identity.registeredClientId) return denied;
        const status = await options.getDatasetTaskStatus();
        const result = await status.execute({version: HEADLESS_CONTRACT_VERSION, operation, input}, {context: {workspaceId: input.workspaceId,
          organizationId: identity.organizationId, principalId: identity.principalId}, clientId: identity.registeredClientId,
          stillAllowed: async () => current() && await authorized(input.workspaceId)});
        return current() && await authorized(input.workspaceId) ? result : denied;
      }
      if (operation === "data.preview-dataset-preparation") {
        if (!options.getDatasetInputs) return {ok: false, code: "headless.unsupported-operation"};
        const inputs = await options.getDatasetInputs();
        const result = await inputs.execute(capturedRequest, {hostIncarnationId: options.hostIncarnationId,
          context: {workspaceId: input.workspaceId, organizationId: identity.organizationId, principalId: identity.principalId},
          stillAllowed: () => authorized(input.workspaceId),
        });
        if (!await authorized(input.workspaceId) || !current()) return denied;
        if (!result.ok) return result;
        const value = readHeadlessDatasetPreparationPreview(result.prepared.preview, input);
        return value ? {ok: true, operation, value} : unavailable;
      }
      if (operation === "data.dataset-versions" || operation === "data.compare-dataset-versions") {
        if (!options.getDatasetQueries) return {ok: false, code: "headless.unsupported-operation"};
        const queries = await options.getDatasetQueries();
        const result = await queries.execute(capturedRequest, {
          context: {workspaceId: input.workspaceId, organizationId: identity.organizationId, principalId: identity.principalId},
          stillAllowed: () => authorized(input.workspaceId),
        });
        return await authorized(input.workspaceId) && current() ? result : denied;
      }
      if (operation === "data.ingestion-status") {
        if (!options.ingestionTasks) return {ok: false, code: "headless.unsupported-operation"};
        const result = await new ReadHeadlessIngestionStatusUseCase(options.ingestionTasks).execute(capturedRequest, {
          context: {workspaceId: input.workspaceId, organizationId: identity.organizationId, principalId: identity.principalId},
          stillAllowed: () => authorized(input.workspaceId),
        });
        if (!await authorized(input.workspaceId) || !current()) return denied;
        return result.ok ? {ok: true, operation, value: result.value} : result;
      }
      if (operation === "plan.capabilities") {
        const actions: HeadlessSystemManagementRequest["operation"][] = [];
        for (const action of ["systems.create", "systems.rename", "systems.clone"] as const) {
          if (await authorized(input.workspaceId, action, true)) actions.push(action);
        }
        if (!await authorized(input.workspaceId) || !current()) return denied;
        if (actions.length && !await authorized(input.workspaceId, "plan.capabilities", true)) return denied;
        if (input.includeWorkspaceActions === true && workspaceActions && identity.purpose === "plan-review" &&
            isDesktopHeadlessClientId(identity.registeredClientId)) {
          if (!await authorized(input.workspaceId, "workspaces.plan-capabilities") || !current()) return denied;
          return {ok: true, operation, value: {workspaceId: input.workspaceId, actions, approval: "required", workspaceActions: {
            foundation: {packId: SYSTEM_FOUNDATION_PACK_ID, packVersion: SYSTEM_FOUNDATION_CURRENT_PACK_VERSION},
          }}};
        }
        if (!current()) return denied;
        return {ok:true, operation, value:{workspaceId:input.workspaceId, actions, approval:"required"}};
      }
      if (operation === "templates.list") {
        const templates = await options.systems.listTemplates.execute();
        if (!await authorized(input.workspaceId) || !current()) return denied;
        return {ok: true, operation, value: templates.map(({templateId, displayName}) => ({templateId, displayName}))};
      }
      if (operation !== "systems.read") return {ok: false, code: "headless.unsupported-operation"};
      const record = await options.systems.read.execute({workspaceId: input.workspaceId, systemId: input.systemId});
      if (!await authorized(input.workspaceId) || !current()) return denied;
      if (!record.ok || record.value.systemId !== input.systemId || record.value.targetWorkspaceId !== input.workspaceId || record.value.status === "archived")
        return {ok: false, code: "headless.not-found"};
      const {systemId, name, revision, status, currentRevisionId} = record.value;
      return {ok: true, operation, value: {systemId, name, revision, status, currentRevisionId}};
    } catch { return current() ? unavailable : denied; }
  });
}
