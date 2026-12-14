import {createHash} from "node:crypto";
import {isDeepStrictEqual, types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {isHeadlessHostIncarnationId} from "../../../contracts/headless";
import {isWorkspaceId} from "../../../contracts/workspace";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {captureHeadlessImageTaskEffect, inspectStructuredHeadlessImageTask} from "../../../adapters/persistence/system-builder/createStructuredHeadlessImageTaskStore";
import {captureOriginalModelData, observeOriginalModelPromise, originalModelMethod, originalModelServiceMethod} from "../../../application/use-cases/model/original-model-task-support";
import {GenerateImageUseCase} from "../../../application/use-cases/image-generation/generate-image.use-case";
import type {ApprovedImageGenerationInvocation} from "../../../application/ports/image/approved-image-generation.port";
import type {OriginalApprovedImageOutputReviewResult} from "../../../application/ports/image/approved-image-output-review.port";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import type {HeadlessAutomationInvocation} from "../../../application/ports/headless-automation";
import type {OriginalModelInvocationCapture} from "./originalModelInvocationScope";
import type {RetainedApprovedImageTask} from "./headlessImageGenerationTaskControls";

export interface ApprovedImageOutputReview {
  readonly kind: "reviewed"; readonly taskId: string; readonly reviewDigest: string; readonly replayed: boolean;
  readonly images: readonly {readonly index: number; readonly mediaType: "image/png"; readonly width: number; readonly height: number;
    readonly byteLength: number; readonly sha256: string}[];
}
/** Private source references for the later exact-byte import owner. This is
 * neither a wire receipt nor permission; import must freshly authorize/recheck. */
export interface RetainedApprovedImageOutputReview {
  readonly task: RetainedApprovedImageTask;
  readonly review: ApprovedImageOutputReview;
  readonly images: OriginalApprovedImageOutputReviewResult["images"];
}
export type ApprovedImageOutputReviewResult = ApprovedImageOutputReview | {readonly kind: "denied" | "unconfirmed" | "busy"};
const unavailable = () => Error("The original image output review is unavailable.");
const originalOutputReview = GenerateImageUseCase.prototype.prepareApprovedImageOutputReview;

/** Private original task/transaction/application join. No public route, model
 * start, image transfer, import, retry, adoption or cleanup capability. */
export function composeApprovedImageOutputReview(options: {
  readonly documents: StructuredDocumentStore; readonly hostIncarnationId: string;
  readonly readRetainedTask: (taskId: string) => RetainedApprovedImageTask | undefined;
  readonly generation: Pick<GenerateImageUseCase, "prepareApprovedImageOutputReview">;
  readonly authorize: (owner: StructuredDocumentStore, scope: HeadlessOperationScope) => Promise<boolean>;
  readonly originals: Pick<OriginalModelInvocationCapture, "retainOriginalInvocation">;
}) {
  if (types.isProxy(options)) throw unavailable();
  const keys = ["documents", "hostIncarnationId", "readRetainedTask", "generation", "authorize", "originals"];
  const initial = readStrictPassiveRecord(options, keys), documents = options.documents, generation = options.generation,
    originals = options.originals, host = options.hostIncarnationId;
  if (Object.keys(initial).length !== keys.length || !isHeadlessHostIncarnationId(host) || documents.organizationId !== undefined) throw unavailable();
  const transaction = originalModelMethod(documents, "runInOwnedTransaction", unavailable), reader = originalModelMethod(options, "readRetainedTask", unavailable),
    policy = originalModelMethod(options, "authorize", unavailable), retain = originalModelMethod(originals, "retainOriginalInvocation", unavailable),
    prepare = originalModelServiceMethod(generation, "prepareApprovedImageOutputReview", unavailable);
  if (!transaction || !reader || !policy || !retain || prepare !== originalOutputReview) throw unavailable();
  let closed = false;
  const foreground = new Set<Promise<ApprovedImageOutputReviewResult>>(), pending = new Set<string>();
  const uncertain = new WeakSet<ApprovedImageGenerationInvocation>(), reviews = new WeakMap<ApprovedImageGenerationInvocation,
    {readonly retained: RetainedApprovedImageOutputReview; readonly assertSource: () => void}>();
  const structure = () => {
    const row = readStrictPassiveRecord(options, keys);
    if (Object.keys(row).length !== keys.length || keys.some(key => row[key] !== initial[key]) ||
        originalModelMethod(documents, "runInOwnedTransaction", unavailable) !== transaction || originalModelMethod(options, "readRetainedTask", unavailable) !== reader ||
        originalModelMethod(options, "authorize", unavailable) !== policy || originalModelMethod(originals, "retainOriginalInvocation", unavailable) !== retain ||
        originalModelServiceMethod(generation, "prepareApprovedImageOutputReview", unavailable) !== prepare) throw unavailable();
  };
  const observed = async (raw: unknown): Promise<{value: unknown}> => {
    const promise = observeOriginalModelPromise(raw, value => ({ok: true, value}), () => ({ok: false}));
    if (!promise || Object.getOwnPropertyDescriptor(raw, "then")) throw unavailable();
    const box = await promise as {ok: boolean; value?: unknown}; if (!box.ok) throw unavailable(); return {value: box.value};
  };
  async function dispatch(raw: unknown, rawScope: unknown, check: () => boolean): Promise<ApprovedImageOutputReviewResult> {
    let live = true, taskId: string | undefined, ownsPending = false, entered = false, observationClosed = false;
    let taskOriginal: ApprovedImageGenerationInvocation | undefined;
    let observation: {original: object; settled: Function} | undefined;
    const closeObservation = async () => {
      observationClosed = true;
      if (!entered || !observation) return true;
      try {if ((await observed(Reflect.apply(observation.settled, observation.original, []))).value === true) return true;} catch {}
      if (taskOriginal) uncertain.add(taskOriginal); return false;
    };
    const current = () => {try {
      structure(); if (closed || !live || typeof check !== "function" || types.isProxy(check)) return live = false;
      const yes: unknown = check(); if (yes !== true) {observeOriginalModelPromise(yes, () => undefined, () => undefined); return live = false;}
      structure(); return live = !closed && live;
    } catch {return live = false;}};
    try {
      if (!current()) return {kind: "denied"};
      const query = readStrictPassiveRecord(captureOriginalModelData(raw, unavailable), ["hostIncarnationId", "workspaceId", "taskId"]);
      const scope = readStrictPassiveRecord(captureOriginalModelData(rawScope, unavailable), ["organizationId", "workspaceId", "principalId", "registeredClientId"]);
      if (Object.keys(query).length !== 3 || query.hostIncarnationId !== host || !isWorkspaceId(query.workspaceId) ||
          !isHeadlessHostIncarnationId(query.taskId) || scope.workspaceId !== query.workspaceId) return {kind: "denied"};
      const rawTask: unknown = Reflect.apply(reader!, options, [query.taskId]);
      if (!rawTask || types.isProxy(rawTask) || types.isPromise(rawTask)) {observeOriginalModelPromise(rawTask, () => undefined, () => undefined); return {kind: "unconfirmed"};}
      const selected = readStrictPassiveRecord(rawTask, ["effect", "taskId", "nativeRequestId", "original"]), effect = captureHeadlessImageTaskEffect(selected.effect);
      const original = selected.original as ApprovedImageGenerationInvocation;
      if (Object.keys(selected).length !== 4 || selected.taskId !== query.taskId || effect.target.hostIncarnationId !== host ||
          !isDeepStrictEqual(scope, effect.target.scope) || typeof selected.nativeRequestId !== "string" || types.isProxy(original)) return {kind: "denied"};
      const originalKeys = ["invoke", "isSettled", "prepareObservation"] as const, originalFields = readStrictPassiveRecord(original, originalKeys);
      if (Object.keys(originalFields).length !== 3 || originalKeys.some(key => !originalModelMethod(original, key, unavailable))) return {kind: "unconfirmed"};
      taskId = query.taskId; taskOriginal = original;
      if (uncertain.has(original)) return {kind: "unconfirmed"};
      if (pending.has(taskId)) return {kind: "busy"}; pending.add(taskId); ownsPending = true;
      const source = () => {
        structure(); const latest: unknown = Reflect.apply(reader!, options, [taskId]);
        if (latest !== rawTask || types.isProxy(latest)) {observeOriginalModelPromise(latest, () => undefined, () => undefined); throw unavailable();}
        const row = readStrictPassiveRecord(latest, ["effect", "taskId", "nativeRequestId", "original"]), fields = readStrictPassiveRecord(original, originalKeys);
        if (row.effect !== selected.effect || row.taskId !== taskId || row.nativeRequestId !== selected.nativeRequestId || row.original !== original ||
            originalKeys.some(key => fields[key] !== originalFields[key])) throw unavailable();
        structure();
      };
      const allowed = async () => {
        source(); if (!current()) return false;
        const raw = Reflect.apply(transaction!, documents, [async (owner: StructuredDocumentStore) => {
          source(); if (!current()) throw unavailable();
          if ((await observed(Reflect.apply(policy!, options, [owner, effect.target.scope]))).value !== true) return false;
          source(); if (!current()) throw unavailable();
          const state = await inspectStructuredHeadlessImageTask(owner.forOrganization(effect.target.scope.organizationId), effect);
          if (state.kind !== "accepted" || state.taskId !== taskId || state.nativeRequestId !== selected.nativeRequestId) return false;
          source(); if (!current()) throw unavailable();
          const yes = (await observed(Reflect.apply(policy!, options, [owner, effect.target.scope]))).value;
          source(); return yes === true && current();
        }, () => {source(); if (!current()) throw unavailable();}]);
        const yes = (await observed(raw)).value; source(); return yes === true && current();
      };
      if (!await allowed()) return {kind: "denied"}; source(); if (!current()) return {kind: "denied"};
      const rawRead: unknown = Reflect.apply(prepare, generation, [original, Object.freeze({isCurrent: current, authorize: allowed})]);
      if (!rawRead || types.isProxy(rawRead) || types.isPromise(rawRead)) {observeOriginalModelPromise(rawRead, () => undefined, () => undefined); return {kind: "unconfirmed"};}
      const read = rawRead as HeadlessAutomationInvocation<OriginalApprovedImageOutputReviewResult>;
      const fields = readStrictPassiveRecord(read, ["invoke", "isSettled"]), invoke = originalModelMethod(read, "invoke", unavailable), settled = originalModelMethod(read, "isSettled", unavailable);
      if (Object.keys(fields).length !== 2 || !invoke || !settled) return {kind: "unconfirmed"};
      const registered: unknown = Reflect.apply(retain!, originals, [read]);
      if (registered !== true) {observeOriginalModelPromise(registered, () => undefined, () => undefined); return {kind: "unconfirmed"};}
      observation = {original: read, settled}; entered = true;
      const result = readStrictPassiveRecord(captureOriginalModelData((await observed(Reflect.apply(invoke, read, []))).value, unavailable), ["requestId", "workspaceId", "images"]);
      if (Object.keys(result).length !== 3 || result.requestId !== selected.nativeRequestId || result.workspaceId !== query.workspaceId ||
          !Array.isArray(result.images) || result.images.length !== effect.request.input.settings.numImages) throw unavailable();
      const images = result.images as OriginalApprovedImageOutputReviewResult["images"];
      const publicImages = Object.freeze(images.map((item, index) => {
        const row = readStrictPassiveRecord(item, ["source", "image"]), selection = readStrictPassiveRecord(row.source, ["fileName", "subfolder", "width", "height"]);
        const image = readStrictPassiveRecord(row.image, ["mediaType", "width", "height", "byteLength", "sha256", "verification"]);
        const verification = readStrictPassiveRecord(image.verification, ["format", "localBytes", "taskLineage", "nativeCustody"]);
        if (Object.keys(row).length !== 2 || Object.keys(selection).length !== 4 || Object.keys(image).length !== 6 || Object.keys(verification).length !== 4 ||
            typeof selection.fileName !== "string" || typeof selection.subfolder !== "string" ||
            selection.width !== image.width || selection.height !== image.height || image.mediaType !== "image/png" ||
            image.width !== effect.request.input.settings.width || image.height !== effect.request.input.settings.height ||
            typeof image.byteLength !== "number" || !Number.isSafeInteger(image.byteLength) || image.byteLength < 57 || image.byteLength > 512 * 1024 * 1024 ||
            typeof image.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(image.sha256) ||
            verification.format !== "png-structure-and-scanlines" || verification.localBytes !== "sha256-current-local" ||
            verification.taskLineage !== "owner-required" || verification.nativeCustody !== "not-checked") throw unavailable();
        return Object.freeze({index, mediaType: "image/png" as const, width: image.width as number, height: image.height as number,
          byteLength: image.byteLength, sha256: image.sha256});
      }));
      if (!await closeObservation()) return {kind: "unconfirmed"};
      if (!await allowed()) return {kind: "denied"}; source(); if (!current()) return {kind: "denied"};
      const reviewDigest = "sha256:" + createHash("sha256").update(JSON.stringify({taskId, fingerprint: effect.target.fingerprint, images: publicImages})).digest("hex");
      const previous = reviews.get(original);
      const review: ApprovedImageOutputReview = Object.freeze({kind: "reviewed", taskId, reviewDigest, replayed: previous?.retained.review.reviewDigest === reviewDigest, images: publicImages});
      reviews.set(original, Object.freeze({retained: Object.freeze({task: rawTask as RetainedApprovedImageTask, review, images}), assertSource: source}));
      return review;
    } catch {return {kind: "unconfirmed"};}
    finally {
      if (!observationClosed && entered && observation) await closeObservation();
      if (taskId && ownsPending) pending.delete(taskId);
    }
  }
  return Object.freeze({run(raw: unknown, scope: unknown, isCurrent: () => boolean) {
    if (foreground.size >= 1024) return Promise.resolve({kind: "busy"} as const);
    const operation = Promise.resolve().then(() => dispatch(raw, scope, isCurrent)); foreground.add(operation);
    void operation.then(() => foreground.delete(operation), () => foreground.delete(operation)); return operation;
  }, readRetainedReview(taskId: string, reviewDigest: string): RetainedApprovedImageOutputReview | undefined {
    try {
      structure(); if (closed || !isHeadlessHostIncarnationId(taskId) || !/^sha256:[a-f0-9]{64}$/.test(reviewDigest)) return;
      const raw: unknown = Reflect.apply(reader, options, [taskId]);
      if (!raw || types.isProxy(raw) || types.isPromise(raw)) {observeOriginalModelPromise(raw, () => undefined, () => undefined); return;}
      const row = readStrictPassiveRecord(raw, ["effect", "taskId", "nativeRequestId", "original"]);
      const review = reviews.get(row.original as ApprovedImageGenerationInvocation);
      if (!review || review.retained.task !== raw || review.retained.review.reviewDigest !== reviewDigest) return;
      review.assertSource(); structure(); return review.retained;
    } catch {return;}
  }, closeAdmission() {closed = true;}, async waitForOperations() {await Promise.allSettled([...foreground]);}});
}
