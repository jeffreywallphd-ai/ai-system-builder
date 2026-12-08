import {types} from "node:util";

const OriginalPromise = Promise, originalThen = Promise.prototype.then;
const originalSpecies = Object.getOwnPropertyDescriptor(OriginalPromise, Symbol.species);

/** Private original return only. Do not invoke caller constructors or then hooks. */
export function isOriginalNativePromise(value: unknown): value is Promise<unknown> {
  try {
    if (!value || types.isProxy(value) || !types.isPromise(value) || Object.getPrototypeOf(value) !== OriginalPromise.prototype) return false;
    const own = Object.getOwnPropertyDescriptor(value, "constructor"), inherited = Object.getOwnPropertyDescriptor(OriginalPromise.prototype, "constructor"),
      species = Object.getOwnPropertyDescriptor(OriginalPromise, Symbol.species);
    return !(own && (!("value" in own) || own.value !== undefined && own.value !== OriginalPromise) ||
      !inherited || !("value" in inherited) || inherited.value !== OriginalPromise || !species ||
      species.get !== originalSpecies?.get || species.set !== originalSpecies?.set || species.value !== originalSpecies?.value);
  } catch {return false;}
}

/** Attach only fixed private consumers. Validation failure supplies no witness. */
export function observeOriginalHeadlessPromise(value: unknown, fulfilled: (value: unknown) => unknown,
  rejected: (error: unknown) => unknown): Promise<unknown> | undefined {
  try {
    if (!isOriginalNativePromise(value)) return;
    return Reflect.apply(originalThen, value, [fulfilled, rejected]);
  } catch {return;}
}
