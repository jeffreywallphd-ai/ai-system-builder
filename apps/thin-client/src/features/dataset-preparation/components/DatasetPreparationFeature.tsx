import { DatasetPreparationOcrSettings, DatasetPreparationTextReadingChecks } from "../../../../../../modules/ui/shared/data-management/DatasetPreparationOcrSettings";
import { getDatasetPreparationMemoryFailureMessage } from "../../../../../../modules/ui/shared/data-management/datasetPreparationMemoryMessage";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { captureDatasetVersionReplayRequest, projectDatasetVersionReplaySources, validateDatasetVersionReplay, type DatasetVersionReplayContext } from "../../../../../../modules/ui/shared/dataset-version/datasetVersionReplay";
import { readDatasetVersionReplaySources } from "../../../../../../modules/ui/shared/dataset-version/readDatasetVersionReplaySources";
import { useDatasetVersionReplayConsumer, type DatasetVersionReplayHandoff, type DatasetVersionReplayRequest } from "../../../../../../modules/ui/shared/dataset-version/useDatasetVersionReplayHandoff";

import type {
  ApiDatasetPreparationCommand,
  ApiPreparedTrainingDatasetResult,
} from "../../../../../../modules/contracts/api";
import {
  createDefaultDatasetPreparationTaskRecipe,
  createDefaultDatasetPreparationVisualOutputShape,
  DATASET_PREPARATION_SAVE_NAME_MAX_LENGTH,
  createDatasetPreparationAdvancedConfigForMethod,
  resolveDatasetPreparationOcrChoice,
  compileDatasetPreparationVisualOutputShape,
  createDatasetPreparationExecutionPlan,
  evaluateDatasetPreparationSourceReadiness,
  resolveDatasetPreparationAdaptivePlan,
  resolveDatasetPreparationMethodOption,
  resolveDatasetPreparationSourceCapability,
  resolveDefaultDatasetPreparationPromptTemplate,
  resolveDefaultDatasetPreparationTextGenerationModel,
  resolveDatasetPreparationGenerationModelEstimatedBytes,
  validateDatasetPreparationSaveName,
  isDatasetPreparationOffloadAvailable,
  type DatasetPreparationAdvancedReport,
  type DatasetPreparationExecutionPlan,
  type DatasetPreparationMethodId,
  type DatasetPreparationSourceCapability,
  type DatasetPreparationTaskRecipe,
  type DatasetPreparationTaskType,
  type DatasetPreparationVisualOutputShape,
  type DatasetPreparationGenerationCapacitySnapshot,
  type DatasetPreparationMemoryMode,
  type LocalModelConfig,
  type DatasetQualityPreset,
  type DatasetQualityReport,
  type DatasetQualityReviewLineId,
  type DatasetQualityReviewPage,
} from "../../../../../../modules/contracts/runtime";
import {
  DATASET_PREPARATION_TASK_OPTIONS,
  getDatasetInspectionCopy,
  getDatasetPreparationIntentCopy,
  getDatasetPreparationMethodCopy,
  getDatasetPreparationTaskOption,
  DatasetPreparationOutputShapeEditor,
  useDatasetPreparationConstrainedJson,
} from "../../../../../../modules/ui/shared/data-management";
import { TransientNotificationPublisher } from "../../../../../../modules/ui/shared/notifications/TransientNotificationPublisher";
import { WorkflowSequence, WorkflowStep } from "../../../../../../modules/ui/shared/components/WorkflowSequence";
import {
  DatasetReviewModal,
  createDatasetQualityReviewLines,
  createDatasetQualityReviewRowItems,
  type DatasetQualityReviewLine,
  type ReviewDecision,
} from "../../../../../../modules/ui/shared/dataset-review";
import {
  createApiArtifactBrowserClient,
  type ArtifactBrowserApiClient,
  type ThinClientArtifactBrowseItem,
} from "../../artifact-browser/api/apiArtifactBrowserClient";
import {
  createApiDatasetPreparationClient,
  type ApiDatasetPreparationClient,
} from "../api/apiDatasetPreparationClient";

export interface DatasetPreparationFeatureProps {
  workspaceId: string;
  artifactClient?: ArtifactBrowserApiClient;
  preparationClient?: ApiDatasetPreparationClient;
  onPrepared?: (artifactStorageKey: string) => void;
  replayHandoff?: DatasetVersionReplayHandoff;
}

type Status =
  | { kind: "idle"; message?: string }
  | { kind: "loading"; message: string }
  | { kind: "error"; message: string; memoryNotification?: boolean }
  | { kind: "success"; message: string };

const waitForNextPoll = () =>
  new Promise<void>((resolve) => window.setTimeout(resolve, 750));

const QUALITY_REASON_LABELS: Record<string, string> = {
  "mapping-required-fields-missing": "Required columns were not found",
  "schema-invalid": "Required values were missing or invalid",
  "exact-duplicate": "Exact duplicates",
  "fuzzy-duplicate": "Very similar examples",
  "semantic-duplicate": "Examples with the same meaning",
  "synthetic-schema-invalid": "Generated example did not fit the training goal",
  "synthetic-grounding-low": "Generated answer was not supported by the source",
  "synthetic-citation-missing":
    "Generated example could not be traced to its source",
  "synthetic-critic-rejected":
    "Generated example did not pass the independent check",
  "synthetic-duplicate": "Repeated generated example",
  "synthetic-diversity-low": "Generated examples were too similar",
  "synthetic-safety-rejected": "Generated example needs safety review",
  "text-too-short": "Text was too short",
  "text-too-long": "Text was too long",
  "language-not-allowed": "Language was not allowed",
  "language-uncertain": "Language could not be confirmed",
  "sensitive-personal-data": "Possible personal data",
  "secret-like-content": "Possible passwords or credentials",
  "unsafe-content": "Content marked unsafe",
  "benchmark-excluded": "Excluded benchmark content",
  "source-not-allowed": "Source was not allowed",
  "license-metadata-missing": "Missing license information",
  "consent-metadata-missing": "Missing consent information",
  "source-row-limit": "Source row limit reached",
  "task-relationship-invalid": "Task fields do not form a valid example",
  "label-invalid": "Label is missing or is not allowed",
  "image-annotation-invalid": "Box or mask information is invalid",
};

function qualityStatusLabel(status: DatasetQualityReport["status"]): string {
  if (status === "ready") return "Ready";
  if (status === "blocked") return "Blocked";
  return "Needs attention";
}

type PreparationSource = Pick<ThinClientArtifactBrowseItem, "artifactId" | "storageKey" | "originalName" | "mediaType">;
function supportedSource(item: PreparationSource): boolean {
  return Boolean(
    resolveDatasetPreparationSourceCapability({
      fileName: item.originalName ?? item.storageKey,
      mediaType: item.mediaType,
    }),
  );
}

const splitLabels = (value: string): string[] | undefined => {
  const labels = value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  return labels.length > 0 ? labels : undefined;
};

interface PersistedStructuredOutputSettings {
  constrainedDecodingPreference?: boolean;
  memoryMode?: DatasetPreparationMemoryMode;
  memorySettingsInvalid?: boolean;
  localModel?: Pick<LocalModelConfig, "modelId" | "device" | "torchDtype">;
  shapes?: Partial<
    Record<DatasetPreparationTaskType, DatasetPreparationVisualOutputShape>
  >;
}

const structuredOutputStorageKey = (workspaceId: string) =>
  `ai-system-builder.dataset-preparation.structured-output.v1:${workspaceId}`;

function readPersistedStructuredOutputSettings(
  workspaceId: string,
): PersistedStructuredOutputSettings {
  let saved: string | null;
  try {
    saved = window.localStorage.getItem(structuredOutputStorageKey(workspaceId));
  } catch {
    // Storage access is optional. No saved override was restored or downgraded.
    return {};
  }
  try {
    const value = JSON.parse(saved ?? "{}") as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return { memorySettingsInvalid: true };
    }
    const parsed = value as Record<string, unknown>;
    return {
      memorySettingsInvalid: parsed.memorySettingsInvalid === true
        || (parsed.memoryMode !== undefined && parsed.memoryMode !== "standard" && parsed.memoryMode !== "offload-v1")
        || (parsed.localModel !== undefined && !isValidLocalModelSettings(parsed.localModel)),
      ...(parsed.memoryMode === "standard" || parsed.memoryMode === "offload-v1"
        ? { memoryMode: parsed.memoryMode }
        : {}),
      ...(parsed.localModel && typeof parsed.localModel === "object" && !Array.isArray(parsed.localModel)
        ? { localModel: readLocalModelSettings(parsed.localModel as Record<string, unknown>) }
        : {}),
      ...(typeof parsed.constrainedDecodingPreference === "boolean"
        ? {
            constrainedDecodingPreference: parsed.constrainedDecodingPreference,
          }
        : {}),
      ...(parsed.shapes &&
      typeof parsed.shapes === "object" &&
      !Array.isArray(parsed.shapes)
        ? {
            shapes:
              parsed.shapes as PersistedStructuredOutputSettings["shapes"],
          }
        : {}),
    };
  } catch {
    return { memorySettingsInvalid: true };
  }
}

function isValidLocalModelSettings(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const model = value as Record<string, unknown>;
  return typeof model.modelId === "string" && model.modelId.length <= 193
    && (model.device === undefined || model.device === "auto" || model.device === "cpu" || model.device === "cuda")
    && (model.torchDtype === undefined || ["auto", "float32", "float16", "bfloat16"].includes(model.torchDtype as string));
}

function readLocalModelSettings(value: Record<string, unknown>): PersistedStructuredOutputSettings["localModel"] {
  return {
    modelId: typeof value.modelId === "string" && value.modelId.length <= 193 ? value.modelId : "",
    device: value.device === "cpu" || value.device === "cuda" ? value.device : "auto",
    torchDtype: value.torchDtype === "float32" || value.torchDtype === "float16" || value.torchDtype === "bfloat16" ? value.torchDtype : "auto",
  };
}

function writePersistedStructuredOutputSettings(
  workspaceId: string,
  settings: PersistedStructuredOutputSettings,
): void {
  try {
    window.localStorage.setItem(
      structuredOutputStorageKey(workspaceId),
      JSON.stringify(settings),
    );
  } catch {
    // Persistence is a convenience; preparation remains available without it.
  }
}

function constrainedJsonRecommendationCopy(
  reason:
    | "recommended-cuda"
    | "recommended-cpu"
    | "decoder-unavailable"
    | "schema-unsupported"
    | "snapshot-missing"
    | "snapshot-stale"
    | "model-size-unknown"
    | "capacity-insufficient",
): string {
  if (reason === "recommended-cuda" || reason === "recommended-cpu") {
    return "Recommended for this computer and turned on automatically until you choose otherwise.";
  }
  if (reason === "decoder-unavailable")
    return "Available after the local model tools are ready.";
  if (reason === "schema-unsupported")
    return "This field layout or model mode cannot use this option.";
  if (reason === "snapshot-stale")
    return "The computer check is out of date, so this starts turned off.";
  if (reason === "model-size-unknown")
    return "The model size is unknown, so this starts turned off.";
  if (reason === "capacity-insufficient")
    return "This starts turned off because the selected model may need more capacity.";
  return "Computer capacity has not been confirmed, so this starts turned off.";
}

