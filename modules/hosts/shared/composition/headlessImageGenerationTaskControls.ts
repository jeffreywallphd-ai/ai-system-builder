import type {ApprovedImageGenerationInvocation} from "../../../application/ports/image/approved-image-generation.port";
import type {HeadlessImageTaskEffect} from "../../../adapters/persistence/system-builder/createStructuredHeadlessImageTaskStore";
import {captureHeadlessImageTaskEffect, inspectStructuredHeadlessImageTask} from "../../../adapters/persistence/system-builder/createStructuredHeadlessImageTaskStore";
import {isDeepStrictEqual, types} from "node:util";
import {captureOriginalModelData, originalModelMethod, observeOriginalModelPromise} from "../../../application/use-cases/model/original-model-task-support";
import type {ApprovedImageTaskObservationResult} from "../../../application/ports/image/approved-image-generation.port";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import type {OriginalModelInvocationCapture} from "./originalModelInvocationScope";
import type {HeadlessAutomationInvocation} from "../../../application/ports/headless-automation";
import {isHeadlessHostIncarnationId} from "../../../contracts/headless";
import {isWorkspaceId} from "../../../contracts/workspace";
import {readStrictPassiveRecord} from "../../../contracts/shared";

/** Private process-owned capability, never a serialized receipt or task ID. */
export interface RetainedApprovedImageTask {
  readonly effect: HeadlessImageTaskEffect;
  readonly taskId: string;
  readonly nativeRequestId: string;
  readonly original: ApprovedImageGenerationInvocation;
}

type Status = ApprovedImageTaskObservationResult["status"];
type Cancellation = {readonly kind: "cancellation"; readonly taskId: string; readonly status: Status;
  readonly cancelled: boolean; readonly replayed: boolean; readonly physicalCompletion: "not-proven"};
export type ApprovedImageTaskControlResult = {readonly kind: "denied" | "unconfirmed" | "busy"}
  | {readonly kind: "status"; readonly taskId: string; readonly status: Status;
      readonly progress?: {readonly current?: number; readonly total?: number; readonly percent?: number}}
  | Cancellation;
const unavailable = () => new Error("The original image task control is unavailable.");

/** Private composition only. Its live task source is the same execution owner;
 * accepted metadata or a restarted process cannot reconstruct that capability.
 * No raw runtime output, image bytes, new start, retry or cleanup authority. */
