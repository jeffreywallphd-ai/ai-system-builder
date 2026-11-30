import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, readHeadlessAssetDraftReadRequest, readHeadlessAssetDraftInputs, readHeadlessPreparedAssetDraftChange,
  parseHeadlessReadRequest, headlessAssetDraftChangeTarget, parseHeadlessBuildPlanProposal, readHeadlessPlanReviewAgentRequest} from "../index";
import {draftFixture, host, workspaceId} from "../../../application/use-cases/asset/tests/headless-asset-draft-fixture";

const input = {hostIncarnationId: host, workspaceId};
function read(selection: unknown) {
  const parsed = readHeadlessAssetDraftReadRequest({version, operation: "assets.draft-inputs", input: {...input, selection}}, host); assert.ok(parsed.ok); assert.equal(parsed.request.operation, "assets.draft-inputs");
  assert.ok(parsed.request.operation === "assets.draft-inputs"); return parsed.request;
}
test("draft input selectors remain finite, exact and recognized by the original read family", () => {
  for (const selection of [{kind: "studio-drafts", limit: 3}, {kind: "derived-drafts"}, {kind: "bases"}, {kind: "studio-draft", draftId: "studio.existing"},
    {kind: "derived-draft", customizationId: "customization.existing"}]) {
    const request = read(selection); assert.deepEqual(parseHeadlessReadRequest(request, host), {ok: true, request});
  }
  for (const selection of [{kind: "studio-draft", draftId: "studio.existing", limit: 3}, {kind: "bases", limit: 33}, {kind: "bases", limit: 0},
    {kind: "bases", sourceArtifact: "private"}, {kind: "studio-draft", customizationId: "other"}, {kind: "source-files"}, {kind: "bases", cursor: "x".repeat(2049)}]) {
    assert.deepEqual(readHeadlessAssetDraftReadRequest({version, operation: "assets.draft-inputs", input: {...input, selection}}, host), {ok: false, code: "headless.invalid-request"});
  }
});
test("four prepared changes keep original exact intents, target and source correspondence without claiming approval", async () => {
  const f = await draftFixture();
  for (const change of f.changes) {
    const raw = f.request(change), original = await f.compiler.execute(raw, f.authority); assert.ok(original.ok);
    const decoded = readHeadlessAssetDraftReadRequest({...raw, operation: "assets.prepare-draft-change"}, host); assert.ok(decoded.ok && decoded.request.operation === "assets.prepare-draft-change");
    const preparedRequest = decoded.request;
    const value = {workspaceId, target: headlessAssetDraftChangeTarget(original.prepared.request),
      proposal: {operation: "assets.change-draft", idempotencyKey: raw.input.idempotencyKey, change: original.prepared.request.input.change, sourceFingerprint: original.prepared.sourceFingerprint},
      requiredScopes: ["workspace:read", "asset:read", "asset:write"], approval: "required", effects: "none", executionReadiness: "not-checked"};
    assert.deepEqual(readHeadlessPreparedAssetDraftChange(value, preparedRequest), value);
    assert.deepEqual(readHeadlessPreparedAssetDraftChange(value, {version, operation: "assets.prepare-draft-change", input: {...raw.input, change}}), value,
      "An otherwise valid raw intent must correlate after the same original normalization.");
    for (const bad of [{...value, approval: "approved"}, {...value, effects: "saved"}, {...value, source: "Private saved source"},
      {...value, proposal: {...value.proposal, idempotencyKey: "3bf65111-160a-4ab6-93f2-d7f4c8c83277"}}, {...value, target: {kind: "studio", draftId: "studio.other"}}]) {
      assert.throws(() => readHeadlessPreparedAssetDraftChange(bad, preparedRequest));
    }
  }
});

test("draft proposals need their separate capability, exact source and independent targets", async () => {
  const f = await draftFixture(), caps = {allowLocalFileSave: false, allowAssetDraftChanges: true};
  const steps = f.changes.map((change, index) => ({operation: "assets.change-draft", idempotencyKey: `2bf65111-160a-4ab6-93f2-d7f4c8c8327${index}`,
    change, sourceFingerprint: `sha256:${"b".repeat(64)}`}));
  const proposal = {hostIncarnationId: host, workspaceId, steps};
  for (const change of steps) {
    const one = {...proposal, steps: [change]};
    for (const flags of [{}, {allowAssetPlanChanges: true}, {allowModelTraining: true}])
      assert.equal(parseHeadlessBuildPlanProposal(one, host, {allowLocalFileSave: false, ...flags}).ok, false);
    const parsed = parseHeadlessBuildPlanProposal(one, host, caps); assert.ok(parsed.ok);
    assert.equal(parsed.preview.version, "aisb-build-plan-preview-v17");
    const noSource = {...change}; Reflect.deleteProperty(noSource, "sourceFingerprint");
    assert.equal(parseHeadlessBuildPlanProposal({...one, steps: [noSource]}, host, caps).ok, false);
    assert.equal(readHeadlessPlanReviewAgentRequest({version, operation: "plan.submit", input: {...one, fingerprint: "a".repeat(64)}}, host).ok, false);
  }
  const edit = steps[1];
  assert.equal(parseHeadlessBuildPlanProposal({...proposal, steps: [edit, {...edit, idempotencyKey: "3bf65111-160a-4ab6-93f2-d7f4c8c83277"}]}, host, caps).ok, false);
  const create = steps[0];
  assert.equal(parseHeadlessBuildPlanProposal({...proposal, steps: [create, {...create, idempotencyKey: "3bf65111-160a-4ab6-93f2-d7f4c8c83277"}]}, host, caps).ok, false);
});
test("input replies expose bounded references and reject saved contents, wrong scope, duplicates and incompatible status", () => {
  const request = read({kind: "studio-drafts", limit: 1}), definitionRef = {kind: "asset-definition-version", id: "asset.test", version: "1.0.0"};
  const summary = {kind: "studio", draftId: "studio.test", definitionRef, workspaceId, revision: 1, updatedAt: "2026-11-30T00:00:00.000Z", draftStatus: "draft", authorship: "ai-generated"};
  const value = {workspaceId, kind: "studio-drafts", drafts: [summary], effects: "none", executionReadiness: "not-checked"};
  assert.deepEqual(readHeadlessAssetDraftInputs(value, request), value);
  for (const bad of [{...value, drafts: [summary, summary]}, {...value, drafts: [{...summary, semanticDefinition: {defaultConfiguration: {private: "value"}}}]},
    {...value, drafts: [{...summary, workspaceId: "workspace.other"}]}, {...value, drafts: [{...summary, kind: "derived"}]}, {...value, drafts: [{...summary, draftStatus: "approved"}]},
    {...value, drafts: [{...summary, sourceArtifact: "private"}]}, {...value, source: "Private"}, {...value, nextCursor: "raw/cursor"}]) assert.throws(() => readHeadlessAssetDraftInputs(bad, request));
});
