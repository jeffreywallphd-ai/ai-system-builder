import { join } from "node:path";
import type { StructuredDocumentStore } from "../../../../adapters/persistence/shared";
import { createLocalConversationRepositoryAdapters } from "../../../../adapters/persistence/conversations";
import { createLocalExecutionRunRepositoryAdapters } from "../../../../adapters/persistence/execution-runs";
import { createLocalAssetCompositionPlanRepositoryAdapter } from "../../../../adapters/persistence/asset-composition";
import { createLocalRuntimeReadinessBindingRepositoryAdapter } from "../../../../adapters/persistence/runtime-readiness";
import { createLocalExecutionPlanRepositoryAdapter } from "../../../../adapters/persistence/execution-plans";
import { createLocalModelRegistryAdapter } from "../../../../adapters/persistence/model";
import { normalizeAssetCompositionNodeId, normalizeAssetCompositionPlanId } from "../../../../contracts/asset-composition";
import { normalizeEffectiveAssetProjectionId } from "../../../../contracts/effective-asset-projections";
import { normalizeExecutionAdapterReferenceId, normalizeExecutionPlanId } from "../../../../contracts/execution-plans";
import { normalizeExecutionApprovalId, normalizeExecutionRuntimeReferenceId } from "../../../../contracts/execution-runs";
import { normalizeConversationSessionId } from "../../../../contracts/conversations";
import { normalizeRuntimeReadinessBindingId } from "../../../../contracts/runtime-readiness";
import type { WorkspaceId } from "../../../../contracts/workspace";

/** Same saved source chain as the qualified Desktop software fixture. No model
 * is loaded; the real Root's original runtime port is controlled by its test. */
export async function seedManagedApprovedConversation(options: {
  readonly root: string; readonly documents: StructuredDocumentStore; readonly workspaceId: WorkspaceId;
  /** Trusted qualification input only; callers separately verify the exact files. */
  readonly modelDirectory?: string;
}) {
  const { root, documents, workspaceId } = options;
  const at = "2026-11-28T00:00:00.000Z";
  const repositoryOptions = { rootDir: root, documents, now: () => at };
  const stamps = { createdAt: at, updatedAt: at };
  const lifecycle = { ...stamps, blockers: [], diagnostics: [], provenance: [] };
  const compositionPlanId = normalizeAssetCompositionPlanId("managed-text-composition");
  const readinessBindingId = normalizeRuntimeReadinessBindingId("managed-text-readiness");
  const planId = normalizeExecutionPlanId("managed-text-plan");
  const adapterId = normalizeExecutionAdapterReferenceId("managed-text-adapter");
  const sessionId = normalizeConversationSessionId("managed-text-session");
  const approvalId = normalizeExecutionApprovalId("managed-text-approval");
  const runtimeId = normalizeExecutionRuntimeReferenceId("managed-text-runtime");
  const selection = { targetWorkspaceId: workspaceId, projectionId: normalizeEffectiveAssetProjectionId("managed-text-projection") };
  await createLocalAssetCompositionPlanRepositoryAdapter(repositoryOptions).saveAssetCompositionPlanRecord({ ...stamps,
    planId: compositionPlanId, targetWorkspaceId: workspaceId, name: "Synthetic text composition", status: "draft", selectedProjections: [selection],
    nodes: [{ ...stamps, nodeId: normalizeAssetCompositionNodeId("managed-text-node"), targetWorkspaceId: workspaceId,
      selectedProjection: selection, role: "ui-surface", status: "planned", requiredCapabilities: [],
      providedCapabilities: [{ kind: "text-output", key: "text-output" }], diagnostics: [], blockers: [] }],
    relationships: [], compatibilityDiagnostics: [], blockers: [], provenance: [],
    planningSummary: { totalNodes: 1, compatibleNodeCount: 1, blockedNodeCount: 0, conflictedNodeCount: 0,
      missingDependencyCount: 0, staleProjectionCount: 0, unsupportedCount: 0, totalRelationships: 0,
      compatibleRelationshipCount: 0, blockedRelationshipCount: 0, planningReadiness: "ready" } });
  await createLocalRuntimeReadinessBindingRepositoryAdapter(repositoryOptions).saveRuntimeReadinessBindingRecord({ ...lifecycle,
    readinessBindingId, targetWorkspaceId: workspaceId, compositionPlanId, status: "ready-for-setup",
    requirements: [], providerCandidates: [], bindingCandidates: [], bindings: [] });
  const plans = createLocalExecutionPlanRepositoryAdapter(repositoryOptions);
  await plans.saveExecutionPlan({ ...lifecycle, id: planId, workspaceId, sourceCompositionPlanId: compositionPlanId,
    sourceRuntimeReadinessBindingId: readinessBindingId, sourceReadinessStatus: "ready-for-setup", status: "ready-for-review",
    steps: [], dependencies: [], inputs: [], outputs: [], safetyGates: [], resourceEstimates: [],
    adapterReferences: [{ id: adapterId, kind: "provider-capability", status: "available-by-readiness", capabilityKind: "text-generation",
      sourceRuntimeReadinessBindingId: readinessBindingId, label: "Synthetic text adapter", blockers: [], diagnostics: [] }] });
  const models = createLocalModelRegistryAdapter({ rootDirectory: root, filePath: join(root, "models.json"), documents,
    now: () => at, discovery: { enabled: false } });
  const model = await models.saveModelReference({ workspaceId, modelRecordId: "model.managed-controlled-text", provider: "huggingface",
    modelId: "qualification/controlled-text", displayName: "Controlled text model", inferenceMode: "chat", taskTags: ["text-generation"], artifactForm: "full-model" });
  await models.registerDownloadedModel({ workspaceId, modelRecordId: model.model.modelRecordId, provider: "huggingface",
    modelId: "qualification/controlled-text", displayName: "Controlled text model", source: "local", artifactForm: "full-model",
    inferenceMode: "chat", taskTags: ["text-generation"], localPath: options.modelDirectory ?? join(root, "unused-controlled-model") });
  const execution = createLocalExecutionRunRepositoryAdapters(repositoryOptions);
  const conversations = createLocalConversationRepositoryAdapters(repositoryOptions);
  await execution.executionRuntimeReferenceRepository.saveExecutionRuntimeReference({ id: runtimeId, workspaceId,
    sourceExecutionPlanAdapterReferenceId: adapterId, sourceRuntimeReadinessBindingId: readinessBindingId,
    runtimeKind: "python-sidecar", capabilityKind: "text-generation", selectedModelRecordId: model.model.modelRecordId,
    label: "Synthetic runtime", status: "supported", blockers: [], diagnostics: [] });
  await execution.executionApprovalRepository.saveExecutionApproval({ ...lifecycle, id: approvalId, workspaceId,
    sourceExecutionPlanId: planId, conversationSessionId: sessionId, approvalKind: "conversation-session-execution", approvalStatus: "granted",
    label: "Synthetic text approval", runtimeReferenceId: runtimeId, sourcePlanRevision: at, sourceReadinessRevision: at, grantedAt: at });
  await conversations.conversationSessionRepository.saveConversationSession({ ...lifecycle, id: sessionId, workspaceId,
    sourceExecutionPlanId: planId, sourceCompositionPlanId: compositionPlanId, sourceRuntimeReadinessBindingId: readinessBindingId,
    status: "approved", systemLabel: "Synthetic text conversation", executionApprovalId: approvalId,
    executionApprovalStatus: "granted", runtimeReferenceId: runtimeId, turnIds: [] });
  return { workspaceId, planId, planRevision: at, sessionId, approvalId, runtimeId, plans, conversations, execution };
}
