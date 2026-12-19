import {AsyncLocalStorage} from "node:async_hooks";
import type {RootHeadlessToolEntry, RootHeadlessToolEntryOptions} from "./rootHeadlessToolEntry";
import {hasFrozenOwnDataValues} from "./frozenSourceRecord";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {HeadlessToolBrokerPort, HeadlessToolCallContext, HeadlessToolCallOutcome} from "../../../application/ports/headless-tools";
import type {HeadlessAutomationInvocation, OriginalModelSettlementWitness, DurableAutomationAdmissionPort, HeadlessAutomationOwner} from "../../../application/ports/headless-automation";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import type {FrontierAssistantToolInvocationPort} from "../../../application/ports/frontier-assistant";
import {OriginalModelSettlementGroupService} from "../../../application/services/headless-automation/original-model-settlement-group.service";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";
import type {HeadlessCatalogForward} from "../../../adapters/transport/headless-mcp/registerHeadlessToolCatalog";
import {HEADLESS_TOOL_INPUT_BYTES} from "../../../adapters/transport/headless-mcp/headlessToolCatalogLimits";
import {captureOriginalHeadlessTaskStep, captureOriginalHeadlessBuildControl, matchesOriginalHeadlessTaskControl,
  captureOriginalHeadlessImageControl, type OriginalHeadlessImageControlBinding,
  type OriginalHeadlessBuildControlBinding} from "./originalHeadlessTaskControlSelection";
import type {InAppFrontierAssistantOptions, RootInAppFrontierAssistantOptions} from "./composeInAppFrontierAssistant";
import type {composeExternalHeadlessQuestionChannel, RootExternalHeadlessQuestionOptions} from "./composeExternalHeadlessQuestionChannel";
import type {composeHeadlessImageExternalEntry, RootExternalHeadlessImageOptions} from "./composeHeadlessImageExternalEntry";
import type {composeHeadlessConversationExternalEntry} from "./composeHeadlessConversationExternalEntry";
import type {InAppAssistantSourceFactory} from "../../../application/ports/frontier-assistant";
import {HEADLESS_APPROVED_TURN_OPERATION, parseHeadlessApprovedTurnRequest, parseHeadlessReadRequest,
  readHeadlessApprovedTurnResult} from "../../../contracts/headless";

const maximumOriginals = 256; // Existing original-group/owned-task ceiling.
const unavailable = () => new Error("Original model invocation custody is unavailable.");
const notDispatched = Object.freeze({kind: "not-dispatched", code: "headless.unavailable"} as const);
const unconfirmed = Object.freeze({kind: "unconfirmed", code: "headless.unavailable"} as const);

/** Private composition identity, not a serializable selection or permission. */
export interface OriginalHeadlessHostAssemblySelection {
  readonly assembly: object;
  readonly registeredClientId: string;
}
export interface OriginalHeadlessRootRetirementObserver {
  observeOriginalSettlement(): Promise<boolean>;
  isCurrent(): boolean;
}
interface OriginalHeadlessHostAssembly {
  readonly documents: StructuredDocumentStore;
  readonly admission: DurableAutomationAdmissionPort;
  readonly hostIncarnationId: HeadlessAutomationOwner["hostIncarnationId"];
  readonly originals: OriginalModelInvocationCapture;
  createInAppSource(options: InAppFrontierAssistantOptions, mode?: "production" | "controlled-qualification"): InAppAssistantSourceFactory | undefined;
  createRootInAppSource(options: RootInAppFrontierAssistantOptions, mode?: "production" | "controlled-qualification"): InAppAssistantSourceFactory | undefined;
  createRootExternalQuestions(options: RootExternalHeadlessQuestionOptions): ReturnType<typeof composeExternalHeadlessQuestionChannel> | undefined;
  createRootExternalImages?: (options: RootExternalHeadlessImageOptions) => ReturnType<typeof composeHeadlessImageExternalEntry> | undefined;
  createRootExternalConversation(): ReturnType<typeof composeHeadlessConversationExternalEntry> & {waitForOperations(): Promise<void>} | undefined;
  createRootToolEntry(options: RootHeadlessToolEntryOptions): RootHeadlessToolEntry | undefined;
  isCurrent(): boolean;
  stopAdmission(): void;
  connectRoot(isCurrent: () => boolean): void;
  bindOriginalOwners(observer: OriginalHeadlessRootRetirementObserver): void;
}
const hostAssemblies = new WeakMap<object, Readonly<OriginalHeadlessHostAssembly>>();
const connectedHostAssemblies = new WeakSet<object>();
/** Called only by the shared assembly constructor. Model data cannot recreate
 * an in-memory original, and importing this module never loads the MCP SDK. */
