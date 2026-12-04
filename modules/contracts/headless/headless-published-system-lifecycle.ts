import {copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {normalizeSystemReleaseId, type SystemReleaseId} from "../system-build";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId,
  type SystemBuilderSystemId, type SystemBuilderRevisionId} from "../system-builder";
import type {SystemPublishedLifecycleAction, SystemPublishedLifecycleState,
  SystemDeploymentHealthStatus, SystemDeploymentRuntimeKind} from "../system-deployment";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";
import {readHeadlessSystemLifecycleIdentity} from "./headless-system-lifecycle-inputs";

/** Private metadata only. This codec registers no public operation or command. */
export const HEADLESS_PUBLISHED_SYSTEM_LIFECYCLE_REPLY_BYTES = 4096;
export const HEADLESS_PUBLISHED_SYSTEM_LIFECYCLE_READ_SCOPES = Object.freeze([
  "workspace:read", "asset:read", "artifact:read", "runtime:read", "model:read",
] as const);
export type HeadlessPublishedSystemLifecycleReadScope = typeof HEADLESS_PUBLISHED_SYSTEM_LIFECYCLE_READ_SCOPES[number];
export interface HeadlessPublishedSystemLifecycleReadRequest {
  readonly version: typeof HEADLESS_CONTRACT_VERSION;
  readonly operation: "systems.read-lifecycle";
  readonly input: {readonly hostIncarnationId: HeadlessHostIncarnationId; readonly workspaceId: WorkspaceId;
    readonly releaseId: SystemReleaseId};
}
export interface HeadlessPublishedSystemLifecycle {
  readonly workspaceId: WorkspaceId; readonly releaseId: SystemReleaseId;
  readonly systemId: SystemBuilderSystemId; readonly revisionId: SystemBuilderRevisionId;
  readonly effects: "none"; readonly executionReadiness: "not-checked"; readonly operationalAuthority: "not-granted";
  readonly state: SystemPublishedLifecycleState; readonly revision: string;
  readonly eligibleActions: readonly SystemPublishedLifecycleAction[];
  readonly health: SystemDeploymentHealthStatus; readonly runtimeKind?: SystemDeploymentRuntimeKind;
}
const actions = ["install", "activate", "deactivate", "start", "stop", "uninstall"] as const satisfies readonly SystemPublishedLifecycleAction[];
const states = ["not-installed", "active-stopped", "inactive-stopped", "running", "recovering"] as const satisfies readonly SystemPublishedLifecycleState[];
const health = ["unknown", "starting", "ready", "not-ready", "unhealthy", "stopped"] as const satisfies readonly SystemDeploymentHealthStatus[];
const faults = ["headless.invalid-request", "headless.host-changed", "headless.forbidden", "headless.source-not-ready", "headless.unavailable"] as const;
export type HeadlessPublishedSystemLifecycleFailure = {readonly ok: false; readonly code: typeof faults[number]};
export type HeadlessPublishedSystemLifecycleReply = HeadlessPublishedSystemLifecycleFailure |
  {readonly ok: true; readonly operation: "systems.read-lifecycle"; readonly value: HeadlessPublishedSystemLifecycle};

