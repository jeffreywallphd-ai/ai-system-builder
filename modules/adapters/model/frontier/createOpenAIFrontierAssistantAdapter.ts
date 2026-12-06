import {isDeepStrictEqual} from "node:util";
import type {FrontierAssistantProviderPort, FrontierAssistantTurnOutcome} from "../../../application/ports/frontier-assistant";
import {createFrontierAssistantProviderAdapter, FRONTIER_ASSISTANT_ENDPOINTS, FRONTIER_ASSISTANT_LIMITS,
  fail, invalid, bytes, object, id, bounded, jsonObject,
  type JsonObject, type FrontierAssistantProviderProtocol, type FrontierAssistantSelectedConfiguration,
  type FrontierAssistantProviderAdapterOptions} from "./createFrontierAssistantProviderAdapter";

export {FRONTIER_ASSISTANT_LIMITS} from "./createFrontierAssistantProviderAdapter";
export const OPENAI_ASSISTANT_ENDPOINT = FRONTIER_ASSISTANT_ENDPOINTS.openai;
interface Item {readonly id: string; readonly type: "message" | "function_call" | "reasoning";
  readonly start: JsonObject; done?: JsonObject; args: string; argsDone: boolean;
  readonly parts: Map<number, {type: "output_text" | "refusal"; text: string; done: boolean}>}

/** One response decoder, not a tool executor. Nothing is published as an action
 * before its exact completed output and streamed argument assembly agree. */
