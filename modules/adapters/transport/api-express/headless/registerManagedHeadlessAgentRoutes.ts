import {isHeadlessSystemOperationReadOperation, readHeadlessSystemOperationReadRequest, readHeadlessSystemOperationReadReply} from "../../../../contracts/headless";
import {isHeadlessSystemReleaseReadOperation, readHeadlessSystemReleaseReadRequest, readHeadlessSystemReleaseReadReply} from "../../../../contracts/headless";
import {readHeadlessSystemBuildCancellationRequest, readHeadlessSystemBuildCancellationResult, type HeadlessSystemBuildCancellationRequest, type HeadlessSystemBuildCancellationResult} from "../../../../contracts/headless";
import {readHeadlessSystemTestTaskRequest, readHeadlessSystemTestCancellationRequest, readHeadlessSystemTestTaskResult,
  type HeadlessSystemTestTaskRequest, type HeadlessSystemTestCancellationRequest, type HeadlessSystemTestTaskResult} from "../../../../contracts/headless";
import {HEADLESS_ASSET_TRUST_OPERATION, readHeadlessAssetTrustValue} from "../../../../contracts/headless";
import {readHeadlessSystemBuildPreparationRequest, readHeadlessSystemBuildPreparationReply, readHeadlessSystemDesignPreparationRequest, readHeadlessSystemDesignPreparationReply, readHeadlessSystemLifecycleInputsRequest, readHeadlessSystemLifecycleInputsReply} from "../../../../contracts/headless";
import {isHeadlessAssetDraftInputOperation, readHeadlessAssetDraftInputs, readHeadlessPreparedAssetDraftChange, readHeadlessPreparedAssetDraftTransition} from "../../../../contracts/headless";
import {readHeadlessTrainingCancellationRequest, readHeadlessTrainingCancellationResult,
  type HeadlessTrainingCancellationRequest, type HeadlessTrainingCancellationResult,
  readHeadlessModelTrainingInputsRequest, readHeadlessModelTrainingInputsResult} from "../../../../contracts/headless";
import { raw, type Application, type Request, type Response } from "express";
import {HEADLESS_PLAN_STEP_RESPONSE_TIMEOUT_MS} from "../../../../contracts/headless";
import {createHash} from "node:crypto";
import {types} from "node:util";
import {readHeadlessExternalUserInputRequest, readHeadlessExternalUserInputResult,
  type HeadlessExternalUserInputRequest, type HeadlessExternalUserInputResult} from "../../../../contracts/headless";
import type {HeadlessQuestionPublication} from "../../../../application/ports/headless-user-input";
import {readHeadlessWorkspacePlanCapability} from "../../../../contracts/headless/headless-read-result";
import {captureExternalQuestionPublication} from "../../../../application/services/headless-user-input/headless-external-question-channel";
import {readHeadlessTrainingTaskReadRequest, readHeadlessTrainingTaskReadResult, readHeadlessTrainingCompletionRequest, readHeadlessTrainingCompletionResult} from "../../../../contracts/headless";
import {readHeadlessModelTaskRequest, readHeadlessModelTaskValue, readHeadlessModelTaskCancellationRequest,
  isHeadlessModelTaskReadOperation, readHeadlessModelDownloadReviewRequest, readHeadlessModelDownloadReviewResult,
  readHeadlessModelTaskCancellationResult, type HeadlessModelTaskCancellationRequest,
  type HeadlessModelTaskCancellationResult} from "../../../../contracts/headless";

import {readHeadlessContextQueryPreviewValue, readHeadlessContextRebuildValue} from "../../../../contracts/headless";
import {
  HEADLESS_CONTRACT_VERSION, parseHeadlessReadRequest, parseHeadlessSemanticBatchRequest, parseHeadlessSystemManagementRequest,
  readHeadlessIngestionStatusValue, readHeadlessWorkspaceStatusValue,
  isHeadlessDataReadOperation, isHeadlessContextReadOperation, readHeadlessContextModels, readHeadlessContextPreview, readHeadlessDatasetVersionBatch, readHeadlessDatasetComparison,
  readHeadlessDatasetPreparationPreview,
  readHeadlessDatasetTaskStatusValue,
  readHeadlessDatasetTaskReviewValue,
  readHeadlessContextTaskValue,
  readHeadlessContextSavedValue,
  isHeadlessModelReadOperation, readHeadlessModelMetadataRequest, readHeadlessModelInventory, readHeadlessModelRecord,
  readHeadlessModelSourcePreviewRequest, readHeadlessModelSourcePreviewValue,
  readHeadlessAuthoringWireResult, type HeadlessHostIncarnationId, type HeadlessReadOperation,
  isUiControlId, readHeadlessWindowRequest, type HeadlessWindowRequest, type HeadlessWindowResult,
  type HeadlessReadRequest, type HeadlessReadResult, type HeadlessSemanticBatchRequest, type HeadlessSystemManagementRequest,
  HEADLESS_PLAN_REVIEW_MAX_REQUEST_BYTES, readHeadlessPlanReviewAgentRequest, readHeadlessPlanReviewAgentResult,
  type HeadlessPlanReviewAgentRequest, type HeadlessPlanReviewAgentResult,
  readHeadlessPlanStepRequest, readHeadlessPlanStepResult, type HeadlessPlanStepRequest, type HeadlessPlanStepResult,
  readHeadlessLocalFileImportRequest, readHeadlessLocalFileImportResult,
  type HeadlessLocalFileImportRequest, type HeadlessLocalFileImportResult,
  readHeadlessProviderFileImportRequest, readHeadlessProviderFileImportResult,
  type HeadlessProviderFileImportRequest, type HeadlessProviderFileImportResult,
} from "../../../../contracts/headless";
import { isManagedWindowOperation, MANAGED_HEADLESS_AGENT_SESSION_HEADER,
  readManagedWindowResult } from "../../../../contracts/headless";
import { copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord } from "../../../../contracts/shared";
import {isHeadlessAssetReadOperation, isHeadlessAssetPlanInputOperation, HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION,
  readHeadlessAssetInventory, readHeadlessAssetRecord, readHeadlessAssetCompositionPreview,
  readHeadlessAssetPlanInputs, readHeadlessPreparedAssetPlanChange} from "../../../../contracts/headless";
import {copyHeadlessAssetPlanningData, freezeHeadlessAssetPlanningData, captureHeadlessAssetPlanningMethod} from "../../../../application/use-cases/asset/headless-asset-planning-data";
import {originalModelMethod} from "../../../../application/use-cases/model/original-model-task-support";
import {isHeadlessWorkflowReadOperation, readHeadlessWorkflowReadResult} from "../../../../contracts/headless";
import {HEADLESS_IMAGE_OPERATIONS,isHeadlessImageReadOperation,readHeadlessImageReadRequest,readHeadlessImageActionRequest,readHeadlessImageActionResult,
  type HeadlessImageReadRequest,type HeadlessImageCancellationRequest,type HeadlessImageActionResult} from "../../../../contracts/headless";
import {parseHeadlessApprovedTurnRequest, readHeadlessApprovedTurnResult,
  type HeadlessApprovedTurnInput, type HeadlessApprovedTurnResult} from "../../../../contracts/headless";
import { SYSTEM_BUILDER_TEMPLATE_IDS, isSystemBuilderStatus, isSystemBuilderSystemId, normalizeSystemBuilderRevisionId } from "../../../../contracts/system-builder";
import { isWorkspaceId } from "../../../../contracts/workspace";
import { MANAGED_HEADLESS_AGENT_PATHS } from "../security/apiRouteSecurityPolicy";
import { getExpressAuthContext } from "../security/expressAuthContext";
import { getExpressOrganizationContext } from "../security/expressOrganizationContext";

