import {isDeepStrictEqual, types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {normalizeAssistantModelSelection} from "../../../contracts/settings";
import type {FrontierAssistantProviderPort, FrontierAssistantConversationDefinition, FrontierAssistantInput,
  FrontierAssistantTurnOutcome, FrontierAssistantFailureCode, FrontierAssistantReplyControl} from "../../../application/ports/frontier-assistant";
import {readBoundedServerSentEvents} from "./boundedServerSentEvents";

export const OPENAI_ASSISTANT_ENDPOINT = "https://api.openai.com/v1/responses";
export const FRONTIER_ASSISTANT_LIMITS = Object.freeze({requestBytes: 256 * 1024, historyItems: 128,
  turns: 32, tools: 34, textBytes: 64 * 1024, inputTextBytes: 32 * 1024, argumentBytes: 16 * 1024,
  resultBytes: 128 * 1024, maximumOutputTokens: 8192, maximumTimeoutMs: 180_000});
type JsonObject = Record<string, unknown>;
type Failure = Extract<FrontierAssistantTurnOutcome, {kind: "not-dispatched" | "failed" | "unconfirmed"}>;
const fail = (kind: Failure["kind"], code: FrontierAssistantFailureCode): Failure => Object.freeze({kind, code});
const invalid = () => new Error("Invalid assistant protocol.");
function synchronousTrue(read: () => unknown): boolean {
  try {
    const value = read();
    if (types.isPromise(value)) {void Promise.prototype.then.call(value, undefined, () => {}); return false;}
    return value === true;
  } catch {return false;}
}
const bytes = (text: string) => Buffer.byteLength(text, "utf8");
const object = (value: unknown): JsonObject => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  return value as JsonObject;
};
const id = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_.:-]{1,256}$/.test(value);
const bounded = (value: unknown, maximum: number, empty = false): value is string => typeof value === "string" &&
  (empty || value.length > 0) && value.length <= maximum && bytes(value) <= maximum;
const jsonObject = (value: unknown, maximum: number): JsonObject => {
  if (!bounded(value, maximum)) throw invalid();
  return object(JSON.parse(value));
};
function config(raw: FrontierAssistantConversationDefinition) {
  if (types.isProxy(raw)) throw invalid();
  const r = readStrictPassiveRecord(raw, ["modelId", "instructions", "tools", "maxOutputTokens", "timeoutMs"]);
  const model = normalizeAssistantModelSelection({provider: "openai", modelId: r.modelId});
  if (!model || !bounded(r.instructions, FRONTIER_ASSISTANT_LIMITS.inputTextBytes) || types.isProxy(r.tools) || !Array.isArray(r.tools) ||
      r.tools.length > FRONTIER_ASSISTANT_LIMITS.tools || typeof r.maxOutputTokens !== "number" ||
      !Number.isSafeInteger(r.maxOutputTokens) || r.maxOutputTokens < 1 || r.maxOutputTokens > FRONTIER_ASSISTANT_LIMITS.maximumOutputTokens ||
      typeof r.timeoutMs !== "number" || !Number.isSafeInteger(r.timeoutMs) || r.timeoutMs < 1000 ||
      r.timeoutMs > FRONTIER_ASSISTANT_LIMITS.maximumTimeoutMs) throw invalid();
  const names = new Set<string>(), tools: JsonObject[] = [];
  if (Object.getPrototypeOf(r.tools) !== Array.prototype || Reflect.ownKeys(r.tools).length !== r.tools.length + 1) throw invalid();
  for (let at = 0; at < r.tools.length; at++) {
    const descriptor = Object.getOwnPropertyDescriptor(r.tools, String(at));
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable || types.isProxy(descriptor.value)) throw invalid();
    const rawTool: unknown = descriptor.value;
    const tool = readStrictPassiveRecord(rawTool, ["name", "description", "inputSchemaJson", "annotations"]);
    if (typeof tool.name !== "string" || !/^aisb_[a-z_]{1,64}$/.test(tool.name) || names.has(tool.name) ||
        !bounded(tool.description, FRONTIER_ASSISTANT_LIMITS.inputTextBytes)) throw invalid();
    const parameters = jsonObject(tool.inputSchemaJson, FRONTIER_ASSISTANT_LIMITS.requestBytes);
    if (parameters.type !== "object" || parameters.additionalProperties !== false) throw invalid();
    names.add(tool.name);
    // The original broker validates this schema. Do not rewrite its optional fields
    // into different strict-mode semantics or add hosted/custom tools.
    tools.push({type: "function", name: tool.name, description: tool.description, parameters, strict: false});
  }
  const value = {modelId: model.modelId, instructions: r.instructions, tools, names,
    maxOutputTokens: r.maxOutputTokens, timeoutMs: r.timeoutMs};
  if (bytes(JSON.stringify(value)) > FRONTIER_ASSISTANT_LIMITS.requestBytes) throw invalid();
  return value;
}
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
        if (e.arguments !== item.args) throw invalid(); jsonObject(e.arguments, FRONTIER_ASSISTANT_LIMITS.argumentBytes); item.argsDone = true;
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

