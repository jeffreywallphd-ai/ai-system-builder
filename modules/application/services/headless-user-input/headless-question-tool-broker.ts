import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {HEADLESS_USER_INPUT_LIMITS, HEADLESS_USER_INPUT_VERSION, readHeadlessUserInputFormProposal,
  readHeadlessUserInputQuestionPresentation, type HeadlessUserInputFormProposal, type HeadlessUserInputQuestion} from "../../../contracts/headless";
import {HEADLESS_TOOL_BROKER_LIMITS, type HeadlessToolBrokerPort, type HeadlessToolDescription,
  type HeadlessToolCallContext, type HeadlessToolCallOutcome} from "../../ports/headless-tools";
import type {HeadlessUserInputTurnPort} from "../../ports/headless-user-input";
import {copyOriginalHeadlessUserInputData as copy} from "./headless-user-input-data";

export const HEADLESS_QUESTION_TOOL_NAME = "aisb_request_user_input";
export const HEADLESS_QUESTION_TEMPLATE_IDS = Object.freeze(["workspace", "sources", "data-licenses", "training-settings", "system-details"] as const);
export type HeadlessQuestionTemplateId = typeof HEADLESS_QUESTION_TEMPLATE_IDS[number];
export interface HeadlessQuestionToolTemplate {readonly id: HeadlessQuestionTemplateId; readonly proposal: unknown}
/** Trusted application composition only. No wire-supplied fields or executors.
 * The original question invocation owns this metadata read until it settles. */
export type HeadlessQuestionTemplateResolver = (id: HeadlessQuestionTemplateId, control: HeadlessToolCallContext) =>
  Promise<HeadlessQuestionToolTemplate | undefined>;
const purposes = {workspace: "resource-selection", sources: "resource-selection", "data-licenses": "preferences",
  "training-settings": "configuration", "system-details": "configuration"} as const;
const inputSchemaJson = JSON.stringify({type: "object", properties: {templateId: {type: "string", enum: HEADLESS_QUESTION_TEMPLATE_IDS}},
  required: ["templateId"], additionalProperties: false});
export const HEADLESS_QUESTION_TOOL_DESCRIPTION: HeadlessToolDescription = Object.freeze({name: HEADLESS_QUESTION_TOOL_NAME,
  description: "Ask the person for a missing input using an available app-defined form. Select a template only; the app owns its fields, choices and limits. Answers grant no permission. An unavailable template cannot be replaced with model-defined fields.",
  inputSchemaJson, annotations: Object.freeze({readOnlyHint: false, destructiveHint: false, openWorldHint: false, idempotentHint: false})});
const refused = Object.freeze({kind: "not-dispatched", code: "headless.unavailable"} as const);
const invalid = Object.freeze({kind: "not-dispatched", code: "headless.invalid-request"} as const);
const busy = Object.freeze({kind: "not-dispatched", code: "headless.busy"} as const);
const uncertain = Object.freeze({kind: "unconfirmed", code: "headless.unavailable"} as const);
const aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")?.get;
const turnKeys = ["publish", "read", "submit", "readAnswer", "withdraw", "observeChanges"] as const;
const configKeys = ["broker", "turn", "templates", "isCurrent", "resolveTemplate"] as const;
const NativePromise = Promise, originalThen = Promise.prototype.then;
const originalSpecies = Object.getOwnPropertyDescriptor(NativePromise, Symbol.species);
/** Box fulfillment before resolution. An unknown/modified return stays pending;
 * it supplies neither a then-hook execution nor a settlement witness. */
