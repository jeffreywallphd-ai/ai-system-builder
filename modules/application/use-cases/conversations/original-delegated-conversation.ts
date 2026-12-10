/** Private original conversation ownership. No new wire field or permission. */
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {isWorkspaceId} from "../../../contracts/workspace";
import {MAX_USER_MESSAGE_LENGTH, MAX_ASSISTANT_RESPONSE_LENGTH} from "../../../contracts/conversations";
import type {HeadlessAutomationInvocation} from "../../ports/headless-automation";
import type {ConversationTurnInvocationOutcome, OriginalConversationInvocation} from "../../ports/conversational-execution";
import type {OriginalConversationInvocationPreparation} from "../../services/conversational-execution/conversation-turn-invocation-orchestrator.service";
import {captureOriginalModelData, originalModelMethod, originalModelServiceMethod, observeOriginalModelPromise} from "../model/original-model-task-support";
import type {DelegatedConversationTurnFence, SubmitConversationTurnCommand, SubmitConversationTurnResult} from "./submit-conversation-turn.use-case";

const unavailable = () => new Error("Original delegated conversation is unavailable.");
const data = (owner: object, key: string): unknown => {
  if (!owner || types.isProxy(owner)) throw unavailable();
  const field = Object.getOwnPropertyDescriptor(owner, key);
  if (!field || !("value" in field)) throw unavailable();
  return field.value;
};
function outcome(raw: unknown): ConversationTurnInvocationOutcome {
  const fields = readStrictPassiveRecord(captureOriginalModelData(raw), ["status", "code", "assistantResponseText"]);
  const count = Object.keys(fields).length;
  if (fields.status === "completed" && count === 2 && typeof fields.assistantResponseText === "string" &&
      fields.assistantResponseText.length <= MAX_ASSISTANT_RESPONSE_LENGTH)
    return Object.freeze({status: "completed", assistantResponseText: fields.assistantResponseText});
  if (fields.status === "failed" && count === 2 && (fields.code === "internal" || fields.code === "validation" || fields.code === "runtime-error"))
    return Object.freeze({status: "failed", code: fields.code});
  if (count === 1 && (fields.status === "cancelled" || fields.status === "timed-out" || fields.status === "unavailable" ||
      fields.status === "not-ready" || fields.status === "unsupported" || fields.status === "blocked"))
    return Object.freeze({status: fields.status});
  throw unavailable();
}

