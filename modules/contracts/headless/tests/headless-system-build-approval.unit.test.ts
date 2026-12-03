import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_SYSTEM_BUILD_SCOPES, parseHeadlessBuildPlanProposal,
  readHeadlessPlanReviewAgentRequest, readDesktopPlanApprovalView, readManagedBrowserPlanApprovalValue,
  isHeadlessHostIncarnationId, readHeadlessSystemBuildPlanRequest} from "..";
const host = "bf9893fa-c24c-4144-92de-b57fb5017874"; assert.ok(isHeadlessHostIncarnationId(host));
const workspaceId = "workspace.build-consent" as never, caps = {allowLocalFileSave: false, allowSystemBuilds: true};
const step = () => ({operation: "systems.request-build", systemId: "system.build", baseRecordRevision: 2,
  baseRevisionId: "system.build.r2", idempotencyKey: "0535bc98-9b6d-4a63-87b6-75d2c7ab8bd2",
  profileDigest: "a".repeat(64), preparationDigest: "b".repeat(64), resources: [],
  profile: {id: "local-desktop", label: "This computer", deploymentProfile: "local-desktop"},
  requiredScopes: HEADLESS_SYSTEM_BUILD_SCOPES.filter(s => s !== "model:read"), summary: {instanceCount: 6, bindingCount: 0, resourceCount: 0, revisionNumber: 2}});
const proposal = () => ({hostIncarnationId: host, workspaceId, steps: [step()]});

test("exact build approval is default-off and cannot be enabled by design, model or legacy author permissions", () => {
  for (const flags of [undefined, {allowLocalFileSave: false}, {allowLocalFileSave: true, allowSystemDesignChanges: true,
    allowModelDownload: true, allowModelTraining: true}])
    assert.equal(flags ? parseHeadlessBuildPlanProposal(proposal(), host, flags).ok : parseHeadlessBuildPlanProposal(proposal(), host).ok, false);
  const parsed = parseHeadlessBuildPlanProposal(proposal(), host, caps); assert.ok(parsed.ok);
  assert.equal(parsed.preview.version, "aisb-build-plan-preview-v20"); assert.equal(parsed.preview.approval, "required");
  const build = parsed.preview.steps[0]; assert.equal(build.operation, "systems.request-build");
  if (build.operation !== "systems.request-build") return;
  assert.equal(build.effect, "saved-system-build"); assert.equal(build.executionReadiness, "not-checked");
  assert.equal(build.modelCalls, 0); assert.equal(build.externalProviderCalls, 0); assert.deepEqual(build.requiredScopes, step().requiredScopes);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
  const submit = {version: HEADLESS_CONTRACT_VERSION, operation: "plan.submit", input: {...proposal(), fingerprint}};
  assert.equal(readHeadlessPlanReviewAgentRequest(submit, host).ok, false); assert.ok(readHeadlessPlanReviewAgentRequest(submit, host, caps).ok);
});

test("both approval transports reconstruct the exact passive projection and require their own explicit build capability", () => {
  const parsed = parseHeadlessBuildPlanProposal(proposal(), host, caps); assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"), selection = {workspaceId,
    registeredClientId: "45c389a1-37d8-41fc-acdb-35f991cd8225", fingerprint};
  const packet = {selection, viewId: "8ec80184-e7dc-489b-962a-d0e97ce1abc5", preview: parsed.preview,
    state: {fingerprint, revision: 1, stepCount: 1, approvedSteps: 0, expiresAt: 2000, status: "pending"}};
  assert.equal(readDesktopPlanApprovalView(packet, selection), undefined); assert.ok(readDesktopPlanApprovalView(packet, selection, caps));
  const request = {operation: "open" as const, selection, document: {hostIncarnationId: host, workspaceId,
    windowId: "04b97c44-3c59-40e6-a209-67045da031cd", uiIncarnationId: "ba82cf04-31d0-4171-a17f-158b6d58ed68"}};
  assert.equal(readManagedBrowserPlanApprovalValue(request, packet), undefined);
  assert.ok(readManagedBrowserPlanApprovalValue(request, packet, caps));
  for (const patch of [{effect: "runtime-start"}, {externalProviderCalls: 1}, {modelCalls: 1}, {executionReadiness: "ready"},
    {requiredScopes: ["asset:write"]}, {privatePath: "PRIVATE"}]) {
    const changed = {...packet, preview: {...packet.preview, steps: [{...packet.preview.steps[0], ...patch}]}};
    assert.equal(readDesktopPlanApprovalView(changed, selection, caps), undefined);
    assert.equal(readManagedBrowserPlanApprovalValue(request, changed, caps), undefined);
  }
});

test("build projection remains closed and preserves earlier System preview versions and ordered source validation", () => {
  for (const patch of [{capabilities: ["network.request"]}, {profile: {...step().profile, hostApiVersion: "9.0.0"}},
    {resources: [{instanceId: "node.model", kind: "model-record", modelRecordId: "model.saved"}]},
    {requiredScopes: ["asset:write"]}, {summary: {...step().summary, resourceCount: 1}}])
    assert.equal(parseHeadlessBuildPlanProposal({...proposal(), steps: [{...step(), ...patch}]}, host, caps).ok, false);
  const legacy = {operation: "systems.rename", name: "Reviewed name", systemId: step().systemId,
    baseRecordRevision: 2, baseRevisionId: step().baseRevisionId, idempotencyKey: "71285308-9c90-4213-8e49-d8c93d221db0"};
  const old = parseHeadlessBuildPlanProposal({...proposal(), steps: [legacy]}, host); assert.ok(old.ok);
  assert.equal(old.preview.version, "aisb-build-plan-preview-v1");
  // Building from a revision made stale by an earlier Save is never guessed.
  assert.equal(parseHeadlessBuildPlanProposal({...proposal(), steps: [legacy, step()]}, host, caps).ok, false);
  const foreign = {...step(), systemId: "system.other"};
  const mixed = parseHeadlessBuildPlanProposal({...proposal(), steps: [legacy, foreign]}, host, caps); assert.ok(mixed.ok);
  assert.deepEqual(mixed.preview.steps[0], old.preview.steps[0]);
  let calls = 0; const active = Object.defineProperty(step(), "profile", {enumerable: true, get() {calls++; throw Error("PRIVATE");}});
  assert.equal(parseHeadlessBuildPlanProposal({...proposal(), steps: [active]}, host, caps).ok, false); assert.equal(calls, 0);
  assert.equal(readHeadlessSystemBuildPlanRequest({version: HEADLESS_CONTRACT_VERSION, operation: "systems.request-build",
    input: {...step(), hostIncarnationId: host, workspaceId}}, host).ok, false); // misplaced operation inside input
});
