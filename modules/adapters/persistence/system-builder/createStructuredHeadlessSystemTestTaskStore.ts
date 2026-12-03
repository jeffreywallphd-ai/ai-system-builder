import {createHash, randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {HeadlessPlanReviewTarget} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import {copyHeadlessAssetPlanningData as copy, freezeHeadlessAssetPlanningData as freeze,
  captureHeadlessAssetPlanningMethod as capture} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_MAX_BUILD_PLAN_STEPS, HEADLESS_SYSTEM_TEST_PROFILE, isDesktopHeadlessClientId,
  isHeadlessHostIncarnationId, readHeadlessSystemTestPlanRequest, readHeadlessSystemTestTaskValue, serializeHeadlessMutationInput,
  type HeadlessSystemTestPlanRequest, type HeadlessSystemTestTaskValue, type HeadlessSystemTestTaskRequest} from "../../../contracts/headless";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import type {StructuredDocumentStore} from "../shared";
import {HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE} from "./createStructuredHeadlessOperationStore";

const TASKS = "headless/system/test-tasks", INDEX = "headless/system/test-task-index",
  PLAN_INDEX = "headless/system/test-task-plan-index", COUNTS = "headless/system/test-task-counts";
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
function invalid(): never {throw Error("The owned System-test record is unavailable.");}
const digest = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const integer = (value: unknown, maximum = Number.MAX_SAFE_INTEGER): value is number => Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= maximum;
type Storage = Pick<StructuredDocumentStore, "organizationId" | "runInOwnedTransaction" | "readDocument" | "writeDocument">;
function storage(original: StructuredDocumentStore): Storage {
  const readDocument = capture<StructuredDocumentStore["readDocument"]>(original, "readDocument"),
    writeDocument = capture<StructuredDocumentStore["writeDocument"]>(original, "writeDocument");
  if (!readDocument || !writeDocument) invalid();
  const organization = Object.getOwnPropertyDescriptor(original, "organizationId"), outer = Object.getOwnPropertyDescriptor(original, "runInOwnedTransaction");
  if (organization && !("value" in organization) || outer && !("value" in outer)) invalid();
  return Object.freeze({organizationId: organization?.value, readDocument, writeDocument,
    runInOwnedTransaction: capture<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(original, "runInOwnedTransaction")});
}
function record(raw: unknown, keys: readonly string[], complete = true) {
  const row = readStrictPassiveRecord(raw, keys);
  if (complete && Object.keys(row).length !== keys.length) invalid();
  return row;
}
type Scope = HeadlessPlanReviewTarget["scope"];
function scope(raw: unknown): Scope {
  const row = record(raw, ["organizationId", "workspaceId", "principalId", "registeredClientId"]);
  if (!isOrganizationId(row.organizationId) || !isWorkspaceId(row.workspaceId) || !isDesktopHeadlessClientId(row.registeredClientId) ||
      typeof row.principalId !== "string" || row.principalId.length < 1 || row.principalId.length > 160 || hasKnownPassiveCredential(row.principalId)) invalid();
  return {organizationId: row.organizationId, workspaceId: row.workspaceId, principalId: row.principalId, registeredClientId: row.registeredClientId};
}
/** Passive identity data only; not current task-read or control permission. */
export function captureSystemTestTaskScope(raw: unknown): Scope {
  const value = scope(copy(raw)); freeze(value); return value;
}
function target(raw: unknown): HeadlessPlanReviewTarget {
  const row = record(raw, ["scope", "hostIncarnationId", "fingerprint"]);
  if (!isHeadlessHostIncarnationId(row.hostIncarnationId) || !digest(row.fingerprint)) invalid();
  return {scope: scope(row.scope), hostIncarnationId: row.hostIncarnationId, fingerprint: row.fingerprint};
}
export interface SystemTestTaskEffect {
  readonly target: HeadlessPlanReviewTarget; readonly approvalRevision: number; readonly step: number;
  readonly request: HeadlessSystemTestPlanRequest;
}
export function captureSystemTestTaskEffect(raw: unknown): SystemTestTaskEffect {
  const row = record(copy(raw), ["target", "approvalRevision", "step", "request"]), bound = target(row.target);
  const parsed = readHeadlessSystemTestPlanRequest(row.request, bound.hostIncarnationId);
  if (!parsed.ok || parsed.request.input.workspaceId !== bound.scope.workspaceId || !integer(row.approvalRevision) || !integer(row.step, HEADLESS_MAX_BUILD_PLAN_STEPS)) invalid();
  const value = {target: bound, approvalRevision: row.approvalRevision, step: row.step, request: parsed.request}; freeze(value); return value;
}
function identity(effect: SystemTestTaskEffect) {
  return {...effect.target.scope, hostIncarnationId: effect.target.hostIncarnationId, fingerprint: effect.target.fingerprint,
    approvalRevision: effect.approvalRevision, step: effect.step, inputDigest: sha(serializeHeadlessMutationInput(effect.request))};
}
function key(effect: SystemTestTaskEffect) {return `${effect.target.scope.workspaceId}/${effect.request.input.idempotencyKey}`;}
function planKey(bound: HeadlessPlanReviewTarget, step: number) {
  return `${bound.scope.workspaceId}/${sha(JSON.stringify([bound.hostIncarnationId, bound.scope.principalId, bound.scope.registeredClientId, bound.fingerprint, step]))}`;
}
function partition(owner: Storage, effect: SystemTestTaskEffect, mutation = false) {
  if (owner.organizationId !== effect.target.scope.organizationId || mutation && owner.runInOwnedTransaction !== undefined) invalid();
}
function time(value: number) {if (!integer(value)) invalid(); return value;}
function query(effect: SystemTestTaskEffect, taskId: string): HeadlessSystemTestTaskRequest {
  return {version: HEADLESS_CONTRACT_VERSION, operation: "systems.test-task" as const, input: {
    hostIncarnationId: effect.target.hostIncarnationId, workspaceId: effect.target.scope.workspaceId, selection: {kind: "task" as const, taskId}}};
}
function source(effect: SystemTestTaskEffect) {
  const {hostIncarnationId: _host, idempotencyKey: _key, profileId: _profile, ...value} = effect.request.input; return value;
}
export interface RecordedSystemTestTask {
  readonly effect: SystemTestTaskEffect; readonly task: HeadlessSystemTestTaskValue;
  readonly revision: number; readonly createdAt: number; readonly updatedAt: number;
}
function decode(raw: unknown, revision: number): RecordedSystemTestTask {
  const row = record(copy(raw), ["version", "effect", "identityDigest", "task", "createdAt", "updatedAt"]);
  if (row.version !== 1 || !integer(revision) || !integer(row.createdAt) || !integer(row.updatedAt) || row.createdAt > row.updatedAt) invalid();
  const effect = captureSystemTestTaskEffect(row.effect), taskRow = record(row.task, ["hostIncarnationId", "taskId", "fingerprint", "approvalRevision", "step", "source", "profileId",
    "state", "cancellationRequested", "cleanup", "progress", "report", "evidence", "diagnostic"]);
  if (row.identityDigest !== sha(JSON.stringify(identity(effect))) || !isHeadlessHostIncarnationId(taskRow.taskId)) invalid();
  const task = readHeadlessSystemTestTaskValue(taskRow, query(effect, taskRow.taskId));
  if (!task || task.fingerprint !== effect.target.fingerprint || task.approvalRevision !== effect.approvalRevision || task.step !== effect.step ||
      !isDeepStrictEqual(task.source, source(effect))) invalid();
  const value = {effect, task, revision, createdAt: row.createdAt, updatedAt: row.updatedAt}; freeze(value); return value;
}
function encode(value: RecordedSystemTestTask) {
  return {version: 1, effect: value.effect, identityDigest: sha(JSON.stringify(identity(value.effect))), task: value.task,
    createdAt: value.createdAt, updatedAt: value.updatedAt};
}
async function read(owner: Storage, incoming: SystemTestTaskEffect) {
  const effect = captureSystemTestTaskEffect(incoming); partition(owner, effect);
  const document = await owner.readDocument(TASKS, key(effect)); if (!document) return;
  const value = decode(document.value, document.revision), expected = identity(effect), actual = identity(value.effect);
  const {approvalRevision: expectedRevision, ...wanted} = expected, {approvalRevision: actualRevision, ...saved} = actual;
  if (!isDeepStrictEqual(wanted, saved) || actualRevision > expectedRevision ||
      value.effect.request.input.idempotencyKey !== effect.request.input.idempotencyKey) invalid();
  const id = sha(JSON.stringify(actual)), effectKey = effect.request.input.idempotencyKey;
  for (const [namespace, selected] of [[INDEX, `${expected.workspaceId}/${value.task.taskId}`], [PLAN_INDEX, planKey(effect.target, effect.step)]]) {
    const indexed = await owner.readDocument(namespace, selected); if (!indexed || indexed.revision !== 1) invalid();
    const index = record(copy(indexed.value), ["effectKey", "identityDigest"]);
    if (index.effectKey !== effectKey || index.identityDigest !== id) invalid();
  }
  return value;
}

