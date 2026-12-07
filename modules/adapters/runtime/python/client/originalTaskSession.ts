/** Private original invocation transport; results and permission stay separate. */
import {CONTEXT_GENERATION_LIMITS} from "../../../../contracts/context-management";
import {randomUUID} from "node:crypto";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../../contracts/shared";
import {MAX_USER_MESSAGE_LENGTH, MAX_ASSISTANT_RESPONSE_LENGTH} from "../../../../contracts/conversations/conversation-message";
import type {StartPythonRuntimeTaskRequest, StartPythonRuntimeTaskResult, PythonRuntimeTaskStatusResult,
  CancelPythonRuntimeTaskResult} from "../../../../contracts/runtime";
import {captureModelSourceRuntime} from "./modelSourceIdentity";
import {mapStartTaskRequest, mapStartTaskResponse, mapTaskStatusResponse, mapCancelTaskResponse} from "../protocol/pythonRuntimeHttpProtocol";

export const ORIGINAL_CONVERSATION_CAPABILITY = "conversation-text-generation.original-completion-v1";
export const ORIGINAL_CONTEXT_CAPABILITY = "context.original-completion-v1";
export const ORIGINAL_CONVERSATION_DATA_BYTES = 256 * 1024;
export const ORIGINAL_CONTEXT_DATA_BYTES = CONTEXT_GENERATION_LIMITS.maximumPackageEntryBytes;
const version = "original-conversation-completion-v1", taskType = "conversation-text-generation";
const fail = () => new Error("The original background operation could not be confirmed.");

/** Conversation text has its own existing limits; never widen Model metadata. */
function captureConversationData<T>(input: T): T {
  let nodes = 0, bytes = 0;
  const ancestors = new Set<object>();
  const charge = (value: string) => {if ((bytes += Buffer.byteLength(value, "utf8")) > ORIGINAL_CONVERSATION_DATA_BYTES) throw fail();};
  const visit = (value: unknown, depth: number): unknown => {
    if (++nodes > 4096 || depth > 12) throw fail();
    if (value === undefined || value === null || typeof value === "boolean") return value;
    if (typeof value === "number") {if (!Number.isFinite(value)) throw fail(); return value;}
    if (typeof value === "string") {
      if (value.length > Math.max(MAX_USER_MESSAGE_LENGTH, MAX_ASSISTANT_RESPONSE_LENGTH)) throw fail();
      charge(value); return value;
    }
    if (!value || typeof value !== "object" || types.isProxy(value) || ancestors.has(value)) throw fail();
    const array = Array.isArray(value), prototype = Object.getPrototypeOf(value);
    if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) throw fail();
    const keys = Reflect.ownKeys(value); ancestors.add(value);
    try {
      if (array) {
        if (value.length > 1024 || keys.length !== value.length + 1) throw fail();
        const out: unknown[] = [];
        for (let at = 0; at < value.length; at++) {
          const property = Object.getOwnPropertyDescriptor(value, String(at));
          if (!property || !("value" in property) || !property.enumerable) throw fail();
          out.push(visit(property.value, depth + 1));
        }
        return Object.freeze(out);
      }
      if (keys.length > 128) throw fail();
      const out: Record<string, unknown> = {};
      for (const key of keys) {
        if (typeof key !== "string" || key.length > 80 || ["__proto__", "constructor", "prototype"].includes(key)) throw fail();
        const property = Object.getOwnPropertyDescriptor(value, key);
        if (!property || !("value" in property) || !property.enumerable) throw fail();
        charge(key); out[key] = visit(property.value, depth + 1);
      }
      return Object.freeze(out);
    } finally {ancestors.delete(value);}
  };
  return visit(input, 0) as T;
}
/** onDispatch is called only by the trusted post-token, pre-fetch boundary. */
type Transport = (endpoint: string, body: unknown, onDispatch?: () => void) => Promise<{ok: boolean; payload: unknown}>;
export interface CapturedOriginalConversationTask {
  readonly requestId: string;
  readonly workspaceId: string;
  start(): Promise<{kind: "accepted"; value: StartPythonRuntimeTaskResult} | {kind: "not-dispatched" | "unconfirmed"}>;
  read(): Promise<PythonRuntimeTaskStatusResult>;
  cancel(): Promise<CancelPythonRuntimeTaskResult>;
  /** Cache only. No business permission, IO, cleanup or dispatch. */
  isSettled(): boolean;
  refreshSettlement(): Promise<boolean>;
}
export interface OriginalConversationTaskSession {
  prepare(request: StartPythonRuntimeTaskRequest): CapturedOriginalConversationTask;
}