function decoder(names: ReadonlySet<string>, onText: (text: string) => void) {
  const items = new Map<number, Item>(), ids = new Set<string>();
  let responseId: string | undefined, sequence = -1, terminal = false, knownTerminal = false;
  let outcome: FrontierAssistantTurnOutcome | undefined, output: unknown[] = [], totalText = 0;
  function index(raw: unknown, maximum: number): number {
    if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 0 || raw >= maximum) throw invalid(); return raw;
  }
  function matching(e: JsonObject): Item {
    const item = items.get(index(e.output_index, 32));
    if (!item || item.id !== e.item_id || item.done) throw invalid(); return item;
  }
  function accept(raw: unknown) {
    const e = object(raw); if (terminal || typeof e.type !== "string") throw invalid();
    if (typeof e.sequence_number !== "number" || !Number.isSafeInteger(e.sequence_number) || e.sequence_number <= sequence) throw invalid();
    sequence = e.sequence_number;
    if (e.type === "response.created") {
      const response = object(e.response); if (responseId || !id(response.id)) throw invalid(); responseId = response.id; return;
    }
    if (!responseId) throw invalid();
    if (["response.completed", "response.failed", "response.incomplete"].includes(e.type)) {
      const response = object(e.response); if (response.id !== responseId) throw invalid();
      terminal = true;
      if (e.type !== "response.completed") {
        if (response.status !== (e.type === "response.failed" ? "failed" : "incomplete")) throw invalid();
        knownTerminal = true;
        outcome = fail("failed", e.type === "response.incomplete" ? "assistant.limit" : "assistant.unavailable"); return;
      }
      if (response.status !== "completed") throw invalid(); knownTerminal = true;
      if (!Array.isArray(response.output) || response.output.length !== items.size || !response.output.length) throw invalid();
      let text = "", refused = false;
      let call: {id: string; name: string; argumentsJson: string} | undefined;
      for (const [at, rawItem] of response.output.entries()) {
        const final = object(rawItem), item = items.get(at);
        if (!item?.done || !isDeepStrictEqual(final, item.done)) throw invalid();
        if (item.type === "function_call") {
          if (call || !item.argsDone || !id(final.call_id) || typeof final.name !== "string" ||
              !names.has(final.name) || final.arguments !== item.args || final.status !== "completed") throw invalid();
          jsonObject(final.arguments, FRONTIER_ASSISTANT_LIMITS.argumentBytes);
          call = {id: final.call_id, name: final.name, argumentsJson: item.args};
        } else if (item.type === "message") {
          if (final.role !== "assistant" || final.status !== "completed" || !Array.isArray(final.content) ||
              final.content.length !== item.parts.size) throw invalid();
          for (const [partIndex, rawPart] of final.content.entries()) {
            const part = object(rawPart), seen = item.parts.get(partIndex);
            if (!seen?.done || part.type !== seen.type || (part.type === "output_text" ? part.text : part.refusal) !== seen.text) throw invalid();
            if (seen.type === "refusal") refused = true; else text += seen.text;
          }
        } else {
          // Keep original reasoning continuity private. Stateless reasoning needs
          // its provider-encrypted payload, never a public reasoning transcript.
          if (!bounded(final.encrypted_content, FRONTIER_ASSISTANT_LIMITS.requestBytes)) throw invalid();
        }
      }
      if (bytes(text) > FRONTIER_ASSISTANT_LIMITS.textBytes || (refused && call)) throw invalid();
      outcome = refused ? fail("failed", "assistant.refused") : call
        ? Object.freeze({kind: "tool-call", text, call: Object.freeze(call)}) : Object.freeze({kind: "message", text});
      output = response.output; return;
    }
    if (e.type === "response.output_item.added") {
      const at = index(e.output_index, 32), raw = object(e.item);
      if (at !== items.size || !id(raw.id) || ids.has(raw.id) ||
          !["message", "function_call", "reasoning"].includes(raw.type as string)) throw invalid();
      if (raw.type === "function_call" && (typeof raw.name !== "string" || !names.has(raw.name) || !id(raw.call_id) ||
          raw.arguments !== "" || [...items.values()].some(i => i.type === "function_call"))) throw invalid();
      if (raw.type === "message" && raw.role !== "assistant") throw invalid();
      ids.add(raw.id); items.set(at, {id: raw.id, type: raw.type as Item["type"], start: raw,
        args: "", argsDone: false, parts: new Map()}); return;
    }
    if (e.type === "response.output_item.done") {
      const item = items.get(index(e.output_index, 32)), final = object(e.item);
      if (!item || item.done || item.id !== final.id || item.type !== final.type) throw invalid();
      if (item.type === "function_call" && (final.call_id !== item.start.call_id || final.name !== item.start.name)) throw invalid();
      item.done = final; return;
    }
    if (e.type === "response.function_call_arguments.delta" || e.type === "response.function_call_arguments.done") {
      const item = matching(e); if (item.type !== "function_call" || item.argsDone) throw invalid();
      if (e.type.endsWith(".delta")) {
        if (!bounded(e.delta, FRONTIER_ASSISTANT_LIMITS.argumentBytes, true)) throw invalid(); item.args += e.delta;
        if (bytes(item.args) > FRONTIER_ASSISTANT_LIMITS.argumentBytes) throw invalid();
      } else {
        // Partial JSON is possible at a normal output-token stop. Preserve its
        // exact assembly until the terminal status; completed calls still pass
        // jsonObject validation before any suggestion can return.
        if (e.arguments !== item.args) throw invalid(); item.argsDone = true;
      }
      return;
    }
    if (e.type === "response.content_part.added") {
      const item = matching(e), part = object(e.part), at = index(e.content_index, 8);
      if (item.type !== "message" || at !== item.parts.size || !["output_text", "refusal"].includes(part.type as string)) throw invalid();
      const text = part.type === "output_text" ? part.text : part.refusal;
      if (text !== "") throw invalid(); item.parts.set(at, {type: part.type as "output_text" | "refusal", text: "", done: false}); return;
    }
    if (["response.output_text.delta", "response.output_text.done", "response.refusal.delta", "response.refusal.done"].includes(e.type)) {
      const item = matching(e), part = item.parts.get(index(e.content_index, 8));
      const type = e.type.startsWith("response.output_text.") ? "output_text" : "refusal";
      if (item.type !== "message" || !part || part.type !== type || part.done) throw invalid();
      if (e.type.endsWith(".delta")) {
        if (!bounded(e.delta, FRONTIER_ASSISTANT_LIMITS.textBytes, true)) throw invalid();
        totalText += bytes(e.delta); if (totalText > FRONTIER_ASSISTANT_LIMITS.textBytes) throw invalid();
        part.text += e.delta; if (type === "output_text") onText(e.delta);
      } else {if ((type === "output_text" ? e.text : e.refusal) !== part.text) throw invalid(); part.done = true;}
      return;
    }
    if (e.type === "response.content_part.done") {
      const item = matching(e), at = index(e.content_index, 8), part = object(e.part), seen = item.parts.get(at);
      if (!seen?.done || part.type !== seen.type || (seen.type === "output_text" ? part.text : part.refusal) !== seen.text) throw invalid(); return;
    }
    if (e.type === "response.in_progress") {if (object(e.response).id !== responseId) throw invalid(); return;}
    if (e.type.startsWith("response.reasoning_") || e.type === "response.output_text.annotation.added") return;
    // Hosted tools, arbitrary event types and raw provider error bodies never
    // turn into app capabilities or user-visible diagnostic text.
    throw invalid();
  }
  return {accept, knownTerminal: () => knownTerminal, finish() {
    if (!terminal || !outcome || !responseId) throw invalid(); return {outcome, output, responseId};
  }};
}

const protocol: FrontierAssistantProviderProtocol = Object.freeze({
  provider: "openai", createDecoder: decoder,
  userMessage: (text: string) => ({role: "user", content: text}),
  toolResult: (callId: string, resultJson: string) => ({type: "function_call_output", call_id: callId, output: resultJson}),
  request: (selected: FrontierAssistantSelectedConfiguration, input: readonly unknown[]) => ({
    model: selected.modelId, instructions: selected.instructions, input, tools: selected.tools, tool_choice: "auto",
    parallel_tool_calls: false, stream: true, store: false, background: false, truncation: "disabled",
    include: ["reasoning.encrypted_content"], max_output_tokens: selected.maxOutputTokens,
  }),
});

/** Fixed official Responses protocol over the shared original invocation owner. */
export function createOpenAIFrontierAssistantAdapter(options: FrontierAssistantProviderAdapterOptions): FrontierAssistantProviderPort {
  return createFrontierAssistantProviderAdapter(protocol, options);
}
