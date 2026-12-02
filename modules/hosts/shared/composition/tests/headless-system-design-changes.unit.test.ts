import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {systemDesignPlanFixture} from "../../../../adapters/persistence/system-builder/tests/headless-system-design-plan.fixture";
import {createStructuredHeadlessPlanReviewRepository} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {prepareStructuredHeadlessPlanStepWithSystemDesigns} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import {writeDocumentRecord, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createLocalWorkspaceRepository, createLocalWorkspaceSystemPackActivationRepository} from "../../../../adapters/persistence/workspace";
import {createLocalAssetDefinitionRepositoryAdapter} from "../../../../adapters/persistence/asset";
import {createSystemFoundationWorkspaceActivation} from "../../../../application/use-cases/workspace/workspace-system-pack-activation-policy";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {SYSTEM_FOUNDATION_PACK_V3_MANIFEST} from "../../../../application/services/asset-packs/system-packs";
import {createSystemBuilderModelBinding, normalizeSystemBuilderRevisionId} from "../../../../contracts/system-builder";
import {normalizeAssetId, normalizeAssetSlotId, ASSET_PLACEMENT_SCHEMA_VERSION, type AssetInstance} from "../../../../contracts/asset";
import {HEADLESS_CONTRACT_VERSION, type HeadlessSystemDesignPlanRequest, type HeadlessSystemDesignResource,
  type HeadlessSystemDesignPreparationRequest} from "../../../../contracts/headless";
import {composeHeadlessSystemDesignPreparation, composeHeadlessSystemDesignAuthoring,
  composeOwnedHeadlessSystemDesignChanges, createOwnedSystemDesignReviewValidation} from "../headlessSystemDesignChanges";

const rootDirectory = "synthetic-system-design-metadata", at = "2026-12-02T16:00:00.000Z";
async function fixture(t: TestContext, storage: "Core" | "SQLite" = "Core", definitionScope: "organization" | "platform" = "organization") {
  const f = await systemDesignPlanFixture(t, storage), {organizationId, workspaceId} = f.scope;
  const options = {documents: f.partition, rootDirectory};
  await createLocalWorkspaceRepository(options).saveWorkspace({workspaceId, organizationId, displayName: "Synthetic design", status: "active", createdAt: at, updatedAt: at});
  await createLocalWorkspaceSystemPackActivationRepository(options).saveWorkspaceSystemPackActivation(
    createSystemFoundationWorkspaceActivation(workspaceId, at, undefined, "3.0.0"));
  const definitions = createLocalAssetDefinitionRepositoryAdapter({documents: definitionScope === "platform" ? f.platform : f.partition, rootDir: rootDirectory});
  for (const row of SYSTEM_FOUNDATION_PACK_V3_MANIFEST.assets) await definitions.saveDefinition(row.definition);
  await writeDocumentRecord(options, "model-registry/models.json", {models: [{workspaceId, modelRecordId: "model.synthetic", displayName: "PRIVATE model name",
    source: "local", lifecycleStatus: "downloaded", artifactForm: "full-model", provider: "huggingface", modelId: "synthetic/metadata",
    createdAt: at, taskTags: ["chat"], validationStatus: "valid"}]});
  const state = {allowed: true, live: true, modelAllowed: true, assetAllowed: true, writes: 0, modelReads: 0,
    ownerCalls: 0, resources: [] as HeadlessSystemDesignResource[], afterResource: (() => {}) as () => void,
    policyResult: true as unknown};
  const current = () => state.live && f.flags.current;
  const observe = async (workspace: typeof workspaceId, resource: HeadlessSystemDesignResource) => {
    assert.equal(workspace, workspaceId); state.resources.push(resource);
    if (!current() || !state.allowed || resource.kind === "model-record" && !state.modelAllowed || resource.kind === "asset-reference" && !state.assetAllowed)
      throw new Error("PRIVATE resource denial");
    state.afterResource(); if (!current()) throw new Error("PRIVATE lifetime ended");
  };
  const workspaceAccess = {async authorize(workspace: typeof workspaceId) {
    if (workspace !== workspaceId || !state.allowed || !current()) throw new Error("PRIVATE workspace denial");
  }};
  function readOnly(store: StructuredDocumentStore): StructuredDocumentStore {
    return {organizationId: store.organizationId, forOrganization: id => readOnly(store.forOrganization(id)),
      async readDocument<T>(namespace: string, key: string) {
        if (namespace.includes("model-registry") || key.includes("model-registry")) state.modelReads++;
        return store.readDocument<T>(namespace, key);
      }, listNamespaces: store.listNamespaces.bind(store), listDocuments: store.listDocuments.bind(store),
      async writeDocument() {state.writes++; throw new Error("Preparation cannot write.");},
      async deleteDocument() {state.writes++; throw new Error("Preparation cannot delete.");},
      runInTransaction: callback => store.runInTransaction(transaction => callback(readOnly(transaction)))};
  }
  const metadata = {documents: readOnly(f.partition), definitionDocuments: readOnly(definitionScope === "platform" ? f.platform : f.partition),
    rootDirectory, now: () => at, workspaceAccess, authorizeResource: observe};
  const authority = {hostIncarnationId: f.host, clientId: f.scope.registeredClientId,
    context: {organizationId, principalId: f.scope.principalId, workspaceId}, isCurrent: current,
    stillAllowed: async () => current() && state.allowed};
  const changes = composeOwnedHeadlessSystemDesignChanges(rootDirectory, definitionScope, async (owner, request, scope, resource) => {
    state.ownerCalls++; assert.notEqual(owner, f.platform, "The compiler must receive the actual review/step transaction.");
    assert.equal(owner.organizationId, undefined); assert.deepEqual(scope, f.scope); assert.ok(Object.isFrozen(scope)); assert.ok(Object.isFrozen(request));
    if (resource) await observe(scope.workspaceId, resource);
    return current() && state.allowed ? state.policyResult as boolean : false;
  }, () => at);
  return {...f, state, current, observe, workspaceAccess, metadata, authority, changes, readOnly, definitionScope};
}

