import { useId, useState, type ReactNode } from "react";

import { ApplicationIcon } from "../../../../../../../modules/ui/shared/components/ApplicationIcon";
import { PanelHeading } from "../../../../../../../modules/ui/shared/components/PanelHeading";
import { GlossaryHint, TermWithHint, type GlossaryTermId } from "../../../../../../../modules/ui/shared/glossary";
import { TypeBadge } from "../../../../../../../modules/ui/shared/components/TypeBadge";
import { WorkflowSequence, WorkflowStep } from "../../../../../../../modules/ui/shared/components/WorkflowSequence";
import { TransientNotificationPublisher } from "../../../../../../../modules/ui/shared/notifications/TransientNotificationPublisher";
import { CollapsiblePanel } from "../../../components/ui/CollapsiblePanel";
import { SettingsPanel } from "../../settings/components/SettingsPanel";
import type { useModelTrainingFeature } from "../hooks/useModelTrainingFeature";
import { MODEL_TRAINING_TASK_PROFILE_OPTIONS } from "../profiles/modelTrainingTaskProfiles";

function toDatasetOptionLabel(
  storageKey: string,
  originalName?: string,
): string {
  if (originalName && originalName.trim().length > 0) {
    return originalName;
  }

  const storageSegments = storageKey.split("/");
  return storageSegments[storageSegments.length - 1] ?? storageKey;
}

type ModelTrainingState = ReturnType<typeof useModelTrainingFeature>;

function trainingModelOptions(models: ModelTrainingState["models"]) {
  const counts = new Map<string, number>();
  const options = models.map((model) => {
    const name = model.displayName?.trim();
    const providerId = model.modelId?.trim();
    const label = name && providerId ? `${name} · ${providerId}` : name || providerId || model.modelRecordId;
    const caption = `${label} · ${model.source} · ${model.lifecycleStatus}`.replace(/\s+/g, " ");
    counts.set(caption, (counts.get(caption) ?? 0) + 1);
    return { recordId: model.modelRecordId, caption };
  });
  return options.map(({ recordId, caption }) => ({
    recordId,
    caption,
    repeated: (counts.get(caption) ?? 0) > 1,
  }));
}

function TrainingFieldLabel({ controlId, termId, children }: {
  controlId: string;
  termId: GlossaryTermId;
  children: ReactNode;
}) {
  return (
    <span className="ui-glossary-term">
      <label htmlFor={controlId}>{children}</label>
      <GlossaryHint termId={termId} />
    </span>
  );
}

