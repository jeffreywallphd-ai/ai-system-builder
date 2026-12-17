import {readStrictPassiveRecord} from "../shared";
import {isHeadlessHostIncarnationId, HEADLESS_MAX_BUILD_PLAN_STEPS} from "../headless";

/** Public observation/correlation only. None of these facts grants a task,
 * provider request, retry, new lease, native settlement, Save or publication. */
export const ASSISTANT_OWNED_TASK_LIMIT = 32;
export const ASSISTANT_TASK_LABELS = Object.freeze({
  "model-download": "Model download", "model-training": "Model training", "model-image": "Image generation", context: "Context or RAG",
  dataset: "Dataset preparation", "system-build": "System build", "system-test": "System test",
  conversation: "System conversation",
});
export type AssistantTaskFamily = keyof typeof ASSISTANT_TASK_LABELS;
export type AssistantTaskState = "accepted" | "queued" | "running" | "processing-result" | "review-required" |
  "succeeded" | "failed" | "cancelled" | "saved" | "discarded" | "unavailable" | "unconfirmed";
export const ASSISTANT_TASK_FACT_LABELS = Object.freeze({files: "Files", bytes: "Bytes", epochs: "Epochs", batches: "Batches",
  sources: "Sources", chunks: "Chunks", "accepted-rows": "Accepted rows", "quarantined-rows": "Rows set aside",
  "passed-cases": "Checks passed", "failed-cases": "Checks failed"});
export interface AssistantTaskReview {
  readonly verification: "recorded-at-completion" | "current-observation";
  readonly facts: readonly Readonly<{label: keyof typeof ASSISTANT_TASK_FACT_LABELS; value: number}>[];
}
export type AssistantTaskProgress = Readonly<{kind: "training"; epoch: number | null; totalEpochs: number | null;
  batch: number | null; totalBatches: number | null}> |
  Readonly<{kind: "checks"; completedCases: number; totalCases: number}>;
export interface AssistantOwnedTask {
  readonly id: string;
  readonly revision: number;
  readonly family: AssistantTaskFamily;
  readonly state: AssistantTaskState;
  readonly percent: number | null;
  readonly sourceStatus: "current" | "unavailable" | "unconfirmed";
  readonly canStop: boolean;
  readonly stopState: "not-requested" | "requested" | "unconfirmed" | "not-supported";
  readonly settlement: "not-confirmed" | "confirmed";
  /** Prepare a user-editable draft only. Execution needs a new approved plan. */
  readonly retry: "new-plan-required" | "unavailable";
  readonly review: AssistantTaskReview | null;
  readonly progress?: AssistantTaskProgress;
  readonly plan?: Readonly<{fingerprint: string; step: number}>;
}
export interface AssistantTaskControl {
  readonly taskId: string;
  readonly expectedTaskRevision: number;
  readonly action: "read" | "stop";
}

