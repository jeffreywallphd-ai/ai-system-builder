import {copyBoundedPassiveData, readStrictPassiveRecord} from "../shared";
import {normalizeSystemBuildId, type SystemBuildId} from "../system-build";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId,
  type SystemBuilderSystemId, type SystemBuilderRevisionId} from "../system-builder";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";
import {readHeadlessPlanStepRequest, type HeadlessPlanStepTarget} from "./headless-plan-step-wire";
import {readHeadlessSystemLifecycleIdentity} from "./headless-system-lifecycle-inputs";

/** Explicit control of an already accepted original build. Never a new build,
 * approval, continuation, artifact deletion or backend-settlement assertion. */
export interface HeadlessSystemBuildCancellationRequest {
  readonly version: typeof HEADLESS_CONTRACT_VERSION;
  readonly operation: "systems.cancel-build";
  readonly input: HeadlessPlanStepTarget & {readonly buildId: SystemBuildId};
}
export interface HeadlessSystemBuildCancellationValue {
  readonly workspaceId: HeadlessPlanStepTarget["workspaceId"];
  readonly fingerprint: string; readonly approvalRevision: number; readonly step: number;
  readonly buildId: SystemBuildId; readonly systemId: SystemBuilderSystemId; readonly revisionId: SystemBuilderRevisionId;
  readonly state: "cancelled" | "succeeded" | "failed";
  /** An acknowledgement of the original record, not proof the worker stopped. */
  readonly cancellationAccepted: boolean;
}
export type HeadlessSystemBuildCancellationResult =
  | {readonly ok: true; readonly operation: "systems.cancel-build"; readonly value: HeadlessSystemBuildCancellationValue}
  | {readonly ok: false; readonly code: "headless.invalid-request" | "headless.unsupported-operation" | "headless.host-changed" |
      "headless.forbidden" | "headless.unavailable" | "headless.operation-unconfirmed"};
const invalid = {ok: false, code: "headless.invalid-request"} as const;
function record(value: unknown, names: readonly string[]) {
  const row = readStrictPassiveRecord(value, names);
  if (Object.keys(row).length !== names.length) throw Error("Incomplete build control metadata.");
  return row;
}
export function readHeadlessSystemBuildCancellationRequest(value: unknown, host: HeadlessHostIncarnationId) {
  try {
    const raw = record(copyBoundedPassiveData(value), ["version", "operation", "input"]);
    if (raw.version !== HEADLESS_CONTRACT_VERSION || raw.operation !== "systems.cancel-build") return invalid;
    const input = record(raw.input, ["hostIncarnationId", "workspaceId", "fingerprint", "approvalRevision", "step", "buildId"]);
    const {buildId, ...step} = input;
    if (!isHeadlessHostIncarnationId(buildId)) return invalid;
    const parsed = readHeadlessPlanStepRequest({version: raw.version, operation: "plan.run-step", input: step}, host);
    if (!parsed.ok) return parsed;
    return {ok: true, request: Object.freeze({version: HEADLESS_CONTRACT_VERSION, operation: "systems.cancel-build",
      input: Object.freeze({...parsed.request.input, buildId: normalizeSystemBuildId(buildId)})}) satisfies HeadlessSystemBuildCancellationRequest} as const;
  } catch {return invalid;}
}
export function readHeadlessSystemBuildCancellationResult(value: unknown, target: HeadlessSystemBuildCancellationRequest["input"]): HeadlessSystemBuildCancellationResult {
  try {
    const raw = readStrictPassiveRecord(copyBoundedPassiveData(value), ["ok", "operation", "value", "code"]);
    if (raw.ok === false && Object.keys(raw).length === 2 && ["headless.invalid-request", "headless.unsupported-operation",
      "headless.host-changed", "headless.forbidden", "headless.unavailable", "headless.operation-unconfirmed"].includes(raw.code as string))
      return {ok: false, code: raw.code as Extract<HeadlessSystemBuildCancellationResult, {ok: false}>["code"]};
    if (raw.ok !== true || raw.operation !== "systems.cancel-build" || Object.keys(raw).length !== 3) return invalid;
    const row = record(raw.value, ["workspaceId", "fingerprint", "approvalRevision", "step", "buildId", "systemId", "revisionId", "state", "cancellationAccepted"]);
    if (row.workspaceId !== target.workspaceId || row.fingerprint !== target.fingerprint || row.approvalRevision !== target.approvalRevision ||
        row.step !== target.step || row.buildId !== target.buildId || !["cancelled", "succeeded", "failed"].includes(row.state as string) ||
        typeof row.cancellationAccepted !== "boolean" || row.cancellationAccepted !== (row.state === "cancelled")) return invalid;
    const systemId = normalizeSystemBuilderSystemId(readHeadlessSystemLifecycleIdentity(row.systemId)),
      revisionId = normalizeSystemBuilderRevisionId(readHeadlessSystemLifecycleIdentity(row.revisionId));
    if (systemId !== row.systemId || revisionId !== row.revisionId) return invalid;
    return {ok: true, operation: "systems.cancel-build", value: Object.freeze({workspaceId: target.workspaceId, fingerprint: target.fingerprint,
      approvalRevision: target.approvalRevision, step: target.step, buildId: target.buildId, systemId, revisionId,
      state: row.state as HeadlessSystemBuildCancellationValue["state"], cancellationAccepted: row.cancellationAccepted})};
  } catch {return invalid;}
}
