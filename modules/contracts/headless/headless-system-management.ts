import {readHeadlessAssetDraftTransitionRequest, headlessAssetDraftTransitionTarget, type HeadlessAssetDraftTransitionRequest} from "./headless-asset-draft-transition";
import {readHeadlessAssetDraftChangeRequest, headlessAssetDraftChangeTarget, type HeadlessAssetDraftChangeRequest} from "./headless-asset-draft-change";
import { copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord } from "../shared";
import {
  isSystemBuilderSystemId, normalizeSystemBuilderRevisionId, normalizeSystemBuilderTemplateId,
  type SystemBuilderRevisionId, type SystemBuilderSystemId, type SystemBuilderTemplateId,
} from "../system-builder";
import { isWorkspaceId, type WorkspaceId } from "../workspace";
import { HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId } from "./headless-read-request";
import { readHeadlessLocalFileSavePlanRequest, type HeadlessLocalFileSavePlanRequest } from "./headless-data-local-file";
import { readHeadlessProviderFileSavePlanRequest, type HeadlessProviderFileSavePlanRequest } from "./headless-data-provider-file";
import {readHeadlessLocalDatasetPlanRequest, type HeadlessLocalDatasetPlanRequest} from "./headless-dataset-plan";
import {readHeadlessDatasetResultSavePlanRequest, type HeadlessDatasetResultSavePlanRequest} from "./headless-dataset-result-plan";
import {readHeadlessContextGenerationPlanRequest, type HeadlessContextGenerationPlanRequest,
  type HeadlessContextPackPlanRequest, type HeadlessContextRagPlanRequest} from "./headless-context-plan";
import {HEADLESS_CONTEXT_MAX_SOURCE_BYTES, HEADLESS_CONTEXT_MAX_SOURCES} from "./headless-context-preview";
import {readHeadlessContextResultSavePlanRequest, type HeadlessContextResultSavePlanRequest} from "./headless-context-result-plan";
import {readHeadlessContextQueryPlanRequest, type HeadlessContextQueryPlanRequest} from "./headless-context-query-plan";
import {HEADLESS_CONTEXT_QUERY_MAX_CHARACTERS} from "./headless-context-query-preview";
import {CONTEXT_GENERATION_LIMITS} from "../context-management";
import {HEADLESS_DATASET_MAX_SOURCE_BYTES, HEADLESS_DATASET_MAX_TOTAL_BYTES, HEADLESS_DATASET_MAX_ROWS_PER_SOURCE} from "./headless-dataset-preparation";
import type { HeadlessSemanticBatchRequest } from "./headless-semantic-batch";
import {readHeadlessModelDownloadPlanRequest, readHeadlessModelReferenceSavePlanRequest,
  type HeadlessModelDownloadPlanRequest, type HeadlessModelReferenceSavePlanRequest} from "./headless-model-download-plan";
import {readHeadlessModelTrainingPlanRequest, readHeadlessModelTrainingSavePlanRequest,
  type HeadlessModelTrainingPlanRequest, type HeadlessModelTrainingSavePlanRequest} from "./headless-model-training-plan";
import {projectHeadlessModelTrainingBuildPlanStep, projectHeadlessModelTrainingSaveBuildPlanStep} from "./headless-model-training-build-plan";
import {readHeadlessModelImageApprovalRequest, type HeadlessModelImageApprovalRequest} from "./headless-model-image-plan";
import {hasHeadlessImagePlanCapability, projectHeadlessModelImageBuildPlanStep} from "./headless-model-image-build-plan";
import {hasHeadlessImageImportPlanCapability, readHeadlessModelImageImportPlanRequest, projectHeadlessModelImageImportPlanStep,
  type HeadlessModelImageImportPlanRequest} from "./headless-model-image-import-plan";
import {readHeadlessAssetPlanChangeRequest, headlessAssetPlanChangeTarget, type HeadlessAssetPlanChangeRequest} from "./headless-asset-plan-change";
import {readHeadlessSystemDesignPlanRequest, headlessOriginalSystemDesignRequest, projectHeadlessSystemDesignPlanStep,
  type HeadlessSystemDesignPlanRequest} from "./headless-system-design-plan";
import {readHeadlessSystemBuildPlanRequest, projectHeadlessSystemBuildPlanStep,
  type HeadlessSystemBuildPlanRequest} from "./headless-system-build-plan";
import {readHeadlessSystemTestPlanRequest, projectHeadlessSystemTestPlanStep,
  type HeadlessSystemTestPlanRequest} from "./headless-system-test";

import {readHeadlessSystemReleasePlanRequest, projectHeadlessSystemReleasePlanStep, type HeadlessSystemReleasePlanRequest} from "./headless-system-release-plan";
import {readHeadlessSystemOperationPlanRequest, projectHeadlessSystemOperationPlanStep, type HeadlessSystemOperationDraft} from "./headless-system-operation";
import {readHeadlessWorkspaceActionDraft, type HeadlessWorkspaceActionDraft} from "./headless-workspace-action";

interface ManagementTarget {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly workspaceId: WorkspaceId;
  readonly idempotencyKey: string;
  readonly name: string;
}

interface SavedTarget extends ManagementTarget {
  readonly systemId: SystemBuilderSystemId;
  readonly baseRecordRevision: number;
  readonly baseRevisionId: SystemBuilderRevisionId;
}

export type HeadlessSystemManagementRequest =
  { readonly version: typeof HEADLESS_CONTRACT_VERSION } & (
    | { readonly operation: "systems.create"; readonly input: ManagementTarget & { readonly templateId: SystemBuilderTemplateId } }
    | { readonly operation: "systems.rename"; readonly input: SavedTarget & { readonly description?: string } }
    | { readonly operation: "systems.clone"; readonly input: SavedTarget }
  );

type PreQueryBuildPlanRequest = HeadlessSystemManagementRequest | HeadlessLocalFileSavePlanRequest | HeadlessProviderFileSavePlanRequest |
  HeadlessLocalDatasetPlanRequest | HeadlessDatasetResultSavePlanRequest | HeadlessContextGenerationPlanRequest | HeadlessContextResultSavePlanRequest;
