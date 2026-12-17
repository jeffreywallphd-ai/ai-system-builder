import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {isHeadlessHostIncarnationId, readHeadlessUserInputQuestionPresentation, readHeadlessUserInputReceipt,
  type HeadlessUserInputAnswer, type HeadlessUserInputReceipt} from "../../../contracts/headless";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {normalizeAssistantModelSelection} from "../../../contracts/settings";
import {FRONTIER_ASSISTANT_VERSION as version, FRONTIER_ASSISTANT_WIRE_LIMITS as C, FRONTIER_ASSISTANT_MESSAGES,
  readFrontierAssistantRequest, readFrontierAssistantView, createFrontierAssistantSuccess, createFrontierAssistantFailure,
  type FrontierAssistantRequest, type FrontierAssistantResponse, type FrontierAssistantView, type FrontierAssistantCode,
  readAssistantOwnedTasks, withoutAssistantTaskObservation, type AssistantOwnedTask, type AssistantTaskControl,
  type FrontierAssistantPublicApproval, type FrontierAssistantPublicTurn} from "../../../contracts/frontier-assistant";
import type {InAppAssistantCaller, InAppAssistantPreparedSource, InAppAssistantSourceFactory, InAppAssistantHostPort} from "../../ports/frontier-assistant";

export const IN_APP_ASSISTANT_SESSION_CAPACITY = 8;
const fail = () => new Error("The original assistant source is unavailable.");
const NativePromise = Promise, then = Promise.prototype.then;
const species = Object.getOwnPropertyDescriptor(NativePromise, Symbol.species);
function passive(raw: unknown, keys: readonly string[]) {
  if (types.isProxy(raw)) throw fail(); return readStrictPassiveRecord(raw, keys);
}
/** The inner application must also protect direct private ingress. Adapter
 * guards cannot be imported inward. Only question data uses these small limits. */
function questionData(raw: unknown): unknown {
  let nodes = 0;
  const ancestors = new Set<object>();
  const visit = (v: unknown, depth: number): unknown => {
    if (++nodes > 4096 || depth > 12 || types.isProxy(v)) throw fail();
    if (v === null || typeof v === "boolean") return v;
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.length <= 2048) return v;
    if (!v || typeof v !== "object" || ancestors.has(v)) throw fail();
    ancestors.add(v);
    try {
      const array = Array.isArray(v), prototype = Object.getPrototypeOf(v), keys = Reflect.ownKeys(v);
      if (array ? prototype !== Array.prototype || v.length > 128 || keys.length !== v.length + 1 :
          prototype !== Object.prototype && prototype !== null || keys.length > 128) throw fail();
      const pairs = keys.filter(key => !(array && key === "length")).map(key => {
        if (typeof key !== "string" || ["__proto__", "prototype", "constructor"].includes(key)) throw fail();
        const field = Object.getOwnPropertyDescriptor(v, key);
        if (!field || !("value" in field) || !field.enumerable) throw fail();
        return [key, visit(field.value, depth + 1)] as const;
      });
      return array ? pairs.map((pair, index) => {if (pair[0] !== String(index)) throw fail(); return pair[1];}) : Object.fromEntries(pairs);
    } finally {ancestors.delete(v);}
  };
  return visit(raw, 0);
}
/** Node source ingress rejects nested proxies before any reflection. Contracts
 * stay browser-neutral; only a bounded inert copy reaches their pure reader. */
