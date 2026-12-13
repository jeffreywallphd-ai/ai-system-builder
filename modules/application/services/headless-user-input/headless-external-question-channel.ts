import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_EXTERNAL_QUESTION_RECORDS as capacity,
  HEADLESS_EXTERNAL_USER_INPUT_OPERATION as operation, isHeadlessHostIncarnationId,
  readHeadlessAppUserInputRequest, readHeadlessAppUserInputResult, readHeadlessExternalUserInputRequest,
  readHeadlessExternalUserInputResult, readHeadlessUserInputAnswer, readHeadlessUserInputQuestion,
  readHeadlessUserInputQuestionPresentation, type HeadlessHostIncarnationId, type HeadlessAppUserInputResult,
  type HeadlessExternalInputTemplateId, type HeadlessExternalUserInputRequest, type HeadlessExternalUserInputResult,
  type HeadlessExternalUserInputValue, type HeadlessUserInputQuestion, type HeadlessUserInputTarget} from "../../../contracts/headless";
import type {HeadlessExternalQuestionCaller, HeadlessAppQuestionCaller, HeadlessExternalQuestionHostPort,
  HeadlessExternalQuestionSource, HeadlessExternalQuestionSourceFactory, HeadlessUserInputOwner,
  HeadlessQuestionPublication} from "../../ports/headless-user-input";
import {ASSISTANT_LOOP_CEILINGS} from "../frontier-assistant/bounded-frontier-assistant.service";
import {copyOriginalHeadlessUserInputData as copy} from "./headless-user-input-data";

const NativePromise = Promise, originalThen = Promise.prototype.then;
const originalSpecies = Object.getOwnPropertyDescriptor(NativePromise, Symbol.species);
const NativeAbortController = AbortController, originalAbort = AbortController.prototype.abort;
const unavailable = () => new Error("The original question channel is unavailable.");
const configKeys = ["hostIncarnationId", "factory", "now", "issueId", "maximumTurnDurationMs", "isCurrent"] as const;
const identityKeys = ["hostIncarnationId", "organizationId", "principalId", "workspaceId", "registeredClientId"] as const;
const externalKeys = [...identityKeys, "isCurrent", "isRequestCurrent", "authorize"] as const;
const appKeys = ["hostIncarnationId", "organizationId", "principalId", "workspaceId", "key", "isCurrent", "authorize"] as const;
const sourceKeys = ["read", "submit", "result", "withdraw"] as const;
const safeId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 160 &&
  value.trim() === value && !/[\u0000-\u0020\u007f]/.test(value);
function exact(raw: unknown, keys: readonly string[]) {
  if (types.isProxy(raw)) throw unavailable();
  const fields = readStrictPassiveRecord(raw, keys);
  if (Object.keys(fields).length !== keys.length) throw unavailable();
  return fields;
}
function fixed(raw: object, keys: readonly string[], captured: Record<string, unknown>): boolean {
  try {const current = exact(raw, keys); return keys.every(key => current[key] === captured[key]);} catch {return false;}
}
function functions(fields: Record<string, unknown>, keys: readonly string[]): boolean {
  return keys.every(key => typeof fields[key] === "function" && !types.isProxy(fields[key]));
}
/** Box native fulfillment before resolution; never invoke foreign then hooks. */
function observed(read: () => unknown): Promise<{ok: true; value: unknown} | {ok: false}> {
  return new NativePromise(resolve => {
    try {
      const pending = read();
      if (!pending || types.isProxy(pending) || !types.isPromise(pending) || Object.getPrototypeOf(pending) !== NativePromise.prototype) return resolve({ok: false});
      const own = Object.getOwnPropertyDescriptor(pending, "constructor"), inherited = Object.getOwnPropertyDescriptor(NativePromise.prototype, "constructor"),
        species = Object.getOwnPropertyDescriptor(NativePromise, Symbol.species);
      if (own && (!("value" in own) || own.value !== undefined && own.value !== NativePromise) || !inherited || !("value" in inherited) ||
          inherited.value !== NativePromise || !species || species.get !== originalSpecies?.get || species.set !== originalSpecies?.set ||
          species.value !== originalSpecies?.value) return resolve({ok: false});
      Reflect.apply(originalThen, pending, [(value: unknown) => resolve({ok: true, value}), () => resolve({ok: false})]);
      if (Object.getOwnPropertyDescriptor(pending, "then")) resolve({ok: false});
    } catch {resolve({ok: false});}
  });
}
function positive(read: () => unknown): boolean {
  try {const value = read(); if (types.isPromise(value)) void observed(() => value); return value === true;} catch {return false;}
}
/** Finite Node transport capture, not authentication, authorization or a native
 * cleanup witness. Keep pure/browser codecs Node-free. Consumers must still
 * apply their exact neutral byte/correlation reader and current host fence. */
