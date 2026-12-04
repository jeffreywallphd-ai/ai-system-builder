import assert from "node:assert/strict";
import test from "node:test";
import {readSystemWindowEvidenceTarget} from "../headless-system-window-evidence";
import {HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE as mediaType, HEADLESS_SYSTEM_TEST_PROFILE as profile} from "../headless-system-test";
import {readUiPresentationIntent} from "../ui-control-delivery";
import {UI_PRESENTATION_ACTIONS} from "../ui-control-authority";

const digest = "sha256:" + "a".repeat(64), source = {systemId: "system.saved", revisionId: "revision.saved"};
const build = {...source, kind: "build", buildId: "build.saved", expectedBuildRevision: 3};
const evidence = {artifactId: "artifact.evidence", kind: "evidence", digest, mediaType, sizeBytes: 1000};
const target = {...source, kind: "test", buildId: "build.saved", expectedBuildRevision: 3,
  testTaskId: "fd056d5b-3477-4e67-929e-5bdc5e40cb48", evidence};

test("private saved selectors retain exact original build revision, release digest and test evidence metadata", () => {
  for (const value of [build, target, {...source, kind: "release", releaseId: "release.saved", releaseDigest: digest}]) {
    const decoded = readSystemWindowEvidenceTarget(value); assert.deepEqual(decoded, value); assert.notEqual(decoded, value);
    assert.equal(readUiPresentationIntent(value), undefined, "Private selector data is not an enabled window action.");
  }
  const decoded = readSystemWindowEvidenceTarget(target); assert.ok(decoded?.kind === "test");
  assert.notEqual(decoded.evidence, evidence);
  assert.equal((UI_PRESENTATION_ACTIONS as readonly string[]).includes("show-system-evidence"), false);
});

test("private evidence selectors reject loose source identity, extra authority and unbounded artifact metadata", () => {
  for (const patch of [{systemId: "../private"}, {revisionId: " revision.saved"}, {expectedBuildRevision: 0},
    {expectedBuildRevision: Number.POSITIVE_INFINITY}, {buildId: "secret_private"}, {workspaceId: "workspace.foreign"},
    {allowHistoricalRevision: true}, {permission: "artifact:read"}, {kind: "execute"}, {testTaskId: "loose"}])
    assert.equal(readSystemWindowEvidenceTarget({...target, ...patch}), undefined);
  for (const patch of [{kind: "log"}, {mediaType: "text/html"}, {sizeBytes: 0}, {sizeBytes: profile.limits.maxReportBytes + 1},
    {digest: "sha256:" + "A".repeat(64)}, {artifactId: "../private"}, {path: "synthetic/file"}, {content: "unapproved"}])
    assert.equal(readSystemWindowEvidenceTarget({...target, evidence: {...evidence, ...patch}}), undefined);
  assert.equal(readSystemWindowEvidenceTarget({...build, testTaskId: target.testTaskId}), undefined);
  assert.equal(readSystemWindowEvidenceTarget({...source, kind: "release", releaseId: "release.saved", releaseDigest: "loose"}), undefined);
});

test("active selector fields are rejected before getters can run", () => {
  let calls = 0;
  const active = {...target}; Object.defineProperty(active, "buildId", {enumerable: true, get() {calls++; return "build.saved";}});
  assert.equal(readSystemWindowEvidenceTarget(active), undefined);
  const item = {...evidence}; Object.defineProperty(item, "digest", {enumerable: true, get() {calls++; return digest;}});
  assert.equal(readSystemWindowEvidenceTarget({...target, evidence: item}), undefined); assert.equal(calls, 0);
});
