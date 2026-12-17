import {randomUUID} from "node:crypto";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {ASSISTANT_OWNED_TASK_LIMIT, readAssistantOwnedTask, withoutAssistantTaskObservation, type AssistantTaskControl,
  type AssistantOwnedTask, type AssistantTaskFamily, type AssistantTaskReview} from "../../../contracts/frontier-assistant";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_APPROVED_TURN_OPERATION, parseHeadlessApprovedTurnRequest,
  readHeadlessApprovedTurnResult, readHeadlessPlanStepResult, readHeadlessModelTaskValue, readHeadlessTrainingTaskReadResult,
  readHeadlessContextTaskValue, readHeadlessDatasetTaskStatusValue, readHeadlessDatasetTaskReviewValue,
  readHeadlessSystemLifecycleInputsReply, readHeadlessModelDownloadReviewResult,
  readHeadlessTrainingCompletionResult, readHeadlessWorkflowReadResult, parseHeadlessReadRequest,
  readHeadlessModelTaskCancellationResult, readHeadlessTrainingCancellationResult,
  readHeadlessSystemBuildCancellationRequest, readHeadlessSystemBuildCancellationResult,
  readHeadlessSystemTestCancellationRequest, readHeadlessSystemTestTaskResult,
  readHeadlessImageActionRequest, readHeadlessImageActionResult,
  type HeadlessPlanStepTarget, type HeadlessHostIncarnationId} from "../../../contracts/headless";
import type {WorkspaceId} from "../../../contracts/workspace";
import type {HeadlessToolCallOutcome, HeadlessToolCallContext} from "../../../application/ports/headless-tools";
import type {HeadlessAutomationInvocation} from "../../../application/ports/headless-automation";
import type {InAppAssistantTaskOutcome} from "../../../application/ports/frontier-assistant";
import {captureOriginalHeadlessTaskStep} from "./originalHeadlessTaskControlSelection";
import {copyHeadlessModelPlanData} from "./headlessModelDownloadReview";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";

const unavailable = () => new Error("The original task observation is unavailable.");
const passive = (raw: unknown, keys: readonly string[]) => {
  if (types.isProxy(raw)) throw unavailable(); return readStrictPassiveRecord(raw, keys);
};
type PlanIdentity = {readonly kind: "plan"; readonly step: Readonly<HeadlessPlanStepTarget>; readonly nativeId: string};
type ConversationIdentity = {readonly kind: "conversation"; readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly workspaceId: WorkspaceId; readonly sessionId: string; readonly turnId: string; readonly nativeId: string};
export interface InAppTrackedTask {
  readonly turnId: string;
  readonly identity: PlanIdentity | ConversationIdentity;
  readonly initial: AssistantOwnedTask;
}
export interface InAppTaskRecipe {
  readonly tool: Readonly<{name: string; argumentsJson: string}>;
  /** Exact expected decoded Root request, used only by trusted composition. */
  readonly root: Readonly<{version: typeof version; operation: string; input: object}>;
}
const families: Readonly<Record<string, AssistantTaskFamily>> = Object.freeze({
  "models.download": "model-download", "models.train": "model-training", "models.generate-image": "model-image", "data.prepare-local-dataset": "dataset",
  "context.generate-pack": "context", "context.generate-rag": "context", "context.query": "context",
  "systems.request-build": "system-build", "systems.test-build": "system-test",
});
const stoppable = (family: AssistantTaskFamily) => ["model-download", "model-training", "model-image", "system-build", "system-test"].includes(family);
const capabilities = Object.freeze({allowLocalFileSave: false, allowLocalDatasetPreparation: true, allowContextPackGeneration: true,
  allowContextRagGeneration: true, allowContextQuery: true, allowModelDownload: true, allowModelTraining: true,
  allowSystemBuilds: true, allowSystemTests: true, allowModelImageGeneration: true});
// Only freshly constructed private recipe objects reach this helper.
function fixedInput<T extends object>(value: T): Readonly<T> {
  for (const item of Object.values(value)) if (item && typeof item === "object") fixedInput(item);
  return Object.freeze(value);
}

/** Called only for the actual original Root return, never deserialized tool text.
 * Native/IO custody and current Root permission remain independent requirements. */
