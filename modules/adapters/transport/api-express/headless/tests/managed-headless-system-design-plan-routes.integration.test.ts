import assert from "node:assert/strict";
import {once} from "node:events";
import test from "node:test";
import express from "express";
import {HEADLESS_CONTRACT_VERSION as version} from "../../../../../contracts/headless";
import {setExpressAuthContext} from "../../security/expressAuthContext";
import {setExpressOrganizationContext} from "../../security/expressOrganizationContext";
import {MANAGED_HEADLESS_AGENT_PATHS} from "../../security/apiRouteSecurityPolicy";
import {registerManagedHeadlessAgentRoutes, type ManagedAgentRouteHandlers} from "../registerManagedHeadlessAgentRoutes";
import {publicSystemDesignFixture} from "../../../../../hosts/shared/composition/tests/headless-system-design-public-save.fixture";

test("authenticated Managed routes require exact original approval before original design Save and replay", async t => {
  const f = await publicSystemDesignFixture(t, "Managed", "SQLite"), p = await f.propose(); assert.ok(p.submitted.ok);
  const app = express(), state = {enabled: true};
  app.use((req, _res, next) => {
    if (req.headers.authorization === "Bearer synthetic-design") {
      setExpressAuthContext(req, {authenticated: true, authMethod: "bearer-token", principal: {principalId: f.identity.principalId,
        kind: "service", roles: [], scopes: ["workspace:read", "asset:read", "asset:write"]}});
      setExpressOrganizationContext(req, f.identity);
    }
    next();
  });
  const handlers: ManagedAgentRouteHandlers<typeof f.registration> = {hostIncarnationId: f.host,
    identify: ({auth, organization, organizationHeader}) => auth?.authenticated && organization?.organizationId === f.identity.organizationId &&
      organizationHeader === f.identity.organizationId ? f.registration : undefined,
    isCurrent: f.current, allowSystemDesignChanges: true,
    read: async () => ({ok: false, code: "headless.forbidden"}), author: async () => ({ok: false, code: "headless.forbidden"}),
    planReview: f.managed, planStep: async (request, agent, current) => await f.managed.runStep!(request, agent, current)};
  const retire = registerManagedHeadlessAgentRoutes(app, () => ({...handlers, allowSystemDesignChanges: state.enabled}));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); const address = server.address(); assert.ok(address && typeof address !== "string");
  const call = (kind: "plan-review" | "plan-step", body: unknown, auth = true, organization = f.identity.organizationId as string) =>
    fetch(`http://127.0.0.1:${address.port}${MANAGED_HEADLESS_AGENT_PATHS[kind]}`, {method: "POST", headers: {"content-type": "application/json",
      "x-organization-id": organization, ...(auth ? {authorization: "Bearer synthetic-design"} : {})}, body: JSON.stringify(body)});
  const submit = {version, operation: "plan.submit", input: {...p.proposal, fingerprint: p.selection.fingerprint}};
  const step = (approvalRevision: number) => ({version, operation: "plan.run-step", input: {hostIncarnationId: f.host,
    workspaceId: f.scope.workspaceId, fingerprint: p.selection.fingerprint, approvalRevision, step: 1}});
  try {
    for (const response of [await call("plan-review", submit, false), await call("plan-review", submit, true, "org.foreign")]) assert.equal(response.status, 403);
    state.enabled = false; assert.equal((await call("plan-review", submit)).status, 400); state.enabled = true;
    let response = await call("plan-review", submit); assert.equal(response.status, 200); const pending = await response.json() as {value: {revision: number}};
    assert.notEqual((await call("plan-step", step(pending.value.revision))).status, 200);
    assert.equal((await f.repository.readRecord(f.scope.workspaceId, f.record.systemId))?.revision, 1);
    assert.ok((await p.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
    const approved = await p.status(); assert.ok(approved.ok);
    response = await call("plan-step", step(approved.value.revision)); assert.equal(response.status, 200); const saved = await response.json() as {value: {kind: string; reference: unknown}};
    assert.equal(saved.value.kind, "committed");
    response = await call("plan-step", step(approved.value.revision)); assert.equal(response.status, 200); const replay = await response.json() as typeof saved;
    assert.equal(replay.value.kind, "replayed"); assert.deepEqual(replay.value.reference, saved.value.reference);
    f.state.grant = false; assert.equal((await call("plan-step", step(approved.value.revision))).status, 403);
    assert.equal((await f.repository.listRevisions(f.scope.workspaceId, f.record.systemId)).length, 2);
  } finally {retire(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()));}
});
