import type {HeadlessSystemOperationReadRequest, HeadlessSystemTestTaskRequest, HeadlessSystemTestCancellationRequest, HeadlessSystemTestTaskResult, HeadlessSystemBuildCancellationRequest, HeadlessSystemBuildCancellationResult} from "../../../contracts/headless/index.js";
import type {HeadlessTrainingCancellationRequest, HeadlessTrainingCancellationResult} from "../../../contracts/headless/index.js";
import { Agent, request } from "node:https";
import {createHash, randomUUID} from "node:crypto";
import {types} from "node:util";
import originalModelData from "../../../application/use-cases/model/original-model-task-support.js";
import passiveData from "../../../contracts/shared/index.js";
import type {HeadlessModelTaskCancellationRequest, HeadlessModelTaskCancellationResult} from "../../../contracts/headless/index.js";
import { z } from "zod/v4";
import headless from "../../../contracts/headless/index.js";
import workspaceReadContract from "../../../contracts/headless/headless-read-result.js";
import type { HeadlessPlanReviewAgentRequest, HeadlessPlanReviewAgentResult, HeadlessPlanStepRequest,
  HeadlessPlanStepResult, HeadlessLocalFileImportRequest, HeadlessLocalFileImportResult,
  HeadlessProviderFileImportRequest, HeadlessProviderFileImportResult } from "../../../contracts/headless/index.js";
import type { HeadlessApprovedTurnRequest, HeadlessApprovedTurnResult, HeadlessAuthoringWireResult, HeadlessReadRequest, HeadlessSemanticBatchRequest, HeadlessSystemManagementRequest, HeadlessWindowRequest, HeadlessWindowResult } from "../../../contracts/headless/index.js";
import systemBuilder from "../../../contracts/system-builder/index.js";
import workspace from "../../../contracts/workspace/index.js";
import organization from "../../../contracts/organization/index.js";
import loopback from "../headless-loopback/index.js";
import managedWindow from "../../../contracts/headless/managed-headless-window.js";
import {HEADLESS_TOOL_RESULT_BYTES} from "./headlessToolCatalogLimits.js";
import questionBoundary from "../shared/headless-user-input-boundary.js";
import type {HeadlessExternalUserInputRequest, HeadlessExternalUserInputResult} from "../../../contracts/headless/index.js";
import type {HeadlessPlanReviewForwardRequest, HeadlessCatalogForwardRequest as ForwardRequest,
  HeadlessCatalogForwardResult as ForwardResult} from "./headlessCatalogForwarding.js";
export type {HeadlessPlanReviewForwardRequest} from "./headlessCatalogForwarding.js";
export type HeadlessQuestionForward = (request: HeadlessExternalUserInputRequest, signal?: AbortSignal) => Promise<HeadlessExternalUserInputResult>;

const { HEADLESS_CONTRACT_VERSION, HEADLESS_READ_OPERATIONS, isDesktopHeadlessEndpoint, isDesktopHeadlessFingerprint, isHeadlessHostIncarnationId } = headless;
const { SYSTEM_BUILDER_TEMPLATE_IDS, isSystemBuilderSystemId, isSystemBuilderStatus, normalizeSystemBuilderRevisionId } = systemBuilder;
const { isWorkspaceId } = workspace;

const MAX_RESULT_BYTES = HEADLESS_TOOL_RESULT_BYTES;
const MAX_ACTIVE = 4;
const DEADLINE_MS = 5_000;
const MANAGED_SEMANTIC_APPLY_DEADLINE_MS = 13_000;
const deadlineCode = "headless.unavailable";
const text = z.string().min(1).max(200);
const workspaceId = z.string().refine(isWorkspaceId, "Invalid workspace ID");
const systemId = z.string().refine(isSystemBuilderSystemId, "Invalid system ID");
const revisionId = z.string().refine((value) => {
  try { return normalizeSystemBuilderRevisionId(value) === value; } catch { return false; }
});
const operation = z.enum(HEADLESS_READ_OPERATIONS);
const templateId = z.enum(SYSTEM_BUILDER_TEMPLATE_IDS);
const resultError = z.strictObject({ ok: z.literal(false), code: z.enum([
  "headless.invalid-request", "headless.unsupported-version", "headless.unsupported-operation",
  "headless.host-changed", "headless.forbidden", "headless.not-found", "headless.unavailable",
  "headless.result-too-large", "headless.stale",
  "headless.source-not-ready",
]) });
const system = z.strictObject({
  systemId, name: text, status: z.string().refine(isSystemBuilderStatus),
  revision: z.number().int().positive(), currentRevisionId: revisionId.optional(),
});
const cursor = z.strictObject({
  hostIncarnationId: z.string().refine(isHeadlessHostIncarnationId), sequence: z.number().int().nonnegative(),
  scopeTag: z.string().length(64).regex(/^[a-f0-9]{64}$/),
});
const savedReference = { systemId, recordRevision: z.number().int().positive(), revisionId: revisionId.nullable() };
const workflowId = z.string().refine(headless.isHeadlessWorkflowId);
const source = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("approved-release"), sourceId: workflowId, sourceDigest: z.string().length(71).regex(/^sha256:[a-f0-9]{64}$/) }),
  z.strictObject({ kind: z.literal("reviewed-execution-plan"), sourceId: workflowId, sourceRevision: workflowId }),
]);
const workflowProfile = z.strictObject({ profileId: workflowId, source,
  title: z.enum(["Controlled conversation", "Service request records", "Artifact review"]),
  availability: z.enum(["available", "blocked"]), blockers: z.array(z.strictObject({ code: workflowId })).max(16) });
const field = z.strictObject({ fieldId: workflowId, kind: z.enum(["text", "multiline", "integer", "number", "boolean", "select"]),
  required: z.boolean(), minimum: z.number().optional(), maximum: z.number().optional(),
  maximumLength: z.number().int().positive().optional(), options: z.array(workflowId).min(1).max(32).optional() });
const resultValue = {
  "systems.lifecycle-inputs": z.unknown(),
  "systems.read-lifecycle": z.unknown(), "systems.prepare-operation": z.unknown(),
  "systems.prepare-build": z.unknown(), "systems.prepare-release": z.unknown(), "systems.compare-releases": z.unknown(),
  "systems.prepare-design-change": z.unknown(),
  "models.preview-source": z.unknown(),
  "models.preview-training-inputs": z.unknown(),
  "models.task": z.unknown(),
  "models.training-task": z.unknown(),
  "models.review-training": z.unknown(),
  "models.review-download": z.unknown(),
  "models.inventory": z.unknown(),
  "assets.list": z.unknown(),
  "assets.preview-composition": z.unknown(),
  "assets.inspect-trust": z.unknown(),
  "assets.draft-inputs": z.unknown(),
  "assets.prepare-draft-change": z.unknown(),
  "assets.prepare-draft-transition": z.unknown(),
  "assets.plan-inputs": z.unknown(),
  "assets.prepare-plan-change": z.unknown(),
  "assets.read": z.unknown(),
  "models.record": z.unknown(),
  // These two finite shapes use the shared exact-target passive decoders below.
  "context.task": z.unknown(),
  "context.saved": z.unknown(),
  "context.preview-rebuild": z.unknown(),
  "context.preview-query": z.unknown(),
  "context.models": z.unknown(),
  "context.preview-generation": z.unknown(),
  "data.dataset-versions": z.unknown(),
  "data.compare-dataset-versions": z.unknown(),
  "data.preview-dataset-preparation": z.unknown(),
  "data.dataset-task-status": z.unknown(),
  "data.dataset-task-review": z.unknown(),
  "data.ingestion-status": z.strictObject({
    taskId: z.string().min(1).max(128).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/),
    state: z.enum(["queued", "transferring", "finalizing", "succeeded", "failed", "cancelled"]),
    sourceKind: z.enum(["file-batch", "hugging-face", "website"]),
    revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    progress: z.strictObject({
      completedItems: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
      totalItems: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
      acceptedBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
      totalBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    }).refine(p => p.completedItems <= p.totalItems && p.acceptedBytes <= p.totalBytes),
  }),
  "host.describe": z.strictObject({
    version: z.literal(HEADLESS_CONTRACT_VERSION),
    hostIncarnationId: z.string().refine(isHeadlessHostIncarnationId),
    workspaces: z.array(workspaceId).max(128),
    operations: z.array(operation).max(HEADLESS_READ_OPERATIONS.length),
    imageOperations:z.array(z.enum(headless.HEADLESS_IMAGE_OPERATIONS)).min(1).max(headless.HEADLESS_IMAGE_OPERATIONS.length)
      .refine(value=>new Set(value).size===value.length).optional(),
  }),
  "workspaces.list": z.array(z.strictObject({ workspaceId, displayName: text })).max(128),
  "workspaces.status": z.strictObject({hostIncarnationId: z.string().refine(isHeadlessHostIncarnationId), workspaceId, status: z.literal("active")}),
  "systems.list": z.array(system).max(128),
  "systems.read": system,
  "plan.capabilities": z.strictObject({
    workspaceId, approval: z.literal("required"),
    actions: z.array(z.enum(["systems.create", "systems.rename", "systems.clone"])).max(3)
      .refine(actions => new Set(actions).size === actions.length),
    workspaceActions: z.strictObject({foundation: z.strictObject({
      packId: z.string().min(1).max(96), packVersion: z.string().min(1).max(96),
    })}).optional(),
  }),
  "templates.list": z.array(z.strictObject({ templateId, displayName: text })).max(128),
  "systems.snapshot": z.strictObject({
    systems: z.array(z.strictObject({ ...savedReference, status: z.string().refine(isSystemBuilderStatus) })).max(128), cursor,
  }),
  "systems.changes": z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("resync") }),
    z.strictObject({
      kind: z.literal("changes"),
      events: z.array(z.strictObject({ ...savedReference, sequence: z.number().int().positive() })).max(64),
      cursor, more: z.boolean(),
    }),
  ]),
  "workflows.list": z.array(workflowProfile).max(64),
  "workflows.prepare": z.strictObject({ profile: workflowProfile, snapshotRevision: workflowId,
    approvedSessionIds: z.array(workflowId).max(100).refine(ids => new Set(ids).size === ids.length).optional(),
    actions: z.array(z.strictObject({
    actionId: workflowId, intent: z.literal("read"), enabled: z.boolean(), requiresConfirmation: z.literal(false),
    fields: z.array(field).max(16),
  })).max(32) }),
  "conversation-tasks.read": z.strictObject({
    sessionId: workflowId, turnId: workflowId,
    turnStatus: z.enum(["draft", "submitted", "generating", "succeeded", "failed", "cancel-requested", "cancelled", "retryable", "blocked", "stale", "invalid"]),
    run: z.strictObject({ runId: workflowId, status: z.enum(["draft", "awaiting-approval", "approved", "queued", "running", "succeeded",
      "failed", "cancel-requested", "cancelled", "retryable", "blocked", "stale", "invalid", "archived"]) }).nullable(),
  }),
};

