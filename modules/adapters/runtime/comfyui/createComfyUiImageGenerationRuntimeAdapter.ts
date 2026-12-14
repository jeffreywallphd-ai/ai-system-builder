import { randomUUID } from "node:crypto";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {observeOriginalComfyUiReturn as observeOriginalReturn, originalComfyUiMethod as originalMethod} from "./originalComfyUiReturn";

import type { ImageGenerationRequest } from "../../../contracts/image-generation";
import { isWorkspaceId } from "../../../contracts/workspace";
import {
  TaskType,
  type RuntimeTaskListRequest,
  type RuntimeTaskListResult,
  type RuntimeTaskRecord,
  type RuntimeTaskStatus,
  type StartRuntimeTaskRequest,
  type StartRuntimeTaskResult,
} from "../../../contracts/runtime";
import type { RuntimeTaskRegistryPort, RuntimeImageTaskAdmission, PreparedRuntimeImageTask } from "../../../application/ports/runtime/runtime-task-registry.port";
import type {InstalledImageTaskPreparationPort} from "../../../application/ports/image/approved-image-generation.port";
import type { ComfyUiHttpClient } from "./createComfyUiHttpClient";
import {
  mapImageGenerationRequestToComfyUiPrompt,
  resolveBoundedComfyUiImageRequest,
  type ComfyUiImageGenerationWorkflowMapperOptions,
} from "./comfyUiImageGenerationWorkflowMapper";

interface Deps {
  client: Pick<
    ComfyUiHttpClient,
    "submitPrompt" | "getQueue" | "getHistory"
  > & {
    cancelPrompt?: ComfyUiHttpClient["cancelPrompt"];
  };
  supervisor: {
    start: () => Promise<void>;
    startWithoutInstalling?: (admission: RuntimeImageTaskAdmission) => Promise<void>;
    getRecentRuntimeOutput?: () => string[];
    getRuntimeDeviceMode?: () => string;
  };
  prepareLatentReferenceImage?: (request: {
    artifactId: string;
    imageRequest: ImageGenerationRequest;
    workspaceId: string;
  }) => Promise<{ imageName: string; cleanup?: () => Promise<void> }>;
  prepareFaceReferenceImage?: (request: {
    artifactId: string;
    imageRequest: ImageGenerationRequest;
    workspaceId: string;
  }) => Promise<{ imageName: string; cleanup?: () => Promise<void> }>;
  mapperOptions: ComfyUiImageGenerationWorkflowMapperOptions;
  now?: () => string;
  maximumActiveTasks?: number;
  maximumRetainedTasks?: number;
  maximumTaskDurationMs?: number;
}

const GENERIC_NO_OUTPUT_MESSAGE =
  "ComfyUI history entry did not contain image outputs.";

function toRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : undefined;
}

function resolveComfyUiFailure(
  historyRecord: Record<string, unknown>,
  runtimeOutput: string[],
): { message: string; details?: Record<string, unknown> } {
  const status = toRecord(historyRecord.status);
  const statusStr =
    typeof status?.status_str === "string" ? status.status_str : undefined;
  const messages = Array.isArray(status?.messages) ? status?.messages : [];
  const normalizedMessages = messages
    .map((entry) => {
      if (!Array.isArray(entry) || entry.length < 2) return undefined;
      return toRecord(entry[1]);
    })
    .filter((entry): entry is Record<string, unknown> => Boolean(entry));

  const firstError = normalizedMessages.find(
    (entry) =>
      typeof entry.exception_message === "string" ||
      typeof entry.error === "string",
  );
  const exceptionMessage =
    typeof firstError?.exception_message === "string"
      ? firstError.exception_message
      : typeof firstError?.error === "string"
        ? firstError.error
        : undefined;
  const nodeType =
    typeof firstError?.node_type === "string"
      ? firstError.node_type
      : undefined;
  const statusMessage = normalizedMessages
    .map((entry) =>
      typeof entry.message === "string" ? entry.message : undefined,
    )
    .find(Boolean);
  const runtimeSnippet = runtimeOutput.find((line) =>
    /exception during processing|notimplementederror|error/i.test(line),
  );

  const evidence = [
    statusStr,
    exceptionMessage,
    statusMessage,
    runtimeSnippet,
  ].filter((value): value is string => Boolean(value));
  const evidenceJoined = evidence.join(" ").toLowerCase();
  const isDirectMlFailure =
    evidenceJoined.includes("cannot access storage of opaquetensorimpl") ||
    evidenceJoined.includes("privateuseone") ||
    evidenceJoined.includes("torch-directml") ||
    evidenceJoined.includes("directml");

  if (
    isDirectMlFailure &&
    evidenceJoined.includes("cannot access storage of opaquetensorimpl")
  ) {
    return {
      message:
        "ComfyUI failed during DirectML execution: Cannot access storage of OpaqueTensorImpl. This is a PyTorch/DirectML runtime failure, not a checkpoint-resolution failure. Try CPU mode or a smaller SD 1.5 checkpoint.",
      details: { failedNodeType: nodeType },
    };
  }

  if (!exceptionMessage && !statusMessage && !statusStr && !runtimeSnippet) {
    return { message: GENERIC_NO_OUTPUT_MESSAGE };
  }

  return {
    message:
      "ComfyUI image generation failed. Review the host runtime diagnostics and retry.",
    details: { failedNodeType: nodeType },
  };
}

