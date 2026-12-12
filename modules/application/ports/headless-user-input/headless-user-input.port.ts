import type {HeadlessHostIncarnationId, HeadlessUserInputQuestion, HeadlessUserInputTarget, HeadlessUserInputAnswer} from "../../../contracts/headless";
import type {HeadlessOperationScope} from "../system-builder";

/** Trusted composition only. key identifies this original turn, not a wire ID.
 * The original host still authorizes before entry and before outward delivery. */
export interface HeadlessUserInputOwner extends HeadlessOperationScope {
  readonly key: object;
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly sessionId: string;
  readonly turnId: string;
  readonly plan?: HeadlessUserInputTarget["plan"];
  readonly deadline: number;
  isCurrent(): boolean;
}
export type HeadlessPendingQuestionOutcome =
  | {readonly kind: "pending" | "answered" | "cancelled"; readonly question: HeadlessUserInputQuestion}
  | {readonly kind: "empty" | "unavailable" | "capacity"};
export interface HeadlessUserInputAcknowledgement {
  readonly kind: "recorded" | "replayed";
  readonly target: HeadlessUserInputTarget;
  readonly status: "answered" | "cancelled";
}
export type HeadlessUserInputSubmissionOutcome = HeadlessUserInputAcknowledgement |
  {readonly kind: "invalid" | "stale" | "conflict" | "unavailable" | "capacity"};
export type HeadlessUserInputAnswerOutcome =
  | {readonly kind: "resolved"; readonly answer: HeadlessUserInputAnswer}
  | {readonly kind: "pending" | "unavailable"};
/** Opaque original private binding. No renderer or model receives these methods. */
export interface HeadlessUserInputTurnPort {
  /** Proposal fields only. The owner injects version, target, revision and expiry. */
  publish(proposal: unknown): HeadlessPendingQuestionOutcome;
  read(): HeadlessPendingQuestionOutcome;
  /** Trusted original app composition only, after its current authentication and
   * authorization. Neither a DTO nor this private binding proves a human click. */
  submit(answer: unknown): HeadlessUserInputSubmissionOutcome;
  /** Private values for original orchestration only. Outbound consent is separate. */
  readAnswer(target: unknown): HeadlessUserInputAnswerOutcome;
  /** Withdraw presentation only; this supplies no task Stop or settlement proof. */
  withdraw(): void;
}
export interface HeadlessUserInputPort {
  bind(owner: HeadlessUserInputOwner): HeadlessUserInputTurnPort | undefined;
  /** Retires this private question store, never original backend ownership. */
  close(): void;
}
