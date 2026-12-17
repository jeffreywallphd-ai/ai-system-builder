import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {lstat, mkdtemp, realpath, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import test from "node:test";
import {createStructuredDatasetVersionRepository} from "../../../../modules/adapters/persistence/dataset-version";
import {createInMemoryStructuredDocumentStore} from "../../../../modules/adapters/persistence/shared";
import {initializeLocalIdentityProfile} from "../../../../modules/adapters/security/local-identity";
import {createFilesystemArtifactObjectStorageAdapter} from "../../../../modules/adapters/storage/filesystem";
import {createRetrieveArtifactRequest} from "../../../../modules/contracts/storage";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {seedSyntheticTrainingDataset} from "./headless-training-portfolio-dataset";

for (const organizationStorage of [false, true]) {
  test(`the training seed saves one exact Dataset version and its real local input bytes (${organizationStorage ? "server storage" : "desktop storage"})`, async t => {
    const temp = await realpath(tmpdir());
    const folder = await realpath(await mkdtemp(path.join(temp, "portfolio-training-dataset-")));
    const {dev, ino} = await lstat(folder, {bigint: true});
    t.after(async () => {
      const current = await lstat(folder, {bigint: true});
      assert.ok(path.dirname(folder) === temp && await realpath(folder) === folder && current.isDirectory() && !current.isSymbolicLink() &&
        current.dev === dev && current.ino === ino, "Only the original fresh test folder may be removed.");
      await rm(folder, {recursive: true});
    });
    const documents = createInMemoryStructuredDocumentStore();
    const identity = await initializeLocalIdentityProfile({documents, organizationDisplayName: "Synthetic", principalDisplayName: "Synthetic"});
    const workspaceId = createWorkspaceId("workspace.training-seed-fixture");
    const organizationDocuments = documents.forOrganization(identity.organizationId);
    const dataset = await seedSyntheticTrainingDataset({folder, identity, workspaceId, organizationDocuments, organizationStorage});

    const stored = await createStructuredDatasetVersionRepository(organizationDocuments).readVersion(workspaceId, dataset.versionId);
    assert.deepEqual(stored, dataset);
    assert.equal(dataset.totalRows, 1);
    assert.equal(dataset.documentation.license, "CC0-1.0");
    assert.deepEqual(dataset.artifacts.map(artifact => artifact.role).sort(), ["dataset", "recipe", "train"]);
    const storage = createFilesystemArtifactObjectStorageAdapter({rootDirectory: folder,
      ...(organizationStorage ? {organizationContextProvider: {getCurrentOrganizationContext: () => identity}} : {})});
    const context = {workspaceId, organizationId: identity.organizationId, principalId: identity.principalId};
    for (const artifact of dataset.artifacts) {
      const result = await storage.retrieveArtifact(createRetrieveArtifactRequest(artifact.artifactKey, {maximumBytes: 8192}), context);
      assert.ok(result.ok);
      assert.equal(result.value.content.byteLength, artifact.sizeBytes);
      assert.equal("sha256:" + createHash("sha256").update(result.value.content).digest("hex"), artifact.digest);
    }
  });
}
