import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {HeadlessPlanReviewTarget} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import {headlessAssetPlanChangeTarget, readHeadlessAssetPlanChangeRequest, readHeadlessSavedAssetPlanReference,
  type HeadlessAssetPlanChangeRequest, type HeadlessSavedAssetPlanReference} from "../../../contracts/headless/headless-asset-plan-change";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as capture,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import type {StructuredDocumentStore} from "../shared";
import {HEADLESS_RECEIPT_TTL_MS, HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE} from "./createStructuredHeadlessOperationStore";

const RECEIPTS = "headless/asset-composition/plan-receipts", COUNTS = "headless/system-builder/counts";
const sum = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export interface AssetPlanChangeEffect {
  readonly target: HeadlessPlanReviewTarget; readonly request: HeadlessAssetPlanChangeRequest;
  readonly step: number; readonly approvalRevision: number;
}
/** Trusted original owners. Each callback uses only the supplied transaction. */
export interface OwnedAssetPlanChanges {
  validate(owner: StructuredDocumentStore, effect: AssetPlanChangeEffect, isCurrent: () => boolean): Promise<boolean>;
  mutate(owner: StructuredDocumentStore, effect: AssetPlanChangeEffect, isCurrent: () => boolean): Promise<HeadlessSavedAssetPlanReference | undefined>;
}
function identity(effect: AssetPlanChangeEffect) {
  const {target, request, step} = effect, scope = target.scope;
  return [scope.organizationId, scope.workspaceId, scope.principalId, scope.registeredClientId,
    target.hostIncarnationId, target.fingerprint, step, request.input.idempotencyKey];
}
function clock(value: number) {
  if (!Number.isSafeInteger(value) || value < 0 || value > Number.MAX_SAFE_INTEGER - HEADLESS_RECEIPT_TTL_MS)
    throw new Error("Asset plan receipt clock is unavailable.");
  return value;
}
function exactReceipt(value: unknown, effect: AssetPlanChangeEffect) {
  const row = readStrictPassiveRecord(copy(value), ["version", "identity", "fingerprint", "approvalRevision", "expiresAt", "reference"]);
  if (Object.keys(row).length !== 6 || row.version !== 1 || row.identity !== sum(identity(effect)) ||
      row.fingerprint !== sum(effect.request) || typeof row.approvalRevision !== "number" ||
      !Number.isSafeInteger(row.approvalRevision) || row.approvalRevision < 1 || row.approvalRevision > effect.approvalRevision ||
      typeof row.expiresAt !== "number" || !Number.isSafeInteger(row.expiresAt) || row.expiresAt < HEADLESS_RECEIPT_TTL_MS)
    throw new Error("Asset plan receipt is invalid.");
  const reference = readHeadlessSavedAssetPlanReference(row.reference);
  if (reference.workspaceId !== effect.target.scope.workspaceId || reference.planId !== headlessAssetPlanChangeTarget(effect.request))
    throw new Error("Asset plan receipt scope is invalid.");
  return {reference, expiresAt: row.expiresAt};
}
export async function inspectStructuredHeadlessAssetPlanChange(partition: StructuredDocumentStore, effect: AssetPlanChangeEffect, now: number) {
  if (partition.organizationId !== effect.target.scope.organizationId) throw new Error("Asset plan partition is invalid.");
  const row = await partition.readDocument(RECEIPTS, sum(identity(effect)));
  if (!row) return {kind: "absent"} as const;
  const receipt = exactReceipt(row.value, effect);
  return receipt.expiresAt <= clock(now) ? {kind: "expired"} as const : {kind: "committed", reference: receipt.reference, expiresAt: receipt.expiresAt} as const;
}

/** Original approved-step engine supplies authority/fence. No external effects,
 * ambient owner, nested transaction, new quota or new approval ledger. */
