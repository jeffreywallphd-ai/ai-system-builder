import {AsyncLocalStorage} from "node:async_hooks";
import {types} from "node:util";
import {isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "../../../contracts/headless";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import type {HeadlessAutomationOwner, HeadlessAutomationInvocation, HeadlessAutomationLease,
  HeadlessAutomationAdmissionPort, HeadlessAutomationAdmissionResult, HeadlessAutomationCallOutcome,
  HeadlessAutomationPhase} from "../../ports/headless-automation";

const busy = Object.freeze({kind: "busy"} as const);
const unavailable = Object.freeze({kind: "unavailable"} as const);
const notDispatched = Object.freeze({kind: "not-dispatched"} as const);
const unconfirmed = Object.freeze({kind: "unconfirmed"} as const);
const identityKeys = ["hostIncarnationId", "organizationId", "workspaceId", "principalId",
  "registeredClientId", "automationId"] as const;
type Identity = Readonly<Pick<HeadlessAutomationOwner, typeof identityKeys[number]>>;
interface OriginalCall {readonly observe: () => unknown; closed: boolean; confirmed: boolean; fault: boolean;
  retirementReady: boolean; observation?: Promise<boolean>}
interface Slot {phase: Exclude<HeadlessAutomationPhase, "idle">; readonly current: () => boolean; original?: OriginalCall}
const NativePromise = Promise, nativeThen = Promise.prototype.then;
const nativeSpecies = Object.getOwnPropertyDescriptor(NativePromise, Symbol.species);
function observeOriginal(read: () => unknown): Promise<boolean> {
  return new NativePromise(resolve => {
    try {
      const value = read();
      if (!value || types.isProxy(value) || !types.isPromise(value) || Object.getPrototypeOf(value) !== NativePromise.prototype) return resolve(false);
      const own = Object.getOwnPropertyDescriptor(value, "constructor"), inherited = Object.getOwnPropertyDescriptor(NativePromise.prototype, "constructor"),
        species = Object.getOwnPropertyDescriptor(NativePromise, Symbol.species);
      if (own && (!("value" in own) || own.value !== undefined && own.value !== NativePromise) ||
          !inherited || !("value" in inherited) || inherited.value !== NativePromise || !species ||
          species.get !== nativeSpecies?.get || species.set !== nativeSpecies?.set || species.value !== nativeSpecies?.value) return resolve(false);
      const attached = Reflect.apply(nativeThen, value, [(result: unknown) => resolve(result === true), () => resolve(false)]);
      if (Object.getOwnPropertyDescriptor(value, "then")) resolve(false);
      void attached;
    } catch {resolve(false);}
  });
}
const opaque = (v: unknown): v is string => typeof v === "string" && !!v.length && v.length <= 512 &&
  v.trim() === v && !/[\u0000-\u001f\u007f]/.test(v);

/** Private application component. It starts no host, worker, provider or task.
 * Production composition must restore durable custody and bind original owners
 * before its required readiness gate can return true. */
export class ExclusiveAutomationAdmissionService implements HeadlessAutomationAdmissionPort {
  private slot?: Slot;
  private readonly host: HeadlessHostIncarnationId;
  private readonly ready: () => boolean;
  private readonly observing = new AsyncLocalStorage<OriginalCall>();
  public constructor(options: {readonly hostIncarnationId: HeadlessHostIncarnationId;
    readonly isAdmissionReady: () => boolean}) {
    const {hostIncarnationId, isAdmissionReady} = options;
    if (!isHeadlessHostIncarnationId(hostIncarnationId) || typeof isAdmissionReady !== "function")
      throw new Error("Automation admission is unavailable.");
    this.host = hostIncarnationId;
    const ready = isAdmissionReady.bind(options);
    this.ready = () => {try {return ready() === true;} catch {return false;}};
  }

  public inspect(): Readonly<{phase: HeadlessAutomationPhase}> {
    return Object.freeze({phase: this.slot?.phase ?? "idle"});
  }

  public tryAcquire(owner: HeadlessAutomationOwner): HeadlessAutomationAdmissionResult {
    if (this.slot) return busy;
    if (!this.ready()) return unavailable;
    let current: () => boolean;
    try {
      const identity: Identity = Object.freeze({hostIncarnationId: owner.hostIncarnationId,
        organizationId: owner.organizationId, workspaceId: owner.workspaceId, principalId: owner.principalId,
        registeredClientId: owner.registeredClientId, automationId: owner.automationId});
      const originalCurrent = owner.isCurrent;
      if (identity.hostIncarnationId !== this.host || !isOrganizationId(identity.organizationId) ||
          !isWorkspaceId(identity.workspaceId) || !isHeadlessHostIncarnationId(identity.automationId) ||
          !opaque(identity.principalId) || !opaque(identity.registeredClientId) || typeof originalCurrent !== "function") return unavailable;
      const boundCurrent = originalCurrent.bind(owner);
      const same = () => owner.isCurrent === originalCurrent && identityKeys.every(key => owner[key] === identity[key]);
      current = () => {try {return same() && boundCurrent() === true && same();} catch {return false;}};
      if (!current() || !this.ready()) return unavailable;
    } catch {return unavailable;}
    // No await, callback or queue between the final slot comparison and reservation.
    if (!current()) return unavailable;
    if (this.slot) return busy;
    const slot: Slot = {phase: "reserved", current};
    this.slot = slot;
    const lease: HeadlessAutomationLease = Object.freeze({
      call: <T>(invocation: HeadlessAutomationInvocation<T>, signal: AbortSignal) => this.call(slot, invocation, signal),
      observeOriginalSettlement: () => this.observeSettlement(slot),
      retire: () => {
        if (this.slot !== slot || slot.phase !== "reserved" &&
            !(slot.phase === "unconfirmed" && slot.original?.closed && slot.original.retirementReady)) return false;
        this.slot = undefined;
        return true;
      },
    });
    return Object.freeze({kind: "admitted", lease});
  }

  private async observeSettlement(slot: Slot): Promise<boolean> {
    if (this.slot !== slot || slot.phase !== "unconfirmed") return false;
    const original = slot.original;
    if (!original?.closed || original.fault) return false;
    if (original.retirementReady) return true;
    if (original.observation) {
      if (this.observing.getStore() === original) {original.fault = true; return false;}
      return original.observation;
    }
    const pending = NativePromise.resolve().then(() => this.observing.run(original,
      () => original.confirmed ? NativePromise.resolve(true) : observeOriginal(original.observe)));
    original.observation = pending.then(positive => {
      original.observation = undefined;
      if (positive !== true || original.fault || this.slot !== slot || slot.original !== original || slot.phase !== "unconfirmed" || !original.closed) return false;
      original.confirmed = original.retirementReady = true; return true;
    });
    return original.observation;
  }

  private async call<T>(slot: Slot, invocation: HeadlessAutomationInvocation<T>, signal: AbortSignal): Promise<HeadlessAutomationCallOutcome<T>> {
    if (this.slot !== slot) return notDispatched;
    if (slot.phase === "unconfirmed") return unconfirmed;
    if (slot.phase !== "reserved") return busy;
    let invoke: () => Promise<T>, settled: () => Promise<boolean>;
    try {
      const invokeMethod = invocation.invoke, settleMethod = invocation.isSettled;
      if (typeof invokeMethod !== "function" || typeof settleMethod !== "function") return notDispatched;
      invoke = invokeMethod.bind(invocation);
      settled = settleMethod.bind(invocation);
      if (!this.ready() || !slot.current() || signal.aborted) return notDispatched;
    } catch {return notDispatched;}
    // Atomic admission precedes the first invocation; reentrant calls see busy.
    if (this.slot !== slot) return notDispatched;
    if (slot.phase !== "reserved") return slot.phase === "unconfirmed" ? unconfirmed : busy;
    slot.phase = "calling";
    const original: OriginalCall = {observe: settled, closed: false, confirmed: false, retirementReady: false, fault: false};
    slot.original = original;
    try {
      const value = await invoke();
      const continued = this.ready() && slot.current() && !signal.aborted;
      // This is safe original settlement observation, not another business effect.
      const confirmed = await observeOriginal(original.observe);
      original.confirmed = confirmed;
      if (confirmed !== true || !continued || !this.ready() || !slot.current() || signal.aborted) {
        slot.phase = "unconfirmed";
        return unconfirmed;
      }
      slot.phase = "reserved";
      return Object.freeze({kind: "settled", value});
    } catch {
      slot.phase = "unconfirmed";
      return unconfirmed;
    } finally {original.closed = true;}
  }
}
