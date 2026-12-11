import {types} from "node:util";

/** Prove only the identity of specified own data values. This is not a shape,
 * origin, liveness, permission or deep-immutability proof. Validate those
 * separately. A live callback and every mutable child still need fresh checks. */
export function hasFrozenOwnDataValues(owner: unknown, expected: Readonly<Record<string, unknown>>): boolean {
  try {
    if (!owner || typeof owner !== "object" || Array.isArray(owner) || types.isProxy(owner) ||
        !expected || typeof expected !== "object" || types.isProxy(expected) || !Object.isFrozen(owner)) return false;
    const keys = Reflect.ownKeys(expected);
    if (!keys.length || keys.length > 128) return false;
    for (const key of keys) {
      if (typeof key !== "string") return false;
      const wanted = Object.getOwnPropertyDescriptor(expected, key), actual = Object.getOwnPropertyDescriptor(owner, key);
      if (!wanted || !("value" in wanted) || !wanted.enumerable || !actual || !("value" in actual) ||
          !actual.enumerable || actual.writable || actual.configurable || actual.value !== wanted.value) return false;
    }
    return true;
  } catch {return false;}
}
