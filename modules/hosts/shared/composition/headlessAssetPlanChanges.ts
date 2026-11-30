import {isDeepStrictEqual} from "node:util";
import {cloneStructuredJson, type StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createLocalAssetCompositionPlanRepositoryAdapter} from "../../../adapters/persistence/asset-composition";
import {createLocalEffectiveAssetProjectionRepositoryAdapter} from "../../../adapters/persistence/effective-asset-projections";
import {createLocalWorkspaceRepository} from "../../../adapters/persistence/workspace";
import type {AssetPlanChangeEffect, OwnedAssetPlanChanges} from "../../../adapters/persistence/system-builder/createStructuredHeadlessAssetPlanChangeStore";
import type {AssetPlanChangeReviewOptions} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import type {prepareStructuredHeadlessPlanStepWithAssetPlans} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import type {HeadlessPlanReviewTarget} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import {PrepareHeadlessAssetPlanChangeUseCase, UpdateHeadlessCompositionNodeRoleUseCase} from "../../../application/use-cases/asset/headless-asset-plan-change.use-case";
import {WorkspaceAssetAccessService} from "../../../application/services/asset/workspace-asset-access.service";
import {CreateAssetCompositionPlanUseCase, UpdateAssetCompositionPlanUseCase, AddProjectionToCompositionPlanUseCase,
  RemoveProjectionFromCompositionPlanUseCase, ConnectCompositionNodesUseCase, DisconnectCompositionNodesUseCase,
  ValidateAssetCompositionPlanUseCase} from "../../../application/use-cases/asset-composition";
import {headlessAssetPlanChangeTarget, readHeadlessSavedAssetPlanReference, readHeadlessPlanStepResult,
  type HeadlessAssetPlanChangeRequest, type HeadlessPlanStepRequest} from "../../../contracts/headless";
import {normalizeAssetCompositionPlan, type AssetCompositionPlan, type AssetCompositionNodeId} from "../../../contracts/asset-composition";

/** Trusted policy runs through the same owner as original metadata commands.
 * It must enforce the exact host/client/actor/workspace and required scopes. */
type Policy = (owner: StructuredDocumentStore, target: HeadlessPlanReviewTarget,
  request: HeadlessAssetPlanChangeRequest) => Promise<boolean>;
export function composeOwnedHeadlessAssetPlanChanges(rootDirectory: string, policy: Policy, now: () => number = Date.now): OwnedAssetPlanChanges {
  function original(owner: StructuredDocumentStore, target: HeadlessPlanReviewTarget, request: HeadlessAssetPlanChangeRequest, isCurrent: () => boolean) {
    if (owner.organizationId !== undefined || !isCurrent()) throw new Error("Asset plan transaction owner is unavailable.");
    const partition = owner.forOrganization(target.scope.organizationId);
    if (partition.organizationId !== target.scope.organizationId) throw new Error("Asset plan organization is unavailable.");
    const workspaceRepository = createLocalWorkspaceRepository({documents: partition, rootDirectory});
    const workspaceAccess = new WorkspaceAssetAccessService({workspaceRepository, workspaceAuthorization: {
      async authorizeWorkspaceOperation({workspace}) {
        if (workspace.organizationId !== target.scope.organizationId || workspace.workspaceId !== target.scope.workspaceId ||
            !isCurrent() || await policy(owner, target, request) !== true || !isCurrent()) throw new Error("Asset plan permission ended.");
      },
    }});
    return {workspaceAccess, plans: createLocalAssetCompositionPlanRepositoryAdapter({documents: partition, rootDir: rootDirectory}),
      projections: createLocalEffectiveAssetProjectionRepositoryAdapter({documents: partition, rootDir: rootDirectory})};
  }
  return {
    async validate(owner, effect, isCurrent) {
      const {target, request} = effect;
      const ports = original(owner, target, request, isCurrent);
      const compiler = new PrepareHeadlessAssetPlanChangeUseCase({organizationId: target.scope.organizationId,
        workspaceAccess: ports.workspaceAccess, plans: ports.plans, projections: ports.projections});
      const prepared = await compiler.execute(request, {hostIncarnationId: target.hostIncarnationId,
        context: {organizationId: target.scope.organizationId, principalId: target.scope.principalId, workspaceId: target.scope.workspaceId},
        clientId: target.scope.registeredClientId, isCurrent, stillAllowed: () => policy(owner, target, request)});
      return prepared.ok && isCurrent() && isDeepStrictEqual(prepared.prepared.request, request) &&
        prepared.prepared.sourceFingerprint === request.input.sourceFingerprint;
    },
    async mutate(owner, effect, isCurrent) {
      const {target, request} = effect, {change, idempotencyKey} = request.input;
      const ports = original(owner, target, request, isCurrent), targetWorkspaceId = target.scope.workspaceId,
        planId = headlessAssetPlanChangeTarget(request), base = {targetWorkspaceId, planId};
      const at = () => new Date(now()).toISOString();
      const deps = {repository: ports.plans, workspaceAccess: ports.workspaceAccess, now: at};
      let nodeIndex = 0, edgeIndex = 0;
      const create = new CreateAssetCompositionPlanUseCase({...deps, generatePlanId: () => planId});
      const add = new AddProjectionToCompositionPlanUseCase({...deps, projectionRepository: ports.projections,
        generateNodeId: () => `node.headless-${idempotencyKey}-${++nodeIndex}`});
      const connect = new ConnectCompositionNodesUseCase({...deps, generateRelationshipId: () => `edge.headless-${idempotencyKey}-${++edgeIndex}`});
      const validate = new ValidateAssetCompositionPlanUseCase({...deps, projectionRepository: ports.projections});
      const requirePlan = (result: {status: string; value?: AssetCompositionPlan}) => {
        if (result.status !== "success" || !result.value || !isCurrent()) throw new Error("Original asset plan command failed.");
        return normalizeAssetCompositionPlan(result.value);
      };
      let saved: AssetCompositionPlan;
      switch (change.kind) {
        case "create": saved = requirePlan(await create.execute({targetWorkspaceId, name: change.name, description: change.description})); break;
        case "build": {
          saved = requirePlan(await create.execute({targetWorkspaceId, name: change.name, description: change.description}));
          const nodes = new Map<string, AssetCompositionNodeId>();
          for (const asset of change.assets) {
            saved = requirePlan(await add.execute({...base, ...asset}));
            const selected = saved.nodes.find(node => node.selectedProjection.projectionId === asset.projectionId);
            if (!selected) throw new Error("Original selected node is unavailable.");
            nodes.set(asset.projectionId, selected.nodeId);
          }
          for (const edge of change.connections) {
            const sourceNodeId = nodes.get(edge.sourceProjectionId), targetNodeId = nodes.get(edge.targetProjectionId);
            if (!sourceNodeId || !targetNodeId) throw new Error("Original selected edge is unavailable.");
            saved = requirePlan(await connect.execute({...base, sourceNodeId, targetNodeId, relationshipKind: edge.relationshipKind}));
          }
          saved = requirePlan(await validate.execute(base)); break;
        }
        case "rename": saved = requirePlan(await new UpdateAssetCompositionPlanUseCase(deps).execute({...base, name: change.name, description: change.description})); break;
        case "select-projection": saved = requirePlan(await add.execute({...base, projectionId: change.projectionId, role: change.role, label: change.label})); break;
        case "remove-projection": saved = requirePlan(await new RemoveProjectionFromCompositionPlanUseCase(deps).execute({...base, projectionId: change.projectionId})); break;
        case "set-role": {
          const result = await new UpdateHeadlessCompositionNodeRoleUseCase(deps).execute({...base, nodeId: change.nodeId, role: change.role});
          if (!result) throw new Error("Original role update failed."); saved = normalizeAssetCompositionPlan(result); break;
        }
        case "connect": saved = requirePlan(await connect.execute({...base, sourceNodeId: change.sourceNodeId, targetNodeId: change.targetNodeId, relationshipKind: change.relationshipKind})); break;
        case "disconnect": saved = requirePlan(await new DisconnectCompositionNodesUseCase(deps).execute({...base, relationshipId: change.relationshipId})); break;
        case "validate": saved = requirePlan(await validate.execute(base)); break;
      }
      const observed = await ports.plans.readAssetCompositionPlanRecord(targetWorkspaceId, planId);
      // Original commands may return absent optional values as `undefined`;
      // JSON persistence omits them. Compare the entire stored JSON meaning.
      if (!observed || !isCurrent() || !isDeepStrictEqual(normalizeAssetCompositionPlan(observed), cloneStructuredJson(saved))) throw new Error("Saved asset plan is unconfirmed.");
      return readHeadlessSavedAssetPlanReference({workspaceId: targetWorkspaceId, planId, updatedAt: saved.updatedAt,
        planStatus: saved.status, executionReadiness: "not-checked"});
    },
  };
}

