/** Trusted in-process original owner only. This reads a permanent cached fact;
 * it starts no observation, IO, cleanup, policy or model work. Never deserialize
 * this capability from a task row, tool reply or model-produced JSON. */
export interface OriginalModelSettlementWitness {
  isSettled(): boolean;
}

/** One original invocation's completion group, not a capacity/permission grant.
 * Trusted composition registers original jobs before closing registration.
 * A false registration must prevent that producer from starting more work.
 * Closure alone and an empty group never establish physical completion. */
export interface OriginalModelSettlementGroupPort extends OriginalModelSettlementWitness {
  registerOriginal(witness: OriginalModelSettlementWitness): boolean;
  seal(): void;
}
