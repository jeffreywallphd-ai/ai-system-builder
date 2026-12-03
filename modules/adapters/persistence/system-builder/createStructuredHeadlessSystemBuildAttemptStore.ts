import {createHash, randomUUID} from "node:crypto";
import {types, isDeepStrictEqual} from "node:util";
import type {HeadlessPlanReviewTarget} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as method,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {isOrganizationId} from "../../../contracts/organization";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {isDesktopHeadlessClientId, isHeadlessHostIncarnationId, HEADLESS_MAX_BUILD_PLAN_STEPS,
  readHeadlessSystemBuildPlanRequest, headlessPreparedSystemBuildForPlan, readHeadlessPreparedSystemBuild,
  readHeadlessSystemBuildPreparationRequest, readHeadlessPlanStepRequest, type HeadlessSystemBuildPlanRequest, type HeadlessPreparedSystemBuild} from "../../../contracts/headless";
import {isWorkspaceId} from "../../../contracts/workspace";
import {normalizeSystemBuildId, type SystemBuildId, type SystemBuildRecord} from "../../../contracts/system-build";
import type {StructuredDocumentStore} from "../shared";
import {createStructuredSystemBuildRepository} from "../system-build";
import {HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE} from "./createStructuredHeadlessOperationStore";

const ATTEMPTS = "headless/system-build/plan-attempts", PLANS = "headless/system-build/plan-attempt-index",
  BUILDS = "headless/system-build/accepted-build-index", COUNTS = "headless/system-build/plan-attempt-counts";
export interface HeadlessSystemBuildStepQuery {
  readonly target: HeadlessPlanReviewTarget;
  readonly approvalRevision: number;
  readonly step: number;
}
export interface HeadlessSystemBuildAttemptEffect extends HeadlessSystemBuildStepQuery {
  readonly request: HeadlessSystemBuildPlanRequest;
}
type Policy = (owner: StructuredDocumentStore, effect: HeadlessSystemBuildAttemptEffect) => Promise<boolean>;
type Prepare = (owner: StructuredDocumentStore, effect: HeadlessSystemBuildAttemptEffect,
  isCurrent: () => boolean) => Promise<HeadlessPreparedSystemBuild | undefined>;
function fail(): never {throw new Error("The approved build attempt is unavailable.");}
const sha = (value: unknown) => createHash("sha256").update(JSON.stringify(value, (_key, item: unknown) =>
  !item || typeof item !== "object" || Array.isArray(item) ? item : Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)))).digest("hex");
