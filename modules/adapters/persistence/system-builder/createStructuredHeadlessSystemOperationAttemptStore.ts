import {createHash, randomUUID} from "node:crypto";
import {isDeepStrictEqual, types} from "node:util";
import type {HeadlessPlanReviewTarget} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as capture,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {canonicalizeSystemBuildValue} from "../../../application/services/system-build";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {headlessOriginalSystemOperationPreparation, headlessPreparedSystemOperationForPlan, isHeadlessHostIncarnationId,
  readHeadlessPreparedSystemOperation, readHeadlessSystemOperationPlanRequest, readHeadlessSystemOperationReference,
  type HeadlessPreparedSystemOperation, type HeadlessSystemOperationDraft, type HeadlessSystemOperationReference} from "../../../contracts/headless";
import type {StructuredDocumentStore} from "../shared";
import {captureStructuredHeadlessSystemBuildStepQuery} from "./createStructuredHeadlessSystemBuildAttemptStore";
import {HEADLESS_RECEIPT_TTL_MS, HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE} from "./createStructuredHeadlessOperationStore";

const ATTEMPTS = "headless/system-operations/attempts", PLANS = "headless/system-operations/plans",
  LEASES = "headless/system-operations/host-workspaces", COUNTS = "headless/system-operations/counts";
export interface HeadlessSystemOperationEffect {
  readonly target: HeadlessPlanReviewTarget;
  readonly approvalRevision: number;
  readonly step: number;
  readonly request: HeadlessSystemOperationDraft;
}
export interface HeadlessSystemOperationWitness {
  readonly reference: HeadlessSystemOperationReference;
  /** Original immutable causal evidence, not a digest of a lookalike status. */
  readonly recordDigest: string;
}
type Policy = (owner: StructuredDocumentStore, effect: HeadlessSystemOperationEffect) => Promise<boolean>;
type Preparation = (owner: StructuredDocumentStore, effect: HeadlessSystemOperationEffect, current: () => boolean) => Promise<HeadlessPreparedSystemOperation | undefined>;
type ReadOriginal = (owner: StructuredDocumentStore, effect: HeadlessSystemOperationEffect, attemptId: string,
  current: () => boolean) => Promise<HeadlessSystemOperationWitness | undefined>;
