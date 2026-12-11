import type {FrontierAssistantRequest} from "../../../contracts/frontier-assistant";

/** Delivery acknowledgment only; provider work has its own original limits. */
export const ASSISTANT_DELIVERY_TIMEOUT_MS = 14000;

/** Renderer-only port. Credentials and document proofs remain inside the host
 * client. Returned values still require the shared strict response reader. */
export interface AssistantClient {
  execute(request: FrontierAssistantRequest): Promise<unknown>;
  isCurrent(): boolean;
  /** Local document retirement only. It never cancels accepted backend work. */
  dispose?(): void;
}
