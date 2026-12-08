import { isWorkspaceId } from "../../../contracts/workspace";
import { TaskType, type RuntimeTaskRecord } from "../../../contracts/runtime";
import {
  type ValidateModelRequest,
  type ValidateModelResult,
} from "../../../contracts/model";
import type { ModelRegistryPort } from "../../ports/model";
import type { RuntimeTaskRegistryPort, RuntimeValidationTaskAdmission } from "../../ports/runtime";
import type { RuntimeCapabilityGuardService } from "../../services/runtime";
import {captureModelValidationRequest, OriginalModelValidationTasks, type OriginalModelValidationOptions,
  type ModelValidationCompletionControl} from "./original-model-validation";
import {types} from "node:util";
import {originalModelMethod, originalModelPositive, originalModelServiceMethod} from "./original-model-task-support";
import type {HeadlessAutomationInvocation, OriginalModelSettlementWitness} from "../../ports/headless-automation";

export class ValidateModelUseCase {
  private readonly original?: OriginalModelValidationTasks;
  private readonly requestContext = new Map<
    string,
    { request: ValidateModelRequest; modelRecordId: string; admission?: RuntimeValidationTaskAdmission;
      writeResult?: (result: ValidateModelResult) => Promise<void> }
  >();
  private readonly finalizedResults = new Map<string, ValidateModelResult>();

  public constructor(
    private readonly dependencies: {
      runtimeTaskRegistry: RuntimeTaskRegistryPort;
      modelRegistry: ModelRegistryPort;
      originalValidation?: OriginalModelValidationOptions;
      runtimeCapabilityGuard?: Pick<
        RuntimeCapabilityGuardService,
        "requireCapabilityReady"
      >;
    },
  ) {
    if (dependencies.originalValidation) this.original = new OriginalModelValidationTasks(dependencies.originalValidation,
      dependencies.modelRegistry, (record, request, revision, control) => this.resolveSucceeded(record, record.requestId,
        {request, modelRecordId: request.modelRecordId, revision, control}),
      () => dependencies.runtimeCapabilityGuard?.requireCapabilityReady("model-validation") ?? Promise.resolve(),
      requestId => this.requestContext.has(requestId));
  }

  public async execute(
    request: ValidateModelRequest,
  ): Promise<ValidateModelResult> {
    return this.executeCaptured(request);
  }

