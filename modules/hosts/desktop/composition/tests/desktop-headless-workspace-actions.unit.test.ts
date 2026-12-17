import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {request} from "node:https";
import {resolve} from "node:path";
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
import {readHeadlessWorkspacePlanCapability} from "../../../../contracts/headless/headless-read-result";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {InAppAssistantCaller} from "../../../../application/ports/frontier-assistant";
import {composeInAppHeadlessForward} from "../../../shared/composition/composeInAppHeadlessForward";
import {composeDesktopHeadlessPlanApprovals} from "../composeDesktopHeadlessPlanApprovals";
import {composeDesktopHeadlessPlanReview} from "../composeDesktopHeadlessPlanReview";
import {composeDesktopHeadlessReads} from "../composeDesktopHeadlessReads";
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
    operations: ["host.describe", "plan.capabilities"] as const, planReview: true as const, isCurrent: () => state.open && state.grant,
    isReadCurrent: () => state.delivery, isOperationCurrent: () => state.delivery};
  const fresh = async () => state.grant ? grant : undefined;
  const configuration = {identity, platform, rootDirectory, hostIncarnationId, isOpen,
    authorization: composeDesktopWorkspaceAuthorization({documents: platform, localIdentity: identity}), workspaces};
  const review = composeDesktopHeadlessPlanReview({...configuration, allowWorkspaceActions: true});
  const read = composeDesktopHeadlessReads({...configuration, workspaceRepository: workspaces, allowWorkspaceActions: true,
    getUseCases: () => assert.fail("Workspace capability discovery must use only the original Workspace owner.")});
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
      input: {hostIncarnationId, workspaceId, fingerprint, step: 1, approvalRevision, workspaceAction: true}});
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
    plan, review, read, grant, fresh, popup, state};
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

