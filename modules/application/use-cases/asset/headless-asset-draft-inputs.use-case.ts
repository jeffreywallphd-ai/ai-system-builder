import type {PrepareHeadlessAssetDraftTransitionUseCase} from "./headless-asset-draft-transition.use-case";
import {createHash} from "node:crypto";
import {types} from "node:util";
import {readStrictPassiveRecord, hasKnownPassiveCredential} from "../../../contracts/shared";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {isDesktopHeadlessClientId, headlessAssetDraftChangeTarget, readHeadlessAssetDraftReadRequest, readHeadlessAssetDraftInputs,
  readHeadlessPreparedAssetDraftChange, readHeadlessPreparedAssetDraftTransition, headlessAssetDraftTransitionTarget, HEADLESS_ASSET_DRAFT_INPUT_LIMIT, type HeadlessAssetDraftInputsRequest} from "../../../contracts/headless";
import {normalizeAssetStudioAssetDraftRecord, type AssetStudioAssetDraftRecord} from "../../../contracts/asset-studio";
import {normalizeAssetDerivedCustomizationDraftRecord, type AssetDerivedCustomizationDraftRecord} from "../../../contracts/asset-authoring";
import type {WorkspaceAssetAccessPort} from "../../ports/asset/workspace-asset-access.port";
import type {AssetStudioAssetDraftRepositoryPort} from "../../ports/asset-studio";
import type {AssetDerivedCustomizationRepositoryPort} from "../../ports/asset-authoring";
import type {AssetDerivedCustomizationTargetCatalogService} from "../../services/asset";
import type {PrepareHeadlessAssetDraftChangeUseCase} from "./headless-asset-draft-change.use-case";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as method, freezeHeadlessAssetPlanningData as freeze} from "./headless-asset-planning-data";

type Authority = Parameters<PrepareHeadlessAssetDraftChangeUseCase["execute"]>[1];
const forbidden = {ok: false, code: "headless.forbidden"} as const, unavailable = {ok: false, code: "headless.unavailable"} as const;
function fail(): never {throw new Error("Asset draft inputs are unavailable.");}
const sum = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
function originalCursor(value: unknown): string {
  if (typeof value !== "string" || !/^[1-9][0-9]{0,15}$/.test(value) || !Number.isSafeInteger(Number(value))) fail(); return value;
}
function pageCursor(value: string | undefined, scopeTag: string) {
  if (value === undefined) return undefined;
  const row = readStrictPassiveRecord(JSON.parse(Buffer.from(value, "base64url").toString("utf8")), ["version", "scopeTag", "cursor"]);
  if (Object.keys(row).length !== 3 || row.version !== 1 || row.scopeTag !== scopeTag || Buffer.from(JSON.stringify(row)).toString("base64url") !== value) fail();
  return originalCursor(row.cursor);
}
function nextCursor(value: unknown, scopeTag: string) {
  return value === undefined ? {} : {nextCursor: Buffer.from(JSON.stringify({version: 1, scopeTag, cursor: originalCursor(value)})).toString("base64url")};
}
function summary(value: AssetStudioAssetDraftRecord | AssetDerivedCustomizationDraftRecord) {
  const selected = "draftId" in value ? {kind: "studio" as const, draftId: value.draftId, definitionRef: value.definitionRef}
    : {kind: "derived" as const, customizationId: value.customizationId, definitionRef: value.derivedDefinitionRef};
  return {...selected, workspaceId: value.workspaceId, revision: value.revision, updatedAt: value.updatedAt, draftStatus: value.status,
    ...(value.provenance.authorship === undefined ? {} : {authorship: value.provenance.authorship})};
}
export function captureHeadlessAssetDraftReadRequest(value: unknown, host: Authority["hostIncarnationId"]) {
  try {return readHeadlessAssetDraftReadRequest(copy(value), host);} catch {return {ok: false, code: "headless.invalid-request"} as const;}
}
/** Original scoped metadata readers only. Full saved semantic/source values
 * remain private. Preparation requires the original read/write policy and
 * does not grant approval or mutate a draft. */
