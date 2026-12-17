import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {once} from "node:events";
import test from "node:test";
import express from "express";

import {createManagedBrowserConsentClient} from "../../../../../apps/thin-client/src/features/workspace/api/managedBrowserConsentClient";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createLocalWorkspaceRepository, createLocalWorkspaceSelectionRepository,
  createLocalWorkspaceSystemPackActivationRepository} from "../../../../adapters/persistence/workspace";
import {registerManagedBrowserConsentRoute} from "../../../../adapters/transport/api-express/headless/registerManagedBrowserConsentRoute";
import {createHeadlessToolBroker} from "../../../../adapters/transport/headless-mcp/createHeadlessToolBroker";
import type {InAppAssistantCaller} from "../../../../application/ports/frontier-assistant";
import {SYSTEM_FOUNDATION_CURRENT_PACK_VERSION, SYSTEM_FOUNDATION_PACK_ID}
  from "../../../../application/services/asset-packs/system-packs/system-foundation-pack.constants";
import {AuthorizeWorkspaceOperationService, createOrganizationAuthorizationPolicy} from "../../../../application/services/security";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {HEADLESS_CONTRACT_VERSION as version, isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal,
  readHeadlessPlanReviewAgentRequest, readHeadlessPlanStepResult, readManagedBrowserPlanApprovalValue,
  HEADLESS_READ_OPERATIONS, MANAGED_BROWSER_DOCUMENT_HEADER, MANAGED_BROWSER_PLAN_APPROVAL_PATH,
  readUiControlWindow, sameManagedBrowserDocument,
  type HeadlessHostIncarnationId, type HeadlessPlanStepRequest} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {composeManagedAgentReads} from "../composeManagedAgentReads";
import {composeManagedFrontierAssistantForward} from "../composeManagedFrontierAssistantForward";
import {composeManagedHeadlessPlanApprovals} from "../composeManagedHeadlessPlanApprovals";
import {composeManagedHeadlessPlanReview} from "../composeManagedHeadlessPlanReview";

const capabilities = {allowLocalFileSave: false, allowWorkspaceActions: true};
const denied = {ok: false, code: "headless.forbidden"};
const browserDenied = {ok: false, code: "forbidden"};