/** Private recorded intent only. This does not approve, start or adopt a job. */
export async function inspectStructuredSystemTestTask(documents: StructuredDocumentStore, effect: SystemTestTaskEffect) {
  const value = await read(storage(documents), effect);
  return value ? {kind: "recorded" as const, record: value} : {kind: "absent" as const};
}
/** Caller supplies the original short owning transaction and its approval fence.
 * No artifact/model/runtime/dispatcher port exists in this store. */
export async function recordQueuedStructuredSystemTestTask(documents: StructuredDocumentStore, incoming: SystemTestTaskEffect, now: number):
  Promise<{kind: "new" | "recorded"; record: RecordedSystemTestTask} | {kind: "capacity"}> {
  const effect = captureSystemTestTaskEffect(incoming), owner = storage(documents); partition(owner, effect, true); time(now);
  const existing = await read(owner, effect); if (existing) return {kind: "recorded" as const, record: existing};
  const bound = identity(effect), countKey = `${bound.workspaceId}/${sha(JSON.stringify([bound.principalId, bound.registeredClientId]))}`,
    count = await owner.readDocument(COUNTS, countKey), used = count ? record(copy(count.value), ["used"]).used : 0;
  if (!Number.isSafeInteger(used) || (used as number) < 0 || count && count.revision !== used) invalid();
  if ((used as number) >= HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE) return {kind: "capacity" as const};
  const taskId = randomUUID(), task: HeadlessSystemTestTaskValue = {hostIncarnationId: bound.hostIncarnationId, taskId, fingerprint: bound.fingerprint,
    approvalRevision: bound.approvalRevision, step: bound.step, source: source(effect), profileId: HEADLESS_SYSTEM_TEST_PROFILE.id, state: "queued",
    cancellationRequested: false, cleanup: "not-allocated", progress: {phase: "queued", completedCases: 0, totalCases: 8}, report: null, evidence: null, diagnostic: null};
  const value: RecordedSystemTestTask = {effect, task, revision: 1, createdAt: now, updatedAt: now},
    index = {effectKey: effect.request.input.idempotencyKey, identityDigest: sha(JSON.stringify(bound))};
  await owner.writeDocument(TASKS, key(effect), encode(value), {expectedRevision: 0});
  await owner.writeDocument(INDEX, `${bound.workspaceId}/${taskId}`, index, {expectedRevision: 0});
  await owner.writeDocument(PLAN_INDEX, planKey(effect.target, effect.step), index, {expectedRevision: 0});
  await owner.writeDocument(COUNTS, countKey, {used: (used as number) + 1}, {expectedRevision: count?.revision ?? 0});
  freeze(value); return {kind: "new" as const, record: value};
}

