import assert from "node:assert/strict";
import {test as nodeTest, type TestContext} from "node:test";
import {AsyncLocalStorage} from "node:async_hooks";
import {randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {composeOrdinaryDatasetPreparation} from "../composeOrdinaryDatasetPreparation";
import {composeDesktopDatasetPreparationFeature} from "../../../desktop/composition/composeDesktopDatasetPreparationFeature";
import {composeManagedDatasetPreparationFeature} from "../../../server/composition/composeManagedDatasetPreparationFeature";
import {OwnedTaskReconcilerService} from "../../../../application/services/runtime/owned-task-reconciler.service";
import {DurableAutomationAdmissionService} from "../../../../application/services/headless-automation/durable-automation-admission.service";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../../adapters/persistence/headless-automation";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createSqliteStructuredDocumentStore, migrateLocalSqliteDatabase} from "../../../../adapters/persistence/sqlite/sqlite-database";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {TaskType, type StartRuntimeTaskRequest, type RuntimeTaskRecord} from "../../../../contracts/runtime";
import type {ApplicationRequestContext} from "../../../../application/ports";
import type {HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";
import type {PreparedRuntimeDatasetTask, RuntimeTaskRegistryPort} from "../../../../application/ports/runtime";
import type {ArtifactObjectStoragePort} from "../../../../application/ports/storage";
import type {PrepareTrainingDatasetFromArtifactsCommand} from "../../../../application/use-cases/prepare-training-dataset-from-artifacts.use-case";
import {createDesktopPrepareTrainingDatasetStartRequest} from "../../../../contracts/ipc";
import {createDesktopPrepareTrainingDatasetStartIpcHandler} from "../../../../adapters/transport/ipc-electron/dataset-preparation/registerDatasetPreparationIpc";
import {registerDatasetPreparationApiRoutes} from "../../../../adapters/transport/api-express/dataset-preparation/registerDatasetPreparationApiRoutes";
import {setExpressAuthContext} from "../../../../adapters/transport/api-express/security/expressAuthContext";
import {setExpressOrganizationContext} from "../../../../adapters/transport/api-express/security/expressOrganizationContext";

const test = (name: string, run: (t: TestContext) => Promise<void>) => nodeTest(name, {timeout: 10000}, run);
const command = (): PrepareTrainingDatasetFromArtifactsCommand => ({sourceArtifactIds: ["source.one"], recipe: {
  task: {taskType: "llm-instruction", textInputMode: "generate"}, normalization: {targetFormat: "markdown"},
  chunking: {strategy: "character", chunkSize: 500, chunkOverlap: 0}, generation: {mode: "qa", model: {provider: "transformers", modelId: "synthetic/model"}}},
  split: {trainRatio: 0.8, testRatio: 0.2}, output: {format: "jsonl", destinations: {local: {enabled: true}}}});
const row = '{"instruction":"When does the library close?","output":"At 6 PM.","sourceArtifactId":"source.one"}\n';
const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
type Host = "shared" | "desktop" | "managed";

async function fixture(t: TestContext, mode: Host = "shared", sqlite = false, configured = true, missingCapability = false) {
  const parent = resolve(".local-codex/t"); await mkdir(parent, {recursive: true}); const directory = await mkdtemp(join(parent, "normal-dataset-"));
  const canonical = await realpath(directory), identity = await stat(directory), prior = {TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR};
  process.env.TEMP = process.env.TMP = process.env.TMPDIR = directory;
  const contexts = new AsyncLocalStorage<ApplicationRequestContext>(), initial = {organizationId: createOrganizationId("org.normal-dataset"),
    principalId: "synthetic.operator", workspaceId: createWorkspaceId("workspace.normal-dataset")};
  const actor = () => contexts.getStore() ?? initial;
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  const db = sqlite ? new DatabaseSync(":memory:") : undefined; if (db) migrateLocalSqliteDatabase(db);
  const documents = db ? createSqliteStructuredDocumentStore(db) : createInMemoryStructuredDocumentStore();
  const reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  let open = true, permitted = true, native = false, terminal: RuntimeTaskRecord["status"] = "running";
  let request: StartRuntimeTaskRequest | undefined, taskId = "", warming = 0, starts = 0, prepares = 0, sources = 0, genericStarts = 0, workerUnavailable = false;
  let hook: ((stage: string) => Promise<void> | void) | undefined; const gates: ReturnType<typeof deferred>[] = [];
  let structuredSource = false;
  const saved = new Map<string, {descriptor: any; content: Uint8Array}>();
  const root = () => (request!.payload as any).runtime.runtimeWorkingDirectory as string;
  t.signal.addEventListener("abort", () => gates.forEach(g => g.release()), {once: true});
  t.after(async () => {
    gates.forEach(g => g.release()); native = true; reconciler.stopObservation();
    await reconciler.settleAfterRuntimeStop(["python"]);
    for (const [key, value] of Object.entries(prior)) {if (value === undefined) delete process.env[key]; else process.env[key] = value;}
    assert.equal(await realpath(directory), canonical); const now = await stat(directory); assert.equal(now.dev, identity.dev); assert.equal(now.ino, identity.ino);
    await rm(directory, {recursive: true, force: true}); db?.close();
  });
  const admission = new DurableAutomationAdmissionService({hostIncarnationId: host, isAdmissionReady: () => open,
    state: createStructuredAutomationAdmissionStateAdapter({documents, hostIncarnationId: host, isHostCurrent: () => open})});
  const configuration = {admission, hostIncarnationId: host, registeredClientId: "ordinary.dataset", getAuthoritativeContext: actor, isHostCurrent: () => open};
  const stage = async (value: StartRuntimeTaskRequest) => {request = value; taskId = value.requestId ?? randomUUID();
    await writeFile(join(root(), "dataset.jsonl"), row); await hook?.("start"); return {requestId: taskId, status: "queued" as const};};
  const status = (): RuntimeTaskRecord => ({requestId: taskId, workspaceId: initial.workspaceId, taskType: TaskType.DATASET_PREPARATION,
    status: terminal, concurrencyClass: "cpu-heavy", ...(terminal === "succeeded" ? {data: {outputs: [
      {name: "synthetic", role: "dataset", outputHandle: "dataset.jsonl", mediaType: "application/x-ndjson"}],
    summary: {sourceDocumentCount: 1, normalizedDocumentCount: 1, skippedDocumentCount: 0, chunkCount: 1,
      generatedExampleCount: 1, datasetRowCount: 1, trainRowCount: 1, testRowCount: 0}}} : {})});
  const cap: PreparedRuntimeDatasetTask = {async start() {assert.equal(this, cap); starts++; return stage(request!);},
    async read() {assert.equal(this, cap); await hook?.("read"); return status();},
    async cancel() {assert.equal(this, cap); await hook?.("cancel"); return {requestId: taskId, cancelled: true, status: "cancelled"};},
    isSettled() {assert.equal(this, cap); return native;}, async refreshSettlement() {assert.equal(this, cap); return native;}, releaseUnused() {return starts === 0;}};
  const runtime: RuntimeTaskRegistryPort = {async startTask(value) {genericStarts++; return stage(value);},
    async getTaskStatus() {return status();}, async cancelTask() {return {requestId: taskId, cancelled: false, status: "running"};}, async listTasks() {return {tasks: []};},
    async prepareDatasetTask(value, business) {prepares++; request = value; business.assertCurrent(); await business.assertAllowed(); await hook?.("prepare"); return workerUnavailable ? undefined : cap;}};
  if (missingCapability) runtime.prepareDatasetTask = undefined;
  const storage: ArtifactObjectStoragePort = {retrieveArtifact: (async (value: any) => {if (saved.has(value.key)) return {ok: true, value: saved.get(value.key)};
    sources++; await hook?.("source"); return {ok: true, value: {descriptor: {key: "source.one", mediaType: structuredSource ? "text/csv" : "text/markdown",
      metadata: {originalName: structuredSource ? "source.csv" : "source.md"}}, content: Buffer.from(structuredSource ?
        "instruction,output\nWhen does the library close?,At 6 PM.\n" : "The city library closes at 6 PM.")}};}) as ArtifactObjectStoragePort["retrieveArtifact"],
    async storeArtifact(value) {await hook?.("store"); assert.ok(value.descriptor.key); const descriptor = {...value.descriptor, key: value.descriptor.key};
      saved.set(descriptor.key, {descriptor, content: new Uint8Array(value.content as Uint8Array)}); return {ok: true, value: descriptor};},
    async hasArtifact(value) {return {ok: true, value: {exists: saved.has(value.key)}};}, async deleteArtifact(value) {return {ok: true, value: {deleted: saved.delete(value.key)}};}};
  const bindings = {async readArtifactStorageBindings() {return {ok: true, value: {bindings: [{workspaceId: initial.workspaceId, artifactId: "source.one", role: "primary",
    backing: {kind: "artifact-object", provider: "local-filesystem", locator: "source.one"}}]}} as any;},
    async upsertArtifactStorageBinding() {throw new Error("No source localization.");}, async deleteArtifactStorageBindings() {throw new Error("No source deletion.");}};
  const workspaceRepository = {async readWorkspace(workspaceId: any) {return {workspaceId, organizationId: initial.organizationId, status: "active"} as any;}};
  const workspaceAuthorization = {async authorizeWorkspaceOperation(value: any) {
    assert.equal(value.workspace.organizationId, initial.organizationId); assert.deepEqual(value.requiredScopes, ["artifact:read", "artifact:write"]);
    if (!permitted) throw new Error("Synthetic permission withdrawn."); await hook?.("authorize");}};
  const generation = {runtimeTaskRegistry: runtime, storageBindings: bindings, storage, taskReconciler: reconciler,
    taskPowerLifecycle: {async startTask() {}, async completeTask() {}}, runtimeCapabilityGuard: {async requireCapabilityReady() {
      warming++; await hook?.("warming"); return {capabilityId: "dataset-preparation" as const, status: "ready" as const};}}};
  const options = {preparation: generation, workspaceRepository, workspaceAuthorization,
    ...(configured ? {readOrdinaryAdmission: () => configuration} : {})};
  const feature = mode === "desktop" ? (() => {
    const result = composeDesktopDatasetPreparationFeature({artifacts: {storage, artifactBindings: bindings}, runtime: generation,
      documents: documents.forOrganization(initial.organizationId), workspaceRepository, workspaceAuthorization, getArtifactRemoteFeatures: async () => {throw new Error("No provider.");},
      ...(configured ? {ordinaryDatasetPreparationAdmission: configuration} : {})});
    return {normalPreparation: result.prepareTrainingDatasetUseCase, observeOriginalDatasetSettlement: result.observeOriginalDatasetSettlement};
  })() : mode === "managed" ? composeManagedDatasetPreparationFeature(options) : composeOrdinaryDatasetPreparation(options);
  const external: HeadlessAutomationOwner = {...initial, hostIncarnationId: host, registeredClientId: "external.agent", automationId: randomUUID(), isCurrent: () => true};
  const start = async (value = command(), context: ApplicationRequestContext = initial) => contexts.run(context, async () => {
    if (mode === "desktop") return createDesktopPrepareTrainingDatasetStartIpcHandler(feature.normalPreparation, actor)(undefined,
      createDesktopPrepareTrainingDatasetStartRequest({command: value, boundary: {host: "desktop", source: "synthetic", workspaceId: context.workspaceId}}));
    if (mode === "managed") {
      const handlers = new Map<string, any>(); registerDatasetPreparationApiRoutes({app: {get() {}, post(path, handler) {handlers.set(path, handler);}},
        prepareTrainingDatasetUseCase: feature.normalPreparation});
      const req: any = {body: {workspaceId: context.workspaceId, command: value}};
      setExpressAuthContext(req, {authenticated: true, authMethod: "oidc-bearer", principal: {principalId: context.principalId!, kind: "user", roles: [], scopes: ["artifact:read", "artifact:write"]}});
      setExpressOrganizationContext(req, {organizationId: context.organizationId!, principalId: context.principalId!});
      let reply: any; const response = {status(_code: number) {return response;}, json(body: unknown) {reply = body;}};
      await handlers.get("/api/dataset-preparation/start")(req, response); assert.ok(reply); return reply;
    }
    return feature.normalPreparation.startPrepareTrainingDataset(value, context);
  });
  return {feature, admission, external, initial, configuration, options, runtime, reconciler, root, saved, request: () => request!,
    run: <T>(work: () => T, context: ApplicationRequestContext = initial) => contexts.run(context, work),
    start,
    finish() {terminal = "succeeded"; native = true;}, terminate() {native = true;}, cancelResult() {terminal = "cancelled";},
    deny() {permitted = false;}, allow() {permitted = true;}, close() {open = false;}, hook(value: typeof hook) {hook = value;},
    missingAtWorker() {workerUnavailable = true;},
    useStructuredSource() {structuredSource = true;},
    gate() {const gate = deferred(); gates.push(gate); return gate;}, counts: () => ({warming, starts, prepares, sources, genericStarts})};
}

for (const mode of ["shared", "desktop", "managed"] as const) for (const sqlite of [false, true]) {
  test(`${mode}/${sqlite ? "SQLite" : "memory"}: Dataset queued/Stop replies cannot free the shared lane before execution and staging cleanup`, async t => {
    const f = await fixture(t, mode, sqlite), result = await f.start(); assert.equal(result.ok, true, JSON.stringify(result)); if (!result.ok) return;
    const id = result.value.requestId; assert.equal((await f.admission.acquire(f.external)).kind, "busy");
    assert.equal((await f.start()).ok, false); assert.equal(f.counts().starts, 1); assert.equal(f.counts().genericStarts, 0);
    const cancel = await f.run(() => f.feature.normalPreparation.cancelPrepareTrainingDataset(id, f.initial));
    assert.equal(cancel.ok, true); if (cancel.ok) {assert.equal(cancel.value.cancelled, false); assert.equal(cancel.value.status, "running");}
    assert.equal(await f.feature.observeOriginalDatasetSettlement!(), false); assert.equal((await stat(f.root())).isDirectory(), true);
    f.finish(); await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
    assert.equal(await f.feature.observeOriginalDatasetSettlement!(), true); await assert.rejects(stat(f.root()), {code: "ENOENT"});
    assert.ok([...f.saved.values()].some(value => Buffer.from(value.content).toString() === row));
    const next = await f.admission.acquire({...f.external, automationId: randomUUID()}); assert.equal(next.kind, "admitted");
    if (next.kind === "admitted") assert.equal(await next.lease.retire(), "retired");
  });
}

test("external work denies normal Dataset before warming, source reads or runtime preparation", async t => {
  const f = await fixture(t), held = await f.admission.acquire(f.external); assert.equal(held.kind, "admitted");
  assert.equal((await f.start()).ok, false); assert.deepEqual(f.counts(), {warming: 0, starts: 0, prepares: 0, sources: 0, genericStarts: 0});
  if (held.kind === "admitted") assert.equal(await held.lease.retire(), "retired");
});

test("a legacy provided hint cannot bypass the lane when source adaptation can generate examples", async t => {
  const f = await fixture(t), held = await f.admission.acquire(f.external); assert.equal(held.kind, "admitted");
  const legacy = command(); legacy.recipe.task!.textInputMode = "provided";
  // A document source can resolve to fixed-length generated examples. The
  // initial text-mode hint is not positive proof that no model will execute.
  assert.equal((await f.start(legacy)).ok, false);
  assert.deepEqual(f.counts(), {warming: 0, starts: 0, prepares: 0, sources: 0, genericStarts: 0});
  if (held.kind === "admitted") await held.lease.retire();
});

test("legacy provided documents keep working through the original model-backed source instead of generic Start", async t => {
  const f = await fixture(t), legacy = command(); legacy.recipe.task!.textInputMode = "provided";
  const started = await f.start(legacy); assert.equal(started.ok, true, JSON.stringify(started));
  assert.equal((f.request().payload as any).recipe.task.textInputMode, "generate");
  assert.equal(f.counts().prepares, 1); assert.equal(f.counts().starts, 1); assert.equal(f.counts().genericStarts, 0);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(await f.feature.observeOriginalDatasetSettlement!(), true);
});

test("an explicit non-model plan keeps the existing provided-data path while another model owns the lane", async t => {
  const f = await fixture(t); f.useStructuredSource(); const held = await f.admission.acquire(f.external); assert.equal(held.kind, "admitted");
  const provided: PrepareTrainingDatasetFromArtifactsCommand = {...command(),
    preparation: {schemaVersion: "1", inputIntent: "use-existing-dataset", method: "validate-and-split", sourceKinds: ["structured"], generationMode: "none"},
    recipe: {task: {taskType: "llm-instruction", textInputMode: "provided", sourceContextPolicy: "omit",
      providedRowMapping: {instructionColumn: "instruction", outputColumn: "output"}}}};
  const started = await f.start(provided); assert.equal(started.ok, true, JSON.stringify(started));
  assert.equal(f.counts().prepares, 0); assert.equal(f.counts().genericStarts, 1); assert.equal(f.counts().starts, 0);
  assert.equal((f.request().payload as any).recipe.generation, undefined);
  assert.equal((await f.admission.acquire({...f.external, automationId: randomUUID()})).kind, "busy");
  f.finish(); await f.reconciler.reconcileNow(); if (held.kind === "admitted") assert.equal(await held.lease.retire(), "retired");
});

test("Dataset result permission can withdraw without allowing another model before original owned cleanup", async t => {
  const f = await fixture(t), started = await f.start(); assert.equal(started.ok, true); if (!started.ok) return;
  f.deny(); f.finish(); await f.reconciler.reconcileNow(); assert.equal(await f.feature.observeOriginalDatasetSettlement!(), false);
  assert.equal((await f.run(() => f.feature.normalPreparation.readPrepareTrainingDataset(started.value.requestId, f.initial))).ok, false);
  assert.equal(f.saved.size, 0); assert.equal((await f.admission.acquire(f.external)).kind, "busy");
  await f.reconciler.settleAfterRuntimeStop(["python"]); assert.equal(await f.feature.observeOriginalDatasetSettlement!(), true);
  assert.equal(f.saved.size, 0); await assert.rejects(stat(f.root()), {code: "ENOENT"});
});

test("normal Dataset captures commands before an async authorization wait", async t => {
  const f = await fixture(t), entered = f.gate(), held = f.gate(), raw = command(); let first = true;
  f.hook(async phase => {if (phase === "authorize" && first) {first = false; entered.release(); await held.promise;}});
  const starting = f.start(raw); await entered.promise; raw.sourceArtifactIds[0] = "source.changed"; raw.recipe.generation!.model.modelId = "other/model";
  held.release(); assert.equal((await starting).ok, true); const payload = f.request().payload as any;
  assert.equal(payload.recipe.generation.model.modelId, "synthetic/model"); assert.equal(payload.sourceInputs[0].artifactId, "source.one");
  assert.equal((await readFile(payload.sourceInputs[0].localPath)).toString(), "The city library closes at 6 PM.");
});

for (const pending of ["source", "start", "read", "cancel"] as const) test(`shared Dataset ownership survives a pending original ${pending} frame`, async t => {
  const f = await fixture(t), entered = f.gate(), held = f.gate(); let id = "";
  if (pending === "read" || pending === "cancel") {const started = await f.start(); assert.equal(started.ok, true); id = started.value.requestId;}
  f.hook(async phase => {if (phase === pending) {entered.release(); await held.promise;}});
  const operation = pending === "read" ? f.run(() => f.feature.normalPreparation.readPrepareTrainingDataset(id, f.initial)) :
    pending === "cancel" ? f.run(() => f.feature.normalPreparation.cancelPrepareTrainingDataset(id, f.initial)) : f.start();
  await entered.promise;
  if (pending !== "source") f.finish();
  assert.equal(await f.feature.observeOriginalDatasetSettlement!(), false);
  assert.equal((await f.admission.acquire(f.external)).kind, "busy");
  held.release(); const result = await operation; assert.equal(result.ok, true, JSON.stringify(result));
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(await f.feature.observeOriginalDatasetSettlement!(), true);
  await assert.rejects(stat(f.root()), {code: "ENOENT"});
});

test("unknown Dataset Start remains the original shared owner until execution and cleanup are proved", async t => {
  const f = await fixture(t); f.hook(phase => {if (phase === "start") throw new Error("Synthetic lost acknowledgement.");});
  assert.equal((await f.start()).ok, false); assert.equal(f.counts().starts, 1); assert.equal((await f.admission.acquire(f.external)).kind, "busy");
  assert.equal(await f.feature.observeOriginalDatasetSettlement!(), false); f.terminate(); await f.reconciler.reconcileNow();
  assert.equal(await f.feature.observeOriginalDatasetSettlement!(), true); await assert.rejects(stat(f.root()), {code: "ENOENT"});
});

test("a host with no prepared Dataset capability refuses before source or warming and keeps the lane unused", async t => {
  const f = await fixture(t, "shared", false, true, true); assert.equal((await f.start()).ok, false);
  assert.deepEqual(f.counts(), {warming: 0, starts: 0, prepares: 0, sources: 0, genericStarts: 0});
  const next = await f.admission.acquire(f.external); assert.equal(next.kind, "admitted"); if (next.kind === "admitted") await next.lease.retire();
});

test("a healthy unavailable worker closes original unissued staging without selecting generic Start", async t => {
  const f = await fixture(t); f.missingAtWorker(); assert.equal((await f.start()).ok, false);
  assert.equal(f.counts().starts, 0); assert.equal(f.counts().genericStarts, 0); assert.equal(f.counts().prepares, 1);
  assert.equal(f.reconciler.status.pending, 0); await assert.rejects(stat(f.root()), {code: "ENOENT"});
  assert.equal(await f.feature.observeOriginalDatasetSettlement!(), true);
  const next = await f.admission.acquire(f.external); assert.equal(next.kind, "admitted"); if (next.kind === "admitted") await next.lease.retire();
});

for (const kind of ["actor", "host", "configuration", "missing-capability"] as const) test(`Dataset ${kind} refusal precedes warming and cannot select generic fallback`, async t => {
  const f = await fixture(t);
  if (kind === "host") f.close();
  if (kind === "configuration") f.options.readOrdinaryAdmission = () => ({...f.configuration});
  if (kind === "missing-capability") f.runtime.prepareDatasetTask = undefined;
  const actor = kind === "actor" ? {...f.initial, principalId: "other.operator"} : f.initial;
  const result = await f.run(() => f.feature.normalPreparation.startPrepareTrainingDataset(command(), f.initial), actor);
  assert.equal(result.ok, false); assert.deepEqual(f.counts(), {warming: 0, starts: 0, prepares: 0, sources: 0, genericStarts: 0});
});

test("unconfigured Dataset feature retains its ordinary producer without a shared admission", async t => {
  const f = await fixture(t, "shared", false, false); assert.equal(f.feature.observeOriginalDatasetSettlement, undefined);
  assert.equal((await f.start()).ok, true); assert.equal(f.counts().genericStarts, 1); assert.equal(f.counts().prepares, 0);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
});
