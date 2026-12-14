import {isDeepStrictEqual, types} from "node:util";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {isWorkspaceId} from "../../../contracts/workspace";
import {TaskType} from "../../../contracts/runtime";
import type {HeadlessAutomationInvocation} from "../../ports/headless-automation";
import type {ApprovedImageOutputReviewAdmission, OriginalApprovedImageOutputReviewResult} from "../../ports/image/approved-image-output-review.port";
import type {GeneratedImageOutputInspectionPort, GeneratedImageOutputInspectionResult, GeneratedImageOutputInspectionTarget} from "../../ports/image/approved-generated-image-output-read.port";
import {captureOriginalModelData, observeOriginalModelPromise, originalModelMethod} from "../model/original-model-task-support";

const unavailable = () => Error("The original generated image review is unavailable.");
function component(value: unknown): value is string {
  return typeof value === "string" && value.length <= 240 && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value) &&
    !value.includes("..") && !value.endsWith(".") && !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(value);
}

/** Original private task/file join. Preparation grants no read authority or IO.
 * Its exact enclosing invocation must be retained before entry. */
export function prepareOriginalApprovedImageOutputReview(options: {
  readonly requestId: string; readonly workspaceId: string;
  readonly width: number; readonly height: number; readonly count: number;
  readonly admission: ApprovedImageOutputReviewAdmission;
  readonly source: {assertCurrent(): void; assertOwned(): Promise<void>; read(): Promise<unknown>;
    prepareInspection: GeneratedImageOutputInspectionPort["prepareInspection"]};
}): HeadlessAutomationInvocation<OriginalApprovedImageOutputReviewResult> | undefined {
  try {
    if (types.isProxy(options)) throw unavailable();
    const keys = ["requestId", "workspaceId", "width", "height", "count", "admission", "source"];
    const initial = readStrictPassiveRecord(options, keys), {requestId, workspaceId, width, height, count} = options;
    if (Object.keys(initial).length !== keys.length || typeof requestId !== "string" ||
        !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(requestId) || hasKnownPassiveCredential(requestId) || !isWorkspaceId(workspaceId) ||
        ![width, height].every(n => Number.isSafeInteger(n) && n >= 64 && n <= 4096) || !Number.isSafeInteger(count) || count < 1 || count > 8) throw unavailable();
    const source = options.source, admission = options.admission;
    if (types.isProxy(source) || types.isProxy(admission)) throw unavailable();
    const sourceKeys = ["assertCurrent", "assertOwned", "read", "prepareInspection"] as const, authorityKeys = ["isCurrent", "authorize"] as const;
    const sourceFields = readStrictPassiveRecord(source, sourceKeys), authorityFields = readStrictPassiveRecord(admission, authorityKeys);
    if (Object.keys(sourceFields).length !== 4 || Object.keys(authorityFields).length !== 2) throw unavailable();
    const methods = sourceKeys.map(key => originalModelMethod(source, key, unavailable));
    const isCurrent = originalModelMethod(admission, "isCurrent", unavailable), authorize = originalModelMethod(admission, "authorize", unavailable);
    if (methods.some(method => !method) || !isCurrent || !authorize) throw unavailable();
    let invoked = false, closed = false, uncertain = false, live = true, observation: Promise<boolean> | undefined;
    const children: {original: object; invoke: Function; settled: Function}[] = [];
    const observe = async (raw: unknown): Promise<{value: unknown}> => {
      const pending = observeOriginalModelPromise(raw, value => ({ok: true, value}), () => ({ok: false}));
      if (!pending || Object.getOwnPropertyDescriptor(raw, "then")) {uncertain = true; throw unavailable();}
      const box = await pending as {ok: boolean; value?: unknown}; if (!box.ok) throw unavailable(); return {value: box.value};
    };
    const structure = () => {
      const row = readStrictPassiveRecord(options, keys), authority = readStrictPassiveRecord(admission, authorityKeys), original = readStrictPassiveRecord(source, sourceKeys);
      if (Object.keys(row).length !== keys.length || Object.keys(initial).some(key => row[key] !== initial[key]) ||
          sourceKeys.some((key, index) => original[key] !== sourceFields[key] || originalModelMethod(source, key, unavailable) !== methods[index]) ||
          authorityKeys.some(key => authority[key] !== authorityFields[key])) throw unavailable();
    };
    const assertSource = () => {
      structure(); const result: unknown = Reflect.apply(methods[0]!, source, []);
      if (result !== undefined) {observeOriginalModelPromise(result, () => undefined, () => undefined); uncertain = true; throw unavailable();}
      structure();
    };
    const current = () => {
      assertSource(); if (!live) throw unavailable();
      const yes: unknown = Reflect.apply(isCurrent, admission, []);
      if (yes !== true) {observeOriginalModelPromise(yes, () => undefined, () => undefined); if (yes !== false) uncertain = true; live = false; throw unavailable();}
      assertSource(); if (!live) throw unavailable();
    };
    const allowed = async () => {
      current(); const yes = (await observe(Reflect.apply(authorize, admission, []))).value;
      if (yes !== true) throw unavailable(); current();
    };
    const readSelections = (raw: unknown): readonly Readonly<GeneratedImageOutputInspectionTarget>[] => {
      const row = readStrictPassiveRecord(captureOriginalModelData(raw, unavailable),
        ["requestId", "workspaceId", "taskType", "status", "concurrencyClass", "progress", "data", "error", "metadata", "queuedAt", "startedAt", "updatedAt", "completedAt", "recordType"]);
      if (row.requestId !== requestId || row.workspaceId !== workspaceId || row.taskType !== TaskType.IMAGE_GENERATION || row.status !== "succeeded" || "recordType" in row) throw unavailable();
      const data = readStrictPassiveRecord(row.data, ["outputs"]);
      if (Object.keys(data).length !== 1 || !Array.isArray(data.outputs) || data.outputs.length !== count) throw unavailable();
      const seen = new Set<string>();
      return Object.freeze(data.outputs.map(raw => {
        const output = readStrictPassiveRecord(raw, ["type", "engine", "fileName", "subfolder", "mediaType", "promptId", "width", "height", "workspaceId"]);
        const subfolder = output.subfolder ?? "";
        if (output.type !== "image" || output.engine !== "comfyui" || !component(output.fileName) || !/\.png$/i.test(output.fileName) ||
            typeof subfolder !== "string" || subfolder.length > 1024 || subfolder !== "" && subfolder.split("/").some(part => !component(part)) ||
            output.workspaceId !== undefined && output.workspaceId !== workspaceId || output.mediaType !== undefined && output.mediaType !== "image/png" ||
            output.width !== undefined && output.width !== width || output.height !== undefined && output.height !== height ||
            output.promptId !== undefined && (typeof output.promptId !== "string" || output.promptId.length > 128)) throw unavailable();
        const identity = subfolder + "/" + output.fileName;
        if (seen.has(identity)) throw unavailable(); seen.add(identity);
        return Object.freeze({fileName: output.fileName, subfolder, width, height});
      }));
    };
    const readOriginal = async () => {
      current(); const raw = (await observe(Reflect.apply(methods[2]!, source, []))).value; current(); return readSelections(raw);
    };
    const inspectFacts = (raw: unknown): Readonly<GeneratedImageOutputInspectionResult> => {
      const row = readStrictPassiveRecord(captureOriginalModelData(raw, unavailable), ["mediaType", "width", "height", "byteLength", "sha256", "verification"]);
      if (Object.keys(row).length !== 6 || row.mediaType !== "image/png" || row.width !== width || row.height !== height ||
          typeof row.byteLength !== "number" || !Number.isSafeInteger(row.byteLength) || row.byteLength < 57 || row.byteLength > 512 * 1024 * 1024 ||
          typeof row.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(row.sha256)) throw unavailable();
      const verification = readStrictPassiveRecord(row.verification, ["format", "localBytes", "taskLineage", "nativeCustody"]);
      if (Object.keys(verification).length !== 4 || verification.format !== "png-structure-and-scanlines" || verification.localBytes !== "sha256-current-local" ||
          verification.taskLineage !== "owner-required" || verification.nativeCustody !== "not-checked") throw unavailable();
      return Object.freeze({...row, verification: Object.freeze({...verification})}) as unknown as Readonly<GeneratedImageOutputInspectionResult>;
    };
    const childClosed = async (child: typeof children[number]) => {
      try {
        const fields = readStrictPassiveRecord(child.original, ["invoke", "isSettled"]);
        if (Object.keys(fields).length !== 2 || fields.invoke !== child.invoke || fields.isSettled !== child.settled) throw unavailable();
        const result = (await observe(Reflect.apply(child.settled, child.original, []))).value;
        if (typeof result !== "boolean") {uncertain = true; return false;}
        const final = readStrictPassiveRecord(child.original, ["invoke", "isSettled"]);
        if (final.invoke !== child.invoke || final.isSettled !== child.settled) throw unavailable();
        return result;
      } catch {uncertain = true; return false;}
    };
    return Object.freeze({async invoke(): Promise<OriginalApprovedImageOutputReviewResult> {
      if (invoked) throw unavailable(); invoked = true;
      try {
        await allowed();
        const owned = (await observe(Reflect.apply(methods[1]!, source, []))).value;
        if (owned !== undefined) throw unavailable(); await allowed();
        const selections = await readOriginal(), images: OriginalApprovedImageOutputReviewResult["images"][number][] = [];
        for (const selected of selections) {
          await allowed(); current();
          const raw: unknown = Reflect.apply(methods[3]!, source, [selected, Object.freeze({target: selected,
            assertCurrent: current, authorizeRead: async () => {await allowed();}})]);
          // The trusted port explicitly permits an inert unavailable result.
          // No child was entered; earlier children still own their IO evidence.
          if (raw === undefined) throw unavailable();
          if (!raw || types.isProxy(raw) || types.isPromise(raw)) {observeOriginalModelPromise(raw, () => undefined, () => undefined); uncertain = true; throw unavailable();}
          const previousUncertainty = uncertain; uncertain = true;
          const candidate = raw as HeadlessAutomationInvocation<unknown>;
          const fields = readStrictPassiveRecord(raw, ["invoke", "isSettled"]), invoke = originalModelMethod(candidate, "invoke", unavailable), settled = originalModelMethod(candidate, "isSettled", unavailable);
          if (Object.keys(fields).length !== 2 || !invoke || !settled) {uncertain = true; throw unavailable();}
          const child = {original: raw as object, invoke: invoke as Function, settled: settled as Function}; children.push(child); uncertain = previousUncertainty;
          // This original child enters even after withdrawal during inert
          // preparation; its own current fence closes a known unused frame.
          const result = (await observe(Reflect.apply(child.invoke, child.original, []))).value;
          if (!await childClosed(child)) throw unavailable();
          current(); images.push(Object.freeze({source: selected, image: inspectFacts(result)}));
        }
        await allowed();
        if (!isDeepStrictEqual(selections, await readOriginal())) throw unavailable();
        await allowed(); current();
        return Object.freeze({requestId, workspaceId, images: Object.freeze(images)});
      } catch {throw unavailable();}
      finally {closed = true;}
    }, isSettled() {
      if (!invoked || !closed || uncertain) return Promise.resolve(false);
      if (observation) return observation;
      observation = (async () => {
        for (const child of children) if (!await childClosed(child)) return false;
        return !uncertain;
      })().finally(() => {observation = undefined;});
      return observation;
    }});
  } catch {return;}
}
