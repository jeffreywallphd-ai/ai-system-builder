import assert from "node:assert/strict";
import test from "node:test";
import {buildPreparationFixture, request} from "./headless-system-build-preparation.fixture";

const forbidden = {ok: false, code: "headless.forbidden"}, unavailable = {ok: false, code: "headless.unavailable"};
test("prepares reproducibly from original-shaped metadata and immutable trusted configuration, without effects", async () => {
  const f = buildPreparationFixture(); f.profile.availableCapabilities.push("late.caller-mutation");
  const one = await f.execute(), two = await f.execute(); assert.ok(one.ok, JSON.stringify(one)); assert.deepEqual(one, two);
  assert.equal(f.state.reads, 6); assert.equal(f.state.opens, 2);
  assert.deepEqual(one.value.profile, {id: "local-desktop", label: "This computer", deploymentProfile: "local-desktop"});
  assert.deepEqual(one.value.summary, {instanceCount: 4, bindingCount: 2, resourceCount: 0, revisionNumber: 1});
  assert.equal(one.value.proposal.request.input.baseRecordRevision, 1); assert.equal(one.value.proposal.request.input.idempotencyKey, request.input.idempotencyKey);
  assert.doesNotMatch(JSON.stringify(one), /toolchain|late.caller|availableCapabilities|permittedTrustLevels|PRIVATE/);
  assert.ok(Object.isFrozen(one.value) && Object.isFrozen(f.state.profileSeen));
});
test("requires original existing build permissions before opening any metadata", async () => {
  for (const field of ["live", "allowed", "buildAllowed"] as const) {
    const f = buildPreparationFixture(); f.state[field] = false; assert.deepEqual(await f.execute(), forbidden); assert.equal(f.state.opens, 0);
  }
  const f = buildPreparationFixture(); f.deps.buildAccess.authorize = async () => ({}) as never;
  assert.deepEqual(await f.execute(), forbidden); assert.equal(f.state.opens, 0);
});
test("binds current host, actor, client, workspace and strict synchronous liveness", async () => {
  for (const patch of [{hostIncarnationId: "a0f56a75-9488-43cb-b4c1-44e56d7e7594"}, {clientId: "not-a-client"},
    {context: {...buildPreparationFixture().authority.context, principalId: "unsafe\nprincipal"}},
    {context: {...buildPreparationFixture().authority.context, workspaceId: "workspace.foreign"}}]) {
    const f = buildPreparationFixture(); Object.assign(f.authority, patch); assert.equal((await f.execute()).ok, false); assert.equal(f.state.opens, 0);
  }
  for (const fence of [() => undefined, () => Promise.resolve(true), () => Promise.reject(Error("PRIVATE")), () => {throw Error("PRIVATE");}]) {
    const f = buildPreparationFixture(); Object.assign(f.authority, {isCurrent: fence}); assert.deepEqual(await f.execute(), forbidden); assert.equal(f.state.opens, 0);
  }
});
test("denies stale or unavailable saved versions and failed original implementation readiness", async () => {
  for (const field of ["revision", "current", "archived", "ready"] as const) {
    const f = buildPreparationFixture(); Object.assign(f.state, {[field]: field === "revision" ? 2 : field === "archived"});
    assert.deepEqual(await f.execute(), {ok: false, code: field === "revision" || field === "current" ? "headless.stale" : "headless.not-ready"});
  }
  const f = buildPreparationFixture(); f.state.onRead = () => {if (f.state.reads === 3) f.state.revision++;};
  assert.deepEqual(await f.execute(), {ok: false, code: "headless.stale"});
});
test("observes exact model and asset references, preserves model permission and rechecks resources", async () => {
  const f = buildPreparationFixture(); f.state.resources = [{kind: "model-record", instanceId: "node.model", modelRecordId: "model.recorded"},
    {kind: "asset-reference", instanceId: "node.source", reference: {kind: "resource", id: "resource.recorded"}}];
  const reply = await f.execute(); assert.ok(reply.ok, JSON.stringify(reply)); assert.equal(reply.value.summary.resourceCount, 2);
  assert.deepEqual(reply.value.proposal.request.input.resources, f.state.resources); assert.ok(reply.value.requiredScopes.includes("model:read"));
  assert.ok(f.checked.some(scopes => scopes.includes("model:read")));
  const missing = buildPreparationFixture(); missing.state.resources = f.state.resources; missing.state.skipObserver = true;
  assert.deepEqual(await missing.execute(), unavailable);
  const denied = buildPreparationFixture(); denied.state.resources = f.state.resources; denied.state.resourceAllowed = false;
  assert.equal((await denied.execute()).ok, false);
  await assert.rejects(f.state.retained!(request.input.workspaceId, f.state.resources[0]!));
});
test("captures original methods before policy waits and rejects authority mutation at every read", async () => {
  const f = buildPreparationFixture(); let changed = false;
  f.state.onPolicy = () => {if (!changed) {changed = true; f.deps.getInputs = () => assert.fail("Replacement factory"); f.deps.digest = () => assert.fail("Replacement digest");}};
  assert.ok((await f.execute()).ok);
  for (const read of [1, 2, 3]) for (const loss of ["live", "allowed", "actor", "method"] as const) {
    const g = buildPreparationFixture(); g.state.onRead = () => {if (g.state.reads !== read) return;
      if (loss === "live" || loss === "allowed") g.state[loss] = false;
      if (loss === "actor") Object.assign(g.authority.context, {principalId: "principal.changed"});
      if (loss === "method") Object.assign(g.authority, {isCurrent: () => true});};
    assert.deepEqual(await g.execute(), forbidden, `${read}/${loss}`);
  }
});
test("never invokes Proxy traps or getters, never accepts a wire-shaped substitute or leaked failure", async () => {
  let effects = 0;
  const f = buildPreparationFixture(); assert.equal((await f.execute(new Proxy(request, {ownKeys() {effects++; return [];}}))).ok, false);
  const g = buildPreparationFixture(); g.state.ownerOverride = Object.defineProperty({}, "execute", {get() {effects++; return () => {};}});
  assert.deepEqual(await g.execute(), unavailable); assert.equal(effects, 0);
  for (const transform of [(value: any) => ({...value, operation: "systems.lifecycle-inputs"}), (value: any) => ({...value, private: "PRIVATE"}),
    () => ({ok: false, code: "headless.forbidden", message: "PRIVATE"}), (value: any) => ({ok: true, value: {...value.value, systemId: "system.foreign"}})]) {
    const h = buildPreparationFixture(); h.state.transform = transform; assert.deepEqual(await h.execute(), unavailable);
  }
});
test("copies original replies before later policy callbacks and binds every input to the preparation digest", async () => {
  const f = buildPreparationFixture(); let held: any;
  f.state.transform = value => {held = value; return value;};
  f.state.onPolicy = () => {if (held) held.value.bindingCount = 999;};
  const one = await f.execute(); assert.ok(one.ok); assert.equal(one.value.summary.bindingCount, 2);
  const g = buildPreparationFixture(); const two = await g.execute({...request, input: {...request.input, idempotencyKey: "7539807a-c45b-4a32-b131-7a88f7927a17"}});
  assert.ok(two.ok); assert.notEqual(two.value.proposal.sourceFingerprint, one.value.proposal.sourceFingerprint);
});
test("a changed dependency set during preparation cannot produce an approval request", async () => {
  const f = buildPreparationFixture(); f.state.onRead = () => {if (f.state.reads === 2) f.state.resources = [{kind: "model-record", instanceId: "node.model", modelRecordId: "model.changed"}];};
  assert.deepEqual(await f.execute(), {ok: false, code: "headless.stale"});
});
test("abandoned asynchronous resource checks cannot qualify, including a concurrent resource-cap overflow", async () => {
  for (const count of [1, 65]) {
    const f = buildPreparationFixture(); let release!: () => void;
    const gate = new Promise<void>(resolve => {release = resolve;}), pending: Promise<unknown>[] = [];
    f.deps.resourceAccess.authorize = async () => gate;
    f.state.transform = value => {
      if (!pending.length) for (let index = 0; index < count; index++) pending.push(f.state.retained!(request.input.workspaceId,
        {instanceId: `node.${index}`, kind: "model-record", modelRecordId: "model.recorded"}).catch(() => {}));
      return value;
    };
    try {assert.deepEqual(await f.execute(), unavailable);} finally {release(); await Promise.all(pending);}
  }
});
test("digest configuration must be synchronous and return an exact finite digest", async () => {
  for (const digest of [() => "not-a-digest", () => Promise.resolve("a".repeat(64)), () => Promise.reject(Error("PRIVATE"))]) {
    const f = buildPreparationFixture(); Object.assign(f.deps, {digest}); assert.deepEqual(await f.execute(), unavailable);
  }
});
