import { randomUUID } from "node:crypto";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {ApprovedImageGenerationAdmission, ApprovedImageGenerationFence} from "../../ports/image/approved-image-generation.port";
import type { ImageGenerationTaskAuthorityService } from "../../services/image/image-generation-task-authority.service";
import type { OwnedTaskReconcilerService } from "../../services/runtime/owned-task-reconciler.service";
import { isWorkspaceId } from "../../../contracts/workspace";
import { snapshotBoundedImageGenerationRequest, type ImageGenerationRequest } from "../../../contracts/image-generation";
import {
  TaskType,
  type CancelRuntimeTaskResult,
  type RuntimeTaskStatusRecord,
  type StartRuntimeTaskResult,
} from "../../../contracts/runtime";
import type { RuntimeTaskRegistryPort } from "../../ports/runtime";
import type { RuntimeCapabilityGuardService } from "../../services/runtime";
import type { ModelCheckpointResolverPort } from "../../ports/model";
import type {PreparedRuntimeImageTask, RuntimeImageTaskAdmission} from "../../ports/runtime";
import type {HeadlessAutomationInvocation} from "../../ports/headless-automation";
import {captureOriginalModelData, originalModelMethod, originalModelPositive, originalModelServiceMethod} from "../model/original-model-task-support";

import type { ApplicationRequestContext } from "../../ports";

interface OriginalImageStart {
  readonly admission: RuntimeImageTaskAdmission;
  prepare(request: Parameters<NonNullable<RuntimeTaskRegistryPort["prepareImageTask"]>>[0]): Promise<PreparedRuntimeImageTask | undefined>;
  attach(task: PreparedRuntimeImageTask): void;
  start(): Promise<StartRuntimeTaskResult>;
  beginPreparation(): void;
}

export class GenerateImageUseCase {
  public constructor(
    private readonly dependencies: {
      runtimeTaskRegistry: RuntimeTaskRegistryPort;
      taskAuthority: ImageGenerationTaskAuthorityService;
      taskReconciler?: OwnedTaskReconcilerService;
      createRequestId?: () => string;
      modelCheckpointResolver?: ModelCheckpointResolverPort;
      runtimeCapabilityGuard?: Pick<
        RuntimeCapabilityGuardService,
        "requireCapabilityReady"
      >;
    },
  ) {}

  public async startImageGeneration(request: ImageGenerationRequest, context?: ApplicationRequestContext): Promise<StartRuntimeTaskResult> {
    return this.dependencies.taskReconciler ? this.dependencies.taskReconciler.withLease("image", (lease) => this.startOwned(request, context, lease)) : this.startOwned(request, context);
  }

