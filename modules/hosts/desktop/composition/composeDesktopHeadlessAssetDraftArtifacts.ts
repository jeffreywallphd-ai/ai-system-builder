import {createSystemBuildArtifactAdapter} from "../../../adapters/storage/system-build";
import type {OwnedSystemReleaseArtifactReader} from "../../shared/composition/headlessSystemReleases";
import {createAssetImplementationArtifactAdapter} from "../../../adapters/storage/asset-implementation";
import {createFilesystemArtifactObjectStorageAdapter, createLocalArtifactCatalogPersistenceAdapter,
  createLocalArtifactStorageBindingAdapter} from "../../../adapters/storage/filesystem";
import type {OwnedHeadlessAssetArtifactFactory} from "../../shared/composition/headlessAssetDraftArtifacts";

type Options = Pick<Parameters<typeof createFilesystemArtifactObjectStorageAdapter>[0], "rootDirectory" | "logging" | "now">;

/** Preserve Desktop bytes and placement; metadata belongs to the supplied live
 * SQLite transaction, never the lazy Artifact feature's ambient store. */
function ownedStorage(options: Options): (owner: Parameters<OwnedHeadlessAssetArtifactFactory>[0], scope: Parameters<OwnedHeadlessAssetArtifactFactory>[1]) => ReturnType<typeof createFilesystemArtifactObjectStorageAdapter> {
  const {rootDirectory, logging, now} = options;
  return (owner, scope) => {
    if (owner.organizationId !== undefined) throw new Error("The original Asset transaction owner is required.");
    const documents = owner.forOrganization(scope.organizationId);
    if (documents.organizationId !== scope.organizationId) throw new Error("The original Asset organization is required.");
    const metadata = {rootDirectory, documents};
    return createFilesystemArtifactObjectStorageAdapter({
      rootDirectory, host: "desktop", logging, now,
      artifactCatalogAppend: createLocalArtifactCatalogPersistenceAdapter(metadata),
      artifactBindingWrite: createLocalArtifactStorageBindingAdapter(metadata),
    });
  };
}

export function composeDesktopHeadlessAssetDraftArtifacts(options: Options): OwnedHeadlessAssetArtifactFactory {
  const storage = ownedStorage(options); return (owner, scope) => createAssetImplementationArtifactAdapter(storage(owner, scope));
}
export function composeDesktopHeadlessSystemReleaseArtifacts(options: Options): OwnedSystemReleaseArtifactReader {
  const storage = ownedStorage(options); return (owner, scope) => {
    const artifacts = createSystemBuildArtifactAdapter(storage(owner, scope));
    return Object.freeze({readVerified: artifacts.readVerified.bind(artifacts)});
  };
}
