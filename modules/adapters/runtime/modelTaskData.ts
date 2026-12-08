/** Fixed passive Model DTO capture shared by runtime adapters; no authority. */
import {types} from "node:util";
import {isAbsolute} from "node:path";
import {normalizeModelDownloadRevision} from "../../contracts/model";
import type {CompletedModelDownload} from "../../application/ports/model";
import {copyBoundedPassiveData, readStrictPassiveRecord} from "../../contracts/shared";
const invalid = () => new Error("The selected model source manifest is invalid.");

/** Reject proxy traps before the shared passive copier inspects nested objects. */
function assertPassiveModelInput(input: unknown): void {
  let nodes = 0;
  const inspect = (value: unknown, depth: number): void => {
    if (++nodes > 4096 || depth > 12) throw invalid();
    if (value === null || typeof value !== "object") return;
    if (types.isProxy(value)) throw invalid();
    const prototype = Object.getPrototypeOf(value);
    if (Array.isArray(value) ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) throw invalid();
    const keys = Reflect.ownKeys(value);
    if (keys.length > (Array.isArray(value) ? 1025 : 128)) throw invalid();
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !("value" in descriptor)) throw invalid();
      inspect(descriptor.value, depth + 1);
    }
  };
  inspect(input, 0);
}

/** Internal Model data only: never execute a proxy, getter or serialization hook. */
export function capturePassiveModelData<T>(input: T): T {
  try {
    assertPassiveModelInput(input);
    return freezeCapturedModelData(copyBoundedPassiveData(input)) as T;
  } catch {throw invalid();}
}
export function freezeCapturedModelData<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freezeCapturedModelData(child);
    Object.freeze(value);
  }
  return value;
}

/** Fixed structural validation payload; host-owned paths, never client policy. */
export function captureModelValidationPayload(raw: unknown): Readonly<Record<string, unknown>> {
  const payload = readStrictPassiveRecord(capturePassiveModelData(raw),
    ["modelRecordId", "modelPath", "expectedLoRA", "expectedRecurrentAdditions", "validationStrictness"]);
  const nonempty = (value: unknown): value is string => typeof value === "string" && !!value.trim() &&
    value.length <= 2048 && !/[\u0000-\u001f\u007f]/.test(value);
  if (!nonempty(payload.modelRecordId) || !nonempty(payload.modelPath) ||
      [payload.expectedLoRA, payload.expectedRecurrentAdditions].some(value => value !== undefined && typeof value !== "boolean") ||
      payload.validationStrictness !== undefined && !["normal", "publish"].includes(payload.validationStrictness as string)) throw invalid();
  return Object.freeze(payload);
}

/** Existing normal worker training DTO; no private session or permission selectors. */
export function captureModelOrdinaryTrainingPayload(raw: unknown): Readonly<Record<string, unknown>> {
  const payload = readStrictPassiveRecord(capturePassiveModelData(raw), ["trainingTask", "baseModel", "datasets", "method",
    "commonParameters", "advancedParameters", "output", "validation", "runMetadata"]);
  const record = (value: unknown) => !!value && typeof value === "object" && !Array.isArray(value);
  if (!record(payload.baseModel) || !Array.isArray(payload.datasets) ||
      !["lora", "qlora", "full-finetune"].includes(payload.method as string) || !record(payload.output) ||
      payload.trainingTask != null && typeof payload.trainingTask !== "string" ||
      [payload.commonParameters, payload.advancedParameters, payload.validation, payload.runMetadata]
        .some(value => value != null && !record(value))) throw invalid();
  readStrictPassiveRecord(payload.baseModel, ["modelRecordId", "provider", "modelId", "localPath", "inferenceMode"]);
  for (const value of payload.datasets) {
    const dataset = readStrictPassiveRecord(value, ["artifactId", "splitRole", "format", "path", "metadata"]);
    if (typeof dataset.artifactId !== "string" || !["train", "validation", "test"].includes(dataset.splitRole as string)) throw invalid();
  }
  return Object.freeze(payload);
}

/** Ordinary payload only; a source selector cannot cross into this family. */
export function captureModelDownloadPayload(raw: unknown): Readonly<Record<string, unknown>> {
  const payload = readStrictPassiveRecord(capturePassiveModelData(raw),
    ["provider", "modelId", "revision", "inferenceMode", "taskTags", "artifactForm"]);
  const text = (value: unknown): value is string => typeof value === "string" && !!value.trim() &&
    value.length <= 2048 && !/[\u0000-\u001f\u007f]/.test(value);
  if (payload.provider !== "transformers" || !text(payload.modelId) ||
      [payload.inferenceMode, payload.artifactForm].some(value => value !== undefined && !text(value)) ||
      payload.taskTags !== undefined && (!Array.isArray(payload.taskTags) || payload.taskTags.length > 1024 || !payload.taskTags.every(text))) throw invalid();
  normalizeModelDownloadRevision(payload.revision);
  return Object.freeze(payload);
}

/** Host-private completed bytes metadata, never part of generic task status. */
export function captureModelDownloadResult(raw: unknown, originalPayload: unknown): Readonly<Record<string, unknown>> {
  const expected = captureModelDownloadPayload(originalPayload);
  const value = readStrictPassiveRecord(capturePassiveModelData(raw),
    ["provider", "modelId", "revision", "downloaded", "fromCache", "modelHandle"]);
  const revision = normalizeModelDownloadRevision(value.revision);
  if (value.provider !== "transformers" || value.modelId !== expected.modelId ||
      expected.revision !== undefined && revision !== expected.revision ||
      typeof value.downloaded !== "boolean" || typeof value.fromCache !== "boolean" ||
      typeof value.modelHandle !== "string" || !value.modelHandle.length) throw invalid();
  return Object.freeze(value);
}

/** Validate the original resolver's private path result after bounded cache inspection. */
export function captureCompletedModelDownload(raw: unknown, originalPayload: unknown): CompletedModelDownload {
  const expected = captureModelDownloadPayload(originalPayload);
  const value = readStrictPassiveRecord(capturePassiveModelData(raw),
    ["provider", "modelId", "revision", "verifiedManifestDigest", "downloaded", "fromCache", "localPath"]);
  const revision = normalizeModelDownloadRevision(value.revision);
  if (value.provider !== "transformers" || value.modelId !== expected.modelId ||
      expected.revision !== undefined && revision !== expected.revision || value.verifiedManifestDigest !== undefined ||
      typeof value.downloaded !== "boolean" || typeof value.fromCache !== "boolean" ||
      typeof value.localPath !== "string" || !value.localPath.length || value.localPath.length > 2048 ||
      /[\u0000-\u001f\u007f]/.test(value.localPath) || !isAbsolute(value.localPath)) throw invalid();
  return Object.freeze({provider: "transformers", modelId: value.modelId as string,
    ...(revision === undefined ? {} : {revision}), downloaded: value.downloaded, fromCache: value.fromCache, localPath: value.localPath});
}
