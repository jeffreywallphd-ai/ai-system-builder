import {createAssetImplementationArtifactAdapter} from "../../../adapters/storage/asset-implementation";
import {createFilesystemArtifactObjectStorageAdapter, createLocalArtifactCatalogPersistenceAdapter,
  createLocalArtifactStorageBindingAdapter} from "../../../adapters/storage/filesystem";
import type {OwnedHeadlessAssetArtifactFactory} from "../../shared/composition/headlessAssetDraftArtifacts";

type Options = Pick<Parameters<typeof createFilesystemArtifactObjectStorageAdapter>[0],
  "rootDirectory" | "logging" | "now" | "organizationContextProvider">;

/** Keep the original bytes, catalog, binding and context owners. Only metadata
 * placement changes: it belongs to the exact supplied live transaction. */
export function composeManagedHeadlessAssetDraftArtifacts(options: Options): OwnedHeadlessAssetArtifactFactory {
  const {rootDirectory, logging, now, organizationContextProvider} = options;
  return (owner, scope) => {
    if (owner.organizationId !== undefined) throw new Error("The original Asset transaction owner is required.");
    const documents = owner.forOrganization(scope.organizationId);
    if (documents.organizationId !== scope.organizationId) throw new Error("The original Asset organization is required.");
    const metadata = {rootDirectory, documents};
    return createAssetImplementationArtifactAdapter(createFilesystemArtifactObjectStorageAdapter({
      rootDirectory, host: "server", logging, now, organizationContextProvider,
      artifactCatalogAppend: createLocalArtifactCatalogPersistenceAdapter(metadata),
      artifactBindingWrite: createLocalArtifactStorageBindingAdapter(metadata),
    }));
  };
}
