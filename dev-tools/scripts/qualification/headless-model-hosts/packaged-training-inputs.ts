import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {lstat, mkdir, realpath, writeFile} from "node:fs/promises";
import path from "node:path";
import {createLocalModelRegistryAdapter} from "../../../../modules/adapters/persistence/model";
import {createLocalApplicationSettingsAdapter} from "../../../../modules/adapters/persistence/settings";
import {openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy} from "../../../../modules/adapters/persistence/sqlite";
import {readLocalIdentityProfile} from "../../../../modules/adapters/security/local-identity";
import {HEADLESS_TRAINING_RESOURCE_SETTINGS as keys} from "../../../../modules/contracts/settings";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {composeInternalAssetRegistry} from "../../../../modules/hosts/shared/composition/composeInternalAssetRegistry";
import {seedSyntheticTrainingDataset} from "./headless-training-portfolio-dataset";
import {PUBLIC_MODEL_HOST_CPU_LIMITS as limits, readPinnedPublicModelHostInputs} from "./public-model-host-inputs";
import {readPackagedTrainingInputEnvelope} from "./packaged-training-input-envelope";

/** Input setup for the owning packaged trial. Call before launching Electron,
 * and only after the exact source-bound trial has consumed its own admission. */
export async function seedPackagedTrainingInputs(root: string, environment: NodeJS.ProcessEnv) {
  const runId = environment.VISUAL_COMPOSER_QUALIFICATION_RUN_ID;
  const sourceRevision = environment.VISUAL_COMPOSER_QUALIFICATION_SOURCE_REVISION;
  assert.ok(runId && sourceRevision && /^[a-z0-9-]{20,80}$/.test(runId) && /^source\.[a-f0-9]{64}$/.test(sourceRevision));
  assert.ok(path.isAbsolute(root) && path.resolve(root) === root && await realpath(root) === root);
  assert.equal(await realpath(process.cwd()), root);
  const runKey = createHash("sha256").update(runId).digest("hex").slice(0, 16);
  const dataRoot = path.join(root, "artifacts", "qualification", "visual-composer", "d", runKey, "desktop", "training");
  assert.equal(environment.VISUAL_COMPOSER_DESKTOP_DATA_ROOT, dataRoot);
  const owned = await lstat(dataRoot, {bigint: true});
  assert.ok(owned.isDirectory() && !owned.isSymbolicLink() && await realpath(dataRoot) === dataRoot);
  const artifactRoot = path.join(dataRoot, "artifacts"), cache = path.join(dataRoot, "actual-model-cache");
  await assert.rejects(lstat(artifactRoot), {code: "ENOENT"});
  await assert.rejects(lstat(cache), {code: "ENOENT"});
  const pinned = await readPinnedPublicModelHostInputs(environment);
  const current = await lstat(dataRoot, {bigint: true});
  assert.ok(current.isDirectory() && !current.isSymbolicLink() && current.dev === owned.dev && current.ino === owned.ino && await realpath(dataRoot) === dataRoot);

  const workspaceId = createWorkspaceId(`workspace.training-portfolio.${runKey}`);
  const modelRecordId = "model.actual-public-tiny";
  const policy = resolveLocalSqliteDatabasePolicy({dataRootDirectory: dataRoot});
  const databaseFile = await lstat(policy.databaseFilePath);
  assert.ok(databaseFile.isFile() && !databaseFile.isSymbolicLink() && databaseFile.nlink === 1 &&
    await realpath(policy.databaseFilePath) === policy.databaseFilePath,
  "The existing fresh Desktop identity database is unavailable.");
  const database = await openLocalSqliteDatabase({policy});
  try {
    const identity = await readLocalIdentityProfile(database.documents);
    assert.ok(identity, "The fresh Desktop profile needs its original fixture identity.");
    const organizationDocuments = database.documents.forOrganization(identity.organizationId);
    await mkdir(artifactRoot);
    await mkdir(cache);
    const modelDirectory = path.join(cache, "tiny");
    await mkdir(modelDirectory);
    for (const [name, bytes] of pinned.model.files) await writeFile(path.join(modelDirectory, name), bytes, {flag: "wx"});
    const workspaces = composeInternalAssetRegistry({rootDirectory: artifactRoot, documents: organizationDocuments}).workspaceUseCases;
    const workspace = await workspaces.createWorkspace.execute({command: {displayName: "Training portfolio fixture"},
      organizationId: identity.organizationId, generateWorkspaceId: () => workspaceId, selectAfterCreate: true});
    assert.ok(workspace.status === "created" && workspace.workspace?.workspaceId === workspaceId);

    const registry = createLocalModelRegistryAdapter({rootDirectory: artifactRoot, documents: organizationDocuments,
      filePath: path.join(artifactRoot, "model-registry/models.json"), discovery: {enabled: false}});
    await registry.registerDownloadedModel({workspaceId, modelRecordId, provider: "unknown", modelId: "aisb-testing/tiny-qwen2-v1",
      displayName: "Generated Tiny qualification input", source: "local", artifactForm: "full-model", inferenceMode: "causal",
      taskTags: ["text-generation"], serializationFormat: "safetensors", localPath: modelDirectory});
    const dataset = await seedSyntheticTrainingDataset({folder: artifactRoot, workspaceId, organizationDocuments, identity,
      organizationStorage: false});
    const settings = createLocalApplicationSettingsAdapter({filePath: path.join(dataRoot, "application-settings.json"), documents: database.documents});
    for (const [key, value] of [[keys.memoryMiB, limits.processMemoryBytes / 1024 ** 2], [keys.modelCopyMiB, limits.modelCopyMiB],
      [keys.resultMiB, limits.resultMiB], [keys.durationMinutes, limits.maximumDurationSeconds / 60]] as const)
      await settings.updateValue({key, value});

    const expected = {runId, sourceRevision, workspaceId, modelRecordId};
    const report = {schemaVersion: "packaged-headless-training-inputs-v1", ...expected,
      dataset: {datasetId: dataset.datasetId, versionId: dataset.versionId, versionDigest: dataset.versionDigest}};
    const payload = JSON.stringify(report);
    readPackagedTrainingInputEnvelope(payload, expected);
    return payload;
  } finally {
    database.close();
  }
}

if (require.main === module) {
  const run = async () => {
    assert.deepEqual(process.argv.slice(2), ["--seed-packaged-training-portfolio"]);
    assert.equal(process.env.ELECTRON_RUN_AS_NODE, "1");
    const payload = await seedPackagedTrainingInputs(await realpath(process.cwd()), process.env);
    process.stdout.write(payload + "\n");
  };
  void run().catch(() => {
    process.stderr.write('{"status":"unavailable","code":"packaged-training-inputs.unconfirmed"}\n');
    process.exitCode = 1;
  });
}
