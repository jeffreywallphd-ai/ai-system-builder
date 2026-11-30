import {isDeepStrictEqual, types} from "node:util";
import type {AssetDefinition, AssetInstance, AssetPlacement, AssetBinding, AssetValidationIssue} from "../../../contracts/asset";
import {ASSET_PLACEMENT_SCHEMA_VERSION, ASSET_TYPES, ASSET_FAMILIES, ASSET_LIFECYCLE_STATUSES, normalizeAssetId} from "../../../contracts/asset";
import {normalizeAssetCompositionPlan, type AssetCompositionPlan} from "../../../contracts/asset-composition";
import {normalizeEffectiveAssetProjectionRecord, type EffectiveAssetProjectionRecord, type EffectiveAssetProjectionId} from "../../../contracts/effective-asset-projections";
import type {OrganizationId} from "../../../contracts/organization";
import {copyBoundedPassiveData, readStrictPassiveRecord} from "../../../contracts/shared";
import {SYSTEM_BUILDER_STRUCTURE_SCHEMA_VERSION} from "../../../contracts/system-builder";
import type {HeadlessHostIncarnationId} from "../../../contracts/headless/headless-protocol";
import {readHeadlessAssetCompositionPreviewRequest, readHeadlessAssetCompositionPreview, headlessAssetPreviewId,
  type HeadlessAssetCompositionPreview, type HeadlessAssetCandidate,
  type HeadlessAssetPreviewIssue} from "../../../contracts/headless/headless-asset-composition-preview";
import type {ApplicationRequestContext} from "../../ports/application-request-context";
import type {AssetRegistryDefinitionReadPort} from "../../ports/asset/asset-registry-read.port";
import type {WorkspaceAssetAccessPort} from "../../ports/asset/workspace-asset-access.port";
import type {AssetCompositionPlanRepositoryPort} from "../../ports/asset-composition";
import type {EffectiveAssetProjectionRepositoryPort} from "../../ports/effective-asset-projections";
import {ValidateSystemBuilderRevisionService} from "../../services/system-builder";
import type {SystemBuilderModelAuthorityService} from "../../services/system-builder";
import {evaluateCompatibility} from "../asset-composition/asset-composition-compatibility.service";
import {findMissingCapabilityDiagnostics} from "../asset-composition/asset-composition-dependency.service";
import {computeValidatedPlanStatus} from "../asset-composition/asset-composition-validation-result.service";
import {computePlanningReadiness} from "../asset-composition/asset-composition-readiness.service";
import {validateProjectionForSelection} from "../asset-composition/asset-composition-projection-selection.service";

