import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {mkdtemp, realpath, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy} from "../../../../adapters/persistence/sqlite";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createStructuredIngestionAcquisitionRepository} from "../../../../adapters/persistence/ingestion/createStructuredIngestionAcquisitionRepository";
import {createStructuredDatasetVersionRepository} from "../../../../adapters/persistence/dataset-version";
import {createLocalModelRegistryAdapter} from "../../../../adapters/persistence/model";
import {version as datasetFixture} from "../../../../application/use-cases/dataset-version/tests/headless-dataset-metadata.fixture";
import {normalizeDatasetVersionRecord} from "../../../../contracts/dataset";
import {createStructuredHeadlessPlanReviewRepository} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {AuthorizeWorkspaceOperationService, createOrganizationAuthorizationPolicy} from "../../../../application/services/security";
import {composeDesktopHeadlessPlanReview} from "../../../../hosts/desktop/composition/composeDesktopHeadlessPlanReview";
import {composeManagedHeadlessPlanReview} from "../../../../hosts/server/composition/composeManagedHeadlessPlanReview";
import {composeHeadlessContextTask, runPreparedHeadlessContextPack, type PrepareOriginalHeadlessContext} from "../headlessContextExecution";
import type {HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";
import {normalizeIngestionTaskRecord, normalizeIngestionSourceSnapshot, normalizeIngestionTaskId,
  normalizeIngestionTaskFileId, normalizeIngestionSourceId, normalizeIngestionSourceSnapshotId} from "../../../../contracts/ingestion";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {createContractError, createFailureResult} from "../../../../contracts/shared";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal,
  readHeadlessPlanReviewAgentRequest} from "../../../../contracts/headless";

