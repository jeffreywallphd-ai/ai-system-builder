import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {request} from "node:https";
import test from "node:test";
import {createDesktopHeadlessClientAuthority} from "../../../security/headless";
import {createDesktopPinnedLoopbackAgent, startDesktopHeadlessLoopback} from "../index";
import {hostAutomationFixture} from "../../../../hosts/shared/composition/tests/headless-host-automation.fixture";
import {composeHeadlessHostAutomation} from "../../../../hosts/shared/composition/composeHeadlessHostAutomation";
import {captureOriginalHeadlessHostAssembly} from "../../../../hosts/shared/composition/originalModelInvocationScope";
import {composeDesktopHeadlessUserInput} from "../../../../hosts/desktop/composition/composeDesktopHeadlessUserInput";
import {HEADLESS_USER_INPUT_AGENT_PATH, HEADLESS_CONTRACT_VERSION as version,
  HEADLESS_EXTERNAL_USER_INPUT_OPERATION as operation, HEADLESS_USER_INPUT_VERSION} from "../../../../contracts/headless";

test("actual pinned TLS registration keeps the external question after its HTTP reply and rejects another client", {timeout: 15_000}, async t => {
  const f = hostAutomationFixture(), assembly = composeHeadlessHostAutomation(f.options);
  const root = captureOriginalHeadlessHostAssembly({headlessHostAutomation: {assembly, registeredClientId: f.owner.registeredClientId}}, f.documents)!;
  root.bindOriginalOwners(Object.freeze({isCurrent: () => true, async observeOriginalSettlement() {return true;}}));
  const at = "2026-12-13T00:00:00.000Z", identity = {organizationId: f.owner.organizationId,
    principalId: f.owner.principalId, principalDisplayName: "Synthetic user", createdAt: at, updatedAt: at};
  const questions = composeDesktopHeadlessUserInput({hostIncarnationId: f.owner.hostIncarnationId, identity,
    workspaces: {async readWorkspace(workspaceId) {return {workspaceId, organizationId: identity.organizationId, displayName: "Synthetic workspace",
      status: "active", createdAt: at, updatedAt: at};}}, authorization: {async authorizeWorkspaceOperation() {}},
    createNative: root.createRootExternalQuestions, isOpen: () => true})!;
  const registrations = createDesktopHeadlessClientAuthority({documents: f.documents.forOrganization(identity.organizationId), identity, canReadWorkspace: async () => true});
  async function pair() {const prepared = await registrations.beginPairing(f.owner.workspaceId, () => true); assert.equal(prepared.status, "ready");
    if (prepared.status !== "ready") assert.fail(); const paired = await registrations.completePairing(prepared.pairingCode);
    assert.equal(paired.status, "paired"); if (paired.status !== "paired") assert.fail(); return paired;}
  const client = await pair(), other = await pair();
  let badData: unknown, traps = 0;
  const connector = await startDesktopHeadlessLoopback({registrations, userInput: {async execute(...args) {
    const original = await questions.execute(...args);
    return {result: (badData ?? original.result) as typeof original.result, canPublish: original.canPublish};
  }}, read: async () => ({ok: false, code: "headless.forbidden"})});
  const agent = createDesktopPinnedLoopbackAgent(connector.endpoint, connector.fingerprint);
  t.after(async () => {questions.close(); assembly.stopAdmission(); agent.destroy(); registrations.close(); await connector.close();
    await new Promise<void>(resolve => setImmediate(resolve)); assert(await questions.observeOriginalSettlement());});
  function post(input: unknown, credential = client.credential, extra: Record<string, string> = {}) {
    const body = JSON.stringify({version, operation, input});
    return new Promise<{status: number; body: any}>((resolve, reject) => {
      const call = request(new URL(HEADLESS_USER_INPUT_AGENT_PATH, connector.endpoint), {method: "POST", agent, headers: {
        "content-type": "application/json", "content-length": String(Buffer.byteLength(body)), authorization: "Bearer " + credential, ...extra}}, response => {
        const chunks: Buffer[] = []; response.on("data", chunk => chunks.push(chunk)); response.once("end", () => {
          try {resolve({status: response.statusCode!, body: JSON.parse(Buffer.concat(chunks).toString("utf8"))});} catch (error) {reject(error);}});
      }); call.setTimeout(8_000, () => call.destroy(Error("Synthetic test request deadline."))); call.once("error", reject); call.end(body);
    });
  }
  const prepared = await post({action: "prepare", hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId,
    idempotencyKey: randomUUID(), templateId: "data-licenses"});
  assert.equal(prepared.status, 200); assert.equal(prepared.body.value.kind, "prepared");
  const requestKey = prepared.body.value.requestKey, target = {hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId, requestKey};
  await post({...target, action: "begin", templateId: "data-licenses"});
  const pending = await post({...target, action: "status"}); assert.equal(pending.body.value.kind, "pending");
  const question = pending.body.value.question;
  assert.equal((await post({action: "read", target: question.target}, other.credential)).body.ok, false);
  assert.equal((await post({action: "read", target: question.target}, client.credential, {origin: "https://foreign.invalid"})).status, 403);
  const accepted = await questions.executeApp({version, operation, input: {action: "answer", answer: {version: HEADLESS_USER_INPUT_VERSION,
    target: question.target, kind: "answer", values: [{fieldId: "licenses", value: "all"}]}}}, {key: {}, isCurrent: () => true});
  assert(accepted.result.ok); await new Promise<void>(resolve => setImmediate(resolve));
  const result = await post({action: "result", target: question.target}); assert.equal(result.body.value.kind, "resolved");
  assert.equal((await assembly.inspect()).phase, "idle");
  badData = new Proxy({}, {getPrototypeOf() {traps++; return Object.prototype;}, ownKeys() {traps++; return [];}});
  assert.equal((await post({action: "result", target: question.target})).status, 503); assert.equal(traps, 0); badData = undefined;
  assert(await registrations.revokeClient(client.registeredClientId));
  assert.equal((await post({...target, action: "status"})).status, 403);
});