type ReadResult = { ok: true; operation: HeadlessReadRequest["operation"]; value: unknown } |
  { ok: false; code: z.infer<typeof resultError>["code"] };
const unavailable: ReadResult = { ok: false, code: deadlineCode };

type AuthoringRequest = HeadlessSemanticBatchRequest | HeadlessSystemManagementRequest;
const unknownWrite: HeadlessAuthoringWireResult = { ok: false, code: "headless.operation-unconfirmed" };
const unknownTurn = { ok: false, code: "headless.operation-unconfirmed" } as const;
export const MANAGED_HEADLESS_READS = ["host.describe", "templates.list", "systems.read", "plan.capabilities", "workspaces.status"] as const;

function captureWorkspaceStatusRequest(raw: unknown): ReturnType<typeof headless.parseHeadlessReadRequest> {
  const invalid = {ok: false, code: "headless.invalid-request"} as const;
  try {
    if (types.isProxy(raw)) return invalid;
    const envelope = passiveData.readStrictPassiveRecord(raw, ["version", "operation", "input"]);
    if (types.isProxy(envelope.input) || envelope.operation !== "workspaces.status") return invalid;
    const target = passiveData.readStrictPassiveRecord(envelope.input, ["hostIncarnationId", "workspaceId"]);
    if (!isHeadlessHostIncarnationId(target.hostIncarnationId)) return invalid;
    const parsed = headless.parseHeadlessReadRequest({...envelope, input: target}, target.hostIncarnationId);
    if (!parsed.ok) return parsed;
    Object.freeze(parsed.request.input);
    Object.freeze(parsed.request);
    return parsed;
  } catch {
    return invalid;
  }
}
/** Capture before any outer scope access. Private image text keeps its separate
 * 10000-character bound; public metadata keeps the existing smaller bound. */
