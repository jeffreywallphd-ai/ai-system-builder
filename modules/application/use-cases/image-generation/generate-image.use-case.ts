import { randomUUID } from "node:crypto";
import {types} from "node:util";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import type {ApprovedImageGenerationAdmission, ApprovedImageGenerationFence, ApprovedImageGenerationInvocation, ApprovedImageTaskObservationAdmission, InstalledImageTaskPreparationPort} from "../../ports/image/approved-image-generation.port";
import {prepareOriginalApprovedImageTaskObservation} from "./prepare-approved-image-task-observation";
import {prepareOriginalApprovedImageOutputReview} from "./prepare-approved-image-output-review";
import type {ApprovedImageOutputReviewAdmission, OriginalApprovedImageOutputReviewResult} from "../../ports/image/approved-image-output-review.port";
import type {GeneratedImageOutputInspectionPort} from "../../ports/image/approved-generated-image-output-read.port";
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
import {captureOriginalModelData, observeOriginalModelPromise, originalModelMethod, originalModelServiceMethod} from "../model/original-model-task-support";

import type { ApplicationRequestContext } from "../../ports";

interface OriginalImageStart {
  readonly admission: RuntimeImageTaskAdmission;
  readonly resolver?: ModelCheckpointResolverPort;
  readonly outputReviewRequired: boolean;
  prepare(request: Parameters<NonNullable<RuntimeTaskRegistryPort["prepareImageTask"]>>[0]): Promise<{value: unknown}>;
  attach(task: PreparedRuntimeImageTask): void;
  start(): Promise<{value: unknown}>;
  beginPreparation(): void;
}

