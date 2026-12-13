import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {HEADLESS_USER_INPUT_VERSION, HEADLESS_USER_INPUT_LIMITS, readHeadlessUserInputQuestion, readHeadlessUserInputQuestionPresentation,
  type HeadlessUserInputAnswer} from "../../../contracts/headless";
import type {HeadlessToolBrokerPort, HeadlessToolCallContext, HeadlessToolCallOutcome} from "../../../application/ports/headless-tools";
import {HEADLESS_TOOL_BROKER_LIMITS} from "../../../application/ports/headless-tools";
import type {HeadlessAutomationInvocation} from "../../../application/ports/headless-automation";
import type {InAppAssistantCaller} from "../../../application/ports/frontier-assistant";
import type {HeadlessUserInputPort, HeadlessUserInputOwner, HeadlessPendingQuestionOutcome,
  HeadlessUserInputSubmissionOutcome} from "../../../application/ports/headless-user-input";
import {createHeadlessQuestionToolBroker, extendHeadlessQuestionToolCatalog, HEADLESS_QUESTION_TOOL_NAME,
  type HeadlessQuestionToolTemplate, type HeadlessQuestionTemplateResolver, type HeadlessQuestionTemplateId} from "../../../application/services/headless-user-input/headless-question-tool-broker";
import {createOriginalHeadlessUserInputWait, type OriginalHeadlessUserInputWait} from "../../../application/services/headless-user-input/headless-user-input-wait";
import {copyOriginalHeadlessUserInputData as copy} from "../../../application/services/headless-user-input/headless-user-input-data";

const refused = Object.freeze({kind: "not-dispatched", code: "headless.unavailable"} as const);
const unconfirmed = Object.freeze({kind: "unconfirmed", code: "headless.unavailable"} as const);
const inputUnavailable = Object.freeze({kind: "unavailable"} as const);
const aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")!.get!;
function record(value: unknown, keys: readonly string[]) {
  if (types.isProxy(value)) throw Error("Original app questions are unavailable.");
  return readStrictPassiveRecord(value, keys);
}
function positive(run: () => unknown) {
  try {const value = run();
    if (types.isPromise(value)) {void Promise.prototype.then.call(value, undefined, () => {}); return false;}
    return value === true;
  } catch {return false;}
}
function captureControl(source: HeadlessToolCallContext) {
  const captured = record(source, ["signal", "isCurrent"]), method = captured.isCurrent;
  if (Object.keys(captured).length !== 2 || typeof method !== "function" || types.isProxy(method) || types.isAsyncFunction(method)) return;
  const signal = captured.signal as AbortSignal; aborted.call(signal);
  return {signal, current() {
    try {const latest = record(source, ["signal", "isCurrent"]);
      if (Object.keys(latest).length !== 2 || latest.signal !== signal || latest.isCurrent !== method || aborted.call(signal) ||
          !positive(() => Reflect.apply(method, source, []))) return false;
      const after = record(source, ["signal", "isCurrent"]);
      return Object.keys(after).length === 2 && after.signal === signal && after.isCurrent === method && !aborted.call(signal);
    } catch {return false;}
  }};
}

export interface InAppQuestionTurn {
  read(control: HeadlessToolCallContext): HeadlessPendingQuestionOutcome;
  submit(answer: HeadlessUserInputAnswer, control: HeadlessToolCallContext): HeadlessUserInputSubmissionOutcome;
  prepare(request: Readonly<{name: string; argumentsJson: string}>, control: HeadlessToolCallContext): HeadlessAutomationInvocation<HeadlessToolCallOutcome> | undefined;
  withdraw(): void;
}
export interface InAppQuestionTurnContext extends HeadlessToolCallContext {
  readonly sessionId: string; readonly turnId: string; readonly maximumTurnDurationMs: number;
}
export type InAppQuestionTurnFactory = (caller: InAppAssistantCaller, context: InAppQuestionTurnContext) => Promise<InAppQuestionTurn | undefined>;
export type InAppQuestionTemplateSource = (caller: InAppAssistantCaller, control: HeadlessToolCallContext) =>
  readonly HeadlessQuestionToolTemplate[] | undefined | Promise<readonly HeadlessQuestionToolTemplate[] | undefined>;
