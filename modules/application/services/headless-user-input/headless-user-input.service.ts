import {copyOriginalHeadlessUserInputData} from "./headless-user-input-data";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {isHeadlessHostIncarnationId, HEADLESS_USER_INPUT_VERSION, HEADLESS_MAX_BUILD_PLAN_STEPS,
  readHeadlessUserInputQuestion, readHeadlessUserInputAnswer, type HeadlessUserInputTarget,
  type HeadlessUserInputQuestion, type HeadlessUserInputAnswer} from "../../../contracts/headless";
import type {HeadlessUserInputOwner, HeadlessUserInputPort, HeadlessUserInputTurnPort,
  HeadlessPendingQuestionOutcome, HeadlessUserInputAcknowledgement, HeadlessUserInputSubmissionOutcome,
  HeadlessUserInputAnswerOutcome} from "../../ports/headless-user-input";

/** Same bounded private-session class as the original in-app document owner. */
export const HEADLESS_USER_INPUT_OWNER_CAPACITY = 8;
/** Bounded volatile replies only; this grants no larger runtime/call budget. */
export const HEADLESS_USER_INPUT_REPLY_CAPACITY = 32;
const unavailable = Object.freeze({kind: "unavailable"} as const), empty = Object.freeze({kind: "empty"} as const);
const invalid = (): never => {throw new Error("The original question owner is unavailable.");};
const integer = (v: unknown, min = 0): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= min;
const opaque = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 160 && !/[\u0000-\u0020\u007f]/.test(v);
function passive(raw: unknown, keys: readonly string[]) {
  if (types.isProxy(raw)) return invalid();
  return readStrictPassiveRecord(raw, keys);
}
function proposal(raw: unknown) {
  return readStrictPassiveRecord(copyOriginalHeadlessUserInputData(raw), ["kind", "purpose", "title", "explanation", "fields", "reference"]);
}
const targetKeys = ["hostIncarnationId", "workspaceId", "clientId", "sessionId", "turnId", "requestId", "revision", "plan"];
function selector(raw: unknown) {
  const value = passive(raw, targetKeys);
  if (!isHeadlessHostIncarnationId(value.requestId) || !integer(value.revision, 1)) return invalid();
  return value as Record<string, unknown> & {requestId: string; revision: number};
}
const targetKey = (target: {requestId: string; revision: number}) => `${target.requestId}:${target.revision}`;
const ownerKeys = ["key", "hostIncarnationId", "organizationId", "principalId", "workspaceId", "registeredClientId",
  "sessionId", "turnId", "plan", "deadline", "isCurrent"];
function capture(raw: HeadlessUserInputOwner) {
  const f = passive(raw, ownerKeys);
  if (!f.key || typeof f.key !== "object" || types.isProxy(f.key) || !isHeadlessHostIncarnationId(f.hostIncarnationId) ||
      !isOrganizationId(f.organizationId) || !opaque(f.principalId) || !isWorkspaceId(f.workspaceId) ||
      !isHeadlessHostIncarnationId(f.registeredClientId) || !isHeadlessHostIncarnationId(f.sessionId) ||
      !isHeadlessHostIncarnationId(f.turnId) || !integer(f.deadline, 1) || typeof f.isCurrent !== "function" || types.isProxy(f.isCurrent)) return invalid();
  let plan: HeadlessUserInputTarget["plan"];
  if (Object.prototype.hasOwnProperty.call(f, "plan")) {
    const p = passive(f.plan, ["fingerprint", "revision", "step"]);
    if (typeof p.fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(p.fingerprint) || !integer(p.revision, 1) ||
        !integer(p.step, 1) || p.step > HEADLESS_MAX_BUILD_PLAN_STEPS) return invalid();
    plan = Object.freeze({fingerprint: p.fingerprint, revision: p.revision, step: p.step});
  }
  const base = Object.freeze({hostIncarnationId: f.hostIncarnationId, workspaceId: f.workspaceId,
    clientId: f.registeredClientId, sessionId: f.sessionId, turnId: f.turnId, ...(plan ? {plan} : {})});
  const fixed = () => {
    try {
      const now = passive(raw, ownerKeys);
      if (Object.keys(now).length !== Object.keys(f).length || !Object.keys(f).every(k => now[k] === f[k])) return false;
      if (plan) {
        const p = passive(f.plan, ["fingerprint", "revision", "step"]);
        if (Object.keys(p).length !== 3 || p.fingerprint !== plan.fingerprint || p.revision !== plan.revision || p.step !== plan.step) return false;
      }
      return true;
    } catch {return false;}
  };
  return {raw, key: f.key, organizationId: f.organizationId, principalId: f.principalId, deadline: f.deadline, base, fixed,
    current: () => {try {return fixed() && Reflect.apply(f.isCurrent as Function, raw, []) === true && fixed();} catch {return false;}}};
}
type CapturedOwner = ReturnType<typeof capture>;
type Reply = {question: HeadlessUserInputQuestion; answer: HeadlessUserInputAnswer;
  fingerprint: string; acknowledgement: HeadlessUserInputAcknowledgement};
