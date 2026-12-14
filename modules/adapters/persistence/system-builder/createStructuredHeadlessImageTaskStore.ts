import {createHash, randomUUID} from "node:crypto";
import {isDeepStrictEqual, types} from "node:util";
import type {HeadlessPlanReviewTarget} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import {copyHeadlessAssetPlanningData as copy,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {originalModelMethod, observeOriginalModelPromise} from "../../../application/use-cases/model/original-model-task-support";
import {HEADLESS_MAX_BUILD_PLAN_STEPS, isDesktopHeadlessClientId, isHeadlessHostIncarnationId,
  readHeadlessModelImageApprovalRequest, readHeadlessPlanStepRequest,
  type HeadlessModelImageApprovalRequest} from "../../../contracts/headless";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import type {StructuredDocumentStore} from "../shared";
import {HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE} from "./createStructuredHeadlessOperationStore";

const TASKS = "headless/images/plan-tasks", PLANS = "headless/images/plan-task-index";
const ACCEPTED = "headless/images/accepted-task-index", COUNTS = "headless/images/plan-task-counts";
const unavailable = () => new Error("The approved image task is unavailable.");
function fail(): never {throw unavailable();}
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;
const digest = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const nativeId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value) && !hasKnownPassiveCredential(value);
const sha = (raw: unknown) => createHash("sha256").update(JSON.stringify(raw, (_key, item: unknown) =>
  !item || typeof item !== "object" || Array.isArray(item) ? item : Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)))).digest("hex");

export interface HeadlessImageStepQuery {
  readonly target: HeadlessPlanReviewTarget;
  readonly approvalRevision: number;
  readonly step: number;
}
export interface HeadlessImageTaskEffect extends HeadlessImageStepQuery {
  readonly request: HeadlessModelImageApprovalRequest;
}
type ImageTaskHistory = {readonly kind: "accepted"; readonly taskId: string; readonly nativeRequestId: string}
  | {readonly kind: "unconfirmed" | "not-started"; readonly taskId: string};
type ImageTaskAdmission = ImageTaskHistory | {readonly kind: "capacity"} | {readonly kind: "new"; readonly taskId: string};
function admission(raw: unknown): ImageTaskAdmission {
  const row = readStrictPassiveRecord(copy(raw), ["kind", "taskId", "nativeRequestId"]);
  if (row.kind === "capacity") {if (Object.keys(row).length !== 1) fail(); return {kind: "capacity"};}
  if (!isHeadlessHostIncarnationId(row.taskId)) fail();
  if (row.kind === "accepted") {
    if (!nativeId(row.nativeRequestId) || Object.keys(row).length !== 3) fail();
    return {kind: "accepted", taskId: row.taskId, nativeRequestId: row.nativeRequestId};
  }
  if ((row.kind !== "new" && row.kind !== "unconfirmed" && row.kind !== "not-started") || Object.keys(row).length !== 2) fail();
  return {kind: row.kind, taskId: row.taskId};
}
export function captureHeadlessImageTaskState(raw: unknown): ImageTaskHistory | {readonly kind: "none"} {
  const row = readStrictPassiveRecord(copy(raw), ["kind", "taskId", "nativeRequestId"]);
  if (row.kind === "none") {if (Object.keys(row).length !== 1) fail(); return {kind: "none"};}
  const state = admission(row); if (state.kind === "new" || state.kind === "capacity") fail(); return state;
}

/** Routing and request identity are data only. Original approval and platform
 * transaction owners must authorize them before reads or writes. */
