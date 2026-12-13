import type {HeadlessHostIncarnationId, HeadlessUserInputQuestion, HeadlessUserInputTarget, HeadlessUserInputAnswer, HeadlessUserInputReceipt} from "../../../contracts/headless";
import type {HeadlessOperationScope} from "../system-builder";
import type {HeadlessAppUserInputRequest, HeadlessAppUserInputResult, HeadlessExternalInputTemplateId,
  HeadlessExternalUserInputRequest, HeadlessExternalUserInputResult} from "../../../contracts/headless";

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
export type HeadlessUserInputAcknowledgement = HeadlessUserInputReceipt;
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
  /** Optional private data-free mutation signal. One listener per original
   * binding; disposal ends observation only, never backend work or authority. */
  observeChanges?(listener: () => void): (() => void) | undefined;
  /** Withdraw presentation only; this supplies no task Stop or settlement proof. */
  withdraw(): void;
}
export interface HeadlessUserInputPort {
  bind(owner: HeadlessUserInputOwner): HeadlessUserInputTurnPort | undefined;
  /** Retires this private question store, never original backend ownership. */
  close(): void;
}

/** Actual Root-derived registered-client authority, never a request DTO.
 * isCurrent follows original registration/host ownership beyond this HTTP reply.
 * isRequestCurrent fences this one authenticated delivery only. authorize uses
 * the original current workspace/resource policy and never a model assertion. */
export interface HeadlessExternalQuestionCaller extends HeadlessOperationScope {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  isCurrent(): boolean;
  isRequestCurrent(): boolean;
  authorize(): Promise<boolean>;
}
/** The app may answer its user's exact external question, without borrowing the
 * external credential or an internal model key. key is the actual current app
 * document/main-frame capability. Ordinary input does not prove human intent. */
export interface HeadlessAppQuestionCaller extends Omit<HeadlessOperationScope, "registeredClientId"> {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly key: object;
  isCurrent(): boolean;
  authorize(): Promise<boolean>;
}
/** Private original source only. It exposes no native capability or permission
 * in wire data. Its host retains actual preparation/wait/lease custody, including
 * an unknown or lost preparation result, independently of app/status receipts. */
export interface HeadlessExternalQuestionSource {
  read(): HeadlessPendingQuestionOutcome;
  submit(answer: unknown): HeadlessUserInputSubmissionOutcome;
  result(): HeadlessUserInputAnswerOutcome;
  withdraw(): void;
}
export type HeadlessExternalQuestionSourcePreparation =
  | {readonly kind: "prepared"; readonly source: HeadlessExternalQuestionSource}
  | {readonly kind: "not-dispatched" | "unconfirmed" | "busy"};
export interface HeadlessExternalQuestionSourceFactory {
  /** Original owner is minted once at passive preparation. Neither a new HTTP
   * request nor an echoed key can reconstruct or extend it. The signal belongs
   * to this original reservation, never to a disposable transport response. */
  prepare(owner: HeadlessUserInputOwner, templateId: HeadlessExternalInputTemplateId,
    control: {readonly signal: AbortSignal; isCurrent(): boolean}): Promise<HeadlessExternalQuestionSourcePreparation>;
}
export interface HeadlessQuestionPublication<Result> {
  readonly result: Result;
  /** Final original identity/deadline/document fence, not a new grant. */
  canPublish(): boolean;
}
export interface HeadlessExternalQuestionHostPort {
  execute(request: HeadlessExternalUserInputRequest, caller: HeadlessExternalQuestionCaller):
    Promise<HeadlessQuestionPublication<HeadlessExternalUserInputResult>>;
  executeApp(request: HeadlessAppUserInputRequest, caller: HeadlessAppQuestionCaller):
    Promise<HeadlessQuestionPublication<HeadlessAppUserInputResult>>;
  /** Stops input presentation/admission only. The host's original independent
   * observer, not this service or an acknowledgement, must prove native cleanup. */
  close(): void;
}
