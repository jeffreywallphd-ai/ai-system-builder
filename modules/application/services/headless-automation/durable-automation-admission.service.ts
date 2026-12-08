import type {HeadlessHostIncarnationId} from "../../../contracts/headless";
import type {AutomationAdmissionStatePort, AutomationAdmissionStateReservation, AutomationAdmissionStateCall,
  HeadlessAutomationOwner, HeadlessAutomationInvocation, HeadlessAutomationCallOutcome,
  DurableAutomationAdmissionPort, DurableAutomationAdmissionResult, DurableAutomationLease} from "../../ports/headless-automation";
import {ExclusiveAutomationAdmissionService} from "./exclusive-automation-admission.service";

const busy = Object.freeze({kind: "busy"} as const), unavailable = Object.freeze({kind: "unavailable"} as const);
const unconfirmed = Object.freeze({kind: "unconfirmed"} as const);
const notDispatched = Object.freeze({kind: "not-dispatched"} as const);
const keys = ["hostIncarnationId", "organizationId", "workspaceId", "principalId", "registeredClientId", "automationId"] as const;
type Phase = "reserved" | "calling" | "retiring" | "retired" | "unconfirmed";

/** Composes acknowledged metadata with original local invocation ownership.
 * It neither selects a backend nor establishes runtime readiness/permissions. */
export class DurableAutomationAdmissionService implements DurableAutomationAdmissionPort {
  private readonly local: ExclusiveAutomationAdmissionService;
  private readonly reserve: AutomationAdmissionStatePort["reserve"];
  private readonly ready: () => boolean;
  public constructor(options: {readonly hostIncarnationId: HeadlessHostIncarnationId;
    readonly isAdmissionReady: () => boolean; readonly state: AutomationAdmissionStatePort}) {
    const ready = options.isAdmissionReady.bind(options), reserve = options.state.reserve;
    this.ready = () => {try {return ready() === true;} catch {return false;}};
    this.local = new ExclusiveAutomationAdmissionService({hostIncarnationId: options.hostIncarnationId, isAdmissionReady: this.ready});
    if (typeof reserve !== "function") throw new Error("Automation admission is unavailable.");
    this.reserve = reserve.bind(options.state);
  }

