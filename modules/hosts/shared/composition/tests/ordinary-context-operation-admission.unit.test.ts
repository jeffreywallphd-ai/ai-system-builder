import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {AsyncLocalStorage} from "node:async_hooks";
import {createHash, randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {access, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {CONTEXT_MARKDOWN_PACK_MEDIA_TYPE, CONTEXT_RAG_DATABASE_MEDIA_TYPE} from "../../../../contracts/context-management";
import {TaskType} from "../../../../contracts/runtime";
import type {ApplicationRequestContext} from "../../../../application/ports";
import type {HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";
import {DurableAutomationAdmissionService} from "../../../../application/services/headless-automation/durable-automation-admission.service";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../../adapters/persistence/headless-automation";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createSqliteStructuredDocumentStore, migrateLocalSqliteDatabase} from "../../../../adapters/persistence/sqlite/sqlite-database";
import {initializeLocalIdentityProfile} from "../../../../adapters/security/local-identity";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {composeDesktopWorkspaceAuthorization} from "../../../desktop/composition/composeDesktopWorkspaceAuthorization";
import {composeDesktopContextManagementFeature} from "../../../desktop/composition/composeDesktopContextManagementFeature";
import {composeManagedContextManagementFeature} from "../../../server/composition/composeManagedContextManagementFeature";
import {createOwnedTaskReconciler} from "../../../shared/createOwnedTaskReconciler";

const at = "2026-12-08T00:00:00.000Z", workspaceId = createWorkspaceId("workspace.context-operations");
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const defer = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
type Host = "desktop" | "managed";

async function fixture(t: TestContext, host: Host, sqlite = false, configured = true,
  generationMode: "matching" | "absent" | "different-host" | "different-service" = "matching") {
  const db = sqlite ? new DatabaseSync(":memory:") : undefined;
  if (db) migrateLocalSqliteDatabase(db);
  const documents = db ? createSqliteStructuredDocumentStore(db) : createInMemoryStructuredDocumentStore(); let serial = 0;
  const identity = await initializeLocalIdentityProfile({documents, organizationDisplayName: "Synthetic", principalDisplayName: "Synthetic",
    now: () => at, createId: () => "synthetic.context-operation." + ++serial});
  const workspaces = createLocalWorkspaceRepository({rootDirectory: "/synthetic/context-operations", documents: documents.forOrganization(identity.organizationId)});
  const workspace = {workspaceId, organizationId: identity.organizationId, displayName: "Synthetic", status: "active" as const, createdAt: at, updatedAt: at};
  await workspaces.saveWorkspace(workspace);
  const policy = composeDesktopWorkspaceAuthorization({documents, localIdentity: identity}), contexts = new AsyncLocalStorage<ApplicationRequestContext>();
  const initial = Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId, workspaceId, requestId: "operation." + randomUUID()});
  let override: ApplicationRequestContext | undefined, open = true, deny = false, physical = true, lostAck = false;
  let hook: ((stage: string) => void | Promise<void>) | undefined, native = 0, prepared = 0, generic = 0, metadata = 0, cancelled = 0;
  const paths: string[] = [], inputs: any[] = [], policies: string[] = [];
  const source = new TextEncoder().encode("Check every release."), archive = new TextEncoder().encode("Synthetic archive");
  const entries = [
    {key: "artifact.source", bytes: source, mediaType: "text/markdown", name: "source.md"},
    {key: "artifact.rag", bytes: archive, mediaType: CONTEXT_RAG_DATABASE_MEDIA_TYPE, name: "Knowledge.lancedb.zip"},
    {key: "artifact.pack", bytes: archive, mediaType: CONTEXT_MARKDOWN_PACK_MEDIA_TYPE, name: "Knowledge.zip"},
  ];
  const manifest = (pack: boolean) => ({schemaVersion: "1", kind: pack ? "markdown-context-pack" : "rag-database", name: "Knowledge",
    mediaType: pack ? CONTEXT_MARKDOWN_PACK_MEDIA_TYPE : CONTEXT_RAG_DATABASE_MEDIA_TYPE, createdAt: at,
    sources: [{artifactId: "artifact.source", digest: "sha256:" + hash(source), mediaType: "text/markdown", sizeBytes: source.length,
      chunkCount: 1, chunkingMode: "extracted"}], manualEntries: [],
    chunking: {strategy: "fixed-length", chunkCharacters: 256, overlapCharacters: 32},
    ...(pack ? {contextPack: {inputMode: "source-materials", method: "none", cleaningPreset: "standard"}}
      : {embedding: {provider: "transformers", modelId: "fixture/model", dimensions: 3}})});
  const authorization = {async authorizeWorkspaceOperation(request: any) {
    policies.push(request.operation); await hook?.("policy"); if (deny) throw new Error("Synthetic policy denial.");
    assert.equal(contexts.getStore()?.principalId, identity.principalId); await policy.authorizeWorkspaceOperation(request);
  }};
  const artifactCatalog: any = {async readArtifactCatalogRecord(request: any) {
    metadata++; await hook?.("catalog"); const entry = entries.find(x => x.key === request.storageKey && request.workspaceId === workspaceId);
    return entry ? {ok: true, value: {record: {workspaceId, storageKey: entry.key, mediaType: entry.mediaType,
      artifactFamily: entry.key === "artifact.source" ? "structured-text" : "binary", sourceKind: "generated", sizeBytes: entry.bytes.length,
      originalName: entry.name, createdAt: at, checksum: {algorithm: "sha256", value: hash(entry.bytes)}}}}
      : {ok: false, error: {code: "not-found", message: "Missing."}};
  }, async browseArtifactCatalogRecords() {return {ok: true, value: {records: []}};},
    async deleteArtifactCatalogRecord() {assert.fail("No deletion.");}, async appendArtifactCatalogRecord() {assert.fail("No Save.");}};
  const storage: any = {async retrieveArtifact(request: any) {
    metadata++; await hook?.("storage"); const entry = entries.find(x => x.key === request.key);
    return entry ? {ok: true, value: {descriptor: {key: entry.key, mediaType: entry.mediaType, sizeBytes: entry.bytes.length}, content: entry.bytes}}
      : {ok: false, error: {code: "not-found", message: "Missing."}};
  }, async storeArtifact() {assert.fail("No Save.");}, async deleteArtifact() {assert.fail("No deletion.");}};
  const artifactBindings: any = {async readArtifactStorageBindings() {return {ok: false, error: {code: "not-found", message: "Missing."}};}};
  const reconciler = createOwnedTaskReconciler(); reconciler.stopObservation();
  const runtime: any = {async startTask() {generic++; throw new Error("No generic Start.");},
    async getTaskStatus() {generic++; throw new Error("No generic Read.");}, async cancelTask() {generic++; throw new Error("No generic Cancel.");},
    async listTasks() {return {tasks: []};}, async prepareContextTask(request: any, business: any) {
      prepared++; inputs.push(request); const p = request.payload;
      paths.push(p.runtime.runtimeWorkingDirectory); await hook?.("prepare"); let entered = false, unused = false;
      return {async start() {
        await business.assertAllowed(); business.assertCurrent(); assert.equal(entered, false); entered = true; native++; await hook?.("start");
        if (request.taskType === TaskType.CONTEXT_GENERATION) await writeFile(join(p.runtime.runtimeWorkingDirectory, "context.zip"), archive);
        if (lostAck) throw new Error("Synthetic lost ACK."); return {requestId: request.requestId, status: "running"};
      }, async read() {
        await business.assertAllowed(); business.assertCurrent(); await hook?.("read");
        if (request.taskType === TaskType.CONTEXT_GENERATION) return {requestId: request.requestId, workspaceId,
          taskType: TaskType.CONTEXT_GENERATION, status: "succeeded", concurrencyClass: "cpu-heavy", data: {
            output: {name: "context.zip", outputHandle: "context.zip", mediaType: CONTEXT_RAG_DATABASE_MEDIA_TYPE,
              sizeBytes: archive.length, digest: "sha256:" + hash(archive)},
            sourceInspections: manifest(false).sources.map(entry => ({...entry, ready: true})),
            preview: {kind: p.kind, name: p.name, sourceCount: p.sources.length, manualEntryCount: 0, chunkCount: 1,
              items: [{id: "chunk.1", kind: "chunk", text: "Synthetic preview", citations: []}]}, manifest: manifest(false)}};
        const data = p.operation === "inspect-source" ? {operation: p.operation, inspection: {artifactId: p.artifactId,
          digest: p.digest, mediaType: p.mediaType, sizeBytes: p.sizeBytes, ready: true, sourceKind: "document", format: "markdown",
          textFields: [], alreadyChunked: false, chunkCount: 1}} : p.operation === "inspect-artifact" ? {operation: p.operation,
          inspection: {manifest: manifest(p.artifactId === "artifact.pack"), chunkCount: 1, packageEntries: [],
            topics: p.artifactId === "artifact.pack" ? Array.from({length: 32}, (_, i) => ({title: "Topic " + i,
              summary: "S".repeat(64000), citations: ["artifact.source"]})) : []}}
          : {operation: "query", matches: [{id: "chunk.1", excerpt: "Authoritative answer", score: 0.9,
            citation: {sourceArtifactId: "artifact.source", sourceDigest: "sha256:" + hash(source), chunkIndex: 0}}]};
        return {requestId: request.requestId, workspaceId, taskType: TaskType.CONTEXT_RETRIEVAL, status: "succeeded", concurrencyClass: "cpu-heavy", data};
      }, async cancel() {cancelled++; return {requestId: request.requestId, status: "cancelled", cancelled: true};},
        isSettled() {return physical || unused;}, async refreshSettlement() {return physical || unused;},
        releaseUnused() {if (entered) return false; unused = true; return true;}};
    }};
  const hostId = randomUUID() as HeadlessAutomationOwner["hostIncarnationId"];
  const admission = new DurableAutomationAdmissionService({hostIncarnationId: hostId,
    state: createStructuredAutomationAdmissionStateAdapter({documents, hostIncarnationId: hostId, isHostCurrent: () => true}), isAdmissionReady: () => true});
  const configuredAdmission = {async acquire(owner: HeadlessAutomationOwner) {const result = await admission.acquire(owner); await hook?.("acquire"); return result;}};
  const config = {admission: configuredAdmission, hostIncarnationId: hostId, registeredClientId: "normal-context-operation",
    getAuthoritativeContext: () => override ?? contexts.getStore(), isHostCurrent: () => open};
  let generationChoice = generationMode === "absent" ? undefined : generationMode === "different-host"
    ? {...config, hostIncarnationId: randomUUID() as HeadlessAutomationOwner["hostIncarnationId"]}
    : generationMode === "different-service" ? {...config, admission: {acquire: configuredAdmission.acquire.bind(configuredAdmission)}} : config;
  const generation = {artifactCatalog, storageBindings: artifactBindings, storage, runtimeTaskRegistry: runtime, taskReconciler: reconciler,
    taskPowerLifecycle: {async startTask() {}, async completeTask() {}}, workspaceRepository: workspaces, workspaceAuthorization: authorization, now: () => at};
  const deleteArtifact = {async execute() {assert.fail("No deletion.");}};
  const options = {generation, deleteArtifact, readOrdinaryOperationAdmission: () => configured ? config : undefined,
    readOrdinaryAdmission: () => configured ? generationChoice : undefined};
  const desktopOptions = {artifacts: {artifactCatalog, artifactBindings, storage, deleteRegisteredArtifactUseCase: deleteArtifact},
    runtime: {runtimeTaskRegistry: runtime, taskReconciler: reconciler, taskPowerLifecycle: generation.taskPowerLifecycle},
    workspaceRepository: workspaces, workspaceAuthorization: authorization, ordinaryContextOperationAdmission: configured ? config : undefined,
    ordinaryContextGenerationAdmission: configured ? generationChoice : undefined, now: () => at};
  const feature = host === "desktop" ? composeDesktopContextManagementFeature(desktopOptions) : composeManagedContextManagementFeature(options);
  const run = <T>(operation: () => T, context = initial) => contexts.run(context, operation);
  const execute = (command: any, context = initial) => run(() => feature.contextManagement.executeCommand(command, context), context);
  const external: HeadlessAutomationOwner = {...initial, hostIncarnationId: hostId, registeredClientId: "synthetic-other", automationId: randomUUID(), isCurrent: () => true};
  t.after(async () => {
    hook = undefined; deny = false; open = true; override = undefined; physical = true;
    await workspaces.saveWorkspace(workspace); await run(() => reconciler.reconcileNow()); reconciler.stopObservation();
    // Only original reconciler cleanup, never arbitrary directory removal.
    for (const path of paths) await assert.rejects(access(path));
    db?.close();
  });
  return {feature, execute, run, initial, runtime, admission, external, config, options, desktopOptions, inputs, paths, policies, reconciler,
    facts: () => ({native, prepared, generic, metadata, cancelled}), hook(value: typeof hook) {hook = value;},
    physical(value: boolean) {physical = value;}, deny(value: boolean) {deny = value;}, open(value: boolean) {open = value;},
    actor(value: typeof override) {override = value;}, loseAck() {lostAck = true;},
    selectGenerationLater() {generationChoice = config; desktopOptions.ordinaryContextGenerationAdmission = config;},
    archiveWorkspace: () => workspaces.saveWorkspace({...workspace, status: "archived"})};
}

async function assertRebuildRefusedBeforeInspection(f: Awaited<ReturnType<typeof fixture>>) {
  const result = await f.execute({action: "browser-rebuild", artifactId: "artifact.rag"});
  // A red regression must still clean its own unexpected accepted result.
  if (result.ok) {
    const requestId = result.value.value.requestId;
    await f.execute({action: "generation-read", requestId}); await f.execute({action: "generation-discard", requestId});
    await f.run(() => f.reconciler.reconcileNow());
  }
  assert.equal(result.ok, false); assert.equal(f.facts().native, 0); assert.equal(f.facts().metadata, 0);
}

const commands = {
  source: () => ({action: "source-inspect", artifactId: "artifact.source", chunking: {strategy: "fixed-length", chunkCharacters: 256, overlapCharacters: 32}}),
  detail: () => ({action: "browser-detail", artifactId: "artifact.rag"}),
  query: () => ({action: "browser-query", request: {artifactId: "artifact.rag", query: "Q".repeat(4000), maximumResults: 2, embeddingDevice: "cpu"}}),
};
for (const host of ["desktop", "managed"] as const) {
  for (const sqlite of [false, true]) test(`${host}/${sqlite ? "SQLite" : "memory"}: actual source/detail/query commands share original admission and cleanup`, async t => {
    const f = await fixture(t, host, sqlite);
    for (const kind of ["source", "detail", "query"] as const) {
      const result = await f.execute(commands[kind]()); assert.ok(result.ok, JSON.stringify({kind, result, facts: f.facts()}));
      assert.equal(await f.feature.observeOriginalContextOperationSettlement(), true);
    }
    assert.equal(f.facts().native, 3); assert.equal(f.facts().generic, 0);
    assert.equal(f.inputs[2].payload.query.length, 4000);
    assert.ok(f.policies.includes("context.source.inspect")); assert.ok(f.policies.includes("context.browser.detail"));
    assert.ok(f.policies.includes("context.browser.query"));
  });
  test(`${host}: competition refuses before artifact bytes or native preparation`, async t => {
    const f = await fixture(t, host), other = await f.admission.acquire(f.external); assert.equal(other.kind, "admitted");
    for (const command of Object.values(commands)) assert.equal((await f.execute(command())).ok, false);
    assert.equal(f.facts().metadata, 0); assert.equal(f.facts().prepared, 0);
    if (other.kind === "admitted") await other.lease.retire();
    assert.ok((await f.execute(commands.query())).ok);
  });
  test(`${host}: full query input is detached before a held acquire`, async t => {
    const f = await fixture(t, host), entered = defer(), held = defer(), command = commands.query();
    f.hook(async stage => {if (stage === "acquire") {entered.release(); await held.promise;}});
    const pending = f.execute(command); await entered.promise;
    command.request.query = "Changed"; command.request.artifactId = "artifact.source";
    held.release(); assert.ok((await pending).ok); assert.equal(f.inputs[0].payload.query.length, 4000);
    assert.equal(f.inputs[0].payload.artifactId, "artifact.rag");
  });
  test(`${host}: policy withdrawal during artifact reads refuses before the original native preparer`, async t => {
    const f = await fixture(t, host); f.hook(stage => {if (stage === "storage") f.deny(true);});
    assert.equal((await f.execute(commands.query())).ok, false); assert.equal(f.facts().prepared, 0); assert.equal(f.facts().native, 0);
    assert.equal(await f.feature.observeOriginalContextOperationSettlement(), true);
  });
  test(`${host}: results cannot retire live native/input ownership`, async t => {
    const f = await fixture(t, host); f.physical(false);
    assert.ok((await f.execute(commands.query())).ok); assert.equal(await f.feature.observeOriginalContextOperationSettlement(), false);
    await access(f.paths[0]); assert.equal((await f.admission.acquire(f.external)).kind, "busy");
    f.physical(true); await f.run(() => f.reconciler.reconcileNow());
    assert.equal(await f.feature.observeOriginalContextOperationSettlement(), true); await assert.rejects(access(f.paths[0]));
  });
  test(`${host}: original application/delivery frames hold capacity after physical completion`, async t => {
    const f = await fixture(t, host), entered = defer(), held = defer(); let selected = false;
    f.hook(async stage => {if (stage === "storage" && f.facts().native === 1 && !selected) {
      selected = true; entered.release(); await held.promise;
    }});
    const result = f.execute(commands.detail()); await entered.promise;
    try {assert.equal(await f.feature.observeOriginalContextOperationSettlement(), false); assert.equal((await f.admission.acquire(f.external)).kind, "busy");}
    finally {held.release();}
    assert.ok((await result).ok); assert.equal(await f.feature.observeOriginalContextOperationSettlement(), true);
  });
  test(`${host}: the outward authorization frame holds the same lease after original cleanup`, async t => {
    const f = await fixture(t, host), entered = defer(), held = defer(); let selected = false;
    f.hook(async stage => {
      if (stage !== "policy" || f.facts().native !== 1 || selected) return;
      try {await access(f.paths[0]); return;} catch { /* Original input cleanup has finished. */ }
      selected = true; entered.release(); await held.promise;
    });
    const result = f.execute(commands.query()); await entered.promise;
    try {assert.equal(await f.feature.observeOriginalContextOperationSettlement(), false); assert.equal((await f.admission.acquire(f.external)).kind, "busy");}
    finally {held.release();}
    assert.ok((await result).ok); assert.equal(await f.feature.observeOriginalContextOperationSettlement(), true);
  });
  for (const field of ["principalId", "organizationId"] as const) test(`${host}: held acquire cannot change ${field} before native entry`, async t => {
    const f = await fixture(t, host); f.hook(stage => {if (stage === "acquire") f.actor({...f.initial, [field]: "changed"});});
    assert.equal((await f.execute(commands.query())).ok, false); assert.equal(f.facts().native, 0); assert.equal(f.facts().prepared, 0);
    f.actor(undefined); assert.equal(await f.feature.observeOriginalContextOperationSettlement(), true);
  });
  for (const change of ["policy", "workspace", "actor", "host"] as const) test(`${host}: ${change} withdrawal at preparation denies original Start and retains unused cleanup`, async t => {
    const f = await fixture(t, host); f.hook(async stage => {if (stage !== "prepare") return;
      if (change === "policy") f.deny(true); if (change === "workspace") await f.archiveWorkspace();
      if (change === "actor") f.actor({...f.initial, principalId: "changed"}); if (change === "host") f.open(false);
    });
    assert.equal((await f.execute(commands.query())).ok, false); assert.equal(f.facts().native, 0);
    assert.equal(await f.feature.observeOriginalContextOperationSettlement(), true);
  });
  test(`${host}: permission withdrawal after Start withholds private results but does not release live work`, async t => {
    const f = await fixture(t, host); f.physical(false); f.hook(stage => {if (stage === "start") f.deny(true);});
    assert.equal((await f.execute(commands.query())).ok, false); assert.equal(f.facts().native, 1);
    assert.equal(await f.feature.observeOriginalContextOperationSettlement(), false);
    f.deny(false); f.physical(true); await f.run(() => f.reconciler.reconcileNow());
    assert.equal(await f.feature.observeOriginalContextOperationSettlement(), true);
  });
  test(`${host}: lost original ACK retains work through original Cancel and cleanup`, async t => {
    const f = await fixture(t, host); f.physical(false); f.loseAck();
    assert.equal((await f.execute(commands.query())).ok, false); await f.run(() => f.reconciler.cancelAndReconcile());
    assert.equal(f.facts().cancelled, 1);
    assert.equal(await f.feature.observeOriginalContextOperationSettlement(), false);
    f.physical(true); await f.run(() => f.reconciler.reconcileNow()); assert.equal(await f.feature.observeOriginalContextOperationSettlement(), true);
  });
  test(`${host}: valid large archive summaries survive original and normal result boundaries`, async t => {
    const f = await fixture(t, host), result = await f.execute({action: "browser-detail", artifactId: "artifact.pack"});
    assert.ok(result.ok); assert.equal(result.value.detail.topics.length, 32); assert.equal(result.value.detail.topics[31].summary.length, 64000);
    assert.equal(await f.feature.observeOriginalContextOperationSettlement(), true);
  });
  test(`${host}: missing original preparer refuses and defaults keep raw/approved state`, async t => {
    const f = await fixture(t, host); delete f.runtime.prepareContextTask;
    assert.equal((await f.execute(commands.query())).ok, false); assert.equal(f.facts().native, 0);
    const g = await fixture(t, host, false, false); assert.ok((await g.execute(commands.query())).ok);
    const independent = await g.admission.acquire(g.external); assert.equal(independent.kind, "admitted");
    if (independent.kind === "admitted") await independent.lease.retire();
    assert.equal(typeof g.feature.browser.startAdmittedContextQuery, "function");
    assert.equal(await g.feature.browser.readAdmittedContextQueryTask("not-owned", g.initial), undefined);
  });
  test(`${host}: rebuild consumes admitted inspection then the original admitted generation start`, async t => {
    const f = await fixture(t, host); let generationCapacity: string | undefined;
    f.hook(async stage => {if (stage === "start" && f.inputs[f.inputs.length - 1]?.taskType === TaskType.CONTEXT_GENERATION) {
      const acquired = await f.admission.acquire(f.external); generationCapacity = acquired.kind;
      if (acquired.kind === "admitted") await acquired.lease.retire();
    }});
    const result = await f.execute({action: "browser-rebuild", artifactId: "artifact.rag"});
    assert.ok(result.ok); assert.equal(result.value.value.taskType, "generate-context-artifact");
    assert.equal(f.inputs[0].payload.operation, "inspect-artifact"); assert.equal(f.inputs[1].taskType, TaskType.CONTEXT_GENERATION);
    assert.equal(f.facts().native, 2); assert.equal(f.facts().generic, 0);
    assert.equal(generationCapacity, "busy");
    const requestId = result.value.value.requestId;
    const review = await f.execute({action: "generation-read", requestId}); assert.ok(review.ok);
    assert.equal(review.value.status.state, "review-required");
    const discard = await f.execute({action: "generation-discard", requestId}); assert.ok(discard.ok);
    await f.run(() => f.reconciler.reconcileNow()); assert.equal(await f.feature.observeOriginalContextSettlement(), true);
  });
  for (const mode of ["absent", "different-host", "different-service"] as const)
    test(`${host}: ${mode} generation binding refuses rebuild before inspection`, async t => {
      const f = await fixture(t, host, false, true, mode); await assertRebuildRefusedBeforeInspection(f);
      if (mode === "absent") assert.ok((await f.execute(commands.query())).ok, "Independent query admission remains available.");
    });
  test(`${host}: a late generation binding cannot upgrade an already raw generation owner`, async t => {
    const f = await fixture(t, host, false, true, "absent"); f.selectGenerationLater();
    await assertRebuildRefusedBeforeInspection(f);
  });
}
