import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {test} from "node:test";
import {isDeepStrictEqual} from "node:util";

import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {PrepareHeadlessWorkspaceActionUseCase} from "../../../../application/use-cases/workspace/prepare-headless-workspace-action.use-case";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal,
  type HeadlessPlanReviewDecisionChoice} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId, type WorkspaceRecord} from "../../../../contracts/workspace";
import {createInMemoryStructuredDocumentStore} from "../../shared";
import {createStructuredHeadlessPlanReviewRepository, hasStructuredHeadlessWorkspaceActionReview,
  readStructuredApprovedPlan, readStructuredHeadlessPlanModelPermission,
  type WorkspaceActionReviewOptions} from "../createStructuredHeadlessPlanReviewRepository";
import {prepareStructuredHeadlessPlanStep} from "../createStructuredHeadlessPlanStepOperationStore";

async function fixture(kind: "create" | "select") {
  const platform = createInMemoryStructuredDocumentStore(), host = randomUUID();
  assert.ok(isHeadlessHostIncarnationId(host));
  const organizationId = createOrganizationId("org.workspace-approval"), workspaceId = createWorkspaceId("workspace.current"),
    targetWorkspaceId = createWorkspaceId("workspace.next"), principalId = "principal.synthetic";
  const state = {current: true, permitted: true, targetActive: true, sourceStale: false, validations: 0, now: 1000};
  const scope = {organizationId, workspaceId, principalId, registeredClientId: randomUUID()};
  const partition = platform.forOrganization(organizationId);
  const at = "2026-12-10T00:00:00.000Z";
  for (const id of [workspaceId, targetWorkspaceId]) {
    await partition.writeDocument("synthetic/workspaces", id, {workspaceId: id, organizationId, displayName: "Fixture",
      createdAt: at, updatedAt: at, status: "active"}, {expectedRevision: 0});
  }
  const prepare = (store: Pick<typeof partition, "readDocument">) => new PrepareHeadlessWorkspaceActionUseCase({
    getCurrentScope: () => state.current ? {...scope, hostIncarnationId: host} : undefined,
    workspaces: {async readWorkspace(id) {
      if (id === targetWorkspaceId && !state.targetActive) return undefined;
      const row = await store.readDocument<WorkspaceRecord>("synthetic/workspaces", id);
      return row?.value;
    }},
    authorization: {async authorizeWorkspaceOperation(request) {
      assert.equal(request.operation, `workspace.${kind}`);
      assert.deepEqual(request.requiredScopes, ["workspace:read", "workspace:write"]);
      if (!state.permitted) throw new Error("Synthetic refusal");
    }},
  });
  const intent = {version: HEADLESS_CONTRACT_VERSION, operation: "workspaces.prepare-action", input: {hostIncarnationId: host,
    workspaceId, idempotencyKey: randomUUID(), ...(kind === "select" ? {kind, targetWorkspaceId} :
      {kind, displayName: "Research workspace", includeSystemFoundationAssets: true})}};
  const prepared = await prepare(partition).execute(intent);
  assert.ok(prepared.ok);
  const {hostIncarnationId: _host, workspaceId: _workspace, ...fields} = prepared.value.draft.input;
  const proposal = {hostIncarnationId: host, workspaceId, steps: [{operation: prepared.value.draft.operation, ...fields}]};
  const parse = (input: unknown) => {
    const parsed = parseHeadlessBuildPlanProposal(input, host, {allowLocalFileSave: false, allowWorkspaceActions: true});
    assert.ok(parsed.ok);
    return parsed;
  };
  const fingerprint = (input: unknown) => createHash("sha256").update(JSON.stringify(parse(input).preview)).digest("hex");
  const target = {hostIncarnationId: host, scope, fingerprint: fingerprint(proposal)};
  const isCurrent = () => state.current;
  const query = {target, isCurrent};
  const policy: Parameters<typeof createStructuredHeadlessPlanReviewRepository>[1] = async (owner, actual) => {
    assert.equal(owner.organizationId, undefined);
    return state.permitted && actual.hostIncarnationId === host && isDeepStrictEqual(actual.scope, scope);
  };
  const validate: NonNullable<WorkspaceActionReviewOptions["validate"]> = async (store, actual, requests, owner) => {
    state.validations++;
    assert.equal(store.organizationId, organizationId);
    assert.equal(owner.organizationId, undefined);
    assert.deepEqual(actual.scope, scope);
    const original = await prepare(store).execute(intent);
    return !original.ok ? false : state.sourceStale || !isDeepStrictEqual(requests, [original.value.draft]) ? "stale" : true;
  };
  const args: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [platform, policy, () => state.now];
  args[28] = {allowNew: true, allowStored: true, validate};
  const reviews = createStructuredHeadlessPlanReviewRepository(...args);
  const useCase = new HeadlessBuildPlanReviewUseCase(reviews, () => state.now);
  const decide = (expectedRevision: number, decision: HeadlessPlanReviewDecisionChoice, channel: "app-popup" | "authenticated-chat",
    actor = {organizationId, principalId, channel, isCurrent, canDecide: async () => state.permitted}) =>
    useCase.decide({fingerprint: target.fingerprint, expectedRevision, decision}, host, scope, actor);
  return {platform, partition, workspaceId, targetWorkspaceId, organizationId, principalId, policy, query, proposal, target,
    fingerprint, parsed: parse(proposal), state, decide, reviews, args};
}