/** Persisted legacy input for permission diagnostics, not a qualified runnable
 * conversation. The required history interaction is deliberately absent. */
async function seedRecordedComposer(f: Awaited<ReturnType<typeof fixture>>) {
  const page = f.base.instances.find(row => row.definitionRef.id === "builtin.layout.page.single")!;
  const composer: AssetInstance = {instanceId: normalizeAssetId("node.composer"),
    definitionRef: {kind: "asset-definition-version", id: normalizeAssetId("conversation.message-composer"), version: "3.0.0"},
    lifecycleStatus: "draft", parentCompositionRef: {kind: "asset-composition", id: normalizeAssetId(String(f.base.composition.compositionId))},
    provenance: {sourceKind: "system-generated"}, selectedConfiguration: {modelBinding: createSystemBuilderModelBinding("model.synthetic")}};
  const revision = {...f.base, revisionId: normalizeSystemBuilderRevisionId("system.design-plan.r2"), revisionNumber: 2,
    instances: [...f.base.instances, composer], composition: {...f.base.composition,
      instanceRefs: [...f.base.composition.instanceRefs, {kind: "asset-instance" as const, id: normalizeAssetId(String(composer.instanceId))}]},
    placements: [...(f.base.placements ?? []), {schemaVersion: ASSET_PLACEMENT_SCHEMA_VERSION, placementId: "fixture.composer-placement",
      parentInstanceRef: {kind: "asset-instance" as const, id: normalizeAssetId(String(page.instanceId))}, childInstanceRef: {kind: "asset-instance" as const, id: normalizeAssetId(String(composer.instanceId))},
      slotId: normalizeAssetSlotId("content"), order: 0, provenance: {sourceKind: "system-generated" as const}}]};
  await f.repository.saveRevisionAndRecord(revision, {...f.record, currentRevisionId: revision.revisionId, revision: 2}, 1);
  return {...f.desired.input, baseRecordRevision: 2, baseRevisionId: revision.revisionId};
}

