import {captureOriginalHeadlessHostAssembly, type OriginalHeadlessHostAssemblySelection} from "../../shared/composition/originalModelInvocationScope";
import {composeManagedContextManagementFeature} from "./composeManagedContextManagementFeature";
import {composeHeadlessQuestionTemplates, type HeadlessQuestionTemplateScope} from "../../shared/composition/composeHeadlessQuestionTemplates";
import {composeManagedNormalModelAdmission, type ManagedModelAutomationAdmission} from "./composeManagedNormalModelAdmission";
import type {OrdinaryConversationAdmission} from "../../shared/composition/composeOrdinaryConversationInvocation";
import {createWorkspaceId} from "../../../contracts/workspace";
import {composeManagedModelDownloads} from "./composeManagedModelDownloads";
import {composeDeferredSystemOperationNativePorts} from "../../shared/composition/headlessSystemOperationRoot";
import {readSystemWindowEvidenceTarget} from "../../../contracts/headless";
import {createManagedSystemSavedReadAccess} from "./createManagedSystemSavedReadAccess";
import type {SystemWindowSavedContents} from "../../../application/ports/system-builder/system-window-evidence-contents-read.port";
import type {HeadlessSystemOperationNativePorts} from "../../shared/composition/headlessSystemOperationHost";
import {composeHeadlessSystemReleasePreparation, composeHeadlessSystemReleaseTestRead, type OwnedSystemReleaseTestReader} from "../../shared/composition/headlessSystemReleasePreparation";
import {realpath} from "node:fs/promises";
import {composeHeadlessTrainingResources} from "../../shared/composition/composeHeadlessTrainingResources";
import {composeHeadlessModelTrainingStart, type HeadlessTrainingStartConfiguration} from "../../shared/composition/composeHeadlessModelTrainingStart";
import {SHARED_MODEL_STORAGE_DIRECTORY_SETTING_KEY, INITIAL_APPLICATION_SETTING_DEFINITIONS, HEADLESS_MESSAGE_KEY_DEFINITION} from "../../../contracts/settings";
import {createFilesystemHeadlessMessageKeyStore} from "../../../adapters/security/credentials/createFilesystemHeadlessMessageKeyStore";
import {composeManagedMessageKeySettings} from "./composeManagedMessageKeySettings";
import {createManagedConversationRuntime, composeManagedHeadlessConversation} from "./composeManagedHeadlessConversation";
import {guardInstalledPythonRuntimeStartup} from "../../shared/composition/guardInstalledPythonRuntimeStartup";
import { createWorkspaceAssetAuthoringReaders } from "../../../application/services/asset/workspace-asset-authoring-readers";
import {composeHeadlessModelTaskReaders} from "../../shared/composition/headlessModelDownloadTasks";
import {composeManagedHeadlessImageSources} from "./composeManagedHeadlessImageSources";
import {composeManagedHeadlessImageConnection} from "./composeManagedHeadlessImageConnection";
import {composeManagedImageRuntimeStartup} from "./composeManagedImageRuntimeStartup";
import {createOriginalGeneratedImageOutputReader} from "../../../adapters/storage/filesystem/artifact-store/createOriginalGeneratedImageOutputReader";
import { requireManagedComfyUiInstall, resolveComfyUiAutoInstall } from "../../shared/resolveComfyUiAutoInstall";
import {captureControlledServerImageEngineInstallation, type ControlledServerImageEngineInstallation} from "./controlledServerImageEngine";
import { createStructuredAssetDefinitionPublication } from "../../../adapters/persistence/asset-publication";
import { createOwnedTaskReconciler } from "../../shared/createOwnedTaskReconciler";
import { createSystemFoundationInitializationError } from "../../../application/services/asset-packs";
import { shutdownOwnedTasks } from "../../shared/shutdownOwnedTasks";
import {composeManagedFrontierAssistant} from "./composeManagedFrontierAssistant";
import {composeManagedFrontierAssistantForward} from "./composeManagedFrontierAssistantForward";
import {createOriginalHeadlessTrainingTaskOwner} from "../../shared/composition/headlessModelTrainingTasks";
import type {RootInAppFrontierAssistantOptions} from "../../shared/composition/composeInAppFrontierAssistant";
import type {InAppAssistantCaller} from "../../../application/ports/frontier-assistant";
import type {OrganizationRequestContext} from "../../../contracts/organization";
import type {WorkspaceId} from "../../../contracts/workspace";
import {HEADLESS_READ_OPERATIONS} from "../../../contracts/headless";
import {ReadHeadlessSettingsReadinessUseCase} from "../../../application/use-cases/workspace/read-headless-settings-readiness.use-case";
import {ASSISTANT_DEFAULT_MODEL_SETTING, normalizeAssistantModelSelection} from "../../../contracts/settings";
import {createLocalWorkspaceRepository} from "../../../adapters/persistence/workspace";
import {createOrganizationAuthorizationPolicy} from "../../../application/services/security";
import { ImageGenerationTaskAuthorityService } from "../../../application/services/image/image-generation-task-authority.service";
import { WorkspaceAssetAccessService } from "../../../application/services/asset/workspace-asset-access.service";
import { composeWorkspaceSummary } from "../../shared/composition/composeWorkspaceSummary";
import { CountDatasetReviewTargetsUseCase } from "../../../application/use-cases/dataset-review";
import { createStructuredAssetDerivedCustomizationRepository } from "../../../adapters/persistence/asset-authoring/createStructuredAssetDerivedCustomizationRepository";
import { createStructuredAssetStudioAssetDraftRepository } from "../../../adapters/persistence/asset-studio/createStructuredAssetStudioAssetDraftRepository";
import type { ArtifactRepoStoragePort } from "../../../application/ports/storage";
import { execFile as nodeExecFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { cpus, freemem, totalmem } from "node:os";
import { spawnSync } from "node:child_process";
import { promisify } from "node:util";
import {composeOrdinaryImageGeneration, type OrdinaryImageGenerationAdmission} from "../../shared/composition/composeOrdinaryImageGeneration";
import {composeManagedDatasetPreparationFeature} from "./composeManagedDatasetPreparationFeature";
import type {OrdinaryDatasetPreparationAdmission} from "../../shared/composition/composeOrdinaryDatasetPreparation";
import { FinalizeImageGenerationService } from "../../../application/services/image/finalize-image-generation.service";
import { ImageGenerationFinalizationOrchestratorService } from "../../../application/services/image/image-generation-finalization-orchestrator.service";
import {
  createComfyUiHttpClient,
  createComfyUiRuntimeSupervisor,
} from "../../../adapters/runtime/comfyui";
import { createComfyUiRuntimeInstaller } from "../../../adapters/runtime/installer/comfyui/createComfyUiRuntimeInstaller";
import {
  createPythonRuntimeAdapterFoundation,
  createPythonRuntimeTaskRegistryAdapter,
  createPythonParquetDatasetReviewAdapter,
  ensurePythonRuntimeContextDependencies,
  preparePythonRuntimeEnvironment,
  resolvePythonRuntimeLoopbackEndpoint,
  checkPythonRuntimeInstallationAsync,
} from "../../../adapters/runtime/python";
import {
  PYTHON_RUNTIME_CAPABILITY_DATASET_PREPARATION_CONSTRAINED_JSON,
  normalizePythonRuntimeAcceleratorMemoryBytes,
  supportsDatasetPreparationOffload,
  TaskType,
} from "../../../contracts/runtime";
import { createGitRuntimeInstallerAdapter } from "../../../adapters/runtime/installer/git/createGitRuntimeInstallerAdapter";
import { createLocalApplicationSettingsAdapter } from "../../../adapters/persistence/settings";
import { composeManagedAssistantSettings } from "./composeManagedAssistantSettings";
import { createLocalModelRegistryAdapter } from "../../../adapters/persistence/model";
import { createHuggingFaceModelBrowseDetailsAdapter } from "../../../adapters/model/huggingface";
import { createLocalImageAssetRegistryAdapter, createStructuredImageResourceIdentityAdapter } from "../../../adapters/persistence/image";
import {
  createLocalModelCheckpointResolverAdapter,
  createLocalModelFileListerAdapter,
  createLocalContextEmbeddingModelFilesAdapter,
  createLocalGeneratedModelStorageAdapter,
} from "../../../adapters/model/local";
import {
  createLocalUserLibraryAssetRepositoryAdapter,
  createLocalWorkspaceUserLibraryLinkRepositoryAdapter,
} from "../../../adapters/persistence/user-library";
import {
  createLocalAssetDraftRepositoryAdapter,
  createLocalAssetOverrideRepositoryAdapter,
  createLocalAssetRevisionRepositoryAdapter,
  createLocalAuthoredAssetRepositoryAdapter,
} from "../../../adapters/persistence/asset-authoring";
import { createLocalEffectiveAssetProjectionRepositoryAdapter } from "../../../adapters/persistence/effective-asset-projections";
import { createLocalAssetCompositionPlanRepositoryAdapter } from "../../../adapters/persistence/asset-composition";
import { createLocalRuntimeReadinessBindingRepositoryAdapter } from "../../../adapters/persistence/runtime-readiness";
import { createLocalExecutionPlanRepositoryAdapter } from "../../../adapters/persistence/execution-plans";
import { createLocalConversationRepositoryAdapters } from "../../../adapters/persistence/conversations";
import { createLocalExecutionRunRepositoryAdapters } from "../../../adapters/persistence/execution-runs";
import { LinkUserLibraryAssetToWorkspaceUseCase } from "../../../application/use-cases/user-library";
import type { LoggingPort } from "../../../application/ports/logging";
import type { SystemRuntimeDatabaseLifecyclePort } from "../../../application/ports/system-deployment";
import type { OrganizationRequestContextProviderPort } from "../../../application/ports/organization";
import type { WorkspaceOperationAuthorizationPort } from "../../../application/ports/security";
import {
  AuthorizeApplicationSettingMutationService,
  AuthorizeProviderRepositoryCreationService,
  AuthorizeWorkspaceOperationService,
  type AuthorizeOperationService,
} from "../../../application/services/security";
import { createDefaultDatasetQualityPolicyProvider } from "../../../application/services/dataset-preparation";
import { DatasetVersionFinalizationService } from "../../../application/services/dataset-version";
import { createStructuredDatasetVersionRepository } from "../../../adapters/persistence/dataset-version";
import { createStructuredIngestionFilePublicationRepository } from "../../../adapters/persistence/ingestion";
import { composeIngestionAcquisitionRepository } from "../../shared/composition/composeIngestionAcquisitionRepository";
import { createSha256DatasetVersionHasher } from "../../../adapters/storage/dataset-version";
import { createFilesystemIngestionCheckpointStorage } from "../../../adapters/storage/ingestion-checkpoint";
import {
  GovernedIngestionTaskUseCases,
  IngestionFilePublicationService,
  GovernedWebsiteIngestionUseCases,
} from "../../../application/use-cases/ingestion-acquisition";
import type { ApplicationRequestContext } from "../../../application/ports";
import type { IngestionTaskTransportCommand } from "../../../contracts/ingestion";
import {
  createContractError,
  createFailureResult,
} from "../../../contracts/shared";
import { SystemArtifactIdFactory } from "../../../domain/artifact";
import {
  BrowseArtifactsUseCase,
  BrowseHuggingFaceDatasetParquetFilesUseCase,
  BrowseHuggingFaceNamespaceDatasetsUseCase,
  HasArtifactInRepoUseCase,
  ImportHuggingFaceFilesUseCase,
  LocalizeArtifactFromRepoUseCase,
  PublishArtifactToRepoUseCase,
  ReadArtifactContentUseCase,
  ReadArtifactDetailUseCase,
  RegisterArtifactFromRepoUseCase,
  StoreArtifactInRepoUseCase,
  StoreArtifactUploadUseCase,
  VerifyImportedArtifactSourceBackingUseCase,
  VerifyPublishedArtifactBackingUseCase,
  DeleteRegisteredArtifactUseCase,
  IngestWebsitePageUseCase,
  IngestWebsitePagesBatchUseCase,
  FinalizeGeneratedOutputAsAssetUseCase,
  ImportExternalRepositoryObjectAsAssetUseCase,
  BrowseModelsUseCase,
  GetModelDetailsUseCase,
  LocalizeExternalRepositoryObjectAsAssetUseCase,
  ListModelsUseCase,
  ListModelFilesUseCase,
  SaveModelReferenceUseCase,
  DownloadModelUseCase,
  ModelDownloadTasksUseCase,
  UpdateModelRecordUseCase,
  DeleteModelRecordUseCase,
  ListSettingsDefinitionsUseCase,
  ReadSettingsUseCase,
  UpdateSettingUseCase,
  ClearSettingUseCase,
  RegisterResourceBackedViewAsAssetInstanceUseCase,
  CreateAssetDraftUseCase,
  CreateAssetOverrideUseCase,
  CreateWorkspaceAuthoredAssetUseCase,
  DisableAssetOverrideUseCase,
  PublishAssetDraftUseCase,
  UpdateAssetDraftUseCase,
  UpdateAssetOverrideUseCase,
  AddProjectionToCompositionPlanUseCase,
  ArchiveAssetCompositionPlanUseCase,
  ConnectCompositionNodesUseCase,
  CreateAssetCompositionPlanUseCase,
  DisconnectCompositionNodesUseCase,
  ListAssetCompositionPlansUseCase,
  ReadAssetCompositionPlanUseCase,
  RemoveProjectionFromCompositionPlanUseCase,
  UpdateAssetCompositionPlanUseCase,
  ValidateAssetCompositionPlanUseCase,
  CompareDatasetVersionsUseCase,
  ListDatasetVersionsUseCase,
  ReadDatasetVersionUseCase,
  ListDatasetReviewTargetsUseCase,
  ReadDatasetReviewPageUseCase,
  RejectDatasetReviewRowUseCase,
  EditDatasetReviewRowUseCase,
  PrepareTrainingDatasetFromArtifactsUseCase,
  ResolveApprovedContextEmbeddingModelUseCase,
  PublishDatasetVersionUseCase,
  ReadDatasetVersionReproductionUseCase,
} from "../../../application/use-cases";
import { createRuntimeTaskRegistryRouter } from "../../../adapters/runtime/createRuntimeTaskRegistryRouter";
import {
  createLogger,
  type StructuredLogSink,
} from "../../../adapters/observability/logging";
import { createArtifactRepoStorageAdapter } from "../../../adapters/storage/artifact-repo";
import {composeManagedHeadlessAssetDraftArtifacts, composeManagedHeadlessSystemReleaseArtifacts} from "./composeManagedHeadlessAssetDraftArtifacts";
import {
  createFilesystemArtifactBrowserReadAdapter,
  createFilesystemArtifactContentRetrievalAdapter,
  createFilesystemArtifactObjectStorageAdapter,
  createFilesystemContextResultByteStorageAdapter,
  createFilesystemContextResultOutputSourceAdapter,
  createFilesystemIngestionFileByteStorageAdapter,
  createFilesystemGeneratedImagePersistenceAdapter,
  createLocalArtifactCatalogPersistenceAdapter,
  createLocalArtifactStorageBindingAdapter,
} from "../../../adapters/storage/filesystem";
import {
  createHuggingFaceArtifactRepoStorageAdapter,
  type CreateHuggingFaceArtifactRepoStorageAdapterOptions,
  type HuggingFaceFetchImplementation,
} from "../../../adapters/storage/huggingface";
import {
  deleteContainedFile,
  writeContainedFile,
} from "../../../adapters/filesystem-security";
import type { ProviderCredentialStatus, SecurityScope } from "../../../contracts/security";
import { composeServerProviderCredentials } from "./composeServerProviderCredentials";
import { createRuntimePreparedModelCheckpointResolver } from "../../shared/createRuntimePreparedModelCheckpointResolver";
import {
  createWebsiteHtmlAcquisitionPort,
  GovernedWebsiteCaptureAdapter,
} from "../../../adapters/ingestion";
import {
  registerExpressApi,
  type RegisterExpressApiDependencies,
} from "../../../adapters/transport/api-express/registerExpressApi";
import {
  createLoggingConfig,
  type LoggingConfig,
} from "../../../contracts/config";
import type { LogLevel, LogVerbosity } from "../../../contracts/logging";
import {
  buildComfyUiManagedPythonExecutablePath,
  type ComfyUiPythonEnvironmentMode,
} from "../../../adapters/runtime/comfyui/comfyUiPythonEnvironment";
import type { ComfyUiRuntimeDeviceMode } from "../../../adapters/runtime/comfyui/createComfyUiRuntimeSupervisor";
import { RUNTIME_TORCH_CUDA_WHEEL_INDEX_URL_SETTING_KEY } from "../../../contracts/settings";
import { RuntimeCapabilityGuardService } from "../../../application/services/runtime/runtime-capability-guard.service";
import { createServerRuntimeReadinessService } from "./composeServerRuntimeReadiness";
import { createServerImageGenerationRuntimeTaskRegistry } from "./composeServerImageGenerationRuntimeTaskRegistry";
import {
  composeInternalAssetRegistry,
  type InternalAssetRegistryComposition,
} from "../../shared/composition/composeInternalAssetRegistry";
import { composeResourceBackedViewProviders } from "../../shared/composition/composeResourceBackedViewProviders";
import type { AssetCustomizationTargetReaderPort } from "../../../application/ports/asset-authoring";
import { WorkspaceAssetAuthoringReadModelService } from "../../../application/services/asset/workspace-asset-authoring-read-model.service";
import { WorkspaceAssetCompositionReadModelService } from "../../../application/services/asset/workspace-asset-composition-read-model.service";
import { composeExecutionPlanServices } from "../../shared/composition/composeExecutionPlanServices";
import { composeConversationExecutionServices } from "../../shared/composition/composeConversationExecutionServices";
import {
  createConversationWorkflowHandler,
  createSystemDataWorkflowHandler,
  createSystemDeploymentWorkflowHandler,
  createSystemReviewWorkflowHandler,
} from "../../../application/services/system-run-workflow";
import { composeSystemRunWorkflow } from "../../shared/composition/composeSystemRunWorkflow";
import {HeadlessWorkflowMetadataUseCase} from "../../../application/use-cases/system-run-workflow/headless-workflow-metadata.use-case";
import {HeadlessConversationStatusUseCase} from "../../../application/use-cases/system-run-workflow/headless-conversation-status.use-case";
import {
  createPythonConversationalRuntimeAdapterCatalog,
  createPythonConversationalRuntimeGuard,
  createPythonConversationalTextGenerationInvocationAdapter,
} from "../../../adapters/runtime/conversational-text-generation";
import type { StructuredDocumentStore } from "../../../adapters/persistence/shared";
import {
  createFilesystemSystemRuntimePostgresCredentialStore,
  createManagedPostgresSystemRuntimeDatabaseAdapter,
  type SystemRuntimeStructuredDataSessionProvider,
} from "../../../adapters/persistence/system-runtime";
import { resolvePostgresPoolConfig } from "../../../adapters/persistence/postgres";
import { createStructuredAssetPackageRepository } from "../../../adapters/persistence/asset-package";
import { createAssetImplementationArtifactAdapter } from "../../../adapters/storage/asset-implementation";
import {
  createSha256SystemBuildHasher,
  createSystemBuildArtifactAdapter,
} from "../../../adapters/storage/system-build";
import { composeAssetImplementationKernel } from "../../shared/composition/composeAssetImplementationKernel";
import { composeAssetPackageLifecycle } from "../../shared/composition/composeAssetPackageLifecycle";
import { composeAssetStudioWorkflow } from "../../shared/composition/composeAssetStudioWorkflow";
import { composeAssetDerivedCustomization } from "../../shared/composition/composeAssetDerivedCustomization";
import { composeSystemBuilder } from "../../shared/composition/composeSystemBuilder";
import { composeManagedSavedState } from "./composeManagedSavedState";
import { composeManagedAgentReads } from "./composeManagedAgentReads";
import { composeManagedBrowserConsent } from "./composeManagedBrowserConsent";
import { composeManagedBrowserPresentationResources } from "./composeManagedBrowserPresentationResources";
import {isUiContextPresentationIntent, isUiDataPresentationIntent, isUiModelPresentationIntent, readHeadlessAssetWindowTarget} from "../../../contracts/headless";
import {composeHeadlessModelPresentation} from "../../shared/composition/headlessModelPresentation";
import {composeHeadlessDataPresentation} from "../../shared/composition/headlessDataPresentation";
import {composeHeadlessContextPresentation} from "../../shared/composition/headlessContextPresentation";
import { composeManagedHeadlessAuthoring } from "./composeManagedHeadlessAuthoring";
import { composeManagedHeadlessPlanReview } from "./composeManagedHeadlessPlanReview";
import { ReadHeadlessDatasetMetadataUseCase } from "../../../application/use-cases/dataset-version/headless-dataset-metadata.use-case";
import { composeManagedHeadlessPlanApprovals } from "./composeManagedHeadlessPlanApprovals";
import {composeManagedHeadlessUserInput} from "./composeManagedHeadlessUserInput";
import type { HeadlessHostIncarnationId } from "../../../contracts/headless";
import type { TenantPlacementConfig } from "../../../contracts/config";
import { composeSystemBuild, type ComposeSystemBuildOptions } from "../../shared/composition/composeSystemBuild";
import { composeSystemData, createManagedSystemDataPrincipal } from "../../shared/composition/composeSystemData";
import { composePublishedSystemForms } from "../../shared/composition/composePublishedSystemForms";
import { createStructuredOrganizationRepositories } from "../../../adapters/persistence/organization";
import { composeSystemReview } from "../../shared/composition/composeSystemReview";
import {
  composeSystemDeployment,
  createDefaultSystemDeploymentPolicy,
} from "../../shared/composition/composeSystemDeployment";
import { createTrustedSystemDeploymentRuntimeAdapter } from "../../../adapters/runtime/system-deployment";
import { SystemDeploymentReleaseBindingService } from "../../../application/services/system-deployment";
import { normalizeSystemRuntimeInstanceId } from "../../../contracts/system-deployment";
import type { AssetImplementationDeploymentProfile } from "../../../contracts/asset-implementation";
import type {
  AssetMutationCommandBase,
  AssetMutationResult,
} from "../../../contracts/asset";
import { AssetMutationWorkspaceGuardService } from "../../../application/services/asset";

const PYTHON_RUNTIME_WORKER_RELATIVE_PATH = join(
  "modules",
  "adapters",
  "runtime",
  "python",
  "worker",
);
const execFile = promisify(nodeExecFile);

function parseNumberEnv(
  value: string | undefined,
  name: string,
): number | undefined {
  const normalized = value?.trim();
  if (!normalized) return undefined;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0)
    throw new Error(`${name} must be a positive number.`);
  return parsed;
}

function isPosixAbsolutePath(value: string): boolean {
  return value.startsWith("/") && !value.startsWith("//");
}

function resolveHostPath(value: string): string {
  return isPosixAbsolutePath(value)
    ? value.replace(/\/+$/, "") || "/"
    : resolve(value);
}

function joinHostPath(root: string, ...segments: string[]): string {
  return isPosixAbsolutePath(root)
    ? [root.replace(/\/+$/, ""), ...segments].filter(Boolean).join("/")
    : join(root, ...segments);
}

