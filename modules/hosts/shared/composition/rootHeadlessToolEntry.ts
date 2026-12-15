import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {originalModelPositive} from "../../../application/use-cases/model/original-model-task-support";
import type {HeadlessCatalogForward} from "../../../adapters/transport/headless-mcp/headlessCatalogForwarding";

export interface RootHeadlessToolEntryOptions {
  readonly forward: HeadlessCatalogForward;
  readonly isCurrent: () => boolean;
}
export interface RootHeadlessToolContext {
  readonly forward: HeadlessCatalogForward;
  readonly requestReview: () => Promise<never>;
  /** Cached entry fact for this exact run, never a completion observation. */
  readonly didEnterForward: () => boolean;
}
export type RootHeadlessToolEntryResult<T> = {readonly entered: false} | {readonly entered: true; readonly value: T};
export interface RootHeadlessToolEntry {
  isCurrent(): boolean;
  run<T>(action: () => T): RootHeadlessToolEntryResult<T>;
}
const unavailable = () => Error("The original Root tool entry is unavailable.");
const denied = Object.freeze({ok: false, code: "headless.forbidden"} as const);
const notEntered = Object.freeze({entered: false} as const);

/** Private context routing only. This grants no role, approval, publication or
 * native/IO completion. The original caller owns admission, actual operations,
 * reply validation and fresh business policy. Construction invokes no callback.
 * Preserve original returned values/Promises; never treat routing as settlement. */
export function createRootHeadlessToolEntry(dependencies: {
  readonly isHostCurrent: () => boolean;
  readonly enter: <T>(context: RootHeadlessToolContext, action: () => T) => T;
}, options: RootHeadlessToolEntryOptions): RootHeadlessToolEntry | undefined {
  try {
    const capture = (owner: object, keys: readonly string[]) => {
      if (!owner || types.isProxy(owner)) throw unavailable();
      const prototype = Object.getPrototypeOf(owner);
      if (prototype !== Object.prototype && prototype !== null) throw unavailable();
      const fields = readStrictPassiveRecord(owner, keys);
      if (Object.keys(fields).length !== keys.length || keys.some(key => typeof fields[key] !== "function" || types.isProxy(fields[key]))) throw unavailable();
      return {fields, prototype};
    };
    const hostKeys = ["isHostCurrent", "enter"], rootKeys = ["forward", "isCurrent"],
      host = capture(dependencies, hostKeys), root = capture(options, rootKeys);
    const same = (owner: object, snapshot: ReturnType<typeof capture>, keys: readonly string[]) => {
      if (types.isProxy(owner) || Object.getPrototypeOf(owner) !== snapshot.prototype) return false;
      const fields = readStrictPassiveRecord(owner, keys);
      return Object.keys(fields).length === keys.length && keys.every(key => fields[key] === snapshot.fields[key]);
    };
    const fixed = () => same(dependencies, host, hostKeys) && same(options, root, rootKeys);
    let entering = false, checking = false;
    const current = () => {
      if (checking) return false;
      checking = true;
      try {return fixed() && originalModelPositive(() => Reflect.apply(host.fields.isHostCurrent as Function, dependencies, [])) &&
        fixed() && originalModelPositive(() => Reflect.apply(root.fields.isCurrent as Function, options, [])) && fixed();}
      catch {return false;}
      finally {checking = false;}
    };
    return Object.freeze({isCurrent: current,
      run<T>(action: () => T): RootHeadlessToolEntryResult<T> {
        if (entering || checking || typeof action !== "function" || types.isProxy(action)) return notEntered;
        entering = true;
        try {
          if (!current()) return notEntered;
          let called = false, forwarded = false;
          // Async contexts can outlive run(). Each retains only its own entry
          // fact; a later run must never reset or inherit that observation.
          const context = Object.freeze<RootHeadlessToolContext>({
            forward(...args) {
              if (!current()) return Promise.resolve(denied);
              forwarded = true;
              // Preserve the original return, including throws or opaque data.
              // Actual entry never proves that background work has finished.
              return Reflect.apply(root.fields.forward as Function, options, args) as ReturnType<HeadlessCatalogForward>;
            },
            async requestReview() {throw unavailable();},
            didEnterForward: () => forwarded,
          });
          return Reflect.apply(host.fields.enter as Function, dependencies, [context, () => {
            if (called) throw unavailable(); called = true;
            if (!current()) return notEntered;
            return Object.freeze({entered: true as const, value: action()});
          }]) as RootHeadlessToolEntryResult<T>;
        } finally {entering = false;}
      },
    });
  } catch {return;}
}