/** Passive capture before host permission, startup or health awaits. */
export function captureOriginalConversationTaskRequest(raw: StartPythonRuntimeTaskRequest): StartPythonRuntimeTaskRequest {
  const passive = captureConversationData(raw);
  readStrictPassiveRecord(passive, ["requestId", "taskType", "payload", "metadata", "timeoutMs"]);
  const request = captureConversationData(mapStartTaskRequest(passive));
  if (request.taskType !== taskType || !/^[A-Za-z0-9._:-]{1,128}$/.test(request.requestId) || [".", ".."].includes(request.requestId) ||
      typeof request.metadata?.workspaceId !== "string" || !request.metadata.workspaceId.length || request.metadata.workspaceId.length > 128) throw fail();
  return request;
}

/** Context-only passive capture. Its wire budget includes JSON escaping/syntax. */
function captureContextData<T>(input: T): T {
  let nodes = 0, bytes = 0;
  const ancestors = new Set<object>(), limits = CONTEXT_GENERATION_LIMITS;
  const maximumNodes = limits.maximumChunkCount * (limits.maximumTextFieldCount + 1);
  const charge = (count: number) => {if ((bytes += count) > ORIGINAL_CONTEXT_DATA_BYTES) throw fail();};
  const visit = (value: unknown, depth: number): unknown => {
    if (++nodes > maximumNodes || depth > limits.maximumPackageEntryCount) throw fail();
    if (value === undefined) {charge(4); return value;}
    if (value === null || typeof value === "boolean") {charge(value === null ? 4 : value ? 4 : 5); return value;}
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw fail();
      charge(Buffer.byteLength(JSON.stringify(value), "utf8")); return value;
    }
    if (typeof value === "string") {
      if (value.length > limits.maximumManualEntryCharacters) throw fail();
      charge(Buffer.byteLength(JSON.stringify(value), "utf8")); return value;
    }
    if (!value || typeof value !== "object" || types.isProxy(value) || ancestors.has(value)) throw fail();
    const array = Array.isArray(value), prototype = Object.getPrototypeOf(value);
    if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) throw fail();
    const keys = Reflect.ownKeys(value); ancestors.add(value);
    try {
      if (array) {
        if (value.length > limits.maximumChunkCount || keys.length !== value.length + 1) throw fail();
        charge(2 + Math.max(0, value.length - 1));
        const out: unknown[] = [];
        for (let at = 0; at < value.length; at++) {
          const property = Object.getOwnPropertyDescriptor(value, String(at));
          if (!property || !("value" in property) || !property.enumerable) throw fail();
          out.push(visit(property.value, depth + 1));
        }
        return Object.freeze(out);
      }
      if (keys.length > limits.maximumTextFieldCount * 4) throw fail();
      charge(2 + Math.max(0, keys.length - 1));
      const out: Record<string, unknown> = {};
      for (const key of keys) {
        if (typeof key !== "string" || key.length > 80 || ["__proto__", "constructor", "prototype"].includes(key)) throw fail();
        const property = Object.getOwnPropertyDescriptor(value, key);
        if (!property || !("value" in property) || !property.enumerable) throw fail();
        charge(Buffer.byteLength(JSON.stringify(key), "utf8") + 1);
        out[key] = visit(property.value, depth + 1);
      }
      return Object.freeze(out);
    } finally {ancestors.delete(value);}
  };
  return visit(input, 0) as T;
}

