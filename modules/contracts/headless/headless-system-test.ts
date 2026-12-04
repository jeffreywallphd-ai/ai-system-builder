import {copyBoundedPassiveData, readStrictPassiveRecord, hasKnownPassiveCredential} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {normalizeSystemBuildId, normalizeSystemBuildArtifactId, normalizeSystemBuildDigest, type SystemBuildArtifactDescriptor} from "../system-build";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId} from "../system-builder";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";
import {HEADLESS_MAX_BUILD_PLAN_STEPS} from "./headless-system-management";
import {readHeadlessPlanStepRequest, type HeadlessPlanStepTarget} from "./headless-plan-step-wire";
import {readHeadlessSystemLifecycleIdentity} from "./headless-system-lifecycle-inputs";

/** Data only. These readers do not register a capability, approve a plan or run
 * checks. Node callers apply original Proxy-safe ingress before reflection. */
export const HEADLESS_SYSTEM_TEST_CASES = Object.freeze(["data-round-trip", "authentication-denial", "authorization-denial", "unknown-field-denial",
  "required-field-denial", "stale-update-denial", "protected-field-mask", "audit-evidence"] as const);
export const HEADLESS_SYSTEM_TEST_PROFILE = Object.freeze({id: "trusted-reference-data-v1" as const, scope: "trusted-reference-data-only" as const,
  cases: HEADLESS_SYSTEM_TEST_CASES, modelCalls: 0 as const, externalProviderCalls: 0 as const,
  limits: Object.freeze({maxRecords: 64, maxAuditEntries: 512, maxStoredBytes: 4 * 1024 * 1024, maxEntryBytes: 64 * 1024,
    maxReportBytes: 64 * 1024, maxDurationMs: 30000}),
  requiredScopes: Object.freeze(["workspace:read", "asset:read", "asset:write", "artifact:read", "artifact:write"] as const)});
export const HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE = "application/vnd.ai-system-builder.reference-test-evidence+json";
export const HEADLESS_SYSTEM_TEST_STAGES = Object.freeze(["target", "build", "implementation-before", "artifact", "manifest", "reference-checks",
  "build-recheck", "implementation-after", "evidence", "ownership", "cleanup", "deadline"] as const);
