import {createHash} from "node:crypto";
import {types} from "node:util";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {readStrictPassiveRecord, hasKnownPassiveCredential} from "../../../contracts/shared";
import {normalizeAssetDerivedCustomizationDraftRecord} from "../../../contracts/asset-authoring";
import type {AssetReference} from "../../../contracts/asset";
import {isDesktopHeadlessClientId, HEADLESS_ASSET_TRUST_OPERATION, HEADLESS_ASSET_TRUST_LIMIT,
  readHeadlessAssetTrustRequest, readHeadlessAssetTrustValue, type HeadlessAssetTrustRequest,
  type HeadlessAssetTrustCard, type HeadlessHostIncarnationId} from "../../../contracts/headless";
import type {ApplicationRequestContext} from "../../ports/application-request-context";
import type {WorkspaceAssetAccessPort} from "../../ports/asset/workspace-asset-access.port";
import type {AssetDerivedCustomizationRepositoryPort} from "../../ports/asset-authoring";
import type {AssetStudioWorkflowRepositoryPort} from "../../ports/asset-studio";
import type {AssetImplementationRepositoryPort} from "../../ports/asset-implementation";
import type {AssetPackageRepositoryPort} from "../../ports/asset-package";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as method,
  freezeHeadlessAssetPlanningData as freeze} from "./headless-asset-planning-data";

export interface HeadlessAssetTrustAuthority {
  readonly hostIncarnationId: HeadlessHostIncarnationId; readonly context: ApplicationRequestContext;
  readonly clientId: string; readonly isCurrent: () => boolean; readonly stillAllowed: () => Promise<boolean>;
}
const forbidden = {ok: false, code: "headless.forbidden"} as const;
const unavailable = {ok: false, code: "headless.unavailable"} as const;
const notFound = {ok: false, code: "headless.not-found"} as const;
const stale = {ok: false, code: "headless.stale"} as const;
function fail(): never {throw new Error("Asset trust metadata is unavailable.");}
function sameDefinition(left: AssetReference, right: AssetReference) {
  return left.kind === right.kind && left.id === right.id && left.version === right.version;
}
function scopeHash(value: unknown) {return createHash("sha256").update(JSON.stringify(value)).digest("hex");}
export function captureHeadlessAssetTrustRequest(value: unknown, host: HeadlessHostIncarnationId) {
  try {const parsed = readHeadlessAssetTrustRequest(copy(value), host); if (parsed.ok) freeze(parsed.request); return parsed;}
  catch {return {ok: false, code: "headless.invalid-request"} as const;}
}

/** Read original metadata only. No artifact bytes, mutation, resolver policy
 * override, build/admission owner or runtime port is available here. */
export class ReadHeadlessAssetTrustUseCase {
  constructor(private readonly d: {readonly organizationId: OrganizationId; readonly workspaceAccess: WorkspaceAssetAccessPort;
    readonly customizations: Pick<AssetDerivedCustomizationRepositoryPort, "read">;
    readonly proposals: Pick<AssetStudioWorkflowRepositoryPort, "read" | "list">;
    readonly implementations: Pick<AssetImplementationRepositoryPort, "readRelease" | "readDraft" | "readSourceSnapshot" | "readBuild" | "listRevocations">;
    readonly packages: Pick<AssetPackageRepositoryPort, "readInspection" | "readPackage" | "listPackages">}) {}

