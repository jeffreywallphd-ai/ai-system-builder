/** Private original Model metadata only; no filesystem access or runtime work. */
import {createHash} from "node:crypto";
import {isAbsolute} from "node:path";
import {types} from "node:util";
import {copyBoundedPassiveData, readStrictPassiveRecord} from "../../../contracts/shared";
import {isWorkspaceId} from "../../../contracts/workspace";
import {normalizeDownloadModelRequest, normalizeRegisterDownloadedModelRequest, normalizeModelInventoryRecord,
  type RegisterDownloadedModelRequest, type ModelInventoryRecord} from "../../../contracts/model";
import type {ModelDownloadRegistrationTarget, ModelDownloadRegistrationSelection, ModelMutationPolicyContext,
  RegisterDownloadedModelIfCurrentRequest} from "../../../application/ports/model";

export const unavailableDownloadRegistration = () => new Error("The original model registration is unavailable.");
const text = (value: unknown): value is string => typeof value === "string" && !!value.trim() &&
  value.length <= 2048 && !/[\u0000-\u001f\u007f]/.test(value);
function passive<T>(value: T): T {
  let nodes = 0;
  const inspect = (input: unknown, depth: number): void => {
    if (++nodes > 4096 || depth > 12) throw unavailableDownloadRegistration();
    if (!input || typeof input !== "object") return;
    if (types.isProxy(input)) throw unavailableDownloadRegistration();
    const prototype = Object.getPrototypeOf(input);
    if (Array.isArray(input) ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null)
      throw unavailableDownloadRegistration();
    const keys = Reflect.ownKeys(input);
    if (keys.length > (Array.isArray(input) ? 1025 : 128)) throw unavailableDownloadRegistration();
    for (const key of keys) {
      const field = Object.getOwnPropertyDescriptor(input, key);
      if (!field || !("value" in field)) throw unavailableDownloadRegistration();
      inspect(field.value, depth + 1);
    }
  };
  inspect(value, 0);
  const freeze = (input: unknown): unknown => {
    if (input && typeof input === "object") {for (const child of Object.values(input)) freeze(child); Object.freeze(input);}
    return input;
  };
  return freeze(copyBoundedPassiveData(value)) as T;
}

export function downloadRecordId(request: Pick<RegisterDownloadedModelRequest, "modelRecordId" | "provider" | "modelId" | "localPath" | "displayName">): string {
  return request.modelRecordId ?? "model_" + createHash("sha256")
    .update(`downloaded:${request.provider}:${request.modelId ?? request.localPath ?? request.displayName}`).digest("hex").slice(0, 16);
}

export function captureDownloadRegistrationTarget(raw: ModelDownloadRegistrationTarget): ModelDownloadRegistrationTarget {
  const value = readStrictPassiveRecord(passive(raw), ["workspaceId", "modelRecordId", "provider", "modelId"]);
  if (!isWorkspaceId(value.workspaceId) || !text(value.modelId) ||
      value.modelRecordId !== undefined && (!text(value.modelRecordId) || value.modelRecordId.trim() !== value.modelRecordId))
    throw unavailableDownloadRegistration();
  const normalized = normalizeDownloadModelRequest(value as unknown as Parameters<typeof normalizeDownloadModelRequest>[0]);
  if (normalized.workspaceId !== value.workspaceId || normalized.provider !== value.provider || normalized.modelId !== value.modelId)
    throw unavailableDownloadRegistration();
  return Object.freeze({workspaceId: value.workspaceId, provider: normalized.provider, modelId: normalized.modelId,
    ...(normalized.modelRecordId === undefined ? {} : {modelRecordId: normalized.modelRecordId})});
}