type PreModelBuildPlanRequest = PreQueryBuildPlanRequest | HeadlessContextQueryPlanRequest;
type PreReferenceBuildPlanRequest = PreModelBuildPlanRequest | HeadlessModelDownloadPlanRequest;
type PreTrainingBuildPlanRequest = PreReferenceBuildPlanRequest | HeadlessModelReferenceSavePlanRequest;
type PreTrainingSaveBuildPlanRequest = PreTrainingBuildPlanRequest | HeadlessModelTrainingPlanRequest;
type PreAssetBuildPlanRequest = PreTrainingSaveBuildPlanRequest | HeadlessModelTrainingSavePlanRequest;
type PreDraftBuildPlanRequest = PreAssetBuildPlanRequest | HeadlessAssetPlanChangeRequest;
type PreTransitionBuildPlanRequest = PreDraftBuildPlanRequest | HeadlessAssetDraftChangeRequest;
type PreSystemDesignBuildPlanRequest = PreTransitionBuildPlanRequest | HeadlessAssetDraftTransitionRequest;
type PreSystemBuildPlanRequest = PreSystemDesignBuildPlanRequest | HeadlessSystemDesignPlanRequest;
type PreSystemTestBuildPlanRequest = PreSystemBuildPlanRequest | HeadlessSystemBuildPlanRequest;
type PreSystemReleaseBuildPlanRequest = PreSystemTestBuildPlanRequest | HeadlessSystemTestPlanRequest;
type PreSystemOperationBuildPlanRequest = PreSystemReleaseBuildPlanRequest | HeadlessSystemReleasePlanRequest;
type ExistingBuildPlanRequest = PreSystemOperationBuildPlanRequest | HeadlessSystemOperationDraft;
type ImageBuildPlanRequest = ExistingBuildPlanRequest | HeadlessModelImageApprovalRequest;
export type HeadlessBuildPlanRequest = ImageBuildPlanRequest | HeadlessModelImageImportPlanRequest | HeadlessWorkspaceActionDraft;
type PreContextResultBuildPlanRequest = Exclude<PreQueryBuildPlanRequest, HeadlessContextResultSavePlanRequest>;
type LegacyBuildPlanRequest = Exclude<PreContextResultBuildPlanRequest, HeadlessContextGenerationPlanRequest>;
export interface HeadlessBuildPlanCapabilities {
  readonly allowLocalFileSave: boolean;
  readonly allowProviderFileSave?: boolean;
  readonly allowLocalDatasetPreparation?: boolean;
  readonly allowDatasetResultSave?: boolean;
  readonly allowContextPackGeneration?: boolean;
  readonly allowContextRagGeneration?: boolean;
  readonly allowContextResultSave?: boolean;
  readonly allowContextQuery?: boolean;
  readonly allowModelDownload?: boolean;
  readonly allowModelReferenceSave?: boolean;
  /** Trusted private opt-in; parsing alone cannot approve or start training. */
  readonly allowModelTraining?: boolean;
  /** Separate exact Save permission; training/download capabilities do not enable it. */
  readonly allowModelTrainingSave?: boolean;
  /** Exact original-owner metadata validation is separately mandatory. */
  readonly allowAssetPlanChanges?: boolean;
  /** Separate original authoring owner; composition-plan permission does not enable drafts. */
  readonly allowAssetDraftChanges?: boolean;
  /** Original review/publication owner; draft Save cannot enable transitions. */
  readonly allowAssetDraftTransitions?: boolean;
  /** Separate original preview/Save owner; existing System/Asset gates cannot enable it. */
  readonly allowSystemDesignChanges?: boolean;
  /** Separate original build owner; design Save and Model permissions cannot enable it. */
  readonly allowSystemBuilds?: boolean;
  /** Separate fixed-profile test opt-in; build approval does not enable tests. */
  readonly allowSystemTests?: boolean;
  /** Separate exact publication approval; build/test grants never enable it. */
  readonly allowSystemReleases?: boolean;
  /** Private exact operational consent; a separate original-owner validator is mandatory. */
  readonly allowSystemOperations?: boolean;
  /** Trusted exact image-plan opt-in; no runtime or output-import grant. */
  readonly allowModelImageGeneration?: boolean;
  /** Separate exact output-import approval; generation cannot enable it. */
  readonly allowModelImageImport?: boolean;
  /** Separate opt-in by the original Workspace approval owner. */
  readonly allowWorkspaceActions?: boolean;
}

/** Serialize the saved effect without the connection identity or its receipt key. */
export function serializeHeadlessMutationInput(
  request: HeadlessBuildPlanRequest | Extract<HeadlessSemanticBatchRequest, { operation: "systems.apply-edits" }>,
): string {
  const original = request.operation === "systems.apply-edits" && Object.prototype.hasOwnProperty.call(request.input, "requiredScopes")
    ? headlessOriginalSystemDesignRequest(request as HeadlessSystemDesignPlanRequest) : request;
  const { hostIncarnationId: _host, idempotencyKey: _key, ...input } = original.input;
  return JSON.stringify({ version: request.version, operation: request.operation, input }, (_name, item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    return Object.fromEntries(Object.entries(item).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0));
  });
}

const commonFields = ["hostIncarnationId", "workspaceId", "idempotencyKey", "name"];
const savedFields = [...commonFields, "systemId", "baseRecordRevision", "baseRevisionId"];
const invalid = { ok: false, code: "headless.invalid-request" } as const;

export const HEADLESS_MAX_BUILD_PLAN_STEPS = 8;
const PLAN_PREVIEW_VERSION = "aisb-build-plan-preview-v1";
const PROVIDER_FILE_PLAN_PREVIEW_VERSION = "aisb-build-plan-preview-v3";
const LOCAL_FILE_PLAN_PREVIEW_VERSION = "aisb-build-plan-preview-v2";
const LOCAL_DATASET_PLAN_PREVIEW_VERSION = "aisb-build-plan-preview-v4";
const DATASET_RESULT_PLAN_PREVIEW_VERSION = "aisb-build-plan-preview-v5";
const CONTEXT_PACK_PLAN_PREVIEW_VERSION = "aisb-build-plan-preview-v6";
const CONTEXT_RAG_PLAN_PREVIEW_VERSION = "aisb-build-plan-preview-v7";
const CONTEXT_RESULT_PLAN_PREVIEW_VERSION = "aisb-build-plan-preview-v8";
const CONTEXT_REBUILD_PLAN_PREVIEW_VERSION = "aisb-build-plan-preview-v9";
const CONTEXT_QUERY_PLAN_PREVIEW_VERSION = "aisb-build-plan-preview-v10";
const MODEL_DOWNLOAD_PLAN_PREVIEW_VERSION = "aisb-build-plan-preview-v11";
const MODEL_REFERENCE_PLAN_PREVIEW_VERSION = "aisb-build-plan-preview-v12";
const MODEL_TRAINING_PLAN_PREVIEW_VERSION = "aisb-build-plan-preview-v13";
const MODEL_TRAINING_SAVE_PLAN_PREVIEW_VERSION = "aisb-build-plan-preview-v14";
const MODEL_TRAINING_RESOURCE_PLAN_PREVIEW_VERSION = "aisb-build-plan-preview-v15";
const ASSET_PLAN_PREVIEW_VERSION = "aisb-build-plan-preview-v16";
const ASSET_DRAFT_PREVIEW_VERSION = "aisb-build-plan-preview-v17";
const proposalFields = ["operation", "idempotencyKey", "name", "templateId", "systemId",
  "baseRecordRevision", "baseRevisionId", "description", "taskId", "fileId", "taskRevision", "sources", "recipe", "split", "qualityPreset",
  "reportFingerprint", "outputBaseName", "settings", "rebuildOf", "reference", "queryDigest", "modelRecordId", "modelUpdatedAt", "maximumResults", "embeddingDevice",
  "sourceManifest", "allowedOrigins", "maximumDurationSeconds", "inferenceMode", "model", "dataset", "training", "candidateDigest", "resourcePolicy", "change", "sourceFingerprint", "previewDigest", "edits", "requiredScopes", "summary",
  "profileDigest", "preparationDigest", "resources", "profile", "revisionId", "buildId", "lockDigest", "manifestDigest", "entityType", "profileId",
  "buildRevision", "testTaskId", "releaseId", "releaseDigest", "artifactSetDigest", "destination", "compatibility", "recordedTest",
  "action", "expectedRevision", "lifecycle", "hostPolicyDigest", "operationPolicyDigest", "operationContextDigest", "selectedRunDigest", "relatedRelease", "limits"];

