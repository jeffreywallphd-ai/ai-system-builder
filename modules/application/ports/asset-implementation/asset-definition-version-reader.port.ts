import type { AssetDefinition, AssetReference } from "../../../contracts/asset";

export interface AssetDefinitionVersionReaderPort {
  readExactDefinition(
    reference: AssetReference,
  ): Promise<AssetDefinition | undefined>;
  /** Resolve every reference in order under the same read scope. */
  readExactDefinitions?(
    references: readonly AssetReference[],
  ): Promise<readonly (AssetDefinition | undefined)[]>;
}
