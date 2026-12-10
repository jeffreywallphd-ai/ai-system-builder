import type {AssistantProvider} from "../../../contracts/settings";
import type {HeadlessAutomationOwner, HeadlessAutomationInvocation} from "../headless-automation";
import type {HeadlessToolCallContext, HeadlessToolCallOutcome} from "../headless-tools";
import type {FrontierAssistantConversationDefinition, FrontierAssistantInput, FrontierAssistantReplyControl,
  FrontierAssistantTurnOutcome} from "./frontier-assistant-provider.port";

export type FrontierAssistantOwnerIdentity = Omit<HeadlessAutomationOwner, "isCurrent">;
/** Private limits selected by the host and included in the exact outbound grant.
 * Output tokens are conservatively allocated per request, not measured billing. */
export interface FrontierAssistantSessionLimits {
  readonly maximumProviderCalls: number;
  readonly maximumToolSteps: number;
  readonly maximumAllocatedOutputTokens: number;
  readonly maximumTurnDurationMs: number;
}
export interface FrontierAssistantOutboundBinding {
  readonly owner: FrontierAssistantOwnerIdentity;
  readonly provider: AssistantProvider;
  readonly modelId: string;
  /** Opaque original revisions, never key material or transferable permission. */
  readonly credentialRevision: string;
  readonly grantRevision: string;
}
export interface FrontierAssistantOutboundContext extends FrontierAssistantOutboundBinding {
  readonly definition: FrontierAssistantConversationDefinition;
  readonly limits: FrontierAssistantSessionLimits;
}
/** Original loop metadata, not a claim embedded in model/tool text. */
export interface FrontierAssistantToolResultOrigin {
  readonly name: string;
  readonly argumentsJson: string;
}
/** Original trusted application/host capability, never deserialized from chat.
 * The implementation must authorize the complete fixed context/history and each
 * exact input for this provider/model/key and approved disclosure/spend scope.
 * Reading data is not permission to transfer it. Refuse secrets, system-private
 * and unapproved content; return a copied approved projection or undefined.
 * isCurrent covers original actor/workspace/key/grant changes across every wait.
 * No automatic approval, arbitrary resource lookup or tool execution is allowed. */
export interface FrontierAssistantOutboundProjectionPort {
  readonly binding: FrontierAssistantOutboundBinding;
  isCurrent(): boolean;
  projectInput(context: FrontierAssistantOutboundContext, input: FrontierAssistantInput,
    control: HeadlessToolCallContext, origin?: FrontierAssistantToolResultOrigin): Promise<FrontierAssistantInput | undefined>;
}
/** Inert original binding to the same broker plus its independent completion
 * owner. prepare starts no work. A broker/start/status reply is not settlement;
 * background model and original transport/worker cleanup must be accounted for.
 * Neither request data nor this port may select an alternate action executor. */
export interface FrontierAssistantToolInvocationPort {
  prepare(request: Readonly<{name: string; argumentsJson: string}>, control: HeadlessToolCallContext):
    HeadlessAutomationInvocation<HeadlessToolCallOutcome> | undefined;
}
export type FrontierAssistantSessionOutcome = Exclude<FrontierAssistantTurnOutcome, {kind: "tool-call"}>;
export interface FrontierAssistantSession {
  submit(text: string, control: FrontierAssistantReplyControl): Promise<FrontierAssistantSessionOutcome>;
  /** Private same-job control only. No provider/key use, new lease or protocol
   * restart. Hosts must supply current owner authority separately from the old
   * provider turn. Absent support refuses controls without changing legacy calls. */
  controlTask?(request: Readonly<{name: string; argumentsJson: string}>, control: HeadlessToolCallContext): Promise<HeadlessToolCallOutcome>;
  /** Observe original completion only; this grants no recovery or fresh call. */
  isSettled(): Promise<boolean>;
  /** Explicit protocol Stop/closure: fence and request original cancellation,
   * never assert cleanup. Hiding the drawer must not invoke this method. */
  close(): void;
}