const phases = ["queued", "checking-source", "running-cases", "saving-evidence", "finished"], cleanup = ["not-allocated", "pending", "confirmed"];
const terminal = (task: HeadlessSystemTestTaskValue) => task.state !== "queued" && task.state !== "running";
/** Metadata CAS, not evidence verification or a worker-exit acknowledgement. */
export async function updateStructuredSystemTestTask(documents: StructuredDocumentStore, incoming: SystemTestTaskEffect, taskId: string,
  expectedRevision: number, incomingPatch: unknown, now: number) {
  const effect = captureSystemTestTaskEffect(incoming), owner = storage(documents); partition(owner, effect, true); time(now);
  const patch = record(copy(incomingPatch), ["state", "cancellationRequested", "cleanup", "progress", "report", "evidence", "diagnostic"], false);
  if (!Object.keys(patch).length || !isHeadlessHostIncarnationId(taskId) || !integer(expectedRevision)) invalid();
  const previous = await read(owner, effect);
  if (!previous || previous.revision !== expectedRevision || previous.task.taskId !== taskId || previous.effect.approvalRevision !== effect.approvalRevision || now < previous.updatedAt) return;
  const task = readHeadlessSystemTestTaskValue({...previous.task, ...patch}, query(effect, taskId)); if (!task) return;
  if (isDeepStrictEqual(task, previous.task)) return previous;
  if (terminal(previous.task) || previous.task.state === "running" && task.state === "queued" ||
      previous.task.cancellationRequested && !task.cancellationRequested ||
      phases.indexOf(task.progress.phase) < phases.indexOf(previous.task.progress.phase) || task.progress.completedCases < previous.task.progress.completedCases ||
      cleanup.indexOf(task.cleanup) < cleanup.indexOf(previous.task.cleanup)) return;
  const value: RecordedSystemTestTask = {...previous, task, revision: previous.revision + 1, updatedAt: now};
  await owner.writeDocument(TASKS, key(effect), encode(value), {expectedRevision: previous.revision}); freeze(value); return value;
}

