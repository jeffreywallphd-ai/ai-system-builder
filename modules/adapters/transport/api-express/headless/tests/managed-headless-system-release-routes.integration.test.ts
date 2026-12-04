import assert from "node:assert/strict";
import {once} from "node:events";
import test from "node:test";
import express from "express";
import {publicSystemReleaseFixture} from "../../../../../hosts/shared/composition/tests/headless-system-release-public.fixture";
import {setExpressAuthContext} from "../../security/expressAuthContext";
import {setExpressOrganizationContext} from "../../security/expressOrganizationContext";
import {MANAGED_HEADLESS_AGENT_PATHS} from "../../security/apiRouteSecurityPolicy";
import {registerManagedHeadlessAgentRoutes, type ManagedAgentRouteHandlers} from "../registerManagedHeadlessAgentRoutes";
import {registerManagedBrowserConsentRoute} from "../registerManagedBrowserConsentRoute";
import {MANAGED_BROWSER_PLAN_APPROVAL_PATH, MANAGED_BROWSER_PLAN_CHAT_PATH, MANAGED_BROWSER_DOCUMENT_HEADER} from "../../../../../contracts/headless";
import type {HeadlessReadResult} from "../../../../../contracts/headless";

test("authenticated Managed HTTP prepares, approves and publishes only the exact scoped tested release", {timeout: 90000}, async t => {
  const f = await publicSystemReleaseFixture(t, "Managed", "SQLite"), r = await f.review(), state = {enabled: true, live: true};
  let readOverride: HeadlessReadResult | undefined;
  const app = express(); app.use((req, _res, next) => {
    if (req.headers.authorization === "Bearer synthetic-release") {
      setExpressAuthContext(req, {authenticated: true, authMethod: "bearer-token", principal: {principalId: f.identity.principalId, kind: "service", roles: [],
        scopes: ["workspace:read", "asset:read", "asset:write", "artifact:read", "artifact:write"]}});
      setExpressOrganizationContext(req, f.identity);
    } next();
  });
  const handlers: ManagedAgentRouteHandlers<typeof f.registration> = {hostIncarnationId: f.host,
    identify: ({auth, organization, organizationHeader}) => auth?.authenticated && organization?.organizationId === f.identity.organizationId && organizationHeader === f.identity.organizationId ? f.registration : undefined,
    isCurrent: () => state.live && f.current(), read: (request, agent, current) => readOverride ? Promise.resolve(readOverride) : f.managedRead(request, agent, current), author: async () => ({ok: false, code: "headless.forbidden"}),
    allowSystemReleases: true, planReview: f.managed, planStep: (request, agent, current) => f.managed.runStep!(request, agent, current)};
  const retire = registerManagedHeadlessAgentRoutes(app, () => ({...handlers, allowSystemReleases: state.enabled}));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); const address = server.address(); assert.ok(address && typeof address !== "string");
  const post = (path: "read" | "plan-review" | "plan-step", body: unknown, authenticated = true, organization = f.identity.organizationId as string) =>
    fetch(`http://127.0.0.1:${address.port}${MANAGED_HEADLESS_AGENT_PATHS[path]}`, {method: "POST", headers: {"content-type": "application/json", "x-organization-id": organization,
      ...(authenticated ? {authorization: "Bearer synthetic-release"} : {})}, body: JSON.stringify(body)});
  try {
    for (const response of [await post("read", f.query, false), await post("plan-review", r.submitRequest, true, "organization.foreign")]) assert.equal(response.status, 403);
    let response = await post("read", f.query); assert.equal(response.status, 200); const prepared = await response.json() as any;
    assert.deepEqual(prepared, r.prepared); assert.equal(f.releaseState.artifactReads, 0);
    state.enabled = false; assert.equal((await post("plan-review", r.submitRequest)).status, 400); state.enabled = true;
    response = await post("plan-review", r.submitRequest); assert.equal(response.status, 200); const pending = await response.json() as any;
    assert.notEqual((await post("plan-step", r.step(pending.value.revision))).status, 200);
    assert.ok((await r.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok); const observed = await r.status(); assert.ok(observed.ok);
    response = await post("plan-step", r.step(observed.value.revision)); assert.equal(response.status, 200); const published = await response.json() as any;
    assert.equal(published.value.kind, "committed"); assert.equal(published.value.operation, "systems.approve-release");
    const artifactReads = f.releaseState.artifactReads; response = await post("plan-step", r.step(observed.value.revision)); assert.equal(response.status, 200);
    const replay = await response.json() as any; assert.equal(replay.value.kind, "replayed"); assert.deepEqual(replay.value.reference, published.value.reference); assert.equal(f.releaseState.artifactReads, artifactReads);
    readOverride = {...r.prepared, value: {...r.prepared.value, private: "PRIVATE"}} as never;
    response = await post("read", f.query); assert.equal(response.status, 503); assert.equal((await response.text()).includes("PRIVATE"), false); readOverride = undefined;
    state.live = false; assert.equal((await post("plan-step", r.step(observed.value.revision))).status, 403);
  } finally {retire(); server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); await f.cleanup();}
});

