import assert from "node:assert/strict";
import {createHash, createHmac, randomUUID} from "node:crypto";
import test, {type TestContext} from "node:test";
import {publicSystemTestFixture} from "./headless-system-test-public.fixture";
import {publicSystemDesignFixture} from "./headless-system-design-public-save.fixture";
import {originalDelegatedConversationFixture, conversationGate} from "../../../../application/use-cases/conversations/tests/original-delegated-conversation.fixture";
import {composeDesktopHeadlessConversation} from "../../../desktop/composition/composeDesktopHeadlessConversation";
import {composeDesktopHeadlessReads, type DesktopHeadlessReadHandler} from "../../../desktop/composition/composeDesktopHeadlessReads";
import {HeadlessConversationStatusUseCase} from "../../../../application/use-cases/system-run-workflow/headless-conversation-status.use-case";
import {HEADLESS_APPROVED_TURN_OPERATION, HEADLESS_READ_OPERATIONS} from "../../../../contracts/headless";
import {HEADLESS_CONTRACT_VERSION as version, parseHeadlessBuildPlanProposal, readHeadlessPlanReviewAgentRequest} from "../../../../contracts/headless";
import {composeDesktopHeadlessPlanApprovals} from "../../../desktop/composition/composeDesktopHeadlessPlanApprovals";
import {ModelDownloadTasksUseCase} from "../../../../application/use-cases/model/model-download-tasks.use-case";
import {PreviewHeadlessModelSourceUseCase} from "../../../../application/use-cases/model/headless-model-source-preview.use-case";
import {OwnedTaskReconcilerService} from "../../../../application/services/runtime/owned-task-reconciler.service";
import {composeHeadlessModelTaskReaders} from "../headlessModelDownloadTasks";
import {readModelDownloadSource} from "../../../../contracts/model";
import {TaskType, type RuntimeTaskRecord} from "../../../../contracts/runtime";
import {originalAdmittedDatasetFixture} from "../../../../application/use-cases/tests/fixtures/original-admitted-dataset.fixture";
import {createStructuredIngestionAcquisitionRepository} from "../../../../adapters/persistence/ingestion/createStructuredIngestionAcquisitionRepository";
import {normalizeIngestionTaskRecord, normalizeIngestionSourceSnapshot, normalizeIngestionTaskId, normalizeIngestionTaskFileId,
  normalizeIngestionSourceId, normalizeIngestionSourceSnapshotId, normalizeIngestionSha256Digest} from "../../../../contracts/ingestion";
