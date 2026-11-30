import {copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {ASSET_COMPOSITION_NODE_ROLES, ASSET_COMPOSITION_RELATIONSHIP_KINDS, isAssetCompositionPlanId,
  isAssetCompositionNodeId, isAssetCompositionRelationshipId, type AssetCompositionPlanId, type AssetCompositionNodeId,
  type AssetCompositionRelationshipId, type AssetCompositionNodeRole, type AssetCompositionRelationshipKind} from "../asset-composition";
import {isEffectiveAssetProjectionId, type EffectiveAssetProjectionId} from "../effective-asset-projections";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";

type Saved = {readonly planId: AssetCompositionPlanId};
export type HeadlessAssetPlanChange =
  | {readonly kind: "create"; readonly name: string; readonly description?: string}
  | (Saved & {readonly kind: "rename"; readonly name: string; readonly description?: string})
  | (Saved & {readonly kind: "select-projection"; readonly projectionId: EffectiveAssetProjectionId; readonly role?: AssetCompositionNodeRole; readonly label?: string})
  | (Saved & {readonly kind: "remove-projection"; readonly projectionId: EffectiveAssetProjectionId})
  | (Saved & {readonly kind: "set-role"; readonly nodeId: AssetCompositionNodeId; readonly role: AssetCompositionNodeRole})
  | (Saved & {readonly kind: "connect"; readonly sourceNodeId: AssetCompositionNodeId; readonly targetNodeId: AssetCompositionNodeId; readonly relationshipKind: AssetCompositionRelationshipKind})
  | (Saved & {readonly kind: "disconnect"; readonly relationshipId: AssetCompositionRelationshipId})
  | (Saved & {readonly kind: "validate"});
/** Private intent data. Parsing supplies no plan approval or write authority. */
export type HeadlessAssetPlanChangeRequest = {readonly version: typeof HEADLESS_CONTRACT_VERSION; readonly operation: "assets.change-plan";
  readonly input: {readonly hostIncarnationId: HeadlessHostIncarnationId; readonly workspaceId: WorkspaceId;
    readonly idempotencyKey: string; readonly change: HeadlessAssetPlanChange}};

const invalid = {ok: false, code: "headless.invalid-request"} as const;
function fail(): never {throw new Error("Asset plan intent is invalid.");}
function label(value: unknown, maximum: number, multiline = false): string {
  if (typeof value !== "string" || !value || value !== value.trim() || value.length > maximum || hasKnownPassiveCredential(value)
      || (multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(value)
      || /[a-z]:[\\/]|[a-z][a-z0-9+.-]*:\/\/|\\\\/i.test(value)) fail();
  return value;
}
function role(value: unknown): AssetCompositionNodeRole {
  if (typeof value !== "string" || !(ASSET_COMPOSITION_NODE_ROLES as readonly string[]).includes(value)) fail();
  return value as AssetCompositionNodeRole;
}
function projection(value: unknown): EffectiveAssetProjectionId {if (!isEffectiveAssetProjectionId(value)) fail(); return value;}
function node(value: unknown): AssetCompositionNodeId {if (!isAssetCompositionNodeId(value)) fail(); return value;}
function change(value: unknown): HeadlessAssetPlanChange {
  const selector = readStrictPassiveRecord(value, ["kind", "planId", "name", "description", "projectionId", "label", "role", "nodeId", "sourceNodeId", "targetNodeId", "relationshipKind", "relationshipId"]);
  const fields: Record<string, readonly string[]> = {create: ["kind", "name", "description"], rename: ["kind", "planId", "name", "description"],
    "select-projection": ["kind", "planId", "projectionId", "role", "label"], "remove-projection": ["kind", "planId", "projectionId"],
    "set-role": ["kind", "planId", "nodeId", "role"], connect: ["kind", "planId", "sourceNodeId", "targetNodeId", "relationshipKind"],
    disconnect: ["kind", "planId", "relationshipId"], validate: ["kind", "planId"]};
  if (typeof selector.kind !== "string" || !Object.prototype.hasOwnProperty.call(fields, selector.kind)) fail();
  const row = readStrictPassiveRecord(value, fields[selector.kind]!);
  if (row.kind === "create") return {kind: "create", name: label(row.name, 120), ...(row.description === undefined ? {} : {description: label(row.description, 1000, true)})};
  if (!isAssetCompositionPlanId(row.planId)) fail(); const planId = row.planId;
  switch (row.kind) {
    case "rename": return {kind: "rename", planId, name: label(row.name, 120), ...(row.description === undefined ? {} : {description: label(row.description, 1000, true)})};
    case "select-projection": return {kind: "select-projection", planId, projectionId: projection(row.projectionId),
      ...(row.role === undefined ? {} : {role: role(row.role)}), ...(row.label === undefined ? {} : {label: label(row.label, 120)})};
    case "remove-projection": return {kind: "remove-projection", planId, projectionId: projection(row.projectionId)};
    case "set-role": return {kind: "set-role", planId, nodeId: node(row.nodeId), role: role(row.role)};
    case "connect": {
      if (typeof row.relationshipKind !== "string" || !(ASSET_COMPOSITION_RELATIONSHIP_KINDS as readonly string[]).includes(row.relationshipKind)) fail();
      const sourceNodeId = node(row.sourceNodeId), targetNodeId = node(row.targetNodeId); if (sourceNodeId === targetNodeId) fail();
      return {kind: "connect", planId, sourceNodeId, targetNodeId, relationshipKind: row.relationshipKind as AssetCompositionRelationshipKind};
    }
    case "disconnect": if (!isAssetCompositionRelationshipId(row.relationshipId)) fail(); return {kind: "disconnect", planId, relationshipId: row.relationshipId};
    case "validate": return {kind: "validate", planId};
    default: return fail();
  }
}
export function readHeadlessAssetPlanChangeRequest(value: unknown, host: HeadlessHostIncarnationId) {
  try {
    const row = readStrictPassiveRecord(copyBoundedPassiveData(value), ["version", "operation", "input"]);
    if (!isHeadlessHostIncarnationId(host) || row.operation !== "assets.change-plan") return invalid;
    if (row.version !== HEADLESS_CONTRACT_VERSION) return {ok: false, code: "headless.unsupported-version"} as const;
    const input = readStrictPassiveRecord(row.input, ["hostIncarnationId", "workspaceId", "idempotencyKey", "change"]);
    if (!isHeadlessHostIncarnationId(input.hostIncarnationId) || !isWorkspaceId(input.workspaceId) || !isHeadlessHostIncarnationId(input.idempotencyKey)) return invalid;
    if (input.hostIncarnationId !== host) return {ok: false, code: "headless.host-changed"} as const;
    const request: HeadlessAssetPlanChangeRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "assets.change-plan", input: {
      hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId, idempotencyKey: input.idempotencyKey, change: change(input.change)}};
    return {ok: true, request} as const;
  } catch {return invalid;}
}
export function headlessAssetPlanChangeTarget(request: HeadlessAssetPlanChangeRequest): AssetCompositionPlanId {
  return request.input.change.kind === "create" ? `plan.headless-${request.input.idempotencyKey}` as AssetCompositionPlanId : request.input.change.planId;
}