function buildTaskRecipe(input: {
  taskType: DatasetPreparationTaskType;
  plan: DatasetPreparationExecutionPlan;
  labelSet: string;
  multiLabel: boolean;
  extractionStrictSchema: boolean;
  diffusionConceptKind: "subject" | "style" | "concept";
  diffusionTriggerToken: string;
  diffusionRegularizationClass: string;
  detectionBoxFormat: "coco" | "xyxy" | "xywh";
  segmentationMaskFormat: "png" | "coco-rle" | "polygon";
}): DatasetPreparationTaskRecipe {
  const textInputMode =
    input.plan.generationMode === "none" ? "provided" : "generate";
  const base = createDefaultDatasetPreparationTaskRecipe(input.taskType);
  switch (input.taskType) {
    case "llm-classification":
      return {
        ...base,
        taskType: input.taskType,
        textInputMode,
        labelSet: splitLabels(input.labelSet),
        multiLabel: input.multiLabel,
      } as Extract<
        DatasetPreparationTaskRecipe,
        { taskType: "llm-classification" }
      >;
    case "llm-extraction":
      return {
        ...base,
        taskType: input.taskType,
        textInputMode,
        strictSchema: input.extractionStrictSchema,
      } as Extract<
        DatasetPreparationTaskRecipe,
        { taskType: "llm-extraction" }
      >;
    case "diffusion-lora":
      return {
        ...base,
        taskType: input.taskType,
        textInputMode,
        conceptKind: input.diffusionConceptKind,
        triggerToken: input.diffusionTriggerToken.trim() || undefined,
        regularizationClass:
          input.diffusionRegularizationClass.trim() || undefined,
      } as Extract<
        DatasetPreparationTaskRecipe,
        { taskType: "diffusion-lora" }
      >;
    case "vision-classification":
      return {
        ...base,
        taskType: input.taskType,
        textInputMode,
        labelSet: splitLabels(input.labelSet),
      } as Extract<
        DatasetPreparationTaskRecipe,
        { taskType: "vision-classification" }
      >;
    case "vision-detection":
      return {
        ...base,
        taskType: input.taskType,
        textInputMode,
        labelSet: splitLabels(input.labelSet),
        boxFormat: input.detectionBoxFormat,
      } as Extract<
        DatasetPreparationTaskRecipe,
        { taskType: "vision-detection" }
      >;
    case "vision-segmentation":
      return {
        ...base,
        taskType: input.taskType,
        textInputMode,
        labelSet: splitLabels(input.labelSet),
        maskFormat: input.segmentationMaskFormat,
      } as Extract<
        DatasetPreparationTaskRecipe,
        { taskType: "vision-segmentation" }
      >;
    default:
      return { ...base, textInputMode } as DatasetPreparationTaskRecipe;
  }
}

function buildCommand(
  sourceArtifactIds: string[],
  plan: DatasetPreparationExecutionPlan,
  task: {
    taskType: DatasetPreparationTaskType;
    labelSet: string;
    multiLabel: boolean;
    extractionStrictSchema: boolean;
    diffusionConceptKind: "subject" | "style" | "concept";
    diffusionTriggerToken: string;
    diffusionRegularizationClass: string;
    detectionBoxFormat: "coco" | "xyxy" | "xywh";
    segmentationMaskFormat: "png" | "coco-rle" | "polygon";
  },
  split: { trainRatio: number; validationRatio: number; testRatio: number },
  outputFormat: "parquet" | "jsonl",
  outputBaseName: string,
  quality: {
    preset: DatasetQualityPreset;
    requireLicenseMetadata: boolean;
    requireConsentMetadata: boolean;
    includeSourceAttribution: boolean;
  },
  structuredOutput: {
    visualShape: DatasetPreparationVisualOutputShape;
    constrainedDecoding: boolean;
    promptTemplate: string;
    memoryMode?: DatasetPreparationMemoryMode;
    localModel?: PersistedStructuredOutputSettings["localModel"];
  },
  adaptive: {
    chunkSize: number;
    chunkOverlap: number;
    maxTokensPerChunk: number;
    topicBoundarySensitivity: number;
    maxSourceSpans: number;
    similarityThreshold: number;
    ocrEnabled?: boolean;
    ocrLanguage?: string;
    sourceFormats?: readonly string[];
  },
): ApiDatasetPreparationCommand {
  const ocr = resolveDatasetPreparationOcrChoice({
    enabled: adaptive.ocrEnabled, language: adaptive.ocrLanguage, method: plan.method,
    sourceCount: sourceArtifactIds.length, sourceFormats: adaptive.sourceFormats,
  });
  if (ocr.ok === false) throw new Error(ocr.message);
  const defaultAdvanced = createDatasetPreparationAdvancedConfigForMethod(
    plan.method,
  );
  const advanced = defaultAdvanced
    ? {
        ...defaultAdvanced,
        content: defaultAdvanced.content
          ? {
              ...defaultAdvanced.content,
              ...ocr.content,
              maxTokensPerChunk: adaptive.maxTokensPerChunk,
              maxSourceSpans: adaptive.maxSourceSpans,
              ...(plan.method === "topic-aware"
                ? {
                    semanticBoundaryThreshold:
                      adaptive.topicBoundarySensitivity,
                  }
                : {}),
            }
          : undefined,
        semantic: defaultAdvanced.semantic
          ? {
              ...defaultAdvanced.semantic,
              similarityThreshold: adaptive.similarityThreshold,
            }
          : undefined,
      }
    : undefined;
  const usesDocuments = [
    "fixed-length",
    "topic-aware",
    "structure-aware",
  ].includes(plan.method);
  const usesGeneration = plan.generationMode !== "none";
  const model = resolveDefaultDatasetPreparationTextGenerationModel(
    task.taskType,
  );
  return {
    sourceArtifactIds,
    preparation: plan,
    ...(advanced ? { advanced } : {}),
    recipe: {
      task: buildTaskRecipe({ ...task, plan }),
      ...(usesDocuments
        ? {
            normalization: {
              targetFormat: "markdown" as const,
              normalizationMode: "best-effort" as const,
              unsupportedDocumentPolicy: "fail" as const,
            },
          }
        : {}),
      ...(plan.method === "fixed-length"
        ? {
            chunking: {
              strategy: "character" as const,
              chunkSize: adaptive.chunkSize,
              chunkOverlap: adaptive.chunkOverlap,
              preserveDocumentBoundaries: true,
            },
          }
        : {}),
      ...(usesGeneration
        ? {
            generation: {
              mode: "qa" as const,
              promptTemplate:
                structuredOutput.promptTemplate.trim() ||
                resolveDefaultDatasetPreparationPromptTemplate(task.taskType),
              model: {
                provider: "transformers" as const,
                modelId: model?.modelId ?? "Qwen/Qwen2.5-7B-Instruct",
                inferenceMode: model?.inferenceMode ?? "chat",
                device: model?.device ?? "auto",
                torchDtype: model?.torchDtype ?? "auto",
                ...(structuredOutput.localModel !== undefined
                  ? structuredOutput.localModel
                  : {}),
                ...(structuredOutput.memoryMode === "offload-v1"
                  ? { memoryMode: "offload-v1" as const, memoryOverflowPolicy: "none" as const }
                  : {}),
              },
              failurePolicy: "skip" as const,
              structuredOutput,
            },
          }
        : {}),
    },
    split: {
      ...split,
      shuffle: true,
    },
    output: {
      format: outputFormat,
      naming: { baseName: outputBaseName.trim() || undefined },
      destinations: { local: { enabled: true } },
    },
    quality: {
      policy: {
        preset: quality.preset,
        allowedLanguages: ["en"],
        requireLicenseMetadata: quality.requireLicenseMetadata,
        requireConsentMetadata: quality.requireConsentMetadata,
        includeSourceAttribution: quality.includeSourceAttribution,
      },
      reviewRequired: true,
    },
  };
}

export function DatasetPreparationFeature(props: DatasetPreparationFeatureProps) {
  const [scope, setScope] = useState({ workspaceId: props.workspaceId, artifact: props.artifactClient, preparation: props.preparationClient, key: 0 });
  if (scope.workspaceId !== props.workspaceId || scope.artifact !== props.artifactClient || scope.preparation !== props.preparationClient) {
    setScope({ workspaceId: props.workspaceId, artifact: props.artifactClient, preparation: props.preparationClient, key: scope.key + 1 });
    return null;
  }
  return <WorkspaceDatasetPreparationFeature key={scope.key} {...props} />;
}

class DatasetPresentationError extends Error {}

