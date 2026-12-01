import {copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {ASSET_DERIVED_CUSTOMIZATION_STATUSES} from "../asset-authoring";
import {ASSET_IMPLEMENTATION_RELEASE_STATUSES, ASSET_IMPLEMENTATION_TRUST_LEVELS,
  ASSET_IMPLEMENTATION_FACET_KINDS, ASSET_IMPLEMENTATION_RUNTIME_KINDS,
  ASSET_IMPLEMENTATION_DEPLOYMENT_PROFILES} from "../asset-implementation";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";
import {readHeadlessAssetReference, type HeadlessAssetDefinitionReference} from "./headless-asset-metadata";

export const HEADLESS_ASSET_TRUST_OPERATION = "assets.inspect-trust" as const;
export const HEADLESS_ASSET_TRUST_LIMIT = 32;
export type HeadlessAssetTrustSelection =
  | {readonly kind: "derived-draft"; readonly customizationId: string; readonly expectedRevision: number}
  | {readonly kind: "studio-proposal"; readonly workflowId: string; readonly expectedRevision: number}
  | {readonly kind: "implementation"; readonly releaseId: string; readonly definitionRef: HeadlessAssetDefinitionReference}
  | {readonly kind: "package-inspection"; readonly inspectionId: string; readonly packageDigest: string}
  | {readonly kind: "package"; readonly recordId: string; readonly packageDigest: string; readonly expectedRevision: number}
  | {readonly kind: "studio-proposals" | "packages"; readonly limit?: number; readonly cursor?: string};
export type HeadlessAssetTrustRequest = {readonly version: typeof HEADLESS_CONTRACT_VERSION; readonly operation: typeof HEADLESS_ASSET_TRUST_OPERATION;
  readonly input: {readonly hostIncarnationId: HeadlessHostIncarnationId; readonly workspaceId: WorkspaceId; readonly selection: HeadlessAssetTrustSelection}};
type Base = {readonly definitionRef: HeadlessAssetDefinitionReference; readonly implementationReleaseId: string;
  readonly sourceSnapshotId: string; readonly sourceDigest: string; readonly revoked: boolean};
export type HeadlessAssetTrustSummary =
  | {readonly kind: "derived-draft"; readonly customizationId: string; readonly definitionRef: HeadlessAssetDefinitionReference;
      readonly revision: number; readonly status: typeof ASSET_DERIVED_CUSTOMIZATION_STATUSES[number]; readonly base: Base;
      readonly overlayDigest?: string; readonly review?: {readonly sourceSnapshotId: string; readonly sourceDigest: string;
        readonly semanticPatchDigest: string; readonly materializedFromRevision: number};
      readonly publication?: {readonly definitionRef: HeadlessAssetDefinitionReference; readonly sourceSnapshotId: string}}
  | {readonly kind: "studio-proposal"; readonly workflowId: string; readonly implementationDraftId: string;
      readonly definitionRef: HeadlessAssetDefinitionReference; readonly revision: number;
      readonly status: "proposed" | "approved" | "rejected" | "snapshotted" | "cancelled";
      readonly proposalDigest: string; readonly intentDigest: string; readonly planStepCount: number;
      readonly fileCount: number; readonly dependencyCount: number; readonly requestedCapabilities: readonly string[]; readonly sourceSnapshotId?: string}
  | {readonly kind: "implementation"; readonly releaseId: string; readonly definitionRef: HeadlessAssetDefinitionReference;
      readonly version: string; readonly status: typeof ASSET_IMPLEMENTATION_RELEASE_STATUSES[number];
      readonly declaredTrustLevel: typeof ASSET_IMPLEMENTATION_TRUST_LEVELS[number]; readonly packageDigest: string;
      readonly sourceSnapshotId?: string; readonly sourceBuildId?: string; readonly revoked: boolean;
      readonly revocationIds: readonly string[]; readonly facets: readonly {readonly facetId: string;
        readonly kind: typeof ASSET_IMPLEMENTATION_FACET_KINDS[number]; readonly runtimeKind: typeof ASSET_IMPLEMENTATION_RUNTIME_KINDS[number];
        readonly requiredCapabilities: readonly string[]; readonly deploymentProfiles: readonly typeof ASSET_IMPLEMENTATION_DEPLOYMENT_PROFILES[number][]}[]}
  | {readonly kind: "package-inspection"; readonly inspectionId: string; readonly packageDigest: string;
      readonly definitionCount: number; readonly implementationCount: number; readonly entryCount: number; readonly expandedSizeBytes: number;
      readonly signatureStatus: "verified" | "unverified" | "missing" | "failed"; readonly provenanceStatus: "verified" | "unverified" | "missing" | "failed";
      readonly sbomStatus: "verified" | "unverified" | "missing" | "failed"; readonly declaredEligibility: boolean;
      readonly requestedCapabilities: readonly string[]; readonly deploymentProfiles: readonly typeof ASSET_IMPLEMENTATION_DEPLOYMENT_PROFILES[number][]}
  | {readonly kind: "package"; readonly recordId: string; readonly packageId: string; readonly version: string;
      readonly packageDigest: string; readonly revision: number; readonly status: "quarantined" | "inspected" | "rejected" | "installed" | "active" | "disabled";
      readonly declaredTrustLevel?: typeof ASSET_IMPLEMENTATION_TRUST_LEVELS[number]; readonly requestedCapabilities: readonly string[]};
export type HeadlessAssetTrustCard =
  | Pick<Extract<HeadlessAssetTrustSummary, {kind: "studio-proposal"}>, "kind" | "workflowId" | "implementationDraftId" | "definitionRef" | "revision" | "status">
  | Pick<Extract<HeadlessAssetTrustSummary, {kind: "package"}>, "kind" | "recordId" | "packageId" | "version" | "packageDigest" | "revision" | "status">;
type Limits = {readonly workspaceId: WorkspaceId; readonly effects: "none"; readonly admission: "not-granted"; readonly executionReadiness: "not-checked"};
export type HeadlessAssetTrustValue = Limits & (
  | {readonly kind: "record"; readonly summary: HeadlessAssetTrustSummary}
  | {readonly kind: "studio-proposals" | "packages"; readonly items: readonly HeadlessAssetTrustCard[]; readonly nextCursor?: string});

const invalid = {ok: false, code: "headless.invalid-request"} as const;
function fail(): never {throw new Error("Asset trust metadata is unavailable.");}
function record(value: unknown, required: readonly string[], optional: readonly string[] = []) {
  const row = readStrictPassiveRecord(value, [...required, ...optional]);
  if (required.some(key => !Object.prototype.hasOwnProperty.call(row, key))) fail(); return row;
}
function id(value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,159}$/.test(value) || value.includes("..") || hasKnownPassiveCredential(value)) fail(); return value;
}
function digest(value: unknown): string {if (typeof value !== "string" || !/^sha256:[a-f0-9]{64}$/.test(value)) fail(); return value;}
function number(value: unknown, minimum = 0): number {if (!Number.isSafeInteger(value) || (value as number) < minimum) fail(); return value as number;}
function flag(value: unknown): boolean {if (typeof value !== "boolean") fail(); return value;}
function enumeration<T extends readonly string[]>(value: unknown, values: T): T[number] {if (typeof value !== "string" || !values.includes(value)) fail(); return value;}
function definition(value: unknown): HeadlessAssetDefinitionReference {
  const out = readHeadlessAssetReference(value, true); if (out.kind !== "asset-definition-version") fail(); return out as HeadlessAssetDefinitionReference;
}
function list<T>(value: unknown, parse: (item: unknown) => T, maximum = 32): T[] {
  if (!Array.isArray(value) || value.length > maximum) fail(); return value.map(parse);
}
function ids(value: unknown): string[] {const out = list(value, id); if (new Set(out).size !== out.length) fail(); return out;}
function profiles(value: unknown) {const out = list(value, item => enumeration(item, ASSET_IMPLEMENTATION_DEPLOYMENT_PROFILES), 4);
  if (new Set(out).size !== out.length) fail(); return out;}
