import {types} from "node:util";
import {AsyncLocalStorage} from "node:async_hooks";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {normalizeAssistantModelSelection} from "../../../contracts/settings";
import {isHeadlessHostIncarnationId} from "../../../contracts/headless";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import type {HeadlessAutomationOwner, HeadlessAutomationInvocation, HeadlessAutomationCallOutcome,
  DurableAutomationAdmissionPort, DurableAutomationLease} from "../../ports/headless-automation";
import type {HeadlessToolBrokerPort, HeadlessToolDescription, HeadlessToolCallContext, HeadlessToolCallOutcome} from "../../ports/headless-tools";
import {HEADLESS_TOOL_BROKER_LIMITS} from "../../ports/headless-tools";
import type {FrontierAssistantProviderPort, FrontierAssistantConversationDefinition, FrontierAssistantInput,
  FrontierAssistantReplyControl, FrontierAssistantSessionLimits, FrontierAssistantOutboundContext,
  FrontierAssistantOutboundProjectionPort, FrontierAssistantToolInvocationPort, FrontierAssistantSession,
  FrontierAssistantSessionOutcome, FrontierAssistantFailureCode} from "../../ports/frontier-assistant";
import type {FrontierAssistantToolResultOrigin} from "../../ports/frontier-assistant/frontier-assistant-session.port";

export const ASSISTANT_LOOP_CEILINGS = Object.freeze({contextBytes: HEADLESS_TOOL_BROKER_LIMITS.discoveryBytes, userBytes: 32 * 1024,
  textBytes: 64 * 1024, argumentBytes: 16 * 1024, resultBytes: 128 * 1024, tools: HEADLESS_TOOL_BROKER_LIMITS.tools,
  providerCalls: 32, toolSteps: 31, allocatedOutputTokens: 32 * 8192, outputTokensPerCall: 8192, turnMs: 180_000});
const identityKeys = ["hostIncarnationId", "organizationId", "workspaceId", "principalId", "registeredClientId", "automationId"] as const;
const invalid = () => new Error("Assistant request is unavailable.");
const bytes = (value: string) => Buffer.byteLength(value, "utf8");
const text = (value: unknown, limit: number, empty = false): value is string => typeof value === "string" &&
  (empty || value.length > 0) && value.length <= limit && bytes(value) <= limit;
const opaque = (value: unknown): value is string => text(value, 512) && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
function passive(value: unknown, fields: readonly string[]) {
  if (types.isProxy(value)) throw invalid(); return readStrictPassiveRecord(value, fields);
}
/** Optional private source signal, never a request or native-completion proof. */
function retainedSourceHook(options: object, key = "retainUnconfirmedOriginal"): (() => boolean) | undefined {
  for (let at: object | null = options, depth = 0; at; at = Object.getPrototypeOf(at), depth++) {
    if (depth >= 8 || types.isProxy(at)) throw invalid();
    const field = Object.getOwnPropertyDescriptor(at, key);
    if (!field) continue;
    if (at !== options || !("value" in field) || typeof field.value !== "function" ||
        types.isProxy(field.value) || types.isAsyncFunction(field.value)) throw invalid();
    return field.value;
  }
}
function originalControl(source: object, key = "controlTask"): Function | undefined {
  if (types.isProxy(source)) throw invalid();
  const field = Object.getOwnPropertyDescriptor(source, key);
  if (field && (!("value" in field) || field.value !== undefined &&
      (typeof field.value !== "function" || types.isProxy(field.value))) || !field && key in source) throw invalid();
  return field?.value;
}
/** Required original methods can be class methods. Inspect descriptors without
 * executing accessors or consulting a function's possibly replaced bind. */