function originalTasks(raw: unknown): readonly AssistantOwnedTask[] | undefined {
  let nodes = 0, bytes = 0;
  const ancestors = new Set<object>();
  const keys = ["id", "revision", "family", "state", "percent", "sourceStatus", "canStop", "stopState", "settlement", "retry", "review", "plan",
    "verification", "facts", "label", "value", "fingerprint", "step", "progress", "kind", "epoch", "totalEpochs", "batch", "totalBatches", "completedCases", "totalCases"];
  const visit = (value: unknown, depth: number): unknown => {
    if (++nodes > 4096 || depth > 6 || types.isProxy(value)) throw fail();
    if (value === null || typeof value === "boolean" || typeof value === "number") return value;
    if (typeof value === "string") {
      bytes += Buffer.byteLength(value, "utf8");
      if (value.length > 256 || bytes > 128 * 1024) throw fail(); return value;
    }
    if (!value || typeof value !== "object" || ancestors.has(value)) throw fail();
    ancestors.add(value);
    try {
      if (Array.isArray(value)) {
        if (Object.getPrototypeOf(value) !== Array.prototype || value.length > 32 || Reflect.ownKeys(value).length !== value.length + 1) throw fail();
        return Array.from({length: value.length}, (_, index) => {
          const field = Object.getOwnPropertyDescriptor(value, String(index));
          if (!field || !("value" in field) || !field.enumerable) throw fail();
          return visit(field.value, depth + 1);
        });
      }
      const fields = passive(value, keys);
      return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, visit(value, depth + 1)]));
    } finally {ancestors.delete(value);}
  };
  return readAssistantOwnedTasks(visit(raw, 0));
}
function method(source: object, key: string): Function {
  const value = optionalMethod(source, key); if (value) return value; throw fail();
}
function optionalMethod(source: object, key: string): Function | undefined {
  for (let at: object | null = source, depth = 0; at; at = Object.getPrototypeOf(at), depth++) {
    if (depth >= 8 || types.isProxy(at)) throw fail();
    const field = Object.getOwnPropertyDescriptor(at, key);
    if (!field) continue;
    if (!("value" in field) || typeof field.value !== "function" || types.isProxy(field.value)) throw fail();
    return field.value;
  }
}
/** Observe the raw original Promise, boxing fulfilled data before resolution. */
function observed(read: () => unknown): Promise<{ok: true; value: unknown} | {ok: false}> {
  return new NativePromise(resolve => {
    try {
      const pending = read();
      if (!pending || types.isProxy(pending) || !types.isPromise(pending) || Object.getPrototypeOf(pending) !== NativePromise.prototype) return resolve({ok: false});
      const own = Object.getOwnPropertyDescriptor(pending, "constructor"), inherited = Object.getOwnPropertyDescriptor(NativePromise.prototype, "constructor"),
        currentSpecies = Object.getOwnPropertyDescriptor(NativePromise, Symbol.species);
      if (own && (!("value" in own) || own.value !== undefined && own.value !== NativePromise) || !inherited || !("value" in inherited) ||
          inherited.value !== NativePromise || !currentSpecies || currentSpecies.get !== species?.get || currentSpecies.set !== species?.set || currentSpecies.value !== species?.value) return resolve({ok: false});
      Reflect.apply(then, pending, [(value: unknown) => resolve({ok: true, value}), () => resolve({ok: false})]);
      if (Object.getOwnPropertyDescriptor(pending, "then")) resolve({ok: false});
    } catch {resolve({ok: false});}
  });
}
function syncTrue(read: () => unknown) {
  try {const value = read(); if (types.isPromise(value)) void observed(() => value); return value === true;} catch {return false;}
}
const opaque = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 160 && !/[\u0000-\u0020\u007f]/.test(v);
const isCode = (v: unknown): v is FrontierAssistantCode => typeof v === "string" && Object.prototype.hasOwnProperty.call(FRONTIER_ASSISTANT_MESSAGES, v);
const ownerFields = ["key", "hostIncarnationId", "organizationId", "principalId", "workspaceId", "registeredClientId", "isCurrent", "authorize"] as const;
const identityFields = ownerFields.slice(0, 6);
function caller(raw: InAppAssistantCaller) {
  const fields = passive(raw, ownerFields);
  if (Object.keys(fields).length !== ownerFields.length || !fields.key || typeof fields.key !== "object" ||
      !isHeadlessHostIncarnationId(fields.hostIncarnationId) || !isOrganizationId(fields.organizationId) || !isWorkspaceId(fields.workspaceId) ||
      !opaque(fields.principalId) || !opaque(fields.registeredClientId) || typeof fields.isCurrent !== "function" || types.isProxy(fields.isCurrent) ||
      typeof fields.authorize !== "function" || types.isProxy(fields.authorize)) throw fail();
  const fixed = () => {try {const current = passive(raw, ownerFields);
    return Object.keys(current).length === ownerFields.length && ownerFields.every(key => current[key] === fields[key]);} catch {return false;}};
  return {raw, fields, key: fields.key, fixed,
    current: () => fixed() && syncTrue(() => Reflect.apply(fields.isCurrent as Function, raw, [])) && fixed(),
    authorize: (action: FrontierAssistantRequest["payload"]["kind"]) => observed(() => Reflect.apply(fields.authorize as Function, raw, [action]))};
}
type Caller = ReturnType<typeof caller>;
function sameOwner(a: Caller, b: Caller) {return identityFields.every(key => a.fields[key] === b.fields[key]);}
function captureSource(result: unknown) {
  const outer = passive(result, ["kind", "source"]);
  if (Object.keys(outer).length !== 2 || outer.kind !== "prepared" || !outer.source || typeof outer.source !== "object" || types.isProxy(outer.source)) throw fail();
  const source = outer.source as InAppAssistantPreparedSource;
  const selectionField = Object.getOwnPropertyDescriptor(source, "selection");
  if (!selectionField || !("value" in selectionField) || types.isProxy(selectionField.value)) throw fail();
  const selected = normalizeAssistantModelSelection(selectionField.value); if (!selected) throw fail();
  const keys = ["submit", "observeOriginalSettlement", "stop", "isPublicText", "decide"] as const;
  const methods = Object.fromEntries(keys.map(key => [key, method(source, key)])) as Record<typeof keys[number], Function>;
  const native = {readTasks: optionalMethod(source, "readTasks"), controlTask: optionalMethod(source, "controlTask")};
  if (!!native.readTasks !== !!native.controlTask) throw fail();
  const questions = {read: optionalMethod(source, "readQuestion"), submit: optionalMethod(source, "submitQuestion")};
  if (!!questions.read !== !!questions.submit) throw fail();
  const fixed = () => {try {
    const parent = passive(result, ["kind", "source"]), field = Object.getOwnPropertyDescriptor(source, "selection");
    if (Object.keys(parent).length !== 2 || parent.kind !== "prepared" || parent.source !== source || !field || !("value" in field) || field.value !== selectionField.value || types.isProxy(field.value)) return false;
    const now = normalizeAssistantModelSelection(field.value);
    return now?.provider === selected.provider && now.modelId === selected.modelId && keys.every(key => method(source, key) === methods[key]) &&
      optionalMethod(source, "readTasks") === native.readTasks && optionalMethod(source, "controlTask") === native.controlTask &&
      optionalMethod(source, "readQuestion") === questions.read && optionalMethod(source, "submitQuestion") === questions.submit;
  } catch {return false;}};
  return {source, selected: Object.freeze(selected), fixed, methods, native, questions};
}
type Source = ReturnType<typeof captureSource>;
interface Turn {readonly id: string; readonly input: string; value: FrontierAssistantPublicTurn}
interface Entry {
  readonly id: string; readonly owner: Caller; readonly abort: AbortController; readonly turns: Map<string, Turn>;
  source?: Source; phase: FrontierAssistantView["phase"]; revision: number; pending: boolean;
  stopped: boolean; stopCalled: boolean; unbound: boolean; latest?: Turn;
  approval?: FrontierAssistantPublicApproval; finishReview?: () => void; observing: boolean;
  tasks?: readonly AssistantOwnedTask[]; publishedTasks?: readonly AssistantOwnedTask[]; taskPending: boolean;
  question?: FrontierAssistantView["question"]; questionPending: boolean;
}