export function registerOriginalHeadlessHostAssembly(assembly: object, binding: OriginalHeadlessHostAssembly): void {
  if (hostAssemblies.has(assembly)) throw unavailable();
  hostAssemblies.set(assembly, Object.freeze({...binding}));
}
export function captureOriginalHeadlessHostAssembly(options: {
  readonly headlessHostAutomation?: OriginalHeadlessHostAssemblySelection;
  readonly ordinaryModelAutomationAdmission?: unknown;
}, documents: StructuredDocumentStore | undefined) {
  if (types.isProxy(options)) throw unavailable();
  const property = Object.getOwnPropertyDescriptor(options, "headlessHostAutomation");
  if (!property) {if ("headlessHostAutomation" in options) throw unavailable(); return;}
  if (!("value" in property)) throw unavailable();
  if (property.value === undefined) return;
  const selection = property.value;
  const fields = readStrictPassiveRecord(selection, ["assembly", "registeredClientId"]);
  const binding = fields.assembly && typeof fields.assembly === "object" ? hostAssemblies.get(fields.assembly) : undefined;
  if (!binding || Object.keys(fields).length !== 2 || binding.documents !== documents ||
      typeof fields.registeredClientId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(fields.registeredClientId)) throw unavailable();
  const ordinary = Object.getOwnPropertyDescriptor(options, "ordinaryModelAutomationAdmission");
  if (ordinary ? !("value" in ordinary) || ordinary.value !== undefined : "ordinaryModelAutomationAdmission" in options) throw unavailable();
  if (connectedHostAssemblies.has(fields.assembly as object)) throw unavailable();
  connectedHostAssemblies.add(fields.assembly as object);
  const immutableSelection = hasFrozenOwnDataValues(selection, fields) &&
    hasFrozenOwnDataValues(options, {headlessHostAutomation: selection, ordinaryModelAutomationAdmission: undefined});
  const same = () => {
    if (immutableSelection) return true;
    try {
      const property = Object.getOwnPropertyDescriptor(options, "headlessHostAutomation");
      if (!property || !("value" in property) || property.value !== selection) return false;
      const ordinary = Object.getOwnPropertyDescriptor(options, "ordinaryModelAutomationAdmission");
      if (ordinary ? !("value" in ordinary) || ordinary.value !== undefined : "ordinaryModelAutomationAdmission" in options) return false;
      const latest = readStrictPassiveRecord(selection, ["assembly", "registeredClientId"]);
      return Object.keys(latest).length === 2 && latest.assembly === fields.assembly && latest.registeredClientId === fields.registeredClientId;
    } catch {return false;}
  };
  binding.connectRoot(same);
  return Object.freeze({admission: binding.admission, hostIncarnationId: binding.hostIncarnationId,
    registeredClientId: fields.registeredClientId, originals: binding.originals,
    isCurrent: () => same() && binding.isCurrent() === true && same(), stopAdmission: binding.stopAdmission,
    bindOriginalOwners: binding.bindOriginalOwners, createInAppSource: binding.createInAppSource,
    createRootInAppSource: binding.createRootInAppSource, createRootExternalQuestions: binding.createRootExternalQuestions,
    createRootExternalImages: binding.createRootExternalImages,
    createRootExternalConversation: binding.createRootExternalConversation,
    createRootToolEntry: binding.createRootToolEntry});
}
export type CapturedOriginalHeadlessHostAssembly = NonNullable<ReturnType<typeof captureOriginalHeadlessHostAssembly>>;
type Method = (...args: any[]) => any;
function originalMethod(owner: unknown, key: string): Method {
  if (!owner || typeof owner !== "object" || types.isProxy(owner)) throw unavailable();
  for (let at: object | null = owner, depth = 0; at && at !== Object.prototype && depth < 8; at = Object.getPrototypeOf(at), depth++) {
    if (types.isProxy(at)) throw unavailable();
    const descriptor = Object.getOwnPropertyDescriptor(at, key);
    if (!descriptor) continue;
    if (!("value" in descriptor) || typeof descriptor.value !== "function" || types.isProxy(descriptor.value)) throw unavailable();
    return descriptor.value;
  }
  throw unavailable();
}
function sameMethod(owner: unknown, key: string, method: Method): boolean {
  try {return originalMethod(owner, key) === method;} catch {return false;}
}
type Observed = {readonly ok: true; readonly value: unknown} | {readonly ok: false};
function originalOutcome(value: unknown): {readonly supported: boolean; readonly outcome: Promise<Observed>} {
  let supported = false;
  const outcome = new Promise<Observed>(resolve => {
    const attached = observeOriginalHeadlessPromise(value, result => resolve({ok: true, value: result}), () => resolve({ok: false}));
    supported = !!attached;
    if (!attached) resolve({ok: false});
  });
  // Attach a safe rejection consumer first, but never invoke an own then hook.
  if (supported && Object.getOwnPropertyDescriptor(value, "then")) supported = false;
  return {supported, outcome};
}
interface AsyncOriginal {
  readonly receiver: HeadlessAutomationInvocation<unknown>;
  readonly invoke: Method;
  readonly observe: Method;
}
interface Frame {
  readonly group: OriginalModelSettlementGroupService;
  readonly native: Set<OriginalModelSettlementWitness>;
  readonly async: Map<HeadlessAutomationInvocation<unknown>, AsyncOriginal>;
  entered: boolean; invoking: boolean; closed: boolean; unused: boolean;
  backgroundFenced: boolean; fault: boolean; confirmed: boolean;
  observation?: Promise<boolean>;
  waitingOn?: Map<Frame, number>;
  readonly controlFor?: Frame;
  forwardBinding?: ReturnType<typeof captureOriginalHeadlessTaskStep> | false;
  buildControl?: OriginalHeadlessBuildControlBinding;
  imageControl?: OriginalHeadlessImageControlBinding;
  conversationBinding?: {readonly hostIncarnationId: HeadlessAutomationOwner["hostIncarnationId"];
    readonly workspaceId: HeadlessAutomationOwner["workspaceId"]; readonly sessionId: string; turnId?: string} | false;
  controlling: boolean;
  preparingControl: boolean;
  controlForwarded: boolean;
  controlFrame?: Frame;
  pendingControl?: HeadlessAutomationInvocation<HeadlessToolCallOutcome>;
}
function matchesConversationControl(binding: Frame["conversationBinding"], request: unknown): boolean {
  if (!binding || !binding.turnId) return false;
  const parsed = parseHeadlessReadRequest(request, binding.hostIncarnationId);
  return parsed.ok && parsed.request.operation === "conversation-tasks.read" &&
    parsed.request.input.hostIncarnationId === binding.hostIncarnationId && parsed.request.input.workspaceId === binding.workspaceId &&
    parsed.request.input.sessionId === binding.sessionId && parsed.request.input.turnId === binding.turnId;
}
// Shared observation context carries no business authority. Separate scope
// instances can still depend on each other's original completion checks.
const observing = new AsyncLocalStorage<readonly Frame[]>();
async function awaitOriginalFrame(frame: Frame, pending: Promise<boolean>): Promise<boolean> {
  const ancestry = observing.getStore() ?? [], parent = ancestry[ancestry.length - 1];
  if (!parent) return pending;
  if (ancestry.includes(frame) || ancestry.length >= maximumOriginals) {frame.fault = true; return false;}
  const visited = new Set<Frame>(), pendingFrames = [frame];
  while (pendingFrames.length) {
    const next = pendingFrames.pop()!;
    if (next === parent) {frame.fault = true; return false;}
    if (visited.has(next)) continue;
    if (visited.size >= maximumOriginals) {frame.fault = true; return false;}
    visited.add(next);
    for (const dependency of next.waitingOn?.keys() ?? []) if (!visited.has(dependency)) pendingFrames.push(dependency);
  }
  const edges = parent.waitingOn ??= new Map<Frame, number>();
  if (!edges.has(frame) && edges.size >= maximumOriginals) {frame.fault = true; return false;}
  edges.set(frame, (edges.get(frame) ?? 0) + 1);
  try {return await pending;}
  finally {const remaining = (edges.get(frame) ?? 1) - 1; if (remaining) edges.set(frame, remaining); else edges.delete(frame);}
}
export interface OriginalModelInvocationCapture {
  retainOriginalModel(witness: OriginalModelSettlementWitness): boolean;
  retainOriginalInvocation(invocation: HeadlessAutomationInvocation<unknown>): boolean;
  /** Private metadata-only prohibition. Every supported producer must register
   * any work that can outlive the broker and refuse entry after false. Never
   * select this fence from model labels, tool hints or a public success reply. */
  fenceBackgroundWork(): boolean;
}
export interface OriginalModelInvocationScope extends OriginalModelInvocationCapture {
  readonly tools: FrontierAssistantToolInvocationPort;
  /** Constructor-only wrapper around the same actual Root forward. The host
   * must install the returned function in its original finite broker. */
  bindOriginalForward(forward: HeadlessCatalogForward): HeadlessCatalogForward;
}