function resolvedTemplate(read: () => unknown): Promise<{ok: true; value: unknown} | {ok: false}> {
  return new NativePromise(resolve => {
    try {
      const pending = read();
      if (!pending || types.isProxy(pending) || !types.isPromise(pending) || Object.getPrototypeOf(pending) !== NativePromise.prototype) return;
      const own = Object.getOwnPropertyDescriptor(pending, "constructor"), inherited = Object.getOwnPropertyDescriptor(NativePromise.prototype, "constructor"),
        species = Object.getOwnPropertyDescriptor(NativePromise, Symbol.species);
      if (own && (!("value" in own) || own.value !== undefined && own.value !== NativePromise) || !inherited || !("value" in inherited) ||
          inherited.value !== NativePromise || !species || species.get !== originalSpecies?.get || species.set !== originalSpecies?.set ||
          species.value !== originalSpecies?.value) return;
      const modified = !!Object.getOwnPropertyDescriptor(pending, "then");
      Reflect.apply(originalThen, pending, [(value: unknown) => {if (!modified) resolve({ok: true, value});},
        () => {if (!modified) resolve({ok: false});}]);
    } catch {resolve({ok: false});}
  });
}
function record(raw: unknown, keys: readonly string[]) {
  if (types.isProxy(raw)) throw Error("Question tools are unavailable.");
  return readStrictPassiveRecord(raw, keys);
}
function array(raw: unknown, maximum: number): unknown[] {
  if (types.isProxy(raw) || !Array.isArray(raw) || Object.getPrototypeOf(raw) !== Array.prototype ||
      raw.length > maximum || Reflect.ownKeys(raw).length !== raw.length + 1) throw Error("Question tools are unavailable.");
  return Array.from({length: raw.length}, (_, index) => {
    const field = Object.getOwnPropertyDescriptor(raw, String(index));
    if (!field || !("value" in field) || !field.enumerable) throw Error("Question tools are unavailable.");
    return field.value;
  });
}
function description(raw: unknown): HeadlessToolDescription {
  const tool = record(raw, ["name", "description", "inputSchemaJson", "annotations"]);
  const flags = record(tool.annotations, ["readOnlyHint", "destructiveHint", "openWorldHint", "idempotentHint"]);
  if (Object.keys(tool).length !== 4 || typeof tool.name !== "string" || !/^aisb_[a-z_]{1,64}$/.test(tool.name) ||
      typeof tool.description !== "string" || typeof tool.inputSchemaJson !== "string" ||
      tool.description.length > HEADLESS_TOOL_BROKER_LIMITS.discoveryBytes || tool.inputSchemaJson.length > HEADLESS_TOOL_BROKER_LIMITS.discoveryBytes ||
      Object.values(flags).some(value => typeof value !== "boolean")) throw Error("Question tools are unavailable.");
  return Object.freeze({name: tool.name, description: tool.description, inputSchemaJson: tool.inputSchemaJson, annotations: Object.freeze({...flags})});
}
function trueNow(run: () => unknown): boolean {
  try {const result = run();
    if (types.isPromise(result)) {void Promise.prototype.then.call(result, undefined, () => {}); return false;}
    return result === true;
  } catch {return false;}
}
const fits = (value: unknown) => Buffer.byteLength(JSON.stringify(value), "utf8") <= HEADLESS_TOOL_BROKER_LIMITS.discoveryBytes;

/** Pure metadata for the same optional question tool, without constructing a
 * question owner or an executor. Original transport catalogs remain unchanged. */
export function extendHeadlessQuestionToolCatalog(raw: unknown): readonly HeadlessToolDescription[] | undefined {
  try {
    const original = array(raw, HEADLESS_TOOL_BROKER_LIMITS.tools - 1).map(description);
    if (new Set(original.map(tool => tool.name)).size !== original.length || original.some(tool => tool.name === HEADLESS_QUESTION_TOOL_NAME)) return;
    const result = Object.freeze([...original, HEADLESS_QUESTION_TOOL_DESCRIPTION]);
    return fits(result) ? result : undefined;
  } catch {return;}
}

/** Private application composition. No SDK, provider or transport.
 * Host templates are copied forms, never model-selected executors or grants. */
