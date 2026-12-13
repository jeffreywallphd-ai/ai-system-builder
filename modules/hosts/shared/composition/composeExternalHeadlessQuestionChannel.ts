import {types} from "node:util";
import {AsyncLocalStorage} from "node:async_hooks";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {HEADLESS_EXTERNAL_QUESTION_RECORDS, HEADLESS_USER_INPUT_VERSION, HEADLESS_USER_INPUT_LIMITS, readHeadlessUserInputAnswer,
  type HeadlessExternalInputTemplateId, type HeadlessUserInputAnswer} from "../../../contracts/headless";
import type {HeadlessExternalQuestionSource, HeadlessExternalQuestionSourceFactory, HeadlessUserInputOwner,
  HeadlessUserInputPort, HeadlessUserInputAnswerOutcome} from "../../../application/ports/headless-user-input";
import type {HeadlessAutomationOwner, HeadlessAutomationInvocation} from "../../../application/ports/headless-automation";
import type {HeadlessToolBrokerPort, HeadlessToolCallContext, HeadlessToolCallOutcome} from "../../../application/ports/headless-tools";
import {HEADLESS_QUESTION_TOOL_NAME, type HeadlessQuestionToolTemplate} from "../../../application/services/headless-user-input/headless-question-tool-broker";
import {copyOriginalHeadlessUserInputData as copy} from "../../../application/services/headless-user-input/headless-user-input-data";
import {composeInAppQuestionTurn, type InAppQuestionTurn} from "./composeInAppQuestionTurn";
import type {OriginalHeadlessAutomationClient} from "./composeHeadlessAutomationClient";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";

const unavailable = Object.freeze({kind: "unavailable"} as const);
const refused = Object.freeze({kind: "not-dispatched", code: "headless.unavailable"} as const);
const uncertain = Object.freeze({kind: "unconfirmed", code: "headless.unavailable"} as const);
const sourceUnavailable = Object.freeze({kind: "not-dispatched"} as const);
const sourceUnconfirmed = Object.freeze({kind: "unconfirmed"} as const);
const sourceBusy = Object.freeze({kind: "busy"} as const);
const aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")!.get!;
function record(raw: unknown, keys: readonly string[]) {
  if (types.isProxy(raw)) throw Error("Original external questions are unavailable.");
  return readStrictPassiveRecord(raw, keys);
}
function positive(run: () => unknown): boolean {
  try {const value = run(); if (types.isPromise(value)) void observe(value); return value === true;} catch {return false;}
}
/** Box fulfillment before another Promise can assimilate an active then. */
function observe(raw: unknown): Promise<{readonly value: unknown}> | undefined {
  const pending = observeOriginalHeadlessPromise(raw, value => Object.freeze({value}), () => {throw Error("Original question I/O failed.");});
  if (!pending) return;
  if (Object.getOwnPropertyDescriptor(raw, "then")) {void Promise.prototype.then.call(pending, undefined, () => {}); return;}
  return pending as Promise<{readonly value: unknown}>;
}
export interface ExternalHeadlessQuestionInvocation {
  prepare(request: Readonly<{name: string; argumentsJson: string}>, control: HeadlessToolCallContext):
    HeadlessAutomationInvocation<HeadlessToolCallOutcome> | undefined;
}
/** Private Root configuration. Templates are app-defined and resource reads
 * remain under the original Root's current workspace authorization. */
export interface RootExternalHeadlessQuestionOptions {
  getTemplate(owner: HeadlessUserInputOwner, templateId: HeadlessExternalInputTemplateId,
    control: HeadlessToolCallContext): Promise<HeadlessQuestionToolTemplate | undefined>;
}
/** Ordinary fixed forms available without an internal provider key. Resource
 * templates that need a host resource inventory stay unavailable until that
 * inventory is supplied; no model can substitute arbitrary fields or choices. */
