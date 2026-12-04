import assert from "node:assert/strict";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import {normalizeSystemReleaseId, normalizeSystemBuildId, normalizeSystemBuildDigest} from "../../system-build";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId} from "../../system-builder";
import {HEADLESS_CONTRACT_VERSION, parseHeadlessReadRequest, parseHeadlessBuildPlanProposal,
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

test("private operation preparation accepts only exact original targets, actions and opaque lifecycle revision", () => {
  assert.deepEqual(readHeadlessSystemOperationPreparationRequest(request, host), {ok: true, request});
  for (const patch of [{action: "rollback"}, {action: "delete-data"}, {actorId: "foreign"}, {policy: {}}, {deploymentId: "deployment.1"},
    {expectedRevision: "../private"}, {idempotencyKey: "not-a-key"}, {workspaceId: "workspace/foreign"}, {releaseId: "token_fixture"}]) {
    assert.equal(readHeadlessSystemOperationPreparationRequest({...request, input: {...request.input, ...patch}}, host).ok, false);
  }
  assert.deepEqual(readHeadlessSystemOperationPreparationRequest({...request, input: {...request.input,
    hostIncarnationId: "b064083c-64b5-41b2-b675-82b3f5e1cb2e"}}, host), {ok: false, code: "headless.host-changed"});
  assert.equal(readHeadlessSystemOperationPreparationRequest({...request, version: "foreign"}, host).ok, false);
});

test("all six original effects are explicit without granting window, data deletion or rollback authority", () => {
  for (const action of HEADLESS_SYSTEM_OPERATION_ACTIONS) {
    const target = {...request, input: {...request.input, action}}, value = prepared(target);
    assert.deepEqual(readHeadlessPreparedSystemOperation(value, target), value);
    const plan = readHeadlessSystemOperationPlanRequest(value.proposal.request, host); assert.equal(plan.ok, true);
    if (!plan.ok) throw Error("Private descriptor expected.");
    const step = projectHeadlessSystemOperationPlanStep(plan.request);
    assert.equal(step.effect, "published-system-operation"); assert.equal(step.summary.windowAuthority, "not-granted");
    assert.equal("hostIncarnationId" in step.input, false); assert.equal("workspaceId" in step.input, false);
    assert.deepEqual(step.summary.lifecycleActions, action === "install" ? ["install", "activate"] : [action]);
    assert.equal(step.summary.runtimeData, action === "uninstall" ? "retained" : "not-deleted");
    assert.equal(step.summary.previousDeployment, "not-affected");
  }
});

test("source, eligibility, readiness, permission and quota corruption cannot become a prepared operation", () => {
  const value = prepared(), draft = value.proposal.request;
  for (const patch of [{action: "start"}, {releaseId: "release.foreign"}, {hostPolicyDigest: "wrong"}, {operationPolicyDigest: "wrong"}, {preparationDigest: "wrong"},
    {lockDigest: "wrong"}, {limits: {...draft.input.limits, maximumMemoryMiB: 0}},
    {limits: {...draft.input.limits, maximumRunSeconds: Infinity}}, {limits: {...draft.input.limits, maximumConcurrentRuns: 1.5}},
    {lifecycle: {...draft.input.lifecycle, eligibleActions: []}}, {lifecycle: {...draft.input.lifecycle, revision: "deployment:2:session:none"}},
    {lifecycle: {...draft.input.lifecycle, operationalAuthority: "granted"}}, {resources: Array(65).fill({})}, {runId: "run.1"}]) {
    assert.throws(() => readHeadlessSystemOperationDraft({...draft, input: {...draft.input, ...patch}}, request));
  }
  for (const patch of [{effects: "executed"}, {approval: "granted"}, {executionReadiness: "ready"}, {artifactIntegrity: "verified"},
    {requiredScopes: ["asset:read"]}, {summary: {...value.summary, runtimeData: "deleted"}},
    {summary: {...value.summary, lifecycleActions: ["install"]}}, {summary: {...value.summary, windowAuthority: "granted"}},
    {summary: {...value.summary, previousDeployment: "stop-and-deactivate"}},
    {proposal: {...value.proposal, sourceFingerprint: "sha256:" + "c".repeat(64)}}, {privatePath: "private fixture"}]) {
    assert.throws(() => readHeadlessPreparedSystemOperation({...value, ...patch}, request));
  }
});

test("Model scope follows actual resources and duplicate or oversized proposals deny", () => {
  const value = prepared(), resource = {instanceId: "node.model", kind: "model-record", modelRecordId: "model.saved", modelRevisionDigest: hash};
  const model = {...value, proposal: {...value.proposal, request: {...value.proposal.request,
    input: {...value.proposal.request.input, resources: [resource]}}}};
  assert.throws(() => readHeadlessPreparedSystemOperation(model, request));
  assert.deepEqual(readHeadlessPreparedSystemOperation({...model, requiredScopes: HEADLESS_SYSTEM_OPERATION_SCOPES}, request).requiredScopes, HEADLESS_SYSTEM_OPERATION_SCOPES);
  const duplicate = {...model.proposal.request, input: {...model.proposal.request.input, resources: [resource, resource]}};
  assert.equal(readHeadlessSystemOperationPlanRequest(duplicate, host).ok, false);
  assert.equal(readHeadlessSystemOperationPlanRequest({...duplicate, input: {...duplicate.input, unknown: "x".repeat(20_000)}}, host).ok, false);
});

test("exact run and affected-release metadata are required, scoped and reflected in permissions", () => {
  const value = prepared(), related = {workspaceId: request.input.workspaceId, effects: "none" as const, executionReadiness: "not-checked" as const,
    kind: "release" as const, releaseId: normalizeSystemReleaseId("release.previous"),
    systemId: normalizeSystemBuilderSystemId("system.previous"), revisionId: normalizeSystemBuilderRevisionId("revision.previous"),
    sourceBuildId: normalizeSystemBuildId("build.previous"), lockDigest: hash, releaseDigest: hash, assurance: "repeatable" as const, artifactCount: 1,
    resources: [{instanceId: "node.previous", kind: "model-record" as const, modelRecordId: "model.previous", modelRevisionDigest: hash}]};
  const affected = {...value, requiredScopes: HEADLESS_SYSTEM_OPERATION_SCOPES, summary: headlessSystemOperationEffects("install", true),
    proposal: {...value.proposal, request: {...value.proposal.request, input: {...value.proposal.request.input, relatedRelease: related}}}};
  assert.deepEqual(readHeadlessPreparedSystemOperation(affected, request), affected);
  for (const patch of [{workspaceId: createWorkspaceId("workspace.foreign")}, {effects: "executed"}, {releaseId: "../private"},
    {systemId: "../private"}, {kind: "build"}, {privateDescriptor: {value: "private"}}]) {
    assert.throws(() => readHeadlessPreparedSystemOperation({...affected, proposal: {...affected.proposal, request: {...affected.proposal.request,
      input: {...affected.proposal.request.input, relatedRelease: {...related, ...patch}}}}}, request));
  }
  assert.throws(() => readHeadlessPreparedSystemOperation({...affected, requiredScopes: value.requiredScopes}, request));
  assert.throws(() => readHeadlessPreparedSystemOperation({...affected, summary: value.summary}, request));
  const stop = {...request, input: {...request.input, action: "stop" as const}}, stopValue = prepared(stop);
  assert.equal(readHeadlessSystemOperationPlanRequest({...stopValue.proposal.request,
    input: {...stopValue.proposal.request.input, selectedRunDigest: null}}, host).ok, false);
  assert.equal(readHeadlessSystemOperationPlanRequest({...value.proposal.request,
    input: {...value.proposal.request.input, selectedRunDigest: "f".repeat(64)}}, host).ok, false);
});

test("descriptors remain passive and detached, and existing global read/plan parsers stay closed", () => {
  const value = prepared(), draft = value.proposal.request, parsed = readHeadlessSystemOperationPlanRequest(draft, host);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) throw Error("Private descriptor expected.");
  assert.notEqual(parsed.request.input, draft.input); assert.notEqual(parsed.request.input.limits, draft.input.limits);
  let reads = 0; const active = {...draft.input}; Object.defineProperty(active, "limits", {enumerable: true, get() {reads++; return draft.input.limits;}});
  assert.equal(readHeadlessSystemOperationPlanRequest({...draft, input: active}, host).ok, false); assert.equal(reads, 0);
  assert.equal(parseHeadlessReadRequest(request, host).ok, false);
  const {hostIncarnationId, workspaceId, ...input} = draft.input;
  const proposal = {hostIncarnationId, workspaceId, steps: [{operation: draft.operation, ...input}]};
  assert.equal(parseHeadlessBuildPlanProposal(proposal, host).ok, false);
  assert.equal(parseHeadlessBuildPlanProposal(proposal, host, {allowLocalFileSave: false, allowSystemReleases: true, allowSystemBuilds: true}).ok, false);
});
