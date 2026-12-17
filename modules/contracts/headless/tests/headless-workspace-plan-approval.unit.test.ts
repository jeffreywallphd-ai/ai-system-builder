import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {test} from "node:test";

import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal,
  readDesktopPlanApprovalView, readHeadlessPlanReviewAgentRequest, readHeadlessPlanStepRequest, readHeadlessPlanStepResult,
  readManagedBrowserPlanApprovalValue} from "..";
import {createWorkspaceId} from "../../workspace";

const host = "14ac2fc6-adf1-4479-b2f1-e220f76455c1";
assert.ok(isHeadlessHostIncarnationId(host));
const workspaceId = createWorkspaceId("fixture-workspace"), caps = {allowLocalFileSave: false, allowWorkspaceActions: true};
const step = {operation: "workspaces.apply-action", idempotencyKey: randomUUID(), kind: "create", displayName: "Research",
  includeSystemFoundationAssets: true, foundation: {packId: "system.foundation", packVersion: "3.0.0"}};
const proposal = {hostIncarnationId: host, workspaceId, steps: [step]};
const invalid = {ok: false, code: "headless.invalid-request"};

test("one exact Workspace proposal requires its own passive host capability", () => {
  let getterReads = 0;
  const accessor = {allowLocalFileSave: false, get allowWorkspaceActions() {getterReads++; return true;}};
  assert.deepEqual(parseHeadlessBuildPlanProposal(proposal, host), invalid);
  for (const options of [accessor, Object.create(caps), {...caps, allowWorkspaceActions: false}])
    assert.deepEqual(parseHeadlessBuildPlanProposal(proposal, host, options), invalid);
  assert.equal(getterReads, 0);
  const parsed = parseHeadlessBuildPlanProposal(proposal, host, caps);
  assert.ok(parsed.ok && parsed.preview.version === "aisb-build-plan-preview-v26");
  const {operation, ...input} = step;
  assert.deepEqual(parsed.requests, [{version: HEADLESS_CONTRACT_VERSION, operation, input: {...input, hostIncarnationId: host, workspaceId}}]);
  assert.deepEqual(parsed.preview.steps, [{operation, input, effect: "saved-workspace-action", requiredScopes: ["workspace:read", "workspace:write"]}]);
  assert.notEqual(parsed.preview.steps[0]?.input, step);
  assert.ok(Object.isFrozen(parsed.requests[0]?.input));

  const system = {operation: "systems.create", idempotencyKey: randomUUID(), name: "Research system",
    templateId: "reference.secured-data-review@1.0.0"};
  assert.ok(parseHeadlessBuildPlanProposal({...proposal, steps: [system]}, host).ok);
  for (const steps of [[step, system], [system, step], [step, step], [{...step, selectAfterCreate: true}],
    [{...step, workspaceId: "foreign-workspace"}], [{...step, foundation: null}]])
    assert.deepEqual(parseHeadlessBuildPlanProposal({...proposal, steps}, host, caps), invalid);
});

