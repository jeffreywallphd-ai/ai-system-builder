import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import {test} from "node:test";
import express from "express";
import {createOrganizationId} from "../../../../modules/contracts/organization";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import type {HeadlessHostIncarnationId} from "../../../../modules/contracts/headless";
import {FRONTIER_ASSISTANT_VERSION as version, FRONTIER_ASSISTANT_WIRE_LIMITS} from "../../../../modules/contracts/frontier-assistant";
import {createFrontierAssistantApiRequest, FRONTIER_ASSISTANT_API_PATH as path,
  FRONTIER_ASSISTANT_DOCUMENT_HEADER as documentHeader} from "../../../../modules/contracts/api";
import {setExpressAuthContext} from "../../../../modules/adapters/transport/api-express/security/expressAuthContext";
import {setExpressOrganizationContext} from "../../../../modules/adapters/transport/api-express/security/expressOrganizationContext";
import type {VerifiedOidcCredentialBinding} from "../../../../modules/adapters/security/oidc/createOidcBearerTokenVerifierAdapter";
import {composeManagedFrontierAssistant} from "../../../../modules/hosts/server/composition/composeManagedFrontierAssistant";
import type {ManagedHeadlessBrowserIdentity} from "../../../../modules/hosts/server/security/resolveManagedHeadlessClientPolicy";
import {registerFrontierAssistantRoutes} from "../registerFrontierAssistantRoutes";

test("the original bootstrap route preserves raw bounds before general JSON and trusts only its browser policy", {timeout: 15000}, async t => {
  const app = express(), organizationId = createOrganizationId("bootstrap-assistant"), workspaceId = createWorkspaceId("bootstrap-assistant"),
    hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, origin = "https://synthetic-browser.invalid";
  const state = {browser: true, available: true, general: 0, prepares: 0, physical: true};
  const credential: VerifiedOidcCredentialBinding = Object.freeze({sameCredential: (other: VerifiedOidcCredentialBinding) => other === credential});
  const browser: ManagedHeadlessBrowserIdentity = Object.freeze({purpose: "browser", organizationId, principalId: "synthetic-operator",
    registeredClientId: randomUUID(), credentialBinding: credential, isCurrent: () => state.browser});
  const assistant = composeManagedFrontierAssistant({hostIncarnationId, isOpen: () => true,
    workspaces: {async readWorkspace(id) {return {workspaceId: id, organizationId, displayName: "Synthetic workspace", status: "active",
      createdAt: "2026-12-10T00:00:00Z", updatedAt: "2026-12-10T00:00:00Z"};}},
    authorization: {async authorizeWorkspaceOperation() {}}, factory: {async prepare() {state.prepares++;
      return {kind: "prepared", source: {selection: {provider: "openai", modelId: "synthetic/model"},
        async submit() {return {kind: "message", text: "Synthetic public reply."};}, stop() {},
        async observeOriginalSettlement() {return state.physical;}, isPublicText: () => true, async decide() {return {kind: "not-dispatched"};}}};
    }}});
  // Controlled identity policy here. Actual issuer verification remains the
  // existing bootstrap's responsibility, rather than a body/header assertion.
  app.use((request, _response, next) => {
    setExpressAuthContext(request, {authenticated: true, authMethod: "external", principal: {principalId: browser.principalId,
      kind: "user", roles: [], scopes: ["workspace:read", "provider-credential:use"]}});
    setExpressOrganizationContext(request, {organizationId, principalId: browser.principalId}); next();
  });
  const retire = registerFrontierAssistantRoutes(app, {browserOrigin: origin, getAssistant: () => state.available ? assistant : undefined,
    policy: Object.freeze({identify(input) {return state.browser && input.purpose === "browser" ? browser : undefined;}})});
  app.use((_request, _response, next) => {state.general++; next();});
  app.use(express.json({limit: "5mb"}));
  app.post("/api/synthetic-ordinary", (request, response) => response.json({ok: request.body?.value === "synthetic"}));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  t.after(async () => {retire(); assistant.port.close(); server.closeAllConnections();
    await new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done()));});
  const address = server.address(); assert.ok(address && typeof address !== "string"); const base = `http://127.0.0.1:${address.port}`;
  const post = (body: string, headers: Record<string, string> = {}, target = path) => fetch(base + target, {method: "POST",
    headers: {"content-type": "application/json", origin, "x-organization-id": organizationId, ...headers}, body});
  const input = createFrontierAssistantApiRequest({version, workspaceId, kind: "open"}, randomUUID());
  const response = await post(JSON.stringify(input)); assert.equal(response.status, 200);
  const value = await response.json() as {ok: boolean; value: {sessionId: string}}; assert.equal(value.ok, true);
  const proof = response.headers.get(documentHeader); assert.ok(proof); assert.equal(state.general, 0);
  const read = createFrontierAssistantApiRequest({version, workspaceId, kind: "read", sessionId: value.value.sessionId}, randomUUID());
  const again = await post(JSON.stringify(read), {[documentHeader]: proof}); assert.equal(again.status, 200); await again.text();
  const missing = await post(JSON.stringify(read)); assert.equal(missing.status, 403); await missing.text();
  for (const incorrect of ["https://foreign.invalid", "null", origin + "/"]) {
    const denied = await post(JSON.stringify(input), {origin: incorrect}); assert.equal(denied.status, 403); await denied.text();
  }
  const oversized = await post("x".repeat(FRONTIER_ASSISTANT_WIRE_LIMITS.requestBytes + 1)); assert.equal(oversized.status, 413); await oversized.text();
  state.browser = false;
  const notBrowser = await post(JSON.stringify(input)); assert.equal(notBrowser.status, 403); await notBrowser.text(); state.browser = true;
  state.available = false;
  const unavailable = await post(JSON.stringify(input)); assert.equal(unavailable.status, 503); await unavailable.text(); state.available = true;
  assert.equal(state.prepares, 1); assert.equal(state.general, 0);
  const ordinary = await post(JSON.stringify({value: "synthetic"}), {}, "/api/synthetic-ordinary");
  assert.deepEqual(await ordinary.json(), {ok: true}); assert.equal(state.general, 1);
  retire(); assert.equal(await assistant.port.observeOriginalSettlement(), true);
});
