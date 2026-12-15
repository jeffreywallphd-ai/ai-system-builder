/** Routing restriction only. Actual Root/source business authority and original
 * physical settlement remain mandatory; task IDs and replies grant neither. */
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {types} from "node:util";
import {copyHeadlessModelPlanData} from "./headlessModelDownloadReview";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, readHeadlessPlanStepRequest,
  readHeadlessModelTaskRequest, readHeadlessModelTaskCancellationRequest, readHeadlessModelDownloadReviewRequest,
  readHeadlessTrainingTaskRequest, readHeadlessTrainingCompletionRequest, readHeadlessContextTaskRequest,
  readHeadlessDatasetTaskStatusRequest, readHeadlessDatasetTaskReviewRequest, readHeadlessSystemTestTaskRequest,
  readHeadlessSystemTestCancellationRequest, readHeadlessSystemBuildCancellationRequest,
  readHeadlessPlanStepResult, readHeadlessSystemLifecycleInputsRequest,
  readHeadlessImageActionRequest,
  type HeadlessPlanStepTarget} from "../../../contracts/headless";

const buildControlBrand = Symbol("original-build-control");
export interface OriginalHeadlessBuildControlBinding {readonly [buildControlBrand]: true}
const buildControls = new WeakMap<OriginalHeadlessBuildControlBinding, Readonly<{step: HeadlessPlanStepTarget; buildId: string}>>();
const imageControlBrand = Symbol("original-image-control");
export interface OriginalHeadlessImageControlBinding {readonly [imageControlBrand]: true}
const imageControls = new WeakMap<OriginalHeadlessImageControlBinding, Readonly<{step: HeadlessPlanStepTarget; taskId: string}>>();

/** Same original fresh-start ACK restriction as build controls. A replay or a
 * standalone task ID cannot adopt an image invocation or unlock its lane. */
export function captureOriginalHeadlessImageControl(original: Readonly<HeadlessPlanStepTarget>, raw: unknown): OriginalHeadlessImageControlBinding | undefined {
  try {
    const step = captureOriginalHeadlessTaskStep({version: HEADLESS_CONTRACT_VERSION, operation: "plan.run-step", input: copyHeadlessModelPlanData(original)});
    if (!step) return;
    const parsed = readHeadlessPlanStepResult(copyHeadlessModelPlanData(raw), step, {allowLocalFileSave: false, allowModelImageGeneration: true});
    if (!parsed.ok || !("operation" in parsed.value) || parsed.value.operation !== "models.generate-image" || parsed.value.kind !== "started") return;
    const handle: OriginalHeadlessImageControlBinding = Object.freeze({[imageControlBrand]: true as const});
    imageControls.set(handle, Object.freeze({step, taskId: parsed.value.reference.taskId})); return handle;
  } catch {return;}
}

/** Private original-Root observation only. The caller must also prove that the
 * same actual invocation registered its originals. This handle never supplies
 * permission, a new invocation, native completion or a transferable task ID. */
export function captureOriginalHeadlessBuildControl(original: Readonly<HeadlessPlanStepTarget>, raw: unknown): OriginalHeadlessBuildControlBinding | undefined {
  try {
    const step = captureOriginalHeadlessTaskStep({version: HEADLESS_CONTRACT_VERSION, operation: "plan.run-step",
      input: copyHeadlessModelPlanData(original)});
    if (!step) return;
    const parsed = readHeadlessPlanStepResult(copyHeadlessModelPlanData(raw), step,
      {allowLocalFileSave: false, allowSystemBuilds: true});
    if (!parsed.ok) return;
    const result = parsed.value;
    if (!("operation" in result) || result.operation !== "systems.request-build" || result.kind !== "started") return;
    const handle: OriginalHeadlessBuildControlBinding = Object.freeze({[buildControlBrand]: true as const});
    buildControls.set(handle, Object.freeze({step, buildId: result.reference.buildId}));
    return handle;
  } catch {return;}
}

