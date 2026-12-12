import type {HeadlessHostIncarnationId, HeadlessUserInputQuestion, HeadlessUserInputTarget} from "../../../contracts/headless";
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
  | {readonly kind: "pending"; readonly question: HeadlessUserInputQuestion}
  | {readonly kind: "empty" | "unavailable"};
/** Opaque original private binding. No renderer or model receives these methods. */
export interface HeadlessUserInputTurnPort {
  /** Proposal fields only. The owner injects version, target, revision and expiry. */
  publish(proposal: unknown): HeadlessPendingQuestionOutcome;
  read(): HeadlessPendingQuestionOutcome;
  /** Withdraw presentation only; this supplies no task Stop or settlement proof. */
  withdraw(): void;
}
export interface HeadlessUserInputPort {
  bind(owner: HeadlessUserInputOwner): HeadlessUserInputTurnPort | undefined;
  /** Retires this private question store, never original backend ownership. */
  close(): void;
}
