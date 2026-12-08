import type {HeadlessAutomationOwner} from "./automation-admission.port";

export type AutomationAdmissionStatePhase = "empty" | "idle" | "reserved" | "issued" | "unconfirmed";
/** Inspection is descriptive only. It cannot reconstruct an original reservation or call. */
export interface AutomationAdmissionStateSnapshot {
  readonly phase: AutomationAdmissionStatePhase;
  readonly revision: number;
}
export interface AutomationAdmissionStateCall {
  /** Observe already confirmed original invocation/cleanup, never start, cancel,
   * close or infer completion from passive status. This private callback stays
   * outside retriable metadata transactions and supplies no business permission.
   * Original host/identity custody remains required after business revocation;
   * this capability cannot issue another call or restore business permission. */
  confirmSettled(observeOriginalSettlement: () => Promise<boolean>): Promise<"confirmed" | "denied" | "unconfirmed">;
  markUnconfirmed(): Promise<"unconfirmed">;
}
export interface AutomationAdmissionStateReservation {
  /** Only acknowledged intent issuance can return an original call capability.
   * This is necessary metadata, never execution/approval authority by itself. */
  issue(): Promise<{readonly kind: "issued"; readonly call: AutomationAdmissionStateCall} |
    {readonly kind: "denied" | "unconfirmed"}>;
  /** Only this reserved lease without an issued/uncertain call can retire. */
  retire(): Promise<"retired" | "denied" | "unconfirmed">;
}
/** Host-selected durable state; original authorization/readiness and application
 * admission remain mandatory. No saved identifier or new instance can adopt work. */
export interface AutomationAdmissionStatePort {
  inspect(): Promise<AutomationAdmissionStateSnapshot>;
  reserve(owner: HeadlessAutomationOwner): Promise<{
    readonly kind: "reserved"; readonly reservation: AutomationAdmissionStateReservation;
  } | {readonly kind: "busy" | "unavailable" | "unconfirmed"}>;
}
