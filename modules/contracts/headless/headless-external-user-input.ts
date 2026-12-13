import {copyBoundedPassiveData, readStrictPassiveRecord} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {HEADLESS_CONTRACT_VERSION as version, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";
import {readUiControlWindow} from "./ui-control-authority";
import {HEADLESS_USER_INPUT_LIMITS as C, HEADLESS_USER_INPUT_VERSION, readHeadlessUserInputAnswerData,
  readHeadlessUserInputQuestionPresentation, readHeadlessUserInputReceipt, type HeadlessUserInputAnswer,
  type HeadlessUserInputQuestion, type HeadlessUserInputReceipt, type HeadlessUserInputTarget} from "./headless-user-input";

/** Fixed protocol vocabulary; host policy still chooses which templates exist.
 * Neither a template name nor a request key is a capability or execution grant. */
export const HEADLESS_EXTERNAL_INPUT_TEMPLATE_IDS = Object.freeze([
  "workspace", "sources", "data-licenses", "training-settings", "system-details",
] as const);
export type HeadlessExternalInputTemplateId = typeof HEADLESS_EXTERNAL_INPUT_TEMPLATE_IDS[number];
export const HEADLESS_USER_INPUT_AGENT_PATH = "/aisb-headless/v1/user-input";
export const MANAGED_HEADLESS_USER_INPUT_AGENT_PATH = "/api/headless/agent/user-input";
export const MANAGED_BROWSER_USER_INPUT_PATH = "/api/headless/browser/user-input";
export const DESKTOP_HEADLESS_USER_INPUT_CHANNELS = Object.freeze({
  list: "aisb:headless:user-input:list", read: "aisb:headless:user-input:read", answer: "aisb:headless:user-input:answer",
});
/** Data-only discovery through the trusted current Desktop document. This
 * constructs the existing authorized list operation; it grants no authority. */
export const DESKTOP_CURRENT_QUESTIONS_CHANNEL = "aisb:headless:user-input:current";
export const HEADLESS_EXTERNAL_QUESTION_RECORDS = 8;
export const HEADLESS_APP_USER_INPUT_RESULT_BYTES = C.requestBytes * HEADLESS_EXTERNAL_QUESTION_RECORDS + C.answerBytes;
export const HEADLESS_EXTERNAL_USER_INPUT_OPERATION = "questions.interact" as const;
type BeginScope = Readonly<{hostIncarnationId: HeadlessHostIncarnationId; workspaceId: WorkspaceId; requestKey: string}>;
export type HeadlessExternalUserInputAction =
  | Readonly<{action: "prepare"; hostIncarnationId: HeadlessHostIncarnationId; workspaceId: WorkspaceId;
      idempotencyKey: string; templateId: HeadlessExternalInputTemplateId}>
  | BeginScope & Readonly<{action: "begin"; templateId: HeadlessExternalInputTemplateId}>
  | BeginScope & Readonly<{action: "status"}>
  | Readonly<{action: "read" | "result"; target: HeadlessUserInputTarget}>
  | Readonly<{action: "answer"; answer: HeadlessUserInputAnswer}>;
export interface HeadlessExternalUserInputRequest {
  readonly version: typeof version;
  readonly operation: typeof HEADLESS_EXTERNAL_USER_INPUT_OPERATION;
  readonly input: HeadlessExternalUserInputAction;
}
export interface HeadlessAppUserInputRequest {
  readonly version: typeof version;
  readonly operation: typeof HEADLESS_EXTERNAL_USER_INPUT_OPERATION;
  readonly input: Extract<HeadlessExternalUserInputAction, {action: "answer"}> |
    Readonly<{action: "read"; target: HeadlessUserInputTarget}> |
    Readonly<{action: "list"; hostIncarnationId: HeadlessHostIncarnationId; workspaceId: WorkspaceId}>;
}
type Form = Extract<HeadlessUserInputQuestion, {kind: "form"}>;
export type HeadlessExternalUserInputValue =
  | Readonly<{kind: "prepared"; hostIncarnationId: HeadlessHostIncarnationId; workspaceId: WorkspaceId;
      clientId: string; requestKey: string; templateId: HeadlessExternalInputTemplateId; expiresAt: number}>
  | Readonly<{kind: "pending" | "answered" | "cancelled"; question: Form; requestKey?: string}>
  | Readonly<{kind: "acknowledged"; receipt: HeadlessUserInputReceipt}>
  | Readonly<{kind: "waiting"; target: HeadlessUserInputTarget}>
  | Readonly<{kind: "resolved"; answer: HeadlessUserInputAnswer}>;
export type HeadlessExternalUserInputResult =
  | Readonly<{ok: true; version: typeof version; operation: typeof HEADLESS_EXTERNAL_USER_INPUT_OPERATION; value: HeadlessExternalUserInputValue}>
  | Readonly<{ok: false; code: "headless.invalid-request" | "headless.host-changed" | "headless.forbidden" |
      "headless.not-found" | "headless.stale" | "headless.unavailable" | "headless.busy"}>;
export type HeadlessAppUserInputResult = Extract<HeadlessExternalUserInputResult, {ok: false}> |
  Readonly<{ok: true; version: typeof version; operation: typeof HEADLESS_EXTERNAL_USER_INPUT_OPERATION;
    value: Exclude<HeadlessExternalUserInputValue, {kind: "prepared" | "waiting" | "resolved"}> |
      Readonly<{kind: "questions"; questions: readonly Form[]}>}>;
export interface DesktopCurrentQuestionsRequest {readonly workspaceId: WorkspaceId}
export interface HeadlessAppQuestionSnapshot {
  readonly version: typeof version;
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly workspaceId: WorkspaceId;
  readonly result: HeadlessAppUserInputResult;
}
export const HEADLESS_APP_QUESTION_SNAPSHOT_BYTES = HEADLESS_APP_USER_INPUT_RESULT_BYTES + 512;
const failureCodes = ["headless.invalid-request", "headless.host-changed", "headless.forbidden", "headless.not-found",
  "headless.stale", "headless.unavailable", "headless.busy"] as const;
function invalid(): never {throw new Error("Question channel data is invalid.");}
function copy(raw: unknown, maximum: number): unknown {
  const value = copyBoundedPassiveData(raw);
  if (new TextEncoder().encode(JSON.stringify(value)).length > maximum) return invalid();
  return value;
}
function exact(raw: unknown, keys: readonly string[]): Record<string, unknown> {
  const value = readStrictPassiveRecord(raw, keys);
  return Object.keys(value).length === keys.length ? value : invalid();
}
export function readManagedAppUserInputEnvelope(raw: unknown) {
  try {
    const envelope = exact(copy(raw, C.requestBytes), ["document", "request"]);
    const document = readUiControlWindow(envelope.document), request = readHeadlessAppUserInputRequest(envelope.request);
    if (!document || !request) return;
    const input = request.input;
    const target = input.action === "answer" ? input.answer.target : input.action === "read" ? input.target : input;
    if (document.hostIncarnationId !== target.hostIncarnationId || document.workspaceId !== target.workspaceId) return;
    return Object.freeze({document: Object.freeze(document), request});
  } catch {return;}
}
function failure(raw: unknown): Extract<HeadlessExternalUserInputResult, {ok: false}> | undefined {
  const result = exact(raw, ["ok", "code"]), code = failureCodes.find(value => value === result.code);
  return result.ok === false && code ? Object.freeze({ok: false, code}) : undefined;
}
/** Reuse the existing complete target syntax without creating another parser. */
function target(raw: unknown): HeadlessUserInputTarget {
  const result = readHeadlessUserInputAnswerData({version: HEADLESS_USER_INPUT_VERSION, kind: "cancel", target: raw});
  return result ? result.target : invalid();
}
export function headlessExternalUserInputTarget(request: HeadlessExternalUserInputRequest): HeadlessUserInputTarget | undefined {
  const input = request.input;
  return input.action === "answer" ? input.answer.target : input.action === "read" || input.action === "result" ? input.target : undefined;
}

/** Syntax only. Node transports must first reject active/proxy data; the
 * original host separately authenticates, authorizes and retains the owner. */
export function readHeadlessExternalUserInputRequest(raw: unknown): HeadlessExternalUserInputRequest | undefined {
  try {
    const request = exact(copy(raw, C.requestBytes), ["version", "operation", "input"]);
    if (request.version !== version || request.operation !== HEADLESS_EXTERNAL_USER_INPUT_OPERATION) return;
    const action = readStrictPassiveRecord(request.input,
      ["action", "hostIncarnationId", "workspaceId", "requestKey", "idempotencyKey", "templateId", "target", "answer"]).action;
    let input: HeadlessExternalUserInputAction;
    if (action === "prepare" || action === "begin" || action === "status") {
      const key = action === "prepare" ? "idempotencyKey" : "requestKey";
      const value = exact(request.input, ["action", "hostIncarnationId", "workspaceId", key, ...(action !== "status" ? ["templateId"] : [])]);
      if (!isHeadlessHostIncarnationId(value.hostIncarnationId) || !isWorkspaceId(value.workspaceId) ||
          !isHeadlessHostIncarnationId(value[key])) return;
      const base = {hostIncarnationId: value.hostIncarnationId, workspaceId: value.workspaceId};
      if (action !== "status") {
        const templateId = HEADLESS_EXTERNAL_INPUT_TEMPLATE_IDS.find(id => id === value.templateId);
        if (!templateId) return;
        input = action === "prepare" ? Object.freeze({...base, action, templateId, idempotencyKey: value[key] as string}) :
          Object.freeze({...base, action, templateId, requestKey: value[key] as string});
      } else input = Object.freeze({...base, action, requestKey: value[key] as string});
    } else if (action === "read" || action === "result") {
      const value = exact(request.input, ["action", "target"]);
      input = Object.freeze({action, target: target(value.target)});
    } else if (action === "answer") {
      const value = exact(request.input, ["action", "answer"]), answer = readHeadlessUserInputAnswerData(value.answer);
      if (!answer) return;
      input = Object.freeze({action, answer});
    } else return;
    return Object.freeze({version, operation: HEADLESS_EXTERNAL_USER_INPUT_OPERATION, input});
  } catch {return;}
}
/** An app document cannot start another client's request or read private results. */
export function readHeadlessAppUserInputRequest(raw: unknown): HeadlessAppUserInputRequest | undefined {
  try {
    const body = exact(copy(raw, C.requestBytes), ["version", "operation", "input"]);
    if (body.version !== version || body.operation !== HEADLESS_EXTERNAL_USER_INPUT_OPERATION) return;
    const input = readStrictPassiveRecord(body.input, ["action", "hostIncarnationId", "workspaceId", "target", "answer"]);
    if (input.action === "list") {
      exact(input, ["action", "hostIncarnationId", "workspaceId"]);
      if (!isHeadlessHostIncarnationId(input.hostIncarnationId) || !isWorkspaceId(input.workspaceId)) return;
      return Object.freeze({version, operation: HEADLESS_EXTERNAL_USER_INPUT_OPERATION,
        input: Object.freeze({action: "list", hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId})});
    }
    const request = readHeadlessExternalUserInputRequest(body);
    return request && (request.input.action === "read" || request.input.action === "answer") ? request as HeadlessAppUserInputRequest : undefined;
  } catch {return;}
}
function correlated(actual: HeadlessUserInputTarget, request: HeadlessExternalUserInputRequest, clientId?: string): boolean {
  const expected = headlessExternalUserInputTarget(request);
  if (clientId !== undefined && (!isHeadlessHostIncarnationId(clientId) || actual.clientId !== clientId)) return false;
  return expected ? JSON.stringify(actual) === JSON.stringify(expected) :
    (request.input.action === "begin" || request.input.action === "status") &&
    actual.hostIncarnationId === request.input.hostIncarnationId && actual.workspaceId === request.input.workspaceId;
}

/** Bounded response syntax/correlation, never original currentness or permission.
 * Public read/answer operations cannot return values. Only explicit original
 * result consumption can carry a still-host-authorized private answer. */
export function readHeadlessExternalUserInputResult(raw: unknown, requestRaw: unknown,
  originalClientId?: string): HeadlessExternalUserInputResult | undefined {
  try {
    const request = readHeadlessExternalUserInputRequest(requestRaw);
    if (!request) return;
    const result = readStrictPassiveRecord(copy(raw, C.requestBytes + C.answerBytes), ["ok", "version", "operation", "value", "code"]);
    if (result.ok === false) return failure(result);
    exact(result, ["ok", "version", "operation", "value"]);
    if (result.ok !== true || result.version !== version || result.operation !== HEADLESS_EXTERNAL_USER_INPUT_OPERATION) return;
    const value = readStrictPassiveRecord(result.value,
      ["kind", "question", "requestKey", "receipt", "target", "answer", "hostIncarnationId", "workspaceId", "clientId", "templateId", "expiresAt"]);
    let copied: HeadlessExternalUserInputValue;
    if (request.input.action === "prepare") {
      exact(value, ["kind", "hostIncarnationId", "workspaceId", "clientId", "requestKey", "templateId", "expiresAt"]);
      if (value.kind !== "prepared" || value.hostIncarnationId !== request.input.hostIncarnationId ||
          value.workspaceId !== request.input.workspaceId || value.templateId !== request.input.templateId ||
          !isHeadlessHostIncarnationId(value.clientId) || !isHeadlessHostIncarnationId(value.requestKey) ||
          originalClientId !== undefined && value.clientId !== originalClientId ||
          typeof value.expiresAt !== "number" || !Number.isSafeInteger(value.expiresAt) || value.expiresAt < 1) return;
      copied = Object.freeze({kind: value.kind, hostIncarnationId: request.input.hostIncarnationId,
        workspaceId: request.input.workspaceId, clientId: value.clientId, requestKey: value.requestKey,
        templateId: request.input.templateId, expiresAt: value.expiresAt});
    } else if (request.input.action === "begin" || request.input.action === "status" || request.input.action === "read") {
      if (value.kind !== "pending" && value.kind !== "answered" && value.kind !== "cancelled") return;
      const keyed = request.input.action !== "read";
      exact(value, ["kind", "question", ...(keyed ? ["requestKey"] : [])]);
      if (keyed && value.requestKey !== (request.input as BeginScope).requestKey) return;
      const question = readHeadlessUserInputQuestionPresentation(value.question);
      if (!question || question.kind !== "form" || !correlated(question.target, request, originalClientId)) return;
      copied = Object.freeze({kind: value.kind, question, ...(keyed ? {requestKey: value.requestKey as string} : {})});
    } else if (request.input.action === "answer") {
      exact(value, ["kind", "receipt"]);
      const receipt = readHeadlessUserInputReceipt(value.receipt, request.input.answer.target);
      if (value.kind !== "acknowledged" || !receipt || !correlated(receipt.target, request, originalClientId) ||
          receipt.status !== (request.input.answer.kind === "answer" ? "answered" : "cancelled")) return;
      copied = Object.freeze({kind: value.kind, receipt});
    } else {
      if (value.kind === "waiting") {
        exact(value, ["kind", "target"]); const selected = target(value.target);
        if (!correlated(selected, request, originalClientId)) return;
        copied = Object.freeze({kind: value.kind, target: selected});
      } else if (value.kind === "resolved") {
        exact(value, ["kind", "answer"]); const answer = readHeadlessUserInputAnswerData(value.answer);
        if (!answer || !correlated(answer.target, request, originalClientId)) return;
        copied = Object.freeze({kind: value.kind, answer});
      } else return;
    }
    return Object.freeze({ok: true, version, operation: HEADLESS_EXTERNAL_USER_INPUT_OPERATION, value: copied});
  } catch {return;}
}

export function readHeadlessAppUserInputResult(raw: unknown, requestRaw: unknown): HeadlessAppUserInputResult | undefined {
  try {
    const request = readHeadlessAppUserInputRequest(requestRaw);
    if (!request) return;
    if (request.input.action !== "list") {
      const result = readHeadlessExternalUserInputResult(raw, request);
      if (!result || !result.ok) return result;
      if (result.value.kind === "prepared" || result.value.kind === "waiting" || result.value.kind === "resolved") return;
      return result as HeadlessAppUserInputResult;
    }
    const result = readStrictPassiveRecord(copy(raw, C.requestBytes * HEADLESS_EXTERNAL_QUESTION_RECORDS + C.answerBytes),
      ["ok", "version", "operation", "value", "code"]);
    if (result.ok === false) return failure(result);
    exact(result, ["ok", "version", "operation", "value"]);
    if (result.ok !== true || result.version !== version || result.operation !== HEADLESS_EXTERNAL_USER_INPUT_OPERATION) return;
    const value = exact(result.value, ["kind", "questions"]);
    if (value.kind !== "questions" || !Array.isArray(value.questions) || value.questions.length > HEADLESS_EXTERNAL_QUESTION_RECORDS) return;
    const ids = new Set<string>(), scope = request.input;
    const questions = value.questions.map(rawQuestion => {
      const question = readHeadlessUserInputQuestionPresentation(rawQuestion);
      if (!question || question.kind !== "form" || question.target.hostIncarnationId !== scope.hostIncarnationId ||
          question.target.workspaceId !== scope.workspaceId || ids.has(question.target.requestId)) return invalid();
      ids.add(question.target.requestId); return question;
    });
    return Object.freeze({ok: true, version, operation: HEADLESS_EXTERNAL_USER_INPUT_OPERATION,
      value: Object.freeze({kind: "questions", questions: Object.freeze(questions)})});
  } catch {return;}
}

export function readDesktopCurrentQuestionsRequest(raw: unknown): DesktopCurrentQuestionsRequest | undefined {
  try {
    const request = exact(raw, ["workspaceId"]);
    // This one-scalar selector needs no deep copy. Check cheap primitive bounds
    // before encoding; no supplied object/string conversion can run here.
    if (typeof request.workspaceId !== "string" || request.workspaceId.length > C.requestBytes || !isWorkspaceId(request.workspaceId) ||
        new TextEncoder().encode(JSON.stringify({workspaceId: request.workspaceId})).length > C.requestBytes) return;
    return Object.freeze({workspaceId: request.workspaceId});
  } catch {return;}
}

/** The original app client pins this host identifier. It is correlation data,
 * never a substitute for the backend's current document/workspace checks. */
export function readHeadlessAppQuestionSnapshot(raw: unknown, workspaceId: WorkspaceId): HeadlessAppQuestionSnapshot | undefined {
  try {
    const snapshot = exact(copy(raw, HEADLESS_APP_QUESTION_SNAPSHOT_BYTES), ["version", "hostIncarnationId", "workspaceId", "result"]);
    if (!isWorkspaceId(workspaceId) || snapshot.version !== version || snapshot.workspaceId !== workspaceId ||
        !isHeadlessHostIncarnationId(snapshot.hostIncarnationId)) return;
    const result = readHeadlessAppUserInputResult(snapshot.result, {version, operation: HEADLESS_EXTERNAL_USER_INPUT_OPERATION,
      input: {action: "list", hostIncarnationId: snapshot.hostIncarnationId, workspaceId}});
    if (!result || result.ok && result.value.kind !== "questions") return;
    return Object.freeze({version, hostIncarnationId: snapshot.hostIncarnationId, workspaceId, result});
  } catch {return;}
}
