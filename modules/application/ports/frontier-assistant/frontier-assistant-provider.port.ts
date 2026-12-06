import type {AssistantProvider} from "../../../contracts/settings";
import type {HeadlessToolDescription} from "../headless-tools";

/** Private configuration selected by the app, never a permission grant. */
export interface FrontierAssistantConversationDefinition {
  readonly modelId: string;
  readonly instructions: string;
  readonly tools: readonly HeadlessToolDescription[];
  readonly maxOutputTokens: number;
  readonly timeoutMs: number;
}
export type FrontierAssistantInput = {readonly kind: "user"; readonly text: string} |
  {readonly kind: "tool-result"; readonly callId: string; readonly resultJson: string; readonly isError: boolean};
export type FrontierAssistantFailureCode = "assistant.invalid-request" | "assistant.unavailable" |
  "assistant.key-required" | "assistant.authentication" | "assistant.rate-limited" |
  "assistant.refused" | "assistant.limit" | "assistant.invalid-response" | "assistant.busy";
export type FrontierAssistantTurnOutcome =
  | {readonly kind: "message"; readonly text: string}
  | {readonly kind: "tool-call"; readonly text: string; readonly call: {
    readonly id: string; readonly name: string; readonly argumentsJson: string;
  }}
  | {readonly kind: "not-dispatched" | "failed" | "unconfirmed"; readonly code: FrontierAssistantFailureCode};
export interface FrontierAssistantReplyControl {
  readonly signal: AbortSignal;
  readonly isCurrent: () => boolean;
  /** Public output text only. Untrusted content; the UI must render it as text. */
  readonly onText?: (text: string) => void;
}
/** Opaque, bounded, process-local protocol history. Nothing here grants tool use,
 * disclosure, spending, credentials, approval or global model admission. */
export interface FrontierAssistantConversation {
  reply(input: FrontierAssistantInput, control: FrontierAssistantReplyControl): Promise<FrontierAssistantTurnOutcome>;
  /** Observe already confirmed original HTTP/reader settlement. Never infer it
   * from a reply, abort, passive row or empty UI; this starts no cleanup work. */
  isSettled(): Promise<boolean>;
  close(): void;
}
export interface FrontierAssistantProviderPort {
  readonly provider: AssistantProvider;
  /** Synchronous binding only; no credential lookup or network request. The
   * original captured lifetime must enforce host/actor/workspace/selection scope. */
  createConversation(definition: FrontierAssistantConversationDefinition,
    isCurrent: () => boolean): FrontierAssistantConversation | undefined;
}