  async execute(raw: unknown, authority: HeadlessAssetTrustAuthority) {
    let current = () => false, denied = false;
    try {
      if (types.isProxy(authority)) return forbidden;
      const envelope = readStrictPassiveRecord(authority, ["hostIncarnationId", "context", "clientId", "isCurrent", "stillAllowed"]);
      if (types.isProxy(envelope.context)) return forbidden;
      const context = envelope.context, actor = readStrictPassiveRecord(context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
      const organizationId = this.d.organizationId, {hostIncarnationId, clientId, isCurrent, stillAllowed} = envelope;
      if (!isOrganizationId(organizationId) || actor.organizationId !== organizationId || !isDesktopHeadlessClientId(clientId) ||
          typeof actor.principalId !== "string" || !actor.principalId || actor.principalId !== actor.principalId.trim() || actor.principalId.length > 160 ||
          /[\u0000-\u001f\u007f]/.test(actor.principalId) || hasKnownPassiveCredential(actor.principalId) ||
          typeof isCurrent !== "function" || types.isProxy(isCurrent) || typeof stillAllowed !== "function" || types.isProxy(stillAllowed)) return forbidden;
      const parsed = captureHeadlessAssetTrustRequest(raw, hostIncarnationId as HeadlessHostIncarnationId); if (!parsed.ok) return parsed;
      const request = parsed.request; freeze(request); const {workspaceId, selection} = request.input;
      if (actor.workspaceId !== workspaceId) return forbidden;
      const fence = method<HeadlessAssetTrustAuthority["isCurrent"]>(authority, "isCurrent"), policy = method<HeadlessAssetTrustAuthority["stillAllowed"]>(authority, "stillAllowed"),
        access = method<WorkspaceAssetAccessPort["authorize"]>(this.d.workspaceAccess, "authorize"),
        derivedRead = method<AssetDerivedCustomizationRepositoryPort["read"]>(this.d.customizations, "read"),
        proposalRead = method<AssetStudioWorkflowRepositoryPort["read"]>(this.d.proposals, "read"), proposalList = method<AssetStudioWorkflowRepositoryPort["list"]>(this.d.proposals, "list"),
        releaseRead = method<AssetImplementationRepositoryPort["readRelease"]>(this.d.implementations, "readRelease"),
        draftRead = method<AssetImplementationRepositoryPort["readDraft"]>(this.d.implementations, "readDraft"),
        snapshotRead = method<AssetImplementationRepositoryPort["readSourceSnapshot"]>(this.d.implementations, "readSourceSnapshot"),
        buildRead = method<AssetImplementationRepositoryPort["readBuild"]>(this.d.implementations, "readBuild"),
        revocations = method<AssetImplementationRepositoryPort["listRevocations"]>(this.d.implementations, "listRevocations"),
        inspectionRead = method<AssetPackageRepositoryPort["readInspection"]>(this.d.packages, "readInspection"),
        packageRead = method<AssetPackageRepositoryPort["readPackage"]>(this.d.packages, "readPackage"), packageList = method<AssetPackageRepositoryPort["listPackages"]>(this.d.packages, "listPackages");
      if (!fence || !policy || !access) return unavailable;
      const same = () => {
        if (types.isProxy(authority) || types.isProxy(context)) return false;
        const now = readStrictPassiveRecord(authority, ["hostIncarnationId", "context", "clientId", "isCurrent", "stillAllowed"]),
          who = readStrictPassiveRecord(context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
        return this.d.organizationId === organizationId && now.hostIncarnationId === hostIncarnationId && now.clientId === clientId && now.context === context &&
          now.isCurrent === isCurrent && now.stillAllowed === stillAllowed && who.organizationId === organizationId && who.principalId === actor.principalId && who.workspaceId === workspaceId;
      };
      current = () => {try {if (!same()) return false; const value: unknown = fence();
        if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {}); return value === true && same();
      } catch {return false;}};
      const allowed = async () => {
        try {if (!current() || await policy() !== true || !current()) return false;
          if (await access(workspaceId, "headless:" + HEADLESS_ASSET_TRUST_OPERATION, "asset:read") !== undefined || !current()) return false;
          return await policy() === true && current();
        } catch {return false;}
      };
      const read = async <T>(call: () => Promise<T>): Promise<T> => {
        if (!await allowed()) {denied = true; fail();}
        const pending = call();
        if (types.isProxy(pending) || !types.isPromise(pending)) fail();
        const borrowed = await pending; if (!current()) {denied = true; fail();}
        const result = borrowed === undefined ? borrowed : copy(borrowed) as T;
        if (!await allowed() || !current()) {denied = true; fail();} return result;
      };
      if (!await allowed() || !current()) return forbidden;
      const common = {workspaceId, effects: "none", admission: "not-granted", executionReadiness: "not-checked"} as const;
      let value: unknown;
      if (selection.kind === "studio-proposals" || selection.kind === "packages") {
        if (selection.kind === "studio-proposals" ? !proposalList : !packageList) return unavailable;
        const rows = await read<Awaited<ReturnType<AssetStudioWorkflowRepositoryPort["list"]>> |
          Awaited<ReturnType<AssetPackageRepositoryPort["listPackages"]>>>(() => selection.kind === "studio-proposals" ? proposalList!(workspaceId) : packageList!(workspaceId));
        if (!Array.isArray(rows) || rows.length > 128) fail();
        const cards = rows.map(row => {
          if (row.workspaceId !== workspaceId) fail();
          if ("workflowId" in row) return {kind: "studio-proposal", workflowId: row.workflowId, implementationDraftId: row.implementationDraftId,
            definitionRef: row.definitionRef, revision: row.revision, status: row.status};
          return {kind: "package", recordId: row.recordId, packageId: row.packageId, version: row.version,
            packageDigest: row.packageDigest, revision: row.revision, status: row.status};
        });
        const limit = selection.limit ?? HEADLESS_ASSET_TRUST_LIMIT;
        // Validate the entire bounded inventory before sorting or emitting any page.
        const validated: HeadlessAssetTrustCard[] = [];
        for (let index = 0; index < cards.length; index += HEADLESS_ASSET_TRUST_LIMIT) {
          const page = readHeadlessAssetTrustValue({...common, kind: selection.kind, items: cards.slice(index, index + HEADLESS_ASSET_TRUST_LIMIT)},
            {...request, input: {...request.input, selection: {kind: selection.kind, limit: HEADLESS_ASSET_TRUST_LIMIT}}});
          if (page.kind === "record") fail(); validated.push(...page.items);
        }
        const key = (row: HeadlessAssetTrustCard) => row.kind === "studio-proposal" ? row.workflowId : row.recordId;
        validated.sort((left, right) => key(left) < key(right) ? -1 : key(left) > key(right) ? 1 : 0);
        if (new Set(validated.map(key)).size !== validated.length) fail();
        const scopeTag = scopeHash([organizationId, actor.principalId, clientId, hostIncarnationId, workspaceId, selection.kind, limit]), viewDigest = scopeHash(validated);
        let offset = 0;
        if (selection.cursor !== undefined) {
          const cursor = readStrictPassiveRecord(JSON.parse(Buffer.from(selection.cursor, "base64url").toString("utf8")), ["version", "scopeTag", "viewDigest", "offset"]);
          if (Object.keys(cursor).length !== 4 || cursor.version !== 1 || cursor.scopeTag !== scopeTag ||
              Buffer.from(JSON.stringify(cursor)).toString("base64url") !== selection.cursor || !Number.isSafeInteger(cursor.offset) ||
              (cursor.offset as number) < 1 || (cursor.offset as number) >= validated.length || (cursor.offset as number) % limit !== 0) return stale;
          if (cursor.viewDigest !== viewDigest) return stale; offset = cursor.offset as number;
        }
        const next = offset + limit;
        value = {...common, kind: selection.kind, items: validated.slice(offset, next), ...(next < validated.length
          ? {nextCursor: Buffer.from(JSON.stringify({version: 1, scopeTag, viewDigest, offset: next})).toString("base64url")} : {})};
      } else if (selection.kind === "derived-draft") {
        if (!derivedRead || !releaseRead || !revocations) return unavailable;
        const raw = await read(() => derivedRead(workspaceId, selection.customizationId as never)); if (!raw) return notFound;
        const record = normalizeAssetDerivedCustomizationDraftRecord(raw);
        if (record.workspaceId !== workspaceId || record.customizationId !== selection.customizationId) return notFound;
        if (record.revision !== selection.expectedRevision) return stale;
        const release = await read(() => releaseRead(record.base.implementationReleaseId, workspaceId));
        if (!release || release.releaseId !== record.base.implementationReleaseId || !sameDefinition(release.definitionRef, record.base.definitionRef) ||
            release.workspaceId !== undefined && release.workspaceId !== workspaceId || release.organizationId !== undefined && release.organizationId !== organizationId ||
            release.sourceSnapshotId !== undefined && release.sourceSnapshotId !== record.base.sourceSnapshotId) return notFound;
        const revoked = await read(() => revocations([release.releaseId]));
        if (!Array.isArray(revoked) || revoked.length > 32 || revoked.some(item => item.releaseId !== release.releaseId || item.organizationId !== undefined && item.organizationId !== organizationId)) fail();
        value = {...common, kind: "record", summary: {kind: "derived-draft", customizationId: record.customizationId,
          definitionRef: record.derivedDefinitionRef, revision: record.revision, status: record.status,
          base: {definitionRef: record.base.definitionRef, implementationReleaseId: release.releaseId, sourceSnapshotId: record.base.sourceSnapshotId,
            sourceDigest: record.base.sourceArtifact.digest, revoked: revoked.length > 0}, ...(record.sourceOverlay ? {overlayDigest: record.sourceOverlay.artifact.digest} : {}),
          ...(record.review ? {review: {sourceSnapshotId: record.review.sourceSnapshotId, sourceDigest: record.review.sourceArtifact.digest,
            semanticPatchDigest: record.review.semanticPatchDigest, materializedFromRevision: record.review.materializedFromRevision}} : {}),
          ...(record.publication ? {publication: {definitionRef: record.publication.definitionRef, sourceSnapshotId: record.publication.sourceSnapshotId}} : {})}};
      } else if (selection.kind === "studio-proposal") {
        if (!proposalRead || !draftRead || !snapshotRead) return unavailable;
        const row = await read(() => proposalRead(workspaceId, selection.workflowId));
        if (!row || row.workspaceId !== workspaceId || row.workflowId !== selection.workflowId) return notFound;
        if (row.revision !== selection.expectedRevision) return stale;
        const draft = await read(() => draftRead(workspaceId, row.implementationDraftId));
        if (!draft || draft.workspaceId !== workspaceId || draft.draftId !== row.implementationDraftId || !sameDefinition(draft.definitionRef, row.definitionRef) ||
            row.proposalArtifact.digest !== row.proposalDigest || row.proposalArtifact.kind !== "source" ||
            row.planStepCount > 32 || row.fileCount > 64 || row.dependencyCount > 32 || row.status === "snapshotted" && !row.sourceSnapshotId) fail();
        if (row.sourceSnapshotId) {
          const source = await read(() => snapshotRead(workspaceId, row.sourceSnapshotId!));
          if (!source || source.workspaceId !== workspaceId || source.snapshotId !== row.sourceSnapshotId || source.draftId !== draft.draftId ||
              source.artifact.kind !== "source" || source.artifact.digest !== row.proposalDigest) fail();
        }
        value = {...common, kind: "record", summary: {kind: "studio-proposal", workflowId: row.workflowId, implementationDraftId: row.implementationDraftId,
          definitionRef: row.definitionRef, revision: row.revision, status: row.status, proposalDigest: row.proposalDigest, intentDigest: row.intentDigest,
          planStepCount: row.planStepCount, fileCount: row.fileCount, dependencyCount: row.dependencyCount, requestedCapabilities: row.requestedCapabilities,
          ...(row.sourceSnapshotId ? {sourceSnapshotId: row.sourceSnapshotId} : {})}};
      } else if (selection.kind === "implementation") {
        if (!releaseRead || !revocations) return unavailable;
        const row = await read(() => releaseRead(selection.releaseId as never, workspaceId));
        if (!row || row.releaseId !== selection.releaseId || !sameDefinition(row.definitionRef, selection.definitionRef) ||
            row.workspaceId !== undefined && row.workspaceId !== workspaceId || row.organizationId !== undefined && row.organizationId !== organizationId) return notFound;
        const revoked = await read(() => revocations([row.releaseId]));
        if (!Array.isArray(revoked) || revoked.length > 32 || revoked.some(item => item.releaseId !== row.releaseId || item.organizationId !== undefined && item.organizationId !== organizationId)) fail();
        let sourceDraftId: string | undefined;
        if (row.sourceSnapshotId) {
          if (!snapshotRead || !draftRead) return unavailable;
          const source = await read(() => snapshotRead(workspaceId, row.sourceSnapshotId!));
          if (!source || source.workspaceId !== workspaceId || source.snapshotId !== row.sourceSnapshotId || source.artifact.kind !== "source") fail();
          const draft = await read(() => draftRead(workspaceId, source.draftId));
          if (!draft || draft.workspaceId !== workspaceId || draft.draftId !== source.draftId || !sameDefinition(draft.definitionRef, row.definitionRef)) fail();
          sourceDraftId = source.draftId;
        }
        if (row.sourceBuildId) {
          if (!buildRead) return unavailable;
          const build = await read(() => buildRead(workspaceId, row.sourceBuildId!));
          if (!build || build.workspaceId !== workspaceId || build.buildId !== row.sourceBuildId || build.status !== "succeeded" ||
              build.sourceSnapshotId !== row.sourceSnapshotId || build.draftId !== sourceDraftId) fail();
        }
        value = {...common, kind: "record", summary: {kind: "implementation", releaseId: row.releaseId, definitionRef: row.definitionRef,
          version: row.version, status: row.status, declaredTrustLevel: row.trustLevel, packageDigest: row.packageDigest, revoked: revoked.length > 0,
          revocationIds: revoked.map(item => item.revocationId), ...(row.sourceSnapshotId ? {sourceSnapshotId: row.sourceSnapshotId} : {}),
          ...(row.sourceBuildId ? {sourceBuildId: row.sourceBuildId} : {}), facets: row.facets.map(facet => ({facetId: facet.facetId, kind: facet.kind,
            runtimeKind: facet.runtimeKind, requiredCapabilities: facet.requiredCapabilities, deploymentProfiles: facet.compatibility.deploymentProfiles}))}};
      } else if (selection.kind === "package-inspection") {
        if (!inspectionRead) return unavailable;
        const row = await read(() => inspectionRead(workspaceId, selection.inspectionId));
        if (!row || row.workspaceId !== workspaceId || row.inspectionId !== selection.inspectionId) return notFound;
        const inspection = row.summary;
        if (inspection.workspaceId !== workspaceId || inspection.inspectionId !== selection.inspectionId || inspection.packageDigest !== selection.packageDigest ||
            row.artifact.digest !== selection.packageDigest) return stale;
        value = {...common, kind: "record", summary: {kind: "package-inspection", inspectionId: row.inspectionId, packageDigest: inspection.packageDigest,
          definitionCount: inspection.definitionCount, implementationCount: inspection.implementationCount, entryCount: inspection.entryCount,
          expandedSizeBytes: inspection.expandedSizeBytes, signatureStatus: inspection.signatureStatus, provenanceStatus: inspection.provenanceStatus,
          sbomStatus: inspection.sbomStatus, declaredEligibility: inspection.eligibleForAdmission, requestedCapabilities: inspection.requestedCapabilities,
          deploymentProfiles: inspection.supportedDeploymentProfiles}};
      } else if (selection.kind === "package") {
        if (!packageRead) return unavailable;
        const row = await read(() => packageRead(workspaceId, selection.recordId));
        if (!row || row.workspaceId !== workspaceId || row.recordId !== selection.recordId) return notFound;
        if (row.packageDigest !== selection.packageDigest || row.artifact.digest !== row.packageDigest || row.revision !== selection.expectedRevision) return stale;
        value = {...common, kind: "record", summary: {kind: "package", recordId: row.recordId, packageId: row.packageId, version: row.version,
          packageDigest: row.packageDigest, revision: row.revision, status: row.status,
          ...(row.trustLevel ? {declaredTrustLevel: row.trustLevel} : {}), requestedCapabilities: row.requestedCapabilities}};
      } else return unavailable;
      const output = readHeadlessAssetTrustValue(value, request); freeze(output);
      if (!await allowed() || !current()) return forbidden;
      return {ok: true, operation: HEADLESS_ASSET_TRUST_OPERATION, value: output} as const;
    } catch {return denied || !current() ? forbidden : unavailable;}
  }
}
