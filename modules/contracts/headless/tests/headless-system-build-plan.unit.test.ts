import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION, type HeadlessHostIncarnationId} from "../headless-protocol";
import {HEADLESS_SYSTEM_BUILD_SCOPES} from "../headless-system-build-preparation";
import {readHeadlessSystemBuildPlanRequest, headlessOriginalSystemBuildDraft, headlessPreparedSystemBuildForPlan, projectHeadlessSystemBuildPlanStep} from "../headless-system-build-plan";

const host = "5a44e1c8-e27c-4f59-99a6-0216ff4ca97e" as HeadlessHostIncarnationId;
const value = () => ({version: HEADLESS_CONTRACT_VERSION, operation: "systems.request-build", input: {hostIncarnationId: host,
  workspaceId: "workspace.build-plan", systemId: "system.build-plan", baseRecordRevision: 1, baseRevisionId: "revision.build-plan",
  idempotencyKey: "edcd1745-8142-463f-a71a-958f263f7718", profileDigest: "a".repeat(64), preparationDigest: "b".repeat(64), resources: [],
  profile: {id: "local-desktop", label: "This computer", deploymentProfile: "local-desktop"}, requiredScopes: HEADLESS_SYSTEM_BUILD_SCOPES.filter(s => s !== "model:read"),
  summary: {instanceCount: 4, bindingCount: 0, resourceCount: 0, revisionNumber: 1}}});
test("closed internal build descriptors preserve the exact passive draft, scopes and summary", () => {
  const parsed = readHeadlessSystemBuildPlanRequest(value(), host); assert.ok(parsed.ok); assert.deepEqual(parsed.request, value());
  const {profile, requiredScopes, summary, ...input} = parsed.request.input;
  assert.deepEqual(headlessOriginalSystemBuildDraft(parsed.request), {version: HEADLESS_CONTRACT_VERSION, operation: "systems.request-build", input});
  const prepared = headlessPreparedSystemBuildForPlan(parsed.request);
  assert.deepEqual(prepared.profile, profile); assert.deepEqual(prepared.requiredScopes, requiredScopes); assert.deepEqual(prepared.summary, summary);
  assert.equal(prepared.approval, "required"); assert.equal(prepared.effects, "none");
  const projected = projectHeadlessSystemBuildPlanStep(parsed.request);
  assert.equal(projected.effect, "saved-system-build"); assert.equal(projected.modelCalls, 0); assert.equal(projected.externalProviderCalls, 0);
  assert.equal(projected.executionReadiness, "not-checked"); assert.deepEqual(projected.requiredScopes, prepared.requiredScopes);
  assert.equal("hostIncarnationId" in projected.input, false); assert.equal("workspaceId" in projected.input, false);
});
test("decoding grants no extra policy and rejects changed source, scope, active data and effect fields", () => {
  for (const patch of [{availableCapabilities: ["network.request"]}, {requiredScopes: ["asset:write"]}, {systemId: "../private"}, {preparationDigest: "not-digest"},
    {summary: {...value().input.summary, resourceCount: 1}}, {profile: {...value().input.profile, permittedTrustLevels: ["workspace-approved"]}}])
    assert.equal(readHeadlessSystemBuildPlanRequest({...value(), input: {...value().input, ...patch}}, host).ok, false);
  assert.equal(readHeadlessSystemBuildPlanRequest({...value(), operation: "systems.release"}, host).ok, false);
  let calls = 0; const getter = Object.defineProperty(value(), "input", {get() {calls++; throw Error("PRIVATE");}});
  assert.equal(readHeadlessSystemBuildPlanRequest(getter, host).ok, false); assert.equal(calls, 0);
});
