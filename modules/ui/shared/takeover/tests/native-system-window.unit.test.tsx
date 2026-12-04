import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {renderToStaticMarkup} from "react-dom/server";
import {designFixture} from "../../../../application/use-cases/system-builder/tests/headless-system-design-preparation.fixture";
import type {SystemWindowContents} from "../../../../application/ports/system-builder/system-window-contents-read.port";
import type {SystemWindowEvidenceContents} from "../../../../application/ports/system-builder/system-window-evidence-contents-read.port";
import {HEADLESS_SYSTEM_TEST_CASES, HEADLESS_SYSTEM_TEST_PROFILE, HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE} from "../../../../contracts/headless";
import {normalizeSystemBuildId, normalizeSystemBuildArtifactId, normalizeSystemReleaseId, type SystemBuildRecord, type SystemRelease} from "../../../../contracts/system-build";
import {NativeSystemWindow} from "../NativeSystemWindow";
import {readNativeSystemWindowContents, type SavedSystemWindowContents} from "../savedWindowContents";

async function fixture() {
  const original = await designFixture(), revision = original.revision;
  const record = (await original.repository.readRecord(original.workspaceId, revision.systemId))!;
  const target = {action: "open-system" as const, systemId: record.systemId, revisionId: revision.revisionId};
  const contents: SystemWindowContents = {workspaceId: original.workspaceId, target, record, revision, effects: "none", executionReadiness: "not-checked"};
  const sha = `sha256:${"a".repeat(64)}` as const;
  const manifest = {artifactId: normalizeSystemBuildArtifactId("artifact.saved-manifest"), kind: "manifest" as const, digest: sha, sizeBytes: 10, mediaType: "application/json"};
  const build: SystemBuildRecord = {buildId: normalizeSystemBuildId("build.saved"), targetWorkspaceId: original.workspaceId, systemId: record.systemId,
    systemRevisionId: revision.revisionId, revision: 1, status: "succeeded", outputArtifacts: [manifest], evidenceArtifacts: [], diagnostics: [], assurance: "repeatable",
    cancellationRequested: false, createdAt: record.createdAt, requestedBy: "principal.synthetic", lockDigest: sha};
  const report = {scope: HEADLESS_SYSTEM_TEST_PROFILE.scope, status: "completed" as const, sourceDigest: sha,
    cases: HEADLESS_SYSTEM_TEST_CASES.map(id => ({id, outcome: "passed" as const})), counts: {passed: 8, failed: 0, notApplicable: 0},
    allocation: {created: true, disposed: true as const, records: 0 as const, auditEntries: 0 as const, storedBytes: 0 as const, limitDenials: 0}};
  const evidence = {artifactId: normalizeSystemBuildArtifactId("artifact.saved-report"), kind: "evidence" as const, digest: sha,
    sizeBytes: 2048, mediaType: HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE};
  const source = {systemId: record.systemId, revisionId: revision.revisionId}, taskId = randomUUID();
  const testContents: SystemWindowEvidenceContents = {...contents, target: {...source, kind: "test", buildId: build.buildId, expectedBuildRevision: 1, testTaskId: taskId, evidence},
    kind: "test", build, report, testTaskId: taskId, evidence, artifactIntegrity: "selected-evidence-verified"};
  return {original, contents, build, testContents, source};
}
function decode(contents: SavedSystemWindowContents) {return readNativeSystemWindowContents(contents, contents.target, contents.workspaceId);}
function markup(contents: SavedSystemWindowContents) {
  return renderToStaticMarkup(<NativeSystemWindow view={{key: 1, contents, isCurrent: () => true}} onReady={() => assert.fail("SSR is not connected readiness.")}
    onUnavailable={() => {}}/>);
}

test("private saved System display detaches the original multi-component revision and matches exact selection", async () => {
  const f = await fixture(), value = decode(f.contents); assert.ok(value); assert.notEqual(value, f.contents);
  assert.ok(value.revision.instances.length >= 3); assert.deepEqual(value.revision, f.original.revision);
  assert.equal(readNativeSystemWindowContents(f.contents, {...f.contents.target, action: "show-validation"}, f.contents.workspaceId), undefined);
  assert.equal(readNativeSystemWindowContents(f.contents, f.contents.target, "workspace.other"), undefined);
  assert.equal(decode({...f.contents, target: {...f.source, action: "select-component", instanceId: "instance.missing"}}), undefined);
  const selected = {...f.contents, target: {...f.source, action: "select-component" as const, instanceId: String(f.original.page.instanceId)}};
  assert.ok(decode(selected)); assert.match(markup(selected), /Saved System component/);
});

test("ordinary saved views require the current revision while evidence retains its exact older source", async () => {
  const f = await fixture(), record = {...f.contents.record, currentRevisionId: "revision.newer" as typeof f.contents.revision.revisionId};
  assert.equal(decode({...f.contents, record}), undefined);
  const older = {...f.testContents, record}; assert.ok(decode(older)); assert.match(markup(older), /earlier saved revision/);
  assert.equal(decode({...older, record: {...record, status: "archived"}}), undefined);
  assert.equal(decode({...older, record: {...record, archivedAt: "2026-12-04T00:00:00.000Z"}}), undefined);
});

