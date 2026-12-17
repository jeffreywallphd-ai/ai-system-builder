import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {request} from "node:https";
import {test} from "node:test";

import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createLocalWorkspaceRepository, createLocalWorkspaceSelectionRepository,
  createLocalWorkspaceSystemPackActivationRepository} from "../../../../adapters/persistence/workspace";
import {createDesktopHeadlessClientAuthority} from "../../../../adapters/security/headless";
import {initializeLocalIdentityProfile} from "../../../../adapters/security/local-identity";
import {createDesktopPinnedLoopbackAgent, startDesktopHeadlessLoopback} from "../../../../adapters/transport/headless-loopback";
import {SYSTEM_FOUNDATION_CURRENT_PACK_VERSION, SYSTEM_FOUNDATION_PACK_ID}
  from "../../../../application/services/asset-packs/system-packs/system-foundation-pack.constants";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_PLAN_REVIEW_PATH, HEADLESS_PLAN_STEP_PATH, isHeadlessHostIncarnationId,
  parseHeadlessBuildPlanProposal, readHeadlessPlanReviewAgentRequest, readHeadlessPlanStepResult,
  type HeadlessHostIncarnationId, type HeadlessPlanStepRequest} from "../../../../contracts/headless";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {composeDesktopHeadlessPlanApprovals} from "../composeDesktopHeadlessPlanApprovals";
import {composeDesktopHeadlessPlanReview} from "../composeDesktopHeadlessPlanReview";
import {composeDesktopWorkspaceAuthorization} from "../composeDesktopWorkspaceAuthorization";

const capabilities = {allowLocalFileSave: false, allowWorkspaceActions: true};
const denied = {ok: false, code: "headless.forbidden"};

async function fixture() {
  const state = {open: true, delivery: true, grant: true, withdrawAfterWrite: false};
  const original = createInMemoryStructuredDocumentStore(), host = randomUUID();
  const platform: typeof original = {...original, async runInOwnedTransaction(work, beforeCommit) {
    const outcome = await original.runInOwnedTransaction!(work, beforeCommit);
    if (state.withdrawAfterWrite && outcome && typeof outcome === "object" && "kind" in outcome && outcome.kind === "committed")
      state.delivery = false;
    return outcome;
  }};
  assert.ok(isHeadlessHostIncarnationId(host));
  const hostIncarnationId: HeadlessHostIncarnationId = host;
  const rootDirectory = "workspace-action-fixture", at = "2026-12-09T00:00:00.000Z";
  const identity = await initializeLocalIdentityProfile({documents: platform, organizationDisplayName: "Fixture",
    principalDisplayName: "Fixture", now: () => at, createId: randomUUID});
  const {organizationId, principalId} = identity;
  const documents = platform.forOrganization(organizationId);
  const workspaces = createLocalWorkspaceRepository({rootDirectory, documents});
  const selections = createLocalWorkspaceSelectionRepository({rootDirectory, documents});
  const activations = createLocalWorkspaceSystemPackActivationRepository({rootDirectory, documents});
  const workspaceId = createWorkspaceId("workspace.current"), targetWorkspaceId = createWorkspaceId("workspace.other");
  for (const id of [workspaceId, targetWorkspaceId])
    await workspaces.saveWorkspace({workspaceId: id, organizationId, displayName: id, createdAt: at, updatedAt: at, status: "active"});
  await selections.saveActiveWorkspaceSelection({workspaceId, selectedAt: at});
  const isOpen = () => state.open;
  const registrations = createDesktopHeadlessClientAuthority({documents, identity,
    canReadWorkspace: async id => state.open && id === workspaceId, canReviewPlans: async () => state.open && state.grant});
  const pending = await registrations.beginPairing(workspaceId, isOpen, "plan-review");
  assert.equal(pending.status, "ready");
  const paired = await registrations.completePairing(pending.pairingCode);
  assert.equal(paired.status, "paired");
  const {registeredClientId} = paired;
  const grant = {organizationId, principalId, registeredClientId, workspaceIds: [workspaceId] as const,
    operations: ["host.describe"] as const, planReview: true as const, isCurrent: () => state.open && state.grant,
    isReadCurrent: () => state.delivery, isOperationCurrent: () => state.delivery};
  const fresh = async () => state.grant ? grant : undefined;
  const configuration = {identity, platform, rootDirectory, hostIncarnationId, isOpen,
    authorization: composeDesktopWorkspaceAuthorization({documents: platform, localIdentity: identity}), workspaces};
  const review = composeDesktopHeadlessPlanReview({...configuration, allowWorkspaceActions: true});
  const popup = composeDesktopHeadlessPlanApprovals({...configuration, allowWorkspaceActions: true,
    capturePlanReviewClients: registrations.capturePlanReviewClients});
  function plan(kind: "create" | "select") {
    const action = kind === "create" ? {kind, displayName: "Research workspace", includeSystemFoundationAssets: true,
      foundation: {packId: SYSTEM_FOUNDATION_PACK_ID, packVersion: SYSTEM_FOUNDATION_CURRENT_PACK_VERSION}} :
      {kind, targetWorkspaceId, foundation: null};
    const proposal = {hostIncarnationId, workspaceId, steps: [{operation: "workspaces.apply-action", idempotencyKey: randomUUID(), ...action}]};
    const parsed = parseHeadlessBuildPlanProposal(proposal, hostIncarnationId, capabilities);
    assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    const selection = {workspaceId, registeredClientId, fingerprint};
    const submit = {version, operation: "plan.submit", input: {...proposal, fingerprint}};
    const parsedSubmit = readHeadlessPlanReviewAgentRequest(submit, hostIncarnationId, capabilities);
    assert.ok(parsedSubmit.ok);
    const step = (approvalRevision: number): HeadlessPlanStepRequest => ({version, operation: "plan.run-step",
      input: {hostIncarnationId, workspaceId, fingerprint, step: 1, approvalRevision}});
    const caller = {isCurrent: isOpen, channel: kind === "create" ? "app-popup" as const : "authenticated-chat" as const};
    const decision = kind === "create" ? {kind: "approve", mode: "whole-plan"} as const : {kind: "approve", mode: "each-change", step: 1} as const;
    return {submit, parsedSubmit, selection, step, caller,
      status: () => review.execute({operation: "plan.status", target: {hostIncarnationId, fingerprint, workspaceId}}, grant, fresh),
      open: () => popup.open(selection, caller),
      approve: () => popup.decide(selection, {fingerprint, expectedRevision: 1, decision}, caller),
      revoke: () => popup.decide(selection, {fingerprint, expectedRevision: 2, decision: {kind: "revoke"}}, caller),
      execute: (revision = 2) => review.runStep!(step(revision), grant, fresh)};
  }
  return {configuration, registrations, paired, workspaceId, targetWorkspaceId, workspaces, selections, activations,
    plan, review, grant, fresh, popup, state};
}

