import {types} from "node:util";
import {hasFrozenOwnDataValues} from "./frozenSourceRecord";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {normalizeAssistantModelSelection, type AssistantModelSelection} from "../../../contracts/settings";
import {isHeadlessHostIncarnationId, isDesktopHeadlessClientId} from "../../../contracts/headless";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import type {HeadlessAutomationOwner, DurableAutomationAdmissionPort} from "../../../application/ports/headless-automation";
import type {HeadlessToolBrokerPort, HeadlessToolCallContext} from "../../../application/ports/headless-tools";
import type {FrontierAssistantConversationDefinition, FrontierAssistantSessionLimits,
  FrontierAssistantSession, FrontierAssistantReplyControl, FrontierAssistantToolInvocationPort} from "../../../application/ports/frontier-assistant";
import {createBoundedFrontierAssistantSession, ASSISTANT_LOOP_CEILINGS as C} from "../../../application/services/frontier-assistant/bounded-frontier-assistant.service";
import {createOpenAIFrontierAssistantAdapter} from "../../../adapters/model/frontier/createOpenAIFrontierAssistantAdapter";
import {createAnthropicFrontierAssistantAdapter} from "../../../adapters/model/frontier/createAnthropicFrontierAssistantAdapter";
import {createGeminiFrontierAssistantAdapter} from "../../../adapters/model/frontier/createGeminiFrontierAssistantAdapter";
import {createStructuredFrontierOutboundApproval} from "../../../adapters/persistence/frontier-assistant/createStructuredFrontierOutboundApproval";
import type {AssistantCredentialOwner, AssistantCredentialCapture} from "./composeAssistantCredentialOwner";
import type {OriginalHeadlessRetirementObserver} from "./composeRetainedHeadlessAutomation";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";

type ApprovalOptions = Parameters<typeof createStructuredFrontierOutboundApproval>[0];
const identityKeys = ["hostIncarnationId", "organizationId", "workspaceId", "principalId", "registeredClientId", "automationId"] as const;
const factories = Object.freeze({openai: createOpenAIFrontierAssistantAdapter,
  anthropic: createAnthropicFrontierAssistantAdapter, gemini: createGeminiFrontierAssistantAdapter});
const unavailable = () => new Error("Assistant preparation is unavailable.");
function retainedSessionHook(options: object): ((original: OriginalHeadlessRetirementObserver) => boolean) | undefined {
  for (let at: object | null = options, depth = 0; at; at = Object.getPrototypeOf(at), depth++) {
    if (depth >= 8 || types.isProxy(at)) throw unavailable();
    const field = Object.getOwnPropertyDescriptor(at, "retainOriginal");
    if (!field) continue;
    if (at !== options || !("value" in field) || typeof field.value !== "function" ||
        types.isProxy(field.value) || types.isAsyncFunction(field.value)) throw unavailable();
    return field.value;
  }
}
function passive(value: unknown, fields: readonly string[]) {
  if (types.isProxy(value)) throw unavailable();
  return readStrictPassiveRecord(value, fields);
}
function originalTaskMethod(source: FrontierAssistantSession): FrontierAssistantSession["controlTask"] {
  if (types.isProxy(source)) throw unavailable();
  const field = Object.getOwnPropertyDescriptor(source, "controlTask");
  if (field && (!("value" in field) || field.value !== undefined &&
      (typeof field.value !== "function" || types.isProxy(field.value))) || !field && "controlTask" in source) throw unavailable();
  return field?.value;
}
function originalSessionMethod<K extends "submit" | "isSettled" | "close">(source: FrontierAssistantSession, key: K): FrontierAssistantSession[K] {
  for (let at: object | null = source, depth = 0; at && at !== Object.prototype && depth < 8; at = Object.getPrototypeOf(at), depth++) {
    if (types.isProxy(at)) throw unavailable();
    const field = Object.getOwnPropertyDescriptor(at, key);
    if (!field) continue;
    if (!("value" in field) || typeof field.value !== "function" || types.isProxy(field.value)) throw unavailable();
    return field.value;
  }
  throw unavailable();
}
function syncBoolean(run: () => unknown, expected: boolean) {
  try {const value = run();
    if (types.isPromise(value)) {void Promise.prototype.then.call(value, undefined, () => {}); return false;}
    return value === expected;
  } catch {return false;}
}
/** Snapshot this closed configuration before a key wait. General-purpose DTO
 * copying has a smaller per-string limit than the real tool-schema contract.
 * Original projector/session validation still owns the complete semantic checks. */