const digest = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
function positive(value: unknown): value is number {return Number.isSafeInteger(value) && (value as number) > 0;}
export function captureStructuredHeadlessSystemBuildStepQuery(raw: unknown): HeadlessSystemBuildStepQuery {
  const row = readStrictPassiveRecord(copy(raw), ["target", "approvalRevision", "step"]),
    target = readStrictPassiveRecord(row.target, ["scope", "hostIncarnationId", "fingerprint"]),
    scope = readStrictPassiveRecord(target.scope, ["organizationId", "workspaceId", "principalId", "registeredClientId"]);
  if (!isOrganizationId(scope.organizationId) || !isWorkspaceId(scope.workspaceId) || !isDesktopHeadlessClientId(scope.registeredClientId) ||
      !isHeadlessHostIncarnationId(target.hostIncarnationId) || !digest(target.fingerprint) || !positive(row.approvalRevision) || !positive(row.step) || row.step > HEADLESS_MAX_BUILD_PLAN_STEPS ||
      typeof scope.principalId !== "string" || !scope.principalId || scope.principalId !== scope.principalId.trim() || scope.principalId.length > 160 ||
      /[\u0000-\u001f\u007f]/.test(scope.principalId) || hasKnownPassiveCredential(scope.principalId)) fail();
  const checked = readHeadlessPlanStepRequest({version: "aisb-headless-v1", operation: "plan.run-step", input: {
    hostIncarnationId: target.hostIncarnationId, workspaceId: scope.workspaceId, fingerprint: target.fingerprint,
    approvalRevision: row.approvalRevision, step: row.step}}, target.hostIncarnationId);
  if (!checked.ok) fail();
  const result: HeadlessSystemBuildStepQuery = {target: {scope: {organizationId: scope.organizationId, workspaceId: scope.workspaceId,
    principalId: scope.principalId, registeredClientId: scope.registeredClientId}, hostIncarnationId: target.hostIncarnationId, fingerprint: target.fingerprint},
    approvalRevision: row.approvalRevision, step: row.step};
  freeze(result); return result;
}
export function captureStructuredHeadlessSystemBuildAttemptEffect(raw: unknown): HeadlessSystemBuildAttemptEffect {
  const row = readStrictPassiveRecord(copy(raw), ["target", "approvalRevision", "step", "request"]);
  const query = captureStructuredHeadlessSystemBuildStepQuery({target: row.target, approvalRevision: row.approvalRevision, step: row.step});
  const parsed = readHeadlessSystemBuildPlanRequest(row.request, query.target.hostIncarnationId);
  if (!parsed.ok || parsed.request.input.workspaceId !== query.target.scope.workspaceId) fail();
  const result = {...query, request: parsed.request}; freeze(result); return result;
}
function identity(effect: HeadlessSystemBuildAttemptEffect) {
  return {...effect.target.scope, hostIncarnationId: effect.target.hostIncarnationId, fingerprint: effect.target.fingerprint,
    approvalRevision: effect.approvalRevision, step: effect.step, inputDigest: sha(effect.request)};
}
function key(effect: HeadlessSystemBuildAttemptEffect) {return `${effect.target.scope.workspaceId}/${effect.request.input.idempotencyKey}`;}
function planKey(effect: HeadlessSystemBuildAttemptEffect) {return `${effect.target.scope.workspaceId}/${sha({...effect.target, step: effect.step})}`;}
function countKey(effect: HeadlessSystemBuildAttemptEffect) {const s = effect.target.scope; return `${s.workspaceId}/${sha([s.principalId, s.registeredClientId])}`;}
function partition(owner: StructuredDocumentStore, effect: HeadlessSystemBuildAttemptEffect) {
  if (owner.organizationId !== effect.target.scope.organizationId || owner.runInOwnedTransaction) fail();
}
function record(raw: unknown, revision: number, effect: HeadlessSystemBuildAttemptEffect) {
  const row = readStrictPassiveRecord(copy(raw), ["version", "owner", "buildId", "phase", "createdAt", "updatedAt"]);
  const stored = readStrictPassiveRecord(row.owner, Object.keys(identity(effect)));
  const {approvalRevision: prior, ...rest} = stored, {approvalRevision: next, ...expected} = identity(effect);
  if (row.version !== 1 || !isDeepStrictEqual(rest, expected) || !positive(prior) || prior > next ||
      (row.phase !== "accepted" && prior !== next) || !isHeadlessHostIncarnationId(row.buildId) || !positive(row.createdAt) || !positive(row.updatedAt) || row.updatedAt < row.createdAt ||
      !(row.phase === "issued" && revision === 1 || (row.phase === "accepted" || row.phase === "not-started") && revision === 2)) fail();
  return {version: 1 as const, owner: stored, buildId: normalizeSystemBuildId(row.buildId), phase: row.phase as "issued" | "accepted" | "not-started",
    createdAt: row.createdAt, updatedAt: row.updatedAt};
}
async function read(owner: StructuredDocumentStore, effect: HeadlessSystemBuildAttemptEffect) {
  partition(owner, effect);
  const found = await owner.readDocument(ATTEMPTS, key(effect)), plan = await owner.readDocument(PLANS, planKey(effect));
  if (!found) {if (plan) fail(); return;}
  const row = record(found.value, found.revision, effect), expected = {key: effect.request.input.idempotencyKey, ownerDigest: sha(row.owner), buildId: row.buildId};
  if (!plan || plan.revision !== 1 || !isDeepStrictEqual(copy(plan.value), expected)) fail();
  const accepted = await owner.readDocument(BUILDS, `${effect.target.scope.workspaceId}/${row.buildId}`);
  if (row.phase === "issued") {if (accepted) fail(); return row;}
  if (row.phase === "not-started") {
    if (accepted || await createStructuredSystemBuildRepository(owner).readBuild(effect.target.scope.workspaceId, row.buildId)) fail();
    return row;
  }
  if (!accepted || accepted.revision !== 1 || !isDeepStrictEqual(copy(accepted.value), expected)) fail();
  const build = await createStructuredSystemBuildRepository(owner).readBuild(effect.target.scope.workspaceId, row.buildId);
  if (!build || build.buildId !== row.buildId || build.systemId !== effect.request.input.systemId || build.systemRevisionId !== effect.request.input.baseRevisionId ||
      build.requestedBy !== effect.target.scope.principalId || !["queued", "running", "succeeded", "failed", "cancelled"].includes(build.status)) fail();
  return row;
}
/** Read-only causal proof after the caller's original policy in the same
 * root-owned transaction. It checks the
 * original indexes/business record and never issues/adopts/retries an attempt. */
