import {types} from "node:util";
import type {CompletedModelDownload} from "../../application/ports/model";
import {readStrictPassiveRecord} from "../../contracts/shared";
import {captureDatasetTaskData, captureDatasetPreparationPayload} from "./datasetTaskData";
import {captureContextTaskData} from "./contextTaskData";
import {capturePassiveModelData, captureModelValidationPayload, captureModelDownloadPayload, captureCompletedModelDownload, captureModelOrdinaryTrainingPayload} from "./modelTaskData";
import {snapshotBoundedImageGenerationRequest} from "../../contracts/image-generation";
import type { RuntimeTaskRegistryPort, RuntimeContextTaskAdmission, PreparedRuntimeContextTask, PreparedRuntimeModelDownloadTask } from "../../application/ports/runtime";
import { isWorkspaceId } from "../../contracts/workspace";
import {
  TaskType,
  type CancelRuntimeTaskResult,
  type RuntimeTaskListRequest,
  type RuntimeTaskListResult,
  type RuntimeTaskRecord,
  type RuntimeTaskStatusRecord,
  type StartRuntimeTaskRequest,
  type StartRuntimeTaskResult,
} from "../../contracts/runtime";

export function createRuntimeTaskRegistryRouter(delegates: {
  image: RuntimeTaskRegistryPort;
  python: RuntimeTaskRegistryPort;
}): RuntimeTaskRegistryPort {
  const imageDelegate = delegates?.image, pythonDelegate = delegates?.python;
  if (!imageDelegate || !pythonDelegate)
    throw new Error(
      "createRuntimeTaskRegistryRouter requires both image and python delegates.",
    );

  const taskTypeDelegates: Record<TaskType, RuntimeTaskRegistryPort> = {
    [TaskType.IMAGE_GENERATION]: imageDelegate,
    [TaskType.DATASET_PREPARATION]: pythonDelegate,
    [TaskType.DATASET_REVIEW]: pythonDelegate,
    [TaskType.CONTEXT_GENERATION]: pythonDelegate,
    [TaskType.CONTEXT_RETRIEVAL]: pythonDelegate,
    [TaskType.MODEL_DOWNLOAD]: pythonDelegate,
    [TaskType.MODEL_TRAINING]: pythonDelegate,
    [TaskType.MODEL_VALIDATION]: pythonDelegate,
    [TaskType.MODEL_PUBLISHING]: pythonDelegate,
  };

  const requestToTaskType = new Map<string, TaskType>();
  const installedContextIds = new Set<string>();
  const unknown = (
    requestId: string,
    reason: string,
  ): RuntimeTaskStatusRecord => ({
    recordType: "not-found",
    requestId,
    status: "unknown",
    concurrencyClass: "unknown",
    error: {
      code: "runtime_task_not_found",
      message: "Runtime task was not found in any task registry delegate.",
      details: { reason },
      retryable: false,
    },
    metadata: { reason },
  });

  const unknownCancel = (requestId: string): CancelRuntimeTaskResult => ({
    requestId,
    cancelled: false,
    status: "unknown",
    message: "Runtime task was not found in any task registry delegate.",
  });

  const imageTaskTypes = new Set<TaskType>([TaskType.IMAGE_GENERATION]);
  const pythonTaskTypes = new Set<TaskType>([
    TaskType.DATASET_PREPARATION,
    TaskType.DATASET_REVIEW,
    TaskType.CONTEXT_GENERATION,
    TaskType.CONTEXT_RETRIEVAL,
    TaskType.MODEL_DOWNLOAD,
    TaskType.MODEL_TRAINING,
    TaskType.MODEL_VALIDATION,
    TaskType.MODEL_PUBLISHING,
  ]);

  const delegateEntries = [
    { name: "image", registry: imageDelegate, taskTypes: imageTaskTypes },
    { name: "python", registry: pythonDelegate, taskTypes: pythonTaskTypes },
  ];

  const filterListRequest = (
    request: RuntimeTaskListRequest,
    supportedTaskTypes: Set<TaskType>,
  ): RuntimeTaskListRequest | undefined => {
    if (!request.taskTypes || request.taskTypes.length === 0) {
      return request;
    }

    const taskTypes = request.taskTypes.filter((taskType) =>
      supportedTaskTypes.has(taskType),
    );
    if (taskTypes.length === 0) {
      return undefined;
    }

    return { ...request, taskTypes };
  };

  const isExplicitNotFoundRecord = (record: RuntimeTaskStatusRecord): boolean =>
    record.status === "unknown" &&
    (record.error?.code === "runtime_task_not_found" ||
      record.error?.code === "comfyui_task_not_found" ||
      record.error?.code === "python_runtime_task_not_found");

  const isRuntimeTaskRecord = (
    record: RuntimeTaskStatusRecord,
  ): record is RuntimeTaskRecord => "taskType" in record;

  const originalOwners = new Map<string, object>();
  const pendingLegacyStarts = new Map<string, object>();
  const legacyObservers = new Map<string, number>();
  const unavailable = () => new Error("Original Context router ownership is unavailable.");
  if (types.isProxy(pythonDelegate)) throw unavailable();
  const selectPreparation = (key: "prepareContextTask" | "prepareContextTaskWithoutInstalling" | "prepareValidationTask" | "prepareModelDownloadTask" | "prepareOrdinaryTrainingTask" | "prepareDatasetTask") => {
    const property = Object.getOwnPropertyDescriptor(pythonDelegate, key);
    if (property && (!("value" in property) || property.value !== undefined &&
        (typeof property.value !== "function" || types.isProxy(property.value))) || !property && key in pythonDelegate) throw unavailable();
    return property?.value as RuntimeTaskRegistryPort[typeof key];
  };
  const ordinaryPreparation = selectPreparation("prepareContextTask");
  const installedPreparation = selectPreparation("prepareContextTaskWithoutInstalling");
  const validationPreparation = selectPreparation("prepareValidationTask");
  const downloadPreparation = selectPreparation("prepareModelDownloadTask");
  const datasetPreparation = selectPreparation("prepareDatasetTask");
  const trainingPreparation = selectPreparation("prepareOrdinaryTrainingTask");
  let imagePreparation: RuntimeTaskRegistryPort["prepareImageTask"], invalidImagePreparation = false;
  try {
    if (types.isProxy(imageDelegate)) throw unavailable();
    const descriptor = Object.getOwnPropertyDescriptor(imageDelegate, "prepareImageTask");
    if (descriptor && (!("value" in descriptor) || descriptor.value !== undefined &&
        (typeof descriptor.value !== "function" || types.isProxy(descriptor.value))) ||
        !descriptor && "prepareImageTask" in imageDelegate) throw unavailable();
    imagePreparation = descriptor?.value;
  } catch {invalidImagePreparation = true;}
  const observing = async <T>(requestId: string, operation: () => Promise<T>): Promise<T> => {
    legacyObservers.set(requestId, (legacyObservers.get(requestId) ?? 0) + 1);
    try {return await operation();}
    finally {const remaining = legacyObservers.get(requestId)! - 1;
      if (remaining) legacyObservers.set(requestId, remaining); else legacyObservers.delete(requestId);}
  };
  const prepareContext = async (key: "prepareContextTask" | "prepareContextTaskWithoutInstalling" | "prepareValidationTask" | "prepareModelDownloadTask" | "prepareOrdinaryTrainingTask" | "prepareDatasetTask",
    method: NonNullable<RuntimeTaskRegistryPort["prepareContextTask"]>, raw: StartRuntimeTaskRequest,
    admission: RuntimeContextTaskAdmission): Promise<PreparedRuntimeContextTask | undefined> => {
    const family = key === "prepareDatasetTask" ? "dataset" : key === "prepareOrdinaryTrainingTask" ? "training" : key === "prepareModelDownloadTask" ? "download" : key === "prepareValidationTask" ? "validation" : "context";
    const captureData = family === "dataset" ? captureDatasetTaskData : family === "context" ? captureContextTaskData : capturePassiveModelData;
    const request = captureData(raw);
    readStrictPassiveRecord(request, ["requestId", "workspaceId", "taskType", "payload", "metadata", "concurrencyClass"]);
    const {requestId, workspaceId, taskType} = request;
    if (!isWorkspaceId(workspaceId) || typeof requestId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(requestId) ||
        [".", ".."].includes(requestId) || (family === "dataset" ? taskType !== TaskType.DATASET_PREPARATION : family === "training" ? taskType !== TaskType.MODEL_TRAINING : family === "download" ? taskType !== TaskType.MODEL_DOWNLOAD : family === "validation" ? taskType !== TaskType.MODEL_VALIDATION : ![TaskType.CONTEXT_GENERATION, TaskType.CONTEXT_RETRIEVAL].includes(taskType)) ||
        request.metadata?.workspaceId !== undefined && request.metadata.workspaceId !== workspaceId) throw unavailable();
    if (family === "dataset" && captureDatasetPreparationPayload(request.payload).workspaceId !== workspaceId) throw unavailable();
    if (family === "validation") captureModelValidationPayload(request.payload);
    if (family === "download") captureModelDownloadPayload(request.payload);
    if (family === "training") captureModelOrdinaryTrainingPayload(request.payload);
    if (!admission || typeof admission !== "object" || types.isProxy(admission)) throw unavailable();
    const controls = readStrictPassiveRecord(admission, ["assertCurrent", "assertAllowed"]);
    if (Object.keys(controls).length !== 2 || Object.values(controls).some(fn => typeof fn !== "function" || types.isProxy(fn))) throw unavailable();
    const closedUnused = (): PreparedRuntimeContextTask => Object.freeze({
      async start() {throw unavailable();}, async read() {throw unavailable();},
      async cancel() {return {requestId, status: "cancelled" as const, cancelled: true, message: "Unissued Context preparation closed."};},
      isSettled: () => true, refreshSettlement: async () => true, releaseUnused: () => true,
      ...(family === "download" ? {readCompleted: async () => undefined} : {}),
    });
    if (originalOwners.has(requestId) || requestToTaskType.has(requestId) || installedContextIds.has(requestId) ||
        pendingLegacyStarts.has(requestId) || legacyObservers.has(requestId) || originalOwners.size >= 256) return closedUnused();
    const owner = Object.freeze({}); originalOwners.set(requestId, owner);
    const exact = () => originalOwners.get(requestId) === owner;
    const current = () => {
      if (!exact()) throw unavailable();
      const latest = readStrictPassiveRecord(admission, ["assertCurrent", "assertAllowed"]);
      if (latest.assertCurrent !== controls.assertCurrent || latest.assertAllowed !== controls.assertAllowed) throw unavailable();
      const result: unknown = Reflect.apply(controls.assertCurrent as Function, admission, []);
      if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
      if (result !== undefined || !exact()) throw unavailable();
    };
    const allowed = async () => {
      current(); if (await Reflect.apply(controls.assertAllowed as Function, admission, []) !== undefined) throw unavailable(); current();
    };
    const scoped = Object.freeze({assertCurrent: current, assertAllowed: allowed});
    let cap: PreparedRuntimeContextTask | undefined, methods: Record<string, unknown> | undefined, preparationEntered = false, healthyLegacyAbsent = false;
    try {
      await allowed(); current();
      const latest = Object.getOwnPropertyDescriptor(pythonDelegate, key);
      if (!latest || !("value" in latest) || latest.value !== method) throw unavailable();
      preparationEntered = true; cap = await Reflect.apply(method, pythonDelegate, [request, scoped]);
      if (cap === undefined) {
        healthyLegacyAbsent = true;
        await allowed(); current(); if (exact()) originalOwners.delete(requestId);
        return undefined;
      }
      if (!cap || typeof cap !== "object" || types.isProxy(cap)) throw unavailable();
      methods = readStrictPassiveRecord(cap, ["start", "read", "cancel", "isSettled", "refreshSettlement", "releaseUnused", ...(family === "download" ? ["readCompleted"] : [])]);
      if (Object.keys(methods).length !== (family === "download" ? 7 : 6) || Object.values(methods).some(fn => typeof fn !== "function" || types.isProxy(fn))) throw unavailable();
      await allowed(); current();
    } catch {
      // An entered preparation may have produced effects before a lost reply.
      // Only the original returned capability can prove that no dispatch exists.
      if (exact() && (!preparationEntered || healthyLegacyAbsent || cap && methods && safePositive(() => Reflect.apply(methods!.releaseUnused as Function, cap, [])))) {
        originalOwners.delete(requestId);
        return closedUnused();
      }
      throw unavailable();
    }
    const call = (name: string) => Reflect.apply(methods![name] as Function, cap, []);
    let pending = 0, attempted = false, entered = false, closed = false, noEffect = false, settled = false, terminal = false, cancelBeforeIssue = false;
    let refreshFlight: Promise<boolean> | undefined;
    let originalTerminalResult: RuntimeTaskStatusRecord | undefined;
    let completedDownload: CompletedModelDownload | undefined, completionObserved = family !== "download";
    let completionFlight: Promise<CompletedModelDownload | undefined> | undefined;
    const publish = () => {
      if (pending !== 0 || !exact()) return;
      if (!settled && (noEffect || (attempted || closed) && safePositive(() => call("isSettled")))) settled = true;
      if (settled && (noEffect || terminal && completionObserved) && exact()) originalOwners.delete(requestId);
    };
    const unused = () => {
      if (closed && noEffect && settled && pending === 0) return true;
      if (closed || entered || pending !== 0 || !exact() || !safePositive(() => call("releaseUnused")) || !exact()) return false;
      closed = true; noEffect = true; publish(); return settled;
    };
    const identity = (value: {requestId: string; workspaceId?: string; taskType?: TaskType; metadata?: Record<string, unknown>}) => {
      if (!exact() || value.requestId !== requestId || value.workspaceId !== undefined && value.workspaceId !== workspaceId ||
          value.taskType !== undefined && value.taskType !== taskType || value.metadata?.workspaceId !== undefined && value.metadata.workspaceId !== workspaceId) throw unavailable();
    };
    const prepared: PreparedRuntimeContextTask & {readCompleted?: () => Promise<CompletedModelDownload | undefined>} = Object.freeze({
      async start() {
        if (closed || attempted) throw unavailable(); attempted = true; pending++;
        try {
          await allowed(); current(); if (cancelBeforeIssue) throw unavailable(); entered = true;
          const value = captureData(await call("start"));
          readStrictPassiveRecord(value, ["requestId", "status", "metadata"]); identity(value);
          if (!["queued", "running"].includes(value.status)) throw unavailable();
          return value;
        } finally {
          pending--;
          if (exact() && safePositive(() => call("releaseUnused"))) {closed = true; noEffect = true;}
          publish();
        }
      },
      async read() {
        if (closed || !entered || !exact()) throw unavailable(); pending++;
        try {
          await allowed();
          let value = originalTerminalResult;
          if (!value) {
            const observed = captureData(await call("read")); identity(observed);
            if (observed.taskType !== taskType || observed.workspaceId !== workspaceId ||
                !["queued", "running", "succeeded", "failed", "cancelled"].includes(observed.status)) throw unavailable();
            if (!originalTerminalResult && ["succeeded", "failed", "cancelled"].includes(observed.status)) originalTerminalResult = observed;
            value = originalTerminalResult ?? observed;
          }
          if (!value) throw unavailable();
          await allowed(); current(); identity(value);
          terminal = ["succeeded", "failed", "cancelled"].includes(value.status);
          if (terminal && value.status !== "succeeded") completionObserved = true;
          return value;
        } finally {pending--; publish();}
      },
      async cancel() {
        if (closed || !exact()) throw unavailable();
        if (!entered) {
          cancelBeforeIssue = true; const released = unused();
          return {requestId, status: released ? "cancelled" as const : "running" as const, cancelled: released};
        }
        pending++;
        try {
          const value = captureData(await call("cancel")); identity(value);
          if (typeof value.cancelled !== "boolean") throw unavailable(); return value;
        } finally {pending--; publish();}
      },
      isSettled: () => settled,
      refreshSettlement() {
        if (settled) return Promise.resolve(true); if (refreshFlight) return refreshFlight; pending++;
        refreshFlight = Promise.resolve().then(async () => {
          try {await call("refreshSettlement");}
          finally {pending--; refreshFlight = undefined; publish();}
          return settled;
        }); return refreshFlight;
      },
      releaseUnused: unused,
      ...(family === "download" ? {readCompleted() {
        if (closed || !entered || !exact()) return Promise.reject(unavailable());
        if (completionFlight) return completionFlight;
        pending++;
        completionFlight = Promise.resolve().then(async () => {
          try {
            await allowed(); current();
            const record = originalTerminalResult ?? await prepared.read();
            if (record.status !== "succeeded") return undefined;
            if (!completedDownload) {
              const result = await call("readCompleted");
              if (result === undefined) return undefined;
              completedDownload = captureCompletedModelDownload(result, request.payload);
            }
            await allowed(); current();
            // This authorized completed result is business delivery too; it
            // cannot stand in for native settlement or a pending frame's exit.
            terminal = true; completionObserved = true;
            return completedDownload;
          } finally {pending--; completionFlight = undefined; publish();}
        });
        return completionFlight;
      }} : {}),
    });
    return prepared;
  };
  function safePositive(operation: () => unknown): boolean {
    try {const value = operation();
      if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
      return value === true;
    } catch {return false;}
  }

  return {
    prepareImageTask: invalidImagePreparation || imagePreparation ? async (raw, admission) => {
      if (invalidImagePreparation || !imagePreparation || delegates.image !== imageDelegate) throw unavailable();
      const latest = Object.getOwnPropertyDescriptor(imageDelegate, "prepareImageTask");
      if (!latest || !("value" in latest) || latest.value !== imagePreparation) throw unavailable();
      const captured = capturePassiveModelData(raw);
      readStrictPassiveRecord(captured, ["requestId", "workspaceId", "taskType", "payload", "metadata", "concurrencyClass"]);
      if (captured.taskType !== TaskType.IMAGE_GENERATION || !isWorkspaceId(captured.workspaceId) ||
          typeof captured.requestId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(captured.requestId) ||
          captured.metadata?.workspaceId !== undefined && captured.metadata.workspaceId !== captured.workspaceId) throw unavailable();
      const request = Object.freeze({...captured, payload: snapshotBoundedImageGenerationRequest(captured.payload as any)});
      // Return the original handle unchanged. Later current-policy withdrawal
      // must not lose the only owner that can prove unused release/cleanup.
      // Public image controls retain their existing application authority and
      // routing; their rows never become this private completion witness.
      return Reflect.apply(imagePreparation, imageDelegate, [request, admission]);
    } : undefined,
    prepareDatasetTask: datasetPreparation ? (request, admission) => prepareContext("prepareDatasetTask", datasetPreparation, request, admission) : undefined,
    prepareOrdinaryTrainingTask: trainingPreparation ? (request, admission) => prepareContext("prepareOrdinaryTrainingTask", trainingPreparation, request, admission) : undefined,
    prepareModelDownloadTask: downloadPreparation ? (request, admission) =>
      prepareContext("prepareModelDownloadTask", downloadPreparation, request, admission) as Promise<PreparedRuntimeModelDownloadTask | undefined> : undefined,
    prepareValidationTask: validationPreparation ? (request, admission) => prepareContext("prepareValidationTask", validationPreparation, request, admission) : undefined,
    prepareContextTask: ordinaryPreparation ? (request, admission) => prepareContext("prepareContextTask", ordinaryPreparation, request, admission) : undefined,
    prepareContextTaskWithoutInstalling: installedPreparation ? (request, admission) => prepareContext("prepareContextTaskWithoutInstalling", installedPreparation, request, admission) : undefined,
    async startTaskWithoutInstalling(request) {
      const {requestId, workspaceId, taskType} = request;
      if (!isWorkspaceId(workspaceId) || !requestId ||
          ![TaskType.CONTEXT_GENERATION, TaskType.CONTEXT_RETRIEVAL].includes(taskType) ||
          requestToTaskType.has(requestId) || installedContextIds.has(requestId) || originalOwners.has(requestId) || pendingLegacyStarts.has(requestId) || installedContextIds.size >= 256) return {kind: "unavailable"};
      const delegate = taskTypeDelegates[taskType];
      if (!delegate.startTaskWithoutInstalling) return {kind: "unavailable"};
      installedContextIds.add(requestId);
      // Delegation may dispatch before failing. Exceptions cannot prove nonstart.
      try {
        const result = await delegate.startTaskWithoutInstalling(request);
        if (result?.kind === "unavailable" && Object.keys(result).length === 1) {
          installedContextIds.delete(requestId);
          return {kind: "unavailable"};
        }
        if (result?.kind !== "accepted" || Object.keys(result).length !== 2 || !result.value ||
            result.value.requestId !== requestId || !["queued", "running"].includes(result.value.status ?? ""))
          return {kind: "unconfirmed"};
        requestToTaskType.set(requestId, taskType);
        return {kind: "accepted", value: {requestId, status: result.value.status}};
      } catch { return {kind: "unconfirmed"}; }
    },
    async startTask(
      request: StartRuntimeTaskRequest,
    ): Promise<StartRuntimeTaskResult> {
      if (!isWorkspaceId(request.workspaceId))
        throw new Error("Workspace id is required for runtime task start.");
      const requestedId = request.requestId, taskType = request.taskType;
      if (requestedId && (installedContextIds.has(requestedId) || originalOwners.has(requestedId))) throw new Error("Context task identity is already reserved.");
      const delegate = taskTypeDelegates[taskType], reservation = Object.freeze({});
      if (requestedId) pendingLegacyStarts.set(requestedId, reservation);
      // Unknown legacy dispatch cannot become an original Context association.
      // Ordinary legacy retry behavior is unchanged; this is a preparation fence.
      const result = await delegate.startTask(request);
      if (originalOwners.has(result.requestId) || requestedId && originalOwners.has(requestedId)) throw unavailable();
      requestToTaskType.set(result.requestId, taskType);
      if (requestedId && result.requestId === requestedId && pendingLegacyStarts.get(requestedId) === reservation) pendingLegacyStarts.delete(requestedId);
      return result;
    },
    async getTaskStatus(requestId: string): Promise<RuntimeTaskStatusRecord> {
      if (originalOwners.has(requestId)) return unknown(requestId, "private-original-context");
      return observing(requestId, async () => {
        const taskType = requestToTaskType.get(requestId);
        if (!taskType && installedContextIds.has(requestId)) return unknown(requestId, "unconfirmed-owned-start");
        if (taskType) {
          const record = await taskTypeDelegates[taskType].getTaskStatus(requestId);
          return originalOwners.has(requestId) || originalOwners.has(record.requestId) ? unknown(requestId, "private-original-context") : record;
        }

        const notFoundRecords: RuntimeTaskStatusRecord[] = [];
        for (const delegate of delegateEntries) {
          try {
            const record = await delegate.registry.getTaskStatus(requestId);
            if (originalOwners.has(requestId) || originalOwners.has(record.requestId)) return unknown(requestId, "private-original-context");
            if (
              !isExplicitNotFoundRecord(record) &&
              isRuntimeTaskRecord(record)
            ) {
              requestToTaskType.set(requestId, record.taskType);
              return record;
            }
            notFoundRecords.push(record);
          } catch {
            // Unknown-id recovery is best-effort; delegate-specific failures must not make a missing router correlation look like a created task.
          }
        }

        return (
          notFoundRecords[0] ??
          unknown(requestId, "missing-correlation-and-not-found")
        );
      });
    },
    async cancelTask(requestId: string): Promise<CancelRuntimeTaskResult> {
      if (originalOwners.has(requestId)) return unknownCancel(requestId);
      return observing(requestId, async () => {
        const taskType = requestToTaskType.get(requestId);
        if (!taskType && installedContextIds.has(requestId)) return unknownCancel(requestId);
        if (taskType) {
          const result = await taskTypeDelegates[taskType].cancelTask(requestId);
          return originalOwners.has(requestId) || originalOwners.has(result.requestId) ? unknownCancel(requestId) : result;
        }

        for (const delegate of delegateEntries) {
          try {
            const result = await delegate.registry.cancelTask(requestId);
            if (originalOwners.has(requestId) || originalOwners.has(result.requestId)) return unknownCancel(requestId);
            if (
              result.status !== "unknown" ||
              result.cancelled ||
              result.message !==
                "Runtime task was not found in this task registry delegate."
            ) {
              return result;
            }
          } catch {
            // Unknown-id recovery is best-effort and must remain a read/cancel operation only.
          }
        }

        return unknownCancel(requestId);
      });
    },
    async listTasks(
      request: RuntimeTaskListRequest,
    ): Promise<RuntimeTaskListResult> {
      if (!isWorkspaceId(request.workspaceId))
        return {
          tasks: [],
          warnings: [
            {
              code: "runtime_task_workspace_required",
              message:
                "Workspace id is required to list workspace-owned runtime task outputs.",
            },
          ],
        };
      const delegateResults = await Promise.all(
        delegateEntries.map(async (delegate) => {
          const delegateRequest = filterListRequest(
            request,
            delegate.taskTypes,
          );
          if (!delegateRequest)
            return { tasks: [] } satisfies RuntimeTaskListResult;
          try {
            return await delegate.registry.listTasks(delegateRequest);
          } catch {
            const taskTypes = delegateRequest.taskTypes ?? [
              ...delegate.taskTypes,
            ];
            return {
              tasks: [],
              unsupportedTaskTypes: taskTypes,
              warnings: [
                {
                  code: "runtime_task_list_delegate_failed",
                  message: `Runtime task registry delegate '${delegate.name}' could not list tasks.`,
                  taskTypes,
                  details: {
                    failureKind: "delegate-list-failed",
                    delegate: delegate.name,
                    requestedTaskTypes: taskTypes,
                  },
                },
              ],
            } satisfies RuntimeTaskListResult;
          }
        }),
      );

      const tasks = delegateResults
        .flatMap((result) => result.tasks)
        .filter((task) => task.workspaceId === request.workspaceId && !originalOwners.has(task.requestId));
      const warnings = delegateResults.flatMap(
        (result) => result.warnings ?? [],
      );
      const unsupportedTaskTypes = new Set(
        delegateResults.flatMap((result) => result.unsupportedTaskTypes ?? []),
      );

      return {
        tasks,
        ...(warnings.length > 0 ? { warnings } : {}),
        ...(unsupportedTaskTypes.size > 0
          ? { unsupportedTaskTypes: [...unsupportedTaskTypes] }
          : {}),
      };
    },
  };
}
