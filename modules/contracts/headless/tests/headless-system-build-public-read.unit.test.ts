import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_READ_OPERATIONS, HEADLESS_SYSTEM_BUILD_SCOPES, parseHeadlessReadRequest,
  readHeadlessSystemBuildPreparationReply, type HeadlessHostIncarnationId, type HeadlessSystemBuildPreparationRequest} from "..";
const host = "30e5f332-a58c-4f06-83b2-dd8ddae2f015" as HeadlessHostIncarnationId;
const query: HeadlessSystemBuildPreparationRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.prepare-build", input: {hostIncarnationId: host,
  workspaceId: "workspace.build-read" as never, systemId: "system.build-read" as never, baseRecordRevision: 1, baseRevisionId: "revision.build-read" as never,
  idempotencyKey: "d2139001-0a0b-4f78-a719-f7581542599b"}};
function value() {return {workspaceId: query.input.workspaceId, effects: "none", approval: "required", executionReadiness: "not-checked",
  profile: {id: "local-desktop", label: "This computer", deploymentProfile: "local-desktop"},
  proposal: {request: {version: query.version, operation: "systems.request-build", input: {...query.input, profileDigest: "a".repeat(64), preparationDigest: "b".repeat(64), resources: []}},
    sourceFingerprint: `sha256:${"b".repeat(64)}`}, requiredScopes: HEADLESS_SYSTEM_BUILD_SCOPES.filter(s => s !== "model:read"),
  summary: {instanceCount: 4, bindingCount: 0, resourceCount: 0, revisionNumber: 1}};}
test("shared read envelope admits only closed passive preparation and preserves host/caller profile boundaries", () => {
  assert.ok(HEADLESS_READ_OPERATIONS.includes(query.operation)); assert.deepEqual(parseHeadlessReadRequest(query, host), {ok: true, request: query});
  for (const patch of [{profile: {id: "untrusted"}}, {availableCapabilities: ["network.request"]}, {approved: true}, {baseRecordRevision: 0}, {baseRevisionId: "../private"}])
    assert.equal(parseHeadlessReadRequest({...query, input: {...query.input, ...patch}}, host).ok, false);
  assert.equal(parseHeadlessReadRequest({...query, operation: "systems.request-build"}, host).ok, false);
  assert.equal(parseHeadlessReadRequest({...query, input: {...query.input, hostIncarnationId: "eb7d8d97-0312-4073-8a66-1ef95df08299"}}, host).ok, false);
});
test("public replies retain exact draft identity, no effects and normalized finite readiness failure", () => {
  const reply = {ok: true, operation: query.operation, value: value()}; assert.deepEqual(readHeadlessSystemBuildPreparationReply(reply, query), reply);
  for (const raw of [{...reply, operation: "systems.request-build"}, {...reply, value: {...value(), approval: "granted"}},
    {...reply, value: {...value(), workspaceId: "workspace.foreign"}}, {ok: false, code: "headless.forbidden", message: "PRIVATE"}])
    assert.deepEqual(readHeadlessSystemBuildPreparationReply(raw, query), {ok: false, code: "headless.unavailable"});
  assert.deepEqual(readHeadlessSystemBuildPreparationReply({ok: false, code: "headless.not-ready"}, query), {ok: false, code: "headless.source-not-ready"});
});