async function indexed(owner: Storage, incomingScope: Scope, namespace: string, selected: string) {
  const requested = scope(copy(incomingScope)); if (owner.organizationId !== requested.organizationId) return;
  const found = await owner.readDocument(namespace, selected); if (!found || found.revision !== 1) return;
  const index = record(copy(found.value), ["effectKey", "identityDigest"]);
  if (!isHeadlessHostIncarnationId(index.effectKey) || !digest(index.identityDigest)) invalid();
  const document = await owner.readDocument(TASKS, `${requested.workspaceId}/${index.effectKey}`); if (!document) invalid();
  const value = decode(document.value, document.revision);
  if (index.effectKey !== value.effect.request.input.idempotencyKey) invalid();
  if (!isDeepStrictEqual(value.effect.target.scope, requested) || index.identityDigest !== sha(JSON.stringify(identity(value.effect)))) return;
  // Recheck both exact indexes; an outward or historical selector never repairs
  // missing lineage, changes the owner or adopts a queued/running worker.
  return read(owner, value.effect);
}
/** Exact read-only task ownership; later host projection owns current policy and
 * must report old nonterminal custody as unconfirmed rather than restarting it. */
export async function readStructuredOwnedSystemTestTask(documents: StructuredDocumentStore, incomingScope: Scope, taskId: string) {
  const owner = storage(documents);
  const requested = scope(copy(incomingScope)); if (!isHeadlessHostIncarnationId(taskId)) return;
  const value = await indexed(owner, requested, INDEX, `${requested.workspaceId}/${taskId}`);
  return value?.task.taskId === taskId ? value : undefined;
}
export async function readStructuredSystemTestTaskByPlan(documents: StructuredDocumentStore, incoming: HeadlessPlanReviewTarget, step: number) {
  const owner = storage(documents);
  const bound = target(copy(incoming)); if (!integer(step, HEADLESS_MAX_BUILD_PLAN_STEPS)) return;
  const value = await indexed(owner, bound.scope, PLAN_INDEX, planKey(bound, step));
  return value && value.effect.target.hostIncarnationId === bound.hostIncarnationId && value.effect.target.fingerprint === bound.fingerprint && value.effect.step === step ? value : undefined;
}

/** Ordering metadata only. The caller must already own original approval and
 * current policy; this proves no test quality, current source or release right. */
export async function hasStructuredSystemTestOutcome(documents: StructuredDocumentStore, effect: SystemTestTaskEffect) {
  try {
    const result = await inspectStructuredSystemTestTask(documents, effect);
    return result.kind === "recorded" && result.record.task.state !== "queued" && result.record.task.state !== "running" && result.record.task.state !== "unconfirmed";
  } catch {return false;}
}
