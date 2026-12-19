import type {HeadlessSystemLifecycleInputsRequest, HeadlessSystemTestTaskRequest, HeadlessSystemTestCancellationRequest, HeadlessTrainingCancellationRequest, HeadlessSystemBuildPreparationRequest, HeadlessSystemBuildCancellationRequest} from "../../../contracts/headless/index.js";
import { createHash } from "node:crypto";
import {isDeepStrictEqual, types} from "node:util";
import { z } from "zod/v4";
import * as headless from "../../../contracts/headless/index.js";
import {readHeadlessWorkspacePlanCapability} from "../../../contracts/headless/headless-read-result.js";
import type { HeadlessApprovedTurnRequest, HeadlessHostIncarnationId, HeadlessReadRequest, HeadlessSemanticBatchRequest, HeadlessSystemManagementRequest, HeadlessSystemSummary, HeadlessWindowRequest } from "../../../contracts/headless/index.js";
import type { HeadlessPlanStepRequest, HeadlessLocalFileImportRequest, HeadlessProviderFileImportRequest } from "../../../contracts/headless/index.js";
import type {HeadlessModelTaskCancellationRequest} from "../../../contracts/headless/index.js";
import * as systemBuilder from "../../../contracts/system-builder/index.js";
import type { SystemBuilderSystemId } from "../../../contracts/system-builder/index.js";
import * as workspace from "../../../contracts/workspace/index.js";
import * as asset from "../../../contracts/asset/index.js";
import * as assetImplementation from "../../../contracts/asset-implementation/index.js";
import type { WorkspaceId } from "../../../contracts/workspace/index.js";
import {readStrictPassiveRecord} from "../../../contracts/shared/index.js";
import type {HeadlessCatalogForward, HeadlessPlanReviewForwardRequest} from "./headlessCatalogForwarding.js";


/** Private adapter seam. Hosts supply the original authority-enforcing forwarder. */
export type {HeadlessCatalogForward} from "./headlessCatalogForwarding.js";
export interface HeadlessToolCatalogOptions {
  readonly managed?: boolean;
  readonly enablePlanReview?: boolean;
  readonly enableModelTaskControl?: boolean;
  /** Trusted complete image family only; incomplete/default hosts stay closed. */
  readonly enableImageActions?: boolean;
  readonly enableWorkspaceActions?: boolean;
  readonly enableManagedWorkspaceActions?: boolean;
  readonly enableAppSettingsReadiness?: boolean;
  readonly enableAuthoring?: boolean;
  readonly enableConversation?: boolean;
  readonly enableManagedConsent?: boolean;
  readonly enableManagedDelivery?: boolean;
  readonly enablePresentation?: boolean;
  readonly forward?: HeadlessCatalogForward;
}
export type HeadlessCatalogToolResult = {
  content: {type: "text"; text: string}[];
  isError: boolean;
};
export const HEADLESS_APPROVED_TURN_TOOL = "aisb_send_approved_turn";
export interface HeadlessToolRegistrar {
  registerTool<S extends z.ZodType>(name: string, definition: {
    description: string; inputSchema: S;
    annotations: {readOnlyHint?: boolean; destructiveHint?: boolean; openWorldHint?: boolean; idempotentHint?: boolean};
  }, callback: (input: z.output<S>, context: {mcpReq: {signal: AbortSignal}}) =>
    HeadlessCatalogToolResult | Promise<HeadlessCatalogToolResult>): void;
}

/** Definitions only: no environment, credential, connection, server or stdio access. */
export function registerHeadlessToolCatalog(server: HeadlessToolRegistrar, options: HeadlessToolCatalogOptions): void {
const managed = options.managed === true;
const enablePlanReview = options.enablePlanReview === true;
const enableModelTaskControl = enablePlanReview && options.enableModelTaskControl === true;
const enableImageActions = enablePlanReview && options.enableImageActions === true;
const allowWorkspaceActions = enablePlanReview && (managed ? options.enableManagedWorkspaceActions === true : options.enableWorkspaceActions === true);
const enableAppSettingsReadiness = enablePlanReview && options.enableAppSettingsReadiness === true;
const enableAuthoring = !enablePlanReview && options.enableAuthoring === true;
const enableConversation = !enablePlanReview && options.enableConversation === true;
const enableManagedConsent = managed && !enablePlanReview && options.enableManagedConsent === true;
const enableManagedDelivery = enableManagedConsent && options.enableManagedDelivery === true;
const enablePresentation = managed ? enableManagedConsent : !enablePlanReview && options.enablePresentation === true;
const forward = options.forward;
const hostIncarnationId = z.string().refine(headless.isHeadlessHostIncarnationId, "Invalid host ID");
const workspaceId = z.string().refine(workspace.isWorkspaceId, "Invalid workspace ID");
const systemId = z.string().refine(systemBuilder.isSystemBuilderSystemId, "Invalid system ID");
const systemTestSelection = z.discriminatedUnion("kind", [
  z.strictObject({kind: z.literal("task"), taskId: z.string().uuid()}),
  z.strictObject({kind: z.literal("plan-step"), fingerprint: z.string().regex(/^[a-f0-9]{64}$/), step: z.number().int().min(1).max(headless.HEADLESS_MAX_BUILD_PLAN_STEPS)}),
]);
const workflowId = z.string().refine(headless.isHeadlessWorkflowId, "Invalid workflow ID");
const workflowSource = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("approved-release"), sourceId: workflowId, sourceDigest: z.string().length(71).regex(/^sha256:[a-f0-9]{64}$/) }),
  z.strictObject({ kind: z.literal("reviewed-execution-plan"), sourceId: workflowId, sourceRevision: workflowId }),
]);
const version = headless.HEADLESS_CONTRACT_VERSION;

function toolResult<T extends { ok: boolean }>(result:T) {
  return { content: [{ type: "text" as const, text: JSON.stringify(result) }], isError: !result.ok };
}

async function invoke(request: HeadlessReadRequest | HeadlessSemanticBatchRequest | HeadlessSystemManagementRequest |
  HeadlessApprovedTurnRequest | HeadlessWindowRequest | HeadlessPlanReviewForwardRequest | HeadlessPlanStepRequest |
  HeadlessLocalFileImportRequest | HeadlessProviderFileImportRequest | HeadlessModelTaskCancellationRequest | HeadlessTrainingCancellationRequest | HeadlessSystemBuildCancellationRequest | HeadlessSystemTestTaskRequest | HeadlessSystemTestCancellationRequest | headless.HeadlessImageReadRequest | headless.HeadlessImageCancellationRequest,
  signal?: AbortSignal) {
  return toolResult(await forward?.(request, signal) ?? { ok: false, code: "headless.unavailable" });
}

function invalidAuthoring() {
  return toolResult({ ok: false, code: "headless.invalid-request" });
}

function addPresentationTools(server: HeadlessToolRegistrar) {
  const id = z.string().refine(headless.isUiControlId, "Invalid window control ID");
  const window = { hostIncarnationId, workspaceId, windowId: id, uiIncarnationId: id };
  const attempt = { ...window, requestId: id, attemptId: id };
  const lease = z.strictObject({ ...attempt, leaseId: id, generation: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) });
  const destructiveHint = false;
  const openWorldHint = false;
  const read = { readOnlyHint: true, destructiveHint, openWorldHint };
  const action = { readOnlyHint: false, destructiveHint, openWorldHint, idempotentHint: true };
  const exactResource = z.string().min(1).max(160);
  const assetRevision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
  const assetIdentity = z.string().min(1).max(200);
  const assetRecordId = z.string().min(1).max(96);
  const assetDefinition = z.strictObject({kind: z.enum(["asset-definition", "asset-definition-version"]), id: assetIdentity, version: z.string().min(1).max(128)});
  const assetTarget = z.discriminatedUnion("kind", [
    z.strictObject({kind: z.literal("catalog"), definitionRef: assetDefinition}),
    z.strictObject({kind: z.literal("user-library"), definitionRef: assetDefinition}),
    z.strictObject({kind: z.literal("studio-draft"), draftId: assetIdentity, expectedRevision: assetRevision}),
    z.strictObject({kind: z.literal("derived-draft"), customizationId: assetRecordId, expectedRevision: assetRevision}),
    z.strictObject({kind: z.literal("composition-plan"), planId: assetRecordId, planUpdatedAt: z.string().length(24)}),
    z.strictObject({kind: z.literal("setup"), planId: assetRecordId, planUpdatedAt: z.string().length(24)}),
    z.strictObject({kind: z.literal("validation"), planId: assetRecordId, planUpdatedAt: z.string().length(24)}),
  ]).refine(value => {try {headless.readHeadlessAssetWindowTarget(value); return true;} catch {return false;}});
  const systemEvidenceSource = {systemId, revisionId: exactResource};
  const systemEvidenceBuild = {buildId: exactResource, expectedBuildRevision: assetRevision};
  const evidenceTarget = z.discriminatedUnion("kind", [
    z.strictObject({...systemEvidenceSource, ...systemEvidenceBuild, kind: z.literal("build")}),
    z.strictObject({...systemEvidenceSource, kind: z.literal("release"), releaseId: exactResource, releaseDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/)}),
    z.strictObject({...systemEvidenceSource, ...systemEvidenceBuild, kind: z.literal("test"), testTaskId: z.string().refine(headless.isHeadlessHostIncarnationId),
      evidence: z.strictObject({artifactId: exactResource, kind: z.literal("evidence"), digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
        mediaType: z.literal(headless.HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE), sizeBytes: z.number().int().positive().max(headless.HEADLESS_SYSTEM_TEST_PROFILE.limits.maxReportBytes)})}),
  ]).refine(value => Boolean(headless.readSystemWindowEvidenceTarget(value)));
  const intent = z.discriminatedUnion("action", [
    z.strictObject({action: z.literal("show-system-evidence"), evidenceTarget}),
    z.strictObject({action: z.literal("show-asset"), assetTarget}),
    z.strictObject({ action: z.literal("open-system"), systemId, revisionId: exactResource }),
    z.strictObject({ action: z.literal("select-component"), systemId, revisionId: exactResource, instanceId: exactResource }),
    z.strictObject({ action: z.literal("show-validation"), systemId, revisionId: exactResource }),
    z.strictObject({ action: z.literal("show-run"), runId: exactResource }),
    z.strictObject({action: z.literal("show-model"), modelRecordId: z.string().refine(headless.isHeadlessModelRecordId),
      modelUpdatedAt: z.string().refine(headless.isHeadlessModelTimestamp)}),
    z.strictObject({ action: z.literal("show-artifact"), artifactId: z.string().min(1).max(512) }),
    z.strictObject({ action: z.literal("show-data-source"), taskId: exactResource, fileId: exactResource,
      taskRevision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) }),
    z.strictObject({ action: z.literal("show-dataset-version"), datasetId: exactResource, versionId: exactResource,
      versionDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/) }),
    z.strictObject({ action: z.literal("show-dataset-task"), taskId: hostIncarnationId }),
    z.strictObject({ action: z.literal("show-context-artifact"), reference: z.strictObject({
      workspaceId: z.string().min(1).max(128), contextId: hostIncarnationId, taskId: hostIncarnationId,
      kind: z.enum(["rag-database", "markdown-context-pack"]), artifactDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    }) }),
    z.strictObject({ action: z.literal("show-context-task"), taskId: hostIncarnationId }),
    z.strictObject({ action: z.literal("show-context-query"), taskId: hostIncarnationId }),
  ]);
  const call = (operation: HeadlessWindowRequest["operation"], input: unknown, signal?: AbortSignal) => {
    const request = headless.readHeadlessWindowRequest({ version: headless.UI_CONTROL_VERSION, operation, input });
    return request ? invoke(request, signal) : invalidAuthoring();
  };
  server.registerTool("aisb_list_windows", {
    description: "List current application window identities in the authorized workspace.",
    inputSchema: z.strictObject({ hostIncarnationId, workspaceId }), annotations: read,
  }, (input, context) => call("window.list", input, context.mcpReq.signal));
  server.registerTool("aisb_request_window", {
    description: "Ask the user to attach a single identified window. Reuse the request key after an uncertain reply.",
    inputSchema: z.strictObject({ target: z.strictObject(window), taskId: id, requestKey: id }), annotations: action,
  }, (input, context) => call("window.request", input, context.mcpReq.signal));
  server.registerTool("aisb_window_status", {
    description: "Read the exact request status. Only an active request has a lease. Ended requests require fresh user direction.",
    inputSchema: z.strictObject({ target: z.strictObject(attempt) }), annotations: read,
  }, (input, context) => call("window.status", input, context.mcpReq.signal));
  server.registerTool("aisb_release_window", {
    description: "Dismiss the exact attempt or release its exact lease. Independent chat work continues.",
    inputSchema: z.strictObject({ target: z.union([lease, z.strictObject(attempt)]) }), annotations: action,
  }, (input, context) => call("window.release", input, context.mcpReq.signal));
  if (managed && !enableManagedDelivery) return;
  server.registerTool("aisb_renew_window", {
    description: "Keep the same active lease current. Failed and ended leases stay detached.",
    inputSchema: z.strictObject({ target: lease }), annotations: { ...action, idempotentHint: false },
  }, (input, context) => call("window.renew", input, context.mcpReq.signal));
  server.registerTool("aisb_present_in_window", {
    description: "Show one exact saved resource in the active window. Retry the same command ID and target to read the outcome without repeating the effect.",
    inputSchema: z.strictObject({ target: lease, commandId: id, intent }), annotations: action,
  }, (input, context) => call("window.present", input, context.mcpReq.signal));
  server.registerTool("aisb_window_context", {
    description: "Read the current allowed view and saved resource identifiers from one active lease.",
    inputSchema: z.strictObject({ target: lease }), annotations: read,
  }, (input, context) => call("window.context", input, context.mcpReq.signal));
}

