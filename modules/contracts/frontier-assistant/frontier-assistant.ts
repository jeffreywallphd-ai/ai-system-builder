import {readStrictPassiveRecord} from "../shared";
import {readAssistantTaskControl, readAssistantOwnedTasks, type AssistantTaskControl, type AssistantOwnedTask} from "./owned-assistant-tasks";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {isHeadlessHostIncarnationId, readHeadlessPlanReviewDecisionChoice,
  readHeadlessUserInputAnswerData, readHeadlessUserInputQuestionPresentation, readHeadlessUserInputReceipt,
  type HeadlessUserInputAnswer, type HeadlessUserInputQuestion, type HeadlessUserInputReceipt,
  type HeadlessHostIncarnationId, type HeadlessPlanReviewDecisionChoice} from "../headless";
import {normalizeAssistantModelSelection, type AssistantProvider} from "../settings";
import {createTransportOperation, createTransportRequest, createTransportSuccessResponse, createTransportError, createTransportFailureResponse,
  type TransportRequest, type TransportResponse} from "../transport";

export const FRONTIER_ASSISTANT_VERSION = "1.0" as const;
export const FRONTIER_ASSISTANT_OPERATION = createTransportOperation("assistant", "execute");
/** Wire bounds do not grant a provider call, larger runtime budget or authority. */
// Serialized JSON can use six bytes per control character. Keep the text
// ceilings independent; the bounded envelope must still carry their worst case.
export const FRONTIER_ASSISTANT_WIRE_LIMITS = Object.freeze({requestBytes: 256 * 1024, responseBytes: 512 * 1024,
  userBytes: 32 * 1024, textBytes: 64 * 1024, tools: 34, providerCalls: 32,
  allocatedOutputTokens: 262144, inputBytes: 128 * 1024, turnMs: 180000});
const C = FRONTIER_ASSISTANT_WIRE_LIMITS;
const failures = ["assistant.invalid-request", "assistant.unavailable", "assistant.key-required", "assistant.authentication",
  "assistant.rate-limited", "assistant.refused", "assistant.limit", "assistant.invalid-response", "assistant.busy"] as const;
export type FrontierAssistantCode = typeof failures[number];
export const FRONTIER_ASSISTANT_MESSAGES: Readonly<Record<FrontierAssistantCode, string>> = Object.freeze({
  "assistant.invalid-request": "This assistant request is not valid.",
  "assistant.unavailable": "The assistant is not available for this request.",
  "assistant.key-required": "Add an API key in Settings to use the assistant.",
  "assistant.authentication": "Check the selected provider's API key in Settings.",
  "assistant.rate-limited": "The provider has reached its request limit. Try again later.",
  "assistant.refused": "The provider did not accept this request.",
  "assistant.limit": "This chat has reached its limit. Stop it before starting another chat.",
  "assistant.invalid-response": "The provider's reply could not be used.",
  "assistant.busy": "An automation is already running. Wait for it to finish or use its original Stop control.",
});
type Base = {readonly version: typeof FRONTIER_ASSISTANT_VERSION; readonly workspaceId: WorkspaceId};
type Selected = Base & {readonly sessionId: string};
export type FrontierAssistantCommand =
  | Base & {readonly kind: "open"}
  | Selected & {readonly kind: "read" | "stop"}
  | Selected & {readonly kind: "submit"; readonly turnId: string; readonly text: string}
  | Selected & {readonly kind: "task"; readonly control: AssistantTaskControl}
  | Selected & {readonly kind: "answer-question"; readonly answer: HeadlessUserInputAnswer}
  | Selected & {readonly kind: "decide"; readonly fingerprint: string; readonly expectedRevision: number;
    readonly decision: HeadlessPlanReviewDecisionChoice};
