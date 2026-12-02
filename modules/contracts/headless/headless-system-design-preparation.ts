import {copyBoundedPassiveData, readStrictPassiveRecord} from "../shared";
import {readHeadlessAssetReference, type HeadlessAssetReference} from "./headless-asset-metadata";
import {readHeadlessSystemLifecycleIdentity} from "./headless-system-lifecycle-inputs";
import {parseHeadlessSemanticBatchRequest, type HeadlessSemanticBatchRequest, type HeadlessSemanticBatchTarget} from "./headless-semantic-batch";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";

export const HEADLESS_SYSTEM_DESIGN_REQUEST_BYTES = 8 * 1024;
export const HEADLESS_SYSTEM_DESIGN_REPLY_BYTES = 16 * 1024;
export const HEADLESS_SYSTEM_DESIGN_RESOURCE_LIMIT = 64;
export const HEADLESS_SYSTEM_DESIGN_SCOPES = ["workspace:read", "asset:read", "asset:write", "model:read", "artifact:read"] as const;
export type HeadlessSystemDesignScope = typeof HEADLESS_SYSTEM_DESIGN_SCOPES[number];
export type HeadlessSystemDesignResource =
  | {readonly kind: "model-record"; readonly modelRecordId: string}
  | {readonly kind: "asset-reference"; readonly reference: HeadlessAssetReference};
/** Read-only preparation. Its proposal is data, never an approval or Save. */
export interface HeadlessSystemDesignPreparationRequest {
  readonly version: typeof HEADLESS_CONTRACT_VERSION;
  readonly operation: "systems.prepare-design-change";
  readonly input: HeadlessSemanticBatchTarget & {readonly idempotencyKey: string};
}
type Apply = Extract<HeadlessSemanticBatchRequest, {operation: "systems.apply-edits"}>;
export interface HeadlessPreparedSystemDesignChange {
  readonly workspaceId: HeadlessSemanticBatchTarget["workspaceId"];
  readonly effects: "none";
  readonly approval: "required";
  readonly executionReadiness: "not-checked";
  readonly proposal: {readonly request: Apply; readonly sourceFingerprint: string};
  /** Descriptive requirements, never a permission grant. */
  readonly requiredScopes: readonly HeadlessSystemDesignScope[];
  readonly summary: {readonly editCount: number; readonly addCount: number; readonly configureCount: number;
    readonly connectCount: number; readonly moveCount: number; readonly removeCount: number;
    readonly removedInstanceCount: number; readonly removedBindingCount: number; readonly validation: "valid" | "valid-with-warnings"};
}
function fail(): never {throw new Error("System design preparation is unavailable.");}
function budget(value: unknown, bytes: number) {if (new TextEncoder().encode(JSON.stringify(value)).byteLength > bytes) fail();}
function count(value: unknown, maximum: number): number {if (!Number.isSafeInteger(value) || (value as number) < 0 || (value as number) > maximum) fail(); return value as number;}
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => !item || typeof item !== "object" || Array.isArray(item) ? item
    : Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)));
}
export function readHeadlessSystemDesignResource(raw: unknown): HeadlessSystemDesignResource {
  const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["kind", "modelRecordId", "reference"]);
  if (row.kind === "model-record") {
    readStrictPassiveRecord(row, ["kind", "modelRecordId"]);
    return {kind: "model-record", modelRecordId: readHeadlessSystemLifecycleIdentity(row.modelRecordId)};
  }
  if (row.kind !== "asset-reference") fail();
  readStrictPassiveRecord(row, ["kind", "reference"]);
  return {kind: "asset-reference", reference: readHeadlessAssetReference(row.reference)};
}
export function headlessSystemDesignResourceScope(resource: HeadlessSystemDesignResource): "model:read" | "artifact:read" | "asset:read" {
  return resource.kind === "model-record" ? "model:read"
    : ["artifact", "resource", "external-repository-object", "resource-backed-asset", "asset-resource-backing"].includes(resource.reference.kind) ? "artifact:read" : "asset:read";
}
export function readHeadlessSystemDesignPreparationRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    if (!isHeadlessHostIncarnationId(host) || typeof row.version !== "string") fail();
    if (row.version !== HEADLESS_CONTRACT_VERSION) return {ok: false, code: "headless.unsupported-version"} as const;
    if (row.operation !== "systems.prepare-design-change") fail();
    const input = readStrictPassiveRecord(row.input, ["hostIncarnationId", "workspaceId", "systemId", "baseRecordRevision", "baseRevisionId", "edits", "idempotencyKey"]);
    if (!isHeadlessHostIncarnationId(input.idempotencyKey)) fail();
    const {idempotencyKey, ...target} = input;
    const parsed = parseHeadlessSemanticBatchRequest({version: row.version, operation: "systems.preview-edits", input: target}, host);
    if (!parsed.ok) return parsed;
    if (parsed.request.operation !== "systems.preview-edits") fail();
    readHeadlessSystemLifecycleIdentity(parsed.request.input.systemId);
    readHeadlessSystemLifecycleIdentity(parsed.request.input.workspaceId);
    const request: HeadlessSystemDesignPreparationRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.prepare-design-change",
      input: {...parsed.request.input, idempotencyKey}};
    budget(row, HEADLESS_SYSTEM_DESIGN_REQUEST_BYTES); budget(request, HEADLESS_SYSTEM_DESIGN_REQUEST_BYTES);
    return {ok: true, request} as const;
  } catch {return {ok: false, code: "headless.invalid-request"} as const;}
}

