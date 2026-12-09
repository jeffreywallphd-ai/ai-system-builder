import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {composeDesktopDatasetPreparationFeature} from "../composeDesktopDatasetPreparationFeature";
import {OwnedTaskReconcilerService} from "../../../../application/services/runtime/owned-task-reconciler.service";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createDesktopPrepareTrainingDatasetStartRequest} from "../../../../contracts/ipc";
import {createDesktopPrepareTrainingDatasetStartIpcHandler} from "../../../../adapters/transport/ipc-electron/dataset-preparation/registerDatasetPreparationIpc";

for (const busy of [false, true]) test(`Desktop Dataset IPC preserves ${busy ? "busy refusal before preparation" : "validation without model work"}`, async () => {
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  const actor = {organizationId: createOrganizationId("org.desktop-dataset"), principalId: "synthetic.operator", workspaceId: createWorkspaceId("workspace.desktop-dataset")};
  const reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation(); let acquire = 0, runtime = 0, source = 0;
  const noRuntime = async (): Promise<never> => {runtime++; throw new Error("No model or generic fallback.");};
  const feature = composeDesktopDatasetPreparationFeature({artifacts: {storage: {}, artifactBindings: {async readArtifactStorageBindings() {source++; throw new Error("No source read.");}}},
    runtime: {taskReconciler: reconciler, taskPowerLifecycle: {async startTask() {}, async completeTask() {}},
      runtimeTaskRegistry: {startTask: noRuntime, getTaskStatus: noRuntime, cancelTask: noRuntime, listTasks: noRuntime, prepareDatasetTask: noRuntime}},
    workspaceRepository: {async readWorkspace(workspaceId: string) {return {workspaceId, organizationId: actor.organizationId, status: "active"};}},
    workspaceAuthorization: {async authorizeWorkspaceOperation() {}}, getArtifactRemoteFeatures: async () => {throw new Error("No provider.");},
    ...(busy ? {ordinaryDatasetPreparationAdmission: {admission: {async acquire() {acquire++; return {kind: "busy" as const};}}, hostIncarnationId: host,
      registeredClientId: "ordinary.desktop-dataset", getAuthoritativeContext: () => actor, isHostCurrent: () => true}} : {})});
  const response = await createDesktopPrepareTrainingDatasetStartIpcHandler(feature.prepareTrainingDatasetUseCase, () => actor)(undefined,
    createDesktopPrepareTrainingDatasetStartRequest({boundary: {host: "desktop", source: "synthetic", workspaceId: actor.workspaceId}, command: {
      sourceArtifactIds: busy ? ["source.one"] : [], recipe: {task: {taskType: "llm-instruction", textInputMode: "generate"},
        normalization: {targetFormat: "markdown"}, chunking: {strategy: "character", chunkSize: 500, chunkOverlap: 0},
        generation: {mode: "qa", model: {provider: "transformers", modelId: "synthetic/model"}}},
      split: {trainRatio: 0.8, testRatio: 0.2}, output: {format: "jsonl"}}}));
  assert.equal(response.ok, false); if (!response.ok) assert.equal(response.error.code, busy ? "unavailable" : "validation");
  assert.equal(acquire, busy ? 1 : 0); assert.equal(runtime, 0); assert.equal(source, 0); assert.equal(reconciler.status.pending, 0);
  for (const method of ["readPrepareTrainingDataset", "cancelPrepareTrainingDataset", "approvePreparedTrainingDataset", "readPreparedDatasetQualityReviewPage",
    "startAdmittedLocalProvidedDataset", "readAdmittedLocalDatasetStatus", "peekAdmittedLocalDatasetReview", "saveAdmittedLocalProvidedDataset"]) {
    assert.equal(typeof feature.prepareTrainingDatasetUseCase[method], "function", method);
  }
});
