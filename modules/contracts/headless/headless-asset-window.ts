import {isAssetCompositionPlanId} from "../asset-composition";
import {copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";
import {readHeadlessAssetReference, readHeadlessAssetRecord, type HeadlessAssetDefinitionReference,
  type HeadlessAssetMetadataRequest, type HeadlessAssetRecord} from "./headless-asset-metadata";
import {readHeadlessAssetDraftTarget} from "./headless-asset-draft-change";
import {readHeadlessAssetDraftInputs, type HeadlessAssetDraftInputsRequest, type HeadlessAssetDraftInputs} from "./headless-asset-draft-inputs";
import {readHeadlessAssetPlanInputs, type HeadlessAssetPlanInputsRequest, type HeadlessAssetPlanInputs} from "./headless-asset-plan-inputs";
import {readHeadlessAssetCompositionPreview, type HeadlessAssetCompositionPreviewRequest,
  type HeadlessAssetCompositionPreview} from "./headless-asset-composition-preview";

/** Private preparation contract. A target is neither a UI lease nor permission. */
export type HeadlessAssetWindowTarget =
  | {readonly kind: "catalog" | "user-library"; readonly definitionRef: HeadlessAssetDefinitionReference}
  | {readonly kind: "studio-draft"; readonly draftId: string; readonly expectedRevision: number}
  | {readonly kind: "derived-draft"; readonly customizationId: string; readonly expectedRevision: number}
  | {readonly kind: "composition-plan" | "setup" | "validation"; readonly planId: string; readonly planUpdatedAt: string};

export type HeadlessAssetWindowReadRequest = Extract<HeadlessAssetMetadataRequest, {operation: "assets.read"}>
  | HeadlessAssetDraftInputsRequest | HeadlessAssetPlanInputsRequest | HeadlessAssetCompositionPreviewRequest;
export type HeadlessAssetWindowPrepared = {
  readonly workspaceId: WorkspaceId;
  readonly target: HeadlessAssetWindowTarget;
  readonly effects: "none";
  readonly executionReadiness: "not-checked";
} & (
  | {readonly kind: "definition"; readonly record: HeadlessAssetRecord}
  | {readonly kind: "draft"; readonly record: Extract<HeadlessAssetDraftInputs, {kind: "studio-draft" | "derived-draft"}>}
  | {readonly kind: "plan"; readonly record: Extract<HeadlessAssetPlanInputs, {kind: "plan"}>}
  | {readonly kind: "preview"; readonly record: HeadlessAssetCompositionPreview}
);

function fail(): never {throw new Error("The saved Asset view is unavailable.");}
function revision(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) fail(); return value as number;
}
function timestamp(value: unknown): string {
  if (typeof value !== "string" || value.length !== 24 || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString() !== value) fail(); return value;
}

export function readHeadlessAssetWindowTarget(raw: unknown): HeadlessAssetWindowTarget {
  const row = readStrictPassiveRecord(copyBoundedPassiveData(raw),
    ["kind", "definitionRef", "draftId", "customizationId", "expectedRevision", "planId", "planUpdatedAt"]);
  switch (row.kind) {
    case "catalog":
    case "user-library": {
      if (Object.keys(row).length !== 2) fail();
      const definitionRef = readHeadlessAssetReference(row.definitionRef, true) as HeadlessAssetDefinitionReference;
      return {kind: row.kind, definitionRef};
    }
    case "studio-draft": {
      if (Object.keys(row).length !== 3) fail();
      const selected = readHeadlessAssetDraftTarget({kind: "studio", draftId: row.draftId});
      if (selected.kind !== "studio") fail();
      return {kind: row.kind, draftId: selected.draftId, expectedRevision: revision(row.expectedRevision)};
    }
    case "derived-draft": {
      if (Object.keys(row).length !== 3) fail();
      const selected = readHeadlessAssetDraftTarget({kind: "derived", customizationId: row.customizationId});
      if (selected.kind !== "derived") fail();
      return {kind: row.kind, customizationId: selected.customizationId, expectedRevision: revision(row.expectedRevision)};
    }
    case "composition-plan":
    case "setup":
    case "validation":
      if (Object.keys(row).length !== 3 || !isAssetCompositionPlanId(row.planId) || hasKnownPassiveCredential(row.planId)) fail();
      return {kind: row.kind, planId: row.planId, planUpdatedAt: timestamp(row.planUpdatedAt)};
    default: return fail();
  }
}

