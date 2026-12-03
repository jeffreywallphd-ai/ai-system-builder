import {copyBoundedPassiveData, readStrictPassiveRecord} from "../shared";
import type {HeadlessHostIncarnationId} from "./headless-protocol";
import {readHeadlessSystemReleasePreparationRequest, readHeadlessPreparedSystemRelease,
  type HeadlessSystemReleaseDraft, type HeadlessPreparedSystemRelease} from "./headless-system-release-preparation";

/** A separate exact approval descriptor. Parsing registers no public operation
 * and original preparation must independently reproduce it before approval. */
export type HeadlessSystemReleasePlanRequest = Omit<HeadlessSystemReleaseDraft, "input"> & {
  readonly input: HeadlessSystemReleaseDraft["input"] & Pick<HeadlessPreparedSystemRelease,
    "destination" | "compatibility" | "requiredScopes" | "summary" | "recordedTest">;
};
export function headlessOriginalSystemReleaseDraft(request: HeadlessSystemReleasePlanRequest): HeadlessSystemReleaseDraft {
  const {destination: _destination, compatibility: _compatibility, requiredScopes: _scopes, summary: _summary, recordedTest: _test, ...input} = request.input;
  return {version: request.version, operation: request.operation, input};
}
export function headlessPreparedSystemReleaseForPlan(request: HeadlessSystemReleasePlanRequest): HeadlessPreparedSystemRelease {
  const {destination, compatibility, requiredScopes, summary, recordedTest} = request.input;
  return {workspaceId: request.input.workspaceId, effects: "none", approval: "required", artifactIntegrity: "not-checked", executionReadiness: "not-checked",
    destination, compatibility, requiredScopes, summary, recordedTest,
    proposal: {request: headlessOriginalSystemReleaseDraft(request), sourceFingerprint: `sha256:${request.input.preparationDigest}`}};
}
export function readHeadlessSystemReleasePlanRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    if (row.operation !== "systems.approve-release") throw Error();
    const input = readStrictPassiveRecord(row.input, ["hostIncarnationId", "workspaceId", "systemId", "revisionId", "buildId", "buildRevision", "lockDigest",
      "idempotencyKey", "testTaskId", "releaseId", "releaseDigest", "artifactSetDigest", "preparationDigest", "resources",
      "destination", "compatibility", "requiredScopes", "summary", "recordedTest"]);
    const {destination, compatibility, requiredScopes, summary, recordedTest, ...draftInput} = input;
    const {releaseId, releaseDigest, artifactSetDigest, preparationDigest, resources, ...target} = draftInput;
    const parsed = readHeadlessSystemReleasePreparationRequest({version: row.version, operation: "systems.prepare-release", input: target}, host);
    if (!parsed.ok) return parsed;
    const value = readHeadlessPreparedSystemRelease({workspaceId: parsed.request.input.workspaceId, effects: "none", approval: "required",
      artifactIntegrity: "not-checked", executionReadiness: "not-checked", destination, compatibility, requiredScopes, summary, recordedTest,
      proposal: {sourceFingerprint: `sha256:${preparationDigest}`, request: {version: row.version, operation: row.operation,
        input: {...parsed.request.input, releaseId, releaseDigest, artifactSetDigest, preparationDigest, resources}}}}, parsed.request);
    const request: HeadlessSystemReleasePlanRequest = {version: parsed.request.version, operation: "systems.approve-release",
      input: {...value.proposal.request.input, destination: value.destination, compatibility: value.compatibility,
        requiredScopes: value.requiredScopes, summary: value.summary, recordedTest: value.recordedTest}};
    return {ok: true, request} as const;
  } catch {return {ok: false, code: "headless.invalid-request"} as const;}
}
export function projectHeadlessSystemReleasePlanStep(request: HeadlessSystemReleasePlanRequest) {
  const {hostIncarnationId: _host, workspaceId: _workspace, ...input} = request.input;
  return {operation: request.operation, input, effect: "workspace-system-release" as const,
    modelCalls: 0 as const, externalProviderCalls: 0 as const, requiredScopes: input.requiredScopes,
    artifactIntegrity: "not-checked" as const, executionReadiness: "not-checked" as const};
}
