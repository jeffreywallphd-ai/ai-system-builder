import type {WorkspaceId} from "../../../contracts/workspace";
import type {HeadlessAppQuestionSnapshot, HeadlessAppUserInputResult, HeadlessUserInputAnswer, HeadlessUserInputTarget} from "../../../contracts/headless";

/** Ordinary app question transport only. The actual app adapter retains its
 * original document/bridge proof and validates every correlated response.
 * No credential, approval, provider or native-execution capability is exposed. */
export interface ConnectedQuestionClient {
  list(workspaceId: WorkspaceId): Promise<HeadlessAppQuestionSnapshot | undefined>;
  read(target: HeadlessUserInputTarget): Promise<HeadlessAppUserInputResult | undefined>;
  submit(answer: HeadlessUserInputAnswer): Promise<HeadlessAppUserInputResult | undefined>;
  isCurrent(): boolean;
  /** Presentation/delivery retirement only. This never Stops backend work. */
  dispose?(): void;
}

export type ConnectedQuestionNotice = "unavailable" | "forbidden" | "stale" | "uncertain";
export const CONNECTED_QUESTION_MESSAGES: Readonly<Record<ConnectedQuestionNotice, string>> = Object.freeze({
  unavailable: "The connected assistant's questions could not be loaded. Check the connection, then choose Check connected questions.",
  forbidden: "You cannot access this question in the selected workspace. Check your workspace access.",
  stale: "This question has changed or expired. Choose Check connected questions to load the current request.",
  uncertain: "The app could not confirm your answer. Choose Check connected questions before trying again. Your answer has not been sent again.",
});
export const CONNECTED_QUESTION_POLL_MS = 3000;
