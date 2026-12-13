import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {readHeadlessUserInputQuestion, readHeadlessUserInputQuestionPresentation, readHeadlessUserInputAnswer,
  type HeadlessUserInputQuestion, type HeadlessUserInputTarget} from "../../../contracts/headless";
import type {HeadlessToolCallContext} from "../../ports/headless-tools";
import type {HeadlessUserInputTurnPort, HeadlessUserInputAnswerOutcome} from "../../ports/headless-user-input";
import {ASSISTANT_LOOP_CEILINGS} from "../frontier-assistant/bounded-frontier-assistant.service";
import {copyOriginalHeadlessUserInputData as copy} from "./headless-user-input-data";

const unavailable = Object.freeze({kind: "unavailable"} as const);
const keys = ["publish", "read", "submit", "readAnswer", "withdraw", "observeChanges"];
const aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")!.get!;
const add = EventTarget.prototype.addEventListener, remove = EventTarget.prototype.removeEventListener;
const startTimer = setTimeout, stopTimer = clearTimeout;
function record(value: unknown, fields: readonly string[]) {
  if (types.isProxy(value)) throw Error("The original input wait is unavailable.");
  return readStrictPassiveRecord(value, fields);
}
/** Actual local wait cleanup only. This cannot certify a provider, worker,
 * earlier task, original lease or any other invocation's physical completion. */
export interface OriginalHeadlessUserInputWait {
  readonly result: Promise<HeadlessUserInputAnswerOutcome>;
  isSettled(): boolean;
}

/** One event-driven wait on the original owner; no polling, provider or new
 * admission. The host supplies the original deadline and actual call signal. */
