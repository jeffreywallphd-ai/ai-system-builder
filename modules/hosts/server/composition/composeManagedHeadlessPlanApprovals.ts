import {types} from "node:util";
import {originalModelMethod} from "../../../application/use-cases/model/original-model-task-support";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {observeOriginalHeadlessPromise} from "../../shared/composition/originalHeadlessPromise";
import {captureHeadlessSystemOperationConfiguration, createOwnedSystemOperationReviewValidation, type ResolveSystemOperationPreparation} from "../../shared/composition/headlessSystemOperationPlans";
import {captureHeadlessImagePlanReviewSource} from "../../shared/composition/headlessImagePlanReviews";
import type {ImageGenerationReviewOptions, ImageImportReviewOptions} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {readStructuredHeadlessSystemOperationReview} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {HEADLESS_SYSTEM_OPERATION_SCOPES, type HeadlessSystemOperationScope} from "../../../contracts/headless";
import {captureHeadlessSystemReleaseConfiguration} from "../../shared/composition/headlessSystemReleasePlans";
import type {ResolveSystemReleasePreparation} from "../../shared/composition/headlessSystemReleasePlans";
import {captureHeadlessSystemBuildConfiguration} from "../../shared/composition/headlessSystemBuildPlans";
import {captureHeadlessSystemTestConfiguration} from "../../shared/composition/headlessSystemTestPlans";
import type {ResolveSystemTestBuild} from "../../shared/composition/headlessSystemTestExecution";
import type {GuidedSystemBuildProfile} from "../../../application/use-cases/system-build";
import {captureHeadlessSystemDesignConfiguration} from "../../shared/composition/headlessSystemDesignChanges";
import type {HeadlessTrainingResourcePolicy} from "../../../contracts/headless";
import { createHash, randomUUID } from "node:crypto";
import { createStructuredOrganizationRepositories } from "../../../adapters/persistence/organization";
import {
  createStructuredHeadlessLocalFileSelectionRepository, readStructuredHeadlessLocalFileSelection,
  createStructuredHeadlessProviderFileSelectionRepository, readStructuredHeadlessProviderFileSelection,
} from
  "../../../adapters/persistence/ingestion/createStructuredHeadlessLocalFileSelectionRepository";
import type { StructuredDocumentStore } from "../../../adapters/persistence/shared";
import {createStructuredHeadlessStoredPlanReviewRepository, hasStructuredHeadlessWorkspaceActionReview, listStructuredHeadlessPlanReviews} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import { createLocalWorkspaceRepository } from "../../../adapters/persistence/workspace";
import type { OrganizationRequestContextProviderPort } from "../../../application/ports/organization";
import type { HeadlessPlanReviewChannel, HeadlessPlanReviewTarget } from "../../../application/ports/system-builder/headless-build-plan-review.port";
import { AuthorizeWorkspaceOperationService, createOrganizationAuthorizationPolicy } from "../../../application/services/security";
import { HeadlessBuildPlanReviewUseCase } from "../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import type { HeadlessLocalFileSelection } from "../../../application/ports/ingestion/headless-local-file-selection.port";
import {
  HeadlessLocalFileSelectionUseCase, HeadlessProviderFileSelectionUseCase,
} from "../../../application/use-cases/ingestion-acquisition/headless-local-file-selection.use-case";
import { ReadHeadlessIngestionStatusUseCase } from "../../../application/use-cases/ingestion-acquisition/headless-ingestion-status.use-case";
import type { TenantPlacementConfig } from "../../../contracts/config";
import { HEADLESS_CONTRACT_VERSION, isDesktopHeadlessClientId, readHeadlessPlanReviewAgentResult,
  type HeadlessHostIncarnationId } from "../../../contracts/headless";
import { readDesktopPlanApprovalView, sameDesktopPlanApproval, type DesktopPlanApprovalSelection } from "../../../contracts/headless";
import type { ManagedBrowserPlanApprovalRequest } from "../../../contracts/headless";
import type { OrganizationRequestContext } from "../../../contracts/organization";
import type { SecurityScope } from "../../../contracts/security";
import type { WorkspaceId } from "../../../contracts/workspace";
import { projectHeadlessPlanReview } from "../../shared/composition/headlessPlanReview";
import {readStructuredHeadlessTrainingPlanPermission, readStructuredHeadlessPlanModelPermission,
  readStructuredHeadlessTrainingSavePlanPermission, readStructuredHeadlessTrainingSavePlanReview} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {prepareStoredHeadlessModelTrainingSaveReviews, type HeadlessTrainingSaveOriginalReviewer} from "../../shared/composition/headlessModelReferenceSave";
import {captureHeadlessTrainingPolicyOption, captureHeadlessTrainingMethod, copyHeadlessTrainingPlanInput, composeOwnedHeadlessTrainingMetadata,
  verifyStoredHeadlessTrainingReviewInputs, HEADLESS_TRAINING_REVIEW_SCOPES, trainingReviewNeedsFreshMetadata} from "../../shared/composition/headlessTrainingPlanInputs";
import {isHeadlessReadCurrent} from "../../shared/composition/headlessReadCurrent";
import {composeHeadlessWorkspaceActions} from "../../shared/composition/headlessWorkspaceActions";

