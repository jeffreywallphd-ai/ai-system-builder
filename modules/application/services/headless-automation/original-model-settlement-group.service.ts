import {types} from "node:util";
import type {OriginalModelSettlementGroupPort, OriginalModelSettlementWitness} from "../../ports/headless-automation";

// Same upper bound as the existing owned-task reconciler. No overflow eviction.
const MAXIMUM_ORIGINAL_WITNESSES = 256;
type Entry = {readonly receiver: OriginalModelSettlementWitness; readonly method: () => boolean};
function originalMethod(receiver: unknown): (() => boolean) | undefined {
  if (!receiver || typeof receiver !== "object" || types.isProxy(receiver)) return;
  let at: object | null = receiver;
  for (let depth = 0; at && at !== Object.prototype && depth < 8; depth++, at = Object.getPrototypeOf(at)) {
    if (types.isProxy(at)) return;
    const property = Object.getOwnPropertyDescriptor(at, "isSettled");
    if (property) return "value" in property && typeof property.value === "function" && !types.isProxy(property.value)
      ? property.value : undefined;
  }
}

/** Pure original completion aggregation. It neither acquires/releases capacity
 * nor starts or discovers work. Producers and the host still bind actual jobs,
 * original invocation lifetime and their independent business permissions. */
export class OriginalModelSettlementGroupService implements OriginalModelSettlementGroupPort {
  private readonly originals = new Map<OriginalModelSettlementWitness, Entry>();
  private sealed = false;
  private faulted = false;
  private observing = false;
  private confirmed = false;
  private generation = 0;

  public registerOriginal(witness: OriginalModelSettlementWitness): boolean {
    if (this.confirmed) return false; // Historical completion cannot admit new work.
    if (this.sealed || this.observing || this.faulted) {this.faulted = true; this.generation++; return false;}
    try {
      const method = originalMethod(witness);
      if (!method) throw new Error("Original model completion is unavailable.");
      const prior = this.originals.get(witness);
      if (prior) {
        if (prior.method !== method) throw new Error("Original model completion changed.");
        return true;
      }
      if (this.originals.size >= MAXIMUM_ORIGINAL_WITNESSES) throw new Error("Original completion group is full.");
      this.originals.set(witness, {receiver: witness, method}); this.generation++;
      return true;
    } catch {this.faulted = true; this.generation++; return false;}
  }

  public seal(): void {
    if (this.confirmed) return;
    if (this.observing) {this.faulted = true; this.generation++; return;}
    if (!this.sealed) {this.sealed = true; this.generation++;}
  }

  public isSettled(): boolean {
    if (this.confirmed) return true;
    if (this.observing) {this.faulted = true; this.generation++; return false;}
    if (!this.sealed || this.faulted || this.originals.size === 0) return false;
    const generation = this.generation; this.observing = true;
    try {
      for (const {receiver, method} of this.originals.values()) {
        if (originalMethod(receiver) !== method) throw new Error("Original completion changed.");
        const value: unknown = Reflect.apply(method, receiver, []);
        if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
        if (value !== true && value !== false) throw new Error("Original completion must be a cached Boolean.");
        if (this.faulted || this.generation !== generation || originalMethod(receiver) !== method)
          throw new Error("Original completion observation changed.");
        if (value === false) return false;
      }
      // A later original callback can change an earlier receiver. Recheck the
      // whole fixed set without invoking callbacks before publishing the fact.
      for (const {receiver, method} of this.originals.values())
        if (originalMethod(receiver) !== method) throw new Error("An earlier original completion changed.");
      if (this.faulted || this.generation !== generation) throw new Error("Original completion group changed.");
      this.confirmed = true; return true;
    } catch {this.faulted = true; return false;}
    finally {this.observing = false;}
  }
}
