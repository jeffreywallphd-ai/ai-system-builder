/** Passive private-fixture metrics. No argument, body, identifier or error inspection. */
import {AsyncLocalStorage} from "node:async_hooks";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../../modules/contracts/shared";

type Family = "system" | "evidence";
export type ManagedSystemReadObservation = {type: "headless-system-read-observation"; family: Family;
  outcome: "available" | "unavailable" | "threw"; elapsed_ms: number; policy_calls: number; policy_ms: number; truncated: boolean};
type Frame = {calls: number; milliseconds: number; truncated: boolean};
const maximum = 900_000, maximumCalls = 10_000;

export function readManagedSystemReadObservation(raw: unknown): ManagedSystemReadObservation | undefined {
  try {
    if (types.isProxy(raw)) return;
    const row = readStrictPassiveRecord(raw, ["type", "family", "outcome", "elapsed_ms", "policy_calls", "policy_ms", "truncated"]);
    if (Object.keys(row).length !== 7 || row.type !== "headless-system-read-observation" ||
        row.family !== "system" && row.family !== "evidence" ||
        !["available", "unavailable", "threw"].includes(row.outcome as string) || typeof row.truncated !== "boolean") return;
    for (const key of ["elapsed_ms", "policy_calls", "policy_ms"] as const)
      if (!Number.isSafeInteger(row[key]) || Number(row[key]) < 0 || Number(row[key]) > (key === "policy_calls" ? maximumCalls : maximum)) return;
    return {...row} as ManagedSystemReadObservation;
  } catch {return undefined;}
}

export function createManagedSystemReadObserver(report: (value: ManagedSystemReadObservation) => unknown,
  now: () => number = () => performance.now()) {
  const frames = new AsyncLocalStorage<Frame[]>(); let sent = 0;
  const clock = () => {try {const n = now(); return Number.isFinite(n) && n >= 0 ? n : undefined;} catch {return undefined;}};
  const elapsed = (start: number | undefined) => {
    const end = clock(); return start !== undefined && end !== undefined && end >= start ? Math.round(end - start) : undefined;
  };
  const emit = (row: ManagedSystemReadObservation) => {
    if (sent >= 128) return; sent++;
    try {
      const pending = report(row);
      if (!types.isProxy(pending) && types.isPromise(pending)) void Promise.prototype.then.call(pending, () => {}, () => {});
    } catch { /* Observation cannot change the original operation. */ }
  };
  return {
    read<A extends unknown[], R>(family: Family, operation: (...args: A) => Promise<R>) {
      return async function(this: unknown, ...args: A): Promise<R> {
        const parents = frames.getStore() ?? [];
        if (parents.length >= 4) {
          for (const parent of parents) parent.truncated = true;
          return Reflect.apply(operation, this, args);
        }
        const frame: Frame = {calls: 0, milliseconds: 0, truncated: false}, start = clock();
        let outcome: ManagedSystemReadObservation["outcome"] = "threw";
        try {
          const result = await frames.run([...parents, frame], () => Reflect.apply(operation, this, args));
          outcome = result === undefined ? "unavailable" : "available"; return result;
        } finally {
          const duration = elapsed(start);
          if (duration !== undefined) emit({type: "headless-system-read-observation", family, outcome,
            elapsed_ms: Math.min(maximum, duration), policy_calls: frame.calls, policy_ms: frame.milliseconds,
            truncated: frame.truncated || duration > maximum});
        }
      };
    },
    policy<A extends unknown[], R>(operation: (...args: A) => Promise<R>) {
      return async function(this: unknown, ...args: A): Promise<R> {
        const active = frames.getStore() ?? [], start = active.length ? clock() : undefined;
        try {return await Reflect.apply(operation, this, args);}
        finally {
          const duration = active.length ? elapsed(start) : undefined;
          for (const frame of active) {
            if (frame.calls < maximumCalls) frame.calls++; else frame.truncated = true;
            if (duration === undefined) frame.truncated = true;
            else {
              frame.truncated ||= frame.milliseconds + duration > maximum;
              frame.milliseconds = Math.min(maximum, frame.milliseconds + duration);
            }
          }
        }
      };
    },
  };
}
