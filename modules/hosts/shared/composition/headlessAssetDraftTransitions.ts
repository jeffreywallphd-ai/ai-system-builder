import type {AssetDraftTransitionReviewOptions} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import type {prepareStructuredHeadlessPlanStepWithAssetDraftTransitions} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import {readHeadlessPlanStepResult, type HeadlessPlanStepRequest} from "../../../contracts/headless";
export {captureHeadlessAssetDraftTransitionConfiguration} from "./headlessAssetDraftChanges";
import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {cloneStructuredJson, type StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createLocalWorkspaceRepository} from "../../../adapters/persistence/workspace";
import {createLocalAssetDefinitionRepositoryAdapter} from "../../../adapters/persistence/asset";
import {createStructuredAssetStudioAssetDraftRepository} from "../../../adapters/persistence/asset-studio";
import {createStructuredAssetDerivedCustomizationRepository} from "../../../adapters/persistence/asset-authoring";
import {createStructuredAssetImplementationRepository, createStructuredAssetImplementationBackingResourceRepository} from "../../../adapters/persistence/asset-implementation";
import {createStructuredAssetDefinitionPublication} from "../../../adapters/persistence/asset-publication";
import type {AssetDraftTransitionEffect, OwnedAssetDraftTransitions} from "../../../adapters/persistence/system-builder/createStructuredHeadlessAssetDraftTransitionStore";
import type {AssetImplementationArtifactPort} from "../../../application/ports/asset-implementation";
import {WorkspaceAssetAccessService} from "../../../application/services/asset/workspace-asset-access.service";
import {AssetDerivedCustomizationTargetCatalogService} from "../../../application/services/asset";
import {AssetStudioAssetDraftWorkflowUseCase} from "../../../application/use-cases/asset-studio";
import {AssetDerivedCustomizationWorkflowUseCase} from "../../../application/use-cases/asset-authoring";
import {PrepareHeadlessAssetDraftTransitionUseCase} from "../../../application/use-cases/asset/headless-asset-draft-transition.use-case";
import {captureHeadlessAssetPlanningMethod as capture} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {headlessAssetDraftTransitionTarget, readHeadlessAssetDraftTransitionReference} from "../../../contracts/headless";
import {normalizeSha256Digest, normalizeAssetImplementationBackingResourceBundle} from "../../../contracts/asset-implementation";
import {normalizeAssetStudioAssetDraftId} from "../../../contracts/asset-studio";
import {normalizeAssetCustomizationId} from "../../../contracts/asset-authoring";
import {captureHeadlessAssetArtifactSource, type CapturedHeadlessAssetArtifacts} from "./headlessAssetDraftArtifacts";

/** Internal composition only. The existing approved-step engine must supply its
 * exact original authorization and approval fence before calling the store.
 * Every metadata repository below belongs to that store's supplied transaction.
 * No public operation, tool, approval ledger, source admission or runtime starts. */
