import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createLocalAssetDefinitionRepositoryAdapter} from "../../../adapters/persistence/asset";
import {createStructuredAssetDerivedCustomizationRepository} from "../../../adapters/persistence/asset-authoring";
import {createStructuredAssetImplementationRepository, createStructuredAssetImplementationBackingResourceRepository} from "../../../adapters/persistence/asset-implementation";
import type {WorkspaceAssetAccessPort} from "../../../application/ports/asset/workspace-asset-access.port";
import type {AssetImplementationArtifactPort} from "../../../application/ports/asset-implementation";
import {AssetDerivedCustomizationTargetCatalogService} from "../../../application/services/asset";
import {ReadAssetDerivedCustomizationDraftViewUseCase} from "../../../application/use-cases/asset-authoring";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";

/** Original private app reads, without Foundation or authoring initialization. */
export function composeAssetSavedCustomizationView(options: {
  readonly documents: StructuredDocumentStore;
  readonly organizationId: OrganizationId;
  readonly definitionScope: "organization" | "platform";
  readonly rootDirectory: string;
  readonly workspaceAccess: WorkspaceAssetAccessPort;
  readonly artifacts: AssetImplementationArtifactPort;
}) {
  if (!isOrganizationId(options.organizationId) || options.documents.organizationId !== undefined ||
      !["organization", "platform"].includes(options.definitionScope)) throw new Error("Saved customization reads are unavailable.");
  const partition = options.documents.forOrganization(options.organizationId);
  if (partition.organizationId !== options.organizationId) throw new Error("Saved customization reads are unavailable.");
  const definitions = createLocalAssetDefinitionRepositoryAdapter({
    documents: options.definitionScope === "platform" ? options.documents : partition, rootDir: options.rootDirectory});
  const targets = new AssetDerivedCustomizationTargetCatalogService({workspaceAccess: options.workspaceAccess, definitions,
    implementations: createStructuredAssetImplementationRepository(partition),
    backingResources: createStructuredAssetImplementationBackingResourceRepository(partition), artifacts: options.artifacts});
  return new ReadAssetDerivedCustomizationDraftViewUseCase({workspaceAccess: options.workspaceAccess,
    customizations: createStructuredAssetDerivedCustomizationRepository(partition), targets, artifacts: options.artifacts});
}
