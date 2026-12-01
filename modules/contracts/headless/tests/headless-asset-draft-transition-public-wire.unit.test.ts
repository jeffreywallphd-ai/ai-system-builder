import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, parseHeadlessReadRequest, parseHeadlessBuildPlanProposal,
  readHeadlessPreparedAssetDraftTransition, readHeadlessPlanStepResult, readDesktopPlanApprovalView,
  readManagedBrowserPlanApprovalValue, type HeadlessAssetDraftTransition, type HeadlessAssetDraftTransitionPreparationRequest} from "../index";
import {host, workspaceId} from "../../../application/use-cases/asset/tests/headless-asset-draft-fixture";

const caps = {allowLocalFileSave: false, allowAssetDraftTransitions: true};
const tag = "sha256:" + "a".repeat(64);
const changes: HeadlessAssetDraftTransition[] = [{kind: "review-studio", draftId: "studio.review", expectedRevision: 1},
  {kind: "publish-studio", draftId: "studio.publish", expectedRevision: 2},
  {kind: "review-derived", customizationId: "customization.review", expectedRevision: 1},
  {kind: "publish-derived", customizationId: "customization.publish", expectedRevision: 2}];

test("public transition preparation is finite and correlates exact normalized original intent", () => {
  for (const change of changes) {
    const request: HeadlessAssetDraftTransitionPreparationRequest = {version, operation: "assets.prepare-draft-transition", input: {hostIncarnationId: host, workspaceId, idempotencyKey: randomUUID(), change}};
    assert.ok(parseHeadlessReadRequest(request, host).ok);
    const target = "draftId" in change ? {kind: "studio", draftId: change.draftId} : {kind: "derived", customizationId: change.customizationId};
    const value = {workspaceId, target, proposal: {operation: "assets.transition-draft", idempotencyKey: request.input.idempotencyKey, change, sourceFingerprint: tag},
      requiredScopes: ["workspace:read", "asset:read", "asset:write"], approval: "required", reviewValidation: "not-checked", effects: "none", executionReadiness: "not-checked"};
    assert.deepEqual(readHeadlessPreparedAssetDraftTransition(value, request), value);
    for (const fault of [{...value, reviewValidation: "passed"}, {...value, sourceArtifact: {}}, {...value, effects: "write"},
      {...value, proposal: {...value.proposal, change: {...change, expectedRevision: 3}}}, {...value, proposal: {...value.proposal, sourceFingerprint: undefined}},
      {...value, target: {...target, kind: "other"}}, {...value, workspaceId: "workspace.other"}])
      assert.throws(() => readHeadlessPreparedAssetDraftTransition(fault, request));
  }
});

test("v18 requires its independent gate and refuses same-target Save/review/publication guesses", () => {
  for (const change of changes) {
    const step = {operation: "assets.transition-draft", idempotencyKey: randomUUID(), change, sourceFingerprint: tag};
    const proposal = {hostIncarnationId: host, workspaceId, steps: [step]};
    for (const flags of [{}, {allowAssetDraftChanges: true}, {allowAssetPlanChanges: true}, {allowModelTraining: true}])
      assert.equal(parseHeadlessBuildPlanProposal(proposal, host, {allowLocalFileSave: false, ...flags}).ok, false);
    const parsed = parseHeadlessBuildPlanProposal(proposal, host, caps); assert.ok(parsed.ok); assert.equal(parsed.preview.version, "aisb-build-plan-preview-v18");
    assert.equal(parseHeadlessBuildPlanProposal({...proposal, steps: [{...step, sourceFingerprint: undefined}]}, host, caps).ok, false);
    assert.equal(parseHeadlessBuildPlanProposal({...proposal, steps: [step, {...step, idempotencyKey: randomUUID()}]}, host, caps).ok, false);
  }
  const transition = {operation: "assets.transition-draft", idempotencyKey: randomUUID(), change: changes[2], sourceFingerprint: tag};
  const save = {operation: "assets.change-draft", idempotencyKey: randomUUID(), sourceFingerprint: tag,
    change: {kind: "edit-derived", customizationId: "customization.review", expectedRevision: 1, semanticPatch: {"display-name": "Team report"}}};
  for (const steps of [[save, transition], [transition, save]]) assert.equal(parseHeadlessBuildPlanProposal({hostIncarnationId: host, workspaceId, steps}, host, {...caps, allowAssetDraftChanges: true}).ok, false);
});

test("v17 draft canonical preview and fingerprint remain unchanged when transitions are enabled", () => {
  const idempotencyKey = "2bf65111-160a-4ab6-93f2-d7f4c8c83277";
  const change = {kind: "edit-derived", customizationId: "customization.existing", expectedRevision: 1, semanticPatch: {"display-name": "Team report"}};
  const step = {operation: "assets.change-draft", idempotencyKey, change, sourceFingerprint: tag};
  const expected = {version: "aisb-build-plan-preview-v17", hostIncarnationId: host, workspaceId, approval: "required", steps: [{operation: "assets.change-draft",
    input: {idempotencyKey, change, sourceFingerprint: tag}, effect: "custom-asset-draft-write", externalProviderCalls: 0, modelCalls: 0,
    requiredScopes: ["workspace:read", "asset:read", "asset:write"], executionReadiness: "not-checked"}]};
  for (const flags of [{allowLocalFileSave: false, allowAssetDraftChanges: true}, {...caps, allowAssetDraftChanges: true}]) {
    const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId: host, workspaceId, steps: [step]}, host, flags); assert.ok(parsed.ok);
    assert.equal(JSON.stringify(parsed.preview), JSON.stringify(expected));
    assert.equal(createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"), createHash("sha256").update(JSON.stringify(expected)).digest("hex"));
  }
});

test("both approval codecs and finite step results retain explicit transition capability", () => {
  const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId: host, workspaceId, steps: changes.map(change => ({operation: "assets.transition-draft", idempotencyKey: randomUUID(), change, sourceFingerprint: tag}))}, host, caps); assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"), expiresAt = Date.now() + 60_000;
  const selection = {workspaceId, registeredClientId: randomUUID(), fingerprint}, viewId = randomUUID();
  const packet = {selection, viewId, preview: parsed.preview, state: {fingerprint, revision: 1, stepCount: 4, approvedSteps: 0, status: "pending", expiresAt}};
  assert.equal(readDesktopPlanApprovalView(packet, selection, {allowLocalFileSave: false, allowAssetDraftChanges: true}), undefined);
  assert.ok(readDesktopPlanApprovalView(packet, selection, caps));
  assert.ok(readManagedBrowserPlanApprovalValue({operation: "open", selection, document: {hostIncarnationId: host, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()}}, packet, caps));
  const target = {hostIncarnationId: host, workspaceId, fingerprint, step: 1, approvalRevision: 2};
  const reference = {kind: "studio", draftId: "studio.review", workspaceId, definitionRef: {kind: "asset-definition-version", id: "asset.report", version: "1.0.0"},
    revision: 2, updatedAt: "2026-11-30T00:00:00.000Z", draftStatus: "reviewed", sourceSnapshotId: "source-snapshot.reviewed", reviewDigest: tag, executionReadiness: "not-checked"};
  const result = {ok: true, value: {kind: "committed", operation: "assets.transition-draft", reference, fingerprint, step: 1, approvalRevision: 2, expiresAt}};
  assert.equal(readHeadlessPlanStepResult(result, target, {allowLocalFileSave: false, allowAssetDraftChanges: true}).ok, false);
  assert.ok(readHeadlessPlanStepResult(result, target, caps).ok);
});
