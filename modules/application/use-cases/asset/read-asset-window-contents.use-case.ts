import {types} from "node:util";
import {isAssetType, isAssetFamily, isAssetLifecycleStatus} from "../../../contracts/asset";
import {normalizeAssetStudioAssetDraftRecord, normalizeAssetStudioAssetDraftId, normalizeAssetStudioExactDefinitionReference,
  type AssetStudioAssetDraftView} from "../../../contracts/asset-studio";
import {normalizeAssetCustomizationId, normalizeAssetDerivedCustomizationDraftRecord, type AssetDerivedCustomizationDraftView} from "../../../contracts/asset-authoring";
import {normalizeAssetImplementationBackingResourceBundle, describeAssetImplementationBackingResourceFiles} from "../../../contracts/asset-implementation";
import {normalizeAssetCompositionPlan, normalizeAssetCompositionPlanId, type AssetCompositionPlan} from "../../../contracts/asset-composition";
import {HEADLESS_CONTRACT_VERSION, captureUiPresentationLeaseBinding, readHeadlessAssetWindowTarget,
  readUiControlLeaseTarget, sameUiControlLease, readHeadlessAssetCompositionPreview,
  type HeadlessAssetWindowTarget, type HeadlessAssetCompositionPreviewRequest} from "../../../contracts/headless";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import type {AssetWindowContents, AssetWindowContentsReadAuthority, AssetWindowContentsReadPort} from "../../ports/asset/asset-window-contents-read.port";
import type {WorkspaceAssetAccessPort} from "../../ports/asset/workspace-asset-access.port";
import type {AssetDefinitionDetail} from "../../services/asset/asset-registry-read-facade.types";
import {isPinnedBaseCurrent, sameReference} from "../../services/asset/materialize-derived-customization";
import {capturePrivateAssetViewData as copy, capturePrivateAssetViewMethod as original,
  freezePrivateAssetViewData as freeze} from "../../services/asset/private-asset-view-data";
import {copyHeadlessAssetPlanningData as copyTarget} from "./headless-asset-planning-data";

function fail(): never {throw new Error("The saved Asset contents are unavailable.");}
function pending(value: unknown): Promise<unknown> {
  if (types.isProxy(value) || !types.isPromise(value)) fail(); return value;
}
function immediate(value: unknown): boolean {
  if (types.isPromise(value)) void Promise.prototype.then.call(value, () => undefined, () => undefined);
  return value === true;
}
function semanticShape(value: {assetType?: unknown; assetFamily?: unknown; displayName?: unknown; description?: unknown}) {
  return typeof value.assetType === "string" && isAssetType(value.assetType) &&
    typeof value.assetFamily === "string" && isAssetFamily(value.assetFamily) &&
    typeof value.displayName === "string" && !!value.displayName.trim() && typeof value.description === "string";
}