export class GenerateImageUseCase {
  private readonly outputReviews = new WeakMap<object, (admission: ApprovedImageOutputReviewAdmission) =>
    HeadlessAutomationInvocation<OriginalApprovedImageOutputReviewResult> | undefined>();
  public constructor(
    private readonly dependencies: {
      runtimeTaskRegistry: RuntimeTaskRegistryPort;
      installedImageTaskPreparation?: InstalledImageTaskPreparationPort;
      generatedImageOutputInspection?: GeneratedImageOutputInspectionPort;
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
    return this.prepareOriginalImageInvocation(raw, rawContext, permission);
  }

  /** Private approved-plan capability. Preparation is inert; the original
   * runtime handle still owns dispatch, cancellation and physical settlement. */
  public prepareApprovedImageGenerationInvocation(raw: ImageGenerationRequest, rawContext: ApplicationRequestContext,
    admission: ApprovedImageGenerationAdmission): ApprovedImageGenerationInvocation | undefined {
    try {
      const {fence, resolver, sourceSettled} = this.captureApprovedImageAdmission(admission);
      const original = this.prepareOriginalImageInvocation(raw, rawContext,
        Object.freeze({assertCurrent: fence.assertCurrent, assertAllowed: fence.authorize}), resolver, true, sourceSettled);
      return original?.prepareObservation ? original as ApprovedImageGenerationInvocation : undefined;
    } catch {return;}
  }

  /** Match only a live original capability created on this application owner.
   * Accepted IDs or serialized metadata cannot recreate this weak association. */
  public prepareApprovedImageOutputReview(original: ApprovedImageGenerationInvocation,
    admission: ApprovedImageOutputReviewAdmission): HeadlessAutomationInvocation<OriginalApprovedImageOutputReviewResult> | undefined {
    try {return this.outputReviews.get(original)?.(admission);} catch {return;}
  }

  private prepareOriginalImageInvocation(raw: ImageGenerationRequest, rawContext: ApplicationRequestContext,
    permission?: RuntimeImageTaskAdmission, resolver?: ModelCheckpointResolverPort, outputReviewRequired = false, sourceSettled?: () => boolean):
      (HeadlessAutomationInvocation<StartRuntimeTaskResult> & Partial<Pick<ApprovedImageGenerationInvocation, "prepareObservation">>) | undefined {
    const unavailable = () => new Error("Original image invocation is unavailable.");
    const thisUseCase = this;
    try {
      let request: ImageGenerationRequest | undefined = snapshotBoundedImageGenerationRequest(raw);
      const context = captureOriginalModelData(rawContext, unavailable);
      readStrictPassiveRecord(context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
      if (!isWorkspaceId(context.workspaceId)) throw unavailable();
      const dependencies = this.dependencies, runtime = dependencies.runtimeTaskRegistry, authority = dependencies.taskAuthority;
      const outputInspector = outputReviewRequired ? dependencies.generatedImageOutputInspection : undefined;
      const prepareInspection = outputInspector && originalModelMethod(outputInspector, "prepareInspection", unavailable);
      if (outputInspector && !prepareInspection) return;
      const outputShape = outputReviewRequired && request.width !== undefined && request.height !== undefined && request.numImages !== undefined
        ? Object.freeze({width: request.width, height: request.height, count: request.numImages}) : undefined;
      const preparation = outputReviewRequired ? dependencies.installedImageTaskPreparation : runtime;
      const prepare = preparation && originalModelMethod(preparation, "prepareImageTask", unavailable);
      if (!prepare) return;
      const runner = originalModelServiceMethod(this, "startOwned", unavailable);
      const canStart = originalModelServiceMethod(authority, "assertCanStart", unavailable);
      const readTask = outputReviewRequired ? originalModelMethod(runtime, "getTaskStatus", unavailable) : undefined;
      const cancelTask = outputReviewRequired ? originalModelMethod(runtime, "cancelTask", unavailable) : undefined;
      const assertOwned = outputReviewRequired ? originalModelServiceMethod(authority, "assertOwned", unavailable) : undefined;
      if (outputReviewRequired && (!readTask || !cancelTask || !assertOwned)) return;
      const dependencyKeys = ["runtimeTaskRegistry", "installedImageTaskPreparation", "taskAuthority", "taskReconciler", "createRequestId", "modelCheckpointResolver", "runtimeCapabilityGuard",
        ...(outputReviewRequired ? ["generatedImageOutputInspection"] as const : [])] as const;
      const dependenciesBefore = dependencyKeys.map(key => dependencies[key]);
      const callbacks = [
        [authority, outputReviewRequired ? "reserveForOutputReview" : "reserve"], [authority, "assertOwned"], [authority, "assertCanStart"],
        ...(outputReviewRequired ? [[runtime, "getTaskStatus"], [runtime, "cancelTask"]] : []),
        ...(outputInspector ? [[outputInspector, "prepareInspection"]] : []),
        ...(dependencies.modelCheckpointResolver ? [[dependencies.modelCheckpointResolver, "resolveCheckpoint"]] : []),
        ...(resolver ? [[resolver, "resolveCheckpoint"]] : []),
        ...(dependencies.runtimeCapabilityGuard ? [[dependencies.runtimeCapabilityGuard, "requireCapabilityReady"]] : []),
        ...(dependencies.taskReconciler ? [[dependencies.taskReconciler, "withLease"], [dependencies.taskReconciler, "assertAccepting"]] : []),
      ] as readonly (readonly [object, string])[];
      const originals = callbacks.map(([owner, key]) => originalModelServiceMethod(owner, key, unavailable));
      if (permission && types.isProxy(permission)) throw unavailable();
      const supplied = permission && readStrictPassiveRecord(permission, ["assertCurrent", "assertAllowed"]);
      if (supplied && (Object.keys(supplied).length !== 2 || Object.values(supplied).some(fn => typeof fn !== "function" || types.isProxy(fn)))) throw unavailable();
      const structureCurrent = () => {
        if (this.dependencies !== dependencies || dependencyKeys.some((key, index) => dependencies[key] !== dependenciesBefore[index]) ||
            originalModelMethod(preparation!, "prepareImageTask", unavailable) !== prepare ||
            originalModelServiceMethod(this, "startOwned", unavailable) !== runner ||
            !callbacks.every(([owner, key], index) => originalModelServiceMethod(owner, key, unavailable) === originals[index])) throw unavailable();
      };
      const current = () => {
        structureCurrent();
        if (permission && supplied) {
          const latest = readStrictPassiveRecord(permission, ["assertCurrent", "assertAllowed"]);
          if (latest.assertCurrent !== supplied.assertCurrent || latest.assertAllowed !== supplied.assertAllowed) throw unavailable();
          const value: unknown = Reflect.apply(supplied.assertCurrent as Function, permission, []);
          if (value !== undefined) {observeOriginalModelPromise(value, () => undefined, () => undefined); throw unavailable();}
        }
        structureCurrent();
      };
      const admission: RuntimeImageTaskAdmission = Object.freeze({assertCurrent: current, async assertAllowed() {
        current(); await Reflect.apply(canStart, authority, [context.workspaceId]); current();
        if (permission && supplied) {if (await Reflect.apply(supplied.assertAllowed as Function, permission, []) !== undefined) throw unavailable(); current();}
      }});
      let invoked = false, closed = false, unused = false, faulted = false, confirmed = false, preparationEntered = false, runtimePreparationEntered = false;
      let acceptedRequestId: string | undefined;
      let child: PreparedRuntimeImageTask | undefined, childMethods: Record<string, unknown> | undefined;
      let observation: Promise<boolean> | undefined;
      const observe = (value: unknown) => {
        const pending = observeOriginalModelPromise(value, result => ({value: result}), () => {throw unavailable();});
        if (!pending || Object.getOwnPropertyDescriptor(value, "then")) {
          faulted = true;
          if (pending) void Promise.prototype.then.call(pending, undefined, () => {});
          throw unavailable();
        }
        return pending as Promise<{value: unknown}>;
      };
      const booleanResult = (value: unknown) => {
        if (typeof value === "boolean") return value;
        faulted = true; observeOriginalModelPromise(value, () => undefined, () => undefined); return false;
      };
      const childCall = (key: string): any => {
        if (!child || !childMethods) throw unavailable();
        const latest = readStrictPassiveRecord(child, ["start", "read", "cancel", "isSettled", "refreshSettlement", "releaseUnused"]);
        if (Object.keys(latest).length !== 6 || Object.keys(childMethods).some(key => latest[key] !== childMethods![key])) throw unavailable();
        return Reflect.apply(childMethods[key] as Function, child, []);
      };
      const original: OriginalImageStart = Object.freeze({admission, outputReviewRequired, ...(resolver ? {resolver} : {}),
        beginPreparation() {preparationEntered = true;},
        prepare(value: Parameters<NonNullable<RuntimeTaskRegistryPort["prepareImageTask"]>>[0]) {
          current(); runtimePreparationEntered = true;
          return observe(Reflect.apply(prepare, preparation, [value, admission]));
        },
        start: () => observe(childCall("start")),
        attach(value: PreparedRuntimeImageTask) {
          if (child || closed || types.isProxy(value)) {faulted = true; throw unavailable();}
          child = value;
          const fields = readStrictPassiveRecord(value, ["start", "read", "cancel", "isSettled", "refreshSettlement", "releaseUnused"]);
          if (Object.keys(fields).length !== 6 || Object.values(fields).some(fn => typeof fn !== "function" || types.isProxy(fn))) {faulted = true; throw unavailable();}
          childMethods = fields;
        }});
      const preparedOriginal = Object.freeze({async invoke() {
        if (invoked) throw unavailable(); invoked = true;
        const selectedRequest = request; request = undefined;
        try {
          try {current();} catch {unused = true; throw unavailable();}
          if (!selectedRequest) throw unavailable();
          const run = (lease?: ReturnType<OwnedTaskReconcilerService["reserve"]>) => Reflect.apply(runner, thisUseCase, [selectedRequest, context, lease, undefined, original]);
          const result = await (dependencies.taskReconciler ? dependencies.taskReconciler.withLease("image", run) : run());
          if (outputReviewRequired) {
            const accepted = captureOriginalModelData(result, unavailable);
            const metadata = accepted && typeof accepted === "object" && Object.getOwnPropertyDescriptor(accepted, "metadata");
            const workspace = metadata && "value" in metadata && metadata.value && typeof metadata.value === "object"
              && Object.getOwnPropertyDescriptor(metadata.value, "workspaceId");
            if (typeof accepted.requestId === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(accepted.requestId) && !hasKnownPassiveCredential(accepted.requestId) &&
                (accepted.status === "queued" || accepted.status === "running") && workspace && "value" in workspace && workspace.value === context.workspaceId)
              acceptedRequestId = accepted.requestId;
          }
          return result;
        } finally {
          closed = true;
          if (!preparationEntered && !child) unused = true;
          if (child && childMethods) {try {booleanResult(childCall("releaseUnused"));} catch {faulted = true;}}
        }
      }, ...(outputReviewRequired ? {prepareObservation(action: "read" | "cancel", admission: ApprovedImageTaskObservationAdmission) {
        try {
          structureCurrent();
          if (!invoked || !closed || faulted || !acceptedRequestId) return;
          const requestId = acceptedRequestId;
          return prepareOriginalApprovedImageTaskObservation({requestId, workspaceId: context.workspaceId!, action, admission,
            source: Object.freeze({assertCurrent: structureCurrent,
              assertOwned: (operation: "read" | "cancel") => Reflect.apply(assertOwned!, authority, [requestId, context.workspaceId, operation === "read" ? "read" : "write"]),
              read: () => Reflect.apply(readTask!, runtime, [requestId]), cancel: () => Reflect.apply(cancelTask!, runtime, [requestId])})});
        } catch {return;}
      }} : {}), isSettled() {
        if (confirmed) return Promise.resolve(true);
        if (!invoked || !closed || faulted) return Promise.resolve(false);
        if (unused) {confirmed = true; return Promise.resolve(true);}
        if (!runtimePreparationEntered && !child && sourceSettled) {
          try {structureCurrent(); const settled = sourceSettled(); structureCurrent(); if (settled) confirmed = true;}
          catch {faulted = true;}
          return Promise.resolve(confirmed);
        }
        if (!child || !childMethods) return Promise.resolve(false);
        if (observation) return observation;
        observation = Promise.resolve().then(async () => {
          try {
            structureCurrent(); booleanResult((await observe(childCall("refreshSettlement"))).value); structureCurrent();
            if (!faulted && booleanResult(childCall("isSettled"))) confirmed = true;
          } catch {faulted = true;}
          return confirmed;
        }).finally(() => {observation = undefined;}); return observation;
      }});
      if (outputReviewRequired && outputInspector && prepareInspection && outputShape) {
        this.outputReviews.set(preparedOriginal, admission => {
          try {
            structureCurrent();
            if (!invoked || !closed || faulted || !acceptedRequestId) return;
            const requestId = acceptedRequestId;
            return prepareOriginalApprovedImageOutputReview({requestId, workspaceId: context.workspaceId!, ...outputShape, admission,
              source: Object.freeze({assertCurrent: structureCurrent,
                assertOwned: () => Reflect.apply(assertOwned!, authority, [requestId, context.workspaceId, "read"]),
                read: () => Reflect.apply(readTask!, runtime, [requestId]),
                prepareInspection: (target, authority) => Reflect.apply(prepareInspection, outputInspector, [target, authority])})});
          } catch {return;}
        });
      }
      return preparedOriginal;
    } catch {return;}
  }

  /** Only a trusted approved-plan owner may supply this internal capability.
   * It is not decoded from transport DTOs. Accepted runtime ownership survives
   * later permission withdrawal; public disclosure is checked by its own owner. */
  public async startApprovedImageGeneration(request: ImageGenerationRequest, context: ApplicationRequestContext,
    admission: ApprovedImageGenerationAdmission): Promise<StartRuntimeTaskResult> {
    const {fence, resolver} = this.captureApprovedImageAdmission(admission);
    // Detach caller data before the first policy wait, including workspace scope.
    const boundedRequest = snapshotBoundedImageGenerationRequest(request);
    const pinnedContext = Object.freeze({workspaceId: context.workspaceId, organizationId: context.organizationId,
      principalId: context.principalId, requestId: context.requestId, correlationId: context.correlationId});
    await fence.authorize(); fence.assertCurrent();
    const start = (lease?: ReturnType<OwnedTaskReconcilerService["reserve"]>) =>
      this.startOwned(boundedRequest, pinnedContext, lease, {fence, resolver});
    return this.dependencies.taskReconciler ? this.dependencies.taskReconciler.withLease("image", start) : start();
  }

  /** Capture trusted methods without calling policy, resolver or runtime. */
  private captureApprovedImageAdmission(admission: ApprovedImageGenerationAdmission) {
    const denied = () => new Error("Approved image generation is unavailable.");
    const methodKeys = ["isCurrent", "authorize", "resolveCheckpoint"];
    const keys = [...methodKeys, "originalCheckpointSource"];
    let captured: Record<string, unknown>;
    try {
      if (types.isProxy(admission)) throw denied();
      captured = readStrictPassiveRecord(admission, keys);
      if (methodKeys.some(key => typeof captured[key] !== "function" || types.isProxy(captured[key]))) throw denied();
    } catch {throw denied();}
    const source = captured.originalCheckpointSource;
    const sourceKeys = ["resolveCheckpoint", "isResolutionSettled"];
    const sourceFields = source === undefined ? undefined : (() => {
      if (!source || typeof source !== "object" || types.isProxy(source)) throw denied();
      const fields = readStrictPassiveRecord(source, sourceKeys);
      if (Object.keys(fields).length !== 2 || fields.resolveCheckpoint !== captured.resolveCheckpoint ||
          sourceKeys.some(key => typeof fields[key] !== "function" || types.isProxy(fields[key]))) throw denied();
      return fields;
    })();
    let sourceFault = false, samplingSource = false;
    const sourceSettled = sourceFields ? () => {
      if (sourceFault || samplingSource) {sourceFault = true; return false;}
      samplingSource = true;
      try {
        const same = () => {
          const now = readStrictPassiveRecord(admission, keys), pair = readStrictPassiveRecord(source, sourceKeys);
          return now.originalCheckpointSource === source && now.resolveCheckpoint === captured.resolveCheckpoint &&
            Object.keys(pair).length === 2 && sourceKeys.every(key => pair[key] === sourceFields[key]);
        };
        if (!same()) throw denied();
        const result: unknown = Reflect.apply(sourceFields.isResolutionSettled as Function, source, []);
        if (typeof result !== "boolean") {observeOriginalModelPromise(result, () => undefined, () => undefined); throw denied();}
        if (!same()) throw denied();
        return !sourceFault && result;
      } catch {sourceFault = true; return false;}
      finally {samplingSource = false;}
    } : undefined;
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
    const resolver: ModelCheckpointResolverPort = Object.freeze({resolveCheckpoint: async (selected: Parameters<ModelCheckpointResolverPort["resolveCheckpoint"]>[0]) => {
      await authorize(); assertCurrent();
      let value: Record<string, unknown>;
      try {
        let raw: ReturnType<ApprovedImageGenerationAdmission["resolveCheckpoint"]>;
        try {raw = (captured.resolveCheckpoint as ApprovedImageGenerationAdmission["resolveCheckpoint"])
          .call(admission, Object.freeze({...selected}), fence);}
        catch {if (sourceFields) sourceFault = true; throw denied();}
        const pending = sourceFields && observeOriginalModelPromise(raw, value => ({value}), () => {throw denied();});
        if (sourceFields && (!pending || Object.getOwnPropertyDescriptor(raw, "then"))) {
          sourceFault = true;
          if (pending) void Promise.prototype.then.call(pending, undefined, () => {});
          throw denied();
        }
        const result = sourceFields ? ((await pending) as {value: unknown}).value : await raw;
        if (types.isProxy(result)) throw denied();
        value = readStrictPassiveRecord(result, ["checkpoint"]);
      } catch {throw denied();}
      await authorize(); assertCurrent();
      const checkpoint = value.checkpoint;
      if (typeof checkpoint !== "string" || checkpoint.length > 240 ||
          !/^[A-Za-z0-9][A-Za-z0-9._-]*\.safetensors$/.test(checkpoint) || checkpoint.includes("..")) throw denied();
      return {checkpoint};
    }});
    return Object.freeze({fence, resolver, sourceSettled});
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
    const ownership = await (original?.outputReviewRequired
      ? this.dependencies.taskAuthority.reserveForOutputReview(taskRequestId, workspaceId)
      : this.dependencies.taskAuthority.reserve(taskRequestId, workspaceId));
    try {
    if (approved) {await approved.fence.authorize(); approved.fence.assertCurrent();}
    if (original) {await original.admission.assertAllowed(); original.admission.assertCurrent();}
    original?.beginPreparation();
    const resolvedModel =
      await (approved?.resolver ?? original?.resolver ?? this.dependencies.modelCheckpointResolver)?.resolveCheckpoint({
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
    // The mandatory installed-only producer owns managed admission and native
    // health at its actual Start. The ordinary guard can activate/install.
    if (!original?.outputReviewRequired) await this.dependencies.runtimeCapabilityGuard?.requireCapabilityReady("image-generation");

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
      const task = (await original.prepare(taskRequest)).value as PreparedRuntimeImageTask | undefined;
      if (!task) throw new Error("Original image runtime preparation is unavailable.");
      original.attach(task);
      await original.admission.assertAllowed(); original.admission.assertCurrent();
      result = captureOriginalModelData((await original.start()).value, () => new Error("Original image invocation is unavailable.")) as StartRuntimeTaskResult;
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
