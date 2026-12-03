import {copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {isSystemBuilderSystemId, normalizeSystemBuilderRevisionId, type SystemBuilderSystemId, type SystemBuilderRevisionId} from "../system-builder";
import {normalizeAssetImplementationDeploymentProfile, type AssetImplementationDeploymentProfile} from "../asset-implementation";
import {readHeadlessSystemLifecycleIdentity, readHeadlessSystemResourceReference,
  HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT, HEADLESS_SYSTEM_LIFECYCLE_REPLY_BYTES, type HeadlessSystemResourceReference} from "./headless-system-lifecycle-inputs";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";

export const HEADLESS_SYSTEM_BUILD_SCOPES = ["workspace:read", "asset:read", "asset:write", "artifact:read", "artifact:write", "model:read"] as const;
export type HeadlessSystemBuildScope = typeof HEADLESS_SYSTEM_BUILD_SCOPES[number];
export interface HeadlessSystemBuildTarget {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly workspaceId: WorkspaceId;
  readonly systemId: SystemBuilderSystemId;
  readonly baseRecordRevision: number;
  readonly baseRevisionId: SystemBuilderRevisionId;
  readonly idempotencyKey: string;
}
export interface HeadlessSystemBuildPreparationRequest {
  readonly version: typeof HEADLESS_CONTRACT_VERSION;
  readonly operation: "systems.prepare-build";
  readonly input: HeadlessSystemBuildTarget;
}
/** A passive request draft. This type does not advertise a callable operation or
 * grant approval. The original build owner must reproduce it before execution. */
export interface HeadlessSystemBuildDraft {
  readonly version: typeof HEADLESS_CONTRACT_VERSION;
  readonly operation: "systems.request-build";
  readonly input: HeadlessSystemBuildTarget & {readonly profileDigest: string; readonly preparationDigest: string;
    readonly resources: readonly HeadlessSystemResourceReference[]};
}
export interface HeadlessPreparedSystemBuild {
  readonly workspaceId: WorkspaceId;
  readonly effects: "none";
  readonly approval: "required";
  readonly executionReadiness: "not-checked";
  readonly profile: {readonly id: string; readonly label: string; readonly deploymentProfile: AssetImplementationDeploymentProfile};
  readonly proposal: {readonly request: HeadlessSystemBuildDraft; readonly sourceFingerprint: string};
  readonly requiredScopes: readonly HeadlessSystemBuildScope[];
  readonly summary: {readonly instanceCount: number; readonly bindingCount: number; readonly resourceCount: number; readonly revisionNumber: number};
}
function fail(): never {throw new Error("System build preparation is unavailable.");}
function digest(value: unknown): string {if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) fail(); return value;}
function count(value: unknown, maximum: number, minimum = 0): number {
  if (!Number.isSafeInteger(value) || (value as number) < minimum || (value as number) > maximum) fail(); return value as number;
}
function budget(value: unknown) {if (new TextEncoder().encode(JSON.stringify(value)).byteLength > HEADLESS_SYSTEM_LIFECYCLE_REPLY_BYTES) fail();}
function target(raw: unknown, host: HeadlessHostIncarnationId): HeadlessSystemBuildTarget {
  const row = readStrictPassiveRecord(raw, ["hostIncarnationId", "workspaceId", "systemId", "baseRecordRevision", "baseRevisionId", "idempotencyKey"]);
  if (!isHeadlessHostIncarnationId(host) || row.hostIncarnationId !== host || !isWorkspaceId(row.workspaceId) ||
      !isSystemBuilderSystemId(row.systemId) || !isHeadlessHostIncarnationId(row.idempotencyKey)) fail();
  readHeadlessSystemLifecycleIdentity(row.workspaceId); readHeadlessSystemLifecycleIdentity(row.systemId);
  const revision = readHeadlessSystemLifecycleIdentity(row.baseRevisionId);
  if (normalizeSystemBuilderRevisionId(revision) !== revision) fail();
  return {hostIncarnationId: host, workspaceId: row.workspaceId, systemId: row.systemId,
    baseRecordRevision: count(row.baseRecordRevision, Number.MAX_SAFE_INTEGER, 1), baseRevisionId: normalizeSystemBuilderRevisionId(revision), idempotencyKey: row.idempotencyKey};
}
export function readHeadlessSystemBuildPreparationRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    if (typeof row.version !== "string" || !isHeadlessHostIncarnationId(host)) fail();
    if (row.version !== HEADLESS_CONTRACT_VERSION) return {ok: false, code: "headless.unsupported-version"} as const;
    if (row.operation !== "systems.prepare-build") fail();
    const request: HeadlessSystemBuildPreparationRequest = {version: HEADLESS_CONTRACT_VERSION, operation: row.operation, input: target(row.input, host)};
    budget(request); return {ok: true, request} as const;
  } catch {return {ok: false, code: "headless.invalid-request"} as const;}
}
export function headlessSystemBuildResourceKey(resource: HeadlessSystemResourceReference): string {
  return JSON.stringify(resource.kind === "model-record" ? [resource.instanceId, resource.kind, resource.modelRecordId, resource.modelRevisionDigest ?? null]
    : [resource.instanceId, resource.kind, resource.reference.kind, resource.reference.id, resource.reference.version ?? null]);
}
export function readHeadlessPreparedSystemBuild(raw: unknown, request: HeadlessSystemBuildPreparationRequest): HeadlessPreparedSystemBuild {
  const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["workspaceId", "effects", "approval", "executionReadiness", "profile", "proposal", "requiredScopes", "summary"]);
  if (row.workspaceId !== request.input.workspaceId || row.effects !== "none" || row.approval !== "required" || row.executionReadiness !== "not-checked") fail();
  const profile = readStrictPassiveRecord(row.profile, ["id", "label", "deploymentProfile"]);
  // Use the same passive string policy as the trusted profile; labels are not paths or configuration.
  for (const value of [profile.id, profile.label]) if (typeof value !== "string" || !value || value !== value.trim() || /[\u0000-\u001f\u007f]/.test(value) || hasKnownPassiveCredential(value)) fail();
  if (typeof profile.deploymentProfile !== "string" || normalizeAssetImplementationDeploymentProfile(profile.deploymentProfile) !== profile.deploymentProfile) fail();
  const proposal = readStrictPassiveRecord(row.proposal, ["request", "sourceFingerprint"]), draft = readStrictPassiveRecord(proposal.request, ["version", "operation", "input"]);
  if (draft.version !== request.version || draft.operation !== "systems.request-build") fail();
  const input = readStrictPassiveRecord(draft.input, ["hostIncarnationId", "workspaceId", "systemId", "baseRecordRevision", "baseRevisionId", "idempotencyKey", "profileDigest", "preparationDigest", "resources"]);
  const {profileDigest, preparationDigest, resources: rawResources, ...rawTarget} = input, bound = target(rawTarget, request.input.hostIncarnationId);
  if (Object.entries(request.input).some(([key, value]) => bound[key as keyof typeof bound] !== value)) fail();
  if (!Array.isArray(rawResources) || rawResources.length > HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT) fail();
  const resources = rawResources.map(readHeadlessSystemResourceReference);
  if (new Set(resources.map(resource => resource.kind === "model-record" ? `model:${resource.instanceId}` :
      JSON.stringify([resource.instanceId, resource.reference.kind, resource.reference.id, resource.reference.version]))).size !== resources.length) fail();
  const expectedScopes = HEADLESS_SYSTEM_BUILD_SCOPES.filter(scope => scope !== "model:read" || resources.some(r => r.kind === "model-record"));
  if (!Array.isArray(row.requiredScopes) || JSON.stringify(row.requiredScopes) !== JSON.stringify(expectedScopes)) fail();
  const summary = readStrictPassiveRecord(row.summary, ["instanceCount", "bindingCount", "resourceCount", "revisionNumber"]);
  if (summary.resourceCount !== resources.length || proposal.sourceFingerprint !== `sha256:${digest(preparationDigest)}`) fail();
  const result: HeadlessPreparedSystemBuild = {workspaceId: request.input.workspaceId, effects: "none", approval: "required", executionReadiness: "not-checked",
    profile: {id: profile.id as string, label: profile.label as string, deploymentProfile: profile.deploymentProfile as AssetImplementationDeploymentProfile},
    proposal: {request: {version: request.version, operation: "systems.request-build", input: {...bound, profileDigest: digest(profileDigest), preparationDigest: digest(preparationDigest), resources}}, sourceFingerprint: proposal.sourceFingerprint},
    requiredScopes: expectedScopes, summary: {instanceCount: count(summary.instanceCount, 5000), bindingCount: count(summary.bindingCount, 10000),
      resourceCount: resources.length, revisionNumber: count(summary.revisionNumber, Number.MAX_SAFE_INTEGER, 1)}};
  budget(result); return result;
}
export function readHeadlessSystemBuildPreparationReply(raw: unknown, request: HeadlessSystemBuildPreparationRequest) {
  const unavailable = {ok: false, code: "headless.unavailable"} as const;
  try {
    const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["ok", "code", "operation", "value"]);
    if (row.ok === false && Object.keys(row).length === 2) {
      switch (row.code) {
        case "headless.not-ready": case "headless.source-not-ready": return {ok: false, code: "headless.source-not-ready"} as const;
        case "headless.forbidden": case "headless.stale": return {ok: false, code: row.code} as const;
        default: return unavailable;
      }
    }
    if (row.ok !== true || Object.keys(row).length !== 3 || row.operation !== request.operation) return unavailable;
    return {ok: true, operation: request.operation, value: readHeadlessPreparedSystemBuild(row.value, request)} as const;
  } catch {return unavailable;}
}