async function fixture() {
  const host = randomUUID();
  assert.ok(isHeadlessHostIncarnationId(host));
  const hostIncarnationId: HeadlessHostIncarnationId = host;
  const organizationId = createOrganizationId("managed-workspace-fixture");
  const otherOrganization = createOrganizationId("other-workspace-fixture");
  const principalId = "fixture-operator";
  const identity = {organizationId, principalId};
  const state = {context: identity, registrationCurrent: true, documentCurrent: true, responseCurrent: true, stableReads: 0,
    withdrawAfterCommit: false, beforeStableRead: undefined as (() => Promise<void>) | undefined};
  const original = createInMemoryStructuredDocumentStore();
  const platform: StructuredDocumentStore = {...original,
    async runInOwnedTransaction(work, beforeCommit) {
      const result = await original.runInOwnedTransaction!(work, beforeCommit);
      if (state.withdrawAfterCommit && result && typeof result === "object" && "kind" in result && result.kind === "committed")
        state.responseCurrent = false;
      return result;
    },
    async publishWithStableReads(check, publish) {
      state.stableReads++;
      await state.beforeStableRead?.();
      return original.runInOwnedTransaction!(async owner => await check(owner) && publish(), () => {});
    },
  };
  const rootDirectory = "managed-workspace-action-fixture";
  const workspaceId = createWorkspaceId("current-workspace-fixture");
  const targetWorkspaceId = createWorkspaceId("other-workspace-fixture");
  const document = {hostIncarnationId, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()};
  const at = "2026-12-10T00:00:00.000Z";
  const repos = createStructuredOrganizationRepositories(platform);
  const workspaceRepo = (id: typeof organizationId) => createLocalWorkspaceRepository({rootDirectory, documents: platform.forOrganization(id)});
  const workspaces = workspaceRepo(organizationId);
  const foreign = workspaceRepo(otherOrganization);
  const selections = createLocalWorkspaceSelectionRepository({rootDirectory, documents: platform.forOrganization(organizationId)});
  const activations = createLocalWorkspaceSystemPackActivationRepository({rootDirectory, documents: platform.forOrganization(organizationId)});
  for (const id of [organizationId, otherOrganization]) {
    await repos.organizations.saveOrganization({organizationId: id, displayName: id, status: "active", createdAt: at, updatedAt: at});
    await workspaceRepo(id).saveWorkspace({workspaceId, organizationId: id, displayName: id, status: "active", createdAt: at, updatedAt: at});
  }
  await workspaces.saveWorkspace({workspaceId: targetWorkspaceId, organizationId, displayName: "Other workspace", status: "active", createdAt: at, updatedAt: at});
  const saveRole = async (role: "operator" | "member") => repos.memberships.saveMembership({
    organizationId, principalId, role, status: "active", createdAt: at, updatedAt: at,
  });
  await saveRole("operator");
  const contexts = {getCurrentOrganizationContext: () => state.context};
  const placement = createTenantPlacementConfig();
  const policy = createOrganizationAuthorizationPolicy({...repos, tenantPlacement: placement});
  const authorization = new AuthorizeWorkspaceOperationService({organizationContext: contexts, authorizer: {
    async execute(input) {
      if (!(await policy.authorize(input)).allowed) throw Error("Workspace unavailable.");
    },
  }});
  const registeredClientId = randomUUID();
  const registration = {...identity, registeredClientId, purpose: "plan-review" as const, isCurrent: () => state.registrationCurrent};
  const options = {hostIncarnationId, platform, rootDirectory, contexts, placement};
  const configured = {...options, allowWorkspaceActions: true};
  const review = composeManagedHeadlessPlanReview({...configured, workspaces, authorization});
  const approval = composeManagedHeadlessPlanApprovals({...configured, planClientId: registeredClientId});
  const responseCurrent = () => state.responseCurrent;
  const documentCurrent = () => state.documentCurrent;

  function plan(action: "create" | "other-scope" | "select" = "create") {
    const input = action === "create" ? {kind: "create", displayName: "Research workspace", includeSystemFoundationAssets: true,
      foundation: {packId: SYSTEM_FOUNDATION_PACK_ID, packVersion: SYSTEM_FOUNDATION_CURRENT_PACK_VERSION}} :
      {kind: "select", targetWorkspaceId: action === "select" ? workspaceId : targetWorkspaceId, foundation: null};
    const proposal = {hostIncarnationId, workspaceId, steps: [{operation: "workspaces.apply-action", idempotencyKey: randomUUID(), ...input}]};
    const parsed = parseHeadlessBuildPlanProposal(proposal, hostIncarnationId, capabilities);
    assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    const parsedSubmit = readHeadlessPlanReviewAgentRequest({version, operation: "plan.submit", input: {...proposal, fingerprint}},
      hostIncarnationId, capabilities);
    assert.ok(parsedSubmit.ok);
    const selection = {workspaceId, registeredClientId, fingerprint};
    const open = {operation: "open", document, selection} as const;
    const step = (approvalRevision = 2): HeadlessPlanStepRequest => ({version, operation: "plan.run-step",
      input: {hostIncarnationId, workspaceId, fingerprint, step: 1, approvalRevision, workspaceAction: true}});
    const submit = () => review(parsedSubmit.request, registration, responseCurrent);
    const status = () => review({operation: "plan.status", target: {hostIncarnationId, workspaceId, fingerprint}}, registration, responseCurrent);
    const run = (request = step(), from = registration) => review.runStep!(request, from, responseCurrent);
    const inspect = (channel: "app-popup" | "authenticated-chat" = "app-popup") =>
      approval(open, identity, documentCurrent, responseCurrent, channel);
    const choose = (viewId: string, channel: "app-popup" | "authenticated-chat" = "app-popup") =>
      approval({operation: "decide", document, decision: {selection, viewId, expectedRevision: 1,
        decision: channel === "app-popup" ? {kind: "approve", mode: "whole-plan"} : {kind: "approve", mode: "each-change", step: 1}}},
      identity, documentCurrent, responseCurrent, channel);
    async function approve(channel: "app-popup" | "authenticated-chat" = "app-popup") {
      const opened = await inspect(channel);
      assert.ok(opened.ok && typeof opened.value === "object" && "viewId" in opened.value);
      assert.deepEqual(readManagedBrowserPlanApprovalValue(open, opened.value, capabilities), opened.value);
      const decision = await choose(opened.value.viewId, channel);
      assert.ok(decision.ok);
    }
    return {proposal, selection, parsedSubmit, submit, status, step, run, inspect, choose, approve};
  }
  return {state, options, registration, workspaceId, targetWorkspaceId, otherOrganization, workspaces, foreign, selections, activations,
    authorization, saveRole, plan, identity, document, review, approval, documentCurrent, responseCurrent};
}

