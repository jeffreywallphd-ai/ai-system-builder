import assert from "node:assert/strict";
import test from "node:test";
import {exercisePublicTrainingWorkflow, type PublicTrainingWorkflowOptions} from "./public-training-workflow";
import {PUBLIC_MODEL_HOST_CPU_LIMITS} from "./public-model-host-inputs";

function fixture(mode: "success" | "failed-training" | "deny-save" | "empty-candidate" = "success") {
  const fingerprints = ["a".repeat(64), "b".repeat(64)], approved: string[] = [], effects: string[] = [], stages: string[] = [];
  const facts = {observations: 0, progressObservations: 0}, selections: unknown[] = [];
  const originalDataset = {datasetId: "dataset.synthetic", versionId: "version.1", versionDigest: "sha256:" + "c".repeat(64)};
  const dataset = {...originalDataset};
  let polls = 0, previews = 0;
  const options: PublicTrainingWorkflowOptions = {workspaceId: "workspace.synthetic", modelRecordId: "model.base", dataset, facts,
    phase(value) {stages.push(value);},
    async approve(fingerprint, kind) {
      assert.equal(fingerprint, fingerprints[kind === "training" ? 0 : 1]);
      if (kind === "save" && mode === "deny-save") throw Error("Synthetic Save denied.");
      approved.push(fingerprint);
    },
    async call(name, input) {
      if (name === "aisb_host_describe") {dataset.versionId = "mutated-after-entry"; return {hostIncarnationId: "original-host"};}
      assert.equal(input.workspaceId, "workspace.synthetic"); assert.equal(input.hostIncarnationId, "original-host");
      const selection = input.selection as Record<string, unknown> | undefined;
      if (name === "aisb_model_metadata") return {model: {modelRecordId: selection!.modelRecordId, updatedAt: "2026-11-28T00:00:00Z"}};
      if (name === "aisb_preview_build_plan") {previews++; return {fingerprint: fingerprints[previews - 1]};}
      if (name === "aisb_request_build_plan_approval") return {status: "pending"};
      if (name === "aisb_run_approved_build_step") {
        assert.ok(approved.includes(input.fingerprint as string), "No effect before its original separate approval.");
        const kind = input.fingerprint === fingerprints[0] ? "training" : "save";
        effects.push(kind); return {reference: kind === "training" ? {taskId: "task.original"} : {modelRecordId: "model.saved"}};
      }
      assert.equal(name, "aisb_model_workflow");
      if (selection!.kind === "training-inputs") {
        assert.deepEqual(selection!.dataset, originalDataset);
        return {resourcePolicy: {memoryBytes: PUBLIC_MODEL_HOST_CPU_LIMITS.processMemoryBytes}};
      }
      selections.push(selection!.task);
      assert.deepEqual(selection!.task, {kind: "plan-step", fingerprint: fingerprints[0], step: 1});
      if (selection!.kind === "training-task") {
        polls++;
        if (mode === "failed-training") return {state: "failed"};
        return {state: ["queued", "running", "succeeded"][polls - 1], percent: 50};
      }
      assert.equal(selection!.kind, "completed-training"); assert.equal(selection!.mode, "current-files");
      return {taskId: "task.original", currentCandidate: {fileCount: mode === "empty-candidate" ? 0 : 3, candidateDigest: "sha256:" + "d".repeat(64)},
        verification: {outputQuality: "not-evaluated"}};
    }};
  return {options, facts, effects, approved, stages, selections};
}

test("shared public journey keeps one original task, reports observed status and separately approves Save", async () => {
  const f = fixture(); const result = await exercisePublicTrainingWorkflow(f.options);
  assert.deepEqual(result, {modelRecordId: "model.saved"}); assert.deepEqual(f.effects, ["training", "save"]);
  assert.equal(f.approved.length, 2); assert.equal(f.facts.observations, 3); assert.equal(f.facts.progressObservations, 1);
  assert.equal(f.selections.length, 4); assert.equal(f.stages[f.stages.length - 1], "saved-record");
});

test("Save refusal does not submit a Save effect or repeat the training start", async () => {
  const f = fixture("deny-save"); await assert.rejects(exercisePublicTrainingWorkflow(f.options), /Save denied/);
  assert.deepEqual(f.effects, ["training"]); assert.equal(f.approved.length, 1); assert.equal(f.stages[f.stages.length - 1], "save-approval");
});

for (const mode of ["failed-training", "empty-candidate"] as const) test(mode + " cannot supply a Save or synthetic success", async () => {
  const f = fixture(mode); await assert.rejects(exercisePublicTrainingWorkflow(f.options));
  assert.deepEqual(f.effects, ["training"]); assert.equal(f.approved.length, 1);
});