  /** Inert private admission seam. The original owner attaches before any wait;
   * preparation neither looks up a Model nor reserves or starts runtime work. */
  public prepareOriginalValidationInvocation(raw: ValidateModelRequest): HeadlessAutomationInvocation<ValidateModelResult> | undefined {
    const unavailable = () => new Error("Original validation invocation is unavailable.");
    try {
      const data = (owner: object, key: string): unknown => {
        if (!owner || types.isProxy(owner)) throw unavailable();
        const property = Object.getOwnPropertyDescriptor(owner, key);
        if (property && !("value" in property) || !property && key in owner) throw unavailable();
        return property?.value;
      };
      const original = data(this, "original") as OriginalModelValidationTasks | undefined;
      if (!original) return;
      const dependencies = data(this, "dependencies") as typeof this.dependencies;
      const keys = ["runtimeTaskRegistry", "modelRegistry", "originalValidation", "runtimeCapabilityGuard"];
      const bindings = keys.map(key => ({key, value: data(dependencies, key)}));
      const options = data(dependencies, "originalValidation") as OriginalModelValidationOptions;
      const callbacks = ["resolveTasks", "prepareAdmission", "createId", "retainSettlement"].map(key => ({key,
        value: originalModelMethod(options as unknown as Record<string, Function>, key, unavailable)}));
      const runner = originalModelServiceMethod(this, "executeCaptured", unavailable), start = originalModelServiceMethod(original, "start", unavailable);
      const request = captureModelValidationRequest(raw);
      const current = () => data(this, "original") === original && data(this, "dependencies") === dependencies &&
        bindings.every(binding => data(dependencies, binding.key) === binding.value) &&
        callbacks.every(callback => originalModelMethod(options as unknown as Record<string, Function>, callback.key, unavailable) === callback.value) &&
        originalModelServiceMethod(this, "executeCaptured", unavailable) === runner && originalModelServiceMethod(original, "start", unavailable) === start;
      let invoked = false, closed = false, unused = false, fault = false, confirmed = false, observing = false;
      let source: {receiver: OriginalModelSettlementWitness; cache: Function} | undefined;
      const attach = (witness: OriginalModelSettlementWitness) => {
        if (source || closed) {fault = true; throw unavailable();}
        source = {receiver: witness, cache: originalModelMethod(witness, "isSettled", unavailable)!};
        if (!source.cache || types.isAsyncFunction(source.cache)) {fault = true; throw unavailable();}
      };
      return Object.freeze({invoke: async () => {
        if (invoked) throw unavailable(); invoked = true;
        let entered = false;
        try {
          if (!current()) throw unavailable();
          entered = true; const result: ValidateModelResult = await Reflect.apply(runner, this, [request, attach]);
          if (!current()) throw unavailable();
          return result;
        } catch (error) {if (!entered) unused = true; throw error;}
        finally {closed = true;}
      }, isSettled: async () => {
        if (confirmed) return true;
        if (!invoked || !closed || fault) return false;
        if (observing) {fault = true; return false;}
        if (unused) {confirmed = true; return true;}
        if (!source) return false;
        observing = true;
        try {
          if (originalModelMethod(source.receiver, "isSettled", unavailable) !== source.cache) {fault = true; return false;}
          const value: unknown = Reflect.apply(source.cache, source.receiver, []);
          if (typeof value !== "boolean") {fault = true; originalModelPositive(() => value); return false;}
          if (value && !fault && closed && originalModelMethod(source.receiver, "isSettled", unavailable) === source.cache) confirmed = true;
          return confirmed;
        } catch {fault = true; return false;}
        finally {observing = false;}
      }});
    } catch {return;}
  }

  private async executeCaptured(request: ValidateModelRequest,
    attachOriginalOwner?: (witness: OriginalModelSettlementWitness) => void): Promise<ValidateModelResult> {
    let legacyAdmission: RuntimeValidationTaskAdmission | undefined;
    let legacyWrite: ((result: ValidateModelResult) => Promise<void>) | undefined;
    if (this.original) {
      request = captureModelValidationRequest(request);
      const started = await this.original.start(request, attachOriginalOwner);
      if (started.kind === "original") return started.value;
      if (attachOriginalOwner) throw new Error("Original validation invocation is unavailable.");
      legacyAdmission = started.admission;
      legacyWrite = started.writeResult;
    }
    await this.assertAdmission(legacyAdmission);
    legacyAdmission?.assertCurrent();
    if (!isWorkspaceId(request.workspaceId))
      throw new Error("Workspace id is required for model validation.");
    const model = await this.dependencies.modelRegistry.getModelRecord(
      request.workspaceId,
      request.modelRecordId,
    );
    await this.assertAdmission(legacyAdmission);
    legacyAdmission?.assertCurrent();
    if (!model) {
      throw new Error(`Model record '${request.modelRecordId}' was not found.`);
    }
    if (request.modelPath !== undefined) {
      throw new TypeError("Model validation paths are resolved by the host.");
    }
    if (request.reportOutputDirectory !== undefined) {
      throw new TypeError(
        "Model validation report destinations are resolved by the host.",
      );
    }
    if (!model.localPath) {
      throw new Error(
        "Registered model content is required for model validation.",
      );
    }
    await this.dependencies.runtimeCapabilityGuard?.requireCapabilityReady(
      "model-validation",
    );
    await this.assertAdmission(legacyAdmission);
    legacyAdmission?.assertCurrent();

    const started = await this.dependencies.runtimeTaskRegistry.startTask({
      taskType: TaskType.MODEL_VALIDATION,
      workspaceId: request.workspaceId,
      payload: {
        modelRecordId: request.modelRecordId,
        modelPath: model.localPath,
        expectedLoRA: request.expectedLoRA,
        expectedRecurrentAdditions: request.expectedRecurrentAdditions,
        validationStrictness: request.validationStrictness ?? "normal",
      },
    });
    if (this.requestContext.has(started.requestId)) throw new Error("Model validation task ownership is unavailable.");
    this.requestContext.set(started.requestId, {
      request,
      modelRecordId: request.modelRecordId,
      ...(legacyAdmission ? {admission: legacyAdmission} : {}),
      ...(legacyWrite ? {writeResult: legacyWrite} : {}),
    });
    await this.assertAdmission(legacyAdmission);
    return {
      modelRecordId: request.modelRecordId,
      status: "unknown",
      requestId: started.requestId,
    } as ValidateModelResult;
  }