import {composeHeadlessDatasetTaskStatus, composeHeadlessDatasetTaskReview} from "../headlessPlanReview";
import {ContextBrowserUseCases, ContextGenerationUseCase} from "../../../../application/use-cases/context-management";
import {composeHeadlessContextTask} from "../headlessContextExecution";
import {createLocalModelRegistryAdapter} from "../../../../adapters/persistence/model";
import {dirname, join, resolve} from "node:path";
import {lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile} from "node:fs/promises";
import {createFilesystemContextResultByteStorageAdapter, createFilesystemContextResultOutputSourceAdapter} from "../../../../adapters/storage/filesystem/artifact-store";
import {createLocalArtifactCatalogPersistenceAdapter} from "../../../../adapters/storage/filesystem/artifact-catalog/createLocalArtifactCatalogAdapter";
import {createLocalArtifactStorageBindingAdapter} from "../../../../adapters/storage/filesystem/artifact-catalog/createLocalArtifactStorageBindingAdapter";
import {CONTEXT_RAG_DATABASE_MEDIA_TYPE} from "../../../../contracts/context-management";
import type {ContextGenerationTaskRequest} from "../../../../contracts/runtime";
import {composeHeadlessContextQueryPreview} from "../headlessContextQueryPreview";
import {AsyncLocalStorage} from "node:async_hooks";
import {composeDesktopHeadlessPlanReview} from "../../../desktop/composition/composeDesktopHeadlessPlanReview";
import {composeManagedHeadlessPlanReview} from "../../../server/composition/composeManagedHeadlessPlanReview";
import {composeHeadlessHostAutomation} from "../composeHeadlessHostAutomation";
import {composeAssistantCredentialOwner} from "../composeAssistantCredentialOwner";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import type {HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";
import type {HeadlessToolCallOutcome} from "../../../../application/ports/headless-tools";
import type {PreparedFrontierAssistant} from "../composeFrontierAssistantController";
import {fixture as trainingFixture} from "./headless-model-training-fixture";
import {createOriginalHeadlessTrainingTaskOwner, type OriginalTrainingRunOptions} from "../headlessModelTrainingTasks";
import {composeOriginalHeadlessReadLifetime} from "../composeOriginalHeadlessReadLifetime";

const control = () => ({signal: new AbortController().signal, isCurrent: () => true});
const busy = {kind: "not-dispatched", code: "headless.busy"};
type Base = Awaited<ReturnType<typeof publicSystemDesignFixture>>;

function composeControlFixtureOwners(options: Parameters<typeof composeDesktopHeadlessPlanReview>[0]) {
  const {originalModelInvocationCapture: _capture, ...ordinaryOptions} = options;
  const ordinary = composeDesktopHeadlessPlanReview(ordinaryOptions);
  // Prepare the exact stored proposal with the real ordinary metadata owner.
  // Native execution and every task control still use the captured owner.
  // The metadata-only surface also supports the explicitly fenced ledger read;
  // it exposes no run-step or native control that could bypass that fence.
  return {captured: composeDesktopHeadlessPlanReview(options), metadata: Object.freeze({execute: ordinary.execute})};
}

function composeManagedControlFixtureOwners(options: Parameters<typeof composeManagedHeadlessPlanReview>[0]) {
  const {originalModelInvocationCapture: _capture, ...ordinaryOptions} = options;
  const ordinary = composeManagedHeadlessPlanReview(ordinaryOptions);
  // Match the ordinary Desktop ledger source. The separately fenced read has
  // no native entry; execution and task controls retain their captured owner.
  // This fixture does not supply actual-host or native-execution qualification.
  return {captured: composeManagedHeadlessPlanReview(options), metadata: Object.freeze({
    execute(...args: Parameters<typeof ordinary>) {
      assert.equal(args[0].operation, "plan.status", "This fixture surface is metadata-only.");
      return ordinary(...args);
    },
  })};
}

test("actual approved training shares external admission and original controls without another model call", {timeout: 20_000}, async t => {
  const f = await trainingFixture(t, "Core"), book = createOriginalHeadlessTrainingTaskOwner();
  const {retainTask: _ownedByBook, ...options} = await f.makeOptions();
  let physical = false, keys = 0, app: PreparedFrontierAssistant | undefined;
  const originalStart = await options.resolveStart(); assert.ok(originalStart);
  const run: OriginalTrainingRunOptions = {...options, resolveStart: async () => async (...args) => {
    const accepted = await originalStart(...args); if (accepted.kind !== "accepted") return accepted;
    const original = accepted.task; assert.equal(typeof original.isSettled, "function");
    // A controlled physical fence can delay the real App fact, never replace it.
    return {...accepted, task: {...original, async isSettled() {return physical && await original.isSettled!();}}};
  }};
  const current = () => f.state.host && f.state.current;
  const owner: HeadlessAutomationOwner = {...f.scope, hostIncarnationId: f.host, automationId: randomUUID(), isCurrent: current};
  const credentials = composeAssistantCredentialOwner({async getSecret() {keys++; return "synthetic-openai-key";},
    async hasSecret() {return true;}, async setSecret() {assert.fail();}, async clearSecret() {assert.fail();}}, {currentScope: () => f.scope.organizationId});
  const assembly = composeHeadlessHostAutomation({host: {documents: f.root, hostIncarnationId: f.host, isHostCurrent: current, isAdmissionReady: current},
    catalog: {enablePlanReview: true, enableModelTaskControl: true, async forward(request) {
      if (request.operation === "plan.run-step") {
        assert.deepEqual(request, run.request); const invocation = book.prepareInvocation(run); assert.ok(invocation);
        assert.equal(assembly.originals.retainOriginalInvocation(invocation), true);
        const result = await invocation.invoke();
        if ("publishIfCurrent" in result && result.publishIfCurrent && !await result.publishIfCurrent(current)) return {ok: false as const, code: "headless.forbidden" as const};
        return result.result;
      }
      if (request.operation === "host.describe") {
        return composeOriginalHeadlessReadLifetime({originalModelInvocationCapture: assembly.originals},
          async () => ({ok: false as const, code: "headless.forbidden" as const}))();
      }
      const query = {documents: f.root, hostIncarnationId: f.host, scope: f.scope, request, isCurrent: current,
        authorize: async () => f.state.allowed && f.state.business};
      return request.operation === "models.training-task" ? book.read(query) : request.operation === "models.cancel-training" ? book.cancel(query) :
        {ok: false as const, code: "headless.forbidden" as const};
    }}, assistant: {credentials, containsProtectedContent: () => false, policy: async () => false,
      async requestReview() {assert.fail("No provider approval while occupied.");}, fetch: async () => {assert.fail("No provider call.");}}});
  const client = assembly.createExternalClient(owner); assert.ok(client);
  try {
    assert.equal((await client.call({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify(run.request.input)}, control())).kind, "unconfirmed");
    assert.equal(f.state.starts, 1); client.stop();
    const task = {kind: "plan-step", fingerprint: run.request.input.fingerprint, step: 1}, target = {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId};
    const status = {name: "aisb_model_workflow", argumentsJson: JSON.stringify({...target, selection: {kind: "training-task", task}})};
    assert.equal(reply(await client.call(status, control())).state, "queued");
    app = await assembly.controller.prepare({owner: {...owner, automationId: randomUUID()}, selection: {provider: "openai", modelId: "fixture-model"},
      definition: {modelId: "fixture-model", instructions: "Use approved app tools.", tools: assembly.broker.listTools()!, maxOutputTokens: 64, timeoutMs: 1000},
      limits: {maximumProviderCalls: 2, maximumToolSteps: 1, maximumAllocatedOutputTokens: 128, maximumTurnDurationMs: 1000}}, control()); assert.ok(app);
    const preparedKeys = keys;
    assert.deepEqual(await app.session.submit("Do not overlap.", control()), {kind: "not-dispatched", code: "assistant.busy"}); assert.equal(keys, preparedKeys);
    const cancelled = await client.call({name: "aisb_cancel_model_training", argumentsJson: JSON.stringify({...target, selection: task})}, control());
    assert.equal(reply(cancelled).cancellation, "requested-unconfirmed");
    assert.equal(f.state.cancels, 1); assert.equal(await client.observeOriginalSettlement(), false);
    physical = true; assert.equal(await client.observeOriginalSettlement(), true);
    const next = assembly.createExternalClient({...owner, automationId: randomUUID()}); assert.ok(next);
    assert.equal((await next.call({name: "aisb_host_describe", argumentsJson: "{}"}, control())).kind, "reply");
    assert.equal(f.state.starts, 1); assert.equal(f.state.creates, 1); assert.equal((await assembly.inspect()).phase, "idle");
  } finally {physical = true; f.state.status = "cancelled"; await client.observeOriginalSettlement(); app?.session.close();}
});

async function seedCSVSource(base: Base, rawDigest: string, sizeBytes: number) {
  const {organizationId, workspaceId} = base.scope, digest = normalizeIngestionSha256Digest(rawDigest), at = "2026-12-10T12:00:00.000Z";
  const sources = createStructuredIngestionAcquisitionRepository(base.documents), taskId = normalizeIngestionTaskId("source.task"),
    fileId = normalizeIngestionTaskFileId("source.file"), sourceId = normalizeIngestionSourceId("source.one"), snapshotId = normalizeIngestionSourceSnapshotId("snapshot.one");
  await sources.createTask(normalizeIngestionTaskRecord({schemaVersion: "1.0", taskId, organizationId, workspaceId,
    kind: "file-batch", status: "succeeded", revision: 1, cleanupPending: false, createdAt: at, updatedAt: at, completedAt: at,
    files: [{fileId, checkpointId: "source.checkpoint", fileName: "source.csv", mediaType: "text/csv", totalBytes: sizeBytes,
      acceptedBytes: sizeBytes, status: "finalized", nextChunkIndex: 1, lastChunk: {index: 0, sizeBytes, digest},
      output: {key: "source.one", mediaType: "text/csv", sizeBytes, digest, sourceId, sourceSnapshotId: snapshotId}}],
    progress: {acceptedBytes: sizeBytes, totalBytes: sizeBytes, totalItems: 1, completedItems: 1, percent: 100}}));
  await sources.createSourceSnapshot(normalizeIngestionSourceSnapshot({schemaVersion: "1.0", organizationId, workspaceId, sourceId, snapshotId,
    locator: {kind: "file", displayName: "source.csv"}, contentDigest: digest, sizeBytes, mediaType: "text/csv", rawArtifactKey: "source.one", capturedAt: at}));
  return {taskId, fileId};
}

test("actual saved Context query keeps its original shared client and task until physical cleanup", {timeout: 30_000}, async t => {
  const base = await publicSystemDesignFixture(t, "Desktop"), parent = resolve(".local-codex/t"); await mkdir(parent, {recursive: true});
  const directory = await realpath(await mkdtemp(join(parent, "shared-query-"))), identity = await lstat(directory, {bigint: true});
  const previous = {TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR};
  process.env.TEMP = process.env.TMP = process.env.TMPDIR = directory;
  const reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  const gate = Promise.withResolvers<void>(), state = {starts: 0, closed: false, physical: false};
  let client: ReturnType<ReturnType<typeof composeHeadlessHostAutomation>["createExternalClient"]>, app: PreparedFrontierAssistant | undefined;
  t.after(async () => {
    gate.resolve(); state.physical = true; await new Promise<void>(done => setImmediate(done));
    await client?.observeOriginalSettlement(); app?.session.close(); reconciler.stopObservation();
    await reconciler.settleAfterRuntimeStop(["python"]);
    const current = await lstat(directory, {bigint: true}); assert.ok(current.isDirectory() && !current.isSymbolicLink());
    assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino); assert.equal(await realpath(directory), directory); assert.equal(dirname(directory), await realpath(parent));
    await rm(directory, {recursive: true});
    for (const key of ["TEMP", "TMP", "TMPDIR"] as const) {if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];}
  });
  const sha = (bytes: Uint8Array | string) => "sha256:" + createHash("sha256").update(bytes).digest("hex");
  const sourceBytes = Buffer.from("text\nSynthetic query source.\n"), resultBytes = Buffer.from("Controlled synthetic archive bytes; no embedding model."),
    selected = await seedCSVSource(base, sha(sourceBytes), sourceBytes.length), at = "2026-12-10T12:00:00.000Z", handle = "synthetic.context.zip";
  const config = {...base.base, rootDirectory: directory, identity: base.identity, isOpen: base.current};
  const models = createLocalModelRegistryAdapter({rootDirectory: directory, filePath: join(directory, "model-registry/models.json"),
    documents: base.documents, discovery: {enabled: false}, now: () => at});
  const modelPath = join(directory, "empty-embedding-model");
  await models.registerDownloadedModel({workspaceId: base.scope.workspaceId, modelRecordId: "model.embedding", displayName: "Synthetic embedding", source: "local",
    provider: "huggingface", artifactForm: "full-model", modelId: "fixture/embedding", localPath: modelPath, taskTags: ["embeddings"], serializationFormat: "safetensors"});
  let payload!: ContextGenerationTaskRequest;
  const core = new ContextGenerationUseCase({taskReconciler: reconciler,
    embeddingModels: {async resolveExistingModel() {return {localModelReference: modelPath};}},
    taskPowerLifecycle: {async startTask() {}, async completeTask() {}},
    runtimeTaskRegistry: {async startTask() {assert.fail();}, async startTaskWithoutInstalling(request) {
      payload = request.payload as ContextGenerationTaskRequest;
      await writeFile(join(payload.runtime.runtimeWorkingDirectory, handle), resultBytes, {flag: "wx"});
      return {kind: "accepted" as const, value: {requestId: request.requestId!, status: "queued" as const}};
    }, async getTaskStatus(requestId) {
      const source = payload.sources[0], common = {artifactId: source.artifactId, digest: source.sourceDigest, mediaType: source.mediaType, sizeBytes: source.sizeBytes};
      return {requestId, workspaceId: base.scope.workspaceId, taskType: TaskType.CONTEXT_GENERATION, status: "succeeded", concurrencyClass: "cpu-heavy",
        data: {output: {name: handle, outputHandle: handle, mediaType: CONTEXT_RAG_DATABASE_MEDIA_TYPE, sizeBytes: resultBytes.length, digest: sha(resultBytes)},
          sourceInspections: [{...common, ready: true, sourceKind: "structured", format: "csv", textFields: ["text"], alreadyChunked: false, chunkCount: 1}],
          preview: {kind: payload.kind, name: payload.name, sourceCount: 1, manualEntryCount: 0, chunkCount: 1,
            items: [{id: "synthetic.chunk", kind: "chunk", text: "Synthetic content", citations: [{sourceArtifactId: source.artifactId, chunkIndex: 0}]}]},
          manifest: {schemaVersion: "1", kind: payload.kind, name: payload.name, mediaType: CONTEXT_RAG_DATABASE_MEDIA_TYPE, createdAt: at,
            sources: [{...common, chunkCount: 1, chunkingMode: "extracted"}], manualEntries: [], chunking: payload.chunking,
            embedding: {provider: "transformers", modelId: payload.embedding!.modelId, dimensions: 3}, sourceChecks: payload.sourceChecks}}} as never;
    }, async cancelTask() {assert.fail();}, async listTasks() {assert.fail();}},
    storage: {async retrieveArtifact() {return {ok: true, value: {descriptor: {key: "source.one", mediaType: "text/csv", sizeBytes: sourceBytes.length,
      metadata: {originalFileName: "source.csv"}}, content: sourceBytes}};}, async storeArtifact() {assert.fail();}, async deleteArtifact() {assert.fail();}} as never,
    storageBindings: {async readArtifactStorageBindings() {return {ok: true, value: {artifactId: "source.one", bindings: []}};},
      async upsertArtifactStorageBinding() {assert.fail();}, async deleteArtifactStorageBindings() {assert.fail();}} as never,
    artifactCatalog: {async readArtifactCatalogRecord() {return {ok: false, error: {code: "not-found", message: "Synthetic source."}};},
      async browseArtifactCatalogRecords() {assert.fail();}, async appendArtifactCatalogRecord() {assert.fail();}, async deleteArtifactCatalogRecord() {assert.fail();}} as never,
    resultSource: createFilesystemContextResultOutputSourceAdapter(), resultBytes: createFilesystemContextResultByteStorageAdapter({rootDirectory: directory})});
  const setup = composeDesktopHeadlessPlanReview({...config, getContextStart: async () => core.startAdmittedContext.bind(core), peekContextResults: () => core});
  const grant = {...base.grant, operations: HEADLESS_READ_OPERATIONS}, caps = {allowLocalFileSave: false, allowContextRagGeneration: true, allowContextResultSave: true, allowContextQuery: true};
  const popup = composeDesktopHeadlessPlanApprovals({...config, capturePlanReviewClients: async () => [{registeredClientId: base.scope.registeredClientId, isCurrent: base.current}]});
  async function approve(steps: unknown[], program: Pick<typeof setup, "execute"> = setup) {
    const input = {hostIncarnationId: base.host, workspaceId: base.scope.workspaceId, steps}, parsed = parseHeadlessBuildPlanProposal(input, base.host, caps); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    const proposal = readHeadlessPlanReviewAgentRequest({version, operation: "plan.submit", input: {...input, fingerprint}}, base.host, caps); assert.ok(proposal.ok);
    const proposed = await program.execute(proposal.request, grant, async () => grant); assert.ok(proposed.ok, JSON.stringify(proposed));
    const selection = {workspaceId: base.scope.workspaceId, registeredClientId: base.scope.registeredClientId, fingerprint};
    assert.ok((await popup.open(selection, {channel: "app-popup", isCurrent: base.current})).ok);
    assert.ok((await popup.decide(selection, {fingerprint, expectedRevision: 1, decision: {kind: "approve", mode: "whole-plan"}}, {channel: "app-popup", isCurrent: base.current})).ok);
    return {hostIncarnationId: base.host, workspaceId: base.scope.workspaceId, fingerprint, approvalRevision: 2, step: 1};
  }
  const generation = await approve([{operation: "context.generate-rag", idempotencyKey: randomUUID(), name: "Synthetic context", sources: [{kind: "ingestion-file", ...selected, taskRevision: 1}],
    settings: {kind: "rag-database", chunkCharacters: 500, overlapCharacters: 50, maximumChunks: 100, textFields: ["text"], modelRecordId: "model.embedding", modelUpdatedAt: at,
      batchSize: 4, device: "cpu", sourceChecks: {preset: "recommended", allowedLanguages: ["en"], requireLicenseMetadata: false, requireConsentMetadata: false, includeSourceAttribution: true}}}]);
  const generated = await setup.runStep!({version, operation: "plan.run-step", input: generation}, grant, async () => grant); assert.ok(generated.result.ok, JSON.stringify(generated));
  const taskId = (generated.result.value.reference as {taskId: string}).taskId, reviewed = await core.readAdmittedContextTask(taskId, base.scope); assert.ok(reviewed?.review);
  const saveInput = await approve([{operation: "context.save-result", idempotencyKey: randomUUID(), taskId, reportFingerprint: reviewed.review.reportFingerprint, name: "Synthetic context"}]);
  const saved = await setup.runStep!({version, operation: "plan.run-step", input: saveInput}, grant, async () => grant); assert.ok(saved.result.ok, JSON.stringify(saved));
  const reference = saved.result.value.reference;
  const browser = new ContextBrowserUseCases({isAcceptingQueries: base.current, embeddingModels: {async resolveExistingModel() {return {localModelReference: modelPath};}},
    catalog: createLocalArtifactCatalogPersistenceAdapter({rootDirectory: directory, documents: base.documents}),
    storageBindings: createLocalArtifactStorageBindingAdapter({rootDirectory: directory, documents: base.documents}),
    storage: {async retrieveArtifact(request: {key: string}) {const content = await readFile(join(directory, request.key)); return {ok: true, value: {content, descriptor: {key: request.key, sizeBytes: content.length}}};}} as never,
    runtime: {async query() {assert.fail();}, async inspectSource() {assert.fail();}, async inspectArtifact() {assert.fail();}, async queryAdmitted() {assert.fail("No original fallback.");},
      prepareOriginalAdmittedQuery(input, admission) {let used = false; return Object.freeze({async invoke() {
        assert.equal(used, false); used = true; state.starts++; assert.equal(input.query, "What is in the synthetic source?");
        assert.equal(await admission.issue(), "issued"); assert.equal(await admission.accept(admission.taskId), true);
        await gate.promise; admission.cleanupRetired?.(admission.taskId); state.closed = true;
        return {kind: "succeeded" as const, cleanupPending: false, matches: []};
      }, isSettled() {return used && state.closed && state.physical;}});}}, generation: core, deleteArtifact: {async execute() {assert.fail();}}});
  const owner: HeadlessAutomationOwner = {...base.scope, hostIncarnationId: base.host, automationId: randomUUID(), isCurrent: base.current};
  let queryProgram!: typeof setup, read!: DesktopHeadlessReadHandler;
  const credentials = composeAssistantCredentialOwner({async getSecret() {return "synthetic-openai-key";}, async hasSecret() {return true;}, async setSecret() {assert.fail();}, async clearSecret() {assert.fail();}}, {currentScope: () => base.scope.organizationId});
  const assembly = composeHeadlessHostAutomation({host: {documents: base.platform, hostIncarnationId: base.host, isHostCurrent: base.current, isAdmissionReady: base.current},
    catalog: {enablePlanReview: true, async forward(request) {
      if (request.operation === "plan.run-step") {const value = await queryProgram.runStep!(request, grant, async () => grant);
        if (value.publishIfCurrent && !await value.publishIfCurrent(base.current)) return {ok: false as const, code: "headless.forbidden" as const}; return value.result;}
      return read(request, async () => grant);
    }}, assistant: {credentials, containsProtectedContent: () => false, policy: async () => false, async requestReview() {assert.fail();}, fetch: async () => {assert.fail("No competing provider.");}}});
  const queryOwners = composeControlFixtureOwners({...config, getContextQueryOwner: async () => {assert.fail("No legacy owner.");},
    getOriginalContextQueryStart: async () => browser.prepareOriginalAdmittedContextQueryInvocation.bind(browser), originalModelInvocationCapture: assembly.originals});
  queryProgram = queryOwners.captured;
  read = composeDesktopHeadlessReads({hostIncarnationId: base.host, identity: base.identity, workspaceRepository: base.workspaces, authorization: base.authorization,
    isOpen: base.current, originalModelInvocationCapture: assembly.originals, getUseCases() {assert.fail();}, getContextTask: async () => composeHeadlessContextTask(base.platform,
      async () => core, {rootDirectory: directory, peekOwner: () => browser})});
  const question = "What is in the synthetic source?", queryInput = await approve([{operation: "context.query", idempotencyKey: randomUUID(), reference,
    queryDigest: sha(question), modelRecordId: "model.embedding", modelUpdatedAt: at, maximumResults: 5, embeddingDevice: "cpu"}], queryOwners.metadata);
  client = assembly.createExternalClient(owner); assert.ok(client);
  assert.equal((await client.call({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({...queryInput, contextQuery: question})}, control())).kind, "unconfirmed");
  client.stop(); assert.equal(state.starts, 1);
  const query = {name: "aisb_context_task", argumentsJson: JSON.stringify({hostIncarnationId: base.host, workspaceId: base.scope.workspaceId,
    selection: {kind: "plan-step", fingerprint: queryInput.fingerprint, step: 1}})};
  assert.equal(reply(await client.call(query, control())).state, "running");
  app = await assembly.controller.prepare({owner: {...owner, automationId: randomUUID()}, selection: {provider: "openai", modelId: "fixture-model"},
    definition: {modelId: "fixture-model", instructions: "Use approved tools.", tools: assembly.broker.listTools()!, maxOutputTokens: 64, timeoutMs: 1000},
    limits: {maximumProviderCalls: 2, maximumToolSteps: 1, maximumAllocatedOutputTokens: 128, maximumTurnDurationMs: 1000}}, control()); assert.ok(app);
  assert.equal((await app.session.submit("Do not overlap.", control())).kind, "not-dispatched");
  gate.resolve(); await new Promise<void>(done => setImmediate(done));
  assert.equal(await client.observeOriginalSettlement(), false, "Query completion alone cannot release physical custody.");
  state.physical = true; assert.equal(await client.observeOriginalSettlement(), true);
  const next = assembly.createExternalClient({...owner, automationId: randomUUID()}); assert.ok(next);
  reply(await next.call({name: "aisb_host_describe", argumentsJson: "{}"}, control())); assert.equal((await assembly.inspect()).phase, "idle"); assert.equal(state.starts, 1);
});
function reply(outcome: HeadlessToolCallOutcome) {
  assert.equal(outcome.kind, "reply", JSON.stringify(outcome)); if (outcome.kind !== "reply") assert.fail();
  const result = JSON.parse(outcome.resultJson); assert.equal(result.ok, true, outcome.resultJson); return result.value;
}
/** Real provider adapter, synthetic stream only: no network, model or paid call. */
function toolStream(argumentsJson: string) {
  const item = {id: "function-fixture", type: "function_call", name: "aisb_run_approved_build_step",
    call_id: "call-fixture", arguments: argumentsJson, status: "completed"};
  const events = [{type: "response.created", response: {id: "response-fixture"}},
    {type: "response.output_item.added", output_index: 0, item: {...item, status: "in_progress", arguments: ""}},
    {type: "response.function_call_arguments.delta", output_index: 0, item_id: item.id, delta: argumentsJson},
    {type: "response.function_call_arguments.done", output_index: 0, item_id: item.id, arguments: argumentsJson},
    {type: "response.output_item.done", output_index: 0, item},
    {type: "response.completed", response: {id: "response-fixture", status: "completed", output: [item]}}];
  return new Response(events.map((event, sequence_number) => `data: ${JSON.stringify({...event, sequence_number})}\n\n`).join(""),
    {headers: {"content-type": "text/event-stream"}});
}

