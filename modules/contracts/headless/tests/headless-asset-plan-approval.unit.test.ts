import assert from "node:assert/strict";
import test from "node:test";
import {parseHeadlessBuildPlanProposal, HEADLESS_CONTRACT_VERSION, type HeadlessHostIncarnationId} from "../index";
import {readHeadlessAssetPlanChangeRequest, readHeadlessSavedAssetPlanReference} from "../headless-asset-plan-change";
import {readDesktopPlanApprovalView, type DesktopPlanApprovalView} from "../desktop-headless-plan-approval";
import {createWorkspaceId} from "../../workspace";
const host = "a19268c1-5938-4fb0-a61f-9c38c9824d64" as HeadlessHostIncarnationId;
const step = {operation: "assets.change-plan", idempotencyKey: "2bf65111-160a-4ab6-93f2-d7f4c8c83277",
  sourceFingerprint: `sha256:${"a".repeat(64)}`, change: {kind: "create", name: "Report"}};
const proposal = {hostIncarnationId: host, workspaceId: "workspace.plan", steps: [step]};
test("asset changes require explicit original proposal capability and an exact source tag", () => {
  assert.equal(parseHeadlessBuildPlanProposal(proposal, host).ok, false);
  const parsed = parseHeadlessBuildPlanProposal(proposal, host, {allowLocalFileSave: false, allowAssetPlanChanges: true}); assert.ok(parsed.ok);
  assert.equal(parsed.preview.version, "aisb-build-plan-preview-v16");
  assert.match(JSON.stringify(parsed.preview), /Report/); // The user must see the requested change before approving.
  assert.doesNotMatch(JSON.stringify(parsed.preview), /projectedFields|provenance|configuration/);
  assert.equal(parseHeadlessBuildPlanProposal({...proposal, steps: [{...step, sourceFingerprint: undefined}]}, host, {allowLocalFileSave: false, allowAssetPlanChanges: true}).ok, false);
  assert.equal(parseHeadlessBuildPlanProposal({...proposal, steps: [step, {...step, idempotencyKey: "3bf65111-160a-4ab6-93f2-d7f4c8c83277"}]}, host, {allowLocalFileSave: false, allowAssetPlanChanges: true}).ok, true);
  const rename = {...step, change: {kind: "rename", name: "Report", planId: "plan.existing"}};
  assert.equal(parseHeadlessBuildPlanProposal({...proposal, steps: [rename, {...rename, idempotencyKey: "3bf65111-160a-4ab6-93f2-d7f4c8c83277"}]}, host, {allowLocalFileSave: false, allowAssetPlanChanges: true}).ok, false);
});
test("compound builds are bounded static known inputs, not scripts or replacement records", () => {
  const change = {kind: "build", name: "Report", assets: [{projectionId: "projection.data"}, {projectionId: "projection.output", role: "output"}],
    connections: [{sourceProjectionId: "projection.data", targetProjectionId: "projection.output", relationshipKind: "feeds-into"}]};
  const request = (value: unknown) => ({version: HEADLESS_CONTRACT_VERSION, operation: step.operation,
    input: {hostIncarnationId: host, workspaceId: proposal.workspaceId, idempotencyKey: step.idempotencyKey, change: value}});
  assert.ok(readHeadlessAssetPlanChangeRequest(request(change), host).ok);
  for (const invalid of [{...change, assets: []}, {...change, assets: Array(65).fill(change.assets[0])}, {...change, assets: [change.assets[0], change.assets[0]]},
    {...change, connections: [...change.connections, ...change.connections]}, {...change, connections: [{...change.connections[0], targetProjectionId: "projection.unknown"}]},
    {...change, status: "valid"}, {...change, execute: "external"}]) assert.equal(readHeadlessAssetPlanChangeRequest(request(invalid), host).ok, false);
});
test("saved references expose only exact finite metadata and never extra private fields", () => {
  const value = {workspaceId: proposal.workspaceId, planId: "plan.report", updatedAt: "2026-11-30T00:00:00.000Z", planStatus: "draft", executionReadiness: "not-checked"};
  assert.deepEqual(readHeadlessSavedAssetPlanReference(value), value);
  for (const invalid of [{...value, name: "Private"}, {...value, executionReadiness: "ready"}, {...value, planStatus: "DRAFT"}, {...value, updatedAt: "2026-11-30"}])
    assert.throws(() => readHeadlessSavedAssetPlanReference(invalid));
});
test("asset approval views require explicit capability and a complete original approval state", () => {
  type AssetPreview = Extract<DesktopPlanApprovalView["preview"], {version: "aisb-build-plan-preview-v16"}>;
  const supported: [AssetPreview] extends [never] ? false : true = true;
  assert.equal(supported, true);
  const decoded = parseHeadlessBuildPlanProposal(proposal, host, {allowLocalFileSave: false, allowAssetPlanChanges: true}); assert.ok(decoded.ok);
  const selection = {workspaceId: createWorkspaceId(proposal.workspaceId), registeredClientId: step.idempotencyKey, fingerprint: "a".repeat(64)};
  assert.equal(readDesktopPlanApprovalView({selection, viewId: step.idempotencyKey, preview: decoded.preview, state: {}}, selection,
    {allowLocalFileSave: false, allowAssetPlanChanges: true}), undefined);
  const packet = {selection, viewId: step.idempotencyKey, preview: decoded.preview, state: {fingerprint: selection.fingerprint,
    revision: 1, stepCount: 1, expiresAt: 2_000_000_000_000, status: "pending", approvedSteps: 0}};
  assert.equal(readDesktopPlanApprovalView(packet, selection), undefined);
  assert.ok(readDesktopPlanApprovalView(packet, selection, {allowLocalFileSave: false, allowAssetPlanChanges: true}));
});
