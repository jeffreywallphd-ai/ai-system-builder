import type {HeadlessAutomationOwner, HeadlessAutomationInvocation, HeadlessAutomationCallOutcome} from "./automation-admission.port";

/** Private original capability. Metadata acknowledgement is not business authority. */
export interface DurableAutomationLease {
  call<T>(invocation: HeadlessAutomationInvocation<T>, signal: AbortSignal): Promise<HeadlessAutomationCallOutcome<T>>;
  /** Optional compatibility seam. Only the acknowledged dispatched original
   * source can service controls; never a caller-supplied replacement executor.
   * Settled means this control frame closed, not that its task/native work did.
   * Missing support refuses control; it grants no alternate path or retry. */
  controlTask?(...args: Parameters<NonNullable<HeadlessAutomationInvocation<unknown>["controlTask"]>>):
    Promise<HeadlessAutomationCallOutcome<unknown>>;
  /** Only known idle original ownership may retire, including after revocation. */
  retire(): Promise<"retired" | "denied" | "unconfirmed">;
}
export type DurableAutomationAdmissionResult =
  | {readonly kind: "admitted"; readonly lease: DurableAutomationLease}
  | {readonly kind: "busy" | "unavailable" | "unconfirmed"};
export interface DurableAutomationAdmissionPort {
  acquire(owner: HeadlessAutomationOwner): Promise<DurableAutomationAdmissionResult>;
}
