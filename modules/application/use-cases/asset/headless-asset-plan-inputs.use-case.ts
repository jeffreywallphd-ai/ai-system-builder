import {createHash} from "node:crypto";
import {types} from "node:util";
import {readStrictPassiveRecord, hasKnownPassiveCredential} from "../../../contracts/shared";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {isDesktopHeadlessClientId} from "../../../contracts/headless";
import {normalizeAssetCompositionPlan, type AssetCompositionPlan} from "../../../contracts/asset-composition";
import {normalizeEffectiveAssetProjectionRecord} from "../../../contracts/effective-asset-projections";
import {readHeadlessAssetPlanningReadRequest, readHeadlessAssetPlanInputs, readHeadlessPreparedAssetPlanChange,
  HEADLESS_ASSET_PLAN_INPUT_LIMIT, type HeadlessAssetPlanInputsRequest} from "../../../contracts/headless";
import type {ListAssetCompositionPlansUseCase, ReadAssetCompositionPlanUseCase} from "../asset-composition";
import type {EffectiveAssetProjectionRepositoryPort} from "../../ports/effective-asset-projections";
import type {WorkspaceAssetAccessPort} from "../../ports/asset/workspace-asset-access.port";
import type {PrepareHeadlessAssetPlanChangeUseCase} from "./headless-asset-plan-change.use-case";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as method,
  freezeHeadlessAssetPlanningData as freeze} from "./headless-asset-planning-data";

