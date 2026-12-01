import {readHeadlessAssetDraftTransitionRequest, headlessAssetDraftTransitionTarget, type HeadlessAssetDraftTransitionRequest} from "./headless-asset-draft-transition";
import {copyBoundedPassiveData, readStrictPassiveRecord, hasKnownPassiveCredential} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {ASSET_STUDIO_ASSET_DRAFT_STATUSES} from "../asset-studio";
import {ASSET_DERIVED_CUSTOMIZATION_STATUSES} from "../asset-authoring";
import {normalizeAssetImplementationReleaseId, type AssetImplementationReleaseId} from "../asset-implementation";
import type {AssetReference} from "../asset";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";
import {readHeadlessAssetReference} from "./headless-asset-metadata";
import {headlessAssetDraftChangeTarget, readHeadlessAssetDraftChangeRequest, readHeadlessAssetDraftTarget,
  type HeadlessAssetDraftChangeRequest} from "./headless-asset-draft-change";

export const HEADLESS_ASSET_DRAFT_INPUT_OPERATIONS = Object.freeze(["assets.draft-inputs", "assets.prepare-draft-change", "assets.prepare-draft-transition"] as const);
export const HEADLESS_ASSET_DRAFT_INPUT_LIMIT = 32;
type DraftTarget = ReturnType<typeof headlessAssetDraftChangeTarget>;
export type HeadlessAssetDraftInputSelection =
  | {readonly kind: "studio-drafts" | "derived-drafts" | "bases"; readonly limit?: number; readonly cursor?: string}
  | {readonly kind: "studio-draft"; readonly draftId: Extract<DraftTarget, {kind: "studio"}>["draftId"]}
  | {readonly kind: "derived-draft"; readonly customizationId: Extract<DraftTarget, {kind: "derived"}>["customizationId"]};
export type HeadlessAssetDraftInputsRequest = {readonly version: typeof HEADLESS_CONTRACT_VERSION; readonly operation: "assets.draft-inputs";
  readonly input: {readonly hostIncarnationId: HeadlessHostIncarnationId; readonly workspaceId: WorkspaceId; readonly selection: HeadlessAssetDraftInputSelection}};
export type HeadlessAssetDraftPreparationRequest = {readonly version: typeof HEADLESS_CONTRACT_VERSION; readonly operation: "assets.prepare-draft-change";
  readonly input: HeadlessAssetDraftChangeRequest["input"]};
export type HeadlessAssetDraftTransitionPreparationRequest = {readonly version: typeof HEADLESS_CONTRACT_VERSION; readonly operation: "assets.prepare-draft-transition";
  readonly input: HeadlessAssetDraftTransitionRequest["input"]};
export type HeadlessAssetDraftReadRequest = HeadlessAssetDraftInputsRequest | HeadlessAssetDraftPreparationRequest | HeadlessAssetDraftTransitionPreparationRequest;
export type HeadlessAssetDraftSummary = DraftTarget & {
  readonly workspaceId: WorkspaceId; readonly definitionRef: AssetReference; readonly revision: number; readonly updatedAt: string;
  readonly draftStatus: (typeof ASSET_STUDIO_ASSET_DRAFT_STATUSES)[number] | (typeof ASSET_DERIVED_CUSTOMIZATION_STATUSES)[number];
  readonly authorship?: "human-authored" | "ai-generated" | "mixed";
};
export interface HeadlessAssetDraftBase {
  readonly definitionRef: AssetReference; readonly implementationReleaseId: AssetImplementationReleaseId;
}
type ReadOnly = {readonly workspaceId: WorkspaceId; readonly effects: "none"; readonly executionReadiness: "not-checked"};
export type HeadlessAssetDraftInputs = ReadOnly & (
  | {readonly kind: "studio-drafts" | "derived-drafts"; readonly drafts: readonly HeadlessAssetDraftSummary[]; readonly nextCursor?: string}
  | {readonly kind: "bases"; readonly bases: readonly HeadlessAssetDraftBase[]; readonly nextCursor?: string}
  | {readonly kind: "studio-draft" | "derived-draft"; readonly draft: HeadlessAssetDraftSummary});