async function fixture(t: TestContext, kind: "Desktop" | "Managed") {
  const f = await publicSystemTestFixture(t, kind, "Core");
  assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
  const approved = await f.status(); assert.ok(approved.ok); f.publicState.holdManifest = true;
  const input = {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
    fingerprint: f.fingerprint, approvalRevision: approved.value.revision, step: 1};
  const start = {name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify(input)},
    query = {name: "aisb_read_system", argumentsJson: JSON.stringify({hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
      systemTest: {kind: "plan-step", fingerprint: f.fingerprint, step: 1}})};
  const state = {http: 0, keys: 0, controls: 0, starts: 0, metadata: 0, business: true, beforeControl: async () => {}};
  const trustedGrant = new AsyncLocalStorage<typeof f.grant>();
  const getGrant = async () => trustedGrant.getStore() ?? await f.getGrant();
  const owner: HeadlessAutomationOwner = {...f.scope, hostIncarnationId: f.host, automationId: randomUUID(), isCurrent: () => state.business && f.current()};
  const credentials = composeAssistantCredentialOwner({async getSecret() {state.keys++; return "synthetic-openai-key";},
    async hasSecret() {return true;}, async setSecret() {assert.fail();}, async clearSecret() {assert.fail();}},
    {currentScope: () => f.scope.organizationId});
  let assembly!: ReturnType<typeof composeHeadlessHostAutomation>, prepared: PreparedFrontierAssistant | undefined;
  let desktop!: ReturnType<typeof composeDesktopHeadlessPlanReview>, managed!: ReturnType<typeof composeManagedHeadlessPlanReview>;
  let desktopLedger!: ReturnType<typeof composeControlFixtureOwners>["metadata"];
  let managedLedger!: ReturnType<typeof composeManagedControlFixtureOwners>["metadata"];
  let hostRead!: DesktopHeadlessReadHandler;
  assembly = composeHeadlessHostAutomation({host: {documents: f.platform, hostIncarnationId: f.host,
    isHostCurrent: () => true, isAdmissionReady: () => true},
    catalog: {managed: kind === "Managed", enablePlanReview: true, async forward(request, signal) {
      let result: any;
      if (request.operation === "host.describe") return hostRead(request, async () => ({...await getGrant(), operations: HEADLESS_READ_OPERATIONS}));
      if (request.operation === "plan.status") {
        state.metadata++;
        // This fixed ledger-only path prohibits background work before the
        // original Root read; it is not the generic read-result wire contract.
        assert.equal(assembly.originals.fenceBackgroundWork(), true);
        return kind === "Desktop" ? desktopLedger.execute(request, await getGrant(), getGrant) : managedLedger.execute(request, f.registration, f.current);
      }
      if (request.operation === "plan.run-step") {
        state.starts++;
        result = kind === "Desktop" ? await desktop.runStep?.(request, f.grant, f.getGrant) : await managed.runStep?.(request, f.registration, f.current);
      } else if (request.operation === "systems.test-task" || request.operation === "systems.cancel-test") {
        state.controls++; await state.beforeControl();
        result = request.operation === "systems.test-task" ? (kind === "Desktop" ? await desktop.readSystemTestTask?.(request, f.grant, f.getGrant) :
          await managed.readSystemTestTask?.(request, f.registration, f.current)) : (kind === "Desktop" ?
          await desktop.cancelSystemTest?.(request, f.grant, f.getGrant) : await managed.cancelSystemTest?.(request, f.registration, f.current));
      } else return {ok: false as const, code: "headless.forbidden" as const};
      if (!result || signal?.aborted) return {ok: false as const, code: "headless.forbidden" as const};
      let disclosed = result.result;
      const publish = () => !signal?.aborted && owner.isCurrent();
      const published = result.publishCurrentTask ? await result.publishCurrentTask((value: unknown) => {disclosed = value; return publish();}) :
        result.publishIfCurrent ? await result.publishIfCurrent(publish) : publish();
      return published ? disclosed : {ok: false as const, code: "headless.forbidden" as const};
    }}, assistant: {credentials, containsProtectedContent: () => false, policy: async () => true,
      async requestReview(view) {
        assert.ok(prepared);
        const decision = await new HeadlessBuildPlanReviewUseCase(prepared.reviews, () => 1000).decide({fingerprint: view.target.fingerprint,
          expectedRevision: view.state.revision, decision: {kind: "approve", mode: "whole-plan"}}, f.host, view.target.scope,
          {organizationId: f.scope.organizationId, principalId: f.scope.principalId, channel: "app-popup", isCurrent: owner.isCurrent, canDecide: async () => true});
        assert.equal(decision.ok, true);
      }, now: () => 1000, fetch: async () => {state.http++; return toolStream(start.argumentsJson);}}});
  const configuration = {...f.configuration, originalModelInvocationCapture: assembly.originals};
  const desktopOwners = composeControlFixtureOwners({...configuration, identity: f.identity, isOpen: f.current});
  desktop = desktopOwners.captured; desktopLedger = desktopOwners.metadata;
  const managedOwners = composeManagedControlFixtureOwners({...configuration, contexts: f.contexts, placement: f.placement});
  managed = managedOwners.captured; managedLedger = managedOwners.metadata;
  hostRead = composeDesktopHeadlessReads({hostIncarnationId: f.host, identity: f.identity, workspaceRepository: f.workspaces,
    authorization: f.authorization, getUseCases() {assert.fail("Host metadata cannot initialize features.");}, isOpen: f.current,
    originalModelInvocationCapture: assembly.originals});
  async function prepare() {
    prepared = await assembly.controller.prepare({owner, selection: {provider: "openai", modelId: "fixture-model"},
      definition: {modelId: "fixture-model", instructions: "Use the approved app tools.", tools: assembly.broker.listTools()!, maxOutputTokens: 64, timeoutMs: 1000},
      limits: {maximumProviderCalls: 3, maximumToolSteps: 2, maximumAllocatedOutputTokens: 192, maximumTurnDurationMs: 1000}}, control());
    assert.ok(prepared); return prepared;
  }
  async function cleanup() {
    f.releaseManifest(); desktop.closeSystemBuildAdmission(); managed.closeSystemBuildAdmission();
    await Promise.all([desktop.waitForSystemBuildIdle(), managed.waitForSystemBuildIdle()]); await f.cleanup();
  }
  return {f, assembly, owner, state, start, query, prepare, cleanup,
    bindOtherClient() {
      assert.equal(kind, "Desktop");
      const grant = Object.freeze({...f.grant, registeredClientId: randomUUID()});
      const client = assembly.createExternalClient({...owner, registeredClientId: grant.registeredClientId, automationId: randomUUID()}); assert.ok(client);
      // Host-selected immutable context; no request field chooses a grant.
      return {call: (request: {name: string; argumentsJson: string}) => trustedGrant.run(grant, () => client.call(request, control()))};
    },
    metadata: {name: "aisb_build_plan_approval_status", argumentsJson: JSON.stringify({hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, fingerprint: f.fingerprint})},
    cancel(taskId: string) {return {...start, argumentsJson: JSON.stringify({...input, cancelTestTaskId: taskId})};},
    async finish() {f.releaseManifest(); await Promise.all([desktop.waitForSystemBuildIdle(), managed.waitForSystemBuildIdle()]);}};
}