/** Proposal validation is metadata-only and uses the actual ledger owner. */
export function createOwnedAssetPlanReviewValidation(changes: OwnedAssetPlanChanges, isCurrent: () => boolean): NonNullable<AssetPlanChangeReviewOptions["validate"]> {
  return async (partition, target, requests, owner) => {
    if (owner.organizationId !== undefined || partition.organizationId !== target.scope.organizationId || !isCurrent()) return false;
    for (let index = 0; index < requests.length; index++) {
      const request = requests[index]; if (request.operation !== "assets.change-plan") continue;
      const effect: AssetPlanChangeEffect = {target, request, step: index + 1, approvalRevision: 1};
      if (!await changes.validate(owner, effect, isCurrent) || !isCurrent()) return "stale";
    }
    return true;
  };
}

type PreparedAssetStep = Extract<NonNullable<Awaited<ReturnType<typeof prepareStructuredHeadlessPlanStepWithAssetPlans>>>, {kind: "asset-plan"}>;
/** Only the original prepared transaction can write. This helper projects its
 * finite confirmed result and retains the original publication fence. */
export async function runPreparedHeadlessAssetPlanChange(options: {
  readonly prepared: PreparedAssetStep; readonly request: HeadlessPlanStepRequest;
  readonly canUse: () => Promise<boolean>;
}) {
  const {prepared, request, canUse} = options;
  const forbidden = {result: {ok: false, code: "headless.forbidden"}} as const;
  if (!prepared.isCurrent() || !await canUse() || !prepared.isCurrent()) return forbidden;
  const outcome = await prepared.run();
  if (!prepared.isCurrent() || !await canUse() || !prepared.isCurrent()) return forbidden;
  if (outcome.kind !== "committed" && outcome.kind !== "replayed") {
    const code = outcome.kind === "denied" ? "headless.forbidden" : outcome.kind === "stale" ? "headless.stale-revision"
      : outcome.kind === "capacity" ? "headless.operation-capacity" : outcome.kind === "key-expired" ? "headless.idempotency-expired"
      : "headless.operation-unconfirmed";
    return {result: {ok: false, code}} as const;
  }
  const {fingerprint, approvalRevision, step} = request.input;
  const result = readHeadlessPlanStepResult({ok: true, value: {kind: outcome.kind, operation: "assets.change-plan",
    reference: outcome.reference, fingerprint, approvalRevision, step, expiresAt: prepared.expiresAt}}, request.input,
    {allowLocalFileSave: false, allowAssetPlanChanges: true});
  return result.ok ? {result, publishIfCurrent: prepared.publishIfCurrent} : {result};
}