/** App delivery/correlation only. The original controller, broker, approval
 * owner and physical observers retain every business and runtime authority. */
export function createInAppAssistantService(options: {readonly hostIncarnationId: InAppAssistantCaller["hostIncarnationId"];
  readonly factory: InAppAssistantSourceFactory; readonly issueId: () => string}): InAppAssistantHostPort {
  const host = options.hostIncarnationId, factory = options.factory, prepare = method(factory, "prepare"), issue = method(options, "issueId");
  if (!isHeadlessHostIncarnationId(host)) throw fail();
  const factoryFixed = () => {try {return options.hostIncarnationId === host && options.factory === factory && method(factory, "prepare") === prepare && method(options, "issueId") === issue;} catch {return false;}};
  const entries = new Map<string, Entry>(), byOwner = new Map<object, Entry>(), actions = new Map<object, Caller>();
  const seenSources = new WeakSet<object>();
  let accepting = true, closing = false, observing = false;
  const business = (entry: Entry) => !closing && !entry.unbound && factoryFixed() && entry.owner.current();
  const publishTaskView = (entry: Entry, observedTasks: boolean) => {
    const tasks = observedTasks ? entry.tasks : entry.tasks?.map(withoutAssistantTaskObservation);
    if (JSON.stringify(entry.publishedTasks) !== JSON.stringify(tasks)) {
      entry.publishedTasks = tasks;
      entry.revision++;
    }
  };
  const snapshot = (entry: Entry, receipt?: HeadlessUserInputReceipt): FrontierAssistantView => {
    if (!entry.source) throw fail();
    const value = readFrontierAssistantView({version, hostIncarnationId: host, workspaceId: entry.owner.fields.workspaceId,
      sessionId: entry.id, ...entry.source.selected, revision: entry.revision, phase: entry.phase,
      ...(entry.latest ? {turn: entry.latest.value} : {}), ...(entry.approval ? {approval: entry.approval} : {}),
      ...(entry.publishedTasks ? {tasks: entry.publishedTasks} : {}), ...(entry.question ? {question: entry.question} : {}),
      ...(receipt ? {questionReceipt: receipt} : {})});
    if (!value) throw fail(); return value;
  };
  const uncertain = (entry: Entry) => {
    entry.phase = "unconfirmed"; entry.revision++;
    if (entry.latest) entry.latest.value = Object.freeze({turnId: entry.latest.id, phase: "unconfirmed", code: "assistant.unavailable"});
    entry.question = undefined; entry.approval = undefined; entry.finishReview?.(); entry.finishReview = undefined;
  };
  const stop = (entry: Entry) => {
    const unknown = entry.phase === "unconfirmed";
    entry.stopped = true; entry.abort.abort(); entry.question = undefined; entry.finishReview?.(); entry.finishReview = undefined; entry.approval = undefined;
    if (!entry.stopCalled && entry.source) {
      entry.stopCalled = true;
      try {
        if (!entry.source.fixed()) throw fail();
        const result: unknown = Reflect.apply(entry.source.methods.stop, entry.source.source, []);
        if (types.isPromise(result)) void observed(() => result);
        if (result !== undefined || !entry.source.fixed()) throw fail();
      } catch {entry.unbound = true;}
    }
    if (entry.pending || entry.taskPending || entry.questionPending || entry.unbound || unknown) uncertain(entry);
    else {entry.phase = "closed"; entry.revision++;
      if (entry.latest && entry.latest.value.phase !== "completed") entry.latest.value = Object.freeze({turnId: entry.latest.id, phase: "stopped", code: "assistant.unavailable"});}
  };
  const settled = async (entry: Entry) => {
    if (entry.pending || entry.taskPending || entry.questionPending || entry.unbound || entry.observing || !entry.source) return false;
    entry.observing = true;
    try {
      if (!entry.source.fixed()) throw fail();
      const proof = await observed(() => Reflect.apply(entry.source!.methods.observeOriginalSettlement, entry.source!.source, []));
      if (!proof.ok || typeof proof.value !== "boolean" || !entry.source.fixed()) throw fail();
      return proof.value === true && !entry.pending && !entry.taskPending && !entry.questionPending && !entry.unbound;
    } catch {entry.unbound = true; return false;}
    finally {entry.observing = false;}
  };
  const questionAction = async (entry: Entry, answer?: HeadlessUserInputAnswer): Promise<HeadlessUserInputReceipt | true | undefined> => {
    const source = entry.source, turn = entry.latest, invoke = answer ? source?.questions.submit : source?.questions.read;
    if (!source || !invoke || !turn || entry.stopped || entry.unbound || entry.questionPending || entry.observing || !business(entry) || !source.fixed()) return;
    const owns = (target: HeadlessUserInputAnswer["target"]) => target.hostIncarnationId === host &&
      target.workspaceId === entry.owner.fields.workspaceId && target.clientId === entry.owner.fields.registeredClientId &&
      target.sessionId === entry.id && target.turnId === turn.id;
    if (answer && !owns(answer.target)) return;
    entry.questionPending = true;
    try {
      const active = Object.freeze({signal: entry.abort.signal,
        isCurrent: () => business(entry) && !entry.stopped && entry.latest === turn && source.fixed()});
      const result = await observed(() => Reflect.apply(invoke, source.source, answer ? [answer, active] : [active]));
      if (!result.ok || !source.fixed()) throw fail();
      if (!active.isCurrent()) return;
      const out = passive(result.value, answer ? ["kind", "target", "status"] : ["kind", "question"]);
      if (answer) {
        if (["invalid", "stale", "conflict", "unavailable", "capacity"].includes(out.kind as string) && Object.keys(out).length === 1) return;
        const receipt = readHeadlessUserInputReceipt(questionData(out), answer.target);
        if (!receipt || receipt.status !== (answer.kind === "cancel" ? "cancelled" : "answered") || !active.isCurrent()) throw fail();
        return receipt;
      }
      let question: FrontierAssistantView["question"];
      if (out.kind === "empty" && Object.keys(out).length === 1) question = undefined;
      else if (["unavailable", "capacity"].includes(out.kind as string) && Object.keys(out).length === 1) return;
      else {
        if (!["pending", "answered", "cancelled"].includes(out.kind as string) || Object.keys(out).length !== 2) throw fail();
        const data = readHeadlessUserInputQuestionPresentation(questionData(out.question));
        if (!data || !owns(data.target) || out.kind === "pending" && (!entry.pending || entry.approval ||
            !["queued", "running"].includes(turn.value.phase)) || !active.isCurrent()) throw fail();
        question = Object.freeze({state: out.kind as "pending" | "answered" | "cancelled", question: data});
      }
      if (JSON.stringify(entry.question) !== JSON.stringify(question)) {entry.question = question; entry.revision++;}
      if (question?.state === "pending") entry.phase = "input-required";
      else if (entry.phase === "input-required") entry.phase = "running";
      return true;
    } catch {entry.unbound = true; uncertain(entry); return;}
    finally {entry.questionPending = false;}
  };
  const taskAction = async (entry: Entry, selected?: AssistantTaskControl): Promise<"observed" | "not-dispatched" | "unconfirmed"> => {
    const source = entry.source, invoke = selected ? source?.native.controlTask : source?.native.readTasks;
    if (!source || !invoke || entry.taskPending || entry.observing || entry.unbound || !business(entry) || !source.fixed()) return "not-dispatched";
    if (selected) {
      const task = entry.tasks?.find(task => task.id === selected.taskId);
      if (!task || task.revision !== selected.expectedTaskRevision || selected.action === "stop" && !task.canStop) return "not-dispatched";
    }
    entry.taskPending = true;
    try {
      // A fresh same-owner control lifetime. The stopped provider signal cannot
      // authorize or erase an original native task, nor fence its proper Stop.
      const active = Object.freeze({signal: new AbortController().signal,
        isCurrent: () => business(entry) && !entry.unbound && source.fixed()});
      const result = await observed(() => Reflect.apply(invoke, source.source, selected ? [selected, active] : [active]));
      if (!result.ok || !source.fixed()) {entry.unbound = true; throw fail();}
      if (!active.isCurrent()) return "unconfirmed";
      const out = passive(result.value, ["kind", "tasks"]);
      if ((out.kind === "not-dispatched" || out.kind === "unconfirmed") && Object.keys(out).length === 1) return out.kind;
      if (out.kind !== "observed" || Object.keys(out).length !== 2 || types.isProxy(out.tasks)) throw fail();
      const tasks = originalTasks(out.tasks);
      if (!tasks || selected && !tasks.some(task => task.id === selected.taskId && task.revision >= selected.expectedTaskRevision)) throw fail();
      entry.tasks = Object.freeze(tasks.map(task => task.sourceStatus === "current" && (!selected || task.id === selected.taskId)
        ? task : withoutAssistantTaskObservation(task)));
      return "observed";
    } catch {entry.unbound = true; return "unconfirmed";}
    finally {entry.taskPending = false;}
  };
  const review = (entry: Entry, raw: unknown, turnId: string): Promise<void> => {
    try {
      if (!entry.source?.fixed() || !entry.pending || !entry.latest || entry.latest.id !== turnId || entry.stopped || entry.unbound || !business(entry) || entry.approval || entry.question?.state === "pending") throw fail();
      const row = passive(raw, ["fingerprint", "revision", "step", "inputKind", "inputBytes", "permissions"]);
      const permissions = passive(row.permissions, ["provider", "modelId", "workspaceId", "messages", "toolNames", "maximumProviderCalls", "maximumAllocatedOutputTokens", "maximumInputBytes", "maximumTurnDurationMs", "expiresAt"]);
      if (types.isProxy(permissions.toolNames)) throw fail();
      const copied = readFrontierAssistantView({...snapshot(entry), phase: "approval-required", approval: {...row, permissions}});
      if (!copied?.approval || !business(entry) || !entry.source.fixed()) throw fail();
      entry.approval = copied.approval; entry.phase = "approval-required"; entry.revision++;
      return new NativePromise<void>(resolve => {entry.finishReview = resolve;});
    } catch {entry.unbound = true; uncertain(entry); return NativePromise.reject(fail());}
  };
  const run = async (entry: Entry, turn: Turn) => {
    const source = entry.source!; entry.pending = true; turn.value = Object.freeze({turnId: turn.id, phase: "running"});
    try {
      if (!business(entry) || !source.fixed() || entry.stopped) throw fail();
      const result = await observed(() => Reflect.apply(source.methods.submit, source.source,
        [Object.freeze({turnId: turn.id, text: turn.input}), Object.freeze({signal: entry.abort.signal, isCurrent: () => business(entry) && !entry.stopped && source.fixed()})]));
      if (!result.ok || !source.fixed()) {entry.unbound = true; throw fail();}
      const out = passive(result.value, ["kind", "text", "code"]);
      if (entry.stopped || !business(entry)) throw fail();
      if (out.kind === "message" && Object.keys(out).length === 2 && typeof out.text === "string" && out.text.length <= C.textBytes &&
          new TextEncoder().encode(out.text).length <= C.textBytes) {
        if (!syncTrue(() => Reflect.apply(source.methods.isPublicText, source.source, [out.text])) || !source.fixed() || !business(entry)) throw fail();
        turn.value = Object.freeze({turnId: turn.id, phase: "completed", text: out.text}); entry.phase = "idle";
      } else if (Object.keys(out).length === 2 && isCode(out.code) && (out.kind === "failed" || out.kind === "not-dispatched" || out.kind === "unconfirmed")) {
        turn.value = Object.freeze({turnId: turn.id, phase: out.kind === "unconfirmed" ? "unconfirmed" : "failed", code: out.code});
        entry.phase = out.kind === "unconfirmed" ? "unconfirmed" : "closed";
      } else throw fail();
      entry.revision++;
    } catch {uncertain(entry);}
    finally {entry.pending = false; if (entry.question?.state === "pending") entry.question = undefined;
      entry.approval = undefined; entry.finishReview?.(); entry.finishReview = undefined;}
  };
  return Object.freeze({
    async execute(raw: FrontierAssistantRequest, rawCaller: InAppAssistantCaller): Promise<FrontierAssistantResponse> {
      let request: FrontierAssistantRequest | undefined, owner: Caller | undefined;
      try {
        if (types.isProxy(raw)) return createFrontierAssistantFailure("assistant.invalid-request");
        const rawPayload = raw && typeof raw === "object" ? Object.getOwnPropertyDescriptor(raw, "payload") : undefined;
        if (rawPayload && "value" in rawPayload && rawPayload.value && typeof rawPayload.value === "object") {
          if (types.isProxy(rawPayload.value)) return createFrontierAssistantFailure("assistant.invalid-request");
          const answer = Object.getOwnPropertyDescriptor(rawPayload.value, "answer");
          if (answer && "value" in answer) questionData(answer.value);
        }
        request = readFrontierAssistantRequest(raw); if (!request) return createFrontierAssistantFailure("assistant.invalid-request");
        owner = caller(rawCaller);
        if (owner.fields.hostIncarnationId !== host || owner.fields.workspaceId !== request.payload.workspaceId) return createFrontierAssistantFailure("assistant.unavailable", request);
        if (actions.has(owner.key)) return createFrontierAssistantFailure(sameOwner(actions.get(owner.key)!, owner) ? "assistant.busy" : "assistant.unavailable", request);
        actions.set(owner.key, owner);
        const current = () => owner!.current() && factoryFixed();
        if (!current() || !accepting && !["read", "stop", "task"].includes(request.payload.kind)) return createFrontierAssistantFailure("assistant.unavailable", request);
        const allowed = await owner.authorize(request.payload.kind);
        if (!allowed.ok || allowed.value !== true || !current()) return createFrontierAssistantFailure("assistant.unavailable", request);
        const input = request.payload;
        let questionReceipt: HeadlessUserInputReceipt | undefined;
        let entry = input.kind === "open" ? byOwner.get(owner.key) : entries.get(input.sessionId);
        if (entry && (!sameOwner(entry.owner, owner) || !entry.owner.current())) return createFrontierAssistantFailure("assistant.unavailable", request);
        if (input.kind === "open") {
          if (entry?.stopped && await settled(entry)) {entries.delete(entry.id); byOwner.delete(owner.key); entry = undefined;}
          if (!current() || !accepting) return createFrontierAssistantFailure("assistant.unavailable", request);
          if (!entry) {
            if (entries.size >= IN_APP_ASSISTANT_SESSION_CAPACITY) return createFrontierAssistantFailure("assistant.limit", request);
            const id: unknown = Reflect.apply(issue, options, []); if (!isHeadlessHostIncarnationId(id) || entries.has(id)) throw fail();
            entry = {id, owner, abort: new AbortController(), turns: new Map(), phase: "idle", revision: 1, pending: true,
              stopped: false, stopCalled: false, unbound: false, observing: false, taskPending: false, questionPending: false};
            entries.set(id, entry); byOwner.set(owner.key, entry);
            const original = entry;
            const prepared = await observed(() => Reflect.apply(prepare, factory, [owner!.raw, Object.freeze({sessionId: original.id, signal: original.abort.signal,
              isCurrent: () => accepting && !original.stopped && business(original), onApproval: (view: FrontierAssistantPublicApproval, id: string) => review(original, view, id)})]));
            original.pending = false;
            if (!prepared.ok) {original.unbound = true; uncertain(original); throw fail();}
            const outcome = passive(prepared.value, ["kind", "source", "code"]);
            if (outcome.kind === "not-dispatched" && Object.keys(outcome).length === 2 && isCode(outcome.code)) {
              entries.delete(id); byOwner.delete(owner.key);
              return createFrontierAssistantFailure(current() && accepting ? outcome.code : "assistant.unavailable", request);
            }
            try {
              const source = captureSource(prepared.value);
              // A cached capability cannot become a new owner's session. Do
              // not adopt or Stop that other original source on refusal.
              if (seenSources.has(source.source)) throw fail();
              seenSources.add(source.source); original.source = source;
            } catch {original.unbound = true; uncertain(original); throw fail();}
            if (!current() || !accepting || original.stopped || original.unbound) {stop(original); throw fail();}
          }
        } else {
          if (!entry?.source || entry.unbound || !entry.source.fixed()) return createFrontierAssistantFailure("assistant.unavailable", request);
          if (input.kind === "answer-question") {
            const receipt = await questionAction(entry, input.answer);
            if (!receipt || receipt === true) return createFrontierAssistantFailure("assistant.unavailable", request);
            questionReceipt = receipt;
            if (await questionAction(entry) !== true) return createFrontierAssistantFailure("assistant.unavailable", request);
          } else if (input.kind === "task") {
            if (await taskAction(entry, input.control) !== "observed") return createFrontierAssistantFailure("assistant.unavailable", request);
          } else if (input.kind === "read") {
            if (entry.source.native.readTasks && await taskAction(entry) !== "observed") return createFrontierAssistantFailure("assistant.unavailable", request);
            if (!entry.stopped && entry.latest && entry.source.questions.read && await questionAction(entry) !== true)
              return createFrontierAssistantFailure("assistant.unavailable", request);
          } else if (input.kind === "submit") {
            const duplicate = entry.turns.get(input.turnId);
            if (duplicate) {
              if (duplicate.input !== input.text || entry.latest !== duplicate) return createFrontierAssistantFailure("assistant.invalid-request", request);
            } else {
              if (entry.stopped || entry.phase !== "idle" || entry.pending || entry.questionPending) return createFrontierAssistantFailure("assistant.busy", request);
              if (entry.turns.size >= C.providerCalls) return createFrontierAssistantFailure("assistant.limit", request);
              const turn: Turn = {id: input.turnId, input: input.text, value: Object.freeze({turnId: input.turnId, phase: "queued"})};
              entry.latest = turn; entry.turns.set(turn.id, turn); entry.question = undefined; entry.phase = "running"; entry.revision++;
              void run(entry, turn);
            }
          } else if (input.kind === "stop") stop(entry);
          else if (input.kind === "decide") {
            if (!entry.approval || entry.approval.fingerprint !== input.fingerprint || entry.approval.revision !== input.expectedRevision || entry.stopped) return createFrontierAssistantFailure("assistant.unavailable", request);
            const source = entry.source;
            const decision = await observed(() => Reflect.apply(source.methods.decide, source.source,
              [Object.freeze({fingerprint: input.fingerprint, expectedRevision: input.expectedRevision, decision: input.decision}), () => current() && business(entry!) && source.fixed()]));
            if (!decision.ok || !source.fixed()) {entry.unbound = true; uncertain(entry); throw fail();}
            const result = passive(decision.value, ["kind"]);
            if (Object.keys(result).length !== 1 || !["decided", "not-dispatched", "unconfirmed"].includes(result.kind as string)) {entry.unbound = true; uncertain(entry); throw fail();}
            if (result.kind !== "decided") return createFrontierAssistantFailure("assistant.unavailable", request);
            entry.approval = undefined; entry.phase = "running"; entry.revision++; entry.finishReview?.(); entry.finishReview = undefined;
          }
        }
        if (!entry?.source || !current() || !entry.owner.current() || !entry.source.fixed()) return createFrontierAssistantFailure("assistant.unavailable", request);
        publishTaskView(entry, input.kind === "read" || input.kind === "task");
        return createFrontierAssistantSuccess(request, snapshot(entry, questionReceipt));
      } catch {return createFrontierAssistantFailure("assistant.unavailable", request);}
      finally {if (owner && actions.get(owner.key) === owner) actions.delete(owner.key);}
    },
    stopAdmission() {accepting = false;},
    close() {accepting = false; closing = true; for (const entry of entries.values()) stop(entry);},
    async observeOriginalSettlement() {
      if (observing || actions.size) return false; observing = true;
      try {for (const entry of entries.values()) if (!await settled(entry)) return false; return !actions.size;}
      finally {observing = false;}
    },
  });
}