type Observer = {readonly listener: () => void; active: boolean; queued: boolean};
type Slot = {owner: CapturedOwner; retired: boolean; revision: number; question?: HeadlessUserInputQuestion;
  replies: Map<string, Reply>; port: HeadlessUserInputTurnPort; observer?: Observer};

/** No provider, storage, timer, host registration or approval implementation. */
export function createHeadlessUserInputService(options: {readonly now: () => number; readonly issueId: () => string}): HeadlessUserInputPort {
  const dependencies = passive(options, ["now", "issueId"]);
  if (typeof dependencies.now !== "function" || types.isProxy(dependencies.now) ||
      typeof dependencies.issueId !== "function" || types.isProxy(dependencies.issueId)) return invalid();
  const slots = new Map<object, Slot>(), retired = new WeakSet<object>();
  let accepting = true, busy = false, epoch = 0, lastNow = 0;
  const fixed = () => {
    try {const current = passive(options, ["now", "issueId"]);
      return current.now === dependencies.now && current.issueId === dependencies.issueId && Object.keys(current).length === 2;
    } catch {return false;}
  };
  const clock = () => {
    if (!fixed()) return;
    try {const value: unknown = Reflect.apply(dependencies.now as Function, options, []);
      if (!integer(value, lastNow) || !fixed()) return;
      lastNow = value; return value;
    } catch {return;}
  };
  function remove(slot: Slot) {
    const observer = slot.observer; slot.observer = undefined;
    slot.question = undefined; slot.replies.clear(); slot.retired = true; retired.add(slot.owner.key);
    if (slots.get(slot.owner.key) === slot) slots.delete(slot.owner.key);
    epoch++; notify(observer);
  }
  function notify(observer: Observer | undefined) {
    if (!observer?.active || observer.queued) return;
    observer.queued = true;
    try {queueMicrotask(() => {
      observer.queued = false;
      if (!observer.active) return;
      try {
        const returned: unknown = Reflect.apply(observer.listener, undefined, []);
        if (returned !== undefined) observer.active = false;
        if (types.isPromise(returned)) void Promise.prototype.then.call(returned, undefined, () => {});
      } catch {observer.active = false;}
    });} catch {observer.queued = false; observer.active = false;}
  }
  function observeChanges(slot: Slot, listener: () => void): (() => void) | undefined {
    if (busy || typeof listener !== "function" || types.isProxy(listener) || types.isAsyncFunction(listener)) return;
    busy = true;
    try {
      if (current(slot, epoch) === undefined || slot.observer?.active) return;
      const observer: Observer = {listener, active: true, queued: false}; slot.observer = observer;
      return () => {observer.active = false; if (slot.observer === observer) slot.observer = undefined;};
    } catch {return;} finally {busy = false;}
  }
  function current(slot: Slot, generation: number) {
    if (!accepting || slot.retired || slots.get(slot.owner.key) !== slot || !fixed() || !slot.owner.current()) return;
    const now = clock();
    return now !== undefined && now < slot.owner.deadline && slot.owner.current() && generation === epoch && accepting &&
      slots.get(slot.owner.key) === slot && slot.owner.fixed() && fixed() ? now : undefined;
  }
  function operate(slot: Slot, input?: {readonly proposal: unknown}): HeadlessPendingQuestionOutcome {
    if (busy) return unavailable;
    busy = true;
    try {
      const generation = epoch;
      let now = current(slot, generation);
      if (now === undefined) {remove(slot); return unavailable;}
      if (input) {
        if (slot.replies.size >= HEADLESS_USER_INPUT_REPLY_CAPACITY) return Object.freeze({kind: "capacity"});
        const fields = proposal(input.proposal);
        const requestId: unknown = Reflect.apply(dependencies.issueId as Function, options, []);
        if (!isHeadlessHostIncarnationId(requestId) || slot.question?.target.requestId === requestId ||
            [...slots.values()].some(other => other !== slot && other.question?.target.requestId === requestId) ||
            slot.revision >= Number.MAX_SAFE_INTEGER) return unavailable;
        now = current(slot, generation); if (now === undefined) return unavailable;
        const target = Object.freeze({...slot.owner.base, requestId, revision: slot.revision + 1});
        const question = readHeadlessUserInputQuestion({version: HEADLESS_USER_INPUT_VERSION, target,
          expiresAt: slot.owner.deadline, ...fields}, {target, now, deadline: slot.owner.deadline});
        if (!question || current(slot, generation) === undefined) return unavailable;
        slot.question = question; slot.revision++; epoch++; notify(slot.observer);
      }
      if (!slot.question) return empty;
      const generationNow = epoch;
      now = current(slot, generationNow); if (now === undefined) return unavailable;
      const question = readHeadlessUserInputQuestion(slot.question,
        {target: slot.question.target, now, deadline: slot.owner.deadline});
      const recorded = slot.replies.get(targetKey(slot.question.target));
      return question && current(slot, generationNow) !== undefined ? Object.freeze({
        kind: recorded?.acknowledgement.status ?? "pending", question}) : unavailable;
    } catch {return unavailable;}
    finally {busy = false;}
  }
  function submit(slot: Slot, raw: unknown): HeadlessUserInputSubmissionOutcome {
    if (busy) return unavailable;
    busy = true;
    try {
      const generation = epoch, now = current(slot, generation);
      if (now === undefined) {remove(slot); return unavailable;}
      const wire = passive(copyOriginalHeadlessUserInputData(raw), ["version", "target", "kind", "values"]);
      const target = selector(wire.target), key = targetKey(target), previous = slot.replies.get(key);
      const question = previous?.question ?? (slot.question && targetKey(slot.question.target) === key ? slot.question : undefined);
      if (!question) return Object.freeze({kind: "stale"});
      const answer = readHeadlessUserInputAnswer(wire, question, {target: question.target, now, deadline: slot.owner.deadline});
      if (!answer) return Object.freeze({kind: "invalid"});
      const fingerprint = JSON.stringify(answer);
      if (current(slot, generation) === undefined) return unavailable;
      if (previous) return previous.fingerprint === fingerprint ? Object.freeze({...previous.acknowledgement, kind: "replayed"}) :
        Object.freeze({kind: "conflict"});
      if (slot.replies.size >= HEADLESS_USER_INPUT_REPLY_CAPACITY) return Object.freeze({kind: "capacity"});
      const acknowledgement = Object.freeze({kind: "recorded", target: answer.target,
        status: answer.kind === "answer" ? "answered" : "cancelled"} as const);
      slot.replies.set(key, {question, answer, fingerprint, acknowledgement}); epoch++; notify(slot.observer);
      return current(slot, epoch) !== undefined ? acknowledgement : unavailable;
    } catch {return Object.freeze({kind: "invalid"});}
    finally {busy = false;}
  }
  function readAnswer(slot: Slot, raw: unknown): HeadlessUserInputAnswerOutcome {
    if (busy) return unavailable;
    busy = true;
    try {
      const generation = epoch, now = current(slot, generation);
      if (now === undefined) {remove(slot); return unavailable;}
      const target = selector(copyOriginalHeadlessUserInputData(raw)), key = targetKey(target), recorded = slot.replies.get(key);
      const question = recorded?.question ?? (slot.question && targetKey(slot.question.target) === key ? slot.question : undefined);
      if (!question || !readHeadlessUserInputQuestion({...question, target}, {target: question.target, now, deadline: slot.owner.deadline})) return unavailable;
      if (!recorded) return current(slot, generation) !== undefined ? Object.freeze({kind: "pending"}) : unavailable;
      const answer = readHeadlessUserInputAnswer(recorded.answer, question, {target: question.target, now, deadline: slot.owner.deadline});
      return answer && current(slot, generation) !== undefined ? Object.freeze({kind: "resolved", answer}) : unavailable;
    } catch {return unavailable;}
    finally {busy = false;}
  }
  return Object.freeze({
    bind(raw: HeadlessUserInputOwner) {
      if (!accepting || busy || !fixed()) return;
      busy = true;
      try {
        const generation = epoch, owner = capture(raw), now = clock();
        if (now === undefined || now >= owner.deadline || !owner.current() || generation !== epoch || !accepting || !fixed()) return;
        if (retired.has(owner.key)) return;
        const previous = slots.get(owner.key);
        if (previous) return previous.owner.raw === raw && current(previous, epoch) !== undefined ? previous.port : undefined;
        for (const slot of slots.values()) {
          if (current(slot, epoch) === undefined) remove(slot);
          if (!accepting || !owner.current() || !fixed()) return;
        }
        if ([...slots.values()].some(slot => slot.owner.organizationId === owner.organizationId &&
            slot.owner.principalId === owner.principalId && slot.owner.base.hostIncarnationId === owner.base.hostIncarnationId &&
            slot.owner.base.workspaceId === owner.base.workspaceId && slot.owner.base.clientId === owner.base.clientId &&
            slot.owner.base.sessionId === owner.base.sessionId && slot.owner.base.turnId === owner.base.turnId)) return;
        if (slots.size >= HEADLESS_USER_INPUT_OWNER_CAPACITY || !owner.fixed() || !owner.current() || !accepting || !fixed()) return;
        const beforePublish = epoch, latest = clock();
        if (latest === undefined || latest >= owner.deadline || !owner.current() || beforePublish !== epoch ||
            !accepting || !owner.fixed() || !fixed()) return;
        const slot: Slot = {owner, retired: false, revision: 0, replies: new Map(), port: undefined!};
        slot.port = Object.freeze({publish: (value: unknown) => operate(slot, {proposal: value}), read: () => operate(slot),
          submit: (value: unknown) => submit(slot, value), readAnswer: (value: unknown) => readAnswer(slot, value),
          observeChanges: (listener: () => void) => observeChanges(slot, listener),
          withdraw: () => {if (!slot.retired) remove(slot);}});
        slots.set(owner.key, slot); epoch++; return slot.port;
      } catch {return;}
      finally {busy = false;}
    },
    close() {if (!accepting) return; accepting = false; for (const slot of slots.values()) remove(slot); epoch++;},
  });
}