function cursor(value: unknown): string {if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,2048}$/.test(value)) fail(); return value;}
const proposalStatuses = ["proposed", "approved", "rejected", "snapshotted", "cancelled"] as const;
const packageStatuses = ["quarantined", "inspected", "rejected", "installed", "active", "disabled"] as const;
function commonCard(value: unknown, kind: "studio-proposal" | "package", full: boolean) {
  if (kind === "studio-proposal") {
    const row = record(value, ["kind", "workflowId", "implementationDraftId", "definitionRef", "revision", "status"], full ?
      ["proposalDigest", "intentDigest", "planStepCount", "fileCount", "dependencyCount", "requestedCapabilities", "sourceSnapshotId"] : []);
    if (row.kind !== kind) fail(); id(row.workflowId); id(row.implementationDraftId); row.definitionRef = definition(row.definitionRef);
    number(row.revision, 1); enumeration(row.status, proposalStatuses); return row;
  }
  const row = record(value, ["kind", "recordId", "packageId", "version", "packageDigest", "revision", "status"], full ? ["declaredTrustLevel", "requestedCapabilities"] : []);
  if (row.kind !== kind) fail(); id(row.recordId); id(row.packageId); id(row.version); digest(row.packageDigest); number(row.revision, 1); enumeration(row.status, packageStatuses); return row;
}
export function readHeadlessAssetTrustRequest(value: unknown, host: HeadlessHostIncarnationId) {
  try {
    const row = record(copyBoundedPassiveData(value), ["version", "operation", "input"]);
    if (!isHeadlessHostIncarnationId(host) || row.version !== HEADLESS_CONTRACT_VERSION || row.operation !== HEADLESS_ASSET_TRUST_OPERATION) return invalid;
    const input = record(row.input, ["hostIncarnationId", "workspaceId", "selection"]);
    if (!isHeadlessHostIncarnationId(input.hostIncarnationId) || !isWorkspaceId(input.workspaceId)) return invalid;
    if (input.hostIncarnationId !== host) return {ok: false, code: "headless.host-changed"} as const;
    const item = record(input.selection, ["kind"], ["customizationId", "workflowId", "expectedRevision", "releaseId", "definitionRef", "inspectionId", "packageDigest", "recordId", "limit", "cursor"]);
    switch (item.kind) {
      case "derived-draft": record(item, ["kind", "customizationId", "expectedRevision"]); id(item.customizationId); number(item.expectedRevision, 1); break;
      case "studio-proposal": record(item, ["kind", "workflowId", "expectedRevision"]); id(item.workflowId); number(item.expectedRevision, 1); break;
      case "implementation": record(item, ["kind", "releaseId", "definitionRef"]); id(item.releaseId); item.definitionRef = definition(item.definitionRef); break;
      case "package-inspection": record(item, ["kind", "inspectionId", "packageDigest"]); id(item.inspectionId); digest(item.packageDigest); break;
      case "package": record(item, ["kind", "recordId", "packageDigest", "expectedRevision"]); id(item.recordId); digest(item.packageDigest); number(item.expectedRevision, 1); break;
      case "studio-proposals": case "packages":
        record(item, ["kind"], ["limit", "cursor"]);
        if (item.limit !== undefined && number(item.limit, 1) > HEADLESS_ASSET_TRUST_LIMIT) fail();
        if (item.cursor !== undefined) cursor(item.cursor); break;
      default: return invalid;
    }
    return {ok: true, request: {version: HEADLESS_CONTRACT_VERSION, operation: HEADLESS_ASSET_TRUST_OPERATION,
      input: {hostIncarnationId: host, workspaceId: input.workspaceId, selection: item as HeadlessAssetTrustSelection}} satisfies HeadlessAssetTrustRequest} as const;
  } catch {return invalid;}
}
function summary(value: unknown): HeadlessAssetTrustSummary {
  const k = record(value, ["kind"], ["customizationId", "definitionRef", "revision", "status", "base", "overlayDigest", "review", "publication", "workflowId", "implementationDraftId", "proposalDigest", "intentDigest", "planStepCount", "fileCount", "dependencyCount", "requestedCapabilities", "sourceSnapshotId", "releaseId", "version", "declaredTrustLevel", "packageDigest", "sourceBuildId", "revoked", "revocationIds", "facets", "inspectionId", "definitionCount", "implementationCount", "entryCount", "expandedSizeBytes", "signatureStatus", "provenanceStatus", "sbomStatus", "declaredEligibility", "deploymentProfiles", "recordId", "packageId"]);
  let row: Record<string, unknown>;
  switch (k.kind) {
    case "derived-draft": {
      row = record(k, ["kind", "customizationId", "definitionRef", "revision", "status", "base"], ["overlayDigest", "review", "publication"]);
      id(row.customizationId); row.definitionRef = definition(row.definitionRef); number(row.revision, 1); enumeration(row.status, ASSET_DERIVED_CUSTOMIZATION_STATUSES);
      const base = record(row.base, ["definitionRef", "implementationReleaseId", "sourceSnapshotId", "sourceDigest", "revoked"]);
      base.definitionRef = definition(base.definitionRef); id(base.implementationReleaseId); id(base.sourceSnapshotId); digest(base.sourceDigest); flag(base.revoked); row.base = base;
      if (row.overlayDigest !== undefined) digest(row.overlayDigest);
      if (row.review !== undefined) {const review = record(row.review, ["sourceSnapshotId", "sourceDigest", "semanticPatchDigest", "materializedFromRevision"]);
        id(review.sourceSnapshotId); digest(review.sourceDigest); digest(review.semanticPatchDigest); number(review.materializedFromRevision, 1); row.review = review;}
      if (row.publication !== undefined) {const publication = record(row.publication, ["definitionRef", "sourceSnapshotId"]); publication.definitionRef = definition(publication.definitionRef); id(publication.sourceSnapshotId); row.publication = publication;} break;
    }
    case "studio-proposal":
      row = commonCard(k, k.kind, true); digest(row.proposalDigest); digest(row.intentDigest); number(row.planStepCount); number(row.fileCount); number(row.dependencyCount);
      row.requestedCapabilities = ids(row.requestedCapabilities); if (row.sourceSnapshotId !== undefined) id(row.sourceSnapshotId); break;
    case "implementation":
      row = record(k, ["kind", "releaseId", "definitionRef", "version", "status", "declaredTrustLevel", "packageDigest", "revoked", "revocationIds", "facets"], ["sourceSnapshotId", "sourceBuildId"]);
      id(row.releaseId); row.definitionRef = definition(row.definitionRef); id(row.version); enumeration(row.status, ASSET_IMPLEMENTATION_RELEASE_STATUSES);
      enumeration(row.declaredTrustLevel, ASSET_IMPLEMENTATION_TRUST_LEVELS); digest(row.packageDigest); flag(row.revoked); row.revocationIds = ids(row.revocationIds);
      if (row.revoked !== ((row.revocationIds as string[]).length > 0)) fail();
      for (const name of ["sourceSnapshotId", "sourceBuildId"]) if (row[name] !== undefined) id(row[name]);
      row.facets = list(row.facets, value => {const facet = record(value, ["facetId", "kind", "runtimeKind", "requiredCapabilities", "deploymentProfiles"]);
        id(facet.facetId); enumeration(facet.kind, ASSET_IMPLEMENTATION_FACET_KINDS); enumeration(facet.runtimeKind, ASSET_IMPLEMENTATION_RUNTIME_KINDS);
        facet.requiredCapabilities = ids(facet.requiredCapabilities); facet.deploymentProfiles = profiles(facet.deploymentProfiles); return facet;}, 16);
      if (new Set((row.facets as {facetId: string}[]).map(facet => facet.facetId)).size !== (row.facets as unknown[]).length) fail(); break;
    case "package-inspection":
      row = record(k, ["kind", "inspectionId", "packageDigest", "definitionCount", "implementationCount", "entryCount", "expandedSizeBytes", "signatureStatus", "provenanceStatus", "sbomStatus", "declaredEligibility", "requestedCapabilities", "deploymentProfiles"]);
      id(row.inspectionId); digest(row.packageDigest); for (const name of ["definitionCount", "implementationCount", "entryCount", "expandedSizeBytes"]) number(row[name]);
      for (const name of ["signatureStatus", "provenanceStatus", "sbomStatus"]) enumeration(row[name], ["verified", "unverified", "missing", "failed"]);
      flag(row.declaredEligibility); row.requestedCapabilities = ids(row.requestedCapabilities); row.deploymentProfiles = profiles(row.deploymentProfiles); break;
    case "package": row = commonCard(k, k.kind, true); row.requestedCapabilities = ids(row.requestedCapabilities);
      if (row.declaredTrustLevel !== undefined) enumeration(row.declaredTrustLevel, ASSET_IMPLEMENTATION_TRUST_LEVELS); break;
    default: return fail();
  }
  return row as HeadlessAssetTrustSummary;
}
export function readHeadlessAssetTrustValue(value: unknown, request: HeadlessAssetTrustRequest): HeadlessAssetTrustValue {
  const parsed = readHeadlessAssetTrustRequest(request, request.input.hostIncarnationId); if (!parsed.ok) fail(); request = parsed.request;
  const row = record(copyBoundedPassiveData(value), ["workspaceId", "kind", "effects", "admission", "executionReadiness"], ["summary", "items", "nextCursor"]);
  if (row.workspaceId !== request.input.workspaceId || row.effects !== "none" || row.admission !== "not-granted" || row.executionReadiness !== "not-checked") fail();
  const selection = request.input.selection;
  if (selection.kind === "studio-proposals" || selection.kind === "packages") {
    record(row, ["workspaceId", "kind", "effects", "admission", "executionReadiness", "items"], ["nextCursor"]); if (row.kind !== selection.kind) fail();
    row.items = list(row.items, value => commonCard(value, selection.kind === "packages" ? "package" : "studio-proposal", false), selection.limit ?? HEADLESS_ASSET_TRUST_LIMIT);
    const keys = (row.items as Record<string, unknown>[]).map(item => item.workflowId ?? item.recordId); if (new Set(keys).size !== keys.length) fail();
    if (row.nextCursor !== undefined) cursor(row.nextCursor);
  } else {
    record(row, ["workspaceId", "kind", "effects", "admission", "executionReadiness", "summary"]); if (row.kind !== "record") fail();
    const result = summary(row.summary); if (result.kind !== selection.kind) fail();
    for (const key of ["customizationId", "workflowId", "releaseId", "inspectionId", "recordId", "packageDigest"])
      if (key in selection && (result as unknown as Record<string, unknown>)[key] !== (selection as unknown as Record<string, unknown>)[key]) fail();
    if ("expectedRevision" in selection && (!('revision' in result) || result.revision !== selection.expectedRevision)) fail();
    if (selection.kind === "implementation" && (result.kind !== "implementation" || JSON.stringify(result.definitionRef) !== JSON.stringify(selection.definitionRef))) fail();
    row.summary = result;
  }
  return row as HeadlessAssetTrustValue;
}