function configurationCopy(definition: unknown, limits: unknown) {
  const d = passive(definition, ["modelId", "instructions", "tools", "maxOutputTokens", "timeoutMs"]);
  const l = passive(limits, ["maximumProviderCalls", "maximumToolSteps", "maximumAllocatedOutputTokens", "maximumTurnDurationMs"]);
  if (typeof d.modelId !== "string" || Buffer.byteLength(d.modelId, "utf8") > 200 || typeof d.instructions !== "string" ||
      Buffer.byteLength(d.instructions, "utf8") > C.userBytes || !Number.isSafeInteger(d.maxOutputTokens) || !Number.isSafeInteger(d.timeoutMs) ||
      Object.values(l).some(v => !Number.isSafeInteger(v)) || Object.keys(l).length !== 4 || types.isProxy(d.tools) ||
      !Array.isArray(d.tools) || Object.getPrototypeOf(d.tools) !== Array.prototype || d.tools.length > C.tools ||
      Reflect.ownKeys(d.tools).length !== d.tools.length + 1) throw unavailable();
  let encodedBytes = Buffer.byteLength(JSON.stringify({definition: {...d, tools: []}, limits: l}), "utf8");
  if (encodedBytes > C.contextBytes) throw unavailable();
  const tools = [];
  for (let at = 0; at < d.tools.length; at++) {
    const entry = Object.getOwnPropertyDescriptor(d.tools, String(at));
    if (!entry || !("value" in entry) || !entry.enumerable) throw unavailable();
    const tool = passive(entry.value, ["name", "description", "inputSchemaJson", "annotations"]);
    const annotations = passive(tool.annotations, ["readOnlyHint", "destructiveHint", "openWorldHint", "idempotentHint"]);
    if ([tool.name, tool.description, tool.inputSchemaJson].some(v => typeof v !== "string") ||
        Object.values(annotations).some(v => typeof v !== "boolean")) throw unavailable();
    if (Buffer.byteLength(tool.name as string, "utf8") > 70 || Buffer.byteLength(tool.description as string, "utf8") > C.userBytes ||
        Buffer.byteLength(tool.inputSchemaJson as string, "utf8") > C.contextBytes) throw unavailable();
    const copiedTool = Object.freeze({...tool, annotations: Object.freeze(annotations)});
    encodedBytes += Buffer.byteLength(JSON.stringify(copiedTool), "utf8") + (at > 0 ? 1 : 0);
    if (encodedBytes > C.contextBytes) throw unavailable();
    tools.push(copiedTool);
  }
  const copied = {definition: Object.freeze({...d, tools: Object.freeze(tools)}), limits: Object.freeze(l)};
  return Object.freeze(copied) as unknown as {definition: FrontierAssistantConversationDefinition; limits: FrontierAssistantSessionLimits};
}

export interface FrontierAssistantPreparation {
  readonly owner: HeadlessAutomationOwner;
  readonly selection: AssistantModelSelection;
  readonly definition: FrontierAssistantConversationDefinition;
  readonly limits: FrontierAssistantSessionLimits;
}
export interface PreparedFrontierAssistant {
  readonly session: FrontierAssistantSession;
  /** Optional compatibility seam for new app transports. It checks final text
   * through the original captured key/protection owner without another lookup.
   * Absence cannot authorize public text; it changes no legacy stream consumer. */
  readonly isPublicText?: (text: string) => boolean;
  /** Host-private original review owner; never serialize these capabilities. */
  readonly target: NonNullable<ReturnType<typeof createStructuredFrontierOutboundApproval>>["target"];
  readonly reviews: NonNullable<ReturnType<typeof createStructuredFrontierOutboundApproval>>["reviews"];
}

/** Host-private decoration of an original session capability. It supplies no
 * executor or settlement witness; the original observer remains mandatory. */