const MAX_REQUEST_BYTES = 8 * 1_024;
const MAX_RESPONSE_BYTES = 128 * 1_024;
const MAX_ACTIVE_REQUESTS = 8;
const DEADLINE_MS = 12_000;
const availableReads: readonly HeadlessReadOperation[] = ["host.describe", "templates.list", "systems.read"];
const readFailures: ReadonlySet<string> = new Set([
  "headless.invalid-request", "headless.unsupported-version", "headless.unsupported-operation", "headless.host-changed",
  "headless.forbidden", "headless.unavailable", "headless.not-found", "headless.result-too-large", "headless.stale",
  "headless.source-not-ready",
]);
type AssetReadRequest = Extract<HeadlessReadRequest, {operation: "assets.inspect-trust" | "assets.list" | "assets.read" | "assets.preview-composition" | "assets.plan-inputs" | "assets.prepare-plan-change" | "assets.draft-inputs" | "assets.prepare-draft-change" | "assets.prepare-draft-transition"}>;
function isAssetReadRequest(request: HeadlessReadRequest): request is AssetReadRequest {
  return request.operation === HEADLESS_ASSET_TRUST_OPERATION || isHeadlessAssetReadOperation(request.operation) || isHeadlessAssetDraftInputOperation(request.operation) || isHeadlessAssetPlanInputOperation(request.operation) ||
    request.operation === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION;
}
/** Detach and correlate before a later authority callback can mutate a reply.
 * The handler remains the original policy/metadata owner, never the transport. */
function readAssetResult(raw: unknown, request: AssetReadRequest): HeadlessReadResult {
  const unavailable = {ok: false, code: "headless.unavailable"} as const;
  try {
    const row = readStrictPassiveRecord(copyHeadlessAssetPlanningData(raw), ["ok", "code", "operation", "value"]);
    if (row.ok === false) {
      if (Object.keys(row).length !== 2) return unavailable;
      if (row.code === "headless.forbidden" || row.code === "headless.not-found" || row.code === "headless.stale" || row.code === "headless.result-too-large")
        return {ok: false, code: row.code};
      return unavailable;
    }
    if (row.ok !== true || Object.keys(row).length !== 3 || row.operation !== request.operation) return unavailable;
    if (request.operation === HEADLESS_ASSET_TRUST_OPERATION) return {ok: true, operation: request.operation, value: readHeadlessAssetTrustValue(row.value, request)};
    if (request.operation === "assets.list") {
      const value = readHeadlessAssetInventory(row.value, request.input);
      return value ? {ok: true, operation: request.operation, value} : unavailable;
    }
    if (request.operation === "assets.read") {
      const value = readHeadlessAssetRecord(row.value, request.input);
      return value ? {ok: true, operation: request.operation, value} : unavailable;
    }
    if (request.operation === "assets.preview-composition") {
      const value = readHeadlessAssetCompositionPreview(row.value, request);
      return value ? {ok: true, operation: request.operation, value} : unavailable;
    }
    if (request.operation === "assets.draft-inputs") return {ok: true, operation: request.operation, value: readHeadlessAssetDraftInputs(row.value, request)};
    if (request.operation === "assets.prepare-draft-transition") return {ok: true, operation: request.operation, value: readHeadlessPreparedAssetDraftTransition(row.value, request)};
    if (request.operation === "assets.prepare-draft-change") return {ok: true, operation: request.operation, value: readHeadlessPreparedAssetDraftChange(row.value, request)};
    if (request.operation === "assets.plan-inputs") return {ok: true, operation: request.operation,
      value: readHeadlessAssetPlanInputs(row.value, request)};
    return {ok: true, operation: request.operation, value: readHeadlessPreparedAssetPlanChange(row.value, request)};
  } catch {return unavailable;}
}

function readSystemLifecycleResult(raw: unknown, request: Extract<HeadlessReadRequest, {operation: "systems.lifecycle-inputs"}>): HeadlessReadResult {
  try {return readHeadlessSystemLifecycleInputsReply(copyHeadlessAssetPlanningData(raw), request);}
  catch {return {ok: false, code: "headless.unavailable"};}
}
function readSystemBuildResult(raw: unknown, request: Extract<HeadlessReadRequest, {operation: "systems.prepare-build"}>): HeadlessReadResult {
  try {return readHeadlessSystemBuildPreparationReply(copyHeadlessAssetPlanningData(raw), request);}
  catch {return {ok: false, code: "headless.unavailable"};}
}
function readSystemDesignResult(raw: unknown, request: Extract<HeadlessReadRequest, {operation: "systems.prepare-design-change"}>): HeadlessReadResult {
  try {return readHeadlessSystemDesignPreparationReply(copyHeadlessAssetPlanningData(raw), request);}
  catch {return {ok: false, code: "headless.unavailable"};}
}

type Authoring = HeadlessSemanticBatchRequest | HeadlessSystemManagementRequest;
type AuthAdmission = {
  readonly auth: ReturnType<typeof getExpressAuthContext>;
  readonly organization: ReturnType<typeof getExpressOrganizationContext>;
  readonly organizationHeader: Request["headers"]["x-organization-id"];
};

/** Compose only after TLS, bearer authentication and the central organization policy. */
export type ManagedAgentRouteHandlers<Agent> = {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly identify: (request: AuthAdmission, kind: keyof typeof MANAGED_HEADLESS_AGENT_PATHS) => Agent | undefined;
  readonly isCurrent: (agent: Agent) => boolean;
  readonly read: (input: HeadlessReadRequest, agent: Agent, current: () => boolean) => Promise<HeadlessReadResult>;
  readonly userInput?: (input: HeadlessExternalUserInputRequest, agent: Agent, current: () => boolean) =>
    Promise<HeadlessQuestionPublication<HeadlessExternalUserInputResult>>;
  readonly allowWorkflowReads?: boolean;
  readonly author: (input: Authoring, agent: Agent, current: () => boolean) => Promise<unknown>;
  readonly conversation?: (input: HeadlessApprovedTurnInput, agent: Agent, current: () => boolean) => Promise<HeadlessApprovedTurnResult>;
  readonly canConverse?: (agent: Agent) => boolean;
  readonly planReview?: (input: HeadlessPlanReviewAgentRequest, agent: Agent, current: () => boolean) => Promise<HeadlessPlanReviewAgentResult>;
  readonly allowLocalFileSave?: boolean;
  readonly allowProviderFileSave?: boolean;
  readonly allowLocalDatasetPreparation?: boolean;
  readonly allowDatasetResultSave?: boolean;
  readonly allowContextPackGeneration?: boolean;
  readonly allowContextRagGeneration?: boolean;
  readonly allowContextResultSave?: boolean;
  readonly allowContextQuery?: boolean;
  readonly allowModelSourceRead?: boolean;
  readonly allowModelDownload?: boolean;
  readonly allowModelReferenceSave?: boolean;
  readonly allowAssetPlanChanges?: boolean;
    readonly allowAssetDraftChanges?: boolean;
    readonly allowAssetDraftTransitions?: boolean;
    readonly allowSystemDesignChanges?: boolean;
    readonly allowSystemBuilds?: boolean;
    readonly allowSystemTests?: boolean;
    readonly allowSystemReleases?: boolean; readonly allowSystemOperations?: boolean;
  readonly allowModelTraining?: boolean;
  readonly allowModelTrainingSave?: boolean;
  readonly allowModelImageGeneration?: boolean;
  readonly allowModelImageImport?: boolean;
  readonly allowWorkspaceActions?: boolean;
  readonly imageActions?: {
    readonly execute:(input:HeadlessImageReadRequest|HeadlessImageCancellationRequest,agent:Agent,current:()=>boolean)=>Promise<HeadlessImageActionResult>;
    readonly runStep:(input:HeadlessPlanStepRequest,agent:Agent,current:()=>boolean)=>Promise<{
      readonly result:HeadlessPlanStepResult;readonly publishIfCurrent?:(publish:()=>boolean)=>Promise<boolean>;
    }|undefined>;
  };
  readonly trainingTaskControl?: (input: HeadlessTrainingCancellationRequest, agent: Agent,
    current: () => boolean) => Promise<unknown>;
  readonly modelTaskControl?: (input: HeadlessModelTaskCancellationRequest, agent: Agent,
    current: () => boolean) => Promise<HeadlessModelTaskCancellationResult>;
  readonly cancelSystemBuild?: (input: HeadlessSystemBuildCancellationRequest, agent: Agent, current: () => boolean) => Promise<{
    readonly result: HeadlessSystemBuildCancellationResult;
    readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>;
  }>;
  readonly readSystemTestTask?: (input: HeadlessSystemTestTaskRequest, agent: Agent, current: () => boolean) => Promise<{
    readonly result: HeadlessSystemTestTaskResult; readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>;
    readonly publishCurrentTask?: (publish: (result: HeadlessSystemTestTaskResult) => boolean) => Promise<boolean>;
  }>;
  readonly cancelSystemTest?: (input: HeadlessSystemTestCancellationRequest, agent: Agent, current: () => boolean) => Promise<{
    readonly result: HeadlessSystemTestTaskResult; readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>;
  }>;
  readonly planStep?: (input: HeadlessPlanStepRequest, agent: Agent, current: () => boolean) => Promise<{
    readonly result: HeadlessPlanStepResult;
    readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>;
    readonly workspaceActionMayHaveCommitted?: true;
  }>;
  readonly localFilePreview?: (input: HeadlessLocalFileImportRequest, agent: Agent, current: () => boolean) => Promise<{
    readonly result: HeadlessLocalFileImportResult;
    readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>;
  }>;
  readonly providerFilePreview?: (input: HeadlessProviderFileImportRequest, agent: Agent, current: () => boolean) => Promise<{
    readonly result: HeadlessProviderFileImportResult;
    readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>;
  }>;
  readonly window?: {
    readonly deliveryEnabled?: boolean;
    readonly execute: (input: HeadlessWindowRequest, agent: Agent, session: string, current: () => boolean) => Promise<HeadlessWindowResult>;
    readonly canPublish: (input: HeadlessWindowRequest, result: HeadlessWindowResult, agent: Agent, session: string) => boolean;
  };
};

