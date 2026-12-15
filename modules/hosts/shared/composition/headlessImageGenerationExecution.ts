import {isDeepStrictEqual, types} from "node:util";
import {GenerateImageUseCase} from "../../../application/use-cases/image-generation/generate-image.use-case";
import {prepareHeadlessImageCheckpointRequest} from "../../../application/use-cases/image-generation/prepare-headless-image-request";
import type {ApprovedImageGenerationAdmission} from "../../../application/ports/image/approved-image-generation.port";
import {originalModelMethod, originalModelServiceMethod, observeOriginalModelPromise} from "../../../application/use-cases/model/original-model-task-support";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {createStructuredApprovedImageStep, type ApprovedImageStepPolicy, type ApprovedImageStepMetadata} from "../../../adapters/persistence/system-builder/headlessApprovedImageStep";
import {createStructuredHeadlessImageTaskStore, type HeadlessImageTaskEffect} from "../../../adapters/persistence/system-builder/createStructuredHeadlessImageTaskStore";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import type {OriginalModelInvocationCapture} from "./originalModelInvocationScope";
import type {OwnedSystemTestPlanSteps} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import type {RetainedApprovedImageTask} from "./headlessImageGenerationTaskControls";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";

export interface ApprovedImageRuntimeOwner {
  readonly generation: GenerateImageUseCase;
  readonly admission: ApprovedImageGenerationAdmission;
}
export type ApprovedImageExecutionResult = {readonly kind: "denied" | "other" | "unconfirmed" | "capacity" | "not-started"}
  | {readonly kind: "started" | "replayed"; readonly taskId: string; readonly nativeRequestId: string; readonly effect: HeadlessImageTaskEffect};
const unavailable = () => new Error("Original approved image execution is unavailable.");
const originalPreparation = GenerateImageUseCase.prototype.prepareApprovedImageGenerationInvocation;
const contextFields = ["organizationId", "principalId", "workspaceId"];

/** Private shared execution, not a tool or an alternate model lane. The host
 * supplies its existing active original invocation capture. Its resolver must
 * return the original application owner without initializing/starting features.
 * Public controls, publication and exact image import remain separate owners. */
