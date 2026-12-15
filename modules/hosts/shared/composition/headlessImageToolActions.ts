import {isDeepStrictEqual, types} from "node:util";
import {HEADLESS_CONTRACT_VERSION, isDesktopHeadlessClientId, isHeadlessHostIncarnationId,
  readHeadlessImageActionRequest, readHeadlessImageReadRequest, readHeadlessImageActionResult, readHeadlessPlanStepRequest, readHeadlessPlanStepResult,
  type HeadlessHostIncarnationId, type HeadlessImageActionResult, type HeadlessPlanStepResult} from "../../../contracts/headless";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {captureOriginalModelData, observeOriginalModelPromise, originalModelMethod} from "../../../application/use-cases/model/original-model-task-support";
import type {OriginalImageCheckpointInspectionPort} from "../../../application/ports/image/approved-image-generation.port";
import type {HeadlessAutomationInvocation} from "../../../application/ports/headless-automation";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import type {HeadlessPlanReviewRepository} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {captureHeadlessImageTaskEffect} from "../../../adapters/persistence/system-builder/createStructuredHeadlessImageTaskStore";
import type {OriginalModelInvocationCapture} from "./originalModelInvocationScope";
import type {composeApprovedImageGenerationExecution} from "./headlessImageGenerationExecution";
import type {composeApprovedImageTaskControls} from "./headlessImageGenerationTaskControls";
import type {composeApprovedImageOutputReview} from "./headlessImageGenerationOutputReview";
import type {composeApprovedImageOutputImport} from "./headlessImageOutputImport";

type Reply = HeadlessImageActionResult | HeadlessPlanStepResult;
const unavailable = Object.freeze({ok: false, code: "headless.unavailable"} as const);
const forbidden = Object.freeze({ok: false, code: "headless.forbidden"} as const);
const fault = () => Error("The original image action is unavailable.");

/** Fence Node values before portable reflection. Copy metadata through the
 * existing recursive proxy/accessor guard. Only private primitive text uses
 * the separate image bound; it never widens the metadata copier's limits. */
function captureRequest(raw: unknown) {
  if (types.isProxy(raw)) throw fault();
  const supplied = readStrictPassiveRecord(raw, ["version", "operation", "input", "transient"]);
  const {transient, ...publicData} = supplied;
  const metadata = captureOriginalModelData(publicData, fault);
  if (!("transient" in supplied)) return metadata;
  if (types.isProxy(transient)) throw fault();
  const text = readStrictPassiveRecord(transient, ["contextQuery", "prompt", "negativePrompt"]);
  for (const value of Object.values(text)) if (typeof value !== "string" || value.length > 10000) throw fault();
  return Object.freeze({...metadata, transient: Object.freeze(text)});
}

/** Complete private family only. Hosts bind this to their authenticated current
 * invocation and original shared model lane; JSON never supplies that scope.
 * Construction starts no runtime or IO and grants no public host capability. */