export function createComfyUiImageGenerationRuntimeAdapter(
  deps: Deps,
): RuntimeTaskRegistryPort & { readonly installedImageTaskPreparation?: InstalledImageTaskPreparationPort; closeAdmission(): void; settleAfterRuntimeStop(): Promise<void> } {
  type PreparedReference = { imageName: string; cleanup?: () => Promise<void> };
  type OriginalOwner = {
    readonly requestId: string;
    readonly allowed: () => Promise<void>;
    readonly current: () => void;
    readonly sourceCurrent: () => void;
    readonly startSupervisor: () => Promise<void>;
    readonly references: WeakMap<object, PreparedReference>;
    pending: number; attempted: boolean; startClosed: boolean; nativeDone: boolean;
    submissionAttempted: boolean; confirmed: boolean; unused: boolean; faulted: boolean;
  };
  type TrackedRequest = {
    promptId: string;
    submittedAt: string;
    deadline: number;
    workspaceId: string;
    preparedReferences: readonly PreparedReference[];
    original?: OriginalOwner;
  };
  const byRequest = new Map<string, TrackedRequest>();
  const startingIds = new Set<string>();
  const starts = new Set<Promise<StartRuntimeTaskResult>>();
  const originalOwners = new Map<string, OriginalOwner>();
  const orphaned = new Map<string, { preparedReferences: readonly PreparedReference[]; safe: boolean; original?: OriginalOwner }>();
  const unavailable = () => new Error("Original image runtime ownership is unavailable.");
  const publishOriginal = (owner: OriginalOwner | undefined) => {
    if (owner && !owner.confirmed && !owner.faulted && owner.startClosed && owner.pending === 0 && owner.nativeDone &&
        originalOwners.get(owner.requestId) === owner) {
      owner.confirmed = true; originalOwners.delete(owner.requestId);
    }
  };
  const completeOriginal = (owner: OriginalOwner | undefined) => {
    if (owner) {
      try {owner.sourceCurrent(); owner.nativeDone = true; publishOriginal(owner);}
      catch {owner.faulted = true;}
    }
  };
  for (const value of [deps.maximumActiveTasks, deps.maximumRetainedTasks, deps.maximumTaskDurationMs]) {
    if (value !== undefined && (!Number.isSafeInteger(value) || value <= 0)) throw new Error("Image runtime bounds are invalid.");
  }
  const maximumTaskDurationMs = Math.min(6 * 60 * 60 * 1000, Math.max(1000, deps.maximumTaskDurationMs ?? 30 * 60 * 1000));
  const finalResults = new Map<string, RuntimeTaskRecord>();
  const now = deps.now ?? (() => new Date().toISOString());
  const maximumActiveTasks = Math.min(
    Math.max(deps.maximumActiveTasks ?? 8, 1),
    32,
  );
  const maximumRetainedTasks = Math.min(
    Math.max(deps.maximumRetainedTasks ?? 256, 1),
    1_024,
  );
  const rememberFinal = (requestId: string, record: RuntimeTaskRecord) => {
    finalResults.delete(requestId);
    finalResults.set(requestId, record);
    while (finalResults.size > maximumRetainedTasks) {
      const oldestRequestId = finalResults.keys().next().value;
      if (typeof oldestRequestId !== "string") break;
      finalResults.delete(oldestRequestId);
    }
  };

  const unknown = (requestId: string): RuntimeTaskRecord => ({
    requestId,
    taskType: TaskType.IMAGE_GENERATION,
    status: "unknown",
    concurrencyClass: "gpu-exclusive",
    error: {
      code: "comfyui_task_not_found",
      message:
        "ComfyUI image generation task was not found in the current-process registry.",
      details: { reason: "request-id-not-tracked" },
      retryable: false,
    },
    metadata: { engine: "comfyui", reason: "request-id-not-tracked" },
    updatedAt: now(),
  });

  const matchesListRequest = (
    record: RuntimeTaskRecord,
    request: RuntimeTaskListRequest,
  ): boolean => {
    if (!isWorkspaceId(request.workspaceId)) return false;
    if (record.workspaceId !== request.workspaceId) return false;
    if (
      request.taskTypes &&
      request.taskTypes.length > 0 &&
      !request.taskTypes.includes(record.taskType)
    )
      return false;
    if (
      request.statuses &&
      request.statuses.length > 0 &&
      !request.statuses.includes(record.status)
    )
      return false;
    if (
      !request.includeCompleted &&
      (record.status === "succeeded" ||
        record.status === "failed" ||
        record.status === "cancelled")
    )
      return false;
    return true;
  };

  const taskRecordFromTracked = (
    requestId: string,
    tracked: TrackedRequest,
  ): RuntimeTaskRecord => ({
    requestId,
    workspaceId: tracked.workspaceId as never,
    taskType: TaskType.IMAGE_GENERATION,
    status: "queued",
    concurrencyClass: "gpu-exclusive",
    progress: {
      message: "Accepted by the ComfyUI runtime task registry.",
    },
    startedAt: tracked.submittedAt,
    updatedAt: tracked.submittedAt,
    metadata: {
      workspaceId: tracked.workspaceId,
      engine: "comfyui",
    },
  });

  const failedRuntimeReadRecord = (
    requestId: string,
    tracked: TrackedRequest,
    error: unknown,
  ): RuntimeTaskRecord => {
    const runtimeOutput = deps.supervisor.getRecentRuntimeOutput?.() ?? [];
    const nativeCrash = runtimeOutput.some((line) =>
      /windows fatal exception|0xc0000374|heap/i.test(line),
    );
    const message = nativeCrash
      ? "ComfyUI crashed while generating the image. The server runtime likely needs a supported Python/Torch environment; check the ComfyUI runtime logs and retry after repair."
      : "ComfyUI stopped responding while image generation was running. Check the server runtime logs and retry.";
    return {
      requestId,
      workspaceId: tracked.workspaceId as never,
      taskType: TaskType.IMAGE_GENERATION,
      status: "failed",
      concurrencyClass: "gpu-exclusive",
      error: {
        code: nativeCrash
          ? "comfyui_runtime_crashed"
          : "comfyui_status_read_failed",
        message,
        details: {
          runtimeDeviceMode: deps.supervisor.getRuntimeDeviceMode?.(),
          diagnosticClass: nativeCrash
            ? "native-runtime-crash"
            : "runtime-status-unavailable",
        },
        retryable: true,
      },
      startedAt: tracked.submittedAt,
      completedAt: now(),
      updatedAt: now(),
      metadata: {
        workspaceId: tracked.workspaceId,
        engine: "comfyui",
        runtimeDeviceMode: deps.supervisor.getRuntimeDeviceMode?.(),
      },
    };
  };

  const cleaned = new WeakSet<PreparedReference>();
  const cleaning = new WeakMap<PreparedReference, Promise<void>>();
  const captureReference = (raw: PreparedReference, owner?: OriginalOwner): PreparedReference => {
    if (!owner) return raw; // Default cleanup behavior stays unchanged.
    try {
      if (!raw || types.isProxy(raw)) throw unavailable();
      const prior = owner.references.get(raw); if (prior) return prior;
      const data = readStrictPassiveRecord(raw, ["imageName", "cleanup"]);
      const imageName = data.imageName, cleanup = data.cleanup;
      if (typeof imageName !== "string" || !imageName || imageName.length > 512 ||
          cleanup !== undefined && (typeof cleanup !== "function" || types.isProxy(cleanup))) throw unavailable();
      const original = () => {
        try {
          const latest = readStrictPassiveRecord(raw, ["imageName", "cleanup"]);
          if (Object.keys(latest).length !== Object.keys(data).length || latest.imageName !== imageName || latest.cleanup !== cleanup) throw unavailable();
        } catch {owner.faulted = true; throw unavailable();}
      };
      const reference: PreparedReference = Object.freeze({imageName, async cleanup() {
        original();
        if (cleanup) {
          const result = observeOriginalReturn(Reflect.apply(cleanup as Function, raw, []));
          if (!result) {owner.faulted = true; throw unavailable();}
          const completion = await result;
          if (!completion.ok) throw unavailable(); // A failed original cleanup may be retried.
          if (completion.value !== undefined) {owner.faulted = true; throw unavailable();}
        }
        original();
      }});
      owner.references.set(raw, reference); return reference;
    } catch {owner.faulted = true; throw unavailable();}
  };
  const cleanupPreparedReferences = async (tracked: Pick<TrackedRequest, "preparedReferences">) => {
    await Promise.all(tracked.preparedReferences.map(async (reference) => {
      if (cleaned.has(reference)) return;
      const existing = cleaning.get(reference); if (existing) return existing;
      const operation = (async () => { await reference.cleanup?.(); cleaned.add(reference); })();
      cleaning.set(reference, operation);
      try { await operation; } finally { cleaning.delete(reference); }
    }));
  };
  let fenced = false;
  let runtimeStopped = false;
  let cleanupTimer: ReturnType<typeof setTimeout> | undefined;
  const retrySafeCleanup = async () => {
    for (const [id, item] of orphaned) {
      if (!item.safe && !runtimeStopped) continue;
      try { await cleanupPreparedReferences(item); orphaned.delete(id); completeOriginal(item.original); } catch { /* Retain ownership for retry. */ }
    }
    if ([...orphaned.values()].some((item) => item.safe)) {
      cleanupTimer = setTimeout(() => void retrySafeCleanup(), 15_000); cleanupTimer.unref?.();
    }
  };
  const startRuntimeTask = async (request: StartRuntimeTaskRequest, original?: OriginalOwner): Promise<StartRuntimeTaskResult> => {
      if (fenced) throw new Error("Image runtime task admission is closed.");
      if (request.taskType !== TaskType.IMAGE_GENERATION) {
        throw new Error(
          `ComfyUI runtime adapter only supports ${TaskType.IMAGE_GENERATION} tasks.`,
        );
      }
      if (!isWorkspaceId(request.workspaceId)) {
        throw new Error(
          "Workspace id is required for image generation runtime tasks.",
        );
      }
      const requestId = request.requestId ?? randomUUID();
      if (originalOwners.has(requestId) && originalOwners.get(requestId) !== original ||
          original && originalOwners.get(requestId) !== original) throw unavailable();
      if (!requestId.trim() || requestId.length > 512 || byRequest.has(requestId) || finalResults.has(requestId) || startingIds.has(requestId) || orphaned.has(requestId)) throw new Error("Image generation task identity is unavailable.");
      const activeIds = new Set([...byRequest.keys(), ...startingIds, ...orphaned.keys(), ...originalOwners.keys()]);
      if (original) activeIds.delete(requestId);
      const activeCount = originalOwners.size ? activeIds.size : byRequest.size + startingIds.size + orphaned.size;
      if (activeCount >= maximumActiveTasks) {
        throw new Error(
          "ComfyUI image generation queue is at its active-task capacity.",
        );
      }
      const imageRequest = resolveBoundedComfyUiImageRequest(request.payload as ImageGenerationRequest, deps.mapperOptions);
      startingIds.add(requestId);
      try {
      if (original) {await original.allowed(); original.current();}
      if (original) await original.startSupervisor(); else await deps.supervisor.start();
      if (fenced) throw new Error("Image runtime task admission is closed.");
      const preparedReferences: PreparedReference[] = [];
      let submissionAttempted = false;
      let submitted: Awaited<ReturnType<ComfyUiHttpClient["submitPrompt"]>>;
      try {
        if (original) {await original.allowed(); original.current();}
        const rawLatentReference =
          imageRequest.latentSource?.kind === "artifact"
            ? await deps.prepareLatentReferenceImage?.({
                artifactId: imageRequest.latentSource.artifactId,
                imageRequest,
                workspaceId: request.workspaceId,
              })
            : undefined;
        const latentReference = rawLatentReference && captureReference(rawLatentReference, original);
        if (
          imageRequest.latentSource?.kind === "artifact" &&
          !latentReference?.imageName
        ) {
          throw new Error(
            "Image generation latent artifact reference could not be prepared for ComfyUI.",
          );
        }
        if (latentReference) preparedReferences.push(latentReference);

        const faceReferenceImageNames: string[] = [];
        if (imageRequest.faceId?.enabled) {
          for (const reference of (imageRequest.faceId.references ?? []).slice(
            0,
            3,
          )) {
            const artifactId = reference.artifactId.trim();
            if (!artifactId) continue;
            if (original) {await original.allowed(); original.current();}
            const rawPrepared = await (
              deps.prepareFaceReferenceImage ?? deps.prepareLatentReferenceImage
            )?.({
              artifactId,
              imageRequest,
              workspaceId: request.workspaceId,
            });
            const prepared = rawPrepared && captureReference(rawPrepared, original);
            if (prepared) {
              preparedReferences.push(prepared);
              faceReferenceImageNames.push(prepared.imageName);
            }
          }
        }
        if (
          imageRequest.faceId?.enabled &&
          (imageRequest.faceId.references ?? []).length > 0 &&
          faceReferenceImageNames.length === 0
        ) {
          throw new Error(
            "Image generation face reference artifact could not be prepared for ComfyUI.",
          );
        }
        const payload = mapImageGenerationRequestToComfyUiPrompt(imageRequest, {
          ...deps.mapperOptions,
          latentReferenceImageName: latentReference?.imageName,
          faceReferenceImageNames,
        });
        if (fenced) throw new Error("Image runtime task admission is closed.");
        if (original) {await original.allowed(); original.current(); original.submissionAttempted = true;}
        submissionAttempted = true;
        submitted = await deps.client.submitPrompt(payload);
      } catch (error) {
        // A lost submission reply can follow acceptance. Retain inputs until
        // confirmed worker stop instead of deleting files a worker may consume.
        orphaned.set(requestId, { preparedReferences, safe: !submissionAttempted, original });
        await retrySafeCleanup();
        throw error;
      }
      const submittedAt = now();
      byRequest.set(requestId, {
        promptId: submitted.prompt_id,
        submittedAt,
        deadline: Date.parse(submittedAt) + maximumTaskDurationMs,
        workspaceId: request.workspaceId,
        preparedReferences,
        original,
      });
      if (runtimeStopped) {
        const tracked = byRequest.get(requestId)!;
        await cleanupPreparedReferences(tracked);
        byRequest.delete(requestId);
        completeOriginal(original);
        rememberFinal(requestId, { ...taskRecordFromTracked(requestId, tracked), status: "failed", error: { code: "host_stopped", message: "The image runtime stopped before generation completed." } });
        throw new Error("The image runtime stopped before task acceptance completed.");
      }
      return {
        requestId,
        status: submitted.number === undefined ? "running" : "queued",
        metadata: {
          workspaceId: request.workspaceId,
          engine: "comfyui",
          submittedAt,
          runtimeDeviceMode: deps.supervisor.getRuntimeDeviceMode?.(),
        },
      } as StartRuntimeTaskResult;
      } finally {
        startingIds.delete(requestId);
        if (original && !original.submissionAttempted && !orphaned.has(requestId) && !byRequest.has(requestId)) completeOriginal(original);
      }
  };
  const port: RuntimeTaskRegistryPort = {
    startTask: request => startRuntimeTask(request),

    async getTaskStatus(requestId) {
      const existing = finalResults.get(requestId);
      if (existing) return existing;
      const tracked = byRequest.get(requestId);
      if (!tracked) return unknown(requestId);

      let queue: Awaited<ReturnType<ComfyUiHttpClient["getQueue"]>>;
      let history: Awaited<ReturnType<ComfyUiHttpClient["getHistory"]>>;
      try {
        [queue, history] = await Promise.all([
          deps.client.getQueue(),
          deps.client.getHistory(),
        ]);
      } catch {
        // Network failure and old runtime log text do not prove worker exit.
        // Keep ownership and prepared inputs until terminal or host-stop evidence.
        throw Object.assign(new Error("Image generation status is temporarily unavailable."), { code: "unavailable" });
      }
      const historyRecord = history[tracked.promptId] as
        Record<string, unknown> | undefined;
      if (historyRecord) {
        const outputsRecord = (historyRecord.outputs ?? {}) as Record<
          string,
          { images?: Array<Record<string, unknown>> }
        >;
        const outputs = Object.values(outputsRecord).flatMap((n) =>
          (n.images ?? []).map((image) => ({
            fileName: String(image.filename ?? ""),
            subfolder: image.subfolder ? String(image.subfolder) : undefined,
            promptId: tracked.promptId,
            engine: "comfyui",
            type: "image",
          })),
        );
        const status: RuntimeTaskStatus =
          outputs.length > 0 ? "succeeded" : "failed";
        const failure =
          status === "failed"
            ? resolveComfyUiFailure(
                historyRecord,
                deps.supervisor.getRecentRuntimeOutput?.() ?? [],
              )
            : undefined;
        const record: RuntimeTaskRecord = {
          requestId,
          workspaceId: tracked.workspaceId as never,
          taskType: TaskType.IMAGE_GENERATION,
          status,
          concurrencyClass: "gpu-exclusive",
          data:
            status === "succeeded"
              ? {
                  outputs: outputs.map((output) => ({
                    ...output,
                    workspaceId: tracked.workspaceId,
                  })),
                }
              : undefined,
          error:
            status === "failed"
              ? {
                  code: "comfyui_failed",
                  message: failure?.message ?? GENERIC_NO_OUTPUT_MESSAGE,
                  details: failure?.details,
                }
              : undefined,
          completedAt: now(),
          updatedAt: now(),
          metadata: {
            workspaceId: tracked.workspaceId,
            engine: "comfyui",
            runtimeDeviceMode: deps.supervisor.getRuntimeDeviceMode?.(),
            ...(failure?.details ?? {}),
          },
        };
        await cleanupPreparedReferences(tracked);
        byRequest.delete(requestId);
        completeOriginal(tracked.original);
        rememberFinal(requestId, record);
        return record;
      }

      if (Date.parse(now()) >= tracked.deadline) {
        const cancellation = await port.cancelTask(requestId);
        if (cancellation.cancelled) {
          const record: RuntimeTaskRecord = { ...finalResults.get(requestId)!, status: "failed", error: { code: "comfyui_task_timeout", message: "Image generation exceeded the host execution deadline." } };
          rememberFinal(requestId, record); return record;
        }
        return { ...taskRecordFromTracked(requestId, tracked), status: "unknown", error: { code: "comfyui_timeout_pending", message: "Image generation exceeded its deadline; runtime cancellation remains pending." } };
      }
      const pending = queue.queue_pending.some(
        (entry) =>
          Array.isArray(entry) && String(entry[1] ?? "") === tracked.promptId,
      );
      const running = queue.queue_running.some(
        (entry) =>
          Array.isArray(entry) && String(entry[1] ?? "") === tracked.promptId,
      );
      if (pending || running) {
        return {
          requestId,
          workspaceId: tracked.workspaceId as never,
          taskType: TaskType.IMAGE_GENERATION,
          status: pending ? "queued" : "running",
          concurrencyClass: "gpu-exclusive",
          progress: {
            message: pending ? "Queued in ComfyUI." : "Running in ComfyUI.",
          },
          startedAt: tracked.submittedAt,
          updatedAt: now(),
          metadata: {
            workspaceId: tracked.workspaceId,
            engine: "comfyui",
          },
        };
      }
      return {
        requestId,
        workspaceId: tracked.workspaceId as never,
        taskType: TaskType.IMAGE_GENERATION,
        status: "unknown",
        concurrencyClass: "gpu-exclusive",
        error: {
          code: "comfyui_task_missing",
          message: "ComfyUI prompt was not found in queue or history.",
        },
        startedAt: tracked.submittedAt,
        updatedAt: now(),
        metadata: {
          workspaceId: tracked.workspaceId,
          engine: "comfyui",
        },
      };
    },

    async cancelTask(requestId) {
      const tracked = byRequest.get(requestId);
      if (!tracked && !finalResults.has(requestId)) {
        return {
          requestId,
          cancelled: false,
          status: "unknown",
          message: "Runtime task was not found in this task registry delegate.",
        };
      }
      if (!tracked || !deps.client.cancelPrompt) {
        return {
          requestId,
          cancelled: false,
          status: finalResults.get(requestId)?.status ?? "running",
          message: "Runtime task is no longer cancellable.",
        };
      }
      const cancellation = await deps.client.cancelPrompt(tracked.promptId);
      if (!cancellation.cancelled) return { requestId, cancelled: false, status: "running", message: "Image generation cancellation is pending." };
      await cleanupPreparedReferences(tracked);
      byRequest.delete(requestId);
      completeOriginal(tracked.original);
      const record: RuntimeTaskRecord = {
        requestId,
        workspaceId: tracked.workspaceId as never,
        taskType: TaskType.IMAGE_GENERATION,
        status: "cancelled",
        concurrencyClass: "gpu-exclusive",
        completedAt: now(),
        updatedAt: now(),
        metadata: { workspaceId: tracked.workspaceId, engine: "comfyui" },
      };
      rememberFinal(requestId, record);
      return {
        requestId,
        cancelled: true,
        status: "cancelled",
        message: "Cancelled ComfyUI image generation task.",
      };
    },
    async listTasks(
      request: RuntimeTaskListRequest,
    ): Promise<RuntimeTaskListResult> {
      const records = new Map<string, RuntimeTaskRecord>();
      for (const [requestId, tracked] of byRequest.entries()) {
        records.set(
          requestId,
          finalResults.get(requestId) ??
            taskRecordFromTracked(requestId, tracked),
        );
      }
      for (const [requestId, record] of finalResults.entries()) {
        records.set(requestId, record);
      }
      const tasks = [...records.values()].filter((record) =>
        matchesListRequest(record, request),
      );
      return {
        tasks:
          typeof request.limit === "number"
            ? tasks.slice(0, Math.max(0, request.limit))
            : tasks,
      };
    },
  };
  const serial = new Map<string, Promise<unknown>>();
  const reads = new Map<string, Promise<Awaited<ReturnType<RuntimeTaskRegistryPort["getTaskStatus"]>>>>();
  const cancellations = new Map<string, Promise<Awaited<ReturnType<RuntimeTaskRegistryPort["cancelTask"]>>>>();
  const serialize = async <T>(requestId: string, work: () => Promise<T>): Promise<T> => {
    const previous = serial.get(requestId) ?? Promise.resolve();
    const operation = previous.catch(() => undefined).then(work); serial.set(requestId, operation);
    try { return await operation; } finally { if (serial.get(requestId) === operation) serial.delete(requestId); }
  };
  const withOriginalFrame = async <T>(requestId: string, work: () => Promise<T>): Promise<T> => {
    const original = originalOwners.get(requestId);
    if (original) original.pending++;
    try {
      if (original) {try {original.sourceCurrent();} catch {original.faulted = true; throw unavailable();}}
      return await work();
    }
    finally {if (original) {original.pending--; publishOriginal(original);}}
  };
  let installedStart: Function | undefined;
  try {installedStart = originalMethod(deps.supervisor, "startWithoutInstalling");} catch { /* Ordinary mode is independent. */ }
  const prepareImageTask = async (raw: StartRuntimeTaskRequest, admission: RuntimeImageTaskAdmission, installedOnly = false): Promise<PreparedRuntimeImageTask | undefined> => {
      if (fenced || types.isProxy(raw) || types.isProxy(admission)) throw unavailable();
      const value = readStrictPassiveRecord(raw, ["requestId", "workspaceId", "taskType", "payload", "metadata", "concurrencyClass"]);
      const requestId = value.requestId, workspaceId = value.workspaceId;
      if (value.taskType !== TaskType.IMAGE_GENERATION || typeof requestId !== "string" ||
          !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(requestId) || !isWorkspaceId(workspaceId)) throw unavailable();
      const metadata = value.metadata === undefined ? undefined : readStrictPassiveRecord(value.metadata, ["workspaceId", "organizationId"]);
      if (metadata?.workspaceId !== undefined && metadata.workspaceId !== workspaceId ||
          metadata?.organizationId !== undefined && (typeof metadata.organizationId !== "string" || !metadata.organizationId || metadata.organizationId.length > 200)) throw unavailable();
      const options = deps.mapperOptions;
      const defaultKeys = ["defaultCheckpoint", "defaultWidth", "defaultHeight", "defaultSteps", "defaultSampler", "defaultScheduler", "latentReferenceImageName", "faceReferenceImageNames"];
      const defaults = readStrictPassiveRecord(options, defaultKeys);
      // Effective defaults and all protected request data are detached before
      // any policy wait. Per-reference mapper inputs are generated internally.
      const payload = resolveBoundedComfyUiImageRequest(value.payload as ImageGenerationRequest, defaults);
      let request: StartRuntimeTaskRequest | undefined = Object.freeze({requestId, workspaceId, taskType: TaskType.IMAGE_GENERATION,
        payload, ...(metadata ? {metadata: Object.freeze({...metadata})} : {})});
      const controls = readStrictPassiveRecord(admission, ["assertCurrent", "assertAllowed"]);
      if (Object.keys(controls).length !== 2 || Object.values(controls).some(fn => typeof fn !== "function" || types.isProxy(fn))) throw unavailable();
      const client = deps.client, supervisor = deps.supervisor, latent = deps.prepareLatentReferenceImage, face = deps.prepareFaceReferenceImage;
      if (installedOnly && (!installedStart || originalMethod(supervisor, "startWithoutInstalling") !== installedStart)) return;
      const bindings = [[client, "submitPrompt"], [client, "getQueue"], [client, "getHistory"], [client, "cancelPrompt"],
        [supervisor, installedOnly ? "startWithoutInstalling" : "start"], [supervisor, "getRecentRuntimeOutput"], [supervisor, "getRuntimeDeviceMode"]] as const;
      const methods = bindings.map(([owner, key]) => originalMethod(owner, key));
      if (!methods[0] || !methods[1] || !methods[2] || !methods[4]) throw unavailable();
      const sourceCurrent = () => {
        if (deps.client !== client || deps.supervisor !== supervisor || deps.mapperOptions !== options ||
            deps.prepareLatentReferenceImage !== latent || deps.prepareFaceReferenceImage !== face ||
            !bindings.every(([owner, key], index) => originalMethod(owner, key) === methods[index])) throw unavailable();
        const latest = readStrictPassiveRecord(options, defaultKeys);
        if (Object.keys(latest).length !== Object.keys(defaults).length || Object.keys(defaults).some(key => latest[key] !== defaults[key])) throw unavailable();
      };
      const current = () => {
        sourceCurrent();
        const latest = readStrictPassiveRecord(admission, ["assertCurrent", "assertAllowed"]);
        if (latest.assertCurrent !== controls.assertCurrent || latest.assertAllowed !== controls.assertAllowed) throw unavailable();
        const result: unknown = Reflect.apply(controls.assertCurrent as Function, admission, []);
        if (result !== undefined) observeOriginalReturn(result);
        if (result !== undefined) throw unavailable(); sourceCurrent();
        const after = readStrictPassiveRecord(admission, ["assertCurrent", "assertAllowed"]);
        if (after.assertCurrent !== controls.assertCurrent || after.assertAllowed !== controls.assertAllowed) throw unavailable();
      };
      const allowed = async () => {
        current();
        const result: unknown = Reflect.apply(controls.assertAllowed as Function, admission, []);
        const observed = observeOriginalReturn(result); if (!observed) throw unavailable();
        const completion = await observed;
        if (!completion.ok || completion.value !== undefined) throw unavailable(); current();
      };
      const activeIds = new Set([...byRequest.keys(), ...startingIds, ...orphaned.keys(), ...originalOwners.keys()]);
      if (activeIds.has(requestId) || finalResults.has(requestId) || activeIds.size >= maximumActiveTasks) throw unavailable();
      const supervisorAdmission = Object.freeze({assertCurrent: current, assertAllowed: allowed});
      const owner: OriginalOwner = {requestId, allowed, current, sourceCurrent, async startSupervisor() {
        await allowed(); current();
        const observed = observeOriginalReturn(Reflect.apply(methods[4]!, supervisor, installedOnly ? [supervisorAdmission] : []));
        if (!observed) {owner.faulted = true; throw unavailable();}
        const result = await observed; current();
        if (!result.ok) throw unavailable();
        if (result.value !== undefined) {owner.faulted = true; throw unavailable();}
      }, pending: 0, attempted: false,
        startClosed: false, nativeDone: false, submissionAttempted: false, confirmed: false, unused: false, faulted: false,
        references: new WeakMap()};
      originalOwners.set(requestId, owner);
      const releaseUnused = () => {
        if (owner.unused) return true;
        if (owner.attempted || owner.pending || originalOwners.get(requestId) !== owner) return false;
        owner.unused = true; owner.startClosed = true; owner.nativeDone = true; request = undefined;
        publishOriginal(owner); return owner.confirmed;
      };
      let refresh: Promise<boolean> | undefined;
      const task: PreparedRuntimeImageTask = Object.freeze({
        async start() {
          if (owner.attempted || owner.unused || !request) throw unavailable(); owner.attempted = true; owner.pending++;
          const pinned = request; request = undefined;
          const operation = (async () => {
            let entered = false;
            try {await allowed(); current(); entered = true; return await startRuntimeTask(pinned, owner);}
            finally {
              if (!entered) owner.nativeDone = true; // Our original frame never entered runtime preparation.
              else if (!owner.submissionAttempted && !orphaned.has(requestId) && !byRequest.has(requestId) && !startingIds.has(requestId)) completeOriginal(owner);
              owner.startClosed = true;
            }
          })();
          starts.add(operation);
          try {return await operation;}
          finally {starts.delete(operation); owner.pending--; publishOriginal(owner);}
        },
        read: () => withOriginalFrame(requestId, async () => {await allowed(); current(); const result = await api.getTaskStatus(requestId); current(); return result;}),
        cancel: () => withOriginalFrame(requestId, async () => {await allowed(); current(); const result = await api.cancelTask(requestId); current(); return result;}),
        isSettled: () => owner.confirmed,
        releaseUnused,
        refreshSettlement() {
          if (owner.confirmed) return Promise.resolve(true);
          if (refresh) return refresh;
          if (!owner.attempted || !owner.startClosed || owner.pending || owner.faulted) return Promise.resolve(false);
          refresh = withOriginalFrame(requestId, async () => {
            try {sourceCurrent(); if (byRequest.has(requestId)) await api.getTaskStatus(requestId);}
            catch { /* Unknown native state or cleanup remains owned. */ }
          }).then(() => owner.confirmed, () => false).finally(() => {refresh = undefined;});
          return refresh;
        },
      });
      return task;
  };
  const installedImageTaskPreparation: InstalledImageTaskPreparationPort | undefined = installedStart ? Object.freeze({
    prepareImageTask: (request: StartRuntimeTaskRequest, admission: RuntimeImageTaskAdmission) => prepareImageTask(request, admission, true),
  }) : undefined;
  const api: RuntimeTaskRegistryPort & {readonly installedImageTaskPreparation?: InstalledImageTaskPreparationPort; closeAdmission(): void; settleAfterRuntimeStop(): Promise<void>} = { ...port,
    installedImageTaskPreparation,
    prepareImageTask: (request, admission) => prepareImageTask(request, admission),
    async startTask(request) {
      const operation = port.startTask(request); starts.add(operation);
      try { return await operation; } finally { starts.delete(operation); }
    },
    closeAdmission() { fenced = true; },
    async getTaskStatus(requestId) {
      const existing = reads.get(requestId); if (existing) return existing;
      const operation = withOriginalFrame(requestId, () => serialize(requestId, () => port.getTaskStatus(requestId))); reads.set(requestId, operation);
      try { return await operation; } finally { reads.delete(requestId); }
    },
    async cancelTask(requestId) {
      const existing = cancellations.get(requestId); if (existing) return existing;
      const operation = withOriginalFrame(requestId, () => serialize(requestId, () => port.cancelTask(requestId))); cancellations.set(requestId, operation);
      try { return await operation; } finally { cancellations.delete(requestId); }
    },
    async settleAfterRuntimeStop() {
      // Host-only fence: call after the owning supervisor confirms stop.
      fenced = true;
      runtimeStopped = true;
      await Promise.allSettled([...starts]);
      clearTimeout(cleanupTimer);
      await retrySafeCleanup();
      for (const [requestId, tracked] of [...byRequest]) await serialize(requestId, async () => {
        if (!byRequest.has(requestId)) return;
        await cleanupPreparedReferences(tracked);
        rememberFinal(requestId, { requestId, workspaceId: tracked.workspaceId as never, taskType: TaskType.IMAGE_GENERATION, status: "failed", concurrencyClass: "gpu-exclusive", completedAt: now(), error: { code: "host_stopped", message: "The image runtime stopped before generation completed." }, metadata: { workspaceId: tracked.workspaceId, engine: "comfyui" } });
        byRequest.delete(requestId);
        completeOriginal(tracked.original);
      });
      if (orphaned.size) throw new Error("Image reference cleanup remains pending.");
    },
  };
  return api;
}
