import {AsyncLocalStorage} from "node:async_hooks";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {HeadlessToolBrokerPort, HeadlessToolCallContext, HeadlessToolCallOutcome} from "../../../application/ports/headless-tools";
import type {HeadlessAutomationInvocation, OriginalModelSettlementWitness, DurableAutomationAdmissionPort, HeadlessAutomationOwner} from "../../../application/ports/headless-automation";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import type {FrontierAssistantToolInvocationPort} from "../../../application/ports/frontier-assistant";
import {OriginalModelSettlementGroupService} from "../../../application/services/headless-automation/original-model-settlement-group.service";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";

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
  const same = () => {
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
    bindOriginalOwners: binding.bindOriginalOwners});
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
}

/** Per-original-call accounting only. It grants no permission, executes only
 * the same broker and never acquires/releases capacity or discovers task IDs. */
export function composeOriginalModelInvocationScope(broker: HeadlessToolBrokerPort): OriginalModelInvocationScope {
  const call = originalMethod(broker, "call"), frames = new AsyncLocalStorage<Frame>();
  const aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")?.get;
  if (!aborted) throw unavailable();
  const registering = () => {
    const frame = frames.getStore();
    return frame && frame.invoking && !frame.closed && !frame.backgroundFenced && !frame.fault ? frame : undefined;
  };
  const originalsCurrent = (frame: Frame) => [...frame.async.values()].every(source =>
    sameMethod(source.receiver, "invoke", source.invoke) && sameMethod(source.receiver, "isSettled", source.observe));
  const scope: OriginalModelInvocationScope = {
    retainOriginalModel(witness) {
      const frame = registering(); if (!frame) return false;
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
        const frame: Frame = {group: new OriginalModelSettlementGroupService(), native: new Set(), async: new Map(),
          entered: false, invoking: false, closed: false, unused: false, backgroundFenced: false, fault: false, confirmed: false};
        return Object.freeze({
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
