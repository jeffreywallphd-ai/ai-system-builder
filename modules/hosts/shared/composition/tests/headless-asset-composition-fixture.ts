import assert from "node:assert/strict";
import {createInMemoryStructuredDocumentStore, writeDocumentRecord, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createLocalWorkspaceRepository, createLocalWorkspaceSystemPackActivationRepository} from "../../../../adapters/persistence/workspace";
import {createLocalAssetDefinitionRepositoryAdapter} from "../../../../adapters/persistence/asset";
import {createStructuredAssetStudioAssetDraftRepository} from "../../../../adapters/persistence/asset-studio/createStructuredAssetStudioAssetDraftRepository";
import {createLocalAssetCompositionPlanRepositoryAdapter} from "../../../../adapters/persistence/asset-composition";
import {createLocalEffectiveAssetProjectionRepositoryAdapter} from "../../../../adapters/persistence/effective-asset-projections";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeAssetId, type AssetDefinition} from "../../../../contracts/asset";
import {normalizeAssetStudioAssetDraftRecord} from "../../../../contracts/asset-studio";
import {ASSET_IMPLEMENTATION_BACKING_RESOURCE_MEDIA_TYPE} from "../../../../contracts/asset-implementation";
import {normalizeAssetCompositionPlan} from "../../../../contracts/asset-composition";
import {normalizeEffectiveAssetProjectionRecord} from "../../../../contracts/effective-asset-projections";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessAssetCandidate, type HeadlessAssetCompositionPreviewRequest, type HeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createCanonicalSystemBuilderStructure} from "../../../../application/services/system-builder";
import {createSystemBuilderModelBinding} from "../../../../contracts/system-builder";
import {createSystemFoundationWorkspaceActivation} from "../../../../application/use-cases/workspace/workspace-system-pack-activation-policy";
import {SYSTEM_FOUNDATION_CURRENT_PACK_VERSION} from "../../../../application/services/asset-packs/system-packs/system-foundation-pack.constants";
import {composeHeadlessAssetCompositionPreview} from "../headlessAssetCompositionPreview";

export const organizationId = createOrganizationId("preview-host-org"), workspaceId = createWorkspaceId("preview-host-workspace");
export const hostIncarnationId = "77f23dce-c69d-40d4-80cc-6496ac6c0428" as HeadlessHostIncarnationId;
export const principalId = "synthetic.preview-owner", at = "2026-11-30T00:00:00.000Z";
export const assetRef = (id: string) => ({kind: "asset-definition-version" as const, id: normalizeAssetId(id), version: "1.0.0"});
export function workflowCandidate(): HeadlessAssetCandidate {
  return {profile: "workflow", nodes: [{nodeId: "data", definitionRef: assetRef("example.data")},
    {nodeId: "format", definitionRef: assetRef("example.format"), configuration: {prefix: "Private selected prefix"}},
    {nodeId: "report", definitionRef: assetRef("example.report")}], roots: ["data", "format", "report"], placements: [], bindings: [
    {bindingId: "data-to-format", bindingKind: "output", sourceNodeId: "data", targetNodeId: "format", sourcePortId: "out", targetPortId: "in"},
    {bindingId: "format-to-report", bindingKind: "output", sourceNodeId: "format", targetNodeId: "report", sourcePortId: "out", targetPortId: "in"}]};
}
export function formCandidate(): HeadlessAssetCandidate {
  const seed = createCanonicalSystemBuilderStructure({systemId: "preview-form", compositionId: "preview-form.composition", name: "Contact form",
    actorId: principalId, timestamp: at, profile: "interactive", starter: "form"});
  return {profile: "interactive", layoutPresetRef: seed.structure.layoutPresetRef as HeadlessAssetCandidate["layoutPresetRef"],
    nodes: seed.instances.map(instance => ({nodeId: String(instance.instanceId), definitionRef: {kind: "asset-definition-version", id: instance.definitionRef.id,
      version: instance.definitionRef.version!}, configuration: instance.selectedConfiguration})), roots: seed.rootInstanceRefs.map(ref => String(ref.id)),
    placements: seed.placements.map(edge => ({parentNodeId: String(edge.parentInstanceRef.id), childNodeId: String(edge.childInstanceRef.id), slotId: edge.slotId, order: edge.order})), bindings: []};
}
export const previewRequest = (candidate = workflowCandidate()): HeadlessAssetCompositionPreviewRequest => ({version, operation: "assets.preview-composition",
  input: {hostIncarnationId, workspaceId, selection: {kind: "candidate", candidate}}});

