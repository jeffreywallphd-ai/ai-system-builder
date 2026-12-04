import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {designFixture} from "./headless-system-design-preparation.fixture";
import {ReadSystemWindowContentsUseCase} from "../read-system-window-contents.use-case";
import {ReadSystemWindowEvidenceContentsUseCase as Reader} from "../read-system-window-evidence-contents.use-case";
import {canonicalizeSystemBuildValue} from "../../../services/system-build";
import {HEADLESS_SYSTEM_TEST_PROFILE as profile, HEADLESS_SYSTEM_TEST_CASES, HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE as mediaType,
  readUiControlLeaseTarget, type SystemWindowEvidenceTarget} from "../../../../contracts/headless";
import {normalizeSystemBuildId, normalizeSystemReleaseId, normalizeSystemBuildArtifactId, normalizeSystemBuildDigest,
  type SystemBuildRecord, type SystemRelease, type SystemBuildLockManifest, type SystemBuildArtifactDescriptor} from "../../../../contracts/system-build";
import type {SystemWindowContentsReadAuthority} from "../../../ports/system-builder/system-window-contents-read.port";

const hash = (bytes: Uint8Array) => normalizeSystemBuildDigest(`sha256:${createHash("sha256").update(bytes).digest("hex")}`);
const sha = (char: string) => normalizeSystemBuildDigest("sha256:" + char.repeat(64));
async function fixture() {
  const f = await designFixture(), {workspaceId, organizationId, revision} = f;
  const record = await f.repository.readRecord(workspaceId, revision.systemId); assert.ok(record);
  const at = "2026-12-04T18:00:00.000Z", taskId = randomUUID(), buildId = normalizeSystemBuildId("build.saved"), releaseId = normalizeSystemReleaseId("release.saved");
  const lock: SystemBuildLockManifest = {schemaVersion: "1.0", systemId: record.systemId, systemRevisionId: revision.revisionId, systemRevisionDigest: sha("a"),
    deploymentProfile: "local-desktop", hostApiVersion: "1.0.0", toolchainProfile: "synthetic", policyCompilerVersion: "1", workflowCompilerVersion: "1", schemaCompilerVersion: "1", resolvedImplementations: []};
  const build: SystemBuildRecord = {buildId, targetWorkspaceId: workspaceId, systemId: record.systemId, systemRevisionId: revision.revisionId,
    status: "succeeded", revision: 3, lock, lockDigest: sha("b"), outputArtifacts: [{artifactId: normalizeSystemBuildArtifactId("artifact.manifest"), kind: "manifest",
      digest: sha("c"), mediaType: "application/json", sizeBytes: 100}], evidenceArtifacts: [], diagnostics: [], assurance: "repeatable", cancellationRequested: false,
    createdAt: at, requestedBy: "principal.design"};
  const release: SystemRelease = {releaseId, targetWorkspaceId: workspaceId, systemId: record.systemId, systemRevisionId: revision.revisionId,
    sourceBuildId: buildId, lockDigest: sha("b"), releaseDigest: sha("d"), lock, artifacts: build.outputArtifacts,
    compatibility: {deploymentProfiles: ["local-desktop"], hostApiVersion: "1.0.0"}, assurance: "repeatable", approvedAt: at, approvedBy: "principal.design", createdAt: at};
  const report = {scope: profile.scope, status: "completed", sourceDigest: sha("c"), cases: HEADLESS_SYSTEM_TEST_CASES.map(id => ({id, outcome: "passed"})),
    counts: {passed: 8, failed: 0, notApplicable: 0}, allocation: {created: true, disposed: true, records: 0, auditEntries: 0, storedBytes: 0, limitDenials: 0}};
  const envelope = {schemaVersion: "aisb-system-test-evidence-v1", taskId, fingerprint: "e".repeat(64), approvalRevision: 2, step: 1,
    source: sha("c"), profileId: profile.id, report};
  const initialBytes = new TextEncoder().encode(canonicalizeSystemBuildValue(envelope));
  const state = {live: true, allowed: true, asset: true, artifact: true, resource: true, build, release, record, revision, bytes: initialBytes,
    reads: [] as string[], artifactReads: 0, beforeRead: undefined as undefined | ((name: string) => void | Promise<void>)};
  const target = readUiControlLeaseTarget({hostIncarnationId: f.host, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID(),
    requestId: randomUUID(), attemptId: randomUUID(), leaseId: randomUUID(), generation: 1})!;
  const authority: SystemWindowContentsReadAuthority = {target, context: {organizationId, workspaceId, principalId: "principal.design"},
    isCurrent: () => state.live, stillAllowed: async () => state.allowed};
  const access = {async authorize(workspace: typeof workspaceId, _operation: string, scope: string) {
    assert.equal(workspace, workspaceId); assert.equal(scope, "asset:read"); if (!state.asset) throw Error("Synthetic private access denial");}};
  const systems = new ReadSystemWindowContentsUseCase({organizationId, workspaceAccess: access, allowHistoricalRevision: true,
    readers: {async readRecord() {return state.record;}, async readRevision() {return state.revision;}},
    resourceAccess: {async authorize() {if (!state.resource) throw Error("Synthetic private resource denial");}}});
  const dependencies: ConstructorParameters<typeof Reader>[0] = {organizationId, workspaceAccess: access, systems,
    builds: {async readBuild(workspace, id) {assert.equal(this, dependencies.builds); assert.equal(workspace, workspaceId); assert.equal(id, buildId);
      state.reads.push("build"); await state.beforeRead?.("build"); return state.build;},
    async readRelease(workspace, id) {assert.equal(this, dependencies.builds); assert.equal(workspace, workspaceId); assert.equal(id, releaseId);
      state.reads.push("release"); await state.beforeRead?.("release"); return state.release;}},
    artifacts: {async readVerified<T>(workspace: typeof workspaceId, descriptor: SystemBuildArtifactDescriptor, options?: {readonly maximumBytes: number}) {
      assert.equal(this, dependencies.artifacts); assert.equal(workspace, workspaceId); assert.equal(descriptor.kind, "evidence");
      assert.deepEqual(options, {maximumBytes: profile.limits.maxReportBytes}); assert.ok(Object.isFrozen(options));
      state.artifactReads++; state.reads.push("artifact"); await state.beforeRead?.("artifact"); return state.bytes as T;
    }}, artifactAccess: {async authorize(workspace) {assert.equal(workspace, workspaceId); if (!state.artifact) throw Error("Synthetic private artifact denial");}},
  };
  const reader = new Reader(dependencies), source = {systemId: record.systemId, revisionId: revision.revisionId};
  const buildTarget: SystemWindowEvidenceTarget = {...source, kind: "build", buildId, expectedBuildRevision: 3};
  const releaseTarget: SystemWindowEvidenceTarget = {...source, kind: "release", releaseId, releaseDigest: release.releaseDigest};
  const testTarget = (): SystemWindowEvidenceTarget => ({...source, kind: "test", buildId, expectedBuildRevision: 3, testTaskId: taskId,
    evidence: {artifactId: normalizeSystemBuildArtifactId("artifact.saved-report"), kind: "evidence", digest: hash(state.bytes), mediaType, sizeBytes: state.bytes.length}});
  return {f, state, dependencies, reader, authority, buildTarget, releaseTarget, testTarget, envelope,
    run: (target: SystemWindowEvidenceTarget = buildTarget) => reader.execute(target, authority)};
}