/** A decoded request carries data only. The running host supplies and checks identity. */
export function parseHeadlessSystemManagementRequest(value: unknown, host: HeadlessHostIncarnationId):
  { readonly ok: true; readonly request: HeadlessSystemManagementRequest } |
  { readonly ok: false; readonly code: "headless.invalid-request" | "headless.host-changed" | "headless.unsupported-version" } {
  try {
    const { version, operation, input: rawInput } = readStrictPassiveRecord(
      copyBoundedPassiveData(value), ["version", "operation", "input"],
    );
    if (typeof version !== "string" || !isHeadlessHostIncarnationId(host)) return invalid;
    if (version !== HEADLESS_CONTRACT_VERSION) return { ok: false, code: "headless.unsupported-version" };
    if (operation !== "systems.create" && operation !== "systems.rename" && operation !== "systems.clone") return invalid;
    const input = readStrictPassiveRecord(rawInput, operation === "systems.create" ? [...commonFields, "templateId"]
      : operation === "systems.rename" ? [...savedFields, "description"] : savedFields);
    const { hostIncarnationId, workspaceId, idempotencyKey, name } = input;
    if (!isHeadlessHostIncarnationId(hostIncarnationId) || !isWorkspaceId(workspaceId) ||
        !isHeadlessHostIncarnationId(idempotencyKey) || !boundedText(name, 120)) return invalid;
    const common = { hostIncarnationId, workspaceId, idempotencyKey, name };
    let request: HeadlessSystemManagementRequest;
    if (operation === "systems.create") {
      if (typeof input.templateId !== "string" || input.templateId.length > 128) return invalid;
      const templateId = normalizeSystemBuilderTemplateId(input.templateId);
      if (templateId !== input.templateId) return invalid;
      request = { version, operation, input: { ...common, templateId } };
    } else {
      const { systemId, baseRecordRevision, baseRevisionId: rawRevision } = input;
      if (!isSystemBuilderSystemId(systemId) || typeof baseRecordRevision !== "number" ||
          !Number.isSafeInteger(baseRecordRevision) || baseRecordRevision <= 0 || !boundedText(rawRevision, 160)) return invalid;
      const baseRevisionId = normalizeSystemBuilderRevisionId(rawRevision);
      const saved = { ...common, systemId, baseRecordRevision, baseRevisionId };
      if (operation === "systems.clone") request = { version, operation, input: saved };
      else {
        const { description } = input;
        if (description !== undefined && !boundedText(description, 1_000, true)) return invalid;
        request = { version, operation, input: { ...saved, ...(description !== undefined ? { description } : {}) } };
      }
    }
    return hostIncarnationId === host ? { ok: true, request } : { ok: false, code: "headless.host-changed" };
  } catch {
    return invalid;
  }
}

function boundedText(value: unknown, limit: number, allowLineBreaks = false): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= limit && value === value.trim() &&
    !(allowLineBreaks ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(value) &&
    !hasKnownPassiveCredential(value);
}

function projectSystemPlanStep({ operation, input: { hostIncarnationId: _host, workspaceId: _workspace, ...input } }:
  HeadlessSystemManagementRequest) {
  return { operation, input, effect: "saved-system-write" as const, externalProviderCalls: 0 as const };
}

function projectLocalFilePlanStep({ operation, input: { hostIncarnationId: _host, workspaceId: _workspace, ...input } }:
  HeadlessLocalFileSavePlanRequest) {
  return { operation, input, effect: "save-local-source" as const, externalProviderCalls: 0 as const };
}

function projectProviderFilePlanStep({ operation, input: { hostIncarnationId: _host, workspaceId: _workspace, ...input } }:
  HeadlessProviderFileSavePlanRequest) {
  return { operation, input, effect: "save-provider-source" as const, externalProviderCalls: "required" as const };
}

function projectLocalDatasetPlanStep({operation, input: {hostIncarnationId: _host, workspaceId: _workspace, ...input}}:
  HeadlessLocalDatasetPlanRequest) {
  return {operation, input, effect: "prepare-local-dataset" as const, externalProviderCalls: 0 as const, modelCalls: 0 as const,
    maximumSourceBytes: HEADLESS_DATASET_MAX_SOURCE_BYTES, maximumTotalBytes: HEADLESS_DATASET_MAX_TOTAL_BYTES,
    maximumRowsPerSource: HEADLESS_DATASET_MAX_ROWS_PER_SOURCE, outputFormat: "jsonl" as const, reviewRequired: true as const};
}

function projectDatasetResultPlanStep({operation, input: {hostIncarnationId: _host, workspaceId: _workspace, ...input}}:
  HeadlessDatasetResultSavePlanRequest) {
  return {operation, input, effect: "save-prepared-dataset" as const, externalProviderCalls: 0 as const,
    modelCalls: 0 as const, outputFormat: "jsonl" as const, immutableVersion: true as const};
}

function projectContextPackPlanStep({operation, input: {hostIncarnationId: _host, workspaceId: _workspace, ...input}}:
  HeadlessContextPackPlanRequest) {
  return {operation, input, effect: "generate-context-pack" as const, externalProviderCalls: 0 as const, modelCalls: 0 as const,
    maximumSources: HEADLESS_CONTEXT_MAX_SOURCES, maximumSourceBytes: HEADLESS_CONTEXT_MAX_SOURCE_BYTES,
    maximumTotalBytes: HEADLESS_CONTEXT_MAX_SOURCES * HEADLESS_CONTEXT_MAX_SOURCE_BYTES,
    maximumChunks: 1000 as const, reviewRequired: true as const, explicitSaveRequired: true as const};
}

function projectContextRagPlanStep({operation, input: {hostIncarnationId: _host, workspaceId: _workspace, ...input}}:
  HeadlessContextRagPlanRequest) {
  return {operation, input, effect: "generate-rag-database" as const, externalProviderCalls: 0 as const, modelCalls: "required" as const,
    maximumSources: HEADLESS_CONTEXT_MAX_SOURCES, maximumSourceBytes: HEADLESS_CONTEXT_MAX_SOURCE_BYTES,
    maximumTotalBytes: HEADLESS_CONTEXT_MAX_SOURCES * HEADLESS_CONTEXT_MAX_SOURCE_BYTES,
    maximumChunks: 1000 as const, reviewRequired: true as const, explicitSaveRequired: true as const};
}

function projectContextResultPlanStep({operation, input: {hostIncarnationId: _host, workspaceId: _workspace, ...input}}:
  HeadlessContextResultSavePlanRequest) {
  return {operation, input, effect: "save-reviewed-context" as const, externalProviderCalls: 0 as const, modelCalls: 0 as const,
    maximumArtifactBytes: CONTEXT_GENERATION_LIMITS.maximumArtifactBytes, exactReviewRequired: true as const};
}
function projectContextQueryPlanStep({operation, input: {hostIncarnationId: _host, workspaceId: _workspace, ...input}}:
  HeadlessContextQueryPlanRequest) {
  return {operation, input, effect: "query-saved-context" as const, externalProviderCalls: 0 as const, modelCalls: "required" as const,
    maximumArtifactBytes: CONTEXT_GENERATION_LIMITS.maximumArtifactBytes, maximumQueryCharacters: HEADLESS_CONTEXT_QUERY_MAX_CHARACTERS,
    outputFormat: "citation-summary" as const, writesSavedData: false as const};
}
function projectBuildPlanStep(request: PreQueryBuildPlanRequest) {
  return request.operation === "context.save-result" ? projectContextResultPlanStep(request)
    : request.operation === "context.generate-rag" ? projectContextRagPlanStep(request)
      : request.operation === "context.generate-pack" ? projectContextPackPlanStep(request)
        : request.operation === "data.save-prepared-dataset" ? projectDatasetResultPlanStep(request)
          : request.operation === "data.prepare-local-dataset" ? projectLocalDatasetPlanStep(request)
            : request.operation === "data.save-provider-source" ? projectProviderFilePlanStep(request)
              : request.operation === "data.save-local-source" ? projectLocalFilePlanStep(request) : projectSystemPlanStep(request);
}

