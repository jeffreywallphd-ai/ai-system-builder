/** Shared test definition, not a model/native/host qualification result.
 * Host entries supply the original SDK and actual app approval/view callbacks. */
import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {setTimeout as pause} from "node:timers/promises";
import {captureOriginalModelData} from "../../../../modules/application/use-cases/model/original-model-task-support";
import {readHeadlessModelSourcePreviewValue, readHeadlessModelTaskValue, readHeadlessModelDownloadReviewValue,
  readHeadlessModelRecord, readHeadlessPlanReviewAgentResult, readHeadlessPlanStepResult, isHeadlessHostIncarnationId,
  type HeadlessModelTaskValue, type HeadlessSavedModelReference, type HeadlessModelSourcePreview,
  type HeadlessModelDownloadReviewValue} from "../../../../modules/contracts/headless";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {assetValue, assertAssetDenied, type AssetToolCall} from "./headless-asset-workflow-journey";

const capabilities = Object.freeze({allowLocalFileSave: false, allowModelDownload: true, allowModelReferenceSave: true});
const refused = ["headless.forbidden"];
export interface DownloadJourneyInputs {
  workspaceId: string; modelId: string; revision: string; manifestDigest: string;
  allowedOrigins: readonly string[]; maximumDurationSeconds: number;
}
export interface DownloadJourneyUi {
  showSource(source: HeadlessModelSourcePreview): Promise<void>;
  approve(fingerprint: string, mode: "whole-plan" | "each-change"): Promise<void>;
  close(): Promise<void>;
  showDownload(task: HeadlessModelTaskValue): Promise<void>;
  showReview(review: HeadlessModelDownloadReviewValue): Promise<void>;
  showSaved(reference: HeadlessSavedModelReference): Promise<void>;
  withdraw(fingerprint: string): Promise<void>;
  withdrawReadAccess(): Promise<void>;
}
export type DownloadJourneyStage = "source" | "download-proposal" | "download-approval" | "download-start" |
  "progress" | "review" | "save-proposal" | "save-approval" | "save" | "inventory" | "withdrawal" | "complete";

/** Observation only. Unknown/failed/cancelled or a lost read stops the journey;
 * no retry, cancellation, worker release or cleanup authority is inferred. */
export async function observeDownloadTerminal(read: () => Promise<HeadlessModelTaskValue>,
  maximumDurationSeconds: number, clock = () => performance.now(), sleep = (ms: number) => pause(ms)) {
  assert.ok(Number.isSafeInteger(maximumDurationSeconds) && maximumDurationSeconds >= 1 && maximumDurationSeconds <= 3600);
  const deadline = clock() + maximumDurationSeconds * 1000;
  const maximumReads = maximumDurationSeconds * 4 + 1;
  for (let count = 0; count < maximumReads; count++) {
    const task = await read();
    assert.ok(clock() < deadline, "The download observation deadline expired.");
    if (task.state === "succeeded") return task;
    assert.ok(task.state === "queued" || task.state === "running", "The original download did not succeed.");
    assert.ok(clock() < deadline, "The download observation deadline expired.");
    await sleep(250);
  }
  throw Error("The download observation count expired.");
}

