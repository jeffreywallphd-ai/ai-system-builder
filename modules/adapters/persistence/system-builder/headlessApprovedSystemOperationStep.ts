import {isDeepStrictEqual, types} from "node:util";
import type {StructuredDocumentStore} from "../shared";
import type {HeadlessPlanReviewTarget} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as capture,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {headlessPreparedSystemOperationForPlan, type HeadlessPreparedSystemOperation, type HeadlessSystemOperationDraft} from "../../../contracts/headless";
import {readStructuredApprovedPlan, fenceStructuredApprovedPlan} from "./createStructuredHeadlessPlanReviewRepository";
import {captureStructuredHeadlessSystemBuildStepQuery} from "./createStructuredHeadlessSystemBuildAttemptStore";
import {captureStructuredHeadlessSystemOperationEffect, inspectStructuredHeadlessSystemOperationAttempt,
  type HeadlessSystemOperationEffect} from "./createStructuredHeadlessSystemOperationAttemptStore";

export type ApprovedSystemOperationPolicy = (owner: StructuredDocumentStore, target: HeadlessPlanReviewTarget,
  request?: HeadlessSystemOperationDraft) => Promise<boolean>;
export type ApprovedSystemOperationPreparation = (owner: StructuredDocumentStore, effect: HeadlessSystemOperationEffect,
  isCurrent: () => boolean) => Promise<HeadlessPreparedSystemOperation | undefined>;

/** Original standalone stored approval/attempt metadata only. It has no runtime
 * or command port. Its supplied owner never escapes an authorization callback. */
export function createStructuredApprovedSystemOperationStep(options: {
  readonly documents: StructuredDocumentStore; readonly authorize: ApprovedSystemOperationPolicy;
  readonly prepare: ApprovedSystemOperationPreparation; readonly now?: () => number;
}) {
  if (types.isProxy(options)) throw Error("Approved System operation metadata is unavailable.");
  const value = readStrictPassiveRecord(options, ["documents", "authorize", "prepare", "now"]), documents = value.documents as StructuredDocumentStore,
    transaction = capture<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(documents, "runInOwnedTransaction"),
    authorize = capture<ApprovedSystemOperationPolicy>(options, "authorize"), prepare = capture<ApprovedSystemOperationPreparation>(options, "prepare"),
    configuredTime = capture<() => number>(options, "now");
  if (!documents || types.isProxy(documents) || documents.organizationId !== undefined || !transaction || !authorize || !prepare || value.now !== undefined && !configuredTime)
    throw Error("Original root owner and operation policy are required.");
  const clock = configuredTime ?? Date.now;
  const time = () => {const value: unknown = clock(); if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) throw Error("Operation clock is unavailable."); return value;};
  function lifetime(check: () => boolean) {
    let live = true, open = true, deadline: number | undefined;
    return {current() {try {
      if (!live || !open || typeof check !== "function" || types.isProxy(check)) return live = false;
      const result: unknown = check(); if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
      return live = result === true && (deadline === undefined || time() < deadline);
    } catch {return live = false;}}, observe(value: number) {deadline = value;}, close() {open = false;}};
  }
  type Life = ReturnType<typeof lifetime>;
  type Query = ReturnType<typeof captureStructuredHeadlessSystemBuildStepQuery>;
  async function select(owner: StructuredDocumentStore, query: Query, life: Life) {
    if (owner.organizationId !== undefined || owner.runInOwnedTransaction !== undefined || !life.current() ||
        await authorize!(owner, query.target) !== true || !life.current() || query.step !== 1) return;
    const partition = owner.forOrganization(query.target.scope.organizationId),
      approved = await readStructuredApprovedPlan(partition, query.target, query.approvalRevision, query.step);
    if (!approved || approved.requests.length !== 1 || approved.requests[0]?.operation !== "systems.invoke-lifecycle") return;
    life.observe(approved.expiresAt); if (!life.current()) return;
    const effect = captureStructuredHeadlessSystemOperationEffect({...query, request: approved.requests[0]});
    if (await authorize!(owner, effect.target, effect.request) !== true || !life.current()) return;
    return {effect, partition, expiresAt: approved.expiresAt};
  }
  async function exact(owner: StructuredDocumentStore, raw: unknown, life: Life) {
    const effect = captureStructuredHeadlessSystemOperationEffect(raw), {request: _request, ...query} = effect,
      selected = await select(owner, query, life);
    return selected && isDeepStrictEqual(selected.effect, effect) && life.current() ? selected : undefined;
  }
  return Object.freeze({
    async read(raw: unknown, check: () => boolean) {
      const life = lifetime(check);
      try {
        const query = captureStructuredHeadlessSystemBuildStepQuery(raw), result = await transaction(async owner => {
          const selected = await select(owner, query, life); if (!selected) return;
          const state = await inspectStructuredHeadlessSystemOperationAttempt(selected.partition, selected.effect, time());
          if (!life.current() || state.kind === "expired") return;
          if (state.kind === "none") {
            const prepared = await prepare(owner, selected.effect, life.current);
            if (!life.current() || !prepared || !isDeepStrictEqual(copy(prepared), headlessPreparedSystemOperationForPlan(selected.effect.request))) return;
          }
          if (await authorize(owner, selected.effect.target, selected.effect.request) !== true || !life.current()) return;
          const result = {effect: selected.effect, expiresAt: selected.expiresAt, state}; freeze(result); return result;
        }, () => {if (!life.current()) throw Error("Operation approval ended.");});
        return life.current() ? result : undefined;
      } catch {return undefined;} finally {life.close();}
    },
    async authorize(owner: StructuredDocumentStore, raw: unknown, check: () => boolean) {
      const life = lifetime(check);
      try {
        const selected = await exact(owner, raw, life);
        return Boolean(selected && await fenceStructuredApprovedPlan(selected.partition, selected.effect.target, selected.effect.approvalRevision) && life.current());
      } catch {return false;} finally {life.close();}
    },
    async prepare(owner: StructuredDocumentStore, raw: unknown, check: () => boolean) {
      const life = lifetime(check);
      try {
        const selected = await exact(owner, raw, life); if (!selected) return;
        const value = await prepare(owner, selected.effect, life.current);
        if (!life.current() || !value || !isDeepStrictEqual(copy(value), headlessPreparedSystemOperationForPlan(selected.effect.request)) ||
            await authorize(owner, selected.effect.target, selected.effect.request) !== true || !life.current()) return;
        const result = copy(value) as HeadlessPreparedSystemOperation; freeze(result); return result;
      } catch {return undefined;} finally {life.close();}
    },
    /** Point-read-only current approval/attempt proof for stable publication.
     * No source preparation or execution-fence write occurs on this path. */
    async readAccepted(owner: StructuredDocumentStore, raw: unknown, check: () => boolean) {
      const life = lifetime(check);
      try {
        const selected = await exact(owner, raw, life); if (!selected) return;
        const state = await inspectStructuredHeadlessSystemOperationAttempt(selected.partition, selected.effect, time());
        if (state.kind !== "accepted" || !life.current() || await authorize(owner, selected.effect.target, selected.effect.request) !== true || !life.current()) return;
        const result = {effect: selected.effect, state, expiresAt: selected.expiresAt}; freeze(result); return result;
      } catch {return undefined;} finally {life.close();}
    },
  });
}
