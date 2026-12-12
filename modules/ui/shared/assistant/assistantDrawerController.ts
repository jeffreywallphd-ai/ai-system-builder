import {createFrontierAssistantRequest, readFrontierAssistantResponse, FRONTIER_ASSISTANT_VERSION,
  FRONTIER_ASSISTANT_WIRE_LIMITS as limits, type FrontierAssistantCode, type FrontierAssistantCommand,
  ASSISTANT_TASK_LABELS, type AssistantOwnedTask,
  type FrontierAssistantPublicApproval, type FrontierAssistantView} from "../../../contracts/frontier-assistant";
import {isWorkspaceId, type WorkspaceId} from "../../../contracts/workspace";
import {HEADLESS_USER_INPUT_VERSION, readHeadlessUserInputAnswer, readHeadlessUserInputQuestionPresentation, type HeadlessPlanReviewDecisionChoice,
  type HeadlessUserInputQuestion} from "../../../contracts/headless";
import type {AssistantClient} from "./assistantClient";
import {createQuestionDraft, questionKey, readQuestionDraft, validateQuestionDraft, type AssistantQuestionDraft} from "./assistantQuestionDraft";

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
  readonly taskBusyId?: string;
  readonly unconfirmedStopIds?: readonly string[];
  readonly uncertain: boolean;
  readonly retired: boolean;
  readonly code?: FrontierAssistantCode;
  readonly questionDraft?: AssistantQuestionDraft;
  readonly questionBusy?: boolean;
  readonly questionUnconfirmed?: boolean;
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
  /** UI selection fence, independent of hiding this drawer or backend custody. */
  readonly isQuestionCurrent?: () => boolean;
}) {
  if (!isWorkspaceId(options.workspaceId)) throw new Error("An assistant workspace is required.");
  const {workspaceId, client, notify} = options;
  const questionCurrent = options.isQuestionCurrent;
  const questionVisible = () => {try {
    if (options.isQuestionCurrent !== questionCurrent) return false;
    const selected = questionCurrent === undefined || questionCurrent() === true;
    return selected && options.isQuestionCurrent === questionCurrent;
  } catch {return false;}};
  const execute = client.execute, isCurrent = client.isCurrent;
  const newId = options.newId ?? (() => crypto.randomUUID());
  const listeners = new Set<() => void>();
  let active = true, changing = false, stopping = false, taskChanging = false, transcriptTrimmed = false, sessionGeneration = 0, requestSequence = 0;
  const unconfirmedStops = new Map<string, {revision: number; sequence: number}>();
  const notifiedTurnFailures = new Map<string, Set<string>>();
  let heldRead: Promise<boolean> | undefined;
  let pending: {id: string; text: string} | undefined;
  let pendingQuestion: {key: string; sequence: number} | undefined;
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
  function receive(view: FrontierAssistantView, kind: FrontierAssistantCommand["kind"], newChat: boolean) {
    // A receipt belongs only to its answer response. Keeping it in the stored
    // comparable view would make an equal-revision status read look corrupt.
    if (view.questionReceipt) {const {questionReceipt: _receipt, ...ordinary} = view; view = Object.freeze(ordinary);}
    const previous = state.view;
    if (previous && (view.hostIncarnationId !== previous.hostIncarnationId ||
        view.sessionId !== previous.sessionId && (kind !== "open" || !newChat || !["closed", "unconfirmed"].includes(previous.phase)))) {
      report("assistant.unavailable", true); return false;
    }
    if (previous?.sessionId === view.sessionId && view.revision < previous.revision) return false;
    if (previous?.question && view.question && questionKey(previous.question.question) === questionKey(view.question.question) &&
        JSON.stringify(previous.question.question) !== JSON.stringify(view.question.question)) {
      report("assistant.invalid-response", true); return false;
    }
    if (previous?.sessionId === view.sessionId && view.revision === previous.revision && JSON.stringify(view) !== JSON.stringify(previous)) {
      report("assistant.invalid-response", true); return false;
    }
    if (previous && previous.sessionId !== view.sessionId) {transcriptTrimmed = false; pending = undefined; pendingQuestion = undefined;
      unconfirmedStops.clear(); notifiedTurnFailures.clear(); sessionGeneration++;}
    const currentQuestion = view.question?.state === "pending" ? view.question.question : undefined;
    const sameQuestion = !!currentQuestion && !!previous?.question &&
      questionKey(currentQuestion) === questionKey(previous.question.question);
    const questionDraft = currentQuestion ? sameQuestion && state.questionDraft ? state.questionDraft : createQuestionDraft(currentQuestion) : undefined;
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
    const failure = view.turn && ["failed", "unconfirmed"].includes(view.turn.phase) ? view.turn : undefined;
    update({view, draft, messages, questionDraft, code: failure?.code,
      questionUnconfirmed: previous && previous.sessionId !== view.sessionId ? false : state.questionUnconfirmed,
      unconfirmedStopIds: Object.freeze([...unconfirmedStops.keys()]),
      earlierMessagesHidden: transcriptTrimmed,
      uncertain: view.phase === "unconfirmed" || !!pending && view.turn?.turnId !== pending.id});
    // Async execution failures arrive in a successful status envelope. Publish
    // only the validated public code, once for this session/turn/failure. User
    // Stop is a distinct turn state, and stale replies already returned above.
    if (failure?.code) {
      let sent = notifiedTurnFailures.get(failure.turnId);
      if (!sent) {
        if (notifiedTurnFailures.size >= limits.providerCalls) notifiedTurnFailures.delete(notifiedTurnFailures.keys().next().value!);
        sent = new Set(); notifiedTurnFailures.set(failure.turnId, sent);
      }
      const key = failure.phase + ":" + failure.code;
      if (!sent.has(key)) {sent.add(key); try {notify(failure.code);} catch { /* Notification failure grants no retry. */ }}
    }
    return true;
  }
  async function request(command: FrontierAssistantCommand, newChat = false) {
    if (!current()) {report("assistant.unavailable", !!state.view); return false;}
    let input;
    try {input = createFrontierAssistantRequest(command, newId());}
    catch {if (command.kind === "submit") pending = undefined; report("assistant.invalid-request"); return false;}
    const generation = sessionGeneration;
    const sequence = ++requestSequence;
    const questionAnswer = command.kind === "answer-question" ? command.answer : undefined;
    if (questionAnswer) {
      pendingQuestion = {key: JSON.stringify(questionAnswer.target), sequence};
      update({questionUnconfirmed: false});
    }
    const taskStop = command.kind === "task" && command.control.action === "stop" ? command.control : undefined;
    if (taskStop) {
      // Reserve before delivery. A lost reply cannot leave the old Stop button
      // actionable, even when the chat was already uncertain for another reason.
      unconfirmedStops.set(taskStop.taskId, {revision: taskStop.expectedTaskRevision, sequence});
      update({unconfirmedStopIds: Object.freeze([...unconfirmedStops.keys()])});
    }
    let raw: unknown;
    try {raw = await Reflect.apply(execute, client, [input]);} catch {raw = undefined;}
    if (!active || generation !== sessionGeneration) return false;
    if (questionAnswer && !questionVisible()) {update({questionUnconfirmed: true}); return false;}
    if (!current()) {if (questionAnswer) update({questionUnconfirmed: true}); report("assistant.unavailable", true); return false;}
    const response = readFrontierAssistantResponse(raw, input);
    if (!response) {if (questionAnswer) update({questionUnconfirmed: true}); report("assistant.unavailable", true); return false;}
    if (!response.ok) {
      const code = response.error.details?.assistantCode ?? "assistant.unavailable";
      const ambiguous = code === "assistant.unavailable" || code === "assistant.invalid-response";
      if (taskStop && !ambiguous) {unconfirmedStops.delete(taskStop.taskId); update({unconfirmedStopIds: Object.freeze([...unconfirmedStops.keys()])});}
      if (command.kind === "submit" && !ambiguous) pending = undefined;
      if (questionAnswer) {if (!ambiguous) pendingQuestion = undefined; update({questionUnconfirmed: ambiguous});}
      report(code, ambiguous);
      return false;
    }
    const accepted = receive(response.value, command.kind, newChat);
    if (!accepted && questionAnswer) {update({questionUnconfirmed: true}); report("assistant.unavailable", true);}
    if (accepted) {
      // Only this exact acknowledgement or a later authoritative status can
      // recover an unknown answer. An earlier read cannot unlock resubmission.
      if (pendingQuestion && (questionAnswer && response.value.questionReceipt &&
          JSON.stringify(response.value.questionReceipt.target) === pendingQuestion.key ||
          command.kind === "read" && sequence > pendingQuestion.sequence)) {
        pendingQuestion = undefined; update({questionUnconfirmed: false});
      }
      if (taskStop) unconfirmedStops.delete(taskStop.taskId);
      else if (command.kind === "read" || command.kind === "task" && command.control.action === "read") {
        for (const [id, marker] of unconfirmedStops) {
          const task = response.value.tasks?.find(task => task.id === id);
          if (sequence > marker.sequence && task && task.revision >= marker.revision && task.sourceStatus === "current") unconfirmedStops.delete(id);
        }
      }
      update({unconfirmedStopIds: Object.freeze([...unconfirmedStops.keys()])});
    }
    return accepted;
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
  const displayedTask = (displayed: {hostIncarnationId: string; sessionId: string; task: AssistantOwnedTask}) => {
    const view = state.view;
    if (!current() || !view || view.hostIncarnationId !== displayed.hostIncarnationId || view.sessionId !== displayed.sessionId) return;
    const task = view.tasks?.find(task => task.id === displayed.task.id);
    return task && task.revision === displayed.task.revision && JSON.stringify(task) === JSON.stringify(displayed.task) ? task : undefined;
  };
  const displayedQuestion = (displayed: HeadlessUserInputQuestion) => {
    const view = state.view, card = view?.question, normalized = readHeadlessUserInputQuestionPresentation(displayed);
    return current() && questionVisible() && state.view === view && !state.uncertain && !state.questionUnconfirmed && view?.phase === "input-required" && card?.state === "pending" &&
      normalized && JSON.stringify(card.question) === JSON.stringify(normalized) && card.question.expiresAt > Date.now() ? card.question : undefined;
  };
  return Object.freeze({
    getSnapshot: () => state,
    subscribe(listener: () => void) {listeners.add(listener); return () => {listeners.delete(listener);};},
    setDraft(value: string) {
      if (!active || typeof value !== "string" || bytes(value) > limits.userBytes) return false;
      update({draft: value}); return true;
    },
    setQuestionValue(displayed: HeadlessUserInputQuestion, fieldId: string, value: string | readonly string[]) {
      const question = displayedQuestion(displayed);
      if (!question || changing || stopping || taskChanging || !state.questionDraft) return false;
      const draft = readQuestionDraft({...state.questionDraft, [fieldId]: value}, question);
      if (!draft) return false; update({questionDraft: draft}); return true;
    },
    async answerQuestion(displayed: HeadlessUserInputQuestion, cancel = false) {
      const question = displayedQuestion(displayed), view = state.view;
      if (!question || !view || changing || stopping || taskChanging || pendingQuestion || !state.questionDraft) return false;
      const now = Date.now(), draft = state.questionDraft;
      const answer = cancel ? readHeadlessUserInputAnswer({version: HEADLESS_USER_INPUT_VERSION, target: question.target, kind: "cancel"},
        question, {target: question.target, now, deadline: question.expiresAt}) : validateQuestionDraft(question, draft, now).answer;
      if (!answer) {report("assistant.invalid-request"); return false;}
      if (state.view !== view || state.questionDraft !== draft || displayedQuestion(question) !== question) return false;
      changing = true; update({busy: true, questionBusy: true});
      try {return await request({version: FRONTIER_ASSISTANT_VERSION, workspaceId, sessionId: view.sessionId, kind: "answer-question", answer});}
      finally {changing = false; update({busy: false, questionBusy: false});}
    },
    async open() {
      if (!active || changing) return false;
      if (state.view) return refresh();
      if (state.uncertain) return false;
      changing = true; update({busy: true});
      try {return await request({version: FRONTIER_ASSISTANT_VERSION, workspaceId, kind: "open"});}
      finally {changing = false; update({busy: false});}
    },
    async startNewChat() {
      if (!active || changing || stopping || taskChanging || !state.view || !["closed", "unconfirmed"].includes(state.view.phase)) return false;
      const original = state.view;
      changing = true; update({busy: true});
      // This requests eligibility. Only the backend's original settlement
      // observers can retire the old owner and issue another session.
      try {
        // A failed turn may be closed without its source having received Stop.
        // This explicit user action targets that same session first. Never
        // turn a failed/unknown Stop delivery into permission to open another.
        if (!await request({version: FRONTIER_ASSISTANT_VERSION, workspaceId, sessionId: original.sessionId, kind: "stop"}) ||
            !current() || state.view?.sessionId !== original.sessionId ||
            !["closed", "unconfirmed"].includes(state.view.phase)) return false;
        if (!await request({version: FRONTIER_ASSISTANT_VERSION, workspaceId, kind: "open"}, true)) return false;
        return state.view !== undefined && state.view.sessionId !== original.sessionId;
      }
      finally {changing = false; update({busy: false});}
    },
    refresh,
    async controlTask(displayed: {hostIncarnationId: string; sessionId: string; task: AssistantOwnedTask}, action: "read" | "stop") {
      const task = displayedTask(displayed), view = state.view;
      if (!task || !view || changing || stopping || taskChanging || action === "stop" && (!task.canStop || unconfirmedStops.has(task.id))) return false;
      taskChanging = true; update({taskBusyId: task.id});
      try {return await request({version: FRONTIER_ASSISTANT_VERSION, workspaceId, sessionId: view.sessionId, kind: "task",
        control: {taskId: task.id, expectedTaskRevision: task.revision, action}});}
      finally {taskChanging = false; update({taskBusyId: undefined});}
    },
    prepareRetry(displayed: {hostIncarnationId: string; sessionId: string; task: AssistantOwnedTask}) {
      const task = displayedTask(displayed);
      if (!task || changing || stopping || taskChanging || unconfirmedStops.has(task.id) || state.draft.trim() || task.retry !== "new-plan-required" ||
          task.sourceStatus !== "current" || task.settlement !== "confirmed" || !task.plan) return false;
      update({draft: `Prepare a new plan to retry the ${ASSISTANT_TASK_LABELS[task.family].toLowerCase()} from plan ${task.plan.fingerprint}, step ${task.plan.step}. Recheck its inputs and limits. Ask for approval before running any action.`});
      return true;
    },
    async submit() {
      const view = state.view, text = state.draft;
      if (!active || changing || stopping || taskChanging || state.uncertain || view?.phase !== "idle" || !text.trim() || bytes(text) > limits.userBytes) return false;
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
      unconfirmedStops.clear(); notifiedTurnFailures.clear(); pendingQuestion = undefined;
      update({draft: "", questionDraft: undefined, questionBusy: false, questionUnconfirmed: false, messages: Object.freeze([]), view: undefined,
        unconfirmedStopIds: Object.freeze([]), code: "assistant.unavailable", retired: true, uncertain: true});
      active = false; listeners.clear();
    },
  });
}
export type AssistantDrawerController = ReturnType<typeof createAssistantDrawerController>;
