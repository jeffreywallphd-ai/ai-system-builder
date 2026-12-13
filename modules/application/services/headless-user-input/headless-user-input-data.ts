import {types} from "node:util";
import {copyBoundedPassiveData} from "../../../contracts/shared";

/** Preserve the original Node ingress fence before a browser-neutral copier
 * can reflect on nested proxies. No accessors or user-controlled conversion. */
export function copyOriginalHeadlessUserInputData(raw: unknown): unknown {
  const invalid = (): never => {throw new Error("The original question data is unavailable.");};
  let nodes = 0;
  const ancestors = new Set<object>();
  function inspect(value: unknown, depth: number): void {
    if (++nodes > 4096 || depth > 12 || types.isProxy(value)) return invalid();
    if (!value || typeof value !== "object") return;
    if (ancestors.has(value)) return invalid();
    ancestors.add(value);
    try {
      const array = Array.isArray(value), prototype = Object.getPrototypeOf(value);
      if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) return invalid();
      const keys = Reflect.ownKeys(value);
      if (keys.length > (array ? 1025 : 128)) return invalid();
      for (const key of keys) {
        const field = Object.getOwnPropertyDescriptor(value, key);
        if (!field || !("value" in field)) return invalid();
        inspect(field.value, depth + 1);
      }
    } finally {ancestors.delete(value);}
  }
  inspect(raw, 0);
  return copyBoundedPassiveData(raw);
}