function projectModelDownloadPlanStep({operation, input: {hostIncarnationId: _host, workspaceId: _workspace, ...input}}:
  HeadlessModelDownloadPlanRequest) {
  return {operation, input, effect: "download-model-files" as const, externalProviderCalls: "required" as const, modelCalls: 0 as const,
    maximumTotalBytes: input.sourceManifest.source.totalBytes, temporaryStorageEstimateBytes: input.sourceManifest.source.totalBytes * 2,
    maximumDurationSeconds: input.maximumDurationSeconds, explicitSaveRequired: true as const, loadsModel: false as const,
    writesModelRegistry: false as const, fileTransferAccess: "public-without-credentials" as const};
}
function projectAnyBuildPlanStep(request: PreReferenceBuildPlanRequest) {
  return request.operation === "models.download" ? projectModelDownloadPlanStep(request) : request.operation === "context.query"
    ? projectContextQueryPlanStep(request) : projectBuildPlanStep(request);
}
function projectModelReferencePlanStep({operation, input: {hostIncarnationId: _host, workspaceId: _workspace, ...input}}:
  HeadlessModelReferenceSavePlanRequest) {
  return {operation, input, effect: "save-reviewed-model-reference" as const, externalProviderCalls: 0 as const, modelCalls: 0 as const,
    loadsModel: false as const, writesModelRegistry: true as const, storageAuthority: "reference-only" as const,
    runtimeReadiness: "not-checked" as const, exactReviewRequired: true as const};
}
function projectFullBuildPlanStep(request: PreTrainingBuildPlanRequest) {
  return request.operation === "models.save-download" ? projectModelReferencePlanStep(request) : projectAnyBuildPlanStep(request);
}
function projectTrainingOrExistingPlanStep(request: PreTrainingSaveBuildPlanRequest) {
  return request.operation === "models.train" ? projectHeadlessModelTrainingBuildPlanStep(request) : projectFullBuildPlanStep(request);
}
function projectTrainingSaveOrExistingPlanStep(request: PreAssetBuildPlanRequest) {
  return request.operation === "models.save-training" ? projectHeadlessModelTrainingSaveBuildPlanStep(request) : projectTrainingOrExistingPlanStep(request);
}
function projectAssetOrExistingPlanStep(request: PreDraftBuildPlanRequest) {
  if (request.operation !== "assets.change-plan") return projectTrainingSaveOrExistingPlanStep(request);
  const {hostIncarnationId: _host, workspaceId: _workspace, ...input} = request.input;
  return {operation: request.operation, input, effect: "saved-asset-plan-write" as const, externalProviderCalls: 0 as const, modelCalls: 0 as const,
    requiredScopes: ["workspace:read", "asset:read", "asset:write"] as const, executionReadiness: "not-checked" as const};
}

function projectDraftOrExistingPlanStep(request: PreTransitionBuildPlanRequest) {
  if (request.operation !== "assets.change-draft") return projectAssetOrExistingPlanStep(request);
  const {hostIncarnationId: _host, workspaceId: _workspace, ...input} = request.input;
  return {operation: request.operation, input, effect: "custom-asset-draft-write" as const, externalProviderCalls: 0 as const, modelCalls: 0 as const,
    requiredScopes: ["workspace:read", "asset:read", "asset:write"] as const, executionReadiness: "not-checked" as const};
}

const ASSET_DRAFT_TRANSITION_PREVIEW_VERSION = "aisb-build-plan-preview-v18" as const;
function projectTransitionOrExistingPlanStep(request: PreSystemDesignBuildPlanRequest) {
  if (request.operation !== "assets.transition-draft") return projectDraftOrExistingPlanStep(request);
  const {hostIncarnationId: _host, workspaceId: _workspace, ...input} = request.input;
  return {operation: request.operation, input, effect: "custom-asset-transition" as const, externalProviderCalls: 0 as const, modelCalls: 0 as const,
    requiredScopes: ["workspace:read", "asset:read", "asset:write"] as const, executionReadiness: "not-checked" as const};
}
const SYSTEM_DESIGN_PREVIEW_VERSION = "aisb-build-plan-preview-v19" as const;
function projectSystemDesignOrExistingPlanStep(request: PreSystemBuildPlanRequest) {
  return request.operation === "systems.apply-edits" ? projectHeadlessSystemDesignPlanStep(request) : projectTransitionOrExistingPlanStep(request);
}
const SYSTEM_BUILD_PREVIEW_VERSION = "aisb-build-plan-preview-v20" as const;
function projectSystemBuildOrExistingPlanStep(request: PreSystemTestBuildPlanRequest) {
  return request.operation === "systems.request-build" ? projectHeadlessSystemBuildPlanStep(request) : projectSystemDesignOrExistingPlanStep(request);
}
const SYSTEM_TEST_PREVIEW_VERSION = "aisb-build-plan-preview-v21" as const;
function projectSystemTestOrExistingPlanStep(request: PreSystemReleaseBuildPlanRequest) {
  return request.operation === "systems.test-build" ? projectHeadlessSystemTestPlanStep(request) : projectSystemBuildOrExistingPlanStep(request);
}

const SYSTEM_RELEASE_PREVIEW_VERSION = "aisb-build-plan-preview-v22" as const;
const SYSTEM_OPERATION_PREVIEW_VERSION = "aisb-build-plan-preview-v23" as const;

type PlanScope = { readonly hostIncarnationId: HeadlessHostIncarnationId; readonly workspaceId: WorkspaceId };
type PlanPreview<V, Step> = PlanScope & {
  readonly version: V;
  readonly approval: "required";
  readonly steps: readonly Step[];
};
type SystemStep = ReturnType<typeof projectSystemPlanStep>;
type LocalFileStep = ReturnType<typeof projectLocalFilePlanStep>;
type ProviderFileStep = ReturnType<typeof projectProviderFilePlanStep>;
type LocalDatasetStep = ReturnType<typeof projectLocalDatasetPlanStep>;
type DatasetResultStep = ReturnType<typeof projectDatasetResultPlanStep>;
type ContextPackStep = ReturnType<typeof projectContextPackPlanStep>;
type ContextRagStep = ReturnType<typeof projectContextRagPlanStep>;
type SystemPreview = PlanPreview<typeof PLAN_PREVIEW_VERSION, SystemStep>;
type MixedPreview = PlanPreview<typeof LOCAL_FILE_PLAN_PREVIEW_VERSION, SystemStep | LocalFileStep> |
  PlanPreview<typeof PROVIDER_FILE_PLAN_PREVIEW_VERSION, SystemStep | LocalFileStep | ProviderFileStep> |
  PlanPreview<typeof LOCAL_DATASET_PLAN_PREVIEW_VERSION, SystemStep | LocalFileStep | ProviderFileStep | LocalDatasetStep> |
  PlanPreview<typeof DATASET_RESULT_PLAN_PREVIEW_VERSION, SystemStep | LocalFileStep | ProviderFileStep | LocalDatasetStep | DatasetResultStep> |
  PlanPreview<typeof CONTEXT_PACK_PLAN_PREVIEW_VERSION, SystemStep | LocalFileStep | ProviderFileStep | LocalDatasetStep | DatasetResultStep | ContextPackStep> |
  PlanPreview<typeof CONTEXT_RAG_PLAN_PREVIEW_VERSION, SystemStep | LocalFileStep | ProviderFileStep | LocalDatasetStep | DatasetResultStep | ContextPackStep | ContextRagStep> |
  PlanPreview<typeof CONTEXT_RESULT_PLAN_PREVIEW_VERSION, ReturnType<typeof projectBuildPlanStep>> |
  PlanPreview<typeof CONTEXT_REBUILD_PLAN_PREVIEW_VERSION, ReturnType<typeof projectBuildPlanStep>> |
  PlanPreview<typeof CONTEXT_QUERY_PLAN_PREVIEW_VERSION, ReturnType<typeof projectBuildPlanStep> | ReturnType<typeof projectContextQueryPlanStep>> |
  PlanPreview<typeof MODEL_DOWNLOAD_PLAN_PREVIEW_VERSION, ReturnType<typeof projectAnyBuildPlanStep>> |
  PlanPreview<typeof MODEL_REFERENCE_PLAN_PREVIEW_VERSION, ReturnType<typeof projectFullBuildPlanStep>> |
  PlanPreview<typeof MODEL_TRAINING_PLAN_PREVIEW_VERSION, ReturnType<typeof projectTrainingOrExistingPlanStep>> |
  PlanPreview<typeof MODEL_TRAINING_SAVE_PLAN_PREVIEW_VERSION, ReturnType<typeof projectTrainingSaveOrExistingPlanStep>> |
  PlanPreview<typeof MODEL_TRAINING_RESOURCE_PLAN_PREVIEW_VERSION, ReturnType<typeof projectTrainingSaveOrExistingPlanStep>> |
  PlanPreview<typeof ASSET_PLAN_PREVIEW_VERSION, ReturnType<typeof projectAssetOrExistingPlanStep>> |
  PlanPreview<typeof ASSET_DRAFT_PREVIEW_VERSION, ReturnType<typeof projectDraftOrExistingPlanStep>> |
  PlanPreview<typeof ASSET_DRAFT_TRANSITION_PREVIEW_VERSION, ReturnType<typeof projectTransitionOrExistingPlanStep>> |
  PlanPreview<typeof SYSTEM_DESIGN_PREVIEW_VERSION, ReturnType<typeof projectSystemDesignOrExistingPlanStep>> |
  PlanPreview<typeof SYSTEM_BUILD_PREVIEW_VERSION, ReturnType<typeof projectSystemBuildOrExistingPlanStep>> |
  PlanPreview<typeof SYSTEM_TEST_PREVIEW_VERSION, ReturnType<typeof projectSystemTestOrExistingPlanStep>> |
  PlanPreview<typeof SYSTEM_RELEASE_PREVIEW_VERSION, ReturnType<typeof projectHeadlessSystemReleasePlanStep>> |
  PlanPreview<typeof SYSTEM_OPERATION_PREVIEW_VERSION, ReturnType<typeof projectHeadlessSystemOperationPlanStep>>;
