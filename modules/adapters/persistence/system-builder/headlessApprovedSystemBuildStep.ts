import {isDeepStrictEqual, types} from "node:util";
import type {StructuredDocumentStore} from "../shared";
import type {HeadlessPlanReviewTarget} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import {captureHeadlessAssetPlanningMethod as capture, copyHeadlessAssetPlanningData as copy,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {headlessPreparedSystemBuildForPlan, type HeadlessSystemBuildPlanRequest, type HeadlessPreparedSystemBuild} from "../../../contracts/headless";
import {readStructuredApprovedPlan, fenceStructuredApprovedPlan} from "./createStructuredHeadlessPlanReviewRepository";
import {hasStructuredHeadlessPriorStepReceipts, type OwnedSystemTestPlanSteps} from "./createStructuredHeadlessPlanStepOperationStore";
import {captureStructuredHeadlessSystemBuildStepQuery, captureStructuredHeadlessSystemBuildAttemptEffect,
  inspectStructuredHeadlessSystemBuildAttempt, type HeadlessSystemBuildStepQuery, type HeadlessSystemBuildAttemptEffect} from "./createStructuredHeadlessSystemBuildAttemptStore";

export type ApprovedSystemBuildPolicy = (owner: StructuredDocumentStore, target: HeadlessPlanReviewTarget,
  request?: HeadlessSystemBuildPlanRequest) => Promise<boolean>;
export type ApprovedSystemBuildPreparation = (owner: StructuredDocumentStore, request: HeadlessSystemBuildPlanRequest,
  scope: HeadlessOperationScope, isCurrent: () => boolean) => Promise<HeadlessPreparedSystemBuild | undefined>;

/** Original decision/receipt metadata only. No caller may supply the selected
 * build contents, and this owner cannot start a builder or install a runtime. */
export function createStructuredApprovedSystemBuildStep(options: {
  readonly documents: StructuredDocumentStore;
  readonly authorize: ApprovedSystemBuildPolicy;
  readonly prepare: ApprovedSystemBuildPreparation;
  readonly rootDirectory: string;
  readonly now?: () => number;
  readonly systemTests?: OwnedSystemTestPlanSteps;
}) {
  if (types.isProxy(options)) throw Error("Approved System build is unavailable.");
  const row = readStrictPassiveRecord(options, ["documents", "authorize", "prepare", "rootDirectory", "now", "systemTests"]);
  const documents = row.documents as StructuredDocumentStore;
  if (!documents || types.isProxy(documents)) throw Error("Approved System build storage is unavailable.");
  const transaction = capture<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(documents, "runInOwnedTransaction"),
    authorize = capture<ApprovedSystemBuildPolicy>(options, "authorize"), prepare = capture<ApprovedSystemBuildPreparation>(options, "prepare"),
    clock = capture<() => number>(options, "now"),
    readTestOutcome = capture<OwnedSystemTestPlanSteps["readOutcome"]>(row.systemTests, "readOutcome");
  if (documents.organizationId !== undefined || !transaction || !authorize || !prepare || typeof row.rootDirectory !== "string" || !row.rootDirectory ||
      row.now !== undefined && !clock || row.systemTests !== undefined && !readTestOutcome)
    throw Error("Approved System builds require their original root owner and policy.");
  const rootDirectory = row.rootDirectory, now = clock ?? Date.now;
  function time() {
    const value: unknown = now(); if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
    if (!Number.isSafeInteger(value) || (value as number) < 0) throw Error("Approved System build time is unavailable.");
    return value as number;
  }
  function lifetime(check: () => boolean) {
    let live = true, deadline: number | undefined;
    return {current() {try {
      if (!live || typeof check !== "function" || types.isProxy(check)) return live = false;
      const value: unknown = check(); if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
      return live = value === true && (deadline === undefined || time() < deadline);
    } catch {return live = false;}},
      observe(value: number) {if (!Number.isSafeInteger(value) || value < 0) throw Error("Approved System build deadline is unavailable.");
        deadline = deadline === undefined ? value : Math.min(deadline, value);}};
  }
  async function select(owner: StructuredDocumentStore, query: HeadlessSystemBuildStepQuery, life: ReturnType<typeof lifetime>) {
    if (owner.organizationId !== undefined || owner.runInOwnedTransaction !== undefined || !life.current() ||
        await authorize!(owner, query.target) !== true || !life.current()) return;
    const partition = owner.forOrganization(query.target.scope.organizationId);
    const approved = await readStructuredApprovedPlan(partition, query.target, query.approvalRevision, query.step);
    if (!approved) return; life.observe(approved.expiresAt); if (!life.current()) return;
    const request = approved.requests[query.step - 1]; if (!request) return;
    if (request.operation !== "systems.request-build") return {kind: "other" as const, expiresAt: approved.expiresAt};
    const effect = captureStructuredHeadlessSystemBuildAttemptEffect({...query, request});
    if (await authorize!(owner, effect.target, effect.request) !== true || !life.current() ||
        !await hasStructuredHeadlessPriorStepReceipts(partition, effect.target, approved, query.step, query.approvalRevision, time, life.current, rootDirectory,
          readTestOutcome ? (previous, previousStep) => readTestOutcome(partition, effect.target, previous, previousStep, query.approvalRevision, life.current) : undefined) || !life.current()) return;
    return {kind: "build" as const, effect, expiresAt: approved.expiresAt, partition};
  }
  async function exact(owner: StructuredDocumentStore, incoming: unknown, life: ReturnType<typeof lifetime>) {
    const effect = captureStructuredHeadlessSystemBuildAttemptEffect(incoming), {request: _request, ...query} = effect;
    const selected = await select(owner, query, life);
    return selected?.kind === "build" && isDeepStrictEqual(selected.effect, effect) && life.current() ? selected : undefined;
  }
  return Object.freeze({
    /** Read-only publication proof in the caller's actual original owned/stable
     * transaction. No fence write, source recompilation or retry authority. */
    async readAccepted(owner: StructuredDocumentStore, raw: unknown, buildId: string, isCurrent: () => boolean) {
      const life = lifetime(isCurrent);
      try {
        const query = captureStructuredHeadlessSystemBuildStepQuery(raw), selected = await select(owner, query, life);
        if (selected?.kind !== "build" || typeof buildId !== "string" || !buildId || !life.current()) return;
        const state = await inspectStructuredHeadlessSystemBuildAttempt(selected.partition, selected.effect);
        if (state.kind !== "accepted" || state.buildId !== buildId || !life.current() ||
            await authorize(owner, selected.effect.target, selected.effect.request) !== true || !life.current()) return;
        const result = {effect: selected.effect, expiresAt: selected.expiresAt}; freeze(result); return result;
      } catch {return undefined;}
    },
    async read(raw: unknown, isCurrent: () => boolean) {
      const life = lifetime(isCurrent);
      try {
        const query = captureStructuredHeadlessSystemBuildStepQuery(raw);
        const result = await transaction(async owner => {
          const selected = await select(owner, query, life); if (!selected) return {kind: "denied"} as const;
          if (selected.kind === "other") return selected;
          const state = await inspectStructuredHeadlessSystemBuildAttempt(selected.partition, selected.effect);
          if (!life.current()) return {kind: "denied"} as const;
          if (state.kind === "none") {
            const metadata = await prepare(owner, selected.effect.request, selected.effect.target.scope, life.current);
            if (!life.current() || !metadata || !isDeepStrictEqual(copy(metadata), headlessPreparedSystemBuildForPlan(selected.effect.request))) return {kind: "denied"} as const;
          }
          if (await authorize(owner, selected.effect.target, selected.effect.request) !== true || !life.current()) return {kind: "denied"} as const;
          const value = {kind: "build" as const, effect: selected.effect, expiresAt: selected.expiresAt, state}; freeze(value); return value;
        }, () => {if (!life.current()) throw Error("Approved System build ended.");});
        return life.current() ? result : {kind: "denied"} as const;
      } catch {return {kind: "denied"} as const;}
    },
    async authorize(owner: StructuredDocumentStore, incoming: HeadlessSystemBuildAttemptEffect, isCurrent: () => boolean) {
      const life = lifetime(isCurrent);
      try {
        const selected = await exact(owner, incoming, life);
        if (!selected || !await fenceStructuredApprovedPlan(selected.partition, selected.effect.target, selected.effect.approvalRevision) || !life.current()) return {ok: false} as const;
        return {ok: true, expiresAt: selected.expiresAt} as const;
      } catch {return {ok: false} as const;}
    },
    async prepare(owner: StructuredDocumentStore, incoming: HeadlessSystemBuildAttemptEffect, isCurrent: () => boolean) {
      const life = lifetime(isCurrent);
      try {
        const selected = await exact(owner, incoming, life); if (!selected) return;
        const metadata = await prepare(owner, selected.effect.request, selected.effect.target.scope, life.current);
        if (!life.current() || !metadata) return;
        const value = copy(metadata) as typeof metadata; freeze(value);
        return isDeepStrictEqual(value, headlessPreparedSystemBuildForPlan(selected.effect.request)) &&
          await authorize(owner, selected.effect.target, selected.effect.request) === true && life.current() ? value : undefined;
      } catch {return undefined;}
    },
  });
}
