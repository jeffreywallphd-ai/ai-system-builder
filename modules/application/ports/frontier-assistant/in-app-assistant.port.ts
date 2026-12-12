import type {HeadlessHostIncarnationId, HeadlessPlanReviewDecisionChoice, HeadlessUserInputAnswer} from "../../../contracts/headless";
import type {HeadlessPendingQuestionOutcome, HeadlessUserInputSubmissionOutcome} from "../headless-user-input";
import type {OrganizationId} from "../../../contracts/organization";
import type {WorkspaceId} from "../../../contracts/workspace";
import type {AssistantModelSelection} from "../../../contracts/settings";
import type {FrontierAssistantRequest, FrontierAssistantResponse, FrontierAssistantCode,
  FrontierAssistantPublicApproval, AssistantOwnedTask, AssistantTaskControl} from "../../../contracts/frontier-assistant";
import type {HeadlessToolCallContext} from "../headless-tools";
import type {FrontierAssistantSessionOutcome} from "./frontier-assistant-session.port";
import type {FrontierAssistantReplyControl} from "./frontier-assistant-provider.port";

/** Host-derived identity, never a request DTO. key is the exact original app
 * frame/document capability. Business lifetime is independent of one HTTP reply.
 * Stored membership/resource/provider policy remains the authority. */
export interface InAppAssistantCaller {
  readonly key: object;
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly organizationId: OrganizationId;
  readonly principalId: string;
  readonly workspaceId: WorkspaceId;
  readonly registeredClientId: string;
  isCurrent(): boolean;
  authorize(action: FrontierAssistantRequest["payload"]["kind"]): Promise<boolean>;
}
export type InAppAssistantDecisionOutcome =
  | {readonly kind: "decided"}
  | {readonly kind: "not-dispatched" | "unconfirmed"};
export type InAppAssistantTaskOutcome =
  | {readonly kind: "observed"; readonly tasks: readonly AssistantOwnedTask[]}
  | {readonly kind: "not-dispatched" | "unconfirmed"};
/** Same original private controller/session, not a replacement executor.
 * Public-text approval uses its captured original protection owner, without a
 * new key lookup. It also excludes protected app instructions/source.
 * A decision is acknowledged only after the original review commit and fences. */
export interface InAppAssistantPreparedSource {
  readonly selection: AssistantModelSelection;
  /** The host binds this finite call to the same original session and carries
   * turnId only as correlation in its private current-owner context. */
  submit(turn: {readonly turnId: string; readonly text: string}, control: FrontierAssistantReplyControl): Promise<FrontierAssistantSessionOutcome>;
  observeOriginalSettlement(): Promise<boolean>;
  stop(): void;
  isPublicText(text: string): boolean;
  decide(selection: {readonly fingerprint: string; readonly expectedRevision: number;
    readonly decision: HeadlessPlanReviewDecisionChoice}, isCurrent: () => boolean): Promise<InAppAssistantDecisionOutcome>;
  /** Optional paired controls from this original source only. No renderer tool
   * name/JSON, provider call, fresh lease or inferred native completion. Fresh
   * business/task authority is independent of a stopped or expired provider turn. */
  readTasks?(control: HeadlessToolCallContext): Promise<InAppAssistantTaskOutcome>;
  controlTask?(selection: AssistantTaskControl, control: HeadlessToolCallContext): Promise<InAppAssistantTaskOutcome>;
  /** Paired capabilities of this original question owner. Answers are data,
   * never approvals. The owner retains expiry, field and currentness checks. */
  readQuestion?(control: HeadlessToolCallContext): Promise<HeadlessPendingQuestionOutcome>;
  submitQuestion?(answer: HeadlessUserInputAnswer, control: HeadlessToolCallContext): Promise<HeadlessUserInputSubmissionOutcome>;
}
export type InAppAssistantPreparationOutcome =
  | {readonly kind: "prepared"; readonly source: InAppAssistantPreparedSource}
  | {readonly kind: "not-dispatched"; readonly code: FrontierAssistantCode};
export interface InAppAssistantSourceFactory {
  /** Bind only. No provider/model/tool execution during preparation. Default
   * selection, credentials, context and broker authority are host-owned.
   * onApproval displays original permission facts; resolving it grants nothing.
   * The original review owner re-reads its actual decision. */
  prepare(caller: InAppAssistantCaller, control: {
    /** Original app session, minted before preparation. Never renderer input. */
    readonly sessionId?: string;
    readonly signal: AbortSignal;
    readonly isCurrent: () => boolean;
    readonly onApproval: (view: FrontierAssistantPublicApproval, turnId: string) => Promise<void>;
  }): Promise<InAppAssistantPreparationOutcome>;
}
export interface InAppAssistantHostPort {
  execute(request: FrontierAssistantRequest, caller: InAppAssistantCaller): Promise<FrontierAssistantResponse>;
  /** Monotonic new-request fence. Does not manufacture original completion. */
  stopAdmission(): void;
  /** Trusted host shutdown requests original Stop; it proves no cleanup. */
  close(): void;
  /** Original pending/call/physical observations only. No retry or adoption. */
  observeOriginalSettlement(): Promise<boolean>;
}
