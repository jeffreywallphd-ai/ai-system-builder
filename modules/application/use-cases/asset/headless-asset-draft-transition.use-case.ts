import {createHash} from "node:crypto";
import {types} from "node:util";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {headlessAssetDraftTransitionTarget, isDesktopHeadlessClientId, readHeadlessAssetDraftTransitionRequest,
  type HeadlessHostIncarnationId} from "../../../contracts/headless";
import {normalizeAssetStudioAssetDraftRecord} from "../../../contracts/asset-studio";
import {normalizeAssetDerivedCustomizationDraftRecord} from "../../../contracts/asset-authoring";
import {normalizeAssetImplementationArtifactDescriptor, normalizeAssetSourceSnapshotId} from "../../../contracts/asset-implementation";
import type {AssetReference} from "../../../contracts/asset";
import type {ApplicationRequestContext} from "../../ports/application-request-context";
import type {WorkspaceAssetAccessPort} from "../../ports/asset/workspace-asset-access.port";
import type {AssetDefinitionRepositoryPort} from "../../ports/asset";
import type {AssetStudioAssetDraftRepositoryPort} from "../../ports/asset-studio";
import type {AssetDerivedCustomizationRepositoryPort} from "../../ports/asset-authoring";
import type {AssetDerivedCustomizationTargetCatalogService} from "../../services/asset";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as method,
  freezeHeadlessAssetPlanningData as freeze} from "./headless-asset-planning-data";

interface Authority {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly context: ApplicationRequestContext;
  readonly clientId: string;
  readonly isCurrent: () => boolean;
  /** Original host policy covers Workspace read and Asset read/write. */
  readonly stillAllowed: () => Promise<boolean>;
}
const forbidden = {ok: false, code: "headless.forbidden"} as const;
const unavailable = {ok: false, code: "headless.unavailable"} as const;
const stale = {ok: false, code: "headless.stale"} as const;
const notFound = {ok: false, code: "headless.not-found"} as const;
const denied = Symbol("denied");
function fail(): never {throw new Error("Asset draft preparation is unavailable.");}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, child]) => [key, canonical(child)]));
  return value;
}
function fingerprint(value: unknown) {return "sha256:" + createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");}
function sameReference(a: AssetReference, b: AssetReference) {return a.kind === b.kind && a.id === b.id && a.version === b.version;}
/** Do not traverse or evaluate unselected backing resources/private fields. */
function select(value: unknown, fields: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || types.isProxy(value) || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail();
  const result: Record<string, unknown> = {};
  for (const key of fields) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field) {if (key in value) fail(); continue;}
    if (!("value" in field) || !field.enumerable) fail();
    result[key] = field.value;
  }
  return copy(result) as Record<string, unknown>;
}

/** Private metadata-only preparation. Original review/publication owners must
 * reprepare in their owned transaction and verify source before any effect.
 * This component adds no write, approval, publication or runtime capability. */
export class PrepareHeadlessAssetDraftTransitionUseCase {
  constructor(private readonly d: {readonly organizationId: OrganizationId; readonly workspaceAccess: WorkspaceAssetAccessPort;
    readonly definitions: Pick<AssetDefinitionRepositoryPort, "getDefinition">;
    readonly studio: Pick<AssetStudioAssetDraftRepositoryPort, "read">;
    readonly customizations: Pick<AssetDerivedCustomizationRepositoryPort, "read">;
    readonly targets: Pick<AssetDerivedCustomizationTargetCatalogService, "read">}) {}

