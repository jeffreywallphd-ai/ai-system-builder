import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {isHeadlessHostIncarnationId} from "../../../contracts/headless";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import type {HeadlessAutomationOwner, DurableAutomationAdmissionPort, DurableAutomationLease,
  HeadlessAutomationCallOutcome} from "../../../application/ports/headless-automation";
import type {HeadlessToolBrokerPort, HeadlessToolCallOutcome, HeadlessToolCallContext} from "../../../application/ports/headless-tools";
import type {FrontierAssistantToolInvocationPort} from "../../../application/ports/frontier-assistant";
import {originalModelMethod, originalModelPositive} from "../../../application/use-cases/model/original-model-task-support";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";
import {HEADLESS_TOOL_INPUT_BYTES, HEADLESS_TOOL_RESULT_BYTES} from "../../../adapters/transport/headless-mcp/headlessToolCatalogLimits";

const refused = Object.freeze({kind: "not-dispatched", code: "headless.unavailable"} as const);
const busy = Object.freeze({kind: "not-dispatched", code: "headless.busy"} as const);
const unknown = Object.freeze({kind: "unconfirmed", code: "headless.unavailable"} as const);
const unavailable = () => new Error("Original chat ownership is unavailable.");
const ownerKeys = ["hostIncarnationId", "organizationId", "workspaceId", "principalId", "registeredClientId", "automationId"] as const;
const requiredOptionKeys = ["owner", "broker", "tools", "admission", "isCurrent"] as const;
const optionKeys = [...requiredOptionKeys, "retainClosedOriginal"] as const;
const id = (value: unknown) => typeof value === "string" && value.length > 0 && value.length <= 512 &&
  value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);

function copiedOutcome(raw: unknown): HeadlessToolCallOutcome | undefined {
  const fields = readStrictPassiveRecord(raw, ["kind", "resultJson", "isError", "code"]);
  if (fields.kind === "reply" && Object.keys(fields).length === 3 && typeof fields.resultJson === "string" &&
      Buffer.byteLength(fields.resultJson, "utf8") <= HEADLESS_TOOL_RESULT_BYTES && typeof fields.isError === "boolean")
    return Object.freeze({kind: "reply", resultJson: fields.resultJson, isError: fields.isError});
  if (fields.kind === "not-dispatched" && Object.keys(fields).length === 2 &&
      (fields.code === "headless.unavailable" || fields.code === "headless.invalid-request" || fields.code === "headless.busy"))
    return Object.freeze({kind: "not-dispatched", code: fields.code});
  if (fields.kind === "unconfirmed" && Object.keys(fields).length === 2 && fields.code === "headless.unavailable") return unknown;
}

function observe<T>(pending: unknown): Promise<Readonly<{value: T}>> | undefined {
  // Never return unvalidated fulfilled data through another Promise resolution:
  // an already fulfilled record may have acquired an active own then property.
  const observed = observeOriginalHeadlessPromise(pending, value => Object.freeze({value}), () => {throw unavailable();});
  if (!observed) return;
  if (Object.getOwnPropertyDescriptor(pending, "then")) {
    void Promise.prototype.then.call(observed, undefined, () => {}); return;
  }
  return observed as Promise<Readonly<{value: T}>>;
}

/** Private original capability, never a request, permission or retry token. */
export interface OriginalHeadlessAutomationClient extends HeadlessToolBrokerPort {
  /** Only this client's original custody, never aggregate host readiness. */
  observeOriginalSettlement(): Promise<boolean>;
  stop(): void;
}

/** Inert owner binding. The host supplies trusted lineage and the same existing
 * broker/source/admission; model data cannot choose a port or create an owner.
 * This owns calls, not business permission, task discovery or cancellation. */
