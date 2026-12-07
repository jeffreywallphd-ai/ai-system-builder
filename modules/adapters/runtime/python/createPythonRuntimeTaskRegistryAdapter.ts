import type { RuntimeTaskRegistryPort } from "../../../application/ports/runtime";
import type { PythonRuntimePort } from "../../../application/ports/runtime";
import type {
  CompletedModelDownload,
  ModelDownloadCompletionPort,
  ApprovedModelSourceDownloadPort,
  GeneratedModelStoragePort,
} from "../../../application/ports/model";
import { randomUUID } from "node:crypto";
import { types } from "node:util";
import type {
  CancelRuntimeTaskResult,
  RuntimeTaskRecord,
  RuntimeTaskStatusRecord,
  RuntimeTaskStatus,
  StartRuntimeTaskRequest,
  StartRuntimeTaskResult,
  RuntimeTaskListRequest,
  RuntimeTaskListResult,
  RuntimeTaskProgress,
  StartPythonRuntimeTaskResult,
} from "../../../contracts/runtime";
import { isWorkspaceId, type WorkspaceId } from "../../../contracts/workspace";
import { TaskType } from "../../../contracts/runtime";
import { resolvePythonRuntimeTaskTimeoutMs } from "./pythonRuntimeTaskTimeoutPolicy";
import {copyBoundedPassiveData} from "../../../contracts/shared";
import {captureModelManifestPayload, freezeCapturedModelData, type RuntimeModelDownloadManifest} from "./client/modelDownloadManifest";
import {captureApprovedModelSourceRequest, captureModelSourceControl, createModelSourceAcquisition, type ModelSourceAcquisition} from "./client/modelSourceAcquisition";
import type {ModelSourceTaskSession} from "./client/modelSourceTaskSession";

const downloadIdentityError = "Model download status did not match its accepted task.";
const downloadCancellationIdentityError = "Model download cancellation did not match its accepted task.";
const trainingStartIdentityError = "Model training start did not match its requested task.";

const genericToPythonTaskTypeMap: Partial<Record<TaskType, string>> = {
  [TaskType.DATASET_PREPARATION]: "prepare-training-dataset",
  [TaskType.DATASET_REVIEW]: "review-dataset",
  [TaskType.CONTEXT_GENERATION]: "generate-context-artifact",
  [TaskType.CONTEXT_RETRIEVAL]: "context-artifact-operation",
  [TaskType.MODEL_DOWNLOAD]: "ensure-model-download",
  [TaskType.MODEL_TRAINING]: "train-model",
  [TaskType.MODEL_VALIDATION]: "validate-model",
  [TaskType.MODEL_PUBLISHING]: "publish-model",
};

function toPythonTaskType(taskType: TaskType): string {
  const mapped = genericToPythonTaskTypeMap[taskType];
  if (!mapped) {
    throw new Error(`Unsupported runtime task type '${taskType}'.`);
  }
  return mapped;
}

function toGenericTaskType(
  taskType: string | undefined,
): RuntimeTaskRecord["taskType"] {
  if (taskType === "prepare-training-dataset") {
    return TaskType.DATASET_PREPARATION;
  }
  if (taskType === "review-dataset") {
    return TaskType.DATASET_REVIEW;
  }
  if (taskType === "generate-context-artifact") {
    return TaskType.CONTEXT_GENERATION;
  }
  if (taskType === "context-artifact-operation") {
    return TaskType.CONTEXT_RETRIEVAL;
  }
  if (taskType === "ensure-model-download") {
    return TaskType.MODEL_DOWNLOAD;
  }
  if (taskType === "train-model") {
    return TaskType.MODEL_TRAINING;
  }
  if (taskType === "validate-model") {
    return TaskType.MODEL_VALIDATION;
  }
  if (taskType === "publish-model") {
    return TaskType.MODEL_PUBLISHING;
  }
  throw new Error(
    `Unknown python runtime task type '${taskType ?? "undefined"}'.`,
  );
}

function toRuntimeTaskStatus(status: string | undefined): RuntimeTaskStatus {
  if (
    status === "queued" ||
    status === "running" ||
    status === "succeeded" ||
    status === "failed" ||
    status === "cancelled" ||
    status === "unknown"
  ) {
    return status;
  }
  return "unknown";
}