  /** Inert original foreground owner. Only trusted host composition supplies
   * the additional current-actor fence; it is never transport request data. */
  public prepareOriginalImageGenerationInvocation(raw: ImageGenerationRequest, rawContext: ApplicationRequestContext,
    permission?: RuntimeImageTaskAdmission): HeadlessAutomationInvocation<StartRuntimeTaskResult> | undefined {
    const unavailable = () => new Error("Original image invocation is unavailable.");
    const thisUseCase = this;
    try {
      const request = snapshotBoundedImageGenerationRequest(raw);
      const context = captureOriginalModelData(rawContext, unavailable);
      readStrictPassiveRecord(context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
      if (!isWorkspaceId(context.workspaceId)) throw unavailable();
      const dependencies = this.dependencies, runtime = dependencies.runtimeTaskRegistry, authority = dependencies.taskAuthority;
      const prepare = originalModelMethod(runtime, "prepareImageTask", unavailable);
      if (!prepare) return;
      const runner = originalModelServiceMethod(this, "startOwned", unavailable);
      const canStart = originalModelServiceMethod(authority, "assertCanStart", unavailable);
      const dependencyKeys = ["runtimeTaskRegistry", "taskAuthority", "taskReconciler", "createRequestId", "modelCheckpointResolver", "runtimeCapabilityGuard"] as const;
      const dependenciesBefore = dependencyKeys.map(key => dependencies[key]);
      const callbacks = [
        [authority, "reserve"], [authority, "assertOwned"], [authority, "assertCanStart"],
        ...(dependencies.modelCheckpointResolver ? [[dependencies.modelCheckpointResolver, "resolveCheckpoint"]] : []),
        ...(dependencies.runtimeCapabilityGuard ? [[dependencies.runtimeCapabilityGuard, "requireCapabilityReady"]] : []),
        ...(dependencies.taskReconciler ? [[dependencies.taskReconciler, "withLease"], [dependencies.taskReconciler, "assertAccepting"]] : []),
      ] as readonly (readonly [object, string])[];
      const originals = callbacks.map(([owner, key]) => originalModelServiceMethod(owner, key, unavailable));
      if (permission && types.isProxy(permission)) throw unavailable();
      const supplied = permission && readStrictPassiveRecord(permission, ["assertCurrent", "assertAllowed"]);
      if (supplied && (Object.keys(supplied).length !== 2 || Object.values(supplied).some(fn => typeof fn !== "function" || types.isProxy(fn)))) throw unavailable();
      const structureCurrent = () => {
        if (this.dependencies !== dependencies || dependencyKeys.some((key, index) => dependencies[key] !== dependenciesBefore[index]) ||
            originalModelMethod(runtime, "prepareImageTask", unavailable) !== prepare ||
            originalModelServiceMethod(this, "startOwned", unavailable) !== runner ||
            !callbacks.every(([owner, key], index) => originalModelServiceMethod(owner, key, unavailable) === originals[index])) throw unavailable();
      };
      const current = () => {
        structureCurrent();
        if (permission && supplied) {
          const latest = readStrictPassiveRecord(permission, ["assertCurrent", "assertAllowed"]);
          if (latest.assertCurrent !== supplied.assertCurrent || latest.assertAllowed !== supplied.assertAllowed) throw unavailable();
          const value: unknown = Reflect.apply(supplied.assertCurrent as Function, permission, []);
          if (value !== undefined) {originalModelPositive(() => value); throw unavailable();}
        }
      };
      const admission: RuntimeImageTaskAdmission = Object.freeze({assertCurrent: current, async assertAllowed() {
        current(); await Reflect.apply(canStart, authority, [context.workspaceId]); current();
        if (permission && supplied) {if (await Reflect.apply(supplied.assertAllowed as Function, permission, []) !== undefined) throw unavailable(); current();}
      }});
      let invoked = false, closed = false, unused = false, faulted = false, confirmed = false, preparationEntered = false;
      let child: PreparedRuntimeImageTask | undefined, childMethods: Record<string, unknown> | undefined;
      let observation: Promise<boolean> | undefined;
      const childCall = (key: string): any => {
        if (!child || !childMethods) throw unavailable();
        const latest = readStrictPassiveRecord(child, ["start", "read", "cancel", "isSettled", "refreshSettlement", "releaseUnused"]);
        if (Object.keys(latest).length !== 6 || Object.keys(childMethods).some(key => latest[key] !== childMethods![key])) throw unavailable();
        return Reflect.apply(childMethods[key] as Function, child, []);
      };
      const original: OriginalImageStart = Object.freeze({admission,
        beginPreparation() {preparationEntered = true;},
        async prepare(value: Parameters<NonNullable<RuntimeTaskRegistryPort["prepareImageTask"]>>[0]) {current(); return Reflect.apply(prepare, runtime, [value, admission]);},
        start: async () => childCall("start"),
        attach(value: PreparedRuntimeImageTask) {
          if (child || closed || types.isProxy(value)) {faulted = true; throw unavailable();}
          child = value;
          const fields = readStrictPassiveRecord(value, ["start", "read", "cancel", "isSettled", "refreshSettlement", "releaseUnused"]);
          if (Object.keys(fields).length !== 6 || Object.values(fields).some(fn => typeof fn !== "function" || types.isProxy(fn))) {faulted = true; throw unavailable();}
          childMethods = fields;
        }});
      return Object.freeze({async invoke() {
        if (invoked) throw unavailable(); invoked = true;
        try {
          try {current();} catch {unused = true; throw unavailable();}
          const run = (lease?: ReturnType<OwnedTaskReconcilerService["reserve"]>) => Reflect.apply(runner, thisUseCase, [request, context, lease, undefined, original]);
          return await (dependencies.taskReconciler ? dependencies.taskReconciler.withLease("image", run) : run());
        } finally {
          closed = true;
          if (!preparationEntered && !child) unused = true;
          if (child && childMethods) {try {childCall("releaseUnused");} catch {faulted = true;}}
        }
      }, isSettled() {
        if (confirmed) return Promise.resolve(true);
        if (!invoked || !closed || faulted) return Promise.resolve(false);
        if (unused) {confirmed = true; return Promise.resolve(true);}
        if (!child || !childMethods) return Promise.resolve(false);
        if (observation) return observation;
        observation = Promise.resolve().then(async () => {
          try {
            structureCurrent(); await childCall("refreshSettlement"); structureCurrent();
            if (originalModelPositive(() => childCall("isSettled"))) confirmed = true;
          } catch {faulted = true;}
          return confirmed;
        }).finally(() => {observation = undefined;}); return observation;
      }});
    } catch {return;}
  }

  /** Only a trusted approved-plan owner may supply this internal capability.
   * It is not decoded from transport DTOs. Accepted runtime ownership survives
   * later permission withdrawal; public disclosure is checked by its own owner. */
  public async startApprovedImageGeneration(request: ImageGenerationRequest, context: ApplicationRequestContext,
    admission: ApprovedImageGenerationAdmission): Promise<StartRuntimeTaskResult> {
    const denied = () => new Error("Approved image generation is unavailable.");
    const keys = ["isCurrent", "authorize", "resolveCheckpoint"];
    let captured: Record<string, unknown>;
    try {
      if (types.isProxy(admission)) throw denied();
      captured = readStrictPassiveRecord(admission, keys);
      if (keys.some(key => typeof captured[key] !== "function" || types.isProxy(captured[key]))) throw denied();
    } catch {throw denied();}
    const current = () => {
      try {
        const same = () => {
          const now = readStrictPassiveRecord(admission, keys);
          return keys.every(key => now[key] === captured[key]);
        };
        if (!same()) return false;
        const value: unknown = (captured.isCurrent as () => boolean).call(admission);
        if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
        return value === true && same();
      } catch {return false;}
    };
    const assertCurrent = () => {if (!current()) throw denied();};
    const authorize = async () => {
      if (!current()) throw denied();
      let allowed = false;
      try {allowed = await (captured.authorize as () => Promise<boolean>).call(admission) === true;} catch {}
      if (!allowed || !current()) throw denied();
    };
    const fence: ApprovedImageGenerationFence = Object.freeze({authorize, assertCurrent});
    // Detach caller data before the first policy wait, including workspace scope.
    const boundedRequest = snapshotBoundedImageGenerationRequest(request);
    const pinnedContext = Object.freeze({workspaceId: context.workspaceId, organizationId: context.organizationId,
      principalId: context.principalId, requestId: context.requestId, correlationId: context.correlationId});
    const resolver: ModelCheckpointResolverPort = {resolveCheckpoint: async selected => {
      await authorize(); assertCurrent();
      let value: Record<string, unknown>;
      try {
        const result = await (captured.resolveCheckpoint as ApprovedImageGenerationAdmission["resolveCheckpoint"])
          .call(admission, Object.freeze({...selected}), fence);
        if (types.isProxy(result)) throw denied();
        value = readStrictPassiveRecord(result, ["checkpoint"]);
      } catch {throw denied();}
      await authorize(); assertCurrent();
      const checkpoint = value.checkpoint;
      if (typeof checkpoint !== "string" || checkpoint.length > 240 ||
          !/^[A-Za-z0-9][A-Za-z0-9._-]*\.safetensors$/.test(checkpoint) || checkpoint.includes("..")) throw denied();
      return {checkpoint};
    }};
    await authorize(); assertCurrent();
    const start = (lease?: ReturnType<OwnedTaskReconcilerService["reserve"]>) =>
      this.startOwned(boundedRequest, pinnedContext, lease, {fence, resolver});
    return this.dependencies.taskReconciler ? this.dependencies.taskReconciler.withLease("image", start) : start();
  }

  private async startOwned(
    request: ImageGenerationRequest,
    context?: ApplicationRequestContext,
    lifecycle?: ReturnType<OwnedTaskReconcilerService["reserve"]>,
    approved?: {fence: ApprovedImageGenerationFence; resolver: ModelCheckpointResolverPort},
    original?: OriginalImageStart,
  ): Promise<StartRuntimeTaskResult> {
    const workspaceId = context?.workspaceId;
    const organizationId = context?.organizationId;
    if (!isWorkspaceId(workspaceId)) {
      throw new Error("Workspace id is required for image generation.");
    }
    request = snapshotBoundedImageGenerationRequest(request);

    if (approved) {await approved.fence.authorize(); approved.fence.assertCurrent();}
    if (original) {await original.admission.assertAllowed(); original.admission.assertCurrent();}

    const taskRequestId = this.dependencies.createRequestId?.() ?? randomUUID();
    const ownership = await this.dependencies.taskAuthority.reserve(taskRequestId, workspaceId);
    try {
    if (approved) {await approved.fence.authorize(); approved.fence.assertCurrent();}
    if (original) {await original.admission.assertAllowed(); original.admission.assertCurrent();}
    original?.beginPreparation();
    const resolvedModel =
      await (approved?.resolver ?? this.dependencies.modelCheckpointResolver)?.resolveCheckpoint({
        selectedModel: request.model,
        workspaceId,
        taskTag: "text-to-image",
      });
    const { runtimeDeviceMode: _ignoredRuntimeDeviceMode, ...safeEngineHints } =
      request.engineHints ?? {};
    const boundedRequest = {
      ...request,
      ...(Object.keys(safeEngineHints).length > 0
        ? { engineHints: safeEngineHints }
        : { engineHints: undefined }),
    };
    const payload = resolvedModel?.checkpoint
      ? { ...boundedRequest, model: resolvedModel.checkpoint }
      : boundedRequest;

    this.dependencies.taskReconciler?.assertAccepting();
    if (approved) {await approved.fence.authorize(); approved.fence.assertCurrent();}
    if (original) {await original.admission.assertAllowed(); original.admission.assertCurrent();}
    await this.dependencies.runtimeCapabilityGuard?.requireCapabilityReady(
      "image-generation",
    );

    if (approved) {
      await approved.fence.authorize(); approved.fence.assertCurrent();
      this.dependencies.taskReconciler?.assertAccepting();
    }

    const taskRequest = {
      taskType: TaskType.IMAGE_GENERATION,
      payload,
      requestId: taskRequestId,
      workspaceId,
      metadata: { workspaceId, ...(organizationId ? { organizationId } : {}) },
    };
    let result: StartRuntimeTaskResult;
    if (original) {
      await original.admission.assertAllowed(); original.admission.assertCurrent();
      const task = await original.prepare(taskRequest);
      if (!task) throw new Error("Original image runtime preparation is unavailable.");
      original.attach(task);
      await original.admission.assertAllowed(); original.admission.assertCurrent();
      result = await original.start();
    } else result = await this.dependencies.runtimeTaskRegistry.startTask(taskRequest);

    if (result.requestId !== taskRequestId) throw new Error("Image generation task acceptance identity is invalid.");
    ownership.accept();
    lifecycle?.start(async () => {
      // Internal cleanup observes only the accepted request; it does not publish
      // image assets or depend on a renderer retaining current write authority.
      const record = await this.dependencies.runtimeTaskRegistry.getTaskStatus(taskRequestId);
      return !("recordType" in record) && record.requestId === taskRequestId && record.taskType === TaskType.IMAGE_GENERATION &&
        record.workspaceId === workspaceId && (record.status === "succeeded" || record.status === "failed" || record.status === "cancelled");
    }, () => this.dependencies.runtimeTaskRegistry.cancelTask(taskRequestId), async () => {});
    return result;
    } catch (error) { ownership.release(); lifecycle?.release(); throw error; }
  }

  public async readImageGeneration(
    requestId: string,
    context?: ApplicationRequestContext,
  ): Promise<RuntimeTaskStatusRecord> {
    const workspaceId = context?.workspaceId;
    await this.dependencies.taskAuthority.assertOwned(requestId, workspaceId, "read");
    const record = await this.dependencies.runtimeTaskRegistry.getTaskStatus(requestId);
    if (!("recordType" in record) && (record.requestId !== requestId || record.workspaceId !== workspaceId || record.taskType !== TaskType.IMAGE_GENERATION)) throw new Error("Image generation task was not found in this workspace.");
    return record;
  }

  public async cancelImageGeneration(
    requestId: string,
    context?: ApplicationRequestContext,
  ): Promise<CancelRuntimeTaskResult> {
    await this.dependencies.taskAuthority.assertOwned(requestId, context?.workspaceId, "write");
    return this.dependencies.runtimeTaskRegistry.cancelTask(requestId);
  }
}