test("private build/release metadata and verified saved test report retain exact original data without granting full integrity or execution", async () => {
  const f = await fixture();
  for (const target of [f.buildTarget, f.releaseTarget, f.testTarget()]) {
    const value = await f.run(target); assert.ok(value, target.kind); assert.deepEqual(value.target, target);
    assert.equal(value.executionReadiness, "not-checked"); assert.equal(value.effects, "none");
    assert.ok(Object.isFrozen(value) && Object.isFrozen(value.build)); assert.deepEqual(value.build, f.state.build); assert.notEqual(value.build, f.state.build);
    if (value.kind === "test") {assert.deepEqual(value.report, f.envelope.report); assert.equal(value.artifactIntegrity, "selected-evidence-verified");}
    else assert.equal(value.artifactIntegrity, "not-checked");
  }
  assert.equal(f.state.artifactReads, 1);
});

test("current actor, lease, workspace and independent artifact permission remain required", async () => {
  for (const kind of ["lease", "policy", "asset", "actor", "workspace", "artifact"] as const) {
    const f = await fixture();
    if (kind === "lease") f.state.live = false;
    if (kind === "policy") f.state.allowed = false;
    if (kind === "asset") f.state.asset = false;
    if (kind === "actor") f.authority.context.organizationId = undefined;
    if (kind === "workspace") f.authority.context.workspaceId = "workspace.foreign";
    if (kind === "artifact") f.state.artifact = false;
    assert.equal(await f.run(f.testTarget()), undefined, kind); assert.equal(f.state.artifactReads, 0);
  }
});