function createSystemSemanticEditSchemas() {
  const id = z.string().min(1).max(160);
  const place = { parentInstanceId: id, slotId: id, order: z.number().int().nonnegative().max(511) };
  const configuration = z.record(z.string().min(1).max(64), z.unknown());
  const legacyEditKinds = [
    z.strictObject({ kind: z.literal("add"), instanceId: id, definitionId: id, version: z.string().min(1).max(128), configuration, ...place }),
    z.strictObject({ kind: z.literal("configure"), instanceId: id, values: configuration }),
    z.strictObject({ kind: z.literal("connect"), bindingId: id, bindingKind: z.enum(["input", "output", "event", "control"]),
      sourceInstanceId: id, sourcePortId: id, targetInstanceId: id, targetPortId: id }),
    z.strictObject({ kind: z.literal("move"), instanceId: id, ...place }),
    z.strictObject({ kind: z.literal("remove"), instanceId: id }),
  ] as const;
  const legacyEdits = z.array(z.discriminatedUnion("kind", legacyEditKinds)).min(1).max(headless.HEADLESS_MAX_SEMANTIC_EDITS);
  const designEdits = z.array(z.discriminatedUnion("kind", [...legacyEditKinds,
    z.strictObject({kind: z.literal("select-model"), instanceId: id, modelRecordId: id}),
    z.strictObject({kind: z.literal("connect-conversation"), bindingId: id, composerInstanceId: id, historyInstanceId: id}),
    z.strictObject({kind: z.literal("add-supporting-asset"), instanceId: id, definitionId: id, version: z.string().min(1).max(128), configuration}),
    z.strictObject({kind: z.literal("connect-form-route"), bindingId: id, fromPageId: id, destinationId: id,
      when: z.strictObject({fieldId: id, operator: z.enum(["equals", "not-equals", "less-than", "greater-than"]),
        value: z.union([z.string().min(1).max(200), z.number(), z.boolean()])}).nullable(), priority: z.number().int().min(0).max(7)}),
    z.strictObject({kind: z.literal("connect-form-action"), bindingId: id, formInstanceId: id, operationInstanceId: id,
      mappings: z.array(z.strictObject({fieldId: id, recordField: z.string().min(1).max(64)})).min(1).max(32)}),
  ])).min(1).max(headless.HEADLESS_MAX_SEMANTIC_EDITS);
  return {legacyEdits, designEdits};
}

