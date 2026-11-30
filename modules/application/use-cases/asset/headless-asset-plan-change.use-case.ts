import {createHash} from "node:crypto";
import {types} from "node:util";
import {readStrictPassiveRecord, hasKnownPassiveCredential} from "../../../contracts/shared";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {isDesktopHeadlessClientId} from "../../../contracts/headless/desktop-headless-pairing";
import {readHeadlessAssetReference} from "../../../contracts/headless/headless-asset-metadata";
import {readHeadlessAssetPlanChangeRequest, headlessAssetPlanChangeTarget} from "../../../contracts/headless/headless-asset-plan-change";
import {normalizeAssetCompositionPlan, normalizeUpdateCompositionNodeRoleCommand, type AssetCompositionPlan,
  type UpdateCompositionNodeRoleCommand} from "../../../contracts/asset-composition";
import {normalizeEffectiveAssetProjectionRecord, type EffectiveAssetProjectionRecord, type EffectiveAssetProjectionId} from "../../../contracts/effective-asset-projections";
import type {HeadlessHostIncarnationId} from "../../../contracts/headless/headless-protocol";
import type {ApplicationRequestContext} from "../../ports/application-request-context";
import type {WorkspaceAssetAccessPort} from "../../ports/asset/workspace-asset-access.port";
import type {AssetCompositionPlanRepositoryPort} from "../../ports/asset-composition";
import type {EffectiveAssetProjectionRepositoryPort} from "../../ports/effective-asset-projections";
import {validateProjectionForSelection} from "../asset-composition/asset-composition-projection-selection.service";
import {guardSimpleCompositionRelationship} from "../asset-composition/asset-composition-simple-relationship-guard.service";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as method, freezeHeadlessAssetPlanningData as freeze} from "./headless-asset-planning-data";

interface Authority {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly context: ApplicationRequestContext;
  readonly clientId: string;
  readonly isCurrent: () => boolean;
  /** Original live host policy must cover Workspace read and Asset read/write. */
  readonly stillAllowed: () => Promise<boolean>;
}

/** Narrow application command for the existing role contract. It cannot accept
 * replacement plan records, status, provenance or runtime configuration. */
export class UpdateHeadlessCompositionNodeRoleUseCase {
  constructor(private readonly d: {readonly repository: AssetCompositionPlanRepositoryPort;
    readonly workspaceAccess: WorkspaceAssetAccessPort; readonly now: () => string}) {}
  async execute(raw: UpdateCompositionNodeRoleCommand): Promise<AssetCompositionPlan | undefined> {
    try {
      const c = normalizeUpdateCompositionNodeRoleCommand(raw);
      await this.d.workspaceAccess.authorize(c.targetWorkspaceId, "asset-composition:update-node-role", "asset:write");
      const saved = await this.d.repository.readAssetCompositionPlanRecord(c.targetWorkspaceId, c.planId);
      if (!saved || saved.status === "archived" || !saved.nodes.some(node => node.nodeId === c.nodeId)) return;
      const at = this.d.now();
      return await this.d.repository.updateAssetCompositionPlanRecord(normalizeAssetCompositionPlan({...saved,
        nodes: saved.nodes.map(node => node.nodeId === c.nodeId ? {...node, role: c.role, updatedAt: at} : node), updatedAt: at}));
    } catch {return;}
  }
}
const forbidden = {ok: false, code: "headless.forbidden"} as const, unavailable = {ok: false, code: "headless.unavailable"} as const;
const stale = {ok: false, code: "headless.stale"} as const, notFound = {ok: false, code: "headless.not-found"} as const;
function fail(): never {throw new Error("Asset plan preparation is unavailable.");}
/** Private canonical JSON only. Input has already passed bounded Node capture. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, child]) => [key, canonical(child)]));
  return value;
}
function fingerprint(value: unknown) {return "sha256:" + createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");}
function plan(value: unknown, workspaceId: string, planId: string) {
  const saved = normalizeAssetCompositionPlan(copy(value) as AssetCompositionPlan);
  if (saved.targetWorkspaceId !== workspaceId || saved.planId !== planId || saved.nodes.length > 64 || saved.selectedProjections.length > 64 || saved.relationships.length > 128) fail();
  return saved;
}
function projection(value: unknown, workspaceId: string, projectionId: string) {
  const saved = normalizeEffectiveAssetProjectionRecord(copy(value) as EffectiveAssetProjectionRecord);
  if (saved.targetWorkspaceId !== workspaceId || saved.projectionId !== projectionId || saved.target.targetWorkspaceId !== workspaceId || saved.source.targetWorkspaceId !== workspaceId) fail();
  return saved;
}

/** Private passive compiler. It has no approval, transaction or effect port.
 * An approved-step owner must independently recompile under its transaction,
 * compare this exact source fingerprint and execute original plan use cases. */
