import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createStructuredDatasetVersionRepository} from "../../../../modules/adapters/persistence/dataset-version";
import type {StructuredDocumentStore} from "../../../../modules/adapters/persistence/shared";
import {createFilesystemArtifactObjectStorageAdapter} from "../../../../modules/adapters/storage/filesystem";
import {normalizeDatasetVersionRecord, type DatasetVersionArtifact} from "../../../../modules/contracts/dataset";
import type {LocalIdentityProfile} from "../../../../modules/contracts/organization";
import {createStoreArtifactRequest} from "../../../../modules/contracts/storage";
import type {WorkspaceId} from "../../../../modules/contracts/workspace";
import {version as datasetVersion} from "../../../../modules/application/use-cases/dataset-version/tests/headless-dataset-metadata.fixture";

/** Seed the two portfolio hosts with the same synthetic data and exact artifact
 * identities. The legacy one-run host fixture keeps its reviewed source pin. */
export async function seedSyntheticTrainingDataset(input: {
  readonly folder: string; readonly organizationDocuments: StructuredDocumentStore;
  readonly identity: Pick<LocalIdentityProfile, "organizationId" | "principalId">;
  readonly workspaceId: WorkspaceId; readonly organizationStorage: boolean;
}) {
  const {folder, organizationDocuments, identity, workspaceId, organizationStorage} = input;
  assert.equal(organizationDocuments.organizationId, identity.organizationId);
  const source = datasetVersion(1);
  const storage = createFilesystemArtifactObjectStorageAdapter({rootDirectory: folder,
    ...(organizationStorage ? {organizationContextProvider: {getCurrentOrganizationContext: () => identity}} : {})});
  const context = {organizationId: identity.organizationId, principalId: identity.principalId, workspaceId};
  const row = '{"input":"Synthetic question","output":"Synthetic answer"}\n';
  const artifacts: DatasetVersionArtifact[] = [];
  for (const [role, text] of [["train", row], ["dataset", row], ["recipe", "{}"]] as const) {
    const content = new TextEncoder().encode(text), recipe = role === "recipe";
    const key = `workspaces/${workspaceId}/artifacts/datasets/${role}.${recipe ? "json" : "jsonl"}`;
    const mediaType = recipe ? "application/json" : "application/jsonl";
    const stored = await storage.storeArtifact(createStoreArtifactRequest(content, {descriptor: {key, mediaType}}), context);
    assert.ok(stored.ok, "The synthetic training input could not be stored.");
    artifacts.push({role, artifactKey: stored.value.key, mediaType, sizeBytes: content.byteLength,
      digest: `sha256:${createHash("sha256").update(content).digest("hex")}`, ...(recipe ? {} : {rowCount: 1})});
  }
  const recipe = artifacts.find(artifact => artifact.role === "recipe");
  assert.ok(recipe);
  const dataset = normalizeDatasetVersionRecord({...source, organizationId: identity.organizationId, workspaceId, totalRows: 1, artifacts,
    lineage: {...source.lineage, recipe: {...source.lineage.recipe, artifactKey: recipe.artifactKey, digest: recipe.digest}},
    createdBy: identity.principalId, documentation: {...source.documentation, license: "CC0-1.0"}});
  await createStructuredDatasetVersionRepository(organizationDocuments).createVersion(dataset);
  return dataset;
}