for (const kind of ["create", "select"] as const) {
  test(`original approval storage round trips one exact Workspace ${kind} without applying it`, async () => {
    const f = await fixture(kind), channel = kind === "create" ? "app-popup" : "authenticated-chat";
    const proposal = await f.reviews.propose({...f.query, proposal: f.proposal});
    assert.ok(proposal.ok);
    assert.equal(proposal.snapshot.state.status, "pending");
    assert.deepEqual(proposal.snapshot.preview, f.parsed.preview);
    assert.equal(await hasStructuredHeadlessWorkspaceActionReview(f.partition, f.target), true);
    assert.equal(await hasStructuredHeadlessWorkspaceActionReview(f.partition,
      {...f.target, scope: {...f.target.scope, principalId: "different-principal"}}), false);
    assert.equal(await readStructuredHeadlessPlanModelPermission(f.partition, f.target), undefined);
    assert.deepEqual(await f.reviews.read(f.query), proposal);
    assert.equal(await readStructuredApprovedPlan(f.partition, f.target, 1, 1), undefined);
    const baseline = createStructuredHeadlessPlanReviewRepository(f.platform, f.policy);
    assert.deepEqual(await baseline.propose({...f.query, proposal: f.proposal}), {ok: false, code: "invalid"});
    assert.deepEqual(await baseline.read(f.query), {ok: false, code: "forbidden"});
    const unexpected = await f.decide(1, {kind: "approve", mode: "each-change", step: 2}, channel);
    assert.deepEqual(unexpected, {ok: false, code: "stale"});
    const choice = kind === "create" ? {kind: "approve", mode: "whole-plan"} as const : {kind: "approve", mode: "each-change", step: 1} as const;
    assert.deepEqual(await f.decide(1, choice, channel, {organizationId: f.organizationId, principalId: "different-principal",
      channel, isCurrent: f.query.isCurrent, canDecide: async () => true}), {ok: false, code: "forbidden"});
    const approved = await f.decide(1, choice, channel);
    assert.ok(approved.ok);
    assert.equal(approved.state.lastChannel, channel);
    assert.equal(f.state.validations, 2);
    assert.deepEqual((await readStructuredApprovedPlan(f.partition, f.target, 2, 1))?.requests, f.parsed.requests);
    assert.equal(await readStructuredApprovedPlan(f.partition, f.target, 1, 1), undefined);
    assert.equal(await prepareStructuredHeadlessPlanStep(f.platform, {...f.query, approvalRevision: 2, step: 1},
      async () => true, () => f.state.now), undefined);
    assert.equal((await f.partition.readDocument("synthetic/workspaces", f.workspaceId))?.revision, 1);
    assert.equal((await f.partition.readDocument("synthetic/workspaces", f.targetWorkspaceId))?.revision, 1);
    f.state.sourceStale = true;
    assert.ok((await f.decide(2, {kind: "revoke"}, channel)).ok);
    assert.equal(f.state.validations, 2);
    assert.equal(await readStructuredApprovedPlan(f.partition, f.target, 3, 1), undefined);
  });
}

