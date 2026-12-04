import assert from "node:assert/strict";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import {normalizeSystemReleaseId, normalizeSystemBuildDigest} from "../../system-build";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId} from "../../system-builder";
import {HEADLESS_CONTRACT_VERSION, parseHeadlessBuildPlanProposal, serializeHeadlessMutationInput,
  readHeadlessSystemOperationApprovalStep, projectHeadlessSystemOperationPlanStep,
  headlessOriginalSystemOperationPreparation, headlessPreparedSystemOperationForPlan,
  type HeadlessSystemOperationDraft} from "..";

const host = "14ac2fc6-adf1-4479-b2f1-e220f76455c1" as HeadlessSystemOperationDraft["input"]["hostIncarnationId"],
  workspaceId = createWorkspaceId("workspace.operation-plan"), releaseId = normalizeSystemReleaseId("release.operation-plan"),
  hash = normalizeSystemBuildDigest("sha256:" + "a".repeat(64));
function request(): HeadlessSystemOperationDraft {
  return {version: HEADLESS_CONTRACT_VERSION, operation: "systems.invoke-lifecycle", input: {hostIncarnationId: host, workspaceId, releaseId,
    action: "install", expectedRevision: "not-installed", idempotencyKey: "d2e1d7ee-11be-4744-9bed-b31cc020cab0",
    lifecycle: {workspaceId, releaseId, systemId: normalizeSystemBuilderSystemId("system.operation-plan"), revisionId: normalizeSystemBuilderRevisionId("revision.1"),
      effects: "none", executionReadiness: "not-checked", operationalAuthority: "not-granted", state: "not-installed", revision: "not-installed", eligibleActions: ["install"], health: "stopped"},
    lockDigest: hash, releaseDigest: hash, hostPolicyDigest: "b".repeat(64), operationPolicyDigest: "c".repeat(64),
    preparationDigest: "d".repeat(64), operationContextDigest: "e".repeat(64), selectedRunDigest: null, relatedRelease: null, resources: [],
    limits: {maximumRunSeconds: 300, maximumMemoryMiB: 512, maximumOutputBytes: 1024, maximumConcurrentRuns: 1}}};
}
function proposal(value = request()) {
  const {hostIncarnationId, workspaceId, ...input} = value.input;
  return {hostIncarnationId, workspaceId, steps: [{operation: value.operation, ...input}]};
}

test("only exact private operational opt-in emits the standalone v23 preview", () => {
  const value = proposal();
  for (const options of [undefined, {allowLocalFileSave: false}, {allowLocalFileSave: false, allowSystemReleases: true, allowSystemBuilds: true, allowSystemTests: true}]) {
    assert.equal(options ? parseHeadlessBuildPlanProposal(value, host, options).ok : parseHeadlessBuildPlanProposal(value, host).ok, false);
  }
  const parsed = parseHeadlessBuildPlanProposal(value, host, {allowLocalFileSave: false, allowSystemOperations: true});
  assert.equal(parsed.ok, true);
  if (!parsed.ok) throw Error("Exact operational preview expected.");
  assert.equal(parsed.preview.version, "aisb-build-plan-preview-v23"); assert.equal(parsed.requests.length, 1);
  assert.deepEqual(parsed.preview.steps, [projectHeadlessSystemOperationPlanStep(request())]);
  assert.equal(parsed.preview.approval, "required");
});

test("operation consent cannot borrow routine scope, mix steps or approve two actions", () => {
  const value = proposal(), create = {operation: "systems.create", idempotencyKey: "7aa18c05-8821-40b0-8136-41ba8c8d2aef", name: "Example", templateId: "reference.secured-data-review@1.0.0"};
  assert.equal(parseHeadlessBuildPlanProposal({...value, steps: [create]}, host).ok, true);
  for (const steps of [[...value.steps, create], [create, ...value.steps],
    [...value.steps, {...value.steps[0], idempotencyKey: create.idempotencyKey}]]) {
    assert.equal(parseHeadlessBuildPlanProposal({...value, steps}, host, {allowLocalFileSave: false, allowSystemOperations: true}).ok, false);
  }
});

test("projected operation reader preserves exact intent and refuses forged permissions or readiness", () => {
  const value = request(), step = projectHeadlessSystemOperationPlanStep(value);
  assert.deepEqual(readHeadlessSystemOperationApprovalStep(step, host, workspaceId), {ok: true, request: value});
  for (const patch of [{effect: "runtime-authority"}, {requiredScopes: ["asset:read"]}, {executionReadiness: "ready"},
    {artifactIntegrity: "verified"}, {summary: {...step.summary, windowAuthority: "granted"}},
    {input: {...step.input, hostIncarnationId: host}}, {input: {...step.input, actorId: "foreign"}}, {privateContext: {value: "private"}}]) {
    assert.equal(readHeadlessSystemOperationApprovalStep({...step, ...patch}, host, workspaceId).ok, false);
  }
  assert.equal(readHeadlessSystemOperationApprovalStep(step, host, createWorkspaceId("workspace.foreign")).ok, false);
});

test("original preparation and serialized identity remain detached data without approval or receipt keys", () => {
  const value = request(), original = headlessOriginalSystemOperationPreparation(value), expected = headlessPreparedSystemOperationForPlan(value);
  assert.equal(original.operation, "systems.prepare-operation"); assert.equal("operationContextDigest" in original.input, false);
  assert.equal(expected.effects, "none"); assert.equal(expected.approval, "required");
  assert.equal(expected.proposal.request.input.lifecycle.operationalAuthority, "not-granted");
  const serialized = serializeHeadlessMutationInput(value);
  assert.equal(serialized.includes(value.input.idempotencyKey), false); assert.equal(serialized.includes(host), false);
  assert.equal(serialized.includes(value.input.operationContextDigest), true);
  let reads = 0; const active = {...projectHeadlessSystemOperationPlanStep(value)};
  Object.defineProperty(active, "summary", {enumerable: true, get() {reads++; return expected.summary;}});
  assert.equal(readHeadlessSystemOperationApprovalStep(active, host, workspaceId).ok, false); assert.equal(reads, 0);
});