export function captureInAppAssistantTask(turnId: string, rawRequest: unknown, rawResult: unknown): InAppTrackedTask | undefined {
  try {
    const request = passive(rawRequest, ["version", "operation", "input", "transient"]);
    const ack = passive(copyHeadlessModelPlanData(rawResult), ["ok", "value"]);
    if (Object.keys(ack).length !== 2 || ack.ok !== true) return;
    let identity: InAppTrackedTask["identity"], family: AssistantTaskFamily;
    if (request.operation === HEADLESS_APPROVED_TURN_OPERATION) {
      const parsed = parseHeadlessApprovedTurnRequest(copyHeadlessModelPlanData(rawRequest));
      const result = readHeadlessApprovedTurnResult(ack);
      if (!parsed.ok || !result.ok) return;
      const {hostIncarnationId, workspaceId, sessionId} = parsed.request.input;
      identity = Object.freeze({kind: "conversation", hostIncarnationId, workspaceId, sessionId,
        turnId: result.value.turnId, nativeId: result.value.runId});
      family = "conversation";
    } else {
      // Retain no transient question, prompt, source text or user payload.
      const step = captureOriginalHeadlessTaskStep({version: request.version, operation: request.operation,
        input: copyHeadlessModelPlanData(request.input)});
      if (!step) return;
      const result = readHeadlessPlanStepResult(ack, step, capabilities);
      if (!result.ok || !("operation" in result.value) || result.value.kind !== "started") return;
      const selected = families[result.value.operation]; if (!selected) return; family = selected;
      const ref = passive(result.value.reference, ["workspaceId", "systemId", "revisionId", "buildId", "taskId"]);
      const nativeId = family === "system-build" ? ref.buildId : ref.taskId;
      if (typeof nativeId !== "string" || ref.workspaceId !== step.workspaceId) return;
      identity = Object.freeze({kind: "plan", step, nativeId});
    }
    const initial = readAssistantOwnedTask({id: randomUUID(), revision: 1, family, state: "accepted", percent: null,
      sourceStatus: "current", canStop: stoppable(family), stopState: stoppable(family) ? "not-requested" : "not-supported",
      settlement: "not-confirmed", retry: "unavailable", review: null,
      ...(identity.kind === "plan" ? {plan: {fingerprint: identity.step.fingerprint, step: identity.step.step}} : {})});
    return initial ? Object.freeze({turnId, identity, initial}) : undefined;
  } catch {return;}
}

/** These finite recipes are host-private. A renderer selects an issued task ID;
 * it cannot select a tool, Root operation, arbitrary argument or resource. */
