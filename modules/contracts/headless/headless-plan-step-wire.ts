import {readHeadlessAssetDraftTransitionReference, type HeadlessAssetDraftTransitionReference} from "./headless-asset-draft-transition";
import {readHeadlessSavedAssetDraftReference, type HeadlessSavedAssetDraftReference} from "./headless-asset-draft-change";
import { copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord } from "../shared";
import { isWorkspaceId, type WorkspaceId } from "../workspace";
import { isDesktopHeadlessFingerprint } from "./desktop-headless-pairing";
import { readHeadlessAuthoringWireResult, type HeadlessAuthoringWireResult } from "./headless-authoring-result";
import { readHeadlessLocalFileImportRequest, type HeadlessLocalFileImportRequest } from "./headless-data-local-file";
import { HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId } from "./headless-read-request";
import { hasHeadlessWorkspaceActionPlanCapability, HEADLESS_MAX_BUILD_PLAN_STEPS,
  type HeadlessBuildPlanCapabilities } from "./headless-system-management";
import {readHeadlessSavedDatasetReference, type HeadlessSavedDatasetReference} from "./headless-dataset-result-plan";
import {readHeadlessSavedContextReference, type HeadlessSavedContextReference} from "./headless-context-result-plan";
import {isHeadlessContextQuestion} from "./headless-context-query-preview";
import {readHeadlessSavedModelReference, type HeadlessSavedModelReference} from "./headless-model-download-plan";
import {readHeadlessSavedTrainingModelReference, type HeadlessSavedTrainingModelReference} from "./headless-model-training-plan";
import {readHeadlessSavedAssetPlanReference, type HeadlessSavedAssetPlanReference} from "./headless-asset-plan-change";
import {normalizeSystemBuildId, type SystemBuildId} from "../system-build";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId, type SystemBuilderSystemId, type SystemBuilderRevisionId} from "../system-builder";
import {readHeadlessSystemLifecycleIdentity} from "./headless-system-lifecycle-inputs";
import {readHeadlessSystemReleaseReference,type HeadlessSystemReleaseReference} from "./headless-system-release-reference";
import {readHeadlessSystemOperationReferenceProjection, type HeadlessSystemOperationReference} from "./headless-system-operation";
import {readHeadlessImportedImageReference, type HeadlessImportedImageReference} from "./headless-image-actions";
import type {HeadlessWorkspaceActionReference} from "./headless-workspace-action";

export const HEADLESS_PLAN_STEP_PATH = "/aisb-headless/v1/plan-step";
export const MANAGED_HEADLESS_PLAN_STEP_PATH = "/api/headless/agent/plan-step";
/** Response execution only: the existing 60-second worker startup plus bounded
 * application/transport overhead. Header/body/read deadlines stay independent. */
export const HEADLESS_PLAN_STEP_RESPONSE_TIMEOUT_MS = 75_000;
export const HEADLESS_PLAN_STEP_CLIENT_TIMEOUT_MS = 90_000;
export interface HeadlessPlanStepTarget {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly workspaceId: WorkspaceId;
  readonly fingerprint: string;
  readonly approvalRevision: number;
  readonly step: number;
  readonly workspaceAction?: true;
}
export type HeadlessPlanStepRequest = {
  readonly version: typeof HEADLESS_CONTRACT_VERSION;
  readonly operation: "plan.run-step";
  readonly input: HeadlessPlanStepTarget;
  /** Request-lifetime only. Never include in an effect, saved plan or diagnostic. */
  readonly transient?: {readonly contextQuery: string; readonly prompt?: never; readonly negativePrompt?: never} |
    {readonly contextQuery?: never; readonly prompt: string; readonly negativePrompt?: string};
};
type SavedEffect = Extract<Extract<HeadlessAuthoringWireResult, { ok: true }>["value"], { kind: "committed" | "replayed" }>;
type LocalFileReference = Pick<HeadlessLocalFileImportRequest["input"], "workspaceId" | "taskId" | "fileId" | "taskRevision">;
type SavedLocalFileEffect = { readonly kind: "committed" | "replayed"; readonly operation: "data.save-local-source" | "data.save-provider-source";
  readonly reference: LocalFileReference };
type PublishedSystemReleaseEffect = {readonly kind:"committed"|"replayed";readonly operation:"systems.approve-release";readonly reference:HeadlessSystemReleaseReference};
export type HeadlessCompletedSystemOperationEffect = {readonly kind: "completed" | "replayed"; readonly operation: "systems.invoke-lifecycle";
  readonly outcome: "succeeded" | "failed"; readonly reference: HeadlessSystemOperationReference};
