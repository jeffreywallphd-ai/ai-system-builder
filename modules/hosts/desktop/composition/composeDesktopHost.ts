import {captureOriginalHeadlessHostAssembly, captureOriginalTrainingInvocationRegistration, type OriginalHeadlessHostAssemblySelection,
  type CapturedOriginalHeadlessHostAssembly} from "../../shared/composition/originalModelInvocationScope";
import {composeDesktopFrontierAssistant} from "./composeDesktopFrontierAssistant";
import {composeDesktopHeadlessImageSources} from "./composeDesktopHeadlessImageSources";
import {composeDesktopHeadlessImageConnection} from "./composeDesktopHeadlessImageConnection";
import {originalModelPositive} from "../../../application/use-cases/model/original-model-task-support";
import {composeHeadlessQuestionTemplates, type HeadlessQuestionTemplateScope} from "../../shared/composition/composeHeadlessQuestionTemplates";
import {composeInAppHeadlessForward} from "../../shared/composition/composeInAppHeadlessForward";
import {composeOriginalHeadlessReadLifetime, composeOriginalHeadlessLocalFilePreviewLifetime,
  composeOriginalHeadlessProviderFilePreviewLifetime} from "../../shared/composition/composeOriginalHeadlessReadLifetime";
import {AsyncLocalStorage} from "node:async_hooks";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import type {RootInAppFrontierAssistantOptions} from "../../shared/composition/composeInAppFrontierAssistant";
import {HEADLESS_READ_OPERATIONS} from "../../../contracts/headless";
import {ASSISTANT_DEFAULT_MODEL_SETTING, ASSISTANT_PROVIDER_KEY_SETTINGS, normalizeAssistantModelSelection} from "../../../contracts/settings";
import {composeLazyOriginalConversationPort} from "../../shared/composition/composeLazyOriginalConversationPort";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {originalModelServiceMethod} from "../../../application/use-cases/model/original-model-task-support";
import {observeOriginalHeadlessPromise} from "../../shared/composition/originalHeadlessPromise";
import type {OrdinaryConversationAdmission} from "../../shared/composition/composeOrdinaryConversationInvocation";
import {createWorkspaceId} from "../../../contracts/workspace";
import {composeDesktopAssistantSecrets, desktopAssistantSettingDefinitions} from "./composeDesktopAssistantSettings";
import {ReadHeadlessSettingsReadinessUseCase} from "../../../application/use-cases/workspace/read-headless-settings-readiness.use-case";
import type {HeadlessSystemOperationNativePorts} from "../../shared/composition/headlessSystemOperationHost";
import {composeHeadlessSystemReleasePreparation, composeHeadlessSystemReleaseTestRead, type OwnedSystemReleaseTestReader} from "../../shared/composition/headlessSystemReleasePreparation";
import {readAssetDerivedCustomizationDraftViewQuery, type ReadAssetDerivedCustomizationDraftViewQuery} from "../../../contracts/asset-authoring";
import {realpath} from "node:fs/promises";
import {composeDesktopHeadlessTrainingResources} from "./composeDesktopHeadlessTraining";
import type {HeadlessTrainingStartConfiguration} from "../../shared/composition/composeHeadlessModelTrainingStart";
import {createOriginalHeadlessTrainingTaskOwner, type OriginalHeadlessTrainingTaskOwner,
  type OwnedHeadlessTrainingTaskReader, type OwnedHeadlessTrainingCompletionReader} from "../../shared/composition/headlessModelTrainingTasks";
import { createPythonRuntimeStartupDiagnostics } from "../../../adapters/runtime/python";
import {composeHeadlessModelTaskReaders} from "../../shared/composition/headlessModelDownloadTasks";
import { captureStudioStart, captureStudioPropose, captureStudioReview, captureStudioDraftCreate, captureStudioDraftUpdate, captureStudioDraftRead, captureStudioDraftList, captureStudioDraftTransition } from "../../../application/services/asset-studio/capture-studio-requests";
import { capturePackageInspection, capturePackageAdmission, capturePackageActivation } from "../../../application/services/asset-package/capture-package-commands";
import { requireWorkspaceAssetAccess } from "../../../application/services/asset/workspace-asset-access.service";
import { createWorkspaceAssetAuthoringReaders } from "../../../application/services/asset/workspace-asset-authoring-readers";
import { createOwnedTaskReconciler } from "../../shared/createOwnedTaskReconciler";
import { shutdownOwnedTasks } from "../../shared/shutdownOwnedTasks";
import { asyncLazyObject } from "./lazyProxy";
import { composeDesktopHeadlessReads, type DesktopHeadlessReadHandler } from "./composeDesktopHeadlessReads";
import { composeDesktopHeadlessAuthoring } from "./composeDesktopHeadlessAuthoring";
import { composeDesktopHeadlessConversation } from "./composeDesktopHeadlessConversation";
import { composeDesktopHeadlessPlanReview } from "./composeDesktopHeadlessPlanReview";
import { composeDesktopHeadlessPlanApprovals } from "./composeDesktopHeadlessPlanApprovals";
import {composeDesktopHeadlessUserInput} from "./composeDesktopHeadlessUserInput";
import { composeDesktopHeadlessLocalFileSelection } from "./composeDesktopHeadlessLocalFileSelection";
import { registerDesktopSystemChangePoll } from "./registerDesktopSystemChangePoll";
import { registerDesktopHeadlessTaskList } from "./registerDesktopHeadlessTaskList";
import { composeDesktopUiControl, type DesktopUiControlOwner } from "./composeDesktopUiControl";
import {isUiContextPresentationIntent, isUiDataPresentationIntent, isUiModelPresentationIntent} from "../../../contracts/headless";
import {composeHeadlessModelPresentation} from "../../shared/composition/headlessModelPresentation";
import {composeHeadlessDataPresentation} from "../../shared/composition/headlessDataPresentation";
import {composeHeadlessContextPresentation} from "../../shared/composition/headlessContextPresentation";
import { normalizeExecutionRunId } from "../../../contracts/execution-runs";
import { normalizeSystemBuilderRevisionId, normalizeSystemBuilderSystemId } from "../../../contracts/system-builder";
import { composeDesktopHeadlessConnection, type DesktopHeadlessConnection } from "./composeDesktopHeadlessConnection";
import { createStoredDesktopHeadlessAudit, type DesktopHeadlessAudit } from "./desktopHeadlessAudit";
import { isHeadlessHostIncarnationId } from "../../../contracts/headless";
import { ImageGenerationTaskAuthorityService } from "../../../application/services/image/image-generation-task-authority.service";
import { WorkspaceAssetAccessService } from "../../../application/services/asset/workspace-asset-access.service";
import { composeWorkspaceSummary } from "../../shared/composition/composeWorkspaceSummary";
import { CountDatasetReviewTargetsUseCase } from "../../../application/use-cases/dataset-review";
import { createStructuredAssetDerivedCustomizationRepository } from "../../../adapters/persistence/asset-authoring/createStructuredAssetDerivedCustomizationRepository";
import { createStructuredAssetStudioAssetDraftRepository } from "../../../adapters/persistence/asset-studio/createStructuredAssetStudioAssetDraftRepository";
import { createStructuredDatasetVersionRepository } from "../../../adapters/persistence/dataset-version";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { createStructuredHeadlessOperationStore } from "../../../adapters/persistence/system-builder";
import { HeadlessCommittedChangesUseCase } from "../../../application/use-cases/system-builder/headless-committed-changes.use-case";
import { HeadlessConversationStatusUseCase } from "../../../application/use-cases/system-run-workflow/headless-conversation-status.use-case";
import { HeadlessWorkflowMetadataUseCase } from "../../../application/use-cases/system-run-workflow/headless-workflow-metadata.use-case";
import { cpus, freemem, totalmem } from "node:os";
import path from "node:path";
import type { LoggingPort } from "../../../application/ports/logging";
import type {
  ApplicationSecretsPort,
  ApplicationSettingsPort,
  ModelDefaultResolverPort,
} from "../../../application/ports/settings";
import type { PowerSuspensionBlockerPort } from "../../../application/ports/desktop";
import type { AssetCustomizationTargetReaderPort } from "../../../application/ports/asset-authoring";
import { DefaultModelDefaultResolver } from "../../../application/services/settings";
import { ClearSettingUseCase } from "../../../application/use-cases/settings/clear-setting.use-case";
import { ListSettingsDefinitionsUseCase } from "../../../application/use-cases/settings/list-settings-definitions.use-case";
import { ReadSettingsUseCase } from "../../../application/use-cases/settings/read-settings.use-case";
import { ResolveModelDefaultUseCase } from "../../../application/use-cases/settings/resolve-model-default.use-case";
import { UpdateSettingUseCase } from "../../../application/use-cases/settings/update-setting.use-case";
import { CreateWorkspaceUseCase } from "../../../application/use-cases/workspace";
import { LinkUserLibraryAssetToWorkspaceUseCase } from "../../../application/use-cases/user-library";
import {
  CreateAssetDraftUseCase,
  CreateAssetOverrideUseCase,
  CreateWorkspaceAuthoredAssetUseCase,
  DisableAssetOverrideUseCase,
  PublishAssetDraftUseCase,
  UpdateAssetDraftUseCase,
  UpdateAssetOverrideUseCase,
} from "../../../application/use-cases/asset-authoring";
import {
  CreateAuthoredAssetEffectiveProjectionUseCase,
  CreateOverrideEffectiveProjectionUseCase,
  PreviewDraftEffectiveAssetProjectionUseCase,
  RefreshAuthoredAssetEffectiveProjectionUseCase,
  RefreshOverrideEffectiveProjectionUseCase,
} from "../../../application/use-cases/effective-asset-projections";
import {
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
} from "../../../application/use-cases/asset-composition";
import {
  CreateRuntimeReadinessBindingUseCase,
  ValidateRuntimeReadinessBindingUseCase,
  RuntimeRequirementExtractionService,
  RuntimeCapabilityMatchingService,
  RuntimeBindingCandidateSelectionService,
  RuntimeReadinessValidationService,
} from "../../../application/use-cases/runtime-readiness";
import {
  WorkspaceAssetCompositionReadModelService,
  WorkspaceEffectiveAssetProjectionReadModelService,
} from "../../../application/services/asset";
import {
  RuntimeCapabilityInventoryService,
  RuntimeCapabilityInventorySummaryService,
  WorkspaceRuntimeReadinessReadModelService,
} from "../../../application/services/runtime-readiness";
import {
  normalizeRuntimeBindingCandidateId,
  normalizeRuntimeBindingId,
  normalizeRuntimeRequirementId,
} from "../../../contracts/runtime-readiness";
import {
  createLogger,
  type StructuredLogSink,
} from "../../../adapters/observability/logging";
import {
  createInMemorySecretsAdapter,
  createLocalApplicationSettingsAdapter,
} from "../../../adapters/persistence/settings";
import {
  createLocalWorkspaceRepository,
  createLocalWorkspaceSelectionRepository,
  createLocalWorkspaceSystemPackActivationRepository,
} from "../../../adapters/persistence/workspace";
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
import {
  createLocalRuntimeInventoryRepositoryAdapter,
  createLocalRuntimeReadinessBindingRepositoryAdapter,
} from "../../../adapters/persistence/runtime-readiness";
import { createLocalExecutionPlanRepositoryAdapter } from "../../../adapters/persistence/execution-plans";
import { createLocalConversationRepositoryAdapters } from "../../../adapters/persistence/conversations";
import { createLocalDelegatedConversationTurnAdmission } from "../../../adapters/persistence/conversations/createLocalDelegatedConversationTurnAdmission";
import { normalizeExecutionPlanId } from "../../../contracts/execution-plans";
import { createLocalExecutionRunRepositoryAdapters } from "../../../adapters/persistence/execution-runs";
import { composeExecutionPlanServices } from "../../shared/composition/composeExecutionPlanServices";
import { composeConversationExecutionServices } from "../../shared/composition/composeConversationExecutionServices";
import { composeSystemPublishedConversationRuntime } from "../../shared/composition/composeSystemPublishedConversationRuntime";
import {
  createConversationWorkflowHandler,
  createSystemDataWorkflowHandler,
  createSystemDeploymentWorkflowHandler,
  createSystemReviewWorkflowHandler,
} from "../../../application/services/system-run-workflow";
import { composeSystemRunWorkflow } from "../../shared/composition/composeSystemRunWorkflow";
import { registerElectronIpc } from "../../../adapters/transport/ipc-electron/registerElectronIpc";
import type { IpcMainHandlePort } from "../../../adapters/transport/ipc-electron/ipcMainHandlePort";
import type { IpcSenderTrustPolicy } from "../../../adapters/transport/ipc-electron/ipcMainHandlePort";
import { createJsonlSecurityAuditLogAdapter } from "../../../adapters/security/audit/createJsonlSecurityAuditLogAdapter";
import {
  createOrganizationId,
  type LocalIdentityProfile,
} from "../../../contracts/organization";
import { composeDesktopWorkspaceAuthorization } from "./composeDesktopWorkspaceAuthorization";
import {
  createLoggingConfig,
  createTenantPlacementConfig,
  type LoggingConfig,
} from "../../../contracts/config";
import { SHARED_MODEL_STORAGE_DIRECTORY_SETTING_KEY } from "../../../contracts/settings";
import type { LogLevel, LogVerbosity } from "../../../contracts/logging";
import type {
  DesktopPythonRuntimeLogEntry,
  DesktopPythonRuntimeStatusPayload,
} from "../../../contracts/ipc";
import {
  PYTHON_RUNTIME_CAPABILITY_DATASET_PREPARATION_CONSTRAINED_JSON,
  normalizePythonRuntimeAcceleratorMemoryBytes,
  supportsDatasetPreparationOffload,
  type DatasetPreparationGenerationCapacitySnapshot,
} from "../../../contracts/runtime";
import type { HuggingFaceFetchImplementation } from "../../../adapters/storage/huggingface";
import {
  createHuggingFaceTokenConfigStore,
  type HuggingFaceTokenStatus,
} from "../../shared/huggingFaceTokenConfigStore";
import type { InternalAssetRegistryComposition } from "../../shared/composition/composeInternalAssetRegistry";
import { recordDesktopMemorySnapshot } from "../diagnostics";
import { createDesktopRuntimeReadinessService } from "./composeDesktopRuntimeReadiness";
import {
  createDesktopFeatureLifecycleRegistry,
  createDesktopFeatureFailureDetail,
  type DesktopFeatureDisposeReason,
  type DesktopFeatureDisposeResult,
  type DesktopFeatureLifecyclePolicy,
  type DesktopFeatureLifecycleStateEntry,
} from "./featureLifecycle";
import {
  createUnavailablePythonRuntimeStatus,
  type DesktopPythonRuntimeFeature,
} from "./desktopPythonRuntimeHelpers";
import {
  createPythonConversationalRuntimeAdapterCatalog,
  createPythonConversationalRuntimeGuard,
  createPythonConversationalTextGenerationInvocationAdapter,
} from "../../../adapters/runtime/conversational-text-generation";
import type { StructuredDocumentStore } from "../../../adapters/persistence/shared";
import {
  createLocalSqliteSystemRuntimeDatabaseAdapter,
  type LocalSqliteSystemRuntimeDatabaseAdapter,
} from "../../../adapters/persistence/system-runtime";
import { composeSystemBuilder } from "../../shared/composition/composeSystemBuilder";
import type { SystemBuildArtifactPort } from "../../../application/ports/system-build";
import {
  createSha256SystemBuildHasher,
  createSystemBuildArtifactAdapter,
} from "../../../adapters/storage/system-build";
import { composeSystemBuild, type ComposeSystemBuildOptions } from "../../shared/composition/composeSystemBuild";
import { composeSystemData } from "../../shared/composition/composeSystemData";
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
import {
  createDesktopPublishedSystemRuntimeLifecycle,
  type DesktopPublishedSystemRuntimeWindowPort,
} from "./desktopPublishedSystemRuntimeLifecycle";
export {
  createDesktopRuntimeReadinessService,
  type CreateDesktopRuntimeReadinessServiceOptions,
} from "./composeDesktopRuntimeReadiness";

const HUGGING_FACE_TOKEN_SETTING_KEY = "huggingface.token" as const;
function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function readMemoryUsagePercent(): number {
  const totalMemory = totalmem();
  if (totalMemory <= 0) return 0;
  return clampPercent(((totalMemory - freemem()) / totalMemory) * 100);
}

function readCpuUsagePercent(): number {
  const cpuEntries = cpus();
  if (cpuEntries.length === 0) return 0;
  let idleTotal = 0;
  let activeTotal = 0;
  for (const entry of cpuEntries) {
    idleTotal += entry.times.idle;
    activeTotal +=
      entry.times.user + entry.times.nice + entry.times.sys + entry.times.irq;
  }
  const total = idleTotal + activeTotal;
  if (total <= 0) return 0;
  const previous = (
    readCpuUsagePercent as typeof readCpuUsagePercent & {
      previousSample?: { idleTotal: number; activeTotal: number };
    }
  ).previousSample;
  (
    readCpuUsagePercent as typeof readCpuUsagePercent & {
      previousSample?: { idleTotal: number; activeTotal: number };
    }
  ).previousSample = { idleTotal, activeTotal };
  if (!previous) return clampPercent((activeTotal / total) * 100);
  const idleDelta = idleTotal - previous.idleTotal;
  const activeDelta = activeTotal - previous.activeTotal;
  const totalDelta = idleDelta + activeDelta;
  return totalDelta <= 0 ? 0 : clampPercent((activeDelta / totalDelta) * 100);
}

export const DESKTOP_FEATURE_LIFECYCLE_POLICIES = {
  "artifact-local": "retained",
  "artifact-remote": "disposable",
  "asset-registry": "retained",
  "comfyui-install": "retained",
  "comfyui-image-runtime": "explicit-unload-only",
  "runtime-task-registry": "explicit-unload-only",
  "model-registry": "retained",
  "image-generation": "retained",
  "website-ingestion": "disposable",
  "dataset-preparation": "retained",
  "context-management": "retained",
} as const satisfies Record<string, DesktopFeatureLifecyclePolicy>;

export type DesktopFeatureLifecycleKey =
  keyof typeof DESKTOP_FEATURE_LIFECYCLE_POLICIES;

export interface ComposeDesktopHostLoggingOptions {
  verbosity?: string;
  fallbackVerbosity?: LogVerbosity;
  level?: LogLevel;
  includeDiagnostics?: boolean;
}

type DesktopModelAutomationAdmission = NonNullable<import("./composeDesktopModelFeature").ComposeDesktopModelFeatureOptions["ordinaryTrainingAdmission"]>;
type DesktopRootModelAdmission = DesktopModelAutomationAdmission &
  Pick<OrdinaryConversationAdmission, "getAuthoritativeContext" | "isHostCurrent">;

export interface ComposeDesktopHostOptions {
  /** Private original shared assembly; mutually exclusive with the older
   * normal-only selection. No renderer or environment can supply it. */
  headlessHostAutomation?: OriginalHeadlessHostAssemblySelection;
  /** Trusted construction only. No renderer/settings/environment selection or
   * global activation. The caller retains original admission/host ownership. */
  ordinaryModelAutomationAdmission?: DesktopModelAutomationAdmission;
  pythonRuntimeLaunch?: import("./desktopPythonRuntimeInstallation").DesktopPythonRuntimeLaunch;
  localIdentity?: LocalIdentityProfile;
  persistence?: {
    documents: StructuredDocumentStore;
    organizationDocuments?: StructuredDocumentStore;
  };
  logging?: ComposeDesktopHostLoggingOptions;
  logSink?: StructuredLogSink;
  now?: () => string;
  artifactRepo?: {
    huggingFaceAccessToken?: string;
    huggingFaceTokenConfigFilePath?: string;
    huggingFaceFetchImplementation?: HuggingFaceFetchImplementation;
  };
  settings?: { localSettingsFilePath?: string };
  runtimeDataRootDirectory?: string;
  runtimeDatabases?: LocalSqliteSystemRuntimeDatabaseAdapter;
  folderPicker?: {
    selectFolder: (options?: {
      title?: string;
      defaultPath?: string;
    }) => Promise<{ canceled: boolean; path?: string }>;
  };
}

