import type {AssetDraftChangeReviewOptions} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import type {prepareStructuredHeadlessPlanStepWithAssetDrafts} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import {readHeadlessPlanStepResult, type HeadlessPlanStepRequest} from "../../../contracts/headless";
import {createHash} from "node:crypto";
import {isDeepStrictEqual, types} from "node:util";
import {cloneStructuredJson, type StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createLocalWorkspaceRepository} from "../../../adapters/persistence/workspace";
import {createLocalAssetDefinitionRepositoryAdapter} from "../../../adapters/persistence/asset";
import {createStructuredAssetStudioAssetDraftRepository} from "../../../adapters/persistence/asset-studio";
import {createStructuredAssetDerivedCustomizationRepository} from "../../../adapters/persistence/asset-authoring";
import {createStructuredAssetImplementationRepository, createStructuredAssetImplementationBackingResourceRepository} from "../../../adapters/persistence/asset-implementation";
import {createStructuredAssetDefinitionPublication} from "../../../adapters/persistence/asset-publication";
import type {AssetDraftChangeEffect, OwnedAssetDraftChanges} from "../../../adapters/persistence/system-builder/createStructuredHeadlessAssetDraftChangeStore";
import type {AssetImplementationArtifactPort} from "../../../application/ports/asset-implementation";
import {WorkspaceAssetAccessService} from "../../../application/services/asset/workspace-asset-access.service";
import {AssetDerivedCustomizationTargetCatalogService} from "../../../application/services/asset";
import {AssetStudioAssetDraftWorkflowUseCase} from "../../../application/use-cases/asset-studio";
import {AssetDerivedCustomizationWorkflowUseCase} from "../../../application/use-cases/asset-authoring";
import {PrepareHeadlessAssetDraftChangeUseCase} from "../../../application/use-cases/asset/headless-asset-draft-change.use-case";
import {captureHeadlessAssetPlanningMethod as capture} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {headlessAssetDraftChangeTarget, readHeadlessSavedAssetDraftReference} from "../../../contracts/headless";
import {normalizeSha256Digest} from "../../../contracts/asset-implementation";

/** Capture trusted host configuration and original method receivers before any
 * permission continuation. A flag or another Asset capability alone is inert. */
export function captureHeadlessAssetDraftConfiguration(options: unknown) {
  return captureAssetDraftConfiguration(options, "allowAssetDraftChanges");
}
export function captureHeadlessAssetDraftTransitionConfiguration(options: unknown) {
  return captureAssetDraftConfiguration(options, "allowAssetDraftTransitions");
}
function captureAssetDraftConfiguration(options: unknown, gate: "allowAssetDraftChanges" | "allowAssetDraftTransitions") {
  if (!options || typeof options !== "object" || types.isProxy(options)) return;
  const own = (key: string) => {const field = Object.getOwnPropertyDescriptor(options, key); return field && "value" in field ? field.value as unknown : undefined;};
  if (own(gate) !== true) return;
  const definitionScope = own("assetDraftDefinitionScope"), original = own("assetDraftArtifacts");
  if (definitionScope !== "organization" && definitionScope !== "platform") return;
  const putImmutable = capture<AssetImplementationArtifactPort["putImmutable"]>(original, "putImmutable"),
    readVerified = capture<AssetImplementationArtifactPort["readVerified"]>(original, "readVerified");
  return putImmutable && readVerified ? Object.freeze({definitionScope, artifacts: Object.freeze({putImmutable, readVerified})}) : undefined;
}

/** Internal composition only. The existing approved-step engine must supply its
 * exact original authorization and approval fence before calling the store.
 * Every metadata repository below belongs to that store's supplied transaction.
 * No public operation, tool, approval ledger, source admission or runtime starts. */
