import {types} from "node:util";
import {isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "../../../contracts/headless";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {DurableAutomationAdmissionPort, HeadlessAutomationOwner} from "../../../application/ports/headless-automation";
import {DurableAutomationAdmissionService} from "../../../application/services/headless-automation/durable-automation-admission.service";
import {originalModelMethod, originalModelPositive, originalModelServiceMethod} from "../../../application/use-cases/model/original-model-task-support";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../adapters/persistence/headless-automation";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";

export interface HostAutomationAdmissionOptions {
  readonly documents: StructuredDocumentStore;
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  /** Physical original host custody. Stopping new work must not revoke this
   * merely to retire a genuinely completed original invocation. */
  isHostCurrent(): boolean;
  /** New-work readiness only; never native completion or business permission. */
  isAdmissionReady(): boolean;
}

const unavailable = Object.freeze({kind: "unavailable"} as const);
const unconfirmed = Object.freeze({kind: "unconfirmed"} as const);
const failure = () => new Error("Host automation admission is unavailable.");
const optionKeys = ["documents", "hostIncarnationId", "isHostCurrent", "isAdmissionReady"] as const;
const ownerKeys = ["hostIncarnationId", "organizationId", "workspaceId", "principalId", "registeredClientId", "automationId"] as const;

/** One inert host assembly over existing platform transactions and original
 * admission. No runtime, recovery, timer, caller-selected store or new policy.
 * Root composition must select this same port for all supported consumers. */
export function composeHostAutomationAdmission(options: HostAutomationAdmissionOptions) {
  if (types.isProxy(options)) throw failure();
  const captured = readStrictPassiveRecord(options, optionKeys);
  if (Object.keys(captured).length !== optionKeys.length || !isHeadlessHostIncarnationId(captured.hostIncarnationId)) throw failure();
  const documents = captured.documents as StructuredDocumentStore, host = captured.hostIncarnationId;
  const hostCurrent = originalModelMethod(options, "isHostCurrent", failure),
    ready = originalModelMethod(options, "isAdmissionReady", failure);
  if (!documents || typeof documents !== "object" || types.isProxy(documents) || !hostCurrent || !ready) throw failure();
  const read = originalModelServiceMethod(documents, "readDocument", failure),
    transact = originalModelServiceMethod(documents, "runInOwnedTransaction", failure);
  let accepting = true;
  const same = () => {
    const current = readStrictPassiveRecord(options, optionKeys);
    return Object.keys(current).length === optionKeys.length && optionKeys.every(key => current[key] === captured[key]) &&
      originalModelServiceMethod(documents, "readDocument", failure) === read &&
      originalModelServiceMethod(documents, "runInOwnedTransaction", failure) === transact;
  };
  const physical = () => {
    try {return same() && originalModelPositive(() => Reflect.apply(hostCurrent, options, [])) && same();} catch {return false;}
  };
  const canAdmit = () => {
    try {return accepting && physical() && originalModelPositive(() => Reflect.apply(ready, options, [])) && physical() && accepting;}
    catch {return false;}
  };
  const state = createStructuredAutomationAdmissionStateAdapter({documents, hostIncarnationId: host, isHostCurrent: physical});
  // Physical custody is deliberately distinct from new-work readiness. Each
  // original owner below carries the new-work fence for reservation/issuance;
  // the same acknowledged lease can still retire after that fence closes.
  const coordinator = new DurableAutomationAdmissionService({hostIncarnationId: host, state, isAdmissionReady: physical});
  const acquire = originalModelServiceMethod(coordinator, "acquire", failure);
  const admission: DurableAutomationAdmissionPort = Object.freeze({async acquire(rawOwner: HeadlessAutomationOwner) {
    let acquisitionEntered = false;
    try {
      if (!canAdmit() || types.isProxy(rawOwner)) return unavailable;
      const capturedOwner = readStrictPassiveRecord(rawOwner, [...ownerKeys, "isCurrent"]);
      const current = originalModelMethod(rawOwner, "isCurrent", failure);
      if (Object.keys(capturedOwner).length !== ownerKeys.length + 1 || capturedOwner.hostIncarnationId !== host || !current) return unavailable;
      const identity = Object.freeze(Object.fromEntries(ownerKeys.map(key => [key, capturedOwner[key]]))) as unknown as Omit<HeadlessAutomationOwner, "isCurrent">;
      const sameOwner = () => {
        const latest = readStrictPassiveRecord(rawOwner, [...ownerKeys, "isCurrent"]);
        return Object.keys(latest).length === ownerKeys.length + 1 && latest.isCurrent === current &&
          ownerKeys.every(key => latest[key] === identity[key]);
      };
      const owned = Object.freeze({...identity, isCurrent: () => {
        try {return canAdmit() && sameOwner() && originalModelPositive(() => Reflect.apply(current, rawOwner, [])) && sameOwner() && canAdmit();}
        catch {return false;}
      }});
      if (!owned.isCurrent() || originalModelServiceMethod(coordinator, "acquire", failure) !== acquire) return unavailable;
      acquisitionEntered = true;
      const result = await Reflect.apply(acquire, coordinator, [owned]) as Awaited<ReturnType<DurableAutomationAdmissionPort["acquire"]>>;
      if (result.kind !== "admitted") return result;
      if (owned.isCurrent() && originalModelServiceMethod(coordinator, "acquire", failure) === acquire) return result;
      // This reservation is original, acknowledged and never handed to a
      // consumer. No call was issued. An unknown retirement is not retried.
      return await result.lease.retire() === "retired" ? unavailable : unconfirmed;
    } catch {return acquisitionEntered ? unconfirmed : unavailable;}
  }});
  const inspect = originalModelMethod(state, "inspect", failure)!;
  return Object.freeze({admission,
    async inspect() {
      if (!physical() || originalModelMethod(state, "inspect", failure) !== inspect) throw failure();
      const snapshot = await Reflect.apply(inspect, state, []) as Awaited<ReturnType<typeof state.inspect>>;
      if (!physical() || originalModelMethod(state, "inspect", failure) !== inspect) throw failure();
      return snapshot;
    },
    stopAdmission() {accepting = false;},
  });
}