export type FrontierAssistantRequest = TransportRequest<FrontierAssistantCommand, typeof FRONTIER_ASSISTANT_OPERATION>;
export interface FrontierAssistantPublicApproval {
  readonly fingerprint: string; readonly revision: number; readonly step: number;
  readonly inputKind: "user" | "tool-result"; readonly inputBytes: number;
  readonly permissions: Readonly<{provider: AssistantProvider; modelId: string; workspaceId: WorkspaceId; messages: true;
    toolNames: readonly string[]; maximumProviderCalls: number; maximumAllocatedOutputTokens: number;
    maximumInputBytes: number; maximumTurnDurationMs: number; expiresAt: number}>;
}
export interface FrontierAssistantPublicTurn {
  readonly turnId: string;
  readonly phase: "queued" | "running" | "completed" | "failed" | "unconfirmed" | "stopped";
  readonly text?: string; readonly code?: FrontierAssistantCode;
}
/** Display/correlation facts only. No field supplies original physical settlement. */
export interface FrontierAssistantView {
  readonly version: typeof FRONTIER_ASSISTANT_VERSION;
  readonly hostIncarnationId: HeadlessHostIncarnationId; readonly workspaceId: WorkspaceId; readonly sessionId: string;
  readonly provider: AssistantProvider; readonly modelId: string; readonly revision: number;
  readonly phase: "idle" | "running" | "approval-required" | "input-required" | "closed" | "unconfirmed";
  readonly turn?: FrontierAssistantPublicTurn; readonly approval?: FrontierAssistantPublicApproval;
  readonly tasks?: readonly AssistantOwnedTask[];
  readonly question?: Readonly<{state: "pending" | "answered" | "cancelled"; question: HeadlessUserInputQuestion}>;
  readonly questionReceipt?: HeadlessUserInputReceipt;
}
export type FrontierAssistantResponse = TransportResponse<FrontierAssistantView,
  Readonly<{assistantCode: FrontierAssistantCode}>, typeof FRONTIER_ASSISTANT_OPERATION>;