export async function runHeadlessModelDownloadJourney(options: {
  call: AssetToolCall; ui: DownloadJourneyUi; inputs: DownloadJourneyInputs;
  stage?: (stage: DownloadJourneyStage) => void;
  /** Private, trusted unit peer only; never read from JSON or the environment. */
  observeTerminal?: typeof observeDownloadTerminal;
}) {
  const inputs = captureOriginalModelData(options.inputs), ui = options.ui, stage = options.stage ?? (() => {});
  const evidence: Record<string, boolean> = {};
  const call: AssetToolCall = async (name, input) => captureOriginalModelData(await options.call(name, input));
  const described = assetValue(await call("aisb_host_describe"));
  assert.ok(isHeadlessHostIncarnationId(described.hostIncarnationId));
  const scope = {hostIncarnationId: described.hostIncarnationId, workspaceId: createWorkspaceId(inputs.workspaceId)};
  stage("source");
  const source = readHeadlessModelSourcePreviewValue(assetValue(await call("aisb_model_workflow", {...scope,
    selection: {kind: "source", modelId: inputs.modelId, revision: inputs.revision}})), {...scope, modelId: inputs.modelId, revision: inputs.revision});
  assert.ok(source, "The original source preview must match the requested revision.");
  assert.equal(source.manifestDigest, "sha256:" + createHash("sha256").update(JSON.stringify(source.source)).digest("hex"));
  assert.equal(source.manifestDigest, inputs.manifestDigest);
  await ui.showSource(source); evidence.exact_source_reviewed = true;
  const sourceManifest = {source: source.source, manifestDigest: source.manifestDigest};
  const propose = async (step: Record<string, unknown>) => {
    const steps = [step], preview = assetValue(await call("aisb_preview_build_plan", {...scope, steps}));
    assert.ok(typeof preview.fingerprint === "string" && /^[a-f0-9]{64}$/.test(preview.fingerprint));
    const pending = readHeadlessPlanReviewAgentResult(await call("aisb_request_build_plan_approval", {...scope, steps,
      fingerprint: preview.fingerprint}), preview.fingerprint, 1);
    assert.ok(pending.ok && pending.value.status === "pending");
    return {...scope, fingerprint: preview.fingerprint, approvalRevision: pending.value.revision, step: 1};
  };
  const approve = async (target: Awaited<ReturnType<typeof propose>>, mode: "whole-plan" | "each-change") => {
    await ui.approve(target.fingerprint, mode);
    // UI callbacks must finish their real decision before returning. A fresh
    // read confirms that exact decision; no synthetic approved state is inserted.
    const current = readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status", {...scope,
      fingerprint: target.fingerprint}), target.fingerprint, 1);
    assert.ok(current.ok && current.value.status === "approved" && current.value.approvedSteps === 1 && current.value.mode === mode);
    return {...target, approvalRevision: current.value.revision};
  };
  stage("download-proposal");
  const download = await propose({operation: "models.download", idempotencyKey: randomUUID(), name: "Qualification download",
    sourceManifest, allowedOrigins: inputs.allowedOrigins, maximumDurationSeconds: inputs.maximumDurationSeconds});
  assertAssetDenied(await call("aisb_run_approved_build_step", download), refused);
  evidence.unapproved_download_refused = true;
  stage("download-approval"); const approvedDownload = await approve(download, "whole-plan");
  stage("download-start");
  // A lost start reply stops here. Recovery can inspect this original plan-step
  // separately; this test must never redispatch an uncertain effect.
  const started = readHeadlessPlanStepResult(await call("aisb_run_approved_build_step", approvedDownload), approvedDownload, capabilities);
  assert.ok(started.ok && "operation" in started.value && started.value.operation === "models.download" && started.value.kind === "started");
  const taskId = started.value.reference.taskId;
  const taskTarget = {...scope, selection: {kind: "task" as const, taskId}};
  const readTask = async (selection: {kind: "task"; taskId: string} | {kind: "plan-step"; fingerprint: string; step: number}) => {
    const task = readHeadlessModelTaskValue(assetValue(await call("aisb_model_workflow", {...scope, selection})), {...scope, selection});
    assert.ok(task && task.taskId === taskId && task.plan.fingerprint === download.fingerprint && task.plan.step === 1,
      "The original task and plan lineage must match.");
    return task;
  };
  const original = await readTask({kind: "plan-step", fingerprint: download.fingerprint, step: 1});
  await ui.showDownload(original); await ui.close(); evidence.original_task_visible = true;
  stage("progress"); let observations = 0;
  await (options.observeTerminal ?? observeDownloadTerminal)(async () => {observations++; return readTask(taskTarget.selection);}, inputs.maximumDurationSeconds);
  assert.ok(observations > 0); evidence.original_task_completed = true;
  stage("review");
  const review = readHeadlessModelDownloadReviewValue(assetValue(await call("aisb_model_workflow", {...scope,
    selection: {kind: "completed-download", task: taskTarget.selection}})), taskTarget);
  assert.ok(review && review.plan.fingerprint === download.fingerprint && review.plan.step === 1);
  assert.equal(review.manifestDigest, source.manifestDigest); assert.equal(review.modelId, inputs.modelId);
  assert.equal(review.revision, inputs.revision); assert.equal(review.format, source.source.format);
  assert.deepEqual(review.license, source.source.license); assert.equal(review.selectedFileCount, source.source.files.length);
  assert.equal(review.totalBytes, source.source.totalBytes);
  await ui.showReview(review); evidence.original_completion_reviewed = true;
  stage("save-proposal");
  const save = await propose({operation: "models.save-download", idempotencyKey: randomUUID(), name: "Saved qualification model", taskId, sourceManifest});
  assert.notEqual(save.fingerprint, download.fingerprint);
  assertAssetDenied(await call("aisb_run_approved_build_step", save), refused); evidence.separate_save_required = true;
  stage("save-approval"); const approvedSave = await approve(save, "each-change");
  stage("save"); const saved = readHeadlessPlanStepResult(await call("aisb_run_approved_build_step", approvedSave), approvedSave, capabilities);
  assert.ok(saved.ok && "operation" in saved.value && saved.value.operation === "models.save-download" && saved.value.kind === "committed");
  const reference = saved.value.reference;
  assert.equal(reference.taskId, taskId); assert.equal(reference.manifestDigest, source.manifestDigest);
  const replay = readHeadlessPlanStepResult(await call("aisb_run_approved_build_step", approvedSave), approvedSave, capabilities);
  assert.ok(replay.ok && "operation" in replay.value && replay.value.operation === "models.save-download" && replay.value.kind === "replayed");
  assert.deepEqual(replay.value.reference, reference); evidence.exact_save_replayed = true;
  await ui.close(); stage("inventory"); await ui.showSaved(reference);
  const record = readHeadlessModelRecord(assetValue(await call("aisb_model_metadata", {...scope,
    selection: {kind: "record", modelRecordId: reference.modelRecordId}})), {...scope, modelRecordId: reference.modelRecordId});
  assert.ok(record && record.model.modelId === inputs.modelId && record.model.lifecycleStatus === "downloaded");
  assert.equal(record.model.sizeBytes, source.source.totalBytes); evidence.saved_inventory_visible = true;
  stage("withdrawal");
  for (const target of [approvedSave, approvedDownload]) {
    await ui.withdraw(target.fingerprint); assertAssetDenied(await call("aisb_run_approved_build_step", target), refused); await ui.close();
  }
  assert.equal((await readTask(taskTarget.selection)).state, "succeeded");
  evidence.accepted_task_read_survives_plan_withdrawal = true;
  await ui.withdrawReadAccess();
  for (const selection of [taskTarget.selection, {kind: "completed-download", task: taskTarget.selection},
    {kind: "record", modelRecordId: reference.modelRecordId}]) {
    assertAssetDenied(await call(selection.kind === "record" ? "aisb_model_metadata" : "aisb_model_workflow", {...scope, selection}),
      ["headless.forbidden", "headless.stale", "headless.unavailable"]);
  }
  evidence.withdrawn_effects_and_revoked_reads_refused = true;
  stage("complete"); return {taskId, reference, evidence};
}
