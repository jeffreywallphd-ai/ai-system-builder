/** Shared developer journey. Importing this module creates no host or worker.
 * Approval remains a trusted fixture callback to the original app owner. */
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {PUBLIC_MODEL_HOST_CPU_LIMITS as limits, type PublicModelHostStage} from "./public-model-host-inputs";

export interface PublicTrainingWorkflowOptions {
  readonly call: (name: string, input: Record<string, unknown>) => Promise<any>;
  readonly approve: (fingerprint: string, kind: "training" | "save") => Promise<void>;
  readonly phase: (stage: PublicModelHostStage) => void;
  readonly facts: {observations: number; progressObservations: number};
  readonly workspaceId: string;
  readonly modelRecordId: string;
  readonly dataset: {readonly datasetId: string; readonly versionId: string; readonly versionDigest: string};
}

export async function exercisePublicTrainingWorkflow(options: PublicTrainingWorkflowOptions) {
  const call = options.call.bind(options), approve = options.approve.bind(options), phase = options.phase.bind(options);
  const {facts, workspaceId, modelRecordId} = options;
  const dataset = Object.freeze({...options.dataset});
  const described = await call("aisb_host_describe", {}), target = Object.freeze({hostIncarnationId: described.hostIncarnationId, workspaceId});
  phase("review");
  const row = await call("aisb_model_metadata", {...target, selection: {kind: "record", modelRecordId}});
  assert.equal(row.model.modelRecordId, modelRecordId);
  const model = Object.freeze({modelRecordId: row.model.modelRecordId, updatedAt: row.model.updatedAt});
  const inputs = await call("aisb_model_workflow", {...target, selection: {kind: "training-inputs", model, dataset}});
  assert.equal(inputs.resourcePolicy.memoryBytes, limits.processMemoryBytes);
  const resourcePolicy = structuredClone(inputs.resourcePolicy);
  const approveAndRun = async (steps: unknown[], kind: "training" | "save") => {
    const preview = await call("aisb_preview_build_plan", {...target, steps});
    const submitted = await call("aisb_request_build_plan_approval", {...target, steps, fingerprint: preview.fingerprint});
    assert.equal(submitted.status, "pending"); phase(kind === "training" ? "training-approval" : "save-approval");
    await approve(preview.fingerprint, kind);
    phase(kind === "training" ? "training-start" : "save-start");
    const result = await call("aisb_run_approved_build_step", {...target, fingerprint: preview.fingerprint, approvalRevision: 2, step: 1});
    return {fingerprint: preview.fingerprint, result};
  };
  const accepted = await approveAndRun([{operation: "models.train", idempotencyKey: randomUUID(), name: "Bounded generated Tiny training",
    model, dataset, resourcePolicy, training: {trainingTask: "llm-instruction", method: "lora",
      commonParameters: {maxSteps: 1, seed: 0}, validation: {enabled: false}}}], "training");
  const task = Object.freeze({kind: "plan-step", fingerprint: accepted.fingerprint, step: 1});
  phase("training");
  const deadline = Date.now() + limits.maximumDurationSeconds * 1000;
  let status: any;
  do {
    status = await call("aisb_model_workflow", {...target, selection: {kind: "training-task", task}});
    facts.observations++; assert.ok(facts.observations <= 10000);
    if (status.state === "running" && typeof status.percent === "number") facts.progressObservations++;
    if (!["queued", "running"].includes(status.state)) break;
    await new Promise(done => setTimeout(done, 200));
  } while (Date.now() < deadline);
  assert.equal(status.state, "succeeded", "The original public training task did not succeed.");
  phase("candidate");
  const review = await call("aisb_model_workflow", {...target, selection: {kind: "completed-training", task, mode: "current-files"}});
  assert.ok(review.currentCandidate.fileCount > 0); assert.equal(review.verification.outputQuality, "not-evaluated");
  phase("save");
  const saved = await approveAndRun([{operation: "models.save-training", idempotencyKey: randomUUID(), name: "Qualified generated Tiny adapter",
    taskId: review.taskId, candidateDigest: review.currentCandidate.candidateDigest}], "save");
  assert.ok(saved.result.reference.modelRecordId);
  phase("saved-record");
  const savedMetadata = await call("aisb_model_metadata", {...target, selection: {kind: "record", modelRecordId: saved.result.reference.modelRecordId}});
  assert.equal(savedMetadata.model.modelRecordId, saved.result.reference.modelRecordId);
  return Object.freeze({modelRecordId: savedMetadata.model.modelRecordId as string});
}