export async function inspectStructuredHeadlessSystemBuildAttempt(owner: StructuredDocumentStore, raw: unknown) {
  const effect = captureStructuredHeadlessSystemBuildAttemptEffect(raw), row = await read(owner, effect);
  if (!row) return {kind: "none"} as const;
  return {kind: row.phase === "accepted" ? "accepted" as const : row.phase === "not-started" ? "not-started" as const : "unconfirmed" as const,
    buildId: row.buildId};
}
function queued(raw: unknown, effect: HeadlessSystemBuildAttemptEffect, buildId: SystemBuildId): SystemBuildRecord {
  const row = readStrictPassiveRecord(copy(raw), ["buildId", "targetWorkspaceId", "systemId", "systemRevisionId", "status", "revision", "outputArtifacts", "evidenceArtifacts",
    "diagnostics", "assurance", "cancellationRequested", "createdAt", "requestedBy"]);
  if (row.buildId !== buildId || row.targetWorkspaceId !== effect.target.scope.workspaceId || row.systemId !== effect.request.input.systemId ||
      row.systemRevisionId !== effect.request.input.baseRevisionId || row.status !== "queued" || row.revision !== 0 || row.assurance !== "not-verified" || row.cancellationRequested !== false ||
      row.requestedBy !== effect.target.scope.principalId || typeof row.createdAt !== "string" || !Number.isFinite(Date.parse(row.createdAt)) ||
      [row.outputArtifacts, row.evidenceArtifacts, row.diagnostics].some(value => !Array.isArray(value) || value.length !== 0)) fail();
  return row as unknown as SystemBuildRecord;
}

/** Private storage seam. It cannot start a build. The original approved-plan
 * owner supplies current policy and exact preparation through the actual root
 * transaction. Only a freshly committed issue yields the one-use continuation.
 * Unknown issues are never adopted or restarted. External I/O is absent. */
