import {copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";
import {readHeadlessAssetDraftTarget} from "./headless-asset-draft-change";
import {readHeadlessSavedAssetDraftReference} from "./headless-asset-draft-change";
import {normalizeAssetSourceSnapshotId, normalizeSha256Digest, type AssetSourceSnapshotId, type Sha256Digest} from "../asset-implementation";
import type {AssetReference} from "../asset";

/** Original review/publication transitions only. No source, identity, trust or
 * library-promotion command can be supplied through this private contract. */
export type HeadlessAssetDraftTransition =
  | {readonly kind: "review-studio" | "publish-studio"; readonly draftId: string; readonly expectedRevision: number}
  | {readonly kind: "review-derived" | "publish-derived"; readonly customizationId: string; readonly expectedRevision: number};
export interface HeadlessAssetDraftTransitionRequest {
  readonly version: typeof HEADLESS_CONTRACT_VERSION;
  readonly operation: "assets.transition-draft";
  readonly input: {readonly hostIncarnationId: HeadlessHostIncarnationId; readonly workspaceId: WorkspaceId;
    readonly idempotencyKey: string; readonly change: HeadlessAssetDraftTransition; readonly sourceFingerprint?: string};
}
const invalid = {ok: false, code: "headless.invalid-request"} as const;
export function headlessAssetDraftTransitionTarget(request: HeadlessAssetDraftTransitionRequest) {
  const change = request.input.change;
  return "draftId" in change ? readHeadlessAssetDraftTarget({kind: "studio", draftId: change.draftId})
    : readHeadlessAssetDraftTarget({kind: "derived", customizationId: change.customizationId});
}
export function readHeadlessAssetDraftTransitionRequest(value: unknown, host: HeadlessHostIncarnationId) {
  try {
    const row = readStrictPassiveRecord(copyBoundedPassiveData(value), ["version", "operation", "input"]);
    if (!isHeadlessHostIncarnationId(host) || row.operation !== "assets.transition-draft") return invalid;
    if (row.version !== HEADLESS_CONTRACT_VERSION) return {ok: false, code: "headless.unsupported-version"} as const;
    const input = readStrictPassiveRecord(row.input, ["hostIncarnationId", "workspaceId", "idempotencyKey", "change", "sourceFingerprint"]);
    if (!isHeadlessHostIncarnationId(input.hostIncarnationId) || !isWorkspaceId(input.workspaceId) || !isHeadlessHostIncarnationId(input.idempotencyKey)) return invalid;
    if (input.hostIncarnationId !== host) return {ok: false, code: "headless.host-changed"} as const;
    if (input.sourceFingerprint !== undefined && (typeof input.sourceFingerprint !== "string" || !/^sha256:[a-f0-9]{64}$/.test(input.sourceFingerprint))) return invalid;
    const selected = readStrictPassiveRecord(input.change, ["kind", "draftId", "customizationId", "expectedRevision"]);
    if (!Number.isSafeInteger(selected.expectedRevision) || (selected.expectedRevision as number) < 1) return invalid;
    let change: HeadlessAssetDraftTransition;
    if (selected.kind === "review-studio" || selected.kind === "publish-studio") {
      readStrictPassiveRecord(selected, ["kind", "draftId", "expectedRevision"]);
      const target = readHeadlessAssetDraftTarget({kind: "studio", draftId: selected.draftId});
      if (target.kind !== "studio") return invalid;
      change = {kind: selected.kind, draftId: target.draftId, expectedRevision: selected.expectedRevision as number};
    } else if (selected.kind === "review-derived" || selected.kind === "publish-derived") {
      readStrictPassiveRecord(selected, ["kind", "customizationId", "expectedRevision"]);
      const target = readHeadlessAssetDraftTarget({kind: "derived", customizationId: selected.customizationId});
      if (target.kind !== "derived") return invalid;
      change = {kind: selected.kind, customizationId: target.customizationId, expectedRevision: selected.expectedRevision as number};
    } else return invalid;
    const request: HeadlessAssetDraftTransitionRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "assets.transition-draft",
      input: {hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId, idempotencyKey: input.idempotencyKey, change,
        ...(input.sourceFingerprint === undefined ? {} : {sourceFingerprint: input.sourceFingerprint as string})}};
    return {ok: true, request} as const;
  } catch {return invalid;}
}

/** Confirmed original snapshot/definition metadata, never executable admission. */
export type HeadlessAssetDraftTransitionReference = {
  readonly workspaceId: WorkspaceId; readonly definitionRef: AssetReference;
  readonly revision: number; readonly updatedAt: string; readonly draftStatus: "reviewed" | "published";
  readonly sourceSnapshotId: AssetSourceSnapshotId; readonly reviewDigest: Sha256Digest;
  readonly executionReadiness: "not-checked";
} & ReturnType<typeof readHeadlessAssetDraftTarget>;
export function readHeadlessAssetDraftTransitionReference(value: unknown): HeadlessAssetDraftTransitionReference {
  const row = readStrictPassiveRecord(copyBoundedPassiveData(value), ["workspaceId", "definitionRef", "revision", "updatedAt", "draftStatus",
    "sourceSnapshotId", "reviewDigest", "executionReadiness", "kind", "draftId", "customizationId"]);
  if (Object.keys(row).length !== 10 || (row.draftStatus !== "reviewed" && row.draftStatus !== "published") ||
      row.executionReadiness !== "not-checked" || typeof row.sourceSnapshotId !== "string" ||
      normalizeAssetSourceSnapshotId(row.sourceSnapshotId) !== row.sourceSnapshotId || hasKnownPassiveCredential(row.sourceSnapshotId) ||
      typeof row.reviewDigest !== "string" || !/^sha256:[a-f0-9]{64}$/.test(row.reviewDigest)) throw new Error("Asset transition reference is invalid.");
  const identity = row.kind === "studio" ? {kind: row.kind, draftId: row.draftId} : {kind: row.kind, customizationId: row.customizationId};
  // Reuse the established exact target, timestamp, revision and definition parser.
  const saved = readHeadlessSavedAssetDraftReference({...identity, workspaceId: row.workspaceId, definitionRef: row.definitionRef,
    revision: row.revision, updatedAt: row.updatedAt, draftStatus: "draft", review: "required", publication: "not-published", executionReadiness: row.executionReadiness});
  if ((saved.kind === "studio" && Object.prototype.hasOwnProperty.call(row, "customizationId")) ||
      (saved.kind === "derived" && Object.prototype.hasOwnProperty.call(row, "draftId"))) throw new Error("Asset transition target is invalid.");
  return {...readHeadlessAssetDraftTarget(identity), workspaceId: saved.workspaceId, definitionRef: saved.definitionRef,
    revision: saved.revision, updatedAt: saved.updatedAt, draftStatus: row.draftStatus,
    sourceSnapshotId: normalizeAssetSourceSnapshotId(row.sourceSnapshotId), reviewDigest: normalizeSha256Digest(row.reviewDigest), executionReadiness: "not-checked"};
}
