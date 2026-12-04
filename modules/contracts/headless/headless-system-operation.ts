import {copyBoundedPassiveData, readStrictPassiveRecord} from "../shared";
import type {SystemDeploymentQuotaPolicy, SystemPublishedLifecycleAction} from "../system-deployment";
import {normalizeSystemBuildDigest, normalizeSystemReleaseId, type SystemBuildDigest} from "../system-build";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";
import {readHeadlessPublishedSystemLifecycleRequest, readHeadlessPublishedSystemLifecycle,
  type HeadlessPublishedSystemLifecycleReadRequest, type HeadlessPublishedSystemLifecycle} from "./headless-published-system-lifecycle";
import {HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT, HEADLESS_SYSTEM_LIFECYCLE_REPLY_BYTES,
  readHeadlessSystemLifecycleIdentity, readHeadlessSystemResourceReference, readHeadlessSystemLifecycleInputs,
  type HeadlessSystemResourceReference, type HeadlessSystemLifecycleInputs} from "./headless-system-lifecycle-inputs";
import {headlessSystemBuildResourceKey} from "./headless-system-build-preparation";
import type {WorkspaceId} from "../workspace";

/** Private intent only: neither this codec nor a displayed proposal grants permission. */
export const HEADLESS_SYSTEM_OPERATION_ACTIONS = Object.freeze(["install", "activate", "deactivate", "start", "stop", "uninstall"] as const);
export const HEADLESS_SYSTEM_OPERATION_SCOPES = Object.freeze([
  "workspace:read", "asset:read", "asset:write", "artifact:read", "runtime:read", "runtime:admin", "model:read",
] as const);
export type HeadlessSystemOperationScope = typeof HEADLESS_SYSTEM_OPERATION_SCOPES[number];
export interface HeadlessSystemOperationPreparationRequest {
  readonly version: typeof HEADLESS_CONTRACT_VERSION;
  readonly operation: "systems.prepare-operation";
  readonly input: HeadlessPublishedSystemLifecycleReadRequest["input"] & {
    readonly action: SystemPublishedLifecycleAction; readonly expectedRevision: string; readonly idempotencyKey: string;
  };
}
export interface HeadlessSystemOperationDraft {
  readonly version: typeof HEADLESS_CONTRACT_VERSION; readonly operation: "systems.invoke-lifecycle";
  readonly input: HeadlessSystemOperationPreparationRequest["input"] & {
    readonly lifecycle: HeadlessPublishedSystemLifecycle;
    readonly lockDigest: SystemBuildDigest; readonly releaseDigest: SystemBuildDigest;
    readonly hostPolicyDigest: string; readonly operationPolicyDigest: string; readonly preparationDigest: string;
    readonly operationContextDigest: string; readonly selectedRunDigest: string | null;
    readonly relatedRelease: Extract<HeadlessSystemLifecycleInputs, {kind: "release"}> | null;
    readonly resources: readonly HeadlessSystemResourceReference[];
    readonly limits: SystemDeploymentQuotaPolicy;
  };
}
export interface HeadlessPreparedSystemOperation {
  readonly workspaceId: HeadlessPublishedSystemLifecycleReadRequest["input"]["workspaceId"];
  readonly effects: "none"; readonly approval: "required"; readonly artifactIntegrity: "not-checked";
  readonly executionReadiness: "not-checked";
  readonly requiredScopes: readonly HeadlessSystemOperationScope[];
  readonly summary: ReturnType<typeof headlessSystemOperationEffects>;
  readonly proposal: {readonly request: HeadlessSystemOperationDraft; readonly sourceFingerprint: string};
}
export function headlessSystemOperationEffects(action: SystemPublishedLifecycleAction, affectsPrevious = false) {
  if (affectsPrevious && action !== "install" && action !== "activate") fail();
  return {action, lifecycleActions: action === "install" ? ["install", "activate"] as const : [action],
    runtimeData: action === "uninstall" ? "retained" as const : "not-deleted" as const,
    previousDeployment: affectsPrevious ? "stop-and-deactivate" as const : "not-affected" as const,
    windowAuthority: "not-granted" as const};
}
function fail(): never {throw Error("Published System operation proposal is unavailable.");}
function row(raw: unknown, keys: readonly string[]) {
  const value = readStrictPassiveRecord(raw, keys);
  if (keys.some(key => !Object.prototype.hasOwnProperty.call(value, key))) fail();
  return value;
}
function fingerprint(value: unknown): string {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) fail(); return value;
}
function buildDigest(value: unknown): SystemBuildDigest {
  if (typeof value !== "string" || !/^sha256:[a-f0-9]{64}$/.test(value)) fail();
  const result = normalizeSystemBuildDigest(value); if (result !== value) fail(); return result;
}
export function readHeadlessSystemOperationLimits(raw: unknown): SystemDeploymentQuotaPolicy {
  const keys = ["maximumRunSeconds", "maximumMemoryMiB", "maximumOutputBytes", "maximumConcurrentRuns"] as const;
  const value = row(raw, keys);
  for (const key of keys) if (!Number.isSafeInteger(value[key]) || (value[key] as number) < 1) fail();
  return Object.fromEntries(keys.map(key => [key, value[key]])) as unknown as SystemDeploymentQuotaPolicy;
}
function statusRequest(request: HeadlessSystemOperationPreparationRequest): HeadlessPublishedSystemLifecycleReadRequest {
  const {hostIncarnationId, workspaceId, releaseId} = request.input;
  return {version: request.version, operation: "systems.read-lifecycle", input: {hostIncarnationId, workspaceId, releaseId}};
}
export function readHeadlessSystemOperationPreparationRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const value = row(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    if (value.version !== HEADLESS_CONTRACT_VERSION || value.operation !== "systems.prepare-operation") fail();
    const input = row(value.input, ["hostIncarnationId", "workspaceId", "releaseId", "action", "expectedRevision", "idempotencyKey"]);
    const {action, expectedRevision, idempotencyKey, ...identity} = input;
    const parsed = readHeadlessPublishedSystemLifecycleRequest({version: value.version, operation: "systems.read-lifecycle", input: identity}, host);
    if (!parsed.ok) return parsed;
    if (typeof action !== "string" || !(HEADLESS_SYSTEM_OPERATION_ACTIONS as readonly string[]).includes(action) || !isHeadlessHostIncarnationId(idempotencyKey)) fail();
    const request: HeadlessSystemOperationPreparationRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.prepare-operation",
      input: {...parsed.request.input, action: action as SystemPublishedLifecycleAction,
        expectedRevision: readHeadlessSystemLifecycleIdentity(expectedRevision), idempotencyKey}};
    return {ok: true, request} as const;
  } catch {return {ok: false, code: "headless.invalid-request"} as const;}
}
export function readHeadlessSystemOperationDraft(raw: unknown, request: HeadlessSystemOperationPreparationRequest): HeadlessSystemOperationDraft {
  const value = row(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
  if (value.version !== request.version || value.operation !== "systems.invoke-lifecycle") fail();
  const input = row(value.input, ["hostIncarnationId", "workspaceId", "releaseId", "action", "expectedRevision", "idempotencyKey",
    "lifecycle", "lockDigest", "releaseDigest", "hostPolicyDigest", "operationPolicyDigest", "preparationDigest", "operationContextDigest",
    "selectedRunDigest", "relatedRelease", "resources", "limits"]);
  const {lifecycle: rawStatus, lockDigest, releaseDigest, hostPolicyDigest, operationPolicyDigest, preparationDigest,
    operationContextDigest, selectedRunDigest, relatedRelease: rawRelated, resources: rawResources, limits, ...target} = input;
  const parsed = readHeadlessSystemOperationPreparationRequest({version: value.version, operation: "systems.prepare-operation", input: target}, request.input.hostIncarnationId);
  if (!parsed.ok || Object.entries(request.input).some(([key, expected]) =>
      parsed.request.input[key as keyof HeadlessSystemOperationPreparationRequest["input"]] !== expected)) fail();
  const lifecycle = readHeadlessPublishedSystemLifecycle(rawStatus, statusRequest(request));
  if (lifecycle.revision !== request.input.expectedRevision || !lifecycle.eligibleActions.includes(request.input.action)) fail();
  if (!Array.isArray(rawResources) || rawResources.length > HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT) fail();
  const resources = rawResources.map(readHeadlessSystemResourceReference);
  if (new Set(resources.map(headlessSystemBuildResourceKey)).size !== resources.length) fail();
  let relatedRelease: Extract<HeadlessSystemLifecycleInputs, {kind: "release"}> | null = null;
  if (rawRelated !== null) {
    if (request.input.action !== "install" && request.input.action !== "activate") fail();
    const raw = readStrictPassiveRecord(rawRelated, ["workspaceId", "systemId", "revisionId", "effects", "executionReadiness", "resources", "kind",
      "releaseId", "sourceBuildId", "lockDigest", "releaseDigest", "assurance", "artifactCount"]);
    const releaseId = readHeadlessSystemLifecycleIdentity(raw.releaseId);
    if (normalizeSystemReleaseId(releaseId) !== releaseId) fail();
    const source = readHeadlessSystemLifecycleInputs(raw, {version: request.version, operation: "systems.lifecycle-inputs",
      input: {hostIncarnationId: request.input.hostIncarnationId, workspaceId: request.input.workspaceId, selection: {kind: "release", releaseId: normalizeSystemReleaseId(releaseId)}}});
    if (source.kind !== "release") fail(); relatedRelease = source;
  }
  if (new Set([...resources, ...(relatedRelease?.resources ?? [])].map(headlessSystemBuildResourceKey)).size > HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT) fail();
  if (request.input.action === "stop" ? selectedRunDigest === null : selectedRunDigest !== null) fail();
  const result: HeadlessSystemOperationDraft = {version: request.version, operation: "systems.invoke-lifecycle",
    input: {...request.input, lifecycle, lockDigest: buildDigest(lockDigest), releaseDigest: buildDigest(releaseDigest),
      hostPolicyDigest: fingerprint(hostPolicyDigest), operationPolicyDigest: fingerprint(operationPolicyDigest), preparationDigest: fingerprint(preparationDigest), resources,
      operationContextDigest: fingerprint(operationContextDigest), selectedRunDigest: selectedRunDigest === null ? null : fingerprint(selectedRunDigest),
      relatedRelease, limits: readHeadlessSystemOperationLimits(limits)}};
  budget(result); return result;
}
export function readHeadlessPreparedSystemOperation(raw: unknown, request: HeadlessSystemOperationPreparationRequest): HeadlessPreparedSystemOperation {
  const value = row(copyBoundedPassiveData(raw), ["workspaceId", "effects", "approval", "artifactIntegrity", "executionReadiness", "requiredScopes", "summary", "proposal"]);
  if (value.workspaceId !== request.input.workspaceId || value.effects !== "none" || value.approval !== "required" ||
      value.artifactIntegrity !== "not-checked" || value.executionReadiness !== "not-checked") fail();
  const proposal = row(value.proposal, ["request", "sourceFingerprint"]), draft = readHeadlessSystemOperationDraft(proposal.request, request);
  if (proposal.sourceFingerprint !== `sha256:${draft.input.preparationDigest}`) fail();
  const requiredScopes = HEADLESS_SYSTEM_OPERATION_SCOPES.filter(scope => scope !== "model:read" ||
    [...draft.input.resources, ...(draft.input.relatedRelease?.resources ?? [])].some(resource => resource.kind === "model-record"));
  if (!Array.isArray(value.requiredScopes) || JSON.stringify(value.requiredScopes) !== JSON.stringify(requiredScopes)) fail();
  const summary = headlessSystemOperationEffects(draft.input.action, draft.input.relatedRelease !== null), actual = row(value.summary, ["action", "lifecycleActions", "runtimeData", "previousDeployment", "windowAuthority"]);
  if (actual.action !== summary.action || actual.runtimeData !== summary.runtimeData || actual.windowAuthority !== summary.windowAuthority ||
      actual.previousDeployment !== summary.previousDeployment || JSON.stringify(actual.lifecycleActions) !== JSON.stringify(summary.lifecycleActions)) fail();
  const result: HeadlessPreparedSystemOperation = {workspaceId: request.input.workspaceId, effects: "none", approval: "required",
    artifactIntegrity: "not-checked", executionReadiness: "not-checked", requiredScopes, summary,
    proposal: {request: draft, sourceFingerprint: proposal.sourceFingerprint as string}};
  budget(result); return result;
}
/** Closed standalone approval descriptor; global plan parsing stays disabled. */
export function readHeadlessSystemOperationPlanRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const value = row(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    if (value.operation !== "systems.invoke-lifecycle") fail();
    const input = row(value.input, ["hostIncarnationId", "workspaceId", "releaseId", "action", "expectedRevision", "idempotencyKey",
      "lifecycle", "lockDigest", "releaseDigest", "hostPolicyDigest", "operationPolicyDigest", "preparationDigest", "operationContextDigest",
      "selectedRunDigest", "relatedRelease", "resources", "limits"]);
    const {lifecycle: _status, lockDigest: _lock, releaseDigest: _release, hostPolicyDigest: _policy, operationPolicyDigest: _operationPolicy, preparationDigest: _digest,
      operationContextDigest: _context, selectedRunDigest: _run, relatedRelease: _related, resources: _resources, limits: _limits, ...target} = input;
    const parsed = readHeadlessSystemOperationPreparationRequest({version: value.version, operation: "systems.prepare-operation", input: target}, host);
    if (!parsed.ok) return parsed;
    return {ok: true, request: readHeadlessSystemOperationDraft(value, parsed.request)} as const;
  } catch {return {ok: false, code: "headless.invalid-request"} as const;}
}
export function projectHeadlessSystemOperationPlanStep(request: HeadlessSystemOperationDraft) {
  const {hostIncarnationId: _host, workspaceId: _workspace, ...input} = request.input;
  return {operation: request.operation, input, effect: "published-system-operation" as const,
    requiredScopes: HEADLESS_SYSTEM_OPERATION_SCOPES.filter(scope => scope !== "model:read" ||
      [...input.resources, ...(input.relatedRelease?.resources ?? [])].some(resource => resource.kind === "model-record")),
    summary: headlessSystemOperationEffects(input.action, input.relatedRelease !== null), artifactIntegrity: "not-checked" as const, executionReadiness: "not-checked" as const};
}
export function headlessOriginalSystemOperationPreparation(request: HeadlessSystemOperationDraft): HeadlessSystemOperationPreparationRequest {
  const {hostIncarnationId, workspaceId, releaseId, action, expectedRevision, idempotencyKey} = request.input;
  return {version: request.version, operation: "systems.prepare-operation",
    input: {hostIncarnationId, workspaceId, releaseId, action, expectedRevision, idempotencyKey}};
}
export function headlessPreparedSystemOperationForPlan(request: HeadlessSystemOperationDraft): HeadlessPreparedSystemOperation {
  const step = projectHeadlessSystemOperationPlanStep(request);
  return {workspaceId: request.input.workspaceId, effects: "none", approval: "required", artifactIntegrity: "not-checked",
    executionReadiness: "not-checked", requiredScopes: step.requiredScopes, summary: step.summary,
    proposal: {request, sourceFingerprint: `sha256:${request.input.preparationDigest}`}};
}
/** Both existing user surfaces use this same passive projected-step reader. */
export function readHeadlessSystemOperationApprovalStep(raw: unknown, host: HeadlessHostIncarnationId, workspaceId: WorkspaceId) {
  try {
    const value = row(copyBoundedPassiveData(raw), ["operation", "input", "effect", "requiredScopes", "summary", "artifactIntegrity", "executionReadiness"]);
    if (value.operation !== "systems.invoke-lifecycle" || value.effect !== "published-system-operation" ||
        value.artifactIntegrity !== "not-checked" || value.executionReadiness !== "not-checked") fail();
    const input = row(value.input, ["releaseId", "action", "expectedRevision", "idempotencyKey", "lifecycle", "lockDigest", "releaseDigest",
      "hostPolicyDigest", "operationPolicyDigest", "preparationDigest", "operationContextDigest", "selectedRunDigest", "relatedRelease", "resources", "limits"]);
    const parsed = readHeadlessSystemOperationPlanRequest({version: HEADLESS_CONTRACT_VERSION, operation: value.operation,
      input: {...input, hostIncarnationId: host, workspaceId}}, host);
    if (!parsed.ok) return parsed;
    readHeadlessPreparedSystemOperation({...headlessPreparedSystemOperationForPlan(parsed.request),
      requiredScopes: value.requiredScopes, summary: value.summary}, headlessOriginalSystemOperationPreparation(parsed.request));
    return parsed;
  } catch {return {ok: false, code: "headless.invalid-request"} as const;}
}
/** Historical result metadata only. This does not grant another action or
 * claim that the recorded lifecycle is still the current live state. */