  async execute(raw: unknown, authority: Authority) {
    let current = () => false;
    try {
      if (types.isProxy(authority)) return forbidden;
      const captured = readStrictPassiveRecord(authority, ["hostIncarnationId", "context", "clientId", "isCurrent", "stillAllowed"]);
      if (types.isProxy(captured.context)) return forbidden;
      const context = captured.context, actor = readStrictPassiveRecord(context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
      const {hostIncarnationId, clientId, isCurrent, stillAllowed} = captured;
      const organizationId = this.d.organizationId;
      if (!isOrganizationId(organizationId) || actor.organizationId !== organizationId || !isDesktopHeadlessClientId(clientId)
          || typeof actor.principalId !== "string" || !actor.principalId || actor.principalId.length > 160 || /[\u0000-\u001f\u007f]/.test(actor.principalId)
          || hasKnownPassiveCredential(actor.principalId) || typeof isCurrent !== "function" || types.isProxy(isCurrent)
          || typeof stillAllowed !== "function" || types.isProxy(stillAllowed)) return forbidden;
      let decoded: ReturnType<typeof readHeadlessAssetDraftTransitionRequest>;
      try {decoded = readHeadlessAssetDraftTransitionRequest(copy(raw), hostIncarnationId as HeadlessHostIncarnationId);}
      catch {return {ok: false, code: "headless.invalid-request"} as const;}
      if (!decoded.ok) return decoded;
      const request = decoded.request; freeze(request);
      const {workspaceId, change} = request.input, target = headlessAssetDraftTransitionTarget(request);
      if (workspaceId !== actor.workspaceId) return forbidden;
      const fence = method<Authority["isCurrent"]>(authority, "isCurrent"), policy = method<Authority["stillAllowed"]>(authority, "stillAllowed");
      const access = method<WorkspaceAssetAccessPort["authorize"]>(this.d.workspaceAccess, "authorize");
      const readStudio = method<AssetStudioAssetDraftRepositoryPort["read"]>(this.d.studio, "read");
      const readDerived = method<AssetDerivedCustomizationRepositoryPort["read"]>(this.d.customizations, "read");
      const readDefinition = method<AssetDefinitionRepositoryPort["getDefinition"]>(this.d.definitions, "getDefinition");
      const readTarget = method<AssetDerivedCustomizationTargetCatalogService["read"]>(this.d.targets, "read");
      if (!fence || !policy || !access || !readStudio || !readDerived || !readDefinition || !readTarget) return unavailable;
      const same = () => {
        if (types.isProxy(authority) || types.isProxy(context)) return false;
        const now = readStrictPassiveRecord(authority, ["hostIncarnationId", "context", "clientId", "isCurrent", "stillAllowed"]);
        const who = readStrictPassiveRecord(context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
        return this.d.organizationId === organizationId && now.hostIncarnationId === hostIncarnationId && now.clientId === clientId && now.context === context
          && now.isCurrent === isCurrent && now.stillAllowed === stillAllowed && who.organizationId === organizationId
          && who.principalId === actor.principalId && who.workspaceId === workspaceId;
      };
      current = () => {
        try {
          if (!same()) return false; const value: unknown = fence();
          if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
          return value === true && same();
        } catch {return false;}
      };
      const permitted = async () => {
        try {
          if (!current() || await policy() !== true || !current()) return false;
          for (const scope of ["asset:read", "asset:write"] as const) {
            const result: unknown = await access(workspaceId, "headless:prepare-asset-draft-transition", scope);
            if (result !== undefined || !current()) return false;
          }
          return await policy() === true && current();
        } catch {return false;}
      };
      const read = async <T, U>(get: () => Promise<T>, capture: (value: T) => U): Promise<U> => {
        if (!await permitted() || !current()) throw denied;
        let value: T;
        try {value = await get();}
        catch (error) {if (!await permitted() || !current()) throw denied; throw error;}
        if (!current()) throw denied;
        const result = capture(value); freeze(result);
        if (!await permitted() || !current()) throw denied;
        return result;
      };
      const observe = async () => {
        const record = target.kind === "studio"
          ? await read(() => readStudio(workspaceId, target.draftId), value => value === undefined ? null : normalizeAssetStudioAssetDraftRecord(copy(value) as never))
          : await read(() => readDerived(workspaceId, target.customizationId), value => value === undefined ? null : normalizeAssetDerivedCustomizationDraftRecord(copy(value) as never));
        if (record && (record.workspaceId !== workspaceId || (target.kind === "studio"
          ? !("draftId" in record) || record.draftId !== target.draftId : !("customizationId" in record) || record.customizationId !== target.customizationId))) fail();
        const definitionRef = record && "definitionRef" in record ? record.definitionRef
          : record && "derivedDefinitionRef" in record ? record.derivedDefinitionRef : undefined;
        // Bind existing definition content privately. The original publication
        // owner still decides exact source equality and verifies immutable bytes.
        const definition = definitionRef ? await read(() => readDefinition(definitionRef), value => {
          if (value === undefined) return null;
          const body = copy(value) as Record<string, unknown>;
          if (!body || body.definitionId !== definitionRef.id || body.version !== definitionRef.version) fail();
          return body;
        }) : null;
        const base = record && "base" in record ? record.base : undefined;
        const baseSnapshot = base ? await read(() => readTarget({workspaceId, definitionRef: base.definitionRef, implementationReleaseId: base.implementationReleaseId}), value => {
          if (!value) return null;
          const selected = select(value, ["workspaceId", "definitionRef", "implementationReleaseId", "baseSourceSnapshotId", "baseSourceArtifact", "sourceKind", "trustLevel", "eligibility", "definition"]);
          const ref = selected.definitionRef as AssetReference, definition = selected.definition as {definitionId?: unknown; version?: unknown} | undefined;
          const eligibility = readStrictPassiveRecord(selected.eligibility, ["eligible", "code", "message"]);
          if (selected.workspaceId !== workspaceId || !ref || !sameReference(ref, base.definitionRef) || selected.implementationReleaseId !== base.implementationReleaseId
              || !definition || definition.definitionId !== ref.id || definition.version !== ref.version) fail();
          if (eligibility.eligible !== true || eligibility.code !== "eligible") return null;
          selected.baseSourceSnapshotId = normalizeAssetSourceSnapshotId(selected.baseSourceSnapshotId as string);
          selected.baseSourceArtifact = normalizeAssetImplementationArtifactDescriptor(selected.baseSourceArtifact as never);
          return selected;
        }) : null;
        return {record, definitionRef, definition, base: baseSnapshot};
      };
      const observed = await observe();
      if (!observed.record) return notFound;
      if (observed.record.revision !== change.expectedRevision || observed.record.status === "published" || observed.record.status === "abandoned") return stale;
      const publishing = change.kind === "publish-studio" || change.kind === "publish-derived";
      if (publishing && (observed.record.status !== "reviewed" || !observed.record.review)) return stale;
      // Preserve the original Studio review collision rule. Derived review has
      // no such extra rule; its original publication owner checks source equality.
      if (change.kind === "review-studio" && observed.definition !== null) return stale;
      if (target.kind === "derived") {
        if (!observed.base) return stale;
        if (observed.record && "base" in observed.record && (observed.record.base.sourceSnapshotId !== observed.base.baseSourceSnapshotId ||
            fingerprint(observed.record.base.sourceArtifact) !== fingerprint(observed.base.baseSourceArtifact))) return stale;
      }
      const sourceFingerprint = fingerprint({domain: "headless-asset-draft-transition-source-v1", organizationId, workspaceId, target, transition: change.kind, observed});
      if (request.input.sourceFingerprint !== undefined && request.input.sourceFingerprint !== sourceFingerprint) return stale;
      if (fingerprint(await observe()) !== fingerprint(observed)) return stale;
      const prepared = {request, target: {...target, definitionRef: observed.definitionRef!, ...(observed.record ? {revision: observed.record.revision} : {})},
        sourceFingerprint, proposalDigest: fingerprint({request, sourceFingerprint}), requiredScopes: ["workspace:read", "asset:read", "asset:write"] as const,
        effects: "none" as const, approval: "required" as const, reviewValidation: "not-checked" as const, executionReadiness: "not-checked" as const};
      freeze(prepared);
      if (!await permitted() || !current()) return forbidden;
      return {ok: true, prepared} as const;
    } catch (error) {return error === denied || !current() ? forbidden : unavailable;}
  }
}
