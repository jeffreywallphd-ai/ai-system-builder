/** Routing restriction only. Actual Root/source business authority and original
 * physical settlement remain mandatory; task IDs and replies grant neither. */
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, readHeadlessPlanStepRequest,
  readHeadlessModelTaskRequest, readHeadlessModelTaskCancellationRequest, readHeadlessModelDownloadReviewRequest,
  readHeadlessTrainingTaskRequest, readHeadlessTrainingCompletionRequest, readHeadlessContextTaskRequest,
  readHeadlessDatasetTaskStatusRequest, readHeadlessDatasetTaskReviewRequest, readHeadlessSystemTestTaskRequest,
  readHeadlessSystemTestCancellationRequest, readHeadlessSystemBuildCancellationRequest,
  type HeadlessPlanStepTarget} from "../../../contracts/headless";

export function captureOriginalHeadlessTaskStep(raw: unknown): Readonly<HeadlessPlanStepTarget> | undefined {
  try {
    const outer = readStrictPassiveRecord(raw, ["version", "operation", "input", "transient"]);
    const input = readStrictPassiveRecord(outer.input, ["hostIncarnationId", "workspaceId", "fingerprint", "approvalRevision", "step"]);
    if (!isHeadlessHostIncarnationId(input.hostIncarnationId)) return;
    const parsed = readHeadlessPlanStepRequest(raw, input.hostIncarnationId);
    // Retain identity only, never the original transient query or tool result.
    return parsed.ok ? Object.freeze({...parsed.request.input}) : undefined;
  } catch {return;}
}

type Selected = {readonly ok: false} | {readonly ok: true; readonly request: {readonly input: {
  readonly hostIncarnationId: string; readonly workspaceId: string;
  readonly selection: {readonly kind: string; readonly fingerprint?: string; readonly step?: number};
}}};

export function matchesOriginalHeadlessTaskControl(original: Readonly<HeadlessPlanStepTarget>, raw: unknown): boolean {
  try {
    const binding = captureOriginalHeadlessTaskStep({version: HEADLESS_CONTRACT_VERSION, operation: "plan.run-step", input: original});
    if (!binding) return false;
    const outer = readStrictPassiveRecord(raw, ["version", "operation", "input"]), host = binding.hostIncarnationId;
    const matches = (parsed: Selected) => parsed.ok && parsed.request.input.hostIncarnationId === host &&
      parsed.request.input.workspaceId === binding.workspaceId && parsed.request.input.selection.kind === "plan-step" &&
      parsed.request.input.selection.fingerprint === binding.fingerprint && parsed.request.input.selection.step === binding.step;
    const sameStep = (input: HeadlessPlanStepTarget) => input.hostIncarnationId === host && input.workspaceId === binding.workspaceId &&
      input.fingerprint === binding.fingerprint && input.approvalRevision === binding.approvalRevision && input.step === binding.step;
    switch (outer.operation) {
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