export function captureHeadlessImageStepQuery(raw: unknown): HeadlessImageStepQuery {
  const row = readStrictPassiveRecord(copy(raw), ["target", "approvalRevision", "step"]);
  const target = readStrictPassiveRecord(row.target, ["scope", "hostIncarnationId", "fingerprint"]);
  const scope = readStrictPassiveRecord(target.scope, ["organizationId", "workspaceId", "principalId", "registeredClientId"]);
  if (!isOrganizationId(scope.organizationId) || !isWorkspaceId(scope.workspaceId) || !isDesktopHeadlessClientId(scope.registeredClientId) ||
      !isHeadlessHostIncarnationId(target.hostIncarnationId) || !digest(target.fingerprint) ||
      !positive(row.approvalRevision) || !positive(row.step) || row.step > HEADLESS_MAX_BUILD_PLAN_STEPS ||
      typeof scope.principalId !== "string" || !scope.principalId || scope.principalId !== scope.principalId.trim() ||
      scope.principalId.length > 160 || /[\u0000-\u001f\u007f]/.test(scope.principalId) || hasKnownPassiveCredential(scope.principalId)) fail();
  const checked = readHeadlessPlanStepRequest({version: "aisb-headless-v1", operation: "plan.run-step", input: {
    hostIncarnationId: target.hostIncarnationId, workspaceId: scope.workspaceId, fingerprint: target.fingerprint,
    approvalRevision: row.approvalRevision, step: row.step}}, target.hostIncarnationId);
  if (!checked.ok) fail();
  const result = {target: {scope: {organizationId: scope.organizationId, workspaceId: scope.workspaceId,
    principalId: scope.principalId, registeredClientId: scope.registeredClientId}, hostIncarnationId: target.hostIncarnationId,
    fingerprint: target.fingerprint}, approvalRevision: row.approvalRevision, step: row.step};
  freeze(result); return result;
}

export function captureHeadlessImageTaskEffect(raw: unknown): HeadlessImageTaskEffect {
  const row = readStrictPassiveRecord(copy(raw), ["target", "approvalRevision", "step", "request"]);
  const query = captureHeadlessImageStepQuery({target: row.target, approvalRevision: row.approvalRevision, step: row.step});
  const parsed = readHeadlessModelImageApprovalRequest(row.request, query.target.hostIncarnationId);
  if (!parsed.ok || parsed.request.input.workspaceId !== query.target.scope.workspaceId) fail();
  const result = {...query, request: parsed.request}; freeze(result); return result;
}

function identity(effect: HeadlessImageTaskEffect) {
  return {...effect.target.scope, hostIncarnationId: effect.target.hostIncarnationId, fingerprint: effect.target.fingerprint,
    approvalRevision: effect.approvalRevision, step: effect.step, inputDigest: sha(effect.request)};
}
const taskKey = (effect: HeadlessImageTaskEffect) => `${effect.target.scope.workspaceId}/${effect.request.input.idempotencyKey}`;
const planKey = (effect: HeadlessImageTaskEffect) => `${effect.target.scope.workspaceId}/${sha({...effect.target, step: effect.step})}`;
const countKey = (effect: HeadlessImageTaskEffect) => `${effect.target.scope.workspaceId}/${sha([effect.target.scope.principalId, effect.target.scope.registeredClientId])}`;

function decode(raw: unknown, revision: number, effect: HeadlessImageTaskEffect) {
  const row = readStrictPassiveRecord(copy(raw), ["version", "owner", "taskId", "phase", "createdAt", "updatedAt", "nativeRequestId"]);
  const owner = readStrictPassiveRecord(row.owner, Object.keys(identity(effect)));
  const {approvalRevision: prior, ...stored} = owner, {approvalRevision: expected, ...current} = identity(effect);
  if (row.version !== 1 || !isDeepStrictEqual(stored, current) || !positive(prior) || prior > expected ||
      row.phase !== "accepted" && prior !== expected || !isHeadlessHostIncarnationId(row.taskId) ||
      !positive(row.createdAt) || !positive(row.updatedAt) || row.updatedAt < row.createdAt ||
      !(row.phase === "issued" && revision === 1 || (row.phase === "accepted" || row.phase === "not-started") && revision === 2) ||
      (row.phase === "accepted" ? !nativeId(row.nativeRequestId) : row.nativeRequestId !== undefined)) fail();
  return {version: 1 as const, owner, taskId: row.taskId, phase: row.phase as "issued" | "accepted" | "not-started",
    createdAt: row.createdAt, updatedAt: row.updatedAt, ...(row.phase === "accepted" ? {nativeRequestId: row.nativeRequestId as string} : {})};
}

type ImageTaskReadView = Pick<StructuredDocumentStore, "organizationId" | "readDocument" | "runInOwnedTransaction">;
async function read(owner: ImageTaskReadView, effect: HeadlessImageTaskEffect) {
  if (owner.organizationId !== effect.target.scope.organizationId || owner.runInOwnedTransaction) fail();
  const saved = await owner.readDocument(TASKS, taskKey(effect)), planned = await owner.readDocument(PLANS, planKey(effect));
  if (!saved) {if (planned) fail(); return;}
  const row = decode(saved.value, saved.revision, effect);
  const index = {key: effect.request.input.idempotencyKey, ownerDigest: sha(row.owner), taskId: row.taskId};
  if (!planned || planned.revision !== 1 || !isDeepStrictEqual(copy(planned.value), index)) fail();
  const accepted = await owner.readDocument(ACCEPTED, `${effect.target.scope.workspaceId}/${row.taskId}`);
  if (row.phase === "accepted") {
    if (!accepted || accepted.revision !== 1 || !isDeepStrictEqual(copy(accepted.value), {...index, nativeRequestId: row.nativeRequestId})) fail();
  } else if (accepted) fail();
  return row;
}

