import assert from "node:assert/strict";
import {once} from "node:events";
import test from "node:test";
import express from "express";
import {publicSystemOperationReadFixture} from "../../../../../hosts/shared/composition/tests/headless-system-operation-public-read.fixture";
import {setExpressAuthContext} from "../../security/expressAuthContext";
import {setExpressOrganizationContext} from "../../security/expressOrganizationContext";
import {MANAGED_HEADLESS_AGENT_PATHS} from "../../security/apiRouteSecurityPolicy";
import {registerManagedHeadlessAgentRoutes, type ManagedAgentRouteHandlers} from "../registerManagedHeadlessAgentRoutes";
import {HEADLESS_SYSTEM_OPERATION_SCOPES} from "../../../../../contracts/headless";

for (const storage of ["Core", "SQLite"] as const)
test(`actual Managed Express/${storage} admits, discovers and correlates original readonly lifecycle operations`, {timeout: 90000}, async t => {
  const f = await publicSystemOperationReadFixture(t, storage, "Managed"), app = express(), state = {planning: true, changedRequest: false,
    transform: undefined as ((reply: unknown) => unknown) | undefined};
  app.use((request, _response, next) => {
    if (request.headers.authorization === "Bearer synthetic-operation-read") {
      setExpressAuthContext(request, {authenticated: true, authMethod: "bearer-token", principal: {
        principalId: f.identity.principalId, kind: "service", roles: [], scopes: [...HEADLESS_SYSTEM_OPERATION_SCOPES]}});
      setExpressOrganizationContext(request, f.identity);
    } next();
  });
  const handlers: ManagedAgentRouteHandlers<typeof f.registration> = {hostIncarnationId: f.host,
    identify: ({auth, organization, organizationHeader}) => auth?.authenticated && organization?.organizationId === f.identity.organizationId &&
      organizationHeader === f.identity.organizationId ? f.registration : undefined,
    isCurrent: f.readCurrent, async read(request, agent, current) {
      const result = await f.managedRead(request, agent, current);
      if (state.changedRequest && "releaseId" in request.input && result.ok && result.operation === "systems.read-lifecycle") {
        (request.input as {releaseId: string}).releaseId = "release.foreign";
        return {...result, value: {...result.value, releaseId: "release.foreign"}} as never;
      }
      return (state.transform ? state.transform(result) : result) as typeof result;
    }, author: async () => ({ok: false, code: "headless.forbidden"}), planReview: f.managed};
  const retire = registerManagedHeadlessAgentRoutes(app, () => ({...handlers, ...(state.planning ? {} : {planReview: undefined})}));
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => {retire(); server.closeAllConnections(); if (server.listening)
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); await f.cleanup();});
  await once(server, "listening"); const address = server.address(); assert.ok(address && typeof address !== "string");
  const post = (body: unknown, authenticated = true, organization: string = f.identity.organizationId) =>
    fetch(`http://127.0.0.1:${address.port}${MANAGED_HEADLESS_AGENT_PATHS.read}`, {method: "POST", headers: {
      "content-type": "application/json", "x-organization-id": organization, ...(authenticated ? {authorization: "Bearer synthetic-operation-read"} : {})}, body: JSON.stringify(body)});
  const describe = {version: f.statusQuery.version, operation: "host.describe", input: {}};
  for (const query of [f.statusQuery, f.prepareQuery]) {
    const response = await post(query); assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json() as any; assert.equal(result.operation, query.operation); assert.equal(result.value.effects, "none");
    assert.equal(result.value.executionReadiness, "not-checked");
    if (query.operation === "systems.prepare-operation") {assert.equal(result.value.approval, "required"); assert.equal(result.value.summary.windowAuthority, "not-granted");}
  }
  let response = await post(describe); assert.equal(response.status, 200); let discovery = await response.json() as any;
  for (const operation of ["systems.read-lifecycle", "systems.prepare-operation"]) assert.ok(discovery.value.operations.includes(operation));
  const count = f.readState.factories;
  assert.equal((await post(f.statusQuery, false)).status, 403);
  assert.equal((await post(f.statusQuery, true, "organization.foreign")).status, 403);
  assert.equal((await post({...f.statusQuery, input: {...f.statusQuery.input, approved: true}})).status, 400);
  assert.equal(f.readState.factories, count);
  state.planning = false; assert.equal((await post(f.statusQuery)).status, 400);
  response = await post(describe); assert.equal(response.status, 200); discovery = await response.json() as any;
  assert.ok(!discovery.value.operations.includes("systems.read-lifecycle")); state.planning = true;
  assert.equal((await post({...f.statusQuery, input: {...f.statusQuery.input, workspaceId: "workspace.foreign"}})).status, 403);
  f.readState.allowed = false; assert.equal((await post(f.prepareQuery)).status, 403); f.readState.allowed = true;
  state.changedRequest = true; response = await post(f.statusQuery); assert.equal(response.status, 503);
  assert.ok(!(await response.text()).includes("release.foreign")); state.changedRequest = false;
  state.transform = reply => ({...reply as object, value: {...(reply as any).value, privatePath: "PRIVATE synthetic details"}});
  response = await post(f.statusQuery); assert.equal(response.status, 503); assert.ok(!(await response.text()).includes("PRIVATE")); state.transform = undefined;
  f.readState.onReply = reply => {f.readState.live = false; return reply;};
  assert.equal((await post(f.statusQuery)).status, 403);
  assert.equal(f.readState.writes, 0); assert.deepEqual(f.operationState.calls, []);
});
