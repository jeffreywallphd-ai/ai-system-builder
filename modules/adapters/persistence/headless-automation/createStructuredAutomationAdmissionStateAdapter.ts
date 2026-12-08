import {randomUUID} from "node:crypto";
import {isDeepStrictEqual, types} from "node:util";
import {isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "../../../contracts/headless";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {copyBoundedPassiveData, readStrictPassiveRecord} from "../../../contracts/shared";
import type {AutomationAdmissionStatePort, AutomationAdmissionStateCall, AutomationAdmissionStateReservation,
  HeadlessAutomationOwner} from "../../../application/ports/headless-automation";
import type {StructuredDocumentStore} from "../shared";

const NAMESPACE = "headless/automation-admission", KEY = "current";
const keys = ["hostIncarnationId", "organizationId", "workspaceId", "principalId", "registeredClientId", "automationId"] as const;
type Identity = Readonly<Pick<HeadlessAutomationOwner, typeof keys[number]>>;
type State = {readonly version: 1; readonly phase: "idle"} | {
  readonly version: 1; readonly phase: "reserved" | "issued" | "unconfirmed";
  readonly leaseId: string; readonly owner: Identity; readonly callId?: string;
};
interface RecordState {readonly value: State; readonly revision: number}
const busy = Object.freeze({kind: "busy"} as const), unavailable = Object.freeze({kind: "unavailable"} as const);
const unknown = Object.freeze({kind: "unconfirmed"} as const), denied = Object.freeze({kind: "denied"} as const);
const fail = () => new Error("Automation admission state is unavailable.");
function requireTrue(value: unknown): asserts value {if (value !== true) throw fail();}
function opaque(value: unknown): value is string {
  return typeof value === "string" && !!value && value.length <= 512 && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
}
function identity(raw: unknown): Identity {
  if (types.isProxy(raw)) throw fail();
  const r = readStrictPassiveRecord(raw, keys);
  requireTrue(keys.every(key => key in r));
  requireTrue(isHeadlessHostIncarnationId(r.hostIncarnationId) && isHeadlessHostIncarnationId(r.automationId) &&
    isOrganizationId(r.organizationId) && isWorkspaceId(r.workspaceId) && opaque(r.principalId) && opaque(r.registeredClientId));
  return Object.freeze({...r}) as unknown as Identity;
}
function state(raw: unknown): State {
  const copy = copyBoundedPassiveData(raw);
  requireTrue(Buffer.byteLength(JSON.stringify(copy), "utf8") <= 8192);
  const r = readStrictPassiveRecord(copy, ["version", "phase", "leaseId", "owner", "callId"]);
  requireTrue(r.version === 1);
  if (r.phase === "idle") {requireTrue(Object.keys(r).length === 2); return {version: 1, phase: "idle"};}
  requireTrue(["reserved", "issued", "unconfirmed"].includes(r.phase as string) && isHeadlessHostIncarnationId(r.leaseId));
  requireTrue(Object.keys(r).length === (r.phase === "reserved" ? 4 : 5));
  if (r.phase === "reserved") requireTrue(!("callId" in r));
  else requireTrue(isHeadlessHostIncarnationId(r.callId));
  return {version: 1, phase: r.phase as "reserved" | "issued" | "unconfirmed", leaseId: r.leaseId as string,
    owner: identity(r.owner), ...(r.phase === "reserved" ? {} : {callId: r.callId as string})};
}
function record(raw: unknown): RecordState | undefined {
  if (raw === undefined) return undefined;
  if (types.isProxy(raw)) throw fail();
  const r = readStrictPassiveRecord(raw, ["namespace", "key", "value", "revision", "updatedAt"]);
  requireTrue(r.namespace === NAMESPACE && r.key === KEY && typeof r.revision === "number" &&
    Number.isSafeInteger(r.revision) && r.revision > 0 && typeof r.updatedAt === "string" &&
    r.updatedAt.length === 24 && new Date(r.updatedAt).toISOString() === r.updatedAt);
  return {value: state(r.value), revision: r.revision as number};
}

/** Existing platform partition and owned transactions; no new storage or task owner. */
export function createStructuredAutomationAdmissionStateAdapter(options: {
  readonly documents: StructuredDocumentStore;
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly isHostCurrent: () => boolean;
}): AutomationAdmissionStatePort {
  const {documents, hostIncarnationId, isHostCurrent} = options;
  if (types.isProxy(documents) || documents.organizationId !== undefined ||
      !isHeadlessHostIncarnationId(hostIncarnationId) || typeof isHostCurrent !== "function") throw fail();
  const transactMethod = documents.runInOwnedTransaction, readMethod = documents.readDocument;
  if (typeof transactMethod !== "function" || typeof readMethod !== "function") throw fail();
  const transact = transactMethod.bind(documents), rootRead = readMethod.bind(documents), live = isHostCurrent.bind(options);
  const assertRoot = () => {
    requireTrue(documents.organizationId === undefined);
    requireTrue(live() === true);
    requireTrue(documents.organizationId === undefined);
  };
  async function transaction<T>(guard: () => void, work: (view: {
    read(): Promise<RecordState | undefined>; write(next: State, previous?: RecordState): Promise<void>;
  }) => Promise<T>): Promise<T> {
    guard();
    const result = await transact(async tx => {
      requireTrue(!types.isProxy(tx) && tx.organizationId === undefined && tx.runInOwnedTransaction === undefined);
      const read = tx.readDocument.bind(tx), write = tx.writeDocument.bind(tx);
      guard();
      const result = await work({async read() {
        const raw = await read<unknown>(NAMESPACE, KEY); guard(); return record(raw);
      }, async write(next, previous) {
        guard(); const copied = state(next);
        const written = await write(NAMESPACE, KEY, copied, {expectedRevision: previous?.revision ?? 0});
        guard(); const checked = record(written);
        requireTrue(!!checked && checked.revision === (previous?.revision ?? 0) + 1 && isDeepStrictEqual(checked.value, copied));
      }});
      guard(); return result;
    }, guard);
    guard(); return result;
  }
  return Object.freeze({
    async inspect() {
      try {
        assertRoot(); const raw = await rootRead<unknown>(NAMESPACE, KEY); assertRoot(); const found = record(raw);
        return Object.freeze({phase: found?.value.phase ?? "empty", revision: found?.revision ?? 0});
      } catch {throw fail();}
    },
    async reserve(owner) {
      let captured: Identity, assertOwner: () => void, assertCustody: () => void;
      try {
        if (types.isProxy(owner)) return unavailable;
        const fields = readStrictPassiveRecord(owner, [...keys, "isCurrent"]);
        const {isCurrent, ...data} = fields; captured = identity(data);
        if (captured.hostIncarnationId !== hostIncarnationId || typeof isCurrent !== "function" || types.isProxy(isCurrent)) return unavailable;
        const current = isCurrent.bind(owner);
        const same = () => {
          const latest = readStrictPassiveRecord(owner, [...keys, "isCurrent"]);
          return latest.isCurrent === isCurrent && keys.every(key => latest[key] === captured[key]);
        };
        assertCustody = () => {assertRoot(); requireTrue(same()); assertRoot(); requireTrue(same());};
        assertOwner = () => {assertCustody(); requireTrue(current() === true); assertCustody();};
        assertOwner();
      } catch {return unavailable;}
      const leaseId = randomUUID(); let retired = false;
      const matches = (value: State | undefined): value is Exclude<State, {phase: "idle"}> => !!value && value.phase !== "idle" &&
        value.leaseId === leaseId && isDeepStrictEqual(value.owner, captured);
      const matchesCall = (value: State | undefined, callId: string) => matches(value) && value.callId === callId &&
        (value.phase === "issued" || value.phase === "unconfirmed");
      const originalCall = (callId: string): AutomationAdmissionStateCall => {
        let confirmed = false;
        const markUnconfirmed = async (): Promise<"unconfirmed"> => {
          if (retired || confirmed) return "unconfirmed";
          try {
            await transaction(assertRoot, async tx => {
              const found = await tx.read();
              if (!matchesCall(found?.value, callId)) return;
              await tx.write({...found!.value as Exclude<State, {phase: "idle"}>, phase: "unconfirmed"}, found);
            });
          } catch { /* The original issued row still withholds admission. */ }
          return "unconfirmed";
        };
        return Object.freeze({markUnconfirmed, async confirmSettled(observe: () => Promise<boolean>) {
          if (retired || confirmed || typeof observe !== "function" || types.isProxy(observe)) return "denied";
          const originalObserve = observe;
          try {
            assertCustody();
            if (await originalObserve() !== true) return markUnconfirmed();
            assertCustody();
            const result = await transaction(assertCustody, async tx => {
              const found = await tx.read();
              if (!matchesCall(found?.value, callId)) return "denied" as const;
              await tx.write({version: 1, phase: "reserved", leaseId, owner: captured}, found);
              return "confirmed" as const;
            });
            assertCustody();
            if (result === "confirmed") confirmed = true;
            return result;
          } catch {return markUnconfirmed();}
        }});
      };
      try {
        const accepted = await transaction(assertOwner, async tx => {
          const found = await tx.read();
          if (found && found.value.phase !== "idle") return false;
          await tx.write({version: 1, phase: "reserved", leaseId, owner: captured}, found);
          return true;
        });
        assertOwner();
        if (!accepted) return busy;
      } catch {return unknown;}
      const reservation: AutomationAdmissionStateReservation = Object.freeze({
        async issue() {
          if (retired) return denied;
          const callId = randomUUID();
          try {
            const accepted = await transaction(assertOwner, async tx => {
              const found = await tx.read();
              if (!matches(found?.value) || found!.value.phase !== "reserved") return false;
              await tx.write({version: 1, phase: "issued", leaseId, owner: captured, callId}, found);
              return true;
            });
            assertOwner();
            return accepted ? Object.freeze({kind: "issued", call: originalCall(callId)}) : denied;
          } catch {return unknown;}
        },
        async retire() {
          if (retired) return "denied";
          try {
            const result = await transaction(assertRoot, async tx => {
              const found = await tx.read();
              if (!matches(found?.value) || found!.value.phase !== "reserved") return "denied" as const;
              await tx.write({version: 1, phase: "idle"}, found);
              return "retired" as const;
            });
            assertRoot();
            if (result === "retired") retired = true;
            return result;
          } catch {return "unconfirmed";}
        },
      });
      return Object.freeze({kind: "reserved", reservation});
    },
  } satisfies AutomationAdmissionStatePort);
}