/** Preserve the chat's task reference for a later authorized status check. */
export function withoutAssistantTaskObservation(task: AssistantOwnedTask): AssistantOwnedTask {
  const sourceStatus = task.sourceStatus === "unconfirmed" ? "unconfirmed" : "unavailable";
  return Object.freeze({id: task.id, revision: task.revision, family: task.family, state: sourceStatus,
    percent: null, sourceStatus, canStop: false, stopState: task.stopState, settlement: "not-confirmed",
    retry: "unavailable", review: null, ...(task.plan ? {plan: Object.freeze({fingerprint: task.plan.fingerprint, step: task.plan.step})} : {})});
}
const bad = (): never => {throw new Error("Assistant task data is invalid.");};
const positive = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const record = (v: unknown, keys: readonly string[]) => readStrictPassiveRecord(v, keys);
function dense(raw: unknown, max: number): readonly unknown[] {
  if (!Array.isArray(raw) || Object.getPrototypeOf(raw) !== Array.prototype || raw.length > max ||
      Reflect.ownKeys(raw).length !== raw.length + 1) return bad();
  return Object.freeze(Array.from({length: raw.length}, (_, index) => {
    const field = Object.getOwnPropertyDescriptor(raw, String(index));
    return field && "value" in field && field.enumerable ? field.value : bad();
  }));
}
export function readAssistantTaskControl(raw: unknown): AssistantTaskControl | undefined {
  try {
    const r = record(raw, ["taskId", "expectedTaskRevision", "action"]);
    if (Object.keys(r).length !== 3 || !isHeadlessHostIncarnationId(r.taskId) || !positive(r.expectedTaskRevision) ||
        r.action !== "read" && r.action !== "stop") return;
    return Object.freeze({taskId: r.taskId, expectedTaskRevision: r.expectedTaskRevision, action: r.action});
  } catch {return;}
}
function review(raw: unknown): AssistantTaskReview {
  const r = record(raw, ["verification", "facts"]);
  if (Object.keys(r).length !== 2 || r.verification !== "recorded-at-completion" && r.verification !== "current-observation") return bad();
  const seen = new Set<string>();
  const facts = dense(r.facts, 10).map(raw => {
    const fact = record(raw, ["label", "value"]);
    if (Object.keys(fact).length !== 2 || typeof fact.label !== "string" ||
        !Object.prototype.hasOwnProperty.call(ASSISTANT_TASK_FACT_LABELS, fact.label) || seen.has(fact.label) ||
        typeof fact.value !== "number" || !Number.isSafeInteger(fact.value) || fact.value < 0) return bad();
    seen.add(fact.label);
    return Object.freeze({label: fact.label as keyof typeof ASSISTANT_TASK_FACT_LABELS, value: fact.value});
  });
  return Object.freeze({verification: r.verification, facts: Object.freeze(facts)});
}
function progress(raw: unknown, family: AssistantTaskFamily): AssistantTaskProgress {
  const r = record(raw, ["kind", "epoch", "totalEpochs", "batch", "totalBatches", "completedCases", "totalCases"]);
  const count = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (r.kind === "training" && family === "model-training" && Object.keys(r).length === 5 &&
      [r.epoch, r.totalEpochs, r.batch, r.totalBatches].every(n => n === null || count(n)) &&
      (r.totalEpochs === null || positive(r.totalEpochs)) && (r.totalBatches === null || positive(r.totalBatches)) &&
      (r.epoch === null || r.totalEpochs === null || (r.epoch as number) <= (r.totalEpochs as number)) &&
      (r.batch === null || r.totalBatches === null || (r.batch as number) <= (r.totalBatches as number))) {
    return Object.freeze({kind: "training", epoch: r.epoch as number | null, totalEpochs: r.totalEpochs as number | null,
      batch: r.batch as number | null, totalBatches: r.totalBatches as number | null});
  }
  if (r.kind === "checks" && family === "system-test" && Object.keys(r).length === 3 && count(r.completedCases) &&
      positive(r.totalCases) && r.totalCases <= 1024 && r.completedCases <= r.totalCases) {
    return Object.freeze({kind: "checks", completedCases: r.completedCases, totalCases: r.totalCases});
  }
  return bad();
}
export function readAssistantOwnedTask(raw: unknown): AssistantOwnedTask | undefined {
  try {
    const r = record(raw, ["id", "revision", "family", "state", "percent", "sourceStatus", "canStop", "stopState", "settlement", "retry", "review", "plan", "progress"]);
    if (Object.keys(r).length !== 11 + ("plan" in r ? 1 : 0) + ("progress" in r ? 1 : 0) || !isHeadlessHostIncarnationId(r.id) || !positive(r.revision) ||
        typeof r.family !== "string" || !Object.prototype.hasOwnProperty.call(ASSISTANT_TASK_LABELS, r.family) ||
        !["accepted", "queued", "running", "processing-result", "review-required", "succeeded", "failed", "cancelled", "saved", "discarded", "unavailable", "unconfirmed"].includes(r.state as string) ||
        r.percent !== null && (typeof r.percent !== "number" || !Number.isFinite(r.percent) || r.percent < 0 || r.percent > 100) ||
        !["current", "unavailable", "unconfirmed"].includes(r.sourceStatus as string) || typeof r.canStop !== "boolean" ||
        !["not-requested", "requested", "unconfirmed", "not-supported"].includes(r.stopState as string) ||
        r.settlement !== "not-confirmed" && r.settlement !== "confirmed" || r.retry !== "new-plan-required" && r.retry !== "unavailable") return;
    if (r.canStop && (r.sourceStatus !== "current" || r.settlement === "confirmed" || r.stopState !== "not-requested" ||
        !["accepted", "queued", "running", "processing-result"].includes(r.state as string) ||
        !["model-download", "model-training", "model-image", "system-build", "system-test"].includes(r.family)) ||
        r.retry === "new-plan-required" && (r.sourceStatus !== "current" || r.settlement !== "confirmed" ||
          !["failed", "cancelled", "unavailable"].includes(r.state as string))) return;
    let plan: AssistantOwnedTask["plan"];
    if ("plan" in r) {
      const p = record(r.plan, ["fingerprint", "step"]);
      if (Object.keys(p).length !== 2 || typeof p.fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(p.fingerprint) ||
          !positive(p.step) || p.step > HEADLESS_MAX_BUILD_PLAN_STEPS || r.family === "conversation") return;
      plan = Object.freeze({fingerprint: p.fingerprint, step: p.step});
    }
    if ((r.family === "conversation") === !!plan) return;
    const result = {...r, ...(plan ? {plan} : {}), review: r.review === null ? null : review(r.review),
      ...("progress" in r ? {progress: progress(r.progress, r.family as AssistantTaskFamily)} : {})};
    return Object.freeze(result) as unknown as AssistantOwnedTask;
  } catch {return;}
}
export function readAssistantOwnedTasks(raw: unknown): readonly AssistantOwnedTask[] | undefined {
  try {
    const seen = new Set<string>();
    return Object.freeze(dense(raw, ASSISTANT_OWNED_TASK_LIMIT).map(raw => {
      const task = readAssistantOwnedTask(raw);
      if (!task || seen.has(task.id)) return bad();
      seen.add(task.id); return task;
    }));
  } catch {return;}
}
