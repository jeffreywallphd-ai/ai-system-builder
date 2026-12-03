import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createStructuredOwnedSystemBuildCancellation} from "../../../adapters/persistence/system-builder/headlessOwnedSystemBuildCancellation";
import {captureStructuredHeadlessSystemBuildStepQuery} from "../../../adapters/persistence/system-builder/createStructuredHeadlessSystemBuildAttemptStore";
import type {ApprovedSystemBuildPolicy} from "../../../adapters/persistence/system-builder/headlessApprovedSystemBuildStep";
import {captureHeadlessAssetPlanningMethod as capture, copyHeadlessAssetPlanningData as copy} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {readHeadlessSystemBuildCancellationRequest, readHeadlessSystemBuildCancellationResult,
  type HeadlessSystemBuildCancellationResult} from "../../../contracts/headless";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";

/** Control only; the original accepted builder retains its own background
 * custody. Approval expiry/revocation is independent from explicit Cancel. */
export function composeHeadlessSystemBuildCancellation(options: {readonly documents: StructuredDocumentStore;
  readonly publication: "serialized-owner" | "stable-reads"}) {
  const {documents, publication} = options;
  const transaction = capture<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(documents, "runInOwnedTransaction"),
    stable = capture<NonNullable<StructuredDocumentStore["publishWithStableReads"]>>(documents, "publishWithStableReads");
  if (!transaction || documents.organizationId !== undefined || publication !== "serialized-owner" && publication !== "stable-reads" ||
      publication === "stable-reads" && !stable) throw Error("Original build control publication is unavailable.");
  return Object.freeze({async cancel(incoming: unknown, rawQuery: unknown, authorize: ApprovedSystemBuildPolicy,
    isCurrent: () => boolean, canUse: () => Promise<boolean>): Promise<{readonly result: HeadlessSystemBuildCancellationResult;
      readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>}> {
    const forbidden = {ok: false, code: "headless.forbidden"} as const;
    let live = true;
    const current = () => live = live && isHeadlessReadCurrent(isCurrent);
    try {
      const query = captureStructuredHeadlessSystemBuildStepQuery(rawQuery), parsed = readHeadlessSystemBuildCancellationRequest(copy(incoming), query.target.hostIncarnationId);
      if (!parsed.ok) return {result: parsed};
      const target = parsed.request.input;
      if (target.workspaceId !== query.target.scope.workspaceId || target.fingerprint !== query.target.fingerprint ||
          target.approvalRevision !== query.approvalRevision || target.step !== query.step || !current() || !await canUse() || !current()) return {result: forbidden};
      const owner = createStructuredOwnedSystemBuildCancellation({documents, authorize});
      const outcome = await owner.cancel(query, target.buildId, current);
      if (!current()) return {result: forbidden};
      if (outcome.kind !== "observed") return {result: outcome.kind === "denied" ? forbidden : {ok: false, code: "headless.operation-unconfirmed"}};
      const result = readHeadlessSystemBuildCancellationResult({ok: true, operation: "systems.cancel-build", value: outcome.value}, target);
      if (!result.ok || !current() || !await canUse() || !current()) return {result: forbidden};
      return {result, async publishIfCurrent(publish) {
        try {
          if (!current() || !await canUse() || !current()) return false;
          const allowed = (actual: StructuredDocumentStore) => owner.matches(actual, query, target.buildId, result.value, current);
          const send = () => current() && publish();
          return publication === "stable-reads" ? await stable!(allowed, send)
            : await transaction!(async actual => await allowed(actual) && send(), () => {});
        } catch {return false;}
      }};
    } catch {return {result: current() ? {ok: false, code: "headless.operation-unconfirmed"} : forbidden};}
  }});
}