test("Managed requires its private configuration and one current approval before creating a workspace", async () => {
  const f = await fixture(), plan = f.plan();
  const disabled = composeManagedHeadlessPlanReview({...f.options, workspaces: f.workspaces, authorization: f.authorization});
  const {publishWithStableReads: _stable, ...withoutStableReads} = f.options.platform;
  const unsupported = composeManagedHeadlessPlanReview({...f.options, platform: withoutStableReads,
    workspaces: f.workspaces, authorization: f.authorization, allowWorkspaceActions: true});
  for (const owner of [disabled, unsupported]) {
    assert.deepEqual(await owner(plan.parsedSubmit.request, f.registration, () => true), denied);
    assert.equal(owner.runStep, undefined);
  }
  assert.ok((await plan.submit()).ok);
  assert.deepEqual((await plan.run(plan.step(1))).result, denied);
  await plan.approve();
  const {workspaceAction: _marker, ...unmarked} = plan.step().input;
  assert.deepEqual((await plan.run({...plan.step(), input: unmarked})).result, denied);
  const execution = await plan.run();
  const result = readHeadlessPlanStepResult(execution.result, plan.step().input, capabilities);
  assert.ok(result.ok && "operation" in result.value && result.value.operation === "workspaces.apply-action");
  assert.equal(result.value.kind, "committed");
  const {workspaceId} = result.value.reference;
  assert.equal((await f.workspaces.readWorkspace(workspaceId))?.displayName, "Research workspace");
  assert.equal(await f.foreign.readWorkspace(workspaceId), undefined);
  assert.equal((await f.selections.readActiveWorkspaceSelection()).workspaceId, undefined);
  const activations = await f.activations.listWorkspaceSystemPackActivations(workspaceId);
  assert.deepEqual(activations.map(activation => [activation.packId, activation.packVersion]),
    [[SYSTEM_FOUNDATION_PACK_ID, SYSTEM_FOUNDATION_CURRENT_PACK_VERSION]]);
  assert.equal(await execution.publishIfCurrent?.(() => true), true);
  assert.equal(f.state.stableReads, 1);
  assert.deepEqual((await plan.run()).result, {ok: true, value: {...result.value, kind: "replayed"}});
  assert.equal((await f.workspaces.listWorkspaces()).length, 3);
  assert.equal((await f.foreign.listWorkspaces()).length, 1);
});

test("Managed selection stays inside the active request scope and uses the original chat approval", async () => {
  const f = await fixture(), other = f.plan("other-scope"), selected = f.plan("select");
  assert.deepEqual(await other.submit(), denied);
  assert.deepEqual(await other.inspect(), browserDenied);
  assert.ok((await selected.submit()).ok);
  await selected.approve("authenticated-chat");
  assert.deepEqual((await selected.run(selected.step(), {...f.registration, registeredClientId: randomUUID()})).result, denied);
  const outcome = await selected.run(), result = readHeadlessPlanStepResult(outcome.result, selected.step().input, capabilities);
  assert.ok(result.ok && "operation" in result.value && result.value.operation === "workspaces.apply-action");
  assert.deepEqual(result.value.reference, {kind: "select", workspaceId: f.workspaceId, sourceWorkspaceId: f.workspaceId});
  assert.equal((await f.selections.readActiveWorkspaceSelection()).workspaceId, f.workspaceId);
});

