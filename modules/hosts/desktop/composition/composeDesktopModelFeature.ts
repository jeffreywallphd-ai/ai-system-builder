import {PYTHON_RUNTIME_TASK_TIMEOUTS} from "../../../adapters/runtime/python/pythonRuntimeTaskTimeoutPolicy";
import {randomUUID} from "node:crypto";
import type {DurableAutomationAdmissionPort, HeadlessAutomationOwner} from "../../../application/ports/headless-automation";
import {isHeadlessHostIncarnationId} from "../../../contracts/headless";
import {OrdinaryTrainingAutomation, OrdinaryValidationAutomation, OrdinaryDownloadAutomation, OrdinaryDirectDownloadAutomation} from "../../shared/composition/ordinaryTrainingAutomation";
import {captureModelValidationRequest} from "../../../application/use-cases/model/original-model-validation";
import {captureOriginalModelDownloadRequest} from "../../../application/use-cases/model/original-model-download";
import {captureModelDownloadWaitPolicy} from "../../../application/use-cases/model/original-model-download-wait";
import {composeHeadlessModelTrainingStart, type HeadlessTrainingStartConfiguration} from "../../shared/composition/composeHeadlessModelTrainingStart";
import { createLocalModelRegistryAdapter } from "../../../adapters/persistence/model";
import { createHuggingFaceModelBrowseDetailsAdapter, createHuggingFaceModelPublisherAdapter } from "../../../adapters/model/huggingface";
import { createLocalGeneratedModelStorageAdapter, createLocalModelLocationAuthorityAdapter, resolveLocalGeneratedModelStorageRoot,
  createLocalContextEmbeddingModelFilesAdapter } from "../../../adapters/model/local";
import { resolveConfiguredModelCacheRoot } from "../../../adapters/runtime/python";
import type { StructuredDocumentStore } from "../../../adapters/persistence/shared";
import type {RuntimeTaskRegistryPort} from "../../../application/ports/runtime";
import {normalizeModelTrainingRequest, type ModelTrainingRequest} from "../../../contracts/model";
import {captureOriginalModelData} from "../../../application/use-cases/model/original-model-task-support";
import {
  BrowseModelsUseCase,
  DeleteModelRecordUseCase,
  DownloadModelUseCase,
  ModelDownloadTasksUseCase,
  GetModelDetailsUseCase,
  ListModelsUseCase,
  PublishModelUseCase,
  RevealModelInFolderUseCase,
  SaveModelReferenceUseCase,
  TrainModelUseCase,
  UpdateModelRecordUseCase,
  ValidateModelUseCase,
  ResolveApprovedContextEmbeddingModelUseCase,
} from "../../../application/use-cases";
import { asyncLazyObject } from "./lazyProxy";
import {composeDesktopModelValidation, type DesktopModelValidationConfiguration} from "./composeDesktopModelValidation";

export interface ComposeDesktopModelFeatureOptions {
  taskReconciler?: import("../../../application/services/runtime/owned-task-reconciler.service").OwnedTaskReconcilerService;
  storageRootDirectory: string;
  now: () => string;
  documents?: StructuredDocumentStore;
  validation?: DesktopModelValidationConfiguration;
  /** Private host wiring only, never renderer input. Shared with assistant
   * admission only after all model producers have qualified bindings. */
  ordinaryTrainingAdmission?: {readonly admission: DurableAutomationAdmissionPort;
    readonly hostIncarnationId: HeadlessAutomationOwner["hostIncarnationId"]; readonly registeredClientId: string};
  ordinaryValidationAdmission?: {readonly admission: DurableAutomationAdmissionPort;
    readonly hostIncarnationId: HeadlessAutomationOwner["hostIncarnationId"]; readonly registeredClientId: string};
  ordinaryQueuedDownloadAdmission?: {readonly admission: DurableAutomationAdmissionPort;
    readonly hostIncarnationId: HeadlessAutomationOwner["hostIncarnationId"]; readonly registeredClientId: string};
  ordinaryDirectDownloadAdmission?: {readonly admission: DurableAutomationAdmissionPort;
    readonly hostIncarnationId: HeadlessAutomationOwner["hostIncarnationId"]; readonly registeredClientId: string};
  tokenProvider: () => string | undefined;
  readSharedModelStorageDirectory?: () => Promise<string | undefined>;
  getArtifacts: () => Promise<any>;
  getRuntimeTaskFeatures: () => Promise<any>;
  getPythonRuntimeFoundation: () => Promise<any>;
  revealModelPath?: (localPath: string) => Promise<void> | void;
}

