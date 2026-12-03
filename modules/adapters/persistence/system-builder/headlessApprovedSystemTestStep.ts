import {types} from "node:util";
import type {StructuredDocumentStore} from "../shared";
import type {HeadlessPlanReviewTarget} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import {captureHeadlessAssetPlanningMethod as capture,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import type {HeadlessSystemTestPlanRequest} from "../../../contracts/headless";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {readStructuredApprovedPlan, fenceStructuredApprovedPlan} from "./createStructuredHeadlessPlanReviewRepository";
import {hasStructuredHeadlessPriorStepReceipts} from "./createStructuredHeadlessPlanStepOperationStore";
import {captureStructuredHeadlessSystemBuildStepQuery} from "./createStructuredHeadlessSystemBuildAttemptStore";
import {captureSystemTestTaskEffect, inspectStructuredSystemTestTask, recordQueuedStructuredSystemTestTask,
  type SystemTestTaskEffect} from "./createStructuredHeadlessSystemTestTaskStore";

export type SystemTestStepQuery = Omit<SystemTestTaskEffect, "request">;
export type ApprovedSystemTestPolicy = (owner: StructuredDocumentStore, target: HeadlessPlanReviewTarget,
  request?: HeadlessSystemTestPlanRequest) => Promise<boolean>;
export type ApprovedSystemTestValidation = (owner: StructuredDocumentStore, effect: SystemTestTaskEffect,
  isCurrent: () => boolean) => Promise<boolean>;

/** Original decision/receipt/intent ownership only. Callers cannot supply the
 * selected request. No runner, artifact IO, feature initialization or public
 * capability exists here. The execution owner must establish actual custody. */
export function createStructuredApprovedSystemTestStep(options: {
  readonly documents: StructuredDocumentStore; readonly rootDirectory: string;
  readonly authorize: ApprovedSystemTestPolicy; readonly validate: ApprovedSystemTestValidation; readonly now?: () => number;
}) {
  if (types.isProxy(options)) throw Error("Approved System tests are unavailable.");
  const raw = readStrictPassiveRecord(options, ["documents", "rootDirectory", "authorize", "validate", "now"]), documents = raw.documents as StructuredDocumentStore;
  if (!documents || types.isProxy(documents)) throw Error("Approved System-test storage is unavailable.");
  const transaction = capture<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(documents, "runInOwnedTransaction"),
    authorize = capture<ApprovedSystemTestPolicy>(options, "authorize"), validate = capture<ApprovedSystemTestValidation>(options, "validate"),
    configuredClock = capture<() => number>(options, "now");
  if (documents.organizationId !== undefined || !transaction || !authorize || !validate || typeof raw.rootDirectory !== "string" || !raw.rootDirectory ||
      raw.now !== undefined && !configuredClock) throw Error("Approved System tests require the original root owner and policy.");
  const rootDirectory = raw.rootDirectory, clock = configuredClock ?? Date.now;
  function time() {
    const value: unknown = clock(); if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
    if (!Number.isSafeInteger(value) || (value as number) < 1) throw Error("Approved System-test time is unavailable."); return value as number;
  }
  function lifetime(check: () => boolean) {
    let live = true, deadline: number | undefined;
    return {current() {try {
      if (!live || typeof check !== "function" || types.isProxy(check)) return live = false;
      const value: unknown = check(); if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
      return live = value === true && (deadline === undefined || time() < deadline);
    } catch {return live = false;}}, observe(value: number) {
      if (!Number.isSafeInteger(value) || value < 1) throw Error("Approved System-test deadline is unavailable.");
      deadline = deadline === undefined ? value : Math.min(deadline, value);
    }};
  }
  async function select(owner: StructuredDocumentStore, query: SystemTestStepQuery, life: ReturnType<typeof lifetime>) {
    const forOrganization = capture<StructuredDocumentStore["forOrganization"]>(owner, "forOrganization");
    if (owner.organizationId !== undefined || owner.runInOwnedTransaction !== undefined || !forOrganization || !life.current() ||
        await authorize!(owner, query.target) !== true || !life.current()) return;
    const partition = forOrganization(query.target.scope.organizationId);
    if (partition.organizationId !== query.target.scope.organizationId) return;
    const approved = await readStructuredApprovedPlan(partition, query.target, query.approvalRevision, query.step);
    if (!approved) return; life.observe(approved.expiresAt); if (!life.current()) return;
    const request = approved.requests[query.step - 1]; if (!request) return;
    if (request.operation !== "systems.test-build") return {kind: "other" as const, expiresAt: approved.expiresAt};
    const effect = captureSystemTestTaskEffect({...query, request});
    if (await authorize!(owner, effect.target, effect.request) !== true || !life.current()) return;
    const precedingTestOutcome = async (previous: HeadlessSystemTestPlanRequest, step: number) => {
      const result = await inspectStructuredSystemTestTask(partition, {target: effect.target, approvalRevision: effect.approvalRevision, step, request: previous});
      // Ordering proof only. This does not claim test success, authorize another
      // action, adopt pending work or satisfy a publication/release quality gate.
      return result.kind === "recorded" && result.record.task.state !== "queued" && result.record.task.state !== "running" && result.record.task.state !== "unconfirmed";
    };
    if (!await hasStructuredHeadlessPriorStepReceipts(partition, effect.target, approved, query.step, query.approvalRevision,
      time, life.current, rootDirectory, precedingTestOutcome) || !life.current()) return;
    return {kind: "test" as const, effect, expiresAt: approved.expiresAt, partition};
  }
  return Object.freeze({
    async read(rawQuery: unknown, isCurrent: () => boolean) {
      const life = lifetime(isCurrent);
      try {
        const query = captureStructuredHeadlessSystemBuildStepQuery(rawQuery);
        const value = await transaction(async owner => {
          const selected = await select(owner, query, life);
          if (!selected || !life.current()) return {kind: "denied" as const};
          if (selected.kind === "other") return selected;
          const state = await inspectStructuredSystemTestTask(selected.partition, selected.effect);
          if (!life.current() || state.kind === "absent" && await validate(owner, selected.effect, life.current) !== true || !life.current() ||
              await authorize(owner, selected.effect.target, selected.effect.request) !== true || !life.current()) return {kind: "denied" as const};
          const result = {kind: "test" as const, effect: selected.effect, expiresAt: selected.expiresAt, state}; freeze(result); return result;
        }, () => {if (!life.current()) throw Error("Approved System test ended.");});
        return life.current() ? value : {kind: "denied" as const};
      } catch {return {kind: "denied" as const};}
    },
    /** New metadata intent commits with its exact original approval fence. The
     * private result is not outward disclosure permission or backend acceptance.
     * Once commit is confirmed, a caller's disappearing reply cannot erase it. */
    async record(rawQuery: unknown, isCurrent: () => boolean) {
      const life = lifetime(isCurrent); let writeAttempted = false;
      try {
        const query = captureStructuredHeadlessSystemBuildStepQuery(rawQuery);
        return await transaction(async owner => {
          const selected = await select(owner, query, life);
          if (!selected || !life.current()) return {kind: "denied" as const};
          if (selected.kind === "other") return selected;
          const existing = await inspectStructuredSystemTestTask(selected.partition, selected.effect);
          if (!life.current()) return {kind: "denied" as const};
          if (existing.kind === "recorded") {
            if (await authorize(owner, selected.effect.target, selected.effect.request) !== true || !life.current()) return {kind: "denied" as const};
            return {kind: "recorded" as const, effect: selected.effect, expiresAt: selected.expiresAt, record: existing.record};
          }
          if (await validate(owner, selected.effect, life.current) !== true || !life.current() ||
              await authorize(owner, selected.effect.target, selected.effect.request) !== true || !life.current() ||
              !await fenceStructuredApprovedPlan(selected.partition, selected.effect.target, selected.effect.approvalRevision) || !life.current()) return {kind: "denied" as const};
          writeAttempted = true;
          const value = await recordQueuedStructuredSystemTestTask(selected.partition, selected.effect, time());
          if (!life.current() || await authorize(owner, selected.effect.target, selected.effect.request) !== true || !life.current())
            throw Error("Approved System-test intent ended.");
          if (value.kind === "capacity") return value;
          const result = {...value, effect: selected.effect, expiresAt: selected.expiresAt}; freeze(result); return result;
        }, () => {if (!life.current()) throw Error("Approved System-test intent ended.");});
      } catch {return {kind: writeAttempted ? "unconfirmed" as const : "denied" as const};}
    },
    /** Original accepted-plan publication check in the caller's actual current
     * owned/stable transaction. This never fences, recompiles or starts work. */
    async readRecorded(owner: StructuredDocumentStore, rawQuery: unknown, taskId: string, isCurrent: () => boolean) {
      const life = lifetime(isCurrent);
      try {
        const query = captureStructuredHeadlessSystemBuildStepQuery(rawQuery), selected = await select(owner, query, life);
        if (selected?.kind !== "test" || !life.current()) return;
        const state = await inspectStructuredSystemTestTask(selected.partition, selected.effect);
        if (state.kind !== "recorded" || state.record.task.taskId !== taskId || !life.current() ||
            await authorize(owner, selected.effect.target, selected.effect.request) !== true || !life.current()) return;
        const result = {effect: selected.effect, expiresAt: selected.expiresAt, record: state.record}; freeze(result); return result;
      } catch {return undefined;}
    },
  });
}
