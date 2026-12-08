import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {OrdinaryDirectDownloadAutomation, OrdinaryDownloadAutomation} from "../ordinaryTrainingAutomation";
import {DurableAutomationAdmissionService} from "../../../../application/services/headless-automation/durable-automation-admission.service";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../../adapters/persistence/headless-automation";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createSqliteStructuredDocumentStore, migrateLocalSqliteDatabase} from "../../../../adapters/persistence/sqlite/sqlite-database";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {HeadlessAutomationOwner, HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";
import type {DownloadModelResult} from "../../../../contracts/model";

const workspaceId = createWorkspaceId("workspace.original-direct-download");
const ack: DownloadModelResult = {model: {workspaceId, modelRecordId: "model.1", displayName: "Synthetic",
  source: "huggingface", lifecycleStatus: "downloaded", artifactForm: "full-model", provider: "huggingface",
  modelId: "synthetic/model", localPath: "/synthetic/cache/model", createdAt: "2026-12-08T00:00:00.000Z", metadata: {note: "Private authorized result"}},
  download: {provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40), downloaded: true, fromCache: false, localPath: "/synthetic/cache/model"}};
const deliver = async (outcome: Parameters<OrdinaryDirectDownloadAutomation["start"]>[2] extends (arg: infer T) => any ? T : never) => {
  if (outcome.kind === "failed") throw outcome.error; return outcome.acknowledgement;
};
function fixture(db?: DatabaseSync) {
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  if (db) migrateLocalSqliteDatabase(db);
  const documents = db ? createSqliteStructuredDocumentStore(db) : createInMemoryStructuredDocumentStore();
  const state = createStructuredAutomationAdmissionStateAdapter({documents, hostIncarnationId: host, isHostCurrent: () => true});
  const admission = new DurableAutomationAdmissionService({hostIncarnationId: host, state, isAdmissionReady: () => true});
  const owner: HeadlessAutomationOwner = {hostIncarnationId: host, registeredClientId: "normal-download", principalId: "synthetic",
    organizationId: createOrganizationId("org.normal-download"), workspaceId: workspaceId, automationId: randomUUID(), isCurrent: () => true};
  const task = {starts: 0, physical: false};
  const invocation: HeadlessAutomationInvocation<DownloadModelResult> = {
    async invoke() {assert.equal(this, invocation); task.starts++; return ack;},
    async isSettled() {assert.equal(this, invocation); return task.physical;},
  };
  return {admission, owner, task, invocation, normal: new OrdinaryDirectDownloadAutomation(admission)};
}

for (const backend of ["memory", "sqlite"] as const) test(`${backend}: full direct result retains original model capacity until physical completion`, async () => {
  const db = backend === "sqlite" ? new DatabaseSync(":memory:") : undefined;
  try {
    const f = fixture(db), result = await f.normal.start(f.owner, f.invocation, deliver);
    assert.deepEqual(result, ack); assert.notEqual(result, ack); assert(Object.isFrozen(result.model));
    assert.equal(result.model.localPath, ack.model.localPath); assert.equal(result.model.metadata?.note, "Private authorized result");
    assert.equal((await f.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
    assert.equal(await f.normal.observeOriginalSettlement(), false); f.task.physical = true;
    assert.equal(await f.normal.observeOriginalSettlement(), true); assert.equal(f.task.starts, 1);
    const next = await f.admission.acquire({...f.owner, automationId: randomUUID()}); assert.equal(next.kind, "admitted");
    if (next.kind === "admitted") assert.equal(await next.lease.retire(), "retired");
  } finally {db?.close();}
});

test("full result cannot release the model while original delivery is held", async () => {
  const f = fixture(); f.task.physical = true;
  let entered!: () => void, release!: () => void;
  const ready = new Promise<void>(done => {entered = done;}), held = new Promise<void>(done => {release = done;});
  const pending = f.normal.start(f.owner, f.invocation, async outcome => {entered(); await held; return deliver(outcome);});
  await ready;
  try {assert.equal(await f.normal.observeOriginalSettlement(), false);
    assert.equal((await f.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");}
  finally {release();}
  assert.deepEqual(await pending, ack); assert.equal(await f.normal.observeOriginalSettlement(), true);
});

test("active, malformed or oversized private results refuse without exposing their content", async () => {
  let hooks = 0;
  const getter = Object.defineProperty({...ack.model}, "localPath", {enumerable: true, get() {hooks++; return "/synthetic/cache/model";}});
  const proxy = new Proxy(ack.download, {get() {hooks++; throw new Error("No caller hooks.");}});
  for (const value of [{...ack, extra: "unknown"}, {model: {...ack.model, extra: "unknown"}, download: ack.download},
    {...ack, model: {...ack.model, source: "synthetic-private-error-detail"}}, {...ack, model: {...ack.model, localPath: ""}},
    {...ack, download: {...ack.download, provider: "other"}}, {...ack, download: {...ack.download, modelId: "another/model"}},
    {...ack, download: {...ack.download, fromCache: "yes"}}, {...ack, download: {...ack.download, localPath: "x".repeat(2049)}},
    {model: getter, download: ack.download}, {model: ack.model, download: proxy}]) {
    const f = fixture(); f.invocation.invoke = async () => value as DownloadModelResult;
    await assert.rejects(f.normal.start(f.owner, f.invocation, deliver), error => error instanceof Error && !error.message.includes("synthetic-private-error-detail"));
    assert.equal((await f.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
  }
  assert.equal(hooks, 0);
});

test("queued and direct modes share capacity without changing their result contracts", async () => {
  const f = fixture(); await f.normal.start(f.owner, f.invocation, deliver);
  const queued = new OrdinaryDownloadAutomation(f.admission); let starts = 0;
  const invocation = {async invoke() {starts++; return {activity: {requestId: "queued.1", workspaceId, modelId: "synthetic/model", displayName: "Synthetic", status: "running" as const}};}, async isSettled() {return true;}};
  const publish = async (value: Parameters<OrdinaryDownloadAutomation["start"]>[2] extends (arg: infer T) => any ? T : never) => {
    if (value.kind === "failed") throw value.error; return value.acknowledgement;
  };
  await assert.rejects(queued.start({...f.owner, automationId: randomUUID()}, invocation, publish)); assert.equal(starts, 0);
  f.task.physical = true; assert.equal(await f.normal.observeOriginalSettlement(), true);
  assert.equal((await queued.start({...f.owner, automationId: randomUUID()}, invocation, publish)).activity.requestId, "queued.1");
  assert.equal(starts, 1); assert.equal(await queued.observeOriginalSettlement(), true);
});

