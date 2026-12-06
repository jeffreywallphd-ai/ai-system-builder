import {isDeepStrictEqual} from "node:util";
import type {FrontierAssistantProviderPort, FrontierAssistantTurnOutcome} from "../../../application/ports/frontier-assistant";
import {createFrontierAssistantProviderAdapter, FRONTIER_ASSISTANT_ENDPOINTS, FRONTIER_ASSISTANT_LIMITS,
  fail, invalid, bytes, object, bounded, jsonObject, type JsonObject,
  type FrontierAssistantProviderProtocol, type FrontierAssistantSelectedConfiguration,
  type FrontierAssistantProviderAdapterOptions} from "./createFrontierAssistantProviderAdapter";

export const GEMINI_ASSISTANT_ENDPOINT = FRONTIER_ASSISTANT_ENDPOINTS.gemini;
// Opaque provider IDs are compared and replayed, never used as URLs or app authority.
const opaqueId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_.:+/=-]{1,2048}$/.test(value);
const terminalStatuses = ["completed", "requires_action", "incomplete", "failed", "cancelled"];
interface Step {readonly type: "thought" | "model_output" | "function_call";
  readonly value: JsonObject; text: string; signed: boolean; stopped: boolean}

function decoder(names: ReadonlySet<string>, onText: (text: string) => void) {
  const steps = new Map<number, Step>();
  let interactionId: string | undefined, terminal = false, done = false, knownTerminal = false, toolCount = 0, textBytes = 0;
  let outcome: FrontierAssistantTurnOutcome | undefined, output: unknown[] = [];
  function index(value: unknown): number {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value >= 32) throw invalid(); return value;
  }
  function complete(status: unknown, finalSteps: unknown) {
    if (!terminalStatuses.includes(status as string)) throw invalid();
    if (["incomplete", "failed", "cancelled"].includes(status as string)) {
      knownTerminal = true;
      outcome = fail("failed", status === "incomplete" ? "assistant.limit" : "assistant.unavailable"); return;
    }
    if ([...steps.values()].some(s => !s.stopped)) throw invalid();
    knownTerminal = true;
    let text = "", call: {id: string; name: string; argumentsJson: string} | undefined;
    for (const step of steps.values()) {
      if (step.type === "thought" && !step.signed) throw invalid();
      if (step.type === "model_output") text += step.text;
      if (step.type === "function_call") {
        if (call || status !== "requires_action") throw invalid();
        step.value.arguments = jsonObject(step.text || "{}", FRONTIER_ASSISTANT_LIMITS.argumentBytes);
        call = {id: step.value.id as string, name: step.value.name as string, argumentsJson: step.text || "{}"};
      }
    }
    if (status === "requires_action" && !call) throw invalid();
    output = [...steps.values()].map(s => s.value);
    if (finalSteps !== undefined && !isDeepStrictEqual(finalSteps, output)) throw invalid();
    outcome = call ? Object.freeze({kind: "tool-call", text, call: Object.freeze(call)}) : Object.freeze({kind: "message", text});
  }
  function accept(raw: unknown) {
    const e = object(raw); if (done || typeof e.event_type !== "string") throw invalid();
    if (e.event_type === "done") {if (!terminal) throw invalid(); done = true; return;}
    if (terminal) throw invalid();
    if (e.event_type === "interaction.created") {
      const interaction = object(e.interaction);
      if (interactionId || !opaqueId(interaction.id) || interaction.status !== "in_progress" ||
          interaction.object !== undefined && interaction.object !== "interaction") throw invalid();
      interactionId = interaction.id; return;
    }
    if (!interactionId) throw invalid();
    if (e.event_type === "interaction.status_update") {
      if (e.interaction_id !== interactionId || !["in_progress", "requires_continuation", ...terminalStatuses].includes(e.status as string)) throw invalid(); return;
    }
    if (e.event_type === "step.start") {
      const at = index(e.index), start = object(e.step);
      if (at !== steps.size || at > 0 && steps.get(at - 1)?.stopped !== true ||
          !["thought", "model_output", "function_call"].includes(start.type as string)) throw invalid();
      let value: JsonObject;
      if (start.type === "function_call") {
        if (++toolCount > 1 || !opaqueId(start.id) || typeof start.name !== "string" || !names.has(start.name) ||
            Object.keys(object(start.arguments)).length !== 0) throw invalid();
        value = {type: "function_call", id: start.id, name: start.name, arguments: {}};
      } else if (start.type === "thought") {
        if (start.signature !== undefined && start.signature !== "" ||
            start.summary !== undefined && (!Array.isArray(start.summary) || start.summary.length !== 0)) throw invalid();
        value = {type: "thought"};
      } else {
        if (start.content !== undefined && (!Array.isArray(start.content) || start.content.length !== 0)) throw invalid();
        value = {type: "model_output", content: []};
      }
      steps.set(at, {type: start.type as Step["type"], value, text: "", signed: false, stopped: false}); return;
    }
    if (e.event_type === "step.delta") {
      const step = steps.get(index(e.index)), delta = object(e.delta); if (!step || step.stopped) throw invalid();
      if (step.type === "model_output" && delta.type === "text") {
        if (!bounded(delta.text, FRONTIER_ASSISTANT_LIMITS.textBytes, true)) throw invalid();
        textBytes += bytes(delta.text); if (textBytes > FRONTIER_ASSISTANT_LIMITS.textBytes) throw invalid();
        step.text += delta.text; onText(delta.text);
      } else if (step.type === "function_call" && delta.type === "arguments_delta") {
        if (!bounded(delta.arguments, FRONTIER_ASSISTANT_LIMITS.argumentBytes, true)) throw invalid();
        step.text += delta.arguments; if (bytes(step.text) > FRONTIER_ASSISTANT_LIMITS.argumentBytes) throw invalid();
      } else if (step.type === "thought" && delta.type === "thought_signature" && !step.signed) {
        if (!bounded(delta.signature, FRONTIER_ASSISTANT_LIMITS.requestBytes)) throw invalid();
        step.value.signature = delta.signature; step.signed = true;
      } else throw invalid();
      return;
    }
    if (e.event_type === "step.stop") {
      const step = steps.get(index(e.index)); if (!step || step.stopped) throw invalid();
      if (step.type === "model_output") step.value.content = [{type: "text", text: step.text}];
      step.stopped = true; return;
    }
    if (e.event_type === "interaction.completed") {
      const interaction = object(e.interaction);
      if (interaction.id !== interactionId || interaction.object !== undefined && interaction.object !== "interaction") throw invalid();
      terminal = true; complete(interaction.status, interaction.steps); return;
    }
    // Hosted tools, agents, media, server errors and unknown frames never grant actions.
    throw invalid();
  }
  return {accept, knownTerminal: () => knownTerminal, finish() {
    if (!terminal || !done || !outcome || !interactionId) throw invalid(); return {outcome, output, responseId: interactionId};
  }};
}

const protocol: FrontierAssistantProviderProtocol = Object.freeze({
  provider: "gemini", createDecoder: decoder,
  userMessage: (text: string) => ({type: "user_input", content: [{type: "text", text}]}),
  toolResult: (callId: string, resultJson: string, isError: boolean, name: string) => ({type: "function_result",
    name, call_id: callId, result: [{type: "text", text: resultJson}], is_error: isError}),
  request: (selected: FrontierAssistantSelectedConfiguration, input: readonly unknown[]) => ({
    model: selected.modelId, system_instruction: selected.instructions, input, stream: true, store: false, background: false,
    tools: selected.tools.map(tool => ({type: "function", name: tool.name, description: tool.description, parameters: tool.parameters})),
    generation_config: {tool_choice: "auto", thinking_summaries: "none", max_output_tokens: selected.maxOutputTokens},
  }),
});

/** Fixed stateless Interactions profile; invocation and cleanup policy is shared. */
export function createGeminiFrontierAssistantAdapter(options: FrontierAssistantProviderAdapterOptions): FrontierAssistantProviderPort {
  return createFrontierAssistantProviderAdapter(protocol, options);
}
