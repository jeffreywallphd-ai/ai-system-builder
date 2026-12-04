import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {lstat, mkdtemp, realpath, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import test from "node:test";
import {systemDesignPlanFixture} from "../../../../adapters/persistence/system-builder/tests/headless-system-design-plan.fixture";
import {createStructuredSystemBuildRepository} from "../../../../adapters/persistence/system-build";
import type {SystemBuildArtifactPort} from "../../../../application/ports/system-build";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createFilesystemArtifactObjectStorageAdapter} from "../../../../adapters/storage/filesystem";
import {createSystemBuildArtifactAdapter, createSha256SystemBuildHasher} from "../../../../adapters/storage/system-build";
import {ApproveSystemReleaseUseCase} from "../../../../application/use-cases/system-build";
import {canonicalizeSystemBuildValue} from "../../../../application/services/system-build";
import {HEADLESS_SYSTEM_TEST_PROFILE as profile, HEADLESS_SYSTEM_TEST_CASES, HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE as mediaType,
  readUiControlLeaseTarget, type SystemWindowEvidenceTarget} from "../../../../contracts/headless";
import {normalizeSystemBuildId, type SystemBuildLockManifest, type SystemBuildRecord} from "../../../../contracts/system-build";
import {createOrganizationId} from "../../../../contracts/organization";
import {composeSystemWindowEvidenceContents} from "../composeSystemWindowEvidenceContents";

function readonly(store: StructuredDocumentStore): StructuredDocumentStore {
  const deny = async (): Promise<never> => assert.fail("Saved evidence point reads cannot write, list or initialize metadata.");
  return {organizationId: store.organizationId, forOrganization: id => readonly(store.forOrganization(id)),
    readDocument: (namespace, key) => store.readDocument(namespace, key), writeDocument: deny, deleteDocument: deny,
    listNamespaces: deny, listDocuments: deny, runInTransaction: deny};
}
async function snapshot(store: StructuredDocumentStore) {
  return Promise.all((await store.listNamespaces()).map(async name => [name, await store.listDocuments(name)]));
}

