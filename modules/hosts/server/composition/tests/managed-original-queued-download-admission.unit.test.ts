import {randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {DurableAutomationAdmissionService} from "../../../../application/services/headless-automation/durable-automation-admission.service";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../../adapters/persistence/headless-automation";
import {createSqliteStructuredDocumentStore, migrateLocalSqliteDatabase} from "../../../../adapters/persistence/sqlite/sqlite-database";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import type {HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";
import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {createInMemoryStructuredDocumentStore, createOrganizationContextStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createLocalModelRegistryAdapter} from "../../../../adapters/persistence/model";
import {initializeLocalIdentityProfile} from "../../../../adapters/security/local-identity";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {OwnedTaskReconcilerService} from "../../../../application/services/runtime/owned-task-reconciler.service";
import type {RuntimeTaskRegistryPort} from "../../../../application/ports/runtime";
import type {ModelDownloadCompletionPort} from "../../../../application/ports/model";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {createOrganizationId, type OrganizationRequestContext} from "../../../../contracts/organization";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {TaskType} from "../../../../contracts/runtime";
import {composeManagedModelDownloads} from "../composeManagedModelDownloads";

const workspaceId = createWorkspaceId("workspace.managed-download"), at = "2026-12-07T00:00:00.000Z";
const command = () => ({workspaceId, provider: "huggingface" as const, modelId: "synthetic/model", modelRecordId: "model.1",
  revision: "a".repeat(40), metadata: {note: "A"}});
const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
async function fixture(t: TestContext, legacy = false, backend: "memory" | "sqlite" = "memory", mode: "normal" | "unknown" | "wrong-ack" = "normal") {
  const db = backend === "sqlite" ? new DatabaseSync(":memory:") : undefined;
  if (db) migrateLocalSqliteDatabase(db);
  t.after(() => db?.close());
  const platform = db ? createSqliteStructuredDocumentStore(db) : createInMemoryStructuredDocumentStore(); let serial = 0;
  const identity = await initializeLocalIdentityProfile({documents: platform, organizationDisplayName: "Synthetic",
    principalDisplayName: "Synthetic", now: () => at, createId: () => "synthetic." + ++serial});
  const organizations = createStructuredOrganizationRepositories(platform), other = createOrganizationId("org.synthetic-other");
  const organization = await organizations.organizations.readOrganization(identity.organizationId), membership = await organizations.memberships.readMembership(identity);
  assert.ok(organization); assert.ok(membership);
  await organizations.organizations.saveOrganization({...organization, organizationId: other});
  await organizations.memberships.saveMembership({...membership, organizationId: other});
  const rootDirectory = "/synthetic/managed-download";
  for (const organizationId of [identity.organizationId, other]) {
    await createLocalWorkspaceRepository({rootDirectory, documents: platform.forOrganization(organizationId)}).saveWorkspace({workspaceId,
      organizationId, displayName: "Synthetic", status: "active", createdAt: at, updatedAt: at});
  }
  const initial = {organizationId: identity.organizationId, principalId: identity.principalId, requestId: "request.A"};
  let context: OrganizationRequestContext | undefined = initial, open = true, physical = false;
  let starts = 0, generic = 0, results = 0, cancels = 0, prepared = 0, contextReads = 0;
  let hook: ((stage: string) => void | Promise<void>) | undefined, ownedHook: (() => Promise<void>) | undefined;
  const owned = platform.runInOwnedTransaction!;
  platform.runInOwnedTransaction = async function (...args) {await ownedHook?.(); return Reflect.apply(owned, platform, args);};
  const contexts = {getCurrentOrganizationContext() {contextReads++; return context;}};
  const records = new Map<string, Parameters<RuntimeTaskRegistryPort["startTask"]>[0]>();
  const record = (requestId: string) => ({requestId, workspaceId, taskType: TaskType.MODEL_DOWNLOAD, status: "succeeded" as const, concurrencyClass: "io" as const});
  const completed = () => ({provider: "transformers" as const, modelId: "synthetic/model", revision: "a".repeat(40),
    downloaded: true, fromCache: false, localPath: "/synthetic/cache/model"});
  const runtime: RuntimeTaskRegistryPort = {
    async startTask(request) {assert.equal(this, runtime); generic++; await hook?.("legacy-start");
      const requestId = "legacy." + ++serial; records.set(requestId, request); return {requestId, status: "running"};},
    async getTaskStatus(requestId) {if (!records.has(requestId)) throw new Error("No generic adoption"); return record(requestId);},
    async cancelTask(requestId) {if (!records.has(requestId)) throw new Error("No generic adoption"); cancels++; return {requestId, cancelled: false, status: "running"};},
    async listTasks() {return {tasks: [...records.keys()].map(record)};},
    ...(!legacy ? {async prepareModelDownloadTask(request: Parameters<NonNullable<RuntimeTaskRegistryPort["prepareModelDownloadTask"]>>[0]) {
      prepared++; await hook?.("prepare"); if (mode === "unknown") throw new Error("Lost synthetic preparation reply.");
      let issued = false; const id = request.requestId!;
      return {async start() {issued = true; starts++; await hook?.("start"); return {requestId: mode === "wrong-ack" ? "foreign" : id, status: "running"};},
        async read() {await hook?.("read"); return record(id);},
        async readCompleted() {results++; await hook?.("completed"); return completed();},
        async cancel() {cancels++; await hook?.("cancel"); return {requestId: id, cancelled: false, status: "running"};},
        isSettled: () => physical, async refreshSettlement() {return physical;}, releaseUnused: () => !issued};
    }} : {}),
  };
  const completion: ModelDownloadCompletionPort = {async readCompletedModelDownload(id) {
    assert.ok(records.has(id)); results++; await hook?.("completed"); return completed();}};
  const reconciler = new OwnedTaskReconcilerService({setTimeout: (() => ({unref() {}})) as never, clearTimeout: (() => {}) as never});
  t.after(() => reconciler.stopObservation());
  const ambient = createLocalModelRegistryAdapter({rootDirectory, filePath: rootDirectory + "/models.json", discovery: {enabled: false},
    documents: createOrganizationContextStructuredDocumentStore(platform, contexts)});
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  const state = createStructuredAutomationAdmissionStateAdapter({documents: platform, hostIncarnationId: host, isHostCurrent: () => true});
  const admission = new DurableAutomationAdmissionService({hostIncarnationId: host, state, isAdmissionReady: () => true});
  const ordinaryQueuedDownloadAdmission = {admission, hostIncarnationId: host, registeredClientId: "normal-managed-download"};
  const options = {ordinaryQueuedDownloadAdmission, platform, contexts, placement: createTenantPlacementConfig({mode: "pooled"}), rootDirectory, taskReconciler: reconciler,
    runtimeTasks: runtime, completion, modelRegistry: ambient, now: () => at, isHostCurrent: () => open};
  const feature = composeManagedModelDownloads(options);
  const models = (organizationId = identity.organizationId) => createLocalModelRegistryAdapter({rootDirectory, filePath: rootDirectory + "/models.json",
    documents: platform.forOrganization(organizationId), discovery: {enabled: false}});
  return {feature, options, platform, organizations, identity, other, reconciler, initial, runtime, models, host, admission,
    context(value: OrganizationRequestContext | undefined) {context = value;}, hook(value: typeof hook) {hook = value;},
    ownedHook(value: typeof ownedHook) {ownedHook = value;}, retire() {open = false;}, finish() {physical = true;},
    async revoke() {await organizations.memberships.saveMembership({...membership, status: "suspended"});},
    facts: () => ({starts, generic, results, cancels, prepared, contextReads})};
}

function externalOwner(f: Awaited<ReturnType<typeof fixture>>): HeadlessAutomationOwner {
  return {hostIncarnationId: f.host, registeredClientId: "external-client", organizationId: f.identity.organizationId,
    principalId: f.identity.principalId, workspaceId, automationId: randomUUID(), isCurrent: () => true};
}

for (const backend of ["memory", "sqlite"] as const) test(`${backend}: normal Managed queued download retains the shared slot through result registration and original completion`, async t => {
  const f = await fixture(t, false, backend), started = await f.feature.tasks.start(command());
  assert.equal(started.activity.status, "running"); assert.equal(f.facts().starts, 1);
  assert.equal((await f.admission.acquire(externalOwner(f))).kind, "busy");
  const request = {workspaceId, requestId: started.activity.requestId};
  const result = await f.feature.tasks.complete(request);
  assert.equal(result.activity.model?.modelRecordId, "model.1"); assert.equal("localPath" in result.activity.model!, false);
  assert.equal((await f.models().readRecordedModel!(workspaceId, "model.1"))?.metadata?.note, "A");
  assert.equal(await f.models(f.other).readRecordedModel!(workspaceId, "model.1"), undefined);
  assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), false);
  f.context(undefined); f.finish(); await f.reconciler.reconcileNow(); const reads = f.facts().contextReads;
  assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), true);
  assert.equal(f.facts().contextReads, reads); assert.equal(f.facts().generic, 0); assert.equal(f.facts().starts, 1);
  const next = await f.admission.acquire(externalOwner(f)); assert.equal(next.kind, "admitted");
  if (next.kind === "admitted") assert.equal(await next.lease.retire(), "retired");
});