export function registerManagedHeadlessAgentRoutes<Agent extends object>(
  app: Pick<Application, "post">,
  getHandlers: () => ManagedAgentRouteHandlers<Agent> | undefined,
): () => void {
  let open = true;
  const active = new Set<Response>();
  const parse = raw({ limit: MAX_REQUEST_BYTES, type: () => true, inflate: false });
  for (const kind of Object.keys(MANAGED_HEADLESS_AGENT_PATHS) as Array<keyof typeof MANAGED_HEADLESS_AGENT_PATHS>) {
    const path = MANAGED_HEADLESS_AGENT_PATHS[kind];
    const parseRequest = kind === "plan-review"
      ? raw({ limit: HEADLESS_PLAN_REVIEW_MAX_REQUEST_BYTES, type: () => true, inflate: false })
      : parse;
    app.post(path, (request, response) => {
      response.set({"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"});
      if (request.method !== "POST" || request.originalUrl !== path) return failure(response, 400, "headless.invalid-request");
      const handlers = getHandlers();
      if (!open || !handlers) return failure(response, 404, "headless.unavailable");
      if (kind === "user-input" && !handlers.userInput) return failure(response, 404, "headless.unavailable");
      if (kind === "window" && !handlers.window) return failure(response, 404, "headless.unavailable");
      if (kind === "plan-review" && !handlers.planReview) return failure(response, 404, "headless.unavailable");
      if (kind === "plan-step" && !handlers.planStep && !handlers.imageActions && !handlers.cancelSystemBuild && !handlers.readSystemTestTask && !handlers.cancelSystemTest) return failure(response, 404, "headless.unavailable");
      if (kind === "local-file-preview" && !handlers.localFilePreview) return failure(response, 404, "headless.unavailable");
      if (kind === "provider-file-preview" && !handlers.providerFilePreview) return failure(response, 404, "headless.unavailable");
      if (kind === "model-task-control" && !handlers.modelTaskControl && !handlers.trainingTaskControl) return failure(response, 400, "headless.unsupported-operation");
      if (kind === "image-task-control" && !handlers.imageActions) return failure(response, 400, "headless.unsupported-operation");
      const checkCurrent = handlers.isCurrent;
      const agent = handlers.identify({
        auth: getExpressAuthContext(request), organization: getExpressOrganizationContext(request),
        organizationHeader: request.headers["x-organization-id"],
      }, kind);
      // Retain the original synchronous authority function across body/handler waits.
      const agentIsCurrent = () => {
        try {
          if (typeof checkCurrent !== "function") return false;
          const value: unknown = checkCurrent.call(handlers, agent!);
          if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
          return value === true;
        } catch {return false;}
      };
      if (!agent || !agentIsCurrent()) return failure(response, 403, "headless.forbidden");
      if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers["content-type"] ?? ""))
        return failure(response, 415, "headless.invalid-request");
      if (active.size >= MAX_ACTIVE_REQUESTS) return failure(response, 503, "headless.unavailable");
      active.add(response);
      const started = performance.now();
      let deadlineMs = DEADLINE_MS;
      const current = () => open && !response.destroyed && active.has(response) &&
        performance.now() - started < deadlineMs && agentIsCurrent();
      let timer = setTimeout(() => response.destroy(), deadlineMs);
      const extendApprovedStep = () => {
        if (!current()) return false;
        deadlineMs = HEADLESS_PLAN_STEP_RESPONSE_TIMEOUT_MS;
        clearTimeout(timer);
        timer = setTimeout(() => response.destroy(), Math.max(1, deadlineMs - (performance.now() - started)));
        return current();
      };
      const retireBody = () => { clearTimeout(timer); active.delete(response); };
      response.once("close", retireBody);
      parseRequest(request, response, (error?: { status?: number }) => {
        response.removeListener("close", retireBody);
        const result = error
          ? Promise.resolve(failure(response, error.status === 413 ? 413 : 400, "headless.invalid-request"))
          : respond(kind, request, response, handlers, agent, current, extendApprovedStep);
        void result.catch(() => failure(response, 503, "headless.unavailable")).finally(() => {
          clearTimeout(timer);
          active.delete(response);
        });
      });
    });
  }
  return () => {
    open = false;
    for (const response of active) response.destroy();
  };
}

