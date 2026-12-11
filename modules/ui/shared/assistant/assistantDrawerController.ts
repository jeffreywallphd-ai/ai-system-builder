import {createFrontierAssistantRequest, readFrontierAssistantResponse, FRONTIER_ASSISTANT_VERSION,
  FRONTIER_ASSISTANT_WIRE_LIMITS as limits, type FrontierAssistantCode, type FrontierAssistantCommand,
  type FrontierAssistantPublicApproval, type FrontierAssistantView} from "../../../contracts/frontier-assistant";
import {isWorkspaceId, type WorkspaceId} from "../../../contracts/workspace";
import type {HeadlessPlanReviewDecisionChoice} from "../../../contracts/headless";
import type {AssistantClient} from "./assistantClient";

export interface AssistantTranscriptMessage {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
}
export interface AssistantDrawerSnapshot {
  readonly draft: string;
  readonly view?: FrontierAssistantView;
  readonly messages: readonly AssistantTranscriptMessage[];
  readonly earlierMessagesHidden: boolean;
  readonly busy: boolean;
  readonly stopping: boolean;
  readonly uncertain: boolean;
  readonly retired: boolean;
  readonly code?: FrontierAssistantCode;
}

const MAX_TRANSCRIPT_BYTES = 512 * 1024;
const bytes = (value: string) => new TextEncoder().encode(value).byteLength;

/** One volatile workspace conversation. Presentation unmount/close is not Stop.
 * Host replies determine visible session state. Original backend owners retain
 * physical settlement authority; a closed chat is not a worker-exit proof. */
