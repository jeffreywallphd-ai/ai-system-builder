import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {guidedBuildFixture} from "../../../../hosts/shared/composition/tests/headless-system-build-execution.fixture";
import {createOwnedSystemTestReviewValidation} from "../../../../hosts/shared/composition/headlessSystemTestPlans";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {canonicalizeSystemBuildValue} from "../../../../application/services/system-build";
import type {SystemBuildRecord, SystemBuildLockManifest} from "../../../../contracts/system-build";
import {createStructuredHeadlessPlanReviewRepository, createStructuredHeadlessStoredPlanReviewRepository,
  readStructuredApprovedPlan, readStructuredHeadlessPlanModelPermission} from "../createStructuredHeadlessPlanReviewRepository";
import {prepareStructuredHeadlessPlanStep} from "../createStructuredHeadlessPlanStepOperationStore";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_SYSTEM_TEST_PROFILE, parseHeadlessBuildPlanProposal, readDesktopPlanApprovalView,
  readHeadlessPlanReviewAgentRequest, readManagedBrowserPlanApprovalValue, type HeadlessSystemTestPlanRequest} from "../../../../contracts/headless";

const matrix = [
  {kind: "Desktop", storage: "Core", mode: "whole-plan", channel: "app-popup"},
  {kind: "Desktop", storage: "SQLite", mode: "each-change", channel: "authenticated-chat"},
  {kind: "Managed", storage: "Core", mode: "each-change", channel: "app-popup"},
  {kind: "Managed", storage: "SQLite", mode: "whole-plan", channel: "authenticated-chat"},
] as const;
for (const {kind, storage, mode, channel} of matrix)
test(`${kind}/${storage} binds an actual saved build test through original ${channel}/${mode} approval without executing it`, async t => {
  const f = await guidedBuildFixture(t, kind, storage);
  try {
    const started = await f.execution.runApproved(f.effect, () => f.state.current); assert.equal(started.kind, "started");
    if (!("reference" in started)) return;
    await f.execution.waitForIdle();
    const built = await f.repository.readBuild(f.scope.workspaceId, started.reference.buildId as never); assert.ok(built?.lock);
    assert.equal(built.status, "succeeded"); const manifest = built.outputArtifacts.find(a => a.kind === "manifest"); assert.ok(manifest);
    const step = {operation: "systems.test-build", systemId: built.systemId, revisionId: built.systemRevisionId, buildId: built.buildId,
      lockDigest: built.lockDigest, manifestDigest: manifest.digest, entityType: "service-request", profileId: HEADLESS_SYSTEM_TEST_PROFILE.id, idempotencyKey: randomUUID()};
    const proposal = {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, steps: [step]}, caps = {allowLocalFileSave: false, allowSystemTests: true};
    const parsed = parseHeadlessBuildPlanProposal(proposal, f.host, caps); assert.ok(parsed.ok);
    const target = {...f.effect.target, fingerprint: createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex")},
      query = {target, isCurrent: () => f.state.current};
    let validations = 0, policies = 0;
    const validate = createOwnedSystemTestReviewValidation(async (owner, request, scope, scopes) => {
      validations++; assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined);
      assert.deepEqual(scope, target.scope); assert.deepEqual(scopes, HEADLESS_SYSTEM_TEST_PROFILE.requiredScopes);
      assert.equal(request.operation, "systems.test-build"); return f.state.allowed;
    }, query.isCurrent);
    const options: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [f.platform, async owner => {
      policies++; assert.equal(owner.organizationId, undefined); return f.state.allowed;
    }, () => 1000];
    options[23] = {allowNew: true, allowStored: true, validate};
    const reviews = createStructuredHeadlessPlanReviewRepository(...options), objects = f.objects.size, writes = f.state.writes, resolves = f.state.resolves;
    const submitted = await reviews.propose({...query, proposal}); assert.ok(submitted.ok, JSON.stringify(submitted));
    assert.equal(validations, 2); assert.ok(policies > 0); assert.equal(submitted.snapshot.preview.version, "aisb-build-plan-preview-v21");
    const previewStep = submitted.snapshot.preview.steps[0]; assert.equal("effect" in previewStep && previewStep.effect, "bounded-system-test");
    const selection = {workspaceId: f.scope.workspaceId, registeredClientId: f.registeredClientId, fingerprint: target.fingerprint};
    const popup = {selection, viewId: randomUUID(), preview: submitted.snapshot.preview, state: {fingerprint: target.fingerprint, ...submitted.snapshot.state}};
    assert.equal(readDesktopPlanApprovalView(popup, selection), undefined); assert.ok(readDesktopPlanApprovalView(popup, selection, caps));
    const managedRequest = {operation: "open" as const, selection, document: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
      windowId: randomUUID(), uiIncarnationId: randomUUID()}};
    assert.equal(readManagedBrowserPlanApprovalValue(managedRequest, popup), undefined);
    assert.equal(readManagedBrowserPlanApprovalValue(managedRequest, popup, {...caps, allowSystemTests: false}), undefined);
    assert.ok(readManagedBrowserPlanApprovalValue(managedRequest, popup, caps));
    for (const patch of [{effect: "saved-system-write"}, {modelCalls: 1}, {externalProviderCalls: "required"}, {executionReadiness: "ready"},
      {requiredScopes: ["workspace:read"]}, {profile: {...HEADLESS_SYSTEM_TEST_PROFILE, limits: {...HEADLESS_SYSTEM_TEST_PROFILE.limits, maxDurationMs: 999999}}}])
      {
        const forged = {...popup, preview: {...popup.preview, steps: [{...previewStep, ...patch}]}};
        assert.equal(readDesktopPlanApprovalView(forged, selection, caps), undefined);
        assert.equal(readManagedBrowserPlanApprovalValue(managedRequest, forged, caps), undefined);
      }
    const wire = {version: HEADLESS_CONTRACT_VERSION, operation: "plan.submit", input: {...proposal, fingerprint: target.fingerprint}};
    assert.equal(readHeadlessPlanReviewAgentRequest(wire, f.host).ok, false);
    assert.ok(readHeadlessPlanReviewAgentRequest(wire, f.host, caps).ok);
    const decision = mode === "whole-plan" ? {kind: "approve" as const, mode} : {kind: "approve" as const, mode, step: 1};
    const approved = await new HeadlessBuildPlanReviewUseCase(reviews, () => 1000).decide({fingerprint: target.fingerprint, expectedRevision: 1, decision},
      f.host, target.scope, {organizationId: f.scope.organizationId, principalId: f.scope.principalId, channel, isCurrent: query.isCurrent, canDecide: async () => f.state.allowed});
    assert.ok(approved.ok, JSON.stringify(approved));
    const original = await readStructuredApprovedPlan(f.documents, target, 2, 1); assert.ok(original);
    assert.deepEqual(original.requests, parsed.requests); assert.equal((original.requests[0] as HeadlessSystemTestPlanRequest).input.manifestDigest, manifest.digest);
    assert.equal(await readStructuredHeadlessPlanModelPermission(f.documents, target, true, true, true, true), undefined);
    assert.equal(await prepareStructuredHeadlessPlanStep(f.platform, {...query, approvalRevision: 2, step: 1}, async () => true, () => 1000), undefined);
    const disabled = createStructuredHeadlessPlanReviewRepository(f.platform, async () => true, () => 1000);
    assert.deepEqual(await disabled.read(query), {ok: false, code: "forbidden"});
    assert.deepEqual(await disabled.decide({...query, update() {assert.fail("Disabled approval owners cannot update decisions.");}}), {ok: false, code: "forbidden"});
    assert.deepEqual(await disabled.propose({...query, proposal}), {ok: false, code: "invalid"});
    const storedOptions: Parameters<typeof createStructuredHeadlessStoredPlanReviewRepository> = [f.platform, async () => f.state.allowed, () => 1000];
    storedOptions[12] = true;
    assert.ok((await createStructuredHeadlessStoredPlanReviewRepository(...storedOptions).read(query)).ok);
    assert.ok((await reviews.propose({...query, proposal})).ok); assert.equal(validations, 2);
    for (const patch of [{systemId: "system.foreign"}, {revisionId: "revision.foreign"}, {buildId: "build.missing"},
      {lockDigest: "sha256:" + "a".repeat(64)}, {manifestDigest: "sha256:" + "a".repeat(64)}]) {
      const stale = {...proposal, steps: [{...step, ...patch}]}, value = parseHeadlessBuildPlanProposal(stale, f.host, caps); assert.ok(value.ok);
      const changedTarget = {...target, fingerprint: createHash("sha256").update(JSON.stringify(value.preview)).digest("hex")};
      assert.deepEqual(await reviews.propose({target: changedTarget, isCurrent: query.isCurrent, proposal: stale}), {ok: false, code: "stale"});
    }
    assert.equal(f.objects.size, objects); assert.equal(f.state.writes, writes); assert.equal(f.state.resolves, resolves);
    if (kind === "Desktop" && storage === "Core") {
      let latest: SystemBuildRecord = built;
      // Recompute the actual lock hash: rejection must come from its unsupported
      // shape, not merely from a stale/corrupt digest.
      for (const patch of [{schemaVersion: "future"}, {runtimeResourceBindings: {}}, {runtimeResourceBindings: {length: 0}},
        {runtimeInteractionBindings: {}}, {runtimeInteractionBindings: {length: 0}}]) {
        const lock: SystemBuildLockManifest = {...built.lock, ...patch} as unknown as SystemBuildLockManifest;
        const lockDigest = "sha256:" + createHash("sha256").update(canonicalizeSystemBuildValue(lock)).digest("hex");
        latest = await f.repository.updateBuild({...latest, revision: latest.revision + 1, lock, lockDigest: lockDigest as never}, latest.revision);
        const malformed = {...proposal, steps: [{...step, lockDigest, idempotencyKey: randomUUID()}]}, value = parseHeadlessBuildPlanProposal(malformed, f.host, caps); assert.ok(value.ok);
        const changedTarget = {...target, fingerprint: createHash("sha256").update(JSON.stringify(value.preview)).digest("hex")};
        assert.deepEqual(await reviews.propose({target: changedTarget, isCurrent: query.isCurrent, proposal: malformed}), {ok: false, code: "stale"});
      }
      await f.repository.updateBuild({...built, revision: latest.revision + 1}, latest.revision);
    }
    f.state.allowed = false; assert.deepEqual(await reviews.read(query), {ok: false, code: "forbidden"});
    f.state.current = false; assert.deepEqual(await reviews.read(query), {ok: false, code: "forbidden"});
  } finally {await f.cleanup();}
});

