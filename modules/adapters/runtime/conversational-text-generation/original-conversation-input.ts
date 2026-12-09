import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {MAX_ASSISTANT_RESPONSE_LENGTH} from "../../../contracts/conversations";
import type {ConversationTurnInvocationRequest} from "../../../application/ports/conversational-execution";
import {ConversationalInvocationContextValidationService} from "../../../application/services/conversational-execution";

const unavailable = () => new Error("Original conversation input is unavailable.");
const NativePromise = Promise, nativeThen = Promise.prototype.then;
const nativeSpecies = Object.getOwnPropertyDescriptor(NativePromise, Symbol.species);
type Observed = {readonly ok: true; readonly value: unknown} | {readonly ok: false};

/** Fixed native-Promise observation. Never assimilate a caller thenable or
 * execute own then/constructor hooks to obtain a permission Boolean. */
function observe(value: unknown): Promise<Observed> | undefined {
  try {
    if (!value || types.isProxy(value) || !types.isPromise(value) || Object.getPrototypeOf(value) !== NativePromise.prototype) return;
    const own = Object.getOwnPropertyDescriptor(value, "constructor"), inherited = Object.getOwnPropertyDescriptor(NativePromise.prototype, "constructor"),
      species = Object.getOwnPropertyDescriptor(NativePromise, Symbol.species);
    if (own && (!("value" in own) || own.value !== undefined && own.value !== NativePromise) ||
        !inherited || !("value" in inherited) || inherited.value !== NativePromise || !species ||
        species.get !== nativeSpecies?.get || species.set !== nativeSpecies?.set || species.value !== nativeSpecies?.value) return;
    const result = new NativePromise<Observed>(resolve => {
      Reflect.apply(nativeThen, value, [(value: unknown) => resolve({ok: true, value}), () => resolve({ok: false})]);
    });
    if (Object.getOwnPropertyDescriptor(value, "then")) return;
    return result;
  } catch {return;}
}

function fence(raw: unknown): ConversationTurnInvocationRequest["dispatchFence"] {
  if (raw === undefined) return;
  if (types.isProxy(raw)) throw unavailable();
  const fields = readStrictPassiveRecord(raw, ["check", "isCurrent"]), check = fields.check, current = fields.isCurrent;
  if (Object.keys(fields).length !== 2 || typeof check !== "function" || typeof current !== "function" ||
      types.isProxy(check) || types.isProxy(current) || types.isAsyncFunction(current)) throw unavailable();
  const same = () => {try {
    const next = readStrictPassiveRecord(raw, ["check", "isCurrent"]);
    return next.check === check && next.isCurrent === current;
  } catch {return false;}};
  return Object.freeze({async check() {
    if (!same()) return false;
    try {
      const observed = observe(Reflect.apply(check, raw, []));
      if (!observed) return false;
      const result = await observed;
      return result.ok && result.value === true && same();
    } catch {return false;}
  }, isCurrent() {
    if (!same()) return false;
    try {
      const result: unknown = Reflect.apply(current, raw, []);
      if (typeof result !== "boolean") {observe(result); return false;}
      return result && same();
    } catch {return false;}
  }});
}

/** Protected text stays transient, detached and within the existing context
 * validator's profile. This is data capture, never a permission grant. */
export function captureOriginalConversationRequest(raw: ConversationTurnInvocationRequest): ConversationTurnInvocationRequest {
  if (types.isProxy(raw)) throw unavailable();
  const row = readStrictPassiveRecord(raw, ["source", "runtime", "context", "conversationTurnId", "executionRunId", "executionAttemptId", "operationId", "dispatchFence"]);
  let nodes = 0, characters = 0;
  const ancestors = new Set<object>();
  const copy = (value: unknown, depth: number): any => {
    if (++nodes > 4096 || depth > 12) throw unavailable();
    if (value === undefined || value === null || typeof value === "boolean") return value;
    if (typeof value === "number") {if (!Number.isFinite(value)) throw unavailable(); return value;}
    if (typeof value === "string") {
      characters += value.length;
      if (value.length > MAX_ASSISTANT_RESPONSE_LENGTH || characters > 160_000) throw unavailable();
      return value;
    }
    if (!value || typeof value !== "object" || types.isProxy(value) || ancestors.has(value)) throw unavailable();
    const array = Array.isArray(value), prototype = Object.getPrototypeOf(value), keys = Reflect.ownKeys(value);
    if (array ? prototype !== Array.prototype || value.length > 1024 || keys.length !== value.length + 1
      : prototype !== Object.prototype && prototype !== null || keys.length > 128) throw unavailable();
    ancestors.add(value);
    try {
      const result: any = array ? [] : {};
      for (const key of array ? Array.from({length: value.length}, (_, index) => String(index)) : keys) {
        if (typeof key !== "string" || key.length > 80 || ["__proto__", "constructor", "prototype"].includes(key)) throw unavailable();
        const property = Object.getOwnPropertyDescriptor(value, key);
        if (!property || !("value" in property) || !property.enumerable) throw unavailable();
        result[key] = copy(property.value, depth + 1);
      }
      return Object.freeze(result);
    } finally {ancestors.delete(value);}
  };
  const {dispatchFence, ...data} = row;
  const captured = copy(data, 0) as ConversationTurnInvocationRequest;
  if (!new ConversationalInvocationContextValidationService().validate(captured.context,
      {source: captured.source, runtime: captured.runtime}).valid) throw unavailable();
  for (const key of ["conversationTurnId", "executionRunId", "executionAttemptId", "operationId"] as const)
    if (captured[key] !== undefined && (typeof captured[key] !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,239}$/.test(captured[key]!))) throw unavailable();
  const permission = fence(dispatchFence);
  return Object.freeze({...captured, ...(permission ? {dispatchFence: permission} : {})});
}