  public async read(requestId: string): Promise<ValidateModelResult> {
    if (this.original?.has(requestId)) return this.original.read(requestId);
    const context = this.requestContext.get(requestId);
    if (!context) throw new Error("Model validation task was not found.");
    await this.assertAdmission(context.admission);
    context.admission?.assertCurrent();
    const result = await this.readLegacy(requestId);
    await this.assertAdmission(context.admission);
    return result;
  }

  private async assertAdmission(admission?: RuntimeValidationTaskAdmission): Promise<void> {
    if (!admission) return;
    admission.assertCurrent(); await admission.assertAllowed(); admission.assertCurrent();
  }

  private async readLegacy(requestId: string): Promise<ValidateModelResult> {
    const cached = this.finalizedResults.get(requestId);
    if (cached) {
      return cached;
    }
    const context = this.requestContext.get(requestId);
    const status =
      await this.dependencies.runtimeTaskRegistry.getTaskStatus(requestId);
    await this.assertAdmission(context?.admission);
    context?.admission?.assertCurrent();
    if (status.status === "running" || status.status === "queued") {
      return {
        modelRecordId: context?.modelRecordId ?? status.requestId,
        status: "unknown",
        requestId,
      } as ValidateModelResult;
    }
    if (
      status.status === "failed" ||
      status.status === "cancelled" ||
      status.status === "unknown"
    ) {
      return {
        modelRecordId: context?.modelRecordId ?? status.requestId,
        status: "invalid",
        errors: [status.error?.message ?? "Validation task failed."],
        requestId,
      } as ValidateModelResult;
    }
    return this.resolveSucceeded(status, requestId);
  }