test("crossed scopes, stale approval views and withdrawn Workspace write authority cannot apply or publish a result", async () => {
  const f = await fixture(), plan = f.plan();
  assert.ok((await plan.submit()).ok);
  const opened = await plan.inspect();
  assert.ok(opened.ok && typeof opened.value === "object" && "viewId" in opened.value);
  const {viewId} = opened.value;
  assert.deepEqual(await plan.choose(viewId, "authenticated-chat"), browserDenied);
  f.state.documentCurrent = false;
  assert.deepEqual(await plan.choose(viewId), browserDenied);
  f.state.documentCurrent = true;
  await plan.approve();
  f.state.context = {...f.state.context, organizationId: f.otherOrganization};
  assert.deepEqual((await plan.run()).result, denied);
  f.state.context = {organizationId: f.registration.organizationId, principalId: f.registration.principalId};
  f.state.registrationCurrent = false;
  assert.deepEqual((await plan.run()).result, denied);
  f.state.registrationCurrent = true;
  await f.saveRole("member");
  assert.deepEqual(await plan.status(), denied);
  assert.deepEqual((await plan.run()).result, denied);
  assert.equal((await f.workspaces.listWorkspaces()).length, 2);
  await f.saveRole("operator");
  const saved = await plan.run();
  assert.ok(saved.result.ok);
  f.state.beforeStableRead = () => f.saveRole("member");
  assert.equal(await saved.publishIfCurrent?.(() => assert.fail("Withdrawn Workspace rights cannot publish.")), false);
  assert.deepEqual((await plan.run()).result, denied);
  assert.equal((await f.workspaces.listWorkspaces()).length, 3);
});

test("loss of response authority after Managed commit withholds the reference and permits an exact retry", async () => {
  const f = await fixture(), plan = f.plan();
  assert.ok((await plan.submit()).ok);
  await plan.approve();
  f.state.withdrawAfterCommit = true;
  assert.deepEqual(await plan.run(), {result: {ok: false, code: "headless.operation-unconfirmed"}, workspaceActionMayHaveCommitted: true});
  assert.equal((await f.workspaces.listWorkspaces()).length, 3);
  f.state.withdrawAfterCommit = false;
  f.state.responseCurrent = true;
  const retry = await plan.run();
  assert.ok(retry.result.ok && retry.result.value.kind === "replayed");
  assert.equal(await retry.publishIfCurrent?.(() => true), true);
  assert.equal((await f.workspaces.listWorkspaces()).length, 3);
});

