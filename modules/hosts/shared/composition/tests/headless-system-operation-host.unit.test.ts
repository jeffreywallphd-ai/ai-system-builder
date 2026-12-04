import assert from "node:assert/strict";
import test from "node:test";
import {systemOperationHostFixture} from "./headless-system-operation-host.fixture";
import {captureHeadlessSystemOperationNativePorts, captureHeadlessSystemOperationHostConfiguration,
  composeOwnedHeadlessSystemOperationExecution} from "../headlessSystemOperationHost";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {parseHeadlessBuildPlanProposal, readHeadlessSystemResourceReference} from "../../../../contracts/headless";
import {operationHostCapabilities} from "./headless-system-operation-host.fixture";

for (const kind of ["Desktop", "Managed"] as const) for (const storage of ["Core", "SQLite"] as const)
for (const [mode, channel] of [["whole-plan", "app-popup"], ["each-change", "authenticated-chat"]] as const)
test(`${kind}/${storage} original ${mode}/${channel} owner separately approves, installs and replays without window authority`, async t => {
  const f = await systemOperationHostFixture(t, kind, storage);
  try {
    assert.equal(kind === "Desktop" ? f.desktop.allowSystemOperations : f.managed.allowSystemOperations, true);
    const plan = await f.review("install"), before = f.operationState.calls.length;
    assert.ok((await plan.submit()).ok);
    assert.deepEqual(f.operationState.calls.slice(before), [], "Approval preparation must be effect-free.");
    assert.equal((await plan.run())?.result.ok, false);
    assert.ok((await plan.decide(mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}, channel)).ok);
    const reply = await plan.run(); assert.ok(reply?.result.ok, JSON.stringify(reply?.result));
    assert.ok("operation" in reply.result.value && reply.result.value.operation === "systems.invoke-lifecycle");
    assert.equal(reply.result.value.kind, "completed"); assert.equal(reply.result.value.outcome, "succeeded");
    assert.equal(reply.result.value.reference.action, "install"); assert.equal(reply.result.value.reference.windowAuthority, "not-granted");
    let sends = 0; assert.equal(await reply.publishIfCurrent?.(() => {sends++; return true;}), true);
    const count = f.operationState.calls.length, replayed = await plan.run(); assert.ok(replayed?.result.ok);
    assert.deepEqual(replayed.result.value, {...reply.result.value, kind: "replayed"}); assert.equal(f.operationState.calls.length, count);
    assert.equal(await replayed.publishIfCurrent?.(() => {sends++; return true;}), true); assert.equal(sends, 2);
    assert.equal(await replayed.publishIfCurrent?.(() => {sends++; return true;}), false);
  } finally {await f.cleanup();}
});

for (const kind of ["Desktop", "Managed"] as const) for (const storage of ["Core", "SQLite"] as const)
test(`${kind}/${storage} six separately approved original actions preserve dedicated data and known historical results`, async t => {
  const f = await systemOperationHostFixture(t, kind, storage);
  try {
    for (const [action, state] of [["install", "active-stopped"], ["start", "running"], ["stop", "active-stopped"],
      ["deactivate", "inactive-stopped"], ["activate", "active-stopped"], ["uninstall", "not-installed"]] as const) {
      const plan = await f.review(action), before = f.operationState.calls.length;
      assert.ok((await plan.submit()).ok); assert.equal(f.operationState.calls.length, before);
      assert.ok((await plan.decide({kind: "approve", mode: "each-change", step: 1}, "authenticated-chat")).ok);
      const result = await plan.run(); assert.ok(result?.result.ok, JSON.stringify(result?.result));
      assert.ok("operation" in result.result.value && result.result.value.operation === "systems.invoke-lifecycle");
      assert.equal(result.result.value.outcome, "succeeded"); assert.equal(result.result.value.reference.action, action);
      assert.equal(result.result.value.reference.lifecycle.state, state); assert.equal(result.result.value.reference.windowAuthority, "not-granted");
      assert.equal(await result.publishIfCurrent?.(() => true), true);
    }
    assert.equal(f.operationState.calls.filter(name => name === "database.provision").length, 1);
    assert.equal(f.operationState.calls.filter(name => name === "database.retain").length, 1);
    const plan = await f.review("install"), input = plan.proposal.steps[0];
    assert.equal(parseHeadlessBuildPlanProposal({...plan.proposal, steps: [{...input, action: "rollback"}]}, f.host, operationHostCapabilities).ok, false);
  } finally {await f.cleanup();}
});