for (const kind of ["Desktop", "Managed"] as const) for (const chat of ["external", "in-app"] as const)
test(`${kind} ${chat} uses the actual original approved System task for status, cancellation and cross-client admission`, {timeout: 20_000}, async t => {
  const f = await fixture(t, kind);
  try {
    const external = f.assembly.createExternalClient(f.owner); assert.ok(external);
    const app = chat === "in-app" ? await f.prepare() : undefined;
    const started = app ? await app.session.submit("Run the approved reference test.", control()) : await external.call(f.start, control());
    assert.equal(started.kind, "unconfirmed", JSON.stringify(started)); await f.f.atManifest;
    app?.session.close(); external.stop();
    const original = app ? {call: app.session.controlTask!.bind(app.session), settled: app.session.isSettled.bind(app.session)} :
      {call: external.call.bind(external), settled: external.observeOriginalSettlement.bind(external)};
    const before = await f.assembly.inspect(), status = reply(await original.call(f.query, control()));
    assert.equal(typeof status.taskId, "string"); assert.equal(f.state.starts, 1); assert.equal(f.state.http, app ? 1 : 0);
    assert.deepEqual(await f.assembly.inspect(), before); assert.equal(await original.settled(), false);
    const other = f.assembly.createExternalClient({...f.owner, registeredClientId: randomUUID(), automationId: randomUUID()}); assert.ok(other);
    assert.deepEqual(await other.call(f.start, control()), busy); assert.equal(f.state.starts, 1);
    const cancel = reply(await original.call(f.cancel(status.taskId), control())); assert.equal(cancel.taskId, status.taskId);
    assert.equal(f.state.starts, 1); assert.equal(f.state.http, app ? 1 : 0);
    await f.finish(); assert.equal(await original.settled(), true);
    const nextTurn = f.assembly.createExternalClient({...f.owner, automationId: randomUUID()}); assert.ok(nextTurn);
    reply(await nextTurn.call(f.metadata, control())); assert.equal(f.state.metadata, 1);
    assert.equal((await f.assembly.inspect()).phase, "idle", "The next actual original metadata read retires its own distinct reservation.");
  } finally {await f.cleanup();}
});