function sanitizePublicText(value: unknown, limit = 240): string | undefined {
  if (typeof value !== "string") return undefined;
  const sanitized = value
    .replace(/\bBearer\s+[^\s]+/gi, "Bearer [redacted]")
    .replace(
      /\b(token|secret|password|api[-_ ]?key|authorization)\s*[:=]\s*[^\s,;]+/gi,
      "$1=[redacted]",
    )
    .replace(/[A-Za-z]:\\(?:[^\\\s]+\\)*[^\\\s]*/g, "[local path]")
    .replace(/\/(?:Users|home|tmp|var|etc|opt)\/[^\s,;]*/g, "[local path]")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return sanitized ? sanitized.slice(0, limit) : undefined;
}

function finiteNonNegative(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.min(value, Number.MAX_SAFE_INTEGER)
    : undefined;
}

function mapProgress(
  progress: Record<string, unknown> | undefined,
  taskType: TaskType,
): RuntimeTaskRecord["progress"] {
  if (!progress) {
    return undefined;
  }
  if (taskType === TaskType.MODEL_DOWNLOAD) {
    const unit =
      progress.progressUnit === "bytes"
        ? "bytes"
        : progress.progressUnit === "files"
          ? "files"
          : undefined;
    const current =
      unit === "bytes"
        ? finiteNonNegative(progress.downloadedBytes)
        : unit === "files"
          ? finiteNonNegative(progress.completedFileCount)
          : undefined;
    const total =
      unit === "bytes"
        ? finiteNonNegative(progress.totalBytes)
        : unit === "files"
          ? finiteNonNegative(progress.totalFileCount)
          : undefined;
    const percent = finiteNonNegative(progress.downloadPercent);
    return {
      message: sanitizePublicText(progress.message),
      current,
      total,
      unit,
      percent: percent === undefined ? undefined : Math.min(percent, 100),
    };
  }
  const processedChunkCount =
    typeof progress.processedChunkCount === "number"
      ? progress.processedChunkCount
      : undefined;
  const totalChunkCount =
    typeof progress.totalChunkCount === "number"
      ? progress.totalChunkCount
      : undefined;
  return {
    message: sanitizePublicText(progress.message),
    current: processedChunkCount,
    total: totalChunkCount,
    unit:
      typeof processedChunkCount === "number" ||
      typeof totalChunkCount === "number"
        ? "chunk"
        : undefined,
    details: progress,
  };
}

export interface CreatePythonRuntimeTaskRegistryAdapterOptions {
  /** Trusted composition only; no default, installer or generic-task fallback. */
  modelSource?: {readonly cacheRoot: string; readonly captureSession: () => Promise<ModelSourceTaskSession>; readonly storage: GeneratedModelStoragePort};
  /** Explicit noninstalling preparation; no fallback to ensureRuntimeReady. */
  ensureRuntimeReadyWithoutInstalling?: (request: StartRuntimeTaskRequest) => Promise<void>;
  ensureRuntimeReady?: (
    request: StartRuntimeTaskRequest,
    control: {
      reportProgress(progress: RuntimeTaskProgress): void;
    },
  ) => Promise<void>;
}

export type PythonRuntimeTaskRegistryAdapter = RuntimeTaskRegistryPort &
  ModelDownloadCompletionPort & ApprovedModelSourceDownloadPort;

