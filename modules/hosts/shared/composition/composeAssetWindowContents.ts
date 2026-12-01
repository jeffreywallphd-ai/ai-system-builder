import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createLocalAssetCompositionPlanRepositoryAdapter} from "../../../adapters/persistence/asset-composition";
import {ReadAssetCompositionPlanUseCase} from "../../../application/use-cases/asset-composition";
import {ReadAssetWindowContentsUseCase} from "../../../application/use-cases/asset/read-asset-window-contents.use-case";
import type {AssetImplementationArtifactPort} from "../../../application/ports/asset-implementation";
import type {WorkspaceAssetAccessPort} from "../../../application/ports/asset/workspace-asset-access.port";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import type {WorkspaceId} from "../../../contracts/workspace";
import {composeAssetSavedStudioView} from "./composeAssetSavedStudioView";
import {composeAssetSavedCustomizationView} from "./composeAssetSavedCustomizationView";
import {composeHeadlessAssetCompositionPreview} from "./headlessAssetCompositionPreview";
import {composeInternalAssetRegistry} from "./composeInternalAssetRegistry";

/** Original readonly owners only. The host loads this composer on private demand. */
export function composeAssetWindowContents(options: {
  readonly documents: StructuredDocumentStore; readonly organizationId: OrganizationId;
  readonly definitionScope: "organization" | "platform"; readonly rootDirectory: string;
  readonly workspaceAccess: WorkspaceAssetAccessPort;
  readonly getArtifacts: () => Promise<AssetImplementationArtifactPort>;
  readonly authorizeRecordedModelRead: (workspaceId: WorkspaceId) => Promise<boolean>;
}) {
  if (!isOrganizationId(options.organizationId) || options.documents.organizationId !== undefined ||
      !["organization", "platform"].includes(options.definitionScope)) throw new Error("Saved Asset contents are unavailable.");
  const {documents, definitionScope, workspaceAccess, rootDirectory, organizationId, getArtifacts, authorizeRecordedModelRead} = options;
  const partition = documents.forOrganization(organizationId);
  if (partition.organizationId !== options.organizationId) throw new Error("Saved Asset contents are unavailable.");
  const definitionDocuments = definitionScope === "platform" ? documents : partition;
  return new ReadAssetWindowContentsUseCase({organizationId, workspaceAccess, readers: {
    async readDefinition(reference, readOptions) {
      return composeInternalAssetRegistry({documents: partition, definitionDocuments, rootDirectory})
        .workspaceReadFacade.readDefinitionDetail(reference, readOptions);
    },
    async readStudio(query) {
      const reader = composeAssetSavedStudioView({documents, organizationId, workspaceAccess, artifacts: await getArtifacts()});
      const result = await reader.execute(query); return result.ok ? result.value : undefined;
    },
    async readCustomization(query) {
      return composeAssetSavedCustomizationView({documents, organizationId, definitionScope, rootDirectory, workspaceAccess,
        artifacts: await getArtifacts()}).execute(query);
    },
    async readPlan(query) {
      const reader = new ReadAssetCompositionPlanUseCase({workspaceAccess,
        repository: createLocalAssetCompositionPlanRepositoryAdapter({documents: partition, rootDir: rootDirectory})});
      const result = await reader.execute(query); return result.status === "success" ? result.value : undefined;
    },
    async previewPlan(request, authority) {
      let modelDenied = false;
      const reader = await composeHeadlessAssetCompositionPreview(partition, rootDirectory, workspaceAccess,
        {definitionDocuments, async authorizeRecordedModelRead(workspaceId) {
          try {
            const allowed = await authorizeRecordedModelRead(workspaceId) === true;
            if (!allowed) modelDenied = true;
            return allowed;
          } catch {modelDenied = true; return false;}
        }});
      const result = await reader.execute(request, authority); return !modelDenied && result.ok ? result.value : undefined;
    },
  }});
}