export class PrepareHeadlessAssetPlanChangeUseCase {
  constructor(private readonly dependencies: {readonly organizationId: OrganizationId; readonly workspaceAccess: WorkspaceAssetAccessPort;
    readonly plans: Pick<AssetCompositionPlanRepositoryPort, "readAssetCompositionPlanRecord">;
    readonly projections: Pick<EffectiveAssetProjectionRepositoryPort, "readEffectiveAssetProjectionRecord">}) {}

  async execute(raw: unknown, authority: Authority) {
    let current = () => false;
    try {
      if (types.isProxy(authority)) return forbidden;
      const captured = readStrictPassiveRecord(authority, ["hostIncarnationId", "context", "clientId", "isCurrent", "stillAllowed"]);
      if (types.isProxy(captured.context)) return forbidden;
      const context = captured.context, actor = readStrictPassiveRecord(context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
      const {hostIncarnationId, clientId, isCurrent, stillAllowed} = captured;
      const organizationId = this.dependencies.organizationId;
      if (!isOrganizationId(organizationId) || actor.organizationId !== organizationId || !isDesktopHeadlessClientId(clientId)
          || typeof actor.principalId !== "string" || !actor.principalId || actor.principalId.length > 160 || /[\u0000-\u001f\u007f]/.test(actor.principalId)
          || hasKnownPassiveCredential(actor.principalId) || typeof isCurrent !== "function" || types.isProxy(isCurrent)
          || typeof stillAllowed !== "function" || types.isProxy(stillAllowed)) return forbidden;
      let decoded: ReturnType<typeof readHeadlessAssetPlanChangeRequest>;
      try {decoded = readHeadlessAssetPlanChangeRequest(copy(raw), hostIncarnationId as HeadlessHostIncarnationId);} catch {return {ok: false, code: "headless.invalid-request"} as const;}
      if (!decoded.ok) return decoded;
      const request = decoded.request; freeze(request);
      const {workspaceId, change} = request.input, targetPlanId = headlessAssetPlanChangeTarget(request);
      if (workspaceId !== actor.workspaceId) return forbidden;
      const fence = method<Authority["isCurrent"]>(authority, "isCurrent"), policy = method<Authority["stillAllowed"]>(authority, "stillAllowed");
      const access = method<WorkspaceAssetAccessPort["authorize"]>(this.dependencies.workspaceAccess, "authorize");
      const readPlan = method<AssetCompositionPlanRepositoryPort["readAssetCompositionPlanRecord"]>(this.dependencies.plans, "readAssetCompositionPlanRecord");
      const readProjection = method<EffectiveAssetProjectionRepositoryPort["readEffectiveAssetProjectionRecord"]>(this.dependencies.projections, "readEffectiveAssetProjectionRecord");
      if (!fence || !policy || !access || !readPlan || !readProjection) return unavailable;
      const same = () => {
        if (types.isProxy(authority) || types.isProxy(context)) return false;
        const now = readStrictPassiveRecord(authority, ["hostIncarnationId", "context", "clientId", "isCurrent", "stillAllowed"]);
        const who = readStrictPassiveRecord(context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
        return now.hostIncarnationId === hostIncarnationId && now.clientId === clientId && now.context === context && now.isCurrent === isCurrent && now.stillAllowed === stillAllowed
          && who.organizationId === organizationId && who.principalId === actor.principalId && who.workspaceId === workspaceId;
      };
      current = () => {
        try {if (!same()) return false; const value: unknown = fence();
          if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
          return value === true && same();
        } catch {return false;}
      };
      const permitted = async () => {
        try {
          if (!current() || await policy() !== true || !current()) return false;
          for (const scope of ["asset:read", "asset:write"] as const) {
            const result: unknown = await access(workspaceId, "headless:prepare-asset-plan-change", scope);
            if (result !== undefined || !current()) return false;
          }
          return await policy() === true && current();
        } catch {return false;}
      };
      if (!await permitted() || !current()) return forbidden;
      const original = await readPlan(workspaceId, targetPlanId);
      if (!current()) return forbidden;
      const saved = original === undefined ? undefined : plan(original, workspaceId, targetPlanId);
      if (!await permitted() || !current()) return forbidden;
      const creates = change.kind === "create" || change.kind === "build";
      if (creates ? saved !== undefined : saved === undefined) return creates ? stale : notFound;
      if (saved?.status === "archived") return stale;
      if (saved) {
        if (change.kind === "select-projection" && saved.selectedProjections.some(value => value.projectionId === change.projectionId)) return stale;
        if (change.kind === "remove-projection" && !saved.selectedProjections.some(value => value.projectionId === change.projectionId)) return notFound;
        if (change.kind === "set-role" && !saved.nodes.some(node => node.nodeId === change.nodeId)) return notFound;
        if (change.kind === "disconnect" && !saved.relationships.some(edge => edge.relationshipId === change.relationshipId)) return notFound;
        if (change.kind === "connect") {
          const sourceNode = saved.nodes.find(node => node.nodeId === change.sourceNodeId), targetNode = saved.nodes.find(node => node.nodeId === change.targetNodeId);
          if (!sourceNode || !targetNode) return notFound;
          if (!guardSimpleCompositionRelationship({plan: saved, sourceNode, targetNode, relationshipKind: change.relationshipKind}).ok) return stale;
        }
      }
      const ids: readonly EffectiveAssetProjectionId[] = change.kind === "build" ? change.assets.map(asset => asset.projectionId) : change.kind === "select-projection" ? [change.projectionId]
        : change.kind === "validate" ? [...new Set(saved!.selectedProjections.map(value => value.projectionId))] : [];
      const observed: {projectionId: EffectiveAssetProjectionId; record: EffectiveAssetProjectionRecord | null}[] = [];
      for (const projectionId of ids) {
        if (!await permitted() || !current()) return forbidden;
        const rawProjection = await readProjection(workspaceId, projectionId);
        if (!current()) return forbidden;
        const value = rawProjection === undefined ? null : projection(rawProjection, workspaceId, projectionId);
        if (!await permitted() || !current()) return forbidden;
        if ((change.kind === "select-projection" || change.kind === "build") && (!value || validateProjectionForSelection(value))) return stale;
        observed.push({projectionId, record: value});
      }
      const source = {organizationId, principalId: actor.principalId, clientId, hostIncarnationId, workspaceId, targetPlanId, plan: saved ?? null, projections: observed};
      const sourceFingerprint = fingerprint(source);
      if (request.input.sourceFingerprint !== undefined && request.input.sourceFingerprint !== sourceFingerprint) return stale;
      // Original rereads catch adapter/state drift; transaction/commit qualification
      // remains with the later approved-step owner, not this passive component.
      if (!await permitted() || !current()) return forbidden;
      const latestRaw = await readPlan(workspaceId, targetPlanId);
      if (!current()) return forbidden;
      const latest = latestRaw === undefined ? null : plan(latestRaw, workspaceId, targetPlanId);
      if (!await permitted() || !current()) return forbidden;
      if (fingerprint(latest) !== fingerprint(saved ?? null)) return stale;
      for (const row of observed) {
        if (!await permitted() || !current()) return forbidden;
        const latestRawProjection = await readProjection(workspaceId, row.projectionId);
        if (!current()) return forbidden;
        const value = latestRawProjection === undefined ? null : projection(latestRawProjection, workspaceId, row.projectionId);
        if (!await permitted() || !current()) return forbidden;
        if (fingerprint(value) !== fingerprint(row.record)) return stale;
      }
      const prepared = {request, targetPlanId, sourceFingerprint, proposalDigest: fingerprint({request, sourceFingerprint}),
        ...(saved ? {planStatus: saved.status, planUpdatedAt: saved.updatedAt} : {}),
        projections: observed.map(row => ({projectionId: row.projectionId, status: row.record?.status ?? "missing",
          ...(row.record ? {effectiveAssetReference: readHeadlessAssetReference({kind: row.record.effectiveAssetReference.kind, id: row.record.effectiveAssetReference.id,
            ...(row.record.effectiveAssetReference.version === undefined ? {} : {version: row.record.effectiveAssetReference.version})})} : {})})),
        requiredScopes: ["workspace:read", "asset:read", "asset:write"] as const,
        effects: "none" as const, executionReadiness: "not-checked" as const, approval: "required" as const};
      freeze(prepared);
      if (!await permitted() || !current()) return forbidden;
      return {ok: true, prepared} as const;
    } catch {return current() ? unavailable : forbidden;}
  }
}
