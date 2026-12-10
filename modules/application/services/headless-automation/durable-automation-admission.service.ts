import type {HeadlessHostIncarnationId} from "../../../contracts/headless";
import type {AutomationAdmissionStatePort, AutomationAdmissionStateReservation, AutomationAdmissionStateCall,
  HeadlessAutomationOwner, HeadlessAutomationInvocation, HeadlessAutomationCallOutcome,
  DurableAutomationAdmissionPort, DurableAutomationAdmissionResult, DurableAutomationLease} from "../../ports/headless-automation";
import {ExclusiveAutomationAdmissionService} from "./exclusive-automation-admission.service";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";

const busy = Object.freeze({kind: "busy"} as const), unavailable = Object.freeze({kind: "unavailable"} as const);
const unconfirmed = Object.freeze({kind: "unconfirmed"} as const);
const notDispatched = Object.freeze({kind: "not-dispatched"} as const);
const keys = ["hostIncarnationId", "organizationId", "workspaceId", "principalId", "registeredClientId", "automationId"] as const;
type Phase = "reserved" | "calling" | "retiring" | "retired" | "unconfirmed";
const nativePromise = Promise, nativeThen = Promise.prototype.then,
  nativeSpecies = Object.getOwnPropertyDescriptor(Promise, Symbol.species);
type ControlObservation = {readonly ok: true; readonly value: unknown} | {readonly ok: false};
function observeControl(pending: unknown): Promise<ControlObservation> | undefined {
  try {
    if (!pending || types.isProxy(pending) || !types.isPromise(pending) || Object.getPrototypeOf(pending) !== nativePromise.prototype) return;
    const own = Object.getOwnPropertyDescriptor(pending, "constructor"), constructor = Object.getOwnPropertyDescriptor(nativePromise.prototype, "constructor"),
      species = Object.getOwnPropertyDescriptor(nativePromise, Symbol.species);
    if (own && (!("value" in own) || own.value !== undefined && own.value !== nativePromise) ||
        !constructor || !("value" in constructor) || constructor.value !== nativePromise || !species ||
        species.get !== nativeSpecies?.get || species.set !== nativeSpecies?.set || species.value !== nativeSpecies?.value) return;
    // Fulfilled data is boxed inside the original consumer. Never assimilate
    // its then property while forwarding an unvalidated private result.
    const observed = new nativePromise<ControlObservation>(resolve => {
      Reflect.apply(nativeThen, pending, [(value: unknown) => resolve({ok: true, value}), () => resolve({ok: false})]);
    });
    if (Object.getOwnPropertyDescriptor(pending, "then")) return;
    return observed;
  } catch {return;}
}
function captureTaskControl(source: HeadlessAutomationInvocation<unknown>) {
  try {
    const keys = ["invoke", "isSettled", "controlTask"] as const;
    const fields = readStrictPassiveRecord(source, keys);
    if (Object.keys(fields).length !== 3 || keys.some(key => typeof fields[key] !== "function" || types.isProxy(fields[key]))) return;
    const same = () => {
      try {const current = readStrictPassiveRecord(source, keys);
        return Object.keys(current).length === 3 && keys.every(key => current[key] === fields[key]);}
      catch {return false;}
    };
    return Object.freeze({source, method: fields.controlTask as Function, same});
  } catch {return;}
}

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
    let originalTaskControl: ReturnType<typeof captureTaskControl>, controlling = false, controlUnconfirmed = false;
    const current = (signal: AbortSignal) => {
      try {return this.ready() && captured.isCurrent() && !signal.aborted;} catch {return false;}
    };
    const lease: DurableAutomationLease = Object.freeze({
      call: async <T>(invocation: HeadlessAutomationInvocation<T>, signal: AbortSignal): Promise<HeadlessAutomationCallOutcome<T>> => {
        if (phase === "unconfirmed") return unconfirmed;
        if (phase === "retired") return notDispatched;
        if (phase !== "reserved") return busy;
        let invoke: () => Promise<T>, observe: () => Promise<boolean>;
        const taskControl = captureTaskControl(invocation);
        try {
          invoke = invocation.invoke.bind(invocation); observe = invocation.isSettled.bind(invocation);
          if (!current(signal)) return notDispatched;
        } catch {return notDispatched;}
        // All callback/property reads precede the final synchronous phase fence.
        if (phase !== "reserved") return phase === "unconfirmed" ? unconfirmed : busy;
        phase = "calling";
        originalTaskControl = undefined;
        originalPending = undefined; knownIdle = false; callFrameOpen = true;
        let issued: AutomationAdmissionStateCall | undefined;
        let dispatched = false;
        try {
          const issuance = await saved.issue();
          if (issuance.kind !== "issued") {phase = "unconfirmed"; return unconfirmed;}
          const confirm = issuance.call.confirmSettled, mark = issuance.call.markUnconfirmed;
          issued = Object.freeze({confirmSettled: confirm.bind(issuance.call), markUnconfirmed: mark.bind(issuance.call)});
          // Original local admission repeats readiness/identity/signal checks immediately before invoke.
          const result = current(signal) ? await local.call({invoke: () => {dispatched = true; originalTaskControl = taskControl; return invoke();},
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
      controlTask: async (request: unknown, control: {readonly signal: AbortSignal; isCurrent(): boolean}) => {
        if (controlling) return busy;
        if (controlUnconfirmed) return unconfirmed;
        const source = originalTaskControl;
        if (phase !== "unconfirmed" || callFrameOpen || !source || !originalPending && !knownIdle) return notDispatched;
        // Install before liveness/descriptor callbacks. Retirement, reentry and
        // competing controls cannot cross this original control's outer frame.
        controlling = true; let entered = false;
        try {
          const fields = readStrictPassiveRecord(control, ["signal", "isCurrent"]),
            signal = fields.signal as AbortSignal, active = fields.isCurrent;
          const aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")?.get;
          if (Object.keys(fields).length !== 2 || typeof active !== "function" || types.isProxy(active) || !aborted) return notDispatched;
          const same = () => {const latest = readStrictPassiveRecord(control, ["signal", "isCurrent"]);
            return Object.keys(latest).length === 2 && latest.signal === signal && latest.isCurrent === active;};
          const live = () => {
            try {
              if (!same() || !source.same() || !this.ready() || Reflect.apply(aborted, signal, []) !== false) return false;
              const result: unknown = Reflect.apply(active, control, []);
              if (types.isPromise(result)) observeControl(result);
              return result === true && same() && source.same() && this.ready() && Reflect.apply(aborted, signal, []) === false;
            } catch {return false;}
          };
          if (!live()) return notDispatched;
          entered = true;
          const observed = observeControl(Reflect.apply(source.method, source.source, [request, Object.freeze({signal, isCurrent: live})]));
          if (!observed) {controlUnconfirmed = true; return unconfirmed;}
          const result = await observed;
          if (!result.ok || !source.same()) {controlUnconfirmed = true; return unconfirmed;}
          return live() ? Object.freeze({kind: "settled" as const, value: result.value}) : unconfirmed;
        } catch {if (entered) {controlUnconfirmed = true; return unconfirmed;} return notDispatched;}
        finally {controlling = false;}
      },
      retire: async () => {
        if (controlling) return "denied";
        if (controlUnconfirmed) return "unconfirmed";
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