test("another automation denies Managed queued download before native preparation", async t => {
  const f = await fixture(t), active = await f.admission.acquire(externalOwner(f)); assert.equal(active.kind, "admitted");
  await assert.rejects(f.feature.tasks.start(command())); assert.equal(f.facts().prepared + f.facts().starts + f.facts().generic, 0);
  if (active.kind === "admitted") assert.equal(await active.lease.retire(), "retired");
});

test("caller edits during the initial policy wait cannot change the selected model or saved metadata", async t => {
  const f = await fixture(t), request = command(), read = f.platform.readDocument.bind(f.platform); let changed = false;
  f.platform.readDocument = async function <T>(namespace: string, key: string) {
    const result = await read<T>(namespace, key);
    if (!changed) {changed = true; request.modelId = "changed/model"; request.metadata.note = "Changed";}
    return result;
  };
  const start = await f.feature.tasks.start(request); assert.equal(changed, true);
  assert.equal(start.activity.modelId, "synthetic/model");
  await f.feature.tasks.complete({workspaceId, requestId: start.activity.requestId});
  assert.equal((await f.models().readRecordedModel!(workspaceId, "model.1"))?.metadata?.note, "A");
});

test("native completion cannot close a still-held original Start reply", async t => {
  const f = await fixture(t), entered = deferred(), held = deferred();
  f.hook(stage => {if (stage === "start") {entered.release(); return held.promise;}});
  const pending = f.feature.tasks.start(command()); await entered.promise;
  try {f.finish(); assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), false);
    assert.equal((await f.admission.acquire(externalOwner(f))).kind, "busy");}
  finally {held.release();}
  assert.equal((await pending).activity.modelId, "synthetic/model"); await f.reconciler.reconcileNow();
  assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), true); assert.equal(f.facts().starts, 1);
});