for (const storage of ["Core", "SQLite"] as const) for (const definitionScope of ["organization", "platform"] as const) {
  test(`${storage}/${definitionScope}: original read-only preview and exact approved Save/replay share the owning transaction`, async t => {
    const f = await fixture(t, storage, definitionScope);
    const value = await composeHeadlessSystemDesignPreparation(f.metadata).execute(f.desired, f.authority);
    assert.ok(value.ok, JSON.stringify(value)); assert.deepEqual(value.value, f.first);
    assert.equal(value.value.effects, "none"); assert.equal(value.value.executionReadiness, "not-checked");
    assert.ok(f.state.resources.length > 0); assert.equal(f.state.writes, 0); assert.equal(f.state.modelReads, 0);
    assert.doesNotMatch(JSON.stringify(value), /PRIVATE|localPath|sourceCode|modelId/);
    const options = [...f.options] as Parameters<typeof createStructuredHeadlessPlanReviewRepository>;
    options[21] = {allowNew: true, allowStored: true, validate: createOwnedSystemDesignReviewValidation(f.changes, f.current)};
    const reviews = createStructuredHeadlessPlanReviewRepository(...options);
    const proposed = await reviews.propose({...f.query, proposal: f.proposal}); assert.ok(proposed.ok, JSON.stringify(proposed));
    // The original review command uses the same stored ledger; no second approval store.
    const approved = await new HeadlessBuildPlanReviewUseCase(reviews, () => f.flags.now).decide({fingerprint: f.target.fingerprint,
      expectedRevision: 1, decision: {kind: "approve", mode: "whole-plan"}}, f.host, f.scope,
      {organizationId: f.scope.organizationId, principalId: f.scope.principalId, channel: "app-popup", isCurrent: f.current, canDecide: async () => f.state.allowed});
    assert.ok(approved.ok, JSON.stringify(approved));
    const stepOptions = f.stepOptions(); stepOptions[19] = f.changes;
    const prepared = await prepareStructuredHeadlessPlanStepWithSystemDesigns(...stepOptions);
    assert.ok(prepared?.kind === "system");
    const author = composeHeadlessSystemDesignAuthoring({...f.metadata, documents: f.partition,
      definitionDocuments: definitionScope === "platform" ? f.platform : f.partition, operations: prepared.operations});
    const saved = await author.execute(prepared.request, f.host, f.grant); assert.ok(saved.ok && saved.value.kind === "committed", JSON.stringify(saved));
    const record = await f.repository.readRecord(f.scope.workspaceId, f.record.systemId); assert.equal(record?.revision, f.record.revision + 1);
    const snapshot = await f.repository.readRevision(f.scope.workspaceId, f.record.systemId, record!.currentRevisionId!);
    assert.ok(snapshot?.instances.some(row => row.instanceId === "node.first" && row.selectedConfiguration?.label === "Reviewed area"));
    const replay = await author.execute(prepared.request, f.host, f.grant); assert.ok(replay.ok && replay.value.kind === "replayed", JSON.stringify(replay));
    assert.deepEqual(replay.value.reference, saved.value.reference);
    assert.equal((await f.repository.readRecord(f.scope.workspaceId, f.record.systemId))?.revision, record?.revision);
    assert.ok(f.state.ownerCalls > 0); assert.equal(f.state.writes, 0);
  });
}

test("preparation denies original workspace/resource authority before an effect and captures configured receivers", async t => {
  const f = await fixture(t), metadata = {...f.metadata}; let observedReceiver: unknown;
  const original = metadata.authorizeResource;
  metadata.authorizeResource = async function(...args) {observedReceiver = this; return original(...args);};
  const service = composeHeadlessSystemDesignPreparation(metadata);
  metadata.authorizeResource = () => assert.fail("A later callback must not replace the captured resource authority.");
  assert.ok((await service.execute(f.desired, f.authority)).ok); assert.equal(observedReceiver, metadata);
  f.state.allowed = false; assert.deepEqual(await service.execute(f.desired, f.authority), {ok: false, code: "headless.forbidden"});
  f.state.allowed = true; f.state.assetAllowed = false;
  assert.deepEqual(await service.execute(f.desired, f.authority), {ok: false, code: "headless.forbidden"});
  f.state.assetAllowed = true; f.state.afterResource = () => {f.state.live = false;};
  assert.deepEqual(await service.execute(f.desired, f.authority), {ok: false, code: "headless.forbidden"});
  assert.equal(f.state.writes, 0); assert.equal((await f.repository.readRecord(f.scope.workspaceId, f.record.systemId))?.revision, 1);
});