export function composeDesktopModelFeature(options: ComposeDesktopModelFeatureOptions): any {
  if (options.validation && !options.taskReconciler) throw new Error("Original model validation lifecycle is unavailable.");
  const trainingAdmission = options.ordinaryTrainingAdmission;
  if (trainingAdmission && (!options.validation || !isHeadlessHostIncarnationId(trainingAdmission.hostIncarnationId) ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(trainingAdmission.registeredClientId)))
    throw new Error("Original training admission configuration is unavailable.");
  const trainingAutomation = trainingAdmission ? new OrdinaryTrainingAutomation(trainingAdmission.admission) : undefined;
  const validationAdmission = options.ordinaryValidationAdmission;
  if (validationAdmission && (!options.validation || !isHeadlessHostIncarnationId(validationAdmission.hostIncarnationId) ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(validationAdmission.registeredClientId)))
    throw new Error("Original validation admission configuration is unavailable.");
  const validationAutomation = validationAdmission ? new OrdinaryValidationAutomation(validationAdmission.admission) : undefined;
  const downloadAdmission = options.ordinaryQueuedDownloadAdmission;
  if (downloadAdmission && (!options.validation || !isHeadlessHostIncarnationId(downloadAdmission.hostIncarnationId) ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(downloadAdmission.registeredClientId)))
    throw new Error("Original download admission configuration is unavailable.");
  const downloadAutomation = downloadAdmission ? new OrdinaryDownloadAutomation(downloadAdmission.admission) : undefined;
  const downloadHost = downloadAdmission?.hostIncarnationId, downloadClient = downloadAdmission?.registeredClientId,
    downloadPort = downloadAdmission?.admission, downloadIdentity = options.validation?.identity,
    downloadOrganization = downloadIdentity?.organizationId, downloadPrincipal = downloadIdentity?.principalId;
  const directAdmission = options.ordinaryDirectDownloadAdmission;
  if (directAdmission && (!options.validation || !isHeadlessHostIncarnationId(directAdmission.hostIncarnationId) ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(directAdmission.registeredClientId)))
    throw new Error("Original direct download admission configuration is unavailable.");
  const directAutomation = directAdmission ? new OrdinaryDirectDownloadAutomation(directAdmission.admission) : undefined;
  const directHost = directAdmission?.hostIncarnationId, directClient = directAdmission?.registeredClientId,
    directPort = directAdmission?.admission, directIdentity = options.validation?.identity,
    directOrganization = directIdentity?.organizationId, directPrincipal = directIdentity?.principalId;
  const validationHost = validationAdmission?.hostIncarnationId, validationClient = validationAdmission?.registeredClientId,
    validationPort = validationAdmission?.admission, validationIdentity = options.validation?.identity,
    validationOrganization = validationIdentity?.organizationId, validationPrincipal = validationIdentity?.principalId;
  const trainingHost = trainingAdmission?.hostIncarnationId, trainingClient = trainingAdmission?.registeredClientId,
    trainingPort = trainingAdmission?.admission, trainingIdentity = options.validation?.identity,
    trainingOrganization = trainingIdentity?.organizationId, trainingPrincipal = trainingIdentity?.principalId;
  const validationMetadataCurrent = () => options.ordinaryValidationAdmission === validationAdmission &&
    validationAdmission?.admission === validationPort && validationAdmission?.hostIncarnationId === validationHost &&
    validationAdmission?.registeredClientId === validationClient && options.validation?.identity === validationIdentity &&
    validationIdentity?.organizationId === validationOrganization && validationIdentity?.principalId === validationPrincipal;
  const downloadMetadataCurrent = () => options.ordinaryQueuedDownloadAdmission === downloadAdmission &&
    downloadAdmission?.admission === downloadPort && downloadAdmission?.hostIncarnationId === downloadHost &&
    downloadAdmission?.registeredClientId === downloadClient && options.validation?.identity === downloadIdentity &&
    downloadIdentity?.organizationId === downloadOrganization && downloadIdentity?.principalId === downloadPrincipal;
  const directMetadataCurrent = () => options.ordinaryDirectDownloadAdmission === directAdmission &&
    directAdmission?.admission === directPort && directAdmission?.hostIncarnationId === directHost &&
    directAdmission?.registeredClientId === directClient && options.validation?.identity === directIdentity &&
    directIdentity?.organizationId === directOrganization && directIdentity?.principalId === directPrincipal;
  const validation = options.validation ? composeDesktopModelValidation({configuration: options.validation,
    documents: options.documents, rootDirectory: options.storageRootDirectory, taskReconciler: options.taskReconciler!,
    resolveTasks: async () => (await options.getRuntimeTaskFeatures()).runtimeTaskRegistry,
    ...(validationAdmission ? {assertValidationCurrent() {
      if (!validationMetadataCurrent()) throw new Error("Original validation admission is unavailable.");
    }} : {}), ...(downloadAdmission || directAdmission ? {assertDownloadCurrent() {
      if (!downloadMetadataCurrent() || !directMetadataCurrent()) throw new Error("Original download admission is unavailable.");
    }} : {})}) : undefined;
  const modelLocations = createLocalModelLocationAuthorityAdapter({
    rootDirectory: options.storageRootDirectory,
    documents: options.documents,
    approvedRoots: [resolveLocalGeneratedModelStorageRoot({ env: process.env }), resolveConfiguredModelCacheRoot(process.env)],
    revealPath: options.revealModelPath,
  });
  const modelRegistry = createLocalModelRegistryAdapter({
    ...(validation ? {validationPolicyContext: validation.validationPolicyContext, validationPlatform: validation.validationPlatform} : {}),
    filePath: `${options.storageRootDirectory}/model-registry/models.json`,
    rootDirectory: options.storageRootDirectory,
    documents: options.documents,
    now: options.now,
    discovery: {
      searchRoots: async () => {
        const root = await options.readSharedModelStorageDirectory?.();
        return root ? [root] : [];
      },
    },
  });
  const huggingFaceModelBrowseDetails = createHuggingFaceModelBrowseDetailsAdapter({ accessTokenProvider: options.tokenProvider });
  const modelPublisher = createHuggingFaceModelPublisherAdapter({
    tokenProvider: options.tokenProvider,
    approvedModelRoots: [resolveLocalGeneratedModelStorageRoot({ env: process.env })],
    client: { async uploadFile(params) {
      const hub = await import("@huggingface/hub");
      await hub.uploadFile({ repo: { type: "model", name: params.repo }, file: { path: params.path, content: new Blob([new Uint8Array(params.content)]) }, branch: params.revision, accessToken: params.token });
    } },
  });
  const trainingDependencies = {taskReconciler: options.taskReconciler,
    runtimeTaskRegistry: asyncLazyObject(async () => (await options.getRuntimeTaskFeatures()).runtimeTaskRegistry), modelRegistry,
    storageBindings: asyncLazyObject(async () => (await options.getArtifacts()).artifactBindings),
    storage: asyncLazyObject(async () => (await options.getArtifacts()).storage),
    taskPowerLifecycle: asyncLazyObject(async () => (await options.getRuntimeTaskFeatures()).taskPowerLifecycle),
    runtimeCapabilityGuard: asyncLazyObject(async () => (await options.getRuntimeTaskFeatures()).runtimeCapabilityGuard)};
  const legacyDownloadTasks = asyncLazyObject(async () => (await options.getRuntimeTaskFeatures()).runtimeTaskRegistry);
  const downloadTasks = new ModelDownloadTasksUseCase({
    ...(validation ? {originalDownload: {...validation.originalDownload, now: options.now}} : {}),
    taskReconciler: options.taskReconciler,
    runtimeTaskRegistry: validation ? {
      startTask: validation.startLegacyDownload,
      getTaskStatus: requestId => legacyDownloadTasks.getTaskStatus(requestId),
      cancelTask: requestId => legacyDownloadTasks.cancelTask(requestId),
      listTasks: request => legacyDownloadTasks.listTasks(request),
    } : legacyDownloadTasks,
    modelDownloadCompletion: asyncLazyObject(async () => (await options.getRuntimeTaskFeatures()).modelDownloadCompletionPort),
    approvedModelSourceDownload: {async startApprovedModelSource(request, control) {
      const port = (await options.getRuntimeTaskFeatures()).modelSourceDownloadPort;
      if (typeof port?.startApprovedModelSource !== "function") return {kind: "unavailable"};
      return port.startApprovedModelSource(request, control);
    }},
    modelRegistry, now: options.now,
  });
  if (validation) validation.bindDownloadAuthority(downloadTasks, downloadAutomation ? async (raw, authority) => {
    const request = captureOriginalModelDownloadRequest(raw);
    const access = await validation.prepareDownloadAdmission(request, authority);
    const invocation = downloadTasks.prepareOriginalStartInvocation(request, authority);
    if (!invocation) throw new Error("Original download admission is unavailable.");
    const current = () => {try {access.assertCurrent(); return downloadMetadataCurrent();} catch {return false;}};
    const owner: HeadlessAutomationOwner = Object.freeze({hostIncarnationId: downloadHost!, registeredClientId: downloadClient!,
      organizationId: downloadOrganization!, principalId: downloadPrincipal!, workspaceId: request.workspaceId!,
      automationId: randomUUID(), isCurrent: current});
    return downloadAutomation.start(owner, invocation, async outcome => {
      await access.assertAllowed(); access.assertCurrent();
      if (!current()) throw new Error("Original download admission is unavailable.");
      if (outcome.kind === "failed") throw outcome.error;
      if (outcome.acknowledgement.activity.workspaceId !== request.workspaceId ||
          outcome.acknowledgement.activity.modelId !== request.modelId) throw new Error("Original download admission is unavailable.");
      return outcome.acknowledgement;
    });
  } : undefined, directAutomation ? async (raw, authority, wait) => {
    const request = captureOriginalModelDownloadRequest(raw);
    const policy = captureModelDownloadWaitPolicy(wait);
    const access = await validation.prepareDownloadAdmission(request, authority);
    const invocation = downloadTasks.prepareOriginalDirectInvocation(request, authority, policy);
    if (!invocation) throw new Error("Original direct download admission is unavailable.");
    const current = () => {try {access.assertCurrent(); return directMetadataCurrent();} catch {return false;}};
    const owner: HeadlessAutomationOwner = Object.freeze({hostIncarnationId: directHost!, registeredClientId: directClient!,
      organizationId: directOrganization!, principalId: directPrincipal!, workspaceId: request.workspaceId!,
      automationId: randomUUID(), isCurrent: current});
    return directAutomation.start(owner, invocation, async outcome => {
      await access.assertAllowed(); access.assertCurrent();
      if (!current()) throw new Error("Original direct download admission is unavailable.");
      if (outcome.kind === "failed") throw outcome.error;
      if (outcome.acknowledgement.model.workspaceId !== request.workspaceId ||
          outcome.acknowledgement.download.modelId !== request.modelId ||
          request.modelRecordId !== undefined && outcome.acknowledgement.model.modelRecordId !== request.modelRecordId)
        throw new Error("Original direct download admission is unavailable.");
      return outcome.acknowledgement;
    });
  } : undefined);
  const legacyValidationTasks = asyncLazyObject(async () => (await options.getRuntimeTaskFeatures()).runtimeTaskRegistry);
  const validationTasks: RuntimeTaskRegistryPort = validation ? {
    startTask: validation.startLegacyValidation,
    getTaskStatus: (requestId: string) => legacyValidationTasks.getTaskStatus(requestId),
    cancelTask: (requestId: string) => legacyValidationTasks.cancelTask(requestId),
    listTasks: request => legacyValidationTasks.listTasks(request),
  } : legacyValidationTasks;
  const legacyTraining = new TrainModelUseCase({...trainingDependencies,
    ...(validation ? {runtimeTaskRegistry: {
      startTask: validation.startLegacyTraining,
      getTaskStatus: (id: string) => trainingDependencies.runtimeTaskRegistry.getTaskStatus(id),
      cancelTask: (id: string) => trainingDependencies.runtimeTaskRegistry.cancelTask(id),
      listTasks: (request: Parameters<RuntimeTaskRegistryPort["listTasks"]>[0]) => trainingDependencies.runtimeTaskRegistry.listTasks(request),
    }} : {}),
    generatedModelStorage: asyncLazyObject(async () => createLocalGeneratedModelStorageAdapter({env: process.env})), modelPublisher});
  const originalTraining = validation ? new TrainModelUseCase({...trainingDependencies,
    runtimeTaskRegistry: validation.originalTrainingTasks, originalOrdinaryTraining: validation.originalTraining,
    generatedModelStorage: asyncLazyObject(async () => createLocalGeneratedModelStorageAdapter({env: process.env})), modelPublisher}) : undefined;
  const trainingUnavailable = () => new Error("The original training result is unavailable.");
  const textTrainingTasks = new Set(["llm-instruction", "llm-classification", "llm-extraction", "llm-embedding", "llm-reranker"]);
  const imageTrainingTasks = new Set(["vision-classification", "vision-detection", "vision-segmentation", "diffusion-lora"]);
  type Route = {readonly owner: TrainModelUseCase; readonly workspaceId: string;
    readonly access: Awaited<ReturnType<NonNullable<typeof validation>["prepareTrainingAdmission"]>>};
  const trainingRoutes = new Map<string, Route | null>();
  const controlTraining = async (action: "read" | "cancel" | "save" | "discard", id: string, workspaceId: string) => {
    const route = trainingRoutes.get(id);
    if (!route || route.workspaceId !== workspaceId) throw trainingUnavailable();
    route.access.assertCurrent(); await route.access.assertAllowed(); route.access.assertCurrent();
    const value = await route.owner[action](id, workspaceId);
    await route.access.assertAllowed(); route.access.assertCurrent(); return value;
  };
  const trainModelUseCase = validation && originalTraining ? {
    async execute(raw: ModelTrainingRequest) {
      const request = normalizeModelTrainingRequest(captureOriginalModelData(raw, trainingUnavailable));
      const access = await validation.prepareTrainingAdmission(request);
      // Match the actual application worker DTO: direct trainingTask overwrites
      // runtimeMetadata.trainingTask, while trainingTaskType remains a fallback.
      const fallback = typeof request.runtimeMetadata?.trainingTaskType === "string" ? request.runtimeMetadata.trainingTaskType : undefined;
      const task = (request.trainingTask || fallback || "llm-instruction").trim().toLowerCase() || "llm-instruction";
      // Keep ordinary legacy image behavior until the trusted optional shared
      // admission is selected. Unknown SDK closure must not strand default jobs.
      const owner = textTrainingTasks.has(task) || trainingAutomation && imageTrainingTasks.has(task) ? originalTraining : legacyTraining;
      const deliver = async (value: import("../../../contracts/model").ModelTrainingResult) => {
        if (!value.runId || !request.workspaceId) throw trainingUnavailable();
        if (trainingRoutes.has(value.runId)) {
          // Retain both internal owners, but never adopt an ambiguous task ID.
          trainingRoutes.set(value.runId, null); throw trainingUnavailable();
        }
        trainingRoutes.set(value.runId, {owner, workspaceId: request.workspaceId, access});
        await access.assertAllowed(); access.assertCurrent(); return value;
      };
      if (!trainingAutomation) return deliver(await owner.execute(request));
      // A configured shared admission must never fall back to an unbound
      // legacy/image executor. Default unconfigured behavior is unchanged.
      if (owner !== originalTraining || !request.workspaceId) throw trainingUnavailable();
      const invocation = originalTraining.prepareOrdinaryTrainingInvocation(request);
      if (!invocation) throw trainingUnavailable();
      const current = () => {try {
        access.assertCurrent();
        return options.ordinaryTrainingAdmission === trainingAdmission && trainingAdmission!.admission === trainingPort &&
          trainingAdmission!.hostIncarnationId === trainingHost && trainingAdmission!.registeredClientId === trainingClient &&
          options.validation?.identity === trainingIdentity && trainingIdentity!.organizationId === trainingOrganization &&
          trainingIdentity!.principalId === trainingPrincipal;
      } catch {return false;}};
      const automationOwner: HeadlessAutomationOwner = Object.freeze({hostIncarnationId: trainingHost!,
        registeredClientId: trainingClient!, organizationId: trainingOrganization!, principalId: trainingPrincipal!,
        workspaceId: request.workspaceId, automationId: randomUUID(), isCurrent: current});
      return trainingAutomation.start(automationOwner, invocation, async outcome => {
        if (outcome.kind === "started") return deliver(outcome.acknowledgement);
        await access.assertAllowed(); access.assertCurrent(); throw outcome.error;
      });
    },
    read: (id: string, workspaceId: string) => controlTraining("read", id, workspaceId),
    cancel: (id: string, workspaceId: string) => controlTraining("cancel", id, workspaceId),
    save: (id: string, workspaceId: string) => controlTraining("save", id, workspaceId),
    discard: (id: string, workspaceId: string) => controlTraining("discard", id, workspaceId),
  } : legacyTraining;
  const validationOwner = new ValidateModelUseCase({...(validation ? {originalValidation: validation.originalValidation} : {}),
    runtimeTaskRegistry: validationTasks, modelRegistry,
    runtimeCapabilityGuard: asyncLazyObject(async () => (await options.getRuntimeTaskFeatures()).runtimeCapabilityGuard)});
  const validateModelUseCase = validationAutomation && validation ? {
    async execute(raw: Parameters<ValidateModelUseCase["execute"]>[0]) {
      const request = captureModelValidationRequest(raw);
      const access = await validation.prepareValidationAdmission(request);
      const invocation = validationOwner.prepareOriginalValidationInvocation(request);
      if (!invocation) throw new Error("Original validation admission is unavailable.");
      const current = () => {try {
        access.assertCurrent();
        return validationMetadataCurrent();
      } catch {return false;}};
      const owner: HeadlessAutomationOwner = Object.freeze({hostIncarnationId: validationHost!, registeredClientId: validationClient!,
        organizationId: validationOrganization!, principalId: validationPrincipal!, workspaceId: request.workspaceId,
        automationId: randomUUID(), isCurrent: current});
      return validationAutomation.start(owner, invocation, async outcome => {
        await access.assertAllowed(); access.assertCurrent();
        if (!current()) throw new Error("Original validation admission is unavailable.");
        if (outcome.kind === "failed") throw outcome.error;
        if (outcome.acknowledgement.modelRecordId !== request.modelRecordId) throw new Error("Original validation admission is unavailable.");
        return outcome.acknowledgement;
      });
    },
    read: (id: string) => validationOwner.read(id),
  } : validationOwner;
  return {
    // Private original owner sweep for later shared host admission. It does
    // not query status, drive cleanup, grant access or assert Root readiness.
    observeOriginalOrdinaryTrainingSettlement: () => trainingAutomation?.observeOriginalSettlement() ?? Promise.resolve(false),
    observeOriginalOrdinaryValidationSettlement: () => validationAutomation?.observeOriginalSettlement() ?? Promise.resolve(false),
    observeOriginalOrdinaryQueuedDownloadSettlement: () => downloadAutomation?.observeOriginalSettlement() ?? Promise.resolve(false),
    observeOriginalOrdinaryDirectDownloadSettlement: () => directAutomation?.observeOriginalSettlement() ?? Promise.resolve(false),
    createHeadlessTrainingStart(getConfiguration: () => Promise<HeadlessTrainingStartConfiguration | undefined>) {
      // Same registry/task/reconciler/storage owners; no publisher capability.
      return composeHeadlessModelTrainingStart({dependencies: trainingDependencies, getConfiguration});
    },
    modelRegistry,
    contextEmbeddingModels: new ResolveApprovedContextEmbeddingModelUseCase(modelRegistry,
      createLocalContextEmbeddingModelFilesAdapter({allowedRootDirectories: [
        resolveLocalGeneratedModelStorageRoot({env: process.env}), resolveConfiguredModelCacheRoot(process.env)]})),
    browseModelsUseCase: new BrowseModelsUseCase({ providers: { huggingface: huggingFaceModelBrowseDetails } }),
    getModelDetailsUseCase: new GetModelDetailsUseCase({ providers: { huggingface: huggingFaceModelBrowseDetails } }),
    listModelsUseCase: new ListModelsUseCase({ modelRegistry }),
    saveModelReferenceUseCase: new SaveModelReferenceUseCase({ modelRegistry }),
    downloadModelUseCase: new DownloadModelUseCase({
      ...(validation ? {originalDownload: {owner: downloadTasks,
        authority: Object.freeze({organizationId: options.validation!.identity.organizationId,
          principalId: options.validation!.identity.principalId, modelWriteAuthorized: true}),
        wait: Object.freeze({timeoutMs: PYTHON_RUNTIME_TASK_TIMEOUTS.modelDownload, pollIntervalMs: 2000})}} : {}),
      modelRegistry, modelDownloader: { ensureModelDownloaded: async (request) => { const foundation = await options.getPythonRuntimeFoundation(); await foundation.supervisor.start(); return foundation.runtimePort.ensureModelDownloaded(request); } } }),
    modelDownloadTasksUseCase: downloadTasks,
    updateModelRecordUseCase: new UpdateModelRecordUseCase({ modelRegistry }),
    deleteModelRecordUseCase: new DeleteModelRecordUseCase({
      modelRegistry,
      artifactCatalogDeletePort: asyncLazyObject(async () => (await options.getArtifacts()).artifactCatalog),
      modelLocalFilesDeletePort: modelLocations,
    }),
    revealModelInFolderUseCase: new RevealModelInFolderUseCase({
      modelRegistry,
      modelLocationRevealer: modelLocations,
    }),
    trainModelUseCase,
    validateModelUseCase,
    publishModelUseCase: new PublishModelUseCase({ modelRegistry, runtimeTaskRegistry: asyncLazyObject(async () => (await options.getRuntimeTaskFeatures()).runtimeTaskRegistry), runtimeCapabilityGuard: asyncLazyObject(async () => (await options.getRuntimeTaskFeatures()).runtimeCapabilityGuard) }),
  };
}