export function inAppTaskRecipe(task: InAppTrackedTask, action: "read" | "review" | "stop"): InAppTaskRecipe | undefined {
  const identity = task.identity;
  if (identity.kind === "conversation") {
    if (action !== "read") return;
    const {hostIncarnationId, workspaceId, sessionId, turnId} = identity;
    const input = {hostIncarnationId, workspaceId, sessionId, turnId};
    return Object.freeze({tool: Object.freeze({name: "aisb_read_conversation_task", argumentsJson: JSON.stringify(input)}),
      root: Object.freeze({version, operation: "conversation-tasks.read", input: fixedInput(input)})});
  }
  const {hostIncarnationId, workspaceId, fingerprint, step, approvalRevision} = identity.step;
  const target = {hostIncarnationId, workspaceId}, selection = {kind: "plan-step" as const, fingerprint, step};
  let name: string, args: object, operation: string, input: object;
  switch (task.initial.family) {
    case "model-image": {
      if (action === "stop") {
        name = "aisb_run_approved_build_step"; operation = "models.cancel-image";
        args = {...target, fingerprint, approvalRevision, step, cancelImageTaskId: identity.nativeId};
        input = {...target, fingerprint, approvalRevision, step, taskId: identity.nativeId};
      } else {
        name = "aisb_model_workflow"; operation = action === "review" ? "models.review-images" : "models.image-task";
        args = {...target, selection: {kind: action === "review" ? "image-outputs" : "image-task", taskId: identity.nativeId}};
        input = {...target, taskId: identity.nativeId};
      }
      break;
    }
    case "model-download": case "model-training": {
      const training = task.initial.family === "model-training";
      if (action === "stop") {
        name = training ? "aisb_cancel_model_training" : "aisb_cancel_model_download";
        operation = training ? "models.cancel-training" : "models.cancel-download";
        args = input = {...target, selection};
      } else {
        name = "aisb_model_workflow";
        operation = training ? action === "review" ? "models.review-training" : "models.training-task" :
          action === "review" ? "models.review-download" : "models.task";
        input = {...target, selection};
        args = {...target, selection: training ? {kind: action === "review" ? "completed-training" : "training-task", task: selection} :
          action === "review" ? {kind: "completed-download", task: selection} : selection};
      }
      break;
    }
    case "context": {
      if (action === "stop") return;
      name = "aisb_context_task"; operation = "context.task"; args = input = {...target, selection}; break;
    }
    case "dataset": {
      if (action === "stop") return;
      name = action === "review" ? "aisb_dataset_task_review" : "aisb_dataset_task_status";
      operation = action === "review" ? "data.dataset-task-review" : "data.dataset-task-status";
      args = input = {...target, selection}; break;
    }
    case "system-test": {
      if (action === "stop") {
        name = "aisb_run_approved_build_step"; operation = "systems.cancel-test";
        args = {...target, fingerprint, step, approvalRevision, cancelTestTaskId: identity.nativeId};
        input = {...target, fingerprint, step, approvalRevision, taskId: identity.nativeId};
      } else {name = "aisb_read_system"; operation = "systems.test-task"; args = {...target, systemTest: selection}; input = {...target, selection};}
      break;
    }
    case "system-build": {
      if (action === "stop") {
        name = "aisb_run_approved_build_step"; operation = "systems.cancel-build";
        args = {...target, fingerprint, step, approvalRevision, cancelBuildId: identity.nativeId};
        input = {...target, fingerprint, step, approvalRevision, buildId: identity.nativeId};
      } else {
        name = "aisb_read_system"; operation = "systems.lifecycle-inputs";
        input = {...target, selection: {kind: "build", buildId: identity.nativeId}};
        args = {...target, lifecycle: {kind: "build", buildId: identity.nativeId}};
      }
      break;
    }
    default: return;
  }
  return Object.freeze({tool: Object.freeze({name, argumentsJson: JSON.stringify(args)}), root: Object.freeze({version, operation, input: fixedInput(input)})});
}

export interface InAppTaskObservation {
  readonly state: AssistantOwnedTask["state"];
  readonly percent: number | null;
  readonly review?: AssistantTaskReview | null;
  readonly progress?: AssistantOwnedTask["progress"];
}
/** Normalize the same typed native public summaries used by existing tools.
 * Returned status, review or percentages never assert physical cleanup. */