test("official Desktop assistant tools preview, approve, run and recover the original Workspace action", {timeout: 45000}, async () => {
  const {Client} = await import("@modelcontextprotocol/client");
  const {StdioClientTransport} = await import("@modelcontextprotocol/client/stdio");
  const f = await fixture(), plan = f.plan("create");
  const connector = await startDesktopHeadlessLoopback({registrations: f.registrations, read: f.read, planReview: f.review});
  const client = new Client({name: "fixture-workspace-tools", version: "1.0.0"});
  const transport = new StdioClientTransport({command: process.execPath, cwd: process.cwd(), stderr: "ignore",
    args: ["--import", "tsx", resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")],
    env: {TSX_DISABLE_CACHE: "1", AISB_HEADLESS_MODE: "desktop", AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", AISB_HEADLESS_ENABLE_WORKSPACE_ACTIONS: "1",
      AISB_HEADLESS_ENDPOINT: connector.endpoint, AISB_HEADLESS_FINGERPRINT: connector.fingerprint, AISB_HEADLESS_CREDENTIAL: f.paired.credential},
  });
  async function call(name: string, args: Record<string, unknown>) {
    const response = await client.callTool({name, arguments: args});
    assert.ok(Array.isArray(response.content) && response.content.length === 1);
    const row = response.content[0];
    assert.ok(row.type === "text" && typeof row.text === "string");
    return JSON.parse(row.text) as {ok: boolean; code?: string; value?: Record<string, unknown>};
  }
  try {
    await client.connect(transport, {timeout: 10000});
    assert.ok((await client.listTools()).tools.length <= 34);
    const {steps, fingerprint, ...scope} = plan.submit.input;
    const legacy = await call("aisb_plan_capabilities", scope);
    assert.ok(legacy.ok && legacy.value);
    assert.equal(legacy.value.workspaceActions, undefined);
    const supported = await call("aisb_plan_capabilities", {...scope, includeWorkspaceActions: true});
    assert.ok(supported.ok, JSON.stringify(supported));
    assert.deepEqual(supported.value?.workspaceActions, {foundation: {
      packId: SYSTEM_FOUNDATION_PACK_ID, packVersion: SYSTEM_FOUNDATION_CURRENT_PACK_VERSION,
    }});
    const preview = await call("aisb_preview_build_plan", {...scope, steps});
    assert.ok(preview.ok, JSON.stringify(preview));
    assert.equal(preview.value?.fingerprint, fingerprint);
    const submitted = await call("aisb_request_build_plan_approval", {...scope, steps, fingerprint});
    assert.ok(submitted.ok, JSON.stringify(submitted));
    assert.equal(submitted.value?.status, "pending");
    const premature = await call("aisb_run_approved_build_step", {...plan.step(1).input});
    assert.equal(premature.ok, false);
    assert.equal((await f.workspaces.listWorkspaces()).length, 2);
    assert.ok((await plan.open()).ok);
    assert.ok((await plan.approve()).ok);
    const approved = await call("aisb_build_plan_approval_status", {...scope, fingerprint});
    assert.equal(approved.value?.status, "approved");
    const request = plan.step(2).input;
    const {workspaceAction: _marker, ...ordinaryStep} = request;
    const unmarked = await call("aisb_run_approved_build_step", ordinaryStep);
    assert.equal(unmarked.ok, false);
    assert.equal((await f.workspaces.listWorkspaces()).length, 2);
    const execution = readHeadlessPlanStepResult(await call("aisb_run_approved_build_step", {...request}), request, capabilities);
    const replay = readHeadlessPlanStepResult(await call("aisb_run_approved_build_step", {...request}), request, capabilities);
    assert.ok(execution.ok && replay.ok && "operation" in execution.value && execution.value.operation === "workspaces.apply-action");
    assert.equal(execution.value.kind, "committed");
    assert.deepEqual(replay.value, {...execution.value, kind: "replayed"});
    assert.equal((await f.workspaces.readWorkspace(execution.value.reference.workspaceId))?.displayName, "Research workspace");
    assert.equal((await f.selections.readActiveWorkspaceSelection()).workspaceId, f.workspaceId);
  } finally {
    await client.close();
    await connector.close();
  }
});

test("in-app Workspace execution withholds a possibly saved result from a retired assistant request", async () => {
  const f = await fixture(), plan = f.plan("select"), {hostIncarnationId, identity} = f.configuration;
  const caller: InAppAssistantCaller = {key: {}, hostIncarnationId, organizationId: identity.organizationId,
    principalId: identity.principalId, registeredClientId: f.grant.registeredClientId, workspaceId: f.workspaceId,
    isCurrent: () => f.state.delivery && f.grant.isCurrent(), async authorize() {assert.fail("Use the original scoped grant.");}};
  const app = composeInAppHeadlessForward({read: f.read,
    planReview: {...f.review, allowModelImageGeneration: true, allowModelImageImport: true},
    imageActions: {hostIncarnationId, async run() {assert.fail("An explicit Workspace step must use the Workspace owner.");}},
    async resolveGrant(actual) {
    assert.equal(actual, caller);
    return f.fresh();
  }});
  const signal = new AbortController().signal;
  const discovery = await app(caller, {version, operation: "plan.capabilities", input: {
    hostIncarnationId, workspaceId: f.workspaceId, includeWorkspaceActions: true,
  }}, signal);
  assert.equal(readHeadlessWorkspacePlanCapability(discovery, f.workspaceId)?.packId, SYSTEM_FOUNDATION_PACK_ID);
  assert.ok((await app(caller, {...plan.parsedSubmit.request, version}, signal)).ok);
  assert.ok((await plan.approve()).ok);
  f.state.withdrawAfterWrite = true;
  const step = plan.step(2);
  assert.deepEqual(await app(caller, step, signal), {ok: false, code: "headless.operation-unconfirmed"});
  assert.equal((await f.selections.readActiveWorkspaceSelection()).workspaceId, f.targetWorkspaceId);
  f.state.withdrawAfterWrite = false;
  f.state.delivery = true;
  const replay = readHeadlessPlanStepResult(await app(caller, step, new AbortController().signal), step.input, capabilities);
  assert.ok(replay.ok && "operation" in replay.value && replay.value.operation === "workspaces.apply-action");
  assert.equal(replay.value.kind, "replayed");
  assert.equal(replay.value.reference.workspaceId, f.targetWorkspaceId);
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
    const marked = plan.step(2);
    const {workspaceAction: _intent, ...ordinaryStep} = marked.input;
    assert.equal((await post(HEADLESS_PLAN_STEP_PATH, {...marked, input: ordinaryStep})).status, 403);
    planReview.allowWorkspaceActions = false;
    assert.equal((await post(HEADLESS_PLAN_STEP_PATH, marked)).status, 400);
    assert.equal((await f.selections.readActiveWorkspaceSelection()).workspaceId, f.workspaceId);
    planReview.allowWorkspaceActions = true;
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
