import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {composeDesktopHeadlessUserInput} from "../composeDesktopHeadlessUserInput";
import {composeHeadlessHostAutomation} from "../../../shared/composition/composeHeadlessHostAutomation";
import {captureOriginalHeadlessHostAssembly} from "../../../shared/composition/originalModelInvocationScope";
import {hostAutomationFixture} from "../../../shared/composition/tests/headless-host-automation.fixture";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_EXTERNAL_USER_INPUT_OPERATION as operation,
  HEADLESS_USER_INPUT_VERSION, type HeadlessExternalUserInputRequest} from "../../../../contracts/headless";

const tick = () => new Promise<void>(resolve => setImmediate(resolve));
test("Desktop Root questions use actual workspace policy, shared native ownership and providerless app answers", async t => {
  const f = hostAutomationFixture(), assembly = composeHeadlessHostAutomation(f.options);
  const root = captureOriginalHeadlessHostAssembly({headlessHostAutomation: {assembly, registeredClientId: f.owner.registeredClientId}}, f.documents)!;
  root.bindOriginalOwners(Object.freeze({isCurrent: () => true, async observeOriginalSettlement() {return true;}}));
  const at = "2026-12-13T00:00:00.000Z"; let documentLive = true, registrationLive = true, denied = false, policyCalls = 0;
  const questions = composeDesktopHeadlessUserInput({hostIncarnationId: f.owner.hostIncarnationId,
    identity: {organizationId: f.owner.organizationId, principalId: f.owner.principalId, principalDisplayName: "Synthetic user", createdAt: at, updatedAt: at},
    workspaces: {async readWorkspace(workspaceId) {return {workspaceId, organizationId: f.owner.organizationId, displayName: "Synthetic workspace",
      status: "active", createdAt: at, updatedAt: at};}},
    authorization: {async authorizeWorkspaceOperation(input) {policyCalls++; assert.deepEqual(input.requiredScopes, ["workspace:read", "asset:read"]);
      if (denied) throw Error("Synthetic policy denial.");}},
    createNative: root.createRootExternalQuestions, isOpen: () => true})!;
  assert(questions); t.after(async () => {questions.close(); assembly.stopAdmission(); await tick(); assert(await questions.observeOriginalSettlement());});
  const grant = {organizationId: f.owner.organizationId, principalId: f.owner.principalId, registeredClientId: f.owner.registeredClientId,
    workspaceIds: [f.owner.workspaceId] as const, operations: ["host.describe"] as const, isCurrent: () => registrationLive};
  const call = (input: HeadlessExternalUserInputRequest["input"]) => questions.execute({version, operation, input}, grant, () => true);
  let traps = 0;
  const proxy = new Proxy({}, {getPrototypeOf() {traps++; return Object.prototype;}, ownKeys() {traps++; return [];}});
  const getter = Object.defineProperty({}, "version", {enumerable: true, get() {traps++; return version;}});
  for (const raw of [proxy, getter]) {
    assert(!(await questions.execute(raw as never, grant, () => true)).result.ok);
    assert(!(await questions.executeApp(raw as never, {key: {}, isCurrent: () => true})).result.ok);
  }
  assert.equal(traps, 0); assert.equal(policyCalls, 0); assert.equal((await assembly.inspect()).phase, "empty");
  const prepared = await call({action: "prepare", hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId,
    idempotencyKey: randomUUID(), templateId: "system-details"});
  assert(prepared.result.ok && prepared.result.value.kind === "prepared");
  const requestKey = prepared.result.value.requestKey;
  await call({action: "begin", hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId, requestKey, templateId: "system-details"});
  await tick();
  const pending = await call({action: "status", hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId, requestKey});
  assert(pending.result.ok && pending.result.value.kind === "pending");
  const question = pending.result.value.question, app = {key: {}, isCurrent: () => documentLive};
  const list = await questions.executeApp({version, operation, input: {action: "list", hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId}}, app);
  assert(list.result.ok && list.result.value.kind === "questions" && list.result.value.questions.length === 1);
  const answer = {version: HEADLESS_USER_INPUT_VERSION, target: question.target, kind: "answer" as const,
    values: [{fieldId: "system_name", value: "Invoice helper"}, {fieldId: "purpose", value: "Review invoice data"}]};
  const acknowledged = await questions.executeApp({version, operation, input: {action: "answer", answer}}, app);
  assert(acknowledged.result.ok && acknowledged.result.value.kind === "acknowledged");
  assert(!JSON.stringify(acknowledged.result).includes("Invoice helper")); await tick(); await tick();
  const result = await call({action: "result", target: question.target});
  assert(result.result.ok && result.result.value.kind === "resolved"); assert.equal((await assembly.inspect()).phase, "idle");
  documentLive = false; assert(!acknowledged.canPublish()); documentLive = true;
  denied = true; const refused = await call({action: "read", target: question.target}); assert(!refused.result.ok);
  denied = false; registrationLive = false; assert(!result.canPublish());
  assert(policyCalls > 5); assert.equal(f.state.reads + f.state.forwards + f.state.policies + f.state.reviews, 0);
});