type StartedLocalDatasetEffect = {readonly kind: "started" | "replayed"; readonly operation: "data.prepare-local-dataset";
  readonly reference: {readonly workspaceId: WorkspaceId; readonly taskId: string}};
type SavedDatasetEffect = {readonly kind: "committed" | "replayed"; readonly operation: "data.save-prepared-dataset";
  readonly reference: HeadlessSavedDatasetReference};
type SavedContextEffect = {readonly kind: "committed" | "replayed"; readonly operation: "context.save-result";
  readonly reference: HeadlessSavedContextReference};
type StartedContextPackEffect = {readonly kind: "started" | "replayed"; readonly operation: "context.generate-pack" | "context.generate-rag" | "context.query";
  readonly reference: {readonly workspaceId: WorkspaceId; readonly taskId: string}};
type StartedModelDownloadEffect = {readonly kind: "started" | "replayed"; readonly operation: "models.download";
  readonly reference: {readonly workspaceId: WorkspaceId; readonly taskId: string}};

type StartedModelTrainingEffect = {readonly kind: "started" | "replayed"; readonly operation: "models.train";
  readonly reference: {readonly workspaceId: WorkspaceId; readonly taskId: string}};

type StartedImageEffect = {readonly kind: "started" | "replayed"; readonly operation: "models.generate-image";
  readonly reference: {readonly workspaceId: WorkspaceId; readonly taskId: string}};
type ImportedImageEffect = {readonly kind: "committed" | "replayed"; readonly operation: "models.import-images";
  readonly reference: HeadlessImportedImageReference};
type SavedModelReferenceEffect = {readonly kind: "committed" | "replayed"; readonly operation: "models.save-download";
  readonly reference: HeadlessSavedModelReference};
type SavedTrainingModelEffect = {readonly kind: "committed" | "replayed"; readonly operation: "models.save-training";
  readonly reference: HeadlessSavedTrainingModelReference};
type SavedAssetPlanEffect = {readonly kind: "committed" | "replayed"; readonly operation: "assets.change-plan";
  readonly reference: HeadlessSavedAssetPlanReference};
type SavedAssetDraftEffect = {readonly kind: "committed" | "replayed"; readonly operation: "assets.change-draft"; readonly reference: HeadlessSavedAssetDraftReference};
type AssetDraftTransitionEffect = {readonly kind: "committed" | "replayed"; readonly operation: "assets.transition-draft"; readonly reference: HeadlessAssetDraftTransitionReference};
export type HeadlessStartedSystemBuildEffect = {readonly kind: "started" | "replayed"; readonly operation: "systems.request-build";
  readonly reference: {readonly workspaceId: WorkspaceId; readonly systemId: SystemBuilderSystemId;
    readonly revisionId: SystemBuilderRevisionId; readonly buildId: SystemBuildId}};
export type HeadlessStartedSystemTestEffect = {readonly kind: "started" | "replayed"; readonly operation: "systems.test-build";
  readonly reference: {readonly workspaceId: WorkspaceId; readonly taskId: string}};
type WorkspaceActionEffect = {readonly kind: "committed" | "replayed"; readonly operation: "workspaces.apply-action";
  readonly reference: HeadlessWorkspaceActionReference & {readonly sourceWorkspaceId: WorkspaceId}};
export type HeadlessPlanStepResult = Extract<HeadlessAuthoringWireResult, { ok: false }> |
  {readonly ok: false; readonly code: "headless.not-started"} |
  { readonly ok: true; readonly value: (WorkspaceActionEffect | StartedImageEffect | ImportedImageEffect | SavedEffect | SavedLocalFileEffect | PublishedSystemReleaseEffect | HeadlessCompletedSystemOperationEffect | StartedLocalDatasetEffect | SavedDatasetEffect | SavedContextEffect | StartedContextPackEffect | StartedModelDownloadEffect | StartedModelTrainingEffect | SavedModelReferenceEffect | SavedTrainingModelEffect | SavedAssetPlanEffect | SavedAssetDraftEffect | AssetDraftTransitionEffect | HeadlessStartedSystemBuildEffect | HeadlessStartedSystemTestEffect) & Pick<HeadlessPlanStepTarget, "fingerprint" | "step" | "approvalRevision"> &
    { readonly expiresAt: number } };