for (const storage of ["Core", "SQLite"] as const) test(`${storage}: original readonly evidence composition reads real saved bytes and published metadata without changing storage`, async t => {
  const f = await systemDesignPlanFixture(t, storage, true), {scope} = f;
  const parent = await realpath(tmpdir()), folder = await realpath(await mkdtemp(path.join(parent, "saved-evidence-"))), identity = await lstat(folder, {bigint: true});
  t.after(async () => {
    const current = await lstat(folder, {bigint: true}); assert.equal(path.dirname(folder), parent); assert.equal(await realpath(folder), folder);
    assert.ok(current.isDirectory() && !current.isSymbolicLink()); assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
    await rm(folder, {recursive: true});
  });
  const record = await f.repository.readRecord(scope.workspaceId, f.record.systemId); assert.ok(record?.currentRevisionId);
  const revision = await f.repository.readRevision(scope.workspaceId, record.systemId, record.currentRevisionId); assert.ok(revision);
  const artifacts = createSystemBuildArtifactAdapter(createFilesystemArtifactObjectStorageAdapter({rootDirectory: folder})), hasher = createSha256SystemBuildHasher();
  const at = "2026-12-04T18:00:00.000Z", buildId = normalizeSystemBuildId("build.saved-evidence"), taskId = randomUUID();
  const manifest = await artifacts.putImmutable({workspaceId: scope.workspaceId, kind: "manifest", content: new TextEncoder().encode("Synthetic original saved manifest"), mediaType: "application/json"});
  const lock: SystemBuildLockManifest = {schemaVersion: "1.0", systemId: record.systemId, systemRevisionId: revision.revisionId,
    systemRevisionDigest: hasher.digest(canonicalizeSystemBuildValue(revision)), deploymentProfile: "local-desktop", hostApiVersion: "1.0.0",
    toolchainProfile: "synthetic", policyCompilerVersion: "1", workflowCompilerVersion: "1", schemaCompilerVersion: "1", resolvedImplementations: []};
  const build: SystemBuildRecord = {buildId, targetWorkspaceId: scope.workspaceId, systemId: record.systemId, systemRevisionId: revision.revisionId,
    status: "succeeded", revision: 1, lock, lockDigest: hasher.digest(canonicalizeSystemBuildValue(lock)), outputArtifacts: [manifest], evidenceArtifacts: [], diagnostics: [],
    assurance: "repeatable", cancellationRequested: false, requestedBy: scope.principalId, createdAt: at};
  const builds = createStructuredSystemBuildRepository(f.partition); await builds.createBuild(build);
  const published = await new ApproveSystemReleaseUseCase(builds, artifacts, hasher, () => at)
    .execute({workspaceId: scope.workspaceId, buildId, expectedLockDigest: build.lockDigest!, actorId: scope.principalId});
  assert.ok(published.ok); const release = published.value;
  const report = {scope: profile.scope, status: "completed", sourceDigest: manifest.digest,
    cases: HEADLESS_SYSTEM_TEST_CASES.map(id => ({id, outcome: "passed"})), counts: {passed: 8, failed: 0, notApplicable: 0},
    allocation: {created: true, disposed: true, records: 0, auditEntries: 0, storedBytes: 0, limitDenials: 0}};
  const evidence = await artifacts.putImmutable({workspaceId: scope.workspaceId, kind: "evidence", mediaType,
    content: new TextEncoder().encode(canonicalizeSystemBuildValue({schemaVersion: "aisb-system-test-evidence-v1", taskId,
      fingerprint: "e".repeat(64), approvalRevision: 2, step: 1, source: manifest.digest, profileId: profile.id, report}))});
  const before = await snapshot(f.partition), source = {systemId: record.systemId, revisionId: revision.revisionId};
  const target = readUiControlLeaseTarget({hostIncarnationId: f.host, workspaceId: scope.workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID(),
    requestId: randomUUID(), attemptId: randomUUID(), leaseId: randomUUID(), generation: 1})!;
  const authority = {target, context: {organizationId: scope.organizationId, workspaceId: scope.workspaceId, principalId: scope.principalId},
    isCurrent: () => true, stillAllowed: () => true};
  let resourceChecks = 0, artifactChecks = 0;
  const options = {documents: readonly(f.platform), organizationId: scope.organizationId,
    workspaceAccess: {async authorize(workspace: typeof scope.workspaceId) {assert.equal(workspace, scope.workspaceId);}},
    resourceAccess: {async authorize() {resourceChecks++; assert.fail("No Model/resource binding exists in this saved composition.");}},
    artifacts, artifactAccess: {async authorize(workspace: typeof scope.workspaceId) {assert.equal(workspace, scope.workspaceId); artifactChecks++;}}};
  const reader = composeSystemWindowEvidenceContents(options);
  const selections: SystemWindowEvidenceTarget[] = [{...source, kind: "build", buildId, expectedBuildRevision: 1},
    {...source, kind: "release", releaseId: release.releaseId, releaseDigest: release.releaseDigest},
    {...source, kind: "test", buildId, expectedBuildRevision: 1, testTaskId: taskId, evidence}];
  for (const selection of selections) {
    const value = await reader.execute(selection, authority); assert.ok(value, selection.kind); assert.deepEqual(value.build, build);
    assert.deepEqual(value.revision, revision); assert.ok(Object.isFrozen(value));
    if (value.kind === "test") assert.deepEqual(value.report, report);
  }
  assert.equal(resourceChecks, 0); assert.ok(artifactChecks >= 2); assert.deepEqual(await snapshot(f.partition), before);
  const foreign = createOrganizationId("organization.foreign");
  assert.throws(() => composeSystemWindowEvidenceContents({...options, documents: readonly(f.platform.forOrganization(foreign))}));
  assert.equal(await reader.execute(selections[0], {...authority, context: {...authority.context, organizationId: foreign}}), undefined);
  for (const phase of ["after-read", "after-later-artifact-permission"] as const) {
    const originalRead = artifacts.readVerified, read = originalRead.bind(artifacts);
    let observed = false, replaced = false, artifactPermissions = 0;
    artifacts.readVerified = async <T>(...args: Parameters<SystemBuildArtifactPort["readVerified"]>): Promise<T> => {
      const result = await read<T>(...args); observed = true; return result;
    };
    try {
      const late = composeSystemWindowEvidenceContents({...options,
        artifactAccess: {async authorize(workspace) {assert.equal(workspace, scope.workspaceId); artifactPermissions++;}},
        workspaceAccess: {async authorize(workspace) {
          assert.equal(workspace, scope.workspaceId);
          if (observed && !replaced && (phase === "after-read" || artifactPermissions >= 4)) {
            replaced = true; artifacts.readVerified = async () => assert.fail("Replacement artifact reader must not run.");
          }
        }}});
      assert.equal(await late.execute(selections[2], authority) === undefined, true,
        `Raw artifact replacement ${phase} must withhold the private body.`);
      assert.ok(observed && replaced);
    } finally {artifacts.readVerified = originalRead;}
  }
});
