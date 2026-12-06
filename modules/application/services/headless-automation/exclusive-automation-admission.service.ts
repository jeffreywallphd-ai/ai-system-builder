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
interface Slot {phase: Exclude<HeadlessAutomationPhase, "idle">; readonly current: () => boolean}
const opaque = (v: unknown): v is string => typeof v === "string" && !!v.length && v.length <= 512 &&
  v.trim() === v && !/[\u0000-\u001f\u007f]/.test(v);

/** Private application component. It starts no host, worker, provider or task.
 * Production composition must restore durable custody and bind original owners
 * before its required readiness gate can return true. */
export class ExclusiveAutomationAdmissionService implements HeadlessAutomationAdmissionPort {
  private slot?: Slot;
  private readonly host: HeadlessHostIncarnationId;
  private readonly ready: () => boolean;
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
      retire: () => {
        if (this.slot !== slot || slot.phase !== "reserved") return false;
        this.slot = undefined;
        return true;
      },
    });
    return Object.freeze({kind: "admitted", lease});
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
    try {
      const value = await invoke();
      const continued = this.ready() && slot.current() && !signal.aborted;
      // This is safe original settlement observation, not another business effect.
      const confirmed = await settled();
      if (confirmed !== true || !continued || !this.ready() || !slot.current() || signal.aborted) {
        slot.phase = "unconfirmed";
        return unconfirmed;
      }
      slot.phase = "reserved";
      return Object.freeze({kind: "settled", value});
    } catch {
      slot.phase = "unconfirmed";
      return unconfirmed;
    }
  }
}