test("review wire and both approval views accept only the intended Workspace preview", () => {
  const selected = {...proposal, steps: [{operation: step.operation, idempotencyKey: step.idempotencyKey,
    kind: "select", targetWorkspaceId: createWorkspaceId("selected-workspace"), foundation: null}]};
  const parsed = parseHeadlessBuildPlanProposal(selected, host, caps);
  assert.ok(parsed.ok && parsed.preview.version === "aisb-build-plan-preview-v26");
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
  const selection = {workspaceId, registeredClientId: randomUUID(), fingerprint};
  const packet = {selection, viewId: randomUUID(), preview: parsed.preview,
    state: {fingerprint, revision: 1, stepCount: 1, approvedSteps: 0, expiresAt: 60000, status: "pending"}};
  const browserRequest = {operation: "open", selection, document: {hostIncarnationId: host, workspaceId,
    windowId: randomUUID(), uiIncarnationId: randomUUID()}} as const;
  const submit = {version: HEADLESS_CONTRACT_VERSION, operation: "plan.submit", input: {...selected, fingerprint}};
  assert.deepEqual(readHeadlessPlanReviewAgentRequest(submit, host), invalid);
  assert.ok(readHeadlessPlanReviewAgentRequest(submit, host, caps).ok);
  assert.equal(readDesktopPlanApprovalView(packet, selection), undefined);
  assert.equal(readManagedBrowserPlanApprovalValue(browserRequest, packet), undefined);
  assert.deepEqual(readDesktopPlanApprovalView(packet, selection, caps), packet);
  assert.deepEqual(readManagedBrowserPlanApprovalValue(browserRequest, packet, caps), packet);
  const first = parsed.preview.steps[0];
  for (const altered of [{...first, effect: "workspace-system"}, {...first, requiredScopes: ["workspace:read"]},
    {...first, input: {...first?.input, targetWorkspaceId: ""}}]) {
    const damaged: unknown = {...packet, preview: {...parsed.preview, steps: [altered]}};
    assert.equal(readDesktopPlanApprovalView(damaged, selection, caps), undefined);
    assert.equal(readManagedBrowserPlanApprovalValue(browserRequest, damaged, caps), undefined);
  }
});

test("saved Workspace result retains the exact source, approval and affected-workspace reference", () => {
  const scope = {hostIncarnationId: host, workspaceId, fingerprint: "a".repeat(64), approvalRevision: 2, step: 1};
  const exact = {...scope, workspaceAction: true as const};
  const request = {version: HEADLESS_CONTRACT_VERSION, operation: "plan.run-step", input: exact};
  assert.deepEqual(readHeadlessPlanStepRequest(request, host), invalid);
  assert.deepEqual(readHeadlessPlanStepRequest(request, host, caps), {ok: true, request});
  assert.deepEqual(readHeadlessPlanStepRequest({...request, transient: {contextQuery: "Synthetic query"}}, host, caps), invalid);
  assert.deepEqual(readHeadlessPlanStepRequest({...request, input: {...exact, step: 2}}, host, caps), invalid);
  const reference = {kind: "create", sourceWorkspaceId: workspaceId, workspaceId: createWorkspaceId("workspace.created")};
  const value = {operation: "workspaces.apply-action", kind: "committed", fingerprint: exact.fingerprint,
    step: exact.step, approvalRevision: exact.approvalRevision, expiresAt: 60000, reference};
  const result = {ok: true, value};
  const unavailable = {ok: false, code: "headless.unavailable"};
  assert.deepEqual(readHeadlessPlanStepResult(result, exact), unavailable);
  assert.deepEqual(readHeadlessPlanStepResult(result, scope, caps), unavailable);
  assert.deepEqual(readHeadlessPlanStepResult(result, exact, caps), result);
  const ordinary = {ok: true, value: {kind: "committed", fingerprint: scope.fingerprint, step: scope.step,
    approvalRevision: scope.approvalRevision, expiresAt: 60000,
    reference: {systemId: "system.fixture", recordRevision: 1, revisionId: "revision.fixture"}}};
  assert.deepEqual(readHeadlessPlanStepResult(ordinary, scope), ordinary);
  assert.deepEqual(readHeadlessPlanStepResult(ordinary, exact, caps), unavailable);
  assert.deepEqual(readHeadlessPlanStepResult(result, {...exact, approvalRevision: 3}, caps), unavailable);
  for (const invalidReference of [{...reference, sourceWorkspaceId: "other-workspace"}, {...reference, workspaceId},
    {...reference, kind: "archive"}, {...reference, displayName: "Synthetic"}, {...reference, workspaceId: "hf_" + "x".repeat(20)}]) {
    assert.deepEqual(readHeadlessPlanStepResult({ok: true, value: {...value, reference: invalidReference}}, exact, caps), unavailable);
  }
});