test("a distinct trusted client receives its own read authority after original cleanup and cannot borrow the original approval", {timeout: 20_000}, async t => {
  const f = await fixture(t, "Desktop"), original = f.assembly.createExternalClient(f.owner); assert.ok(original);
  const other = f.bindOtherClient();
  try {
    assert.equal((await original.call(f.start, control())).kind, "unconfirmed"); await f.f.atManifest;
    assert.deepEqual(await other.call({name: "aisb_host_describe", argumentsJson: "{}"}), busy);
    await f.finish(); assert.equal(await original.observeOriginalSettlement(), true);
    const denied = await other.call(f.metadata); assert.equal(denied.kind, "reply");
    if (denied.kind !== "reply") assert.fail();
    assert.equal(JSON.parse(denied.resultJson).ok, false, "The original client's approval is not the new client's authority.");
    assert.equal((await f.assembly.inspect()).phase, "idle");
    reply(await other.call({name: "aisb_host_describe", argumentsJson: "{}"}));
    assert.equal((await f.assembly.inspect()).phase, "idle"); assert.equal(f.state.starts, 1); assert.equal(f.state.http, 0);
  } finally {await f.cleanup();}
});

for (const kind of ["Desktop", "Managed"] as const) for (const chat of ["external", "in-app"] as const)
test(`${kind} ${chat} retains actual control IO after background completion and suppresses withdrawn output`, {timeout: 20_000}, async t => {
  const f = await fixture(t, kind), entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let pending: Promise<HeadlessToolCallOutcome> | undefined;
  try {
    const external = f.assembly.createExternalClient(f.owner); assert.ok(external);
    const app = chat === "in-app" ? await f.prepare() : undefined;
    const started = app ? await app.session.submit("Run the approved reference test.", control()) : await external.call(f.start, control());
    assert.equal(started.kind, "unconfirmed"); await f.f.atManifest;
    app?.session.close(); external.stop();
    const original = app ? {call: app.session.controlTask!.bind(app.session), settled: app.session.isSettled.bind(app.session)} :
      {call: external.call.bind(external), settled: external.observeOriginalSettlement.bind(external)};
    f.state.beforeControl = async () => {entered.resolve(); await release.promise;};
    pending = original.call(f.query, control()); await entered.promise;
    await f.finish(); assert.equal(await original.settled(), false, "Actual background completion cannot close this pending control return.");
    const competitor = f.assembly.createExternalClient({...f.owner, automationId: randomUUID(), registeredClientId: randomUUID()}); assert.ok(competitor);
    assert.deepEqual(await competitor.call(f.metadata, control()), busy); assert.equal(f.state.metadata, 0);
    f.state.business = false; release.resolve();
    assert.deepEqual(await pending, {kind: "unconfirmed", code: "headless.unavailable"});
    assert.equal(await original.settled(), true, "Physical cleanup remains observable after business authority is withdrawn.");
    assert.equal(f.state.http, app ? 1 : 0); assert.equal(f.state.starts, 1); assert.equal(f.state.controls, 1);
  } finally {release.resolve(); await pending; await f.cleanup();}
});

test("actual conversation keeps its original native task, permits its own status and excludes the opposite chat", {timeout: 20_000}, async t => {
  const base = await publicSystemDesignFixture(t, "Desktop"), source = originalDelegatedConversationFixture();
  source.session.workspaceId = base.scope.workspaceId; source.approval.workspaceId = base.scope.workspaceId;
  source.state.runtimeWait = conversationGate();
  const owner: HeadlessAutomationOwner = {...base.scope, hostIncarnationId: base.host, automationId: randomUUID(), isCurrent: base.current};
  const input = {hostIncarnationId: base.host, workspaceId: base.scope.workspaceId, planId: source.session.sourceExecutionPlanId,
    planRevision: source.approval.sourcePlanRevision, sessionId: source.session.id, snapshotRevision: "snapshot.original", key: randomUUID(), text: "Synthetic question"};
  const grant = {...base.grant, conversation: true as const, operations: HEADLESS_READ_OPERATIONS};
  const workflow = {async prepare() {return {ok: true as const, value: {profile: {profileId: "builtin.workflow.conversation@1.0.0",
    source: {kind: "reviewed-execution-plan" as const, sourceId: input.planId, sourceRevision: input.planRevision},
    title: "Controlled conversation" as const, availability: "available" as const, blockers: []}, snapshotRevision: input.snapshotRevision,
    approvedSessionIds: [input.sessionId], actions: []}};}};
  let root!: ReturnType<typeof composeDesktopHeadlessConversation>, reads!: DesktopHeadlessReadHandler, http = 0;
  const credentials = composeAssistantCredentialOwner({async getSecret() {return "synthetic-openai-key";}, async hasSecret() {return true;},
    async setSecret() {assert.fail();}, async clearSecret() {assert.fail();}}, {currentScope: () => base.scope.organizationId});
  const assembly = composeHeadlessHostAutomation({host: {documents: base.platform, hostIncarnationId: base.host,
    isHostCurrent: () => true, isAdmissionReady: () => true}, catalog: {enableConversation: true, async forward(request) {
      if (request.operation === HEADLESS_APPROVED_TURN_OPERATION) {
        const {hostIncarnationId: _host, ...value} = request.input;
        return root.execute(value, {grant, currentGrant: async () => grant,
          fingerprint: text => createHmac("sha256", "synthetic-fixture-key").update(text).digest("hex")});
      }
      return reads(request, async () => grant);
    }}, assistant: {credentials, containsProtectedContent: () => false, policy: async () => false,
      async requestReview() {assert.fail("A competing turn cannot request provider approval.");}, fetch: async () => {http++; assert.fail("No paid/model call.");}}});
  root = composeDesktopHeadlessConversation({hostIncarnationId: base.host, identity: base.identity, platformDocuments: base.platform,
    rootDirectory: base.base.rootDirectory, workspaces: base.workspaces, authorization: base.authorization, workflows: workflow,
    sessions: source.memory.ports.sessionRepository, submit: source.useCase, readRole: async () => "owner", isOpen: base.current,
    retainOriginalInvocation: invocation => assembly.originals.retainOriginalInvocation(invocation)});
  reads = composeDesktopHeadlessReads({hostIncarnationId: base.host, identity: base.identity, workspaceRepository: base.workspaces,
    authorization: base.authorization, getUseCases() {assert.fail();}, isOpen: base.current, originalModelInvocationCapture: assembly.originals,
    conversationStatus: new HeadlessConversationStatusUseCase({sessions: source.memory.ports.sessionRepository,
      turns: source.memory.ports.turnRepository, runs: source.memory.ports.executionRunRepository})});
  const client = assembly.createExternalClient(owner); assert.ok(client);
  let app: PreparedFrontierAssistant | undefined;
  try {
    assert.equal((await client.call({name: "aisb_send_approved_turn", argumentsJson: JSON.stringify(input)}, control())).kind, "unconfirmed");
    for (let n = 0; n < 100 && source.calls.invoke !== 1; n++) await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(source.calls.invoke, 1);
    const turnId = [...source.memory.stores.turns.keys()][0]; assert.equal(typeof turnId, "string");
    const query = {name: "aisb_read_conversation_task", argumentsJson: JSON.stringify({hostIncarnationId: base.host,
      workspaceId: base.scope.workspaceId, sessionId: source.session.id, turnId})};
    client.stop(); assert.equal(reply(await client.call(query, control())).turnId, turnId);
    app = await assembly.controller.prepare({owner: {...owner, automationId: randomUUID()}, selection: {provider: "openai", modelId: "fixture-model"},
      definition: {modelId: "fixture-model", instructions: "Use current approved tools.", tools: assembly.broker.listTools()!, maxOutputTokens: 64, timeoutMs: 1000},
      limits: {maximumProviderCalls: 2, maximumToolSteps: 1, maximumAllocatedOutputTokens: 128, maximumTurnDurationMs: 1000}}, control());
    assert.ok(app); assert.equal((await app.session.submit("Do not overlap.", control())).kind, "not-dispatched"); assert.equal(http, 0);
    source.state.runtimeWait.release(); await root.drain(); assert.equal(await client.observeOriginalSettlement(), false);
    assert.equal(reply(await client.call(query, control())).turnStatus, "succeeded");
    source.state.physical = true; assert.equal(await client.observeOriginalSettlement(), true);
    const next = assembly.createExternalClient({...owner, automationId: randomUUID()}); assert.ok(next);
    assert.equal((await next.call({name: "aisb_host_describe", argumentsJson: "{}"}, control())).kind, "reply");
    assert.equal((await assembly.inspect()).phase, "idle"); assert.equal(source.calls.invoke, 1);
  } finally {source.state.runtimeWait.release(); root.stopAdmission(); await root.drain(); source.state.physical = true;
    await client.observeOriginalSettlement(); app?.session.close();}
});

