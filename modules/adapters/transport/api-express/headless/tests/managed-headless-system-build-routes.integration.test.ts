import {composeManagedAgentReads} from "../../../../../hosts/server/composition/composeManagedAgentReads";
import {publicSystemBuildFixture} from "../../../../../hosts/shared/composition/tests/headless-system-build-public.fixture";
import assert from "node:assert/strict";
import {once} from "node:events";
import test from "node:test";
import express from "express";
import {createWorkspaceId} from "../../../../../contracts/workspace";
import {createOrganizationId} from "../../../../../contracts/organization";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessHostIncarnationId} from "../../../../../contracts/headless";
import {setExpressAuthContext} from "../../security/expressAuthContext";
import {setExpressOrganizationContext} from "../../security/expressOrganizationContext";
import {MANAGED_HEADLESS_AGENT_PATHS} from "../../security/apiRouteSecurityPolicy";
import {registerManagedHeadlessAgentRoutes, type ManagedAgentRouteHandlers} from "../registerManagedHeadlessAgentRoutes";

const hostIncarnationId = "d4a0b57c-6cf9-4f82-8b8a-e0e7b3b4e10a" as HeadlessHostIncarnationId;
const organizationId = createOrganizationId("organization.build-plan"), workspaceId = createWorkspaceId("workspace.build-plan");
const principalId = "principal.build-plan", clientId = "338f8450-d7a0-45cc-89bd-8e97889b6a55", at = "2026-12-02T16:00:00.000Z";
const target = {hostIncarnationId, workspaceId}, systemId = "system.build-plan", revisionId = "system.build-plan.r1";
const change = {systemId, baseRecordRevision: 1, baseRevisionId: revisionId, idempotencyKey: "aa3f9e7b-10c6-4699-95b3-ef04d6e19801"};
const query = {version, operation: "systems.prepare-build" as const, input: {...target, ...change}};
function value() {return {workspaceId, effects: "none" as const, approval: "required" as const, executionReadiness: "not-checked" as const,
  profile: {id: "local-desktop", label: "This computer", deploymentProfile: "local-desktop" as const},
  proposal: {request: {version, operation: "systems.request-build" as const, input: {...query.input, profileDigest: "a".repeat(64), preparationDigest: "b".repeat(64), resources: []}}, sourceFingerprint: "sha256:" + "b".repeat(64)},
  requiredScopes: ["workspace:read", "asset:read", "asset:write", "artifact:read", "artifact:write"] as const,
  summary: {instanceCount: 4, bindingCount: 0, resourceCount: 0, revisionNumber: 1}};}
