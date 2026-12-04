import assert from "node:assert/strict";
import {once} from "node:events";
import test from "node:test";
import express from "express";
import {systemOperationHostFixture} from "../../../../../hosts/shared/composition/tests/headless-system-operation-host.fixture";
import {setExpressAuthContext} from "../../security/expressAuthContext";
import {setExpressOrganizationContext} from "../../security/expressOrganizationContext";
import {MANAGED_HEADLESS_AGENT_PATHS} from "../../security/apiRouteSecurityPolicy";
import {registerManagedHeadlessAgentRoutes, type ManagedAgentRouteHandlers} from "../registerManagedHeadlessAgentRoutes";
import {registerManagedBrowserConsentRoute} from "../registerManagedBrowserConsentRoute";
import {HEADLESS_SYSTEM_OPERATION_SCOPES, MANAGED_BROWSER_PLAN_APPROVAL_PATH, MANAGED_BROWSER_PLAN_CHAT_PATH,
  MANAGED_BROWSER_DOCUMENT_HEADER} from "../../../../../contracts/headless";

test("Managed HTTP admits exact original action consent and one-use execution without widening read or window authority", {timeout: 90000}, async t => {
  const f = await systemOperationHostFixture(t, "Managed", "SQLite"), r = await f.review("install"),
    state = {enabled: true, live: true, corrupt: false};
  const app = express(); app.use((req, _res, next) => {
    if (req.headers.authorization === "Bearer synthetic-operation") {
      setExpressAuthContext(req, {authenticated: true, authMethod: "bearer-token", principal: {principalId: f.identity.principalId,
        kind: "service", roles: [], scopes: [...HEADLESS_SYSTEM_OPERATION_SCOPES]}});
      setExpressOrganizationContext(req, f.identity);
    } next();
  });
  const handlers: ManagedAgentRouteHandlers<typeof f.registration> = {hostIncarnationId: f.host,
    identify: ({auth, organization, organizationHeader}) => auth?.authenticated && organization?.organizationId === f.identity.organizationId &&
      organizationHeader === f.identity.organizationId ? f.registration : undefined,
    isCurrent: () => state.live && f.hostCurrent(), read: async () => ({ok: false, code: "headless.forbidden"}),
    author: async () => ({ok: false, code: "headless.forbidden"}), planReview: f.managed,
    async planStep(request, agent, current) {
      const reply = await f.managed.runStep!(request, agent, current);
      return state.corrupt && reply.result.ok ? {...reply, result: {...reply.result, value: {...reply.result.value, private: "PRIVATE"}}} as never : reply;
    }};
  const retire = registerManagedHeadlessAgentRoutes(app, () => ({...handlers, allowSystemOperations: state.enabled}));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); const address = server.address(); assert.ok(address && typeof address !== "string");
  const post = (path: "plan-review" | "plan-step", body: unknown, authenticated = true, organization = f.identity.organizationId as string) =>
    fetch(`http://127.0.0.1:${address.port}${MANAGED_HEADLESS_AGENT_PATHS[path]}`, {method: "POST", headers: {"content-type": "application/json",
      "x-organization-id": organization, ...(authenticated ? {authorization: "Bearer synthetic-operation"} : {})}, body: JSON.stringify(body)});
  try {
    assert.equal((await post("plan-review", r.submitRequest, false)).status, 403);
    assert.equal((await post("plan-review", r.submitRequest, true, "organization.foreign")).status, 403);
    state.enabled = false; assert.equal((await post("plan-review", r.submitRequest)).status, 400); state.enabled = true;
    assert.equal((await post("plan-review", r.submitRequest)).status, 200);
    assert.notEqual((await post("plan-step", r.step(1))).status, 200); assert.deepEqual(f.operationState.calls, []);
    assert.ok((await r.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
    const observed = await r.status(); assert.ok(observed.ok); const step = r.step(observed.value.revision);
    let response = await post("plan-step", step); assert.equal(response.status, 200); const completed = await response.json() as any;
    assert.equal(completed.value.kind, "completed"); assert.equal(completed.value.operation, "systems.invoke-lifecycle");
    assert.equal(completed.value.outcome, "succeeded"); assert.equal(completed.value.reference.windowAuthority, "not-granted");
    const effects = [...f.operationState.calls]; response = await post("plan-step", step); assert.equal(response.status, 200);
    const replay = await response.json() as any; assert.equal(replay.value.kind, "replayed"); assert.deepEqual(replay.value.reference, completed.value.reference);
    state.corrupt = true; response = await post("plan-step", step); assert.equal(response.status, 503);
    assert.equal((await response.text()).includes("PRIVATE"), false); state.corrupt = false;
    state.live = false; assert.equal((await post("plan-step", step)).status, 403); assert.deepEqual(f.operationState.calls, effects);
  } finally {retire(); server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); await f.cleanup();}
});

for (const chat of [false, true]) test(`Managed ${chat ? "chat" : "popup"} HTTP consent displays the original action and enforces current publication`, {timeout: 90000}, async t => {
  const f = await systemOperationHostFixture(t, "Managed", "SQLite"), r = await f.review("install"); assert.ok((await r.submit()).ok);
  const app = express(), origin = "https://operation-fixture.invalid", proof = "a".repeat(43), state = {withdraw: false};
  const retire = registerManagedBrowserConsentRoute(app, origin, () => ({hostIncarnationId: f.host, identify: () => f.identity,
    isCurrent: f.hostCurrent, async register() {}, async observe() {return {status: "unavailable"};}, async consent() {return undefined;},
    async revoke() {return false;}, disconnect() {return true;},
    async planApproval(document, input, current, channel) {
      assert.equal(document.proof, proof); assert.deepEqual(document.target, f.document);
      const result = await f.browser(input, document.identity, f.hostCurrent, current, channel);
      if (!result.ok || !result.canPublish) return;
      return {value: result.value, canPublish: result.canPublish, ...(result.publishIfCurrent ? {publishIfCurrent: async (publish: () => boolean) => {
        if (state.withdraw) f.hostState.live = false;
        return result.publishIfCurrent!(publish);
      }} : {})};
    }}));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); const address = server.address(); assert.ok(address && typeof address !== "string");
  const post = (body: unknown) => fetch(`http://127.0.0.1:${address.port}${chat ? MANAGED_BROWSER_PLAN_CHAT_PATH : MANAGED_BROWSER_PLAN_APPROVAL_PATH}`, {
    method: "POST", headers: {origin, "sec-fetch-site": "same-origin", "content-type": "application/json", [MANAGED_BROWSER_DOCUMENT_HEADER]: proof}, body: JSON.stringify(body)});
  try {
    const open = {operation: "open", document: f.document, selection: r.selection};
    let response = await post(open); assert.equal(response.status, 200, await response.clone().text());
    const view = await response.json() as any; assert.deepEqual(view.preview, r.parsed.preview);
    assert.equal(view.preview.steps[0].operation, "systems.invoke-lifecycle");
    response = await post({operation: "decide", document: f.document, decision: {selection: r.selection, viewId: view.viewId,
      expectedRevision: view.state.revision, decision: chat ? {kind: "approve", mode: "each-change", step: 1} : {kind: "approve", mode: "whole-plan"}}});
    assert.equal(response.status, 200, await response.clone().text()); assert.equal((await response.json() as any).status, "approved");
    assert.deepEqual(f.operationState.calls, [], "Consent never runs the action.");
    state.withdraw = true; response = await post(open); assert.equal(response.status, 403); assert.equal((await response.text()).includes("preview"), false);
  } finally {retire(); server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); await f.cleanup();}
});
