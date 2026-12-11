/** Test-only provider protocol. Never import this into an application entry. */
export const ASSISTANT_WORKFLOW_SYNTHETIC_KEY = "synthetic-assistant-workflow-key";
export const ASSISTANT_WORKFLOW_COMPLETION = "Controlled assistant workflow completed.";
export interface AssistantWorkflowProtocol {
  snapshot(): {readonly revision: number; readonly calls: number; readonly pending: boolean;
    readonly stopped: boolean; readonly result?: unknown};
  tool(name: string, argumentsJson: string): void;
  text(): void;
  retireClosedToolTurn(): void;
  close(): void;
  enableDiagnostics(): void;
}
export type AssistantWorkflowGlobal = typeof globalThis & {__aisbAssistantQualification?: AssistantWorkflowProtocol};
export type AssistantWorkflowLoopbackGlobal = typeof globalThis & {__aisbAssistantLoopbackQualification?: {close(): void}};
export interface AssistantWorkflowLoopbackSelection {readonly url: string; readonly nonce: string;}

/** Test-only, data-only framing. Retain fixed original log labels, never raw
 * process text or a positive cleanup witness. Use one reader per output stream. */
export function createAssistantShutdownDiagnosticReader() {
  const rootStages = ["connection", "system-owners", "owned-runtimes", "conversation", "model-observers", "app-observers", "audit"];
  const mainStages = ["runtime-windows", "background", "sidecar", "runtime-databases", "platform-database"];
  const seen = new Set<string>();
  let pending = "", discard = false;
  const line = (value: string) => {
    try {
      const row: unknown = JSON.parse(value);
      if (!row || typeof row !== "object" || Array.isArray(row) || !Object.hasOwn(row, "event") || !Object.hasOwn(row, "component")) return;
      const {event, component, data} = row as {event?: unknown; component?: unknown; data?: unknown};
      if (!data || typeof data !== "object" || Array.isArray(data) || Object.keys(data).length !== 1 || !Object.hasOwn(data, "stage")) return;
      const stage = (data as {stage?: unknown}).stage;
      if (typeof stage !== "string") return;
      if (event === "desktop.shutdown.unconfirmed" && (component === "desktop-host" && rootStages.includes(stage) ||
          component === "desktop-main" && mainStages.includes(stage))) seen.add("shutdown-" + stage);
      else if (event === "desktop.shutdown.background_drained" && component === "desktop-main" && stage === "background-drained")
        seen.add("shutdown-background-returned");
    } catch { /* Unknown and malformed output cannot supply a diagnostic fact. */ }
  };
  return Object.freeze({
    accept(chunk: unknown) {
      if (typeof chunk !== "string" || chunk.length > 16 * 1024) {pending = ""; discard = true; return;}
      for (const character of chunk) {
        if (character === "\n") {if (!discard) line(pending); pending = ""; discard = false;}
        else if (!discard) {
          if (pending.length >= 4096) {pending = ""; discard = true;}
          else pending += character;
        }
      }
    },
    snapshot() {return Object.freeze([...seen].sort());},
  });
}

/** Test-only native HTTP transport. The original provider request can reach
 * only the exact owned loopback fixture, without its provider credential. */