export function composeApprovedImageGenerationExecution(options: {
  readonly documents: StructuredDocumentStore; readonly rootDirectory: string;
  readonly authorize: ApprovedImageStepPolicy; readonly prepare: ApprovedImageStepMetadata;
  readonly getRuntime: (effect: HeadlessImageTaskEffect, isCurrent: () => boolean) => Promise<ApprovedImageRuntimeOwner | undefined>;
  readonly originals: Pick<OriginalModelInvocationCapture, "retainOriginalInvocation">;
  readonly now?: () => number; readonly systemTests?: OwnedSystemTestPlanSteps;
}) {
  if (types.isProxy(options)) throw unavailable();
  const keys = ["documents", "rootDirectory", "authorize", "prepare", "getRuntime", "originals", "now", "systemTests"];
  const values = readStrictPassiveRecord(options, keys);
  const documents = options.documents, transaction = originalModelMethod(documents, "runInOwnedTransaction", unavailable);
  const authorize = originalModelMethod(options, "authorize", unavailable), prepare = originalModelMethod(options, "prepare", unavailable),
    getRuntime = originalModelMethod(options, "getRuntime", unavailable),
    originals = values.originals as Pick<OriginalModelInvocationCapture, "retainOriginalInvocation">,
    retain = originalModelMethod(originals, "retainOriginalInvocation", unavailable),
    suppliedClock = values.now === undefined ? undefined : originalModelMethod(options, "now", unavailable);
  if (!transaction || !authorize || !prepare || !getRuntime || !retain || values.now !== undefined && !suppliedClock) throw unavailable();
  const clock = suppliedClock ?? Date.now;
  let closed = false;
  const starts = new Set<Promise<ApprovedImageExecutionResult>>();
  // Same existing 1024-task ceiling as ImageGenerationTaskAuthorityService.
  // Keep unknown slots and original capabilities; never evict ownership to
  // make room. Replayed metadata cannot reconstruct a missing live slot.
  const retainedTasks = new Map<string, RetainedApprovedImageTask | undefined>();
  let reservations = 0;
  const structure = () => {
    const row = readStrictPassiveRecord(options, keys);
    if (Object.keys(row).length !== Object.keys(values).length || Object.keys(values).some(key => row[key] !== values[key]) ||
        originalModelMethod(options, "authorize", unavailable) !== authorize || originalModelMethod(options, "prepare", unavailable) !== prepare ||
        originalModelMethod(options, "getRuntime", unavailable) !== getRuntime || originalModelMethod(originals, "retainOriginalInvocation", unavailable) !== retain ||
        originalModelMethod(documents, "runInOwnedTransaction", unavailable) !== transaction ||
        suppliedClock && originalModelMethod(options, "now", unavailable) !== suppliedClock) throw unavailable();
  };
  const now = () => {structure(); const value: unknown = Reflect.apply(clock, options, []);
    if (!Number.isSafeInteger(value) || (value as number) < 0) {observeOriginalModelPromise(value, () => undefined, () => undefined); throw unavailable();}
    structure(); return value as number;};
  const stepOwner = createStructuredApprovedImageStep({documents: options.documents, rootDirectory: options.rootDirectory, now,
    authorize: (...args) => Reflect.apply(authorize, options, args), prepare: (...args) => Reflect.apply(prepare, options, args),
    ...(options.systemTests ? {systemTests: options.systemTests} : {})});
  async function dispatch(raw: unknown, transient: unknown, check: () => boolean): Promise<ApprovedImageExecutionResult> {
    let live = true, deadline: number | undefined;
    let reserved = false;
    const current = () => {try {
      structure(); if (closed || !live || typeof check !== "function" || types.isProxy(check)) return live = false;
      // A supplied clock can withdraw the caller. Read it before the final
      // business fence, then recheck structure and local closure afterwards.
      const timely = deadline === undefined || now() < deadline;
      if (!timely || closed || !live) return live = false;
      const result: unknown = check();
      if (result !== true) {observeOriginalModelPromise(result, () => undefined, () => undefined); return live = false;}
      structure(); return live = !closed && live;
    } catch {return live = false;}};
    const native = async <T>(raw: unknown, unobserved: () => void = () => {}): Promise<{value: T}> => {
      const pending = observeOriginalModelPromise(raw, value => ({ok: true, value}), () => ({ok: false}));
      if (!pending || Object.getOwnPropertyDescriptor(raw, "then")) {
        unobserved(); if (pending) void Promise.prototype.then.call(pending, undefined, () => {});
        throw unavailable();
      }
      const box = await pending as {ok: boolean; value?: unknown}; if (!box.ok) throw unavailable(); return {value: box.value as T};
    };
    try {
      if (!current()) return {kind: "denied"};
      const selected = await stepOwner.read(raw, current);
      if (selected.kind === "denied" || selected.kind === "other") return {kind: selected.kind};
      deadline = selected.expiresAt; if (!current()) return {kind: "denied"};
      const effect = selected.effect;
      if (selected.state.kind === "accepted") return {kind: "replayed", effect, taskId: selected.state.taskId, nativeRequestId: selected.state.nativeRequestId};
      if (selected.state.kind === "not-started" || selected.state.kind === "unconfirmed") return {kind: selected.state.kind};
      if (types.isProxy(transient)) return {kind: "denied"};
      let text: Record<string, unknown>;
      try {text = readStrictPassiveRecord(transient, ["prompt", "negativePrompt"]);} catch {return {kind: "denied"};}
      const {checkpointReference, ...intent} = effect.request.input;
      const bound = prepareHeadlessImageCheckpointRequest({plan: {...effect.request, input: intent}, ...text}, effect.target.hostIncarnationId, checkpointReference);
      if (!bound.ok || !isDeepStrictEqual(bound.prepared.checkpointReference, checkpointReference) || !current()) return {kind: "denied"};
      const tasks = createStructuredHeadlessImageTaskStore({documents: options.documents, now,
        async authorize(owner, actual) {return (await stepOwner.authorize(owner, actual, current)).ok;},
        prepare: (owner, actual, check) => stepOwner.prepare(owner, actual, () => current() && check())});
      if (retainedTasks.size + reservations >= 1024) return {kind: "capacity"};
      reservations++; reserved = true;
      const issue = await tasks.begin(effect, current);
      if (issue.kind === "new") retainedTasks.set(issue.taskId, undefined);
      reservations--; reserved = false;
      if (issue.kind === "accepted") return current() ? {kind: "replayed", effect, taskId: issue.taskId, nativeRequestId: issue.nativeRequestId} : {kind: "denied"};
      if (issue.kind !== "new") return {kind: issue.kind};
      const resolved = (await native<unknown>(Reflect.apply(getRuntime!, options, [effect, current]))).value;
      if (!resolved) return {kind: "unconfirmed"};
      if (types.isProxy(resolved)) return {kind: "unconfirmed"};
      const runtime = readStrictPassiveRecord(resolved, ["generation", "admission"]);
      const generation = runtime.generation as GenerateImageUseCase, admission = runtime.admission as ApprovedImageGenerationAdmission;
      if (Object.keys(runtime).length !== 2 || !generation || types.isProxy(generation) ||
          Object.getPrototypeOf(generation) !== GenerateImageUseCase.prototype ||
          originalModelServiceMethod(generation, "prepareApprovedImageGenerationInvocation", unavailable) !== originalPreparation ||
          !admission || types.isProxy(admission)) return {kind: "unconfirmed"};
      const methodKeys = ["isCurrent", "authorize", "resolveCheckpoint"], admissionKeys = [...methodKeys, "originalCheckpointSource"],
        admissionFields = readStrictPassiveRecord(admission, admissionKeys);
      if (methodKeys.some(key => typeof admissionFields[key] !== "function" || types.isProxy(admissionFields[key]))) return {kind: "unconfirmed"};
      const source = admissionFields.originalCheckpointSource, sourceKeys = ["resolveCheckpoint", "isResolutionSettled"];
      if (source !== undefined && (!source || typeof source !== "object" || types.isProxy(source))) return {kind: "unconfirmed"};
      const sourceFields = source === undefined ? undefined : readStrictPassiveRecord(source, sourceKeys);
      if (sourceFields && (Object.keys(sourceFields).length !== 2 ||
          sourceFields.resolveCheckpoint !== admissionFields.resolveCheckpoint ||
          sourceKeys.some(key => typeof sourceFields[key] !== "function" || types.isProxy(sourceFields[key])))) return {kind: "unconfirmed"};
      const sourceStructure = () => {
        const row = readStrictPassiveRecord(resolved, ["generation", "admission"]), controls = readStrictPassiveRecord(admission, admissionKeys);
        if (row.generation !== generation || row.admission !== admission || admissionKeys.some(key => controls[key] !== admissionFields[key])) return false;
        if (sourceFields) {
          const pair = readStrictPassiveRecord(source, sourceKeys);
          if (Object.keys(pair).length !== 2 || sourceKeys.some(key => pair[key] !== sourceFields[key])) return false;
        }
        return true;
      };
      let runtimeLive = true, sourceUnconfirmed = false;
      const runtimeStructure = () => {
        if (!runtimeLive || !current() || Object.getPrototypeOf(generation) !== GenerateImageUseCase.prototype ||
            originalModelServiceMethod(generation, "prepareApprovedImageGenerationInvocation", unavailable) !== originalPreparation) return false;
        return sourceStructure();
      };
      const runtimeCurrent = () => {try {
        if (!runtimeStructure()) return runtimeLive = false;
        const yes: unknown = Reflect.apply(admissionFields.isCurrent as Function, admission, []);
        if (yes !== true) {observeOriginalModelPromise(yes, () => undefined, () => undefined); return runtimeLive = false;}
        return runtimeLive = runtimeStructure();
      } catch {return runtimeLive = false;}};
      const resolveCheckpoint: ApprovedImageGenerationAdmission["resolveCheckpoint"] = async (request, control) => {
        if (!runtimeCurrent()) throw unavailable();
        let pending: unknown;
        try {pending = Reflect.apply(admissionFields.resolveCheckpoint as Function, admission, [request, control]);}
        catch {sourceUnconfirmed = true; throw unavailable();}
        const raw = (await native<unknown>(pending, () => {sourceUnconfirmed = true;})).value;
        if (!runtimeCurrent() || types.isProxy(raw)) throw unavailable();
        const result = readStrictPassiveRecord(raw, ["checkpoint"]);
        if (Object.keys(result).length !== 1 || typeof result.checkpoint !== "string" || !runtimeCurrent()) throw unavailable();
        return {checkpoint: result.checkpoint};
      };
      const fence: ApprovedImageGenerationAdmission = Object.freeze({isCurrent: runtimeCurrent,
        async authorize() {
          if (!runtimeCurrent()) return false;
          const value = (await native<unknown>(Reflect.apply(admissionFields.authorize as Function, admission, []))).value;
          if (value !== true || !runtimeCurrent()) return false;
          // Re-read original approval last, after resource policy waits, in
          // its actual transaction. The original producer checks the same
          // synchronous current fence in its own effect continuation.
          const approved = (await native<unknown>(Reflect.apply(transaction!, documents, [async (owner: StructuredDocumentStore) =>
            (await stepOwner.authorize(owner, effect, runtimeCurrent)).ok,
            () => {if (!runtimeCurrent()) throw unavailable();}]))).value;
          return approved === true && runtimeCurrent();
        }, resolveCheckpoint,
        ...(sourceFields ? {originalCheckpointSource: Object.freeze({resolveCheckpoint, isResolutionSettled() {
          // Closure survives permission withdrawal. This reads only captured
          // source identity and its original cache, never runtimeCurrent/policy.
          if (sourceUnconfirmed || !sourceStructure()) throw unavailable();
          const result = Reflect.apply(sourceFields.isResolutionSettled as Function, source, []);
          if (!sourceStructure()) throw unavailable();
          return result as boolean;
        }})} : {})});
      if (!runtimeCurrent()) return {kind: "denied"};
      const context = Object.freeze(Object.fromEntries(contextFields.map(key => [key, effect.target.scope[key as keyof typeof effect.target.scope]])));
      const original = Reflect.apply(originalPreparation, generation, [{...bound.prepared.generationRequest, model: effect.request.input.model.modelRecordId}, context, fence]) as ReturnType<GenerateImageUseCase["prepareApprovedImageGenerationInvocation"]>;
      if (!original) {await issue.finishNoStart(() => true); return {kind: "not-started"};}
      if (types.isProxy(original) || types.isPromise(original)) {observeOriginalModelPromise(original, () => undefined, () => undefined); return {kind: "unconfirmed"};}
      const fields = readStrictPassiveRecord(original, ["invoke", "isSettled", "prepareObservation"]), invoke = originalModelMethod(original, "invoke", unavailable);
      if (Object.keys(fields).length !== 3 || !invoke || typeof fields.isSettled !== "function" || types.isProxy(fields.isSettled) ||
          !originalModelMethod(original, "prepareObservation", unavailable)) return {kind: "unconfirmed"};
      const retained: unknown = Reflect.apply(retain!, originals, [original]);
      if (retained !== true) {observeOriginalModelPromise(retained, () => undefined, () => undefined); return {kind: "unconfirmed"};}
      // No asynchronous gap after registration. The qualified original invoke
      // rechecks the same current fence before any checkpoint or native effect.
      const reply = (await native<unknown>(Reflect.apply(invoke, original, []))).value;
      if (types.isProxy(reply)) return {kind: "unconfirmed"};
      const ack = readStrictPassiveRecord(reply, ["requestId", "status", "metadata"]);
      if (typeof ack.requestId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(ack.requestId) || hasKnownPassiveCredential(ack.requestId) ||
          ack.status !== "queued" && ack.status !== "running" || !ack.metadata || typeof ack.metadata !== "object" || types.isProxy(ack.metadata)) return {kind: "unconfirmed"};
      const workspace = Object.getOwnPropertyDescriptor(ack.metadata, "workspaceId");
      if (!workspace || !("value" in workspace) || workspace.value !== effect.target.scope.workspaceId || !workspace.enumerable) return {kind: "unconfirmed"};
      if (!await issue.accept(ack.requestId)) return {kind: "unconfirmed"};
      retainedTasks.set(issue.taskId, Object.freeze({effect, taskId: issue.taskId, nativeRequestId: ack.requestId, original}));
      const publication = await stepOwner.read(raw, current);
      return publication.kind === "image" && publication.state.kind === "accepted" && publication.state.taskId === issue.taskId &&
        publication.state.nativeRequestId === ack.requestId && isDeepStrictEqual(publication.effect, effect) && current()
        ? {kind: "started", taskId: issue.taskId, nativeRequestId: ack.requestId, effect} : {kind: "denied"};
    } catch {return {kind: "unconfirmed"};}
    finally {if (reserved) reservations--;}
  }
  return Object.freeze({
    runApproved(raw: unknown, transient: unknown, isCurrent: () => boolean) {
      // Publish the foreground owner before any supplied callback can reenter
      // or request shutdown/drain. Native ownership remains in the registry.
      if (starts.size >= 1024) return Promise.resolve({kind: "capacity"} as const);
      const operation = Promise.resolve().then(() => dispatch(raw, transient, isCurrent)); starts.add(operation);
      void operation.then(() => {starts.delete(operation);}, () => {starts.delete(operation);}); return operation;
    },
    closeAdmission() {closed = true;},
    /** Trusted in-process selection only. The control owner must independently
     * authorize scope/lineage and current policy before use or publication. */
    readRetainedTask(taskId: string) {return typeof taskId === "string" ? retainedTasks.get(taskId) : undefined;},
    /** Volatile original-owner metadata only. Never reconstruct/adopt a task
     * from stored status or let a new conversation supply physical proof. */
    readRetainedTaskByPlan(hostIncarnationId: string, scope: HeadlessOperationScope, fingerprint: string, step: number) {
      let found: RetainedApprovedImageTask | undefined;
      for (const task of retainedTasks.values()) if (task && task.effect.target.hostIncarnationId === hostIncarnationId &&
          isDeepStrictEqual(task.effect.target.scope, scope) && task.effect.target.fingerprint === fingerprint && task.effect.step === step) {
        if (found) return undefined;
        found = task;
      }
      return found;
    },
    /** Foreground start frames only. The shared original model registry still
     * owns independent native/cleanup completion, including after withdrawal. */
    async waitForStarts() {await Promise.allSettled([...starts]);},
  });
}