test("original Desktop review and approval create one workspace and preserve active selection", async () => {
  const f = await fixture(), plan = f.plan("create");
  const disabled = composeDesktopHeadlessPlanReview(f.configuration);
  assert.deepEqual(await disabled.execute(plan.parsedSubmit.request, f.grant, f.fresh), denied);
  assert.ok((await f.review.execute(plan.parsedSubmit.request, f.grant, f.fresh)).ok);
  const pending = await plan.status();
  assert.ok(pending.ok);
  assert.equal(pending.value.status, "pending");
  const view = await plan.open();
  assert.ok(view.ok);
  assert.equal(view.snapshot.preview.version, "aisb-build-plan-preview-v26");
  assert.deepEqual((await plan.execute(1)).result, denied);
  assert.equal((await f.workspaces.listWorkspaces()).length, 2);
  assert.ok((await plan.approve()).ok);
  f.state.delivery = false;
  assert.deepEqual((await plan.execute()).result, denied);
  f.state.delivery = true;
  const committed = await plan.execute();
  const result = readHeadlessPlanStepResult(committed.result, plan.step(2).input, capabilities);
  assert.ok(result.ok && "operation" in result.value && result.value.operation === "workspaces.apply-action");
  assert.equal(result.value.kind, "committed");
  const {workspaceId, sourceWorkspaceId, kind} = result.value.reference;
  assert.equal(kind, "create");
  assert.equal(sourceWorkspaceId, f.workspaceId);
  assert.equal((await f.workspaces.readWorkspace(workspaceId))?.displayName, "Research workspace");
  const installed = await f.activations.listWorkspaceSystemPackActivations(workspaceId);
  assert.deepEqual(installed.map(value => [value.packId, value.packVersion]), [[SYSTEM_FOUNDATION_PACK_ID, SYSTEM_FOUNDATION_CURRENT_PACK_VERSION]]);
  assert.equal((await f.selections.readActiveWorkspaceSelection()).workspaceId, f.workspaceId);
  assert.equal(await committed.publishIfCurrent?.(() => true), true);
  const replay = await plan.execute();
  assert.ok(replay.result.ok && "operation" in replay.result.value && replay.result.value.operation === "workspaces.apply-action");
  assert.equal(replay.result.value.kind, "replayed");
  assert.deepEqual(replay.result.value.reference, result.value.reference);
  assert.ok((await plan.revoke()).ok);
  assert.equal(await committed.publishIfCurrent?.(() => assert.fail("Revoked approval cannot publish.")), false);
  assert.deepEqual((await plan.execute()).result, denied);
  assert.equal((await f.workspaces.listWorkspaces()).length, 3);
});