function snapshotInstalledContextRequest(raw: StartRuntimeTaskRequest): StartRuntimeTaskRequest {
  let nodes = 0, bytes = 0;
  const copy = (value: unknown, depth = 0): unknown => {
    if (++nodes > 20_000 || depth > 20) throw new Error("Context request exceeds its bound.");
    if (typeof value === "string") {
      bytes += Buffer.byteLength(value, "utf8");
      if (bytes > 1024 * 1024) throw new Error("Context request exceeds its bound.");
      return value;
    }
    if (value === null || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) return value;
    if (!value || typeof value !== "object" || types.isProxy(value)) throw new Error("Context request is not passive data.");
    const array = Array.isArray(value), prototype = Object.getPrototypeOf(value);
    if (prototype !== (array ? Array.prototype : Object.prototype) && prototype !== null) throw new Error("Context request is not passive data.");
    const keys = Reflect.ownKeys(value);
    if (keys.length > 20_000 || (array && value.length > 20_000)) throw new Error("Context request exceeds its bound.");
    const result: Record<string, unknown> | unknown[] = array ? [] : {};
    for (const key of keys) {
      if (array && key === "length") continue;
      if (typeof key !== "string" || ["__proto__", "constructor", "prototype"].includes(key)) throw new Error("Context request has an invalid key.");
      if (array && (!/^(0|[1-9][0-9]*)$/u.test(key) || Number(key) >= value.length)) throw new Error("Context request has an invalid index.");
      const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
      if (!("value" in descriptor) || !descriptor.enumerable) throw new Error("Context request has an accessor.");
      if (descriptor.value === undefined && !array) continue;
      bytes += Buffer.byteLength(key, "utf8");
      if (bytes > 1024 * 1024) throw new Error("Context request exceeds its bound.");
      Object.defineProperty(result, key, {value: copy(descriptor.value, depth + 1), enumerable: true});
    }
    if (array && (result.length !== value.length || keys.length !== value.length + 1))
      throw new Error("Context request has sparse data.");
    return Object.freeze(result);
  };
  const request = copy(raw) as StartRuntimeTaskRequest;
  const allowed = ["requestId", "workspaceId", "taskType", "payload", "metadata", "concurrencyClass"];
  if (Object.keys(request).some(key => !allowed.includes(key)) || !isWorkspaceId(request.workspaceId) ||
      typeof request.requestId !== "string" || !/^[A-Za-z0-9._-]{1,128}$/u.test(request.requestId) ||
      ![TaskType.CONTEXT_GENERATION, TaskType.CONTEXT_RETRIEVAL].includes(request.taskType) ||
      !request.payload || typeof request.payload !== "object" || Array.isArray(request.payload) ||
      (request.metadata !== undefined && (!request.metadata || typeof request.metadata !== "object" || Array.isArray(request.metadata))) ||
      (request.metadata?.workspaceId !== undefined && request.metadata.workspaceId !== request.workspaceId) ||
      (request.concurrencyClass !== undefined && !["io", "cpu-light", "cpu-heavy", "gpu-exclusive", "unknown"].includes(request.concurrencyClass)))
    throw new Error("Installed Context request is invalid.");
  return request;
}