test("actual approved download uses in-app original controls and excludes another chat through physical cleanup", {timeout: 20_000}, async t => {
  const base = await publicSystemDesignFixture(t, "Desktop"), state = {starts: 0, cancels: 0, physical: false, http: 0};
  const owner: HeadlessAutomationOwner = {...base.scope, hostIncarnationId: base.host, automationId: randomUUID(), isCurrent: base.current};
  const source = readModelDownloadSource({provider: "huggingface", modelId: "fixture/model", revision: "a".repeat(40), format: "transformers-safetensors",
    license: {kind: "unknown"}, files: ["config.json", "model.safetensors", "tokenizer.json"].map(path => ({path, sizeBytes: 10,
      integrity: {algorithm: path.endsWith("safetensors") ? "sha256" : "git-blob-sha1", digest: "b".repeat(path.endsWith("safetensors") ? 64 : 40)}})),
    totalBytes: 30, excludedFileCount: 0, sourceVerification: "provider-metadata", bytesVerification: "not-checked", runtimeReadiness: "not-checked"},
    {provider: "huggingface", modelId: "fixture/model", revision: "a".repeat(40)});
  const records = new Map<string, RuntimeTaskRecord>(), reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  const model = new ModelDownloadTasksUseCase({taskReconciler: reconciler,
    runtimeTaskRegistry: {async startTask() {assert.fail();}, async getTaskStatus() {assert.fail();}, async listTasks() {assert.fail();}, async cancelTask() {assert.fail();}},
    modelRegistry: {async registerDownloadedModel() {assert.fail("Save needs separate approval.");}} as never,
    modelDownloadCompletion: {async readCompletedModelDownload() {assert.fail();}},
    approvedModelSourceDownload: {async startApprovedModelSource(request) {
      state.starts++; const record: RuntimeTaskRecord = {requestId: request.requestId, workspaceId: base.scope.workspaceId,
        taskType: TaskType.MODEL_DOWNLOAD, concurrencyClass: "io", status: "running"}; records.set(request.requestId, record);
      return {kind: "accepted", value: {requestId: request.requestId, status: "running"}, task: Object.freeze({requestId: request.requestId,
        workspaceId: base.scope.workspaceId, modelId: source.modelId, revision: source.revision, manifestDigest: request.sourceManifest.manifestDigest,
        async read() {return {...record};}, async cancel() {state.cancels++; return {requestId: request.requestId, status: record.status, cancelled: true};},
        async readCompleted() {return undefined;}, async isSettled() {return state.physical;}, async refreshSettlement() {return state.physical;}})};
    }}});
  const preview = new PreviewHeadlessModelSourceUseCase({organizationId: base.scope.organizationId,
    provider: {async inspectModelDownloadSource() {return structuredClone(source);}}});
  const grant = {...base.grant, modelSourceRead: true as const, operations: HEADLESS_READ_OPERATIONS};
  let program!: ReturnType<typeof composeDesktopHeadlessPlanReview>, read!: DesktopHeadlessReadHandler,
    start!: {name: string; argumentsJson: string}, app: PreparedFrontierAssistant | undefined;
  const credentials = composeAssistantCredentialOwner({async getSecret() {return "synthetic-openai-key";}, async hasSecret() {return true;},
    async setSecret() {assert.fail();}, async clearSecret() {assert.fail();}}, {currentScope: () => base.scope.organizationId});
  const assembly = composeHeadlessHostAutomation({host: {documents: base.platform, hostIncarnationId: base.host,
    isHostCurrent: () => true, isAdmissionReady: () => true}, catalog: {enablePlanReview: true, enableModelTaskControl: true, async forward(request) {
      if (request.operation === "plan.run-step") {
        const result = await program.runStep?.(request, grant, async () => grant);
        if (!result || result.publishIfCurrent && !await result.publishIfCurrent(owner.isCurrent)) return {ok: false as const, code: "headless.forbidden" as const};
        return result.result;
      }
      if (request.operation === "models.cancel-download") return program.cancelModelDownload!(request, grant, async () => grant);
      return read(request, async () => grant);
    }}, assistant: {credentials, containsProtectedContent: () => false, policy: async () => true,
      async requestReview(view) {
        assert.ok(app); const decision = await new HeadlessBuildPlanReviewUseCase(app.reviews, Date.now).decide({fingerprint: view.target.fingerprint,
          expectedRevision: view.state.revision, decision: {kind: "approve", mode: "whole-plan"}}, base.host, view.target.scope,
          {...base.identity, channel: "app-popup", isCurrent: base.current, canDecide: async () => true}); assert.equal(decision.ok, true);
      }, fetch: async () => {state.http++; return toolStream(start.argumentsJson);}}});
  const programOwners = composeControlFixtureOwners({...base.base, identity: base.identity, isOpen: base.current, originalModelInvocationCapture: assembly.originals,
    getModelSourcePreview: async () => preview, getModelDownloadStart: async () => model.startApprovedSource.bind(model),
    getOriginalModelDownloadStart: async () => model.prepareOriginalApprovedSourceInvocation.bind(model), peekModelDownloadTasks: () => model});
  program = programOwners.captured;
  const readers = composeHeadlessModelTaskReaders({documents: base.platform, rootDirectory: base.base.rootDirectory, hostIncarnationId: base.host,
    placement: base.placement, isHostCurrent: base.current, peekOwner: () => model});
  read = composeDesktopHeadlessReads({hostIncarnationId: base.host, identity: base.identity, workspaceRepository: base.workspaces,
    authorization: base.authorization, getUseCases() {assert.fail();}, isOpen: base.current, originalModelInvocationCapture: assembly.originals, ...readers});
  try {
    const input = {hostIncarnationId: base.host, workspaceId: base.scope.workspaceId, steps: [{operation: "models.download", idempotencyKey: randomUUID(),
      name: "Synthetic model", sourceManifest: {source, manifestDigest: "sha256:" + createHash("sha256").update(JSON.stringify(source)).digest("hex")},
      allowedOrigins: ["https://huggingface.co"], maximumDurationSeconds: 30}]};
    const caps = {allowLocalFileSave: false, allowModelDownload: true}, parsed = parseHeadlessBuildPlanProposal(input, base.host, caps); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    const submit = readHeadlessPlanReviewAgentRequest({version, operation: "plan.submit", input: {...input, fingerprint}}, base.host, caps); assert.ok(submit.ok);
    assert.ok((await programOwners.metadata.execute(submit.request, grant, async () => grant)).ok);
    const popup = composeDesktopHeadlessPlanApprovals({...base.base, identity: base.identity, isOpen: base.current, allowModelDownloadReview: true,
      capturePlanReviewClients: async () => [{registeredClientId: owner.registeredClientId, isCurrent: base.current}]});
    const selection = {workspaceId: base.scope.workspaceId, registeredClientId: owner.registeredClientId, fingerprint};
    assert.ok((await popup.open(selection, {channel: "app-popup", isCurrent: base.current})).ok);
    assert.ok((await popup.decide(selection, {fingerprint, expectedRevision: 1, decision: {kind: "approve", mode: "whole-plan"}},
      {channel: "app-popup", isCurrent: base.current})).ok);
    const target = {hostIncarnationId: base.host, workspaceId: base.scope.workspaceId, fingerprint, approvalRevision: 2, step: 1};
    start = {name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify(target)};
    app = await assembly.controller.prepare({owner, selection: {provider: "openai", modelId: "fixture-model"},
      definition: {modelId: "fixture-model", instructions: "Use approved app tools.", tools: assembly.broker.listTools()!, maxOutputTokens: 64, timeoutMs: 1000},
      limits: {maximumProviderCalls: 3, maximumToolSteps: 2, maximumAllocatedOutputTokens: 192, maximumTurnDurationMs: 1000}}, control()); assert.ok(app?.session.controlTask);
    assert.equal((await app.session.submit("Download the approved fixture.", control())).kind, "unconfirmed"); app.session.close();
    const query = {name: "aisb_model_workflow", argumentsJson: JSON.stringify({hostIncarnationId: base.host, workspaceId: base.scope.workspaceId,
      selection: {kind: "plan-step", fingerprint, step: 1}})};
    const status = reply(await app.session.controlTask(query, control())); assert.equal(status.state, "running");
    const other = assembly.createExternalClient({...owner, automationId: randomUUID(), registeredClientId: randomUUID()}); assert.ok(other);
    assert.deepEqual(await other.call(start, control()), busy); assert.equal(state.starts, 1);
    reply(await app.session.controlTask({name: "aisb_cancel_model_download", argumentsJson: query.argumentsJson}, control()));
    assert.equal(state.cancels, 1); assert.equal(await app.session.isSettled(), false);
    for (const record of records.values()) record.status = "failed";
    state.physical = true; await reconciler.reconcileNow(); assert.equal(await app.session.isSettled(), true);
    const next = assembly.createExternalClient({...owner, automationId: randomUUID()}); assert.ok(next);
    assert.equal((await next.call({name: "aisb_host_describe", argumentsJson: "{}"}, control())).kind, "reply");
    assert.equal(state.starts, 1); assert.equal(state.http, 1); assert.equal((await assembly.inspect()).phase, "idle");
  } finally {state.physical = true; for (const record of records.values()) record.status = "failed";
    await reconciler.reconcileNow(); reconciler.stopObservation(); await app?.session.isSettled(); app?.session.close();}
});