const transportCodes = Object.freeze({
  "assistant.invalid-request": "validation", "assistant.unavailable": "unavailable", "assistant.key-required": "not-supported",
  "assistant.authentication": "forbidden", "assistant.rate-limited": "rate-limited", "assistant.refused": "forbidden",
  "assistant.limit": "conflict", "assistant.invalid-response": "internal", "assistant.busy": "conflict",
} as const);
const invalid = (): never => {throw new Error("Assistant boundary data is invalid.");};
const record = (value: unknown, keys: readonly string[]) => readStrictPassiveRecord(value, keys);
const integer = (v: unknown, min: number, max = Number.MAX_SAFE_INTEGER): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const uuid = (v: unknown): v is string => isHeadlessHostIncarnationId(v);
const digest = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
function text(v: unknown, max: number, empty = false): v is string {
  return typeof v === "string" && (empty || v.length > 0) && v.length <= max && new TextEncoder().encode(v).length <= max;
}
function code(v: unknown): v is FrontierAssistantCode {return typeof v === "string" && (failures as readonly string[]).includes(v);}
function names(raw: unknown): readonly string[] {
  if (!Array.isArray(raw) || Object.getPrototypeOf(raw) !== Array.prototype || raw.length > C.tools ||
      Reflect.ownKeys(raw).length !== raw.length + 1) return invalid();
  const out: string[] = [];
  for (let n = 0; n < raw.length; n++) {
    const field = Object.getOwnPropertyDescriptor(raw, String(n));
    if (!field || !("value" in field) || !field.enumerable || typeof field.value !== "string" ||
        !/^aisb_[a-z_]{1,64}$/.test(field.value) || out.includes(field.value)) return invalid();
    out.push(field.value);
  }
  return Object.freeze(out);
}
function command(raw: unknown): FrontierAssistantCommand {
  const r = record(raw, ["version", "kind", "workspaceId", "sessionId", "turnId", "text", "fingerprint", "expectedRevision", "decision", "control", "answer"]);
  if (r.version !== FRONTIER_ASSISTANT_VERSION || !isWorkspaceId(r.workspaceId)) return invalid();
  const base = {version: FRONTIER_ASSISTANT_VERSION, workspaceId: r.workspaceId};
  if (r.kind === "open" && Object.keys(r).length === 3) return Object.freeze({...base, kind: r.kind});
  if (!uuid(r.sessionId)) return invalid();
  const selected = {...base, sessionId: r.sessionId};
  if (r.kind === "answer-question" && Object.keys(r).length === 5) {
    const answer = readHeadlessUserInputAnswerData(r.answer);
    return answer && answer.target.workspaceId === base.workspaceId && answer.target.sessionId === selected.sessionId ?
      Object.freeze({...selected, kind: r.kind, answer}) : invalid();
  }
  if (r.kind === "task" && Object.keys(r).length === 5) {
    const control = readAssistantTaskControl(r.control);
    return control ? Object.freeze({...selected, kind: r.kind, control}) : invalid();
  }
  if ((r.kind === "read" || r.kind === "stop") && Object.keys(r).length === 4) return Object.freeze({...selected, kind: r.kind});
  if (r.kind === "submit" && Object.keys(r).length === 6 && uuid(r.turnId) && text(r.text, C.userBytes))
    return Object.freeze({...selected, kind: r.kind, turnId: r.turnId, text: r.text});
  if (r.kind === "decide" && Object.keys(r).length === 7 && digest(r.fingerprint) && integer(r.expectedRevision, 1)) {
    const decision = readHeadlessPlanReviewDecisionChoice(r.decision);
    if (!decision || decision.kind === "approve" && decision.mode === "each-change" && decision.step > C.providerCalls) return invalid();
    return Object.freeze({...selected, kind: r.kind, fingerprint: r.fingerprint, expectedRevision: r.expectedRevision, decision: Object.freeze(decision)});
  }
  return invalid();
}
export function readFrontierAssistantRequest(raw: unknown): FrontierAssistantRequest | undefined {
  try {
    const r = record(raw, ["operation", "payload", "requestId", "correlationId", "metadata"]);
    if (r.operation !== FRONTIER_ASSISTANT_OPERATION || !uuid(r.requestId) ||
        r.correlationId !== undefined && !uuid(r.correlationId) || r.metadata !== undefined) return;
    return Object.freeze(createTransportRequest(FRONTIER_ASSISTANT_OPERATION, command(r.payload),
      {requestId: r.requestId, correlationId: r.correlationId as string | undefined}));
  } catch {return;}
}
export function createFrontierAssistantRequest(value: FrontierAssistantCommand, requestId: string, correlationId?: string): FrontierAssistantRequest {
  const result = readFrontierAssistantRequest(createTransportRequest(FRONTIER_ASSISTANT_OPERATION, value, {requestId, correlationId}));
  return result ?? invalid();
}
function approval(raw: unknown, view: {provider: AssistantProvider; modelId: string; workspaceId: WorkspaceId}): FrontierAssistantPublicApproval {
  const r = record(raw, ["fingerprint", "revision", "step", "inputKind", "inputBytes", "permissions"]);
  if (Object.keys(r).length !== 6 || !digest(r.fingerprint) || !integer(r.revision, 1) || !integer(r.step, 1, C.providerCalls) ||
      r.inputKind !== "user" && r.inputKind !== "tool-result" || !integer(r.inputBytes, 1, r.inputKind === "user" ? C.userBytes : C.inputBytes)) return invalid();
  const p = record(r.permissions, ["provider", "modelId", "workspaceId", "messages", "toolNames", "maximumProviderCalls",
    "maximumAllocatedOutputTokens", "maximumInputBytes", "maximumTurnDurationMs", "expiresAt"]);
  if (Object.keys(p).length !== 10 || p.provider !== view.provider || p.modelId !== view.modelId || p.workspaceId !== view.workspaceId ||
      p.messages !== true || !integer(p.maximumProviderCalls, 1, C.providerCalls) || !integer(p.maximumAllocatedOutputTokens, 1, C.allocatedOutputTokens) ||
      !integer(p.maximumInputBytes, 1, C.inputBytes) || !integer(p.maximumTurnDurationMs, 1000, C.turnMs) || !integer(p.expiresAt, 1) ||
      r.step > p.maximumProviderCalls || r.inputBytes > p.maximumInputBytes) return invalid();
  return Object.freeze({fingerprint: r.fingerprint, revision: r.revision, step: r.step, inputKind: r.inputKind,
    inputBytes: r.inputBytes, permissions: Object.freeze({provider: view.provider, modelId: view.modelId, workspaceId: view.workspaceId,
      messages: true, toolNames: names(p.toolNames), maximumProviderCalls: p.maximumProviderCalls,
      maximumAllocatedOutputTokens: p.maximumAllocatedOutputTokens, maximumInputBytes: p.maximumInputBytes,
      maximumTurnDurationMs: p.maximumTurnDurationMs, expiresAt: p.expiresAt})});
}
function turn(raw: unknown): FrontierAssistantPublicTurn {
  const r = record(raw, ["turnId", "phase", "text", "code"]);
  if (!uuid(r.turnId)) return invalid();
  if ((r.phase === "queued" || r.phase === "running") && Object.keys(r).length === 2) return Object.freeze({turnId: r.turnId, phase: r.phase});
  if (r.phase === "completed" && Object.keys(r).length === 3 && text(r.text, C.textBytes, true) && !("code" in r))
    return Object.freeze({turnId: r.turnId, phase: r.phase, text: r.text});
  if ((r.phase === "failed" || r.phase === "unconfirmed" || r.phase === "stopped") && Object.keys(r).length === 3 && code(r.code) && !("text" in r))
    return Object.freeze({turnId: r.turnId, phase: r.phase, code: r.code});
  return invalid();
}
export function readFrontierAssistantView(raw: unknown, request?: FrontierAssistantRequest): FrontierAssistantView | undefined {
  try {
    const r = record(raw, ["version", "hostIncarnationId", "workspaceId", "sessionId", "provider", "modelId", "revision", "phase", "turn", "approval", "tasks", "question", "questionReceipt"]);
    const selected = normalizeAssistantModelSelection({provider: r.provider, modelId: r.modelId});
    if (r.version !== FRONTIER_ASSISTANT_VERSION || !isHeadlessHostIncarnationId(r.hostIncarnationId) || !isWorkspaceId(r.workspaceId) ||
        !uuid(r.sessionId) || !selected || !integer(r.revision, 1) ||
        !["idle", "running", "approval-required", "input-required", "closed", "unconfirmed"].includes(r.phase as string)) return;
    if (request && (r.workspaceId !== request.payload.workspaceId || request.payload.kind !== "open" && r.sessionId !== request.payload.sessionId)) return;
    const originalTurn = "turn" in r ? turn(r.turn) : undefined;
    if (request?.payload.kind === "submit" && originalTurn?.turnId !== request.payload.turnId) return;
    const current = {provider: selected.provider, modelId: selected.modelId, workspaceId: r.workspaceId};
    const pending = "approval" in r ? approval(r.approval, current) : undefined;
    let question: FrontierAssistantView["question"];
    if ("question" in r) {
      const card = record(r.question, ["state", "question"]), data = readHeadlessUserInputQuestionPresentation(card.question);
      if (!data || !["pending", "answered", "cancelled"].includes(card.state as string) ||
          data.target.hostIncarnationId !== r.hostIncarnationId || data.target.workspaceId !== r.workspaceId ||
          data.target.sessionId !== r.sessionId || data.target.turnId !== originalTurn?.turnId || r.phase === "unconfirmed" ||
          card.state === "pending" && (r.phase !== "input-required" || pending || !["queued", "running"].includes(originalTurn.phase))) return;
      question = Object.freeze({state: card.state as "pending" | "answered" | "cancelled", question: data});
    }
    if ((r.phase === "input-required") !== (question?.state === "pending")) return;
    const answering = request?.payload.kind === "answer-question" ? request.payload.answer : undefined;
    const questionReceipt = "questionReceipt" in r ? readHeadlessUserInputReceipt(r.questionReceipt, answering?.target) : undefined;
    if ("questionReceipt" in r && (!questionReceipt || request && !answering) || answering && (!questionReceipt ||
        questionReceipt.status !== (answering.kind === "cancel" ? "cancelled" : "answered"))) return;
    if (questionReceipt && (questionReceipt.target.hostIncarnationId !== r.hostIncarnationId || questionReceipt.target.workspaceId !== r.workspaceId ||
        questionReceipt.target.sessionId !== r.sessionId || questionReceipt.target.turnId !== originalTurn?.turnId)) return;
    const tasks = "tasks" in r ? readAssistantOwnedTasks(r.tasks) : undefined;
    if ("tasks" in r && !tasks) return;
    const taskSelection = request?.payload.kind === "task" ? request.payload.control : undefined;
    if (taskSelection && !tasks?.some(task =>
      task.id === taskSelection.taskId && task.revision >= taskSelection.expectedTaskRevision)) return;
    if ((r.phase === "approval-required") !== !!pending || pending && (!originalTurn || !["queued", "running"].includes(originalTurn.phase))) return;
    if (r.phase === "running" && (!originalTurn || !["queued", "running"].includes(originalTurn.phase)) ||
        r.phase === "idle" && originalTurn && originalTurn.phase !== "completed" ||
        r.phase === "closed" && originalTurn && !["completed", "failed", "stopped"].includes(originalTurn.phase) ||
        r.phase === "unconfirmed" && originalTurn && originalTurn.phase !== "unconfirmed") return;
    return Object.freeze({version: FRONTIER_ASSISTANT_VERSION, hostIncarnationId: r.hostIncarnationId, workspaceId: r.workspaceId,
      sessionId: r.sessionId, ...selected, revision: r.revision, phase: r.phase as FrontierAssistantView["phase"],
      ...(originalTurn ? {turn: originalTurn} : {}), ...(pending ? {approval: pending} : {}), ...(tasks ? {tasks} : {}),
      ...(question ? {question} : {}), ...(questionReceipt ? {questionReceipt} : {})});
  } catch {return;}
}
export function createFrontierAssistantSuccess(request: FrontierAssistantRequest, raw: unknown): FrontierAssistantResponse {
  const view = readFrontierAssistantView(raw, request); if (!view) return invalid();
  return Object.freeze(createTransportSuccessResponse(FRONTIER_ASSISTANT_OPERATION, view, request));
}
export function createFrontierAssistantFailure(failure: FrontierAssistantCode, request?: FrontierAssistantRequest): FrontierAssistantResponse {
  if (!code(failure)) return invalid();
  const error = createTransportError(FRONTIER_ASSISTANT_OPERATION, transportCodes[failure], FRONTIER_ASSISTANT_MESSAGES[failure],
    {...request, details: Object.freeze({assistantCode: failure})});
  const result = createTransportFailureResponse(error, request);
  return Object.freeze({...result, error: Object.freeze(result.error)});
}
export function readFrontierAssistantResponse(raw: unknown, request: FrontierAssistantRequest): FrontierAssistantResponse | undefined {
  try {
    const r = record(raw, ["ok", "value", "error", "operation", "requestId", "correlationId", "metadata"]);
    if (r.operation !== FRONTIER_ASSISTANT_OPERATION || r.requestId !== request.requestId || r.correlationId !== request.correlationId || r.metadata !== undefined) return;
    if (r.ok === true && !("error" in r)) return createFrontierAssistantSuccess(request, r.value);
    if (r.ok !== false || "value" in r) return;
    const e = record(r.error, ["code", "message", "details", "operation", "requestId", "correlationId", "metadata"]);
    const details = record(e.details, ["assistantCode"]);
    if (Object.keys(details).length !== 1 || !code(details.assistantCode) || e.code !== transportCodes[details.assistantCode] ||
        e.message !== FRONTIER_ASSISTANT_MESSAGES[details.assistantCode] || e.metadata !== undefined ||
        e.operation !== FRONTIER_ASSISTANT_OPERATION || e.requestId !== request.requestId || e.correlationId !== request.correlationId) return;
    return createFrontierAssistantFailure(details.assistantCode, request);
  } catch {return;}
}