/** Exact causal metadata only. It never proves a live original invocation,
 * native completion, cleanup, retry authority or image bytes. */
export async function inspectStructuredHeadlessImageTask(owner: ImageTaskReadView, raw: unknown): Promise<ImageTaskHistory | {readonly kind: "none"}> {
  const effect = captureHeadlessImageTaskEffect(raw), row = await read(owner, effect);
  if (!row) return {kind: "none"} as const;
  return row.phase === "accepted" ? {kind: "accepted", taskId: row.taskId, nativeRequestId: row.nativeRequestId!}
    : {kind: row.phase === "not-started" ? "not-started" : "unconfirmed", taskId: row.taskId};
}

export type ApprovedImageTaskPolicy = (owner: StructuredDocumentStore, effect: HeadlessImageTaskEffect) => Promise<boolean>;
export type ApprovedImageTaskMetadata = (owner: StructuredDocumentStore, effect: HeadlessImageTaskEffect,
  isCurrent: () => boolean) => Promise<HeadlessModelImageApprovalRequest | undefined>;

/** Metadata only, through the original platform transaction. Preparation must
 * read metadata only; checkpoint bytes and native work stay outside retriable
 * transactions. Only the newly committed issue returns a live continuation.
 * Accepted rows survive restart as history, never as adopted native custody. */
