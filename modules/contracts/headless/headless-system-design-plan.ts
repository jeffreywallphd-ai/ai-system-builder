import {copyBoundedPassiveData, readStrictPassiveRecord} from "../shared";
import {parseHeadlessSemanticBatchRequest, type HeadlessSemanticBatchRequest} from "./headless-semantic-batch";
import {readHeadlessSystemDesignPreparationRequest, readHeadlessPreparedSystemDesignChange,
  HEADLESS_SYSTEM_DESIGN_REQUEST_BYTES, type HeadlessPreparedSystemDesignChange} from "./headless-system-design-preparation";
import {HEADLESS_CONTRACT_VERSION, type HeadlessHostIncarnationId} from "./headless-protocol";

type OriginalApply = Extract<HeadlessSemanticBatchRequest, {operation: "systems.apply-edits"}>;
/** Descriptive requirements are bound in the plan, never self-granted authority.
 * Original preparation must independently reproduce them before a new effect. */
export type HeadlessSystemDesignPlanRequest = Omit<OriginalApply, "input"> & {
  readonly input: OriginalApply["input"] & Pick<HeadlessPreparedSystemDesignChange, "requiredScopes" | "summary">;
};
const invalid = {ok: false, code: "headless.invalid-request"} as const;

export function headlessOriginalSystemDesignRequest(request: HeadlessSystemDesignPlanRequest): OriginalApply {
  const {requiredScopes: _scopes, summary: _summary, ...input} = request.input;
  return {version: request.version, operation: request.operation, input};
}

export function readHeadlessSystemDesignPlanRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    const input = readStrictPassiveRecord(row.input, ["hostIncarnationId", "workspaceId", "systemId", "baseRecordRevision", "baseRevisionId",
      "edits", "idempotencyKey", "previewDigest", "requiredScopes", "summary"]);
    const {requiredScopes, summary, previewDigest, ...prepareInput} = input;
    const prepared = readHeadlessSystemDesignPreparationRequest({version: row.version, operation: "systems.prepare-design-change", input: prepareInput}, host);
    if (!prepared.ok) return prepared;
    const original = parseHeadlessSemanticBatchRequest({version: row.version, operation: row.operation, input: {...prepareInput, previewDigest}}, host);
    if (!original.ok || original.request.operation !== "systems.apply-edits") return invalid;
    const value = readHeadlessPreparedSystemDesignChange({workspaceId: prepared.request.input.workspaceId, effects: "none", approval: "required",
      executionReadiness: "not-checked", proposal: {request: original.request, sourceFingerprint: `sha256:${previewDigest}`}, requiredScopes, summary}, prepared.request);
    const request: HeadlessSystemDesignPlanRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.apply-edits",
      input: {...original.request.input, requiredScopes: value.requiredScopes, summary: value.summary}};
    if (new TextEncoder().encode(JSON.stringify(row)).byteLength > HEADLESS_SYSTEM_DESIGN_REQUEST_BYTES ||
        new TextEncoder().encode(JSON.stringify(request)).byteLength > HEADLESS_SYSTEM_DESIGN_REQUEST_BYTES) return invalid;
    return {ok: true, request} as const;
  } catch {return invalid;}
}

export function projectHeadlessSystemDesignPlanStep(request: HeadlessSystemDesignPlanRequest) {
  const {hostIncarnationId: _host, workspaceId: _workspace, ...input} = request.input;
  return {operation: request.operation, input, effect: "saved-system-design-write" as const, externalProviderCalls: 0 as const,
    modelCalls: 0 as const, requiredScopes: input.requiredScopes, executionReadiness: "not-checked" as const};
}
