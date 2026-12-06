import type {HeadlessAutomationOwner, HeadlessAutomationInvocation, HeadlessAutomationCallOutcome} from "./automation-admission.port";

/** Private original capability. Metadata acknowledgement is not business authority. */
export interface DurableAutomationLease {
  call<T>(invocation: HeadlessAutomationInvocation<T>, signal: AbortSignal): Promise<HeadlessAutomationCallOutcome<T>>;
  /** Only known idle original ownership may retire, including after revocation. */
  retire(): Promise<"retired" | "denied" | "unconfirmed">;
}
export type DurableAutomationAdmissionResult =
  | {readonly kind: "admitted"; readonly lease: DurableAutomationLease}
  | {readonly kind: "busy" | "unavailable" | "unconfirmed"};
export interface DurableAutomationAdmissionPort {
  acquire(owner: HeadlessAutomationOwner): Promise<DurableAutomationAdmissionResult>;
}