type Stage = typeof HEADLESS_SYSTEM_TEST_STAGES[number];
type CaseId = typeof HEADLESS_SYSTEM_TEST_CASES[number];
const invalid = {ok: false, code: "headless.invalid-request"} as const;
function record(raw: unknown, keys: readonly string[]) {
  const row = readStrictPassiveRecord(raw, keys); if (Object.keys(row).length !== keys.length) throw Error("Incomplete test metadata."); return row;
}
function strict<T extends string>(value: unknown, normalize: (value: string) => T): T {
  const text = readHeadlessSystemLifecycleIdentity(value);
  const parsed = normalize(text); if (parsed !== text) throw Error("Noncanonical test identity."); return parsed;
}
const number = (value: unknown, max: number): value is number => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max;
const fingerprint = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const sourceKeys = ["workspaceId", "systemId", "revisionId", "buildId", "lockDigest", "manifestDigest", "entityType"] as const;
function source(raw: unknown) {
  const row = record(raw, sourceKeys);
  readHeadlessSystemLifecycleIdentity(row.workspaceId);
  if (!isWorkspaceId(row.workspaceId) || typeof row.entityType !== "string" || !/^[A-Za-z][A-Za-z0-9._:-]{0,79}$/.test(row.entityType) ||
      row.entityType.includes("..") || hasKnownPassiveCredential(row.entityType)) throw Error("Invalid test source.");
  return Object.freeze({workspaceId: row.workspaceId, systemId: strict(row.systemId, normalizeSystemBuilderSystemId),
    revisionId: strict(row.revisionId, normalizeSystemBuilderRevisionId), buildId: strict(row.buildId, normalizeSystemBuildId),
    lockDigest: strict(row.lockDigest, normalizeSystemBuildDigest), manifestDigest: strict(row.manifestDigest, normalizeSystemBuildDigest), entityType: row.entityType});
}
export type HeadlessSystemTestSource = ReturnType<typeof source>;
export function readHeadlessSystemTestSource(raw: unknown): HeadlessSystemTestSource | undefined {
  try {return source(copyBoundedPassiveData(raw));} catch {return;}
}
export interface HeadlessSystemTestPlanRequest {
  readonly version: typeof HEADLESS_CONTRACT_VERSION;
  readonly operation: "systems.test-build";
  readonly input: HeadlessSystemTestSource & {readonly hostIncarnationId: HeadlessHostIncarnationId; readonly idempotencyKey: string;
    readonly profileId: typeof HEADLESS_SYSTEM_TEST_PROFILE.id};
}
export function readHeadlessSystemTestPlanRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const outer = record(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    if (outer.version !== HEADLESS_CONTRACT_VERSION || outer.operation !== "systems.test-build" || !isHeadlessHostIncarnationId(host)) return invalid;
    const row = record(outer.input, [...sourceKeys, "hostIncarnationId", "idempotencyKey", "profileId"]);
    if (!isHeadlessHostIncarnationId(row.hostIncarnationId) || !isHeadlessHostIncarnationId(row.idempotencyKey) || row.profileId !== HEADLESS_SYSTEM_TEST_PROFILE.id) return invalid;
    if (row.hostIncarnationId !== host) return {ok: false, code: "headless.host-changed"} as const;
    const input = Object.freeze({...source(Object.fromEntries(sourceKeys.map(key => [key, row[key]]))), hostIncarnationId: host,
      idempotencyKey: row.idempotencyKey, profileId: HEADLESS_SYSTEM_TEST_PROFILE.id});
    return {ok: true, request: Object.freeze({version: HEADLESS_CONTRACT_VERSION, operation: "systems.test-build", input}) satisfies HeadlessSystemTestPlanRequest} as const;
  } catch {return invalid;}
}
/** Descriptive permissions and JSON quotas. Never a process-RAM or sandbox claim. */
export function projectHeadlessSystemTestPlanStep(request: HeadlessSystemTestPlanRequest) {
  const {hostIncarnationId: _host, workspaceId: _workspace, ...input} = request.input;
  return {operation: request.operation, input, effect: "bounded-system-test" as const, modelCalls: 0 as const, externalProviderCalls: 0 as const,
    requiredScopes: HEADLESS_SYSTEM_TEST_PROFILE.requiredScopes, profile: HEADLESS_SYSTEM_TEST_PROFILE, executionReadiness: "not-checked" as const};
}
export type HeadlessSystemTestSelection = {readonly kind: "task"; readonly taskId: string} |
  {readonly kind: "plan-step"; readonly fingerprint: string; readonly step: number};
export interface HeadlessSystemTestTaskRequest {
  readonly version: typeof HEADLESS_CONTRACT_VERSION; readonly operation: "systems.test-task";
  readonly input: {readonly hostIncarnationId: HeadlessHostIncarnationId; readonly workspaceId: WorkspaceId; readonly selection: HeadlessSystemTestSelection};
}
const taskFaults = ["headless.invalid-request", "headless.host-changed", "headless.forbidden", "headless.unavailable",
  "headless.operation-unconfirmed", "headless.unsupported-operation"] as const;
export type HeadlessSystemTestTaskResult = {readonly ok: true; readonly value: HeadlessSystemTestTaskValue} |
  {readonly ok: false; readonly code: typeof taskFaults[number]};