export function createStructuredHeadlessAssetPlanChangeStore(documents: StructuredDocumentStore, rawEffect: AssetPlanChangeEffect,
  changes: OwnedAssetPlanChanges, policy: {
    authorize(owner: StructuredDocumentStore): Promise<boolean>;
    fence(owner: StructuredDocumentStore): Promise<boolean>;
    isCurrent(): boolean;
  }, now: () => number = Date.now) {
  const effect = copy(rawEffect) as AssetPlanChangeEffect; freeze(effect);
  const validate = capture<OwnedAssetPlanChanges["validate"]>(changes, "validate"), mutate = capture<OwnedAssetPlanChanges["mutate"]>(changes, "mutate");
  const authorize = capture<typeof policy.authorize>(policy, "authorize"), fence = capture<typeof policy.fence>(policy, "fence"),
    isCurrent = capture<typeof policy.isCurrent>(policy, "isCurrent");
  const transaction = capture<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(documents, "runInOwnedTransaction");
  const parsed = readHeadlessAssetPlanChangeRequest(effect.request, effect.target.hostIncarnationId);
  if (!transaction || documents.organizationId !== undefined || !validate || !mutate || !authorize || !fence || !isCurrent ||
      !parsed.ok || !isDeepStrictEqual(parsed.request, effect.request) || !effect.request.input.sourceFingerprint ||
      effect.request.input.workspaceId !== effect.target.scope.workspaceId || !Number.isSafeInteger(effect.step) || effect.step < 1 ||
      !Number.isSafeInteger(effect.approvalRevision) || effect.approvalRevision < 1)
    throw new Error("Asset plan execution owner is unavailable.");
  const current = () => isCurrent() === true;
  const protect = () => {if (!current()) throw new Error("Asset plan execution ended.");};
  return {
    async run() {
      let receiptExpiry: number | undefined;
      try {
        const outcome = await transaction(async owner => {
          receiptExpiry = undefined;
          if (!current() || await authorize(owner) !== true || !current()) return {kind: "denied"} as const;
          const partition = owner.forOrganization(effect.target.scope.organizationId);
          const previous = await inspectStructuredHeadlessAssetPlanChange(partition, effect, now());
          if (!current()) return {kind: "denied"} as const;
          if (previous.kind === "expired") return {kind: "key-expired"} as const;
          // Replay precedes fresh source validation: a successful create changes its own source.
          if (previous.kind === "committed") {receiptExpiry = previous.expiresAt; return {kind: "replayed", reference: previous.reference} as const;}
          const {scope} = effect.target;
          const countKey = sum([scope.organizationId, scope.workspaceId, scope.principalId, scope.registeredClientId]);
          const count = await partition.readDocument(COUNTS, countKey);
          const used = count ? readStrictPassiveRecord(copy(count.value), ["value"]).value : 0;
          if (typeof used !== "number" || !Number.isSafeInteger(used) || used < 0 || (count && used === 0)) throw new Error("Asset plan receipt count is invalid.");
          if (used >= HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE) return {kind: "capacity"} as const;
          if (!current() || await validate(owner, effect, current) !== true || !current()) return {kind: "stale"} as const;
          if (await authorize(owner) !== true || !current() || await fence(owner) !== true || !current()) throw new Error("Asset plan approval changed.");
          const result = await mutate(owner, effect, current);
          if (!result || !current()) throw new Error("Asset plan mutation was not confirmed.");
          const reference = readHeadlessSavedAssetPlanReference(copy(result));
          if (reference.workspaceId !== scope.workspaceId || reference.planId !== headlessAssetPlanChangeTarget(effect.request)) throw new Error("Asset plan mutation scope is invalid.");
          if (await authorize(owner) !== true || !current() || await fence(owner) !== true || !current()) throw new Error("Asset plan approval changed.");
          const expiresAt = clock(now()) + HEADLESS_RECEIPT_TTL_MS;
          await partition.writeDocument(RECEIPTS, sum(identity(effect)), {version: 1, identity: sum(identity(effect)), fingerprint: sum(effect.request),
            approvalRevision: effect.approvalRevision, expiresAt, reference}, {expectedRevision: 0});
          await partition.writeDocument(COUNTS, countKey, {value: used + 1}, {expectedRevision: count?.revision ?? 0});
          protect();
          return {kind: "committed", reference} as const;
        }, protect);
        protect();
        // Current approval deadline is checked by the original step policy as well.
        if (outcome.kind === "replayed" && (receiptExpiry === undefined || receiptExpiry <= clock(now()))) return {kind: "key-expired"} as const;
        return outcome;
      } catch {return {kind: "unconfirmed"} as const;}
    },
  };
}
