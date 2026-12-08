import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {OrdinaryDownloadAutomation, OrdinaryValidationAutomation} from "../ordinaryTrainingAutomation";
import {DurableAutomationAdmissionService} from "../../../../application/services/headless-automation/durable-automation-admission.service";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../../adapters/persistence/headless-automation";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createSqliteStructuredDocumentStore, migrateLocalSqliteDatabase} from "../../../../adapters/persistence/sqlite/sqlite-database";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {HeadlessAutomationOwner, HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";
import type {StartModelDownloadTaskResult} from "../../../../contracts/model";

const ack: StartModelDownloadTaskResult = {activity: {requestId: "original.download", workspaceId: createWorkspaceId("workspace.original-download"),
  modelId: "synthetic/model", displayName: "Synthetic", status: "running", startedAt: "2026-12-08T00:00:00.000Z"}};
const deliver = async (outcome: Parameters<OrdinaryDownloadAutomation["start"]>[2] extends (arg: infer T) => any ? T : never) => {
  if (outcome.kind === "failed") throw outcome.error; return outcome.acknowledgement;
};
function fixture(db?: DatabaseSync) {
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  if (db) migrateLocalSqliteDatabase(db);
  const documents = db ? createSqliteStructuredDocumentStore(db) : createInMemoryStructuredDocumentStore();
  const state = createStructuredAutomationAdmissionStateAdapter({documents, hostIncarnationId: host, isHostCurrent: () => true});
  const admission = new DurableAutomationAdmissionService({hostIncarnationId: host, state, isAdmissionReady: () => true});
  const owner: HeadlessAutomationOwner = {hostIncarnationId: host, registeredClientId: "normal-download", principalId: "synthetic",
    organizationId: createOrganizationId("org.normal-download"), workspaceId: ack.activity.workspaceId, automationId: randomUUID(), isCurrent: () => true};
  const task = {starts: 0, physical: false};
  const invocation: HeadlessAutomationInvocation<StartModelDownloadTaskResult> = {
    async invoke() {assert.equal(this, invocation); task.starts++; return ack;},
    async isSettled() {assert.equal(this, invocation); return task.physical;},
  };
  return {admission, owner, task, invocation, normal: new OrdinaryDownloadAutomation(admission)};
}

for (const backend of ["memory", "sqlite"] as const) test(`${backend}: original queued download ACK retains exclusive capacity`, async () => {
  const db = backend === "sqlite" ? new DatabaseSync(":memory:") : undefined;
  try {
    const f = fixture(db), result = await f.normal.start(f.owner, f.invocation, deliver);
    assert.deepEqual(result, ack); assert.notEqual(result, ack); assert(Object.isFrozen(result.activity));
    assert.equal((await f.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
    assert.equal(await f.normal.observeOriginalSettlement(), false); f.task.physical = true;
    assert.equal(await f.normal.observeOriginalSettlement(), true); assert.equal(f.task.starts, 1);
    const next = await f.admission.acquire({...f.owner, automationId: randomUUID()}); assert.equal(next.kind, "admitted");
    if (next.kind === "admitted") assert.equal(await next.lease.retire(), "retired");
  } finally {db?.close();}
});

test("terminal public activity is preserved but cannot supply native settlement", async () => {
  const f = fixture(); const completed = {...ack, activity: {...ack.activity, status: "failed" as const,
    error: {code: "model_download_failed", message: "The model download could not be completed.", retryable: false}}};
  f.invocation.invoke = async () => completed;
  assert.deepEqual(await f.normal.start(f.owner, f.invocation, deliver), completed);
  assert.equal(await f.normal.observeOriginalSettlement(), false);
  assert.equal((await f.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
});

test("malformed, active and oversized download acknowledgements refuse without caller hooks", async () => {
  let hooks = 0;
  const getter = Object.defineProperty({...ack.activity}, "modelId", {enumerable: true, get() {hooks++; return "synthetic/model";}});
  const proxy = new Proxy(ack.activity, {get() {hooks++; throw new Error("No proxy hooks.");}});
  for (const value of [{...ack, extra: "unknown"}, {activity: {...ack.activity, requestId: ".."}},
    {activity: {...ack.activity, workspaceId: ""}}, {activity: {...ack.activity, modelId: "x".repeat(2049)}},
    {activity: {...ack.activity, status: "valid"}}, {activity: {...ack.activity, raw: "private"}},
    {activity: getter}, {activity: proxy}]) {
    const f = fixture(); f.invocation.invoke = async () => value as StartModelDownloadTaskResult;
    await assert.rejects(f.normal.start(f.owner, f.invocation, deliver));
    assert.equal((await f.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
  }
  assert.equal(hooks, 0);
});

test("download and validation use the same exclusive service without sharing result contracts", async () => {
  const f = fixture(); await f.normal.start(f.owner, f.invocation, deliver);
  const validation = new OrdinaryValidationAutomation(f.admission); let validations = 0;
  const invocation = {async invoke() {validations++; return {requestId: "validation.1", modelRecordId: "model.1", status: "unknown" as const};}, async isSettled() {return true;}};
  const delivery = async (value: Parameters<OrdinaryValidationAutomation["start"]>[2] extends (arg: infer T) => any ? T : never) => {
    if (value.kind === "failed") throw value.error; return value.acknowledgement;
  };
  await assert.rejects(validation.start({...f.owner, automationId: randomUUID()}, invocation, delivery)); assert.equal(validations, 0);
  f.task.physical = true; assert.equal(await f.normal.observeOriginalSettlement(), true);
  assert.equal((await validation.start({...f.owner, automationId: randomUUID()}, invocation, delivery)).modelRecordId, "model.1");
  assert.equal(validations, 1); assert.equal(await validation.observeOriginalSettlement(), true);
});
