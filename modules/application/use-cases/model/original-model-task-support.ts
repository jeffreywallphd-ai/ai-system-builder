/** Private fixed Model task support; no serialized purpose or authority. */
import {types} from "node:util";
import {copyBoundedPassiveData, readStrictPassiveRecord} from "../../../contracts/shared";
import type {PreparedRuntimeValidationTask, PreparedRuntimeModelDownloadTask, PreparedRuntimeOrdinaryTrainingTask} from "../../ports/runtime";
const unavailable = () => new Error("The original Model operation could not be confirmed.");
const NativeModelPromise = Promise, nativeModelThen = Promise.prototype.then;
const nativeModelSpecies = Object.getOwnPropertyDescriptor(NativeModelPromise, Symbol.species);
/** Observe a private original return without invoking caller then/constructor hooks. */
export function observeOriginalModelPromise(value: unknown, fulfilled: (value: unknown) => unknown,
  rejected: (error: unknown) => unknown): Promise<unknown> | undefined {
  try {
    if (!value || types.isProxy(value) || !types.isPromise(value) || Object.getPrototypeOf(value) !== NativeModelPromise.prototype) return;
    const own = Object.getOwnPropertyDescriptor(value, "constructor"),
      inherited = Object.getOwnPropertyDescriptor(NativeModelPromise.prototype, "constructor"),
      species = Object.getOwnPropertyDescriptor(NativeModelPromise, Symbol.species);
    if (own && (!("value" in own) || own.value !== undefined && own.value !== NativeModelPromise) ||
        !inherited || !("value" in inherited) || inherited.value !== NativeModelPromise || !species ||
        species.get !== nativeModelSpecies?.get || species.set !== nativeModelSpecies?.set || species.value !== nativeModelSpecies?.value) return;
    return Reflect.apply(nativeModelThen, value, [fulfilled, rejected]);
  } catch {return;}
}
export const originalModelPositive = (operation: () => unknown) => {
  try {
    const result = operation();
    if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
    return result === true;
  } catch {return false;}
};
export function captureOriginalModelData<T>(input: T, failure: () => Error = unavailable): T {
  let nodes = 0;
  const inspect = (value: unknown, depth: number) => {
    if (++nodes > 4096 || depth > 12) throw failure();
    if (!value || typeof value !== "object") return;
    if (types.isProxy(value)) throw failure();
    const prototype = Object.getPrototypeOf(value);
    if (Array.isArray(value) ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) throw failure();
    const keys = Reflect.ownKeys(value);
    if (keys.length > (Array.isArray(value) ? 1025 : 128)) throw failure();
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !("value" in descriptor)) throw failure();
      inspect(descriptor.value, depth + 1);
    }
  };
  const freeze = (value: any): any => {if (value && typeof value === "object") {Object.values(value).forEach(freeze); Object.freeze(value);} return value;};
  inspect(input, 0); return freeze(copyBoundedPassiveData(input)) as T;
}
export function originalModelMethod<T extends object, K extends keyof T>(receiver: T, key: K, failure: () => Error = unavailable): T[K] | undefined {
  if (!receiver || types.isProxy(receiver)) throw failure();
  const property = Object.getOwnPropertyDescriptor(receiver, key);
  if (property && (!("value" in property) || property.value !== undefined && (typeof property.value !== "function" || types.isProxy(property.value))) ||
      !property && key in receiver) throw failure();
  return property?.value;
}
export function originalModelServiceMethod(receiver: object, key: string, failure: () => Error = unavailable): Function {
  let selected: object | null = receiver;
  for (let depth = 0; selected && depth < 3; depth++) {
    if (types.isProxy(selected)) throw failure();
    const property = Object.getOwnPropertyDescriptor(selected, key);
    if (property) {
      if (!("value" in property) || typeof property.value !== "function" || types.isProxy(property.value)) throw failure();
      return property.value;
    }
    selected = Object.getPrototypeOf(selected);
  }
  throw failure();
}

function captureTask(raw: PreparedRuntimeValidationTask | PreparedRuntimeModelDownloadTask | PreparedRuntimeOrdinaryTrainingTask, download: boolean, failure: () => Error) {
  if (!raw || types.isProxy(raw)) throw failure();
  const fields = readStrictPassiveRecord(raw, ["start", "read", "cancel", "isSettled", "refreshSettlement", "releaseUnused", ...(download ? ["readCompleted"] : [])]);
  if (Object.keys(fields).length !== (download ? 7 : 6) || Object.values(fields).some(fn => typeof fn !== "function" || types.isProxy(fn))) throw failure();
  const call = (key: string) => Reflect.apply(fields[key] as Function, raw, []);
  return Object.freeze({start: async () => call("start"), read: async () => call("read"), cancel: async () => call("cancel"),
    isSettled: () => originalModelPositive(() => call("isSettled")), refreshSettlement: async () => await call("refreshSettlement") === true,
    releaseUnused: () => originalModelPositive(() => call("releaseUnused")),
    ...(download ? {readCompleted: async () => call("readCompleted")} : {})});
}
export function captureOriginalModelValidationTask(raw: PreparedRuntimeValidationTask, failure: () => Error = unavailable): PreparedRuntimeValidationTask {
  return captureTask(raw, false, failure);
}
export function captureOriginalModelDownloadTask(raw: PreparedRuntimeModelDownloadTask, failure: () => Error = unavailable): PreparedRuntimeModelDownloadTask {
  // The private fixed producer always includes the seventh original receiver.
  return captureTask(raw, true, failure) as PreparedRuntimeModelDownloadTask;
}
export function captureOriginalModelOrdinaryTrainingTask(raw: PreparedRuntimeOrdinaryTrainingTask, failure: () => Error = unavailable): PreparedRuntimeOrdinaryTrainingTask {
  return captureTask(raw, false, failure);
}
