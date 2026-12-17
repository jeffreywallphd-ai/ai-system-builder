import type {HeadlessAssetTrustValue} from "./headless-asset-trust";
import type {HeadlessSettingsReadiness} from "./headless-settings-readiness";
import type {HeadlessSystemLifecycleInputs} from "./headless-system-lifecycle-inputs";
import type {HeadlessPreparedSystemDesignChange} from "./headless-system-design-preparation";
import type {HeadlessPreparedSystemBuild} from "./headless-system-build-preparation";
import type {HeadlessPreparedSystemRelease, HeadlessComparedSystemReleases} from "./headless-system-release-preparation";
import {readHeadlessPublishedSystemLifecycleReply, type HeadlessPublishedSystemLifecycle} from "./headless-published-system-lifecycle";
import {readHeadlessPreparedSystemOperation, type HeadlessPreparedSystemOperation} from "./headless-system-operation";
import type {HeadlessReadRequest, HeadlessSystemOperationReadRequest} from "./headless-read-request";
import {copyBoundedPassiveData, readStrictPassiveRecord} from "../shared";
import type {HeadlessAssetDraftInputs, HeadlessPreparedAssetDraftChange, HeadlessPreparedAssetDraftTransition} from "./headless-asset-draft-inputs";
import type {HeadlessModelTrainingInputsValue} from "./headless-model-training-inputs";
import type { SystemBuilderRecord, SystemBuilderRevisionId, SystemBuilderSystemId, SystemBuilderTemplateId } from "../system-builder";
import type { WorkspaceId } from "../workspace";
import type { ConversationTurnStatus } from "../conversations";
import type { ExecutionRunStatus } from "../execution-runs";
import type { HeadlessSystemManagementRequest } from "./headless-system-management";
import {readHeadlessWorkspaceFoundationReference, type HeadlessWorkspaceFoundationReference} from "./headless-workspace-action";
import type { HeadlessIngestionStatus } from "./headless-data-task-status";
import type { HeadlessDatasetVersionBatch } from "./headless-dataset-metadata";
import type { DatasetVersionComparison } from "../dataset";
import type {HeadlessDatasetPreparationPreview} from "./headless-dataset-preparation";
import type {HeadlessDatasetTaskStatus} from "./headless-dataset-task-status";
import type {HeadlessDatasetTaskReview} from "./headless-dataset-task-review";
import {
  HEADLESS_CONTRACT_VERSION,
  type HeadlessChangeCursor,
  type HeadlessHostIncarnationId,
  type HeadlessReadOperation,
  type HeadlessReadRequestParseResult,
} from "./headless-read-request";

export type HeadlessSystemSummary = Pick<
  SystemBuilderRecord, "systemId" | "name" | "status" | "revision" | "currentRevisionId"
>;

type HeadlessSavedReference = {
  readonly systemId: SystemBuilderSystemId;
  readonly recordRevision: number;
  readonly revisionId: SystemBuilderRevisionId | null;
};
export type HeadlessSavedSnapshot = {
  readonly systems: readonly (HeadlessSavedReference & { readonly status: SystemBuilderRecord["status"] })[];
  readonly cursor: HeadlessChangeCursor;
};
export type HeadlessSavedChanges = { readonly kind: "resync" } | {
  readonly kind: "changes";
  readonly events: readonly (HeadlessSavedReference & { readonly sequence: number })[];
  readonly cursor: HeadlessChangeCursor;
  readonly more: boolean;
};

type WorkflowProfile = {
  readonly profileId: string;
  readonly source: Omit<import("../system-run-workflow").SystemRunWorkflowSource, "label">;
  readonly title: string;
  readonly availability: "available" | "blocked";
  readonly blockers: readonly { readonly code: string }[];
};
type WorkflowField = {
  readonly fieldId: string;
  readonly kind: Exclude<import("../system-run-workflow").SystemRunWorkflowFieldKind, "secret-reference">;
  readonly required: boolean;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly maximumLength?: number;
  readonly options?: readonly string[];
};

