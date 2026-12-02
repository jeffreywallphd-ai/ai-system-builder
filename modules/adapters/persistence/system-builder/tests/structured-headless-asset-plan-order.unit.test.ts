import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {lstat, mkdtemp, realpath, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";
import test, {type TestContext} from "node:test";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../shared";
import {openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy} from "../../sqlite";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal, HEADLESS_PLAN_REVIEW_MAX_REQUEST_BYTES,
  readDesktopPlanApprovalView} from "../../../../contracts/headless";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import type {HeadlessPlanReviewState} from "../../../../application/ports/system-builder/headless-build-plan-review.port";
import {createStructuredHeadlessPlanReviewRepository, createStructuredHeadlessStoredPlanReviewRepository,
  readStructuredHeadlessPlanModelPermission, readStructuredHeadlessTrainingSavePlanPermission,
  readStructuredApprovedPlan} from "../createStructuredHeadlessPlanReviewRepository";

const namespace = "headless/system-builder/plan-reviews";
type Stored = Record<string, unknown> & {version: number; state: HeadlessPlanReviewState; proposalJson: string; bindingVersion: number};
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
/** PostgreSQL orders object keys; preserve arrays and strings exactly. */
function jsonbOrder<T>(value: T): T {
  if (Array.isArray(value)) return value.map(jsonbOrder) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value)
    .sort(([a], [b]) => Buffer.byteLength(a) - Buffer.byteLength(b) || Buffer.compare(Buffer.from(a), Buffer.from(b)))
    .map(([key, item]) => [key, jsonbOrder(item)])) as T;
  return value;
}
function reorderedReads(owner: StructuredDocumentStore): StructuredDocumentStore {
  return {...owner,
    forOrganization: id => reorderedReads(owner.forOrganization(id)),
    async readDocument<T>(area: string, key: string) {const row = await owner.readDocument<T>(area, key); return row ? {...row, value: jsonbOrder(row.value)} : undefined;},
    async listDocuments<T>(area: string) {return (await owner.listDocuments<T>(area)).map(row => ({...row, value: jsonbOrder(row.value)}));},
    runInTransaction: work => owner.runInTransaction(tx => work(reorderedReads(tx))),
    ...(owner.runInOwnedTransaction ? {runInOwnedTransaction: <T>(work: (tx: StructuredDocumentStore) => Promise<T>, fence: () => void) =>
      owner.runInOwnedTransaction!(tx => work(reorderedReads(tx)), fence)} : {}),
  };
}
async function fixture(t: TestContext, storage: "Core" | "SQLite" = "Core", mode: "asset" | "ordinary" | "rag" | "saved-training" = "asset") {
  let database: Awaited<ReturnType<typeof openLocalSqliteDatabase>> | undefined;
  if (storage === "SQLite") {
    const boundary = await realpath(tmpdir()), directory = await realpath(await mkdtemp(join(boundary, "asset-order-")));
    const identity = await lstat(directory, {bigint: true});
    database = await openLocalSqliteDatabase({policy: resolveLocalSqliteDatabasePolicy({dataRootDirectory: directory})});
    t.after(async () => {await database?.close(); const current = await lstat(directory, {bigint: true});
      assert.equal(dirname(directory), boundary); assert.equal(await realpath(directory), directory);
      assert.ok(current.isDirectory() && !current.isSymbolicLink()); assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
      await rm(directory, {recursive: true});});
  }
  const original = database?.documents ?? createInMemoryStructuredDocumentStore(), root = reorderedReads(original);
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const scope = {organizationId: createOrganizationId("org.asset-order"), workspaceId: createWorkspaceId("workspace.asset-order"),
    principalId: "principal.synthetic", registeredClientId: randomUUID()};
  const fields = Array.from({length: 8}, (_, index) => ({fieldId: `field${index}`, valueKind: "string", label: `Field ${index}`}));
  const draft = {operation: "assets.change-draft", idempotencyKey: randomUUID(), sourceFingerprint: "sha256:" + "b".repeat(64),
    change: {kind: "create-studio", definitionRef: {kind: "asset-definition-version", id: "asset.synthetic-notice", version: "1.0.0"},
      semanticDefinition: {assetType: "ui-component", assetFamily: "structural", displayName: "Synthetic notice", description: "Synthetic schema ordering",
        configurationSchema: {strict: true, fields}, defaultConfiguration: Object.fromEntries(fields.map(field => [field.fieldId, "x".repeat(256)]))}}};
  const steps: unknown[] = mode === "ordinary" ? [{operation: "systems.create", idempotencyKey: randomUUID(), name: "Synthetic system",
    templateId: "reference.secured-data-review@1.0.0"}] : [draft];
  const model = {modelRecordId: "model.synthetic", modelUpdatedAt: "2026-12-02T00:00:00.000Z", modelId: "fixture/embedding", recordDigest: "sha256:" + "c".repeat(64)};
  if (mode === "rag") steps.push({operation: "context.generate-rag", idempotencyKey: randomUUID(), name: "Synthetic context",
    sources: [{kind: "ingestion-file", taskId: "source.task", fileId: "source.file", taskRevision: 1}],
    settings: {kind: "rag-database", chunkCharacters: 500, overlapCharacters: 50, maximumChunks: 100, textFields: ["text"],
      modelRecordId: model.modelRecordId, modelUpdatedAt: model.modelUpdatedAt, device: "cpu", batchSize: 4,
      sourceChecks: {preset: "recommended", allowedLanguages: ["en"], requireLicenseMetadata: false, requireConsentMetadata: false, includeSourceAttribution: true}}});
  if (mode === "saved-training") steps.push({operation: "models.save-training", idempotencyKey: randomUUID(), name: "Earlier saved model",
    taskId: randomUUID(), candidateDigest: "sha256:" + "d".repeat(64)});
  const proposal = {hostIncarnationId: host, workspaceId: scope.workspaceId, steps};
  const parsed = parseHeadlessBuildPlanProposal(proposal, host, {allowLocalFileSave: false, allowAssetDraftChanges: true,
    allowContextRagGeneration: mode === "rag", allowModelTrainingSave: mode === "saved-training"}); assert.ok(parsed.ok);
  const target = {hostIncarnationId: host, scope, fingerprint: hash(parsed.preview)};
  const state = {allowed: true, current: true};
  const query = {target, isCurrent: () => state.current};
  const options: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [root, async () => state.allowed, () => 1000];
  options[3] = async () => true;
  options[19] = {allowNew: true, allowStored: true, validate: async () => true};
  if (mode === "rag") {options[9] = true; options[10] = async () => [{step: 2, model}];}
  if (mode === "saved-training") options[17] = {allowNew: true, allowStored: true};
  const repository = createStructuredHeadlessPlanReviewRepository(...options);
  const proposed = await repository.propose({...query, proposal}); assert.ok(proposed.ok);
  const partition = root.forOrganization(scope.organizationId), rawPartition = original.forOrganization(scope.organizationId);
  const row = async () => {const rows = await rawPartition.listDocuments<Stored>(namespace); assert.equal(rows.length, 1); return rows[0]!;};
  const decide = (revision: number, decision: {kind: "approve"; mode: "whole-plan"} | {kind: "revoke"}) =>
    new HeadlessBuildPlanReviewUseCase(repository, () => 1000).decide({fingerprint: target.fingerprint, expectedRevision: revision, decision}, host, scope,
      {organizationId: scope.organizationId, principalId: scope.principalId, channel: "app-popup", isCurrent: query.isCurrent, canDecide: async () => state.allowed});
  return {root, original, partition, rawPartition, state, query, target, parsed, proposal, repository, row, decide, model};
}