export function composeOwnedHeadlessAssetDraftTransitions(rootDirectory: string,
  originalArtifacts: AssetImplementationArtifactPort | CapturedHeadlessAssetArtifacts,
  definitionScope: "organization" | "platform",
  policy: (owner: StructuredDocumentStore, effect: AssetDraftTransitionEffect) => Promise<boolean>,
  now: () => number = Date.now): OwnedAssetDraftTransitions {
  if (definitionScope !== "organization" && definitionScope !== "platform") throw new Error("Original definition placement is unavailable.");
  const source = captureHeadlessAssetArtifactSource(originalArtifacts);
  const allowed = async (owner: StructuredDocumentStore, effect: AssetDraftTransitionEffect, current: () => boolean) => {
    if (!current() || await policy(owner, effect) !== true || !current()) throw new Error("Asset draft permission ended.");
  };
  function original(owner: StructuredDocumentStore, effect: AssetDraftTransitionEffect, current: () => boolean) {
    const {target, request} = effect, {scope} = target;
    if (owner.organizationId !== undefined || !current() || request.input.workspaceId !== scope.workspaceId)
      throw new Error("Asset draft transaction owner is unavailable.");
    const partition = owner.forOrganization(scope.organizationId);
    if (partition.organizationId !== scope.organizationId) throw new Error("Asset draft organization is unavailable.");
    const {putImmutable: originalPut, readVerified: originalRead} = source.forOwner(owner,
      {organizationId: scope.organizationId, workspaceId: scope.workspaceId});
    const workspaceAccess = new WorkspaceAssetAccessService({workspaceRepository: createLocalWorkspaceRepository({documents: partition, rootDirectory}),
      workspaceAuthorization: {async authorizeWorkspaceOperation({workspace}) {
        if (workspace.organizationId !== scope.organizationId || workspace.workspaceId !== scope.workspaceId) throw new Error("Asset draft workspace is unavailable.");
        await allowed(owner, effect, current);
      }}});
    const artifacts: AssetImplementationArtifactPort = {
      async putImmutable(input) {
        // Original review owners write only immutable source bundles.
        if (input.workspaceId !== scope.workspaceId || input.kind !== "source" || typeof input.content !== "string")
          throw new Error("Asset draft artifact scope is unavailable.");
        await allowed(owner, effect, current);
        const descriptor = await originalPut(input);
        await allowed(owner, effect, current);
        // Original content-addressed stores may report an existing object. Never
        // acknowledge it without verifying the actual requested bytes as well.
        const bytes = await originalRead<Uint8Array>(scope.workspaceId, descriptor);
        await allowed(owner, effect, current);
        if (!(bytes instanceof Uint8Array) || !Buffer.from(bytes).equals(Buffer.from(input.content, "utf8")))
          throw new Error("Asset draft artifact is unconfirmed.");
        return descriptor;
      },
      async readVerified<T>(workspaceId: Parameters<AssetImplementationArtifactPort["readVerified"]>[0], descriptor: Parameters<AssetImplementationArtifactPort["readVerified"]>[1]) {
        // The original target catalog resolves legitimate Foundation backing in
        // its own workspace. Callers cannot supply artifact locators here.
        await allowed(owner, effect, current);
        const value = await originalRead<T>(workspaceId, descriptor);
        await allowed(owner, effect, current);
        return value;
      },
    };
    const definitions = createLocalAssetDefinitionRepositoryAdapter({documents: definitionScope === "platform" ? owner : partition, rootDir: rootDirectory}),
      studio = createStructuredAssetStudioAssetDraftRepository(partition), customizations = createStructuredAssetDerivedCustomizationRepository(partition),
      implementations = createStructuredAssetImplementationRepository(partition), backingResources = createStructuredAssetImplementationBackingResourceRepository(partition);
    const targets = new AssetDerivedCustomizationTargetCatalogService({workspaceAccess, definitions, implementations, backingResources, artifacts});
    const compiler = new PrepareHeadlessAssetDraftTransitionUseCase({organizationId: scope.organizationId, workspaceAccess, definitions, studio, customizations, targets});
    const at = () => new Date(now()).toISOString();
    const publication = createStructuredAssetDefinitionPublication({documents: owner, ownerDocuments: partition, artifacts, definitionScope});
    const studioOwner = new AssetStudioAssetDraftWorkflowUseCase({workspaceAccess, definitions, implementations, artifacts, publication, drafts: studio,
      authoringOrigin: "ai-generated", nextDraftId: invalid, now: at});
    const derivedOwner = new AssetDerivedCustomizationWorkflowUseCase({workspaceAccess, definitions, implementations, artifacts, publication, targets, customizations,
      authoringOrigin: "ai-generated", nextCustomizationId: invalid, now: at,
      digestText: value => normalizeSha256Digest("sha256:" + createHash("sha256").update(value).digest("hex"))});
    const validate = async () => {
      const prepared = await compiler.execute(request, {hostIncarnationId: target.hostIncarnationId, clientId: scope.registeredClientId,
        context: {organizationId: scope.organizationId, principalId: scope.principalId, workspaceId: scope.workspaceId},
        isCurrent: current, stillAllowed: () => policy(owner, effect)});
      return prepared.ok && current() && isDeepStrictEqual(prepared.prepared.request, request) &&
        prepared.prepared.sourceFingerprint === request.input.sourceFingerprint;
    };
    return {studio, customizations, studioOwner, derivedOwner, validate, implementations, artifacts, definitions};
  }
  return {
    async validate(owner, effect, current) {return original(owner, effect, current).validate();},
    async mutate(owner, effect, current) {
      const ports = original(owner, effect, current);
      if (!await ports.validate() || !current()) return undefined;
      const {change} = effect.request.input, {workspaceId, principalId: actorId} = effect.target.scope;
      const identity = headlessAssetDraftTransitionTarget(effect.request);
      const common = {workspaceId, actorId, expectedRevision: change.expectedRevision};
      let record;
      switch (change.kind) {
        case "review-studio": case "publish-studio": {
          const command = {...common, draftId: normalizeAssetStudioAssetDraftId(change.draftId)};
          const result = change.kind === "review-studio" ? await ports.studioOwner.review(command) : await ports.studioOwner.publish(command);
          if (!result.ok) return undefined; record = result.value; break;
        }
        case "review-derived": case "publish-derived": {
          const command = {...common, customizationId: normalizeAssetCustomizationId(change.customizationId)};
          const result = change.kind === "review-derived" ? await ports.derivedOwner.review(command) : await ports.derivedOwner.publish(command);
          if (result.kind !== "success") return undefined; record = result.value; break;
        }
      }
      await allowed(owner, effect, current);
      const observed = identity.kind === "studio" ? await ports.studio.read(workspaceId, identity.draftId)
        : await ports.customizations.read(workspaceId, identity.customizationId);
      if (!observed || !isDeepStrictEqual(cloneStructuredJson(record), observed) || !record.review)
        throw new Error("Asset transition is unconfirmed.");
      const definitionRef = "definitionRef" in record ? record.definitionRef : record.derivedDefinitionRef;
      const draftId = "implementationDraftId" in record ? record.implementationDraftId
        : "implementationDraftId" in record.review ? record.review.implementationDraftId : invalid();
      const snapshot = await ports.implementations.readSourceSnapshot(workspaceId, record.review.sourceSnapshotId);
      const implementation = await ports.implementations.readDraft(workspaceId, draftId);
      await allowed(owner, effect, current);
      if (!snapshot || snapshot.draftId !== draftId || !implementation || !isDeepStrictEqual(implementation.definitionRef, definitionRef)
          || !isDeepStrictEqual(snapshot.artifact, record.review.sourceArtifact)) throw new Error("Asset review snapshot is unconfirmed.");
      const bytes = await ports.artifacts.readVerified<Uint8Array>(workspaceId, record.review.sourceArtifact);
      const bundle = normalizeAssetImplementationBackingResourceBundle(JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(bytes)));
      const semantic = bundle.files.find(file => file.path === "other/definition.json");
      if (!semantic) throw new Error("Asset review definition is unavailable.");
      const definition = JSON.parse(semantic.content) as {definitionId?: unknown; version?: unknown};
      if (definition.definitionId !== definitionRef.id || definition.version !== definitionRef.version)
        throw new Error("Asset review definition is unconfirmed.");
      const publishing = change.kind === "publish-studio" || change.kind === "publish-derived";
      if (publishing && (!record.publication || record.publication.sourceSnapshotId !== record.review.sourceSnapshotId ||
          record.publication.implementationDraftId !== draftId || !isDeepStrictEqual(record.publication.definitionRef, definitionRef) ||
          !isDeepStrictEqual(await ports.definitions.getDefinition(definitionRef), definition)))
        throw new Error("Asset definition publication is unconfirmed.");
      await allowed(owner, effect, current);
      return readHeadlessAssetDraftTransitionReference({...identity, workspaceId, definitionRef, revision: record.revision,
        updatedAt: record.updatedAt, draftStatus: record.status, sourceSnapshotId: record.review.sourceSnapshotId,
        reviewDigest: record.review.sourceArtifact.digest, executionReadiness: "not-checked"});
    },
  };
}
function invalid(): never {throw new Error("Asset transition cannot create another draft.");}