/** Closed response data only; neither a shape nor task ID grants access. */
export function readHeadlessSystemTestTaskResult(raw: unknown, incoming: HeadlessSystemTestTaskRequest | HeadlessSystemTestCancellationRequest): HeadlessSystemTestTaskResult {
  const unavailable = {ok: false, code: "headless.unavailable"} as const;
  try {
    const original = copyBoundedPassiveData(incoming) as typeof incoming;
    const parsed = original.operation === "systems.cancel-test" ? readHeadlessSystemTestCancellationRequest(original, original.input.hostIncarnationId) :
      readHeadlessSystemTestTaskRequest(original, original.input.hostIncarnationId);
    if (!parsed.ok) return unavailable;
    const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["ok", "value", "code"]);
    if (row.ok === false) return Object.keys(row).length === 2 && typeof row.code === "string" && taskFaults.some(code => code === row.code)
      ? {ok: false, code: row.code as typeof taskFaults[number]} : unavailable;
    if (row.ok !== true || Object.keys(row).length !== 2 || !("value" in row)) return unavailable;
    const request = parsed.request.operation === "systems.test-task" ? parsed.request : {version: parsed.request.version,
      operation: "systems.test-task" as const, input: {hostIncarnationId: parsed.request.input.hostIncarnationId, workspaceId: parsed.request.input.workspaceId,
        selection: {kind: "task" as const, taskId: parsed.request.input.taskId}}};
    const value = readHeadlessSystemTestTaskValue(row.value, request); if (!value) return unavailable;
    if (parsed.request.operation === "systems.cancel-test" && (value.fingerprint !== parsed.request.input.fingerprint ||
        value.approvalRevision !== parsed.request.input.approvalRevision || value.step !== parsed.request.input.step)) return unavailable;
    return Object.freeze({ok: true, value});
  } catch {return unavailable;}
}
export function readHeadlessSystemTestTaskRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const outer = record(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    if (outer.version !== HEADLESS_CONTRACT_VERSION || outer.operation !== "systems.test-task" || !isHeadlessHostIncarnationId(host)) return invalid;
    const row = record(outer.input, ["hostIncarnationId", "workspaceId", "selection"]);
    if (!isHeadlessHostIncarnationId(row.hostIncarnationId) || !isWorkspaceId(row.workspaceId)) return invalid;
    if (row.hostIncarnationId !== host) return {ok: false, code: "headless.host-changed"} as const;
    const item = readStrictPassiveRecord(row.selection, ["kind", "taskId", "fingerprint", "step"]); let selection: HeadlessSystemTestSelection;
    if (item.kind === "task" && Object.keys(item).length === 2 && isHeadlessHostIncarnationId(item.taskId)) selection = {kind: "task", taskId: item.taskId};
    else if (item.kind === "plan-step" && Object.keys(item).length === 3 && fingerprint(item.fingerprint) && number(item.step, HEADLESS_MAX_BUILD_PLAN_STEPS) && item.step > 0)
      selection = {kind: "plan-step", fingerprint: item.fingerprint, step: item.step};
    else return invalid;
    return {ok: true, request: {version: HEADLESS_CONTRACT_VERSION, operation: "systems.test-task",
      input: {hostIncarnationId: host, workspaceId: row.workspaceId, selection: Object.freeze(selection)}} satisfies HeadlessSystemTestTaskRequest} as const;
  } catch {return invalid;}
}
export interface HeadlessSystemTestCancellationRequest {
  readonly version: typeof HEADLESS_CONTRACT_VERSION; readonly operation: "systems.cancel-test";
  readonly input: HeadlessPlanStepTarget & {readonly taskId: string};
}
export function readHeadlessSystemTestCancellationRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const outer = record(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    if (outer.version !== HEADLESS_CONTRACT_VERSION || outer.operation !== "systems.cancel-test") return invalid;
    const {taskId, ...step} = record(outer.input, ["hostIncarnationId", "workspaceId", "fingerprint", "approvalRevision", "step", "taskId"]);
    if (!isHeadlessHostIncarnationId(taskId)) return invalid;
    const parsed = readHeadlessPlanStepRequest({version: HEADLESS_CONTRACT_VERSION, operation: "plan.run-step", input: step}, host);
    if (!parsed.ok) return parsed;
    return {ok: true, request: {version: HEADLESS_CONTRACT_VERSION, operation: "systems.cancel-test",
      input: Object.freeze({...parsed.request.input, taskId})} satisfies HeadlessSystemTestCancellationRequest} as const;
  } catch {return invalid;}
}

export interface HeadlessSystemTestReport {
  readonly scope: typeof HEADLESS_SYSTEM_TEST_PROFILE.scope;
  readonly status: "completed" | "failed" | "unavailable" | "cancelled" | "busy";
  readonly sourceDigest: string;
  readonly cases: readonly {readonly id: CaseId; readonly outcome: "passed" | "failed" | "not-applicable"}[];
  readonly counts: {readonly passed: number; readonly failed: number; readonly notApplicable: number};
  readonly allocation: {readonly created: boolean; readonly disposed: true; readonly records: 0; readonly auditEntries: 0;
    readonly storedBytes: 0; readonly limitDenials: number};
}
export function readHeadlessSystemTestReport(raw: unknown, expected: HeadlessSystemTestSource): HeadlessSystemTestReport | undefined {
  try {
    const target = source(copyBoundedPassiveData(expected));
    return readHeadlessSystemTestReportForManifest(raw, target.manifestDigest);
  } catch {return;}
}
/** Report-body data validation only. Private saved-artifact readers must first
 * authorize and correlate the original saved build and verified artifact. */
