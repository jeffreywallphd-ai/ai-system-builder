import {copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {normalizeAssetStudioAssetDraftId, normalizeAssetStudioExactDefinitionReference,
  normalizeAssetStudioSemanticDefinitionInput, type AssetStudioAssetDraftId, type AssetStudioSemanticDefinitionInput} from "../asset-studio";
import {normalizeAssetCustomizationId, normalizeAssetDerivedCustomizationSemanticPatch,
  type AssetCustomizationId, type AssetDerivedCustomizationSemanticPatch} from "../asset-authoring";
import {normalizeAssetImplementationReleaseId, type AssetImplementationReleaseId} from "../asset-implementation";
import type {AssetReference} from "../asset";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";
import {readHeadlessAssetReference} from "./headless-asset-metadata";

/** Declarative draft data only. Source, authority and lifecycle are not inputs. */
export type HeadlessAssetDraftChange =
  | {readonly kind: "create-studio"; readonly definitionRef: AssetReference; readonly semanticDefinition: AssetStudioSemanticDefinitionInput}
  | {readonly kind: "edit-studio"; readonly draftId: AssetStudioAssetDraftId; readonly expectedRevision: number;
      readonly semanticDefinition: AssetStudioSemanticDefinitionInput}
  | {readonly kind: "create-derived"; readonly baseDefinitionRef: AssetReference; readonly baseImplementationReleaseId: AssetImplementationReleaseId;
      readonly derivedDefinitionRef: AssetReference; readonly semanticPatch: AssetDerivedCustomizationSemanticPatch}
  | {readonly kind: "edit-derived"; readonly customizationId: AssetCustomizationId; readonly expectedRevision: number;
      readonly semanticPatch: AssetDerivedCustomizationSemanticPatch};
export interface HeadlessAssetDraftChangeRequest {
  readonly version: typeof HEADLESS_CONTRACT_VERSION;
  readonly operation: "assets.change-draft";
  readonly input: {readonly hostIncarnationId: HeadlessHostIncarnationId; readonly workspaceId: WorkspaceId;
    readonly idempotencyKey: string; readonly change: HeadlessAssetDraftChange; readonly sourceFingerprint?: string};
}
const invalid = {ok: false, code: "headless.invalid-request"} as const;
function fail(): never {throw new Error("Asset draft intent is invalid.");}
function identity(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(value) || value.includes("..") || hasKnownPassiveCredential(value)) fail();
  return value;
}
function exact(value: unknown): AssetReference {
  const ref = readHeadlessAssetReference(value, true);
  if (ref.kind !== "asset-definition-version") fail();
  return normalizeAssetStudioExactDefinitionReference(ref as AssetReference);
}
function release(value: unknown): AssetImplementationReleaseId {
  if (typeof value !== "string" || value !== value.trim() || hasKnownPassiveCredential(value)) fail();
  return normalizeAssetImplementationReleaseId(value);
}
function revision(value: unknown): number {if (!Number.isSafeInteger(value) || (value as number) < 1) fail(); return value as number;}
function noCredentials(value: unknown): void {
  if (typeof value === "string" && hasKnownPassiveCredential(value)) fail();
  if (value && typeof value === "object") for (const child of Object.values(value)) noCredentials(child);
}
function semantic(value: unknown): AssetStudioSemanticDefinitionInput {
  const row = readStrictPassiveRecord(value, ["assetType", "assetFamily", "displayName", "description", "configurationSchema", "defaultConfiguration",
    "configurationExamples", "aiContext", "requirements", "requirementRefs", "portRefs", "ports", "compositionRuleRefs", "compositionRules", "dependencies", "metadata"]);
  noCredentials(row);
  return normalizeAssetStudioSemanticDefinitionInput(row as unknown as AssetStudioSemanticDefinitionInput);
}
function patch(value: unknown): AssetDerivedCustomizationSemanticPatch {
  const row = readStrictPassiveRecord(value, ["display-name", "summary", "description", "tags", "classification", "safe-metadata",
    "configuration-schema", "default-configuration", "ports", "ai-context", "requirements", "composition-rules", "dependencies"]);
  if (!Object.keys(row).length) fail();
  noCredentials(row);
  return normalizeAssetDerivedCustomizationSemanticPatch(row as AssetDerivedCustomizationSemanticPatch);
}
function change(value: unknown): HeadlessAssetDraftChange {
  const row = readStrictPassiveRecord(value, ["kind", "definitionRef", "semanticDefinition", "draftId", "expectedRevision",
    "baseDefinitionRef", "baseImplementationReleaseId", "derivedDefinitionRef", "semanticPatch", "customizationId"]);
  switch (row.kind) {
    case "create-studio": {
      readStrictPassiveRecord(row, ["kind", "definitionRef", "semanticDefinition"]);
      return {kind: row.kind, definitionRef: exact(row.definitionRef), semanticDefinition: semantic(row.semanticDefinition)};
    }
    case "edit-studio": {
      readStrictPassiveRecord(row, ["kind", "draftId", "expectedRevision", "semanticDefinition"]);
      return {kind: row.kind, draftId: normalizeAssetStudioAssetDraftId(identity(row.draftId)), expectedRevision: revision(row.expectedRevision), semanticDefinition: semantic(row.semanticDefinition)};
    }
    case "create-derived": {
      readStrictPassiveRecord(row, ["kind", "baseDefinitionRef", "baseImplementationReleaseId", "derivedDefinitionRef", "semanticPatch"]);
      const baseDefinitionRef = exact(row.baseDefinitionRef), derivedDefinitionRef = exact(row.derivedDefinitionRef);
      if (baseDefinitionRef.id === derivedDefinitionRef.id && baseDefinitionRef.version === derivedDefinitionRef.version) fail();
      return {kind: row.kind, baseDefinitionRef, baseImplementationReleaseId: release(row.baseImplementationReleaseId),
        derivedDefinitionRef, semanticPatch: patch(row.semanticPatch)};
    }
    case "edit-derived": {
      readStrictPassiveRecord(row, ["kind", "customizationId", "expectedRevision", "semanticPatch"]);
      return {kind: row.kind, customizationId: normalizeAssetCustomizationId(identity(row.customizationId)), expectedRevision: revision(row.expectedRevision), semanticPatch: patch(row.semanticPatch)};
    }
    default: return fail();
  }
}
export function readHeadlessAssetDraftChangeRequest(value: unknown, host: HeadlessHostIncarnationId) {
  try {
    const row = readStrictPassiveRecord(copyBoundedPassiveData(value), ["version", "operation", "input"]);
    if (!isHeadlessHostIncarnationId(host) || row.operation !== "assets.change-draft") return invalid;
    if (row.version !== HEADLESS_CONTRACT_VERSION) return {ok: false, code: "headless.unsupported-version"} as const;
    const input = readStrictPassiveRecord(row.input, ["hostIncarnationId", "workspaceId", "idempotencyKey", "change", "sourceFingerprint"]);
    if (!isHeadlessHostIncarnationId(input.hostIncarnationId) || !isWorkspaceId(input.workspaceId) || !isHeadlessHostIncarnationId(input.idempotencyKey)) return invalid;
    if (input.hostIncarnationId !== host) return {ok: false, code: "headless.host-changed"} as const;
    if (input.sourceFingerprint !== undefined && (typeof input.sourceFingerprint !== "string" || !/^sha256:[a-f0-9]{64}$/.test(input.sourceFingerprint))) return invalid;
    const request: HeadlessAssetDraftChangeRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "assets.change-draft", input: {
      hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId, idempotencyKey: input.idempotencyKey, change: change(input.change),
      ...(input.sourceFingerprint === undefined ? {} : {sourceFingerprint: input.sourceFingerprint as string})}};
    return {ok: true, request} as const;
  } catch {return invalid;}
}
export function headlessAssetDraftChangeTarget(request: HeadlessAssetDraftChangeRequest):
  {readonly kind: "studio"; readonly draftId: AssetStudioAssetDraftId} | {readonly kind: "derived"; readonly customizationId: AssetCustomizationId} {
  const {change, idempotencyKey} = request.input;
  switch (change.kind) {
    case "create-studio": return {kind: "studio", draftId: normalizeAssetStudioAssetDraftId(`studio.headless-${idempotencyKey}`)};
    case "edit-studio": return {kind: "studio", draftId: change.draftId};
    case "create-derived": return {kind: "derived", customizationId: normalizeAssetCustomizationId(`customization.headless-${idempotencyKey}`)};
    case "edit-derived": return {kind: "derived", customizationId: change.customizationId};
  }
}