export function captureOriginalHeadlessTaskStep(raw: unknown): Readonly<HeadlessPlanStepTarget> | undefined {
  try {
    const outer = readStrictPassiveRecord(raw, ["version", "operation", "input", "transient"]);
    const input = readStrictPassiveRecord(outer.input, ["hostIncarnationId", "workspaceId", "fingerprint", "approvalRevision", "step"]);
    if (!isHeadlessHostIncarnationId(input.hostIncarnationId)) return;
    const parsed = readHeadlessPlanStepRequest(raw, input.hostIncarnationId, {allowModelImageGeneration: true});
    // Retain identity only, never the original transient query or tool result.
    return parsed.ok ? Object.freeze({...parsed.request.input}) : undefined;
  } catch {return;}
}

type Selected = {readonly ok: false} | {readonly ok: true; readonly request: {readonly input: {
  readonly hostIncarnationId: string; readonly workspaceId: string;
  readonly selection: {readonly kind: string; readonly fingerprint?: string; readonly step?: number};
}}};

export function matchesOriginalHeadlessTaskControl(original: Readonly<HeadlessPlanStepTarget>, raw: unknown,
  buildControl?: OriginalHeadlessBuildControlBinding, imageControl?: OriginalHeadlessImageControlBinding): boolean {
  try {
    if (types.isProxy(original) || types.isProxy(raw)) return false;
    const binding = captureOriginalHeadlessTaskStep({version: HEADLESS_CONTRACT_VERSION, operation: "plan.run-step", input: original});
    if (!binding) return false;
    const copied = copyHeadlessModelPlanData(raw);
    const outer = readStrictPassiveRecord(copied, ["version", "operation", "input"]), host = binding.hostIncarnationId;
    const matches = (parsed: Selected) => parsed.ok && parsed.request.input.hostIncarnationId === host &&
      parsed.request.input.workspaceId === binding.workspaceId && parsed.request.input.selection.kind === "plan-step" &&
      parsed.request.input.selection.fingerprint === binding.fingerprint && parsed.request.input.selection.step === binding.step;
    const sameStep = (input: HeadlessPlanStepTarget) => input.hostIncarnationId === host && input.workspaceId === binding.workspaceId &&
      input.fingerprint === binding.fingerprint && input.approvalRevision === binding.approvalRevision && input.step === binding.step;
    switch (outer.operation) {
      case "models.image-task": case "models.review-images": case "models.cancel-image": {
        if (!imageControl || types.isProxy(imageControl)) return false;
        const captured = imageControls.get(imageControl), parsed = readHeadlessImageActionRequest(copied, host);
        return !!captured && sameStep(captured.step) && parsed.ok && parsed.request.operation !== "models.preview-image-inputs" &&
          parsed.request.input.workspaceId === binding.workspaceId && parsed.request.input.taskId === captured.taskId &&
          (parsed.request.operation !== "models.cancel-image" || sameStep(parsed.request.input));
      }
      case "systems.lifecycle-inputs": {
        if (!buildControl || types.isProxy(buildControl)) return false;
        const captured = buildControls.get(buildControl), parsed = readHeadlessSystemLifecycleInputsRequest(copied, host);
        return !!captured && sameStep(captured.step) && parsed.ok && parsed.request.input.workspaceId === binding.workspaceId &&
          parsed.request.input.selection.kind === "build" && parsed.request.input.selection.buildId === captured.buildId;
      }
      case "models.task": return matches(readHeadlessModelTaskRequest(raw, host));
      case "models.cancel-download": return matches(readHeadlessModelTaskCancellationRequest(raw, host));
      case "models.review-download": return matches(readHeadlessModelDownloadReviewRequest(raw, host));
      case "models.training-task": case "models.cancel-training": return matches(readHeadlessTrainingTaskRequest(raw, host));
      case "models.review-training": return matches(readHeadlessTrainingCompletionRequest(raw, host));
      case "context.task": return matches(readHeadlessContextTaskRequest(raw, host));
      case "data.dataset-task-status": return matches(readHeadlessDatasetTaskStatusRequest(raw, host));
      case "data.dataset-task-review": return matches(readHeadlessDatasetTaskReviewRequest(raw, host));
      case "systems.test-task": return matches(readHeadlessSystemTestTaskRequest(raw, host));
      case "systems.cancel-test": {const parsed = readHeadlessSystemTestCancellationRequest(raw, host); return parsed.ok && sameStep(parsed.request.input);}
      case "systems.cancel-build": {const parsed = readHeadlessSystemBuildCancellationRequest(raw, host); return parsed.ok && sameStep(parsed.request.input);}
      default: return false;
    }
  } catch {return false;}
}