test("one shared host slot spans authenticated organization boundaries without sharing their model records", async t => {
  const f = await fixture(t), first = await f.feature.tasks.start(command());
  await f.feature.tasks.complete({workspaceId, requestId: first.activity.requestId});
  f.context({...f.initial, organizationId: f.other, requestId: "request.B"});
  assert.equal((await f.feature.tasks.list({workspaceId, includeCompleted: true})).activities.length, 0);
  await assert.rejects(f.feature.tasks.start({...command(), metadata: {note: "B"}})); assert.equal(f.facts().prepared, 1);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), true);
  const second = await f.feature.tasks.start({...command(), metadata: {note: "B"}});
  await f.feature.tasks.complete({workspaceId, requestId: second.activity.requestId});
  assert.equal(f.facts().starts, 2); assert.equal(f.facts().generic, 0);
  assert.equal((await f.models().readRecordedModel!(workspaceId, "model.1"))?.metadata?.note, "A");
  assert.equal((await f.models(f.other).readRecordedModel!(workspaceId, "model.1"))?.metadata?.note, "B");
});

test("private client replacement during native preparation prevents issue and closes only original unused work", async t => {
  const f = await fixture(t); f.hook(stage => {if (stage === "prepare") f.options.ordinaryQueuedDownloadAdmission.registeredClientId = "changed-client";});
  await assert.rejects(f.feature.tasks.start(command())); assert.equal(f.facts().starts + f.facts().generic, 0);
  assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), true);
});

