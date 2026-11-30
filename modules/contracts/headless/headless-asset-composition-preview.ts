import {ASSET_BINDING_KINDS, ASSET_VALIDATION_ISSUE_CATEGORIES, ASSET_VALIDATION_ISSUE_SEVERITIES,
  type AssetBindingKind, type AssetConfigurationValues, type AssetValidationIssueCategory, type AssetValidationIssueSeverity} from "../asset";
import {ASSET_COMPOSITION_PLAN_STATUSES, ASSET_COMPOSITION_NODE_STATUSES, ASSET_COMPOSITION_DIAGNOSTIC_CODES, isAssetCompositionPlanId, type AssetCompositionPlanId} from "../asset-composition";
import {isSystemBuilderProfile, SYSTEM_BUILDER_MODEL_BINDING_FIELD_ID, type SystemBuilderProfile} from "../system-builder";
import {copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {readHeadlessAssetReference, type HeadlessAssetReference, type HeadlessAssetDefinitionReference} from "./headless-asset-metadata";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";

export const HEADLESS_ASSET_PREVIEW_NODE_LIMIT = 64;
export const HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION = "assets.preview-composition" as const;
export const HEADLESS_ASSET_PREVIEW_EDGE_LIMIT = 128;
export const HEADLESS_ASSET_PREVIEW_STATUSES = [...ASSET_COMPOSITION_PLAN_STATUSES, "valid-with-warnings", "unknown"] as const;
const nodeStatuses = [...ASSET_COMPOSITION_NODE_STATUSES, "selected", "missing-definition"] as const;
const issueCodes = [...ASSET_COMPOSITION_DIAGNOSTIC_CODES, ...ASSET_VALIDATION_ISSUE_CATEGORIES.map(category => "asset-preview-" + category),
  "asset-definition-not-released", "asset-composition-empty"];
const readiness = ["draft-not-yet-validated", "planning-empty", ...HEADLESS_ASSET_PREVIEW_STATUSES.map(status => "planning-" + status)];
export interface HeadlessAssetCandidateNode {
  readonly nodeId: string;
  readonly definitionRef: HeadlessAssetDefinitionReference & {readonly kind: "asset-definition-version"};
  readonly configuration?: AssetConfigurationValues;
}
export interface HeadlessAssetCandidate {
  readonly profile: SystemBuilderProfile;
  readonly nodes: readonly HeadlessAssetCandidateNode[];
  readonly roots: readonly string[];
  readonly placements: readonly {readonly parentNodeId: string; readonly childNodeId: string; readonly slotId: string; readonly order: number}[];
  readonly bindings: readonly {readonly bindingId: string; readonly bindingKind: AssetBindingKind; readonly sourceNodeId: string;
    readonly targetNodeId: string; readonly sourcePortId?: string; readonly targetPortId?: string}[];
  readonly layoutPresetRef?: HeadlessAssetDefinitionReference & {readonly kind: "asset-definition-version"};
  readonly substitutions?: readonly {readonly nodeId: string; readonly definitionRef: HeadlessAssetCandidateNode["definitionRef"]}[];
}
export type HeadlessAssetPreviewSelection = {readonly kind: "candidate"; readonly candidate: HeadlessAssetCandidate}
  | {readonly kind: "saved-plan"; readonly planId: AssetCompositionPlanId};
export type HeadlessAssetCompositionPreviewRequest = {readonly version: typeof HEADLESS_CONTRACT_VERSION;
  readonly operation: "assets.preview-composition"; readonly input: {readonly hostIncarnationId: HeadlessHostIncarnationId;
    readonly workspaceId: WorkspaceId; readonly selection: HeadlessAssetPreviewSelection}};
/** Denial-only scope addition; this never grants Model metadata authority. */
export function headlessAssetPreviewNeedsModelRead(selection: HeadlessAssetPreviewSelection): boolean {
  return selection.kind === "candidate" && (selection.candidate.nodes.some(node =>
    node.definitionRef.id === "conversation.message-composer" || node.configuration?.[SYSTEM_BUILDER_MODEL_BINDING_FIELD_ID] !== undefined)
    || selection.candidate.substitutions?.some(replacement => replacement.definitionRef.id === "conversation.message-composer") === true);
}
export interface HeadlessAssetPreviewIssue {
  readonly severity: AssetValidationIssueSeverity; readonly category: AssetValidationIssueCategory;
  readonly code: string; readonly nodeId?: string; readonly fieldId?: string;
}
export interface HeadlessAssetCompositionPreview {
  readonly workspaceId: WorkspaceId; readonly kind: HeadlessAssetPreviewSelection["kind"];
  readonly planningStatus: (typeof HEADLESS_ASSET_PREVIEW_STATUSES)[number];
  readonly planningReadiness: string;
  readonly nodes: readonly {readonly nodeId: string; readonly assetRef?: HeadlessAssetReference; readonly status: string}[];
  readonly issues: readonly HeadlessAssetPreviewIssue[];
  readonly substitutions: readonly {readonly nodeId: string; readonly definitionRef: HeadlessAssetCandidateNode["definitionRef"];
    readonly planningStatus: HeadlessAssetCompositionPreview["planningStatus"]; readonly issueCodes: readonly string[]}[];
  readonly sourcePlan?: {readonly planId: AssetCompositionPlanId; readonly updatedAt: string; readonly status: (typeof ASSET_COMPOSITION_PLAN_STATUSES)[number]};
  readonly executionReadiness: "not-checked"; readonly effects: "none";
}
function invalid(): never {throw new Error("Asset preview data is invalid.");}
export function headlessAssetPreviewId(value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:@-]{0,159}$/.test(value) || value.includes("..") ||
      /^[a-z]:/i.test(value) || hasKnownPassiveCredential(value)) invalid();
  return value;
}
function list<T>(value: unknown, max: number, parse: (value: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > max) invalid();
  return value.map(parse);
}
function unique(values: readonly string[]) {if (new Set(values).size !== values.length) invalid();}
function exactDefinition(value: unknown): HeadlessAssetCandidateNode["definitionRef"] {
  const ref = readHeadlessAssetReference(value, true);
  if (ref.kind !== "asset-definition-version" || !ref.version) invalid();
  return ref as HeadlessAssetCandidateNode["definitionRef"];
}
function sameReference(left: HeadlessAssetReference | undefined, right: HeadlessAssetReference) {
  return left?.kind === right.kind && left.id === right.id && left.version === right.version;
}
function configuration(value: unknown): AssetConfigurationValues {
  const walk = (item: unknown, key?: string): void => {
    if (key && /secret|password|passwd|credential|authorization|cookie|private[-_.]?key|api[-_.]?key/i.test(key)) invalid();
    if (key && /token/i.test(key) && !["maxTokens", "maxNewTokens", "minTokens", "minNewTokens"].includes(key)) invalid();
    if (typeof item === "string" && (hasKnownPassiveCredential(item) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(item) ||
        /(?:[a-z][a-z0-9+.-]*:\/\/|[a-z]:[\\/]|\\\\|(?:^|\s)(?:~?[\\/]|\.\.?[\\/]))/i.test(item))) invalid();
    if (item && typeof item === "object") for (const [name, child] of Object.entries(item)) walk(child, name);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  walk(value); return value as AssetConfigurationValues;
}
function candidate(value: unknown): HeadlessAssetCandidate {
  const row = readStrictPassiveRecord(value, ["profile", "nodes", "roots", "placements", "bindings", "layoutPresetRef", "substitutions"]);
  if (!isSystemBuilderProfile(row.profile)) invalid();
  const nodes = list(row.nodes, HEADLESS_ASSET_PREVIEW_NODE_LIMIT, value => {
    const node = readStrictPassiveRecord(value, ["nodeId", "definitionRef", "configuration"]);
    return {nodeId: headlessAssetPreviewId(node.nodeId), definitionRef: exactDefinition(node.definitionRef),
      ...(node.configuration === undefined ? {} : {configuration: configuration(node.configuration)})};
  });
  unique(nodes.map(node => node.nodeId));
  const versions = new Map<string, string>();
  for (const node of nodes) {
    const prior = versions.get(node.definitionRef.id);
    // The original revision validator indexes definitions by definition ID.
    // Refuse ambiguous mixed versions rather than silently validating one.
    if (prior && prior !== node.definitionRef.version) invalid();
    versions.set(node.definitionRef.id, node.definitionRef.version);
  }
  const roots = list(row.roots, HEADLESS_ASSET_PREVIEW_NODE_LIMIT, headlessAssetPreviewId); unique(roots);
  const placements = list(row.placements, HEADLESS_ASSET_PREVIEW_EDGE_LIMIT, value => {
    const edge = readStrictPassiveRecord(value, ["parentNodeId", "childNodeId", "slotId", "order"]);
    if (!Number.isSafeInteger(edge.order) || (edge.order as number) < 0 || (edge.order as number) > HEADLESS_ASSET_PREVIEW_NODE_LIMIT) invalid();
    return {parentNodeId: headlessAssetPreviewId(edge.parentNodeId), childNodeId: headlessAssetPreviewId(edge.childNodeId),
      slotId: headlessAssetPreviewId(edge.slotId), order: edge.order as number};
  });
  const bindings = list(row.bindings, HEADLESS_ASSET_PREVIEW_EDGE_LIMIT, value => {
    const edge = readStrictPassiveRecord(value, ["bindingId", "bindingKind", "sourceNodeId", "targetNodeId", "sourcePortId", "targetPortId"]);
    if (!ASSET_BINDING_KINDS.includes(edge.bindingKind as AssetBindingKind)) invalid();
    return {bindingId: headlessAssetPreviewId(edge.bindingId), bindingKind: edge.bindingKind as AssetBindingKind,
      sourceNodeId: headlessAssetPreviewId(edge.sourceNodeId), targetNodeId: headlessAssetPreviewId(edge.targetNodeId),
      ...(edge.sourcePortId === undefined ? {} : {sourcePortId: headlessAssetPreviewId(edge.sourcePortId)}),
      ...(edge.targetPortId === undefined ? {} : {targetPortId: headlessAssetPreviewId(edge.targetPortId)})};
  });
  unique(bindings.map(edge => edge.bindingId));
  const substitutions = row.substitutions === undefined ? undefined : list(row.substitutions, 4, value => {
    const alternative = readStrictPassiveRecord(value, ["nodeId", "definitionRef"]), nodeId = headlessAssetPreviewId(alternative.nodeId);
    if (!nodes.some(node => node.nodeId === nodeId)) invalid();
    return {nodeId, definitionRef: exactDefinition(alternative.definitionRef)};
  });
  return {profile: row.profile, nodes, roots, placements, bindings,
    ...(row.layoutPresetRef === undefined ? {} : {layoutPresetRef: exactDefinition(row.layoutPresetRef)}),
    ...(substitutions === undefined ? {} : {substitutions})};
}
export function readHeadlessAssetCompositionPreviewRequest(value: unknown, currentHost: HeadlessHostIncarnationId) {
  try {
    if (!isHeadlessHostIncarnationId(currentHost)) invalid();
    const row = readStrictPassiveRecord(copyBoundedPassiveData(value), ["version", "operation", "input"]);
    if (row.version !== HEADLESS_CONTRACT_VERSION || row.operation !== "assets.preview-composition") invalid();
    const input = readStrictPassiveRecord(row.input, ["hostIncarnationId", "workspaceId", "selection"]);
    if (!isHeadlessHostIncarnationId(input.hostIncarnationId) || !isWorkspaceId(input.workspaceId)) invalid();
    if (input.hostIncarnationId !== currentHost) return {ok: false, code: "headless.host-changed"} as const;
    const selection = readStrictPassiveRecord(input.selection, ["kind", "candidate", "planId"]);
    let selected: HeadlessAssetPreviewSelection;
    if (selection.kind === "candidate" && selection.planId === undefined) selected = {kind: "candidate", candidate: candidate(selection.candidate)};
    else if (selection.kind === "saved-plan" && selection.candidate === undefined && isAssetCompositionPlanId(selection.planId))
      selected = {kind: "saved-plan", planId: selection.planId};
    else invalid();
    return {ok: true, request: {version: HEADLESS_CONTRACT_VERSION, operation: "assets.preview-composition",
      input: {hostIncarnationId: currentHost, workspaceId: input.workspaceId, selection: selected}} as HeadlessAssetCompositionPreviewRequest} as const;
  } catch {return {ok: false, code: "headless.invalid-request"} as const;}
}
export function readHeadlessAssetCompositionPreview(value: unknown, request: HeadlessAssetCompositionPreviewRequest): HeadlessAssetCompositionPreview | undefined {
  try {
    const row = readStrictPassiveRecord(copyBoundedPassiveData(value), ["workspaceId", "kind", "planningStatus", "planningReadiness", "nodes", "issues", "substitutions", "sourcePlan", "executionReadiness", "effects"]);
    const status = (value: unknown) => HEADLESS_ASSET_PREVIEW_STATUSES.includes(value as never) ? value as HeadlessAssetCompositionPreview["planningStatus"] : invalid();
    if (row.workspaceId !== request.input.workspaceId || row.kind !== request.input.selection.kind || row.executionReadiness !== "not-checked" || row.effects !== "none" ||
        !readiness.includes(row.planningReadiness as string)) invalid();
    const nodes = list(row.nodes, HEADLESS_ASSET_PREVIEW_NODE_LIMIT, value => {
      const node = readStrictPassiveRecord(value, ["nodeId", "assetRef", "status"]);
      if (!nodeStatuses.includes(node.status as never)) invalid();
      return {nodeId: headlessAssetPreviewId(node.nodeId), ...(node.assetRef === undefined ? {} : {assetRef: readHeadlessAssetReference(node.assetRef)}),
        status: headlessAssetPreviewId(node.status)};
    }); unique(nodes.map(node => node.nodeId));
    const issues = list(row.issues, 201, value => {
      const issue = readStrictPassiveRecord(value, ["severity", "category", "code", "nodeId", "fieldId"]);
      if (!ASSET_VALIDATION_ISSUE_SEVERITIES.includes(issue.severity as never) || !ASSET_VALIDATION_ISSUE_CATEGORIES.includes(issue.category as never) || !issueCodes.includes(issue.code as string)) invalid();
      return {severity: issue.severity as AssetValidationIssueSeverity, category: issue.category as AssetValidationIssueCategory, code: headlessAssetPreviewId(issue.code),
        ...(issue.nodeId === undefined ? {} : {nodeId: headlessAssetPreviewId(issue.nodeId)}), ...(issue.fieldId === undefined ? {} : {fieldId: headlessAssetPreviewId(issue.fieldId)})};
    });
    const substitutions = list(row.substitutions, 4, value => {
      const alternative = readStrictPassiveRecord(value, ["nodeId", "definitionRef", "planningStatus", "issueCodes"]);
      const codes = list(alternative.issueCodes, 16, code => typeof code === "string" && issueCodes.includes(code) ? code : invalid()); unique(codes);
      const planningStatus = status(alternative.planningStatus);
      if (!["valid", "valid-with-warnings"].includes(planningStatus) && !codes.length) invalid();
      return {nodeId: headlessAssetPreviewId(alternative.nodeId), definitionRef: exactDefinition(alternative.definitionRef), planningStatus, issueCodes: codes};
    });
    let sourcePlan: HeadlessAssetCompositionPreview["sourcePlan"];
    const planningStatus = status(row.planningStatus);
    const expectedReadiness = planningStatus === "draft" ? "draft-not-yet-validated" : row.kind === "saved-plan" && !nodes.length ? "planning-empty" : "planning-" + planningStatus;
    if (row.planningReadiness !== expectedReadiness || ["valid", "valid-with-warnings"].includes(planningStatus) && issues.some(issue => issue.severity === "error")) invalid();
    if (row.sourcePlan !== undefined) {
      const plan = readStrictPassiveRecord(row.sourcePlan, ["planId", "updatedAt", "status"]);
      if (request.input.selection.kind !== "saved-plan" || plan.planId !== request.input.selection.planId || typeof plan.updatedAt !== "string" ||
          !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(plan.updatedAt) || !ASSET_COMPOSITION_PLAN_STATUSES.includes(plan.status as never)) invalid();
      sourcePlan = {planId: request.input.selection.planId, updatedAt: plan.updatedAt, status: plan.status as NonNullable<typeof sourcePlan>["status"]};
    }
    if (request.input.selection.kind === "candidate") {
      const expected = request.input.selection.candidate;
      if (nodes.length !== expected.nodes.length || nodes.some((node, index) => node.nodeId !== expected.nodes[index]!.nodeId ||
          !sameReference(node.assetRef, expected.nodes[index]!.definitionRef)) || substitutions.length !== (expected.substitutions?.length ?? 0) ||
          substitutions.some((node, index) => node.nodeId !== expected.substitutions![index]!.nodeId ||
            !sameReference(node.definitionRef, expected.substitutions![index]!.definitionRef))) invalid();
    } else if (!sourcePlan || substitutions.length) invalid();
    if (sourcePlan?.status === "archived" && planningStatus !== "archived") invalid();
    return {workspaceId: request.input.workspaceId, kind: request.input.selection.kind, planningStatus, planningReadiness: row.planningReadiness as string, nodes, issues, substitutions,
      ...(sourcePlan ? {sourcePlan} : {}), executionReadiness: "not-checked", effects: "none"};
  } catch {return undefined;}
}