export function readHeadlessSystemTestReportForManifest(raw: unknown, expectedManifestDigest: string): HeadlessSystemTestReport | undefined {
  try {
    if (typeof expectedManifestDigest !== "string" || !/^sha256:[a-f0-9]{64}$/.test(expectedManifestDigest)) return;
    const row = record(copyBoundedPassiveData(raw), ["scope", "status", "sourceDigest", "cases", "counts", "allocation"]);
    if (row.scope !== HEADLESS_SYSTEM_TEST_PROFILE.scope || !["completed", "failed", "unavailable", "cancelled", "busy"].includes(row.status as string) ||
        row.sourceDigest !== expectedManifestDigest || !Array.isArray(row.cases) || row.cases.length > HEADLESS_SYSTEM_TEST_CASES.length) return;
    const cases: HeadlessSystemTestReport["cases"][number][] = [];
    for (const [index, value] of row.cases.entries()) {
      const item = record(value, ["id", "outcome"]);
      if (item.id !== HEADLESS_SYSTEM_TEST_CASES[index] || !["passed", "failed", "not-applicable"].includes(item.outcome as string) ||
          item.outcome === "not-applicable" && item.id !== "required-field-denial" && item.id !== "protected-field-mask") return;
      cases.push(Object.freeze({id: item.id as CaseId, outcome: item.outcome as HeadlessSystemTestReport["cases"][number]["outcome"]}));
    }
    const count = record(row.counts, ["passed", "failed", "notApplicable"]), allocation = record(row.allocation, ["created", "disposed", "records", "auditEntries", "storedBytes", "limitDenials"]);
    const actual = {passed: cases.filter(item => item.outcome === "passed").length, failed: cases.filter(item => item.outcome === "failed").length,
      notApplicable: cases.filter(item => item.outcome === "not-applicable").length};
    if (count.passed !== actual.passed || count.failed !== actual.failed || count.notApplicable !== actual.notApplicable ||
        typeof allocation.created !== "boolean" || allocation.disposed !== true || allocation.records !== 0 || allocation.auditEntries !== 0 ||
        allocation.storedBytes !== 0 || !number(allocation.limitDenials, 1024) ||
        !allocation.created && (allocation.limitDenials !== 0 || cases.length !== 0 &&
          !(row.status === "failed" && cases.length === 1 && cases[0].id === "data-round-trip" && cases[0].outcome === "failed")) ||
        row.status === "completed" && (cases.length !== HEADLESS_SYSTEM_TEST_CASES.length || actual.failed !== 0 || !allocation.created || allocation.limitDenials !== 0) ||
        (row.status === "unavailable" || row.status === "busy") && (cases.length !== 0 || allocation.created)) return;
    const report: HeadlessSystemTestReport = {scope: HEADLESS_SYSTEM_TEST_PROFILE.scope, status: row.status as HeadlessSystemTestReport["status"],
      sourceDigest: expectedManifestDigest, cases: Object.freeze(cases), counts: Object.freeze(actual), allocation: Object.freeze({created: allocation.created,
        disposed: true, records: 0, auditEntries: 0, storedBytes: 0, limitDenials: allocation.limitDenials})};
    if (new TextEncoder().encode(JSON.stringify(report)).byteLength > HEADLESS_SYSTEM_TEST_PROFILE.limits.maxReportBytes) return;
    return Object.freeze(report);
  } catch {return;}
}
type State = "queued" | "running" | "succeeded" | "failed" | "cancelled" | "unavailable" | "unconfirmed";
type Phase = "queued" | "checking-source" | "running-cases" | "saving-evidence" | "finished";
export interface HeadlessSystemTestTaskValue {
  readonly hostIncarnationId: HeadlessHostIncarnationId; readonly taskId: string; readonly fingerprint: string; readonly approvalRevision: number; readonly step: number;
  readonly source: HeadlessSystemTestSource; readonly profileId: typeof HEADLESS_SYSTEM_TEST_PROFILE.id; readonly state: State;
  readonly cancellationRequested: boolean; readonly cleanup: "not-allocated" | "pending" | "confirmed";
  readonly progress: {readonly phase: Phase; readonly completedCases: number; readonly totalCases: 8};
  readonly report: HeadlessSystemTestReport | null; readonly evidence: SystemBuildArtifactDescriptor | null; readonly diagnostic: Stage | null;
}
export function readHeadlessSystemTestTaskValue(raw: unknown, request: HeadlessSystemTestTaskRequest): HeadlessSystemTestTaskValue | undefined {
  try {
    const copiedRequest = record(copyBoundedPassiveData(request), ["version", "operation", "input"]),
      requestedScope = record(copiedRequest.input, ["hostIncarnationId", "workspaceId", "selection"]);
    if (!isHeadlessHostIncarnationId(requestedScope.hostIncarnationId)) return;
    const parsed = readHeadlessSystemTestTaskRequest(copiedRequest, requestedScope.hostIncarnationId); if (!parsed.ok) return;
    const query = parsed.request.input, row = record(copyBoundedPassiveData(raw), ["hostIncarnationId", "taskId", "fingerprint", "approvalRevision", "step", "source", "profileId", "state",
      "cancellationRequested", "cleanup", "progress", "report", "evidence", "diagnostic"]), target = source(row.source);
    if (row.hostIncarnationId !== query.hostIncarnationId || target.workspaceId !== query.workspaceId || !isHeadlessHostIncarnationId(row.taskId) || !fingerprint(row.fingerprint) ||
        !number(row.approvalRevision, Number.MAX_SAFE_INTEGER) || row.approvalRevision < 1 || !number(row.step, HEADLESS_MAX_BUILD_PLAN_STEPS) || row.step < 1 ||
        query.selection.kind === "task" && row.taskId !== query.selection.taskId || query.selection.kind === "plan-step" && (row.fingerprint !== query.selection.fingerprint || row.step !== query.selection.step) ||
        row.profileId !== HEADLESS_SYSTEM_TEST_PROFILE.id || !["queued", "running", "succeeded", "failed", "cancelled", "unavailable", "unconfirmed"].includes(row.state as string) ||
        typeof row.cancellationRequested !== "boolean" || !["not-allocated", "pending", "confirmed"].includes(row.cleanup as string) ||
        row.diagnostic !== null && !HEADLESS_SYSTEM_TEST_STAGES.includes(row.diagnostic as Stage)) return;
    const progress = record(row.progress, ["phase", "completedCases", "totalCases"]);
    if (!["queued", "checking-source", "running-cases", "saving-evidence", "finished"].includes(progress.phase as string) || !number(progress.completedCases, 8) || progress.totalCases !== 8) return;
    const report = row.report === null ? null : readHeadlessSystemTestReport(row.report, target); if (report === undefined) return;
    let evidence: SystemBuildArtifactDescriptor | null = null;
    if (row.evidence !== null) {
      const item = record(row.evidence, ["artifactId", "kind", "digest", "mediaType", "sizeBytes"]);
      if (item.kind !== "evidence" || item.mediaType !== HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE || !number(item.sizeBytes, HEADLESS_SYSTEM_TEST_PROFILE.limits.maxReportBytes) || item.sizeBytes < 1) return;
      evidence = Object.freeze({artifactId: strict(item.artifactId, normalizeSystemBuildArtifactId), kind: "evidence", digest: strict(item.digest, normalizeSystemBuildDigest), mediaType: HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE, sizeBytes: item.sizeBytes});
    }
    const terminal = row.state !== "queued" && row.state !== "running";
    if (terminal !== (progress.phase === "finished") || report !== null && (progress.completedCases !== report.cases.length || row.cleanup !== "confirmed") ||
        evidence !== null && report === null || !terminal && (report !== null || evidence !== null) ||
        row.state === "queued" && (progress.phase !== "queued" || progress.completedCases !== 0 || row.cleanup !== "not-allocated") ||
        row.state === "running" && progress.phase === "queued" ||
        row.state === "succeeded" && (report?.status !== "completed" || evidence === null || row.cancellationRequested || row.diagnostic !== null) ||
        row.state === "failed" && report?.status !== "failed" && row.diagnostic === null ||
        row.state === "unavailable" && (report !== null && report.status !== "unavailable" || report === null && row.diagnostic === null) ||
        row.state === "cancelled" && (!row.cancellationRequested || report !== null && report.status === "completed") ||
        row.state === "unconfirmed" && (report !== null || evidence !== null)) return;
    return Object.freeze({hostIncarnationId: query.hostIncarnationId, taskId: row.taskId, fingerprint: row.fingerprint, approvalRevision: row.approvalRevision, step: row.step,
      source: target, profileId: HEADLESS_SYSTEM_TEST_PROFILE.id, state: row.state as State, cancellationRequested: row.cancellationRequested,
      cleanup: row.cleanup as HeadlessSystemTestTaskValue["cleanup"], progress: Object.freeze({phase: progress.phase as Phase, completedCases: progress.completedCases, totalCases: 8}),
      report, evidence, diagnostic: row.diagnostic as Stage | null});
  } catch {return;}
}