export function defaultExternalQuestionTemplate(templateId: HeadlessExternalInputTemplateId, workspaceLabel: string): HeadlessQuestionToolTemplate | undefined {
  const explanation = "Your answer goes to the connected assistant. It does not approve actions or grant permission to send data to an app-managed model provider.";
  if (templateId === "workspace") return {id: templateId, proposal: {kind: "form", purpose: "resource-selection",
    title: "Confirm the workspace", explanation, fields: [{id: "workspace", kind: "choice", required: true,
      label: "Workspace", choices: [{id: "current", label: workspaceLabel}]}]}};
  if (templateId === "data-licenses") return {id: templateId, proposal: {kind: "form", purpose: "preferences",
    title: "Choose source licenses", explanation, fields: [{id: "licenses", kind: "choice", required: true,
      label: "Which sources can the plan include?", choices: [{id: "open", label: "Open licenses only"},
        {id: "all", label: "All sources, with non-open licenses labeled"}]}]}};
  if (templateId === "system-details") return {id: templateId, proposal: {kind: "form", purpose: "configuration",
    title: "Describe the system", explanation, fields: [
      {id: "system_name", kind: "text", label: "System name", required: true, minLength: 1, maxLength: 120},
      {id: "purpose", kind: "text", label: "What should the system do?", required: true, minLength: 1, maxLength: HEADLESS_USER_INPUT_LIMITS.textCharacters}]}};
}

/** Runs the existing local question frame through the SAME original broker,
 * invocation registry, global admission and lease retirement as other work.
 * The short request receives a source after actual invocation entry; it never
 * owns the native wait. All unresolved native calls stay retained independently. */
