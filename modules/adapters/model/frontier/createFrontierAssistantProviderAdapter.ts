import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {normalizeAssistantModelSelection} from "../../../contracts/settings";
import {HEADLESS_TOOL_BROKER_LIMITS} from "../../../application/ports/headless-tools";
import type {FrontierAssistantProviderPort, FrontierAssistantConversationDefinition, FrontierAssistantInput,
  FrontierAssistantTurnOutcome, FrontierAssistantFailureCode, FrontierAssistantReplyControl} from "../../../application/ports/frontier-assistant";
import {readBoundedServerSentEvents} from "./boundedServerSentEvents";

export const FRONTIER_ASSISTANT_ENDPOINTS = Object.freeze({
  openai: "https://api.openai.com/v1/responses", anthropic: "https://api.anthropic.com/v1/messages",
  gemini: "https://generativelanguage.googleapis.com/v1beta/interactions",
});
export type FrontierAssistantSupportedProvider = keyof typeof FRONTIER_ASSISTANT_ENDPOINTS;
export const FRONTIER_ASSISTANT_LIMITS = Object.freeze({requestBytes: 256 * 1024, historyItems: 128,
  turns: 32, tools: HEADLESS_TOOL_BROKER_LIMITS.tools, textBytes: 64 * 1024, inputTextBytes: 32 * 1024, argumentBytes: 16 * 1024,
  resultBytes: 128 * 1024, maximumOutputTokens: 8192, maximumTimeoutMs: 180_000});
export type JsonObject = Record<string, unknown>;
type Failure = Extract<FrontierAssistantTurnOutcome, {kind: "not-dispatched" | "failed" | "unconfirmed"}>;
export const fail = (kind: Failure["kind"], code: FrontierAssistantFailureCode): Failure => Object.freeze({kind, code});
export const invalid = () => new Error("Invalid assistant protocol.");
function synchronousTrue(read: () => unknown): boolean {
  try {
    const value = read();
    if (types.isPromise(value)) {void Promise.prototype.then.call(value, undefined, () => {}); return false;}
    return value === true;
  } catch {return false;}
}
export const bytes = (text: string) => Buffer.byteLength(text, "utf8");
export const object = (value: unknown): JsonObject => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  return value as JsonObject;
};
export const id = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_.:-]{1,256}$/.test(value);
export const bounded = (value: unknown, maximum: number, empty = false): value is string => typeof value === "string" &&
  (empty || value.length > 0) && value.length <= maximum && bytes(value) <= maximum;