export function composeFrontierAssistantSessionBoundary(original: FrontierAssistantSession, lifetime: {
  readonly isCurrent: () => boolean;
  readonly stop: () => void;
  readonly hasCloseFault: () => boolean;
}): FrontierAssistantSession {
  const submitMethod = originalSessionMethod(original, "submit"), settledMethod = originalSessionMethod(original, "isSettled"), closeMethod = originalSessionMethod(original, "close"),
    currentMethod = lifetime.isCurrent, stopMethod = lifetime.stop, faultMethod = lifetime.hasCloseFault;
  const taskMethod = originalTaskMethod(original);
  const submit = submitMethod.bind(original), settled = settledMethod.bind(original),
    current = currentMethod.bind(lifetime), retire = stopMethod.bind(lifetime), fault = faultMethod.bind(lifetime);
  const aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")?.get;
  const originalMethods = () => originalSessionMethod(original, "submit") === submitMethod && originalSessionMethod(original, "isSettled") === settledMethod &&
    originalSessionMethod(original, "close") === closeMethod && originalTaskMethod(original) === taskMethod;
  let submitting = false, observing = false, stopped = false, closeFault = false;
  const stop = () => {if (stopped) return; stopped = true; try {retire();} catch {closeFault = true;}};
  return Object.freeze({
    async submit(text: string, active: FrontierAssistantReplyControl) {
      if (submitting || observing) return Object.freeze({kind: "not-dispatched", code: "assistant.busy"} as const);
      submitting = true;
      let invoked = false;
      try {
        const fields = passive(active, ["signal", "isCurrent", "onText"]);
        const signal = fields.signal as AbortSignal, callerMethod = fields.isCurrent, textMethod = fields.onText;
        if (!aborted || typeof callerMethod !== "function" || (textMethod !== undefined && typeof textMethod !== "function")) throw unavailable();
        aborted.call(signal);
        const caller = callerMethod.bind(active);
        const fixed = () => {
          const latest = passive(active, ["signal", "isCurrent", "onText"]);
          return !stopped && originalMethods() && lifetime.isCurrent === currentMethod && lifetime.stop === stopMethod &&
            lifetime.hasCloseFault === faultMethod && latest.signal === signal && latest.isCurrent === callerMethod && latest.onText === textMethod;
        };
        const live = () => {
          try {return fixed() && syncBoolean(current, true) && syncBoolean(caller, true) && syncBoolean(current, true) && fixed() && !aborted.call(signal);}
          catch {return false;}
        };
        if (!live()) {stop(); return Object.freeze({kind: "not-dispatched", code: "assistant.unavailable"} as const);}
        invoked = true;
        const result = await submit(text, Object.freeze({signal, isCurrent: live,
          ...(typeof textMethod === "function" ? {onText: textMethod.bind(active)} : {})}));
        if (result.kind === "message" && !live()) {
          stop(); return Object.freeze({kind: "unconfirmed", code: "assistant.unavailable"} as const);
        }
        if (result.kind !== "message") stop();
        return result;
      } catch {
        stop(); return invoked ? Object.freeze({kind: "unconfirmed", code: "assistant.unavailable"} as const)
          : Object.freeze({kind: "not-dispatched", code: "assistant.invalid-request"} as const);
      }
      finally {submitting = false;}
    },
    ...(taskMethod ? {async controlTask(request: Readonly<{name: string; argumentsJson: string}>, active: HeadlessToolCallContext) {
      const refused = Object.freeze({kind: "not-dispatched", code: "headless.unavailable"} as const),
        unknown = Object.freeze({kind: "unconfirmed", code: "headless.unavailable"} as const);
      if (submitting || observing || closeFault) return refused;
      submitting = true; let invoked = false;
      try {
        const fields = passive(active, ["signal", "isCurrent"]), signal = fields.signal as AbortSignal, method = fields.isCurrent;
        if (!aborted || Object.keys(fields).length !== 2 || typeof method !== "function" || types.isProxy(method)) return refused;
        const live = () => {
          try {
            const fixed = () => !closeFault && originalMethods() && lifetime.isCurrent === currentMethod && lifetime.stop === stopMethod &&
              lifetime.hasCloseFault === faultMethod && passive(active, ["signal", "isCurrent"]).signal === signal &&
              passive(active, ["signal", "isCurrent"]).isCurrent === method && !aborted.call(signal);
            // The source checks current task ownership. The expired key/old
            // provider turn and drawer Stop cannot authorize or erase that job.
            return fixed() && syncBoolean(() => Reflect.apply(method, active, []), true) && fixed();
          } catch {return false;}
        };
        if (!live()) return refused;
        invoked = true;
        const pending: unknown = Reflect.apply(taskMethod, original, [request, Object.freeze({signal, isCurrent: live})]);
        const observed = observeOriginalHeadlessPromise(pending, value => Object.freeze({value}), () => {throw unavailable();});
        if (!observed) throw unavailable();
        if (Object.getOwnPropertyDescriptor(pending, "then")) {void Promise.prototype.then.call(observed, undefined, () => {}); throw unavailable();}
        const boxed = await observed as {value: unknown}, value = passive(boxed.value, ["kind", "code", "resultJson", "isError"]);
        if (!live()) return unknown;
        if (value.kind === "reply" && Object.keys(value).length === 3 && typeof value.resultJson === "string" &&
            Buffer.byteLength(value.resultJson, "utf8") <= C.resultBytes && typeof value.isError === "boolean") {
          JSON.parse(value.resultJson); return Object.freeze({kind: "reply" as const, resultJson: value.resultJson, isError: value.isError});
        }
        if (value.kind === "not-dispatched" && Object.keys(value).length === 2 &&
            (value.code === "headless.unavailable" || value.code === "headless.invalid-request" || value.code === "headless.busy")) return Object.freeze({kind: "not-dispatched" as const, code: value.code});
        if (value.kind === "unconfirmed" && Object.keys(value).length === 2 && value.code === "headless.unavailable") return unknown;
        throw unavailable();
      } catch {if (invoked) {closeFault = true; return unknown;} return refused;}
      finally {submitting = false;}
    }} : {}),
    async isSettled() {
      if (submitting || observing) return false;
      observing = true;
      const fixed = () => !submitting && !closeFault && originalMethods() && lifetime.hasCloseFault === faultMethod;
      try {return fixed() && syncBoolean(fault, false) && fixed() && await settled() === true &&
        fixed() && syncBoolean(fault, false) && fixed();} catch {return false;}
      finally {observing = false;}
    }, close: stop,
  });
}