test("Managed app tools use the original browser approval before a save or replay", {timeout: 20000}, async t => {
  const f = await fixture(), plan = f.plan(), {hostIncarnationId} = f.options;
  const {workspaceId, document, state, identity} = f;
  const caller: InAppAssistantCaller = {...identity, hostIncarnationId, workspaceId, key: {},
    registeredClientId: f.registration.registeredClientId, isCurrent: f.documentCurrent, async authorize() {return true;}};
  const readOptions = {...f.options, workspaces: f.workspaces, authorization: f.authorization,
    systems: {read: {async execute() {assert.fail();}}, listTemplates: {async execute() {assert.fail();}}}};
  const request = {version, operation: "plan.capabilities", input: {hostIncarnationId, workspaceId, includeWorkspaceActions: true}} as const;
  const unconfigured = await composeManagedAgentReads(readOptions)(request, f.registration, f.responseCurrent);
  assert.ok(unconfigured.ok && unconfigured.operation === "plan.capabilities");
  assert.equal(unconfigured.value.workspaceActions, undefined);
  const read = composeManagedAgentReads({...readOptions, allowWorkspaceActions: true});
  const handlers = {hostIncarnationId, read, author: async () => assert.fail("Use approved Workspace execution."), planReview: f.review};
  const forward = composeManagedFrontierAssistantForward({getHandlers: () => handlers, isCurrent: f.responseCurrent, async resolveGrant(actual) {
    if (actual !== caller) return;
    return {...identity, registeredClientId: caller.registeredClientId, workspaceIds: [workspaceId],
      operations: HEADLESS_READ_OPERATIONS, planReview: true, isCurrent: caller.isCurrent};
  }});
  assert.ok(forward);
  const broker = createHeadlessToolBroker({managed: true, enablePlanReview: true, enableManagedWorkspaceActions: true,
    forward: (request, signal) => forward(caller, request, signal)});
  const signal = new AbortController().signal;
  async function call(name: string, input: unknown) {
    const response = await broker.call({name, argumentsJson: JSON.stringify(input)}, {signal, isCurrent: f.documentCurrent});
    assert.equal(response.kind, "reply");
    return JSON.parse(response.resultJson);
  }

  const otherScope = await call("aisb_preview_build_plan", f.plan("other-scope").proposal);
  assert.deepEqual(otherScope, {...denied, message: "Select the destination in Workspaces and reopen the assistant."});
  const preview = await call("aisb_preview_build_plan", plan.proposal);
  assert.equal(preview.value.version, "aisb-build-plan-preview-v26");
  const staged = await call("aisb_request_build_plan_approval", {...plan.proposal, fingerprint: plan.selection.fingerprint});
  assert.equal(staged.value.status, "pending");
  assert.deepEqual(await call("aisb_run_approved_build_step", plan.step(1).input), denied);
  assert.equal((await f.workspaces.listWorkspaces()).length, 2);

  const app = express(), origin = "https://workspace-browser.invalid", proof = "a".repeat(43);
  let stablePublisher = true;
  const retire = registerManagedBrowserConsentRoute(app, origin, () => ({hostIncarnationId, identify: () => identity,
    isCurrent: f.responseCurrent, async register() {}, async observe() {return {status: "unavailable"};},
    async consent() {return undefined;}, async revoke() {return false;}, disconnect() {return true;},
    async planApproval(actual, input, current, channel) {
      const browserDocument = readUiControlWindow(actual.target);
      if (actual.proof !== proof || !browserDocument || !sameManagedBrowserDocument(browserDocument, document)) return;
      const result = await f.approval(input, identity, f.documentCurrent, current, channel);
      if (!result.ok || !result.canPublish) return;
      return {value: result.value, canPublish: result.canPublish, ...(stablePublisher && result.publishIfCurrent
        ? {publishIfCurrent: result.publishIfCurrent} : {})};
    },
  }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    retire();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  const transport: typeof fetch = (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set("origin", origin);
    headers.set("sec-fetch-site", "same-origin");
    return fetch(base + String(input), {...init, headers});
  };
  const client = createManagedBrowserConsentClient(identity.organizationId, transport), tab = {target: document, proof};
  stablePublisher = false;
  const rejected = await transport(MANAGED_BROWSER_PLAN_APPROVAL_PATH, {method: "POST", headers: {"content-type": "application/json",
    [MANAGED_BROWSER_DOCUMENT_HEADER]: proof}, body: JSON.stringify({operation: "open", document, selection: plan.selection})});
  assert.equal(rejected.status, 503);
  stablePublisher = true;
  const view = await client.openPlanApproval(tab, plan.selection, signal, false);
  assert.ok(view);
  assert.equal(view.preview.steps[0]?.operation, "workspaces.apply-action");
  assert.equal(await client.openPlanApproval({...tab, target: {...document, windowId: randomUUID()}}, plan.selection, signal, false), undefined);
  const decision = {selection: plan.selection, viewId: view.viewId, expectedRevision: view.state.revision,
    decision: {kind: "approve", mode: "whole-plan"}} as const;
  assert.equal(await client.decidePlanApproval(tab, decision, view.state, signal, true), undefined);
  const approval = await client.decidePlanApproval(tab, decision, view.state, signal, false);
  assert.equal(approval?.status, "approved");
  const saved = await call("aisb_run_approved_build_step", plan.step().input);
  const result = readHeadlessPlanStepResult(saved, plan.step().input, capabilities);
  assert.ok(result.ok && "operation" in result.value && result.value.operation === "workspaces.apply-action");
  assert.equal(result.value.kind, "committed");
  assert.equal((await f.workspaces.readWorkspace(result.value.reference.workspaceId))?.displayName, "Research workspace");
  assert.deepEqual(await call("aisb_run_approved_build_step", plan.step().input), {ok: true, value: {...result.value, kind: "replayed"}});
  state.documentCurrent = false;
  assert.equal(await client.openPlanApproval(tab, plan.selection, signal, false), undefined);
  assert.deepEqual(await forward(caller, plan.step(), signal), denied);
  assert.equal((await f.workspaces.listWorkspaces()).length, 3);
});
