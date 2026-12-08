import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {AsyncLocalStorage} from "node:async_hooks";
import {createHash, randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {access, rm, writeFile} from "node:fs/promises";
import {basename, dirname, join, resolve} from "node:path";
import {tmpdir} from "node:os";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {CONTEXT_MARKDOWN_PACK_MEDIA_TYPE, CONTEXT_RAG_DATABASE_MEDIA_TYPE, type StartContextGenerationCommand} from "../../../../contracts/context-management";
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
import {OrdinaryContextGenerationAutomation} from "../ordinaryTrainingAutomation";

const at = "2026-12-08T00:00:00.000Z", workspaceId = createWorkspaceId("workspace.context-admission");
const digest = (bytes: Uint8Array) => "sha256:" + createHash("sha256").update(bytes).digest("hex");
const defer = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
const command = (): StartContextGenerationCommand => ({kind: "markdown-context-pack", name: "Release knowledge", sources: [],
  manualEntries: [{id: "entry.1", title: "Release", content: "Verify every release."}],
  chunking: {strategy: "fixed-length", chunkCharacters: 256, overlapCharacters: 32}, contextPack: {inputMode: "manual", method: "none"}});

async function fixture(t: TestContext, hostKind: "desktop" | "managed", sqlite = false, configured = true, lazyPorts = false) {
  const db = sqlite ? new DatabaseSync(":memory:") : undefined;
  if (db) migrateLocalSqliteDatabase(db);
  const documents = db ? createSqliteStructuredDocumentStore(db) : createInMemoryStructuredDocumentStore(); let serial = 0;
  const identity = await initializeLocalIdentityProfile({documents, organizationDisplayName: "Synthetic", principalDisplayName: "Synthetic",
    now: () => at, createId: () => "synthetic.context." + ++serial});
  const workspaces = createLocalWorkspaceRepository({rootDirectory: "/synthetic/context", documents: documents.forOrganization(identity.organizationId)});
  await workspaces.saveWorkspace({workspaceId, organizationId: identity.organizationId, displayName: "Synthetic", status: "active", createdAt: at, updatedAt: at});
  const policy = composeDesktopWorkspaceAuthorization({documents, localIdentity: identity});
  const contexts = new AsyncLocalStorage<ApplicationRequestContext>();
  let authoritativeOverride: ApplicationRequestContext | undefined;
  const initial = Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId, workspaceId, requestId: "context." + randomUUID()});
  let hook: ((stage: string) => Promise<void> | void) | undefined, physical = false, started = 0, generic = 0, cancelled = 0, reads = 0, prepared = 0;
  let open = true, lostAck = false, powerFailure = false, denyPolicy = false;
  const directories: string[] = [], stored: any[] = [], records: any[] = [], bindings: any[] = [];
  const output = new TextEncoder().encode("synthetic context package"), source = new TextEncoder().encode("Authoritative source text.");
  const bytes = new Map<string, Uint8Array>([["artifact.source", source]]);
  const sourceRecord = {workspaceId, storageKey: "artifact.source", artifactFamily: "structured-text", mediaType: "text/markdown",
    sizeBytes: source.length, sourceKind: "upload", originalName: "source.md", checksum: {algorithm: "sha256", value: digest(source).slice(7)}};
  const authorization = {async authorizeWorkspaceOperation(request: Parameters<typeof policy.authorizeWorkspaceOperation>[0]) {
    await hook?.("policy"); if (denyPolicy) throw new Error("Synthetic current policy denied.");
    assert.equal(contexts.getStore()?.principalId, identity.principalId); await policy.authorizeWorkspaceOperation(request);
  }};
  const reconciler = createOwnedTaskReconciler(); reconciler.stopObservation();
  const runtime: any = {async startTask() {generic++; throw new Error("No generic dispatch.");},
    async getTaskStatus() {generic++; throw new Error("No generic status.");}, async cancelTask() {generic++; throw new Error("No generic Cancel.");},
    async listTasks() {return {tasks: []};}, async prepareContextTask(request: any, access: any) {
      prepared++; const p = request.payload, directory = p.runtime.runtimeWorkingDirectory;
      directories.push(directory); await hook?.("prepare");
      let entered = false, unused = false, wasCancelled = false;
      const cap = {async start() {
        await access.assertAllowed(); access.assertCurrent(); assert.equal(entered, false); entered = true; started++;
        await writeFile(join(directory, "context.zip"), output); await hook?.("start");
        if (lostAck) throw new Error("Synthetic lost ACK."); return {requestId: request.requestId, status: "running"};
      }, async read() {
        await access.assertAllowed(); access.assertCurrent(); reads++; await hook?.("read");
        if (wasCancelled) return {requestId: request.requestId, workspaceId, taskType: TaskType.CONTEXT_GENERATION, status: "cancelled"};
        const mediaType = p.kind === "rag-database" ? CONTEXT_RAG_DATABASE_MEDIA_TYPE : CONTEXT_MARKDOWN_PACK_MEDIA_TYPE;
        const sources = p.sources.map((entry: any) => ({artifactId: entry.artifactId, digest: entry.sourceDigest, mediaType: entry.mediaType,
          originalName: entry.originalName, sizeBytes: entry.sizeBytes, ready: true, chunkCount: 1, chunkingMode: "extracted"}));
        return {requestId: request.requestId, workspaceId, taskType: TaskType.CONTEXT_GENERATION, status: "succeeded", data: {
          output: {name: "context.zip", outputHandle: "context.zip", mediaType, sizeBytes: output.length, digest: digest(output)}, sourceInspections: sources,
          preview: {kind: p.kind, name: p.name, sourceCount: p.sources.length, manualEntryCount: p.manualEntries.length, chunkCount: 1,
            items: [{id: "entry.1", kind: "chunk", text: "Verify every release.", citations: []}]},
          manifest: {schemaVersion: "1", kind: p.kind, name: p.name, mediaType, createdAt: at, sources,
            manualEntries: p.manualEntries.map((entry: any) => ({id: entry.id, title: entry.title, digest: entry.digest})),
            chunking: p.chunking, ...(p.contextPack ? {contextPack: p.contextPack} : {}), ...(p.embedding ? {embedding: p.embedding} : {})}}};
      }, async cancel() {cancelled++; wasCancelled = true; return {requestId: request.requestId, status: "cancelled", cancelled: true};},
      isSettled() {return physical || unused;}, async refreshSettlement() {return physical || unused;},
      releaseUnused() {if (entered) return false; unused = true; return true;}};
      return cap;
    }};
  const storage: any = {async retrieveArtifact(request: any) {const content = bytes.get(request.key); return content
    ? {ok: true, value: {descriptor: {key: request.key, sizeBytes: content.length, mediaType: request.key === "artifact.source" ? "text/markdown" : CONTEXT_MARKDOWN_PACK_MEDIA_TYPE}, content}}
    : {ok: false, error: {code: "not-found", message: "Not found."}};},
    async storeArtifact(request: any) {stored.push(request); bytes.set(request.descriptor.key, request.content);
      return {ok: true, value: {...request.descriptor, sizeBytes: request.content.length}};},
    async deleteArtifact() {assert.fail("No compensation of accepted bytes.");}};
  const artifactBindings: any = {async readArtifactStorageBindings() {return {ok: false, error: {code: "not-found", message: "Not found."}};},
    async upsertArtifactStorageBinding(request: any) {bindings.push(request.binding); return {ok: true, value: {binding: request.binding}};}};
  const artifactCatalog: any = {async readArtifactCatalogRecord(request: any) {const record = request.storageKey === "artifact.source" ? sourceRecord : records.find(x => x.storageKey === request.storageKey);
    return record ? {ok: true, value: {record}} : {ok: false, error: {code: "not-found", message: "Not found."}};},
    async appendArtifactCatalogRecord(request: any) {records.push(request.record); return {ok: true, value: {storageKey: request.record.storageKey}};},
    async deleteArtifactCatalogRecord() {assert.fail("No compensation of accepted metadata.");}, async browseArtifactCatalogRecords() {return {ok: true, value: {records}};}};
  const power = {async startTask() {await hook?.("power");}, async completeTask() {if (powerFailure) throw new Error("Synthetic cleanup failure.");}};
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  const admission = new DurableAutomationAdmissionService({hostIncarnationId: host,
    state: createStructuredAutomationAdmissionStateAdapter({documents, hostIncarnationId: host, isHostCurrent: () => true}), isAdmissionReady: () => true});
  const originalAdmission = {async acquire(owner: HeadlessAutomationOwner) {
    const value = await admission.acquire(owner); await hook?.("acquire"); return value;
  }};
  const config = {admission: originalAdmission, hostIncarnationId: host, registeredClientId: "normal-context", isHostCurrent: () => open,
    getAuthoritativeContext: () => authoritativeOverride ?? contexts.getStore()};
  let policyMethodReads = 0;
  const selectedWorkspaces = lazyPorts ? {get readWorkspace() {policyMethodReads++; return workspaces.readWorkspace.bind(workspaces);}} : workspaces;
  const selectedAuthorization = lazyPorts ? {get authorizeWorkspaceOperation() {policyMethodReads++; return authorization.authorizeWorkspaceOperation;}} : authorization;
  const generation = {runtimeTaskRegistry: runtime, taskReconciler: reconciler, storageBindings: artifactBindings, storage, artifactCatalog,
    taskPowerLifecycle: power, workspaceRepository: selectedWorkspaces, workspaceAuthorization: selectedAuthorization, now: () => at};
  const options = {generation, deleteArtifact: {async execute() {throw new Error("No deletion.");}}, readOrdinaryAdmission: () => configured ? config : undefined};
  const desktopOptions = {artifacts: {artifactBindings, storage, artifactCatalog, deleteRegisteredArtifactUseCase: options.deleteArtifact},
    runtime: {runtimeTaskRegistry: runtime, taskReconciler: reconciler, taskPowerLifecycle: power}, workspaceRepository: selectedWorkspaces,
    workspaceAuthorization: selectedAuthorization, now: () => at, ordinaryContextGenerationAdmission: configured ? config : undefined};
  const feature = hostKind === "desktop" ? composeDesktopContextManagementFeature(desktopOptions) : composeManagedContextManagementFeature(options);
  const run = <T>(operation: () => T, context = initial) => contexts.run(context, operation);
  const execute = (action: any, context = initial) => run(() => feature.contextManagement.executeCommand(action, context), context);
  t.after(async () => {
    physical = true; open = true; powerFailure = false; denyPolicy = false; hook = undefined; authoritativeOverride = undefined;
    await run(() => reconciler.reconcileNow()); reconciler.stopObservation();
    for (const directory of directories) {const target = resolve(directory);
      assert.equal(dirname(target), resolve(tmpdir())); assert.ok(basename(target).startsWith("ai-system-builder-context-"));
      await rm(target, {recursive: true, force: true});}
    db?.close();
  });
  const external: HeadlessAutomationOwner = {...initial, organizationId: identity.organizationId, principalId: identity.principalId,
    hostIncarnationId: host, registeredClientId: "external-agent", automationId: randomUUID(), workspaceId, isCurrent: () => true};
  return {feature, config, options, desktopOptions, runtime, initial, admission, external, stored, records, bindings, directories, run, execute,
    reconciler, sourceRecord, finish() {physical = true;}, close() {open = false;}, loseAck() {lostAck = true;},
    failPower(value: boolean) {powerFailure = value;}, deny(value: boolean) {denyPolicy = value;}, hook(value: typeof hook) {hook = value;},
    authority(value: ApplicationRequestContext) {authoritativeOverride = value;},
    policyMethodReads: () => policyMethodReads, facts: () => ({started, generic, cancelled, reads, prepared})};
}

