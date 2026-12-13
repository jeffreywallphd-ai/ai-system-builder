import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import test from "node:test";
import express from "express";
import {registerManagedHeadlessAgentRoutes} from "../registerManagedHeadlessAgentRoutes";
import {setExpressAuthContext} from "../../security/expressAuthContext";
import {setExpressOrganizationContext} from "../../security/expressOrganizationContext";
import {resolveApiRoutePolicy} from "../../security/apiRouteSecurityPolicy";
import {resolveManagedHeadlessClientPolicy} from "../../../../../hosts/server/security/resolveManagedHeadlessClientPolicy";
import {composeManagedHeadlessUserInput} from "../../../../../hosts/server/composition/composeManagedHeadlessUserInput";
import {composeHeadlessHostAutomation} from "../../../../../hosts/shared/composition/composeHeadlessHostAutomation";
import {captureOriginalHeadlessHostAssembly} from "../../../../../hosts/shared/composition/originalModelInvocationScope";
import {hostAutomationFixture} from "../../../../../hosts/shared/composition/tests/headless-host-automation.fixture";
import {MANAGED_HEADLESS_USER_INPUT_AGENT_PATH as path, HEADLESS_CONTRACT_VERSION as version,
  HEADLESS_EXTERNAL_USER_INPUT_OPERATION as operation, HEADLESS_USER_INPUT_VERSION} from "../../../../../contracts/headless";

test("Managed HTTP uses the original authenticated agent, keeps waits beyond replies and refuses wrong purpose and late delivery", {timeout: 15_000}, async t => {
  const f = hostAutomationFixture(), assembly = composeHeadlessHostAutomation(f.options);
  const root = captureOriginalHeadlessHostAssembly({headlessHostAutomation: {assembly, registeredClientId: f.owner.registeredClientId}}, f.documents)!;
  root.bindOriginalOwners(Object.freeze({isCurrent: () => true, async observeOriginalSettlement() {return true;}}));
  const principal = {organizationId: f.owner.organizationId, principalId: f.owner.principalId}, at = "2026-12-13T00:00:00.000Z";
  const questions = composeManagedHeadlessUserInput({hostIncarnationId: f.owner.hostIncarnationId,
    contexts: {getCurrentOrganizationContext: () => principal},
    workspaces: {async readWorkspace(workspaceId) {return {workspaceId, organizationId: principal.organizationId, displayName: "Synthetic workspace",
      status: "active", createdAt: at, updatedAt: at};}}, authorization: {async authorizeWorkspaceOperation() {}},
    createNative: root.createRootExternalQuestions, isOpen: () => true})!;
  const policy = resolveManagedHeadlessClientPolicy({env: {AI_SYSTEM_BUILDER_MANAGED_HEADLESS_AGENT_CLIENT_ID: "synthetic-agent",
    AI_SYSTEM_BUILDER_MANAGED_HEADLESS_BROWSER_CLIENT_ID: "synthetic-browser"}, oidcIssuer: "https://issuer.invalid"})!;
  const app = express(); let publish = true, badData: unknown, traps = 0;
  // This controlled fixture supplies already verified middleware output. Actual
  // issuer/token verification has its own suite; no external issuer is called.
  app.use((request, _response, next) => {
    const client = request.headers.authorization === "Bearer synthetic-agent" ? "synthetic-agent" :
      request.headers.authorization === "Bearer synthetic-browser" ? "synthetic-browser" : undefined;
    if (client) {setExpressAuthContext(request, {authenticated: true, authMethod: "oidc-bearer", oidcAccessTokenClientId: client,
      expiresAt: new Date(Date.now() + 60_000).toISOString(), principal: {principalId: principal.principalId, kind: "user", roles: [],
        scopes: ["workspace:read", "asset:read"], externalIdentity: {issuer: "https://issuer.invalid", subject: "synthetic-user"}}});
      setExpressOrganizationContext(request, principal);}
    next();
  });
  const retire = registerManagedHeadlessAgentRoutes(app, () => ({hostIncarnationId: f.owner.hostIncarnationId,
    identify: input => {const identified = policy.identify({...input, purpose: "agent"}); return identified?.purpose === "agent" ? identified : undefined;},
    isCurrent: agent => agent.isCurrent(), read: async () => ({ok: false, code: "headless.forbidden"}), author: async () => ({}),
    userInput: async (input, agent, current) => {const original = await questions.execute(input, agent, current);
      return {result: (badData ?? original.result) as typeof original.result, canPublish: () => publish && original.canPublish()};}}));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); const address = server.address(); assert(address && typeof address !== "string");
  const endpoint = `http://127.0.0.1:${address.port}${path}`;
  t.after(async () => {retire(); questions.close(); assembly.stopAdmission(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()));
    await new Promise<void>(resolve => setImmediate(resolve)); assert(await questions.observeOriginalSettlement());});
  async function post(input: unknown, credential = "synthetic-agent") {const response = await fetch(endpoint, {
    method: "POST", headers: {"content-type": "application/json", authorization: "Bearer " + credential, "x-organization-id": principal.organizationId},
    body: JSON.stringify({version, operation, input})}); return {status: response.status, body: await response.json() as any};}
  assert.deepEqual(resolveApiRoutePolicy("POST", path).scopes, ["workspace:read", "asset:read"]);
  const prepare = {action: "prepare", hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId, idempotencyKey: randomUUID(), templateId: "data-licenses"};
  assert.equal((await post(prepare, "synthetic-browser")).status, 403); assert.equal((await post(prepare, "missing")).status, 403);
  const prepared = await post(prepare); assert.equal(prepared.status, 200); assert.equal(prepared.body.value.kind, "prepared");
  const target = {hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId, requestKey: prepared.body.value.requestKey};
  await post({...target, action: "begin", templateId: "data-licenses"});
  const pending = await post({...target, action: "status"}); assert.equal(pending.body.value.kind, "pending");
  const question = pending.body.value.question;
  const ack = await questions.executeApp({version, operation, input: {action: "answer", answer: {version: HEADLESS_USER_INPUT_VERSION,
    target: question.target, kind: "answer", values: [{fieldId: "licenses", value: "all"}]}}}, {...principal, key: {}, isCurrent: () => true}); assert(ack.result.ok);
  await new Promise<void>(resolve => setImmediate(resolve)); const resolved = await post({action: "result", target: question.target});
  assert.equal(resolved.body.value.kind, "resolved");
  badData = new Proxy({}, {getPrototypeOf() {traps++; return Object.prototype;}, ownKeys() {traps++; return [];}});
  assert.equal((await post({action: "result", target: question.target})).status, 503); assert.equal(traps, 0);
  badData = undefined; publish = false;
  assert.equal((await post({action: "result", target: question.target})).status, 403);
});
