import type {AssetImplementationBackingResourceFile} from "../asset-implementation";
import type {AssetStudioSemanticDefinitionInput} from "../asset-studio";
import type {WorkspaceId} from "../workspace";
import type {AssetCustomizationId} from "./asset-authoring-identity";
import type {AssetDerivedCustomizationDraftRecord} from "./asset-derived-customization";
import type {AssetDerivedCustomizationTargetDetail} from "./asset-derived-customization-workflow";

export interface ReadAssetDerivedCustomizationDraftViewQuery {
  readonly workspaceId: WorkspaceId;
  readonly customizationId: AssetCustomizationId;
  readonly expectedRevision: number;
}

/** Private interactive-app data, never a connector summary or approval. */
export interface AssetDerivedCustomizationDraftView {
  readonly record: AssetDerivedCustomizationDraftRecord;
  readonly base: AssetDerivedCustomizationTargetDetail;
  readonly semanticDefinition: AssetStudioSemanticDefinitionInput;
  readonly resources: readonly AssetImplementationBackingResourceFile[];
  readonly effects: "none";
  /** The separate review workflow regenerates the protected definition file. */
  readonly generatedDefinition: "not-regenerated";
}
