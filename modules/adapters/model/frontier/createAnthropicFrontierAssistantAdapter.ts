import type {FrontierAssistantProviderPort, FrontierAssistantTurnOutcome} from "../../../application/ports/frontier-assistant";
import {createFrontierAssistantProviderAdapter, FRONTIER_ASSISTANT_ENDPOINTS, FRONTIER_ASSISTANT_LIMITS,
  fail, invalid, bytes, object, id, bounded, jsonObject, type JsonObject,
  type FrontierAssistantProviderProtocol, type FrontierAssistantSelectedConfiguration,
  type FrontierAssistantProviderAdapterOptions} from "./createFrontierAssistantProviderAdapter";

export const ANTHROPIC_ASSISTANT_ENDPOINT = FRONTIER_ASSISTANT_ENDPOINTS.anthropic;
interface Block {readonly type: "text" | "tool_use" | "thinking" | "redacted_thinking";
  readonly value: JsonObject; text: string; signature: string; signed: boolean; stopped: boolean}

function decoder(names: ReadonlySet<string>, onText: (text: string) => void) {
  const blocks = new Map<number, Block>();
  let messageId: string | undefined, stop: string | undefined, terminal = false, knownTerminal = false;
  let outcome: FrontierAssistantTurnOutcome | undefined, output: unknown[] = [], textBytes = 0, toolCount = 0;
  function index(value: unknown): number {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value >= 32) throw invalid(); return value;
  }
  function finishMessage() {
    if (!messageId || !stop || [...blocks.values()].some(b => !b.stopped)) throw invalid();
    knownTerminal = true;
    if (["max_tokens", "model_context_window_exceeded"].includes(stop)) {outcome = fail("failed", "assistant.limit"); return;}
    if (stop === "refusal") {outcome = fail("failed", "assistant.refused"); return;}
    const content: JsonObject[] = [];
    let text = "", call: {id: string; name: string; argumentsJson: string} | undefined;
    for (const block of blocks.values()) {
      content.push(block.value);
      if (block.type === "text") text += block.text;
      if (block.type === "tool_use") {
        if (call || stop !== "tool_use") throw invalid();
        block.value.input = jsonObject(block.text || "{}", FRONTIER_ASSISTANT_LIMITS.argumentBytes);
        call = {id: block.value.id as string, name: block.value.name as string, argumentsJson: block.text || "{}"};
      }
      if (block.type === "thinking" && !block.signed) throw invalid();
    }
    if (stop === "tool_use" ? !call : !["end_turn", "stop_sequence"].includes(stop)) throw invalid();
    outcome = call ? Object.freeze({kind: "tool-call", text, call: Object.freeze(call)}) : Object.freeze({kind: "message", text});
    output = [{role: "assistant", content}];
  }
  function accept(raw: unknown) {
    const e = object(raw); if (terminal || typeof e.type !== "string") throw invalid();
    if (e.type === "ping") return;
    if (e.type === "message_start") {
      const message = object(e.message);
      if (messageId || message.type !== "message" || !id(message.id) || message.role !== "assistant" ||
          !Array.isArray(message.content) || message.content.length !== 0) throw invalid();
      messageId = message.id; return;
    }
    if (!messageId) throw invalid();
    if (e.type === "content_block_start") {
      const at = index(e.index), start = object(e.content_block);
      if (stop || at !== blocks.size || at > 0 && blocks.get(at - 1)?.stopped !== true ||
          !["text", "tool_use", "thinking", "redacted_thinking"].includes(start.type as string)) throw invalid();
      let value: JsonObject;
      if (start.type === "text") {
        if (start.text !== "") throw invalid(); value = {type: "text", text: ""};
      } else if (start.type === "tool_use") {
        if (++toolCount > 1 || !id(start.id) || typeof start.name !== "string" || !names.has(start.name) ||
            Object.keys(object(start.input)).length !== 0) throw invalid();
        if (start.caller !== undefined && object(start.caller).type !== "direct") throw invalid();
        value = {type: "tool_use", id: start.id, name: start.name, input: {},
          ...(start.caller !== undefined ? {caller: {type: "direct"}} : {})};
      } else if (start.type === "thinking") {
        if (start.thinking !== "" || start.signature !== "") throw invalid(); value = {type: "thinking", thinking: "", signature: ""};
      } else {
        if (!bounded(start.data, FRONTIER_ASSISTANT_LIMITS.requestBytes)) throw invalid(); value = {type: "redacted_thinking", data: start.data};
      }
      blocks.set(at, {type: start.type as Block["type"], value, text: "", signature: "", signed: false, stopped: false}); return;
    }
    if (e.type === "content_block_delta") {
      const block = blocks.get(index(e.index)), delta = object(e.delta);
      if (!block || block.stopped || stop) throw invalid();
      if (block.type === "text" && delta.type === "text_delta") {
        if (!bounded(delta.text, FRONTIER_ASSISTANT_LIMITS.textBytes, true)) throw invalid();
        textBytes += bytes(delta.text); if (textBytes > FRONTIER_ASSISTANT_LIMITS.textBytes) throw invalid();
        block.text += delta.text; onText(delta.text);
      } else if (block.type === "tool_use" && delta.type === "input_json_delta") {
        if (!bounded(delta.partial_json, FRONTIER_ASSISTANT_LIMITS.argumentBytes, true)) throw invalid();
        block.text += delta.partial_json; if (bytes(block.text) > FRONTIER_ASSISTANT_LIMITS.argumentBytes) throw invalid();
      } else if (block.type === "thinking" && delta.type === "thinking_delta" && !block.signed) {
        if (!bounded(delta.thinking, FRONTIER_ASSISTANT_LIMITS.requestBytes, true)) throw invalid();
        block.text += delta.thinking; if (bytes(block.text) > FRONTIER_ASSISTANT_LIMITS.requestBytes) throw invalid();
      } else if (block.type === "thinking" && delta.type === "signature_delta" && !block.signed) {
        if (!bounded(delta.signature, FRONTIER_ASSISTANT_LIMITS.requestBytes)) throw invalid();
        block.signature = delta.signature; block.signed = true;
      } else throw invalid();
      return;
    }
    if (e.type === "content_block_stop") {
      const block = blocks.get(index(e.index)); if (!block || block.stopped || stop) throw invalid();
      if (block.type === "text") block.value.text = block.text;
      if (block.type === "thinking") {
        block.value.thinking = block.text; block.value.signature = block.signature;
      }
      block.stopped = true; return;
    }
    if (e.type === "message_delta") {
      const delta = object(e.delta);
      if (delta.stop_reason === undefined || delta.stop_reason === null) return;
      if (stop || typeof delta.stop_reason !== "string" || !["end_turn", "stop_sequence", "tool_use", "max_tokens", "refusal", "model_context_window_exceeded"].includes(delta.stop_reason) ||
          [...blocks.values()].some(b => !b.stopped)) throw invalid();
      stop = delta.stop_reason; return;
    }
    if (e.type === "message_stop") {terminal = true; finishMessage(); return;}
    // Error bodies, server/programmatic tools, fallback models and beta events
    // do not become app authority or provider-native public diagnostics.
    throw invalid();
  }
  return {accept, knownTerminal: () => knownTerminal, finish() {
    if (!terminal || !outcome || !messageId) throw invalid(); return {outcome, output, responseId: messageId};
  }};
}

const protocol: FrontierAssistantProviderProtocol = Object.freeze({
  provider: "anthropic", createDecoder: decoder,
  userMessage: (text: string) => ({role: "user", content: text}),
  toolResult: (callId: string, resultJson: string, isError: boolean) => ({role: "user",
    content: [{type: "tool_result", tool_use_id: callId, content: resultJson, is_error: isError}]}),
  request: (selected: FrontierAssistantSelectedConfiguration, messages: readonly unknown[]) => ({
    model: selected.modelId, system: selected.instructions, messages, stream: true, max_tokens: selected.maxOutputTokens,
    tools: selected.tools.map(tool => ({name: tool.name, description: tool.description, input_schema: tool.parameters})),
    tool_choice: {type: "auto", disable_parallel_tool_use: true},
  }),
});

/** Fixed Messages protocol; all invocation/credential/lifecycle policy is shared. */
export function createAnthropicFrontierAssistantAdapter(options: FrontierAssistantProviderAdapterOptions): FrontierAssistantProviderPort {
  return createFrontierAssistantProviderAdapter(protocol, options);
}
