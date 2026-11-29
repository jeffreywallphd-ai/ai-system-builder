import assert from "node:assert/strict";
import path from "node:path";
import {createHash} from "node:crypto";
import {mkdir, writeFile} from "node:fs/promises";
import type {TestContext} from "node:test";
import type {DesktopHostComposition} from "../../../desktop/composition/composeDesktopHost";
import {createLocalModelRegistryAdapter} from "../../../../adapters/persistence/model";
import {createStructuredDatasetVersionRepository} from "../../../../adapters/persistence/dataset-version";
import {normalizeDatasetVersionRecord, type DatasetVersionArtifact} from "../../../../contracts/dataset";
import {createStoreArtifactRequest} from "../../../../contracts/storage";
import {createFilesystemArtifactObjectStorageAdapter} from "../../../../adapters/storage/filesystem";
import {version as datasetVersion} from "../../../../application/use-cases/dataset-version/tests/headless-dataset-metadata.fixture";
import {fixture, post, timestamp, workspaceId, type ModelQualificationDatabaseFactory} from "./headless-model-download-root-fixture";

/** Actual SQLite/identity/workspace/record owners. Test data only; no model or
 * runtime is started. The existing positively-owned root guard owns cleanup. */
export async function trainingPublicFixture(after: (cleanup: () => Promise<void>) => void, withBytes = false, organizationStorage = false,
  openDatabase?: ModelQualificationDatabaseFactory) {
  const callbacks: (() => Promise<void>)[] = [];
  let host: Pick<DesktopHostComposition, "shutdownBackgroundTasks"> | undefined, closed = false;
  let closing: Promise<void> | undefined;
  // Publish the owner before inner identity/workspace initialization can fail.
  // A missing inner owner never establishes that a fresh root was removed.
  after(() => closing ??= (async () => {
    if (host) await host.shutdownBackgroundTasks();
    closed = true;
    assert.ok(callbacks.length > 0, "Original fixture cleanup was not acquired.");
    for (const cleanup of [...callbacks].reverse()) await cleanup();
  })());
  const f = await fixture({after(cleanup: () => Promise<void>) {callbacks.push(cleanup);}} as TestContext,
    {canCleanup: () => !host || closed, openDatabase});
  const models = createLocalModelRegistryAdapter({documents: f.organizationDocuments, rootDirectory: f.folder,
    filePath: path.join(f.folder, "unused-models.json"), discovery: {enabled: false}, now: () => timestamp});
  const cacheRoot = path.join(f.folder, "model-cache"), modelPath = path.join(cacheRoot, "synthetic-model");
  if (withBytes) {
    await mkdir(modelPath, {recursive: true});
    for (const name of ["config.json", "tokenizer.json", "model.safetensors"])
      await writeFile(path.join(modelPath, name), "{}", {flag: "wx"});
  }
  await models.registerDownloadedModel({workspaceId, modelRecordId: "model.public-training", displayName: "Synthetic base model",
    source: "local", provider: "huggingface", artifactForm: "full-model", modelId: "fixture/base",
    localPath: modelPath, inferenceMode: "causal", serializationFormat: "safetensors",
    taskTags: ["chat", "text-generation"]});
  const model = await models.readRecordedModel!(workspaceId, "model.public-training"); assert.ok(model);
  const source = datasetVersion(1);
  const artifacts: DatasetVersionArtifact[] = [];
  if (withBytes) {
    const storage = createFilesystemArtifactObjectStorageAdapter({rootDirectory: f.folder,
      ...(organizationStorage ? {organizationContextProvider: {getCurrentOrganizationContext: () => f.identity}} : {})});
    const context = {organizationId: f.identity.organizationId, principalId: f.identity.principalId, workspaceId};
    for (const [role, text] of [["train", '{"input":"Synthetic question","output":"Synthetic answer"}\n'],
      ["dataset", '{"input":"Synthetic question","output":"Synthetic answer"}\n'], ["recipe", "{}"]] as const) {
      const content = new TextEncoder().encode(text), key = `workspaces/${workspaceId}/artifacts/datasets/${role}.${role === "recipe" ? "json" : "jsonl"}`;
      const mediaType = role === "recipe" ? "application/json" : "application/jsonl";
      const stored = await storage.storeArtifact(createStoreArtifactRequest(content, {descriptor: {key, mediaType}}), context);
      assert.ok(stored.ok, JSON.stringify(stored));
      artifacts.push({role, artifactKey: stored.value.key, mediaType, sizeBytes: content.byteLength,
        digest: `sha256:${createHash("sha256").update(content).digest("hex")}`, ...(role !== "recipe" ? {rowCount: 1} : {})});
    }
  }
  const recipe = artifacts.find(row => row.role === "recipe");
  const dataset = normalizeDatasetVersionRecord({...source, organizationId: f.identity.organizationId, workspaceId,
    ...(withBytes ? {totalRows: 1, artifacts, lineage: {...source.lineage,
      recipe: {...source.lineage.recipe, artifactKey: recipe!.artifactKey, digest: recipe!.digest}}} : {}),
    createdBy: f.identity.principalId, documentation: {...source.documentation, license: "CC0-1.0"}});
  await createStructuredDatasetVersionRepository(f.organizationDocuments).createVersion(dataset);
  return {...f, cacheRoot, model, dataset, workspaceId, post, attachHost(value: Pick<DesktopHostComposition, "shutdownBackgroundTasks">) {
    assert.equal(host, undefined); assert.equal(closing, undefined); host = value;
  }};
}
