import {copyBoundedPassiveData, readStrictPassiveRecord} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {isAssetCompositionPlanId, isAssetCompositionNodeId, isAssetCompositionRelationshipId,
  ASSET_COMPOSITION_NODE_ROLES, ASSET_COMPOSITION_RELATIONSHIP_KINDS,
  type AssetCompositionPlanId, type AssetCompositionNodeId, type AssetCompositionRelationshipId,
  type AssetCompositionNodeRole, type AssetCompositionRelationshipKind} from "../asset-composition";
import {isEffectiveAssetProjectionId, EFFECTIVE_ASSET_PROJECTION_STATUSES,
  type EffectiveAssetProjectionId, type EffectiveAssetProjectionStatus} from "../effective-asset-projections";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";
import {readHeadlessAssetReference, type HeadlessAssetReference} from "./headless-asset-metadata";
import {readHeadlessAssetPlanChangeRequest, headlessAssetPlanChangeTarget, readHeadlessSavedAssetPlanReference,
  type HeadlessAssetPlanChangeRequest, type HeadlessSavedAssetPlanReference} from "./headless-asset-plan-change";

export const HEADLESS_ASSET_PLAN_INPUT_OPERATIONS = Object.freeze(["assets.plan-inputs", "assets.prepare-plan-change"] as const);
export const HEADLESS_ASSET_PLAN_INPUT_LIMIT = 32;
export const HEADLESS_ASSET_PLAN_ROLES = ASSET_COMPOSITION_NODE_ROLES;
export const HEADLESS_ASSET_PLAN_RELATIONSHIP_KINDS = ASSET_COMPOSITION_RELATIONSHIP_KINDS;
export type HeadlessAssetPlanInputSelection =
  | {readonly kind: "plans" | "projections"; readonly limit?: number; readonly cursor?: string}
  | {readonly kind: "plan"; readonly planId: AssetCompositionPlanId};
export type HeadlessAssetPlanInputsRequest = {readonly version: typeof HEADLESS_CONTRACT_VERSION; readonly operation: "assets.plan-inputs";
  readonly input: {readonly hostIncarnationId: HeadlessHostIncarnationId; readonly workspaceId: WorkspaceId; readonly selection: HeadlessAssetPlanInputSelection}};
export type HeadlessAssetPlanPreparationRequest = {readonly version: typeof HEADLESS_CONTRACT_VERSION; readonly operation: "assets.prepare-plan-change";
  readonly input: HeadlessAssetPlanChangeRequest["input"]};
export type HeadlessAssetPlanningReadRequest = HeadlessAssetPlanInputsRequest | HeadlessAssetPlanPreparationRequest;
export interface HeadlessAssetPlanNode {
  readonly nodeId: AssetCompositionNodeId; readonly projectionId: EffectiveAssetProjectionId; readonly role: AssetCompositionNodeRole;
  readonly effectiveAssetReference?: HeadlessAssetReference;
}
export interface HeadlessAssetPlanEdge {
  readonly relationshipId: AssetCompositionRelationshipId; readonly sourceNodeId: AssetCompositionNodeId; readonly targetNodeId: AssetCompositionNodeId;
  readonly relationshipKind: AssetCompositionRelationshipKind;
}
export interface HeadlessAssetProjectionInput {
  readonly projectionId: EffectiveAssetProjectionId; readonly status: EffectiveAssetProjectionStatus;
  readonly effectiveAssetReference?: HeadlessAssetReference;
}
type ReadOnly = {readonly workspaceId: WorkspaceId; readonly effects: "none"; readonly executionReadiness: "not-checked"};
export type HeadlessAssetPlanInputs = ReadOnly & (
  | {readonly kind: "plans"; readonly plans: readonly HeadlessSavedAssetPlanReference[]; readonly nextCursor?: string}
  | {readonly kind: "projections"; readonly projections: readonly HeadlessAssetProjectionInput[]; readonly nextCursor?: string}
  | {readonly kind: "plan"; readonly plan: HeadlessSavedAssetPlanReference & {readonly nodes: readonly HeadlessAssetPlanNode[]; readonly relationships: readonly HeadlessAssetPlanEdge[]}});