function definition(value: unknown, target: Extract<HeadlessAssetWindowTarget, {kind: "catalog" | "user-library"}>, workspaceId: string) {
  const row = readStrictPassiveRecord(value, ["definition", "builtIn", "validationSummary", "effectiveSourceSummary", "assetAuthoringEffectiveSourceSummary"]);
  const view = row as unknown as AssetDefinitionDetail, record = view.definition;
  if (!record || record.definitionId !== target.definitionRef.id || record.version !== target.definitionRef.version ||
      !semanticShape(record) || !isAssetLifecycleStatus(record.lifecycleStatus) || !record.provenance ||
      typeof record.provenance !== "object" || Array.isArray(record.provenance) || row.builtIn !== undefined && typeof row.builtIn !== "boolean") fail();
  for (const summary of [view.effectiveSourceSummary, view.assetAuthoringEffectiveSourceSummary])
    if (summary && summary.targetWorkspaceId !== workspaceId) fail();
  if (target.kind === "user-library" && (!view.effectiveSourceSummary ||
      !["user-library-linked", "user-library-copied"].includes(view.effectiveSourceSummary.effectiveSourceKind) ||
      !sameReference(view.effectiveSourceSummary.assetReference, target.definitionRef))) fail();
  return view;
}
function studio(value: unknown, target: Extract<HeadlessAssetWindowTarget, {kind: "studio-draft"}>, workspaceId: string): AssetStudioAssetDraftView {
  const row = readStrictPassiveRecord(value, ["record", "resources"]);
  const record = normalizeAssetStudioAssetDraftRecord(row.record as never);
  const bundle = normalizeAssetImplementationBackingResourceBundle({formatVersion: "1.0", files: row.resources as never});
  if (record.workspaceId !== workspaceId || record.draftId !== target.draftId || record.revision !== target.expectedRevision ||
      JSON.stringify(describeAssetImplementationBackingResourceFiles(bundle)) !== JSON.stringify(record.source.files) ||
      bundle.files.reduce((sum, file) => sum + file.content.length, 0) !== record.source.totalCharacters) fail();
  return {record, resources: bundle.files};
}
function customization(value: unknown, target: Extract<HeadlessAssetWindowTarget, {kind: "derived-draft"}>, workspaceId: string): AssetDerivedCustomizationDraftView {
  const row = readStrictPassiveRecord(value, ["record", "base", "semanticDefinition", "resources", "effects", "generatedDefinition"]);
  const view = row as unknown as AssetDerivedCustomizationDraftView;
  const record = normalizeAssetDerivedCustomizationDraftRecord(view.record);
  if (record.workspaceId !== workspaceId || record.customizationId !== target.customizationId || record.revision !== target.expectedRevision ||
      view.effects !== "none" || view.generatedDefinition !== "not-regenerated" || !view.base || view.base.workspaceId !== workspaceId ||
      !isPinnedBaseCurrent(record, view.base) || !sameReference(record.base.definitionRef, view.base.definitionRef) ||
      !view.semanticDefinition || !semanticShape(view.semanticDefinition)) fail();
  // Derived per-field allowances are original policy; Studio's whole-definition
  // cap does not apply to a saved customization's complete semantic projection.
  const resources = normalizeAssetImplementationBackingResourceBundle({formatVersion: "1.0", files: view.resources}).files;
  return {...view, record, resources};
}
function plan(value: unknown, target: Extract<HeadlessAssetWindowTarget, {planId: string}>, workspaceId: string): AssetCompositionPlan {
  const saved = normalizeAssetCompositionPlan(value as AssetCompositionPlan);
  if (saved.planId !== target.planId || saved.updatedAt !== target.planUpdatedAt || saved.targetWorkspaceId !== workspaceId ||
      saved.selectedProjections.some(row => row.targetWorkspaceId !== workspaceId) ||
      saved.nodes.some(row => row.targetWorkspaceId !== workspaceId || row.selectedProjection.targetWorkspaceId !== workspaceId) ||
      saved.relationships.some(row => row.targetWorkspaceId !== workspaceId)) fail();
  return saved;
}

/** Original point reads only. Interactive transport must separately prove the
 * current delivered command and keep this private result out of connector data. */
export class ReadAssetWindowContentsUseCase {
  constructor(private readonly d: {readonly organizationId: OrganizationId;
    readonly workspaceAccess: WorkspaceAssetAccessPort; readonly readers: AssetWindowContentsReadPort}) {}