/** Preparation is inert; only invoke enters the original application owner. */
export function prepareOriginalDelegatedConversation(owner: object, rawCommand: SubmitConversationTurnCommand,
  rawDelegation: DelegatedConversationTurnFence): HeadlessAutomationInvocation<SubmitConversationTurnResult> | undefined {
  try {
    readStrictPassiveRecord(rawCommand, ["workspaceId", "conversationSessionId", "operationId", "text"]);
    let command: SubmitConversationTurnCommand | undefined = captureOriginalModelData(rawCommand);
    if (!isWorkspaceId(command.workspaceId) || ![command.conversationSessionId, command.operationId].every(value =>
      typeof value === "string" && value.length > 0 && value.length <= 200) ||
      typeof command.text !== "string" || command.text.length > MAX_USER_MESSAGE_LENGTH) return;
    const fields = readStrictPassiveRecord(rawDelegation, ["planId", "planRevision", "snapshotRevision", "validate", "isCurrent", "onAdmitted"]);
    const metadata = captureOriginalModelData({planId: fields.planId, planRevision: fields.planRevision, snapshotRevision: fields.snapshotRevision});
    if (!Object.values(metadata).every(value => typeof value === "string" && value.length > 0 && value.length <= 200)) return;
    const callbacks = ["isCurrent", "validate", "onAdmitted"].map(key => ({key,
      method: originalModelMethod(rawDelegation, key as keyof DelegatedConversationTurnFence, unavailable) as Function | undefined}));
    if (!callbacks[0].method || !callbacks[1].method) return;
    const prototype = Object.getPrototypeOf(rawDelegation), dependencies = data(owner, "d") as object;
    const dependencyFields = Object.entries(readStrictPassiveRecord(dependencies, ["sessionRepository", "turnRepository", "messageRepository",
      "assistantResponseRepository", "operationRepository", "delegatedTurnAdmission", "executionRunRepository", "executionAttemptRepository",
      "executionEventRepository", "executionResultRepository", "runtimeReferenceRepository", "approvalRepository", "approvalValidityService",
      "adapterSelectionService", "runtimeGuardService", "orchestrator", "failureClassificationService", "nextId", "now"]));
    const orchestrator = data(dependencies, "orchestrator") as object, configuration = data(orchestrator, "dependencies") as object;
    const configurationFields = Object.entries(readStrictPassiveRecord(configuration, ["approvalValidityService", "adapterSelectionService",
      "runtimeGuardService", "contextPort", "contextValidationService", "invocationPort"]));
    const runtime = data(configuration, "invocationPort") as {prepareOriginalConversationInvocation?: Function};
    const prepare = originalModelMethod(runtime, "prepareOriginalConversationInvocation", unavailable);
    if (!prepare || types.isAsyncFunction(prepare) || !data(dependencies, "delegatedTurnAdmission")) return;
    const execute = originalModelServiceMethod(owner, "executeOriginalDelegatedOwned", unavailable);
    const methods: {receiver: object; key: string; method: Function}[] = [
      {receiver: orchestrator, key: "invoke", method: originalModelServiceMethod(orchestrator, "invoke", unavailable)}];
    // Pin the original service methods without inspecting mutable repository
    // contents or invoking property hooks. Unknown prototype chains refuse.
    for (const [, receiver] of [...dependencyFields, ...configurationFields]) {
      if (!receiver || typeof receiver !== "object") continue;
      if (types.isProxy(receiver)) return;
      let at: object | null = receiver;
      for (let depth = 0; at && at !== Object.prototype && depth < 8; depth++, at = Object.getPrototypeOf(at)) {
        if (types.isProxy(at)) return;
        const keys = Reflect.ownKeys(at); if (keys.length > 128) return;
        for (const key of keys) {
          if (typeof key !== "string" || key === "constructor" || methods.some(value => value.receiver === receiver && value.key === key)) continue;
          const field = Object.getOwnPropertyDescriptor(at, key)!;
          if ("value" in field && typeof field.value === "function")
            methods.push({receiver, key, method: originalModelServiceMethod(receiver, key, unavailable)});
        }
      }
      if (at && at !== Object.prototype) return;
    }
    const current = () => data(owner, "d") === dependencies && data(orchestrator, "dependencies") === configuration &&
      Object.keys(readStrictPassiveRecord(dependencies, ["sessionRepository", "turnRepository", "messageRepository",
        "assistantResponseRepository", "operationRepository", "delegatedTurnAdmission", "executionRunRepository", "executionAttemptRepository",
        "executionEventRepository", "executionResultRepository", "runtimeReferenceRepository", "approvalRepository", "approvalValidityService",
        "adapterSelectionService", "runtimeGuardService", "orchestrator", "failureClassificationService", "nextId", "now"])).length === dependencyFields.length &&
      Object.keys(readStrictPassiveRecord(configuration, ["approvalValidityService", "adapterSelectionService", "runtimeGuardService",
        "contextPort", "contextValidationService", "invocationPort"])).length === configurationFields.length &&
      dependencyFields.every(([key, value]) => data(dependencies, key) === value) &&
      configurationFields.every(([key, value]) => data(configuration, key) === value) &&
      originalModelServiceMethod(owner, "executeOriginalDelegatedOwned", unavailable) === execute &&
      methods.every(value => originalModelServiceMethod(value.receiver, value.key, unavailable) === value.method) &&
      originalModelMethod(runtime, "prepareOriginalConversationInvocation", unavailable) === prepare &&
      Object.getPrototypeOf(rawDelegation) === prototype && callbacks.every(value =>
        originalModelMethod(rawDelegation, value.key as keyof DelegatedConversationTurnFence, unavailable) === value.method);
    if (!current()) return;
    let used = false, closed = false, fault = false, prepared = false, unused = false, confirmed = false, observing = false;
    let child: {receiver: OriginalConversationInvocation; invoke: Function; cache: Function} | undefined;
    const native = async <T>(pending: unknown): Promise<T> => {
      const observed = observeOriginalModelPromise(pending, value => captureOriginalModelData(value), () => {throw unavailable();});
      if (!observed || Object.getOwnPropertyDescriptor(pending, "then")) {
        if (observed) observeOriginalModelPromise(observed, () => undefined, () => undefined);
        throw unavailable();
      }
      return await observed as T;
    };
    const synchronous = () => {
      try {
        if (!current()) throw unavailable();
        const value: unknown = Reflect.apply(callbacks[0].method!, rawDelegation, []);
        if (typeof value === "boolean" && current()) return value;
        observeOriginalModelPromise(value, () => undefined, () => undefined); throw unavailable();
      } catch {fault = true; return false;}
    };
    const asynchronous = async (index: number, args: unknown[]) => {
      try {
        if (!current()) throw unavailable();
        const value = await native<unknown>(Reflect.apply(callbacks[index].method!, rawDelegation, args));
        if (typeof value !== "boolean" || !current()) throw unavailable();
        return value;
      } catch {fault = true; return false;}
    };
    let delegation: DelegatedConversationTurnFence | undefined = Object.freeze({...metadata, isCurrent: synchronous,
      validate: (input: Parameters<DelegatedConversationTurnFence["validate"]>[0]) => asynchronous(1, [input]),
      ...(callbacks[2].method ? {onAdmitted: (input: {turnId: string; runId: string}) => asynchronous(2, [input])} : {})}) as DelegatedConversationTurnFence;
    const registration: OriginalConversationInvocationPreparation = Object.freeze({prepare(request: Parameters<OriginalConversationInvocationPreparation["prepare"]>[0]) {
      if (prepared || closed) {fault = true; throw unavailable();} prepared = true;
      try {
        if (!current()) throw unavailable();
        const raw: unknown = Reflect.apply(prepare, runtime, [request]);
        if (raw === undefined && current()) {unused = true; return;}
        if (!raw || typeof raw !== "object" || types.isProxy(raw) || types.isPromise(raw)) {
          observeOriginalModelPromise(raw, () => undefined, () => undefined); throw unavailable();
        }
        const fields = readStrictPassiveRecord(raw, ["invoke", "isSettled"]);
        const invoke = originalModelMethod(raw as OriginalConversationInvocation, "invoke", unavailable),
          cache = originalModelMethod(raw as OriginalConversationInvocation, "isSettled", unavailable);
        if (Object.keys(fields).length !== 2 || !invoke || !cache || types.isAsyncFunction(cache) || !current()) throw unavailable();
        child = {receiver: raw as OriginalConversationInvocation, invoke, cache};
        let entered = false;
        return Object.freeze({async invoke(): Promise<ConversationTurnInvocationOutcome> {
          if (entered || !current() || originalModelMethod(child!.receiver, "invoke", unavailable) !== invoke ||
              originalModelMethod(child!.receiver, "isSettled", unavailable) !== cache) {fault = true; throw unavailable();}
          entered = true;
          try {return outcome(await native<unknown>(Reflect.apply(invoke, raw, [])));}
          catch {fault = true; throw unavailable();}
        }, isSettled() {
          if (!entered || fault) return false;
          try {
            if (originalModelMethod(raw as OriginalConversationInvocation, "isSettled", unavailable) !== cache) throw unavailable();
            const value: unknown = Reflect.apply(cache, raw, []);
            if (typeof value !== "boolean") {observeOriginalModelPromise(value, () => undefined, () => undefined); throw unavailable();}
            if (originalModelMethod(raw as OriginalConversationInvocation, "isSettled", unavailable) !== cache) throw unavailable();
            return value;
          } catch {fault = true; return false;}
        }});
      } catch {fault = true; throw unavailable();}
    }});
    return Object.freeze({async invoke() {
      if (used) throw unavailable(); used = true;
      try {
        if (!current()) {unused = true; throw unavailable();}
        const result = await native<SubmitConversationTurnResult>(Reflect.apply(execute, owner, [command, delegation, registration]));
        return captureOriginalModelData(result);
      } catch (error) {if (!unused) fault = true; throw error;}
      finally {command = undefined; delegation = undefined; closed = true;}
    }, async isSettled() {
      if (confirmed) return true;
      if (!used || !closed || fault) return false;
      if (unused || !prepared) {confirmed = true; return true;}
      if (!child || observing) {fault = true; return false;}
      observing = true;
      try {
        if (originalModelMethod(child.receiver, "isSettled", unavailable) !== child.cache) throw unavailable();
        const value: unknown = Reflect.apply(child.cache, child.receiver, []);
        if (typeof value !== "boolean") {observeOriginalModelPromise(value, () => undefined, () => undefined); throw unavailable();}
        if (originalModelMethod(child.receiver, "isSettled", unavailable) !== child.cache) throw unavailable();
        if (value && !fault) confirmed = true;
        return confirmed;
      } catch {fault = true; return false;}
      finally {observing = false;}
    }});
  } catch {return;}
}
