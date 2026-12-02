import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessHostIncarnationId} from "../headless-protocol";
import {readHeadlessSystemDesignPlanRequest as parse, headlessOriginalSystemDesignRequest} from "../headless-system-design-plan";
import {parseHeadlessBuildPlanProposal, serializeHeadlessMutationInput} from "../headless-system-management";
import {readDesktopPlanApprovalView} from "../desktop-headless-plan-approval";
import {readManagedBrowserPlanApprovalValue} from "../managed-browser-plan-approval";
import {readHeadlessPlanReviewAgentRequest} from "../headless-plan-review-wire";

const host = "d4a0b57c-6cf9-4f82-8b8a-e0e7b3b4e10a" as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("workspace.design-contract");
const key = "338f8450-d7a0-45cc-89bd-8e97889b6a55", hash = "a".repeat(64), caps = {allowLocalFileSave: false, allowSystemDesignChanges: true};
function request() {return {version, operation: "systems.apply-edits", input: {hostIncarnationId: host, workspaceId, systemId: "system.saved",
  baseRecordRevision: 2, baseRevisionId: "system.saved.r2", idempotencyKey: key, previewDigest: hash,
  edits: [{kind: "configure", instanceId: "node.saved", values: {label: "Reviewed area"}}],
  requiredScopes: ["workspace:read", "asset:read", "asset:write"], summary: {editCount: 1, addCount: 0, configureCount: 1, connectCount: 0,
    moveCount: 0, removeCount: 0, removedInstanceCount: 0, removedBindingCount: 0, validation: "valid"}}};}
function proposal() {const {hostIncarnationId: _h, workspaceId: _w, ...input} = request().input; return {hostIncarnationId: host, workspaceId, steps: [{operation: "systems.apply-edits", ...input}]};}
test("v19 requires a separate capability and binds the exact semantic source, summary and scopes", () => {
  const q = proposal();
  for (const flags of [{}, {allowAssetPlanChanges: true}, {allowAssetDraftChanges: true}, {allowAssetDraftTransitions: true}, {allowModelTraining: true}])
    assert.equal(parseHeadlessBuildPlanProposal(q, host, {allowLocalFileSave: false, ...flags}).ok, false);
  const parsed = parseHeadlessBuildPlanProposal(q, host, caps); assert.ok(parsed.ok); assert.equal(parsed.preview.version, "aisb-build-plan-preview-v19");
  const {operation, ...input} = q.steps[0];
  assert.deepEqual(parsed.preview.steps[0], {operation, input, effect: "saved-system-design-write", externalProviderCalls: 0, modelCalls: 0,
    requiredScopes: input.requiredScopes, executionReadiness: "not-checked"});
});
test("descriptive plan requirements do not change the original authoring mutation fingerprint", () => {
  const parsed = parse(request(), host); assert.ok(parsed.ok);
  const original = headlessOriginalSystemDesignRequest(parsed.request);
  assert.equal("requiredScopes" in original.input, false); assert.equal("summary" in original.input, false);
  assert.equal(serializeHeadlessMutationInput(parsed.request), serializeHeadlessMutationInput(original));
  assert.equal(serializeHeadlessMutationInput(original), JSON.stringify({input: {
    baseRecordRevision: 2, baseRevisionId: "system.saved.r2", edits: [{instanceId: "node.saved", kind: "configure", values: {label: "Reviewed area"}}], previewDigest: hash,
    systemId: "system.saved", workspaceId}, operation: "systems.apply-edits", version}));
});
test("missing, excessive or misleading requirements and edit counts reject before proposal", () => {
  const q = request();
  for (const input of [{...q.input, requiredScopes: undefined}, {...q.input, summary: undefined}, {...q.input, requiredScopes: ["asset:write"]},
    {...q.input, requiredScopes: [...q.input.requiredScopes, "secret:read"]}, {...q.input, summary: {...q.input.summary, editCount: 2}},
    {...q.input, summary: {...q.input.summary, removedInstanceCount: 514}}, {...q.input, runtime: true}, {...q.input, previewDigest: "not-a-digest"}])
    assert.equal(parse({...q, input}, host).ok, false);
  const q2 = proposal(); assert.equal(parseHeadlessBuildPlanProposal({...q2, steps: [q2.steps[0], {...q2.steps[0], idempotencyKey: "aa3f9e7b-10c6-4699-95b3-ef04d6e19801"}]}, host, caps).ok, false);
});
test("compound plans cannot guess a saved revision after an earlier rename or design save", () => {
  const q = proposal(), rename = {operation: "systems.rename", idempotencyKey: "aa3f9e7b-10c6-4699-95b3-ef04d6e19801", name: "Changed name",
    systemId: q.steps[0].systemId, baseRecordRevision: 2, baseRevisionId: q.steps[0].baseRevisionId};
  for (const steps of [[rename, q.steps[0]], [q.steps[0], rename]]) assert.equal(parseHeadlessBuildPlanProposal({...q, steps}, host, caps).ok, false);
});
test("both approval codecs and plan-submit wire retain the separate capability and exact finite effect", () => {
  const q = proposal(), p = parseHeadlessBuildPlanProposal(q, host, caps); assert.ok(p.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(p.preview)).digest("hex"), selection = {workspaceId, registeredClientId: key, fingerprint};
  const view = {selection, viewId: key, preview: p.preview,
    state: {fingerprint, revision: 1, stepCount: 1, approvedSteps: 0, expiresAt: Date.now() + 60_000, status: "pending"}};
  assert.equal(readDesktopPlanApprovalView(view, selection), undefined); assert.ok(readDesktopPlanApprovalView(view, selection, caps));
  const browser = {operation: "open" as const, selection, document: {hostIncarnationId: host, workspaceId, windowId: key, uiIncarnationId: key}};
  assert.equal(readManagedBrowserPlanApprovalValue(browser, view), undefined); assert.ok(readManagedBrowserPlanApprovalValue(browser, view, caps));
  const submitted = {version, operation: "plan.submit", input: {...q, fingerprint}};
  assert.equal(readHeadlessPlanReviewAgentRequest(submitted, host).ok, false); assert.ok(readHeadlessPlanReviewAgentRequest(submitted, host, caps).ok);
  const first = p.preview.steps[0];
  for (const changed of [{...first, effect: "run-system"}, {...first, externalProviderCalls: "required"}, {...first, executionReadiness: "ready"},
    {...first, requiredScopes: ["workspace:read"]}, {...first, privateSettings: "PRIVATE"}]) {
    assert.equal(readDesktopPlanApprovalView({...view, preview: {...view.preview, steps: [changed]}}, selection, caps), undefined);
  }
});
test("enabling design support leaves legacy v1 proposals and fingerprints unchanged", () => {
  const raw = {hostIncarnationId: host, workspaceId, steps: [{operation: "systems.create", idempotencyKey: key,
    name: "Synthetic system", templateId: "reference.secured-data-review@1.0.0"}]};
  const old = parseHeadlessBuildPlanProposal(raw, host), current = parseHeadlessBuildPlanProposal(raw, host, caps);
  assert.ok(old.ok && current.ok); assert.equal(old.preview.version, "aisb-build-plan-preview-v1");
  assert.equal(JSON.stringify(current.preview), JSON.stringify(old.preview));
});
