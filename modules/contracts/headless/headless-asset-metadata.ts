import {
  ASSET_TYPES, ASSET_FAMILIES, ASSET_LIFECYCLE_STATUSES, ASSET_REFERENCE_KINDS,
  ASSET_CONFIGURATION_VALUE_KINDS, ASSET_PORT_DIRECTIONS, ASSET_PORT_CONTRACT_KINDS,
  ASSET_PORT_CARDINALITY_PRESETS, ASSET_REQUIREMENT_KINDS, ASSET_REQUIREMENT_HOST_KINDS,
  ASSET_REQUIREMENT_PERMISSION_KINDS, ASSET_REQUIREMENT_SAFETY_STATUSES,
  ASSET_COMPOSITION_DEPENDENCY_KINDS, ASSET_PACK_SOURCE_KINDS, ASSET_PROVENANCE_SOURCE_KINDS,
  isAssetId, type AssetReference, type AssetDefinition, type AssetConfigurationField,
  type AssetPort, type AssetPortContract, type AssetPortCardinality, type AssetRequirement,
  type AssetCompositionDependency, type AssetSlotDefinition,
} from "../asset";
import {USER_LIBRARY_EFFECTIVE_SOURCE_KINDS, type UserLibraryEffectiveSourceKind} from "../user-library";
import {ASSET_AUTHORING_EFFECTIVE_SOURCE_KINDS, type AssetAuthoringEffectiveSourceKind} from "../asset-authoring";
import {copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";

export const HEADLESS_ASSET_METADATA_LIMIT = 32;
export const HEADLESS_ASSET_READ_OPERATIONS = Object.freeze(["assets.list", "assets.read"] as const);
export type HeadlessAssetReference = Pick<AssetReference, "kind" | "id" | "version">;
export type HeadlessAssetDefinitionReference = HeadlessAssetReference & {
  readonly kind: "asset-definition" | "asset-definition-version"; readonly version: string;
};
type Target = {readonly hostIncarnationId: HeadlessHostIncarnationId; readonly workspaceId: WorkspaceId};
export type HeadlessAssetMetadataRequest =
  | {readonly version: typeof HEADLESS_CONTRACT_VERSION; readonly operation: "assets.list";
      readonly input: Target & {readonly limit?: number; readonly cursor?: string; readonly searchText?: string}}
  | {readonly version: typeof HEADLESS_CONTRACT_VERSION; readonly operation: "assets.read";
      readonly input: Target & {readonly definitionRef: HeadlessAssetDefinitionReference}};
export interface HeadlessAssetSourceSummary {
  readonly sourceKind?: (typeof ASSET_PACK_SOURCE_KINDS)[number];
  readonly sourcePackId?: string;
  readonly sourcePackVersion?: string;
  readonly effectiveSourceKind?: UserLibraryEffectiveSourceKind;
  readonly customizationKind?: AssetAuthoringEffectiveSourceKind;
  readonly relationshipKind?: "link" | "copy" | "workspace-import";
  readonly baseDefinitionRef?: HeadlessAssetDefinitionReference;
  readonly provenanceKind?: (typeof ASSET_PROVENANCE_SOURCE_KINDS)[number];
}
export interface HeadlessAssetCard extends Pick<AssetDefinition, "assetType" | "assetFamily" | "displayName" | "lifecycleStatus"> {
  readonly definitionRef: HeadlessAssetDefinitionReference;
  readonly summary?: string;
  readonly source: HeadlessAssetSourceSummary;
}
export interface HeadlessAssetDefinitionSummary extends HeadlessAssetCard {
  readonly requirementRefs?: readonly HeadlessAssetReference[];
  readonly portRefs?: readonly HeadlessAssetReference[];
  readonly compositionRuleRefs?: readonly HeadlessAssetReference[];
  readonly configurationSchema?: {
    readonly schemaId?: string; readonly schemaVersion?: string; readonly strict?: boolean;
    readonly requiredFieldIds?: readonly string[];
    readonly fields: readonly Pick<AssetConfigurationField, "fieldId" | "valueKind" | "label" | "description" | "required">[];
  };
  readonly ports: readonly (Pick<AssetPort, "portId" | "direction" | "displayName" | "description"> & {
    readonly contract?: Pick<AssetPortContract, "contractId" | "contractKind" | "dataKind" | "assetType" | "assetFamily" | "resourceKind" | "runtimeCapabilityId" | "schemaRef">;
    readonly cardinality?: Pick<AssetPortCardinality, "preset" | "minConnections" | "maxConnections" | "allowMultiple" | "required">;
  })[];
  readonly requirements: readonly Pick<AssetRequirement, "requirementId" | "requirementKind" | "required" | "runtimeCapabilityId" | "hostKind" | "permissionKind" | "safetyStatus" | "ref" | "summary">[];
  readonly dependencies: readonly Pick<AssetCompositionDependency, "dependencyId" | "dependencyKind" | "required" | "ref" | "assetType" | "assetFamily" | "runtimeCapabilityId" | "description">[];
  readonly slots: readonly Pick<AssetSlotDefinition, "slotId" | "displayName" | "description" | "cardinality" | "acceptedAssetTypes" | "acceptedAssetFamilies" | "acceptedDefinitionRefs">[];
}
export interface HeadlessAssetInventory {
  readonly workspaceId: WorkspaceId; readonly assets: readonly HeadlessAssetCard[]; readonly nextCursor?: string;
  readonly availability: "workspace-effective"; readonly executionReadiness: "not-checked";
}
export interface HeadlessAssetRecord {
  readonly workspaceId: WorkspaceId; readonly asset: HeadlessAssetDefinitionSummary;
  readonly availability: "workspace-effective"; readonly executionReadiness: "not-checked";
  readonly detailScope: "planning-summary"; readonly configurationValues: "not-included";
}
const invalid = {ok: false, code: "headless.invalid-request"} as const;
const hasOwn = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);
function fail(): never {throw new Error("Invalid asset metadata.");}
function record(value: unknown, required: readonly string[], optional: readonly string[] = []) {
  const out = readStrictPassiveRecord(value, [...required, ...optional]);
  if (required.some(key => !hasOwn(out, key))) fail();
  return out;
}
function text(value: unknown, max = 2048): string {
  if (typeof value !== "string" || !value.trim() || value !== value.trim() || value.length > max ||
      /[\u0000-\u001f\u007f]|[a-z]:[\\/]|[a-z][a-z0-9+.-]*:\/\/|\\\\/i.test(value) || hasKnownPassiveCredential(value)) fail();
  return value;
}
function identity(value: unknown): string {const result = text(value, 200); if (!isAssetId(result)) fail(); return result;}
function assetVersion(value: unknown): string {const result = identity(value); if (result.length > 128) fail(); return result;}
function enumeration<T extends readonly string[]>(value: unknown, values: T): T[number] {
  if (typeof value !== "string" || !values.includes(value)) fail(); return value;
}
function boolean(value: unknown): boolean {if (typeof value !== "boolean") fail(); return value;}
function integer(value: unknown): number {if (!Number.isSafeInteger(value) || (value as number) < 0) fail(); return value as number;}
type Parser = (value: unknown) => unknown;
function optional(out: Record<string, unknown>, parsers: Record<string, Parser>) {
  for (const [key, parse] of Object.entries(parsers)) if (hasOwn(out, key)) out[key] = parse(out[key]);
  return out;
}
function array(value: unknown, parse: Parser, max = 128): unknown[] {
  if (!Array.isArray(value) || value.length > max) fail(); return value.map(item => parse(item));
}
function unique(rows: unknown[], key: string): unknown[] {
  const ids = rows.map(row => (row as Record<string, unknown>)[key]);
  if (new Set(ids).size !== ids.length) fail(); return rows;
}
export function readHeadlessAssetReference(value: unknown, definition = false): HeadlessAssetReference {
  const out = record(value, ["kind", "id"], ["version"]);
  enumeration(out.kind, ASSET_REFERENCE_KINDS); identity(out.id);
  if (hasOwn(out, "version")) assetVersion(out.version);
  if (definition && (!["asset-definition", "asset-definition-version"].includes(out.kind as string) || typeof out.version !== "string")) fail();
  return out as unknown as HeadlessAssetReference;
}
const definitionRef = (value: unknown) => readHeadlessAssetReference(value, true) as HeadlessAssetDefinitionReference;
export const isHeadlessAssetReadOperation = (value: unknown): value is HeadlessAssetMetadataRequest["operation"] =>
  HEADLESS_ASSET_READ_OPERATIONS.some(operation => operation === value);