type Authority = Parameters<PrepareHeadlessAssetPlanChangeUseCase["execute"]>[1];
const forbidden = {ok: false, code: "headless.forbidden"} as const, unavailable = {ok: false, code: "headless.unavailable"} as const;
function fail(): never {throw new Error("Asset plan inputs are unavailable.");}
const sum = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
function originalCursor(raw: unknown): string {
  if (typeof raw !== "string" || !raw || raw.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(raw)) fail();
  const decoded = readStrictPassiveRecord(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")), ["offset"]);
  if (Object.keys(decoded).length !== 1 || !Number.isSafeInteger(decoded.offset) || (decoded.offset as number) < 1 ||
      Buffer.from(JSON.stringify(decoded)).toString("base64url") !== raw) fail();
  return raw;
}
function pageCursor(raw: string | undefined, scopeTag: string) {
  if (raw === undefined) return undefined;
  const row = readStrictPassiveRecord(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")), ["version", "scopeTag", "cursor"]);
  if (Object.keys(row).length !== 3 || row.version !== 1 || row.scopeTag !== scopeTag ||
      Buffer.from(JSON.stringify(row)).toString("base64url") !== raw) fail();
  return originalCursor(row.cursor);
}
function nextCursor(raw: unknown, scopeTag: string) {
  return raw === undefined ? {} : {nextCursor: Buffer.from(JSON.stringify({version: 1, scopeTag, cursor: originalCursor(raw)})).toString("base64url")};
}
function safeReference(value: {readonly kind: string; readonly id: string; readonly version?: string} | undefined) {
  return value === undefined ? {} : {effectiveAssetReference: {kind: value.kind, id: value.id, ...(value.version === undefined ? {} : {version: value.version})}};
}
function planReference(plan: AssetCompositionPlan) {
  return {workspaceId: plan.targetWorkspaceId, planId: plan.planId, updatedAt: plan.updatedAt, planStatus: plan.status, executionReadiness: "not-checked" as const};
}
export function captureHeadlessAssetPlanningReadRequest(raw: unknown, host: Authority["hostIncarnationId"]) {
  try {return readHeadlessAssetPlanningReadRequest(copy(raw), host);} catch {return {ok: false, code: "headless.invalid-request"} as const;}
}

/** Original metadata owners only. No persistence, installation, model or effect port. */
export class ReadHeadlessAssetPlanInputsUseCase {
  constructor(private readonly d: {readonly organizationId: OrganizationId; readonly workspaceAccess: WorkspaceAssetAccessPort;
    readonly listPlans: Pick<ListAssetCompositionPlansUseCase, "execute">; readonly readPlan: Pick<ReadAssetCompositionPlanUseCase, "execute">;
    readonly projections: Pick<EffectiveAssetProjectionRepositoryPort, "listEffectiveAssetProjectionRecords">;
    readonly prepareChange: Pick<PrepareHeadlessAssetPlanChangeUseCase, "execute">}) {}

  async execute(raw: unknown, authority: Authority) {
    let current = () => false;
    try {
      if (types.isProxy(authority)) return forbidden;
      const captured = readStrictPassiveRecord(authority, ["hostIncarnationId", "context", "clientId", "isCurrent", "stillAllowed"]);
      if (types.isProxy(captured.context)) return forbidden;
      const context = captured.context, actor = readStrictPassiveRecord(context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
      const {hostIncarnationId, clientId, isCurrent, stillAllowed} = captured;
      if (!isOrganizationId(this.d.organizationId) || actor.organizationId !== this.d.organizationId || !isDesktopHeadlessClientId(clientId) ||
          typeof actor.principalId !== "string" || !actor.principalId || actor.principalId !== actor.principalId.trim() || actor.principalId.length > 160 ||
          /[\u0000-\u001f\u007f]/.test(actor.principalId) || hasKnownPassiveCredential(actor.principalId) ||
          typeof isCurrent !== "function" || types.isProxy(isCurrent) || typeof stillAllowed !== "function" || types.isProxy(stillAllowed)) return forbidden;
      const parsed = captureHeadlessAssetPlanningReadRequest(raw, hostIncarnationId as Authority["hostIncarnationId"]);
      if (!parsed.ok) return parsed;
      const request = parsed.request; freeze(request);
      const {workspaceId} = request.input;
      if (actor.workspaceId !== workspaceId) return forbidden;
      const fence = method<Authority["isCurrent"]>(authority, "isCurrent"), policy = method<Authority["stillAllowed"]>(authority, "stillAllowed"),
        access = method<WorkspaceAssetAccessPort["authorize"]>(this.d.workspaceAccess, "authorize");
      // Capture all original methods before the first awaited authorization.
      const list = method<ListAssetCompositionPlansUseCase["execute"]>(this.d.listPlans, "execute"),
        read = method<ReadAssetCompositionPlanUseCase["execute"]>(this.d.readPlan, "execute"),
        projections = method<EffectiveAssetProjectionRepositoryPort["listEffectiveAssetProjectionRecords"]>(this.d.projections, "listEffectiveAssetProjectionRecords"),
        prepare = method<PrepareHeadlessAssetPlanChangeUseCase["execute"]>(this.d.prepareChange, "execute");
      if (!fence || !policy || !access || !list || !read || !projections || !prepare) return unavailable;
      function same() {
        const value = readStrictPassiveRecord(authority, ["hostIncarnationId", "context", "clientId", "isCurrent", "stillAllowed"]);
        const who = readStrictPassiveRecord(context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
        return value.hostIncarnationId === hostIncarnationId && value.clientId === clientId && value.context === context && value.isCurrent === isCurrent &&
          value.stillAllowed === stillAllowed && who.organizationId === actor.organizationId && who.principalId === actor.principalId && who.workspaceId === workspaceId;
      }
      current = () => {try {
        if (!same()) return false; const value: unknown = fence(); if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
        return value === true && same();
      } catch {return false;}};
      const allowed = async () => {
        try {
        if (!current() || await policy() !== true || !current()) return false;
        const scopes = request.operation === "assets.prepare-plan-change" ? ["asset:read", "asset:write"] as const : ["asset:read"] as const;
        for (const scope of scopes) if (await access(workspaceId, `headless:${request.operation}`, scope) !== undefined || !current()) return false;
        return await policy() === true && current();
        } catch {return false;}
      };
      if (!await allowed() || !current()) return forbidden;
      if (request.operation === "assets.prepare-plan-change") {
        const original = await prepare({...request, operation: "assets.change-plan"}, authority);
        if (!current()) return forbidden;
        const result = copy(original) as typeof original;
        if (!result.ok) {
          if (!await allowed() || !current()) return forbidden;
          return result.code === "headless.not-found" || result.code === "headless.stale" || result.code === "headless.forbidden"
            ? {ok: false, code: result.code} as const : unavailable;
        }
        const value = readHeadlessPreparedAssetPlanChange({workspaceId, targetPlanId: result.prepared.targetPlanId,
          proposal: {operation: "assets.change-plan", idempotencyKey: result.prepared.request.input.idempotencyKey,
            change: result.prepared.request.input.change, sourceFingerprint: result.prepared.sourceFingerprint},
          requiredScopes: result.prepared.requiredScopes, approval: "required", effects: "none", executionReadiness: "not-checked"}, request);
        freeze(value); if (!await allowed() || !current()) return forbidden;
        return {ok: true, operation: request.operation, value} as const;
      }
      const selection = request.input.selection, limit = selection.kind === "plan" ? undefined : selection.limit ?? HEADLESS_ASSET_PLAN_INPUT_LIMIT;
      const scopeTag = sum([actor.organizationId, actor.principalId, clientId, hostIncarnationId, workspaceId, selection.kind, limit]);
      const cursor = selection.kind === "plan" ? undefined : pageCursor(selection.cursor, scopeTag);
      let value: unknown;
      if (selection.kind === "plan") {
        const reply = await read({targetWorkspaceId: workspaceId, planId: selection.planId}); if (!current()) return forbidden;
        const result = copy(reply) as typeof reply;
        if (result.status !== "success") {if (!await allowed() || !current()) return forbidden;
          return result.failure.kind === "not-found" ? {ok: false, code: "headless.not-found"} as const : unavailable;}
        const plan = normalizeAssetCompositionPlan(result.value);
        if (plan.targetWorkspaceId !== workspaceId || plan.planId !== selection.planId || plan.selectedProjections.some(projection => projection.targetWorkspaceId !== workspaceId) ||
            plan.nodes.some(node => node.targetWorkspaceId !== workspaceId || node.selectedProjection.targetWorkspaceId !== workspaceId) ||
            plan.relationships.some(edge => edge.targetWorkspaceId !== workspaceId)) return unavailable;
        value = {workspaceId, kind: "plan", plan: {...planReference(plan), nodes: plan.nodes.map(node => ({nodeId: node.nodeId,
          projectionId: node.selectedProjection.projectionId, role: node.role, ...safeReference(node.effectiveAssetReference)})),
          relationships: plan.relationships.map(edge => ({relationshipId: edge.relationshipId, sourceNodeId: edge.sourceNodeId,
            targetNodeId: edge.targetNodeId, relationshipKind: edge.kind}))}, effects: "none", executionReadiness: "not-checked"};
      } else if (selection.kind === "plans") {
        const reply = await list({targetWorkspaceId: workspaceId, limit, cursor}); if (!current()) return forbidden;
        const result = copy(reply) as typeof reply; if (result.status !== "success") return unavailable;
        const plans = result.value.records.map(row => {const plan = normalizeAssetCompositionPlan(row); if (plan.targetWorkspaceId !== workspaceId) fail(); return planReference(plan);});
        value = {workspaceId, kind: "plans", plans, ...nextCursor(result.value.nextCursor, scopeTag), effects: "none", executionReadiness: "not-checked"};
      } else {
        const reply = await projections({targetWorkspaceId: workspaceId, limit, cursor}); if (!current()) return forbidden;
        const result = copy(reply) as typeof reply;
        const rows = result.records.map(row => {const projection = normalizeEffectiveAssetProjectionRecord(row);
          if (projection.targetWorkspaceId !== workspaceId || projection.target.targetWorkspaceId !== workspaceId || projection.source.targetWorkspaceId !== workspaceId) fail();
          return {projectionId: projection.projectionId, status: projection.status, ...safeReference(projection.effectiveAssetReference)};});
        value = {workspaceId, kind: "projections", projections: rows, ...nextCursor(result.nextCursor, scopeTag), effects: "none", executionReadiness: "not-checked"};
      }
      const result = readHeadlessAssetPlanInputs(value, request as HeadlessAssetPlanInputsRequest); freeze(result);
      if (!await allowed() || !current()) return forbidden;
      return {ok: true, operation: request.operation, value: result} as const;
    } catch {return current() ? unavailable : forbidden;}
  }
}
