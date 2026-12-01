import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";

import {createFixture} from "../../asset-authoring/tests/asset-derived-customization-fixture";
import {ReadAssetDerivedCustomizationDraftViewUseCase} from "../../asset-authoring";
import {ReadSavedStudioDraftUseCase} from "../../asset-studio";
import {ASSET_IMPLEMENTATION_BACKING_RESOURCE_MEDIA_TYPE, describeAssetImplementationBackingResourceFiles} from "../../../../contracts/asset-implementation";
import {normalizeAssetStudioAssetDraftRecord} from "../../../../contracts/asset-studio";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeAssetId, type AssetDefinition, type AssetReference} from "../../../../contracts/asset";
import {normalizeEffectiveAssetProjectionRecord} from "../../../../contracts/effective-asset-projections";
import {createLocalAssetCompositionPlanRepositoryAdapter} from "../../../../adapters/persistence/asset-composition";
import {createLocalEffectiveAssetProjectionRepositoryAdapter} from "../../../../adapters/persistence/effective-asset-projections";
import {CreateAssetCompositionPlanUseCase, AddProjectionToCompositionPlanUseCase, ReadAssetCompositionPlanUseCase} from "../../asset-composition";
import {PreviewHeadlessAssetCompositionUseCase} from "../headless-asset-composition-preview.use-case";
import {readUiControlLeaseTarget, type HeadlessAssetWindowTarget} from "../../../../contracts/headless";
import type {AssetWindowContentsReadPort} from "../../../ports/asset/asset-window-contents-read.port";
import {ReadAssetWindowContentsUseCase} from "../read-asset-window-contents.use-case";
import {capturePrivateAssetViewData} from "../../../services/asset/private-asset-view-data";