export function createOriginalHeadlessUserInputWait(options: {
  readonly turn: HeadlessUserInputTurnPort; readonly target: HeadlessUserInputTarget;
  readonly deadline: number; readonly now: () => number; readonly control: HeadlessToolCallContext;
}): OriginalHeadlessUserInputWait {
  let finished = false, cleaned = true;
  const result = new Promise<HeadlessUserInputAnswerOutcome>(resolve => {
    let timer: ReturnType<typeof setTimeout> | undefined, dispose: (() => void) | undefined;
    let signal: AbortSignal | undefined, attached = false, registering = false, changedInline = false;
    let config: Record<string, unknown>, owner: Record<string, unknown>, control: Record<string, unknown>;
    let question: HeadlessUserInputQuestion | undefined, lastNow = 0;
    const synchronous = (value: unknown) => {
      if (types.isPromise(value)) {
        cleaned = false;
        try {void Promise.prototype.then.call(value, undefined, () => {});} catch { /* Unsupported source remains unconfirmed. */ }
        throw Error("The original input source is asynchronous.");
      }
      return value;
    };
    const onAbort = () => finish(unavailable);
    function finish(outcome: HeadlessUserInputAnswerOutcome) {
      if (finished) return;
      finished = true;
      try {if (timer !== undefined) stopTimer(timer);} catch {cleaned = false;}
      try {if (attached && signal) Reflect.apply(remove, signal, ["abort", onAbort]);} catch {cleaned = false;}
      try {if (dispose && synchronous(Reflect.apply(dispose, undefined, [])) !== undefined) cleaned = false;} catch {cleaned = false;}
      timer = undefined; dispose = undefined; attached = false;
      resolve(cleaned ? outcome : unavailable);
    }
    const fixed = () => {
      const latest = record(options, ["turn", "target", "deadline", "now", "control"]);
      const latestOwner = record(config.turn, keys), latestControl = record(config.control, ["signal", "isCurrent"]);
      return Object.keys(latest).length === 5 && Object.entries(config).every(([key, value]) => latest[key] === value) &&
        Object.keys(latestOwner).length === Object.keys(owner).length && Object.entries(owner).every(([key, value]) => latestOwner[key] === value) &&
        Object.keys(latestControl).length === 2 && latestControl.signal === control.signal && latestControl.isCurrent === control.isCurrent;
    };
    const current = () => {
      if (finished || !fixed() || aborted.call(signal)) return false;
      const value = synchronous(Reflect.apply(control.isCurrent as Function, config.control, []));
      return value === true && fixed() && !aborted.call(signal);
    };
    const clock = () => {
      const value = synchronous(Reflect.apply(config.now as Function, options, []));
      if (!Number.isSafeInteger(value) || (value as number) < lastNow || !fixed()) throw Error("The original input clock is unavailable.");
      lastNow = value as number; return lastNow;
    };
    const readQuestion = (now: number) => {
      const state = record(copy(synchronous(Reflect.apply(owner.read as Function, config.turn, []))), ["kind", "question"]);
      if (Object.keys(state).length !== 2 || !["pending", "answered", "cancelled"].includes(state.kind as string)) return;
      const original = readHeadlessUserInputQuestionPresentation(state.question);
      if (!original || original.expiresAt !== config.deadline) return;
      const exact = readHeadlessUserInputQuestion({...original, target: copy(config.target)}, {target: original.target, now, deadline: config.deadline as number});
      return exact && (!question || JSON.stringify(exact) === JSON.stringify(question)) ? {question: exact, state: state.kind} : undefined;
    };
    const check = () => {
      if (finished) return;
      if (registering) {changedInline = true; return;}
      try {
        if (!current()) return finish(unavailable);
        const now = clock(), state = readQuestion(now);
        if (!state || !current()) return finish(unavailable);
        question ??= state.question;
        const response = record(copy(synchronous(Reflect.apply(owner.readAnswer as Function, config.turn, [question.target]))), ["kind", "answer"]);
        if (!current()) return finish(unavailable);
        if (response.kind === "pending" && Object.keys(response).length === 1 && state.state === "pending") return;
        const end = clock(), latest = readQuestion(end);
        const answer = response.kind === "resolved" && Object.keys(response).length === 2 && latest ?
          readHeadlessUserInputAnswer(response.answer, question, {target: question.target, now: end, deadline: config.deadline as number}) : undefined;
        if (!answer || latest?.state !== (answer.kind === "answer" ? "answered" : "cancelled") || !current()) return finish(unavailable);
        finish(Object.freeze({kind: "resolved", answer}));
      } catch {finish(unavailable);}
    };
    try {
      config = record(options, ["turn", "target", "deadline", "now", "control"]);
      owner = record(config.turn, keys); control = record(config.control, ["signal", "isCurrent"]);
      if (Object.keys(config).length !== 5 || Object.keys(control).length !== 2 ||
          [config.now, control.isCurrent, owner.read, owner.readAnswer, owner.observeChanges].some(value =>
            typeof value !== "function" || types.isProxy(value) || types.isAsyncFunction(value)) ||
          !Number.isSafeInteger(config.deadline)) return finish(unavailable);
      signal = control.signal as AbortSignal;
      const remaining = (config.deadline as number) - clock();
      if (remaining <= 0 || remaining > ASSISTANT_LOOP_CEILINGS.turnMs) return finish(unavailable);
      check(); if (finished) return;
      registering = true;
      let subscription: unknown;
      try {subscription = synchronous(Reflect.apply(owner.observeChanges as Function, config.turn, [check]));}
      catch {cleaned = false; throw Error("The original observer acknowledgement is unknown.");}
      finally {registering = false;}
      // Once registration was entered, a missing acknowledgement cannot prove
      // that no observer was installed. Do not turn uncertainty into cleanup.
      if (subscription === undefined) {cleaned = false; return finish(unavailable);}
      if (typeof subscription !== "function" || types.isProxy(subscription) || types.isAsyncFunction(subscription)) {
        cleaned = false; return finish(unavailable);
      }
      dispose = subscription as () => void;
      if (changedInline) return finish(unavailable);
      Reflect.apply(add, signal, ["abort", onAbort, {once: true}]); attached = true;
      const left = (config.deadline as number) - clock();
      if (left <= 0 || left > remaining || !current()) return finish(unavailable);
      timer = startTimer(() => finish(unavailable), left);
      check();
    } catch {finish(unavailable);}
  });
  return Object.freeze({result, isSettled: () => finished && cleaned});
}
