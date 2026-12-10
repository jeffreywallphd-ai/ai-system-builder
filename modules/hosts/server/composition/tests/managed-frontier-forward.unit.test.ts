import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {test} from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_READ_OPERATIONS, type HeadlessHostIncarnationId,
  parseHeadlessBuildPlanProposal, type HeadlessPlanStepResult} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {InAppAssistantCaller} from "../../../../application/ports/frontier-assistant";
import type {ServerHostComposition} from "../composeServerHost";
import {composeManagedFrontierAssistantForward} from "../composeManagedFrontierAssistantForward";

function fixture() {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, organizationId = createOrganizationId("managed-forward"), workspaceId = createWorkspaceId("managed-forward");
  const state = {current: true, allowed: true, reads: 0, plans: 0, steps: 0, publications: 0, external: 0,
    onGrant: async () => {}};
  const caller: InAppAssistantCaller = Object.freeze({key: {}, hostIncarnationId, organizationId, principalId: "synthetic-operator",
    workspaceId, registeredClientId: randomUUID(), isCurrent: () => state.current, authorize: async () => state.allowed});
  const target = {hostIncarnationId, workspaceId, fingerprint: "a".repeat(64), approvalRevision: 1, step: 1};
  const result: HeadlessPlanStepResult = {ok: true, value: {kind: "started", operation: "models.download", reference: {workspaceId, taskId: randomUUID()},
    fingerprint: target.fingerprint, step: 1, approvalRevision: 1, expiresAt: Date.now() + 60000}};
  let handlers!: NonNullable<ReturnType<ServerHostComposition["getManagedHeadlessAgent"]>>;
  const check = (registration: {purpose?: string; organizationId: unknown; principalId: string; registeredClientId?: string; isCurrent?: () => boolean}) => {
    assert.equal(registration.purpose, "plan-review"); assert.equal(registration.organizationId, organizationId);
    assert.equal(registration.principalId, caller.principalId); assert.equal(registration.registeredClientId, caller.registeredClientId);
    assert.equal(registration.isCurrent?.(), true); assert.equal("credential" in registration, false); assert.equal("proof" in registration, false);
  };
  const plan = Object.assign(async function(this: unknown, _request: unknown, registration: Parameters<typeof check>[0]) {
    assert.equal(this, handlers); check(registration); state.plans++; return {ok: false as const, code: "headless.stale" as const};
  }, {async runStep(this: unknown, _request: unknown, registration: Parameters<typeof check>[0]) {
    assert.equal(this, plan); check(registration); state.steps++;
    const outcome = {result, async publishIfCurrent(this: unknown, publish: () => boolean) {
      assert.equal(this, outcome); state.publications++; return publish();
    }}; return outcome;
  }});
  // Only the selected original ports are exercised by this controlled fixture.
  handlers = {hostIncarnationId, planReview: plan,
    async read(this: unknown, _request: unknown, registration: Parameters<typeof check>[0]) {
      assert.equal(this, handlers); check(registration); state.reads++; return {ok: false, code: "headless.not-found"};
    }, async author() {state.external++; assert.fail("Legacy direct authoring is not an app fallback.");},
  } as unknown as typeof handlers;
  const options = {getHandlers: () => handlers, isCurrent: () => state.current, async resolveGrant(actual: InAppAssistantCaller) {
    assert.equal(actual, caller); await state.onGrant();
    return state.allowed ? {organizationId, principalId: caller.principalId, registeredClientId: caller.registeredClientId,
      workspaceIds: [workspaceId] as const, operations: HEADLESS_READ_OPERATIONS, planReview: true as const, isCurrent: caller.isCurrent} : undefined;
  }};
  const forward = composeManagedFrontierAssistantForward(options); assert.ok(forward);
  return {state, caller, options, handlers, forward, target, result, plan, hostIncarnationId, workspaceId};
}

test("Managed app forwarding uses original callable plan/read/action owners and original publication", async () => {
  const f = fixture();
  assert.deepEqual(await f.forward(f.caller, {version, operation: "host.describe", input: {}}), {ok: false, code: "headless.not-found"});
  assert.deepEqual(await f.forward(f.caller, {version, operation: "plan.status", target: {
    hostIncarnationId: f.hostIncarnationId, workspaceId: f.workspaceId, fingerprint: f.target.fingerprint}}), {ok: false, code: "headless.stale"});
  assert.deepEqual(await f.forward(f.caller, {version, operation: "plan.run-step", input: f.target}), f.result);
  assert.deepEqual([f.state.reads, f.state.plans, f.state.steps, f.state.publications, f.state.external], [1, 1, 1, 1, 0]);
});

