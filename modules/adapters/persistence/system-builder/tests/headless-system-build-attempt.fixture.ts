import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import type {TestContext} from "node:test";
import {lstat, mkdtemp, realpath, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../shared";
import {openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy} from "../../sqlite";
import {createStructuredSystemBuildRepository} from "../../system-build";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_SYSTEM_BUILD_SCOPES, readHeadlessSystemBuildPlanRequest,
  headlessPreparedSystemBuildForPlan, type HeadlessPreparedSystemBuild} from "../../../../contracts/headless";
import type {SystemBuildRecord} from "../../../../contracts/system-build";
import {createStructuredHeadlessSystemBuildAttemptStore, type HeadlessSystemBuildAttemptEffect} from "../createStructuredHeadlessSystemBuildAttemptStore";

export async function buildAttemptFixture(t: TestContext, storage: "Core" | "SQLite") {
  let database: Awaited<ReturnType<typeof openLocalSqliteDatabase>> | undefined;
  if (storage === "SQLite") {
    const boundary = await realpath(tmpdir()), directory = await realpath(await mkdtemp(join(boundary, "system-build-attempt-")));
    const identity = await lstat(directory, {bigint: true});
    database = await openLocalSqliteDatabase({policy: resolveLocalSqliteDatabasePolicy({dataRootDirectory: directory})});
    t.after(async () => {await database?.close(); const current = await lstat(directory, {bigint: true});
      assert.equal(dirname(directory), boundary); assert.equal(await realpath(directory), directory);
      assert.ok(current.isDirectory() && !current.isSymbolicLink()); assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
      await rm(directory, {recursive: true});});
  }
  const documents = database?.documents ?? createInMemoryStructuredDocumentStore(), organizationId = createOrganizationId("organization.build-attempt"),
    workspaceId = createWorkspaceId("workspace.build-attempt"), host = "9b94fcd9-b4b8-4984-b51e-eb8a8570947e" as never;
  const parsed = readHeadlessSystemBuildPlanRequest({version: HEADLESS_CONTRACT_VERSION, operation: "systems.request-build", input: {hostIncarnationId: host,
    workspaceId, systemId: "system.attempt", baseRecordRevision: 1, baseRevisionId: "revision.attempt", idempotencyKey: randomUUID(),
    profileDigest: "c".repeat(64), preparationDigest: "d".repeat(64), resources: [], profile: {id: "local-desktop", label: "This computer", deploymentProfile: "local-desktop"},
    requiredScopes: HEADLESS_SYSTEM_BUILD_SCOPES.filter(s => s !== "model:read"), summary: {instanceCount: 4, bindingCount: 0, resourceCount: 0, revisionNumber: 1}}}, host);
  assert.ok(parsed.ok);
  const effect: HeadlessSystemBuildAttemptEffect = {target: {scope: {organizationId, workspaceId, principalId: "principal.build-attempt", registeredClientId: randomUUID()},
    hostIncarnationId: host, fingerprint: "e".repeat(64)}, approvalRevision: 1, step: 1, request: parsed.request};
  const state = {current: true, allowed: true, source: true, time: 1000, prepares: 0, policies: 0,
    onPolicy: (() => {}) as (owner: StructuredDocumentStore) => void | Promise<void>,
    transform: ((value: HeadlessPreparedSystemBuild) => value) as (value: HeadlessPreparedSystemBuild) => unknown};
  const options = {documents, async authorize(owner: StructuredDocumentStore, actual: HeadlessSystemBuildAttemptEffect) {
    assert.equal(this, options); assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined);
    assert.equal(actual.target.scope.organizationId, organizationId); state.policies++; await state.onPolicy(owner); return state.allowed;
  }, async prepare(owner: StructuredDocumentStore, actual: HeadlessSystemBuildAttemptEffect) {
    assert.equal(this, options); assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined); state.prepares++;
    // Controlled exact metadata compiler. The root transaction/build repository
    // are real; this fixture does not claim an actual Guided build or host.
    if (!state.source) return;
    return state.transform(headlessPreparedSystemBuildForPlan(actual.request)) as HeadlessPreparedSystemBuild;
  }, now() {assert.equal(this, options); return state.time;}};
  const store = createStructuredHeadlessSystemBuildAttemptStore(options), scoped = documents.forOrganization(organizationId);
  const begin = (actual: unknown = effect) => store.begin(actual, () => state.current);
  function queued(buildId: string): SystemBuildRecord {
    return {buildId: buildId as never, targetWorkspaceId: workspaceId, systemId: effect.request.input.systemId, systemRevisionId: effect.request.input.baseRevisionId,
      status: "queued", revision: 0, outputArtifacts: [], evidenceArtifacts: [], diagnostics: [], assurance: "not-verified", cancellationRequested: false,
      createdAt: "2026-12-02T00:00:00.000Z", requestedBy: effect.target.scope.principalId};
  }
  return {documents, scoped, options, state, effect, store, begin, queued, repository: createStructuredSystemBuildRepository(scoped)};
}