export interface RegisterDesktopArtifactUploadIpcOptions {
  ipcMain: IpcMainHandlePort;
  senderTrust: IpcSenderTrustPolicy;
  storageRootDirectory: string;
  runtimeRootDirectory?: string;
  systemRuntimeWindows?: DesktopPublishedSystemRuntimeWindowPort;
  revealModelPath?: (localPath: string) => Promise<void> | void;
}

export interface DesktopHostComposition {
  loggingPort: LoggingPort;
  loggingConfig: LoggingConfig;
  applicationSettings: ApplicationSettingsPort;
  applicationSecrets: ApplicationSecretsPort;
  systemRuntimeDatabases?: LocalSqliteSystemRuntimeDatabaseAdapter;
  modelDefaultResolver: ModelDefaultResolverPort;
  getHuggingFaceTokenStatus: () => HuggingFaceTokenStatus;
  setHuggingFaceToken: (token: string) => HuggingFaceTokenStatus;
  clearHuggingFaceToken: () => HuggingFaceTokenStatus;
  startPythonRuntime: () => Promise<void>;
  stopPythonRuntime: () => Promise<void>;
  shutdownBackgroundTasks: () => Promise<void>;
  restartPythonRuntime: () => Promise<void>;
  unloadPythonRuntimeModel: () => Promise<void>;
  clearPythonRuntimeLogs: () => Promise<void>;
  readPythonRuntimeStatus: () => Promise<DesktopPythonRuntimeStatusPayload>;
  getPythonRuntimeDiagnostics: () => Promise<{
    status: string;
    healthy: boolean;
    capabilities: string[];
  }>;
  powerSuspensionBlocker: PowerSuspensionBlockerPort;
  registerDesktopIpc: (
    options: RegisterDesktopArtifactUploadIpcOptions,
  ) => void;
  /** Main-process use only; the future connector must authenticate every request. */
  getHeadlessReadHandler: () => DesktopHeadlessReadHandler | undefined;
  /** Private original source handle. No renderer or transport capability. */
  getHeadlessImageSources: () => ReturnType<typeof composeDesktopHeadlessImageSources> | undefined;
  getFrontierAssistant: () => ReturnType<typeof composeDesktopFrontierAssistant> | undefined;
  /** Interactive main-process entry point. Never expose the object to a renderer. */
  getHeadlessConnection: () => DesktopHeadlessConnection | undefined;
  getHeadlessPlanApprovals: () => ReturnType<typeof composeDesktopHeadlessPlanApprovals> | undefined;
  getHeadlessUserInput: () => ReturnType<typeof composeDesktopHeadlessUserInput>;
  getHeadlessLocalFileSelection: () => ReturnType<typeof composeDesktopHeadlessLocalFileSelection> | undefined;
  getUiControlOwner: () => DesktopUiControlOwner | undefined;
  disableWindowTakeover: () => void;
  registerArtifactUploadIpc: (
    options: RegisterDesktopArtifactUploadIpcOptions,
  ) => void;
  getInternalAssetRegistry: () => InternalAssetRegistryComposition | undefined;
  getFeatureLifecycleState: () => DesktopFeatureLifecycleStateEntry[];
  disposeFeature: (
    featureKey: string,
    reason?: DesktopFeatureDisposeReason,
  ) => Promise<DesktopFeatureDisposeResult>;
  markFeatureIdle: (
    featureKey: string,
    reason?: DesktopFeatureDisposeReason,
  ) => boolean;
  disposeIdleFeatures: (
    reason?: DesktopFeatureDisposeReason,
  ) => Promise<DesktopFeatureDisposeResult[]>;
}

function captureDesktopModelAutomationAdmission(options: ComposeDesktopHostOptions,
  observeOriginals: () => Promise<boolean>, isOpen: () => boolean,
  shared?: CapturedOriginalHeadlessHostAssembly): DesktopRootModelAdmission | undefined {
  const failure = () => new Error("Desktop Model automation admission is unavailable.");
  if (types.isProxy(options)) throw failure();
  const property = shared ? {value: {admission: shared.admission, hostIncarnationId: shared.hostIncarnationId,
    registeredClientId: shared.registeredClientId}} : Object.getOwnPropertyDescriptor(options, "ordinaryModelAutomationAdmission");
  if (!property) {
    if ("ordinaryModelAutomationAdmission" in options) throw failure();
    return;
  }
  if (!("value" in property)) throw failure();
  if (property.value === undefined) return;
  if (!property.value || types.isProxy(property.value)) throw failure();
  const selection = readStrictPassiveRecord(property.value, ["admission", "hostIncarnationId", "registeredClientId"]);
  const identity = options.localIdentity, platform = options.persistence?.documents,
    organizationDocuments = options.persistence?.organizationDocuments;
  if (Object.keys(selection).length !== 3 || !isHeadlessHostIncarnationId(selection.hostIncarnationId) ||
      typeof selection.registeredClientId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(selection.registeredClientId) ||
      !identity || types.isProxy(identity) || !platform || platform.organizationId !== undefined ||
      typeof platform.runInOwnedTransaction !== "function" || options.persistence?.organizationDocuments?.organizationId !== identity.organizationId)
    throw failure();
  const admission = selection.admission as DesktopModelAutomationAdmission["admission"];
  const acquire = originalModelServiceMethod(admission, "acquire", failure);
  const actor = Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId});
  const current = () => isOpen() && (!shared || shared.isCurrent()) && options.localIdentity === identity && identity.organizationId === actor.organizationId &&
    identity.principalId === actor.principalId && options.persistence?.documents === platform &&
    options.persistence?.organizationDocuments === organizationDocuments && organizationDocuments?.organizationId === actor.organizationId;
  // Construction inputs are snapshots. Later caller mutation cannot redirect
  // lazy Model entry to a new port, host or client. Original live host/business
  // authority remains on that original admission and the existing Model owners.
  return Object.freeze({hostIncarnationId: selection.hostIncarnationId, registeredClientId: selection.registeredClientId,
    getAuthoritativeContext: () => current() ? actor : undefined, isHostCurrent: current,
    admission: Object.freeze({async acquire(owner: Parameters<typeof admission.acquire>[0]) {
      // The shared original service still arbitrates busy/unknown work. This
      // observes only retained normal owners; it starts no task or cleanup.
      if (!shared) await observeOriginals();
      // No original acquisition has been called. Return a known refusal rather
      // than making the caller retain uncertainty about an unissued request.
      if (!current()) return {kind: "unavailable" as const};
      return Reflect.apply(acquire, admission, [owner]) as ReturnType<typeof admission.acquire>;
    }})});
}