test("actual provided Dataset source shares admission, status and review without a second chat or source replay", {timeout: 20_000}, async t => {
  const base = await publicSystemDesignFixture(t, "Desktop"), source = await originalAdmittedDatasetFixture(t, {externalAdmission: true});
  Object.assign(source.context, {organizationId: base.scope.organizationId, principalId: base.scope.principalId, workspaceId: base.scope.workspaceId});
  const selected = await seedCSVSource(base, source.sourceDigest, source.sourceSizeBytes);
  const owner: HeadlessAutomationOwner = {...base.scope, hostIncarnationId: base.host, automationId: randomUUID(), isCurrent: base.current};
  const grant = {...base.grant, operations: HEADLESS_READ_OPERATIONS};
  const credentials = composeAssistantCredentialOwner({async getSecret() {return "synthetic-openai-key";}, async hasSecret() {return true;},
    async setSecret() {assert.fail();}, async clearSecret() {assert.fail();}}, {currentScope: () => base.scope.organizationId});
  let program!: ReturnType<typeof composeDesktopHeadlessPlanReview>, read!: DesktopHeadlessReadHandler;
  const assembly = composeHeadlessHostAutomation({host: {documents: base.platform, hostIncarnationId: base.host,
    isHostCurrent: () => true, isAdmissionReady: () => true}, catalog: {enablePlanReview: true, async forward(request) {
      if (request.operation === "plan.run-step") {
        const result = await program.runStep?.(request, grant, async () => grant);
        if (!result || result.publishIfCurrent && !await result.publishIfCurrent(owner.isCurrent)) return {ok: false as const, code: "headless.forbidden" as const};
        return result.result;
      }
      return read(request, async () => grant);
    }}, assistant: {credentials, containsProtectedContent: () => false, policy: async () => false,
      async requestReview() {assert.fail("Busy admission precedes provider approval.");}, fetch: async () => {assert.fail("No provider call.");}}});
  const programOwners = composeControlFixtureOwners({...base.base, identity: base.identity, isOpen: base.current,
    originalModelInvocationCapture: assembly.originals,
    getDatasetStart: async () => source.useCase.startAdmittedLocalProvidedDataset.bind(source.useCase),
    getOriginalDatasetStart: async () => source.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation.bind(source.useCase)});
  program = programOwners.captured;
  read = composeDesktopHeadlessReads({hostIncarnationId: base.host, identity: base.identity, workspaceRepository: base.workspaces,
    authorization: base.authorization, getUseCases() {assert.fail();}, isOpen: base.current, originalModelInvocationCapture: assembly.originals,
    getDatasetTaskStatus: async () => composeHeadlessDatasetTaskStatus(base.platform, async () => source.useCase),
    getDatasetTaskReview: async () => composeHeadlessDatasetTaskReview(base.platform, async () => source.useCase)});
  const client = assembly.createExternalClient(owner); assert.ok(client); let app: PreparedFrontierAssistant | undefined;
  try {
    const input = {hostIncarnationId: base.host, workspaceId: base.scope.workspaceId, steps: [{operation: "data.prepare-local-dataset", idempotencyKey: randomUUID(),
      sources: [{...selected, taskRevision: 1}], recipe: {kind: "provided-instruction-rows-v1", inputColumn: "question", outputColumn: "answer"},
      split: {trainRatio: 0.8, validationRatio: 0.1, testRatio: 0.1, seed: 42}, qualityPreset: "recommended"}]};
    const caps = {allowLocalFileSave: false, allowLocalDatasetPreparation: true}, parsed = parseHeadlessBuildPlanProposal(input, base.host, caps); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    const submit = readHeadlessPlanReviewAgentRequest({version, operation: "plan.submit", input: {...input, fingerprint}}, base.host, caps); assert.ok(submit.ok);
    assert.ok((await programOwners.metadata.execute(submit.request, grant, async () => grant)).ok);
    const popup = composeDesktopHeadlessPlanApprovals({...base.base, identity: base.identity, isOpen: base.current,
      capturePlanReviewClients: async () => [{registeredClientId: owner.registeredClientId, isCurrent: base.current}]});
    const selection = {workspaceId: base.scope.workspaceId, registeredClientId: owner.registeredClientId, fingerprint};
    assert.ok((await popup.open(selection, {channel: "app-popup", isCurrent: base.current})).ok);
    assert.ok((await popup.decide(selection, {fingerprint, expectedRevision: 1, decision: {kind: "approve", mode: "whole-plan"}},
      {channel: "app-popup", isCurrent: base.current})).ok);
    const start = {name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({hostIncarnationId: base.host, workspaceId: base.scope.workspaceId,
      fingerprint, approvalRevision: 2, step: 1})};
    assert.equal((await client.call(start, control())).kind, "unconfirmed");
    assert.equal(source.calls.start, 1); source.reconciler.stopObservation(); client.stop();
    const argumentsJson = JSON.stringify({hostIncarnationId: base.host, workspaceId: base.scope.workspaceId, selection: {kind: "plan-step", fingerprint, step: 1}});
    const status = await client.call({name: "aisb_dataset_task_status", argumentsJson}, control());
    assert.equal(status.kind, "reply", JSON.stringify(status));
    assert.equal(reply(status).state, "running");
    assert.equal(reply(await client.call({name: "aisb_dataset_task_review", argumentsJson}, control())).review, null);
    app = await assembly.controller.prepare({owner: {...owner, automationId: randomUUID()}, selection: {provider: "openai", modelId: "fixture-model"},
      definition: {modelId: "fixture-model", instructions: "Use approved tools.", tools: assembly.broker.listTools()!, maxOutputTokens: 64, timeoutMs: 1000},
      limits: {maximumProviderCalls: 2, maximumToolSteps: 1, maximumAllocatedOutputTokens: 128, maximumTurnDurationMs: 1000}}, control()); assert.ok(app);
    assert.equal((await app.session.submit("Do not overlap.", control())).kind, "not-dispatched");
    assert.equal(source.calls.start, 1); assert.equal(source.calls.prepare, 1); assert.equal(await client.observeOriginalSettlement(), false);
    await source.finish(); assert.equal(await client.observeOriginalSettlement(), true);
    const next = assembly.createExternalClient({...owner, automationId: randomUUID()}); assert.ok(next);
    assert.equal((await next.call({name: "aisb_host_describe", argumentsJson: "{}"}, control())).kind, "reply");
    assert.equal((await assembly.inspect()).phase, "idle"); assert.equal(source.calls.start, 1);
  } finally {await source.finish(); source.reconciler.stopObservation(); await client.observeOriginalSettlement(); app?.session.close();}
});

