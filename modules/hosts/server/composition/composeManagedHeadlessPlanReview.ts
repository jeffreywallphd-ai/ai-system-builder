import {captureOriginalTrainingInvocationRegistration, type OriginalModelInvocationCapture} from "../../shared/composition/originalModelInvocationScope";
import {captureHeadlessImagePlanReviewSource} from "../../shared/composition/headlessImagePlanReviews";
import type {ImageGenerationReviewOptions, ImageImportReviewOptions} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {composeOriginalManagedPlanMetadataLifetime, composeOriginalManagedPlanStepLifetime,
  composeOriginalManagedSystemTestReadLifetime, composeOriginalManagedSystemTestCancelLifetime,
  composeOriginalManagedSystemBuildCancelLifetime, composeOriginalHeadlessModelDownloadCancelLifetime,
  composeOriginalHeadlessModelTrainingCancelLifetime} from "../../shared/composition/composeOriginalHeadlessReadLifetime";
import {captureHeadlessSystemOperationHostConfiguration, composeOwnedHeadlessSystemOperationPreparation,
  composeOwnedHeadlessSystemOperationExecution, type HeadlessSystemOperationNativePorts} from "../../shared/composition/headlessSystemOperationHost";
import {composeHeadlessSystemOperationDispatch} from "../../shared/composition/headlessSystemOperationDispatch";
import {headlessPreparedSystemOperationForPlan, projectHeadlessSystemOperationPlanStep,
  type HeadlessSystemOperationDraft} from "../../../contracts/headless";
import {captureHeadlessSystemOperationConfiguration, createOwnedSystemOperationReviewValidation, type ResolveSystemOperationPreparation} from "../../shared/composition/headlessSystemOperationPlans";
import {HEADLESS_SYSTEM_OPERATION_SCOPES, type HeadlessSystemOperationScope} from "../../../contracts/headless";
import {types} from "node:util";
import {composeOwnedHeadlessSystemReleasePreparation} from "../../shared/composition/headlessSystemReleasePreparation";
import {composeOwnedHeadlessSystemReleases, runPreparedHeadlessSystemRelease, type OwnedSystemReleaseArtifactReader} from "../../shared/composition/headlessSystemReleases";
import {prepareStructuredHeadlessPlanStepWithSystemReleases} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import {readHeadlessSystemBuildCancellationRequest, HEADLESS_SYSTEM_BUILD_SCOPES} from "../../../contracts/headless";
import {HEADLESS_SYSTEM_TEST_PROFILE, readHeadlessSystemTestTaskRequest, readHeadlessSystemTestCancellationRequest, type HeadlessSystemTestTaskResult} from "../../../contracts/headless";
import {captureHeadlessSystemTestConfiguration, createOwnedSystemTestReviewValidation, ORIGINAL_SYSTEM_TEST_PLAN_STEPS} from "../../shared/composition/headlessSystemTestPlans";
import {composeHeadlessSystemTestSteps} from "../../shared/composition/headlessSystemTestStep";
import type {ResolveSystemTestBuild} from "../../shared/composition/headlessSystemTestExecution";
import {captureHeadlessSystemReleaseConfiguration, createOwnedSystemReleaseReviewValidation,
  type ResolveSystemReleasePreparation} from "../../shared/composition/headlessSystemReleasePlans";
import type {HeadlessSystemReleaseScope} from "../../../contracts/headless";
import {prepareStructuredHeadlessPlanStepWithSystemTests} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import {composeHeadlessSystemBuildCancellation} from "../../shared/composition/headlessSystemBuildCancellation";
import {captureHeadlessSystemBuildConfiguration, composeOwnedHeadlessSystemBuildPlans, createOwnedSystemBuildReviewValidation,
  type HeadlessSystemBuildPlanPolicy} from "../../shared/composition/headlessSystemBuildPlans";
import {composeHeadlessSystemBuildSteps} from "../../shared/composition/headlessSystemBuildStep";
import type {ResolveApprovedSystemBuildOptions} from "../../shared/composition/headlessApprovedSystemBuildExecution";
import type {GuidedSystemBuildProfile} from "../../../application/use-cases/system-build";
import type {ApprovedSystemBuildPolicy} from "../../../adapters/persistence/system-builder/headlessApprovedSystemBuildStep";
import {prepareStructuredHeadlessPlanStepWithSystemBuilds} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import {captureHeadlessSystemDesignConfiguration, composeOwnedHeadlessSystemDesignChanges, createOwnedSystemDesignReviewValidation,
  composeHeadlessSystemDesignAuthoring, type HeadlessSystemDesignPolicy} from "../../shared/composition/headlessSystemDesignChanges";
import {prepareStructuredHeadlessPlanStepWithSystemDesigns} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import {headlessSystemDesignResourceScope, type HeadlessSystemDesignPlanRequest} from "../../../contracts/headless";
import {captureHeadlessAssetDraftTransitionConfiguration, composeOwnedHeadlessAssetDraftTransitions, createOwnedAssetDraftTransitionReviewValidation,
  runPreparedHeadlessAssetDraftTransition} from "../../shared/composition/headlessAssetDraftTransitions";
import {prepareStructuredHeadlessPlanStepWithAssetDraftTransitions} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import type {AssetImplementationArtifactPort} from "../../../application/ports/asset-implementation";
import type {OwnedHeadlessAssetArtifactFactory} from "../../shared/composition/headlessAssetDraftArtifacts";
import {captureHeadlessAssetDraftConfiguration, composeOwnedHeadlessAssetDraftChanges, createOwnedAssetDraftReviewValidation,
  runPreparedHeadlessAssetDraftChange} from "../../shared/composition/headlessAssetDraftChanges";
import {readHeadlessTrainingTaskReadResult, readHeadlessTrainingCancellationResult, readHeadlessTrainingCompletionResult} from "../../../contracts/headless";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {HeadlessTrainingResourcePolicy} from "../../../contracts/headless";
import {prepareHeadlessModelTrainingReviews, type GetHeadlessModelTrainingInputs} from "../../shared/composition/headlessModelTrainingReview";
import {captureHeadlessTrainingPolicyOption, captureHeadlessTrainingMethod, copyHeadlessTrainingPlanInput, composeOwnedHeadlessTrainingMetadata,
  verifyHeadlessTrainingReviewInputs, verifyStoredHeadlessTrainingReviewInputs, compileHeadlessTrainingStepMetadata,
  composeOwnedHeadlessTrainingBusinessPolicy, authorizeOwnedHeadlessTrainingWorkspace, HEADLESS_TRAINING_REVIEW_SCOPES} from "../../shared/composition/headlessTrainingPlanInputs";
import {createOriginalHeadlessTrainingTaskOwner, captureOriginalHeadlessTrainingTaskOwnerOption,
  type OriginalHeadlessTrainingTaskOwner, type OriginalTrainingRunOptions, type OriginalTrainingCompletionQueryResult,
  type OriginalTrainingCandidateQueryResult, type OwnedHeadlessTrainingTaskReader, type OwnedHeadlessTrainingCompletionReader} from "../../shared/composition/headlessModelTrainingTasks";
import {readStructuredHeadlessTrainingPlanPermission, readStructuredHeadlessTrainingSavePlanPermission,
  readStructuredHeadlessTrainingSavePlanReview, type BindModelTrainingReviews} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {compileHeadlessContextQueryInputs, runPreparedHeadlessContextQuery, composeOwnedHeadlessContextQueryPolicy,
  type HeadlessContextQueryOwner, type PrepareOriginalHeadlessContextQuery} from "../../shared/composition/headlessContextQueryExecution";
import { createHash } from "node:crypto";

import { createStructuredOrganizationRepositories } from "../../../adapters/persistence/organization";
import type { StructuredDocumentStore } from "../../../adapters/persistence/shared";
import { createStructuredHeadlessPlanReviewRepository, hasStructuredHeadlessWorkspaceActionReview, readStructuredHeadlessPlanModelPermission } from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {prepareHeadlessModelDownloadReviews, type GetHeadlessModelSourcePreview} from "../../shared/composition/headlessModelDownloadReview";
import {
  readStructuredHeadlessLocalFileSelection, readStructuredHeadlessProviderFileSelection,
} from "../../../adapters/persistence/ingestion/createStructuredHeadlessLocalFileSelectionRepository";
import type { HeadlessFileSelectionResult, HeadlessLocalFileSelection } from "../../../application/ports/ingestion/headless-local-file-selection.port";
import { prepareStructuredHeadlessPlanStep, prepareStructuredHeadlessPlanStepWithModels, prepareStructuredHeadlessPlanStepWithTraining,
  prepareStructuredHeadlessPlanStepWithTrainingSave, prepareStructuredHeadlessPlanStepWithAssetPlans, prepareStructuredHeadlessPlanStepWithAssetDrafts } from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import {composeOwnedHeadlessAssetPlanChanges, createOwnedAssetPlanReviewValidation, runPreparedHeadlessAssetPlanChange} from "../../shared/composition/headlessAssetPlanChanges";
import type {HeadlessPlanReviewTarget} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import {runPreparedHeadlessModelDownload, composeOwnedHeadlessModelDownloadPolicy, type StartHeadlessModelDownload, type PrepareOriginalHeadlessModelDownload}
  from "../../shared/composition/headlessModelDownloadExecution";
import {isHeadlessReadCurrent} from "../../shared/composition/headlessReadCurrent";
import {composeHeadlessWorkspaceActions} from "../../shared/composition/headlessWorkspaceActions";
import {runOwnedHeadlessModelDownloadCancellation, type OwnedHeadlessModelSourceTasks} from "../../shared/composition/headlessModelDownloadTasks";
import {readHeadlessModelTaskCancellationRequest, type HeadlessModelTaskCancellationResult,
  readHeadlessTrainingTaskRequest, readHeadlessTrainingCompletionRequest, type HeadlessTrainingTaskResult, type HeadlessTrainingCompletionResult} from "../../../contracts/headless";
import { createLocalWorkspaceRepository } from "../../../adapters/persistence/workspace";
import type { OrganizationRequestContextProviderPort } from "../../../application/ports/organization";
import type { WorkspaceOperationAuthorizationPort } from "../../../application/ports/security";
import type { WorkspaceRepository } from "../../../application/ports/workspace";
import { AuthorizeWorkspaceOperationService, createOrganizationAuthorizationPolicy } from "../../../application/services/security";
import type { TenantPlacementConfig } from "../../../contracts/config";
import { isDesktopHeadlessClientId, readHeadlessPlanStepResult, type HeadlessHostIncarnationId,
  type HeadlessLocalFileImportRequest, type HeadlessProviderFileImportRequest,
  type HeadlessPlanReviewAgentRequest, type HeadlessPlanReviewAgentResult, type HeadlessPlanStepRequest,
  type HeadlessPlanStepResult } from "../../../contracts/headless";
import type { WorkspaceId } from "../../../contracts/workspace";
import type { SecurityScope } from "../../../contracts/security";
import type { SystemBuilderCompositionRoot } from "../../shared/composition/composeSystemBuilder";
import type { GovernedIngestionTaskUseCases } from "../../../application/use-cases/ingestion-acquisition/governed-ingestion-tasks.use-case";
import { projectHeadlessPlanReview, runPreparedHeadlessLocalFile, runPreparedHeadlessProviderFile,
  compileHeadlessDatasetPlanInputs, runPreparedHeadlessLocalDataset, composeOwnedHeadlessDatasetPolicy, type StartHeadlessDataset, type PrepareOriginalHeadlessDataset,
  compileHeadlessDatasetResultInputs, runPreparedHeadlessDatasetResult, type HeadlessDatasetResultOwner,
  validateHeadlessPlanSavedSources } from "../../shared/composition/headlessPlanReview";
import { composeIngestionAcquisitionRepository } from "../../shared/composition/composeIngestionAcquisitionRepository";
import type { ManagedPlanReviewRegistration } from "../security/resolveManagedHeadlessClientPolicy";
import {compileHeadlessContextPlanInputs, compileHeadlessContextModelBindings, runPreparedHeadlessContextPack, type StartHeadlessContext, type PrepareOriginalHeadlessContext}
  from "../../shared/composition/headlessContextExecution";
import {compileHeadlessContextResultInputs, runPreparedHeadlessContextResult, type HeadlessContextResultOwner}
  from "../../shared/composition/headlessContextResults";
import {prepareHeadlessModelReferenceSaveReviews, runPreparedHeadlessModelReferenceSave,
  prepareHeadlessModelTrainingSaveReviews, prepareStoredHeadlessModelTrainingSaveReviews, runPreparedHeadlessTrainedModelSave,
  type HeadlessTrainingSaveOriginalReviewer, type HeadlessModelReferenceSaveOwner} from "../../shared/composition/headlessModelReferenceSave";

const forbidden = { ok: false, code: "headless.forbidden" } as const;
const unavailable = { ok: false, code: "headless.unavailable" } as const;
const unconfirmed = { ok: false, code: "headless.operation-unconfirmed" } as const;
const planScopes = ["workspace:read", "asset:read", "asset:write"] as const;
const workspaceActionScopes = ["workspace:read", "workspace:write"] as const;
const filePlanScopes = [...planScopes, "artifact:read", "artifact:write"] as const;
const ragScopes = [...filePlanScopes, "model:read"] as const;
const queryScopes = [...planScopes, "artifact:read", "model:read"] as const;