export function composeOwnedHeadlessAssetDraftChanges(rootDirectory: string,
  originalArtifacts: AssetImplementationArtifactPort,
  definitionScope: "organization" | "platform",
  policy: (owner: StructuredDocumentStore, effect: AssetDraftChangeEffect) => Promise<boolean>,
  now: () => number = Date.now): OwnedAssetDraftChanges {
  if (definitionScope !== "organization" && definitionScope !== "platform") throw new Error("Original definition placement is unavailable.");
  const put = capture<AssetImplementationArtifactPort["putImmutable"]>(originalArtifacts, "putImmutable"),
    read = capture<AssetImplementationArtifactPort["readVerified"]>(originalArtifacts, "readVerified");
  if (!put || !read) throw new Error("Original asset artifacts are unavailable.");
  const originalPut = put, originalRead = read;
  const allowed = async (owner: StructuredDocumentStore, effect: AssetDraftChangeEffect, current: () => boolean) => {
    if (!current() || await policy(owner, effect) !== true || !current()) throw new Error("Asset draft permission ended.");
  };
  function original(owner: StructuredDocumentStore, effect: AssetDraftChangeEffect, current: () => boolean) {
    const {target, request} = effect, {scope} = target;
    if (owner.organizationId !== undefined || !current() || request.input.workspaceId !== scope.workspaceId)
      throw new Error("Asset draft transaction owner is unavailable.");
    const partition = owner.forOrganization(scope.organizationId);
    if (partition.organizationId !== scope.organizationId) throw new Error("Asset draft organization is unavailable.");
    const workspaceAccess = new WorkspaceAssetAccessService({workspaceRepository: createLocalWorkspaceRepository({documents: partition, rootDirectory}),
      workspaceAuthorization: {async authorizeWorkspaceOperation({workspace}) {
        if (workspace.organizationId !== scope.organizationId || workspace.workspaceId !== scope.workspaceId) throw new Error("Asset draft workspace is unavailable.");
        await allowed(owner, effect, current);
      }}});
    const artifacts: AssetImplementationArtifactPort = {
      async putImmutable(input) {
        // Only the original Studio owner writes a generated passive JSON bundle.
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
    const compiler = new PrepareHeadlessAssetDraftChangeUseCase({organizationId: scope.organizationId, workspaceAccess, definitions, studio, customizations, targets});
    const identity = headlessAssetDraftChangeTarget(request), at = () => new Date(now()).toISOString();
    // These original owners have publication dependencies but only create/update
    // and verified read methods are called. Review and publication remain separate.
    const publication = createStructuredAssetDefinitionPublication({documents: owner, ownerDocuments: partition, artifacts, definitionScope});
    const studioOwner = new AssetStudioAssetDraftWorkflowUseCase({workspaceAccess, definitions, implementations, artifacts, publication, drafts: studio,
      authoringOrigin: "ai-generated", nextDraftId: () => identity.kind === "studio" ? identity.draftId : invalid(), now: at});
    const derivedOwner = new AssetDerivedCustomizationWorkflowUseCase({workspaceAccess, definitions, implementations, artifacts, publication, targets, customizations,
      authoringOrigin: "ai-generated", nextCustomizationId: () => identity.kind === "derived" ? identity.customizationId : invalid(), now: at,
      digestText: value => normalizeSha256Digest(`sha256:${createHash("sha256").update(value).digest("hex")}`)});
    const validate = async () => {
      const prepared = await compiler.execute(request, {hostIncarnationId: target.hostIncarnationId, clientId: scope.registeredClientId,
        context: {organizationId: scope.organizationId, principalId: scope.principalId, workspaceId: scope.workspaceId},
        isCurrent: current, stillAllowed: () => policy(owner, effect)});
      return prepared.ok && current() && isDeepStrictEqual(prepared.prepared.request, request) &&
        prepared.prepared.sourceFingerprint === request.input.sourceFingerprint;
    };
    return {studio, customizations, studioOwner, derivedOwner, validate};
  }
  return {
    async validate(owner, effect, current) {return original(owner, effect, current).validate();},
    async mutate(owner, effect, current) {
      const ports = original(owner, effect, current);
      if (!await ports.validate() || !current()) return undefined;
      const {change} = effect.request.input, {workspaceId, principalId: actorId} = effect.target.scope;
      const identity = headlessAssetDraftChangeTarget(effect.request);
      let record;
      switch (change.kind) {
        case "create-studio": {
          const result = await ports.studioOwner.create({workspaceId, actorId, definitionRef: change.definitionRef, semanticDefinition: change.semanticDefinition,
            resources: [{path: "other/declarative-draft.json", role: "other", mediaType: "application/json",
              content: JSON.stringify({formatVersion: "1.0", kind: "headless-declarative-draft"})}]});
          if (!result.ok) return undefined; record = result.value; break;
        }
        case "edit-studio": {
          const existing = await ports.studioOwner.read({workspaceId, draftId: change.draftId});
          if (!existing.ok || existing.value.record.revision !== change.expectedRevision) return undefined;
          await allowed(owner, effect, current);
          const result = await ports.studioOwner.update({workspaceId, actorId, draftId: change.draftId, expectedRevision: change.expectedRevision,
            semanticDefinition: change.semanticDefinition, resources: existing.value.resources});
          if (!result.ok) return undefined; record = result.value; break;
        }
        case "create-derived": {
          const result = await ports.derivedOwner.create({workspaceId, actorId, baseDefinitionRef: change.baseDefinitionRef,
            baseImplementationReleaseId: change.baseImplementationReleaseId, derivedDefinitionRef: change.derivedDefinitionRef, semanticPatch: change.semanticPatch});
          if (result.kind !== "success") return undefined; record = result.value; break;
        }
        case "edit-derived": {
          const result = await ports.derivedOwner.update({workspaceId, actorId, customizationId: change.customizationId,
            expectedRevision: change.expectedRevision, semanticPatch: change.semanticPatch});
          if (result.kind !== "success") return undefined; record = result.value; break;
        }
      }
      await allowed(owner, effect, current);
      const observed = identity.kind === "studio" ? await ports.studio.read(workspaceId, identity.draftId)
        : await ports.customizations.read(workspaceId, identity.customizationId);
      if (!observed || !isDeepStrictEqual(cloneStructuredJson(record), observed)) throw new Error("Asset draft save is unconfirmed.");
      if (identity.kind === "studio") {
        const verified = await ports.studioOwner.read({workspaceId, draftId: identity.draftId});
        if (!verified.ok || !isDeepStrictEqual(verified.value.record, observed)) throw new Error("Asset draft source is unconfirmed.");
      }
      await allowed(owner, effect, current);
      return readHeadlessSavedAssetDraftReference({...identity, workspaceId,
        definitionRef: "definitionRef" in record ? record.definitionRef : record.derivedDefinitionRef,
        revision: record.revision, updatedAt: record.updatedAt, draftStatus: record.status,
        review: "required", publication: "not-published", executionReadiness: "not-checked"});
    },
  };
}
function invalid(): never {throw new Error("Asset draft identity is unavailable.");}

/** Metadata-only validation in the existing proposal ledger's actual owner. */
export function createOwnedAssetDraftReviewValidation(changes: OwnedAssetDraftChanges, isCurrent: () => boolean): NonNullable<AssetDraftChangeReviewOptions["validate"]> {
  return async (partition, target, requests, owner) => {
    if (owner.organizationId !== undefined || partition.organizationId !== target.scope.organizationId || !isCurrent()) return false;
    for (let index = 0; index < requests.length; index++) {
      const request = requests[index]; if (request.operation !== "assets.change-draft") continue;
      if (!await changes.validate(owner, {target, request, step: index + 1, approvalRevision: 1}, isCurrent) || !isCurrent()) return "stale";
    }
    return true;
  };
}
type PreparedDraftStep = Extract<NonNullable<Awaited<ReturnType<typeof prepareStructuredHeadlessPlanStepWithAssetDrafts>>>, {kind: "asset-draft"}>;
export async function runPreparedHeadlessAssetDraftChange(options: {
  readonly prepared: PreparedDraftStep; readonly request: HeadlessPlanStepRequest; readonly canUse: () => Promise<boolean>;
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
  const result = readHeadlessPlanStepResult({ok: true, value: {kind: outcome.kind, operation: "assets.change-draft", reference: outcome.reference,
    fingerprint, approvalRevision, step, expiresAt: prepared.expiresAt}}, request.input, {allowLocalFileSave: false, allowAssetDraftChanges: true});
  return result.ok ? {result, publishIfCurrent: prepared.publishIfCurrent} : {result};
}