const invalid = { ok: false, code: "headless.invalid-request" } as const;
const unavailable = { ok: false, code: "headless.unavailable" } as const;

export function readHeadlessPlanStepRequest(value: unknown, expectedHost: HeadlessHostIncarnationId,
  options?: {readonly allowModelImageGeneration?: boolean; readonly allowWorkspaceActions?: boolean}):
  { readonly ok: true; readonly request: HeadlessPlanStepRequest } |
  { readonly ok: false; readonly code: "headless.invalid-request" | "headless.host-changed" } {
  try {
    // Copy public metadata separately. Private image text retains its existing
    // 10000-character image bound, instead of the 2048-character metadata bound.
    const supplied = readStrictPassiveRecord(value, ["version", "operation", "input", "transient"]);
    const {transient: privateText, ...metadata} = supplied;
    const outer = readStrictPassiveRecord(copyBoundedPassiveData(metadata), ["version", "operation", "input"]);
    const {version, operation, input} = outer;
    if (version !== HEADLESS_CONTRACT_VERSION || operation !== "plan.run-step") return invalid;
    const target = readStrictPassiveRecord(
      input, ["hostIncarnationId", "workspaceId", "fingerprint", "approvalRevision", "step", "workspaceAction"],
    );
    const {hostIncarnationId, workspaceId, fingerprint, approvalRevision, step, workspaceAction} = target;
    if (!isHeadlessHostIncarnationId(hostIncarnationId) || !isWorkspaceId(workspaceId) || !isDesktopHeadlessFingerprint(fingerprint) ||
        !strictPositiveInteger(approvalRevision) || !strictPositiveInteger(step) || step > HEADLESS_MAX_BUILD_PLAN_STEPS) return invalid;
    if (hostIncarnationId !== expectedHost) return { ok: false, code: "headless.host-changed" };
    if ("workspaceAction" in target && (workspaceAction !== true || !hasHeadlessWorkspaceActionPlanCapability(options) ||
        step !== 1 || "transient" in supplied)) return invalid;
    let transient: HeadlessPlanStepRequest["transient"];
    if ("transient" in supplied) {
      const data = readStrictPassiveRecord(privateText, ["contextQuery", "prompt", "negativePrompt"]);
      if ("contextQuery" in data) {
        if (Object.keys(data).length !== 1 || !isHeadlessContextQuestion(data.contextQuery)) return invalid;
        transient = {contextQuery: data.contextQuery};
      } else {
        if (options?.allowModelImageGeneration !== true) return invalid;
        const valid = (raw: unknown, empty = false): raw is string => typeof raw === "string" && raw.length <= 10000 &&
          (empty || raw.trim().length > 0) && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw) &&
          !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(raw);
        if (!valid(data.prompt) || "negativePrompt" in data && !valid(data.negativePrompt, true)) return invalid;
        transient = {prompt: data.prompt, ...("negativePrompt" in data ? {negativePrompt: data.negativePrompt as string} : {})};
      }
    }
    return { ok: true, request: { version, operation, input: { hostIncarnationId, workspaceId, fingerprint, approvalRevision, step,
      ...(workspaceAction === true ? {workspaceAction: true as const} : {}) },
      ...(transient ? {transient} : {}) } };
  } catch { return invalid; }
}

type LegacyPlanStepResult = Extract<HeadlessPlanStepResult, {ok: false}> |
  {readonly ok: true; readonly value: Exclude<Extract<HeadlessPlanStepResult, {ok: true}>["value"],
    {readonly operation: "systems.invoke-lifecycle" | "workspaces.apply-action"}>};
type NonOperationalCapabilities = Omit<HeadlessBuildPlanCapabilities, "allowSystemOperations" | "allowWorkspaceActions"> &
  {readonly allowSystemOperations: false; readonly allowWorkspaceActions?: false};

/** Only omitted options or an explicit false flag establish a legacy-only
 * result type. Structural erasure of an optional flag cannot prove it is off. */
export function readHeadlessPlanStepResult(value: unknown, exact: HeadlessPlanStepTarget,
  options?: undefined): LegacyPlanStepResult;
export function readHeadlessPlanStepResult(value: unknown, exact: HeadlessPlanStepTarget,
  options: NonOperationalCapabilities): LegacyPlanStepResult;