export function installAssistantWorkflowLoopback(_electron: unknown, selection: AssistantWorkflowLoopbackSelection): {installed: true} {
  const root = globalThis as AssistantWorkflowLoopbackGlobal;
  const failed = () => new Error("The fixed assistant loopback transport is unavailable.");
  if (Object.getOwnPropertyDescriptor(root, "__aisbAssistantLoopbackQualification") || !selection || typeof selection !== "object") throw failed();
  const fields = Object.getOwnPropertyDescriptors(selection);
  if (Reflect.ownKeys(fields).length !== 2 || !fields.url || !("value" in fields.url) ||
      !fields.nonce || !("value" in fields.nonce) || typeof fields.url.value !== "string" ||
      typeof fields.nonce.value !== "string" || !/^[a-f0-9]{64}$/.test(fields.nonce.value)) throw failed();
  const url = new URL(fields.url.value), nonce = fields.nonce.value as string;
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port || url.pathname !== "/provider" ||
      url.username || url.password || url.search || url.hash || url.href !== fields.url.value) throw failed();
  const originalFetch = root.fetch.bind(root), lifetime = new AbortController();
  let closed = false;
  root.fetch = async (input, init) => {
    if (closed || typeof input !== "string" || input !== "https://api.openai.com/v1/responses" || init?.method !== "POST" ||
        new Headers(init.headers).get("authorization") !== "Bearer synthetic-assistant-workflow-key" ||
        typeof init.body !== "string" || new TextEncoder().encode(init.body).byteLength > 256 * 1024 ||
        init.signal !== undefined && init.signal !== null && !(init.signal instanceof AbortSignal)) throw failed();
    const signal = init.signal ? AbortSignal.any([lifetime.signal, init.signal]) : lifetime.signal;
    console.info("AISB_ASSISTANT_PROTOCOL.http-entered");
    const response = await originalFetch(url.href, {method: "POST", headers: {"content-type": "application/json", "x-aisb-qualification": nonce},
      body: init.body, signal, redirect: "error"});
    if (closed || signal.aborted || response.url !== url.href || response.redirected || response.status !== 200 ||
        response.headers.get("content-type")?.split(";", 1)[0].trim() !== "text/event-stream" || !response.body) throw failed();
    const reader = response.body.getReader(), chunks: Uint8Array[] = []; let total = 0, complete = false;
    try {
      while (true) {
        const next = await reader.read(); if (next.done) break;
        total += next.value.byteLength; if (total > 64 * 1024 || closed || signal.aborted) throw failed();
        chunks.push(next.value);
      }
      complete = true;
    } finally {if (!complete) try {await reader.cancel();} catch { /* Original failure remains uncertain. */ } reader.releaseLock();}
    if (closed || signal.aborted) throw failed();
    const body = new Uint8Array(total); let offset = 0;
    for (const chunk of chunks) {body.set(chunk, offset); offset += chunk.byteLength;}
    // Explicitly synthetic response, as in the in-memory fixture. Never pretend
    // the local server was the official provider or alter the product URL check.
    return new Response(body, {headers: {"content-type": "text/event-stream"}});
  };
  Object.defineProperty(root, "__aisbAssistantLoopbackQualification", {configurable: true,
    value: Object.freeze({close() {closed = true; lifetime.abort();}})});
  return {installed: true};
}

/** Self-contained for Playwright's main-process evaluation. It replaces only
 * this fresh test process's fetch. No network or tool execution is possible.
 * Keep the denying replacement installed until the original app exits. */