export function createHeadlessQuestionToolBroker(options: {
  readonly broker: HeadlessToolBrokerPort; readonly turn: HeadlessUserInputTurnPort;
  readonly templates: readonly HeadlessQuestionToolTemplate[]; readonly isCurrent: () => boolean;
  readonly resolveTemplate?: HeadlessQuestionTemplateResolver;
}): HeadlessToolBrokerPort | undefined {
  try {
    const config = record(options, configKeys), resolver = config.resolveTemplate;
    const broker = options.broker, turn = options.turn;
    const original = record(broker, ["listTools", "describe", "call"]), owner = record(turn, turnKeys);
    if (Object.keys(config).length !== 4 + (Object.prototype.hasOwnProperty.call(config, "resolveTemplate") ? 1 : 0) ||
        Object.prototype.hasOwnProperty.call(config, "resolveTemplate") && (typeof resolver !== "function" || types.isProxy(resolver)) ||
        Object.keys(original).length !== 3 || ![5, 6].includes(Object.keys(owner).length) ||
        turnKeys.slice(0, 5).some(key => typeof owner[key] !== "function") ||
        [config.isCurrent, ...Object.values(original), ...Object.values(owner)].some(value => typeof value !== "function" || types.isProxy(value))) return;
    const source = array(config.templates, HEADLESS_QUESTION_TEMPLATE_IDS.length);
    if (resolver ? source.length !== 0 : source.length < 1) return;
    const templates = new Map<HeadlessQuestionTemplateId, HeadlessUserInputFormProposal>();
    for (const item of source) {
      const selected = record(item, ["id", "proposal"]), id = selected.id as HeadlessQuestionTemplateId;
      const proposal = readHeadlessUserInputFormProposal(copy(selected.proposal));
      if (Object.keys(selected).length !== 2 || !HEADLESS_QUESTION_TEMPLATE_IDS.includes(id) || templates.has(id) || !proposal || proposal.purpose !== purposes[id]) return;
      templates.set(id, proposal);
    }
    const fixed = () => {
      try {
        const latest = record(options, configKeys);
        const latestOwner = record(turn, turnKeys);
        return Object.keys(latest).length === Object.keys(config).length && Object.entries(config).every(([key, value]) => latest[key] === value) &&
          Object.entries(original).every(([key, value]) => record(broker, ["listTools", "describe", "call"])[key] === value) &&
          Object.keys(latestOwner).length === Object.keys(owner).length && Object.entries(owner).every(([key, value]) => latestOwner[key] === value);
      } catch {return false;}
    };
    const live = () => fixed() && trueNow(() => Reflect.apply(config.isCurrent as Function, options, [])) && fixed();
    let reading = false, asking = false, uncertainCall = false;
    const unconfirmed = () => {uncertainCall = true; return uncertain;};
    let pending: {templateId: HeadlessQuestionTemplateId; question: HeadlessUserInputQuestion} | undefined;
    const toolList = () => {
      const result = extendHeadlessQuestionToolCatalog(Reflect.apply(original.listTools as Function, broker, []));
      return result && live() ? result : undefined;
    };
    const read = () => {
      const result = record(copy(Reflect.apply(owner.read as Function, turn, [])), ["kind", "question"]);
      if (result.kind === "empty" || result.kind === "unavailable" || result.kind === "capacity")
        return Object.keys(result).length === 1 ? {kind: result.kind} : undefined;
      const question = readHeadlessUserInputQuestionPresentation(result.question);
      return Object.keys(result).length === 2 && question && ["pending", "answered", "cancelled"].includes(result.kind as string) ? {kind: result.kind, question} : undefined;
    };
    const metadata = (templateId: HeadlessQuestionTemplateId, question: HeadlessUserInputQuestion): HeadlessToolCallOutcome => Object.freeze({kind: "reply", isError: false,
      resultJson: JSON.stringify({ok: true, version: HEADLESS_USER_INPUT_VERSION, inputRequired: {templateId, target: question.target}})});
    const brokerPort: HeadlessToolBrokerPort = {
      listTools() {
        if (reading || asking || uncertainCall) return;
        reading = true; try {return live() ? toolList() : undefined;} catch {return;} finally {reading = false;}
      },
      describe(selection) {
        if (reading || asking || uncertainCall) return;
        reading = true;
        try {
          if (!live()) return;
          const selected = record(copy(selection), ["toolNames", "guideIds"]);
          if (Object.keys(selected).length !== 2 || !Array.isArray(selected.toolNames) || !Array.isArray(selected.guideIds) ||
              selected.toolNames.length > HEADLESS_TOOL_BROKER_LIMITS.tools || new Set(selected.toolNames).size !== selected.toolNames.length) return;
          const names = selected.toolNames, guideIds = selected.guideIds;
          const originalSelection = {toolNames: names.filter(name => name !== HEADLESS_QUESTION_TOOL_NAME), guideIds};
          const base = record(Reflect.apply(original.describe as Function, broker, [originalSelection]), ["tools", "guides"]), listed = toolList();
          if (Object.keys(base).length !== 2 || !listed) return;
          const originalTools = array(base.tools, HEADLESS_TOOL_BROKER_LIMITS.tools - 1).map(description);
          if (originalTools.length !== originalSelection.toolNames.length || originalTools.some((tool, index) =>
              tool.name !== originalSelection.toolNames[index] || JSON.stringify(tool) !== JSON.stringify(listed.find(item => item.name === tool.name)))) return;
          const guides = array(base.guides, 5).map((raw, index) => {
            const guide = record(raw, ["id", "text"]);
            if (Object.keys(guide).length !== 2 || guide.id !== guideIds[index] || typeof guide.text !== "string" ||
                guide.text.length > HEADLESS_TOOL_BROKER_LIMITS.discoveryBytes) throw Error("Question tools are unavailable.");
            return Object.freeze({id: guide.id, text: guide.text});
          });
          if (guides.length !== guideIds.length) return;
          const result = {tools: names.map(name => listed.find(tool => tool.name === name)), guides};
          if (result.tools.some(tool => !tool) || !fits(result) || !live()) return;
          return result as ReturnType<HeadlessToolBrokerPort["describe"]>;
        } catch {return;} finally {reading = false;}
      },
      async call(request, context: HeadlessToolCallContext) {
        let entered = false;
        if (uncertainCall) return refused;
        if (asking || reading) return busy;
        asking = true;
        try {
          const args = record(request, ["name", "argumentsJson"]), control = record(context, ["signal", "isCurrent"]);
          if (Object.keys(args).length !== 2 || Object.keys(control).length !== 2 || typeof control.isCurrent !== "function" || types.isProxy(control.isCurrent) || !aborted) return invalid;
          const current = () => live() && !aborted.call(control.signal) && trueNow(() => Reflect.apply(control.isCurrent as Function, context, [])) &&
            live() && record(context, ["signal", "isCurrent"]).signal === control.signal && record(context, ["signal", "isCurrent"]).isCurrent === control.isCurrent;
          if (!current() || !toolList()) return refused;
          let id: HeadlessQuestionTemplateId | undefined;
          if (args.name === HEADLESS_QUESTION_TOOL_NAME) {
            if (typeof args.argumentsJson !== "string" || Buffer.byteLength(args.argumentsJson, "utf8") > HEADLESS_USER_INPUT_LIMITS.requestBytes) return invalid;
            const selection = record(JSON.parse(args.argumentsJson), ["templateId"]);
            id = selection.templateId as HeadlessQuestionTemplateId;
            if (Object.keys(selection).length !== 1 || !HEADLESS_QUESTION_TEMPLATE_IDS.includes(id) || !resolver && !templates.has(id)) return invalid;
          }
          const status = read(); if (!current() || !status || status.kind === "unavailable" || status.kind === "capacity") return refused;
          if (args.name !== HEADLESS_QUESTION_TOOL_NAME) {
            if (status.kind === "pending") return busy;
            // The original broker still owns dispatch, uncertain effects and
            // settlement. Do not reinterpret or retry its returned outcome.
            entered = true;
            const outcome: HeadlessToolCallOutcome = await Reflect.apply(original.call as Function, broker, [request, context]);
            const data = record(outcome, ["kind", "code", "resultJson", "isError"]);
            if (data.kind === "unconfirmed") uncertainCall = true;
            if (!["reply", "not-dispatched", "unconfirmed"].includes(data.kind as string)) return unconfirmed();
            return outcome;
          }
          if (!id) return invalid;
          if (status.kind === "pending") return pending?.templateId === id && JSON.stringify(status.question) === JSON.stringify(pending.question) ? metadata(id, status.question!) : busy;
          let proposal = templates.get(id);
          if (resolver) {
            const resolved = await resolvedTemplate(() => Reflect.apply(resolver as Function, options, [id, Object.freeze({signal: control.signal, isCurrent: current})]));
            if (!current() || !resolved.ok || resolved.value === undefined) return refused;
            const selected = record(resolved.value, ["id", "proposal"]);
            proposal = readHeadlessUserInputFormProposal(copy(selected.proposal));
            if (Object.keys(selected).length !== 2 || selected.id !== id || !proposal || proposal.purpose !== purposes[id]) return invalid;
            const latest = read();
            if (!current() || !latest || latest.kind !== status.kind) return refused;
          }
          if (!proposal) return invalid;
          entered = true;
          const published = record(copy(Reflect.apply(owner.publish as Function, turn, [proposal])), ["kind", "question"]);
          if (!current()) return unconfirmed();
          // Only capacity is returned by the original owner before mutation.
          // Even unavailable can follow publication and a final source change.
          if (published.kind === "capacity" && Object.keys(published).length === 1) return refused;
          if (published.kind !== "pending" || Object.keys(published).length !== 2) return unconfirmed();
          const question = readHeadlessUserInputQuestionPresentation(published.question);
          if (!question || question.kind !== "form" || JSON.stringify({kind: question.kind, purpose: question.purpose, title: question.title,
            explanation: question.explanation, fields: question.fields}) !== JSON.stringify(proposal)) return unconfirmed();
          pending = {templateId: id, question};
          return metadata(id, question);
        } catch {return entered ? unconfirmed() : invalid;} finally {asking = false;}
      },
    };
    return live() && toolList() ? Object.freeze(brokerPort) : undefined;
  } catch {return;}
}
