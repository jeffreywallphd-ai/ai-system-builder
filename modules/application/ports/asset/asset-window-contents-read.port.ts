import type {ApplicationRequestContext} from "..";
import type {AssetRegistryDefinitionReadPort} from "./asset-registry-read.port";
import type {AssetDefinitionDetail} from "../../services/asset/asset-registry-read-facade.types";
import type {AssetStudioAssetDraftView, ReadAssetStudioAssetDraftQuery} from "../../../contracts/asset-studio";
import type {AssetDerivedCustomizationDraftView, ReadAssetDerivedCustomizationDraftViewQuery} from "../../../contracts/asset-authoring";
import type {AssetCompositionPlan, ReadAssetCompositionPlanCommand} from "../../../contracts/asset-composition";
import type {HeadlessAssetWindowTarget, HeadlessAssetCompositionPreview, HeadlessAssetCompositionPreviewRequest,
  HeadlessHostIncarnationId, UiPresentationLeaseBinding} from "../../../contracts/headless";
import type {WorkspaceId} from "../../../contracts/workspace";

/** Original scoped readonly point owners. Missing owners deny only their view. */
export interface AssetWindowContentsReadPort {
  readonly readDefinition?: AssetRegistryDefinitionReadPort["readDefinitionDetail"];
  readonly readStudio?: (query: ReadAssetStudioAssetDraftQuery) => Promise<AssetStudioAssetDraftView | undefined>;
  readonly readCustomization?: (query: ReadAssetDerivedCustomizationDraftViewQuery) => Promise<AssetDerivedCustomizationDraftView | undefined>;
  readonly readPlan?: (query: ReadAssetCompositionPlanCommand) => Promise<AssetCompositionPlan | undefined>;
  readonly previewPlan?: (query: HeadlessAssetCompositionPreviewRequest, authority: {
    readonly hostIncarnationId: HeadlessHostIncarnationId; readonly context: ApplicationRequestContext;
    readonly isCurrent: () => boolean; readonly stillAllowed: () => Promise<boolean>;
  }) => Promise<HeadlessAssetCompositionPreview | undefined>;
}

/** The host still owns exact delivered-command and interactive admission. */
export type AssetWindowContentsReadAuthority = UiPresentationLeaseBinding & {
  readonly context: ApplicationRequestContext;
  readonly stillAllowed: () => boolean | Promise<boolean>;
};

/** Private UI-facing application data, never a connector result or permission. */
export type AssetWindowContents = {
  readonly workspaceId: WorkspaceId;
  readonly target: HeadlessAssetWindowTarget;
  readonly effects: "none";
  readonly executionReadiness: "not-checked";
} & (
  | {readonly kind: "definition"; readonly view: AssetDefinitionDetail}
  | {readonly kind: "studio-draft"; readonly view: AssetStudioAssetDraftView}
  | {readonly kind: "derived-draft"; readonly view: AssetDerivedCustomizationDraftView}
  | {readonly kind: "composition-plan"; readonly plan: AssetCompositionPlan}
  | {readonly kind: "setup" | "validation"; readonly plan: AssetCompositionPlan; readonly preview: HeadlessAssetCompositionPreview}
);