test("the original parser keeps test opt-in separate and preserves earlier immutable build targets after a rename", () => {
  const host = "5a44e1c8-e27c-4f59-99a6-0216ff4ca97e" as never, workspaceId = "workspace.parser" as never;
  const testStep = {operation: "systems.test-build", systemId: "system.test", revisionId: "revision.test", buildId: "build.test", lockDigest: "sha256:" + "a".repeat(64),
    manifestDigest: "sha256:" + "b".repeat(64), entityType: "service-request", profileId: HEADLESS_SYSTEM_TEST_PROFILE.id, idempotencyKey: randomUUID()};
  const proposal = {hostIncarnationId: host, workspaceId, steps: [testStep]};
  assert.equal(parseHeadlessBuildPlanProposal(proposal, host, {allowLocalFileSave: false, allowSystemBuilds: true}).ok, false);
  const caps = {allowLocalFileSave: false, allowSystemTests: true};
  for (const patch of [{profileId: "arbitrary"}, {extra: true}, {manifestDigest: "broken"}])
    assert.equal(parseHeadlessBuildPlanProposal({...proposal, steps: [{...testStep, ...patch}]}, host, caps).ok, false);
  const rename = {operation: "systems.rename", systemId: testStep.systemId, name: "Changed label", baseRecordRevision: 1,
    baseRevisionId: testStep.revisionId, idempotencyKey: randomUUID()};
  assert.ok(parseHeadlessBuildPlanProposal({...proposal, steps: [rename, testStep]}, host, caps).ok);
  assert.equal(parseHeadlessBuildPlanProposal({...proposal, steps: [rename, {...rename, idempotencyKey: randomUUID()}]}, host, caps).ok, false);
});