async function respond<Agent>(
  kind: keyof typeof MANAGED_HEADLESS_AGENT_PATHS, incoming: Request, response: Response, handlers: ManagedAgentRouteHandlers<Agent>, agent: Agent,
  current: () => boolean,
  extendApprovedStep: () => boolean,
) {
  if (!current()) return failure(response, 403, "headless.forbidden");
  const workspaceActions = () => handlers.allowWorkspaceActions === true && !!handlers.planReview && !!handlers.planStep;
  const value = parseBody(incoming.body, kind === "plan-review" ? HEADLESS_PLAN_REVIEW_MAX_REQUEST_BYTES : MAX_REQUEST_BYTES, kind === "plan-step");
  if (!value) return failure(response, 400, "headless.invalid-request");
  if (kind === "user-input") {
    const input = readHeadlessExternalUserInputRequest(value);
    if (!input) return failure(response, 400, "headless.invalid-request");
    const original = handlers.userInput; if (!original) return failure(response, 404, "headless.unavailable");
    const publication = captureExternalQuestionPublication(await original.call(handlers, input, agent, current));
    if (!publication) return failure(response, 503, "headless.unavailable");
    const result = readHeadlessExternalUserInputResult(publication.result, input);
    if (!current() || handlers.userInput !== original || !publication.canPublish()) return failure(response, 403, "headless.forbidden");
    return result ? send(response, result) : failure(response, 503, "headless.unavailable");
  }
  const conversation = handlers.conversation?.bind(handlers);
  const conversationPermission = handlers.canConverse?.bind(handlers);
  const canConverse = () => {
    try {
      const value: unknown = conversationPermission?.(agent);
      if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
      return conversation !== undefined && value === true;
    } catch { return false; }
  };
  const originalConversationCapability = canConverse();
  if (kind === "conversation") {
    const parsed = parseHeadlessApprovedTurnRequest(value, handlers.hostIncarnationId);
    if (!parsed.ok) return failure(response, requestErrorStatus(parsed.code), parsed.code);
    if (!conversation) return failure(response, 404, "headless.unavailable");
    if (!originalConversationCapability || !current()) return failure(response, 403, "headless.forbidden");
    const { hostIncarnationId: _host, ...target } = parsed.request.input;
    const result = readHeadlessApprovedTurnResult(await conversation(Object.freeze(target), agent, current));
    if (!current() || !canConverse()) return failure(response, 403, "headless.forbidden");
    return result.ok ? send(response, result) : failure(response, requestErrorStatus(result.code), result.code);
  }
  if (kind === "plan-review") {
    const parsed = readHeadlessPlanReviewAgentRequest(value, handlers.hostIncarnationId,
      { allowLocalFileSave: handlers.allowLocalFileSave === true, allowProviderFileSave: handlers.allowProviderFileSave === true,
        allowLocalDatasetPreparation: handlers.allowLocalDatasetPreparation === true,
        allowDatasetResultSave: handlers.allowDatasetResultSave === true,
        allowContextPackGeneration: handlers.allowContextPackGeneration === true,
        allowContextRagGeneration: handlers.allowContextRagGeneration === true,
        allowContextResultSave: handlers.allowContextResultSave === true, allowContextQuery: handlers.allowContextQuery === true,
        allowModelDownload: handlers.allowModelDownload === true,
        allowModelImageGeneration: !!handlers.imageActions && handlers.allowModelImageGeneration === true,
        allowModelImageImport: !!handlers.imageActions && handlers.allowModelImageImport === true,
        allowModelReferenceSave: handlers.allowModelReferenceSave === true, allowAssetPlanChanges: handlers.allowAssetPlanChanges === true,
          allowAssetDraftChanges: handlers.allowAssetDraftChanges === true, allowAssetDraftTransitions: handlers.allowAssetDraftTransitions === true, allowSystemDesignChanges: handlers.allowSystemDesignChanges === true, allowSystemBuilds: handlers.allowSystemBuilds === true, allowSystemTests: handlers.allowSystemTests === true, allowSystemReleases: handlers.allowSystemReleases === true, allowSystemOperations: handlers.allowSystemOperations === true,
        allowModelTraining: handlers.allowModelTraining === true, allowModelTrainingSave: handlers.allowModelTrainingSave === true,
        allowWorkspaceActions: workspaceActions() });
    if (!parsed.ok) return failure(response, requestErrorStatus(parsed.code), parsed.code);
    if (!handlers.planReview) return failure(response, 404, "headless.unavailable");
    const input = parsed.request;
    const outcome = await handlers.planReview(input, agent, current);
    if (!current()) return failure(response, 403, "headless.forbidden");
    const result = readHeadlessPlanReviewAgentResult(outcome, input.target.fingerprint,
      input.operation === "plan.submit" ? input.proposal.requests.length : undefined);
    if (!result.ok) return failure(response, requestErrorStatus(result.code), result.code);
    if (result.value.expiresAt <= Date.now()) return failure(response, 410, "headless.plan-expired");
    return send(response, result);
  }
  if(kind==="image-task-control" || kind==="read" && isHeadlessImageReadOperation((value as {operation?:unknown}).operation)){
    const actions=handlers.imageActions,execute=actions&&originalModelMethod(actions,"execute");
    if(!actions||!execute)return failure(response,400,"headless.unsupported-operation");
    const parsed=kind==="image-task-control"?readHeadlessImageActionRequest(value,handlers.hostIncarnationId):readHeadlessImageReadRequest(value,handlers.hostIncarnationId);
    if(!parsed.ok)return failure(response,requestErrorStatus(parsed.code),parsed.code);
    if(kind==="image-task-control"&&parsed.request.operation!=="models.cancel-image")return failure(response,400,"headless.unsupported-operation");
    if(parsed.request.operation==="models.preview-image-inputs"&&handlers.allowModelSourceRead!==true)return failure(response,403,"headless.forbidden");
    const result=readHeadlessImageActionResult(copyHeadlessAssetPlanningData(await Reflect.apply(execute,actions,[parsed.request,agent,current])),parsed.request);
    if(!current()||handlers.imageActions!==actions||originalModelMethod(actions,"execute")!==execute)return failure(response,403,"headless.forbidden");
    return result.ok?send(response,result):failure(response,requestErrorStatus(result.code),result.code);
  }
  if (kind === "model-task-control") {
    const training = (value as {operation?: unknown})?.operation === "models.cancel-training";
    if (training && (handlers.allowModelTraining !== true || !handlers.trainingTaskControl) || !training && !handlers.modelTaskControl)
      return failure(response, 400, "headless.unsupported-operation");
    const parsed = training ? readHeadlessTrainingCancellationRequest(value, handlers.hostIncarnationId)
      : readHeadlessModelTaskCancellationRequest(value, handlers.hostIncarnationId);
    if (!parsed.ok) return failure(response, requestErrorStatus(parsed.code), parsed.code);
    let decoded: HeadlessTrainingCancellationResult | HeadlessModelTaskCancellationResult;
    try {
      // Correlate/copy the original reply before any later currentness check.
      decoded = parsed.request.operation === "models.cancel-training"
        ? readHeadlessTrainingCancellationResult(copyBoundedPassiveData(await handlers.trainingTaskControl!(parsed.request, agent, current)), parsed.request.input)
        : readHeadlessModelTaskCancellationResult(copyBoundedPassiveData(await handlers.modelTaskControl!(parsed.request, agent, current)), parsed.request.input);
    } catch {decoded = {ok: false, code: "headless.operation-unconfirmed"};}
    if (!current()) return failure(response, 403, "headless.forbidden");
    const result = !decoded.ok && ["headless.invalid-request", "headless.unsupported-operation", "headless.host-changed"].includes(decoded.code)
      ? {ok: false, code: "headless.operation-unconfirmed"} as const : decoded;
    return result.ok ? send(response, result) : failure(response, requestErrorStatus(result.code), result.code);
  }

  if (kind === "plan-step" && ((value as {operation?: unknown})?.operation === "systems.test-task" || (value as {operation?: unknown})?.operation === "systems.cancel-test")) {
    const reading = (value as {operation: unknown}).operation === "systems.test-task";
    if (handlers.allowSystemTests !== true || !(reading ? handlers.readSystemTestTask : handlers.cancelSystemTest))
      return failure(response, 400, "headless.unsupported-operation");
    const parsed = reading ? readHeadlessSystemTestTaskRequest(value, handlers.hostIncarnationId) : readHeadlessSystemTestCancellationRequest(value, handlers.hostIncarnationId);
    if (!parsed.ok) return failure(response, requestErrorStatus(parsed.code), parsed.code);
    const outcome = parsed.request.operation === "systems.test-task" ? await handlers.readSystemTestTask!(parsed.request, agent, current) :
      await handlers.cancelSystemTest!(parsed.request, agent, current);
    if (types.isProxy(outcome)) return failure(response, 503, "headless.unavailable");
    const row = readStrictPassiveRecord(outcome, ["result", "publishIfCurrent", "publishCurrentTask"]),
      result = readHeadlessSystemTestTaskResult(row.result, parsed.request),
      publish = captureHeadlessAssetPlanningMethod<(send: () => boolean) => Promise<boolean>>(outcome, "publishIfCurrent"),
      publishTask = captureHeadlessAssetPlanningMethod<(send: (value: unknown) => boolean) => Promise<boolean>>(outcome, "publishCurrentTask");
    if (!current()) return failure(response, 403, "headless.forbidden");
    if (!result.ok) return failure(response, requestErrorStatus(result.code), result.code);
    const sendCurrent = (value: unknown) => {
      try {
        const selected = readHeadlessSystemTestTaskResult(copyHeadlessAssetPlanningData(value), parsed.request);
        if (!selected.ok || !current() || response.headersSent || response.destroyed) return false;
        send(response, selected); return response.statusCode === 200 && response.headersSent;
      } catch {return false;}
    };
    const sent = reading ? await publishTask?.(sendCurrent) : await publish?.(() => {
      if (!current() || response.headersSent || response.destroyed) return false;
      send(response, result); return response.statusCode === 200 && response.headersSent;
    });
    if (!sent) return failure(response, 403, "headless.forbidden");
    return;
  }
  if (kind === "plan-step" && (value as {operation?: unknown})?.operation === "systems.cancel-build") {
    if (handlers.allowSystemBuilds !== true || !handlers.cancelSystemBuild) return failure(response, 400, "headless.unsupported-operation");
    const parsed = readHeadlessSystemBuildCancellationRequest(value, handlers.hostIncarnationId);
    if (!parsed.ok) return failure(response, requestErrorStatus(parsed.code), parsed.code);
    const outcome = await handlers.cancelSystemBuild(parsed.request, agent, current);
    if (!current()) return failure(response, 403, "headless.forbidden");
    const result = readHeadlessSystemBuildCancellationResult(outcome.result, parsed.request.input);
    if (!result.ok) return failure(response, result.code === "headless.forbidden" ? 403 : 503,
      result.code === "headless.forbidden" ? result.code : "headless.operation-unconfirmed");
    const sent = await outcome.publishIfCurrent?.(() => {
      if (!current() || response.headersSent || response.destroyed) return false;
      send(response, result); return response.statusCode === 200 && response.headersSent;
    });
    if (!sent) return failure(response, 403, "headless.forbidden");
    return;
  }
  if (kind === "plan-step") {
    const parsed = readHeadlessPlanStepRequest(value, handlers.hostIncarnationId, {
      allowModelImageGeneration: !!handlers.imageActions && handlers.allowModelImageGeneration === true, allowWorkspaceActions: workspaceActions(),
    });
    if (!parsed.ok) return failure(response, requestErrorStatus(parsed.code), parsed.code);
    if (parsed.request.input.workspaceAction === true)
      return respondWorkspaceStep(parsed.request, response, handlers, agent, () => current() && workspaceActions());
    if (!handlers.planStep&&!handlers.imageActions) return failure(response, 404, "headless.unavailable");
    // Body parsing and the original caller remain inside the short deadline.
    // Only this decoded execution can receive the finite startup response budget.
    if (!extendApprovedStep()) return failure(response, 403, "headless.forbidden");
    const images=handlers.imageActions;
    const imageRun=images&&originalModelMethod(images,"runStep");
    const sameImageSource=()=>handlers.imageActions===images&&(!images||originalModelMethod(images,"runStep")===imageRun);
    if(images&&!imageRun)return failure(response,503,"headless.unavailable");
    const image=images&&await Reflect.apply(imageRun!,images,[parsed.request,agent,current]) as Awaited<ReturnType<NonNullable<typeof images>["runStep"]>>;
    if(!current()||!sameImageSource())return failure(response,403,"headless.forbidden");
    if(image===undefined&&!handlers.planStep)return failure(response,404,"headless.unavailable");
    let outcome:Awaited<ReturnType<NonNullable<typeof handlers.planStep>>>;
    if(image!==undefined){
      if(!image||types.isProxy(image))return failure(response,503,"headless.unavailable");
      const fields=readStrictPassiveRecord(image,["result","publishIfCurrent"]);
      if(!Object.prototype.hasOwnProperty.call(fields,"result"))return failure(response,503,"headless.unavailable");
      const publish=originalModelMethod(image,"publishIfCurrent");
      if(fields.publishIfCurrent!==undefined&&!publish)return failure(response,503,"headless.unavailable");
      outcome={result:copyHeadlessAssetPlanningData(fields.result) as HeadlessPlanStepResult,
        ...(publish?{publishIfCurrent:(send:()=>boolean)=>{
          if(!current()||!sameImageSource()||originalModelMethod(image,"publishIfCurrent")!==publish)return Promise.resolve(false);
          return Reflect.apply(publish,image,[()=>current()&&sameImageSource()&&originalModelMethod(image,"publishIfCurrent")===publish&&send()]) as Promise<boolean>;
        }}:{})};
    }else outcome=await handlers.planStep!(parsed.request,agent,current);
    if (!current()) return failure(response, 403, "headless.forbidden");
    const result = readHeadlessPlanStepResult(outcome.result, parsed.request.input,
      { allowLocalFileSave: handlers.allowLocalFileSave === true, allowProviderFileSave: handlers.allowProviderFileSave === true,
        allowLocalDatasetPreparation: handlers.allowLocalDatasetPreparation === true,
        allowDatasetResultSave: handlers.allowDatasetResultSave === true,
        allowContextPackGeneration: handlers.allowContextPackGeneration === true,
        allowContextRagGeneration: handlers.allowContextRagGeneration === true,
        allowContextResultSave: handlers.allowContextResultSave === true, allowContextQuery: handlers.allowContextQuery === true,
        allowModelDownload: handlers.allowModelDownload === true,
        allowModelImageGeneration: !!images && handlers.allowModelImageGeneration === true,
        allowModelImageImport: !!images && handlers.allowModelImageImport === true,
        allowModelReferenceSave: handlers.allowModelReferenceSave === true, allowAssetPlanChanges: handlers.allowAssetPlanChanges === true,
          allowAssetDraftChanges: handlers.allowAssetDraftChanges === true, allowAssetDraftTransitions: handlers.allowAssetDraftTransitions === true, allowSystemDesignChanges: handlers.allowSystemDesignChanges === true, allowSystemBuilds: handlers.allowSystemBuilds === true, allowSystemTests: handlers.allowSystemTests === true, allowSystemReleases: handlers.allowSystemReleases === true, allowSystemOperations: handlers.allowSystemOperations === true,
        allowModelTraining: handlers.allowModelTraining === true, allowModelTrainingSave: handlers.allowModelTrainingSave === true });
    if (!result.ok) return failure(response, requestErrorStatus(result.code), result.code);
    const sent = await outcome.publishIfCurrent?.(() => {
      if (!current() || response.headersSent || result.value.expiresAt <= Date.now() || !sameImageSource()) return false;
      send(response, result);
      return response.statusCode === 200 && response.headersSent;
    });
    if (!sent) return failure(response, 403, "headless.forbidden");
    return;
  }
  if (kind === "local-file-preview" || kind === "provider-file-preview") {
    const input = kind === "provider-file-preview"
      ? readHeadlessProviderFileImportRequest(value, handlers.hostIncarnationId)
      : readHeadlessLocalFileImportRequest(value, handlers.hostIncarnationId);
    if (!input.ok) return failure(response, requestErrorStatus(input.code), input.code);
    const outcome = input.request.operation === "data.prepare-provider-file"
      ? await handlers.providerFilePreview?.(input.request, agent, current)
      : await handlers.localFilePreview?.(input.request, agent, current);
    if (!outcome) return failure(response, 404, "headless.unavailable");
    if (!current()) return failure(response, 403, "headless.forbidden");
    const result = input.request.operation === "data.prepare-provider-file"
      ? readHeadlessProviderFileImportResult(outcome.result, input.request.input)
      : readHeadlessLocalFileImportResult(outcome.result, input.request.input);
    if (!result.ok && result.code !== "headless.stale" && result.code !== "headless.source-not-ready")
      return failure(response, requestErrorStatus(result.code), result.code);
    const sent = await outcome.publishIfCurrent?.(() => {
      const expiresAt = result.ok
        ? ("selectionExpiresAt" in result.value ? result.value.selectionExpiresAt : result.value.checkpointExpiresAt)
        : undefined;
      if (!current() || response.headersSent || (expiresAt !== undefined && Date.now() >= expiresAt)) return false;
      if (result.ok) send(response, result);
      else failure(response, 409, result.code);
      return response.headersSent;
    });
    if (!sent) return failure(response, 403, "headless.forbidden");
    return;
  }
  if (kind === "window") {
    const session = incoming.headers[MANAGED_HEADLESS_AGENT_SESSION_HEADER];
    const input = readHeadlessWindowRequest(value);
    const window = handlers.window;
    if (!input || !isUiControlId(session) || !isManagedWindowOperation(input.operation, window?.deliveryEnabled === true))
      return failure(response, 400, "headless.invalid-request");
    if (!window) return failure(response, 404, "headless.unavailable");
    const raw = await window.execute(input, agent, session, current);
    if (!current() || !window.canPublish(input, raw, agent, session)) return failure(response, 403, "headless.forbidden");
    const result = readManagedWindowResult(raw, input);
    if (!result.ok) return failure(response, requestErrorStatus(result.code), result.code);
    return send(response, result);
  }
  if (kind === "read") {
    const parsed = parseHeadlessReadRequest(value, handlers.hostIncarnationId);
    if (!parsed.ok) return failure(response, requestErrorStatus(parsed.code), parsed.code);
    const assetRead = isAssetReadRequest(parsed.request);
    const operationProof = isHeadlessSystemOperationReadOperation(parsed.request.operation)
      ? readHeadlessSystemOperationReadRequest(copyHeadlessAssetPlanningData(parsed.request), handlers.hostIncarnationId) : undefined;
    if (operationProof && !operationProof.ok) return failure(response, 400, "headless.invalid-request");
    if (operationProof?.ok) freezeHeadlessAssetPlanningData(operationProof.request);
    const releaseProof = isHeadlessSystemReleaseReadOperation(parsed.request.operation)
      ? readHeadlessSystemReleaseReadRequest(copyHeadlessAssetPlanningData(parsed.request), handlers.hostIncarnationId) : undefined;
    if (releaseProof && !releaseProof.ok) return failure(response, 400, "headless.invalid-request");
    if (releaseProof?.ok) freezeHeadlessAssetPlanningData(releaseProof.request);
    const buildProof = parsed.request.operation === "systems.prepare-build"
      ? readHeadlessSystemBuildPreparationRequest(copyHeadlessAssetPlanningData(parsed.request), handlers.hostIncarnationId) : undefined;
    if (buildProof && !buildProof.ok) return failure(response, 400, "headless.invalid-request");
    if (buildProof?.ok) freezeHeadlessAssetPlanningData(buildProof.request);
    const designProof = parsed.request.operation === "systems.prepare-design-change"
      ? readHeadlessSystemDesignPreparationRequest(copyHeadlessAssetPlanningData(parsed.request), handlers.hostIncarnationId) : undefined;
    if (designProof && !designProof.ok) return failure(response, 400, "headless.invalid-request");
    if (designProof?.ok) freezeHeadlessAssetPlanningData(designProof.request);
    const lifecycleProof = parsed.request.operation === "systems.lifecycle-inputs"
      ? readHeadlessSystemLifecycleInputsRequest(copyHeadlessAssetPlanningData(parsed.request), handlers.hostIncarnationId) : undefined;
    if (lifecycleProof && !lifecycleProof.ok) return failure(response, 400, "headless.invalid-request");
    if (lifecycleProof?.ok) {
      Object.freeze(lifecycleProof.request.input.selection); Object.freeze(lifecycleProof.request.input); Object.freeze(lifecycleProof.request);
    }
    const assetCopy = assetRead ? parseHeadlessReadRequest(copyHeadlessAssetPlanningData(parsed.request), handlers.hostIncarnationId) : undefined;
    if (assetCopy && (!assetCopy.ok || !isAssetReadRequest(assetCopy.request))) return failure(response, 400, "headless.invalid-request");
    const assetProof = assetCopy?.ok && isAssetReadRequest(assetCopy.request) ? assetCopy.request : undefined;
    const dataRead = (operationProof?.ok || releaseProof?.ok || buildProof?.ok || designProof?.ok || lifecycleProof?.ok || assetRead || (parsed.request.operation === "models.preview-training-inputs" && handlers.allowModelTraining === true) || isHeadlessModelTaskReadOperation(parsed.request.operation) || (parsed.request.operation === "models.preview-source" && handlers.allowModelSourceRead === true) || isHeadlessModelReadOperation(parsed.request.operation) || isHeadlessDataReadOperation(parsed.request.operation) || isHeadlessContextReadOperation(parsed.request.operation) ||
      parsed.request.operation === "context.task" || parsed.request.operation === "context.saved" || parsed.request.operation === "context.preview-query" || parsed.request.operation === "context.preview-rebuild") && Boolean(handlers.planReview);
    const workflowRead = handlers.allowWorkflowReads === true && isHeadlessWorkflowReadOperation(parsed.request.operation);
    const workspaceStatusTarget = parsed.request.operation === "workspaces.status" ? {...parsed.request.input} : undefined;
    if (!dataRead && !workflowRead && !workspaceStatusTarget && parsed.request.operation !== "plan.capabilities" && !availableReads.includes(parsed.request.operation))
      return failure(response, 400, "headless.unsupported-operation");
    const workflowProof = workflowRead ? parseHeadlessReadRequest(copyBoundedPassiveData(parsed.request), handlers.hostIncarnationId) : undefined;
    if (workflowProof && !workflowProof.ok) return failure(response, 400, "headless.invalid-request");
    if (workflowProof?.ok) {
      if (workflowProof.request.operation === "workflows.prepare") Object.freeze(workflowProof.request.input.source);
      Object.freeze(workflowProof.request.input); Object.freeze(workflowProof.request);
    }
    const questionProof = parsed.request.operation === "context.preview-query" ? (() => {
      const {query, ...target} = parsed.request.input;
      return {target: {...target, reference: {...target.reference}},
        digest: "sha256:" + createHash("sha256").update(query, "utf8").digest("hex")};
    })() : undefined;
    // Keep an independent target so a faulty handler cannot change correlation.
    const inputsProof = parsed.request.operation === "models.preview-training-inputs"
      ? readHeadlessModelTrainingInputsRequest(parsed.request, handlers.hostIncarnationId) : undefined;
    if (inputsProof && !inputsProof.ok) return failure(response, 400, "headless.invalid-request");
    const completionProof = parsed.request.operation === "models.review-training"
      ? readHeadlessTrainingCompletionRequest(parsed.request, handlers.hostIncarnationId) : undefined;
    const trainingProof = parsed.request.operation === "models.training-task"
      ? readHeadlessTrainingTaskReadRequest(parsed.request, handlers.hostIncarnationId) : undefined;
    const taskProof = parsed.request.operation === "models.task"
      ? readHeadlessModelTaskRequest(parsed.request, handlers.hostIncarnationId) : undefined;
    const reviewProof = parsed.request.operation === "models.review-download"
      ? readHeadlessModelDownloadReviewRequest(parsed.request, handlers.hostIncarnationId) : undefined;
    const modelProof = isHeadlessModelReadOperation(parsed.request.operation)
      ? readHeadlessModelMetadataRequest(parsed.request, handlers.hostIncarnationId) : undefined;
    const sourceProof = parsed.request.operation === "models.preview-source"
      ? readHeadlessModelSourcePreviewRequest(parsed.request, handlers.hostIncarnationId) : undefined;
    if (sourceProof && !sourceProof.ok) return failure(response, 400, "headless.invalid-request");
    if (taskProof && !taskProof.ok) return failure(response, 400, "headless.invalid-request");
    if (reviewProof && !reviewProof.ok) return failure(response, 400, "headless.invalid-request");
    if (modelProof && !modelProof.ok) return failure(response, 400, "headless.invalid-request");
    if (completionProof && !completionProof.ok) return failure(response, 400, "headless.invalid-request");
    if (trainingProof && !trainingProof.ok) return failure(response, 400, "headless.invalid-request");
    const rawResult = await handlers.read(parsed.request, agent, current);
    const result = operationProof?.ok ? readHeadlessSystemOperationReadReply(copyHeadlessAssetPlanningData(rawResult), operationProof.request)
      : releaseProof?.ok ? readHeadlessSystemReleaseReadReply(copyHeadlessAssetPlanningData(rawResult), releaseProof.request)
      : buildProof?.ok ? readSystemBuildResult(rawResult, buildProof.request)
      : designProof?.ok ? readSystemDesignResult(rawResult, designProof.request)
      : lifecycleProof?.ok ? readSystemLifecycleResult(rawResult, lifecycleProof.request) : assetProof ? readAssetResult(rawResult, assetProof)
      : inputsProof?.ok ? readHeadlessModelTrainingInputsResult(copyBoundedPassiveData(rawResult), inputsProof.request.input) : rawResult;
    if (!current()) return failure(response, 403, "headless.forbidden");
    if (operationProof?.ok || releaseProof?.ok || buildProof?.ok || designProof?.ok || lifecycleProof?.ok) return result.ok ? send(response, result) : failure(response, requestErrorStatus(result.code), result.code);
    if (assetProof) return result.ok ? send(response, result) : failure(response, requestErrorStatus(result.code), result.code);
    if (inputsProof?.ok) return result.ok ? send(response, result) : failure(response, requestErrorStatus(result.code), result.code);
    if (completionProof?.ok) {
      const decoded = readHeadlessTrainingCompletionResult(result, completionProof.request.input);
      return decoded.ok ? send(response, decoded) : failure(response, requestErrorStatus(decoded.code), decoded.code);
    }
    if (trainingProof?.ok) {
      const decoded = readHeadlessTrainingTaskReadResult(result, trainingProof.request.input);
      return decoded.ok ? send(response, decoded) : failure(response, requestErrorStatus(decoded.code), decoded.code);
    }
    if (reviewProof?.ok) {
      const decoded = readHeadlessModelDownloadReviewResult(result, reviewProof.request.input);
      return decoded.ok ? send(response, decoded) : failure(response, requestErrorStatus(decoded.code), decoded.code);
    }
    if (!result.ok) {
      const code = readFailures.has(result.code) ? result.code : "headless.unavailable";
      return failure(response, requestErrorStatus(code), code);
    }
    if (workflowProof?.ok) {
      const decoded = readHeadlessWorkflowReadResult(result, workflowProof.request,
        { allowApprovedSessionIds: originalConversationCapability && canConverse() });
      return decoded.ok ? send(response, decoded) : failure(response, requestErrorStatus(decoded.code), decoded.code);
    }
    if (taskProof?.ok) {
      if (result.operation !== "models.task") return failure(response, 503, "headless.unavailable");
      const value = readHeadlessModelTaskValue(result.value, taskProof.request.input);
      return value ? send(response, {ok: true, operation: "models.task", value}) : failure(response, 503, "headless.unavailable");
    }
    if (result.operation !== parsed.request.operation || (questionProof && result.operation !== "context.preview-query") ||
        (modelProof?.ok && result.operation !== modelProof.request.operation) || (sourceProof?.ok && result.operation !== sourceProof.request.operation))
      return failure(response, 503, "headless.unavailable");
    if (workspaceStatusTarget) {
      const value = result.operation === "workspaces.status" && readHeadlessWorkspaceStatusValue(result.value, workspaceStatusTarget);
      return value && current() ? send(response, {ok: true, operation: "workspaces.status", value})
        : failure(response, 503, "headless.unavailable");
    }
    if (result.operation === "host.describe") {
      const {version, hostIncarnationId, workspaces} = result.value;
      if (version !== HEADLESS_CONTRACT_VERSION || hostIncarnationId !== handlers.hostIncarnationId ||
          !Array.isArray(workspaces) || workspaces.length > 128 || workspaces.some(id => !isWorkspaceId(id) || hasKnownPassiveCredential(id)))
        return failure(response, 503, "headless.unavailable");
      let imageOperations:typeof HEADLESS_IMAGE_OPERATIONS[number][]|undefined;
      if(handlers.imageActions&&handlers.allowModelImageGeneration===true&&handlers.allowModelImageImport===true){
        if(types.isProxy(result.value))return failure(response,503,"headless.unavailable");
        const field=Object.getOwnPropertyDescriptor(result.value,"imageOperations");
        if(field){if(!field.enumerable||!("value"in field))return failure(response,503,"headless.unavailable");
          const values=copyHeadlessAssetPlanningData(field.value);
          if(!Array.isArray(values)||values.length>HEADLESS_IMAGE_OPERATIONS.length||new Set(values).size!==values.length||
              values.some(value=>!HEADLESS_IMAGE_OPERATIONS.some(operation=>operation===value)))return failure(response,503,"headless.unavailable");
          imageOperations=HEADLESS_IMAGE_OPERATIONS.filter(operation=>values.includes(operation)&&
            (operation!=="models.preview-image-inputs"||handlers.allowModelSourceRead===true));
        }
      }
      return send(response, {ok: true, operation: result.operation,
        value: {version, hostIncarnationId, workspaces,...(imageOperations?.length?{imageOperations}:{}), operations: [...availableReads,
          ...(handlers.allowWorkflowReads === true ? result.value.operations.filter(isHeadlessWorkflowReadOperation) : []),
          ...(handlers.planReview ? result.value.operations.filter(operation => isHeadlessSystemOperationReadOperation(operation) || isHeadlessSystemReleaseReadOperation(operation) || operation === "systems.prepare-build" || operation === "systems.prepare-design-change" || operation === "systems.lifecycle-inputs" || isHeadlessAssetReadOperation(operation) || isHeadlessAssetDraftInputOperation(operation) || isHeadlessAssetPlanInputOperation(operation) || operation === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION || isHeadlessModelTaskReadOperation(operation) || operation === "models.preview-source" && handlers.allowModelSourceRead === true || isHeadlessModelReadOperation(operation) || isHeadlessDataReadOperation(operation) ||
            isHeadlessContextReadOperation(operation) || operation === "context.task" || operation === "context.saved" || operation === "context.preview-query" || operation === "context.preview-rebuild") : [])]}});
    }
    if (result.operation === "models.preview-source") {
      if (!sourceProof?.ok) return failure(response, 503, "headless.unavailable");
      const value = readHeadlessModelSourcePreviewValue(result.value, sourceProof.request.input);
      const digest = value ? "sha256:" + createHash("sha256").update(JSON.stringify(value.source), "utf8").digest("hex") : undefined;
      return value && value.manifestDigest === digest ? send(response, {ok: true, operation: result.operation, value})
        : failure(response, 503, "headless.unavailable");
    }
    if (result.operation === "models.inventory") {
      if (!modelProof?.ok || modelProof.request.operation !== result.operation) return failure(response, 503, "headless.unavailable");
      const value = readHeadlessModelInventory(result.value, modelProof.request.input);
      return value ? send(response, {ok: true, operation: result.operation, value}) : failure(response, 503, "headless.unavailable");
    }
    if (result.operation === "models.record") {
      if (!modelProof?.ok || modelProof.request.operation !== result.operation) return failure(response, 503, "headless.unavailable");
      const value = readHeadlessModelRecord(result.value, modelProof.request.input);
      return value ? send(response, {ok: true, operation: result.operation, value}) : failure(response, 503, "headless.unavailable");
    }
    if (result.operation === "context.preview-query") {
      if (!questionProof) return failure(response, 503, "headless.unavailable");
      const value = readHeadlessContextQueryPreviewValue(result.value, questionProof.target, questionProof.digest);
      return value ? send(response, {ok: true, operation: result.operation, value}) : failure(response, 503, "headless.unavailable");
    }
    if (result.operation === "context.preview-rebuild") {
      if (parsed.request.operation !== "context.preview-rebuild") return failure(response, 503, "headless.unavailable");
      const value = readHeadlessContextRebuildValue(result.value, parsed.request.input);
      return value ? send(response, {ok: true, operation: result.operation, value}) : failure(response, 503, "headless.unavailable");
    }
    if (result.operation === "context.saved") {
      if (parsed.request.operation !== "context.saved") return failure(response, 503, "headless.unavailable");
      const value = readHeadlessContextSavedValue(result.value, parsed.request.input.workspaceId, parsed.request.input.contextId);
      return value ? send(response, {ok: true, operation: result.operation, value}) : failure(response, 503, "headless.unavailable");
    }
    if (result.operation === "context.task") {
      if (parsed.request.operation !== "context.task") return failure(response, 503, "headless.unavailable");
      const value = readHeadlessContextTaskValue(result.value, parsed.request.input.selection);
      return value ? send(response, {ok: true, operation: result.operation, value}) : failure(response, 503, "headless.unavailable");
    }
    if (result.operation === "context.models") {
      if (parsed.request.operation !== "context.models") return failure(response, 503, "headless.unavailable");
      const value = readHeadlessContextModels(result.value, parsed.request.input.workspaceId);
      return value ? send(response, {ok: true, operation: result.operation, value}) : failure(response, 503, "headless.unavailable");
    }
    if (result.operation === "context.preview-generation") {
      if (parsed.request.operation !== "context.preview-generation") return failure(response, 503, "headless.unavailable");
      const value = readHeadlessContextPreview(result.value, parsed.request.input);
      return value ? send(response, {ok: true, operation: result.operation, value}) : failure(response, 503, "headless.unavailable");
    }
    if (result.operation === "data.dataset-task-review") {
      if (parsed.request.operation !== "data.dataset-task-review") return failure(response, 503, "headless.unavailable");
      const value = readHeadlessDatasetTaskReviewValue(result.value, parsed.request.input.selection);
      return value ? send(response, {ok: true, operation: result.operation, value}) : failure(response, 503, "headless.unavailable");
    }
    if (result.operation === "data.dataset-task-status") {
      if (parsed.request.operation !== "data.dataset-task-status") return failure(response, 503, "headless.unavailable");
      const value = readHeadlessDatasetTaskStatusValue(result.value, parsed.request.input.selection);
      return value ? send(response, {ok: true, operation: result.operation, value}) : failure(response, 503, "headless.unavailable");
    }
    if (result.operation === "data.dataset-versions") {
      if (parsed.request.operation !== "data.dataset-versions") return failure(response, 503, "headless.unavailable");
      const value = readHeadlessDatasetVersionBatch(result.value, parsed.request.input);
      return value ? send(response, {ok: true, operation: result.operation, value}) : failure(response, 503, "headless.unavailable");
    }
    if (result.operation === "data.preview-dataset-preparation") {
      if (parsed.request.operation !== "data.preview-dataset-preparation") return failure(response, 503, "headless.unavailable");
      const value = readHeadlessDatasetPreparationPreview(result.value, parsed.request.input);
      return value ? send(response, {ok: true, operation: result.operation, value}) : failure(response, 503, "headless.unavailable");
    }
    if (result.operation === "data.compare-dataset-versions") {
      if (parsed.request.operation !== "data.compare-dataset-versions") return failure(response, 503, "headless.unavailable");
      const value = readHeadlessDatasetComparison(result.value, parsed.request.input);
      return value ? send(response, {ok: true, operation: result.operation, value}) : failure(response, 503, "headless.unavailable");
    }
    if (result.operation === "data.ingestion-status") {
      if (parsed.request.operation !== "data.ingestion-status") return failure(response, 503, "headless.unavailable");
      const value = readHeadlessIngestionStatusValue(result.value, parsed.request.input.taskId);
      return value ? send(response, {ok: true, operation: result.operation, value}) : failure(response, 503, "headless.unavailable");
    }
    if (result.operation === "templates.list") {
      if (!Array.isArray(result.value) || result.value.length > 128 ||
          result.value.some(item => !SYSTEM_BUILDER_TEMPLATE_IDS.includes(item.templateId) || !safeLabel(item.displayName)))
        return failure(response, 503, "headless.unavailable");
      return send(response, {ok: true, operation: result.operation,
        value: result.value.map(({templateId, displayName}) => ({templateId, displayName}))});
    }
    if (result.operation === "systems.read") {
      const {systemId, name, revision, status, currentRevisionId} = result.value;
      if (parsed.request.operation !== "systems.read" || systemId !== parsed.request.input.systemId ||
          !isSystemBuilderSystemId(systemId) || hasKnownPassiveCredential(systemId) || !safeLabel(name) ||
          !Number.isSafeInteger(revision) || revision < 1 || !isSystemBuilderStatus(status) ||
          (currentRevisionId !== undefined && (normalizeSystemBuilderRevisionId(currentRevisionId) !== currentRevisionId ||
            hasKnownPassiveCredential(currentRevisionId)))) return failure(response, 503, "headless.unavailable");
      return send(response, {ok: true, operation: result.operation, value: {systemId, name, revision, status, currentRevisionId}});
    }
    if (result.operation === "plan.capabilities") {
      const {workspaceId, actions, approval} = result.value;
      if (parsed.request.operation !== "plan.capabilities" || workspaceId !== parsed.request.input.workspaceId ||
          hasKnownPassiveCredential(workspaceId) || approval !== "required" || !Array.isArray(actions) ||
          actions.length > 3 || new Set(actions).size !== actions.length ||
          actions.some(action => action !== "systems.create" && action !== "systems.rename" && action !== "systems.clone"))
        return failure(response, 503, "headless.unavailable");
      const includeWorkspace = parsed.request.input.includeWorkspaceActions === true && workspaceActions();
      const foundation = includeWorkspace ? readHeadlessWorkspacePlanCapability(result, workspaceId) : undefined;
      if (includeWorkspace && !foundation) return failure(response, 503, "headless.unavailable");
      return send(response, {ok: true, operation: result.operation, value: {workspaceId, actions, approval,
        ...(foundation ? {workspaceActions: {foundation}} : {})}});
    }
    return failure(response, 503, "headless.unavailable");
  }
  const semantic = parseHeadlessSemanticBatchRequest(value, handlers.hostIncarnationId);
  const management = semantic.ok ? undefined : parseHeadlessSystemManagementRequest(value, handlers.hostIncarnationId);
  const request = semantic.ok ? semantic.request : management?.ok ? management.request : undefined;
  if (!request) {
    const code = !semantic.ok && semantic.code !== "headless.invalid-request" ? semantic.code :
      management && !management.ok ? management.code : "headless.invalid-request";
    return failure(response, requestErrorStatus(code), code);
  }
  const result = readHeadlessAuthoringWireResult(await handlers.author(request, agent, current));
  if (!current()) return failure(response, 403, "headless.forbidden");
  if (!result.ok) return failure(response, requestErrorStatus(result.code), result.code);
  return send(response, result);
}