for (const chat of [false, true]) test(`real Managed ${chat ? "chat" : "popup"} consent route lists, opens and decides a release through current stable publication`, {timeout: 90000}, async t => {
  const f = await publicSystemReleaseFixture(t, "Managed", "SQLite"), r = await f.review(); assert.ok((await r.submit()).ok);
  const app = express(), origin = "https://release-fixture.invalid", proof = "a".repeat(43), state = {withdraw: false};
  const retire = registerManagedBrowserConsentRoute(app, origin, () => ({hostIncarnationId: f.host, identify: () => f.identity,
    isCurrent: f.current, async register() {}, async observe() {return {status: "unavailable"};}, async consent() {return undefined;},
    async revoke() {return false;}, disconnect() {return true;},
    async planApproval(document, input, current, channel) {
      assert.equal(document.proof, proof); assert.deepEqual(document.target, f.document);
      const result = await f.browser(input, document.identity, f.current, current, channel);
      if (!result.ok || !result.canPublish) return;
      return {value: result.value, canPublish: result.canPublish, ...(result.publishIfCurrent ? {publishIfCurrent: async (publish: () => boolean) => {
        if (state.withdraw) f.publicState.live = false;
        return result.publishIfCurrent!(publish);
      }} : {})};
    }}));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); const address = server.address(); assert.ok(address && typeof address !== "string");
  const post = (body: unknown) => fetch(`http://127.0.0.1:${address.port}${chat ? MANAGED_BROWSER_PLAN_CHAT_PATH : MANAGED_BROWSER_PLAN_APPROVAL_PATH}`, {
    method: "POST", headers: {origin, "sec-fetch-site": "same-origin", "content-type": "application/json", [MANAGED_BROWSER_DOCUMENT_HEADER]: proof}, body: JSON.stringify(body)});
  try {
    let response = await post({operation: "list", document: f.document}); assert.equal(response.status, 200);
    const listing = await response.json() as any; assert.ok(Array.isArray(listing)); assert.ok(listing.some(row => row.fingerprint === r.fingerprint));
    const open = {operation: "open", document: f.document, selection: r.selection}; response = await post(open); assert.equal(response.status, 200, await response.clone().text());
    const view = await response.json() as any; assert.deepEqual(view.preview, r.parsed.preview);
    response = await post({operation: "decide", document: f.document, decision: {selection: r.selection, viewId: view.viewId, expectedRevision: view.state.revision,
      decision: chat ? {kind: "approve", mode: "each-change", step: 1} : {kind: "approve", mode: "whole-plan"}}});
    assert.equal(response.status, 200, await response.clone().text()); assert.equal((await response.json() as any).status, "approved");
    const result = await r.run(); assert.ok(result?.result.ok);
    state.withdraw = true; response = await post(open); assert.equal(response.status, 403); assert.equal((await response.text()).includes("preview"), false);
  } finally {retire(); server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); await f.cleanup();}
});