type PlanSuccess<Request, Preview> = { readonly ok: true; readonly scope: PlanScope; readonly requests: readonly Request[];
  readonly preview: Preview };
type PlanFailure = typeof invalid | { readonly ok: false; readonly code: "headless.host-changed" };
type SystemProposal = PlanSuccess<HeadlessSystemManagementRequest, SystemPreview>;
type MixedProposal = PlanSuccess<ExistingBuildPlanRequest, MixedPreview>;
type ImagePreview = PlanPreview<"aisb-build-plan-preview-v24", MixedPreview["steps"][number] | ReturnType<typeof projectHeadlessModelImageBuildPlanStep>>;
type ImageProposal = PlanSuccess<ImageBuildPlanRequest, ImagePreview>;
type ImageImportPreview = PlanPreview<"aisb-build-plan-preview-v25", MixedPreview["steps"][number] | ReturnType<typeof projectHeadlessModelImageImportPlanStep>>;
type ImageImportProposal = PlanSuccess<ExistingBuildPlanRequest | HeadlessModelImageImportPlanRequest, ImageImportPreview>;
type WorkspaceActionPreview = PlanPreview<"aisb-build-plan-preview-v26", ReturnType<typeof projectWorkspaceActionPlanStep>>;
type WorkspaceActionProposal = PlanSuccess<HeadlessWorkspaceActionDraft, WorkspaceActionPreview>;

export function hasHeadlessWorkspaceActionPlanCapability(options: unknown): boolean {
  try {
    if (!options || typeof options !== "object") return false;
    const field = Object.getOwnPropertyDescriptor(options, "allowWorkspaceActions");
    return field?.enumerable === true && "value" in field && field.value === true;
  } catch {return false;}
}

function projectWorkspaceActionPlanStep(request: HeadlessWorkspaceActionDraft) {
  const {hostIncarnationId: _host, workspaceId: _workspace, ...input} = request.input;
  return {operation: request.operation, input, effect: "saved-workspace-action",
    requiredScopes: ["workspace:read", "workspace:write"]} as const;
}

function parseWorkspaceActionProposal(outer: Record<string, unknown>, rawSteps: unknown[], host: HeadlessHostIncarnationId,
  options: HeadlessBuildPlanCapabilities | undefined): WorkspaceActionProposal | PlanFailure {
  if (!hasHeadlessWorkspaceActionPlanCapability(options) || rawSteps.length !== 1 || !isHeadlessHostIncarnationId(host) ||
      !isHeadlessHostIncarnationId(outer.hostIncarnationId) || !isWorkspaceId(outer.workspaceId)) return invalid;
  if (outer.hostIncarnationId !== host) return {ok: false, code: "headless.host-changed"};
  const scope = {hostIncarnationId: host, workspaceId: outer.workspaceId};
  const {operation, ...fields} = readStrictPassiveRecord(rawSteps[0], ["operation", "idempotencyKey", "kind", "displayName",
    "includeSystemFoundationAssets", "targetWorkspaceId", "foundation"]);
  const parsed = readHeadlessWorkspaceActionDraft({version: HEADLESS_CONTRACT_VERSION, operation, input: {...scope, ...fields}}, host);
  if (!parsed.ok) return invalid;
  return {ok: true, scope, requests: [parsed.request],
    preview: {version: "aisb-build-plan-preview-v26", ...scope, approval: "required", steps: [projectWorkspaceActionPlanStep(parsed.request)]}};
}

/** Interpret passive proposals. A host must opt in to the exact local-file effect it can enforce. */
function parseExistingBuildPlanProposal(value: unknown, host: HeadlessHostIncarnationId): SystemProposal | PlanFailure;
function parseExistingBuildPlanProposal(value: unknown, host: HeadlessHostIncarnationId,
  options: HeadlessBuildPlanCapabilities): SystemProposal | MixedProposal | PlanFailure;
