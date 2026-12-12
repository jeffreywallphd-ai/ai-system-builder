import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test, {type TestContext} from "node:test";
import {openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy} from "../../../../adapters/persistence/sqlite";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createStructuredIngestionAcquisitionRepository, INGESTION_TASK_NAMESPACE} from "../../../../adapters/persistence/ingestion/createStructuredIngestionAcquisitionRepository";
import {normalizeIngestionTaskRecord, normalizeIngestionSourceSnapshot, normalizeIngestionTaskId, normalizeIngestionTaskFileId,
  normalizeIngestionSourceId, normalizeIngestionSourceSnapshotId, normalizeIngestionSha256Digest} from "../../../../contracts/ingestion";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {HEADLESS_CONTRACT_VERSION as version, isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal,
  readHeadlessPlanReviewAgentRequest, type HeadlessPlanStepRequest} from "../../../../contracts/headless";
import {AuthorizeWorkspaceOperationService, createOrganizationAuthorizationPolicy} from "../../../../application/services/security";
import type {HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {createStructuredHeadlessPlanReviewRepository} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {originalAdmittedDatasetFixture, deferredDataset} from "../../../../application/use-cases/tests/fixtures/original-admitted-dataset.fixture";
import {composeDesktopHeadlessPlanReview} from "../../../desktop/composition/composeDesktopHeadlessPlanReview";
import {composeManagedHeadlessPlanReview} from "../../../server/composition/composeManagedHeadlessPlanReview";
import {runPreparedHeadlessLocalDataset} from "../headlessPlanReview";

type Mode = "legacy" | "selected" | "missing" | "declined" | "async-retain" | "async-factory" | "missing-host" | "caller-ended" | "changed-source";
async function hostCase(t: TestContext, host: "Desktop" | "Managed", channel: "app-popup" | "authenticated-chat",
  approvalMode: "whole-plan" | "each-change", mode: Mode) {
  let database: Awaited<ReturnType<typeof openLocalSqliteDatabase>> | undefined;
  const f = await originalAdmittedDatasetFixture(t, {externalAdmission: true, allowLegacy: mode === "legacy",
    beforeCleanup: async () => {await database?.close();}});
  database = await openLocalSqliteDatabase({policy: resolveLocalSqliteDatabasePolicy({dataRootDirectory: f.directory})});
  const platform = database.documents, {organizationId, workspaceId, principalId} = f.context;
  const at = "2026-12-09T00:00:00.000Z", rawHost = randomUUID(); assert.ok(isHeadlessHostIncarnationId(rawHost));
  const hostIncarnationId = rawHost, registeredClientId = randomUUID(), identity = {organizationId, principalId,
    principalDisplayName: "Synthetic", createdAt: at, updatedAt: at};
  const repositories = createStructuredOrganizationRepositories(platform);
  await repositories.organizations.saveOrganization({organizationId, displayName: "Synthetic", status: "active", createdAt: at, updatedAt: at});
  await repositories.memberships.saveMembership({organizationId, principalId, role: "owner", status: "active", createdAt: at, updatedAt: at});
  const partition = platform.forOrganization(organizationId), workspaces = createLocalWorkspaceRepository({rootDirectory: f.directory, documents: partition});
  await workspaces.saveWorkspace({organizationId, workspaceId, status: "active", displayName: "Synthetic", createdAt: at, updatedAt: at});
  const contexts = {getCurrentOrganizationContext: () => ({organizationId, principalId})}, placement = createTenantPlacementConfig();
  const policy = createOrganizationAuthorizationPolicy({...repositories, tenantPlacement: placement});
  const authorization = new AuthorizeWorkspaceOperationService({organizationContext: contexts, authorizer: {async execute(input) {
    assert.equal(input.requiredScopes?.includes("model:read"), false, "Provided-only preparation requests no model permission.");
    if (!(await policy.authorize(input)).allowed) throw new Error("Synthetic permission denied.");
  }}});
  const sources = createStructuredIngestionAcquisitionRepository(partition), digest = normalizeIngestionSha256Digest(f.sourceDigest);
  const taskId = normalizeIngestionTaskId("source.task"), fileId = normalizeIngestionTaskFileId("source.file"),
    sourceId = normalizeIngestionSourceId("source.one"), snapshotId = normalizeIngestionSourceSnapshotId("snapshot.one");
  await sources.createTask(normalizeIngestionTaskRecord({schemaVersion: "1.0", taskId, organizationId, workspaceId,
    kind: "file-batch", status: "succeeded", revision: 1, cleanupPending: false, createdAt: at, updatedAt: at, completedAt: at,
    files: [{fileId, checkpointId: "source.checkpoint", fileName: "source.csv", mediaType: "text/csv", totalBytes: f.sourceSizeBytes,
      acceptedBytes: f.sourceSizeBytes, status: "finalized", nextChunkIndex: 1, lastChunk: {index: 0, sizeBytes: f.sourceSizeBytes, digest},
      output: {key: "source.one", mediaType: "text/csv", sizeBytes: f.sourceSizeBytes, digest, sourceId, sourceSnapshotId: snapshotId}}],
    progress: {acceptedBytes: f.sourceSizeBytes, totalBytes: f.sourceSizeBytes, totalItems: 1, completedItems: 1, percent: 100}}));
  await sources.createSourceSnapshot(normalizeIngestionSourceSnapshot({schemaVersion: "1.0", organizationId, workspaceId,
    sourceId, snapshotId, locator: {kind: "file", displayName: "source.csv"}, contentDigest: digest,
    sizeBytes: f.sourceSizeBytes, mediaType: "text/csv", rawArtifactKey: "source.one", capturedAt: at}));
  let hostLive = true, callerLive = true, rawLoads = 0, factories = 0;
  const retained: HeadlessAutomationInvocation<unknown>[] = [];
  const foreground: HeadlessAutomationInvocation<unknown>[] = [];
  const originalNative = new WeakSet<HeadlessAutomationInvocation<unknown>>();
  const current = () => hostLive && callerLive, scope = {organizationId, principalId, workspaceId, registeredClientId};
  const grant = {...scope, planReview: true as const, operations: [], workspaceIds: [workspaceId] as const, isCurrent: current};
  const registration = {...scope, purpose: "plan-review" as const, isCurrent: current};
  const getDatasetStart = async () => {rawLoads++; return f.useCase.startAdmittedLocalProvidedDataset.bind(f.useCase);};
  const getOriginalDatasetStart = async () => {
    factories++;
    if (mode === "async-factory") return (async () => undefined) as never;
    const prepare = f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation.bind(f.useCase);
    return (...args: Parameters<typeof prepare>) => {
      const invocation = prepare(...args);
      if (invocation) originalNative.add(invocation);
      return invocation;
    };
  };
  const capture = {retainOriginalInvocation(invocation: HeadlessAutomationInvocation<unknown>) {
    assert.equal(this, capture);
    // The original factory identity distinguishes native work from metadata
    // and request lifetimes, including requests made after native completion.
    if (!originalNative.has(invocation)) {
      assert.ok(!foreground.includes(invocation)); foreground.push(invocation); return true;
    }
    assert.ok(!foreground.includes(invocation));
    assert.equal(f.calls.bytes + f.calls.prepare + f.calls.start, 0, "Retain before effects.");
    if (mode === "declined") return false;
    if (mode === "async-retain") return Promise.resolve(true) as never;
    retained.push(invocation); return true;
  }};
  const selected = mode === "legacy" ? {} : {originalModelInvocationCapture: capture,
    ...(mode === "missing" ? {} : {getOriginalDatasetStart})};
  const systems = {composeHeadlessAuthoring() {assert.fail("No system or model operation.");}} as never;
  const desktop = composeDesktopHeadlessPlanReview({hostIncarnationId, identity, platform, rootDirectory: f.directory,
    workspaces, authorization, systems, isOpen: () => hostLive, getDatasetStart, ...selected});
  // SQLite exercises actual Managed composition; it does not qualify PostgreSQL or a browser host.
  const managedPlatform: StructuredDocumentStore = {...platform, async publishWithStableReads(check, publish) {
    return platform.runInOwnedTransaction!(async owner => await check(owner) && publish(), () => {});
  }};
  const managed = composeManagedHeadlessPlanReview({hostIncarnationId, platform: managedPlatform, rootDirectory: f.directory,
    workspaces, contexts, authorization, placement, systems, getDatasetStart, ...selected,
    ...(mode === "missing-host" ? {} : {isDatasetHostCurrent: () => hostLive})});
  const capability = {allowLocalFileSave: false, allowLocalDatasetPreparation: true};
  const input = {hostIncarnationId, workspaceId, steps: [{operation: "data.prepare-local-dataset", idempotencyKey: randomUUID(),
    sources: [{taskId, fileId, taskRevision: 1}], recipe: {kind: "provided-instruction-rows-v1", inputColumn: "question", outputColumn: "answer"},
    split: {trainRatio: 0.8, validationRatio: 0.1, testRatio: 0.1, seed: 42}, qualityPreset: "recommended"}]};
  const plan = parseHeadlessBuildPlanProposal(input, hostIncarnationId, capability); assert.ok(plan.ok, JSON.stringify(plan));
  const fingerprint = createHash("sha256").update(JSON.stringify(plan.preview)).digest("hex");
  const submit = readHeadlessPlanReviewAgentRequest({version, operation: "plan.submit", input: {...input, fingerprint}}, hostIncarnationId, capability); assert.ok(submit.ok);
  const submitted = host === "Desktop" ? await desktop.execute(submit.request, grant, async () => grant) : await managed(submit.request, registration, current);
  assert.ok(submitted.ok, JSON.stringify(submitted)); assert.equal(rawLoads + factories + f.calls.bytes + f.calls.warming, 0);
  const reviews = new HeadlessBuildPlanReviewUseCase(createStructuredHeadlessPlanReviewRepository(platform, async () => current()), Date.now);
  assert.equal((await reviews.decide({fingerprint, expectedRevision: 1, decision: approvalMode === "whole-plan"
    ? {kind: "approve", mode: approvalMode} : {kind: "approve", mode: approvalMode, step: 1}},
    hostIncarnationId, scope, {...identity, channel, isCurrent: current, canDecide: async () => current()})).ok, true);
  const request: HeadlessPlanStepRequest = {version, operation: "plan.run-step", input: {hostIncarnationId, workspaceId, fingerprint, approvalRevision: 2, step: 1}};
  const run = async () => {
    const reply = host === "Desktop" ? await desktop.runStep!(request, grant, async () => grant)
      : await managed.runStep!(request, registration, current);
    if (mode !== "legacy") {
      assert.ok(foreground.length > 0);
      for (const originalRequest of foreground) assert.equal(await originalRequest.isSettled(), true, "Original request closure is separate from native cleanup.");
    }
    return reply;
  };
  if (mode === "caller-ended") f.state.startWait = deferredDataset();
  const starting = run();
  if (mode === "caller-ended") {
    for (let n=0;n<400 && !f.calls.start;n++) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(f.calls.start, 1); callerLive = false; f.state.startWait!.release();
  }
  const started = await starting; f.reconciler.stopObservation();
  if (["missing", "declined", "async-retain", "async-factory", "missing-host"].includes(mode)) {
    assert.equal(started.result.ok, false); assert.equal(rawLoads + f.calls.bytes + f.calls.prepare + f.calls.start, 0);
    assert.equal(retained.length, 0); return;
  }
  if (mode === "caller-ended") assert.deepEqual(started.result, {ok: false, code: "headless.forbidden"});
  else assert.ok(started.result.ok, JSON.stringify(started));
  assert.equal(f.calls.start, 1); assert.equal(f.calls.prepare, mode === "legacy" ? 0 : 1);
  assert.equal(rawLoads, mode === "legacy" ? 1 : 0); assert.equal(retained.length, mode === "legacy" ? 0 : 1);
  assert.doesNotMatch(JSON.stringify(started), /source\.one|source\.csv|question|answer|localPath|runtimeWorkingDirectory/);
  if (mode === "changed-source") {
    const previous = await sources.readTask(workspaceId, taskId); assert.ok(previous);
    // Exact fault injection only in this newly created test database.
    await partition.writeDocument(INGESTION_TASK_NAMESPACE, `${workspaceId}/${taskId}`,
      {...previous, revision: 2}, {expectedRevision: 1});
    f.state.physical = true; f.state.terminal = true; await f.reconciler.reconcileNow();
    assert.equal(f.calls.read, 0, "Changed source witness denies the original business read before native IO.");
    assert.equal(await retained[0].isSettled(), false);
    await f.reconciler.settleAfterRuntimeStop(["python"]); assert.equal(await retained[0].isSettled(), true);
    return;
  }
  if (mode !== "legacy") {
    assert.equal(await retained[0].isSettled(), false); callerLive = false;
    await f.finish(); assert.equal(await retained[0].isSettled(), true, "Original job cleanup is independent of its closed request.");
    const before = {...f.calls}; assert.equal(await retained[0].isSettled(), true); assert.deepEqual(f.calls, before);
  }
  callerLive = true;
  const replay = await run(); assert.ok(replay.result.ok, JSON.stringify(replay)); assert.equal(replay.result.value.kind, "replayed");
  assert.equal(f.calls.start, 1); assert.equal(rawLoads, mode === "legacy" ? 1 : 0);
}

for (const host of ["Desktop", "Managed"] as const) for (const channel of ["app-popup", "authenticated-chat"] as const)
for (const approval of ["whole-plan", "each-change"] as const) for (const mode of ["legacy", "selected"] as const)
test(`${host} provided rows ${channel} ${approval} ${mode} preserves source policy and one-use execution`, t => hostCase(t, host, channel, approval, mode));

for (const host of ["Desktop", "Managed"] as const)
for (const mode of ["missing", "declined", "async-retain", "async-factory", "caller-ended", "changed-source"] as const)
test(`${host} original provided-row ${mode} preserves ownership without fallback`, t => hostCase(t, host, "app-popup", "whole-plan", mode));

test("Managed original provided-row execution requires its own host lifetime without model settings", t => hostCase(t, "Managed", "authenticated-chat", "each-change", "missing-host"));

test("original provided-row shared options reject malformed selection without caller hooks", async () => {
  let hooks = 0; const active = {get originalInvocation() {hooks++; throw new Error("No getter.");}};
  const proxy = new Proxy({}, {get() {hooks++; throw new Error("No proxy.");}}), inherited = Object.create({originalInvocation: {}});
  for (const value of [active, proxy, inherited, ...[null, false, [], {resolveStart: async () => undefined, retain: () => true, extra: true}]
    .map(originalInvocation => ({originalInvocation}))])
    assert.deepEqual(await runPreparedHeadlessLocalDataset(value as never), {result: {ok: false, code: "headless.operation-unconfirmed"}});
  assert.equal(hooks, 0);
});
