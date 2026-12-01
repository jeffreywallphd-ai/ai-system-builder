import type {AssetImplementationBackingResourceFile} from "../asset-implementation";
import type {AssetStudioSemanticDefinitionInput} from "../asset-studio";
import type {WorkspaceId} from "../workspace";
import type {AssetCustomizationId} from "./asset-authoring-identity";
import type {AssetDerivedCustomizationDraftRecord} from "./asset-derived-customization";
import type {AssetDerivedCustomizationTargetDetail} from "./asset-derived-customization-workflow";
import {normalizeAssetCustomizationId} from "./asset-authoring-identity";
import {isWorkspaceId} from "../workspace";
import {readStrictPassiveRecord} from "../shared";

export interface ReadAssetDerivedCustomizationDraftViewQuery {
  readonly workspaceId: WorkspaceId;
  readonly customizationId: AssetCustomizationId;
  readonly expectedRevision: number;
}

/** Capture the exact interactive read before any host or policy continuation. */
export function readAssetDerivedCustomizationDraftViewQuery(raw: unknown): ReadAssetDerivedCustomizationDraftViewQuery | undefined {
  try {
    const row = readStrictPassiveRecord(raw, ["workspaceId", "customizationId", "expectedRevision"]);
    if (Object.keys(row).length !== 3 || !isWorkspaceId(row.workspaceId) || typeof row.customizationId !== "string" ||
        normalizeAssetCustomizationId(row.customizationId) !== row.customizationId ||
        !Number.isSafeInteger(row.expectedRevision) || (row.expectedRevision as number) < 1) return;
    return Object.freeze({workspaceId: row.workspaceId, customizationId: normalizeAssetCustomizationId(row.customizationId),
      expectedRevision: row.expectedRevision as number});
  } catch {return undefined;}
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