function capturePlanStepRequest(raw: unknown, allowImages: boolean, allowWorkspaceActions = false): ReturnType<typeof headless.readHeadlessPlanStepRequest> {
  const invalid={ok:false,code:"headless.invalid-request"}as const;
  try{
    if(types.isProxy(raw))return invalid;
    const supplied=passiveData.readStrictPassiveRecord(raw,["version","operation","input","transient"]);
    const {transient,...metadata}=supplied,fields=originalModelData.captureOriginalModelData(metadata);
    const target=passiveData.readStrictPassiveRecord(fields.input,["hostIncarnationId","workspaceId","fingerprint","approvalRevision","step","workspaceAction"]);
    if(!isHeadlessHostIncarnationId(target.hostIncarnationId))return invalid;
    let captured:unknown=fields;
    if("transient"in supplied){
      if(types.isProxy(transient))return invalid;
      const text=passiveData.readStrictPassiveRecord(transient,["contextQuery","prompt","negativePrompt"]);
      if(Object.values(text).some(value=>typeof value!=="string"||value.length>10000))return invalid;
      captured={...fields,transient:text};
    }
    return headless.readHeadlessPlanStepRequest(captured,target.hostIncarnationId,{allowModelImageGeneration:allowImages, allowWorkspaceActions});
  }catch{return invalid;}
}
export function createManagedHeadlessMcpReadForwarder(configuration: {
  readonly httpsOrigin?: string;
  readonly credential?: string;
  readonly organizationId?: string;
  readonly workspaceId?: string;
}, enableAuthoring = false, enableConsent = false, enableDelivery = false, enablePlanReview = false, enableModelTaskControl = false,
  enableConversation = false, enableImageActions = false, enableWorkspaceActions = false) {
  const {httpsOrigin, credential, organizationId, workspaceId} = configuration;
  const allowedReads = [...MANAGED_HEADLESS_READS, ...(!enablePlanReview ? headless.HEADLESS_WORKFLOW_READ_OPERATIONS : []), ...(enablePlanReview ? [...headless.HEADLESS_SYSTEM_OPERATION_READ_OPERATIONS, "systems.prepare-build", "systems.prepare-release", "systems.compare-releases", "systems.prepare-design-change", "systems.lifecycle-inputs", ...headless.HEADLESS_MODEL_TASK_READ_OPERATIONS, "models.preview-source", "models.preview-training-inputs", ...headless.HEADLESS_MODEL_READ_OPERATIONS, ...headless.HEADLESS_ASSET_READ_OPERATIONS, headless.HEADLESS_ASSET_TRUST_OPERATION, headless.HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION, ...headless.HEADLESS_ASSET_PLAN_INPUT_OPERATIONS, ...headless.HEADLESS_ASSET_DRAFT_INPUT_OPERATIONS, ...headless.HEADLESS_DATA_READ_OPERATIONS, "context.models", "context.preview-generation", "context.task", "context.saved", "context.preview-rebuild", "context.preview-query"] as const : [])];
  if (typeof httpsOrigin !== "string" || httpsOrigin.length > 256 ||
      typeof credential !== "string" || credential.length < 1 || credential.length > 8_192 ||
      !/^[A-Za-z0-9._~+/=-]+$/.test(credential) ||
      !organization.isOrganizationId(organizationId) || !isWorkspaceId(workspaceId)) return undefined;
  let origin: URL;
  try { origin = new URL(httpsOrigin); } catch { return undefined; }
  if (origin.protocol !== "https:" || origin.origin !== httpsOrigin) return undefined;
  const address = new URL("/api/headless/agent/read", origin);
  const questionAddress = !enablePlanReview ? new URL(headless.MANAGED_HEADLESS_USER_INPUT_AGENT_PATH, origin) : undefined;
  const authoringAddress = new URL("/api/headless/agent/author", origin);
  const conversationAddress = new URL(headless.MANAGED_HEADLESS_APPROVED_TURN_PATH, origin);
  const presentationAddress = new URL(managedWindow.MANAGED_HEADLESS_AGENT_WINDOW_PATH, origin);
  const planReviewAddress = enablePlanReview ? new URL(headless.MANAGED_HEADLESS_PLAN_REVIEW_PATH, origin) : undefined;
  const planStepAddress = enablePlanReview ? new URL(headless.MANAGED_HEADLESS_PLAN_STEP_PATH, origin) : undefined;
  const modelTaskControlAddress = enablePlanReview && enableModelTaskControl ? new URL(headless.MANAGED_HEADLESS_MODEL_TASK_CONTROL_PATH, origin) : undefined;
  const imageTaskControlAddress = enablePlanReview && enableImageActions ? new URL(headless.MANAGED_HEADLESS_IMAGE_TASK_CONTROL_PATH, origin) : undefined;
  const localFilePreviewAddress = enablePlanReview ? new URL(headless.MANAGED_HEADLESS_LOCAL_FILE_PREVIEW_PATH, origin) : undefined;
  const providerFilePreviewAddress = enablePlanReview ? new URL(headless.MANAGED_HEADLESS_PROVIDER_FILE_PREVIEW_PATH, origin) : undefined;
  const headers = {"x-organization-id": organizationId};
  const presentationSession = randomUUID();
  const presentationHeaders = {...headers, [managedWindow.MANAGED_HEADLESS_AGENT_SESSION_HEADER]: presentationSession};
  // Native Node TLS verifies the exact configured name against trusted CAs.
  // Each fixed POST independently prevents proxying and redirect following.
  const agent = new Agent({rejectUnauthorized: true, keepAlive: false, maxSockets: MAX_ACTIVE});
  const guard = (input: ForwardRequest) => {
    if (input.operation === "models.cancel-image" || headless.isHeadlessImageReadOperation(input.operation))
      return enablePlanReview && enableImageActions && "input" in input && "workspaceId" in input.input && input.input.workspaceId === workspaceId;
    if (input.operation === "systems.cancel-build" || input.operation === "systems.test-task" || input.operation === "systems.cancel-test") return enablePlanReview && input.input.workspaceId === workspaceId;
    if (input.operation === "models.cancel-download" || input.operation === "models.cancel-training") return enablePlanReview && enableModelTaskControl && input.input.workspaceId === workspaceId;
    if (input.operation === "data.prepare-provider-file" || input.operation === "data.prepare-local-file")
      return enablePlanReview && input.input.workspaceId === workspaceId;
    if (isPlanReview(input)) return enablePlanReview && input.target.workspaceId === workspaceId;
    if (input.operation === "plan.run-step") return enablePlanReview && input.input.workspaceId === workspaceId;
    if (input.version === headless.UI_CONTROL_VERSION) {
      const target = "target" in input.input ? input.input.target : input.input;
      return !enablePlanReview && enableConsent && target.workspaceId === workspaceId &&
        managedWindow.isManagedWindowOperation(input.operation, enableDelivery);
    }
    return input.version === HEADLESS_CONTRACT_VERSION &&
    (input.operation === "host.describe" ||
      ("workspaceId" in input.input && input.input.workspaceId === workspaceId &&
        ((!enablePlanReview && isAuthoring(input)) || (!enablePlanReview && enableConversation && input.operation === headless.HEADLESS_APPROVED_TURN_OPERATION) ||
          allowedReads.some(operation => operation === input.operation))));
  };
  const forward = createForwarder({address, authoringAddress, conversationAddress, presentationAddress,
    questionAddress, questionWorkspaceId: workspaceId, imageTaskControlAddress, allowImageActions: enablePlanReview && enableImageActions,
    allowWorkspaceActions: enablePlanReview && enableWorkspaceActions,
    planReviewAddress, planStepAddress, modelTaskControlAddress, localFilePreviewAddress, providerFilePreviewAddress, agent, authorization: `Bearer ${credential}`,
    allowLocalFileSave: enablePlanReview, allowProviderFileSave: enablePlanReview, allowLocalDatasetPreparation: enablePlanReview, allowDatasetResultSave: enablePlanReview, allowContextPackGeneration: enablePlanReview, allowContextRagGeneration: enablePlanReview, allowContextResultSave: enablePlanReview, allowContextQuery: enablePlanReview, allowModelDownload: enablePlanReview, allowModelReferenceSave: enablePlanReview, allowModelTraining: enablePlanReview, allowModelTrainingSave: enablePlanReview, allowAssetPlanChanges: enablePlanReview, allowAssetDraftChanges: enablePlanReview, allowAssetDraftTransitions: enablePlanReview, allowSystemDesignChanges: enablePlanReview, allowSystemBuilds: enablePlanReview, allowSystemTests: enablePlanReview, allowSystemReleases: enablePlanReview, allowSystemOperations: enablePlanReview, enableAuthoring: !enablePlanReview && enableAuthoring,
    enableConversation: !enablePlanReview && enableConversation, enablePresentation: !enablePlanReview && enableConsent,
    // Require the independent client capability as well as the server's current
    // actor policy. Default Managed readers keep their previous closed shape.
    allowApprovedSessionIds: !enablePlanReview && enableConversation,
    headers, presentationHeaders, managedSemanticApply: true});
  const managedForward = async (input: ForwardRequest, signal?: AbortSignal): Promise<ForwardResult> => {
    // Select the family from an own passive tag. Capture the image request before
    // the outer workspace guard so an active/mutable caller cannot choose one
    // tenant for admission and another for the actual fixed HTTPS dispatch.
    if (!input || typeof input !== "object" || types.isProxy(input)) return {ok:false,code:"headless.invalid-request"};
    const tag = Object.getOwnPropertyDescriptor(input,"operation");
    if (!tag?.enumerable || !("value" in tag)) return {ok:false,code:"headless.invalid-request"};
    if (tag.value === "workspaces.status") {
      const parsed = captureWorkspaceStatusRequest(input);
      if (!parsed.ok) return parsed;
      input = parsed.request;
    }
    if (tag.value === "models.cancel-image" || headless.isHeadlessImageReadOperation(tag.value)) {
      try {
        const captured = originalModelData.captureOriginalModelData(input);
        if (!("input" in captured) || !("hostIncarnationId" in captured.input)) return {ok:false,code:"headless.invalid-request"};
        const parsed = tag.value === "models.cancel-image" ? headless.readHeadlessImageActionRequest(captured,captured.input.hostIncarnationId) :
          headless.readHeadlessImageReadRequest(captured,captured.input.hostIncarnationId);
        if (!parsed.ok) return parsed;
        input = parsed.request;
      } catch {return {ok:false,code:"headless.invalid-request"};}
    }
    if(tag.value==="plan.run-step"){
      const parsed=capturePlanStepRequest(input,enablePlanReview&&enableImageActions,enablePlanReview&&enableWorkspaceActions);
      if(!parsed.ok)return parsed;
      input=parsed.request;
    }
    if (input.operation === "context.preview-query") {
      const copied = headless.readHeadlessContextQueryPreviewRequest(input, input.input.hostIncarnationId);
      if (!copied.ok) return {ok: false, code: "headless.invalid-request"};
      input = copied.request;
    }
    if (!guard(input)) return {ok: false, code: "headless.forbidden"};
    const result = await forward(input, signal);
    if (!result.ok) return result;
    const serialized = JSON.stringify(result);
    if (serialized.includes(credential) || serialized.toLowerCase().includes(presentationSession))
      return input.operation === "plan.run-step" || input.operation === "systems.cancel-test" || isAuthoring(input) && input.operation !== "systems.preview-edits"
        ? unknownWrite : unavailable;
    if (input.version === headless.UI_CONTROL_VERSION) return managedWindow.readManagedWindowResult(result, input);
    if (resultHasOperation(result, "host.describe")) {
      const described = resultValue["host.describe"].safeParse(result.value);
      if (!described.success || described.data.workspaces.some(id => id !== workspaceId) ||
          described.data.operations.some(operation => !allowedReads.some(allowed => allowed === operation)))
        return unavailable;
      if (!(enablePlanReview && enableImageActions) && described.data.imageOperations !== undefined) {
        const {imageOperations: _images, ...ordinary} = described.data;
        return {ok:true,operation:"host.describe",value:ordinary};
      }
    }
    return result;
  };
  return Object.freeze(Object.assign(managedForward, {questions: forward.questions}));
}

function resultHasOperation(result: ForwardResult, operation: HeadlessReadRequest["operation"]): result is ReadResult & { ok: true } {
  return result.ok && "operation" in result && result.operation === operation;
}

