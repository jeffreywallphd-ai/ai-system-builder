import {isDeepStrictEqual, types} from "node:util";
import type {StructuredDocumentStore} from "../shared";
import type {HeadlessPlanReviewTarget} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import {copyHeadlessAssetPlanningData as copy, freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {originalModelMethod, observeOriginalModelPromise} from "../../../application/use-cases/model/original-model-task-support";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {readHeadlessModelImageApprovalRequest, type HeadlessModelImageApprovalRequest} from "../../../contracts/headless";
import {readStructuredApprovedPlan, fenceStructuredApprovedPlan} from "./createStructuredHeadlessPlanReviewRepository";
import {hasStructuredHeadlessPriorStepReceipts, type OwnedSystemTestPlanSteps} from "./createStructuredHeadlessPlanStepOperationStore";
import {captureHeadlessImageStepQuery, captureHeadlessImageTaskEffect, captureHeadlessImageTaskState, inspectStructuredHeadlessImageTask,
  type HeadlessImageStepQuery, type HeadlessImageTaskEffect} from "./createStructuredHeadlessImageTaskStore";

export type ApprovedImageStepPolicy = (owner: StructuredDocumentStore, target: HeadlessPlanReviewTarget,
  request?: HeadlessModelImageApprovalRequest) => Promise<boolean>;
export type ApprovedImageStepMetadata = (owner: StructuredDocumentStore, request: HeadlessModelImageApprovalRequest,
  scope: HeadlessOperationScope, isCurrent: () => boolean) => Promise<HeadlessModelImageApprovalRequest | undefined>;
const unavailable = () => new Error("The approved image step is unavailable.");
export type ApprovedImageStepRead = {readonly kind: "denied"} | {readonly kind: "other"; readonly expiresAt: number}
  | {readonly kind: "image"; readonly effect: HeadlessImageTaskEffect; readonly expiresAt: number;
      readonly state: Awaited<ReturnType<typeof inspectStructuredHeadlessImageTask>>};

/** Original approval/causal metadata only. Neither caller-selected contents nor
 * a recorded receipt can start a model. Native/file work is outside these
 * retriable platform transactions, under the original installed producer. */
export function createStructuredApprovedImageStep(options: {readonly documents: StructuredDocumentStore;
  readonly authorize: ApprovedImageStepPolicy; readonly prepare: ApprovedImageStepMetadata;
  readonly rootDirectory: string; readonly now?: () => number; readonly systemTests?: OwnedSystemTestPlanSteps}) {
  if (types.isProxy(options)) throw unavailable();
  const keys = ["documents", "authorize", "prepare", "rootDirectory", "now", "systemTests"];
  const values = readStrictPassiveRecord(options, keys), documents = values.documents as StructuredDocumentStore;
  const transaction = originalModelMethod(documents, "runInOwnedTransaction", unavailable),
    authorize = originalModelMethod(options, "authorize", unavailable), prepare = originalModelMethod(options, "prepare", unavailable),
    suppliedClock = values.now === undefined ? undefined : originalModelMethod(options, "now", unavailable),
    testReader = values.systemTests === undefined ? undefined : originalModelMethod(values.systemTests as OwnedSystemTestPlanSteps, "readOutcome", unavailable);
  if (!transaction || !authorize || !prepare || documents.organizationId !== undefined ||
      typeof values.rootDirectory !== "string" || !values.rootDirectory || values.now !== undefined && !suppliedClock ||
      values.systemTests !== undefined && !testReader) throw unavailable();
  const clock = suppliedClock ?? Date.now, rootDirectory = values.rootDirectory;
  const structure = () => {
    const row = readStrictPassiveRecord(options, keys);
    if (Object.keys(row).length !== Object.keys(values).length || Object.keys(values).some(key => row[key] !== values[key]) ||
        originalModelMethod(documents, "runInOwnedTransaction", unavailable) !== transaction ||
        originalModelMethod(options, "authorize", unavailable) !== authorize || originalModelMethod(options, "prepare", unavailable) !== prepare ||
        suppliedClock && originalModelMethod(options, "now", unavailable) !== suppliedClock ||
        testReader && originalModelMethod(values.systemTests as OwnedSystemTestPlanSteps, "readOutcome", unavailable) !== testReader) throw unavailable();
  };
  const observe = async <T>(raw: unknown): Promise<{value: T}> => {
    const pending = observeOriginalModelPromise(raw, value => ({ok: true, value}), () => ({ok: false}));
    if (!pending || Object.getOwnPropertyDescriptor(raw, "then")) throw unavailable();
    const box = await pending as {ok: boolean; value?: unknown};
    if (!box.ok) throw unavailable(); return {value: box.value as T};
  };
  const time = () => {structure(); const value: unknown = Reflect.apply(clock, options, []);
    if (!Number.isSafeInteger(value) || (value as number) < 0) {observeOriginalModelPromise(value, () => undefined, () => undefined); throw unavailable();}
    structure(); return value as number;};
  function lifetime(check: () => boolean) {
    let live = true, deadline: number | undefined;
    return {current() {try {
      structure(); if (!live || typeof check !== "function" || types.isProxy(check)) return live = false;
      const timely = deadline === undefined || time() < deadline;
      if (!timely || !live) return live = false;
      const value: unknown = check(); if (value !== true) {observeOriginalModelPromise(value, () => undefined, () => undefined); return live = false;}
      structure(); return live;
    } catch {return live = false;}}, observe(expiresAt: number) {
      if (!Number.isSafeInteger(expiresAt) || expiresAt < 0) throw unavailable();
      deadline = deadline === undefined ? expiresAt : Math.min(deadline, expiresAt);
    }};
  }
  async function allowed(owner: StructuredDocumentStore, target: HeadlessPlanReviewTarget,
    life: ReturnType<typeof lifetime>, request?: HeadlessModelImageApprovalRequest) {
    if (!life.current()) throw unavailable();
    const result = (await observe<boolean>(Reflect.apply(authorize!, options, [owner, target, request]))).value;
    if (result !== true || !life.current()) throw unavailable();
  }
  async function select(owner: StructuredDocumentStore, query: HeadlessImageStepQuery, life: ReturnType<typeof lifetime>) {
    if (types.isProxy(owner) || owner.organizationId !== undefined || owner.runInOwnedTransaction !== undefined) return;
    await allowed(owner, query.target, life);
    const partition = owner.forOrganization(query.target.scope.organizationId);
    const approved = await readStructuredApprovedPlan(partition, query.target, query.approvalRevision, query.step);
    if (!approved) return; life.observe(approved.expiresAt); if (!life.current()) return;
    const request = approved.requests[query.step - 1]; if (!request) return;
    if (request.operation !== "models.generate-image") return {kind: "other" as const, expiresAt: approved.expiresAt};
    const effect = captureHeadlessImageTaskEffect({...query, request});
    await allowed(owner, query.target, life, effect.request);
    const prior = await hasStructuredHeadlessPriorStepReceipts(partition, effect.target, approved, query.step, query.approvalRevision, time, life.current,
      rootDirectory, testReader ? (request, step) => Reflect.apply(testReader, values.systemTests,
        [partition, effect.target, request, step, query.approvalRevision, life.current]) as Promise<boolean> : undefined,
      async (request, step) => {
        if (!life.current()) return false;
        const row = await inspectStructuredHeadlessImageTask(partition, {...query, request, step});
        return row.kind === "accepted" && life.current();
      });
    if (!prior || !life.current()) return;
    await allowed(owner, query.target, life, effect.request);
    return {kind: "image" as const, effect, expiresAt: approved.expiresAt, partition};
  }
  async function exact(owner: StructuredDocumentStore, raw: unknown, life: ReturnType<typeof lifetime>) {
    const effect = captureHeadlessImageTaskEffect(raw), {request: _request, ...query} = effect;
    const selected = await select(owner, query, life);
    return selected?.kind === "image" && isDeepStrictEqual(selected.effect, effect) && life.current() ? selected : undefined;
  }
  async function compile(owner: StructuredDocumentStore, effect: HeadlessImageTaskEffect, life: ReturnType<typeof lifetime>) {
    if (!life.current()) return;
    const raw = (await observe<unknown>(Reflect.apply(prepare!, options, [owner, effect.request, effect.target.scope, life.current]))).value;
    if (!life.current()) return;
    const parsed = readHeadlessModelImageApprovalRequest(copy(raw), effect.target.hostIncarnationId);
    if (!parsed.ok || !isDeepStrictEqual(parsed.request, effect.request)) return;
    await allowed(owner, effect.target, life, effect.request); return parsed.request;
  }
  return Object.freeze({
    async read(raw: unknown, isCurrent: () => boolean): Promise<ApprovedImageStepRead> {
      const life = lifetime(isCurrent);
      try {
        const query = captureHeadlessImageStepQuery(raw);
        const result = (await observe<unknown>(Reflect.apply(transaction, documents, [async (owner: StructuredDocumentStore) => {
          const selected = await select(owner, query, life); if (!selected) return {kind: "denied"} as const;
          if (selected.kind === "other") return selected;
          const state = await inspectStructuredHeadlessImageTask(selected.partition, selected.effect);
          if (!life.current() || state.kind === "none" && !await compile(owner, selected.effect, life)) return {kind: "denied"} as const;
          await allowed(owner, selected.effect.target, life, selected.effect.request);
          const result = {kind: "image" as const, effect: selected.effect, expiresAt: selected.expiresAt, state}; freeze(result); return result;
        }, () => {if (!life.current()) throw unavailable();}]))).value;
        const row = readStrictPassiveRecord(copy(result), ["kind", "effect", "expiresAt", "state"]);
        if (row.kind === "denied") {if (Object.keys(row).length !== 1) throw unavailable(); return {kind: "denied"};}
        if (!Number.isSafeInteger(row.expiresAt) || (row.expiresAt as number) < 0) throw unavailable();
        life.observe(row.expiresAt as number); if (!life.current()) return {kind: "denied"};
        if (row.kind === "other") {if (Object.keys(row).length !== 2) throw unavailable(); return {kind: "other", expiresAt: row.expiresAt as number};}
        if (row.kind !== "image" || Object.keys(row).length !== 4) throw unavailable();
        const effect = captureHeadlessImageTaskEffect(row.effect), {request: _request, ...actualQuery} = effect;
        if (!isDeepStrictEqual(actualQuery, query)) throw unavailable();
        const safe = {kind: "image" as const, effect, expiresAt: row.expiresAt as number, state: captureHeadlessImageTaskState(row.state)};
        freeze(safe); return life.current() ? safe : {kind: "denied"};
      } catch {return {kind: "denied"} as const;}
    },
    async authorize(owner: StructuredDocumentStore, raw: HeadlessImageTaskEffect, isCurrent: () => boolean) {
      const life = lifetime(isCurrent);
      try {
        const selected = await exact(owner, raw, life);
        if (!selected || !await fenceStructuredApprovedPlan(selected.partition, selected.effect.target, selected.effect.approvalRevision) || !life.current()) return {ok: false} as const;
        await allowed(owner, selected.effect.target, life, selected.effect.request);
        return {ok: true, expiresAt: selected.expiresAt} as const;
      } catch {return {ok: false} as const;}
    },
    async prepare(owner: StructuredDocumentStore, raw: HeadlessImageTaskEffect, isCurrent: () => boolean) {
      const life = lifetime(isCurrent);
      try {const selected = await exact(owner, raw, life); if (!selected) return;
        return await compile(owner, selected.effect, life);
      } catch {return;}
    },
  });
}