export class ReadHeadlessAssetDraftInputsUseCase {
  constructor(private readonly d: {readonly organizationId: OrganizationId; readonly workspaceAccess: WorkspaceAssetAccessPort;
    readonly studio: Pick<AssetStudioAssetDraftRepositoryPort, "list" | "read">;
    readonly customizations: Pick<AssetDerivedCustomizationRepositoryPort, "list" | "read">;
    readonly targets: Pick<AssetDerivedCustomizationTargetCatalogService, "list">;
    readonly prepareChange: Pick<PrepareHeadlessAssetDraftChangeUseCase, "execute">;
    readonly prepareTransition?: Pick<PrepareHeadlessAssetDraftTransitionUseCase, "execute">}) {}
  async execute(raw: unknown, authority: Authority) {
    let current = () => false;
    try {
      if (types.isProxy(authority)) return forbidden;
      const captured = readStrictPassiveRecord(authority, ["hostIncarnationId", "context", "clientId", "isCurrent", "stillAllowed"]);
      if (types.isProxy(captured.context)) return forbidden;
      const context = captured.context, actor = readStrictPassiveRecord(context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
      const organizationId = this.d.organizationId, {hostIncarnationId, clientId, isCurrent, stillAllowed} = captured;
      if (!isOrganizationId(organizationId) || actor.organizationId !== organizationId || !isDesktopHeadlessClientId(clientId) ||
          typeof actor.principalId !== "string" || !actor.principalId || actor.principalId !== actor.principalId.trim() || actor.principalId.length > 160 ||
          /[\u0000-\u001f\u007f]/.test(actor.principalId) || hasKnownPassiveCredential(actor.principalId) ||
          typeof isCurrent !== "function" || types.isProxy(isCurrent) || typeof stillAllowed !== "function" || types.isProxy(stillAllowed)) return forbidden;
      const parsed = captureHeadlessAssetDraftReadRequest(raw, hostIncarnationId as Authority["hostIncarnationId"]);
      if (!parsed.ok) return parsed;
      const request = parsed.request; freeze(request); const {workspaceId} = request.input;
      if (workspaceId !== actor.workspaceId) return forbidden;
      const fence = method<Authority["isCurrent"]>(authority, "isCurrent"), policy = method<Authority["stillAllowed"]>(authority, "stillAllowed"),
        access = method<WorkspaceAssetAccessPort["authorize"]>(this.d.workspaceAccess, "authorize"),
        studioList = method<AssetStudioAssetDraftRepositoryPort["list"]>(this.d.studio, "list"), studioRead = method<AssetStudioAssetDraftRepositoryPort["read"]>(this.d.studio, "read"),
        derivedList = method<AssetDerivedCustomizationRepositoryPort["list"]>(this.d.customizations, "list"), derivedRead = method<AssetDerivedCustomizationRepositoryPort["read"]>(this.d.customizations, "read"),
        targets = method<AssetDerivedCustomizationTargetCatalogService["list"]>(this.d.targets, "list"), prepare = method<PrepareHeadlessAssetDraftChangeUseCase["execute"]>(this.d.prepareChange, "execute");
      const transition = method<PrepareHeadlessAssetDraftTransitionUseCase["execute"]>(this.d.prepareTransition, "execute");
      if (!fence || !policy || !access || !studioList || !studioRead || !derivedList || !derivedRead || !targets || !prepare) return unavailable;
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
        try {
          if (!current() || await policy() !== true || !current()) return false;
          const scopes = request.operation !== "assets.draft-inputs" ? ["asset:read", "asset:write"] as const : ["asset:read"] as const;
          for (const scope of scopes) if (await access(workspaceId, `headless:${request.operation}`, scope) !== undefined || !current()) return false;
          return await policy() === true && current();
        } catch {return false;}
      };
      if (!await allowed() || !current()) return forbidden;
      if (request.operation === "assets.prepare-draft-transition") {
        if (!transition) return unavailable;
        const raw = await transition({...request, operation: "assets.transition-draft"}, authority);
        if (!current()) return forbidden; const prepared = copy(raw) as typeof raw;
        if (!prepared.ok) {
          if (!await allowed() || !current()) return forbidden;
          return prepared.code === "headless.not-found" || prepared.code === "headless.stale" || prepared.code === "headless.forbidden" ? {ok: false, code: prepared.code} as const : unavailable;
        }
        const value = readHeadlessPreparedAssetDraftTransition({workspaceId, target: headlessAssetDraftTransitionTarget(prepared.prepared.request),
          proposal: {operation: "assets.transition-draft", idempotencyKey: request.input.idempotencyKey,
            change: prepared.prepared.request.input.change, sourceFingerprint: prepared.prepared.sourceFingerprint},
          requiredScopes: ["workspace:read", "asset:read", "asset:write"], approval: "required", reviewValidation: "not-checked",
          effects: "none", executionReadiness: "not-checked"}, request);
        freeze(value); if (!await allowed() || !current()) return forbidden;
        return {ok: true, operation: request.operation, value} as const;
      }
      if (request.operation === "assets.prepare-draft-change") {
        const raw = await prepare({...request, operation: "assets.change-draft"}, authority);
        if (!current()) return forbidden; const prepared = copy(raw) as typeof raw;
        if (!prepared.ok) {
          if (!await allowed() || !current()) return forbidden;
          return prepared.code === "headless.not-found" || prepared.code === "headless.stale" || prepared.code === "headless.forbidden" ? {ok: false, code: prepared.code} as const : unavailable;
        }
        const value = readHeadlessPreparedAssetDraftChange({workspaceId, target: headlessAssetDraftChangeTarget(prepared.prepared.request),
          proposal: {operation: "assets.change-draft", idempotencyKey: prepared.prepared.request.input.idempotencyKey,
            change: prepared.prepared.request.input.change, sourceFingerprint: prepared.prepared.sourceFingerprint},
          requiredScopes: prepared.prepared.requiredScopes, approval: "required", effects: "none", executionReadiness: "not-checked"}, request);
        freeze(value); if (!await allowed() || !current()) return forbidden; return {ok: true, operation: request.operation, value} as const;
      }
      const selection = request.input.selection, common = {workspaceId, effects: "none", executionReadiness: "not-checked"} as const;
      let projected: unknown;
      if (selection.kind === "studio-draft" || selection.kind === "derived-draft") {
        const raw = selection.kind === "studio-draft" ? await studioRead(workspaceId, selection.draftId) : await derivedRead(workspaceId, selection.customizationId);
        if (!current()) return forbidden;
        const record = raw === undefined ? undefined : selection.kind === "studio-draft" ? normalizeAssetStudioAssetDraftRecord(copy(raw) as never) : normalizeAssetDerivedCustomizationDraftRecord(copy(raw) as never);
        if (!await allowed() || !current()) return forbidden;
        if (!record) return {ok: false, code: "headless.not-found"} as const;
        projected = {...common, kind: selection.kind, draft: summary(record)};
      } else {
        const limit = selection.limit ?? HEADLESS_ASSET_DRAFT_INPUT_LIMIT, scopeTag = sum([organizationId, actor.principalId, clientId, hostIncarnationId, workspaceId, selection.kind, limit]);
        const cursor = pageCursor(selection.cursor, scopeTag);
        if (selection.kind === "bases") {
          const raw = await targets({workspaceId, limit, cursor, eligibility: "eligible"});
          if (!current()) return forbidden;
          const page = readStrictPassiveRecord(copy(raw), ["targets", "nextCursor"]);
          if (!Array.isArray(page.targets) || page.targets.length > limit) fail();
          const bases = page.targets.map(value => {
            const row = value as typeof raw.targets[number];
            if (row.workspaceId !== workspaceId || row.eligibility?.eligible !== true || row.eligibility.code !== "eligible") fail();
            return {definitionRef: row.definitionRef, implementationReleaseId: row.implementationReleaseId};
          });
          projected = {...common, kind: "bases", bases, ...nextCursor(page.nextCursor, scopeTag)};
        } else {
          const raw = selection.kind === "studio-drafts" ? await studioList({workspaceId, limit, cursor}) : await derivedList({workspaceId, limit, cursor});
          if (!current()) return forbidden;
          const page = readStrictPassiveRecord(copy(raw), ["records", "nextCursor"]);
          if (!Array.isArray(page.records) || page.records.length > limit) fail();
          const drafts = page.records.map(value => summary(selection.kind === "studio-drafts" ? normalizeAssetStudioAssetDraftRecord(value as never) : normalizeAssetDerivedCustomizationDraftRecord(value as never)));
          projected = {...common, kind: selection.kind, drafts, ...nextCursor(page.nextCursor, scopeTag)};
        }
      }
      const value = readHeadlessAssetDraftInputs(projected, request); freeze(value);
      if (!await allowed() || !current()) return forbidden; return {ok: true, operation: request.operation, value} as const;
    } catch {return !current() ? forbidden : unavailable;}
  }
}