export interface HeadlessSystemOperationReference {
  readonly workspaceId: WorkspaceId;
  readonly releaseId: HeadlessSystemOperationDraft["input"]["releaseId"];
  readonly action: SystemPublishedLifecycleAction;
  readonly operationContextDigest: string;
  readonly observation: "at-operation-completion";
  readonly lifecycle: HeadlessPublishedSystemLifecycle;
  readonly windowAuthority: "not-granted";
}
/** Shape and workspace correlation only. This public historical projection is
 * not evidence of approval or causal execution. Original owners must still use
 * the stronger request-bound decoder below before disclosure. */
export function readHeadlessSystemOperationReferenceProjection(raw: unknown,
  scope: Pick<HeadlessPublishedSystemLifecycleReadRequest["input"], "hostIncarnationId" | "workspaceId">): HeadlessSystemOperationReference {
  const value = row(copyBoundedPassiveData(raw), ["workspaceId", "releaseId", "action", "operationContextDigest", "observation", "lifecycle", "windowAuthority"]);
  const selected = readHeadlessPublishedSystemLifecycleRequest({version: HEADLESS_CONTRACT_VERSION, operation: "systems.read-lifecycle",
    input: {hostIncarnationId: scope.hostIncarnationId, workspaceId: scope.workspaceId, releaseId: value.releaseId}}, scope.hostIncarnationId);
  if (!selected.ok || value.workspaceId !== scope.workspaceId || typeof value.action !== "string" ||
      !(HEADLESS_SYSTEM_OPERATION_ACTIONS as readonly string[]).includes(value.action) ||
      value.observation !== "at-operation-completion" || value.windowAuthority !== "not-granted") fail();
  const lifecycle = readHeadlessPublishedSystemLifecycle(value.lifecycle, selected.request);
  const result: HeadlessSystemOperationReference = {workspaceId: selected.request.input.workspaceId, releaseId: selected.request.input.releaseId,
    action: value.action as SystemPublishedLifecycleAction, operationContextDigest: fingerprint(value.operationContextDigest),
    observation: "at-operation-completion", lifecycle, windowAuthority: "not-granted"};
  budget(result); return result;
}
export function readHeadlessSystemOperationReference(raw: unknown, request: HeadlessSystemOperationDraft): HeadlessSystemOperationReference {
  const t = request.input, result = readHeadlessSystemOperationReferenceProjection(raw, t);
  if (result.releaseId !== t.releaseId || result.action !== t.action || result.operationContextDigest !== t.operationContextDigest ||
      result.lifecycle.systemId !== t.lifecycle.systemId || result.lifecycle.revisionId !== t.lifecycle.revisionId) fail();
  return result;
}
function budget(value: unknown) {
  if (new TextEncoder().encode(JSON.stringify(value)).byteLength > HEADLESS_SYSTEM_LIFECYCLE_REPLY_BYTES) fail();
}