test("stale build, foreign source, changed release and inconsistent immutable release parts deny", async () => {
  const f = await fixture(); assert.equal(await f.run({...f.buildTarget, expectedBuildRevision: 2} as SystemWindowEvidenceTarget), undefined);
  f.state.build = {...f.state.build, systemId: "system.foreign" as typeof f.state.build.systemId}; assert.equal(await f.run(), undefined);
  const g = await fixture(); g.state.release = {...g.state.release, lockDigest: sha("a")}; assert.equal(await g.run(g.releaseTarget), undefined);
  const h = await fixture(); h.state.release = {...h.state.release, artifacts: []}; assert.equal(await h.run(h.releaseTarget), undefined);
});

test("actual verified bytes must retain selected hash, task, fixed profile, manifest source and report counts", async () => {
  const f = await fixture(), selected = f.testTarget(); f.state.bytes = new Uint8Array(f.state.bytes.length);
  assert.equal(await f.run(selected), undefined);
  for (const patch of [{taskId: randomUUID()}, {source: sha("a")}, {profileId: "arbitrary-code"},
    {report: {...f.envelope.report, counts: {passed: 0, failed: 0, notApplicable: 0}}}, {extra: "Synthetic private text"}]) {
    const g = await fixture(); g.state.bytes = new TextEncoder().encode(canonicalizeSystemBuildValue({...g.envelope, ...patch}));
    assert.equal(await g.run(g.testTarget()), undefined);
  }
});

test("permission, original methods and saved snapshots are rechecked after artifact reads", async () => {
  for (const kind of ["artifact", "policy", "lease", "actor", "reader", "source", "build"] as const) {
    const f = await fixture();
    f.state.beforeRead = name => {if (name !== "artifact") return;
      if (kind === "artifact") f.state.artifact = false;
      if (kind === "policy") f.state.allowed = false;
      if (kind === "lease") f.state.live = false;
      if (kind === "actor") f.authority.context.principalId = "principal.foreign";
      if (kind === "reader") f.dependencies.builds.readBuild = async () => assert.fail("Replacement reader cannot run.");
      if (kind === "source") f.state.record = {...f.state.record, revision: f.state.record.revision + 1};
      if (kind === "build") f.state.build = {...f.state.build, revision: f.state.build.revision + 1};
    };
    assert.equal(await f.run(f.testTarget()), undefined, kind);
  }
  const f = await fixture(); let builds = 0;
  f.state.beforeRead = name => {if (name === "build" && ++builds === 2) f.state.artifact = false;};
  assert.equal(await f.run(f.testTarget()), undefined, "Artifact rights withdrawn during final source reads cannot disclose evidence.");
});

test("active selectors and asynchronous currentness have no authority and missing artifact composition denies only test views", async () => {
  const f = await fixture(); let traps = 0;
  assert.equal(await f.reader.execute(new Proxy({}, {ownKeys() {traps++; return [];}}), f.authority), undefined); assert.equal(traps, 0);
  const missing = new Reader({...f.dependencies, artifacts: undefined}); assert.equal(await missing.execute(f.testTarget(), f.authority), undefined);
  assert.ok(await missing.execute(f.buildTarget, f.authority));
  const asyncCurrent = {...f.authority, isCurrent: (() => Promise.reject(Error("Synthetic private denial"))) as never};
  assert.equal(await f.reader.execute(f.testTarget(), asyncCurrent), undefined);
  Object.assign(f.dependencies.artifacts!, {isCurrent: () => false});
  assert.equal(await f.run(f.testTarget()), undefined, "A private projection's retired owner cannot authorize reads.");
  Object.assign(f.dependencies.artifacts!, {isCurrent: () => Promise.reject(Error("Synthetic private denial"))});
  assert.equal(await f.run(f.testTarget()), undefined, "Currentness must be synchronous, including for projected owners.");
});