/** Fixed first-party endpoint, no SDK retry/hosted tools or endpoint override.
 * The host must still authorize disclosure/spending and select global admission. */
export function createOpenAIFrontierAssistantAdapter(options: {
  readonly resolveCredentialForUse: () => Promise<string | undefined>;
  /** Trusted composition/test injection only; callers cannot select destinations. */
  readonly fetch?: typeof globalThis.fetch;
}): FrontierAssistantProviderPort {
  const credential = options.resolveCredentialForUse.bind(options);
  const fetcher = options.fetch ? options.fetch.bind(options) : globalThis.fetch.bind(globalThis);
  const aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")?.get;
  if (!aborted) throw invalid();
  return Object.freeze({provider: "openai" as const, createConversation(definition: FrontierAssistantConversationDefinition, isCurrent: () => boolean) {
    let selected: ReturnType<typeof config>, originalCurrent: () => boolean;
    try {
      selected = config(definition); originalCurrent = isCurrent.bind(undefined);
      if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0" || !synchronousTrue(originalCurrent)) return;
    } catch {return;}
    let history: unknown[] = [], pendingCall: string | undefined, phase: "idle" | "busy" | "uncertain" | "closed" = "idle";
    const responseIds = new Set<string>(), callIds = new Set<string>();
    let turns = 0, pending = 0, settled = true, listenerClosed = true, active: AbortController | undefined;
    const closed = () => phase === "closed", unusable = () => phase === "closed" || phase === "uncertain";
    const live = () => !closed() && process.env.NODE_TLS_REJECT_UNAUTHORIZED !== "0" && synchronousTrue(originalCurrent);
    return Object.freeze({
      async reply(input: FrontierAssistantInput, control: FrontierAssistantReplyControl) {
        if (phase === "busy") return fail("not-dispatched", "assistant.busy");
        if (phase === "uncertain") return fail("unconfirmed", "assistant.unavailable");
        if (!live()) return fail("not-dispatched", "assistant.unavailable");
        let next: unknown, caller: () => boolean, notify: ((text: string) => void) | undefined, signal: AbortSignal;
        let signalAborted: () => boolean, addAbort: (listener: () => void) => void, removeAbort: (listener: () => void) => void;
        let registrationUnconfirmed = false;
        try {
          if (types.isProxy(input)) throw invalid();
          const r = readStrictPassiveRecord(input, ["kind", "text", "callId", "resultJson", "isError"]);
          if (r.kind === "user" && !pendingCall && Object.keys(r).length === 2 && bounded(r.text, FRONTIER_ASSISTANT_LIMITS.inputTextBytes))
            next = {role: "user", content: r.text};
          else if (r.kind === "tool-result" && Object.keys(r).length === 4 && pendingCall && r.callId === pendingCall &&
              typeof r.isError === "boolean" && bounded(r.resultJson, FRONTIER_ASSISTANT_LIMITS.resultBytes)) {
            JSON.parse(r.resultJson); next = {type: "function_call_output", call_id: pendingCall, output: r.resultJson};
          } else return fail("not-dispatched", "assistant.invalid-request");
          caller = control.isCurrent.bind(control); signal = control.signal;
          notify = control.onText?.bind(control);
          if (typeof aborted.call(signal) !== "boolean") throw invalid();
          signalAborted = () => aborted.call(signal) === true;
          const add = signal.addEventListener, remove = signal.removeEventListener;
          if (typeof add !== "function" || typeof remove !== "function") throw invalid();
          const synchronousVoid = (value: unknown, registration = false) => {
            if (registration && value !== undefined) registrationUnconfirmed = true;
            if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
            if (value !== undefined) throw invalid();
          };
          addAbort = listener => synchronousVoid(add.call(signal, "abort", listener, {once: true}), true);
          removeAbort = listener => synchronousVoid(remove.call(signal, "abort", listener));
          if (!synchronousTrue(caller) || signalAborted() || !live()) return fail("not-dispatched", "assistant.unavailable");
        } catch {return fail("not-dispatched", "assistant.invalid-request");}
        const body = JSON.stringify({model: selected.modelId, instructions: selected.instructions, input: [...history, next],
          tools: selected.tools, tool_choice: "auto", parallel_tool_calls: false, stream: true, store: false,
          background: false, truncation: "disabled", include: ["reasoning.encrypted_content"], max_output_tokens: selected.maxOutputTokens});
        if (turns >= FRONTIER_ASSISTANT_LIMITS.turns || history.length + 1 > FRONTIER_ASSISTANT_LIMITS.historyItems ||
            bytes(body) > FRONTIER_ASSISTANT_LIMITS.requestBytes) return fail("not-dispatched", "assistant.limit");
        // All caller callbacks/property reads precede the atomic reservation.
        if (phase !== "idle") return fail("not-dispatched", "assistant.busy");
        phase = "busy"; settled = false; listenerClosed = false; turns++;
        const own = active = new AbortController(), abort = () => own.abort();
        const current = () => {try {return live() && synchronousTrue(caller) && !signalAborted() && !own.signal.aborted;} catch {return false;}};
        try {addAbort(abort);} catch {
          try {removeAbort(abort); listenerClosed = !registrationUnconfirmed;} catch {listenerClosed = false;}
          settled = listenerClosed; if (!closed()) phase = listenerClosed ? "idle" : "uncertain";
          own.abort(); if (active === own) active = undefined;
          return fail(listenerClosed ? "not-dispatched" : "unconfirmed", "assistant.unavailable");
        }
        let dispatched = false, knownTerminal = false, ioClosed = true, stream: ReturnType<typeof decoder> | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let interrupt!: (value: FrontierAssistantTurnOutcome) => void;
        const interrupted = new Promise<FrontierAssistantTurnOutcome>(resolve => {interrupt = resolve;});
        const stop = () => {own.abort(); interrupt(fail("unconfirmed", "assistant.unavailable"));};
        own.signal.addEventListener("abort", () => interrupt(fail("unconfirmed", "assistant.unavailable")), {once: true});
        timer = setTimeout(stop, selected.timeoutMs); timer.unref?.();
        const run = async (): Promise<FrontierAssistantTurnOutcome> => {
          let reader: ReadableStreamDefaultReader<Uint8Array> | undefined, eof = false;
          pending++;
          try {
            if (!current()) return fail("not-dispatched", "assistant.unavailable");
            const secret = await credential(); if (!current()) return fail("not-dispatched", "assistant.unavailable");
            if (!bounded(secret, 8192) || secret.trim() !== secret || /\s/.test(secret)) return fail("not-dispatched", "assistant.key-required");
            const encodedSecret = JSON.stringify(secret).slice(1, -1);
            if (body.includes(secret) || body.includes(encodedSecret)) return fail("not-dispatched", "assistant.invalid-request");
            dispatched = true;
            const response = await fetcher(OPENAI_ASSISTANT_ENDPOINT, {method: "POST", redirect: "error", credentials: "omit", cache: "no-store",
              headers: {Authorization: `Bearer ${secret}`, "Content-Type": "application/json", Accept: "text/event-stream"}, body, signal: own.signal});
            if (response.body) {reader = response.body.getReader(); ioClosed = false;}
            if (!current()) return fail("unconfirmed", "assistant.unavailable");
            if (response.status !== 200) {
              knownTerminal = [400, 401, 403, 404, 413, 422, 429].includes(response.status);
              return fail(knownTerminal ? "failed" : "unconfirmed", response.status === 401 || response.status === 403
                ? "assistant.authentication" : response.status === 429 ? "assistant.rate-limited" : response.status === 413 ? "assistant.limit" : "assistant.unavailable");
            }
            if (!reader || response.redirected || response.url && response.url !== OPENAI_ASSISTANT_ENDPOINT ||
                !/^text\/event-stream(?:\s*;|\s*$)/i.test(response.headers.get("content-type") ?? "")) throw invalid();
            let withheld = "";
            const publish = (text: string) => {
              if (!current()) throw invalid();
              const result: unknown = notify?.(text);
              if (types.isPromise(result)) {void Promise.prototype.then.call(result, undefined, () => {}); throw invalid();}
              if (!current()) throw invalid();
            };
            stream = decoder(selected.names, text => {
              withheld += text;
              if (withheld.includes(secret)) throw invalid();
              // A key split across deltas must not leak a prefix before detection.
              const safe = Math.max(0, withheld.length - secret.length + 1);
              if (safe) {const prefix = withheld.slice(0, safe); withheld = withheld.slice(safe); publish(prefix);}
            });
            for await (const event of readBoundedServerSentEvents(reader)) {
              if (!current()) throw invalid(); const value = object(JSON.parse(event.data));
              if (event.event !== undefined && event.event !== value.type) throw invalid(); stream.accept(value);
            }
            eof = true; knownTerminal = stream.knownTerminal();
            const result = stream.finish(); if (!current()) return fail("unconfirmed", "assistant.unavailable");
            if (responseIds.has(result.responseId) || result.outcome.kind === "tool-call" && callIds.has(result.outcome.call.id)) throw invalid();
            const encodedOutput = JSON.stringify(result.output);
            if (encodedOutput.includes(secret) || encodedOutput.includes(encodedSecret)) throw invalid();
            if (result.outcome.kind === "message" || result.outcome.kind === "tool-call") {
              const nextHistory = [...history, next, ...result.output];
              if (nextHistory.length > FRONTIER_ASSISTANT_LIMITS.historyItems || bytes(JSON.stringify(nextHistory)) > FRONTIER_ASSISTANT_LIMITS.requestBytes)
                return fail("failed", "assistant.limit");
              if (withheld) publish(withheld);
              responseIds.add(result.responseId);
              if (result.outcome.kind === "tool-call") callIds.add(result.outcome.call.id);
              history = nextHistory; pendingCall = result.outcome.kind === "tool-call" ? result.outcome.call.id : undefined;
            }
            return result.outcome;
          } catch {
            knownTerminal ||= stream?.knownTerminal() === true;
            return fail(dispatched && !knownTerminal ? "unconfirmed" : "failed", "assistant.invalid-response");
          } finally {
            if (reader) {
              try {if (!eof) await reader.cancel(); ioClosed = true;} catch {ioClosed = false;}
              finally {try {reader.releaseLock();} catch {ioClosed = false;}}
            }
            pending--; settled = (!dispatched || knownTerminal) && ioClosed && pending === 0;
          }
        };
        const original = run();
        // Keep the original promise alive and observed after deadline/cancellation.
        // A late completion cannot publish history/text or grant retry credit.
        void original.catch(() => {});
        let result: FrontierAssistantTurnOutcome = fail("unconfirmed", "assistant.unavailable");
        try {
          result = await Promise.race([original, interrupted]);
        } catch {
          if (!closed()) phase = "uncertain";
        } finally {
          if (timer) clearTimeout(timer);
          try {removeAbort(abort); listenerClosed = true;} catch {listenerClosed = false;}
          if (active === own) active = undefined;
        }
        // Stay busy through original listener cleanup and this final caller fence.
        if (!current() || pending !== 0 || !ioClosed || !settled || !listenerClosed || unusable()) {
          if (!closed()) phase = "uncertain";
          history = []; pendingCall = undefined; responseIds.clear(); callIds.clear();
          return fail("unconfirmed", "assistant.unavailable");
        }
        phase = "idle"; return result;
      },
      async isSettled() {return settled && pending === 0 && listenerClosed;},
      close() {phase = "closed"; history = []; pendingCall = undefined; responseIds.clear(); callIds.clear(); active?.abort();},
    });
  }});
}