export function installAssistantWorkflowProtocol(): {installed: true} {
  const root = globalThis as AssistantWorkflowGlobal;
  if (Object.getOwnPropertyDescriptor(root, "__aisbAssistantQualification")) throw new Error("The controlled protocol is already installed.");
  const failure = () => new Error("The controlled assistant protocol refused this operation.");
  const bytes = (value: string) => new TextEncoder().encode(value).byteLength;
  const parse = (value: string): unknown => {try {return JSON.parse(value);} catch {throw failure();}};
  let calls = 0, revision = 0, stopped = false, diagnostics = false, lastToolId: string | undefined;
  const diagnose = (event: "http-entered" | "aborted" | "terminal") => {if (diagnostics) console.info("AISB_ASSISTANT_PROTOCOL." + event);};
  let result: unknown;
  let pending: {resolve(value: Response): void; reject(error: Error): void; release(): void} | undefined;
  const stream = (tool?: {name: string; arguments: string; callId: string}) => {
    const item = tool ? {id: "qualification-function-" + calls, type: "function_call", name: tool.name,
      call_id: tool.callId, arguments: tool.arguments, status: "completed"}
      : {id: "qualification-message-" + calls, type: "message", role: "assistant", status: "completed",
        content: [{type: "output_text", text: "Controlled assistant workflow completed.", annotations: []}]};
    const events = [{type: "response.created", response: {id: "qualification-response-" + calls}},
      {type: "response.output_item.added", output_index: 0, item: {...item, status: "in_progress",
        ...(tool ? {arguments: ""} : {content: []})}},
      ...(tool ? [{type: "response.function_call_arguments.delta", output_index: 0, item_id: item.id, delta: tool.arguments},
        {type: "response.function_call_arguments.done", output_index: 0, item_id: item.id, arguments: tool.arguments}]
        : [{type: "response.content_part.added", output_index: 0, item_id: item.id, content_index: 0,
            part: {type: "output_text", text: "", annotations: []}},
          {type: "response.output_text.delta", output_index: 0, item_id: item.id, content_index: 0,
            delta: "Controlled assistant workflow completed."},
          {type: "response.output_text.done", output_index: 0, item_id: item.id, content_index: 0,
            text: "Controlled assistant workflow completed."},
          {type: "response.content_part.done", output_index: 0, item_id: item.id, content_index: 0,
            part: {type: "output_text", text: "Controlled assistant workflow completed.", annotations: []}}]),
      {type: "response.output_item.done", output_index: 0, item},
      {type: "response.completed", response: {id: "qualification-response-" + calls, status: "completed", output: [item]}}];
    return new Response(events.map((event, sequence_number) => `data: ${JSON.stringify({...event, sequence_number})}\n\n`).join(""),
      {headers: {"content-type": "text/event-stream"}});
  };
  const respond = (response: Response) => {
    const original = pending;
    if (stopped || !original) throw failure();
    pending = undefined; original.release(); original.resolve(response);
  };
  const controlled: typeof fetch = async (input, init) => {
    if (stopped || pending || calls >= 128 || typeof input !== "string" || input !== "https://api.openai.com/v1/responses" ||
        init?.method !== "POST" || new Headers(init.headers).get("authorization") !== "Bearer synthetic-assistant-workflow-key" ||
        typeof init.body !== "string" || bytes(init.body) > 256 * 1024 ||
        init.signal !== undefined && init.signal !== null && !(init.signal instanceof AbortSignal)) throw failure();
    const body = parse(init.body) as {input?: {type?: string; call_id?: string; output?: string}[]};
    if (!body || typeof body !== "object" || !Array.isArray(body.input) || body.input.length > 128 || init.signal?.aborted) throw failure();
    result = undefined;
    if (lastToolId) {
      const output = body.input.findLast(row => row && row.type === "function_call_output");
      if (output?.call_id !== lastToolId || typeof output.output !== "string" || bytes(output.output) > 64 * 1024) throw failure();
      result = parse(output.output); lastToolId = undefined;
    }
    calls++; revision++;
    diagnose("http-entered");
    return new Promise<Response>((resolve, reject) => {
      const signal = init.signal;
      const abort = () => {
        if (pending?.reject !== reject) return;
        const original = pending; pending = undefined; original.release(); diagnose("aborted"); reject(failure());
      };
      pending = {resolve, reject, release() {signal?.removeEventListener("abort", abort);}};
      signal?.addEventListener("abort", abort, {once: true});
      if (signal?.aborted) abort();
    });
  };
  const owner: AssistantWorkflowProtocol = Object.freeze({
    snapshot() {return Object.freeze({revision, calls, pending: pending !== undefined, stopped,
      ...(result === undefined ? {} : {result: JSON.parse(JSON.stringify(result)) as unknown})});},
    tool(name: string, argumentsJson: string) {
      if (stopped || !pending || typeof name !== "string" || !/^aisb_[a-z_]{1,80}$/.test(name) ||
          typeof argumentsJson !== "string" || bytes(argumentsJson) > 8192) throw failure();
      const parsed: unknown = parse(argumentsJson);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw failure();
      const callId = "qualification-call-" + calls;
      const response = stream({name, arguments: argumentsJson, callId});
      lastToolId = callId; respond(response);
    },
    text() {const response = stream(); respond(response); lastToolId = undefined; diagnose("terminal");},
    retireClosedToolTurn() {
      // Test bookkeeping only. The UI caller must first prove the original
      // accepted task and settlement. This emits no provider or tool result.
      if (stopped || pending || !lastToolId) throw failure();
      lastToolId = undefined; result = undefined;
    },
    enableDiagnostics() {diagnostics = true;},
    close() {
      stopped = true;
      const original = pending; pending = undefined; result = undefined;
      if (original) {original.release(); original.reject(failure());}
    },
  });
  Object.defineProperty(root, "__aisbAssistantQualification", {value: owner, configurable: true});
  root.fetch = controlled;
  return {installed: true};
}