/** Reconstruct the exact desired original apply request. Existing saved settings
 * and private diagnostics are never copied into the prepared result. */
export function readHeadlessPreparedSystemDesignChange(raw: unknown, request: HeadlessSystemDesignPreparationRequest): HeadlessPreparedSystemDesignChange {
  const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["workspaceId", "effects", "approval", "executionReadiness", "proposal", "requiredScopes", "summary"]);
  if (row.workspaceId !== request.input.workspaceId || row.effects !== "none" || row.approval !== "required" || row.executionReadiness !== "not-checked") fail();
  const proposal = readStrictPassiveRecord(row.proposal, ["request", "sourceFingerprint"]);
  const applied = parseHeadlessSemanticBatchRequest(proposal.request, request.input.hostIncarnationId);
  if (!applied.ok || applied.request.operation !== "systems.apply-edits") fail();
  const a = applied.request.input, e = request.input;
  // Object order may change during storage; every normalized input stays bound.
  if (a.hostIncarnationId !== e.hostIncarnationId || a.workspaceId !== e.workspaceId || a.systemId !== e.systemId ||
      a.baseRecordRevision !== e.baseRecordRevision || a.baseRevisionId !== e.baseRevisionId || a.idempotencyKey !== e.idempotencyKey ||
      canonical(a.edits) !== canonical(e.edits)) fail();
  if (proposal.sourceFingerprint !== `sha256:${applied.request.input.previewDigest}`) fail();
  const scopes = row.requiredScopes;
  if (!Array.isArray(scopes) || scopes.length < 3 || scopes.length > HEADLESS_SYSTEM_DESIGN_SCOPES.length ||
      new Set(scopes).size !== scopes.length || scopes.some(value => !HEADLESS_SYSTEM_DESIGN_SCOPES.includes(value)) ||
      HEADLESS_SYSTEM_DESIGN_SCOPES.slice(0, 3).some(value => !scopes.includes(value))) fail();
  const requiredScopes = HEADLESS_SYSTEM_DESIGN_SCOPES.filter(value => scopes.includes(value));
  const summary = readStrictPassiveRecord(row.summary, ["editCount", "addCount", "configureCount", "connectCount", "moveCount", "removeCount", "removedInstanceCount", "removedBindingCount", "validation"]);
  const edits = request.input.edits;
  const counts = {editCount: edits.length, addCount: edits.filter(v => v.kind === "add" || v.kind === "add-supporting-asset").length, configureCount: edits.filter(v => v.kind === "configure" || v.kind === "select-model").length,
    connectCount: edits.filter(v => v.kind === "connect" || v.kind === "connect-conversation" || v.kind === "connect-form-route" || v.kind === "connect-form-action").length, moveCount: edits.filter(v => v.kind === "move").length, removeCount: edits.filter(v => v.kind === "remove").length};
  if (Object.entries(counts).some(([key, value]) => summary[key] !== value) || (summary.validation !== "valid" && summary.validation !== "valid-with-warnings")) fail();
  const result: HeadlessPreparedSystemDesignChange = {workspaceId: request.input.workspaceId, effects: "none", approval: "required", executionReadiness: "not-checked",
    proposal: {request: applied.request, sourceFingerprint: proposal.sourceFingerprint}, requiredScopes,
    summary: {...counts, removedInstanceCount: count(summary.removedInstanceCount, 513), removedBindingCount: count(summary.removedBindingCount, 1024), validation: summary.validation}};
  budget(result, HEADLESS_SYSTEM_DESIGN_REPLY_BYTES);
  return result;
}

/** Independent public reply correlation; private failures never cross the wire. */
export function readHeadlessSystemDesignPreparationReply(raw: unknown, request: HeadlessSystemDesignPreparationRequest) {
  const unavailable = {ok: false, code: "headless.unavailable"} as const;
  try {
    const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["ok", "code", "operation", "value"]);
    if (row.ok === false) {
      if (Object.keys(row).length !== 2) return unavailable;
      switch (row.code) {
        case "headless.forbidden": case "headless.stale": case "headless.invalid-request": return {ok: false, code: row.code} as const;
        default: return unavailable;
      }
    }
    if (row.ok !== true || Object.keys(row).length !== 3 || row.operation !== request.operation) return unavailable;
    return {ok: true, operation: request.operation, value: readHeadlessPreparedSystemDesignChange(row.value, request)} as const;
  } catch {return unavailable;}
}