function originalLeaseMethod(source: unknown, key: "call" | "retire"): Function {
  if (!source || typeof source !== "object") throw invalid();
  for (let at: object | null = source, depth = 0; at; at = Object.getPrototypeOf(at), depth++) {
    if (depth >= 8 || types.isProxy(at)) throw invalid();
    const field = Object.getOwnPropertyDescriptor(at, key);
    if (!field) continue;
    if (!("value" in field) || typeof field.value !== "function" || types.isProxy(field.value)) throw invalid();
    return field.value;
  }
  throw invalid();
}
function synchronousTrue(read: () => unknown) {
  try {const result = read(); if (types.isPromise(result)) {void Promise.prototype.then.call(result, undefined, () => {}); return false;}
    return result === true;} catch {return false;}
}
const NativePromise = Promise, nativeThen = Promise.prototype.then;
const nativeSpecies = Object.getOwnPropertyDescriptor(NativePromise, Symbol.species);
function originalCompletion(read: () => unknown): Promise<boolean> {
  return new NativePromise(resolve => {
    try {
      const value = read();
      if (!value || types.isProxy(value) || !types.isPromise(value) || Object.getPrototypeOf(value) !== NativePromise.prototype) return resolve(false);
      const own = Object.getOwnPropertyDescriptor(value, "constructor"), inherited = Object.getOwnPropertyDescriptor(NativePromise.prototype, "constructor"),
        species = Object.getOwnPropertyDescriptor(NativePromise, Symbol.species);
      if (own && (!("value" in own) || own.value !== undefined && own.value !== NativePromise) ||
          !inherited || !("value" in inherited) || inherited.value !== NativePromise || !species ||
          species.get !== nativeSpecies?.get || species.set !== nativeSpecies?.set || species.value !== nativeSpecies?.value) return resolve(false);
      Reflect.apply(nativeThen, value, [(result: unknown) => resolve(result === true), () => resolve(false)]);
      if (Object.getOwnPropertyDescriptor(value, "then")) resolve(false);
    } catch {resolve(false);}
  });
}
/** Box private results before Promise resolution; never assimilate result data. */
function originalControlResult(read: () => unknown): Promise<{ok: true; value: unknown} | {ok: false}> {
  return new NativePromise(resolve => {
    try {
      const value = read();
      if (!value || types.isProxy(value) || !types.isPromise(value) || Object.getPrototypeOf(value) !== NativePromise.prototype) return resolve({ok: false});
      const own = Object.getOwnPropertyDescriptor(value, "constructor"), inherited = Object.getOwnPropertyDescriptor(NativePromise.prototype, "constructor"),
        species = Object.getOwnPropertyDescriptor(NativePromise, Symbol.species);
      if (own && (!("value" in own) || own.value !== undefined && own.value !== NativePromise) ||
          !inherited || !("value" in inherited) || inherited.value !== NativePromise || !species ||
          species.get !== nativeSpecies?.get || species.set !== nativeSpecies?.set || species.value !== nativeSpecies?.value) return resolve({ok: false});
      Reflect.apply(nativeThen, value, [(result: unknown) => resolve({ok: true, value: result}), () => resolve({ok: false})]);
      if (Object.getOwnPropertyDescriptor(value, "then")) resolve({ok: false});
    } catch {resolve({ok: false});}
  });
}
const refusedControl = Object.freeze({kind: "not-dispatched", code: "headless.unavailable"} as const);
const unknownControl = Object.freeze({kind: "unconfirmed", code: "headless.unavailable"} as const);
function copiedControlOutcome(raw: unknown): HeadlessToolCallOutcome {
  const value = passive(raw, ["kind", "code", "resultJson", "isError"]);
  if (value.kind === "reply" && Object.keys(value).length === 3 && text(value.resultJson, ASSISTANT_LOOP_CEILINGS.resultBytes) && typeof value.isError === "boolean") {
    JSON.parse(value.resultJson); return Object.freeze({kind: "reply", resultJson: value.resultJson, isError: value.isError});
  }
  if (value.kind === "not-dispatched" && Object.keys(value).length === 2 &&
      (value.code === "headless.unavailable" || value.code === "headless.invalid-request" || value.code === "headless.busy")) return Object.freeze({kind: value.kind, code: value.code});
  if (value.kind === "unconfirmed" && Object.keys(value).length === 2 && value.code === "headless.unavailable") return unknownControl;
  throw invalid();
}
const failure = (kind: "not-dispatched" | "failed" | "unconfirmed", code: FrontierAssistantFailureCode = "assistant.unavailable"):
  FrontierAssistantSessionOutcome => Object.freeze({kind, code});
