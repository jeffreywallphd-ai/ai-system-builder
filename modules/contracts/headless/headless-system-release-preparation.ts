import {copyBoundedPassiveData, readStrictPassiveRecord} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId, type SystemBuilderSystemId, type SystemBuilderRevisionId} from "../system-builder";
import {normalizeSystemBuildId, normalizeSystemBuildDigest, normalizeSystemReleaseId, type SystemBuildId, type SystemBuildDigest,
  type SystemReleaseId, type SystemReleaseCompatibility, type SystemBuildAssurance, type SystemReleaseComparison} from "../system-build";
import {normalizeAssetImplementationDeploymentProfile} from "../asset-implementation";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";
import {HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT, HEADLESS_SYSTEM_LIFECYCLE_REPLY_BYTES,
  readHeadlessSystemLifecycleIdentity, readHeadlessSystemResourceReference, type HeadlessSystemResourceReference} from "./headless-system-lifecycle-inputs";
import {HEADLESS_SYSTEM_TEST_PROFILE} from "./headless-system-test";
import {readHeadlessAssetReference} from "./headless-asset-metadata";

/** Data only. No capability registration, approval, byte verification or write.
 * Node ingress applies the original Proxy-safe capture before these readers. */
export const HEADLESS_SYSTEM_RELEASE_SCOPES = Object.freeze(["workspace:read", "asset:read", "asset:write", "artifact:read", "artifact:write", "model:read"] as const);
export type HeadlessSystemReleaseScope = typeof HEADLESS_SYSTEM_RELEASE_SCOPES[number];
export interface HeadlessSystemReleaseTarget {
  readonly hostIncarnationId: HeadlessHostIncarnationId; readonly workspaceId: WorkspaceId;
  readonly systemId: SystemBuilderSystemId; readonly revisionId: SystemBuilderRevisionId;
  readonly buildId: SystemBuildId; readonly buildRevision: number; readonly lockDigest: SystemBuildDigest;
  readonly idempotencyKey: string; readonly testTaskId?: string;
}
export interface HeadlessSystemReleasePreparationRequest {
  readonly version: typeof HEADLESS_CONTRACT_VERSION; readonly operation: "systems.prepare-release";
  readonly input: HeadlessSystemReleaseTarget;
}
export interface HeadlessSystemReleaseDraft {
  readonly version: typeof HEADLESS_CONTRACT_VERSION; readonly operation: "systems.approve-release";
  readonly input: HeadlessSystemReleaseTarget & {readonly releaseId: SystemReleaseId; readonly releaseDigest: SystemBuildDigest;
    readonly artifactSetDigest: SystemBuildDigest; readonly preparationDigest: string; readonly resources: readonly HeadlessSystemResourceReference[]};
}
export interface HeadlessRecordedSystemReleaseTest {
  readonly taskId: string; readonly profileId: typeof HEADLESS_SYSTEM_TEST_PROFILE.id;
  readonly manifestDigest: SystemBuildDigest; readonly evidenceDigest: SystemBuildDigest;
  readonly passed: number; readonly notApplicable: number; readonly integrity: "not-checked";
}
export interface HeadlessPreparedSystemRelease {
  readonly workspaceId: WorkspaceId; readonly effects: "none"; readonly approval: "required";
  readonly artifactIntegrity: "not-checked"; readonly executionReadiness: "not-checked";
  readonly destination: {readonly kind: "workspace-release"; readonly workspaceId: WorkspaceId};
  readonly compatibility: SystemReleaseCompatibility;
  readonly requiredScopes: readonly HeadlessSystemReleaseScope[];
  readonly summary: {readonly outputCount: number; readonly evidenceCount: number; readonly resourceCount: number; readonly assurance: SystemBuildAssurance};
  readonly recordedTest: HeadlessRecordedSystemReleaseTest | null;
  readonly proposal: {readonly request: HeadlessSystemReleaseDraft; readonly sourceFingerprint: string};
}
export interface HeadlessSystemReleaseComparisonRequest {
  readonly version: typeof HEADLESS_CONTRACT_VERSION; readonly operation: "systems.compare-releases";
  readonly input: {readonly hostIncarnationId: HeadlessHostIncarnationId; readonly workspaceId: WorkspaceId;
    readonly leftReleaseId: SystemReleaseId; readonly rightReleaseId: SystemReleaseId};
}
type ReleaseSummary = {readonly releaseId: SystemReleaseId; readonly systemId: SystemBuilderSystemId;
  readonly revisionId: SystemBuilderRevisionId; readonly lockDigest: SystemBuildDigest; readonly releaseDigest: SystemBuildDigest};
