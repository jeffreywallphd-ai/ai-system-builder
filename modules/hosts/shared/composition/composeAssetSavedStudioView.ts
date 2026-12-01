import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createStructuredAssetStudioAssetDraftRepository} from "../../../adapters/persistence/asset-studio";
import type {AssetImplementationArtifactPort} from "../../../application/ports/asset-implementation";
import type {WorkspaceAssetAccessPort} from "../../../application/ports/asset/workspace-asset-access.port";
import {ReadSavedStudioDraftUseCase} from "../../../application/use-cases/asset-studio";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";

/** Compose only original saved Studio reads, without the mutable Assets feature. */
export function composeAssetSavedStudioView(options: {
  readonly documents: StructuredDocumentStore;
  readonly organizationId: OrganizationId;
  readonly workspaceAccess: WorkspaceAssetAccessPort;
  readonly artifacts: Pick<AssetImplementationArtifactPort, "readVerified">;
}) {
  if (!isOrganizationId(options.organizationId) || options.documents.organizationId !== undefined)
    throw new Error("Saved Studio reads are unavailable.");
  const partition = options.documents.forOrganization(options.organizationId);
  if (partition.organizationId !== options.organizationId) throw new Error("Saved Studio reads are unavailable.");
  return new ReadSavedStudioDraftUseCase({workspaceAccess: options.workspaceAccess,
    drafts: createStructuredAssetStudioAssetDraftRepository(partition), artifacts: options.artifacts});
}
