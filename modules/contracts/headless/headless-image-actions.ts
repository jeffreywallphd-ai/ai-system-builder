import {copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";
import {isHeadlessModelRecordId, isHeadlessModelTimestamp} from "./headless-model-metadata";
import {readHeadlessImageCheckpointReference, type HeadlessImageCheckpointReference} from "./headless-model-image-plan";
import {readHeadlessModelImageImportPlanRequest, type HeadlessImageImportSelection} from "./headless-model-image-import-plan";
import type {HeadlessPlanStepTarget} from "./headless-plan-step-wire";
import {HEADLESS_MAX_BUILD_PLAN_STEPS} from "./headless-system-management";

export const HEADLESS_IMAGE_READ_OPERATIONS = ["models.preview-image-inputs", "models.image-plan", "models.image-task", "models.review-images"] as const;
export const HEADLESS_IMAGE_OPERATIONS = [...HEADLESS_IMAGE_READ_OPERATIONS,"models.generate-image","models.import-images","models.cancel-image"] as const;
export type HeadlessImageOperation=typeof HEADLESS_IMAGE_OPERATIONS[number];
export type HeadlessImageReadOperation = typeof HEADLESS_IMAGE_READ_OPERATIONS[number];
type Target = {readonly hostIncarnationId: HeadlessHostIncarnationId; readonly workspaceId: WorkspaceId};
export type HeadlessImageReadRequest = {readonly version: typeof HEADLESS_CONTRACT_VERSION} & (
  {readonly operation: "models.preview-image-inputs"; readonly input: Target & {
    readonly modelRecordId: string; readonly updatedAt: string; readonly fileName: string}} |
  {readonly operation: "models.image-plan"; readonly input: Target & {readonly fingerprint: string; readonly step: number}} |
  {readonly operation: "models.image-task" | "models.review-images"; readonly input: Target & {readonly taskId: string}});
export interface HeadlessImageCancellationRequest {
  readonly version: typeof HEADLESS_CONTRACT_VERSION; readonly operation: "models.cancel-image";
  readonly input: HeadlessPlanStepTarget & {readonly taskId: string};
}
export const HEADLESS_IMAGE_TASK_CONTROL_PATH = "/aisb-headless/v1/image-task-control";
export const MANAGED_HEADLESS_IMAGE_TASK_CONTROL_PATH = "/api/headless/agent/image-task-control";
type ImageStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled" | "unknown";
export type HeadlessImageActionResult = {readonly ok: false; readonly code: "headless.invalid-request" | "headless.host-changed" |
  "headless.forbidden" | "headless.unavailable" | "headless.stale"} |
  {readonly ok: true; readonly operation: "models.preview-image-inputs"; readonly value: {
    readonly workspaceId: WorkspaceId; readonly checkpointReference: HeadlessImageCheckpointReference;
    readonly verification: {readonly localBytes: "sha256-current-local"; readonly header: "safetensors-header-inspected";
      readonly supplier: "not-checked"; readonly runtimeReadiness: "not-checked"; readonly nativeCustody: "not-checked"}}} |
  {readonly ok: true; readonly operation: "models.image-plan"; readonly value: {readonly workspaceId: WorkspaceId;
    readonly fingerprint: string; readonly step: number; readonly taskId: string; readonly nativeCustody: "not-checked"}} |
  {readonly ok: true; readonly operation: "models.image-task"; readonly value: {readonly workspaceId: WorkspaceId; readonly taskId: string;
    readonly status: ImageStatus; readonly progress?: {readonly current?: number; readonly total?: number; readonly percent?: number}}} |
  {readonly ok: true; readonly operation: "models.review-images"; readonly value: {readonly workspaceId: WorkspaceId; readonly taskId: string;
    readonly reviewDigest: string; readonly images: readonly HeadlessImageImportSelection[]; readonly importApprovalRequired: true}} |
  {readonly ok: true; readonly operation: "models.cancel-image"; readonly value: {readonly workspaceId: WorkspaceId; readonly taskId: string;
    readonly status: ImageStatus; readonly cancelled: boolean; readonly replayed: boolean; readonly physicalCompletion: "not-proven"}};
export interface HeadlessImportedImageReference {
  readonly workspaceId: WorkspaceId; readonly taskId: string; readonly reviewDigest: string;
  readonly images: readonly {readonly index: number; readonly assetId: string; readonly artifactId: string;
    readonly mediaType: "image/png"; readonly source: "generated"}[];
}
const invalid = {ok: false, code: "headless.invalid-request"} as const;
const unavailable = {ok: false, code: "headless.unavailable"} as const;
const exact = (raw: unknown, keys: readonly string[]) => {
  const row = readStrictPassiveRecord(raw, keys);
  if (Object.keys(row).length !== keys.length) throw Error("Incomplete image action.");
  return row;
};
export const isHeadlessImageReadOperation = (raw: unknown): raw is HeadlessImageReadOperation =>
  HEADLESS_IMAGE_READ_OPERATIONS.some(operation => operation === raw);
export function readHeadlessImageActionRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const row = exact(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    if (row.version !== HEADLESS_CONTRACT_VERSION || !isHeadlessHostIncarnationId(host) || row.operation === "models.image-plan" ||
        !isHeadlessImageReadOperation(row.operation) && row.operation !== "models.cancel-image") return invalid;
    const keys = row.operation === "models.preview-image-inputs" ? ["modelRecordId", "updatedAt", "fileName"] :
      row.operation === "models.cancel-image" ? ["taskId", "fingerprint", "approvalRevision", "step"] : ["taskId"];
    const input = exact(row.input, ["hostIncarnationId", "workspaceId", ...keys]);
    if (!isHeadlessHostIncarnationId(input.hostIncarnationId) || !isWorkspaceId(input.workspaceId)) return invalid;
    if (input.hostIncarnationId !== host) return {ok: false, code: "headless.host-changed"} as const;
    if (row.operation === "models.preview-image-inputs") {
      if (!isHeadlessModelRecordId(input.modelRecordId) || !isHeadlessModelTimestamp(input.updatedAt) ||
          typeof input.fileName !== "string" || input.fileName.length > 240 ||
          !/^[A-Za-z0-9][A-Za-z0-9._-]*\.safetensors$/.test(input.fileName) || input.fileName.includes("..") || hasKnownPassiveCredential(input.fileName)) return invalid;
    } else if (!isHeadlessHostIncarnationId(input.taskId)) return invalid;
    if (row.operation === "models.cancel-image" &&
        (typeof input.fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(input.fingerprint) ||
        !integer(input.approvalRevision, 1, Number.MAX_SAFE_INTEGER) || !integer(input.step, 1, HEADLESS_MAX_BUILD_PLAN_STEPS))) return invalid;
    return {ok: true, request: Object.freeze({...row, input: Object.freeze(input)}) as unknown as
      Exclude<HeadlessImageReadRequest, {readonly operation: "models.image-plan"}> | HeadlessImageCancellationRequest} as const;
  } catch {return invalid;}
}
export function readHeadlessImageReadRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  // Plan lookup is metadata, never an original running-task control recipe.
  // Keep it out of the action decoder used to bind native held-job controls.
  try {
    const metadata = exact(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    if (metadata.operation === "models.image-plan") {
      const input = exact(metadata.input, ["hostIncarnationId", "workspaceId", "fingerprint", "step"]);
      if (metadata.version !== HEADLESS_CONTRACT_VERSION || !isHeadlessHostIncarnationId(host) || !isHeadlessHostIncarnationId(input.hostIncarnationId) ||
          !isWorkspaceId(input.workspaceId) || typeof input.fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(input.fingerprint) ||
          !integer(input.step, 1, HEADLESS_MAX_BUILD_PLAN_STEPS)) return invalid;
      if (input.hostIncarnationId !== host) return {ok: false, code: "headless.host-changed"} as const;
      return {ok: true, request: Object.freeze({version: HEADLESS_CONTRACT_VERSION, operation: "models.image-plan",
        input: Object.freeze({hostIncarnationId: host, workspaceId: input.workspaceId, fingerprint: input.fingerprint, step: input.step})})} as const;
    }
  } catch {return invalid;}
  const parsed = readHeadlessImageActionRequest(raw, host);
  return !parsed.ok ? parsed : parsed.request.operation === "models.cancel-image" ? invalid :
    {ok: true, request: parsed.request as HeadlessImageReadRequest} as const;
}
const integer = (raw: unknown, low: number, high: number): raw is number =>
  typeof raw === "number" && Number.isSafeInteger(raw) && raw >= low && raw <= high;