function safeLabel(value: unknown): value is string {
  return typeof value === "string" && value.length >= 1 && value.length <= 200 &&
    !/[\u0000-\u001f\u007f]/.test(value) && !hasKnownPassiveCredential(value);
}

function parseBody(body: unknown, maxBytes: number, planStep = false) {
  if (!Buffer.isBuffer(body) || !body.length || body.length > maxBytes) return undefined;
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body);
    const value = JSON.parse(text);
    if (JSON.stringify(value) !== text) return undefined;
    return readStrictPassiveRecord(value, planStep ? ["version", "operation", "input", "transient"] : ["version", "operation", "input"]);
  } catch { return undefined; }
}

async function respondWorkspaceStep<Agent>(request: HeadlessPlanStepRequest, response: Response,
  handlers: ManagedAgentRouteHandlers<Agent>, agent: Agent, isCurrent: () => boolean) {
  const selected = originalModelMethod(handlers, "planStep");
  if (!selected) return failure(response, 403, "headless.forbidden");
  const current = () => isCurrent() && originalModelMethod(handlers, "planStep") === selected;
  const unconfirmed = () => failure(response, 503, "headless.operation-unconfirmed");
  if (!current()) return failure(response, 403, "headless.forbidden");
  try {
    freezeHeadlessAssetPlanningData(request);
    const outcome = await selected.call(handlers, request, agent, current);
    if (types.isProxy(outcome)) return unconfirmed();
    const fields = readStrictPassiveRecord(outcome, ["result", "publishIfCurrent", "workspaceActionMayHaveCommitted"]);
    const result = readHeadlessPlanStepResult(copyHeadlessAssetPlanningData(fields.result), request.input,
      {allowLocalFileSave: false, allowWorkspaceActions: true});
    if (!current()) return result.ok || fields.workspaceActionMayHaveCommitted === true ? unconfirmed() : failure(response, 403, "headless.forbidden");
    if (!result.ok) return result.code === "headless.unavailable" ? unconfirmed() : failure(response, requestErrorStatus(result.code), result.code);
    const publish = originalModelMethod(outcome, "publishIfCurrent");
    if (!publish) return unconfirmed();
    const ready = () => current() && originalModelMethod(outcome, "publishIfCurrent") === publish && result.value.expiresAt > Date.now();
    const sent = await publish.call(outcome, () => {
      if (!ready() || response.headersSent || response.destroyed) return false;
      send(response, result);
      return response.statusCode === 200 && response.headersSent;
    });
    if (sent !== true || !response.headersSent) return unconfirmed();
  } catch {return unconfirmed();}
}

function requestErrorStatus(code: string) {
  switch (code) {
    case "headless.forbidden": return 403;
    case "headless.not-found": return 404;
    case "headless.plan-expired": return 410;
    case "headless.idempotency-conflict":
    case "headless.idempotency-expired":
    case "headless.stale":
    case "headless.source-not-ready":
    case "headless.stale-revision":
    case "headless.host-changed": return 409;
    case "headless.invalid-request":
    case "headless.unsupported-version":
    case "headless.unsupported-operation":
    case "headless.invalid-edit-batch": return 400;
    default: return 503;
  }
}

function send(response: Response, value: unknown) {
  const body = JSON.stringify(value);
  if (Buffer.byteLength(body) > MAX_RESPONSE_BYTES) return failure(response, 503, "headless.result-too-large");
  response.status(200).type("application/json").send(body);
}

function failure(response: Response, status: number, code: string): void {
  if (!response.destroyed && !response.headersSent) response.status(status).json({ok: false, code});
}
