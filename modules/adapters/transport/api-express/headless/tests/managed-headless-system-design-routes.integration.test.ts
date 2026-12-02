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
const organizationId = createOrganizationId("organization.design-plan"), workspaceId = createWorkspaceId("workspace.design-plan");
const principalId = "principal.design-plan", clientId = "338f8450-d7a0-45cc-89bd-8e97889b6a55", at = "2026-12-02T16:00:00.000Z";
const target = {hostIncarnationId, workspaceId}, systemId = "system.design-plan", revisionId = "system.design-plan.r1";
const change = {systemId, baseRecordRevision: 1, baseRevisionId: revisionId, idempotencyKey: "aa3f9e7b-10c6-4699-95b3-ef04d6e19801",
  edits: [{kind: "configure" as const, instanceId: "node.form", values: {label: "Contact"}}]};
const query = {version, operation: "systems.prepare-design-change" as const, input: {...target, ...change}};
function value() {return {workspaceId, effects: "none" as const, approval: "required" as const, executionReadiness: "not-checked" as const,
  proposal: {request: {version, operation: "systems.apply-edits" as const, input: {...structuredClone(query.input), previewDigest: "a".repeat(64)}}, sourceFingerprint: "sha256:" + "a".repeat(64)},
  requiredScopes: ["workspace:read", "asset:read", "asset:write"] as const,
  summary: {editCount: 1, addCount: 0, configureCount: 1, connectCount: 0, moveCount: 0, removeCount: 0, removedInstanceCount: 0, removedBindingCount: 0, validation: "valid" as const}};}
async function fixture() {
  const app = express(), agent = {}, state = {live: true, planning: true, calls: 0, onRead: (() => {}) as (request: unknown) => void,
    reply: {ok: true, operation: query.operation, value: value()} as unknown};
  // Synthetic authenticated middleware contexts; the original route owns
  // admission, framing, target correlation, finite errors and retirement.
  app.use((req, _res, next) => {
    if (req.headers.authorization === "Bearer synthetic-design") {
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
    {method: "POST", headers: {"content-type": "application/json", "x-organization-id": organization, ...(authenticated ? {authorization: "Bearer synthetic-design"} : {})}, body: JSON.stringify(body)});
  return {state, handlers, call, close: async () => {retire(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()));}};
}
test("original authenticated Managed route admits only configured design preparation", async () => {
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
test("Managed design replies and discovery stop at current authority loss", async () => {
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
