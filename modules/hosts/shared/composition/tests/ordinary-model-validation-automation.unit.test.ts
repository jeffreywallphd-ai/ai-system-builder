import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import test from "node:test";
import {OrdinaryValidationAutomation, OrdinaryTrainingAutomation} from "../ordinaryTrainingAutomation";
import {DurableAutomationAdmissionService} from "../../../../application/services/headless-automation/durable-automation-admission.service";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../../adapters/persistence/headless-automation";
import {createSqliteStructuredDocumentStore, migrateLocalSqliteDatabase} from "../../../../adapters/persistence/sqlite/sqlite-database";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {DurableAutomationAdmissionPort, HeadlessAutomationInvocation, HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";
import type {ValidateModelResult} from "../../../../contracts/model";

const ack = Object.freeze({requestId: "synthetic-validation", modelRecordId: "model.1", status: "unknown"} as const);
const deliver = async (outcome: Parameters<OrdinaryValidationAutomation["start"]>[2] extends (arg: infer T) => any ? T : never) => {
  if (outcome.kind === "failed") throw outcome.error; return outcome.acknowledgement;
};
function deferred() {let resolve!: () => void; const promise = new Promise<void>(done => {resolve = done;}); return {promise, resolve};}
function fixture(db?: DatabaseSync) {
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  if (db) migrateLocalSqliteDatabase(db);
  const documents = db ? createSqliteStructuredDocumentStore(db) : createInMemoryStructuredDocumentStore();
  const state = createStructuredAutomationAdmissionStateAdapter({documents, hostIncarnationId: host, isHostCurrent: () => true});
  const admission = new DurableAutomationAdmissionService({hostIncarnationId: host, state, isAdmissionReady: () => true});
  const owner: HeadlessAutomationOwner = {hostIncarnationId: host, organizationId: createOrganizationId("ordinary-validation"),
    workspaceId: createWorkspaceId("ordinary-validation"), principalId: "synthetic", registeredClientId: "synthetic-client",
    automationId: randomUUID(), isCurrent: () => true};
  const task = {starts: 0, observations: 0, done: false};
  const invocation: HeadlessAutomationInvocation<ValidateModelResult> = {
    async invoke() {assert.equal(this, invocation); task.starts++; return ack;},
    async isSettled() {assert.equal(this, invocation); task.observations++; return task.done;},
  };
  return {admission, owner, task, invocation, normal: new OrdinaryValidationAutomation(admission)};
}

for (const backend of ["memory", "sqlite"] as const) test(`${backend}: validation start acknowledgement retains exclusive capacity until original settlement`, async () => {
  const db = backend === "sqlite" ? new DatabaseSync(":memory:") : undefined;
  try {
    const f = fixture(db); assert.deepEqual(await f.normal.start(f.owner, f.invocation, deliver), ack);
    assert.equal((await f.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
    assert.equal(await f.normal.observeOriginalSettlement(), false); assert.equal(f.task.starts, 1);
    f.task.done = true; assert.equal(await f.normal.observeOriginalSettlement(), true);
    const next = await f.admission.acquire({...f.owner, automationId: randomUUID()}); assert.equal(next.kind, "admitted");
    if (next.kind === "admitted") assert.equal(await next.lease.retire(), "retired");
    assert.equal(f.task.starts, 1);
  } finally {db?.close();}
});

test("validation acknowledgement allows only the exact queued metadata shape", async () => {
  let hooks = 0;
  for (const value of [{...ack, report: "not a start acknowledgement"}, {...ack, status: "valid"},
      {requestId: ack.requestId, status: "unknown"}, {...ack, requestId: ".."}, {...ack, modelRecordId: ""},
      Object.defineProperty({...ack}, "modelRecordId", {enumerable: true, get() {hooks++; return ack.modelRecordId;}}),
      // Native async return adoption probes `then` before this consumer runs.
      // Other property access must remain absent at the actual parser boundary.
      new Proxy(ack, {get(_target, key) {if (key === "then") return undefined; hooks++; throw new Error("No proxy hook.");}})]) {
    const f = fixture(); f.invocation.invoke = async () => value as ValidateModelResult;
    await assert.rejects(f.normal.start(f.owner, f.invocation, deliver));
    assert.equal((await f.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
  }
  assert.equal(hooks, 0);
});

test("the whole validation delivery frame remains exclusive after native completion", async () => {
  const f = fixture(), entered = deferred(), release = deferred(); f.task.done = true;
  const pending = f.normal.start(f.owner, f.invocation, async outcome => {entered.resolve(); await release.promise; return deliver(outcome);});
  await entered.promise;
  try {
    assert.equal(await f.normal.observeOriginalSettlement(), false);
    assert.equal((await f.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
  } finally {release.resolve();}
  await pending; assert.equal(await f.normal.observeOriginalSettlement(), true);
});

test("denied validation disclosure retains its original owner without retrying the model", async () => {
  const f = fixture(); await assert.rejects(f.normal.start(f.owner, f.invocation, async () => {throw new Error("Access withdrawn.");}));
  assert.equal(await f.normal.observeOriginalSettlement(), false); assert.equal(f.task.starts, 1);
  f.task.done = true; assert.equal(await f.normal.observeOriginalSettlement(), true); assert.equal(f.task.starts, 1);
});

test("capture the next original invocation before awaiting the previous original retirement", async () => {
  const f = fixture(); let gate: ReturnType<typeof deferred> | undefined; const entered = deferred();
  f.invocation.isSettled = async () => {if (gate) {entered.resolve(); await gate.promise;} return f.task.done;};
  await f.normal.start(f.owner, f.invocation, deliver); f.task.done = true; gate = deferred();
  let replacements = 0;
  const next: HeadlessAutomationInvocation<ValidateModelResult> = {invoke: async () => ack, isSettled: async () => false};
  const pending = f.normal.start({...f.owner, automationId: randomUUID()}, next, deliver);
  await entered.promise;
  next.invoke = async () => {replacements++; return ack;}; gate.resolve();
  await assert.rejects(pending); assert.equal(replacements, 0);
});

test("training and validation share exclusive admission while retaining their own acknowledgement contracts", async () => {
  const f = fixture(); await f.normal.start(f.owner, f.invocation, deliver);
  const training = new OrdinaryTrainingAutomation(f.admission); let starts = 0;
  const invocation = {invoke: async () => {starts++; return {runId: "training.after-validation", status: "queued" as const};}, isSettled: async () => true};
  const trainingDelivery = async (outcome: Parameters<OrdinaryTrainingAutomation["start"]>[2] extends (arg: infer T) => any ? T : never) => {
    if (outcome.kind === "failed") throw outcome.error; return outcome.acknowledgement;
  };
  await assert.rejects(training.start({...f.owner, automationId: randomUUID()}, invocation, trainingDelivery)); assert.equal(starts, 0);
  f.task.done = true; assert.equal(await f.normal.observeOriginalSettlement(), true);
  assert.equal((await training.start({...f.owner, automationId: randomUUID()}, invocation, trainingDelivery)).status, "queued");
  assert.equal(starts, 1); assert.equal(await training.observeOriginalSettlement(), true);
});