function WorkspaceDatasetPreparationFeature({
  workspaceId,
  artifactClient,
  preparationClient,
  onPrepared,
  replayHandoff,
}: DatasetPreparationFeatureProps) {
  const trainingGoalCaptionId = useId();
  const trainingGoalHelpId = useId();
  const preparationMethodCaptionId = useId();
  const preparationMethodHelpId = useId();
  const allowedLabelsId = useId();
  const allowedLabelsHelpId = useId();
  const browser = useMemo(
    () => artifactClient ?? createApiArtifactBrowserClient(),
    [artifactClient],
  );
  const sourcePreparation = useMemo(
    () => preparationClient ?? createApiDatasetPreparationClient(),
    [preparationClient],
  );
  const mounted = useRef(true);
  const preparation = useMemo(() => {
    function guard<Input, Value>(call: (input: Input) => Promise<Value>) {
      return async (input: Input) => {
        if (!mounted.current) throw new DatasetPresentationError("This dataset preparation session is no longer active.");
        const value = await call(input);
        if (!mounted.current) throw new DatasetPresentationError("This dataset preparation session is no longer active.");
        return value;
      };
    }
    return {
      start: guard((input: Parameters<ApiDatasetPreparationClient["start"]>[0]) => sourcePreparation.start(input)),
      read: guard(async (input: Parameters<ApiDatasetPreparationClient["read"]>[0]) => {
        const value = await sourcePreparation.read(input);
        if (value.requestId !== input.requestId) throw new DatasetPresentationError("The dataset task response did not match the active task.");
        return value;
      }),
      cancel: guard(async (input: Parameters<ApiDatasetPreparationClient["cancel"]>[0]) => {
        const value = await sourcePreparation.cancel(input);
        if (value.requestId !== input.requestId) throw new DatasetPresentationError("The dataset cancellation response did not match the active task.");
        return value;
      }),
      approve: guard(async (input: Parameters<ApiDatasetPreparationClient["approve"]>[0]) => {
        const value = await sourcePreparation.approve(input);
        if (value.requestId !== input.requestId || value.status !== "succeeded") throw new DatasetPresentationError("The reviewed dataset save could not be confirmed.");
        return value;
      }),
      readPreparedReviewPage: guard(async (input: Parameters<ApiDatasetPreparationClient["readPreparedReviewPage"]>[0]) => {
        const value = await sourcePreparation.readPreparedReviewPage(input);
        if (value.lineId !== input.lineId || value.page !== input.page) throw new DatasetPresentationError("The prepared review page did not match the requested page.");
        return value;
      }),
      ...(sourcePreparation.readGenerationCapacity ? { readGenerationCapacity: guard((input: { workspaceId: string }) => sourcePreparation.readGenerationCapacity!(input)) } : {}),
      ...(sourcePreparation.readReproduction ? { readReproduction: guard((input: Parameters<NonNullable<ApiDatasetPreparationClient["readReproduction"]>>[0]) => sourcePreparation.readReproduction!(input)) } : {}),
    };
  }, [sourcePreparation]);
  const initialStructuredOutputSettings = useMemo(
    () => readPersistedStructuredOutputSettings(workspaceId),
    [workspaceId],
  );
  const suppressNextTaskOutputReset = useRef(false);
  const suppressNextClassificationOutputReset = useRef(false);
  const [artifacts, setArtifacts] = useState<PreparationSource[]>(
    [],
  );
  // Keep all observed rows. Filtering an unsupported duplicate before checking
  // saved source identity could hide a conflicting catalogue record.
  const [sourceRows, setSourceRows] = useState<PreparationSource[]>([]);
  const [sourceLoadState, setSourceLoadState] = useState<{ workspaceId: string; client: typeof browser; status: "loading" | "ready" | "failed" }>({ workspaceId, client: browser, status: "loading" });
  const [sourceRefresh, setSourceRefresh] = useState(0);
  const sourceLoadStatus = sourceLoadState.workspaceId === workspaceId && sourceLoadState.client === browser ? sourceLoadState.status : "loading";
  const [selectedArtifactIds, setSelectedArtifactIds] = useState<string[]>([]);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [activeRequestId, setActiveRequestId] = useState<string>();
  const [cancelPending, setCancelPending] = useState(false);
  const activeRequestRef = useRef<string | undefined>(undefined);
  const pollingSession = useRef(0);
  const cancellationNotice = useRef<string | undefined>(undefined);
  const cancelRequest = useRef<object | undefined>(undefined);
  const [result, setResult] = useState<ApiPreparedTrainingDatasetResult>();
  const [qualityReview, setQualityReviewState] = useState<{
    requestId: string;
    report: DatasetQualityReport;
    advancedReport?: DatasetPreparationAdvancedReport;
  }>();
  const qualityReviewRef = useRef<typeof qualityReview>(undefined);
  const reviewPageSequenceRef = useRef(0);
  function setQualityReview(value: typeof qualityReview) {
    qualityReviewRef.current = value;
    reviewPageSequenceRef.current++;
    setQualityReviewState(value);
    setQualityReviewPage(undefined);
    setQualityReviewPageLoading(false);
    setQualityReviewPageError(undefined);
  }
  const [reviewActionInFlight, setReviewActionState] = useState(false);
  const reviewActionRef = useRef(false);
  function setReviewActionInFlight(value: boolean) {
    reviewActionRef.current = value;
    setReviewActionState(value);
  }
  const startingRef = useRef(false);
  const [qualityReviewModalOpen, setQualityReviewModalOpen] = useState(false);
  const [qualityReviewIndex, setQualityReviewIndex] = useState(0);
  const [qualityReviewDecisions, setQualityReviewDecisions] = useState<
    Record<string, ReviewDecision>
  >({});
  const [qualityReviewLine, setQualityReviewLine] =
    useState<DatasetQualityReviewLine>();
  const [qualityReviewPage, setQualityReviewPage] =
    useState<DatasetQualityReviewPage>();
  const [qualityReviewPageLoading, setQualityReviewPageLoading] =
    useState(false);
  const [qualityReviewPageError, setQualityReviewPageError] =
    useState<string>();
  const qualityReviewLines = useMemo(
    () =>
      qualityReview
        ? createDatasetQualityReviewLines(
            qualityReview.report,
            QUALITY_REASON_LABELS,
          )
        : [],
    [qualityReview],
  );
  const qualityReviewItems = useMemo(
    () =>
      createDatasetQualityReviewRowItems(
        qualityReviewPage,
        qualityReviewLine?.label ?? "Prepared",
      ),
    [qualityReviewLine?.label, qualityReviewPage],
  );
  const reviewSection = (
    item: (typeof qualityReviewItems)[number],
    decision: ReviewDecision,
  ) => {
    setQualityReviewDecisions((current) => ({
      ...current,
      [item.id]: decision,
    }));
    setQualityReviewIndex((index) =>
      Math.min(index + 1, Math.max(0, qualityReviewItems.length - 1)),
    );
  };
  const openQualityReviewLine = async (
    line: DatasetQualityReviewLine,
    page = 0,
    entry: "first" | "last" = "first",
  ) => {
    const review = qualityReviewRef.current;
    if (!mounted.current || !review || line.count === 0) return;
    const pageRequest = ++reviewPageSequenceRef.current;
    const current = () => mounted.current && qualityReviewRef.current === review && reviewPageSequenceRef.current === pageRequest;
    setQualityReviewLine(line);
    setQualityReviewIndex(0);
    setQualityReviewPageLoading(true);
    setQualityReviewPageError(undefined);
    setQualityReviewModalOpen(true);
    try {
      const next = await preparation.readPreparedReviewPage({
        workspaceId,
        requestId: review.requestId,
        reportFingerprint: review.report.reportFingerprint,
        lineId: line.id as DatasetQualityReviewLineId,
        page,
      });
      if (!current()) return;
      setQualityReviewPage(next);
      setQualityReviewIndex(
        entry === "last" ? Math.max(0, next.rows.length - 1) : 0,
      );
    } catch (reason) {
      if (!current()) return;
      setQualityReviewPage(undefined);
      setQualityReviewPageError(
        reason instanceof DatasetPresentationError
          ? reason.message
          : "Prepared records could not be loaded.",
      );
    } finally {
      if (current()) setQualityReviewPageLoading(false);
    }
  };
  const [taskType, setTaskType] =
    useState<DatasetPreparationTaskType>("llm-instruction");
  const [textGenerationPrompt, setTextGenerationPrompt] = useState(
    () =>
      resolveDefaultDatasetPreparationPromptTemplate("llm-instruction") ?? "",
  );
  const [visualOutputShape, setVisualOutputShape] =
    useState<DatasetPreparationVisualOutputShape>(() => {
      const saved = initialStructuredOutputSettings.shapes?.["llm-instruction"];
      const compiled = saved
        ? compileDatasetPreparationVisualOutputShape(saved, {
            taskType: "llm-instruction",
            outputFormat: "parquet",
          })
        : undefined;
      return compiled?.ok
        ? compiled.value.shape
        : createDefaultDatasetPreparationVisualOutputShape("llm-instruction");
    });
  const [constrainedDecodingPreference, setConstrainedDecodingPreference] =
    useState<boolean | undefined>(
      initialStructuredOutputSettings.constrainedDecodingPreference,
    );
  const [generationCapacity, setGenerationCapacity] =
    useState<DatasetPreparationGenerationCapacitySnapshot>();
  const [localInference, setLocalInference] = useState(() => ({
    workspaceId,
    memoryMode: initialStructuredOutputSettings.memoryMode ?? "standard",
    memorySettingsInvalid: initialStructuredOutputSettings.memorySettingsInvalid === true,
    localModel: initialStructuredOutputSettings.localModel,
  }));
  const lowMemoryAvailable = isDatasetPreparationOffloadAvailable(generationCapacity);
  const [preparationMethodId, setPreparationMethodId] =
    useState<DatasetPreparationMethodId>();
  const [ocrEnabled, setOcrEnabled] = useState(false);
  const [ocrLanguage, setOcrLanguage] = useState("");
  const [qualityPreset, setQualityPreset] =
    useState<DatasetQualityPreset>("recommended");
  const [requireLicenseMetadata, setRequireLicenseMetadata] = useState(false);
  const [requireConsentMetadata, setRequireConsentMetadata] = useState(false);
  const [includeSourceAttribution, setIncludeSourceAttribution] =
    useState(false);
  const [labelSet, setLabelSet] = useState("");
  const [multiLabel, setMultiLabel] = useState(false);
  const [extractionStrictSchema, setExtractionStrictSchema] = useState(true);
  const [diffusionConceptKind, setDiffusionConceptKind] = useState<
    "subject" | "style" | "concept"
  >("subject");
  const [diffusionTriggerToken, setDiffusionTriggerToken] = useState("");
  const [diffusionRegularizationClass, setDiffusionRegularizationClass] =
    useState("");
  const [detectionBoxFormat, setDetectionBoxFormat] = useState<
    "coco" | "xyxy" | "xywh"
  >("coco");
  const [segmentationMaskFormat, setSegmentationMaskFormat] = useState<
    "png" | "coco-rle" | "polygon"
  >("png");
  const [chunkSize, setChunkSize] = useState("1000");
  const [chunkOverlap, setChunkOverlap] = useState("200");
  const [maxTokensPerChunk, setMaxTokensPerChunk] = useState("320");
  const [topicBoundarySensitivity, setTopicBoundarySensitivity] =
    useState("0.22");
  const [maxSourceSpans, setMaxSourceSpans] = useState("10000");
  const [similarityThreshold, setSimilarityThreshold] = useState("0.9");
  const [trainRatio, setTrainRatio] = useState("0.8");
  const [validationRatio, setValidationRatio] = useState("0.1");
  const [testRatio, setTestRatio] = useState("0.1");
  const [outputFormat, setOutputFormat] = useState<"parquet" | "jsonl">(
    "parquet",
  );
  const [outputBaseName, setOutputBaseName] = useState("");
  const taskOption = getDatasetPreparationTaskOption(taskType);
  const inspectionCopy = getDatasetInspectionCopy(taskType);
  const availableArtifacts = useMemo(
    () =>
      artifacts.filter((artifact) => {
        const readiness = evaluateDatasetPreparationSourceReadiness({
          fileName: artifact.originalName ?? artifact.storageKey,
          mediaType: artifact.mediaType,
          taskType,
        });
        return readiness.ready;
      }),
    [artifacts, taskType],
  );
  const selectedSourceCapabilities = useMemo(
    () =>
      selectedArtifactIds.flatMap((artifactId) => {
        const artifact = artifacts.find(
          (candidate) => candidate.artifactId === artifactId,
        );
        if (!artifact) return [];
        const capability = resolveDatasetPreparationSourceCapability({
          fileName: artifact.originalName ?? artifact.storageKey,
          mediaType: artifact.mediaType,
        });
        return capability ? [capability] : [];
      }) as DatasetPreparationSourceCapability[],
    [artifacts, selectedArtifactIds],
  );
  const preparationResolution = useMemo(
    () =>
      resolveDatasetPreparationAdaptivePlan({
        taskType,
        sources: selectedSourceCapabilities,
      }),
    [selectedSourceCapabilities, taskType],
  );
  const effectivePreparationMethodId =
    preparationMethodId &&
    preparationResolution.methods.some(
      (candidate) => candidate.id === preparationMethodId,
    )
      ? preparationMethodId
      : preparationResolution.defaultMethodId;
  const preparationPlan = useMemo(() => {
    if (
      preparationResolution.status !== "ready" ||
      !effectivePreparationMethodId
    ) {
      return undefined;
    }
    try {
      return createDatasetPreparationExecutionPlan(
        preparationResolution,
        effectivePreparationMethodId,
      );
    } catch {
      return undefined;
    }
  }, [effectivePreparationMethodId, preparationResolution]);
  const preparationMethod = effectivePreparationMethodId
    ? resolveDatasetPreparationMethodOption(
        preparationResolution,
        effectivePreparationMethodId,
      )
    : undefined;
  const generationModel = {
    ...resolveDefaultDatasetPreparationTextGenerationModel(taskType),
    ...(localInference.workspaceId === workspaceId ? localInference.localModel : {}),
  };
  const outputShapeCompilation = useMemo(
    () =>
      compileDatasetPreparationVisualOutputShape(visualOutputShape, {
        taskType,
        outputFormat,
        multiLabel,
        allowedLabels: splitLabels(labelSet),
      }),
    [labelSet, multiLabel, outputFormat, taskType, visualOutputShape],
  );
  const constrainedDecodingReady = Boolean(
    preparationPlan &&
    preparationPlan.generationMode !== "none" &&
    generationModel?.inferenceMode !== "text2text" &&
    outputShapeCompilation.ok &&
    outputShapeCompilation.value.decoderCompatible &&
    generationCapacity?.decoderAvailable === true,
  );
  const recommendationCapacity = useMemo(
    () =>
      generationCapacity
        ? {
            ...generationCapacity,
            schemaSupported:
              generationCapacity.schemaSupported &&
              constrainedDecodingReady,
          }
        : undefined,
    [constrainedDecodingReady, generationCapacity],
  );
  const { resolution: constrainedJsonResolution, available: constrainedDecodingAvailable } =
    useDatasetPreparationConstrainedJson(
      JSON.stringify([workspaceId, taskType, generationModel?.modelId, generationModel?.device,
        generationModel?.inferenceMode, localInference.memoryMode]),
      {
        preference: constrainedDecodingPreference,
        selectedDevice: generationModel?.device ?? "auto",
        estimatedModelBytes:
          resolveDatasetPreparationGenerationModelEstimatedBytes(
            generationModel?.modelId,
          ),
        capacity: recommendationCapacity,
      },
    );
  const constrainedDecodingEnabled = constrainedJsonResolution.enabled;

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    if (!preparation.readGenerationCapacity) {
      setGenerationCapacity(undefined);
      return () => {
        cancelled = true;
      };
    }
    const refresh = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const capacity = await preparation.readGenerationCapacity!({ workspaceId });
        if (!cancelled) setGenerationCapacity(capacity ? { ...capacity } : undefined);
      } catch {
        if (!cancelled) setGenerationCapacity(undefined);
      } finally {
        inFlight = false;
      }
    };
    setGenerationCapacity(undefined);
    void refresh();
    const interval = window.setInterval(() => void refresh(), 5_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [preparation, workspaceId]);

  useEffect(() => {
    const persisted = readPersistedStructuredOutputSettings(workspaceId);
    setConstrainedDecodingPreference(persisted.constrainedDecodingPreference);
    setLocalInference({ workspaceId, memoryMode: persisted.memoryMode ?? "standard", memorySettingsInvalid: persisted.memorySettingsInvalid === true, localModel: persisted.localModel });
    const saved = persisted.shapes?.[taskType];
    const compiled = saved
      ? compileDatasetPreparationVisualOutputShape(saved, {
          taskType,
          outputFormat,
          multiLabel,
          allowedLabels: splitLabels(labelSet),
        })
      : undefined;
    setVisualOutputShape(
      compiled?.ok
        ? compiled.value.shape
        : createDefaultDatasetPreparationVisualOutputShape(taskType, {
            multiLabel,
          }),
    );
  }, [workspaceId]);

  useEffect(() => {
    if (suppressNextTaskOutputReset.current) {
      suppressNextTaskOutputReset.current = false;
      return;
    }
    setTextGenerationPrompt(
      resolveDefaultDatasetPreparationPromptTemplate(taskType) ?? "",
    );
    const persisted = readPersistedStructuredOutputSettings(workspaceId);
    const saved = persisted.shapes?.[taskType];
    const compiled = saved
      ? compileDatasetPreparationVisualOutputShape(saved, {
          taskType,
          outputFormat,
          multiLabel,
          allowedLabels: splitLabels(labelSet),
        })
      : undefined;
    setVisualOutputShape(
      compiled?.ok
        ? compiled.value.shape
        : createDefaultDatasetPreparationVisualOutputShape(taskType, {
            multiLabel,
          }),
    );
  }, [taskType]);

  useEffect(() => {
    if (suppressNextClassificationOutputReset.current) {
      suppressNextClassificationOutputReset.current = false;
      return;
    }
    if (taskType !== "llm-classification") return;
    setVisualOutputShape((current) => {
      const priorDefault = createDefaultDatasetPreparationVisualOutputShape(
        taskType,
        { multiLabel: !multiLabel },
      );
      return JSON.stringify(current) === JSON.stringify(priorDefault)
        ? createDefaultDatasetPreparationVisualOutputShape(taskType, {
            multiLabel,
          })
        : current;
    });
  }, [multiLabel, taskType]);

  useEffect(() => {
    const persisted = readPersistedStructuredOutputSettings(workspaceId);
    writePersistedStructuredOutputSettings(workspaceId, {
      constrainedDecodingPreference,
      ...(localInference.workspaceId === workspaceId
        ? { memoryMode: localInference.memoryMode, memorySettingsInvalid: localInference.memorySettingsInvalid, localModel: localInference.localModel }
        : { memoryMode: persisted.memoryMode, memorySettingsInvalid: persisted.memorySettingsInvalid, localModel: persisted.localModel }),
      shapes: {
        ...(persisted.shapes ?? {}),
        [taskType]: visualOutputShape,
      },
    });
  }, [constrainedDecodingPreference, taskType, visualOutputShape, workspaceId, localInference]);
  useLayoutEffect(() => {
    mounted.current = true;
    cancelRequest.current = undefined;
    setCancelPending(false);
    return () => {
      mounted.current = false;
      pollingSession.current += 1;
      activeRequestRef.current = undefined;
      cancellationNotice.current = undefined;
      cancelRequest.current = undefined;
    };
  }, [browser, preparation, workspaceId]);

  useEffect(() => {
    let current = true;
    setSourceLoadState({ workspaceId, client: browser, status: "loading" });
    setArtifacts([]);
    setSourceRows([]);
    void Promise.resolve().then(() => browser.browseArtifacts({ workspaceId })).then(items => {
      if (!current) return;
      if (!Array.isArray(items) || items.some(item => !item ||
          typeof item.artifactId !== "string" || !item.artifactId ||
          typeof item.storageKey !== "string" || !item.storageKey ||
          (item.originalName !== undefined && typeof item.originalName !== "string") ||
          (item.mediaType !== undefined && typeof item.mediaType !== "string"))) throw new Error();
      setArtifacts(items.filter(supportedSource));
      setSourceRows(items);
      setSelectedArtifactIds(selected => {
        const retained = selected.filter(id => items.some(item => item.artifactId === id));
        return retained.length === selected.length ? selected : retained;
      });
      setSourceLoadState({ workspaceId, client: browser, status: "ready" });
    }).catch(() => {
      if (current) setSourceLoadState({ workspaceId, client: browser, status: "failed" });
    });
    return () => { current = false; };
  }, [browser, workspaceId, sourceRefresh]);

  const replayFrame = useMemo(() => ({}), [workspaceId, browser, preparation, sourceLoadState, sourceRefresh, sourceRows,
    artifacts, selectedArtifactIds, status, activeRequestId, cancelPending, result, qualityReview, reviewActionInFlight,
    taskType, textGenerationPrompt, visualOutputShape, constrainedDecodingPreference, localInference, preparationMethodId,
    ocrEnabled, ocrLanguage, qualityPreset, requireLicenseMetadata, requireConsentMetadata, includeSourceAttribution,
    labelSet, multiLabel, extractionStrictSchema, diffusionConceptKind, diffusionTriggerToken, diffusionRegularizationClass,
    detectionBoxFormat, segmentationMaskFormat, chunkSize, chunkOverlap, maxTokensPerChunk, topicBoundarySensitivity,
    maxSourceSpans, similarityThreshold, trainRatio, validationRatio, testRatio, outputFormat, outputBaseName]);
  const committedReplayFrame = useRef<object | undefined>(undefined);
  const pendingReplayFrame = useRef<object | undefined>(undefined);
  useLayoutEffect(() => {
    committedReplayFrame.current = replayFrame;
    return () => { if (committedReplayFrame.current === replayFrame) committedReplayFrame.current = undefined; };
  });
  const applySavedVersion = async (request: DatasetVersionReplayRequest, isRequestCurrent: () => boolean): Promise<boolean> => {
    const current = () => mounted.current && committedReplayFrame.current === replayFrame &&
      request.workspaceId === workspaceId && isRequestCurrent() && !activeRequestRef.current;
    if (!current() || pendingReplayFrame.current === replayFrame || status.kind === "loading" || activeRequestId ||
        qualityReview || reviewActionInFlight || cancelPending) return false;
    const deny = () => {
      setStatus({ kind: "error", message: "This saved setup cannot be used here. It was not restored; your current setup is unchanged." });
      return false;
    };
    if (sourceLoadStatus !== "ready") return deny();
    const captured = captureDatasetVersionReplayRequest(request.reproduction, request.selection);
    if (!captured || captured.selection.workspaceId !== workspaceId) return deny();
    const selection = captured.selection;
    try {
      const observed = projectDatasetVersionReplaySources(selection.selectedVersion, sourceRows.map(row => ({
        artifactId: row.artifactId, storageKey: row.storageKey, label: row.originalName ?? row.storageKey,
        ...(row.mediaType === undefined ? {} : { mediaType: row.mediaType }),
      })));
      if (!observed || new Set(observed.map(row => row.artifactId)).size !== observed.length) return deny();
      pendingReplayFrame.current = replayFrame;
      const resolved = await readDatasetVersionReplaySources(workspaceId, captured.sources, current,
        (scope, key) => browser.readArtifactDetail({ storageKey: key }, { workspaceId: scope }));
      if (!current()) return false;
      for (const row of observed) {
        const match = resolved.find(source => source.artifactId === row.artifactId);
        if (!match || match.storageKey !== row.storageKey || match.label !== row.label || match.mediaType !== row.mediaType) return deny();
      }
      const context: DatasetVersionReplayContext = {
        workspaceId, selectedVersion: selection.selectedVersion, datasetArtifactKey: selection.datasetArtifactKey,
        requestedVersionId: selection.selectedVersion.versionId, sources: { status: "ready", workspaceId, items: resolved },
      };
      const validated = validateDatasetVersionReplay(captured.reproduction, context);
      if (!validated.ok) return deny();
      const replay = validated.value, recipe = replay.recipe, task = recipe.task, generation = recipe.generation;
      // Thin deliberately has fewer editable settings than Desktop. Rebuild its
      // actual command below and deny the whole request if any meaning differs.
      if (replay.output.format !== "parquet" && replay.output.format !== "jsonl") return deny();
      const taskSettings = {
        taskType: task.taskType,
        labelSet: "labelSet" in task ? task.labelSet?.join(", ") ?? "" : "",
        multiLabel: "multiLabel" in task && task.multiLabel === true,
        extractionStrictSchema: "strictSchema" in task ? task.strictSchema ?? true : true,
        diffusionConceptKind: "conceptKind" in task ? task.conceptKind ?? "subject" : "subject",
        diffusionTriggerToken: "triggerToken" in task ? task.triggerToken ?? "" : "",
        diffusionRegularizationClass: "regularizationClass" in task ? task.regularizationClass ?? "" : "",
        detectionBoxFormat: "boxFormat" in task ? task.boxFormat ?? "coco" : "coco",
        segmentationMaskFormat: "maskFormat" in task ? task.maskFormat ?? "png" : "png",
      };
      const adaptive = {
        chunkSize: recipe.chunking?.chunkSize ?? 1000, chunkOverlap: recipe.chunking?.chunkOverlap ?? 200,
        maxTokensPerChunk: replay.advanced?.content?.maxTokensPerChunk ?? 320,
        topicBoundarySensitivity: replay.advanced?.content?.semanticBoundaryThreshold ?? 0.22,
        maxSourceSpans: replay.advanced?.content?.maxSourceSpans ?? 10000,
        similarityThreshold: replay.advanced?.semantic?.similarityThreshold ?? 0.9,
        ocrEnabled: replay.advanced?.content?.ocrEnabled === true, ocrLanguage: replay.advanced?.content?.ocrLanguage ?? "",
        sourceFormats: resolved.map(source => resolveDatasetPreparationSourceCapability({ fileName: source.label, mediaType: source.mediaType })!.format),
      };
      const model = generation?.model;
      const structured = {
        visualShape: generation?.structuredOutput?.visualShape
          ? JSON.parse(JSON.stringify(generation.structuredOutput.visualShape)) as DatasetPreparationVisualOutputShape
          : createDefaultDatasetPreparationVisualOutputShape(task.taskType, { multiLabel: taskSettings.multiLabel }),
        constrainedDecoding: generation?.structuredOutput?.constrainedDecoding ?? false,
        promptTemplate: generation?.promptTemplate ?? resolveDefaultDatasetPreparationPromptTemplate(task.taskType) ?? "",
        memoryMode: model?.memoryMode ?? "standard",
        localModel: model ? { modelId: model.modelId, device: model.device, torchDtype: model.torchDtype } : undefined,
      };
      const split = { trainRatio: replay.split.trainRatio, validationRatio: replay.split.validationRatio ?? 0, testRatio: replay.split.testRatio };
      const rebuilt = buildCommand([...replay.sourceArtifactIds], JSON.parse(JSON.stringify(replay.preparation)), taskSettings,
        split, replay.output.format, replay.output.naming?.baseName ?? "", replay.quality, structured, adaptive);
      const roundTrip = validateDatasetVersionReplay(JSON.parse(JSON.stringify({
        versionId: replay.versionId, sourceArtifactIds: rebuilt.sourceArtifactIds, lineage: selection.selectedVersion.lineage,
        recipeSnapshot: { recipe: rebuilt.recipe, preparation: rebuilt.preparation, advanced: rebuilt.advanced,
          split: rebuilt.split, output: { format: rebuilt.output.format, naming: rebuilt.output.naming },
          effectiveQualityPolicy: rebuilt.quality?.policy },
      })), context);
      if (!roundTrip.ok || JSON.stringify(roundTrip.value) !== JSON.stringify(replay)) return deny();
      if (!current()) return false;
      committedReplayFrame.current = undefined;
      suppressNextTaskOutputReset.current = taskType !== task.taskType;
      // The classification default adapter also runs after a task/multiLabel
      // change. Preserve the exact validated saved shape for this one commit.
      suppressNextClassificationOutputReset.current = task.taskType === "llm-classification" &&
        (taskType !== task.taskType || multiLabel !== taskSettings.multiLabel);
      setTaskType(task.taskType); setLabelSet(taskSettings.labelSet); setMultiLabel(taskSettings.multiLabel);
      setExtractionStrictSchema(taskSettings.extractionStrictSchema); setDiffusionConceptKind(taskSettings.diffusionConceptKind);
      setDiffusionTriggerToken(taskSettings.diffusionTriggerToken); setDiffusionRegularizationClass(taskSettings.diffusionRegularizationClass);
      setDetectionBoxFormat(taskSettings.detectionBoxFormat); setSegmentationMaskFormat(taskSettings.segmentationMaskFormat);
      setPreparationMethodId(replay.preparation.method); setTextGenerationPrompt(structured.promptTemplate);
      setVisualOutputShape(structured.visualShape); setConstrainedDecodingPreference(structured.constrainedDecoding);
      setLocalInference({ workspaceId, memoryMode: structured.memoryMode, memorySettingsInvalid: false, localModel: structured.localModel });
      setOcrEnabled(adaptive.ocrEnabled); setOcrLanguage(adaptive.ocrLanguage);
      setChunkSize(String(adaptive.chunkSize)); setChunkOverlap(String(adaptive.chunkOverlap));
      setMaxTokensPerChunk(String(adaptive.maxTokensPerChunk)); setTopicBoundarySensitivity(String(adaptive.topicBoundarySensitivity));
      setMaxSourceSpans(String(adaptive.maxSourceSpans)); setSimilarityThreshold(String(adaptive.similarityThreshold));
      setTrainRatio(String(split.trainRatio)); setValidationRatio(String(split.validationRatio)); setTestRatio(String(split.testRatio));
      setOutputFormat(replay.output.format); setOutputBaseName(replay.output.naming?.baseName ?? "");
      setQualityPreset(replay.quality.preset); setRequireLicenseMetadata(replay.quality.requireLicenseMetadata);
      setRequireConsentMetadata(replay.quality.requireConsentMetadata); setIncludeSourceAttribution(replay.quality.includeSourceAttribution);
      const selected = new Set(replay.sourceArtifactIds);
      const restored: PreparationSource[] = resolved.map(source => ({ artifactId: source.artifactId,
        storageKey: source.storageKey, originalName: source.label, mediaType: source.mediaType }));
      setArtifacts([...artifacts.filter(source => !selected.has(source.artifactId)), ...restored]);
      setSourceRows([...sourceRows.filter(source => !selected.has(source.artifactId)), ...restored]);
      setSelectedArtifactIds([...replay.sourceArtifactIds]);
      setResult(undefined); setQualityReview(undefined); setStatus({ kind: "idle" });
      return true;
    } catch { return current() ? deny() : false; }
  };
  const cancelReplay = useDatasetVersionReplayConsumer(replayHandoff, sourceLoadStatus, applySavedVersion);

  const poll = async (requestId: string) => {
    const session = pollingSession.current;
    const current = () => mounted.current && pollingSession.current === session && activeRequestRef.current === requestId;
    while (current()) {
      let task: Awaited<ReturnType<ApiDatasetPreparationClient["read"]>>;
      try { task = await preparation.read({ workspaceId, requestId }); }
      catch {
        if (!current()) return;
        setStatus({ kind: "loading", message: "Task status is temporarily unavailable. The accepted preparation is still being observed." });
        await waitForNextPoll();
        continue;
      }
      if (!current()) return;
      if (task.status === "unknown") {
        setStatus({ kind: "loading", message: "The accepted task could not be confirmed. It is still being observed." });
        await waitForNextPoll();
        continue;
      }
      if (task.status === "queued" || task.status === "running") {
        const progress =
          typeof task.progress?.processed === "number" &&
          typeof task.progress.total === "number"
            ? " (" + task.progress.processed + "/" + task.progress.total + ")"
            : "";
        setStatus({
          kind: "loading",
          message:
            (cancellationNotice.current ?? task.progress?.message ?? "Preparing dataset...") + progress,
        });
        await waitForNextPoll();
        continue;
      }
      if (task.status === "review-required" && (
        !task.result.qualityReport || !task.result.review ||
        task.result.review.state !== "review-required" ||
        task.result.review.reportFingerprint !== task.result.qualityReport.reportFingerprint
      )) {
        setStatus({ kind: "loading", message: "Check results could not be verified. The accepted preparation is still being observed." });
        await waitForNextPoll();
        continue;
      }
      activeRequestRef.current = undefined;
      cancellationNotice.current = undefined;
      cancelRequest.current = undefined;
      setCancelPending(false);
      setActiveRequestId(undefined);
      if (task.status === "review-required") {
        // Review evidence was checked before releasing the accepted task owner.
        if (!task.result.qualityReport) return;
        setQualityReview({
          requestId,
          report: task.result.qualityReport,
          advancedReport: task.result.advancedReport,
        });
        setStatus({ kind: "idle" });
        return;
      }
      if (task.status === "succeeded") {
        setResult(task.result);
        setStatus({ kind: "success", message: "Training dataset is ready." });
        const artifactStorageKey =
          task.result.outputs.local?.dataset?.storage.key;
        if (artifactStorageKey) onPrepared?.(artifactStorageKey);
        return;
      }
      if (task.status === "cancelled") {
        setStatus({ kind: "idle", message: "Dataset preparation stopped." });
        return;
      }
      setStatus({
        kind: "error",
        memoryNotification: task.status === "failed" && task.error.code === "generation_insufficient_resources",
        message:
          task.status === "failed"
            ? task.error.code === "generation_insufficient_resources"
              ? getDatasetPreparationMemoryFailureMessage(task.error.memoryShortfall)
              : task.error.message
            : "Dataset preparation could not be found. Start it again.",
      });
      return;
    }
  };

  const start = async () => {
    if (!mounted.current || startingRef.current || activeRequestRef.current || qualityReviewRef.current || reviewActionRef.current) return;
    committedReplayFrame.current = undefined;
    cancelReplay();
    if (sourceLoadStatus !== "ready") {
      setStatus({ kind: "error", message: "Wait for the current source files to load, or retry the source list." });
      return;
    }
    const session = pollingSession.current;
    const parsed = [trainRatio, validationRatio, testRatio].map(Number);
    const saveNameError = validateDatasetPreparationSaveName(outputBaseName);
    if (saveNameError) {
      setStatus({ kind: "error", message: saveNameError });
      return;
    }
    if (!preparationPlan) {
      setStatus({
        kind: "error",
        message:
          preparationResolution.status === "unsupported"
            ? preparationResolution.message
            : "Choose at least one compatible source file.",
      });
      return;
    }
    if (
      preparationPlan.generationMode !== "none" &&
      !outputShapeCompilation.ok
    ) {
      setStatus({
        kind: "error",
        message:
          outputShapeCompilation.diagnostics[0]?.message ??
          "Review the generated output fields before continuing.",
      });
      return;
    }
    if (preparationPlan.generationMode !== "none" && constrainedDecodingEnabled && !constrainedDecodingAvailable) {
      setStatus({ kind: "error", message: "Checked JSON output is unavailable. Start a supported runtime or turn off the checked output option before retrying." });
      return;
    }
    if (
      parsed.some((value) => !Number.isFinite(value) || value < 0) ||
      Math.abs(parsed[0] + parsed[1] + parsed[2] - 1) > 0.000001
    ) {
      setStatus({
        kind: "error",
        message: "Training, validation, and test shares must add up to 1.",
      });
      return;
    }
    const ocr = resolveDatasetPreparationOcrChoice({
      enabled: ocrEnabled, language: ocrLanguage, method: preparationPlan.method,
      sourceCount: selectedArtifactIds.length,
      sourceFormats: selectedSourceCapabilities.map((source) => source.format),
    });
    if (ocr.ok === false) {
      setStatus({ kind: "error", message: ocr.message });
      return;
    }
    const adaptiveValues = {
      ocrEnabled, ocrLanguage,
      sourceFormats: selectedSourceCapabilities.map((source) => source.format),
      chunkSize: Number(chunkSize),
      chunkOverlap: Number(chunkOverlap),
      maxTokensPerChunk: Number(maxTokensPerChunk),
      topicBoundarySensitivity: Number(topicBoundarySensitivity),
      maxSourceSpans: Number(maxSourceSpans),
      similarityThreshold: Number(similarityThreshold),
    };
    if (
      preparationPlan.method === "fixed-length" &&
      (!Number.isInteger(adaptiveValues.chunkSize) ||
        adaptiveValues.chunkSize < 1 ||
        !Number.isInteger(adaptiveValues.chunkOverlap) ||
        adaptiveValues.chunkOverlap < 0 ||
        adaptiveValues.chunkOverlap >= adaptiveValues.chunkSize)
    ) {
      setStatus({
        kind: "error",
        message:
          "Section length must be a positive whole number, and overlap must be smaller.",
      });
      return;
    }
    if (
      (preparationPlan.method === "topic-aware" ||
        preparationPlan.method === "structure-aware") &&
      (!Number.isInteger(adaptiveValues.maxTokensPerChunk) ||
        adaptiveValues.maxTokensPerChunk < 32 ||
        !Number.isInteger(adaptiveValues.maxSourceSpans) ||
        adaptiveValues.maxSourceSpans < 1 ||
        adaptiveValues.similarityThreshold <= 0 ||
        adaptiveValues.similarityThreshold > 1 ||
        (preparationPlan.method === "topic-aware" &&
          (adaptiveValues.topicBoundarySensitivity <= 0 ||
            adaptiveValues.topicBoundarySensitivity >= 1)))
    ) {
      setStatus({
        kind: "error",
        message:
          "Review the selected method's advanced limits before continuing.",
      });
      return;
    }
    if (preparationPlan.generationMode !== "none" && (localInference.workspaceId !== workspaceId || localInference.memorySettingsInvalid)) {
      setStatus({ kind: "error", message: "Saved local inference settings are unsupported. Choose a valid memory mode and review the model, device and precision before continuing." });
      return;
    }
    if (preparationPlan.generationMode !== "none" && localInference.localModel !== undefined && !localInference.localModel.modelId.trim()) {
      setStatus({ kind: "error", message: "Enter a local generation model identifier before continuing." });
      return;
    }
    if (preparationPlan.generationMode !== "none" && localInference.memoryMode === "offload-v1" && !lowMemoryAvailable) {
      setStatus({ kind: "error", message: "Optional low-memory inference is unavailable in the current worker. Choose Standard or reconnect a supported runtime." });
      return;
    }
    if (preparationPlan.generationMode !== "none" && localInference.memoryMode === "offload-v1"
      && (generationModel.device !== "cpu" && generationModel.device !== "cuda" || !["float32", "float16", "bfloat16"].includes(generationModel.torchDtype ?? "auto"))) {
      setStatus({ kind: "error", message: "Optional low-memory inference requires an explicit CPU or CUDA device and precision." });
      return;
    }
    setResult(undefined);
    setQualityReview(undefined);
    setStatus({ kind: "loading", message: "Starting dataset preparation..." });
    startingRef.current = true;
    try {
      const started = await preparation.start({
        workspaceId,
        command: buildCommand(
          selectedArtifactIds,
          preparationPlan,
          {
            taskType,
            labelSet,
            multiLabel,
            extractionStrictSchema,
            diffusionConceptKind,
            diffusionTriggerToken,
            diffusionRegularizationClass,
            detectionBoxFormat,
            segmentationMaskFormat,
          },
          {
            trainRatio: parsed[0],
            validationRatio: parsed[1],
            testRatio: parsed[2],
          },
          outputFormat,
          outputBaseName,
          {
            preset: qualityPreset,
            requireLicenseMetadata,
            requireConsentMetadata,
            includeSourceAttribution,
          },
          {
            visualShape: visualOutputShape,
            constrainedDecoding: constrainedDecodingEnabled,
            promptTemplate: textGenerationPrompt,
            memoryMode: localInference.memoryMode,
            localModel: localInference.localModel,
          },
          adaptiveValues,
        ),
      });
      if (!mounted.current || pollingSession.current !== session) return;
      cancelRequest.current = undefined;
      setCancelPending(false);
      activeRequestRef.current = started.requestId;
      cancellationNotice.current = undefined;
      setActiveRequestId(started.requestId);
      await poll(started.requestId);
    } catch (error) {
      if (mounted.current && pollingSession.current === session) {
        activeRequestRef.current = undefined;
        setActiveRequestId(undefined);
        const failure = error as { code?: unknown; details?: { memoryShortfall?: unknown } } | undefined;
        const memoryFailure = failure?.code === "generation_insufficient_resources";
        setStatus({
          kind: "error",
          memoryNotification: memoryFailure,
          message:
            memoryFailure
              ? getDatasetPreparationMemoryFailureMessage(failure?.details?.memoryShortfall)
              : error instanceof DatasetPresentationError
              ? error.message
              : "Dataset preparation could not be started.",
        });
      }
    } finally {
      if (mounted.current && pollingSession.current === session) startingRef.current = false;
    }
  };

  const cancel = async () => {
    if (!activeRequestId || cancelRequest.current) return;
    const requestId = activeRequestId;
    const session = pollingSession.current;
    const current = () => mounted.current && pollingSession.current === session && activeRequestRef.current === requestId;
    const token = {};
    cancelRequest.current = token;
    setCancelPending(true);
    cancellationNotice.current = "Requesting cancellation; dataset preparation is still being observed...";
    setStatus({ kind: "loading", message: cancellationNotice.current });
    try {
      const response = await preparation.cancel({ workspaceId, requestId });
      if (!current()) return;
      cancellationNotice.current = response?.requestId === requestId && response.cancelled === true && response.status === "cancelled"
        ? "Cancellation acknowledged; waiting for final task state..."
        : "Cancellation is not confirmed. Dataset preparation is still being observed.";
      setStatus({ kind: "loading", message: cancellationNotice.current });
    } catch {
      if (!current()) return;
      cancellationNotice.current = "Cancellation could not be confirmed. Dataset preparation is still being observed.";
      setStatus({ kind: "loading", message: cancellationNotice.current });
    } finally {
      if (cancelRequest.current === token) {
        cancelRequest.current = undefined;
        if (mounted.current && pollingSession.current === session) setCancelPending(false);
      }
    }
  };

  const approveReview = async () => {
    const review = qualityReviewRef.current;
    if (!mounted.current || !review || reviewActionRef.current) return;
    const saveNameError = validateDatasetPreparationSaveName(outputBaseName);
    if (saveNameError) {
      setStatus({ kind: "error", message: saveNameError });
      return;
    }
    setReviewActionInFlight(true);
    try {
      const approved = await preparation.approve({
        workspaceId,
        requestId: review.requestId,
        reportFingerprint: review.report.reportFingerprint,
        outputBaseName,
      });
      setResult(approved.result);
      setQualityReview(undefined);
      setStatus({ kind: "success", message: "Training dataset is ready." });
      const artifactStorageKey =
        approved.result.outputs.local?.dataset?.storage.key;
      if (artifactStorageKey) onPrepared?.(artifactStorageKey);
    } catch (error) {
      setStatus({
        kind: "error",
        message:
          error instanceof DatasetPresentationError
            ? error.message
            : "The reviewed dataset could not be saved.",
      });
    } finally {
      setReviewActionInFlight(false);
    }
  };

  const discardReview = async () => {
    const review = qualityReviewRef.current;
    if (!mounted.current || !review || reviewActionRef.current) return;
    setReviewActionInFlight(true);
    try {
      const response = await preparation.cancel({
        workspaceId,
        requestId: review.requestId,
      });
      if (response?.requestId !== review.requestId || response.cancelled !== true || response.status !== "cancelled") {
        setStatus({ kind: "error", message: "Discard could not be confirmed. The quality review is retained." });
        return;
      }
      setQualityReview(undefined);
      setStatus({ kind: "idle" });
    } catch {
      setStatus({
        kind: "error",
        message: "The review could not be discarded. Try again.",
      });
    } finally {
      setReviewActionInFlight(false);
    }
  };

  const toggleArtifact = (artifactId: string) => {
    setSelectedArtifactIds((current) =>
      current.includes(artifactId)
        ? current.filter((candidate) => candidate !== artifactId)
        : [...current, artifactId],
    );
  };

  return (
    <section className="ui-panel ui-panel--elevated ui-panel--sectioned data-preparation"
      onInputCapture={cancelReplay} onChangeCapture={cancelReplay} onClickCapture={cancelReplay}>
      <div className="ui-panel__section-body ui-stack ui-stack--sm">
        <WorkflowSequence ariaLabel="Dataset preparation workflow">
          <WorkflowStep
            title="Add data"
            description="Choose the training goal first, then select compatible existing datasets or source material."
          >
            <label className="ui-stack ui-stack--sm">
              <span id={trainingGoalCaptionId}>Training goal</span>
              <select
                className="ui-input"
                aria-labelledby={trainingGoalCaptionId}
                aria-describedby={trainingGoalHelpId}
                value={taskType}
                disabled={status.kind === "loading"}
                onChange={(event) => {
                  setTaskType(event.target.value as DatasetPreparationTaskType);
                  setSelectedArtifactIds([]);
                  setPreparationMethodId(undefined);
                  setOcrEnabled(false);
                  setOcrLanguage("");
                }}
              >
                {DATASET_PREPARATION_TASK_OPTIONS.map((option) => (
                  <option key={option.taskType} value={option.taskType}>
                    {option.label}
                  </option>
                ))}
              </select>
              <small id={trainingGoalHelpId} className="ui-text-muted">{taskOption.description}</small>
            </label>
            {sourceLoadStatus === "loading" ? (
              <p role="status">Loading source files…</p>
            ) : sourceLoadStatus === "failed" ? (
              <div><p role="status">Source files could not be loaded. Try again.</p>
                <button type="button" className="ui-button" disabled={status.kind === "loading"} onClick={() => setSourceRefresh(value => value + 1)}>Retry source files</button>
              </div>
            ) : availableArtifacts.length === 0 ? (
              <p className="ui-text-muted">
                Add a compatible dataset or source file in Artifact Ingestion
                first.
              </p>
            ) : (
              <div className="ui-stack ui-stack--sm">
                {availableArtifacts.map((artifact) => (
                  <label key={artifact.artifactId}>
                    <input
                      type="checkbox"
                      checked={selectedArtifactIds.includes(
                        artifact.artifactId,
                      )}
                      disabled={status.kind === "loading"}
                      onChange={() => toggleArtifact(artifact.artifactId)}
                    />{" "}
                    {artifact.originalName ?? artifact.storageKey}
                  </label>
                ))}
              </div>
            )}
          </WorkflowStep>
          <WorkflowStep
            title="Check data"
            description="Choose how carefully examples are checked before review."
          >
            <strong>
              {preparationResolution.status === "ready"
                ? "Ready to prepare"
                : preparationResolution.status === "unsupported"
                  ? "Selection needs attention"
                  : "Choose at least one source file"}
            </strong>
            <p className="ui-text-muted">
              {preparationResolution.message}
              {preparationResolution.action
                ? ` ${preparationResolution.action}`
                : ""}
            </p>
            <p>
              <strong>What is checked:</strong> {inspectionCopy.checked}
            </p>
            <p className="ui-text-muted">
              <strong>Important limit:</strong> {inspectionCopy.limitation}
            </p>
            <p className="ui-text-muted">
              Every accepted training example must remain linked to its source.
            </p>
            <label className="ui-stack ui-stack--sm">
              <span>Data checks</span>
              <select
                className="ui-input"
                value={qualityPreset}
                disabled={status.kind === "loading"}
                onChange={(event) =>
                  setQualityPreset(event.target.value as DatasetQualityPreset)
                }
              >
                <option value="recommended">Standard</option>
                <option value="strict">Strict</option>
              </select>
              <small className="ui-text-muted">
                {qualityPreset === "strict"
                  ? "Completes all standard checks, but uses narrower text-length limits and searches more broadly for similar examples. It may set aside more data for review."
                  : "Checks task fields, source links, duplicates, common personal-data and credential-like text patterns, and split safety."}
              </small>
            </label>
            <details>
              <summary>Advanced data rules</summary>
              <div className="ui-stack ui-stack--sm">
                <label>
                  <input
                    type="checkbox"
                    checked={requireLicenseMetadata}
                    disabled={status.kind === "loading"}
                    onChange={(event) =>
                      setRequireLicenseMetadata(event.target.checked)
                    }
                  />{" "}
                  Require license information for every training example
                </label>
                <small className="ui-text-muted">
                  The source record must identify the license that allows the
                  example to be used.
                </small>
                <label>
                  <input
                    type="checkbox"
                    checked={requireConsentMetadata}
                    disabled={status.kind === "loading"}
                    onChange={(event) =>
                      setRequireConsentMetadata(event.target.checked)
                    }
                  />{" "}
                  Require consent information for every training example
                </label>
                <small className="ui-text-muted">
                  The source record must identify the permission or consent
                  basis when the material requires it.
                </small>
                <label>
                  <input
                    type="checkbox"
                    checked={includeSourceAttribution}
                    disabled={status.kind === "loading"}
                    onChange={(event) =>
                      setIncludeSourceAttribution(event.target.checked)
                    }
                  />{" "}
                  Include source attribution with each example
                </label>
                <small className="ui-text-muted">
                  Adds the source ID and any available source name, public link,
                  author, and license beside every saved example.
                </small>
              </div>
            </details>
          </WorkflowStep>
          <WorkflowStep
            title="Prepare dataset"
            description="The available preparation method and advanced settings adapt to the selected goal and source role."
          >
            {preparationResolution.inputIntent ? (
              <section className="ui-stack ui-stack--sm" role="status">
                <strong>
                  {
                    getDatasetPreparationIntentCopy(
                      preparationResolution.inputIntent,
                    ).label
                  }
                </strong>
                <p className="ui-text-muted">
                  {
                    getDatasetPreparationIntentCopy(
                      preparationResolution.inputIntent,
                    ).description
                  }
                </p>
              </section>
            ) : null}
            {preparationResolution.methods.length > 1 ? (
              <label className="ui-stack ui-stack--sm">
                <span id={preparationMethodCaptionId}>Preparation method</span>
                <select
                  className="ui-input"
                  aria-labelledby={preparationMethodCaptionId}
                  aria-describedby={preparationMethodHelpId}
                  value={effectivePreparationMethodId}
                  disabled={status.kind === "loading"}
                  onChange={(event) => {
                    setPreparationMethodId(event.target.value as DatasetPreparationMethodId);
                    setOcrEnabled(false);
                  }}
                >
                  {preparationResolution.methods.map((option) => (
                    <option key={option.id} value={option.id}>
                      {getDatasetPreparationMethodCopy(option.id).label}
                    </option>
                  ))}
                </select>
                <small id={preparationMethodHelpId} className="ui-text-muted">
                  {effectivePreparationMethodId
                    ? getDatasetPreparationMethodCopy(
                        effectivePreparationMethodId,
                      ).description
                    : ""}
                </small>
              </label>
            ) : preparationMethod ? (
              <section className="ui-stack ui-stack--sm">
                <strong>
                  {getDatasetPreparationMethodCopy(preparationMethod.id).label}
                </strong>
                <p className="ui-text-muted">
                  {
                    getDatasetPreparationMethodCopy(preparationMethod.id)
                      .description
                  }
                </p>
              </section>
            ) : null}
            {preparationPlan && preparationPlan.generationMode !== "none" ? (
              <p className="ui-text-muted">
                A task-specific local model creates candidate examples. The
                candidates are checked and require review before saving.
              </p>
            ) : null}
            {preparationPlan?.method === "structure-aware" || ocrEnabled ? (
              <DatasetPreparationOcrSettings
                enabled={ocrEnabled} language={ocrLanguage}
                eligible={preparationPlan?.method === "structure-aware" && selectedArtifactIds.length > 0 &&
                  selectedSourceCapabilities.length === selectedArtifactIds.length &&
                  selectedSourceCapabilities.every((source) => source.format === "pdf")}
                busy={status.kind === "loading"}
                onEnabledChange={setOcrEnabled} onLanguageChange={setOcrLanguage}
              />
            ) : null}
            {taskType === "llm-classification" ||
            taskType === "vision-classification" ||
            taskType === "vision-detection" ||
            taskType === "vision-segmentation" ? (
              <div className="ui-stack ui-stack--sm">
                <label className="ui-label" htmlFor={allowedLabelsId}>Allowed labels</label>
                <input
                  id={allowedLabelsId}
                  aria-describedby={allowedLabelsHelpId}
                  className="ui-input"
                  value={labelSet}
                  disabled={status.kind === "loading"}
                  placeholder="billing, account help, bug report"
                  onChange={(event) => setLabelSet(event.target.value)}
                />
                <small id={allowedLabelsHelpId} className="ui-text-muted">
                  Optional comma-separated labels. When supplied, other labels
                  are set aside for review.
                </small>
              </div>
            ) : null}
            {taskType === "llm-classification" ? (
              <label>
                <input
                  type="checkbox"
                  checked={multiLabel}
                  disabled={status.kind === "loading"}
                  onChange={(event) => setMultiLabel(event.target.checked)}
                />{" "}
                Allow more than one label per example
              </label>
            ) : null}
            {taskType === "llm-extraction" ? (
              <label>
                <input
                  type="checkbox"
                  checked={extractionStrictSchema}
                  disabled={status.kind === "loading"}
                  onChange={(event) =>
                    setExtractionStrictSchema(event.target.checked)
                  }
                />{" "}
                Require every extracted result to match the saved field layout
              </label>
            ) : null}
            {taskType === "diffusion-lora" ? (
              <div className="ui-grid ui-grid--two">
                <label>
                  What the images teach
                  <select
                    className="ui-input"
                    value={diffusionConceptKind}
                    disabled={status.kind === "loading"}
                    onChange={(event) =>
                      setDiffusionConceptKind(
                        event.target.value as "subject" | "style" | "concept",
                      )
                    }
                  >
                    <option value="subject">Subject</option>
                    <option value="style">Style</option>
                    <option value="concept">Concept</option>
                  </select>
                </label>
                <label>
                  Optional trigger word
                  <input
                    className="ui-input"
                    value={diffusionTriggerToken}
                    disabled={status.kind === "loading"}
                    onChange={(event) =>
                      setDiffusionTriggerToken(event.target.value)
                    }
                  />
                </label>
                <label>
                  Optional general class
                  <input
                    className="ui-input"
                    value={diffusionRegularizationClass}
                    disabled={status.kind === "loading"}
                    onChange={(event) =>
                      setDiffusionRegularizationClass(event.target.value)
                    }
                  />
                </label>
              </div>
            ) : null}
            {taskType === "vision-detection" ? (
              <label>
                Box format
                <select
                  className="ui-input"
                  value={detectionBoxFormat}
                  disabled={status.kind === "loading"}
                  onChange={(event) =>
                    setDetectionBoxFormat(
                      event.target.value as "coco" | "xyxy" | "xywh",
                    )
                  }
                >
                  <option value="coco">COCO</option>
                  <option value="xyxy">Corner coordinates</option>
                  <option value="xywh">Position, width, and height</option>
                </select>
              </label>
            ) : null}
            {taskType === "vision-segmentation" ? (
              <label>
                Mask format
                <select
                  className="ui-input"
                  value={segmentationMaskFormat}
                  disabled={status.kind === "loading"}
                  onChange={(event) =>
                    setSegmentationMaskFormat(
                      event.target.value as "png" | "coco-rle" | "polygon",
                    )
                  }
                >
                  <option value="png">PNG mask</option>
                  <option value="coco-rle">COCO run-length data</option>
                  <option value="polygon">Polygon points</option>
                </select>
              </label>
            ) : null}
            {preparationPlan && preparationPlan.generationMode !== "none" ? (
              <section className="ui-stack ui-stack--sm">
                <h3>Generation prompt</h3>
                <label className="ui-stack ui-stack--sm">
                  <span>Local generation model</span>
                  <input className="ui-input" value={generationModel.modelId ?? ""} disabled={status.kind === "loading"}
                    onChange={(event) => setLocalInference((current) => ({ ...current, localModel: { ...current.localModel, modelId: event.target.value } }))} />
                </label>
                <label className="ui-stack ui-stack--sm">
                  <span>Model device</span>
                  <select className="ui-input" value={generationModel.device ?? "auto"} disabled={status.kind === "loading"}
                    onChange={(event) => setLocalInference((current) => ({ ...current, localModel: { modelId: generationModel.modelId ?? "", ...current.localModel, device: event.target.value as "auto" | "cpu" | "cuda" } }))}>
                    <option value="auto">Auto</option><option value="cpu">CPU</option><option value="cuda">CUDA</option>
                  </select>
                </label>
                <label className="ui-stack ui-stack--sm">
                  <span>Torch dtype</span>
                  <select className="ui-input" value={generationModel.torchDtype ?? "auto"} disabled={status.kind === "loading"}
                    onChange={(event) => setLocalInference((current) => ({ ...current, localModel: { modelId: generationModel.modelId ?? "", ...current.localModel, torchDtype: event.target.value as "auto" | "float16" | "bfloat16" | "float32" } }))}>
                    <option value="auto">Auto</option><option value="float32">float32</option><option value="bfloat16">bfloat16</option><option value="float16">float16</option>
                  </select>
                </label>
                <label className="ui-stack ui-stack--sm">
                  <span>Model memory mode</span>
                  <select className="ui-input" value={localInference.memoryMode} disabled={status.kind === "loading"}
                    onChange={(event) => setLocalInference((current) => ({ ...current, memoryMode: event.target.value as DatasetPreparationMemoryMode, memorySettingsInvalid: false }))}>
                    <option value="standard">Standard</option>
                    <option value="offload-v1" disabled={!lowMemoryAvailable}>Optional low-memory (offload v1)</option>
                  </select>
                  <small className="ui-text-muted">Optional mode limits weight placement to 1 GiB RAM and 2 GiB VRAM with up to 12 GiB of private disk staging. These are not process-memory limits. Disk transfers can make generation slower. Select CPU or CUDA and an explicit precision; unsupported models or insufficient resources fail safely. Memory overflow is disabled for this profile.</small>
                  <small className="ui-text-muted">Initial support covers native Qwen2/Qwen2.5 text models and the standard Qwen2.5 chat template.</small>
                  {!lowMemoryAvailable ? <small role="status">Optional low-memory inference is unavailable in the current worker.</small> : null}
                  {localInference.memorySettingsInvalid ? <small role="alert">Saved local inference settings are unsupported. Choose a valid memory mode and review the model, device and precision.</small> : null}
                </label>
                <label className="ui-stack ui-stack--sm">
                  <span>System prompt instructions</span>
                  <textarea
                    className="ui-input"
                    value={textGenerationPrompt}
                    disabled={status.kind === "loading"}
                    onChange={(event) =>
                      setTextGenerationPrompt(event.target.value)
                    }
                    rows={6}
                  />
                </label>
                <small className="ui-text-muted">
                  Tell the local model what to create and how to use the source.
                  Configure the exact output fields below; Instruction is copied
                  exactly, and Context is attached unchanged from the source
                  section. Built-in safety, source-grounding, and JSON-only
                  rules still apply.
                </small>
                <DatasetPreparationOutputShapeEditor
                  idPrefix="thin-dataset-preparation-output"
                  taskType={taskType}
                  shape={visualOutputShape}
                  outputFormat={outputFormat}
                  allowedLabels={splitLabels(labelSet)}
                  multiLabel={multiLabel}
                  includeSourceAttribution={includeSourceAttribution}
                  disabled={status.kind === "loading"}
                  onChange={setVisualOutputShape}
                />
                <label>
                  <input
                    type="checkbox"
                    checked={constrainedDecodingEnabled}
                    disabled={
                      status.kind === "loading" || !outputShapeCompilation.ok || (!constrainedDecodingAvailable && !constrainedDecodingEnabled)
                    }
                    onChange={(event) =>
                      setConstrainedDecodingPreference(event.target.checked)
                    }
                  />{" "}
                  Keep generated JSON well structured
                </label>
                <small className="ui-text-muted">
                  When enabled, the local model follows the field layout while
                  it writes each example.{" "}
                  {constrainedJsonRecommendationCopy(
                    constrainedJsonResolution.recommendationReason,
                  )}
                </small>
              </section>
            ) : null}
            <details>
              <summary>Advanced settings</summary>
              <div className="ui-grid ui-grid--two">
                {preparationPlan?.method === "fixed-length" ? (
                  <>
                    <label>
                      Section length
                      <input
                        className="ui-input"
                        value={chunkSize}
                        disabled={status.kind === "loading"}
                        onChange={(event) => setChunkSize(event.target.value)}
                      />
                    </label>
                    <label>
                      Overlap between sections
                      <input
                        className="ui-input"
                        value={chunkOverlap}
                        disabled={status.kind === "loading"}
                        onChange={(event) =>
                          setChunkOverlap(event.target.value)
                        }
                      />
                    </label>
                  </>
                ) : null}
                {preparationPlan?.method === "topic-aware" ||
                preparationPlan?.method === "structure-aware" ? (
                  <>
                    <label>
                      Maximum section length
                      <input
                        className="ui-input"
                        value={maxTokensPerChunk}
                        disabled={status.kind === "loading"}
                        onChange={(event) =>
                          setMaxTokensPerChunk(event.target.value)
                        }
                      />
                    </label>
                    <label>
                      Maximum source sections
                      <input
                        className="ui-input"
                        value={maxSourceSpans}
                        disabled={status.kind === "loading"}
                        onChange={(event) =>
                          setMaxSourceSpans(event.target.value)
                        }
                      />
                    </label>
                    <label>
                      Similar-example threshold
                      <input
                        className="ui-input"
                        value={similarityThreshold}
                        disabled={status.kind === "loading"}
                        onChange={(event) =>
                          setSimilarityThreshold(event.target.value)
                        }
                      />
                    </label>
                  </>
                ) : null}
                {preparationPlan?.method === "topic-aware" ? (
                  <label>
                    Topic-change sensitivity
                    <input
                      className="ui-input"
                      value={topicBoundarySensitivity}
                      disabled={status.kind === "loading"}
                      onChange={(event) =>
                        setTopicBoundarySensitivity(event.target.value)
                      }
                    />
                  </label>
                ) : null}
                <label>
                  Training share
                  <input
                    className="ui-input"
                    value={trainRatio}
                    disabled={status.kind === "loading"}
                    onChange={(event) => setTrainRatio(event.target.value)}
                  />
                </label>
                <label>
                  Validation share
                  <input
                    className="ui-input"
                    value={validationRatio}
                    disabled={status.kind === "loading"}
                    onChange={(event) => setValidationRatio(event.target.value)}
                  />
                </label>
                <label>
                  Test share
                  <input
                    className="ui-input"
                    value={testRatio}
                    disabled={status.kind === "loading"}
                    onChange={(event) => setTestRatio(event.target.value)}
                  />
                </label>
                <label>
                  Saved file format
                  <select
                    className="ui-input"
                    value={outputFormat}
                    disabled={status.kind === "loading"}
                    onChange={(event) =>
                      setOutputFormat(event.target.value as "parquet" | "jsonl")
                    }
                  >
                    <option value="parquet">Parquet</option>
                    <option value="jsonl">JSON Lines</option>
                  </select>
                </label>
              </div>
            </details>
          </WorkflowStep>
          <WorkflowStep
            title="Review and create"
            description={`Review the checks, then create the ${taskOption.label.toLowerCase()} dataset.`}
          >
            {qualityReview ? (
              <section
                className="ui-stack ui-stack--sm"
                aria-labelledby="thin-dataset-quality-review-title"
              >
                <h3 id="thin-dataset-quality-review-title">Check results</h3>
                <strong role="status">
                  {qualityStatusLabel(qualityReview.report.status)}
                </strong>
                <dl className="ui-grid ui-grid--two">
                  <dt>Examples checked</dt>
                  <dd>{qualityReview.report.counts.inputRows}</dd>
                  <dt>Examples ready</dt>
                  <dd>
                    <button
                      className="dataset-review__report-line"
                      type="button"
                      disabled={qualityReview.report.counts.acceptedRows === 0}
                      onClick={() => {
                        const line = qualityReviewLines.find(
                          (item) => item.id === "ready",
                        );
                        if (line) void openQualityReviewLine(line);
                      }}
                    >
                      <span>Open ready examples</span>
                      <span>{qualityReview.report.counts.acceptedRows}</span>
                    </button>
                  </dd>
                  <dt>Examples set aside</dt>
                  <dd>
                    <button
                      className="dataset-review__report-line"
                      type="button"
                      disabled={
                        qualityReview.report.counts.quarantinedRows === 0
                      }
                      onClick={() => {
                        const line = qualityReviewLines.find(
                          (item) => item.id === "set-aside",
                        );
                        if (line) void openQualityReviewLine(line);
                      }}
                    >
                      <span>Open set-aside examples</span>
                      <span>{qualityReview.report.counts.quarantinedRows}</span>
                    </button>
                  </dd>
                </dl>
                {qualityReview.report.inspection ? (
                  <div className="ui-stack ui-stack--sm">
                    <strong>Inspection coverage</strong>
                    <p className="ui-text-muted">
                      Checked:{" "}
                      {qualityReview.report.inspection.checkedSurfaces.join(
                        ", ",
                      )}
                      .
                    </p>
                    {qualityReview.report.inspection.limitations.map(
                      (limitation) => (
                        <p className="ui-text-muted" key={limitation}>
                          {limitation}
                        </p>
                      ),
                    )}
                  </div>
                ) : null}
                {qualityReview.advancedReport ? (
                  <section
                    className="ui-stack ui-stack--sm"
                    aria-labelledby="thin-dataset-advanced-review-title"
                  >
                    <h4 id="thin-dataset-advanced-review-title">
                      Preparation checks
                    </h4>
                    <dl className="ui-grid ui-grid--two">
                      {qualityReview.advancedReport.content ? (
                        <DatasetPreparationTextReadingChecks content={qualityReview.advancedReport.content} />
                      ) : null}
                      {qualityReview.advancedReport.semantic ? (
                        <>
                          <dt>Related examples set aside</dt>
                          <dd>
                            {
                              qualityReview.advancedReport.semantic
                                .duplicateRowCount
                            }
                          </dd>
                          <dt>Source coverage</dt>
                          <dd>
                            {Math.round(
                              qualityReview.advancedReport.semantic
                                .coverageScore * 100,
                            )}
                            %
                          </dd>
                          <dt>Useful contrast suggestions</dt>
                          <dd>
                            {
                              qualityReview.advancedReport.semantic
                                .hardNegativeRecommendationCount
                            }
                          </dd>
                        </>
                      ) : null}
                      {qualityReview.advancedReport.synthetic ? (
                        <>
                          <dt>Generated examples checked</dt>
                          <dd>
                            {
                              qualityReview.advancedReport.synthetic
                                .generatedCandidateCount
                            }
                          </dd>
                          <dt>Generated examples ready</dt>
                          <dd>
                            {
                              qualityReview.advancedReport.synthetic
                                .admittedCandidateCount
                            }
                          </dd>
                          <dt>Generated examples set aside</dt>
                          <dd>
                            {
                              qualityReview.advancedReport.synthetic
                                .quarantinedCandidateCount
                            }
                          </dd>
                          <dt>Source support</dt>
                          <dd>
                            {Math.round(
                              qualityReview.advancedReport.synthetic
                                .meanGroundingScore * 100,
                            )}
                            %
                          </dd>
                        </>
                      ) : null}
                    </dl>
                  </section>
                ) : null}
                {Object.keys(qualityReview.report.reasonCounts).length > 0 ? (
                  <ul>
                    {Object.entries(qualityReview.report.reasonCounts).map(
                      ([reason, count]) => (
                        <li key={reason}>
                          <button
                            className="dataset-review__report-line"
                            type="button"
                            onClick={() => {
                              const line = qualityReviewLines.find(
                                (item) => item.id === `reason:${reason}`,
                              );
                              if (line) void openQualityReviewLine(line);
                            }}
                          >
                            <span>
                              {QUALITY_REASON_LABELS[reason] ??
                                "Other data issue"}
                            </span>
                            <span>{count}</span>
                          </button>
                        </li>
                      ),
                    )}
                  </ul>
                ) : (
                  <p className="ui-text-muted">
                    No examples were set aside by the selected checks.
                  </p>
                )}
                {qualityReview.report.samples.length > 0 ? (
                  <details>
                    <summary>Advanced details</summary>
                    <p className="ui-text-muted">
                      These short examples are limited and cleaned to avoid
                      showing source values.
                    </p>
                    <ul>
                      {qualityReview.report.samples.map((sample) => (
                        <li
                          key={`${sample.sourceArtifactId}:${sample.sourceRowIndex}:${sample.reasonCodes.join(",")}`}
                        >
                          {sample.summary}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
                <div className="dataset-preparation__approval-controls ui-stack ui-stack--sm">
                  <label className="ui-stack ui-stack--sm">
                    <span>Dataset save name (optional)</span>
                    <input
                      className="ui-input"
                      value={outputBaseName}
                      maxLength={DATASET_PREPARATION_SAVE_NAME_MAX_LENGTH}
                      disabled={reviewActionInFlight}
                      placeholder="customer-support-training"
                      onChange={(event) =>
                        setOutputBaseName(event.target.value)
                      }
                    />
                    <span className="ui-text-muted">
                      Choose a meaningful file name. The selected format adds
                      the file extension automatically.
                    </span>
                  </label>
                  <p className="ui-text-muted">
                    Approve and save includes the complete set of ready
                    examples.
                  </p>
                  <div className="dataset-preparation__actions ui-workflow__actions">
                    <button
                      className="ui-button"
                      type="button"
                      disabled={reviewActionInFlight}
                      onClick={() => void approveReview()}
                    >
                      {reviewActionInFlight
                        ? "Saving..."
                        : "Approve and save dataset"}
                    </button>
                    <button
                      className="ui-button"
                      type="button"
                      disabled={reviewActionInFlight}
                      onClick={() => void discardReview()}
                    >
                      Discard dataset
                    </button>
                  </div>
                </div>
              </section>
            ) : null}
            <button
              className="ui-button"
              type="button"
              disabled={
                selectedArtifactIds.length === 0 ||
                !preparationPlan ||
                status.kind === "loading" ||
                qualityReview !== undefined
              }
              onClick={() => void start()}
            >
              {status.kind === "loading"
                ? "Preparing..."
                : "Run checks and prepare"}
            </button>
            {activeRequestId ? (
              <button
                className="ui-button"
                type="button"
                disabled={cancelPending}
                onClick={() => void cancel()}
              >
                Stop preparation
              </button>
            ) : null}
          </WorkflowStep>
        </WorkflowSequence>

        {status.message && status.kind !== "success" && !(status.kind === "error" && status.memoryNotification) ? (
          <p role={status.kind === "error" ? "alert" : "status"}>
            {status.message}
          </p>
        ) : null}
        <TransientNotificationPublisher
          message={status.kind === "success" || status.kind === "error" && status.memoryNotification ? status.message : undefined}
          title={status.kind === "error" ? "Model needs more memory" : "Dataset preparation"}
          tone={status.kind === "error" ? "error" : "success"}
          source="Dataset Preparation"
          workspaceId={workspaceId}
        />
        {result ? (
          <div className="ui-stack ui-stack--sm">
            <h3>Dataset ready</h3>
            <dl className="ui-grid ui-grid--two">
              <dt>Total rows</dt>
              <dd>{result.summary.datasetRowCount}</dd>
              <dt>Training rows</dt>
              <dd>{result.summary.trainRowCount}</dd>
              <dt>Validation rows</dt>
              <dd>{result.summary.validationRowCount ?? 0}</dd>
              <dt>Test rows</dt>
              <dd>{result.summary.testRowCount}</dd>
              <dt>Saved as</dt>
              <dd>
                {result.outputs.local?.dataset?.storage.key ??
                  "External destination"}
              </dd>
            </dl>
            {result.warnings?.length ? (
              <>
                <h4>Needs attention</h4>
                <ul>
                  {result.warnings.map((warning) => (
                    <li key={warning.code + warning.message}>
                      {warning.message}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
        ) : null}
        <DatasetReviewModal
          open={qualityReviewModalOpen}
          title={
            qualityReviewLine
              ? `Review ${qualityReviewLine.label.toLowerCase()}`
              : "Review prepared records"
          }
          onClose={() => setQualityReviewModalOpen(false)}
          items={qualityReviewItems}
          currentIndex={qualityReviewIndex}
          decisions={qualityReviewDecisions}
          busy={reviewActionInFlight || qualityReviewPageLoading}
          message={qualityReviewPageError}
          approveLabel="Approve"
          rejectLabel="Reject"
          absoluteIndex={
            qualityReviewPage
              ? qualityReviewPage.page * qualityReviewPage.pageSize +
                qualityReviewIndex
              : qualityReviewIndex
          }
          totalItems={qualityReviewPage?.totalRows ?? qualityReviewItems.length}
          previousDisabled={
            !qualityReviewPage ||
            qualityReviewPage.page * qualityReviewPage.pageSize +
              qualityReviewIndex ===
              0
          }
          nextDisabled={
            !qualityReviewPage ||
            qualityReviewPage.page * qualityReviewPage.pageSize +
              qualityReviewIndex >=
              qualityReviewPage.totalRows - 1
          }
          onPrevious={() => {
            if (qualityReviewIndex > 0) {
              setQualityReviewIndex((value) => value - 1);
            } else if (qualityReviewLine && qualityReviewPage?.page) {
              void openQualityReviewLine(
                qualityReviewLine,
                qualityReviewPage.page - 1,
                "last",
              );
            }
          }}
          onNext={() => {
            if (qualityReviewIndex < qualityReviewItems.length - 1) {
              setQualityReviewIndex((value) => value + 1);
            } else if (
              qualityReviewLine &&
              qualityReviewPage &&
              (qualityReviewPage.page + 1) * qualityReviewPage.pageSize <
                qualityReviewPage.totalRows
            ) {
              void openQualityReviewLine(
                qualityReviewLine,
                qualityReviewPage.page + 1,
                "first",
              );
            }
          }}
          onCurrentIndexChange={setQualityReviewIndex}
          onApprove={(item) => reviewSection(item, "approved")}
          onReject={(item) => reviewSection(item, "rejected")}
        />
        <TransientNotificationPublisher
          message={qualityReviewPageError}
          title="Prepared records need attention"
          tone="error"
          source="Dataset Preparation"
          workspaceId={workspaceId}
        />
      </div>
    </section>
  );
}