export function readHeadlessAssetMetadataRequest(value: unknown, currentHost: HeadlessHostIncarnationId) {
  try {
    const outer = record(value, ["version", "operation", "input"]);
    if (outer.version !== HEADLESS_CONTRACT_VERSION || !isHeadlessAssetReadOperation(outer.operation)) return invalid;
    const input = record(outer.input, ["hostIncarnationId", "workspaceId", ...(outer.operation === "assets.read" ? ["definitionRef"] : [])],
      outer.operation === "assets.list" ? ["limit", "cursor", "searchText"] : []);
    if (!isHeadlessHostIncarnationId(currentHost) || !isHeadlessHostIncarnationId(input.hostIncarnationId) || !isWorkspaceId(input.workspaceId)) return invalid;
    if (input.hostIncarnationId !== currentHost) return {ok: false, code: "headless.host-changed"} as const;
    if (outer.operation === "assets.read") return {ok: true, request: {version: HEADLESS_CONTRACT_VERSION, operation: outer.operation,
      input: {hostIncarnationId: currentHost, workspaceId: input.workspaceId, definitionRef: definitionRef(input.definitionRef)}} satisfies HeadlessAssetMetadataRequest} as const;
    if (hasOwn(input, "limit") && (integer(input.limit) < 1 || (input.limit as number) > HEADLESS_ASSET_METADATA_LIMIT)) return invalid;
    if (hasOwn(input, "cursor")) text(input.cursor, 8192);
    if (hasOwn(input, "searchText")) text(input.searchText, 160);
    return {ok: true, request: {version: HEADLESS_CONTRACT_VERSION, operation: outer.operation,
      input: {...input, hostIncarnationId: currentHost, workspaceId: input.workspaceId}} as HeadlessAssetMetadataRequest} as const;
  } catch {return invalid;}
}
function source(value: unknown) {
  return optional(record(value, [], ["sourceKind", "sourcePackId", "sourcePackVersion", "effectiveSourceKind", "customizationKind", "relationshipKind", "baseDefinitionRef", "provenanceKind"]), {
    sourceKind: value => enumeration(value, ASSET_PACK_SOURCE_KINDS), sourcePackId: identity, sourcePackVersion: assetVersion,
    effectiveSourceKind: value => enumeration(value, USER_LIBRARY_EFFECTIVE_SOURCE_KINDS), customizationKind: value => enumeration(value, ASSET_AUTHORING_EFFECTIVE_SOURCE_KINDS),
    relationshipKind: value => enumeration(value, ["link", "copy", "workspace-import"] as const), baseDefinitionRef: definitionRef,
    provenanceKind: value => enumeration(value, ASSET_PROVENANCE_SOURCE_KINDS),
  });
}
function card(value: unknown, detail = false) {
  const out = record(value, ["definitionRef", "assetType", "assetFamily", "displayName", "lifecycleStatus", "source", ...(detail ? ["ports", "requirements", "dependencies", "slots"] : [])],
    ["summary", ...(detail ? ["configurationSchema", "requirementRefs", "portRefs", "compositionRuleRefs"] : [])]);
  out.definitionRef = definitionRef(out.definitionRef); enumeration(out.assetType, ASSET_TYPES); enumeration(out.assetFamily, ASSET_FAMILIES);
  enumeration(out.lifecycleStatus, ASSET_LIFECYCLE_STATUSES); text(out.displayName, 240); out.source = source(out.source);
  optional(out, {summary: text}); return out;
}
function schema(value: unknown) {
  const out = record(value, ["fields"], ["schemaId", "schemaVersion", "strict", "requiredFieldIds"]);
  out.fields = unique(array(out.fields, value => {
    const field = record(value, ["fieldId", "valueKind"], ["label", "description", "required"]);
    identity(field.fieldId); enumeration(field.valueKind, ASSET_CONFIGURATION_VALUE_KINDS);
    return optional(field, {label: text, description: text, required: boolean});
  }), "fieldId");
  optional(out, {schemaId: identity, schemaVersion: value => text(value, 128), strict: boolean, requiredFieldIds: value => array(value, identity)});
  if (Array.isArray(out.requiredFieldIds) && (new Set(out.requiredFieldIds).size !== out.requiredFieldIds.length || out.requiredFieldIds.some(id => !(out.fields as Record<string, unknown>[]).some(field => field.fieldId === id)))) fail();
  return out;
}
function port(value: unknown) {
  const out = record(value, ["portId", "direction"], ["displayName", "description", "contract", "cardinality"]);
  identity(out.portId); enumeration(out.direction, ASSET_PORT_DIRECTIONS);
  return optional(out, {displayName: text, description: text, contract: value => {
    const contract = record(value, ["contractKind"], ["contractId", "dataKind", "assetType", "assetFamily", "resourceKind", "runtimeCapabilityId", "schemaRef"]);
    enumeration(contract.contractKind, ASSET_PORT_CONTRACT_KINDS);
    return optional(contract, {contractId: identity, dataKind: text, assetType: value => enumeration(value, ASSET_TYPES), assetFamily: value => enumeration(value, ASSET_FAMILIES), resourceKind: text, runtimeCapabilityId: identity, schemaRef: readHeadlessAssetReference});
  }, cardinality: value => {
    const range = optional(record(value, [], ["preset", "minConnections", "maxConnections", "allowMultiple", "required"]), {
      preset: value => enumeration(value, ASSET_PORT_CARDINALITY_PRESETS), minConnections: integer, maxConnections: integer, allowMultiple: boolean, required: boolean});
    if (range.minConnections !== undefined && range.maxConnections !== undefined && (range.minConnections as number) > (range.maxConnections as number)) fail();
    return range;
  }});
}
function requirement(value: unknown) {
  const out = record(value, ["requirementKind", "required"], ["requirementId", "runtimeCapabilityId", "hostKind", "permissionKind", "safetyStatus", "ref", "summary"]);
  enumeration(out.requirementKind, ASSET_REQUIREMENT_KINDS); boolean(out.required);
  return optional(out, {requirementId: identity, runtimeCapabilityId: identity, hostKind: value => enumeration(value, ASSET_REQUIREMENT_HOST_KINDS),
    permissionKind: value => enumeration(value, ASSET_REQUIREMENT_PERMISSION_KINDS), safetyStatus: value => enumeration(value, ASSET_REQUIREMENT_SAFETY_STATUSES), ref: readHeadlessAssetReference, summary: text});
}
function dependency(value: unknown) {
  const out = record(value, ["dependencyKind", "required"], ["dependencyId", "ref", "assetType", "assetFamily", "runtimeCapabilityId", "description"]);
  enumeration(out.dependencyKind, ASSET_COMPOSITION_DEPENDENCY_KINDS); boolean(out.required);
  return optional(out, {dependencyId: identity, ref: readHeadlessAssetReference, assetType: value => enumeration(value, ASSET_TYPES),
    assetFamily: value => enumeration(value, ASSET_FAMILIES), runtimeCapabilityId: identity, description: text});
}
function slot(value: unknown) {
  const out = record(value, ["slotId", "displayName", "cardinality"], ["description", "acceptedAssetTypes", "acceptedAssetFamilies", "acceptedDefinitionRefs"]);
  identity(out.slotId); text(out.displayName);
  const range = record(out.cardinality, ["minItems", "maxItems"]); integer(range.minItems); integer(range.maxItems);
  if ((range.minItems as number) > (range.maxItems as number) || (range.maxItems as number) > 128) fail();
  out.cardinality = range;
  return optional(out, {description: text, acceptedAssetTypes: value => array(value, value => enumeration(value, ASSET_TYPES)),
    acceptedAssetFamilies: value => array(value, value => enumeration(value, ASSET_FAMILIES)), acceptedDefinitionRefs: value => array(value, readHeadlessAssetReference)});
}
export function readHeadlessAssetInventory(value: unknown, target: Extract<HeadlessAssetMetadataRequest, {operation: "assets.list"}>["input"]): HeadlessAssetInventory | undefined {
  try {
    // The existing query-bound cursor can exceed the generic text DTO limit.
    // Bound and detach it separately; asset data keeps the original copy cap.
    const raw = record(value, ["workspaceId", "assets", "availability", "executionReadiness"], ["nextCursor"]);
    const {nextCursor, ...body} = raw;
    const out = record(copyBoundedPassiveData(body), ["workspaceId", "assets", "availability", "executionReadiness"]);
    if (hasOwn(raw, "nextCursor")) out.nextCursor = text(nextCursor, 8192);
    if (out.workspaceId !== target.workspaceId || out.availability !== "workspace-effective" || out.executionReadiness !== "not-checked") return;
    out.assets = array(out.assets, value => card(value), target.limit ?? HEADLESS_ASSET_METADATA_LIMIT);
    const keys = (out.assets as HeadlessAssetCard[]).map(row => JSON.stringify([row.definitionRef.id, row.definitionRef.version]));
    if (new Set(keys).size !== keys.length) return;
    if (hasOwn(out, "nextCursor") && (text(out.nextCursor, 8192) === target.cursor || (out.assets as unknown[]).length !== (target.limit ?? HEADLESS_ASSET_METADATA_LIMIT))) return;
    return out as unknown as HeadlessAssetInventory;
  } catch {return;}
}
export function readHeadlessAssetRecord(value: unknown, target: Extract<HeadlessAssetMetadataRequest, {operation: "assets.read"}>["input"]): HeadlessAssetRecord | undefined {
  try {
    const out = record(copyBoundedPassiveData(value), ["workspaceId", "asset", "availability", "executionReadiness", "detailScope", "configurationValues"]);
    if (out.workspaceId !== target.workspaceId || out.availability !== "workspace-effective" || out.executionReadiness !== "not-checked" || out.detailScope !== "planning-summary" || out.configurationValues !== "not-included") return;
    const asset = card(out.asset, true);
    const actual = asset.definitionRef as HeadlessAssetDefinitionReference;
    if (actual.kind !== target.definitionRef.kind || actual.id !== target.definitionRef.id || actual.version !== target.definitionRef.version) return;
    optional(asset, {configurationSchema: schema, requirementRefs: value => array(value, readHeadlessAssetReference),
      portRefs: value => array(value, readHeadlessAssetReference), compositionRuleRefs: value => array(value, readHeadlessAssetReference)});
    asset.ports = unique(array(asset.ports, port), "portId"); asset.requirements = array(asset.requirements, requirement);
    asset.dependencies = array(asset.dependencies, dependency); asset.slots = unique(array(asset.slots, slot, 24), "slotId");
    out.asset = asset; return out as unknown as HeadlessAssetRecord;
  } catch {return;}
}