export function TrainModelTab({ state: s }: { state: ModelTrainingState }) {
  const [showHuggingFaceDefaults, setShowHuggingFaceDefaults] = useState(false);
  const fieldId = useId();
  const baseModels = trainingModelOptions(s.models);
  const selectedDuplicate = baseModels.find(
    (model) => model.repeated && model.recordId === s.baseModelRecordId,
  );
  const selectedTask = MODEL_TRAINING_TASK_PROFILE_OPTIONS.find(
    (option) => option.taskType === s.trainingTask,
  );

  return (
    <section className="model-training ui-panel ui-panel--elevated ui-panel--sectioned">
      <header className="ui-panel__section-header">
        <PanelHeading icon="models" tone="cyan">
          Train Model
        </PanelHeading>
      </header>
      <div className="ui-panel__section-body model-training-workflow ui-stack ui-stack--sm">
        <p>
          Current backend support: LoRA, QLoRA, and full fine-tuning when
          runtime dependencies are available.
        </p>

        <WorkflowSequence ariaLabel="Model training workflow">
          <WorkflowStep
            title="Training inputs"
            description="Choose a base model and one or more prepared training datasets."
          >
            <div className="ui-stack ui-stack--sm">
              <TrainingFieldLabel controlId={`${fieldId}-model`} termId="model">Base model</TrainingFieldLabel>
              <select
                id={`${fieldId}-model`}
                className="ui-input"
                value={s.baseModelRecordId}
                onChange={(event) => s.setBaseModelRecordId(event.target.value)}
              >
                <option value="">Select model</option>
                {baseModels.map(({ recordId, caption, repeated }) => (
                  <option key={recordId} value={recordId}>
                    {repeated ? `${caption} · ${recordId}` : caption}
                  </option>
                ))}
              </select>
              {selectedDuplicate && (
                <small className="ui-text-muted model-training-workflow__record">
                  Selected record ID: {selectedDuplicate.recordId}
                </small>
              )}
            </div>

            <div className="ui-stack ui-stack--sm">
              <span>
                <TermWithHint termId="trainingDataset">
                  <span id={`${fieldId}-datasets`}>Training datasets</span>
                </TermWithHint>
              </span>
              <small id={`${fieldId}-formats`} className="ui-text-muted">
                Choose compatible Parquet, JSONL, JSON or CSV files.
              </small>
              <div
                className="dataset-preparation__artifact-groups model-training-workflow__datasets"
                role="group"
                aria-labelledby={`${fieldId}-datasets`}
                aria-describedby={`${fieldId}-formats`}
              >
                <section className="dataset-preparation__artifact-group ui-stack ui-stack--sm">
                  <h4 className="dataset-preparation__group-title">
                    Available datasets
                  </h4>
                  {s.datasetArtifacts.length === 0 ? (
                    <p className="ui-text-muted">
                      No compatible training datasets are available in this
                      workspace.
                    </p>
                  ) : (
                    s.datasetArtifacts.map((artifact) => {
                      const checked = s.selectedDatasetArtifactIds.includes(
                        artifact.artifactId,
                      );
                      return (
                        <label
                          className="dataset-preparation__checkbox-row"
                          key={artifact.artifactId}
                        >
                          <input
                            type="checkbox"
                            name="training-dataset"
                            value={artifact.artifactId}
                            checked={checked}
                            onChange={() =>
                              s.setSelectedDatasetArtifactIds((current) =>
                                current.includes(artifact.artifactId)
                                  ? current.filter(
                                      (artifactId) =>
                                        artifactId !== artifact.artifactId,
                                    )
                                  : [...current, artifact.artifactId],
                              )
                            }
                          />
                          <TypeBadge
                            value={
                              artifact.mediaType
                              ?? artifact.originalName
                              ?? artifact.storageKey
                            }
                          />
                          <span>
                            {toDatasetOptionLabel(
                              artifact.storageKey,
                              artifact.originalName,
                            )}
                          </span>
                        </label>
                      );
                    })
                  )}
                </section>
              </div>
            </div>
          </WorkflowStep>

          <WorkflowStep
            title="Training approach"
            description="Select the task profile and fine-tuning method."
          >
            <div className="ui-workflow__field-grid">
              <div className="ui-stack ui-stack--sm">
                <TrainingFieldLabel controlId={`${fieldId}-trainingTask`} termId="trainingTask">Training task</TrainingFieldLabel>
                <select
                  id={`${fieldId}-trainingTask`}
                  className="ui-input"
                  aria-describedby={selectedTask ? `${fieldId}-task-help` : undefined}
                  value={s.trainingTask}
                  onChange={(event) =>
                    s.setTrainingTask(
                      event.target.value as typeof s.trainingTask,
                    )
                  }
                >
                  {MODEL_TRAINING_TASK_PROFILE_OPTIONS.map((option) => (
                    <option key={option.taskType} value={option.taskType}>
                      {option.label} - {option.statusLabel}
                    </option>
                  ))}
                </select>
                {selectedTask ? (
                  <small className="ui-text-muted" id={`${fieldId}-task-help`}>{selectedTask.description}</small>
                ) : null}
              </div>
              <div className="ui-stack ui-stack--sm">
                <TrainingFieldLabel controlId={`${fieldId}-trainingMethod`} termId="trainingMethod">Method</TrainingFieldLabel>
                <select
                  id={`${fieldId}-trainingMethod`}
                  className="ui-input"
                  aria-describedby={!s.allowsQLoRA ? `${fieldId}-method-help` : undefined}
                  value={s.method}
                  onChange={(event) =>
                    s.setMethod(
                      event.target.value as "lora" | "qlora" | "full-finetune",
                    )
                  }
                >
                  <option value="lora">LoRA</option>
                  <option value="qlora" disabled={!s.allowsQLoRA}>QLoRA</option>
                  <option value="full-finetune" disabled={!s.allowsFullTune}>Full fine-tune</option>
                </select>
                {!s.allowsQLoRA ? (
                  <small className="ui-text-muted" id={`${fieldId}-method-help`}>
                    {s.allowsFullTune
                      ? "This task supports LoRA and full fine-tuning. QLoRA is unavailable."
                      : "This task supports LoRA only."}
                  </small>
                ) : null}
              </div>
            </div>
          </WorkflowStep>

          <WorkflowStep
            title="Training schedule"
            description="Set the main optimization limits and expand advanced controls when needed."
          >
            <div className="ui-workflow__field-grid">
              <div className="ui-stack ui-stack--sm">
                <TrainingFieldLabel controlId={`${fieldId}-modelTrainingEpochs`} termId="modelTrainingEpochs">Epochs</TrainingFieldLabel>
                <input
                  id={`${fieldId}-modelTrainingEpochs`}
                  className="ui-input"
                  value={s.numEpochs}
                  onChange={(event) => s.setNumEpochs(event.target.value)}
                />
              </div>
              <div className="ui-stack ui-stack--sm">
                <TrainingFieldLabel controlId={`${fieldId}-modelTrainingMaxSteps`} termId="modelTrainingMaxSteps">Max steps</TrainingFieldLabel>
                <input
                  id={`${fieldId}-modelTrainingMaxSteps`}
                  className="ui-input"
                  value={s.maxSteps}
                  onChange={(event) => s.setMaxSteps(event.target.value)}
                />
              </div>
              <div className="ui-stack ui-stack--sm">
                <TrainingFieldLabel controlId={`${fieldId}-modelTrainingBatchSize`} termId="modelTrainingBatchSize">Batch size</TrainingFieldLabel>
                <input
                  id={`${fieldId}-modelTrainingBatchSize`}
                  className="ui-input"
                  value={s.batchSize}
                  onChange={(event) => s.setBatchSize(event.target.value)}
                />
              </div>
              <div className="ui-stack ui-stack--sm">
                <TrainingFieldLabel controlId={`${fieldId}-modelTrainingLearningRate`} termId="modelTrainingLearningRate">Learning rate</TrainingFieldLabel>
                <input
                  id={`${fieldId}-modelTrainingLearningRate`}
                  className="ui-input"
                  value={s.learningRate}
                  onChange={(event) => s.setLearningRate(event.target.value)}
                />
              </div>
              <div className="ui-stack ui-stack--sm">
                <TrainingFieldLabel controlId={`${fieldId}-modelTrainingSequenceLength`} termId="modelTrainingSequenceLength">Sequence length</TrainingFieldLabel>
                <input
                  id={`${fieldId}-modelTrainingSequenceLength`}
                  className="ui-input"
                  value={s.maxSequenceLength}
                  onChange={(event) =>
                    s.setMaxSequenceLength(event.target.value)
                  }
                />
              </div>
              <div className="ui-stack ui-stack--sm">
                <TrainingFieldLabel controlId={`${fieldId}-modelTrainingSeed`} termId="modelTrainingSeed">Seed</TrainingFieldLabel>
                <input
                  id={`${fieldId}-modelTrainingSeed`}
                  className="ui-input"
                  value={s.seed}
                  onChange={(event) => s.setSeed(event.target.value)}
                />
              </div>
            </div>

            <CollapsiblePanel
              title="Advanced training settings"
              isExpanded={s.showAdvanced}
              onToggle={() => s.setShowAdvanced(!s.showAdvanced)}
            >
              <div className="ui-workflow__field-grid">
                <div className="ui-stack ui-stack--sm">
                  <TrainingFieldLabel controlId={`${fieldId}-modelTrainingLoraRank`} termId="modelTrainingLoraRank">LoRA rank</TrainingFieldLabel>
                  <input
                    id={`${fieldId}-modelTrainingLoraRank`}
                    className="ui-input"
                    value={s.loraRank}
                    onChange={(event) => s.setLoraRank(event.target.value)}
                  />
                </div>
                <div className="ui-stack ui-stack--sm">
                  <TrainingFieldLabel controlId={`${fieldId}-modelTrainingLoraAlpha`} termId="modelTrainingLoraAlpha">LoRA alpha</TrainingFieldLabel>
                  <input
                    id={`${fieldId}-modelTrainingLoraAlpha`}
                    className="ui-input"
                    value={s.loraAlpha}
                    onChange={(event) => s.setLoraAlpha(event.target.value)}
                  />
                </div>
                <div className="ui-stack ui-stack--sm">
                  <TrainingFieldLabel controlId={`${fieldId}-modelTrainingLoraDropout`} termId="modelTrainingLoraDropout">LoRA dropout</TrainingFieldLabel>
                  <input
                    id={`${fieldId}-modelTrainingLoraDropout`}
                    className="ui-input"
                    value={s.loraDropout}
                    onChange={(event) => s.setLoraDropout(event.target.value)}
                  />
                </div>
                <div className="ui-stack ui-stack--sm">
                  <TrainingFieldLabel controlId={`${fieldId}-modelTrainingTargetModules`} termId="modelTrainingTargetModules">Target modules</TrainingFieldLabel>
                  <input
                    id={`${fieldId}-modelTrainingTargetModules`}
                    className="ui-input"
                    value={s.loraTargetModules}
                    onChange={(event) =>
                      s.setLoraTargetModules(event.target.value)
                    }
                  />
                </div>
                <div className="ui-stack ui-stack--sm">
                  <TrainingFieldLabel controlId={`${fieldId}-modelTrainingGradientAccumulation`} termId="modelTrainingGradientAccumulation">Grad accumulation</TrainingFieldLabel>
                  <input
                    id={`${fieldId}-modelTrainingGradientAccumulation`}
                    className="ui-input"
                    value={s.gradientAccumulationSteps}
                    onChange={(event) =>
                      s.setGradientAccumulationSteps(event.target.value)
                    }
                  />
                </div>
                <div className="ui-stack ui-stack--sm">
                  <TrainingFieldLabel controlId={`${fieldId}-modelTrainingCheckpointInterval`} termId="modelTrainingCheckpointInterval">Checkpoint interval</TrainingFieldLabel>
                  <input
                    id={`${fieldId}-modelTrainingCheckpointInterval`}
                    className="ui-input"
                    value={s.checkpointIntervalSteps}
                    onChange={(event) =>
                      s.setCheckpointIntervalSteps(event.target.value)
                    }
                  />
                </div>
                <div className="ui-stack ui-stack--sm">
                  <TrainingFieldLabel controlId={`${fieldId}-modelTrainingEvalInterval`} termId="modelTrainingEvalInterval">Eval interval</TrainingFieldLabel>
                  <input
                    id={`${fieldId}-modelTrainingEvalInterval`}
                    className="ui-input"
                    value={s.evalIntervalSteps}
                    onChange={(event) =>
                      s.setEvalIntervalSteps(event.target.value)
                    }
                  />
                </div>
              </div>
            </CollapsiblePanel>
          </WorkflowStep>

          <WorkflowStep
            title="Output model"
            description="Name the generated model record and control output packaging."
          >
            <div className="ui-workflow__field-grid">
              <div className="ui-stack ui-stack--sm">
                <TrainingFieldLabel controlId={`${fieldId}-outputModelName`} termId="outputModelName">Output model name</TrainingFieldLabel>
                <input
                  id={`${fieldId}-outputModelName`}
                  className="ui-input"
                  value={s.outputModelName}
                  onChange={(event) => s.setOutputModelName(event.target.value)}
                />
              </div>
              <div className="ui-stack ui-stack--sm">
                <TrainingFieldLabel controlId={`${fieldId}-assetDisplayName`} termId="assetDisplayName">Generated model display name</TrainingFieldLabel>
                <input
                  id={`${fieldId}-assetDisplayName`}
                  className="ui-input"
                  value={s.generatedDisplayName}
                  onChange={(event) =>
                    s.setGeneratedDisplayName(event.target.value)
                  }
                />
              </div>
              <div className="ui-stack ui-stack--sm">
                <TrainingFieldLabel controlId={`${fieldId}-safetensors`} termId="safetensors">Max safetensors shard size</TrainingFieldLabel>
                <input
                  id={`${fieldId}-safetensors`}
                  className="ui-input"
                  value={s.maxShardSize}
                  onChange={(event) => s.setMaxShardSize(event.target.value)}
                />
              </div>
            </div>
          </WorkflowStep>

          <WorkflowStep
            title="Output destinations"
            description="Choose local storage, Hugging Face publishing, and post-training validation."
          >
            <CollapsiblePanel
              title="Hugging Face defaults"
              isExpanded={showHuggingFaceDefaults}
              onToggle={() => setShowHuggingFaceDefaults((current) => !current)}
            >
              <SettingsPanel
                compact
                title="Hugging Face defaults"
                keys={["huggingface.token", "huggingface.defaultNamespace"]}
              />
            </CollapsiblePanel>
            <div className="ui-cluster">
              <div className="ui-glossary-term">
                <label className="ui-workflow__checkbox-row" htmlFor={`${fieldId}-outputDestination`}>
                  <input
                    id={`${fieldId}-outputDestination`}
                    type="checkbox"
                    checked={s.localDestinationEnabled}
                    onChange={(event) =>
                      s.setLocalDestinationEnabled(event.target.checked)
                    }
                  />
                  <span>Store locally</span>
                </label>
                <GlossaryHint termId="outputDestination" />
              </div>
              <div className="ui-glossary-term">
                <label className="ui-workflow__checkbox-row" htmlFor={`${fieldId}-huggingFace`}>
                  <input
                    id={`${fieldId}-huggingFace`}
                    type="checkbox"
                    checked={s.huggingFaceDestinationEnabled}
                    onChange={(event) =>
                      s.setHuggingFaceDestinationEnabled(event.target.checked)
                    }
                  />
                  <span>Publish to Hugging Face</span>
                </label>
                <GlossaryHint termId="huggingFace" />
              </div>
              <div className="ui-glossary-term">
                <label className="ui-workflow__checkbox-row" htmlFor={`${fieldId}-validateAfterTraining`}>
                  <input
                    id={`${fieldId}-validateAfterTraining`}
                    type="checkbox"
                    checked={s.validateAfterTraining}
                    onChange={(event) =>
                      s.setValidateAfterTraining(event.target.checked)
                    }
                  />
                  <span>Validate after training</span>
                </label>
                <GlossaryHint termId="validateAfterTraining" />
              </div>
            </div>
            {s.huggingFaceDestinationEnabled ? (
              <div className="ui-workflow__field-grid">
                <div className="ui-stack ui-stack--sm">
                  <TrainingFieldLabel controlId={`${fieldId}-repository`} termId="repository">Model repository name</TrainingFieldLabel>
                  <input
                    id={`${fieldId}-repository`}
                    className="ui-input"
                    value={s.huggingFaceRepository}
                    onChange={(event) =>
                      s.setHuggingFaceRepository(event.target.value)
                    }
                    placeholder={
                      s.defaultHuggingFaceNamespace
                        ? "your-model-repo"
                        : "owner/repository"
                    }
                  />
                  <small className="ui-text-muted">
                    {s.defaultHuggingFaceNamespace
                      ? `Namespace: ${s.defaultHuggingFaceNamespace} (publishes to ${s.defaultHuggingFaceNamespace}/${s.huggingFaceRepository.trim() || "your-model-repo"}).`
                      : "Format: owner/repository."}
                  </small>
                </div>
                <div className="ui-stack ui-stack--sm">
                  <TrainingFieldLabel controlId={`${fieldId}-revision`} termId="revision">Revision (optional)</TrainingFieldLabel>
                  <input
                    id={`${fieldId}-revision`}
                    className="ui-input"
                    value={s.huggingFaceRevision}
                    onChange={(event) =>
                      s.setHuggingFaceRevision(event.target.value)
                    }
                  />
                </div>
                <div className="ui-stack ui-stack--sm">
                  <TrainingFieldLabel controlId={`${fieldId}-pathPrefix`} termId="pathPrefix">Path prefix (optional)</TrainingFieldLabel>
                  <input
                    id={`${fieldId}-pathPrefix`}
                    className="ui-input"
                    value={s.huggingFacePathPrefix}
                    onChange={(event) =>
                      s.setHuggingFacePathPrefix(event.target.value)
                    }
                  />
                </div>
              </div>
            ) : null}
          </WorkflowStep>

          <WorkflowStep
            title="Review and train"
            description="Review the configuration above and start the training run."
            active={s.canSubmit}
          >
            <div className="ui-workflow__actions">
              <button
                className="ui-button"
                type="button"
                onClick={() => void s.submitTraining()}
                disabled={!s.canSubmit}
              >
                <ApplicationIcon name="play" />
                <span className="ui-button__label">Start Training</span>
              </button>
              {s.canStopTraining ? (
                <button
                  className="ui-button"
                  type="button"
                  onClick={() => void s.stopTraining()}
                  disabled={s.stopTrainingInFlight}
                >
                  {s.stopTrainingInFlight ? "Stopping training..." : "Stop training"}
                </button>
              ) : null}
              {s.canUnloadModel ? (
                <button
                  className="ui-button"
                  type="button"
                  onClick={() => void s.unloadModel()}
                  disabled={s.unloadModelInFlight}
                >
                  {s.unloadModelInFlight ? "Unloading model..." : "Unload model"}
                </button>
              ) : null}
            </div>
            {s.result?.reviewPending ? (
              <div
                className="ui-workflow__actions model-training-workflow__review"
                role="group"
                aria-label="Trained model review actions"
                aria-describedby={`${fieldId}-review`}
              >
                <p id={`${fieldId}-review`}>
                  Save or discard this result before starting another training run.
                </p>
                <button
                  className="ui-button"
                  type="button"
                  onClick={() => void s.saveTrainedModel()}
                  disabled={Boolean(s.reviewActionInFlight) || s.stopTrainingInFlight}
                >
                  {s.reviewActionInFlight === "save" ? "Saving model..." : "Save model"}
                </button>
                <button
                  className="ui-button"
                  type="button"
                  onClick={() => void s.discardTrainedModel()}
                  disabled={Boolean(s.reviewActionInFlight) || s.stopTrainingInFlight}
                >
                  {s.reviewActionInFlight === "discard" ? "Discarding model..." : "Discard model"}
                </button>
              </div>
            ) : null}
            <TransientNotificationPublisher message={s.notificationError ?? (s.status === "failed" ? s.message : undefined)} title="Model training needs attention" tone="error" source="Model training" workspaceId={s.workspaceId} />
            {s.message && s.status !== "failed" ? (
              <p
                className="ui-workflow__status"
                role="status"
              >
                {s.message}
              </p>
            ) : null}
            {s.result?.outputModel ? (
              <p className="ui-workflow__status">
                Generated model record: {s.result.outputModel.modelRecordId} ·{" "}
                {s.result.outputModel.displayName}
              </p>
            ) : null}
            {typeof s.result?.validationReportPath === "string" && s.result.validationReportPath.trim() ? (
              <p className="ui-workflow__status">
                Validation report is available.
              </p>
            ) : null}
          </WorkflowStep>
        </WorkflowSequence>
      </div>
    </section>
  );
}