/** Published synthetic metadata is setup, never evidence of a publication workflow. */
export async function createAssetPreviewFixture() {
  const rootDirectory = "synthetic-preview-root", documents = createInMemoryStructuredDocumentStore().forOrganization(organizationId);
  const options = {documents, rootDirectory}, workspaces = createLocalWorkspaceRepository(options);
  await workspaces.saveWorkspace({workspaceId, organizationId, displayName: "Preview fixture", status: "active", createdAt: at, updatedAt: at});
  await createLocalWorkspaceSystemPackActivationRepository(options).saveWorkspaceSystemPackActivation(
    createSystemFoundationWorkspaceActivation(workspaceId, at, undefined, SYSTEM_FOUNDATION_CURRENT_PACK_VERSION));
  const output = {portId: "out", direction: "output" as const, contract: {contractKind: "text" as const}};
  const input = {portId: "in", direction: "input" as const, contract: {contractKind: "text" as const}, cardinality: {minConnections: 1, maxConnections: 1}};
  const define = (id: string, assetType: AssetDefinition["assetType"], ports: AssetDefinition["ports"]): AssetDefinition => ({definitionId: normalizeAssetId(id), version: "1.0.0",
    assetType, assetFamily: "behavioral", displayName: id, description: "Synthetic planning asset", lifecycleStatus: "published", provenance: {sourceKind: "human-authored"}, ports});
  const definitions = [define("example.data", "data-source", [output]), {...define("example.format", "workflow-step", [input, output]),
    configurationSchema: {fields: [{fieldId: "prefix", valueKind: "string" as const, required: true}]}, defaultConfiguration: {prefix: "Private default prefix"},
    configurationExamples: [{label: "Private example", values: {prefix: "Private example value"}}]}, define("example.report", "document", [input]),
    {...define("conversation.message-composer", "ui-component", []), defaultConfiguration: {modelBinding: createSystemBuilderModelBinding("model.synthetic")}}];
  const repository = createLocalAssetDefinitionRepositoryAdapter({documents, rootDir: rootDirectory});
  const studio = createStructuredAssetStudioAssetDraftRepository(documents);
  for (const definition of definitions) {
    await repository.saveDefinition(definition);
    const id = String(definition.definitionId), definitionRef = assetRef(id), implementationDraftId = `implementation.${id}`, sourceSnapshotId = `snapshot.${id}`;
    const artifact = {artifactId: `artifact.${id}`, kind: "source" as const, digest: `sha256:${"a".repeat(64)}`, mediaType: ASSET_IMPLEMENTATION_BACKING_RESOURCE_MEDIA_TYPE, sizeBytes: 120};
    await studio.create(normalizeAssetStudioAssetDraftRecord({draftId: `studio.${id}` as never, workspaceId, definitionRef,
      semanticDefinition: {assetType: definition.assetType, assetFamily: definition.assetFamily, displayName: id, description: "Synthetic metadata seed"},
      implementationDraftId: implementationDraftId as never,
      source: {artifact: artifact as never, files: [{path: "backend/logic.ts", role: "backend-logic", mediaType: "text/typescript", sizeCharacters: 31, editable: true}], totalCharacters: 31},
      status: "published", revision: 2, provenance: {kind: "studio-from-scratch", createdAt: at, createdBy: principalId},
      review: {sourceSnapshotId: sourceSnapshotId as never, sourceArtifact: artifact as never, materializedFromRevision: 1, materializedAt: at, materializedBy: principalId},
      publication: {definitionRef, implementationDraftId: implementationDraftId as never, sourceSnapshotId: sourceSnapshotId as never, publishedAt: at, publishedBy: principalId},
      createdAt: at, updatedAt: at, createdBy: principalId}));
  }
  await writeDocumentRecord(options, "model-registry/models.json", {models: [{workspaceId, modelRecordId: "model.synthetic", displayName: "Private model metadata", source: "local",
    lifecycleStatus: "downloaded", artifactForm: "full-model", provider: "huggingface", modelId: "synthetic/metadata", createdAt: at, taskTags: ["chat"], validationStatus: "valid"}]});
  const effectiveAssetReference = assetRef("example.data"), projectionId = "projection.data" as never;
  const projection = normalizeEffectiveAssetProjectionRecord({projectionId, targetWorkspaceId: workspaceId,
    source: {sourceKind: "workspace-authored", targetWorkspaceId: workspaceId, effectiveAssetReference},
    target: {targetWorkspaceId: workspaceId, effectiveAssetReference, intendedPolicy: "safe-fields-only"}, effectiveAssetReference, sourceKind: "workspace-authored", status: "ready", policy: "safe-fields-only",
    projectedFields: {}, diagnostics: [], blockers: [], provenance: {kind: "projected-from-authored-asset-revision", targetWorkspaceId: workspaceId, operationAt: at}, createdAt: at, updatedAt: at});
  const plan = normalizeAssetCompositionPlan({planId: "plan.data" as never, targetWorkspaceId: workspaceId, name: "Synthetic saved plan", status: "draft",
    selectedProjections: [{targetWorkspaceId: workspaceId, projectionId, effectiveAssetReference}], nodes: [{nodeId: "node.data" as never, targetWorkspaceId: workspaceId,
      selectedProjection: {targetWorkspaceId: workspaceId, projectionId}, effectiveAssetReference, role: "data-source", status: "planned", requiredCapabilities: [], providedCapabilities: [],
      diagnostics: [], blockers: [], createdAt: at, updatedAt: at}], relationships: [], compatibilityDiagnostics: [], blockers: [], provenance: [], createdAt: at, updatedAt: at,
    planningSummary: {totalNodes: 1, compatibleNodeCount: 0, blockedNodeCount: 0, conflictedNodeCount: 0, missingDependencyCount: 0, staleProjectionCount: 0, unsupportedCount: 0,
      totalRelationships: 0, compatibleRelationshipCount: 0, blockedRelationshipCount: 0, planningReadiness: "draft-not-yet-validated"}});
  await createLocalEffectiveAssetProjectionRepositoryAdapter({documents, rootDir: rootDirectory}).saveEffectiveAssetProjectionRecord(projection);
  const plans = createLocalAssetCompositionPlanRepositoryAdapter({documents, rootDir: rootDirectory}); await plans.saveAssetCompositionPlanRecord(plan);
  const state = {allowed: true, modelAllowed: true, live: true, planning: true, opens: 0, reads: 0, modelReads: 0, writes: 0, policies: 0, afterRead: false,
    onOpen: (() => {}) as () => void | Promise<void>, onRead: (() => {}) as () => void | Promise<void>, onPolicy: () => {},
    ownerOverride: undefined as unknown, replyOverride: undefined as unknown, scopes: [] as string[][]};
  const noWrite = async (): Promise<never> => {state.writes++; assert.fail("Preview must not write, delete, install or discover models.");};
  function readOnly(store: StructuredDocumentStore): StructuredDocumentStore {
    return {organizationId: store.organizationId, forOrganization: id => readOnly(store.forOrganization(id)),
      async readDocument<T>(namespace: string, key: string) {if (namespace.includes("model-registry") || key.includes("model-registry")) state.modelReads++;
        return store.readDocument<T>(namespace, key);},
      listDocuments: store.listDocuments.bind(store), listNamespaces: store.listNamespaces.bind(store), writeDocument: noWrite, deleteDocument: noWrite,
      runInTransaction: work => store.runInTransaction(transaction => work(readOnly(transaction)))};
  }
  const readonlyDocuments = readOnly(documents);
  const owner = await composeHeadlessAssetCompositionPreview(readonlyDocuments, rootDirectory, {async authorize(id, _operation, scope) {
    assert.equal(id, workspaceId); assert.equal(scope, "asset:read"); if (!state.allowed) throw new Error("Synthetic asset denial.");
  }});
  const identity = {organizationId, principalId, purpose: "plan-review" as "plan-review" | "agent", registeredClientId: "synthetic-preview-client"};
  const authorization = {async authorizeWorkspaceOperation(request: {requiredScopes: readonly string[]}) {
    state.scopes.push([...request.requiredScopes]); state.policies++; state.onPolicy();
    if (!state.allowed || (!state.modelAllowed && request.requiredScopes.includes("model:read"))) throw new Error("Synthetic policy denial.");
  }};
  const getAssetCompositionPreview = async () => {state.opens++; await state.onOpen();
    if (state.ownerOverride !== undefined) return state.ownerOverride as typeof owner;
    return {async execute(request: unknown, authority: Parameters<typeof owner.execute>[1]) {
      state.reads++; await state.onRead();
      const reply = state.replyOverride === undefined ? await owner.execute(request, authority) : state.replyOverride;
      state.afterRead = true; return reply as Awaited<ReturnType<typeof owner.execute>>;
    }} as typeof owner;
  };
  const unexpected = (): never => assert.fail("Preview must not initialize headed features, providers or execution.");
  const savedRequest: HeadlessAssetCompositionPreviewRequest = {version, operation: "assets.preview-composition", input: {hostIncarnationId, workspaceId, selection: {kind: "saved-plan", planId: plan.planId}}};
  return {state, identity, authorization, getAssetCompositionPreview, unexpected, owner, documents: readonlyDocuments, registrationDocuments: documents,
    workspaces, plans, plan, savedRequest, definitions};
}