async function fixture() {
  const app = express(), agent = {}, state = {live: true, planning: true, calls: 0, onRead: (() => {}) as (request: unknown) => void,
    reply: {ok: true, operation: query.operation, value: value()} as unknown};
  // Synthetic authenticated middleware contexts; the original route owns
  // admission, framing, target correlation, finite errors and retirement.
  app.use((req, _res, next) => {
    if (req.headers.authorization === "Bearer synthetic-build") {
      setExpressAuthContext(req, {authenticated: true, authMethod: "bearer-token", principal: {principalId, kind: "service", roles: [], scopes: ["workspace:read", "asset:read", "asset:write"]}});
      setExpressOrganizationContext(req, {organizationId, principalId});
    }
    next();
  });
  const handlers: ManagedAgentRouteHandlers<typeof agent> = {hostIncarnationId,
    identify: ({auth, organization, organizationHeader}) => auth?.authenticated && auth.principal.principalId === principalId && organization?.organizationId === organizationId && organizationHeader === organizationId ? agent : undefined,
    isCurrent: () => state.live, author: async () => ({ok: false, code: "headless.forbidden"}),
    planReview: async () => ({ok: false, code: "headless.forbidden"}),
    async read(request) {state.calls++; state.onRead(request); return state.reply as never;}};
  const retire = registerManagedHeadlessAgentRoutes(app, () => state.planning ? handlers : {...handlers, planReview: undefined});
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); const address = server.address(); assert.ok(address && typeof address !== "string");
  const call = (body: unknown = query, authenticated = true, organization = organizationId as string) => fetch(`http://127.0.0.1:${address.port}${MANAGED_HEADLESS_AGENT_PATHS.read}`,
    {method: "POST", headers: {"content-type": "application/json", "x-organization-id": organization, ...(authenticated ? {authorization: "Bearer synthetic-build"} : {})}, body: JSON.stringify(body)});
  return {state, handlers, call, close: async () => {retire(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()));}};
}
test("original authenticated Managed route admits only configured build preparation", async () => {
  const f = await fixture();
  try {
    const response = await f.call(); assert.equal(response.status, 200); assert.deepEqual(await response.json(), {ok: true, operation: query.operation, value: value()});
    for (const response of [await f.call(query, false), await f.call(query, true, "organization.foreign")]) assert.equal(response.status, 403);
    const calls = f.state.calls; f.state.planning = false; const absent = await f.call(); assert.equal(absent.status, 400); assert.equal(f.state.calls, calls);
    f.state.planning = true;
    const invalid = await f.call({...query, input: {...query.input, approved: true}}); assert.equal(invalid.status, 400); assert.equal(f.state.calls, calls);
  } finally {await f.close();}
});
test("Managed transport preserves its own target and redacts mixed, foreign and active replies", async () => {
  const f = await fixture(); let getters = 0;
  try {
    f.state.onRead = raw => {Object.assign((raw as typeof query).input, {systemId: "system.foreign"});};
    f.state.reply = {ok: true, operation: query.operation, value: {...value(), proposal: {...value().proposal, request: {...value().proposal.request, input: {...value().proposal.request.input, systemId: "system.foreign"}}}}};
    let response = await f.call(); assert.equal(response.status, 503); assert.deepEqual(await response.json(), {ok: false, code: "headless.unavailable"}); f.state.onRead = () => {};
    for (const reply of [{ok: true, operation: query.operation, value: {...value(), privatePath: "PRIVATE"}},
      {ok: true, operation: "systems.read", value: value()}, {ok: false, code: "headless.forbidden", message: "PRIVATE"},
      new Proxy({}, {getPrototypeOf() {getters++; return null;}}), Object.defineProperty({}, "ok", {enumerable: true, get() {getters++; return true;}})]) {
      f.state.reply = reply; response = await f.call(); assert.equal(response.status, 503); assert.deepEqual(await response.json(), {ok: false, code: "headless.unavailable"});
    }
    assert.equal(getters, 0);
    f.state.reply = {ok: false, code: "headless.stale"}; response = await f.call(); assert.equal(response.status, 409); assert.deepEqual(await response.json(), f.state.reply);
  } finally {await f.close();}
});
test("Managed build replies and discovery stop at current authority loss", async () => {
  const f = await fixture();
  try {
    f.state.reply = {ok: true, operation: "host.describe", value: {version, hostIncarnationId, workspaces: [], operations: ["host.describe", query.operation]}};
    let response = await f.call({version, operation: "host.describe", input: {}}), result = await response.json() as {value: {operations: string[]}};
    assert.equal(response.status, 200); assert.ok(result.value.operations.includes(query.operation));
    f.state.planning = false; response = await f.call({version, operation: "host.describe", input: {}}); result = await response.json() as typeof result;
    assert.equal(result.value.operations.includes(query.operation), false);
    f.state.planning = true; f.state.reply = {ok: true, operation: query.operation, value: value()}; f.state.onRead = () => {f.state.live = false;};
    response = await f.call(); assert.equal(response.status, 403); assert.deepEqual(await response.json(), {ok: false, code: "headless.forbidden"});
  } finally {await f.close();}
});

