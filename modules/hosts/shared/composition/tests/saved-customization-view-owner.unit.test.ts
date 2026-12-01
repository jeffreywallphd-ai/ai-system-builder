import assert from "node:assert/strict";
import test from "node:test";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createOrganizationId} from "../../../../contracts/organization";
import {createFixture} from "../../../../application/use-cases/asset-authoring/tests/asset-derived-customization-fixture";
import {composeAssetSavedCustomizationView} from "../composeAssetSavedCustomizationView";

async function contents(store: StructuredDocumentStore) {
  return Promise.all((await store.listNamespaces()).map(async namespace => [namespace, await store.listDocuments(namespace)]));
}

test("the readonly owner opens actual saved semantics in its exact original partition without writing", async () => {
  const f = await createFixture();
  const saved = await f.workflow.create({workspaceId: f.workspaceA, baseDefinitionRef: f.baseRef,
    baseImplementationReleaseId: f.releaseId, derivedDefinitionRef: f.derivedRef,
    semanticPatch: {"display-name": "Saved native view", "default-configuration": {label: "Actual saved value"}},
    sourceChanges: [{operation: "upsert", path: "backend/logic.ts", content: "export const result = 'saved view';"}], actorId: "fixture-author"});
  assert.equal(saved.kind, "success"); if (saved.kind !== "success") throw new Error("Fixture save failed.");
  const documents = createInMemoryStructuredDocumentStore(), organizationId = f.documents.organizationId!;
  const partition = documents.forOrganization(organizationId);
  for (const namespace of await f.documents.listNamespaces())
    for (const item of await f.documents.listDocuments(namespace))
      await partition.writeDocument(namespace, item.key, item.value, {updatedAt: item.updatedAt});
  const before = await contents(partition); let policies = 0;
  const options = {documents, organizationId, definitionScope: "organization" as const,
    rootDirectory: "unused-readonly-view-root", artifacts: f.artifacts,
    workspaceAccess: {async authorize(workspaceId: string, _operation: string, scope: string) {
      policies++; assert.equal(workspaceId, f.workspaceA); assert.equal(scope, "asset:read");
    }}};
  const query = {workspaceId: f.workspaceA, customizationId: saved.value.customizationId, expectedRevision: saved.value.revision};
  const view = await composeAssetSavedCustomizationView(options).execute(query);
  assert.ok(view); assert.equal(view.semanticDefinition.displayName, "Saved native view");
  assert.equal(view.semanticDefinition.defaultConfiguration?.label, "Actual saved value");
  assert.equal(view.resources.find(file => file.path === "backend/logic.ts")?.content, "export const result = 'saved view';");
  assert.equal(view.record.status, "draft"); assert.ok(policies > 1);
  assert.deepEqual(await contents(partition), before);
  assert.equal(await composeAssetSavedCustomizationView({...options,
    organizationId: createOrganizationId("saved-view.other")}).execute(query), undefined);
  assert.deepEqual(await contents(partition), before);
  assert.equal(await composeAssetSavedCustomizationView({...options,
    workspaceAccess: {async authorize() {throw new Error("Private policy details");}}}).execute(query), undefined);
  assert.throws(() => composeAssetSavedCustomizationView({...options, documents: partition}));
});
