import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {once} from "node:events";
import test from "node:test";
import express from "express";

import {HEADLESS_CONTRACT_VERSION as version, isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal,
  type HeadlessPlanStepResult} from "../../../../../contracts/headless";
import {readHeadlessWorkspaceFoundationReference} from "../../../../../contracts/headless/headless-workspace-action";
import {createOrganizationId} from "../../../../../contracts/organization";
import {createWorkspaceId} from "../../../../../contracts/workspace";
import {createExpressSecurityMiddleware} from "../../security/createExpressSecurityMiddleware";
import {MANAGED_HEADLESS_AGENT_PATHS as paths} from "../../security/apiRouteSecurityPolicy";
import {registerManagedHeadlessAgentRoutes, type ManagedAgentRouteHandlers} from "../registerManagedHeadlessAgentRoutes";

test("Managed Workspace routes keep the original opt-in, active plan authority and exact stable publication", {timeout: 20000}, async t => {
  const hostIncarnationId = randomUUID();
  assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
  const organizationId = createOrganizationId("workspace-route-org");
  const workspaceId = createWorkspaceId("workspace-route-active"), created = createWorkspaceId("workspace-created");
  const target = {hostIncarnationId, workspaceId};
  const foundation = readHeadlessWorkspaceFoundationReference({packId: "system.foundation", packVersion: "3.0.0"});
  assert.ok(foundation);
  const input = {...target, steps: [{operation: "workspaces.apply-action", kind: "create", displayName: "Workspace fixture",
    includeSystemFoundationAssets: true, foundation, idempotencyKey: randomUUID()}]};
  const parsed = parseHeadlessBuildPlanProposal(input, hostIncarnationId, {allowLocalFileSave: false, allowWorkspaceActions: true});
  assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
  const proposal = {version, operation: "plan.submit", input: {...input, fingerprint}};
  const stepInput = {...target, fingerprint, approvalRevision: 2, step: 1, workspaceAction: true};
  const step = {version, operation: "plan.run-step", input: stepInput};
  const capability = {version, operation: "plan.capabilities", input: {...target, includeWorkspaceActions: true}};
  const state = {live: true, staged: false, effects: 0, stepCalls: 0, publish: true, loseAfterSave: false, denyPublication: false};
  const agent = {purpose: "plan-review"};
  const denied = {ok: false, code: "headless.forbidden"} as const;
  const handlers: ManagedAgentRouteHandlers<typeof agent> = {
    hostIncarnationId,
    allowWorkspaceActions: false,
    allowModelImageGeneration: true,
    imageActions: {
      async execute() {assert.fail("This request has no image operation.");},
      async runStep(request) {
        assert.equal(request.input.workspaceAction, undefined);
        return undefined;
      },
    },
    identify({auth, organization, organizationHeader}) {
      return auth?.oidcAccessTokenClientId === "test-plan-client" && organization?.organizationId === organizationId &&
        organizationHeader === organizationId ? agent : undefined;
    },
    isCurrent: active => active === agent && state.live,
    async read(request) {
      assert.equal(request.operation, "plan.capabilities");
      assert.equal(request.input.workspaceId, workspaceId);
      return {ok: true, operation: request.operation, value: {workspaceId, actions: [], approval: "required", workspaceActions: {foundation}}};
    },
    async author() {assert.fail("Workspace plans must use the original plan route.");},
    async planReview(request) {
      assert.equal(request.operation, "plan.submit");
      assert.equal(request.target.fingerprint, fingerprint);
      assert.deepEqual(request.proposal.requests, parsed.requests);
      state.staged = true;
      return {ok: true, value: {fingerprint, revision: 1, stepCount: 1, approvedSteps: 0, expiresAt: Date.now() + 60000, status: "pending"}};
    },
    async planStep(request) {
      if (request.input.workspaceAction !== true) return {result: denied};
      state.stepCalls++;
      if (!state.staged || request.input.workspaceId !== workspaceId || request.input.approvalRevision !== 2 || request.input.fingerprint !== fingerprint)
        return {result: denied};
      const kind = state.effects > 0 ? "replayed" : "committed";
      if (kind === "committed") state.effects++;
      const result: HeadlessPlanStepResult = {ok: true, value: {kind, operation: "workspaces.apply-action", fingerprint,
        approvalRevision: 2, step: 1, expiresAt: Date.now() + 60000, reference: {kind: "create", sourceWorkspaceId: workspaceId, workspaceId: created}}};
      if (state.loseAfterSave) {
        state.live = false;
        return {result: {ok: false, code: "headless.operation-unconfirmed"}, workspaceActionMayHaveCommitted: true};
      }
      return {result, ...(state.publish ? {async publishIfCurrent(send: () => boolean) {return !state.denyPublication && send();}} : {})};
    },
  };
  const app = express();
  app.enable("case sensitive routing");
  app.use(createExpressSecurityMiddleware({mode: "oidc-bearer", authRequired: true, httpsRequired: false,
    async verifyToken({token}) {return {authenticated: true, authMethod: "oidc-bearer", oidcAccessTokenClientId: token,
      principal: {kind: "user", principalId: "workspace-route-operator", roles: [], scopes: []}};},
  }));
  const retire = registerManagedHeadlessAgentRoutes(app, () => handlers);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    retire();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  async function post(route: string, body: unknown, client = "test-plan-client", organization = organizationId) {
    const response = await fetch(origin + route, {method: "POST",
      headers: {authorization: `Bearer ${client}`, "content-type": "application/json", "x-organization-id": organization}, body: JSON.stringify(body)});
    assert.equal(response.headers.get("cache-control"), "no-store");
    return {status: response.status, body: await response.json()};
  }
  assert.equal((await post(paths["plan-review"], proposal)).status, 400);
  assert.equal((await post(paths["plan-step"], step)).status, 400);
  const legacy = await post(paths.read, capability);
  assert.deepEqual(legacy.body, {ok: true, operation: "plan.capabilities", value: {workspaceId, actions: [], approval: "required"}});
  assert.equal(state.stepCalls, 0);
  Object.assign(handlers, {allowWorkspaceActions: true});
  assert.equal((await post(paths["plan-review"], proposal, "test-browser-client")).status, 403);
  assert.equal((await post(paths["plan-review"], proposal, "test-plan-client", createOrganizationId("other-tenant"))).status, 403);
  const discovered = await post(paths.read, capability);
  assert.equal(discovered.status, 200);
  assert.deepEqual(discovered.body.value.workspaceActions, {foundation});
  assert.equal((await post(paths.read, {...capability, input: target})).body.value.workspaceActions, undefined);
  assert.equal((await post(paths["plan-review"], proposal)).status, 200);
  assert.equal((await post(paths["plan-step"], {...step, input: {...stepInput, approvalRevision: 1}})).status, 403);
  const {workspaceAction: _marker, ...unmarked} = stepInput;
  assert.equal((await post(paths["plan-step"], {...step, input: unmarked})).status, 403);
  assert.equal(state.effects, 0);

  state.loseAfterSave = true;
  const uncertain = await post(paths["plan-step"], step);
  assert.deepEqual(uncertain, {status: 503, body: {ok: false, code: "headless.operation-unconfirmed"}});
  state.loseAfterSave = false;
  state.live = true;
  state.publish = false;
  assert.deepEqual(await post(paths["plan-step"], step), uncertain);
  state.publish = true;
  state.denyPublication = true;
  assert.deepEqual(await post(paths["plan-step"], step), uncertain);
  state.denyPublication = false;
  const recovered = await post(paths["plan-step"], step);
  assert.equal(recovered.status, 200);
  assert.equal(recovered.body.value.kind, "replayed");
  assert.deepEqual(recovered.body.value.reference, {kind: "create", sourceWorkspaceId: workspaceId, workspaceId: created});
  assert.equal(state.effects, 1);
});
