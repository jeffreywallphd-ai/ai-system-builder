import {isWorkspaceId, type WorkspaceId} from "../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_EXTERNAL_USER_INPUT_OPERATION as operation, HEADLESS_USER_INPUT_VERSION,
  HEADLESS_EXTERNAL_QUESTION_RECORDS, readHeadlessAppQuestionSnapshot, readHeadlessAppUserInputResult,
  readHeadlessUserInputQuestionPresentation, readHeadlessUserInputAnswer,
  type HeadlessUserInputQuestion, type HeadlessUserInputAnswer, type HeadlessUserInputTarget,
  type HeadlessAppUserInputResult, type HeadlessHostIncarnationId} from "../../../contracts/headless";
import {createQuestionDraft, questionKey, readQuestionDraft, validateQuestionDraft, type AssistantQuestionDraft} from "./assistantQuestionDraft";
import type {ConnectedQuestionClient, ConnectedQuestionNotice} from "./connectedQuestionClient";

type Form = Extract<HeadlessUserInputQuestion, {kind: "form"}>;
export interface ConnectedQuestionEntry {
  readonly question: Form;
  readonly state: "pending" | "answered" | "cancelled";
  readonly draft: AssistantQuestionDraft;
  readonly busy: boolean;
  readonly unconfirmed: boolean;
  readonly unavailable: boolean;
  readonly canRetry: boolean;
}
export interface ConnectedQuestionSnapshot {
  readonly entries: readonly ConnectedQuestionEntry[];
  readonly loading: boolean;
  readonly retired: boolean;
  readonly pendingCount: number;
}
type Entry = Omit<ConnectedQuestionEntry, "canRetry"> & {definition: string; writeSequence: number; retryReady: boolean;
  retainedAnswer?: HeadlessUserInputAnswer; announced: boolean; invalidated: boolean};
type MutableEntry = {-readonly [K in keyof Entry]: Entry[K]};
const noDraft = Object.freeze({});

/** One selected workspace's volatile ordinary-input presentation. Neither an
 * answer receipt nor local retirement approves or Stops any original work. */
