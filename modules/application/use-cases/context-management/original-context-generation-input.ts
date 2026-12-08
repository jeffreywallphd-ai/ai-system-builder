/** Private ordinary Context input capture; content is never metadata or authority. */
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {CONTEXT_GENERATION_LIMITS, validateStartContextGenerationCommand,
  type StartContextGenerationCommand} from "../../../contracts/context-management";
import type {ApplicationRequestContext} from "../../ports";

const unavailable = () => new Error("Original Context input is unavailable.");

/** Keep the ordinary million-character manual-content profile. The generic
 * Model metadata copier's 2 KiB string limit is inappropriate for this data. */
export function captureOriginalContextCommand(raw: StartContextGenerationCommand): StartContextGenerationCommand {
  let nodes = 0, characters = 0;
  const ancestors = new Set<object>();
  const visit = (value: unknown, depth: number): any => {
    if (++nodes > 4096 || depth > 12) throw unavailable();
    if (value === undefined || value === null || typeof value === "boolean") return value;
    if (typeof value === "number") {if (!Number.isFinite(value)) throw unavailable(); return value;}
    if (typeof value === "string") {
      characters += value.length;
      if (value.length > CONTEXT_GENERATION_LIMITS.maximumAggregateManualCharacters ||
          characters > CONTEXT_GENERATION_LIMITS.maximumAggregateManualCharacters * 2) throw unavailable();
      return value;
    }
    if (!value || typeof value !== "object" || types.isProxy(value) || ancestors.has(value)) throw unavailable();
    const array = Array.isArray(value), prototype = Object.getPrototypeOf(value), keys = Reflect.ownKeys(value);
    if (array ? prototype !== Array.prototype || value.length > 1024 || keys.length !== value.length + 1
      : prototype !== Object.prototype && prototype !== null || keys.length > 128) throw unavailable();
    ancestors.add(value);
    try {
      const result: any = array ? [] : {};
      for (const key of array ? Array.from({length: value.length}, (_, index) => String(index)) : keys) {
        if (typeof key !== "string" || key.length > 80 || ["__proto__", "constructor", "prototype"].includes(key)) throw unavailable();
        const property = Object.getOwnPropertyDescriptor(value, key);
        if (!property || !("value" in property) || !property.enumerable) throw unavailable();
        result[key] = visit(property.value, depth + 1);
      }
      return result;
    } finally {ancestors.delete(value);}
  };
  const copied = visit(raw, 0) as StartContextGenerationCommand;
  const record = (value: unknown, keys: readonly string[]) => readStrictPassiveRecord(value, keys);
  record(copied, ["kind", "name", "sources", "manualEntries", "chunking", "sourceChecks", "embedding", "contextPack"]);
  if (!["rag-database", "markdown-context-pack"].includes(copied.kind) || !Array.isArray(copied.sources) ||
      copied.manualEntries !== undefined && !Array.isArray(copied.manualEntries)) throw unavailable();
  copied.sources.forEach(source => record(source, ["artifactId"]));
  copied.manualEntries?.forEach(entry => record(entry, ["id", "title", "content"]));
  record(copied.chunking, ["strategy", "chunkCharacters", "overlapCharacters", "maximumTokensPerChunk",
    "topicBoundarySensitivity", "textFields", "maximumChunks"]);
  if (copied.sourceChecks !== undefined) record(copied.sourceChecks,
    ["preset", "allowedLanguages", "requireLicenseMetadata", "requireConsentMetadata", "includeSourceAttribution"]);
  if (copied.embedding !== undefined) record(copied.embedding, ["provider", "modelId", "dimensions", "batchSize", "device"]);
  if (copied.contextPack !== undefined) {
    record(copied.contextPack, ["inputMode", "method", "cleaningPreset", "maximumSummaryLines", "model"]);
    if (copied.contextPack.model !== undefined) record(copied.contextPack.model,
      ["provider", "modelId", "inferenceMode", "device", "torchDtype", "maximumOutputTokens"]);
  }
  const normalized = validateStartContextGenerationCommand(copied);
  const freeze = (value: any): any => {
    if (value && typeof value === "object") {Object.values(value).forEach(freeze); Object.freeze(value);} return value;
  };
  return freeze(normalized);
}

export function captureOriginalContextRequest(raw?: ApplicationRequestContext): ApplicationRequestContext | undefined {
  if (raw === undefined) return;
  if (types.isProxy(raw)) throw unavailable();
  const row = readStrictPassiveRecord(raw, ["requestId", "correlationId", "organizationId", "principalId", "workspaceId"]);
  for (const value of Object.values(row)) if (value !== undefined &&
      (typeof value !== "string" || !value || value.length > 2048)) throw unavailable();
  return Object.freeze(row) as ApplicationRequestContext;
}