type Phase = "reserved" | "issued" | "accepted" | "not-started";
function fail(): never {throw Error("System operation attempt is unavailable.");}
const hash = (raw: unknown) => createHash("sha256").update(canonicalizeSystemBuildValue(copy(raw))).digest("hex");
function digest(raw: unknown): string {if (typeof raw !== "string" || !/^[a-f0-9]{64}$/.test(raw)) fail(); return raw;}
function positive(raw: unknown): raw is number {return typeof raw === "number" && Number.isSafeInteger(raw) && raw > 0;}
function row(raw: unknown, keys: readonly string[]) {
  const value = readStrictPassiveRecord(copy(raw), keys);
  if (keys.some(key => !Object.prototype.hasOwnProperty.call(value, key))) fail(); return value;
}
function witness(raw: unknown, effect: HeadlessSystemOperationEffect): HeadlessSystemOperationWitness {
  const value = row(raw, ["reference", "recordDigest"]), result = {
    reference: readHeadlessSystemOperationReference(value.reference, effect.request), recordDigest: digest(value.recordDigest)};
  freeze(result); return result;
}
function effect(raw: unknown): HeadlessSystemOperationEffect {
  const value = row(raw, ["target", "approvalRevision", "step", "request"]),
    query = captureStructuredHeadlessSystemBuildStepQuery({target: value.target, approvalRevision: value.approvalRevision, step: value.step}),
    parsed = readHeadlessSystemOperationPlanRequest(value.request, query.target.hostIncarnationId);
  if (!parsed.ok || parsed.request.input.workspaceId !== query.target.scope.workspaceId || query.step !== 1) fail();
  const result = {...query, request: parsed.request}; freeze(result); return result;
}
function identity(e: HeadlessSystemOperationEffect) {
  return {...e.target.scope, hostIncarnationId: e.target.hostIncarnationId, fingerprint: e.target.fingerprint,
    approvalRevision: e.approvalRevision, step: e.step, inputDigest: hash(e.request)};
}
const key = (e: HeadlessSystemOperationEffect) => `${e.target.scope.workspaceId}/${e.request.input.idempotencyKey}`;
const planKey = (e: HeadlessSystemOperationEffect) => `${e.target.scope.workspaceId}/${hash({...e.target, step: e.step})}`;
const leaseKey = (e: HeadlessSystemOperationEffect) => `${e.target.scope.workspaceId}/${e.target.hostIncarnationId}`;
const countKey = (e: HeadlessSystemOperationEffect) => `${e.target.scope.workspaceId}/${hash([e.target.scope.principalId, e.target.scope.registeredClientId])}`;
function binding(e: HeadlessSystemOperationEffect, attemptId: string) {return {key: key(e), ownerDigest: hash(identity(e)), attemptId};}
function record(raw: unknown, revision: number, e: HeadlessSystemOperationEffect) {
  const outer = readStrictPassiveRecord(copy(raw), ["version", "owner", "attemptId", "phase", "createdAt", "updatedAt", "result"]),
    value = row(outer, ["version", "owner", "attemptId", "phase", "createdAt", "updatedAt", ...(outer.phase === "accepted" ? ["result"] : [])]);
  if (value.version !== 1 || !isDeepStrictEqual(value.owner, identity(e)) || !isHeadlessHostIncarnationId(value.attemptId) ||
      !positive(value.createdAt) || value.createdAt > Number.MAX_SAFE_INTEGER - HEADLESS_RECEIPT_TTL_MS || !positive(value.updatedAt) || value.updatedAt < value.createdAt ||
      !(value.phase === "reserved" && revision === 1 || value.phase === "issued" && revision === 2 || value.phase === "not-started" && revision === 2 || value.phase === "accepted" && revision === 3)) fail();
  return {version: 1 as const, owner: identity(e), attemptId: value.attemptId, phase: value.phase as Phase,
    createdAt: value.createdAt, updatedAt: value.updatedAt, ...(value.phase === "accepted" ? {result: witness(value.result, e)} : {})};
}
async function read(partition: StructuredDocumentStore, e: HeadlessSystemOperationEffect) {
  if (partition.organizationId !== e.target.scope.organizationId || partition.runInOwnedTransaction !== undefined) fail();
  const found = await partition.readDocument(ATTEMPTS, key(e)), index = await partition.readDocument(PLANS, planKey(e));
  if (!found) {if (index) fail(); return;}
  const value = record(found.value, found.revision, e);
  if (!index || index.revision !== 1 || !isDeepStrictEqual(copy(index.value), binding(e, value.attemptId))) fail(); return value;
}
/** Private observation after original current authorization. This never issues,
 * adopts, clears or retries a command. The caller must verify original causal
 * evidence separately before publishing an accepted result. */
export async function inspectStructuredHeadlessSystemOperationAttempt(partition: StructuredDocumentStore, raw: unknown, now: number) {
  const e = effect(raw);
  if (!positive(now)) fail();
  const value = await read(partition, e); if (!value) return {kind: "none"} as const;
  if (now < value.createdAt || now >= value.createdAt + HEADLESS_RECEIPT_TTL_MS) return {kind: "expired"} as const;
  if (value.phase === "accepted" && value.result) return Object.freeze({kind: "accepted" as const, attemptId: value.attemptId, witness: value.result});
  return {kind: value.phase === "not-started" ? "not-started" : "unconfirmed"} as const;
}
export {effect as captureStructuredHeadlessSystemOperationEffect};
function lease(raw: unknown) {
  const value = row(raw, ["version", "key", "ownerDigest", "attemptId", "status"]);
  if (value.version !== 1 || typeof value.key !== "string" || value.key.length > 240 || !isHeadlessHostIncarnationId(value.attemptId) ||
      value.status !== "held" && value.status !== "released") fail();
  return {version: 1 as const, key: value.key, ownerDigest: digest(value.ownerDigest), attemptId: value.attemptId, status: value.status as "held" | "released"};
}
/** Metadata-only private journal. It accepts no lifecycle/runtime/window port.
 * The original executor must retain the one-use issuance and prove its actual
 * immutable causal result in this owner's transaction. Unknown issues cannot be
 * adopted, retried or cleared by this component. */