function integer(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
}
function copyTools(value: unknown): readonly HeadlessToolDescription[] {
  if (types.isProxy(value) || !Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype ||
      value.length > ASSISTANT_LOOP_CEILINGS.tools || Reflect.ownKeys(value).length !== value.length + 1) throw invalid();
  const tools: HeadlessToolDescription[] = [], names = new Set<string>();
  for (let at = 0; at < value.length; at++) {
    const entry = Object.getOwnPropertyDescriptor(value, String(at));
    if (!entry || !("value" in entry) || !entry.enumerable) throw invalid();
    const tool = passive(entry.value, ["name", "description", "inputSchemaJson", "annotations"]);
    if (!text(tool.name, 70) || !/^aisb_[a-z_]{1,64}$/.test(tool.name) || names.has(tool.name) ||
        !text(tool.description, ASSISTANT_LOOP_CEILINGS.userBytes) || !text(tool.inputSchemaJson, ASSISTANT_LOOP_CEILINGS.contextBytes)) throw invalid();
    const flags = passive(tool.annotations, ["readOnlyHint", "destructiveHint", "openWorldHint", "idempotentHint"]);
    if (Object.values(flags).some(v => typeof v !== "boolean")) throw invalid();
    names.add(tool.name); tools.push(Object.freeze({name: tool.name, description: tool.description,
      inputSchemaJson: tool.inputSchemaJson, annotations: Object.freeze(flags)}));
  }
  return Object.freeze(tools);
}
function copiedInput(raw: unknown, expected?: FrontierAssistantInput): FrontierAssistantInput {
  const value = passive(raw, ["kind", "text", "callId", "resultJson", "isError"]);
  if (value.kind === "user" && Object.keys(value).length === 2 && text(value.text, ASSISTANT_LOOP_CEILINGS.userBytes) && (!expected || expected.kind === "user"))
    return Object.freeze({kind: "user", text: value.text});
  if (value.kind === "tool-result" && Object.keys(value).length === 4 && expected?.kind === "tool-result" &&
      value.callId === expected.callId && value.isError === expected.isError && text(value.resultJson, ASSISTANT_LOOP_CEILINGS.resultBytes)) {
    JSON.parse(value.resultJson); return Object.freeze({kind: "tool-result", callId: expected.callId, resultJson: value.resultJson, isError: expected.isError});
  }
  throw invalid();
}

/** Private application orchestration. Hosts must qualify the supplied original
 * outbound/broker/background owners before selecting this in production. */
