import assert from "node:assert/strict";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import {normalizeSystemReleaseId, normalizeSystemBuildId, normalizeSystemBuildDigest} from "../../system-build";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId} from "../../system-builder";
import {HEADLESS_CONTRACT_VERSION, parseHeadlessReadRequest, parseHeadlessBuildPlanProposal,
  readHeadlessSystemOperationReadRequest, readHeadlessSystemOperationReadReply, HEADLESS_SYSTEM_OPERATION_READ_OPERATIONS,
  HEADLESS_SYSTEM_OPERATION_ACTIONS, HEADLESS_SYSTEM_OPERATION_SCOPES, headlessSystemOperationEffects,
  readHeadlessSystemOperationPreparationRequest, readHeadlessPreparedSystemOperation,
  readHeadlessSystemOperationDraft, readHeadlessSystemOperationPlanRequest, projectHeadlessSystemOperationPlanStep,
  type HeadlessSystemOperationPreparationRequest, type HeadlessPreparedSystemOperation} from "..";

const host = "14ac2fc6-adf1-4479-b2f1-e220f76455c1" as HeadlessSystemOperationPreparationRequest["input"]["hostIncarnationId"];
const hash = normalizeSystemBuildDigest("sha256:" + "a".repeat(64));
const request: HeadlessSystemOperationPreparationRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.prepare-operation",
  input: {hostIncarnationId: host, workspaceId: createWorkspaceId("workspace.operations"), releaseId: normalizeSystemReleaseId("release.operations"),
    action: "install", expectedRevision: "not-installed", idempotencyKey: "d2e1d7ee-11be-4744-9bed-b31cc020cab0"}};
function prepared(target = request): HeadlessPreparedSystemOperation {
  const lifecycle = {workspaceId: target.input.workspaceId, releaseId: target.input.releaseId,
    systemId: normalizeSystemBuilderSystemId("system.operations"), revisionId: normalizeSystemBuilderRevisionId("revision.1"),
    effects: "none" as const, executionReadiness: "not-checked" as const, operationalAuthority: "not-granted" as const,
    state: "not-installed" as const, revision: target.input.expectedRevision, eligibleActions: [target.input.action], health: "stopped" as const};
  return {workspaceId: target.input.workspaceId, effects: "none", approval: "required", artifactIntegrity: "not-checked", executionReadiness: "not-checked",
    requiredScopes: HEADLESS_SYSTEM_OPERATION_SCOPES.filter(scope => scope !== "model:read"), summary: headlessSystemOperationEffects(target.input.action),
    proposal: {sourceFingerprint: hash, request: {version: target.version, operation: "systems.invoke-lifecycle", input: {...target.input, lifecycle,
      lockDigest: hash, releaseDigest: hash, hostPolicyDigest: "b".repeat(64), operationPolicyDigest: "c".repeat(64), preparationDigest: "a".repeat(64), resources: [],
      operationContextDigest: "e".repeat(64), selectedRunDigest: target.input.action === "stop" ? "d".repeat(64) : null, relatedRelease: null,
      limits: {maximumRunSeconds: 300, maximumMemoryMiB: 512, maximumOutputBytes: 1024, maximumConcurrentRuns: 1}}}}};
}

test("public reads detach exact requests and retain no authority extensions", () => {
  const status = {version: request.version, operation: "systems.read-lifecycle", input: {hostIncarnationId: host,
    workspaceId: request.input.workspaceId, releaseId: request.input.releaseId}};
  assert.deepEqual(HEADLESS_SYSTEM_OPERATION_READ_OPERATIONS, ["systems.read-lifecycle", "systems.prepare-operation"]);
  for (const original of [request, status]) {
    const parsed = readHeadlessSystemOperationReadRequest(original, host); assert.ok(parsed.ok);
    assert.deepEqual(parsed.request, original); assert.notEqual(parsed.request.input, original.input);
    for (const input of [{...original.input, approved: true}, {...original.input, operationPolicy: {}}, {...original.input, actorId: "foreign"}])
      assert.equal(readHeadlessSystemOperationReadRequest({...original, input}, host).ok, false);
    const active = Object.defineProperty({...original}, "input", {enumerable: true, get() {assert.fail("Accessor must not run.");}});
    assert.equal(readHeadlessSystemOperationReadRequest(active, host).ok, false);
  }
});

test("public reply correlation rejects substituted targets, authority, private data and extensions", () => {
  const good = {ok: true, operation: request.operation, value: prepared()}, unavailable = {ok: false, code: "headless.unavailable"};
  assert.deepEqual(readHeadlessSystemOperationReadReply(good, request), good);
  for (const raw of [{...good, operation: "systems.read-lifecycle"}, {...good, granted: true},
    {...good, value: {...good.value, approval: "granted"}},
    {...good, value: {...good.value, artifactIntegrity: "verified"}},
    {...good, value: {...good.value, privatePath: "synthetic"}},
    {...good, value: {...good.value, proposal: {...good.value.proposal, request: {...good.value.proposal.request,
      input: {...good.value.proposal.request.input, releaseId: "release.foreign"}}}}},
    {ok: false, code: "private-error"}, {ok: false, code: "headless.forbidden", stack: "synthetic"}])
    assert.deepEqual(readHeadlessSystemOperationReadReply(raw, request), unavailable);
  const statusRequest = {version: request.version, operation: "systems.read-lifecycle" as const, input: {hostIncarnationId: host,
    workspaceId: request.input.workspaceId, releaseId: request.input.releaseId}},
    reply = {ok: true, operation: statusRequest.operation, value: prepared().proposal.request.input.lifecycle};
  assert.deepEqual(readHeadlessSystemOperationReadReply(reply, statusRequest), reply);
  for (const value of [{...reply.value, operationalAuthority: "granted"}, {...reply.value, launchDescriptor: {}},
    {...reply.value, releaseId: "release.foreign"}])
    assert.deepEqual(readHeadlessSystemOperationReadReply({...reply, value}, statusRequest), unavailable);
});