test("saved report display checks original fixed-profile counts, task, manifest and descriptor correlation", async () => {
  const f = await fixture(), value = f.testContents; assert.ok(decode(value));
  if (value.kind !== "test") assert.fail();
  for (const invalid of [{...value, testTaskId: randomUUID()}, {...value, artifactIntegrity: "not-checked"},
    {...value, evidence: {...value.evidence, digest: `sha256:${"b".repeat(64)}`}},
    {...value, report: {...value.report, counts: {passed: 7, failed: 0, notApplicable: 0}}},
    {...value, build: {...value.build, revision: 2}}, {...value, build: {...value.build, outputArtifacts: []}}]) {
    assert.equal(readNativeSystemWindowContents(invalid, value.target, value.workspaceId), undefined);
  }
  const html = markup(value); assert.match(html, /saved report was verified/); assert.match(html, /Execution readiness has not been checked/);
  assert.equal((html.match(/: passed<\/li>/g) ?? []).length, 8);
});

test("saved build and publication views correlate source and disclose unchecked artifacts", async () => {
  const f = await fixture();
  const build: SystemWindowEvidenceContents = {...f.contents, kind: "build", build: f.build, artifactIntegrity: "not-checked",
    target: {...f.source, kind: "build", buildId: f.build.buildId, expectedBuildRevision: 1}};
  assert.ok(decode(build)); assert.match(markup(build), /artifact bytes have not been checked/);
  const lock = {schemaVersion: "1.0", systemId: f.source.systemId, systemRevisionId: f.source.revisionId, systemRevisionDigest: f.build.lockDigest!,
    deploymentProfile: "local-desktop", hostApiVersion: "1.0.0", toolchainProfile: "synthetic", policyCompilerVersion: "1", workflowCompilerVersion: "1",
    schemaCompilerVersion: "1", resolvedImplementations: []} as const;
  const supportingEvidence = {...f.build.outputArtifacts[0]!, artifactId: normalizeSystemBuildArtifactId("artifact.saved-validation"), kind: "evidence" as const};
  const attestedBuild = {...f.build, lock, evidenceArtifacts: [supportingEvidence]};
  const release: SystemRelease = {releaseId: normalizeSystemReleaseId("release.saved"), targetWorkspaceId: f.contents.workspaceId, systemId: f.source.systemId,
    systemRevisionId: f.source.revisionId, sourceBuildId: f.build.buildId, lockDigest: f.build.lockDigest!, releaseDigest: f.build.lockDigest!, lock,
    artifacts: [...attestedBuild.outputArtifacts, ...attestedBuild.evidenceArtifacts], compatibility: {deploymentProfiles: ["local-desktop"], hostApiVersion: "1.0.0"}, assurance: "repeatable",
    approvedAt: f.contents.record.createdAt, approvedBy: "principal.synthetic", createdAt: f.contents.record.createdAt};
  const published: SystemWindowEvidenceContents = {...f.contents, kind: "release", build: attestedBuild, release, artifactIntegrity: "not-checked",
    target: {...f.source, kind: "release", releaseId: release.releaseId, releaseDigest: release.releaseDigest}};
  assert.ok(decode(published)); assert.match(markup(published), /Saved System publication/);
  assert.equal(decode({...published, release: {...release, sourceBuildId: normalizeSystemBuildId("build.other")}}), undefined);
  assert.equal(decode({...published, release: {...release, artifacts: attestedBuild.outputArtifacts}}), undefined,
    "A native publication view must retain its original saved evidence descriptors.");
});

test("malformed replies are data only, bounded and cannot grant effects or render executable text", async () => {
  const f = await fixture(); let getters = 0;
  const invalid = {...f.contents, record: {...f.contents.record}};
  Object.defineProperty(invalid.record, "name", {enumerable: true, get() {getters++; return "Untrusted getter";}});
  assert.equal(readNativeSystemWindowContents(invalid, f.contents.target, f.contents.workspaceId), undefined); assert.equal(getters, 0);
  for (const value of [undefined, {...f.contents, effects: "edit"}, {...f.contents, executionReadiness: "ready"},
    {...f.contents, extra: "caller authority"}, {...f.contents, record: {...f.contents.record, description: "x".repeat(8 * 1024 * 1024)}}]) {
    assert.equal(readNativeSystemWindowContents(value, f.contents.target, f.contents.workspaceId), undefined);
  }
  const html = markup({...f.contents, record: {...f.contents.record, name: '<script>alert("unsafe")</script>'}});
  assert.equal(html.includes("<script>"), false); assert.match(html, /&lt;script&gt;/);
  assert.equal(/>\s*(Save|Publish|Run|Edit)\s*<\/button>/.test(html), false);
  assert.match(html, /No backend code runs/);
});
