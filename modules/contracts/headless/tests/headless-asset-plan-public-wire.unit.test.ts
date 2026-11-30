import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal,
  readHeadlessPlanReviewAgentRequest, readDesktopPlanApprovalView, readHeadlessPlanStepResult,
  type HeadlessAssetPlanChange} from "../index";
import {createWorkspaceId} from "../../workspace";

const rawHost = "a19268c1-5938-4fb0-a61f-9c38c9824d64"; assert.ok(isHeadlessHostIncarnationId(rawHost));
const host = rawHost;
const workspaceId = createWorkspaceId("workspace.plan"), nonce = "2bf65111-160a-4ab6-93f2-d7f4c8c83277";
const sourceFingerprint = `sha256:${"b".repeat(64)}`, fingerprint = "a".repeat(64);
const capabilities = {allowLocalFileSave: false, allowAssetPlanChanges: true} as const;
const selection = {workspaceId, registeredClientId: nonce, fingerprint};
function packet(change: HeadlessAssetPlanChange) {
  const proposal = {hostIncarnationId: host, workspaceId, steps: [{operation: "assets.change-plan", idempotencyKey: nonce,
    sourceFingerprint, change}]};
  const parsed = parseHeadlessBuildPlanProposal(proposal, host, capabilities); assert.ok(parsed.ok);
  return {proposal, view: {selection, viewId: nonce, preview: parsed.preview, state: {fingerprint, revision: 1, stepCount: 1,
    expiresAt: 2_000_000_000_000, status: "pending", approvedSteps: 0}}};
}

test("all closed original plan intents round-trip exact public approval without gaining default admission", () => {
  const changes = [
    {kind: "create", name: "Report", description: "Synthetic report plan"},
    {kind: "build", name: "Report", assets: [{projectionId: "projection.data"}, {projectionId: "projection.report", role: "output"}],
      connections: [{sourceProjectionId: "projection.data", targetProjectionId: "projection.report", relationshipKind: "feeds-into"}]},
    {kind: "rename", planId: "plan.report", name: "Updated report", description: ""},
    {kind: "select-projection", planId: "plan.report", projectionId: "projection.data", label: "Input"},
    {kind: "remove-projection", planId: "plan.report", projectionId: "projection.data"},
    {kind: "set-role", planId: "plan.report", nodeId: "node.report", role: "output"},
    {kind: "connect", planId: "plan.report", sourceNodeId: "node.data", targetNodeId: "node.report", relationshipKind: "feeds-into"},
    {kind: "disconnect", planId: "plan.report", relationshipId: "edge.report"}, {kind: "validate", planId: "plan.report"},
  ] as readonly HeadlessAssetPlanChange[];
  for (const change of changes) {
    const {proposal, view} = packet(change);
    assert.equal(readDesktopPlanApprovalView(view, selection), undefined);
    assert.deepEqual(readDesktopPlanApprovalView(view, selection, capabilities)?.preview, view.preview);
    const request = {version, operation: "plan.submit", input: {...proposal, fingerprint}};
    assert.equal(readHeadlessPlanReviewAgentRequest(request, host).ok, false);
    const decoded = readHeadlessPlanReviewAgentRequest(request, host, capabilities); assert.ok(decoded.ok);
    assert.equal(decoded.request.operation, "plan.submit");
  }
});

test("approval denies altered effects, additional permissions and hidden fields", () => {
  const {view} = packet({kind: "create", name: "Report"});
  const original = view.preview.steps[0];
  for (const corrupt of [{...original, modelCalls: "required"}, {...original, externalProviderCalls: "required"},
    {...original, effect: "saved-system-write"}, {...original, executionReadiness: "ready"},
    {...original, requiredScopes: ["workspace:read", "asset:read", "asset:write", "model:write"]},
    {...original, input: {...original.input, approved: true}}, {...original, privateConfiguration: "synthetic"},
    {...original, input: {...original.input, sourceFingerprint: undefined}}]) {
    assert.equal(readDesktopPlanApprovalView({...view, preview: {...view.preview, steps: [corrupt]}}, selection, capabilities), undefined);
  }
});

test("confirmed saved plan references require enabled capability and exact result correlation", () => {
  const exact = {hostIncarnationId: host, workspaceId, fingerprint, step: 1, approvalRevision: 2};
  const reference = {workspaceId, planId: "plan.report", updatedAt: "2026-11-30T00:00:00.000Z", planStatus: "draft", executionReadiness: "not-checked"};
  const value = {kind: "committed", operation: "assets.change-plan", reference, fingerprint, step: 1, approvalRevision: 2, expiresAt: 2_000_000_000_000};
  assert.equal(readHeadlessPlanStepResult({ok: true, value}, exact).ok, false);
  for (const kind of ["committed", "replayed"]) assert.deepEqual(readHeadlessPlanStepResult({ok: true, value: {...value, kind}}, exact, capabilities), {ok: true, value: {...value, kind}});
  for (const corrupt of [{...value, kind: "started"}, {...value, approvalRevision: 3}, {...value, fingerprint: "c".repeat(64)},
    {...value, step: 2}, {...value, reference: {...reference, workspaceId: "workspace.foreign"}},
    {...value, reference: {...reference, executionReadiness: "ready"}}, {...value, reference: {...reference, name: "Private"}}]) {
    assert.equal(readHeadlessPlanStepResult({ok: true, value: corrupt}, exact, capabilities).ok, false);
  }
});
