import {copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {isSystemBuilderSystemId, normalizeSystemBuilderRevisionId, SYSTEM_BUILDER_STATUSES,
  type SystemBuilderRevisionId, type SystemBuilderSystemId, type SystemBuilderStatus} from "../system-builder";
import {normalizeSystemBuildId, normalizeSystemReleaseId, type SystemBuildId, type SystemReleaseId,
  type SystemBuildStatus, type SystemBuildAssurance} from "../system-build";
import type {AssetReferenceKind} from "../asset";
import {readHeadlessAssetReference} from "./headless-asset-metadata";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";

export const HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT = 64;
export const HEADLESS_SYSTEM_LIFECYCLE_REPLY_BYTES = 16 * 1024;
export type HeadlessSystemLifecycleSelection =
  | {readonly kind: "system"; readonly systemId: SystemBuilderSystemId; readonly revisionId: SystemBuilderRevisionId}
  | {readonly kind: "build-preparation"; readonly systemId: SystemBuilderSystemId; readonly revisionId: SystemBuilderRevisionId}
  | {readonly kind: "build"; readonly buildId: SystemBuildId}
  | {readonly kind: "release"; readonly releaseId: SystemReleaseId};
export interface HeadlessSystemLifecycleInputsRequest {
  readonly version: typeof HEADLESS_CONTRACT_VERSION;
  readonly operation: "systems.lifecycle-inputs";
  readonly input: {readonly hostIncarnationId: HeadlessHostIncarnationId; readonly workspaceId: WorkspaceId;
    readonly selection: HeadlessSystemLifecycleSelection};
}
export type HeadlessSystemResourceReference =
  | {readonly instanceId: string; readonly kind: "model-record"; readonly modelRecordId: string; readonly modelRevisionDigest?: string}
  | {readonly instanceId: string; readonly kind: "asset-reference";
      readonly reference: {readonly kind: AssetReferenceKind; readonly id: string; readonly version?: string}};
type Base = {readonly workspaceId: WorkspaceId; readonly effects: "none"; readonly executionReadiness: "not-checked";
  readonly systemId: SystemBuilderSystemId; readonly revisionId: SystemBuilderRevisionId;
  readonly resources: readonly HeadlessSystemResourceReference[]};
export type HeadlessSystemLifecycleInputs = Base & (
  | {readonly kind: "system"; readonly recordStatus: SystemBuilderStatus; readonly recordRevision: number;
      readonly revisionNumber: number; readonly isCurrentRevision: boolean; readonly instanceCount: number; readonly bindingCount: number}
  | {readonly kind: "build-preparation"; readonly ready: boolean;
      readonly checks: readonly {readonly id: "saved" | "active" | "current" | "valid" | "implementations"; readonly status: "passed" | "blocked"}[]}
  | {readonly kind: "build"; readonly buildId: SystemBuildId; readonly buildStatus: SystemBuildStatus; readonly buildRevision: number;
      readonly assurance: SystemBuildAssurance; readonly cancellationRequested: boolean; readonly lockDigest?: string; readonly manifestDigest?: string;
      readonly outputCount: number; readonly evidenceCount: number}
  | {readonly kind: "release"; readonly releaseId: SystemReleaseId; readonly sourceBuildId: SystemBuildId;
      readonly lockDigest: string; readonly releaseDigest: string; readonly assurance: SystemBuildAssurance; readonly artifactCount: number});

function fail(): never {throw new Error("System lifecycle metadata is unavailable.");}
/** Typed identities may contain domain vocabulary, but never paths or credentials. */
export function readHeadlessSystemLifecycleIdentity(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:@-]{0,159}$/.test(value) || value.includes("..") || /^[A-Za-z]:/.test(value) ||
      hasKnownPassiveCredential(value) || /^(?:secret|token|api[_-]?key|password)[_-]/i.test(value)) fail();
  return value;
}
function exact<T extends string>(value: unknown, parse: (value: string) => T): T {
  const text = readHeadlessSystemLifecycleIdentity(value), normalized = parse(text); if (normalized !== text) fail(); return normalized;
}
function digest(value: unknown): string {
  if (typeof value !== "string" || !/^sha256:[a-f0-9]{64}$/.test(value)) fail(); return value;
}
function count(value: unknown, maximum = 10000): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0 || (value as number) > maximum) fail(); return value as number;
}
function flag(value: unknown): boolean {if (typeof value !== "boolean") fail(); return value;}
function enumeration<T extends string>(value: unknown, choices: readonly T[]): T {
  if (typeof value !== "string" || !(choices as readonly string[]).includes(value)) fail(); return value as T;
}
export function readHeadlessSystemResourceReference(raw: unknown): HeadlessSystemResourceReference {
  const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["instanceId", "kind", "modelRecordId", "modelRevisionDigest", "reference"]);
  const instanceId = readHeadlessAssetReference({kind: "asset-instance", id: row.instanceId}).id;
  if (row.kind === "model-record") {
    readStrictPassiveRecord(row, ["instanceId", "kind", "modelRecordId", "modelRevisionDigest"]);
    return {instanceId, kind: "model-record", modelRecordId: readHeadlessSystemLifecycleIdentity(row.modelRecordId),
      ...(row.modelRevisionDigest === undefined ? {} : {modelRevisionDigest: digest(row.modelRevisionDigest)})};
  }
  if (row.kind !== "asset-reference") fail();
  readStrictPassiveRecord(row, ["instanceId", "kind", "reference"]);
  // Preserve the original Asset identity/version semantics and 200/128 limits.
  return {instanceId, kind: "asset-reference", reference: readHeadlessAssetReference(row.reference)};
}
export function readHeadlessSystemLifecycleInputsRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    if (row.version !== HEADLESS_CONTRACT_VERSION || row.operation !== "systems.lifecycle-inputs" || !isHeadlessHostIncarnationId(host)) fail();
    const input = readStrictPassiveRecord(row.input, ["hostIncarnationId", "workspaceId", "selection"]);
    if (!isHeadlessHostIncarnationId(input.hostIncarnationId) || !isWorkspaceId(input.workspaceId)) fail();
    if (input.hostIncarnationId !== host) return {ok: false, code: "headless.host-changed"} as const;
    const selected = readStrictPassiveRecord(input.selection, ["kind", "systemId", "revisionId", "buildId", "releaseId"]);
    let selection: HeadlessSystemLifecycleSelection;
    if (selected.kind === "system" || selected.kind === "build-preparation") {
      readStrictPassiveRecord(selected, ["kind", "systemId", "revisionId"]);
      if (!isSystemBuilderSystemId(selected.systemId)) fail(); readHeadlessSystemLifecycleIdentity(selected.systemId);
      selection = {kind: selected.kind, systemId: selected.systemId, revisionId: exact(selected.revisionId, normalizeSystemBuilderRevisionId)};
    } else if (selected.kind === "build") {
      readStrictPassiveRecord(selected, ["kind", "buildId"]); selection = {kind: "build", buildId: exact(selected.buildId, normalizeSystemBuildId)};
    } else if (selected.kind === "release") {
      readStrictPassiveRecord(selected, ["kind", "releaseId"]); selection = {kind: "release", releaseId: exact(selected.releaseId, normalizeSystemReleaseId)};
    } else fail();
    return {ok: true, request: {version: HEADLESS_CONTRACT_VERSION, operation: "systems.lifecycle-inputs",
      input: {hostIncarnationId: host, workspaceId: input.workspaceId, selection}} satisfies HeadlessSystemLifecycleInputsRequest} as const;
  } catch {return {ok: false, code: "headless.invalid-request"} as const;}
}
export function readHeadlessSystemLifecycleInputs(raw: unknown, request: HeadlessSystemLifecycleInputsRequest): HeadlessSystemLifecycleInputs {
  const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["workspaceId", "effects", "executionReadiness", "systemId", "revisionId", "resources", "kind",
    "recordStatus", "recordRevision", "revisionNumber", "isCurrentRevision", "instanceCount", "bindingCount", "ready", "checks", "buildId", "buildStatus", "buildRevision",
    "assurance", "cancellationRequested", "lockDigest", "manifestDigest", "outputCount", "evidenceCount", "releaseId", "sourceBuildId", "releaseDigest", "artifactCount"]);
  const selected = request.input.selection;
  if (row.workspaceId !== request.input.workspaceId || row.kind !== selected.kind || row.effects !== "none" || row.executionReadiness !== "not-checked" ||
      !isSystemBuilderSystemId(row.systemId)) fail();
  readHeadlessSystemLifecycleIdentity(row.systemId);
  const revisionId = exact(row.revisionId, normalizeSystemBuilderRevisionId);
  if ((selected.kind === "system" || selected.kind === "build-preparation") && (row.systemId !== selected.systemId || revisionId !== selected.revisionId)) fail();
  if (!Array.isArray(row.resources) || row.resources.length > HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT) fail();
  const resources = row.resources.map(readHeadlessSystemResourceReference);
  if (new Set(resources.map(value => value.kind === "model-record" ? `model:${value.instanceId}` :
      JSON.stringify([value.instanceId, value.reference.kind, value.reference.id, value.reference.version]))).size !== resources.length) fail();
  const common = ["workspaceId", "effects", "executionReadiness", "systemId", "revisionId", "resources", "kind"];
  const base: Base = {workspaceId: request.input.workspaceId, effects: "none", executionReadiness: "not-checked", systemId: row.systemId, revisionId, resources};
  let result: HeadlessSystemLifecycleInputs;
  if (selected.kind === "system") {
    readStrictPassiveRecord(row, [...common, "recordStatus", "recordRevision", "revisionNumber", "isCurrentRevision", "instanceCount", "bindingCount"]);
    result = {...base, kind: "system", recordStatus: enumeration(row.recordStatus, SYSTEM_BUILDER_STATUSES), recordRevision: count(row.recordRevision, Number.MAX_SAFE_INTEGER),
      revisionNumber: count(row.revisionNumber, Number.MAX_SAFE_INTEGER), isCurrentRevision: flag(row.isCurrentRevision), instanceCount: count(row.instanceCount, 5000), bindingCount: count(row.bindingCount)};
  } else if (selected.kind === "build-preparation") {
    readStrictPassiveRecord(row, [...common, "ready", "checks"]);
    if (!Array.isArray(row.checks) || row.checks.length !== 5) fail();
    const checks = row.checks.map(value => {const check = readStrictPassiveRecord(value, ["id", "status"]);
      return {id: enumeration(check.id, ["saved", "active", "current", "valid", "implementations"] as const), status: enumeration(check.status, ["passed", "blocked"] as const)};});
    if (new Set(checks.map(value => value.id)).size !== 5 || flag(row.ready) !== checks.every(value => value.status === "passed")) fail();
    result = {...base, kind: "build-preparation", ready: row.ready as boolean, checks};
  } else if (selected.kind === "build") {
    readStrictPassiveRecord(row, [...common, "buildId", "buildStatus", "buildRevision", "assurance", "cancellationRequested", "lockDigest", "manifestDigest", "outputCount", "evidenceCount"]);
    if (row.buildId !== selected.buildId || row.manifestDigest !== undefined && (row.buildStatus !== "succeeded" || row.cancellationRequested !== false || row.lockDigest === undefined)) fail();
    result = {...base, kind: "build", buildId: selected.buildId, buildStatus: enumeration(row.buildStatus, ["queued", "running", "succeeded", "failed", "cancelled"] as const),
      buildRevision: count(row.buildRevision, Number.MAX_SAFE_INTEGER), assurance: enumeration(row.assurance, ["repeatable", "independently-reproduced", "not-verified"] as const),
      cancellationRequested: flag(row.cancellationRequested), ...(row.lockDigest === undefined ? {} : {lockDigest: digest(row.lockDigest)}), ...(row.manifestDigest === undefined ? {} : {manifestDigest: digest(row.manifestDigest)}), outputCount: count(row.outputCount), evidenceCount: count(row.evidenceCount)};
  } else {
    readStrictPassiveRecord(row, [...common, "releaseId", "sourceBuildId", "lockDigest", "releaseDigest", "assurance", "artifactCount"]);
    if (row.releaseId !== selected.releaseId) fail();
    result = {...base, kind: "release", releaseId: selected.releaseId, sourceBuildId: exact(row.sourceBuildId, normalizeSystemBuildId), lockDigest: digest(row.lockDigest),
      releaseDigest: digest(row.releaseDigest), assurance: enumeration(row.assurance, ["repeatable", "independently-reproduced", "not-verified"] as const), artifactCount: count(row.artifactCount)};
  }
  if (new TextEncoder().encode(JSON.stringify(result)).length > HEADLESS_SYSTEM_LIFECYCLE_REPLY_BYTES) fail();
  return result;
}

/** Decode and detach the entire reply before another authority callback. Node
 * entry points must reject proxies before invoking the portable passive codec. */
export function readHeadlessSystemLifecycleInputsReply(raw: unknown, request: HeadlessSystemLifecycleInputsRequest) {
  const unavailable = {ok: false, code: "headless.unavailable"} as const;
  try {
    const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["ok", "code", "operation", "value"]);
    if (row.ok === false) {
      if (Object.keys(row).length !== 2) return unavailable;
      if (row.code === "headless.forbidden" || row.code === "headless.not-found") return {ok: false, code: row.code} as const;
      return unavailable;
    }
    if (row.ok !== true || Object.keys(row).length !== 3 || row.operation !== request.operation) return unavailable;
    return {ok: true, operation: request.operation, value: readHeadlessSystemLifecycleInputs(row.value, request)} as const;
  } catch {return unavailable;}
}
