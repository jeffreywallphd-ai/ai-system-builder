import assert from "node:assert/strict";
import {lstat, mkdir, realpath, writeFile} from "node:fs/promises";
import path from "node:path";
import {createLocalApplicationSettingsAdapter} from "../../../../modules/adapters/persistence/settings";
import {createLocalModelRegistryAdapter} from "../../../../modules/adapters/persistence/model";
import {HEADLESS_TRAINING_RESOURCE_SETTINGS as keys} from "../../../../modules/contracts/settings";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {composeInternalAssetRegistry} from "../../../../modules/hosts/shared/composition/composeInternalAssetRegistry";
import {seedSyntheticTrainingDataset} from "../headless-model-hosts/headless-training-portfolio-dataset";
import {PUBLIC_MODEL_HOST_CPU_LIMITS as limits, publicModelHostEnvironment,
  readPinnedPublicModelHostInputs} from "../headless-model-hosts/public-model-host-inputs";

type DatasetSetup = Parameters<typeof seedSyntheticTrainingDataset>[0];

/** Seed the admitted reference host before its real server opens PostgreSQL.
 * Writes only the synthetic Model, Dataset and existing bounded resource settings. */
export async function seedManagedTrainingPortfolioInputs(input: {
  readonly root: string; readonly runId: string; readonly sourceRevision: string;
  readonly originalDocuments: DatasetSetup["organizationDocuments"];
  readonly identity: DatasetSetup["identity"];
  readonly port: number; readonly environment: NodeJS.ProcessEnv;
}) {
  const {root, runId, sourceRevision, originalDocuments, identity, port, environment} = input;
  assert.equal(await realpath(process.cwd()), root);
  assert.ok(path.isAbsolute(root) && /^source\.[a-f0-9]{64}$/.test(sourceRevision) && /^[a-f0-9]{32}$/.test(runId));
  assert.equal(originalDocuments.organizationId, undefined);
  assert.equal(identity.organizationId, `qualification.${runId}`);
  const organizationDocuments = originalDocuments.forOrganization(identity.organizationId);
  assert.equal(organizationDocuments.organizationId, identity.organizationId);
  const runRoot = path.join(root, "artifacts", "qualification", "visual-composer", "d", `managed-${runId}`);
  const original = await lstat(runRoot, {bigint: true});
  assert.ok(original.isDirectory() && !original.isSymbolicLink() && await realpath(runRoot) === runRoot);
  const storageRoot = path.join(runRoot, "storage"), runtimeRoot = path.join(runRoot, "runtime");
  await assert.rejects(lstat(runtimeRoot), {code: "ENOENT"});
  const pinned = await readPinnedPublicModelHostInputs(environment);
  const owned = await lstat(runRoot, {bigint: true});
  assert.ok(owned.isDirectory() && !owned.isSymbolicLink() && owned.dev === original.dev && owned.ino === original.ino &&
    await realpath(runRoot) === runRoot);
  // The owned reference test can create storage during its foreign workspace
  // setup. Refuse a redirected root before seeding the target organization.
  await mkdir(storageRoot, {recursive: true});
  assert.ok((await lstat(storageRoot)).isDirectory() && await realpath(storageRoot) === storageRoot);
  await mkdir(runtimeRoot);
  const offline = publicModelHostEnvironment(environment, runtimeRoot, port);
  const cache = offline.HF_HUB_CACHE!;
  const modelDirectory = path.join(cache, "tiny");
  await mkdir(cache);
  await mkdir(modelDirectory);
  for (const [name, bytes] of pinned.model.files) await writeFile(path.join(modelDirectory, name), bytes, {flag: "wx"});
  const workspaceId = createWorkspaceId(`workspace.training-portfolio.${runId}`);
  const workspaces = composeInternalAssetRegistry({rootDirectory: storageRoot, documents: organizationDocuments}).workspaceUseCases;
  const created = await workspaces.createWorkspace.execute({command: {displayName: "Managed training portfolio"},
    organizationId: identity.organizationId, generateWorkspaceId: () => workspaceId, selectAfterCreate: true});
  assert.ok(created.status === "created" && created.workspace?.workspaceId === workspaceId);
  const modelRecordId = "model.actual-public-tiny";
  await createLocalModelRegistryAdapter({rootDirectory: storageRoot, documents: organizationDocuments,
    filePath: path.join(storageRoot, "model-registry", "models.json"), discovery: {enabled: false}}).registerDownloadedModel({
    workspaceId, modelRecordId, provider: "unknown", modelId: "aisb-testing/tiny-qwen2-v1", displayName: "Generated Tiny qualification input",
    source: "local", artifactForm: "full-model", inferenceMode: "causal", taskTags: ["text-generation"],
    serializationFormat: "safetensors", localPath: modelDirectory,
  });
  const dataset = await seedSyntheticTrainingDataset({folder: storageRoot, workspaceId, organizationDocuments, identity,
    organizationStorage: true});
  const settings = createLocalApplicationSettingsAdapter({rootDirectory: storageRoot,
    filePath: path.join(storageRoot, "config", "application-settings.json"), documents: originalDocuments});
  for (const [key, value] of [[keys.memoryMiB, limits.processMemoryBytes / 1024 ** 2], [keys.modelCopyMiB, limits.modelCopyMiB],
    [keys.resultMiB, limits.resultMiB], [keys.durationMinutes, limits.maximumDurationSeconds / 60]] as const) {
    await settings.updateValue({key, value});
  }
  return {workspaceId, modelRecordId, dataset: {datasetId: dataset.datasetId, versionId: dataset.versionId, versionDigest: dataset.versionDigest},
    offline, python: pinned.python, runtimeRoot};
}