export function readInAppTaskObservation(task: InAppTrackedTask, outcome: HeadlessToolCallOutcome,
  action: "read" | "review"): InAppTaskObservation | undefined {
  try {
    if (outcome.kind !== "reply" || outcome.isError || outcome.resultJson.length > 256 * 1024 ||
        Buffer.byteLength(outcome.resultJson, "utf8") > 256 * 1024) return;
    const recipe = inAppTaskRecipe(task, action); if (!recipe) return;
    const raw: unknown = JSON.parse(outcome.resultJson);
    const systemTest = task.initial.family === "system-test";
    const outer = passive(raw, systemTest ? ["ok", "value"] : ["ok", "operation", "value"]);
    if (Object.keys(outer).length !== (systemTest ? 2 : 3) || outer.ok !== true || !systemTest && outer.operation !== recipe.root.operation) return;
    const identity = task.identity;
    if (identity.kind === "conversation") {
      const request = parseHeadlessReadRequest(recipe.root, identity.hostIncarnationId); if (!request.ok) return;
      const parsed = readHeadlessWorkflowReadResult(raw, request.request);
      if (!parsed.ok || parsed.operation !== "conversation-tasks.read" || parsed.value.run?.runId !== identity.nativeId) return;
      const state = parsed.value.turnStatus;
      return {state: state === "succeeded" ? "succeeded" : state === "cancelled" ? "cancelled" :
        ["failed", "invalid", "stale", "retryable", "blocked"].includes(state) ? "failed" : state === "submitted" ? "queued" : "running", percent: null};
    }
    const {hostIncarnationId, workspaceId, fingerprint, step} = identity.step;
    const target = {hostIncarnationId, workspaceId, selection: {kind: "plan-step" as const, fingerprint, step}};
    switch (task.initial.family) {
      case "model-image": {
        const request = readHeadlessImageActionRequest(recipe.root, hostIncarnationId);
        if (!request.ok) return;
        const parsed = readHeadlessImageActionResult(raw, request.request);
        if (!parsed.ok || parsed.operation !== "models.image-task" && parsed.operation !== "models.review-images" || parsed.value.taskId !== identity.nativeId) return;
        if (parsed.operation === "models.review-images") return {state: "review-required", percent: 100,
          review: {verification: "current-observation", facts: [{label: "files", value: parsed.value.images.length},
            {label: "bytes", value: parsed.value.images.reduce((total, image) => total + image.byteLength, 0)}]}};
        return {state: parsed.value.status === "unknown" ? "unconfirmed" : parsed.value.status, percent: parsed.value.progress?.percent ?? null};
      }
      case "model-download": {
        if (action === "review") {
          const parsed = readHeadlessModelDownloadReviewResult(raw, target);
          if (!parsed.ok || parsed.value.taskId !== identity.nativeId) return;
          return {state: "succeeded", percent: 100, review: {verification: "recorded-at-completion", facts: [
            {label: "files", value: parsed.value.selectedFileCount}, {label: "bytes", value: parsed.value.totalBytes}]}};
        }
        if (outer.operation !== "models.task") return;
        const value = readHeadlessModelTaskValue(outer.value, target);
        return value?.taskId === identity.nativeId ? {state: value.state === "unknown" ? "unconfirmed" : value.state, percent: value.percent} : undefined;
      }
      case "model-training": {
        if (action === "review") {
          const parsed = readHeadlessTrainingCompletionResult(raw, target);
          if (!parsed.ok || parsed.value.taskId !== identity.nativeId) return;
          return {state: "succeeded", percent: null, review: {verification: "recorded-at-completion", facts:
            parsed.value.candidate.recordedSizeBytes === null ? [] : [{label: "bytes", value: parsed.value.candidate.recordedSizeBytes}]}};
        }
        const parsed = readHeadlessTrainingTaskReadResult(raw, target);
        return parsed.ok && parsed.value.taskId === identity.nativeId ? {state: parsed.value.state, percent: parsed.value.percent,
          progress: {kind: "training", ...parsed.value.progress}} : undefined;
      }
      case "context": {
        if (outer.operation !== "context.task") return;
        const value = readHeadlessContextTaskValue(outer.value, target.selection); if (!value || value.taskId !== identity.nativeId) return;
        return {state: value.state, percent: null, review: value.review ? {verification: "recorded-at-completion", facts: [
          {label: "sources", value: value.review.sourceCount}, {label: "chunks", value: value.review.chunkCount},
          {label: "bytes", value: value.review.sizeBytes}]} : null};
      }
      case "dataset": {
        const reviewed = action === "review" ? readHeadlessDatasetTaskReviewValue(outer.value, target.selection) : undefined;
        const value = action === "review" ? reviewed :
          readHeadlessDatasetTaskStatusValue(outer.value, target.selection);
        if (!value || value.taskId !== identity.nativeId || outer.operation !== recipe.root.operation) return;
        return {state: value.state, percent: null, ...(reviewed ? {review: reviewed.review ? {verification: "recorded-at-completion" as const,
          facts: [{label: "accepted-rows" as const, value: reviewed.review.counts.acceptedRows},
            {label: "quarantined-rows" as const, value: reviewed.review.counts.quarantinedRows}]} : null} : {})};
      }
      case "system-test": {
        const request = {version, operation: "systems.test-task", input: target} as const;
        const parsed = readHeadlessSystemTestTaskResult(raw, request);
        if (!parsed.ok || parsed.value.taskId !== identity.nativeId || parsed.value.approvalRevision !== identity.step.approvalRevision) return;
        const value = parsed.value;
        return {state: value.state, percent: value.progress.completedCases / value.progress.totalCases * 100,
          progress: {kind: "checks", completedCases: value.progress.completedCases, totalCases: value.progress.totalCases},
          review: value.report ? {verification: "recorded-at-completion", facts: [
            {label: "passed-cases", value: value.report.counts.passed}, {label: "failed-cases", value: value.report.counts.failed}]} : null};
      }
      case "system-build": {
        const parsedRequest = parseHeadlessReadRequest(recipe.root, hostIncarnationId);
        if (!parsedRequest.ok || parsedRequest.request.operation !== "systems.lifecycle-inputs") return;
        const parsed = readHeadlessSystemLifecycleInputsReply(raw, parsedRequest.request);
        if (!parsed.ok || parsed.operation !== "systems.lifecycle-inputs" || parsed.value.kind !== "build" || parsed.value.buildId !== identity.nativeId) return;
        return {state: parsed.value.buildStatus, percent: null};
      }
    }
  } catch {return;}
}

