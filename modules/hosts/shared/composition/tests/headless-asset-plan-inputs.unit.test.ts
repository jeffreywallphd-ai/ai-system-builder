import assert from "node:assert/strict";
import test from "node:test";
import {composeHeadlessAssetPlanInputs, readHeadlessAssetPlanInputsResult} from "../headlessAssetPlanInputs";
import {createAssetPreviewFixture, organizationId, workspaceId, hostIncarnationId, principalId} from "./headless-asset-composition-fixture";
import {HEADLESS_CONTRACT_VERSION as version, readHeadlessAssetPlanningReadRequest} from "../../../../contracts/headless";
const clientId = "41a96fc3-d2b8-4414-bd29-00059badc72d";
test("original composed owner reads saved references and prepares changes without writes, models or headed initialization", async () => {
  const f = await createAssetPreviewFixture(), scopes: string[] = [];
  const owner = composeHeadlessAssetPlanInputs(f.documents, "synthetic-preview-root", {async authorize(id, _op, scope) {assert.equal(id, workspaceId); scopes.push(scope);}});
  const authority = {hostIncarnationId, clientId, context: {organizationId, principalId, workspaceId}, isCurrent: () => true, stillAllowed: async () => true};
  for (const selection of [{kind: "plans"}, {kind: "projections"}, {kind: "plan", planId: "plan.data"}]) {
    const raw = {version, operation: "assets.plan-inputs", input: {hostIncarnationId, workspaceId, selection}};
    const parsed = readHeadlessAssetPlanningReadRequest(raw, hostIncarnationId); assert.ok(parsed.ok);
    const result = await owner.execute(raw, authority); assert.ok(result.ok, JSON.stringify(result));
    const captured = readHeadlessAssetPlanInputsResult(result, parsed.request); assert.ok(captured.ok); assert.doesNotMatch(JSON.stringify(captured), /Private|configuration|projectedFields|provenance/);
  }
  const raw = {version, operation: "assets.prepare-plan-change", input: {hostIncarnationId, workspaceId, idempotencyKey: clientId, change: {kind: "create", name: "Data report"}}};
  const parsed = readHeadlessAssetPlanningReadRequest(raw, hostIncarnationId); assert.ok(parsed.ok);
  const prepared = await owner.execute(raw, authority); assert.ok(prepared.ok); assert.ok(readHeadlessAssetPlanInputsResult(prepared, parsed.request).ok);
  assert.ok(scopes.includes("asset:write")); assert.equal(f.state.modelReads, 0); assert.equal(f.state.writes, 0);
});
test("missing organization and malformed or active owner replies remain unavailable", async () => {
  const f = await createAssetPreviewFixture(); assert.throws(() => composeHeadlessAssetPlanInputs({...f.documents, organizationId: undefined}, "synthetic-preview-root", {async authorize() {}}));
  const parsed = readHeadlessAssetPlanningReadRequest({version, operation: "assets.plan-inputs", input: {hostIncarnationId, workspaceId, selection: {kind: "plans"}}}, hostIncarnationId); assert.ok(parsed.ok);
  let effects = 0; const raw = new Proxy({}, {ownKeys() {effects++; throw new Error("No traps");}});
  assert.deepEqual(readHeadlessAssetPlanInputsResult(raw, parsed.request), {ok: false, code: "headless.unavailable"}); assert.equal(effects, 0);
  assert.deepEqual(readHeadlessAssetPlanInputsResult({ok: true, operation: "assets.plan-inputs", value: {}, private: "Never"}, parsed.request), {ok: false, code: "headless.unavailable"});
});
