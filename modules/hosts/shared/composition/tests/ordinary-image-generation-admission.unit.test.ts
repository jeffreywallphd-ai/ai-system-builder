import assert from "node:assert/strict";
import {test} from "node:test";
import {AsyncLocalStorage} from "node:async_hooks";
import {randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {composeOrdinaryImageGeneration} from "../composeOrdinaryImageGeneration";
import {ImageGenerationTaskAuthorityService} from "../../../../application/services/image/image-generation-task-authority.service";
import {OwnedTaskReconcilerService} from "../../../../application/services/runtime/owned-task-reconciler.service";
import {DurableAutomationAdmissionService} from "../../../../application/services/headless-automation/durable-automation-admission.service";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../../adapters/persistence/headless-automation";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createSqliteStructuredDocumentStore, migrateLocalSqliteDatabase} from "../../../../adapters/persistence/sqlite/sqlite-database";
import {createComfyUiImageGenerationRuntimeAdapter} from "../../../../adapters/runtime/comfyui/createComfyUiImageGenerationRuntimeAdapter";
import {createRuntimeTaskRegistryRouter} from "../../../../adapters/runtime/createRuntimeTaskRegistryRouter";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import type {ApplicationRequestContext} from "../../../../application/ports";
import type {HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";
import type {RuntimeTaskRegistryPort} from "../../../../application/ports/runtime";

const request = {prompt: "synthetic image", model: "registered.model", width: 64, height: 64, steps: 1};
function fixture(db?: DatabaseSync, configured = true) {
  const contexts = new AsyncLocalStorage<ApplicationRequestContext>();
  const initial = {organizationId: createOrganizationId("org.original-image"), principalId: "synthetic.operator", workspaceId: createWorkspaceId("workspace.original-image")};
  const actor = () => contexts.getStore() ?? initial;
  let open = true, write = true, read = true, terminal = false, models = 0, submitted = 0;
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  if (db) migrateLocalSqliteDatabase(db);
  const documents = db ? createSqliteStructuredDocumentStore(db) : createInMemoryStructuredDocumentStore();
  const admission = new DurableAutomationAdmissionService({hostIncarnationId: host,
    state: createStructuredAutomationAdmissionStateAdapter({documents, hostIncarnationId: host, isHostCurrent: () => open}), isAdmissionReady: () => open});
  const image = createComfyUiImageGenerationRuntimeAdapter({supervisor: {async start() {}}, mapperOptions: {},
    client: {async submitPrompt() {submitted++;return {prompt_id: "original.image", number: 1};},
      async getQueue() {return {queue_pending: [], queue_running: terminal ? [] : [[0, "original.image"]]};},
      async getHistory() {return terminal ? {"original.image": {outputs: {image: {images: [{filename: "synthetic.png"}]}}}} : {};},
      async cancelPrompt() {return {cancelled: false};}}});
  const python: RuntimeTaskRegistryPort = {async startTask() {throw new Error("No Python fallback");},
    async getTaskStatus(requestId) {return {recordType: "not-found", requestId, status: "unknown", concurrencyClass: "unknown", error: {code: "runtime_task_not_found", message: "Synthetic missing task", retryable: false}};},
    async cancelTask(requestId) {return {requestId, cancelled: false, status: "unknown"};}, async listTasks() {return {tasks: []};}};
  const runtime = createRuntimeTaskRegistryRouter({image, python});
  const authority = new ImageGenerationTaskAuthorityService({organizationContextProvider: {getCurrentOrganizationContext: actor} as never,
    workspaceRepository: {readWorkspace: async (workspaceId: string) => ({workspaceId, status: "active"})} as never,
    workspaceAuthorization: {async authorizeWorkspaceOperation(input) {if (input.operation === "image-generation.read" ? !read : !write) throw new Error("Synthetic denied");}}});
  const reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  const configuration = {admission, hostIncarnationId: host, registeredClientId: "ordinary-image", getAuthoritativeContext: actor, isHostCurrent: () => open};
  const generation = {runtimeTaskRegistry: runtime, taskAuthority: authority, taskReconciler: reconciler,
    createRequestId: () => randomUUID(), modelCheckpointResolver: {async resolveCheckpoint() {models++;return {checkpoint: "synthetic.safetensors"};}}};
  const input = {generation, ...(configured ? {readOrdinaryAdmission: () => configuration} : {})};
  const feature = composeOrdinaryImageGeneration(input);
  const external: HeadlessAutomationOwner = {...initial, hostIncarnationId: host, registeredClientId: "external.agent", automationId: randomUUID(), isCurrent: () => true};
  return {feature, configuration, input, image, admission, initial, external, reconciler,
    run: <T>(operation: () => T, context: ApplicationRequestContext = initial) => contexts.run(context, operation),
    finish() {terminal = true;}, close() {open = false;}, denyWrite() {write = false;}, denyRead() {read = false;},
    counters: () => ({models, submitted})};
}

for (const backend of ["memory", "sqlite"] as const) test(`${backend}: original image work keeps the shared lane until actual native completion`, async () => {
  const db = backend === "sqlite" ? new DatabaseSync(":memory:") : undefined;
  try {
    const f = fixture(db), ack = await f.run(() => f.feature.normalGeneration.startImageGeneration(request, f.initial));
    assert.equal(ack.status, "queued"); assert.equal((await f.admission.acquire(f.external)).kind, "busy");
    await assert.rejects(f.run(() => f.feature.normalGeneration.startImageGeneration(request, f.initial)));
    assert.deepEqual(f.counters(), {models: 1, submitted: 1});
    assert.equal((await f.run(() => f.feature.normalGeneration.readImageGeneration(ack.requestId, f.initial))).status, "running");
    assert.equal((await f.run(() => f.feature.normalGeneration.cancelImageGeneration(ack.requestId, f.initial))).cancelled, false);
    assert.equal(await f.feature.observeOriginalImageSettlement!(), false); f.finish();
    assert.equal(await f.feature.observeOriginalImageSettlement!(), true);
    const next = await f.admission.acquire({...f.external, automationId: randomUUID()}); assert.equal(next.kind, "admitted");
    if (next.kind === "admitted") assert.equal(await next.lease.retire(), "retired");
    await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
  } finally {db?.close();}
});

test("an external owner denies normal image preparation before model lookup or submission", async () => {
  const f = fixture(), held = await f.admission.acquire(f.external); assert.equal(held.kind, "admitted");
  await assert.rejects(f.run(() => f.feature.normalGeneration.startImageGeneration(request, f.initial)));
  assert.deepEqual(f.counters(), {models: 0, submitted: 0});
  if (held.kind === "admitted") assert.equal(await held.lease.retire(), "retired");
});

test("current read/Stop permissions remain independent of native retirement", async () => {
  const f = fixture(), ack = await f.run(() => f.feature.normalGeneration.startImageGeneration(request, f.initial));
  f.denyWrite(); assert.equal((await f.run(() => f.feature.normalGeneration.readImageGeneration(ack.requestId, f.initial))).status, "running");
  await assert.rejects(f.run(() => f.feature.normalGeneration.cancelImageGeneration(ack.requestId, f.initial)));
  f.finish(); assert.equal(await f.feature.observeOriginalImageSettlement!(), true);
  f.denyRead(); await assert.rejects(f.run(() => f.feature.normalGeneration.readImageGeneration(ack.requestId, f.initial)));
  await f.reconciler.reconcileNow();
});

test("changed actor, host or private configuration refuses without model work", async () => {
  for (const mode of ["actor", "host", "configuration"] as const) {
    const f = fixture();
    if (mode === "host") f.close();
    if (mode === "configuration") f.input.readOrdinaryAdmission = () => ({...f.configuration});
    const context = mode === "actor" ? {...f.initial, principalId: "other.actor"} : f.initial;
    await assert.rejects(f.run(() => f.feature.normalGeneration.startImageGeneration(request, f.initial), context));
    assert.deepEqual(f.counters(), {models: 0, submitted: 0});
  }
});

test("unconfigured composition retains default public behavior", async () => {
  const f = fixture(undefined, false); assert.equal(f.feature.normalGeneration, f.feature.generation);
  const ack = await f.feature.normalGeneration.startImageGeneration(request, f.initial); assert.equal(ack.status, "queued");
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
});