const denied = {ok: false, code: "headless.forbidden"} as const, unavailable = {ok: false, code: "headless.unavailable"} as const;
const at = "2000-01-01T00:00:00.000Z", compositionId = "asset-preview.composition";
function invalid(): never {throw new Error("Asset preview is unavailable.");}
/** Node-only ingress guard. Portable reflection never receives a local Proxy. */
function nodeCopy(input: unknown): unknown {
  let count = 0; const ancestors = new Set<object>();
  const visit = (value: unknown, depth: number): void => {
    if (++count > 4096 || depth > 12 || types.isProxy(value)) invalid();
    if (value === null || typeof value !== "object") return;
    const array = Array.isArray(value), proto = Object.getPrototypeOf(value);
    if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) invalid();
    if (ancestors.has(value)) invalid(); ancestors.add(value);
    try {
      const keys = Reflect.ownKeys(value); if (keys.length > (array ? 1025 : 128)) invalid();
      for (const key of keys) {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor || !("value" in descriptor) || (!descriptor.enumerable && !(array && key === "length"))) invalid();
        visit(descriptor.value, depth + 1);
      }
    } finally {ancestors.delete(value);}
  };
  visit(input, 0); return copyBoundedPassiveData(input);
}
function method<T extends (...args: any[]) => any>(owner: unknown, key: string): T | undefined {
  const receiver = owner; let depth = 0;
  while (owner && typeof owner === "object" && owner !== Object.prototype && ++depth < 8) {
    if (types.isProxy(owner)) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(owner, key);
    if (descriptor) return "value" in descriptor && typeof descriptor.value === "function" && !types.isProxy(descriptor.value)
      ? ((...args: unknown[]) => Reflect.apply(descriptor.value, receiver, args)) as T : undefined;
    owner = Object.getPrototypeOf(owner);
  }
  return undefined;
}
export function captureHeadlessAssetCompositionPreviewRequest(value: unknown, host: HeadlessHostIncarnationId) {
  try {const parsed = readHeadlessAssetCompositionPreviewRequest(nodeCopy(value), host); if (parsed.ok) freeze(parsed.request); return parsed;}
  catch {return {ok: false, code: "headless.invalid-request"} as const;}
}
function freeze(value: unknown): void {
  if (value && typeof value === "object") {for (const child of Object.values(value)) freeze(child); Object.freeze(value);}
}
function projectedIssue(issue: AssetValidationIssue, candidate: HeadlessAssetCandidate): HeadlessAssetPreviewIssue {
  const path = issue.path ?? [], index = path[0] === "instances" && /^\d+$/.test(path[1] ?? "") ? Number(path[1]) : -1;
  const nodeId = candidate.nodes[index]?.nodeId;
  const marker = path.indexOf("selectedConfiguration"); let fieldId: string | undefined;
  try {if (marker >= 0 && path[marker + 1]) fieldId = headlessAssetPreviewId(path[marker + 1]);} catch {}
  return {severity: issue.severity, category: issue.category, code: "asset-preview-" + issue.category,
    ...(nodeId ? {nodeId} : {}), ...(fieldId ? {fieldId} : {})};
}
function ref(id: string) {return {kind: "asset-instance" as const, id: normalizeAssetId(id)};}
function definitionKey(reference: {readonly kind: string; readonly id: string; readonly version?: string}) {return JSON.stringify([reference.kind, reference.id, reference.version]);}
const definitionFields = ["definitionId", "assetType", "assetFamily", "version", "displayName", "description", "lifecycleStatus", "reviewStatus", "provenance",
  "configurationSchema", "defaultConfiguration", "requirements", "requirementRefs", "ports", "portRefs", "compositionRules", "compositionRuleRefs", "slots", "dependencies"];
function validationDefinition(raw: unknown): AssetDefinition {
  if (types.isProxy(raw) || !raw || typeof raw !== "object" || ![Object.prototype, null].includes(Object.getPrototypeOf(raw))) invalid();
  const selected: Record<string, unknown> = {};
  for (const key of definitionFields) {
    const descriptor = Object.getOwnPropertyDescriptor(raw, key);
    if (descriptor && (!("value" in descriptor) || !descriptor.enumerable)) invalid();
    if (descriptor?.value !== undefined) selected[key] = descriptor.value;
  }
  const result = nodeCopy(selected) as AssetDefinition;
  if (!ASSET_TYPES.includes(result.assetType) || !ASSET_FAMILIES.includes(result.assetFamily) || !ASSET_LIFECYCLE_STATUSES.includes(result.lifecycleStatus)) invalid();
  return result;
}
function detailDefinition(detail: unknown): AssetDefinition | undefined {
  if (detail === undefined) return undefined;
  if (types.isProxy(detail) || !detail || typeof detail !== "object" || ![Object.prototype, null].includes(Object.getPrototypeOf(detail))) invalid();
  const descriptor = Object.getOwnPropertyDescriptor(detail, "definition");
  if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) invalid();
  return validationDefinition(descriptor.value);
}

/** No write, installation, provider, task or runtime capability is accepted. */
export class PreviewHeadlessAssetCompositionUseCase {
  constructor(private readonly dependencies: {readonly organizationId: OrganizationId;
    readonly registry: AssetRegistryDefinitionReadPort; readonly workspaceAccess: WorkspaceAssetAccessPort;
    readonly plans?: Pick<AssetCompositionPlanRepositoryPort, "readAssetCompositionPlanRecord">;
    readonly projections?: Pick<EffectiveAssetProjectionRepositoryPort, "readEffectiveAssetProjectionRecord">;
    readonly modelAuthority?: SystemBuilderModelAuthorityService}) {}