/** Reprepare exact current original metadata inside the original consent owner. */
export function createOwnedAssetDraftTransitionReviewValidation(changes: OwnedAssetDraftTransitions, isCurrent: () => boolean): NonNullable<AssetDraftTransitionReviewOptions["validate"]> {
  const validate = capture<OwnedAssetDraftTransitions["validate"]>(changes, "validate");
  return async (partition, target, requests, owner) => {
    if (!validate || owner.organizationId !== undefined || partition.organizationId !== target.scope.organizationId || !isCurrent()) return false;
    for (let index = 0; index < requests.length; index++) {
      const request = requests[index]; if (request.operation !== "assets.transition-draft") continue;
      if (!await validate(owner, {target, request, step: index + 1, approvalRevision: 1}, isCurrent) || !isCurrent()) return "stale";
    }
    return true;
  };
}
type PreparedTransitionStep = Extract<NonNullable<Awaited<ReturnType<typeof prepareStructuredHeadlessPlanStepWithAssetDraftTransitions>>>, {kind: "asset-transition"}>;
export async function runPreparedHeadlessAssetDraftTransition(options: {
  readonly prepared: PreparedTransitionStep; readonly request: HeadlessPlanStepRequest; readonly canUse: () => Promise<boolean>;
}) {
  const {prepared, request, canUse} = options, forbidden = {result: {ok: false, code: "headless.forbidden"}} as const;
  if (!prepared.isCurrent() || !await canUse() || !prepared.isCurrent()) return forbidden;
  const outcome = await prepared.run();
  if (!prepared.isCurrent() || !await canUse() || !prepared.isCurrent()) return forbidden;
  if (outcome.kind !== "committed" && outcome.kind !== "replayed") {
    const code = outcome.kind === "denied" ? "headless.forbidden" : outcome.kind === "stale" ? "headless.stale-revision"
      : outcome.kind === "capacity" ? "headless.operation-capacity" : outcome.kind === "key-expired" ? "headless.idempotency-expired" : "headless.operation-unconfirmed";
    return {result: {ok: false, code}} as const;
  }
  const {fingerprint, approvalRevision, step} = request.input;
  const result = readHeadlessPlanStepResult({ok: true, value: {kind: outcome.kind, operation: "assets.transition-draft", reference: outcome.reference,
    fingerprint, approvalRevision, step, expiresAt: prepared.expiresAt}}, request.input, {allowLocalFileSave: false, allowAssetDraftTransitions: true});
  return result.ok ? {result, publishIfCurrent: prepared.publishIfCurrent} : {result};
}
