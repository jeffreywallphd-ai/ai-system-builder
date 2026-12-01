import assert from "node:assert/strict";
import test from "node:test";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createStructuredAssetStudioAssetDraftRepository} from "../../../../adapters/persistence/asset-studio";
import {createLocalAssetCompositionPlanRepositoryAdapter} from "../../../../adapters/persistence/asset-composition";
import {createLocalEffectiveAssetProjectionRepositoryAdapter} from "../../../../adapters/persistence/effective-asset-projections";
import {normalizeAssetCompositionPlan} from "../../../../contracts/asset-composition";
import {normalizeEffectiveAssetProjectionRecord} from "../../../../contracts/effective-asset-projections";
import {ASSET_IMPLEMENTATION_BACKING_RESOURCE_MEDIA_TYPE, describeAssetImplementationBackingResourceFiles} from "../../../../contracts/asset-implementation";
import {normalizeAssetStudioAssetDraftRecord} from "../../../../contracts/asset-studio";
import {createOrganizationId} from "../../../../contracts/organization";
import {readUiControlLeaseTarget, type HeadlessAssetWindowTarget} from "../../../../contracts/headless";
import {createFixture} from "../../../../application/use-cases/asset-authoring/tests/asset-derived-customization-fixture";
import {composeAssetWindowContents} from "../composeAssetWindowContents";
import {createAssetPreviewFixture, workspaceId, hostIncarnationId, assetRef} from "./headless-asset-composition-fixture";

async function copyPartition(source: StructuredDocumentStore) {
  const documents = createInMemoryStructuredDocumentStore(), partition = documents.forOrganization(source.organizationId!);
  for (const namespace of await source.listNamespaces())
    for (const row of await source.listDocuments(namespace)) await partition.writeDocument(namespace, row.key, row.value, {updatedAt: row.updatedAt});
  return {documents, partition};
}
async function contents(store: StructuredDocumentStore) {
  return Promise.all((await store.listNamespaces()).map(async name => [name, await store.listDocuments(name)]));
}
function readonly(store: StructuredDocumentStore): StructuredDocumentStore {
  const noWrite = async (): Promise<never> => assert.fail("A saved-view read cannot write or bootstrap.");
  return {organizationId: store.organizationId, forOrganization: id => readonly(store.forOrganization(id)),
    listNamespaces: () => store.listNamespaces(), listDocuments: name => store.listDocuments(name),
    readDocument: (namespace, key) => store.readDocument(namespace, key), writeDocument: noWrite, deleteDocument: noWrite,
    runInTransaction: work => store.runInTransaction(transaction => work(readonly(transaction)))};
}
function authority(organizationId: ReturnType<typeof createOrganizationId>, id = workspaceId) {
  const target = readUiControlLeaseTarget({hostIncarnationId, workspaceId: id,
    windowId: "68a56866-3fd4-46b4-a50c-77698862a9e4", uiIncarnationId: "c21642a4-f06b-4696-ad7c-f062cfd610c7",
    requestId: "901de0ae-c278-4ff8-939a-daf39a7ca5ca", attemptId: "c641c7bc-ac49-4c41-8ea5-6ce95f61e588",
    leaseId: "f5460775-4295-4ed8-a16f-a03ec3646a2b", generation: 1})!;
  return {target, context: {organizationId, principalId: "saved-window-owner", workspaceId: id}, isCurrent: () => true, stillAllowed: () => true};
}

