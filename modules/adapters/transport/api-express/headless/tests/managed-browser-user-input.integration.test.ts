import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import test from "node:test";
import express from "express";
import {registerManagedBrowserConsentRoute} from "../registerManagedBrowserConsentRoute";
import {composeManagedBrowserConsent} from "../../../../../hosts/server/composition/composeManagedBrowserConsent";
import {createOrganizationId} from "../../../../../contracts/organization";
import {createWorkspaceId} from "../../../../../contracts/workspace";
import {MANAGED_BROWSER_USER_INPUT_PATH as path, MANAGED_BROWSER_DOCUMENT_HEADER, HEADLESS_CONTRACT_VERSION as version,
  HEADLESS_EXTERNAL_USER_INPUT_OPERATION as operation, type HeadlessHostIncarnationId} from "../../../../../contracts/headless";
import {resolveApiRoutePolicy} from "../../security/apiRouteSecurityPolicy";

test("ordinary browser input requires the existing same-origin authenticated document and no takeover or provider key", {timeout: 10_000}, async t => {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, organizationId = createOrganizationId("browser-input-org"),
    workspaceId = createWorkspaceId("browser-input-workspace"), origin = "https://app.invalid";
  let live = true, publish = true, calls = 0, badData: unknown, traps = 0;
  const binding = {sameCredential(other: unknown) {return other === binding;}};
  const identity = {purpose: "browser" as const, organizationId, principalId: "synthetic-user", registeredClientId: randomUUID(),
    credentialBinding: binding, isCurrent: () => live};
  const backend = {async executeApp(request: any, document: any) {calls++; assert.equal(document.organizationId, organizationId);
    assert.equal(document.principalId, identity.principalId); assert(document.isCurrent());
    return {result: badData ?? {ok: true, version, operation, value: {kind: "questions", questions: []}}, canPublish: () => publish && document.isCurrent()};}};
  const consent = composeManagedBrowserConsent({hostIncarnationId, authorize: async () => true, userInput: backend as never});
  const registered = await consent.register(identity, workspaceId, () => true); assert(registered && "target" in registered);
  assert(registered.proof); const proof = registered.proof;
  const input = {version, operation, input: {action: "list", hostIncarnationId, workspaceId}}, body = {document: registered.target, request: input};
  const app = express();
  const retire = registerManagedBrowserConsentRoute(app, origin, () => ({...consent, hostIncarnationId, deliveryEnabled: false,
    identify: () => identity, isCurrent: admitted => admitted.isCurrent()}));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); const address = server.address(); assert(address && typeof address !== "string");
  const endpoint = `http://127.0.0.1:${address.port}${path}`;
  t.after(async () => {retire(); consent.close(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()));});
  function post(value: unknown = body, headers: Record<string, string> = {}) {return fetch(endpoint, {
    method: "POST", headers: {"content-type": "application/json", origin, "sec-fetch-site": "same-origin",
      [MANAGED_BROWSER_DOCUMENT_HEADER]: proof, ...headers}, body: JSON.stringify(value)});}
  assert.deepEqual(resolveApiRoutePolicy("POST", path).scopes, ["workspace:read", "asset:read"]);
  assert.equal((await post()).status, 200); assert.equal(calls, 1, "Ordinary input works with takeover delivery disabled.");
  for (const headers of [{origin: "https://foreign.invalid"}, {"sec-fetch-site": "cross-site"}, {[MANAGED_BROWSER_DOCUMENT_HEADER]: "bad"}] as Record<string, string>[])
    assert.equal((await post(body, headers)).status, 403);
  assert.equal((await post({...body, document: {...registered.target, windowId: randomUUID()}})).status, 403);
  assert.equal((await post({...body, request: {...input, input: {...input.input, action: "result"}}})).status, 400);
  assert.equal(calls, 1);
  badData = new Proxy({}, {getPrototypeOf() {traps++; return Object.prototype;}, ownKeys() {traps++; return [];}});
  assert.equal((await post()).status, 403); assert.equal(traps, 0); badData = undefined;
  publish = false; assert.equal((await post()).status, 403);
  publish = true; live = false; assert.equal((await post()).status, 403);
});