export function composeHeadlessAutomationClient(options: {
  readonly owner: HeadlessAutomationOwner;
  readonly broker: HeadlessToolBrokerPort;
  readonly tools: FrontierAssistantToolInvocationPort;
  readonly admission: DurableAutomationAdmissionPort;
  readonly isCurrent: () => boolean;
  /** Private host handoff only. No permission or native completion evidence. */
  readonly retainClosedOriginal?: (original: OriginalHeadlessAutomationClient) => boolean;
}): OriginalHeadlessAutomationClient {
  if (types.isProxy(options)) throw unavailable();
  const captured = readStrictPassiveRecord(options, optionKeys);
  if (!requiredOptionKeys.every(key => Object.prototype.hasOwnProperty.call(captured, key))) throw unavailable();
  const retainClosed = Object.prototype.hasOwnProperty.call(captured, "retainClosedOriginal")
    ? originalModelMethod(options, "retainClosedOriginal", unavailable) : undefined;
  if (Object.prototype.hasOwnProperty.call(captured, "retainClosedOriginal") && !retainClosed) throw unavailable();
  const {owner, broker, tools, admission} = options;
  const fields = readStrictPassiveRecord(owner, [...ownerKeys, "isCurrent"]);
  if (Object.keys(fields).length !== ownerKeys.length + 1 || !isHeadlessHostIncarnationId(fields.hostIncarnationId) ||
      !isOrganizationId(fields.organizationId) || !isWorkspaceId(fields.workspaceId) ||
      ![fields.principalId, fields.registeredClientId, fields.automationId].every(id)) throw unavailable();
  const current = originalModelMethod(owner, "isCurrent", unavailable), hostCurrent = originalModelMethod(options, "isCurrent", unavailable),
    acquire = originalModelMethod(admission, "acquire", unavailable), prepare = originalModelMethod(tools, "prepare", unavailable),
    list = originalModelMethod(broker, "listTools", unavailable), describe = originalModelMethod(broker, "describe", unavailable);
  if (!current || !hostCurrent || !acquire || !prepare || !list || !describe) throw unavailable();
  const identity = Object.freeze(Object.fromEntries(ownerKeys.map(key => [key, fields[key]]))) as unknown as Omit<HeadlessAutomationOwner, "isCurrent">;
  const fixed = () => {
    try {
      const latest = readStrictPassiveRecord(options, optionKeys), actor = readStrictPassiveRecord(owner, [...ownerKeys, "isCurrent"]);
      return Object.keys(latest).length === Object.keys(captured).length && optionKeys.every(key => latest[key] === captured[key]) &&
        Object.keys(actor).length === ownerKeys.length + 1 && actor.isCurrent === current && ownerKeys.every(key => actor[key] === identity[key]) &&
        originalModelMethod(admission, "acquire", unavailable) === acquire && originalModelMethod(tools, "prepare", unavailable) === prepare &&
        originalModelMethod(broker, "listTools", unavailable) === list && originalModelMethod(broker, "describe", unavailable) === describe;
    } catch {return false;}
  };
  let accepting = true, calling = false, lost = false, retained = false;
  let held: {readonly original: DurableAutomationLease; readonly call: Function; readonly retire: Function;
    readonly controlTask: DurableAutomationLease["controlTask"]} | undefined;
  let retirement: Promise<boolean> | undefined;
  const ownerLive = () => !lost && fixed() &&
    originalModelPositive(() => Reflect.apply(hostCurrent, options, [])) && originalModelPositive(() => Reflect.apply(current, owner, [])) && fixed();
  const live = () => accepting && ownerLive();
  const heldCurrent = (original: NonNullable<typeof held>) => held === original &&
    originalModelMethod(original.original, "call", unavailable) === original.call &&
    originalModelMethod(original.original, "retire", unavailable) === original.retire &&
    originalModelMethod(original.original, "controlTask", unavailable) === original.controlTask;
  const retireOriginal = async (fromOriginalCall = false): Promise<boolean> => {
    if ((calling && !fromOriginalCall) || lost || !held) return (!calling || fromOriginalCall) && !lost && !held;
    // A concurrent or reentrant observation cannot join a callback that might
    // itself be awaiting that observer. The original attempt remains owned.
    if (retirement) return false;
    const captured = held;
    retirement = Promise.resolve().then(async () => {
      try {
        if (!heldCurrent(captured)) {lost = true; return false;}
        const pending = observe<unknown>(Reflect.apply(captured.retire, captured.original, []));
        if (!pending) {lost = true; return false;}
        const result = (await pending).value;
        if (!heldCurrent(captured)) {lost = true; return false;}
        if (result === "retired") {held = undefined; return true;}
        if (result !== "denied" && result !== "unconfirmed") lost = true;
        return false;
      } catch {lost = true; return false;}
    });
    try {return await retirement;} finally {retirement = undefined;}
  };
  const client: OriginalHeadlessAutomationClient = {
    listTools() {try {return live() ? Reflect.apply(list, broker, []) : undefined;} catch {return;}},
    describe(selection) {try {return live() ? Reflect.apply(describe, broker, [selection]) : undefined;} catch {return;}},
    async call(request, control: HeadlessToolCallContext): Promise<HeadlessToolCallOutcome> {
      if (calling || retirement || lost || !held && !accepting) return refused;
      calling = true;
      let acquisitionEntered = false;
      const originalControl = held;
      try {
        const input = readStrictPassiveRecord(request, ["name", "argumentsJson"]);
        if (Object.keys(input).length !== 2 || typeof input.name !== "string" || typeof input.argumentsJson !== "string" ||
            input.argumentsJson.length > HEADLESS_TOOL_INPUT_BYTES || Buffer.byteLength(input.argumentsJson, "utf8") > HEADLESS_TOOL_INPUT_BYTES) return refused;
        const copied = Object.freeze({name: input.name, argumentsJson: input.argumentsJson});
        let target: unknown;
        try {target = JSON.parse(copied.argumentsJson);} catch {return {kind: "not-dispatched", code: "headless.invalid-request"};}
        if (target && typeof target === "object" && !Array.isArray(target)) {
          const scope = target as Record<string, unknown>;
          if ((Object.prototype.hasOwnProperty.call(scope, "hostIncarnationId") && scope.hostIncarnationId !== identity.hostIncarnationId) ||
              (Object.prototype.hasOwnProperty.call(scope, "workspaceId") && scope.workspaceId !== identity.workspaceId)) return refused;
        }
        const caller = readStrictPassiveRecord(control, ["signal", "isCurrent"]);
        const signal = caller.signal as AbortSignal, callerCurrent = originalModelMethod(control, "isCurrent", unavailable),
          aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")?.get;
        if (Object.keys(caller).length !== 2 || !callerCurrent || !aborted) return refused;
        const sameCaller = () => {
          const latest = readStrictPassiveRecord(control, ["signal", "isCurrent"]);
          return Object.keys(latest).length === 2 && latest.signal === signal && latest.isCurrent === callerCurrent;
        };
        const active = () => {
          try {
            const current = () => originalControl ? ownerLive() && heldCurrent(originalControl) : live();
            return current() && sameCaller() && Reflect.apply(aborted, signal, []) === false &&
              originalModelPositive(() => Reflect.apply(callerCurrent, control, [])) && sameCaller() && current() &&
              sameCaller() && Reflect.apply(aborted, signal, []) === false;
          } catch {return false;}
        };
        if (!active()) return refused;
        if (originalControl) {
          // Only the acknowledged lease can select its original task. No new
          // preparation, issuance, provider call or admission occurs here.
          if (!originalControl.controlTask) return refused;
          const observed = observe<HeadlessAutomationCallOutcome<unknown>>(Reflect.apply(originalControl.controlTask,
            originalControl.original, [copied, Object.freeze({signal, isCurrent: active})]));
          if (!observed) {lost = true; return unknown;}
          const result = readStrictPassiveRecord((await observed).value, ["kind", "value"]);
          if (!heldCurrent(originalControl)) {lost = true; return unknown;}
          if (result.kind === "not-dispatched" && Object.keys(result).length === 1) return active() ? refused : unknown;
          if (result.kind === "unconfirmed" && Object.keys(result).length === 1) return unknown;
          if (result.kind !== "settled" || Object.keys(result).length !== 2) {lost = true; return unknown;}
          const value = copiedOutcome(result.value);
          if (!value) {lost = true; return unknown;}
          // Control foreground completion is not original job retirement.
          // Keep the old protocol closed even when this status can be shown.
          return active() ? value : unknown;
        }
        const invocation = Reflect.apply(prepare, tools, [copied, Object.freeze({signal, isCurrent: active})]);
        if (!invocation || !active()) return refused;
        acquisitionEntered = true;
        const pending = observe<Awaited<ReturnType<DurableAutomationAdmissionPort["acquire"]>>>(
          Reflect.apply(acquire, admission, [Object.freeze({...identity, isCurrent: active})]));
        if (!pending) {lost = true; return unknown;}
        const result = readStrictPassiveRecord((await pending).value, ["kind", "lease"]);
        if (result.kind !== "admitted") {
          if (Object.keys(result).length !== 1 || !["busy", "unavailable"].includes(result.kind as string)) {lost = true; return unknown;}
          // Only this exact acknowledged admission can supply a busy fact.
          // Withdrawal, malformed/unknown state and local reentry stay opaque.
          return result.kind === "busy" && active() ? busy : refused;
        }
        if (Object.keys(result).length !== 2) {lost = true; return unknown;}
        const original = result.lease as DurableAutomationLease,
          call = originalModelMethod(original, "call", unavailable), retire = originalModelMethod(original, "retire", unavailable),
          controlTask = originalModelMethod(original, "controlTask", unavailable);
        if (!call || !retire) {lost = true; return unknown;}
        held = Object.freeze({original, call, retire, controlTask});
        if (!active()) {
          // This acknowledged reservation has not been handed to the source.
          return await retireOriginal(true) ? refused : unknown;
        }
        const outcome = observe<HeadlessAutomationCallOutcome<HeadlessToolCallOutcome>>(
          Reflect.apply(call, original, [invocation, signal]));
        if (!outcome) {lost = true; accepting = false; return unknown;}
        const called = readStrictPassiveRecord((await outcome).value, ["kind", "value"]);
        if (Object.keys(called).length !== (called.kind === "settled" ? 2 : 1)) {accepting = false; return unknown;}
        if (called.kind !== "settled" && called.kind !== "not-dispatched") {accepting = false; return unknown;}
        let value: HeadlessToolCallOutcome | undefined;
        if (called.kind === "settled") {
          value = copiedOutcome(called.value);
          if (!value) {accepting = false; return unknown;}
        }
        if (!await retireOriginal(true)) {accepting = false; return unknown;}
        if (!active()) {accepting = false; return unknown;}
        if (called.kind === "not-dispatched") return refused;
        if (value!.kind === "unconfirmed") accepting = false;
        return value!;
      } catch {if (originalControl) {lost = true; return unknown;}
        if (acquisitionEntered) {lost = !held; accepting = false; return unknown;} return refused;}
      finally {
        // Retain the actual original client only after its entire asynchronous
        // call/retirement frame has closed. Keep the calling fence through the
        // synchronous handoff so a callback cannot observe/reenter early.
        if (held && retainClosed) {
          accepting = false;
          if (!retained) {
            retained = true;
            try {
              if (originalModelMethod(options, "retainClosedOriginal", unavailable) !== retainClosed ||
                  !originalModelPositive(() => Reflect.apply(retainClosed, options, [client])) ||
                  originalModelMethod(options, "retainClosedOriginal", unavailable) !== retainClosed) lost = true;
            } catch {lost = true;}
          }
        }
        calling = false;
      }
    },
    observeOriginalSettlement: () => retireOriginal(),
    stop() {accepting = false;},
  };
  return Object.freeze(client);
}
