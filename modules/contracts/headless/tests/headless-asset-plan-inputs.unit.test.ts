import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessHostIncarnationId, readHeadlessAssetPlanningReadRequest,
  readHeadlessAssetPlanInputs, readHeadlessPreparedAssetPlanChange, parseHeadlessReadRequest} from "../index";
const hostIncarnationId = "a19268c1-5938-4fb0-a61f-9c38c9824d64" as HeadlessHostIncarnationId;
const target = {hostIncarnationId, workspaceId: "plan-workspace"}, nonce = "2bf65111-160a-4ab6-93f2-d7f4c8c83277";
const input = (selection: unknown) => ({version, operation: "assets.plan-inputs", input: {...target, selection}});
const preparation = {version, operation: "assets.prepare-plan-change", input: {...target, idempotencyKey: nonce, change: {kind: "create", name: "Report"}}};
test("closed bounded plan queries and preparation enter the existing read protocol without effects", () => {
  for (const selection of [{kind: "plans"}, {kind: "plans", limit: 1, cursor: "opaque_cursor"}, {kind: "projections", limit: 32}, {kind: "plan", planId: "plan.a"}]) {
    const raw = input(selection), parsed = readHeadlessAssetPlanningReadRequest(raw, hostIncarnationId); assert.ok(parsed.ok); assert.deepEqual(parsed.request, raw);
    assert.ok(parseHeadlessReadRequest(raw, hostIncarnationId).ok);
  }
  const parsed = readHeadlessAssetPlanningReadRequest(preparation, hostIncarnationId); assert.ok(parsed.ok); assert.deepEqual(parsed.request, preparation);
  assert.ok(parseHeadlessReadRequest(preparation, hostIncarnationId).ok);
  for (const selection of [{kind: "plans", limit: 0}, {kind: "plans", limit: 33}, {kind: "plans", limit: 1.5}, {kind: "plans", cursor: "../path"},
    {kind: "plan", planId: "plan.a", cursor: "opaque"}, {kind: "projections", projectedFields: {}}, {kind: "unknown"}])
    assert.equal(readHeadlessAssetPlanningReadRequest(input(selection), hostIncarnationId).ok, false);
  assert.equal(readHeadlessAssetPlanningReadRequest({...preparation, input: {...preparation.input, approved: true}}, hostIncarnationId).ok, false);
});
test("plan lists keep exact workspace and page limits and reject private fields or false readiness", () => {
  const parsed = readHeadlessAssetPlanningReadRequest(input({kind: "plans", limit: 1}), hostIncarnationId); assert.ok(parsed.ok && parsed.request.operation === "assets.plan-inputs"); const request = parsed.request;
  const reference = {workspaceId: target.workspaceId, planId: "plan.a", updatedAt: "2026-11-30T00:00:00.000Z", planStatus: "draft", executionReadiness: "not-checked"};
  const value = {workspaceId: target.workspaceId, kind: "plans", plans: [reference], effects: "none", executionReadiness: "not-checked"};
  assert.deepEqual(readHeadlessAssetPlanInputs(value, request), value);
  for (const bad of [{...value, plans: [{...reference, description: "Private"}]}, {...value, plans: [reference, {...reference, planId: "plan.b"}]},
    {...value, plans: [{...reference, workspaceId: "other-workspace"}]}, {...value, effects: "saved"}, {...value, executionReadiness: "ready"}, {...value, source: "private"}])
    assert.throws(() => readHeadlessAssetPlanInputs(bad, request));
});
test("saved structure admits original IDs, roles and edges and refuses dangling or private data", () => {
  const parsed = readHeadlessAssetPlanningReadRequest(input({kind: "plan", planId: "plan.a"}), hostIncarnationId); assert.ok(parsed.ok && parsed.request.operation === "assets.plan-inputs"); const request = parsed.request;
  const plan = {workspaceId: target.workspaceId, planId: "plan.a", updatedAt: "2026-11-30T00:00:00.000Z", planStatus: "draft", executionReadiness: "not-checked",
    nodes: [{nodeId: "node.a", projectionId: "projection.a", role: "data-source"}, {nodeId: "node.b", projectionId: "projection.b", role: "output"}],
    relationships: [{relationshipId: "edge.a", sourceNodeId: "node.a", targetNodeId: "node.b", relationshipKind: "feeds-into"}]};
  const value = {workspaceId: target.workspaceId, kind: "plan", plan, effects: "none", executionReadiness: "not-checked"};
  assert.deepEqual(readHeadlessAssetPlanInputs(value, request), value);
  for (const bad of [{...plan, nodes: [...plan.nodes, plan.nodes[0]]}, {...plan, nodes: [{...plan.nodes[0], label: "Private"}, plan.nodes[1]]},
    {...plan, relationships: [{...plan.relationships[0], targetNodeId: "node.missing"}]}, {...plan, provenance: []}])
    assert.throws(() => readHeadlessAssetPlanInputs({...value, plan: bad}, request));
});
test("prepared change output is bound to exact original user intent and grants no approval", () => {
  const parsed = readHeadlessAssetPlanningReadRequest(preparation, hostIncarnationId); assert.ok(parsed.ok && parsed.request.operation === "assets.prepare-plan-change"); const request = parsed.request;
  const value = {workspaceId: target.workspaceId, targetPlanId: `plan.headless-${nonce}`,
    proposal: {operation: "assets.change-plan", idempotencyKey: nonce, change: preparation.input.change, sourceFingerprint: `sha256:${"a".repeat(64)}`},
    requiredScopes: ["workspace:read", "asset:read", "asset:write"], approval: "required", effects: "none", executionReadiness: "not-checked"};
  assert.deepEqual(readHeadlessPreparedAssetPlanChange(value, request), value);
  for (const bad of [{...value, approval: "approved"}, {...value, targetPlanId: "plan.other"}, {...value, requiredScopes: ["asset:read"]},
    {...value, proposal: {...value.proposal, change: {kind: "create", name: "Different"}}}, {...value, source: "Private"}])
    assert.throws(() => readHeadlessPreparedAssetPlanChange(bad, request));
});