test("changed request context cannot receive the original ACK or redirect its saved result", async t => {
  const f = await fixture(t); f.hook(stage => {if (stage === "start") f.context({...f.initial, organizationId: f.other, requestId: "request.foreign"});});
  await assert.rejects(f.feature.tasks.start(command())); assert.equal(f.facts().starts, 1);
  assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), false);
  assert.equal((await f.feature.tasks.list({workspaceId, includeCompleted: true})).activities.length, 0);
  f.hook(undefined); f.context({...f.initial, requestId: "request.A-next"});
  const rows = (await f.feature.tasks.list({workspaceId, includeCompleted: true})).activities; assert.equal(rows.length, 1);
  await f.feature.tasks.complete({workspaceId, requestId: rows[0].requestId});
  assert.equal(await f.models(f.other).readRecordedModel!(workspaceId, "model.1"), undefined);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), true);
  assert.equal(f.facts().starts, 1);
});

test("revoked disclosure cannot retire the running original download or grant new business access", async t => {
  const f = await fixture(t); f.hook(stage => stage === "start" ? f.revoke() : undefined);
  await assert.rejects(f.feature.tasks.start(command())); assert.equal(f.facts().starts, 1);
  assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), false);
  assert.equal((await f.admission.acquire(externalOwner(f))).kind, "busy");
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), true);
  await assert.rejects(f.feature.tasks.start(command())); assert.equal(f.facts().starts, 1);
});

test("Cancel retains its original frame until the private native reply closes", async t => {
  const f = await fixture(t), start = await f.feature.tasks.start(command()), entered = deferred(), held = deferred();
  f.hook(stage => {if (stage === "cancel") {entered.release(); return held.promise;}});
  const pending = f.feature.tasks.cancel({workspaceId, requestId: start.activity.requestId}); await entered.promise;
  try {f.finish(); assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), false);
    assert.equal((await f.admission.acquire(externalOwner(f))).kind, "busy");}
  finally {held.release();}
  assert.equal((await pending).cancelled, false); await f.reconciler.reconcileNow();
  assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), true); assert.equal(f.facts().cancels, 1);
});

test("unknown preparation stays retained; a wrong ACK needs the original native completion", async t => {
  for (const mode of ["unknown", "wrong-ack"] as const) {
    const f = await fixture(t, false, "memory", mode); await assert.rejects(f.feature.tasks.start(command()));
    assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), false);
    f.finish(); await f.reconciler.reconcileNow();
    assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), mode === "wrong-ack");
    assert.equal(f.facts().starts, Number(mode === "wrong-ack")); assert.equal(f.facts().generic, 0);
  }
});

test("configured unavailable native download denies legacy fallback", async t => {
  const f = await fixture(t, true); await assert.rejects(f.feature.tasks.start(command()));
  assert.equal(f.facts().starts + f.facts().generic, 0); assert.equal(await f.feature.observeOriginalOrdinaryQueuedDownloadSettlement(), true);
});

test("foreign authority, readonly write, missing workspace and active values deny before native work", async t => {
  const f = await fixture(t); let getters = 0;
  await assert.rejects(f.feature.tasks.start(command(), {organizationId: f.other}));
  await assert.rejects(f.feature.tasks.start(command(), {modelWriteAuthorized: false}));
  await assert.rejects(f.feature.tasks.start({...command(), workspaceId: createWorkspaceId("workspace.missing")}));
  await assert.rejects(f.feature.tasks.start({...command(), get modelId() {getters++; return "synthetic/model";}}));
  assert.equal(getters, 0); assert.equal(f.facts().starts + f.facts().prepared + f.facts().generic, 0);
  const next = await f.admission.acquire(externalOwner(f)); assert.equal(next.kind, "admitted");
  if (next.kind === "admitted") assert.equal(await next.lease.retire(), "retired");
});