test("actual admitted Context generation shares in-app admission and original status through cleanup", {timeout: 30_000}, async t => {
  const base = await publicSystemDesignFixture(t, "Desktop"), bytes = Buffer.from("text\nSynthetic source for the original Context job.\n");
  const digest = "sha256:" + createHash("sha256").update(bytes).digest("hex"), selected = await seedCSVSource(base, digest, bytes.length);
  const at = "2026-12-10T12:00:00.000Z", modelPath = resolve(".local-codex/t/controlled-context-model");
  const models = createLocalModelRegistryAdapter({rootDirectory: base.base.rootDirectory, filePath: "model-registry/models.json", documents: base.documents,
    discovery: {enabled: false}, now: () => at});
  await models.registerDownloadedModel({workspaceId: base.scope.workspaceId, modelRecordId: "model.embedding", displayName: "Synthetic embedding",
    source: "local", provider: "huggingface", artifactForm: "full-model", modelId: "fixture/embedding", localPath: modelPath,
    taskTags: ["embeddings"], serializationFormat: "safetensors"});
  const state = {starts: 0, reads: 0, physical: false, terminal: false, http: 0}, reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  const owner: HeadlessAutomationOwner = {...base.scope, hostIncarnationId: base.host, automationId: randomUUID(), isCurrent: base.current};
  const grant = {...base.grant, operations: HEADLESS_READ_OPERATIONS};
  let program!: ReturnType<typeof composeDesktopHeadlessPlanReview>, read!: DesktopHeadlessReadHandler,
    start!: {name: string; argumentsJson: string}, app: PreparedFrontierAssistant | undefined;
  const credentials = composeAssistantCredentialOwner({async getSecret() {return "synthetic-openai-key";}, async hasSecret() {return true;},
    async setSecret() {assert.fail();}, async clearSecret() {assert.fail();}}, {currentScope: () => base.scope.organizationId});
  const assembly = composeHeadlessHostAutomation({host: {documents: base.platform, hostIncarnationId: base.host,
    isHostCurrent: () => true, isAdmissionReady: () => true}, catalog: {enablePlanReview: true, async forward(request) {
      if (request.operation === "plan.run-step") {
        const result = await program.runStep?.(request, grant, async () => grant);
        if (!result || result.publishIfCurrent && !await result.publishIfCurrent(owner.isCurrent)) return {ok: false as const, code: "headless.forbidden" as const};
        return result.result;
      }
      return read(request, async () => grant);
    }}, assistant: {credentials, containsProtectedContent: () => false, policy: async () => true,
      async requestReview(view) {
        assert.ok(app); const decision = await new HeadlessBuildPlanReviewUseCase(app.reviews, Date.now).decide({fingerprint: view.target.fingerprint,
          expectedRevision: view.state.revision, decision: {kind: "approve", mode: "whole-plan"}}, base.host, view.target.scope,
          {...base.identity, channel: "app-popup", isCurrent: base.current, canDecide: async () => true}); assert.equal(decision.ok, true);
      }, fetch: async () => {state.http++; return toolStream(start.argumentsJson);}}});
  const core = new ContextGenerationUseCase({taskReconciler: reconciler, retainOriginalSettlement: witness => assembly.originals.retainOriginalModel(witness),
    workspaceRepository: base.workspaces, workspaceAuthorization: base.authorization,
    embeddingModels: {async resolveExistingModel(witness) {assert.equal(witness.modelRecordId, "model.embedding"); return {localModelReference: modelPath};}},
    runtimeTaskRegistry: {async startTask() {assert.fail();}, async startTaskWithoutInstalling() {assert.fail();}, async getTaskStatus() {assert.fail("No generic status.");},
      async listTasks() {assert.fail();}, async cancelTask() {assert.fail();}, async prepareContextTaskWithoutInstalling(request, admission) {
        let used = false;
        const cap = Object.freeze({async start() {
          assert.equal(used, false); await admission.assertAllowed(); admission.assertCurrent(); used = true; state.starts++;
          return {requestId: request.requestId!, status: "queued" as const};
        }, async read() {state.reads++; await admission.assertAllowed(); admission.assertCurrent();
          return {requestId: request.requestId!, workspaceId: base.scope.workspaceId, taskType: TaskType.CONTEXT_GENERATION,
            status: state.terminal ? "failed" as const : "running" as const, concurrencyClass: "cpu-heavy" as const};
        }, async cancel() {return {requestId: request.requestId!, status: "cancelled" as const, cancelled: true};},
          isSettled() {return used && state.physical;}, async refreshSettlement() {return used && state.physical;}, releaseUnused() {return !used;}});
        return cap;
      }},
    storage: {async retrieveArtifact() {return {ok: true, value: {descriptor: {key: "source.one", mediaType: "text/csv", sizeBytes: bytes.length,
      metadata: {originalFileName: "source.csv"}}, content: bytes}};}, async storeArtifact() {assert.fail();}, async deleteArtifact() {assert.fail();}} as never,
    storageBindings: {async readArtifactStorageBindings() {return {ok: true, value: {artifactId: "source.one", bindings: []}};},
      async upsertArtifactStorageBinding() {assert.fail();}, async deleteArtifactStorageBindings() {assert.fail();}} as never,
    artifactCatalog: {async readArtifactCatalogRecord() {return {ok: false, error: {code: "not-found", message: "No catalog source."}};},
      async browseArtifactCatalogRecords() {assert.fail();}, async appendArtifactCatalogRecord() {assert.fail();}, async deleteArtifactCatalogRecord() {assert.fail();}} as never,
    taskPowerLifecycle: {async startTask() {}, async completeTask() {}}});
  const programOwners = composeControlFixtureOwners({...base.base, identity: base.identity, isOpen: base.current, originalModelInvocationCapture: assembly.originals,
    getContextStart: async () => core.startAdmittedContext.bind(core), getOriginalContextStart: async () => core.prepareOriginalAdmittedContextInvocation.bind(core),
    peekContextResults: () => core});
  program = programOwners.captured;
  read = composeDesktopHeadlessReads({hostIncarnationId: base.host, identity: base.identity, workspaceRepository: base.workspaces, authorization: base.authorization,
    getUseCases() {assert.fail();}, isOpen: base.current, originalModelInvocationCapture: assembly.originals,
    getContextTask: async () => composeHeadlessContextTask(base.platform, async () => core)});
  try {
    const input = {hostIncarnationId: base.host, workspaceId: base.scope.workspaceId, steps: [{operation: "context.generate-rag", idempotencyKey: randomUUID(),
      name: "Synthetic context", sources: [{kind: "ingestion-file", ...selected, taskRevision: 1}], settings: {kind: "rag-database", chunkCharacters: 500,
        overlapCharacters: 50, maximumChunks: 100, textFields: ["text"], modelRecordId: "model.embedding", modelUpdatedAt: at, batchSize: 4, device: "cpu",
        sourceChecks: {preset: "recommended", allowedLanguages: ["en"], requireLicenseMetadata: false, requireConsentMetadata: false, includeSourceAttribution: true}}}]};
    const caps = {allowLocalFileSave: false, allowContextRagGeneration: true}, parsed = parseHeadlessBuildPlanProposal(input, base.host, caps); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    const submit = readHeadlessPlanReviewAgentRequest({version, operation: "plan.submit", input: {...input, fingerprint}}, base.host, caps); assert.ok(submit.ok);
    assert.ok((await programOwners.metadata.execute(submit.request, grant, async () => grant)).ok);
    const popup = composeDesktopHeadlessPlanApprovals({...base.base, identity: base.identity, isOpen: base.current,
      capturePlanReviewClients: async () => [{registeredClientId: owner.registeredClientId, isCurrent: base.current}]});
    const selection = {workspaceId: base.scope.workspaceId, registeredClientId: owner.registeredClientId, fingerprint};
    assert.ok((await popup.open(selection, {channel: "app-popup", isCurrent: base.current})).ok);
    assert.ok((await popup.decide(selection, {fingerprint, expectedRevision: 1, decision: {kind: "approve", mode: "whole-plan"}},
      {channel: "app-popup", isCurrent: base.current})).ok);
    start = {name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({hostIncarnationId: base.host, workspaceId: base.scope.workspaceId,
      fingerprint, approvalRevision: 2, step: 1})};
    app = await assembly.controller.prepare({owner, selection: {provider: "openai", modelId: "fixture-model"},
      definition: {modelId: "fixture-model", instructions: "Use approved app tools.", tools: assembly.broker.listTools()!, maxOutputTokens: 64, timeoutMs: 1000},
      limits: {maximumProviderCalls: 3, maximumToolSteps: 2, maximumAllocatedOutputTokens: 192, maximumTurnDurationMs: 10_000}}, control()); assert.ok(app?.session.controlTask);
    assert.equal((await app.session.submit("Build approved Context.", control())).kind, "unconfirmed");
    assert.equal(state.starts, 1, JSON.stringify(state)); app.session.close(); reconciler.stopObservation();
    const query = {name: "aisb_context_task", argumentsJson: JSON.stringify({hostIncarnationId: base.host, workspaceId: base.scope.workspaceId,
      selection: {kind: "plan-step", fingerprint, step: 1}})};
    assert.equal(reply(await app.session.controlTask(query, control())).state, "running");
    const other = assembly.createExternalClient({...owner, automationId: randomUUID(), registeredClientId: randomUUID()}); assert.ok(other);
    assert.deepEqual(await other.call(start, control()), busy); assert.equal(state.starts, 1); assert.equal(await app.session.isSettled(), false);
    state.physical = state.terminal = true; await reconciler.reconcileNow(); assert.equal(await app.session.isSettled(), true);
    const next = assembly.createExternalClient({...owner, automationId: randomUUID()}); assert.ok(next);
    assert.equal((await next.call({name: "aisb_host_describe", argumentsJson: "{}"}, control())).kind, "reply");
    assert.equal(state.http, 1); assert.equal(state.starts, 1); assert.equal((await assembly.inspect()).phase, "idle");
  } finally {state.physical = state.terminal = true; await reconciler.reconcileNow(); reconciler.stopObservation();
    await reconciler.settleAfterRuntimeStop(["python"]); await app?.session.isSettled(); app?.session.close();}
});
