import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, readHeadlessAssetDraftTransitionRequest, headlessAssetDraftTransitionTarget,
  parseHeadlessReadRequest, parseHeadlessBuildPlanProposal, readHeadlessAssetDraftTransitionReference} from "../index";
import {host, workspaceId, key} from "../../../application/use-cases/asset/tests/headless-asset-draft-fixture";

const input = {hostIncarnationId: host, workspaceId, idempotencyKey: key};
const changes = [
  {kind: "review-studio", draftId: "studio.existing", expectedRevision: 1},
  {kind: "publish-studio", draftId: "studio.existing", expectedRevision: 2},
  {kind: "review-derived", customizationId: "customization.existing", expectedRevision: 1},
  {kind: "publish-derived", customizationId: "customization.existing", expectedRevision: 2},
];
test("four exact transition intents detach without activating existing public operations", () => {
  for (const change of changes) {
    const request = {version, operation: "assets.transition-draft", input: {...input, change}};
    const parsed = readHeadlessAssetDraftTransitionRequest(request, host); assert.ok(parsed.ok);
    assert.deepEqual(parsed.request, request); assert.notEqual(parsed.request.input.change, change);
    const target = headlessAssetDraftTransitionTarget(parsed.request);
    assert.equal(target.kind, change.kind.endsWith("studio") ? "studio" : "derived");
    assert.equal(parseHeadlessReadRequest(request, host).ok, false);
    assert.equal(parseHeadlessBuildPlanProposal({...input, steps: [{operation: request.operation, idempotencyKey: key, change}]},
      host, {allowLocalFileSave: false, allowAssetDraftChanges: true}).ok, false);
  }
});
test("transition parsing denies identity, authority, source and lifecycle injection", () => {
  for (const change of changes) {
    const unsafeIdentity = 'draftId' in change ? {...change, draftId: "../private"} : {...change, customizationId: "../private"};
    const extraIdentity = 'draftId' in change ? {...change, customizationId: "customization.other"} : {...change, draftId: "studio.other"};
    for (const bad of [{...change, expectedRevision: 0}, {...change, expectedRevision: 1.5}, {...change, expectedRevision: Number.MAX_SAFE_INTEGER + 1},
      {...change, actorId: "other"}, {...change, sourceFiles: []}, {...change, trust: "approved"}, {...change, status: "published"},
      {...change, kind: "promote"}, unsafeIdentity, extraIdentity]) {
      assert.equal(readHeadlessAssetDraftTransitionRequest({version, operation: "assets.transition-draft", input: {...input, change: bad}}, host).ok, false);
    }
  }
  const request = {version, operation: "assets.transition-draft", input: {...input, change: changes[0]}};
  for (const bad of [{...request, approved: true}, {...request, input: {...request.input, organizationId: "other"}},
    {...request, input: {...request.input, sourceFingerprint: "forged"}}, {...request, input: {...request.input, idempotencyKey: "not-a-nonce"}}])
    assert.equal(readHeadlessAssetDraftTransitionRequest(bad, host).ok, false);
  let evaluated = 0;
  assert.equal(readHeadlessAssetDraftTransitionRequest({...request, input: {...input, get change() {evaluated++; return changes[0];}}}, host).ok, false);
  assert.equal(evaluated, 0);
});
test("transition parsing preserves fixed version and current-host failures", () => {
  const request = {version, operation: "assets.transition-draft", input: {...input, change: changes[0]}};
  assert.deepEqual(readHeadlessAssetDraftTransitionRequest({...request, version: "future"}, host), {ok: false, code: "headless.unsupported-version"});
  assert.deepEqual(readHeadlessAssetDraftTransitionRequest({...request, input: {...request.input, hostIncarnationId: "3bf65111-160a-4ab6-93f2-d7f4c8c83277"}}, host),
    {ok: false, code: "headless.host-changed"});
});

test("confirmed references contain only exact original lifecycle and snapshot metadata", () => {
  const common = {workspaceId, definitionRef: {kind: "asset-definition-version", id: "asset.report", version: "1.0.0"}, revision: 2,
    updatedAt: "2026-11-30T00:00:00.000Z", sourceSnapshotId: "source-snapshot.reviewed", reviewDigest: "sha256:" + "a".repeat(64), executionReadiness: "not-checked"};
  for (const identity of [{kind: "studio", draftId: "studio.existing"}, {kind: "derived", customizationId: "customization.existing"}]) {
    for (const draftStatus of ["reviewed", "published"]) {
      const reference = {...identity, ...common, draftStatus};
      const parsed = readHeadlessAssetDraftTransitionReference(reference); assert.deepEqual(parsed, reference); assert.notEqual(parsed.definitionRef, reference.definitionRef);
      for (const fault of [{draftStatus: "draft"}, {executionReadiness: "ready"}, {revision: 0}, {sourceSnapshotId: "../private"},
        {reviewDigest: "forged"}, {updatedAt: "2026-02-31T00:00:00.000Z"}, {definitionRef: {...common.definitionRef, version: ""}},
        {sourceArtifact: {}}, {materializedBy: "private-actor"}, {trustLevel: "approved"}, {content: "Private"}])
        assert.throws(() => readHeadlessAssetDraftTransitionReference({...reference, ...fault}));
      let active = 0;
      assert.throws(() => readHeadlessAssetDraftTransitionReference({...reference, get reviewDigest() {active++; return common.reviewDigest;}}));
      assert.equal(active, 0);
    }
  }
});
