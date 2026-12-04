import assert from "node:assert/strict";
import test from "node:test";
import {productionOperationRootFixture} from "./headless-system-operation-root.fixture";
import {createDefaultSystemDeploymentPolicy} from "../composeSystemDeployment";

for (const kind of ["Desktop", "Managed"] as const) for (const storage of ["Core", "SQLite"] as const)
test(`${kind}/${storage} production Root separately approves original six-action lifecycle with real artifacts and retained SQLite data`, {timeout: 120000}, async t => {
  const f = await productionOperationRootFixture(t, kind, storage);
  try {
    let last: Awaited<ReturnType<typeof f.review>> | undefined, lastRevision = 0;
    for (const [index, [action, state]] of ([ ["install", "active-stopped"], ["start", "running"], ["stop", "active-stopped"],
      ["deactivate", "inactive-stopped"], ["activate", "active-stopped"], ["uninstall", "not-installed"] ] as const).entries()) {
      const before = {...f.counters}, r = await f.review(action);
      assert.equal(r.prepared.value.effects, "none"); assert.equal(r.prepared.value.approval, "required");
      assert.deepEqual(r.prepared.value.proposal.request.input.limits, createDefaultSystemDeploymentPolicy().quotas);
      assert.deepEqual(f.counters, before); assert.ok((await r.submit()).ok);
      assert.equal((await r.run(1)).ok, false); assert.deepEqual(f.counters, before, "Preparation and missing consent cannot allocate or retain data.");
      await r.decide(index % 2 ? {kind: "approve", mode: "each-change", step: 1} : {kind: "approve", mode: "whole-plan"},
        index % 2 ? "authenticated-chat" : "app-popup");
      const observed = await r.status(); assert.ok(observed.ok); lastRevision = observed.value.revision;
      const completed = await r.run(lastRevision); assert.ok(completed.ok, JSON.stringify(completed));
      assert.equal(completed.value.kind, "completed"); assert.equal(completed.value.operation, "systems.invoke-lifecycle");
      if (completed.value.outcome !== "succeeded") assert.fail(JSON.stringify({action, result: completed.value, counters: f.counters, diagnostics: await f.diagnostics()}));
      assert.equal(completed.value.reference.action, action);
      assert.equal(completed.value.reference.lifecycle.state, state); assert.equal(completed.value.reference.windowAuthority, "not-granted");
      const counts = {...f.counters}, replay = await r.run(lastRevision); assert.ok(replay.ok, JSON.stringify(replay));
      assert.equal(replay.value.kind, "replayed"); assert.deepEqual(replay.value.reference, completed.value.reference);
      assert.deepEqual(f.counters, counts); last = r;
    }
    assert.ok(last); assert.equal(f.counters.databaseProvision, 1); assert.equal(f.counters.databaseRetain, 1);
    assert.equal(f.counters.windows, 0);
    const membership = await f.repositories.memberships.readMembership(f.identity); assert.ok(membership);
    await f.repositories.memberships.saveMembership({...membership, status: "suspended"});
    assert.equal((await last.run(lastRevision)).ok, false); const counts = {...f.counters};
    await f.repositories.memberships.saveMembership(membership); assert.ok((await last.run(lastRevision)).ok);
    await f.withdraw(); assert.equal((await last.run(lastRevision)).ok, false); assert.deepEqual(f.counters, counts);
  } finally {await f.cleanup(); assert.equal(f.counters.databaseClosed, true);}
});
