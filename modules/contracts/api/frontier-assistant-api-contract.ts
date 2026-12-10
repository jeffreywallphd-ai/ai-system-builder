import {FRONTIER_ASSISTANT_OPERATION, readFrontierAssistantRequest, readFrontierAssistantResponse,
  type FrontierAssistantCommand, type FrontierAssistantRequest, type FrontierAssistantResponse} from "../frontier-assistant";
import {createApiRequest} from "./api-request";

export const FRONTIER_ASSISTANT_API_PATH = "/api/assistant";
/** Private app-document proof stays in authenticated transport headers. It is
 * never a chat/tool field, provider credential or permission grant. */
export const FRONTIER_ASSISTANT_DOCUMENT_HEADER = "x-aisb-assistant-document";
export const FRONTIER_ASSISTANT_API_METHOD = "POST" as const;
export type FrontierAssistantApiRequest = FrontierAssistantRequest;
export type FrontierAssistantApiResponse = FrontierAssistantResponse;
export const readFrontierAssistantApiRequest = readFrontierAssistantRequest;
export const readFrontierAssistantApiResponse = readFrontierAssistantResponse;
export function createFrontierAssistantApiRequest(command: FrontierAssistantCommand, requestId: string, correlationId?: string): FrontierAssistantApiRequest {
  const request = readFrontierAssistantRequest(createApiRequest(FRONTIER_ASSISTANT_OPERATION, command, {requestId, correlationId}));
  if (!request) throw new Error("Assistant request is invalid.");
  return request;
}
