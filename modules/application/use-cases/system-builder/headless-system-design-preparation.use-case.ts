import {types} from "node:util";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {isDesktopHeadlessClientId, readHeadlessSystemDesignPreparationRequest, readHeadlessPreparedSystemDesignChange,
  readHeadlessSystemDesignResource, headlessSystemDesignResourceScope, readHeadlessAuthoringWireResult,
  HEADLESS_SYSTEM_DESIGN_RESOURCE_LIMIT, HEADLESS_SYSTEM_DESIGN_SCOPES, type HeadlessSystemDesignScope,
  type HeadlessSystemDesignResource} from "../../../contracts/headless";
import {readSystemBuilderModelBinding, SYSTEM_BUILDER_MODEL_BINDING_FIELD_ID} from "../../../contracts/system-builder";
import type {WorkspaceId} from "../../../contracts/workspace";
import type {WorkspaceAssetAccessPort} from "../../ports/asset/workspace-asset-access.port";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as method,
  freezeHeadlessAssetPlanningData as freeze} from "../asset/headless-asset-planning-data";
import type {HeadlessSystemLifecycleAuthority} from "./headless-system-lifecycle-inputs.use-case";
import type {HeadlessAuthoringGrant, HeadlessSystemAuthoringUseCase} from "./headless-system-authoring.use-case";

export type HeadlessSystemDesignResourceObserver = (workspaceId: WorkspaceId, resource: HeadlessSystemDesignResource) => Promise<void>;
type Dependencies = {
  readonly organizationId: OrganizationId;
  readonly workspaceAccess: WorkspaceAssetAccessPort;
  /** Construct the original metadata-only semantic preview owner. Every original
   * Model/Artifact metadata read must await observeResource before reading.
   * No lazy registration, installation, discovery, weight loading or provider. */
  readonly getPreview?: (observeResource: HeadlessSystemDesignResourceObserver) => Pick<HeadlessSystemAuthoringUseCase, "execute">;
  readonly resourceAccess?: {authorize: HeadlessSystemDesignResourceObserver};
};
const forbidden = {ok: false, code: "headless.forbidden"} as const;
const unavailable = {ok: false, code: "headless.unavailable"} as const;
function fail(): never {throw new Error("System design preparation is unavailable.");}
function record(value: unknown, keys: readonly string[]) {if (types.isProxy(value)) fail(); return readStrictPassiveRecord(value, keys);}
function discardPromise(value: unknown) {if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});}
function resourceKey(value: HeadlessSystemDesignResource) {
  return value.kind === "model-record" ? JSON.stringify([value.kind, value.modelRecordId])
    : JSON.stringify([value.kind, value.reference.kind, value.reference.id, value.reference.version ?? null]);
}
/** Own the original private result synchronously before any policy continuation. */
function captureOriginalPreview(original: unknown) {
  const envelope = record(original, ["ok", "value", "error"]);
  if (envelope.ok === false) {
    record(envelope, ["ok", "error"]);
    const error = record(envelope.error, ["code", "message", "field"]);
    switch (error.code) {
      case "headless.forbidden": case "headless.stale-revision": case "headless.invalid-edit-batch": return {ok: false, code: error.code} as const;
      default: return unavailable;
    }
  }
  record(envelope, ["ok", "value"]);
  const projected = readHeadlessAuthoringWireResult({ok: envelope.ok, value: copy(envelope.value)});
  return projected.ok && projected.value.kind === "preview" ? {ok: true, value: projected.value} as const : unavailable;
}

/** Private preparation: the only operation sent to the original author is
 * preview-edits. Approval, mutation and execution ports are deliberately absent. */
export class PrepareHeadlessSystemDesignChangeUseCase {
  constructor(private readonly dependencies: Dependencies) {}