/** Pure request snapshot, also used before outer host permission/startup awaits. */
export function captureOriginalContextTaskRequest(raw: StartPythonRuntimeTaskRequest): StartPythonRuntimeTaskRequest {
  const passive = captureContextData(raw), limits = CONTEXT_GENERATION_LIMITS;
  readStrictPassiveRecord(passive, ["requestId", "taskType", "payload", "metadata", "timeoutMs"]);
  const request = captureContextData(mapStartTaskRequest(passive));
  if (!["generate-context-artifact", "context-artifact-operation"].includes(request.taskType) ||
      !/^[A-Za-z0-9._:-]{1,128}$/.test(request.requestId) || [".", ".."].includes(request.requestId) || typeof request.metadata?.workspaceId !== "string" ||
      !request.metadata.workspaceId.length || request.metadata.workspaceId.length > 128) throw fail();
  const base = ["workspaceId", "artifactId", "localPath", "mediaType", "digest", "sizeBytes", "runtime", "operation"];
  let payload: Record<string, unknown>;
  if (request.taskType === "generate-context-artifact") {
    payload = readStrictPassiveRecord(request.payload,
      ["workspaceId", "kind", "name", "sources", "manualEntries", "chunking", "sourceChecks", "embedding", "contextPack", "runtime"]);
    if (!["rag-database", "markdown-context-pack"].includes(payload.kind as string) || !Array.isArray(payload.sources) ||
        payload.sources.length > limits.maximumSourceCount || !Array.isArray(payload.manualEntries) ||
        payload.manualEntries.length > limits.maximumManualEntryCount) throw fail();
    let characters = 0;
    for (const value of payload.manualEntries) {
      const entry = readStrictPassiveRecord(value, ["id", "title", "content", "digest"]);
      if (typeof entry.content !== "string" || !entry.content.length || entry.content.length > limits.maximumManualEntryCharacters ||
          (characters += entry.content.length) > limits.maximumAggregateManualCharacters) throw fail();
    }
  } else {
    const operation = readStrictPassiveRecord(request.payload, [...base, "originalName", "chunking", "sourceInformation",
      "sourceChecks", "query", "maximumResults", "embeddingDevice", "approvedEmbedding"]).operation;
    const extra = operation === "inspect-source" ? ["originalName", "chunking", "sourceInformation", "sourceChecks"] :
      operation === "query" ? ["query", "maximumResults", "embeddingDevice", "approvedEmbedding"] : operation === "inspect-artifact" ? [] : undefined;
    if (!extra) throw fail();
    payload = readStrictPassiveRecord(request.payload, [...base, ...extra]);
    if (operation === "query" && (typeof payload.query !== "string" || !payload.query.length ||
        payload.query.length > limits.maximumQueryCharacters || !Number.isInteger(payload.maximumResults) ||
        (payload.maximumResults as number) < 1 || (payload.maximumResults as number) > limits.maximumQueryResults)) throw fail();
  }
  if (payload.workspaceId !== request.metadata.workspaceId) throw fail();
  return request;
}

