import {isDeepStrictEqual, types} from "node:util";
import type {StructuredDocumentStore, DocumentMutationPolicyReader} from "../shared";
import type {HeadlessPlanReviewTarget} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import {captureOriginalModelData, originalModelMethod, observeOriginalModelPromise} from "../../../application/use-cases/model/original-model-task-support";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {readHeadlessModelImageImportPlanRequest, type HeadlessModelImageImportPlanRequest} from "../../../contracts/headless";
import {readStructuredApprovedPlan, fenceStructuredApprovedPlan} from "./createStructuredHeadlessPlanReviewRepository";
import {hasStructuredHeadlessPriorStepReceipts, type OwnedSystemTestPlanSteps} from "./createStructuredHeadlessPlanStepOperationStore";
import {captureHeadlessImageStepQuery, type HeadlessImageStepQuery} from "./createStructuredHeadlessImageTaskStore";

export interface ApprovedImageImportEffect extends HeadlessImageStepQuery {readonly request: HeadlessModelImageImportPlanRequest;}
export type ApprovedImageImportPolicy = (owner: DocumentMutationPolicyReader, target: HeadlessPlanReviewTarget,
  request?: HeadlessModelImageImportPlanRequest) => Promise<boolean>;
export type ApprovedImageImportMetadata = (owner: DocumentMutationPolicyReader, request: HeadlessModelImageImportPlanRequest,
  scope: HeadlessOperationScope, isCurrent: () => boolean) => Promise<HeadlessModelImageImportPlanRequest | undefined>;
const unavailable = () => Error("The approved image import is unavailable.");
export function captureApprovedImageImportEffect(raw: unknown): ApprovedImageImportEffect {
  const row = readStrictPassiveRecord(captureOriginalModelData(raw, unavailable), ["target", "approvalRevision", "step", "request"]);
  if (Object.keys(row).length !== 4) throw unavailable();
  const query = captureHeadlessImageStepQuery({target: row.target, approvalRevision: row.approvalRevision, step: row.step});
  const parsed = readHeadlessModelImageImportPlanRequest(row.request, query.target.hostIncarnationId);
  if (!parsed.ok || parsed.request.input.workspaceId !== query.target.scope.workspaceId) throw unavailable();
  return Object.freeze({...query, request: parsed.request});
}

/** Current original decision metadata only. A selected step grants no file,
 * catalog, image or retry capability. Read-only guards use the supplied actual
 * attempt-local reader; they never open a nested platform transaction. */
