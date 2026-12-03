import {isDeepStrictEqual, types} from "node:util";
import type {StructuredDocumentStore} from "../shared";
import {createStructuredSystemBuildRepository} from "../system-build";
import {CancelSystemBuildUseCase} from "../../../application/use-cases/system-build";
import {captureHeadlessAssetPlanningMethod as capture, freezeHeadlessAssetPlanningData as freeze}
  from "../../../application/use-cases/asset/headless-asset-planning-data";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {HeadlessSystemBuildCancellationValue} from "../../../contracts/headless";
import {readStructuredRecordedSystemBuild} from "./createStructuredHeadlessPlanReviewRepository";
import {captureStructuredHeadlessSystemBuildStepQuery, captureStructuredHeadlessSystemBuildAttemptEffect,
  inspectStructuredHeadlessSystemBuildAttempt, type HeadlessSystemBuildStepQuery} from "./createStructuredHeadlessSystemBuildAttemptStore";
import type {ApprovedSystemBuildPolicy} from "./headlessApprovedSystemBuildStep";
import {isHeadlessHostIncarnationId} from "../../../contracts/headless";

/** Original accepted lineage and original business Cancel only. A recorded plan
 * is historical data: it never renews execution permission or adopts an issue. */
export function createStructuredOwnedSystemBuildCancellation(options: {readonly documents: StructuredDocumentStore;
  readonly authorize: ApprovedSystemBuildPolicy}) {
  if (types.isProxy(options)) throw Error("Build control is unavailable.");
  const raw = readStrictPassiveRecord(options, ["documents", "authorize"]), documents = raw.documents as StructuredDocumentStore;
  if (!documents || types.isProxy(documents)) throw Error("Build control storage is unavailable.");
  const transaction = capture<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(documents, "runInOwnedTransaction"),
    authorize = capture<ApprovedSystemBuildPolicy>(options, "authorize");
  if (documents.organizationId !== undefined || !transaction || !authorize) throw Error("Original build ownership is unavailable.");
  function lifetime(check: () => boolean) {
    let live = true;
    return () => {try {if (!live || typeof check !== "function" || types.isProxy(check)) return live = false;
      const value: unknown = check(); if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
      return live = value === true;} catch {return live = false;}};
  }
  async function select(owner: StructuredDocumentStore, query: HeadlessSystemBuildStepQuery, buildId: string, current: () => boolean) {
    if (owner.organizationId !== undefined || owner.runInOwnedTransaction !== undefined || !current() ||
        await authorize!(owner, query.target) !== true || !current()) return;
    const partition = owner.forOrganization(query.target.scope.organizationId);
    const request = await readStructuredRecordedSystemBuild(partition, query.target, query.approvalRevision, query.step);
    if (!request || !current() || await authorize!(owner, query.target, request) !== true || !current()) return;
    const effect = captureStructuredHeadlessSystemBuildAttemptEffect({...query, request});
    const proof = await inspectStructuredHeadlessSystemBuildAttempt(partition, effect);
    if (proof.kind !== "accepted" || proof.buildId !== buildId || !current()) return;
    const repository = createStructuredSystemBuildRepository(partition), build = await repository.readBuild(query.target.scope.workspaceId, proof.buildId);
    if (!build || !current()) return;
    return {effect, repository, build};
  }
  function value(selected: NonNullable<Awaited<ReturnType<typeof select>>>): HeadlessSystemBuildCancellationValue | undefined {
    const {effect, build} = selected;
    if (build.status !== "cancelled" && build.status !== "succeeded" && build.status !== "failed") return;
    if (build.status === "cancelled" && !build.cancellationRequested) return;
    const result = {workspaceId: effect.target.scope.workspaceId, fingerprint: effect.target.fingerprint,
      approvalRevision: effect.approvalRevision, step: effect.step, buildId: build.buildId, systemId: build.systemId,
      revisionId: build.systemRevisionId, state: build.status, cancellationAccepted: build.status === "cancelled"};
    freeze(result); return result;
  }
  return Object.freeze({
    async cancel(incoming: unknown, buildId: string, isCurrent: () => boolean) {
      const current = lifetime(isCurrent);
      try {
        const query = captureStructuredHeadlessSystemBuildStepQuery(incoming);
        if (!isHeadlessHostIncarnationId(buildId)) return {kind: "denied"} as const;
        const result = await transaction(async owner => {
          const selected = await select(owner, query, buildId, current); if (!selected) return;
          const allowed = async () => {if (!current() || await authorize(owner, selected.effect.target, selected.effect.request) !== true || !current())
            throw Error("Original build control ended.");};
          await allowed();
          if (selected.build.status === "queued" || selected.build.status === "running") {
            const cancelled = await new CancelSystemBuildUseCase(selected.repository).execute({workspaceId: query.target.scope.workspaceId,
              buildId: selected.build.buildId, actorId: query.target.scope.principalId});
            if (!cancelled.ok) throw Error("Original build cancellation is unconfirmed.");
            selected.build = cancelled.value;
          }
          await allowed(); return value(selected);
        }, () => {if (!current()) throw Error("Original build control ended.");});
        return result && current() ? {kind: "observed" as const, value: result} : {kind: "denied" as const};
      } catch {return {kind: current() ? "unconfirmed" as const : "denied" as const};}
    },
    /** Actual owned/stable read publication proof, never a second Cancel. */
    async matches(owner: StructuredDocumentStore, incoming: unknown, buildId: string,
      expected: HeadlessSystemBuildCancellationValue, isCurrent: () => boolean) {
      const current = lifetime(isCurrent);
      try {
        const query = captureStructuredHeadlessSystemBuildStepQuery(incoming), selected = await select(owner, query, buildId, current);
        return Boolean(selected && current() && isDeepStrictEqual(value(selected), expected) &&
          await authorize(owner, selected.effect.target, selected.effect.request) === true && current());
      } catch {return false;}
    },
  });
}