export function createAssistantDrawerController(options: {
  readonly workspaceId: WorkspaceId;
  readonly client: AssistantClient;
  readonly newId?: () => string;
  readonly notify: (code: FrontierAssistantCode) => void;
}) {
  if (!isWorkspaceId(options.workspaceId)) throw new Error("An assistant workspace is required.");
  const {workspaceId, client, notify} = options;
  const execute = client.execute, isCurrent = client.isCurrent;
  const newId = options.newId ?? (() => crypto.randomUUID());
  const listeners = new Set<() => void>();
  let active = true, changing = false, stopping = false, transcriptTrimmed = false;
  let heldRead: Promise<boolean> | undefined;
  let pending: {id: string; text: string} | undefined;
  let state: AssistantDrawerSnapshot = Object.freeze({draft: "", messages: Object.freeze([]),
    earlierMessagesHidden: false, busy: false, stopping: false, uncertain: false, retired: false});

  const current = () => {
    try {return active && client.execute === execute && client.isCurrent === isCurrent && Reflect.apply(isCurrent, client, []) === true;}
    catch {return false;}
  };
  const update = (patch: Partial<AssistantDrawerSnapshot>) => {
    if (!active) return;
    state = Object.freeze({...state, ...patch});
    for (const listener of listeners) {try {listener();} catch { /* A view cannot retire backend ownership. */ }}
  };
  const report = (code: FrontierAssistantCode, uncertain = false) => {
    if (!active) return;
    const repeated = state.code === code;
    update({code, uncertain: state.uncertain || uncertain});
    if (!repeated) {try {notify(code);} catch { /* Notification failure cannot replay a request. */ }}
  };
  function append(messages: readonly AssistantTranscriptMessage[], item: AssistantTranscriptMessage) {
    if (messages.some(message => message.id === item.id)) return messages;
    const out = [...messages, Object.freeze(item)];
    let size = out.reduce((total, message) => total + bytes(message.text), 0);
    while (size > MAX_TRANSCRIPT_BYTES && out.length > 1) {
      size -= bytes(out.shift()!.text);
      transcriptTrimmed = true;
    }
    return Object.freeze(out);
  }
  function receive(view: FrontierAssistantView, kind: FrontierAssistantCommand["kind"]) {
    const previous = state.view;
    if (previous && (view.hostIncarnationId !== previous.hostIncarnationId ||
        view.sessionId !== previous.sessionId && (kind !== "open" || previous.phase !== "closed"))) {
      report("assistant.unavailable", true); return false;
    }
    if (previous?.sessionId === view.sessionId && view.revision < previous.revision) return false;
    if (previous?.sessionId === view.sessionId && view.revision === previous.revision && JSON.stringify(view) !== JSON.stringify(previous)) {
      report("assistant.invalid-response", true); return false;
    }
    if (previous && previous.sessionId !== view.sessionId) transcriptTrimmed = false;
    let messages = previous && previous.sessionId !== view.sessionId ? Object.freeze([]) : state.messages;
    let draft = state.draft;
    if (pending && view.turn?.turnId === pending.id) {
      messages = append(messages, {id: pending.id + ":user", role: "user", text: pending.text});
      if (draft === pending.text) draft = "";
    }
    if (view.turn?.phase === "completed") {
      messages = append(messages, {id: view.turn.turnId + ":assistant", role: "assistant", text: view.turn.text ?? ""});
    }
    if ((pending && view.turn?.turnId === pending.id &&
        ["completed", "failed", "stopped"].includes(view.turn.phase)) || view.phase === "closed") pending = undefined;
    update({view, draft, messages, code: undefined,
      earlierMessagesHidden: transcriptTrimmed,
      uncertain: view.phase === "unconfirmed" || !!pending && view.turn?.turnId !== pending.id});
    return true;
  }
  async function request(command: FrontierAssistantCommand) {
    if (!current()) {report("assistant.unavailable", !!state.view); return false;}
    let input;
    try {input = createFrontierAssistantRequest(command, newId());}
    catch {if (command.kind === "submit") pending = undefined; report("assistant.invalid-request"); return false;}
    let raw: unknown;
    try {raw = await Reflect.apply(execute, client, [input]);} catch {raw = undefined;}
    if (!active) return false;
    if (!current()) {report("assistant.unavailable", true); return false;}
    const response = readFrontierAssistantResponse(raw, input);
    if (!response) {report("assistant.unavailable", true); return false;}
    if (!response.ok) {
      const code = response.error.details?.assistantCode ?? "assistant.unavailable";
      const ambiguous = code === "assistant.unavailable" || code === "assistant.invalid-response";
      if (command.kind === "submit" && !ambiguous) pending = undefined;
      report(code, ambiguous);
      return false;
    }
    return receive(response.value, command.kind);
  }
  const selected = (kind: "read" | "stop") => state.view ?
    {version: FRONTIER_ASSISTANT_VERSION, workspaceId, sessionId: state.view.sessionId, kind} as const : undefined;
  async function refresh() {
    const input = selected("read");
    if (!input || !active) return false;
    if (heldRead) return heldRead;
    heldRead = request(input);
    try {return await heldRead;} finally {heldRead = undefined;}
  }
  return Object.freeze({
    getSnapshot: () => state,
    subscribe(listener: () => void) {listeners.add(listener); return () => {listeners.delete(listener);};},
    setDraft(value: string) {
      if (!active || typeof value !== "string" || bytes(value) > limits.userBytes) return false;
      update({draft: value}); return true;
    },
    async open() {
      if (!active || changing || state.uncertain) return false;
      if (state.view && state.view.phase !== "closed") return refresh();
      changing = true; update({busy: true});
      try {return await request({version: FRONTIER_ASSISTANT_VERSION, workspaceId, kind: "open"});}
      finally {changing = false; update({busy: false});}
    },
    refresh,
    async submit() {
      const view = state.view, text = state.draft;
      if (!active || changing || stopping || state.uncertain || view?.phase !== "idle" || !text.trim() || bytes(text) > limits.userBytes) return false;
      let turnId: string;
      try {turnId = newId();} catch {report("assistant.invalid-request"); return false;}
      changing = true; pending = {id: turnId, text}; update({busy: true});
      try {return await request({version: FRONTIER_ASSISTANT_VERSION, workspaceId, sessionId: view.sessionId,
        kind: "submit", turnId, text});}
      finally {changing = false; update({busy: false});}
    },
    async decide(displayed: {readonly hostIncarnationId: string; readonly sessionId: string; readonly approval: FrontierAssistantPublicApproval},
      decision: HeadlessPlanReviewDecisionChoice) {
      const view = state.view, approval = view?.approval;
      if (!active || changing || stopping || state.uncertain || !view || view.phase !== "approval-required" || !approval ||
          view.hostIncarnationId !== displayed.hostIncarnationId || view.sessionId !== displayed.sessionId ||
          approval.fingerprint !== displayed.approval.fingerprint || approval.revision !== displayed.approval.revision ||
          JSON.stringify(approval) !== JSON.stringify(displayed.approval) || approval.permissions.expiresAt <= Date.now() ||
          decision.kind === "approve" && decision.mode === "each-change" && decision.step !== approval.step) return false;
      changing = true; update({busy: true});
      try {return await request({version: FRONTIER_ASSISTANT_VERSION, workspaceId, sessionId: view.sessionId,
        kind: "decide", fingerprint: approval.fingerprint, expectedRevision: approval.revision, decision});}
      finally {changing = false; update({busy: false});}
    },
    async stop() {
      const input = selected("stop");
      if (!active || stopping || !input || state.view?.phase === "closed") return false;
      stopping = true; update({stopping: true});
      try {return await request(input);} finally {stopping = false; update({stopping: false});}
    },
    /** Actual client/document retirement only; closing a drawer must not call this. */
    retire() {
      if (!active) return;
      update({draft: "", messages: Object.freeze([]), view: undefined, code: "assistant.unavailable", retired: true, uncertain: true});
      active = false; listeners.clear();
    },
  });
}
export type AssistantDrawerController = ReturnType<typeof createAssistantDrawerController>;