type Host = "Desktop" | "Managed";
type OriginalSelection = "legacy" | "selected" | "missing" | "declined" | "async-retain" | "async-factory";
async function contextHostCase(host: Host, channel: "app-popup" | "authenticated-chat", mode: "whole-plan" | "each-change",
  kind: "pack" | "rag", original: OriginalSelection = "legacy") {
  const directory = await realpath(await mkdtemp(join(await realpath(tmpdir()), "headless-context-host-")));
  const db = await openLocalSqliteDatabase({policy: resolveLocalSqliteDatabasePolicy({dataRootDirectory: directory})});
  try {
    const platform = db.documents, organizationId = createOrganizationId("org.synthetic"), workspaceId = createWorkspaceId("workspace.synthetic");
    const hostIncarnationId = randomUUID(); assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
    const principalId = "principal.synthetic", registeredClientId = randomUUID(), at = "2026-11-17T00:00:00.000Z";
    const identity = {organizationId, principalId, principalDisplayName: "Synthetic", createdAt: at, updatedAt: at};
    const repositories = createStructuredOrganizationRepositories(platform);
    await repositories.organizations.saveOrganization({organizationId, displayName: "Synthetic", status: "active", createdAt: at, updatedAt: at});
    const membership = {organizationId, principalId, role: "owner" as const, status: "active" as const, createdAt: at, updatedAt: at};
    await repositories.memberships.saveMembership(membership);
    const documents = platform.forOrganization(organizationId), workspaces = createLocalWorkspaceRepository({rootDirectory: directory, documents});
    await workspaces.saveWorkspace({organizationId, workspaceId, status: "active", displayName: "Synthetic", createdAt: at, updatedAt: at});
    const contexts = {getCurrentOrganizationContext: () => ({organizationId, principalId})}, placement = createTenantPlacementConfig();
    const policy = createOrganizationAuthorizationPolicy({...repositories, tenantPlacement: placement});
    const baseAuthorization = new AuthorizeWorkspaceOperationService({organizationContext: contexts, authorizer: {async execute(input) {
      const decision = await policy.authorize(input); if (!decision.allowed) throw new Error("Synthetic access ended.");
    }}});
    let denyModelRead = false;
    const authorization = {async authorizeWorkspaceOperation(request: Parameters<typeof baseAuthorization.authorizeWorkspaceOperation>[0]) {
      if (denyModelRead && request.requiredScopes.includes("model:read")) throw new Error("Synthetic model permission ended.");
      return baseAuthorization.authorizeWorkspaceOperation(request);
    }};
    const sources = createStructuredIngestionAcquisitionRepository(documents), bytes = Buffer.from("question,answer\nSynthetic question,Synthetic answer\n");
    const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}` as const;
    const task = normalizeIngestionTaskRecord({schemaVersion: "1.0", taskId: normalizeIngestionTaskId("source.task"), organizationId, workspaceId, kind: "file-batch",
      status: "succeeded", revision: 1, cleanupPending: false, createdAt: at, updatedAt: at, completedAt: at,
      files: [{fileId: normalizeIngestionTaskFileId("source.file"), checkpointId: "source.checkpoint", fileName: "private-source.csv", mediaType: "text/csv",
        totalBytes: bytes.length, status: "finalized", acceptedBytes: bytes.length, nextChunkIndex: 1,
        lastChunk: {index: 0, sizeBytes: bytes.length, digest}, output: {key: "private/synthetic.csv", mediaType: "text/csv",
          sizeBytes: bytes.length, digest, sourceId: normalizeIngestionSourceId("source.one"), sourceSnapshotId: normalizeIngestionSourceSnapshotId("snapshot.one")}}],
      progress: {completedItems: 1, totalItems: 1, acceptedBytes: bytes.length, totalBytes: bytes.length, percent: 100}});
    await sources.createTask(task);
    await sources.createSourceSnapshot(normalizeIngestionSourceSnapshot({schemaVersion: "1.0", organizationId, workspaceId,
      sourceId: normalizeIngestionSourceId("source.one"), snapshotId: normalizeIngestionSourceSnapshotId("snapshot.one"), locator: {kind: "file", displayName: "private-source.csv"},
      contentDigest: digest, sizeBytes: bytes.length, mediaType: "text/csv", rawArtifactKey: "private/synthetic.csv", capturedAt: at}));
    const declaredLicense = channel === "app-popup" ? "cc-by-4.0" : "LicenseRef-Proprietary";
    const sample = datasetFixture(1);
    const savedVersion = normalizeDatasetVersionRecord({...sample, organizationId, workspaceId, createdBy: principalId,
      documentation: {...sample.documentation, license: declaredLicense}});
    await createStructuredDatasetVersionRepository(documents).createVersion(savedVersion);
    const models = createLocalModelRegistryAdapter({rootDirectory: directory, filePath: join(directory, "model-registry/models.json"),
      documents, discovery: {enabled: false}, now: () => at});
    const savedModel = {workspaceId, modelRecordId: "model.embedding", displayName: "Synthetic embedding", source: "local" as const,
      provider: "huggingface" as const, artifactForm: "full-model" as const, modelId: "synthetic/embedding",
      localPath: join(directory, "private/model"), taskTags: ["embeddings"] as const, serializationFormat: "safetensors" as const};
    if (kind === "rag") await models.registerDownloadedModel({...savedModel, taskTags: [...savedModel.taskTags]});
    let current = true, starts = 0, statusReads = 0, ownerResolutions = 0, loseAccessAfterStart = false, mutateModelBeforeIssue = false, changedIssues = 0;
    let forceNonstart = false, nonstartCalls = 0;
    let rawOwnerResolutions = 0, physical = false, factories = 0;
    const retained: HeadlessAutomationInvocation<unknown>[] = [];
    const foreground: HeadlessAutomationInvocation<unknown>[] = [];
    const originalNative = new WeakSet<HeadlessAutomationInvocation<unknown>>();
    const scope = {organizationId, principalId, workspaceId, registeredClientId};
    const registration = {...scope, purpose: "plan-review" as const, isCurrent: () => current};
    const grant = {...scope, planReview: true as const, operations: [], workspaceIds: [workspaceId] as const, isCurrent: () => current};
    const systems = {composeHeadlessAuthoring() {throw new Error("Context task cannot use system commands.");}} as never;
    const getContextStart = async () => async (command: any, context: any, admission: any) => {
      assert.equal(context.organizationId, organizationId); assert.equal(context.principalId, principalId);
      assert.equal(command.kind, kind === "rag" ? "rag-database" : "markdown-context-pack");
      if (forceNonstart) {
        nonstartCalls++;
        if (mode === "whole-plan") assert.equal(await admission.issue(), "issued");
        return {...createFailureResult(createContractError("unavailable", "Synthetic unavailable profile.")),
          admittedStartOutcome: "not-started" as const};
      }
      if (kind === "pack") assert.equal(command.contextPack.method, "none");
      else {
        assert.equal(admission.embeddingModel.modelRecordId, savedModel.modelRecordId);
        assert.equal(admission.embeddingModel.modelId, savedModel.modelId);
        assert.match(admission.embeddingModel.recordDigest, /^sha256:[a-f0-9]{64}$/);
        assert.equal("localModelReference" in command.embedding, false);
        if (mutateModelBeforeIssue) {
          await models.registerDownloadedModel({...savedModel, taskTags: [...savedModel.taskTags], localPath: join(directory, "private/replaced-model")});
          assert.equal(await admission.issue(), "denied", "Same logical ID and timestamp cannot hide changed saved model facts.");
          changedIssues++;
          throw new Error("Synthetic model changed before issue.");
        }
      }
      assert.match(admission.commandDigest, /^sha256:[a-f0-9]{64}$/); assert.equal(admission.sources[0].storageKey, "private/synthetic.csv");
      assert.equal(admission.sources.length, 2); assert.equal(admission.sources[0].declaredLicense, undefined);
      assert.equal(admission.sources[1].storageKey, savedVersion.artifacts[1].artifactKey);
      assert.equal(admission.sources[1].digest, savedVersion.artifacts[1].digest);
      assert.equal(admission.sources[1].declaredLicense, declaredLicense);
      assert.ok(await admission.stillAllowed()); assert.equal(await admission.issue(), "issued");
      starts++;
      if (loseAccessAfterStart) current = false;
      return {ok: true as const, value: {requestId: admission.taskId, taskType: "generate-context-artifact" as const, accepted: true as const, status: "queued" as const}};
    };
    const resolveContextStart = async () => {ownerResolutions++; rawOwnerResolutions++; return getContextStart();};
    const capture = {retainOriginalInvocation(invocation: HeadlessAutomationInvocation<unknown>) {
      assert.equal(this, capture);
      // Metadata and run-step requests have their own original lifetime. Only
      // the exact native factory result is the subject of the denial cases.
      if (!originalNative.has(invocation)) {
        assert.ok(!foreground.includes(invocation)); foreground.push(invocation); return true;
      }
      assert.ok(!foreground.includes(invocation));
      if (original === "declined") return false;
      if (original === "async-retain") return Promise.resolve(true) as never;
      retained.push(invocation); return true;
    }};
    const getOriginalContextStart = async (): Promise<PrepareOriginalHeadlessContext> => {
      ownerResolutions++; const start = await getContextStart();
      return (...args) => {
        factories++; let entered = false, closed = false;
        const invocation = Object.freeze({invoke: async () => {
          assert.ok(retained.includes(invocation), "Retain the same original invocation before effects.");
          if (entered) throw new Error("One original invocation only."); entered = true;
          try {return await start(...args);} finally {closed = true;}
        }, isSettled: async () => entered && closed && physical});
        originalNative.add(invocation);
        return original === "async-factory" ? Promise.resolve(invocation) as never : invocation;
      };
    };
    const selected = original === "legacy" ? {} : {originalModelInvocationCapture: capture,
      ...(original === "missing" ? {} : {getOriginalContextStart})};
    const desktop = composeDesktopHeadlessPlanReview({hostIncarnationId, identity, platform, rootDirectory: directory,
      workspaces, authorization, isOpen: () => current, systems, getContextStart: resolveContextStart, ...selected});
    // SQLite serializes this fixture's publication. Real Managed/PostgreSQL
    // stable-read behavior belongs to the controlled browser journey.
    const managedPlatform: StructuredDocumentStore = {...platform, async publishWithStableReads(check, publish) {
      return platform.runInOwnedTransaction!(async owner => await check(owner) && publish(), () => {});
    }};
    const managed = composeManagedHeadlessPlanReview({hostIncarnationId, platform: managedPlatform, rootDirectory: directory, workspaces,
      contexts, authorization, placement, systems, getContextStart: resolveContextStart, ...selected});
    const input = {hostIncarnationId, workspaceId, steps: [{operation: kind === "rag" ? "context.generate-rag" : "context.generate-pack", idempotencyKey: randomUUID(),
      name: "Support reference", sources: [{kind: "ingestion-file", taskId: "source.task", fileId: "source.file", taskRevision: 1},
        {kind: "dataset-version", datasetId: savedVersion.datasetId, versionId: savedVersion.versionId,
          versionDigest: savedVersion.versionDigest, role: "train"}],
      settings: {chunkCharacters: 500, overlapCharacters: 50, maximumChunks: 100, textFields: ["question", "answer"],
        ...(kind === "rag" ? {kind: "rag-database", modelRecordId: savedModel.modelRecordId, modelUpdatedAt: at, batchSize: 4, device: "cpu",
          sourceChecks: {preset: "recommended", allowedLanguages: ["en"], requireLicenseMetadata: false, requireConsentMetadata: false, includeSourceAttribution: true}}
          : {kind: "markdown-context-pack", cleaningPreset: "standard"})}}]};
    const capabilities = {allowLocalFileSave: false, allowContextPackGeneration: true, allowContextRagGeneration: true};
    const plan = parseHeadlessBuildPlanProposal(input, hostIncarnationId, capabilities);
    assert.ok(plan.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(plan.preview)).digest("hex");
    const submit = readHeadlessPlanReviewAgentRequest({version: HEADLESS_CONTRACT_VERSION, operation: "plan.submit",
      input: {...input, fingerprint}}, hostIncarnationId, capabilities);
    assert.ok(submit.ok);
    const submitted = host === "Desktop" ? await desktop.execute(submit.request, grant, async () => grant)
      : await managed(submit.request, registration, () => current);
    assert.ok(submitted.ok, JSON.stringify(submitted));
    assert.doesNotMatch(JSON.stringify(submitted), /contextModels|recordDigest|private\/model/);
    const step = {version: HEADLESS_CONTRACT_VERSION, operation: "plan.run-step" as const,
      input: {hostIncarnationId, workspaceId, fingerprint, step: 1, approvalRevision: 2}} as const;
    const run = async () => {
      const reply = host === "Desktop" ? await desktop.runStep!(step, grant, async () => grant)
        : await managed.runStep!(step, registration, () => current);
      if (original !== "legacy") {
        assert.ok(foreground.length > 0);
        for (const request of foreground) assert.equal(await request.isSettled(), true, "Original request closure is separate from native completion.");
      }
      return reply;
    };
    assert.equal((await run()).result.ok, false); assert.equal(starts, 0);
    const reviews = createStructuredHeadlessPlanReviewRepository(platform, async () => current);
    const app = new HeadlessBuildPlanReviewUseCase(reviews, Date.now);
    const approved = await app.decide({fingerprint, expectedRevision: 1, decision: mode === "whole-plan"
      ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}},
      hostIncarnationId, scope, {...identity, channel, isCurrent: () => current, canDecide: async () => current});
    assert.ok(approved.ok);
    if (kind === "rag") {
      denyModelRead = true;
      assert.equal((await run()).result.ok, false); assert.equal(starts, 0);
      denyModelRead = false;
      await models.registerDownloadedModel({...savedModel, taskTags: [...savedModel.taskTags], localPath: join(directory, "private/before-first-run")});
      const beforePreparation = ownerResolutions;
      assert.equal((await run()).result.ok, false, "Proposal-time model facts must survive approval and bind the first run.");
      assert.equal(starts, 0); assert.equal(ownerResolutions, beforePreparation, "Stale input must not resolve the runtime owner.");
      await models.registerDownloadedModel({...savedModel, taskTags: [...savedModel.taskTags]});
    }
    if (original !== "legacy" && original !== "selected") {
      assert.equal((await run()).result.ok, false); assert.equal(starts, 0);
      assert.equal(rawOwnerResolutions, 0, "A selected refusal cannot use the legacy resolver.");
      assert.equal(retained.length, 0);
      assert.equal(factories, original === "missing" ? 0 : 1);
      return;
    }
    loseAccessAfterStart = true;
    assert.equal((await run()).result.ok, false); assert.equal(starts, 1);
    if (original === "selected") {
      assert.equal(retained.length, 1); assert.equal(factories, 1); assert.equal(rawOwnerResolutions, 0);
      const before = {starts, statusReads, ownerResolutions};
      assert.equal(await retained[0].isSettled(), false);
      physical = true;
      assert.equal(await retained[0].isSettled(), true, "Original physical closure survives withdrawn outward access.");
      assert.deepEqual({starts, statusReads, ownerResolutions}, before, "Original observation performs no business IO.");
    }
    current = true; loseAccessAfterStart = false;
    const replay = await run(); assert.ok(replay.result.ok, JSON.stringify(replay));
    assert.equal(replay.result.value.kind, "replayed"); assert.equal(starts, 1);
    assert.doesNotMatch(JSON.stringify(replay), /private\/synthetic|private-source|storageKey|sourceArtifactIds/);
    assert.equal(await replay.publishIfCurrent?.(() => true), true);
    if (kind === "rag") {
      const changedInput = {...input, steps: [{...input.steps[0], idempotencyKey: randomUUID(), name: "Changed-model denial"}]};
      const changedPlan = parseHeadlessBuildPlanProposal(changedInput, hostIncarnationId, capabilities); assert.ok(changedPlan.ok);
      const changedFingerprint = createHash("sha256").update(JSON.stringify(changedPlan.preview)).digest("hex");
      const changedSubmit = readHeadlessPlanReviewAgentRequest({version: HEADLESS_CONTRACT_VERSION, operation: "plan.submit",
        input: {...changedInput, fingerprint: changedFingerprint}}, hostIncarnationId, capabilities); assert.ok(changedSubmit.ok);
      const result = host === "Desktop" ? await desktop.execute(changedSubmit.request, grant, async () => grant)
        : await managed(changedSubmit.request, registration, () => current); assert.ok(result.ok);
      assert.equal((await app.decide({fingerprint: changedFingerprint, expectedRevision: 1,
        decision: {kind: "approve", mode: "whole-plan"}}, hostIncarnationId, scope,
        {...identity, channel, isCurrent: () => current, canDecide: async () => current})).ok, true);
      const changedStep = {...step, input: {...step.input, fingerprint: changedFingerprint}};
      const runChanged = () => host === "Desktop" ? desktop.runStep!(changedStep, grant, async () => grant)
        : managed.runStep!(changedStep, registration, () => current);
      mutateModelBeforeIssue = true;
      assert.equal((await runChanged()).result.ok, false); assert.equal(starts, 1); assert.equal(changedIssues, 1);
      assert.equal((await runChanged()).result.ok, false); assert.equal(starts, 1); assert.equal(changedIssues, 1);
      mutateModelBeforeIssue = false;
      const acceptedAfterModelChange = await run();
      assert.ok(acceptedAfterModelChange.result.ok, "An accepted historical receipt remains replayable after model metadata changes.");
      assert.equal(acceptedAfterModelChange.result.value.kind, "replayed"); assert.equal(starts, 1);
    }
    const deniedInput = {...input, steps: [{...input.steps[0], idempotencyKey: randomUUID(), name: "Unavailable profile"}]};
    const deniedPlan = parseHeadlessBuildPlanProposal(deniedInput, hostIncarnationId, capabilities); assert.ok(deniedPlan.ok);
    const deniedFingerprint = createHash("sha256").update(JSON.stringify(deniedPlan.preview)).digest("hex");
    const deniedSubmit = readHeadlessPlanReviewAgentRequest({version: HEADLESS_CONTRACT_VERSION, operation: "plan.submit",
      input: {...deniedInput, fingerprint: deniedFingerprint}}, hostIncarnationId, capabilities); assert.ok(deniedSubmit.ok);
    const deniedSubmitted = host === "Desktop" ? await desktop.execute(deniedSubmit.request, grant, async () => grant)
      : await managed(deniedSubmit.request, registration, () => current); assert.ok(deniedSubmitted.ok);
    assert.ok((await app.decide({fingerprint: deniedFingerprint, expectedRevision: 1, decision: mode === "whole-plan"
      ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}}, hostIncarnationId, scope,
      {...identity, channel, isCurrent: () => current, canDecide: async () => current})).ok);
    const deniedStep = {...step, input: {...step.input, fingerprint: deniedFingerprint}};
    const runDenied = () => host === "Desktop" ? desktop.runStep!(deniedStep, grant, async () => grant)
      : managed.runStep!(deniedStep, registration, () => current);
    forceNonstart = true;
    assert.deepEqual((await runDenied()).result, {ok: false, code: "headless.not-started"});
    forceNonstart = false;
    assert.deepEqual((await runDenied()).result, {ok: false, code: "headless.not-started"});
    assert.equal(nonstartCalls, 1); assert.equal(starts, 1, "A recorded non-start can never become a fresh dispatch.");
    current = false;
    assert.deepEqual((await runDenied()).result, {ok: false, code: "headless.forbidden"});
    current = true;
    let retireWhileOpening = false, processorOpens = 0;
    const status = composeHeadlessContextTask(platform, async () => {
      processorOpens++; if (retireWhileOpening) current = false;
      return {async readAdmittedContextTask(taskId) {
      statusReads++; return {taskId, state: "review-required" as const, review: {kind: kind === "rag" ? "rag-database" as const : "markdown-context-pack" as const, reportFingerprint: "b".repeat(64), sourceCount: 2, chunkCount: 2, sizeBytes: 500, requiresExplicitSave: true as const}};
    }};});
    const query = {version: HEADLESS_CONTRACT_VERSION, operation: "context.task" as const,
      input: {hostIncarnationId, workspaceId, selection: {kind: "plan-step" as const, fingerprint, step: 1}}} as const;
    const authority = {context: scope, clientId: registeredClientId, stillAllowed: async () => current};
    assert.equal((await status.execute(query, authority)).ok, true); assert.equal(statusReads, 1);
    assert.equal((await status.execute({...query, input: {...query.input, selection: {...query.input.selection, fingerprint: deniedFingerprint}}}, authority)).ok, false);
    assert.equal(statusReads, 1, "A non-start record cannot be adopted as an accepted task.");
    assert.equal((await status.execute(query, {...authority, clientId: randomUUID()})).ok, false); assert.equal(statusReads, 1);
    assert.equal(processorOpens, 1, "A foreign client must not resolve the processor.");
    retireWhileOpening = true;
    assert.equal((await status.execute(query, authority)).ok, false); assert.equal(statusReads, 1);
    current = true; retireWhileOpening = false;
    await repositories.memberships.saveMembership({...membership, status: "removed"});
    assert.equal(await replay.publishIfCurrent?.(() => true), false);
    assert.equal((await run()).result.ok, false); assert.equal(starts, 1);
    if (original === "selected") assert.equal(rawOwnerResolutions, 0);
  } finally {await db.close(); await rm(directory, {recursive: true, force: true});}
}

for (const host of ["Desktop", "Managed"] as const) for (const channel of ["app-popup", "authenticated-chat"] as const)
for (const mode of ["whole-plan", "each-change"] as const) for (const kind of ["pack", "rag"] as const)
test(`${host} approved Context ${kind} ${channel} ${mode} starts once and retains an accepted receipt after outward access ends`,
  () => contextHostCase(host, channel, mode, kind));

for (const host of ["Desktop", "Managed"] as const) for (const kind of ["pack", "rag"] as const)
test(`${host} selected original Context ${kind} registers before effects and keeps original completion separate from Start and status`,
  () => contextHostCase(host, "app-popup", "whole-plan", kind, "selected"));

for (const host of ["Desktop", "Managed"] as const) for (const failure of ["missing", "declined", "async-retain", "async-factory"] as const)
test(`${host} selected original Context ${failure} refuses before effects without legacy fallback`,
  () => contextHostCase(host, "authenticated-chat", "each-change", "pack", failure));

test("selected Context registration refuses active or malformed options without evaluating caller hooks", async () => {
  let hooks = 0;
  const active = {get originalInvocation() {hooks++; throw new Error("No getter evaluation.");}};
  const inherited = Object.create({originalInvocation: {}});
  const pair = {get resolveStart() {hooks++; throw new Error("No getter evaluation.");}, retain: () => true};
  const proxy = new Proxy({}, {get() {hooks++; throw new Error("No proxy evaluation.");}});
  const values = [active, inherited, proxy, ...[null, false, 1, "selected", [], pair, proxy,
    {resolveStart: async () => undefined, retain: () => true, extra: true}].map(originalInvocation => ({originalInvocation}))];
  for (const value of values) assert.deepEqual(await runPreparedHeadlessContextPack(value as never),
    {result: {ok: false, code: "headless.operation-unconfirmed"}});
  assert.equal(hooks, 0);
});