test("original Catalog, saved plan, Setup and Validation owners preserve actual content without storage startup or writes", async () => {
  const f = await createAssetPreviewFixture(), stores = await copyPartition(f.registrationDocuments);
  const before = await contents(stores.partition), a = authority(stores.partition.organizationId!);
  let artifacts = 0, modelChecks = 0;
  const reader = composeAssetWindowContents({documents: readonly(stores.documents), organizationId: a.context.organizationId,
    definitionScope: "organization", rootDirectory: "synthetic-preview-root", workspaceAccess: {async authorize(id, _op, scope) {
      assert.equal(id, workspaceId); assert.equal(scope, "asset:read");
    }}, async getArtifacts() {artifacts++; assert.fail("These views require no source storage.");},
    async authorizeRecordedModelRead() {modelChecks++; return false;}});
  const definition = await reader.execute({kind: "catalog", definitionRef: assetRef("example.format")}, a);
  assert.ok(definition?.kind === "definition");
  assert.equal(definition.view.definition.defaultConfiguration?.prefix, "Private default prefix");
  for (const kind of ["composition-plan", "setup", "validation"] as const) {
    const view = await reader.execute({kind, planId: f.plan.planId, planUpdatedAt: f.plan.updatedAt}, a);
    assert.ok(view && "plan" in view, kind); assert.deepEqual(view.plan, f.plan);
    if (view.kind === "setup" || view.kind === "validation") assert.equal(view.preview.sourcePlan?.planId, f.plan.planId);
  }
  assert.equal(artifacts, 0); assert.equal(modelChecks, 0); assert.deepEqual(await contents(stores.partition), before);
  assert.equal(await reader.execute({kind: "catalog", definitionRef: assetRef("example.format")},
    {...a, context: {...a.context, organizationId: createOrganizationId("foreign")}}), undefined);
  assert.throws(() => composeAssetWindowContents({documents: stores.partition, organizationId: a.context.organizationId,
    definitionScope: "organization", rootDirectory: ".", workspaceAccess: {async authorize() {}}, getArtifacts: async () => {assert.fail();},
    authorizeRecordedModelRead: async () => true}));
});

test("original Studio and customization owners verify real saved resources and semantics with no regeneration or mutation", async () => {
  const f = await createFixture(), id = f.workspaceA, organizationId = f.documents.organizationId!;
  const bundle = {formatVersion: "1.0" as const, files: [{path: "backend/report.ts", role: "backend-logic" as const,
    mediaType: "text/typescript", content: "export const report = 'January';"}]};
  const artifact = await f.artifacts.putImmutable({workspaceId: id, kind: "source", mediaType: ASSET_IMPLEMENTATION_BACKING_RESOURCE_MEDIA_TYPE,
    content: JSON.stringify(bundle)});
  const at = "2026-12-01T00:00:00.000Z";
  const studio = normalizeAssetStudioAssetDraftRecord({draftId: "studio-draft.native-window", workspaceId: id,
    definitionRef: {kind: "asset-definition-version", id: "asset.native-report", version: "1.0.0"},
    semanticDefinition: {assetType: "tool", assetFamily: "behavioral", displayName: "Saved report", description: "Original saved content"},
    implementationDraftId: "implementation-draft.native-window", source: {artifact, files: describeAssetImplementationBackingResourceFiles(bundle), totalCharacters: bundle.files[0].content.length},
    status: "draft", revision: 1, provenance: {kind: "studio-from-scratch", createdAt: at, createdBy: "fixture"},
    createdAt: at, updatedAt: at, createdBy: "fixture"} as never);
  await createStructuredAssetStudioAssetDraftRepository(f.documents).create(studio);
  const derived = await f.workflow.create({workspaceId: id, baseDefinitionRef: f.baseRef, baseImplementationReleaseId: f.releaseId,
    derivedDefinitionRef: f.derivedRef, semanticPatch: {"display-name": "Custom saved report"},
    sourceChanges: [{operation: "upsert", path: "backend/logic.ts", content: "export const saved = 'actual';"}], actorId: "fixture"});
  assert.equal(derived.kind, "success"); if (derived.kind !== "success") assert.fail("Missing saved customization.");
  const stores = await copyPartition(f.documents), before = await contents(stores.partition), a = authority(organizationId, id);
  let allowed = true, artifactOpens = 0;
  const reader = composeAssetWindowContents({documents: readonly(stores.documents), organizationId, rootDirectory: ".", definitionScope: "organization",
    workspaceAccess: {async authorize(workspace, _op, scope) {assert.equal(workspace, id); assert.equal(scope, "asset:read"); if (!allowed) throw new Error("Denied");}},
    async getArtifacts() {artifactOpens++; return f.artifacts;}, authorizeRecordedModelRead: async () => false});
  const target: HeadlessAssetWindowTarget = {kind: "studio-draft", draftId: studio.draftId, expectedRevision: 1};
  const saved = await reader.execute(target, a); assert.ok(saved?.kind === "studio-draft");
  assert.equal(saved.view.resources[0]!.content, bundle.files[0].content);
  const custom = await reader.execute({kind: "derived-draft", customizationId: derived.value.customizationId, expectedRevision: derived.value.revision}, a);
  assert.ok(custom?.kind === "derived-draft"); assert.equal(custom.view.semanticDefinition.displayName, "Custom saved report");
  assert.equal(custom.view.generatedDefinition, "not-regenerated"); assert.equal(custom.view.effects, "none");
  assert.ok(custom.view.resources.some(row => row.content === "export const saved = 'actual';"));
  const opens = artifactOpens; allowed = false;
  assert.equal(await reader.execute(target, a), undefined); assert.equal(artifactOpens, opens);
  allowed = true; assert.equal(await reader.execute({...target, expectedRevision: 2}, a), undefined);
  assert.deepEqual(await contents(stores.partition), before);
});