  async execute(raw: unknown, authority: {readonly hostIncarnationId: HeadlessHostIncarnationId;
    readonly context: ApplicationRequestContext; readonly stillAllowed: () => Promise<boolean>; readonly isCurrent: () => boolean}) {
    const parsed = captureHeadlessAssetCompositionPreviewRequest(raw, authority.hostIncarnationId);
    if (!parsed.ok) return parsed;
    const request = parsed.request; freeze(request);
    const context = authority.context, host = authority.hostIncarnationId;
    const {organizationId, principalId} = context, workspaceId = request.input.workspaceId;
    if (!principalId || organizationId !== this.dependencies.organizationId || context.workspaceId !== workspaceId) return denied;
    const access = method<WorkspaceAssetAccessPort["authorize"]>(this.dependencies.workspaceAccess, "authorize");
    const read = method<AssetRegistryDefinitionReadPort["readDefinitionDetail"]>(this.dependencies.registry, "readDefinitionDetail");
    const readPlan = method<NonNullable<typeof this.dependencies.plans>["readAssetCompositionPlanRecord"]>(this.dependencies.plans, "readAssetCompositionPlanRecord");
    const readProjection = method<NonNullable<typeof this.dependencies.projections>["readEffectiveAssetProjectionRecord"]>(this.dependencies.projections, "readEffectiveAssetProjectionRecord");
    const fence = method<typeof authority.isCurrent>(authority, "isCurrent"), policy = method<typeof authority.stillAllowed>(authority, "stillAllowed");
    const modelAuthority = this.dependencies.modelAuthority;
    const resolveModel = method<SystemBuilderModelAuthorityService["resolve"]>(modelAuthority, "resolve");
    const readOptions = Object.freeze({workspaceId, includeConfigurationSchema: true, includePorts: true, includeRequirements: true,
      includeValidation: false, includeAiContext: false, includeMetadata: false, includeResourceBackings: false});
    let live = true;
    const same = () => authority.context === context && authority.hostIncarnationId === host && context.organizationId === organizationId &&
      context.principalId === principalId && context.workspaceId === workspaceId;
    const current = () => {
      if (!live || !same() || !fence) return live = false;
      try {const value: unknown = fence(); if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
        return live = value === true && same();} catch {return live = false;}
    };
    const allowed = async () => {
      if (!current() || !access || !policy) return false;
      try {if (await policy() !== true || !current()) return false;
        await access(workspaceId, "headless.assets.preview-composition", "asset:read");
        return current() && await policy() === true && current();} catch {return false;}
    };
    const check = async () => {if (!await allowed() || !current()) throw denied;};
    const guardedModelAuthority = resolveModel ? Object.freeze({async resolve(...args: Parameters<SystemBuilderModelAuthorityService["resolve"]>) {
      await check(); if (!current() || args[0] !== workspaceId) throw denied;
      const raw = await resolveModel(...args); if (!current()) throw denied;
      if (types.isProxy(raw)) invalid();
      const value = readStrictPassiveRecord(raw, ["status", "binding", "record", "code", "message"]);
      if (value.status !== "ready" && value.status !== "denied") invalid();
      if (Object.keys(value).length !== 3) invalid();
      if (value.status === "ready") {
        if (!args[1] || types.isProxy(value.binding) || types.isProxy(value.record) || !value.record || typeof value.record !== "object" ||
            !isDeepStrictEqual(nodeCopy(value.binding), args[1])) invalid();
        const workspace = Object.getOwnPropertyDescriptor(value.record, "workspaceId"), model = Object.getOwnPropertyDescriptor(value.record, "modelRecordId");
        if (!workspace || !("value" in workspace) || workspace.value !== workspaceId || !model || !("value" in model) || model.value !== args[1].modelRecordId) invalid();
      } else if (!["model-binding-missing", "model-binding-unavailable", "model-binding-workspace-mismatch", "model-binding-incompatible", "model-binding-not-runnable"].includes(value.code as string) || typeof value.message !== "string") invalid();
      // The owning validator consumes only this fixed status and denial text.
      // Never let a later accessor or mutation change its decision after policy.
      const result = Object.freeze(value.status === "denied" ? {...value, message: "The selected model is unavailable for this preview."} : {...value}) as Awaited<ReturnType<SystemBuilderModelAuthorityService["resolve"]>>;
      await check(); if (!current()) throw denied;
      return result;
    }}) satisfies Pick<SystemBuilderModelAuthorityService, "resolve"> : undefined;
    try {
      await check(); if (!current()) return denied;
      let value: HeadlessAssetCompositionPreview;
      if (request.input.selection.kind === "candidate") {
        if (!read) return unavailable;
        const candidate = request.input.selection.candidate, definitions = new Map<string, AssetDefinition | undefined>();
        const snapshots: {reference: HeadlessAssetCandidate["nodes"][number]["definitionRef"]; definition?: AssetDefinition}[] = [];
        for (const reference of [...candidate.nodes.map(node => node.definitionRef), ...(candidate.substitutions ?? []).map(node => node.definitionRef)]) {
          const key = definitionKey(reference); if (definitions.has(key)) continue;
          await check(); if (!current()) return denied;
          const detail = await read(reference, readOptions); if (!current()) return denied;
          const definition = detailDefinition(detail);
          if (definition !== undefined) {
            if (definition.definitionId !== reference.id || definition.version !== reference.version) return unavailable;
          }
          await check(); if (!current()) return denied;
          definitions.set(key, definition); snapshots.push({reference, definition});
        }
        const evaluate = async (candidate: HeadlessAssetCandidate) => {
          const unavailableNodes = candidate.nodes.filter(node => {const definition = definitions.get(definitionKey(node.definitionRef)); return definition && definition.lifecycleStatus !== "published";});
          const instances: AssetInstance[] = candidate.nodes.map(node => ({instanceId: normalizeAssetId(node.nodeId), definitionRef: node.definitionRef,
            lifecycleStatus: "draft", selectedConfiguration: {...definitions.get(definitionKey(node.definitionRef))?.defaultConfiguration, ...node.configuration},
            parentCompositionRef: {kind: "asset-composition", id: normalizeAssetId(compositionId)}, provenance: {sourceKind: "ai-generated"}}));
          const placements: AssetPlacement[] = candidate.placements.map((edge, index) => ({schemaVersion: ASSET_PLACEMENT_SCHEMA_VERSION,
            placementId: normalizeAssetId("asset-preview.placement." + index), parentInstanceRef: ref(edge.parentNodeId), childInstanceRef: ref(edge.childNodeId),
            slotId: edge.slotId as AssetPlacement["slotId"], order: edge.order}));
          const bindings: AssetBinding[] = candidate.bindings.map(edge => ({bindingId: edge.bindingId, bindingKind: edge.bindingKind,
            sourceRef: ref(edge.sourceNodeId), targetRef: ref(edge.targetNodeId),
            ...(edge.sourcePortId ? {sourcePortRef: {kind: "asset-definition" as const, id: normalizeAssetId(edge.sourcePortId)}} : {}),
            ...(edge.targetPortId ? {targetPortRef: {kind: "asset-definition" as const, id: normalizeAssetId(edge.targetPortId)}} : {})}));
          const validation = await new ValidateSystemBuilderRevisionService({readExactDefinition: async reference => definitions.get(definitionKey(reference))}, () => at,
            // The existing constructor uses a nominal class type, but consumes
            // only resolve. This frozen, original-bound facade supplies that
            // precise read role without exposing the service's other methods.
            guardedModelAuthority as SystemBuilderModelAuthorityService | undefined).execute({targetWorkspaceId: workspaceId, instances, placements, bindings,
              composition: {compositionId, compositionType: "system", displayName: "Asset preview", version: "0.1.0", lifecycleStatus: "draft",
                rootInstanceRefs: candidate.roots.map(ref), instanceRefs: instances.map(instance => ref(String(instance.instanceId))),
                bindingRefs: bindings.map(binding => ({kind: "asset-binding", id: normalizeAssetId(String(binding.bindingId))})),
                placementRefs: placements.map(placement => ({kind: "asset-placement", id: normalizeAssetId(String(placement.placementId))})), provenance: {sourceKind: "ai-generated"}},
              structure: {schemaVersion: SYSTEM_BUILDER_STRUCTURE_SCHEMA_VERSION, profile: candidate.profile,
                ...(candidate.layoutPresetRef ? {layoutPresetRef: candidate.layoutPresetRef} : {})}});
          if (!current()) throw denied;
          const issues: HeadlessAssetPreviewIssue[] = validation.issues.map(issue => projectedIssue(issue, candidate));
          for (const node of unavailableNodes) issues.unshift({severity: "error", category: "lifecycle", code: "asset-definition-not-released", nodeId: node.nodeId});
          if (!candidate.nodes.length) issues.unshift({severity: "info", category: "composition", code: "asset-composition-empty"});
          return {planningStatus: unavailableNodes.length ? "blocked" as const : validation.status === "invalid" ? "invalid" as const : !candidate.nodes.length ? "draft" as const : validation.status === "not-validated" ? "unknown" as const : validation.status,
            issues: issues.slice(0, 201)};
        };
        const result = await evaluate(candidate); await check(); if (!current()) return denied;
        const substitutions: HeadlessAssetCompositionPreview["substitutions"][number][] = [];
        for (const alternative of candidate.substitutions ?? []) {
          const nodes = candidate.nodes.map(node => node.nodeId === alternative.nodeId ? {...node, definitionRef: alternative.definitionRef} : node);
          const revised = readHeadlessAssetCompositionPreviewRequest({...request, input: {...request.input,
            selection: {kind: "candidate", candidate: {...candidate, nodes, substitutions: []}}}}, host);
          const evaluated = revised.ok && revised.request.input.selection.kind === "candidate" ? await evaluate(revised.request.input.selection.candidate)
            : {planningStatus: "invalid" as const, issues: [{severity: "error" as const, category: "identity" as const, code: "asset-preview-identity"}]};
          await check(); if (!current()) return denied;
          substitutions.push({...alternative, planningStatus: evaluated.planningStatus, issueCodes: [...new Set(evaluated.issues.map(issue => issue.code))].slice(0, 16)});
        }
        for (const snapshot of snapshots) {
          const latest = await read(snapshot.reference, readOptions); if (!current()) return denied;
          if (!isDeepStrictEqual(detailDefinition(latest), snapshot.definition)) return unavailable;
          await check(); if (!current()) return denied;
        }
        value = {workspaceId, kind: "candidate", ...result, planningReadiness: result.planningStatus === "draft" ? "draft-not-yet-validated" : "planning-" + result.planningStatus,
          nodes: candidate.nodes.map(node => ({nodeId: node.nodeId, assetRef: node.definitionRef,
          status: definitions.get(definitionKey(node.definitionRef)) ? "selected" : "missing-definition"})), substitutions, executionReadiness: "not-checked", effects: "none"};
      } else {
        if (!readPlan || !readProjection) return unavailable;
        const planId = request.input.selection.planId;
        const rawPlan = await readPlan(workspaceId, planId); if (!current()) return denied;
        await check(); if (!current()) return denied;
        if (!rawPlan) return {ok: false, code: "headless.not-found"} as const;
        const plan = normalizeAssetCompositionPlan(nodeCopy(rawPlan) as AssetCompositionPlan);
        if (plan.targetWorkspaceId !== workspaceId || plan.planId !== planId || plan.nodes.length > 64 || plan.relationships.length > 128 || plan.selectedProjections.length > 64) return unavailable;
        const projections = new Map<EffectiveAssetProjectionId, EffectiveAssetProjectionRecord>();
        if (plan.nodes.some(node => node.targetWorkspaceId !== workspaceId || node.selectedProjection.targetWorkspaceId !== workspaceId) ||
            plan.relationships.some(edge => edge.targetWorkspaceId !== workspaceId)) return unavailable;
        for (const selected of plan.selectedProjections) {
          if (selected.targetWorkspaceId !== workspaceId) return unavailable;
          const raw = await readProjection(workspaceId, selected.projectionId); if (!current()) return denied;
          if (raw) {
            const projection = normalizeEffectiveAssetProjectionRecord(nodeCopy(raw) as EffectiveAssetProjectionRecord);
            if (projection.targetWorkspaceId !== workspaceId || projection.projectionId !== selected.projectionId) return unavailable;
            projections.set(selected.projectionId, projection);
          }
          await check(); if (!current()) return denied;
        }
        const compatibility = evaluateCompatibility(plan, projections);
        const sameReference = (left: AssetCompositionPlan["nodes"][number]["effectiveAssetReference"], right: EffectiveAssetProjectionRecord["effectiveAssetReference"]) =>
          left && left.kind === right.kind && left.id === right.id && left.version === right.version;
        for (const node of plan.nodes) {
          const projection = projections.get(node.selectedProjection.projectionId);
          if (projection && (!sameReference(node.effectiveAssetReference, projection.effectiveAssetReference) ||
              node.selectedProjection.effectiveAssetReference && !sameReference(node.selectedProjection.effectiveAssetReference, projection.effectiveAssetReference))) return unavailable;
        }
        for (const selected of plan.selectedProjections) {
          const projection = projections.get(selected.projectionId);
          if (projection && selected.effectiveAssetReference && !sameReference(selected.effectiveAssetReference, projection.effectiveAssetReference)) return unavailable;
        }
        const missing = findMissingCapabilityDiagnostics({...plan, nodes: compatibility.nodes});
        const selectionFailures = [...projections.values()].map(validateProjectionForSelection).filter(Boolean);
        const planningStatus = plan.status === "archived" ? "archived" : computeValidatedPlanStatus({
          hasInvalid: compatibility.nodes.some(node => node.status === "invalid") || compatibility.relationships.some(edge => edge.compatibilityStatus === "invalid"),
          hasBlocked: compatibility.nodes.some(node => ["blocked", "missing-projection", "disabled"].includes(node.status)) ||
            compatibility.relationships.some(edge => ["blocked", "missing-dependency"].includes(edge.compatibilityStatus)) ||
            compatibility.blockers.length + missing.length > 0 || selectionFailures.some(row => row?.kind === "blocked"),
          hasConflicted: compatibility.nodes.some(node => node.status === "conflicted") || compatibility.relationships.some(edge => edge.compatibilityStatus === "conflicted"),
          hasStale: compatibility.nodes.some(node => node.status === "stale-projection") || compatibility.relationships.some(edge => edge.compatibilityStatus === "stale"),
          hasUnsupported: compatibility.nodes.some(node => node.status === "unsupported") || compatibility.relationships.some(edge => edge.compatibilityStatus === "unsupported"), hasNodes: compatibility.nodes.length > 0});
        const planningReadiness = computePlanningReadiness({...plan, status: planningStatus});
        const issues: HeadlessAssetPreviewIssue[] = [...compatibility.diagnostics, ...compatibility.blockers.map(row => ({severity: "error" as const, code: row.code})),
          ...missing, ...selectionFailures.map(row => ({severity: "error" as const, code: row!.code}))]
          .slice(0, 201).map(row => ({severity: row.severity, category: "composition", code: row.code}));
        const latestPlan = await readPlan(workspaceId, planId); if (!current()) return denied;
        if (!isDeepStrictEqual(normalizeAssetCompositionPlan(nodeCopy(latestPlan) as AssetCompositionPlan), plan)) return unavailable;
        for (const [id, projection] of projections) {
          const latest = await readProjection(workspaceId, id); if (!current()) return denied;
          if (!latest || !isDeepStrictEqual(normalizeEffectiveAssetProjectionRecord(nodeCopy(latest) as EffectiveAssetProjectionRecord), projection)) return unavailable;
          await check(); if (!current()) return denied;
        }
        value = {workspaceId, kind: "saved-plan", planningStatus, planningReadiness, nodes: compatibility.nodes.map(node => ({nodeId: node.nodeId,
          ...(node.effectiveAssetReference ? {assetRef: {kind: node.effectiveAssetReference.kind, id: node.effectiveAssetReference.id,
            ...(node.effectiveAssetReference.version === undefined ? {} : {version: node.effectiveAssetReference.version})}} : {}), status: node.status})), issues, substitutions: [],
          sourcePlan: {planId, updatedAt: plan.updatedAt, status: plan.status}, executionReadiness: "not-checked", effects: "none"};
      }
      const result = readHeadlessAssetCompositionPreview(value, request);
      await check(); if (!current()) return denied;
      return result ? {ok: true, operation: "assets.preview-composition", value: result} as const : unavailable;
    } catch (error) {return error === denied || !current() ? denied : unavailable;}
  }
}