export function resolveServerPythonRuntimeWorkerDirectory(
  input: {
    configuredWorkerDirectory?: string;
    cwd?: string;
    initCwd?: string;
    startDirectory?: string;
    exists?: (path: string) => boolean;
  } = {},
): string {
  const exists = input.exists ?? existsSync;
  const configured = input.configuredWorkerDirectory?.trim();
  if (configured) {
    return isAbsolute(configured)
      ? configured
      : resolve(input.cwd ?? process.cwd(), configured);
  }

  const candidates: string[] = [];
  const seedDirectories = [
    input.cwd ?? process.cwd(),
    input.initCwd ?? process.env.INIT_CWD,
    input.startDirectory,
  ].filter(
    (value): value is string =>
      typeof value === "string" && value.trim().length > 0,
  );

  for (const seedDirectory of seedDirectories) {
    let cursor = resolve(seedDirectory);
    while (true) {
      candidates.push(resolve(cursor, PYTHON_RUNTIME_WORKER_RELATIVE_PATH));
      const parent = dirname(cursor);
      if (parent === cursor) {
        break;
      }
      cursor = parent;
    }
  }

  if (candidates.length === 0) {
    candidates.push(resolve(PYTHON_RUNTIME_WORKER_RELATIVE_PATH));
  }

  return candidates.find((candidate) => exists(candidate)) ?? candidates[0];
}
export interface ComposeServerHostLoggingOptions {
  verbosity?: string;
  fallbackVerbosity?: LogVerbosity;
  level?: LogLevel;
  includeDiagnostics?: boolean;
}

export interface ComposeServerHostArtifactRepoOptions {
  huggingFaceAccessToken?: string;
  huggingFaceTokenConfigFilePath?: string;
  providerCredentialRootDirectory?: string;
  huggingFaceCredentialMigrationOrganizationId?: string;
  huggingFaceFetchImplementation?: HuggingFaceFetchImplementation;
  huggingFaceHubClient?: CreateHuggingFaceArtifactRepoStorageAdapterOptions["hubClient"];
}

export interface ComposeServerHostOptions {
  persistence?: {
    /** Deployment-local configuration and explicit legacy/unassigned records. */
    documents: StructuredDocumentStore;
    /** Organization-owned feature data; managed hosts must provide a context-required adapter. */
    organizationDocuments?: StructuredDocumentStore;
  };
  organizationContextProvider?: OrganizationRequestContextProviderPort;
  organizationAuthorizer?: Pick<AuthorizeOperationService, "execute">;
  managedSavedState?: {
    readonly listActiveSystems: Parameters<typeof composeManagedSavedState>[0]["listActiveSystems"];
    readonly authorize: Pick<AuthorizeOperationService, "execute">;
  };
  originalModelDownloads?: {readonly placement: TenantPlacementConfig};
  /** Trusted host selection, separate from API/settings and global activation. */
  ordinaryModelAutomationAdmission?: ManagedModelAutomationAdmission;
  /** Trusted original shared chat/normal assembly, never a public request. */
  headlessHostAutomation?: OriginalHeadlessHostAssemblySelection;
  ordinaryImageGenerationAdmission?: OrdinaryImageGenerationAdmission;
  ordinaryDatasetPreparationAdmission?: OrdinaryDatasetPreparationAdmission;
  managedHeadlessAgent?: { readonly placement: TenantPlacementConfig; readonly browserObservationAuthorizer?: AuthorizeOperationService;
    readonly planReviewClientId?: string; readonly modelSourceRead?: true; readonly conversation?: true; readonly workspaceActions?: true };
  env?: NodeJS.ProcessEnv;
  logging?: ComposeServerHostLoggingOptions;
  logSink?: StructuredLogSink;
  now?: () => string;
  artifactRepo?: ComposeServerHostArtifactRepoOptions;
  restartServer?: () => void | Promise<void>;
  settings?: {
    localSettingsFilePath?: string;
  };
  runtimeDatabases?: ServerSystemRuntimeDatabaseAdapter;
  /** Trusted nonproduction ordinary-start seam; installed-only starts never use it. */
  pythonRuntimeEnvironmentPreparer?: ServerPythonRuntimeEnvironmentPreparer;
  /** Trusted test-only installed engine; never selected by API, Settings or env. */
  controlledImageEngineInstallation?: ControlledServerImageEngineInstallation;
}

export type ServerPythonRuntimeEnvironmentPreparer = NonNullable<
  Parameters<typeof createPythonRuntimeAdapterFoundation>[0]["supervisor"]["prepareRuntimeEnvironment"]
>;

export type ServerSystemRuntimeDatabaseAdapter =
  SystemRuntimeDatabaseLifecyclePort &
    SystemRuntimeStructuredDataSessionProvider & {
      closeAll(): Promise<void>;
    };

export function resolveServerSystemDeploymentProfile(
  env: NodeJS.ProcessEnv = process.env,
): AssetImplementationDeploymentProfile {
  return env.DEPLOYMENT_SHAPE?.trim().toLowerCase() === "cloud"
    ? "cloud-server"
    : "campus-server";
}

export interface RegisterServerApiOptions {
  app: RegisterExpressApiDependencies["app"];
  storageRootDirectory: string;
  runtimeRootDirectory?: string;
}

export type ServerComfyUiInstallRootSource =
  "SERVER_RUNTIME_ROOT" | "default-server-runtime-root" | "controlled-test-installation";
export type ServerComfyUiLaunchPythonExecutableSource =
  "ambient" | "managed-venv" | "skip-python-setup";
export type ServerPythonRuntimeMode = "worker-sidecar";
export type ServerPythonRuntimeRootSource =
  "SERVER_RUNTIME_ROOT" | "default-server-runtime-root";

function normalizeComfyUiRuntimeDeviceMode(
  value: string | undefined,
): ComfyUiRuntimeDeviceMode | undefined {
  const normalized = value?.trim().toLowerCase();
  if (!normalized || normalized === "undefined") return undefined;
  if (
    normalized === "auto" ||
    normalized === "cpu" ||
    normalized === "directml" ||
    normalized === "cuda"
  )
    return normalized;
  return undefined;
}

function normalizeServerImageGenerationRuntimeMode(
  value: string | undefined,
): ComfyUiRuntimeDeviceMode | undefined {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) return undefined;
  if (normalized === "nvidia") return "cuda";
  if (normalized === "amd" || normalized === "intel") return "directml";
  return normalizeComfyUiRuntimeDeviceMode(normalized);
}

function isRecoverableCudaTorchInstallFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /cuda torch|cuda-torch|no space left on device|errno 28/i.test(
    message,
  );
}

function parseBooleanEnvFlag(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

function extensionForImageReference(mediaType: string | undefined): string {
  const media = mediaType?.trim().toLowerCase();
  if (media === "image/jpeg") return ".jpg";
  if (media === "image/webp") return ".webp";
  if (media === "image/png") return ".png";
  throw new Error("Reference image media type must be PNG, JPEG, or WebP.");
}

function hasReferenceImageSignature(
  mediaType: string,
  bytes: Uint8Array,
): boolean {
  if (mediaType === "image/png") {
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    return (
      bytes.byteLength >= signature.length &&
      signature.every((value, index) => bytes[index] === value)
    );
  }
  if (mediaType === "image/jpeg") {
    return (
      bytes.byteLength >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff
    );
  }
  if (mediaType === "image/webp") {
    return (
      bytes.byteLength >= 12 &&
      new TextDecoder().decode(bytes.subarray(0, 4)) === "RIFF" &&
      new TextDecoder().decode(bytes.subarray(8, 12)) === "WEBP"
    );
  }
  return false;
}

function parseServerComfyUiPort(env: NodeJS.ProcessEnv): number {
  const raw = env.SERVER_COMFYUI_PORT?.trim();
  if (!raw) return 8189;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(
      "SERVER_COMFYUI_PORT must be an integer between 1 and 65535.",
    );
  }
  return port;
}

function classifyPythonRuntimeSupervisorLogLevel(
  eventType: string,
  source?: unknown,
): "info" | "warn" | "error" {
  if (eventType === "process-error" || eventType === "startup-timeout") {
    return "error";
  }
  if (eventType === "process-exit" || source === "stderr") {
    return "warn";
  }
  return "info";
}

export function resolveServerComfyUiPythonEnvironmentMode(
  env: NodeJS.ProcessEnv = process.env,
): {
  pythonEnvironmentMode: ComfyUiPythonEnvironmentMode;
  invalidValue?: string;
} {
  const raw = env.COMFYUI_PYTHON_ENVIRONMENT_MODE?.trim();
  const normalized = raw?.toLowerCase();
  if (!normalized) return { pythonEnvironmentMode: "managed-venv" };
  if (normalized === "managed-venv" || normalized === "ambient")
    return { pythonEnvironmentMode: normalized };
  return { pythonEnvironmentMode: "managed-venv", invalidValue: raw };
}

export function resolveServerComfyUiLaunchPythonExecutable(input: {
  installRoot: string;
  basePythonCommand: string;
  pythonEnvironmentMode: ComfyUiPythonEnvironmentMode;
  skipPythonSetup: boolean;
  platform?: NodeJS.Platform;
}): {
  launchPythonExecutable: string;
  source: ServerComfyUiLaunchPythonExecutableSource;
} {
  if (input.pythonEnvironmentMode === "ambient") {
    return {
      launchPythonExecutable: input.basePythonCommand,
      source: "ambient",
    };
  }
  if (input.skipPythonSetup) {
    return {
      launchPythonExecutable: input.basePythonCommand,
      source: "skip-python-setup",
    };
  }
  return {
    launchPythonExecutable: isPosixAbsolutePath(input.installRoot)
      ? joinHostPath(
          input.installRoot,
          ".venv",
          (input.platform ?? process.platform) === "win32" ? "Scripts" : "bin",
          (input.platform ?? process.platform) === "win32"
            ? "python.exe"
            : "python",
        )
      : buildComfyUiManagedPythonExecutablePath({
          installRoot: input.installRoot,
          platform: input.platform,
        }),
    source: "managed-venv",
  };
}

export function resolveServerComfyUiRuntimeDeviceMode(
  env: NodeJS.ProcessEnv = process.env,
  requestedRuntimeMode?: string,
): ComfyUiRuntimeDeviceMode {
  return (
    normalizeComfyUiRuntimeDeviceMode(
      env.COMFYUI_RUNTIME_DEVICE_MODE ?? env.COMFYUI_ACCELERATOR,
    ) ??
    normalizeServerImageGenerationRuntimeMode(requestedRuntimeMode) ??
    "cpu"
  );
}

export function resolveServerRuntimeRootDirectory(input: {
  env?: NodeJS.ProcessEnv;
  runtimeRootDirectory: string;
}): {
  runtimeRootDirectory: string;
  source: "SERVER_RUNTIME_ROOT" | "default-server-runtime-root";
} {
  const env = input.env ?? process.env;
  const configured = env.SERVER_RUNTIME_ROOT?.trim();
  if (configured) {
    return {
      runtimeRootDirectory: resolve(configured),
      source: "SERVER_RUNTIME_ROOT",
    };
  }
  return {
    runtimeRootDirectory: resolveHostPath(input.runtimeRootDirectory),
    source: "default-server-runtime-root",
  };
}

export function resolveServerComfyUiInstallRoot(input: {
  env?: NodeJS.ProcessEnv;
  runtimeRootDirectory: string;
}): { installRoot: string; source: ServerComfyUiInstallRootSource } {
  const env = input.env ?? process.env;
  const runtime = resolveServerRuntimeRootDirectory({
    env,
    runtimeRootDirectory: input.runtimeRootDirectory,
  });
  return {
    installRoot: joinHostPath(
      runtime.runtimeRootDirectory,
      "runtime-installs",
      "comfyui",
    ),
    source: runtime.source,
  };
}

export interface ServerHostComposition {
  loggingPort: LoggingPort;
  loggingConfig: LoggingConfig;
  artifactRepoStorage: ArtifactRepoStoragePort;
  getHuggingFaceTokenStatus: () => Promise<ProviderCredentialStatus>;
  setHuggingFaceToken: (token: string) => Promise<ProviderCredentialStatus>;
  clearHuggingFaceToken: () => Promise<ProviderCredentialStatus>;
  registerApi: (options: RegisterServerApiOptions) => void;
  waitForAssetFoundation: () => Promise<void>;
  getManagedSavedState: () => ReturnType<typeof composeManagedSavedState> | undefined;
  getManagedBrowserConsent: () => (ReturnType<typeof composeManagedBrowserConsent> & {readonly hostIncarnationId: HeadlessHostIncarnationId}) | undefined;
  getFrontierAssistant: () => ReturnType<typeof composeManagedFrontierAssistant> | undefined;
  getManagedHeadlessAgent: () => {
    readonly hostIncarnationId: HeadlessHostIncarnationId;
    readonly workflowReads?: true;
    readonly read: ReturnType<typeof composeManagedAgentReads>;
    readonly author: ReturnType<typeof composeManagedHeadlessAuthoring>["execute"];
    readonly userInput?: NonNullable<ReturnType<typeof composeManagedHeadlessUserInput>>["execute"];
    readonly conversation?: ReturnType<typeof composeManagedHeadlessConversation>["execute"];
    readonly imageActions?: Pick<NonNullable<ReturnType<typeof composeManagedHeadlessImageConnection>>,"getOperations"|"execute"|"runStep">;
    readonly planReview?: ReturnType<typeof composeManagedHeadlessPlanReview> & {
      readonly allowModelDownload?: true; readonly allowModelReferenceSave?: true;
      readonly allowModelTraining?: true; readonly allowModelTrainingSave?: true;
      readonly allowModelImageGeneration?: true; readonly allowModelImageImport?: true;
      readonly allowAssetPlanChanges?: boolean;
      readonly allowAssetDraftChanges?: boolean;
      readonly allowAssetDraftTransitions?: boolean;
      readonly allowSystemDesignChanges?: boolean;
      readonly allowSystemBuilds?: boolean;
      readonly allowSystemTests?: boolean;
    };
  } | undefined;
  closeRuntimeDatabases: () => Promise<void>;
  shutdownBackgroundTasks: () => Promise<void>;
  getInternalAssetRegistry: () => InternalAssetRegistryComposition | undefined;
}

export {
  createServerRuntimeReadinessService,
  type CreateServerRuntimeReadinessServiceOptions,
} from "./composeServerRuntimeReadiness";

