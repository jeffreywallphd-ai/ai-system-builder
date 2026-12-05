/** Register existing verified input only. Never seed a result, task or approval. */
import assert from "node:assert/strict";
import path from "node:path";
import {openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy} from "../../../../modules/adapters/persistence/sqlite";
import {readLocalIdentityProfile} from "../../../../modules/adapters/security/local-identity";
import {createLocalWorkspaceRepository} from "../../../../modules/adapters/persistence/workspace";
import {createLocalModelRegistryAdapter} from "../../../../modules/adapters/persistence/model/createLocalModelRegistryAdapter";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {inspectPretrainedSystemInput, PRETRAINED_SYSTEM_MODEL_RECORD, requirePretrainedSystemProfile, pretrainedSystemSnapshot} from "./headless-pretrained-system-fixture";

async function seed() {
  assert.equal(process.argv.length, 2); assert.equal(process.env.ELECTRON_RUN_AS_NODE, "1");
  assert.equal(process.env.AISB_HEADLESS_SYSTEM_QUALIFICATION, "1");
  const root = process.cwd(), profile = process.env.VISUAL_COMPOSER_DESKTOP_DATA_ROOT;
  assert.ok(profile); requirePretrainedSystemProfile(root, profile, process.env.VISUAL_COMPOSER_QUALIFICATION_RUN_ID);
  const input = inspectPretrainedSystemInput(process.env);
  const workspaceId = createWorkspaceId(process.env.AISB_QUALIFICATION_WORKSPACE!);
  const database = await openLocalSqliteDatabase({policy: resolveLocalSqliteDatabasePolicy({dataRootDirectory: profile})});
  try {
    const identity = await readLocalIdentityProfile(database.documents); assert.ok(identity);
    const documents = database.documents.forOrganization(identity.organizationId);
    const workspace = await createLocalWorkspaceRepository({rootDirectory: profile, documents}).readWorkspace(workspaceId);
    assert.ok(workspace?.organizationId === identity.organizationId && workspace.status === "active");
    const registry = createLocalModelRegistryAdapter({rootDirectory: profile, documents,
      filePath: path.join(profile, "model-registry/models.json"), discovery: {enabled: false}});
    assert.ok(!(await registry.getModelRecord(workspaceId, PRETRAINED_SYSTEM_MODEL_RECORD)));
    const registered = await registry.registerDownloadedModel({workspaceId, modelRecordId: PRETRAINED_SYSTEM_MODEL_RECORD,
      modelId: input.modelId, displayName: "Pinned pretrained Qwen 0.5B test input", provider: input.provider,
      source: "local", localPath: pretrainedSystemSnapshot(profile), artifactForm: "full-model",
      inferenceMode: "chat", serializationFormat: "safetensors", taskTags: ["text-generation"]});
    assert.equal(registered.model.modelRecordId, PRETRAINED_SYSTEM_MODEL_RECORD);
    // Recheck the borrowed source after registration. Cleanup never owns these bytes.
    inspectPretrainedSystemInput(process.env);
  } finally {await database.close();}
}
if (require.main === module) void seed().catch(() => {
  process.stderr.write('{"status":"not-qualified","code":"qualification.pretrained-input-unavailable"}\n');
  process.exitCode = 1;
});