test("Desktop withholds a possibly saved Workspace result and recovers the one original effect", async () => {
  const f = await fixture(), plan = f.plan("create");
  assert.ok((await f.review.execute(plan.parsedSubmit.request, f.grant, f.fresh)).ok);
  assert.ok((await plan.approve()).ok);
  f.state.withdrawAfterWrite = true;
  const withheld = await plan.execute();
  assert.deepEqual(withheld.result, {ok: false, code: "headless.operation-unconfirmed"});
  assert.equal(withheld.workspaceActionMayHaveCommitted, true);
  assert.equal(withheld.publishIfCurrent, undefined);
  assert.equal((await f.workspaces.listWorkspaces()).length, 3);
  f.state.withdrawAfterWrite = false;
  f.state.delivery = true;
  const recovered = await plan.execute();
  assert.ok(recovered.result.ok && "operation" in recovered.result.value && recovered.result.value.operation === "workspaces.apply-action");
  assert.equal(recovered.result.value.kind, "replayed");
  assert.equal((await f.workspaces.listWorkspaces()).length, 3);
});

test("paired Desktop loopback selects the exact workspace only after chat approval", {timeout: 45000}, async () => {
  const f = await fixture(), plan = f.plan("select");
  const planReview = {...f.review};
  const connector = await startDesktopHeadlessLoopback({registrations: f.registrations,
    read: async () => ({ok: false, code: "headless.forbidden"}), planReview});
  const agent = createDesktopPinnedLoopbackAgent(connector.endpoint, connector.fingerprint);
  const post = (path: string, payload: unknown) => {
    const data = JSON.stringify(payload);
    return new Promise<{status: number; body: unknown}>((resolve, reject) => {
      const client = request(new URL(path, connector.endpoint), {method: "POST", agent, headers: {
        authorization: `Bearer ${f.paired.credential}`, "content-type": "application/json", "content-length": Buffer.byteLength(data),
      }}, response => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", data => {body += data;});
        response.on("end", () => {try {resolve({status: response.statusCode!, body: JSON.parse(body)});} catch (error) {reject(error);}});
      });
      client.on("error", reject);
      client.end(data);
    });
  };
  try {
    planReview.allowWorkspaceActions = false;
    assert.equal((await post(HEADLESS_PLAN_REVIEW_PATH, plan.submit)).status, 400);
    planReview.allowWorkspaceActions = true;
    assert.equal((await post(HEADLESS_PLAN_REVIEW_PATH, plan.submit)).status, 200);
    assert.notEqual((await post(HEADLESS_PLAN_STEP_PATH, plan.step(1))).status, 200);
    assert.equal((await f.selections.readActiveWorkspaceSelection()).workspaceId, f.workspaceId);
    assert.ok((await plan.approve()).ok);
    const original = planReview.runStep;
    assert.ok(original);
    planReview.runStep = async (...args) => {
      const outcome = await original(...args);
      if (outcome.result.ok) f.state.grant = false;
      return outcome;
    };
    const step = plan.step(2), withheld = await post(HEADLESS_PLAN_STEP_PATH, step);
    assert.deepEqual(withheld, {status: 503, body: {ok: false, code: "headless.operation-unconfirmed"}});
    assert.equal((await f.selections.readActiveWorkspaceSelection()).workspaceId, f.targetWorkspaceId);
    f.state.grant = true;
    planReview.runStep = original;
    const reply = await post(HEADLESS_PLAN_STEP_PATH, step);
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    const decoded = readHeadlessPlanStepResult(reply.body, step.input, capabilities);
    assert.ok(decoded.ok && "operation" in decoded.value && decoded.value.operation === "workspaces.apply-action");
    assert.equal(decoded.value.kind, "replayed");
    assert.deepEqual(decoded.value.reference, {kind: "select", sourceWorkspaceId: f.workspaceId, workspaceId: f.targetWorkspaceId});
    assert.equal((await f.selections.readActiveWorkspaceSelection()).workspaceId, f.targetWorkspaceId);
    assert.equal(await f.registrations.revokeClient(f.paired.registeredClientId), true);
    assert.equal((await post(HEADLESS_PLAN_STEP_PATH, step)).status, 403);
    assert.equal((await f.workspaces.listWorkspaces()).length, 2);
  } finally {agent.destroy(); await connector.close();}
});