export type InAppQuestionTemplateResolver = (caller: InAppAssistantCaller, id: HeadlessQuestionTemplateId, control: HeadlessToolCallContext) =>
  ReturnType<HeadlessQuestionTemplateResolver>;

/** Metadata-only view for the in-app controller. Calls still go to the same
 * original assembly broker and original invocation registry. No new executor. */
export function composeInAppQuestionToolView(original: HeadlessToolBrokerPort, current: () => boolean): HeadlessToolBrokerPort | undefined {
  try {
    const methods = record(original, ["listTools", "describe", "call"]);
    if (Object.keys(methods).length !== 3 || Object.values(methods).some(value => typeof value !== "function" || types.isProxy(value))) return;
    let reading = false;
    const live = () => positive(current) && Object.entries(methods).every(([key, value]) => record(original, ["listTools", "describe", "call"])[key] === value);
    const list = () => {if (!live()) return; const value = extendHeadlessQuestionToolCatalog(Reflect.apply(methods.listTools as Function, original, [])); return value && live() ? value : undefined;};
    reading = true; try {if (!list()) return;} finally {reading = false;}
    return Object.freeze<HeadlessToolBrokerPort>({listTools() {if (reading) return; reading = true; try {return list();} catch {return;} finally {reading = false;}},
      describe(selection) {
        if (reading) return;
        reading = true;
        try {
          const input = record(copy(selection), ["toolNames", "guideIds"]);
          if (Object.keys(input).length !== 2 || !Array.isArray(input.toolNames) || !Array.isArray(input.guideIds) ||
              input.toolNames.length > HEADLESS_TOOL_BROKER_LIMITS.tools || new Set(input.toolNames).size !== input.toolNames.length || !live()) return;
          const names = input.toolNames, guideIds = input.guideIds;
          const base = record(Reflect.apply(methods.describe as Function, original,
            [{toolNames: names.filter(name => name !== HEADLESS_QUESTION_TOOL_NAME), guideIds}]), ["tools", "guides"]);
          const catalog = list(), selected = extendHeadlessQuestionToolCatalog(base.tools), originalNames = names.filter(name => name !== HEADLESS_QUESTION_TOOL_NAME);
          if (Object.keys(base).length !== 2 || !catalog || !selected || selected.length !== originalNames.length + 1 ||
              selected.slice(0, -1).some((tool, index) => tool.name !== originalNames[index] || JSON.stringify(tool) !== JSON.stringify(catalog.find(item => item.name === tool.name))) ||
              types.isProxy(base.guides) || !Array.isArray(base.guides) || base.guides.length > 5 || base.guides.length !== guideIds.length ||
              Object.getPrototypeOf(base.guides) !== Array.prototype || Reflect.ownKeys(base.guides).length !== base.guides.length + 1) return;
          const rawGuides = base.guides;
          const guides = Array.from({length: rawGuides.length}, (_, index) => {
            const field = Object.getOwnPropertyDescriptor(rawGuides, String(index));
            if (!field || !("value" in field) || !field.enumerable) throw Error("Question guide is unavailable.");
            const guide = record(field.value, ["id", "text"]);
            if (Object.keys(guide).length !== 2 || guide.id !== guideIds[index] || typeof guide.id !== "string" ||
                !["overview", "build-plans", "assets", "models", "context-inputs"].includes(guide.id) || typeof guide.text !== "string" ||
                guide.text.length > HEADLESS_TOOL_BROKER_LIMITS.discoveryBytes) throw Error("Question guide is unavailable.");
            return Object.freeze({id: guide.id, text: guide.text});
          });
          const result = {tools: names.map(name => catalog.find(tool => tool.name === name)), guides};
          if (result.tools.some(tool => !tool) || Buffer.byteLength(JSON.stringify(result), "utf8") > HEADLESS_TOOL_BROKER_LIMITS.discoveryBytes || !live()) return;
          return result as ReturnType<HeadlessToolBrokerPort["describe"]>;
        } catch {return;} finally {reading = false;}
      },
      call: (request, control) => !reading && live() ? Reflect.apply(methods.call as Function, original, [request, control]) : Promise.resolve(refused),
    });
  } catch {return;}
}

