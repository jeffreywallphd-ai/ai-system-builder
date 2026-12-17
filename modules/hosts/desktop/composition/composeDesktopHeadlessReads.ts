import {composeOriginalHeadlessReadLifetime} from "../../shared/composition/composeOriginalHeadlessReadLifetime";
import type {OriginalModelInvocationCapture} from "../../shared/composition/originalModelInvocationScope";
import {isHeadlessSystemOperationReadOperation} from "../../../contracts/headless";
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
import {captureHeadlessTrainingMethod} from "../../shared/composition/headlessTrainingPlanInputs";
import type {GetHeadlessModelTrainingInputs} from "../../shared/composition/headlessModelTrainingReview";
import {readHeadlessModelTrainingInputsResult} from "../../../contracts/headless";
import {types} from "node:util";
import {captureHeadlessAssetMetadataRequest, type ReadHeadlessAssetMetadataUseCase} from "../../../application/use-cases/asset/headless-asset-metadata.use-case";
import {isHeadlessAssetReadOperation} from "../../../contracts/headless";
import {readHeadlessAssetMetadataResult} from "../../shared/composition/headlessAssetMetadata";
import {captureHeadlessAssetCompositionPreviewRequest, type PreviewHeadlessAssetCompositionUseCase} from "../../../application/use-cases/asset/headless-asset-composition-preview.use-case";
import {HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION, headlessAssetPreviewNeedsModelRead} from "../../../contracts/headless";
import {readHeadlessAssetCompositionPreviewResult} from "../../shared/composition/headlessAssetCompositionPreview";
import {captureHeadlessAssetPlanningReadRequest, type ReadHeadlessAssetPlanInputsUseCase} from "../../../application/use-cases/asset/headless-asset-plan-inputs.use-case";
import {isHeadlessAssetPlanInputOperation} from "../../../contracts/headless";
import {readHeadlessAssetPlanInputsResult} from "../../shared/composition/headlessAssetPlanInputs";
import type {PreviewHeadlessContextInputsUseCase} from "../../../application/use-cases/context-management/headless-context-preview.use-case";
import type {ReadHeadlessContextTaskUseCase} from "../../../application/use-cases/context-management";
import type {ReadHeadlessContextSavedUseCase} from "../../../application/use-cases/context-management";
import type {ReadHeadlessContextRebuildUseCase} from "../../../application/use-cases/context-management";
import type {PreviewHeadlessContextQueryUseCase} from "../../../application/use-cases/context-management";
import {isHeadlessContextReadOperation, readHeadlessContextModels, readHeadlessContextPreview} from "../../../contracts/headless";
import {isHeadlessModelReadOperation, readHeadlessModelInventory, readHeadlessModelRecord} from "../../../contracts/headless";
import type {ReadHeadlessModelMetadataUseCase} from "../../../application/use-cases/model";
import type {PreviewHeadlessModelSourceUseCase} from "../../../application/use-cases/model";
import {readVerifiedHeadlessModelSourcePreview} from "../../shared/composition/headlessModelSourcePreview";
import {isHeadlessReadCurrent} from "../../shared/composition/headlessReadCurrent";
import type {ReadHeadlessSettingsReadinessUseCase} from "../../../application/use-cases/workspace/read-headless-settings-readiness.use-case";
import {HEADLESS_IMAGE_OPERATIONS,type HeadlessImageOperation} from "../../../contracts/headless";
import {readHeadlessModelTaskValue, isHeadlessModelTaskReadOperation, readHeadlessModelDownloadReviewResult} from "../../../contracts/headless";
import type {OwnedHeadlessModelTaskReader, OwnedHeadlessModelCompletionReader} from "../../shared/composition/headlessModelDownloadTasks";
import type {OwnedHeadlessTrainingTaskReader, OwnedHeadlessTrainingCompletionReader} from "../../shared/composition/headlessModelTrainingTasks";
import {copyHeadlessModelPlanData} from "../../shared/composition/headlessModelDownloadReview";
import {readHeadlessTrainingTaskReadResult, readHeadlessTrainingCompletionRequest, readHeadlessTrainingCompletionResult} from "../../../contracts/headless";
import type { WorkspaceOperationAuthorizationPort } from "../../../application/ports/security";
import type { WorkspaceRepository } from "../../../application/ports/workspace";
import {SYSTEM_FOUNDATION_CURRENT_PACK_VERSION, SYSTEM_FOUNDATION_PACK_ID}
  from "../../../application/services/asset-packs/system-packs/system-foundation-pack.constants";
import { ReadHeadlessIngestionStatusUseCase } from "../../../application/use-cases/ingestion-acquisition/headless-ingestion-status.use-case";
import type { ReadHeadlessDatasetMetadataUseCase } from "../../../application/use-cases/dataset-version/headless-dataset-metadata.use-case";
import type {PrepareHeadlessDatasetInputsUseCase} from "../../../application/use-cases/ingestion-acquisition/headless-dataset-preparation.use-case";
import type {ReadHeadlessDatasetTaskStatusUseCase} from "../../../application/use-cases/ingestion-acquisition/headless-dataset-task-status.use-case";
import type {ReadHeadlessDatasetTaskReviewUseCase} from "../../../application/use-cases/ingestion-acquisition/headless-dataset-task-review.use-case";
import type { HeadlessCommittedChangesUseCase } from "../../../application/use-cases/system-builder/headless-committed-changes.use-case";
import type { HeadlessConversationStatusUseCase } from "../../../application/use-cases/system-run-workflow/headless-conversation-status.use-case";
import type { HeadlessWorkflowMetadataUseCase } from "../../../application/use-cases/system-run-workflow/headless-workflow-metadata.use-case";
import {
  HEADLESS_CONTRACT_VERSION,
  HEADLESS_READ_OPERATIONS,
  parseHeadlessReadRequest,
  isHeadlessDataReadOperation,
  readHeadlessDatasetPreparationPreview,
  type HeadlessHostIncarnationId,
  type HeadlessReadOperation,
  type HeadlessReadResult,
  type HeadlessSystemSummary,
  type DesktopHeadlessAuthoringOperation,
  type HeadlessSystemManagementRequest,
} from "../../../contracts/headless";
import type { LocalIdentityProfile, OrganizationRole } from "../../../contracts/organization";
import { isSystemBuilderStatus, isSystemBuilderSystemId, normalizeSystemBuilderRevisionId, type SystemBuilderRecord } from "../../../contracts/system-builder";
import type { WorkspaceId, WorkspaceRecord } from "../../../contracts/workspace";
import type { SystemBuilderCompositionRoot } from "../../shared/composition/composeSystemBuilder";

const MAX_READ_ROWS = 128;
const MAX_DISPLAY_LENGTH = 200;
const PLAN_REVIEW_ACTIONS = ["systems.create", "systems.rename", "systems.clone"] as const;

/** Only the trusted connector can supply this result of credential verification. */
export interface DesktopHeadlessReadGrant {
  readonly registeredClientId: string;
  readonly principalId: string;
  readonly organizationId: LocalIdentityProfile["organizationId"];
  readonly workspaceIds: readonly WorkspaceId[];
  readonly operations: readonly HeadlessReadOperation[];
  readonly authoring?: readonly DesktopHeadlessAuthoringOperation[];
  readonly conversation?: true;
  readonly planReview?: true;
  readonly isCurrent?: () => boolean;
  readonly modelSourceRead?: true;
  /** Separate trusted HTTP read lifetime; never an accepted business-task fence. */
  readonly isReadCurrent?: () => boolean;
}

export type DesktopHeadlessReadHandler = (
  request: unknown,
  getCurrentGrant: () => Promise<DesktopHeadlessReadGrant | undefined>,
) => Promise<HeadlessReadResult>;