type Identity = Pick<OrganizationRequestContext, "organizationId" | "principalId">;
type View = {
  readonly viewId: string;
  readonly selection: DesktopPlanApprovalSelection;
  readonly documentCurrent: () => boolean;
  revision?: number;
  expiresAt?: number;
  stepCount?: number;
  fileSave?: boolean;
  usesModel?: boolean;
  writesModel?: boolean;
  training?: boolean;
  trainingSave?: boolean;
  assetPlan?: boolean;
  systemDesign?: boolean;
  imagePlan?: boolean;
  workspaceAction?: boolean;
  designScopes?: readonly SecurityScope[];
  deciding: boolean;
};

const forbidden = {ok:false, code:"forbidden"} as const;
const unconfirmed = {ok:false, code:"unconfirmed"} as const;
const planScopes = ["workspace:read", "asset:read", "asset:write"] as const;
const workspaceActionScopes = ["workspace:read", "workspace:write"] as const;
const fileScopes = ["workspace:read", "artifact:read", "artifact:write"] as const;
const filePlanScopes = [...planScopes, "artifact:read", "artifact:write"] as const;
const ragScopes = [...filePlanScopes, "model:read"] as const;

export function composeManagedHeadlessPlanApprovals(options: {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly planClientId?: string;
  /** Original Root app owners only; never a public registration or ID grant. */
  readonly captureAppClients?: (owner: StructuredDocumentStore, identity: Identity, workspaceId: WorkspaceId) =>
    Promise<readonly {readonly registeredClientId: string; readonly isCurrent: () => boolean}[]>;
  readonly platform: StructuredDocumentStore;
  readonly rootDirectory: string;
  readonly contexts: OrganizationRequestContextProviderPort;
  readonly placement: TenantPlacementConfig;
  readonly localIngestion?: ConstructorParameters<typeof ReadHeadlessIngestionStatusUseCase>[0];
  readonly allowLocalFileSave?: boolean;
  readonly allowProviderFileSave?: boolean;
  readonly allowLocalDatasetPreparation?: boolean;
  readonly allowDatasetResultSave?: boolean;
  readonly allowContextPackGeneration?: boolean;
  readonly allowContextRagGeneration?: boolean;
  readonly allowContextResultSave?: boolean;
  readonly allowContextQuery?: boolean;
  /** Private opt-in; no public capability follows from a stored review. */
  readonly allowModelDownloadReview?: boolean;
  readonly allowModelReferenceSaveReview?: boolean;
  readonly allowModelTrainingReview?: boolean;
  readonly imageGenerationReview?: ImageGenerationReviewOptions;
  readonly imageImportReview?: ImageImportReviewOptions;
  readonly allowAssetPlanChanges?: boolean;
  readonly allowAssetDraftChanges?: boolean;
  readonly allowAssetDraftTransitions?: boolean;
  readonly allowSystemDesignChanges?: boolean;
  readonly systemDesignDefinitionScope?: "organization" | "platform";
  readonly allowSystemBuilds?: boolean;
  readonly allowSystemTests?: boolean;
  readonly allowSystemReleases?: boolean;
  readonly allowSystemOperations?: boolean;
  readonly allowWorkspaceActions?: boolean;
  readonly getSystemOperationPreparation?: ResolveSystemOperationPreparation;
  readonly getSystemReleasePreparation?: ResolveSystemReleasePreparation;
  readonly getSystemTestBuild?: ResolveSystemTestBuild;
  readonly systemBuildProfile?: GuidedSystemBuildProfile;
  readonly systemBuildDefinitionScope?: "organization" | "platform";
  readonly trainingResourcePolicy?: HeadlessTrainingResourcePolicy;
  readonly reviewTrainingSaveCandidate?: HeadlessTrainingSaveOriginalReviewer;
  readonly now?: () => number;
}) {
  const captureAppClients = originalModelMethod(options, "captureAppClients");
  const {hostIncarnationId, planClientId, platform, rootDirectory, contexts: configuredContexts, placement: configuredPlacement, now = Date.now} = options;
  if (platform.organizationId !== undefined || !platform.runInOwnedTransaction || (planClientId !== undefined && !isDesktopHeadlessClientId(planClientId)) || !planClientId && !captureAppClients)
    throw new Error("Managed approval needs the current client and transaction owner.");
  const trainingResourcePolicy = captureHeadlessTrainingPolicyOption(options, "trainingResourcePolicy");
  const transaction = platform.runInOwnedTransaction.bind(platform);
  const stableReads = platform.publishWithStableReads?.bind(platform);
  const originalTrainingContext = captureHeadlessTrainingMethod<OrganizationRequestContextProviderPort["getCurrentOrganizationContext"]>(configuredContexts, "getCurrentOrganizationContext");
  const imageGenerationReview = stableReads && originalTrainingContext ? captureHeadlessImagePlanReviewSource(options, "imageGenerationReview") : undefined,
    imageImportReview = stableReads && originalTrainingContext ? captureHeadlessImagePlanReviewSource(options, "imageImportReview") : undefined;
  const allowModelTraining = options.allowModelTrainingReview === true && stableReads !== undefined && originalTrainingContext !== undefined;
  const reviewTrainingSaveCandidate = stableReads && originalTrainingContext
    ? captureHeadlessTrainingMethod<HeadlessTrainingSaveOriginalReviewer>(options, "reviewTrainingSaveCandidate") : undefined;
  const allowAssetPlanChanges = options.allowAssetPlanChanges === true && stableReads !== undefined && originalTrainingContext !== undefined;
  const allowAssetDraftChanges = options.allowAssetDraftChanges === true && stableReads !== undefined && originalTrainingContext !== undefined;
  const allowAssetDraftTransitions = options.allowAssetDraftTransitions === true && stableReads !== undefined && originalTrainingContext !== undefined;
  const allowSystemDesignChanges = Boolean(captureHeadlessSystemDesignConfiguration(options)) && stableReads !== undefined && originalTrainingContext !== undefined;
  const allowSystemBuilds = Boolean(captureHeadlessSystemBuildConfiguration(options)) && stableReads !== undefined && originalTrainingContext !== undefined;
  const allowSystemTests = Boolean(captureHeadlessSystemTestConfiguration(options)) && stableReads !== undefined && originalTrainingContext !== undefined;
  const allowSystemReleases = Boolean(captureHeadlessSystemReleaseConfiguration(options));
  const systemOperationConfiguration = captureHeadlessSystemOperationConfiguration(options);
  const allowSystemOperations = Boolean(systemOperationConfiguration && stableReads && originalTrainingContext);
  const configureWorkspaceActions = options.allowWorkspaceActions === true && stableReads !== undefined && originalTrainingContext !== undefined;
  const allowTrainingSave = reviewTrainingSaveCandidate !== undefined, strictCapture = configureWorkspaceActions || Boolean(imageGenerationReview || imageImportReview) || allowModelTraining || allowTrainingSave || allowAssetPlanChanges || allowAssetDraftChanges || allowAssetDraftTransitions || allowSystemDesignChanges || allowSystemBuilds || allowSystemTests || allowSystemReleases || allowSystemOperations || captureAppClients !== undefined;
  const contexts = strictCapture ? Object.freeze({getCurrentOrganizationContext: originalTrainingContext!}) : configuredContexts;
  const placement = strictCapture ? Object.freeze(copyHeadlessTrainingPlanInput(configuredPlacement)) : configuredPlacement;
  const workspaceActions = configureWorkspaceActions ? composeHeadlessWorkspaceActions({platform, rootDirectory, now,
    isOpen: () => true, publication: "stable-reads", async authorize(owner, requested, target) {
      const currentScope = () => {
        const active = contexts.getCurrentOrganizationContext();
        return active?.organizationId === target.scope.organizationId && active.principalId === target.scope.principalId;
      };
      if (target.hostIncarnationId !== hostIncarnationId || requested.workspace.workspaceId !== target.scope.workspaceId ||
          requested.workspace.organizationId !== target.scope.organizationId || !await authorize(owner, target.scope,
            target.scope.workspaceId, currentScope, workspaceActionScopes, requested.operation)) throw Error("Workspace approval is unavailable.");
    }}) : undefined;
  const allowLocalFileSave = options.allowLocalFileSave === true && stableReads !== undefined;
  const allowProviderFileSave = options.allowProviderFileSave === true && stableReads !== undefined;
  const allowLocalDatasetPreparation = options.allowLocalDatasetPreparation === true && stableReads !== undefined;
  const allowDatasetResultSave = options.allowDatasetResultSave === true && stableReads !== undefined;
  const allowContextPackGeneration = options.allowContextPackGeneration === true && stableReads !== undefined;
  const allowContextRagGeneration = options.allowContextRagGeneration === true && stableReads !== undefined;
  const allowContextQuery = options.allowContextQuery === true && stableReads !== undefined;
  const allowContextResultSave = options.allowContextResultSave === true && stableReads !== undefined;
  const allowModelDownload = options.allowModelDownloadReview === true && stableReads !== undefined;
  const allowModelReferenceSave = options.allowModelReferenceSaveReview === true && stableReads !== undefined;
  const views = new Map<string, View>();

  async function authorize(owner: StructuredDocumentStore, identity: Identity, workspaceId: WorkspaceId, current: () => boolean,
    requiredScopes: readonly SecurityScope[] = planScopes, operation = "headless.plan-approval") {
    try {
      if (!current()) return false;
      const repository = createLocalWorkspaceRepository({rootDirectory, documents:owner.forOrganization(identity.organizationId)});
      const workspace = await repository.readWorkspace(workspaceId);
      if (!current() || workspace?.workspaceId !== workspaceId || workspace.organizationId !== identity.organizationId ||
          workspace.status !== "active") return false;
      const policy = createOrganizationAuthorizationPolicy({...createStructuredOrganizationRepositories(owner), tenantPlacement:placement});
      await new AuthorizeWorkspaceOperationService({organizationContext:contexts, authorizer:{async execute(input) {
        if (!(await policy.authorize(input)).allowed) throw new Error("The approval is unavailable.");
      }}}).authorizeWorkspaceOperation({workspace, operation, requiredScopes});
      return current();
    } catch {return false;}
  }

  async function verifyAccess(identity: Identity, workspaceId: WorkspaceId, current: () => boolean,
    requiredScopes: readonly SecurityScope[] = planScopes, validate?: (owner: StructuredDocumentStore) => Promise<boolean>) {
    try {
      const allowed = await transaction(async owner => await authorize(owner, identity, workspaceId, current, requiredScopes) &&
        (!validate || await validate(owner)), () => {
        if (!current()) throw new Error("The approval document is unavailable.");
      });
      return allowed && current();
    } catch {return false;}
  }

  const authorizeStored = authorize, verifyStoredAccess = verifyAccess;
  return async function execute(incoming: ManagedBrowserPlanApprovalRequest, incomingIdentity: Identity,
    documentCurrent: () => boolean, responseCurrent: () => boolean, channel: HeadlessPlanReviewChannel = "app-popup") {
    let capturedRequest = incoming;
    if (strictCapture) {try {capturedRequest = copyHeadlessTrainingPlanInput(incoming);} catch {return forbidden;}}
    const request = capturedRequest;
    const identity = strictCapture ? Object.freeze({...incomingIdentity}) : incomingIdentity;
    const documentKey = `${request.document.windowId}:${channel}`;
    const {workspaceId} = request.document;
    const requestedClient = "file" in request ? request.file.registeredClientId : "selection" in request ? request.selection.registeredClientId
      : "decision" in request ? request.decision.selection.registeredClientId : undefined;
    let requesterCurrent: (() => boolean) | undefined;
    let readsImageGeneration = false, readsImageImport = false;
    let clientSources = new Map<string, () => boolean>();
    const imageSourcesCurrent = () => (!readsImageGeneration || imageGenerationReview?.isCurrent() === true) &&
      (!readsImageImport || imageImportReview?.isCurrent() === true);
    const current = () => {
      const context = contexts.getCurrentOrganizationContext();
      return imageSourcesCurrent() &&
        (strictCapture ? isHeadlessReadCurrent(responseCurrent) && isHeadlessReadCurrent(documentCurrent) : responseCurrent() && documentCurrent()) && context?.organizationId === identity.organizationId &&
        context.principalId === identity.principalId && (requesterCurrent?.() ?? true) && imageSourcesCurrent();
    };
    if (!current() || request.document.hostIncarnationId !== hostIncarnationId) return forbidden;
    for (const [key, view] of views) {
      if (!view.documentCurrent() || (view.expiresAt !== undefined && view.expiresAt <= now())) views.delete(key);
    }
    const {organizationId, principalId} = identity;
    const baseScope = {organizationId, principalId, workspaceId};
    async function refreshClients(owner: StructuredDocumentStore) {
      if (!current()) return false;
      const selected = new Map<string, () => boolean>();
      if (planClientId) selected.set(planClientId, () => true);
      if (captureAppClients) {
        if (originalModelMethod(options, "captureAppClients") !== captureAppClients) return false;
        const pending = Reflect.apply(captureAppClients, options, [owner, identity, workspaceId]);
        const observed = observeOriginalHeadlessPromise(pending, value => Object.freeze({value}), () => {throw new Error("App approval clients are unavailable.");});
        if (!observed) return false;
        if (Object.getOwnPropertyDescriptor(pending, "then")) {void Reflect.apply(Promise.prototype.then, observed, [undefined, () => {}]); return false;}
        const box = await observed as {value: unknown}, rows = box.value;
        if (!current() || originalModelMethod(options, "captureAppClients") !== captureAppClients || types.isProxy(rows) ||
            !Array.isArray(rows) || rows.length > 8 || Object.getPrototypeOf(rows) !== Array.prototype) return false;
        for (let index = 0; index < rows.length; index++) {
          const field = Object.getOwnPropertyDescriptor(rows, String(index));
          if (!field || !("value" in field) || types.isProxy(field.value)) return false;
          const row = field.value, data = readStrictPassiveRecord(row, ["registeredClientId", "isCurrent"]);
          const id = data.registeredClientId, method = originalModelMethod(row, "isCurrent");
          if (Object.keys(data).length !== 2 || !isDesktopHeadlessClientId(id) || !method || selected.has(id)) return false;
          const sourceCurrent = () => {
            try {
              if (originalModelMethod(row, "isCurrent") !== method ||
                  readStrictPassiveRecord(row, ["registeredClientId", "isCurrent"]).registeredClientId !== id) return false;
              const value: unknown = Reflect.apply(method, row, []);
              if (types.isPromise(value)) {void Reflect.apply(Promise.prototype.then, value, [undefined, () => {}]); return false;}
              return value === true && originalModelMethod(row, "isCurrent") === method;
            } catch {return false;}
          };
          if (sourceCurrent()) selected.set(id, sourceCurrent);
        }
      }
      clientSources = selected;
      if (requestedClient !== undefined) {
        const source = selected.get(requestedClient); if (!source) return false;
        requesterCurrent = source;
      }
      return current();
    }
    async function authorize(owner: StructuredDocumentStore, actor: Identity, id: WorkspaceId, active: () => boolean,
      scopes: readonly SecurityScope[] = planScopes, operation = "headless.plan-approval") {
      return await authorizeStored(owner, actor, id, active, scopes, operation) && await refreshClients(owner);
    }
    async function verifyAccess(actor: Identity, id: WorkspaceId, active: () => boolean,
      scopes: readonly SecurityScope[] = planScopes, validate?: (owner: StructuredDocumentStore) => Promise<boolean>) {
      return verifyStoredAccess(actor, id, active, scopes, async owner => await refreshClients(owner) && (!validate || await validate(owner)));
    }
    function publishFilePlanReply(isFresh: () => boolean, requiredScopes: readonly SecurityScope[] = filePlanScopes,
      validate?: (owner: StructuredDocumentStore) => Promise<boolean>) {
      return async (publish: () => boolean) => {
        if (!stableReads || !isFresh()) return false;
        try {
          return await stableReads(async owner => await authorize(owner, identity, workspaceId, isFresh, requiredScopes) &&
            (!validate || await validate(owner)),
            () => isFresh() && publish());
        } catch {return false;}
      };
    }
    if (request.operation === "list-file-clients" || request.operation === "select-file" || request.operation === "select-provider-file") {
      const ingestion = options.localIngestion;
      if (channel !== "app-popup" || !ingestion || !stableReads) return forbidden;
      const isSelect = request.operation !== "list-file-clients";
      const provider = request.operation === "select-provider-file";
      const operation = provider ? "headless.data.select-provider-file"
        : isSelect ? "headless.data.select-local-file" : "headless.data.list-file-clients";
      const authorizeFile = (owner: StructuredDocumentStore) => authorize(owner, identity, workspaceId, current,
        fileScopes, operation);
      const requireCurrent = () => { if (!current()) throw new Error("The file selection document is unavailable."); };
      const stillAllowed = () => transaction(authorizeFile, requireCurrent).catch(() => false);
      if (!await stillAllowed() || !current()) return forbidden;
      if (!isSelect) return {
        ok: true, value: [...clientSources.keys()], canPublish: () => current() && [...clientSources.values()].every(source => source()),
        publishIfCurrent: (publish: () => boolean) => stableReads(authorizeFile, () => current() && publish()),
      } as const;

      const { registeredClientId, expectedSelectionRevision, ...selectedFile } = request.file;
      if (!clientSources.has(registeredClientId) || selectedFile.workspaceId !== workspaceId) return forbidden;
      const target = { hostIncarnationId, ...selectedFile };
      const selection = { organizationId, principalId, registeredClientId, target };
      const writePolicy = {
        platform, async allows(owner: StructuredDocumentStore, item: HeadlessLocalFileSelection) {
          return item.organizationId === organizationId && item.principalId === principalId &&
            item.registeredClientId === registeredClientId && item.target.workspaceId === workspaceId &&
            item.target.hostIncarnationId === hostIncarnationId && item.target.taskId === target.taskId &&
            item.target.fileId === target.fileId && item.target.taskRevision === target.taskRevision && await authorizeFile(owner);
        },
      };
      const documents = platform.forOrganization(organizationId);
      const status = new ReadHeadlessIngestionStatusUseCase(ingestion, now);
      const files = provider
        ? new HeadlessProviderFileSelectionUseCase(createStructuredHeadlessProviderFileSelectionRepository(documents, now, writePolicy), status, now)
        : new HeadlessLocalFileSelectionUseCase(createStructuredHeadlessLocalFileSelectionRepository(documents, now, writePolicy), status, now);
      const selected = await files
        .recordSelectedFile({ version: HEADLESS_CONTRACT_VERSION,
          operation: provider ? "data.prepare-provider-file" : "data.prepare-local-file", input: target },
          { context: baseScope, hostIncarnationId, registeredClientId, expectedSelectionRevision, isCurrent: current, stillAllowed });
      if (!selected.ok || !current()) return forbidden;
      const { taskId, fileId, taskRevision } = selected.value;
      const expiresAt = "selectionExpiresAt" in selected.value ? selected.value.selectionExpiresAt : selected.value.checkpointExpiresAt;
      const ready = () => {
        const time = now();
        return current() && Number.isSafeInteger(time) && time > 0 && time < expiresAt;
      };
      return {
        ok: true, value: { workspaceId, taskId, fileId, taskRevision, selectionRevision: selected.selectionRevision }, canPublish: ready,
        publishIfCurrent: (publish: () => boolean) => stableReads(async owner => {
          if (!await authorizeFile(owner) || !ready()) return false;
          const scope = owner.forOrganization(organizationId);
          const latest = provider ? await readStructuredHeadlessProviderFileSelection(scope, selection, now)
            : await readStructuredHeadlessLocalFileSelection(scope, selection, now);
          return latest?.ok === true && JSON.stringify(latest.value) === JSON.stringify(selected.value) && ready();
        }, () => ready() && publish()),
      } as const;
    }
    if (request.operation === "list") {
      const result = await listStructuredHeadlessPlanReviews(platform, {target:{hostIncarnationId, scope:baseScope}, isCurrent:current},
        owner => authorize(owner, identity, workspaceId, current), now);
      if (!result.ok || !current()) return forbidden;
      const entries = result.requests.filter(item => clientSources.get(item.registeredClientId)?.() === true)
        .map(item => ({...item, workspaceId}));
      return {ok:true, value:entries, canPublish:() => {
        const observedAt = now();
        return current() && entries.every(entry => entry.expiresAt > observedAt && clientSources.get(entry.registeredClientId)?.() === true);
      }} as const;
    }
    if (request.operation === "dismiss") {
      if (views.get(documentKey)?.viewId === request.viewId) views.delete(documentKey);
      return {ok:true, value:true} as const;
    }
    const selection = request.operation === "open" ? request.selection : request.decision.selection;
        if (selection.workspaceId !== workspaceId || !isDesktopHeadlessClientId(selection.registeredClientId)) return forbidden;
    const selectedClientId = selection.registeredClientId;
    const scope = { ...baseScope, registeredClientId: selectedClientId };
    const target = { hostIncarnationId, fingerprint:selection.fingerprint, scope };
    function exact(other: HeadlessPlanReviewTarget) {
      return other.hostIncarnationId === hostIncarnationId && other.fingerprint === selection.fingerprint &&
        other.scope.workspaceId === workspaceId && other.scope.organizationId === identity.organizationId &&
        other.scope.principalId === identity.principalId && other.scope.registeredClientId === selectedClientId;
    }

    let saveProof: Awaited<ReturnType<typeof prepareStoredHeadlessModelTrainingSaveReviews>>;
    async function ordinaryPlanPolicy(owner: StructuredDocumentStore, active: () => boolean, freshMetadata: boolean) {
      const permission = await readStructuredHeadlessPlanModelPermission(owner.forOrganization(organizationId), target,
        allowAssetDraftChanges, allowAssetDraftTransitions, allowSystemDesignChanges, allowSystemBuilds, allowSystemTests, allowSystemReleases, allowSystemOperations,
        imageGenerationReview?.source, imageImportReview?.source);
      if (!permission) return false;
      readsImageGeneration = permission.requiresImageGeneration === true; readsImageImport = permission.requiresImageImport === true;
      if (!active()) return false;
      if ((readsImageGeneration || readsImageImport) && !await authorize(owner, identity, workspaceId, active,
        [...planScopes, ...(permission.requiresModelRead ? ["model:read"] as const : []),
          ...(readsImageGeneration && permission.requiresContextModelRead === true ? ["artifact:read"] as const : []),
          ...(readsImageImport ? ["artifact:read", "artifact:write"] as const : [])])) return false;
      if (permission.requiresSystemOperation && !await authorize(owner, identity, workspaceId, active,
        HEADLESS_SYSTEM_OPERATION_SCOPES.filter(scope => scope !== "model:read" || permission.requiresModelRead))) return false;
      if (permission.requiresSystemOperation && freshMetadata) {
        const partition = owner.forOrganization(organizationId), stored = await readStructuredHeadlessSystemOperationReview(partition, target);
        if (!stored || !systemOperationConfiguration || await createOwnedSystemOperationReviewValidation(async () => active(),
          systemOperationConfiguration.getPreparation, active)(partition, target, stored, owner) !== true) return false;
      }
      if ((permission.requiresSystemBuild || permission.requiresSystemTest || permission.requiresSystemRelease) && !await authorize(owner, identity, workspaceId, active,
        [...planScopes, "artifact:read", "artifact:write", ...(permission.requiresModelRead ? ["model:read"] as const : []),
          ...(permission.requiresModelWrite ? ["model:write"] as const : [])])) return false;
      return active();
    }
    async function trainingPolicy(owner: StructuredDocumentStore, active: () => boolean, freshMetadata: boolean, preparingSave = false) {
      if (!strictCapture) return true; // The original decoder still refuses training and trained Save.
      const partition = owner.forOrganization(organizationId);
      if (workspaceActions && await hasStructuredHeadlessWorkspaceActionReview(partition, target))
        return await authorize(owner, identity, workspaceId, active, workspaceActionScopes) && active();
      const savePermission = allowTrainingSave ? await readStructuredHeadlessTrainingSavePlanPermission(partition, target,
        async () => active() && await authorize(owner, identity, workspaceId, active)) : undefined;
      if (savePermission) {
        if (!await authorize(owner, identity, workspaceId, active, HEADLESS_TRAINING_REVIEW_SCOPES) || !active()) return false;
        const stored = await readStructuredHeadlessTrainingSavePlanReview(partition, target, async () => active());
        if (!stored || savePermission.requiresTrainingInputs && !allowModelTraining) return false;
        const usesContextModel = stored.requests.some(r => r.operation === "context.generate-rag" || r.operation === "context.query");
        const writesArtifact = stored.requests.some(r => r.operation === "data.save-local-source" || r.operation === "data.save-provider-source" ||
          r.operation === "data.prepare-local-dataset" || r.operation === "data.save-prepared-dataset" ||
          r.operation === "context.generate-pack" || r.operation === "context.generate-rag" || r.operation === "context.save-result");
        if ((usesContextModel || writesArtifact) && !await authorize(owner, identity, workspaceId, active,
          usesContextModel ? writesArtifact ? ragScopes : [...planScopes, "artifact:read", "model:read"] : filePlanScopes)) return false;
        if (freshMetadata && !preparingSave) {
          if (!saveProof || !saveProof.isCurrent()) return false;
          for (const request of stored.requests) if (request.operation === "models.save-training" && !await saveProof.validate(partition, request)) return false;
        }
        if (savePermission.requiresTrainingInputs && freshMetadata) {
          const metadata = composeOwnedHeadlessTrainingMetadata(owner, rootDirectory, placement, target, active, trainingResourcePolicy);
          if (!await verifyStoredHeadlessTrainingReviewInputs(metadata)) return false;
        }
        return active();
      }
      if (!allowModelTraining) return await ordinaryPlanPolicy(owner, active, freshMetadata);
      const permission = await readStructuredHeadlessTrainingPlanPermission(owner.forOrganization(organizationId), target,
        async () => active() && await authorize(owner, identity, workspaceId, active));
      if (!permission) {
        // An unknown/failed private lookup must not borrow ordinary approval.
        // This older reader positively proves a nontraining record and still
        // refuses every training record, even with the new opt-in configured.
        return await ordinaryPlanPolicy(owner, active, freshMetadata);
      }
      if (!await authorize(owner, identity, workspaceId, active, HEADLESS_TRAINING_REVIEW_SCOPES) || !active()) return false;
      if (!freshMetadata) return true;
      const metadata = composeOwnedHeadlessTrainingMetadata(owner, rootDirectory, placement, target, active, trainingResourcePolicy);
      return await verifyStoredHeadlessTrainingReviewInputs(metadata) && active();
    }
    async function prepareSave(active: () => boolean, freshMetadata: boolean) {
      if (!reviewTrainingSaveCandidate || !freshMetadata) return;
      saveProof = await prepareStoredHeadlessModelTrainingSaveReviews({documents: platform, target, isCurrent: active,
        authorizeOwned: owner => trainingPolicy(owner, active, freshMetadata, true), reviewOriginalTask: reviewTrainingSaveCandidate});
    }

    if (request.operation === "open") {
      if (!views.has(documentKey) && views.size >= 32) return unconfirmed;
      const view: View = {viewId:randomUUID(), documentCurrent, selection, deciding:false};
      views.set(documentKey, view);
      const active = () => current() && views.get(documentKey) === view;
      await prepareSave(active, true);
      const store = createStructuredHeadlessStoredPlanReviewRepository(platform, async (owner, actual, action) =>
        exact(actual) && action === "read" && await authorize(owner, identity, workspaceId, active) &&
        await trainingPolicy(owner, active, true), now, allowModelDownload, allowModelReferenceSave, allowModelTraining, allowTrainingSave, allowAssetPlanChanges, allowAssetDraftChanges, allowAssetDraftTransitions, allowSystemDesignChanges, allowSystemBuilds, allowSystemTests, allowSystemReleases, allowSystemOperations,
        imageGenerationReview?.source, imageImportReview?.source, workspaceActions?.makeReview(active));
      try {
        const outcome = await store.read({target, isCurrent:active});
        if (!outcome.ok || !active()) return forbidden;
        const summary = projectHeadlessPlanReview(outcome, selection.fingerprint);
        if (!summary.ok || summary.value.expiresAt <= now() ||
            (summary.value.status !== "pending" && summary.value.status !== "approved")) return forbidden;
        const ready = readDesktopPlanApprovalView({selection, viewId:view.viewId, preview:outcome.snapshot.preview, state:summary.value},
          selection, { allowLocalFileSave, allowProviderFileSave, allowLocalDatasetPreparation, allowDatasetResultSave,
            allowContextPackGeneration, allowContextRagGeneration, allowContextResultSave, allowContextQuery, allowModelDownload, allowModelReferenceSave,
            allowModelTraining, allowModelTrainingSave: allowTrainingSave, allowAssetPlanChanges, allowAssetDraftChanges, allowAssetDraftTransitions, allowSystemDesignChanges, allowSystemBuilds, allowSystemTests, allowSystemReleases, allowSystemOperations,
            allowModelImageGeneration: imageGenerationReview?.allowStored === true, allowModelImageImport: imageImportReview?.allowStored === true,
            allowWorkspaceActions: workspaceActions !== undefined });
        if (!ready || createHash("sha256").update(JSON.stringify(ready.preview), "utf8").digest("hex") !== selection.fingerprint)
          return unconfirmed;
        const fileSave = ready.preview.steps.some(step => step.operation === "data.save-local-source" || step.operation === "data.save-provider-source" ||
          step.operation === "data.prepare-local-dataset" || step.operation === "data.save-prepared-dataset" ||
          step.operation === "context.generate-pack" || step.operation === "context.generate-rag" || step.operation === "context.save-result");
        const usesModel = ready.preview.steps.some(step => step.operation === "context.generate-rag" || step.operation === "context.query");
        // Saving a downloaded reference writes the Model library too. Preserve
        // current Model scopes through view, decision and reply publication.
        const writesModel = ready.preview.steps.some(step => step.operation === "models.download" || step.operation === "models.save-download" || step.operation === "models.save-training");
        const training = ready.preview.steps.some(step => step.operation === "models.train");
        const trainingSave = ready.preview.steps.some(step => step.operation === "models.save-training");
        const assetPlan = ready.preview.steps.some(step => step.operation === "assets.change-plan" ||
          step.operation === "assets.change-draft" || step.operation === "assets.transition-draft");
        const systemDesign = ready.preview.steps.some(step => step.operation === "systems.apply-edits" || step.operation === "systems.request-build" || step.operation === "systems.test-build" || step.operation === "systems.approve-release" || step.operation === "systems.invoke-lifecycle");
        const imagePlan = ready.preview.steps.some(step => step.operation === "models.generate-image" || step.operation === "models.import-images");
        const workspaceAction = ready.preview.steps.some(step => step.operation === "workspaces.apply-action");
        const designScopes = Object.freeze([...new Set(ready.preview.steps.flatMap(step =>
          (step.operation === "systems.apply-edits" || step.operation === "systems.request-build" || step.operation === "systems.test-build" || step.operation === "systems.approve-release" || step.operation === "systems.invoke-lifecycle") ? [...step.requiredScopes] :
            step.operation === "models.generate-image" ? ["model:read"] as const : step.operation === "models.import-images" ? ["artifact:read", "artifact:write"] as const : []))]);
        const requiredScopes = [...(usesModel ? fileSave ? ragScopes : [...planScopes, "artifact:read", "model:read"] as const : fileSave ? filePlanScopes : planScopes),
          ...(writesModel ? ["model:read", "model:write"] as const : []), ...(training || trainingSave ? HEADLESS_TRAINING_REVIEW_SCOPES : []),
          ...(workspaceAction ? ["workspace:write"] as const : []), ...designScopes];
        if (!await verifyAccess(identity, workspaceId, active, requiredScopes,
          training || trainingSave || imagePlan ? owner => trainingPolicy(owner, active, true) : undefined)) return forbidden;
        view.revision = ready.state.revision;
        view.expiresAt = ready.state.expiresAt;
        view.stepCount = ready.state.stepCount;
        view.fileSave = fileSave;
        view.usesModel = usesModel;
        view.writesModel = writesModel;
        view.training = training;
        view.trainingSave = trainingSave;
        view.assetPlan = assetPlan;
        view.systemDesign = systemDesign;
        view.imagePlan = imagePlan;
        view.workspaceAction = workspaceAction;
        view.designScopes = designScopes;
        const canPublish = () => now() < ready.state.expiresAt && active();
        return {ok:true, value:ready, canPublish,
          ...(fileSave || usesModel || writesModel || training || assetPlan || systemDesign || imagePlan || workspaceAction ? {publishIfCurrent:publishFilePlanReply(canPublish, requiredScopes,
            training || trainingSave || imagePlan ? owner => trainingPolicy(owner, canPublish, true) : undefined)} : {})} as const;
      } finally {
        if (views.get(documentKey) === view && view.revision === undefined) views.delete(documentKey);
      }
    }

    const view = views.get(documentKey);
    if (!view || view.deciding || view.stepCount === undefined || view.viewId !== request.decision.viewId ||
        view.revision !== request.decision.expectedRevision ||
        !sameDesktopPlanApproval(view.selection, selection)) return forbidden;
    const active = () => view.expiresAt !== undefined && now() < view.expiresAt &&
      views.get(documentKey) === view && view.documentCurrent() && current();
    if (!active()) return forbidden;
    view.deciding = true;
    const freshTrainingMetadata = trainingReviewNeedsFreshMetadata({fingerprint: selection.fingerprint,
      expectedRevision: request.decision.expectedRevision, decision: request.decision.decision});
    await prepareSave(active, freshTrainingMetadata);
    const requiredScopes = [...(view.usesModel ? view.fileSave ? ragScopes : [...planScopes, "artifact:read", "model:read"] as const : view.fileSave ? filePlanScopes : planScopes),
      ...(view.writesModel ? ["model:read", "model:write"] as const : []), ...(view.training || view.trainingSave ? HEADLESS_TRAINING_REVIEW_SCOPES : []),
      ...(view.workspaceAction ? ["workspace:write"] as const : []), ...(view.designScopes ?? [])];
    const store = createStructuredHeadlessStoredPlanReviewRepository(platform, async (owner, actual, action) =>
      exact(actual) && action === "decide" && await authorize(owner, identity, workspaceId, active, requiredScopes) &&
      await trainingPolicy(owner, active, freshTrainingMetadata), now, allowModelDownload, allowModelReferenceSave, allowModelTraining, allowTrainingSave, allowAssetPlanChanges, allowAssetDraftChanges, allowAssetDraftTransitions, allowSystemDesignChanges, allowSystemBuilds, allowSystemTests, allowSystemReleases, allowSystemOperations,
      imageGenerationReview?.source, imageImportReview?.source, workspaceActions?.makeReview(active));
    try {
      const outcome = await new HeadlessBuildPlanReviewUseCase(store, now).decide({
        fingerprint:selection.fingerprint, expectedRevision:request.decision.expectedRevision, decision:request.decision.decision,
      }, hostIncarnationId, scope, {
        ...identity, channel, isCurrent:active,
        canDecide: async actual => exact(actual) && await verifyAccess(identity, workspaceId, active, requiredScopes,
          view.training || view.trainingSave || view.imagePlan ? owner => trainingPolicy(owner, active, freshTrainingMetadata) : undefined),
      });
      if (!outcome.ok || !active()) return outcome.ok ? forbidden : outcome;
      const state = outcome.state;
      const value = {fingerprint:selection.fingerprint, revision:state.revision, stepCount:state.stepCount,
        expiresAt:state.expiresAt, status:state.status, approvedSteps:state.approvedSteps,
        ...(state.mode === undefined ? {} : {mode:state.mode})};
      const receipt = readHeadlessPlanReviewAgentResult({ok:true, value}, selection.fingerprint, view.stepCount);
      if (!receipt.ok) return unconfirmed;
      const canPublish = () => now() < receipt.value.expiresAt && current();
      return {...receipt, canPublish,
        ...(view.fileSave || view.usesModel || view.writesModel || view.training || view.assetPlan || view.systemDesign || view.imagePlan || view.workspaceAction ? {publishIfCurrent: async (publish: () => boolean) => {
          // The one-use decision view is retired below. Refresh only the
          // original task/file proof under the surviving document lifetime,
          // outside the stable-read transaction; never revive the old view.
          if (view.trainingSave) await prepareSave(canPublish, freshTrainingMetadata);
          return publishFilePlanReply(canPublish, requiredScopes,
            view.training || view.trainingSave || view.imagePlan ? owner => trainingPolicy(owner, canPublish, freshTrainingMetadata) : undefined)(publish);
        }} : {})};
    } finally {
      if (views.get(documentKey) === view) views.delete(documentKey);
    }
  };
}