export function createBoundedFrontierAssistantSession(options: {
  readonly owner: HeadlessAutomationOwner; readonly provider: FrontierAssistantProviderPort;
  readonly definition: FrontierAssistantConversationDefinition; readonly broker: HeadlessToolBrokerPort;
  readonly outbound: FrontierAssistantOutboundProjectionPort; readonly tools: FrontierAssistantToolInvocationPort;
  readonly admission: DurableAutomationAdmissionPort; readonly limits: FrontierAssistantSessionLimits;
  /** Host-private notification of this source's acknowledged unretired custody. */
  readonly retainUnconfirmedOriginal?: () => boolean;
  /** Original owner business authority, separate from provider/key/turn lifetime.
   * Absence denies task controls; it never restores a provider protocol. */
  readonly isTaskControlCurrent?: () => boolean;
}): FrontierAssistantSession | undefined {
  try {
    const retainOriginal = retainedSourceHook(options), taskCurrent = retainedSourceHook(options, "isTaskControlCurrent");
    const Controller = AbortController, combine = AbortSignal.any?.bind(AbortSignal);
    const signalAborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")?.get;
    if (!combine || !signalAborted) return;
    const {owner, provider, broker, outbound, tools, admission} = options;
    const ownerCurrentMethod = owner.isCurrent, grantCurrentMethod = outbound.isCurrent, projectMethod = outbound.projectInput,
      prepareMethod = tools.prepare, acquireMethod = admission.acquire, listMethod = broker.listTools, createMethod = provider.createConversation;
    const ownerCurrent = ownerCurrentMethod.bind(owner), grantCurrent = grantCurrentMethod.bind(outbound), project = projectMethod.bind(outbound),
      prepare = prepareMethod.bind(tools), acquire = acquireMethod.bind(admission), list = listMethod.bind(broker), create = createMethod.bind(provider);
    const identity = Object.freeze({hostIncarnationId: owner.hostIncarnationId, organizationId: owner.organizationId, workspaceId: owner.workspaceId,
      principalId: owner.principalId, registeredClientId: owner.registeredClientId, automationId: owner.automationId});
    if (!isHeadlessHostIncarnationId(identity.hostIncarnationId) || !isHeadlessHostIncarnationId(identity.automationId) ||
        !isOrganizationId(identity.organizationId) || !isWorkspaceId(identity.workspaceId) || !opaque(identity.principalId) || !opaque(identity.registeredClientId)) return;
    const binding = outbound.binding, originalBindingOwner = binding.owner;
    const raw = passive(options.definition, ["modelId", "instructions", "tools", "maxOutputTokens", "timeoutMs"]);
    const selected = normalizeAssistantModelSelection({provider: provider.provider, modelId: raw.modelId});
    if (!selected || binding.provider !== selected.provider || binding.modelId !== selected.modelId ||
        !identityKeys.every(key => originalBindingOwner[key] === identity[key]) || !opaque(binding.credentialRevision) || !opaque(binding.grantRevision)) return;
    const available = copyTools(list());
    const descriptions = copyTools(raw.tools), byName = new Map(available.map(tool => [tool.name, JSON.stringify(tool)]));
    if (descriptions.some(tool => byName.get(tool.name) !== JSON.stringify(tool)) || !text(raw.instructions, ASSISTANT_LOOP_CEILINGS.userBytes) ||
        !integer(raw.maxOutputTokens, 1, ASSISTANT_LOOP_CEILINGS.outputTokensPerCall) || !integer(raw.timeoutMs, 1000, ASSISTANT_LOOP_CEILINGS.turnMs)) return;
    const definition = Object.freeze({modelId: selected.modelId, instructions: raw.instructions, tools: descriptions,
      maxOutputTokens: raw.maxOutputTokens, timeoutMs: raw.timeoutMs});
    const l = passive(options.limits, ["maximumProviderCalls", "maximumToolSteps", "maximumAllocatedOutputTokens", "maximumTurnDurationMs"]);
    if (!integer(l.maximumProviderCalls, 1, ASSISTANT_LOOP_CEILINGS.providerCalls) || !integer(l.maximumToolSteps, 0, ASSISTANT_LOOP_CEILINGS.toolSteps) ||
        !integer(l.maximumAllocatedOutputTokens, definition.maxOutputTokens, ASSISTANT_LOOP_CEILINGS.allocatedOutputTokens) ||
        !integer(l.maximumTurnDurationMs, 1000, ASSISTANT_LOOP_CEILINGS.turnMs) || definition.timeoutMs > l.maximumTurnDurationMs) return;
    const limits = Object.freeze(l) as unknown as FrontierAssistantSessionLimits;
    const context: FrontierAssistantOutboundContext = Object.freeze({owner: identity, provider: selected.provider,
      modelId: selected.modelId, credentialRevision: binding.credentialRevision, grantRevision: binding.grantRevision, definition, limits});
    if (bytes(JSON.stringify(context)) > ASSISTANT_LOOP_CEILINGS.contextBytes) return;
    let phase: "idle" | "busy" | "closed" | "uncertain" = "idle", uncertain = false, pending = 0, calls = 0, steps = 0, allocated = 0, generation = 0;
    const closed = () => phase === "closed";
    let active: AbortController | undefined;
    type OriginalLease = {readonly retire: DurableAutomationLease["retire"]; retired: boolean; unbound: boolean; notified: boolean;
      control?: (request: unknown, context: HeadlessToolCallContext) => unknown; controlFixed?: () => boolean};
    let originalLeaseCustody: OriginalLease | undefined, settlementObservation: Promise<boolean> | undefined, settlementFault = false;
    const observingSettlement = new AsyncLocalStorage<boolean>();
    const sourcesFixed = () => {
      try {return options.owner === owner && options.provider === provider && options.broker === broker && options.tools === tools && options.admission === admission &&
        owner.isCurrent === ownerCurrentMethod &&
        identityKeys.every(key => owner[key] === identity[key] && originalBindingOwner[key] === identity[key]) &&
        provider.provider === selected.provider && provider.createConversation === createMethod && broker.listTools === listMethod &&
        outbound.binding === binding && binding.owner === originalBindingOwner && binding.provider === context.provider && binding.modelId === context.modelId &&
        binding.credentialRevision === context.credentialRevision && binding.grantRevision === context.grantRevision &&
        outbound.isCurrent === grantCurrentMethod && outbound.projectInput === projectMethod && tools.prepare === prepareMethod && admission.acquire === acquireMethod &&
        retainedSourceHook(options) === retainOriginal && retainedSourceHook(options, "isTaskControlCurrent") === taskCurrent;
      } catch {return false;}
    };
    const current = () => {
      const same = () => phase !== "closed" && phase !== "uncertain" && sourcesFixed();
      return same() && synchronousTrue(ownerCurrent) && synchronousTrue(grantCurrent) && same();
    };
    if (!current()) return;
    const conversation = create(definition, current); if (!conversation || !current()) return;
    const reply = conversation.reply.bind(conversation), observeProvider = conversation.isSettled.bind(conversation), closeProvider = conversation.close.bind(conversation);
    const allowedNames = new Set(descriptions.map(tool => tool.name));
    const stop = () => {phase = "closed"; generation++; active?.abort(); try {closeProvider();} catch {uncertain = true;}};
    return Object.freeze({
      async submit(value: string, control: FrontierAssistantReplyControl): Promise<FrontierAssistantSessionOutcome> {
        if (phase === "busy") return failure("not-dispatched", "assistant.busy");
        if (phase === "uncertain") return failure("unconfirmed");
        if (phase === "closed") return failure("not-dispatched");
        // Reserve the session before any caller callback can reenter it.
        phase = "busy"; generation++;
        let input: FrontierAssistantInput, caller: () => boolean, notify: ((text: string) => void) | undefined, external: AbortSignal;
        try {
          input = copiedInput({kind: "user", text: value}); caller = control.isCurrent.bind(control); notify = control.onText?.bind(control); external = control.signal;
          if (!current() || !synchronousTrue(caller) || signalAborted.call(external) === true) {stop(); return failure("not-dispatched");}
        } catch {stop(); return failure("not-dispatched", "assistant.invalid-request");}
        let own: AbortController, signal: AbortSignal;
        try {own = new Controller(); signal = combine([external, own.signal]); signalAborted.call(signal); active = own;}
        catch {stop(); return failure("not-dispatched", "assistant.invalid-request");}
        const live = () => current() && synchronousTrue(caller) && !signal.aborted;
        let interrupt!: (value: FrontierAssistantSessionOutcome) => void;
        const interrupted = new Promise<FrontierAssistantSessionOutcome>(resolve => {interrupt = resolve;});
        const onAbort = () => {uncertain = true; if (!closed()) phase = "uncertain"; interrupt(failure("unconfirmed"));};
        let timer: ReturnType<typeof setTimeout>;
        try {signal.addEventListener("abort", onAbort, {once: true}); timer = setTimeout(() => own.abort(), limits.maximumTurnDurationMs);}
        catch {
          try {signal.removeEventListener("abort", onAbort);} catch {uncertain = true;}
          stop(); return failure(uncertain ? "unconfirmed" : "not-dispatched", "assistant.invalid-request");
        }
        let outputBytes = 0;
        const onText = (part: string) => {
          if (!live() || !text(part, ASSISTANT_LOOP_CEILINGS.textBytes, true) || (outputBytes += bytes(part)) > ASSISTANT_LOOP_CEILINGS.textBytes) throw invalid();
          const returned: unknown = notify?.(part);
          if (types.isPromise(returned)) {void Promise.prototype.then.call(returned, undefined, () => {}); throw invalid();}
          if (!live()) throw invalid();
        };
        const run = async (): Promise<FrontierAssistantSessionOutcome> => {
          // No previous turn's retired capability can prove this acquisition.
          // Clear it before any current-turn admission callback or await.
          originalLeaseCustody = undefined;
          pending++; let lease: DurableAutomationLease | undefined, custody: OriginalLease | undefined, unsafe = false, effectPending = false, preparing = false;
          let origin: FrontierAssistantToolResultOrigin | undefined;
          let result: FrontierAssistantSessionOutcome = failure("not-dispatched");
          try {
            const capturedOwner = Object.freeze({...identity, isCurrent: live});
            unsafe = true;
            const observedAdmission = await originalControlResult(() => acquire(capturedOwner));
            if (!observedAdmission.ok) throw invalid();
            const admitted = passive(observedAdmission.value, ["kind", "lease"]);
            if (admitted.kind !== "admitted") {
              if (Object.keys(admitted).length !== 1 || !["busy", "unavailable", "unconfirmed"].includes(admitted.kind as string)) throw invalid();
              unsafe = admitted.kind === "unconfirmed";
              result = failure(unsafe ? "unconfirmed" : "not-dispatched", admitted.kind === "busy" ? "assistant.busy" : "assistant.unavailable");
            } else {
              if (Object.keys(admitted).length !== 2) throw invalid();
              const originalLease = admitted.lease;
              const originalCall = originalLeaseMethod(originalLease, "call"), originalRetire = originalLeaseMethod(originalLease, "retire");
              const fixed = () => originalLeaseMethod(originalLease, "call") === originalCall && originalLeaseMethod(originalLease, "retire") === originalRetire;
              const unsupported = (): never => {if (custody) custody.unbound = true; throw invalid();};
              lease = Object.freeze({
                async call<T>(invocation: HeadlessAutomationInvocation<T>, signal: AbortSignal): Promise<HeadlessAutomationCallOutcome<T>> {
                  try {
                    if (!fixed()) return unsupported();
                    const observed = await originalControlResult(() => Reflect.apply(originalCall, originalLease, [invocation, signal]));
                    if (!observed.ok || !fixed()) return unsupported();
                    const result = passive(observed.value, ["kind", "value"]);
                    if (result.kind === "settled" && Object.keys(result).length === 2) return Object.freeze({kind: "settled", value: result.value as T});
                    if (Object.keys(result).length === 1 && (result.kind === "not-dispatched" || result.kind === "busy" || result.kind === "unconfirmed"))
                      return Object.freeze({kind: result.kind});
                    return unsupported();
                  } catch {return unsupported();}
                },
                async retire(): ReturnType<DurableAutomationLease["retire"]> {
                  try {
                    if (!fixed()) return unsupported();
                    const observed = await originalControlResult(() => Reflect.apply(originalRetire, originalLease, []));
                    if (!observed.ok || !fixed() || observed.value !== "retired" && observed.value !== "denied" && observed.value !== "unconfirmed") return unsupported();
                    return observed.value;
                  } catch {return unsupported();}
                },
              });
              custody = {retire: lease.retire, retired: false, unbound: false, notified: false}; originalLeaseCustody = custody;
              preparing = true;
              const controlTask = originalControl(originalLease as object);
              if (controlTask) {
                custody.controlFixed = () => fixed() && originalControl(originalLease as object) === controlTask;
                custody.control = (request, context) => Reflect.apply(controlTask, originalLease, [request, context]);
              }
              preparing = false;
              unsafe = false;
              while (live()) {
                const projected = await project(context, input, {signal, isCurrent: live}, origin); if (!live()) break;
                if (!projected) {result = failure("not-dispatched"); break;}
                const approved = copiedInput(projected, input);
                if (calls >= limits.maximumProviderCalls || allocated + definition.maxOutputTokens > limits.maximumAllocatedOutputTokens) {
                  result = failure("failed", "assistant.limit"); break;
                }
                calls++; allocated += definition.maxOutputTokens;
                effectPending = true;
                const response = await lease.call({invoke: () => reply(approved, {signal, isCurrent: live, onText}), isSettled: observeProvider}, signal);
                effectPending = false;
                if (response.kind !== "settled") {unsafe = response.kind !== "not-dispatched"; result = failure(unsafe ? "unconfirmed" : "not-dispatched"); break;}
                if (!live()) break;
                const outcome = response.value;
                if (outcome.kind !== "tool-call") {unsafe = outcome.kind === "unconfirmed"; result = outcome; break;}
                if (!text(outcome.text, ASSISTANT_LOOP_CEILINGS.textBytes, true) || !text(outcome.call.id, 2048) ||
                    !allowedNames.has(outcome.call.name) || !text(outcome.call.argumentsJson, ASSISTANT_LOOP_CEILINGS.argumentBytes)) throw invalid();
                const argumentsValue: unknown = JSON.parse(outcome.call.argumentsJson);
                if (!argumentsValue || typeof argumentsValue !== "object" || Array.isArray(argumentsValue)) throw invalid();
                if (steps >= limits.maximumToolSteps || calls >= limits.maximumProviderCalls ||
                    allocated + definition.maxOutputTokens > limits.maximumAllocatedOutputTokens) {result = failure("failed", "assistant.limit"); break;}
                steps++;
                const request = Object.freeze({name: outcome.call.name, argumentsJson: outcome.call.argumentsJson});
                const toolControl: HeadlessToolCallContext = Object.freeze({signal, isCurrent: live});
                preparing = true;
                const invocation = prepare(request, toolControl);
                if (types.isPromise(invocation)) {void Promise.prototype.then.call(invocation, undefined, () => {}); unsafe = true; throw invalid();}
                if (!invocation || !live()) {preparing = false; break;}
                const invokeMethod = invocation.invoke, observeMethod = invocation.isSettled, controlMethod = originalControl(invocation);
                const originalTool = Object.freeze({invoke: invokeMethod.bind(invocation), isSettled: observeMethod.bind(invocation),
                  ...(controlMethod ? {controlTask(request: unknown, active: HeadlessToolCallContext) {
                    if (originalControl(invocation, "invoke") !== invokeMethod || originalControl(invocation, "isSettled") !== observeMethod || originalControl(invocation) !== controlMethod) throw invalid();
                    return Reflect.apply(controlMethod, invocation, [request, active]);
                  }} : {})});
                preparing = false;
                effectPending = true;
                const called = await lease.call(originalTool, signal);
                effectPending = false;
                if (called.kind !== "settled") {unsafe = called.kind !== "not-dispatched"; result = failure(unsafe ? "unconfirmed" : "not-dispatched"); break;}
                if (!live()) break;
                if (called.value.kind !== "reply") {unsafe = called.value.kind === "unconfirmed"; result = failure(unsafe ? "unconfirmed" : "not-dispatched"); break;}
                input = copiedInput({kind: "tool-result", callId: outcome.call.id, resultJson: called.value.resultJson, isError: called.value.isError},
                  {kind: "tool-result", callId: outcome.call.id, resultJson: "{}", isError: called.value.isError});
                origin = request;
              }
            }
          } catch {
            if (preparing && custody) {custody.unbound = true; unsafe = true;}
            unsafe ||= effectPending; result = failure("failed", "assistant.invalid-response");
          }
          finally {
            if (lease && !unsafe) {try {
              const retired = await lease.retire();
              if (retired !== "retired") {unsafe = true; if (retired !== "unconfirmed" && custody) custody.unbound = true;}
              else if (custody) custody.retired = true;
            } catch {unsafe = true; if (custody) custody.unbound = true;}}
            if (unsafe) uncertain = true;
            if (custody && !custody.retired && !custody.notified && retainOriginal) {
              custody.notified = true;
              try {
                if (retainedSourceHook(options) !== retainOriginal) throw invalid();
                const acknowledged: unknown = Reflect.apply(retainOriginal, options, []);
                if (types.isPromise(acknowledged)) void originalCompletion(() => acknowledged);
                if (acknowledged !== true || retainedSourceHook(options) !== retainOriginal) throw invalid();
              } catch {custody.unbound = true; settlementFault = uncertain = true;}
            }
            // Keep the existing whole-run pending fence through notification,
            // including a late return after the public turn already aborted.
            pending--;
          }
          return uncertain ? failure("unconfirmed") : result;
        };
        const original = run(); void original.catch(() => {});
        let result: FrontierAssistantSessionOutcome;
        try {result = await Promise.race([original, interrupted]);}
        catch {uncertain = true; result = failure("unconfirmed");}
        finally {clearTimeout(timer); signal.removeEventListener("abort", onAbort); if (active === own) active = undefined;}
        if (uncertain || pending !== 0) {uncertain = true; if (!closed()) phase = "uncertain"; return failure("unconfirmed");}
        if (!live()) {stop(); return failure("not-dispatched");}
        if (result.kind === "message" && text(result.text, ASSISTANT_LOOP_CEILINGS.textBytes, true)) {phase = "idle"; return Object.freeze({kind: "message", text: result.text});}
        stop(); return result.kind === "message" ? failure("failed", "assistant.invalid-response") : result;
      },
      async controlTask(request: Readonly<{name: string; argumentsJson: string}>, control: HeadlessToolCallContext): Promise<HeadlessToolCallOutcome> {
        const custody = originalLeaseCustody;
        if (pending || settlementObservation || settlementFault || !taskCurrent || !custody || custody.retired || custody.unbound || !custody.control) return refusedControl;
        pending++;
        let entered = false;
        try {
          const input = passive(request, ["name", "argumentsJson"]), caller = passive(control, ["signal", "isCurrent"]);
          if (Object.keys(input).length !== 2 || !text(input.name, 70) || !text(input.argumentsJson, ASSISTANT_LOOP_CEILINGS.argumentBytes) ||
              Object.keys(caller).length !== 2 || typeof caller.isCurrent !== "function" || types.isProxy(caller.isCurrent)) return refusedControl;
          JSON.parse(input.argumentsJson);
          const signal = caller.signal as AbortSignal, method = caller.isCurrent;
          const live = () => {
            try {
              const same = () => originalLeaseCustody === custody && !custody.retired && !custody.unbound && custody.controlFixed?.() === true && sourcesFixed() &&
                passive(control, ["signal", "isCurrent"]).signal === signal && passive(control, ["signal", "isCurrent"]).isCurrent === method &&
                Reflect.apply(signalAborted, signal, []) === false;
              return same() && synchronousTrue(() => Reflect.apply(taskCurrent, options, [])) &&
                synchronousTrue(() => Reflect.apply(method, control, [])) && same();
            } catch {return false;}
          };
          if (!live()) return refusedControl;
          entered = true;
          const result = await originalControlResult(() => custody.control!(Object.freeze({name: input.name, argumentsJson: input.argumentsJson}),
            Object.freeze({signal, isCurrent: live})));
          if (!result.ok || custody.controlFixed?.() !== true) throw invalid();
          const outcome = passive(result.value, ["kind", "value"]);
          if (outcome.kind === "not-dispatched" && Object.keys(outcome).length === 1) return live() ? refusedControl : unknownControl;
          if (outcome.kind === "unconfirmed" && Object.keys(outcome).length === 1) return unknownControl;
          if (outcome.kind !== "settled" || Object.keys(outcome).length !== 2) throw invalid();
          const copied = copiedControlOutcome(outcome.value);
          return live() ? copied : unknownControl;
        } catch {if (entered) {custody.unbound = true; return unknownControl;} return refusedControl;}
        finally {pending--;}
      },
      async isSettled() {
        if (settlementFault || pending !== 0 || originalLeaseCustody?.unbound || uncertain && !originalLeaseCustody) return false;
        if (settlementObservation) {
          if (observingSettlement.getStore() === true) {
            settlementFault = uncertain = true; if (!closed()) phase = "uncertain"; return false;
          }
          return settlementObservation;
        }
        const originalGeneration = generation, custody = originalLeaseCustody;
        const same = () => !settlementFault && pending === 0 && generation === originalGeneration && originalLeaseCustody === custody;
        const observed = NativePromise.resolve().then(() => observingSettlement.run(true, async () => {
          if (await originalCompletion(observeProvider) !== true || !same()) return false;
          if (custody && !custody.retired) {
            let retired: Awaited<ReturnType<OriginalLease["retire"]>>;
            try {retired = await custody.retire();}
            catch {custody.unbound = true; return false;}
            if (retired !== "retired") {if (retired !== "unconfirmed") custody.unbound = true; return false;}
            custody.retired = true;
          }
          return same() && (!uncertain || custody?.retired === true);
        })).catch(() => false);
        settlementObservation = observed.then(positive => {
          settlementObservation = undefined;
          return positive === true && same() && (!uncertain || custody?.retired === true);
        });
        return settlementObservation;
      },
      close: stop,
    });
  } catch {return;}
}
