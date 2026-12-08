import type {HeadlessHostIncarnationId} from "../../../contracts/headless";
import type {HeadlessOperationScope} from "../system-builder";

/** Trusted host/application context only; never deserialize lineage from model output. */
export interface HeadlessAutomationOwner extends HeadlessOperationScope {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly automationId: string;
  readonly isCurrent: () => boolean;
}

/** Captured original invocation and its independent original completion witness.
 * A tool reply, status row or AbortSignal is not this witness. Never serialize it. */
export interface HeadlessAutomationInvocation<T> {
  invoke(): Promise<T>;
  isSettled(): Promise<boolean>;
}
export type HeadlessAutomationCallOutcome<T> =
  | {readonly kind: "settled"; readonly value: T}
  | {readonly kind: "not-dispatched" | "unconfirmed" | "busy"};

/** Opaque process-local capability, not a transferable lease ID or permission grant. */
export interface HeadlessAutomationLease {
  call<T>(invocation: HeadlessAutomationInvocation<T>, signal: AbortSignal): Promise<HeadlessAutomationCallOutcome<T>>;
  /** Observe only this closed original call, with no business effect or result
   * delivery. True permits retirement, never resumption of an uncertain lease. */
  observeOriginalSettlement(): Promise<boolean>;
  /** Only this already quiescent lease can retire. Uncertain calls cannot retire. */
  retire(): boolean;
}
export type HeadlessAutomationAdmissionResult =
  | {readonly kind: "admitted"; readonly lease: HeadlessAutomationLease}
  | {readonly kind: "busy" | "unavailable"};
export type HeadlessAutomationPhase = "idle" | "reserved" | "calling" | "unconfirmed";

/** One host-selected instance. Original business authorization remains mandatory. */
export interface HeadlessAutomationAdmissionPort {
  tryAcquire(owner: HeadlessAutomationOwner): HeadlessAutomationAdmissionResult;
  inspect(): Readonly<{phase: HeadlessAutomationPhase}>;
}