export type HeadlessPreparedAssetDraftChange = ReadOnly & {
  readonly target: DraftTarget;
  readonly proposal: {readonly operation: "assets.change-draft"; readonly idempotencyKey: string;
    readonly change: HeadlessAssetDraftChangeRequest["input"]["change"]; readonly sourceFingerprint: string};
  readonly requiredScopes: readonly ["workspace:read", "asset:read", "asset:write"]; readonly approval: "required";
};
export type HeadlessPreparedAssetDraftTransition = ReadOnly & {
  readonly target: DraftTarget;
  readonly proposal: {readonly operation: "assets.transition-draft"; readonly idempotencyKey: string;
    readonly change: HeadlessAssetDraftTransitionRequest["input"]["change"]; readonly sourceFingerprint: string};
  readonly requiredScopes: readonly ["workspace:read", "asset:read", "asset:write"]; readonly approval: "required";
  readonly reviewValidation: "not-checked";
};
const invalid = {ok: false, code: "headless.invalid-request"} as const;
function fail(): never {throw new Error("Asset draft inputs are unavailable.");}
function cursor(value: unknown): string {
  if (typeof value !== "string" || !value || value.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(value)) fail(); return value;
}
function exact(value: unknown): AssetReference {
  const reference = readHeadlessAssetReference(value, true);
  if (reference.kind !== "asset-definition-version") fail(); return reference as AssetReference;
}
function draft(value: unknown): HeadlessAssetDraftSummary {
  const row = readStrictPassiveRecord(value, ["workspaceId", "kind", "draftId", "customizationId", "definitionRef", "revision", "updatedAt", "draftStatus", "authorship"]);
  const {workspaceId, definitionRef, revision, updatedAt, draftStatus, authorship, ...selected} = row, target = readHeadlessAssetDraftTarget(selected);
  if (!isWorkspaceId(workspaceId) || !Number.isSafeInteger(revision) || (revision as number) < 1 || typeof updatedAt !== "string" ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(updatedAt) || !Number.isFinite(Date.parse(updatedAt)) || new Date(updatedAt).toISOString() !== updatedAt ||
      typeof draftStatus !== "string" || !(target.kind === "studio" ? ASSET_STUDIO_ASSET_DRAFT_STATUSES : ASSET_DERIVED_CUSTOMIZATION_STATUSES).some(status => status === draftStatus) ||
      authorship !== undefined && !["human-authored", "ai-generated", "mixed"].includes(authorship as string)) fail();
  return {...target, workspaceId: workspaceId as WorkspaceId, definitionRef: exact(definitionRef), revision: revision as number, updatedAt: updatedAt as string,
    draftStatus: draftStatus as HeadlessAssetDraftSummary["draftStatus"], ...(authorship === undefined ? {} : {authorship: authorship as HeadlessAssetDraftSummary["authorship"]})};
}
function base(value: unknown): HeadlessAssetDraftBase {
  const row = readStrictPassiveRecord(value, ["definitionRef", "implementationReleaseId"]);
  if (typeof row.implementationReleaseId !== "string" || row.implementationReleaseId !== row.implementationReleaseId.trim() || hasKnownPassiveCredential(row.implementationReleaseId)) fail();
  return {definitionRef: exact(row.definitionRef), implementationReleaseId: normalizeAssetImplementationReleaseId(row.implementationReleaseId)};
}
export function isHeadlessAssetDraftInputOperation(value: unknown): value is HeadlessAssetDraftReadRequest["operation"] {
  return HEADLESS_ASSET_DRAFT_INPUT_OPERATIONS.some(operation => operation === value);
}
export function readHeadlessAssetDraftReadRequest(value: unknown, host: HeadlessHostIncarnationId) {
  try {
    const row = readStrictPassiveRecord(copyBoundedPassiveData(value), ["version", "operation", "input"]);
    if (!isHeadlessHostIncarnationId(host) || row.version !== HEADLESS_CONTRACT_VERSION) return invalid;
    if (row.operation === "assets.prepare-draft-transition") {
      const parsed = readHeadlessAssetDraftTransitionRequest({...row, operation: "assets.transition-draft"}, host);
      return parsed.ok ? {ok: true, request: {...parsed.request, operation: "assets.prepare-draft-transition"} satisfies HeadlessAssetDraftTransitionPreparationRequest} as const : parsed;
    }
    if (row.operation === "assets.prepare-draft-change") {
      const parsed = readHeadlessAssetDraftChangeRequest({...row, operation: "assets.change-draft"}, host);
      return parsed.ok ? {ok: true, request: {...parsed.request, operation: "assets.prepare-draft-change"} satisfies HeadlessAssetDraftPreparationRequest} as const : parsed;
    }
    if (row.operation !== "assets.draft-inputs") return invalid;
    const input = readStrictPassiveRecord(row.input, ["hostIncarnationId", "workspaceId", "selection"]);
    if (!isWorkspaceId(input.workspaceId) || !isHeadlessHostIncarnationId(input.hostIncarnationId)) return invalid;
    if (input.hostIncarnationId !== host) return {ok: false, code: "headless.host-changed"} as const;
    const selected = readStrictPassiveRecord(input.selection, ["kind", "draftId", "customizationId", "limit", "cursor"]);
    let selection: HeadlessAssetDraftInputSelection;
    if (selected.kind === "studio-draft" || selected.kind === "derived-draft") {
      const {kind, ...identity} = selected, target = readHeadlessAssetDraftTarget({...identity, kind: kind === "studio-draft" ? "studio" : "derived"});
      selection = target.kind === "studio" ? {kind: "studio-draft", draftId: target.draftId} : {kind: "derived-draft", customizationId: target.customizationId};
    } else {
      readStrictPassiveRecord(selected, ["kind", "limit", "cursor"]);
      if (!["studio-drafts", "derived-drafts", "bases"].includes(selected.kind as string) || selected.limit !== undefined &&
          (!Number.isSafeInteger(selected.limit) || (selected.limit as number) < 1 || (selected.limit as number) > HEADLESS_ASSET_DRAFT_INPUT_LIMIT)) return invalid;
      selection = {kind: selected.kind as "studio-drafts" | "derived-drafts" | "bases", ...(selected.limit === undefined ? {} : {limit: selected.limit as number}),
        ...(selected.cursor === undefined ? {} : {cursor: cursor(selected.cursor)})};
    }
    return {ok: true, request: {version: HEADLESS_CONTRACT_VERSION, operation: "assets.draft-inputs",
      input: {hostIncarnationId: host, workspaceId: input.workspaceId, selection}} satisfies HeadlessAssetDraftInputsRequest} as const;
  } catch {return invalid;}
}
export function readHeadlessAssetDraftInputs(value: unknown, request: HeadlessAssetDraftInputsRequest): HeadlessAssetDraftInputs {
  const row = readStrictPassiveRecord(copyBoundedPassiveData(value), ["workspaceId", "kind", "drafts", "bases", "draft", "nextCursor", "effects", "executionReadiness"]);
  if (row.workspaceId !== request.input.workspaceId || row.kind !== request.input.selection.kind || row.effects !== "none" || row.executionReadiness !== "not-checked") fail();
  const common = {workspaceId: request.input.workspaceId, effects: "none" as const, executionReadiness: "not-checked" as const};
  if (row.kind === "studio-draft" || row.kind === "derived-draft") {
    readStrictPassiveRecord(row, ["workspaceId", "kind", "draft", "effects", "executionReadiness"]);
    const summary = draft(row.draft), selection = request.input.selection;
    if (summary.workspaceId !== common.workspaceId || (selection.kind === "studio-draft" ? summary.kind !== "studio" || summary.draftId !== selection.draftId
      : selection.kind !== "derived-draft" || summary.kind !== "derived" || summary.customizationId !== selection.customizationId)) fail();
    return {...common, kind: row.kind, draft: summary};
  }
  if (request.input.selection.kind === "studio-draft" || request.input.selection.kind === "derived-draft") return fail();
  const maximum = request.input.selection.limit ?? HEADLESS_ASSET_DRAFT_INPUT_LIMIT;
  const page = row.nextCursor === undefined ? {} : {nextCursor: cursor(row.nextCursor)};
  if (row.kind === "bases") {
    readStrictPassiveRecord(row, ["workspaceId", "kind", "bases", "nextCursor", "effects", "executionReadiness"]);
    if (!Array.isArray(row.bases) || row.bases.length > maximum) fail();
    const bases = row.bases.map(base), keys = bases.map(value => JSON.stringify([value.definitionRef, value.implementationReleaseId]));
    if (new Set(keys).size !== keys.length) fail(); return {...common, kind: "bases", bases, ...page};
  }
  readStrictPassiveRecord(row, ["workspaceId", "kind", "drafts", "nextCursor", "effects", "executionReadiness"]);
  if ((row.kind !== "studio-drafts" && row.kind !== "derived-drafts") || !Array.isArray(row.drafts) || row.drafts.length > maximum) fail();
  const drafts = row.drafts.map(draft), keys = drafts.map(value => value.kind === "studio" ? value.draftId : value.customizationId);
  if (new Set(keys).size !== keys.length || drafts.some(value => value.workspaceId !== common.workspaceId ||
      value.kind !== (row.kind === "studio-drafts" ? "studio" : "derived"))) fail();
  return {...common, kind: row.kind, drafts, ...page};
}
export function readHeadlessPreparedAssetDraftChange(value: unknown, request: HeadlessAssetDraftPreparationRequest): HeadlessPreparedAssetDraftChange {
  const original = readHeadlessAssetDraftReadRequest(request, request.input.hostIncarnationId);
  if (!original.ok || original.request.operation !== "assets.prepare-draft-change") fail();
  request = original.request;
  const row = readStrictPassiveRecord(copyBoundedPassiveData(value), ["workspaceId", "target", "proposal", "requiredScopes", "approval", "effects", "executionReadiness"]),
    proposal = readStrictPassiveRecord(row.proposal, ["operation", "idempotencyKey", "change", "sourceFingerprint"]);
  const decoded = readHeadlessAssetDraftChangeRequest({version: HEADLESS_CONTRACT_VERSION, operation: proposal.operation,
    input: {hostIncarnationId: request.input.hostIncarnationId, workspaceId: request.input.workspaceId,
      idempotencyKey: proposal.idempotencyKey, change: proposal.change, sourceFingerprint: proposal.sourceFingerprint}}, request.input.hostIncarnationId);
  if (!decoded.ok || !decoded.request.input.sourceFingerprint || row.workspaceId !== request.input.workspaceId ||
      JSON.stringify(readHeadlessAssetDraftTarget(row.target)) !== JSON.stringify(headlessAssetDraftChangeTarget(decoded.request)) || proposal.idempotencyKey !== request.input.idempotencyKey ||
      JSON.stringify(decoded.request.input.change) !== JSON.stringify(request.input.change) || request.input.sourceFingerprint !== undefined && request.input.sourceFingerprint !== proposal.sourceFingerprint ||
      row.approval !== "required" || row.effects !== "none" || row.executionReadiness !== "not-checked" ||
      JSON.stringify(row.requiredScopes) !== JSON.stringify(["workspace:read", "asset:read", "asset:write"])) fail();
  return {workspaceId: request.input.workspaceId, target: headlessAssetDraftChangeTarget(decoded.request),
    proposal: {operation: "assets.change-draft", idempotencyKey: decoded.request.input.idempotencyKey, change: decoded.request.input.change, sourceFingerprint: decoded.request.input.sourceFingerprint},
    requiredScopes: ["workspace:read", "asset:read", "asset:write"], approval: "required", effects: "none", executionReadiness: "not-checked"};
}