export function captureDownloadRegistrationWrite(raw: RegisterDownloadedModelIfCurrentRequest): RegisterDownloadedModelIfCurrentRequest {
  if (!raw || types.isProxy(raw)) throw unavailableDownloadRegistration();
  const root = readStrictPassiveRecord(raw, ["selection", "request", "control"]);
  const selected = readStrictPassiveRecord(passive(root.selection), ["workspaceId", "modelRecordId", "provider", "modelId", "revision"]);
  const {revision, ...target} = selected;
  const intent = captureDownloadRegistrationTarget(target as unknown as ModelDownloadRegistrationTarget);
  if (!intent.modelRecordId || revision !== null && (typeof revision !== "string" || !/^sha256:[a-f0-9]{64}$/.test(revision)))
    throw unavailableDownloadRegistration();
  const selection = Object.freeze({...intent, modelRecordId: intent.modelRecordId, revision}) as ModelDownloadRegistrationSelection;
  const input = readStrictPassiveRecord(passive(root.request), ["workspaceId", "modelRecordId", "displayName", "source", "provider",
    "modelId", "localPath", "backingArtifactIds", "primaryArtifactId", "artifactForm", "inferenceMode", "taskTags", "baseModelId",
    "adapterOfModelId", "serializationFormat", "sizeBytes", "validationStatus", "validationReportPath", "metadata"]);
  const request = normalizeRegisterDownloadedModelRequest(input as unknown as RegisterDownloadedModelRequest);
  if (request.source !== "huggingface" || request.workspaceId !== selection.workspaceId || request.provider !== selection.provider ||
      request.modelId !== selection.modelId || downloadRecordId(request) !== selection.modelRecordId ||
      !text(request.localPath) || !isAbsolute(request.localPath)) throw unavailableDownloadRegistration();
  if (!root.control || typeof root.control !== "object" || types.isProxy(root.control)) throw unavailableDownloadRegistration();
  const receiver = root.control;
  const fields = readStrictPassiveRecord(receiver, ["assertCurrent", "assertAllowed"]);
  if (Object.keys(fields).length !== 2 || Object.values(fields).some(method => typeof method !== "function" || types.isProxy(method)))
    throw unavailableDownloadRegistration();
  const current = () => {
    const latest = readStrictPassiveRecord(receiver, ["assertCurrent", "assertAllowed"]);
    if (latest.assertCurrent !== fields.assertCurrent || latest.assertAllowed !== fields.assertAllowed) throw unavailableDownloadRegistration();
    const result = Reflect.apply(fields.assertCurrent as Function, receiver, []);
    if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
    if (result !== undefined) throw unavailableDownloadRegistration();
  };
  const control = Object.freeze({assertCurrent: current, async assertAllowed(context?: ModelMutationPolicyContext) {
    current(); const result = await Reflect.apply(fields.assertAllowed as Function, receiver, [context]); current();
    if (result !== undefined) throw unavailableDownloadRegistration();
  }});
  return Object.freeze({selection, request: passive({...request, modelRecordId: selection.modelRecordId}), control});
}

/** Preserve the complete legacy downloaded-record construction in one pure helper. */
export function buildDownloadedModelRecord(request: RegisterDownloadedModelRequest, timestamp: string): ModelInventoryRecord {
  return normalizeModelInventoryRecord({
    modelRecordId: downloadRecordId(request), workspaceId: request.workspaceId, displayName: request.displayName,
    source: request.source, lifecycleStatus: "downloaded", artifactForm: request.artifactForm, provider: request.provider,
    modelId: request.modelId, localPath: request.localPath, backingArtifactIds: request.backingArtifactIds,
    primaryArtifactId: request.primaryArtifactId, validationStatus: request.validationStatus, validationReportPath: request.validationReportPath,
    inferenceMode: request.inferenceMode, taskTags: request.taskTags, baseModelId: request.baseModelId,
    adapterOfModelId: request.adapterOfModelId, serializationFormat: request.serializationFormat as ModelInventoryRecord["serializationFormat"],
    sizeBytes: request.sizeBytes, createdAt: timestamp, metadata: request.metadata, storageScope: "workspace",
  });
}
