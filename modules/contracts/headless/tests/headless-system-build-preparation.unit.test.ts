import assert from "node:assert/strict";
import test from "node:test";
import {readHeadlessSystemBuildPreparationRequest, readHeadlessPreparedSystemBuild, readHeadlessSystemBuildPreparationReply,
  HEADLESS_SYSTEM_BUILD_SCOPES, type HeadlessSystemBuildPreparationRequest} from "../headless-system-build-preparation";
import {HEADLESS_CONTRACT_VERSION} from "../headless-protocol";

const request = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.prepare-build", input: {hostIncarnationId: "0965e01d-1aa7-4e08-a445-c750971fd4da",
  workspaceId: "workspace.example", systemId: "system.example", baseRecordRevision: 2, baseRevisionId: "revision.example",
  idempotencyKey: "bf422240-2f1d-48aa-8af1-5a9f85e16a8c"}} as HeadlessSystemBuildPreparationRequest;
const valid = () => ({workspaceId: request.input.workspaceId, effects: "none", approval: "required", executionReadiness: "not-checked",
  profile: {id: "local-desktop", label: "This computer", deploymentProfile: "local-desktop"},
  proposal: {request: {version: request.version, operation: "systems.request-build", input: {...request.input, profileDigest: "a".repeat(64), preparationDigest: "b".repeat(64), resources: [] as unknown[]}}, sourceFingerprint: `sha256:${"b".repeat(64)}`},
  requiredScopes: HEADLESS_SYSTEM_BUILD_SCOPES.filter(s => s !== "model:read"), summary: {instanceCount: 3, bindingCount: 2, resourceCount: 0, revisionNumber: 2}});
test("closed preparation grammar binds host, current saved revision and idempotency key", () => {
  assert.deepEqual(readHeadlessSystemBuildPreparationRequest(request, request.input.hostIncarnationId), {ok: true, request});
  for (const patch of [{profile: {id: "untrusted"}}, {availableCapabilities: ["network.request"]}, {baseRecordRevision: 0}, {baseRevisionId: "../private"},
    {idempotencyKey: "not-a-key"}, {workspaceId: "workspace.other/../private"}, {hostIncarnationId: "db686842-780c-4e42-8618-52d6a4f08436"}])
    assert.equal(readHeadlessSystemBuildPreparationRequest({...request, input: {...request.input, ...patch}}, request.input.hostIncarnationId).ok, false);
  assert.deepEqual(readHeadlessSystemBuildPreparationRequest({...request, version: "9.0.0"}, request.input.hostIncarnationId), {ok: false, code: "headless.unsupported-version"});
});
test("independently correlates the entire passive draft and requires existing descriptive scopes", () => {
  assert.deepEqual(readHeadlessPreparedSystemBuild(valid(), request), valid());
  for (const field of ["hostIncarnationId", "workspaceId", "systemId", "baseRecordRevision", "baseRevisionId", "idempotencyKey", "profileDigest", "preparationDigest"] as const) {
    const value = valid(); Object.assign(value.proposal.request.input, {[field]: field === "baseRecordRevision" ? 3 : "foreign"});
    assert.throws(() => readHeadlessPreparedSystemBuild(value, request), field);
  }
  for (const patch of [{requiredScopes: ["asset:read"]}, {requiredScopes: [...valid().requiredScopes, "model:read"]}, {approval: "granted"}, {effects: "build"},
    {summary: {...valid().summary, resourceCount: 1}}, {profile: {...valid().profile, availableCapabilities: ["network.request"]}}])
    assert.throws(() => readHeadlessPreparedSystemBuild({...valid(), ...patch}, request));
});
test("keeps references bounded and typed, requires model rights, and rejects private or oversized projections", () => {
  const value = valid(); value.proposal.request.input.resources.push({instanceId: "node.model", kind: "model-record", modelRecordId: "model.recorded"});
  value.summary.resourceCount = 1; assert.throws(() => readHeadlessPreparedSystemBuild(value, request));
  value.requiredScopes.push("model:read" as never); assert.equal(readHeadlessPreparedSystemBuild(value, request).proposal.request.input.resources.length, 1);
  value.proposal.request.input.resources.push(value.proposal.request.input.resources[0]); value.summary.resourceCount = 2;
  assert.throws(() => readHeadlessPreparedSystemBuild(value, request));
  const huge = valid(); huge.profile.label = "x".repeat(17000); assert.throws(() => readHeadlessPreparedSystemBuild(huge, request));
  const many = valid(); many.proposal.request.input.resources = Array.from({length: 65}, (_, n) => ({instanceId: `node.${n}`, kind: "model-record", modelRecordId: "model.recorded"}));
  many.summary.resourceCount = 65; many.requiredScopes.push("model:read" as never); assert.throws(() => readHeadlessPreparedSystemBuild(many, request));
  assert.throws(() => readHeadlessPreparedSystemBuild({...valid(), private: "private source"}, request));
});
test("wire decoding never promotes private results, error bodies or mismatched operations", () => {
  const good = {ok: true, operation: request.operation, value: valid()}; assert.deepEqual(readHeadlessSystemBuildPreparationReply(good, request), good);
  for (const raw of [{ok: true, value: valid()}, {...good, operation: "systems.request-build"}, {ok: false, code: "headless.forbidden", message: "PRIVATE"},
    {...good, value: {...valid(), workspaceId: "workspace.foreign"}}])
    assert.deepEqual(readHeadlessSystemBuildPreparationReply(raw, request), {ok: false, code: "headless.unavailable"});
  assert.deepEqual(readHeadlessSystemBuildPreparationReply({ok: false, code: "headless.stale"}, request), {ok: false, code: "headless.stale"});
});
