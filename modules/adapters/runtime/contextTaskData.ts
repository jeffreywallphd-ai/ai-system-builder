/** Fixed Context-only passive bounds; no execution, permission or completion authority. */
import {types} from "node:util";
import {CONTEXT_GENERATION_LIMITS} from "../../contracts/context-management";

export const CONTEXT_TASK_DATA_BYTES = CONTEXT_GENERATION_LIMITS.maximumPackageEntryBytes;
const fail = () => new Error("The original background operation could not be confirmed.");

/** Context-only passive capture. Its wire budget includes JSON escaping/syntax. */
export function captureContextTaskData<T>(input: T): T {
  let nodes = 0, bytes = 0;
  const ancestors = new Set<object>(), limits = CONTEXT_GENERATION_LIMITS;
  const maximumNodes = limits.maximumChunkCount * (limits.maximumTextFieldCount + 1);
  const charge = (count: number) => {if ((bytes += count) > CONTEXT_TASK_DATA_BYTES) throw fail();};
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