function createOriginalSession(rawRuntime: Readonly<{runtimeId: string; workerStartedAt: string}>,
  current: () => void, transport: Transport, purpose: "conversation" | "context",
  captureRequest: typeof captureOriginalConversationTaskRequest,
  captureData: <T>(input: T) => T): OriginalConversationTaskSession {
  const version = purpose === "context" ? "original-context-completion-v1" : "original-conversation-completion-v1";
  const runtime = captureModelSourceRuntime(rawRuntime);
  let prepared = false;
  return Object.freeze({prepare(raw: StartPythonRuntimeTaskRequest) {
    if (prepared) throw fail();
    const request = captureRequest(raw);
    const taskType = request.taskType;
    const workspaceId = request.metadata!.workspaceId as string;
    prepared = true;
    current();
    const selection = Object.freeze({version, token: randomUUID(), ...runtime,
      ...(purpose === "context" ? {taskType, operation: taskType === "generate-context-artifact"
        ? "generate" : (request.payload as {operation: string}).operation} : {})});
    const issue = captureData({...request, originalCompletion: selection});
    const binding = Object.freeze({...selection, requestId: request.requestId, workspaceId});
    const endpoint = "/tasks/" + request.requestId + "/" + purpose + "/";
    let phase: "prepared" | "issuing" | "accepted" | "unconfirmed" | "not-dispatched" = "prepared";
    let pending = 0, nativeSettled = false, neverDispatched = false, settled = false, refreshFlight: Promise<boolean> | undefined;
    let terminalObserved = false, completionReleased = false, releaseFlight: Promise<void> | undefined;
    const publish = () => {if ((nativeSettled || neverDispatched) && pending === 0 && phase !== "prepared" && phase !== "issuing") settled = true;};
    const send = async (path: string, body: unknown, onDispatch?: () => void) => {
      current(); const reply = await transport(path, body, onDispatch); current();
      if (!reply.ok) throw fail();
      return captureData(reply.payload);
    };
    const identity = (value: {requestId: string; taskType?: string; metadata?: Record<string, unknown>}, withTask: boolean, withWorkspace: boolean) => {
      if (value.requestId !== request.requestId || (withTask || value.taskType !== undefined) && value.taskType !== taskType ||
          value.metadata?.runtimeId !== runtime.runtimeId || withWorkspace && value.metadata?.workspaceId !== workspaceId) throw fail();
    };
    const completion = (value: unknown) => {
      const proof = readStrictPassiveRecord(value, [...Object.keys(binding), "settled", "released"]);
      if (Object.keys(proof).length !== Object.keys(binding).length + 2 ||
          Object.entries(binding).some(([key, expected]) => proof[key] !== expected) ||
          typeof proof.settled !== "boolean" || typeof proof.released !== "boolean" || proof.released && !proof.settled) throw fail();
      return {settled: proof.settled, released: proof.released};
    };
    const releaseCompletion = () => {
      if (!nativeSettled || !terminalObserved || completionReleased) return Promise.resolve();
      if (releaseFlight) return releaseFlight;
      // Keep the original native row until its terminal result reaches this
      // private receiver; model completion alone grants no result disposal.
      releaseFlight = Promise.resolve().then(async () => {
        try {
          const value = completion(await send(endpoint + "completion", {...binding, release: true}));
          if (!value.settled || !value.released) throw fail();
          completionReleased = true;
        } catch { /* A lost metadata ACK retains custody, never repeats a model. */ }
        finally {releaseFlight = undefined;}
      });
      return releaseFlight;
    };
    // One prepare and one issue. An uncertain issue can only observe its own
    // pre-dispatch token; it cannot repeat or adopt a task by ID/status.
    return Object.freeze({requestId: request.requestId, workspaceId,
      async start() {
        if (phase !== "prepared") throw fail();
        phase = "issuing"; pending++;
        let dispatched = false;
        try {
          const reply = await send("/tasks/start", issue, () => {
            if (dispatched) throw fail();
            dispatched = true;
          }); current();
          if (!dispatched) throw fail();
          const value = mapStartTaskResponse(reply); identity(value, true, true); current();
          phase = "accepted";
          return {kind: "accepted" as const, value};
        } catch {
          phase = dispatched ? "unconfirmed" : "not-dispatched";
          neverDispatched = !dispatched;
          return {kind: phase};
        }
        finally {pending--; publish();}
      },
      async read() {
        if (phase !== "accepted") throw fail();
        pending++;
        try {
          const reply = await send(endpoint + "read", {...binding, release: false}); current();
          const value = mapTaskStatusResponse(reply); identity(value, true, true); current();
          if (["succeeded", "failed", "cancelled"].includes(value.status)) terminalObserved = true;
          await releaseCompletion(); current(); return value;
        } catch {throw fail();} finally {pending--; publish();}
      },
      async cancel() {
        if (phase !== "accepted" && phase !== "unconfirmed") throw fail();
        pending++;
        try {
          const reply = await send(endpoint + "cancel", {...binding, release: false}); current();
          const value = mapCancelTaskResponse(reply); identity(value, false, false); current(); return value;
        } catch {throw fail();} finally {pending--; publish();}
      },
      isSettled: () => settled,
      refreshSettlement() {
        if (settled) return Promise.resolve(true);
        if (refreshFlight) return refreshFlight;
        if (phase === "prepared") return Promise.reject(fail());
        pending++;
        // Reserve before any process/token/transport callback can reenter.
        refreshFlight = Promise.resolve().then(async () => {
          try {
            const raw = await send(endpoint + "completion", {...binding, release: false}); current();
            const proof = completion(raw); current();
            if (!proof.settled) return false;
            nativeSettled = true;
            completionReleased = proof.released;
            await releaseCompletion();
            return true;
          } catch {throw fail();}
          finally {pending--; refreshFlight = undefined; publish();}
        });
        return refreshFlight;
      },
    });
  }});
}

/** Fixed factories only. The shared lifetime/purpose selector is not exported. */
export function createOriginalConversationTaskSession(runtime: Readonly<{runtimeId: string; workerStartedAt: string}>,
  current: () => void, transport: Transport): OriginalConversationTaskSession {
  return createOriginalSession(runtime, current, transport, "conversation", captureOriginalConversationTaskRequest, captureConversationData);
}
export interface CapturedOriginalContextTask extends CapturedOriginalConversationTask {}
export interface OriginalContextTaskSession {
  prepare(request: StartPythonRuntimeTaskRequest): CapturedOriginalContextTask;
}
export function createOriginalContextTaskSession(runtime: Readonly<{runtimeId: string; workerStartedAt: string}>,
  current: () => void, transport: Transport): OriginalContextTaskSession {
  return createOriginalSession(runtime, current, transport, "context", captureOriginalContextTaskRequest, captureContextData);
}