function addSystemBuilderTools(server: HeadlessToolRegistrar) {
  const displayName = z.string().min(1).max(120);
  const idempotencyKey = z.string().refine(headless.isHeadlessHostIncarnationId, "Invalid retry key");
  const workspaceTarget = { hostIncarnationId, workspaceId };
  const savedRevision = {
    systemId, baseRecordRevision: z.number().int().positive(),
    baseRevisionId: z.string().min(1).max(160),
  };
  const base = { ...workspaceTarget, ...savedRevision };
  const create = { templateId: z.enum(systemBuilder.SYSTEM_BUILDER_TEMPLATE_IDS), name: displayName, idempotencyKey };
  const savedChange = { ...savedRevision, idempotencyKey, name: displayName };
  const rename = { ...savedChange, description: z.string().min(1).max(1_000).optional() };
  const target = { ...workspaceTarget, ...savedChange };
  const {legacyEdits: edits, designEdits} = createSystemSemanticEditSchemas();
  const writeHints = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };
  const queryHints = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
  async function author(operation: HeadlessSemanticBatchRequest["operation"] | HeadlessSystemManagementRequest["operation"],
    input: { hostIncarnationId: string }, signal?: AbortSignal) {
    if (!headless.isHeadlessHostIncarnationId(input.hostIncarnationId)) return invalidAuthoring();
    const raw = { version, operation, input };
    const edit = headless.parseHeadlessSemanticBatchRequest(raw, input.hostIncarnationId);
    if (edit.ok) return invoke(edit.request, signal);
    const management = headless.parseHeadlessSystemManagementRequest(raw, input.hostIncarnationId);
    return management.ok ? invoke(management.request, signal) : invalidAuthoring();
  }
  if (enableAuthoring) {
    server.registerTool("aisb_create_system", {
      description: "Create one saved system from an exact template in the approved workspace. Reuse the same key after a lost reply.",
      inputSchema: z.strictObject({ ...workspaceTarget, ...create }),
      annotations: { ...writeHints, destructiveHint: false },
    }, (input, context) => author("systems.create", input, context.mcpReq.signal));
    server.registerTool("aisb_rename_system", {
      description: "Rename one saved system against both revisions. If omitted, the existing description is preserved.",
      inputSchema: z.strictObject({ ...workspaceTarget, ...rename }), annotations: writeHints,
    }, (input, context) => author("systems.rename", input, context.mcpReq.signal));
    server.registerTool("aisb_clone_system", {
      description: "Copy one exact saved system revision in its approved workspace.",
      inputSchema: z.strictObject(target), annotations: { ...writeHints, destructiveHint: false },
    }, (input, context) => author("systems.clone", input, context.mcpReq.signal));
    server.registerTool("aisb_preview_edits", {
      description: "Validate a bounded edit batch and list what it removes. This does not change saved state.",
      inputSchema: z.strictObject({ ...base, edits }), annotations: queryHints,
    }, (input, context) => author("systems.preview-edits", input, context.mcpReq.signal));
    server.registerTool("aisb_apply_edits", {
      description: "Apply the exact preview to the same saved revision. Reuse the same key after a lost reply; do not repeat with a new key.",
      inputSchema: z.strictObject({ ...base, edits, previewDigest: z.string().regex(/^[a-f0-9]{64}$/), idempotencyKey }), annotations: writeHints,
    }, (input, context) => author("systems.apply-edits", input, context.mcpReq.signal));
  }
  const allowLocalFileSave = enablePlanReview;
  const allowProviderFileSave = enablePlanReview;
  const allowLocalDatasetPreparation = enablePlanReview;
  const allowDatasetResultSave = enablePlanReview;
  const allowContextPackGeneration = enablePlanReview;
  const allowContextRagGeneration = enablePlanReview;
  const allowContextResultSave = enablePlanReview;
  const allowContextQuery = enablePlanReview;
  const allowModelDownload = enablePlanReview;
  const allowModelReferenceSave = enablePlanReview;
  const allowModelTraining = enablePlanReview;
  const allowModelTrainingSave = enablePlanReview;
  const allowModelImageGeneration = enableImageActions;
  const allowModelImageImport = enableImageActions;
  const allowAssetPlanChanges = enablePlanReview;
  const allowAssetDraftChanges = enablePlanReview;
  const allowAssetDraftTransitions = enablePlanReview;
  const allowSystemDesignChanges = enablePlanReview;
  const allowSystemBuilds = enablePlanReview;
  const allowSystemTests = enablePlanReview;
  const allowSystemReleases = enablePlanReview;
  const allowSystemOperations = enablePlanReview;
  const ingestionId = z.string().min(1).max(128).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);
  const localFileTarget = { taskId: ingestionId, fileId: ingestionId,
    taskRevision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) };
  const source = z.strictObject(localFileTarget);
  const column = z.string().min(1).max(64).regex(/^[A-Za-z_][A-Za-z0-9_. -]*$/);
  const datasetPreparation = {sources: z.array(source).min(1).max(headless.HEADLESS_DATASET_MAX_SOURCES),
    recipe: z.strictObject({kind: z.literal("provided-instruction-rows-v1"), inputColumn: column, outputColumn: column}),
    split: z.strictObject({trainRatio: z.number().positive().max(1), validationRatio: z.number().min(0).max(1), testRatio: z.number().min(0).max(1),
      seed: z.number().int().min(0).max(2_147_483_647)}), qualityPreset: z.enum(["recommended", "strict"])};
  const contextSource = z.discriminatedUnion("kind", [
    z.strictObject({kind: z.literal("ingestion-file"), ...localFileTarget}),
    z.strictObject({kind: z.literal("dataset-version"), datasetId: ingestionId, versionId: ingestionId,
      versionDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/), role: z.enum(["dataset", "train", "validation", "test"])}),
  ]);
  const chunks = {chunkCharacters: z.number().int().min(64).max(32000), overlapCharacters: z.number().int().min(0).max(8000),
    maximumChunks: z.number().int().min(1).max(1000), textFields: z.array(z.string().min(1).max(128)).max(32)};
  const contextPackSettings = z.strictObject({...chunks, kind: z.literal("markdown-context-pack"), cleaningPreset: z.enum(["standard", "strict"])});
  const contextRagSettings = z.strictObject({...chunks, kind: z.literal("rag-database"), modelRecordId: z.string().refine(headless.isHeadlessContextModelId),
    modelUpdatedAt: z.string().refine(headless.isHeadlessContextTimestamp), batchSize: z.number().int().min(1).max(32), device: z.enum(["cpu", "cuda"]),
    sourceChecks: z.strictObject({preset: z.enum(["recommended", "strict"]), allowedLanguages: z.array(z.string().min(2).max(16)).min(1).max(16),
      requireLicenseMetadata: z.boolean(), requireConsentMetadata: z.boolean(), includeSourceAttribution: z.boolean()})});
  const savedContextReference = z.strictObject({workspaceId: z.string().min(1).max(128),
    contextId: z.string().uuid(), taskId: z.string().uuid(), kind: z.enum(["rag-database", "markdown-context-pack"]),
    artifactDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/)});
  const trainingModelReference = z.strictObject({modelRecordId: z.string().refine(headless.isHeadlessModelRecordId),
    updatedAt: z.string().refine(headless.isHeadlessModelTimestamp)});
  const trainingDatasetReference = z.strictObject({datasetId: ingestionId, versionId: ingestionId,
    versionDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/)});
  const positiveInteger = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
  const nonnegativeNumber = z.number().min(0).max(Number.MAX_SAFE_INTEGER);
  const trainingSettings = z.strictObject({trainingTask: z.string().min(1).max(128).describe("Use an app-supported task, such as llm-instruction."),
    method: z.enum(["lora", "qlora", "full-finetune"]),
    commonParameters: z.strictObject({numEpochs: positiveInteger.optional(), maxSteps: positiveInteger.optional(),
      batchSize: positiveInteger.optional(), learningRate: nonnegativeNumber.optional(), weightDecay: nonnegativeNumber.optional(),
      maxSequenceLength: positiveInteger.optional(), seed: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional()}),
    advancedParameters: z.strictObject({gradientAccumulationSteps: positiveInteger.optional(), warmupSteps: z.number().int().min(0).optional(),
      warmupRatio: z.number().min(0).max(1).optional(), schedulerType: z.string().max(64).optional(),
      evalIntervalSteps: positiveInteger.optional(), checkpointIntervalSteps: positiveInteger.optional(), saveTotalLimit: positiveInteger.optional(),
      mixedPrecision: z.enum(["no", "fp16", "bf16"]).optional(), gradientCheckpointing: z.boolean().optional(),
      lora: z.strictObject({rank: positiveInteger.optional(), alpha: nonnegativeNumber.optional(), dropout: z.number().min(0).max(1).optional(),
        targetModules: z.array(z.string().min(1).max(128)).min(1).max(32).optional()}).optional(),
      quantization: z.strictObject({loadIn4Bit: z.boolean().optional(), loadIn8Bit: z.boolean().optional(),
        bnb4BitQuantType: z.enum(["nf4", "fp4"]).optional(), bnb4BitComputeDtype: z.enum(["float16", "bfloat16", "float32"]).optional()}).optional()}).optional(),
    validation: z.strictObject({enabled: z.boolean().optional(), expectedLoRA: z.boolean().optional(),
      expectedRecurrentAdditions: z.boolean().optional(), taskTags: z.array(z.string().min(1).max(128)).min(1).max(32).optional()}).optional(),
  }).refine(value => Boolean(headless.readHeadlessModelTrainingSettings(value)), "Invalid training settings.");
  const trainingResourcePolicy = z.strictObject({schema: z.literal("headless-training-resource-policy-v1"),
    memoryBytes: positiveInteger, maximumModelBytes: positiveInteger, maximumResultBytes: positiveInteger,
    maximumDurationSeconds: z.number().int().min(1).max(86400), minimumFreeDiskBytes: positiveInteger,
    policyDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/)}).refine(value => Boolean(headless.readHeadlessTrainingResourcePolicy(value)), "Invalid resource limits.");
  const planId = z.string().min(1).max(96).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
  const planRole = z.enum(headless.HEADLESS_ASSET_PLAN_ROLES);
  const planRelationship = z.enum(headless.HEADLESS_ASSET_PLAN_RELATIONSHIP_KINDS);
  const assetPlanChange = z.discriminatedUnion("kind", [
    z.strictObject({kind: z.literal("create"), name: z.string().min(1).max(120), description: z.string().max(1000).optional()}),
    z.strictObject({kind: z.literal("build"), name: z.string().min(1).max(120), description: z.string().max(1000).optional(),
      assets: z.array(z.strictObject({projectionId: planId, role: planRole.optional(), label: z.string().min(1).max(120).optional()})).min(1).max(64),
      connections: z.array(z.strictObject({sourceProjectionId: planId, targetProjectionId: planId, relationshipKind: planRelationship})).max(128)}),
    z.strictObject({kind: z.literal("rename"), planId, name: z.string().min(1).max(120), description: z.string().max(1000).optional()}),
    z.strictObject({kind: z.literal("select-projection"), planId, projectionId: planId, role: planRole.optional(), label: z.string().min(1).max(120).optional()}),
    z.strictObject({kind: z.literal("remove-projection"), planId, projectionId: planId}),
    z.strictObject({kind: z.literal("set-role"), planId, nodeId: planId, role: planRole}),
    z.strictObject({kind: z.literal("connect"), planId, sourceNodeId: planId, targetNodeId: planId, relationshipKind: planRelationship}),
    z.strictObject({kind: z.literal("disconnect"), planId, relationshipId: planId}),
    z.strictObject({kind: z.literal("validate"), planId}),
  ]);
  const draftId = z.string().min(1).max(200).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
  const draftDefinitionRef = z.strictObject({kind: z.literal("asset-definition-version"), id: z.string().min(1).max(96), version: z.string().min(1).max(128)});
  const draftSemantics = z.strictObject({assetType: z.enum(asset.ASSET_TYPES), assetFamily: z.enum(asset.ASSET_FAMILIES),
    displayName: z.string().min(1).max(160), description: z.string().min(1).max(4000),
    configurationSchema: z.unknown().optional(), defaultConfiguration: z.unknown().optional(), configurationExamples: z.unknown().optional(), aiContext: z.unknown().optional(),
    requirements: z.unknown().optional(), requirementRefs: z.unknown().optional(), portRefs: z.unknown().optional(), ports: z.unknown().optional(),
    compositionRuleRefs: z.unknown().optional(), compositionRules: z.unknown().optional(), dependencies: z.unknown().optional(), metadata: z.unknown().optional()});
  const draftPatch = z.strictObject({"display-name": z.string().min(1).max(160).optional(), summary: z.string().max(2048).optional(), description: z.string().max(2048).optional(),
    tags: z.unknown().optional(), classification: z.unknown().optional(), "safe-metadata": z.unknown().optional(), "configuration-schema": z.unknown().optional(),
    "default-configuration": z.unknown().optional(), ports: z.unknown().optional(), "ai-context": z.unknown().optional(), requirements: z.unknown().optional(),
    "composition-rules": z.unknown().optional(), dependencies: z.unknown().optional()});
  const assetDraftTransition = z.discriminatedUnion("kind", [
    z.strictObject({kind: z.literal("review-studio"), draftId, expectedRevision: positiveInteger}),
    z.strictObject({kind: z.literal("publish-studio"), draftId, expectedRevision: positiveInteger}),
    z.strictObject({kind: z.literal("review-derived"), customizationId: draftId, expectedRevision: positiveInteger}),
    z.strictObject({kind: z.literal("publish-derived"), customizationId: draftId, expectedRevision: positiveInteger}),
  ]);
  const assetDraftChange = z.discriminatedUnion("kind", [
    z.strictObject({kind: z.literal("create-studio"), definitionRef: draftDefinitionRef, semanticDefinition: draftSemantics}),
    z.strictObject({kind: z.literal("edit-studio"), draftId, expectedRevision: positiveInteger, semanticDefinition: draftSemantics}),
    z.strictObject({kind: z.literal("create-derived"), baseDefinitionRef: draftDefinitionRef, baseImplementationReleaseId: z.string().min(1).max(200), derivedDefinitionRef: draftDefinitionRef, semanticPatch: draftPatch}),
    z.strictObject({kind: z.literal("edit-derived"), customizationId: draftId, expectedRevision: positiveInteger, semanticPatch: draftPatch}),
  ]);

  if (enablePlanReview) {
    const ownedModelSelection = z.discriminatedUnion("kind", [
      z.strictObject({kind: z.literal("task"), taskId: hostIncarnationId}),
      z.strictObject({kind: z.literal("plan-step"), fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
        step: z.number().int().min(1).max(headless.HEADLESS_MAX_BUILD_PLAN_STEPS)}),
    ]);
    if (enableModelTaskControl) server.registerTool("aisb_cancel_model_download", {
      description: "Request cancellation of one original assistant-owned model download by exact task or plan-step. Requires current Model read/write and the original plan-review client/workspace. An acknowledgement does not prove shutdown or cleanup. Unknown/lost replies must be observed with models.task, never automatically retried. Starts no model/download and saves no registry record. Requires configured host task controls; enabling this tool grants no authority.",
      inputSchema: z.strictObject({...workspaceTarget, selection: ownedModelSelection}),
      annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false},
    }, (input, context) => {
      const parsed = headless.readHeadlessModelTaskCancellationRequest({version, operation: "models.cancel-download", input},
        input.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
    });
    if (enableModelTaskControl) server.registerTool("aisb_cancel_model_training", {
      description: "Request cancellation of one original assistant-owned training task by exact task or plan-step. Requires its original client/workspace and current Model/artifact permissions. Acknowledgement never proves worker shutdown or file cleanup. Observe original progress after uncertain replies; do not retry automatically. It starts no training, evaluates no model and grants no Save or publication.",
      inputSchema: z.strictObject({...workspaceTarget, selection: ownedModelSelection}),
      annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false},
    }, (input, context) => {
      const parsed = headless.readHeadlessTrainingCancellationRequest({version, operation: "models.cancel-training", input},
        input.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
    });
    server.registerTool("aisb_model_workflow", {
      description: "Review exact saved training inputs and active limits with training-inputs (models.preview-training-inputs), inspect a Hugging Face source, poll original download/training progress, or review cached completion history by exact task or plan-step. For progress use training-task (models.training-task); for recorded training results use completed-training (models.review-training). Require the corresponding advertised operation and original plan-review client/workspace. Omitted training-review mode reads only the original settled cache. Explicit completed-training mode current-files observes existing settled candidate files through their original owner, with no cache fallback. It returns verified digests/counts/bytes and optional bounded reported execution facts; no private inventory locators. Neither mode polls/settles/starts training, evaluates a model or grants Save. It returns historical Model/Dataset/recipe/candidate references and optional previously recorded finite comparison marked measurement-only; it performs no scoring or quality test. Cached history keeps files/readiness/hardware/quality unchecked or unrecorded; current observation still grants no readiness, resource or quality proof. Saving needs separate approval. Polling sends no unsolicited messages to an idle model. Source inspection can contact Hugging Face with the configured credential; completed-download returns historical source metadata. No prompts, samples, paths, raw errors/logs, quality acceptance, new model/download, cancellation or registry save. Unknown grants no retry. Saved inventory stays in aisb_model_metadata." + (enableImageActions ? " Image support: image-inputs inspects an exact saved safetensors checkpoint; image-plan resolves an exact retained plan fingerprint/step to its task UUID without adoption or native completion proof; image-task polls that original task; image-outputs reviews exact PNG facts for separately approved import. No image model is loaded by these reads." : ""),
      inputSchema: z.strictObject({...workspaceTarget, selection: z.discriminatedUnion("kind", [
        z.strictObject({kind: z.literal("training-inputs"), model: trainingModelReference, dataset: trainingDatasetReference}),
        z.strictObject({kind: z.literal("source"), modelId: z.string().min(3).max(193), revision: z.string().regex(/^[a-f0-9]{40}$/).optional()}),
        z.strictObject({kind: z.literal("task"), taskId: hostIncarnationId}),
        z.strictObject({kind: z.literal("plan-step"), fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
          step: z.number().int().min(1).max(headless.HEADLESS_MAX_BUILD_PLAN_STEPS)}),
        z.strictObject({kind: z.literal("completed-download"), task: ownedModelSelection}),
        z.strictObject({kind: z.literal("training-task"), task: ownedModelSelection}),
        z.strictObject({kind: z.literal("completed-training"), task: ownedModelSelection, mode: z.literal("current-files").optional()}),
        ...(enableImageActions ? [
          z.strictObject({kind: z.literal("image-plan"), fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
            step: z.number().int().min(1).max(headless.HEADLESS_MAX_BUILD_PLAN_STEPS)}),
          z.strictObject({kind: z.literal("image-inputs"), modelRecordId: z.string().refine(headless.isHeadlessModelRecordId),
            updatedAt: z.string().refine(headless.isHeadlessModelTimestamp), fileName: z.string().min(1).max(240)}),
          z.strictObject({kind: z.literal("image-task"), taskId: hostIncarnationId}),
          z.strictObject({kind: z.literal("image-outputs"), taskId: hostIncarnationId}),
        ] : []),
      ])}),
      annotations: {...queryHints, openWorldHint: true},
    }, ({selection, ...target}, context) => {
      if (selection.kind === "image-inputs" || selection.kind === "image-plan" || selection.kind === "image-task" || selection.kind === "image-outputs") {
        const {kind, ...fields} = selection;
        const parsed = headless.readHeadlessImageReadRequest({version, operation: kind === "image-inputs" ? "models.preview-image-inputs" :
          kind === "image-plan" ? "models.image-plan" : kind === "image-task" ? "models.image-task" : "models.review-images", input: {...target, ...fields}}, target.hostIncarnationId as HeadlessHostIncarnationId);
        return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
      }
      if (selection.kind === "training-inputs") {
        const parsed = headless.readHeadlessModelTrainingInputsRequest({version, operation: "models.preview-training-inputs",
          input: {...target, model: selection.model, dataset: selection.dataset}}, target.hostIncarnationId as HeadlessHostIncarnationId);
        return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
      }
      if (selection.kind === "completed-training") {
        const parsed = headless.readHeadlessTrainingCompletionRequest({version, operation: "models.review-training",
          input: {...target, selection: selection.task, ...(selection.mode ? {mode: selection.mode} : {})}}, target.hostIncarnationId as HeadlessHostIncarnationId);
        return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
      }
      if (selection.kind === "training-task") {
        const parsed = headless.readHeadlessTrainingTaskReadRequest({version, operation: "models.training-task",
          input: {...target, selection: selection.task}}, target.hostIncarnationId as HeadlessHostIncarnationId);
        return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
      }
      if (selection.kind === "completed-download") {
        const parsed = headless.readHeadlessModelDownloadReviewRequest({version, operation: "models.review-download",
          input: {...target, selection: selection.task}}, target.hostIncarnationId as HeadlessHostIncarnationId);
        return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
      }
      if (selection.kind !== "source") {
        const parsed = headless.readHeadlessModelTaskRequest({version, operation: "models.task", input: {...target, selection}},
          target.hostIncarnationId as HeadlessHostIncarnationId);
        return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
      }
      const {kind: _kind, ...source} = selection;
      const parsed = headless.readHeadlessModelSourcePreviewRequest({version, operation: "models.preview-source", input: {...target, ...source}},
        target.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
    });
    const assetDefinitionRef = z.strictObject({
      kind: z.enum(["asset-definition", "asset-definition-version"]),
      id: z.string().min(1).max(200), version: z.string().min(1).max(128),
    });
    const previewId = z.string().min(1).max(160);
    const previewDefinitionRef = z.strictObject({kind: z.literal("asset-definition-version"), id: assetDefinitionRef.shape.id, version: assetDefinitionRef.shape.version});
    const previewCandidate = z.strictObject({profile: z.enum(systemBuilder.SYSTEM_BUILDER_PROFILES),
      nodes: z.array(z.strictObject({nodeId: previewId, definitionRef: previewDefinitionRef,
        configuration: z.record(z.string().min(1).max(80), z.unknown()).optional()})).max(headless.HEADLESS_ASSET_PREVIEW_NODE_LIMIT),
      roots: z.array(previewId).max(headless.HEADLESS_ASSET_PREVIEW_NODE_LIMIT),
      placements: z.array(z.strictObject({parentNodeId: previewId, childNodeId: previewId, slotId: previewId,
        order: z.number().int().min(0).max(headless.HEADLESS_ASSET_PREVIEW_NODE_LIMIT)})).max(headless.HEADLESS_ASSET_PREVIEW_EDGE_LIMIT),
      bindings: z.array(z.strictObject({bindingId: previewId, bindingKind: z.enum(asset.ASSET_BINDING_KINDS), sourceNodeId: previewId, targetNodeId: previewId,
        sourcePortId: previewId.optional(), targetPortId: previewId.optional()})).max(headless.HEADLESS_ASSET_PREVIEW_EDGE_LIMIT),
      layoutPresetRef: previewDefinitionRef.optional(),
      substitutions: z.array(z.strictObject({nodeId: previewId, definitionRef: previewDefinitionRef})).max(4).optional(),
    });
    const compositionSelection = z.discriminatedUnion("kind", [
      z.strictObject({kind: z.literal("candidate"), candidate: previewCandidate}),
      z.strictObject({kind: z.literal("saved-plan"), planId: previewId}),
    ]);
    const planInputs = z.discriminatedUnion("kind", [
      z.strictObject({kind: z.literal("plans"), limit: z.number().int().min(1).max(headless.HEADLESS_ASSET_PLAN_INPUT_LIMIT).optional(), cursor: z.string().min(1).max(8192).optional()}),
      z.strictObject({kind: z.literal("projections"), limit: z.number().int().min(1).max(headless.HEADLESS_ASSET_PLAN_INPUT_LIMIT).optional(), cursor: z.string().min(1).max(8192).optional()}),
      z.strictObject({kind: z.literal("plan"), planId}),
    ]);
    const draftInputs = z.discriminatedUnion("kind", [
      z.strictObject({kind: z.literal("studio-drafts"), limit: z.number().int().min(1).max(headless.HEADLESS_ASSET_DRAFT_INPUT_LIMIT).optional(), cursor: z.string().min(1).max(2048).optional()}),
      z.strictObject({kind: z.literal("derived-drafts"), limit: z.number().int().min(1).max(headless.HEADLESS_ASSET_DRAFT_INPUT_LIMIT).optional(), cursor: z.string().min(1).max(2048).optional()}),
      z.strictObject({kind: z.literal("bases"), limit: z.number().int().min(1).max(headless.HEADLESS_ASSET_DRAFT_INPUT_LIMIT).optional(), cursor: z.string().min(1).max(2048).optional()}),
      z.strictObject({kind: z.literal("studio-draft"), draftId}), z.strictObject({kind: z.literal("derived-draft"), customizationId: draftId}),
    ]);
    const trustId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,159}$/);
    const trustQuery = z.discriminatedUnion("kind", [
      z.strictObject({kind: z.literal("derived-draft"), customizationId: trustId, expectedRevision: z.number().int().min(1)}),
      z.strictObject({kind: z.literal("studio-proposal"), workflowId: trustId, expectedRevision: z.number().int().min(1)}),
      z.strictObject({kind: z.literal("implementation"), releaseId: trustId, definitionRef: previewDefinitionRef}),
      z.strictObject({kind: z.literal("package-inspection"), inspectionId: trustId, packageDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/)}),
      z.strictObject({kind: z.literal("package"), recordId: trustId, packageDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/), expectedRevision: z.number().int().min(1)}),
      ...(["studio-proposals", "packages"] as const).map(kind => z.strictObject({kind: z.literal(kind),
        limit: z.number().int().min(1).max(headless.HEADLESS_ASSET_TRUST_LIMIT).optional(), cursor: z.string().regex(/^[A-Za-z0-9_-]{1,2048}$/).optional()})),
    ]);
    const assetSelection = z.discriminatedUnion("kind", [
      z.strictObject({kind: z.literal("inspect-trust"), query: trustQuery}),
      z.strictObject({kind: z.literal("draft-inputs"), query: draftInputs}),
      z.strictObject({kind: z.literal("prepare-draft-transition"), idempotencyKey, change: assetDraftTransition, sourceFingerprint: z.string().regex(/^sha256:[a-f0-9]{64}$/).optional()}),
      z.strictObject({kind: z.literal("prepare-draft-change"), idempotencyKey, change: assetDraftChange, sourceFingerprint: z.string().regex(/^sha256:[a-f0-9]{64}$/).optional()}),
      z.strictObject({kind: z.literal("list"), limit: z.number().int().min(1).max(headless.HEADLESS_ASSET_METADATA_LIMIT).optional(),
        cursor: z.string().min(1).max(8192).optional(), searchText: z.string().min(1).max(160).optional()}),
      z.strictObject({kind: z.literal("definition"), definitionRef: assetDefinitionRef}),
      z.strictObject({kind: z.literal("composition-preview"), preview: compositionSelection}),
      z.strictObject({kind: z.literal("plan-inputs"), query: planInputs}),
      z.strictObject({kind: z.literal("prepare-plan-change"), idempotencyKey, change: assetPlanChange,
        sourceFingerprint: z.string().regex(/^sha256:[a-f0-9]{64}$/).optional()}),
    ]);
    server.registerTool("aisb_asset_metadata", {
      description: "Read exact workspace-effective asset metadata, find saved plan/projection/draft IDs, prepare an exact asset-plan or declarative draft change, or preview a proposed composition without saving. List at most 32 cards per page, read one exact definition version, or use composition-preview with a version-pinned candidate or an exact saved-plan ID. Preview checks original configuration, ports, slots and form rules and explains proposed substitutions with finite codes. Model bindings require original Model read permission. Stored/default values, private source and resource bytes stay excluded. Installs, activates and executes nothing; executionReadiness remains not-checked. Keep opaque cursors unchanged. Use plan-inputs with query kind plans, projections or plan. Use prepare-plan-change with a fresh retry key and a closed change to obtain exact proposal data and its source fingerprint. Preparation also requires Asset write permission, performs no write and grants no approval. Use the existing plan tools with the exact prepared source tag to request approval and save on a configured host. Use draft-inputs to list/read finite Studio/derived references or exact eligible bases. Use prepare-draft-change for create-studio, edit-studio, create-derived or edit-derived and pass its exact source tag to existing plan tools. Studio edits replace the complete semantic definition; derived edits replace the semantic patch. Existing source files and overlays stay intact. Draft Save does not review, publish, trust or run an asset. Use prepare-draft-transition for review-studio, review-derived, publish-studio or publish-derived. Review creates the original immutable snapshot. Publication needs an actually reviewed record, fresh source tag and separate exact approval; it publishes the asset definition, not executable code or a User Library entry. No source files, actor, provenance or permission fields are accepted. Use inspect-trust to read exact customization, Studio proposal, implementation or retained package inspection metadata. Find proposal/package references with studio-proposals or packages; keep their bounded cursors unchanged. Trust/evidence labels are descriptive, not permission or execution readiness. Raw code and artifact locations stay private; original build, package admission, release, activation and execution gates remain separate. Existing whole-request byte limits also apply.",
      inputSchema: z.strictObject({...workspaceTarget, selection: assetSelection}), annotations: queryHints,
    }, ({selection, ...target}, context) => {
      if (selection.kind === "inspect-trust") {
        const parsed = headless.readHeadlessAssetTrustRequest({version, operation: headless.HEADLESS_ASSET_TRUST_OPERATION,
          input: {...target, selection: selection.query}}, target.hostIncarnationId as HeadlessHostIncarnationId);
        return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
      }
      if (selection.kind === "draft-inputs" || selection.kind === "prepare-draft-change" || selection.kind === "prepare-draft-transition") {
        const {kind, ...fields} = selection;
        const parsed = headless.readHeadlessAssetDraftReadRequest({version,
          operation: kind === "draft-inputs" ? "assets.draft-inputs" : kind === "prepare-draft-transition" ? "assets.prepare-draft-transition" : "assets.prepare-draft-change",
          input: {...target, ...(selection.kind === "draft-inputs" ? {selection: selection.query} : fields)}}, target.hostIncarnationId as HeadlessHostIncarnationId);
        return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
      }
      if (selection.kind === "plan-inputs" || selection.kind === "prepare-plan-change") {
        const {kind, ...fields} = selection;
        const parsed = headless.readHeadlessAssetPlanningReadRequest({version,
          operation: kind === "plan-inputs" ? "assets.plan-inputs" : "assets.prepare-plan-change",
          input: {...target, ...(selection.kind === "plan-inputs" ? {selection: selection.query} : fields)}}, target.hostIncarnationId as HeadlessHostIncarnationId);
        return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
      }
      if (selection.kind === "composition-preview") {
        const parsed = headless.readHeadlessAssetCompositionPreviewRequest({version, operation: headless.HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION,
          input: {...target, selection: selection.preview}}, target.hostIncarnationId as HeadlessHostIncarnationId);
        return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
      }
      const {kind, ...selector} = selection;
      const parsed = headless.readHeadlessAssetMetadataRequest({version,
        operation: kind === "list" ? "assets.list" : "assets.read", input: {...target, ...selector}},
        target.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
    });
    const modelRecordId = z.string().refine(headless.isHeadlessModelRecordId);
    const modelSelection = z.discriminatedUnion("kind", [
      z.strictObject({kind: z.literal("inventory"), limit: z.number().int().min(1).max(headless.HEADLESS_MODEL_METADATA_LIMIT).optional(),
        cursor: modelRecordId.optional()}),
      z.strictObject({kind: z.literal("record"), modelRecordId}),
    ]);
    server.registerTool("aisb_model_metadata", {
      description: "Read recorded model metadata for this workspace. Select inventory (at most 32 per page) or one exact record. No files, paths, model cards, discovery, download, runtime or provider calls. Saved status proves no runtime readiness, supply verification, license or quality; both verification fields remain not-checked.",
      inputSchema: z.strictObject({...workspaceTarget, selection: modelSelection}), annotations: queryHints,
    }, ({selection, ...target}, context) => {
      const {kind, ...selector} = selection;
      const parsed = headless.readHeadlessModelMetadataRequest({version,
        operation: kind === "inventory" ? "models.inventory" : "models.record", input: {...target, ...selector}},
        target.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
    });
    const contextSettings = z.discriminatedUnion("kind", [
      contextPackSettings,
      contextRagSettings,
    ]);
    const contextRead = (operation: "context.models" | "context.preview-generation", input: {hostIncarnationId: string}, signal?: AbortSignal) => {
      const parsed = headless.readHeadlessContextReadRequest({version, operation, input}, input.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, signal) : invalidAuthoring();
    };
    server.registerTool("aisb_context_models", {
      description: "List at most 32 recorded model metadata entries in this workspace. No shared-file discovery, model warming or dependency install. Recorded status is not proof that a model is currently usable; runtime readiness remains not checked.",
      inputSchema: z.strictObject(workspaceTarget), annotations: queryHints,
    }, (input, context) => contextRead("context.models", input, context.mcpReq.signal));
    server.registerTool("aisb_preview_context_generation", {
      description: "Preview exact saved source files or immutable dataset versions with Context settings. Returns bounded hashes, sizes and settings, never source text or private paths. Starts no extraction, index, model or task. Approval and result review remain required; runtime readiness is not checked. Four sources of at most 4 MiB each and 1000 chunks.",
      inputSchema: z.strictObject({...workspaceTarget, name: z.string().min(1).max(120),
        sources: z.array(contextSource).min(1).max(headless.HEADLESS_CONTEXT_MAX_SOURCES), settings: contextSettings}), annotations: queryHints,
    }, (input, context) => contextRead("context.preview-generation", input, context.mcpReq.signal));
    const datasetSelection = z.discriminatedUnion("kind", [
      z.strictObject({kind: z.literal("task"), taskId: z.string().uuid()}),
      z.strictObject({kind: z.literal("plan-step"), fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
        step: z.number().int().min(1).max(headless.HEADLESS_MAX_BUILD_PLAN_STEPS)}),
    ]);
    server.registerTool("aisb_context_task", {
      description: "Poll one accepted Context task or recover its receipt from an exact known approved plan step. The owner validates completed output and returns only state, counts and a review fingerprint. No source text, paths, prompts or embeddings. Starts no new task and cannot approve, save, publish or adopt an uncertain attempt.",
      inputSchema: z.strictObject({...workspaceTarget, selection: datasetSelection}), annotations: queryHints,
    }, (input, context) => {
      const parsed = headless.readHeadlessContextTaskRequest({version, operation: "context.task", input},
        input.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
    });
    server.registerTool("aisb_preview_context_query", {
      description: "Prepare one exact local RAG question without storing or returning its text. Takes a saved RAG reference, a question of at most 2000 characters, explicit CPU/CUDA and up to20 results. Returns only the exact question hash, recorded model/source metadata and not-checked readiness. Reads no source bytes and starts no model/runtime/task. Preview is not execution or result-sharing approval.",
      inputSchema: z.strictObject({...workspaceTarget, reference: savedContextReference.extend({kind: z.literal("rag-database")}),
        query: z.string().min(1).max(headless.HEADLESS_CONTEXT_QUERY_MAX_CHARACTERS).refine(headless.isHeadlessContextQuestion),
        maximumResults: z.number().int().min(1).max(20), embeddingDevice: z.enum(["cpu", "cuda"])}), annotations: queryHints,
    }, (input, context) => {
      const parsed = headless.readHeadlessContextQueryPreviewRequest({version, operation: "context.preview-query", input}, input.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
    });
    server.registerTool("aisb_preview_context_rebuild", {
      description: "Preview the original recorded sources, settings and model for one exact saved Context reference. Revalidates current workspace/artifact/model permission and recorded source/model identity. Reads no artifact bytes, paths, source text or embeddings and starts no model/runtime. Missing or changed lineage is unavailable. This metadata does not approve rebuilding, adopt the old task or verify physical readiness.",
      inputSchema: z.strictObject({...workspaceTarget, reference: savedContextReference}), annotations: queryHints,
    }, (input, context) => {
      const parsed = headless.readHeadlessContextRebuildRequest({version, operation: "context.preview-rebuild", input}, input.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
    });
    server.registerTool("aisb_read_context", {
      description: "Read bounded metadata for one exact saved Context ID in this workspace. Returns its causal saved reference, name, digest and counts. Reads no artifact bytes, source text, private paths or embeddings and starts no model/runtime. Byte availability remains not checked; this read grants no query, rebuild or window permission.",
      inputSchema: z.strictObject({...workspaceTarget, contextId: z.string().uuid()}), annotations: queryHints,
    }, (input, context) => {
      const parsed = headless.readHeadlessContextSavedRequest({version, operation: "context.saved", input}, input.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
    });
    server.registerTool("aisb_dataset_task_status", {
      description: "Read one accepted dataset task or recover its receipt from a known approved plan step. Returns only task identity and state. Unconfirmed reservations are not adopted or restarted. This read cannot prepare, approve, save or publish output.",
      inputSchema: z.strictObject({...workspaceTarget, selection: datasetSelection}), annotations: queryHints,
    }, (input, context) => {
      const parsed = headless.readHeadlessDatasetTaskStatusRequest({version, operation: "data.dataset-task-status", input},
        input.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
    });
    server.registerTool("aisb_dataset_task_review", {
      description: "Read bounded quality counts, split counts, report identity and save availability for an accepted dataset task. Returns no rows or samples. Processing must reach required result review first; this read cannot approve, save, publish or restart work.",
      inputSchema: z.strictObject({...workspaceTarget, selection: datasetSelection}), annotations: queryHints,
    }, (input, context) => {
      const parsed = headless.readHeadlessDatasetTaskReviewRequest({version, operation: "data.dataset-task-review", input},
        input.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
    });
    server.registerTool("aisb_preview_dataset_preparation", {
      description: "Preview exact completed local sources, provided-row mapping, split and quality settings. Reports metadata and fixed limits without reading source contents, starting processing or granting approval. At most four files of 4 MiB each; unknown local file licensing stays unknown.",
      inputSchema: z.strictObject({...workspaceTarget, ...datasetPreparation}),
      annotations: queryHints,
    }, (input, context) => {
      const parsed = headless.readHeadlessDatasetPreparationRequest({version, operation: "data.preview-dataset-preparation", input}, input.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
    });
    const datasetId = z.string().min(1).max(160).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);
    const query = (operation: "data.dataset-versions" | "data.compare-dataset-versions", input: {hostIncarnationId: string}, signal?: AbortSignal) => {
      const parsed = headless.parseHeadlessReadRequest({version, operation, input}, input.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, signal) : invalidAuthoring();
    };
    server.registerTool("aisb_dataset_versions", {
      description: "Inspect one to sixteen exact saved version IDs from the same dataset. Returns digests and counts in the requested order without scanning history or returning private recipes, paths or content.",
      inputSchema: z.strictObject({...workspaceTarget, datasetId, versionIds: z.array(datasetId).min(1).max(headless.HEADLESS_DATASET_VERSION_READ_LIMIT).refine(ids => new Set(ids).size === ids.length)}), annotations: queryHints,
    }, (input, context) => query("data.dataset-versions", input, context.mcpReq.signal));
    server.registerTool("aisb_compare_dataset_versions", {
      description: "Compare two exact saved versions of the same dataset in the approved workspace. Returns only change flags, counts and artifact roles. Starts no preparation or model task.",
      inputSchema: z.strictObject({...workspaceTarget, fromVersionId: datasetId, toVersionId: datasetId}), annotations: queryHints,
    }, (input, context) => query("data.compare-dataset-versions", input, context.mcpReq.signal));
  }
  if (enablePlanReview) server.registerTool("aisb_ingestion_status", {
    description: "Read progress for one known ingestion task in the approved workspace. Returns counts and state without source contents, paths, or credentials.",
    inputSchema: z.strictObject({ ...workspaceTarget, taskId: ingestionId }), annotations: queryHints,
  }, (input, context) => {
    const parsed = headless.parseHeadlessReadRequest({version, operation: "data.ingestion-status", input}, input.hostIncarnationId as HeadlessHostIncarnationId);
    return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
  });
  const modelSourceManifest = z.strictObject({
    source: z.strictObject({provider: z.literal("huggingface"), modelId: z.string().min(3).max(193),
      revision: z.string().regex(/^[a-f0-9]{40}$/), format: z.literal("transformers-safetensors"),
      license: z.discriminatedUnion("kind", [z.strictObject({kind: z.literal("unknown")}),
        z.strictObject({kind: z.literal("provider-declared"), identifier: z.string().min(1).max(80).regex(/^[A-Za-z0-9][A-Za-z0-9+._-]{0,79}$/)})]),
      files: z.array(z.strictObject({path: z.string().min(1).max(512), sizeBytes: z.number().int().positive().max(20 * 1024 ** 3),
        integrity: z.discriminatedUnion("algorithm", [z.strictObject({algorithm: z.literal("sha256"), digest: z.string().regex(/^[a-f0-9]{64}$/)}),
          z.strictObject({algorithm: z.literal("git-blob-sha1"), digest: z.string().regex(/^[a-f0-9]{40}$/)})])})).min(3).max(64),
      totalBytes: z.number().int().positive().max(20 * 1024 ** 3), excludedFileCount: z.number().int().min(0).max(256),
      sourceVerification: z.literal("provider-metadata"), bytesVerification: z.literal("not-checked"), runtimeReadiness: z.literal("not-checked")}),
    manifestDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  });
  const designSummary = z.strictObject({editCount: z.number().int().min(1).max(24),
    addCount: z.number().int().min(0).max(24), configureCount: z.number().int().min(0).max(24),
    connectCount: z.number().int().min(0).max(24), moveCount: z.number().int().min(0).max(24), removeCount: z.number().int().min(0).max(24),
    removedInstanceCount: z.number().int().min(0).max(513), removedBindingCount: z.number().int().min(0).max(1024),
    validation: z.enum(["valid", "valid-with-warnings"])});
  const releaseTarget = {systemId, revisionId: z.string().min(1).max(160), buildId: z.string().min(1).max(160),
    buildRevision: positiveInteger, lockDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/), idempotencyKey,
    testTaskId: hostIncarnationId.optional()};
  const releaseResources = z.array(z.discriminatedUnion("kind", [
    z.strictObject({kind: z.literal("model-record"), instanceId: z.string().min(1).max(200), modelRecordId: z.string().min(1).max(160),
      modelRevisionDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/).optional()}),
    z.strictObject({kind: z.literal("asset-reference"), instanceId: z.string().min(1).max(200),
      reference: z.strictObject({kind: z.enum(asset.ASSET_REFERENCE_KINDS), id: z.string().min(1).max(200), version: z.string().min(1).max(128).optional()})}),
  ])).max(headless.HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT);
  const operationAction = z.enum(headless.HEADLESS_SYSTEM_OPERATION_ACTIONS),
    operationIdentity = z.string().min(1).max(160), operationDigest = z.string().regex(/^[a-f0-9]{64}$/),
    buildDigest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
  const operationLifecycle = z.strictObject({workspaceId, releaseId: operationIdentity, systemId, revisionId: operationIdentity,
    effects: z.literal("none"), executionReadiness: z.literal("not-checked"), operationalAuthority: z.literal("not-granted"),
    state: z.enum(["not-installed", "active-stopped", "inactive-stopped", "running", "recovering"]), revision: operationIdentity,
    eligibleActions: z.array(operationAction).max(6).refine(values => new Set(values).size === values.length),
    health: z.enum(["unknown", "starting", "ready", "not-ready", "unhealthy", "stopped"]), runtimeKind: z.enum(["visual", "service"]).optional()});
  const operationRelatedRelease = z.strictObject({workspaceId, systemId, revisionId: operationIdentity, effects: z.literal("none"),
    executionReadiness: z.literal("not-checked"), resources: releaseResources, kind: z.literal("release"), releaseId: operationIdentity,
    sourceBuildId: operationIdentity, lockDigest: buildDigest, releaseDigest: buildDigest,
    assurance: z.enum(["repeatable", "independently-reproduced", "not-verified"]), artifactCount: z.number().int().min(0).max(10000)});
  const step = z.discriminatedUnion("operation", [
    z.strictObject({operation: z.literal("systems.invoke-lifecycle"), releaseId: operationIdentity, action: operationAction,
      expectedRevision: operationIdentity, idempotencyKey, lifecycle: operationLifecycle, lockDigest: buildDigest, releaseDigest: buildDigest,
      hostPolicyDigest: operationDigest, operationPolicyDigest: operationDigest, preparationDigest: operationDigest,
      operationContextDigest: operationDigest, selectedRunDigest: operationDigest.nullable(), relatedRelease: operationRelatedRelease.nullable(),
      resources: releaseResources, limits: z.strictObject({maximumRunSeconds: positiveInteger, maximumMemoryMiB: positiveInteger,
        maximumOutputBytes: positiveInteger, maximumConcurrentRuns: positiveInteger})}),
    z.strictObject({operation: z.literal("systems.approve-release"), ...releaseTarget,
      releaseId: z.string().min(1).max(160), releaseDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
      artifactSetDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/), preparationDigest: z.string().regex(/^[a-f0-9]{64}$/),
      resources: releaseResources, destination: z.strictObject({kind: z.literal("workspace-release"), workspaceId}),
      compatibility: z.strictObject({deploymentProfiles: z.array(z.enum(assetImplementation.ASSET_IMPLEMENTATION_DEPLOYMENT_PROFILES)).min(1).max(4),
        hostApiVersion: z.string().min(1).max(160), runtimeAbiVersion: z.string().min(1).max(160).optional()}),
      requiredScopes: z.array(z.enum(headless.HEADLESS_SYSTEM_RELEASE_SCOPES)).min(5).max(6),
      summary: z.strictObject({outputCount: z.number().int().min(0).max(10000), evidenceCount: z.number().int().min(0).max(10000),
        resourceCount: z.number().int().min(0).max(headless.HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT), assurance: z.enum(["repeatable", "independently-reproduced", "not-verified"])}),
      recordedTest: z.strictObject({taskId: hostIncarnationId, profileId: z.literal(headless.HEADLESS_SYSTEM_TEST_PROFILE.id),
        manifestDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/), evidenceDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
        passed: z.number().int().min(6).max(8), notApplicable: z.number().int().min(0).max(2), integrity: z.literal("not-checked")}).nullable()}),
    z.strictObject({operation: z.literal("systems.test-build"), idempotencyKey, systemId,
      revisionId: z.string().min(1).max(160), buildId: z.string().min(1).max(160),
      lockDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/), manifestDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
      entityType: z.string().min(1).max(80).regex(/^[A-Za-z][A-Za-z0-9._:-]{0,79}$/), profileId: z.literal(headless.HEADLESS_SYSTEM_TEST_PROFILE.id)}),
    z.strictObject({operation: z.literal("systems.request-build"), ...savedRevision, idempotencyKey,
      profileDigest: z.string().regex(/^[a-f0-9]{64}$/), preparationDigest: z.string().regex(/^[a-f0-9]{64}$/),
      profile: z.strictObject({id: z.string().min(1), label: z.string().min(1),
        deploymentProfile: z.enum(assetImplementation.ASSET_IMPLEMENTATION_DEPLOYMENT_PROFILES)}),
      resources: z.array(z.discriminatedUnion("kind", [
        z.strictObject({kind: z.literal("model-record"), instanceId: z.string().min(1).max(200), modelRecordId: z.string().min(1).max(160),
          modelRevisionDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/).optional()}),
        z.strictObject({kind: z.literal("asset-reference"), instanceId: z.string().min(1).max(200),
          reference: z.strictObject({kind: z.enum(asset.ASSET_REFERENCE_KINDS), id: z.string().min(1).max(200), version: z.string().min(1).max(128).optional()})}),
      ])).max(headless.HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT),
      requiredScopes: z.array(z.enum(headless.HEADLESS_SYSTEM_BUILD_SCOPES)).min(5).max(6),
      summary: z.strictObject({instanceCount: z.number().int().min(0).max(5000), bindingCount: z.number().int().min(0).max(10000),
        resourceCount: z.number().int().min(0).max(headless.HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT), revisionNumber: positiveInteger})}),
    z.strictObject({operation: z.literal("systems.apply-edits"), ...savedRevision, edits: designEdits, idempotencyKey,
      previewDigest: z.string().regex(/^[a-f0-9]{64}$/), summary: designSummary,
      requiredScopes: z.array(z.enum(headless.HEADLESS_SYSTEM_DESIGN_SCOPES)).min(3).max(5)}),
    z.strictObject({operation: z.literal("models.download"), idempotencyKey, name: z.string().min(1).max(160),
      sourceManifest: modelSourceManifest, allowedOrigins: z.array(z.string().url()).min(1).max(4),
      maximumDurationSeconds: z.number().int().min(1).max(3600), inferenceMode: z.enum(["text2text", "causal", "chat", "text-to-image"]).optional()}),
    z.strictObject({operation: z.literal("models.train"), idempotencyKey, name: z.string().min(1).max(160),
      model: trainingModelReference, dataset: trainingDatasetReference, training: trainingSettings, resourcePolicy: trainingResourcePolicy}),
    ...(enableImageActions ? [
      z.strictObject({operation: z.literal("models.generate-image"), idempotencyKey, name: z.string().min(1).max(160),
        model: trainingModelReference, promptDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/), negativePromptDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/).optional(),
        checkpointReference: z.strictObject({workspaceId, modelRecordId: z.string().refine(headless.isHeadlessModelRecordId),
          updatedAt: z.string().refine(headless.isHeadlessModelTimestamp), fileName: z.string().min(1).max(240), byteLength: positiveInteger,
          sha256: z.string().regex(/^[a-f0-9]{64}$/)}),
        settings: z.strictObject({width: positiveInteger, height: positiveInteger, steps: positiveInteger, cfg: z.number(), seed: z.number().int(),
          numImages: positiveInteger, denoise: z.number().optional(), sampler: z.string().min(1).max(128).optional(), scheduler: z.string().min(1).max(128).optional()})}),
      z.strictObject({operation: z.literal("models.import-images"), idempotencyKey, name: z.string().min(1).max(160), taskId: hostIncarnationId,
        reviewDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/), images: z.array(z.strictObject({index: z.number().int().min(0).max(7), mediaType: z.literal("image/png"),
          width: z.number().int().min(64).max(4096), height: z.number().int().min(64).max(4096), byteLength: z.number().int().min(57).max(512 * 1024 * 1024), sha256: z.string().regex(/^[a-f0-9]{64}$/)})).min(1).max(8)}),
    ] : []),
    z.strictObject({operation: z.literal("models.save-training"), idempotencyKey, name: z.string().min(1).max(160),
      taskId: z.string().uuid(), candidateDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/)}),
    z.strictObject({operation: z.literal("models.save-download"), idempotencyKey, name: z.string().min(1).max(160),
      taskId: z.string().uuid(), sourceManifest: modelSourceManifest}),
    z.strictObject({operation: z.literal("context.query"), idempotencyKey, reference: savedContextReference.extend({kind: z.literal("rag-database")}),
      queryDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/), modelRecordId: z.string().min(1).max(160),
      modelUpdatedAt: z.string().datetime({offset: true}), maximumResults: z.number().int().min(1).max(20), embeddingDevice: z.enum(["cpu", "cuda"])}),
    z.strictObject({operation: z.literal("context.save-result"), idempotencyKey, taskId: z.string().uuid(),
      reportFingerprint: z.string().regex(/^[a-f0-9]{64}$/), name: z.string().min(1).max(120)}),
    z.strictObject({operation: z.literal("context.generate-rag"), idempotencyKey, name: z.string().min(1).max(120),
      sources: z.array(contextSource).min(1).max(headless.HEADLESS_CONTEXT_MAX_SOURCES), settings: contextRagSettings,
      rebuildOf: savedContextReference.optional()}),
    z.strictObject({operation: z.literal("context.generate-pack"), idempotencyKey, name: z.string().min(1).max(120),
      sources: z.array(contextSource).min(1).max(headless.HEADLESS_CONTEXT_MAX_SOURCES), settings: contextPackSettings,
      rebuildOf: savedContextReference.optional()}),
    z.strictObject({ operation: z.literal("systems.create"), ...create }),
    z.strictObject({ operation: z.literal("systems.rename"), ...rename }),
    z.strictObject({ operation: z.literal("systems.clone"), ...savedChange }),
    z.strictObject({ operation: z.literal("data.save-local-source"), ...localFileTarget, idempotencyKey }),
    z.strictObject({ operation: z.literal("data.save-provider-source"), ...localFileTarget, idempotencyKey }),
    z.strictObject({ operation: z.literal("data.prepare-local-dataset"), ...datasetPreparation, idempotencyKey }),
    z.strictObject({ operation: z.literal("data.save-prepared-dataset"), taskId: z.string().uuid(),
      reportFingerprint: z.string().regex(/^[a-f0-9]{64}$/), outputBaseName: z.string().min(1).max(160), idempotencyKey }),
    z.strictObject({operation: z.literal("assets.transition-draft"), idempotencyKey, change: assetDraftTransition, sourceFingerprint: z.string().regex(/^sha256:[a-f0-9]{64}$/)}),
    z.strictObject({operation: z.literal("assets.change-draft"), idempotencyKey, change: assetDraftChange, sourceFingerprint: z.string().regex(/^sha256:[a-f0-9]{64}$/)}),
    z.strictObject({operation: z.literal("assets.change-plan"), idempotencyKey, change: assetPlanChange,
      sourceFingerprint: z.string().regex(/^sha256:[a-f0-9]{64}$/)}),
    ...(allowWorkspaceActions ? [z.strictObject({operation: z.literal("workspaces.apply-action"), idempotencyKey,
      kind: z.enum(["create", "select"]), displayName: z.string().min(1).max(512).optional(),
      includeSystemFoundationAssets: z.boolean().optional(), targetWorkspaceId: workspaceId.optional(),
      foundation: z.strictObject({packId: z.string().min(1).max(96), packVersion: z.string().min(1).max(96)}).nullable()})] : []),
  ]);
  server.registerTool("aisb_plan_capabilities", {
    description: "Check which saved-system operations can be proposed in one current workspace. Use the corresponding template or saved revision as input. Plan execution requires approval." +
      (allowWorkspaceActions ? " Set includeWorkspaceActions to true to check Workspace actions and the current System Foundation reference." : ""),
    inputSchema: z.strictObject({...workspaceTarget, ...(allowWorkspaceActions ? {includeWorkspaceActions: z.literal(true).optional()} : {})}),
    annotations: queryHints,
  }, (input, context) => {
    if (!headless.isHeadlessHostIncarnationId(input.hostIncarnationId) || !workspace.isWorkspaceId(input.workspaceId))
      return invalidAuthoring();
    return invoke({version, operation:"plan.capabilities",
      input:{hostIncarnationId:input.hostIncarnationId, workspaceId:input.workspaceId,
        ...(allowWorkspaceActions && input.includeWorkspaceActions === true ? {includeWorkspaceActions: true as const} : {})}}, context.mcpReq.signal);
  });
  server.registerTool("aisb_preview_build_plan", {
    description: (allowLocalFileSave
      ? "Check proposed system changes, selected file saves, provided-row dataset preparation, reviewed dataset saves, Context generation/rebuild, separately reviewed Context saves and exact prepared asset-plan changes. Sources must already be saved. Asset changes require their prepared source fingerprint and a configured original owner; saving affects planning metadata only. A rebuildOf reference binds the original saved Context sources/settings/model and needs new approval; it replaces no saved artifact. RAG requires an approved installed embedding model. The preview identifies exact permissions and limits. Execution requires separate approval."
      : "Check proposed create, rename, and clone steps in order against current workspace data. Preview requires separate approval before execution.") +
      (allowWorkspaceActions ? managed
        ? " A Workspace action needs one step in its own plan. To use a different workspace, select it in Workspaces and reopen the assistant."
        : " A Workspace create or select needs one step in its own plan and current Desktop support." : ""),
    inputSchema: z.strictObject({ ...workspaceTarget, steps: z.array(step).min(1).max(headless.HEADLESS_MAX_BUILD_PLAN_STEPS) }),
    annotations: queryHints,
  }, async (input, context) => {
    if (!headless.isHeadlessHostIncarnationId(input.hostIncarnationId)) return invalidAuthoring();
    const proposal = headless.parseHeadlessBuildPlanProposal(input, input.hostIncarnationId, { allowLocalFileSave, allowProviderFileSave, allowLocalDatasetPreparation, allowDatasetResultSave, allowContextPackGeneration, allowContextRagGeneration, allowContextResultSave, allowContextQuery, allowModelDownload, allowModelReferenceSave, allowModelTraining, allowModelTrainingSave, allowModelImageGeneration, allowModelImageImport, allowAssetPlanChanges, allowAssetDraftChanges, allowAssetDraftTransitions, allowSystemDesignChanges, allowSystemBuilds, allowSystemTests, allowSystemReleases, allowSystemOperations, allowWorkspaceActions });
    if (!proposal.ok) return invalidAuthoring();
    const { scope, requests, preview } = proposal;

    const unavailable = { ok: false, code: "headless.unavailable" } as const;
    const deadline = AbortSignal.timeout(12_000);
    const signal = context.mcpReq.signal ? AbortSignal.any([deadline, context.mcpReq.signal]) : deadline;
    let templates: ReadonlySet<string> | undefined;
    const records = new Map<SystemBuilderSystemId, HeadlessSystemSummary>();
    for (const request of requests) {
      if (request.operation === "workspaces.apply-action") {
        const current = await forward?.({version, operation: "plan.capabilities", input: {...scope, includeWorkspaceActions: true}}, signal);
        const foundation = readHeadlessWorkspacePlanCapability(current, scope.workspaceId);
        if (!foundation) return toolResult(unavailable);
        if (managed && request.input.kind === "select" && request.input.targetWorkspaceId !== scope.workspaceId)
          return toolResult({ok: false, code: "headless.forbidden", message: "Select the destination in Workspaces and reopen the assistant."});
        if (request.input.kind === "create" && request.input.foundation && !isDeepStrictEqual(request.input.foundation, foundation))
          return toolResult({ok: false, code: "headless.stale"});
        continue;
      }
      if (request.operation === "models.generate-image") {
        if (!enableImageActions) return invalidAuthoring();
        const selected: headless.HeadlessImageReadRequest = {version, operation: "models.preview-image-inputs", input: {
          hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId, ...request.input.model,
          fileName: request.input.checkpointReference.fileName}};
        const raw = await forward?.(selected, signal);
        const result = headless.readHeadlessImageActionResult(raw, selected);
        if (!result.ok || result.operation !== "models.preview-image-inputs" || !isDeepStrictEqual(result.value.checkpointReference, request.input.checkpointReference)) return toolResult(unavailable);
        continue;
      }
      if (request.operation === "models.import-images") {
        if (!enableImageActions) return invalidAuthoring();
        const selected: headless.HeadlessImageReadRequest = {version, operation: "models.review-images", input: {
          hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId, taskId: request.input.taskId}};
        const result = headless.readHeadlessImageActionResult(await forward?.(selected, signal), selected);
        if (!result.ok || result.operation !== "models.review-images" || result.value.reviewDigest !== request.input.reviewDigest ||
            request.input.images.some(image => !isDeepStrictEqual(result.value.images[image.index], image))) return toolResult(unavailable);
        continue;
      }
      if (request.operation === "systems.apply-edits") {
        const original = headless.headlessOriginalSystemDesignRequest(request);
        const {previewDigest: _digest, ...target} = original.input;
        const selected = {version, operation: "systems.prepare-design-change", input: target} as const;
        const response = await forward?.(selected, signal);
        if (signal.aborted || !response?.ok || !("operation" in response) || response.operation !== selected.operation)
          return toolResult(signal.aborted || response?.ok ? unavailable : response ?? unavailable);
        try {
          const current = headless.readHeadlessPreparedSystemDesignChange(response.value, selected);
          if (!isDeepStrictEqual(current.proposal.request, original) ||
              !isDeepStrictEqual(current.requiredScopes, request.input.requiredScopes) ||
              !isDeepStrictEqual(current.summary, request.input.summary))
            return toolResult({ok: false, code: "headless.stale"});
        } catch {return toolResult({ok: false, code: "headless.stale"});}
        continue;
      }
      if (request.operation === "systems.invoke-lifecycle") {
        const selected = headless.headlessOriginalSystemOperationPreparation(request), response = await forward?.(selected, signal);
        if (signal.aborted || !response?.ok || !("operation" in response) || response.operation !== selected.operation)
          return toolResult(signal.aborted || response?.ok ? unavailable : response ?? unavailable);
        try {
          const current = headless.readHeadlessPreparedSystemOperation(response.value, selected);
          if (!isDeepStrictEqual(current, headless.headlessPreparedSystemOperationForPlan(request))) return toolResult({ok: false, code: "headless.stale"});
        } catch {return toolResult({ok: false, code: "headless.stale"});}
        continue;
      }
      if (request.operation === "systems.test-build") {
        const selected: HeadlessSystemLifecycleInputsRequest = {version, operation: "systems.lifecycle-inputs", input: {hostIncarnationId: scope.hostIncarnationId,
          workspaceId: scope.workspaceId, selection: {kind: "build" as const, buildId: request.input.buildId}}};
        const response = await forward?.(selected, signal);
        if (signal.aborted || !response?.ok || !("operation" in response) || response.operation !== selected.operation)
          return toolResult(signal.aborted || response?.ok ? unavailable : response ?? unavailable);
        try {
          const recorded = headless.readHeadlessSystemLifecycleInputs(response.value, selected), source = request.input;
          if (recorded.kind !== "build" || recorded.buildStatus !== "succeeded" || recorded.cancellationRequested ||
              recorded.systemId !== source.systemId || recorded.revisionId !== source.revisionId || recorded.lockDigest !== source.lockDigest ||
              recorded.manifestDigest !== source.manifestDigest || recorded.resources.some(resource => resource.kind === "model-record"))
            return toolResult({ok: false, code: "headless.stale"});
        } catch {return toolResult({ok: false, code: "headless.stale"});}
        // This confirms recorded identity only. Original approval and execution
        // independently verify artifacts, supported facets and entity schema.
        continue;
      }
      if (request.operation === "systems.approve-release") {
        const {releaseId: _release, releaseDigest: _digest, artifactSetDigest: _artifacts, preparationDigest: _preparation, resources: _resources, ...target} =
          headless.headlessOriginalSystemReleaseDraft(request).input;
        const selected = {version, operation: "systems.prepare-release", input: target} as const;
        const response = await forward?.(selected, signal);
        if (signal.aborted || !response?.ok || !("operation" in response) || response.operation !== selected.operation)
          return toolResult(signal.aborted || response?.ok ? unavailable : response ?? unavailable);
        try {
          const current = headless.readHeadlessPreparedSystemRelease(response.value, selected);
          if (!isDeepStrictEqual(current, headless.headlessPreparedSystemReleaseForPlan(request))) return toolResult({ok: false, code: "headless.stale"});
        } catch {return toolResult({ok: false, code: "headless.stale"});}
        continue;
      }
      if (request.operation === "systems.request-build") {
        const {profileDigest: _profileDigest, preparationDigest: _preparationDigest, resources: _resources,
          profile: _profile, requiredScopes: _scopes, summary: _summary, ...target} = request.input;
        const selected: HeadlessSystemBuildPreparationRequest = {version, operation: "systems.prepare-build", input: target};
        const response = await forward?.(selected, signal);
        if (signal.aborted || !response?.ok || !("operation" in response) || response.operation !== selected.operation)
          return toolResult(signal.aborted || response?.ok ? unavailable : response ?? unavailable);
        try {
          const current = headless.readHeadlessPreparedSystemBuild(response.value, selected);
          if (!isDeepStrictEqual(current, headless.headlessPreparedSystemBuildForPlan(request)))
            return toolResult({ok: false, code: "headless.stale"});
        } catch {return toolResult({ok: false, code: "headless.stale"});}
        continue;
      }
      if (request.operation === "assets.transition-draft") {
        const selected = {...request, operation: "assets.prepare-draft-transition" as const};
        const response = await forward?.(selected, signal);
        if (signal.aborted || !response?.ok || !("operation" in response) || response.operation !== selected.operation)
          return toolResult(signal.aborted || response?.ok ? unavailable : response ?? unavailable);
        try {
          headless.readHeadlessPreparedAssetDraftTransition(response.value, selected);
        } catch {return toolResult({ok: false, code: "headless.stale"});}
        continue;
      }
      if (request.operation === "assets.change-draft") {
        const selected = {...request, operation: "assets.prepare-draft-change" as const};
        const response = await forward?.(selected, signal);
        if (signal.aborted || !response?.ok || !("operation" in response) || response.operation !== selected.operation)
          return toolResult(signal.aborted || response?.ok ? unavailable : response ?? unavailable);
        try {
          headless.readHeadlessPreparedAssetDraftChange(response.value, selected);
        } catch {return toolResult({ok: false, code: "headless.stale"});}
        continue;
      }
      if (request.operation === "assets.change-plan") {
        const selected = {...request, operation: "assets.prepare-plan-change" as const};
        const response = await forward?.(selected, signal);
        if (signal.aborted || !response?.ok || !("operation" in response) || response.operation !== selected.operation)
          return toolResult(signal.aborted || response?.ok ? unavailable : response ?? unavailable);
        try {
          headless.readHeadlessPreparedAssetPlanChange(response.value, selected);
        } catch {return toolResult({ok: false, code: "headless.stale"});}
        continue;
      }
      if (request.operation === "models.train") {
        const selected = {hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId,
          model: request.input.model, dataset: request.input.dataset};
        const response = await forward?.({version, operation: "models.preview-training-inputs", input: selected}, signal);
        if (!response?.ok || !("operation" in response) || response.operation !== "models.preview-training-inputs")
          return toolResult(response?.ok ? unavailable : response ?? unavailable);
        const current = headless.readHeadlessModelTrainingInputsValue(response.value, selected);
        if (!current?.resourcePolicy || !isDeepStrictEqual(current.resourcePolicy, request.input.resourcePolicy))
          return toolResult({ok: false, code: "headless.stale"});
        continue;
      }
      if (request.operation === "models.save-training") {
        const selected = {hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId,
          selection: {kind: "task" as const, taskId: request.input.taskId}, mode: "current-files" as const};
        const response = await forward?.({version, operation: "models.review-training", input: selected}, signal);
        if (!response?.ok || !("operation" in response) || response.operation !== "models.review-training")
          return toolResult(response?.ok ? unavailable : response ?? unavailable);
        const current = headless.readHeadlessTrainingCompletionResult(response, selected);
        if (!current.ok || current.value.currentCandidate?.verification !== "sha256-current-local-v1" ||
            current.value.currentCandidate.candidateDigest !== request.input.candidateDigest)
          return toolResult({ok: false, code: "headless.stale"});
        continue;
      }
      if (request.operation === "models.download") {
        const selected = {hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId,
          modelId: request.input.sourceManifest.source.modelId, revision: request.input.sourceManifest.source.revision};
        const response = await forward?.({version, operation: "models.preview-source", input: selected}, signal);
        if (!response?.ok || !("operation" in response) || response.operation !== "models.preview-source")
          return toolResult(response?.ok ? unavailable : response ?? unavailable);
        const current = headless.readHeadlessModelSourcePreviewValue(response.value, selected);
        if (!current || current.manifestDigest !== request.input.sourceManifest.manifestDigest ||
            !isDeepStrictEqual(current.source, request.input.sourceManifest.source)) return toolResult({ok: false, code: "headless.stale"});
        continue;
      }
      if (request.operation === "models.save-download") {
        const selected = {hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId,
          selection: {kind: "task" as const, taskId: request.input.taskId}};
        const response = await forward?.({version, operation: "models.review-download", input: selected}, signal);
        if (!response?.ok || !("operation" in response) || response.operation !== "models.review-download")
          return toolResult(response?.ok ? unavailable : response ?? unavailable);
        const completion = headless.readHeadlessModelDownloadReviewValue(response.value, selected);
        if (!completion || completion.manifestDigest !== request.input.sourceManifest.manifestDigest ||
            completion.modelId !== request.input.sourceManifest.source.modelId || completion.revision !== request.input.sourceManifest.source.revision)
          return toolResult({ok: false, code: "headless.stale"});
        // Historical completion is only preview input. The host separately
        // checks original task/source and current Save authority. The saved
        // shared-cache reference grants no current-file or readiness proof.
        continue;
      }
      if (request.operation === "context.query") {
        const target = {hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId, reference: request.input.reference};
        const prior = await forward?.({version, operation: "context.preview-rebuild", input: target}, signal);
        if (!prior?.ok) return toolResult(prior ?? unavailable);
        const recorded = "operation" in prior && prior.operation === "context.preview-rebuild"
          ? headless.readHeadlessContextRebuildValue(prior.value, target) : undefined;
        if (!recorded || recorded.preview.settings.kind !== "rag-database" ||
            recorded.preview.settings.modelRecordId !== request.input.modelRecordId ||
            recorded.preview.settings.modelUpdatedAt !== request.input.modelUpdatedAt) return toolResult(unavailable);
        continue;
      }
      if (request.operation === "context.save-result") {
        const selection = {kind: "task", taskId: request.input.taskId} as const;
        const reviewed = await forward?.({version, operation: "context.task", input: {
          hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId, selection}}, signal);
        if (!reviewed?.ok) return toolResult(reviewed ?? unavailable);
        const report = headless.readHeadlessContextTaskValue(reviewed.value, selection)?.review;
        if (!report || !report.requiresExplicitSave || report.reportFingerprint !== request.input.reportFingerprint)
          return toolResult(unavailable);
        continue;
      }
      if (request.operation === "context.generate-pack" || request.operation === "context.generate-rag") {
        const {idempotencyKey: _key, rebuildOf, ...selected} = request.input;
        if (rebuildOf) {
          const target = {hostIncarnationId: selected.hostIncarnationId, workspaceId: selected.workspaceId, reference: rebuildOf};
          const prior = await forward?.({version, operation: "context.preview-rebuild", input: target}, signal);
          if (!prior?.ok) return toolResult(prior ?? unavailable);
          const recorded = "operation" in prior && prior.operation === "context.preview-rebuild"
            ? headless.readHeadlessContextRebuildValue(prior.value, target) : undefined;
          if (!recorded || !isDeepStrictEqual(selected.sources, recorded.preview.sources.map(source => source.reference)) ||
              !isDeepStrictEqual(selected.settings, recorded.preview.settings)) return toolResult(unavailable);
        }
        const preview = await forward?.({version, operation: "context.preview-generation", input: selected}, signal);
        if (!preview?.ok) return toolResult(preview ?? unavailable);
        if (!("operation" in preview) || preview.operation !== "context.preview-generation" ||
            !headless.readHeadlessContextPreview(preview.value, selected)) return toolResult(unavailable);
        continue;
      }
      if (request.operation === "data.save-prepared-dataset") {
        const reviewed = await forward?.({version, operation: "data.dataset-task-review", input: {
          hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId,
          selection: {kind: "task", taskId: request.input.taskId}}}, signal);
        if (!reviewed?.ok) return toolResult(reviewed ?? unavailable);
        const report = headless.readHeadlessDatasetTaskReviewValue(reviewed.value, {kind: "task", taskId: request.input.taskId})?.review;
        if (!report || !report.saveAvailable || !report.approvalAllowed || report.reportFingerprint !== request.input.reportFingerprint)
          return toolResult(unavailable);
        continue;
      }
      if (request.operation === "data.prepare-local-dataset") {
        const {idempotencyKey: _key, ...selected} = request.input;
        const preview = await forward?.({version, operation: "data.preview-dataset-preparation", input: selected}, signal);
        if (!preview?.ok) return toolResult(preview ?? unavailable);
        if (!headless.readHeadlessDatasetPreparationPreview(preview.value, selected)) return toolResult(unavailable);
        continue;
      }
      if (request.operation === "data.save-provider-source") {
        const { idempotencyKey: _key, ...selected } = request.input;
        const preview = await forward?.({ version, operation: "data.prepare-provider-file", input: selected }, signal);
        if (!preview?.ok) return toolResult(preview ?? unavailable);
        if (!headless.readHeadlessProviderFileImportResult(preview, selected).ok) return toolResult(unavailable);
        continue;
      }
      if (request.operation === "data.save-local-source") {
        const { idempotencyKey: _key, ...selected } = request.input;
        const preview = await forward?.({ version, operation: "data.prepare-local-file", input: selected }, signal);
        if (!preview?.ok) return toolResult(preview ?? unavailable);
        if (!headless.readHeadlessLocalFileImportResult(preview, selected).ok) return toolResult(unavailable);
        continue;
      }
      if (request.operation === "systems.create") {
        if (!templates) {
          const result = await forward?.({ version, operation: "templates.list", input: scope }, signal);
          if (!result?.ok) return toolResult(result ?? unavailable);
          if (!("operation" in result) || result.operation !== "templates.list" || !Array.isArray(result.value))
            return toolResult(unavailable);
          templates = new Set(result.value.map(({ templateId }) => templateId));
        }
        if (!templates.has(request.input.templateId)) return toolResult({ ok: false, code: "headless.not-found" });
        continue;
      }
      // Every non-system family must use its explicit preview above. Never
      // interpret an unsupported family as a saved-system edit.
      if (request.operation !== "systems.clone" && request.operation !== "systems.rename")
        return toolResult(unavailable);
      const { systemId, baseRecordRevision, baseRevisionId } = request.input;
      let record = records.get(systemId);
      if (!record) {
        const result = await forward?.({ version, operation: "systems.read", input: { ...scope, systemId } }, signal);
        if (!result?.ok) return toolResult(result ?? unavailable);
        if (!("operation" in result) || result.operation !== "systems.read") return toolResult(unavailable);
        // The existing read forwarder validates this response and its target.
        record = result.value as HeadlessSystemSummary;
        records.set(systemId, record);
      }
      if (record.systemId !== systemId || record.status === "archived")
        return toolResult({ ok: false, code: "headless.not-found" });
      if (record.revision !== baseRecordRevision || record.currentRevisionId !== baseRevisionId)
        return toolResult({ ok: false, code: "headless.stale" });
    }
    if (signal.aborted) return toolResult(unavailable);
    const fingerprint = createHash("sha256").update(JSON.stringify(preview), "utf8").digest("hex");
    return toolResult({ ok: true, value: { ...preview, fingerprint } });
  });
  if (enablePlanReview) {
    server.registerTool("aisb_preview_selected_local_file", {
      description: "Preview the type and size of a staged local file the user selected for this plan-review client. Preview leaves the file staged.",
      inputSchema: z.strictObject({ ...workspaceTarget, ...localFileTarget }),
      annotations: queryHints,
    }, (input, context) => {
      if (!headless.isHeadlessHostIncarnationId(input.hostIncarnationId)) return invalidAuthoring();
      const decoded = headless.readHeadlessLocalFileImportRequest({ version, operation: "data.prepare-local-file", input },
        input.hostIncarnationId);
      return decoded.ok ? invoke(decoded.request, context.mcpReq.signal) : invalidAuthoring();
    });
    server.registerTool("aisb_preview_selected_provider_file", {
      description: "Preview the file type and immutable revision of one repository file selected for this plan-review client. Import requires approval.",
      inputSchema: z.strictObject({ ...workspaceTarget, ...localFileTarget }),
      annotations: queryHints,
    }, (input, context) => {
      if (!headless.isHeadlessHostIncarnationId(input.hostIncarnationId)) return invalidAuthoring();
      const decoded = headless.readHeadlessProviderFileImportRequest({ version, operation: "data.prepare-provider-file", input },
        input.hostIncarnationId);
      return decoded.ok ? invoke(decoded.request, context.mcpReq.signal) : invalidAuthoring();
    });
    const fingerprint = z.string().length(64).regex(/^[a-f0-9]{64}$/);
    const reviewTarget = { ...workspaceTarget, fingerprint };
    const submit = { ...reviewTarget, steps: z.array(step).min(1).max(headless.HEADLESS_MAX_BUILD_PLAN_STEPS) };
    async function reviewPlan(operation: "plan.submit" | "plan.status", input: { hostIncarnationId: string }, signal?: AbortSignal) {
      if (!headless.isHeadlessHostIncarnationId(input.hostIncarnationId)) return invalidAuthoring();
      const raw = { version, operation, input };
      const decoded = headless.readHeadlessPlanReviewAgentRequest(raw, input.hostIncarnationId, { allowLocalFileSave, allowProviderFileSave, allowLocalDatasetPreparation, allowDatasetResultSave, allowContextPackGeneration, allowContextRagGeneration, allowContextResultSave, allowContextQuery, allowModelDownload, allowModelReferenceSave, allowModelTraining, allowModelTrainingSave, allowModelImageGeneration, allowModelImageImport, allowAssetPlanChanges, allowAssetDraftChanges, allowAssetDraftTransitions, allowSystemDesignChanges, allowSystemBuilds, allowSystemTests, allowSystemReleases, allowSystemOperations, allowWorkspaceActions });
      return decoded.ok ? invoke({ ...decoded.request, version }, signal) : invalidAuthoring();
    }
    server.registerTool("aisb_request_build_plan_approval", {
      description: "Send the exact preview for human review in the app. An exact retry returns the current decision and original deadline.",
      inputSchema: z.strictObject(submit), annotations: { ...writeHints, destructiveHint: false },
    }, (input, context) => reviewPlan("plan.submit", input, context.mcpReq.signal));
    server.registerTool("aisb_build_plan_approval_status", {
      description: "Read the app's current decision and expiry for one exact build-plan proposal.",
      inputSchema: z.strictObject(reviewTarget), annotations: queryHints,
    }, (input, context) => reviewPlan("plan.status", input, context.mcpReq.signal));
    server.registerTool("aisb_run_approved_build_step", {
      description: "Run the next exact approved change. To request Stop for an original System test, supply cancelTestTaskId with that task's original plan/step/approval revision. To cancel an accepted System build, supply its cancelBuildId with the original step/revision. Choose at most one of cancelTestTaskId, cancelBuildId or contextQuery. Cancel requires current ownership and scopes but does not renew approval or assert worker cleanup. For a new Context query, supply its exact approved transient contextQuery. Recover uncertain execution only with the same step/revision while approval is current." + (enableImageActions ? " Image support: provide imagePrompt with exact approved prompt/negativePrompt text for generation, or cancelImageTaskId with its original step/revision for Stop. Never combine these with another control or query. Image import has its own separate exact approval and accepts no prompt." : "") +
        (allowWorkspaceActions ? " For an approved Workspace action, set workspaceAction to true and use step 1 without another control." : ""),
      inputSchema: z.strictObject({ ...reviewTarget, approvalRevision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
        step: z.number().int().min(1).max(headless.HEADLESS_MAX_BUILD_PLAN_STEPS),
        ...(allowWorkspaceActions ? {workspaceAction: z.literal(true).optional()} : {}),
        contextQuery: z.string().min(1).max(headless.HEADLESS_CONTEXT_QUERY_MAX_CHARACTERS).optional(),
        cancelBuildId: z.string().length(36).refine(headless.isHeadlessHostIncarnationId, "Invalid accepted build ID").optional(),
        cancelTestTaskId: z.string().uuid().optional(),
        ...(enableImageActions ? {imagePrompt: z.strictObject({prompt: z.string().min(1).max(10000), negativePrompt: z.string().max(10000).optional()}).optional(),
          cancelImageTaskId: z.string().uuid().optional()} : {}) }),
      annotations: { ...writeHints, destructiveHint: true },
    }, (input, context) => {
      if (!headless.isHeadlessHostIncarnationId(input.hostIncarnationId)) return invalidAuthoring();
      const {contextQuery, cancelBuildId, cancelTestTaskId, imagePrompt, cancelImageTaskId, ...target} = input;
      if ([contextQuery, cancelBuildId, cancelTestTaskId, imagePrompt, cancelImageTaskId, target.workspaceAction].filter(value => value !== undefined).length > 1) return invalidAuthoring();
      if (cancelImageTaskId !== undefined) {
        const cancelled = headless.readHeadlessImageActionRequest({version, operation: "models.cancel-image", input: {...target, taskId: cancelImageTaskId}}, target.hostIncarnationId);
        return cancelled.ok ? invoke(cancelled.request, context.mcpReq.signal) : invalidAuthoring();
      }
      if (cancelTestTaskId !== undefined) {
        const cancelled = headless.readHeadlessSystemTestCancellationRequest({version, operation: "systems.cancel-test",
          input: {...target, taskId: cancelTestTaskId}}, target.hostIncarnationId);
        return cancelled.ok ? invoke(cancelled.request, context.mcpReq.signal) : invalidAuthoring();
      }
      if (cancelBuildId !== undefined) {
        if (contextQuery !== undefined) return invalidAuthoring();
        const cancelled = headless.readHeadlessSystemBuildCancellationRequest({version, operation: "systems.cancel-build",
          input: {...target, buildId: cancelBuildId}}, target.hostIncarnationId);
        return cancelled.ok ? invoke(cancelled.request, context.mcpReq.signal) : invalidAuthoring();
      }
      const decoded = headless.readHeadlessPlanStepRequest({ version, operation: "plan.run-step", input: target,
        ...(imagePrompt !== undefined ? {transient: imagePrompt} : contextQuery === undefined ? {} : {transient: {contextQuery}}) }, target.hostIncarnationId,
        {allowModelImageGeneration: enableImageActions, allowWorkspaceActions});
      return decoded.ok ? invoke(decoded.request, context.mcpReq.signal) : invalidAuthoring();
    });
  }
}

  const annotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
  const describeHost = "Describe the connected host, or use workspaceStatus to confirm read access to one selected active workspace.";
  server.registerTool("aisb_host_describe", {
    description: enableAppSettingsReadiness ? `${describeHost} Use settingsReadiness=true to read runtime preferences for the current app workspace.` : describeHost,
    inputSchema: z.strictObject({workspaceStatus: z.strictObject({hostIncarnationId, workspaceId}).optional(),
      ...(enableAppSettingsReadiness ? {settingsReadiness: z.literal(true).optional()} : {})}), annotations,
  }, async ({workspaceStatus, settingsReadiness}, context) => {
    if (settingsReadiness === true) {
      if (workspaceStatus) return invalidAuthoring();
      const signal = context.mcpReq.signal;
      const result = await forward?.(Object.freeze({version, operation: "app.settings-readiness", input: Object.freeze({})}), signal);
      const unavailable = {ok: false, code: "headless.unavailable"} as const;
      if (signal?.aborted || types.isProxy(result)) return toolResult(unavailable);
      try {
        const reply = readStrictPassiveRecord(result, ["ok", "code", "operation", "value"]);
        if (reply.ok === false && reply.code === "headless.forbidden") return toolResult({ok: false, code: "headless.forbidden"});
        if (reply.ok !== true || reply.operation !== "settings.readiness" || types.isProxy(reply.value)) return toolResult(unavailable);
        const fields = readStrictPassiveRecord(reply.value, ["hostIncarnationId", "workspaceId", "pythonDevice",
          "pythonDtype", "imageGpuType", "pythonRuntimeStatus"]);
        if (!headless.isHeadlessHostIncarnationId(fields.hostIncarnationId) || !workspace.isWorkspaceId(fields.workspaceId)) return toolResult(unavailable);
        const value = headless.readHeadlessSettingsReadinessValue(fields, {hostIncarnationId: fields.hostIncarnationId, workspaceId: fields.workspaceId});
        if (!value) return toolResult(unavailable);
        const {pythonDevice, pythonDtype, imageGpuType, pythonRuntimeStatus} = value;
        return toolResult({ok: true, operation: "settings.readiness", value: {pythonDevice, pythonDtype, imageGpuType, pythonRuntimeStatus}});
      } catch {return toolResult(unavailable);}
    }
    if (!workspaceStatus) return invoke({version, operation: "host.describe", input: {}}, context.mcpReq.signal);
    const parsed = headless.parseHeadlessReadRequest({version, operation: "workspaces.status", input: workspaceStatus},
      workspaceStatus.hostIncarnationId as HeadlessHostIncarnationId);
    if (!parsed.ok || parsed.request.operation !== "workspaces.status") return invalidAuthoring();
    const target = Object.freeze(parsed.request.input);
    const result = await forward?.(Object.freeze(parsed.request), context.mcpReq.signal);
    if (result?.ok === false) return toolResult(result);
    const value = result?.ok === true && "operation" in result && result.operation === "workspaces.status" && "value" in result
      ? headless.readHeadlessWorkspaceStatusValue(result.value, target) : undefined;
    return toolResult(value && !context.mcpReq.signal?.aborted
      ? {ok: true, operation: "workspaces.status", value} : {ok: false, code: "headless.unavailable"});
  });
  if (!managed) server.registerTool("aisb_list_workspaces", {
    description: "List the workspaces this paired client can read.",
    inputSchema: z.strictObject({ hostIncarnationId }), annotations,
  }, (input, context) => invoke({ version, operation: "workspaces.list", input: {
    hostIncarnationId: input.hostIncarnationId as HeadlessHostIncarnationId,
  } }, context.mcpReq.signal));
  if (!managed) server.registerTool("aisb_list_systems", {
    description: "List saved systems in one authorized workspace.",
    inputSchema: z.strictObject({ hostIncarnationId, workspaceId }), annotations,
  }, (input, context) => invoke({ version, operation: "systems.list", input: {
    hostIncarnationId: input.hostIncarnationId as HeadlessHostIncarnationId, workspaceId: input.workspaceId as WorkspaceId,
  } }, context.mcpReq.signal));
  const lifecycle = z.discriminatedUnion("kind", [
    z.strictObject({kind: z.literal("system"), systemId, revisionId: z.string().min(1).max(160)}),
    z.strictObject({kind: z.literal("build-preparation"), systemId, revisionId: z.string().min(1).max(160)}),
    z.strictObject({kind: z.literal("build"), buildId: z.string().min(1).max(160)}),
    z.strictObject({kind: z.literal("release"), releaseId: z.string().min(1).max(160)}),
  ]);
  const designChange = z.strictObject({systemId, baseRecordRevision: z.number().int().min(1),
    baseRevisionId: z.string().min(1).max(160), edits: createSystemSemanticEditSchemas().designEdits, idempotencyKey: z.string().uuid()});
  const buildRequest = z.strictObject({systemId, baseRecordRevision: z.number().int().min(1),
    baseRevisionId: z.string().min(1).max(160), idempotencyKey: z.string().uuid()});
  server.registerTool("aisb_read_system", {
    description: "Read one saved system using systemId. On a configured plan-review connection, lifecycle reads an exact saved system/revision, build-preparation, build ID or release ID; designChange prepares exact semantic edits to an exact current saved revision with an idempotency key. buildRequest prepares an exact saved revision for the host-selected build profile. systemTest reads one original scoped test task by task ID or plan/step. Specify exactly one selector: systemId, lifecycle, designChange, buildRequest, systemTest, releaseRequest, releaseComparison, publishedStatus or operationRequest. publishedStatus reads an exact published release lifecycle; operationRequest prepares one exact install, activate, deactivate, start, stop or uninstall action with its observed revision and a fresh idempotency key. Both require configured current plan-review access plus original runtime/resource permissions. They grant no approval, execution, physical integrity/readiness or window authority. A recorded manifest digest is metadata, not physical integrity or test readiness. Task status needs current original read authority and no renewed execution approval. Build preparation requires current WorkspaceRead, AssetRead, AssetWrite, ArtifactRead, ArtifactWrite and conditional ModelRead, and returns a bounded draft, profile label, counts and required scopes. It starts no build and grants no approval. Design preparation requires current AssetWrite plus original resource permissions and returns only the requested proposal, change/removal counts and required scopes. It performs no Save and grants no approval. Lifecycle replies contain only bounded original readiness, resource references and saved digests/counts. Private settings, source, artifact bytes, model discovery, installation and execution remain unavailable. effects stays none and executionReadiness stays not-checked. Saving, building, testing, publication and runtime require separate approval.",
    inputSchema: z.strictObject({hostIncarnationId, workspaceId, systemId: systemId.optional(), lifecycle: lifecycle.optional(), designChange: designChange.optional(), buildRequest: buildRequest.optional(), systemTest: systemTestSelection.optional(), releaseRequest: z.strictObject({systemId, revisionId: z.string().min(1).max(160), buildId: z.string().min(1).max(160), buildRevision: z.number().int().min(1), lockDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/), idempotencyKey: hostIncarnationId, testTaskId: hostIncarnationId.optional()}).optional(), releaseComparison: z.strictObject({leftReleaseId: z.string().min(1).max(160), rightReleaseId: z.string().min(1).max(160)}).optional(), publishedStatus: z.strictObject({releaseId: z.string().min(1).max(160)}).optional(), operationRequest: z.strictObject({releaseId: z.string().min(1).max(160), action: z.enum(["install", "activate", "deactivate", "start", "stop", "uninstall"]), expectedRevision: z.string().min(1).max(160), idempotencyKey: hostIncarnationId}).optional()})
      .refine(value => [value.systemId, value.lifecycle, value.designChange, value.buildRequest, value.systemTest, value.releaseRequest, value.releaseComparison, value.publishedStatus, value.operationRequest].filter(item => item !== undefined).length === 1, "Choose exactly one system, lifecycle, design, build, test, release preparation, release comparison, published status or operation proposal selector."), annotations,
  }, (input, context) => {
    if (input.publishedStatus !== undefined || input.operationRequest !== undefined) {
      if (!enablePlanReview) return toolResult({ok: false, code: "headless.forbidden"});
      const parsed = headless.readHeadlessSystemOperationReadRequest({version,
        operation: input.publishedStatus ? "systems.read-lifecycle" : "systems.prepare-operation",
        input: {hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId, ...(input.publishedStatus ?? input.operationRequest)}}, input.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
    }
    if (input.releaseRequest !== undefined || input.releaseComparison !== undefined) {
      if (!enablePlanReview) return toolResult({ok: false, code: "headless.forbidden"});
      const parsed = headless.readHeadlessSystemReleaseReadRequest({version,
        operation: input.releaseRequest ? "systems.prepare-release" : "systems.compare-releases",
        input: {hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId, ...(input.releaseRequest ?? input.releaseComparison)}}, input.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
    }
    if (input.systemTest !== undefined) {
      if (!enablePlanReview) return toolResult({ok: false, code: "headless.forbidden"});
      const parsed = headless.readHeadlessSystemTestTaskRequest({version, operation: "systems.test-task", input: {
        hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId, selection: input.systemTest}}, input.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
    }
    if (input.buildRequest !== undefined) {
      if (!enablePlanReview) return toolResult({ok: false, code: "headless.forbidden"});
      const parsed = headless.readHeadlessSystemBuildPreparationRequest({version, operation: "systems.prepare-build",
        input: {hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId, ...input.buildRequest}}, input.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
    }
    if (input.designChange !== undefined) {
      if (!enablePlanReview) return toolResult({ok: false, code: "headless.forbidden"});
      const parsed = headless.readHeadlessSystemDesignPreparationRequest({version, operation: "systems.prepare-design-change",
        input: {hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId, ...input.designChange}}, input.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
    }
    if (input.lifecycle !== undefined) {
      if (!enablePlanReview) return toolResult({ok: false, code: "headless.forbidden"});
      const parsed = headless.readHeadlessSystemLifecycleInputsRequest({version, operation: "systems.lifecycle-inputs",
        input: {hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId, selection: input.lifecycle}}, input.hostIncarnationId as HeadlessHostIncarnationId);
      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();
    }
    return invoke({version, operation: "systems.read", input: {
      hostIncarnationId: input.hostIncarnationId as HeadlessHostIncarnationId, workspaceId: input.workspaceId as WorkspaceId,
      systemId: input.systemId as SystemBuilderSystemId,
    }}, context.mcpReq.signal);
  });
  server.registerTool("aisb_list_templates", {
    description: "List the supported System Builder templates in one authorized workspace.",
    inputSchema: z.strictObject({ hostIncarnationId, workspaceId }), annotations,
  }, (input, context) => invoke({ version, operation: "templates.list", input: {
    hostIncarnationId: input.hostIncarnationId as HeadlessHostIncarnationId, workspaceId: input.workspaceId as WorkspaceId,
  } }, context.mcpReq.signal));
  if (!managed) server.registerTool("aisb_saved_system_snapshot", {
    description: "Read saved system references and a replay cursor in one authorized workspace. Does not read or change the UI.",
    inputSchema: z.strictObject({ hostIncarnationId, workspaceId }), annotations,
  }, (input, context) => invoke({ version, operation: "systems.snapshot", input: {
    hostIncarnationId: input.hostIncarnationId as HeadlessHostIncarnationId, workspaceId: input.workspaceId as WorkspaceId,
  } }, context.mcpReq.signal));
  if (!managed) server.registerTool("aisb_saved_system_changes", {
    description: "Read a bounded page of committed system changes. Use a fresh snapshot when the host says resync.",
    inputSchema: z.strictObject({ hostIncarnationId, workspaceId, cursor: z.strictObject({
      hostIncarnationId, scopeTag: z.string().length(64).regex(/^[a-f0-9]{64}$/), sequence: z.number().int().nonnegative(),
    }) }), annotations,
  }, (input, context) => {
    const cursor = headless.parseHeadlessChangeCursor(input.cursor);
    if (!cursor) return invalidAuthoring();
    return invoke({ version, operation: "systems.changes", input: {
      hostIncarnationId: input.hostIncarnationId as HeadlessHostIncarnationId, workspaceId: input.workspaceId as WorkspaceId, cursor,
    } }, context.mcpReq.signal);
  });
  if (!managed || !enablePlanReview) server.registerTool("aisb_list_workflows", {
    description: "Read the supported workflow metadata in the exact workspace; starts no work.",
    inputSchema: z.strictObject({ hostIncarnationId, workspaceId, sourceKind: z.enum(headless.HEADLESS_WORKFLOW_SOURCE_KINDS) }), annotations,
  }, (input, context) => invoke({ version, operation: "workflows.list", input: {
    ...input, hostIncarnationId: input.hostIncarnationId as HeadlessHostIncarnationId, workspaceId: input.workspaceId as WorkspaceId,
  } }, context.mcpReq.signal));
  if (!managed || !enablePlanReview) server.registerTool("aisb_prepare_workflow", {
    description: "Read exact source readiness, snapshot revision and approved read-field metadata. Does not invoke any action.",
    inputSchema: z.strictObject({ hostIncarnationId, workspaceId, profileId: workflowId, source: workflowSource }), annotations,
  }, (input, context) => invoke({ version, operation: "workflows.prepare", input: {
    ...input, hostIncarnationId: input.hostIncarnationId as HeadlessHostIncarnationId, workspaceId: input.workspaceId as WorkspaceId,
  } }, context.mcpReq.signal));
  if (!managed || !enablePlanReview) server.registerTool("aisb_read_conversation_task", {
    description: "Read the saved status of one exact conversation turn and its run; never starts or cancels it.",
    inputSchema: z.strictObject({ hostIncarnationId, workspaceId, sessionId: workflowId, turnId: workflowId }), annotations,
  }, (input, context) => invoke({ version, operation: "conversation-tasks.read", input: {
    ...input, hostIncarnationId: input.hostIncarnationId as HeadlessHostIncarnationId, workspaceId: input.workspaceId as WorkspaceId,
  } }, context.mcpReq.signal));
  if (enableAuthoring || enablePlanReview) addSystemBuilderTools(server);
  if (enablePresentation) addPresentationTools(server);
  if (enableConversation) registerHeadlessApprovedTurnTool(server, forward);
}

/** The existing send codec, without public discovery or any authority of its own. */
export function registerHeadlessApprovedTurnTool(server: HeadlessToolRegistrar, forward?: HeadlessCatalogForward): void {
  const hostIncarnationId = z.string().refine(headless.isHeadlessHostIncarnationId, "Invalid host ID");
  const workspaceId = z.string().refine(workspace.isWorkspaceId, "Invalid workspace ID");
  const workflowId = z.string().refine(headless.isHeadlessWorkflowId, "Invalid workflow ID");
  const version = headless.HEADLESS_CONTRACT_VERSION;
  server.registerTool(HEADLESS_APPROVED_TURN_TOOL, {
    description: "Send one message to an already approved conversation at its exact saved revisions. An uncertain reply never authorizes a new key; reconcile before retrying the same request.",
    inputSchema: z.strictObject({
      hostIncarnationId, workspaceId, planId: workflowId, planRevision: workflowId, sessionId: workflowId,
      snapshotRevision: workflowId, key: z.string().refine(headless.isHeadlessHostIncarnationId, "Invalid retry key"),
      text: z.string().min(1).max(2_000),
    }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, async (input, context) => {
    const decoded = headless.parseHeadlessApprovedTurnRequest({ version, operation: headless.HEADLESS_APPROVED_TURN_OPERATION, input });
    const result = decoded.ok ? await forward?.(decoded.request, context.mcpReq.signal) : {ok: false, code: "headless.invalid-request"};
    const reply = result ?? {ok: false, code: "headless.unavailable"};
    return {content: [{type: "text", text: JSON.stringify(reply)}], isError: !reply.ok};
  });
}