export function createPythonRuntimeTaskRegistryAdapter(
  runtimePort: PythonRuntimePort,
  options: CreatePythonRuntimeTaskRegistryAdapterOptions = {},
): PythonRuntimeTaskRegistryAdapter {
  const ensureWithoutInstalling = options.ensureRuntimeReadyWithoutInstalling;
  const sourceOptions = options.modelSource ? Object.freeze({...options.modelSource,
    storage: Object.freeze({storeGeneratedModel: options.modelSource.storage.storeGeneratedModel.bind(options.modelSource.storage)})}) : undefined;
  const trackedTasks = new Map<string, RuntimeTaskRecord>();
  // Status records are replaceable. This owner identifies one accepted start.
  const acceptedModelDownloads = new Map<string, {readonly workspaceId: WorkspaceId; readonly sourceManifest?: RuntimeModelDownloadManifest;
    sourcePreparing?: boolean; source?: ModelSourceAcquisition}>();
  const completedDownloads = new Map<string, CompletedModelDownload>();
  const preparingTasks = new Set<string>();
  const installedContextIds = new Set<string>();
  const pendingStarts = new Map<string, { readonly taskType: RuntimeTaskRecord["taskType"] }>();
  const isModelDownloadId = (requestId: string): boolean =>
    acceptedModelDownloads.has(requestId) ||
    trackedTasks.get(requestId)?.taskType === TaskType.MODEL_DOWNLOAD ||
    pendingStarts.get(requestId)?.taskType === TaskType.MODEL_DOWNLOAD;
  const isModelTrainingId = (requestId: string): boolean =>
    trackedTasks.get(requestId)?.taskType === TaskType.MODEL_TRAINING ||
    pendingStarts.get(requestId)?.taskType === TaskType.MODEL_TRAINING;
  const maximumTrackedTasks = 256;
  const protectedSourceCount = () => [...acceptedModelDownloads.values()].filter(value => value.sourcePreparing || value.source?.retainsCustody).length;
  const isApprovedSourceId = (id: string) => {const owner = acceptedModelDownloads.get(id); return Boolean(owner?.sourcePreparing || owner?.source);};
  const rememberTask = (record: RuntimeTaskRecord): RuntimeTaskRecord => {
    const owner = acceptedModelDownloads.get(record.requestId);
    if (owner && (record.taskType !== TaskType.MODEL_DOWNLOAD || record.workspaceId !== owner.workspaceId)) {
      throw new Error(downloadIdentityError);
    }
    trackedTasks.delete(record.requestId);
    trackedTasks.set(record.requestId, record);
    while (trackedTasks.size > maximumTrackedTasks) {
      const oldest = [...trackedTasks.keys()].find(id => {
        const owner = acceptedModelDownloads.get(id);
        return !owner?.sourcePreparing && !owner?.source?.retainsCustody;
      });
      if (typeof oldest !== "string") break;
      trackedTasks.delete(oldest);
      acceptedModelDownloads.delete(oldest);
      completedDownloads.delete(oldest);
    }
    return record;
  };

  const adapter: PythonRuntimeTaskRegistryAdapter = {
    async startApprovedModelSource(raw, rawControl) {
      let request, control;
      try {request = captureApprovedModelSourceRequest(raw); control = captureModelSourceControl(rawControl);}
      catch {return {kind: "unavailable"};}
      if (!sourceOptions || !ensureWithoutInstalling || protectedSourceCount() + pendingStarts.size >= maximumTrackedTasks || trackedTasks.has(request.requestId) || pendingStarts.has(request.requestId) ||
          acceptedModelDownloads.has(request.requestId) || installedContextIds.has(request.requestId)) return {kind: "unavailable"};
      // Only terminal custody-free history can make room for this new admission.
      if (trackedTasks.size >= maximumTrackedTasks || acceptedModelDownloads.size >= maximumTrackedTasks) {
        const removable = [...trackedTasks].find(([id, record]) => ["succeeded", "failed", "cancelled"].includes(record.status) &&
          !acceptedModelDownloads.get(id)?.sourcePreparing && !acceptedModelDownloads.get(id)?.source?.retainsCustody)?.[0];
        if (!removable) return {kind: "unavailable"};
        trackedTasks.delete(removable); acceptedModelDownloads.delete(removable); completedDownloads.delete(removable);
      }
      const entry: {readonly workspaceId: WorkspaceId; readonly sourceManifest: RuntimeModelDownloadManifest;
        sourcePreparing?: boolean; source?: ModelSourceAcquisition} = {workspaceId: request.workspaceId, sourceManifest: request.sourceManifest, sourcePreparing: true};
      acceptedModelDownloads.set(request.requestId, entry);
      rememberTask({requestId: request.requestId, workspaceId: request.workspaceId, taskType: TaskType.MODEL_DOWNLOAD,
        status: "queued", concurrencyClass: "io", queuedAt: new Date().toISOString()});
      const current = () => {
        const value: unknown = control.isCurrent();
        if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
        if (value !== true || acceptedModelDownloads.get(request.requestId) !== entry) throw new Error(downloadIdentityError);
        return true;
      };
      try {
        current(); if (await control.stillAllowed() !== true) throw new Error(downloadIdentityError); current();
        await ensureWithoutInstalling({requestId: request.requestId, workspaceId: request.workspaceId, taskType: TaskType.MODEL_DOWNLOAD,
          concurrencyClass: "io", payload: {provider: "transformers", modelId: request.sourceManifest.source.modelId, revision: request.sourceManifest.source.revision}});
        current(); if (await control.stillAllowed() !== true) throw new Error(downloadIdentityError); current();
        const session = await sourceOptions.captureSession(); current();
        entry.source = createModelSourceAcquisition({request, control: {isCurrent: current, stillAllowed: control.stillAllowed},
          cacheRoot: sourceOptions.cacheRoot, session, storage: sourceOptions.storage});
        entry.sourcePreparing = false;
        const result = await entry.source.start(); current();
        if (result.kind === "unavailable" && !entry.source.retainsCustody) {
          acceptedModelDownloads.delete(request.requestId); trackedTasks.delete(request.requestId); return result;
        }
        rememberTask(entry.source.peek()); current();
        if (result.kind !== "accepted") return result;
        const original = entry.source;
        const rememberOriginal = (record: RuntimeTaskRecord) => {
          // The captured owner survives UI-history eviction without touching a replacement.
          if (acceptedModelDownloads.get(request.requestId) === entry) {
            const completed = original.completed(); if (completed) completedDownloads.set(request.requestId, completed);
            rememberTask(record);
          }
          return record;
        };
        return {...result, task: Object.freeze({requestId: request.requestId, workspaceId: request.workspaceId,
          modelId: request.sourceManifest.source.modelId, revision: request.sourceManifest.source.revision,
          manifestDigest: request.sourceManifest.manifestDigest,
          isSettled: async () => original.isSettled(),
          ...(original.supportsNativeSettlement ? {refreshSettlement: () => original.refreshSettlement()} : {}),
          read: async () => rememberOriginal(await original.read()),
          cancel: async () => {const result = await original.cancel(); rememberOriginal(result.record);
            return {requestId: request.requestId, status: result.record.status, cancelled: result.cancelled};},
          readCompleted: async () => original.completed(),
        })};
      } catch {
        if (entry.source?.retainsCustody) {entry.sourcePreparing = false; return {kind: "unconfirmed"};}
        if (acceptedModelDownloads.get(request.requestId) === entry) {
          acceptedModelDownloads.delete(request.requestId); trackedTasks.delete(request.requestId);
        }
        return {kind: "unavailable"};
      }
    },
    async startTaskWithoutInstalling(rawRequest) {
      // Snapshot before any await or preparation. This is an internal transport
      // restriction, not approval of the application command or local model.
      let request: StartRuntimeTaskRequest;
      try { request = snapshotInstalledContextRequest(rawRequest); } catch { return {kind: "unavailable"}; }
      const requestId = request.requestId!;
      const startInstalledTask = runtimePort.startTaskWithoutInstalling?.bind(runtimePort);
      if (!ensureWithoutInstalling || !startInstalledTask || trackedTasks.has(requestId) || pendingStarts.has(requestId) || installedContextIds.has(requestId) ||
          pendingStarts.size + protectedSourceCount() >= maximumTrackedTasks || installedContextIds.size >= maximumTrackedTasks) return {kind: "unavailable"};
      const admission = {taskType: request.taskType};
      pendingStarts.set(requestId, admission);
      try { await ensureWithoutInstalling(request); }
      catch { pendingStarts.delete(requestId); return {kind: "unavailable"}; }
      // From here, a lost/contradictory acknowledgement cannot prove nonstart.
      // Keep the reservation; never discover, adopt or dispatch this ID again.
      try {
        const pythonTaskType = toPythonTaskType(request.taskType);
        installedContextIds.add(requestId);
        const result = await startInstalledTask({requestId, taskType: pythonTaskType,
          payload: request.payload, metadata: {...request.metadata, workspaceId: request.workspaceId},
          timeoutMs: resolvePythonRuntimeTaskTimeoutMs(pythonTaskType)});
        if (result?.requestId !== requestId || result.taskType !== pythonTaskType || result.accepted !== true ||
            (result.status !== "queued" && result.status !== "running") ||
            (result.metadata?.workspaceId !== undefined && result.metadata.workspaceId !== request.workspaceId))
          return {kind: "unconfirmed"};
        // Return a closed copied acknowledgement, never worker extras or aliases.
        const value: StartRuntimeTaskResult = {requestId, status: result.status};
        rememberTask({requestId, workspaceId: request.workspaceId, taskType: request.taskType, status: result.status,
          concurrencyClass: request.concurrencyClass ?? "unknown", metadata: {...request.metadata, workspaceId: request.workspaceId},
          queuedAt: new Date().toISOString()});
        pendingStarts.delete(requestId);
        return {kind: "accepted", value};
      } catch { return {kind: "unconfirmed"}; }
    },
    async startTask(
      request: StartRuntimeTaskRequest,
    ): Promise<StartRuntimeTaskResult> {
      const { workspaceId, taskType } = request;
      const sourceSelection = taskType === TaskType.MODEL_DOWNLOAD ? captureModelManifestPayload(request.payload) : undefined;
      if (sourceSelection?.manifest) request = freezeCapturedModelData({
        ...(copyBoundedPassiveData(request) as unknown as StartRuntimeTaskRequest), payload: sourceSelection.payload});
      if (!isWorkspaceId(workspaceId)) {
        throw new Error("Workspace id is required for python runtime tasks.");
      }
      if (taskType === TaskType.MODEL_PUBLISHING) {
        throw new Error("model publishing runtime task is not implemented");
      }
      const requestId = request.requestId ?? randomUUID();
      if (installedContextIds.has(requestId)) throw new Error("Context task identity is already reserved.");
      const modelTraining = taskType === TaskType.MODEL_TRAINING;
      if (isModelTrainingId(requestId) || (modelTraining && (trackedTasks.has(requestId) || pendingStarts.has(requestId)))) {
        throw new Error(trainingStartIdentityError);
      }
      if (acceptedModelDownloads.has(requestId) || pendingStarts.has(requestId)) throw new Error(downloadIdentityError);
      if (pendingStarts.size + protectedSourceCount() >= maximumTrackedTasks) throw new Error("Python runtime task admission is at capacity.");
      const pythonTaskType = toPythonTaskType(taskType);
      const modelDownload = taskType === TaskType.MODEL_DOWNLOAD;
      const isContextTask =
        taskType === TaskType.CONTEXT_GENERATION || taskType === TaskType.CONTEXT_RETRIEVAL;
      const admission = { taskType };
      let preflightRecord: RuntimeTaskRecord | undefined;
      const clearUnacceptedTraining = () => {
        if (modelTraining && preflightRecord && trackedTasks.get(requestId) === preflightRecord) {
          trackedTasks.delete(requestId);
        }
      };
      pendingStarts.set(requestId, admission);
      try {
        await options.ensureRuntimeReady?.(
          { ...request, requestId, workspaceId, taskType },
          {
            reportProgress(progress) {
              if (pendingStarts.get(requestId) !== admission) return;
              preparingTasks.add(requestId);
              const previous = trackedTasks.get(requestId);
              const now = new Date().toISOString();
              preflightRecord = rememberTask({
                requestId,
                workspaceId,
                taskType,
                status: "running",
                concurrencyClass: "io",
                progress: {
                  message: sanitizePublicText(progress.message),
                  current: finiteNonNegative(progress.current),
                  total: finiteNonNegative(progress.total),
                  unit: sanitizePublicText(progress.unit, 32),
                  percent:
                    progress.percent === undefined
                      ? undefined
                      : Math.min(finiteNonNegative(progress.percent) ?? 0, 100),
                },
                metadata: request.metadata,
                queuedAt: previous?.queuedAt ?? now,
                startedAt: previous?.startedAt ?? now,
                updatedAt: now,
              });
            },
          },
        );
      } catch (error) {
        clearUnacceptedTraining();
        pendingStarts.delete(requestId);
        preparingTasks.delete(requestId);
        if (isContextTask) {
          const now = new Date().toISOString();
          const previous = trackedTasks.get(requestId);
          rememberTask({
            requestId,
            workspaceId,
            taskType,
            status: "failed",
            concurrencyClass: previous?.concurrencyClass ?? "io",
            progress: previous?.progress,
            error: {
              code: "python_runtime_context_setup_failed",
              message:
                "The local vector database could not be prepared. Check runtime setup and retry.",
              retryable: true,
            },
            metadata: request.metadata,
            queuedAt: previous?.queuedAt ?? now,
            startedAt: previous?.startedAt,
            updatedAt: now,
            completedAt: now,
          });
          throw new Error(
            "Python runtime failed to prepare Context dependencies before starting task.",
          );
        }
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(
          `Python runtime failed to start or become ready before starting task: ${reason}`,
        );
      }
      let result: StartPythonRuntimeTaskResult;
      try {
        result = await runtimePort.startTask({
          requestId,
          taskType: pythonTaskType,
          payload: request.payload,
          metadata: {
            ...(request.metadata ?? {}),
            workspaceId,
          },
          timeoutMs: resolvePythonRuntimeTaskTimeoutMs(pythonTaskType),
        });
      } catch {
        clearUnacceptedTraining();
        if (isContextTask) {
          const now = new Date().toISOString();
          const previous = trackedTasks.get(requestId);
          rememberTask({
            requestId,
            workspaceId,
            taskType,
            status: "failed",
            concurrencyClass: previous?.concurrencyClass ?? "io",
            progress: previous?.progress,
            error: {
              code: "python_runtime_context_start_failed",
              message:
                "Context work could not be started after runtime setup. Retry the operation.",
              retryable: true,
            },
            metadata: request.metadata,
            queuedAt: previous?.queuedAt ?? now,
            startedAt: previous?.startedAt,
            updatedAt: now,
            completedAt: now,
          });
          throw new Error("Python runtime could not start Context work.");
        }
        throw new Error("Python runtime task could not be started.");
      } finally {
        pendingStarts.delete(requestId);
        preparingTasks.delete(requestId);
      }
      const reportedWorkspace = result?.metadata?.workspaceId;
      const matchesModelStart = result?.requestId === requestId && result.taskType === pythonTaskType &&
        result.accepted === true && (result.status === "queued" || result.status === "running") &&
        (reportedWorkspace === undefined || reportedWorkspace === workspaceId);
      if ((modelTraining && !matchesModelStart) ||
          (result && result.requestId !== requestId && isModelTrainingId(result.requestId))) {
        clearUnacceptedTraining();
        throw new Error(trainingStartIdentityError);
      }
      if ((modelDownload && !matchesModelStart) || acceptedModelDownloads.has(result.requestId)) {
        throw new Error(downloadIdentityError);
      }
      const preflight = trackedTasks.get(requestId);
      rememberTask({
        requestId: result.requestId,
        workspaceId,
        taskType,
        status: result.status ?? "queued",
        concurrencyClass:
          request.concurrencyClass ?? (modelDownload ? "io" : "unknown"),
        metadata: result.metadata,
        progress: preflight?.progress,
        queuedAt: preflight?.queuedAt ?? new Date().toISOString(),
      });
      if (modelDownload) acceptedModelDownloads.set(requestId, { workspaceId,
        ...(sourceSelection?.manifest ? {sourceManifest: sourceSelection.manifest} : {}) });
      return result;
    },
    async getTaskStatus(requestId: string): Promise<RuntimeTaskStatusRecord> {
      if (isApprovedSourceId(requestId)) throw new Error("Use the captured original model source handle to read its status.");
      const preparing = trackedTasks.get(requestId);
      if (preparingTasks.has(requestId) && preparing) return preparing;
      const downloadOwner = acceptedModelDownloads.get(requestId);
      const status = await runtimePort.readTaskStatus(requestId);
      const reportedDownload = status.taskType === genericToPythonTaskTypeMap[TaskType.MODEL_DOWNLOAD];
      const reportedOwner = acceptedModelDownloads.get(status.requestId);
      const involvesDownload = Boolean(downloadOwner || reportedOwner || reportedDownload);
      if (involvesDownload && status.requestId !== requestId) throw new Error(downloadIdentityError);
      if (status.status === "unknown" && !status.taskType) {
        return {
          recordType: "not-found",
          requestId: status.requestId,
          status: "unknown",
          concurrencyClass: "unknown",
          error: {
            code: "python_runtime_task_not_found",
            message: "Python runtime task was not found.",
            details: { reason: "runtime-returned-unknown-without-task-type" },
            retryable: false,
          },
          metadata: status.metadata,
          updatedAt: status.updatedAt,
        };
      }
      const reportedWorkspace = status.metadata?.workspaceId;
      if (involvesDownload) {
        // Worker metadata can confirm a workspace, but cannot assign one.
        if (!downloadOwner || !reportedDownload || reportedOwner !== downloadOwner ||
            (reportedWorkspace !== undefined && reportedWorkspace !== downloadOwner.workspaceId)) {
          throw new Error(downloadIdentityError);
        }
      }
      const taskType = toGenericTaskType(status.taskType);
      let data = reportedDownload ? undefined : status.data;
      if (
        taskType === TaskType.MODEL_DOWNLOAD &&
        status.status === "succeeded"
      ) {
        const completion = await runtimePort.resolveModelDownloadTaskResult(
          status.data,
          downloadOwner?.sourceManifest,
        );
        if (acceptedModelDownloads.get(requestId) !== downloadOwner) {
          throw new Error(downloadIdentityError);
        }
        completedDownloads.set(requestId, completion);
        data = {
          provider: completion.provider,
          modelId: completion.modelId,
          downloaded: completion.downloaded,
          fromCache: completion.fromCache,
        };
      }
      const previous = trackedTasks.get(status.requestId);
      return rememberTask({
        requestId: status.requestId,
        workspaceId: reportedDownload ? downloadOwner?.workspaceId :
          isWorkspaceId(reportedWorkspace) ? reportedWorkspace : previous?.workspaceId,
        taskType,
        status: status.status,
        concurrencyClass:
          previous?.concurrencyClass ??
          (taskType === TaskType.MODEL_DOWNLOAD ? "io" : "unknown"),
        progress: mapProgress(status.progress, taskType),
        data,
        error:
          taskType === TaskType.MODEL_DOWNLOAD && status.error
            ? {
                code:
                  sanitizePublicText(status.error.code, 80) ??
                  "model_download_failed",
                message:
                  sanitizePublicText(status.error.message) ??
                  "Model download failed.",
                retryable: status.error.retryable === true,
              }
            : status.error,
        metadata: status.metadata,
        queuedAt: previous?.queuedAt,
        startedAt: status.startedAt,
        updatedAt: status.updatedAt,
        completedAt: status.completedAt,
      });
    },
    async cancelTask(requestId: string): Promise<CancelRuntimeTaskResult> {
      if (isApprovedSourceId(requestId)) throw new Error("Use the captured original model source handle to request cancellation.");
      const downloadOwner = acceptedModelDownloads.get(requestId);
      const wasDownload = isModelDownloadId(requestId);
      if (wasDownload && !downloadOwner) throw new Error(downloadCancellationIdentityError);
      const result = await runtimePort.cancelTask(requestId);
      const previous = trackedTasks.get(requestId);
      if ((wasDownload || isModelDownloadId(requestId) || isModelDownloadId(result.requestId)) && (
        !downloadOwner || acceptedModelDownloads.get(requestId) !== downloadOwner ||
        result.requestId !== requestId || previous?.taskType !== TaskType.MODEL_DOWNLOAD ||
        previous.workspaceId !== downloadOwner.workspaceId
      )) {
        throw new Error(downloadCancellationIdentityError);
      }
      if (previous) {
        rememberTask({
          ...previous,
          status: toRuntimeTaskStatus(result.status),
          updatedAt: new Date().toISOString(),
          ...(result.status === "cancelled"
            ? { completedAt: new Date().toISOString() }
            : {}),
        });
      }
      return {
        requestId: result.requestId,
        cancelled: result.cancelled,
        status: toRuntimeTaskStatus(result.status),
        message: result.message,
      };
    },
    async listTasks(
      request: RuntimeTaskListRequest,
    ): Promise<RuntimeTaskListResult> {
      if (!isWorkspaceId(request.workspaceId))
        return {
          tasks: [],
          warnings: [
            {
              code: "python_runtime_task_workspace_required",
              message:
                "Workspace id is required to list python runtime task outputs.",
            },
          ],
        };
      const supported = new Set([
        TaskType.DATASET_PREPARATION,
        TaskType.DATASET_REVIEW,
        TaskType.CONTEXT_GENERATION,
        TaskType.CONTEXT_RETRIEVAL,
        TaskType.MODEL_DOWNLOAD,
        TaskType.MODEL_TRAINING,
        TaskType.MODEL_VALIDATION,
      ]);
      const requestedTypes = request.taskTypes ?? [...supported];
      const unsupportedTaskTypes = requestedTypes.filter(
        (taskType) => !supported.has(taskType),
      );
      const refreshes = [...trackedTasks.values()]
        .filter(
          (task) =>
            !isApprovedSourceId(task.requestId) &&
            task.workspaceId === request.workspaceId &&
            requestedTypes.includes(task.taskType) &&
            (task.status === "queued" ||
              task.status === "running" ||
              task.status === "unknown"),
        )
        .map((task) =>
          adapter.getTaskStatus(task.requestId).catch(() => undefined),
        );
      await Promise.all(refreshes);
      const tasks = [...trackedTasks.values()]
        .filter((task) => !isApprovedSourceId(task.requestId))
        .filter((task) => task.workspaceId === request.workspaceId)
        .filter((task) => requestedTypes.includes(task.taskType))
        .filter(
          (task) => !request.statuses || request.statuses.includes(task.status),
        )
        .filter(
          (task) =>
            request.includeCompleted === true ||
            task.status === "queued" ||
            task.status === "running" ||
            task.status === "unknown",
        )
        .reverse()
        .slice(0, Math.min(Math.max(request.limit ?? 50, 1), 100));
      return {
        tasks,
        ...(unsupportedTaskTypes.length > 0
          ? {
              unsupportedTaskTypes,
              warnings: [
                {
                  code: "python_runtime_task_listing_unsupported",
                  message:
                    "Some requested task families are not provided by the Python runtime task registry.",
                  taskTypes: unsupportedTaskTypes,
                },
              ],
            }
          : {}),
      };
    },
    async readCompletedModelDownload(
      requestId: string,
    ): Promise<CompletedModelDownload | undefined> {
      // Source completion belongs only to its captured handle, never a shared ID.
      const source = acceptedModelDownloads.get(requestId);
      if (source?.sourcePreparing || source?.source) return undefined;
      const existing = completedDownloads.get(requestId);
      if (existing) return existing;
      const record = await adapter.getTaskStatus(requestId);
      if (
        "recordType" in record ||
        record.taskType !== TaskType.MODEL_DOWNLOAD ||
        record.status !== "succeeded"
      )
        return undefined;
      return completedDownloads.get(requestId);
    },
  };
  return adapter;
}
