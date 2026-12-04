import assert from "node:assert/strict";
import test from "node:test";
import {approvedSystemOperationFixture} from "./headless-approved-system-operations.fixture";
import {composeApprovedHeadlessSystemOperations} from "../headlessApprovedSystemOperations";

for (const storage of ["Core", "SQLite"] as const) for (const [mode, channel] of [["whole-plan", "app-popup"], ["each-change", "authenticated-chat"]] as const) {
  test(`${storage} exact stored ${mode}/${channel} approval reaches original execution and one protected publication`, async t => {
    const f = await approvedSystemOperationFixture(t, storage);
    try {
      assert.deepEqual(await f.operations.run(f.query, f.current), {result: {kind: "denied"}});
      assert.ok((await f.submit()).ok);
      assert.deepEqual(await f.operations.run(f.query, f.current), {result: {kind: "denied"}}); assert.deepEqual(f.operationState.calls, []);
      assert.ok((await f.decide(mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}, channel)).ok);
      const completed = await f.operations.run(f.query, f.current); assert.equal(completed.result.kind, "completed", JSON.stringify(completed.result));
      if (completed.result.kind !== "completed") return;
      assert.equal(completed.result.outcome, "succeeded"); assert.equal(completed.result.reference.lifecycle.state, "active-stopped");
      let sends = 0; assert.equal(await completed.publishIfCurrent?.(() => {sends++; return true;}), true); assert.equal(sends, 1);
      assert.equal(await completed.publishIfCurrent?.(() => {sends++; return true;}), false); assert.equal(sends, 1);
      const calls = f.operationState.calls.length, replayed = await f.operations.run(f.query, f.current);
      assert.deepEqual(replayed.result, {...completed.result, kind: "replayed"}); assert.equal(f.operationState.calls.length, calls);
      assert.equal(await replayed.publishIfCurrent?.(() => {sends++; return true;}), true); assert.equal(sends, 2);
      const revoked = await f.decide({kind: "revoke"}, channel, 2); assert.ok(revoked.ok);
      assert.equal(await replayed.publishIfCurrent?.(() => {sends++; return true;}), false);
      assert.deepEqual(await f.operations.run(f.query, f.current), {result: {kind: "denied"}}); assert.equal(f.operationState.calls.length, calls);
    } finally {await f.cleanup();}
  });
}

for (const storage of ["Core", "SQLite"] as const) {
  test(`${storage} explicit stable-read mode verifies exact original evidence through point-only owners`, async t => {
    const f = await approvedSystemOperationFixture(t, storage, "Managed", "stable-reads");
    try {
      assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"})).ok);
      const result = await f.operations.run(f.query, f.current); assert.equal(result.result.kind, "completed", JSON.stringify(result.result));
      let sends = 0; assert.equal(await result.publishIfCurrent?.(() => {sends++; return true;}), true); assert.equal(sends, 1);
    } finally {await f.cleanup();}
  });
  test(`${storage} channel withdrawal hides completed results without repeating effects`, async t => {
    const f = await approvedSystemOperationFixture(t, storage);
    try {
      assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"})).ok);
      const result = await f.operations.run(f.query, f.current); assert.equal(result.result.kind, "completed");
      const count = f.operationState.calls.length; f.approvalState.channel = false; let sends = 0;
      assert.equal(await result.publishIfCurrent?.(() => {sends++; return true;}), false); assert.equal(sends, 0);
      assert.deepEqual(await f.operations.run(f.query, f.current), {result: {kind: "denied"}}); assert.equal(f.operationState.calls.length, count);
      assert.ok(f.approvalState.disclosures >= 2);
    } finally {await f.cleanup();}
  });
}

test("foreign, stale, substituted, expired and active step queries never supply a command", async t => {
  const f = await approvedSystemOperationFixture(t, "Core");
  try {
    assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"})).ok);
    let traps = 0; const active = () => {traps++; throw Error("PRIVATE");};
    for (const query of [{...f.query, step: 2}, {...f.query, approvalRevision: 1}, {...f.query, request: f.effect.request},
      {...f.query, target: {...f.target, fingerprint: "f".repeat(64)}},
      {...f.query, target: {...f.target, scope: {...f.target.scope, principalId: "another.principal"}}},
      new Proxy({}, {ownKeys: active, getPrototypeOf: active}), Object.defineProperty({}, "target", {enumerable: true, get: active})])
      assert.deepEqual(await f.operations.run(query, f.current), {result: {kind: "denied"}});
    assert.equal(traps, 0); assert.deepEqual(f.operationState.calls, []);
    f.approvalState.offset = 24 * 60 * 60 * 1000;
    assert.deepEqual(await f.operations.run(f.query, f.current), {result: {kind: "denied"}}); assert.deepEqual(f.operationState.calls, []);
  } finally {await f.cleanup();}
});