/** App-owned local question frame. Its settlement concerns this wait only;
 * the original registry must still observe every provider/native participant. */
export function composeInAppQuestionTurn(options: {
  readonly store: HeadlessUserInputPort; readonly owner: HeadlessUserInputOwner;
  readonly broker: HeadlessToolBrokerPort; readonly templates: readonly HeadlessQuestionToolTemplate[]; readonly now: () => number;
  readonly resolveTemplate?: HeadlessQuestionTemplateResolver;
}): InAppQuestionTurn | undefined {
  try {
    const configKeys = ["store", "owner", "broker", "templates", "now", "resolveTemplate"];
    const config = record(options, configKeys);
    const ownerKeys = ["key", "hostIncarnationId", "organizationId", "principalId", "workspaceId", "registeredClientId", "sessionId", "turnId", "plan", "deadline", "isCurrent"];
    const original = record(options.owner, ownerKeys), source = record(options.store, ["bind", "close"]);
    if (Object.keys(config).length !== 5 + (Object.prototype.hasOwnProperty.call(config, "resolveTemplate") ? 1 : 0) || typeof original.isCurrent !== "function" || types.isProxy(original.isCurrent) ||
        typeof config.now !== "function" || types.isProxy(config.now) || typeof source.bind !== "function") return;
    let closed = false, retired = false, preparing = false, lastNow = 0;
    let active: ReturnType<typeof captureControl>;
    type Call = {phase: "prepared" | "running" | "closed"; clean: boolean; unknownPublication: boolean; wait?: OriginalHeadlessUserInputWait};
    let pending: Call | undefined;
    const settled = (call: Call) => {
      if (call.wait?.isSettled()) {call.clean = true; call.wait = undefined;}
      return call.phase === "closed" && call.clean && (!call.unknownPublication || retired);
    };
    const fixed = () => {
      const latest = record(options, configKeys), currentOwner = record(options.owner, ownerKeys);
      return Object.keys(latest).length === Object.keys(config).length && Object.entries(config).every(([key, value]) => latest[key] === value) &&
        Object.keys(currentOwner).length === Object.keys(original).length && Object.entries(original).every(([key, value]) => currentOwner[key] === value) &&
        Object.entries(source).every(([key, value]) => record(options.store, ["bind", "close"])[key] === value);
    };
    const clock = () => {
      const value: unknown = Reflect.apply(config.now as Function, options, []);
      if (!Number.isSafeInteger(value) || (value as number) < lastNow || !fixed()) throw Error("Original question clock is unavailable.");
      lastNow = value as number; return lastNow;
    };
    const current = () => {
      try {
        if (closed || !fixed()) return false;
        const now = clock();
        return now < (original.deadline as number) && !closed && fixed() &&
          positive(() => Reflect.apply(original.isCurrent as Function, options.owner, [])) &&
          (!active || active.current()) && !closed && fixed();
      } catch {return false;}
    };
    const owner = Object.freeze({...original, isCurrent: current}) as unknown as HeadlessUserInputOwner;
    const turn = Reflect.apply(source.bind as Function, options.store, [owner]) as ReturnType<HeadlessUserInputPort["bind"]>;
    if (!turn) return;
    const facade = createHeadlessQuestionToolBroker({broker: options.broker, turn, templates: options.templates, isCurrent: current,
      ...(Object.prototype.hasOwnProperty.call(config, "resolveTemplate") ? {resolveTemplate: config.resolveTemplate as HeadlessQuestionTemplateResolver} : {})});
    if (!facade) {turn.withdraw(); return;}
    return Object.freeze({
      read(control) {try {return !closed && captureControl(control)?.current() ? turn.read() : inputUnavailable;} catch {return inputUnavailable;}},
      submit(answer, control) {try {return !closed && captureControl(control)?.current() ? turn.submit(answer) : inputUnavailable;} catch {return inputUnavailable;}},
      prepare(request, control) {
        if (closed || preparing || pending && !settled(pending)) return;
        preparing = true;
        try {
          const input = record(request, ["name", "argumentsJson"]), captured = captureControl(control);
          if (Object.keys(input).length !== 2 || input.name !== HEADLESS_QUESTION_TOOL_NAME || typeof input.argumentsJson !== "string" ||
              Buffer.byteLength(input.argumentsJson, "utf8") > HEADLESS_USER_INPUT_LIMITS.requestBytes ||
              !captured?.current()) return;
          active = captured;
          if (!current()) return;
          const call: Call = {phase: "prepared", clean: true, unknownPublication: false}; pending = call;
          return Object.freeze({async invoke() {
            if (call.phase !== "prepared") throw Error("The original question call is unavailable.");
            call.phase = "running";
            try {
              if (!current()) return refused;
              call.unknownPublication = true;
              const outcome = await facade.call({name: input.name as string, argumentsJson: input.argumentsJson as string},
                {signal: captured.signal, isCurrent: current});
              if (outcome.kind !== "reply") {if (outcome.kind === "not-dispatched") call.unknownPublication = false; return outcome;}
              const state = turn.read();
              if (!("question" in state) || state.kind !== "pending" || !current()) return unconfirmed;
              const question = readHeadlessUserInputQuestionPresentation(state.question);
              const frame = record(JSON.parse(outcome.resultJson), ["ok", "version", "inputRequired"]);
              const required = record(frame.inputRequired, ["templateId", "target"]);
              if (!question || frame.ok !== true || frame.version !== HEADLESS_USER_INPUT_VERSION || outcome.isError ||
                  !readHeadlessUserInputQuestion({...question, target: required.target}, {target: question.target, now: clock(), deadline: original.deadline as number})) return unconfirmed;
              call.unknownPublication = false; call.clean = false;
              call.wait = createOriginalHeadlessUserInputWait({turn, target: question.target, deadline: original.deadline as number, now: clock,
                control: {signal: captured.signal, isCurrent: current}});
              const response = await call.wait.result; call.clean = call.wait.isSettled();
              if (!call.clean || response.kind !== "resolved" || !current()) return unconfirmed;
              // This private result still passes through the original bounded
              // loop's outbound projector before any provider continuation.
              // A recorded answer carries data, never a sharing/action grant.
              return Object.freeze({kind: "reply", isError: false, resultJson: JSON.stringify({ok: true, version: HEADLESS_USER_INPUT_VERSION,
                inputResponse: {target: response.answer.target, status: response.answer.kind === "answer" ? "answered" : "cancelled",
                  ...(response.answer.kind === "answer" ? {values: response.answer.values} : {})}})} as const);
            } catch {return unconfirmed;}
            finally {if (call.wait?.isSettled()) {call.clean = true; call.wait = undefined;} call.phase = "closed";}
          }, async isSettled() {return settled(call);}});
        } catch {return;} finally {preparing = false;}
      },
      withdraw() {
        if (closed) return; closed = true;
        try {const returned: unknown = turn.withdraw(); retired = returned === undefined;
          if (types.isPromise(returned)) void Promise.prototype.then.call(returned, undefined, () => {});
        } catch {retired = false;}
      },
    } satisfies InAppQuestionTurn);
  } catch {return;}
}