export const jsonObject = (value: unknown, maximum: number): JsonObject => {
  if (!bounded(value, maximum)) throw invalid();
  return object(JSON.parse(value));
};
function config(provider: FrontierAssistantSupportedProvider, raw: FrontierAssistantConversationDefinition) {
  if (types.isProxy(raw)) throw invalid();
  const r = readStrictPassiveRecord(raw, ["modelId", "instructions", "tools", "maxOutputTokens", "timeoutMs"]);
  const model = normalizeAssistantModelSelection({provider, modelId: r.modelId});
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
export type FrontierAssistantSelectedConfiguration = ReturnType<typeof config>;
export interface FrontierAssistantProtocolDecoder {
  accept(value: unknown): void;
  knownTerminal(): boolean;
  finish(): {outcome: FrontierAssistantTurnOutcome; output: unknown[]; responseId: string};
}
/** Private source-defined protocol, never a model/caller-selected executor. */
export interface FrontierAssistantProviderProtocol {
  readonly provider: FrontierAssistantSupportedProvider;
  createDecoder(names: ReadonlySet<string>, onText: (text: string) => void): FrontierAssistantProtocolDecoder;
  userMessage(text: string): unknown;
  toolResult(callId: string, resultJson: string, isError: boolean, name: string): unknown;
  request(configuration: FrontierAssistantSelectedConfiguration, input: readonly unknown[]): unknown;
}
export interface FrontierAssistantProviderAdapterOptions {
  readonly resolveCredentialForUse: () => Promise<string | undefined>;
  /** Trusted composition/test injection; no caller endpoint selection. */
  readonly fetch?: typeof globalThis.fetch;
}
function providerHeaders(provider: FrontierAssistantSupportedProvider, secret: string): Record<string, string> {
  const headers: Record<string, string> = {"Content-Type": "application/json", Accept: "text/event-stream"};
  if (provider === "openai") headers.Authorization = `Bearer ${secret}`;
  else if (provider === "anthropic") {headers["x-api-key"] = secret; headers["anthropic-version"] = "2023-06-01";}
  else if (provider === "gemini") headers["x-goog-api-key"] = secret;
  else throw invalid();
  return headers;
}

/** Shared original request/reader/listener owner. It grants no business authority. */
export function createFrontierAssistantProviderAdapter(protocol: FrontierAssistantProviderProtocol,
  options: FrontierAssistantProviderAdapterOptions): FrontierAssistantProviderPort {
  const provider = protocol.provider;
  if (!Object.prototype.hasOwnProperty.call(FRONTIER_ASSISTANT_ENDPOINTS, provider)) throw invalid();
  const endpoint = FRONTIER_ASSISTANT_ENDPOINTS[provider];
  const createDecoder = protocol.createDecoder.bind(protocol), userMessage = protocol.userMessage.bind(protocol),
    toolResult = protocol.toolResult.bind(protocol), buildRequest = protocol.request.bind(protocol);
  const credential = options.resolveCredentialForUse.bind(options);
  const fetcher = options.fetch ? options.fetch.bind(options) : globalThis.fetch.bind(globalThis);
  const aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")?.get;
  if (!aborted) throw invalid();
  return Object.freeze({provider, createConversation(definition: FrontierAssistantConversationDefinition, isCurrent: () => boolean) {
    let selected: ReturnType<typeof config>, originalCurrent: () => boolean;
    try {
      selected = config(provider, definition); originalCurrent = isCurrent.bind(undefined);
      if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0" || !synchronousTrue(originalCurrent)) return;
    } catch {return;}
    let history: unknown[] = [], pendingCall: Readonly<{id: string; name: string}> | undefined,
      phase: "idle" | "busy" | "uncertain" | "closed" = "idle";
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
            next = userMessage(r.text);
          else if (r.kind === "tool-result" && Object.keys(r).length === 4 && pendingCall && r.callId === pendingCall.id &&
              typeof r.isError === "boolean" && bounded(r.resultJson, FRONTIER_ASSISTANT_LIMITS.resultBytes)) {
            JSON.parse(r.resultJson); next = toolResult(pendingCall.id, r.resultJson, r.isError, pendingCall.name);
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
        let body: string;
        try {
          const encoded = JSON.stringify(object(buildRequest(selected, [...history, next])));
          if (typeof encoded !== "string") throw invalid(); body = encoded;
        } catch {return fail("not-dispatched", "assistant.invalid-request");}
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
        let dispatched = false, knownTerminal = false, ioClosed = true, stream: FrontierAssistantProtocolDecoder | undefined;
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
            const response = await fetcher(endpoint, {method: "POST", redirect: "error", credentials: "omit", cache: "no-store",
              headers: providerHeaders(provider, secret), body, signal: own.signal});
            if (response.body) {reader = response.body.getReader(); ioClosed = false;}
            if (!current()) return fail("unconfirmed", "assistant.unavailable");
            if (response.status !== 200) {
              knownTerminal = [400, 401, 403, 404, 413, 422, 429].includes(response.status);
              return fail(knownTerminal ? "failed" : "unconfirmed", response.status === 401 || response.status === 403
                ? "assistant.authentication" : response.status === 429 ? "assistant.rate-limited" : response.status === 413 ? "assistant.limit" : "assistant.unavailable");
            }
            if (!reader || response.redirected || response.url && response.url !== endpoint ||
                !/^text\/event-stream(?:\s*;|\s*$)/i.test(response.headers.get("content-type") ?? "")) throw invalid();
            let withheld = "";
            const publish = (text: string) => {
              if (!current()) throw invalid();
              const result: unknown = notify?.(text);
              if (types.isPromise(result)) {void Promise.prototype.then.call(result, undefined, () => {}); throw invalid();}
              if (!current()) throw invalid();
            };
            stream = createDecoder(selected.names, text => {
              withheld += text;
              if (withheld.includes(secret)) throw invalid();
              // A key split across deltas must not leak a prefix before detection.
              const safe = Math.max(0, withheld.length - secret.length + 1);
              if (safe) {const prefix = withheld.slice(0, safe); withheld = withheld.slice(safe); publish(prefix);}
            });
            for await (const event of readBoundedServerSentEvents(reader)) {
              if (!current()) throw invalid();
              const sentinel = provider === "gemini" && event.event === "done" && event.data === "[DONE]";
              const value = sentinel ? {event_type: "done"} : object(JSON.parse(event.data));
              // Only the original exact frame may create the private completion marker.
              // A provider JSON object cannot impersonate that transport sentinel.
              if (provider === "gemini" && value.event_type === "done" && !sentinel) throw invalid();
              if (event.event !== undefined && event.event !== (provider === "gemini" ? value.event_type : value.type)) throw invalid();
              stream.accept(value);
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
              history = nextHistory; pendingCall = result.outcome.kind === "tool-call"
                ? Object.freeze({id: result.outcome.call.id, name: result.outcome.call.name}) : undefined;
            }
            return result.outcome;
          } catch {
            knownTerminal ||= stream?.knownTerminal() === true;
            if (!dispatched) return fail("not-dispatched", "assistant.unavailable");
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