export function captureExternalQuestionPublication(raw: unknown): HeadlessQuestionPublication<unknown> | undefined {
  try {
    const fields = exact(raw, ["result", "canPublish"]);
    if (!functions(fields, ["canPublish"])) return;
    const result = copy(fields.result);
    const original = raw as object;
    return Object.freeze({result, canPublish: () => fixed(original, ["result", "canPublish"], fields) &&
      positive(() => Reflect.apply(fields.canPublish as Function, original, [])) && fixed(original, ["result", "canPublish"], fields)});
  } catch {return;}
}
function captureCaller(raw: HeadlessExternalQuestionCaller | HeadlessAppQuestionCaller, app: boolean) {
  const keys = app ? appKeys : externalKeys, fields = exact(raw, keys);
  if (!isHeadlessHostIncarnationId(fields.hostIncarnationId) || !isOrganizationId(fields.organizationId) ||
      !isWorkspaceId(fields.workspaceId) || !safeId(fields.principalId) || !functions(fields, ["isCurrent", "authorize"]) ||
      (app ? !fields.key || typeof fields.key !== "object" || types.isProxy(fields.key) :
        !isHeadlessHostIncarnationId(fields.registeredClientId) || !functions(fields, ["isRequestCurrent"]))) throw unavailable();
  return {raw, fields, fixed: () => fixed(raw, keys, fields)};
}
type Caller = ReturnType<typeof captureCaller>;
interface Source {
  readonly raw: HeadlessExternalQuestionSource;
  readonly fields: Record<string, unknown>;
  fixed(): boolean;
}
interface Entry {
  readonly requestKey: string;
  readonly idempotencyKey: string;
  readonly templateId: HeadlessExternalInputTemplateId;
  readonly registration: Caller;
  readonly owner: HeadlessUserInputOwner;
  readonly controller: AbortController;
  phase: "reserved" | "starting" | "active" | "denied" | "uncertain";
  source?: Source;
  question?: Extract<HeadlessUserInputQuestion, {kind: "form"}>;
  unknownAnswer?: string;
  readState?: "loading" | "ready" | "unavailable";
}
type FailureCode = Extract<HeadlessExternalUserInputResult, {ok: false}>["code"];
const failure = (code: FailureCode): Extract<HeadlessExternalUserInputResult, {ok: false}> => Object.freeze({ok: false, code});
const success = (value: HeadlessExternalUserInputValue): HeadlessExternalUserInputResult => Object.freeze({ok: true, version, operation, value});

/** Volatile original-channel bookkeeping only. Passive preparation mints a
 * non-authorizing locator and immutable owner/deadline. Begin can consume only
 * that issued record; an unknown/expired key never reconstructs an owner.
 * The factory independently owns every actual native invocation and cleanup. */