test("saved-plan previews retain original metadata-only behavior even when an Asset has a Model default", async () => {
  const f = await createAssetPreviewFixture(), stores = await copyPartition(f.registrationDocuments);
  const projectionRepository = createLocalEffectiveAssetProjectionRepositoryAdapter({documents: stores.partition, rootDir: "synthetic-preview-root"});
  const projectionId = f.plan.selectedProjections[0]!.projectionId;
  const projection = await projectionRepository.readEffectiveAssetProjectionRecord(workspaceId, projectionId); assert.ok(projection);
  const effectiveAssetReference = assetRef("conversation.message-composer");
  await projectionRepository.saveEffectiveAssetProjectionRecord(normalizeEffectiveAssetProjectionRecord({...projection, effectiveAssetReference,
    source: {...projection.source, effectiveAssetReference}, target: {...projection.target, effectiveAssetReference}}));
  const plan = normalizeAssetCompositionPlan({...f.plan, selectedProjections: f.plan.selectedProjections.map(row => ({...row, effectiveAssetReference})),
    nodes: f.plan.nodes.map(row => ({...row, effectiveAssetReference}))});
  await createLocalAssetCompositionPlanRepositoryAdapter({documents: stores.partition, rootDir: "synthetic-preview-root"}).saveAssetCompositionPlanRecord(plan);
  const before = await contents(stores.partition), a = authority(stores.partition.organizationId!);
  let checks = 0;
  const reader = composeAssetWindowContents({documents: readonly(stores.documents), organizationId: a.context.organizationId,
    definitionScope: "organization", rootDirectory: "synthetic-preview-root", workspaceAccess: {async authorize() {}},
    getArtifacts: async () => {assert.fail("A preview cannot open source storage.");},
    async authorizeRecordedModelRead(id) {assert.equal(id, workspaceId); checks++; return false;}});
  const target = {kind: "setup" as const, planId: plan.planId, planUpdatedAt: plan.updatedAt};
  const setup = await reader.execute(target, a); assert.ok(setup?.kind === "setup");
  assert.equal(setup.preview.executionReadiness, "not-checked");
  assert.equal((await reader.execute({...target, kind: "validation"}, a))?.kind, "validation");
  assert.equal(checks, 0, "Original saved-plan preview does not resolve or read Model records.");
  assert.deepEqual(await contents(stores.partition), before);
});
