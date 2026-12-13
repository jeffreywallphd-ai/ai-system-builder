import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {composeManagedHeadlessUserInput} from "../composeManagedHeadlessUserInput";
import {composeHeadlessHostAutomation} from "../../../shared/composition/composeHeadlessHostAutomation";
import {captureOriginalHeadlessHostAssembly} from "../../../shared/composition/originalModelInvocationScope";
import {hostAutomationFixture} from "../../../shared/composition/tests/headless-host-automation.fixture";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_EXTERNAL_USER_INPUT_OPERATION as operation,
  HEADLESS_USER_INPUT_VERSION, type HeadlessExternalUserInputRequest} from "../../../../contracts/headless";

const tick = () => new Promise<void>(resolve => setImmediate(resolve));
test("Managed Root retains the original agent beyond HTTP and isolates tenant/document input without a provider key", async t => {
  const f = hostAutomationFixture(), assembly = composeHeadlessHostAutomation(f.options);
  const root = captureOriginalHeadlessHostAssembly({headlessHostAutomation: {assembly, registeredClientId: f.owner.registeredClientId}}, f.documents)!;
  root.bindOriginalOwners(Object.freeze({isCurrent: () => true, async observeOriginalSettlement() {return true;}}));
  const at = "2026-12-13T00:00:00.000Z"; let replyLive = true, registrationLive = true, appLive = true, foreign = false, policyCalls = 0;
  const questions = composeManagedHeadlessUserInput({hostIncarnationId: f.owner.hostIncarnationId,
    contexts: {getCurrentOrganizationContext: () => ({organizationId: f.owner.organizationId, principalId: foreign ? "another-user" : f.owner.principalId})},
    workspaces: {async readWorkspace(workspaceId) {return {workspaceId, organizationId: f.owner.organizationId, displayName: "Synthetic workspace",
      status: "active", createdAt: at, updatedAt: at};}},
    authorization: {async authorizeWorkspaceOperation(input) {policyCalls++; assert.deepEqual(input.requiredScopes, ["workspace:read", "asset:read"]);}},
    createNative: root.createRootExternalQuestions, isOpen: () => true})!;
  assert(questions); t.after(async () => {questions.close(); assembly.stopAdmission(); await tick(); assert(await questions.observeOriginalSettlement());});
  const registration = Object.freeze({purpose: "agent" as const, organizationId: f.owner.organizationId, principalId: f.owner.principalId,
    registeredClientId: f.owner.registeredClientId, isCurrent: () => registrationLive});
  const call = (input: HeadlessExternalUserInputRequest["input"], current = () => replyLive) => questions.execute({version, operation, input}, registration, current);
  let traps = 0;
  const proxy = new Proxy({}, {getPrototypeOf() {traps++; return Object.prototype;}, ownKeys() {traps++; return [];}});
  const getter = Object.defineProperty({}, "version", {enumerable: true, get() {traps++; return version;}});
  for (const raw of [proxy, getter]) {
    assert(!(await questions.execute(raw as never, registration, () => true)).result.ok);
    assert(!(await questions.executeApp(raw as never, {organizationId: registration.organizationId,
      principalId: registration.principalId, key: {}, isCurrent: () => true})).result.ok);
  }
  assert.equal(traps, 0); assert.equal(policyCalls, 0); assert.equal((await assembly.inspect()).phase, "empty");
  const prepared = await call({action: "prepare", hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId,
    idempotencyKey: randomUUID(), templateId: "data-licenses"});
  assert(prepared.result.ok && prepared.result.value.kind === "prepared"); const requestKey = prepared.result.value.requestKey;
  await call({action: "begin", hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId, requestKey, templateId: "data-licenses"});
  await tick(); replyLive = false;
  const pending = await call({action: "status", hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId, requestKey}, () => true);
  assert(pending.result.ok && pending.result.value.kind === "pending"); const question = pending.result.value.question;
  const app = {organizationId: f.owner.organizationId, principalId: f.owner.principalId, key: {}, isCurrent: () => appLive};
  foreign = true;
  assert(!(await questions.executeApp({version, operation, input: {action: "read", target: question.target}}, app)).result.ok);
  foreign = false;
  const accepted = await questions.executeApp({version, operation, input: {action: "answer", answer: {
    version: HEADLESS_USER_INPUT_VERSION, target: question.target, kind: "answer", values: [{fieldId: "licenses", value: "all"}]}}}, app);
  assert(accepted.result.ok && accepted.result.value.kind === "acknowledged");
  await tick(); await tick();
  const result = await call({action: "result", target: question.target}, () => true);
  assert(result.result.ok && result.result.value.kind === "resolved");
  appLive = false; assert(!accepted.canPublish()); registrationLive = false; assert(!result.canPublish());
  assert.equal((await assembly.inspect()).phase, "idle"); assert.equal(f.state.reads + f.state.forwards + f.state.policies + f.state.reviews, 0);
});
