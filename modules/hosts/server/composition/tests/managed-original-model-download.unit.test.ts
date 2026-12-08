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
async function fixture(t: TestContext, legacy = false) {
  const platform = createInMemoryStructuredDocumentStore(); let serial = 0;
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
  let starts = 0, generic = 0, results = 0, cancels = 0;
  let hook: ((stage: string) => void | Promise<void>) | undefined, ownedHook: (() => Promise<void>) | undefined;
  const owned = platform.runInOwnedTransaction!;
  platform.runInOwnedTransaction = async function (...args) {await ownedHook?.(); return Reflect.apply(owned, platform, args);};
  const contexts = {getCurrentOrganizationContext: () => context};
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
      let issued = false; const id = request.requestId!;
      return {async start() {issued = true; starts++; await hook?.("start"); return {requestId: id, status: "running"};},
        async read() {await hook?.("read"); return record(id);},
        async readCompleted() {results++; await hook?.("completed"); return completed();},
        async cancel() {cancels++; return {requestId: id, cancelled: false, status: "running"};},
        isSettled: () => physical, async refreshSettlement() {return physical;}, releaseUnused: () => !issued};
    }} : {}),
  };
  const completion: ModelDownloadCompletionPort = {async readCompletedModelDownload(id) {
    assert.ok(records.has(id)); results++; await hook?.("completed"); return completed();}};
  const reconciler = new OwnedTaskReconcilerService({setTimeout: (() => ({unref() {}})) as never, clearTimeout: (() => {}) as never});
  t.after(() => reconciler.stopObservation());
  const ambient = createLocalModelRegistryAdapter({rootDirectory, filePath: rootDirectory + "/models.json", discovery: {enabled: false},
    documents: createOrganizationContextStructuredDocumentStore(platform, contexts)});
  const options = {platform, contexts, placement: createTenantPlacementConfig({mode: "pooled"}), rootDirectory, taskReconciler: reconciler,
    runtimeTasks: runtime, completion, modelRegistry: ambient, now: () => at, isHostCurrent: () => open};
  const feature = composeManagedModelDownloads(options);
  const models = (organizationId = identity.organizationId) => createLocalModelRegistryAdapter({rootDirectory, filePath: rootDirectory + "/models.json",
    documents: platform.forOrganization(organizationId), discovery: {enabled: false}});
  return {feature, options, platform, organizations, identity, other, reconciler, initial, runtime, models,
    context(value: OrganizationRequestContext | undefined) {context = value;}, hook(value: typeof hook) {hook = value;},
    ownedHook(value: typeof ownedHook) {ownedHook = value;}, retire() {open = false;}, finish() {physical = true;},
    async revoke() {await organizations.memberships.saveMembership({...membership, status: "suspended"});},
    facts: () => ({starts, generic, results, cancels})};
}

test("Managed queued and imperative calls share original ownership and fixed-organization records", async t => {
  const f = await fixture(t), result = await f.feature.download.execute(command());
  assert.equal(result.model.localPath, "/synthetic/cache/model"); assert.equal(f.facts().starts, 1); assert.equal(f.facts().generic, 0);
  const rows = (await f.feature.tasks.list({workspaceId, includeCompleted: true})).activities;
  assert.equal(rows.length, 1); assert.equal("localPath" in rows[0].model!, false);
  assert.equal((await f.models().readRecordedModel!(workspaceId, "model.1"))?.metadata?.note, "A");
  assert.equal(await f.models(f.other).readRecordedModel!(workspaceId, "model.1"), undefined);
  assert.equal(f.reconciler.status.pending, 1); f.finish(); await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
});

test("the same record ID in another active organization cannot replace original model data", async t => {
  const f = await fixture(t); await f.feature.download.execute(command());
  f.context({...f.initial, organizationId: f.other, requestId: "request.B"});
  await f.feature.download.execute({...command(), metadata: {note: "B"}});
  assert.equal((await f.models().readRecordedModel!(workspaceId, "model.1"))?.metadata?.note, "A");
  assert.equal((await f.models(f.other).readRecordedModel!(workspaceId, "model.1"))?.metadata?.note, "B");
  assert.equal((await f.feature.tasks.list({workspaceId, includeCompleted: true})).activities.length, 1);
});

test("a changed request cannot publish another actor's ACK but original custody survives", async t => {
  const f = await fixture(t); f.hook(stage => {if (stage === "start") f.context({...f.initial, organizationId: f.other});});
  await assert.rejects(f.feature.tasks.start(command())); assert.equal(f.facts().starts, 1); assert.equal(f.reconciler.status.pending, 1);
  f.hook(undefined); f.context({...f.initial, requestId: "request.A-next"});
  const rows = (await f.feature.tasks.list({workspaceId, includeCompleted: true})).activities; assert.equal(rows.length, 1);
  assert.equal((await f.feature.tasks.complete({workspaceId, requestId: rows[0].requestId})).activity.model?.modelRecordId, "model.1");
});