function cancellation(task: InAppTrackedTask, outcome: HeadlessToolCallOutcome):
  (InAppTaskObservation & {readonly requested: boolean}) | undefined {
  try {
    if (task.identity.kind !== "plan" || outcome.kind !== "reply" || outcome.isError ||
        Buffer.byteLength(outcome.resultJson, "utf8") > 256 * 1024) return;
    const raw: unknown = JSON.parse(outcome.resultJson), {step, nativeId} = task.identity;
    if (task.initial.family === "model-image") {
      const recipe = inAppTaskRecipe(task, "stop"); if (!recipe) return;
      const request = readHeadlessImageActionRequest(recipe.root, step.hostIncarnationId); if (!request.ok) return;
      const result = readHeadlessImageActionResult(raw, request.request);
      return result.ok && result.operation === "models.cancel-image" && result.value.taskId === nativeId ? {
        state: result.value.status === "unknown" ? "unconfirmed" : result.value.status, percent: null, requested: result.value.cancelled} : undefined;
    }
    const systemTest = task.initial.family === "system-test";
    const outer = passive(raw, systemTest ? ["ok", "value"] : ["ok", "operation", "value"]), recipe = inAppTaskRecipe(task, "stop");
    if (!recipe || Object.keys(outer).length !== (systemTest ? 2 : 3) || outer.ok !== true || !systemTest && outer.operation !== recipe.root.operation) return;
    const input = {hostIncarnationId: step.hostIncarnationId, workspaceId: step.workspaceId,
      selection: {kind: "plan-step" as const, fingerprint: step.fingerprint, step: step.step}};
    if (task.initial.family === "model-download") {
      const parsed = readHeadlessModelTaskCancellationResult(raw, input);
      return parsed.ok && parsed.value.taskId === nativeId ? {state: parsed.value.state === "unknown" ? "unconfirmed" : parsed.value.state,
        percent: parsed.value.percent, requested: parsed.value.cancellationAccepted} : undefined;
    }
    if (task.initial.family === "model-training") {
      const parsed = readHeadlessTrainingCancellationResult(raw, input);
      return parsed.ok && parsed.value.taskId === nativeId ? {state: parsed.value.state, percent: parsed.value.percent,
        progress: {kind: "training", ...parsed.value.progress}, requested: parsed.value.cancellation === "requested-unconfirmed"} : undefined;
    }
    if (task.initial.family === "system-test") {
      const request = readHeadlessSystemTestCancellationRequest({version, operation: "systems.cancel-test", input: {...step, taskId: nativeId}}, step.hostIncarnationId);
      if (!request.ok) return;
      const parsed = readHeadlessSystemTestTaskResult(raw, request.request);
      return parsed.ok && parsed.value.taskId === nativeId ? {state: parsed.value.state, percent: null,
        requested: parsed.value.cancellationRequested} : undefined;
    }
    if (task.initial.family === "system-build") {
      const request = readHeadlessSystemBuildCancellationRequest({version, operation: "systems.cancel-build", input: {...step, buildId: nativeId}}, step.hostIncarnationId);
      if (!request.ok) return;
      const parsed = readHeadlessSystemBuildCancellationResult(raw, request.request.input);
      return parsed.ok ? {state: parsed.value.state, percent: null, requested: parsed.value.cancellationAccepted} : undefined;
    }
  } catch {return;}
}