for (const storage of ["Core", "SQLite"] as const) {
  test(`${storage}: Asset approval survives reordered storage and retains exact public fingerprint through decisions`, async t => {
    const f = await fixture(t, storage); const before = await f.row();
    assert.equal(before.value.version, 6); assert.equal(before.value.bindingVersion, 1);
    assert.ok(Buffer.byteLength(before.value.proposalJson) > 2048);
    const read = await f.repository.read(f.query); assert.ok(read.ok); assert.equal(hash(read.snapshot.preview), f.target.fingerprint);
    assert.ok((await readStructuredHeadlessPlanModelPermission(f.partition, f.target, true)));
    assert.equal(await readStructuredHeadlessPlanModelPermission(f.partition, f.target), undefined);
    const approved = await f.decide(1, {kind: "approve", mode: "whole-plan"}); assert.ok(approved.ok);
    const after = await f.row(); assert.equal(after.value.version, 6); assert.equal(after.value.proposalJson, before.value.proposalJson);
    assert.ok(await readStructuredApprovedPlan(f.partition, f.target, approved.state.revision, 1));
    const revoked = await f.decide(approved.state.revision, {kind: "revoke"}); assert.ok(revoked.ok);
    assert.equal((await f.row()).value.proposalJson, before.value.proposalJson);
    assert.equal(await readStructuredApprovedPlan(f.partition, f.target, revoked.state.revision, 1), undefined);
  });
  test(`${storage}: ordinary legacy reviews keep their original format`, async t => {
    const f = await fixture(t, storage, "ordinary"); assert.equal((await f.row()).value.version, 1);
    assert.ok((await f.repository.read(f.query)).ok);
  });
  test(`${storage}: damaged legacy Asset proposals stay unavailable and are not rewritten`, async t => {
    const f = await fixture(t, storage), row = await f.row();
    const legacy = {version: 1, proposal: JSON.parse(row.value.proposalJson), state: {...row.value.state, revision: row.revision + 1}};
    await f.rawPartition.writeDocument(namespace, row.key, legacy, {expectedRevision: row.revision});
    const before = JSON.stringify(await f.row()); assert.equal((await f.repository.read(f.query)).ok, false);
    assert.equal(JSON.stringify(await f.row()), before);
  });
}
for (const mode of ["rag", "saved-training"] as const) test(`encoded mixed ${mode} reviews retain original logical binding versions`, async t => {
  const f = await fixture(t, "Core", mode), row = await f.row();
  assert.equal(row.value.version, 6); assert.equal(row.value.bindingVersion, mode === "rag" ? 2 : 5);
  assert.ok((await f.repository.read(f.query)).ok);
  const approved = await f.decide(1, {kind: "approve", mode: "whole-plan"}); assert.ok(approved.ok);
  const current = await readStructuredApprovedPlan(f.partition, f.target, approved.state.revision, 2); assert.ok(current);
  if (mode === "rag") assert.deepEqual(current.contextModels, [{step: 2, model: f.model}]);
  else assert.deepEqual(await readStructuredHeadlessTrainingSavePlanPermission(f.partition, f.target, async () => true), {
    requiresModelRead: true, requiresModelWrite: true, requiresTrainedResultRead: true,
    requiresArtifactWrite: false, requiresTrainingInputs: false, requiresModelSourceRead: false});
  assert.equal((await f.row()).value.proposalJson, row.value.proposalJson);
});

