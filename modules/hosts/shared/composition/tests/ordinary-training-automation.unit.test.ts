import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import test from "node:test";
import {OrdinaryTrainingAutomation} from "../ordinaryTrainingAutomation";
import {DurableAutomationAdmissionService} from "../../../../application/services/headless-automation/durable-automation-admission.service";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../../adapters/persistence/headless-automation";
import {createSqliteStructuredDocumentStore, migrateLocalSqliteDatabase} from "../../../../adapters/persistence/sqlite/sqlite-database";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {DurableAutomationAdmissionPort, HeadlessAutomationInvocation, HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";
import type {ModelTrainingResult} from "../../../../contracts/model";

const ack = Object.freeze({runId: "synthetic-run", status: "queued"} as const);
const deliver = async (outcome: Parameters<OrdinaryTrainingAutomation["start"]>[2] extends (arg: infer T) => any ? T : never) => {
  if (outcome.kind === "failed") throw outcome.error; return outcome.acknowledgement;
};
function deferred() {let resolve!: () => void; const promise = new Promise<void>(done => {resolve = done;}); return {promise, resolve};}
function fixture(db?: DatabaseSync) {
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  if (db) migrateLocalSqliteDatabase(db);
  const documents = db ? createSqliteStructuredDocumentStore(db) : createInMemoryStructuredDocumentStore();
  const state = createStructuredAutomationAdmissionStateAdapter({documents, hostIncarnationId: host, isHostCurrent: () => true});
  const admission = new DurableAutomationAdmissionService({hostIncarnationId: host, state, isAdmissionReady: () => true});
  const owner: HeadlessAutomationOwner = {hostIncarnationId: host, organizationId: createOrganizationId("ordinary-training"),
    workspaceId: createWorkspaceId("ordinary-training"), principalId: "synthetic", registeredClientId: "synthetic-client",
    automationId: randomUUID(), isCurrent: () => true};
  const task = {starts: 0, observations: 0, done: false};
  const invocation: HeadlessAutomationInvocation<ModelTrainingResult> = {
    async invoke() {assert.equal(this, invocation); task.starts++; return ack;},
    async isSettled() {assert.equal(this, invocation); task.observations++; return task.done;},
  };
  return {admission, owner, task, invocation, normal: new OrdinaryTrainingAutomation(admission)};
}

for (const backend of ["memory", "sqlite"] as const) test(`${backend}: queued ACK is not completion; original cleanup alone releases capacity`, async () => {
  const db = backend === "sqlite" ? new DatabaseSync(":memory:") : undefined;
  try {
    const f = fixture(db); assert.deepEqual(await f.normal.start(f.owner, f.invocation, deliver), ack);
    assert.equal((await f.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
    await assert.rejects(f.normal.start(f.owner, f.invocation, deliver)); assert.equal(f.task.starts, 1);
    assert.equal(await f.normal.observeOriginalSettlement(), false);
    f.task.done = true; assert.equal(await f.normal.observeOriginalSettlement(), true);
    const next = await f.admission.acquire({...f.owner, automationId: randomUUID()}); assert.equal(next.kind, "admitted");
    if (next.kind === "admitted") assert.equal(await next.lease.retire(), "retired");
    assert.equal(await f.normal.observeOriginalSettlement(), true); assert.equal(f.task.starts, 1);
  } finally {db?.close();}
});

test("Original queued acknowledgement and no model content reaches delivery", async () => {
  const f = fixture(); let writes = 0;
  for (const value of [{...ack, logs: ["not a start acknowledgement"]}, {runId: ack.runId, status: "succeeded"},
    Object.defineProperty({}, "runId", {enumerable: true, get() {writes++; return ack.runId;}})]) {
    const next = fixture(); next.invocation.invoke = async () => value as ModelTrainingResult;
    await assert.rejects(next.normal.start(next.owner, next.invocation, deliver));
    assert.equal((await next.admission.acquire({...next.owner, automationId: randomUUID()})).kind, "busy");
  }
  assert.equal(writes, 0); assert.equal(f.task.starts, 0);
});

test("Whole delivery frame stays occupied even after native completion", async () => {
  const f = fixture(), entered = deferred(), release = deferred(); f.task.done = true;
  const started = f.normal.start(f.owner, f.invocation, async outcome => {
    entered.resolve(); await release.promise; return deliver(outcome);
  });
  await entered.promise;
  assert.equal(await f.normal.observeOriginalSettlement(), false);
  await assert.rejects(f.normal.start(f.owner, f.invocation, deliver));
  assert.equal((await f.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
  release.resolve(); await started; assert.equal(await f.normal.observeOriginalSettlement(), true);
});

test("Revoked disclosure does not erase original custody or grant a result", async () => {
  const f = fixture(); let active = true; const owner = {...f.owner, isCurrent: () => active};
  await assert.rejects(f.normal.start(owner, f.invocation, async () => {active = false; throw new Error("Synthetic denial");}));
  assert.equal(await f.normal.observeOriginalSettlement(), false);
  f.task.done = true; assert.equal(await f.normal.observeOriginalSettlement(), true);
  assert.equal(f.task.starts, 1);
});

test("Malformed original settlement is not normalized into a physical fact", async () => {
  for (const proof of [true, {then(done: (value: boolean) => void) {done(true);}}, Promise.resolve("true")]) {
    const f = fixture(); f.invocation.isSettled = (() => proof) as never;
    assert.deepEqual(await f.normal.start(f.owner, f.invocation, deliver), ack);
    assert.equal(await f.normal.observeOriginalSettlement(), false);
    assert.equal((await f.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
  }
});

test("Unknown acquisition acknowledgement is never retried or treated as unused", async () => {
  let acquired = 0;
  const admission: DurableAutomationAdmissionPort = {async acquire() {acquired++; throw new Error("Synthetic lost ACK");}};
  const f = fixture(), normal = new OrdinaryTrainingAutomation(admission);
  await assert.rejects(normal.start(f.owner, f.invocation, deliver));
  await assert.rejects(normal.start(f.owner, f.invocation, deliver));
  assert.equal(await normal.observeOriginalSettlement(), false); assert.equal(acquired, 1); assert.equal(f.task.starts, 0);
});

test("Original invocation then hooks are not executed or delivered", async () => {
  const f = fixture(); let hooks = 0; const promise = Promise.resolve(ack);
  Object.defineProperty(promise, "then", {get() {hooks++; throw new Error("Synthetic hook");}});
  f.invocation.invoke = (() => promise) as never;
  await assert.rejects(f.normal.start(f.owner, f.invocation, deliver));
  assert.equal(hooks, 0); assert.equal(await f.normal.observeOriginalSettlement(), false);
});

test("Original runtime failure reaches only the business delivery guard", async () => {
  const f = fixture(), error = new Error("Synthetic insufficient memory"); let delivered = 0;
  f.invocation.invoke = async () => {throw error;};
  await assert.rejects(f.normal.start(f.owner, f.invocation, async outcome => {
    delivered++; assert.equal(outcome.kind, "failed"); return deliver(outcome);
  }), value => value === error);
  assert.equal(delivered, 1); assert.equal(await f.normal.observeOriginalSettlement(), false);
  f.task.done = true; assert.equal(await f.normal.observeOriginalSettlement(), true);
});

test("Changed original method cannot be used to retire prior training", async () => {
  const f = fixture(); await f.normal.start(f.owner, f.invocation, deliver);
  f.invocation.isSettled = async () => true;
  assert.equal(await f.normal.observeOriginalSettlement(), false);
  assert.equal((await f.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
});

test("Uncertain retirement exception is not retried and cannot reissue work", async () => {
  const f = fixture(); let retires = 0, calls = 0;
  const admission: DurableAutomationAdmissionPort = {async acquire() {return {kind: "admitted", lease: {
    async call(invocation) {calls++; return {kind: "settled", value: await invocation.invoke()};},
    async retire() {retires++; throw new Error("Synthetic lost retirement ACK");},
  }};}};
  const normal = new OrdinaryTrainingAutomation(admission);
  await normal.start(f.owner, f.invocation, deliver);
  assert.equal(await normal.observeOriginalSettlement(), false);
  assert.equal(await normal.observeOriginalSettlement(), false);
  await assert.rejects(normal.start(f.owner, f.invocation, deliver));
  assert.equal(retires, 1); assert.equal(calls, 1);
});

test("Malformed call ACK cannot publish even an original queued value", async () => {
  for (const result of [{kind: "busy"}, {kind: "not-dispatched"}, {kind: "unconfirmed", extra: true},
    {kind: "settled", value: {...ack}}]) {
    const f = fixture(); let delivered = 0;
    const admission: DurableAutomationAdmissionPort = {async acquire() {return {kind: "admitted", lease: {
      async call(invocation) {await invocation.invoke(); return result as never;}, async retire() {return "unconfirmed";},
    }};}};
    await assert.rejects(new OrdinaryTrainingAutomation(admission).start(f.owner, f.invocation, async outcome => {
      delivered++; return deliver(outcome);
    }));
    assert.equal(delivered, 0);
  }
});

test("Retirement observation and a new start cannot overlap", async () => {
  const f = fixture(), entered = deferred(), release = deferred(); let retires = 0, calls = 0;
  const admission: DurableAutomationAdmissionPort = {async acquire() {return {kind: "admitted", lease: {
    async call(invocation) {calls++; return {kind: "settled", value: await invocation.invoke()};},
    async retire() {retires++; entered.resolve(); await release.promise; return "retired";},
  }};}};
  const normal = new OrdinaryTrainingAutomation(admission);
  await normal.start(f.owner, f.invocation, deliver);
  const retirement = normal.observeOriginalSettlement(); await entered.promise;
  await assert.rejects(normal.start(f.owner, f.invocation, deliver));
  assert.equal(await normal.observeOriginalSettlement(), false);
  release.resolve(); assert.equal(await retirement, true); assert.equal(retires, 1); assert.equal(calls, 1);
});
