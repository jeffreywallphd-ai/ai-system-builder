import {types} from "node:util";

const OriginalPromise = Promise, originalThen = Promise.prototype.then;
const originalSpecies = Object.getOwnPropertyDescriptor(OriginalPromise, Symbol.species);

/** Observe a known original result without assimilating caller-owned hooks.
 * Fulfillment stays boxed; callers must validate before returning its value. */
export function observeOriginalComfyUiReturn(value: unknown): Promise<{ok: boolean; value?: unknown}> | undefined {
  try {
    if (!value || types.isProxy(value) || !types.isPromise(value) || Object.getPrototypeOf(value) !== OriginalPromise.prototype) return;
    const own = Object.getOwnPropertyDescriptor(value, "constructor"), inherited = Object.getOwnPropertyDescriptor(OriginalPromise.prototype, "constructor"),
      species = Object.getOwnPropertyDescriptor(OriginalPromise, Symbol.species);
    if (own && (!("value" in own) || own.value !== undefined && own.value !== OriginalPromise) ||
        !inherited || !("value" in inherited) || inherited.value !== OriginalPromise || !species ||
        species.get !== originalSpecies?.get || species.set !== originalSpecies?.set || species.value !== originalSpecies?.value) return;
    const observed = new OriginalPromise<{ok: boolean; value?: unknown}>(resolve => {
      Reflect.apply(originalThen, value, [(value: unknown) => resolve({ok: true, value}), () => resolve({ok: false})]);
    });
    if (Object.getOwnPropertyDescriptor(value, "then")) return;
    return observed;
  } catch {return;}
}

export function originalComfyUiMethod(owner: object, key: string): Function | undefined {
  if (!owner || types.isProxy(owner)) throw new Error("Original image runtime ownership is unavailable.");
  for (let at: object | null = owner, depth = 0; at && at !== Object.prototype && depth < 8; at = Object.getPrototypeOf(at), depth++) {
    if (types.isProxy(at)) throw new Error("Original image runtime ownership is unavailable.");
    const descriptor = Object.getOwnPropertyDescriptor(at, key);
    if (!descriptor) continue;
    if (!("value" in descriptor) || typeof descriptor.value !== "function" || types.isProxy(descriptor.value))
      throw new Error("Original image runtime ownership is unavailable.");
    return descriptor.value;
  }
}