export function createStructuredHeadlessSystemOperationAttemptStore(options: {
  readonly documents: StructuredDocumentStore; readonly authorize: Policy; readonly prepare: Preparation;
  readonly readOriginalResult: ReadOriginal; readonly now?: () => number;
}) {
  if (types.isProxy(options)) fail();
  const values = readStrictPassiveRecord(options, ["documents", "authorize", "prepare", "readOriginalResult", "now"]), documents = values.documents as StructuredDocumentStore,
    transaction = capture<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(documents, "runInOwnedTransaction"),
    authorize = capture<Policy>(options, "authorize"), prepare = capture<Preparation>(options, "prepare"), original = capture<ReadOriginal>(options, "readOriginalResult"),
    configuredClock = capture<() => number>(options, "now");
  if (!transaction || documents.organizationId !== undefined || !authorize || !prepare || !original || values.now !== undefined && !configuredClock) fail();
  const clock = configuredClock ?? Date.now, time = () => {
    const raw: unknown = clock(); if (types.isPromise(raw)) void Promise.prototype.then.call(raw, undefined, () => {});
    if (!positive(raw) || raw > Number.MAX_SAFE_INTEGER - HEADLESS_RECEIPT_TTL_MS) fail(); return raw;
  };
  return Object.freeze({async begin(raw: unknown, check: () => boolean) {
    let live = true;
    const current = () => {try {
      if (!live || typeof check !== "function" || types.isProxy(check)) return live = false;
      const value: unknown = check(); if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
      return live = value === true;
    } catch {return live = false;}};
    try {
      const e = effect(raw);
      const allowed = async (owner: StructuredDocumentStore) => {
        if (!current() || owner.organizationId !== undefined || owner.runInOwnedTransaction !== undefined || await authorize(owner, e) !== true || !current()) fail();
      };
      const owned = async <T>(visit: (owner: StructuredDocumentStore, active: () => boolean) => Promise<T>) => {
        let open = true; const active = () => open && current();
        try {return await transaction(async owner => {await allowed(owner); return visit(owner, active);}, () => {if (!active()) fail();});}
        finally {open = false;}
      };
      const exact = async (owner: StructuredDocumentStore, active: () => boolean) => {
        await allowed(owner); const selected = await prepare(owner, e, active); if (!active() || selected === undefined) fail();
        const prepared = readHeadlessPreparedSystemOperation(copy(selected), headlessOriginalSystemOperationPreparation(e.request));
        if (!isDeepStrictEqual(prepared, headlessPreparedSystemOperationForPlan(e.request))) fail(); await allowed(owner);
      };
      const proof = async (owner: StructuredDocumentStore, id: string, active: () => boolean) => {
        await allowed(owner); const selected = await original(owner, e, id, active); if (!active() || selected === undefined) fail();
        const result = witness(selected, e); await allowed(owner); return result;
      };
      const fresh = (createdAt: number) => {const now = time(); if (now < createdAt || now >= createdAt + HEADLESS_RECEIPT_TTL_MS) fail(); return now;};
      const release = async (partition: StructuredDocumentStore, id: string) => {
        const found = await partition.readDocument(LEASES, leaseKey(e)); if (!found) fail();
        const held = lease(found.value); if (held.status !== "held" || !isDeepStrictEqual(held, {version: 1, ...binding(e, id), status: "held"})) fail();
        await partition.writeDocument(LEASES, leaseKey(e), {...held, status: "released"}, {expectedRevision: found.revision});
      };
      const admitted = await owned(async (owner, active) => {
        const partition = owner.forOrganization(e.target.scope.organizationId), previous = await read(partition, e);
        if (previous) {
          fresh(previous.createdAt);
          if (previous.phase === "accepted" && previous.result) {
            if (!isDeepStrictEqual(await proof(owner, previous.attemptId, active), previous.result)) fail();
            return {kind: "replayed" as const, reference: previous.result.reference};
          }
          await allowed(owner); return {kind: previous.phase === "not-started" ? "not-started" as const : "unconfirmed" as const};
        }
        await exact(owner, active);
        const previousLease = await partition.readDocument(LEASES, leaseKey(e));
        if (previousLease && lease(previousLease.value).status !== "released") return {kind: "busy" as const};
        const count = await partition.readDocument(COUNTS, countKey(e)), used = count ? row(count.value, ["used"]).used : 0;
        if (typeof used !== "number" || !Number.isSafeInteger(used) || used < 0 || count && count.revision !== used) fail();
        if (used >= HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE) return {kind: "capacity" as const};
        const attemptId = randomUUID(), at = time(), index = binding(e, attemptId);
        await partition.writeDocument(ATTEMPTS, key(e), {version: 1, owner: identity(e), attemptId, phase: "reserved", createdAt: at, updatedAt: at}, {expectedRevision: 0});
        await partition.writeDocument(PLANS, planKey(e), index, {expectedRevision: 0});
        await partition.writeDocument(LEASES, leaseKey(e), {version: 1, ...index, status: "held"}, {expectedRevision: previousLease?.revision ?? 0});
        await partition.writeDocument(COUNTS, countKey(e), {used: used + 1}, {expectedRevision: count?.revision ?? 0});
        await allowed(owner); return {kind: "new" as const, attemptId};
      });
      if (!current()) return {kind: "denied"} as const;
      if (admitted.kind !== "new") return admitted;
      let phase: "reserved" | "changing" | "issued" | "cancel-only" | "closed" = "reserved";
      return Object.freeze({kind: "new" as const, attemptId: admitted.attemptId,
        async cancelBeforeIssue() {
          if (phase !== "reserved" && phase !== "cancel-only") return false; phase = "changing";
          try {
            const saved = await owned(async owner => {
              const partition = owner.forOrganization(e.target.scope.organizationId), prior = await read(partition, e);
              if (!prior || prior.phase !== "reserved" || prior.attemptId !== admitted.attemptId) fail();
              await partition.writeDocument(ATTEMPTS, key(e), {...prior, phase: "not-started", updatedAt: fresh(prior.createdAt)}, {expectedRevision: 1});
              await release(partition, prior.attemptId); await allowed(owner); return true;
            }); phase = "closed"; return saved && current();
          } catch {phase = "closed"; return false;}
        },
        async issue() {
          if (phase !== "reserved") return; phase = "changing";
          try {
            await owned(async (owner, active) => {
              await exact(owner, active); const partition = owner.forOrganization(e.target.scope.organizationId), prior = await read(partition, e);
              if (!prior || prior.phase !== "reserved" || prior.attemptId !== admitted.attemptId) fail();
              const held = await partition.readDocument(LEASES, leaseKey(e));
              if (!held || !isDeepStrictEqual(lease(held.value), {version: 1, ...binding(e, prior.attemptId), status: "held"})) fail();
              await partition.writeDocument(ATTEMPTS, key(e), {...prior, phase: "issued", updatedAt: fresh(prior.createdAt)}, {expectedRevision: 1}); await allowed(owner);
            });
            if (!current()) {phase = "closed"; return;} phase = "issued";
            return Object.freeze({attemptId: admitted.attemptId, isCurrent: () => phase === "issued" && current(), async record(rawResult: unknown) {
              if (phase !== "issued") return; phase = "changing";
              try {
                const expected = witness(rawResult, e);
                const reference = await owned(async (owner, active) => {
                  const partition = owner.forOrganization(e.target.scope.organizationId), prior = await read(partition, e);
                  if (!prior || prior.phase !== "issued" || prior.attemptId !== admitted.attemptId || !isDeepStrictEqual(await proof(owner, prior.attemptId, active), expected)) fail();
                  await partition.writeDocument(ATTEMPTS, key(e), {...prior, phase: "accepted", updatedAt: fresh(prior.createdAt), result: expected}, {expectedRevision: 2});
                  await release(partition, prior.attemptId); await allowed(owner); return expected.reference;
                }); phase = "closed"; return current() ? reference : undefined;
              } catch {phase = "closed"; return;}
            }});
          // A failed issuance never produces a replacement issue grant. The
          // same live handle may still prove that its durable row is reserved
          // and cancel it. A committed/unknown issue fails that proof.
          } catch {phase = "cancel-only"; return;}
        },
      });
    } catch {return {kind: current() ? "unconfirmed" : "denied"} as const;}
  }});
}