function originalMethod(owner: object, name: string): Function {
  for (let at: object | null = owner, depth = 0; at; at = Object.getPrototypeOf(at), depth++) {
    if (depth >= 8 || types.isProxy(at)) throw unavailable();
    const field = Object.getOwnPropertyDescriptor(at, name); if (!field) continue;
    if (!("value" in field) || typeof field.value !== "function" || types.isProxy(field.value)) throw unavailable();
    return field.value;
  }
  throw unavailable();
}
async function originalValue(read: () => unknown): Promise<{ok: true; value: unknown} | {ok: false}> {
  try {
    const pending = read(), observed = observeOriginalHeadlessPromise(pending, value => ({ok: true as const, value}), () => ({ok: false as const}));
    if (!observed) return {ok: false};
    if (Object.getOwnPropertyDescriptor(pending, "then")) {void Promise.prototype.then.call(observed, undefined, () => {}); return {ok: false};}
    return await observed as {ok: true; value: unknown} | {ok: false};
  } catch {return {ok: false};}
}
function toolOutcome(raw: unknown): HeadlessToolCallOutcome | undefined {
  try {
    const row = passive(raw, ["kind", "resultJson", "isError", "code"]);
    if (row.kind === "reply" && Object.keys(row).length === 3 && typeof row.resultJson === "string" &&
        Buffer.byteLength(row.resultJson, "utf8") <= 256 * 1024 && typeof row.isError === "boolean")
      return {kind: "reply", resultJson: row.resultJson, isError: row.isError};
    if (row.kind === "not-dispatched" && Object.keys(row).length === 2 &&
        ["headless.invalid-request", "headless.unavailable", "headless.busy"].includes(row.code as string))
      return {kind: row.kind, code: row.code as "headless.invalid-request" | "headless.unavailable" | "headless.busy"};
    if (row.kind === "unconfirmed" && Object.keys(row).length === 2 && row.code === "headless.unavailable") return {kind: row.kind, code: row.code};
  } catch {return;}
}
function knownCancellationDenial(outcome: HeadlessToolCallOutcome | undefined): boolean {
  if (outcome?.kind === "not-dispatched") return true;
  try {
    if (outcome?.kind !== "reply" || outcome.isError || Buffer.byteLength(outcome.resultJson, "utf8") > 256 * 1024) return false;
    const row = passive(JSON.parse(outcome.resultJson), ["ok", "code"]);
    return Object.keys(row).length === 2 && row.ok === false &&
      ["headless.invalid-request", "headless.forbidden", "headless.unsupported-operation", "headless.host-changed"].includes(row.code as string);
  } catch {return false;}
}

export interface InAppAssistantTasksOptions {
  readonly isCurrent: () => boolean;
  readonly invokeHeld: (task: InAppTrackedTask, recipe: InAppTaskRecipe, control: HeadlessToolCallContext) => Promise<HeadlessToolCallOutcome>;
  /** Prepare only a finite fresh read, after positively confirmed original
   * retirement. Composition must retain actual Root IO before dispatch. */
  readonly prepareHistory?: (task: InAppTrackedTask, recipe: InAppTaskRecipe, control: HeadlessToolCallContext) =>
    HeadlessAutomationInvocation<HeadlessToolCallOutcome> | undefined;
  readonly observeNative: () => Promise<boolean>;
}

type TrackedTaskRow = {task: InAppTrackedTask; card: AssistantOwnedTask};

/** One original app-session cache. Data does not own a job. Original native
 * controls and fresh authorized history reads keep distinct IO lifetimes. */