/** Only original point reads; preparation cannot create, migrate or validate a saved record. */
export function headlessAssetWindowReadRequest(raw: unknown, hostIncarnationId: HeadlessHostIncarnationId,
  workspaceId: WorkspaceId): HeadlessAssetWindowReadRequest {
  if (!isHeadlessHostIncarnationId(hostIncarnationId) || !isWorkspaceId(workspaceId)) fail();
  const selected = readHeadlessAssetWindowTarget(raw), base = {hostIncarnationId, workspaceId}, version = HEADLESS_CONTRACT_VERSION;
  switch (selected.kind) {
    case "catalog": case "user-library":
      return {version, operation: "assets.read", input: {...base, definitionRef: selected.definitionRef}};
    case "studio-draft":
      return {version, operation: "assets.draft-inputs", input: {...base, selection: {kind: selected.kind, draftId: selected.draftId as never}}};
    case "derived-draft":
      return {version, operation: "assets.draft-inputs", input: {...base, selection: {kind: selected.kind, customizationId: selected.customizationId as never}}};
    case "composition-plan":
      return {version, operation: "assets.plan-inputs", input: {...base, selection: {kind: "plan", planId: selected.planId as never}}};
    case "setup": case "validation":
      return {version, operation: "assets.preview-composition", input: {...base, selection: {kind: "saved-plan", planId: selected.planId as never}}};
  }
}

/** Detach and correlate a safe original reply. No raw Studio/semantic/artifact data is accepted. */
export function readHeadlessAssetWindowPrepared(raw: unknown, rawTarget: unknown,
  hostIncarnationId: HeadlessHostIncarnationId, workspaceId: WorkspaceId): HeadlessAssetWindowPrepared {
  const target = readHeadlessAssetWindowTarget(rawTarget), request = headlessAssetWindowReadRequest(target, hostIncarnationId, workspaceId);
  const reply = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["ok", "operation", "value"]);
  if (Object.keys(reply).length !== 3 || reply.ok !== true || reply.operation !== request.operation) fail();
  const base = {workspaceId, target, effects: "none" as const, executionReadiness: "not-checked" as const};
  switch (request.operation) {
    case "assets.read": {
      const record = readHeadlessAssetRecord(reply.value, request.input);
      if (!record || target.kind !== "catalog" && target.kind !== "user-library") fail();
      if (target.kind === "user-library" && !["user-library-linked", "user-library-copied"].includes(record.asset.source.effectiveSourceKind ?? "")) fail();
      return {...base, kind: "definition", record};
    }
    case "assets.draft-inputs": {
      const record = readHeadlessAssetDraftInputs(reply.value, request);
      if ((target.kind !== "studio-draft" && target.kind !== "derived-draft") || record.kind !== target.kind ||
          !("draft" in record) || record.draft.revision !== target.expectedRevision) fail();
      return {...base, kind: "draft", record};
    }
    case "assets.plan-inputs": {
      const record = readHeadlessAssetPlanInputs(reply.value, request);
      if (target.kind !== "composition-plan" || record.kind !== "plan" || record.plan.updatedAt !== target.planUpdatedAt) fail();
      return {...base, kind: "plan", record};
    }
    case "assets.preview-composition": {
      const record = readHeadlessAssetCompositionPreview(reply.value, request);
      if ((target.kind !== "setup" && target.kind !== "validation") || !record?.sourcePlan ||
          record.sourcePlan.updatedAt !== target.planUpdatedAt) fail();
      return {...base, kind: "preview", record};
    }
  }
}