export function composeManagedHeadlessPlanReview(options: {
  readonly originalModelInvocationCapture?: Pick<OriginalModelInvocationCapture, "retainOriginalInvocation">;
  readonly originalTrainingTaskOwner?: OriginalHeadlessTrainingTaskOwner;
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly platform: StructuredDocumentStore;
  readonly rootDirectory: string;
  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">;
  readonly contexts: OrganizationRequestContextProviderPort;
  readonly authorization: WorkspaceOperationAuthorizationPort;
  readonly placement: TenantPlacementConfig;
  readonly systems?: Pick<SystemBuilderCompositionRoot, "composeHeadlessAuthoring">;
  /** Private owner configuration. The original host must bind the public scope separately. */
  readonly allowWorkspaceActions?: boolean;
  readonly enableFilePreview?: boolean;
  readonly finalizeApprovedLocalFile?: GovernedIngestionTaskUseCases["finalizeApprovedLocalFile"];
  readonly finalizeApprovedProviderFile?: GovernedIngestionTaskUseCases["finalizeApprovedProviderFile"];
  readonly getDatasetStart?: () => Promise<StartHeadlessDataset>;
  readonly getOriginalDatasetStart?: () => Promise<PrepareOriginalHeadlessDataset | undefined>;
  readonly isDatasetHostCurrent?: () => boolean;
  readonly getDatasetResults?: () => Promise<HeadlessDatasetResultOwner>;
  readonly getContextStart?: () => Promise<StartHeadlessContext>;
  readonly getOriginalContextStart?: () => Promise<PrepareOriginalHeadlessContext | undefined>;
  readonly getOriginalContextQueryStart?: () => Promise<PrepareOriginalHeadlessContextQuery | undefined>;
  readonly getContextQueryOwner?: () => Promise<HeadlessContextQueryOwner>;
  /** Private metadata preparation only. Caller supplies its current read lifetime. */
  readonly getModelSourcePreview?: GetHeadlessModelSourcePreview;
  /** Private saved-input review. Actual Root and transport remain disabled. */
  readonly getModelTrainingInputs?: GetHeadlessModelTrainingInputs;
  readonly trainingResourcePolicy?: HeadlessTrainingResourcePolicy;
  readonly getModelTrainingStart?: (scope: Readonly<HeadlessOperationScope>) => ReturnType<OriginalTrainingRunOptions["resolveStart"]>;
  readonly getModelTrainingReaders?: OriginalTrainingRunOptions["getReaders"];
  /** Separate private Save admission. Training consent never enables this. */
  readonly allowModelTrainingSave?: boolean;
  /** Original metadata sources only; public tools and runtime dispatch stay separate. */
  readonly imageGenerationReview?: ImageGenerationReviewOptions;
  readonly imageImportReview?: ImageImportReviewOptions;
  readonly allowAssetPlanChanges?: boolean;
  readonly allowAssetDraftChanges?: boolean;
  readonly allowAssetDraftTransitions?: boolean;
  readonly allowSystemDesignChanges?: boolean;
  readonly systemDesignDefinitionScope?: "organization" | "platform";
  readonly allowSystemBuilds?: boolean;
  readonly systemBuildProfile?: GuidedSystemBuildProfile;
  readonly systemBuildDefinitionScope?: "organization" | "platform";
  readonly getSystemBuild?: ResolveApprovedSystemBuildOptions;
  readonly allowSystemTests?: boolean;
  readonly getSystemTestBuild?: ResolveSystemTestBuild;
  /** Private standalone approval metadata only; never enables publication. */
  readonly allowSystemReleases?: boolean;
  readonly allowSystemOperations?: boolean;
  readonly systemOperationNativePorts?: HeadlessSystemOperationNativePorts;
  readonly getSystemOperationPreparation?: ResolveSystemOperationPreparation;
  readonly getSystemReleasePreparation?: ResolveSystemReleasePreparation;
  readonly systemReleaseArtifactsForOwner?: OwnedSystemReleaseArtifactReader;
  readonly assetDraftArtifacts?: AssetImplementationArtifactPort;
  readonly assetDraftArtifactsForOwner?: OwnedHeadlessAssetArtifactFactory;
  readonly assetDraftDefinitionScope?: "organization" | "platform";
  /** Private opt-in. Both callbacks are required; host lifetime is not an HTTP lifetime. */
  readonly getModelDownloadStart?: () => Promise<StartHeadlessModelDownload | undefined>;
  readonly getOriginalModelDownloadStart?: () => Promise<PrepareOriginalHeadlessModelDownload | undefined>;
  readonly isModelHostCurrent?: () => boolean;
  readonly peekModelDownloadTasks?: () => OwnedHeadlessModelSourceTasks | undefined;
  readonly peekModelReferenceSave?: () => HeadlessModelReferenceSaveOwner | undefined;
  readonly peekContextResults?: () => HeadlessContextResultOwner | undefined;
}) {
  const { hostIncarnationId, platform, rootDirectory, workspaces, contexts: configuredContexts, authorization, placement: configuredPlacement, systems } = options;
  if (platform.organizationId !== undefined || !platform.runInOwnedTransaction)
    throw new Error("Managed plan review requires the platform transaction owner.");
  const trainingResourcePolicy = captureHeadlessTrainingPolicyOption(options, "trainingResourcePolicy");
  const finalize = options.enableFilePreview && platform.publishWithStableReads ? options.finalizeApprovedLocalFile : undefined;
  const finalizeProvider = options.enableFilePreview && platform.publishWithStableReads ? options.finalizeApprovedProviderFile : undefined;
  const getDatasetStart = platform.publishWithStableReads ? options.getDatasetStart : undefined;
  const getDatasetResults = platform.publishWithStableReads ? options.getDatasetResults : undefined;
  const getContextStart = platform.publishWithStableReads ? options.getContextStart : undefined;
  const getContextQueryOwner = platform.publishWithStableReads ? options.getContextQueryOwner : undefined;
  const peekContextResults = platform.publishWithStableReads ? options.peekContextResults : undefined;
  const getModelSourcePreview = platform.publishWithStableReads ? options.getModelSourcePreview : undefined;
  const readTrainingContext = captureHeadlessTrainingMethod<OrganizationRequestContextProviderPort["getCurrentOrganizationContext"]>(configuredContexts, "getCurrentOrganizationContext");
  const imageHostCurrent = captureHeadlessTrainingMethod<() => boolean>(options, "isModelHostCurrent");
  const imageGenerationReview = platform.publishWithStableReads && readTrainingContext && imageHostCurrent
    ? captureHeadlessImagePlanReviewSource(options, "imageGenerationReview") : undefined;
  const imageImportReview = platform.publishWithStableReads && readTrainingContext && imageHostCurrent
    ? captureHeadlessImagePlanReviewSource(options, "imageImportReview") : undefined;
  const getModelTrainingInputs = platform.publishWithStableReads && readTrainingContext
    ? captureHeadlessTrainingMethod<GetHeadlessModelTrainingInputs>(options, "getModelTrainingInputs") : undefined;
  const allowAssetPlanChanges = options.allowAssetPlanChanges === true && Boolean(platform.publishWithStableReads) && Boolean(readTrainingContext);
  const draftConfiguration = captureHeadlessAssetDraftConfiguration(options);
  const transitionConfiguration = captureHeadlessAssetDraftTransitionConfiguration(options);
  const allowAssetDraftChanges = Boolean(draftConfiguration) && Boolean(platform.publishWithStableReads) && Boolean(readTrainingContext);
  const allowAssetDraftTransitions = Boolean(transitionConfiguration) && Boolean(platform.publishWithStableReads) && Boolean(readTrainingContext);
  const systemDesignConfiguration = captureHeadlessSystemDesignConfiguration(options);
  const allowSystemDesignChanges = Boolean(systemDesignConfiguration) && Boolean(platform.publishWithStableReads) && Boolean(readTrainingContext);
  const systemBuildConfiguration = captureHeadlessSystemBuildConfiguration(options);
  const getSystemBuild = captureHeadlessTrainingMethod<ResolveApprovedSystemBuildOptions>(options, "getSystemBuild");
  const allowSystemBuilds = Boolean(systemBuildConfiguration && getSystemBuild && platform.publishWithStableReads && readTrainingContext);
  const systemTestConfiguration = captureHeadlessSystemTestConfiguration(options);
  const allowSystemTests = Boolean(systemTestConfiguration && platform.publishWithStableReads && readTrainingContext);
  const releaseArtifacts = captureHeadlessTrainingMethod<OwnedSystemReleaseArtifactReader>(options, "systemReleaseArtifactsForOwner");
  const systemReleaseConfiguration: Readonly<{getPreparation: ResolveSystemReleasePreparation}> | undefined =
    (!types.isProxy(options) && Object.prototype.hasOwnProperty.call(options, "getSystemReleasePreparation") ? captureHeadlessSystemReleaseConfiguration(options) : undefined) ??
    ( !types.isProxy(options) && !("getSystemReleasePreparation" in options) &&
      Object.getOwnPropertyDescriptor(options, "allowSystemReleases")?.value === true && releaseArtifacts && systemBuildConfiguration ?
      Object.freeze({getPreparation: composeOwnedHeadlessSystemReleasePreparation(rootDirectory, systemBuildConfiguration.profile,
        systemBuildConfiguration.definitionScope, async (owner, _request, scope, scopes) =>
          testBusinessPolicy(owner, scope, "systems.prepare-release", scopes),
        (owner, request, scope, current) => testSteps ? testSteps.readTaskOwned(owner, request, scope, current) : Promise.resolve(undefined))}) : undefined);
  const allowSystemReleases = Boolean(systemReleaseConfiguration && platform.publishWithStableReads && readTrainingContext);
  const operationNativeConfiguration = captureHeadlessSystemOperationHostConfiguration(options);
  const systemOperationConfiguration = captureHeadlessSystemOperationConfiguration(options) ??
    (!types.isProxy(options) && (Object.getPrototypeOf(options) === Object.prototype || Object.getPrototypeOf(options) === null) &&
      !Object.prototype.hasOwnProperty.call(options, "getSystemOperationPreparation") && operationNativeConfiguration ?
      Object.freeze({getPreparation: composeOwnedHeadlessSystemOperationPreparation({rootDirectory, ...operationNativeConfiguration,
        policy: (owner, _request, scope, scopes) => testBusinessPolicy(owner, scope, "systems.prepare-operation", scopes)})}) : undefined);
  const originalTrainingTaskOwner = captureOriginalHeadlessTrainingTaskOwnerOption(options);
  const retainTrainingInvocation = captureOriginalTrainingInvocationRegistration(options);
  const operationSteps = composeHeadlessSystemOperationDispatch(retainTrainingInvocation);
  const allowSystemOperations = Boolean(systemOperationConfiguration && platform.publishWithStableReads && readTrainingContext);
  const buildSteps = allowSystemBuilds && getSystemBuild ? composeHeadlessSystemBuildSteps({documents: platform, rootDirectory,
    retainOriginalInvocation: retainTrainingInvocation, getBuild: getSystemBuild, publication: "stable-reads", systemTests: allowSystemTests ? ORIGINAL_SYSTEM_TEST_PLAN_STEPS : undefined}) : undefined;
  const configureWorkspaceActions = options.allowWorkspaceActions === true && readTrainingContext !== undefined && Boolean(platform.publishWithStableReads);
  const strictPlans = configureWorkspaceActions || Boolean(getModelTrainingInputs || imageGenerationReview || imageImportReview) || allowAssetPlanChanges || allowAssetDraftChanges || allowAssetDraftTransitions || allowSystemDesignChanges || allowSystemBuilds || allowSystemTests || allowSystemReleases || allowSystemOperations;
  const contexts = strictPlans ? Object.freeze({getCurrentOrganizationContext: readTrainingContext!}) : configuredContexts;
  const placement = strictPlans ? Object.freeze(copyHeadlessTrainingPlanInput(configuredPlacement)) : configuredPlacement;
  const workspaceActions = configureWorkspaceActions ? composeHeadlessWorkspaceActions({platform, rootDirectory,
    isOpen: () => true, publication: "stable-reads", async authorize(owner, requested, target) {
      const active = contexts.getCurrentOrganizationContext();
      if (target.hostIncarnationId !== hostIncarnationId || active?.organizationId !== target.scope.organizationId ||
          active.principalId !== target.scope.principalId || requested.workspace.workspaceId !== target.scope.workspaceId ||
          requested.workspace.organizationId !== active.organizationId) throw Error("Workspace action is unavailable.");
      await ownedWorkspaceAuthorizer(owner).authorizeWorkspaceOperation(requested);
    }}) : undefined;
  const trainingPlacement = placement;
  const testSteps: ReturnType<typeof composeHeadlessSystemTestSteps> | undefined = allowSystemTests && systemTestConfiguration ? composeHeadlessSystemTestSteps({documents: platform, rootDirectory,
    retainOriginalInvocation: retainTrainingInvocation, hostIncarnationId, publication: "stable-reads", getBuild: systemTestConfiguration.getBuild,
    async authorize(owner, target, request) {
      return target.hostIncarnationId === hostIncarnationId && (!request || request.input.hostIncarnationId === hostIncarnationId &&
        request.input.workspaceId === target.scope.workspaceId) &&
        await testBusinessPolicy(owner, target.scope, request ? "systems.test-build" : "plan.run-step");
    }, async validate(owner, effect, current) {
      return await testValidation(current)(owner.forOrganization(effect.target.scope.organizationId), effect.target, [effect.request], owner) === true;
    }, authorizeTask: (owner, scope, action) => testBusinessPolicy(owner, scope, action === "read" ? "systems.test-task" : "systems.cancel-test"),
  }) : undefined;
  const getModelTrainingStart = captureHeadlessTrainingMethod<NonNullable<typeof options.getModelTrainingStart>>(options, "getModelTrainingStart");
  const getModelTrainingReaders = captureHeadlessTrainingMethod<OriginalTrainingRunOptions["getReaders"]>(options, "getModelTrainingReaders");
  const trainingHostCurrent = captureHeadlessTrainingMethod<() => boolean>(options, "isModelHostCurrent");
  const trainingConfigured = Boolean(getModelTrainingInputs && getModelTrainingStart && getModelTrainingReaders && trainingHostCurrent);
  if (originalTrainingTaskOwner && !trainingConfigured) throw new Error("Original training configuration is unavailable.");
  const trainingTasks = trainingConfigured ? originalTrainingTaskOwner ?? createOriginalHeadlessTrainingTaskOwner() : undefined;
  const getOriginalDatasetStart = captureHeadlessTrainingMethod<() => Promise<PrepareOriginalHeadlessDataset | undefined>>(options, "getOriginalDatasetStart");
  const datasetHostCurrent = captureHeadlessTrainingMethod<() => boolean>(options, "isDatasetHostCurrent");
  const getOriginalContextStart = captureHeadlessTrainingMethod<() => Promise<PrepareOriginalHeadlessContext | undefined>>(options, "getOriginalContextStart");
  const getOriginalContextQueryStart = captureHeadlessTrainingMethod<() => Promise<PrepareOriginalHeadlessContextQuery | undefined>>(options, "getOriginalContextQueryStart");
  const getOriginalModelDownloadStart = captureHeadlessTrainingMethod<() => Promise<PrepareOriginalHeadlessModelDownload | undefined>>(options, "getOriginalModelDownloadStart");
  const allowTrainingSave = options.allowModelTrainingSave === true && trainingTasks !== undefined;
  const isModelHostCurrent = options.isModelHostCurrent;
  const getModelDownloadStart = platform.publishWithStableReads && typeof isModelHostCurrent === "function" ? options.getModelDownloadStart : undefined;
  const peekModelDownloadTasks = platform.publishWithStableReads && typeof isModelHostCurrent === "function" ? options.peekModelDownloadTasks : undefined;
  const peekModelReferenceSave = platform.publishWithStableReads && typeof isModelHostCurrent === "function" ? options.peekModelReferenceSave : undefined;

  function trainingSaveQuery(target: Parameters<HeadlessTrainingSaveOriginalReviewer>[0], taskId: string, current: () => boolean) {
    const scope = Object.freeze(copyHeadlessTrainingPlanInput(target.scope));
    const live = () => {
      try {
        const active = readTrainingContext?.();
        return allowTrainingSave && isHeadlessReadCurrent(current) && isHeadlessReadCurrent(trainingHostCurrent) &&
          target.hostIncarnationId === hostIncarnationId && active?.organizationId === scope.organizationId && active.principalId === scope.principalId;
      } catch {return false;}
    };
    return {documents: platform, hostIncarnationId, scope, isCurrent: live,
      request: {version: "aisb-headless-v1", operation: "models.training-task", input: {hostIncarnationId,
        workspaceId: scope.workspaceId, selection: {kind: "task", taskId}}},
      authorize: async (owner: StructuredDocumentStore) => live() && await authorizeOwnedHeadlessTrainingWorkspace(owner, rootDirectory,
        placement, scope, live) && live()};
  }
  const reviewTrainingSaveCandidate: HeadlessTrainingSaveOriginalReviewer | undefined = allowTrainingSave ? async (incomingTarget, incoming, current) => {
    try {
      const target = Object.freeze(copyHeadlessTrainingPlanInput(incomingTarget)), request = copyHeadlessTrainingPlanInput(incoming);
      if (request.input.hostIncarnationId !== hostIncarnationId || request.input.workspaceId !== target.scope.workspaceId) return forbidden;
      return await trainingTasks!.reviewCandidate(trainingSaveQuery(target, request.input.taskId, current));
    } catch {return unavailable;}
  } : undefined;

  function captureTrainingRegistration(registration: ManagedPlanReviewRegistration): ManagedPlanReviewRegistration {
    const originalCurrent = captureHeadlessTrainingMethod<() => boolean>(registration, "isCurrent");
    const isCurrent = () => isHeadlessReadCurrent(originalCurrent);
    return Object.freeze({...copyHeadlessTrainingPlanInput({organizationId: registration.organizationId, principalId: registration.principalId,
      registeredClientId: registration.registeredClientId, purpose: registration.purpose, modelSourceRead: registration.modelSourceRead}), isCurrent});
  }

  function ownedWorkspaceAuthorizer(owner: StructuredDocumentStore) {
    const policy = createOrganizationAuthorizationPolicy({...createStructuredOrganizationRepositories(owner), tenantPlacement: placement});
    return new AuthorizeWorkspaceOperationService({organizationContext: contexts, authorizer: {
      async execute(input) {
        if (!(await policy.authorize(input)).allowed) throw Error("The workspace is unavailable.");
      },
    }});
  }

  function admitWorkspace(requested: Pick<HeadlessPlanReviewAgentRequest["target"], "workspaceId" | "hostIncarnationId">,
    operation: string, registration: ManagedPlanReviewRegistration, isOpen: () => boolean,
    requiredScopes: readonly SecurityScope[] = planScopes) {
    const { organizationId, principalId, registeredClientId } = registration;
    const { workspaceId } = requested;
    const current = () => {
      const active = contexts.getCurrentOrganizationContext();
      return isOpen() && registration.isCurrent() && active?.organizationId === organizationId && active?.principalId === principalId;
    };
    if (registration.purpose !== "plan-review" || !isDesktopHeadlessClientId(registeredClientId) ||
        requested.hostIncarnationId !== hostIncarnationId || !current()) return;
    const scope = { organizationId, principalId, registeredClientId, workspaceId };

    async function authorize(repository: typeof workspaces, policy: WorkspaceOperationAuthorizationPort) {
      try {
        if (!current()) return false;
        const workspace = await repository.readWorkspace(workspaceId);
        if (!current() || workspace?.workspaceId !== workspaceId || workspace.organizationId !== organizationId ||
            workspace.status !== "active") return false;
        await policy.authorizeWorkspaceOperation({ workspace, operation: "headless." + operation,
          requiredScopes });
        return current();
      } catch { return false; }
    }

    return {
      scope, current,
      async authorizeCurrent() { return authorize(workspaces, authorization); },
      async authorizeOwned(owner: StructuredDocumentStore) {
        const repository = createLocalWorkspaceRepository({ rootDirectory, documents: owner.forOrganization(organizationId) });
        return authorize(repository, ownedWorkspaceAuthorizer(owner));
      },
    };
  }

  function admit(requested: HeadlessPlanReviewAgentRequest["target"], operation: string,
    registration: ManagedPlanReviewRegistration, isOpen: () => boolean, requiredScopes?: readonly SecurityScope[]) {
    const access = admitWorkspace(requested, operation, registration, isOpen, requiredScopes);
    if (access) return { ...access, target: { hostIncarnationId, fingerprint: requested.fingerprint, scope: access.scope } };
  }

  async function testBusinessPolicy(owner: StructuredDocumentStore, scope: HeadlessPlanReviewTarget["scope"],
    operation: "plan.run-step" | "systems.test-build" | "systems.test-task" | "systems.cancel-test" | "systems.prepare-release" | "systems.prepare-operation",
    releaseScopes?: readonly (HeadlessSystemReleaseScope | HeadlessSystemOperationScope)[]): Promise<boolean> {
    const current = () => {
      try {const active = contexts.getCurrentOrganizationContext();
        return active?.organizationId === scope.organizationId && active.principalId === scope.principalId;
      } catch {return false;}
    };
    try {
      if (!current() || !isDesktopHeadlessClientId(scope.registeredClientId)) return false;
      const repository = createLocalWorkspaceRepository({rootDirectory, documents: owner.forOrganization(scope.organizationId)}),
        workspace = await repository.readWorkspace(scope.workspaceId);
      if (!current() || workspace?.workspaceId !== scope.workspaceId || workspace.organizationId !== scope.organizationId || workspace.status !== "active") return false;
      const policy = createOrganizationAuthorizationPolicy({...createStructuredOrganizationRepositories(owner), tenantPlacement: placement});
      const authorizer = new AuthorizeWorkspaceOperationService({organizationContext: contexts, authorizer: {async execute(input) {
        const decision = await policy.authorize(input); if (!decision.allowed) throw Error("The workspace is unavailable.");
      }}});
      const requiredScopes = (operation === "systems.prepare-release" || operation === "systems.prepare-operation") ? releaseScopes : operation === "plan.run-step" ? planScopes : operation === "systems.test-task" ?
        ["workspace:read", "asset:read", "artifact:read"] as const : HEADLESS_SYSTEM_TEST_PROFILE.requiredScopes;
      if (!requiredScopes) return false;
      await authorizer.authorizeWorkspaceOperation({workspace, operation: "headless." + operation, requiredScopes});
      return current();
    } catch {return false;}
  }
  function testValidation(current: () => boolean): ReturnType<typeof createOwnedSystemTestReviewValidation> {
    return createOwnedSystemTestReviewValidation(async (owner, _request, scope) =>
      isHeadlessReadCurrent(current) && await testBusinessPolicy(owner, scope, "systems.test-build") && isHeadlessReadCurrent(current), current);
  }
  function releaseValidation(current: () => boolean) {
    return systemReleaseConfiguration ? createOwnedSystemReleaseReviewValidation(async (owner, _request, scope, scopes) =>
      isHeadlessReadCurrent(current) && await testBusinessPolicy(owner, scope, "systems.prepare-release", scopes) && isHeadlessReadCurrent(current),
      systemReleaseConfiguration.getPreparation, current) : undefined;
  }
  function operationValidation(current: () => boolean) {
    return systemOperationConfiguration ? createOwnedSystemOperationReviewValidation(async (owner, _request, scope, scopes) =>
      isHeadlessReadCurrent(current) && await testBusinessPolicy(owner, scope, "systems.prepare-operation", scopes) && isHeadlessReadCurrent(current),
      systemOperationConfiguration.getPreparation, current) : undefined;
  }


  async function controlSystemTest(incoming: unknown, registration: ManagedPlanReviewRegistration, isOpen: () => boolean, action: "read" | "cancel"): Promise<{
    readonly result: HeadlessSystemTestTaskResult; readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>;
    readonly publishCurrentTask?: (publish: (result: HeadlessSystemTestTaskResult) => boolean) => Promise<boolean>;
  }> {
    try {
      if (!testSteps) return {result: forbidden};
      const parsed = action === "read" ? readHeadlessSystemTestTaskRequest(copyHeadlessTrainingPlanInput(incoming), hostIncarnationId) :
        readHeadlessSystemTestCancellationRequest(copyHeadlessTrainingPlanInput(incoming), hostIncarnationId);
      if (!parsed.ok) return {result: parsed};
      const original = captureTrainingRegistration(registration), operation = action === "read" ? "systems.test-task" as const : "systems.cancel-test" as const;
      const access = admitWorkspace(parsed.request.input, operation, original, isOpen, action === "read" ?
        ["workspace:read", "asset:read", "artifact:read"] : HEADLESS_SYSTEM_TEST_PROFILE.requiredScopes);
      if (!access) return {result: forbidden};
      const canUse = async (owner?: StructuredDocumentStore) => access.current() && (owner ?
        await testBusinessPolicy(owner, access.scope, operation) : await access.authorizeCurrent()) && access.current();
      return action === "read" ? await testSteps.readTask(parsed.request, access.scope, access.current, canUse) :
        await testSteps.cancelTask(parsed.request, access.scope, access.current, canUse);
    } catch {return {result: action === "cancel" ? unconfirmed : forbidden};}
  }

  async function previewSelectedFile<Preview>(target: HeadlessLocalFileSelection["target"],
    registration: ManagedPlanReviewRegistration, isOpen: () => boolean, profile: {
      readonly operation: "data.local-file-preview" | "data.provider-file-preview";
      readonly read: (owner: StructuredDocumentStore, selection: HeadlessLocalFileSelection) =>
        Promise<HeadlessFileSelectionResult<Preview> | undefined>;
      readonly deadline: (preview: Preview) => number;
    }): Promise<{ readonly result: HeadlessFileSelectionResult<Preview>;
      readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean> }> {
    const stableReads = platform.publishWithStableReads?.bind(platform);
    const access = admitWorkspace(target, profile.operation, registration, isOpen, ["workspace:read", "artifact:read"]);
    if (!options.enableFilePreview || !stableReads || !access) return { result: forbidden };
    const { organizationId, principalId, registeredClientId } = access.scope;
    const selection = { organizationId, principalId, registeredClientId, target };
    async function observe(owner: StructuredDocumentStore) {
      if (!await access!.authorizeOwned(owner) || !access!.current()) return forbidden;
      const value = await profile.read(owner.forOrganization(organizationId), selection);
      return value && access!.current() ? value : forbidden;
    }
    try {
      const result = await platform.runInOwnedTransaction!(observe, () => {});
      if (!access.current()) return { result: forbidden };
      if (!result.ok && result.code !== "headless.stale" && result.code !== "headless.source-not-ready") return { result };
      return {
        result,
        async publishIfCurrent(publish) {
          if (!access.current()) return false;
          try {
            return await stableReads(async owner => JSON.stringify(await observe(owner)) === JSON.stringify(result),
              () => access.current() && (!result.ok || Date.now() < profile.deadline(result.value)) && publish());
          } catch { return false; }
        },
      };
    } catch { return { result: access.current() ? unavailable : forbidden }; }
  }

  async function cancelSystemBuild(incoming: unknown, registration: ManagedPlanReviewRegistration, isOpen: () => boolean) {
    let captured: unknown;
    try {captured = copyHeadlessTrainingPlanInput(incoming);} catch {return {result: {ok: false, code: "headless.invalid-request"} as const};}
    const parsed = readHeadlessSystemBuildCancellationRequest(captured, hostIncarnationId);
    if (!parsed.ok) return {result: parsed};
    try {
      if (!buildCancellation) return {result: forbidden};
      registration = captureTrainingRegistration(registration);
      const originalOpen = isOpen;
      const access = admit(parsed.request.input, parsed.request.operation, registration, () => isHeadlessReadCurrent(originalOpen),
        HEADLESS_SYSTEM_BUILD_SCOPES.filter(scope => scope !== "model:read"));
      if (!access || !await access.authorizeCurrent()) return {result: forbidden};
      const builds = systemBuildOwner(access.target, access.current, registration, undefined, "systems.cancel-build");
      return builds ? await buildCancellation.cancel(parsed.request, {target: access.target,
        approvalRevision: parsed.request.input.approvalRevision, step: parsed.request.input.step}, builds.authorize,
        access.current, access.authorizeCurrent) : {result: forbidden};
    } catch {return {result: {ok: false, code: "headless.operation-unconfirmed"} as const};}
  }

  const cancelModelDownload = peekModelDownloadTasks ? async (incoming: unknown, registration: ManagedPlanReviewRegistration,
    isOpen: () => boolean): Promise<HeadlessModelTaskCancellationResult> => {
    const parsed = readHeadlessModelTaskCancellationRequest(incoming, hostIncarnationId);
    if (!parsed.ok) return parsed;
    const {organizationId, principalId, registeredClientId, purpose} = registration;
    const registrationCurrent = registration.isCurrent;
    const current = () => isHeadlessReadCurrent(isOpen) && isHeadlessReadCurrent(isModelHostCurrent) &&
      isHeadlessReadCurrent(registrationCurrent) && registration.organizationId === organizationId &&
      registration.principalId === principalId && registration.registeredClientId === registeredClientId && registration.purpose === purpose;
    const captured = Object.freeze({organizationId, principalId, registeredClientId, purpose, isCurrent: current});
    const access = admitWorkspace(parsed.request.input, "models.cancel-download", captured, current,
      ["workspace:read", "model:read", "model:write"]);
    if (!access || !current()) return forbidden;
    const canUse = async () => current() && access.current() && await access.authorizeCurrent() && access.current() && current();
    try {
      if (!await canUse()) return forbidden;
      return await runOwnedHeadlessModelDownloadCancellation({documents: platform, hostIncarnationId, scope: Object.freeze(access.scope),
        request: parsed.request, isCurrent: () => current() && access.current(), canUse, peekOwner: peekModelDownloadTasks,
        authorize: async (owner, selected, action) => action === "cancel" && selected.organizationId === organizationId &&
          selected.principalId === principalId && selected.registeredClientId === registeredClientId &&
          selected.workspaceId === parsed.request.input.workspaceId && current() && await access.authorizeOwned(owner) && current()});
    } catch {return current() ? unavailable : forbidden;}
  } : undefined;

  const buildCancellation = buildSteps ? composeHeadlessSystemBuildCancellation({documents: platform, publication: "stable-reads"}) : undefined;

  function systemBuildOwner(target: HeadlessPlanReviewTarget, current: () => boolean, registration: ManagedPlanReviewRegistration, selected?: () => void,
    controlOperation: "plan.run-step" | "systems.cancel-build" = "plan.run-step") {
    if (!allowSystemBuilds || !systemBuildConfiguration) return;
    const policy: HeadlessSystemBuildPlanPolicy = async (owner, request, actual) => {
      const expected = target.scope;
      if (!current() || actual.organizationId !== expected.organizationId || actual.principalId !== expected.principalId ||
          actual.registeredClientId !== expected.registeredClientId || actual.workspaceId !== expected.workspaceId ||
          request.input.hostIncarnationId !== hostIncarnationId || request.input.workspaceId !== expected.workspaceId) return false;
      const access = admitWorkspace(request.input, "systems.request-build", registration, current, request.input.requiredScopes);
      return Boolean(access && await access.authorizeOwned(owner) === true && current());
    };
    const plans = composeOwnedHeadlessSystemBuildPlans(rootDirectory, systemBuildConfiguration.profile, systemBuildConfiguration.definitionScope, policy);
    const authorizeBuild: ApprovedSystemBuildPolicy = async (owner, actual, request) => {
      const expected = target.scope;
      if (actual.hostIncarnationId !== target.hostIncarnationId || actual.fingerprint !== target.fingerprint ||
          actual.scope.organizationId !== expected.organizationId || actual.scope.principalId !== expected.principalId ||
          actual.scope.registeredClientId !== expected.registeredClientId || actual.scope.workspaceId !== expected.workspaceId) return false;
      if (request) {selected?.(); return current() && await policy(owner, request, actual.scope) === true && current();}
      const access = admitWorkspace({hostIncarnationId, workspaceId: expected.workspaceId}, controlOperation, registration, current,
        controlOperation === "systems.cancel-build" ? HEADLESS_SYSTEM_BUILD_SCOPES.filter(scope => scope !== "model:read") : undefined);
      return Boolean(access && await access.authorizeOwned(owner) === true && current());
    };
    return {plans, authorize: authorizeBuild};
  }

  function systemDesignOwner(target: HeadlessPlanReviewTarget, current: () => boolean, registration: ManagedPlanReviewRegistration) {
    if (!allowSystemDesignChanges || !systemDesignConfiguration) return;
    const policy: HeadlessSystemDesignPolicy = async (owner, selected, actual, resource) => {
      const expected = target.scope;
      if (!current() || actual.organizationId !== expected.organizationId || actual.principalId !== expected.principalId ||
          actual.registeredClientId !== expected.registeredClientId || actual.workspaceId !== expected.workspaceId ||
          selected.input.hostIncarnationId !== hostIncarnationId || selected.input.workspaceId !== expected.workspaceId ||
          resource && !selected.input.requiredScopes.includes(headlessSystemDesignResourceScope(resource))) return false;
      const allowed = admitWorkspace(selected.input, "systems.apply-edits", registration, current, selected.input.requiredScopes);
      return Boolean(allowed && await allowed.authorizeOwned(owner) === true && current());
    };
    return {policy, changes: composeOwnedHeadlessSystemDesignChanges(rootDirectory, systemDesignConfiguration.definitionScope, policy)};
  }

  function assetOwner(target: HeadlessPlanReviewTarget, current: () => boolean,
    authorizeOwned: (owner: StructuredDocumentStore) => Promise<boolean>) {
    if (!allowAssetPlanChanges) return;
    return composeOwnedHeadlessAssetPlanChanges(rootDirectory, async (owner, actual, selected) =>
      current() && actual.hostIncarnationId === target.hostIncarnationId && actual.fingerprint === target.fingerprint &&
      actual.scope.organizationId === target.scope.organizationId && actual.scope.principalId === target.scope.principalId &&
      actual.scope.registeredClientId === target.scope.registeredClientId && actual.scope.workspaceId === target.scope.workspaceId &&
      selected.input.hostIncarnationId === hostIncarnationId && selected.input.workspaceId === target.scope.workspaceId &&
      await authorizeOwned(owner) && current());
  }

  function assetDraftOwner(target: HeadlessPlanReviewTarget, current: () => boolean,
    authorizeOwned: (owner: StructuredDocumentStore) => Promise<boolean>) {
    if (!allowAssetDraftChanges || !draftConfiguration) return;
    return composeOwnedHeadlessAssetDraftChanges(rootDirectory, draftConfiguration.artifacts, draftConfiguration.definitionScope, async (owner, effect) => {
      const {target: actual, request: selected} = effect;
      return current() && actual.hostIncarnationId === target.hostIncarnationId && actual.fingerprint === target.fingerprint &&
        actual.scope.organizationId === target.scope.organizationId && actual.scope.principalId === target.scope.principalId &&
        actual.scope.registeredClientId === target.scope.registeredClientId && actual.scope.workspaceId === target.scope.workspaceId &&
        selected.input.hostIncarnationId === hostIncarnationId && selected.input.workspaceId === target.scope.workspaceId &&
        await authorizeOwned(owner) && current();
    });
  }

  function assetTransitionOwner(target: HeadlessPlanReviewTarget, current: () => boolean,
    authorizeOwned: (owner: StructuredDocumentStore) => Promise<boolean>) {
    if (!allowAssetDraftTransitions || !transitionConfiguration) return;
    return composeOwnedHeadlessAssetDraftTransitions(rootDirectory, transitionConfiguration.artifacts, transitionConfiguration.definitionScope, async (owner, effect) => {
      const {target: actual, request: selected} = effect;
      return current() && actual.hostIncarnationId === target.hostIncarnationId && actual.fingerprint === target.fingerprint &&
        actual.scope.organizationId === target.scope.organizationId && actual.scope.principalId === target.scope.principalId &&
        actual.scope.registeredClientId === target.scope.registeredClientId && actual.scope.workspaceId === target.scope.workspaceId &&
        selected.input.hostIncarnationId === hostIncarnationId && selected.input.workspaceId === target.scope.workspaceId &&
        await authorizeOwned(owner) && current();
    });
  }

  const handlers = {
    async execute(incoming: HeadlessPlanReviewAgentRequest, registration: ManagedPlanReviewRegistration,
      isOpen: () => boolean): Promise<HeadlessPlanReviewAgentResult> {
      let request = incoming;
      if (strictPlans) {try {request = copyHeadlessTrainingPlanInput(incoming); registration = captureTrainingRegistration(registration);} catch {return forbidden;}}
      const registrationCurrent = strictPlans ? captureHeadlessTrainingMethod<() => boolean>(registration, "isCurrent") : undefined;
      const preparesModel = request.operation === "plan.submit" && request.proposal.requests.some(step => step.operation === "models.download");
      const preparesModelSave = request.operation === "plan.submit" && request.proposal.requests.some(step => step.operation === "models.save-download");
      const preparesTraining = request.operation === "plan.submit" && request.proposal.requests.some(step => step.operation === "models.train");
      const preparesTrainingSave = request.operation === "plan.submit" && request.proposal.requests.some(step => step.operation === "models.save-training");
      const proposesImageGeneration = request.operation === "plan.submit" && request.proposal.preview.steps.some(step => step.operation === "models.generate-image"),
        proposesImageImport = request.operation === "plan.submit" && request.proposal.preview.steps.some(step => step.operation === "models.import-images");
      const proposesWorkspace = request.operation === "plan.submit" && request.proposal.requests.some(step => step.operation === "workspaces.apply-action");
      if (proposesWorkspace && !workspaceActions) return forbidden;
      let readsWorkspace = false;
      let readsImageGeneration = false, readsImageImport = false;
      const usesImages = () => proposesImageGeneration || proposesImageImport || readsImageGeneration || readsImageImport;
      const imageSourcesCurrent = () => (!(proposesImageGeneration || readsImageGeneration) || imageGenerationReview?.isCurrent() === true) &&
        (!(proposesImageImport || readsImageImport) || imageImportReview?.isCurrent() === true);
      let readsModel = false, readsTraining = false, readsTrainingSave = false;
      let designReadAccess: ReturnType<typeof admitWorkspace>;
      const savesFile = request.operation === "plan.submit" &&
        request.proposal.requests.some(step => step.operation === "data.save-local-source" || step.operation === "data.save-provider-source" ||
          step.operation === "data.prepare-local-dataset" || step.operation === "data.save-prepared-dataset" ||
          step.operation === "context.generate-pack" || step.operation === "context.generate-rag" || step.operation === "context.save-result");
      const usesModel = request.operation === "plan.submit" && request.proposal.requests.some(step => step.operation === "context.generate-rag" || step.operation === "context.query");
      if (proposesImageGeneration && imageGenerationReview?.allowNew !== true || proposesImageImport && imageImportReview?.allowNew !== true) return forbidden;
      if (request.operation === "plan.submit" && request.proposal.requests.some(step =>
        step.operation === "systems.invoke-lifecycle" ? !allowSystemOperations :
          step.operation === "systems.approve-release" ? !allowSystemReleases :
          step.operation === "systems.test-build" ? !allowSystemTests :
        step.operation === "systems.request-build" ? !allowSystemBuilds :
          step.operation === "systems.apply-edits" ? !allowSystemDesignChanges :
        step.operation === "assets.transition-draft" ? !allowAssetDraftTransitions :
          step.operation === "assets.change-draft" ? !allowAssetDraftChanges :
          step.operation === "assets.change-plan" ? !allowAssetPlanChanges :
        step.operation === "models.train" ? !getModelTrainingInputs :
        step.operation === "models.save-training" ? !reviewTrainingSaveCandidate :
        step.operation === "models.save-download" ? !peekModelReferenceSave || registration.modelSourceRead !== true :
        step.operation === "models.download" ? !getModelSourcePreview || registration.modelSourceRead !== true :
        step.operation === "context.query" ? !getContextQueryOwner :
        step.operation === "context.save-result" ? !peekContextResults :
        step.operation === "context.generate-pack" || step.operation === "context.generate-rag" ? !getContextStart :
        step.operation === "data.save-prepared-dataset" ? !getDatasetResults :
        step.operation === "data.save-local-source" ? !finalize : step.operation === "data.prepare-local-dataset" ? !getDatasetStart :
          step.operation === "data.save-provider-source" && !finalizeProvider))
        return forbidden;
      const ordinaryBaseScopes = usesModel ? savesFile ? ragScopes : queryScopes : savesFile ? filePlanScopes : planScopes;
      const baseScopes = [...new Set([...ordinaryBaseScopes, ...(proposesImageGeneration ? ["model:read"] as const : []),
        ...(proposesImageImport ? ["artifact:read", "artifact:write"] as const : [])])];
      const reviewScopes = [...baseScopes, "model:read", "model:write"] as const;
      const trainingScopes = [...reviewScopes, "artifact:read"] as const;
      const sourceScopes = [...reviewScopes, "provider-credential:use", ...(preparesTraining ? ["artifact:read"] as const : [])] as const;
      const access = admit(request.target, request.operation, registration, isOpen,
        preparesModel ? sourceScopes : preparesTraining || preparesTrainingSave ? trainingScopes : preparesModelSave ? reviewScopes : baseScopes);
      if (!access) return forbidden;
      const { target, scope, authorizeOwned } = access;
      const workspaceAccess = workspaceActions ? admit(request.target, request.operation, registration, isOpen, workspaceActionScopes) : undefined;
      const modelReviewAccess = getModelSourcePreview || peekModelReferenceSave ? admit(request.target, request.operation, registration, isOpen, reviewScopes) : undefined;
      const trainingReviewAccess = getModelTrainingInputs ? admit(request.target, request.operation, registration, isOpen, trainingScopes) : undefined;
      const trainingCurrent = () => {
        try {
          const actual = readTrainingContext?.();
          return isHeadlessReadCurrent(registrationCurrent) && isHeadlessReadCurrent(isOpen) &&
            actual?.organizationId === scope.organizationId && actual.principalId === scope.principalId;
        } catch {return false;}
      };
      const current = () => imageSourcesCurrent() && (!usesImages() || trainingCurrent() && isHeadlessReadCurrent(imageHostCurrent)) &&
        access.current() && (!(preparesModel || preparesModelSave || readsModel) || registration.modelSourceRead === true) &&
        (!(preparesModel || readsModel || preparesModelSave) || (isModelHostCurrent === undefined && !preparesModelSave || isHeadlessReadCurrent(isModelHostCurrent))) && (!(preparesTraining || readsTraining || preparesTrainingSave || readsTrainingSave) || trainingCurrent()) &&
        (!(preparesTrainingSave || readsTrainingSave) || isHeadlessReadCurrent(trainingHostCurrent)) &&
        (!(allowAssetPlanChanges || allowAssetDraftChanges || allowAssetDraftTransitions || allowSystemDesignChanges || allowSystemBuilds || allowSystemTests || allowSystemReleases || allowSystemOperations) || trainingCurrent()) && imageSourcesCurrent();
      if (request.operation === "plan.submit" && request.proposal.requests.some(step => (step.operation === "systems.request-build" || step.operation === "systems.approve-release"))) {
        designReadAccess = admit(request.target, request.operation, registration, isOpen, [...planScopes, "artifact:read", "artifact:write",
          ...(request.proposal.requests.some(step => (step.operation === "systems.request-build" || step.operation === "systems.approve-release") && step.input.requiredScopes.includes("model:read"))
            ? ["model:read"] as const : [])]);
        if (!designReadAccess) return forbidden;
      }
      if (request.operation === "plan.submit" && request.proposal.requests.some(step => step.operation === "systems.invoke-lifecycle")) {
        const scopes = HEADLESS_SYSTEM_OPERATION_SCOPES.filter(scope => scope !== "model:read" || request.proposal.requests.some(step =>
          step.operation === "systems.invoke-lifecycle" && [...step.input.resources, ...(step.input.relatedRelease?.resources ?? [])].some(resource => resource.kind === "model-record")));
        designReadAccess = admit(request.target, request.operation, registration, isOpen, scopes);
        if (!designReadAccess) return forbidden;
      }
      const canUse = async () => current() && await access.authorizeCurrent() &&
        (!(proposesWorkspace || readsWorkspace) || await workspaceAccess?.authorizeCurrent() === true) &&
        (!designReadAccess || await designReadAccess.authorizeCurrent() === true) &&
        (!readsModel || await modelReviewAccess?.authorizeCurrent() === true) &&
        (!(readsTraining || readsTrainingSave) || await trainingReviewAccess?.authorizeCurrent() === true) && current();
      const { organizationId, principalId, registeredClientId } = scope;
      const action = request.operation === "plan.submit" ? "propose" : "read";
      try {
        if (!await canUse()) return forbidden;
        const assets = assetOwner(target, current, authorizeOwned);
        const drafts = assetDraftOwner(target, current, authorizeOwned);
        const transitions = assetTransitionOwner(target, current, authorizeOwned);
        const designs = systemDesignOwner(target, current, registration);
        const builds = systemBuildOwner(target, current, registration);
        const trainingPreparation = preparesTraining ? await prepareHeadlessModelTrainingReviews({target,
          requests: request.operation === "plan.submit" ? request.proposal.requests : [], getInputs: getModelTrainingInputs!,
          isCurrent: current, stillAllowed: canUse}) : undefined;
        if (trainingPreparation && !trainingPreparation.ok) return {ok: false,
          code: trainingPreparation.code === "headless.not-found" ? "headless.stale" : trainingPreparation.code} as const;
        const preparedTraining = trainingPreparation?.ok ? trainingPreparation : undefined;
        const originalTrainingBind = preparedTraining?.bind;
        const bindTraining: BindModelTrainingReviews | undefined = originalTrainingBind ? async (partition, actual, requests, owner) => {
          if (!owner || !current()) return;
          const bindings = await originalTrainingBind(partition, actual, requests);
          if (!bindings || !current()) return;
          const metadata = composeOwnedHeadlessTrainingMetadata(owner, rootDirectory, trainingPlacement, actual, current, trainingResourcePolicy);
          return await verifyHeadlessTrainingReviewInputs({...metadata, requests, bindings}) && current() ? bindings : undefined;
        } : undefined;
        const preparation = preparesModel ? await prepareHeadlessModelDownloadReviews({target,
          requests: request.operation === "plan.submit" ? request.proposal.requests : [], getSource: getModelSourcePreview!,
          isCurrent: current, stillAllowed: canUse}) : undefined;
        if (preparation && !preparation.ok) return preparation;
        const preparedModels = preparation?.ok ? preparation : undefined;
        const savePreparation = preparesModelSave ? await prepareHeadlessModelReferenceSaveReviews({documents: platform, target,
          requests: request.operation === "plan.submit" ? request.proposal.requests : [], isCurrent: current, stillAllowed: canUse,
          peekOwner: peekModelReferenceSave!}) : undefined;
        if (savePreparation && !savePreparation.ok) return savePreparation;
        const preparedSaves = savePreparation?.ok ? savePreparation : undefined;
        const trainedSavePreparation = preparesTrainingSave ? await prepareHeadlessModelTrainingSaveReviews({target,
          requests: request.operation === "plan.submit" ? request.proposal.requests : [], isCurrent: current, stillAllowed: canUse,
          reviewOriginalTask: selected => reviewTrainingSaveCandidate!(target, selected, current)}) : undefined;
        if (trainedSavePreparation && !trainedSavePreparation.ok) return trainedSavePreparation;
        const preparedTrainedSaves = trainedSavePreparation?.ok ? trainedSavePreparation : request.operation === "plan.status" && reviewTrainingSaveCandidate
          ? await prepareStoredHeadlessModelTrainingSaveReviews({documents: platform, target, isCurrent: current,
            authorizeOwned: async owner => trainingCurrent() && await trainingReviewAccess?.authorizeOwned(owner) === true && current(),
            reviewOriginalTask: reviewTrainingSaveCandidate}) : undefined;
        const reviews = createStructuredHeadlessPlanReviewRepository(platform, async (owner, actual, requested) => {
          const stored = actual.scope;
          if (!(requested === action && actual.hostIncarnationId === hostIncarnationId && actual.fingerprint === target.fingerprint &&
            stored.organizationId === scope.organizationId && stored.principalId === scope.principalId &&
            stored.workspaceId === scope.workspaceId && stored.registeredClientId === scope.registeredClientId &&
            await authorizeOwned(owner))) return false;
          if (requested === "read") {
            const partition = owner.forOrganization(organizationId);
            if (workspaceActions && await hasStructuredHeadlessWorkspaceActionReview(partition, target)) {
              readsWorkspace = true;
              return current() && await workspaceAccess?.authorizeOwned(owner) === true && current();
            }
            const modelPermissions = await readStructuredHeadlessPlanModelPermission(partition, target, allowAssetDraftChanges, allowAssetDraftTransitions, allowSystemDesignChanges, allowSystemBuilds, allowSystemTests, allowSystemReleases, allowSystemOperations,
              imageGenerationReview?.source, imageImportReview?.source);
            const savePermissions = !modelPermissions && allowTrainingSave
              ? await readStructuredHeadlessTrainingSavePlanPermission(partition, target, async () => current()) : undefined;
            const trainingPermissions = !modelPermissions && (!savePermissions || savePermissions.requiresTrainingInputs) && getModelTrainingInputs
              ? await readStructuredHeadlessTrainingPlanPermission(partition, target, async () => current()) : undefined;
            const permissions = modelPermissions ?? savePermissions ?? trainingPermissions;
            if (!permissions) return false;
            readsImageGeneration = "requiresImageGeneration" in permissions && permissions.requiresImageGeneration === true;
            readsImageImport = "requiresImageImport" in permissions && permissions.requiresImageImport === true;
            if (!current()) return false;
            const designScopes: SecurityScope[] = [
              ...((readsImageGeneration || readsImageImport) && permissions.requiresModelRead ? ["model:read"] as const : []),
              ...(readsImageGeneration && "requiresContextModelRead" in permissions && permissions.requiresContextModelRead === true ? ["artifact:read"] as const : []),
              ...(readsImageImport ? ["artifact:write"] as const : []),
              ...("requiresSystemOperation" in permissions && permissions.requiresSystemOperation === true ? HEADLESS_SYSTEM_OPERATION_SCOPES.filter(scope => scope !== "model:read" || permissions.requiresModelRead) : []),
              ...("requiresSystemDesignModelRead" in permissions && permissions.requiresSystemDesignModelRead === true ? ["model:read" as const] : []),
              ...("requiresArtifactRead" in permissions && permissions.requiresArtifactRead === true ? ["artifact:read" as const] : []),
              ...(("requiresSystemBuild" in permissions && permissions.requiresSystemBuild === true || "requiresSystemTest" in permissions && permissions.requiresSystemTest === true || "requiresSystemRelease" in permissions && permissions.requiresSystemRelease === true) ? ["artifact:write" as const,
                ...(permissions.requiresModelRead ? ["model:read"] as const : [])] : []),
            ];
            if (designScopes.length) {
              designReadAccess = admitWorkspace(request.target, request.operation, registration, current, [...planScopes, ...designScopes]);
              if (!designReadAccess || await designReadAccess.authorizeOwned(owner) !== true || !current()) return false;
            }
            if (savePermissions) {
              readsTrainingSave = true; if (savePermissions.requiresModelSourceRead) readsModel = true;
              if (!preparedTrainedSaves || !current() || await trainingReviewAccess?.authorizeOwned(owner) !== true) return false;
              const stored = await readStructuredHeadlessTrainingSavePlanReview(partition, target, async () => current());
              if (!stored) return false;
              for (const selected of stored.requests) if (selected.operation === "models.save-training" &&
                !await preparedTrainedSaves.validate(partition, selected)) return false;
            }
            if (trainingPermissions) {
              readsTraining = true; if (trainingPermissions.requiresModelSourceRead) readsModel = true;
              if (!trainingCurrent() || await trainingReviewAccess?.authorizeOwned(owner) !== true) return false;
              const metadata = composeOwnedHeadlessTrainingMetadata(owner, rootDirectory, trainingPlacement, target, current, trainingResourcePolicy);
              if (!await verifyStoredHeadlessTrainingReviewInputs(metadata)) return false;
            } else if (!savePermissions && permissions.requiresModelWrite) readsModel = true;
          }
          return current() && (!proposesWorkspace || await workspaceAccess?.authorizeOwned(owner) === true) &&
            (!readsModel || await modelReviewAccess?.authorizeOwned(owner) === true) &&
            (!(readsTraining || readsTrainingSave) || await trainingReviewAccess?.authorizeOwned(owner) === true) && current();
        }, Date.now, async documents => request.operation === "plan.submit" &&
          validateHeadlessPlanSavedSources(documents, scope.workspaceId, request.proposal.requests.filter(step =>
            !(workspaceActions && step.operation === "workspaces.apply-action") && !(imageGenerationReview && step.operation === "models.generate-image") && !(imageImportReview && step.operation === "models.import-images") && !(assets && step.operation === "assets.change-plan") && !(drafts && step.operation === "assets.change-draft") && !(transitions && step.operation === "assets.transition-draft") && !(designs && step.operation === "systems.apply-edits") && !(builds && (step.operation === "systems.request-build" || step.operation === "systems.approve-release")) && !(allowSystemTests && step.operation === "systems.test-build") && !(allowSystemReleases && step.operation === "systems.approve-release") && !(allowSystemOperations && step.operation === "systems.invoke-lifecycle")), current, async step => {
            if (!finalize || !current()) return false;
            const { idempotencyKey: _key, ...selected } = step.input;
            const observed = await readStructuredHeadlessLocalFileSelection(documents, {
              organizationId, principalId, registeredClientId, target:selected,
            });
            if (!observed || !current()) return false;
            return observed.ok ? true : observed.code === "headless.stale" ? "stale" : false;
          }, async step => {
            if (!finalizeProvider || !current()) return false;
            const { idempotencyKey: _key, ...selected } = step.input;
            const observed = await readStructuredHeadlessProviderFileSelection(documents, {
              organizationId, principalId, registeredClientId, target: selected,
            });
            if (!observed || !current()) return false;
            return observed.ok ? true : observed.code === "headless.stale" ? "stale" : false;
          }, async selected => {
            if (!getDatasetStart) return false;
            const compiled = await compileHeadlessDatasetPlanInputs(rootDirectory, documents, selected, scope, async () => current());
            return compiled.ok ? true : compiled.code === "headless.stale" ? "stale" : false;
          }, async selected => {
            if (!getDatasetResults) return false;
            const compiled = await compileHeadlessDatasetResultInputs(documents, selected, scope, getDatasetResults, async () => current());
            return compiled?.review.saveAvailable === true;
          }, async selected => {
            if (!getContextStart) return false;
            const compiled = await compileHeadlessContextPlanInputs(rootDirectory, documents, selected, scope, async () => current());
            return compiled.ok && compiled.operation === "context.preview-generation" ? true :
              !compiled.ok && compiled.code === "headless.stale" ? "stale" : false;
          }, async selected => {
            const processor = peekContextResults?.(); if (!processor) return false;
            const compiled = await compileHeadlessContextResultInputs(documents, scope, hostIncarnationId,
              selected.input.taskId, selected.input.reportFingerprint, processor, async () => current());
            return compiled?.prepared.name === selected.input.name;
          }, async selected => Boolean(getContextQueryOwner && await compileHeadlessContextQueryInputs(documents, rootDirectory,
            selected, scope, async () => current())), preparedModels?.validate,
            preparedSaves ? selected => preparedSaves.validate(documents, selected) : undefined, preparedTraining?.validate,
            preparedTrainedSaves ? selected => preparedTrainedSaves.validate(documents, selected) : undefined), Boolean(finalize), Boolean(finalizeProvider), Boolean(getDatasetStart), Boolean(getDatasetResults), Boolean(getContextStart), Boolean(getContextStart),
          getContextStart ? (partition, requests) => compileHeadlessContextModelBindings(rootDirectory, partition, requests, scope, async () => current()) : undefined,
          Boolean(peekContextResults), Boolean(getContextQueryOwner), preparedModels?.bind, Boolean(getModelSourcePreview), Boolean(peekModelReferenceSave),
          {bind: bindTraining, allowStored: Boolean(getModelTrainingInputs)}, {allowNew: allowTrainingSave, allowStored: allowTrainingSave},
          assets ? {allowNew: true, allowStored: true, validate: createOwnedAssetPlanReviewValidation(assets, current)} : undefined,
          drafts ? {allowNew: true, allowStored: true, validate: createOwnedAssetDraftReviewValidation(drafts, current)} : undefined,
          transitions ? {allowNew: true, allowStored: true, validate: createOwnedAssetDraftTransitionReviewValidation(transitions, current)} : undefined,
          designs ? {allowNew: true, allowStored: true, validate: createOwnedSystemDesignReviewValidation(designs.changes, current)} : undefined,
          builds ? {allowNew: true, allowStored: true, validate: createOwnedSystemBuildReviewValidation(builds.plans, current)} : undefined,
          allowSystemTests ? {allowNew: true, allowStored: true, validate: testValidation(current)} : undefined,
          allowSystemReleases ? {allowNew: true, allowStored: true, validate: releaseValidation(current)} : undefined,
          allowSystemOperations ? {allowNew: true, allowStored: true, validate: operationValidation(current)} : undefined,
          imageGenerationReview?.source, imageImportReview?.source, workspaceActions?.makeReview(current));
        const outcome = request.operation === "plan.submit"
          ? await reviews.propose({ target, isCurrent: () => current() && (preparedSaves?.isCurrent() ?? true) && (preparedTrainedSaves?.isCurrent() ?? true), proposal: {
              ...request.proposal.scope,
              steps: request.proposal.preview.steps.map(({ operation, input }) => ({ operation, ...input })),
            } })
          : await reviews.read({ target, isCurrent: current });
        if (!await canUse()) return forbidden;
        return projectHeadlessPlanReview(outcome, target.fingerprint);
      } catch { return current() ? unavailable : forbidden; }
    },

    async runStep(incoming: HeadlessPlanStepRequest, registration: ManagedPlanReviewRegistration, isOpen: () => boolean): Promise<{
      result: HeadlessPlanStepResult;
      publishIfCurrent?: (publish: () => boolean) => Promise<boolean>;
      workspaceActionMayHaveCommitted?: true;
    }> {
      let captured = incoming;
      if (strictPlans) {try {
        captured = copyHeadlessTrainingPlanInput(incoming); registration = captureTrainingRegistration(registration);
        const originalOpen = isOpen; isOpen = () => isHeadlessReadCurrent(originalOpen);
      } catch {return {result: forbidden};}}
      if (captured.input.workspaceAction === true) {
        if (!workspaceActions || captured.transient !== undefined) return {result: forbidden};
        const access = admit(captured.input, captured.operation, registration, isOpen, workspaceActionScopes);
        if (!access) return {result: forbidden};
        return await workspaceActions.run(captured, access.target, access.current, access.authorizeCurrent) ?? {result: forbidden};
      }
      const question = captured.transient?.contextQuery;
      const request = trainingTasks ? captured : {version: captured.version, operation: captured.operation, input: {...captured.input}};
      const access = admit(request.input, request.operation, registration, isOpen);
      if (!access || (!systems && !allowAssetPlanChanges && !allowAssetDraftChanges && !allowAssetDraftTransitions && !allowSystemDesignChanges && !allowSystemBuilds && !allowSystemTests && !allowSystemReleases && !allowSystemOperations) || !platform.publishWithStableReads) return { result: forbidden };
      const { target, scope, authorizeOwned } = access;
      let isModelStep = false;
      let isTrainingStep = false;
      const current = () => access.current() && (!isModelStep || isHeadlessReadCurrent(isTrainingStep ? trainingHostCurrent : isModelHostCurrent));
      const { fingerprint, approvalRevision, step } = request.input;
      const fileAccess = finalize || finalizeProvider || getDatasetStart || getDatasetResults || getContextStart || peekContextResults
        ? admitWorkspace(request.input, request.operation, registration, isOpen, filePlanScopes) : undefined;
      const queryAccess = getContextQueryOwner ? admitWorkspace(request.input, request.operation, registration, isOpen, queryScopes) : undefined;
      const modelAccess = getContextStart ? admitWorkspace(request.input, request.operation, registration, isOpen, ragScopes) : undefined;
      const downloadAccess = getModelDownloadStart || peekModelReferenceSave ? admitWorkspace(request.input, request.operation, registration, isOpen,
        [...planScopes, "model:read", "model:write"]) : undefined;
      const trainingAccess = trainingTasks ? admitWorkspace(request.input, request.operation, registration, isOpen, HEADLESS_TRAINING_REVIEW_SCOPES) : undefined;
      try {
        if (!await access.authorizeCurrent()) return { result: forbidden };
        const assets = assetOwner(target, current, authorizeOwned);
        const drafts = assetDraftOwner(target, current, authorizeOwned);
        const transitions = assetTransitionOwner(target, current, authorizeOwned);
        const designs = systemDesignOwner(target, current, registration);
        const builds = systemBuildOwner(target, current, registration);
        if (allowSystemReleases && releaseArtifacts && systemReleaseConfiguration && question === undefined) {
          const publicationPolicy: import("../../shared/composition/headlessSystemReleasePlans").HeadlessSystemReleasePlanPolicy =
            async (owner, _request, selectedScope, scopes) => current() && await testBusinessPolicy(owner, selectedScope, "systems.prepare-release", scopes) && current();
          const releases = composeOwnedHeadlessSystemReleases({authorize: publicationPolicy, getPreparation: systemReleaseConfiguration.getPreparation, artifactsForOwner: releaseArtifacts});
          const released = await prepareStructuredHeadlessPlanStepWithSystemReleases(platform, {target, approvalRevision, step, isCurrent: current},
            async (owner, selectedScope, selected) => selected?.operation === "systems.approve-release" ?
              publicationPolicy(owner, selected, selectedScope, selected.input.requiredScopes) :
              current() && await authorizeOwned(owner) && current(), releases, Date.now, "stable-reads");
          if (released) return runPreparedHeadlessSystemRelease({prepared: released, request,
            canUse: async owner => owner ? current() && await authorizeOwned(owner) &&
              await publicationPolicy(owner, released.request, scope, released.request.input.requiredScopes) && current() : access.authorizeCurrent()});
        }
        if (testSteps && question === undefined) {
          const tested = await testSteps.run(request, {target, approvalRevision, step}, current,
            async owner => owner ? current() && await testBusinessPolicy(owner, scope, "systems.test-build") && current() : access.authorizeCurrent());
          if ("result" in tested) return tested;
        }
        if (builds && buildSteps && question === undefined) {
          const built = await buildSteps.run(request, {target: target, approvalRevision, step}, builds.authorize,
            builds.plans.prepare, current, access.authorizeCurrent);
          if ("result" in built) return built;
        }
        let selectedDesign: HeadlessSystemDesignPlanRequest | undefined;
        const prepare = allowSystemTests ? prepareStructuredHeadlessPlanStepWithSystemTests : builds ? prepareStructuredHeadlessPlanStepWithSystemBuilds : designs ? prepareStructuredHeadlessPlanStepWithSystemDesigns : transitions ? prepareStructuredHeadlessPlanStepWithAssetDraftTransitions : drafts ? prepareStructuredHeadlessPlanStepWithAssetDrafts : assets ? prepareStructuredHeadlessPlanStepWithAssetPlans : allowTrainingSave ? prepareStructuredHeadlessPlanStepWithTrainingSave : trainingTasks ? prepareStructuredHeadlessPlanStepWithTraining
          : getModelDownloadStart || peekModelReferenceSave ? prepareStructuredHeadlessPlanStepWithModels : prepareStructuredHeadlessPlanStep;
        const prepared = await prepare(platform, {
          target, approvalRevision, step, isCurrent: current,
        }, async (owner, _scope, operation) => {
          if (operation?.operation === "systems.apply-edits") {
            selectedDesign = operation;
            return Boolean(designs && await designs.policy(owner, operation, _scope) === true && current());
          }
          if (operation?.operation === "models.download" || operation?.operation === "models.save-download") {isModelStep = true; return current() && await downloadAccess?.authorizeOwned(owner) === true && current();}
          if (operation?.operation === "models.train" || operation?.operation === "models.save-training") {isModelStep = true; isTrainingStep = true; return current() && await trainingAccess?.authorizeOwned(owner) === true && current();}
          return operation?.operation === "context.query" ? Boolean(await queryAccess?.authorizeOwned(owner)) : operation?.operation === "context.generate-rag" ? Boolean(await modelAccess?.authorizeOwned(owner)) :
          operation?.operation === "data.save-local-source" || operation?.operation === "data.save-provider-source" ||
          operation?.operation === "data.prepare-local-dataset" || operation?.operation === "data.save-prepared-dataset" || operation?.operation === "context.generate-pack" || operation?.operation === "context.save-result"
          ? Boolean(await fileAccess?.authorizeOwned(owner)) : authorizeOwned(owner);
        },
        Date.now, "stable-reads", Boolean(finalize && fileAccess), finalizeProvider && fileAccess
          ? (owner, ...input) => composeIngestionAcquisitionRepository(rootDirectory, owner).saveTaskWithProviderArtifact!(...input)
          : undefined, getDatasetStart && fileAccess ? async (owner, selected) => {
            const compiled = await compileHeadlessDatasetPlanInputs(rootDirectory, owner.forOrganization(scope.organizationId), selected,
              scope, async () => current() && await fileAccess.authorizeOwned(owner));
            return compiled.ok ? compiled.prepared : undefined;
          } : undefined, getDatasetResults && fileAccess ? async (owner, selected) =>
            compileHeadlessDatasetResultInputs(owner.forOrganization(scope.organizationId), selected, scope,
              getDatasetResults, async () => current()) : undefined,
          getContextStart && fileAccess ? async (owner, selected) => {
            const contextAccess = selected.operation === "context.generate-rag" ? modelAccess : fileAccess;
            if (!contextAccess) return;
            const compiled = await compileHeadlessContextPlanInputs(rootDirectory, owner.forOrganization(scope.organizationId), selected,
              scope, async () => current() && await contextAccess.authorizeOwned(owner));
            return compiled.ok && compiled.operation === "context.preview-generation" ? compiled.prepared : undefined;
          } : undefined, peekContextResults || peekModelReferenceSave ? rootDirectory : undefined, getContextQueryOwner && queryAccess ? async (owner, selected) =>
            compileHeadlessContextQueryInputs(owner.forOrganization(scope.organizationId), rootDirectory, selected, scope,
              async () => current() && await queryAccess.authorizeOwned(owner)) : undefined, Boolean(getModelDownloadStart), Boolean(peekModelReferenceSave),
          trainingTasks ? (owner, selected, taskScope) => compileHeadlessTrainingStepMetadata({owner, rootDirectory, placement, resourcePolicy: trainingResourcePolicy,
            target: {...target, scope: taskScope}, request: selected, isCurrent: current}) : undefined, allowTrainingSave, assets, drafts, transitions, designs?.changes, builds?.plans, undefined, allowSystemTests ? ORIGINAL_SYSTEM_TEST_PLAN_STEPS : undefined);
        if (!prepared && allowSystemOperations && operationNativeConfiguration && systemOperationConfiguration && question === undefined) {
          if (!current() || !await access.authorizeCurrent()) return {result: forbidden};
          const matches = (actual: HeadlessPlanReviewTarget) => actual.hostIncarnationId === hostIncarnationId &&
            actual.fingerprint === target.fingerprint && actual.scope.organizationId === scope.organizationId &&
            actual.scope.principalId === scope.principalId && actual.scope.registeredClientId === scope.registeredClientId &&
            actual.scope.workspaceId === scope.workspaceId;
          const policy: import("../../shared/composition/headlessSystemOperationPlans").HeadlessSystemOperationPlanPolicy =
            async (owner, selected, actual, scopes) => current() && actual.organizationId === scope.organizationId &&
              actual.principalId === scope.principalId && actual.registeredClientId === scope.registeredClientId &&
              actual.workspaceId === scope.workspaceId && selected.input.hostIncarnationId === hostIncarnationId &&
              selected.input.workspaceId === scope.workspaceId && await authorizeOwned(owner) &&
              await testBusinessPolicy(owner, actual, "systems.prepare-operation", scopes) && current();
          const validation = createOwnedSystemOperationReviewValidation(policy, systemOperationConfiguration.getPreparation, current);
          const authorize = async (owner: StructuredDocumentStore, actual: HeadlessPlanReviewTarget, selected?: HeadlessSystemOperationDraft) =>
            matches(actual) && current() && await authorizeOwned(owner) && (selected ?
              await policy(owner, selected, actual.scope, projectHeadlessSystemOperationPlanStep(selected).requiredScopes) :
              await testBusinessPolicy(owner, actual.scope, "plan.run-step")) && current();
          return operationSteps.run(request, {target, approvalRevision, step}, {documents: platform, authorize,
            async prepare(owner, effect, stillCurrent) {
              return matches(effect.target) && stillCurrent() &&
                await validation(owner.forOrganization(scope.organizationId), effect.target, [effect.request], owner) === true && stillCurrent() ?
                headlessPreparedSystemOperationForPlan(effect.request) : undefined;
            }, execution: composeOwnedHeadlessSystemOperationExecution({rootDirectory, ...operationNativeConfiguration, policy}, current),
            publication: "stable-reads", async canDisclose(owner, effect) {
              return matches(effect.target) && current() && await authorizeOwned(owner) &&
                await policy(owner, effect.request, effect.target.scope, projectHeadlessSystemOperationPlanStep(effect.request).requiredScopes) && current();
            }}, current);
        }
        if (!prepared || !prepared.isCurrent() || question !== undefined && prepared.kind !== "context-query") return { result: forbidden };
        if (prepared.kind === "asset-transition") return runPreparedHeadlessAssetDraftTransition({prepared, request,
          canUse: async () => current() && await access.authorizeCurrent() && current()});
        if (prepared.kind === "asset-draft") return runPreparedHeadlessAssetDraftChange({prepared, request,
          canUse: async () => current() && await access.authorizeCurrent() && current()});
        if (prepared.kind === "asset-plan") return runPreparedHeadlessAssetPlanChange({prepared, request,
          canUse: async () => current() && await access.authorizeCurrent() && current()});
        if (prepared.kind === "model-training-save") {
          if (!allowTrainingSave || !trainingTasks || !trainingAccess) return {result: forbidden};
          return runPreparedHeadlessTrainedModelSave({documents: platform, rootDirectory, prepared, request,
            canUse: async () => current() && await trainingAccess.authorizeCurrent() && current(), bindOriginalTask: (effect, control) => trainingTasks.bindSave(
              trainingSaveQuery(effect.target, effect.taskId, current),
              {saveId: effect.key, candidateDigest: effect.candidateDigest, name: effect.name}, control)});
        }
        if (prepared.kind === "model-training") {
          if (!trainingTasks || !trainingAccess || !getModelTrainingStart || !getModelTrainingReaders || !trainingHostCurrent) return {result: forbidden};
          const run: OriginalTrainingRunOptions = {prepared, request, context: scope,
            canUse: async () => current() && await trainingAccess.authorizeCurrent() && current(),
            isHostCurrent: trainingHostCurrent, resolveStart: () => getModelTrainingStart(scope), getReaders: getModelTrainingReaders,
            stillBusinessAllowed: composeOwnedHeadlessTrainingBusinessPolicy({documents: platform, rootDirectory, placement, target,
              isHostCurrent: trainingHostCurrent})};
          if (!retainTrainingInvocation) return trainingTasks.runPrepared(run);
          const invocation = trainingTasks.prepareInvocation(run);
          if (!invocation || !retainTrainingInvocation(invocation)) return {result: unconfirmed};
          return invocation.invoke();
        }
        if (prepared.kind === "model-reference") {
          if (!downloadAccess || !peekModelReferenceSave) return {result: forbidden};
          return runPreparedHeadlessModelReferenceSave({documents: platform, rootDirectory, prepared, request,
            canUse: async () => current() && await downloadAccess.authorizeCurrent() && current(), peekOwner: peekModelReferenceSave});
        }
        if (prepared.kind === "model-download") {
          if (!downloadAccess || !getModelDownloadStart || typeof isModelHostCurrent !== "function" ||
              retainTrainingInvocation && !getOriginalModelDownloadStart) return {result: forbidden};
          return runPreparedHeadlessModelDownload({prepared, request, context: scope,
            ...(retainTrainingInvocation ? {originalInvocation: {resolveStart: getOriginalModelDownloadStart!, retain: retainTrainingInvocation}} : {}),
            canUse: async () => current() && await downloadAccess.authorizeCurrent() && current(),
            isHostCurrent: isModelHostCurrent, resolveStart: getModelDownloadStart,
            stillBusinessAllowed: composeOwnedHeadlessModelDownloadPolicy({documents: platform, rootDirectory, placement,
              context: scope, isHostCurrent: isModelHostCurrent})});
        }
        if (prepared.kind === "context-query") {
          if (retainTrainingInvocation && !getOriginalContextQueryStart) return {result: forbidden};
          if (!queryAccess || !getContextQueryOwner) return {result: forbidden};
          // The retained Browser's existing reconciler fences host shutdown. No old request or token becomes job authority.
          return runPreparedHeadlessContextQuery({prepared, request, question, context: scope,
            ...(retainTrainingInvocation ? {originalInvocation: {resolveStart: getOriginalContextQueryStart!, retain: retainTrainingInvocation}} : {}),
            canUse: queryAccess.authorizeCurrent, resolveOwner: getContextQueryOwner, isHostCurrent: () => true,
            ownedPolicy: compiled => composeOwnedHeadlessContextQueryPolicy({documents: platform, rootDirectory,
              placement, context: scope, request: prepared.request, compiled, isCurrent: () => true})});
        }
        if (prepared.kind === "context-result") {
          if (!fileAccess || !peekContextResults) return {result: forbidden};
          return runPreparedHeadlessContextResult({documents: platform, rootDirectory, prepared, request, context: scope,
            canUse: fileAccess.authorizeCurrent, peekOwner: peekContextResults});
        }
        if (prepared.kind === "context-pack") {
          const contextAccess = prepared.request.operation === "context.generate-rag" ? modelAccess : fileAccess;
          if (!contextAccess || !getContextStart || retainTrainingInvocation && !getOriginalContextStart) return {result: forbidden};
          return await runPreparedHeadlessContextPack({prepared, request, context: scope,
            ...(retainTrainingInvocation ? {originalInvocation: {resolveStart: getOriginalContextStart!, retain: retainTrainingInvocation}} : {}),
            canUse: contextAccess.authorizeCurrent, resolveStart: getContextStart});
        }
        if (prepared.kind === "local-file") {
          if (!fileAccess || !finalize) return { result: forbidden };
          const { organizationId, principalId, workspaceId } = scope;
          return await runPreparedHeadlessLocalFile({ prepared, request, context:{ organizationId, principalId, workspaceId },
            canUse: fileAccess.authorizeCurrent, resolveFinalize: async () => finalize });
        }
        if (prepared.kind === "provider-file") {
          if (!fileAccess || !finalizeProvider) return { result: forbidden };
          const { organizationId, principalId, workspaceId } = scope;
          return await runPreparedHeadlessProviderFile({ prepared, request, context: { organizationId, principalId, workspaceId },
            canUse: fileAccess.authorizeCurrent, resolveFinalize: async () => finalizeProvider });
        }
        if (prepared.kind === "local-dataset") {
          if (retainTrainingInvocation && (!getOriginalDatasetStart || !datasetHostCurrent)) return {result: forbidden};
          if (!fileAccess || !getDatasetStart) return {result: forbidden};
          return await runPreparedHeadlessLocalDataset({prepared, request, context: scope,
          ...(retainTrainingInvocation ? {originalInvocation: {resolveStart: getOriginalDatasetStart!, retain: retainTrainingInvocation},
            isHostCurrent: datasetHostCurrent!, ownedPolicy: compiled => composeOwnedHeadlessDatasetPolicy({documents: platform, rootDirectory,
              placement: placement, context: scope, request: prepared.request, compiled, isHostCurrent: datasetHostCurrent!})} : {}),
            canUse: fileAccess.authorizeCurrent, resolveStart: getDatasetStart});
        }
        if (prepared.kind === "dataset-result") {
          if (!fileAccess || !getDatasetResults) return {result: forbidden};
          return await runPreparedHeadlessDatasetResult({prepared, request, context: scope,
            canUse: fileAccess.authorizeCurrent, getProcessor: getDatasetResults});
        }
        const active = (workspace: WorkspaceId, operation: string) =>
          workspace === scope.workspaceId && operation === prepared.request.operation && prepared.isCurrent();
        if (!systems && prepared.request.operation !== "systems.apply-edits") return {result: forbidden};
        if (prepared.request.operation === "systems.apply-edits" && (!designs || !selectedDesign || !systemDesignConfiguration)) return {result: forbidden};
        const service = prepared.request.operation === "systems.apply-edits" ? composeHeadlessSystemDesignAuthoring({
          documents: platform.forOrganization(scope.organizationId),
          definitionDocuments: systemDesignConfiguration!.definitionScope === "platform" ? platform : platform.forOrganization(scope.organizationId),
          rootDirectory, operations: prepared.operations,
          workspaceAccess: {async authorize(workspace) {
            if (workspace !== scope.workspaceId || !prepared.isCurrent() || !await access.authorizeCurrent() ||
                await designs!.policy(platform, selectedDesign!, scope) !== true) throw new Error("The approved System design is unavailable.");
          }}, async authorizeResource(workspace, resource) {
            if (workspace !== scope.workspaceId || !prepared.isCurrent() ||
                await designs!.policy(platform, selectedDesign!, scope, resource) !== true) throw new Error("The approved System resource is unavailable.");
          },
        }) : systems!.composeHeadlessAuthoring({
          digest: value => createHash("sha256").update(value, "utf8").digest("hex"),
          operations: prepared.operations,
          access: { async authorize(workspace, operation, permission) {
            if (permission !== "asset:write" || !active(workspace, operation) ||
                !await access.authorizeCurrent() || !prepared.isCurrent())
              throw new Error("The approved plan step is unavailable.");
          } },
        });
        const outcome = await service.execute(prepared.request, hostIncarnationId, {
          ...scope, isCurrent: active, canUse: async (workspace, operation) => active(workspace, operation),
        });
        if (!prepared.isCurrent()) return { result: forbidden };
        if (!outcome.ok) return { result: readHeadlessPlanStepResult({ ok: false, code: outcome.error.code }, request.input) };
        if (outcome.value.kind !== "committed" && outcome.value.kind !== "replayed") return { result: unconfirmed };
        return {
          result: readHeadlessPlanStepResult({ ok: true, value: { ...outcome.value, fingerprint, approvalRevision,
            step, expiresAt: prepared.expiresAt } }, request.input),
          publishIfCurrent: prepared.publishIfCurrent,
        };
      } catch { return { result: current() ? unconfirmed : forbidden }; }
    },
  };
  function controlTraining(incoming: unknown, originalRegistration: ManagedPlanReviewRegistration,
    isOpen: () => boolean, action: "review"): Promise<OriginalTrainingCompletionQueryResult>;
  function controlTraining(incoming: unknown, originalRegistration: ManagedPlanReviewRegistration,
    isOpen: () => boolean, action: "review-candidate"): Promise<OriginalTrainingCandidateQueryResult>;
  function controlTraining(incoming: unknown, originalRegistration: ManagedPlanReviewRegistration,
    isOpen: () => boolean, action: "read" | "cancel"): Promise<HeadlessTrainingTaskResult>;
  function controlTraining(incoming: unknown, originalRegistration: ManagedPlanReviewRegistration,
    isOpen: () => boolean, action: "read-completion"): Promise<HeadlessTrainingCompletionResult>;
  async function controlTraining(incoming: unknown, originalRegistration: ManagedPlanReviewRegistration,
    isOpen: () => boolean, action: "read" | "cancel" | "review" | "read-completion" | "review-candidate"): Promise<HeadlessTrainingTaskResult | OriginalTrainingCompletionQueryResult | OriginalTrainingCandidateQueryResult | HeadlessTrainingCompletionResult> {
    let effectPossible = false;
    try {
      if (!trainingTasks || !trainingHostCurrent) return forbidden;
      const parsed = action === "read-completion"
        ? readHeadlessTrainingCompletionRequest(copyHeadlessTrainingPlanInput(incoming), hostIncarnationId)
        : readHeadlessTrainingTaskRequest(copyHeadlessTrainingPlanInput(incoming), hostIncarnationId);
      if (!parsed.ok) return parsed;
      if (parsed.request.operation !== (action === "cancel" ? "models.cancel-training" : action === "read-completion" ? "models.review-training" : "models.training-task")) return forbidden;
      const registration = captureTrainingRegistration(originalRegistration);
      const current = () => isHeadlessReadCurrent(isOpen) && isHeadlessReadCurrent(trainingHostCurrent);
      const access = admitWorkspace(parsed.request.input, parsed.request.operation, registration, current, HEADLESS_TRAINING_REVIEW_SCOPES);
      if (!access || !await access.authorizeCurrent()) return forbidden;
      const {scope} = access;
      const query = {documents: platform, hostIncarnationId, scope, request: parsed.request, isCurrent: access.current,
        authorize: async (owner: StructuredDocumentStore) => access.current() &&
          await authorizeOwnedHeadlessTrainingWorkspace(owner, rootDirectory, placement, scope, access.current) && access.current()};
      effectPossible = action === "cancel";
      const observed = await (action === "review-candidate" ? trainingTasks.reviewCandidate(query) : action === "read-completion" ? trainingTasks.readCompletion(query) : action === "review" ? trainingTasks.reviewCompletion(query) : action === "read" ? trainingTasks.read(query) : trainingTasks.cancel(query));
      const result = action === "cancel" && parsed.request.operation === "models.cancel-training"
        ? readHeadlessTrainingCancellationResult(copyHeadlessTrainingPlanInput(observed), parsed.request.input)
        : action === "read" && parsed.request.operation === "models.training-task"
        ? readHeadlessTrainingTaskReadResult(copyHeadlessTrainingPlanInput(observed), parsed.request.input)
        : action === "read-completion" && parsed.request.operation === "models.review-training"
        ? readHeadlessTrainingCompletionResult(copyHeadlessTrainingPlanInput(observed), parsed.request.input) : observed;
      if (!access.current() || !await access.authorizeCurrent() || !access.current()) return effectPossible ? unconfirmed : forbidden;
      return result;
    } catch {return effectPossible ? unconfirmed : unavailable;}
  }

  async function readOriginalTraining(incoming: Parameters<OwnedHeadlessTrainingCompletionReader>[0], completion: boolean): Promise<unknown> {
    try {
      if (!trainingTasks || !trainingHostCurrent || !readTrainingContext) return unavailable;
      const originalCurrent = captureHeadlessTrainingMethod<() => boolean>(incoming, "isCurrent");
      if (!originalCurrent) return forbidden;
      const original = readStrictPassiveRecord(incoming, ["scope", "selection", "isCurrent", "mode"]);
      const scope = Object.freeze(copyHeadlessTrainingPlanInput(original.scope)) as Parameters<OwnedHeadlessTrainingTaskReader>[0]["scope"];
      const fields = readStrictPassiveRecord(scope, ["organizationId", "principalId", "workspaceId", "registeredClientId"]);
      if (Object.keys(fields).length !== 4 || !isDesktopHeadlessClientId(scope.registeredClientId)) return forbidden;
      let live = true;
      const current = () => {
        try {
          const active = readTrainingContext();
          return live = live && isHeadlessReadCurrent(originalCurrent) && isHeadlessReadCurrent(trainingHostCurrent) &&
            active?.organizationId === scope.organizationId && active.principalId === scope.principalId;
        } catch {return live = false;}
      };
      if (!current()) return forbidden;
      const request = {version: "aisb-headless-v1", operation: completion ? "models.review-training" : "models.training-task",
        input: {hostIncarnationId, workspaceId: scope.workspaceId, selection: copyHeadlessTrainingPlanInput(original.selection),
          ...(completion && original.mode !== undefined ? {mode: original.mode} : {})}};
      const query = {documents: platform, hostIncarnationId, scope, request, isCurrent: current,
        authorize: async (owner: StructuredDocumentStore) => current() && await authorizeOwnedHeadlessTrainingWorkspace(owner, rootDirectory,
          placement, scope, current) && current()};
      return completion ? await trainingTasks.readCompletion(query) : await trainingTasks.read(query);
    } catch {return unavailable;}
  }

  return Object.assign(composeOriginalManagedPlanMetadataLifetime(retainTrainingInvocation, handlers.execute), {
    reviewTrainingSaveCandidate,
    readOwnedTrainingTask: trainingTasks ? (query: Parameters<OwnedHeadlessTrainingTaskReader>[0]) => readOriginalTraining(query, false) : undefined,
    readOwnedTrainingReview: trainingTasks ? (query: Parameters<OwnedHeadlessTrainingCompletionReader>[0]) => readOriginalTraining(query, true) : undefined,
    allowLocalFileSave: Boolean(finalize),
    allowProviderFileSave: Boolean(finalizeProvider),
    allowLocalDatasetPreparation: Boolean(getDatasetStart),
    allowDatasetResultSave: Boolean(getDatasetResults),
    allowContextPackGeneration: Boolean(getContextStart),
    allowContextResultSave: Boolean(peekContextResults),
    getSystemReleasePreparation: systemReleaseConfiguration?.getPreparation,
    allowSystemOperations, getSystemOperationPreparation: systemOperationConfiguration?.getPreparation,
    allowContextQuery: Boolean(getContextQueryOwner),
    allowContextRagGeneration: Boolean(getContextStart),
    allowAssetPlanChanges,
    allowAssetDraftChanges,
    allowAssetDraftTransitions,
    allowSystemDesignChanges,
    allowSystemBuilds,
    ...(workspaceActions ? {allowWorkspaceActions: true as const} : {}),
    cancelSystemBuild: buildCancellation ? composeOriginalManagedSystemBuildCancelLifetime(retainTrainingInvocation, cancelSystemBuild) : undefined,
    ...(allowSystemTests ? {allowSystemTests: true as const} : {}),
    ...(allowSystemReleases && releaseArtifacts ? {allowSystemReleases: true as const} : {}),
    readOwnedSystemTestTask: testSteps?.readTaskOwned,
    readSystemTestTask: testSteps ? composeOriginalManagedSystemTestReadLifetime(retainTrainingInvocation,
      (request: unknown, registration: ManagedPlanReviewRegistration, current: () => boolean) => controlSystemTest(request, registration, current, "read")) : undefined,
    cancelSystemTest: testSteps ? composeOriginalManagedSystemTestCancelLifetime(retainTrainingInvocation,
      (request: unknown, registration: ManagedPlanReviewRegistration, current: () => boolean) => controlSystemTest(request, registration, current, "cancel")) : undefined,
    closeSystemBuildAdmission() {operationSteps.closeAdmission(); buildSteps?.closeAdmission(); testSteps?.closeAdmission();},
    async waitForSystemBuildIdle() {await Promise.all([operationSteps.waitForIdle(), buildSteps?.waitForIdle(), testSteps?.waitForIdle()]);},
    runStep: (workspaceActions || systems || allowAssetPlanChanges || allowAssetDraftChanges || allowAssetDraftTransitions || allowSystemDesignChanges || allowSystemBuilds || allowSystemTests || allowSystemReleases || allowSystemOperations) && platform.publishWithStableReads ? composeOriginalManagedPlanStepLifetime(retainTrainingInvocation, handlers.runStep) : undefined,
    cancelModelDownload: cancelModelDownload ? composeOriginalHeadlessModelDownloadCancelLifetime(retainTrainingInvocation, cancelModelDownload) : undefined,
    readTrainingTask: trainingTasks ? (request: unknown, registration: ManagedPlanReviewRegistration, current: () => boolean) =>
      controlTraining(request, registration, current, "read") : undefined,
    cancelTrainingTask: trainingTasks ? composeOriginalHeadlessModelTrainingCancelLifetime(retainTrainingInvocation,
      (request: unknown, registration: ManagedPlanReviewRegistration, current: () => boolean) =>
        controlTraining(request, registration, current, "cancel")) : undefined,
    readTrainingReview: trainingTasks ? (request: unknown, registration: ManagedPlanReviewRegistration, current: () => boolean) =>
      controlTraining(request, registration, current, "read-completion") : undefined,
    readTrainingCompletion: trainingTasks ? (request: unknown, registration: ManagedPlanReviewRegistration, current: () => boolean) =>
      controlTraining(request, registration, current, "review") : undefined,
    readTrainingCandidate: trainingTasks ? (request: unknown, registration: ManagedPlanReviewRegistration, current: () => boolean) =>
      controlTraining(request, registration, current, "review-candidate") : undefined,
    previewSelectedFile: options.enableFilePreview && platform.publishWithStableReads
      ? (request: HeadlessLocalFileImportRequest, registration: ManagedPlanReviewRegistration, isOpen: () => boolean) =>
        previewSelectedFile(request.input, registration, isOpen, {
          operation: "data.local-file-preview", read: readStructuredHeadlessLocalFileSelection,
          deadline: result => result.checkpointExpiresAt,
        })
      : undefined,
    previewSelectedProviderFile: options.enableFilePreview && platform.publishWithStableReads
      ? (request: HeadlessProviderFileImportRequest, registration: ManagedPlanReviewRegistration, isOpen: () => boolean) =>
        previewSelectedFile(request.input, registration, isOpen, {
          operation: "data.provider-file-preview", read: readStructuredHeadlessProviderFileSelection,
          deadline: result => result.selectionExpiresAt,
        })
      : undefined,
  });
}
