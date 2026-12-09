/** Private Dataset DTO capture; grants no execution or file authority. */
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../contracts/shared";
import {DATASET_PREPARATION_OUTPUT_SHAPE_MAX_BYTES} from "../../contracts/runtime";
import type {PreparedRuntimeDatasetTask} from "../ports/runtime";

export const originalDatasetUnavailable = () => new Error("The original Dataset operation could not be confirmed.");
export function captureOriginalDatasetData<T>(input: T): T {
  let nodes = 0, bytes = 0;
  const ancestors = new Set<object>();
  const charge = (amount: number) => {if ((bytes += amount) > 256 * 1024) throw originalDatasetUnavailable();};
  const visit = (value: unknown, depth: number): unknown => {
    if (++nodes > 4096 || depth > 12) throw originalDatasetUnavailable();
    if (value === undefined || value === null || typeof value === "boolean") {charge(value === false ? 5 : 4); return value;}
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw originalDatasetUnavailable();
      charge(Buffer.byteLength(JSON.stringify(value))); return value;
    }
    if (typeof value === "string") {
      if (Buffer.byteLength(value) > DATASET_PREPARATION_OUTPUT_SHAPE_MAX_BYTES) throw originalDatasetUnavailable();
      charge(Buffer.byteLength(JSON.stringify(value))); return value;
    }
    if (!value || typeof value !== "object" || types.isProxy(value) || ancestors.has(value)) throw originalDatasetUnavailable();
    const array = Array.isArray(value), prototype = Object.getPrototypeOf(value), keys = Reflect.ownKeys(value);
    if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) throw originalDatasetUnavailable();
    ancestors.add(value);
    try {
      if (array) {
        if (value.length > 1024 || keys.length !== value.length + 1) throw originalDatasetUnavailable();
        charge(2 + Math.max(0, value.length - 1));
        const result: unknown[] = [];
        for (let index = 0; index < value.length; index++) {
          const property = Object.getOwnPropertyDescriptor(value, String(index));
          if (!property || !("value" in property) || !property.enumerable) throw originalDatasetUnavailable();
          result.push(visit(property.value, depth + 1));
        }
        return Object.freeze(result);
      }
      if (keys.length > 128) throw originalDatasetUnavailable();
      charge(2 + Math.max(0, keys.length - 1));
      const result: Record<string, unknown> = {};
      for (const key of keys) {
        if (typeof key !== "string" || key.length > 80 || ["__proto__", "constructor", "prototype"].includes(key)) throw originalDatasetUnavailable();
        const property = Object.getOwnPropertyDescriptor(value, key);
        if (!property || !("value" in property) || !property.enumerable) throw originalDatasetUnavailable();
        charge(Buffer.byteLength(JSON.stringify(key)) + 1);
        result[key] = visit(property.value, depth + 1);
      }
      return Object.freeze(result);
    } finally {ancestors.delete(value);}
  };
  return visit(input, 0) as T;
}

export function originalDatasetMethod<T extends object, K extends keyof T>(receiver: T, key: K): T[K] | undefined {
  if (!receiver || types.isProxy(receiver)) throw originalDatasetUnavailable();
  const property = Object.getOwnPropertyDescriptor(receiver, key);
  if (property && (!("value" in property) || property.value !== undefined &&
      (typeof property.value !== "function" || types.isProxy(property.value))) || !property && key in receiver) throw originalDatasetUnavailable();
  return property?.value;
}
export function originalDatasetPositive(operation: () => unknown): boolean {
  try {
    const value = operation();
    if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
    return value === true;
  } catch {return false;}
}
export function captureOriginalDatasetTask(raw: PreparedRuntimeDatasetTask): PreparedRuntimeDatasetTask {
  if (!raw || types.isProxy(raw)) throw originalDatasetUnavailable();
  const fields = readStrictPassiveRecord(raw, ["start", "read", "cancel", "isSettled", "refreshSettlement", "releaseUnused"]);
  if (Object.keys(fields).length !== 6 || Object.values(fields).some(value => typeof value !== "function" || types.isProxy(value))) throw originalDatasetUnavailable();
  const call = (key: string) => Reflect.apply(fields[key] as Function, raw, []);
  return Object.freeze({start: async () => call("start"), read: async () => call("read"), cancel: async () => call("cancel"),
    isSettled: () => originalDatasetPositive(() => call("isSettled")),
    refreshSettlement: async () => await call("refreshSettlement") === true,
    releaseUnused: () => originalDatasetPositive(() => call("releaseUnused"))});
}
