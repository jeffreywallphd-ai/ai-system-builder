import {types} from "node:util";

function fail(): never {throw new Error("Private Asset data is unavailable.");}

/** Original saved-view capture. Original record/source codecs own their limits;
 * complete app contents must not use the small connector planning-copy policy. */
export function capturePrivateAssetViewData(value: unknown): unknown {
  const ancestors = new Set<object>();
  const visit = (item: unknown): void => {
    if (types.isProxy(item)) fail();
    if (typeof item === "string") return;
    if (item === null || item === undefined || typeof item === "boolean") return;
    if (typeof item === "number") {if (!Number.isFinite(item)) fail(); return;}
    if (typeof item !== "object") fail();
    const array = Array.isArray(item), proto = Object.getPrototypeOf(item);
    if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) fail();
    if (ancestors.has(item)) fail(); ancestors.add(item);
    try {
      for (const key of Reflect.ownKeys(item)) {
        if (typeof key !== "string" || ["__proto__", "prototype", "constructor"].includes(key)) fail();
        const descriptor = Object.getOwnPropertyDescriptor(item, key);
        if (!descriptor || !("value" in descriptor) || !descriptor.enumerable && !(array && key === "length")) fail();
        visit(descriptor.value);
      }
    } finally {ancestors.delete(item);}
  };
  visit(value); return structuredClone(value);
}

/** Capture the original receiver and selected method; replacement denies. */
export function capturePrivateAssetViewMethod(receiver: unknown, key: string) {
  const lookup = () => {
    let owner = receiver, depth = 0;
    while (owner && typeof owner === "object" && owner !== Object.prototype && ++depth < 8) {
      if (types.isProxy(owner)) fail();
      const descriptor = Object.getOwnPropertyDescriptor(owner, key);
      if (descriptor) {
        if (!("value" in descriptor) || typeof descriptor.value !== "function" || types.isProxy(descriptor.value)) fail();
        return descriptor.value as (...args: unknown[]) => unknown;
      }
      owner = Object.getPrototypeOf(owner);
    }
    return fail();
  };
  const fn = lookup();
  return {same: () => lookup() === fn, call: (...args: unknown[]) => Reflect.apply(fn, receiver, args)};
}

export function freezePrivateAssetViewData(value: unknown): void {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freezePrivateAssetViewData(child);
    Object.freeze(value);
  }
}