/** Per-original-call accounting only. It grants no permission, executes only
 * the same broker and never acquires/releases capacity or discovers task IDs. */
export function composeOriginalModelInvocationScope(broker: HeadlessToolBrokerPort): OriginalModelInvocationScope {
  const call = originalMethod(broker, "call"), frames = new AsyncLocalStorage<Frame>();
  const controlParents = new AsyncLocalStorage<Frame>();
  let forwardBound = false, prepared = false;
  const aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")?.get;
  if (!aborted) throw unavailable();
  const registering = () => {
    const frame = frames.getStore();
    return frame && frame.invoking && !frame.closed && !frame.backgroundFenced && !frame.fault ? frame : undefined;
  };
  const originalsCurrent = (frame: Frame) => [...frame.async.values()].every(source =>
    sameMethod(source.receiver, "invoke", source.invoke) && sameMethod(source.receiver, "isSettled", source.observe));
  const scope: OriginalModelInvocationScope = {
    bindOriginalForward(forward) {
      if (forwardBound || prepared || typeof forward !== "function" || types.isProxy(forward)) throw unavailable();
      forwardBound = true;
      return function(this: unknown, request, signal) {
        const frame = frames.getStore(), original = controlParents.getStore() ?? frame?.controlFor;
        if (original) {
          if (!frame || frame.controlFor !== original || original.controlFrame !== frame || frame.controlForwarded ||
              original.fault || !original.controlling ||
              !(original.forwardBinding ? matchesOriginalHeadlessTaskControl(original.forwardBinding, request, original.buildControl, original.imageControl) : matchesConversationControl(original.conversationBinding, request))) {
            // This exact child is refused before Root entry. Record that local
            // no-background-work fact so a mistyped control cannot strand a
            // pending child forever. Existing participants/faults still prevent
            // the fence; the original native task remains independently owned.
            if (frame && frame.controlFor === original && original.controlFrame === frame && !frame.controlForwarded)
              scope.fenceBackgroundWork();
            return Promise.resolve({ok: false as const, code: "headless.forbidden" as const});
          }
          // Consume before entering Root or any of its callbacks. Direct
          // reentry cannot create a second or untracked control dispatch.
          frame.controlForwarded = true;
          // Existing task owners retain their own background/control IO. Also
          // retain this exact Root control return before entering it: a closed
          // foreground Promise proves only this read/cancel frame, never the
          // original native task. Every other registered participant remains
          // independently mandatory. Empty ordinary frames stay unqualified.
          let closed = false, fault = false;
          const foreground = Object.freeze({invoke() {throw unavailable();}, async isSettled() {return closed && !fault;}});
          if (!scope.retainOriginalInvocation(foreground)) return Promise.resolve({ok: false as const, code: "headless.forbidden" as const});
          try {
            const pending: unknown = Reflect.apply(forward, this, [request, signal]);
            const observed = observeOriginalHeadlessPromise(pending, () => {closed = true;}, () => {closed = fault = true;});
            if (!observed || Object.getOwnPropertyDescriptor(pending, "then")) {
              fault = frame.fault = true;
              return Promise.resolve({ok: false as const, code: "headless.unavailable" as const});
            }
            return pending as ReturnType<HeadlessCatalogForward>;
          } catch {fault = frame.fault = true; throw unavailable();}
        } else if (frame) {
          // Only the first actual original dispatch can select the plan step.
          // A compound/nested original dispatch cannot invent a task binding.
          if (frame.forwardBinding !== undefined) {frame.forwardBinding = false; frame.conversationBinding = false;}
          else {
            frame.forwardBinding = captureOriginalHeadlessTaskStep(request) ?? false;
            if (request.operation === HEADLESS_APPROVED_TURN_OPERATION) {
              const parsed = parseHeadlessApprovedTurnRequest(request);
              if (parsed.ok) {
                const {hostIncarnationId, workspaceId, sessionId} = parsed.request.input;
                frame.conversationBinding = {hostIncarnationId, workspaceId, sessionId};
              }
            }
          }
        }
        const beforeAsync = frame?.async.size ?? 0;
        const beforeOriginals = beforeAsync + (frame?.native.size ?? 0), originalStep = frame?.forwardBinding;
        const pending: unknown = Reflect.apply(forward, this, [request, signal]), conversation = frame?.conversationBinding;
        if (frame && originalStep && !conversation) {
          // Identity comes from this exact Root ACK after original registration.
          // Compound/replayed/unowned calls cannot create a build-read route.
          const observed = observeOriginalHeadlessPromise(pending, raw => {
            try {
              if (frame.forwardBinding === originalStep && !frame.fault && frame.invoking && !frame.closed &&
                  frame.native.size + frame.async.size > beforeOriginals && originalsCurrent(frame)) {
                frame.buildControl = captureOriginalHeadlessBuildControl(originalStep, raw);
                frame.imageControl = captureOriginalHeadlessImageControl(originalStep, raw);
              }
            } catch {frame.fault = true;}
          }, () => {frame.fault = true;});
          if (!observed || Object.getOwnPropertyDescriptor(pending, "then")) frame.fault = true;
        }
        if (frame && conversation) {
          // Descriptive identity comes only from this original Root return after
          // registration, never a caller-supplied handle/status. It grants no
          // permission or native completion and cannot restore a compound call.
          let complete!: (result: ReturnType<typeof readHeadlessApprovedTurnResult>) => void;
          const safe = new Promise<ReturnType<typeof readHeadlessApprovedTurnResult>>(resolve => {complete = resolve;});
          const failure = {ok: false, code: "headless.operation-unconfirmed"} as const;
          const observed = observeOriginalHeadlessPromise(pending, raw => {
            try {
              const envelope = readStrictPassiveRecord(raw, ["ok", "value", "code"]);
              const parsed = envelope.ok === true
                ? readHeadlessApprovedTurnResult({...envelope, value: readStrictPassiveRecord(envelope.value, ["turnId", "runId"])})
                : readHeadlessApprovedTurnResult(envelope);
              if (parsed.ok && Object.keys(envelope).length === 2 && frame.conversationBinding === conversation &&
                  !frame.fault && frame.invoking && !frame.closed && frame.async.size > beforeAsync && originalsCurrent(frame))
                conversation.turnId = parsed.value.turnId;
              // Only the copied closed contract reaches catalog serialization.
              // Even a refused ACK must not expose active fields or toJSON hooks.
              complete(frame.fault ? failure : parsed);
            } catch {frame.fault = true; complete(failure);}
          }, () => {frame.fault = true; complete(failure);});
          if (!observed || Object.getOwnPropertyDescriptor(pending, "then")) {
            frame.fault = true; complete(failure);
          }
          return safe;
        }
        return pending as ReturnType<HeadlessCatalogForward>;
      };
    },
    retainOriginalModel(witness) {
      const frame = registering(); if (!frame) return false;
      if (frame.controlFor) {frame.fault = true; return false;}
      try {
        if (types.isAsyncFunction(originalMethod(witness, "isSettled")) ||
            !frame.native.has(witness) && frame.native.size + frame.async.size >= maximumOriginals) throw unavailable();
        if (!frame.group.registerOriginal(witness)) throw unavailable();
        frame.native.add(witness); return true;
      } catch {frame.fault = true; return false;}
    },
    retainOriginalInvocation(invocation) {
      const frame = registering(); if (!frame) return false;
      try {
        const invoke = originalMethod(invocation, "invoke"), observe = originalMethod(invocation, "isSettled");
        const prior = frame.async.get(invocation);
        if (prior) {
          if (prior.invoke !== invoke || prior.observe !== observe) throw unavailable();
          return true;
        }
        if (frame.native.size + frame.async.size >= maximumOriginals) throw unavailable();
        frame.async.set(invocation, {receiver: invocation, invoke, observe}); return true;
      } catch {frame.fault = true; return false;}
    },
    fenceBackgroundWork() {
      const frame = frames.getStore();
      if (!frame || !frame.invoking || frame.closed || frame.fault || frame.native.size || frame.async.size) return false;
      frame.backgroundFenced = true; return true;
    },
    tools: Object.freeze({prepare(rawRequest: Readonly<{name: string; argumentsJson: string}>, rawControl: HeadlessToolCallContext) {
      prepared = true;
      const controlFor = controlParents.getStore() ?? frames.getStore()?.controlFor;
      if (controlFor) {
        if (!controlFor.preparingControl) return;
        controlFor.preparingControl = false;
      }
      try {
        if (types.isProxy(rawRequest) || types.isProxy(rawControl)) return;
        const request = readStrictPassiveRecord(rawRequest, ["name", "argumentsJson"]);
        const control = readStrictPassiveRecord(rawControl, ["signal", "isCurrent"]);
        if (typeof request.name !== "string" || request.name.length > 70 || !/^aisb_[a-z_]{1,64}$/.test(request.name) ||
            typeof request.argumentsJson !== "string") return;
        const signal = control.signal as AbortSignal, current = originalMethod(rawControl, "isCurrent");
        Reflect.apply(aborted, signal, []);
        const copied = Object.freeze({name: request.name, argumentsJson: request.argumentsJson});
        const currentControl = () => {
          try {
            const latest = readStrictPassiveRecord(rawControl, ["signal", "isCurrent"]);
            if (latest.signal !== signal || latest.isCurrent !== current || !sameMethod(broker, "call", call) || Reflect.apply(aborted, signal, [])) return false;
            const active: unknown = Reflect.apply(current, rawControl, []);
            if (types.isPromise(active)) observeOriginalHeadlessPromise(active, () => undefined, () => undefined);
            return active === true;
          } catch {return false;}
        };
        const fixedControl = Object.freeze({signal, isCurrent: currentControl});
        const frame: Frame = {group: new OriginalModelSettlementGroupService(), native: new Set(), async: new Map(), controlFor,
          entered: false, invoking: false, closed: false, unused: false, backgroundFenced: false, fault: false, confirmed: false,
          controlling: false, preparingControl: false, controlForwarded: false};
        if (controlFor) controlFor.controlFrame = frame;
        return Object.freeze({
          ...(forwardBound && !controlFor ? {async controlTask(raw: unknown, control: HeadlessToolCallContext): Promise<HeadlessToolCallOutcome> {
            if (!frame.entered || !frame.closed || frame.invoking || frame.confirmed || frame.fault || frame.controlling ||
                frame.observation || (!frame.forwardBinding && !(frame.conversationBinding && frame.conversationBinding.turnId)) ||
                !frame.native.size && !frame.async.size) return notDispatched;
            frame.controlling = true;
            try {
              return await controlParents.run(frame, async () => {
                let request: Record<string, unknown>;
                try {
                  request = readStrictPassiveRecord(raw, ["name", "argumentsJson"]);
                  if (Object.keys(request).length !== 2 || typeof request.name !== "string" || typeof request.argumentsJson !== "string" ||
                      request.argumentsJson.length > HEADLESS_TOOL_INPUT_BYTES || Buffer.byteLength(request.argumentsJson, "utf8") > HEADLESS_TOOL_INPUT_BYTES)
                    return notDispatched;
                } catch {return notDispatched;}
                if (!originalsCurrent(frame)) return unconfirmed;
                if (frame.pendingControl) {
                  const previous = frame.pendingControl, fact = originalOutcome(previous.isSettled());
                  if (!fact.supported) {frame.fault = true; return unconfirmed;}
                  const result = await fact.outcome;
                  if (!result.ok || typeof result.value !== "boolean") {frame.fault = true; return unconfirmed;}
                  if (!result.value) return unconfirmed;
                  frame.async.delete(previous); frame.pendingControl = undefined;
                }
                if (frame.native.size + frame.async.size >= maximumOriginals) return notDispatched;
                let child: HeadlessAutomationInvocation<HeadlessToolCallOutcome> | undefined;
                frame.preparingControl = true;
                try {child = scope.tools.prepare(Object.freeze({name: request.name as string,
                  argumentsJson: request.argumentsJson as string}), control);}
                finally {frame.preparingControl = false;}
                if (!child) return notDispatched;
                const invoke = originalMethod(child, "invoke"), observe = originalMethod(child, "isSettled");
                // Attach the actual new read/outer-disclosure frame before any
                // permission callback or Root effect. It creates no reservation.
                frame.async.set(child, {receiver: child, invoke, observe}); frame.pendingControl = child;
                const result = await child.invoke();
                const observed = originalOutcome(child.isSettled());
                if (!observed.supported) {frame.fault = true; return unconfirmed;}
                const fact = await observed.outcome;
                if (!fact.ok || typeof fact.value !== "boolean") {frame.fault = true; return unconfirmed;}
                if (!fact.value) return unconfirmed;
                frame.async.delete(child); frame.pendingControl = undefined;
                return result;
              });
            } catch {frame.fault = true; return unconfirmed;}
            finally {frame.controlling = false;}
          }} : {}),
          async invoke(): Promise<HeadlessToolCallOutcome> {
            if (frame.entered) throw unavailable();
            frame.entered = frame.invoking = true; let brokerEntered = false;
            try {
              if (!currentControl()) {frame.unused = true; return notDispatched;}
              return await frames.run(frame, async () => {
                brokerEntered = true;
                const pending: unknown = Reflect.apply(call, broker, [copied, fixedControl]);
                const observed = originalOutcome(pending);
                if (!observed.supported) {frame.fault = true; return unconfirmed;}
                const result = await observed.outcome;
                if (!result.ok) {frame.fault = true; return unconfirmed;}
                return result.value as HeadlessToolCallOutcome;
              });
            } catch {if (brokerEntered) frame.fault = true; else frame.unused = true; return brokerEntered ? unconfirmed : notDispatched;}
            finally {frame.invoking = false; frame.closed = true; frame.group.seal();}
          },
          async isSettled(): Promise<boolean> {
            if (frame.controlling) return false;
            if (frame.confirmed) return true;
            if (!frame.entered || frame.invoking || !frame.closed || frame.fault) return false;
            if (frame.observation) return awaitOriginalFrame(frame, frame.observation);
            if (frame.unused || frame.backgroundFenced) {frame.confirmed = true; return true;}
            if (!frame.native.size && !frame.async.size) return false;
            const ancestry = Object.freeze([...(observing.getStore() ?? []), frame]);
            const observation = Promise.resolve().then(() => frames.run(frame, () => observing.run(ancestry, async () => {
              if (!originalsCurrent(frame)) {frame.fault = true; return false;}
              for (const source of frame.async.values()) {
                const observed = originalOutcome(Reflect.apply(source.observe, source.receiver, []));
                if (!observed.supported) {frame.fault = true; return false;}
                const result = await observed.outcome;
                if (!result.ok || typeof result.value !== "boolean" || !originalsCurrent(frame)) {frame.fault = true; return false;}
                if (result.value !== true) return false;
              }
              const nativeDone = !frame.native.size || frame.group.isSettled();
              return nativeDone && !frame.fault && frame.closed && !frame.invoking && originalsCurrent(frame);
            }))).catch(() => {frame.fault = true; return false;});
            frame.observation = observation.then(positive => {
              frame.observation = undefined;
              const confirmed = positive && !frame.fault && frame.closed && !frame.invoking && originalsCurrent(frame);
              if (confirmed) frame.confirmed = true;
              return confirmed;
            });
            return awaitOriginalFrame(frame, frame.observation);
          },
        });
      } catch {return;}
    }}),
  };
  return Object.freeze(scope);
}

