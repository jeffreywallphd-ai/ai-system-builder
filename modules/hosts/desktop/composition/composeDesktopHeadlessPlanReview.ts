import {captureOriginalTrainingInvocationRegistration, type OriginalModelInvocationCapture} from "../../shared/composition/originalModelInvocationScope";
import {captureHeadlessImagePlanReviewSource} from "../../shared/composition/headlessImagePlanReviews";
import type {ImageGenerationReviewOptions, ImageImportReviewOptions} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {composeOriginalHeadlessPlanMetadataLifetime, composeOriginalHeadlessPlanStepLifetime,
  composeOriginalHeadlessSystemTestReadLifetime, composeOriginalHeadlessSystemTestCancelLifetime,
  composeOriginalHeadlessSystemBuildCancelLifetime, composeOriginalHeadlessModelDownloadCancelLifetime,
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
import type {OwnedHeadlessAssetArtifactFactory} from "../../shared/composition/headlessAssetDraftArtifacts";
import {captureHeadlessAssetDraftTransitionConfiguration, composeOwnedHeadlessAssetDraftTransitions, createOwnedAssetDraftTransitionReviewValidation,
  runPreparedHeadlessAssetDraftTransition} from "../../shared/composition/headlessAssetDraftTransitions";
import {prepareStructuredHeadlessPlanStepWithAssetDraftTransitions} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import type {AssetImplementationArtifactPort} from "../../../application/ports/asset-implementation";
import {captureHeadlessAssetDraftConfiguration, composeOwnedHeadlessAssetDraftChanges, createOwnedAssetDraftReviewValidation,
  runPreparedHeadlessAssetDraftChange} from "../../shared/composition/headlessAssetDraftChanges";
import {captureHeadlessTrainingPolicyOption} from "../../shared/composition/headlessTrainingPlanInputs";
import type {HeadlessTrainingResourcePolicy} from "../../../contracts/headless";
import type {OwnedHeadlessTrainingTaskReader, OwnedHeadlessTrainingCompletionReader} from "../../shared/composition/headlessModelTrainingTasks";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {prepareHeadlessModelTrainingReviews, type GetHeadlessModelTrainingInputs} from "../../shared/composition/headlessModelTrainingReview";
import {captureHeadlessTrainingMethod, copyHeadlessTrainingPlanInput, composeOwnedHeadlessTrainingMetadata,
  verifyHeadlessTrainingReviewInputs, verifyStoredHeadlessTrainingReviewInputs, compileHeadlessTrainingStepMetadata,
  composeOwnedHeadlessTrainingBusinessPolicy, authorizeOwnedHeadlessTrainingWorkspace} from "../../shared/composition/headlessTrainingPlanInputs";
import {createOriginalHeadlessTrainingTaskOwner, captureOriginalHeadlessTrainingTaskOwnerOption,
  type OriginalHeadlessTrainingTaskOwner, type OriginalTrainingRunOptions, type OriginalTrainingCompletionQueryResult,
  type OriginalTrainingCandidateQueryResult} from "../../shared/composition/headlessModelTrainingTasks";
import {readStructuredHeadlessTrainingPlanPermission, readStructuredHeadlessTrainingSavePlanPermission,
  readStructuredHeadlessTrainingSavePlanReview, type BindModelTrainingReviews} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {compileHeadlessContextQueryInputs, runPreparedHeadlessContextQuery, composeOwnedHeadlessContextQueryPolicy,
  type HeadlessContextQueryOwner, type PrepareOriginalHeadlessContextQuery} from "../../shared/composition/headlessContextQueryExecution";
import { createHash } from "node:crypto";
import { createStructuredHeadlessPlanReviewRepository, hasStructuredHeadlessWorkspaceActionReview,
  readStructuredHeadlessPlanModelPermission } from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {prepareHeadlessModelDownloadReviews, type GetHeadlessModelSourcePreview} from "../../shared/composition/headlessModelDownloadReview";
import {isHeadlessReadCurrent} from "../../shared/composition/headlessReadCurrent";
import {prepareHeadlessModelReferenceSaveReviews, runPreparedHeadlessModelReferenceSave,
  prepareHeadlessModelTrainingSaveReviews, prepareStoredHeadlessModelTrainingSaveReviews, runPreparedHeadlessTrainedModelSave,
  type HeadlessTrainingSaveOriginalReviewer, type HeadlessModelReferenceSaveOwner} from "../../shared/composition/headlessModelReferenceSave";
import {runOwnedHeadlessModelDownloadCancellation, type OwnedHeadlessModelSourceTasks} from "../../shared/composition/headlessModelDownloadTasks";
import {readHeadlessModelTaskCancellationRequest, type HeadlessModelTaskCancellationResult} from "../../../contracts/headless";
import { prepareStructuredHeadlessPlanStep, prepareStructuredHeadlessPlanStepWithModels, prepareStructuredHeadlessPlanStepWithTraining,
  prepareStructuredHeadlessPlanStepWithTrainingSave, prepareStructuredHeadlessPlanStepWithAssetPlans, prepareStructuredHeadlessPlanStepWithAssetDrafts } from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import {composeOwnedHeadlessAssetPlanChanges, createOwnedAssetPlanReviewValidation, runPreparedHeadlessAssetPlanChange} from "../../shared/composition/headlessAssetPlanChanges";
import type {HeadlessPlanReviewTarget} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import {runPreparedHeadlessModelDownload, composeOwnedHeadlessModelDownloadPolicy, type StartHeadlessModelDownload, type PrepareOriginalHeadlessModelDownload}
  from "../../shared/composition/headlessModelDownloadExecution";
import {createTenantPlacementConfig} from "../../../contracts/config";
import { readStructuredHeadlessLocalFileSelection, readStructuredHeadlessProviderFileSelection } from "../../../adapters/persistence/ingestion/createStructuredHeadlessLocalFileSelectionRepository";
import { createLocalWorkspaceRepository } from "../../../adapters/persistence/workspace";
import type { StructuredDocumentStore } from "../../../adapters/persistence/shared";
import type { DesktopHeadlessAuthoringWireGrant, startDesktopHeadlessLoopback } from "../../../adapters/transport/headless-loopback";
import type { WorkspaceOperationAuthorizationPort } from "../../../application/ports/security";
import type { WorkspaceRepository } from "../../../application/ports/workspace";
import { isDesktopHeadlessClientId, readHeadlessPlanStepResult, type HeadlessHostIncarnationId,
  readHeadlessTrainingTaskRequest, readHeadlessTrainingCompletionRequest, type HeadlessTrainingTaskResult, type HeadlessTrainingCompletionResult, type HeadlessPlanReviewAgentRequest } from "../../../contracts/headless";
import type { LocalIdentityProfile } from "../../../contracts/organization";
import type { WorkspaceId } from "../../../contracts/workspace";
import type { SystemBuilderCompositionRoot } from "../../shared/composition/composeSystemBuilder";
import { projectHeadlessPlanReview, runPreparedHeadlessLocalFile, runPreparedHeadlessProviderFile,
  compileHeadlessDatasetPlanInputs, runPreparedHeadlessLocalDataset, composeOwnedHeadlessDatasetPolicy, type StartHeadlessDataset, type PrepareOriginalHeadlessDataset,
  compileHeadlessDatasetResultInputs, runPreparedHeadlessDatasetResult, type HeadlessDatasetResultOwner,
  validateHeadlessPlanSavedSources } from "../../shared/composition/headlessPlanReview";
import { composeIngestionAcquisitionRepository } from "../../shared/composition/composeIngestionAcquisitionRepository";
import { composeDesktopWorkspaceAuthorization } from "./composeDesktopWorkspaceAuthorization";
import {composeHeadlessWorkspaceActions} from "../../shared/composition/headlessWorkspaceActions";
import type { DesktopHeadlessAudit } from "./desktopHeadlessAudit";
import type { DesktopIngestionTaskCommands } from "./composeDesktopIngestionFeature";
import {compileHeadlessContextPlanInputs, compileHeadlessContextModelBindings, runPreparedHeadlessContextPack, type StartHeadlessContext, type PrepareOriginalHeadlessContext}
  from "../../shared/composition/headlessContextExecution";
import {compileHeadlessContextResultInputs, runPreparedHeadlessContextResult, type HeadlessContextResultOwner}
  from "../../shared/composition/headlessContextResults";

type LoopbackPlanReview = NonNullable<Parameters<typeof startDesktopHeadlessLoopback>[0]["planReview"]>;
const forbidden = { ok: false, code: "headless.forbidden" } as const;
const unavailable = { ok: false, code: "headless.unavailable" } as const;
const unconfirmed = { ok: false, code: "headless.operation-unconfirmed" } as const;
const requiredScopes = ["workspace:read", "asset:read", "asset:write"] as const;
const fileSaveScopes = [...requiredScopes, "artifact:read", "artifact:write"] as const;
const ragScopes = [...fileSaveScopes, "model:read"] as const;
const queryScopes = [...requiredScopes, "artifact:read", "model:read"] as const;
type CancelModelDownload = (request: unknown, initial: DesktopHeadlessAuthoringWireGrant,
  currentGrant: () => Promise<DesktopHeadlessAuthoringWireGrant | undefined>) => Promise<HeadlessModelTaskCancellationResult>;
type TrainingTaskControl = (request: unknown, initial: DesktopHeadlessAuthoringWireGrant,
  currentGrant: () => Promise<DesktopHeadlessAuthoringWireGrant | undefined>) => Promise<HeadlessTrainingTaskResult>;
type TrainingReviewControl = (...args: Parameters<TrainingTaskControl>) => Promise<HeadlessTrainingCompletionResult>;
type TrainingCompletionControl = (...args: Parameters<TrainingTaskControl>) => Promise<OriginalTrainingCompletionQueryResult>;
type TrainingCandidateControl = (...args: Parameters<TrainingTaskControl>) => Promise<OriginalTrainingCandidateQueryResult>;

export function composeDesktopHeadlessPlanReview(options: {
  readonly originalModelInvocationCapture?: Pick<OriginalModelInvocationCapture, "retainOriginalInvocation">;
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly identity: LocalIdentityProfile;
  readonly platform: StructuredDocumentStore;
  readonly rootDirectory: string;
  readonly trainingResourcePolicy?: HeadlessTrainingResourcePolicy;
  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">;
  readonly authorization: WorkspaceOperationAuthorizationPort;
  readonly allowWorkspaceActions?: boolean;
  readonly isOpen: () => boolean;
  readonly systems?: Pick<SystemBuilderCompositionRoot, "composeHeadlessAuthoring">;
  readonly getIngestionTasks?: () => Promise<DesktopIngestionTaskCommands>;
  readonly getDatasetStart?: () => Promise<StartHeadlessDataset>;
  readonly getOriginalDatasetStart?: () => Promise<PrepareOriginalHeadlessDataset | undefined>;
  readonly getDatasetResults?: () => Promise<HeadlessDatasetResultOwner>;
  readonly getContextStart?: () => Promise<StartHeadlessContext>;
  readonly getOriginalContextStart?: () => Promise<PrepareOriginalHeadlessContext | undefined>;
  readonly getOriginalContextQueryStart?: () => Promise<PrepareOriginalHeadlessContextQuery | undefined>;
  readonly getContextQueryOwner?: () => Promise<HeadlessContextQueryOwner>;
  /** Private metadata preparation only; no public Model download capability. */
  readonly getModelSourcePreview?: GetHeadlessModelSourcePreview;
  /** Private saved-input review only. No public capability or execution. */
  readonly getModelTrainingInputs?: GetHeadlessModelTrainingInputs;
  /** Complete private execution configuration; no Root or transport activation. */
  readonly getModelTrainingStart?: OriginalTrainingRunOptions["resolveStart"];
  readonly getModelTrainingReaders?: OriginalTrainingRunOptions["getReaders"];
  /** Same original bounded registry for fixed entry facades, never a copy or lookup. */
  readonly originalTrainingTaskOwner?: OriginalHeadlessTrainingTaskOwner;
  /** Separate private Save admission. Training consent never enables this. */
  readonly allowModelTrainingSave?: boolean;
  /** Private metadata source owners only. These do not enable public image tools. */
  readonly imageGenerationReview?: ImageGenerationReviewOptions;
  readonly imageImportReview?: ImageImportReviewOptions;
  /** Original asset metadata commands only; no build, runtime or publication. */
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
  /** Private execution opt-in; public roots remain unconfigured until status/save qualify. */
  readonly getModelDownloadStart?: () => Promise<StartHeadlessModelDownload | undefined>;
  readonly getOriginalModelDownloadStart?: () => Promise<PrepareOriginalHeadlessModelDownload | undefined>;
  readonly peekModelDownloadTasks?: () => OwnedHeadlessModelSourceTasks | undefined;
  /** Private exact-save opt-in; must only peek the original loaded Model owner. */
  readonly peekModelReferenceSave?: () => HeadlessModelReferenceSaveOwner | undefined;
  /** Only an already loaded retained owner; never start dependencies in a proposal transaction. */
  readonly peekContextResults?: () => HeadlessContextResultOwner | undefined;
  readonly audit?: DesktopHeadlessAudit;
}): LoopbackPlanReview & {readonly closeSystemBuildAdmission: () => void; readonly waitForSystemBuildIdle: () => Promise<void>; readonly cancelModelDownload?: CancelModelDownload;
  readonly readTrainingTask?: TrainingTaskControl; readonly cancelTrainingTask?: TrainingTaskControl;
  readonly readTrainingCompletion?: TrainingCompletionControl; readonly readTrainingReview?: TrainingReviewControl;
  readonly readTrainingCandidate?: TrainingCandidateControl;
  readonly readOwnedTrainingTask?: OwnedHeadlessTrainingTaskReader;
  readonly readOwnedTrainingReview?: OwnedHeadlessTrainingCompletionReader;
  readonly getSystemReleasePreparation?: ResolveSystemReleasePreparation;
  readonly readOwnedSystemTestTask?: ReturnType<typeof composeHeadlessSystemTestSteps>["readTaskOwned"];
  readonly allowSystemOperations: boolean;
  readonly getSystemOperationPreparation?: ResolveSystemOperationPreparation;
  readonly reviewTrainingSaveCandidate?: HeadlessTrainingSaveOriginalReviewer} {
  const originalTrainingTaskOwner = captureOriginalHeadlessTrainingTaskOwnerOption(options);
  const { hostIncarnationId, identity: configuredIdentity, platform, rootDirectory, workspaces, authorization, isOpen: configuredIsOpen, systems, getIngestionTasks, getModelSourcePreview, getModelDownloadStart, peekModelDownloadTasks } = options;
  const trainingResourcePolicy = captureHeadlessTrainingPolicyOption(options, "trainingResourcePolicy");
  const imageGenerationReview = captureHeadlessImagePlanReviewSource(options, "imageGenerationReview"),
    imageImportReview = captureHeadlessImagePlanReviewSource(options, "imageImportReview");
  const getModelTrainingInputs = captureHeadlessTrainingMethod<GetHeadlessModelTrainingInputs>(options, "getModelTrainingInputs");
  const allowAssetPlanChanges = options.allowAssetPlanChanges === true;
  const draftConfiguration = captureHeadlessAssetDraftConfiguration(options);
  const transitionConfiguration = captureHeadlessAssetDraftTransitionConfiguration(options);
  const allowAssetDraftChanges = Boolean(draftConfiguration);
  const allowAssetDraftTransitions = Boolean(transitionConfiguration);
  const systemDesignConfiguration = captureHeadlessSystemDesignConfiguration(options);
  const allowSystemDesignChanges = Boolean(systemDesignConfiguration);
  const systemBuildConfiguration = captureHeadlessSystemBuildConfiguration(options);
  const getSystemBuild = captureHeadlessTrainingMethod<ResolveApprovedSystemBuildOptions>(options, "getSystemBuild");
  const allowSystemBuilds = Boolean(systemBuildConfiguration && getSystemBuild);
  const systemTestConfiguration = captureHeadlessSystemTestConfiguration(options);
  const allowSystemTests = Boolean(systemTestConfiguration);
  const releaseArtifacts = captureHeadlessTrainingMethod<OwnedSystemReleaseArtifactReader>(options, "systemReleaseArtifactsForOwner");
  const systemReleaseConfiguration: Readonly<{getPreparation: ResolveSystemReleasePreparation}> | undefined =
    (!types.isProxy(options) && Object.prototype.hasOwnProperty.call(options, "getSystemReleasePreparation") ? captureHeadlessSystemReleaseConfiguration(options) : undefined) ??
    ( !types.isProxy(options) && !("getSystemReleasePreparation" in options) &&
      Object.getOwnPropertyDescriptor(options, "allowSystemReleases")?.value === true && releaseArtifacts && systemBuildConfiguration ?
      Object.freeze({getPreparation: composeOwnedHeadlessSystemReleasePreparation(rootDirectory, systemBuildConfiguration.profile,
        systemBuildConfiguration.definitionScope, async (owner, _request, scope, scopes) =>
          testBusinessPolicy(owner, scope, "systems.prepare-release", scopes),
        (owner, request, scope, current) => testSteps ? testSteps.readTaskOwned(owner, request, scope, current) : Promise.resolve(undefined))}) : undefined);
  const allowSystemReleases = Boolean(systemReleaseConfiguration);
  const operationNativeConfiguration = captureHeadlessSystemOperationHostConfiguration(options);
  const systemOperationConfiguration = captureHeadlessSystemOperationConfiguration(options) ??
    (!types.isProxy(options) && (Object.getPrototypeOf(options) === Object.prototype || Object.getPrototypeOf(options) === null) &&
      !Object.prototype.hasOwnProperty.call(options, "getSystemOperationPreparation") && operationNativeConfiguration ?
      Object.freeze({getPreparation: composeOwnedHeadlessSystemOperationPreparation({rootDirectory, ...operationNativeConfiguration,
        policy: (owner, _request, scope, scopes) => testBusinessPolicy(owner, scope, "systems.prepare-operation", scopes)})}) : undefined);
  const retainTrainingInvocation = captureOriginalTrainingInvocationRegistration(options);
  const operationSteps = composeHeadlessSystemOperationDispatch(retainTrainingInvocation);
  const allowSystemOperations = Boolean(systemOperationConfiguration);
  const buildSteps = allowSystemBuilds && getSystemBuild ? composeHeadlessSystemBuildSteps({documents: platform, rootDirectory,
    retainOriginalInvocation: retainTrainingInvocation, getBuild: getSystemBuild, publication: "serialized-owner", systemTests: allowSystemTests ? ORIGINAL_SYSTEM_TEST_PLAN_STEPS : undefined}) : undefined;
  const strictPlans = options.allowWorkspaceActions === true || Boolean(getModelTrainingInputs || imageGenerationReview || imageImportReview) || allowAssetPlanChanges || allowAssetDraftChanges || allowAssetDraftTransitions || allowSystemDesignChanges || allowSystemBuilds || allowSystemTests || allowSystemReleases || allowSystemOperations;
  const identity = strictPlans ? Object.freeze(copyHeadlessTrainingPlanInput(configuredIdentity)) : configuredIdentity;
  const isOpen = strictPlans ? captureHeadlessTrainingMethod<() => boolean>(options, "isOpen") ?? (() => false) : configuredIsOpen;
  const workspaceActions = options.allowWorkspaceActions === true ? composeHeadlessWorkspaceActions({platform, rootDirectory, isOpen,
    async authorize(owner, requested, target) {
      if (target.hostIncarnationId !== hostIncarnationId || target.scope.organizationId !== identity.organizationId ||
          target.scope.principalId !== identity.principalId || !isOpen()) throw new Error("Workspace action is unavailable.");
      await composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: identity}).authorizeWorkspaceOperation(requested);
    }}) : undefined;
  const testSteps: ReturnType<typeof composeHeadlessSystemTestSteps> | undefined = allowSystemTests && systemTestConfiguration ? composeHeadlessSystemTestSteps({documents: platform, rootDirectory,
    retainOriginalInvocation: retainTrainingInvocation, hostIncarnationId, publication: "serialized-owner", getBuild: systemTestConfiguration.getBuild,
    async authorize(owner, target, request) {
      return target.hostIncarnationId === hostIncarnationId && (!request || request.input.hostIncarnationId === hostIncarnationId &&
        request.input.workspaceId === target.scope.workspaceId) &&
        await testBusinessPolicy(owner, target.scope, request ? "systems.test-build" : "plan.run-step");
    }, async validate(owner, effect, current) {
      return await testValidation(current)(owner.forOrganization(effect.target.scope.organizationId), effect.target, [effect.request], owner) === true;
    }, authorizeTask: (owner, scope, action) => testBusinessPolicy(owner, scope, action === "read" ? "systems.test-task" : "systems.cancel-test"),
  }) : undefined;
  const getModelTrainingStart = captureHeadlessTrainingMethod<OriginalTrainingRunOptions["resolveStart"]>(options, "getModelTrainingStart");
  const getModelTrainingReaders = captureHeadlessTrainingMethod<OriginalTrainingRunOptions["getReaders"]>(options, "getModelTrainingReaders");
  const trainingConfigured = Boolean(getModelTrainingInputs && getModelTrainingStart && getModelTrainingReaders);
  if (originalTrainingTaskOwner && !trainingConfigured) throw new Error("Original training configuration is unavailable.");
  const trainingTasks = trainingConfigured ? originalTrainingTaskOwner ?? createOriginalHeadlessTrainingTaskOwner() : undefined;
  const getOriginalDatasetStart = captureHeadlessTrainingMethod<() => Promise<PrepareOriginalHeadlessDataset | undefined>>(options, "getOriginalDatasetStart");
  const getOriginalContextStart = captureHeadlessTrainingMethod<() => Promise<PrepareOriginalHeadlessContext | undefined>>(options, "getOriginalContextStart");
  const getOriginalContextQueryStart = captureHeadlessTrainingMethod<() => Promise<PrepareOriginalHeadlessContextQuery | undefined>>(options, "getOriginalContextQueryStart");
  const getOriginalModelDownloadStart = captureHeadlessTrainingMethod<() => Promise<PrepareOriginalHeadlessModelDownload | undefined>>(options, "getOriginalModelDownloadStart");
  const allowTrainingSave = options.allowModelTrainingSave === true && trainingTasks !== undefined;
  const peekModelReferenceSave = options.peekModelReferenceSave;
  if (platform.organizationId !== undefined || !platform.runInOwnedTransaction)
    throw new Error("Desktop plan review requires the platform transaction owner.");

  function trainingSaveQuery(target: Parameters<HeadlessTrainingSaveOriginalReviewer>[0], taskId: string, current: () => boolean) {
    const scope = Object.freeze(copyHeadlessTrainingPlanInput(target.scope));
    const live = () => allowTrainingSave && isHeadlessReadCurrent(current) && isHeadlessReadCurrent(isOpen) &&
      target.hostIncarnationId === hostIncarnationId && scope.organizationId === identity.organizationId && scope.principalId === identity.principalId;
    return {documents: platform, hostIncarnationId, scope, isCurrent: live,
      request: {version: "aisb-headless-v1", operation: "models.training-task", input: {hostIncarnationId,
        workspaceId: scope.workspaceId, selection: {kind: "task", taskId}}},
      authorize: async (owner: StructuredDocumentStore) => live() && await authorizeOwnedHeadlessTrainingWorkspace(owner, rootDirectory,
        createTenantPlacementConfig({mode: "dedicated", organizationId: scope.organizationId}), scope, live) && live()};
  }
  const reviewTrainingSaveCandidate: HeadlessTrainingSaveOriginalReviewer | undefined = allowTrainingSave ? async (incomingTarget, incoming, current) => {
    try {
      const target = Object.freeze(copyHeadlessTrainingPlanInput(incomingTarget)), request = copyHeadlessTrainingPlanInput(incoming);
      if (request.input.hostIncarnationId !== hostIncarnationId || request.input.workspaceId !== target.scope.workspaceId) return forbidden;
      return await trainingTasks!.reviewCandidate(trainingSaveQuery(target, request.input.taskId, current));
    } catch {return unavailable;}
  } : undefined;

  async function authorize(
    repository: typeof workspaces, policy: WorkspaceOperationAuthorizationPort,
    workspaceId: WorkspaceId, operation: HeadlessPlanReviewAgentRequest["operation"] | "plan.run-step" | "models.cancel-download" | "models.training-task" | "models.review-training" | "models.cancel-training" | "systems.cancel-build",
    savesFile = false, usesModel = false, modelPurpose?: "prepare" | "review" | "execute" | "training", training = false,
    additionalScopes: readonly ("model:read" | "artifact:read" | "artifact:write" | HeadlessSystemOperationScope)[] = [],
  ) {
    try {
      const workspace = await repository.readWorkspace(workspaceId);
      if (workspace?.organizationId !== identity.organizationId || workspace.workspaceId !== workspaceId ||
          workspace.status !== "active") return false;
      await policy.authorizeWorkspaceOperation({ workspace, operation: `headless.${operation}`,
        requiredScopes: operation === "systems.cancel-build" ? HEADLESS_SYSTEM_BUILD_SCOPES.filter(scope => scope !== "model:read") : operation === "models.cancel-download" ? ["workspace:read", "model:read", "model:write"] : [...(usesModel ? savesFile ? ragScopes : queryScopes : savesFile ? fileSaveScopes : requiredScopes),
          ...(modelPurpose ? ["model:read", "model:write"] as const : []),
          ...(modelPurpose === "prepare" ? ["provider-credential:use"] as const : []),
          ...(training ? ["artifact:read"] as const : []), ...additionalScopes] });
      return isOpen();
    } catch { return false; }
  }

  function admits(grant: DesktopHeadlessAuthoringWireGrant | undefined, clientId: string, workspaceId: WorkspaceId, originalCurrent?: () => boolean) {
    return Boolean(isOpen() && grant?.planReview === true &&
      !grant.authoring?.length && !grant.conversation && !grant.presentation && isHeadlessReadCurrent(originalCurrent ?? grant.isCurrent) &&
      grant.registeredClientId === clientId && grant.organizationId === identity.organizationId &&
      grant.principalId === identity.principalId && grant.workspaceIds.includes(workspaceId));
  }

  const buildCancellation = buildSteps ? composeHeadlessSystemBuildCancellation({documents: platform, publication: "serialized-owner"}) : undefined;

  async function testBusinessPolicy(owner: StructuredDocumentStore, scope: HeadlessPlanReviewTarget["scope"],
    operation: "plan.run-step" | "systems.test-build" | "systems.test-task" | "systems.cancel-test" | "systems.prepare-release" | "systems.prepare-operation",
    releaseScopes?: readonly (HeadlessSystemReleaseScope | HeadlessSystemOperationScope)[]): Promise<boolean> {
    try {
      if (!isHeadlessReadCurrent(isOpen) || scope.organizationId !== identity.organizationId || scope.principalId !== identity.principalId ||
          !isDesktopHeadlessClientId(scope.registeredClientId)) return false;
      const repository = createLocalWorkspaceRepository({rootDirectory, documents: owner.forOrganization(scope.organizationId)}),
        workspace = await repository.readWorkspace(scope.workspaceId);
      if (!isHeadlessReadCurrent(isOpen) || workspace?.workspaceId !== scope.workspaceId || workspace.organizationId !== scope.organizationId || workspace.status !== "active") return false;
      const requiredScopes = (operation === "systems.prepare-release" || operation === "systems.prepare-operation") ? releaseScopes : operation === "plan.run-step" ? ["workspace:read", "asset:read", "asset:write"] as const :
        operation === "systems.test-task" ? ["workspace:read", "asset:read", "artifact:read"] as const : HEADLESS_SYSTEM_TEST_PROFILE.requiredScopes;
      if (!requiredScopes) return false;
      await composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: identity}).authorizeWorkspaceOperation({workspace,
        operation: "headless." + operation, requiredScopes});
      return isHeadlessReadCurrent(isOpen);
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


  function systemBuildOwner(target: HeadlessPlanReviewTarget, current: () => boolean, selected?: () => void,
    controlOperation: "plan.run-step" | "systems.cancel-build" = "plan.run-step") {
    if (!allowSystemBuilds || !systemBuildConfiguration) return;
    const policy: HeadlessSystemBuildPlanPolicy = async (owner, request, actual) => {
      const expected = target.scope;
      if (!current() || actual.organizationId !== expected.organizationId || actual.principalId !== expected.principalId ||
          actual.registeredClientId !== expected.registeredClientId || actual.workspaceId !== expected.workspaceId ||
          request.input.hostIncarnationId !== hostIncarnationId || request.input.workspaceId !== expected.workspaceId) return false;
      const repository = createLocalWorkspaceRepository({rootDirectory, documents: owner.forOrganization(expected.organizationId)});
      const workspace = await repository.readWorkspace(expected.workspaceId);
      if (!current() || workspace?.workspaceId !== expected.workspaceId || workspace.organizationId !== expected.organizationId || workspace.status !== "active") return false;
      try {
        await composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: identity}).authorizeWorkspaceOperation({
          workspace, operation: "headless.systems.request-build", requiredScopes: request.input.requiredScopes});
        return current();
      } catch {return false;}
    };
    const plans = composeOwnedHeadlessSystemBuildPlans(rootDirectory, systemBuildConfiguration.profile, systemBuildConfiguration.definitionScope, policy);
    const authorizeBuild: ApprovedSystemBuildPolicy = async (owner, actual, request) => {
      const expected = target.scope;
      if (actual.hostIncarnationId !== target.hostIncarnationId || actual.fingerprint !== target.fingerprint ||
          actual.scope.organizationId !== expected.organizationId || actual.scope.principalId !== expected.principalId ||
          actual.scope.registeredClientId !== expected.registeredClientId || actual.scope.workspaceId !== expected.workspaceId) return false;
      if (request) {selected?.(); return current() && await policy(owner, request, actual.scope) === true && current();}
      const repository = createLocalWorkspaceRepository({rootDirectory, documents: owner.forOrganization(expected.organizationId)});
      return current() && await authorize(repository, composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: identity}),
        expected.workspaceId, controlOperation) && current();
    };
    return {plans, authorize: authorizeBuild};
  }

  function systemDesignOwner(target: HeadlessPlanReviewTarget, current: () => boolean) {
    if (!allowSystemDesignChanges || !systemDesignConfiguration) return;
    const policy: HeadlessSystemDesignPolicy = async (owner, selected, actual, resource) => {
      const expected = target.scope;
      if (!current() || actual.organizationId !== expected.organizationId || actual.principalId !== expected.principalId ||
          actual.registeredClientId !== expected.registeredClientId || actual.workspaceId !== expected.workspaceId ||
          selected.input.hostIncarnationId !== hostIncarnationId || selected.input.workspaceId !== expected.workspaceId ||
          resource && !selected.input.requiredScopes.includes(headlessSystemDesignResourceScope(resource))) return false;
      const repository = createLocalWorkspaceRepository({rootDirectory, documents: owner.forOrganization(expected.organizationId)});
      const workspace = await repository.readWorkspace(expected.workspaceId);
      if (!current() || workspace?.workspaceId !== expected.workspaceId || workspace.organizationId !== expected.organizationId || workspace.status !== "active") return false;
      try {
        await composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: identity}).authorizeWorkspaceOperation({
          workspace, operation: "headless.systems.apply-edits", requiredScopes: selected.input.requiredScopes});
        return current();
      } catch {return false;}
    };
    return {policy, changes: composeOwnedHeadlessSystemDesignChanges(rootDirectory, systemDesignConfiguration.definitionScope, policy)};
  }

  function assetOwner(target: HeadlessPlanReviewTarget, current: () => boolean) {
    if (!allowAssetPlanChanges) return;
    return composeOwnedHeadlessAssetPlanChanges(rootDirectory, async (owner, actual, selected) => {
      if (!current() || actual.hostIncarnationId !== target.hostIncarnationId || actual.fingerprint !== target.fingerprint ||
          actual.scope.organizationId !== target.scope.organizationId || actual.scope.principalId !== target.scope.principalId ||
          actual.scope.registeredClientId !== target.scope.registeredClientId || actual.scope.workspaceId !== target.scope.workspaceId ||
          selected.input.hostIncarnationId !== hostIncarnationId || selected.input.workspaceId !== target.scope.workspaceId) return false;
      const repository = createLocalWorkspaceRepository({rootDirectory, documents: owner.forOrganization(identity.organizationId)});
      return await authorize(repository, composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: identity}),
        target.scope.workspaceId, "plan.run-step") && current();
    });
  }

  function assetDraftOwner(target: HeadlessPlanReviewTarget, current: () => boolean) {
    if (!allowAssetDraftChanges || !draftConfiguration) return;
    return composeOwnedHeadlessAssetDraftChanges(rootDirectory, draftConfiguration.artifacts, draftConfiguration.definitionScope, async (owner, effect) => {
      const {target: actual, request: selected} = effect;
      if (!current() || actual.hostIncarnationId !== target.hostIncarnationId || actual.fingerprint !== target.fingerprint ||
          actual.scope.organizationId !== target.scope.organizationId || actual.scope.principalId !== target.scope.principalId ||
          actual.scope.registeredClientId !== target.scope.registeredClientId || actual.scope.workspaceId !== target.scope.workspaceId ||
          selected.input.hostIncarnationId !== hostIncarnationId || selected.input.workspaceId !== target.scope.workspaceId) return false;
      const repository = createLocalWorkspaceRepository({rootDirectory, documents: owner.forOrganization(identity.organizationId)});
      return await authorize(repository, composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: identity}),
        target.scope.workspaceId, "plan.run-step") && current();
    });
  }

  function assetTransitionOwner(target: HeadlessPlanReviewTarget, current: () => boolean) {
    if (!allowAssetDraftTransitions || !transitionConfiguration) return;
    return composeOwnedHeadlessAssetDraftTransitions(rootDirectory, transitionConfiguration.artifacts, transitionConfiguration.definitionScope, async (owner, effect) => {
      const {target: actual, request: selected} = effect;
      if (!current() || actual.hostIncarnationId !== target.hostIncarnationId || actual.fingerprint !== target.fingerprint ||
          actual.scope.organizationId !== target.scope.organizationId || actual.scope.principalId !== target.scope.principalId ||
          actual.scope.registeredClientId !== target.scope.registeredClientId || actual.scope.workspaceId !== target.scope.workspaceId ||
          selected.input.hostIncarnationId !== hostIncarnationId || selected.input.workspaceId !== target.scope.workspaceId) return false;
      const repository = createLocalWorkspaceRepository({rootDirectory, documents: owner.forOrganization(identity.organizationId)});
      return await authorize(repository, composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: identity}),
        target.scope.workspaceId, "plan.run-step") && current();
    });
  }

  /** Keep each original fresh-grant lifetime through later transaction/task
   * awaits. A replacement grant cannot revive this request after withdrawal. */
  function trainingGrantFence(clientId: string, workspaceId: WorkspaceId, lifetimeName: "isReadCurrent" | "isOperationCurrent") {
    const grants = new Map<DesktopHeadlessAuthoringWireGrant, {registration: () => boolean; lifetime: () => boolean}>();
    let retired = false;
    const current = () => {
      if (retired) return false;
      try {
        for (const [grant, callbacks] of grants) {
          if (!admits(grant, clientId, workspaceId, callbacks.registration) || !isHeadlessReadCurrent(callbacks.lifetime)) {
            retired = true; return false;
          }
        }
        return true;
      } catch {retired = true; return false;}
    };
    return Object.freeze({current, retain(grant: DesktopHeadlessAuthoringWireGrant | undefined) {
      if (!grant || !current()) {retired = true; return false;}
      const registration = captureHeadlessTrainingMethod<() => boolean>(grant, "isCurrent");
      const lifetime = captureHeadlessTrainingMethod<() => boolean>(grant, lifetimeName);
      if (!registration || !lifetime || !admits(grant, clientId, workspaceId, registration) || !isHeadlessReadCurrent(lifetime)) {
        retired = true; return false;
      }
      if (!grants.has(grant)) {
        // Denial-only metadata bound, scoped to this one request. It grants no
        // task capacity or business authority and never discards old fences.
        if (grants.size >= 256) {retired = true; return false;}
        grants.set(grant, {registration, lifetime});
      }
      return current();
    }});
  }

  const cancelSystemBuild: NonNullable<LoopbackPlanReview["cancelSystemBuild"]> = async (incoming, initial, getCurrentGrant) => {
    let captured: unknown;
    try {captured = copyHeadlessTrainingPlanInput(incoming);} catch {return {result: {ok: false, code: "headless.invalid-request"}};}
    const parsed = readHeadlessSystemBuildCancellationRequest(captured, hostIncarnationId);
    if (!parsed.ok) return {result: parsed};
    const {workspaceId, fingerprint, approvalRevision, step} = parsed.request.input, client = initial.registeredClientId;
    if (!buildCancellation || !isDesktopHeadlessClientId(client)) return {result: forbidden};
    const original = captureHeadlessTrainingMethod<() => boolean>(initial, "isCurrent"),
      operation = captureHeadlessTrainingMethod<() => boolean>(initial, "isOperationCurrent"),
      fresh = trainingGrantFence(client, workspaceId, "isOperationCurrent");
    if (!original || !operation) return {result: forbidden};
    const current = () => admits(initial, client, workspaceId, original) && isHeadlessReadCurrent(operation) && fresh.current();
    const canUse = async () => current() && fresh.retain(await getCurrentGrant()) &&
      await authorize(workspaces, authorization, workspaceId, parsed.request.operation) && current();
    try {
      if (!await canUse()) return {result: forbidden};
      const target = {hostIncarnationId, fingerprint, scope: {organizationId: identity.organizationId,
        principalId: identity.principalId, registeredClientId: client, workspaceId}},
        builds = systemBuildOwner(target, current, undefined, "systems.cancel-build");
      return builds ? await buildCancellation.cancel(parsed.request, {target, approvalRevision, step}, builds.authorize, current, canUse)
        : {result: forbidden};
    } catch {return {result: current() ? {ok: false, code: "headless.operation-unconfirmed"} : forbidden};}
  };

  const runStep: NonNullable<LoopbackPlanReview["runStep"]> = async (incoming, initial, currentGrant) => {
    let captured = incoming;
    if (strictPlans) {try {captured = copyHeadlessTrainingPlanInput(incoming);} catch {return {result: forbidden};}}
    const question = captured.transient?.contextQuery;
    const request = trainingTasks ? captured
      : {version: captured.version, operation: captured.operation, input: {...captured.input}};
    const { workspaceId, fingerprint, approvalRevision, step } = request.input;
    const { registeredClientId } = initial;
    if ((!workspaceActions && !systems && !allowAssetPlanChanges && !allowAssetDraftChanges && !allowAssetDraftTransitions && !allowSystemDesignChanges && !allowSystemBuilds && !allowSystemTests && !allowSystemReleases && !allowSystemOperations) || request.input.hostIncarnationId !== hostIncarnationId ||
        !isDesktopHeadlessClientId(registeredClientId)) return { result: forbidden };
    const { organizationId, principalId } = identity;
    const scope = { organizationId, principalId, registeredClientId, workspaceId };
    const operationCurrent = strictPlans ? captureHeadlessTrainingMethod<() => boolean>(initial, "isOperationCurrent") : initial.isOperationCurrent;
    const originalCurrent = strictPlans ? captureHeadlessTrainingMethod<() => boolean>(initial, "isCurrent") : undefined;
    const freshGrants = trainingGrantFence(registeredClientId, workspaceId, "isOperationCurrent");
    let isModelStep = false;
    let isTrainingStep = false;
    let isAssetStep = false;
    let isBuildStep = false;
    let isTestStep = false;
    let isReleaseStep = false;
    let isOperationStep = false;
    // Selection is established by the owned stored request. Thereafter every
    // reservation/issue/dispatch fence includes this request's synchronous life.
    const isCurrent = () => admits(initial, registeredClientId, workspaceId, isTrainingStep || isAssetStep || isBuildStep || isTestStep || isReleaseStep || isOperationStep ? originalCurrent ?? (() => false) : undefined) &&
      (!(isModelStep || isAssetStep || isBuildStep || isTestStep || isReleaseStep || isOperationStep) || isHeadlessReadCurrent(operationCurrent)) && (!(isTrainingStep || isAssetStep || isBuildStep || isTestStep || isReleaseStep || isOperationStep) || freshGrants.current());
    const canUse = async (savesFile = false, usesModel = false, modelPurpose?: "execute" | "training") => {
      if (!isCurrent()) return false;
      const fresh = await currentGrant();
      // Retain the first observation before the stored operation is selected.
      // Apply this extra fence only to training; preserve other family gates.
      const retained = trainingTasks || allowAssetPlanChanges || allowAssetDraftChanges || allowAssetDraftTransitions || allowSystemDesignChanges || allowSystemBuilds || allowSystemTests || allowSystemReleases || allowSystemOperations ? freshGrants.retain(fresh) : true;
      if (isTrainingStep || isAssetStep || isBuildStep || isTestStep || isReleaseStep || isOperationStep ? !retained : !admits(fresh, registeredClientId, workspaceId)) return false;
      return await authorize(workspaces, authorization, workspaceId, request.operation, savesFile, usesModel,
        modelPurpose ?? (isTrainingStep ? "training" : undefined), isTrainingStep) && isCurrent();
    };
    let savingFile: "local-data-save" | "provider-data-save" | "local-dataset-start" | "local-dataset-save" | "context-pack-start" | "context-rag-start" | "context-result-save" | undefined;
    function localFailure(result: typeof forbidden | typeof unconfirmed | {readonly ok: false; readonly code: "headless.not-started"}) {
      options.audit?.backend(savingFile ?? "local-data-save", workspaceId,
        result.code === "headless.forbidden" || result.code === "headless.not-started" ? "denied" : "unconfirmed");
      return { result };
    }
    try {
      const workspaceCurrent = () => admits(initial, registeredClientId, workspaceId, originalCurrent ?? (() => false)) &&
        isHeadlessReadCurrent(operationCurrent) && freshGrants.current();
      if (captured.input.workspaceAction === true) {
        if (!workspaceActions || !workspaceCurrent()) return {result: forbidden};
        const changed = await workspaceActions.run(captured, {hostIncarnationId, fingerprint, scope}, workspaceCurrent,
          async () => freshGrants.retain(await currentGrant()) && workspaceCurrent());
        return changed ?? {result: forbidden};
      }
      if (!await canUse()) return { result: forbidden };
      const assets = assetOwner({hostIncarnationId, fingerprint, scope}, isCurrent);
      const drafts = assetDraftOwner({hostIncarnationId, fingerprint, scope}, isCurrent);
      const transitions = assetTransitionOwner({hostIncarnationId, fingerprint, scope}, isCurrent);
      const designs = systemDesignOwner({hostIncarnationId, fingerprint, scope}, isCurrent);
      const builds = systemBuildOwner({hostIncarnationId, fingerprint, scope}, isCurrent, () => {isBuildStep = true;});
      if (allowSystemReleases && releaseArtifacts && systemReleaseConfiguration && question === undefined) {
        const publicationPolicy: import("../../shared/composition/headlessSystemReleasePlans").HeadlessSystemReleasePlanPolicy =
          async (owner, _request, selectedScope, scopes) => isCurrent() && await testBusinessPolicy(owner, selectedScope, "systems.prepare-release", scopes) && isCurrent();
        const releases = composeOwnedHeadlessSystemReleases({authorize: publicationPolicy, getPreparation: systemReleaseConfiguration.getPreparation, artifactsForOwner: releaseArtifacts});
        const released = await prepareStructuredHeadlessPlanStepWithSystemReleases(platform, {
          target: {hostIncarnationId, fingerprint, scope}, approvalRevision, step, isCurrent,
        }, async (owner, selectedScope, selected) => {
          if (selected?.operation === "systems.approve-release") {
            isReleaseStep = true;
            return publicationPolicy(owner, selected, selectedScope, selected.input.requiredScopes);
          }
          return isCurrent() && freshGrants.current() && await testBusinessPolicy(owner, selectedScope, "plan.run-step") && isCurrent();
        }, releases, Date.now, "serialized-owner");
        if (released) return runPreparedHeadlessSystemRelease({prepared: released, request,
          canUse: async owner => owner ? isCurrent() && freshGrants.current() &&
            await publicationPolicy(owner, released.request, scope, released.request.input.requiredScopes) && isCurrent() : canUse()});
      }
      if (testSteps && question === undefined) {
        const tested = await testSteps.run(request, {target: {hostIncarnationId, fingerprint, scope}, approvalRevision, step}, isCurrent,
          async owner => owner ? isCurrent() && freshGrants.current() && await testBusinessPolicy(owner, scope, "systems.test-build") && isCurrent() : canUse(),
          () => {isTestStep = true;});
        if ("result" in tested) return tested;
      }
      if (builds && buildSteps && question === undefined) {
        const built = await buildSteps.run(request, {target: {hostIncarnationId, fingerprint, scope}, approvalRevision, step}, builds.authorize,
          builds.plans.prepare, isCurrent, canUse);
        if ("result" in built) return built;
      }
      let selectedDesign: HeadlessSystemDesignPlanRequest | undefined;
      const prepare = allowSystemTests ? prepareStructuredHeadlessPlanStepWithSystemTests : builds ? prepareStructuredHeadlessPlanStepWithSystemBuilds : designs ? prepareStructuredHeadlessPlanStepWithSystemDesigns : transitions ? prepareStructuredHeadlessPlanStepWithAssetDraftTransitions : drafts ? prepareStructuredHeadlessPlanStepWithAssetDrafts : assets ? prepareStructuredHeadlessPlanStepWithAssetPlans : allowTrainingSave ? prepareStructuredHeadlessPlanStepWithTrainingSave : trainingTasks ? prepareStructuredHeadlessPlanStepWithTraining
        : getModelDownloadStart || peekModelReferenceSave ? prepareStructuredHeadlessPlanStepWithModels : prepareStructuredHeadlessPlanStep;
      const prepared = await prepare(platform, {
        target: { hostIncarnationId, fingerprint, scope }, approvalRevision, step, isCurrent,
      }, async (owner, _scope, approvedRequest) => {
        if (approvedRequest?.operation === "systems.apply-edits") {
          selectedDesign = approvedRequest;
          return Boolean(designs && await designs.policy(owner, approvedRequest, _scope) === true && isCurrent());
        }
        if (approvedRequest?.operation === "assets.change-plan" || approvedRequest?.operation === "assets.change-draft" || approvedRequest?.operation === "assets.transition-draft") isAssetStep = true;
        if (approvedRequest?.operation === "models.download" || approvedRequest?.operation === "models.save-download") isModelStep = true;
        if (approvedRequest?.operation === "models.train" || approvedRequest?.operation === "models.save-training") {isModelStep = true; isTrainingStep = true;}
        const repository = createLocalWorkspaceRepository({ rootDirectory, documents: owner.forOrganization(organizationId) });
        return await authorize(repository, composeDesktopWorkspaceAuthorization({ documents: owner, localIdentity: identity }),
          workspaceId, request.operation, approvedRequest?.operation === "data.save-local-source" ||
            approvedRequest?.operation === "data.save-provider-source" || approvedRequest?.operation === "data.prepare-local-dataset" ||
            approvedRequest?.operation === "data.save-prepared-dataset" || approvedRequest?.operation === "context.generate-pack" ||
            approvedRequest?.operation === "context.generate-rag" || approvedRequest?.operation === "context.save-result", (approvedRequest?.operation === "context.generate-rag" || approvedRequest?.operation === "context.query"),
          approvedRequest?.operation === "models.train" || approvedRequest?.operation === "models.save-training" ? "training" : approvedRequest?.operation === "models.download" || approvedRequest?.operation === "models.save-download" ? "execute" : undefined,
          approvedRequest?.operation === "models.train" || approvedRequest?.operation === "models.save-training") && isCurrent();
      }, Date.now, "serialized-owner", Boolean(getIngestionTasks), getIngestionTasks
        ? (owner, ...input) => composeIngestionAcquisitionRepository(rootDirectory, owner).saveTaskWithProviderArtifact!(...input)
        : undefined, options.getDatasetStart ? async (owner, selected, taskScope) => {
          const repository = createLocalWorkspaceRepository({rootDirectory, documents: owner.forOrganization(organizationId)});
          const policy = composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: identity});
          const compiled = await compileHeadlessDatasetPlanInputs(rootDirectory, owner.forOrganization(organizationId), selected,
            taskScope, async () => isCurrent() && await authorize(repository, policy, workspaceId, request.operation, true));
          return compiled.ok ? compiled.prepared : undefined;
        } : undefined, options.getDatasetResults ? async (owner, selected, taskScope) =>
          compileHeadlessDatasetResultInputs(owner.forOrganization(organizationId), selected, taskScope,
            options.getDatasetResults!, async () => isCurrent()) : undefined,
        options.getContextStart ? async (owner, selected, taskScope) => {
          const repository = createLocalWorkspaceRepository({rootDirectory, documents: owner.forOrganization(organizationId)});
          const policy = composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: identity});
          const compiled = await compileHeadlessContextPlanInputs(rootDirectory, owner.forOrganization(organizationId), selected,
            taskScope, async () => isCurrent() && await authorize(repository, policy, workspaceId, request.operation, true,
              selected.operation === "context.generate-rag"));
          return compiled.ok && compiled.operation === "context.preview-generation" ? compiled.prepared : undefined;
        } : undefined, options.peekContextResults || peekModelReferenceSave ? rootDirectory : undefined, options.getContextQueryOwner ? async (owner, selected, taskScope) => {
          const repository = createLocalWorkspaceRepository({rootDirectory, documents: owner.forOrganization(organizationId)});
          const policy = composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: identity});
          return compileHeadlessContextQueryInputs(owner.forOrganization(organizationId), rootDirectory, selected, taskScope,
            async () => isCurrent() && await authorize(repository, policy, workspaceId, request.operation, false, true));
        } : undefined, Boolean(getModelDownloadStart), Boolean(peekModelReferenceSave), trainingTasks ? (owner, selected, taskScope) =>
          compileHeadlessTrainingStepMetadata({owner, rootDirectory, resourcePolicy: trainingResourcePolicy, placement: createTenantPlacementConfig({mode: "dedicated", organizationId}),
            target: {hostIncarnationId, fingerprint, scope: taskScope}, request: selected, isCurrent}) : undefined, allowTrainingSave, assets, drafts, transitions, designs?.changes, builds?.plans, undefined, allowSystemTests ? ORIGINAL_SYSTEM_TEST_PLAN_STEPS : undefined);
      if (!prepared && allowSystemOperations && operationNativeConfiguration && systemOperationConfiguration && question === undefined) {
        isOperationStep = true;
        if (!await canUse() || !isCurrent()) return {result: forbidden};
        const target = {hostIncarnationId, fingerprint, scope};
        const matches = (actual: HeadlessPlanReviewTarget) => actual.hostIncarnationId === hostIncarnationId &&
          actual.fingerprint === fingerprint && actual.scope.organizationId === scope.organizationId &&
          actual.scope.principalId === scope.principalId && actual.scope.registeredClientId === scope.registeredClientId &&
          actual.scope.workspaceId === scope.workspaceId;
        const policy: import("../../shared/composition/headlessSystemOperationPlans").HeadlessSystemOperationPlanPolicy =
          async (owner, selected, actual, scopes) => isCurrent() && freshGrants.current() &&
            actual.organizationId === scope.organizationId && actual.principalId === scope.principalId &&
            actual.registeredClientId === scope.registeredClientId && actual.workspaceId === scope.workspaceId &&
            selected.input.hostIncarnationId === hostIncarnationId && selected.input.workspaceId === scope.workspaceId &&
            await testBusinessPolicy(owner, actual, "systems.prepare-operation", scopes) && isCurrent() && freshGrants.current();
        const validation = createOwnedSystemOperationReviewValidation(policy, systemOperationConfiguration.getPreparation, isCurrent);
        const authorize = async (owner: StructuredDocumentStore, actual: HeadlessPlanReviewTarget, selected?: HeadlessSystemOperationDraft) =>
          matches(actual) && isCurrent() && freshGrants.current() && (selected ?
            await policy(owner, selected, actual.scope, projectHeadlessSystemOperationPlanStep(selected).requiredScopes) :
            await testBusinessPolicy(owner, actual.scope, "plan.run-step")) && isCurrent() && freshGrants.current();
        return operationSteps.run(request, {target, approvalRevision, step}, {documents: platform, authorize,
          async prepare(owner, effect, current) {
            return matches(effect.target) && current() &&
              await validation(owner.forOrganization(scope.organizationId), effect.target, [effect.request], owner) === true && current() ?
              headlessPreparedSystemOperationForPlan(effect.request) : undefined;
          }, execution: composeOwnedHeadlessSystemOperationExecution({rootDirectory, ...operationNativeConfiguration, policy}, isCurrent),
          publication: "serialized-owner", async canDisclose(owner, effect) {
            return matches(effect.target) && isCurrent() && freshGrants.current() &&
              await policy(owner, effect.request, effect.target.scope, projectHeadlessSystemOperationPlanStep(effect.request).requiredScopes) && isCurrent();
          }}, isCurrent);
      }
      if (!prepared || !await canUse() || !prepared.isCurrent() || question !== undefined && prepared.kind !== "context-query") return { result: forbidden };
      if (prepared.kind === "asset-transition") return runPreparedHeadlessAssetDraftTransition({prepared, request, canUse});
      if (prepared.kind === "asset-draft") return runPreparedHeadlessAssetDraftChange({prepared, request, canUse});
      if (prepared.kind === "asset-plan") return runPreparedHeadlessAssetPlanChange({prepared, request, canUse});
      if (prepared.kind === "model-training-save") {
        if (!allowTrainingSave || !trainingTasks) return {result: forbidden};
        return runPreparedHeadlessTrainedModelSave({documents: platform, rootDirectory, prepared, request,
          canUse: () => canUse(false, false, "training"), bindOriginalTask: (effect, control) => trainingTasks.bindSave(
            trainingSaveQuery(effect.target, effect.taskId, isCurrent),
            {saveId: effect.key, candidateDigest: effect.candidateDigest, name: effect.name}, control)});
      }
      if (prepared.kind === "model-training") {
        if (!trainingTasks || !getModelTrainingStart || !getModelTrainingReaders) return {result: forbidden};
        const run: OriginalTrainingRunOptions = {prepared, request, context: scope, canUse: () => canUse(false, false, "training"),
          isHostCurrent: isOpen, resolveStart: getModelTrainingStart, getReaders: getModelTrainingReaders,
          stillBusinessAllowed: composeOwnedHeadlessTrainingBusinessPolicy({documents: platform, rootDirectory,
            placement: createTenantPlacementConfig({mode: "dedicated", organizationId}), target: {hostIncarnationId, fingerprint, scope}, isHostCurrent: isOpen})};
        if (!retainTrainingInvocation) return trainingTasks.runPrepared(run);
        const invocation = trainingTasks.prepareInvocation(run);
        if (!invocation || !retainTrainingInvocation(invocation)) return {result: unconfirmed};
        return invocation.invoke();
      }
      if (prepared.kind === "model-reference") {
        if (!peekModelReferenceSave) return {result: forbidden};
        return runPreparedHeadlessModelReferenceSave({documents: platform, rootDirectory, prepared, request,
          canUse: () => canUse(false, false, "execute"), peekOwner: peekModelReferenceSave});
      }
      if (prepared.kind === "model-download") {
        if (!getModelDownloadStart || retainTrainingInvocation && !getOriginalModelDownloadStart) return {result: forbidden};
        return runPreparedHeadlessModelDownload({prepared, request, context: scope, canUse: () => canUse(false, false, "execute"),
          ...(retainTrainingInvocation ? {originalInvocation: {resolveStart: getOriginalModelDownloadStart!, retain: retainTrainingInvocation}} : {}),
          isHostCurrent: isOpen, resolveStart: getModelDownloadStart,
          stillBusinessAllowed: composeOwnedHeadlessModelDownloadPolicy({documents: platform, rootDirectory,
            placement: createTenantPlacementConfig({mode: "dedicated", organizationId}), context: scope, isHostCurrent: isOpen})});
      }
      if (prepared.kind === "context-query") {
          if (retainTrainingInvocation && !getOriginalContextQueryStart) return {result: forbidden};
        return runPreparedHeadlessContextQuery({prepared, request, question, context: scope,
            ...(retainTrainingInvocation ? {originalInvocation: {resolveStart: getOriginalContextQueryStart!, retain: retainTrainingInvocation}} : {}),
          canUse: () => canUse(false, true), resolveOwner: async () => options.getContextQueryOwner?.(), isHostCurrent: isOpen,
          ownedPolicy: compiled => composeOwnedHeadlessContextQueryPolicy({documents: platform, rootDirectory,
            placement: {mode: "dedicated", organizationId}, context: scope, request: prepared.request, compiled, isCurrent: isOpen})});
      }
      if (prepared.kind === "context-result") {
        savingFile = "context-result-save";
        if (!options.peekContextResults) return localFailure(forbidden);
        const outcome = await runPreparedHeadlessContextResult({documents: platform, rootDirectory, prepared, request,
          context: {organizationId, principalId, workspaceId}, canUse: () => canUse(true), peekOwner: options.peekContextResults});
        if (!outcome.result.ok) return localFailure(outcome.result.code === "headless.forbidden" ? forbidden : unconfirmed);
        options.audit?.backend(savingFile, workspaceId, outcome.result.value.kind);
        return outcome;
      }
      if (prepared.kind === "context-pack") {
        if (retainTrainingInvocation && !getOriginalContextStart) return localFailure(forbidden);
        const rag = prepared.request.operation === "context.generate-rag";
        savingFile = rag ? "context-rag-start" : "context-pack-start";
        const outcome = await runPreparedHeadlessContextPack({prepared, request, context: {organizationId, principalId, workspaceId},
          ...(retainTrainingInvocation ? {originalInvocation: {resolveStart: getOriginalContextStart!, retain: retainTrainingInvocation}} : {}),
          canUse: () => canUse(true, rag), resolveStart: async () => options.getContextStart?.()});
        if (!outcome.result.ok) return localFailure(outcome.result.code === "headless.not-started" ? outcome.result
          : outcome.result.code === "headless.forbidden" ? forbidden : unconfirmed);
        options.audit?.backend(savingFile, workspaceId, outcome.result.value.kind);
        return outcome;
      }
      if (prepared.kind === "local-file") {
        savingFile = "local-data-save";
        if (!getIngestionTasks) return localFailure(forbidden);
        const outcome = await runPreparedHeadlessLocalFile({ prepared, request, context: { organizationId, principalId, workspaceId },
          canUse: () => canUse(true), resolveFinalize: async () => {
            const ingestion = await getIngestionTasks();
            return ingestion.finalizeApprovedLocalFile?.bind(ingestion);
          } });
        if (!outcome.result.ok) return localFailure(outcome.result.code === "headless.forbidden" ? forbidden : unconfirmed);
        options.audit?.backend("local-data-save", workspaceId, outcome.result.value.kind);
        return outcome;
      }
      if (prepared.kind === "provider-file") {
        savingFile = "provider-data-save";
        if (!getIngestionTasks) return localFailure(forbidden);
        const outcome = await runPreparedHeadlessProviderFile({ prepared, request,
          context: { organizationId, principalId, workspaceId }, canUse: () => canUse(true),
          resolveFinalize: async () => {
            const ingestion = await getIngestionTasks();
            return ingestion.finalizeApprovedProviderFile?.bind(ingestion);
          } });
        if (!outcome.result.ok) return localFailure(outcome.result.code === "headless.forbidden" ? forbidden : unconfirmed);
        options.audit?.backend("provider-data-save", workspaceId, outcome.result.value.kind);
        return outcome;
      }
      if (prepared.kind === "local-dataset") {
          if (retainTrainingInvocation && (!getOriginalDatasetStart)) return {result: forbidden};
        savingFile = "local-dataset-start";
        const outcome = await runPreparedHeadlessLocalDataset({prepared, request, context: {organizationId, principalId, workspaceId},
          ...(retainTrainingInvocation ? {originalInvocation: {resolveStart: getOriginalDatasetStart!, retain: retainTrainingInvocation},
            isHostCurrent: isOpen, ownedPolicy: compiled => composeOwnedHeadlessDatasetPolicy({documents: platform, rootDirectory,
              placement: {mode: "dedicated", organizationId}, context: {organizationId, principalId, workspaceId}, request: prepared.request, compiled, isHostCurrent: isOpen})} : {}),
          canUse: () => canUse(true), resolveStart: async () => options.getDatasetStart?.()});
        if (!outcome.result.ok) return localFailure(outcome.result.code === "headless.forbidden" ? forbidden : unconfirmed);
        options.audit?.backend("local-dataset-start", workspaceId, outcome.result.value.kind);
        return outcome;
      }
      if (prepared.kind === "dataset-result") {
        savingFile = "local-dataset-save";
        if (!options.getDatasetResults) return localFailure(forbidden);
        const outcome = await runPreparedHeadlessDatasetResult({prepared, request,
          context: {organizationId, principalId, workspaceId}, canUse: () => canUse(true),
          getProcessor: options.getDatasetResults});
        if (!outcome.result.ok) return localFailure(outcome.result.code === "headless.forbidden" ? forbidden : unconfirmed);
        options.audit?.backend("local-dataset-save", workspaceId, outcome.result.value.kind);
        return outcome;
      }
      const { operation } = prepared.request;
      const active = (workspace: WorkspaceId, requested: string) => workspace === workspaceId &&
        requested === operation && prepared.isCurrent();
      if (!systems && prepared.request.operation !== "systems.apply-edits") return {result: forbidden};
      if (prepared.request.operation === "systems.apply-edits" && (!designs || !selectedDesign || !systemDesignConfiguration)) return {result: forbidden};
      const service = prepared.request.operation === "systems.apply-edits" ? composeHeadlessSystemDesignAuthoring({
        documents: platform.forOrganization(identity.organizationId),
        definitionDocuments: systemDesignConfiguration!.definitionScope === "platform" ? platform : platform.forOrganization(identity.organizationId),
        rootDirectory, operations: prepared.operations,
        workspaceAccess: {async authorize(workspace) {
          if (workspace !== scope.workspaceId || !prepared.isCurrent() || !await canUse() ||
              await designs!.policy(platform, selectedDesign!, scope) !== true) throw new Error("The approved System design is unavailable.");
        }}, async authorizeResource(workspace, resource) {
          if (workspace !== scope.workspaceId || !prepared.isCurrent() ||
              await designs!.policy(platform, selectedDesign!, scope, resource) !== true) throw new Error("The approved System resource is unavailable.");
        },
      }) : systems!.composeHeadlessAuthoring({
        digest: value => createHash("sha256").update(value, "utf8").digest("hex"),
        operations: prepared.operations,
        access: { async authorize(workspace, requested, permission) {
          if (!active(workspace, requested) || permission !== "asset:write" || !await canUse() || !prepared.isCurrent())
            throw new Error("The approved plan step is unavailable.");
        } },
      });
      const result = await service.execute(prepared.request, hostIncarnationId, {
        ...scope, isCurrent: active,
        canUse: async (workspace, requested) => active(workspace, requested) && await canUse() && prepared.isCurrent(),
      });
      const auditStatus = result.ok ? (result.value.kind === "preview" ? "refused" : result.value.kind)
        : result.error.code === "headless.forbidden" ? "denied"
          : result.error.code === "headless.operation-unconfirmed" ? "unconfirmed" : "refused";
      options.audit?.backend("system-authoring", workspaceId, auditStatus);
      if (!await canUse() || !prepared.isCurrent()) return { result: forbidden };
      if (!result.ok) return { result: readHeadlessPlanStepResult({ ok: false, code: result.error.code }, request.input) };
      if (result.value.kind !== "committed" && result.value.kind !== "replayed") return { result: unavailable };
      return {
        result: readHeadlessPlanStepResult({ ok: true, value: { ...result.value, fingerprint, approvalRevision,
          step, expiresAt: prepared.expiresAt } }, request.input),
        publishIfCurrent: prepared.publishIfCurrent,
      };
    } catch {
      if (savingFile) return localFailure(isCurrent() ? unconfirmed : forbidden);
      return { result: isCurrent() ? unavailable : forbidden };
    }
  };

  const cancelModelDownload: CancelModelDownload | undefined = peekModelDownloadTasks ? async (incoming, initial, currentGrant) => {
    const parsed = readHeadlessModelTaskCancellationRequest(incoming, hostIncarnationId);
    if (!parsed.ok) return parsed;
    const {workspaceId} = parsed.request.input, {registeredClientId} = initial;
    const {organizationId, principalId} = identity;
    const registrationCurrent = initial.isCurrent, operationCurrent = initial.isOperationCurrent;
    const current = () => isHeadlessReadCurrent(isOpen) && identity.organizationId === organizationId && identity.principalId === principalId &&
      isHeadlessReadCurrent(registrationCurrent) && isHeadlessReadCurrent(operationCurrent) && admits(initial, registeredClientId, workspaceId);
    if (!isDesktopHeadlessClientId(registeredClientId) || !current()) return forbidden;
    const scope = Object.freeze({organizationId, principalId, registeredClientId, workspaceId});
    const canUse = async () => {
      if (!current()) return false;
      const latest = await currentGrant();
      return current() && admits(latest, registeredClientId, workspaceId) && isHeadlessReadCurrent(latest?.isCurrent) &&
        isHeadlessReadCurrent(latest?.isOperationCurrent) && await authorize(workspaces, authorization, workspaceId, "models.cancel-download") && current();
    };
    try {
      if (!await canUse()) return forbidden;
      return await runOwnedHeadlessModelDownloadCancellation({documents: platform, hostIncarnationId, scope, request: parsed.request,
        isCurrent: current, canUse, peekOwner: peekModelDownloadTasks, authorize: async (owner, selected, action) => {
          if (action !== "cancel" || !current() || selected.organizationId !== organizationId || selected.principalId !== principalId ||
              selected.registeredClientId !== registeredClientId || selected.workspaceId !== workspaceId) return false;
          const repository = createLocalWorkspaceRepository({rootDirectory, documents: owner.forOrganization(organizationId)});
          return await authorize(repository, composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: identity}),
            workspaceId, "models.cancel-download") && current();
        }});
    } catch {return current() ? unavailable : forbidden;}
  } : undefined;

  function controlTraining(incoming: unknown, initial: DesktopHeadlessAuthoringWireGrant,
    currentGrant: () => Promise<DesktopHeadlessAuthoringWireGrant | undefined>, action: "review"): Promise<OriginalTrainingCompletionQueryResult>;
  function controlTraining(incoming: unknown, initial: DesktopHeadlessAuthoringWireGrant,
    currentGrant: () => Promise<DesktopHeadlessAuthoringWireGrant | undefined>, action: "review-candidate"): Promise<OriginalTrainingCandidateQueryResult>;
  function controlTraining(incoming: unknown, initial: DesktopHeadlessAuthoringWireGrant,
    currentGrant: () => Promise<DesktopHeadlessAuthoringWireGrant | undefined>, action: "read" | "cancel"): Promise<HeadlessTrainingTaskResult>;
  function controlTraining(incoming: unknown, initial: DesktopHeadlessAuthoringWireGrant,
    currentGrant: () => Promise<DesktopHeadlessAuthoringWireGrant | undefined>, action: "read-completion"): Promise<HeadlessTrainingCompletionResult>;
  async function controlTraining(incoming: unknown, initial: DesktopHeadlessAuthoringWireGrant,
    currentGrant: () => Promise<DesktopHeadlessAuthoringWireGrant | undefined>, action: "read" | "cancel" | "review" | "read-completion" | "review-candidate"): Promise<HeadlessTrainingTaskResult | OriginalTrainingCompletionQueryResult | OriginalTrainingCandidateQueryResult | HeadlessTrainingCompletionResult> {
    let effectPossible = false;
    try {
      if (!trainingTasks) return forbidden;
      const parsed = action === "read-completion"
        ? readHeadlessTrainingCompletionRequest(copyHeadlessTrainingPlanInput(incoming), hostIncarnationId)
        : readHeadlessTrainingTaskRequest(copyHeadlessTrainingPlanInput(incoming), hostIncarnationId);
      if (!parsed.ok) return parsed;
      if (parsed.request.operation !== (action === "cancel" ? "models.cancel-training" : action === "read-completion" ? "models.review-training" : "models.training-task")) return forbidden;
      const {workspaceId} = parsed.request.input, {registeredClientId} = initial;
      const originalCurrent = captureHeadlessTrainingMethod<() => boolean>(initial, "isCurrent");
      const lifetimeName = action === "cancel" ? "isOperationCurrent" : "isReadCurrent";
      const lifetime = captureHeadlessTrainingMethod<() => boolean>(initial, lifetimeName);
      const freshGrants = trainingGrantFence(registeredClientId, workspaceId, lifetimeName);
      const current = () => isHeadlessReadCurrent(isOpen) && isHeadlessReadCurrent(lifetime) &&
        admits(initial, registeredClientId, workspaceId, originalCurrent ?? (() => false)) && freshGrants.current();
      if (!isDesktopHeadlessClientId(registeredClientId) || !current()) return forbidden;
      const scope = Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId, registeredClientId, workspaceId});
      const canUse = async () => {
        if (!current()) return false;
        const fresh = await currentGrant();
        return current() && freshGrants.retain(fresh) &&
          await authorize(workspaces, authorization, workspaceId, parsed.request.operation, false, false, "training", true) && current();
      };
      if (!await canUse()) return forbidden;
      const query = {documents: platform, hostIncarnationId, scope, request: parsed.request, isCurrent: current,
        authorize: async (owner: StructuredDocumentStore) => current() && await authorizeOwnedHeadlessTrainingWorkspace(owner, rootDirectory,
          createTenantPlacementConfig({mode: "dedicated", organizationId: scope.organizationId}), scope, current) && current()};
      effectPossible = action === "cancel";
      const result = await (action === "review-candidate" ? trainingTasks.reviewCandidate(query) : action === "read-completion" ? trainingTasks.readCompletion(query) : action === "review" ? trainingTasks.reviewCompletion(query) : action === "read" ? trainingTasks.read(query) : trainingTasks.cancel(query));
      if (!await canUse()) return effectPossible ? unconfirmed : forbidden;
      return result;
    } catch {return effectPossible ? unconfirmed : unavailable;}
  }

  async function readOriginalTraining(incoming: Parameters<OwnedHeadlessTrainingCompletionReader>[0], completion: boolean): Promise<unknown> {
    try {
      if (!trainingTasks) return unavailable;
      const isCurrent = captureHeadlessTrainingMethod<() => boolean>(incoming, "isCurrent");
      if (!isCurrent) return forbidden;
      const original = readStrictPassiveRecord(incoming, ["scope", "selection", "isCurrent", "mode"]);
      const scope = Object.freeze(copyHeadlessTrainingPlanInput(original.scope)) as Parameters<OwnedHeadlessTrainingTaskReader>[0]["scope"];
      const fields = readStrictPassiveRecord(scope, ["organizationId", "principalId", "workspaceId", "registeredClientId"]);
      if (Object.keys(fields).length !== 4 || scope.organizationId !== identity.organizationId ||
          scope.principalId !== identity.principalId || !isDesktopHeadlessClientId(scope.registeredClientId)) return forbidden;
      const selection = copyHeadlessTrainingPlanInput(original.selection);
      const current = () => isHeadlessReadCurrent(isOpen) && isHeadlessReadCurrent(isCurrent);
      const request = {version: "aisb-headless-v1", operation: completion ? "models.review-training" : "models.training-task",
        input: {hostIncarnationId, workspaceId: scope.workspaceId, selection,
          ...(completion && original.mode !== undefined ? {mode: original.mode} : {})}};
      const query = {documents: platform, hostIncarnationId, scope, request, isCurrent: current,
        authorize: async (owner: StructuredDocumentStore) => current() && await authorizeOwnedHeadlessTrainingWorkspace(owner, rootDirectory,
          createTenantPlacementConfig({mode: "dedicated", organizationId: scope.organizationId}), scope, current) && current()};
      return completion ? await trainingTasks.readCompletion(query) : await trainingTasks.read(query);
    } catch {return unavailable;}
  }

  async function controlSystemTest(incoming: unknown, initial: DesktopHeadlessAuthoringWireGrant,
    currentGrant: () => Promise<DesktopHeadlessAuthoringWireGrant | undefined>, action: "read" | "cancel"): Promise<{
      readonly result: HeadlessSystemTestTaskResult; readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>;
      readonly publishCurrentTask?: (publish: (result: HeadlessSystemTestTaskResult) => boolean) => Promise<boolean>;
    }> {
    try {
      if (!testSteps) return {result: forbidden};
      const parsed = action === "read" ? readHeadlessSystemTestTaskRequest(copyHeadlessTrainingPlanInput(incoming), hostIncarnationId) :
        readHeadlessSystemTestCancellationRequest(copyHeadlessTrainingPlanInput(incoming), hostIncarnationId);
      if (!parsed.ok) return {result: parsed};
      const {workspaceId} = parsed.request.input, {registeredClientId} = initial;
      const registration = captureHeadlessTrainingMethod<() => boolean>(initial, "isCurrent"),
        lifetimeName = action === "read" ? "isReadCurrent" : "isOperationCurrent",
        lifetime = captureHeadlessTrainingMethod<() => boolean>(initial, lifetimeName),
        freshGrants = trainingGrantFence(registeredClientId, workspaceId, lifetimeName);
      const current = () => isHeadlessReadCurrent(isOpen) && isHeadlessReadCurrent(lifetime) &&
        admits(initial, registeredClientId, workspaceId, registration ?? (() => false)) && freshGrants.current();
      if (!isDesktopHeadlessClientId(registeredClientId) || !current()) return {result: forbidden};
      const scope = Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId, registeredClientId, workspaceId}),
        operation = action === "read" ? "systems.test-task" as const : "systems.cancel-test" as const;
      const canUse = async (owner?: StructuredDocumentStore) => {
        if (!current()) return false;
        // Fresh credential lookup belongs outside the owned/stable transaction.
        // Its retained original revocation/lifetime fences remain synchronous
        // inside that view, alongside the original business-role point reads.
        if (!owner && !freshGrants.retain(await currentGrant())) return false;
        return current() && await testBusinessPolicy(owner ?? platform, scope, operation) && current();
      };
      return action === "read" ? await testSteps.readTask(parsed.request, scope, current, canUse) :
        await testSteps.cancelTask(parsed.request, scope, current, canUse);
    } catch {return {result: action === "cancel" ? unconfirmed : unavailable};}
  }

  return {
    hostIncarnationId,
    getSystemReleasePreparation: systemReleaseConfiguration?.getPreparation,
    allowSystemOperations, getSystemOperationPreparation: systemOperationConfiguration?.getPreparation,
    reviewTrainingSaveCandidate,
    readOwnedSystemTestTask: testSteps?.readTaskOwned,
    cancelModelDownload: cancelModelDownload ? composeOriginalHeadlessModelDownloadCancelLifetime(retainTrainingInvocation, cancelModelDownload) : undefined,
    readTrainingTask: trainingTasks ? (request, grant, fresh) => controlTraining(request, grant, fresh, "read") : undefined,
    cancelTrainingTask: trainingTasks ? composeOriginalHeadlessModelTrainingCancelLifetime(retainTrainingInvocation,
      (...args: Parameters<TrainingTaskControl>) => controlTraining(...args, "cancel")) : undefined,
    readTrainingReview: trainingTasks ? (request, grant, fresh) => controlTraining(request, grant, fresh, "read-completion") : undefined,
    readTrainingCompletion: trainingTasks ? (request, grant, fresh) => controlTraining(request, grant, fresh, "review") : undefined,
    readTrainingCandidate: trainingTasks ? (request, grant, fresh) => controlTraining(request, grant, fresh, "review-candidate") : undefined,
    readOwnedTrainingTask: trainingTasks ? query => readOriginalTraining(query, false) : undefined,
    readOwnedTrainingReview: trainingTasks ? query => readOriginalTraining(query, true) : undefined,
    ...(getIngestionTasks ? { allowLocalFileSave: true as const } : {}),
    ...(getIngestionTasks ? { allowProviderFileSave: true as const } : {}),
    ...(options.getDatasetStart ? {allowLocalDatasetPreparation: true as const} : {}),
    ...(options.getDatasetResults ? {allowDatasetResultSave: true as const} : {}),
    ...(options.getContextStart ? {allowContextPackGeneration: true as const, allowContextRagGeneration: true as const} : {}),
    ...(options.peekContextResults ? {allowContextResultSave: true as const} : {}),
    ...(options.getContextQueryOwner ? {allowContextQuery: true as const} : {}),
    ...(allowAssetPlanChanges ? {allowAssetPlanChanges: true as const} : {}),
    ...(allowAssetDraftChanges ? {allowAssetDraftChanges: true as const} : {}),
    ...(allowAssetDraftTransitions ? {allowAssetDraftTransitions: true as const} : {}),
    ...(allowSystemDesignChanges ? {allowSystemDesignChanges: true as const} : {}),
    ...(allowSystemBuilds ? {allowSystemBuilds: true as const} : {}),
    ...(buildCancellation ? {cancelSystemBuild: composeOriginalHeadlessSystemBuildCancelLifetime(retainTrainingInvocation, cancelSystemBuild)} : {}),
    ...(allowSystemTests ? {allowSystemTests: true as const} : {}),
    ...(allowSystemReleases && releaseArtifacts ? {allowSystemReleases: true as const} : {}),
    ...(workspaceActions ? {allowWorkspaceActions: true as const} : {}),
    ...(testSteps ? {
      readSystemTestTask: composeOriginalHeadlessSystemTestReadLifetime(retainTrainingInvocation,
        (request, grant, fresh) => controlSystemTest(request, grant, fresh, "read")),
      cancelSystemTest: composeOriginalHeadlessSystemTestCancelLifetime(retainTrainingInvocation,
        (request, grant, fresh) => controlSystemTest(request, grant, fresh, "cancel")),
    } satisfies Pick<LoopbackPlanReview, "readSystemTestTask" | "cancelSystemTest"> : {}),
    closeSystemBuildAdmission() {operationSteps.closeAdmission(); buildSteps?.closeAdmission(); testSteps?.closeAdmission();},
    async waitForSystemBuildIdle() {await Promise.all([operationSteps.waitForIdle(), buildSteps?.waitForIdle(), testSteps?.waitForIdle()]);},
    ...(workspaceActions || systems || allowAssetPlanChanges || allowAssetDraftChanges || allowAssetDraftTransitions || allowSystemDesignChanges || allowSystemBuilds || allowSystemTests || allowSystemReleases || allowSystemOperations ? {
      runStep: composeOriginalHeadlessPlanStepLifetime(retainTrainingInvocation, runStep),
    } : {}),
    execute: composeOriginalHeadlessPlanMetadataLifetime(retainTrainingInvocation, async (incoming, initialGrant, getCurrentGrant) => {
      let request = incoming;
      if (strictPlans) {try {request = copyHeadlessTrainingPlanInput(incoming);} catch {return forbidden;}}
      const originalGrantCurrent = strictPlans ? captureHeadlessTrainingMethod<() => boolean>(initialGrant, "isCurrent") : undefined;
      const { workspaceId, fingerprint } = request.target;
      const { registeredClientId } = initialGrant;
      const readCurrent = strictPlans ? captureHeadlessTrainingMethod<() => boolean>(initialGrant, "isReadCurrent") : initialGrant.isReadCurrent;
      const preparesModel = request.operation === "plan.submit" && request.proposal.requests.some(step => step.operation === "models.download");
      const preparesModelSave = request.operation === "plan.submit" && request.proposal.requests.some(step => step.operation === "models.save-download");
      const preparesTraining = request.operation === "plan.submit" && request.proposal.requests.some(step => step.operation === "models.train");
      const preparesTrainingSave = request.operation === "plan.submit" && request.proposal.requests.some(step => step.operation === "models.save-training");
      const proposesImageGeneration = request.operation === "plan.submit" && request.proposal.preview.steps.some(step => step.operation === "models.generate-image"),
        proposesImageImport = request.operation === "plan.submit" && request.proposal.preview.steps.some(step => step.operation === "models.import-images");
      const proposesWorkspace = request.operation === "plan.submit" && request.proposal.requests.some(step => step.operation === "workspaces.apply-action");
      let readsWorkspace = false;
      const usesWorkspace = () => proposesWorkspace || readsWorkspace;
      let readsImageGeneration = false, readsImageImport = false;
      const usesImages = () => proposesImageGeneration || proposesImageImport || readsImageGeneration || readsImageImport;
      const imageSourcesCurrent = () => (!(proposesImageGeneration || readsImageGeneration) || imageGenerationReview?.isCurrent() === true) &&
        (!(proposesImageImport || readsImageImport) || imageImportReview?.isCurrent() === true);
      let readsModel = false, readsTraining = false, readsTrainingSave = false;
      let designReadScopes: readonly ("model:read" | "artifact:read" | "artifact:write" | HeadlessSystemOperationScope)[] = request.operation === "plan.submit" &&
        request.proposal.requests.some(step => (step.operation === "systems.request-build" || step.operation === "systems.approve-release"))
        ? ["artifact:read", "artifact:write", ...(request.proposal.requests.some(step => (step.operation === "systems.request-build" || step.operation === "systems.approve-release") &&
          step.input.requiredScopes.includes("model:read")) ? ["model:read"] as const : [])] : [];
      if (request.operation === "plan.submit" && request.proposal.requests.some(step => step.operation === "systems.invoke-lifecycle"))
        designReadScopes = HEADLESS_SYSTEM_OPERATION_SCOPES.filter(scope => scope !== "model:read" || request.proposal.requests.some(step =>
          step.operation === "systems.invoke-lifecycle" && [...step.input.resources, ...(step.input.relatedRelease?.resources ?? [])].some(resource => resource.kind === "model-record")));
      if (proposesImageGeneration || proposesImageImport) designReadScopes = [...new Set([...designReadScopes,
        ...(proposesImageGeneration ? ["model:read"] as const : []), ...(proposesImageImport ? ["artifact:read", "artifact:write"] as const : [])])];
      const saveReadGrants = trainingGrantFence(registeredClientId, workspaceId, "isReadCurrent");
      const trainingCurrent = () => isHeadlessReadCurrent(originalGrantCurrent);
      const isCurrent = () => imageSourcesCurrent() && admits(initialGrant, registeredClientId, workspaceId, usesWorkspace() || usesImages() || allowAssetPlanChanges || allowAssetDraftChanges || allowAssetDraftTransitions || allowSystemDesignChanges || allowSystemBuilds || allowSystemTests || allowSystemReleases || allowSystemOperations || preparesTraining || readsTraining || preparesTrainingSave || readsTrainingSave ? trainingCurrent : undefined) &&
        (!(preparesModel || preparesModelSave || readsModel) || initialGrant.modelSourceRead === true && isHeadlessReadCurrent(readCurrent)) &&
        (!(preparesTraining || readsTraining || preparesTrainingSave || readsTrainingSave) || isHeadlessReadCurrent(readCurrent)) &&
        (!(usesWorkspace() || usesImages() || allowAssetPlanChanges || allowAssetDraftChanges || allowAssetDraftTransitions || allowSystemDesignChanges || allowSystemBuilds || allowSystemTests || allowSystemReleases || allowSystemOperations || preparesTrainingSave || readsTrainingSave) || isHeadlessReadCurrent(readCurrent) && saveReadGrants.current()) && imageSourcesCurrent();
      const saveCurrent = () => isCurrent() && isHeadlessReadCurrent(readCurrent) && saveReadGrants.current() && imageSourcesCurrent();
      const savesFile = request.operation === "plan.submit" &&
        request.proposal.requests.some(step => step.operation === "data.save-local-source" || step.operation === "data.save-provider-source" ||
            step.operation === "data.prepare-local-dataset" || step.operation === "data.save-prepared-dataset" ||
            step.operation === "context.generate-pack" || step.operation === "context.generate-rag" || step.operation === "context.save-result");
      const usesModel = request.operation === "plan.submit" && request.proposal.requests.some(step => step.operation === "context.generate-rag" || step.operation === "context.query");
      const canUse = async () => {
        if (!isCurrent()) return false;
        const grant = await getCurrentGrant();
        if (workspaceActions || usesImages() || allowTrainingSave || allowAssetPlanChanges || allowAssetDraftChanges || allowAssetDraftTransitions || allowSystemDesignChanges || allowSystemBuilds || allowSystemTests || allowSystemReleases || allowSystemOperations) saveReadGrants.retain(grant);
        const freshTrainingCurrent = strictPlans ? captureHeadlessTrainingMethod<() => boolean>(grant, "isCurrent") : undefined;
        return admits(grant, registeredClientId, workspaceId,
          usesWorkspace() || usesImages() || allowAssetPlanChanges || allowAssetDraftChanges || allowAssetDraftTransitions || allowSystemDesignChanges || allowSystemBuilds || allowSystemTests || allowSystemReleases || allowSystemOperations || preparesTraining || readsTraining || preparesTrainingSave || readsTrainingSave ? () => isHeadlessReadCurrent(freshTrainingCurrent) : undefined) &&
          (!(preparesModel || preparesModelSave || readsModel) || grant?.modelSourceRead === true) &&
          await authorize(workspaces, authorization, workspaceId, request.operation, savesFile, usesModel,
            preparesModel ? "prepare" : preparesModelSave || readsModel ? "review" : preparesTraining || readsTraining || preparesTrainingSave || readsTrainingSave ? "training" : undefined,
            preparesTraining || readsTraining || preparesTrainingSave || readsTrainingSave, designReadScopes) && isCurrent();
      };
      if (request.target.hostIncarnationId !== hostIncarnationId || !isDesktopHeadlessClientId(registeredClientId)) return forbidden;
      try {
        if (proposesWorkspace && !workspaceActions) return forbidden;
        if (proposesImageGeneration && imageGenerationReview?.allowNew !== true || proposesImageImport && imageImportReview?.allowNew !== true) return forbidden;
        if ((request.operation === "plan.submit" && request.proposal.requests.some(step =>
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
          step.operation === "models.save-download" ? !peekModelReferenceSave :
          step.operation === "models.download" ? !getModelSourcePreview :
          step.operation === "context.query" ? !options.getContextQueryOwner :
          step.operation === "context.save-result" ? !options.peekContextResults :
          step.operation === "context.generate-pack" || step.operation === "context.generate-rag" ? !options.getContextStart :
          step.operation === "data.save-prepared-dataset" ? !options.getDatasetResults :
          step.operation === "data.prepare-local-dataset" ? !options.getDatasetStart :
            (step.operation === "data.save-local-source" || step.operation === "data.save-provider-source") && !getIngestionTasks)) ||
            !await canUse()) return forbidden;
        const target = { hostIncarnationId, fingerprint, scope: {
          organizationId: identity.organizationId, principalId: identity.principalId, workspaceId, registeredClientId,
        } };
        const assets = assetOwner(target, isCurrent);
        const drafts = assetDraftOwner(target, isCurrent);
        const transitions = assetTransitionOwner(target, isCurrent);
        const designs = systemDesignOwner(target, isCurrent);
        const builds = systemBuildOwner(target, isCurrent);
        const trainingPreparation = preparesTraining ? await prepareHeadlessModelTrainingReviews({target,
          requests: request.operation === "plan.submit" ? request.proposal.requests : [], getInputs: getModelTrainingInputs!,
          isCurrent, stillAllowed: canUse}) : undefined;
        if (trainingPreparation && !trainingPreparation.ok) return {ok: false,
          code: trainingPreparation.code === "headless.not-found" ? "headless.stale" : trainingPreparation.code} as const;
        const preparedTraining = trainingPreparation?.ok ? trainingPreparation : undefined;
        const originalTrainingBind = preparedTraining?.bind;
        const bindTraining: BindModelTrainingReviews | undefined = originalTrainingBind ? async (partition, actual, requests, owner) => {
          if (!owner || !isCurrent()) return;
          const bindings = await originalTrainingBind(partition, actual, requests);
          if (!bindings || !isCurrent()) return;
          const metadata = composeOwnedHeadlessTrainingMetadata(owner, rootDirectory,
            createTenantPlacementConfig({mode: "dedicated", organizationId: identity.organizationId}), actual, isCurrent, trainingResourcePolicy);
          return await verifyHeadlessTrainingReviewInputs({...metadata, requests, bindings}) && isCurrent() ? bindings : undefined;
        } : undefined;
        const preparation = preparesModel ? await prepareHeadlessModelDownloadReviews({target,
          requests: request.operation === "plan.submit" ? request.proposal.requests : [], getSource: getModelSourcePreview!,
          isCurrent, stillAllowed: canUse}) : undefined;
        if (preparation && !preparation.ok) return preparation;
        const preparedModels = preparation?.ok ? preparation : undefined;
        const savePreparation = preparesModelSave ? await prepareHeadlessModelReferenceSaveReviews({documents: platform, target,
          requests: request.operation === "plan.submit" ? request.proposal.requests : [], isCurrent, stillAllowed: canUse,
          peekOwner: peekModelReferenceSave!}) : undefined;
        if (savePreparation && !savePreparation.ok) return savePreparation;
        const preparedSaves = savePreparation?.ok ? savePreparation : undefined;
        const trainedSavePreparation = preparesTrainingSave ? await prepareHeadlessModelTrainingSaveReviews({target,
          requests: request.operation === "plan.submit" ? request.proposal.requests : [], isCurrent: saveCurrent, stillAllowed: canUse,
          reviewOriginalTask: selected => reviewTrainingSaveCandidate!(target, selected, saveCurrent)}) : undefined;
        if (trainedSavePreparation && !trainedSavePreparation.ok) return trainedSavePreparation;
        const preparedTrainedSaves = trainedSavePreparation?.ok ? trainedSavePreparation : request.operation === "plan.status" && reviewTrainingSaveCandidate
          ? await prepareStoredHeadlessModelTrainingSaveReviews({documents: platform, target, isCurrent: saveCurrent,
            authorizeOwned: async owner => {
              const repository = createLocalWorkspaceRepository({rootDirectory, documents: owner.forOrganization(identity.organizationId)});
              return saveCurrent() && await authorize(repository, composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: identity}),
                workspaceId, request.operation, false, false, "training", true) && saveCurrent();
            }, reviewOriginalTask: reviewTrainingSaveCandidate}) : undefined;
        const reviews = createStructuredHeadlessPlanReviewRepository(platform, async (owner, actual, action) => {
          if (!isCurrent() || actual.hostIncarnationId !== hostIncarnationId || actual.fingerprint !== fingerprint ||
              actual.scope.organizationId !== identity.organizationId || actual.scope.principalId !== identity.principalId ||
              actual.scope.workspaceId !== workspaceId || actual.scope.registeredClientId !== registeredClientId ||
              action !== (request.operation === "plan.submit" ? "propose" : "read")) return false;
          const documents = owner.forOrganization(identity.organizationId);
          const repository = createLocalWorkspaceRepository({ rootDirectory, documents });
          const policy = composeDesktopWorkspaceAuthorization({ documents: owner, localIdentity: identity });
          if (action === "read" && workspaceActions && await hasStructuredHeadlessWorkspaceActionReview(documents, target)) {
            readsWorkspace = true;
          }
          if (action === "read" && !readsWorkspace) {
            if (getModelTrainingInputs && !await authorize(repository, policy, workspaceId, request.operation, savesFile, usesModel)) return false;
            const modelPermissions = await readStructuredHeadlessPlanModelPermission(documents, target, allowAssetDraftChanges, allowAssetDraftTransitions, allowSystemDesignChanges, allowSystemBuilds, allowSystemTests, allowSystemReleases, allowSystemOperations,
              imageGenerationReview?.source, imageImportReview?.source);
            const savePermissions = !modelPermissions && allowTrainingSave
              ? await readStructuredHeadlessTrainingSavePlanPermission(documents, target, async () => isCurrent()) : undefined;
            const trainingPermissions = !modelPermissions && (!savePermissions || savePermissions.requiresTrainingInputs) && getModelTrainingInputs
              ? await readStructuredHeadlessTrainingPlanPermission(documents, target, async () => isCurrent()) : undefined;
            const permissions = modelPermissions ?? savePermissions ?? trainingPermissions;
            if (!permissions) return false;
            readsImageGeneration = "requiresImageGeneration" in permissions && permissions.requiresImageGeneration === true;
            readsImageImport = "requiresImageImport" in permissions && permissions.requiresImageImport === true;
            if (!isCurrent()) return false;
            designReadScopes = [
              ...("requiresSystemOperation" in permissions && permissions.requiresSystemOperation === true ? HEADLESS_SYSTEM_OPERATION_SCOPES.filter(scope => scope !== "model:read" || permissions.requiresModelRead) : []),
              ...("requiresSystemDesignModelRead" in permissions && permissions.requiresSystemDesignModelRead === true ? ["model:read" as const] : []),
              ...("requiresArtifactRead" in permissions && permissions.requiresArtifactRead === true ? ["artifact:read" as const] : []),
              ...(("requiresSystemBuild" in permissions && permissions.requiresSystemBuild === true || "requiresSystemTest" in permissions && permissions.requiresSystemTest === true || "requiresSystemRelease" in permissions && permissions.requiresSystemRelease === true) ? ["artifact:write" as const,
                ...(permissions.requiresModelRead ? ["model:read"] as const : [])] : []),
            ];
            if (readsImageGeneration || readsImageImport) designReadScopes = [...new Set([...designReadScopes,
              ...(permissions.requiresModelRead ? ["model:read"] as const : []),
              ...(readsImageGeneration && "requiresContextModelRead" in permissions && permissions.requiresContextModelRead === true ? ["artifact:read"] as const : []),
              ...(readsImageImport ? ["artifact:write"] as const : [])])];
            if ("requiresSystemOperation" in permissions && permissions.requiresSystemOperation === true &&
                !await authorize(repository, policy, workspaceId, request.operation, false, false, undefined, false, designReadScopes)) return false;
            if (("requiresSystemBuild" in permissions && permissions.requiresSystemBuild === true || "requiresSystemTest" in permissions && permissions.requiresSystemTest === true || "requiresSystemRelease" in permissions && permissions.requiresSystemRelease === true) &&
                !await authorize(repository, policy, workspaceId, request.operation, false, false, undefined, false, designReadScopes)) return false;
            if ("requiresSystemDesignModelRead" in permissions && permissions.requiresSystemDesignModelRead === true &&
                !await authorize(repository, policy, workspaceId, request.operation, false, false, undefined, false, ["model:read"])) return false;
            if ("requiresArtifactRead" in permissions && permissions.requiresArtifactRead === true &&
                !await authorize(repository, policy, workspaceId, request.operation, false, false, undefined, false, ["artifact:read"])) return false;
            if (savePermissions) {
              readsTrainingSave = true; if (savePermissions.requiresModelSourceRead) readsModel = true;
              if (!preparedTrainedSaves || !saveCurrent()) return false;
              const stored = await readStructuredHeadlessTrainingSavePlanReview(documents, target, async () => saveCurrent());
              if (!stored) return false;
              for (const selected of stored.requests) if (selected.operation === "models.save-training" &&
                !await preparedTrainedSaves.validate(documents, selected)) return false;
            }
            if (trainingPermissions) {
              readsTraining = true; if (trainingPermissions.requiresModelSourceRead) readsModel = true;
              if (!await authorize(repository, policy, workspaceId, request.operation, savesFile, usesModel, "training", true) || !isCurrent()) return false;
              const metadata = composeOwnedHeadlessTrainingMetadata(owner, rootDirectory,
                createTenantPlacementConfig({mode: "dedicated", organizationId: identity.organizationId}), target, isCurrent, trainingResourcePolicy);
              if (!await verifyStoredHeadlessTrainingReviewInputs(metadata)) return false;
            } else if (!savePermissions && permissions.requiresModelWrite) readsModel = true;
          }
          return await authorize(repository, policy, workspaceId, request.operation, savesFile, usesModel,
            preparesModel ? "prepare" : preparesModelSave || readsModel ? "review" : preparesTraining || readsTraining || preparesTrainingSave || readsTrainingSave ? "training" : undefined,
            preparesTraining || readsTraining || preparesTrainingSave || readsTrainingSave, designReadScopes) && isCurrent();
        }, Date.now, async documents => request.operation === "plan.submit" &&
          validateHeadlessPlanSavedSources(documents, workspaceId, request.proposal.requests.filter(step => !(workspaceActions && step.operation === "workspaces.apply-action") && !(imageGenerationReview && step.operation === "models.generate-image") && !(imageImportReview && step.operation === "models.import-images") && !(assets && step.operation === "assets.change-plan") && !(drafts && step.operation === "assets.change-draft") && !(transitions && step.operation === "assets.transition-draft") && !(designs && step.operation === "systems.apply-edits") && !(builds && (step.operation === "systems.request-build" || step.operation === "systems.approve-release")) && !(allowSystemTests && step.operation === "systems.test-build") && !(allowSystemReleases && step.operation === "systems.approve-release") && !(allowSystemOperations && step.operation === "systems.invoke-lifecycle")), isCurrent, async step => {
            const { idempotencyKey: _key, ...selected } = step.input;
            const observed = await readStructuredHeadlessLocalFileSelection(documents, {
              organizationId: identity.organizationId, principalId: identity.principalId, registeredClientId, target: selected,
            });
            if (!observed || !isCurrent()) return false;
            return observed.ok ? true : observed.code === "headless.stale" ? "stale" : false;
          }, async step => {
            if (!getIngestionTasks) return false;
            const { idempotencyKey: _key, ...selected } = step.input;
            const observed = await readStructuredHeadlessProviderFileSelection(documents, {
              organizationId: identity.organizationId, principalId: identity.principalId, registeredClientId, target: selected,
            });
            if (!observed || !isCurrent()) return false;
            return observed.ok ? true : observed.code === "headless.stale" ? "stale" : false;
          }, async selected => {
            if (!options.getDatasetStart) return false;
            const compiled = await compileHeadlessDatasetPlanInputs(rootDirectory, documents, selected,
              target.scope, async () => isCurrent());
            return compiled.ok ? true : compiled.code === "headless.stale" ? "stale" : false;
          }, async selected => {
            if (!options.getDatasetResults) return false;
            const compiled = await compileHeadlessDatasetResultInputs(documents, selected, target.scope,
              options.getDatasetResults, async () => isCurrent());
            return compiled?.review.saveAvailable === true;
          }, async selected => {
            if (!options.getContextStart) return false;
            const compiled = await compileHeadlessContextPlanInputs(rootDirectory, documents, selected,
              target.scope, async () => isCurrent());
            return compiled.ok && compiled.operation === "context.preview-generation" ? true :
              !compiled.ok && compiled.code === "headless.stale" ? "stale" : false;
          }, async selected => {
            const processor = options.peekContextResults?.(); if (!processor) return false;
            const compiled = await compileHeadlessContextResultInputs(documents, target.scope, hostIncarnationId,
              selected.input.taskId, selected.input.reportFingerprint, processor, async () => isCurrent());
            return compiled?.prepared.name === selected.input.name;
          }, async selected => Boolean(options.getContextQueryOwner && await compileHeadlessContextQueryInputs(documents, rootDirectory,
            selected, target.scope, async () => isCurrent())), preparedModels?.validate,
          preparedSaves ? selected => preparedSaves.validate(documents, selected) : undefined, preparedTraining?.validate,
          preparedTrainedSaves ? selected => preparedTrainedSaves.validate(documents, selected) : undefined), Boolean(getIngestionTasks), Boolean(getIngestionTasks), Boolean(options.getDatasetStart), Boolean(options.getDatasetResults),
          Boolean(options.getContextStart), Boolean(options.getContextStart), options.getContextStart
            ? (partition, requests) => compileHeadlessContextModelBindings(rootDirectory, partition, requests, target.scope, async () => isCurrent())
            : undefined, Boolean(options.peekContextResults), Boolean(options.getContextQueryOwner), preparedModels?.bind, Boolean(getModelSourcePreview), Boolean(peekModelReferenceSave),
          {bind: bindTraining, allowStored: Boolean(getModelTrainingInputs)}, {allowNew: allowTrainingSave, allowStored: allowTrainingSave},
          assets ? {allowNew: true, allowStored: true, validate: createOwnedAssetPlanReviewValidation(assets, isCurrent)} : undefined,
          drafts ? {allowNew: true, allowStored: true, validate: createOwnedAssetDraftReviewValidation(drafts, isCurrent)} : undefined,
          transitions ? {allowNew: true, allowStored: true, validate: createOwnedAssetDraftTransitionReviewValidation(transitions, isCurrent)} : undefined,
          designs ? {allowNew: true, allowStored: true, validate: createOwnedSystemDesignReviewValidation(designs.changes, isCurrent)} : undefined,
          builds ? {allowNew: true, allowStored: true, validate: createOwnedSystemBuildReviewValidation(builds.plans, isCurrent)} : undefined,
          allowSystemTests ? {allowNew: true, allowStored: true, validate: testValidation(isCurrent)} : undefined,
          allowSystemReleases ? {allowNew: true, allowStored: true, validate: releaseValidation(isCurrent)} : undefined,
          allowSystemOperations ? {allowNew: true, allowStored: true, validate: operationValidation(isCurrent)} : undefined,
          imageGenerationReview?.source, imageImportReview?.source, workspaceActions?.makeReview(isCurrent));
        const result = request.operation === "plan.submit" ?
          await reviews.propose({ target, isCurrent: () => isCurrent() && (preparedSaves?.isCurrent() ?? true) && (preparedTrainedSaves?.isCurrent() ?? true), proposal: {
            ...request.proposal.scope,
            steps: request.proposal.preview.steps.map(({ operation, input }) => ({ operation, ...input })),
          } }) : await reviews.read({ target, isCurrent });
        if (!await canUse()) return forbidden;
        return projectHeadlessPlanReview(result, fingerprint);
      } catch { return isCurrent() ? unavailable : forbidden; }
    }),
  };
}