export function createHeadlessMcpReadForwarder(endpoint: unknown, fingerprint: unknown, credential: unknown,
  enableAuthoring = false, enableConversation = false, enablePresentation = false, enablePlanReview = false, enableModelTaskControl = false,
  enableImageActions = false, enableWorkspaceActions = false) {
  if (!isDesktopHeadlessEndpoint(endpoint) || !isDesktopHeadlessFingerprint(fingerprint) || typeof credential !== "string" ||
      credential.length !== 43 || !/^[A-Za-z0-9_-]{43}$/.test(credential)) return undefined;
  // Build fixed paths locally. The pinned Agent attaches HTTP only to
  // the exact verified TLS socket; no proxy or redirect changes the target.
  const address = new URL("/aisb-headless/v1/read", endpoint);
  const questionAddress = !enablePlanReview ? new URL(headless.HEADLESS_USER_INPUT_AGENT_PATH, endpoint) : undefined;
  const authoringAddress = new URL("/aisb-headless/v1/author", endpoint);
  const conversationAddress = new URL(headless.HEADLESS_APPROVED_TURN_PATH, endpoint);
  const presentationAddress = new URL(headless.HEADLESS_WINDOW_CONTROL_PATH, endpoint);
  const planReviewAddress = enablePlanReview ? new URL(headless.HEADLESS_PLAN_REVIEW_PATH, endpoint) : undefined;
  const planStepAddress = enablePlanReview ? new URL(headless.HEADLESS_PLAN_STEP_PATH, endpoint) : undefined;
  const modelTaskControlAddress = enablePlanReview && enableModelTaskControl ? new URL(headless.HEADLESS_MODEL_TASK_CONTROL_PATH, endpoint) : undefined;
  const imageTaskControlAddress=enablePlanReview&&enableImageActions?new URL(headless.HEADLESS_IMAGE_TASK_CONTROL_PATH,endpoint):undefined;
  const localFilePreviewAddress = enablePlanReview ? new URL(headless.HEADLESS_LOCAL_FILE_PREVIEW_PATH, endpoint) : undefined;
  const providerFilePreviewAddress = enablePlanReview ? new URL(headless.HEADLESS_PROVIDER_FILE_PREVIEW_PATH, endpoint) : undefined;
  const agent = loopback.createDesktopPinnedLoopbackAgent(endpoint, fingerprint);
  const authorization = `Bearer ${credential}`;
  return createForwarder({address, authoringAddress, conversationAddress, presentationAddress, planReviewAddress, planStepAddress, modelTaskControlAddress,
    questionAddress,imageTaskControlAddress,allowImageActions:enablePlanReview&&enableImageActions,
    allowWorkspaceActions: enablePlanReview && enableWorkspaceActions,
    localFilePreviewAddress, providerFilePreviewAddress,
    agent, authorization, allowLocalFileSave: enablePlanReview, allowProviderFileSave: enablePlanReview, allowLocalDatasetPreparation: enablePlanReview, allowDatasetResultSave: enablePlanReview, allowContextPackGeneration: enablePlanReview, allowContextRagGeneration: enablePlanReview, allowContextResultSave: enablePlanReview, allowContextQuery: enablePlanReview, allowModelDownload: enablePlanReview, allowModelReferenceSave: enablePlanReview, allowModelTraining: enablePlanReview, allowModelTrainingSave: enablePlanReview, allowAssetPlanChanges: enablePlanReview, allowAssetDraftChanges: enablePlanReview, allowAssetDraftTransitions: enablePlanReview, allowSystemDesignChanges: enablePlanReview, allowSystemBuilds: enablePlanReview, allowSystemTests: enablePlanReview, allowSystemReleases: enablePlanReview, allowSystemOperations: enablePlanReview, enableAuthoring: !enablePlanReview && enableAuthoring,
    enableConversation: !enablePlanReview && enableConversation, enablePresentation: !enablePlanReview && enablePresentation,
    allowApprovedSessionIds: true});
}

