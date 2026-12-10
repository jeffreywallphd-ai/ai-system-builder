import {readStrictPassiveRecord} from "../shared";
import {FRONTIER_ASSISTANT_OPERATION, createFrontierAssistantRequest, readFrontierAssistantRequest, readFrontierAssistantResponse,
  type FrontierAssistantCommand, type FrontierAssistantRequest, type FrontierAssistantResponse,
  type FrontierAssistantView, type FrontierAssistantCode} from "../frontier-assistant";
import {createIpcChannel} from "./ipc-channel";
import {createIpcRequest, type IpcRequest} from "./ipc-request";
import {createIpcError} from "./ipc-error";
import {createIpcSuccessResponse, createIpcFailureResponse, type IpcResponse} from "./ipc-response";

export const DESKTOP_FRONTIER_ASSISTANT_CHANNELS = Object.freeze({
  request: Object.freeze(createIpcChannel(FRONTIER_ASSISTANT_OPERATION, "request")),
  response: Object.freeze(createIpcChannel(FRONTIER_ASSISTANT_OPERATION, "response")),
});
export type DesktopFrontierAssistantRequest = IpcRequest<FrontierAssistantCommand, typeof FRONTIER_ASSISTANT_OPERATION>;
export type DesktopFrontierAssistantResponse = IpcResponse<FrontierAssistantView,
  Readonly<{assistantCode: FrontierAssistantCode}>, typeof FRONTIER_ASSISTANT_OPERATION>;
export function createDesktopFrontierAssistantRequest(command: FrontierAssistantCommand, requestId: string, correlationId?: string): DesktopFrontierAssistantRequest {
  const neutral = createFrontierAssistantRequest(command, requestId, correlationId);
  return Object.freeze(createIpcRequest(DESKTOP_FRONTIER_ASSISTANT_CHANNELS.request, neutral.payload, neutral));
}
export function readDesktopFrontierAssistantRequest(raw: unknown): FrontierAssistantRequest | undefined {
  try {
    const row = readStrictPassiveRecord(raw, ["channel", "operation", "payload", "requestId", "correlationId", "metadata"]);
    if (row.channel !== DESKTOP_FRONTIER_ASSISTANT_CHANNELS.request.value) return;
    const {channel: _channel, ...neutral} = row;
    return readFrontierAssistantRequest(neutral);
  } catch {return;}
}
/** The adapter first validates its original neutral result and current caller. */
export function createDesktopFrontierAssistantResponse(result: FrontierAssistantResponse): DesktopFrontierAssistantResponse {
  if (result.ok) return Object.freeze(createIpcSuccessResponse(DESKTOP_FRONTIER_ASSISTANT_CHANNELS.response, result.value, result));
  const error = createIpcError(DESKTOP_FRONTIER_ASSISTANT_CHANNELS.response, result.error.code, result.error.message,
    {...result, details: result.error.details});
  return Object.freeze({...createIpcFailureResponse(error, result), error: Object.freeze(error)});
}
export function readDesktopFrontierAssistantResponse(raw: unknown, request: FrontierAssistantRequest): FrontierAssistantResponse | undefined {
  try {
    const row = readStrictPassiveRecord(raw, ["channel", "ok", "value", "error", "operation", "requestId", "correlationId", "metadata"]);
    if (row.channel !== DESKTOP_FRONTIER_ASSISTANT_CHANNELS.response.value) return;
    const {channel: _channel, ...neutral} = row;
    if (row.ok === false) {
      const error = readStrictPassiveRecord(row.error, ["channel", "code", "message", "details", "operation", "requestId", "correlationId", "metadata"]);
      if (error.channel !== DESKTOP_FRONTIER_ASSISTANT_CHANNELS.response.value) return;
      const {channel: _errorChannel, ...coreError} = error;
      neutral.error = coreError;
    }
    return readFrontierAssistantResponse(neutral, request);
  } catch {return;}
}