import type {HeadlessContextModels, HeadlessContextPreview} from "./headless-context-preview";
import type {HeadlessContextTaskValue} from "./headless-context-task";
import type {HeadlessContextSavedValue} from "./headless-context-result-plan";
import type {HeadlessContextRebuildValue} from "./headless-context-rebuild";
import type {HeadlessContextQueryPreviewValue} from "./headless-context-query-preview";
import type {HeadlessModelInventory, HeadlessModelRecord} from "./headless-model-metadata";
import type {HeadlessAssetInventory, HeadlessAssetRecord} from "./headless-asset-metadata";
import type {HeadlessAssetCompositionPreview} from "./headless-asset-composition-preview";
import type {HeadlessAssetPlanInputs, HeadlessPreparedAssetPlanChange} from "./headless-asset-plan-inputs";
import type {HeadlessModelSourcePreview} from "./headless-model-source-preview";
import type {HeadlessModelTaskValue, HeadlessModelDownloadReviewValue} from "./headless-model-task";
import type {HeadlessTrainingTaskValue, HeadlessTrainingCompletionValue} from "./headless-model-training-task";

export type HeadlessReadResult =
  | {readonly ok: true; readonly operation: "systems.read-lifecycle"; readonly value: HeadlessPublishedSystemLifecycle}
  | {readonly ok: true; readonly operation: "systems.prepare-operation"; readonly value: HeadlessPreparedSystemOperation}
  | {readonly ok: true; readonly operation: "systems.prepare-release"; readonly value: HeadlessPreparedSystemRelease}
  | {readonly ok: true; readonly operation: "systems.compare-releases"; readonly value: HeadlessComparedSystemReleases}
  | {readonly ok: true; readonly operation: "systems.prepare-build"; readonly value: HeadlessPreparedSystemBuild}
  | {readonly ok: true; readonly operation: "systems.prepare-design-change"; readonly value: HeadlessPreparedSystemDesignChange}
  | {readonly ok: true; readonly operation: "systems.lifecycle-inputs"; readonly value: HeadlessSystemLifecycleInputs}
  | {readonly ok: true; readonly operation: "assets.inspect-trust"; readonly value: HeadlessAssetTrustValue}
  | {readonly ok: true; readonly operation: "assets.prepare-draft-transition"; readonly value: HeadlessPreparedAssetDraftTransition}
  | {readonly ok: true; readonly operation: "assets.draft-inputs"; readonly value: HeadlessAssetDraftInputs}
  | {readonly ok: true; readonly operation: "assets.prepare-draft-change"; readonly value: HeadlessPreparedAssetDraftChange}
  | {readonly ok: true; readonly operation: "assets.plan-inputs"; readonly value: HeadlessAssetPlanInputs}
  | {readonly ok: true; readonly operation: "assets.prepare-plan-change"; readonly value: HeadlessPreparedAssetPlanChange}
  | {readonly ok: true; readonly operation: "assets.list"; readonly value: HeadlessAssetInventory}
  | {readonly ok: true; readonly operation: "assets.read"; readonly value: HeadlessAssetRecord}
  | {readonly ok: true; readonly operation: "assets.preview-composition"; readonly value: HeadlessAssetCompositionPreview}
  | {readonly ok: true; readonly operation: "models.preview-training-inputs"; readonly value: HeadlessModelTrainingInputsValue}
  | {readonly ok: true; readonly operation: "models.review-training"; readonly value: HeadlessTrainingCompletionValue}
  | {readonly ok: true; readonly operation: "models.training-task"; readonly value: HeadlessTrainingTaskValue}
  | {readonly ok: true; readonly operation: "models.review-download"; readonly value: HeadlessModelDownloadReviewValue}
  | {readonly ok: true; readonly operation: "models.task"; readonly value: HeadlessModelTaskValue}
  | {readonly ok: true; readonly operation: "models.preview-source"; readonly value: HeadlessModelSourcePreview}
  | {readonly ok: true; readonly operation: "models.inventory"; readonly value: HeadlessModelInventory}
  | {readonly ok: true; readonly operation: "models.record"; readonly value: HeadlessModelRecord}
  | {readonly ok: true; readonly operation: "context.preview-query"; readonly value: HeadlessContextQueryPreviewValue}
  | {readonly ok: true; readonly operation: "context.preview-rebuild"; readonly value: HeadlessContextRebuildValue}
  | {readonly ok: true; readonly operation: "context.saved"; readonly value: HeadlessContextSavedValue}
  | {readonly ok: true; readonly operation: "context.task"; readonly value: HeadlessContextTaskValue}
  | {readonly ok: true; readonly operation: "context.models"; readonly value: HeadlessContextModels}
  | {readonly ok: true; readonly operation: "context.preview-generation"; readonly value: HeadlessContextPreview}
  | { readonly ok: true; readonly operation: "data.ingestion-status"; readonly value: HeadlessIngestionStatus }
  | { readonly ok: true; readonly operation: "data.dataset-versions"; readonly value: HeadlessDatasetVersionBatch }
  | { readonly ok: true; readonly operation: "data.compare-dataset-versions"; readonly value: DatasetVersionComparison }
  | { readonly ok: true; readonly operation: "data.preview-dataset-preparation"; readonly value: HeadlessDatasetPreparationPreview }
  | { readonly ok: true; readonly operation: "data.dataset-task-status"; readonly value: HeadlessDatasetTaskStatus }
  | { readonly ok: true; readonly operation: "data.dataset-task-review"; readonly value: HeadlessDatasetTaskReview }
  | {
      readonly ok: true;
      readonly operation: "host.describe";
      readonly value: {
        readonly version: typeof HEADLESS_CONTRACT_VERSION;
        readonly hostIncarnationId: HeadlessHostIncarnationId;
        readonly workspaces: readonly WorkspaceId[];
        readonly operations: readonly HeadlessReadOperation[];
        /** Configured image routes only; not model readiness or permission. */
        readonly imageOperations?:readonly import("./headless-image-actions").HeadlessImageOperation[];
      };
    }
  | { readonly ok: true; readonly operation: "workspaces.list"; readonly value: readonly {
      readonly workspaceId: WorkspaceId; readonly displayName: string;
    }[] }
  | { readonly ok: true; readonly operation: "workspaces.status"; readonly value: HeadlessWorkspaceStatus }
  | { readonly ok: true; readonly operation: "settings.readiness"; readonly value: HeadlessSettingsReadiness }
  | { readonly ok: true; readonly operation: "systems.list"; readonly value: readonly HeadlessSystemSummary[] }
  | { readonly ok: true; readonly operation: "systems.read"; readonly value: HeadlessSystemSummary }
  | { readonly ok: true; readonly operation: "systems.snapshot"; readonly value: HeadlessSavedSnapshot }
  | { readonly ok: true; readonly operation: "systems.changes"; readonly value: HeadlessSavedChanges }
  | { readonly ok: true; readonly operation: "workflows.list"; readonly value: readonly WorkflowProfile[] }
  | { readonly ok: true; readonly operation: "workflows.prepare"; readonly value: {
    readonly profile: WorkflowProfile; readonly snapshotRevision: string;
    /** Only a current conversation grant may receive these saved handles. */
    readonly approvedSessionIds?: readonly string[];
    readonly actions: readonly {
      readonly actionId: string; readonly intent: "read"; readonly enabled: boolean; readonly requiresConfirmation: false;
      readonly fields: readonly WorkflowField[];
    }[];
  } }
  | { readonly ok: true; readonly operation: "conversation-tasks.read"; readonly value: {
    readonly sessionId: string; readonly turnId: string; readonly turnStatus: ConversationTurnStatus;
    readonly run: { readonly runId: string; readonly status: ExecutionRunStatus } | null;
  } }
  | { readonly ok: true; readonly operation: "templates.list"; readonly value: readonly {
      readonly templateId: SystemBuilderTemplateId; readonly displayName: string;
    }[] }
  | { readonly ok: true; readonly operation: "plan.capabilities"; readonly value: {
    readonly workspaceId: WorkspaceId;
    readonly actions: readonly HeadlessSystemManagementRequest["operation"][];
    readonly approval: "required";
    readonly workspaceActions?: {readonly foundation: HeadlessWorkspaceFoundationReference};
  } }
  | {
      readonly ok: false;
      readonly code: Extract<HeadlessReadRequestParseResult, { ok: false }>["code"] |
        "headless.forbidden" | "headless.unavailable" | "headless.not-found" | "headless.result-too-large" | "headless.stale" | "headless.source-not-ready";
    };