const forbidden = { ok: false, code: "headless.forbidden" } as const;
const unavailable = { ok: false, code: "headless.unavailable" } as const;
const tooLarge = { ok: false, code: "headless.result-too-large" } as const;
const planActions = (grant: DesktopHeadlessReadGrant): readonly DesktopHeadlessAuthoringOperation[] =>
  grant.planReview ? PLAN_REVIEW_ACTIONS : grant.authoring ?? [];

export function composeDesktopHeadlessReads(dependencies: {
  readonly originalModelInvocationCapture?: OriginalModelInvocationCapture;
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly identity: Pick<LocalIdentityProfile, "organizationId" | "principalId">;
  readonly workspaceRepository: Pick<WorkspaceRepository, "readWorkspace">;
  readonly authorization: WorkspaceOperationAuthorizationPort;
  readonly allowWorkspaceActions?: boolean;
  readonly settingsReadiness?: Pick<ReadHeadlessSettingsReadinessUseCase, "execute">;
  readonly getUseCases: () => Pick<SystemBuilderCompositionRoot["useCases"], "list" | "read" | "listTemplates">;
  /** Pure metadata from the already constructed original Root connection. */
  readonly getImageOperations?:()=>readonly HeadlessImageOperation[]|undefined;
  readonly committedChanges?: Pick<HeadlessCommittedChangesUseCase, "snapshot" | "changes">;
  readonly workflows?: Pick<HeadlessWorkflowMetadataUseCase, "list" | "prepare">;
  readonly readWorkflowRole?: () => Promise<OrganizationRole | undefined>;
  readonly conversationStatus?: Pick<HeadlessConversationStatusUseCase, "read">;
  readonly getIngestionTasks?: () => Promise<ConstructorParameters<typeof ReadHeadlessIngestionStatusUseCase>[0]>;
  readonly getDatasetQueries?: () => Promise<Pick<ReadHeadlessDatasetMetadataUseCase, "execute">>;
  readonly getContextInputs?: () => Promise<Pick<PreviewHeadlessContextInputsUseCase, "execute">>;
  readonly getTrainingInputs?: GetHeadlessModelTrainingInputs;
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
  /** Bound to the original accepted ledger and an already loaded source owner. */
  readonly readModelTask?: OwnedHeadlessModelTaskReader;
  readonly readModelCompletion?: OwnedHeadlessModelCompletionReader;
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
  readonly isOpen: () => boolean;
}): DesktopHeadlessReadHandler {
  const { hostIncarnationId, identity: suppliedIdentity, workspaceRepository, authorization, getUseCases, committedChanges,
    workflows, readWorkflowRole, conversationStatus, getIngestionTasks, getDatasetQueries, getDatasetInputs, isOpen, readModelTask, readModelCompletion } = dependencies;
  const getTrainingInputs = captureHeadlessTrainingMethod<GetHeadlessModelTrainingInputs>(dependencies, "getTrainingInputs");
  const readSettingsReadiness = captureHeadlessTrainingMethod<ReadHeadlessSettingsReadinessUseCase["execute"]>(dependencies.settingsReadiness, "execute");
  const getSystemLifecycleInputs = captureHeadlessTrainingMethod<GetHeadlessSystemLifecycleInputs>(dependencies, "getSystemLifecycleInputs");
  const readSystemLifecycle = composeHeadlessSystemLifecycleRead({hostIncarnationId, getInputs: getSystemLifecycleInputs, workspaces: workspaceRepository, authorization});
  const getSystemDesignPreparation = captureHeadlessTrainingMethod<GetHeadlessSystemDesignPreparation>(dependencies, "getSystemDesignPreparation");
  const getSystemBuildPreparation = captureHeadlessTrainingMethod<GetHeadlessSystemBuildPreparation>(dependencies, "getSystemBuildPreparation");
  const getSystemReleasePreparation = captureHeadlessTrainingMethod<GetHeadlessSystemReleasePreparation>(dependencies, "getSystemReleasePreparation");
  const getSystemOperationMetadata = captureHeadlessTrainingMethod<GetHeadlessSystemOperationReadMetadata>(dependencies, "getSystemOperationMetadata");
  const readSystemOperation = composeHeadlessSystemOperationRead({hostIncarnationId: hostIncarnationId, getMetadata: getSystemOperationMetadata, workspaces: workspaceRepository, authorization: authorization});
  const readSystemDesign = composeHeadlessSystemDesignRead({hostIncarnationId, getPreparation: getSystemDesignPreparation, workspaces: workspaceRepository, authorization});
  const readSystemBuild = composeHeadlessSystemBuildRead({hostIncarnationId, getPreparation: getSystemBuildPreparation, workspaces: workspaceRepository, authorization});
  const readSystemRelease = composeHeadlessSystemReleaseRead({hostIncarnationId, getPreparation: getSystemReleasePreparation, workspaces: workspaceRepository, authorization});
  const getAssetMetadata = captureHeadlessTrainingMethod<NonNullable<typeof dependencies.getAssetMetadata>>(dependencies, "getAssetMetadata");
  const getAssetCompositionPreview = captureHeadlessTrainingMethod<NonNullable<typeof dependencies.getAssetCompositionPreview>>(dependencies, "getAssetCompositionPreview");
  const getAssetPlanInputs = captureHeadlessTrainingMethod<NonNullable<typeof dependencies.getAssetPlanInputs>>(dependencies, "getAssetPlanInputs");
  const getAssetTrust = captureHeadlessTrainingMethod<NonNullable<typeof dependencies.getAssetTrust>>(dependencies, "getAssetTrust");
  const getAssetDraftInputs = captureHeadlessTrainingMethod<NonNullable<typeof dependencies.getAssetDraftInputs>>(dependencies, "getAssetDraftInputs");
  const trainingReader = dependencies.readTrainingTask;
  const readTrainingTask = trainingReader?.bind(dependencies);
  const completionReader = dependencies.readTrainingReview;
  const readTrainingReview = completionReader?.bind(dependencies);
  const identity = {organizationId: suppliedIdentity.organizationId, principalId: suppliedIdentity.principalId};
  const sameIdentity = () => suppliedIdentity.organizationId === identity.organizationId && suppliedIdentity.principalId === identity.principalId;

  const supports = (operation: HeadlessReadOperation) => {
    if (operation === "settings.readiness") return Boolean(readSettingsReadiness);
    if (operation === "systems.lifecycle-inputs") return Boolean(getSystemLifecycleInputs);
    if (operation === "systems.prepare-design-change") return Boolean(getSystemDesignPreparation);
    if (operation === "systems.prepare-build") return Boolean(getSystemBuildPreparation);
    if (isHeadlessSystemOperationReadOperation(operation)) return Boolean(getSystemOperationMetadata);
    if (isHeadlessSystemReleaseReadOperation(operation)) return Boolean(getSystemReleasePreparation);
    if (operation === HEADLESS_ASSET_TRUST_OPERATION) return Boolean(getAssetTrust);
    if (isHeadlessAssetDraftInputOperation(operation)) return Boolean(getAssetDraftInputs);
    if (isHeadlessAssetPlanInputOperation(operation)) return Boolean(getAssetPlanInputs);
    if (operation === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION) return Boolean(getAssetCompositionPreview);
    if (isHeadlessAssetReadOperation(operation)) return Boolean(getAssetMetadata);
    if (operation === "models.preview-training-inputs") return Boolean(getTrainingInputs);
    if (operation === "models.task") return Boolean(readModelTask);
    if (operation === "models.training-task") return Boolean(readTrainingTask);
    if (operation === "models.review-training") return Boolean(readTrainingReview);
    if (operation === "models.review-download") return Boolean(readModelCompletion);
    if (operation === "models.preview-source") return Boolean(dependencies.getModelSource);
    if (isHeadlessModelReadOperation(operation)) return Boolean(dependencies.getModelMetadata);
    if (operation === "context.preview-query") return Boolean(dependencies.getContextQueryPreview);
    if (operation === "context.preview-rebuild") return Boolean(dependencies.getContextRebuildInputs);
    if (operation === "context.saved") return Boolean(dependencies.getContextSaved);
    if (operation === "context.task") return Boolean(dependencies.getContextTask);
    if (isHeadlessContextReadOperation(operation)) return Boolean(dependencies.getContextInputs);
    if (operation === "data.ingestion-status") return Boolean(getIngestionTasks);
    if (operation === "data.dataset-versions" || operation === "data.compare-dataset-versions") return Boolean(getDatasetQueries);
    if (operation === "data.preview-dataset-preparation") return Boolean(getDatasetInputs);
    if (operation === "data.dataset-task-status") return Boolean(dependencies.getDatasetTaskStatus);
    if (operation === "data.dataset-task-review") return Boolean(dependencies.getDatasetTaskReview);
    if (operation === "systems.snapshot" || operation === "systems.changes") return Boolean(committedChanges);
    if (operation === "workflows.list" || operation === "workflows.prepare") return Boolean(workflows && readWorkflowRole);
    if (operation === "conversation-tasks.read") return Boolean(conversationStatus);
    return true;
  };

  async function authorizedWorkspace(workspaceId: WorkspaceId,
    operation: HeadlessReadOperation | HeadlessSystemManagementRequest["operation"], requiresEdit = operation === "assets.prepare-plan-change" || (operation === "assets.prepare-draft-change" || operation === "assets.prepare-draft-transition"), queryModel = false, assetModelRead = false) {
    const workspace = await workspaceRepository.readWorkspace(workspaceId);
    if (workspace?.workspaceId !== workspaceId || workspace.status !== "active" ||
        workspace.organizationId !== identity.organizationId) return undefined;
    try {
      await authorization.authorizeWorkspaceOperation({
        workspace,
        operation: `headless.${operation}`,
        requiredScopes: assetModelRead ? ["workspace:read", "asset:read", "model:read"] : operation === "models.preview-training-inputs" ? ["workspace:read", "artifact:read", "model:read"] : operation === "models.preview-source" ? ["workspace:read", "model:read", "provider-credential:use"] : queryModel ? ["workspace:read", "artifact:read", "model:read"] : requiresEdit
          ? ["workspace:read", "asset:read", "asset:write"]
          : operation === "context.models" || isHeadlessModelTaskReadOperation(operation) || isHeadlessModelReadOperation(operation) ? ["workspace:read", "model:read"]
          : operation === "context.preview-generation" || operation === "context.preview-query" || operation === "context.preview-rebuild" ? ["workspace:read", "artifact:read", "model:read"]
          : operation === "context.task" || operation === "context.saved" ? ["workspace:read", "artifact:read"]
          : isHeadlessDataReadOperation(operation) ? ["workspace:read", "artifact:read"]
          : operation === "workspaces.list" || operation === "workspaces.status" ? ["workspace:read"]
          : operation === "settings.readiness" ? ["workspace:read", "settings:read", "runtime:read"]
          : operation === "workflows.list" || operation === "workflows.prepare" || operation === "conversation-tasks.read"
            ? ["workspace:read", "asset:read", "runtime:read"] : ["workspace:read", "asset:read"],
      });
      return workspace;
    } catch {
      return undefined;
    }
  }

  return composeOriginalHeadlessReadLifetime<Parameters<DesktopHeadlessReadHandler>>(dependencies, async (request, getCurrentGrant) => {
    try {
      if (types.isProxy(request)) return {ok: false, code: "headless.invalid-request"};
      const requestedOperation = request && typeof request === "object" ? Object.getOwnPropertyDescriptor(request, "operation")?.value : undefined;
      if (requestedOperation === "settings.readiness" && types.isProxy(Object.getOwnPropertyDescriptor(request as object, "input")?.value))
        return {ok: false, code: "headless.invalid-request"};
      const parsed = isHeadlessSystemOperationReadOperation(requestedOperation) ? captureHeadlessSystemOperationReadRequest(request, hostIncarnationId) : isHeadlessSystemReleaseReadOperation(requestedOperation) ? captureHeadlessSystemReleaseReadRequest(request, hostIncarnationId) : requestedOperation === "systems.prepare-build" ? captureHeadlessSystemBuildPreparationRequest(request, hostIncarnationId) : requestedOperation === "systems.prepare-design-change" ? captureHeadlessSystemDesignPreparationRequest(request, hostIncarnationId) : requestedOperation === "systems.lifecycle-inputs" ? captureHeadlessSystemLifecycleInputsRequest(request, hostIncarnationId) : requestedOperation === HEADLESS_ASSET_TRUST_OPERATION ? captureHeadlessAssetTrustRequest(request, hostIncarnationId) : isHeadlessAssetDraftInputOperation(requestedOperation) ? captureHeadlessAssetDraftReadRequest(request, hostIncarnationId) : isHeadlessAssetPlanInputOperation(requestedOperation) ? captureHeadlessAssetPlanningReadRequest(request, hostIncarnationId) : requestedOperation === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION ? captureHeadlessAssetCompositionPreviewRequest(request, hostIncarnationId) : isHeadlessAssetReadOperation(requestedOperation)
        ? captureHeadlessAssetMetadataRequest(request, hostIncarnationId) : parseHeadlessReadRequest(request, hostIncarnationId);
      const trainingTarget = parsed.ok && (parsed.request.operation === "models.preview-training-inputs" || parsed.request.operation === "models.training-task" || parsed.request.operation === "models.review-training") ? parsed.request.input : undefined;
      // Input review performs Model/Dataset/Model metadata reads and their nested
      // policy checks. Keep every observed grant; progress/history retain 16.
      const maximumTrainingGrants = parsed.ok && parsed.request.operation === "models.preview-training-inputs" ? 64 : 16;
      let trainingAuthorityLive = true;
      let checkingTrainingGrants = false;
      const trainingGrants = new Map<DesktopHeadlessReadGrant, () => boolean>();
      // Denial-only request-local capture. A newer grant cannot forgive loss of
      // an earlier observation while policy or the original reader was waiting.
      const trainingGrantsLive = () => {
        if (!trainingTarget) return true;
        if (checkingTrainingGrants) {trainingAuthorityLive = false; return false;}
        checkingTrainingGrants = true;
        try {for (const check of trainingGrants.values()) if (!check()) trainingAuthorityLive = false;}
        catch {trainingAuthorityLive = false;}
        finally {checkingTrainingGrants = false;}
        return trainingAuthorityLive;
      };
      const retainTrainingGrant = (candidate: DesktopHeadlessReadGrant | undefined) => {
        if (!trainingTarget) return true;
        try {
          if (!candidate || types.isProxy(candidate)) throw new Error("Unavailable training read grant.");
          if (!trainingGrants.has(candidate)) {
            if (trainingGrants.size >= maximumTrainingGrants) throw new Error("Training read grant observations exceed their bound.");
            const keys = ["organizationId", "principalId", "registeredClientId", "workspaceIds", "operations",
              "planReview", "isCurrent", "isReadCurrent"] as const;
            const fields: Record<string, unknown> = {};
            for (const key of keys) {
              const field = Object.getOwnPropertyDescriptor(candidate, key);
              if (!field || !("value" in field) || !field.enumerable) throw new Error("Unavailable training read grant.");
              fields[key] = field.value;
            }
            const currentCheck = fields.isCurrent, readCheck = fields.isReadCurrent;
            if (fields.planReview !== true || typeof currentCheck !== "function" || types.isProxy(currentCheck) ||
                typeof readCheck !== "function" || types.isProxy(readCheck)) throw new Error("Unavailable training read grant.");
            const scope = () => copyHeadlessModelPlanData({workspaceIds: fields.workspaceIds, operations: fields.operations});
            const originalScope = JSON.stringify(scope());
            const same = () => keys.every(key => {
              const field = Object.getOwnPropertyDescriptor(candidate, key);
              return field && "value" in field && field.enumerable && field.value === fields[key];
            }) && JSON.stringify(scope()) === originalScope;
            trainingGrants.set(candidate, () => same() &&
              isHeadlessReadCurrent(() => Reflect.apply(currentCheck, candidate, [])) &&
              isHeadlessReadCurrent(() => Reflect.apply(readCheck, candidate, [])) && same());
          }
          return trainingGrantsLive();
        } catch {trainingAuthorityLive = false; return false;}
      };
      if (parsed.ok && ((isHeadlessModelReadOperation(parsed.request.operation) || parsed.request.operation === "models.preview-training-inputs") || parsed.request.operation === "models.preview-source")) {
        Object.freeze(parsed.request.input);
        Object.freeze(parsed.request);
      }
      if (parsed.ok && isHeadlessAssetReadOperation(parsed.request.operation)) {
        if (parsed.request.operation === "assets.read") Object.freeze(parsed.request.input.definitionRef);
        Object.freeze(parsed.request.input); Object.freeze(parsed.request);
      }
      const current = async () => {
        if (!isOpen() || !sameIdentity() || !trainingGrantsLive()) return undefined;
        const grant = await getCurrentGrant();
        if (!retainTrainingGrant(grant) || !trainingGrantsLive()) return undefined;
        return isOpen() && sameIdentity() && grant?.registeredClientId &&
          grant.organizationId === identity.organizationId && grant.principalId === identity.principalId
          ? grant : undefined;
      };
      const grant = await current();
      if (!grant) return forbidden;
      if (!parsed.ok) return parsed;
      const { operation, input } = parsed.request;
      const workspaceStatusCurrent = (candidate: DesktopHeadlessReadGrant) =>
        operation !== "workspaces.status" || candidate.isCurrent === undefined ||
        isHeadlessReadCurrent(() => candidate.isCurrent?.());
      const settingsCurrent = (candidate: DesktopHeadlessReadGrant) => operation !== "settings.readiness" ||
        (isHeadlessReadCurrent(() => candidate.isCurrent?.()) && isHeadlessReadCurrent(() => candidate.isReadCurrent?.()));
      if (!workspaceStatusCurrent(grant) || !settingsCurrent(grant)) return forbidden;
      const modelRead = (isHeadlessModelReadOperation(operation) || operation === "models.preview-training-inputs") || operation === "models.preview-source" || isHeadlessModelTaskReadOperation(operation), modelFence = grant.isCurrent;
      const assetRead = isHeadlessSystemOperationReadOperation(operation) || isHeadlessSystemReleaseReadOperation(operation) || operation === "systems.prepare-build" || operation === "systems.prepare-design-change" || operation === "systems.lifecycle-inputs" || operation === HEADLESS_ASSET_TRUST_OPERATION || isHeadlessAssetDraftInputOperation(operation) || isHeadlessAssetReadOperation(operation) || operation === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION || isHeadlessAssetPlanInputOperation(operation);
      const sourceFence = grant.isReadCurrent;
      if (operation === "models.preview-source" && (grant.modelSourceRead !== true || !isHeadlessReadCurrent(sourceFence))) return forbidden;
      if (isHeadlessModelTaskReadOperation(operation) && !(trainingTarget ? trainingGrantsLive() : isHeadlessReadCurrent(sourceFence))) return forbidden;
      if (!grant.operations.includes(operation)) return forbidden;
      if ((modelRead || assetRead || isHeadlessDataReadOperation(operation) || isHeadlessContextReadOperation(operation) || operation === "context.task" || operation === "context.saved" || operation === "context.preview-query" || operation === "context.preview-rebuild") && grant.planReview !== true) return forbidden;
      if ((modelRead || assetRead) && !(trainingTarget ? trainingGrantsLive() : isHeadlessReadCurrent(modelFence))) return forbidden;
      if (!supports(operation)) return { ok: false, code: "headless.unsupported-operation" };
      const clientId = grant.registeredClientId;
      const currentScopedGrant = async (workspaces: readonly WorkspaceId[]) => {
        const latest = await current();
        return latest?.registeredClientId === clientId && latest.operations.includes(operation) &&
          (!(modelRead || assetRead || isHeadlessDataReadOperation(operation) || isHeadlessContextReadOperation(operation) || operation === "context.task" || operation === "context.saved" || operation === "context.preview-query" || operation === "context.preview-rebuild") || latest.planReview === true && (modelRead || assetRead ? (trainingTarget ? trainingGrantsLive() : isHeadlessReadCurrent(latest.isCurrent)) : latest.isCurrent?.() !== false)) &&
          (operation !== "models.preview-source" || latest.modelSourceRead === true && isHeadlessReadCurrent(latest.isReadCurrent)) &&
          (!isHeadlessModelTaskReadOperation(operation) || (trainingTarget ? trainingGrantsLive() : isHeadlessReadCurrent(latest.isReadCurrent))) &&
          workspaces.every((id) => latest.workspaceIds.includes(id)) &&
          workspaceStatusCurrent(latest) && settingsCurrent(latest) &&
          (latest === grant || workspaceStatusCurrent(grant) && settingsCurrent(grant)) ? latest : undefined;
      };
      if (operation === "host.describe" || operation === "workspaces.list") {
        if (grant.workspaceIds.length > MAX_READ_ROWS) return tooLarge;
        const permitted = [...new Set(grant.workspaceIds)];
        const workspaces: WorkspaceRecord[] = [];
        for (const workspaceId of permitted) {
          const workspace = await authorizedWorkspace(workspaceId, "workspaces.list");
          if (workspace) workspaces.push(workspace);
        }
        const workspaceIds = workspaces.map((workspace) => workspace.workspaceId);
        for (const workspaceId of workspaceIds) {
          if (!await authorizedWorkspace(workspaceId, "workspaces.list")) return forbidden;
        }
        const latest = await currentScopedGrant(workspaceIds);
        if (!latest) return forbidden;
        const configuredImages=operation==="host.describe"&&latest.planReview===true&&isHeadlessReadCurrent(latest.isCurrent)
          ? dependencies.getImageOperations?.():undefined;
        const imageOperations=configuredImages&&HEADLESS_IMAGE_OPERATIONS.filter(op=>configuredImages.includes(op)&&
          (op!=="models.preview-image-inputs"||latest.modelSourceRead===true&&latest.operations.includes("models.record")));
        if (!isOpen()||!sameIdentity()||configuredImages&&!isHeadlessReadCurrent(latest.isCurrent))return forbidden;
        if (operation === "host.describe") return {
          ok: true, operation,
          value: {
            version: HEADLESS_CONTRACT_VERSION, hostIncarnationId, workspaces: workspaceIds,
            operations: HEADLESS_READ_OPERATIONS.filter((op) =>
              op !== "plan.capabilities" && op !== "workspaces.status" && latest.operations.includes(op) && supports(op) &&
              (!((isHeadlessSystemOperationReadOperation(op) || isHeadlessSystemReleaseReadOperation(op) || isHeadlessModelReadOperation(op) || op === HEADLESS_ASSET_TRUST_OPERATION || isHeadlessAssetDraftInputOperation(op) || isHeadlessAssetReadOperation(op) || isHeadlessAssetPlanInputOperation(op) || op === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION || op === "models.preview-training-inputs") || op === "models.preview-source" || isHeadlessModelTaskReadOperation(op) || isHeadlessDataReadOperation(op) || isHeadlessContextReadOperation(op) || op === "context.task" || op === "context.saved" || op === "context.preview-query" || op === "context.preview-rebuild") || latest.planReview === true) &&
              (op !== "models.preview-source" || latest.modelSourceRead === true)),
            ...(imageOperations?.length?{imageOperations}:{}),
          },
        };
        if (!workspaces.every((workspace) => boundedDisplayName(workspace.displayName))) return tooLarge;
        return { ok: true, operation, value: workspaces.map(({ workspaceId, displayName }) => ({ workspaceId, displayName })) };
      }
      const { workspaceId } = input;
      if (!grant.workspaceIds.includes(workspaceId) || !await authorizedWorkspace(workspaceId, operation) ||
          !await currentScopedGrant([workspaceId])) return forbidden;
      let response: HeadlessReadResult;
      let capturedWorkflowRole: OrganizationRole | undefined;
      switch (operation) {
        case "settings.readiness": {
          if (!readSettingsReadiness) return unavailable;
          const settings = await readSettingsReadiness({hostIncarnationId, workspaceId}, async () =>
            Boolean(await authorizedWorkspace(workspaceId, operation) && await currentScopedGrant([workspaceId])));
          response = settings.ok ? {ok: true, operation, value: settings.value} : settings;
          break;
        }
        case "workspaces.status":
          response = {ok: true, operation, value: {hostIncarnationId, workspaceId, status: "active"}};
          break;
        case "models.review-training":
        case "models.training-task": {
          const reader = operation === "models.review-training" ? readTrainingReview : readTrainingTask;
          const decode = operation === "models.review-training" ? readHeadlessTrainingCompletionResult : readHeadlessTrainingTaskReadResult;
          let live = true;
          const trainingCurrent = () => {
            live = live && isOpen() && sameIdentity() && trainingGrantsLive();
            return live;
          };
          const allowed = async () => {
            live = trainingCurrent() && Boolean(await currentScopedGrant([workspaceId]) &&
              await authorizedWorkspace(workspaceId, operation)) && trainingCurrent();
            return live;
          };
          if (!reader || !await allowed()) return forbidden;
          const result = decode(copyHeadlessModelPlanData(await reader({
            scope: Object.freeze({...identity, workspaceId, registeredClientId: clientId}),
            selection: input.selection, isCurrent: trainingCurrent,
            ...(operation === "models.review-training" && "mode" in input && input.mode === "current-files" ? {mode: "current-files" as const} : {})})), input);
          return await allowed() ? result : forbidden;
        }
        case "models.review-download": {
          const currentModel = () => isOpen() && sameIdentity() && isHeadlessReadCurrent(modelFence) && isHeadlessReadCurrent(sourceFence);
          const allowed = async () => currentModel() && Boolean(await currentScopedGrant([workspaceId]) &&
            await authorizedWorkspace(workspaceId, operation)) && currentModel();
          if (!readModelCompletion || !await allowed()) return forbidden;
          const result = readHeadlessModelDownloadReviewResult(await readModelCompletion({scope: Object.freeze({...identity,
            workspaceId, registeredClientId: clientId}), selection: input.selection, isCurrent: currentModel}), input);
          return await allowed() ? result : forbidden;
        }
        case "models.task": {
          const currentModel = () => isOpen() && sameIdentity() && isHeadlessReadCurrent(modelFence) && isHeadlessReadCurrent(sourceFence);
          const allowed = async () => currentModel() && Boolean(await currentScopedGrant([workspaceId]) &&
            await authorizedWorkspace(workspaceId, operation)) && currentModel();
          if (!readModelTask || !await allowed()) return forbidden;
          const result = await readModelTask({scope: Object.freeze({...identity, workspaceId, registeredClientId: clientId}),
            selection: input.selection, isCurrent: currentModel});
          if (!await allowed()) return forbidden;
          if (!result.ok) return result.code === "headless.forbidden" ? forbidden : unavailable;
          const value = readHeadlessModelTaskValue(result.value, input);
          return value ? {ok: true, operation, value} : unavailable;
        }
        case "context.preview-query": {
          if (!dependencies.getContextQueryPreview) return unavailable;
          const query = await dependencies.getContextQueryPreview();
          if (!await currentScopedGrant([workspaceId]) || !await authorizedWorkspace(workspaceId, operation)) return forbidden;
          const result = await query.execute({version: HEADLESS_CONTRACT_VERSION, operation, input}, {context: {
            organizationId: identity.organizationId, principalId: identity.principalId, workspaceId}, clientId,
            isCurrent: () => isOpen() && grant.isCurrent?.() !== false,
            stillAllowed: async () => Boolean(await currentScopedGrant([workspaceId]) && await authorizedWorkspace(workspaceId, operation))});
          return await currentScopedGrant([workspaceId]) && await authorizedWorkspace(workspaceId, operation) &&
            isOpen() && grant.isCurrent?.() !== false ? result : forbidden;
        }
        case "context.preview-rebuild": {
          if (!dependencies.getContextRebuildInputs) return unavailable;
          const rebuild = await dependencies.getContextRebuildInputs();
          if (!await currentScopedGrant([workspaceId]) || !await authorizedWorkspace(workspaceId, operation)) return forbidden;
          const result = await rebuild.execute({version: HEADLESS_CONTRACT_VERSION, operation, input}, {context: {
            organizationId: identity.organizationId, principalId: identity.principalId, workspaceId}, clientId,
            isCurrent: () => isOpen() && grant.isCurrent?.() !== false,
            stillAllowed: async () => Boolean(await currentScopedGrant([workspaceId]) && await authorizedWorkspace(workspaceId, operation))});
          return await currentScopedGrant([workspaceId]) && await authorizedWorkspace(workspaceId, operation) ? result : forbidden;
        }
        case "context.saved": {
          if (!dependencies.getContextSaved) return unavailable;
          const saved = await dependencies.getContextSaved();
          if (!await currentScopedGrant([workspaceId]) || !await authorizedWorkspace(workspaceId, operation)) return forbidden;
          const result = await saved.execute({version: HEADLESS_CONTRACT_VERSION, operation, input}, {context: {
            organizationId: identity.organizationId, principalId: identity.principalId, workspaceId}, clientId,
            stillAllowed: async () => Boolean(await currentScopedGrant([workspaceId]) && await authorizedWorkspace(workspaceId, operation))});
          return await currentScopedGrant([workspaceId]) && await authorizedWorkspace(workspaceId, operation) ? result : forbidden;
        }
        case "context.task": {
          if (!dependencies.getContextTask) return unavailable;
          const task = await dependencies.getContextTask();
          if (!await currentScopedGrant([workspaceId]) || !await authorizedWorkspace(workspaceId, operation)) return forbidden;
          const result = await task.execute({version: HEADLESS_CONTRACT_VERSION, operation, input}, {context: {
            organizationId: identity.organizationId, principalId: identity.principalId, workspaceId}, clientId,
            isCurrent: () => isOpen() && grant.isCurrent?.() !== false,
            queryStillAllowed: async () => Boolean(await currentScopedGrant([workspaceId]) && await authorizedWorkspace(workspaceId, operation, false, true)),
            stillAllowed: async () => Boolean(await currentScopedGrant([workspaceId]) && await authorizedWorkspace(workspaceId, operation))});
          const queryResult = result.ok && "query" in result.value;
          return await currentScopedGrant([workspaceId]) && await authorizedWorkspace(workspaceId, operation, false, queryResult) &&
            isOpen() && grant.isCurrent?.() !== false ? result : forbidden;
        }
        case "models.preview-training-inputs": {
          const live = () => isOpen() && sameIdentity() && trainingGrantsLive();
          const allowed = async () => live() && Boolean(await currentScopedGrant([workspaceId]) &&
            await authorizedWorkspace(workspaceId, operation)) && live();
          if (!getTrainingInputs || !await allowed() || !live()) return forbidden;
          const owner = await getTrainingInputs(Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId,
            workspaceId, registeredClientId: clientId}));
          const execute = captureHeadlessTrainingMethod<NonNullable<Awaited<ReturnType<GetHeadlessModelTrainingInputs>>>["execute"]>(owner, "execute");
          if (!await allowed() || !live()) return forbidden;
          if (!execute) return unavailable;
          const result = readHeadlessModelTrainingInputsResult(copyHeadlessModelPlanData(await execute(parsed.request, {hostIncarnationId,
            context: {organizationId: identity.organizationId, principalId: identity.principalId, workspaceId},
            clientId, stillAllowed: allowed, isCurrent: live})), input);
          if (!await allowed() || !live()) return forbidden;
          return result;
        }
        case "models.preview-source": {
          const currentModel = () => isOpen() && sameIdentity() && isHeadlessReadCurrent(modelFence) && isHeadlessReadCurrent(sourceFence);
          const allowed = async () => currentModel() && Boolean(await currentScopedGrant([workspaceId]) &&
            await authorizedWorkspace(workspaceId, operation)) && currentModel();
          if (!dependencies.getModelSource || !await allowed() || !currentModel()) return forbidden;
          const owner = await dependencies.getModelSource();
          if (!await allowed() || !currentModel()) return forbidden;
          const result = await owner.execute(parsed.request, {hostIncarnationId,
            context: {...identity, workspaceId}, clientId, modelSourceRead: true, stillAllowed: allowed, isCurrent: currentModel});
          if (!await allowed() || !currentModel()) return forbidden;
          if (!result.ok) return result.code === "headless.forbidden" ? forbidden : unavailable;
          if (result.operation !== operation) return unavailable;
          const value = readVerifiedHeadlessModelSourcePreview(result.value, input);
          return value ? {ok: true, operation, value} : unavailable;
        }
        case "assets.inspect-trust": {
          if (!getAssetTrust) return {ok: false, code: "headless.unsupported-operation"};
          let live = true;
          const currentAsset = () => (live = live && isOpen() && sameIdentity() && isHeadlessReadCurrent(modelFence));
          const allowed = async () => (live = currentAsset() && Boolean(await currentScopedGrant([workspaceId]) &&
            await authorizedWorkspace(workspaceId, operation) && await currentScopedGrant([workspaceId])) && currentAsset());
          if (!await allowed() || !currentAsset()) return forbidden;
          const owner = await getAssetTrust();
          const execute = captureHeadlessTrainingMethod<ReadHeadlessAssetTrustUseCase["execute"]>(owner, "execute");
          if (!await allowed() || !currentAsset()) return forbidden;
          if (!execute) return unavailable;
          const raw = await execute(parsed.request, {hostIncarnationId, clientId,
            context: Object.freeze({...identity, workspaceId}), stillAllowed: allowed, isCurrent: currentAsset});
          if (!currentAsset()) return forbidden;
          const result = readHeadlessAssetTrustResult(raw, parsed.request);
          if (!await allowed() || !currentAsset()) return forbidden;
          return currentAsset() ? result : forbidden;
        }
        case "assets.draft-inputs":
        case "assets.prepare-draft-change":
        case "assets.prepare-draft-transition": {
          if (!getAssetDraftInputs) return {ok: false, code: "headless.unsupported-operation"};
          let live = true;
          const currentAsset = () => (live = live && isOpen() && sameIdentity() && isHeadlessReadCurrent(modelFence));
          const allowed = async () => (live = currentAsset() && Boolean(await currentScopedGrant([workspaceId]) &&
            await authorizedWorkspace(workspaceId, operation, (operation === "assets.prepare-draft-change" || operation === "assets.prepare-draft-transition")) && await currentScopedGrant([workspaceId])) && currentAsset());
          if (!await allowed() || !currentAsset()) return forbidden;
          const owner = await getAssetDraftInputs();
          const execute = captureHeadlessTrainingMethod<ReadHeadlessAssetDraftInputsUseCase["execute"]>(owner, "execute");
          if (!await allowed() || !currentAsset()) return forbidden;
          if (!execute) return unavailable;
          const raw = await execute(parsed.request, {hostIncarnationId, clientId,
            context: Object.freeze({...identity, workspaceId}), stillAllowed: allowed, isCurrent: currentAsset});
          if (!currentAsset()) return forbidden;
          const result = readHeadlessAssetDraftInputsResult(raw, parsed.request);
          if (!await allowed() || !currentAsset()) return forbidden;
          return currentAsset() ? result : forbidden;
        }
        case "systems.prepare-design-change": {
          return readSystemDesign(parsed.request, {hostIncarnationId, clientId, context: Object.freeze({...identity, workspaceId}),
            isCurrent: () => isOpen() && sameIdentity() && isHeadlessReadCurrent(modelFence),
            stillAllowed: async () => Boolean(await currentScopedGrant([workspaceId]))});
        }
        case "systems.read-lifecycle":
        case "systems.prepare-operation": {
          return readSystemOperation(parsed.request, {hostIncarnationId, clientId, context: Object.freeze({...identity, workspaceId}),
            isCurrent: () => isOpen() && sameIdentity() && isHeadlessReadCurrent(modelFence),
            stillAllowed: async () => Boolean(await currentScopedGrant([workspaceId]))});
        }
        case "systems.prepare-release":
        case "systems.compare-releases": {
          return readSystemRelease(parsed.request, {hostIncarnationId, clientId, context: Object.freeze({...identity, workspaceId}),
            isCurrent: () => isOpen() && sameIdentity() && isHeadlessReadCurrent(modelFence),
            stillAllowed: async () => Boolean(await currentScopedGrant([workspaceId]))});
        }
        case "systems.prepare-build": {
          return readSystemBuild(parsed.request, {hostIncarnationId, clientId, context: Object.freeze({...identity, workspaceId}),
            isCurrent: () => isOpen() && sameIdentity() && isHeadlessReadCurrent(modelFence),
            stillAllowed: async () => Boolean(await currentScopedGrant([workspaceId]))});
        }
        case "systems.lifecycle-inputs": {
          return readSystemLifecycle(parsed.request, {hostIncarnationId, clientId, context: Object.freeze({...identity, workspaceId}),
            isCurrent: () => isOpen() && sameIdentity() && isHeadlessReadCurrent(modelFence),
            stillAllowed: async () => Boolean(await currentScopedGrant([workspaceId]))});
        }
        case "assets.plan-inputs":
        case "assets.prepare-plan-change": {
          if (!getAssetPlanInputs) return {ok: false, code: "headless.unsupported-operation"};
          let live = true;
          const currentAsset = () => (live = live && isOpen() && sameIdentity() && isHeadlessReadCurrent(modelFence));
          const allowed = async () => (live = currentAsset() && Boolean(await currentScopedGrant([workspaceId]) &&
            await authorizedWorkspace(workspaceId, operation, operation === "assets.prepare-plan-change") && await currentScopedGrant([workspaceId])) && currentAsset());
          if (!await allowed() || !currentAsset()) return forbidden;
          const owner = await getAssetPlanInputs();
          const execute = captureHeadlessTrainingMethod<ReadHeadlessAssetPlanInputsUseCase["execute"]>(owner, "execute");
          if (!await allowed() || !currentAsset()) return forbidden;
          if (!execute) return unavailable;
          const raw = await execute(parsed.request, {hostIncarnationId, clientId,
            context: Object.freeze({...identity, workspaceId}), stillAllowed: allowed, isCurrent: currentAsset});
          if (!currentAsset()) return forbidden;
          const result = readHeadlessAssetPlanInputsResult(raw, parsed.request);
          if (!await allowed() || !currentAsset()) return forbidden;
          return currentAsset() ? result : forbidden;
        }
        case "assets.preview-composition": {
          if (!getAssetCompositionPreview) return {ok: false, code: "headless.unsupported-operation"};
          const needsModel = headlessAssetPreviewNeedsModelRead(parsed.request.input.selection);
          let live = true;
          const current = () => (live = live && isOpen() && sameIdentity() && isHeadlessReadCurrent(modelFence));
          const allowed = async () => (live = current() && Boolean(await currentScopedGrant([workspaceId]) &&
            await authorizedWorkspace(workspaceId, operation, false, false, needsModel) && await currentScopedGrant([workspaceId])) && current());
          if (!await allowed() || !current()) return forbidden;
          const owner = await getAssetCompositionPreview();
          const execute = captureHeadlessTrainingMethod<PreviewHeadlessAssetCompositionUseCase["execute"]>(owner, "execute");
          if (!await allowed() || !current()) return forbidden;
          if (!execute) return unavailable;
          const raw = await execute(parsed.request, {hostIncarnationId, context: Object.freeze({...identity, workspaceId}), stillAllowed: allowed, isCurrent: current});
          if (!current()) return forbidden;
          const result = readHeadlessAssetCompositionPreviewResult(raw, parsed.request);
          if (!await allowed() || !current()) return forbidden;
          return current() ? result : forbidden;
        }
        case "assets.list":
        case "assets.read": {
          if (!getAssetMetadata) return {ok: false, code: "headless.unsupported-operation"};
          let live = true;
          const currentAsset = () => (live = live && isOpen() && sameIdentity() && isHeadlessReadCurrent(modelFence));
          const allowed = async () => (live = currentAsset() && Boolean(await currentScopedGrant([workspaceId]) &&
            await authorizedWorkspace(workspaceId, operation) && await currentScopedGrant([workspaceId])) && currentAsset());
          if (!await allowed() || !currentAsset()) return forbidden;
          const owner = await getAssetMetadata();
          const execute = captureHeadlessTrainingMethod<ReadHeadlessAssetMetadataUseCase["execute"]>(owner, "execute");
          if (!await allowed() || !currentAsset()) return forbidden;
          if (!execute) return unavailable;
          const raw = await execute(parsed.request, {hostIncarnationId, context: Object.freeze({...identity, workspaceId}),
            stillAllowed: allowed, isCurrent: currentAsset});
          if (!currentAsset()) return forbidden;
          const result = readHeadlessAssetMetadataResult(raw, parsed.request);
          if (!await allowed() || !currentAsset()) return forbidden;
          return currentAsset() ? result : forbidden;
        }
        case "models.inventory":
        case "models.record": {
          const currentModel = () => isOpen() && sameIdentity() && isHeadlessReadCurrent(modelFence);
          if (!dependencies.getModelMetadata || !currentModel()) return forbidden;
          const metadata = await dependencies.getModelMetadata();
          const allowed = async () => currentModel() && Boolean(await currentScopedGrant([workspaceId]) && await authorizedWorkspace(workspaceId, operation)) && currentModel();
          if (!await allowed() || !currentModel()) return forbidden;
          const result = await metadata.execute(parsed.request, {hostIncarnationId,
            context: {...identity, workspaceId}, stillAllowed: allowed, isCurrent: currentModel});
          if (!await allowed() || !currentModel()) return forbidden;
          if (!result.ok) return result.code === "headless.forbidden" ? forbidden
            : result.code === "headless.not-found" ? {ok: false, code: "headless.not-found"} : unavailable;
          if (operation === "models.inventory" && result.operation === operation) {
            const value = readHeadlessModelInventory(result.value, input);
            return value ? {ok: true, operation, value} : unavailable;
          }
          if (operation === "models.record" && result.operation === operation) {
            const value = readHeadlessModelRecord(result.value, input);
            return value ? {ok: true, operation, value} : unavailable;
          }
          return unavailable;
        }
        case "context.models":
        case "context.preview-generation": {
          if (!dependencies.getContextInputs) return unavailable;
          const inputs = await dependencies.getContextInputs();
          const result = await inputs.execute(parsed.request, {hostIncarnationId,
            context: {workspaceId, organizationId: identity.organizationId, principalId: identity.principalId},
            stillAllowed: async () => Boolean(await currentScopedGrant([workspaceId]) && await authorizedWorkspace(workspaceId, operation))});
          if (!await currentScopedGrant([workspaceId]) || !await authorizedWorkspace(workspaceId, operation)) return forbidden;
          if (!result.ok) return result;
          if (operation === "context.models" && result.operation === operation) {
            const value = readHeadlessContextModels(result.value, workspaceId);
            return value ? {ok: true, operation, value} : unavailable;
          }
          if (operation === "context.preview-generation" && result.operation === operation) {
            const value = readHeadlessContextPreview(result.prepared.preview, input);
            return value ? {ok: true, operation, value} : unavailable;
          }
          return unavailable;
        }
        case "data.dataset-task-review": {
          if (!dependencies.getDatasetTaskReview) return unavailable;
          const review = await dependencies.getDatasetTaskReview();
          const result = await review.execute({version: HEADLESS_CONTRACT_VERSION, operation, input}, {context: {
            organizationId: identity.organizationId, principalId: identity.principalId, workspaceId}, clientId,
            stillAllowed: async () => Boolean(await currentScopedGrant([workspaceId]) &&
              await authorizedWorkspace(workspaceId, operation))});
          return await currentScopedGrant([workspaceId]) && await authorizedWorkspace(workspaceId, operation) ? result : forbidden;
        }
        case "data.dataset-task-status": {
          if (!dependencies.getDatasetTaskStatus) return unavailable;
          const status = await dependencies.getDatasetTaskStatus();
          const result = await status.execute({version: HEADLESS_CONTRACT_VERSION, operation, input}, {context: {
            organizationId: identity.organizationId, principalId: identity.principalId, workspaceId}, clientId,
            stillAllowed: async () => Boolean(await currentScopedGrant([workspaceId]) &&
              await authorizedWorkspace(workspaceId, operation))});
          return await currentScopedGrant([workspaceId]) && await authorizedWorkspace(workspaceId, operation) ? result : forbidden;
        }
        case "data.preview-dataset-preparation": {
          if (!getDatasetInputs) return unavailable;
          const inputs = await getDatasetInputs();
          const result = await inputs.execute(parsed.request, {hostIncarnationId,
            context: {workspaceId, organizationId: identity.organizationId, principalId: identity.principalId},
            stillAllowed: async () => Boolean(await authorizedWorkspace(workspaceId, operation) && await currentScopedGrant([workspaceId])),
          });
          const value = result.ok ? readHeadlessDatasetPreparationPreview(result.prepared.preview, input) : undefined;
          response = result.ok ? value ? {ok: true, operation, value} : unavailable : result;
          break;
        }
        case "data.dataset-versions":
        case "data.compare-dataset-versions": {
          if (!getDatasetQueries) return unavailable;
          const queries = await getDatasetQueries();
          response = await queries.execute(parsed.request, {
            context: {workspaceId, organizationId: identity.organizationId, principalId: identity.principalId},
            stillAllowed: async () => Boolean(await authorizedWorkspace(workspaceId, operation) && await currentScopedGrant([workspaceId])),
          });
          break;
        }
        case "data.ingestion-status": {
          if (!getIngestionTasks) return unavailable;
          const ingestion = await getIngestionTasks();
          const result = await new ReadHeadlessIngestionStatusUseCase(ingestion).execute(parsed.request, {
            context: { workspaceId, organizationId: identity.organizationId, principalId: identity.principalId },
            stillAllowed: async () => Boolean(await authorizedWorkspace(workspaceId, operation) &&
              await currentScopedGrant([workspaceId])),
          });
          response = result.ok ? { ok: true, operation, value: result.value } : result;
          break;
        }
        case "systems.list": {
          const records = await getUseCases().list.execute({ workspaceId, includeArchived: false });
          response = records.length > MAX_READ_ROWS ? tooLarge
            : records.some((record) => record.targetWorkspaceId !== workspaceId) ? unavailable
              : records.every(validSystemSummary)
                ? { ok: true, operation, value: records.map(systemSummary) } : unavailable;
          break;
        }
        case "systems.read": {
          const { systemId } = input;
          const result = await getUseCases().read.execute({ workspaceId, systemId });
          response = !result.ok
            ? result.error.code === "system-builder.not-found" ? { ok: false, code: "headless.not-found" } : unavailable
            : result.value.targetWorkspaceId !== workspaceId || result.value.systemId !== systemId ? unavailable
              : validSystemSummary(result.value)
                ? { ok: true, operation, value: systemSummary(result.value) } : unavailable;
          break;
        }
        case "templates.list": {
          const templates = await getUseCases().listTemplates.execute();
          response = templates.length > MAX_READ_ROWS || !templates.every(({ displayName }) => boundedDisplayName(displayName))
            ? tooLarge : { ok: true, operation, value: templates.map(({ templateId, displayName }) => ({ templateId, displayName })) };
          break;
        }
        case "plan.capabilities": {
          const actions: HeadlessSystemManagementRequest["operation"][] = [];
          for (const action of new Set(planActions(grant))) {
            if ((action === "systems.create" || action === "systems.rename" || action === "systems.clone") &&
                await authorizedWorkspace(workspaceId, action, true)) actions.push(action);
          }
          response = {ok:true, operation, value:{workspaceId, actions, approval:"required"}};
          break;
        }
        case "systems.snapshot":
        case "systems.changes": {
          if (!committedChanges) return unavailable;
          const reader = {
            organizationId: identity.organizationId,
            scopeId: JSON.stringify([identity.principalId, clientId]),
            canRead: async (id: WorkspaceId) => id === workspaceId && Boolean(await currentScopedGrant([id])),
          };
          const failure = (code: string): HeadlessReadResult =>
            code === forbidden.code ? forbidden : code === tooLarge.code ? tooLarge : unavailable;
          if (operation === "systems.snapshot") {
            const result = await committedChanges.snapshot(workspaceId, reader);
            response = result.ok ? { ok: true, operation, value: result.value } : failure(result.error.code);
          } else {
            const result = await committedChanges.changes(workspaceId, input.cursor, reader);
            response = result.ok ? { ok: true, operation, value: result.value } : failure(result.error.code);
          }
          break;
        }
        case "workflows.list":
        case "workflows.prepare": {
          if (!workflows || !readWorkflowRole) return unavailable;
          const role = await readWorkflowRole();
          if (!role) return forbidden;
          capturedWorkflowRole = role;
          const workflowAccess = {
            context: { actorId: identity.principalId, organizationId: identity.organizationId, authenticated: true, roles: [role] },
            canRead: async (id: WorkspaceId) => id === workspaceId && Boolean(
              await authorizedWorkspace(id, operation) && await readWorkflowRole() === role && await currentScopedGrant([id])),
            canDiscoverApprovedTurns: async (id: WorkspaceId) => id === workspaceId && grant.conversation === true &&
              Boolean(await authorizedWorkspace(id, operation) && await readWorkflowRole() === role &&
                (await currentScopedGrant([id]))?.conversation === true),
          };
          if (operation === "workflows.list") {
            const result = await workflows.list(workspaceId, input.sourceKind, workflowAccess);
            response = result.ok ? { ok: true, operation, value: result.value } : result;
          } else {
            const result = await workflows.prepare(workspaceId, { profileId: input.profileId, source: input.source }, workflowAccess);
            response = result.ok ? { ok: true, operation, value: result.value } : result;
          }
          break;
        }
        case "conversation-tasks.read": {
          if (!conversationStatus) return unavailable;
          const result = await conversationStatus.read(workspaceId, input.sessionId, input.turnId, async () =>
            Boolean(await authorizedWorkspace(workspaceId, operation) && await currentScopedGrant([workspaceId])));
          response = result.ok ? { ok: true, operation, value: result.value } : result;
          break;
        }
      }
      if (!await authorizedWorkspace(workspaceId, operation)) return forbidden;
      if (capturedWorkflowRole && (!readWorkflowRole || await readWorkflowRole() !== capturedWorkflowRole || !isOpen()))
        return forbidden;
      const finalGrant = await currentScopedGrant([workspaceId]);
      if (!finalGrant || (response.ok && response.operation === "workflows.prepare" &&
          response.value.approvedSessionIds !== undefined && finalGrant.conversation !== true)) return forbidden;
      if (response.ok && response.operation === "plan.capabilities" && response.value.actions.length > 0) {
        if (finalGrant.planReview !== grant.planReview ||
            response.value.actions.some(action => !planActions(finalGrant).includes(action))) return forbidden;
        // The edit scope may narrow while the request checks individual actions.
        // Keep the policy as the last awaited check. Registry reads for direct
        // editors alone do not recheck workspace edit permission.
        if (!await authorizedWorkspace(workspaceId, "plan.capabilities", true) ||
            !isOpen() || finalGrant.isCurrent?.() === false) return forbidden;
      }
      if (parsed.request.operation === "plan.capabilities" && parsed.request.input.includeWorkspaceActions === true &&
          response.ok && response.operation === "plan.capabilities" && dependencies.allowWorkspaceActions === true &&
          grant.planReview === true && finalGrant.planReview === true) {
        const selected = await authorizedWorkspace(workspaceId, "workspaces.status");
        if (!selected) return forbidden;
        try {
          await authorization.authorizeWorkspaceOperation({workspace: selected, operation: "headless.workspaces.plan-capabilities",
            requiredScopes: ["workspace:read", "workspace:write"]});
        } catch {return forbidden;}
        if (!isOpen() || dependencies.allowWorkspaceActions !== true || !isHeadlessReadCurrent(grant.isCurrent) ||
            !isHeadlessReadCurrent(grant.isReadCurrent) || !isHeadlessReadCurrent(finalGrant.isCurrent) ||
            !isHeadlessReadCurrent(finalGrant.isReadCurrent)) return forbidden;
        return {...response, value: {...response.value, workspaceActions: {foundation: {
          packId: SYSTEM_FOUNDATION_PACK_ID, packVersion: SYSTEM_FOUNDATION_CURRENT_PACK_VERSION,
        }}}};
      }
      return response;
    } catch {
      return unavailable;
    }
  });
}

function systemSummary(record: SystemBuilderRecord): HeadlessSystemSummary {
  const { systemId, name, status, revision, currentRevisionId } = record;
  return { systemId, name, status, revision, ...(currentRevisionId === undefined ? {} : { currentRevisionId }) };
}

function validSystemSummary(record: SystemBuilderRecord): boolean {
  const { systemId, name, status, revision, currentRevisionId } = record;
  return isSystemBuilderSystemId(systemId) && boundedDisplayName(name) && isSystemBuilderStatus(status) &&
    Number.isSafeInteger(revision) && revision >= 1 &&
    (currentRevisionId === undefined || normalizeSystemBuilderRevisionId(currentRevisionId) === currentRevisionId);
}

function boundedDisplayName(value: string) {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_DISPLAY_LENGTH;
}