  async execute(raw: unknown, authority: HeadlessSystemLifecycleAuthority) {
    let current = () => false, open = true;
    try {
      const caller = record(authority, ["hostIncarnationId", "clientId", "context", "isCurrent", "stillAllowed"]), context = caller.context;
      const actor = record(context, ["organizationId", "principalId", "workspaceId"]);
      const organizationId = this.dependencies.organizationId;
      if (!isOrganizationId(organizationId) || actor.organizationId !== organizationId || !isDesktopHeadlessClientId(caller.clientId) ||
          typeof actor.principalId !== "string" || !actor.principalId || actor.principalId !== actor.principalId.trim() || actor.principalId.length > 160 ||
          /[\u0000-\u001f\u007f]/.test(actor.principalId) || hasKnownPassiveCredential(actor.principalId)) return forbidden;
      const parsed = readHeadlessSystemDesignPreparationRequest(copy(raw), authority.hostIncarnationId);
      if (!parsed.ok) return parsed;
      const request = parsed.request; freeze(request); const {workspaceId, idempotencyKey, ...target} = request.input;
      if (actor.workspaceId !== workspaceId) return forbidden;
      const fence = method<HeadlessSystemLifecycleAuthority["isCurrent"]>(authority, "isCurrent"),
        policy = method<HeadlessSystemLifecycleAuthority["stillAllowed"]>(authority, "stillAllowed"),
        access = method<WorkspaceAssetAccessPort["authorize"]>(this.dependencies.workspaceAccess, "authorize"),
        getPreview = method<NonNullable<Dependencies["getPreview"]>>(this.dependencies, "getPreview"),
        authorizeResource = method<HeadlessSystemDesignResourceObserver>(this.dependencies.resourceAccess, "authorize");
      if (!fence || !policy || !access || !getPreview) return unavailable;
      const same = () => {
        const a = record(authority, ["hostIncarnationId", "clientId", "context", "isCurrent", "stillAllowed"]), who = record(context, ["organizationId", "principalId", "workspaceId"]);
        return a.context === context && a.hostIncarnationId === caller.hostIncarnationId && a.clientId === caller.clientId && a.isCurrent === caller.isCurrent &&
          a.stillAllowed === caller.stillAllowed && who.organizationId === actor.organizationId && who.principalId === actor.principalId && who.workspaceId === workspaceId;
      };
      current = () => {try {if (!open || !same()) return false; const live: unknown = fence(); discardPromise(live); return live === true && same();} catch {return false;}};
      const allowed = async () => {
        try {
          if (!current() || await policy() !== true || !current()) return false;
          await access(workspaceId, "headless.systems.prepare-design-change", "asset:read");
          if (!current()) return false;
          await access(workspaceId, "headless.systems.prepare-design-change", "asset:write");
          return current() && await policy() === true && current();
        } catch {return false;}
      };
      if (!await allowed()) return forbidden;
      const observed = new Map<string, HeadlessSystemDesignResource>(), reserved = new Set<string>(),
        scopes = new Set<HeadlessSystemDesignScope>(HEADLESS_SYSTEM_DESIGN_SCOPES.slice(0, 3));
      let resourceFailure: typeof forbidden | typeof unavailable | undefined, pending = 0;
      const observe: HeadlessSystemDesignResourceObserver = async (requestedWorkspace, rawResource) => {
        pending++;
        try {
          if (requestedWorkspace !== workspaceId || !current()) {resourceFailure ??= forbidden; fail();}
          const resource = readHeadlessSystemDesignResource(copy(rawResource)); freeze(resource); const key = resourceKey(resource);
          // Reserve before the first wait so parallel original reads share the cap.
          if (!reserved.has(key) && reserved.size >= HEADLESS_SYSTEM_DESIGN_RESOURCE_LIMIT) {resourceFailure ??= unavailable; fail();}
          reserved.add(key);
          if (!await allowed()) {resourceFailure ??= forbidden; fail();}
          if (!authorizeResource) {resourceFailure ??= unavailable; fail();}
          try {await authorizeResource(workspaceId, resource);} catch {resourceFailure ??= forbidden; fail();}
          if (!await allowed()) {resourceFailure ??= forbidden; fail();}
          observed.set(key, resource); scopes.add(headlessSystemDesignResourceScope(resource));
        } catch (error) {resourceFailure ??= unavailable; throw error;} finally {pending--;}
      };
      const owner = getPreview(observe); discardPromise(owner);
      const preview = method<HeadlessSystemAuthoringUseCase["execute"]>(owner, "execute");
      if (!preview) return unavailable;
      if (!await allowed()) return forbidden;
      const grant: HeadlessAuthoringGrant = {organizationId, principalId: actor.principalId, registeredClientId: caller.clientId as string,
        canUse: async (workspace, operation) => workspace === workspaceId && operation === "systems.preview-edits" && await allowed(),
        isCurrent: (workspace, operation) => workspace === workspaceId && operation === "systems.preview-edits" && current()};
      freeze(grant);
      let projected: ReturnType<typeof captureOriginalPreview>;
      try {
        const original = await preview({version: request.version, operation: "systems.preview-edits", input: {...target, workspaceId}}, request.input.hostIncarnationId, grant);
        if (!current()) return forbidden;
        projected = captureOriginalPreview(original);
      }
      catch {return !await allowed() ? forbidden : resourceFailure ?? unavailable;}
      if (!await allowed()) return forbidden;
      if (resourceFailure) return resourceFailure;
      if (pending) return unavailable;
      if (!projected.ok) return projected;
      // A permissive/miswired validator may not silently skip Model policy.
      for (const edit of request.input.edits) {
        if (edit.kind === "select-model") {
          if (!observed.has(resourceKey({kind: "model-record", modelRecordId: edit.modelRecordId}))) return unavailable;
          continue;
        }
        const values = (edit.kind === "add" || edit.kind === "add-supporting-asset") ? edit.configuration : edit.kind === "configure" ? edit.values : undefined;
        const rawBinding = values?.[SYSTEM_BUILDER_MODEL_BINDING_FIELD_ID];
        if (rawBinding === undefined) continue;
        const binding = readSystemBuilderModelBinding(rawBinding);
        if (!binding || !observed.has(resourceKey({kind: "model-record", modelRecordId: binding.modelRecordId}))) return unavailable;
      }
      const value = projected.value;
      const edits = request.input.edits;
      const result = readHeadlessPreparedSystemDesignChange(copy({workspaceId, effects: "none", approval: "required", executionReadiness: "not-checked",
        proposal: {request: {version: request.version, operation: "systems.apply-edits", input: {...target, workspaceId, idempotencyKey, previewDigest: value.previewDigest}},
          sourceFingerprint: `sha256:${value.previewDigest}`}, requiredScopes: [...scopes],
        summary: {editCount: edits.length, addCount: edits.filter(v => v.kind === "add" || v.kind === "add-supporting-asset").length, configureCount: edits.filter(v => v.kind === "configure" || v.kind === "select-model").length,
          connectCount: edits.filter(v => v.kind === "connect" || v.kind === "connect-conversation" || v.kind === "connect-form-route" || v.kind === "connect-form-action").length, moveCount: edits.filter(v => v.kind === "move").length, removeCount: edits.filter(v => v.kind === "remove").length,
          removedInstanceCount: value.removedInstanceIds.length, removedBindingCount: value.removedBindingIds.length, validation: value.validation}}), request);
      if (!await allowed()) return forbidden;
      freeze(result); return {ok: true, value: result} as const;
    } catch {return current() ? unavailable : forbidden;} finally {open = false;}
  }
}