export function readHeadlessWorkspacePlanCapability(raw: unknown, workspaceId: WorkspaceId): HeadlessWorkspaceFoundationReference | undefined {
  try {
    const outer = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["ok", "operation", "value"]);
    if (outer.ok !== true || outer.operation !== "plan.capabilities") return;
    const value = readStrictPassiveRecord(outer.value, ["workspaceId", "actions", "approval", "workspaceActions"]);
    if (value.workspaceId !== workspaceId || value.approval !== "required" || !Array.isArray(value.actions) ||
        value.actions.length > 3 || new Set(value.actions).size !== value.actions.length ||
        value.actions.some(action => action !== "systems.create" && action !== "systems.rename" && action !== "systems.clone")) return;
    const actions = readStrictPassiveRecord(value.workspaceActions, ["foundation"]);
    return readHeadlessWorkspaceFoundationReference(actions.foundation);
  } catch {return undefined;}
}

/** Exact safe original lifecycle/proposal projection. No command, physical
 * readiness or window capability can be conveyed by a read response. */
export function readHeadlessSystemOperationReadReply(raw: unknown, request: HeadlessSystemOperationReadRequest): HeadlessReadResult {
  const unavailable = {ok: false, code: "headless.unavailable"} as const;
  try {
    const value = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["ok", "operation", "value", "code"]);
    if (value.ok === false) {
      readStrictPassiveRecord(value, ["ok", "code"]);
      const codes = ["headless.unsupported-version", "headless.unsupported-operation", "headless.invalid-request", "headless.host-changed", "headless.forbidden",
        "headless.unavailable", "headless.not-found", "headless.result-too-large", "headless.stale", "headless.source-not-ready"] as const,
        code = codes.find(code => code === value.code);
      return code ? {ok: false, code} : unavailable;
    }
    readStrictPassiveRecord(value, ["ok", "operation", "value"]);
    if (value.ok !== true || value.operation !== request.operation) return unavailable;
    if (request.operation === "systems.read-lifecycle") return readHeadlessPublishedSystemLifecycleReply(value, request);
    return {ok: true, operation: request.operation, value: readHeadlessPreparedSystemOperation(value.value, request)};
  } catch {return unavailable;}
}

type WorkspaceTarget = Extract<HeadlessReadRequest, {operation: "workspaces.status"}>["input"];
type HeadlessWorkspaceStatus = WorkspaceTarget & {readonly status: "active"};

export function readHeadlessWorkspaceStatusValue(raw: unknown, target: WorkspaceTarget): HeadlessWorkspaceStatus | undefined {
  try {
    const {hostIncarnationId, workspaceId, status} = readStrictPassiveRecord(raw, ["hostIncarnationId", "workspaceId", "status"]);
    if (hostIncarnationId !== target.hostIncarnationId || workspaceId !== target.workspaceId || status !== "active") return undefined;
    return {hostIncarnationId: target.hostIncarnationId, workspaceId: target.workspaceId, status};
  } catch {
    return undefined;
  }
}
