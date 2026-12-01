import {
  describeAssetImplementationBackingResourceFiles,
  normalizeAssetImplementationBackingResourceBundle,
  type AssetImplementationBackingResourceFile,
} from "../../../contracts/asset-implementation";
import type {AssetStudioAssetDraftRecord} from "../../../contracts/asset-studio";
import type {AssetImplementationArtifactPort} from "../../ports/asset-implementation";

/** Original Studio decoding and descriptor equality, shared by reads and review. */
export async function readStudioDraftResources(
  record: AssetStudioAssetDraftRecord,
  artifacts: Pick<AssetImplementationArtifactPort, "readVerified">,
): Promise<readonly AssetImplementationBackingResourceFile[]> {
  const stored = await artifacts.readVerified<Uint8Array>(record.workspaceId, record.source.artifact);
  const bundle = normalizeAssetImplementationBackingResourceBundle(
    JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(stored)),
  );
  const files = describeAssetImplementationBackingResourceFiles(bundle);
  if (JSON.stringify(files) !== JSON.stringify(record.source.files) ||
      bundle.files.reduce((total, file) => total + file.content.length, 0) !== record.source.totalCharacters) {
    throw new Error("Stored Studio backing resources differ from their descriptor.");
  }
  return bundle.files;
}