test("permission waits cannot replace an original Managed callable or execute an accessor", async () => {
  for (const accessor of [false, true]) {
    const f = fixture(); let hooks = 0, substitutions = 0;
    f.state.onGrant = async () => {Object.defineProperty(f.plan, "runStep", accessor ? {configurable: true, get() {
      hooks++; return async () => {substitutions++; return {result: f.result};};
    }} : {configurable: true, value: async () => {substitutions++; return {result: f.result};}});};
    assert.equal((await f.forward(f.caller, {version, operation: "plan.run-step", input: f.target})).ok, false);
    assert.deepEqual([hooks, substitutions, f.state.steps], [0, 0, 0]);
  }
});

test("the single original approval owner lists only current app/external clients and keeps one current view", {timeout: 20000}, async t => {
  const {trainingPublicFixture} = await import("../../../shared/composition/tests/headless-model-training-public-fixture");
  const {createStructuredHeadlessPlanReviewRepository} = await import("../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository");
  const {createTenantPlacementConfig} = await import("../../../../contracts/config");
  const {composeManagedHeadlessPlanApprovals} = await import("../composeManagedHeadlessPlanApprovals");
  const f = await trainingPublicFixture(cleanup => t.after(cleanup));
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, appId = randomUUID(), externalId = randomUUID(), unknownId = randomUUID();
  const identity = {organizationId: f.identity.organizationId, principalId: f.identity.principalId}, state = {app: true};
  const contexts = {getCurrentOrganizationContext: () => identity};
  const scope = {hostIncarnationId, workspaceId: f.workspaceId};
  async function propose(registeredClientId: string) {
    const raw = {...scope, steps: [{operation: "systems.create", name: "Synthetic application plan",
      templateId: "reference.secured-data-review@1.0.0", idempotencyKey: randomUUID()}]};
    const proposal = parseHeadlessBuildPlanProposal(raw, hostIncarnationId); assert.ok(proposal.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(proposal.preview)).digest("hex");
    const target = {hostIncarnationId, fingerprint, scope: {...identity, workspaceId: f.workspaceId, registeredClientId}};
    const repo = createStructuredHeadlessPlanReviewRepository(f.documents, async () => true);
    const staged = await repo.propose({target, isCurrent: () => true, proposal: raw}); assert.ok(staged.ok, JSON.stringify(staged));
    return {workspaceId: f.workspaceId, registeredClientId, fingerprint};
  }
  const app = await propose(appId), external = await propose(externalId); await propose(unknownId);
  const approval = composeManagedHeadlessPlanApprovals({hostIncarnationId, planClientId: externalId,
    platform: f.documents, rootDirectory: f.folder, contexts, placement: createTenantPlacementConfig({mode: "dedicated", organizationId: identity.organizationId}),
    async captureAppClients(owner, actual, workspaceId) {
      assert.equal(owner.organizationId, undefined); assert.deepEqual(actual, identity); assert.equal(workspaceId, f.workspaceId);
      return [Object.freeze({registeredClientId: appId, isCurrent: () => state.app})];
    }});
  const document = {...scope, windowId: randomUUID(), uiIncarnationId: randomUUID()};
  const invoke = (request: Parameters<typeof approval>[0]) => approval(request, identity, () => true, () => true);
  const listed = await invoke({operation: "list", document}); assert.ok(listed.ok && Array.isArray(listed.value));
  assert.deepEqual(new Set(listed.value.map(row => row.registeredClientId)), new Set([appId, externalId]));
  const first = await invoke({operation: "open", document, selection: external});
  assert.ok(first.ok && typeof first.value === "object" && "viewId" in first.value);
  const second = await invoke({operation: "open", document, selection: app});
  assert.ok(second.ok && typeof second.value === "object" && "viewId" in second.value);
  const stale = await invoke({operation: "decide", document, decision: {selection: external, viewId: first.value.viewId,
    expectedRevision: 1, decision: {kind: "approve", mode: "whole-plan"}}}); assert.equal(stale.ok, false);
  state.app = false;
  const withdrawn = await invoke({operation: "decide", document, decision: {selection: app, viewId: second.value.viewId,
    expectedRevision: 1, decision: {kind: "approve", mode: "whole-plan"}}}); assert.equal(withdrawn.ok, false);
  const after = await invoke({operation: "list", document}); assert.ok(after.ok && Array.isArray(after.value));
  assert.deepEqual(after.value.map(row => row.registeredClientId), [externalId]);
});