export function composeDesktopHost(
  options: ComposeDesktopHostOptions = {},
): DesktopHostComposition {
  const originalModelObservers: {receiver: object; key: string; method: Function}[] = [];
  let originalModelObserverGeneration = 0;
  const observerFailure = () => new Error("Desktop Model original retirement is unavailable.");
  const retainOriginalModelObservers = (feature: object, keys: readonly string[] = [
    "observeOriginalOrdinaryTrainingSettlement", "observeOriginalOrdinaryValidationSettlement",
    "observeOriginalOrdinaryQueuedDownloadSettlement", "observeOriginalOrdinaryDirectDownloadSettlement"]) => {
    if (originalModelObservers.some(source => source.receiver === feature)) return;
    const sources = keys.map(key => ({receiver: feature, key, method: originalModelServiceMethod(feature, key, observerFailure)}));
    // Reuse the existing original-observation ceiling. Preserve earlier owners
    // if an explicit feature reload creates a new private feature instance.
    if (originalModelObservers.length + sources.length > 256) throw observerFailure();
    originalModelObservers.push(...sources); originalModelObserverGeneration++;
  };
  const observeOriginalModelOwners = async () => {
    const generation = originalModelObserverGeneration, sources = [...originalModelObservers];
    const current = () => generation === originalModelObserverGeneration && sources.every(source =>
      originalModelServiceMethod(source.receiver, source.key, observerFailure) === source.method);
    let complete = true;
    for (const source of sources) {
      if (!current()) throw observerFailure();
      const pending: unknown = Reflect.apply(source.method, source.receiver, []);
      let supported = false;
      const observed = observeOriginalHeadlessPromise(pending, value => {
        if (!supported || typeof value !== "boolean") throw observerFailure(); return value;
      }, () => {throw observerFailure();});
      supported = !!observed && !Object.getOwnPropertyDescriptor(pending, "then");
      if (!supported) {
        if (observed) void Promise.prototype.then.call(observed, undefined, () => {});
        throw observerFailure();
      }
      const settled = await observed;
      if (!current()) throw observerFailure();
      if (settled !== true) complete = false;
    }
    if (!current()) throw observerFailure();
    return complete;
  };
  const sharedHeadlessAutomation = captureOriginalHeadlessHostAssembly(options, options.persistence?.documents);
  const ordinaryModelAutomationAdmission = captureDesktopModelAutomationAdmission(options, observeOriginalModelOwners,
    () => !headlessReadAdmissionClosed, sharedHeadlessAutomation);
  if (sharedHeadlessAutomation && ordinaryModelAutomationAdmission) sharedHeadlessAutomation.bindOriginalOwners(Object.freeze({
    observeOriginalSettlement: observeOriginalModelOwners,
    isCurrent: ordinaryModelAutomationAdmission.isHostCurrent.bind(ordinaryModelAutomationAdmission)}));
  const recordHostMemorySnapshot = (
    milestone: string,
    detail?: Record<string, unknown>,
  ) =>
    recordDesktopMemorySnapshot({
      milestone,
      component: "desktop-host-composition",
      detail,
    });
  const memoizeSyncFeature = <T>(
    milestoneBase: string,
    compose: () => T,
  ): (() => T) => {
    let value: T | undefined;
    return () => {
      if (value !== undefined) return value;
      recordHostMemorySnapshot(`${milestoneBase}.before`);
      value = compose();
      recordHostMemorySnapshot(`${milestoneBase}.after`);
      return value;
    };
  };

  recordHostMemorySnapshot("desktop.host.compose.enter");
  const loggingConfig = createLoggingConfig({
    verbosity: options.logging?.verbosity,
    fallbackVerbosity: options.logging?.fallbackVerbosity,
    level: options.logging?.level,
    includeDiagnostics: options.logging?.includeDiagnostics,
  });
  const loggingPort = createLogger({
    config: loggingConfig,
    host: "desktop",
    component: "desktop-host",
    sink: options.logSink,
    now: options.now,
  });
  recordHostMemorySnapshot("desktop.host.logging.ready");
  const featureLifecycle = createDesktopFeatureLifecycleRegistry({
    loggingPort,
    recordMilestone: recordHostMemorySnapshot,
  });

  const now = options.now ?? (() => new Date().toISOString());
  const organizationDocuments =
    options.persistence?.organizationDocuments ??
    options.persistence?.documents;
  const runtimeLogs: DesktopPythonRuntimeLogEntry[] = [];
  let lastObservedRuntimeHealthSnapshot:
    | { supervisorStatus: string; runtimeStatus: string; healthy: boolean }
    | undefined;
  const pushRuntimeLog = (entry: DesktopPythonRuntimeLogEntry) => {
    runtimeLogs.push(entry);
    if (runtimeLogs.length > 200)
      runtimeLogs.splice(0, runtimeLogs.length - 200);
  };
  const recordRuntimeLog = (
    entry: Omit<DesktopPythonRuntimeLogEntry, "timestamp"> & {
      timestamp?: string;
    },
  ) => {
    const timestamp = entry.timestamp ?? now();
    const normalized: DesktopPythonRuntimeLogEntry = {
      timestamp,
      level: entry.level,
      message: entry.message,
    };
    pushRuntimeLog(normalized);
    void loggingPort.log({
      timestamp,
      level: entry.level,
      verbosity: "normal",
      event: "runtime.python.activity",
      message: normalized.message,
      component: "python-runtime-supervisor",
      data: { severity: entry.level },
    });
  };

  const tokenConfigStore = createHuggingFaceTokenConfigStore({
    filePath:
      options.artifactRepo?.huggingFaceTokenConfigFilePath ??
      "/tmp/ai-system-builder/desktop/hugging-face-token.json",
    fallbackToken: options.artifactRepo?.huggingFaceAccessToken,
  });
  recordHostMemorySnapshot("desktop.host.token-config.ready", {
    tokenConfigured: Boolean(
      options.artifactRepo?.huggingFaceAccessToken?.trim(),
    ),
    tokenConfigPathConfigured: Boolean(
      options.artifactRepo?.huggingFaceTokenConfigFilePath?.trim(),
    ),
  });

  const applicationSettings = createLocalApplicationSettingsAdapter({
    definitions: desktopAssistantSettingDefinitions,
    filePath:
      options.settings?.localSettingsFilePath ??
      "/tmp/ai-system-builder/desktop/application-settings.json",
    documents: options.persistence?.documents,
  });
  recordHostMemorySnapshot("desktop.host.settings.ready", {
    settingsPathConfigured: Boolean(
      options.settings?.localSettingsFilePath?.trim(),
    ),
  });
  const baseApplicationSecrets = createInMemorySecretsAdapter();
  const legacyApplicationSecrets: ApplicationSecretsPort = {
    async setSecret(key, value) {
      await baseApplicationSecrets.setSecret(key, value);
      if (key === HUGGING_FACE_TOKEN_SETTING_KEY)
        tokenConfigStore.setToken(value);
    },
    async getSecret(key) {
      const inMemorySecret = await baseApplicationSecrets.getSecret(key);
      if (inMemorySecret?.trim()) return inMemorySecret;
      if (key === HUGGING_FACE_TOKEN_SETTING_KEY)
        return tokenConfigStore.getToken();
      return undefined;
    },
    async clearSecret(key) {
      await baseApplicationSecrets.clearSecret(key);
      if (key === HUGGING_FACE_TOKEN_SETTING_KEY) tokenConfigStore.clearToken();
    },
    async hasSecret(key) {
      if (await baseApplicationSecrets.hasSecret(key)) return true;
      if (key === HUGGING_FACE_TOKEN_SETTING_KEY)
        return Boolean(tokenConfigStore.getToken()?.trim());
      return false;
    },
  };
  const applicationSecrets = composeDesktopAssistantSecrets(legacyApplicationSecrets, options.settings?.localSettingsFilePath, options.runtimeDataRootDirectory);
  const modelDefaultResolver = new DefaultModelDefaultResolver({
    settings: applicationSettings,
  });
  const readRuntimeSettingString = async (
    key: string,
  ): Promise<string | undefined> => {
    const value = (await applicationSettings.readValues({ keys: [key] }))[0]
      ?.value;
    return typeof value === "string" && value.trim().length > 0
      ? value.trim()
      : undefined;
  };
  const readSharedModelStorageDirectory = () =>
    readRuntimeSettingString(SHARED_MODEL_STORAGE_DIRECTORY_SETTING_KEY);

  const pythonStartupDiagnostics = createPythonRuntimeStartupDiagnostics();
  let getHeadlessTrainingResources: ReturnType<typeof composeDesktopHeadlessTrainingResources> | undefined;
  let pythonRuntimeFoundation: DesktopPythonRuntimeFeature | undefined;
  let pythonRuntimeFoundationPromise:
    Promise<DesktopPythonRuntimeFeature> | undefined;
  const getPythonRuntimeFoundation = async () => {
    if (!pythonRuntimeFoundationPromise) {
      pythonRuntimeFoundationPromise = (async () => {
        recordHostMemorySnapshot(
          "desktop.host.python-runtime-foundation.import.before",
        );
        const module = await import("./composeDesktopPythonRuntimeFeature");
        recordHostMemorySnapshot(
          "desktop.host.python-runtime-foundation.import.after",
        );
        recordHostMemorySnapshot(
          "desktop.host.python-runtime-foundation.compose.before",
        );
        const trainingResources = await getHeadlessTrainingResources?.();
        const feature = await module.composeDesktopPythonRuntimeFeature({
          ...(trainingResources ? {boundedLocalWorkerResourceProfile: trainingResources.workerProfile} : {}),
          launch: options.pythonRuntimeLaunch,
          loggingPort,
          now,
          runtimeLogs,
          recordRuntimeLog,
          startupDiagnostics: pythonStartupDiagnostics,
        });
        const startOwnedPython = feature.supervisor.start.bind(feature.supervisor);
        feature.supervisor.start = async () => { taskReconciler.assertAccepting(); await startOwnedPython(); };
        recordHostMemorySnapshot(
          "desktop.host.python-runtime-foundation.compose.after",
          { baseUrlConfigured: true },
        );
        pythonRuntimeFoundation = feature;
        return feature;
      })().catch(error => { pythonStartupDiagnostics.compositionFailed(); throw error; });
    }
    return pythonRuntimeFoundationPromise;
  };

  const readPythonRuntimeStatus =
    async (): Promise<DesktopPythonRuntimeStatusPayload> => {
      const createGenerationCapacity = (
        decoderAvailable: boolean,
        offloadAvailable = false,
        totalAcceleratorMemoryBytes?: number,
      ): DatasetPreparationGenerationCapacitySnapshot => ({
        schemaVersion: "1",
        capturedAt: (now ?? (() => new Date().toISOString()))(),
        decoderAvailable,
        offloadAvailable,
        schemaSupported: true,
        logicalProcessorCount: cpus().length,
        totalSystemMemoryBytes: totalmem(),
        availableSystemMemoryBytes: freemem(),
        ...(totalAcceleratorMemoryBytes !== undefined ? { totalAcceleratorMemoryBytes } : {}),
      });
      if (!pythonRuntimeFoundationPromise) {
        const status = createUnavailablePythonRuntimeStatus({
          runtimeLogs,
          memoryUsagePercent: readMemoryUsagePercent(),
          cpuUsagePercent: readCpuUsagePercent(),
          generationCapacity: createGenerationCapacity(false),
        });
        if (!lastObservedRuntimeHealthSnapshot) {
          lastObservedRuntimeHealthSnapshot = {
            supervisorStatus: "stopped",
            runtimeStatus: "unavailable",
            healthy: false,
          };
          recordRuntimeLog({
            level: "warn",
            message:
              "Python runtime health changed: supervisor=stopped, status=unavailable, healthy=false.",
          });
          return { ...status, logs: [...runtimeLogs], startupDiagnostics: pythonStartupDiagnostics.read() };
        }
        return { ...status, startupDiagnostics: pythonStartupDiagnostics.read() };
      }
      let resolvedPythonRuntimeFoundation: DesktopPythonRuntimeFeature;
      try { resolvedPythonRuntimeFoundation = await pythonRuntimeFoundationPromise; }
      catch {
        return { ...createUnavailablePythonRuntimeStatus({ runtimeLogs,
          memoryUsagePercent: readMemoryUsagePercent(), cpuUsagePercent: readCpuUsagePercent(),
          generationCapacity: createGenerationCapacity(false) }), supervisorStatus: "failed", startupDiagnostics: pythonStartupDiagnostics.read() };
      }
      const supervisorStatus =
        resolvedPythonRuntimeFoundation.supervisor.getStatus();
      let healthy = false;
      let runtimeStatus =
        supervisorStatus === "ready" ? "ready" : supervisorStatus;
      let capabilities: string[] = [];
      let totalAcceleratorMemoryBytes: number | undefined;
      let loadedModels: DesktopPythonRuntimeStatusPayload["loadedModels"] = [];
      let activeTaskCount = 0;
      if (supervisorStatus === "starting" || supervisorStatus === "ready") {
        try {
          const [health, runtimeCapabilities, modelStatus] = await Promise.all([
            resolvedPythonRuntimeFoundation.runtimePort.getHealthStatus(),
            resolvedPythonRuntimeFoundation.runtimePort.getCapabilities(),
            resolvedPythonRuntimeFoundation.runtimePort.getModelStatus(),
          ]);
          healthy = health.healthy;
          runtimeStatus = health.status.status;
          capabilities = runtimeCapabilities.capabilities;
          totalAcceleratorMemoryBytes = normalizePythonRuntimeAcceleratorMemoryBytes(runtimeCapabilities.totalAcceleratorMemoryBytes);
          loadedModels = modelStatus.loadedModels;
          activeTaskCount = modelStatus.activeTaskCount;
        } catch (error) {
          runtimeStatus = "unavailable";
          const diagnosticsMessage =
            error instanceof Error ? error.message : String(error);
          if (
            lastObservedRuntimeHealthSnapshot?.runtimeStatus !== "unavailable"
          )
            recordRuntimeLog({
              level: "warn",
              message: `Unable to read Python runtime diagnostics: ${diagnosticsMessage}`,
            });
        }
      }
      const nextHealthSnapshot = { supervisorStatus, runtimeStatus, healthy };
      const healthChanged =
        lastObservedRuntimeHealthSnapshot === undefined ||
        lastObservedRuntimeHealthSnapshot.supervisorStatus !==
          nextHealthSnapshot.supervisorStatus ||
        lastObservedRuntimeHealthSnapshot.runtimeStatus !==
          nextHealthSnapshot.runtimeStatus ||
        lastObservedRuntimeHealthSnapshot.healthy !==
          nextHealthSnapshot.healthy;
      if (healthChanged) {
        recordRuntimeLog({
          level: healthy ? "info" : "warn",
          message: `Python runtime health changed: supervisor=${supervisorStatus}, status=${runtimeStatus}, healthy=${healthy}.`,
        });
        lastObservedRuntimeHealthSnapshot = nextHealthSnapshot;
      }
      return {
        supervisorStatus:
          supervisorStatus as DesktopPythonRuntimeStatusPayload["supervisorStatus"],
        healthy,
        runtimeStatus,
        capabilities,
        loadedModels,
        activeTaskCount,
        generationCapacity: createGenerationCapacity(
          capabilities.includes(
            PYTHON_RUNTIME_CAPABILITY_DATASET_PREPARATION_CONSTRAINED_JSON,
          ),
          supervisorStatus === "ready" && healthy &&
            supportsDatasetPreparationOffload(capabilities),
          totalAcceleratorMemoryBytes,
        ),
        systemResources: {
          memoryUsagePercent: readMemoryUsagePercent(),
          cpuUsagePercent: readCpuUsagePercent(),
          gpuUsagePercent: 0,
        },
        logs: [...runtimeLogs],
        startupDiagnostics: pythonStartupDiagnostics.read(),
      };
    };

  const lazyPowerSuspensionBlocker: PowerSuspensionBlockerPort = {
    async startBlocker() {
      return { blockerId: "deferred-power-blocker", active: false };
    },
    async stopBlocker(blockerId: string) {
      return { blockerId, active: false };
    },
    async listBlockers() {
      return [];
    },
  };
  let internalAssetRegistry: InternalAssetRegistryComposition | undefined;
  const systemRuntimeDatabases =
    options.runtimeDatabases ??
    (options.runtimeDataRootDirectory
      ? createLocalSqliteSystemRuntimeDatabaseAdapter({
          dataRootDirectory: options.runtimeDataRootDirectory,
          now: options.now,
        })
      : undefined);
  recordHostMemorySnapshot("desktop.host.compose.return");

  const taskReconciler = createOwnedTaskReconciler();
  let headlessReadHandler: DesktopHeadlessReadHandler | undefined;
  let headlessImageSources: ReturnType<typeof composeDesktopHeadlessImageSources> | undefined;
  let headlessImageConnection: ReturnType<typeof composeDesktopHeadlessImageConnection>;
  let headlessUserInput: ReturnType<typeof composeDesktopHeadlessUserInput>;
  let frontierAssistant: ReturnType<typeof composeDesktopFrontierAssistant> | undefined;
  let headlessConnection: DesktopHeadlessConnection | undefined;
  let headlessPlanApprovals: ReturnType<typeof composeDesktopHeadlessPlanApprovals> | undefined;
  let headlessLocalFileSelection: ReturnType<typeof composeDesktopHeadlessLocalFileSelection> | undefined;
  let headlessConversation: ReturnType<typeof composeDesktopHeadlessConversation> | undefined;
  let uiControlOwner: DesktopUiControlOwner | undefined;
  let headlessAudit: DesktopHeadlessAudit | undefined;
  let headlessReadAdmissionClosed = false;
  const headlessBuildOwners = new Set<Pick<ReturnType<typeof composeDesktopHeadlessPlanReview>, "closeSystemBuildAdmission" | "waitForSystemBuildIdle">>();
  let closeImageAdmission: (() => void) | undefined;
  let stopOwnedImageRuntime: (() => Promise<void>) | undefined;
  let readComfyUiLifecycleState: Parameters<typeof createDesktopRuntimeReadinessService>[0]["readComfyUiLifecycleState"] = () => "uninitialized";
  let readComfyUiInstallStatus: Parameters<typeof createDesktopRuntimeReadinessService>[0]["readComfyUiInstallStatus"] = async () => "unknown";
  return {
    loggingPort,
    loggingConfig,
    applicationSettings,
    applicationSecrets,
    systemRuntimeDatabases,
    modelDefaultResolver,
    powerSuspensionBlocker: lazyPowerSuspensionBlocker,
    getHuggingFaceTokenStatus: () => tokenConfigStore.getStatus(),
    setHuggingFaceToken: (token) => tokenConfigStore.setToken(token),
    clearHuggingFaceToken: () => tokenConfigStore.clearToken(),
    async startPythonRuntime() {
      recordRuntimeLog({ level: "info", message: "Starting Python runtime." });
      await (await getPythonRuntimeFoundation()).supervisor.start();
    },
    async shutdownBackgroundTasks() {
      headlessReadAdmissionClosed = true;
      frontierAssistant?.port.stopAdmission();
      frontierAssistant?.port.close();
      headlessUserInput?.close();
      sharedHeadlessAutomation?.stopAdmission();
      for (const owner of headlessBuildOwners) owner.closeSystemBuildAdmission();
      headlessPlanApprovals = undefined;
      uiControlOwner?.close();
      uiControlOwner = undefined;
      headlessReadHandler = undefined;
      headlessConversation?.stopAdmission();
      taskReconciler.stopAccepting();
      closeImageAdmission?.();
      headlessImageSources?.closeAdmission();
      headlessImageConnection?.closeAdmission();
      const failures: unknown[] = [];
      const failed = (stage: "connection" | "system-owners" | "image-sources" | "owned-runtimes" | "conversation" |
        "model-observers" | "app-observers" | "question-observers" | "audit", error: unknown) => {
        failures.push(error);
        // Diagnostics cannot replace a failed owner or expose its exception.
        try {
          const pending = loggingPort.log({timestamp: now(), level: "warn", verbosity: "minimal",
            event: "desktop.shutdown.unconfirmed", component: "desktop-host",
            message: "A Desktop shutdown check remains unconfirmed.", data: {stage}});
          void Promise.resolve(pending).catch(() => {});
        } catch { /* A broken logger cannot skip another original drain. */ }
      };
      try {await headlessConnection?.close(); headlessConnection = undefined;} catch (error) {failed("connection", error);}
      try {await Promise.all([...headlessBuildOwners].map(owner => owner.waitForSystemBuildIdle())); headlessBuildOwners.clear();} catch (error) {failed("system-owners", error);}
      // Join original lazy setup before stopping runtimes. A late constructor
      // must not create a runtime after its shutdown check has already passed.
      try {await headlessImageConnection?.waitForOperations();} catch (error) {failed("image-sources", error);}
      try {await headlessImageSources?.waitForOperations();} catch (error) {failed("image-sources", error);}
      try {
        await shutdownOwnedTasks({ reconciler: taskReconciler,
          stopPython: async () => { if (pythonRuntimeFoundationPromise) await (await pythonRuntimeFoundationPromise).supervisor.stop(); },
          stopImage: async () => { await stopOwnedImageRuntime?.(); },
        });
      } catch (error) {failed("owned-runtimes", error);}
      try {await headlessConversation?.drain(); headlessConversation = undefined;} catch (error) {failed("conversation", error);}
      if (ordinaryModelAutomationAdmission) {
        try {if (!await observeOriginalModelOwners()) throw observerFailure();} catch (error) {failed("model-observers", error);}
      }
      if (frontierAssistant) {
        try {
          await frontierAssistant.drainOriginalRequests();
          if (!await frontierAssistant.port.observeOriginalSettlement()) throw observerFailure();
        } catch (error) {failed("app-observers", error);}
      }
      if (headlessUserInput) {
        try {if (!await headlessUserInput.observeOriginalSettlement()) throw observerFailure();}
        catch (error) {failed("question-observers", error);}
      }
      try {await headlessAudit?.close(); headlessAudit = undefined;} catch (error) {failed("audit", error);}
      if (failures.length) throw new AggregateError(failures, "Desktop background task shutdown remains unconfirmed.");
    },
    async stopPythonRuntime() {
      if (!pythonRuntimeFoundationPromise) return;
      recordRuntimeLog({ level: "info", message: "Stopping Python runtime." });
      await (await pythonRuntimeFoundationPromise).supervisor.stop();
    },
    async restartPythonRuntime() {
      recordRuntimeLog({
        level: "info",
        message: "Restarting Python runtime.",
      });
      await (await getPythonRuntimeFoundation()).supervisor.restart();
    },
    async unloadPythonRuntimeModel() {
      recordRuntimeLog({
        level: "info",
        message: "Unloading Python runtime generation model from memory.",
      });
      const result = await (
        await getPythonRuntimeFoundation()
      ).runtimePort.unloadModels();
      recordRuntimeLog({
        level: "info",
        message: `Unloaded ${result.unloadedModels.length} Python runtime generation model(s) from memory.`,
      });
    },
    async clearPythonRuntimeLogs() {
      runtimeLogs.splice(0, runtimeLogs.length);
      recordRuntimeLog({
        level: "info",
        message: "Cleared Python runtime activity log.",
      });
    },
    readPythonRuntimeStatus,
    async getPythonRuntimeDiagnostics() {
      const status = await readPythonRuntimeStatus();
      return {
        status: status.runtimeStatus,
        healthy: status.healthy,
        capabilities: status.capabilities,
      };
    },
    getInternalAssetRegistry() {
      return internalAssetRegistry;
    },
    getFeatureLifecycleState: featureLifecycle.getFeatureLifecycleState,
    getHeadlessReadHandler: () => headlessReadHandler,
    getHeadlessImageSources: () => headlessImageSources,
    getFrontierAssistant: () => frontierAssistant,
    getHeadlessConnection: () => headlessConnection,
    getHeadlessPlanApprovals: () => headlessPlanApprovals,
    getHeadlessUserInput: () => headlessUserInput,
    getHeadlessLocalFileSelection: () => headlessLocalFileSelection,
    getUiControlOwner: () => uiControlOwner,
    disableWindowTakeover() {
      headlessConnection?.stopPresentationAdmission();
      uiControlOwner?.close();
      uiControlOwner = undefined;
    },
    disposeFeature: featureLifecycle.disposeFeature,
    markFeatureIdle: featureLifecycle.markFeatureIdle,
    disposeIdleFeatures: featureLifecycle.disposeIdleFeatures,
    registerDesktopIpc(registerOptions) {
      const trainingRootDirectory = registerOptions.storageRootDirectory;
      getHeadlessTrainingResources ??= composeDesktopHeadlessTrainingResources({settings: applicationSettings,
        rootDirectory: trainingRootDirectory});
      recordHostMemorySnapshot("desktop.host.ipc-registration.enter", {
        hasRuntimeRootDirectory: Boolean(registerOptions.runtimeRootDirectory),
        hasStorageRootDirectory: Boolean(registerOptions.storageRootDirectory),
      });
      const getStartupWorkspaceShell = memoizeSyncFeature(
        "desktop.host.startup-workspace-shell.compose",
        () => {
          const workspaceRepository = createLocalWorkspaceRepository({
            rootDirectory: registerOptions.storageRootDirectory,
            documents: organizationDocuments,
          });
          const workspaceSelectionRepository =
            createLocalWorkspaceSelectionRepository({
              rootDirectory: registerOptions.storageRootDirectory,
              documents: organizationDocuments,
            });
          const systemPackActivationRepository =
            createLocalWorkspaceSystemPackActivationRepository({
              rootDirectory: registerOptions.storageRootDirectory,
              documents: organizationDocuments,
            });
          const createWorkspaceUseCase = new CreateWorkspaceUseCase({
            workspaceRepository,
            workspaceSelectionRepository,
            systemPackActivationRepository,
            organizationId: organizationDocuments?.organizationId,
          });
          return {
            workspaceRepository,
            workspaceSelectionRepository,
            systemPackActivationRepository,
            createWorkspaceUseCase,
          };
        },
      );
      const startupWorkspaceShell = getStartupWorkspaceShell();
      const workspaceAuthorization =
        options.persistence?.documents && options.localIdentity
          ? composeDesktopWorkspaceAuthorization({
              documents: options.persistence.documents,
              localIdentity: options.localIdentity,
              audit: createJsonlSecurityAuditLogAdapter(
                path.join(
                  registerOptions.storageRootDirectory,
                  "security",
                  "authorization-audit.jsonl",
                ),
              ),
              now: options.now,
            })
          : undefined;
      const assetWorkspaceAccess = new WorkspaceAssetAccessService({ workspaceRepository: startupWorkspaceShell.workspaceRepository, workspaceAuthorization });
      const headlessLifecycleProfile = {
        id: "local-desktop",
        label: "This computer",
        deploymentProfile: "local-desktop",
        availableCapabilities: [],
        permittedTrustLevels: [
          "system-trusted",
          "organization-approved",
          "workspace-approved",
        ],
        hostApiVersion: "1.0.0",
        toolchainProfile: "ai-system-builder/1.0.0",
      } as const;
      const imageTaskAuthority = new ImageGenerationTaskAuthorityService({ workspaceRepository: startupWorkspaceShell.workspaceRepository, workspaceAuthorization, organizationContextProvider: options.localIdentity ? { getCurrentOrganizationContext: () => ({ organizationId: options.localIdentity!.organizationId, principalId: options.localIdentity!.principalId }) } : undefined });
      const runtimeReadiness = createDesktopRuntimeReadinessService({
        readPythonSupervisorState: () => {
          const status = pythonRuntimeFoundation?.supervisor.getStatus();
          return status === "starting" ||
            status === "ready" ||
            status === "failed"
            ? status
            : "stopped";
        },
        readComfyUiLifecycleState: () => readComfyUiLifecycleState(),
        readComfyUiInstallStatus: () => readComfyUiInstallStatus(),
        now,
      });
      const getArtifactFeatures = featureLifecycle.registerAsyncFeature({
        featureKey: "artifact-local",
        policy: DESKTOP_FEATURE_LIFECYCLE_POLICIES["artifact-local"],
        milestoneBase: "desktop.host.artifact-features",
        importFeature: async () => {
          const module = await import("./composeDesktopArtifactFeature");
          return () =>
            module.composeDesktopArtifactFeature({
              storageRootDirectory: registerOptions.storageRootDirectory,
              loggingPort,
              now: options.now,
              workspaceShell: startupWorkspaceShell,
              workspaceAuthorization,
              documents: organizationDocuments,
            });
        },
      });
      const getArtifactRemoteFeatures = featureLifecycle.registerAsyncFeature({
        featureKey: "artifact-remote",
        policy: DESKTOP_FEATURE_LIFECYCLE_POLICIES["artifact-remote"],
        milestoneBase: "desktop.host.artifact-remote-features",
        importFeature: async () => {
          const module = await import("./composeDesktopArtifactRemoteFeature");
          return async () =>
            module.composeDesktopArtifactRemoteFeature({
              artifacts: await getArtifactFeatures(),
              workspaceShell: startupWorkspaceShell,
              workspaceAuthorization,
              loggingPort,
              now: options.now,
              tokenProvider: () => tokenConfigStore.getToken(),
              huggingFaceFetchImplementation:
                options.artifactRepo?.huggingFaceFetchImplementation,
            });
        },
      });
      const getAssetFeatures = featureLifecycle.registerAsyncFeature({
        featureKey: "asset-registry",
        policy: DESKTOP_FEATURE_LIFECYCLE_POLICIES["asset-registry"],
        milestoneBase: "desktop.host.asset-features",
        importFeature: async () => {
          const module = await import("./composeDesktopAssetFeature");
          return async () =>
            module.composeDesktopAssetFeature({
              workspaceAccess: assetWorkspaceAccess,
              storageRootDirectory: registerOptions.storageRootDirectory,
              now,
              readSharedModelStorageDirectory,
              artifacts: await getArtifactFeatures(),
              documents: organizationDocuments,
              onInternalAssetRegistry: (registry) => {
                internalAssetRegistry = registry;
              },
            });
        },
      });
      const getComfyUiInstallFeatures = featureLifecycle.registerAsyncFeature({
        featureKey: "comfyui-install",
        policy: DESKTOP_FEATURE_LIFECYCLE_POLICIES["comfyui-install"],
        milestoneBase: "desktop.host.comfyui-install-features",
        importFeature: async () => {
          const module = await import("./composeDesktopComfyUiInstallFeature");
          return () =>
            module.composeDesktopComfyUiInstallFeature({
              runtimeRootDirectory: registerOptions.runtimeRootDirectory,
              loggingPort,
            });
        },
      });
      const getComfyUiImageRuntimeFeatures =
        featureLifecycle.registerAsyncFeature({
          featureKey: "comfyui-image-runtime",
          policy: DESKTOP_FEATURE_LIFECYCLE_POLICIES["comfyui-image-runtime"],
          milestoneBase: "desktop.host.comfyui-image-runtime-features",
          importFeature: async () => {
            const module =
              await import("./composeDesktopComfyUiImageRuntimeFeature");
            return async () => {
              const feature = await module.composeDesktopComfyUiImageRuntimeFeature({
                runtimeRootDirectory: registerOptions.runtimeRootDirectory,
                loggingPort,
                applicationSettings,
                readRuntimeSettingString,
                getArtifacts: getArtifactFeatures,
                assertAccepting: () => taskReconciler.assertAccepting(),
              });
              readComfyUiLifecycleState = () => feature.supervisorPort.getLifecycleState();
              const startOwnedImage = feature.supervisorPort.start.bind(feature.supervisorPort);
              feature.supervisorPort.start = async () => { taskReconciler.assertAccepting(); await startOwnedImage(); };
              taskReconciler.assertAccepting();
              readComfyUiInstallStatus = async () => (await feature.installer.getInstallStatus({ targetId: "comfyui", installRoot: feature.installRoot })).status;
              closeImageAdmission = () => feature.imageRuntimeTaskRegistry.closeAdmission();
              stopOwnedImageRuntime = async () => { await feature.supervisorPort.stop(); await feature.imageRuntimeTaskRegistry.settleAfterRuntimeStop(); };
              return feature;
            };
          },
        });
      const getRuntimeTaskFeatures = featureLifecycle.registerAsyncFeature({
        featureKey: "runtime-task-registry",
        policy: DESKTOP_FEATURE_LIFECYCLE_POLICIES["runtime-task-registry"],
        milestoneBase: "desktop.host.runtime-task-features",
        importFeature: async () => {
          const module = await import("./composeDesktopRuntimeTaskFeature");
          return async () =>
            module.composeDesktopRuntimeTaskFeature({
              pythonRuntimeFoundation: await getPythonRuntimeFoundation(),
              imageRuntimeTaskRegistry: (await getComfyUiImageRuntimeFeatures())
                .imageRuntimeTaskRegistry,
              runtimeReadiness,
              taskReconciler,
              recordMilestone: recordHostMemorySnapshot,
            });
        },
      });
      let modelDownloadTaskOwner: import("../../../application/use-cases/model").ModelDownloadTasksUseCase | undefined;
      const getModelFeatures = featureLifecycle.registerAsyncFeature({
        featureKey: "model-registry",
        policy: DESKTOP_FEATURE_LIFECYCLE_POLICIES["model-registry"],
        milestoneBase: "desktop.host.model-features",
        importFeature: async () => {
          const module = await import("./composeDesktopModelFeature");
          return () => {
            const feature = module.composeDesktopModelFeature({
              ...(ordinaryModelAutomationAdmission ? {
                ordinaryTrainingAdmission: ordinaryModelAutomationAdmission,
                ordinaryValidationAdmission: ordinaryModelAutomationAdmission,
                ordinaryQueuedDownloadAdmission: ordinaryModelAutomationAdmission,
                ordinaryDirectDownloadAdmission: ordinaryModelAutomationAdmission,
              } : {}),
              taskReconciler,
              validation: options.localIdentity && options.persistence?.documents && workspaceAuthorization ? {
                identity: options.localIdentity, platform: options.persistence.documents,
                workspaces: startupWorkspaceShell.workspaceRepository, authorization: workspaceAuthorization,
              } : undefined,
              storageRootDirectory: registerOptions.storageRootDirectory,
              now,
              documents: organizationDocuments,
              tokenProvider: () => tokenConfigStore.getToken(),
              readSharedModelStorageDirectory,
              getArtifacts: getArtifactFeatures,
              getRuntimeTaskFeatures,
              getPythonRuntimeFoundation,
              revealModelPath: registerOptions.revealModelPath,
            });
            modelDownloadTaskOwner = feature.modelDownloadTasksUseCase;
            if (ordinaryModelAutomationAdmission) retainOriginalModelObservers(feature);
            return feature;
          };
        },
      });
      const getImageGenerationFeatures = featureLifecycle.registerAsyncFeature({
        featureKey: "image-generation",
        policy: DESKTOP_FEATURE_LIFECYCLE_POLICIES["image-generation"],
        milestoneBase: "desktop.host.image-generation-features",
        importFeature: async () => {
          const module = await import("./composeDesktopImageGenerationFeature");
          return async () => {
            const feature = module.composeDesktopImageGenerationFeature({
              ...(ordinaryModelAutomationAdmission ? {ordinaryImageGenerationAdmission: ordinaryModelAutomationAdmission} : {}),
              storageRootDirectory: registerOptions.storageRootDirectory,
              loggingPort,
              now,
              recordRuntimeLog,
              taskAuthority: imageTaskAuthority,
              artifacts: await getArtifactFeatures(),
              assets: await getAssetFeatures(),
              runtime: await getRuntimeTaskFeatures(),
              comfyUi: await getComfyUiImageRuntimeFeatures(),
            });
            if (ordinaryModelAutomationAdmission) retainOriginalModelObservers(feature, ["observeOriginalImageSettlement"]);
            return feature;
          };
        },
      });
      const getIngestionFeatures = featureLifecycle.registerAsyncFeature({
        featureKey: "website-ingestion",
        policy: DESKTOP_FEATURE_LIFECYCLE_POLICIES["website-ingestion"],
        milestoneBase: "desktop.host.ingestion-features",
        importFeature: async () => {
          const module = await import("./composeDesktopIngestionFeature");
          return async () =>
            module.composeDesktopIngestionFeature({
              artifacts: await getArtifactFeatures(),
              remoteArtifacts: await getArtifactRemoteFeatures(),
              storageRootDirectory: registerOptions.storageRootDirectory,
              documents: organizationDocuments,
              workspaceRepository: startupWorkspaceShell.workspaceRepository,
              workspaceAuthorization,
              organizationContextProvider: options.localIdentity
                ? {
                    getCurrentOrganizationContext: () => ({
                      organizationId: options.localIdentity!.organizationId,
                      principalId: options.localIdentity!.principalId,
                    }),
                  }
                : undefined,
              now: options.now,
            });
        },
      });
      const getDatasetPreparationFeatures =
        featureLifecycle.registerAsyncFeature({
          featureKey: "dataset-preparation",
          policy: DESKTOP_FEATURE_LIFECYCLE_POLICIES["dataset-preparation"],
          milestoneBase: "desktop.host.dataset-preparation-features",
          importFeature: async () => {
            const module =
              await import("./composeDesktopDatasetPreparationFeature");
            return async () => {
              const feature = module.composeDesktopDatasetPreparationFeature({
                ...(ordinaryModelAutomationAdmission ? {ordinaryDatasetPreparationAdmission: ordinaryModelAutomationAdmission} : {}),
                artifacts: await getArtifactFeatures(),
                runtime: await getRuntimeTaskFeatures(),
                readWorkerCapabilities: async () =>
                  (await getPythonRuntimeFoundation()).runtimePort.getCapabilities(),
                getArtifactRemoteFeatures,
                documents: organizationDocuments,
                workspaceRepository: startupWorkspaceShell.workspaceRepository,
                workspaceAuthorization,
                now: options.now,
              });
              if (ordinaryModelAutomationAdmission) retainOriginalModelObservers(feature, ["observeOriginalDatasetSettlement"]);
              return feature;
            };
          },
        });
      // Context is retained by the existing lifecycle. Proposals may inspect its
      // already loaded owner, but must never create runtime dependencies.
      let contextResultOwner: (import("../../shared/composition/headlessContextResults").HeadlessContextResultOwner &
        Pick<import("../../../application/use-cases/context-management").ContextGenerationUseCase, "readAdmittedContextTask">) | undefined;
      let contextQueryOwner: import("../../shared/composition/headlessContextQueryExecution").HeadlessContextQueryOwner | undefined;
      const getContextManagementFeatures =
        featureLifecycle.registerAsyncFeature({
          featureKey: "context-management",
          policy: DESKTOP_FEATURE_LIFECYCLE_POLICIES["context-management"],
          milestoneBase: "desktop.host.context-management-features",
          importFeature: async () => {
            const module =
              await import("./composeDesktopContextManagementFeature");
            return async () => {
              const feature = module.composeDesktopContextManagementFeature({
                ...(ordinaryModelAutomationAdmission ? {
                  ordinaryContextGenerationAdmission: ordinaryModelAutomationAdmission,
                  ordinaryContextOperationAdmission: ordinaryModelAutomationAdmission,
                } : {}),
                artifacts: await getArtifactFeatures(),
                runtime: await getRuntimeTaskFeatures(),
                embeddingModels: {async resolveExistingModel(witness, context, stillAllowed) {
                  const models = await getModelFeatures();
                  if (!await stillAllowed()) return;
                  return models.contextEmbeddingModels.resolveExistingModel(witness, context, stillAllowed);
                }},
                workspaceRepository:
                  startupWorkspaceShell.workspaceRepository,
                workspaceAuthorization,
                now: options.now,
              });
              if (ordinaryModelAutomationAdmission) retainOriginalModelObservers(feature,
                ["observeOriginalContextSettlement", "observeOriginalContextOperationSettlement"]);
              contextResultOwner = feature.generation;
              contextQueryOwner = feature.browser;
              return feature;
            };
          },
        });
      const structuredRepositoryOptions = {
        rootDir: registerOptions.storageRootDirectory,
        now: options.now,
        documents: organizationDocuments,
      };
      const systemBuilder = organizationDocuments
        ? composeSystemBuilder({
            documents: organizationDocuments,
            journalChanges: organizationDocuments.organizationId !== undefined,
            definitions: {
              async readExactDefinition(reference) {
                await getAssetFeatures();
                return internalAssetRegistry?.assetKernel.repositories.definitionRepository.getDefinition(
                  reference,
                );
              },
            },
            assetRegistryRead: {
              listDefinitionCards: async (query) =>
                (
                  await getAssetFeatures()
                ).assetRegistryRead.listDefinitionCards(query),
              readDefinitionDetail: async (reference, readOptions) =>
                (
                  await getAssetFeatures()
                ).assetRegistryRead.readDefinitionDetail(
                  reference,
                  readOptions,
                ),
              readDefinitionDetails: async (references, readOptions) =>
                (await getAssetFeatures()).assetRegistryRead.readDefinitionDetails(
                  references,
                  readOptions,
                ),
            },
            modelRegistry: {
              listModels: async (request) =>
                (await getModelFeatures()).modelRegistry.listModels(request),
              getModelRecord: async (workspaceId, modelRecordId) =>
                (await getModelFeatures()).modelRegistry.getModelRecord(
                  workspaceId,
                  modelRecordId,
                ),
            },
            generateSystemId: () => `system.${randomUUID()}`,
            now: options.now,
          })
        : undefined;
      const systemBuildArtifacts: SystemBuildArtifactPort = {
        async putImmutable(request) {
          return createSystemBuildArtifactAdapter(
            (await getArtifactFeatures()).storage,
          ).putImmutable(request);
        },
        async readVerified(workspaceId, descriptor) {
          return createSystemBuildArtifactAdapter(
            (await getArtifactFeatures()).storage,
          ).readVerified(workspaceId, descriptor);
        },
      };
      const systemBuildOptions: ComposeSystemBuildOptions | undefined =
        organizationDocuments && systemBuilder
          ? {
              documents: organizationDocuments,
              systemBuilder,
              resolver: {
                async resolve(request) {
                  const implementation = (await getAssetFeatures())
                    .assetImplementation;
                  if (!implementation)
                    return {
                      status: "blocked",
                      definitionRef: request.definitionRef,
                      selectedFacets: [],
                      diagnostics: [
                        {
                          severity: "error",
                          code: "implementation.unavailable",
                          message:
                            "Asset implementation storage is unavailable.",
                        },
                      ],
                    };
                  return implementation.useCases.resolve.execute(request);
                },
              },
              artifacts: systemBuildArtifacts,
              hasher: createSha256SystemBuildHasher(),
              guidedProfile: headlessLifecycleProfile,
              now: options.now,
            }
          : undefined;
      const systemBuild = systemBuildOptions ? composeSystemBuild(systemBuildOptions) : undefined;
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
      const formIdentity = options.localIdentity;
      const formDocuments = options.persistence?.documents;
      const publishedForms = systemBuilder && systemBuild && systemData && workspaceAuthorization && formIdentity && formDocuments
        ? composePublishedSystemForms({
            systems: systemBuilder.repository, builds: systemBuild.repository, artifacts: systemBuildArtifacts,
            hasher: createSha256SystemBuildHasher(), systemData, workspaceAccess: assetWorkspaceAccess,
            organizations: { getCurrentOrganizationContext: () => ({ organizationId: formIdentity.organizationId, principalId: formIdentity.principalId }) },
            memberships: createStructuredOrganizationRepositories(formDocuments).memberships,
            revocations: { async listRevokedImplementationReleaseIds(_workspaceId, releaseIds) {
              const implementation = (await getAssetFeatures()).assetImplementation;
              if (!implementation) throw new Error("Asset implementation revocation storage is unavailable.");
              return (await implementation.repository.listRevocations(releaseIds)).map((entry) => entry.releaseId);
            } },
          }) : undefined;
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
          const implementation = (await getAssetFeatures())
            .assetImplementation;
          if (!implementation)
            throw new Error(
              "Asset implementation revocation storage is unavailable.",
            );
          return (
            await implementation.repository.listRevocations(releaseIds)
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
                deploymentProfiles: ["local-desktop"],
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
                hostTargetId: "local-desktop",
                deploymentProfile: "local-desktop",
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
      const headlessSystemOperationNativePorts: HeadlessSystemOperationNativePorts | undefined =
        systemDeployment?.publishedLifecycle && systemRuntimeDatabases && systemDeploymentReleaseBindings ? {
          runtime: systemDeployment.runtime, databases: systemRuntimeDatabases, artifacts: systemBuildArtifacts,
          revocations: systemDeploymentRevocations,
          resolveReleaseBindings: deployment => systemDeploymentReleaseBindings.resolve(deployment),
          getHostPolicy: () => ({hostTargetId: "local-desktop", deploymentProfile: "local-desktop", hostApiVersion: "1.0.0",
            hostCapabilities: [], sandboxQualified: false, installationPolicy: createDefaultSystemDeploymentPolicy()}),
        } : undefined;
      let systemReviewPromise:
        Promise<ReturnType<typeof composeSystemReview>> | undefined;
      const getSystemReview =
        organizationDocuments && systemBuild
          ? () =>
              (systemReviewPromise ??= getArtifactFeatures().then((artifacts) =>
                composeSystemReview({
                  documents: organizationDocuments,
                  builds: systemBuild.repository,
                  buildArtifacts: systemBuildArtifacts,
                  artifacts: artifacts.artifactBrowserRead,
                  content: artifacts.artifactMediaViewRetrieval,
                  generateAuditId: () => `system-review-audit.${randomUUID()}`,
                  now: options.now,
                }),
              ))
          : undefined;
      const userLibraryAssetRepository =
        createLocalUserLibraryAssetRepositoryAdapter(
          structuredRepositoryOptions,
        );
      const authoredAssetRepository = createLocalAuthoredAssetRepositoryAdapter(
        structuredRepositoryOptions,
      );
      const assetDraftRepository = createLocalAssetDraftRepositoryAdapter(
        structuredRepositoryOptions,
      );
      const assetRevisionRepository = createLocalAssetRevisionRepositoryAdapter(
        structuredRepositoryOptions,
      );
      const assetOverrideRepository = createLocalAssetOverrideRepositoryAdapter(
        structuredRepositoryOptions,
      );
      const effectiveAssetProjectionRepository =
        createLocalEffectiveAssetProjectionRepositoryAdapter(
          structuredRepositoryOptions,
        );
      const assetCompositionWorkspaceAccess = new WorkspaceAssetAccessService({
        workspaceRepository: startupWorkspaceShell.workspaceRepository, workspaceAuthorization,
      });
      const assetCompositionPlanRepository =
        createLocalAssetCompositionPlanRepositoryAdapter(
          structuredRepositoryOptions,
        );
      const unavailableCustomizationTargetReader: AssetCustomizationTargetReaderPort =
        {
          async readCustomizationTargetByReference() {
            return undefined;
          },
        };

      const assetAuthoringUseCases = {
        createWorkspaceAuthoredAssetUseCase:
          new CreateWorkspaceAuthoredAssetUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
            authoredAssetRepository,
            assetRevisionRepository,
            generateAuthoredAssetId: () => `authored.${randomUUID()}`,
            generateAssetRevisionId: () => `revision.${randomUUID()}`,
            now: options.now,
          }),
        createAssetDraftUseCase: new CreateAssetDraftUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
          assetDraftRepository,
          generateAssetDraftId: () => `draft.${randomUUID()}`,
          now: options.now,
        }),
        updateAssetDraftUseCase: new UpdateAssetDraftUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
          assetDraftRepository,
          now: options.now,
        }),
        publishAssetDraftUseCase: new PublishAssetDraftUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
          assetDraftRepository,
          authoredAssetRepository,
          assetRevisionRepository,
          generateAuthoredAssetId: () => `authored.${randomUUID()}`,
          generateAssetRevisionId: () => `revision.${randomUUID()}`,
          now: options.now,
        }),
        createAssetOverrideUseCase: new CreateAssetOverrideUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
          assetOverrideRepository,
          targetReader: {
            async readCustomizationTargetByReference() {
              return undefined;
            },
          },
          generateAssetOverrideId: () => `override.${randomUUID()}`,
          now: options.now,
        }),
        updateAssetOverrideUseCase: new UpdateAssetOverrideUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
          assetOverrideRepository,
          now: options.now,
        }),
        disableAssetOverrideUseCase: new DisableAssetOverrideUseCase({ workspaceAccess: assetCompositionWorkspaceAccess,
          assetOverrideRepository,
          now: options.now,
        }),
      };
      const effectiveAssetProjectionReadModel =
        new WorkspaceEffectiveAssetProjectionReadModelService({
          projectionRepository: effectiveAssetProjectionRepository,
        });
      const assetCompositionReadModel =
        new WorkspaceAssetCompositionReadModelService({ workspaceAccess: assetCompositionWorkspaceAccess,
          compositionPlanRepository: assetCompositionPlanRepository,
        });
      const workspaceUserLibraryLinkRepository =
        createLocalWorkspaceUserLibraryLinkRepositoryAdapter(
          structuredRepositoryOptions,
        );

      const runtimeInventoryRepository =
        createLocalRuntimeInventoryRepositoryAdapter(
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
      const conversationIdentity = options.localIdentity;
      const platformDocuments = options.persistence?.documents;
      const delegatedTurnAdmission = conversationIdentity && platformDocuments?.runInOwnedTransaction &&
        organizationDocuments?.organizationId === conversationIdentity.organizationId
        ? createLocalDelegatedConversationTurnAdmission({
          ...structuredRepositoryOptions,
          documents: organizationDocuments,
          platform: {
            documents: platformDocuments,
            async authorize(owner, workspaceId, planId, planRevision) {
              if (headlessReadAdmissionClosed) return false;
              try {
                const documents = owner.forOrganization(conversationIdentity.organizationId);
                const workspaces = createLocalWorkspaceRepository({ rootDirectory: registerOptions.storageRootDirectory, documents });
                const workspace = await workspaces.readWorkspace(workspaceId);
                if (workspace?.workspaceId !== workspaceId || workspace.organizationId !== conversationIdentity.organizationId ||
                    workspace.status !== "active") return false;
                await composeDesktopWorkspaceAuthorization({ documents: owner, localIdentity: conversationIdentity }).authorizeWorkspaceOperation({
                  workspace, operation: "headless.conversation.admit", requiredScopes: ["workspace:read", "asset:read", "asset:write", "runtime:read"],
                });
                const plan = await createLocalExecutionPlanRepositoryAdapter({ ...structuredRepositoryOptions, documents })
                  .getExecutionPlanById(workspaceId, normalizeExecutionPlanId(planId));
                return Boolean(plan?.id === planId && plan.workspaceId === workspaceId && plan.updatedAt === planRevision &&
                  plan.status === "ready-for-review" && !plan.archivedAt && !headlessReadAdmissionClosed);
              } catch { return false; }
            },
          },
        }) : undefined;
      const conversationAdmission: OrdinaryConversationAdmission | undefined = ordinaryModelAutomationAdmission
        ? Object.freeze({...ordinaryModelAutomationAdmission, async checkAllowed(scope: Parameters<OrdinaryConversationAdmission["checkAllowed"]>[0]) {
            try {
              if (!ordinaryModelAutomationAdmission.isHostCurrent() || !workspaceAuthorization) return false;
              const workspaceId = createWorkspaceId(scope.source.workspaceId);
              const authorize = async () => {
                if (!ordinaryModelAutomationAdmission.isHostCurrent()) throw observerFailure();
                const workspace = await startupWorkspaceShell.workspaceRepository.readWorkspace(workspaceId);
                if (!ordinaryModelAutomationAdmission.isHostCurrent() || !workspace || workspace.workspaceId !== workspaceId || workspace.status !== "active" ||
                    workspace.organizationId !== ordinaryModelAutomationAdmission.getAuthoritativeContext()?.organizationId)
                  throw observerFailure();
                await workspaceAuthorization.authorizeWorkspaceOperation({workspace, operation: "conversation.model.invoke",
                  requiredScopes: ["workspace:read", "model:read", "runtime:read"]});
                if (!ordinaryModelAutomationAdmission.isHostCurrent()) throw observerFailure();
              };
              const models = await getModelFeatures();
              await authorize();
              const model = await models.modelRegistry.getModelRecord(workspaceId, scope.runtime.selectedModelRecordId);
              await authorize();
              return model?.workspaceId === workspaceId && model.modelRecordId === scope.runtime.selectedModelRecordId;
            } catch {return false;}
          }}) : undefined;
      const conversationExecutionServices =
        composeConversationExecutionServices({
          ...(conversationAdmission ? {ordinaryConversationAdmission: conversationAdmission} : {}),
          ...conversationRepositories,
          ...executionRunRepositories,
          delegatedTurnAdmission,
          executionPlanRepository,
          runtimeReadinessBindingRepository,
          assetCompositionPlanRepository,
          adapterCatalog: createPythonConversationalRuntimeAdapterCatalog(),
          runtimeGuard: {
            async getRuntimeStatus(adapterId) {
              return createPythonConversationalRuntimeGuard(
                (await getPythonRuntimeFoundation()).runtimePort,
              ).getRuntimeStatus(adapterId);
            },
          },
          invocationPort: composeLazyOriginalConversationPort({
            async resolve() {
              return createPythonConversationalTextGenerationInvocationAdapter(
                (await getPythonRuntimeFoundation()).runtimePort,
                {
                  listModels: (request) =>
                    getModelFeatures().then((features) =>
                      features.modelRegistry.listModels(request),
                    ),
                  getModelRecord: (workspaceId, modelRecordId) =>
                    getModelFeatures().then((features) =>
                      features.modelRegistry.getModelRecord(
                        workspaceId,
                        modelRecordId,
                      ),
                    ),
                }, {taskReconciler},
              );
            },
          }),
          hostCapabilities: {
            submitTurn: "supported",
            cancelTurn: "unsupported",
            retryTurn: "unsupported",
            streaming: false,
          },
          now: options.now,
        });
      if (ordinaryModelAutomationAdmission) retainOriginalModelObservers(conversationExecutionServices, ["observeOriginalConversationSettlement"]);
      const publishedConversationRuntime =
        systemDeployment?.publishedConversationAuthority
          ? composeSystemPublishedConversationRuntime({
              ...(conversationAdmission ? {ordinaryConversationAdmission: conversationAdmission} : {}),
              authority: systemDeployment.publishedConversationAuthority,
              runtimeRepositorySessions:
                systemDeployment.runtimeRepositorySessions,
              adapterCatalog: createPythonConversationalRuntimeAdapterCatalog(),
              runtimeGuard: {
                async getRuntimeStatus(adapterId) {
                  return createPythonConversationalRuntimeGuard(
                    (await getPythonRuntimeFoundation()).runtimePort,
                  ).getRuntimeStatus(adapterId);
                },
              },
              invocationPort: composeLazyOriginalConversationPort({
                async resolve() {
                  return createPythonConversationalTextGenerationInvocationAdapter(
                    (await getPythonRuntimeFoundation()).runtimePort,
                    {
                      listModels: (listRequest) =>
                        getModelFeatures().then((features) =>
                          features.modelRegistry.listModels(listRequest),
                        ),
                      getModelRecord: (workspaceId, modelRecordId) =>
                        getModelFeatures().then((features) =>
                          features.modelRegistry.getModelRecord(
                            workspaceId,
                            modelRecordId,
                          ),
                        ),
                    }, {taskReconciler},
                  );
                },
              }),
              now: options.now,
            })
          : undefined;
      if (ordinaryModelAutomationAdmission && publishedConversationRuntime)
        retainOriginalModelObservers(publishedConversationRuntime, ["observeOriginalConversationSettlement"]);
      const loadSystemReview = getSystemReview;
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
          ...(systemBuild && loadSystemReview
            ? [
                createSystemReviewWorkflowHandler({
                  builds: systemBuild.repository,
                  definitions: {
                    resolve: async (workspaceId, releaseId) =>
                      (await loadSystemReview()).definitions.resolve(
                        workspaceId,
                        releaseId,
                      ),
                  },
                  runtime: {
                    describe: async (query) =>
                      (await loadSystemReview()).runtime.describe(query),
                    browse: async (query) =>
                      (await loadSystemReview()).runtime.browse(query),
                    detail: async (query) =>
                      (await loadSystemReview()).runtime.detail(query),
                    preview: async (query) =>
                      (await loadSystemReview()).runtime.preview(query),
                    listAudit: async (query) =>
                      (await loadSystemReview()).runtime.listAudit(query),
                  },
                  now: options.now,
                }),
              ]
            : []),
          ...(systemBuild && systemDeployment
            ? [
                createSystemDeploymentWorkflowHandler({
                  builds: systemBuild.repository,
                  useCases: systemDeployment.useCases,
                  deploymentProfiles: ["local-desktop"],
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
      const runtimeReadinessV2 = {
        inventory: new RuntimeCapabilityInventoryService(
          runtimeInventoryRepository,
          [],
          now,
        ),
        inventorySummary: new RuntimeCapabilityInventorySummaryService(
          runtimeInventoryRepository,
        ),
        createBinding: new CreateRuntimeReadinessBindingUseCase({
          compositionRepository: assetCompositionPlanRepository,
          inventoryRepository: runtimeInventoryRepository,
          bindingRepository: runtimeReadinessBindingRepository,
          requirementExtractionService:
            new RuntimeRequirementExtractionService(),
          capabilityMatchingService: new RuntimeCapabilityMatchingService(),
          candidateSelectionService:
            new RuntimeBindingCandidateSelectionService(),
          nextReadinessBindingId: () => `rrb.${randomUUID()}`,
          nextRequirementId: () =>
            normalizeRuntimeRequirementId(`req.${randomUUID()}`),
          nextBindingCandidateId: () =>
            normalizeRuntimeBindingCandidateId(`rbc.${randomUUID()}`),
          nextBindingId: () => normalizeRuntimeBindingId(`rb.${randomUUID()}`),
          now: options.now,
        }),
        readModel: new WorkspaceRuntimeReadinessReadModelService({
          bindingRepository: runtimeReadinessBindingRepository,
          inventoryRepository: runtimeInventoryRepository,
        }),
        validateBinding: new ValidateRuntimeReadinessBindingUseCase({
          bindingRepository: runtimeReadinessBindingRepository,
          validationService: new RuntimeReadinessValidationService(),
          compositionRepository: assetCompositionPlanRepository,
          now: options.now,
        }),
      };

      const settingsUseCases = {
        listSettingsDefinitionsUseCase: new ListSettingsDefinitionsUseCase({
          settings: applicationSettings,
        }),
        readSettingsUseCase: new ReadSettingsUseCase({
          settings: applicationSettings,
          secrets: applicationSecrets,
        }),
        updateSettingUseCase: new UpdateSettingUseCase({
          settings: applicationSettings,
          secrets: applicationSecrets,
        }),
        clearSettingUseCase: new ClearSettingUseCase({
          settings: applicationSettings,
          secrets: applicationSecrets,
        }),
        resolveModelDefaultUseCase: new ResolveModelDefaultUseCase({
          modelDefaultResolver,
        }),
      };

      const markDisposableFeatureReleased = (featureKey: string) => ({
        afterCall: () => {
          featureLifecycle.markFeatureIdle(featureKey, "feature-release");
        },
      });
      recordHostMemorySnapshot(
        "desktop.host.ipc-registration.lazy-handlers.before",
      );
      registerElectronIpc({
        recordMilestone: recordHostMemorySnapshot,
        startup: {
          ipcMain: registerOptions.ipcMain,
          pythonRuntime: {
            startPythonRuntime: async () =>
              (await getPythonRuntimeFoundation()).supervisor.start(),
            stopPythonRuntime: async () => {
              if (pythonRuntimeFoundationPromise)
                await (await pythonRuntimeFoundationPromise).supervisor.stop();
            },
            restartPythonRuntime: async () =>
              (await getPythonRuntimeFoundation()).supervisor.restart(),
            unloadPythonRuntimeModel: async () => {
              const result = await (
                await getPythonRuntimeFoundation()
              ).runtimePort.unloadModels();
              recordRuntimeLog({
                level: "info",
                message: `Unloaded ${result.unloadedModels.length} Python runtime generation model(s) from memory.`,
              });
            },
            clearPythonRuntimeLogs: async () => {
              runtimeLogs.splice(0, runtimeLogs.length);
              recordRuntimeLog({
                level: "info",
                message: "Cleared Python runtime activity log.",
              });
            },
            readPythonRuntimeStatus,
          },
          runtimeReadiness,
          runtimeReadinessV2,
          executionPlans: {
            create: executionPlanServices.createPlan,
            validate: executionPlanServices.validatePlan,
            readModel: executionPlanServices.readModel,
          },
          workspaceServices: {
            ...startupWorkspaceShell,
            summarySenderTrust: registerOptions.senderTrust,
            readWorkspaceSummary: workspaceAuthorization && organizationDocuments ? composeWorkspaceSummary({
              workspaceRepository: startupWorkspaceShell.workspaceRepository,
              authorization: workspaceAuthorization,
              systems: systemBuilder?.repository, builds: systemBuild?.repository,
              models: asyncLazyObject(async () => {
                const { createLocalModelRegistryAdapter } = await import("../../../adapters/persistence/model");
                return createLocalModelRegistryAdapter({filePath: `${registerOptions.storageRootDirectory}/model-registry/models.json`, rootDirectory: registerOptions.storageRootDirectory, documents: organizationDocuments, discovery: {enabled: false}});
              }),
              artifacts: {async browseArtifactCatalogRecords(request, context) {return (await getArtifactFeatures()).artifactCatalog.browseArtifactCatalogRecords(request, context);}, async readArtifactCatalogRecord(request, context) {return (await getArtifactFeatures()).artifactCatalog.readArtifactCatalogRecord(request, context);}},
              countDatasets: workspaceId => new CountDatasetReviewTargetsUseCase({repository: createStructuredDatasetVersionRepository(organizationDocuments), artifacts: {async hasArtifact(request, context) {return (await getArtifactFeatures()).storage.hasArtifact(request, context);}}, workspaceRepository: startupWorkspaceShell.workspaceRepository, workspaceAuthorization}).execute({workspaceId}),
              assetSources: [authoredAssetRepository, assetOverrideRepository, createStructuredAssetDerivedCustomizationRepository(organizationDocuments), createStructuredAssetStudioAssetDraftRepository(organizationDocuments)],
            }) : undefined,
          },
          settingsUseCases,
          selectFolder: options.folderPicker?.selectFolder,
          featureLifecycle: {
            getFeatureLifecycleState: featureLifecycle.getFeatureLifecycleState,
            disposeIdleFeatures: () =>
              featureLifecycle.disposeIdleFeatures("explicit-dev-action"),
          },
        },
        artifact: {
          ipcMain: registerOptions.ipcMain,
          senderTrust: registerOptions.senderTrust,
          tokens: {
            getHuggingFaceTokenStatus: () => tokenConfigStore.getStatus(),
            setHuggingFaceToken: (token) => tokenConfigStore.setToken(token),
            clearHuggingFaceToken: () => tokenConfigStore.clearToken(),
          },
          getArtifactFeature: getArtifactFeatures,
          getArtifactRemoteFeature: getArtifactRemoteFeatures,
          remoteLifecycle: markDisposableFeatureReleased("artifact-remote"),
        },
        asset: {
          ipcMain: registerOptions.ipcMain,
          getAssetFeature: getAssetFeatures,
        },
        model: {
          ipcMain: registerOptions.ipcMain,
          getModelFeature: getModelFeatures,
          reportOperationFailure: (operation, error) =>
            loggingPort.log({
              timestamp: new Date().toISOString(),
              level: "error",
              verbosity: "normal",
              event: "desktop.host.model.operation.failed",
              message:
                "A desktop model operation failed with bounded diagnostics.",
              component: "desktop-host-model-feature",
              data: {
                featureKey: "model-registry",
                stage: operation,
                ...createDesktopFeatureFailureDetail(error),
              },
            }),
        },
        imageGeneration: {
          ipcMain: registerOptions.ipcMain,
          getImageGenerationFeature: getImageGenerationFeatures,
          lifecycle: markDisposableFeatureReleased("image-generation"),
        },
        runtime: {
          ipcMain: registerOptions.ipcMain,
          getComfyUiFeature: getComfyUiInstallFeatures,
        },
        ingestion: {
          ipcMain: registerOptions.ipcMain,
          senderTrust: registerOptions.senderTrust,
          getIngestionFeature: getIngestionFeatures,
          lifecycle: markDisposableFeatureReleased("website-ingestion"),
        },
        datasetPreparation: {
          ipcMain: registerOptions.ipcMain,
          getDatasetPreparationFeature: getDatasetPreparationFeatures,
          lifecycle: markDisposableFeatureReleased("dataset-preparation"),
          getAuthoritativeRequestContext: options.localIdentity
            ? () => ({
                organizationId: options.localIdentity!.organizationId,
                principalId: options.localIdentity!.principalId,
              })
            : undefined,
        },
        contextManagement: {
          ipcMain: registerOptions.ipcMain,
          senderTrust: registerOptions.senderTrust,
          getContextManagementFeature: getContextManagementFeatures,
          lifecycle: markDisposableFeatureReleased("context-management"),
          getAuthoritativeRequestContext: options.localIdentity
            ? () => ({
                organizationId: options.localIdentity!.organizationId,
                principalId: options.localIdentity!.principalId,
              })
            : undefined,
        },
        assetAuthoring: {
          ipcMain: registerOptions.ipcMain,
          senderTrust: registerOptions.senderTrust,
          ...assetAuthoringUseCases,
          ...createWorkspaceAssetAuthoringReaders({workspaceAccess: assetCompositionWorkspaceAccess, authoredAssetRepository, assetDraftRepository, assetRevisionRepository, assetOverrideRepository}),
          readDerivedCustomizationView: organizationDocuments && platformDocuments ? async (input: ReadAssetDerivedCustomizationDraftViewQuery) => {
            const query = readAssetDerivedCustomizationDraftViewQuery(input);
            if (!query) return undefined;
            await requireWorkspaceAssetAccess(assetWorkspaceAccess, query.workspaceId, "asset-authoring.customization.read", "asset:read");
            const {composeAssetSavedCustomizationView} = await import("../../shared/composition/composeAssetSavedCustomizationView");
            const {createAssetImplementationArtifactAdapter} = await import("../../../adapters/storage/asset-implementation");
            const reader = composeAssetSavedCustomizationView({documents: platformDocuments,
              organizationId: organizationDocuments.organizationId!, definitionScope: "organization",
              rootDirectory: registerOptions.storageRootDirectory, workspaceAccess: assetWorkspaceAccess,
              artifacts: createAssetImplementationArtifactAdapter((await getArtifactFeatures()).storage)});
            return reader.execute(query);
          } : undefined,
          getDerivedCustomizations: async (context) => {
            const {operation, workspaceId} = context;
            const reads = ["listTargets", "readTarget", "list", "read"];
            const writes = ["create", "update", "review", "publish", "abandon"];
            if (!reads.includes(operation) && !writes.includes(operation)) throw new Error("Derived customization is unavailable.");
            await requireWorkspaceAssetAccess(assetWorkspaceAccess, workspaceId, `asset-authoring.customization.${operation}`, reads.includes(operation) ? "asset:read" : "asset:write");
            return (await getAssetFeatures()).derivedCustomizations?.service;
          },
        },
        userLibrary: {
          ipcMain: registerOptions.ipcMain,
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
          assetRegistryRead: {
            listDefinitionCards: async (query) =>
              (await getAssetFeatures()).assetRegistryRead.listDefinitionCards(
                query,
              ),
            readDefinitionDetail: async (reference, options) =>
              (await getAssetFeatures()).assetRegistryRead.readDefinitionDetail(
                reference,
                options,
              ),
            readDefinitionDetails: async (references, options) =>
              (await getAssetFeatures()).assetRegistryRead.readDefinitionDetails(
                references,
                options,
              ),
          },
        },
        effectiveAssetProjections: {
          ipcMain: registerOptions.ipcMain,
          projectionRepository: effectiveAssetProjectionRepository,
          readModel: effectiveAssetProjectionReadModel,
          createAuthored: new CreateAuthoredAssetEffectiveProjectionUseCase({
            projectionRepository: effectiveAssetProjectionRepository,
            authoredAssetRepository,
            assetRevisionRepository,
            generateEffectiveAssetProjectionId: () =>
              `projection.${randomUUID()}`,
            now: options.now,
          }),
          refreshAuthored: new RefreshAuthoredAssetEffectiveProjectionUseCase({
            projectionRepository: effectiveAssetProjectionRepository,
            authoredAssetRepository,
            assetRevisionRepository,
            now: options.now,
          }),
          previewDraft: new PreviewDraftEffectiveAssetProjectionUseCase({
            assetDraftRepository,
            generateEffectiveAssetProjectionId: () =>
              `projection.${randomUUID()}`,
            now: options.now,
          }),
          createOverride: new CreateOverrideEffectiveProjectionUseCase({
            projectionRepository: effectiveAssetProjectionRepository,
            assetOverrideRepository,
            targetReader: unavailableCustomizationTargetReader,
            generateEffectiveAssetProjectionId: () =>
              `projection.${randomUUID()}`,
            now: options.now,
          }),
          refreshOverride: new RefreshOverrideEffectiveProjectionUseCase({
            projectionRepository: effectiveAssetProjectionRepository,
            assetOverrideRepository,
            targetReader: unavailableCustomizationTargetReader,
            now: options.now,
          }),
        },
        assetComposition: {
          ipcMain: registerOptions.ipcMain,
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
            projectionRepository: effectiveAssetProjectionRepository,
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
            projectionRepository: effectiveAssetProjectionRepository,
            now: options.now,
          }),
          readModel: assetCompositionReadModel,
        },
        conversations: {
          ipcMain: registerOptions.ipcMain,
          conversations: conversationExecutionServices,
        },
        assetImplementations: {
          ipcMain: registerOptions.ipcMain,
          listReleases: {
            async execute(workspaceId) {
              const implementation = (await getAssetFeatures())
                .assetImplementation;
              if (!implementation)
                throw new Error("Asset implementation storage is unavailable.");
              return implementation.useCases.listReleases.execute(workspaceId);
            },
          },
          resolve: {
            async execute(request) {
              const implementation = (await getAssetFeatures())
                .assetImplementation;
              if (!implementation)
                throw new Error("Asset implementation storage is unavailable.");
              return implementation.useCases.resolve.execute(request);
            },
          },
        },
        assetPackages: {
          ipcMain: registerOptions.ipcMain,
          senderTrust: registerOptions.senderTrust,
          inspect: {
            async execute(command) {
              try { command = capturePackageInspection(command); }
              catch { return {ok: false as const, error: {code: "package-inspection-rejected", message: "Package could not be safely quarantined."}}; }
              await requireWorkspaceAssetAccess(assetWorkspaceAccess, command.workspaceId, "asset-package.inspect", "asset:write");
              const feature = (await getAssetFeatures()).assetPackages;
              if (!feature)
                throw new Error("Asset package storage is unavailable.");
              return feature.useCases.inspect.execute(command);
            },
          },
          admit: {
            async execute(command) {
              command = capturePackageAdmission(command);
              await requireWorkspaceAssetAccess(assetWorkspaceAccess, command.workspaceId, "asset-package.admit", "asset:write");
              const feature = (await getAssetFeatures()).assetPackages;
              if (!feature)
                throw new Error("Asset package storage is unavailable.");
              return feature.useCases.admit.execute(command);
            },
          },
          list: {
            async execute(workspaceId) {
              await requireWorkspaceAssetAccess(assetWorkspaceAccess, workspaceId, "asset-package.list", "asset:read");
              const feature = (await getAssetFeatures()).assetPackages;
              if (!feature)
                throw new Error("Asset package storage is unavailable.");
              return feature.useCases.list.execute(workspaceId);
            },
          },
          activate: {
            async execute(command) {
              command = capturePackageActivation(command);
              await requireWorkspaceAssetAccess(assetWorkspaceAccess, command.workspaceId, "asset-package.activate", "asset:write");
              const feature = (await getAssetFeatures()).assetPackages;
              if (!feature)
                throw new Error("Asset package storage is unavailable.");
              return feature.useCases.activate.execute(command);
            },
          },
          disable: {
            async execute(command) {
              command = capturePackageActivation(command);
              await requireWorkspaceAssetAccess(assetWorkspaceAccess, command.workspaceId, "asset-package.disable", "asset:write");
              const feature = (await getAssetFeatures()).assetPackages;
              if (!feature)
                throw new Error("Asset package storage is unavailable.");
              return feature.useCases.disable.execute(command);
            },
          },
          rollback: {
            async execute(command) {
              command = capturePackageActivation(command);
              await requireWorkspaceAssetAccess(assetWorkspaceAccess, command.workspaceId, "asset-package.rollback", "asset:write");
              const feature = (await getAssetFeatures()).assetPackages;
              if (!feature)
                throw new Error("Asset package storage is unavailable.");
              return feature.useCases.rollback.execute(command);
            },
          },
        },
        assetStudio: {
          ipcMain: registerOptions.ipcMain,
          senderTrust: registerOptions.senderTrust,
          start: {
            async execute(command) {
              command = captureStudioStart(command);
              await requireWorkspaceAssetAccess(assetWorkspaceAccess, command.workspaceId, "asset-studio.start", "asset:write");
              const feature = (await getAssetFeatures()).assetStudio;
              if (!feature)
                throw new Error("Asset Studio storage is unavailable.");
              return feature.useCases.start.execute(command);
            },
          },
          propose: {
            async execute(command) {
              command = captureStudioPropose(command);
              await requireWorkspaceAssetAccess(assetWorkspaceAccess, command.workspaceId, "asset-studio.propose", "asset:write");
              const feature = (await getAssetFeatures()).assetStudio;
              if (!feature)
                throw new Error("Asset Studio storage is unavailable.");
              return feature.useCases.propose.execute(command);
            },
          },
          review: {
            async execute(command) {
              command = captureStudioReview(command);
              await requireWorkspaceAssetAccess(assetWorkspaceAccess, command.workspaceId, "asset-studio.review", "asset:write");
              const feature = (await getAssetFeatures()).assetStudio;
              if (!feature)
                throw new Error("Asset Studio storage is unavailable.");
              return feature.useCases.review.execute(command);
            },
          },
          read: {
            async execute(workspaceId, workflowId) {
              await requireWorkspaceAssetAccess(assetWorkspaceAccess, workspaceId, "asset-studio.read", "asset:read");
              const feature = (await getAssetFeatures()).assetStudio;
              if (!feature)
                throw new Error("Asset Studio storage is unavailable.");
              return feature.useCases.read.execute(workspaceId, workflowId);
            },
          },
          list: {
            async execute(workspaceId) {
              await requireWorkspaceAssetAccess(assetWorkspaceAccess, workspaceId, "asset-studio.list", "asset:read");
              const feature = (await getAssetFeatures()).assetStudio;
              if (!feature)
                throw new Error("Asset Studio storage is unavailable.");
              return feature.useCases.list.execute(workspaceId);
            },
          },
          assetDrafts: {
            create: async (command) => {
              command = captureStudioDraftCreate(command);
              await requireWorkspaceAssetAccess(assetWorkspaceAccess, command.workspaceId, "asset-studio.asset-draft.create", "asset:write");
              const feature = (await getAssetFeatures()).assetStudio;
              if (!feature)
                throw new Error("Asset Studio storage is unavailable.");
              return feature.useCases.assetDrafts.create(command);
            },
            update: async (command) => {
              command = captureStudioDraftUpdate(command);
              await requireWorkspaceAssetAccess(assetWorkspaceAccess, command.workspaceId, "asset-studio.asset-draft.update", "asset:write");
              const feature = (await getAssetFeatures()).assetStudio;
              if (!feature)
                throw new Error("Asset Studio storage is unavailable.");
              return feature.useCases.assetDrafts.update(command);
            },
            read: async (query) => {
              query = captureStudioDraftRead(query);
              await requireWorkspaceAssetAccess(assetWorkspaceAccess, query.workspaceId, "asset-studio.asset-draft.read", "asset:read");
              if (!organizationDocuments || !platformDocuments) throw new Error("Asset Studio storage is unavailable.");
              const {composeAssetSavedStudioView} = await import("../../shared/composition/composeAssetSavedStudioView");
              const {createAssetImplementationArtifactAdapter} = await import("../../../adapters/storage/asset-implementation");
              return composeAssetSavedStudioView({documents: platformDocuments, organizationId: organizationDocuments.organizationId!,
                workspaceAccess: assetWorkspaceAccess, artifacts: createAssetImplementationArtifactAdapter((await getArtifactFeatures()).storage)}).execute(query);
            },
            list: async (query) => {
              query = captureStudioDraftList(query);
              await requireWorkspaceAssetAccess(assetWorkspaceAccess, query.workspaceId, "asset-studio.asset-draft.list", "asset:read");
              const feature = (await getAssetFeatures()).assetStudio;
              if (!feature)
                throw new Error("Asset Studio storage is unavailable.");
              return feature.useCases.assetDrafts.list(query);
            },
            review: async (command) => {
              command = captureStudioDraftTransition(command);
              await requireWorkspaceAssetAccess(assetWorkspaceAccess, command.workspaceId, "asset-studio.asset-draft.review", "asset:write");
              const feature = (await getAssetFeatures()).assetStudio;
              if (!feature)
                throw new Error("Asset Studio storage is unavailable.");
              return feature.useCases.assetDrafts.review(command);
            },
            publish: async (command) => {
              command = captureStudioDraftTransition(command);
              await requireWorkspaceAssetAccess(assetWorkspaceAccess, command.workspaceId, "asset-studio.asset-draft.publish", "asset:write");
              const feature = (await getAssetFeatures()).assetStudio;
              if (!feature)
                throw new Error("Asset Studio storage is unavailable.");
              return feature.useCases.assetDrafts.publish(command);
            },
            abandon: async (command) => {
              command = captureStudioDraftTransition(command);
              await requireWorkspaceAssetAccess(assetWorkspaceAccess, command.workspaceId, "asset-studio.asset-draft.abandon", "asset:write");
              const feature = (await getAssetFeatures()).assetStudio;
              if (!feature)
                throw new Error("Asset Studio storage is unavailable.");
              return feature.useCases.assetDrafts.abandon(command);
            },
          },
        },
        ...(systemBuilder
          ? {
              systemBuilder: {
                ipcMain: registerOptions.ipcMain,
                ...systemBuilder.useCases,
                ...(publishedForms ? { publishedForms } : {}),
              },
            }
          : {}),
        ...(systemBuild
          ? {
              systemBuild: {
                ipcMain: registerOptions.ipcMain,
                ...systemBuild.useCases,
              },
            }
          : {}),
        ...(systemData
          ? {
              systemData: {
                ipcMain: registerOptions.ipcMain,
                runtime: systemData.runtime,
              },
            }
          : {}),
        ...(getSystemReview
          ? {
              systemReview: {
                ipcMain: registerOptions.ipcMain,
                runtime: {
                  describe: async (query) =>
                    (await getSystemReview()).runtime.describe(query),
                  browse: async (query) =>
                    (await getSystemReview()).runtime.browse(query),
                  detail: async (query) =>
                    (await getSystemReview()).runtime.detail(query),
                  preview: async (query) =>
                    (await getSystemReview()).runtime.preview(query),
                  listAudit: async (query) =>
                    (await getSystemReview()).runtime.listAudit(query),
                },
              },
            }
          : {}),
        ...(systemDeployment
          ? {
              systemDeployment: {
                ipcMain: registerOptions.ipcMain,
                authority: {
                  organizationId:
                    options.localIdentity?.organizationId ??
                    organizationDocuments?.organizationId ??
                    createOrganizationId("local"),
                  actorId: options.localIdentity?.principalId ?? "local-user",
                },
                host: {
                  deploymentProfiles: ["local-desktop"],
                  hostApiVersion: "1.0.0",
                  capabilities: [],
                  sandboxQualified: false,
                },
                ...systemDeployment.useCases,
                ...(systemDeployment.publishedLifecycle
                  ? {
                      lifecycleRead: systemDeployment.publishedLifecycle.read,
                      lifecycleInvoke:
                        registerOptions.systemRuntimeWindows &&
                        publishedConversationRuntime
                          ? createDesktopPublishedSystemRuntimeLifecycle({
                              lifecycle:
                                systemDeployment.publishedLifecycle.invoke,
                              windows: registerOptions.systemRuntimeWindows,
                              controller: publishedConversationRuntime,
                              prepareRuntime: async () =>
                                (
                                  await getPythonRuntimeFoundation()
                                ).supervisor.start(),
                            })
                          : systemDeployment.publishedLifecycle.invoke,
                    }
                  : {}),
              },
            }
          : {}),
        systemRunWorkflow: {
          ipcMain: registerOptions.ipcMain,
          workflows: systemRunWorkflow.useCases,
        },
      });
      recordHostMemorySnapshot(
        "desktop.host.ipc-registration.lazy-handlers.after",
      );
      const identity = options.localIdentity;
      if (!headlessReadAdmissionClosed && !headlessReadHandler && identity && workspaceAuthorization && systemBuilder) {
        const hostIncarnationId = sharedHeadlessAutomation?.hostIncarnationId ?? randomUUID();
        if (isHeadlessHostIncarnationId(hostIncarnationId)) {
          if (sharedHeadlessAutomation && platformDocuments?.organizationId === undefined && platformDocuments?.runInOwnedTransaction) {
            headlessImageSources = composeDesktopHeadlessImageSources({hostIncarnationId, documents: platformDocuments,
              rootDirectory: registerOptions.storageRootDirectory, identity, originals: sharedHeadlessAutomation.originals,
              isCurrent: () => !headlessReadAdmissionClosed && sharedHeadlessAutomation.isCurrent(),
              async getSources() {
                const image = await getImageGenerationFeatures();
                const assets = await getAssetFeatures();
                const comfyUi = await getComfyUiImageRuntimeFeatures();
                return Object.freeze({generation: image.originalImageGeneration, models: assets.modelRegistry, installRoot: comfyUi.installRoot});
              }});
          }
          // Set only by this Root's private app forwarder, never by API data or
          // absence of an original frame. External images enter only through
          // their separately authenticated original Root connection.
          const inAppEntry = new AsyncLocalStorage<true>();
          const workflows = new HeadlessWorkflowMetadataUseCase(systemRunWorkflow.useCases);
          let getReleaseTestReader: (() => Promise<OwnedSystemReleaseTestReader | undefined>) | undefined;
          const readWorkflowRole = async () => {
            if (!platformDocuments) return undefined;
            const { memberships } = createStructuredOrganizationRepositories(platformDocuments);
            const membership = await memberships.readMembership({
              organizationId: identity.organizationId, principalId: identity.principalId,
            });
            return membership?.status === "active" && membership.organizationId === identity.organizationId &&
              membership.principalId === identity.principalId ? membership.role : undefined;
          };
          const committedChanges = organizationDocuments?.organizationId === identity.organizationId
            ? (() => {
              const cursorKey = randomBytes(32);
              return new HeadlessCommittedChangesUseCase({
                hostIncarnationId, organizationId: identity.organizationId, systems: systemBuilder.repository,
                feed: createStructuredHeadlessOperationStore(organizationDocuments),
                access: assetWorkspaceAccess,
                digest: (value) => createHmac("sha256", cursorKey).update(value).digest("hex"),
              });
            })() : undefined;
          let headlessModelSource: Promise<import("../../../application/use-cases/model").PreviewHeadlessModelSourceUseCase> | undefined;
          const getHeadlessModelSource = organizationDocuments ? () => headlessModelSource ??= (async () => {
            const [{composeHeadlessModelSourcePreview}, {createHuggingFaceModelBrowseDetailsAdapter}] = await Promise.all([
              import("../../shared/composition/headlessModelSourcePreview"), import("../../../adapters/model/huggingface")]);
            return composeHeadlessModelSourcePreview(organizationDocuments,
              createHuggingFaceModelBrowseDetailsAdapter({accessTokenProvider: () => tokenConfigStore.getToken()}));
          })() : undefined;
          const modelTaskReaders = platformDocuments?.organizationId === undefined && platformDocuments?.runInOwnedTransaction
            ? composeHeadlessModelTaskReaders({documents: platformDocuments, rootDirectory: registerOptions.storageRootDirectory,
              hostIncarnationId, placement: createTenantPlacementConfig({mode: "dedicated", organizationId: identity.organizationId}),
              isHostCurrent: () => !headlessReadAdmissionClosed, peekOwner: () => modelDownloadTaskOwner}) : undefined;
          let getOriginalTrainingReview: (() => Promise<ReturnType<typeof composeDesktopHeadlessPlanReview>>) | undefined;
          const getTrainingInputs = organizationDocuments ? async () => {
            const resources = await getHeadlessTrainingResources?.();
            if (!resources || headlessReadAdmissionClosed) return;
            const {composeHeadlessTrainingPlanInputs} = await import("../../shared/composition/headlessTrainingPlanInputs");
            if (headlessReadAdmissionClosed) return;
            return composeHeadlessTrainingPlanInputs(organizationDocuments, trainingRootDirectory,
              startupWorkspaceShell.workspaceRepository, workspaceAuthorization, resources.policy);
          } : undefined;
          const readTrainingTask: OwnedHeadlessTrainingTaskReader = async query =>
            (await getOriginalTrainingReview?.())?.readOwnedTrainingTask?.(query) ?? {ok: false, code: "headless.unavailable"};
          const readTrainingReview: OwnedHeadlessTrainingCompletionReader = async query =>
            (await getOriginalTrainingReview?.())?.readOwnedTrainingReview?.(query) ?? {ok: false, code: "headless.unavailable"};
          headlessReadHandler = composeDesktopHeadlessReads({
            getImageOperations:()=>headlessImageConnection?.getOperations(),
            allowWorkspaceActions: platformDocuments?.organizationId === undefined && Boolean(platformDocuments?.runInOwnedTransaction),
            settingsReadiness: new ReadHeadlessSettingsReadinessUseCase({settings: applicationSettings,
              readPythonStatus: () => pythonRuntimeFoundation?.supervisor.getStatus()}),
            hostIncarnationId,
            identity,
            authorization: workspaceAuthorization,
            workspaceRepository: startupWorkspaceShell.workspaceRepository,
            getUseCases: () => systemBuilder.useCases,
            getTrainingInputs, readTrainingTask, readTrainingReview,
            readModelTask: modelTaskReaders?.readModelTask,
            readModelCompletion: modelTaskReaders?.readModelCompletion,
            getContextTask: platformDocuments?.organizationId === undefined && platformDocuments?.runInOwnedTransaction ? async () => {
              const {composeHeadlessContextTask} = await import("../../shared/composition/headlessContextExecution");
              return composeHeadlessContextTask(platformDocuments, async () => (await getContextManagementFeatures()).generation,
                {rootDirectory: registerOptions.storageRootDirectory, peekOwner: () => contextQueryOwner});
            } : undefined,
            getContextSaved: platformDocuments?.organizationId === undefined && platformDocuments?.runInOwnedTransaction ? async () => {
              const {composeHeadlessContextSaved} = await import("../../shared/composition/headlessContextResults");
              return composeHeadlessContextSaved(platformDocuments, registerOptions.storageRootDirectory);
            } : undefined,
            getContextRebuildInputs: platformDocuments?.organizationId === undefined && platformDocuments?.runInOwnedTransaction ? async () => {
              const {composeHeadlessContextRebuildPreview} = await import("../../shared/composition/headlessContextRebuild");
              return composeHeadlessContextRebuildPreview(platformDocuments, registerOptions.storageRootDirectory);
            } : undefined,
            getContextQueryPreview: platformDocuments?.organizationId === undefined && platformDocuments?.runInOwnedTransaction ? async () => {
              const {composeHeadlessContextQueryPreview} = await import("../../shared/composition/headlessContextQueryPreview");
              return composeHeadlessContextQueryPreview(platformDocuments, registerOptions.storageRootDirectory);
            } : undefined,
            getIngestionTasks: async () => (await getIngestionFeatures()).ingestionTasks,
            getDatasetTaskStatus: platformDocuments?.organizationId === undefined && platformDocuments?.runInOwnedTransaction ? async () => {
              const {composeHeadlessDatasetTaskStatus} = await import("../../shared/composition/headlessPlanReview");
              return composeHeadlessDatasetTaskStatus(platformDocuments,
                async () => (await getDatasetPreparationFeatures()).prepareTrainingDatasetUseCase);
            } : undefined,
            getDatasetTaskReview: platformDocuments?.organizationId === undefined && platformDocuments?.runInOwnedTransaction ? async () => {
              const {composeHeadlessDatasetTaskReview} = await import("../../shared/composition/headlessPlanReview");
              return composeHeadlessDatasetTaskReview(platformDocuments,
                async () => (await getDatasetPreparationFeatures()).prepareTrainingDatasetUseCase);
            } : undefined,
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
                workspaceAccess: assetWorkspaceAccess, authorizeResource});
            } : undefined,
            getSystemOperationMetadata: organizationDocuments ? async (authorizeResource, authorize) => {
              const {composeHeadlessSystemOperationReadMetadata} = await import("../../shared/composition/headlessSystemOperationRead");
              return composeHeadlessSystemOperationReadMetadata({documents: organizationDocuments,
                rootDirectory: registerOptions.storageRootDirectory, workspaceAccess: assetWorkspaceAccess, authorizeResource, authorize,
                profile: headlessLifecycleProfile, getHostPolicy: () => ({hostTargetId: "local-desktop",
                  deploymentProfile: "local-desktop", hostApiVersion: "1.0.0", hostCapabilities: [], sandboxQualified: false,
                  installationPolicy: createDefaultSystemDeploymentPolicy()})});
            } : undefined,
            getSystemReleasePreparation: organizationDocuments && platformDocuments ? async (authorizeResource, authorizeRelease) =>
              composeHeadlessSystemReleasePreparation({documents: organizationDocuments, rootDirectory: registerOptions.storageRootDirectory,
                workspaceAccess: assetWorkspaceAccess, authorizeResource, authorizeRelease, profile: headlessLifecycleProfile,
                getTestTask: composeHeadlessSystemReleaseTestRead(platformDocuments, async () => getReleaseTestReader?.())}) : undefined,
            getSystemBuildPreparation: organizationDocuments ? async (authorizeResource, authorizeBuild) => {
              const {composeHeadlessSystemBuildPreparation} = await import("../../shared/composition/headlessSystemBuildPreparation");
              return composeHeadlessSystemBuildPreparation({documents: organizationDocuments, rootDirectory: registerOptions.storageRootDirectory,
                workspaceAccess: assetWorkspaceAccess, resourceAccess: {authorize: authorizeResource}, buildAccess: {authorize: authorizeBuild}, profile: headlessLifecycleProfile});
            } : undefined,
            getSystemLifecycleInputs: organizationDocuments ? async authorizeResource => {
              const {composeHeadlessSystemLifecycleInputs} = await import("../../shared/composition/headlessSystemLifecycleInputs");
              return composeHeadlessSystemLifecycleInputs({documents: organizationDocuments, rootDirectory: registerOptions.storageRootDirectory,
                workspaceAccess: assetWorkspaceAccess, authorizeResource, profile: headlessLifecycleProfile});
            } : undefined,
            getAssetMetadata: organizationDocuments ? async () => {
              const {composeHeadlessAssetMetadata} = await import("../../shared/composition/headlessAssetMetadata");
              return composeHeadlessAssetMetadata(organizationDocuments, registerOptions.storageRootDirectory, assetWorkspaceAccess);
            } : undefined,
            getAssetTrust: organizationDocuments && platformDocuments ? async () => {
              const {composeHeadlessAssetTrust} = await import("../../shared/composition/headlessAssetTrust");
              return composeHeadlessAssetTrust({documents: platformDocuments, organizationId: organizationDocuments.organizationId!, workspaceAccess: assetWorkspaceAccess});
            } : undefined,
            getAssetDraftInputs: organizationDocuments && platformDocuments ? async () => {
              const {composeHeadlessAssetDraftInputs} = await import("../../shared/composition/headlessAssetDraftInputs");
              const {createAssetImplementationArtifactAdapter} = await import("../../../adapters/storage/asset-implementation");
              return composeHeadlessAssetDraftInputs({documents: platformDocuments, organizationId: organizationDocuments.organizationId!,
                definitionScope: "organization", rootDirectory: registerOptions.storageRootDirectory, workspaceAccess: assetWorkspaceAccess,
                artifacts: createAssetImplementationArtifactAdapter((await getArtifactFeatures()).storage)});
            } : undefined,
            getAssetPlanInputs: organizationDocuments ? async () => {
              const {composeHeadlessAssetPlanInputs} = await import("../../shared/composition/headlessAssetPlanInputs");
              return composeHeadlessAssetPlanInputs(organizationDocuments, registerOptions.storageRootDirectory, assetWorkspaceAccess);
            } : undefined,
            getAssetCompositionPreview: organizationDocuments ? async () => {
              const {composeHeadlessAssetCompositionPreview} = await import("../../shared/composition/headlessAssetCompositionPreview");
              return composeHeadlessAssetCompositionPreview(organizationDocuments, registerOptions.storageRootDirectory, assetWorkspaceAccess);
            } : undefined,
            getModelSource: getHeadlessModelSource,
            getDatasetInputs: organizationDocuments ? async () => {
              const {createStructuredIngestionAcquisitionRepository} = await import("../../../adapters/persistence/ingestion");
              const {PrepareHeadlessDatasetInputsUseCase} = await import("../../../application/use-cases/ingestion-acquisition/headless-dataset-preparation.use-case");
              return new PrepareHeadlessDatasetInputsUseCase(createStructuredIngestionAcquisitionRepository(organizationDocuments));
            } : undefined,
            getDatasetQueries: organizationDocuments ? async () => {
              const {ReadDatasetVersionUseCase, CompareDatasetVersionsUseCase} =
                await import("../../../application/use-cases/dataset-version/dataset-version-read.use-cases");
              const {ReadHeadlessDatasetMetadataUseCase} =
                await import("../../../application/use-cases/dataset-version/headless-dataset-metadata.use-case");
              const dependencies = {repository: createStructuredDatasetVersionRepository(organizationDocuments),
                workspaceRepository: startupWorkspaceShell.workspaceRepository, workspaceAuthorization};
              return new ReadHeadlessDatasetMetadataUseCase({versions: new ReadDatasetVersionUseCase(dependencies),
                comparisons: new CompareDatasetVersionsUseCase(dependencies)});
            } : undefined,
            committedChanges,
            workflows,
            readWorkflowRole,
            conversationStatus: new HeadlessConversationStatusUseCase({
              sessions: conversationRepositories.conversationSessionRepository, turns: conversationRepositories.conversationTurnRepository,
              runs: executionRunRepositories.executionRunRepository,
            }),
            isOpen: () => !headlessReadAdmissionClosed,
          });
          if (organizationDocuments?.organizationId === identity.organizationId) {
            headlessAudit = createStoredDesktopHeadlessAudit(organizationDocuments, identity);
            if (platformDocuments) uiControlOwner = composeDesktopUiControl({
              nativeAssetPresentation: true,
              // Both original native hooks require a complete private saved body.
              nativeSystemPresentation: true,
              hostIncarnationId, identity, documents: platformDocuments, rootDirectory: registerOptions.storageRootDirectory,
              audit: headlessAudit,
              isOpen: () => !headlessReadAdmissionClosed,
              async readAssetContents(selection, authority, authorizeRecordedModelRead) {
                if (!organizationDocuments || organizationDocuments.organizationId !== identity.organizationId) return;
                const {composeAssetWindowContents} = await import("../../shared/composition/composeAssetWindowContents");
                const {createAssetImplementationArtifactAdapter} = await import("../../../adapters/storage/asset-implementation");
                return composeAssetWindowContents({documents: platformDocuments!, organizationId: identity.organizationId,
                  definitionScope: "organization", rootDirectory: registerOptions.storageRootDirectory,
                  workspaceAccess: assetWorkspaceAccess, authorizeRecordedModelRead,
                  getArtifacts: async () => createAssetImplementationArtifactAdapter((await getArtifactFeatures()).storage)}).execute(selection, authority);
              },
              async readSystemContents(selection, authority, authorizeRecordedModelRead, authorizeArtifactRead) {
                if (!organizationDocuments || organizationDocuments.organizationId !== identity.organizationId) return;
                const {composeSystemWindowContents} = await import("../../shared/composition/composeSystemWindowContents");
                const reads: Parameters<typeof composeSystemWindowContents>[0] = {documents: platformDocuments!, organizationId: identity.organizationId,
                  workspaceAccess: assetWorkspaceAccess, resourceAccess: {async authorize(workspaceId, resource) {
                    await assetWorkspaceAccess.authorize(workspaceId, "system-window.resource.read", "asset:read");
                    if (resource.kind === "model-record" && !await authorizeRecordedModelRead(workspaceId))
                      throw Error("Saved System contents are unavailable.");
                  }}};
                if ("kind" in selection) {
                  const {composeSystemWindowEvidenceContents} = await import("../../shared/composition/composeSystemWindowEvidenceContents");
                  if (selection.kind !== "test") return composeSystemWindowEvidenceContents(reads).execute(selection, authority);
                  if (!await authorizeArtifactRead(authority.target.workspaceId)) return;
                  const artifacts = createSystemBuildArtifactAdapter((await getArtifactFeatures()).storage);
                  return composeSystemWindowEvidenceContents({...reads, artifacts, artifactAccess: {async authorize(workspaceId) {
                    if (!await authorizeArtifactRead(workspaceId)) throw Error("Saved System evidence is unavailable.");
                  }}}).execute(selection, authority);
                }
                return composeSystemWindowContents(reads).execute(selection, authority);
              },
              async canPresent(workspaceId, intent, stillAllowed) {
                // Native Asset delivery is enabled only with its dedicated
                // saved-view owner; a system or summary fallback cannot qualify it.
                if (intent.action === "show-asset" || intent.action === "show-system-evidence") return;
                if (isUiModelPresentationIntent(intent)) {
                  return composeHeadlessModelPresentation({documents: platformDocuments!,
                    rootDirectory: registerOptions.storageRootDirectory, hostIncarnationId})(intent,
                    {organizationId: identity.organizationId, principalId: identity.principalId, workspaceId}, stillAllowed);
                }
                if (isUiContextPresentationIntent(intent)) {
                  const context = {organizationId: identity.organizationId, principalId: identity.principalId, workspaceId};
                  const reader = composeHeadlessContextPresentation({documents: platformDocuments!,
                    rootDirectory: registerOptions.storageRootDirectory, hostIncarnationId,
                    peekProcessor: () => contextResultOwner, peekQueryOwner: () => contextQueryOwner})(context);
                  return reader?.execute(intent, context, stillAllowed);
                }
                if (isUiDataPresentationIntent(intent)) {
                  const context = {organizationId: identity.organizationId, principalId: identity.principalId, workspaceId};
                  const reader = composeHeadlessDataPresentation({documents: platformDocuments!,
                    rootDirectory: registerOptions.storageRootDirectory, hostIncarnationId,
                    getProcessor: async () => (await getDatasetPreparationFeatures()).prepareTrainingDatasetUseCase})(context);
                  return reader?.execute(intent, context, stillAllowed);
                }
                if (intent.action === "show-run") {
                  const run = await executionRunRepositories.executionRunRepository.getExecutionRunById(workspaceId, normalizeExecutionRunId(intent.runId));
                  if (run?.workspaceId === workspaceId && run.id === intent.runId && run.status !== "archived")
                    return { title: "Execution run", summary: `Run status: ${run.status}` };
                  return;
                }
                if (intent.action === "show-artifact") {
                  const catalog = (await getArtifactFeatures()).artifactCatalog;
                  const result = await catalog.readArtifactCatalogRecord({ workspaceId, storageKey: intent.artifactId }, { workspaceId });
                  if (result.ok && result.value.record.workspaceId === workspaceId &&
                      result.value.record.storageKey === intent.artifactId) {
                    const artifact = result.value.record;
                    return { title: artifact.originalName || "Saved artifact", summary: `Artifact type: ${artifact.artifactFamily}` };
                  }
                  return;
                }
                const systemId = normalizeSystemBuilderSystemId(intent.systemId);
                const revision = await systemBuilder.repository.readRevision(workspaceId, systemId, normalizeSystemBuilderRevisionId(intent.revisionId));
                if (revision?.targetWorkspaceId !== workspaceId || revision.systemId !== systemId ||
                    revision.revisionId !== intent.revisionId) return;
                // The revision is immutable. Confirm the live record still names
                // the same revision after reading it.
                const system = await systemBuilder.repository.readRecord(workspaceId, systemId);
                if (system?.targetWorkspaceId !== workspaceId || system.systemId !== systemId ||
                    system.status === "archived" || system.currentRevisionId !== intent.revisionId) return;
                if (intent.action === "select-component") {
                  const instance = revision.instances.find(item => item.instanceId === intent.instanceId);
                  if (instance) return { title: instance.displayName, summary: `Component in revision ${revision.revisionNumber}` };
                  return;
                }
                if (intent.action === "show-validation") {
                  const errors = revision.validationIssues.filter(item => item.severity === "error").length;
                  return { title: revision.composition.displayName,
                    summary: `Validation: ${errors} blocking, ${revision.validationIssues.length - errors} for review` };
                }
                return { title: revision.composition.displayName, summary: `Saved revision ${revision.revisionNumber} · ${revision.instances.length} components` };
              },
            });
            const rootConversation = sharedHeadlessAutomation?.createRootExternalConversation();
            if (platformDocuments && delegatedTurnAdmission && (!sharedHeadlessAutomation || rootConversation)) {
              headlessConversation = composeDesktopHeadlessConversation({
                ...(sharedHeadlessAutomation && rootConversation ? {rootConversation,
                  retainOriginalInvocation: sharedHeadlessAutomation.originals.retainOriginalInvocation.bind(sharedHeadlessAutomation.originals)} : {}),
                hostIncarnationId, identity, platformDocuments, rootDirectory: registerOptions.storageRootDirectory,
                workspaces: startupWorkspaceShell.workspaceRepository, authorization: workspaceAuthorization,
                workflows, readRole: readWorkflowRole, sessions: conversationRepositories.conversationSessionRepository,
                submit: conversationExecutionServices.submitTurn, isOpen: () => !headlessReadAdmissionClosed && (!sharedHeadlessAutomation || sharedHeadlessAutomation.isCurrent()),
                audit: headlessAudit,
              });
            }
            if (platformDocuments) registerDesktopHeadlessTaskList({
              ipcMain: registerOptions.ipcMain, senderTrust: registerOptions.senderTrust,
              workspaces: startupWorkspaceShell.workspaceRepository, documents: platformDocuments, identity,
              isOpen: () => !headlessReadAdmissionClosed,
              sessions: conversationRepositories.conversationSessionRepository,
              turns: conversationRepositories.conversationTurnRepository, runs: executionRunRepositories.executionRunRepository,
            });
            registerDesktopSystemChangePoll({
              ipcMain: registerOptions.ipcMain, senderTrust: registerOptions.senderTrust,
              workspaces: startupWorkspaceShell.workspaceRepository, authorization: workspaceAuthorization,
              documents: organizationDocuments, organizationId: identity.organizationId,
              isOpen: () => !headlessReadAdmissionClosed,
            });
            const planReviewOwner = platformDocuments?.organizationId === undefined && platformDocuments?.runInOwnedTransaction
              ? { hostIncarnationId, identity, platform: platformDocuments, rootDirectory: registerOptions.storageRootDirectory,
                  isOpen: () => !headlessReadAdmissionClosed && (!sharedHeadlessAutomation || sharedHeadlessAutomation.isCurrent()) }
              : undefined;
            let trainingStart: Promise<Awaited<ReturnType<import("../../shared/composition/headlessModelTrainingTasks").OriginalTrainingRunOptions["resolveStart"]>>> | undefined;
            const resolveTrainingStart = () => trainingStart ??= (async () => {
              if (headlessReadAdmissionClosed) return;
              const resources = await getHeadlessTrainingResources?.();
              if (!resources || headlessReadAdmissionClosed) return;
              const feature = await getModelFeatures();
              if (headlessReadAdmissionClosed || typeof feature.createHeadlessTrainingStart !== "function") return;
              const getConfiguration = async (): Promise<HeadlessTrainingStartConfiguration | undefined> => {
                if (headlessReadAdmissionClosed) return;
                const [{composeBoundedLocalHeadlessTrainingConfiguration}, runtime, model] = await Promise.all([
                  import("../../shared/composition/composeBoundedLocalHeadlessTrainingConfiguration"),
                  import("../../../adapters/runtime/python"), import("../../../adapters/model/local")]);
                const root = await realpath(trainingRootDirectory), policy = resources.policy;
                const shared = await readSharedModelStorageDirectory();
                const roots = [...new Set([runtime.resolveConfiguredModelCacheRoot(process.env),
                  model.resolveLocalGeneratedModelStorageRoot({env: process.env}), ...(shared ? [shared] : [])])];
                if (headlessReadAdmissionClosed) return;
                // Compose the SAME original lifecycle before reserving training.
                // It binds host admission to the Foundation without starting it.
                await getRuntimeTaskFeatures();
                if (headlessReadAdmissionClosed) return;
                const configuration = composeBoundedLocalHeadlessTrainingConfiguration({foundation: await getPythonRuntimeFoundation(),
                  startupProfile: runtime.createBoundedLocalTrainingStartupProfile({profileId: "bounded-local-" + policy.policyDigest.slice(7, 39),
                    stagingRoot: root, maximumDurationSeconds: policy.maximumDurationSeconds, maximumModelBytes: policy.maximumModelBytes,
                    maximumOutputBytes: policy.maximumResultBytes, minimumFreeBytes: policy.minimumFreeDiskBytes}),
                  model: {allowedSourceRoots: roots, maximumFiles: 256, maximumFileBytes: policy.maximumModelBytes, bufferBytes: 65536},
                  output: {rootDirectory: path.join(root, "training-results"), maximumFiles: 256, maximumFileBytes: policy.maximumResultBytes}});
                if (headlessReadAdmissionClosed) return;
                return Object.freeze({...configuration, generatedModelStorage: model.createLocalGeneratedModelStorageAdapter({env: process.env,
                  reviewedStorage: {rootDirectory: model.resolveLocalGeneratedModelStorageRoot({env: process.env}), maximumFiles: 256,
                    maximumTotalBytes: policy.maximumResultBytes, maximumDurationMs: policy.maximumDurationSeconds * 1000,
                    minimumFreeBytes: policy.minimumFreeDiskBytes}})});
              };
              return await feature.createHeadlessTrainingStart(getConfiguration)();
            })().catch(() => undefined);
            type Review = ReturnType<typeof composeDesktopHeadlessPlanReview>;
            let originalReview: Promise<Review> | undefined, appReview: Promise<Review> | undefined;
            let appReviewValue: Review | undefined;
            let originalTrainingTaskOwner: OriginalHeadlessTrainingTaskOwner | undefined;
            const createReview = async (captureAppOriginals: boolean) => {
              if (!planReviewOwner || headlessReadAdmissionClosed) throw new Error("Headless training host is unavailable.");
              const resources = await getHeadlessTrainingResources?.();
              if (headlessReadAdmissionClosed) throw new Error("Headless training host is unavailable.");
              const {composeDesktopHeadlessAssetDraftArtifacts, composeDesktopHeadlessSystemReleaseArtifacts} = await import("./composeDesktopHeadlessAssetDraftArtifacts");
              if (headlessReadAdmissionClosed) throw new Error("Headless asset draft host is unavailable.");
              const review = composeDesktopHeadlessPlanReview({
                ...((captureAppOriginals || headlessImageConnection) && headlessImageSources ? {
                  imageGenerationReview: headlessImageSources.imageGenerationReview,
                  imageImportReview: headlessImageSources.imageImportReview,
                } : {}),
                ...(captureAppOriginals && sharedHeadlessAutomation ? {
                  originalModelInvocationCapture: sharedHeadlessAutomation.originals,
                  getOriginalModelDownloadStart: async () => {
                    const owner = (await getModelFeatures()).modelDownloadTasksUseCase;
                    return owner.prepareOriginalApprovedSourceInvocation.bind(owner);
                  },
                  getOriginalDatasetStart: async () => (await getDatasetPreparationFeatures()).prepareOriginalHeadlessDataset,
                  getOriginalContextStart: async () => {
                    const owner = (await getContextManagementFeatures()).generation;
                    return owner.prepareOriginalAdmittedContextInvocation.bind(owner);
                  },
                  getOriginalContextQueryStart: async () => {
                    const owner = (await getContextManagementFeatures()).browser;
                    return owner.prepareOriginalAdmittedContextQueryInvocation.bind(owner);
                  },
                } : {}),
                ...planReviewOwner, workspaces: startupWorkspaceShell.workspaceRepository, authorization: workspaceAuthorization,
                allowWorkspaceActions: true,
                allowAssetPlanChanges: true, allowAssetDraftChanges: true, allowAssetDraftTransitions: true, assetDraftDefinitionScope: "organization",
                allowSystemDesignChanges: true, systemDesignDefinitionScope: "organization",
                allowSystemBuilds: Boolean(systemBuildOptions), allowSystemTests: Boolean(systemBuildOptions), systemBuildDefinitionScope: "organization", systemBuildProfile: headlessLifecycleProfile,
                async getSystemBuild(effect, current) {
                  return !headlessReadAdmissionClosed && current() === true &&
                    effect.target.scope.organizationId === organizationDocuments?.organizationId ? systemBuildOptions : undefined;
                },
                async getSystemTestBuild(effect, current) {
                  return !headlessReadAdmissionClosed && current() === true &&
                    effect.target.scope.organizationId === organizationDocuments?.organizationId ? systemBuildOptions : undefined;
                },
                allowSystemOperations: Boolean(headlessSystemOperationNativePorts), systemOperationNativePorts: headlessSystemOperationNativePorts,
                allowSystemReleases: Boolean(systemBuildOptions),
                systemReleaseArtifactsForOwner: composeDesktopHeadlessSystemReleaseArtifacts({rootDirectory: registerOptions.storageRootDirectory,
                  logging: loggingPort, now: options.now}),
                assetDraftArtifactsForOwner: composeDesktopHeadlessAssetDraftArtifacts({rootDirectory: registerOptions.storageRootDirectory,
                  logging: loggingPort, now: options.now}),
                getModelSourcePreview: getHeadlessModelSource,
                ...(resources ? {trainingResourcePolicy: resources.policy,
                  originalTrainingTaskOwner: originalTrainingTaskOwner ??= createOriginalHeadlessTrainingTaskOwner(),
                  getModelTrainingInputs: getTrainingInputs,
                  getModelTrainingStart: resolveTrainingStart,
                  getModelTrainingReaders: async scope => {
                    if (headlessReadAdmissionClosed || scope.organizationId !== identity.organizationId || scope.principalId !== identity.principalId) return;
                    const {composeHeadlessModelTrainingReaders} = await import("../../shared/composition/composeHeadlessModelTrainingReaders");
                    const artifacts = await getArtifactFeatures();
                    if (headlessReadAdmissionClosed) return;
                    return composeHeadlessModelTrainingReaders({documents: organizationDocuments!, rootDirectory: trainingRootDirectory,
                      workspaces: startupWorkspaceShell.workspaceRepository, authorization: workspaceAuthorization, artifacts: artifacts.storage});
                  }, allowModelTrainingSave: true} : {}),
                getModelDownloadStart: async () => {
                  const owner = (await getModelFeatures()).modelDownloadTasksUseCase;
                  return owner.startApprovedSource.bind(owner);
                },
                peekModelDownloadTasks: () => modelDownloadTaskOwner,
                peekModelReferenceSave: () => modelDownloadTaskOwner,
                getIngestionTasks: async () => (await getIngestionFeatures()).ingestionTasks,
                getDatasetStart: async () => {
                  const dataset = (await getDatasetPreparationFeatures()).prepareTrainingDatasetUseCase;
                  return dataset.startAdmittedLocalProvidedDataset.bind(dataset);
                },
                getDatasetResults: async () => (await getDatasetPreparationFeatures()).prepareTrainingDatasetUseCase,
                getContextStart: async () => {
                  const generation = (await getContextManagementFeatures()).generation;
                  return generation.startAdmittedContext.bind(generation);
                },
                peekContextResults: () => contextResultOwner,
                getContextQueryOwner: async () => (await getContextManagementFeatures()).browser,
                systems: systemBuilder, audit: headlessAudit,

              });
              headlessBuildOwners.add(review);
              if (captureAppOriginals) appReviewValue = review;
              return review;
            };
            // Two fixed entry facades use the same original Model, Dataset,
            // Context and System services. Their volatile per-client task books
            // retain the source that actually issued each job. Failed original
            // registration never selects the ordinary facade as a fallback.
            const getOrdinaryReview = () => originalReview ??= createReview(false);
            const getReview = () => inAppEntry.getStore() === true
              ? appReview ??= createReview(true) : getOrdinaryReview();
            getOriginalTrainingReview = getReview;
            getReleaseTestReader = async () => (await getReview()).readOwnedSystemTestTask;
            if (headlessImageSources && sharedHeadlessAutomation?.createRootExternalImages) {
              headlessImageConnection=composeDesktopHeadlessImageConnection({hostIncarnationId,identity,sources:headlessImageSources,
                createNative:sharedHeadlessAutomation.createRootExternalImages,
                isOpen:()=>!headlessReadAdmissionClosed&&sharedHeadlessAutomation.isCurrent()});
            }
            const headlessPlanReview = planReviewOwner ? {
              hostIncarnationId, allowModelDownload: true, allowModelReferenceSave: true,
              allowWorkspaceActions: true,
              ...(headlessImageConnection?{allowModelImageGeneration:true as const,allowModelImageImport:true as const}:{}),
              allowModelTraining: true, allowModelTrainingSave: true,
              allowAssetPlanChanges: true, allowAssetDraftChanges: true, allowAssetDraftTransitions: true,
              allowSystemDesignChanges: true, allowSystemBuilds: Boolean(systemBuildOptions), allowSystemTests: Boolean(systemBuildOptions), allowSystemReleases: Boolean(systemBuildOptions), allowSystemOperations: Boolean(headlessSystemOperationNativePorts),
              allowLocalFileSave: true as const, allowProviderFileSave: true as const,
              allowLocalDatasetPreparation: true as const, allowDatasetResultSave: true as const,
              allowContextPackGeneration: true as const, allowContextRagGeneration: true as const,
              allowContextResultSave: true as const, allowContextQuery: true,
              async execute(...args: Parameters<ReturnType<typeof composeDesktopHeadlessPlanReview>["execute"]>) {
                return (await getReview()).execute(...args);
              },
              async runStep(...args: Parameters<NonNullable<ReturnType<typeof composeDesktopHeadlessPlanReview>["runStep"]>>) {
                if (args[0].input.workspaceAction !== true && inAppEntry.getStore()!==true && headlessImageConnection) {
                  const result=await headlessImageConnection.runStep(...args);
                  // Only an explicitly classified ordinary stored step may
                  // delegate. Refused/opaque image paths never fall through.
                  if (result!==undefined) {
                    const grant=args[1],registration=grant.isCurrent,delivery=grant.isOperationCurrent;
                    return {result,async publishIfCurrent(publish:()=>boolean){
                      return !headlessReadAdmissionClosed&&registration===grant.isCurrent&&delivery===grant.isOperationCurrent&&
                        originalModelPositive(()=>registration?.())&&(!delivery||originalModelPositive(delivery))&&publish();
                    }};
                  }
                }
                return (await getReview()).runStep!(...args);
              },
              async cancelSystemBuild(...args: Parameters<NonNullable<ReturnType<typeof composeDesktopHeadlessPlanReview>["cancelSystemBuild"]>>) {
                return (await getReview()).cancelSystemBuild?.(...args) ?? {result: {ok: false as const, code: "headless.unavailable" as const}};
              },
              async readSystemTestTask(...args: Parameters<NonNullable<ReturnType<typeof composeDesktopHeadlessPlanReview>["readSystemTestTask"]>>) {
                return (await getReview()).readSystemTestTask?.(...args) ?? {result: {ok: false as const, code: "headless.unavailable" as const}};
              },
              async cancelSystemTest(...args: Parameters<NonNullable<ReturnType<typeof composeDesktopHeadlessPlanReview>["cancelSystemTest"]>>) {
                return (await getReview()).cancelSystemTest?.(...args) ?? {result: {ok: false as const, code: "headless.unavailable" as const}};
              },
              async cancelModelDownload(...args: Parameters<NonNullable<ReturnType<typeof composeDesktopHeadlessPlanReview>["cancelModelDownload"]>>) {
                return (await getReview()).cancelModelDownload?.(...args) ?? {ok: false as const, code: "headless.unavailable" as const};
              },
            } : undefined;
            const assistantModelControl: Parameters<typeof composeInAppHeadlessForward>[0]["modelTaskControl"] = headlessPlanReview ? {
              hostIncarnationId, execute: headlessPlanReview.cancelModelDownload,
              async executeTraining(...args) {
                return (await getReview()).cancelTrainingTask?.(...args) ?? {ok: false as const, code: "headless.unavailable" as const};
              },
            } : undefined;
            const assistantDataPreview: Parameters<typeof composeInAppHeadlessForward>[0]["dataPreview"] = planReviewOwner ? {
              hostIncarnationId,
              execute: async (request, grant) => headlessLocalFileSelection?.preview(request, grant) ?? {result: {ok: false, code: "headless.unavailable"}},
              executeProvider: async (request, grant) => headlessLocalFileSelection?.previewProvider(request, grant) ?? {result: {ok: false, code: "headless.unavailable"}},
            } : undefined;
            const questionScopeCurrent = (scope: HeadlessQuestionTemplateScope) => !headlessReadAdmissionClosed &&
              sharedHeadlessAutomation?.isCurrent() === true && scope.organizationId === identity.organizationId && scope.principalId === identity.principalId;
            const questionTemplates = sharedHeadlessAutomation ? composeHeadlessQuestionTemplates({hostIncarnationId,
              workspaces: startupWorkspaceShell.workspaceRepository, authorization: workspaceAuthorization, isCurrent: questionScopeCurrent,
              ...(organizationDocuments ? {async readSources(scope: HeadlessQuestionTemplateScope, limit: number, current: () => boolean) {
                if (!current() || !questionScopeCurrent(scope)) throw new Error("Current source choices are unavailable.");
                const {createStructuredIngestionAcquisitionRepository} = await import("../../../adapters/persistence/ingestion");
                if (!current() || !questionScopeCurrent(scope)) throw new Error("Current source choices are unavailable.");
                const sources = createStructuredIngestionAcquisitionRepository(organizationDocuments.forOrganization(scope.organizationId));
                const result = await sources.listTasks(scope.workspaceId, limit);
                if (!current() || !questionScopeCurrent(scope)) throw new Error("Current source choices are unavailable.");
                return result;
              }} : {})}) : undefined;
            if (sharedHeadlessAutomation) headlessUserInput = composeDesktopHeadlessUserInput({hostIncarnationId, identity,
              workspaces: startupWorkspaceShell.workspaceRepository, authorization: workspaceAuthorization,
              createNative: sharedHeadlessAutomation.createRootExternalQuestions,
              ...(questionTemplates ? {getTemplate: questionTemplates.getTemplate} : {}),
              isOpen: () => !headlessReadAdmissionClosed && sharedHeadlessAutomation.isCurrent()});
            headlessConnection = composeDesktopHeadlessConnection({
              documents: organizationDocuments,
              identity,
              ...(organizationDocuments ? {allowNewModelSourcePairings: true as const} : {}),
              workspaces: startupWorkspaceShell.workspaceRepository,
              authorization: workspaceAuthorization,
              read: headlessReadHandler,
              userInput: headlessUserInput,
              conversation: headlessConversation,
              presentation: uiControlOwner,
              planReview: headlessPlanReview,
              modelTaskControl: assistantModelControl,
              imageActions:headlessImageConnection,
              dataPreview: assistantDataPreview,
              authoring: options.persistence?.documents ? composeDesktopHeadlessAuthoring({
                hostIncarnationId, identity, platformDocuments: options.persistence.documents, rootDirectory: registerOptions.storageRootDirectory,
                workspaces: startupWorkspaceShell.workspaceRepository, authorization: workspaceAuthorization,
                systems: systemBuilder, isOpen: () => !headlessReadAdmissionClosed, audit: headlessAudit,
              }) : undefined,
            });
            if (sharedHeadlessAutomation && platformDocuments) {
              const appRead = composeOriginalHeadlessReadLifetime({originalModelInvocationCapture: sharedHeadlessAutomation.originals}, headlessReadHandler);
              const retainPreview = captureOriginalTrainingInvocationRegistration(Object.freeze({originalModelInvocationCapture: sharedHeadlessAutomation.originals}));
              const appDataPreview = assistantDataPreview ? Object.freeze({...assistantDataPreview,
                execute: composeOriginalHeadlessLocalFilePreviewLifetime(retainPreview, assistantDataPreview.execute),
                ...(assistantDataPreview.executeProvider ? {executeProvider:
                  composeOriginalHeadlessProviderFilePreviewLifetime(retainPreview, assistantDataPreview.executeProvider)} : {}),
              }) : undefined;
              const imageSources = headlessImageSources;
              const appPlanReview = headlessPlanReview ? Object.freeze({...headlessPlanReview, ...(imageSources ? {
                allowModelImageGeneration: true as const, allowModelImageImport: true as const,
              } : {})}) : undefined;
              const appForward = composeInAppHeadlessForward({read: appRead, planReview: appPlanReview,
                ...(imageSources && appPlanReview ? {imageActions: Object.freeze({hostIncarnationId, run: imageSources.run})} : {}),
                modelTaskControl: assistantModelControl, dataPreview: appDataPreview,
                async resolveGrant(caller) {
                  const original = frontierAssistant?.captureOwners(caller.workspaceId).find(entry => entry.caller === caller);
                  if (!original || !await caller.authorize("submit") || !caller.isCurrent()) return;
                  return Object.freeze({registeredClientId: caller.registeredClientId, principalId: identity.principalId,
                    organizationId: identity.organizationId, workspaceIds: Object.freeze([caller.workspaceId] as const),
                    operations: Object.freeze([...HEADLESS_READ_OPERATIONS, "settings.readiness"] as const),
                    planReview: true as const, modelSourceRead: true as const,
                    isCurrent: caller.isCurrent});
                }});
              const forward: typeof appForward = (...args) => inAppEntry.run(true, () => appForward(...args));
              const factory = sharedHeadlessAutomation.createRootInAppSource(Object.freeze<RootInAppFrontierAssistantOptions>({credentials: applicationSecrets,
                ...(questionTemplates ? {questionTemplateResolver: questionTemplates.getTemplate} : {}),
                // This entry adds no private instruction source. The outbound
                // validator and captured original Root key remain screened.
                containsProtectedContent: (_text: string) => false,
                async getDefaultSelection(caller) {
                  if (!await caller.authorize("open")) return;
                  const values = await applicationSettings.readValues({keys: [ASSISTANT_DEFAULT_MODEL_SETTING]});
                  const selection = normalizeAssistantModelSelection(values.find(value => value.key === ASSISTANT_DEFAULT_MODEL_SETTING)?.value);
                  if (!selection || !caller.isCurrent() || !await applicationSecrets.hasSecret(ASSISTANT_PROVIDER_KEY_SETTINGS[selection.provider])) return;
                  return caller.isCurrent() ? selection : undefined;
                },
                forward,
                async policy(owner, target, action) {
                  if (headlessReadAdmissionClosed || owner.organizationId !== undefined || target.hostIncarnationId !== hostIncarnationId ||
                      target.scope.organizationId !== identity.organizationId || target.scope.principalId !== identity.principalId) return false;
                  const entry = frontierAssistant?.captureOwners(target.scope.workspaceId).find(row => row.caller.registeredClientId === target.scope.registeredClientId);
                  const current = () => !headlessReadAdmissionClosed && entry?.caller.isCurrent() === true && (action !== "decide" || entry.canDecide());
                  if (!current()) return false;
                  const workspace = await createLocalWorkspaceRepository({rootDirectory: registerOptions.storageRootDirectory,
                    documents: owner.forOrganization(identity.organizationId)}).readWorkspace(target.scope.workspaceId);
                  if (!current() || workspace?.organizationId !== identity.organizationId || workspace.status !== "active") return false;
                  await composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: identity}).authorizeWorkspaceOperation({
                    workspace, operation: `assistant.transfer.${action}`, requiredScopes: ["workspace:read", "provider-credential:use"]});
                  return current();
                },
              }));
              if (factory) frontierAssistant = composeDesktopFrontierAssistant({hostIncarnationId, identity,
                workspaces: startupWorkspaceShell.workspaceRepository, authorization: workspaceAuthorization, factory,
                isOpen: () => !headlessReadAdmissionClosed && sharedHeadlessAutomation.isCurrent()});
            }
            const capturePlanReviewClients: NonNullable<typeof headlessConnection>["capturePlanReviewClients"] = async (owner, workspaceId) => {
              const clients = await headlessConnection?.capturePlanReviewClients(owner, workspaceId) ?? [];
              if (headlessReadAdmissionClosed || owner.organizationId !== identity.organizationId) return clients;
              const appClients = frontierAssistant?.captureOwners(workspaceId).map(({caller}) =>
                ({registeredClientId: caller.registeredClientId, isCurrent: caller.isCurrent})) ?? [];
              return [...clients, ...appClients];
            };
            if (planReviewOwner) {
              let approvals: Promise<ReturnType<typeof composeDesktopHeadlessPlanApprovals>> | undefined;
              const getApprovals = () => approvals ??= (async () => {
                const original = await getOrdinaryReview(), resources = await getHeadlessTrainingResources?.();
                if (headlessReadAdmissionClosed || !headlessConnection) throw new Error("Headless approval host is unavailable.");
                // The target is supplied by the original saved-plan owner.
                // Current app identity selects only its existing task book;
                // selection grants no permission and creates no replacement.
                const currentReview = (scope: HeadlessOperationScope) => {
                  const app = frontierAssistant?.captureOwners(scope.workspaceId).some(entry =>
                    entry.caller.registeredClientId === scope.registeredClientId && entry.caller.principalId === scope.principalId &&
                    entry.caller.organizationId === scope.organizationId && entry.caller.isCurrent());
                  if (app && !appReviewValue) throw new Error("Original assistant review is unavailable.");
                  return app ? appReviewValue! : original;
                };
                return composeDesktopHeadlessPlanApprovals({...planReviewOwner,
                  ...(headlessImageSources ? {imageGenerationReview: headlessImageSources.imageGenerationReview,
                    imageImportReview: headlessImageSources.imageImportReview} : {}),
                  capturePlanReviewClients,
                  allowWorkspaceActions: original.allowWorkspaceActions === true,
                  allowAssetPlanChanges: original.allowAssetPlanChanges === true,
                  allowAssetDraftChanges: original.allowAssetDraftChanges === true, allowAssetDraftTransitions: original.allowAssetDraftTransitions === true,
                  allowSystemDesignChanges: original.allowSystemDesignChanges === true, systemDesignDefinitionScope: "organization",
                  allowSystemBuilds: original.allowSystemBuilds === true, allowSystemTests: original.allowSystemTests === true,
                  allowSystemReleases: original.allowSystemReleases === true,
                  getSystemReleasePreparation: original.getSystemReleasePreparation ? (...args) => {
                    const source = currentReview(args[1]);
                    if (!source.getSystemReleasePreparation) throw new Error("Original release review is unavailable.");
                    return source.getSystemReleasePreparation(...args);
                  } : undefined,
                  allowSystemOperations: original.allowSystemOperations === true,
                  getSystemOperationPreparation: original.getSystemOperationPreparation ? (...args) => {
                    const source = currentReview(args[1]);
                    if (!source.getSystemOperationPreparation) throw new Error("Original operation review is unavailable.");
                    return source.getSystemOperationPreparation(...args);
                  } : undefined,
                  async getSystemTestBuild(effect, current) {
                    return !headlessReadAdmissionClosed && current() === true &&
                      effect.target.scope.organizationId === organizationDocuments?.organizationId ? systemBuildOptions : undefined;
                  },
                  systemBuildDefinitionScope: "organization", systemBuildProfile: headlessLifecycleProfile,
                  allowModelDownloadReview: true, allowModelReferenceSaveReview: true,
                  ...(resources ? {allowModelTrainingReview: true, trainingResourcePolicy: resources.policy,
                    reviewTrainingSaveCandidate: original.reviewTrainingSaveCandidate ? (...args) => {
                      const source = currentReview(args[0].scope);
                      if (!source.reviewTrainingSaveCandidate) throw new Error("Original training review is unavailable.");
                      return source.reviewTrainingSaveCandidate(...args);
                    } : undefined} : {})});
              })();
              headlessPlanApprovals = {
                async list(...args) {return (await getApprovals()).list(...args);},
                async open(...args) {return (await getApprovals()).open(...args);},
                async decide(...args) {return (await getApprovals()).decide(...args);},
              };
            }
            if (planReviewOwner) headlessLocalFileSelection = composeDesktopHeadlessLocalFileSelection({
              ...planReviewOwner,
              capturePlanReviewClients,
              getIngestionTasks: async () => (await getIngestionFeatures()).ingestionTasks,
              now: () => options.now ? Date.parse(options.now()) : Date.now(),
            });
          }
        }
      }
      recordHostMemorySnapshot("desktop.host.ipc-registration.return");
    },
    registerArtifactUploadIpc(registerOptions) {
      this.registerDesktopIpc(registerOptions);
    },
  };
}
