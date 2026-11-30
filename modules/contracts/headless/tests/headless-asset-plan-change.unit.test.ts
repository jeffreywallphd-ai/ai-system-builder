import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessHostIncarnationId} from "../headless-protocol";
import {readHeadlessAssetPlanChangeRequest, headlessAssetPlanChangeTarget} from "../headless-asset-plan-change";

const host = "a19268c1-5938-4fb0-a61f-9c38c9824d64" as HeadlessHostIncarnationId;
const input = {hostIncarnationId: host, workspaceId: "workspace.plan", idempotencyKey: "2bf65111-160a-4ab6-93f2-d7f4c8c83277"};
const request = (change: unknown) => ({version, operation: "assets.change-plan", input: {...input, change}});
test("eight closed intents retain original plan IDs, roles and connection kinds without granting authority", () => {
  for (const change of [{kind: "create", name: "Data report"}, {kind: "rename", planId: "plan.report", name: "Monthly report", description: "Planning only"},
    {kind: "select-projection", planId: "plan.report", projectionId: "projection.data", role: "data-source", label: "Report data"},
    {kind: "remove-projection", planId: "plan.report", projectionId: "projection.data"}, {kind: "set-role", planId: "plan.report", nodeId: "node.report", role: "output"},
    {kind: "connect", planId: "plan.report", sourceNodeId: "node.data", targetNodeId: "node.report", relationshipKind: "feeds-into"},
    {kind: "disconnect", planId: "plan.report", relationshipId: "edge.report"}, {kind: "validate", planId: "plan.report"}]) {
    const raw = request(change), result = readHeadlessAssetPlanChangeRequest(raw, host); assert.ok(result.ok, JSON.stringify(change));
    assert.deepEqual(result.request, raw); assert.notEqual(result.request, raw);
    assert.equal(headlessAssetPlanChangeTarget(result.request), change.kind === "create" ? `plan.headless-${input.idempotencyKey}` : "plan.report");
  }
});
test("unknown/protected fields, unsafe IDs, unbounded labels and non-original enums are refused", () => {
  for (const change of [{kind: "create", name: "Report", approved: true}, {kind: "create", name: "x".repeat(121)}, {kind: "create", name: "C:/private"},
    {kind: "rename", planId: "plan.report", name: "Report", status: "valid"}, {kind: "validate", planId: "../plan"},
    {kind: "validate", planId: "plan.report", provenance: []}, {kind: "set-role", planId: "plan.report", nodeId: "node.a", role: "DATA-SOURCE"},
    {kind: "remove-projection", planId: "plan.report", projectionId: "https://private"},
    {kind: "connect", planId: "plan.report", sourceNodeId: "node.a", targetNodeId: "node.a", relationshipKind: "feeds-into"},
    {kind: "connect", planId: "plan.report", sourceNodeId: "node.a", targetNodeId: "node.b", relationshipKind: "execute"},
    {kind: "disconnect", planId: "plan.report"}, {kind: "constructor", planId: "plan.report"}, {kind: "replace-plan", planId: "plan.report", plan: {}}])
    assert.deepEqual(readHeadlessAssetPlanChangeRequest(request(change), host), {ok: false, code: "headless.invalid-request"});
  assert.equal(readHeadlessAssetPlanChangeRequest({...request({kind: "create", name: "Report"}), approved: true}, host).ok, false);
  assert.equal(readHeadlessAssetPlanChangeRequest({...request({kind: "create", name: "Report"}), input: {...input, idempotencyKey: "not-a-key", change: {kind: "create", name: "Report"}}}, host).ok, false);
  assert.deepEqual(readHeadlessAssetPlanChangeRequest({...request({kind: "create", name: "Report"}), version: "future"}, host), {ok: false, code: "headless.unsupported-version"});
});