test("publication configuration must be explicit and have its distinct disclosure guard", async t => {
  const f = await approvedSystemOperationFixture(t, "Core");
  try {
    for (const configuration of [{...f.configuration, publication: undefined}, {...f.configuration, publication: "unknown"},
      {...f.configuration, publication: "stable-reads"}, {...f.configuration, canDisclose: undefined}])
      assert.throws(() => composeApprovedHeadlessSystemOperations(configuration as never));
    assert.deepEqual(f.operationState.calls, []);
  } finally {await f.cleanup();}
});

test("a retried serialized publication never repeats evidence checks or sends", async t => {
  const f = await approvedSystemOperationFixture(t, "Core"), marker = Error("controlled publication rollback"); let retry = false, attempts = 0;
  const documents = {...f.platform, async runInOwnedTransaction<T>(work: Parameters<NonNullable<typeof f.platform.runInOwnedTransaction>>[0], check: () => void): Promise<T> {
    if (retry) {
      retry = false;
      try {await f.platform.runInOwnedTransaction!(async owner => {attempts++; await work(owner); throw marker;}, check);}
      catch (error) {if (error !== marker) throw error;}
      attempts++;
    }
    return f.platform.runInOwnedTransaction!(work, check) as Promise<T>;
  }};
  const operations = composeApprovedHeadlessSystemOperations({...f.configuration, documents});
  try {
    assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"})).ok);
    const result = await operations.run(f.query, f.current); assert.equal(result.result.kind, "completed");
    const effects = f.operationState.calls.length; let sends = 0; retry = true;
    assert.equal(await result.publishIfCurrent?.(() => {sends++; return true;}), false); assert.equal(attempts, 2); assert.equal(sends, 1);
    assert.equal(await result.publishIfCurrent?.(() => {sends++; return true;}), false); assert.equal(sends, 1); assert.equal(f.operationState.calls.length, effects);
  } finally {operations.closeAdmission(); await operations.waitForIdle(); await f.cleanup();}
});

test("shutdown drains an in-flight publication and denies its late send", async t => {
  const f = await approvedSystemOperationFixture(t, "Core"); let pause = false, reached!: () => void, release!: () => void;
  const observed = new Promise<void>(resolve => {reached = resolve;}), gate = new Promise<void>(resolve => {release = resolve;}),
    operations = composeApprovedHeadlessSystemOperations({...f.configuration, async canDisclose(...args) {
      const allowed = await f.configuration.canDisclose(...args); if (pause) {reached(); await gate;} return allowed;
    }});
  try {
    assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"})).ok);
    const result = await operations.run(f.query, f.current); assert.equal(result.result.kind, "completed");
    let sends = 0; pause = true; const delivery = result.publishIfCurrent!(() => {sends++; return true;}); await observed;
    operations.closeAdmission(); let idle = false; const drained = operations.waitForIdle().then(() => {idle = true;});
    await Promise.resolve(); assert.equal(idle, false); release(); assert.equal(await delivery, false); await drained; assert.equal(sends, 0);
  } finally {release(); operations.closeAdmission(); await operations.waitForIdle(); await f.cleanup();}
});

test("changed original result evidence denies publication and replay without new execution", async t => {
  const f = await approvedSystemOperationFixture(t, "SQLite");
  try {
    assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"})).ok);
    const result = await f.operations.run(f.query, f.current); assert.equal(result.result.kind, "completed");
    const partition = f.platform.forOrganization(f.scope.organizationId), rows = await partition.listDocuments("headless/system-operations/original-results");
    assert.equal(rows.length, 1); await partition.writeDocument(rows[0].namespace, rows[0].key, rows[0].value, {expectedRevision: 1});
    let sends = 0; const count = f.operationState.calls.length;
    assert.equal(await result.publishIfCurrent?.(() => {sends++; return true;}), false); assert.equal(sends, 0);
    const replayed = await f.operations.run(f.query, f.current); assert.notEqual(replayed.result.kind, "completed"); assert.notEqual(replayed.result.kind, "replayed");
    assert.equal(f.operationState.calls.length, count);
  } finally {await f.cleanup();}
});