test("changed prepared workspace data and retired targets deny grants while retaining the original request", async () => {
  const fresh = await fixture("create");
  for (const patch of [{displayName: "Different workspace"}, {foundation: {packId: "system.foundation", packVersion: "1.0.0"}}]) {
    const proposal = {...fresh.proposal, steps: [{...fresh.proposal.steps[0], ...patch}]};
    assert.deepEqual(await fresh.reviews.propose({...fresh.query, proposal}), {ok: false, code: "invalid"});
    const result = await fresh.reviews.propose({...fresh.query, proposal, target: {...fresh.target, fingerprint: fresh.fingerprint(proposal)}});
    assert.deepEqual(result, {ok: false, code: "stale"});
  }
  const f = await fixture("select");
  const pending = await f.reviews.propose({...f.query, proposal: f.proposal});
  assert.ok(pending.ok);
  f.state.targetActive = false;
  assert.deepEqual(await f.decide(1, {kind: "approve", mode: "whole-plan"}, "app-popup"), {ok: false, code: "forbidden"});
  assert.deepEqual(await f.reviews.read(f.query), pending);
  assert.ok((await f.decide(1, {kind: "deny"}, "app-popup")).ok);
});

test("Workspace review requires current scope, original policy and a stable source owner", async () => {
  const f = await fixture("create");
  const pending = await f.reviews.propose({...f.query, proposal: f.proposal});
  assert.ok(pending.ok);
  for (const patch of [{organizationId: createOrganizationId("org.other")}, {workspaceId: createWorkspaceId("workspace.other")},
    {principalId: "principal.other"}, {registeredClientId: randomUUID()}])
    assert.deepEqual(await f.reviews.read({...f.query, target: {...f.target, scope: {...f.target.scope, ...patch}}}),
      {ok: false, code: "forbidden"});
  f.state.permitted = false;
  assert.deepEqual(await f.reviews.read(f.query), {ok: false, code: "forbidden"});
  f.state.permitted = true;
  f.state.current = false;
  assert.deepEqual(await f.reviews.read(f.query), {ok: false, code: "forbidden"});
  f.state.current = true;
  const options = f.args[28];
  assert.ok(options?.validate);
  Object.assign(options, {allowStored: false});
  assert.deepEqual(await f.reviews.read(f.query), {ok: false, code: "forbidden"});
  f.state.now = pending.snapshot.state.expiresAt;
  Object.assign(options, {allowStored: true});
  assert.deepEqual(await f.reviews.read(f.query), {ok: false, code: "expired"});

  const interrupted = await fixture("create");
  const original = interrupted.args[28];
  assert.ok(original?.validate);
  const source: WorkspaceActionReviewOptions = {allowNew: true, allowStored: true,
    async validate(...args) {
      const eligible = await original.validate!(...args);
      Object.assign(source, {allowStored: false});
      return eligible;
    }};
  interrupted.args[28] = source;
  const reviews = createStructuredHeadlessPlanReviewRepository(...interrupted.args);
  assert.deepEqual(await reviews.propose({...interrupted.query, proposal: interrupted.proposal}), {ok: false, code: "forbidden"});
  assert.equal(await readStructuredApprovedPlan(interrupted.partition, interrupted.target, 1, 1), undefined);
});