/** Inert composition of original owners. Public Root/transport selection is a
 * separate task; these options must never be deserialized from an app request. */
export function composeFrontierAssistantController(options: {
  readonly credentials: AssistantCredentialOwner;
  readonly documents: ApprovalOptions["documents"];
  readonly broker: HeadlessToolBrokerPort;
  readonly tools: FrontierAssistantToolInvocationPort;
  readonly admission: DurableAutomationAdmissionPort;
  readonly containsProtectedContent: ApprovalOptions["containsProtectedContent"];
  readonly policy: ApprovalOptions["policy"];
  readonly requestReview: ApprovalOptions["requestReview"];
  readonly now?: ApprovalOptions["now"];
  /** Private controlled-test injection, never public configuration or a URL. */
  readonly fetch?: typeof globalThis.fetch;
  /** Fixed private observer registry, not model-selected execution or authority. */
  readonly retainOriginal?: (original: OriginalHeadlessRetirementObserver) => boolean;
}) {
  const retainMethod = retainedSessionHook(options);
  const immutableRetainMethod = hasFrozenOwnDataValues(options, {retainOriginal: retainMethod});
  const {credentials, documents, broker, tools, admission} = options;
  const captureMethod = credentials.captureAssistantCredential, protectMethod = options.containsProtectedContent,
    policyMethod = options.policy, reviewMethod = options.requestReview, nowMethod = options.now, fetchMethod = options.fetch;
  const captureKey = captureMethod.bind(credentials), protect = protectMethod.bind(options),
    policy = policyMethod.bind(options), review = reviewMethod.bind(options);
  const clock = nowMethod?.bind(options), http = fetchMethod?.bind(options);
  const aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")?.get;
  let preparing = false;
  const same = () => options.credentials === credentials && options.documents === documents && options.broker === broker &&
    options.tools === tools && options.admission === admission && credentials.captureAssistantCredential === captureMethod &&
    options.containsProtectedContent === protectMethod && options.policy === policyMethod && options.requestReview === reviewMethod &&
    options.now === nowMethod && options.fetch === fetchMethod && (immutableRetainMethod || retainedSessionHook(options) === retainMethod);
  return Object.freeze({
    async prepare(configuration: FrontierAssistantPreparation, control: HeadlessToolCallContext): Promise<PreparedFrontierAssistant | undefined> {
      if (preparing || !aborted) return;
      preparing = true;
      let key: AssistantCredentialCapture | undefined, session: FrontierAssistantSession | undefined, published = false, stopped = false, closeFault = false;
      let originalObserver: OriginalHeadlessRetirementObserver | undefined;
      const stop = () => {
        if (stopped) return; stopped = true;
        try {session?.close();} catch {closeFault = true;}
        try {key?.close();} catch {closeFault = true;}
      };
      try {
        const config = passive(configuration, ["owner", "selection", "definition", "limits"]);
        if (types.isProxy(config.selection)) return;
        const selection = normalizeAssistantModelSelection(config.selection); if (!selection) return;
        const originalOwner = config.owner as HeadlessAutomationOwner;
        const owner = passive(originalOwner, [...identityKeys, "isCurrent"]);
        const lifetime = passive(control, ["signal", "isCurrent"]);
        const ownerMethod = owner.isCurrent, currentMethod = lifetime.isCurrent, signal = lifetime.signal as AbortSignal;
        if (typeof ownerMethod !== "function" || typeof currentMethod !== "function" ||
            !isHeadlessHostIncarnationId(owner.hostIncarnationId) || !isHeadlessHostIncarnationId(owner.automationId) ||
            !isOrganizationId(owner.organizationId) || !isWorkspaceId(owner.workspaceId) || !isDesktopHeadlessClientId(owner.registeredClientId) ||
            typeof owner.principalId !== "string" || !owner.principalId || owner.principalId.length > 160 || /[\u0000-\u001f\u007f]/.test(owner.principalId)) return;
        aborted.call(signal);
        const ownerCurrent = ownerMethod.bind(originalOwner), callerCurrent = currentMethod.bind(control);
        const identity = Object.freeze(Object.fromEntries(identityKeys.map(name => [name, owner[name]]))) as unknown as Omit<HeadlessAutomationOwner, "isCurrent">;
        const copied = configurationCopy(config.definition, config.limits);
        if (copied.definition?.modelId !== selection.modelId) return;
        const fixed = () => !stopped && same() && originalOwner.isCurrent === ownerMethod && control.isCurrent === currentMethod && control.signal === signal &&
          identityKeys.every(name => originalOwner[name] === identity[name]);
        const originalCurrent = () => {
          try {return fixed() && syncBoolean(ownerCurrent, true) && syncBoolean(callerCurrent, true) && fixed() && !aborted.call(signal);} catch {return false;}
        };
        const taskCurrent = () => {
          try {
            const fixed = () => same() && originalOwner.isCurrent === ownerMethod && identityKeys.every(name => originalOwner[name] === identity[name]);
            return fixed() && syncBoolean(ownerCurrent, true) && fixed();
          } catch {return false;}
        };
        if (!originalCurrent()) return;
        key = await captureKey(selection.provider, Object.freeze({signal, isCurrent: originalCurrent}));
        if (!key || key.provider !== selection.provider || !originalCurrent() || !syncBoolean(key.isCurrent.bind(key), true)) return;
        const capturedKey = key, keyCurrent = key.isCurrent.bind(key), resolve = key.resolveCredentialForUse.bind(key), keyProtect = key.containsProtectedContent.bind(key);
        const current = () => originalCurrent() && syncBoolean(keyCurrent, true) && originalCurrent();
        const approval = createStructuredFrontierOutboundApproval({documents,
          context: {owner: identity, provider: selection.provider, modelId: selection.modelId, credentialRevision: key.credentialRevision,
            definition: copied.definition, limits: copied.limits},
          isCurrent: current,
          containsProtectedContent: text => !current() || !syncBoolean(() => keyProtect(text), false) ||
            !syncBoolean(() => protect(text), false) || !current(),
          policy: async (owner, target, action) => current() && await policy(owner, target, action) === true && current(),
          requestReview: async (view, active) => {if (!current()) throw unavailable(); await review(view, active); if (!current()) throw unavailable();},
          now: clock,
        });
        if (!approval || !current()) return;
        const provider = factories[selection.provider]({resolveCredentialForUse: async () => {
          if (!current()) return; const value = await resolve(); return current() ? value : undefined;
        }, fetch: http});
        session = createBoundedFrontierAssistantSession({owner: Object.freeze({...identity, isCurrent: current}), provider,
          definition: approval.context.definition, limits: approval.context.limits, broker, tools, admission, outbound: approval.projection,
          isTaskControlCurrent: taskCurrent,
          ...(retainMethod ? {retainUnconfirmedOriginal: () => {
            // Physical custody survives old business/key/presentation revocation.
            // Only this same fixed host callback receives the original boundary.
            try {
              if (!originalObserver || retainedSessionHook(options) !== retainMethod) return false;
              const result: unknown = Reflect.apply(retainMethod, options, [originalObserver]);
              if (types.isPromise(result)) observeOriginalHeadlessPromise(result, () => undefined, () => undefined);
              return result === true && retainedSessionHook(options) === retainMethod;
            } catch {return false;}
          }} : {})});
        if (!session || !current() || key !== capturedKey) return;
        const wrapped = composeFrontierAssistantSessionBoundary(session, {isCurrent: current, stop, hasCloseFault: () => closeFault});
        originalObserver = Object.freeze({observeOriginalSettlement: () => wrapped.isSettled()});
        published = true;
        return Object.freeze({session: wrapped, target: approval.target, reviews: approval.reviews,
          isPublicText(text: string) {
            return typeof text === "string" && text.length <= C.textBytes && Buffer.byteLength(text, "utf8") <= C.textBytes &&
              current() && syncBoolean(() => keyProtect(text), false) && syncBoolean(() => protect(text), false) && current();
          }});
      } catch {return;}
      finally {if (!published) stop(); preparing = false;}
    },
  });
}