export function composeInAppAssistantTasks(options: InAppAssistantTasksOptions) {
  const {isCurrent, invokeHeld, prepareHistory, observeNative} = options;
  const rows = new Map<string, TrackedTaskRow>();
  let busy = false, observing = false, fault = false, nativeConfirmed = false, generation = 0;
  let history: {source: HeadlessAutomationInvocation<HeadlessToolCallOutcome>; invoke: Function; observe: Function} | undefined;
  const fixed = () => options.isCurrent === isCurrent && options.invokeHeld === invokeHeld &&
    options.prepareHistory === prepareHistory && options.observeNative === observeNative;
  const live = () => {try {return !fault && fixed() && isCurrent() === true && fixed();} catch {return false;}};
  const update = (row: {card: AssistantOwnedTask}, patch: Partial<AssistantOwnedTask>) => {
    const value = {...row.card, ...patch};
    value.canStop = value.sourceStatus === "current" && value.settlement !== "confirmed" && value.stopState === "not-requested" &&
      stoppable(value.family) && ["accepted", "queued", "running", "processing-result"].includes(value.state);
    value.retry = nativeConfirmed && !history && value.sourceStatus === "current" && value.settlement === "confirmed" &&
      ["failed", "cancelled", "unavailable"].includes(value.state) ? "new-plan-required" : "unavailable";
    if (value.sourceStatus !== "current") {value.percent = null; value.review = null; value.progress = undefined;}
    if (value.progress === undefined) delete value.progress;
    const parsed = readAssistantOwnedTask(value); if (!parsed) throw unavailable();
    if (JSON.stringify(parsed) === JSON.stringify(row.card)) return;
    if (row.card.revision >= Number.MAX_SAFE_INTEGER) throw unavailable();
    row.card = Object.freeze({...parsed, revision: row.card.revision + 1});
  };
  const observed = (selected?: TrackedTaskRow): InAppAssistantTaskOutcome => Object.freeze({kind: "observed",
    tasks: Object.freeze([...rows.values()].map(row => (!selected || selected === row) && row.card.sourceStatus === "current"
      ? row.card : withoutAssistantTaskObservation(row.card)))});
  const historySettled = async () => {
    const original = history; if (!original) return true;
    try {
      if (originalMethod(original.source, "invoke") !== original.invoke || originalMethod(original.source, "isSettled") !== original.observe) return false;
      const result = await originalValue(() => Reflect.apply(original.observe, original.source, []));
      if (!result.ok || result.value !== true || history !== original ||
          originalMethod(original.source, "invoke") !== original.invoke || originalMethod(original.source, "isSettled") !== original.observe) return false;
      history = undefined; return true;
    } catch {return false;}
  };
  const originalSettled = async () => {
    if (!fixed()) return false;
    const mine = generation;
    const result = await originalValue(() => Reflect.apply(observeNative, options, []));
    nativeConfirmed = result.ok && result.value === true && fixed() && mine === generation;
    return nativeConfirmed;
  };
  async function query(row: TrackedTaskRow, action: "read" | "review" | "stop",
    active: HeadlessToolCallContext): Promise<HeadlessToolCallOutcome | undefined> {
    const recipe = inAppTaskRecipe(row.task, action); if (!recipe || !live() || active.isCurrent() !== true || active.signal.aborted) return;
    if (!await historySettled() || !live() || active.isCurrent() !== true) return;
    const result = await originalValue(() => Reflect.apply(invokeHeld, options, [row.task, recipe, active]));
    const held = result.ok ? toolOutcome(result.value) : undefined;
    if (!held || !live() || active.isCurrent() !== true) return held;
    if (held.kind !== "not-dispatched" || action === "stop" || !prepareHistory) return held;
    // An active/unknown original can never select a fresh read as a workaround.
    if (!await originalSettled() || !live() || active.isCurrent() !== true) return held;
    const source = Reflect.apply(prepareHistory, options, [row.task, recipe, active]) as HeadlessAutomationInvocation<HeadlessToolCallOutcome> | undefined;
    if (!source || types.isProxy(source)) return held;
    const original = {source, invoke: originalMethod(source, "invoke"), observe: originalMethod(source, "isSettled")};
    history = original; // Retain before entering the actual original read.
    const fresh = await originalValue(() => Reflect.apply(original.invoke, source, []));
    if (!await historySettled() || !live() || active.isCurrent() !== true) return {kind: "unconfirmed", code: "headless.unavailable"};
    return fresh.ok ? toolOutcome(fresh.value) : undefined;
  }
  async function readRow(row: TrackedTaskRow, active: HeadlessToolCallContext) {
    const result = await query(row, "read", active);
    if (!live() || active.isCurrent() !== true) return false;
    const value = result ? readInAppTaskObservation(row.task, result, "read") : undefined;
    if (!value) {update(row, {sourceStatus: result?.kind === "unconfirmed" ? "unconfirmed" : "unavailable"}); return true;}
    update(row, {...value, sourceStatus: "current", review: value.review ?? null, progress: value.progress});
    if (["succeeded", "review-required", "saved"].includes(value.state) && inAppTaskRecipe(row.task, "review")) {
      const reviewed = await query(row, "review", active);
      if (!live() || active.isCurrent() !== true) return false;
      const facts = reviewed ? readInAppTaskObservation(row.task, reviewed, "review") : undefined;
      if (facts) update(row, {...facts, sourceStatus: "current", review: facts.review ?? null, progress: facts.progress});
    }
    return true;
  }
  return Object.freeze({
    canCaptureTask: () => live() && rows.size < ASSISTANT_OWNED_TASK_LIMIT,
    capture(turnId: string, request: unknown, result: unknown) {
      if (!live()) return;
      const task = captureInAppAssistantTask(turnId, request, result); if (!task) return;
      const identity = task.identity;
      const key = identity.kind === "plan" ? identity.step.fingerprint + ":" + identity.step.approvalRevision + ":" + identity.step.step :
        identity.sessionId + ":" + identity.turnId;
      const existing = rows.get(key);
      if (existing) {
        if (existing.task.identity.nativeId !== identity.nativeId || existing.task.initial.family !== task.initial.family) {
          fault = true; update(existing, {sourceStatus: "unconfirmed"});
        }
        return;
      }
      if (rows.size >= ASSISTANT_OWNED_TASK_LIMIT) {fault = true; return;}
      nativeConfirmed = false; generation++;
      rows.set(key, {task, card: task.initial});
      for (const row of rows.values()) update(row, {});
    },
    hasPendingIO: () => busy || observing || !!history || fault,
    async readTasks(active: HeadlessToolCallContext): Promise<InAppAssistantTaskOutcome> {
      if (busy || observing || !live() || active.isCurrent() !== true) return {kind: "not-dispatched"};
      busy = true;
      try {
        if (!await historySettled()) return {kind: "unconfirmed"};
        for (const row of rows.values()) if (!await readRow(row, active)) return {kind: "unconfirmed"};
        if (await originalSettled()) for (const row of rows.values()) update(row, {settlement: "confirmed"});
        return live() && active.isCurrent() === true ? observed() : {kind: "unconfirmed"};
      } catch {fault = true; return {kind: "unconfirmed"};}
      finally {busy = false;}
    },
    async controlTask(selection: AssistantTaskControl, active: HeadlessToolCallContext): Promise<InAppAssistantTaskOutcome> {
      const row = [...rows.values()].find(row => row.card.id === selection.taskId);
      if (busy || observing || !row || !live() || active.isCurrent() !== true || row.card.revision !== selection.expectedTaskRevision ||
          selection.action === "stop" && !row.card.canStop) return {kind: "not-dispatched"};
      busy = true;
      try {
        if (selection.action === "read") {
          if (!await readRow(row, active)) return {kind: "unconfirmed"};
        } else {
          const result = await query(row, "stop", active);
          if (!live() || active.isCurrent() !== true) return {kind: "unconfirmed"};
          const value = result ? cancellation(row.task, result) : undefined;
          if (value) {const {requested, ...data} = value;
            update(row, {...data, sourceStatus: "current", review: null, progress: data.progress,
              stopState: requested ? "requested" : row.card.stopState});
          } else if (knownCancellationDenial(result)) update(row, {sourceStatus: "unavailable"});
          else {update(row, {sourceStatus: "unconfirmed", stopState: "unconfirmed"}); return {kind: "unconfirmed"};}
        }
        if (await originalSettled()) for (const current of rows.values()) update(current, {settlement: "confirmed"});
        return live() && active.isCurrent() === true ? observed(row) : {kind: "unconfirmed"};
      } catch {fault = true; return {kind: "unconfirmed"};}
      finally {busy = false;}
    },
    async observeOriginalSettlement(): Promise<boolean> {
      if (busy || observing || fault || !fixed()) return false;
      observing = true; const mine = generation;
      try {return await historySettled() && await originalSettled() && !busy && !history && !fault && fixed() && mine === generation;}
      finally {observing = false;}
    },
  });
}