const status = (raw: unknown): raw is ImageStatus => ["queued", "running", "succeeded", "failed", "cancelled", "unknown"].includes(raw as string);
const identifier = (raw: unknown): raw is string => typeof raw === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(raw) && !hasKnownPassiveCredential(raw);
export function readHeadlessImportedImageReference(raw: unknown, workspaceId: WorkspaceId): HeadlessImportedImageReference | undefined {
  try {
    const row = exact(copyBoundedPassiveData(raw), ["workspaceId", "taskId", "reviewDigest", "images"]);
    if (row.workspaceId !== workspaceId || !isHeadlessHostIncarnationId(row.taskId) || typeof row.reviewDigest !== "string" ||
        !/^sha256:[a-f0-9]{64}$/.test(row.reviewDigest) || !Array.isArray(row.images) || row.images.length < 1 || row.images.length > 8) return;
    let previous = -1;
    const assets = new Set<string>(), artifacts = new Set<string>();
    const images = row.images.map(raw => {
      const image = exact(raw, ["index", "assetId", "artifactId", "mediaType", "source"]);
      // The original create-only image owner publishes this logical artifact
      // namespace. It is not a physical path or a general storage key.
      if (!integer(image.index, 0, 7) || image.index <= previous || !identifier(image.assetId) ||
          typeof image.artifactId !== "string" || !/^artifacts\/[a-f0-9]{64}$/.test(image.artifactId) ||
          assets.has(image.assetId) || artifacts.has(image.artifactId) || image.mediaType !== "image/png" || image.source !== "generated") throw Error("Invalid image reference.");
      previous = image.index; assets.add(image.assetId); artifacts.add(image.artifactId);
      return Object.freeze({index: image.index, assetId: image.assetId, artifactId: image.artifactId, mediaType: "image/png" as const, source: "generated" as const});
    });
    return Object.freeze({workspaceId, taskId: row.taskId, reviewDigest: row.reviewDigest, images: Object.freeze(images)});
  } catch {return;}
}
/** Correlate exact data only. This supplies no source ownership or permission. */
export function readHeadlessImageActionResult(raw: unknown, expected: HeadlessImageReadRequest | HeadlessImageCancellationRequest): HeadlessImageActionResult {
  try {
    const target = expected.operation === "models.cancel-image" ? readHeadlessImageActionRequest(expected, expected.input.hostIncarnationId) :
      readHeadlessImageReadRequest(expected, expected.input.hostIncarnationId); if (!target.ok) return unavailable;
    const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["ok", "code", "operation", "value"]);
    if (row.ok === false) return Object.keys(row).length === 2 &&
      ["headless.invalid-request", "headless.host-changed", "headless.forbidden", "headless.unavailable", "headless.stale"].includes(row.code as string)
      ? {ok: false, code: row.code} as HeadlessImageActionResult : unavailable;
    if (row.ok !== true || Object.keys(row).length !== 3 || row.operation !== expected.operation) return unavailable;
    const input = target.request.input;
    if (target.request.operation === "models.preview-image-inputs") {
      const value = exact(row.value, ["workspaceId", "checkpointReference", "verification"]), ref = readHeadlessImageCheckpointReference(value.checkpointReference);
      const query = target.request.input;
      if (!ref || value.workspaceId !== query.workspaceId || ref.workspaceId !== query.workspaceId || ref.modelRecordId !== query.modelRecordId ||
          ref.updatedAt !== query.updatedAt || ref.fileName !== query.fileName) return unavailable;
      const proof = exact(value.verification, ["localBytes", "header", "supplier", "runtimeReadiness", "nativeCustody"]);
      if (proof.localBytes !== "sha256-current-local" || proof.header !== "safetensors-header-inspected" ||
          proof.supplier !== "not-checked" || proof.runtimeReadiness !== "not-checked" || proof.nativeCustody !== "not-checked") return unavailable;
      return {ok: true, operation: "models.preview-image-inputs", value: {workspaceId: query.workspaceId, checkpointReference: ref,
        verification: {localBytes: "sha256-current-local", header: "safetensors-header-inspected", supplier: "not-checked", runtimeReadiness: "not-checked", nativeCustody: "not-checked"}}};
    }
    if (target.request.operation === "models.image-plan") {
      const query = target.request.input, value = exact(row.value, ["workspaceId", "fingerprint", "step", "taskId", "nativeCustody"]);
      return value.workspaceId === query.workspaceId && value.fingerprint === query.fingerprint && value.step === query.step &&
        isHeadlessHostIncarnationId(value.taskId) && value.nativeCustody === "not-checked" ? {ok: true, operation: "models.image-plan",
          value: {workspaceId: query.workspaceId, fingerprint: query.fingerprint, step: query.step, taskId: value.taskId, nativeCustody: "not-checked"}} : unavailable;
    }
    const value = readStrictPassiveRecord(row.value, ["workspaceId", "taskId", "status", "progress", "reviewDigest", "images", "importApprovalRequired", "cancelled", "replayed", "physicalCompletion"]);
    if (!("taskId" in input) || value.workspaceId !== input.workspaceId || value.taskId !== input.taskId) return unavailable;
    if (target.request.operation === "models.review-images") {
      if (Object.keys(value).length !== 5 || value.importApprovalRequired !== true) return unavailable;
      const parsed = readHeadlessModelImageImportPlanRequest({version: HEADLESS_CONTRACT_VERSION, operation: "models.import-images", input: {
        hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId, idempotencyKey: input.taskId,
        name: "Reviewed images", taskId: input.taskId, reviewDigest: value.reviewDigest, images: value.images}}, input.hostIncarnationId);
      return parsed.ok ? {ok: true, operation: "models.review-images", value: {workspaceId: input.workspaceId, taskId: input.taskId,
        reviewDigest: parsed.request.input.reviewDigest, images: parsed.request.input.images, importApprovalRequired: true}} : unavailable;
    }
    if (!status(value.status)) return unavailable;
    if (target.request.operation === "models.cancel-image") return Object.keys(value).length === 6 && typeof value.cancelled === "boolean" &&
      typeof value.replayed === "boolean" && value.physicalCompletion === "not-proven" ? {ok: true, operation: "models.cancel-image", value: {
        workspaceId: input.workspaceId, taskId: input.taskId, status: value.status, cancelled: value.cancelled, replayed: value.replayed, physicalCompletion: "not-proven"}} : unavailable;
    if (Object.keys(value).length !== ("progress" in value ? 4 : 3)) return unavailable;
    let progress: {current?: number; total?: number; percent?: number} | undefined;
    if ("progress" in value) {
      const values = readStrictPassiveRecord(value.progress, ["current", "total", "percent"]); progress = {};
      for (const key of ["current", "total", "percent"] as const) if (key in values) {
        const n = values[key]; if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > (key === "percent" ? 100 : Number.MAX_SAFE_INTEGER)) return unavailable;
        progress[key] = n;
      }
      if (!Object.keys(progress).length || progress.current !== undefined && progress.total !== undefined && progress.current > progress.total) return unavailable;
    }
    return {ok: true, operation: "models.image-task", value: {workspaceId: input.workspaceId, taskId: input.taskId, status: value.status, ...(progress ? {progress: Object.freeze(progress)} : {})}};
  } catch {return unavailable;}
}
