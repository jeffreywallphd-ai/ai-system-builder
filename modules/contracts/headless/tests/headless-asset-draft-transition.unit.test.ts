import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, readHeadlessAssetDraftTransitionRequest, headlessAssetDraftTransitionTarget,
  parseHeadlessReadRequest, parseHeadlessBuildPlanProposal} from "../index";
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