function fail(): never {throw Error("Published System lifecycle metadata is unavailable.");}
function row(raw: unknown, keys: readonly string[], required: readonly string[] = keys) {
  const value = readStrictPassiveRecord(raw, keys);
  if (required.some(key => !Object.prototype.hasOwnProperty.call(value, key))) fail();
  return value;
}
function exact<T extends string>(raw: unknown, normalize: (value: string) => T): T {
  const value = readHeadlessSystemLifecycleIdentity(raw), normalized = normalize(value);
  if (value !== normalized) fail(); return normalized;
}
function choice<T extends string>(raw: unknown, choices: readonly T[]): T {
  if (typeof raw !== "string" || !(choices as readonly string[]).includes(raw)) fail();
  return raw as T;
}
export function readHeadlessPublishedSystemLifecycleRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const value = row(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    if (value.version !== HEADLESS_CONTRACT_VERSION || value.operation !== "systems.read-lifecycle" || !isHeadlessHostIncarnationId(host)) fail();
    const input = row(value.input, ["hostIncarnationId", "workspaceId", "releaseId"]);
    if (!isHeadlessHostIncarnationId(input.hostIncarnationId) || !isWorkspaceId(input.workspaceId) ||
        input.workspaceId.length > 160 || /[\u0000-\u001f\u007f]/.test(input.workspaceId) || hasKnownPassiveCredential(input.workspaceId)) fail();
    if (input.hostIncarnationId !== host) return {ok: false, code: "headless.host-changed"} as const;
    const request: HeadlessPublishedSystemLifecycleReadRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.read-lifecycle",
      input: {hostIncarnationId: host, workspaceId: input.workspaceId, releaseId: exact(input.releaseId, normalizeSystemReleaseId)}};
    return {ok: true, request} as const;
  } catch {return {ok: false, code: "headless.invalid-request"} as const;}
}
/** Read only the selected public projection, never an original launch descriptor or diagnostics. */
export function readHeadlessPublishedSystemLifecycle(raw: unknown, request: HeadlessPublishedSystemLifecycleReadRequest): HeadlessPublishedSystemLifecycle {
  const value = row(copyBoundedPassiveData(raw), ["workspaceId", "releaseId", "systemId", "revisionId", "effects", "executionReadiness",
    "operationalAuthority", "state", "revision", "eligibleActions", "health", "runtimeKind"],
    ["workspaceId", "releaseId", "systemId", "revisionId", "effects", "executionReadiness", "operationalAuthority", "state", "revision", "eligibleActions", "health"]);
  if (value.workspaceId !== request.input.workspaceId || value.releaseId !== request.input.releaseId ||
      value.effects !== "none" || value.executionReadiness !== "not-checked" || value.operationalAuthority !== "not-granted") fail();
  if (!Array.isArray(value.eligibleActions) || value.eligibleActions.length > actions.length) fail();
  const eligibleActions = value.eligibleActions.map(action => choice(action, actions));
  if (new Set(eligibleActions).size !== eligibleActions.length) fail();
  const result: HeadlessPublishedSystemLifecycle = {workspaceId: request.input.workspaceId, releaseId: request.input.releaseId,
    systemId: exact(value.systemId, normalizeSystemBuilderSystemId), revisionId: exact(value.revisionId, normalizeSystemBuilderRevisionId),
    effects: "none", executionReadiness: "not-checked", operationalAuthority: "not-granted",
    state: choice(value.state, states), revision: readHeadlessSystemLifecycleIdentity(value.revision), eligibleActions,
    health: choice(value.health, health), ...(value.runtimeKind === undefined ? {} : {runtimeKind: choice(value.runtimeKind, ["visual", "service"] as const)})};
  if (new TextEncoder().encode(JSON.stringify(result)).byteLength > HEADLESS_PUBLISHED_SYSTEM_LIFECYCLE_REPLY_BYTES) fail();
  return result;
}
export function readHeadlessPublishedSystemLifecycleReply(raw: unknown, request: HeadlessPublishedSystemLifecycleReadRequest): HeadlessPublishedSystemLifecycleReply {
  try {
    const value = row(copyBoundedPassiveData(raw), ["ok", "operation", "value", "code"], ["ok"]);
    if (value.ok === false) {row(value, ["ok", "code"]); return {ok: false, code: choice(value.code, faults)};}
    row(value, ["ok", "operation", "value"]);
    if (value.ok !== true || value.operation !== request.operation) fail();
    return {ok: true, operation: request.operation, value: readHeadlessPublishedSystemLifecycle(value.value, request)};
  } catch {return {ok: false, code: "headless.unavailable"};}
}