export function createStructuredApprovedImageImportStep(options: {
  readonly documents: StructuredDocumentStore; readonly rootDirectory: string;
  readonly authorize: ApprovedImageImportPolicy; readonly prepare: ApprovedImageImportMetadata;
  readonly readImportOutcome: (owner: StructuredDocumentStore, effect: ApprovedImageImportEffect, isCurrent: () => boolean) => Promise<boolean>;
  readonly now?: () => number; readonly systemTests?: OwnedSystemTestPlanSteps;
  /** Private original command IO join. Never deserialized from request data. */
  readonly observeTransaction?: (action: () => unknown) => Promise<{value: unknown}>;
}) {
  if (types.isProxy(options)) throw unavailable();
  const keys = ["documents", "rootDirectory", "authorize", "prepare", "readImportOutcome", "now", "systemTests", "observeTransaction"];
  const values = readStrictPassiveRecord(options, keys), documents = options.documents;
  const transaction = originalModelMethod(documents, "runInOwnedTransaction", unavailable),
    policy = originalModelMethod(options, "authorize", unavailable), prepare = originalModelMethod(options, "prepare", unavailable),
    outcome = originalModelMethod(options, "readImportOutcome", unavailable),
    transactionObserver = values.observeTransaction === undefined ? undefined : originalModelMethod(options, "observeTransaction", unavailable),
    clock = values.now === undefined ? Date.now : originalModelMethod(options, "now", unavailable),
    testReader = values.systemTests === undefined ? undefined : originalModelMethod(values.systemTests as OwnedSystemTestPlanSteps, "readOutcome", unavailable);
  if (!transaction || documents.organizationId !== undefined || !policy || !prepare || !outcome || !clock ||
      typeof values.rootDirectory !== "string" || !values.rootDirectory || values.systemTests !== undefined && !testReader ||
      values.observeTransaction !== undefined && !transactionObserver) throw unavailable();
  const structure = () => {
    const row = readStrictPassiveRecord(options, keys);
    if (Object.keys(row).length !== Object.keys(values).length || Object.keys(values).some(key => row[key] !== values[key]) ||
        documents.organizationId !== undefined || originalModelMethod(documents, "runInOwnedTransaction", unavailable) !== transaction ||
        originalModelMethod(options, "authorize", unavailable) !== policy || originalModelMethod(options, "prepare", unavailable) !== prepare ||
        originalModelMethod(options, "readImportOutcome", unavailable) !== outcome ||
        transactionObserver && originalModelMethod(options, "observeTransaction", unavailable) !== transactionObserver ||
        values.now !== undefined && originalModelMethod(options, "now", unavailable) !== clock ||
        testReader && originalModelMethod(values.systemTests as OwnedSystemTestPlanSteps, "readOutcome", unavailable) !== testReader) throw unavailable();
  };
  async function observed(raw: unknown): Promise<{value: unknown}> {
    const wait = observeOriginalModelPromise(raw, value => ({ok: true, value}), () => ({ok: false}));
    if (!wait || Object.getOwnPropertyDescriptor(raw, "then")) throw unavailable();
    const result = await wait as {ok: boolean; value?: unknown}; if (!result.ok) throw unavailable(); return {value: result.value};
  }
  async function observeTransaction(action: () => unknown): Promise<{value: unknown}> {
    if (!transactionObserver) return observed(action());
    const box = (await observed(Reflect.apply(transactionObserver, options, [action]))).value;
    const row = readStrictPassiveRecord(box, ["value"]);
    if (Object.keys(row).length !== 1) throw unavailable();
    return {value: row.value};
  }
  function lifetime(check: () => boolean) {
    let live = true, deadline: number | undefined;
    const time = () => {structure(); const at: unknown = Reflect.apply(clock!, options, []); structure();
      if (!Number.isSafeInteger(at) || (at as number) < 0) {observeOriginalModelPromise(at, () => undefined, () => undefined); throw unavailable();} return at as number;};
    return {time, observe(at: number) {if (!Number.isSafeInteger(at) || at < 0) throw unavailable(); deadline = deadline === undefined ? at : Math.min(deadline, at);},
      current() {try {
        structure(); if (!live || typeof check !== "function" || types.isProxy(check)) return live = false;
        if (deadline !== undefined && time() >= deadline || !live) return live = false;
        const value: unknown = check(); if (value !== true) {observeOriginalModelPromise(value, () => undefined, () => undefined); return live = false;}
        structure(); return live;
      } catch {return live = false;}}};
  }
  async function allowed(owner: DocumentMutationPolicyReader, target: HeadlessPlanReviewTarget,
    life: ReturnType<typeof lifetime>, request?: HeadlessModelImageImportPlanRequest) {
    if (!life.current()) throw unavailable();
    const yes = (await observed(Reflect.apply(policy!, options, [owner, target, request]))).value;
    if (yes !== true || !life.current()) throw unavailable();
  }
  async function selected(owner: DocumentMutationPolicyReader, query: HeadlessImageStepQuery, life: ReturnType<typeof lifetime>) {
    if (owner.organizationId !== undefined || types.isProxy(owner)) return;
    const owned = Object.getOwnPropertyDescriptor(owner, "runInOwnedTransaction");
    if (owned ? !("value" in owned) || owned.value !== undefined : "runInOwnedTransaction" in owner) return;
    await allowed(owner, query.target, life);
    const partition = owner.forOrganization(query.target.scope.organizationId);
    const approved = await readStructuredApprovedPlan(partition, query.target, query.approvalRevision, query.step);
    if (!approved) return; life.observe(approved.expiresAt); if (!life.current()) return;
    const request = approved.requests[query.step - 1]; if (!request) return;
    if (request.operation !== "models.import-images") return {kind: "other" as const, expiresAt: approved.expiresAt};
    const effect = captureApprovedImageImportEffect({...query, request});
    await allowed(owner, query.target, life, request);
    const compiled = (await observed(Reflect.apply(prepare!, options, [owner, request, query.target.scope, life.current]))).value;
    if (!life.current()) return;
    const parsed = readHeadlessModelImageImportPlanRequest(captureOriginalModelData(compiled, unavailable), query.target.hostIncarnationId);
    if (!parsed.ok || !isDeepStrictEqual(parsed.request, request)) return;
    await allowed(owner, query.target, life, request);
    return {kind: "import" as const, effect, expiresAt: approved.expiresAt, approved};
  }
  async function exact(owner: DocumentMutationPolicyReader, raw: unknown, life: ReturnType<typeof lifetime>) {
    const effect = captureApprovedImageImportEffect(raw), {request: _request, ...query} = effect;
    const result = await selected(owner, query, life);
    return result?.kind === "import" && isDeepStrictEqual(result.effect, effect) && life.current() ? result : undefined;
  }
  return Object.freeze({
    async read(raw: unknown, isCurrent: () => boolean) {
      const life = lifetime(isCurrent);
      try {
        const query = captureHeadlessImageStepQuery(raw);
        const result = (await observeTransaction(() => Reflect.apply(transaction, documents, [async (owner: StructuredDocumentStore) => {
          if (owner.organizationId !== undefined || owner.runInOwnedTransaction !== undefined) throw unavailable();
          const result = await selected(owner, query, life); if (!result || result.kind === "other") return result;
          const prior = await hasStructuredHeadlessPriorStepReceipts(owner.forOrganization(query.target.scope.organizationId), query.target, result.approved,
            query.step, query.approvalRevision, life.time, life.current, values.rootDirectory as string,
            testReader ? (request, step) => Reflect.apply(testReader, values.systemTests, [owner.forOrganization(query.target.scope.organizationId), query.target,
              request, step, query.approvalRevision, life.current]) as Promise<boolean> : undefined,
            undefined, (request, step) => Reflect.apply(outcome, options, [owner, captureApprovedImageImportEffect({...query, step, request}), life.current]) as Promise<boolean>);
          if (!prior || !life.current()) return;
          await allowed(owner, query.target, life, result.effect.request);
          return {kind: "import", effect: result.effect, expiresAt: result.expiresAt};
        }, () => {if (!life.current()) throw unavailable();}]))).value;
        if (result === undefined) return {kind: "denied"} as const;
        const row = readStrictPassiveRecord(captureOriginalModelData(result, unavailable), ["kind", "effect", "expiresAt"]);
        life.observe(row.expiresAt as number); if (!life.current()) return {kind: "denied"} as const;
        if (row.kind === "other" && Object.keys(row).length === 2) return {kind: "other", expiresAt: row.expiresAt as number} as const;
        if (row.kind !== "import" || Object.keys(row).length !== 3) throw unavailable();
        const effect = captureApprovedImageImportEffect(row.effect), {request: _request, ...actual} = effect;
        if (!isDeepStrictEqual(actual, query) || !life.current()) throw unavailable();
        return Object.freeze({kind: "import" as const, effect, expiresAt: row.expiresAt as number});
      } catch {return {kind: "denied"} as const;}
    },
    async inspect(owner: DocumentMutationPolicyReader, raw: ApprovedImageImportEffect, isCurrent: () => boolean) {
      const life = lifetime(isCurrent);
      try {const result = await exact(owner, raw, life); return result && life.current() ? {ok: true, expiresAt: result.expiresAt} as const : {ok: false} as const;}
      catch {return {ok: false} as const;}
    },
    async authorize(owner: StructuredDocumentStore, raw: ApprovedImageImportEffect, isCurrent: () => boolean) {
      const life = lifetime(isCurrent);
      try {
        if (owner.runInOwnedTransaction !== undefined) return {ok: false} as const;
        const result = await exact(owner, raw, life); if (!result) return {ok: false} as const;
        if (!await fenceStructuredApprovedPlan(owner.forOrganization(result.effect.target.scope.organizationId), result.effect.target, result.effect.approvalRevision) || !life.current()) return {ok: false} as const;
        await allowed(owner, result.effect.target, life, result.effect.request);
        return {ok: true, expiresAt: result.expiresAt} as const;
      } catch {return {ok: false} as const;}
    },
  });
}
