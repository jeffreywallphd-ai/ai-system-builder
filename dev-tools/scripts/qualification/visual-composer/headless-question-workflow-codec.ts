/** Passive test evidence shared by the Desktop and Managed question journeys. */
import {types} from "node:util";
import {SdkError, SdkErrorCode} from "@modelcontextprotocol/client";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_EXTERNAL_USER_INPUT_OPERATION, HEADLESS_USER_INPUT_VERSION,
  readHeadlessUserInputAnswerData, type HeadlessUserInputAnswer, type HeadlessUserInputTarget} from "../../../../modules/contracts/headless";
import {readStrictPassiveRecord} from "../../../../modules/contracts/shared";
import {AssetWorkflowDiagnosticError, assetWorkflowFailureFacts} from "./headless-asset-workflow-journey";

export interface QuestionWorkflowFailure {readonly kind: "assertion" | "execution-error"; readonly line: number;
  readonly code?: string; readonly toolCode?: number | string | null}
export const questionEvidenceUnavailable = () => Error("The fixed question workflow evidence is unavailable.");
const questionCodes = ["headless.invalid-request", "headless.host-changed", "headless.forbidden", "headless.not-found",
  "headless.stale", "headless.unavailable", "headless.busy"] as const;
const questionFailures = new WeakMap<object, string>();
function denied(code: unknown) {
  if (typeof code !== "string" || !(questionCodes as readonly string[]).includes(code)) return questionEvidenceUnavailable();
  const error = Error("The original question transport did not succeed."); questionFailures.set(error, code); return error;
}
export function questionEvidenceRecord(raw: unknown, keys: readonly string[]) {
  if (types.isProxy(raw)) throw questionEvidenceUnavailable();
  return readStrictPassiveRecord(raw, keys);
}
function toolValue(raw: unknown) {
  // Inspect only data descriptors; neither accessors nor SDK metadata execute.
  if (!raw || typeof raw !== "object" || types.isProxy(raw)) throw questionEvidenceUnavailable();
  const content = Object.getOwnPropertyDescriptor(raw, "content");
  if (!content || !("value" in content) || types.isProxy(content.value) || !Array.isArray(content.value) ||
      Object.getPrototypeOf(content.value) !== Array.prototype || Reflect.ownKeys(content.value).length !== 2) throw questionEvidenceUnavailable();
  const item = Object.getOwnPropertyDescriptor(content.value, "0");
  if (!item || !("value" in item)) throw questionEvidenceUnavailable();
  const text = questionEvidenceRecord(item.value, ["type", "text"]);
  if (text.type !== "text" || typeof text.text !== "string" || text.text.length > 8192 || Buffer.byteLength(text.text) > 8192) throw questionEvidenceUnavailable();
  const response = questionEvidenceRecord(JSON.parse(text.text), ["ok", "version", "operation", "value", "code"]);
  if (response.ok === false) {
    if (Object.keys(response).length !== 2 || !("code" in response)) throw questionEvidenceUnavailable();
    throw denied(response.code);
  }
  if (response.ok !== true || response.operation !== HEADLESS_EXTERNAL_USER_INPUT_OPERATION ||
      "code" in response || response.version !== undefined && response.version !== HEADLESS_CONTRACT_VERSION) throw questionEvidenceUnavailable();
  return response.value;
}
export function readQuestionHandoff(raw: unknown, scope: Pick<HeadlessUserInputTarget, "workspaceId" | "hostIncarnationId">): HeadlessUserInputTarget {
  const value = questionEvidenceRecord(toolValue(raw), ["kind", "target", "reason"]);
  const answer = readHeadlessUserInputAnswerData({version: HEADLESS_USER_INPUT_VERSION, kind: "cancel", target: value.target});
  if (value.kind !== "app-handoff" || typeof value.reason !== "string" || !["unsupported-client", "app-permission-review", "unsupported-form"].includes(value.reason) ||
      !answer || answer.target.workspaceId !== scope.workspaceId || answer.target.hostIncarnationId !== scope.hostIncarnationId) throw questionEvidenceUnavailable();
  return answer.target;
}
export function readQuestionDenial(raw: unknown): typeof questionCodes[number] {
  try {toolValue(raw);} catch (error) {
    const code = error && typeof error === "object" && !types.isProxy(error) ? questionFailures.get(error) : undefined;
    if (code) return code as typeof questionCodes[number];
    throw error;
  }
  throw questionEvidenceUnavailable();
}
export function readQuestionResolution(raw: unknown, target: HeadlessUserInputTarget): HeadlessUserInputAnswer | undefined {
  const rawValue = toolValue(raw);
  const waiting = questionEvidenceRecord(rawValue, ["kind", "answer", "target"]);
  if (waiting.kind === "waiting") {
    const same = readHeadlessUserInputAnswerData({version: HEADLESS_USER_INPUT_VERSION, kind: "cancel", target: waiting.target});
    if (!same || JSON.stringify(same.target) !== JSON.stringify(target) || "answer" in waiting) throw questionEvidenceUnavailable();
    return;
  }
  const value = questionEvidenceRecord(rawValue, ["kind", "answer"]), answer = readHeadlessUserInputAnswerData(value.answer);
  if (value.kind !== "resolved" || !answer || JSON.stringify(answer.target) !== JSON.stringify(target)) throw questionEvidenceUnavailable();
  return answer;
}
export function questionWorkflowFailure(raw: unknown): QuestionWorkflowFailure {
  let line = 0, assertion = false;
  const questionCode = raw && typeof raw === "object" && !types.isProxy(raw) ? questionFailures.get(raw) : undefined;
  let owned = questionCode ? {code: questionCode, toolCode: null as number | string | null} : assetWorkflowFailureFacts(raw);
  if (!owned && raw && typeof raw === "object" && !types.isProxy(raw) && raw instanceof SdkError) {
    const code = Object.getOwnPropertyDescriptor(raw, "code")?.value;
    if (typeof code === "string" && (Object.values(SdkErrorCode) as readonly string[]).includes(code))
      owned = {code: "qualification.sdk-failure", toolCode: code};
  }
  if (raw && typeof raw === "object" && !types.isProxy(raw)) {
    assertion = Object.getOwnPropertyDescriptor(raw, "code")?.value === "ERR_ASSERTION";
    const stack = Object.getOwnPropertyDescriptor(raw, "stack")?.value;
    if (typeof stack === "string" && stack.length <= 16384) {
      const match = /(?:desktop-question-journey|managed-question-workflow)\.ts:(\d{1,5}):\d{1,5}/.exec(stack);
      if (match && Number(match[1]) <= 10000) line = Number(match[1]);
    }
  }
  return {kind: assertion ? "assertion" : "execution-error", line, ...(owned ? {code: owned.code, toolCode: owned.toolCode} : {})};
}
export function validateQuestionFailureEvidence(failure: unknown, passed: boolean) {
    const details = questionEvidenceRecord(failure, ["kind", "line", "code", "toolCode"]);
    if (passed || typeof details.kind !== "string" || !["assertion", "execution-error"].includes(details.kind) ||
        typeof details.line !== "number" || !Number.isSafeInteger(details.line) || details.line < 0 || details.line > 10000) throw questionEvidenceUnavailable();
    if (details.code !== undefined || details.toolCode !== undefined) {
      if (typeof details.code !== "string" || details.toolCode !== null && typeof details.toolCode !== "string" && typeof details.toolCode !== "number") throw questionEvidenceUnavailable();
      const sdk = details.code === "qualification.sdk-failure" && typeof details.toolCode === "string" &&
        (Object.values(SdkErrorCode) as readonly string[]).includes(details.toolCode);
      const normalized = sdk ? {code: details.code, toolCode: details.toolCode} : (questionCodes as readonly string[]).includes(details.code) && details.toolCode === null ?
        {code: details.code, toolCode: null} : assetWorkflowFailureFacts(new AssetWorkflowDiagnosticError(details.code,
          details.toolCode === null ? {} : {toolCode: details.toolCode}));
      if (normalized?.code !== details.code || normalized.toolCode !== details.toolCode) throw questionEvidenceUnavailable();
    }
}