for (const host of ["desktop", "managed"] as const) {
  test(`${host}: unconfigured composition leaves original lazy policy ports untouched`, async t => {
    const f = await fixture(t, host, false, false, true);
    assert.equal(f.policyMethodReads(), 0);
    assert.ok((await f.execute({action: "generation-start", command: command()})).ok);
    assert.ok(f.policyMethodReads() > 0); assert.equal(f.facts().started, 1);
  });
  for (const sqlite of [false, true]) test(`${host}/${sqlite ? "sqlite" : "memory"}: original Context admission holds physical work and preserves review/Save`, async t => {
    const f = await fixture(t, host, sqlite), result = await f.execute({action: "generation-start", command: command()}); assert.ok(result.ok);
    const requestId = result.value.value.requestId;
    assert.equal((await f.admission.acquire(f.external)).kind, "busy");
    const laterRequest = {...f.initial, requestId: "context.followup"};
    const read = await f.execute({action: "generation-read", requestId}, laterRequest); assert.ok(read.ok); assert.equal(read.value.status.state, "review-required");
    const saved = await f.execute({action: "generation-save", requestId}, laterRequest); assert.ok(saved.ok); assert.equal(saved.value.status.state, "saved");
    assert.equal(f.stored.length, 1); assert.equal(f.records.length, 1); assert.equal(f.bindings.length, 1);
    assert.equal(await f.feature.observeOriginalContextSettlement(), false); await access(f.directories[0]);
    f.finish(); await f.run(() => f.reconciler.reconcileNow()); assert.equal(await f.feature.observeOriginalContextSettlement(), true);
    await assert.rejects(access(f.directories[0])); assert.equal(f.facts().generic, 0); assert.equal(f.facts().started, 1);
  });
  test(`${host}: busy refuses staging and native preparation`, async t => {
    const f = await fixture(t, host), acquired = await f.admission.acquire(f.external); assert.equal(acquired.kind, "admitted");
    assert.equal((await f.execute({action: "generation-start", command: command()})).ok, false);
    assert.deepEqual(f.facts(), {started: 0, generic: 0, cancelled: 0, reads: 0, prepared: 0}); assert.equal(f.directories.length, 0);
    if (acquired.kind === "admitted") assert.equal(await acquired.lease.retire(), "retired");
  });
  test(`${host}: native preparation withdrawal retains its original unused handle and cleans staging`, async t => {
    const f = await fixture(t, host), entered = defer(), held = defer();
    f.hook(async stage => {if (stage === "prepare") {entered.release(); await held.promise;}});
    const starting = f.execute({action: "generation-start", command: command()}); await entered.promise;
    f.close(); held.release(); assert.equal((await starting).ok, false);
    assert.equal(f.facts().started, 0); assert.equal(f.facts().prepared, 1);
    assert.equal(await f.feature.observeOriginalContextSettlement(), true); await assert.rejects(access(f.directories[0]));
  });
  for (const stage of ["acquire", "prepare"] as const) for (const identity of ["principal", "organization"] as const)
    test(`${host}: ${identity} change during ${stage} refuses original native entry`, async t => {
      const f = await fixture(t, host), entered = defer(), held = defer();
      f.hook(async observed => {if (observed === stage) {entered.release(); await held.promise;}});
      const starting = f.execute({action: "generation-start", command: command()}); await entered.promise;
      f.authority({...f.initial, ...(identity === "principal" ? {principalId: "different-principal"}
        : {organizationId: createOrganizationId("org.other-context")})});
      held.release(); assert.equal((await starting).ok, false);
      assert.equal(f.facts().started, 0); assert.equal(f.facts().generic, 0);
      assert.equal(await f.feature.observeOriginalContextSettlement(), true);
      for (const directory of f.directories) await assert.rejects(access(directory));
    });
  test(`${host}: original Cancel and lost ACK cannot retire work before actual completion`, async t => {
    const f = await fixture(t, host); f.loseAck();
    assert.equal((await f.execute({action: "generation-start", command: command()})).ok, false);
    assert.equal(await f.feature.observeOriginalContextSettlement(), false);
    await f.run(() => f.reconciler.cancelAndReconcile()); assert.equal(f.facts().cancelled, 1);
    assert.equal(await f.feature.observeOriginalContextSettlement(), false);
    f.finish(); await f.run(() => f.reconciler.reconcileNow()); assert.equal(await f.feature.observeOriginalContextSettlement(), true);
    await assert.rejects(access(f.directories[0])); assert.equal(f.facts().generic, 0);
  });
  test(`${host}: separate Save survives cleanup failure while model capacity stays held`, async t => {
    const f = await fixture(t, host), started = await f.execute({action: "generation-start", command: command()}); assert.ok(started.ok);
    const requestId = started.value.value.requestId; await f.execute({action: "generation-read", requestId}); f.finish(); f.failPower(true);
    const saved = await f.execute({action: "generation-save", requestId}); assert.ok(saved.ok); assert.equal(saved.value.status.state, "saved");
    await f.run(() => f.reconciler.reconcileNow()); assert.equal(await f.feature.observeOriginalContextSettlement(), false);
    assert.equal(f.stored.length, 1); f.failPower(false); await f.run(() => f.reconciler.reconcileNow());
    assert.equal(await f.feature.observeOriginalContextSettlement(), true); assert.equal(f.stored.length, 1);
  });
  test(`${host}: changed actor or missing native ownership refuses before effects; defaults remain available`, async t => {
    const f = await fixture(t, host); delete f.runtime.prepareContextTask;
    assert.equal((await f.execute({action: "generation-start", command: command()})).ok, false); assert.equal(f.facts().started, 0);
    const g = await fixture(t, host), different = {...g.initial, principalId: "different-principal"};
    assert.equal((await g.run(() => g.feature.contextManagement.executeCommand({action: "generation-start", command: command()}, g.initial), different)).ok, false);
    assert.equal(g.facts().prepared, 0);
    const legacy = await fixture(t, host, false, false);
    assert.ok((await legacy.execute({action: "generation-start", command: command()})).ok);
    const independent = await legacy.admission.acquire(legacy.external); assert.equal(independent.kind, "admitted");
    if (independent.kind === "admitted") assert.equal(await independent.lease.retire(), "retired");
  });
  test(`${host}: supported saved-source rebuild uses the admitted start and original review owner`, async t => {
    const f = await fixture(t, host), manifest = {schemaVersion: "1", kind: "rag-database", name: "Saved knowledge",
      sources: [{artifactId: "artifact.source"}], manualEntries: [], chunking: command().chunking,
      embedding: {provider: "transformers", modelId: "local/test-embedding", dimensions: 3}};
    // Focused variation at the independently tested detail/inspection boundary.
    // The real rebuild, normal admission, staging, native owner and review run.
    f.feature.browser.detail = async () => ({ok: true, value: {manifest, rebuildAllowed: true}});
    const external = await f.admission.acquire(f.external); assert.equal(external.kind, "admitted");
    assert.equal((await f.run(() => f.feature.browser.rebuild("saved-context", f.initial))).ok, false);
    assert.equal(f.facts().prepared, 0); if (external.kind === "admitted") await external.lease.retire();
    const rebuilt = await f.run(() => f.feature.browser.rebuild("saved-context", f.initial)); assert.ok(rebuilt.ok);
    const review = await f.execute({action: "generation-read", requestId: rebuilt.value.requestId});
    assert.ok(review.ok); assert.equal(review.value.status.state, "review-required");
    f.finish(); await f.run(() => f.reconciler.reconcileNow()); assert.equal(await f.feature.observeOriginalContextSettlement(), true);
    assert.equal(f.facts().started, 1); assert.equal(f.facts().generic, 0);
  });
  test(`${host}: the outer delivery frame holds capacity after physical completion`, async t => {
    const f = await fixture(t, host), entered = defer(), held = defer(); let selected = false;
    f.hook(async stage => {if (stage === "policy" && f.facts().started === 1 && !selected) {
      selected = true; entered.release(); await held.promise;
    }});
    const starting = f.execute({action: "generation-start", command: command()}); await entered.promise;
    try {
      f.finish(); await f.run(() => f.reconciler.reconcileNow());
      assert.equal(await f.feature.observeOriginalContextSettlement(), false); assert.equal((await f.admission.acquire(f.external)).kind, "busy");
    } finally {held.release();}
    assert.ok((await starting).ok); assert.equal(await f.feature.observeOriginalContextSettlement(), true);
  });
  test(`${host}: current policy denial withholds the ACK and cannot retire original live work`, async t => {
    const f = await fixture(t, host); f.hook(stage => {if (stage === "start") f.deny(true);});
    const denied = await f.execute({action: "generation-start", command: command()}); assert.equal(denied.ok, false);
    assert.equal(f.facts().started, 1); assert.equal(await f.feature.observeOriginalContextSettlement(), false);
    assert.equal((await f.admission.acquire(f.external)).kind, "busy");
    f.deny(false); f.finish(); await f.run(() => f.reconciler.reconcileNow());
    assert.equal(await f.feature.observeOriginalContextSettlement(), true);
  });
}

test("Context ACK parser refuses active, malformed and result-bearing data without disclosing it", async t => {
  let hooks = 0;
  const valid = {ok: true, value: {requestId: "context.1", taskType: "generate-context-artifact", accepted: true, status: "queued"}};
  const active = {...valid}; Object.defineProperty(active, "value", {enumerable: true, get() {hooks++; return valid.value;}});
  for (const value of [active, {...valid, value: {...valid.value, status: "succeeded"}}, {...valid, value: {...valid.value, output: "private"}},
    {...valid, error: {code: "internal", message: "Wrong union."}}, {ok: false, error: {code: "unknown-code", message: "Invalid."}}]) {
    const f = await fixture(t, "managed"), normal = new OrdinaryContextGenerationAutomation(f.admission);
    const original = {async invoke() {return value as never;}, async isSettled() {return true;}};
    await assert.rejects(normal.start(f.external, original, async outcome => {
      if (outcome.kind === "failed") throw outcome.error; return outcome.acknowledgement;
    }));
  }
  assert.equal(hooks, 0);
});
