/** Private original invocation transport; results and permission stay separate. */
import {randomUUID} from "node:crypto";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../../contracts/shared";
import {MAX_USER_MESSAGE_LENGTH, MAX_ASSISTANT_RESPONSE_LENGTH} from "../../../../contracts/conversations/conversation-message";
import type {StartPythonRuntimeTaskRequest, StartPythonRuntimeTaskResult, PythonRuntimeTaskStatusResult,
  CancelPythonRuntimeTaskResult} from "../../../../contracts/runtime";
import {captureModelSourceRuntime} from "./modelSourceIdentity";
import {mapStartTaskRequest, mapStartTaskResponse, mapTaskStatusResponse, mapCancelTaskResponse} from "../protocol/pythonRuntimeHttpProtocol";

export const ORIGINAL_CONVERSATION_CAPABILITY = "conversation-text-generation.original-completion-v1";
const version = "original-conversation-completion-v1", taskType = "conversation-text-generation";
const fail = () => new Error("The original generation operation could not be confirmed.");

/** Conversation text has its own existing limits; never widen Model metadata. */
function captureConversationData<T>(input: T): T {
  let nodes = 0, bytes = 0;
  const ancestors = new Set<object>();
  const charge = (value: string) => {if ((bytes += Buffer.byteLength(value, "utf8")) > 256 * 1024) throw fail();};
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
  if (request.taskType !== taskType || !/^[A-Za-z0-9._:-]{1,128}$/.test(request.requestId) ||
      typeof request.metadata?.workspaceId !== "string" || !request.metadata.workspaceId.length || request.metadata.workspaceId.length > 128) throw fail();
  return request;
}

export function createOriginalConversationTaskSession(rawRuntime: Readonly<{runtimeId: string; workerStartedAt: string}>,
  current: () => void, transport: Transport): OriginalConversationTaskSession {
  const runtime = captureModelSourceRuntime(rawRuntime);
  let prepared = false;
  return Object.freeze({prepare(raw: StartPythonRuntimeTaskRequest) {
    if (prepared) throw fail();
    const request = captureOriginalConversationTaskRequest(raw);
    const workspaceId = request.metadata!.workspaceId as string;
    prepared = true;
    current();
    const selection = Object.freeze({version, token: randomUUID(), ...runtime});
    const issue = captureConversationData({...request, originalCompletion: selection});
    const binding = Object.freeze({...selection, requestId: request.requestId, workspaceId});
    const endpoint = "/tasks/" + request.requestId + "/conversation/";
    let phase: "prepared" | "issuing" | "accepted" | "unconfirmed" | "not-dispatched" = "prepared";
    let pending = 0, nativeSettled = false, neverDispatched = false, settled = false, refreshFlight: Promise<boolean> | undefined;
    let terminalObserved = false, completionReleased = false, releaseFlight: Promise<void> | undefined;
    const publish = () => {if ((nativeSettled || neverDispatched) && pending === 0 && phase !== "prepared" && phase !== "issuing") settled = true;};
    const send = async (path: string, body: unknown, onDispatch?: () => void) => {
      current(); const reply = await transport(path, body, onDispatch); current();
      if (!reply.ok) throw fail();
      return captureConversationData(reply.payload);
    };
    const identity = (value: {requestId: string; taskType?: string; metadata?: Record<string, unknown>}, withTask: boolean, withWorkspace: boolean) => {
      if (value.requestId !== request.requestId || withTask && value.taskType !== taskType ||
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