for (const kind of ["Desktop", "Managed"] as const)
test(`${kind} current request and original membership rights independently fence execution and result delivery`, async t => {
  const f = await systemOperationHostFixture(t, kind, "SQLite");
  try {
    const plan = await f.review("install"); assert.ok((await plan.submit()).ok);
    assert.ok((await plan.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
    f.hostState.operation = false;
    assert.equal((await plan.run())?.result.ok, false); assert.deepEqual(f.operationState.calls, []);
    f.hostState.operation = true;
    const result = await plan.run(); assert.ok(result?.result.ok, JSON.stringify(result?.result));
    const calls = f.operationState.calls.length, memberships = createStructuredOrganizationRepositories(f.platform).memberships,
      selected = {organizationId: f.scope.organizationId, principalId: f.scope.principalId}, membership = await memberships.readMembership(selected);
    assert.ok(membership); await memberships.saveMembership({...membership, status: "suspended"});
    let sends = 0; assert.equal(await result.publishIfCurrent?.(() => {sends++; return true;}), false);
    assert.equal(sends, 0); assert.equal((await plan.runAt(2))?.result.ok, false); assert.equal(f.operationState.calls.length, calls);
  } finally {await f.cleanup();}
});

test("native opt-in is passive, complete, own-data and detached from replacement configuration", async t => {
  const f = await systemOperationHostFixture(t, "Desktop", "Core");
  try {
    let traps = 0; const trap = () => {traps++; throw Error("PRIVATE");};
    for (const raw of [{}, {allowSystemOperations: true}, {systemOperationNativePorts: f.nativePorts},
      Object.create(f.configuration), {...f.configuration, systemOperationNativePorts: {...f.nativePorts, runtime: {}}},
      {...f.configuration, systemOperationNativePorts: {...f.nativePorts, getInputs: trap}},
      Object.defineProperty({...f.configuration}, "allowSystemOperations", {get: trap}),
      Object.defineProperty({...f.configuration}, "systemOperationNativePorts", {get: trap}),
      new Proxy({}, {ownKeys: trap, getPrototypeOf: trap})]) assert.equal(captureHeadlessSystemOperationNativePorts(raw), undefined);
    assert.equal(traps, 0); assert.deepEqual(f.operationState.calls, []);
    const options = {...f.configuration}, captured = captureHeadlessSystemOperationHostConfiguration(options); assert.ok(captured);
    options.systemOperationNativePorts = {...f.nativePorts, getHostPolicy: trap};
    assert.ok(Object.isFrozen(captured.profile)); assert.notEqual(captured.native.getHostPolicy, trap);
    assert.equal(traps, 0); assert.deepEqual(f.operationState.calls, []);
    const asyncPolicy = captureHeadlessSystemOperationNativePorts({...f.configuration,
      systemOperationNativePorts: {...f.nativePorts, async getHostPolicy() {throw Error("PRIVATE");}}});
    assert.ok(asyncPolicy); assert.throws(() => asyncPolicy.getHostPolicy(), /unavailable/);
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.deepEqual(f.operationState.calls, []);
  } finally {await f.cleanup();}
});

for (const kind of ["Desktop", "Managed"] as const)
test(`${kind} missing explicit native admission cannot submit or run an operational plan`, async t => {
  const f = await systemOperationHostFixture(t, kind, "Core", false);
  try {
    assert.equal(kind === "Desktop" ? f.desktop.allowSystemOperations : f.managed.allowSystemOperations, false);
    const plan = await f.review("install"); assert.equal((await plan.submit()).ok, false);
    assert.notEqual((await plan.runAt(2))?.result.ok, true); assert.deepEqual(f.operationState.calls, []);
  } finally {await f.cleanup();}
});

test("original resource authorization adds Model read permission only when required and never starts a model", async t => {
  const f = await systemOperationHostFixture(t, "Desktop", "Core"), effect = await f.operationRequest("install"), seen: string[][] = [];
  const execution = composeOwnedHeadlessSystemOperationExecution({rootDirectory: f.base.rootDirectory, profile: f.profile,
    definitionScope: "organization", native: f.nativePorts, async policy(_owner, selected, scope, scopes) {
      assert.deepEqual(scope, effect.target.scope); assert.deepEqual(selected, effect.request); seen.push([...scopes]);
      return !scopes.includes("model:read");
    }}, f.hostCurrent);
  try {
    // This form release has no resource bindings. Exercise the permission adapter
    // with a validated controlled reference instead of assuming a saved binding.
    const ordinary = readHeadlessSystemResourceReference({instanceId: "controlled.asset", kind: "asset-reference",
      reference: {kind: "asset-instance", id: "controlled.reference"}});
    await f.platform.runInOwnedTransaction!(async owner => {
      await execution.resourceAccess.authorize(owner, effect, f.scope.workspaceId, ordinary);
      assert.ok(!seen[0].includes("model:read"));
      await assert.rejects(() => execution.resourceAccess.authorize(owner, effect, f.scope.workspaceId,
        {kind: "model-record", instanceId: "bound.model", modelRecordId: "model.synthetic"}), /unavailable/);
      assert.ok(seen[1].includes("model:read"));
    }, () => {});
    assert.deepEqual(f.operationState.calls, []);
  } finally {await f.cleanup();}
});