export function readHeadlessPreparedAssetDraftTransition(value: unknown, request: HeadlessAssetDraftTransitionPreparationRequest): HeadlessPreparedAssetDraftTransition {
  const original = readHeadlessAssetDraftReadRequest(request, request.input.hostIncarnationId);
  if (!original.ok || original.request.operation !== "assets.prepare-draft-transition") fail();
  request = original.request;
  const row = readStrictPassiveRecord(copyBoundedPassiveData(value), ["workspaceId", "target", "proposal", "requiredScopes", "approval", "effects", "executionReadiness", "reviewValidation"]),
    proposal = readStrictPassiveRecord(row.proposal, ["operation", "idempotencyKey", "change", "sourceFingerprint"]);
  const decoded = readHeadlessAssetDraftTransitionRequest({version: HEADLESS_CONTRACT_VERSION, operation: proposal.operation,
    input: {hostIncarnationId: request.input.hostIncarnationId, workspaceId: request.input.workspaceId,
      idempotencyKey: proposal.idempotencyKey, change: proposal.change, sourceFingerprint: proposal.sourceFingerprint}}, request.input.hostIncarnationId);
  if (!decoded.ok || !decoded.request.input.sourceFingerprint || row.workspaceId !== request.input.workspaceId ||
      JSON.stringify(readHeadlessAssetDraftTarget(row.target)) !== JSON.stringify(headlessAssetDraftTransitionTarget(decoded.request)) || proposal.idempotencyKey !== request.input.idempotencyKey ||
      JSON.stringify(decoded.request.input.change) !== JSON.stringify(request.input.change) || request.input.sourceFingerprint !== undefined && request.input.sourceFingerprint !== proposal.sourceFingerprint ||
      row.reviewValidation !== "not-checked" || row.approval !== "required" || row.effects !== "none" || row.executionReadiness !== "not-checked" ||
      JSON.stringify(row.requiredScopes) !== JSON.stringify(["workspace:read", "asset:read", "asset:write"])) fail();
  return {workspaceId: request.input.workspaceId, target: headlessAssetDraftTransitionTarget(decoded.request),
    proposal: {operation: "assets.transition-draft", idempotencyKey: decoded.request.input.idempotencyKey, change: decoded.request.input.change, sourceFingerprint: decoded.request.input.sourceFingerprint},
    requiredScopes: ["workspace:read", "asset:read", "asset:write"], approval: "required", reviewValidation: "not-checked", effects: "none", executionReadiness: "not-checked"};
}