export function composeHeadlessImageToolActions(options: {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly documents: StructuredDocumentStore;
  readonly plans: Pick<HeadlessPlanReviewRepository, "read">;
  readonly checkpoints: OriginalImageCheckpointInspectionPort;
  readonly execution: ReturnType<typeof composeApprovedImageGenerationExecution>;
  readonly controls: ReturnType<typeof composeApprovedImageTaskControls>;
  readonly review: ReturnType<typeof composeApprovedImageOutputReview>;
  readonly importer: ReturnType<typeof composeApprovedImageOutputImport>;
  readonly authorizeCheckpointRead: (owner: StructuredDocumentStore, scope: HeadlessOperationScope) => Promise<boolean>;
  readonly originals: Pick<OriginalModelInvocationCapture, "retainOriginalInvocation">;
  readonly now: () => number;
}) {
  if (types.isProxy(options)) throw fault();
  const keys = ["hostIncarnationId", "documents", "plans", "checkpoints", "execution", "controls", "review", "importer", "authorizeCheckpointRead", "originals", "now"];
  const initial = readStrictPassiveRecord(options, keys);
  if (Object.keys(initial).length !== keys.length || !isHeadlessHostIncarnationId(initial.hostIncarnationId) || options.documents.organizationId !== undefined) throw fault();
  const methods = [
    [options.documents, "runInOwnedTransaction"], [options.plans, "read"], [options.checkpoints, "inspectCheckpoint"],
    [options.checkpoints, "isInspectionSettled"], [options.execution, "runApproved"], [options.execution, "readRetainedTask"],
    [options.controls, "run"], [options.review, "run"], [options.importer, "runApproved"],
    [options, "authorizeCheckpointRead"], [options.originals, "retainOriginalInvocation"], [options, "now"],
    [options.execution, "readRetainedTaskByPlan"],
  ] as const;
  const captured = methods.map(([owner, key]) => originalModelMethod(owner, key as never, fault));
  if (captured.some(method => !method)) throw fault();
  const host = options.hostIncarnationId;
  let closed = false;
  const foreground = new Set<Promise<Reply | undefined>>();
  const structure = () => {
    const row = readStrictPassiveRecord(options, keys);
    if (Object.keys(row).length !== keys.length || keys.some(key => row[key] !== initial[key]) ||
        methods.some(([owner, key], index) => originalModelMethod(owner, key as never, fault) !== captured[index])) throw fault();
  };
  const clock = () => {structure(); const value: unknown = Reflect.apply(captured[11]!, options, []);
    if (!Number.isSafeInteger(value) || (value as number) < 0) {observeOriginalModelPromise(value, () => undefined, () => undefined); throw fault();}
    structure(); return value as number;};
  function run(raw: unknown, originalScope: HeadlessOperationScope, caller: () => boolean): Promise<Reply | undefined> {
    if (closed || foreground.size >= 1024) return Promise.resolve(unavailable);
    let admitted = false, invoked = false, finished = false, opaque = false, inspecting = false, live = true;
    const pending = new Set<object>();
    const current = () => {try {
      structure(); if (closed || !live || typeof caller !== "function" || types.isProxy(caller)) return live = false;
      const yes: unknown = caller(); if (yes !== true) {observeOriginalModelPromise(yes, () => undefined, () => undefined); return live = false;}
      structure(); return live = !closed && live;
    } catch {return live = false;}};
    const observe = async <T>(action: () => unknown): Promise<T> => {
      const token = {}; pending.add(token); let raw: unknown;
      try {raw = action();} catch {opaque = true; throw fault();}
      const wait = observeOriginalModelPromise(raw, value => {pending.delete(token); return {ok: true, value: captureOriginalModelData(value, fault)};},
        () => {pending.delete(token); return {ok: false};});
      if (!wait) {opaque = true; throw fault();}
      if (Object.getOwnPropertyDescriptor(raw, "then")) throw fault();
      const result = await wait as {ok: boolean; value?: unknown}; if (!result.ok) throw fault(); return result.value as T;
    };
    const dispatch = async (): Promise<Reply | undefined> => {
      try {
        if (!current() || types.isProxy(raw)) return forbidden;
        const requestData = captureRequest(raw);
        const envelope = readStrictPassiveRecord(requestData, ["version", "operation", "input", "transient"]);
        const scope = captureOriginalModelData(originalScope, fault) as HeadlessOperationScope;
        const scoped = readStrictPassiveRecord(scope, ["organizationId", "workspaceId", "principalId", "registeredClientId"]);
        if (Object.keys(scoped).length !== 4 || !isOrganizationId(scope.organizationId) || !isWorkspaceId(scope.workspaceId) ||
            !isDesktopHeadlessClientId(scope.registeredClientId) || typeof scope.principalId !== "string" || !scope.principalId.trim()) return forbidden;
        const scopedCurrent = () => {try {return current() && isDeepStrictEqual(captureOriginalModelData(originalScope, fault), scope);} catch {return false;}};
        if (envelope.operation === "plan.run-step") {
          const parsed = readHeadlessPlanStepRequest(requestData, host, {allowModelImageGeneration: true}); if (!parsed.ok) return parsed;
          const request = parsed.request, input = request.input;
          if (input.workspaceId !== scope.workspaceId || !scopedCurrent()) return forbidden;
          const target = {hostIncarnationId: host, fingerprint: input.fingerprint, scope};
          const query = {target, isCurrent: scopedCurrent};
          const before = await observe<Awaited<ReturnType<HeadlessPlanReviewRepository["read"]>>>(() => Reflect.apply(captured[1]!, options.plans, [query]));
          if (!before.ok || !scopedCurrent()) return forbidden;
          const state = captureOriginalModelData(before.snapshot.state, fault);
          if (state.revision !== input.approvalRevision || state.status !== "approved" || state.approvedSteps < input.step || clock() >= state.expiresAt || !scopedCurrent()) return forbidden;
          const ownerQuery = {target, approvalRevision: input.approvalRevision, step: input.step};
          const started = await observe<Awaited<ReturnType<typeof options.execution.runApproved>>>(() => Reflect.apply(captured[4]!, options.execution,
            [ownerQuery, request.transient, scopedCurrent]));
          let value: unknown;
          if (started.kind === "other") {
            // Import takes no transient generation/query input, even when the
            // caller selected a separately approved saved import step.
            if (request.transient !== undefined) return forbidden;
            const imported = await observe<Awaited<ReturnType<typeof options.importer.runApproved>>>(() => Reflect.apply(captured[8]!, options.importer, [ownerQuery, scopedCurrent]));
            if (imported.kind === "other") return undefined;
            if (imported.kind !== "imported") return imported.kind === "denied" ? forbidden : unavailable;
            value = {kind: imported.replayed ? "replayed" : "committed", operation: "models.import-images",
              reference: {workspaceId: scope.workspaceId, taskId: imported.taskId, reviewDigest: imported.reviewDigest, images: imported.images}};
          } else {
            if (started.kind !== "started" && started.kind !== "replayed") return started.kind === "not-started" ? {ok: false, code: "headless.not-started"} : started.kind === "denied" ? forbidden : unavailable;
            value = {kind: started.kind, operation: "models.generate-image", reference: {workspaceId: scope.workspaceId, taskId: started.taskId}};
          }
          const after = await observe<Awaited<ReturnType<HeadlessPlanReviewRepository["read"]>>>(() => Reflect.apply(captured[1]!, options.plans, [query]));
          if (!after.ok || !isDeepStrictEqual(captureOriginalModelData(after.snapshot.state, fault), state) || clock() >= state.expiresAt || !scopedCurrent()) return forbidden;
          return readHeadlessPlanStepResult({ok: true, value: {...value as object, fingerprint: input.fingerprint, step: input.step,
            approvalRevision: input.approvalRevision, expiresAt: state.expiresAt}}, input, {allowLocalFileSave: false, allowModelImageGeneration: true, allowModelImageImport: true});
        }
        if (typeof envelope.operation !== "string" || !["models.preview-image-inputs", "models.image-plan", "models.image-task", "models.review-images", "models.cancel-image"].includes(envelope.operation)) return undefined;
        const parsed = envelope.operation === "models.image-plan" ? readHeadlessImageReadRequest(requestData, host) :
          readHeadlessImageActionRequest(requestData, host); if (!parsed.ok) return parsed;
        const request = parsed.request;
        if (request.input.workspaceId !== scope.workspaceId || !scopedCurrent()) return forbidden;
        let result: unknown;
        if (request.operation === "models.image-plan") {
          const lookup = () => {
            let selected: unknown;
            try {selected = Reflect.apply(captured[12]!, options.execution, [host, scope, request.input.fingerprint, request.input.step]);}
            catch {opaque = true; throw fault();}
            if (selected !== undefined && (!selected || typeof selected !== "object" || types.isProxy(selected) || types.isPromise(selected))) {
              opaque = true; observeOriginalModelPromise(selected, () => undefined, () => undefined); throw fault();
            }
            return selected;
          };
          const retained = lookup(); if (!retained) return forbidden;
          const row = readStrictPassiveRecord(retained, ["effect", "taskId", "nativeRequestId", "original"]), effect = captureHeadlessImageTaskEffect(row.effect);
          if (effect.target.hostIncarnationId !== host || !isDeepStrictEqual(effect.target.scope, scope) ||
              effect.target.fingerprint !== request.input.fingerprint || effect.step !== request.input.step || !isHeadlessHostIncarnationId(row.taskId)) return forbidden;
          const allowed = await observe<boolean>(() => Reflect.apply(captured[0]!, options.documents, [async (owner: StructuredDocumentStore) => {
            if (!scopedCurrent()) return false;
            const yes = await observe<unknown>(() => Reflect.apply(captured[9]!, options, [owner, scope]));
            return yes === true && scopedCurrent();
          }, () => {if (!scopedCurrent()) throw fault();}]));
          if (allowed !== true) return forbidden;
          if (!scopedCurrent() || lookup() !== retained) return forbidden;
          const after = readStrictPassiveRecord(retained, ["effect", "taskId", "nativeRequestId", "original"]);
          if (after.taskId !== row.taskId || !isDeepStrictEqual(captureHeadlessImageTaskEffect(after.effect), effect)) return forbidden;
          result = {ok: true, operation: request.operation, value: {workspaceId: scope.workspaceId, fingerprint: request.input.fingerprint,
            step: request.input.step, taskId: row.taskId, nativeCustody: "not-checked"}};
        } else if (request.operation === "models.preview-image-inputs") {
          const {hostIncarnationId: _host, ...target} = request.input;
          const allowed = async () => {
            if (!scopedCurrent()) throw fault();
            const yes = await observe<boolean>(() => Reflect.apply(captured[0]!, options.documents, [async (owner: StructuredDocumentStore) => {
              if (!scopedCurrent()) throw fault();
              const yes = await observe<unknown>(() => Reflect.apply(captured[9]!, options, [owner, scope]));
              if (!scopedCurrent() || yes !== true) throw fault(); return true;
            }, () => {if (!scopedCurrent()) throw fault();}]));
            if (!yes || !scopedCurrent()) throw fault();
          };
          await allowed();
          inspecting = true;
          const observed = await observe<unknown>(() => Reflect.apply(captured[2]!, options.checkpoints, [target,
            Object.freeze({target, authorizeRead: allowed, assertCurrent() {if (!scopedCurrent()) throw fault();}})]));
          const row = readStrictPassiveRecord(captureOriginalModelData(observed, fault), ["workspaceId", "modelRecordId", "updatedAt", "fileName", "byteLength", "sha256", "verification"]);
          const {verification, ...checkpointReference} = row;
          const settled: unknown = Reflect.apply(captured[3]!, options.checkpoints, []);
          if (settled !== true) {observeOriginalModelPromise(settled, () => undefined, () => undefined); return unavailable;}
          result = {ok: true, operation: request.operation, value: {workspaceId: scope.workspaceId, checkpointReference, verification}};
        } else {
          if (request.operation === "models.cancel-image") {
            const retained = Reflect.apply(captured[5]!, options.execution, [request.input.taskId]);
            if (!retained || types.isProxy(retained) || types.isPromise(retained)) {observeOriginalModelPromise(retained, () => undefined, () => undefined); return unavailable;}
            const task = readStrictPassiveRecord(retained, ["effect", "taskId", "nativeRequestId", "original"]), effect = captureHeadlessImageTaskEffect(task.effect);
            if (task.taskId !== request.input.taskId || !isDeepStrictEqual(effect.target.scope, scope) || effect.target.hostIncarnationId !== host ||
                effect.target.fingerprint !== request.input.fingerprint || effect.approvalRevision !== request.input.approvalRevision ||
                effect.step !== request.input.step || !scopedCurrent()) return forbidden;
          }
          const target = {hostIncarnationId: host, workspaceId: scope.workspaceId, taskId: request.input.taskId};
          if (request.operation === "models.review-images") {
            const reviewed = await observe<Awaited<ReturnType<typeof options.review.run>>>(() => Reflect.apply(captured[7]!, options.review, [target, scope, scopedCurrent]));
            if (reviewed.kind !== "reviewed") return reviewed.kind === "denied" ? forbidden : unavailable;
            result = {ok: true, operation: request.operation, value: {workspaceId: scope.workspaceId, taskId: reviewed.taskId,
              reviewDigest: reviewed.reviewDigest, images: reviewed.images, importApprovalRequired: true}};
          } else {
            const control = await observe<Awaited<ReturnType<typeof options.controls.run>>>(() => Reflect.apply(captured[6]!, options.controls,
              [target, scope, request.operation === "models.cancel-image" ? "cancel" : "read", scopedCurrent]));
            if (control.kind !== "status" && control.kind !== "cancellation") return control.kind === "denied" ? forbidden : unavailable;
            const {kind: _kind, ...facts} = control;
            result = {ok: true, operation: request.operation, value: {workspaceId: scope.workspaceId, ...facts}};
          }
        }
        return scopedCurrent() ? readHeadlessImageActionResult(result, request) : forbidden;
      } catch {return unavailable;}
    };
    const original: HeadlessAutomationInvocation<Reply | undefined> = Object.freeze({invoke() {
      if (!admitted || invoked) return Promise.reject(fault()); invoked = true;
      return Promise.resolve().then(dispatch).finally(() => {finished = true;});
    }, async isSettled() {
      if (!invoked || !finished || opaque || pending.size !== 0) return false;
      if (!inspecting) return true;
      try {structure(); const value: unknown = Reflect.apply(captured[3]!, options.checkpoints, []);
        if (value !== true) {observeOriginalModelPromise(value, () => undefined, () => undefined); return false;} structure(); return true;
      } catch {return false;}
    }});
    const operation = Promise.resolve().then(async () => {
      try {
        structure(); const accepted: unknown = Reflect.apply(captured[10]!, options.originals, [original]);
        if (accepted !== true) {observeOriginalModelPromise(accepted, () => undefined, () => undefined); return unavailable;}
        admitted = true; return await original.invoke();
      } catch {return unavailable;}
    });
    foreground.add(operation); void operation.then(() => foreground.delete(operation), () => foreground.delete(operation)); return operation;
  }
  return Object.freeze({run, closeAdmission() {closed = true;}, async waitForOperations() {await Promise.allSettled([...foreground]);}});
}
