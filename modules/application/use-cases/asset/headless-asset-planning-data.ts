import {types} from "node:util";
import {copyBoundedPassiveData} from "../../../contracts/shared";

function invalid(): never {throw new Error("Asset preview is unavailable.");}
/** Original Asset Node ingress. Portable reflection never receives a Proxy. */
export function copyHeadlessAssetPlanningData(input: unknown): unknown {
  let count = 0; const ancestors = new Set<object>();
  const visit = (value: unknown, depth: number): void => {
    if (++count > 4096 || depth > 12 || types.isProxy(value)) invalid();
    if (value === null || typeof value !== "object") return;
    const array = Array.isArray(value), proto = Object.getPrototypeOf(value);
    if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) invalid();
    if (ancestors.has(value)) invalid(); ancestors.add(value);
    try {
      const keys = Reflect.ownKeys(value); if (keys.length > (array ? 1025 : 128)) invalid();
      for (const key of keys) {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor || !("value" in descriptor) || (!descriptor.enumerable && !(array && key === "length"))) invalid();
        visit(descriptor.value, depth + 1);
      }
    } finally {ancestors.delete(value);}
  };
  visit(input, 0); return copyBoundedPassiveData(input);
}
/** Capture the original method and receiver before permission continuations. */
export function captureHeadlessAssetPlanningMethod<T extends (...args: any[]) => any>(owner: unknown, key: string): T | undefined {
  const receiver = owner; let depth = 0;
  while (owner && typeof owner === "object" && owner !== Object.prototype && ++depth < 8) {
    if (types.isProxy(owner)) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(owner, key);
    if (descriptor) return "value" in descriptor && typeof descriptor.value === "function" && !types.isProxy(descriptor.value)
      ? ((...args: unknown[]) => Reflect.apply(descriptor.value, receiver, args)) as T : undefined;
    owner = Object.getPrototypeOf(owner);
  }
  return undefined;
}
export function freezeHeadlessAssetPlanningData(value: unknown): void {
  if (value && typeof value === "object") {for (const child of Object.values(value)) freezeHeadlessAssetPlanningData(child); Object.freeze(value);}
}
