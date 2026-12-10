import {originalModelMethod} from "../../../application/use-cases/model/original-model-task-support";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";

export interface OriginalHeadlessRetirementObserver {observeOriginalSettlement(): Promise<boolean>}
const unavailable = () => new Error("Original chat retirement is unavailable.");

/** One private reference to a closed original client, matching the existing
 * single host lane. This never writes capacity or supplies a native witness.
 * The same original client/durable owner alone can retire its reservation.
 * In particular, a raw lease.call return is not an outer consumer close. */
export function composeRetainedHeadlessAutomation() {
  let selected: {readonly receiver: OriginalHeadlessRetirementObserver; readonly method: Function} | undefined;
  let observing = false, uncertain = false;
  return Object.freeze({
    isCurrent: () => !uncertain,
    retainOriginal(receiver: OriginalHeadlessRetirementObserver): boolean {
      if (uncertain) return false;
      try {
        const method = originalModelMethod(receiver, "observeOriginalSettlement", unavailable);
        if (!method || selected && (selected.receiver !== receiver || selected.method !== method)) throw unavailable();
        selected ??= Object.freeze({receiver, method});
        return true;
      } catch {uncertain = true; return false;}
    },
    async observeOriginalSettlement(): Promise<boolean> {
      if (uncertain || observing) return false;
      const original = selected;
      if (!original) return true;
      observing = true;
      try {
        const same = () => selected === original &&
          originalModelMethod(original.receiver, "observeOriginalSettlement", unavailable) === original.method;
        if (!same()) throw unavailable();
        const pending: unknown = Reflect.apply(original.method, original.receiver, []);
        // Validate inside the fixed consumer, before another Promise resolves.
        // No raw result or late then property passes through resolution.
        const observed = observeOriginalHeadlessPromise(pending, value => {
          if (typeof value !== "boolean") {uncertain = true; return false;} return value;
        }, () => {uncertain = true; return false;});
        if (!observed || Object.getOwnPropertyDescriptor(pending, "then")) {
          if (observed) void Promise.prototype.then.call(observed, undefined, () => {});
          throw unavailable();
        }
        const done = await observed;
        if (uncertain || !same()) throw unavailable();
        if (done === true) {selected = undefined; return true;}
        return false;
      } catch {uncertain = true; return false;}
      finally {observing = false;}
    },
  });
}
