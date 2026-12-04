import assert from "node:assert/strict";
import test from "node:test";
import {createHash, randomUUID} from "node:crypto";
import {createWorkspaceId} from "../../workspace";
import {normalizeSystemReleaseId, normalizeSystemBuildDigest} from "../../system-build";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId} from "../../system-builder";
import {HEADLESS_CONTRACT_VERSION, parseHeadlessBuildPlanProposal, readDesktopPlanApprovalView,
  readManagedBrowserPlanApprovalValue, readHeadlessPlanReviewAgentRequest, readHeadlessPlanStepResult,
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

test("both approval views and agent wire require explicit exact operation consent", () => {
  const parsed = parseHeadlessBuildPlanProposal(proposal(), host, {allowLocalFileSave: false, allowSystemOperations: true}); assert.ok(parsed.ok);
  const selection = {workspaceId, registeredClientId: randomUUID(), fingerprint: createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex")},
    view = {selection, viewId: randomUUID(), preview: parsed.preview, state: {fingerprint: selection.fingerprint,
      revision: 1, stepCount: 1, approvedSteps: 0, expiresAt: Date.now() + 60000, status: "pending"}},
    browser = {operation: "open" as const, selection, document: {hostIncarnationId: host, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()}},
    caps = {allowLocalFileSave: false, allowSystemOperations: true};
  assert.equal(readDesktopPlanApprovalView(view, selection), undefined);
  assert.equal(readManagedBrowserPlanApprovalValue(browser, view), undefined);
  assert.ok(readDesktopPlanApprovalView(view, selection, caps)); assert.ok(readManagedBrowserPlanApprovalValue(browser, view, caps));
  const wire = {version: HEADLESS_CONTRACT_VERSION, operation: "plan.submit", input: {...proposal(), fingerprint: selection.fingerprint}};
  assert.equal(readHeadlessPlanReviewAgentRequest(wire, host).ok, false);
  // The wire validates the shape. The original ledger binds the fingerprint.
  assert.equal(readHeadlessPlanReviewAgentRequest(wire, host, caps).ok, true);
  const operation = parsed.preview.steps[0]; assert.equal(operation.operation, "systems.invoke-lifecycle");
  if (operation.operation !== "systems.invoke-lifecycle") throw Error("Expected operation preview.");
  for (const patch of [{requiredScopes: ["workspace:read"]}, {summary: {...operation.summary, windowAuthority: "granted"}},
    {effect: "saved-system-write"}, {executionReadiness: "ready"}, {artifactIntegrity: "verified"},
    {input: {...parsed.preview.steps[0].input, expectedRevision: "deployment:1:session:none"}}]) {
    const forged = {...view, preview: {...view.preview, steps: [{...view.preview.steps[0], ...patch}]}};
    assert.equal(readDesktopPlanApprovalView(forged, selection, caps), undefined);
    assert.equal(readManagedBrowserPlanApprovalValue(browser, forged, caps), undefined);
  }
  // A consent codec does not introduce an execution result codec.
  const exact = {hostIncarnationId: host, workspaceId, fingerprint: selection.fingerprint, approvalRevision: 2, step: 1};
  assert.equal(readHeadlessPlanStepResult({ok: true, value: {...exact, kind: "committed", expiresAt: view.state.expiresAt,
    operation: "systems.invoke-lifecycle", reference: {releaseId: request().input.releaseId}}}, exact, caps).ok, false);
});