const at = "2026-12-01T00:00:00.000Z";
export async function createAssetWindowContentsFixture() {
  const f = await createFixture(), workspaceId = f.workspaceA;
  const organizationId = f.documents.organizationId!;
  const state = {allowed: true, live: true, reads: [] as string[], writes: 0, policyCalls: 0,
    onPolicy: () => {}, onRead: (_name: string) => {}, afterRead: (_name: string, value: unknown) => value};
  const workspaceAccess = {async authorize(id: unknown, _operation: string, scope: unknown) {
    assert.equal(id, workspaceId); assert.equal(scope, "asset:read"); if (!state.allowed) throw new Error("Synthetic private denial.");
  }};
  const bundle = {formatVersion: "1.0" as const, files: [{path: "backend/report.ts", role: "backend-logic" as const,
    mediaType: "text/typescript", content: "export const report = 'original saved report';"}]};
  const artifact = await f.artifacts.putImmutable({workspaceId, kind: "source", mediaType: ASSET_IMPLEMENTATION_BACKING_RESOURCE_MEDIA_TYPE,
    content: JSON.stringify(bundle)});
  const studioRecord = normalizeAssetStudioAssetDraftRecord({workspaceId, draftId: "studio-draft.window",
    definitionRef: {kind: "asset-definition-version", id: "asset.saved-report", version: "1.0.0"},
    semanticDefinition: {assetType: "tool", assetFamily: "behavioral", displayName: "Saved report", description: "A complete saved reporting tool.", defaultConfiguration: {month: "January"}},
    implementationDraftId: "implementation-draft.window", status: "draft", revision: 1,
    source: {artifact, files: describeAssetImplementationBackingResourceFiles(bundle), totalCharacters: bundle.files[0].content.length},
    provenance: {kind: "studio-from-scratch", createdAt: at, createdBy: "fixture.author"}, createdAt: at, updatedAt: at, createdBy: "fixture.author"} as never);
  const studioOwner = new ReadSavedStudioDraftUseCase({workspaceAccess, drafts: {async read(id, draftId) {
    return id === workspaceId && draftId === studioRecord.draftId ? studioRecord : undefined;
  }}, artifacts: f.artifacts});
  const saved = await f.workflow.create({workspaceId, baseDefinitionRef: f.baseRef, baseImplementationReleaseId: f.releaseId,
    derivedDefinitionRef: f.derivedRef, semanticPatch: {"display-name": "Saved custom report", "default-configuration": {label: "Actual saved label"}},
    sourceChanges: [{operation: "upsert", path: "backend/logic.ts", content: "export const behavior = 'actual saved overlay';"}], actorId: "fixture.author"});
  assert.equal(saved.kind, "success"); if (saved.kind !== "success") assert.fail("Missing saved customization.");
  const customizationOwner = new ReadAssetDerivedCustomizationDraftViewUseCase({workspaceAccess,
    customizations: f.constructorOptions.customizations, targets: f.targets, artifacts: f.artifacts});
  const plans = createLocalAssetCompositionPlanRepositoryAdapter({documents: f.documents, rootDir: "."});
  const projections = createLocalEffectiveAssetProjectionRepositoryAdapter({documents: f.documents, rootDir: "."});
  // Fixture construction has its own seed authority. Every reader below keeps
  // the monitored, strictly read-only authorization port.
  const seedAccess = {async authorize(id: unknown) {assert.equal(id, workspaceId);}};
  const created = await new CreateAssetCompositionPlanUseCase({repository: plans, workspaceAccess: seedAccess,
    generatePlanId: () => "plan.saved-window", now: () => at}).execute({targetWorkspaceId: workspaceId, name: "Weekly report", description: "Collect, format and report."});
  assert.equal(created.status, "success"); if (created.status !== "success") assert.fail("Missing saved plan.");
  const defs: AssetDefinition[] = [
    {definitionId: normalizeAssetId("asset.report-data"), version: "1.0.0", assetType: "data-source", assetFamily: "behavioral", displayName: "Report data", description: "Collect report rows.", lifecycleStatus: "published", provenance: {sourceKind: "human-authored"}},
    (await f.definitions.getDefinition(f.baseRef))!,
    {definitionId: normalizeAssetId("asset.report-output"), version: "1.0.0", assetType: "document", assetFamily: "resource-backed", displayName: "Report document", description: "Present report results.", lifecycleStatus: "published", provenance: {sourceKind: "human-authored"}},
  ];
  for (let index = 0; index < defs.length; index++) {
    const definition = defs[index]; await f.definitions.saveDefinition(definition);
    const reference = {kind: "asset-definition-version" as const, id: normalizeAssetId(definition.definitionId), version: definition.version};
    const projectionId = `projection.window-${index}` as never;
    await projections.saveEffectiveAssetProjectionRecord(normalizeEffectiveAssetProjectionRecord({projectionId, targetWorkspaceId: workspaceId,
      source: {sourceKind: "workspace-authored", targetWorkspaceId: workspaceId, effectiveAssetReference: reference},
      target: {targetWorkspaceId: workspaceId, effectiveAssetReference: reference, intendedPolicy: "safe-fields-only"},
      effectiveAssetReference: reference, sourceKind: "workspace-authored", status: "ready", policy: "safe-fields-only", projectedFields: {}, diagnostics: [], blockers: [],
      provenance: {kind: "projected-from-authored-asset-revision", targetWorkspaceId: workspaceId, operationAt: at}, createdAt: at, updatedAt: at}));
    const added = await new AddProjectionToCompositionPlanUseCase({repository: plans, projectionRepository: projections, workspaceAccess: seedAccess,
      generateNodeId: () => `node.window-${index}`, now: () => at}).execute({targetWorkspaceId: workspaceId, planId: created.value.planId,
      projectionId, role: (["data-source", "processor", "output"] as const)[index]});
    assert.equal(added.status, "success");
  }
  const registry = {async listDefinitionCards() {assert.fail("Native contents perform no discovery.");},
    async readDefinitionDetail(ref: AssetReference) {const definition = await f.definitions.getDefinition(ref); return definition ? {definition} : undefined;}};
  const previewOwner = new PreviewHeadlessAssetCompositionUseCase({organizationId, workspaceAccess, registry, plans, projections});
  const planOwner = new ReadAssetCompositionPlanUseCase({repository: plans, workspaceAccess});
  const watch = async <T>(name: string, read: () => Promise<T>): Promise<T> => {
    state.reads.push(name); state.onRead(name); return state.afterRead(name, await read()) as T;
  };
  const readers: AssetWindowContentsReadPort = {
    async readDefinition(ref, options) {
      assert.equal(this, readers); assert.equal(options?.workspaceId, workspaceId); assert.equal(options?.includeValidation, false);
      const detail = await watch("definition", () => registry.readDefinitionDetail(ref));
      return detail && {...detail, effectiveSourceSummary: {effectiveSourceKind: "user-library-linked", targetWorkspaceId: workspaceId,
        assetReference: ref, relationshipKind: "link"}};
    },
    async readStudio(query) {assert.equal(this, readers); return watch("studio", async () => {const result = await studioOwner.execute(query); return result.ok ? result.value : undefined;});},
    async readCustomization(query) {assert.equal(this, readers); return watch("customization", () => customizationOwner.execute(query));},
    async readPlan(query) {assert.equal(this, readers); return watch("plan", async () => {const result = await planOwner.execute(query); return result.status === "success" ? result.value : undefined;});},
    async previewPlan(query, authority) {assert.equal(this, readers); return watch("preview", async () => {const result = await previewOwner.execute(query, authority); return result.ok ? result.value : undefined;});},
  };
  Object.assign(readers, {save() {state.writes++; assert.fail("Private view reads cannot save.");}});
  const target = readUiControlLeaseTarget({hostIncarnationId: randomUUID(), windowId: randomUUID(), uiIncarnationId: randomUUID(),
    workspaceId, requestId: randomUUID(), attemptId: randomUUID(), leaseId: randomUUID(), generation: 1})!;
  const authority = {target, context: {organizationId, principalId: "fixture.reader", workspaceId}, isCurrent: () => state.live,
    async stillAllowed() {state.policyCalls++; state.onPolicy(); return state.allowed;}};
  const dependencies = {organizationId, workspaceAccess, readers}, owner = new ReadAssetWindowContentsUseCase(dependencies);
  const targets: HeadlessAssetWindowTarget[] = [
    {kind: "catalog", definitionRef: f.baseRef}, {kind: "user-library", definitionRef: f.baseRef},
    {kind: "studio-draft", draftId: studioRecord.draftId, expectedRevision: studioRecord.revision},
    {kind: "derived-draft", customizationId: saved.value.customizationId, expectedRevision: saved.value.revision},
    ...(["composition-plan", "setup", "validation"] as const).map(kind => ({kind, planId: created.value.planId, planUpdatedAt: at})),
  ];
  return {...f, state, targets, authority, dependencies, owner, readers, studioRecord, saved: saved.value, plans, projections};
}

