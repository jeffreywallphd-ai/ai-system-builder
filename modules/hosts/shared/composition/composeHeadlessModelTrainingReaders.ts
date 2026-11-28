import {isAbsolute, join} from "node:path";
import {types} from "node:util";
import {isOrganizationId} from "../../../contracts/organization";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createLocalModelRegistryAdapter} from "../../../adapters/persistence/model";
import {createStructuredDatasetVersionRepository} from "../../../adapters/persistence/dataset-version";
import type {ArtifactObjectStoragePort} from "../../../application/ports/storage";
import type {WorkspaceRepository} from "../../../application/ports/workspace";
import type {WorkspaceOperationAuthorizationPort} from "../../../application/ports/security";
import {ReadDatasetVersionUseCase} from "../../../application/use-cases/dataset-version/dataset-version-read.use-cases";
import {ReadHeadlessModelMetadataUseCase} from "../../../application/use-cases/model/headless-model-metadata.use-case";
import {ReadHeadlessModelTrainingModelUseCase} from "../../../application/use-cases/model/headless-model-training-model.use-case";
import {ReadHeadlessModelTrainingDatasetUseCase} from "../../../application/use-cases/model/headless-model-training-dataset.use-case";
import {captureHeadlessTrainingMethod} from "./headlessTrainingPlanInputs";

const unavailable = () => new Error("The original saved training readers are unavailable.");
type Options = {
  readonly documents: StructuredDocumentStore;
  readonly rootDirectory: string;
  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">;
  readonly authorization: WorkspaceOperationAuthorizationPort;
  readonly artifacts: Pick<ArtifactObjectStoragePort, "retrieveArtifact">;
};

function organization(documents: StructuredDocumentStore) {
  if (!documents || types.isProxy(documents)) throw unavailable();
  // Ambient-context stores intentionally have a getter. Require the original
  // explicit partition instead; a later request cannot choose another tenant.
  const field = Object.getOwnPropertyDescriptor(documents, "organizationId");
  if (!field || !("value" in field) || !isOrganizationId(field.value)) throw unavailable();
  return field.value;
}

/** Private composition only. Creating these readers performs no file/model
 * discovery, byte retrieval, runtime startup, approval or write. Dataset bytes
 * stay behind the original workspace policy and captured object-storage port.
 * Never serialize either private prepared value as a public tool response. */
export function composeHeadlessModelTrainingReaders(options: Options) {
  if (!options || types.isProxy(options)) throw unavailable();
  const row = readStrictPassiveRecord(options, ["documents", "rootDirectory", "workspaces", "authorization", "artifacts"]);
  const {documents, rootDirectory, workspaces, authorization, artifacts} = row as Options;
  const organizationId = organization(documents);
  const partitionFor = captureHeadlessTrainingMethod<StructuredDocumentStore["forOrganization"]>(documents, "forOrganization");
  const readWorkspace = captureHeadlessTrainingMethod<WorkspaceRepository["readWorkspace"]>(workspaces, "readWorkspace");
  const authorizeWorkspaceOperation = captureHeadlessTrainingMethod<WorkspaceOperationAuthorizationPort["authorizeWorkspaceOperation"]>(authorization, "authorizeWorkspaceOperation");
  const retrieveArtifact = captureHeadlessTrainingMethod<ArtifactObjectStoragePort["retrieveArtifact"]>(artifacts, "retrieveArtifact");
  if (!partitionFor || !readWorkspace || !authorizeWorkspaceOperation || !retrieveArtifact ||
      typeof rootDirectory !== "string" || !isAbsolute(rootDirectory) || rootDirectory.length > 4096 ||
      /^[\\/]{2}/.test(rootDirectory) || /[\x00-\x1f\x7f]/.test(rootDirectory)) throw unavailable();
  const partition = partitionFor(organizationId);
  if (organization(partition) !== organizationId) throw unavailable();
  const models = createLocalModelRegistryAdapter({documents: partition, rootDirectory,
    filePath: join(rootDirectory, "model-registry", "models.json"), discovery: {enabled: false}});
  const model = new ReadHeadlessModelTrainingModelUseCase({organizationId, models,
    metadata: new ReadHeadlessModelMetadataUseCase({organizationId, models})});
  const dataset = new ReadHeadlessModelTrainingDatasetUseCase({organizationId,
    versions: new ReadDatasetVersionUseCase({repository: createStructuredDatasetVersionRepository(partition),
      workspaceRepository: Object.freeze({readWorkspace}), workspaceAuthorization: Object.freeze({authorizeWorkspaceOperation})}),
    artifacts: Object.freeze({retrieveArtifact})});
  return Object.freeze({model: Object.freeze({execute: model.execute.bind(model)}),
    dataset: Object.freeze({execute: dataset.execute.bind(dataset)})});
}