export type HeadlessPreparedAssetPlanChange = ReadOnly & {
  readonly targetPlanId: AssetCompositionPlanId;
  readonly proposal: {readonly operation: "assets.change-plan"; readonly idempotencyKey: string;
    readonly change: HeadlessAssetPlanChangeRequest["input"]["change"]; readonly sourceFingerprint: string};
  readonly requiredScopes: readonly ["workspace:read", "asset:read", "asset:write"];
  readonly approval: "required";
};
const invalid = {ok: false, code: "headless.invalid-request"} as const;
function fail(): never {throw new Error("Asset plan input is unavailable.");}
function cursor(value: unknown): string {
  if (typeof value !== "string" || !value || value.length > 8192 || !/^[A-Za-z0-9_-]+$/.test(value)) fail(); return value;
}
function array<T>(value: unknown, maximum: number, parse: (item: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > maximum) fail(); return value.map(parse);
}
function unique<T>(rows: readonly T[], key: (row: T) => string) {if (new Set(rows.map(key)).size !== rows.length) fail(); return rows;}
function reference(row: Record<string, unknown>) {
  return row.effectiveAssetReference === undefined ? {} : {effectiveAssetReference: readHeadlessAssetReference(row.effectiveAssetReference)};
}
export function isHeadlessAssetPlanInputOperation(value: unknown): value is HeadlessAssetPlanningReadRequest["operation"] {
  return HEADLESS_ASSET_PLAN_INPUT_OPERATIONS.some(operation => operation === value);
}
export function readHeadlessAssetPlanningReadRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  try {
    const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["version", "operation", "input"]);
    if (row.version !== HEADLESS_CONTRACT_VERSION || !isHeadlessHostIncarnationId(host)) return invalid;
    if (row.operation === "assets.prepare-plan-change") {
      const parsed = readHeadlessAssetPlanChangeRequest({...row, operation: "assets.change-plan"}, host);
      return parsed.ok ? {ok: true, request: {...parsed.request, operation: "assets.prepare-plan-change"} satisfies HeadlessAssetPlanPreparationRequest} as const : parsed;
    }
    if (row.operation !== "assets.plan-inputs") return invalid;
    const input = readStrictPassiveRecord(row.input, ["hostIncarnationId", "workspaceId", "selection"]);
    if (!isHeadlessHostIncarnationId(input.hostIncarnationId) || !isWorkspaceId(input.workspaceId)) return invalid;
    if (input.hostIncarnationId !== host) return {ok: false, code: "headless.host-changed"} as const;
    const selected = readStrictPassiveRecord(input.selection, ["kind", "limit", "cursor", "planId"]);
    let selection: HeadlessAssetPlanInputSelection;
    if (selected.kind === "plan") {
      const exact = readStrictPassiveRecord(input.selection, ["kind", "planId"]); if (!isAssetCompositionPlanId(exact.planId)) return invalid;
      selection = {kind: "plan", planId: exact.planId};
    } else {
      const page = readStrictPassiveRecord(input.selection, ["kind", "limit", "cursor"]);
      if (page.kind !== "plans" && page.kind !== "projections") return invalid;
      if (page.limit !== undefined && (!Number.isSafeInteger(page.limit) || (page.limit as number) < 1 || (page.limit as number) > HEADLESS_ASSET_PLAN_INPUT_LIMIT)) return invalid;
      selection = {kind: page.kind, ...(page.limit === undefined ? {} : {limit: page.limit as number}), ...(page.cursor === undefined ? {} : {cursor: cursor(page.cursor)})};
    }
    return {ok: true, request: {version: HEADLESS_CONTRACT_VERSION, operation: "assets.plan-inputs",
      input: {hostIncarnationId: host, workspaceId: input.workspaceId, selection}} satisfies HeadlessAssetPlanInputsRequest} as const;
  } catch {return invalid;}
}
export function readHeadlessAssetPlanInputs(raw: unknown, request: HeadlessAssetPlanInputsRequest): HeadlessAssetPlanInputs {
  const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["workspaceId", "kind", "plans", "projections", "plan", "nextCursor", "effects", "executionReadiness"]);
  if (row.workspaceId !== request.input.workspaceId || row.kind !== request.input.selection.kind || row.effects !== "none" || row.executionReadiness !== "not-checked") fail();
  const base = {workspaceId: request.input.workspaceId, effects: "none" as const, executionReadiness: "not-checked" as const};
  if (row.kind === "plans") {
    readStrictPassiveRecord(row, ["workspaceId", "kind", "plans", "nextCursor", "effects", "executionReadiness"]);
    const plans = unique(array(row.plans, request.input.selection.kind === "plan" ? 0 : request.input.selection.limit ?? HEADLESS_ASSET_PLAN_INPUT_LIMIT,
      value => readHeadlessSavedAssetPlanReference(value)), value => value.planId);
    if (plans.some(plan => plan.workspaceId !== base.workspaceId)) fail();
    return {...base, kind: "plans", plans, ...(row.nextCursor === undefined ? {} : {nextCursor: cursor(row.nextCursor)})};
  }
  if (row.kind === "projections") {
    readStrictPassiveRecord(row, ["workspaceId", "kind", "projections", "nextCursor", "effects", "executionReadiness"]);
    const projections = unique(array(row.projections, request.input.selection.kind === "plan" ? 0 : request.input.selection.limit ?? HEADLESS_ASSET_PLAN_INPUT_LIMIT, value => {
      const item = readStrictPassiveRecord(value, ["projectionId", "status", "effectiveAssetReference"]);
      if (!isEffectiveAssetProjectionId(item.projectionId) || typeof item.status !== "string" || !(EFFECTIVE_ASSET_PROJECTION_STATUSES as readonly string[]).includes(item.status)) fail();
      return {projectionId: item.projectionId, status: item.status as EffectiveAssetProjectionStatus, ...reference(item)};
    }), value => value.projectionId);
    return {...base, kind: "projections", projections, ...(row.nextCursor === undefined ? {} : {nextCursor: cursor(row.nextCursor)})};
  }
  readStrictPassiveRecord(row, ["workspaceId", "kind", "plan", "effects", "executionReadiness"]);
  const detail = readStrictPassiveRecord(row.plan, ["workspaceId", "planId", "updatedAt", "planStatus", "executionReadiness", "nodes", "relationships"]);
  const {nodes: rawNodes, relationships: rawRelationships, ...saved} = detail;
  const plan = readHeadlessSavedAssetPlanReference(saved);
  if (request.input.selection.kind !== "plan" || plan.workspaceId !== base.workspaceId || plan.planId !== request.input.selection.planId) fail();
  const nodes = unique(array(rawNodes, 64, value => {
    const item = readStrictPassiveRecord(value, ["nodeId", "projectionId", "role", "effectiveAssetReference"]);
    if (!isAssetCompositionNodeId(item.nodeId) || !isEffectiveAssetProjectionId(item.projectionId) || typeof item.role !== "string" || !(ASSET_COMPOSITION_NODE_ROLES as readonly string[]).includes(item.role)) fail();
    return {nodeId: item.nodeId, projectionId: item.projectionId, role: item.role as AssetCompositionNodeRole, ...reference(item)};
  }), node => node.nodeId);
  const ids = new Set(nodes.map(node => node.nodeId));
  const relationships = unique(array(rawRelationships, 128, value => {
    const item = readStrictPassiveRecord(value, ["relationshipId", "sourceNodeId", "targetNodeId", "relationshipKind"]);
    if (!isAssetCompositionRelationshipId(item.relationshipId) || !isAssetCompositionNodeId(item.sourceNodeId) || !isAssetCompositionNodeId(item.targetNodeId) ||
        !ids.has(item.sourceNodeId) || !ids.has(item.targetNodeId) || item.sourceNodeId === item.targetNodeId || typeof item.relationshipKind !== "string" ||
        !(ASSET_COMPOSITION_RELATIONSHIP_KINDS as readonly string[]).includes(item.relationshipKind)) fail();
    return {relationshipId: item.relationshipId, sourceNodeId: item.sourceNodeId, targetNodeId: item.targetNodeId, relationshipKind: item.relationshipKind as AssetCompositionRelationshipKind};
  }), edge => edge.relationshipId);
  return {...base, kind: "plan", plan: {...plan, nodes, relationships}};
}
export function readHeadlessPreparedAssetPlanChange(raw: unknown, request: HeadlessAssetPlanPreparationRequest): HeadlessPreparedAssetPlanChange {
  const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["workspaceId", "targetPlanId", "proposal", "requiredScopes", "approval", "effects", "executionReadiness"]);
  const proposal = readStrictPassiveRecord(row.proposal, ["operation", "idempotencyKey", "change", "sourceFingerprint"]);
  // Reconstruct the original request explicitly; public proposal fields omit the envelope scope.
  const decoded = readHeadlessAssetPlanChangeRequest({version: HEADLESS_CONTRACT_VERSION, operation: proposal.operation,
    input: {hostIncarnationId: request.input.hostIncarnationId, workspaceId: request.input.workspaceId,
      idempotencyKey: proposal.idempotencyKey, change: proposal.change, sourceFingerprint: proposal.sourceFingerprint}}, request.input.hostIncarnationId);
  if (!decoded.ok || !decoded.request.input.sourceFingerprint || row.workspaceId !== request.input.workspaceId ||
      row.targetPlanId !== headlessAssetPlanChangeTarget(decoded.request) || proposal.idempotencyKey !== request.input.idempotencyKey ||
      JSON.stringify(decoded.request.input.change) !== JSON.stringify(request.input.change) ||
      (request.input.sourceFingerprint !== undefined && proposal.sourceFingerprint !== request.input.sourceFingerprint) ||
      row.approval !== "required" || row.effects !== "none" || row.executionReadiness !== "not-checked" ||
      JSON.stringify(row.requiredScopes) !== JSON.stringify(["workspace:read", "asset:read", "asset:write"])) fail();
  return {workspaceId: request.input.workspaceId, targetPlanId: headlessAssetPlanChangeTarget(decoded.request),
    proposal: {operation: "assets.change-plan", idempotencyKey: decoded.request.input.idempotencyKey,
      change: decoded.request.input.change, sourceFingerprint: decoded.request.input.sourceFingerprint},
    requiredScopes: ["workspace:read", "asset:read", "asset:write"], approval: "required", effects: "none", executionReadiness: "not-checked"};
}