export function composeServerHost(
  options: ComposeServerHostOptions = {},
): ServerHostComposition {
  const controlledImageEngineInstallation = captureControlledServerImageEngineInstallation(options);
  const comfyUiAutoInstall = resolveComfyUiAutoInstall(options.env ?? process.env);
  const pythonRuntimeEnvironmentPreparer = options.pythonRuntimeEnvironmentPreparer;
  if (pythonRuntimeEnvironmentPreparer !== undefined) {
    if ((options.env ?? process.env).NODE_ENV === "production" || process.env.NODE_ENV === "production") {
      throw new Error("The controlled runtime preparation seam is unavailable in production.");
    }
    if (typeof pythonRuntimeEnvironmentPreparer !== "function") {
      throw new TypeError("Controlled runtime preparation must be a function.");
    }
  }
  const loggingConfig = createLoggingConfig({
    verbosity: options.logging?.verbosity,
    fallbackVerbosity: options.logging?.fallbackVerbosity,
    level: options.logging?.level,
    includeDiagnostics: options.logging?.includeDiagnostics,
  });

  const loggingPort = createLogger({
    config: loggingConfig,
    host: "server",
    component: "server-host",
    sink: options.logSink,
    now: options.now,
  });
  const legacyTokenFilePath =
    options.artifactRepo?.huggingFaceTokenConfigFilePath ??
    "/tmp/ai-system-builder/server/hugging-face-token.json";
  const providerCredentials = composeServerProviderCredentials({
    organizationContext: options.organizationContextProvider,
    organizationAuthorizer: options.organizationAuthorizer,
    credentialRootDirectory:
      options.artifactRepo?.providerCredentialRootDirectory,
    legacyTokenFilePath,
    legacyFallbackToken: options.artifactRepo?.huggingFaceAccessToken,
    migrationOrganizationId:
      options.artifactRepo?.huggingFaceCredentialMigrationOrganizationId,
    now: options.now,
    onMigration: ({ provider, organizationId }) =>
      void loggingPort.log({
        timestamp: options.now?.() ?? new Date().toISOString(),
        level: "info",
        verbosity: "normal",
        event: "security.provider-credential.migrated",
        host: "server",
        component: "server-host",
        message: "Migrated an explicitly assigned legacy provider credential.",
        data: { provider, organizationId },
      }),
  });
  const providerRepositoryCreationAuthorization =
    options.organizationContextProvider && options.organizationAuthorizer
      ? new AuthorizeProviderRepositoryCreationService({
          organizationContext: options.organizationContextProvider,
          authorizer: options.organizationAuthorizer,
        })
      : undefined;

  const huggingFaceArtifactRepoStorage =
    createHuggingFaceArtifactRepoStorageAdapter({
      accessTokenProvider: () =>
        providerCredentials.resolveHuggingFaceTokenForUse(),
      fetchImplementation: options.artifactRepo?.huggingFaceFetchImplementation,
      hubClient: options.artifactRepo?.huggingFaceHubClient,
      authorizeRepositoryCreate: providerRepositoryCreationAuthorization
        ? async (request) => {
            try {
              await providerRepositoryCreationAuthorization.authorize(request);
              return true;
            } catch {
              return false;
            }
          }
        : undefined,
    });

  const artifactRepoStorage = createArtifactRepoStorageAdapter({
    providers: [
      {
        provider: "huggingface",
        adapter: huggingFaceArtifactRepoStorage,
      },
    ],
  });

  let internalAssetRegistry: InternalAssetRegistryComposition | undefined;
  let assetFoundationReady: Promise<void> = Promise.resolve();
  let managedSavedState: ReturnType<typeof composeManagedSavedState> | undefined;
  let managedBrowserConsent: ReturnType<ServerHostComposition["getManagedBrowserConsent"]>;
  let frontierAssistant: ReturnType<typeof composeManagedFrontierAssistant> | undefined;
  let headlessUserInput: ReturnType<typeof composeManagedHeadlessUserInput>;
  let managedHeadlessAgent: ReturnType<ServerHostComposition["getManagedHeadlessAgent"]>;
  // Private source composition only. Public/app image consumers opt in later.
  const headlessImageSources = new Set<ReturnType<typeof composeManagedHeadlessImageSources>>();
  const headlessImageConnections = new Set<NonNullable<ReturnType<typeof composeManagedHeadlessImageConnection>>>();
  let headlessSystemBuildOptions: ComposeSystemBuildOptions | undefined;
  let headlessSystemOperationNativePorts: HeadlessSystemOperationNativePorts | undefined;
  let managedConversations: ReturnType<typeof composeManagedHeadlessConversation> | undefined;
  const sharedHeadlessAutomation = captureOriginalHeadlessHostAssembly(options, options.persistence?.documents);
  const hostIncarnationId = sharedHeadlessAutomation?.hostIncarnationId ?? randomUUID() as HeadlessHostIncarnationId;
  let systemRuntimeDatabases = options.runtimeDatabases;

  const headlessBuildOwners = new Set<Pick<ReturnType<typeof composeManagedHeadlessPlanReview>, "closeSystemBuildAdmission" | "waitForSystemBuildIdle">>();
  let shutdownBackgroundTasks: (() => Promise<void>) | undefined;
  let hostRetired = false;
  const normalModelOwners = composeManagedNormalModelAdmission(options, () => !hostRetired, sharedHeadlessAutomation);
  if (sharedHeadlessAutomation && normalModelOwners) sharedHeadlessAutomation.bindOriginalOwners(
    Object.freeze({observeOriginalSettlement: normalModelOwners.observe.bind(normalModelOwners),
      isCurrent: normalModelOwners.profile.isHostCurrent.bind(normalModelOwners.profile)}));
  const ordinaryModelAutomationAdmission = normalModelOwners?.profile;
  const headlessSystemOperationPorts = composeDeferredSystemOperationNativePorts(() => headlessSystemOperationNativePorts, () => !hostRetired);
  let retireBackgroundAdmission: (() => void) | undefined;
  function retireHost() {
    frontierAssistant?.port.stopAdmission();
    frontierAssistant?.port.close();
    headlessUserInput?.close();
    sharedHeadlessAutomation?.stopAdmission();
    for (const connection of headlessImageConnections) connection.closeAdmission();
    for (const source of headlessImageSources) source.closeAdmission();
    for (const owner of headlessBuildOwners) owner.closeSystemBuildAdmission();
    // Retirement is monotonic and precedes every asynchronous startup/cleanup
    // wait. A late resource observation cannot create a new admitting lifetime.
    hostRetired = true;
    managedConversations?.stopAdmission();
    managedBrowserConsent?.close();
    retireBackgroundAdmission?.();
  }
  return {
    loggingPort,
    loggingConfig,
    artifactRepoStorage,
    getHuggingFaceTokenStatus() {
      return providerCredentials.getHuggingFaceTokenStatus();
    },
    setHuggingFaceToken(token: string) {
      return providerCredentials.setHuggingFaceToken(token);
    },
    clearHuggingFaceToken() {
      return providerCredentials.clearHuggingFaceToken();
    },
    getInternalAssetRegistry() {
      return internalAssetRegistry;
    },
    waitForAssetFoundation() {
      return assetFoundationReady;
    },
    getManagedSavedState: () => managedSavedState,
    getManagedBrowserConsent: () => managedBrowserConsent,
    getFrontierAssistant: () => frontierAssistant,
    getManagedHeadlessAgent: () => managedHeadlessAgent,
    async closeRuntimeDatabases() {
      retireHost();
      await assetFoundationReady.catch(() => {});
      managedBrowserConsent?.close();
      await shutdownBackgroundTasks?.();
      await systemRuntimeDatabases?.closeAll();
    },
    async shutdownBackgroundTasks() { retireHost(); await assetFoundationReady.catch(() => {}); managedBrowserConsent?.close(); await shutdownBackgroundTasks?.(); },
    registerApi(registerOptions) {
      if (hostRetired) throw new Error("The original server host is retired.");
      const env = options.env ?? process.env;
      const organizationDocuments =
        options.persistence?.organizationDocuments ??
        options.persistence?.documents;
      const managed = options.managedSavedState;
      const contexts = options.organizationContextProvider;
      const managedDocuments = managed && contexts && options.persistence?.organizationDocuments &&
        options.persistence.documents.runInOwnedTransaction && options.persistence.documents.organizationId === undefined
        ? options.persistence.documents : undefined;
      const messageKeyAuthorizer = options.organizationAuthorizer ?? managed?.authorize;
      const messageKeys = options.managedHeadlessAgent?.conversation === true && managedDocuments && contexts && messageKeyAuthorizer
        ? createFilesystemHeadlessMessageKeyStore(joinHostPath(registerOptions.storageRootDirectory, "secrets", "headless-message-keys"))
        : undefined;
      const defaultRuntimeRootDirectory = joinHostPath(
        dirname(registerOptions.storageRootDirectory),
        "server-runtime",
      );
      if (
        !systemRuntimeDatabases &&
        env.DEPLOYMENT_SHAPE?.trim() &&
        env.DATABASE_URL?.trim()
      ) {
        systemRuntimeDatabases =
          createManagedPostgresSystemRuntimeDatabaseAdapter({
            provisioningConfig: resolvePostgresPoolConfig(env),
            credentials: createFilesystemSystemRuntimePostgresCredentialStore(
              joinHostPath(
                registerOptions.runtimeRootDirectory ??
                  defaultRuntimeRootDirectory,
                "secrets",
              ),
            ),
            now: options.now,
          });
      }
      const legacyApplicationSettings = createLocalApplicationSettingsAdapter({
        definitions: messageKeys ? [...INITIAL_APPLICATION_SETTING_DEFINITIONS, { ...HEADLESS_MESSAGE_KEY_DEFINITION }] : undefined,
        filePath:
          options.settings?.localSettingsFilePath ??
          joinHostPath(
            registerOptions.storageRootDirectory,
            "config",
            "application-settings.json",
          ),
        rootDirectory: registerOptions.storageRootDirectory,
        documents: options.persistence?.documents,
        now: options.now,
      });
      const assistantSettings = process.platform === "win32" && contexts && messageKeyAuthorizer && options.persistence?.organizationDocuments
        && options.persistence.documents.organizationId === undefined && options.persistence.documents.runInOwnedTransaction
        ? composeManagedAssistantSettings({legacySettings: legacyApplicationSettings, legacySecrets: providerCredentials.applicationSecrets,
          organizationContext: contexts, authorizer: messageKeyAuthorizer, documents: options.persistence.documents,
          rootDirectory: registerOptions.storageRootDirectory, now: options.now}) : undefined;
      const applicationSettings = assistantSettings?.settings ?? legacyApplicationSettings;
      const getTrainingResources = options.managedHeadlessAgent && managedDocuments?.publishWithStableReads
        ? composeHeadlessTrainingResources({settings: applicationSettings, rootDirectory: resolve(registerOptions.storageRootDirectory)})
        : undefined;
      const completeRegistration = (headlessTrainingResources: Awaited<ReturnType<ReturnType<typeof composeHeadlessTrainingResources>>>) => {
      if (hostRetired) return Promise.resolve();
      const providerSecrets = assistantSettings?.secrets ?? providerCredentials.applicationSecrets;
      const applicationSecrets = messageKeys && contexts && messageKeyAuthorizer
        ? composeManagedMessageKeySettings({ keys: messageKeys, organizationContext: contexts,
          authorizer: messageKeyAuthorizer, providerSecrets })
        : providerSecrets;
      const readRuntimeSettingString = async (
        key: string,
      ): Promise<string | undefined> => {
        const value = (await applicationSettings.readValues({ keys: [key] }))[0]
          ?.value;
        return typeof value === "string" && value.trim().length > 0
          ? value.trim()
          : undefined;
      };
      const serverRuntimeResolution = resolveServerRuntimeRootDirectory({
        env,
        runtimeRootDirectory:
          registerOptions.runtimeRootDirectory ?? defaultRuntimeRootDirectory,
      });
      const runtimeResolution = controlledImageEngineInstallation ? {
        installRoot: controlledImageEngineInstallation.installRoot,
        source: "controlled-test-installation" as const,
      } : resolveServerComfyUiInstallRoot({
        env,
        runtimeRootDirectory: serverRuntimeResolution.runtimeRootDirectory,
      });
      const basePythonCommand =
        env.COMFYUI_PYTHON_COMMAND?.trim() ||
        (isPosixAbsolutePath(serverRuntimeResolution.runtimeRootDirectory)
          ? "python3"
          : process.platform === "win32"
            ? "python"
            : "python3");
      const {
        pythonEnvironmentMode,
        invalidValue: invalidPythonEnvironmentMode,
      } = resolveServerComfyUiPythonEnvironmentMode(env);
      const skipPythonSetup = parseBooleanEnvFlag(
        env.COMFYUI_SKIP_PYTHON_SETUP,
      );
      const skipPythonValidation = parseBooleanEnvFlag(
        env.COMFYUI_SKIP_PYTHON_VALIDATION,
      );
      const rawRuntimeDeviceMode =
        env.COMFYUI_RUNTIME_DEVICE_MODE ?? env.COMFYUI_ACCELERATOR;
      const normalizedRawRuntimeDeviceMode = rawRuntimeDeviceMode
        ?.trim()
        .toLowerCase();
      if (
        normalizedRawRuntimeDeviceMode &&
        normalizedRawRuntimeDeviceMode !== "undefined" &&
        !normalizeComfyUiRuntimeDeviceMode(rawRuntimeDeviceMode)
      ) {
        throw new Error(
          `Unsupported COMFYUI runtime mode "${rawRuntimeDeviceMode}". Use auto, cpu, directml, or cuda via COMFYUI_RUNTIME_DEVICE_MODE/COMFYUI_ACCELERATOR.`,
        );
      }
      const runtimeDeviceMode = resolveServerComfyUiRuntimeDeviceMode(env);
      const launchPythonResolution = resolveServerComfyUiLaunchPythonExecutable(
        {
          installRoot: runtimeResolution.installRoot,
          basePythonCommand,
          pythonEnvironmentMode,
          skipPythonSetup,
        },
      );
      const pythonRuntimeRoot = joinHostPath(
        serverRuntimeResolution.runtimeRootDirectory,
        "models",
        "huggingface",
      );
      const pythonRuntimeRootSource: ServerPythonRuntimeRootSource =
        serverRuntimeResolution.source;
      const hfHome = env.HF_HOME?.trim() || pythonRuntimeRoot;
      const transformersCache =
        env.TRANSFORMERS_CACHE?.trim() ||
        joinHostPath(pythonRuntimeRoot, "hub");
      const pythonRuntimeEndpoint = resolvePythonRuntimeLoopbackEndpoint({
        env,
        defaultPort: "43111",
      });
      const pythonRuntimeBaseUrl = pythonRuntimeEndpoint.baseUrl;
      const pythonRuntimeWorkerDirectory =
        resolveServerPythonRuntimeWorkerDirectory({
          configuredWorkerDirectory: env.PYTHON_RUNTIME_WORKER_DIR,
          initCwd: env.INIT_CWD,
        });
      const pythonRuntimeCommand =
        env.PYTHON_RUNTIME_COMMAND ??
        (process.platform === "win32" ? "python" : "python3");
      const pythonRuntimeArgs = env.PYTHON_RUNTIME_ARGS?.split(" ").filter(
        Boolean,
      ) ?? ["main.py"];
      if (invalidPythonEnvironmentMode) {
        void loggingPort.log({
          timestamp: new Date().toISOString(),
          level: "warn",
          verbosity: "normal",
          event: "runtime.comfyui.server.configuration",
          host: "server",
          component: "server-host",
          message:
            "Invalid COMFYUI_PYTHON_ENVIRONMENT_MODE value. Falling back to managed-venv.",
          data: {
            invalidComfyUiPythonEnvironmentMode: invalidPythonEnvironmentMode,
            fallbackPythonEnvironmentMode: "managed-venv",
          },
        });
      }
      void loggingPort.log({
        timestamp: new Date().toISOString(),
        level: "info",
        verbosity: "normal",
        event: "runtime.python.server.configuration",
        host: "server",
        component: "server-host",
        message: "Resolved server Python runtime ownership.",
        data: {
          host: "server",
          serverStorageRootDirectory: registerOptions.storageRootDirectory,
          serverRuntimeRootDirectory:
            serverRuntimeResolution.runtimeRootDirectory,
          pythonRuntimeMode: "worker-sidecar" satisfies ServerPythonRuntimeMode,
          pythonRuntimeRootDirectory: pythonRuntimeRoot,
          pythonRuntimeRootSource,
          pythonRuntimeEndpointScope: "loopback",
          pythonRuntimeCommandConfigured: Boolean(env.PYTHON_RUNTIME_COMMAND),
          pythonRuntimeArgsConfigured: Boolean(env.PYTHON_RUNTIME_ARGS),
          taskRegistryOwnership: "server",
        },
      });
      void loggingPort.log({
        timestamp: new Date().toISOString(),
        level: "info",
        verbosity: "normal",
        event: "runtime.comfyui.server.configuration",
        host: "server",
        component: "server-host",
        message: "Resolved server ComfyUI runtime roots.",
        data: {
          serverStorageRootDirectory: registerOptions.storageRootDirectory,
          serverRuntimeRootDirectory:
            serverRuntimeResolution.runtimeRootDirectory,
          comfyUiInstallRoot: runtimeResolution.installRoot,
          comfyUiInstallRootSource: runtimeResolution.source,
          storageRuntimeRootsDistinct:
            resolveHostPath(registerOptions.storageRootDirectory) !==
            serverRuntimeResolution.runtimeRootDirectory,
          autoInstall: comfyUiAutoInstall,
          runtimeDeviceMode,
          pythonEnvironmentMode,
          basePythonCommand,
          launchPythonExecutable: launchPythonResolution.launchPythonExecutable,
          launchPythonExecutableSource: launchPythonResolution.source,
          skipPythonSetup,
          skipPythonValidation,
          installRootSource: runtimeResolution.source,
        },
      });
      void loggingPort.log({
        timestamp: new Date().toISOString(),
        level: "info",
        verbosity: "normal",
        event: "runtime.python.server.paths",
        host: "server",
        component: "server-host",
        message: "Resolved Python runtime cache paths.",
        data: {
          serverPythonRuntimeRootDirectory: pythonRuntimeRoot,
          hfHomeSource: env.HF_HOME?.trim()
            ? "HF_HOME"
            : "SERVER_RUNTIME_ROOT/default-runtime-root",
          transformersCacheSource: env.TRANSFORMERS_CACHE?.trim()
            ? "TRANSFORMERS_CACHE"
            : "SERVER_RUNTIME_ROOT/default-runtime-root",
          taskRegistryOwnership: "server",
          hfHome,
          transformersCache,
        },
      });
      const artifactCatalog = createLocalArtifactCatalogPersistenceAdapter({
        rootDirectory: registerOptions.storageRootDirectory,
        documents: organizationDocuments,
      });
      const artifactBindings = createLocalArtifactStorageBindingAdapter({
        rootDirectory: registerOptions.storageRootDirectory,
        documents: organizationDocuments,
      });
      const storage = createFilesystemArtifactObjectStorageAdapter({
        rootDirectory: registerOptions.storageRootDirectory,
        host: "server",
        logging: loggingPort,
        now: options.now,
        artifactCatalogAppend: artifactCatalog,
        ...(organizationDocuments ? { artifactBindingWrite: artifactBindings } : {}),
        organizationContextProvider: options.organizationContextProvider,
      });
      const artifactBrowserRead = createFilesystemArtifactBrowserReadAdapter({
        rootDirectory: registerOptions.storageRootDirectory,
        artifactCatalogRead: artifactCatalog,
        artifactCatalogAppend: artifactCatalog,
        storage,
        artifactBindingRead: artifactBindings,
        organizationContextProvider: options.organizationContextProvider,
      });
      const artifactMediaViewRetrieval =
        createFilesystemArtifactContentRetrievalAdapter({
          storage,
          artifactCatalogRead: artifactCatalog,
        });

      const workspaceFoundation =
        internalAssetRegistry ??
        composeInternalAssetRegistry({
          rootDirectory: registerOptions.storageRootDirectory,
          now: options.now,
          documents: organizationDocuments,
        });
      internalAssetRegistry = workspaceFoundation;
      const workspaceAuthorization =
        options.organizationAuthorizer && options.organizationContextProvider
          ? new AuthorizeWorkspaceOperationService({
              organizationContext: options.organizationContextProvider,
              authorizer: options.organizationAuthorizer,
            })
          : undefined;
      const assetWorkspaceAccess = new WorkspaceAssetAccessService({ workspaceRepository: workspaceFoundation.workspaceRepositories.workspaceRepository, workspaceAuthorization });
      const systemDeploymentProfile = resolveServerSystemDeploymentProfile(env);
      const headlessLifecycleProfile = {
        id: systemDeploymentProfile,
        label:
          systemDeploymentProfile === "cloud-server"
            ? "Cloud workspace"
            : "Organization server",
        deploymentProfile: systemDeploymentProfile,
        availableCapabilities: [],
        permittedTrustLevels: [
          "system-trusted",
          "organization-approved",
          "workspace-approved",
        ],
        hostApiVersion: "1.0.0",
        toolchainProfile: "ai-system-builder/1.0.0",
      } as const;
      const storeArtifactUploadUseCase = new StoreArtifactUploadUseCase({
        storage,
        logging: loggingPort,
        now: options.now,
        workspaceRepository:
          workspaceFoundation.workspaceRepositories.workspaceRepository,
        workspaceAuthorization,
      });
      const websiteHtmlAcquisition = createWebsiteHtmlAcquisitionPort();
      const ingestWebsitePageUseCase = new IngestWebsitePageUseCase({
        acquisition: websiteHtmlAcquisition,
        storage,
        now: options.now,
      });
      const ingestWebsitePagesBatchUseCase = new IngestWebsitePagesBatchUseCase(
        {
          ingestWebsitePage: ingestWebsitePageUseCase,
        },
      );

      const browseArtifacts = new BrowseArtifactsUseCase({
        artifactBrowserMetadataRead: artifactBrowserRead,
        workspaceRepository:
          workspaceFoundation.workspaceRepositories.workspaceRepository,
        workspaceAuthorization,
      });
      const readArtifactDetail = new ReadArtifactDetailUseCase({
        artifactBrowserMetadataRead: artifactBrowserRead,
        workspaceRepository:
          workspaceFoundation.workspaceRepositories.workspaceRepository,
        workspaceAuthorization,
      });
      const readArtifactContent = new ReadArtifactContentUseCase({
        artifactBrowserContentRead: artifactBrowserRead,
        workspaceRepository:
          workspaceFoundation.workspaceRepositories.workspaceRepository,
        workspaceAuthorization,
      });

      const hasArtifactInRepo = new HasArtifactInRepoUseCase({
        artifactRepoStorage,
      });
      const browseHuggingFaceNamespaceDatasets =
        new BrowseHuggingFaceNamespaceDatasetsUseCase({
          repoBrowser: huggingFaceArtifactRepoStorage,
          logging: loggingPort,
          now: options.now,
        });
      const browseHuggingFaceDatasetParquetFiles =
        new BrowseHuggingFaceDatasetParquetFilesUseCase({
          repoBrowser: huggingFaceArtifactRepoStorage,
          logging: loggingPort,
          now: options.now,
        });
      const storeArtifactInRepo = new StoreArtifactInRepoUseCase({
        artifactRepoStorage,
      });
      const publishArtifactToRepo = new PublishArtifactToRepoUseCase({
        artifactStorage: storage,
        artifactCatalogRead: artifactCatalog,
        artifactRepoStorage,
        artifactBindingStorage: artifactBindings,
        now: options.now,
      });
      const verifyPublishedArtifactBacking =
        new VerifyPublishedArtifactBackingUseCase({
          artifactRepoStorage,
          artifactBindingStorage: artifactBindings,
          now: options.now,
        });
      const verifyImportedArtifactSourceBacking =
        new VerifyImportedArtifactSourceBackingUseCase({
          artifactRepoStorage,
          artifactBindingStorage: artifactBindings,
          now: options.now,
        });
      const registerArtifactFromRepo = new RegisterArtifactFromRepoUseCase({
        artifactRepoStorage,
        readDatasetRevisionLicense: huggingFaceArtifactRepoStorage.readDatasetRevisionLicense,
        artifactBindingStorage: artifactBindings,
        artifactCatalogAppend: artifactCatalog,
        logging: loggingPort,
        now: options.now,
        artifactIdFactory: new SystemArtifactIdFactory(),
      });
      const ingestionTasks = organizationDocuments && options.organizationContextProvider
        ? (() => {
            const repository = composeIngestionAcquisitionRepository(registerOptions.storageRootDirectory, organizationDocuments);
            const checkpoints = createFilesystemIngestionCheckpointStorage({
              rootDirectory: registerOptions.storageRootDirectory,
              organizationContextProvider: options.organizationContextProvider,
            });
            const filePublication = new IngestionFilePublicationService({
              repository, checkpoints,
              publications: createStructuredIngestionFilePublicationRepository(organizationDocuments),
              bytes: createFilesystemIngestionFileByteStorageAdapter({
                rootDirectory: registerOptions.storageRootDirectory,
                organizationContextProvider: options.organizationContextProvider,
              }),
              bindings: artifactBindings, catalog: artifactCatalog, now: options.now,
            });
            const website = new GovernedWebsiteIngestionUseCases({
              repository,
              capture: new GovernedWebsiteCaptureAdapter({ now: options.now }),
              streamStorage: storage,
              artifactCleanup: storage,
              artifactCatalogCleanup: artifactCatalog,
              workspaceRepository:
                workspaceFoundation.workspaceRepositories.workspaceRepository,
              workspaceAuthorization,
              now: options.now,
            });
            return new GovernedIngestionTaskUseCases({
              repository,
              checkpoints,
              filePublication,
              streamStorage: storage,
              artifactCleanup: storage,
              registerArtifactFromRepo,
              workspaceRepository:
                workspaceFoundation.workspaceRepositories.workspaceRepository,
              workspaceAuthorization,
              organizationContextProvider: options.organizationContextProvider,
              website,
              now: options.now,
            });
          })()
        : {
            async executeCommand(
              _command: IngestionTaskTransportCommand,
              context: ApplicationRequestContext = {},
            ) {
              return createFailureResult(
                createContractError(
                  "unavailable",
                  "Ingestion task persistence is unavailable.",
                ),
                context,
              );
            },
          };
      const importHuggingFaceFiles = new ImportHuggingFaceFilesUseCase({
        browseFiles: browseHuggingFaceDatasetParquetFiles,
        registerArtifact: registerArtifactFromRepo,
        logging: loggingPort,
        now: options.now,
      });
      const localizeArtifactFromRepo = new LocalizeArtifactFromRepoUseCase({
        artifactRepoStorage,
        artifactBindingStorage: artifactBindings,
        artifactStorage: storage,
        now: options.now,
      });
      const deleteRegisteredArtifact = new DeleteRegisteredArtifactUseCase({
        artifactCatalogRead: artifactCatalog,
        artifactCatalogDelete: artifactCatalog,
        storage,
        artifactBindingStorage: artifactBindings,
        workspaceRepository:
          workspaceFoundation.workspaceRepositories.workspaceRepository,
        workspaceAuthorization,
      });

      const resolvedRuntimeDeviceMode = runtimeDeviceMode;
      void loggingPort.log({
        level: "info",
        message: "Resolved ComfyUI runtime device mode.",
        timestamp: new Date().toISOString(),
        verbosity: "normal",
        event: "runtime.comfyui.configuration",
        component: "server-host",
        subsystem: "runtime",
        data: { runtimeDeviceMode: resolvedRuntimeDeviceMode },
      });

      const comfyUiInstallRoot = runtimeResolution.installRoot;
      const comfyUiHost = "127.0.0.1";
      const comfyUiPort = parseServerComfyUiPort(env);
      const comfyUiBaseUrl = `http://${comfyUiHost}:${comfyUiPort}`;
      const installCommandTimeoutMs = parseNumberEnv(
        env.COMFYUI_INSTALL_COMMAND_TIMEOUT_MS,
        "COMFYUI_INSTALL_COMMAND_TIMEOUT_MS",
      );
      const execFileWithTimeout = async (
        file: string,
        args: readonly string[] = [],
      ) =>
        execFile(file, [...args], {
          ...(installCommandTimeoutMs
            ? { timeout: installCommandTimeoutMs }
            : {}),
          windowsHide: true,
        }) as Promise<{ stdout: string; stderr: string }>;
      const gitRuntimeInstaller = createGitRuntimeInstallerAdapter({
        logging: loggingPort,
        execFile: execFileWithTimeout,
      });
      let comfyUiSupervisor:
        ReturnType<typeof createComfyUiRuntimeSupervisor> | undefined;
      let activeRuntimeDeviceMode: ComfyUiRuntimeDeviceMode | undefined;
      const createComfyUiInstallerForMode = async (
        mode: ComfyUiRuntimeDeviceMode,
      ) =>
        createComfyUiRuntimeInstaller({
          gitInstaller: gitRuntimeInstaller,
          pythonCommand: basePythonCommand,
          execFile: execFileWithTimeout,
          runtimeDeviceMode: mode,
          cudaTorchWheelIndexUrl: await readRuntimeSettingString(
            RUNTIME_TORCH_CUDA_WHEEL_INDEX_URL_SETTING_KEY,
          ),
          skipPythonSetup,
          skipPythonValidation,
          pythonEnvironmentMode,
          directMlTorchVersion: env.COMFYUI_DIRECTML_TORCH_VERSION,
          directMlTorchAudioVersion: env.COMFYUI_DIRECTML_TORCHAUDIO_VERSION,
          directMlTorchVisionVersion: env.COMFYUI_DIRECTML_TORCHVISION_VERSION,
          directMlPackageName: env.COMFYUI_DIRECTML_PACKAGE,
          logging: loggingPort,
        });
      const comfyUiSupervisorPort = composeManagedImageRuntimeStartup({defaultMode:runtimeDeviceMode,
        assertAccepting(){if(hostRetired)throw Error("The original server image host is retired.");taskReconciler.assertAccepting();},
        async selectMode(){
          const cudaTorchWheelIndexUrl=await readRuntimeSettingString(RUNTIME_TORCH_CUDA_WHEEL_INDEX_URL_SETTING_KEY);
          const envOverride=normalizeComfyUiRuntimeDeviceMode(env.COMFYUI_RUNTIME_DEVICE_MODE??env.COMFYUI_ACCELERATOR);
          return {mode:envOverride??(cudaTorchWheelIndexUrl?"cuda":"cpu"),allowCpuFallback:!envOverride&&Boolean(cudaTorchWheelIndexUrl)};
        },
        async checkOrdinaryStart(){
          if(!comfyUiAutoInstall){
            await requireManagedComfyUiInstall(gitRuntimeInstaller,comfyUiInstallRoot,env.COMFYUI_INSTALL_REF);
          }
        },
        async createSupervisor(mode,control,installedOnly){
          await control.assertAllowed();control.assertCurrent();
          const installer=await createComfyUiInstallerForMode(mode);control.assertCurrent();
          await loggingPort.log({level:"info",message:"Resolved server ComfyUI runtime mode before start.",timestamp:new Date().toISOString(),
            verbosity:"normal",event:"runtime.comfyui.mode.resolution",component:"server-host",subsystem:"runtime",
            data:{runtimeDeviceMode:mode,installedOnly}});
          await control.assertAllowed();control.assertCurrent();
          return createComfyUiRuntimeSupervisor({workingDirectory:comfyUiInstallRoot,pythonExecutable:launchPythonResolution.launchPythonExecutable,
            installer,installRoot:comfyUiInstallRoot,host:comfyUiHost,port:comfyUiPort,runtimeDeviceMode:mode,autoInstall:comfyUiAutoInstall,
            installSourceRef:env.COMFYUI_INSTALL_REF,logging:loggingPort});
        },
        supervisorChanged(original,mode){comfyUiSupervisor=original;activeRuntimeDeviceMode=mode;},
        mayUseCpuFallback:isRecoverableCudaTorchInstallFailure,
        async recordCpuFallback(){
          await loggingPort.log({level:"warn",message:"Automatic CUDA ComfyUI setup failed; falling back to CPU runtime mode.",
            timestamp:new Date().toISOString(),verbosity:"normal",event:"runtime.comfyui.mode.fallback",component:"server-host",subsystem:"runtime",
            data:{runtimeModeSource:"host-settings",failedRuntimeDeviceMode:"cuda",fallbackRuntimeDeviceMode:"cpu",reason:"auto-cuda-install-failed"}});
        },
      });
      const comfyUiClient = createComfyUiHttpClient({
        baseUrl: comfyUiBaseUrl,
      });
      let previousCpuSample: { idle: number; total: number } | undefined;
      const imageGenerationRuntimeControl = {
        async unloadModel() {
          if (!comfyUiSupervisor?.isRunning()) {
            return {
              unloaded: true,
              message: "No running ComfyUI runtime process has a loaded model.",
            };
          }
          await comfyUiClient.unloadModels();
          return {
            unloaded: true,
            message: "ComfyUI model memory was released.",
          };
        },
        async readRuntimeResources() {
          const cpuSamples = cpus();
          const totalIdle = cpuSamples.reduce(
            (sum, cpu) => sum + cpu.times.idle,
            0,
          );
          const totalTick = cpuSamples.reduce(
            (sum, cpu) =>
              sum + Object.values(cpu.times).reduce((a, b) => a + b, 0),
            0,
          );
          const deltaIdle = previousCpuSample
            ? totalIdle - previousCpuSample.idle
            : 0;
          const deltaTotal = previousCpuSample
            ? totalTick - previousCpuSample.total
            : 0;
          previousCpuSample = { idle: totalIdle, total: totalTick };
          const cpuUsagePercent =
            deltaTotal > 0
              ? Math.max(0, Math.min(100, (1 - deltaIdle / deltaTotal) * 100))
              : 0;
          const totalMemory = totalmem();
          const memoryUsagePercent =
            totalMemory > 0
              ? Math.max(
                  0,
                  Math.min(
                    100,
                    ((totalMemory - freemem()) / totalMemory) * 100,
                  ),
                )
              : 0;
          const gpuSample = spawnSync(
            "nvidia-smi",
            ["--query-gpu=utilization.gpu", "--format=csv,noheader,nounits"],
            { encoding: "utf8", timeout: 800 },
          );
          const gpuUsagePercent =
            gpuSample.status === 0 && gpuSample.stdout
              ? (() => {
                  const values = gpuSample.stdout
                    .split("\n")
                    .map((line) => Number.parseFloat(line.trim()))
                    .filter((value) => Number.isFinite(value));
                  if (values.length === 0) return 0;
                  const avg =
                    values.reduce((sum, value) => sum + value, 0) /
                    values.length;
                  return Math.max(0, Math.min(100, avg));
                })()
              : 0;
          return { memoryUsagePercent, cpuUsagePercent, gpuUsagePercent };
        },
      };
      const imageRuntimeTaskRegistry =
        createServerImageGenerationRuntimeTaskRegistry({
          client: comfyUiClient,
          supervisor: comfyUiSupervisorPort,
          prepareLatentReferenceImage: async ({ artifactId, workspaceId }) => {
            const result =
              await artifactMediaViewRetrieval.retrieveArtifactViewerMediaByStorageKey(
                { storageKey: artifactId, maximumBytes: 16 * 1024 * 1024 },
                { workspaceId },
              );
            if (!result.ok) {
              throw new Error(
                "Unable to read the selected reference image safely.",
              );
            }
            const content = result.value.bytes;
            const mediaType =
              result.value.mediaType?.trim().toLowerCase() ?? "";
            const extension = extensionForImageReference(mediaType);
            if (!hasReferenceImageSignature(mediaType, content)) {
              throw new Error(
                "Reference image content does not match its cataloged media type.",
              );
            }
            const imageName = `ai-system-builder-reference-${randomUUID()}${extension}`;
            const inputDirectory = joinHostPath(comfyUiInstallRoot, "input");
            await writeContainedFile({
              rootDirectory: inputDirectory,
              key: imageName,
              content,
              overwrite: false,
            });
            return {
              imageName,
              cleanup: async () => {
                await deleteContainedFile({
                  rootDirectory: inputDirectory,
                  key: imageName,
                });
              },
            };
          },
          mapperOptions: { defaultCheckpoint: env.COMFYUI_DEFAULT_CHECKPOINT },
        });

      const modelManagementLogger = {
        info: (event: string, data: Record<string, unknown>) => {
          void loggingPort.log({
            level: "info",
            message: event,
            event,
            component: "model-management",
            subsystem: "api",
            timestamp: new Date().toISOString(),
            verbosity: "normal",
            data,
          });
        },
        warn: (event: string, data: Record<string, unknown>) => {
          void loggingPort.log({
            level: "warn",
            message: event,
            event,
            component: "model-management",
            subsystem: "api",
            timestamp: new Date().toISOString(),
            verbosity: "normal",
            data,
          });
        },
      };
      const imageGenerationLogger = {
        info: (event: string, data: Record<string, unknown>) => {
          void loggingPort.log({
            level: "info",
            message: event,
            event,
            component: "image-generation",
            subsystem: "api",
            timestamp: new Date().toISOString(),
            verbosity: "normal",
            data,
          });
        },
        warn: (event: string, data: Record<string, unknown>) => {
          void loggingPort.log({
            level: "warn",
            message: event,
            event,
            component: "image-generation",
            subsystem: "api",
            timestamp: new Date().toISOString(),
            verbosity: "normal",
            data,
          });
        },
      };

      const modelRegistry = createLocalModelRegistryAdapter({
        filePath: `${registerOptions.storageRootDirectory}/model-registry/models.json`,
        rootDirectory: registerOptions.storageRootDirectory,
        documents: organizationDocuments,
        now: options.now,
        discovery: {
          searchRoots: async () => {
            const root = env.MODEL_SHARED_STORAGE_DIRECTORY?.trim();
            return root ? [root] : [];
          },
        },
      });
      const imageAssetRegistry = createLocalImageAssetRegistryAdapter({
        filePath: joinHostPath(
          registerOptions.storageRootDirectory,
          ".catalog",
          "image-assets.json",
        ),
        rootDirectory: registerOptions.storageRootDirectory,
        documents: organizationDocuments,
        now: options.now,
      });
      internalAssetRegistry = composeInternalAssetRegistry({
        rootDirectory: registerOptions.storageRootDirectory,
        now: options.now,
        documents: organizationDocuments,
        definitionDocuments: options.persistence?.documents,
        resourceBackedViewProvider: composeResourceBackedViewProviders({
          imageResourceIdentity: organizationDocuments ? createStructuredImageResourceIdentityAdapter(organizationDocuments) : undefined,
          artifactBrowserMetadataRead: artifactBrowserRead,
          imageAssetDescriptorRead: imageAssetRegistry,
          modelRegistry,
          publishedModelRegistry: modelRegistry,
        }),
      });
      const foundationReady = internalAssetRegistry.installSystemFoundationPack
        .installAll({
          allowSystemDefinitionRefresh: true,
        })
        .then((results) => {
          if (results.some((result) => result.status === "failed")) {
            throw createSystemFoundationInitializationError(results);
          }
        });
      const assetPackageRepository = organizationDocuments
        ? createStructuredAssetPackageRepository(organizationDocuments)
        : undefined;
      const assetImplementation = organizationDocuments
        ? composeAssetImplementationKernel({
            documents: organizationDocuments,
            definitions:
              internalAssetRegistry.assetKernel.repositories
                .definitionRepository,
            artifacts: createAssetImplementationArtifactAdapter(storage),
            packageRepository: assetPackageRepository,
            now: options.now ?? (() => new Date().toISOString()),
          })
        : undefined;
      const ensureAssetImplementationReady = async () => {
        await foundationReady;
        await assetImplementation?.ensureTrustedBuiltIns();
      };
      const assetPackages =
        organizationDocuments && assetImplementation
          ? composeAssetPackageLifecycle({
              workspaceAccess: assetWorkspaceAccess,
              documents: organizationDocuments,
              definitions:
                internalAssetRegistry.assetKernel.repositories
                  .definitionRepository,
              implementations: assetImplementation.repository,
              backingResources: assetImplementation.backingResources,
              artifacts: createAssetImplementationArtifactAdapter(storage),
              repository: assetPackageRepository,
              nextInspectionId: () => `package-inspection.${randomUUID()}`,
              now: options.now ?? (() => new Date().toISOString()),
            })
          : undefined;
      const assetPublication = options.persistence && organizationDocuments ? createStructuredAssetDefinitionPublication({
        artifacts: createAssetImplementationArtifactAdapter(storage), documents: options.persistence.documents, ownerDocuments: organizationDocuments, definitionScope: "platform",
      }) : undefined;
      const assetStudio =
        organizationDocuments && assetImplementation
          ? composeAssetStudioWorkflow({
              publication: assetPublication!,
              workspaceAccess: assetWorkspaceAccess,
              documents: organizationDocuments,
              implementations: assetImplementation,
              artifacts: createAssetImplementationArtifactAdapter(storage),
              definitions:
                internalAssetRegistry.assetKernel.repositories
                  .definitionRepository,
              now: options.now ?? (() => new Date().toISOString()),
            })
          : undefined;
      const systemBuilder = organizationDocuments
        ? composeSystemBuilder({
            documents: organizationDocuments,
            definitions: {
              readExactDefinition: (reference) =>
                internalAssetRegistry!.assetKernel.repositories.definitionRepository.getDefinition(
                  reference,
                ),
            },
            assetRegistryRead: internalAssetRegistry.workspaceReadFacade,
            modelRegistry,
            generateSystemId: () => `system.${randomUUID()}`,
            now: options.now,
            journalChanges: managedDocuments !== undefined,
          })
        : undefined;
      if (managed && managedDocuments && systemBuilder && contexts) {
        managedSavedState = composeManagedSavedState({ documents: managedDocuments, listActiveSystems: managed.listActiveSystems, hostIncarnationId,
          workspaces: workspaceFoundation.workspaceRepositories.workspaceRepository, contexts,
          authorization: new AuthorizeWorkspaceOperationService({ organizationContext: contexts, authorizer: managed.authorize }) });
      }
      const approvedImageCapabilities=(()=>{try{return {
        installedImageTaskPreparation:imageRuntimeTaskRegistry.installedImageTaskPreparation,
        generatedImageOutputInspection:createOriginalGeneratedImageOutputReader({comfyUiOutputRoot:joinHostPath(comfyUiInstallRoot,"output")}),
      };}catch{return undefined;}})();
      type ManagedImages = ReturnType<typeof composeManagedHeadlessImageSources>;
      let managedImages: ManagedImages | undefined;
      // The original generation owner is composed below. These inert private
      // ports keep one selection and deny until that same Root source exists.
      const appImageReviews = sharedHeadlessAutomation && normalModelOwners && approvedImageCapabilities?.installedImageTaskPreparation &&
        managedDocuments?.publishWithStableReads && contexts && options.managedHeadlessAgent ? Object.freeze({
          imageGenerationReview: Object.freeze<ManagedImages["imageGenerationReview"]>({allowNew:true,allowStored:true,
            async validate(...args) {return await managedImages?.imageGenerationReview.validate?.(...args) === true;}}),
          imageImportReview: Object.freeze<ManagedImages["imageImportReview"]>({allowNew:true,allowStored:true,
            async validate(...args) {return await managedImages?.imageImportReview.validate?.(...args) === true;}}),
        }) : undefined;
      const appImageActions = appImageReviews ? Object.freeze({hostIncarnationId,
        async run(...args: Parameters<ManagedImages["run"]>) {return managedImages ? managedImages.run(...args) : {ok:false as const,code:"headless.unavailable" as const};},
      }) : undefined;
      const createOriginalImages=sharedHeadlessAutomation?.createRootExternalImages;
      const externalImageConnection=appImageReviews && options.managedHeadlessAgent?.planReviewClientId && createOriginalImages && contexts ?
        composeManagedHeadlessImageConnection({hostIncarnationId,contexts,createNative:createOriginalImages,
          isOpen:()=>!hostRetired && managedImages!==undefined && sharedHeadlessAutomation?.isCurrent()===true,
          sources:Object.freeze({
            run:(...args:Parameters<ManagedImages["run"]>)=>managedImages?managedImages.run(...args):Promise.resolve({ok:false as const,code:"headless.unavailable" as const}),
            classify:(...args:Parameters<ManagedImages["classify"]>)=>managedImages?managedImages.classify(...args):Promise.resolve(undefined),
            publishStep:(...args:Parameters<ManagedImages["publishStep"]>)=>managedImages?managedImages.publishStep(...args):Promise.resolve(false),
            waitForOperations:()=>managedImages?managedImages.waitForOperations():Promise.resolve(),
          })}) : undefined;
      if(externalImageConnection)headlessImageConnections.add(externalImageConnection);
      let workflowReadOwners: {metadata: HeadlessWorkflowMetadataUseCase; status: HeadlessConversationStatusUseCase} | undefined;
      if (options.managedHeadlessAgent && managedDocuments && systemBuilder && contexts && workspaceAuthorization) {
        const workspaces = workspaceFoundation.workspaceRepositories.workspaceRepository;
        const memberships = createStructuredOrganizationRepositories(managedDocuments).memberships;
        const scoped = {hostIncarnationId, workspaces, contexts, authorization: workspaceAuthorization};
        const modelTaskReaders = managedDocuments.organizationId === undefined && managedDocuments.runInOwnedTransaction
          ? composeHeadlessModelTaskReaders({documents: managedDocuments, rootDirectory: registerOptions.storageRootDirectory,
            hostIncarnationId, placement: options.managedHeadlessAgent.placement,
            isHostCurrent: () => {try {taskReconciler.assertAccepting(); return true;} catch {return false;}},
            peekOwner: () => modelDownloadTasksUseCase}) : undefined;
        const trainingHostCurrent = () => {try {if (hostRetired || sharedHeadlessAutomation && !sharedHeadlessAutomation.isCurrent()) return false; taskReconciler.assertAccepting(); return true;} catch {return false;}};
        const trainingRoot = registerOptions.storageRootDirectory;
        const getTrainingInputs = headlessTrainingResources ? async (scope: Parameters<import("../../shared/composition/headlessModelTrainingReview").GetHeadlessModelTrainingInputs>[0]) => {
          if (!trainingHostCurrent()) return;
          const {composeHeadlessTrainingPlanInputs} = await import("../../shared/composition/headlessTrainingPlanInputs");
          if (!trainingHostCurrent()) return;
          return composeHeadlessTrainingPlanInputs(managedDocuments.forOrganization(scope.organizationId), trainingRoot,
            workspaces, workspaceAuthorization, headlessTrainingResources.policy);
        } : undefined;
        let trainingConfiguration: Promise<HeadlessTrainingStartConfiguration | undefined> | undefined;
        const getTrainingConfiguration = () => trainingConfiguration ??= (async () => {
          if (!headlessTrainingResources || !trainingHostCurrent()) return;
          const [{composeBoundedLocalHeadlessTrainingConfiguration}, runtime, model] = await Promise.all([
            import("../../shared/composition/composeBoundedLocalHeadlessTrainingConfiguration"),
            import("../../../adapters/runtime/python"), import("../../../adapters/model/local")]);
          const root = await realpath(trainingRoot), policy = headlessTrainingResources.policy;
          const shared = await readRuntimeSettingString(SHARED_MODEL_STORAGE_DIRECTORY_SETTING_KEY);
          const roots = [...new Set([runtime.resolveConfiguredModelCacheRoot(pythonRuntimeEnvironment),
            model.resolveLocalGeneratedModelStorageRoot({env: pythonRuntimeEnvironment}),
            ...(shared ? [shared] : []), ...(env.MODEL_SHARED_STORAGE_DIRECTORY?.trim() ? [env.MODEL_SHARED_STORAGE_DIRECTORY.trim()] : [])])];
          if (!trainingHostCurrent()) return;
          const configuration = composeBoundedLocalHeadlessTrainingConfiguration({foundation: pythonRuntimeFoundation,
            startupProfile: runtime.createBoundedLocalTrainingStartupProfile({profileId: "bounded-local-" + policy.policyDigest.slice(7, 39),
              stagingRoot: root, maximumDurationSeconds: policy.maximumDurationSeconds, maximumModelBytes: policy.maximumModelBytes,
              maximumOutputBytes: policy.maximumResultBytes, minimumFreeBytes: policy.minimumFreeDiskBytes}),
            model: {allowedSourceRoots: roots, maximumFiles: 256, maximumFileBytes: policy.maximumModelBytes, bufferBytes: 65536},
            output: {rootDirectory: join(root, "training-results"), maximumFiles: 256, maximumFileBytes: policy.maximumResultBytes}});
          if (!trainingHostCurrent()) return;
          return Object.freeze({...configuration, generatedModelStorage: model.createLocalGeneratedModelStorageAdapter({env: pythonRuntimeEnvironment,
            reviewedStorage: {rootDirectory: model.resolveLocalGeneratedModelStorageRoot({env: pythonRuntimeEnvironment}), maximumFiles: 256,
              maximumTotalBytes: policy.maximumResultBytes, maximumDurationMs: policy.maximumDurationSeconds * 1000,
              minimumFreeBytes: policy.minimumFreeDiskBytes}})});
        })().catch(() => undefined);
        const trainingOptions = headlessTrainingResources && getTrainingInputs ? {
          ...(managedDocuments.publishWithStableReads ? {originalTrainingTaskOwner: createOriginalHeadlessTrainingTaskOwner()} : {}),
          trainingResourcePolicy: headlessTrainingResources.policy, getModelTrainingInputs: getTrainingInputs,
          // Pin the recorded organization before creating the original task owner.
          // The trusted runtime configuration itself receives no request data.
          getModelTrainingStart: async (scope: Parameters<import("../../shared/composition/headlessModelTrainingReview").GetHeadlessModelTrainingInputs>[0]) => {
            if (!trainingHostCurrent()) return;
            const models = createLocalModelRegistryAdapter({documents: managedDocuments.forOrganization(scope.organizationId),
              rootDirectory: trainingRoot, filePath: join(trainingRoot, "model-registry", "models.json"), discovery: {enabled: false}});
            return await composeHeadlessModelTrainingStart({dependencies: {runtimeTaskRegistry, taskReconciler, modelRegistry: models,
              storageBindings: artifactBindings, storage, taskPowerLifecycle: {async startTask() {}, async completeTask() {}}, runtimeCapabilityGuard},
              getConfiguration: getTrainingConfiguration})();
          },
          getModelTrainingReaders: async (scope: Parameters<import("../../shared/composition/headlessModelTrainingTasks").OriginalTrainingRunOptions["getReaders"]>[0]) => {
            if (!trainingHostCurrent()) return;
            const {composeHeadlessModelTrainingReaders} = await import("../../shared/composition/composeHeadlessModelTrainingReaders");
            if (!trainingHostCurrent()) return;
            return composeHeadlessModelTrainingReaders({documents: managedDocuments.forOrganization(scope.organizationId),
              rootDirectory: trainingRoot, workspaces, authorization: workspaceAuthorization, artifacts: storage});
          }, allowModelTrainingSave: true,
        } : {};
        const authoring = composeManagedHeadlessAuthoring({...scoped, platform: managedDocuments,
          rootDirectory: registerOptions.storageRootDirectory, placement: options.managedHeadlessAgent.placement, systems: systemBuilder});
        const localFileSave = options.managedHeadlessAgent.browserObservationAuthorizer &&
          "finalizeApprovedLocalFile" in ingestionTasks && typeof ingestionTasks.finalizeApprovedLocalFile === "function"
          ? ingestionTasks.finalizeApprovedLocalFile.bind(ingestionTasks) : undefined;
        const providerFileSave = options.managedHeadlessAgent.browserObservationAuthorizer &&
          "finalizeApprovedProviderFile" in ingestionTasks && typeof ingestionTasks.finalizeApprovedProviderFile === "function"
          ? ingestionTasks.finalizeApprovedProviderFile.bind(ingestionTasks) : undefined;
        const managedAgentConfiguration = options.managedHeadlessAgent;
        const createPlanReview = (captureAppOriginals: boolean) => composeManagedHeadlessPlanReview({
            ...(captureAppOriginals || externalImageConnection ? appImageReviews : {}),
            allowWorkspaceActions: managedAgentConfiguration.browserObservationAuthorizer !== undefined &&
              (captureAppOriginals || managedAgentConfiguration.workspaceActions === true),
            ...(captureAppOriginals && sharedHeadlessAutomation ? {
              originalModelInvocationCapture: sharedHeadlessAutomation.originals,
              isDatasetHostCurrent: trainingHostCurrent,
              getOriginalModelDownloadStart: async () => modelDownloadTasksUseCase.prepareOriginalApprovedSourceInvocation.bind(modelDownloadTasksUseCase),
              getOriginalDatasetStart: async () => datasetPreparation.prepareOriginalHeadlessDataset,
              getOriginalContextStart: async () => contextGenerationUseCase.prepareOriginalAdmittedContextInvocation.bind(contextGenerationUseCase),
              getOriginalContextQueryStart: async () => contextBrowserUseCases.prepareOriginalAdmittedContextQueryInvocation.bind(contextBrowserUseCases),
            } : {}),
            ...scoped, platform: managedDocuments, rootDirectory: registerOptions.storageRootDirectory,
            allowAssetPlanChanges: true, allowAssetDraftChanges: true, allowAssetDraftTransitions: true, assetDraftArtifacts: createAssetImplementationArtifactAdapter(storage), assetDraftDefinitionScope: "platform",
            allowSystemDesignChanges: true, systemDesignDefinitionScope: "platform",
            allowSystemBuilds: true, allowSystemTests: true, systemBuildDefinitionScope: "platform", systemBuildProfile: headlessLifecycleProfile,
            async getSystemBuild(effect, current) {
              return !hostRetired && current() === true && effect.target.scope.organizationId === headlessSystemBuildOptions?.documents.organizationId
                ? headlessSystemBuildOptions : undefined;
            },
            async getSystemTestBuild(effect, current) {
              return !hostRetired && current() === true && effect.target.scope.organizationId === headlessSystemBuildOptions?.documents.organizationId
                ? headlessSystemBuildOptions : undefined;
            },
            allowSystemOperations: Boolean(systemRuntimeDatabases), systemOperationNativePorts: headlessSystemOperationPorts,
            allowSystemReleases: true,
            systemReleaseArtifactsForOwner: composeManagedHeadlessSystemReleaseArtifacts({rootDirectory: registerOptions.storageRootDirectory,
              logging: loggingPort, now: options.now, organizationContextProvider: options.organizationContextProvider}),
            assetDraftArtifactsForOwner: composeManagedHeadlessAssetDraftArtifacts({rootDirectory: registerOptions.storageRootDirectory,
              logging: loggingPort, now: options.now, organizationContextProvider: options.organizationContextProvider}),
            placement: managedAgentConfiguration.placement, systems: systemBuilder, ...trainingOptions,
            enableFilePreview: Boolean(ingestionTasks && managedAgentConfiguration.browserObservationAuthorizer),
            finalizeApprovedLocalFile: localFileSave, finalizeApprovedProviderFile: providerFileSave,
            getDatasetStart: async () => prepareTrainingDatasetUseCase.startAdmittedLocalProvidedDataset.bind(prepareTrainingDatasetUseCase),
            getDatasetResults: async () => prepareTrainingDatasetUseCase,
            getContextStart: async () => contextGenerationUseCase.startAdmittedContext.bind(contextGenerationUseCase),
            peekContextResults: () => contextGenerationUseCase, getContextQueryOwner: async () => contextBrowserUseCases,
            getModelSourcePreview: managedAgentConfiguration.modelSourceRead === true ? async () => {
              const {composeHeadlessModelSourcePreview} = await import("../../shared/composition/headlessModelSourcePreview");
              return organizationDocuments ? composeHeadlessModelSourcePreview(organizationDocuments, huggingFaceModelBrowseDetails) : undefined;
            } : undefined,
            getModelDownloadStart: async () => modelDownloadTasksUseCase.startApprovedSource.bind(modelDownloadTasksUseCase),
            isModelHostCurrent: trainingHostCurrent, peekModelDownloadTasks: () => modelDownloadTasksUseCase,
            peekModelReferenceSave: managedAgentConfiguration.modelSourceRead === true ? () => modelDownloadTasksUseCase : undefined,
          });
        const originalPlanReview = managedAgentConfiguration.planReviewClientId ? createPlanReview(false) : undefined;
        const appPlanReview = sharedHeadlessAutomation && assistantSettings ? createPlanReview(true) : undefined;
        for (const owner of [originalPlanReview, appPlanReview]) if (owner) headlessBuildOwners.add(owner);
        const withPlanReviewFlags = (review: ReturnType<typeof composeManagedHeadlessPlanReview>) => Object.assign(review,
          managedAgentConfiguration.modelSourceRead === true ? {allowModelDownload: true as const, allowModelReferenceSave: true as const} : {},
          review === appPlanReview && appImageReviews || review === originalPlanReview && externalImageConnection ? {allowModelImageGeneration:true as const,allowModelImageImport:true as const} : {},
          headlessTrainingResources ? {allowModelTraining: true as const, allowModelTrainingSave: true as const} : {});
        const createReads = (captureAppOriginals: boolean) => composeManagedAgentReads({...scoped, systems: systemBuilder.useCases, ingestionTasks,
            allowWorkspaceActions: (captureAppOriginals ? appPlanReview : originalPlanReview)?.allowWorkspaceActions === true,
            ...(captureAppOriginals && appPlanReview ? {settingsReadiness: new ReadHeadlessSettingsReadinessUseCase({
              settings: applicationSettings, readPythonStatus: () => pythonRuntimeFoundation.supervisor.getStatus(),
            })} : {}),
            ...(!captureAppOriginals && externalImageConnection ? {getImageOperations:externalImageConnection.getOperations} : {}),
            ...(captureAppOriginals && sharedHeadlessAutomation ? {originalModelInvocationCapture: sharedHeadlessAutomation.originals} : {}),
            canDiscoverApprovedTurns: (workspaceId, identity, current) => managedConversations &&
              identity.purpose === "agent" && identity.registeredClientId
              ? managedConversations.canPrepare(workspaceId, { organizationId: identity.organizationId,
                principalId: identity.principalId, purpose: "agent", registeredClientId: identity.registeredClientId,
                isCurrent: current }, current) : Promise.resolve(false),
            getWorkflowMetadata: async () => {
              taskReconciler.assertAccepting();
              if (!workflowReadOwners) throw new Error("Workflow readers are unavailable.");
              return workflowReadOwners.metadata;
            },
            getConversationStatus: async () => {
              taskReconciler.assertAccepting();
              if (!workflowReadOwners) throw new Error("Workflow readers are unavailable.");
              const read = workflowReadOwners.status.read.bind(workflowReadOwners.status);
              return {read: (workspaceId, sessionId, turnId, canRead) => read(workspaceId, sessionId, turnId, async () => {
                taskReconciler.assertAccepting();
                const allowed = await canRead();
                taskReconciler.assertAccepting();
                return allowed;
              })};
            },
            readWorkflowRole: async identity => {
              taskReconciler.assertAccepting();
              const membership = await memberships.readMembership(identity);
              taskReconciler.assertAccepting();
              return membership?.status === "active" && membership.organizationId === identity.organizationId &&
                membership.principalId === identity.principalId ? membership.role : undefined;
            },
            getTrainingInputs,
            readTrainingTask: (captureAppOriginals ? appPlanReview : originalPlanReview)?.readOwnedTrainingTask,
            readTrainingReview: (captureAppOriginals ? appPlanReview : originalPlanReview)?.readOwnedTrainingReview,
            readModelTask: modelTaskReaders?.readModelTask,
            readModelCompletion: modelTaskReaders?.readModelCompletion,
            getContextTask: async () => {
              const {composeHeadlessContextTask} = await import("../../shared/composition/headlessContextExecution");
              return composeHeadlessContextTask(managedDocuments, async () => contextGenerationUseCase,
                {rootDirectory: registerOptions.storageRootDirectory, peekOwner: () => contextBrowserUseCases});
            },
            getContextSaved: async () => {
              const {composeHeadlessContextSaved} = await import("../../shared/composition/headlessContextResults");
              return composeHeadlessContextSaved(managedDocuments, registerOptions.storageRootDirectory);
            },
            getContextRebuildInputs: async () => {
              const {composeHeadlessContextRebuildPreview} = await import("../../shared/composition/headlessContextRebuild");
              return composeHeadlessContextRebuildPreview(managedDocuments, registerOptions.storageRootDirectory);
            },
            getContextQueryPreview: async () => {
              const {composeHeadlessContextQueryPreview} = await import("../../shared/composition/headlessContextQueryPreview");
              return composeHeadlessContextQueryPreview(managedDocuments, registerOptions.storageRootDirectory);
            },
            getDatasetTaskStatus: async () => {
              const {composeHeadlessDatasetTaskStatus} = await import("../../shared/composition/headlessPlanReview");
              return composeHeadlessDatasetTaskStatus(managedDocuments, async () => prepareTrainingDatasetUseCase);
            },
            getDatasetTaskReview: async () => {
              const {composeHeadlessDatasetTaskReview} = await import("../../shared/composition/headlessPlanReview");
              return composeHeadlessDatasetTaskReview(managedDocuments, async () => prepareTrainingDatasetUseCase);
            },
            getContextInputs: organizationDocuments ? async () => {
              const {composeHeadlessContextPreview} = await import("../../shared/composition/headlessContextPreview");
              return composeHeadlessContextPreview(organizationDocuments, registerOptions.storageRootDirectory);
            } : undefined,
            getModelMetadata: organizationDocuments ? async () => {
              const {composeHeadlessModelMetadata} = await import("../../shared/composition/headlessModelMetadata");
              return composeHeadlessModelMetadata(organizationDocuments, registerOptions.storageRootDirectory);
            } : undefined,
            getSystemDesignPreparation: organizationDocuments ? async authorizeResource => {
              const {composeHeadlessSystemDesignPreparation} = await import("../../shared/composition/headlessSystemDesignChanges");
              return composeHeadlessSystemDesignPreparation({documents: organizationDocuments, rootDirectory: registerOptions.storageRootDirectory,
                workspaceAccess: assetWorkspaceAccess, authorizeResource, definitionDocuments: managedDocuments});
            } : undefined,
            getSystemOperationMetadata: organizationDocuments ? async (authorizeResource, authorize) => {
              const {composeHeadlessSystemOperationReadMetadata} = await import("../../shared/composition/headlessSystemOperationRead");
              return composeHeadlessSystemOperationReadMetadata({documents: organizationDocuments,
                rootDirectory: registerOptions.storageRootDirectory, workspaceAccess: assetWorkspaceAccess, authorizeResource, authorize,
                profile: headlessLifecycleProfile, definitionDocuments: managedDocuments, getHostPolicy: () => ({hostTargetId: systemDeploymentProfile,
                  deploymentProfile: systemDeploymentProfile, hostApiVersion: "1.0.0", hostCapabilities: [], sandboxQualified: false,
                  installationPolicy: createDefaultSystemDeploymentPolicy()})});
            } : undefined,
            getSystemReleasePreparation: organizationDocuments ? async (authorizeResource, authorizeRelease) =>
              composeHeadlessSystemReleasePreparation({documents: organizationDocuments, definitionDocuments: managedDocuments,
                rootDirectory: registerOptions.storageRootDirectory, workspaceAccess: assetWorkspaceAccess, authorizeResource, authorizeRelease,
                profile: headlessLifecycleProfile, getTestTask: composeHeadlessSystemReleaseTestRead(managedDocuments,
                  async () => (captureAppOriginals ? appPlanReview : originalPlanReview)?.readOwnedSystemTestTask)}) : undefined,
            getSystemBuildPreparation: organizationDocuments ? async (authorizeResource, authorizeBuild) => {
              const {composeHeadlessSystemBuildPreparation} = await import("../../shared/composition/headlessSystemBuildPreparation");
              return composeHeadlessSystemBuildPreparation({documents: organizationDocuments, rootDirectory: registerOptions.storageRootDirectory,
                workspaceAccess: assetWorkspaceAccess, resourceAccess: {authorize: authorizeResource}, buildAccess: {authorize: authorizeBuild}, profile: headlessLifecycleProfile, definitionDocuments: managedDocuments});
            } : undefined,
            getSystemLifecycleInputs: organizationDocuments ? async authorizeResource => {
              const {composeHeadlessSystemLifecycleInputs} = await import("../../shared/composition/headlessSystemLifecycleInputs");
              return composeHeadlessSystemLifecycleInputs({documents: organizationDocuments, rootDirectory: registerOptions.storageRootDirectory,
                workspaceAccess: assetWorkspaceAccess, authorizeResource, profile: headlessLifecycleProfile, definitionDocuments: managedDocuments});
            } : undefined,
            getAssetMetadata: organizationDocuments ? async () => {
              const {composeHeadlessAssetMetadata} = await import("../../shared/composition/headlessAssetMetadata");
              return composeHeadlessAssetMetadata(organizationDocuments, registerOptions.storageRootDirectory, assetWorkspaceAccess,
                {definitionDocuments: managedDocuments});
            } : undefined,
            getAssetTrust: organizationDocuments && options.persistence ? async () => {
              const {composeHeadlessAssetTrust} = await import("../../shared/composition/headlessAssetTrust");
              return composeHeadlessAssetTrust({documents: options.persistence!.documents, organizationId: organizationDocuments.organizationId!, workspaceAccess: assetWorkspaceAccess});
            } : undefined,
            getAssetDraftInputs: organizationDocuments && options.persistence ? async () => {
              const {composeHeadlessAssetDraftInputs} = await import("../../shared/composition/headlessAssetDraftInputs");
              return composeHeadlessAssetDraftInputs({documents: options.persistence!.documents, organizationId: organizationDocuments.organizationId!,
                definitionScope: "platform", rootDirectory: registerOptions.storageRootDirectory, workspaceAccess: assetWorkspaceAccess,
                artifacts: createAssetImplementationArtifactAdapter(storage)});
            } : undefined,
            getAssetPlanInputs: organizationDocuments ? async () => {
              const {composeHeadlessAssetPlanInputs} = await import("../../shared/composition/headlessAssetPlanInputs");
              return composeHeadlessAssetPlanInputs(organizationDocuments, registerOptions.storageRootDirectory, assetWorkspaceAccess);
            } : undefined,
            getAssetCompositionPreview: organizationDocuments ? async () => {
              const {composeHeadlessAssetCompositionPreview} = await import("../../shared/composition/headlessAssetCompositionPreview");
              return composeHeadlessAssetCompositionPreview(organizationDocuments, registerOptions.storageRootDirectory, assetWorkspaceAccess,
                {definitionDocuments: managedDocuments});
            } : undefined,
            getModelSource: organizationDocuments && managedAgentConfiguration.modelSourceRead === true ? async () => {
              const {composeHeadlessModelSourcePreview} = await import("../../shared/composition/headlessModelSourcePreview");
              // Deferred until host initialization is complete; reuse its credential-aware provider.
              return composeHeadlessModelSourcePreview(organizationDocuments, huggingFaceModelBrowseDetails);
            } : undefined,
            getDatasetInputs: organizationDocuments ? async () => {
              const {createStructuredIngestionAcquisitionRepository} = await import("../../../adapters/persistence/ingestion");
              const {PrepareHeadlessDatasetInputsUseCase} = await import("../../../application/use-cases/ingestion-acquisition/headless-dataset-preparation.use-case");
              return new PrepareHeadlessDatasetInputsUseCase(createStructuredIngestionAcquisitionRepository(organizationDocuments));
            } : undefined,
            getDatasetQueries: organizationDocuments ? async () => {
              const dependencies = {repository: createStructuredDatasetVersionRepository(organizationDocuments),
                workspaceRepository: workspaces, workspaceAuthorization};
              return new ReadHeadlessDatasetMetadataUseCase({versions: new ReadDatasetVersionUseCase(dependencies),
                comparisons: new CompareDatasetVersionsUseCase(dependencies)});
            } : undefined,
          });
        const questionScopeCurrent = (scope: HeadlessQuestionTemplateScope) => {
          const current = contexts.getCurrentOrganizationContext();
          return !hostRetired && sharedHeadlessAutomation?.isCurrent() === true && current?.organizationId === scope.organizationId &&
            current.principalId === scope.principalId;
        };
        const questionTemplates = sharedHeadlessAutomation ? composeHeadlessQuestionTemplates({hostIncarnationId,
          workspaces, authorization: workspaceAuthorization, isCurrent: questionScopeCurrent,
          ...(organizationDocuments ? {async readSources(scope: HeadlessQuestionTemplateScope, limit: number, current: () => boolean) {
            if (!current() || !questionScopeCurrent(scope)) throw new Error("Current source choices are unavailable.");
            const {createStructuredIngestionAcquisitionRepository} = await import("../../../adapters/persistence/ingestion");
            if (!current() || !questionScopeCurrent(scope)) throw new Error("Current source choices are unavailable.");
            const sources = createStructuredIngestionAcquisitionRepository(organizationDocuments.forOrganization(scope.organizationId));
            const result = await sources.listTasks(scope.workspaceId, limit);
            if (!current() || !questionScopeCurrent(scope)) throw new Error("Current source choices are unavailable.");
            return result;
          }} : {})}) : undefined;
        if (sharedHeadlessAutomation) headlessUserInput = composeManagedHeadlessUserInput({hostIncarnationId, workspaces, contexts,
          authorization: workspaceAuthorization, createNative: sharedHeadlessAutomation.createRootExternalQuestions,
          ...(questionTemplates ? {getTemplate: questionTemplates.getTemplate} : {}),
          isOpen: () => !hostRetired && sharedHeadlessAutomation.isCurrent()});
        managedHeadlessAgent = {hostIncarnationId, workflowReads: true, author: authoring.execute,
          ...(externalImageConnection ? {imageActions:externalImageConnection} : {}),
          ...(headlessUserInput ? {userInput: headlessUserInput.execute} : {}),
          ...(messageKeys ? { conversation: (input, registration, current) => managedConversations
            ? managedConversations.execute(input, registration, current)
            : Promise.resolve({ ok: false, code: "headless.unavailable" } as const) } : {}),
          read: createReads(false),
          ...(originalPlanReview ? {planReview: withPlanReviewFlags(originalPlanReview)} : {}),
        };
        const assistantCurrent = () => !hostRetired && sharedHeadlessAutomation?.isCurrent() === true;
        const originalAppCaller = (caller: InAppAssistantCaller) => frontierAssistant?.captureOwners(caller.workspaceId)
          .find(entry => entry.caller === caller);
        const authorizeAppCaller = async (owner: StructuredDocumentStore, caller: InAppAssistantCaller, deciding = false) => {
          const entry = originalAppCaller(caller), active = () => {
            const context = contexts.getCurrentOrganizationContext();
            return assistantCurrent() && entry?.caller.isCurrent() === true && (!deciding || entry.canDecide()) &&
              context?.organizationId === caller.organizationId && context.principalId === caller.principalId;
          };
          if (!active() || owner.organizationId !== undefined || caller.hostIncarnationId !== hostIncarnationId) return false;
          const workspace = await createLocalWorkspaceRepository({documents: owner.forOrganization(caller.organizationId),
            rootDirectory: registerOptions.storageRootDirectory}).readWorkspace(caller.workspaceId);
          if (!active() || workspace?.workspaceId !== caller.workspaceId || workspace.organizationId !== caller.organizationId || workspace.status !== "active") return false;
          const policy = createOrganizationAuthorizationPolicy({...createStructuredOrganizationRepositories(owner),
            tenantPlacement: options.managedHeadlessAgent!.placement});
          await new AuthorizeWorkspaceOperationService({organizationContext: contexts, authorizer: {async execute(input) {
            if (!(await policy.authorize(input)).allowed) throw new Error("App assistant permission is unavailable.");
          }}}).authorizeWorkspaceOperation({workspace, operation: deciding ? "assistant.transfer.decide" : "assistant.transfer.read",
            requiredScopes: ["workspace:read", "provider-credential:use"]});
          return active();
        };
        if (sharedHeadlessAutomation && assistantSettings && appPlanReview) {
          const originalHandlers = managedHeadlessAgent;
          const appHandlers = Object.freeze({...originalHandlers, read: createReads(true),
            planReview: withPlanReviewFlags(appPlanReview)});
          const forward = composeManagedFrontierAssistantForward({getHandlers: () => managedHeadlessAgent === originalHandlers ? appHandlers : undefined, isCurrent: assistantCurrent,
            originalModelInvocationCapture: sharedHeadlessAutomation.originals,
            ...(appImageActions ? {imageActions:appImageActions} : {}),
            async resolveGrant(caller) {
              const entry = originalAppCaller(caller), context = contexts.getCurrentOrganizationContext();
              if (!entry || context?.organizationId !== caller.organizationId || context.principalId !== caller.principalId ||
                  !await caller.authorize("submit") || !assistantCurrent() || !caller.isCurrent()) return;
              return Object.freeze({registeredClientId: caller.registeredClientId, principalId: caller.principalId,
                organizationId: caller.organizationId, workspaceIds: Object.freeze([caller.workspaceId] as const),
                operations: Object.freeze([...HEADLESS_READ_OPERATIONS, "settings.readiness"] as const), planReview: true as const,
                ...(options.managedHeadlessAgent!.modelSourceRead === true ? {modelSourceRead: true as const} : {}),
                isCurrent: caller.isCurrent});
            }});
          if (forward) {
            const factory = sharedHeadlessAutomation.createRootInAppSource(Object.freeze<RootInAppFrontierAssistantOptions>({
              credentials: assistantSettings.secrets,
              ...(questionTemplates ? {questionTemplateResolver: questionTemplates.getTemplate} : {}),
              containsProtectedContent: (text: string) => frontierAssistant?.containsProtectedContent(text) ?? false,
              async getDefaultSelection(caller) {
                if (!originalAppCaller(caller) || !await caller.authorize("open")) return;
                const values = await applicationSettings.readValues({keys: [ASSISTANT_DEFAULT_MODEL_SETTING]});
                return assistantCurrent() && originalAppCaller(caller) && caller.isCurrent()
                  ? normalizeAssistantModelSelection(values.find(value => value.key === ASSISTANT_DEFAULT_MODEL_SETTING)?.value) : undefined;
              },
              forward,
              async policy(owner, target, action) {
                const caller = frontierAssistant?.captureOwners(target.scope.workspaceId).find(entry =>
                  entry.caller.registeredClientId === target.scope.registeredClientId)?.caller;
                if (!caller || target.hostIncarnationId !== hostIncarnationId || target.scope.organizationId !== caller.organizationId ||
                    target.scope.principalId !== caller.principalId) return false;
                return authorizeAppCaller(owner, caller, action === "decide");
              },
            }));
            if (factory) frontierAssistant = composeManagedFrontierAssistant({hostIncarnationId, workspaces,
              authorization: workspaceAuthorization, factory, isOpen: assistantCurrent});
          }
        }
        if (options.managedHeadlessAgent.browserObservationAuthorizer) {
          const observation = new AuthorizeWorkspaceOperationService({organizationContext: contexts,
            authorizer: options.managedHeadlessAgent.browserObservationAuthorizer});
          const readScopes = ["workspace:read", "asset:read"] as const;
          const authorize = (policy: WorkspaceOperationAuthorizationPort, requiredScopes: readonly SecurityScope[] = readScopes): Parameters<typeof composeManagedBrowserConsent>[0]["authorize"] => async (principal, workspaceId) => {
            const current = () => {
              const active = contexts.getCurrentOrganizationContext();
              return active?.organizationId === principal.organizationId && active.principalId === principal.principalId;
            };
            if (!current()) return false;
            const workspace = await workspaces.readWorkspace(workspaceId);
            if (!current() || workspace?.workspaceId !== workspaceId || workspace.organizationId !== principal.organizationId || workspace.status !== "active") return false;
            await policy.authorizeWorkspaceOperation({workspace, operation: "headless.window.observe", requiredScopes});
            return current();
          };
          const runs = createLocalExecutionRunRepositoryAdapters({rootDir:registerOptions.storageRootDirectory,
            now:options.now, documents:organizationDocuments});
          const presentation = composeManagedBrowserPresentationResources({systems:systemBuilder.repository,
            artifacts:artifactCatalog, runs:runs.executionRunRepository});
          const planReviewClientId = options.managedHeadlessAgent.planReviewClientId;
          const planApprovals = planReviewClientId || frontierAssistant ? composeManagedHeadlessPlanApprovals({hostIncarnationId,
            ...(frontierAssistant || externalImageConnection ? appImageReviews : {}),
            allowWorkspaceActions: originalPlanReview?.allowWorkspaceActions === true ||
              frontierAssistant !== undefined && appPlanReview?.allowWorkspaceActions === true,
            planClientId:planReviewClientId, platform:managedDocuments, rootDirectory:registerOptions.storageRootDirectory,
            ...(frontierAssistant ? {async captureAppClients(owner: StructuredDocumentStore,
              identity: {organizationId: OrganizationRequestContext["organizationId"]; principalId: string}, workspaceId: WorkspaceId) {
              const clients: {registeredClientId: string; isCurrent: () => boolean}[] = [];
              for (const {caller} of frontierAssistant?.captureOwners(workspaceId) ?? []) {
                if (caller.organizationId === identity.organizationId && caller.principalId === identity.principalId &&
                    await authorizeAppCaller(owner, caller)) clients.push({registeredClientId: caller.registeredClientId, isCurrent: caller.isCurrent});
              }
              return clients;
            }} : {}),
            allowSystemReleases: originalPlanReview?.allowSystemReleases === true, getSystemReleasePreparation: originalPlanReview?.getSystemReleasePreparation,
            allowSystemOperations: originalPlanReview?.allowSystemOperations === true, getSystemOperationPreparation: originalPlanReview?.getSystemOperationPreparation,
            contexts, placement:options.managedHeadlessAgent.placement, localIngestion: ingestionTasks,
            allowLocalFileSave: Boolean(localFileSave && managedDocuments.publishWithStableReads),
            allowProviderFileSave: Boolean(providerFileSave && managedDocuments.publishWithStableReads),
            allowLocalDatasetPreparation: Boolean(managedDocuments.publishWithStableReads),
            allowDatasetResultSave: Boolean(managedDocuments.publishWithStableReads),
            allowContextPackGeneration: Boolean(managedDocuments.publishWithStableReads),
            allowContextRagGeneration: Boolean(managedDocuments.publishWithStableReads),
            allowContextResultSave: Boolean(managedDocuments.publishWithStableReads),
            allowContextQuery: Boolean(managedDocuments.publishWithStableReads),
            allowAssetPlanChanges: originalPlanReview?.allowAssetPlanChanges === true,
            allowAssetDraftChanges: originalPlanReview?.allowAssetDraftChanges === true, allowAssetDraftTransitions: originalPlanReview?.allowAssetDraftTransitions === true,
            allowSystemDesignChanges: originalPlanReview?.allowSystemDesignChanges === true, systemDesignDefinitionScope: "platform",
            allowSystemBuilds: originalPlanReview?.allowSystemBuilds === true, allowSystemTests: originalPlanReview?.allowSystemTests === true,
            async getSystemTestBuild(effect, current) {
              return !hostRetired && current() === true && effect.target.scope.organizationId === headlessSystemBuildOptions?.documents.organizationId
                ? headlessSystemBuildOptions : undefined;
            },
            systemBuildDefinitionScope: "platform", systemBuildProfile: headlessLifecycleProfile,
            allowModelDownloadReview: options.managedHeadlessAgent.modelSourceRead === true,
            allowModelReferenceSaveReview: options.managedHeadlessAgent.modelSourceRead === true,
            ...(headlessTrainingResources && originalPlanReview ? {trainingResourcePolicy: headlessTrainingResources.policy,
              allowModelTrainingReview: true, reviewTrainingSaveCandidate: originalPlanReview.reviewTrainingSaveCandidate} : {})}) : undefined;
          const assetWindowContents: NonNullable<Parameters<typeof composeManagedBrowserConsent>[0]["assetWindowContents"]> = {
            async execute(selection, authority) {
              const context = authority.context, target = authority.target, isCurrent = authority.isCurrent, stillAllowed = authority.stillAllowed;
              const {organizationId, principalId} = context, workspaceId = target.workspaceId;
              if (!organizationId || !principalId || organizationId !== organizationDocuments?.organizationId || context.workspaceId !== workspaceId) return;
              const principal = Object.freeze({organizationId, principalId});
              const current = () => {
                const active = contexts.getCurrentOrganizationContext();
                return authority.context === context && authority.target === target && authority.isCurrent === isCurrent && authority.stillAllowed === stillAllowed &&
                  context.organizationId === organizationId && context.principalId === principalId && context.workspaceId === workspaceId &&
                  active?.organizationId === organizationId && active.principalId === principalId && isCurrent.call(authority) === true;
              };
              // Reuse the original caller policy; the saved owner also retains
              // its own Workspace/Asset read checks around original data reads.
              const allowed = async () => current() && await stillAllowed.call(authority) === true && current();
              if (!await allowed()) return;
              const {composeAssetWindowContents} = await import("../../shared/composition/composeAssetWindowContents");
              if (!current()) return;
              const value = await composeAssetWindowContents({documents: managedDocuments, organizationId, definitionScope: "platform",
                rootDirectory: registerOptions.storageRootDirectory, workspaceAccess: assetWorkspaceAccess,
                getArtifacts: async () => createAssetImplementationArtifactAdapter(storage),
                async authorizeRecordedModelRead(selectedWorkspace) {
                  return selectedWorkspace === workspaceId && current() &&
                    await authorize(workspaceAuthorization, [...readScopes, "model:read"])(principal, workspaceId) && current();
                }}).execute(selection, {target, context: Object.freeze({...principal, workspaceId}),
                  isCurrent: current, stillAllowed: allowed});
              return current() ? value : undefined;
            },
          };
          const systemWindowContents: NonNullable<Parameters<typeof composeManagedBrowserConsent>[0]["systemWindowContents"]> = {
            async execute(selection, authority) {
              const context = authority.context, target = authority.target, isCurrent = authority.isCurrent, stillAllowed = authority.stillAllowed;
              const {organizationId, principalId} = context, workspaceId = target.workspaceId;
              if (!organizationId || !principalId || organizationId !== organizationDocuments?.organizationId || context.workspaceId !== workspaceId) return;
              const principal = Object.freeze({organizationId, principalId});
              const current = () => {
                const active = contexts.getCurrentOrganizationContext();
                return authority.context === context && authority.target === target && authority.isCurrent === isCurrent && authority.stillAllowed === stillAllowed &&
                  context.organizationId === organizationId && context.principalId === principalId && context.workspaceId === workspaceId &&
                  active?.organizationId === organizationId && active.principalId === principalId && isCurrent.call(authority) === true;
              };
              const allowed = async () => current() && await stillAllowed.call(authority) === true && current();
              if (!await allowed()) return;
              const {composeSystemWindowContents} = await import("../../shared/composition/composeSystemWindowContents");
              if (!current()) return;
              const savedReadAccess = createManagedSystemSavedReadAccess(workspaceId, assetWorkspaceAccess, current, allowed);
              const reads: Parameters<typeof composeSystemWindowContents>[0] = {documents: managedDocuments, organizationId, workspaceAccess: savedReadAccess.workspaceAccess,
                resourceAccess: {async authorize(selectedWorkspace, resource) {
                  if (selectedWorkspace !== workspaceId || !current()) throw Error("Saved System contents are unavailable.");
                  await assetWorkspaceAccess.authorize(selectedWorkspace, "system-window.resource.read", "asset:read");
                  if (!current() || resource.kind === "model-record" &&
                      !await authorize(workspaceAuthorization, [...readScopes, "model:read"])(principal, workspaceId) || !current())
                    throw Error("Saved System contents are unavailable.");
                }}};
              const scope = {target, context: Object.freeze({...principal, workspaceId}),
                isCurrent: savedReadAccess.current, stillAllowed: savedReadAccess.current};
              const evidence = readSystemWindowEvidenceTarget(selection);
              let value: SystemWindowSavedContents | undefined;
              if (evidence) {
                const {composeSystemWindowEvidenceContents} = await import("../../shared/composition/composeSystemWindowEvidenceContents");
                if (!current()) return;
                value = await composeSystemWindowEvidenceContents({...reads,
                  ...(evidence.kind === "test" ? {artifacts: createSystemBuildArtifactAdapter(storage), artifactAccess: {async authorize(selectedWorkspace: typeof workspaceId) {
                    if (selectedWorkspace !== workspaceId || !current() ||
                        !await authorize(workspaceAuthorization, [...readScopes, "artifact:read"])(principal, workspaceId) || !current())
                      throw Error("Saved System evidence is unavailable.");
                  }}} : {})}).execute(evidence, scope);
              } else value = await composeSystemWindowContents(reads).execute(selection, scope);
              return savedReadAccess.current() ? value : undefined;
            },
          };
          const browserConsent = composeManagedBrowserConsent({hostIncarnationId, planApprovals,
            nativeAssetPresentation: true, assetWindowContents,
            // Both original native hooks require a complete private saved body.
            nativeSystemPresentation: true, systemWindowContents,
            authorizeSystemResources: (principal, workspaceId, scopes) => authorize(workspaceAuthorization, [...readScopes, ...scopes])(principal, workspaceId),
            authorize: authorize(workspaceAuthorization),
            userInput: headlessUserInput,
            authorizeObservation: authorize(observation),
            async resolvePresentation(principal, workspaceId, intent, {passive, target, isCurrent}) {
              if (intent.action === "show-asset") {
                const actor = Object.freeze({organizationId: principal.organizationId, principalId: principal.principalId});
                const current = () => isCurrent() && principal.organizationId === actor.organizationId && principal.principalId === actor.principalId;
                const mayRead = authorize(passive ? observation : workspaceAuthorization);
                const allowed = async () => current() && await mayRead(actor, workspaceId) && current();
                if (!await allowed()) return;
                const contents = await assetWindowContents.execute(intent.assetTarget,
                  {target, context: Object.freeze({...actor, workspaceId}), isCurrent: current, stillAllowed: allowed});
                if (!contents || !await allowed() || contents.workspaceId !== workspaceId || contents.effects !== "none" ||
                    contents.executionReadiness !== "not-checked" || JSON.stringify(readHeadlessAssetWindowTarget(contents.target)) !== JSON.stringify(intent.assetTarget)) return;
                return {title: "Saved Asset", summary: "Read-only saved view. Execution readiness has not been checked."};
              }
              const scopes = isUiModelPresentationIntent(intent) ? [...readScopes, "model:read"] as const : intent.action === "show-context-query" ? [...readScopes, "artifact:read", "model:read"] as const : intent.action === "show-run" ? [...readScopes, "runtime:read"] as const :
                intent.action === "show-artifact" || isUiDataPresentationIntent(intent) || isUiContextPresentationIntent(intent) ? [...readScopes, "artifact:read"] as const : readScopes;
              const mayRead = authorize(passive ? observation : workspaceAuthorization, scopes);
              if (!await mayRead(principal, workspaceId)) return;
              const context = {organizationId: principal.organizationId, principalId: principal.principalId, workspaceId};
              const value = isUiModelPresentationIntent(intent) ? await composeHeadlessModelPresentation({documents: managedDocuments,
                rootDirectory: registerOptions.storageRootDirectory, hostIncarnationId})(intent, context, () => mayRead(principal, workspaceId)) :
                isUiContextPresentationIntent(intent) ? await composeHeadlessContextPresentation({documents: managedDocuments,
                rootDirectory: registerOptions.storageRootDirectory, hostIncarnationId,
                peekProcessor: () => contextGenerationUseCase, peekQueryOwner: () => contextBrowserUseCases})(context)?.execute(intent, context, () => mayRead(principal, workspaceId)) :
                isUiDataPresentationIntent(intent) ? await composeHeadlessDataPresentation({documents: managedDocuments,
                rootDirectory: registerOptions.storageRootDirectory, hostIncarnationId,
                getProcessor: async () => prepareTrainingDatasetUseCase})(context)?.execute(intent, context, () => mayRead(principal, workspaceId)) :
                await presentation(workspaceId, intent);
              if (value && await mayRead(principal, workspaceId)) return value;
            }});
          managedBrowserConsent = { ...browserConsent, hostIncarnationId };
        }
      }
      const systemBuildArtifacts = createSystemBuildArtifactAdapter(storage);
      const systemBuildOptions: ComposeSystemBuildOptions | undefined =
        organizationDocuments && systemBuilder && assetImplementation
          ? {
              documents: organizationDocuments,
              systemBuilder,
              resolver: {
                ensureReady: ensureAssetImplementationReady,
                resolve: (request) => assetImplementation.useCases.resolve.execute(request),
              },
              artifacts: systemBuildArtifacts,
              hasher: createSha256SystemBuildHasher(),
              guidedProfile: headlessLifecycleProfile,
              now: options.now,
            }
          : undefined;
      const systemBuild = systemBuildOptions ? composeSystemBuild(systemBuildOptions) : undefined;
      headlessSystemBuildOptions = systemBuildOptions;
      const systemData =
        organizationDocuments && systemBuild
          ? composeSystemData({
              documents: organizationDocuments,
              builds: systemBuild.repository,
              artifacts: systemBuildArtifacts,
              generateAuditId: () => `system-data-audit.${randomUUID()}`,
              now: options.now,
            })
          : undefined;
      const formDocuments = options.persistence?.documents;
      const formOrganizations = options.organizationContextProvider;
      const formMemberships = formDocuments && formOrganizations
        ? createStructuredOrganizationRepositories(formDocuments).memberships : undefined;
      const systemDataPrincipal = formOrganizations
        ? createManagedSystemDataPrincipal(formOrganizations, formMemberships) : undefined;
      const publishedForms = systemBuilder && systemBuild && systemData && assetImplementation && workspaceAuthorization && formMemberships && formOrganizations
        ? composePublishedSystemForms({
            systems: systemBuilder.repository, builds: systemBuild.repository, artifacts: systemBuildArtifacts,
            hasher: createSha256SystemBuildHasher(), systemData, workspaceAccess: assetWorkspaceAccess,
            organizations: formOrganizations, memberships: formMemberships,
            revocations: { async listRevokedImplementationReleaseIds(_workspaceId, releaseIds) {
              return (await assetImplementation.repository.listRevocations(releaseIds)).map((entry) => entry.releaseId);
            } },
          }) : undefined;
      const systemReview =
        organizationDocuments && systemBuild
          ? composeSystemReview({
              documents: organizationDocuments,
              builds: systemBuild.repository,
              buildArtifacts: systemBuildArtifacts,
              artifacts: artifactBrowserRead,
              content: artifactMediaViewRetrieval,
              generateAuditId: () => `system-review-audit.${randomUUID()}`,
              now: options.now,
            })
          : undefined;
      const systemDeploymentReleaseBindings =
        systemBuild && systemBuilder
          ? new SystemDeploymentReleaseBindingService({
              builds: systemBuild.repository,
              modelAuthority: systemBuilder.modelAuthority,
              hasher: createSha256SystemBuildHasher(),
            })
          : undefined;
      const systemDeploymentRevocations: HeadlessSystemOperationNativePorts["revocations"] = {
        async listRevokedImplementationReleaseIds(
          _workspaceId,
          releaseIds,
        ) {
          return (
            await assetImplementation!.repository.listRevocations(
              releaseIds,
            )
          ).map((item) => item.releaseId);
        },
      };
      const systemDeployment =
        organizationDocuments && systemBuild && systemRuntimeDatabases
          ? composeSystemDeployment({
              documents: organizationDocuments,
              builds: systemBuild.repository,
              artifacts: systemBuildArtifacts,
              runtime: createTrustedSystemDeploymentRuntimeAdapter({
                deploymentProfiles: [systemDeploymentProfile],
                now: options.now,
                verifyReferenceRelease: async (deployment) => {
                  const release = await systemBuild.repository.readRelease(
                    deployment.workspaceId,
                    deployment.releaseId,
                  );
                  return (
                    !!release &&
                    release.releaseDigest === deployment.releaseDigest &&
                    release.systemId !== undefined
                  );
                },
                resolveReleaseBindings: (deployment) =>
                  systemDeploymentReleaseBindings!.resolve(deployment),
              }),
              runtimeDatabases: systemRuntimeDatabases,
              revocations: systemDeploymentRevocations,
              platformPolicy: createDefaultSystemDeploymentPolicy(),
              generateAuditId: () => `system-deployment-audit.${randomUUID()}`,
              generateRuntimeInstanceId: () =>
                normalizeSystemRuntimeInstanceId(
                  `system-runtime-instance.${randomUUID()}`,
                ),
              publishedLifecycle: {
                systems: systemBuilder!.repository,
                hostTargetId: systemDeploymentProfile,
                deploymentProfile: systemDeploymentProfile,
                hostApiVersion: "1.0.0",
                hostCapabilities: [],
                sandboxQualified: false,
                generateDeploymentId: () => `system-deployment.${randomUUID()}`,
                generateRunId: () => `system-deployment-run.${randomUUID()}`,
                resolveReleaseBindings: (deployment) =>
                  systemDeploymentReleaseBindings!.resolve(deployment),
              },
              now: options.now,
            })
          : undefined;
      headlessSystemOperationNativePorts =
        systemDeployment?.publishedLifecycle && systemRuntimeDatabases && systemDeploymentReleaseBindings ? {
          runtime: systemDeployment.runtime, databases: systemRuntimeDatabases, artifacts: systemBuildArtifacts,
          revocations: systemDeploymentRevocations,
          resolveReleaseBindings: deployment => systemDeploymentReleaseBindings.resolve(deployment),
          getHostPolicy: () => ({hostTargetId: systemDeploymentProfile, deploymentProfile: systemDeploymentProfile, hostApiVersion: "1.0.0",
            hostCapabilities: [], sandboxQualified: false, installationPolicy: createDefaultSystemDeploymentPolicy()}),
        } : undefined;
      const generateAssetInstanceId = () => `asset-instance.${randomUUID()}`;
      const assetMutationWorkspaceGuard =
        new AssetMutationWorkspaceGuardService({
          workspaceRepository:
            internalAssetRegistry.workspaceRepositories.workspaceRepository,
          workspaceAuthorization,
        });
      const withWorkspaceAuthorization = <
        TCommand extends AssetMutationCommandBase,
      >(useCase: {
        execute(command: TCommand): Promise<AssetMutationResult>;
      }) => ({
        execute: async (command: TCommand): Promise<AssetMutationResult> => {
          const guardFailure =
            await assetMutationWorkspaceGuard.authorize(command);
          return guardFailure
            ? {
                ok: false,
                operation: command.operation,
                failure: guardFailure,
                diagnostics: guardFailure.diagnostics,
              }
            : useCase.execute(command);
        },
      });
      const assetMutationUseCases = {
        registerResourceBackedViewAsAsset: withWorkspaceAuthorization(
          new RegisterResourceBackedViewAsAssetInstanceUseCase({
            assetRegistryRead: internalAssetRegistry.readFacade,
            definitionRepository:
              internalAssetRegistry.assetKernel.repositories
                .definitionRepository,
            instanceRepository:
              internalAssetRegistry.assetKernel.repositories.instanceRepository,
            now: options.now,
            generateInstanceId: generateAssetInstanceId,
          }),
        ),
        finalizeGeneratedOutputAsAsset: withWorkspaceAuthorization(
          new FinalizeGeneratedOutputAsAssetUseCase({
            assetRegistryRead: internalAssetRegistry.readFacade,
            definitionRepository:
              internalAssetRegistry.assetKernel.repositories
                .definitionRepository,
            instanceRepository:
              internalAssetRegistry.assetKernel.repositories.instanceRepository,
            now: options.now,
            generateInstanceId: generateAssetInstanceId,
          }),
        ),
        importExternalRepositoryObjectAsAsset: withWorkspaceAuthorization(
          new ImportExternalRepositoryObjectAsAssetUseCase({
            assetRegistryRead: internalAssetRegistry.readFacade,
            definitionRepository:
              internalAssetRegistry.assetKernel.repositories
                .definitionRepository,
            instanceRepository:
              internalAssetRegistry.assetKernel.repositories.instanceRepository,
            now: options.now,
            generateInstanceId: generateAssetInstanceId,
          }),
        ),
        localizeExternalRepositoryObjectAsAsset: withWorkspaceAuthorization(
          new LocalizeExternalRepositoryObjectAsAssetUseCase({
            assetRegistryRead: internalAssetRegistry.readFacade,
            definitionRepository:
              internalAssetRegistry.assetKernel.repositories
                .definitionRepository,
            instanceRepository:
              internalAssetRegistry.assetKernel.repositories.instanceRepository,
            now: options.now,
            generateInstanceId: generateAssetInstanceId,
          }),
        ),
      };
      const huggingFaceModelBrowseDetails =
        createHuggingFaceModelBrowseDetailsAdapter({
          accessTokenProvider: () =>
            providerCredentials.resolveHuggingFaceTokenForUse(),
          logger: modelManagementLogger,
        });
      const browseModelsUseCase = new BrowseModelsUseCase({
        providers: { huggingface: huggingFaceModelBrowseDetails },
      });
      const getModelDetailsUseCase = new GetModelDetailsUseCase({
        providers: { huggingface: huggingFaceModelBrowseDetails },
      });
      const listModelsUseCase = new ListModelsUseCase({ modelRegistry });
      const listModelFilesUseCase = new ListModelFilesUseCase({
        modelRegistry,
        modelFileLister: createLocalModelFileListerAdapter({
          allowedRootDirectories: [hfHome, transformersCache],
        }),
      });
      const saveModelReferenceUseCase = new SaveModelReferenceUseCase({
        modelRegistry,
      });
      const pythonRuntimeEnvironment = {
        ...env,
        PYTHON_RUNTIME_HOST: pythonRuntimeEndpoint.host,
        PYTHON_RUNTIME_PORT: pythonRuntimeEndpoint.port,
        HF_HOME: hfHome,
        TRANSFORMERS_CACHE: transformersCache,
        ...(env.HF_HUB_DISABLE_XET
          ? { HF_HUB_DISABLE_XET: env.HF_HUB_DISABLE_XET }
          : {}),
        HF_XET_CACHE:
          env.HF_XET_CACHE?.trim() || joinHostPath(pythonRuntimeRoot, "xet"),
        HF_HUB_DISABLE_SYMLINKS_WARNING:
          env.HF_HUB_DISABLE_SYMLINKS_WARNING ?? "1",
      };
      const taskReconciler = createOwnedTaskReconciler();
      retireBackgroundAdmission = taskReconciler.stopAccepting.bind(taskReconciler);
      if (hostRetired) retireBackgroundAdmission();
      const pythonRuntimeFoundation = createPythonRuntimeAdapterFoundation({
        client: { baseUrl: pythonRuntimeBaseUrl },
        supervisor: {
          command: pythonRuntimeCommand,
          args: pythonRuntimeArgs,
          cwd: pythonRuntimeWorkerDirectory,
          env: pythonRuntimeEnvironment,
          ...(headlessTrainingResources ? {boundedLocalWorkerResourceProfile: headlessTrainingResources.workerProfile} : {}),
          async verifyRuntimeEnvironment(context) {
            if (!context.cwd) return false;
            return await checkPythonRuntimeInstallationAsync({command: context.command, cwd: context.cwd, env: context.env}) === "ready";
          },
          prepareRuntimeEnvironment: pythonRuntimeEnvironmentPreparer ?? (async (context) => {
            await preparePythonRuntimeEnvironment({
              command: context.command,
              cwd: context.cwd,
              env: context.env,
            });
          }),
          onEvent(event) {
            const source = event.data?.source;
            const detail = event.detail?.trim();
            const message =
              event.type === "stdio"
                ? `Python runtime ${source === "stderr" ? "stderr" : "stdout"}: ${detail ?? ""}`
                : (detail ?? `Python runtime event: ${event.type}`);
            void loggingPort.log({
              timestamp: new Date().toISOString(),
              level: classifyPythonRuntimeSupervisorLogLevel(
                event.type,
                source,
              ),
              verbosity: "normal",
              event: "runtime.python.server.activity",
              message,
              component: "python-runtime-supervisor",
              subsystem: "runtime",
              data: {
                eventType: event.type,
                supervisorStatus: event.status,
                ...event.data,
              },
            });
          },
        },
      });
      pythonRuntimeFoundation.bindHostAdmission(() => taskReconciler.assertAccepting());
      const startOwnedPython = pythonRuntimeFoundation.supervisor.start.bind(pythonRuntimeFoundation.supervisor);
      pythonRuntimeFoundation.supervisor.start = async () => { taskReconciler.assertAccepting(); await startOwnedPython(); };
      const startInstalledPython = pythonRuntimeFoundation.supervisor.startWithoutInstalling?.bind(pythonRuntimeFoundation.supervisor);
      pythonRuntimeFoundation.supervisor.startWithoutInstalling = guardInstalledPythonRuntimeStartup(
        startInstalledPython, () => taskReconciler.assertAccepting());
      const startInstalledTask = pythonRuntimeFoundation.runtimePort.startTaskWithoutInstalling?.bind(pythonRuntimeFoundation.runtimePort);
      const pythonRuntimeTaskRegistry = createPythonRuntimeTaskRegistryAdapter(
        {...pythonRuntimeFoundation.runtimePort,
          ...(startInstalledTask ? {
            startTaskWithoutInstalling(request) {
              taskReconciler.assertAccepting();
              return startInstalledTask(request);
            },
          } : {}),
        },
        {
          modelSource: pythonRuntimeFoundation.createModelSourceDownloadConfiguration(cacheRoot =>
            createLocalGeneratedModelStorageAdapter({env: {HF_HUB_CACHE: cacheRoot}})),
          async ensureRuntimeReadyWithoutInstalling() {
            taskReconciler.assertAccepting();
            await pythonRuntimeFoundation.supervisor.startWithoutInstalling!();
            taskReconciler.assertAccepting();
          },
          async ensureRuntimeReady(request, control) {
            if (
              request.taskType === TaskType.CONTEXT_GENERATION ||
              request.taskType === TaskType.CONTEXT_RETRIEVAL
            ) {
              await ensurePythonRuntimeContextDependencies({
                command: pythonRuntimeCommand,
                cwd: pythonRuntimeWorkerDirectory,
                env: pythonRuntimeEnvironment,
                onProgress: (progress) =>
                  control.reportProgress({ message: progress.message }),
              });
            }
            await pythonRuntimeFoundation.supervisor.start();
          },
        },
      );
      const imageTaskAuthority = new ImageGenerationTaskAuthorityService({ workspaceRepository: workspaceFoundation.workspaceRepositories.workspaceRepository, workspaceAuthorization, organizationContextProvider: options.organizationContextProvider });
      const routedRuntimeTaskRegistry = createRuntimeTaskRegistryRouter({
        image: imageRuntimeTaskRegistry,
        python: pythonRuntimeTaskRegistry,
      });
      const runtimeTaskRegistry = { ...routedRuntimeTaskRegistry, startTask: (request: Parameters<typeof routedRuntimeTaskRegistry.startTask>[0]) => { taskReconciler.assertAccepting(); return routedRuntimeTaskRegistry.startTask(request); } };
      shutdownBackgroundTasks = async () => {
        for (const connection of headlessImageConnections) connection.closeAdmission();
        for (const source of headlessImageSources) source.closeAdmission();
        await Promise.all([...headlessImageConnections].map(connection=>connection.waitForOperations()));
        await Promise.all([...headlessImageSources].map(source => source.waitForOperations()));
        for (const owner of headlessBuildOwners) owner.closeSystemBuildAdmission();
        await Promise.all([...headlessBuildOwners].map(owner => owner.waitForSystemBuildIdle()));
        headlessBuildOwners.clear();
        taskReconciler.stopAccepting();
        imageRuntimeTaskRegistry.closeAdmission();
        try { await shutdownOwnedTasks({ reconciler: taskReconciler,
          stopPython: () => pythonRuntimeFoundation.supervisor.stop(),
          stopImage: async () => { await comfyUiSupervisorPort.stop(); await imageRuntimeTaskRegistry.settleAfterRuntimeStop(); },
        }); } finally {
          await managedConversations?.drain();
          if (frontierAssistant && !await frontierAssistant.port.observeOriginalSettlement())
            throw new Error("Original server assistant retirement is unavailable.");
          if (headlessUserInput && !await headlessUserInput.observeOriginalSettlement())
            throw new Error("Original server question retirement is unavailable.");
          for(const connection of headlessImageConnections)if(!await connection.observeOriginalSettlement())
            throw new Error("Original server image connection retirement is unavailable.");
          if (normalModelOwners && !await normalModelOwners.observe())
            throw new Error("Original server model retirement is unavailable.");
        }
      };
      const originalDownloads = options.originalModelDownloads ? composeManagedModelDownloads({
        platform: options.persistence?.organizationDocuments ? options.persistence.documents : undefined,
        contexts, placement: options.originalModelDownloads.placement,
        rootDirectory: registerOptions.storageRootDirectory, taskReconciler, runtimeTasks: runtimeTaskRegistry,
        completion: pythonRuntimeTaskRegistry, approvedSource: pythonRuntimeTaskRegistry, modelRegistry, now: options.now,
        isHostCurrent: () => !hostRetired,
        ...(ordinaryModelAutomationAdmission ? {ordinaryQueuedDownloadAdmission: ordinaryModelAutomationAdmission,
          ordinaryDirectDownloadAdmission: ordinaryModelAutomationAdmission} : {}),
      }) : undefined;
      if (normalModelOwners && originalDownloads) normalModelOwners.retain(originalDownloads,
        ["observeOriginalOrdinaryQueuedDownloadSettlement", "observeOriginalOrdinaryDirectDownloadSettlement"]);
      const modelDownloadTasksUseCase = originalDownloads?.tasks ?? new ModelDownloadTasksUseCase({
        taskReconciler,
        runtimeTaskRegistry,
        modelDownloadCompletion: pythonRuntimeTaskRegistry,
        approvedModelSourceDownload: pythonRuntimeTaskRegistry,
        modelRegistry,
        now: options.now,
      });
      const downloadModelUseCase = originalDownloads?.download ?? new DownloadModelUseCase({
        modelRegistry,
        modelDownloader: {
          ensureModelDownloaded: async (request) => {
            const startedAt = Date.now();
            modelManagementLogger.info(
              "runtime.python.model_download.requested",
              {
                provider: request.provider,
                modelId: request.modelId,
              },
            );
            await pythonRuntimeFoundation.supervisor.start();
            modelManagementLogger.info(
              "runtime.python.model_download.runtime_ready",
              {
                provider: request.provider,
                modelId: request.modelId,
                elapsedMs: Date.now() - startedAt,
              },
            );
            try {
              const result =
                await pythonRuntimeFoundation.runtimePort.ensureModelDownloaded(
                  request,
                );
              modelManagementLogger.info(
                "runtime.python.model_download.succeeded",
                {
                  provider: result.provider,
                  modelId: result.modelId,
                  downloaded: result.downloaded,
                  fromCache: result.fromCache,
                  hasLocalPath:
                    typeof result.localPath === "string" &&
                    result.localPath.length > 0,
                  elapsedMs: Date.now() - startedAt,
                },
              );
              return result;
            } catch (error) {
              modelManagementLogger.warn(
                "runtime.python.model_download.failed",
                {
                  provider: request.provider,
                  modelId: request.modelId,
                  message:
                    error instanceof Error ? error.message : String(error),
                  elapsedMs: Date.now() - startedAt,
                },
              );
              throw error;
            }
          },
        },
      });
      const updateModelRecordUseCase = new UpdateModelRecordUseCase({
        modelRegistry,
      });
      const deleteModelRecordUseCase = new DeleteModelRecordUseCase({
        modelRegistry,
      });
      const runtimeReadiness = createServerRuntimeReadinessService({
        pythonSupervisor: pythonRuntimeFoundation.supervisor,
        readComfyUiSupervisor: () => comfyUiSupervisor,
        readComfyUiInstallStatus: async () => {
          const installer = await createComfyUiInstallerForMode(
            activeRuntimeDeviceMode ?? runtimeDeviceMode,
          );
          return (
            await installer.getInstallStatus({
              targetId: "comfyui",
              installRoot: comfyUiInstallRoot,
            })
          ).status;
        },
        now: options.now,
      });
      const runtimeCapabilityGuard = new RuntimeCapabilityGuardService(
        runtimeReadiness,
        {
          async prepareCapability(capabilityId) {
            if (
              capabilityId === "python-runtime" ||
              capabilityId === "dataset-preparation" ||
              capabilityId === "model-training" ||
              capabilityId === "model-validation"
            ) {
              await pythonRuntimeFoundation.supervisor.start();
            }
          },
        },
      );
      const datasetVersionRepository = organizationDocuments
        ? createStructuredDatasetVersionRepository(organizationDocuments)
        : undefined;
      const datasetVersionHasher = createSha256DatasetVersionHasher();
      const datasetVersionFinalizer = datasetVersionRepository
        ? new DatasetVersionFinalizationService({
            repository: datasetVersionRepository,
            artifacts: storage,
            hasher: datasetVersionHasher,
          })
        : undefined;
      const datasetVersionUseCases = datasetVersionRepository
        ? {
            listDatasetVersionsUseCase: new ListDatasetVersionsUseCase({
              repository: datasetVersionRepository,
              workspaceRepository:
                workspaceFoundation.workspaceRepositories.workspaceRepository,
              workspaceAuthorization,
            }),
            compareDatasetVersionsUseCase: new CompareDatasetVersionsUseCase({
              repository: datasetVersionRepository,
              workspaceRepository:
                workspaceFoundation.workspaceRepositories.workspaceRepository,
              workspaceAuthorization,
            }),
            readDatasetVersionReproductionUseCase:
              new ReadDatasetVersionReproductionUseCase({
                repository: datasetVersionRepository,
                artifacts: storage,
                hasher: datasetVersionHasher,
                workspaceRepository:
                  workspaceFoundation.workspaceRepositories.workspaceRepository,
                workspaceAuthorization,
              }),
            publishDatasetVersionUseCase: new PublishDatasetVersionUseCase({
              repository: datasetVersionRepository,
              artifacts: storage,
              publisher: huggingFaceArtifactRepoStorage,
              hasher: datasetVersionHasher,
              workspaceRepository:
                workspaceFoundation.workspaceRepositories.workspaceRepository,
              workspaceAuthorization,
              now: options.now,
            }),
            listDatasetReviewTargetsUseCase:
              new ListDatasetReviewTargetsUseCase({
                repository: datasetVersionRepository,
                catalog: artifactCatalog,
                artifacts: storage,
                parquet:
                  createPythonParquetDatasetReviewAdapter(runtimeTaskRegistry),
                finalizer: datasetVersionFinalizer!,
                hasher: datasetVersionHasher,
                workspaceRepository:
                  workspaceFoundation.workspaceRepositories.workspaceRepository,
                workspaceAuthorization,
                now: options.now,
              }),
            readDatasetReviewPageUseCase: new ReadDatasetReviewPageUseCase({
              repository: datasetVersionRepository,
              catalog: artifactCatalog,
              artifacts: storage,
              parquet:
                createPythonParquetDatasetReviewAdapter(runtimeTaskRegistry),
              finalizer: datasetVersionFinalizer!,
              hasher: datasetVersionHasher,
              workspaceRepository:
                workspaceFoundation.workspaceRepositories.workspaceRepository,
              workspaceAuthorization,
              now: options.now,
            }),
            rejectDatasetReviewRowUseCase: new RejectDatasetReviewRowUseCase({
              repository: datasetVersionRepository,
              catalog: artifactCatalog,
              artifacts: storage,
              parquet:
                createPythonParquetDatasetReviewAdapter(runtimeTaskRegistry),
              finalizer: datasetVersionFinalizer!,
              hasher: datasetVersionHasher,
              workspaceRepository:
                workspaceFoundation.workspaceRepositories.workspaceRepository,
              workspaceAuthorization,
              now: options.now,
            }),
            editDatasetReviewRowUseCase: new EditDatasetReviewRowUseCase({
              repository: datasetVersionRepository,
              catalog: artifactCatalog,
              artifacts: storage,
              parquet:
                createPythonParquetDatasetReviewAdapter(runtimeTaskRegistry),
              finalizer: datasetVersionFinalizer!,
              hasher: datasetVersionHasher,
              workspaceRepository:
                workspaceFoundation.workspaceRepositories.workspaceRepository,
              workspaceAuthorization,
              now: options.now,
            }),
          }
        : undefined;
      const datasetPreparation = composeManagedDatasetPreparationFeature({preparation: {
          sourceIntegrityHasher: datasetVersionHasher,
          readWorkerCapabilities: () => pythonRuntimeFoundation.runtimePort.getCapabilities(),
          taskReconciler,
          runtimeTaskRegistry,
          storageBindings: artifactBindings,
          storage,
          artifactRepoStorage,
          artifactCatalog,
          taskPowerLifecycle: {
            async startTask() {},
            async completeTask() {},
          },
          runtimeCapabilityGuard,
          datasetQualityPolicyProvider:
            createDefaultDatasetQualityPolicyProvider(),
          ...(datasetVersionRepository
            ? {
                datasetVersioning: {
                  hasher: datasetVersionHasher,
                  finalizer: datasetVersionFinalizer!,
                },
              }
            : {}),
          now: options.now,
        }, workspaceRepository: workspaceFoundation.workspaceRepositories.workspaceRepository, workspaceAuthorization,
        ...(ordinaryModelAutomationAdmission ? {readOrdinaryAdmission: () => ordinaryModelAutomationAdmission} :
          options.ordinaryDatasetPreparationAdmission ? {readOrdinaryAdmission: () => options.ordinaryDatasetPreparationAdmission} : {})});
      normalModelOwners?.retain(datasetPreparation, ["observeOriginalDatasetSettlement"]);
      const prepareTrainingDatasetUseCase = datasetPreparation.normalPreparation;
      const contextEmbeddingModels = new ResolveApprovedContextEmbeddingModelUseCase(modelRegistry,
        createLocalContextEmbeddingModelFilesAdapter({allowedRootDirectories: [hfHome, transformersCache]}));
      const originalContext =
        composeManagedContextManagementFeature({generation: {
          ...(organizationDocuments ? {
            resultBytes: createFilesystemContextResultByteStorageAdapter({rootDirectory: registerOptions.storageRootDirectory,
              organizationContextProvider: options.organizationContextProvider}),
            resultSource: createFilesystemContextResultOutputSourceAdapter(),
          } : {}),
          embeddingModels: contextEmbeddingModels,
          taskReconciler,
          runtimeTaskRegistry,
          storageBindings: artifactBindings,
          storage,
          artifactCatalog,
          taskPowerLifecycle: {
            async startTask() {},
            async completeTask() {},
          },
          workspaceRepository:
            workspaceFoundation.workspaceRepositories.workspaceRepository,
          workspaceAuthorization,
          now: options.now,
        }, deleteArtifact: deleteRegisteredArtifact,
        ...(ordinaryModelAutomationAdmission ? {readOrdinaryAdmission: () => ordinaryModelAutomationAdmission,
          readOrdinaryOperationAdmission: () => ordinaryModelAutomationAdmission} : {})});
      const {generation: contextGenerationUseCase, browser: contextBrowserUseCases, contextManagement} = originalContext;
      normalModelOwners?.retain(originalContext, ["observeOriginalContextSettlement", "observeOriginalContextOperationSettlement"]);
      const localModelCheckpointResolver =
        createLocalModelCheckpointResolverAdapter({
          modelRegistry,
          comfyUiCheckpointDirectory: joinHostPath(
            comfyUiInstallRoot,
            "models",
            "checkpoints",
          ),
        });
      const ordinaryImages = composeOrdinaryImageGeneration({generation: {
        ...approvedImageCapabilities,
        taskAuthority: imageTaskAuthority,
        taskReconciler,
        runtimeTaskRegistry,
        modelCheckpointResolver: createRuntimePreparedModelCheckpointResolver({
          runtime: comfyUiSupervisorPort,
          modelCheckpointResolver: localModelCheckpointResolver,
        }),
        runtimeCapabilityGuard,
      }, ...(ordinaryModelAutomationAdmission ? {readOrdinaryAdmission: () => ordinaryModelAutomationAdmission} :
        options.ordinaryImageGenerationAdmission ? {readOrdinaryAdmission: () => options.ordinaryImageGenerationAdmission} : {})});
      normalModelOwners?.retain(ordinaryImages, ["observeOriginalImageSettlement"]);
      if (sharedHeadlessAutomation && normalModelOwners && approvedImageCapabilities?.installedImageTaskPreparation && managedDocuments?.publishWithStableReads && contexts && options.managedHeadlessAgent) {
        managedImages = composeManagedHeadlessImageSources({hostIncarnationId, documents: managedDocuments,
          rootDirectory: registerOptions.storageRootDirectory, contexts, placement: options.managedHeadlessAgent.placement,
          originals: sharedHeadlessAutomation.originals,
          isCurrent() {
            if (hostRetired || !sharedHeadlessAutomation.isCurrent()) return false;
            try {taskReconciler.assertAccepting(); return true;} catch {return false;}
          },
          async getSources() {return Object.freeze({generation: ordinaryImages.generation, models: modelRegistry, installRoot: comfyUiInstallRoot});},
        });
        headlessImageSources.add(managedImages);
      }
      const generateImageUseCase = ordinaryModelAutomationAdmission ? {
        readImageGeneration: ordinaryImages.normalGeneration.readImageGeneration.bind(ordinaryImages.normalGeneration),
        cancelImageGeneration: ordinaryImages.normalGeneration.cancelImageGeneration.bind(ordinaryImages.normalGeneration),
        startImageGeneration(request: Parameters<typeof ordinaryImages.normalGeneration.startImageGeneration>[0],
          context?: Parameters<typeof ordinaryImages.normalGeneration.startImageGeneration>[1]) {
          // Legacy API diagnostics also carry clientSource. It is presentation
          // metadata, not part of the admitted application identity. The
          // original request-context provider supplies actor authority.
          const {workspaceId, requestId, correlationId, organizationId, principalId} = context ?? {};
          return ordinaryImages.normalGeneration.startImageGeneration(request,
            {workspaceId, requestId, correlationId, organizationId, principalId});
        },
      } : ordinaryImages.normalGeneration;
      const listSettingsDefinitionsUseCase = new ListSettingsDefinitionsUseCase(
        {
          settings: applicationSettings,
        },
      );
      const readSettingsUseCase = new ReadSettingsUseCase({
        settings: applicationSettings,
        secrets: applicationSecrets,
      });
      const settingAuthorization =
        options.organizationContextProvider && options.organizationAuthorizer
          ? new AuthorizeApplicationSettingMutationService({
              organizationContext: options.organizationContextProvider,
              authorizer: options.organizationAuthorizer,
            })
          : undefined;
      const updateSettingUseCase = new UpdateSettingUseCase({
        settings: applicationSettings,
        secrets: applicationSecrets,
        authorization: settingAuthorization,
      });
      const clearSettingUseCase = new ClearSettingUseCase({
        settings: applicationSettings,
        secrets: applicationSecrets,
        authorization: settingAuthorization,
      });

      const imageGenerationFinalizationOrchestrator =
        new ImageGenerationFinalizationOrchestratorService({
          taskAuthority: imageTaskAuthority,
          runtimeTaskRegistry,
          organizationContextProvider: options.organizationContextProvider,
          finalizeImageGenerationService: new FinalizeImageGenerationService({
            organizationContextProvider: options.organizationContextProvider,
            imageAssetRegistry,
            generatedImagePersistence:
              createFilesystemGeneratedImagePersistenceAdapter({
                comfyUiOutputRoot: joinHostPath(comfyUiInstallRoot, "output"),
                artifactStorageRoot: registerOptions.storageRootDirectory,
                artifactCatalogAppend: artifactCatalog,
                artifactStorageBinding: artifactBindings,
                logging: loggingPort,
                now: options.now,
                organizationContextProvider:
                  options.organizationContextProvider,
              }),
            now: options.now,
          }),
        });

      const structuredRepositoryOptions = {
        rootDir: registerOptions.storageRootDirectory,
        now: options.now,
        documents: organizationDocuments,
      };
      const assetCompositionWorkspaceAccess = new WorkspaceAssetAccessService({
        workspaceRepository: workspaceFoundation.workspaceRepositories.workspaceRepository, workspaceAuthorization,
      });
      const assetCompositionPlanRepository =
        createLocalAssetCompositionPlanRepositoryAdapter(
          structuredRepositoryOptions,
        );
      const runtimeReadinessBindingRepository =
        createLocalRuntimeReadinessBindingRepositoryAdapter(
          structuredRepositoryOptions,
        );
      const executionPlanRepository = createLocalExecutionPlanRepositoryAdapter(
        structuredRepositoryOptions,
      );
      const executionPlanServices = composeExecutionPlanServices({
        executionPlanRepository,
        runtimeReadinessBindingRepository,
        compositionPlanRepository: assetCompositionPlanRepository,
        now: options.now,
      });
      const conversationRepositories =
        createLocalConversationRepositoryAdapters(structuredRepositoryOptions);
      const executionRunRepositories =
        createLocalExecutionRunRepositoryAdapters(structuredRepositoryOptions);
      const conversationAdmission: OrdinaryConversationAdmission | undefined = ordinaryModelAutomationAdmission
        ? Object.freeze({...ordinaryModelAutomationAdmission, async checkAllowed(scope: Parameters<OrdinaryConversationAdmission["checkAllowed"]>[0]) {
            try {
              const context = ordinaryModelAutomationAdmission.getAuthoritativeContext();
              if (!ordinaryModelAutomationAdmission.isHostCurrent() || !context || !workspaceAuthorization) return false;
              const authorization = workspaceAuthorization;
              const workspaceId = createWorkspaceId(scope.source.workspaceId);
              const authorize = async () => {
                if (!ordinaryModelAutomationAdmission.isHostCurrent()) throw new Error("Original server conversation is unavailable.");
                const workspace = await workspaceFoundation.workspaceRepositories.workspaceRepository.readWorkspace(workspaceId);
                const current = ordinaryModelAutomationAdmission.getAuthoritativeContext();
                if (!ordinaryModelAutomationAdmission.isHostCurrent() || !current || current.organizationId !== context.organizationId ||
                    current.principalId !== context.principalId || !workspace || workspace.workspaceId !== workspaceId ||
                    workspace.organizationId !== context.organizationId || workspace.status !== "active")
                  throw new Error("Original server conversation is unavailable.");
                await authorization.authorizeWorkspaceOperation({workspace, operation: "conversation.model.invoke",
                  requiredScopes: ["workspace:read", "model:read", "runtime:read"]});
                if (!ordinaryModelAutomationAdmission.isHostCurrent()) throw new Error("Original server conversation is unavailable.");
              };
              await authorize();
              const model = await modelRegistry.getModelRecord(workspaceId, scope.runtime.selectedModelRecordId);
              await authorize();
              return model?.workspaceId === workspaceId && model.modelRecordId === scope.runtime.selectedModelRecordId;
            } catch {return false;}
          }}) : undefined;
      const conversationExecutionServices =
        composeConversationExecutionServices({
          ...(conversationAdmission ? {ordinaryConversationAdmission: conversationAdmission} : {}),
          ...conversationRepositories,
          ...executionRunRepositories,
          executionPlanRepository,
          runtimeReadinessBindingRepository,
          assetCompositionPlanRepository,
          adapterCatalog: createPythonConversationalRuntimeAdapterCatalog(),
          runtimeGuard: createPythonConversationalRuntimeGuard(
            pythonRuntimeFoundation.runtimePort,
          ),
          invocationPort:
            createPythonConversationalTextGenerationInvocationAdapter(
              pythonRuntimeFoundation.runtimePort,
              modelRegistry, {taskReconciler},
            ),
          hostCapabilities: {
            submitTurn: "supported",
            cancelTurn: "unsupported",
            retryTurn: "unsupported",
            streaming: false,
          },
          now: options.now,
        });
      normalModelOwners?.retain(conversationExecutionServices, ["observeOriginalConversationSettlement"]);
      const systemRunWorkflow = composeSystemRunWorkflow({
        handlers: [
          createConversationWorkflowHandler({
            executionPlans: executionPlanRepository,
            conversations: conversationExecutionServices,
            now: options.now,
          }),
          ...(systemBuild && systemData
            ? [
                createSystemDataWorkflowHandler({
                  builds: systemBuild.repository,
                  definitions: systemData.definitions,
                  runtime: systemData.runtime,
                  now: options.now,
                }),
              ]
            : []),
          ...(systemBuild && systemReview
            ? [
                createSystemReviewWorkflowHandler({
                  builds: systemBuild.repository,
                  definitions: systemReview.definitions,
                  runtime: systemReview.runtime,
                  now: options.now,
                }),
              ]
            : []),
          ...(systemBuild && systemDeployment
            ? [
                createSystemDeploymentWorkflowHandler({
                  builds: systemBuild.repository,
                  useCases: systemDeployment.useCases,
                  deploymentProfiles: [systemDeploymentProfile],
                  hostApiVersion: "1.0.0",
                  hostCapabilities: [],
                  sandboxQualified: false,
                  installationPolicy: createDefaultSystemDeploymentPolicy(),
                  generateDeploymentId: () =>
                    `system-deployment.${randomUUID()}`,
                  generateRunId: () => `system-deployment-run.${randomUUID()}`,
                  now: options.now,
                }),
              ]
            : []),
        ],
      });

      // These are the same repositories and workflow services used by the app.
      // Reading metadata or saved status never starts a conversation/runtime.
      workflowReadOwners = {
        metadata: new HeadlessWorkflowMetadataUseCase(systemRunWorkflow.useCases),
        status: new HeadlessConversationStatusUseCase({
          sessions: conversationRepositories.conversationSessionRepository,
          turns: conversationRepositories.conversationTurnRepository,
          runs: executionRunRepositories.executionRunRepository,
        }),
      };

      const rootConversation = sharedHeadlessAutomation?.createRootExternalConversation();
      if (messageKeys && managedDocuments && contexts && options.managedHeadlessAgent && !hostRetired &&
          (!sharedHeadlessAutomation || rootConversation) &&
          typeof pythonRuntimeFoundation.runtimePort.startTaskWithoutInstalling === "function" &&
          typeof pythonRuntimeFoundation.supervisor.startWithoutInstalling === "function") {
        const runtimeOwner = pythonRuntimeFoundation.runtimePort;
        const startInstalled = runtimeOwner.startTaskWithoutInstalling!.bind(runtimeOwner);
        const startInstalledWorker = pythonRuntimeFoundation.supervisor.startWithoutInstalling!.bind(pythonRuntimeFoundation.supervisor);
        const unavailableConversationOperation = async (): Promise<never> => { throw new Error("This runtime operation is unavailable to approved conversations."); };
        const originalPreparation = Object.getOwnPropertyDescriptor(runtimeOwner, "prepareConversationTask");
        if (originalPreparation && (!("value" in originalPreparation) || originalPreparation.value !== undefined && typeof originalPreparation.value !== "function"))
          throw new Error("Original conversation preparation is unavailable.");
        const prepareOriginalConversation = originalPreparation?.value?.bind(runtimeOwner) as typeof runtimeOwner.prepareConversationTask;
        const originalRuntime: import("../../../application/ports/runtime").PythonRuntimePort = {
          prepareConversationTask: prepareOriginalConversation ? async (...args: Parameters<NonNullable<typeof prepareOriginalConversation>>) => {
            if (hostRetired) throw new Error("The original conversation host is retired.");
            taskReconciler.assertAccepting();
            return prepareOriginalConversation(...args);
          } : undefined,
          async startTask(request) {
            if (hostRetired) throw new Error("The original conversation host is retired.");
            taskReconciler.assertAccepting();
            return startInstalled(request);
          },
          readTaskStatus: runtimeOwner.readTaskStatus.bind(runtimeOwner),
          getHealthStatus: runtimeOwner.getHealthStatus.bind(runtimeOwner),
          getCapabilities: runtimeOwner.getCapabilities.bind(runtimeOwner),
          cancelTask: unavailableConversationOperation, ensureModelDownloaded: unavailableConversationOperation,
          resolveModelDownloadTaskResult: unavailableConversationOperation, getModelStatus: unavailableConversationOperation,
          unloadModels: unavailableConversationOperation,
        };
        const membershipReader = createStructuredOrganizationRepositories(managedDocuments).memberships;
        const readMembership = membershipReader.readMembership.bind(membershipReader);
        managedConversations = composeManagedHeadlessConversation({ hostIncarnationId, platform: managedDocuments,
          ...(sharedHeadlessAutomation && rootConversation ? {rootConversation,
            retainOriginalInvocation: sharedHeadlessAutomation.originals.retainOriginalInvocation.bind(sharedHeadlessAutomation.originals)} : {}),
          rootDirectory: registerOptions.storageRootDirectory, placement: options.managedHeadlessAgent.placement,
          contexts, keys: messageKeys, getWorkflowMetadata: () => workflowReadOwners?.metadata,
          isHostCurrent: () => { try { if (hostRetired || sharedHeadlessAutomation && !sharedHeadlessAutomation.isCurrent()) return false; taskReconciler.assertAccepting(); return true; } catch { return false; } },
          readRole: async actor => {
            const member = await readMembership(actor);
            return member?.status === "active" && member.organizationId === actor.organizationId &&
              member.principalId === actor.principalId ? member.role : undefined;
          },
          openOriginalServices({ actor, documents, delegatedTurnAdmission, target, isCurrent, stillAllowed }) {
            if (hostRetired || documents.organizationId !== actor.organizationId) throw new Error("Original conversation owner is unavailable.");
            taskReconciler.assertAccepting();
            const ownedOptions = { ...structuredRepositoryOptions, documents };
            const sessions = createLocalConversationRepositoryAdapters(ownedOptions);
            const runs = createLocalExecutionRunRepositoryAdapters(ownedOptions);
            const models = createLocalModelRegistryAdapter({ documents, rootDirectory: registerOptions.storageRootDirectory,
              filePath: joinHostPath(registerOptions.storageRootDirectory, "model-registry", "models.json"),
              now: options.now, discovery: { enabled: false } });
            const scopedRuntime = createManagedConversationRuntime({ originalRuntime, startInstalledWorker,
              isHostCurrent: () => !hostRetired, isCurrent, stillAllowed,
              organizationId: actor.organizationId, workspaceId: target.workspaceId, sessionId: target.sessionId });
            const original = composeConversationExecutionServices({ ...sessions, ...runs, delegatedTurnAdmission,
              executionPlanRepository: createLocalExecutionPlanRepositoryAdapter(ownedOptions),
              runtimeReadinessBindingRepository: createLocalRuntimeReadinessBindingRepositoryAdapter(ownedOptions),
              assetCompositionPlanRepository: createLocalAssetCompositionPlanRepositoryAdapter(ownedOptions),
              adapterCatalog: createPythonConversationalRuntimeAdapterCatalog(),
              runtimeGuard: createPythonConversationalRuntimeGuard(scopedRuntime),
              invocationPort: createPythonConversationalTextGenerationInvocationAdapter(scopedRuntime, models, {taskReconciler}),
              hostCapabilities: { submitTurn: "supported", cancelTurn: "unsupported", retryTurn: "unsupported", streaming: false },
              now: options.now,
            });
            return { sessions: sessions.conversationSessionRepository, submit: original.submitTurn };
          },
        });
      }

      registerExpressApi({
        app: registerOptions.app,
        getHuggingFaceTokenStatus: () =>
          providerCredentials.getHuggingFaceTokenStatus(),
        setHuggingFaceToken: (token) =>
          providerCredentials.setHuggingFaceToken(token),
        clearHuggingFaceToken: () =>
          providerCredentials.clearHuggingFaceToken(),
        storeArtifactUploadUseCase,
        ingestWebsitePageUseCase,
        ingestWebsitePagesBatchUseCase,
        ingestionTasks,
        browseArtifactsUseCase: browseArtifacts,
        readArtifactDetailUseCase: readArtifactDetail,
        readArtifactContentUseCase: readArtifactContent,
        artifactMediaViewRetrieval,
        deleteRegisteredArtifactUseCase: deleteRegisteredArtifact,
        hasArtifactInRepoUseCase: hasArtifactInRepo,
        browseHuggingFaceNamespaceDatasetsUseCase:
          browseHuggingFaceNamespaceDatasets,
        browseHuggingFaceDatasetParquetFilesUseCase:
          browseHuggingFaceDatasetParquetFiles,
        importHuggingFaceFilesUseCase: importHuggingFaceFiles,
        storeArtifactInRepoUseCase: storeArtifactInRepo,
        publishArtifactToRepoUseCase: publishArtifactToRepo,
        verifyPublishedArtifactBackingUseCase: verifyPublishedArtifactBacking,
        verifyImportedArtifactSourceBackingUseCase:
          verifyImportedArtifactSourceBacking,
        registerArtifactFromRepoUseCase: registerArtifactFromRepo,
        localizeArtifactFromRepoUseCase: localizeArtifactFromRepo,
        browseModelsUseCase,
        getModelDetailsUseCase,
        listModelsUseCase,
        listModelFilesUseCase,
        saveModelReferenceUseCase,
        downloadModelUseCase,
        modelDownloadTasksUseCase,
        updateModelRecordUseCase,
        deleteModelRecordUseCase,
        generateImageUseCase,
        imageGenerationFinalizationOrchestrator,
        imageGenerationRuntimeControl,
        imageGenerationLogger,
        listSettingsDefinitionsUseCase,
        readSettingsUseCase,
        updateSettingUseCase,
        clearSettingUseCase,
        modelManagementLogger,
        restartServer: options.restartServer,
        runtimeReadiness,
        prepareTrainingDatasetUseCase,
        contextManagement,
        readDatasetPreparationGenerationCapacity: async () => {
          let decoderAvailable = false;
          let offloadAvailable = false;
          let totalAcceleratorMemoryBytes: number | undefined;
          if (pythonRuntimeFoundation.supervisor.getStatus() === "ready") {
            try {
              const capabilities =
                await pythonRuntimeFoundation.runtimePort.getCapabilities();
              decoderAvailable = capabilities.capabilities.includes(
                PYTHON_RUNTIME_CAPABILITY_DATASET_PREPARATION_CONSTRAINED_JSON,
              );
              offloadAvailable = supportsDatasetPreparationOffload(capabilities.capabilities);
              totalAcceleratorMemoryBytes = normalizePythonRuntimeAcceleratorMemoryBytes(capabilities.totalAcceleratorMemoryBytes);
            } catch {
              decoderAvailable = false;
            }
          }
          return {
            schemaVersion: "1" as const,
            capturedAt: options.now?.() ?? new Date().toISOString(),
            decoderAvailable,
            offloadAvailable,
            schemaSupported: true,
            logicalProcessorCount: cpus().length,
            totalSystemMemoryBytes: totalmem(),
            availableSystemMemoryBytes: freemem(),
            ...(totalAcceleratorMemoryBytes !== undefined ? { totalAcceleratorMemoryBytes } : {}),
          };
        },
        datasetVersionUseCases,
        assetRegistryRead: internalAssetRegistry.workspaceReadFacade,
        workspaceServices: {
          readWorkspaceSummary: workspaceAuthorization && organizationDocuments ? composeWorkspaceSummary({
            workspaceRepository: workspaceFoundation.workspaceRepositories.workspaceRepository,
            authorization: workspaceAuthorization,
            systems: systemBuilder?.repository, builds: systemBuild?.repository, models: modelRegistry,
            artifacts: artifactCatalog,
            countDatasets: datasetVersionRepository ? workspaceId => new CountDatasetReviewTargetsUseCase({repository: datasetVersionRepository, artifacts: storage, workspaceRepository: workspaceFoundation.workspaceRepositories.workspaceRepository, workspaceAuthorization}).execute({workspaceId}) : undefined,
            assetSources: [createLocalAuthoredAssetRepositoryAdapter(structuredRepositoryOptions), createLocalAssetOverrideRepositoryAdapter(structuredRepositoryOptions), createStructuredAssetDerivedCustomizationRepository(organizationDocuments), createStructuredAssetStudioAssetDraftRepository(organizationDocuments)],
          }) : undefined,
          workspaceRepository:
            workspaceFoundation.workspaceRepositories.workspaceRepository,
          workspaceSelectionRepository:
            workspaceFoundation.workspaceRepositories
              .workspaceSelectionRepository,
          createWorkspaceUseCase:
            workspaceFoundation.workspaceUseCases.createWorkspace,
        },
        assetMutationUseCases,
        userLibraryServices: (() => {
          const userLibraryAssetRepository =
            createLocalUserLibraryAssetRepositoryAdapter(
              structuredRepositoryOptions,
            );
          const workspaceUserLibraryLinkRepository =
            createLocalWorkspaceUserLibraryLinkRepositoryAdapter(
              structuredRepositoryOptions,
            );
          return {
            userLibraryAssetRepository,
            workspaceUserLibraryLinkRepository,
            promoteUseCase: undefined,
            linkUseCase: new LinkUserLibraryAssetToWorkspaceUseCase({
              userLibraryAssetRepository,
              workspaceLinkRepository: workspaceUserLibraryLinkRepository,
              now: options.now,
              generateUserLibraryLinkId: () => `link.${randomUUID()}`,
            }),
            copyUseCase: undefined,
            importUseCase: undefined,
            assetRegistryRead: internalAssetRegistry.workspaceReadFacade,
          };
        })(),
        assetAuthoringServices: (() => {
          const assetAuthoringRepositories = {
            authoredAssetRepository: createLocalAuthoredAssetRepositoryAdapter(
              structuredRepositoryOptions,
            ),
            assetDraftRepository: createLocalAssetDraftRepositoryAdapter(
              structuredRepositoryOptions,
            ),
            assetRevisionRepository: createLocalAssetRevisionRepositoryAdapter(
              structuredRepositoryOptions,
            ),
            assetOverrideRepository: createLocalAssetOverrideRepositoryAdapter(
              structuredRepositoryOptions,
            ),
          };
          const unavailableTargetReader: AssetCustomizationTargetReaderPort = {
            async readCustomizationTargetByReference() {
              throw new Error(
                "asset-authoring.customization-target-reader.unavailable",
              );
            },
          };
          const effectiveSummaryReader =
            new WorkspaceAssetAuthoringReadModelService({
              ...assetAuthoringRepositories,
            });
          const derivedCustomizations =
            organizationDocuments && assetImplementation
              ? composeAssetDerivedCustomization({
              publication: assetPublication!,
              workspaceAccess: assetWorkspaceAccess,
                  documents: organizationDocuments,
                  definitions:
                    internalAssetRegistry!.assetKernel.repositories
                      .definitionRepository,
                  implementations: assetImplementation,
                  artifacts: createAssetImplementationArtifactAdapter(storage),
                  authoredAssets:
                    assetAuthoringRepositories.authoredAssetRepository,
                  ensureReady: ensureAssetImplementationReady,
                  now: options.now ?? (() => new Date().toISOString()),
                })
              : undefined;
          return {
            ...createWorkspaceAssetAuthoringReaders({workspaceAccess: assetCompositionWorkspaceAccess, ...assetAuthoringRepositories}),
            ...(derivedCustomizations
              ? { derivedCustomizations: derivedCustomizations.service,
                  readDerivedCustomizationView: derivedCustomizations.viewReader.execute.bind(derivedCustomizations.viewReader) }
              : {}),
            createWorkspaceAuthoredAssetUseCase:
              new CreateWorkspaceAuthoredAssetUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
                authoredAssetRepository:
                  assetAuthoringRepositories.authoredAssetRepository,
                assetRevisionRepository:
                  assetAuthoringRepositories.assetRevisionRepository,
                now: options.now,
                generateAuthoredAssetId: () => randomUUID(),
                generateAssetRevisionId: () => randomUUID(),
              }),
            createAssetDraftUseCase: new CreateAssetDraftUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
              assetDraftRepository:
                assetAuthoringRepositories.assetDraftRepository,
              now: options.now,
              generateAssetDraftId: () => randomUUID(),
            }),
            updateAssetDraftUseCase: new UpdateAssetDraftUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
              assetDraftRepository:
                assetAuthoringRepositories.assetDraftRepository,
              now: options.now,
            }),
            publishAssetDraftUseCase: new PublishAssetDraftUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
              authoredAssetRepository:
                assetAuthoringRepositories.authoredAssetRepository,
              assetDraftRepository:
                assetAuthoringRepositories.assetDraftRepository,
              assetRevisionRepository:
                assetAuthoringRepositories.assetRevisionRepository,
              now: options.now,
              generateAuthoredAssetId: () => randomUUID(),
              generateAssetRevisionId: () => randomUUID(),
            }),
            createAssetOverrideUseCase: new CreateAssetOverrideUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
              assetOverrideRepository:
                assetAuthoringRepositories.assetOverrideRepository,
              targetReader: unavailableTargetReader,
              now: options.now,
              generateAssetOverrideId: () => randomUUID(),
            }),
            updateAssetOverrideUseCase: new UpdateAssetOverrideUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
              assetOverrideRepository:
                assetAuthoringRepositories.assetOverrideRepository,
              now: options.now,
            }),
            disableAssetOverrideUseCase: new DisableAssetOverrideUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
              assetOverrideRepository:
                assetAuthoringRepositories.assetOverrideRepository,
              now: options.now,
            }),
            effectiveSummaryReader,
          };
        })(),
        assetCompositionServices: (() => {
          const effectiveProjectionRepository =
            createLocalEffectiveAssetProjectionRepositoryAdapter(
              structuredRepositoryOptions,
            );
          return {
            createPlan: new CreateAssetCompositionPlanUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
              repository: assetCompositionPlanRepository,
              generatePlanId: () => `plan.${randomUUID()}`,
              now: options.now,
            }),
            updatePlan: new UpdateAssetCompositionPlanUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
              repository: assetCompositionPlanRepository,
              now: options.now,
            }),
            readPlan: new ReadAssetCompositionPlanUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
              repository: assetCompositionPlanRepository,
            }),
            listPlans: new ListAssetCompositionPlansUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
              repository: assetCompositionPlanRepository,
            }),
            archivePlan: new ArchiveAssetCompositionPlanUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
              repository: assetCompositionPlanRepository,
              now: options.now,
            }),
            addProjection: new AddProjectionToCompositionPlanUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
              repository: assetCompositionPlanRepository,
              projectionRepository: effectiveProjectionRepository,
              generateNodeId: () => `node.${randomUUID()}`,
              now: options.now,
            }),
            removeProjection: new RemoveProjectionFromCompositionPlanUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
              repository: assetCompositionPlanRepository,
              now: options.now,
            }),
            connectNodes: new ConnectCompositionNodesUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
              repository: assetCompositionPlanRepository,
              generateRelationshipId: () => `rel.${randomUUID()}`,
              now: options.now,
            }),
            disconnectNodes: new DisconnectCompositionNodesUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
              repository: assetCompositionPlanRepository,
              now: options.now,
            }),
            validatePlan: new ValidateAssetCompositionPlanUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
              repository: assetCompositionPlanRepository,
              projectionRepository: effectiveProjectionRepository,
              now: options.now,
            }),
            readModel: new WorkspaceAssetCompositionReadModelService({ workspaceAccess: assetCompositionWorkspaceAccess,
              compositionPlanRepository: assetCompositionPlanRepository,
            }),
          };
        })(),
        executionPlanServices: {
          executionPlans: {
            create: executionPlanServices.createPlan,
            validate: executionPlanServices.validatePlan,
            readModel: executionPlanServices.readModel,
          },
        },
        conversationExecutionServices: {
          conversations: conversationExecutionServices,
        },
        ...(assetImplementation
          ? {
              assetImplementationServices: {
                listReleases: {
                  async execute(workspaceId) {
                    await ensureAssetImplementationReady();
                    return assetImplementation.useCases.listReleases.execute(
                      workspaceId,
                    );
                  },
                },
                resolve: {
                  async execute(request) {
                    await ensureAssetImplementationReady();
                    return assetImplementation.useCases.resolve.execute(
                      request,
                    );
                  },
                },
              },
            }
          : {}),
        ...(assetPackages
          ? {
              assetPackageServices: {
                inspect: assetPackages.useCases.inspect,
                admit: assetPackages.useCases.admit,
                list: assetPackages.useCases.list,
                activate: assetPackages.useCases.activate,
                disable: assetPackages.useCases.disable,
                rollback: assetPackages.useCases.rollback,
              },
            }
          : {}),
        ...(assetStudio
          ? {
              assetStudioServices: {
                start: assetStudio.useCases.start,
                propose: assetStudio.useCases.propose,
                review: assetStudio.useCases.review,
                read: assetStudio.useCases.read,
                list: assetStudio.useCases.list,
                assetDrafts: assetStudio.useCases.assetDrafts,
              },
            }
          : {}),
        ...(systemBuilder
          ? { systemBuilderServices: { ...systemBuilder.useCases, ...(publishedForms ? { publishedForms } : {}) } }
          : {}),
        ...(systemData
          ? { systemDataServices: { runtime: systemData.runtime,
              ...(systemDataPrincipal ? { readManagedPrincipal: systemDataPrincipal } : {}) } }
          : {}),
        ...(systemReview
          ? { systemReviewServices: { runtime: systemReview.runtime } }
          : {}),
        ...(systemDeployment
          ? {
              systemDeploymentServices: {
                host: {
                  deploymentProfiles: [systemDeploymentProfile],
                  hostApiVersion: "1.0.0",
                  capabilities: [],
                  sandboxQualified: false,
                },
                ...systemDeployment.useCases,
                ...(systemDeployment.publishedLifecycle
                  ? {
                      lifecycleRead: systemDeployment.publishedLifecycle.read,
                      lifecycleInvoke:
                        systemDeployment.publishedLifecycle.invoke,
                    }
                  : {}),
              },
            }
          : {}),
        systemRunWorkflowServices: {
          workflows: systemRunWorkflow.useCases,
        },
        ...(systemBuild ? { systemBuildServices: systemBuild.useCases } : {}),
      });
      return foundationReady;
      };
      // Existing callers await this same readiness owner. Only configured
      // Managed hosts wait for the immutable settings/resource snapshot first.
      assetFoundationReady = getTrainingResources
        ? getTrainingResources().then(completeRegistration)
        : completeRegistration(undefined);
    },
  };
}