  async execute(raw: unknown, authority: AssetWindowContentsReadAuthority): Promise<AssetWindowContents | undefined> {
    try {
      if (types.isProxy(this.d) || types.isProxy(authority)) return;
      const d = readStrictPassiveRecord(this.d, ["organizationId", "workspaceAccess", "readers"]);
      const given = readStrictPassiveRecord(authority, ["target", "isCurrent", "context", "stillAllowed"]);
      if (!isOrganizationId(d.organizationId) || types.isProxy(given.context)) return;
      const actor = readStrictPassiveRecord(given.context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
      if (actor.organizationId !== d.organizationId || typeof actor.principalId !== "string" || !actor.principalId ||
          actor.principalId !== actor.principalId.trim() || actor.principalId.length > 160 ||
          /[\u0000-\u001f\u007f]/.test(actor.principalId) || hasKnownPassiveCredential(actor.principalId)) return;
      if ([actor.requestId, actor.correlationId].some(value => value !== undefined && typeof value !== "string")) return;
      const target = readHeadlessAssetWindowTarget(copyTarget(raw)); freeze(target);
      const leaseTarget = readUiControlLeaseTarget(copyTarget(given.target)); if (!leaseTarget) return;
      const access = original(d.workspaceAccess, "authorize");
      const fence = original(authority, "isCurrent"), policy = original(authority, "stillAllowed");
      const names = target.kind === "catalog" || target.kind === "user-library" ? ["readDefinition"] :
        target.kind === "studio-draft" ? ["readStudio"] : target.kind === "derived-draft" ? ["readCustomization"] :
          target.kind === "composition-plan" ? ["readPlan"] : ["readPlan", "previewPlan"];
      const methods = new Map(names.map(name => [name, original(d.readers, name)]));
      const same = () => {
        if (types.isProxy(this.d) || types.isProxy(authority) || types.isProxy(given.context)) return false;
        const deps = readStrictPassiveRecord(this.d, ["organizationId", "workspaceAccess", "readers"]);
        const next = readStrictPassiveRecord(authority, ["target", "isCurrent", "context", "stillAllowed"]);
        const who = readStrictPassiveRecord(given.context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
        return deps.organizationId === d.organizationId && deps.workspaceAccess === d.workspaceAccess && deps.readers === d.readers &&
          next.target === given.target && next.context === given.context && next.isCurrent === given.isCurrent && next.stillAllowed === given.stillAllowed &&
          Object.keys(actor).every(key => who[key] === actor[key]) && Object.keys(who).length === Object.keys(actor).length &&
          access.same() && fence.same() && policy.same() && [...methods.values()].every(method => method.same());
      };
      const binding = captureUiPresentationLeaseBinding(given.target as never, () => same() && immediate(fence.call()) && same());
      if (!binding || binding.target.workspaceId !== actor.workspaceId || !sameUiControlLease(binding.target, leaseTarget)) return;
      const workspaceId = binding.target.workspaceId, context = Object.freeze({...actor}) as unknown as AssetWindowContentsReadAuthority["context"];
      const current = () => {try {return same() && binding.isCurrent();} catch {return false;}};
      const permitted = async () => {
        if (!current()) return false;
        const result = policy.call();
        if (types.isProxy(result) || result !== true && result !== false && !types.isPromise(result)) return false;
        return await result === true && current();
      };
      const allowed = async () => {
        if (!await permitted()) return false;
        const result = await pending(access.call(workspaceId, "asset-window.contents.read", "asset:read"));
        return result === undefined && current() && await permitted() && current();
      };
      const read = async (name: string, ...args: unknown[]) => {
        if (!await allowed()) fail();
        const result = copy(await pending(methods.get(name)!.call(...args)));
        if (!await allowed()) fail();
        return result;
      };
      const base = {workspaceId, target, effects: "none" as const, executionReadiness: "not-checked" as const};
      const readComplete = async (): Promise<AssetWindowContents> => {
        switch (target.kind) {
          case "catalog": case "user-library": {
            const reference = normalizeAssetStudioExactDefinitionReference(target.definitionRef), options = {workspaceId, includeValidation: false,
              includeAiContext: true, includeConfigurationSchema: true, includePorts: true, includeRequirements: true,
              includeResourceBackings: false, includeMetadata: true}; freeze(reference); freeze(options);
            return {...base, kind: "definition", view: definition(await read("readDefinition", reference, options), target, workspaceId)};
          }
          case "studio-draft": {
            const query = {workspaceId, draftId: normalizeAssetStudioAssetDraftId(target.draftId)}; freeze(query);
            return {...base, kind: target.kind, view: studio(await read("readStudio", query), target, workspaceId)};
          }
          case "derived-draft": {
            const query = {workspaceId, customizationId: normalizeAssetCustomizationId(target.customizationId), expectedRevision: target.expectedRevision}; freeze(query);
            return {...base, kind: target.kind, view: customization(await read("readCustomization", query), target, workspaceId)};
          }
          case "composition-plan": case "setup": case "validation": {
            const query = {targetWorkspaceId: workspaceId, planId: normalizeAssetCompositionPlanId(target.planId)}; freeze(query);
            const saved = plan(await read("readPlan", query), target, workspaceId);
            if (target.kind === "composition-plan") return {...base, kind: target.kind, plan: saved};
            const request: HeadlessAssetCompositionPreviewRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "assets.preview-composition",
              input: {hostIncarnationId: binding.target.hostIncarnationId, workspaceId, selection: {kind: "saved-plan", planId: query.planId}}}; freeze(request);
            const scope = Object.freeze({hostIncarnationId: binding.target.hostIncarnationId, context, isCurrent: current, stillAllowed: permitted});
            const preview = readHeadlessAssetCompositionPreview(await read("previewPlan", request, scope), request);
            if (!preview || preview.sourcePlan?.planId !== saved.planId || preview.sourcePlan.updatedAt !== saved.updatedAt ||
                preview.sourcePlan.status !== saved.status) fail();
            return {...base, kind: target.kind, plan: saved, preview};
          }
        }
      };
      const first = await readComplete(), second = await readComplete();
      if (JSON.stringify(first) !== JSON.stringify(second) || !current()) return;
      freeze(first); return current() ? first : undefined;
    } catch {return undefined;}
  }
}
