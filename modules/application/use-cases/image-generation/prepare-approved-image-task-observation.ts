import {types} from "node:util";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {isWorkspaceId} from "../../../contracts/workspace";
import {TaskType, type RuntimeTaskStatus} from "../../../contracts/runtime";
import type {HeadlessAutomationInvocation} from "../../ports/headless-automation";
import type {ApprovedImageTaskObservationAdmission, ApprovedImageTaskObservationResult} from "../../ports/image/approved-image-generation.port";
import {captureOriginalModelData, observeOriginalModelPromise, originalModelMethod} from "../model/original-model-task-support";

const unavailable = () => new Error("The original image task observation is unavailable.");
/** Application-private original IO. The same start owner supplies captured
 * methods and source checks; no registry, task ID or completion is reconstructed.
 * Source/policy preparation is inert. Register this exact invocation before entry. */
export function prepareOriginalApprovedImageTaskObservation(options: {
  readonly requestId: string; readonly workspaceId: string; readonly action: "read" | "cancel";
  readonly admission: ApprovedImageTaskObservationAdmission;
  /** Original synchronous structural assertion only; no policy wait or IO. */
  readonly source: {assertCurrent(): void; assertOwned(action: "read" | "cancel"): Promise<void>;
    read(): Promise<unknown>; cancel(): Promise<unknown>};
}): HeadlessAutomationInvocation<ApprovedImageTaskObservationResult> | undefined {
  try {
    if (types.isProxy(options)) throw unavailable();
    const keys = ["requestId", "workspaceId", "action", "admission", "source"], initial = readStrictPassiveRecord(options, keys);
    const {requestId, workspaceId, action} = options;
    if (typeof requestId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(requestId) || hasKnownPassiveCredential(requestId) ||
        !isWorkspaceId(workspaceId) || action !== "read" && action !== "cancel") throw unavailable();
    const source = options.source, admission = options.admission;
    const sourceKeys = ["assertCurrent", "assertOwned", "read", "cancel"] as const, admissionKeys = ["isCurrent", "authorize"] as const;
    if (types.isProxy(source) || types.isProxy(admission)) throw unavailable();
    const sourceFields = readStrictPassiveRecord(source, sourceKeys), authorityFields = readStrictPassiveRecord(admission, admissionKeys);
    if (Object.keys(sourceFields).length !== 4 || Object.keys(authorityFields).length !== 2) throw unavailable();
    const methods = sourceKeys.map(key => originalModelMethod(source, key, unavailable));
    const isCurrent = originalModelMethod(admission, "isCurrent", unavailable), authorize = originalModelMethod(admission, "authorize", unavailable);
    if (methods.some(method => !method) || !isCurrent || !authorize) throw unavailable();
    let invoked = false, closed = false, uncertain = false, live = true;
    const observe = async (raw: unknown): Promise<{value: unknown}> => {
      const pending = observeOriginalModelPromise(raw, value => ({ok: true, value}), () => ({ok: false}));
      if (!pending || Object.getOwnPropertyDescriptor(raw, "then")) {uncertain = true; throw unavailable();}
      const box = await pending as {ok: boolean; value?: unknown}; if (!box.ok) throw unavailable(); return {value: box.value};
    };
    const structure = () => {
      const row = readStrictPassiveRecord(options, keys), controls = readStrictPassiveRecord(admission, admissionKeys), original = readStrictPassiveRecord(source, sourceKeys);
      if (Object.keys(row).length !== Object.keys(initial).length || Object.keys(initial).some(key => row[key] !== initial[key]) ||
          sourceKeys.some((key, index) => original[key] !== sourceFields[key] || originalModelMethod(source, key, unavailable) !== methods[index]) ||
          admissionKeys.some(key => controls[key] !== authorityFields[key])) throw unavailable();
    };
    const assertSource = () => {
      structure();
      const original: unknown = Reflect.apply(methods[0]!, source, []);
      if (original !== undefined) {observeOriginalModelPromise(original, () => undefined, () => undefined); uncertain = true; throw unavailable();}
      structure();
    };
    const current = () => {
      assertSource(); if (!live) throw unavailable();
      const result: unknown = Reflect.apply(isCurrent, admission, []);
      if (result !== true) {observeOriginalModelPromise(result, () => undefined, () => undefined); if (result !== false) uncertain = true; live = false; throw unavailable();}
      // The business callback can change the original runtime/authority behind
      // an unchanged source-check closure. Revalidate that actual owner last.
      assertSource(); if (!live) throw unavailable();
    };
    const allowed = async () => {
      current(); const value = (await observe(Reflect.apply(authorize, admission, []))).value;
      if (value !== true) throw unavailable(); current();
    };
    return Object.freeze({async invoke(): Promise<ApprovedImageTaskObservationResult> {
      if (invoked) throw unavailable(); invoked = true;
      try {
        await allowed();
        const owned = (await observe(Reflect.apply(methods[1]!, source, [action]))).value;
        if (owned !== undefined) throw unavailable();
        await allowed(); current();
        // This is the actual IO continuation, after the last policy wait.
        const raw = (await observe(Reflect.apply(methods[action === "read" ? 2 : 3]!, source, []))).value;
        const captured = captureOriginalModelData(raw, unavailable);
        const value = readStrictPassiveRecord(captured, action === "read"
          ? ["requestId", "workspaceId", "taskType", "status", "concurrencyClass", "progress", "data", "error", "metadata", "queuedAt", "startedAt", "updatedAt", "completedAt", "recordType"]
          : ["requestId", "status", "cancelled", "message"]);
        if (value.requestId !== requestId ||
            action === "read" && (value.workspaceId !== workspaceId || value.taskType !== TaskType.IMAGE_GENERATION || "recordType" in value) ||
            action === "cancel" && typeof value.cancelled !== "boolean" ||
            !["queued", "running", "succeeded", "failed", "cancelled", "unknown"].includes(value.status as string)) throw unavailable();
        const status = value.status as RuntimeTaskStatus;
        let progress: {current?: number; total?: number; percent?: number} | undefined;
        if (action === "read" && value.progress !== undefined) {
          const row = readStrictPassiveRecord(value.progress, ["current", "total", "percent", "message", "unit", "details"]);
          progress = {};
          for (const key of ["current", "total", "percent"] as const) {
            const amount = row[key]; if (amount === undefined) continue;
            if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || amount > (key === "percent" ? 100 : Number.MAX_SAFE_INTEGER)) throw unavailable();
            progress[key] = amount;
          }
          if (progress.current !== undefined && progress.total !== undefined && progress.current > progress.total) throw unavailable();
          if (!Object.keys(progress).length) progress = undefined;
        }
        await allowed(); current();
        return action === "read" ? {kind: "read", requestId, workspaceId, status, ...(progress ? {progress: Object.freeze(progress)} : {})}
          : {kind: "cancel", requestId, status, cancelled: value.cancelled as boolean};
      } finally {closed = true;}
    }, isSettled() {return Promise.resolve(invoked && closed && !uncertain);}});
  } catch {return;}
}