test("stored Asset approval survives the original popup preview parser with its exact fingerprint", async t => {
  const f = await fixture(t);
  const reader = createStructuredHeadlessStoredPlanReviewRepository(f.root, async () => true, () => 1000,
    false, false, false, false, false, true);
  const read = await reader.read(f.query); assert.ok(read.ok);
  const selection = {workspaceId: f.target.scope.workspaceId, registeredClientId: f.target.scope.registeredClientId, fingerprint: f.target.fingerprint};
  const view = readDesktopPlanApprovalView({selection, viewId: randomUUID(), preview: read.snapshot.preview,
    state: {fingerprint: f.target.fingerprint, ...read.snapshot.state}}, selection, {allowLocalFileSave: false, allowAssetDraftChanges: true});
  assert.ok(view); assert.equal(hash(view.preview), f.target.fingerprint);
});
test("encoded reviews preserve authority, currentness and separate stored-Asset permission gates", async t => {
  const f = await fixture(t), before = JSON.stringify(await f.row());
  const denied = createStructuredHeadlessStoredPlanReviewRepository(f.root, async () => true, () => 1000);
  assert.equal((await denied.read(f.query)).ok, false);
  f.state.allowed = false; assert.equal((await f.repository.read(f.query)).ok, false);
  f.state.allowed = true; f.state.current = false; assert.equal((await f.repository.read(f.query)).ok, false);
  assert.equal(JSON.stringify(await f.row()), before);
});
for (const variant of ["encoding", "version", "binding-zero", "binding-future", "binding-context", "binding-download", "binding-training", "binding-save", "object", "oversized", "invalid-json", "whitespace", "duplicate", "meaning", "key-order", "extra"] as const)
  test(`encoded Asset review refuses ${variant} without changing approval`, async t => {
    const f = await fixture(t), row = await f.row(), value = structuredClone(row.value);
    value.state = {...value.state, revision: row.revision + 1};
    if (variant === "encoding") value.proposalEncoding = "unknown";
    if (variant === "version") value.version = 7;
    const invalidBindings = {"binding-zero": 0, "binding-future": 6, "binding-context": 2, "binding-download": 3, "binding-training": 4, "binding-save": 5};
    if (variant.startsWith("binding-")) value.bindingVersion = invalidBindings[variant as keyof typeof invalidBindings];
    if (variant === "object") value.proposalJson = {} as never;
    if (variant === "oversized") value.proposalJson = " ".repeat(HEADLESS_PLAN_REVIEW_MAX_REQUEST_BYTES + 1);
    if (variant === "invalid-json") value.proposalJson = "{";
    if (variant === "whitespace") value.proposalJson = " " + value.proposalJson;
    if (variant === "duplicate") value.proposalJson = value.proposalJson.replace("{", '{"workspaceId":"workspace.asset-order",');
    if (variant === "meaning") value.proposalJson = value.proposalJson.replace("Synthetic notice", "Changed notice");
    if (variant === "key-order") value.proposalJson = JSON.stringify(jsonbOrder(JSON.parse(value.proposalJson)));
    if (variant === "extra") value.private = "not-an-authority";
    await f.rawPartition.writeDocument(namespace, row.key, value, {expectedRevision: row.revision});
    const before = JSON.stringify(await f.row()); assert.equal((await f.repository.read(f.query)).ok, false);
    assert.equal(JSON.stringify(await f.row()), before);
  });