export function composeApprovedImageTaskControls(options: {
  readonly documents: StructuredDocumentStore; readonly hostIncarnationId: string;
  readonly readRetainedTask: (taskId: string) => RetainedApprovedImageTask | undefined;
  readonly authorize: (owner: StructuredDocumentStore, scope: HeadlessOperationScope, action: "read" | "cancel") => Promise<boolean>;
  readonly originals: Pick<OriginalModelInvocationCapture, "retainOriginalInvocation">;
}) {
  if (types.isProxy(options)) throw unavailable();
  const keys = ["documents", "hostIncarnationId", "readRetainedTask", "authorize", "originals"], initial = readStrictPassiveRecord(options, keys);
  const documents = options.documents, originals = options.originals, host = options.hostIncarnationId;
  if (!isHeadlessHostIncarnationId(host) || documents.organizationId !== undefined) throw unavailable();
  const transaction = originalModelMethod(documents, "runInOwnedTransaction", unavailable), reader = originalModelMethod(options, "readRetainedTask", unavailable),
    policy = originalModelMethod(options, "authorize", unavailable), retain = originalModelMethod(originals, "retainOriginalInvocation", unavailable);
  if (!transaction || !reader || !policy || !retain) throw unavailable();
  let closed = false;
  const foreground = new Set<Promise<ApprovedImageTaskControlResult>>(), pending = new Set<string>();
  // These annotations follow the original capability lifetime. They do not
  // accumulate strong references or reconstruct ownership after its loss.
  const uncertain = new WeakSet<ApprovedImageGenerationInvocation>();
  const cancellations = new WeakMap<ApprovedImageGenerationInvocation, Cancellation | undefined>();
  const structure = () => {
    const row = readStrictPassiveRecord(options, keys);
    if (Object.keys(row).length !== Object.keys(initial).length || Object.keys(initial).some(key => row[key] !== initial[key]) ||
        originalModelMethod(options, "readRetainedTask", unavailable) !== reader || originalModelMethod(options, "authorize", unavailable) !== policy ||
        originalModelMethod(documents, "runInOwnedTransaction", unavailable) !== transaction || originalModelMethod(originals, "retainOriginalInvocation", unavailable) !== retain) throw unavailable();
  };
  const observed = async (raw: unknown): Promise<{value: unknown}> => {
    const promise = observeOriginalModelPromise(raw, value => ({ok: true, value}), () => ({ok: false}));
    if (!promise || Object.getOwnPropertyDescriptor(raw, "then")) throw unavailable();
    const box = await promise as {ok: boolean; value?: unknown}; if (!box.ok) throw unavailable(); return {value: box.value};
  };
  async function dispatch(raw: unknown, rawScope: unknown, action: "read" | "cancel", check: () => boolean): Promise<ApprovedImageTaskControlResult> {
    let live = true, taskId: string | undefined, entered = false, ownsPending = false, observationClosed = false;
    let taskOriginal: ApprovedImageGenerationInvocation | undefined;
    let observation: {original: object; settled: Function} | undefined;
    const closeObservation = async () => {
      observationClosed = true;
      if (!taskId || !observation || !entered) return true;
      try {
        const raw = Reflect.apply(observation.settled, observation.original, []);
        if ((await observed(raw)).value === true) return true;
      } catch { /* Unknown control IO remains owned independently. */ }
      if (taskOriginal) uncertain.add(taskOriginal); return false;
    };
    const current = () => {try {
      structure(); if (closed || !live || typeof check !== "function" || types.isProxy(check)) return live = false;
      const yes: unknown = check(); if (yes !== true) {observeOriginalModelPromise(yes, () => undefined, () => undefined); return live = false;}
      structure(); return live = !closed && live;
    } catch {return live = false;}};
    try {
      if (!current() || action !== "read" && action !== "cancel") return {kind: "denied"};
      let query: Record<string, unknown>, scope: Record<string, unknown>;
      try {
        query = readStrictPassiveRecord(captureOriginalModelData(raw, unavailable), ["hostIncarnationId", "workspaceId", "taskId"]);
        scope = readStrictPassiveRecord(captureOriginalModelData(rawScope, unavailable), ["organizationId", "workspaceId", "principalId", "registeredClientId"]);
      } catch {return {kind: "denied"};}
      if (Object.keys(query).length !== 3 || query.hostIncarnationId !== host || !isWorkspaceId(query.workspaceId) ||
          !isHeadlessHostIncarnationId(query.taskId) || scope.workspaceId !== query.workspaceId) return {kind: "denied"};
      const rawOriginal: unknown = Reflect.apply(reader!, options, [query.taskId]);
      if (!rawOriginal || types.isProxy(rawOriginal) || types.isPromise(rawOriginal)) {observeOriginalModelPromise(rawOriginal, () => undefined, () => undefined); return {kind: "unconfirmed"};}
      const selected = readStrictPassiveRecord(rawOriginal, ["effect", "taskId", "nativeRequestId", "original"]);
      const effect = captureHeadlessImageTaskEffect(selected.effect), original = selected.original as ApprovedImageGenerationInvocation;
      if (Object.keys(selected).length !== 4 || selected.taskId !== query.taskId || effect.target.hostIncarnationId !== host ||
          !isDeepStrictEqual(scope, effect.target.scope) || typeof selected.nativeRequestId !== "string" || types.isProxy(original)) return {kind: "denied"};
      const originalKeys = ["invoke", "isSettled", "prepareObservation"] as const, originalFields = readStrictPassiveRecord(original, originalKeys);
      const prepare = originalModelMethod(original, "prepareObservation", unavailable);
      if (Object.keys(originalFields).length !== 3 || !prepare) return {kind: "unconfirmed"};
      taskId = query.taskId;
      taskOriginal = original;
      if (uncertain.has(original)) return {kind: "unconfirmed"};
      if (pending.has(taskId)) return {kind: "busy"};
      pending.add(taskId);
      ownsPending = true;
      const source = () => {
        structure();
        const latest: unknown = Reflect.apply(reader!, options, [taskId]);
        if (latest !== rawOriginal || types.isProxy(latest)) {observeOriginalModelPromise(latest, () => undefined, () => undefined); throw unavailable();}
        const row = readStrictPassiveRecord(latest, ["effect", "taskId", "nativeRequestId", "original"]), fields = readStrictPassiveRecord(original, originalKeys);
        if (row.effect !== selected.effect || row.taskId !== taskId || row.nativeRequestId !== selected.nativeRequestId || row.original !== original ||
            originalKeys.some(key => fields[key] !== originalFields[key])) throw unavailable();
        structure();
      };
      const allowed = async () => {
        source(); if (!current()) return false;
        const raw = Reflect.apply(transaction!, documents, [async (owner: StructuredDocumentStore) => {
          source(); if (!current()) throw unavailable();
          const yes = (await observed(Reflect.apply(policy!, options, [owner, effect.target.scope, action]))).value;
          if (yes !== true) return false; source(); if (!current()) throw unavailable();
          const state = await inspectStructuredHeadlessImageTask(owner.forOrganization(effect.target.scope.organizationId), effect);
          if (state.kind !== "accepted" || state.taskId !== taskId || state.nativeRequestId !== selected.nativeRequestId) return false;
          source(); if (!current()) throw unavailable();
          const again = (await observed(Reflect.apply(policy!, options, [owner, effect.target.scope, action]))).value;
          source(); return again === true && current();
        }, () => {source(); if (!current()) throw unavailable();}]);
        const yes = (await observed(raw)).value; source(); return yes === true && current();
      };
      if (!await allowed()) return {kind: "denied"};
      if (action === "cancel" && cancellations.has(original)) {
        const previous = cancellations.get(original); source();
        return current() && previous && previous.taskId === taskId ? {...previous, replayed: true} : {kind: "unconfirmed"};
      }
      source(); if (!current()) return {kind: "denied"};
      const control: unknown = Reflect.apply(prepare, original, [action, Object.freeze({isCurrent: current, authorize: allowed})]);
      if (!control || types.isProxy(control) || types.isPromise(control)) {observeOriginalModelPromise(control, () => undefined, () => undefined); return {kind: "unconfirmed"};}
      const originalControl = control as HeadlessAutomationInvocation<ApprovedImageTaskObservationResult>;
      const fields = readStrictPassiveRecord(control, ["invoke", "isSettled"]), invoke = originalModelMethod(originalControl, "invoke", unavailable), settled = originalModelMethod(originalControl, "isSettled", unavailable);
      if (Object.keys(fields).length !== 2 || !invoke || !settled) return {kind: "unconfirmed"};
      const registered: unknown = Reflect.apply(retain!, originals, [originalControl]);
      if (registered !== true) {observeOriginalModelPromise(registered, () => undefined, () => undefined); return {kind: "unconfirmed"};}
      observation = {original: control, settled};
      if (action === "cancel") cancellations.set(original, undefined);
      // The registered original must enter even after callback withdrawal, so
      // its own current fence can close a known unused frame without native IO.
      entered = true;
      const rawResult = (await observed(Reflect.apply(invoke, control, []))).value;
      const row = readStrictPassiveRecord(captureOriginalModelData(rawResult, unavailable), ["kind", "requestId", "workspaceId", "status", "progress", "cancelled"]);
      if (row.requestId !== selected.nativeRequestId || row.kind !== action || !["queued", "running", "succeeded", "failed", "cancelled", "unknown"].includes(row.status as string)) throw unavailable();
      let result: ApprovedImageTaskControlResult;
      if (action === "read") {
        if (row.workspaceId !== query.workspaceId || "cancelled" in row || Object.keys(row).length !== (row.progress === undefined ? 4 : 5)) throw unavailable();
        let progress: {current?: number; total?: number; percent?: number} | undefined;
        if (row.progress !== undefined) {
          const values = readStrictPassiveRecord(row.progress, ["current", "total", "percent"]); progress = {};
          for (const key of ["current", "total", "percent"] as const) if (values[key] !== undefined) {
            const value = values[key]; if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > (key === "percent" ? 100 : Number.MAX_SAFE_INTEGER)) throw unavailable(); progress[key] = value;
          }
          if (!Object.keys(progress).length || progress.current !== undefined && progress.total !== undefined && progress.current > progress.total) throw unavailable();
        }
        result = {kind: "status", taskId, status: row.status as Status, ...(progress ? {progress: Object.freeze(progress)} : {})};
      } else {
        if (Object.keys(row).length !== 4 || typeof row.cancelled !== "boolean") throw unavailable();
        result = {kind: "cancellation", taskId, status: row.status as Status, cancelled: row.cancelled, replayed: false, physicalCompletion: "not-proven"};
        cancellations.set(original, result);
      }
      // IO observation may itself await or trigger withdrawal. It must precede
      // the final fresh authorization/publication fence, never follow return.
      if (!await closeObservation()) return {kind: "unconfirmed"};
      if (!await allowed()) return {kind: "denied"}; source(); return current() ? Object.freeze(result) : {kind: "denied"};
    } catch {return {kind: "unconfirmed"};}
    finally {
      if (!observationClosed && observation && entered) await closeObservation();
      if (taskId && ownsPending) pending.delete(taskId);
    }
  }
  return Object.freeze({run(raw: unknown, scope: unknown, action: "read" | "cancel", isCurrent: () => boolean) {
    if (foreground.size >= 1024) return Promise.resolve({kind: "busy"} as const);
    const pending = Promise.resolve().then(() => dispatch(raw, scope, action, isCurrent)); foreground.add(pending);
    void pending.then(() => foreground.delete(pending), () => foreground.delete(pending)); return pending;
  }, closeAdmission() {closed = true;}, async waitForOperations() {await Promise.allSettled([...foreground]);}});
}