export function composeExternalHeadlessQuestionChannel(options: {
  readonly broker: HeadlessToolBrokerPort;
  readonly store: HeadlessUserInputPort;
  readonly templates: RootExternalHeadlessQuestionOptions;
  readonly now: () => number;
  readonly isCurrent: () => boolean;
  readonly createClient: (owner: HeadlessAutomationOwner) => OriginalHeadlessAutomationClient | undefined;
  readonly run: <T>(invocation: ExternalHeadlessQuestionInvocation, action: () => T) => T;
}) {
  const keys = ["broker", "store", "templates", "now", "isCurrent", "createClient", "run"] as const;
  const captured = record(options, keys), templates = record(options.templates, ["getTemplate"]);
  if (Object.keys(captured).length !== keys.length || Object.keys(templates).length !== 1 ||
      [captured.now, captured.isCurrent, captured.createClient, captured.run, templates.getTemplate].some(value => typeof value !== "function" || types.isProxy(value)))
    throw Error("Original external questions are unavailable.");
  const fixed = () => {
    try {const current = record(options, keys), source = record(options.templates, ["getTemplate"]);
      return Object.keys(current).length === keys.length && keys.every(key => current[key] === captured[key]) &&
        Object.keys(source).length === 1 && source.getTemplate === templates.getTemplate;
    } catch {return false;}
  };
  type Frame = {callClosed: boolean; unknown: boolean; observing: boolean; client: OriginalHeadlessAutomationClient;
    completion?: Promise<unknown>; localWaitEntered(): boolean; stop(): void; retired(): void};
  const frames = new Set<Frame>();
  const originalCall = new AsyncLocalStorage<Frame>();
  let open = true;
  const live = () => open && fixed() && positive(options.isCurrent) && fixed();
  async function settle(frame: Frame): Promise<boolean> {
    if (!frames.has(frame)) return true;
    if (frame.unknown || frame.observing) return false;
    // Live observation is a snapshot. Host close may join only the exact
    // entered local wait's original completion, never held template I/O or a
    // participant observing from inside the call it would be waiting for.
    if (!frame.callClosed && (open || !frame.completion || !frame.localWaitEntered() || originalCall.getStore() === frame)) return false;
    frame.observing = true;
    try {
      if (!frame.callClosed) await frame.completion;
      if (frame.unknown || !frame.callClosed) return false;
      if (!frames.has(frame)) return true;
      const pending = observe(frame.client.observeOriginalSettlement());
      if (!pending || (await pending).value !== true || frame.unknown || !frame.callClosed) return false;
      frame.retired(); frames.delete(frame); return true;
    } catch {return false;} finally {frame.observing = false;}
  }
  const factory: HeadlessExternalQuestionSourceFactory = Object.freeze<HeadlessExternalQuestionSourceFactory>({async prepare(owner, templateId, originalControl) {
    if (!live()) return sourceUnavailable;
    if (frames.size >= HEADLESS_EXTERNAL_QUESTION_RECORDS) return sourceBusy;
    if (types.isProxy(owner)) return sourceUnavailable;
    const ownerKeys = ["key", "hostIncarnationId", "organizationId", "principalId", "workspaceId", "registeredClientId",
      "sessionId", "turnId", "deadline", "isCurrent", ...(Object.getOwnPropertyDescriptor(owner, "plan") ? ["plan"] : [])];
    const identity = record(owner, ownerKeys), control = record(originalControl, ["signal", "isCurrent"]);
    if (Object.keys(identity).length !== ownerKeys.length || Object.keys(control).length !== 2 ||
        typeof identity.isCurrent !== "function" || types.isProxy(identity.isCurrent) ||
        typeof control.isCurrent !== "function" || types.isProxy(control.isCurrent)) return sourceUnavailable;
    const local = new AbortController();
    const signal = AbortSignal.any([control.signal as AbortSignal, local.signal]);
    const current = () => {
      try {const latest = record(owner, ownerKeys), active = record(originalControl, ["signal", "isCurrent"]);
        const now: unknown = options.now();
        return live() && !aborted.call(signal) && Object.keys(latest).length === ownerKeys.length &&
          ownerKeys.every(key => latest[key] === identity[key]) && Object.keys(active).length === 2 &&
          active.signal === control.signal && active.isCurrent === control.isCurrent &&
          typeof now === "number" && Number.isSafeInteger(now) && now >= 0 && now < owner.deadline &&
          positive(() => Reflect.apply(identity.isCurrent as Function, owner, [])) &&
          positive(() => Reflect.apply(control.isCurrent as Function, originalControl, [])) && live() && !aborted.call(signal);
      } catch {return false;}
    };
    if (!current()) return sourceUnavailable;
    const client = options.createClient(Object.freeze({hostIncarnationId: owner.hostIncarnationId, organizationId: owner.organizationId,
      principalId: owner.principalId, workspaceId: owner.workspaceId, registeredClientId: owner.registeredClientId,
      automationId: owner.turnId, isCurrent: current}));
    if (!client || !current()) return sourceUnavailable;
    const nativeControl = Object.freeze({signal, isCurrent: current});
    let turn: InAppQuestionTurn | undefined, result: HeadlessUserInputAnswerOutcome = Object.freeze({kind: "pending"});
    let invocationCreated = false, invoked = false, foregroundClosed = false, preparationKnown = false;
    let inner: HeadlessAutomationInvocation<HeadlessToolCallOutcome> | undefined;
    let resolveReady!: (value: Awaited<ReturnType<HeadlessExternalQuestionSourceFactory["prepare"]>>) => void;
    const ready = new Promise<Awaited<ReturnType<HeadlessExternalQuestionSourceFactory["prepare"]>>>(resolve => {resolveReady = resolve;});
    let originalReply: unknown;
    const publishRetired = () => {
      try {
        if (!frame.callClosed || frame.unknown || !current()) return;
        const outcome = record(copy(originalReply), ["kind", "resultJson", "isError"]);
        if (Object.keys(outcome).length !== 3 || outcome.kind !== "reply" || outcome.isError !== false || typeof outcome.resultJson !== "string") return;
        const question = turn?.read(nativeControl);
        const body = record(JSON.parse(outcome.resultJson), ["ok", "version", "inputResponse"]);
        const response = record(body.inputResponse, ["target", "status", "values"]);
        if (!question || !("question" in question) || body.ok !== true || body.version !== HEADLESS_USER_INPUT_VERSION ||
            Object.keys(body).length !== 3 || !(response.status === "answered" && Object.keys(response).length === 3 ||
              response.status === "cancelled" && Object.keys(response).length === 2)) return;
        const answer = readHeadlessUserInputAnswer({version: HEADLESS_USER_INPUT_VERSION, target: response.target,
          kind: response.status === "answered" ? "answer" : "cancel",
          ...(response.status === "answered" ? {values: response.values} : {})}, question.question,
          {target: question.question.target, now: options.now(), deadline: owner.deadline});
        if (answer) result = Object.freeze({kind: "resolved", answer});
      } catch { /* Unknown original data never creates a continuation. */ }
    };
    const frame: Frame = {callClosed: false, unknown: false, observing: false, client,
      localWaitEntered: () => preparationKnown && !!inner,
      stop: () => {local.abort(); turn?.withdraw();}, retired: publishRetired};
    frames.add(frame);
    const source = Object.freeze<HeadlessExternalQuestionSource>({
      read: () => current() ? turn?.read(nativeControl) ?? (foregroundClosed ? unavailable : {kind: "empty"}) : unavailable,
      submit: answer => current() ? turn?.submit(answer as HeadlessUserInputAnswer, nativeControl) ?? unavailable : unavailable,
      result() {if (!current()) return unavailable; void settle(frame); return result;},
      withdraw() {frame.stop();},
    });
    const ask = Object.freeze({name: HEADLESS_QUESTION_TOOL_NAME, argumentsJson: JSON.stringify({templateId})});
    const invocation = Object.freeze<ExternalHeadlessQuestionInvocation>({prepare(request, active) {
      const selected = record(copy(request), ["name", "argumentsJson"]);
      if (invocationCreated || !current() || Object.keys(selected).length !== 2 || selected.name !== ask.name || selected.argumentsJson !== ask.argumentsJson ||
          active.signal !== signal || !positive(active.isCurrent)) return;
      invocationCreated = true;
      return Object.freeze({async invoke(): Promise<HeadlessToolCallOutcome> {
        if (invoked) throw Error("Original question invocation was already entered.");
        invoked = true;
        // Entry is inside the original admitted invocation. Template I/O and
        // its eventual local wait are both owned by this registered frame.
        resolveReady(Object.freeze({kind: "prepared", source}));
        try {
          if (!current()) {preparationKnown = true; return refused;}
          const pending = observe(Reflect.apply(templates.getTemplate as Function, options.templates, [owner, templateId, nativeControl]));
          if (!pending) {frame.unknown = true; return uncertain;}
          let selected: unknown;
          try {selected = (await pending).value;} finally {preparationKnown = true;}
          if (!current() || selected === undefined) return refused;
          const template = record(copy(selected), ["id", "proposal"]);
          if (Object.keys(template).length !== 2 || template.id !== templateId) return refused;
          turn = composeInAppQuestionTurn({store: options.store, owner, broker: options.broker,
            templates: [template as unknown as HeadlessQuestionToolTemplate], now: options.now});
          if (!turn || !current()) return refused;
          inner = turn.prepare(ask, nativeControl);
          if (!inner || !current()) return refused;
          const response = observe(inner.invoke());
          if (!response) {frame.unknown = true; return uncertain;}
          const outcome = (await response).value;
          originalReply = copy(outcome);
          return outcome as HeadlessToolCallOutcome;
        } catch {
          if (!preparationKnown) frame.unknown = true;
          // Known completed template read/validation before local invocation
          // creates no question effect. A policy refusal must not poison the
          // global lane; unknown I/O or an entered inner frame still cannot.
          return preparationKnown && !inner ? refused : uncertain;
        }
        finally {foregroundClosed = true;}
      }, async isSettled() {
        if (!foregroundClosed || !preparationKnown || frame.unknown) return false;
        if (!inner) return true;
        try {const pending = observe(inner.isSettled()); return !!pending && (await pending).value === true;} catch {return false;}
      }});
    }});
    // Native expiry stops only this original request. It does not certify
    // template I/O, another original participant or lease retirement.
    const timer = setTimeout(() => {local.abort(); resolveReady(sourceUnconfirmed);}, Math.max(1, owner.deadline - options.now()));
    timer.unref();
    try {
      const raw = originalCall.run(frame, () => options.run(invocation, () => client.call(ask, nativeControl)));
      const pending = observe(raw);
      if (!pending) {frame.unknown = true; resolveReady(sourceUnconfirmed);}
      else frame.completion = Promise.prototype.then.call(pending, boxed => {
        frame.callClosed = true;
        try {
          const outcome = record(copy(boxed.value), ["kind", "code", "resultJson", "isError"]);
          if (!invoked) {
            resolveReady(outcome.kind === "not-dispatched" && outcome.code === "headless.busy" ? sourceBusy :
              outcome.kind === "not-dispatched" ? sourceUnavailable : sourceUnconfirmed);
          } else if (outcome.kind === "reply") publishRetired();
          // A closed client call includes its original lease retirement. An
          // unconfirmed outcome remains owned by the shared retained registry.
          if (outcome.kind !== "unconfirmed" && !frame.unknown) frames.delete(frame);
        } catch {frame.unknown = true; resolveReady(sourceUnconfirmed);}
        finally {clearTimeout(timer);}
      }, () => {frame.callClosed = true; frame.unknown = true; clearTimeout(timer); resolveReady(sourceUnconfirmed);});
    } catch {frame.unknown = true; resolveReady(sourceUnconfirmed);}
    return ready;
  }});
  return Object.freeze({factory,
    close() {if (!open) return; open = false; for (const frame of frames) frame.stop();},
    async observeOriginalSettlement(): Promise<boolean> {
      let settled = true;
      for (const frame of frames) {
        if (!await settle(frame)) settled = false;
      }
      return settled && frames.size === 0;
    },
  });
}