test("original Model reads are observed before accessing recorded metadata and never discover or load a model", async t => {
  const f = await fixture(t);
  const input: HeadlessSystemDesignPreparationRequest["input"] = await seedRecordedComposer(f);
  const service = composeHeadlessSystemDesignPreparation(f.metadata);
  f.state.modelAllowed = false;
  assert.deepEqual(await service.execute({...f.desired, input}, f.authority), {ok: false, code: "headless.forbidden"});
  assert.equal(f.state.modelReads, 0); assert.ok(f.state.resources.some(row => row.kind === "model-record"));
  f.state.modelAllowed = true; f.state.resources.length = 0;
  const allowed = await service.execute({...f.desired, input}, f.authority);
  // This isolated composer deliberately lacks its required history interaction.
  // Its original validator still reads only authorized recorded Model metadata.
  assert.ok(!allowed.ok && allowed.code === "headless.invalid-edit-batch", JSON.stringify(allowed));
  assert.ok(f.state.modelReads > 0); assert.ok(f.state.resources.some(row => row.kind === "model-record")); assert.equal(f.state.writes, 0);
});

test("stored-plan metadata denies omitted resource scopes before reading the Model", async t => {
  const f = await fixture(t); const input = await seedRecordedComposer(f); let modelPolicies = 0;
  const changes = composeOwnedHeadlessSystemDesignChanges(rootDirectory, "organization", async (_owner, _request, _scope, resource) => {
    if (resource?.kind === "model-record") modelPolicies++; return true;
  });
  const request = structuredClone(f.decoded) as HeadlessSystemDesignPlanRequest;
  Object.assign(request.input, {baseRecordRevision: input.baseRecordRevision, baseRevisionId: input.baseRevisionId});
  assert.ok(f.platform.runInOwnedTransaction);
  const value = await f.platform.runInOwnedTransaction(owner => changes.prepare(f.readOnly(owner), request, f.scope, f.current), () => {});
  assert.equal(value, undefined); assert.equal(modelPolicies, 0); assert.equal(f.state.modelReads, 0);
  assert.equal((await f.repository.readRecord(f.scope.workspaceId, f.record.systemId))?.revision, 2);
});

test("review validation preserves exact scope/summary and never borrows an ambient owner", async t => {
  const f = await fixture(t), validate = createOwnedSystemDesignReviewValidation(f.changes, f.current);
  assert.ok(f.platform.runInOwnedTransaction);
  const result = await f.platform.runInOwnedTransaction(async owner => {
    const partition = owner.forOrganization(f.scope.organizationId);
    assert.equal(await validate(partition, f.target, [f.decoded], owner), true);
    const changed = structuredClone(f.decoded); Object.assign(changed.input.summary, {removedInstanceCount: 1});
    assert.equal(await validate(partition, f.target, [changed], owner), "stale");
    assert.equal(await validate(owner.forOrganization("organization.foreign" as never), f.target, [f.decoded], owner), false);
    return true;
  }, () => {});
  assert.equal(result, true); assert.equal((await f.repository.readRecord(f.scope.workspaceId, f.record.systemId))?.revision, 1);
});

test("private owner rejects changed source, malformed data, revoked lifetimes and truthy policy substitutes", async t => {
  const f = await fixture(t); assert.ok(f.platform.runInOwnedTransaction);
  const prepare = (request: unknown = f.decoded, current = f.current) => f.platform.runInOwnedTransaction!(owner => f.changes.prepare(owner, request as never, f.scope, current), () => {});
  for (const result of [undefined, 1, "true", {allowed: true}]) {
    f.state.policyResult = result; assert.equal(await prepare(), undefined);
  }
  f.state.policyResult = true; assert.ok(await prepare());
  assert.equal(await prepare({...f.decoded, input: {...f.decoded.input, baseRecordRevision: 99}}), undefined);
  assert.equal(await prepare({...f.decoded, input: {...f.decoded.input, extra: "unknown"}}), undefined);
  assert.equal(await prepare(f.decoded, (() => Promise.resolve(true)) as never), undefined);
  f.state.live = false; assert.equal(await prepare(), undefined);
  assert.equal((await f.repository.readRecord(f.scope.workspaceId, f.record.systemId))?.revision, 1);
  assert.throws(() => composeHeadlessSystemDesignPreparation({...f.metadata, documents: f.platform}));
  assert.throws(() => composeOwnedHeadlessSystemDesignChanges(rootDirectory, "unknown" as never, async () => true));
});