  private async resolveSucceeded(
    statusRecord: RuntimeTaskRecord,
    requestId: string,
    original?: {request: Readonly<ValidateModelRequest>; modelRecordId: string; revision: string; control: ModelValidationCompletionControl},
  ): Promise<ValidateModelResult> {
    if (!statusRecord.data || typeof statusRecord.data !== "object") {
      throw new Error(
        `Model validation runtime result missing for request '${statusRecord.requestId}'.`,
      );
    }
    const legacyContext = this.requestContext.get(requestId);
    const context = original ?? legacyContext;
    const rawResult = statusRecord.data as Record<string, unknown>;
    const expectedModelRecordId = context?.modelRecordId;
    if (
      !expectedModelRecordId ||
      rawResult.modelRecordId !== expectedModelRecordId
    ) {
      throw new Error(
        "Model validation runtime result did not match the submitted model.",
      );
    }
    const status = rawResult.status;
    if (
      status !== "unknown" &&
      status !== "valid" &&
      status !== "invalid" &&
      status !== "warning"
    ) {
      throw new Error("Model validation runtime result is malformed.");
    }
    const readReference = (
      value: unknown,
      role: "validation-report" | "validation-diff",
    ): string | undefined => {
      if (value === undefined || value === null) return undefined;
      if (
        typeof value !== "string" ||
        !new RegExp("^" + role + ":[a-f0-9]{64}$").test(value)
      ) {
        throw new Error(
          "Model validation runtime returned an unsafe report reference.",
        );
      }
      return value;
    };
    const readStrings = (value: unknown): string[] | undefined => {
      if (!Array.isArray(value)) return undefined;
      return value
        .filter((entry): entry is string => typeof entry === "string")
        .slice(0, 100)
        .map((entry) => entry.slice(0, 1_000));
    };
    const result: ValidateModelResult = {
      modelRecordId: expectedModelRecordId,
      status,
      reportPath: readReference(
        rawResult.validationReportPath,
        "validation-report",
      ),
      diffPath: readReference(rawResult.validationDiffPath, "validation-diff"),
      serializationFormat:
        typeof rawResult.serializationFormat === "string"
          ? (rawResult.serializationFormat as ValidateModelResult["serializationFormat"])
          : undefined,
      shardCount:
        typeof rawResult.shardCount === "number"
          ? rawResult.shardCount
          : undefined,
      detectedLoRA:
        typeof rawResult.detectedLoRA === "boolean"
          ? rawResult.detectedLoRA
          : undefined,
      detectedRecurrentAdditions:
        typeof rawResult.detectedRecurrentAdditions === "boolean"
          ? rawResult.detectedRecurrentAdditions
          : undefined,
      validatedAt:
        typeof rawResult.validatedAt === "string"
          ? rawResult.validatedAt
          : undefined,
      validationStrictness:
        rawResult.validationStrictness === "publish"
          ? "publish"
          : rawResult.validationStrictness === "normal"
            ? "normal"
            : undefined,
      tensorChecksCompleted:
        typeof rawResult.tensorChecksCompleted === "boolean"
          ? rawResult.tensorChecksCompleted
          : undefined,
      warnings: readStrings(rawResult.warnings),
      errors: readStrings(rawResult.errors),
    };
    if (original) {
      const finalized = {...result, requestId};
      await original.control.writeResult(finalized);
      return finalized;
    }
    if (legacyContext?.writeResult) {
      const finalized = {...result, requestId};
      await legacyContext.writeResult(finalized);
      this.finalizedResults.set(requestId, finalized);
      return finalized;
    }
    const workspaceId =
      context?.request.workspaceId ?? statusRecord.workspaceId;
    if (!isWorkspaceId(workspaceId))
      throw new Error(
        "Workspace id is required for model validation result finalization.",
      );
    const model = await this.dependencies.modelRegistry.getModelRecord(
      workspaceId,
      result.modelRecordId,
    );
    await this.assertAdmission(legacyContext?.admission);
    legacyContext?.admission?.assertCurrent();
    if (!model) {
      throw new Error(`Model record '${result.modelRecordId}' was not found.`);
    }
    const nextLifecycleStatus =
      result.status === "valid"
        ? "validated"
        : result.status === "invalid"
          ? "invalid"
          : model.lifecycleStatus;
    await this.dependencies.modelRegistry.updateModelRecord({
      workspaceId,
      modelRecordId: result.modelRecordId,
      patch: {
        validationStatus: result.status,
        validationReportPath: result.reportPath,
        serializationFormat: result.serializationFormat,
        lifecycleStatus: nextLifecycleStatus,
        metadata: {
          ...(model.metadata ?? {}),
          validationDiffRef: result.diffPath,
          validationWarnings: result.warnings,
          validationErrors: result.errors,
          shardCount: result.shardCount,
          validatedAt: result.validatedAt,
          validationStrictness: result.validationStrictness,
          tensorChecksCompleted: result.tensorChecksCompleted,
        },
      },
    });
    const finalized = { ...result, requestId } as ValidateModelResult;
    this.finalizedResults.set(requestId, finalized);
    return finalized;
  }
}