export function readHeadlessPlanStepResult(value: unknown, exact: HeadlessPlanStepTarget,
  options: HeadlessBuildPlanCapabilities | undefined): HeadlessPlanStepResult;
export function readHeadlessPlanStepResult(value: unknown, exact: HeadlessPlanStepTarget,
  options?: HeadlessBuildPlanCapabilities): HeadlessPlanStepResult {
  try {
    const raw = readStrictPassiveRecord(copyBoundedPassiveData(value), ["ok", "code", "value"]);
    if (raw.ok === false && !("value" in raw)) {
      if (raw.code === "headless.not-started" && Object.keys(raw).length === 2 &&
          (options?.allowContextPackGeneration === true || options?.allowContextRagGeneration === true || options?.allowContextQuery === true || options?.allowModelDownload === true || options?.allowModelTraining === true || options?.allowModelImageGeneration === true || options?.allowSystemBuilds === true || systemOperationsEnabled(options)))
        return {ok: false, code: "headless.not-started"};
      const fault = readHeadlessAuthoringWireResult({ ok: false, code: raw.code });
      return fault.ok ? unavailable : fault;
    }
    if (raw.ok !== true || "code" in raw) return unavailable;
    const body = readStrictPassiveRecord(raw.value, ["fingerprint", "step", "approvalRevision", "expiresAt", "kind", "reference", "operation", "outcome"]);
    const { fingerprint, step, approvalRevision, expiresAt, kind, reference, outcome, ...operationField } = body;
    if (fingerprint !== exact.fingerprint || step !== exact.step || approvalRevision !== exact.approvalRevision ||
        !strictPositiveInteger(expiresAt)) return unavailable;
    if (exact.workspaceAction === true && operationField.operation !== "workspaces.apply-action") return unavailable;
    if (operationField.operation === "systems.invoke-lifecycle") {
      if (!systemOperationsEnabled(options) || (kind !== "completed" && kind !== "replayed") || (outcome !== "succeeded" && outcome !== "failed")) return unavailable;
      const saved = readHeadlessSystemOperationReferenceProjection(reference, {hostIncarnationId: exact.hostIncarnationId, workspaceId: exact.workspaceId});
      return {ok: true, value: {kind, operation: "systems.invoke-lifecycle", outcome, reference: saved, fingerprint, step, approvalRevision, expiresAt}};
    }
    // Outcome/completed belong only to the explicitly supported lifecycle
    // variant. Older replies retain their original exact field/kind sets.
    if ("outcome" in body || (kind !== "committed" && kind !== "replayed" && kind !== "started")) return unavailable;
    if ("operation" in operationField) {
      const operation = operationField.operation;
      if (operation === "workspaces.apply-action") {
        if (!hasHeadlessWorkspaceActionPlanCapability(options) || exact.workspaceAction !== true || step !== 1 ||
            (kind !== "committed" && kind !== "replayed")) return unavailable;
        const saved = readStrictPassiveRecord(reference, ["kind", "sourceWorkspaceId", "workspaceId"]);
        if (saved.sourceWorkspaceId !== exact.workspaceId || !isWorkspaceId(saved.workspaceId) || hasKnownPassiveCredential(saved.workspaceId) ||
            (saved.kind !== "create" && saved.kind !== "select") || (saved.kind === "create" && saved.workspaceId === exact.workspaceId)) return unavailable;
        return {ok: true, value: {kind, operation, fingerprint, step, approvalRevision, expiresAt,
          reference: {kind: saved.kind, sourceWorkspaceId: exact.workspaceId, workspaceId: saved.workspaceId}}};
      }
      if (operation === "models.import-images") {
        if (options?.allowModelImageImport !== true || kind !== "committed" && kind !== "replayed") return unavailable;
        const saved = readHeadlessImportedImageReference(reference, exact.workspaceId);
        return saved ? {ok: true, value: {kind, operation, fingerprint, step, approvalRevision, expiresAt, reference: saved}} : unavailable;
      }
      if (operation === "models.generate-image") {
        if (options?.allowModelImageGeneration !== true || kind !== "started" && kind !== "replayed") return unavailable;
        const saved = readStrictPassiveRecord(reference, ["workspaceId", "taskId"]);
        if (Object.keys(saved).length !== 2 || saved.workspaceId !== exact.workspaceId || !isHeadlessHostIncarnationId(saved.taskId)) return unavailable;
        return {ok: true, value: {kind, operation, fingerprint, step, approvalRevision, expiresAt, reference: {workspaceId: exact.workspaceId, taskId: saved.taskId}}};
      }
      if(operation==="systems.approve-release") {
        if(options?.allowSystemReleases!==true||(kind!=="committed"&&kind!=="replayed"))return unavailable;
        const saved=readHeadlessSystemReleaseReference(reference);
        return saved.workspaceId===exact.workspaceId?{ok:true,value:{kind,operation,fingerprint,step,approvalRevision,expiresAt,reference:saved}}:unavailable;
      }
      if (operation === "systems.test-build") {
        if (options?.allowSystemTests !== true || (kind !== "started" && kind !== "replayed")) return unavailable;
        const data = readStrictPassiveRecord(reference, ["workspaceId", "taskId"]);
        if (Object.keys(data).length !== 2 || data.workspaceId !== exact.workspaceId || !isHeadlessHostIncarnationId(data.taskId)) return unavailable;
        return {ok: true, value: {kind, operation, fingerprint, step, approvalRevision, expiresAt,
          reference: {workspaceId: exact.workspaceId, taskId: data.taskId}}};
      }
      if (operation === "systems.request-build") {
        if (options?.allowSystemBuilds !== true || (kind !== "started" && kind !== "replayed")) return unavailable;
        const data = readStrictPassiveRecord(reference, ["workspaceId", "systemId", "revisionId", "buildId"]);
        if (Object.keys(data).length !== 4 || data.workspaceId !== exact.workspaceId) return unavailable;
        const systemId = readHeadlessSystemLifecycleIdentity(data.systemId), revisionId = readHeadlessSystemLifecycleIdentity(data.revisionId),
          buildId = readHeadlessSystemLifecycleIdentity(data.buildId);
        if (normalizeSystemBuilderSystemId(systemId) !== systemId || normalizeSystemBuilderRevisionId(revisionId) !== revisionId ||
            normalizeSystemBuildId(buildId) !== buildId) return unavailable;
        return {ok: true, value: {kind, operation, fingerprint, step, approvalRevision, expiresAt,
          reference: {workspaceId: exact.workspaceId, systemId: normalizeSystemBuilderSystemId(systemId),
            revisionId: normalizeSystemBuilderRevisionId(revisionId), buildId: normalizeSystemBuildId(buildId)}}};
      }
      if (operation === "assets.transition-draft") {
        if (options?.allowAssetDraftTransitions !== true || (kind !== "committed" && kind !== "replayed")) return unavailable;
        const saved = readHeadlessAssetDraftTransitionReference(reference);
        return saved.workspaceId === exact.workspaceId ? {ok: true, value: {kind, operation, fingerprint, step, approvalRevision,
          expiresAt, reference: saved}} : unavailable;
      }
      if (operation === "assets.change-draft") {
        if (options?.allowAssetDraftChanges !== true || (kind !== "committed" && kind !== "replayed")) return unavailable;
        const saved = readHeadlessSavedAssetDraftReference(reference);
        return saved.workspaceId === exact.workspaceId ? {ok: true, value: {kind, operation, fingerprint, step, approvalRevision,
          expiresAt, reference: saved}} : unavailable;
      }
      if (operation === "assets.change-plan") {
        if (options?.allowAssetPlanChanges !== true || (kind !== "committed" && kind !== "replayed")) return unavailable;
        const saved = readHeadlessSavedAssetPlanReference(reference);
        return saved.workspaceId === exact.workspaceId ? {ok: true, value: {kind, operation, fingerprint, step, approvalRevision,
          expiresAt, reference: saved}} : unavailable;
      }
      if (operation === "models.save-training") {
        if (options?.allowModelTrainingSave !== true || (kind !== "committed" && kind !== "replayed")) return unavailable;
        const saved = readHeadlessSavedTrainingModelReference(reference, exact.workspaceId);
        return saved ? {ok: true, value: {kind, operation, fingerprint, step, approvalRevision, expiresAt, reference: saved}} : unavailable;
      }
      if (operation === "models.save-download") {
        if (options?.allowModelReferenceSave !== true || (kind !== "committed" && kind !== "replayed")) return unavailable;
        const saved = readHeadlessSavedModelReference(reference, exact.workspaceId);
        return saved ? {ok: true, value: {kind, operation, fingerprint, step, approvalRevision, expiresAt, reference: saved}} : unavailable;
      }
      if (operation === "models.download" || operation === "models.train") {
        if ((operation === "models.download" ? options?.allowModelDownload !== true : options?.allowModelTraining !== true) ||
            (kind !== "started" && kind !== "replayed")) return unavailable;
        const fields = readStrictPassiveRecord(reference, ["workspaceId", "taskId"]);
        if (fields.workspaceId !== exact.workspaceId || !isHeadlessHostIncarnationId(fields.taskId)) return unavailable;
        return {ok: true, value: {kind, operation, fingerprint, step, approvalRevision, expiresAt,
          reference: {workspaceId: exact.workspaceId, taskId: fields.taskId}}};
      }
      if (operation === "context.save-result") {
        if (!options?.allowContextResultSave || (kind !== "committed" && kind !== "replayed")) return unavailable;
        const exactReference = readHeadlessSavedContextReference(reference, exact.workspaceId);
        return exactReference ? {ok: true, value: {kind, operation, fingerprint, step, approvalRevision, expiresAt,
          reference: exactReference}} : unavailable;
      }
      if (operation === "context.generate-pack" || operation === "context.generate-rag" || operation === "context.query") {
        if ((operation === "context.query" ? !options?.allowContextQuery : operation === "context.generate-pack" ? !options?.allowContextPackGeneration : !options?.allowContextRagGeneration) ||
            (kind !== "started" && kind !== "replayed")) return unavailable;
        const fields = readStrictPassiveRecord(reference, ["workspaceId", "taskId"]);
        if (fields.workspaceId !== exact.workspaceId || !isHeadlessHostIncarnationId(fields.taskId)) return unavailable;
        return {ok: true, value: {kind, operation, fingerprint, step, approvalRevision, expiresAt,
          reference: {workspaceId: exact.workspaceId, taskId: fields.taskId}}};
      }
      if (operation === "data.save-prepared-dataset") {
        if (!options?.allowDatasetResultSave || (kind !== "committed" && kind !== "replayed")) return unavailable;
        const exactReference = readHeadlessSavedDatasetReference(reference, exact.workspaceId);
        return exactReference ? {ok: true, value: {kind, operation, fingerprint, step, approvalRevision, expiresAt,
          reference: exactReference}} : unavailable;
      }
      if (operation === "data.prepare-local-dataset") {
        if (!options?.allowLocalDatasetPreparation || (kind !== "started" && kind !== "replayed")) return unavailable;
        const fields = readStrictPassiveRecord(reference, ["workspaceId", "taskId"]);
        if (fields.workspaceId !== exact.workspaceId || !isHeadlessHostIncarnationId(fields.taskId)) return unavailable;
        return {ok: true, value: {kind, operation, fingerprint, step, approvalRevision, expiresAt,
          reference: {workspaceId: exact.workspaceId, taskId: fields.taskId}}};
      }
      if (kind === "started") return unavailable;
      if (operation !== "data.save-local-source" && operation !== "data.save-provider-source") return unavailable;
      if ((operation === "data.save-local-source" && !options?.allowLocalFileSave) ||
          (operation === "data.save-provider-source" && !options?.allowProviderFileSave)) return unavailable;
      const fields = readStrictPassiveRecord(reference, ["workspaceId", "taskId", "fileId", "taskRevision"]);
      const parsed = readHeadlessLocalFileImportRequest({ version: HEADLESS_CONTRACT_VERSION,
        operation: "data.prepare-local-file", input: { ...fields, hostIncarnationId: exact.hostIncarnationId },
      }, exact.hostIncarnationId);
      if (!parsed.ok || parsed.request.input.workspaceId !== exact.workspaceId) return unavailable;
      const { workspaceId, taskId, fileId, taskRevision } = parsed.request.input;
      return { ok: true, value: { kind, operation, fingerprint, step, approvalRevision, expiresAt,
        reference: { workspaceId, taskId, fileId, taskRevision } } };
    }
    const receipt = readHeadlessAuthoringWireResult({ ok: true, value: { kind, reference } });
    if (!receipt.ok || (receipt.value.kind !== "committed" && receipt.value.kind !== "replayed")) return unavailable;
    return { ok: true, value: { ...receipt.value, fingerprint, step, approvalRevision, expiresAt } };
  } catch { return unavailable; }
}

function strictPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function systemOperationsEnabled(options: HeadlessBuildPlanCapabilities | undefined): boolean {
  const flag = options && Object.getOwnPropertyDescriptor(options, "allowSystemOperations");
  return Boolean(flag && "value" in flag && flag.value === true);
}