export function createConnectedQuestionController(options: {
  readonly workspaceId: WorkspaceId; readonly client: ConnectedQuestionClient;
  readonly notify: (code: ConnectedQuestionNotice) => void;
  readonly onQuestion?: (target: HeadlessUserInputTarget) => void;
  readonly isSelected?: () => boolean;
  readonly canAnswer?: () => boolean;
  readonly now?: () => number;
}) {
  if (!isWorkspaceId(options.workspaceId)) throw Error("A question workspace is required.");
  const {workspaceId, client, notify, onQuestion, isSelected, canAnswer, now = Date.now} = options;
  const list = client.list, read = client.read, submit = client.submit, clientCurrent = client.isCurrent;
  const entries = new Map<string, MutableEntry>(), listeners = new Set<() => void>(), notices = new Set<ConnectedQuestionNotice>();
  let active = true, loading = false, sequence = 0, host: HeadlessHostIncarnationId | undefined;
  let state: ConnectedQuestionSnapshot = Object.freeze({entries: Object.freeze([]), loading: false, retired: false, pendingCount: 0});
  const fixed = () => options.client === client && options.workspaceId === workspaceId && options.notify === notify &&
    options.onQuestion === onQuestion && options.isSelected === isSelected && options.canAnswer === canAnswer &&
    (options.now ?? Date.now) === now && client.list === list && client.read === read && client.submit === submit && client.isCurrent === clientCurrent;
  const current = () => {try {return active && fixed() && Reflect.apply(clientCurrent, client, []) === true &&
    (!isSelected || isSelected() === true) && fixed();} catch {return false;}};
  const answering = () => {try {return current() && (!canAnswer || canAnswer() === true) && current();} catch {return false;}};
  const clock = () => {const value = now(); if (!Number.isSafeInteger(value) || value < 0) throw Error("Question time is unavailable."); return value;};
  const report = (code: ConnectedQuestionNotice) => {
    if (!active || notices.has(code)) return; notices.add(code);
    try {notify(code);} catch { /* A notice grants no retry or authority. */ }
  };
  const emit = () => {
    const views = [...entries.values()].map(entry => Object.freeze({question: entry.question, state: entry.state, draft: entry.draft,
      busy: entry.busy, unconfirmed: entry.unconfirmed, unavailable: entry.unavailable,
      canRetry: entry.unconfirmed && entry.retryReady && !!entry.retainedAnswer && !entry.busy && !entry.unavailable}));
    state = Object.freeze({entries: Object.freeze(views), loading, retired: !active,
      pendingCount: views.filter(entry => entry.state === "pending" && !entry.unavailable).length});
    for (const listener of listeners) {try {listener();} catch { /* Presentation listeners own no backend work. */ }}
  };
  const terminal = (entry: MutableEntry, status: "answered" | "cancelled") => {
    entry.state = status; entry.draft = noDraft; entry.unconfirmed = false; entry.unavailable = false;
    entry.retainedAnswer = undefined; entry.retryReady = false;
  };
  const clearEntries = () => {for (const entry of entries.values()) {entry.draft = noDraft; entry.retainedAnswer = undefined;
    entry.retryReady = false; entry.unavailable = true;} entries.clear();};
  const retire = () => {if (!active) return; active = false; clearEntries(); loading = false; emit(); listeners.clear();};
  const fail = (result: Exclude<HeadlessAppUserInputResult, {ok: true}> | undefined, entry?: MutableEntry, announce = true) => {
    if (entry) {entry.unavailable = true; entry.retryReady = false;}
    if (result?.code === "headless.forbidden") {clearEntries(); if (announce) report("forbidden");}
    else if (announce) report(result?.code === "headless.stale" || result?.code === "headless.not-found" || result?.code === "headless.host-changed" ? "stale" : "unavailable");
  };
  const displayed = (raw: HeadlessUserInputQuestion) => {
    if (!current()) return;
    const question = readHeadlessUserInputQuestionPresentation(raw);
    if (!question || question.kind !== "form" || question.target.workspaceId !== workspaceId || question.target.hostIncarnationId !== host) return;
    const entry = entries.get(questionKey(question));
    return entry && entry.definition === JSON.stringify(question) ? entry : undefined;
  };
  const mayEdit = (entry: MutableEntry) => answering() && entry.state === "pending" && !entry.busy && !entry.unconfirmed &&
    !entry.unavailable && clock() < entry.question.expiresAt;
  async function send(entry: MutableEntry, answer: HeadlessUserInputAnswer): Promise<boolean> {
    const key = questionKey(entry.question), selected = ++sequence;
    entry.writeSequence = selected; entry.busy = true; entry.retryReady = false; entry.retainedAnswer = answer; emit();
    try {
      // Publishing busy can synchronously close or retire the selected view.
      // Withdrawal before dispatch is not an unknown write. A prior unknown
      // write retains its exact retry bytes until authoritative recovery.
      if (!current()) {retire(); return false;}
      if (!answering() || entries.get(key) !== entry || entry.writeSequence !== selected || entry.invalidated ||
          entry.state !== "pending" || clock() >= entry.question.expiresAt) {
        if (!entry.unconfirmed) entry.retainedAnswer = undefined;
        return false;
      }
      let raw: unknown;
      try {raw = await Reflect.apply(submit, client, [answer]);} catch {raw = undefined;}
      if (!current()) {retire(); return false;}
      if (entries.get(key) !== entry || entry.writeSequence !== selected) return false;
      const result = readHeadlessAppUserInputResult(raw, {version, operation, input: {action: "answer", answer}});
      if (result?.ok) {
        if (result.value.kind === "acknowledged") {terminal(entry, result.value.receipt.status); return true;}
        entry.unconfirmed = true; report("uncertain"); return false;
      }
      // Only an exact receipt or a later authoritative terminal read resolves
      // uncertainty. A later pending read can permit one explicit SAME-answer
      // retry, never edits, automatic replay or a replacement question owner.
      entry.unconfirmed = !result || result.code === "headless.unavailable";
      if (entry.unconfirmed) report("uncertain");
      else {entry.retainedAnswer = undefined; fail(result, entry);}
      return false;
    } finally {entry.busy = false; if (active) emit();}
  }
  return Object.freeze({
    getSnapshot: () => state,
    subscribe(listener: () => void) {listeners.add(listener); return () => {listeners.delete(listener);};},
    async refresh(reportFailure = false): Promise<boolean> {
      if (!current()) {retire(); return false;}
      if (loading) return false; loading = true; emit();
      try {
        // A loading subscriber can withdraw the original selection.
        if (!current()) {retire(); return false;}
        let raw: unknown;
        try {raw = await Reflect.apply(list, client, [workspaceId]);} catch {raw = undefined;}
        if (!current()) {retire(); return false;}
        const snapshot = readHeadlessAppQuestionSnapshot(raw, workspaceId);
        if (!snapshot || !snapshot.result.ok) {
          for (const entry of entries.values()) {entry.unavailable = true; entry.retryReady = false;}
          // No connected assistant may exist yet. Quiet background discovery
          // must not create startup errors; an explicit check or a known
          // question still reports an actionable failure through notifications.
          fail(snapshot?.result.ok === false ? snapshot.result : undefined, undefined, reportFailure || entries.size > 0); return false;
        }
        if (host && snapshot.hostIncarnationId !== host) {report("stale"); retire(); return false;}
        host = snapshot.hostIncarnationId;
        if (snapshot.result.value.kind !== "questions") {fail(undefined); return false;}
        const incoming = snapshot.result.value.questions, present = new Set(incoming.map(questionKey));
        let healthy = true;
        for (const [key, entry] of entries) if (!present.has(key) &&
            (entry.state !== "pending" || clock() >= entry.question.expiresAt)) entries.delete(key);
        for (const question of incoming) {
          const key = questionKey(question), entry = entries.get(key), definition = JSON.stringify(question);
          if (entry) {if (entry.definition !== definition) {entry.invalidated = true; entry.unavailable = true; entry.retryReady = false; healthy = false; report("stale");} continue;}
          if (entries.size >= HEADLESS_EXTERNAL_QUESTION_RECORDS) {healthy = false; report("unavailable"); break;}
          entries.set(key, {question, definition, state: "pending", draft: createQuestionDraft(question), busy: false,
            unconfirmed: false, unavailable: true, retryReady: false, writeSequence: 0, announced: false, invalidated: false});
        }
        for (const [key, entry] of [...entries]) {
          if (!current()) {retire(); return false;}
          if (entries.get(key) !== entry || entry.busy) continue;
          if (entry.invalidated) {healthy = false; continue;}
          if (clock() >= entry.question.expiresAt) {entry.unavailable = true; entry.retryReady = false; continue;}
          const selected = ++sequence, request = {version, operation, input: {action: "read" as const, target: entry.question.target}};
          let reply: unknown;
          try {reply = await Reflect.apply(read, client, [entry.question.target]);} catch {reply = undefined;}
          if (!current()) {retire(); return false;}
          if (entries.get(key) !== entry || selected < entry.writeSequence || entry.busy) continue;
          const result = readHeadlessAppUserInputResult(reply, request);
          if (!result || !result.ok) {healthy = false; fail(result?.ok === false ? result : undefined, entry); continue;}
          if (!("question" in result.value) || JSON.stringify(result.value.question) !== entry.definition) {healthy = false; fail(undefined, entry); continue;}
          if (result.value.kind === "answered" || result.value.kind === "cancelled") terminal(entry, result.value.kind);
          else if (result.value.kind === "pending" && entry.state === "pending") {
            if (clock() >= entry.question.expiresAt) {entry.unavailable = true; entry.retryReady = false; continue;}
            entry.unavailable = false;
            entry.retryReady = entry.unconfirmed && !!entry.retainedAnswer && selected > entry.writeSequence;
            if (!entry.announced) {entry.announced = true; try {onQuestion?.(entry.question.target);} catch { /* Data-only notice. */ }}
          } else {healthy = false; entry.unavailable = true; entry.retryReady = false; report("stale");}
        }
        if (!current()) {retire(); return false;}
        if (healthy && [...entries.values()].every(entry => !entry.unavailable)) notices.delete("unavailable");
        return healthy;
      } catch {if (current()) report("unavailable"); return false;}
      finally {loading = false; if (active) emit();}
    },
    setValue(question: HeadlessUserInputQuestion, fieldId: string, value: string | readonly string[]): boolean {
      try {
        const entry = displayed(question); if (!entry || !mayEdit(entry)) return false;
        const draft = readQuestionDraft({...entry.draft, [fieldId]: value}, entry.question); if (!draft) return false;
        entry.draft = draft; emit(); return true;
      } catch {return false;}
    },
    async answer(question: HeadlessUserInputQuestion, cancel = false): Promise<boolean> {
      try {
        const entry = displayed(question); if (!entry || !mayEdit(entry)) return false;
        const at = clock(), answer = cancel ? readHeadlessUserInputAnswer({version: HEADLESS_USER_INPUT_VERSION, target: entry.question.target, kind: "cancel"},
          entry.question, {target: entry.question.target, now: at, deadline: entry.question.expiresAt}) : validateQuestionDraft(entry.question, entry.draft, at).answer;
        return answer && mayEdit(entry) ? await send(entry, answer) : false;
      } catch {return false;}
    },
    async retryAnswer(question: HeadlessUserInputQuestion): Promise<boolean> {
      try {
        const entry = displayed(question);
        if (!entry || !answering() || entry.state !== "pending" || entry.busy || entry.unavailable || !entry.unconfirmed || !entry.retryReady || !entry.retainedAnswer) return false;
        const answer = readHeadlessUserInputAnswer(entry.retainedAnswer, entry.question,
          {target: entry.question.target, now: clock(), deadline: entry.question.expiresAt});
        return answer && answering() ? await send(entry, answer) : false;
      } catch {return false;}
    },
    retire,
  });
}
export type ConnectedQuestionController = ReturnType<typeof createConnectedQuestionController>;