/** Absent selection preserves the old path; malformed selection is a denied
 * registration capability, never an absent-selection compatibility fallback. */
export function captureOriginalTrainingInvocationRegistration(options: object):
  ((invocation: HeadlessAutomationInvocation<unknown>) => boolean) | undefined {
  const deny = () => false;
  try {
    if (types.isProxy(options)) return deny;
    const descriptor = Object.getOwnPropertyDescriptor(options, "originalModelInvocationCapture");
    if (!descriptor) return "originalModelInvocationCapture" in options ? deny : undefined;
    if (!("value" in descriptor)) return deny;
    if (descriptor.value === undefined) return;
    const receiver: unknown = descriptor.value, retain = originalMethod(receiver, "retainOriginalInvocation");
    return invocation => {
      try {
        const same = () => {
          const latest = Object.getOwnPropertyDescriptor(options, "originalModelInvocationCapture");
          return latest && "value" in latest && latest.value === receiver && sameMethod(receiver, "retainOriginalInvocation", retain);
        };
        if (!same()) return false;
        const retained: unknown = Reflect.apply(retain, receiver, [invocation]);
        if (types.isPromise(retained)) observeOriginalHeadlessPromise(retained, () => undefined, () => undefined);
        return retained === true && !!same();
      } catch {return false;}
    };
  } catch {return deny;}
}
