import {types} from "node:util";
import type {HeadlessReadResult} from "../../../contracts/headless";
import {captureOriginalTrainingInvocationRegistration} from "./originalModelInvocationScope";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";

const unavailable = Object.freeze({ok: false, code: "headless.unavailable"} as const);

/** Private composition for the two fixed read pipelines, never a request-selected
 * executor. Their own closed I/O is one original participant. It cannot settle
 * any separately registered native/task owner or grant business permission.
 * The registration helper is shared with original task producers; its legacy
 * name does not start training or select a model. */
export function composeOriginalHeadlessReadLifetime<Args extends unknown[]>(options: object,
  source: (...args: Args) => Promise<HeadlessReadResult>): (...args: Args) => Promise<HeadlessReadResult> {
  if (typeof source !== "function" || types.isProxy(source)) throw new Error("Original read source is unavailable.");
  const register = captureOriginalTrainingInvocationRegistration(options);
  if (!register) return source;
  return async (...args) => {
    let registered = false, entered = false, closed = false, fault = false;
    const original = Object.freeze({
      async invoke(): Promise<HeadlessReadResult> {
        if (!registered || entered || fault) {fault = true; return unavailable;}
        entered = true;
        try {
          const pending: unknown = Reflect.apply(source, undefined, args);
          const observed = observeOriginalHeadlessPromise(pending,
            value => {closed = true; return value;},
            () => {closed = true; return unavailable;});
          if (!observed || Object.getOwnPropertyDescriptor(pending, "then")) {
            fault = true;
            if (observed) void Promise.prototype.then.call(observed, undefined, () => {});
            return unavailable;
          }
          return await observed as HeadlessReadResult;
        } catch {fault = true; return unavailable;}
      },
      async isSettled() {return entered && closed && !fault;},
    });
    // No current grant, read, policy, provider, source lookup or effect precedes
    // the original registration. A declined capability never falls through.
    if (!register(original)) return unavailable;
    registered = true;
    return original.invoke();
  };
}