function parseExistingBuildPlanProposal(value: unknown, host: HeadlessHostIncarnationId,
  options?: HeadlessBuildPlanCapabilities): SystemProposal | MixedProposal | PlanFailure {
  try {
    const { hostIncarnationId, workspaceId, steps } = readStrictPassiveRecord(
      copyBoundedPassiveData(value), ["hostIncarnationId", "workspaceId", "steps"],
    );
    if (!isHeadlessHostIncarnationId(host) || !isHeadlessHostIncarnationId(hostIncarnationId) ||
        !isWorkspaceId(workspaceId) || !Array.isArray(steps) ||
        steps.length === 0 || steps.length > HEADLESS_MAX_BUILD_PLAN_STEPS) return invalid;
    if (hostIncarnationId !== host) return { ok: false, code: "headless.host-changed" } as const;
    const scope = { hostIncarnationId, workspaceId };
    const proposed: ExistingBuildPlanRequest[] = [];
    const keys = new Set<string>();
    const renamedSystems = new Set<SystemBuilderSystemId>();
    const selectedUploads = new Set<string>();
    const datasetSources = new Set<string>();
    const savedDatasets = new Set<string>();
    const savedContexts = new Set<string>();
    const selectedModels = new Set<string>();
    const savedModels = new Set<string>();
    const changedAssetPlans = new Set<string>();
    const changedAssetDrafts = new Set<string>(), createdDraftDefinitions = new Set<string>();
    let hasAssetDraftTransition = false;
    for (const step of steps) {
      const { operation, ...fields } = readStrictPassiveRecord(step, proposalFields);
      const input = { version: HEADLESS_CONTRACT_VERSION, operation, input: { ...scope, ...fields } };
      const decoded = operation === "systems.invoke-lifecycle" && options?.allowSystemOperations === true
        ? readHeadlessSystemOperationPlanRequest(input, host)
        : operation === "systems.approve-release" && options?.allowSystemReleases === true
        ? readHeadlessSystemReleasePlanRequest(input, host)
        : operation === "systems.test-build" && options?.allowSystemTests === true
        ? readHeadlessSystemTestPlanRequest(input, host)
        : operation === "systems.request-build" && options?.allowSystemBuilds === true
        ? readHeadlessSystemBuildPlanRequest(input, host)
        : operation === "systems.apply-edits" && options?.allowSystemDesignChanges === true
        ? readHeadlessSystemDesignPlanRequest(input, host)
        : operation === "assets.transition-draft" && options?.allowAssetDraftTransitions === true
        ? readHeadlessAssetDraftTransitionRequest(input, host)
        : operation === "assets.change-draft" && options?.allowAssetDraftChanges === true
        ? readHeadlessAssetDraftChangeRequest(input, host)
        : operation === "assets.change-plan" && options?.allowAssetPlanChanges === true
        ? readHeadlessAssetPlanChangeRequest(input, host)
        : operation === "models.save-training" && options?.allowModelTrainingSave === true
        ? readHeadlessModelTrainingSavePlanRequest(input, host)
        : operation === "models.train" && options?.allowModelTraining === true
        ? readHeadlessModelTrainingPlanRequest(input, host)
        : operation === "models.save-download" && options?.allowModelReferenceSave
        ? readHeadlessModelReferenceSavePlanRequest(input, host)
        : operation === "models.download" && options?.allowModelDownload
        ? readHeadlessModelDownloadPlanRequest(input, host)
        : operation === "data.save-local-source" && options?.allowLocalFileSave
        ? readHeadlessLocalFileSavePlanRequest(input, host)
        : operation === "data.save-provider-source" && options?.allowProviderFileSave
          ? readHeadlessProviderFileSavePlanRequest(input, host)
          : operation === "data.prepare-local-dataset" && options?.allowLocalDatasetPreparation
            ? readHeadlessLocalDatasetPlanRequest(input, host)
            : operation === "data.save-prepared-dataset" && options?.allowDatasetResultSave
              ? readHeadlessDatasetResultSavePlanRequest(input, host)
              : operation === "context.query" && options?.allowContextQuery
                ? readHeadlessContextQueryPlanRequest(input, host)
              : operation === "context.save-result" && options?.allowContextResultSave
                ? readHeadlessContextResultSavePlanRequest(input, host)
              : ((operation === "context.generate-pack" && options?.allowContextPackGeneration) ||
                 (operation === "context.generate-rag" && options?.allowContextRagGeneration))
                ? readHeadlessContextGenerationPlanRequest(input, host)
              : parseHeadlessSystemManagementRequest(input, host);
      if (!decoded.ok) return invalid;
      const request = decoded.request;
      if (keys.has(request.input.idempotencyKey)) return invalid;
      keys.add(request.input.idempotencyKey);
      if (request.operation === "data.save-local-source" || request.operation === "data.save-provider-source") {
        // Saving an item advances the shared upload revision. A later step
        // must start from the new revision and a new app selection.
        if (selectedUploads.has(request.input.taskId) || datasetSources.has(request.input.taskId)) return invalid;
        selectedUploads.add(request.input.taskId);
      } else if (request.operation === "data.prepare-local-dataset") {
        // Concrete source revisions must already exist. This plan does not
        // guess a mutable revision produced by an earlier source-save step.
        for (const source of request.input.sources) {
          if (selectedUploads.has(source.taskId)) return invalid;
          datasetSources.add(source.taskId);
        }
      } else if (request.operation === "context.generate-pack" || request.operation === "context.generate-rag") {
        for (const source of request.input.sources) if (source.kind === "ingestion-file") {
          if (selectedUploads.has(source.taskId)) return invalid;
          datasetSources.add(source.taskId);
        }
      } else if (request.operation === "data.save-prepared-dataset") {
        if (savedDatasets.has(request.input.taskId)) return invalid;
        savedDatasets.add(request.input.taskId);
      } else if (request.operation === "context.save-result") {
        if (savedContexts.has(request.input.taskId)) return invalid;
        savedContexts.add(request.input.taskId);
      } else if (request.operation === "models.save-download" || request.operation === "models.save-training") {
        if (savedModels.has(request.input.taskId)) return invalid;
        savedModels.add(request.input.taskId);
      } else if (request.operation === "models.download") {
        const selected = request.input.sourceManifest.source;
        const key = selected.modelId + "@" + selected.revision;
        if (selectedModels.has(key)) return invalid;
        selectedModels.add(key);
      } else if (request.operation === "assets.transition-draft") {
        if (!request.input.sourceFingerprint) return invalid;
        const target = JSON.stringify(headlessAssetDraftTransitionTarget(request));
        if (changedAssetDrafts.has(target)) return invalid;
        changedAssetDrafts.add(target); hasAssetDraftTransition = true;
      } else if (request.operation === "assets.change-draft") {
        if (!request.input.sourceFingerprint) return invalid;
        const target = JSON.stringify(headlessAssetDraftChangeTarget(request));
        if (changedAssetDrafts.has(target)) return invalid;
        changedAssetDrafts.add(target);
        const change = request.input.change;
        if (change.kind === "create-studio" || change.kind === "create-derived") {
          const reference = change.kind === "create-studio" ? change.definitionRef : change.derivedDefinitionRef;
          const key = JSON.stringify([reference.id, reference.version]);
          if (createdDraftDefinitions.has(key)) return invalid;
          createdDraftDefinitions.add(key);
        }
      } else if (request.operation === "assets.change-plan") {
        if (!request.input.sourceFingerprint) return invalid;
        const target = headlessAssetPlanChangeTarget(request);
        // Independent exact snapshots cannot survive an earlier write to the
        // same plan. A static compound build is one atomic approved change.
        if (changedAssetPlans.has(target)) return invalid;
        changedAssetPlans.add(target);
      } else if (request.operation !== "systems.create" && request.operation !== "context.query" && request.operation !== "models.train" && request.operation !== "systems.test-build" && request.operation !== "systems.approve-release" && request.operation !== "systems.invoke-lifecycle") {
        // A saved revision cannot be reused after a previous change to that system.
        if (renamedSystems.has(request.input.systemId)) return invalid;
        if (request.operation === "systems.rename" || request.operation === "systems.apply-edits") renamedSystems.add(request.input.systemId);
      }
      proposed.push(request);
    }
    const previewScope = { ...scope, approval: "required" as const };
    const operations = proposed.filter((request): request is HeadlessSystemOperationDraft => request.operation === "systems.invoke-lifecycle");
    if (operations.length) {
      if (operations.length !== 1 || proposed.length !== 1) return invalid;
      return {ok: true, scope, requests: operations,
        preview: {version: SYSTEM_OPERATION_PREVIEW_VERSION, ...previewScope, steps: operations.map(projectHeadlessSystemOperationPlanStep)}};
    }
    const preSystemOperations = proposed.filter((request): request is PreSystemOperationBuildPlanRequest => request.operation !== "systems.invoke-lifecycle");
    const releases = preSystemOperations.filter((request): request is HeadlessSystemReleasePlanRequest => request.operation === "systems.approve-release");
    if (releases.length) {
      // Publication needs its own exact decision; routine plan consent cannot include it.
      if (releases.length !== 1 || proposed.length !== 1) return invalid;
      return {ok: true, scope, requests: releases,
        preview: {version: SYSTEM_RELEASE_PREVIEW_VERSION, ...previewScope, steps: releases.map(projectHeadlessSystemReleasePlanStep)}};
    }
    const preSystemReleases = preSystemOperations.filter((request): request is PreSystemReleaseBuildPlanRequest => request.operation !== "systems.approve-release");
    if (preSystemReleases.some(request => request.operation === "systems.test-build")) return {ok: true, scope, requests: preSystemReleases,
      preview: {version: SYSTEM_TEST_PREVIEW_VERSION, ...previewScope, steps: preSystemReleases.map(projectSystemTestOrExistingPlanStep)}};
    const preSystemTests = preSystemReleases.filter((request): request is PreSystemTestBuildPlanRequest => request.operation !== "systems.test-build");
    if (preSystemTests.some(request => request.operation === "systems.request-build")) return {ok: true, scope, requests: preSystemTests,
      preview: {version: SYSTEM_BUILD_PREVIEW_VERSION, ...previewScope, steps: preSystemTests.map(projectSystemBuildOrExistingPlanStep)}};
    const preSystemBuild = preSystemTests.filter((request): request is PreSystemBuildPlanRequest => request.operation !== "systems.request-build");
    if (preSystemBuild.some(request => request.operation === "systems.apply-edits")) return {ok: true, scope, requests: preSystemBuild,
      preview: {version: SYSTEM_DESIGN_PREVIEW_VERSION, ...previewScope, steps: preSystemBuild.map(projectSystemDesignOrExistingPlanStep)}};
    const preSystemDesign = preSystemBuild.filter((request): request is PreSystemDesignBuildPlanRequest => request.operation !== "systems.apply-edits");
    if (hasAssetDraftTransition) return {ok: true, scope, requests: preSystemDesign,
      preview: {version: ASSET_DRAFT_TRANSITION_PREVIEW_VERSION, ...previewScope, steps: preSystemDesign.map(projectTransitionOrExistingPlanStep)}};
    const preTransition = preSystemDesign.filter((request): request is PreTransitionBuildPlanRequest => request.operation !== "assets.transition-draft");
    if (changedAssetDrafts.size) return {ok: true, scope, requests: proposed,
      preview: {version: ASSET_DRAFT_PREVIEW_VERSION, ...previewScope, steps: preTransition.map(projectDraftOrExistingPlanStep)}};
    const preDraft = preTransition.filter((request): request is PreDraftBuildPlanRequest => request.operation !== "assets.change-draft");
    if (changedAssetPlans.size) return {ok: true, scope, requests: preDraft,
      preview: {version: ASSET_PLAN_PREVIEW_VERSION, ...previewScope, steps: preDraft.map(projectAssetOrExistingPlanStep)}};
    const legacyProposed = preDraft.filter((request): request is PreAssetBuildPlanRequest => request.operation !== "assets.change-plan");
    if (legacyProposed.some(request => request.operation === "models.train" && request.input.resourcePolicy)) return {ok: true, scope, requests: legacyProposed,
      preview: {version: MODEL_TRAINING_RESOURCE_PLAN_PREVIEW_VERSION, ...previewScope, steps: legacyProposed.map(projectTrainingSaveOrExistingPlanStep)}};
    if (legacyProposed.some(request => request.operation === "models.save-training")) return {ok: true, scope, requests: legacyProposed,
      preview: {version: MODEL_TRAINING_SAVE_PLAN_PREVIEW_VERSION, ...previewScope, steps: legacyProposed.map(projectTrainingSaveOrExistingPlanStep)}};
    const trainingRequests = legacyProposed.filter((request): request is PreTrainingSaveBuildPlanRequest => request.operation !== "models.save-training");
    if (trainingRequests.some(request => request.operation === "models.train")) return {ok: true, scope, requests: trainingRequests,
      preview: {version: MODEL_TRAINING_PLAN_PREVIEW_VERSION, ...previewScope, steps: trainingRequests.map(projectTrainingOrExistingPlanStep)}};
    const existingRequests = trainingRequests.filter((request): request is PreTrainingBuildPlanRequest => request.operation !== "models.train");
    if (savedModels.size) return {ok: true, scope, requests: existingRequests,
      preview: {version: MODEL_REFERENCE_PLAN_PREVIEW_VERSION, ...previewScope, steps: existingRequests.map(projectFullBuildPlanStep)}};
    const preReferenceRequests = existingRequests.filter((request): request is PreReferenceBuildPlanRequest => request.operation !== "models.save-download");
    if (selectedModels.size) return {ok: true, scope, requests: preReferenceRequests,
      preview: {version: MODEL_DOWNLOAD_PLAN_PREVIEW_VERSION, ...previewScope, steps: preReferenceRequests.map(projectAnyBuildPlanStep)}};
    const preModelRequests = preReferenceRequests.filter((request): request is PreModelBuildPlanRequest => request.operation !== "models.download");
    if (preModelRequests.some(request => request.operation === "context.query")) return {ok: true, scope, requests: preModelRequests,
      preview: {version: CONTEXT_QUERY_PLAN_PREVIEW_VERSION, ...previewScope,
        steps: preModelRequests.map(request => request.operation === "context.query" ? projectContextQueryPlanStep(request) : projectBuildPlanStep(request))}};
    const allRequests = preModelRequests.filter((request): request is PreQueryBuildPlanRequest => request.operation !== "context.query");
    if (allRequests.some(request => (request.operation === "context.generate-pack" || request.operation === "context.generate-rag") && request.input.rebuildOf))
      return {ok: true, scope, requests: allRequests, preview: {version: CONTEXT_REBUILD_PLAN_PREVIEW_VERSION,
        ...previewScope, steps: allRequests.map(projectBuildPlanStep)}};
    if (savedContexts.size) return {ok: true, scope, requests: allRequests, preview: {version: CONTEXT_RESULT_PLAN_PREVIEW_VERSION,
      ...previewScope, steps: allRequests.map(projectBuildPlanStep)}};
    const requests = allRequests.filter((request): request is PreContextResultBuildPlanRequest => request.operation !== "context.save-result");
    if (requests.some(request => request.operation === "context.generate-rag")) return {ok: true, scope, requests,
      preview: {version: CONTEXT_RAG_PLAN_PREVIEW_VERSION, ...previewScope,
        steps: requests.map(request => request.operation === "context.generate-rag" ? projectContextRagPlanStep(request)
          : request.operation === "context.generate-pack" ? projectContextPackPlanStep(request)
            : request.operation === "data.save-prepared-dataset" ? projectDatasetResultPlanStep(request)
              : request.operation === "data.prepare-local-dataset" ? projectLocalDatasetPlanStep(request)
                : request.operation === "data.save-provider-source" ? projectProviderFilePlanStep(request)
                  : request.operation === "data.save-local-source" ? projectLocalFilePlanStep(request) : projectSystemPlanStep(request))}};
    const packRequests = requests.filter((request): request is Exclude<PreContextResultBuildPlanRequest, HeadlessContextRagPlanRequest> =>
      request.operation !== "context.generate-rag");
    if (packRequests.some(request => request.operation === "context.generate-pack")) return {ok: true, scope, requests: packRequests,
      preview: {version: CONTEXT_PACK_PLAN_PREVIEW_VERSION, ...previewScope,
        steps: packRequests.map(request => request.operation === "context.generate-pack" ? projectContextPackPlanStep(request)
          : request.operation === "data.save-prepared-dataset" ? projectDatasetResultPlanStep(request)
            : request.operation === "data.prepare-local-dataset" ? projectLocalDatasetPlanStep(request)
              : request.operation === "data.save-provider-source" ? projectProviderFilePlanStep(request)
                : request.operation === "data.save-local-source" ? projectLocalFilePlanStep(request) : projectSystemPlanStep(request))}};
    const legacyRequests = packRequests.filter((request): request is LegacyBuildPlanRequest => request.operation !== "context.generate-pack");
    if (savedDatasets.size) return {ok: true, scope, requests: legacyRequests, preview: {version: DATASET_RESULT_PLAN_PREVIEW_VERSION, ...previewScope,
      steps: legacyRequests.map(request => request.operation === "data.save-prepared-dataset" ? projectDatasetResultPlanStep(request)
        : request.operation === "data.prepare-local-dataset" ? projectLocalDatasetPlanStep(request)
          : request.operation === "data.save-provider-source" ? projectProviderFilePlanStep(request)
            : request.operation === "data.save-local-source" ? projectLocalFilePlanStep(request) : projectSystemPlanStep(request))}};
    const olderRequests = legacyRequests.filter((request): request is Exclude<LegacyBuildPlanRequest, HeadlessDatasetResultSavePlanRequest> =>
      request.operation !== "data.save-prepared-dataset");
    if (olderRequests.some(request => request.operation === "data.prepare-local-dataset")) return {ok: true, scope, requests: olderRequests, preview: {
      version: LOCAL_DATASET_PLAN_PREVIEW_VERSION, ...previewScope,
      steps: olderRequests.map(request => request.operation === "data.prepare-local-dataset" ? projectLocalDatasetPlanStep(request)
        : request.operation === "data.save-provider-source" ? projectProviderFilePlanStep(request)
          : request.operation === "data.save-local-source" ? projectLocalFilePlanStep(request) : projectSystemPlanStep(request)),
    }};
    const priorRequests = olderRequests.filter((request): request is Exclude<LegacyBuildPlanRequest, HeadlessLocalDatasetPlanRequest | HeadlessDatasetResultSavePlanRequest> =>
      request.operation !== "data.prepare-local-dataset");
    if (priorRequests.some(request => request.operation === "data.save-provider-source")) return { ok: true, scope, requests: priorRequests, preview: {
      version: PROVIDER_FILE_PLAN_PREVIEW_VERSION, ...previewScope,
      steps: priorRequests.map(request => request.operation === "data.save-provider-source" ? projectProviderFilePlanStep(request)
        : request.operation === "data.save-local-source" ? projectLocalFilePlanStep(request) : projectSystemPlanStep(request)),
    } };
    const localRequests = priorRequests.filter((request): request is HeadlessSystemManagementRequest | HeadlessLocalFileSavePlanRequest =>
      request.operation !== "data.save-provider-source");
    if (selectedUploads.size) return { ok: true, scope, requests: localRequests, preview: {
      version: LOCAL_FILE_PLAN_PREVIEW_VERSION, ...previewScope,
      steps: localRequests.map(request => request.operation === "data.save-local-source"
        ? projectLocalFilePlanStep(request) : projectSystemPlanStep(request)),
    } };
    const systems = priorRequests.filter((request): request is HeadlessSystemManagementRequest =>
      request.operation !== "data.save-local-source" && request.operation !== "data.save-provider-source");
    return { ok: true, scope, requests: systems, preview: {
      version: PLAN_PREVIEW_VERSION, ...previewScope, steps: systems.map(projectSystemPlanStep),
    } };
  } catch {
    return invalid;
  }
}

