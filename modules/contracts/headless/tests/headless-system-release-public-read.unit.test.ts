import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_READ_OPERATIONS, HEADLESS_SYSTEM_RELEASE_SCOPES, parseHeadlessReadRequest,
  readHeadlessSystemReleaseReadRequest, readHeadlessSystemReleaseReadReply, type HeadlessSystemReleasePreparationRequest, type HeadlessHostIncarnationId} from "../index";
const host = "98c10faa-5f4e-47c0-a8d2-cbb78d006787" as HeadlessHostIncarnationId, sha = (c: string) => `sha256:${c.repeat(64)}`;
const request = {version, operation: "systems.prepare-release", input: {hostIncarnationId: host, workspaceId: "workspace.public-release",
  systemId: "system.public-release", revisionId: "revision.public-release", buildId: "build.public-release", buildRevision: 1,
  lockDigest: sha("1"), idempotencyKey: "84989845-e7a6-49ef-91b6-e08b97fb0280"}} as HeadlessSystemReleasePreparationRequest;
const value = () => ({workspaceId: request.input.workspaceId, effects: "none", approval: "required", artifactIntegrity: "not-checked", executionReadiness: "not-checked",
  destination: {kind: "workspace-release", workspaceId: request.input.workspaceId}, compatibility: {deploymentProfiles: ["local-desktop"], hostApiVersion: "1.0.0"},
  requiredScopes: HEADLESS_SYSTEM_RELEASE_SCOPES.filter(s => s !== "model:read"), summary: {outputCount: 1, evidenceCount: 1, resourceCount: 0, assurance: "repeatable"}, recordedTest: null,
  proposal: {sourceFingerprint: sha("a"), request: {version, operation: "systems.approve-release", input: {...request.input, releaseId: `system-release:${"2".repeat(64)}`,
    releaseDigest: sha("2"), artifactSetDigest: sha("3"), preparationDigest: "a".repeat(64), resources: []}}}});
test("public read dispatch preserves the original release target and finite operation set", () => {
  assert.ok(HEADLESS_READ_OPERATIONS.includes("systems.prepare-release")); assert.ok(HEADLESS_READ_OPERATIONS.includes("systems.compare-releases"));
  assert.deepEqual(parseHeadlessReadRequest(request, host), {ok: true, request});
  const compare = {version, operation: "systems.compare-releases", input: {hostIncarnationId: host, workspaceId: request.input.workspaceId, leftReleaseId: "release.left", rightReleaseId: "release.right"}};
  assert.deepEqual(parseHeadlessReadRequest(compare, host), {ok: true, request: compare});
  for (const input of [{...request, operation: "systems.approve-release"}, {...request, input: {...request.input, actorId: "owner"}},
    {...compare, input: {...compare.input, artifactIntegrity: "verified"}}]) assert.equal(readHeadlessSystemReleaseReadRequest(input, host).ok, false);
});
test("public reply decoding requires exact operation, source and no-effects projection", () => {
  const reply = {ok: true, operation: request.operation, value: value()}; assert.deepEqual(readHeadlessSystemReleaseReadReply(reply, request), reply);
  for (const raw of [{...reply, operation: "systems.compare-releases"}, {...reply, private: "PRIVATE"}, {...reply, value: {...value(), artifactIntegrity: "verified"}},
    {...reply, value: {...value(), proposal: {...value().proposal, request: {...value().proposal.request, input: {...value().proposal.request.input, buildRevision: 2}}}}}])
    assert.equal(readHeadlessSystemReleaseReadReply(raw, request).ok, false);
  assert.deepEqual(readHeadlessSystemReleaseReadReply({ok: false, code: "headless.not-ready"}, request), {ok: false, code: "headless.source-not-ready"});
  assert.deepEqual(readHeadlessSystemReleaseReadReply({ok: false, code: "PRIVATE"}, request), {ok: false, code: "headless.unavailable"});
});
test("active public request and reply properties never execute", () => {
  let reads = 0; const get = () => {reads++; throw Error("PRIVATE");};
  assert.equal(readHeadlessSystemReleaseReadRequest(Object.defineProperty({...request}, "input", {get}), host).ok, false);
  assert.equal(readHeadlessSystemReleaseReadReply(Object.defineProperty({ok: true, operation: request.operation}, "value", {get}), request).ok, false);
  assert.equal(reads, 0);
});