export function createStructuredHeadlessImageTaskStore(options: {readonly documents: StructuredDocumentStore;
  readonly authorize: ApprovedImageTaskPolicy; readonly prepare: ApprovedImageTaskMetadata; readonly now?: () => number}) {
  if (types.isProxy(options)) fail();
  const values = readStrictPassiveRecord(options, ["documents", "authorize", "prepare", "now"]);
  const documents = values.documents as StructuredDocumentStore;
  const transaction = originalModelMethod(documents, "runInOwnedTransaction", unavailable);
  const authorize = originalModelMethod(options, "authorize", unavailable), prepare = originalModelMethod(options, "prepare", unavailable);
  const suppliedClock = values.now === undefined ? undefined : originalModelMethod(options, "now", unavailable);
  if (!transaction || !authorize || !prepare || values.now !== undefined && !suppliedClock || documents.organizationId !== undefined) fail();
  const clock = suppliedClock ?? Date.now;
  let uncertain = false;
  const structure = () => {
    const current = readStrictPassiveRecord(options, ["documents", "authorize", "prepare", "now"]);
    if (Object.keys(current).length !== Object.keys(values).length || Object.keys(values).some(key => current[key] !== values[key]) ||
        originalModelMethod(documents, "runInOwnedTransaction", unavailable) !== transaction ||
        originalModelMethod(options, "authorize", unavailable) !== authorize || originalModelMethod(options, "prepare", unavailable) !== prepare ||
        suppliedClock && originalModelMethod(options, "now", unavailable) !== suppliedClock) fail();
  };
  const observed = async <T>(raw: unknown): Promise<{value: T}> => {
    const result = observeOriginalModelPromise(raw, value => ({ok: true, value}), () => ({ok: false}));
    if (!result || Object.getOwnPropertyDescriptor(raw, "then")) {uncertain = true; fail();}
    const box = await result as {ok: boolean; value?: unknown};
    if (!box.ok) fail();
    return {value: box.value as T};
  };
  const time = () => {structure(); const value: unknown = Reflect.apply(clock, options, []);
    if (!positive(value)) {observeOriginalModelPromise(value, () => undefined, () => undefined); fail();} structure(); return value;};
  return Object.freeze({async begin(raw: unknown, check: () => boolean) {
    if (uncertain) return {kind: "unconfirmed"} as const;
    let live = true;
    const current = () => {try {
      structure(); if (!live || typeof check !== "function" || types.isProxy(check)) return live = false;
      const result: unknown = check();
      if (result !== true) {observeOriginalModelPromise(result, () => undefined, () => undefined); return live = false;}
      structure(); return true;
    } catch {return live = false;}};
    try {
      const effect = captureHeadlessImageTaskEffect(raw);
      const allowed = async (owner: StructuredDocumentStore) => {
        if (!current()) fail();
        const yes = (await observed<boolean>(Reflect.apply(authorize, options, [owner, effect]))).value;
        if (yes !== true || !current()) fail();
      };
      const exact = async (owner: StructuredDocumentStore) => {
        await allowed(owner);
        const metadata = (await observed<unknown>(Reflect.apply(prepare, options, [owner, effect, current]))).value;
        if (!current()) fail();
        const parsed = readHeadlessModelImageApprovalRequest(copy(metadata), effect.target.hostIncarnationId);
        if (!parsed.ok || !isDeepStrictEqual(parsed.request, effect.request)) fail();
        await allowed(owner);
      };
      const admittedRaw = (await observed<unknown>(
        Reflect.apply(transaction, documents, [async (owner: StructuredDocumentStore) => {
          await allowed(owner);
          const partition = owner.forOrganization(effect.target.scope.organizationId), existing = await inspectStructuredHeadlessImageTask(partition, effect);
          if (existing.kind !== "none") {await allowed(owner); return existing;}
          await exact(owner);
          const count = await partition.readDocument(COUNTS, countKey(effect));
          const used = count ? readStrictPassiveRecord(copy(count.value), ["used"]).used : 0;
          if (!Number.isSafeInteger(used) || (used as number) < 0 || count && count.revision !== used) fail();
          if ((used as number) >= HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE) return {kind: "capacity"} as const;
          const taskId = randomUUID(), at = time(), bound = identity(effect);
          await partition.writeDocument(TASKS, taskKey(effect), {version: 1, owner: bound, taskId, phase: "issued", createdAt: at, updatedAt: at}, {expectedRevision: 0});
          await partition.writeDocument(PLANS, planKey(effect), {key: effect.request.input.idempotencyKey, ownerDigest: sha(bound), taskId}, {expectedRevision: 0});
          await partition.writeDocument(COUNTS, countKey(effect), {used: (used as number) + 1}, {expectedRevision: count?.revision ?? 0});
          await allowed(owner); return {kind: "new", taskId} as const;
        }, () => {if (!current()) fail();}]))).value;
      const admitted = admission(admittedRaw);
      if (!current()) return {kind: "denied"} as const;
      if (admitted.kind !== "new") return admitted;
      const taskId = admitted.taskId;
      let unused = true;
      const record = async (requestId?: string) => {
        structure();
        return (await observed<boolean>(Reflect.apply(transaction, documents, [async (owner: StructuredDocumentStore) => {
          structure(); const partition = owner.forOrganization(effect.target.scope.organizationId), row = await read(partition, effect);
          if (!row || row.phase !== "issued" || row.taskId !== taskId) return false;
          const at = time(); if (at < row.updatedAt) fail();
          const updated = {...row, phase: requestId ? "accepted" : "not-started", updatedAt: at, ...(requestId ? {nativeRequestId: requestId} : {})};
          await partition.writeDocument(TASKS, taskKey(effect), updated, {expectedRevision: 1});
          if (requestId) await partition.writeDocument(ACCEPTED, `${effect.target.scope.workspaceId}/${taskId}`,
            {key: effect.request.input.idempotencyKey, ownerDigest: sha(row.owner), taskId, nativeRequestId: requestId}, {expectedRevision: 0});
          structure(); return true;
        }, structure]))).value === true;
      };
      return Object.freeze({kind: "new" as const, taskId,
        /** Original accepted outcome only; recording history grants no current
         * disclosure or model permission and can finish after caller revocation. */
        async accept(requestId: unknown) {
          if (!unused) return false; unused = false;
          if (!nativeId(requestId)) return false;
          try {return await record(requestId);} catch {return false;}
        },
        /** A private original call's unused-preparation fact only. This terminal
         * declaration cannot reset the issue or release a native/model lease. */
        async finishNoStart(confirmedUnused: () => boolean) {
          if (!unused) return false; unused = false;
          try {structure(); if (typeof confirmedUnused !== "function" || types.isProxy(confirmedUnused)) return false;
            const result: unknown = confirmedUnused();
            if (result !== true) {observeOriginalModelPromise(result, () => undefined, () => undefined); return false;}
            structure(); return await record();
          } catch {return false;}
        }});
    } catch {return {kind: "denied"} as const;}
  }});
}