export function createStructuredHeadlessSystemBuildAttemptStore(options: {
  readonly documents: StructuredDocumentStore;
  readonly authorize: Policy;
  readonly prepare: Prepare;
  readonly now?: () => number;
}) {
  if (types.isProxy(options)) fail();
  const raw = readStrictPassiveRecord(options, ["documents", "authorize", "prepare", "now"]);
  const documents = raw.documents as StructuredDocumentStore;
  const transaction = method<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(documents, "runInOwnedTransaction"),
    authorize = method<Policy>(options, "authorize"), prepare = method<Prepare>(options, "prepare"), clock = method<() => number>(options, "now");
  if (!transaction || !authorize || !prepare || raw.now !== undefined && !clock || documents.organizationId !== undefined) fail();
  const now = clock ?? Date.now;
  const time = () => {const value: unknown = now(); if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {}); if (!positive(value)) fail(); return value;};
  return Object.freeze({async begin(rawEffect: unknown, isCurrent: () => boolean) {
    let live = true;
    const current = () => {try {if (!live || typeof isCurrent !== "function" || types.isProxy(isCurrent)) return live = false;
      const value: unknown = isCurrent(); if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {}); return live = value === true;} catch {return live = false;}};
    try {
      const effect = captureStructuredHeadlessSystemBuildAttemptEffect(rawEffect);
      const allowed = async (owner: StructuredDocumentStore) => {
        if (!current() || await authorize(owner, effect) !== true || !current()) fail();
      };
      const exact = async (owner: StructuredDocumentStore) => {
        await allowed(owner);
        const raw = await prepare(owner, effect, current); if (!current() || raw === undefined) fail();
        const {profileDigest: _profile, preparationDigest: _digest, resources: _resources, profile: _display, requiredScopes: _scopes, summary: _summary, ...input} = effect.request.input;
        const request = readHeadlessSystemBuildPreparationRequest({version: effect.request.version, operation: "systems.prepare-build", input}, effect.target.hostIncarnationId);
        if (!request.ok) fail();
        const prepared = readHeadlessPreparedSystemBuild(copy(raw), request.request);
        if (!isDeepStrictEqual(prepared, headlessPreparedSystemBuildForPlan(effect.request))) fail();
        await allowed(owner);
      };
      const admitted = await transaction(async owner => {
        await allowed(owner);
        const scoped = owner.forOrganization(effect.target.scope.organizationId), existing = await read(scoped, effect);
        if (existing) {await allowed(owner); return {kind: existing.phase === "accepted" ? "accepted" as const : existing.phase === "not-started" ? "not-started" as const : "unconfirmed" as const, buildId: existing.buildId};}
        await exact(owner);
        const count = await scoped.readDocument(COUNTS, countKey(effect)), used = count ? readStrictPassiveRecord(copy(count.value), ["used"]).used : 0;
        if (!Number.isSafeInteger(used) || (used as number) < 0 || count && count.revision !== used) fail();
        if ((used as number) >= HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE) return {kind: "capacity" as const};
        const buildId = normalizeSystemBuildId(randomUUID()), at = time(), bound = identity(effect), index = {key: effect.request.input.idempotencyKey, ownerDigest: sha(bound), buildId};
        await scoped.writeDocument(ATTEMPTS, key(effect), {version: 1, owner: bound, buildId, phase: "issued", createdAt: at, updatedAt: at}, {expectedRevision: 0});
        await scoped.writeDocument(PLANS, planKey(effect), index, {expectedRevision: 0});
        await scoped.writeDocument(COUNTS, countKey(effect), {used: (used as number) + 1}, {expectedRevision: count?.revision ?? 0});
        await allowed(owner); return {kind: "new" as const, buildId};
      }, () => {if (!current()) fail();});
      if (!current()) return {kind: "denied"} as const;
      if (admitted.kind !== "new") return admitted;
      let unused = true, settled = false;
      return Object.freeze({kind: "new" as const, buildId: admitted.buildId,
        async acceptQueued(original: unknown) {
          if (!unused) return; unused = false;
          try {
            const build = queued(original, effect, admitted.buildId); freeze(build);
            return await transaction(async owner => {
              await exact(owner);
              const scoped = owner.forOrganization(effect.target.scope.organizationId), existing = await read(scoped, effect);
              if (!existing || existing.phase !== "issued" || existing.buildId !== admitted.buildId) fail();
              const at = time(); if (at < existing.updatedAt) fail();
              const saved = await createStructuredSystemBuildRepository(scoped).createBuild(build);
              await scoped.writeDocument(ATTEMPTS, key(effect), {...existing, phase: "accepted", updatedAt: at}, {expectedRevision: 1});
              await scoped.writeDocument(BUILDS, `${effect.target.scope.workspaceId}/${admitted.buildId}`,
                {key: effect.request.input.idempotencyKey, ownerDigest: sha(existing.owner), buildId: admitted.buildId}, {expectedRevision: 0});
              await allowed(owner); return saved;
            }, () => {if (!current()) fail();});
          } catch {return;}
        },
        /** Original live owning call only, after its build request settled.
         * This terminal metadata proof grants no retry or new effect. Caller
         * revocation does not prevent recording the already known outcome. */
        async finishNoStart() {
          if (settled) return false; settled = true; unused = false;
          try {
            return await transaction(async owner => {
              const scoped = owner.forOrganization(effect.target.scope.organizationId), existing = await read(scoped, effect);
              if (!existing || existing.phase !== "issued" || existing.buildId !== admitted.buildId ||
                  await createStructuredSystemBuildRepository(scoped).readBuild(effect.target.scope.workspaceId, admitted.buildId)) return false;
              const at = time(); if (at < existing.updatedAt) fail();
              await scoped.writeDocument(ATTEMPTS, key(effect), {...existing, phase: "not-started", updatedAt: at}, {expectedRevision: 1});
              return true;
            }, () => {});
          } catch {return false;}
        }});
    } catch {return {kind: "denied"} as const;}
  }});
}
