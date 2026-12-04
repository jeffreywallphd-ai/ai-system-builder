import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createStructuredSystemBuilderRepository} from "../../../adapters/persistence/system-builder";
import type {WorkspaceAssetAccessPort} from "../../../application/ports/asset/workspace-asset-access.port";
import type {SystemWindowResourceAccessPort} from "../../../application/ports/system-builder/system-window-contents-read.port";
import {ReadSystemWindowContentsUseCase} from "../../../application/use-cases/system-builder/read-system-window-contents.use-case";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";

/** Original tenant-scoped point reads only. No catalog or runtime startup. */
export function composeSystemWindowContents(options: {
  readonly documents: StructuredDocumentStore;
  readonly organizationId: OrganizationId;
  readonly workspaceAccess: WorkspaceAssetAccessPort;
  readonly resourceAccess: SystemWindowResourceAccessPort;
}) {
  const {documents, organizationId, workspaceAccess, resourceAccess} = options;
  if (!isOrganizationId(organizationId) || documents.organizationId !== undefined && documents.organizationId !== organizationId)
    throw new Error("Saved System contents are unavailable.");
  const partition = documents.forOrganization(organizationId);
  if (partition.organizationId !== organizationId) throw new Error("Saved System contents are unavailable.");
  const original = createStructuredSystemBuilderRepository(partition);
  return new ReadSystemWindowContentsUseCase({organizationId, workspaceAccess, resourceAccess, readers: {
    readRecord: original.readRecord.bind(original), readRevision: original.readRevision.bind(original),
  }});
}