export function createHeadlessExternalQuestionChannel(options: {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly factory: HeadlessExternalQuestionSourceFactory;
  readonly now: () => number;
  readonly issueId: () => string;
  readonly maximumTurnDurationMs: number;
  readonly isCurrent: () => boolean;
}): HeadlessExternalQuestionHostPort {
  const config = exact(options, configKeys), factory = exact(options.factory, ["prepare"]);
  if (!isHeadlessHostIncarnationId(config.hostIncarnationId) || !functions(config, ["now", "issueId", "isCurrent"]) ||
      !functions(factory, ["prepare"]) || typeof config.maximumTurnDurationMs !== "number" ||
      !Number.isSafeInteger(config.maximumTurnDurationMs) || config.maximumTurnDurationMs < 1000 ||
      config.maximumTurnDurationMs > ASSISTANT_LOOP_CEILINGS.turnMs) throw unavailable();
  const entries = new Map<string, Entry>();
  let open = true, handling = false, probing = false, lastClock = -1, clockLost = false;
  const configured = () => fixed(options, configKeys, config) && fixed(options.factory, ["prepare"], factory);
  function clock(): number | undefined {
    if (clockLost || !configured()) return;
    try {
      const now: unknown = Reflect.apply(config.now as Function, options, []);
      if (typeof now !== "number" || !Number.isSafeInteger(now) || now < 0 || now < lastClock) {clockLost = true; return;}
      lastClock = now; return configured() ? now : undefined;
    } catch {clockLost = true; return;}
  }
  function current(caller: Caller, entry?: Entry, short = true): boolean {
    if (probing) return false;
    probing = true;
    try {
      if (!open || !configured() || !caller.fixed()) return false;
      const now = clock();
      if (now === undefined || entry && (entries.get(entry.requestKey) !== entry || now >= Math.min(entry.owner.deadline, entry.question?.expiresAt ?? entry.owner.deadline) ||
          !entry.registration.fixed() || !positive(() => Reflect.apply(entry.registration.fields.isCurrent as Function, entry.registration.raw, [])))) return false;
      // The clock and original-registration probes can reenter the host. The
      // actual app document/HTTP submitter must still be current AFTER them.
      if (!positive(() => Reflect.apply(config.isCurrent as Function, options, [])) ||
          !positive(() => Reflect.apply(caller.fields.isCurrent as Function, caller.raw, [])) ||
          short && caller.fields.isRequestCurrent && !positive(() => Reflect.apply(caller.fields.isRequestCurrent as Function, caller.raw, []))) return false;
      return open && configured() && caller.fixed() && (!entry || entries.get(entry.requestKey) === entry &&
        entry.registration.fixed() && entry.phase !== "uncertain" && (!entry.source || entry.source.fixed()));
    } catch {return false;} finally {probing = false;}
  }
  async function permitted(caller: Caller, entry?: Entry): Promise<boolean> {
    if (!current(caller, entry)) return false;
    const answer = await observed(() => Reflect.apply(caller.fields.authorize as Function, caller.raw, []));
    return answer.ok && answer.value === true && current(caller, entry);
  }
  function withdraw(entry: Entry) {
    try {Reflect.apply(originalAbort, entry.controller, []);} catch { /* No cleanup proof. */ }
    try {
      if (entry.source?.fixed()) {
        const returned: unknown = Reflect.apply(entry.source.fields.withdraw as Function, entry.source.raw, []);
        if (types.isPromise(returned)) void observed(() => returned);
      }
    } catch { /* Original factory retains native ownership independently. */ }
  }
  function prune() {
    const now = clock(); if (now === undefined) return;
    for (const entry of entries.values()) if (now >= entry.owner.deadline) {
      entries.delete(entry.requestKey); withdraw(entry);
    }
  }
  function sameScope(entry: Entry, caller: Caller, app = false) {
    return identityKeys.filter(key => !app || key !== "registeredClientId").every(key =>
      entry.registration.fields[key] === caller.fields[key]);
  }
  function matches(entry: Entry, target: HeadlessUserInputTarget) {
    const owner = entry.owner;
    return owner.hostIncarnationId === target.hostIncarnationId && owner.workspaceId === target.workspaceId &&
      owner.registeredClientId === target.clientId && owner.sessionId === target.sessionId && owner.turnId === target.turnId &&
      JSON.stringify(owner.plan) === JSON.stringify(target.plan) &&
      (!entry.question || JSON.stringify(entry.question.target) === JSON.stringify(target));
  }
  function publication<Result>(result: Result, caller?: Caller, entry?: Entry, extra: () => boolean = () => true): HeadlessQuestionPublication<Result> {
    return Object.freeze({result, canPublish: () => !!caller && current(caller, entry) && positive(extra) && current(caller, entry)});
  }
  function state(entry: Entry): {kind: "pending" | "answered" | "cancelled"; question: Extract<HeadlessUserInputQuestion, {kind: "form"}>} | undefined {
    entry.readState = "unavailable";
    if (entry.phase !== "active" || !entry.source?.fixed() || !current(entry.registration, entry, false)) return;
    try {
      const raw = readStrictPassiveRecord(copy(Reflect.apply(entry.source.fields.read as Function, entry.source.raw, [])), ["kind", "question"]);
      if (raw.kind === "empty" && Object.keys(raw).length === 1) {entry.readState = "loading"; return;}
      if (Object.keys(raw).length !== 2) return;
      if (raw.kind !== "pending" && raw.kind !== "answered" && raw.kind !== "cancelled") return;
      const presentation = readHeadlessUserInputQuestionPresentation(raw.question), now = clock();
      if (!presentation || presentation.kind !== "form" || now === undefined || !matches(entry, presentation.target)) return;
      const question = readHeadlessUserInputQuestion(presentation, {target: presentation.target, now, deadline: entry.owner.deadline});
      if (!question || question.kind !== "form" || !current(entry.registration, entry, false)) return;
      if (entry.question && JSON.stringify(entry.question) !== JSON.stringify(question)) {entry.phase = "uncertain"; return;}
      entry.question ??= question;
      entry.readState = "ready";
      return Object.freeze({kind: raw.kind, question});
    } catch {return;}
  }
  function readEntry(entry: Entry, request: HeadlessExternalUserInputRequest): HeadlessExternalUserInputResult {
    const observedState = state(entry);
    if (!observedState) return failure(entry.phase === "reserved" || entry.phase === "starting" ||
      entry.phase === "active" && entry.readState === "loading" ? "headless.busy" : "headless.unavailable");
    const selected = request.input.action === "begin" || request.input.action === "status" ?
      {...observedState, requestKey: entry.requestKey} : observedState;
    return readHeadlessExternalUserInputResult(success(selected), request, entry.owner.registeredClientId) ?? failure("headless.unavailable");
  }
  function prepare(request: Extract<HeadlessExternalUserInputRequest["input"], {action: "prepare"}>, caller: Caller): HeadlessExternalUserInputResult {
    let entry = [...entries.values()].find(row => sameScope(row, caller) && row.idempotencyKey === request.idempotencyKey);
    if (entry && (entry.templateId !== request.templateId || !current(caller, entry))) return failure("headless.stale");
    if (!entry) {
      if (entries.size >= capacity) return failure("headless.busy");
      const now = clock(); if (now === undefined) return failure("headless.unavailable");
      const ids = Array.from({length: 3}, () => Reflect.apply(config.issueId as Function, options, []));
      const occupied = new Set([...entries.values()].flatMap(row => [row.requestKey, row.owner.sessionId, row.owner.turnId]));
      if (!ids.every(isHeadlessHostIncarnationId) || new Set(ids).size !== 3 || ids.some(id => occupied.has(id) ||
          id === config.hostIncarnationId || id === caller.fields.registeredClientId) || !current(caller)) return failure("headless.unavailable");
      const deadline = now + (config.maximumTurnDurationMs as number);
      if (!Number.isSafeInteger(deadline)) return failure("headless.unavailable");
      let record: Entry | undefined;
      const owner = Object.freeze({key: {}, hostIncarnationId: config.hostIncarnationId,
        organizationId: caller.fields.organizationId, principalId: caller.fields.principalId, workspaceId: caller.fields.workspaceId,
        registeredClientId: caller.fields.registeredClientId, sessionId: ids[1], turnId: ids[2], deadline,
        isCurrent: () => !!record && current(record.registration, record, false)}) as HeadlessUserInputOwner;
      entry = record = {requestKey: ids[0], idempotencyKey: request.idempotencyKey, templateId: request.templateId,
        registration: caller, owner, controller: new NativeAbortController(), phase: "reserved"};
      entries.set(entry.requestKey, entry);
    }
    return success(Object.freeze({kind: "prepared", hostIncarnationId: entry.owner.hostIncarnationId, workspaceId: entry.owner.workspaceId,
      clientId: entry.owner.registeredClientId, requestKey: entry.requestKey, templateId: entry.templateId, expiresAt: entry.owner.deadline}));
  }
  async function begin(entry: Entry): Promise<void> {
    if (entry.phase !== "reserved") return;
    entry.phase = "starting";
    const result = await observed(() => Reflect.apply(factory.prepare as Function, options.factory,
      [entry.owner, entry.templateId, Object.freeze({signal: entry.controller.signal, isCurrent: entry.owner.isCurrent})]));
    if (!result.ok) {entry.phase = "uncertain"; return;}
    try {
      if (types.isProxy(result.value)) throw unavailable();
      const prepared = readStrictPassiveRecord(result.value, ["kind", "source"]);
      if (prepared.kind === "prepared") {
        exact(prepared, ["kind", "source"]);
        const fields = exact(prepared.source, sourceKeys);
        if (!functions(fields, sourceKeys)) throw unavailable();
        const raw = prepared.source as HeadlessExternalQuestionSource;
        entry.source = {raw, fields, fixed: () => fixed(raw, sourceKeys, fields)};
        entry.phase = "active";
        if (!open || entries.get(entry.requestKey) !== entry) withdraw(entry);
      } else {
        exact(prepared, ["kind"]);
        entry.phase = prepared.kind === "busy" ? "reserved" : prepared.kind === "not-dispatched" ? "denied" : "uncertain";
      }
    } catch {entry.phase = "uncertain";}
  }
  function answer(entry: Entry, request: HeadlessExternalUserInputRequest, caller: Caller): HeadlessExternalUserInputResult {
    if (request.input.action !== "answer") return failure("headless.invalid-request");
    const currentState = state(entry), now = clock();
    if (!currentState || now === undefined || !entry.source?.fixed()) return failure("headless.stale");
    const candidate = readHeadlessUserInputAnswer(request.input.answer, currentState.question,
      {target: currentState.question.target, now, deadline: entry.owner.deadline});
    if (!candidate) return failure("headless.invalid-request");
    const serialized = JSON.stringify(candidate);
    if (entry.unknownAnswer !== undefined && entry.unknownAnswer !== serialized) return failure("headless.stale");
    const previousUnknown = entry.unknownAnswer;
    if (!current(caller, entry)) return failure("headless.forbidden");
    entry.unknownAnswer = serialized;
    try {
      const raw = copy(Reflect.apply(entry.source.fields.submit as Function, entry.source.raw, [candidate]));
      const result = readHeadlessExternalUserInputResult(success({kind: "acknowledged", receipt: raw as never}), request, entry.owner.registeredClientId);
      if (result?.ok && current(caller, entry)) {entry.unknownAnswer = undefined; return result;}
      const refusal = exact(raw, ["kind"]);
      if (refusal.kind === "invalid") {entry.unknownAnswer = previousUnknown; return failure("headless.invalid-request");}
      if (refusal.kind === "conflict" || refusal.kind === "stale") {entry.unknownAnswer = previousUnknown; return failure("headless.stale");}
      if (refusal.kind === "capacity") entry.unknownAnswer = previousUnknown;
      return failure(refusal.kind === "capacity" ? "headless.busy" : "headless.unavailable");
    } catch {return failure("headless.unavailable");}
  }
  function result(entry: Entry, request: HeadlessExternalUserInputRequest): HeadlessExternalUserInputResult {
    const currentState = state(entry);
    if (!currentState || !entry.source?.fixed()) return failure("headless.unavailable");
    try {
      const raw = readStrictPassiveRecord(copy(Reflect.apply(entry.source.fields.result as Function, entry.source.raw, [])), ["kind", "answer"]);
      if (raw.kind === "pending") {
        exact(raw, ["kind"]); return success(Object.freeze({kind: "waiting", target: currentState.question.target}));
      }
      exact(raw, ["kind", "answer"]);
      const now = clock();
      const answer = now === undefined ? undefined : readHeadlessUserInputAnswer(raw.answer, currentState.question,
        {target: currentState.question.target, now, deadline: entry.owner.deadline});
      if (raw.kind !== "resolved" || !answer || currentState.kind !== (answer.kind === "answer" ? "answered" : "cancelled")) return failure("headless.unavailable");
      return readHeadlessExternalUserInputResult(success({kind: "resolved", answer}), request, entry.owner.registeredClientId) ?? failure("headless.unavailable");
    } catch {return failure("headless.unavailable");}
  }
  async function execute(raw: HeadlessExternalUserInputRequest, actor: HeadlessExternalQuestionCaller) {
    if (handling || probing) return publication(failure("headless.busy"));
    handling = true;
    let caller: Caller | undefined;
    try {
      const request = readHeadlessExternalUserInputRequest(copy(raw)); caller = captureCaller(actor, false);
      if (!request) return publication(failure("headless.invalid-request"), caller);
      if (!await permitted(caller)) return publication(failure("headless.forbidden"), caller);
      prune();
      if (caller.fields.hostIncarnationId !== config.hostIncarnationId) return publication(failure("headless.host-changed"), caller);
      const input = request.input;
      if (input.action === "prepare") {
        if (input.hostIncarnationId !== config.hostIncarnationId || input.workspaceId !== caller.fields.workspaceId) return publication(failure("headless.forbidden"), caller);
        const result = prepare(input, caller);
        return publication(readHeadlessExternalUserInputResult(result, request, caller.fields.registeredClientId as string) ?? failure("headless.unavailable"), caller);
      }
      const target = input.action === "answer" ? input.answer.target : input.action === "read" || input.action === "result" ? input.target : undefined;
      const entry = target ? [...entries.values()].find(row => sameScope(row, caller!) && matches(row, target)) :
        (input.action === "begin" || input.action === "status") && entries.get(input.requestKey);
      if (!entry || !sameScope(entry, caller) || !current(caller, entry) || target && !matches(entry, target)) return publication(failure("headless.not-found"), caller);
      if ((input.action === "begin" || input.action === "status") && (input.hostIncarnationId !== config.hostIncarnationId ||
          input.workspaceId !== entry.owner.workspaceId || input.action === "begin" && input.templateId !== entry.templateId)) return publication(failure("headless.stale"), caller);
      if (input.action === "begin") await begin(entry);
      if (!await permitted(caller, entry)) return publication(failure("headless.forbidden"), caller, entry);
      const value = input.action === "answer" ? answer(entry, request, caller) : input.action === "result" ? result(entry, request) : readEntry(entry, request);
      if (!await permitted(caller, entry)) return publication(failure("headless.forbidden"), caller, entry);
      return publication(value, caller, entry);
    } catch {return publication(failure("headless.unavailable"), caller);} finally {handling = false;}
  }
  async function executeApp(raw: Parameters<HeadlessExternalQuestionHostPort["executeApp"]>[0], actor: HeadlessAppQuestionCaller) {
    if (handling || probing) return publication<HeadlessAppUserInputResult>(failure("headless.busy"));
    handling = true;
    let caller: Caller | undefined;
    try {
      const request = readHeadlessAppUserInputRequest(copy(raw)); caller = captureCaller(actor, true);
      if (!request) return publication<HeadlessAppUserInputResult>(failure("headless.invalid-request"), caller);
      if (!await permitted(caller) || caller.fields.hostIncarnationId !== config.hostIncarnationId) return publication<HeadlessAppUserInputResult>(failure("headless.forbidden"), caller);
      prune();
      if (request.input.action === "list") {
        if (request.input.hostIncarnationId !== config.hostIncarnationId || request.input.workspaceId !== caller.fields.workspaceId) return publication<HeadlessAppUserInputResult>(failure("headless.forbidden"), caller);
        const selected = [...entries.values()].filter(entry => sameScope(entry, caller!, true) && current(caller!, entry))
          .map(entry => ({entry, state: state(entry)})).filter(row => row.state?.kind === "pending");
        if (!await permitted(caller)) return publication<HeadlessAppUserInputResult>(failure("headless.forbidden"), caller);
        const value = {ok: true, version, operation, value: {kind: "questions", questions: selected.map(row => row.state!.question)}};
        return publication(readHeadlessAppUserInputResult(value, request) ?? failure("headless.unavailable"), caller, undefined,
          () => selected.every(row => current(caller!, row.entry)));
      }
      const target = request.input.action === "answer" ? request.input.answer.target : request.input.target;
      const entry = [...entries.values()].find(row => sameScope(row, caller!, true) && matches(row, target));
      if (!entry || !current(caller, entry) || !await permitted(caller, entry)) return publication<HeadlessAppUserInputResult>(failure("headless.not-found"), caller);
      const value = request.input.action === "answer" ? answer(entry, request as HeadlessExternalUserInputRequest, caller) : readEntry(entry, request as HeadlessExternalUserInputRequest);
      if (!await permitted(caller, entry)) return publication<HeadlessAppUserInputResult>(failure("headless.forbidden"), caller, entry);
      return publication(readHeadlessAppUserInputResult(value, request) ?? failure("headless.unavailable"), caller, entry);
    } catch {return publication<HeadlessAppUserInputResult>(failure("headless.unavailable"), caller);} finally {handling = false;}
  }
  return Object.freeze({execute, executeApp, close() {
    if (!open) return; open = false;
    const original = [...entries.values()]; entries.clear();
    for (const entry of original) withdraw(entry);
  }});
}
