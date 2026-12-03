import {copyBoundedPassiveData, readStrictPassiveRecord} from "../shared";
import {readHeadlessSystemBuildPreparationRequest, readHeadlessPreparedSystemBuild,
  type HeadlessSystemBuildDraft, type HeadlessPreparedSystemBuild} from "./headless-system-build-preparation";
import type {HeadlessHostIncarnationId} from "./headless-protocol";

/** Internal approved-plan descriptor only. No public capability or permission is
 * enabled by decoding this value. Original preparation must reproduce it. */
export type HeadlessSystemBuildPlanRequest = Omit<HeadlessSystemBuildDraft, "input"> & {
  readonly input: HeadlessSystemBuildDraft["input"] & Pick<HeadlessPreparedSystemBuild, "profile" | "requiredScopes" | "summary">;
};
export function headlessOriginalSystemBuildDraft(request: HeadlessSystemBuildPlanRequest): HeadlessSystemBuildDraft {
  const {profile: _profile, requiredScopes: _scopes, summary: _summary, ...input} = request.input;
  return {version: request.version, operation: request.operation, input};
}
export function headlessPreparedSystemBuildForPlan(request: HeadlessSystemBuildPlanRequest): HeadlessPreparedSystemBuild {
  const {profile, requiredScopes, summary} = request.input;
  return {workspaceId: request.input.workspaceId, effects: "none", approval: "required", executionReadiness: "not-checked",
    profile, proposal: {request: headlessOriginalSystemBuildDraft(request), sourceFingerprint: `sha256:${request.input.preparationDigest}`}, requiredScopes, summary};
}
export function readHeadlessSystemBuildPlanRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    if (row.operation !== "systems.request-build") throw Error();
    const input = readStrictPassiveRecord(row.input, ["hostIncarnationId", "workspaceId", "systemId", "baseRecordRevision", "baseRevisionId", "idempotencyKey",
      "profileDigest", "preparationDigest", "resources", "profile", "requiredScopes", "summary"]);
    const {profileDigest, preparationDigest, resources, profile, requiredScopes, summary, ...target} = input;
    const prepared = readHeadlessSystemBuildPreparationRequest({version: row.version, operation: "systems.prepare-build", input: target}, host);
    if (!prepared.ok) return prepared;
    const value = readHeadlessPreparedSystemBuild({workspaceId: prepared.request.input.workspaceId, effects: "none", approval: "required", executionReadiness: "not-checked",
      profile, proposal: {request: {version: row.version, operation: row.operation, input: {...target, profileDigest, preparationDigest, resources}},
        sourceFingerprint: `sha256:${preparationDigest}`}, requiredScopes, summary}, prepared.request);
    const request: HeadlessSystemBuildPlanRequest = {version: prepared.request.version, operation: "systems.request-build",
      input: {...value.proposal.request.input, profile: value.profile, requiredScopes: value.requiredScopes, summary: value.summary}};
    return {ok: true, request} as const;
  } catch {return {ok: false, code: "headless.invalid-request"} as const;}
}

/** Exact descriptive approval; it is neither a profile selector nor execution authority. */
export function projectHeadlessSystemBuildPlanStep(request: HeadlessSystemBuildPlanRequest) {
  const {hostIncarnationId: _host, workspaceId: _workspace, ...input} = request.input;
  return {operation: request.operation, input, effect: "saved-system-build" as const,
    externalProviderCalls: 0 as const, modelCalls: 0 as const, requiredScopes: input.requiredScopes,
    executionReadiness: "not-checked" as const};
}