for (const cancelBuild of [false, true])
test(`authenticated Managed routes start only the original approved build and ${cancelBuild ? "cancel it" : "expose its actual lifecycle status"}`, {timeout: 90_000}, async t => {
  const f = await publicSystemBuildFixture(t, "Managed", "SQLite"), app = express(), state = {enabled: true};
  f.state.pauseArtifacts = cancelBuild;
  app.use((req, _res, next) => {
    if (req.headers.authorization === "Bearer synthetic-build") {
      setExpressAuthContext(req, {authenticated: true, authMethod: "bearer-token", principal: {principalId: f.identity.principalId,
        kind: "service", roles: [], scopes: ["workspace:read", "asset:read", "asset:write", "artifact:read", "artifact:write"]}});
      setExpressOrganizationContext(req, f.identity);
    }
    next();
  });
  const read = composeManagedAgentReads({hostIncarnationId: f.host, contexts: f.contexts, workspaces: f.workspaces,
    authorization: f.authorization, systems: {} as never, getSystemBuildPreparation: f.getInputs, getSystemLifecycleInputs: f.getLifecycleInputs});
  const handlers: ManagedAgentRouteHandlers<typeof f.registration> = {hostIncarnationId: f.host,
    identify: ({auth, organization, organizationHeader}) => auth?.authenticated && organization?.organizationId === f.identity.organizationId &&
      organizationHeader === f.identity.organizationId ? f.registration : undefined,
    isCurrent: f.current, allowSystemBuilds: true, read, author: async () => ({ok: false, code: "headless.forbidden"}),
    planReview: f.managed, cancelSystemBuild: (request, agent, current) => f.managed.cancelSystemBuild!(request, agent, current),
    planStep: async (request, agent, current) => f.managed.runStep!(request, agent, current)};
  const retire = registerManagedHeadlessAgentRoutes(app, () => ({...handlers, allowSystemBuilds: state.enabled}));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); const address = server.address(); assert.ok(address && typeof address !== "string");
  const call = (kind: "plan-review" | "plan-step" | "read", body: unknown, auth = true, organization = f.identity.organizationId as string) =>
    fetch(`http://127.0.0.1:${address.port}${MANAGED_HEADLESS_AGENT_PATHS[kind]}`, {method: "POST", headers: {"content-type": "application/json",
      "x-organization-id": organization, ...(auth ? {authorization: "Bearer synthetic-build"} : {})}, body: JSON.stringify(body)});
  const submit = {version, operation: "plan.submit", input: {...f.proposal, fingerprint: f.fingerprint}};
  const step = (approvalRevision: number) => ({version, operation: "plan.run-step", input: {hostIncarnationId: f.host,
    workspaceId: f.scope.workspaceId, fingerprint: f.fingerprint, approvalRevision, step: 1}});
  try {
    for (const response of [await call("plan-review", submit, false), await call("plan-review", submit, true, "organization.foreign")]) assert.equal(response.status, 403);
    state.enabled = false; assert.equal((await call("plan-review", submit)).status, 400); state.enabled = true;
    let response = await call("plan-review", submit); assert.equal(response.status, 200); const pending = await response.json() as {value: {revision: number}};
    assert.notEqual((await call("plan-step", step(pending.value.revision))).status, 200);
    assert.equal(f.publicState.factories, 0); assert.equal(f.state.writes, 0);
    assert.ok((await f.decide({kind: "approve", mode: "each-change", step: 1}, "authenticated-chat")).ok);
    const approved = await f.status(); assert.ok(approved.ok);
    response = await call("plan-step", step(approved.value.revision)); assert.equal(response.status, 200);
    const started = await response.json() as {value: {kind: string; reference: {buildId: string}}}; assert.equal(started.value.kind, "started");
    if (cancelBuild) {
      await f.artifactReached;
      const cancel = {version, operation: "systems.cancel-build", input: {...step(approved.value.revision).input, buildId: started.value.reference.buildId}};
      for (const denied of [await call("plan-step", cancel, false), await call("plan-step", cancel, true, "organization.foreign")]) assert.equal(denied.status, 403);
      state.enabled = false; assert.equal((await call("plan-step", cancel)).status, 400); state.enabled = true;
      assert.ok((await f.decide({kind: "revoke"}, "app-popup")).ok);
      response = await call("plan-step", cancel); assert.equal(response.status, 200);
      const cancelled = await response.json() as {value: {state: string; cancellationAccepted: boolean}};
      assert.equal(cancelled.value.state, "cancelled"); assert.equal(cancelled.value.cancellationAccepted, true);
      response = await call("plan-step", cancel); assert.equal(response.status, 200); assert.deepEqual(await response.json(), cancelled);
      f.release(); await f.waitForIdle();
      response = await call("read", {version, operation: "systems.lifecycle-inputs", input: {hostIncarnationId: f.host,
        workspaceId: f.scope.workspaceId, selection: {kind: "build", buildId: started.value.reference.buildId}}});
      assert.equal(response.status, 200); assert.equal((await response.json() as {value: {buildStatus: string}}).value.buildStatus, "cancelled");
      assert.equal(f.publicState.factories, 1); return;
    }
    await f.waitForIdle();
    response = await call("read", {version, operation: "systems.lifecycle-inputs", input: {hostIncarnationId: f.host,
      workspaceId: f.scope.workspaceId, selection: {kind: "build", buildId: started.value.reference.buildId}}});
    assert.equal(response.status, 200); const status = await response.json() as {value: {buildStatus: string; outputCount: number}};
    assert.equal(status.value.buildStatus, "succeeded"); assert.ok(status.value.outputCount > 0);
    response = await call("plan-step", step(approved.value.revision)); assert.equal(response.status, 200); const replay = await response.json() as typeof started;
    assert.equal(replay.value.kind, "replayed"); assert.deepEqual(replay.value.reference, started.value.reference);
    assert.equal(f.publicState.factories, 1);
    assert.ok((await f.decide({kind: "revoke"}, "app-popup")).ok);
    assert.equal((await call("plan-step", step(approved.value.revision))).status, 403); assert.equal(f.publicState.factories, 1);
  } finally {retire(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); await f.cleanup();}
});