  public async acquire(owner: HeadlessAutomationOwner): Promise<DurableAutomationAdmissionResult> {
    let captured: HeadlessAutomationOwner;
    try {
      const original = owner.isCurrent, identity = Object.freeze({hostIncarnationId: owner.hostIncarnationId,
        organizationId: owner.organizationId, workspaceId: owner.workspaceId, principalId: owner.principalId,
        registeredClientId: owner.registeredClientId, automationId: owner.automationId});
      const current = original.bind(owner);
      const same = () => owner.isCurrent === original && keys.every(key => owner[key] === identity[key]);
      captured = Object.freeze({...identity, isCurrent: () => {
        try {return same() && current() === true && same();} catch {return false;}
      }});
    } catch {return unavailable;}
    const admitted = this.local.tryAcquire(captured);
    if (admitted.kind !== "admitted") return admitted;
    const local = admitted.lease;
    let saved: AutomationAdmissionStateReservation;
    try {
      const result = await this.reserve(captured);
      if (result.kind !== "reserved") {
        if (result.kind !== "unconfirmed") local.retire();
        return result.kind === "busy" ? busy : result.kind === "unavailable" ? unavailable : unconfirmed;
      }
      const issue = result.reservation.issue, retire = result.reservation.retire;
      if (typeof issue !== "function" || typeof retire !== "function") return unconfirmed;
      saved = Object.freeze({issue: issue.bind(result.reservation), retire: retire.bind(result.reservation)});
      if (!this.ready() || !captured.isCurrent()) {
        if (await saved.retire() === "retired") local.retire();
        return unavailable;
      }
    } catch {return unconfirmed;}
    // No callback between the final currentness check and publishing this capability.
    if (!this.ready() || !captured.isCurrent()) return unconfirmed;
    let phase: Phase = "reserved";
    let originalPending: AutomationAdmissionStateCall | undefined, knownIdle = false, callFrameOpen = false;
    const current = (signal: AbortSignal) => {
      try {return this.ready() && captured.isCurrent() && !signal.aborted;} catch {return false;}
    };
    const lease: DurableAutomationLease = Object.freeze({
      call: async <T>(invocation: HeadlessAutomationInvocation<T>, signal: AbortSignal): Promise<HeadlessAutomationCallOutcome<T>> => {
        if (phase === "unconfirmed") return unconfirmed;
        if (phase === "retired") return notDispatched;
        if (phase !== "reserved") return busy;
        let invoke: () => Promise<T>, observe: () => Promise<boolean>;
        try {
          invoke = invocation.invoke.bind(invocation); observe = invocation.isSettled.bind(invocation);
          if (!current(signal)) return notDispatched;
        } catch {return notDispatched;}
        // All callback/property reads precede the final synchronous phase fence.
        if (phase !== "reserved") return phase === "unconfirmed" ? unconfirmed : busy;
        phase = "calling";
        originalPending = undefined; knownIdle = false; callFrameOpen = true;
        let issued: AutomationAdmissionStateCall | undefined;
        let dispatched = false;
        try {
          const issuance = await saved.issue();
          if (issuance.kind !== "issued") {phase = "unconfirmed"; return unconfirmed;}
          const confirm = issuance.call.confirmSettled, mark = issuance.call.markUnconfirmed;
          issued = Object.freeze({confirmSettled: confirm.bind(issuance.call), markUnconfirmed: mark.bind(issuance.call)});
          // Original local admission repeats readiness/identity/signal checks immediately before invoke.
          const result = current(signal) ? await local.call({invoke: () => {dispatched = true; return invoke();},
            isSettled: observe}, signal) : notDispatched;
          if (result.kind !== "settled" && result.kind !== "not-dispatched") {
            if (result.kind === "unconfirmed" && dispatched) originalPending = issued;
            phase = "unconfirmed"; await issued.markUnconfirmed(); return unconfirmed;
          }
          // These are cached original facts, never passive status or a new cleanup operation.
          // This same private local owner validated the raw original observer;
          // never assimilate or normalize its return in an async wrapper first.
          const confirmation = await issued.confirmSettled(async () => !dispatched || result.kind === "settled");
          if (confirmation !== "confirmed") {phase = "unconfirmed"; return unconfirmed;}
          knownIdle = true;
          if (result.kind === "settled") {
            if (!current(signal)) {phase = "unconfirmed"; return unconfirmed;}
            phase = "reserved";
            return Object.freeze({kind: "settled", value: result.value});
          }
          phase = "reserved";
          return notDispatched;
        } catch {
          phase = "unconfirmed";
          try {await issued?.markUnconfirmed();} catch { /* Original uncertain state remains occupied. */ }
          return unconfirmed;
        } finally {callFrameOpen = false;}
      },
      retire: async () => {
        if (phase === "unconfirmed") {
          if (callFrameOpen || !originalPending && !knownIdle) return "unconfirmed";
          phase = "retiring";
          try {
            if (!knownIdle) {
              if (!this.ready() || await local.observeOriginalSettlement() !== true || !this.ready()) {
                phase = "unconfirmed"; return "unconfirmed";
              }
              const original = originalPending!;
              // An unknown confirmation acknowledgement is never retried or
              // reconstructed from a row. Consume this exact original attempt.
              originalPending = undefined;
              if (await original.confirmSettled(async () => true) !== "confirmed") {
                phase = "unconfirmed"; return "unconfirmed";
              }
              knownIdle = true;
            }
          } catch {originalPending = undefined; knownIdle = false; phase = "unconfirmed"; return "unconfirmed";}
        } else if (phase !== "reserved") return "denied";
        phase = "retiring";
        try {
          knownIdle = false;
          if (await saved.retire() !== "retired") {phase = "unconfirmed"; return "unconfirmed";}
          if (!this.ready()) {phase = "unconfirmed"; return "unconfirmed";}
          if (!local.retire()) {phase = "unconfirmed"; return "unconfirmed";}
          phase = "retired"; return "retired";
        } catch {phase = "unconfirmed"; return "unconfirmed";}
      },
    });
    return Object.freeze({kind: "admitted", lease});
  }
}