export interface HeadlessComparedSystemReleases {
  readonly workspaceId: WorkspaceId; readonly effects: "none"; readonly artifactIntegrity: "not-checked";
  readonly left: ReleaseSummary; readonly right: ReleaseSummary; readonly comparison: SystemReleaseComparison;
}
export type HeadlessSystemReleaseReadRequest = HeadlessSystemReleasePreparationRequest | HeadlessSystemReleaseComparisonRequest;
export function isHeadlessSystemReleaseReadOperation(value: unknown): value is HeadlessSystemReleaseReadRequest["operation"] {
  return value === "systems.prepare-release" || value === "systems.compare-releases";
}
export function readHeadlessSystemReleaseReadRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const value = row(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    return value.operation === "systems.prepare-release" ? readHeadlessSystemReleasePreparationRequest(value, host) :
      value.operation === "systems.compare-releases" ? readHeadlessSystemReleaseComparisonRequest(value, host) : {ok: false, code: "headless.invalid-request"} as const;
  } catch {return {ok: false, code: "headless.invalid-request"} as const;}
}
/** Public projection preserves correlation and never implies byte verification. */
export function readHeadlessSystemReleaseReadReply(raw: unknown, request: HeadlessSystemReleaseReadRequest) {
  try {
    const value = row(copyBoundedPassiveData(raw), ["ok", "code", "operation", "value"], ["ok"]);
    if (value.ok === false && Object.keys(value).length === 2) {
      switch (value.code) {
        case "headless.not-ready": case "headless.source-not-ready": return {ok: false, code: "headless.source-not-ready"} as const;
        case "headless.forbidden": case "headless.stale": return {ok: false, code: value.code} as const;
        default: return {ok: false, code: "headless.unavailable"} as const;
      }
    }
    row(value, ["ok", "operation", "value"]);
    if (value.ok !== true || value.operation !== request.operation) fail();
    return request.operation === "systems.prepare-release" ?
      {ok: true, operation: request.operation, value: readHeadlessPreparedSystemRelease(value.value, request)} as const :
      {ok: true, operation: request.operation, value: readHeadlessComparedSystemReleases(value.value, request)} as const;
  } catch {return {ok: false, code: "headless.unavailable"} as const;}
}
function fail(): never {throw Error("System release metadata is unavailable.");}
function hasOwn(value: object, key: string): boolean {return Object.prototype.hasOwnProperty.call(value, key);}
function row(raw: unknown, keys: readonly string[], required: readonly string[] = keys) {
  const value = readStrictPassiveRecord(raw, keys);
  if (required.some(key => !hasOwn(value, key))) fail(); return value;
}
function exact<T extends string>(raw: unknown, normalize: (value: string) => T): T {
  const value = readHeadlessSystemLifecycleIdentity(raw), parsed = normalize(value); if (parsed !== value) fail(); return parsed;
}
function count(value: unknown, maximum = 10000, minimum = 0): number {
  if (!Number.isSafeInteger(value) || (value as number) < minimum || (value as number) > maximum) fail(); return value as number;
}
function fingerprint(value: unknown): string {if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) fail(); return value;}
function budget(value: unknown) {if (new TextEncoder().encode(JSON.stringify(value)).byteLength > HEADLESS_SYSTEM_LIFECYCLE_REPLY_BYTES) fail();}
const targetKeys = ["hostIncarnationId", "workspaceId", "systemId", "revisionId", "buildId", "buildRevision", "lockDigest", "idempotencyKey"] as const;
function target(raw: unknown, host: HeadlessHostIncarnationId): HeadlessSystemReleaseTarget {
  const value = row(raw, [...targetKeys, "testTaskId"], targetKeys);
  if (!isHeadlessHostIncarnationId(host) || value.hostIncarnationId !== host || !isWorkspaceId(value.workspaceId) ||
      !isHeadlessHostIncarnationId(value.idempotencyKey) || hasOwn(value, "testTaskId") && !isHeadlessHostIncarnationId(value.testTaskId)) fail();
  readHeadlessSystemLifecycleIdentity(value.workspaceId);
  return {hostIncarnationId: host, workspaceId: value.workspaceId,
    systemId: exact(value.systemId, normalizeSystemBuilderSystemId), revisionId: exact(value.revisionId, normalizeSystemBuilderRevisionId),
    buildId: exact(value.buildId, normalizeSystemBuildId), buildRevision: count(value.buildRevision, Number.MAX_SAFE_INTEGER, 1),
    lockDigest: exact(value.lockDigest, normalizeSystemBuildDigest), idempotencyKey: value.idempotencyKey,
    ...(hasOwn(value, "testTaskId") ? {testTaskId: value.testTaskId as string} : {})};
}
export function readHeadlessSystemReleasePreparationRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const value = row(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    if (value.version !== HEADLESS_CONTRACT_VERSION || value.operation !== "systems.prepare-release") fail();
    const request: HeadlessSystemReleasePreparationRequest = {version: HEADLESS_CONTRACT_VERSION, operation: value.operation, input: target(value.input, host)};
    budget(request); return {ok: true, request} as const;
  } catch {return {ok: false, code: "headless.invalid-request"} as const;}
}
function compatibility(raw: unknown): SystemReleaseCompatibility {
  const value = row(raw, ["deploymentProfiles", "hostApiVersion", "runtimeAbiVersion"], ["deploymentProfiles", "hostApiVersion"]);
  if (!Array.isArray(value.deploymentProfiles) || !value.deploymentProfiles.length || value.deploymentProfiles.length > 4) fail();
  const deploymentProfiles = value.deploymentProfiles.map(profile => {
    if (typeof profile !== "string") fail(); const normalized = normalizeAssetImplementationDeploymentProfile(profile); if (normalized !== profile) fail(); return normalized;
  });
  if (new Set(deploymentProfiles).size !== deploymentProfiles.length) fail();
  return {deploymentProfiles, hostApiVersion: readHeadlessSystemLifecycleIdentity(value.hostApiVersion),
    ...(hasOwn(value, "runtimeAbiVersion") ? {runtimeAbiVersion: readHeadlessSystemLifecycleIdentity(value.runtimeAbiVersion)} : {})};
}
export function readHeadlessPreparedSystemRelease(raw: unknown, incoming: HeadlessSystemReleasePreparationRequest): HeadlessPreparedSystemRelease {
  const original = row(copyBoundedPassiveData(incoming), ["version", "operation", "input"]), originalInput = row(original.input, [...targetKeys, "testTaskId"], targetKeys);
  if (!isHeadlessHostIncarnationId(originalInput.hostIncarnationId)) fail();
  const parsed = readHeadlessSystemReleasePreparationRequest(original, originalInput.hostIncarnationId); if (!parsed.ok) fail();
  const request = parsed.request, value = row(copyBoundedPassiveData(raw), ["workspaceId", "effects", "approval", "artifactIntegrity", "executionReadiness",
    "destination", "compatibility", "requiredScopes", "summary", "recordedTest", "proposal"]);
  if (value.workspaceId !== request.input.workspaceId || value.effects !== "none" || value.approval !== "required" ||
      value.artifactIntegrity !== "not-checked" || value.executionReadiness !== "not-checked") fail();
  const destination = row(value.destination, ["kind", "workspaceId"]);
  if (destination.kind !== "workspace-release" || destination.workspaceId !== request.input.workspaceId) fail();
  const proposal = row(value.proposal, ["request", "sourceFingerprint"]), draft = row(proposal.request, ["version", "operation", "input"]);
  if (draft.version !== request.version || draft.operation !== "systems.approve-release") fail();
  const input = row(draft.input, [...targetKeys, "testTaskId", "releaseId", "releaseDigest", "artifactSetDigest", "preparationDigest", "resources"],
    [...targetKeys, "releaseId", "releaseDigest", "artifactSetDigest", "preparationDigest", "resources"]);
  const {releaseId, releaseDigest, artifactSetDigest, preparationDigest, resources: source, ...rawTarget} = input;
  const bound = target(rawTarget, request.input.hostIncarnationId);
  if (JSON.stringify(bound) !== JSON.stringify(request.input) || !Array.isArray(source) || source.length > HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT) fail();
  const resources = source.map(readHeadlessSystemResourceReference);
  const keys = resources.map(resource => resource.kind === "model-record" ? `model:${resource.instanceId}` :
    JSON.stringify([resource.instanceId, resource.reference.kind, resource.reference.id, resource.reference.version]));
  if (new Set(keys).size !== resources.length) fail();
  const requiredScopes = HEADLESS_SYSTEM_RELEASE_SCOPES.filter(scope => scope !== "model:read" || resources.some(resource => resource.kind === "model-record"));
  if (JSON.stringify(value.requiredScopes) !== JSON.stringify(requiredScopes)) fail();
  const exactDigest = exact(releaseDigest, normalizeSystemBuildDigest), exactRelease = exact(releaseId, normalizeSystemReleaseId);
  if (exactRelease !== `system-release:${exactDigest.slice(7)}` || proposal.sourceFingerprint !== `sha256:${fingerprint(preparationDigest)}`) fail();
  const summary = row(value.summary, ["outputCount", "evidenceCount", "resourceCount", "assurance"]);
  if (summary.resourceCount !== resources.length || !["repeatable", "independently-reproduced", "not-verified"].includes(summary.assurance as string)) fail();
  let recordedTest: HeadlessRecordedSystemReleaseTest | null = null;
  if (request.input.testTaskId === undefined) {if (value.recordedTest !== null) fail();}
  else {
    const test = row(value.recordedTest, ["taskId", "profileId", "manifestDigest", "evidenceDigest", "passed", "notApplicable", "integrity"]);
    const passed = count(test.passed, 8, 6), notApplicable = count(test.notApplicable, 2);
    if (test.taskId !== request.input.testTaskId || test.profileId !== HEADLESS_SYSTEM_TEST_PROFILE.id || test.integrity !== "not-checked" || passed + notApplicable !== 8) fail();
    recordedTest = {taskId: request.input.testTaskId, profileId: HEADLESS_SYSTEM_TEST_PROFILE.id,
      manifestDigest: exact(test.manifestDigest, normalizeSystemBuildDigest), evidenceDigest: exact(test.evidenceDigest, normalizeSystemBuildDigest), passed, notApplicable, integrity: "not-checked"};
  }
  const result: HeadlessPreparedSystemRelease = {workspaceId: request.input.workspaceId, effects: "none", approval: "required",
    artifactIntegrity: "not-checked", executionReadiness: "not-checked", destination: {kind: "workspace-release", workspaceId: request.input.workspaceId},
    compatibility: compatibility(value.compatibility), requiredScopes,
    summary: {outputCount: count(summary.outputCount), evidenceCount: count(summary.evidenceCount), resourceCount: resources.length, assurance: summary.assurance as SystemBuildAssurance},
    recordedTest, proposal: {sourceFingerprint: proposal.sourceFingerprint as string,
      request: {version: request.version, operation: "systems.approve-release", input: {...bound, releaseId: exactRelease, releaseDigest: exactDigest,
        artifactSetDigest: exact(artifactSetDigest, normalizeSystemBuildDigest), preparationDigest: fingerprint(preparationDigest), resources}}}};
  budget(result); return result;
}
export function readHeadlessSystemReleaseComparisonRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const value = row(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    if (value.version !== HEADLESS_CONTRACT_VERSION || value.operation !== "systems.compare-releases") fail();
    const input = row(value.input, ["hostIncarnationId", "workspaceId", "leftReleaseId", "rightReleaseId"]);
    if (!isHeadlessHostIncarnationId(host) || input.hostIncarnationId !== host || !isWorkspaceId(input.workspaceId)) fail();
    readHeadlessSystemLifecycleIdentity(input.workspaceId);
    const request: HeadlessSystemReleaseComparisonRequest = {version: HEADLESS_CONTRACT_VERSION, operation: value.operation,
      input: {hostIncarnationId: host, workspaceId: input.workspaceId, leftReleaseId: exact(input.leftReleaseId, normalizeSystemReleaseId), rightReleaseId: exact(input.rightReleaseId, normalizeSystemReleaseId)}};
    budget(request); return {ok: true, request} as const;
  } catch {return {ok: false, code: "headless.invalid-request"} as const;}
}
export function readHeadlessComparedSystemReleases(raw: unknown, incoming: HeadlessSystemReleaseComparisonRequest): HeadlessComparedSystemReleases {
  const original = row(copyBoundedPassiveData(incoming), ["version", "operation", "input"]), originalInput = row(original.input, ["hostIncarnationId", "workspaceId", "leftReleaseId", "rightReleaseId"]);
  if (!isHeadlessHostIncarnationId(originalInput.hostIncarnationId)) fail();
  const parsed = readHeadlessSystemReleaseComparisonRequest(original, originalInput.hostIncarnationId); if (!parsed.ok) fail();
  const request = parsed.request;
  const value = row(copyBoundedPassiveData(raw), ["workspaceId", "effects", "artifactIntegrity", "left", "right", "comparison"]);
  if (value.workspaceId !== request.input.workspaceId || value.effects !== "none" || value.artifactIntegrity !== "not-checked") fail();
  function readSummary(raw: unknown, id: SystemReleaseId): ReleaseSummary {
    const s = row(raw, ["releaseId", "systemId", "revisionId", "lockDigest", "releaseDigest"]); if (s.releaseId !== id) fail();
    return {releaseId: id, systemId: exact(s.systemId, normalizeSystemBuilderSystemId), revisionId: exact(s.revisionId, normalizeSystemBuilderRevisionId),
      lockDigest: exact(s.lockDigest, normalizeSystemBuildDigest), releaseDigest: exact(s.releaseDigest, normalizeSystemBuildDigest)};
  }
  const left = readSummary(value.left, request.input.leftReleaseId), right = readSummary(value.right, request.input.rightReleaseId);
  const c = row(value.comparison, ["sameInputs", "sameArtifacts", "changedImplementationInstanceIds", "addedArtifactDigests", "removedArtifactDigests"]);
  if (c.sameInputs !== (left.lockDigest === right.lockDigest) || c.sameArtifacts !== (left.releaseDigest === right.releaseDigest)) fail();
  function list(raw: unknown, parse: (value: unknown) => string): string[] {
    if (!Array.isArray(raw) || raw.length > HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT) fail();
    const values = raw.map(parse); if (new Set(values).size !== values.length) fail(); return values;
  }
  const changedImplementationInstanceIds = list(c.changedImplementationInstanceIds, id => readHeadlessAssetReference({kind: "asset-instance", id}).id),
    addedArtifactDigests = list(c.addedArtifactDigests, item => exact(item, normalizeSystemBuildDigest)),
    removedArtifactDigests = list(c.removedArtifactDigests, item => exact(item, normalizeSystemBuildDigest));
  if (addedArtifactDigests.some(digest => removedArtifactDigests.includes(digest)) || c.sameArtifacts && (addedArtifactDigests.length || removedArtifactDigests.length)) fail();
  if (left.releaseId === right.releaseId && (JSON.stringify(left) !== JSON.stringify(right) || changedImplementationInstanceIds.length)) fail();
  const result: HeadlessComparedSystemReleases = {workspaceId: request.input.workspaceId, effects: "none", artifactIntegrity: "not-checked", left, right,
    comparison: {sameInputs: c.sameInputs as boolean, sameArtifacts: c.sameArtifacts as boolean, changedImplementationInstanceIds, addedArtifactDigests, removedArtifactDigests}};
  budget(result); return result;
}