test("ambient changes during completion cannot redirect an acknowledged metadata write", async t => {
  const f = await fixture(t), id = (await f.feature.tasks.start(command())).activity.requestId;
  f.hook(stage => {if (stage === "completed") f.context({...f.initial, organizationId: f.other});});
  await assert.rejects(f.feature.tasks.complete({workspaceId, requestId: id}));
  assert.equal((await f.models().readRecordedModel!(workspaceId, "model.1"))?.metadata?.note, "A");
  assert.equal(await f.models(f.other).readRecordedModel!(workspaceId, "model.1"), undefined);
  f.hook(undefined); f.context({...f.initial, requestId: "request.A-next"});
  assert.equal((await f.feature.tasks.complete({workspaceId, requestId: id})).activity.model?.modelRecordId, "model.1");
  assert.equal(f.facts().results, 1);
});

test("stored permission is rechecked inside the original owned metadata transaction", async t => {
  const f = await fixture(t), id = (await f.feature.tasks.start(command())).activity.requestId, entered = deferred(), held = deferred();
  f.ownedHook(async () => {entered.release(); await held.promise;});
  const completing = f.feature.tasks.complete({workspaceId, requestId: id}); const denied = assert.rejects(completing);
  await entered.promise; await f.revoke(); held.release(); await denied;
  assert.equal(await f.models().readRecordedModel!(workspaceId, "model.1"), undefined);
});

test("foreign, readonly, active and absent context inputs are refused before effects", async t => {
  const f = await fixture(t);
  await assert.rejects(f.feature.tasks.start(command(), {organizationId: f.other, principalId: f.initial.principalId, modelWriteAuthorized: true}));
  await assert.rejects(f.feature.tasks.start(command(), {modelWriteAuthorized: false}));
  let getters = 0;
  await assert.rejects(f.feature.tasks.start(command(), {get principalId() {getters++; return f.initial.principalId;}}));
  f.context(undefined); await assert.rejects(f.feature.download.execute(command())); assert.equal(getters, 0);
  assert.equal(f.facts().starts + f.facts().generic, 0);
  const missing = composeManagedModelDownloads({...f.options, platform: undefined});
  await assert.rejects(missing.tasks.start(command())); assert.equal(f.facts().starts + f.facts().generic, 0);
});

test("legacy issue uses its fixed actor even when ambient scope changes during native start", async t => {
  const f = await fixture(t, true); f.hook(stage => {if (stage === "legacy-start") f.context({...f.initial, organizationId: f.other});});
  await assert.rejects(f.feature.tasks.start(command())); assert.equal(f.facts().generic, 1);
  f.hook(undefined); f.context({...f.initial, requestId: "request.A-next"});
  const rows = (await f.feature.tasks.list({workspaceId, includeCompleted: true})).activities; assert.equal(rows.length, 1);
  await f.feature.tasks.complete({workspaceId, requestId: rows[0].requestId});
  assert.equal((await f.models().readRecordedModel!(workspaceId, "model.1"))?.modelId, "synthetic/model");
  assert.equal(await f.models(f.other).readRecordedModel!(workspaceId, "model.1"), undefined);
});

test("legacy imperative completion preserves the existing full result", async t => {
  const f = await fixture(t, true), result = await f.feature.download.execute(command());
  assert.equal(result.download.localPath, "/synthetic/cache/model"); assert.equal(result.model.localPath, result.download.localPath);
  assert.equal(f.facts().generic, 1); assert.equal(f.facts().results, 1);
});

test("a lost private legacy start reply retains its original unknown custody", async t => {
  const f = await fixture(t, true);
  f.hook(stage => {if (stage === "legacy-start") throw new Error("Synthetic lost start reply");});
  await assert.rejects(f.feature.tasks.start(command()));
  assert.equal(f.facts().generic, 1); assert.equal(f.reconciler.status.pending, 1);
  assert.deepEqual((await f.feature.tasks.list({workspaceId, includeCompleted: true})).activities, []);
  await f.reconciler.reconcileNow(); await f.reconciler.settleAfterRuntimeStop(["python"]);
  assert.equal(f.reconciler.status.pending, 1);
  await assert.rejects(f.feature.tasks.list({workspaceId, includeCompleted: true}));
  assert.equal(f.facts().generic, 1); assert.equal(f.facts().results, 0);
});

test("host retirement stops business publication without treating status as physical completion", async t => {
  const f = await fixture(t), id = (await f.feature.tasks.start(command())).activity.requestId;
  f.retire(); await assert.rejects(f.feature.tasks.read({workspaceId, requestId: id}));
  await f.reconciler.settleAfterRuntimeStop(["python"]); assert.equal(f.reconciler.status.pending, 1);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
});