/** Preserve the original parser and its cross-step constraints for all existing
 * plans. Exact images use a separate trusted opt-in and preview version. */
export function parseHeadlessBuildPlanProposal(value: unknown, host: HeadlessHostIncarnationId): SystemProposal | PlanFailure;
export function parseHeadlessBuildPlanProposal(value: unknown, host: HeadlessHostIncarnationId,
  options: HeadlessBuildPlanCapabilities): SystemProposal | MixedProposal | ImageProposal | ImageImportProposal | WorkspaceActionProposal | PlanFailure;
export function parseHeadlessBuildPlanProposal(value: unknown, host: HeadlessHostIncarnationId,
  options?: HeadlessBuildPlanCapabilities): SystemProposal | MixedProposal | ImageProposal | ImageImportProposal | WorkspaceActionProposal | PlanFailure {
  try {
    const snapshot = copyBoundedPassiveData(value);
    const outer = readStrictPassiveRecord(snapshot, ["hostIncarnationId", "workspaceId", "steps"]);
    const rawSteps = outer.steps;
    if (Array.isArray(rawSteps) && rawSteps.some(step => step && typeof step === "object" && !Array.isArray(step) &&
        Object.getOwnPropertyDescriptor(step, "operation")?.value === "workspaces.apply-action"))
      return parseWorkspaceActionProposal(outer, rawSteps, host, options);
    const hasImports = Array.isArray(rawSteps) && rawSteps.some(step => step && typeof step === "object" &&
      !Array.isArray(step) && Object.getOwnPropertyDescriptor(step, "operation")?.value === "models.import-images");
    if (hasImports) {
      if (!hasHeadlessImageImportPlanCapability(options) || !isHeadlessHostIncarnationId(host) ||
          !isHeadlessHostIncarnationId(outer.hostIncarnationId) || !isWorkspaceId(outer.workspaceId) ||
          !Array.isArray(rawSteps) || rawSteps.length < 1 || rawSteps.length > HEADLESS_MAX_BUILD_PLAN_STEPS) return invalid;
      if (outer.hostIncarnationId !== host) return {ok: false, code: "headless.host-changed"};
      const scope = {hostIncarnationId: host, workspaceId: outer.workspaceId};
      const rows = rawSteps.map(step => readStrictPassiveRecord(step, [...proposalFields, "reviewDigest", "images"]));
      const keys = new Set<string>(), selectedImages = new Set<string>();
      for (const row of rows) {
        if (!isHeadlessHostIncarnationId(row.idempotencyKey) || keys.has(row.idempotencyKey) ||
            row.operation === "models.generate-image" || row.operation === "systems.approve-release" || row.operation === "systems.invoke-lifecycle") return invalid;
        keys.add(row.idempotencyKey);
      }
      const ordinary = rows.filter(row => row.operation !== "models.import-images");
      const existing = ordinary.length ? parseExistingBuildPlanProposal({...scope, steps: ordinary}, host, options!) : undefined;
      if (existing && !existing.ok) return existing;
      const requests: (ExistingBuildPlanRequest | HeadlessModelImageImportPlanRequest)[] = [], steps: ImageImportPreview["steps"][number][] = [];
      let nextOrdinary = 0;
      for (const row of rows) {
        if (row.operation === "models.import-images") {
          const {operation, ...input} = row;
          const decoded = readHeadlessModelImageImportPlanRequest({version: HEADLESS_CONTRACT_VERSION, operation, input: {...scope, ...input}}, host);
          if (!decoded.ok) return decoded.code === "headless.host-changed" ? decoded : invalid;
          for (const image of decoded.request.input.images) {
            const identity = `${decoded.request.input.taskId}:${image.index}`;
            if (selectedImages.has(identity)) return invalid;
            selectedImages.add(identity);
          }
          requests.push(decoded.request); steps.push(projectHeadlessModelImageImportPlanStep(decoded.request));
        } else {
          if (!existing?.ok) return invalid;
          requests.push(existing.requests[nextOrdinary]); steps.push(existing.preview.steps[nextOrdinary++]);
        }
      }
      return {ok: true, scope, requests, preview: {version: "aisb-build-plan-preview-v25", ...scope, approval: "required", steps}};
    }
    const hasImages = Array.isArray(rawSteps) && rawSteps.some(step => step && typeof step === "object" &&
      !Array.isArray(step) && Object.getOwnPropertyDescriptor(step, "operation")?.value === "models.generate-image");
    if (!hasImages) return options ? parseExistingBuildPlanProposal(snapshot, host, options) : parseExistingBuildPlanProposal(snapshot, host);
    if (!hasHeadlessImagePlanCapability(options) ||
        !isHeadlessHostIncarnationId(host) || !isHeadlessHostIncarnationId(outer.hostIncarnationId) || !isWorkspaceId(outer.workspaceId) ||
        !Array.isArray(rawSteps) || rawSteps.length < 1 || rawSteps.length > HEADLESS_MAX_BUILD_PLAN_STEPS) return invalid;
    if (outer.hostIncarnationId !== host) return {ok: false, code: "headless.host-changed"};
    const scope = {hostIncarnationId: host, workspaceId: outer.workspaceId};
    const rows = rawSteps.map(step => readStrictPassiveRecord(step, [...proposalFields, "checkpointReference", "promptDigest", "negativePromptDigest"]));
    const keys = new Set<string>();
    for (const row of rows) {
      if (!isHeadlessHostIncarnationId(row.idempotencyKey) || keys.has(row.idempotencyKey)) return invalid;
      keys.add(row.idempotencyKey);
      // Existing publication and lifecycle actions keep their separate decision.
      if (row.operation === "systems.approve-release" || row.operation === "systems.invoke-lifecycle") return invalid;
    }
    const ordinary = rows.filter(row => row.operation !== "models.generate-image");
    const existing = ordinary.length ? parseExistingBuildPlanProposal({...scope, steps: ordinary}, host, options!) : undefined;
    if (existing && !existing.ok) return existing;
    const requests: ImageBuildPlanRequest[] = [], steps: ImagePreview["steps"][number][] = [];
    let nextOrdinary = 0;
    for (const row of rows) {
      if (row.operation === "models.generate-image") {
        const {operation, ...fields} = row;
        const decoded = readHeadlessModelImageApprovalRequest({version: HEADLESS_CONTRACT_VERSION, operation, input: {...scope, ...fields}}, host);
        if (!decoded.ok) return decoded.code === "headless.host-changed" ? decoded : invalid;
        requests.push(decoded.request); steps.push(projectHeadlessModelImageBuildPlanStep(decoded.request));
      } else {
        if (!existing?.ok) return invalid;
        requests.push(existing.requests[nextOrdinary]); steps.push(existing.preview.steps[nextOrdinary++]);
      }
    }
    return {ok: true, scope, requests, preview: {version: "aisb-build-plan-preview-v24", ...scope, approval: "required", steps}};
  } catch {return invalid;}
}