function createForwarder(options: {
  address: URL; authoringAddress: URL; conversationAddress: URL; presentationAddress: URL;
  questionAddress?: URL;
  questionWorkspaceId?: string;
  planReviewAddress?: URL;
  planStepAddress?: URL;
  modelTaskControlAddress?: URL;
  imageTaskControlAddress?:URL;
  allowImageActions?:boolean;
  allowWorkspaceActions?: boolean;
  localFilePreviewAddress?: URL;
  providerFilePreviewAddress?: URL;
  allowLocalFileSave?: boolean;
  allowProviderFileSave?: boolean;
  allowLocalDatasetPreparation?: boolean;
  allowDatasetResultSave?: boolean;
  allowContextPackGeneration?: boolean;
  allowContextRagGeneration?: boolean;
  allowContextResultSave?: boolean;
  allowContextQuery?: boolean;
  allowModelDownload?: boolean;
  allowModelReferenceSave?: boolean;
  allowModelTraining?: boolean;
  allowModelTrainingSave?: boolean;
  allowAssetPlanChanges?: boolean;
  allowAssetDraftChanges?: boolean;
  readonly allowAssetDraftTransitions?: boolean;
  readonly allowSystemDesignChanges?: boolean;
    readonly allowSystemBuilds?: boolean; readonly allowSystemTests?: boolean; readonly allowSystemReleases?: boolean; readonly allowSystemOperations?: boolean;
  agent: Agent | undefined; authorization: string; headers?: Readonly<Record<string, string>>;
  presentationHeaders?: Readonly<Record<string, string>>;
  enableAuthoring: boolean; enableConversation: boolean; enablePresentation: boolean;
  allowApprovedSessionIds: boolean;
  managedSemanticApply?: boolean;
}) {
  const {address, authoringAddress, conversationAddress, presentationAddress,
    agent, authorization, headers, presentationHeaders, enableAuthoring, enableConversation, enablePresentation} = options;
  let active = 0;
  const forward = async (suppliedInput: ForwardRequest, signal?: AbortSignal): Promise<ForwardResult> => {
    let capturedRead: HeadlessReadRequest | undefined;
    if (suppliedInput.operation === "workspaces.status") {
      const parsed = captureWorkspaceStatusRequest(suppliedInput);
      if (!parsed.ok) return parsed;
      capturedRead = parsed.request;
    } else if (suppliedInput.operation === "workflows.list" ||
        suppliedInput.operation === "workflows.prepare" || suppliedInput.operation === "conversation-tasks.read") {
      try {
        const copied = headless.parseHeadlessReadRequest(suppliedInput, suppliedInput.input.hostIncarnationId);
        if (!copied.ok) return copied;
        if (copied.request.operation === "workflows.prepare") Object.freeze(copied.request.input.source);
        Object.freeze(copied.request.input); Object.freeze(copied.request);
        capturedRead = copied.request;
      } catch {return unavailable;}
    }
    let copiedInput = capturedRead ?? suppliedInput;
    if (copiedInput.operation === "systems.test-task" || copiedInput.operation === "systems.cancel-test") {
      const reading = copiedInput.operation === "systems.test-task";
      if (!options.planStepAddress || options.allowSystemTests !== true) return {ok: false, code: "headless.forbidden"};
      const parsed = reading ? headless.readHeadlessSystemTestTaskRequest(copiedInput, copiedInput.input.hostIncarnationId) :
        headless.readHeadlessSystemTestCancellationRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!parsed.ok) return parsed;
      if (active >= MAX_ACTIVE || signal?.aborted) return unavailable;
      active++;
      try {
        const {status, raw} = await sendRead(options.planStepAddress, agent, authorization, parsed.request, signal, headers);
        const result = headless.readHeadlessSystemTestTaskResult(raw, parsed.request);
        if (status === 200 && result.ok && !signal?.aborted && !JSON.stringify(result).includes(authorization.slice("Bearer ".length))) return result;
        if (!result.ok && ((status === 400 && (result.code === "headless.invalid-request" || result.code === "headless.unsupported-operation")) ||
            (status === 409 && result.code === "headless.host-changed") || reading && status === 403 && result.code === "headless.forbidden")) return result;
        return reading ? unavailable : unknownWrite;
      } catch {return reading ? unavailable : unknownWrite;}
      finally {active--;}
    }
    if (copiedInput.operation === "systems.cancel-build") {
      if (!options.planStepAddress || options.allowSystemBuilds !== true) return {ok: false, code: "headless.forbidden"};
      const parsed = headless.readHeadlessSystemBuildCancellationRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!parsed.ok) return parsed;
      if (active >= MAX_ACTIVE || signal?.aborted) return unavailable;
      active++;
      try {
        const {status, raw} = await sendRead(options.planStepAddress, agent, authorization, parsed.request, signal, headers);
        const result = headless.readHeadlessSystemBuildCancellationResult(raw, parsed.request.input);
        if (status === 200 && result.ok && !signal?.aborted) return result;
        if (!result.ok && ((status === 400 && (result.code === "headless.invalid-request" || result.code === "headless.unsupported-operation")) ||
            (status === 409 && result.code === "headless.host-changed"))) return result;
        return unknownWrite;
      } catch {return unknownWrite;}
      finally {active--;}
    }
    if (copiedInput.operation === "models.cancel-download" || copiedInput.operation === "models.cancel-training") {
      if (!options.modelTaskControlAddress) return {ok: false, code: "headless.forbidden"};
      const training = copiedInput.operation === "models.cancel-training";
      if (training && options.allowModelTraining !== true) return {ok: false, code: "headless.forbidden"};
      const parsed = training ? headless.readHeadlessTrainingCancellationRequest(copiedInput, copiedInput.input.hostIncarnationId)
        : headless.readHeadlessModelTaskCancellationRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!parsed.ok) return parsed;
      if (active >= MAX_ACTIVE || signal?.aborted) return unavailable;
      active++;
      try {
        const {status, raw} = await sendRead(options.modelTaskControlAddress, agent, authorization, parsed.request, signal, headers);
        const result = training ? headless.readHeadlessTrainingCancellationResult(raw, parsed.request.input)
          : headless.readHeadlessModelTaskCancellationResult(raw, parsed.request.input);
        if (status === 200 && result.ok && !signal?.aborted) return result;
        if (!result.ok && ((status === 400 && (result.code === "headless.invalid-request" || result.code === "headless.unsupported-operation")) ||
            (status === 409 && result.code === "headless.host-changed"))) return result;
        return unknownWrite;
      } catch {return unknownWrite;}
      finally {active--;}
    }
    // Both Desktop and Managed callers must lose their mutable request reference
    // before transport awaits. Correlate only against this exact dispatched copy.
    if (copiedInput.operation === "systems.read-lifecycle" || copiedInput.operation === "systems.prepare-operation") {
      const parsed = headless.readHeadlessSystemOperationReadRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!parsed.ok) return parsed;
      Object.freeze(parsed.request.input); Object.freeze(parsed.request); copiedInput = parsed.request;
    }
    if ((copiedInput.operation === "systems.prepare-release" || copiedInput.operation === "systems.compare-releases")) {
      const parsed = headless.readHeadlessSystemReleaseReadRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!parsed.ok) return parsed;
      Object.freeze(parsed.request.input); Object.freeze(parsed.request); copiedInput = parsed.request;
    }
    if (copiedInput.operation === "systems.prepare-build") {
      const parsed = headless.readHeadlessSystemBuildPreparationRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!parsed.ok) return parsed;
      Object.freeze(parsed.request.input); Object.freeze(parsed.request); copiedInput = parsed.request;
    }
    if (copiedInput.operation === "systems.prepare-design-change") {
      const parsed = headless.readHeadlessSystemDesignPreparationRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!parsed.ok) return parsed;
      const freeze = (value: unknown): void => {if (value && typeof value === "object") {for (const item of Object.values(value)) freeze(item); Object.freeze(value);}};
      freeze(parsed.request); copiedInput = parsed.request;
    }
    if (copiedInput.operation === "systems.lifecycle-inputs") {
      const parsed = headless.readHeadlessSystemLifecycleInputsRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!parsed.ok) return parsed;
      Object.freeze(parsed.request.input.selection); Object.freeze(parsed.request.input); Object.freeze(parsed.request);
      copiedInput = parsed.request;
    }
    if (copiedInput.operation === "models.review-training") {
      const copied = headless.readHeadlessTrainingCompletionRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!copied.ok) return copied;
      copiedInput = copied.request;
    }
    if (copiedInput.operation === "models.training-task") {
      const copied = headless.readHeadlessTrainingTaskReadRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!copied.ok) return copied;
      copiedInput = copied.request;
    }
    if (copiedInput.operation === "models.task") {
      const copied = headless.readHeadlessModelTaskRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!copied.ok) return copied;
      copiedInput = copied.request;
    }
    if (copiedInput.operation === "models.review-download") {
      const copied = headless.readHeadlessModelDownloadReviewRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!copied.ok) return copied;
      copiedInput = copied.request;
    }
    if (copiedInput.operation === "models.preview-training-inputs") {
      const copied = headless.readHeadlessModelTrainingInputsRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!copied.ok) return copied;
      copiedInput = copied.request;
    }
    if (copiedInput.operation === "models.preview-source") {
      const copied = headless.readHeadlessModelSourcePreviewRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!copied.ok) return copied;
      copiedInput = copied.request;
    }
    if (copiedInput.operation === headless.HEADLESS_ASSET_TRUST_OPERATION) {
      const parsed = headless.readHeadlessAssetTrustRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!parsed.ok) return parsed;
      const freeze = (value: unknown): void => {if (value && typeof value === "object") {for (const item of Object.values(value)) freeze(item); Object.freeze(value);}};
      freeze(parsed.request); copiedInput = parsed.request;
    }
    if (copiedInput.operation === "assets.draft-inputs" || copiedInput.operation === "assets.prepare-draft-change" || copiedInput.operation === "assets.prepare-draft-transition") {
      const parsed = headless.readHeadlessAssetDraftReadRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!parsed.ok) return parsed;
      const freeze = (value: unknown): void => {if (value && typeof value === "object") {for (const item of Object.values(value)) freeze(item); Object.freeze(value);}};
      freeze(parsed.request); copiedInput = parsed.request;
    }
    if (copiedInput.operation === "assets.plan-inputs" || copiedInput.operation === "assets.prepare-plan-change") {
      const parsed = headless.readHeadlessAssetPlanningReadRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!parsed.ok) return parsed;
      const freeze = (value: unknown): void => {if (value && typeof value === "object") {for (const item of Object.values(value)) freeze(item); Object.freeze(value);}};
      freeze(parsed.request); copiedInput = parsed.request;
    }
    if (copiedInput.operation === headless.HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION) {
      const parsed = headless.readHeadlessAssetCompositionPreviewRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!parsed.ok) return parsed;
      const freeze = (value: unknown): void => {if (value && typeof value === "object") {for (const item of Object.values(value)) freeze(item); Object.freeze(value);}};
      freeze(parsed.request); copiedInput = parsed.request;
    }
    if (copiedInput.operation === "assets.list" || copiedInput.operation === "assets.read") {
      const copied = headless.readHeadlessAssetMetadataRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!copied.ok) return copied;
      if (copied.request.operation === "assets.read") Object.freeze(copied.request.input.definitionRef);
      Object.freeze(copied.request.input); Object.freeze(copied.request);
      copiedInput = copied.request;
    }
    if (copiedInput.operation === "models.inventory" || copiedInput.operation === "models.record") {
      const copied = headless.readHeadlessModelMetadataRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!copied.ok) return copied;
      copiedInput = copied.request;
    }
    if (copiedInput.operation === "context.preview-query") {
      const copied = headless.readHeadlessContextQueryPreviewRequest(copiedInput, copiedInput.input.hostIncarnationId);
      if (!copied.ok) return {ok: false, code: "headless.invalid-request"};
      copiedInput = copied.request;
    }
    const input = copiedInput;
    if (input.operation === "app.settings-readiness" || input.operation === "settings.readiness")
      return {ok: false, code: "headless.forbidden"};
    if (input.operation === "models.cancel-image" || headless.isHeadlessImageReadOperation(input.operation)) {
      if (!options.allowImageActions||!options.planReviewAddress||!options.imageTaskControlAddress)return {ok:false,code:"headless.forbidden"};
      const cancelling=input.operation==="models.cancel-image";
      let parsed:ReturnType<typeof headless.readHeadlessImageReadRequest>|ReturnType<typeof headless.readHeadlessImageActionRequest>;
      try {
        const captured=originalModelData.captureOriginalModelData(input);
        if (!("input" in captured)||!("hostIncarnationId" in captured.input))return {ok:false,code:"headless.invalid-request"};
        parsed=cancelling?headless.readHeadlessImageActionRequest(captured,captured.input.hostIncarnationId):
          headless.readHeadlessImageReadRequest(captured,captured.input.hostIncarnationId);
      }catch{return {ok:false,code:"headless.invalid-request"};}
      if (!parsed.ok)return parsed;
      if (active>=MAX_ACTIVE||signal?.aborted)return unavailable;
      active++;
      try {
        const {status,raw}=await sendRead(cancelling?options.imageTaskControlAddress:address,agent,authorization,parsed.request,signal,headers);
        const result=headless.readHeadlessImageActionResult(raw,parsed.request);
        if (status===200&&result.ok&&!signal?.aborted&&!JSON.stringify(result).includes(authorization.slice("Bearer ".length)))return result;
        if (!result.ok&&((status===400&&result.code==="headless.invalid-request")||status===409&&(result.code==="headless.host-changed"||result.code==="headless.stale")||
          !cancelling&&status===403&&result.code==="headless.forbidden"))return result;
        return cancelling?unknownWrite:unavailable;
      }catch{return cancelling?unknownWrite:unavailable;}finally{active--;}
    }
    if ((headless.isHeadlessSystemOperationReadOperation(input.operation) || (input.operation === "systems.prepare-release" || input.operation === "systems.compare-releases") || input.operation === "systems.prepare-build" || input.operation === "systems.prepare-design-change" || input.operation === "systems.lifecycle-inputs" || headless.isHeadlessModelTaskReadOperation(input.operation) || input.operation === "models.preview-source" || input.operation === "models.preview-training-inputs" || headless.isHeadlessModelReadOperation(input.operation) || input.operation === headless.HEADLESS_ASSET_TRUST_OPERATION || input.operation === headless.HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION || headless.isHeadlessAssetDraftInputOperation(input.operation) || headless.isHeadlessAssetPlanInputOperation(input.operation) || headless.isHeadlessAssetReadOperation(input.operation) || headless.isHeadlessDataReadOperation(input.operation) || headless.isHeadlessContextReadOperation(input.operation) || input.operation === "context.task" || input.operation === "context.saved" || input.operation === "context.preview-query" || input.operation === "context.preview-rebuild") && !options.planReviewAddress) return {ok: false, code: "headless.forbidden"};
    if (input.operation === "data.prepare-local-file" || input.operation === "data.prepare-provider-file") {
      const provider = input.operation === "data.prepare-provider-file";
      const previewAddress = provider ? options.providerFilePreviewAddress : options.localFilePreviewAddress;
      if (!previewAddress) return { ok: false, code: "headless.forbidden" };
      const decoded = provider ? headless.readHeadlessProviderFileImportRequest(input, input.input.hostIncarnationId)
        : headless.readHeadlessLocalFileImportRequest(input, input.input.hostIncarnationId);
      if (!decoded.ok) return decoded;
      if (active >= MAX_ACTIVE || signal?.aborted) return unavailable;
      active++;
      try {
        const { status, raw } = await sendRead(previewAddress, agent, authorization, decoded.request, signal, headers);
        const result = provider ? headless.readHeadlessProviderFileImportResult(raw, decoded.request.input)
          : headless.readHeadlessLocalFileImportResult(raw, decoded.request.input);
        if (result.ok) {
          const expiry = "selectionExpiresAt" in result.value ? result.value.selectionExpiresAt : result.value.checkpointExpiresAt;
          return status === 200 && expiry > Date.now() &&
            !JSON.stringify(result).includes(authorization.slice("Bearer ".length)) ? result : unavailable;
        }
        if ((status === 403 && result.code === "headless.forbidden") ||
            (status === 400 && result.code === "headless.invalid-request") ||
            (status === 409 && (result.code === "headless.host-changed" ||
              result.code === "headless.source-not-ready" || result.code === "headless.stale"))) return result;
        return unavailable;
      } catch { return unavailable; }
      finally { active--; }
    }
    if (input.operation === "plan.run-step") {
      if (!options.planStepAddress) return { ok: false, code: "headless.forbidden" };
      const accepted = capturePlanStepRequest(input, options.allowImageActions === true, options.allowWorkspaceActions === true);
      if (!accepted.ok) return accepted;
      if (active >= MAX_ACTIVE || signal?.aborted) return unavailable;
      active++;
      try {
        const deadline = accepted.request.input.workspaceAction === true && options.managedSemanticApply === true
          ? MANAGED_SEMANTIC_APPLY_DEADLINE_MS : headless.HEADLESS_PLAN_STEP_RESPONSE_TIMEOUT_MS + DEADLINE_MS;
        const { status, raw } = await sendRead(options.planStepAddress, agent, authorization, accepted.request, signal, headers,
          deadline);
        const result = headless.readHeadlessPlanStepResult(raw, accepted.request.input,
          { allowLocalFileSave: options.allowLocalFileSave === true, allowProviderFileSave: options.allowProviderFileSave === true,
            allowLocalDatasetPreparation: options.allowLocalDatasetPreparation === true,
            allowDatasetResultSave: options.allowDatasetResultSave === true, allowContextPackGeneration: options.allowContextPackGeneration === true,
            allowContextRagGeneration: options.allowContextRagGeneration === true,
            allowContextResultSave: options.allowContextResultSave === true, allowContextQuery: options.allowContextQuery === true,
            allowModelDownload: options.allowModelDownload === true, allowModelReferenceSave: options.allowModelReferenceSave === true, allowModelTraining: options.allowModelTraining === true, allowModelTrainingSave: options.allowModelTrainingSave === true,
            allowModelImageGeneration:options.allowImageActions===true,allowModelImageImport:options.allowImageActions===true,
            allowAssetPlanChanges: options.allowAssetPlanChanges === true, allowAssetDraftChanges: options.allowAssetDraftChanges === true, allowAssetDraftTransitions: options.allowAssetDraftTransitions === true, allowSystemDesignChanges: options.allowSystemDesignChanges === true, allowSystemBuilds: options.allowSystemBuilds === true, allowSystemTests: options.allowSystemTests === true, allowSystemReleases: options.allowSystemReleases === true, allowSystemOperations: options.allowSystemOperations === true,
            allowWorkspaceActions: options.allowWorkspaceActions === true });
        if (status === 200 && result.ok)
          return result.value.expiresAt > Date.now() ? result : unknownWrite;
        if (status === 503 && !result.ok && result.code === "headless.not-started") return result;
        // The host can withhold a reply after it has saved the step. Only
        // unambiguous request or host validation errors are safe to report.
        if (!result.ok && ((status === 400 && result.code === "headless.invalid-request") ||
            (status === 409 && result.code === "headless.host-changed"))) return result;
        return unknownWrite;
      } catch { return unknownWrite; }
      finally { active--; }
    }
    if (isPlanReview(input)) {
      if (!options.planReviewAddress) return { ok: false, code: "headless.forbidden" };
      if (!options.allowLocalFileSave && input.operation === "plan.submit" &&
          input.proposal.requests.some(step => step.operation === "data.save-local-source"))
        return { ok: false, code: "headless.forbidden" };
      if (!options.allowProviderFileSave && input.operation === "plan.submit" &&
          input.proposal.requests.some(step => step.operation === "data.save-provider-source"))
        return { ok: false, code: "headless.forbidden" };
      if (!options.allowLocalDatasetPreparation && input.operation === "plan.submit" &&
          input.proposal.requests.some(step => step.operation === "data.prepare-local-dataset"))
        return {ok: false, code: "headless.forbidden"};
      if (!options.allowContextPackGeneration && input.operation === "plan.submit" &&
          input.proposal.requests.some(step => step.operation === "context.generate-pack"))
        return {ok: false, code: "headless.forbidden"};
      if (!options.allowContextRagGeneration && input.operation === "plan.submit" &&
          input.proposal.requests.some(step => step.operation === "context.generate-rag"))
        return {ok: false, code: "headless.forbidden"};
      if (!options.allowContextQuery && input.operation === "plan.submit" &&
          input.proposal.requests.some(step => step.operation === "context.query"))
        return {ok: false, code: "headless.forbidden"};
      if (!options.allowContextResultSave && input.operation === "plan.submit" &&
          input.proposal.requests.some(step => step.operation === "context.save-result"))
        return {ok: false, code: "headless.forbidden"};
      if (input.operation === "plan.submit" && input.proposal.requests.some(step =>
          step.operation === "workspaces.apply-action" && options.allowWorkspaceActions !== true ||
          step.operation === "systems.test-build" && options.allowSystemTests !== true ||
          step.operation === "systems.approve-release" && options.allowSystemReleases !== true ||
          step.operation === "systems.invoke-lifecycle" && options.allowSystemOperations !== true ||
          step.operation === "systems.request-build" && options.allowSystemBuilds !== true ||
          step.operation === "systems.apply-edits" && options.allowSystemDesignChanges !== true ||
          step.operation === "assets.transition-draft" && options.allowAssetDraftTransitions !== true ||
          step.operation === "assets.change-draft" && options.allowAssetDraftChanges !== true ||
          step.operation === "assets.change-plan" && options.allowAssetPlanChanges !== true ||
          step.operation === "models.download" && options.allowModelDownload !== true ||
          step.operation === "models.save-download" && options.allowModelReferenceSave !== true ||
          step.operation === "models.train" && options.allowModelTraining !== true ||
          (step.operation==="models.generate-image"||step.operation==="models.import-images")&&options.allowImageActions!==true ||
          step.operation === "models.save-training" && options.allowModelTrainingSave !== true))
        return {ok: false, code: "headless.forbidden"};
      if (!options.allowDatasetResultSave && input.operation === "plan.submit" &&
          input.proposal.requests.some(step => step.operation === "data.save-prepared-dataset"))
        return {ok: false, code: "headless.forbidden"};
      if (active >= MAX_ACTIVE || signal?.aborted) return unavailable;
      active++;
      try {
        const fields = input.operation === "plan.submit"
          ? { ...input.target, steps: input.proposal.preview.steps.map(({ operation, input }) => ({ operation, ...input })) }
          : input.target;
        const { status, raw } = await sendRead(options.planReviewAddress, agent, authorization,
          { version: input.version, operation: input.operation, input: fields }, signal, headers,
          DEADLINE_MS, headless.HEADLESS_PLAN_REVIEW_MAX_REQUEST_BYTES);
        const result = headless.readHeadlessPlanReviewAgentResult(raw, input.target.fingerprint,
          input.operation === "plan.submit" ? input.proposal.requests.length : undefined);
        if (status === 200 && result.ok)
          return result.value.expiresAt <= Date.now() ? { ok: false, code: "headless.plan-expired" } : result;
        return !result.ok && status >= 400 && status < 600 ? result : unavailable;
      } catch { return unavailable; }
      finally { active--; }
    }
    if (input.version === headless.UI_CONTROL_VERSION) {
      if (!enablePresentation) return { ok: false, code: "headless.forbidden" };
      if (!headless.readHeadlessWindowRequest(input) || active >= MAX_ACTIVE || signal?.aborted) return unavailable;
      active++;
      try {
        const { status, raw } = await sendRead(presentationAddress, agent, authorization, input, signal, presentationHeaders);
        const result = headless.readHeadlessWindowResult(raw);
        return (status === 200) === result.ok ? result : unavailable;
      } catch { return unavailable; }
      finally { active--; }
    }
    const author = isAuthoring(input);
    const converse = input.operation === headless.HEADLESS_APPROVED_TURN_OPERATION;
    if ((author && !enableAuthoring) || (converse && !enableConversation)) return { ok: false, code: "headless.forbidden" };
    if (input.operation === "plan.capabilities" && input.input.includeWorkspaceActions === true && options.allowWorkspaceActions !== true)
      return {ok: false, code: "headless.forbidden"};
    if (active >= MAX_ACTIVE || signal?.aborted) return unavailable;
    active++;
    try {
      // Managed semantic/design/build preparation rechecks saved dependencies.
      // Let the server's existing 12-second policy decide; ordinary and
      // Desktop reads keep their original five-second transport deadline.
      const deadlineMs = options.managedSemanticApply &&
        (input.operation === "systems.apply-edits" || input.operation === "systems.prepare-design-change" || input.operation === "systems.prepare-build")
        ? MANAGED_SEMANTIC_APPLY_DEADLINE_MS : DEADLINE_MS;
      const { status, raw } = await sendRead(converse ? conversationAddress : author ? authoringAddress : address,
        agent, authorization, input, signal, headers, deadlineMs);
      if (converse) {
        const result = headless.readHeadlessApprovedTurnResult(raw);
        if (status === 200 && result.ok) return result;
        // A 403 can also suppress the response to work already accepted.
        // Only definite pre-dispatch validation and reservation errors are final.
        if (!result.ok && (
          (status === 400 && (result.code === "headless.invalid-request" || result.code === "headless.unsupported-version")) ||
          (status === 409 && (result.code === "headless.host-changed" || result.code === "headless.idempotency-conflict")) ||
          (status === 410 && result.code === "headless.idempotency-expired")
        )) return result;
        return unknownTurn;
      }
      if (author) {
        const result = headless.readHeadlessAuthoringWireResult(raw);
        // The host deliberately uses the same 403 before admission and when
        // it must suppress a reply after a committed write. The client cannot
        // safely infer which happened or retry with a different key.
        if (status === 403 && input.operation !== "systems.preview-edits") return unknownWrite;
        if (!result.ok && status >= 400 && status < 500 && result.code !== "headless.unavailable") return result;
        if (status === 200 && result.ok &&
            (input.operation === "systems.preview-edits" ? result.value.kind === "preview" : result.value.kind !== "preview")) {
          if (result.value.kind !== "preview" && (input.operation === "systems.apply-edits" || input.operation === "systems.rename") &&
              result.value.reference.systemId !== input.input.systemId) return unknownWrite;
          return result;
        }
        return input.operation === "systems.preview-edits" ? unavailable : unknownWrite;
      }
      if (status >= 400 && status < 600) {
        const error = resultError.safeParse(raw);
        return error.success ? error.data : unavailable;
      }
      if (status !== 200) return unavailable;
      const expected = z.strictObject({ ok: z.literal(true), operation: z.literal(input.operation), value: resultValue[input.operation] });
      const parsed = expected.safeParse(raw);
      if (!parsed.success) return unavailable;
      if (input.operation === "models.task") {
        if (signal?.aborted) return unavailable;
        const value = headless.readHeadlessModelTaskValue(parsed.data.value, input.input);
        return value ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (input.operation === "models.review-training") {
        if (signal?.aborted) return unavailable;
        return headless.readHeadlessTrainingCompletionResult(parsed.data, input.input);
      }
      if (input.operation === "models.training-task") {
        if (signal?.aborted) return unavailable;
        return headless.readHeadlessTrainingTaskReadResult(parsed.data, input.input);
      }
      if (input.operation === "models.review-download") {
        if (signal?.aborted) return unavailable;
        return headless.readHeadlessModelDownloadReviewResult(parsed.data, input.input);
      }
      if (input.operation === "models.preview-training-inputs") {
        if (signal?.aborted) return unavailable;
        return headless.readHeadlessModelTrainingInputsResult(parsed.data, input.input);
      }
      if (input.operation === "models.preview-source") {
        if (signal?.aborted) return unavailable;
        const value = headless.readHeadlessModelSourcePreviewValue(parsed.data.value, input.input);
        const digest = value ? "sha256:" + createHash("sha256").update(JSON.stringify(value.source), "utf8").digest("hex") : undefined;
        return value && value.manifestDigest === digest ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (headless.isHeadlessSystemOperationReadOperation(input.operation)) {
        if (signal?.aborted) return unavailable;
        return headless.readHeadlessSystemOperationReadReply(parsed.data, input as HeadlessSystemOperationReadRequest);
      }
      if ((input.operation === "systems.prepare-release" || input.operation === "systems.compare-releases")) {
        if (signal?.aborted) return unavailable;
        return headless.readHeadlessSystemReleaseReadReply(parsed.data, input);
      }
      if (input.operation === "systems.prepare-build") {
        if (signal?.aborted) return unavailable;
        return headless.readHeadlessSystemBuildPreparationReply(parsed.data, input);
      }
      if (input.operation === "systems.prepare-design-change") {
        if (signal?.aborted) return unavailable;
        return headless.readHeadlessSystemDesignPreparationReply(parsed.data, input);
      }
      if (input.operation === "systems.lifecycle-inputs") {
        if (signal?.aborted) return unavailable;
        return headless.readHeadlessSystemLifecycleInputsReply(parsed.data, input);
      }
      if (input.operation === headless.HEADLESS_ASSET_TRUST_OPERATION) {
        if (signal?.aborted) return unavailable;
        try {return {ok: true, operation: input.operation, value: headless.readHeadlessAssetTrustValue(parsed.data.value, input)};}
        catch {return unavailable;}
      }
      if (input.operation === "assets.draft-inputs") {
        if (signal?.aborted) return unavailable;
        try {return {ok: true, operation: input.operation, value: headless.readHeadlessAssetDraftInputs(parsed.data.value, input)};}
        catch {return unavailable;}
      }
      if (input.operation === "assets.prepare-draft-transition") {
        if (signal?.aborted) return unavailable;
        try {return {ok: true, operation: input.operation, value: headless.readHeadlessPreparedAssetDraftTransition(parsed.data.value, input)};}
        catch {return unavailable;}
      }
      if (input.operation === "assets.prepare-draft-change") {
        if (signal?.aborted) return unavailable;
        try {return {ok: true, operation: input.operation, value: headless.readHeadlessPreparedAssetDraftChange(parsed.data.value, input)};}
        catch {return unavailable;}
      }
      if (input.operation === "assets.plan-inputs") {
        if (signal?.aborted) return unavailable;
        try {return {ok: true, operation: input.operation, value: headless.readHeadlessAssetPlanInputs(parsed.data.value, input)};}
        catch {return unavailable;}
      }
      if (input.operation === "assets.prepare-plan-change") {
        if (signal?.aborted) return unavailable;
        try {return {ok: true, operation: input.operation, value: headless.readHeadlessPreparedAssetPlanChange(parsed.data.value, input)};}
        catch {return unavailable;}
      }
      if (input.operation === "assets.preview-composition") {
        if (signal?.aborted) return unavailable;
        const value = headless.readHeadlessAssetCompositionPreview(parsed.data.value, input);
        return value ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (input.operation === "assets.list") {
        if (signal?.aborted) return unavailable;
        const value = headless.readHeadlessAssetInventory(parsed.data.value, input.input);
        return value ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (input.operation === "assets.read") {
        if (signal?.aborted) return unavailable;
        const value = headless.readHeadlessAssetRecord(parsed.data.value, input.input);
        return value ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (input.operation === "models.inventory") {
        const value = headless.readHeadlessModelInventory(parsed.data.value, input.input);
        return value ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (input.operation === "models.record") {
        const value = headless.readHeadlessModelRecord(parsed.data.value, input.input);
        return value ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (input.operation === "context.preview-query") {
        const expected = "sha256:" + createHash("sha256").update(input.input.query, "utf8").digest("hex");
        const value = headless.readHeadlessContextQueryPreviewValue(parsed.data.value, input.input, expected);
        return value ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (input.operation === "context.preview-rebuild") {
        const value = headless.readHeadlessContextRebuildValue(parsed.data.value, input.input);
        return value ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (input.operation === "context.saved") {
        const value = headless.readHeadlessContextSavedValue(parsed.data.value, input.input.workspaceId, input.input.contextId);
        return value ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (input.operation === "context.task") {
        const value = headless.readHeadlessContextTaskValue(parsed.data.value, input.input.selection);
        return value ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (input.operation === "context.models") {
        const value = headless.readHeadlessContextModels(parsed.data.value, input.input.workspaceId);
        return value ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (input.operation === "context.preview-generation") {
        const value = headless.readHeadlessContextPreview(parsed.data.value, input.input);
        return value ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (input.operation === "data.preview-dataset-preparation") {
        const value = headless.readHeadlessDatasetPreparationPreview(parsed.data.value, input.input);
        return value ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (input.operation === "data.dataset-task-review") {
        const value = headless.readHeadlessDatasetTaskReviewValue(parsed.data.value, input.input.selection);
        return value ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (input.operation === "data.dataset-task-status") {
        const value = headless.readHeadlessDatasetTaskStatusValue(parsed.data.value, input.input.selection);
        return value ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (input.operation === "data.dataset-versions") {
        const value = headless.readHeadlessDatasetVersionBatch(parsed.data.value, input.input);
        return value ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (input.operation === "data.compare-dataset-versions") {
        const value = headless.readHeadlessDatasetComparison(parsed.data.value, input.input);
        return value ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (input.operation === "systems.read" &&
          (!parsed.data.value || typeof parsed.data.value !== "object" || !("systemId" in parsed.data.value) ||
            parsed.data.value.systemId !== input.input.systemId)) return unavailable;
      if (input.operation === "workspaces.status") {
        const value = headless.readHeadlessWorkspaceStatusValue(parsed.data.value, input.input);
        return value ? {ok: true, operation: input.operation, value} : unavailable;
      }
      if (input.operation === "plan.capabilities") {
        const result = resultValue["plan.capabilities"].safeParse(parsed.data.value);
        if (!result.success || result.data.workspaceId !== input.input.workspaceId) return unavailable;
        if (result.data.workspaceActions && (options.allowWorkspaceActions !== true || input.input.includeWorkspaceActions !== true ||
            !workspaceReadContract.readHeadlessWorkspacePlanCapability(parsed.data, input.input.workspaceId))) return unavailable;
      }
      if (input.operation === "data.ingestion-status") {
        if (!headless.readHeadlessIngestionStatusValue(parsed.data.value, input.input.taskId)) return unavailable;
      }
      if (input.operation === "systems.snapshot") {
        const result = resultValue["systems.snapshot"].safeParse(parsed.data.value);
        if (!result.success || result.data.cursor.hostIncarnationId !== input.input.hostIncarnationId) return unavailable;
      }
      if (input.operation === "systems.changes") {
        const result = resultValue["systems.changes"].safeParse(parsed.data.value);
        if (!result.success) return unavailable;
        if (result.data.kind === "changes") {
          const { events, cursor: next, more } = result.data;
          const previous = input.input.cursor.sequence;
          if (next.hostIncarnationId !== input.input.hostIncarnationId || next.sequence !== previous + events.length ||
              events.some(({ sequence }, index) => sequence !== previous + index + 1) || (more && events.length === 0)) return unavailable;
        }
      }
      if (input.operation === "conversation-tasks.read") {
        const result = resultValue["conversation-tasks.read"].safeParse(parsed.data.value);
        if (!result.success || result.data.sessionId !== input.input.sessionId || result.data.turnId !== input.input.turnId) return unavailable;
      }
      if (input.operation === "workflows.list") {
        const result = resultValue["workflows.list"].safeParse(parsed.data.value);
        if (!result.success || result.data.some(row => row.source.kind !== input.input.sourceKind)) return unavailable;
      }
      if (input.operation === "workflows.prepare") {
        const result = resultValue["workflows.prepare"].safeParse(parsed.data.value);
        const target = input.input.source;
        if (!result.success || result.data.profile.profileId !== input.input.profileId) return unavailable;
        if (result.data.approvedSessionIds !== undefined &&
            (result.data.profile.profileId !== "builtin.workflow.conversation@1.0.0" || target.kind !== "reviewed-execution-plan"))
          return unavailable;
        const actual = result.data.profile.source;
        if (actual.sourceId !== target.sourceId || actual.kind !== target.kind ||
            (actual.kind === "approved-release" && target.kind === "approved-release" && actual.sourceDigest !== target.sourceDigest) ||
            (actual.kind === "reviewed-execution-plan" && target.kind === "reviewed-execution-plan" && actual.sourceRevision !== target.sourceRevision))
          return unavailable;
      }
      if (input.operation === "workflows.list" || input.operation === "workflows.prepare" || input.operation === "conversation-tasks.read")
        return headless.readHeadlessWorkflowReadResult(parsed.data, input, {allowApprovedSessionIds: options.allowApprovedSessionIds});
      return parsed.data;
    } catch {
      return converse ? unknownTurn : author && input.operation !== "systems.preview-edits" ? unknownWrite : unavailable;
    } finally {
      active--;
    }
  };
  // Same validated connection, credentials, TLS Agent, POST decoder and active
  // budget. A question creates no second network lane or plan-review permission.
  const questions: HeadlessQuestionForward | undefined = options.questionAddress ? async (raw, signal) => {
    const denied = {ok: false, code: "headless.unavailable"} as const;
    if (!questionBoundary.isPassiveHeadlessQuestionData(raw)) return denied;
    const input = headless.readHeadlessExternalUserInputRequest(raw);
    if (!input || active >= MAX_ACTIVE || signal?.aborted) return denied;
    const target = "workspaceId" in input.input ? input.input : input.input.action === "answer" ? input.input.answer.target : input.input.target;
    if (options.questionWorkspaceId !== undefined && target.workspaceId !== options.questionWorkspaceId) return {ok: false, code: "headless.forbidden"};
    active++;
    try {
      const {status, raw: body} = await sendRead(options.questionAddress!, agent, authorization, input, signal, headers);
      if (signal?.aborted || !questionBoundary.isPassiveHeadlessQuestionData(body)) return denied;
      const result = headless.readHeadlessExternalUserInputResult(body, input);
      if (!result || JSON.stringify(result).includes(authorization.slice("Bearer ".length))) return denied;
      if (status === 200 || !result.ok && [400, 403, 404, 409, 503].includes(status)) return result;
      return denied;
    } catch {return denied;} finally {active--;}
  } : undefined;
  return Object.freeze(Object.assign(forward, {questions}));
}

function isPlanReview(input: ForwardRequest): input is HeadlessPlanReviewForwardRequest {
  return input.operation === "plan.submit" || input.operation === "plan.status";
}

function isAuthoring(input: ForwardRequest): input is AuthoringRequest {
  return input.operation === "systems.preview-edits" || input.operation === "systems.apply-edits" ||
    input.operation === "systems.create" || input.operation === "systems.rename" || input.operation === "systems.clone";
}

function sendRead(address: URL, agent: Agent | undefined, authorization: string, input: unknown, signal?: AbortSignal,
  headers?: Readonly<Record<string, string>>, deadlineMs = DEADLINE_MS, maxRequestBytes = 8 * 1024) {
  const body = JSON.stringify(input);
  if (Buffer.byteLength(body) > maxRequestBytes) return Promise.reject(new Error("The local request is too large."));
  return new Promise<{ status: number; raw: unknown }>((resolve, reject) => {
    const client = request(address, {
      method: "POST",
      agent,
      signal,
      headers: { ...headers, Authorization: authorization, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) },
    }, (response) => {
      if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(response.headers["content-type"] ?? "") || response.headers["content-encoding"] ||
          response.statusCode === undefined || !response.headers["content-length"] ||
          !/^[1-9][0-9]{0,5}$/.test(response.headers["content-length"])) {
        client.destroy(new Error("Invalid connector response."));
        return;
      }
      const length = Number(response.headers["content-length"]);
      if (length > MAX_RESULT_BYTES) {
        client.destroy(new Error("Invalid connector response."));
        return;
      }
      const bytes = Buffer.allocUnsafe(length);
      let offset = 0;
      response.on("error", reject);
      response.on("data", (chunk: Buffer) => {
        if (offset + chunk.length > length) client.destroy(new Error("Invalid connector response."));
        else offset += chunk.copy(bytes, offset);
      });
      response.on("end", () => {
        if (offset !== length) { reject(new Error("Invalid connector response.")); return; }
        try {
          const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
          const raw: unknown = JSON.parse(text);
          if (JSON.stringify(raw) !== text) throw new Error("Invalid connector response.");
          resolve({ status: response.statusCode!, raw });
        } catch { reject(new Error("Invalid connector response.")); }
      });
    });
    const timer = setTimeout(() => client.destroy(new Error("Local connector timed out.")), deadlineMs);
    client.on("close", () => clearTimeout(timer));
    client.on("error", reject);
    client.end(body);
  });
}
