import {prepareOriginalAdmittedDatasetInvocation, type OriginalAdmittedDatasetExecution} from "./original-admitted-dataset-preparation";
import {OriginalDatasetPreparationSession, OriginalDatasetPermissionUnavailable,
  type OriginalDatasetPreparationOptions, type OriginalDatasetSettlementWitness} from "./original-dataset-preparation";
import {captureOriginalDatasetData, originalDatasetMethod, originalDatasetPositive} from "./original-dataset-data";
import {originalModelServiceMethod} from "./model/original-model-task-support";
import type {HeadlessAutomationInvocation} from "../ports/headless-automation";
import type { OwnedTaskLease, OwnedTaskReconcilerService } from "../services/runtime/owned-task-reconciler.service";
import {
  lstat,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import {
  basename,
  isAbsolute,
  join,
  parse,
  relative,
  resolve,
} from "node:path";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { isDeepStrictEqual, types } from "node:util";

import {
  createStagedArtifactDescriptorFromStorageObjectDescriptor,
  type StagedArtifactDescriptor,
} from "../../contracts/ingestion";
import {
  normalizeDatasetVersionDigest,
  type DatasetVersionSource,
} from "../../contracts/dataset";
import {
  createContractError,
  createFailureResult,
  createSuccessResult,
  type ContractResult,
} from "../../contracts/shared";
import {
  createHasArtifactInRepoRequest,
  createDeleteArtifactRequest,
  createRetrieveArtifactFromRepoRequest,
  createRetrieveArtifactRequest,
  createStoreArtifactInRepoRequest,
  createStoreArtifactRequest,
} from "../../contracts/storage";
import type {
  DatasetPreparationSummary,
  DatasetPreparationAdvancedReport,
  DatasetPreparationWarning,
  DatasetQualityApprovalRequest,
  DatasetQualityReasonCode,
  DatasetQualityReport,
  DatasetQualityReviewLineId,
  DatasetQualityReviewPage,
  DatasetQualityReviewRow,
  DatasetQualityRequestedConfig,
  DatasetQualityRuntimeConfig,
  PythonRuntimeCapabilitiesResult,
  DatasetPreparationRuntimeOcrSources,
  PrepareTrainingDatasetRequest,
  PrepareTrainingDatasetResult,
} from "../../contracts/runtime";
import {
  DEFAULT_DATASET_PREPARATION_TASK_TYPE,
  DATASET_PREPARATION_SOURCE_CAPABILITIES,
  DATASET_QUALITY_REASON_CODES,
  DATASET_PREPARATION_OCR_MAX_SOURCE_BYTES,
  DATASET_PREPARATION_OCR_PROTOCOL,
  createDefaultDatasetPreparationTaskRecipe,
  compileDatasetPreparationVisualOutputShape,
  resolveDatasetPreparationVisualOutputShape,
  createDatasetPreparationAdvancedConfigForMethod,
  createDatasetPreparationExecutionPlan,
  evaluateDatasetPreparationSourceReadiness,
  isDatasetPreparationTaskType,
  readProvidedInstructionColumnMapping,
  isDatasetPreparationOcrArtifactId,
  isDatasetPreparationOcrLanguage,
  normalizeLegacyDatasetPreparationMethod,
  normalizeDatasetPreparationMemoryMode,
  supportsDatasetPreparationOffload,
  supportsDatasetPreparationOcr,
  resolveDatasetPreparationAdaptivePlan,
  resolveDatasetPreparationSourceCapability,
  resolveDatasetPreparationTaskProfileDefinition,
  resolveDefaultDatasetPreparationPromptTemplate,
  resolveDefaultDatasetPreparationTextGenerationModel,
  validateDatasetPreparationSaveName,
} from "../../contracts/runtime";

import type { ApplicationRequestContext } from "../ports";
import type { DatasetVersionHasherPort, DatasetVersionCommitAdmission,
  PreparedLocalDatasetReview, PreparedLocalDatasetSaveAdmission } from "../ports/dataset-version";
import { DatasetVersionCommitUnconfirmedError } from "../ports/dataset-version";
import type { RuntimeTaskRegistryPort } from "../ports/runtime";
import type { DatasetQualityPolicyProviderPort } from "../ports/runtime";
import type { DatasetPreparationSourceHasherPort } from "../ports/runtime";
import {LOCAL_DATASET_ADMISSION_MAX_PENDING, LOCAL_DATASET_ADMISSION_MAX_SOURCES,
  LOCAL_DATASET_ADMISSION_MAX_SOURCE_BYTES, type LocalDatasetPreparationAdmission} from "../ports/runtime";
import type { ArtifactCatalogReadPort } from "../ports/artifact-catalog";
import type {
  ArtifactStorageBindingPort,
  ArtifactObjectStoragePort,
  ArtifactRepoStoragePort,
} from "../ports/storage";
import type { ArtifactStorageBinding } from "../../contracts/storage";
import { TaskType } from "../../contracts/runtime";
import { createWorkspaceId, isWorkspaceId } from "../../contracts/workspace";
import type {
  RuntimeCapabilityGuardService,
  TaskPowerLifecyclePort,
} from "../services/runtime";
import type {
  RuntimeTaskStatus,
  RuntimeTaskStatusRecord,
} from "../../contracts/runtime";
import type { DatasetVersionFinalizationService } from "../services/dataset-version";

export interface PrepareTrainingDatasetFromArtifactsCommand {
  sourceArtifactIds: string[];
  preparation?: PrepareTrainingDatasetRequest["preparation"];
  recipe: PrepareTrainingDatasetRequest["recipe"];
  split: PrepareTrainingDatasetRequest["split"];
  output: PrepareTrainingDatasetRequest["output"];
  quality?: DatasetQualityRequestedConfig;
  advanced?: PrepareTrainingDatasetRequest["advanced"];
}

export interface PrepareTrainingDatasetFromArtifactsValue {
  outputs: {
    local?: {
      dataset?: StagedArtifactDescriptor;
      train?: StagedArtifactDescriptor;
      validation?: StagedArtifactDescriptor;
      test?: StagedArtifactDescriptor;
      report?: StagedArtifactDescriptor;
      quarantine?: StagedArtifactDescriptor;
    };
    huggingFace?: {
      dataset?: {
        provider: "huggingface";
        repository: string;
        path: string;
        revision?: string;
        exists: boolean;
        verifiedAt: string;
      };
      train?: {
        provider: "huggingface";
        repository: string;
        path: string;
        revision?: string;
        exists: boolean;
        verifiedAt: string;
      };
      validation?: {
        provider: "huggingface";
        repository: string;
        path: string;
        revision?: string;
        exists: boolean;
        verifiedAt: string;
      };
      test?: {
        provider: "huggingface";
        repository: string;
        path: string;
        revision?: string;
        exists: boolean;
        verifiedAt: string;
      };
    };
  };
  provenance: {
    sourceArtifactIds: string[];
    recipe: PrepareTrainingDatasetRequest["recipe"];
    split: PrepareTrainingDatasetRequest["split"];
    output: PrepareTrainingDatasetRequest["output"];
    datasetPreparationTask: Record<string, unknown>;
    generationModelId?: string;
    summary: DatasetPreparationSummary;
  };
  summary: DatasetPreparationSummary;
  qualityReport?: DatasetQualityReport;
  advancedReport?: DatasetPreparationAdvancedReport;
  review?: {
    state: "review-required" | "approved";
    reportFingerprint: string;
    approvalAllowed: boolean;
  };
  warnings?: DatasetPreparationWarning[];
  datasetVersion?: {
    versionId: string;
    datasetId: string;
    versionDigest: string;
    createdAt: string;
  };
}

export interface ReadPreparedDatasetQualityReviewPageInput {
  readonly requestId: string;
  readonly reportFingerprint: string;
  readonly lineId: DatasetQualityReviewLineId;
  readonly page: number;
}

interface PendingDatasetQualityReview {
  command: PrepareTrainingDatasetFromArtifactsCommand;
  runtimeResult: PrepareTrainingDatasetResult;
  runtimeWorkingDirectory: string;
  quality: DatasetQualityRuntimeConfig;
  evidence: PrepareTrainingDatasetFromArtifactsValue;
  evidenceStorageKeys: string[];
  reviewStorage?: {
    key: string;
    sha256: string;
  };
  scope: { workspaceId: string; organizationId?: string; principalId?: string };
}

const MAX_DATASET_PREPARATION_SOURCE_COUNT = 256;

interface OcrTaskStageOwner {
  readonly allocationPrefix: string;
  allocationOperation?: Promise<string>;
  root?: string;
  retirement?: Promise<boolean>;
  removalOperation?: Promise<void>;
  startUnconfirmed?: boolean;
  leaseStarted?: boolean;
  startAttempt?: {
    request: Parameters<RuntimeTaskRegistryPort["startTask"]>[0];
    operation?: ReturnType<RuntimeTaskRegistryPort["startTask"]>;
    lease?: OwnedTaskLease;
  };
}

// Fresh OCR attempts only. Unknown allocation, cleanup or RPC effects retain
// their exact owner. No reset, adoption, stale retry or old-tree interface.
const UNCONFIRMED_OCR_STAGES = new Set<OcrTaskStageOwner>();
const OCR_STAGE_UNCONFIRMED =
  "An earlier scanned-PDF operation could not be confirmed. No new task was started.";
const OCR_CLEANUP_UNCONFIRMED =
  "Temporary-file cleanup was not confirmed. Scanned-PDF preparation cannot continue.";

function retainUnconfirmedOcrStart(owner: OcrTaskStageOwner): void {
  owner.startUnconfirmed = true;
  UNCONFIRMED_OCR_STAGES.add(owner);
  if (owner.startAttempt?.lease && !owner.leaseStarted) {
    // Keep the real reservation, not just a reference to its wrapper. Unknown
    // start effects cannot justify another dispatch, cancellation or retirement.
    owner.startAttempt.lease.start(async () => false, async () => undefined);
    owner.leaseStarted = true;
  }
}

function retireOcrStage(owner: OcrTaskStageOwner): Promise<boolean> {
  if (owner.retirement) return owner.retirement;
  let settle!: (confirmed: boolean) => void;
  owner.retirement = new Promise<boolean>((resolve) => { settle = resolve; });
  UNCONFIRMED_OCR_STAGES.add(owner);
  if (!owner.root || owner.startUnconfirmed) {
    settle(false);
    return owner.retirement;
  }
  // Register the owner and terminal promise before invoking the one operation.
  void (async () => {
    try {
      owner.removalOperation = rm(owner.root!, { recursive: true, force: true });
      await owner.removalOperation;
      UNCONFIRMED_OCR_STAGES.delete(owner);
      settle(true);
    } catch {
      settle(false);
    }
  })();
  return owner.retirement;
}

function validateDatasetPreparationCommand(
  command: PrepareTrainingDatasetFromArtifactsCommand,
): string | undefined {
  if (!isRecord(command)) {
    return "Dataset preparation settings are required.";
  }
  if ("runtime" in command || "ocrSources" in command) {
    return "Internal runtime settings cannot be supplied in a preparation command.";
  }
  if (
    !Array.isArray(command.sourceArtifactIds) ||
    command.sourceArtifactIds.length === 0
  ) {
    return "Choose at least one source before preparing a dataset.";
  }
  if (command.sourceArtifactIds.length > MAX_DATASET_PREPARATION_SOURCE_COUNT) {
    return "Too many sources were selected for one dataset preparation task.";
  }
  if (
    command.sourceArtifactIds.some(
      (artifactId) =>
        typeof artifactId !== "string" ||
        artifactId.trim().length === 0 ||
        artifactId.length > 512,
    ) ||
    new Set(command.sourceArtifactIds).size !== command.sourceArtifactIds.length
  ) {
    return "Every selected source must have one valid, unique artifact id.";
  }
  if (!isRecord(command.recipe)) {
    return "Dataset preparation settings are incomplete.";
  }
  if (
    (command.recipe.normalization !== undefined &&
      !isRecord(command.recipe.normalization)) ||
    (command.recipe.chunking !== undefined &&
      !isRecord(command.recipe.chunking)) ||
    (command.recipe.generation !== undefined &&
      (!isRecord(command.recipe.generation) ||
        !isRecord(command.recipe.generation.model)))
  ) {
    return "Dataset preparation settings contain an invalid active section.";
  }
  const requestedModel = command.recipe.generation?.model;
  try {
    normalizeDatasetPreparationMemoryMode(
      isRecord(requestedModel) ? requestedModel.memoryMode : undefined,
    );
  } catch {
    return "The local-model memory profile is unsupported.";
  }
  const structuredOutput = command.recipe.generation?.structuredOutput;
  if (
    structuredOutput !== undefined &&
    (!isRecord(structuredOutput) ||
      (structuredOutput.constrainedDecoding !== undefined &&
        typeof structuredOutput.constrainedDecoding !== "boolean"))
  ) {
    return "The generated output settings are invalid.";
  }
  if (
    isRecord(command.recipe.task) &&
    typeof command.recipe.task.taskType === "string" &&
    !isDatasetPreparationTaskType(command.recipe.task.taskType)
  ) {
    return "The selected training goal is not supported.";
  }
  if (isRecord(command.recipe.task) && command.recipe.task.providedRowMapping !== undefined &&
      (command.recipe.task.taskType !== "llm-instruction" || command.recipe.task.textInputMode !== "provided" ||
        command.recipe.task.sourceContextPolicy !== "omit" || !readProvidedInstructionColumnMapping(command.recipe.task.providedRowMapping))) {
    return "The provided instruction column mapping is invalid.";
  }
  if (!isRecord(command.split)) {
    return "Dataset split settings are required.";
  }
  if (command.preparation !== undefined) {
    const plan = command.preparation;
    if (
      !isRecord(plan) ||
      plan.schemaVersion !== "1" ||
      ![
        "use-existing-dataset",
        "combine-existing-datasets",
        "create-from-source-material",
      ].includes(String(plan.inputIntent)) ||
      ![
        "validate-and-split",
        "combine-and-split",
        "fixed-length",
        "topic-aware",
        "structure-aware",
        "use-source-metadata",
        "model-assisted-metadata",
        "use-existing-annotations",
      ].includes(String(plan.method)) ||
      !Array.isArray(plan.sourceKinds) ||
      plan.sourceKinds.length !== 1 ||
      !["structured", "document", "image"].includes(
        String(plan.sourceKinds[0]),
      ) ||
      !["none", "task-examples", "metadata-text"].includes(
        String(plan.generationMode),
      )
    ) {
      return "The selected preparation method is invalid.";
    }
  }
  const trainRatio = command.split.trainRatio;
  const validationRatio = command.split.validationRatio ?? 0;
  const testRatio = command.split.testRatio;
  if (
    !Number.isFinite(trainRatio) ||
    !Number.isFinite(validationRatio) ||
    !Number.isFinite(testRatio) ||
    trainRatio <= 0 ||
    validationRatio < 0 ||
    testRatio < 0 ||
    (validationRatio === 0 && testRatio === 0) ||
    Math.abs(trainRatio + validationRatio + testRatio - 1) > 0.000001
  ) {
    return "Training, validation, and test shares must be valid and add up to 1.";
  }
  if (
    !isRecord(command.output) ||
    !["jsonl", "json", "csv", "parquet"].includes(String(command.output.format))
  ) {
    return "Choose a supported saved file format.";
  }
  const saveNameError = validateDatasetPreparationSaveName(
    command.output.naming?.baseName,
  );
  if (saveNameError) return saveNameError;
  if (command.quality !== undefined) {
    if (
      !isRecord(command.quality) ||
      !isRecord(command.quality.policy) ||
      !["recommended", "strict"].includes(
        String(command.quality.policy.preset),
      ) ||
      (command.quality.reviewRequired !== undefined &&
        typeof command.quality.reviewRequired !== "boolean") ||
      (command.quality.policy.allowedLanguages !== undefined &&
        (!Array.isArray(command.quality.policy.allowedLanguages) ||
          command.quality.policy.allowedLanguages.length === 0 ||
          command.quality.policy.allowedLanguages.length > 16 ||
          command.quality.policy.allowedLanguages.some(
            (value) => typeof value !== "string",
          ))) ||
      (command.quality.policy.excludedBenchmarkIds !== undefined &&
        (!Array.isArray(command.quality.policy.excludedBenchmarkIds) ||
          command.quality.policy.excludedBenchmarkIds.length > 64 ||
          command.quality.policy.excludedBenchmarkIds.some(
            (value) => typeof value !== "string",
          ))) ||
      (command.quality.policy.requireLicenseMetadata !== undefined &&
        typeof command.quality.policy.requireLicenseMetadata !== "boolean") ||
      (command.quality.policy.requireConsentMetadata !== undefined &&
        typeof command.quality.policy.requireConsentMetadata !== "boolean") ||
      (command.quality.policy.includeSourceAttribution !== undefined &&
        typeof command.quality.policy.includeSourceAttribution !== "boolean") ||
      (command.quality.policy.maxRowsPerSource !== undefined &&
        (!Number.isInteger(command.quality.policy.maxRowsPerSource) ||
          command.quality.policy.maxRowsPerSource < 1 ||
          command.quality.policy.maxRowsPerSource > 1_000_000))
    ) {
      return "Data quality settings are invalid.";
    }
    if (command.output.destinations?.huggingFace?.enabled) {
      return "Publish reviewed datasets after creating an approved dataset version.";
    }
  }
  if (command.advanced !== undefined) {
    const advanced = command.advanced;
    if (!isRecord(advanced)) {
      return "Advanced preparation settings are invalid.";
    }
    const content = advanced.content;
    const semantic = advanced.semantic;
    const synthetic = advanced.synthetic;
    const ocrPlan = command.preparation;
    if (
      ![
        "standard",
        "better-document-understanding",
        "generate-examples",
        "topic-aware",
        "structure-aware",
      ].includes(String(advanced.preset)) ||
      (content !== undefined &&
        (!isRecord(content) ||
          ![
            "token",
            "sentence",
            "section",
            "table",
            "semantic",
            "layout",
          ].includes(String(content.strategy)) ||
          (content.ocrEnabled !== undefined && typeof content.ocrEnabled !== "boolean") ||
          (content.layoutEnabled !== undefined && typeof content.layoutEnabled !== "boolean") ||
          (content.maxTokensPerChunk !== undefined &&
            (!Number.isInteger(content.maxTokensPerChunk) ||
              content.maxTokensPerChunk < 32 ||
              content.maxTokensPerChunk > 4096)) ||
          (content.maxSourceSpans !== undefined &&
            (!Number.isInteger(content.maxSourceSpans) ||
              content.maxSourceSpans < 1 ||
              content.maxSourceSpans > 100_000)) ||
          (content.semanticBoundaryThreshold !== undefined &&
            (!Number.isFinite(content.semanticBoundaryThreshold) ||
              content.semanticBoundaryThreshold < 0 ||
              content.semanticBoundaryThreshold > 1)))) ||
      (semantic !== undefined &&
        (!isRecord(semantic) ||
          typeof semantic.enabled !== "boolean" ||
          (semantic.embeddingAlgorithm !== undefined &&
            semantic.embeddingAlgorithm !== "hashed-token-v1") ||
          (semantic.maxComparisonsPerRow !== undefined &&
            (!Number.isInteger(semantic.maxComparisonsPerRow) ||
              semantic.maxComparisonsPerRow < 1 ||
              semantic.maxComparisonsPerRow > 1024)))) ||
      (synthetic !== undefined &&
        (!isRecord(synthetic) ||
          typeof synthetic.enabled !== "boolean" ||
          (synthetic.candidatesPerChunk !== undefined &&
            (!Number.isInteger(synthetic.candidatesPerChunk) ||
              synthetic.candidatesPerChunk < 1 ||
              synthetic.candidatesPerChunk > 4))))
    ) {
      return "Advanced preparation settings are invalid.";
    }
    if (content?.ocrEnabled !== true && content?.ocrLanguage !== undefined) {
      return "Choose text recognition before setting its language.";
    }
    if (content?.ocrEnabled === true && (
      !isDatasetPreparationOcrLanguage(content.ocrLanguage) ||
      advanced.preset !== "structure-aware" ||
      !ocrPlan || ocrPlan.schemaVersion !== "1" ||
      ocrPlan.method !== "structure-aware" ||
      ocrPlan.inputIntent !== "create-from-source-material" ||
      ocrPlan.generationMode !== "task-examples" ||
      !Array.isArray(ocrPlan.sourceKinds) || ocrPlan.sourceKinds.length !== 1 ||
      ocrPlan.sourceKinds[0] !== "document" ||
      content.strategy !== "layout" || content.layoutEnabled !== true ||
      command.recipe.normalization?.targetFormat !== "markdown" ||
      command.sourceArtifactIds.some((id) => !isDatasetPreparationOcrArtifactId(id))
    )) {
      return "Text recognition requires structure-aware PDF preparation and an explicit valid language.";
    }
    if (
      synthetic?.enabled &&
      (!command.quality ||
        command.quality.reviewRequired === false ||
        synthetic.requireReview === false)
    ) {
      return "Generated examples require data checks and review before they can be saved.";
    }
    if (semantic?.enabled && !command.quality) {
      return "Advanced similarity checks require data checks so set-aside rows can be reviewed.";
    }
  }
  return undefined;
}

export type PrepareTrainingDatasetFromArtifactsResult =
  ContractResult<PrepareTrainingDatasetFromArtifactsValue>;

export interface PrepareTrainingDatasetFromArtifactsUseCaseDependencies {
  originalDatasetPreparation?: OriginalDatasetPreparationOptions;
  runtimeTaskRegistry: RuntimeTaskRegistryPort;
  storageBindings: ArtifactStorageBindingPort;
  storage: ArtifactObjectStoragePort;
  artifactRepoStorage?: ArtifactRepoStoragePort;
  artifactCatalog?: ArtifactCatalogReadPort;
  taskPowerLifecycle: TaskPowerLifecyclePort;
  taskReconciler?: OwnedTaskReconcilerService;
  /** Explicit execution admission; older workers may ignore unknown model fields. */
  readWorkerCapabilities?: () => Promise<PythonRuntimeCapabilitiesResult>;
  runtimeCapabilityGuard?: Pick<
    RuntimeCapabilityGuardService,
    "requireCapabilityReady"
  >;
  datasetQualityPolicyProvider?: DatasetQualityPolicyProviderPort;
  /** Required for OCR even when immutable dataset versioning is not composed. */
  sourceIntegrityHasher?: DatasetPreparationSourceHasherPort;
  datasetVersioning?: {
    finalizer: DatasetVersionFinalizationService;
    hasher: DatasetVersionHasherPort;
  };
  now?: () => string;
}

function resolveArtifactBindingsReadFailureAsEmpty(
  result: Awaited<
    ReturnType<ArtifactStorageBindingPort["readArtifactStorageBindings"]>
  >,
): Awaited<
  ReturnType<ArtifactStorageBindingPort["readArtifactStorageBindings"]>
> {
  if (result.ok || result.error.code !== "not-found") {
    return result;
  }

  return createSuccessResult(
    { bindings: [] },
    {
      requestId: result.requestId,
      correlationId: result.correlationId,
    },
  );
}

function resolvePreferredObjectStorageBinding(
  bindings: ArtifactStorageBinding[],
): ArtifactStorageBinding | undefined {
  // Dataset preparation requires locally retrievable object bytes.
  // Prefer an artifact-object + local + primary binding when available, then
  // fallback to any artifact-object binding, then the first entry as a last resort.
  return (
    bindings.find(
      (binding) =>
        binding.backing.kind === "artifact-object" &&
        (binding.backing.provider === "local" ||
          binding.backing.provider === "local-filesystem") &&
        binding.role === "primary",
    ) ??
    bindings.find(
      (binding) =>
        binding.backing.kind === "artifact-object" &&
        (binding.backing.provider === "local" ||
          binding.backing.provider === "local-filesystem"),
    )
  );
}

function resolveImportedSourceBinding(
  bindings: ArtifactStorageBinding[],
): ArtifactStorageBinding | undefined {
  return bindings.find(
    (binding) =>
      binding.role === "imported-source" &&
      binding.backing.kind === "artifact-repo" &&
      binding.backing.target !== undefined,
  );
}

function resolveLocalStorageKeyForArtifact(
  bindings: ArtifactStorageBinding[],
): string {
  const preferredBinding = resolvePreferredObjectStorageBinding(bindings);
  if (
    preferredBinding?.backing.kind === "artifact-object" &&
    preferredBinding.backing.locator
  ) {
    return preferredBinding.backing.locator;
  }

  return "";
}

function extensionForMediaType(mediaType: string): string {
  if (mediaType === "text/markdown" || mediaType === "text/x-markdown") {
    return ".md";
  }

  if (
    mediaType === "application/x-ndjson" ||
    mediaType === "application/jsonl"
  ) {
    return ".jsonl";
  }

  if (mediaType === "application/json" || mediaType === "text/json") {
    return ".json";
  }

  if (mediaType === "text/csv" || mediaType === "application/csv") {
    return ".csv";
  }

  if (mediaType === "application/pdf") {
    return ".pdf";
  }

  if (
    mediaType === "application/x-parquet" ||
    mediaType === "application/vnd.apache.parquet"
  ) {
    return ".parquet";
  }

  return ".txt";
}

function sanitizeRuntimeSourceFileSegment(value: string): string {
  const normalized = value
    .trim()
    .replace(/[\\/]+/g, "-")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  return normalized.length > 0 ? normalized : "source";
}

function buildRuntimeSourceInputPath(
  runtimeWorkingDir: string,
  artifactId: string,
  mediaType: string,
  originalName: string | undefined,
  sourceIndex: number,
  boundedPdfName = false,
): string {
  const sourceName = originalName?.trim() || basename(artifactId);
  // Runtime names are private. OCR needs no display stem; a fixed short name
  // avoids Windows path-length failures and keeps source titles out of paths.
  const stem = boundedPdfName ? "source" : sanitizeRuntimeSourceFileSegment(
    parse(sourceName).name || sourceName,
  );
  const prefix = `${String(sourceIndex + 1).padStart(4, "0")}-${stem}`;
  return join(
    runtimeWorkingDir,
    `${prefix}${extensionForMediaType(mediaType)}`,
  );
}

interface ResolvedOutputDestinations {
  local: boolean;
  huggingFace?: {
    provider: "huggingface";
    repository: string;
    revision?: string;
    pathPrefix?: string;
  };
}

function resolveOutputDestinations(
  output: PrepareTrainingDatasetRequest["output"],
): ResolvedOutputDestinations {
  const localEnabled = output.destinations?.local?.enabled ?? true;
  const huggingFace = output.destinations?.huggingFace;

  if (!localEnabled && !huggingFace?.enabled) {
    throw new Error("At least one dataset output destination must be enabled.");
  }

  if (!huggingFace?.enabled) {
    return { local: localEnabled };
  }

  return {
    local: localEnabled,
    huggingFace: {
      provider: "huggingface",
      repository: huggingFace.repository,
      revision: huggingFace.revision,
      pathPrefix: huggingFace.pathPrefix,
    },
  };
}

function joinRepoPath(
  pathPrefix: string | undefined,
  fileName: string,
): string {
  const normalizedPrefix = pathPrefix?.trim().replace(/^\/+|\/+$/g, "");
  return normalizedPrefix ? `${normalizedPrefix}/${fileName}` : fileName;
}

function buildGeneratedDatasetStorageKey(
  outputName: string,
  outputFormat: PrepareTrainingDatasetRequest["output"]["format"],
  nowIsoString: string,
): string {
  const compactTimestamp = nowIsoString.replace(/[-:.TZ]/g, "");
  const safeOutputName = outputName
    .trim()
    .replace(/[\\/]+/g, "-")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  const outputBaseName = safeOutputName.length > 0 ? safeOutputName : "dataset";
  const suffix = randomUUID().replaceAll("-", "");
  return `generated/${compactTimestamp}-${suffix}-${outputBaseName}.${outputFormat}`;
}

function applyApprovedDatasetSaveName(
  runtimeResult: PrepareTrainingDatasetResult,
  requestedBaseName: string,
): PrepareTrainingDatasetResult {
  const baseName = requestedBaseName.trim() || "training-dataset";
  return {
    ...runtimeResult,
    outputs: runtimeResult.outputs.map((output) => {
      const suffix =
        output.role === "train" ||
        output.role === "validation" ||
        output.role === "test"
          ? `-${output.role}`
          : output.role === "dataset" || output.role === "artifact"
            ? ""
            : undefined;
      return suffix === undefined
        ? output
        : { ...output, name: `${baseName}${suffix}` };
    }),
  };
}

function buildDatasetMetadata(
  command: PrepareTrainingDatasetFromArtifactsCommand,
  summary: DatasetPreparationSummary,
  destination: {
    provider: "local" | "huggingface";
    publication?: {
      repository: string;
      path: string;
      revision?: string;
    };
  },
  runtimeMetadata: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const taskRecipe =
    command.recipe.task ?? createDefaultDatasetPreparationTaskRecipe();
  const taskProfile = resolveDatasetPreparationTaskProfileDefinition(
    taskRecipe.taskType,
  );
  return {
    sourceArtifactIds: command.sourceArtifactIds,
    ...(command.preparation ? { preparation: command.preparation } : {}),
    recipe: command.recipe,
    split: command.split,
    datasetPreparationTask: {
      taskType: taskProfile.taskType,
      modelFamily: taskProfile.modelFamily,
      outputSchema: taskProfile.outputSchema,
      runtimeSupport: taskProfile.runtimeSupport,
      compatibleTrainingMethods: [...taskProfile.compatibleTrainingMethods],
      recipe: taskRecipe,
    },
    ...(command.recipe.generation
      ? {
          generationModel: {
            provider: command.recipe.generation.model.provider,
            modelId: command.recipe.generation.model.modelId,
          },
        }
      : {}),
    summary,
    destination,
    runtime: runtimeMetadata,
  };
}

async function validateDatasetOutput(
  tempPath: string,
  format: PrepareTrainingDatasetRequest["output"]["format"],
): Promise<void> {
  const outputStat = await stat(tempPath);
  if (outputStat.size <= 0) {
    throw new Error(`Runtime output file '${tempPath}' is empty.`);
  }

  if (format === "parquet") {
    return;
  }

  const contents = await readFile(tempPath, "utf-8");
  if (!contents.trim()) {
    throw new Error(`Runtime output file '${tempPath}' contains no data.`);
  }

  if (format === "json") {
    JSON.parse(contents);
    return;
  }

  if (format === "jsonl") {
    const lines = contents
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    if (lines.length === 0) {
      throw new Error(
        `Runtime output file '${tempPath}' does not contain any JSONL rows.`,
      );
    }
    for (const line of lines) {
      JSON.parse(line);
    }
    return;
  }

  const [header] = contents.split(/\r?\n/);
  if (!header || header.trim().length === 0) {
    throw new Error(
      `Runtime output file '${tempPath}' does not include a CSV header.`,
    );
  }
}

async function resolveRuntimeOutputPath(
  runtimeWorkingDirectory: string,
  outputHandle: string,
): Promise<string> {
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/.test(outputHandle) ||
    basename(outputHandle) !== outputHandle ||
    isAbsolute(outputHandle)
  ) {
    throw new Error("Runtime returned an invalid output handle.");
  }
  const rootStats = await lstat(runtimeWorkingDirectory);
  if (rootStats.isSymbolicLink() || !rootStats.isDirectory()) {
    throw new Error("Runtime working directory is invalid.");
  }
  const canonicalRoot = await realpath(runtimeWorkingDirectory);
  const candidate = resolve(canonicalRoot, outputHandle);
  const relativeCandidate = relative(canonicalRoot, candidate);
  if (relativeCandidate.startsWith("..") || isAbsolute(relativeCandidate)) {
    throw new Error("Runtime output handle escaped its working directory.");
  }
  const candidateStats = await lstat(candidate);
  if (
    candidateStats.isSymbolicLink() ||
    !candidateStats.isFile() ||
    candidateStats.nlink !== 1
  ) {
    throw new Error("Runtime output must be a private regular file.");
  }
  const canonicalCandidate = await realpath(candidate);
  const canonicalRelative = relative(canonicalRoot, canonicalCandidate);
  if (canonicalRelative.startsWith("..") || isAbsolute(canonicalRelative)) {
    throw new Error("Runtime output escaped its working directory.");
  }
  return canonicalCandidate;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function canonicalRuntimeJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalRuntimeJson).join(",")}]`;
  }
  if (isRecord(value)) {
    return `{${Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(
        ([key, item]) => `${JSON.stringify(key)}:${canonicalRuntimeJson(item)}`,
      )
      .join(",")}}`;
  }
  const serialized = JSON.stringify(value);
  if (serialized === undefined) {
    throw new Error("Structured output settings must be JSON compatible.");
  }
  return serialized;
}

function isDatasetPreparationSummary(
  value: unknown,
): value is DatasetPreparationSummary {
  return (
    isRecord(value) &&
    typeof value.sourceDocumentCount === "number" &&
    typeof value.normalizedDocumentCount === "number" &&
    typeof value.skippedDocumentCount === "number" &&
    typeof value.chunkCount === "number" &&
    typeof value.generatedExampleCount === "number" &&
    typeof value.datasetRowCount === "number" &&
    typeof value.trainRowCount === "number" &&
    (value.validationRowCount === undefined ||
      typeof value.validationRowCount === "number") &&
    typeof value.testRowCount === "number"
  );
}

const DATASET_QUALITY_REPORT_MAX_BYTES = 1024 * 1024;
const DATASET_QUALITY_QUARANTINE_MAX_BYTES = 256 * 1024 * 1024;
const DATASET_QUALITY_REVIEW_MAX_BYTES = 256 * 1024 * 1024;
const DATASET_QUALITY_REVIEW_MAX_LINE_BYTES = 1024 * 1024;
const DATASET_QUALITY_REVIEW_PAGE_SIZE = 10 as const;
const DATASET_QUALITY_REVIEW_MAX_FIELDS = 256;
const DATASET_QUALITY_REVIEW_MAX_DEPTH = 8;
const DATASET_QUALITY_REVIEW_MAX_TEXT_BYTES = 8_192;
const DATASET_QUALITY_REVIEW_MAX_ROW_BYTES = 32 * 1024;
const DATASET_QUALITY_REPORT_FINGERPRINT_PATTERN = /^[a-f0-9]{64}$/;
const DATASET_QUALITY_REASON_CODE_SET = new Set<string>(
  DATASET_QUALITY_REASON_CODES,
);

function isDatasetQualityReport(value: unknown): value is DatasetQualityReport {
  if (
    !isRecord(value) ||
    value.schemaVersion !== "1" ||
    !["ready", "needs-attention", "blocked"].includes(String(value.status)) ||
    typeof value.reportFingerprint !== "string" ||
    !DATASET_QUALITY_REPORT_FINGERPRINT_PATTERN.test(value.reportFingerprint) ||
    !isRecord(value.policy) ||
    !isRecord(value.mapping) ||
    !Array.isArray(value.fields) ||
    value.fields.length > 128 ||
    !isRecord(value.distributions) ||
    !isRecord(value.counts) ||
    !Number.isInteger(value.counts.inputRows) ||
    !Number.isInteger(value.counts.acceptedRows) ||
    !Number.isInteger(value.counts.quarantinedRows) ||
    Number(value.counts.inputRows) < 0 ||
    Number(value.counts.acceptedRows) < 0 ||
    Number(value.counts.quarantinedRows) < 0 ||
    Number(value.counts.acceptedRows) + Number(value.counts.quarantinedRows) !==
      Number(value.counts.inputRows) ||
    !isRecord(value.reasonCounts) ||
    !Array.isArray(value.samples) ||
    value.samples.length > DATASET_QUALITY_REASON_CODES.length * 100 ||
    typeof value.reviewRequired !== "boolean" ||
    typeof value.approvalAllowed !== "boolean"
  ) {
    return false;
  }
  if (
    value.inspection !== undefined &&
    (!isRecord(value.inspection) ||
      typeof value.inspection.taskType !== "string" ||
      !["checked", "not-applicable"].includes(
        String(value.inspection.textContent),
      ) ||
      value.inspection.imagePixels !== "not-inspected" ||
      !Array.isArray(value.inspection.checkedSurfaces) ||
      value.inspection.checkedSurfaces.length > 16 ||
      value.inspection.checkedSurfaces.some(
        (surface) => typeof surface !== "string" || surface.length > 256,
      ) ||
      !Array.isArray(value.inspection.limitations) ||
      value.inspection.limitations.length > 16 ||
      value.inspection.limitations.some(
        (limitation) =>
          typeof limitation !== "string" || limitation.length > 1024,
      ))
  ) {
    return false;
  }
  return value.samples.every(
    (sample) =>
      isRecord(sample) &&
      typeof sample.sourceArtifactId === "string" &&
      Number.isInteger(sample.sourceRowIndex) &&
      Array.isArray(sample.reasonCodes) &&
      sample.reasonCodes.length > 0 &&
      sample.reasonCodes.every(
        (reason) =>
          typeof reason === "string" &&
          DATASET_QUALITY_REASON_CODE_SET.has(reason),
      ) &&
      Array.isArray(sample.fieldNames) &&
      sample.fieldNames.length <= 32 &&
      sample.fieldNames.every(
        (field) => typeof field === "string" && field.length <= 128,
      ) &&
      typeof sample.summary === "string" &&
      sample.summary.length <= 1024 &&
      !("row" in sample) &&
      !("value" in sample),
  );
}

function fingerprintsMatch(left: string, right: string): boolean {
  if (
    !DATASET_QUALITY_REPORT_FINGERPRINT_PATTERN.test(left) ||
    !DATASET_QUALITY_REPORT_FINGERPRINT_PATTERN.test(right)
  ) {
    return false;
  }
  return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}

function parseDatasetQualityReviewLineId(
  value: unknown,
):
  | { kind: "ready" | "set-aside"; reason?: DatasetQualityReasonCode }
  | undefined {
  if (value === "ready" || value === "set-aside") {
    return { kind: value };
  }
  if (typeof value !== "string" || !value.startsWith("reason:")) {
    return undefined;
  }
  const reason = value.slice("reason:".length);
  return DATASET_QUALITY_REASON_CODE_SET.has(reason)
    ? { kind: "set-aside", reason: reason as DatasetQualityReasonCode }
    : undefined;
}

function boundedReviewValue(
  value: unknown,
  budget: { remaining: number },
  depth = 0,
): unknown {
  if (budget.remaining <= 0) return "[additional value omitted]";
  if (depth > DATASET_QUALITY_REVIEW_MAX_DEPTH) return "[nested value]";
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "number"
  ) {
    budget.remaining -= Math.min(String(value).length, budget.remaining);
    return value;
  }
  if (typeof value === "string") {
    const bytes = Buffer.byteLength(value, "utf8");
    if (
      bytes <= DATASET_QUALITY_REVIEW_MAX_TEXT_BYTES &&
      bytes <= budget.remaining
    ) {
      budget.remaining -= bytes;
      return value;
    }
    const allowed = Math.min(
      DATASET_QUALITY_REVIEW_MAX_TEXT_BYTES,
      budget.remaining,
    );
    const suffix = " [truncated]";
    const prefix = Buffer.from(value, "utf8")
      .subarray(0, Math.max(0, allowed - Buffer.byteLength(suffix)))
      .toString("utf8");
    budget.remaining -= allowed;
    return prefix + suffix;
  }
  if (Array.isArray(value)) {
    return value
      .slice(0, 100)
      .map((item) => boundedReviewValue(item, budget, depth + 1));
  }
  if (isRecord(value)) {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value).slice(
      0,
      DATASET_QUALITY_REVIEW_MAX_FIELDS,
    )) {
      if (budget.remaining <= 0) {
        result.additional_fields = "[additional fields omitted]";
        break;
      }
      if (key === "__proto__" || key === "prototype" || key === "constructor") {
        continue;
      }
      result[key.slice(0, 128)] = boundedReviewValue(item, budget, depth + 1);
    }
    return result;
  }
  return boundedReviewValue(String(value), budget, depth);
}

function readDatasetQualityReviewJsonlPage(
  content: Uint8Array,
  line: ReturnType<typeof parseDatasetQualityReviewLineId> & {},
  page: number,
  totalRows: number,
): Promise<readonly DatasetQualityReviewRow[]> {
  const offset = page * DATASET_QUALITY_REVIEW_PAGE_SIZE;
  const rows: DatasetQualityReviewRow[] = [];
  let matchingIndex = 0;
  let physicalIndex = 0;
  for (const rawLine of datasetQualityReviewJsonlLines(content)) {
    if (!rawLine.trim()) {
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawLine);
    } catch {
      throw new Error("Dataset preparation review data is invalid.");
    }
    if (!isRecord(parsed)) {
      throw new Error(
        "Dataset preparation review data contains an invalid row.",
      );
    }
    let values: Record<string, unknown>;
    let matches = line.kind === "ready";
    if (line.kind === "ready") {
      values = parsed;
    } else {
      const reasons = Array.isArray(parsed.reasonCodes)
        ? parsed.reasonCodes.filter(
            (reason): reason is string => typeof reason === "string",
          )
        : [];
      matches = line.reason ? reasons.includes(line.reason) : true;
      if (
        typeof parsed.sourceArtifactId !== "string" ||
        !Number.isSafeInteger(parsed.sourceRowIndex) ||
        !isRecord(parsed.row) ||
        reasons.some((reason) => !DATASET_QUALITY_REASON_CODE_SET.has(reason))
      ) {
        throw new Error(
          "Dataset preparation review data contains invalid lineage.",
        );
      }
      values = {
        sourceArtifactId: parsed.sourceArtifactId,
        sourceRowIndex: parsed.sourceRowIndex,
        reasonCodes: reasons,
        ...parsed.row,
      };
    }
    if (matches) {
      if (
        matchingIndex >= offset &&
        rows.length < DATASET_QUALITY_REVIEW_PAGE_SIZE
      ) {
        const bounded = boundedReviewValue(values, {
          remaining: DATASET_QUALITY_REVIEW_MAX_ROW_BYTES,
        });
        if (!isRecord(bounded)) {
          throw new Error(
            "Dataset preparation review data contains an invalid row.",
          );
        }
        const rowFingerprint = `sha256:${createHash("sha256")
          .update(rawLine)
          .digest("hex")}` as const;
        rows.push({
          rowIndex: physicalIndex,
          rowFingerprint,
          values: bounded,
        });
      }
      matchingIndex += 1;
      if (
        rows.length === DATASET_QUALITY_REVIEW_PAGE_SIZE &&
        matchingIndex >=
          Math.min(totalRows, offset + DATASET_QUALITY_REVIEW_PAGE_SIZE)
      ) {
        break;
      }
    }
    physicalIndex += 1;
  }
  return Promise.resolve(rows);
}

function validateDatasetQualityReviewJsonl(
  content: Uint8Array,
  expectedRows: number,
): void {
  let rows = 0;
  for (const rawLine of datasetQualityReviewJsonlLines(content)) {
    if (!rawLine.trim()) continue;
    let value: unknown;
    try {
      value = JSON.parse(rawLine);
    } catch {
      throw new Error("Dataset preparation review data is invalid.");
    }
    if (!isRecord(value)) {
      throw new Error(
        "Dataset preparation review data contains an invalid row.",
      );
    }
    rows += 1;
    if (rows > expectedRows) {
      throw new Error(
        "Dataset preparation review row count does not match the quality report.",
      );
    }
  }
  if (rows !== expectedRows) {
    throw new Error(
      "Dataset preparation review row count does not match the quality report.",
    );
  }
}

function* datasetQualityReviewJsonlLines(
  content: Uint8Array,
): Generator<string> {
  if (
    !(content instanceof Uint8Array) ||
    content.byteLength <= 0 ||
    content.byteLength > DATASET_QUALITY_REVIEW_MAX_BYTES
  ) {
    throw new Error("Dataset preparation review data is unavailable.");
  }
  const bytes = Buffer.from(
    content.buffer,
    content.byteOffset,
    content.byteLength,
  );
  let start = 0;
  for (let end = 0; end <= bytes.length; end += 1) {
    if (end < bytes.length && bytes[end] !== 0x0a) continue;
    if (end === bytes.length && start === end) break;
    let lineEnd = end;
    if (lineEnd > start && bytes[lineEnd - 1] === 0x0d) lineEnd -= 1;
    const lineBytes = bytes.subarray(start, lineEnd);
    if (lineBytes.byteLength > DATASET_QUALITY_REVIEW_MAX_LINE_BYTES) {
      throw new Error(
        "Dataset preparation review data contains an oversized row.",
      );
    }
    yield lineBytes.toString("utf8");
    start = end + 1;
  }
}

async function readBoundedOutput(
  path: string,
  maximumBytes: number,
  label: string,
): Promise<Uint8Array> {
  const descriptor = await lstat(path);
  if (!descriptor.isFile() || descriptor.size > maximumBytes) {
    throw new Error(
      `Dataset preparation ${label} is not a bounded regular file.`,
    );
  }
  return new Uint8Array(await readFile(path));
}

function validateQuarantineOutput(
  bytes: Uint8Array,
  report: DatasetQualityReport,
  sourceArtifactIds: string[],
): void {
  const allowedSources = new Set(sourceArtifactIds);
  const lines = Buffer.from(bytes)
    .toString("utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  if (lines.length !== report.counts.quarantinedRows) {
    throw new Error(
      "Dataset preparation quarantine count does not match its report.",
    );
  }
  for (const line of lines) {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      throw new Error("Dataset preparation quarantine is invalid.");
    }
    if (
      !isRecord(value) ||
      typeof value.sourceArtifactId !== "string" ||
      !allowedSources.has(value.sourceArtifactId) ||
      !Number.isInteger(value.sourceRowIndex) ||
      !Array.isArray(value.reasonCodes) ||
      value.reasonCodes.length === 0 ||
      value.reasonCodes.some(
        (reason) =>
          typeof reason !== "string" ||
          !DATASET_QUALITY_REASON_CODE_SET.has(reason),
      ) ||
      !isRecord(value.row)
    ) {
      throw new Error(
        "Dataset preparation quarantine contains invalid row lineage.",
      );
    }
  }
}

type DatasetSplitOutputRole = "train" | "validation" | "test";

function validateRuntimeSplitOutputs(
  runtimeResult: PrepareTrainingDatasetResult,
): void {
  const counts: Record<DatasetSplitOutputRole, number> = {
    train: runtimeResult.summary.trainRowCount,
    validation: runtimeResult.summary.validationRowCount ?? 0,
    test: runtimeResult.summary.testRowCount,
  };
  const splitOutputs = runtimeResult.outputs.filter(
    (output): output is typeof output & { role: DatasetSplitOutputRole } =>
      output.role === "train" ||
      output.role === "validation" ||
      output.role === "test",
  );
  if (
    splitOutputs.length === 0 &&
    runtimeResult.summary.validationRowCount === undefined
  ) {
    return;
  }
  const roles = new Set(splitOutputs.map((output) => output.role));
  if (roles.size !== splitOutputs.length) {
    throw new Error("Dataset preparation returned duplicate split outputs.");
  }
  if (
    counts.train + counts.validation + counts.test !==
    runtimeResult.summary.datasetRowCount
  ) {
    throw new Error(
      "Dataset preparation split counts do not match the dataset total.",
    );
  }
  for (const role of ["train", "validation", "test"] as const) {
    const output = splitOutputs.find((candidate) => candidate.role === role);
    if (counts[role] > 0 !== Boolean(output)) {
      throw new Error(
        "Dataset preparation " + role + " output does not match its row count.",
      );
    }
    const metadataCount = output?.metadata?.rowCount;
    if (metadataCount !== undefined && metadataCount !== counts[role]) {
      throw new Error(
        "Dataset preparation " +
          role +
          " output metadata does not match its row count.",
      );
    }
  }
}

function isPrepareTrainingDatasetResult(
  value: unknown,
): value is PrepareTrainingDatasetResult {
  if (
    !isRecord(value) ||
    !Array.isArray(value.outputs) ||
    !isDatasetPreparationSummary(value.summary)
  ) {
    return false;
  }

  return value.outputs.every(
    (output) =>
      isRecord(output) &&
      typeof output.name === "string" &&
      typeof output.outputHandle === "string" &&
      !("tempPath" in output) &&
      typeof output.mediaType === "string" &&
      (output.role === undefined || typeof output.role === "string") &&
      (output.metadata === undefined || isRecord(output.metadata)),
  );
}

function normalizeDatasetPreparationCommand(
  command: PrepareTrainingDatasetFromArtifactsCommand,
): PrepareTrainingDatasetFromArtifactsCommand {
  const rawTaskType =
    isRecord(command.recipe.task) &&
    typeof command.recipe.task.taskType === "string"
      ? command.recipe.task.taskType
      : DEFAULT_DATASET_PREPARATION_TASK_TYPE;
  const taskType = isDatasetPreparationTaskType(rawTaskType)
    ? rawTaskType
    : DEFAULT_DATASET_PREPARATION_TASK_TYPE;
  const defaultTaskRecipe = createDefaultDatasetPreparationTaskRecipe(taskType);
  const taskRecipe = isRecord(command.recipe.task)
    ? { ...defaultTaskRecipe, ...command.recipe.task }
    : defaultTaskRecipe;
  const textInputMode = command.preparation
    ? command.preparation.generationMode === "none"
      ? "provided"
      : "generate"
    : taskRecipe.textInputMode === "generate" ||
        taskRecipe.textInputMode === "provided"
      ? taskRecipe.textInputMode
      : defaultTaskRecipe.textInputMode;
  const defaultGenerationModel =
    resolveDefaultDatasetPreparationTextGenerationModel(taskType);
  const shouldGenerateText = textInputMode === "generate";
  const generation = command.recipe.generation;
  const promptTemplate = shouldGenerateText
    ? generation?.promptTemplate?.trim() ||
      resolveDefaultDatasetPreparationPromptTemplate(taskType)
    : generation?.promptTemplate;
  const model = generation?.model ?? defaultGenerationModel;
  const modelId =
    model?.modelId?.trim() ||
    (shouldGenerateText ? defaultGenerationModel?.modelId : undefined) ||
    model?.modelId;

  const normalizedGeneration =
    shouldGenerateText && model && modelId
      ? {
          ...generation,
          mode: generation?.mode ?? ("qa" as const),
          promptTemplate,
          model: {
            ...model,
            modelId,
            inferenceMode:
              model.inferenceMode === "auto" && shouldGenerateText
                ? (defaultGenerationModel?.inferenceMode ?? model.inferenceMode)
                : model.inferenceMode,
            device:
              model.device ??
              (shouldGenerateText ? defaultGenerationModel?.device : undefined),
            torchDtype:
              model.torchDtype ??
              (shouldGenerateText
                ? defaultGenerationModel?.torchDtype
                : undefined),
          },
        }
      : command.preparation
        ? undefined
        : generation;

  return {
    ...command,
    recipe: {
      ...command.recipe,
      task: {
        ...taskRecipe,
        textInputMode,
      },
      ...(normalizedGeneration
        ? { generation: normalizedGeneration }
        : { generation: undefined }),
    },
  };
}

/** Source-dependent legacy adaptation can turn a provided hint into generated
 * document examples. Only a validated explicit no-generation plan is positive
 * non-model evidence before staging; all ambiguous legacy work stays owned. */
function datasetPreparationMayUseModel(command: PrepareTrainingDatasetFromArtifactsCommand): boolean {
  return command.preparation === undefined ||
    normalizeDatasetPreparationCommand(command).recipe.task?.textInputMode === "generate";
}

function compileRuntimeStructuredOutput(
  command: PrepareTrainingDatasetFromArtifactsCommand,
):
  | {
      ok: true;
      value: NonNullable<
        NonNullable<
          PrepareTrainingDatasetRequest["runtime"]
        >["structuredOutput"]
      >;
    }
  | { ok: false; message: string } {
  const taskType =
    command.recipe.task?.taskType ?? DEFAULT_DATASET_PREPARATION_TASK_TYPE;
  const taskRecipe = command.recipe.task;
  const multiLabel =
    taskRecipe?.taskType === "llm-classification" &&
    taskRecipe.multiLabel === true;
  const allowedLabels =
    "labelSet" in (taskRecipe ?? {}) &&
    Array.isArray((taskRecipe as { labelSet?: unknown }).labelSet)
      ? (taskRecipe as { labelSet: string[] }).labelSet
      : undefined;
  const requested = command.recipe.generation?.structuredOutput;
  const resolved = resolveDatasetPreparationVisualOutputShape(
    taskType,
    requested?.visualShape,
    { multiLabel },
  );
  const compiled = compileDatasetPreparationVisualOutputShape(resolved.shape, {
    taskType,
    outputFormat: command.output.format,
    multiLabel,
    allowedLabels,
  });
  if (!compiled.ok) {
    return {
      ok: false,
      message:
        compiled.diagnostics[0]?.message ??
        "The generated output layout is invalid.",
    };
  }
  const constrainedDecoding = requested?.constrainedDecoding === true;
  if (constrainedDecoding && !compiled.value.decoderCompatible) {
    return {
      ok: false,
      message:
        "Token-level JSON constraints require a fixed set of output fields.",
    };
  }
  if (
    constrainedDecoding &&
    command.recipe.generation?.model.inferenceMode === "text2text"
  ) {
    return {
      ok: false,
      message:
        "Token-level JSON constraints require a causal or chat generation model.",
    };
  }
  const fingerprintInput = {
    schema: compiled.value.envelopeSchema,
    example: compiled.value.exampleEnvelope,
    payloadKey: compiled.value.payloadKey,
    purposePaths: compiled.value.purposePaths,
    constrainedDecoding,
  };
  return {
    ok: true,
    value: {
      ...fingerprintInput,
      schemaFingerprint: createHash("sha256")
        .update(canonicalRuntimeJson(fingerprintInput), "utf8")
        .digest("hex"),
    },
  };
}

function resolveAdaptiveCommandForStagedSources(
  command: PrepareTrainingDatasetFromArtifactsCommand,
  sourceInputs: PrepareTrainingDatasetRequest["sourceInputs"],
): PrepareTrainingDatasetFromArtifactsCommand {
  const taskType =
    command.recipe.task?.taskType ?? DEFAULT_DATASET_PREPARATION_TASK_TYPE;
  const capabilities = sourceInputs.map((source) => {
    const capability = resolveDatasetPreparationSourceCapability({
      fileName: source.originalName ?? source.localPath,
      mediaType: source.mediaType,
    });
    if (!capability) {
      throw new Error(
        "A selected source no longer has a supported preparation format.",
      );
    }
    return capability;
  });
  const resolution = resolveDatasetPreparationAdaptivePlan({
    taskType,
    sources: capabilities,
  });
  if (resolution.status !== "ready") {
    throw new Error(
      resolution.action
        ? `${resolution.message} ${resolution.action}`
        : resolution.message,
    );
  }

  const isLegacy = command.preparation === undefined;
  const method = isLegacy
    ? normalizeLegacyDatasetPreparationMethod({
        taskType,
        sourceKinds: resolution.sourceKinds,
        sourceCount: sourceInputs.length,
        preset:
          command.advanced?.preset === "standard" ||
          command.advanced?.preset === "better-document-understanding" ||
          command.advanced?.preset === "generate-examples"
            ? command.advanced.preset
            : undefined,
        textInputMode: command.recipe.task?.textInputMode,
      })
    : command.preparation!.method;
  const preparation = createDatasetPreparationExecutionPlan(resolution, method);

  if (
    command.preparation &&
    !isDeepStrictEqual(command.preparation, preparation)
  ) {
    throw new Error(
      "The selected preparation method no longer matches the selected sources and training goal. Choose the method again.",
    );
  }

  const needsDocuments = [
    "fixed-length",
    "topic-aware",
    "structure-aware",
  ].includes(preparation.method);
  const needsFixedChunking = preparation.method === "fixed-length";
  const needsGeneration = preparation.generationMode !== "none";
  const expectedAdvanced = createDatasetPreparationAdvancedConfigForMethod(
    preparation.method,
  );

  if (
    (expectedAdvanced?.semantic?.enabled ||
      expectedAdvanced?.synthetic?.enabled) &&
    !command.quality
  ) {
    throw new Error(
      "Topic-aware and structure-aware preparation require data checks and review.",
    );
  }

  if (needsDocuments && !isRecord(command.recipe.normalization)) {
    throw new Error(
      "Document preparation settings are required for the selected method.",
    );
  }
  if (needsFixedChunking && !isRecord(command.recipe.chunking)) {
    throw new Error(
      "Fixed-length section settings are required for the selected method.",
    );
  }
  if (needsGeneration && !isRecord(command.recipe.generation)) {
    throw new Error(
      "Local generation settings are required for the selected method.",
    );
  }

  if (!isLegacy) {
    if (!needsDocuments && command.recipe.normalization !== undefined) {
      throw new Error(
        "Document cleaning settings are not used by the selected preparation method.",
      );
    }
    if (!needsFixedChunking && command.recipe.chunking !== undefined) {
      throw new Error(
        "Section size and overlap are not used by the selected preparation method.",
      );
    }
    if (!needsGeneration && command.recipe.generation !== undefined) {
      throw new Error(
        "Model and prompt settings are not used by the selected preparation method.",
      );
    }
    validateAdaptiveAdvancedSettings(
      preparation.method,
      command.advanced,
      expectedAdvanced,
    );
  }

  return {
    ...command,
    preparation,
    recipe: {
      task: {
        ...command.recipe.task,
        taskType,
        textInputMode: needsGeneration ? "generate" : "provided",
      },
      ...(needsDocuments
        ? { normalization: command.recipe.normalization }
        : {}),
      ...(needsFixedChunking ? { chunking: command.recipe.chunking } : {}),
      ...(needsGeneration ? { generation: command.recipe.generation } : {}),
    },
    ...(expectedAdvanced
      ? { advanced: isLegacy ? expectedAdvanced : command.advanced }
      : { advanced: undefined }),
  };
}

function validateAdaptiveAdvancedSettings(
  method: NonNullable<PrepareTrainingDatasetRequest["preparation"]>["method"],
  actual: PrepareTrainingDatasetRequest["advanced"],
  expected: PrepareTrainingDatasetRequest["advanced"],
): void {
  if (!expected) {
    if (actual !== undefined) {
      throw new Error(
        "Advanced document settings are not used by the selected preparation method.",
      );
    }
    return;
  }
  if (!actual) {
    throw new Error(
      "Compatible Advanced settings are required for the selected preparation method.",
    );
  }
  if (method === "topic-aware") {
    if (
      actual.preset !== "topic-aware" ||
      actual.content?.strategy !== "semantic" ||
      actual.content.layoutEnabled !== undefined ||
      actual.semantic?.enabled !== true ||
      actual.synthetic?.enabled !== true
    ) {
      throw new Error(
        "Topic-aware preparation contains an incompatible Advanced setting.",
      );
    }
    return;
  }
  if (
    method !== "structure-aware" ||
    actual.preset !== "structure-aware" ||
    actual.content?.strategy !== "layout" ||
    actual.content.layoutEnabled !== true ||
    actual.content.semanticBoundaryThreshold !== undefined ||
    actual.semantic?.enabled !== true ||
    actual.synthetic?.enabled !== true
  ) {
    throw new Error(
      "Structure-aware preparation contains an incompatible Advanced setting.",
    );
  }
}

interface LocalDatasetStart {
  readonly admission: LocalDatasetPreparationAdmission;
  readonly lease: OwnedTaskLease;
  root?: string;
  leaseStarted: boolean;
  retained: boolean;
  original?: OriginalDatasetPreparationSession;
}

async function localAdmissionCurrent(admission: LocalDatasetPreparationAdmission): Promise<boolean> {
  try {return admission.isCurrent() === true && await admission.stillAllowed() === true && admission.isCurrent() === true;}
  catch {return false;}
}

function validLocalProvidedAdmission(command: PrepareTrainingDatasetFromArtifactsCommand,
  admission: LocalDatasetPreparationAdmission, sources: LocalDatasetPreparationAdmission["sources"]): boolean {
  const exact = (value: unknown, fields: readonly string[]) => isRecord(value) &&
    isDeepStrictEqual(Object.keys(value).sort(), [...fields].sort());
  const task = command.recipe?.task;
  const policy = command.quality?.policy;
  const split = command.split;
  return /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(admission.taskId) &&
    typeof admission.isCurrent === "function" && typeof admission.stillAllowed === "function" && typeof admission.issue === "function" &&
    exact(command, ["sourceArtifactIds", "recipe", "split", "output", "quality"]) &&
    Array.isArray(command.sourceArtifactIds) && sources.length >= 1 && sources.length <= LOCAL_DATASET_ADMISSION_MAX_SOURCES &&
    command.sourceArtifactIds.length === sources.length && new Set(sources.map(source => source.artifactId)).size === sources.length &&
    new Set(sources.map(source => source.storageKey)).size === sources.length && sources.every((source, index) =>
      source.artifactId === command.sourceArtifactIds[index] && typeof source.storageKey === "string" && source.storageKey.length > 0 &&
      typeof source.mediaType === "string" && source.mediaType.length > 0 && source.mediaType.length <= 200 &&
      DATASET_PREPARATION_SOURCE_CAPABILITIES.some(capability => capability.kind === "structured" && capability.format === source.format &&
        capability.mediaTypes.some(media => media === source.mediaType.split(";", 1)[0].trim().toLowerCase())) &&
      Number.isSafeInteger(source.sizeBytes) && source.sizeBytes > 0 && source.sizeBytes <= LOCAL_DATASET_ADMISSION_MAX_SOURCE_BYTES &&
      /^sha256:[a-f0-9]{64}$/.test(source.digest)) &&
    exact(command.recipe, ["task"]) && exact(task, ["taskType", "textInputMode", "promptStyle", "providedRowMapping", "sourceContextPolicy"]) &&
    task?.taskType === "llm-instruction" && task.textInputMode === "provided" && task.promptStyle === "instruction-response" &&
    task.sourceContextPolicy === "omit" && Boolean(readProvidedInstructionColumnMapping(task.providedRowMapping)) &&
    exact(split, ["trainRatio", "validationRatio", "testRatio", "seed", "shuffle"]) &&
    split.shuffle === true && Number.isSafeInteger(split.seed) && split.seed! >= 0 &&
    exact(command.output, ["format", "destinations"]) && command.output.format === "jsonl" &&
    exact(command.output.destinations, ["local"]) && exact(command.output.destinations?.local, ["enabled"]) &&
    command.output.destinations?.local?.enabled === true && exact(command.quality, ["policy", "reviewRequired"]) &&
    command.quality?.reviewRequired === true && exact(policy, ["preset", "maxRowsPerSource"]) &&
    (policy?.preset === "recommended" || policy?.preset === "strict") && policy.maxRowsPerSource === 1000;
}

export class PrepareTrainingDatasetFromArtifactsUseCase {
  private readonly originalDatasetPreparation?: OriginalDatasetPreparationOptions;
  private readonly originalDatasetOwners = new Map<string, OriginalDatasetPreparationSession>();
  private readonly localDatasetStarts = new Set<LocalDatasetStart>();
  private readonly localDatasetStartsByTask = new Map<string, LocalDatasetStart>();
  private readonly admittedLocalDatasetTaskIds = new Set<string>();
  private readonly admittedLocalDatasetTerminal = new Map<string, "failed" | "cancelled">();
  private readonly admittedLocalDatasetSaves = new Map<string, {
    readonly effectId: string; readonly signature: string; phase: "reserving" | "issued" | "unconfirmed" | "complete";
  }>();
  private readonly approvals = new Map<string, { signature: string; operation: Promise<Awaited<ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["performApprovePreparedTrainingDataset"]>>> }>();
  private readonly approvedSignatures = new Map<string, string>();
  private readonly taskActions = new Map<string, Promise<unknown>>();
  private async serialize<T>(requestId: string, operation: () => Promise<T>): Promise<T> {
    const prior = this.taskActions.get(requestId) ?? Promise.resolve();
    const current = prior.catch(() => undefined).then(operation); this.taskActions.set(requestId, current);
    try { return await current; } finally { if (this.taskActions.get(requestId) === current) this.taskActions.delete(requestId); }
  }
  private readonly reads = new Map<string, Promise<Awaited<ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["performReadPrepareTrainingDataset"]>>>>();
  private readonly taskReconciler?: OwnedTaskReconcilerService;
  private readonly readWorkerCapabilities?: () => Promise<PythonRuntimeCapabilitiesResult>;
  private readonly runtimeTaskRegistry: RuntimeTaskRegistryPort;
  private readonly storageBindings: ArtifactStorageBindingPort;
  private readonly storage: ArtifactObjectStoragePort;
  private readonly artifactRepoStorage?: ArtifactRepoStoragePort;
  private readonly artifactCatalog?: ArtifactCatalogReadPort;
  private readonly taskPowerLifecycle: TaskPowerLifecyclePort;
  private readonly runtimeCapabilityGuard?: Pick<
    RuntimeCapabilityGuardService,
    "requireCapabilityReady"
  >;
  private readonly datasetQualityPolicyProvider?: DatasetQualityPolicyProviderPort;
  private readonly sourceIntegrityHasher?: DatasetPreparationSourceHasherPort;
  private readonly datasetVersionFinalizer?: DatasetVersionFinalizationService;
  private readonly datasetVersionHasher?: DatasetVersionHasherPort;
  private readonly now: () => string;
  private readonly runtimeWorkingDirsByRequestId = new Map<string, string>();
  private readonly runtimeOcrStageOwnersByRequestId = new Map<string, OcrTaskStageOwner>();
  private readonly commandByRequestId = new Map<
    string,
    PrepareTrainingDatasetFromArtifactsCommand
  >();
  private readonly materializedResultsByRequestId = new Map<
    string,
    PrepareTrainingDatasetFromArtifactsValue
  >();
  private readonly taskScopeByRequestId = new Map<
    string,
    { workspaceId: string; organizationId?: string; principalId?: string }
  >();
  private readonly runtimeQualityByRequestId = new Map<
    string,
    DatasetQualityRuntimeConfig
  >();
  private readonly pendingQualityReviewsByRequestId = new Map<
    string,
    PendingDatasetQualityReview
  >();
  private readonly sourceVersionLineageByRequestId = new Map<
    string,
    readonly DatasetVersionSource[]
  >();

  public constructor(
    dependencies: PrepareTrainingDatasetFromArtifactsUseCaseDependencies,
  ) {
    this.originalDatasetPreparation = dependencies.originalDatasetPreparation;
    this.runtimeTaskRegistry = dependencies.runtimeTaskRegistry;
    this.storageBindings = dependencies.storageBindings;
    this.storage = dependencies.storage;
    this.artifactRepoStorage = dependencies.artifactRepoStorage;
    this.artifactCatalog = dependencies.artifactCatalog;
    this.taskPowerLifecycle = dependencies.taskPowerLifecycle;
    this.taskReconciler = dependencies.taskReconciler;
    this.readWorkerCapabilities = dependencies.readWorkerCapabilities;
    this.runtimeCapabilityGuard = dependencies.runtimeCapabilityGuard;
    this.datasetQualityPolicyProvider =
      dependencies.datasetQualityPolicyProvider;
    this.sourceIntegrityHasher = dependencies.sourceIntegrityHasher;
    this.datasetVersionFinalizer = dependencies.datasetVersioning?.finalizer;
    this.datasetVersionHasher = dependencies.datasetVersioning?.hasher;
    this.now = dependencies.now ?? (() => new Date().toISOString());
  }

  public async startPrepareTrainingDataset(command: PrepareTrainingDatasetFromArtifactsCommand, context?: ApplicationRequestContext): Promise<Awaited<ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["startOwned"]>>> {
    if (this.originalDatasetPreparation) {
      let captured: PrepareTrainingDatasetFromArtifactsCommand, capturedContext: ApplicationRequestContext;
      try {
        captured = captureOriginalDatasetData(command); capturedContext = captureOriginalDatasetData(context ?? {});
        const error = validateDatasetPreparationCommand(captured);
        if (error) return createFailureResult(createContractError("validation", error), capturedContext);
      } catch {return createFailureResult(createContractError("validation", "Dataset preparation request could not be confirmed."));}
      if (datasetPreparationMayUseModel(captured)) {
        if (!this.taskReconciler) return createFailureResult(createContractError("unavailable", "Original Dataset lifecycle is unavailable."), capturedContext);
        return this.taskReconciler.withLease("python", lease => this.startOriginalDataset(captured, capturedContext, lease));
      }
      command = captured; context = capturedContext;
    }
    return this.taskReconciler ? this.taskReconciler.withLease("python", (lease) => this.startOwned(command, context, lease)) : this.startOwned(command, context);
  }

  /** Inert trusted preparation. The classification comes from the same bounded
   * request validator/normalizer as public Start, never from a caller hint. */
  public prepareOriginalStartInvocation(raw: PrepareTrainingDatasetFromArtifactsCommand, rawContext?: ApplicationRequestContext):
    (HeadlessAutomationInvocation<Awaited<ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["startPrepareTrainingDataset"]>>> &
      {readonly usesModel: boolean}) | undefined {
    const unavailable = () => new Error("Original Dataset invocation is unavailable.");
    try {
      const command = captureOriginalDatasetData(raw), context = captureOriginalDatasetData(rawContext ?? {});
      const usesModel = !validateDatasetPreparationCommand(command) && datasetPreparationMayUseModel(command);
      const data = (key: string): unknown => {
        if (types.isProxy(this)) throw unavailable();
        const property = Object.getOwnPropertyDescriptor(this, key);
        if (!property || !("value" in property)) throw unavailable();
        return property.value;
      };
      const fields = ["runtimeTaskRegistry", "taskReconciler", "originalDatasetPreparation", "storageBindings", "storage",
        "artifactRepoStorage", "artifactCatalog", "taskPowerLifecycle", "runtimeCapabilityGuard", "datasetQualityPolicyProvider",
        "sourceIntegrityHasher", "datasetVersionFinalizer", "datasetVersionHasher", "readWorkerCapabilities", "now"]
        .map(key => ({key, value: data(key)}));
      const runtime = this.runtimeTaskRegistry, reconciler = this.taskReconciler;
      const options = this.originalDatasetPreparation;
      const callbacks = options ? (["prepareAdmission", "createId", "retainSettlement"] as const)
        .map(key => ({key, method: originalDatasetMethod(options, key)})) : [];
      const prepare = originalDatasetMethod(runtime, "prepareDatasetTask");
      if (usesModel && (!prepare || !reconciler || !this.originalDatasetPreparation)) return;
      const start = originalModelServiceMethod(this, "startOriginalDataset", unavailable),
        ordinary = originalModelServiceMethod(this, "startPrepareTrainingDataset", unavailable),
        withLease = reconciler && originalModelServiceMethod(reconciler, "withLease", unavailable);
      const current = () => fields.every(field => data(field.key) === field.value) &&
        callbacks.every(callback => originalDatasetMethod(options!, callback.key) === callback.method) &&
        originalDatasetMethod(runtime, "prepareDatasetTask") === prepare &&
        originalModelServiceMethod(this, "startOriginalDataset", unavailable) === start &&
        originalModelServiceMethod(this, "startPrepareTrainingDataset", unavailable) === ordinary &&
        (!reconciler || originalModelServiceMethod(reconciler, "withLease", unavailable) === withLease);
      let invoked = false, closed = false, unused = false, fault = false, confirmed = false, observing = false;
      let source: {witness: OriginalDatasetSettlementWitness; cache: () => boolean} | undefined;
      const attach = (witness: OriginalDatasetSettlementWitness) => {
        if (source || closed) {fault = true; throw unavailable();}
        const cache = originalDatasetMethod(witness, "isSettled");
        if (!cache || types.isAsyncFunction(cache)) {fault = true; throw unavailable();}
        source = {witness, cache};
      };
      return Object.freeze({usesModel, invoke: async () => {
        if (invoked) throw unavailable(); invoked = true; let entered = false;
        try {
          if (!current()) throw unavailable();
          const result = usesModel ? await Reflect.apply(withLease!, reconciler, ["python", (lease: OwnedTaskLease) => {
            entered = true; return Reflect.apply(start!, this, [command, context, lease, attach]);
          }]) : await (() => {entered = true; return Reflect.apply(ordinary!, this, [command, context]);})();
          if (!current()) {fault = true; throw unavailable();}
          return result as Awaited<ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["startPrepareTrainingDataset"]>>;
        } catch (error) {if (!entered) unused = true; throw error;}
        finally {closed = true;}
      }, isSettled: async () => {
        if (confirmed) return true;
        if (!invoked || !closed || fault) return false;
        if (observing) {fault = true; return false;}
        if (unused || !usesModel) {confirmed = true; return true;}
        if (!source) return false;
        observing = true;
        try {
          if (originalDatasetMethod(source.witness, "isSettled") !== source.cache) {fault = true; return false;}
          const value: unknown = Reflect.apply(source.cache, source.witness, []);
          if (typeof value !== "boolean") {fault = true; originalDatasetPositive(() => value); return false;}
          if (value && !fault && closed && originalDatasetMethod(source.witness, "isSettled") === source.cache) confirmed = true;
          return confirmed;
        } catch {fault = true; return false;}
        finally {observing = false;}
      }});
    } catch {return;}
  }

  private async startOriginalDataset(command: PrepareTrainingDatasetFromArtifactsCommand, context: ApplicationRequestContext,
    lease: OwnedTaskLease, attachOriginal?: (witness: OriginalDatasetSettlementWitness) => void, localStart?: LocalDatasetStart,
    providedOptions?: OriginalDatasetPreparationOptions): Promise<Awaited<ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["startOwned"]>>> {
    let original: OriginalDatasetPreparationSession | undefined;
    let leaseStarted = false;
    const ownedLease: OwnedTaskLease = {release: () => lease.release(), start: (...callbacks) => {lease.start(...callbacks); leaseStarted = true;
      if (localStart) {localStart.leaseStarted = true; localStart.retained = true;}}};
    try {
      // A settled producer can still own a saved/reviewable result. Never let
      // eviction turn a later read into the generic legacy path without policy.
      for (const [id, owner] of this.originalDatasetOwners) if (owner.isSettled() &&
          !this.runtimeWorkingDirsByRequestId.has(id) && !this.taskScopeByRequestId.has(id) &&
          !this.materializedResultsByRequestId.has(id) && !this.pendingQualityReviewsByRequestId.has(id)) this.originalDatasetOwners.delete(id);
      if (this.originalDatasetOwners.size >= 256) throw new Error("Original Dataset lifecycle is unavailable.");
      const selected: OriginalDatasetPreparationSession = new OriginalDatasetPreparationSession(providedOptions ?? this.originalDatasetPreparation!,
        this.runtimeTaskRegistry, command, context, () => this.originalDatasetOwners.get(selected.requestId) === selected);
      if (this.originalDatasetOwners.has(selected.requestId) || this.taskScopeByRequestId.has(selected.requestId) ||
          this.runtimeWorkingDirsByRequestId.has(selected.requestId)) throw new Error("Original Dataset identity is unavailable.");
      original = selected; this.originalDatasetOwners.set(selected.requestId, selected);
      if (localStart) {
        localStart.original = selected;
        // Retain the exact local owner before native Start: a lost ACK still
        // retires through this original session's proven cleanup continuation.
        this.localDatasetStartsByTask.set(selected.requestId, localStart);
      }
      attachOriginal?.(selected.getSettlementWitness());
      await selected.admit();
      const result = await this.startOwned(selected.command, selected.context, ownedLease, localStart, selected);
      await selected.assertAllowed();
      if (!result.ok && ["internal", "unavailable"].includes(result.error.code))
        return createFailureResult(createContractError(result.error.code, "Original Dataset preparation could not be confirmed."), context);
      return result;
    } catch {
      if (original?.cleanupPending && !leaseStarted) this.retainOriginalDatasetStart(original, ownedLease);
      return createFailureResult(createContractError("unavailable", "Original Dataset preparation could not be confirmed."), context);
    } finally {
      original?.afterApplicationStart();
      // No original task/session or native preparation was entered. This is a
      // fresh invocation's own nonentry, never an adopted prior task's state.
      if (!original && !localStart) attachOriginal?.(Object.freeze({isSettled: () => true}));
    }
  }

  private retainOriginalDatasetStart(original: OriginalDatasetPreparationSession, lease?: OwnedTaskLease): void {
    const clean = async () => {
      if (!original.cleanupPending) return original.isSettled();
      if (!original.root || !original.safeToClean || original.busy) throw new Error("Original Dataset cleanup is pending.");
      await this.cleanupRuntimeWorkingDir(original.requestId);
      return original.isSettled();
    };
    lease?.start(async () => {await original.refreshExecution(); return original.safeToClean && !original.busy ? clean() : false;},
      () => original.cancel(), async () => {original.afterRuntimeStopped(); await clean();});
  }

  private async originalBusiness<T>(requestId: string, context: ApplicationRequestContext | undefined,
    operation: () => Promise<ContractResult<T>>): Promise<ContractResult<T>> {
    const original = this.originalDatasetOwners.get(requestId);
    if (!original) return operation();
    if (!original.matches(context)) return createFailureResult(createContractError("not-found", "Dataset preparation task was not found."), context);
    try {
      const result = await original.business(operation);
      if (!result.ok && ["internal", "unavailable"].includes(result.error.code))
        return createFailureResult(createContractError(result.error.code, "Dataset operation could not be confirmed."), context);
      return result;
    }
    catch {return createFailureResult(createContractError("forbidden", "Dataset preparation is not available with the current permission."), context);}
  }

  private async originalEffect<T>(original: OriginalDatasetPreparationSession | undefined, operation: () => Promise<T>): Promise<T> {
    if (!original) return operation();
    // Keep the original receipt/buffer before another policy await. The next
    // effect and final business publication each repeat current authorization.
    await original.assertAllowed(); return operation();
  }

  /** Host-private original provided-row preparation, never a transport option. */
  public prepareOriginalAdmittedLocalProvidedDatasetInvocation(command: PrepareTrainingDatasetFromArtifactsCommand,
    context: ApplicationRequestContext, admission: LocalDatasetPreparationAdmission) {
    return prepareOriginalAdmittedDatasetInvocation(this, command, context, admission, validLocalProvidedAdmission);
  }

  /** Internal restricted path; the host must compose durable one-use issuance. */
  public async startAdmittedLocalProvidedDataset(
    rawCommand: PrepareTrainingDatasetFromArtifactsCommand, rawContext: ApplicationRequestContext,
    admission: LocalDatasetPreparationAdmission,
  ): Promise<Awaited<ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["startOwned"]>>> {
    return this.startAdmittedLocalProvidedDatasetOwned(rawCommand, rawContext, admission);
  }

  private async startAdmittedLocalProvidedDatasetOwned(
    rawCommand: PrepareTrainingDatasetFromArtifactsCommand, rawContext: ApplicationRequestContext,
    admission: LocalDatasetPreparationAdmission, originalExecution?: OriginalAdmittedDatasetExecution,
  ): Promise<Awaited<ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["startOwned"]>>> {
    const context = {...rawContext};
    const fail = (code: "validation" | "unavailable" | "forbidden" | "conflict") => createFailureResult(
      createContractError(code, "The selected local dataset task could not be admitted safely."), context);
    let state: LocalDatasetStart | undefined;
    try {
      const command = structuredClone(rawCommand);
      const sources = admission.sources.map(source => ({...source}));
      if (!isWorkspaceId(context.workspaceId) || !context.organizationId || !context.principalId || !this.taskReconciler ||
          !this.sourceIntegrityHasher || !validLocalProvidedAdmission(command, admission, sources) ||
          this.localDatasetStarts.size >= LOCAL_DATASET_ADMISSION_MAX_PENDING ||
          [...this.localDatasetStarts].some(value => value.admission.taskId === admission.taskId)) return fail("unavailable");
      const trusted = {...admission, sources};
      state = {admission: trusted, lease: this.taskReconciler.reserve("python"), leaseStarted: false, retained: false};
      this.localDatasetStarts.add(state);
      if (originalExecution) return await this.startOriginalDataset(command, context, state.lease,
        originalExecution.attach, state, originalExecution.options);
      if (!await localAdmissionCurrent(trusted)) return fail("forbidden");
      const result = await this.startOwned(command, context, state.lease, state);
      if (result.ok) return result;
      const code = result.error.code;
      return fail(code === "forbidden" || code === "conflict" || code === "validation" ? code : "unavailable");
    } catch {
      return fail("unavailable");
    } finally {
      if (state?.original?.isSettled()) {state.root = undefined; state.retained = false;}
      if (state?.root && !state.retained) {
        try {
          if (state.original) await this.cleanupRuntimeWorkingDir(state.admission.taskId);
          else await rm(state.root, {recursive: true, force: true});
          state.root = undefined;
        }
        catch {this.retainUnconfirmedLocalDatasetStart(state);}
      }
      if (state && !state.retained) {
        this.localDatasetStarts.delete(state);
        if (this.localDatasetStartsByTask.get(state.admission.taskId) === state)
          this.localDatasetStartsByTask.delete(state.admission.taskId);
        if (!state.leaseStarted) state.lease.release();
      }
    }
  }

  private retainUnconfirmedLocalDatasetStart(state: LocalDatasetStart): void {
    state.retained = true;
    if (state.leaseStarted) return;
    // No status lookup or cancellation can adopt a task from an uncertain reply.
    // Only the host's existing successful runtime-stop proof permits retirement.
    state.lease.start(async () => false, async () => undefined, async () => {
      if (state.original) {
        state.original.afterRuntimeStopped();
        await this.cleanupRuntimeWorkingDir(state.admission.taskId);
        state.root = undefined;
      } else if (state.root) await rm(state.root, {recursive: true, force: true});
      this.localDatasetStarts.delete(state);
      this.localDatasetStartsByTask.delete(state.admission.taskId);
    });
    state.leaseStarted = true;
  }

  private async startOwned(
    command: PrepareTrainingDatasetFromArtifactsCommand,
    context?: ApplicationRequestContext,
    lease?: OwnedTaskLease,
    localStart?: LocalDatasetStart,
    original?: OriginalDatasetPreparationSession,
  ): Promise<
    ContractResult<{
      requestId: string;
      taskType: string;
      accepted: true;
      status: "queued" | "running";
      startedAt?: string;
      updatedAt?: string;
      metadata?: Record<string, unknown>;
    }>
  > {
    if (!isWorkspaceId(context?.workspaceId)) {
      return createFailureResult(
        createContractError(
          "validation",
          "Workspace id is required for dataset preparation.",
        ),
        context,
      );
    }

    const commandValidationError = validateDatasetPreparationCommand(command);
    if (commandValidationError) {
      return createFailureResult(
        createContractError("validation", commandValidationError),
        context,
      );
    }

    if (command.advanced?.content?.ocrEnabled === true && UNCONFIRMED_OCR_STAGES.size) {
      return createFailureResult(createContractError("unavailable", OCR_STAGE_UNCONFIRMED), context);
    }

    try {
      await original?.assertAllowed();
      if (!localStart) await this.runtimeCapabilityGuard?.requireCapabilityReady(
        "dataset-preparation",
      );
      await original?.assertAllowed();
    } catch (error) {
      if (command.advanced?.content?.ocrEnabled === true) {
        return createFailureResult(createContractError(
          "unavailable", "Scanned-PDF preparation is unavailable in the selected runtime.",
        ), context);
      }
      if (
        error instanceof Error &&
        "code" in error &&
        (error as { code?: string }).code === "unavailable"
      ) {
        return createFailureResult(
          createContractError("unavailable", error.message, {
            details: (error as { details?: Record<string, unknown> }).details,
          }),
          context,
        );
      }
      throw error;
    }

    let normalizedCommand = normalizeDatasetPreparationCommand(command);
    if (normalizedCommand.advanced?.content?.ocrEnabled === true) {
      if (!this.sourceIntegrityHasher) {
        return createFailureResult(createContractError(
          "unavailable", "Source integrity verification is unavailable. Text recognition was not started.",
        ), context);
      }
      let supported = false;
      try {
        const available = await this.readWorkerCapabilities?.();
        supported = supportsDatasetPreparationOcr(available?.capabilities);
      } catch {
        // A failed or old-worker read cannot authorize a new source protocol.
      }
      if (!supported) {
        return createFailureResult(createContractError(
          "unavailable", "Scanned-PDF preparation is unavailable in the selected runtime.",
        ), context);
      }
    }
    if (
      normalizedCommand.recipe.task?.textInputMode === "generate" &&
      normalizedCommand.recipe.generation?.model.memoryMode === "offload-v1"
    ) {
      let supported = false;
      try {
        const available = await this.readWorkerCapabilities?.();
        supported = supportsDatasetPreparationOffload(available?.capabilities);
      } catch {
        // A failed/old-worker read cannot grant the requested loading policy.
      }
      if (!supported) {
        return createFailureResult(
          createContractError(
            "unavailable",
            "Low-memory model loading is unavailable in the selected runtime.",
          ),
          context,
        );
      }
    }
    let quality: PrepareTrainingDatasetRequest["quality"];
    if (normalizedCommand.quality) {
      if (!this.datasetQualityPolicyProvider) {
        return createFailureResult(
          createContractError(
            "unavailable",
            "Data quality policy is unavailable. Dataset preparation was not started.",
          ),
          context,
        );
      }
      try {
        const effectivePolicy =
          await this.datasetQualityPolicyProvider.resolveDatasetQualityPolicy({
            workspaceId: context.workspaceId,
            ...(context.organizationId
              ? { organizationId: String(context.organizationId) }
              : {}),
            requestedPolicy: normalizedCommand.quality.policy,
          });
        quality = {
          requestedPolicy: normalizedCommand.quality.policy,
          effectivePolicy,
          reviewRequired: normalizedCommand.quality.reviewRequired ?? true,
        };
      } catch (error) {
        return createFailureResult(
          createContractError(
            "validation",
            error instanceof Error
              ? error.message
              : "Data quality settings are not allowed by workspace policy.",
          ),
          context,
        );
      }
    }
    original?.beginStaging();
    let staged: Awaited<ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["stageRuntimeInputs"]>>;
    try {staged = await this.stageRuntimeInputs(normalizedCommand, context, localStart, original);}
    finally {original?.afterStagingFrame();}
    if (!staged.ok) {
      return staged;
    }
    if (localStart) localStart.root = staged.value.runtimeWorkingDir;

    try {
      normalizedCommand = resolveAdaptiveCommandForStagedSources(
        normalizedCommand,
        staged.value.sourceInputs,
      );
    } catch (error) {
      const retired = staged.value.ocrOwner
        ? await retireOcrStage(staged.value.ocrOwner)
        : (await rm(staged.value.runtimeWorkingDir, { recursive: true, force: true }), true);
      if (retired) original?.afterStagingCleanup(staged.value.runtimeWorkingDir);
      if (localStart && retired) localStart.root = undefined;
      return createFailureResult(
        createContractError(
          retired ? "validation" : "unavailable",
          !retired ? OCR_CLEANUP_UNCONFIRMED : error instanceof Error
            ? error.message
            : "The selected preparation method is not compatible with these sources.",
        ),
        context,
      );
    }

    const runtimeStructuredOutput =
      compileRuntimeStructuredOutput(normalizedCommand);
    if (!runtimeStructuredOutput.ok) {
      const retired = staged.value.ocrOwner
        ? await retireOcrStage(staged.value.ocrOwner)
        : (await rm(staged.value.runtimeWorkingDir, { recursive: true, force: true }), true);
      if (retired) original?.afterStagingCleanup(staged.value.runtimeWorkingDir);
      if (localStart && retired) localStart.root = undefined;
      return createFailureResult(
        createContractError(retired ? "validation" : "unavailable",
          retired ? runtimeStructuredOutput.message : OCR_CLEANUP_UNCONFIRMED),
        context,
      );
    }

    if (staged.value.ocrOwner && UNCONFIRMED_OCR_STAGES.size) {
      const retired = await retireOcrStage(staged.value.ocrOwner);
      if (retired) original?.afterStagingCleanup(staged.value.runtimeWorkingDir);
      return createFailureResult(createContractError("unavailable",
        retired ? OCR_STAGE_UNCONFIRMED : OCR_CLEANUP_UNCONFIRMED), context);
    }

    const runtimeRequest: PrepareTrainingDatasetRequest = {
      workspaceId: context.workspaceId,
      sourceInputs: staged.value.sourceInputs,
      preparation: normalizedCommand.preparation,
      recipe: normalizedCommand.recipe,
      split: normalizedCommand.split,
      output: normalizedCommand.output,
      ...(quality ? { quality } : {}),
      ...(normalizedCommand.advanced
        ? { advanced: normalizedCommand.advanced }
        : {}),
      runtime: {
        runtimeWorkingDirectory: staged.value.runtimeWorkingDir,
        structuredOutput: runtimeStructuredOutput.value,
        ...(staged.value.ocrSources ? { ocrSources: staged.value.ocrSources } : {}),
      },
    };

    try {
      if (localStart) {
        if (!await localAdmissionCurrent(localStart.admission)) {
          await rm(staged.value.runtimeWorkingDir, {recursive: true, force: true});
          original?.afterStagingCleanup(staged.value.runtimeWorkingDir);
          localStart.root = undefined;
          return createFailureResult(createContractError("forbidden", "Dataset processing permission changed."), context);
        }
        let issued: "issued" | "denied" | "unconfirmed";
        try {issued = await localStart.admission.issue();} catch {issued = "unconfirmed";}
        if (issued !== "issued") {
          if (issued === "denied") {
            await rm(staged.value.runtimeWorkingDir, {recursive: true, force: true});
            original?.afterStagingCleanup(staged.value.runtimeWorkingDir);
            localStart.root = undefined;
          }
          else this.retainUnconfirmedLocalDatasetStart(localStart);
          return createFailureResult(createContractError(issued === "denied" ? "forbidden" : "unavailable",
            "Dataset processing admission was not confirmed."), context);
        }
        // Durable acknowledged issuance is the start-admission point. Later
        // withdrawal affects replies and remaining steps, not this owned effect.
        localStart.retained = true;
        this.taskReconciler!.assertAccepting();
        // Runtime warming belongs to the acknowledged processing effect too.
        // Source denial must never initialize a runtime through readiness.
        await this.runtimeCapabilityGuard?.requireCapabilityReady("dataset-preparation");
      }
      const startRequest: Parameters<RuntimeTaskRegistryPort["startTask"]>[0] = {
        // OCR keeps a host-issued identity even if the start acknowledgement
        // is lost. A caller correlation id cannot select an existing task.
        requestId: original?.requestId ?? localStart?.admission.taskId ?? (staged.value.ocrOwner ? randomUUID() : context?.requestId),
        taskType: TaskType.DATASET_PREPARATION,
        payload: runtimeRequest,
        workspaceId: context.workspaceId,
        metadata: {
          workspaceId: context.workspaceId,
          ...(context.organizationId
            ? { organizationId: String(context.organizationId) }
            : {}),
        },
      };
      if (staged.value.ocrOwner) {
        staged.value.ocrOwner.startAttempt = { request: startRequest, lease };
      }
      // A previously issued task cannot restart a runtime after host shutdown.
      // This is an owned lifecycle refusal, not a second permission decision.
      if (localStart) this.taskReconciler!.assertAccepting();
      if (original) {
        this.runtimeWorkingDirsByRequestId.set(original.requestId, staged.value.runtimeWorkingDir);
        if (staged.value.ocrOwner) this.runtimeOcrStageOwnersByRequestId.set(original.requestId, staged.value.ocrOwner);
      }
      const startOperation = original ? original.start(startRequest) : this.runtimeTaskRegistry.startTask(startRequest);
      if (staged.value.ocrOwner?.startAttempt) {
        staged.value.ocrOwner.startAttempt.operation = startOperation;
      }
      const started = await startOperation;
      if (
        typeof started.requestId !== "string" ||
        started.requestId.trim().length === 0 ||
        (localStart && (started.requestId !== localStart.admission.taskId ||
          (started.status !== "queued" && started.status !== "running"))) ||
        (staged.value.ocrOwner && started.requestId !== startRequest.requestId)
      ) {
        if (localStart) {
          this.retainUnconfirmedLocalDatasetStart(localStart);
          return createFailureResult(createContractError("unavailable", "Dataset processing start was not confirmed."), context);
        }
        if (staged.value.ocrOwner) {
          retainUnconfirmedOcrStart(staged.value.ocrOwner);
          return createFailureResult(createContractError("internal",
            "Scanned-PDF preparation could not be started safely."), context);
        }
        lease?.release();
        await rm(staged.value.runtimeWorkingDir, {
          recursive: true,
          force: true,
        });
        return createFailureResult(
          createContractError(
            "internal",
            "Dataset preparation start response missing requestId.",
          ),
          context,
        );
      }
      this.runtimeWorkingDirsByRequestId.set(
        started.requestId,
        staged.value.runtimeWorkingDir,
      );
      if (localStart) {
        this.localDatasetStartsByTask.set(started.requestId, localStart);
        this.admittedLocalDatasetTaskIds.add(started.requestId);
      }
      if (staged.value.ocrOwner) {
        this.runtimeOcrStageOwnersByRequestId.set(started.requestId, staged.value.ocrOwner);
      }
      this.commandByRequestId.set(started.requestId, normalizedCommand);
      if (this.datasetVersionFinalizer) {
        this.sourceVersionLineageByRequestId.set(
          started.requestId,
          staged.value.sourceVersionLineage,
        );
      }
      if (quality) {
        this.runtimeQualityByRequestId.set(started.requestId, quality);
      }
      this.taskScopeByRequestId.set(started.requestId, {
        workspaceId: context.workspaceId,
        ...(context.organizationId
          ? { organizationId: String(context.organizationId) }
          : {}),
        ...(context.principalId
          ? { principalId: String(context.principalId) }
          : {}),
      });
      try {
        await this.taskPowerLifecycle.startTask(
          started.requestId,
          TaskType.DATASET_PREPARATION,
        );
      } catch {
        // Blocker startup failures must not fail dataset preparation.
      }
      const ownedContext = { ...context };
      lease?.start(async () => {
        if (original) await original.refreshExecution();
        const result = await this.readPrepareTrainingDataset(started.requestId, ownedContext);
        return original ? original.isSettled() : result.ok && ["succeeded", "failed", "cancelled", "review-required"].includes(result.value.status);
      }, () => original ? original.cancel() : this.runtimeTaskRegistry.cancelTask(started.requestId), async () => {
        original?.afterRuntimeStopped();
        await this.taskPowerLifecycle.completeTask(started.requestId, "failed");
        if (!this.pendingQualityReviewsByRequestId.has(started.requestId)) await this.cleanupRuntimeWorkingDir(started.requestId);
        if (original && !original.isSettled()) throw new Error("Original Dataset cleanup is pending.");
      });
      if (localStart) localStart.leaseStarted = true;
      if (staged.value.ocrOwner && lease) staged.value.ocrOwner.leaseStarted = true;
      return createSuccessResult(
        {
          requestId: started.requestId,
          taskType: "prepare-training-dataset",
          accepted: true,
          status: "queued",
        },
        context,
      );
    } catch (error) {
      if (original) {
        if (original.provesUnused()) await this.cleanupRuntimeWorkingDir(original.requestId);
        else this.retainOriginalDatasetStart(original, lease);
        return createFailureResult(createContractError("unavailable", "Original Dataset start could not be confirmed."), context);
      }
      if (localStart) {
        if (localStart.retained) this.retainUnconfirmedLocalDatasetStart(localStart);
        return createFailureResult(createContractError("unavailable", "Dataset processing start was not confirmed."), context);
      }
      if (staged.value.ocrOwner) {
        if (staged.value.ocrOwner.startAttempt) {
          // A rejected RPC does not prove that no worker started. Retain the
          // exact attempt and stage; deletion is not task retirement.
          retainUnconfirmedOcrStart(staged.value.ocrOwner);
          return createFailureResult(createContractError("internal",
            "Scanned-PDF preparation could not be started safely."), context);
        }
        lease?.release();
        const retired = await retireOcrStage(staged.value.ocrOwner);
        return createFailureResult(createContractError(retired ? "internal" : "unavailable",
          retired ? "Scanned-PDF preparation could not be started safely." : OCR_CLEANUP_UNCONFIRMED), context);
      }
      lease?.release();
      await rm(staged.value.runtimeWorkingDir, {
        recursive: true,
        force: true,
      });
      const message =
        normalizedCommand.advanced?.content?.ocrEnabled === true
          ? "Scanned-PDF preparation could not be started safely."
          : error instanceof Error
          ? error.message
          : "Failed to start dataset preparation.";
      const normalizedMessage = message.includes(
        "Python runtime failed to start or become ready",
      )
        ? `Python runtime could not be started before dataset preparation. ${message}`
        : message;
      return createFailureResult(
        createContractError("internal", normalizedMessage),
        context,
      );
    }
  }

  /** Passive projection for a host-proven accepted task. Does not materialize, save, approve or clean up results. */
  public async readAdmittedLocalDatasetStatus(requestId: string, context: ApplicationRequestContext): Promise<{
    readonly taskId: string;
    readonly state: "queued" | "running" | "processing-result" | "review-required" | "succeeded" | "failed" | "cancelled";
  } | undefined> {
    const original = this.originalDatasetOwners.get(requestId), admitted = this.localDatasetStartsByTask.get(requestId);
    // A missing/substituted original cannot fall through to an ID-based runtime
    // lookup. Normal legacy tasks retain their existing path below.
    if (admitted?.original && admitted.original !== original) return;
    try {
      if (original) {context = captureOriginalDatasetData(context); if (!original.matches(context)) return;}
      const read = async (): Promise<Awaited<ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["readAdmittedLocalDatasetStatus"]>>> => {
        const scope = this.taskScopeByRequestId.get(requestId);
        if (!this.admittedLocalDatasetTaskIds.has(requestId) || !scope || !context.organizationId || !context.principalId ||
            scope.workspaceId !== context.workspaceId || scope.organizationId !== context.organizationId ||
            scope.principalId !== context.principalId) return;
        const terminal = this.admittedLocalDatasetTerminal.get(requestId);
        if (terminal) return {taskId: requestId, state: terminal};
        if (this.pendingQualityReviewsByRequestId.has(requestId)) return {taskId: requestId, state: "review-required"};
        if (this.materializedResultsByRequestId.has(requestId)) return {taskId: requestId, state: "succeeded"};
        const status = original ? await original.read() : await this.runtimeTaskRegistry.getTaskStatus(requestId);
        if ("recordType" in status || status.requestId !== requestId || status.taskType !== TaskType.DATASET_PREPARATION) return;
        switch (status.status) {
          case "queued": case "running": case "failed": case "cancelled": return {taskId: requestId, state: status.status};
          case "succeeded": return {taskId: requestId, state: "processing-result"};
          default: return;
        }
      };
      return original ? await original.business(read) : await read();
    } catch (error) {
      // Original business withdrawal or unknown native IO discloses no status.
      if (!original) throw error;
      return;
    }
  }

  /** Pure metadata lookup for a separately proven accepted task. No file/runtime IO. */
  public peekAdmittedLocalDatasetReview(requestId: string, context: ApplicationRequestContext): PreparedLocalDatasetReview | undefined {
    const scope = this.taskScopeByRequestId.get(requestId), pending = this.pendingQualityReviewsByRequestId.get(requestId);
    if (this.materializedResultsByRequestId.has(requestId) || !this.admittedLocalDatasetTaskIds.has(requestId) || !scope || !pending || !this.isRecordedScopeOwned(scope, context) ||
        !context.organizationId || !context.principalId || !this.isRecordedScopeOwned(pending.scope, context)) return;
    const report = pending.runtimeResult.qualityReport;
    if (!isDatasetQualityReport(report)) return;
    const summary = pending.runtimeResult.summary;
    const attempt = this.admittedLocalDatasetSaves.get(requestId);
    return {taskId: requestId, reportFingerprint: report.reportFingerprint,
      policyFingerprint: `sha256:${createHash("sha256").update(JSON.stringify(report.policy), "utf8").digest("hex")}`,
      status: report.status, counts: {...report.counts}, reasonCounts: {...report.reasonCounts},
      splits: {trainRows: summary.trainRowCount, validationRows: summary.validationRowCount ?? 0, testRows: summary.testRowCount},
      approvalAllowed: report.approvalAllowed,
      saveAvailable: Boolean(this.datasetVersionFinalizer && this.datasetVersionHasher && report.approvalAllowed &&
        report.status !== "blocked" && !attempt)};
  }

  /** Acknowledged one-use admission precedes the existing serialized result save. */
  public async saveAdmittedLocalProvidedDataset(approval: DatasetQualityApprovalRequest, context: ApplicationRequestContext,
    admission: PreparedLocalDatasetSaveAdmission) {
    const unavailable = () => createFailureResult(createContractError("unavailable", "The approved dataset save could not be confirmed."), context);
    const denied = () => createFailureResult(createContractError("forbidden", "The reviewed dataset save is unavailable."), context);
    if (!approval || typeof approval.requestId !== "string" || !admission ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(admission.effectId) ||
        !context.organizationId || !context.principalId || admission.organizationId !== context.organizationId ||
        admission.workspaceId !== context.workspaceId || admission.principalId !== context.principalId ||
        admission.taskId !== approval?.requestId || admission.reportFingerprint !== approval.reportFingerprint ||
        typeof approval.outputBaseName !== "string" || !approval.outputBaseName.trim() ||
        approval.outputBaseName !== admission.outputBaseName || validateDatasetPreparationSaveName(approval.outputBaseName) ||
        typeof admission.commit !== "function" || typeof admission.issue !== "function" ||
        typeof admission.isCurrent !== "function" || typeof admission.stillAllowed !== "function") return denied();
    const current = async () => {try {return admission.isCurrent() && await admission.stillAllowed() && admission.isCurrent();} catch {return false;}};
    if (!await current()) return denied();
    return this.serialize(approval.requestId, async () => {
      const scope = this.taskScopeByRequestId.get(approval.requestId);
      if (!scope || !this.admittedLocalDatasetTaskIds.has(approval.requestId) || !this.isRecordedScopeOwned(scope, context)) return denied();
      const signature = JSON.stringify([approval.reportFingerprint, approval.outputBaseName]);
      const previous = this.admittedLocalDatasetSaves.get(approval.requestId);
      if (previous) {
        const saved = this.materializedResultsByRequestId.get(approval.requestId);
        if (previous.effectId === admission.effectId && previous.signature === signature && previous.phase === "complete" &&
            saved && await current())
          return createSuccessResult({requestId: approval.requestId, taskType: "prepare-training-dataset" as const,
            status: "succeeded" as const, result: saved}, context);
        return unavailable();
      }
      const review = this.peekAdmittedLocalDatasetReview(approval.requestId, context);
      if (!review?.saveAvailable || review.reportFingerprint !== approval.reportFingerprint || !await current()) return denied();
      const attempt = {effectId: admission.effectId, signature, phase: "reserving" as "reserving" | "issued" | "unconfirmed" | "complete"};
      this.admittedLocalDatasetSaves.set(approval.requestId, attempt);
      let issued: "issued" | "denied" | "unconfirmed";
      try {issued = await admission.issue();} catch {issued = "unconfirmed";}
      if (issued !== "issued") {
        if (issued === "denied") this.admittedLocalDatasetSaves.delete(approval.requestId);
        else attempt.phase = "unconfirmed";
        return issued === "denied" ? denied() : unavailable();
      }
      // Issuance admits this finite artifact attempt. The internal commit port
      // still owns the current-authority metadata/publication fence. Outward
      // loss never justifies repeated IO or erasing a confirmed causal receipt.
      attempt.phase = "issued";
      try {
        const outcome = await this.performApprovePreparedTrainingDataset(approval, context, admission);
        // Post-commit staging cleanup may fail after the immutable result and
        // causal receipt are confirmed. Do not permit another save or hide the
        // saved business result; existing cleanup guards still own retirement.
        attempt.phase = outcome.ok || this.materializedResultsByRequestId.has(approval.requestId) ? "complete" : "unconfirmed";
        return outcome.ok ? outcome : unavailable();
      } catch {attempt.phase = "unconfirmed"; return unavailable();}
    });
  }

  public async readPrepareTrainingDataset(requestId: string, context?: ApplicationRequestContext): Promise<Awaited<ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["performReadPrepareTrainingDataset"]>>> {
    if (this.originalDatasetPreparation || this.originalDatasetOwners.size > 0) {
      try {context = captureOriginalDatasetData(context);}
      catch {return createFailureResult(createContractError("validation", "Dataset request could not be confirmed."));}
    }
    return this.originalBusiness(requestId, context, () => this.readOwnedPrepareTrainingDataset(requestId, context));
  }

  private async readOwnedPrepareTrainingDataset(requestId: string, context?: ApplicationRequestContext): Promise<Awaited<ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["performReadPrepareTrainingDataset"]>>> {
    const key = JSON.stringify([context?.organizationId, context?.principalId, context?.workspaceId, requestId]);
    const existing = this.reads.get(key);
    if (existing) return existing;
    const operation = this.serialize(requestId, () => this.performReadPrepareTrainingDataset(requestId, context));
    this.reads.set(key, operation);
    try { return await operation; } finally { this.reads.delete(key); }
  }

  private async performReadPrepareTrainingDataset(
    requestId: string,
    context?: ApplicationRequestContext,
  ): Promise<
    ContractResult<
      | RuntimeTaskStatusRecord
      | {
          requestId: string;
          taskType: string;
          status: "succeeded" | "review-required";
          result: PrepareTrainingDatasetFromArtifactsValue;
        }
    >
  > {
    try {
      if (!isWorkspaceId(context?.workspaceId)) {
        return createFailureResult(
          createContractError(
            "validation",
            "Workspace id is required for dataset preparation status reads.",
          ),
          context,
        );
      }
      const recordedScope = this.taskScopeByRequestId.get(requestId);
      if (recordedScope && !this.isRecordedScopeOwned(recordedScope, context)) {
        return createFailureResult(
          createContractError(
            "not-found",
            "Dataset preparation task was not found.",
          ),
          context,
        );
      }
      const pendingReview =
        this.pendingQualityReviewsByRequestId.get(requestId);
      if (pendingReview) {
        return createSuccessResult(
          {
            requestId,
            taskType: "prepare-training-dataset",
            status: "review-required",
            result: pendingReview.evidence,
          },
          context,
        );
      }
      const cached = this.materializedResultsByRequestId.get(requestId);
      if (cached) {
        await this.taskPowerLifecycle.completeTask(requestId, "succeeded");
        await this.cleanupRuntimeWorkingDir(requestId);
        return createSuccessResult(
          {
            requestId,
            taskType: "prepare-training-dataset",
            status: "succeeded",
            result: cached,
          },
          context,
        );
      }
      const original = this.originalDatasetOwners.get(requestId);
      const statusRecord = original ? await original.read() : await this.runtimeTaskRegistry.getTaskStatus(requestId);
      if (
        "recordType" in statusRecord
          ? statusRecord.recordType !== "not-found"
          : !this.isTaskOwnedByScope(statusRecord, context)
      ) {
        return createFailureResult(
          createContractError(
            "not-found",
            "Dataset preparation task was not found.",
          ),
          context,
        );
      }
      if (original && ["succeeded", "failed", "cancelled"].includes(statusRecord.status) && !await original.refreshExecution()) {
        return createSuccessResult({requestId, workspaceId: createWorkspaceId(context.workspaceId),
          taskType: TaskType.DATASET_PREPARATION, status: "running" as const, concurrencyClass: statusRecord.concurrencyClass,
          progress: {message: statusRecord.status === "failed" ? "Dataset preparation failed. Finishing cleanup." :
            statusRecord.status === "cancelled" ? "Finishing dataset cancellation." : "Finishing dataset preparation."}}, context);
      }
      if (statusRecord.status === "succeeded" && statusRecord.data) {
        let terminalStatus: RuntimeTaskStatus = statusRecord.status;
        let retainForReview = false;
        try {
          const command = this.commandByRequestId.get(requestId);
          if (!command) {
            throw new Error(
              `Dataset preparation command context missing for request '${requestId}'.`,
            );
          }
          if (!isPrepareTrainingDatasetResult(statusRecord.data)) {
            throw new Error(
              `Dataset preparation runtime result is invalid for request '${requestId}'.`,
            );
          }
          const runtimeWorkingDirectory =
            this.runtimeWorkingDirsByRequestId.get(requestId);
          if (!runtimeWorkingDirectory) {
            throw new Error(
              "Dataset preparation runtime working directory is unavailable.",
            );
          }
          const quality = this.runtimeQualityByRequestId.get(requestId);
          if (quality?.reviewRequired) {
            try {
              const reviewEvidence = await this.materializeReviewEvidence(
                command,
                statusRecord.data,
                runtimeWorkingDirectory,
                quality,
                context, original,
              );
              const scope = this.taskScopeByRequestId.get(requestId);
              if (!scope) {
                throw new Error(
                  "Dataset preparation review scope is unavailable.",
                );
              }
              this.pendingQualityReviewsByRequestId.set(requestId, {
                command,
                runtimeResult: statusRecord.data,
                runtimeWorkingDirectory,
                quality,
                evidence: reviewEvidence.value,
                evidenceStorageKeys: reviewEvidence.storageKeys,
                ...(reviewEvidence.reviewStorage
                  ? { reviewStorage: reviewEvidence.reviewStorage }
                  : {}),
                scope,
              });
              retainForReview = true;
              return createSuccessResult(
                {
                  requestId: statusRecord.requestId,
                  taskType: "prepare-training-dataset",
                  status: "review-required",
                  result: reviewEvidence.value,
                },
                context,
              );
            } catch (error) {
              throw error;
            }
          }
          const materialized = await this.materializeRuntimeResult(
            command,
            statusRecord.data,
            runtimeWorkingDirectory,
            context, original,
          );
          const finalized = await this.finalizeDatasetVersion(
            requestId,
            command,
            statusRecord.data,
            materialized,
            context,
          );
          this.materializedResultsByRequestId.set(requestId, finalized);
          return createSuccessResult(
            {
              requestId: statusRecord.requestId,
              taskType: "prepare-training-dataset",
              status: "succeeded",
              result: finalized,
            },
            context,
          );
        } catch (error) {
          terminalStatus = "failed";
          if (this.admittedLocalDatasetTaskIds.has(requestId)) this.admittedLocalDatasetTerminal.set(requestId, "failed");
          throw error;
        } finally {
          await this.taskPowerLifecycle.completeTask(requestId, terminalStatus);
          if (!retainForReview) {
            await this.cleanupRuntimeWorkingDir(requestId);
          }
        }
      }
      if (
        statusRecord.status === "succeeded" ||
        statusRecord.status === "failed" ||
        statusRecord.status === "cancelled"
      ) {
        if (this.admittedLocalDatasetTaskIds.has(requestId) && statusRecord.status === "succeeded")
          this.admittedLocalDatasetTerminal.set(requestId, "failed");
        await this.taskPowerLifecycle.completeTask(
          requestId,
          statusRecord.status,
        );
        await this.cleanupRuntimeWorkingDir(requestId);
      }
      return createSuccessResult(statusRecord, context);
    } catch (error) {
      return createFailureResult(
        createContractError(
          "internal",
          error instanceof Error
            ? error.message
            : "Failed to read dataset preparation status.",
        ),
        context,
      );
    }
  }

  public async cancelPrepareTrainingDataset(requestId: string, context?: ApplicationRequestContext): Promise<Awaited<ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["performCancel"]>>> {
    if (this.originalDatasetPreparation || this.originalDatasetOwners.size > 0) {
      try {context = captureOriginalDatasetData(context);}
      catch {return createFailureResult(createContractError("validation", "Dataset request could not be confirmed."));}
    }
    return this.originalBusiness(requestId, context, () => this.cancelOwnedPrepareTrainingDataset(requestId, context));
  }

  private async cancelOwnedPrepareTrainingDataset(requestId: string, context?: ApplicationRequestContext): Promise<Awaited<ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["performCancel"]>>> {
    return this.serialize(requestId, () => this.performCancel(requestId, context));
  }

  private async performCancel(
    requestId: string,
    context?: ApplicationRequestContext,
  ): Promise<
    ContractResult<{
      requestId: string;
      cancelled: boolean;
      status: "cancelled" | "running" | "unknown";
    }>
  > {
    try {
      const saving = this.admittedLocalDatasetSaves.get(requestId);
      const savedScope = this.taskScopeByRequestId.get(requestId);
      if (saving && saving.phase !== "complete" && savedScope && context && this.isRecordedScopeOwned(savedScope, context))
        return createFailureResult(createContractError("unavailable", "The approved dataset save could not be confirmed."), context);
      if (!isWorkspaceId(context?.workspaceId)) {
        return createFailureResult(
          createContractError(
            "validation",
            "Workspace id is required for dataset preparation cancellation.",
          ),
          context,
        );
      }
      const pendingReview =
        this.pendingQualityReviewsByRequestId.get(requestId);
      if (pendingReview) {
        if (!this.isRecordedScopeOwned(pendingReview.scope, context)) {
          return createFailureResult(
            createContractError(
              "not-found",
              "Dataset preparation task was not found.",
            ),
            context,
          );
        }
        await this.deleteStoredArtifacts(
          [
            ...pendingReview.evidenceStorageKeys,
            ...(pendingReview.reviewStorage
              ? [pendingReview.reviewStorage.key]
              : []),
          ],
          context,
        );
        this.pendingQualityReviewsByRequestId.delete(requestId);
        if (this.admittedLocalDatasetTaskIds.has(requestId)) this.admittedLocalDatasetTerminal.set(requestId, "cancelled");
        await this.taskPowerLifecycle.completeTask(requestId, "cancelled");
        await this.cleanupRuntimeWorkingDir(requestId);
        return createSuccessResult(
          {
            requestId,
            cancelled: true,
            status: "cancelled",
          },
          context,
        );
      }
      const original = this.originalDatasetOwners.get(requestId);
      const statusRecord = original ? await original.read() : await this.runtimeTaskRegistry.getTaskStatus(requestId);
      if (
        ("recordType" in statusRecord &&
          statusRecord.recordType === "not-found") ||
        !this.isTaskOwnedByScope(statusRecord, context)
      ) {
        return createFailureResult(
          createContractError(
            "not-found",
            "Dataset preparation task was not found.",
          ),
          context,
        );
      }
      const cancellation = original ? await original.cancel() : await this.runtimeTaskRegistry.cancelTask(requestId);
      const status =
        cancellation.cancelled || cancellation.status === "cancelled"
          ? "cancelled"
          : cancellation.status === "running"
            ? "running"
            : "unknown";
      if (original && status === "cancelled" && !await original.refreshExecution())
        return createSuccessResult({requestId, cancelled: false, status: "running" as const}, context);
      if (status === "cancelled") {
        if (this.admittedLocalDatasetTaskIds.has(requestId)) this.admittedLocalDatasetTerminal.set(requestId, "cancelled");
        await this.taskPowerLifecycle.completeTask(requestId, "cancelled");
        await this.cleanupRuntimeWorkingDir(requestId);
      }
      return createSuccessResult(
        {
          requestId,
          cancelled: status === "cancelled",
          status,
        },
        context,
      );
    } catch {
      return createFailureResult(
        createContractError(
          "internal",
          "Failed to cancel dataset preparation.",
        ),
        context,
      );
    }
  }

  public async readPreparedDatasetQualityReviewPage(input: ReadPreparedDatasetQualityReviewPageInput,
    context?: ApplicationRequestContext): Promise<ContractResult<DatasetQualityReviewPage>> {
    if (this.originalDatasetPreparation || this.originalDatasetOwners.size > 0) {
      try {input = captureOriginalDatasetData(input); context = captureOriginalDatasetData(context);}
      catch {return createFailureResult(createContractError("validation", "Dataset request could not be confirmed."));}
    }
    return this.originalBusiness(input?.requestId, context, () => this.readOwnedDatasetQualityReviewPage(input, context));
  }

  private async readOwnedDatasetQualityReviewPage(
    input: ReadPreparedDatasetQualityReviewPageInput,
    context?: ApplicationRequestContext,
  ): Promise<ContractResult<DatasetQualityReviewPage>> {
    const original = this.originalDatasetOwners.get(input?.requestId);
    const line = parseDatasetQualityReviewLineId(input?.lineId);
    if (
      !isWorkspaceId(context?.workspaceId) ||
      !isRecord(input) ||
      typeof input.requestId !== "string" ||
      input.requestId.trim().length === 0 ||
      typeof input.reportFingerprint !== "string" ||
      !DATASET_QUALITY_REPORT_FINGERPRINT_PATTERN.test(
        input.reportFingerprint,
      ) ||
      !line ||
      !Number.isSafeInteger(input.page) ||
      input.page < 0
    ) {
      return createFailureResult(
        createContractError(
          "validation",
          "A valid workspace, task, report line, fingerprint, and page are required.",
        ),
        context,
      );
    }
    const pending = this.pendingQualityReviewsByRequestId.get(input.requestId);
    if (!pending || !this.isRecordedScopeOwned(pending.scope, context)) {
      return createFailureResult(
        createContractError(
          "not-found",
          "Dataset preparation review was not found.",
        ),
        context,
      );
    }
    const report = pending.runtimeResult.qualityReport;
    if (
      !isDatasetQualityReport(report) ||
      !fingerprintsMatch(report.reportFingerprint, input.reportFingerprint)
    ) {
      return createFailureResult(
        createContractError(
          "conflict",
          "Dataset preparation review changed. Reload the results and retry.",
        ),
        context,
      );
    }
    const totalRows =
      line.kind === "ready"
        ? report.counts.acceptedRows
        : line.reason
          ? (report.reasonCounts[line.reason] ?? 0)
          : report.counts.quarantinedRows;
    if (
      input.page * DATASET_QUALITY_REVIEW_PAGE_SIZE >= totalRows &&
      totalRows > 0
    ) {
      return createFailureResult(
        createContractError(
          "validation",
          "The requested review page is outside the available rows.",
        ),
        context,
      );
    }
    if (totalRows === 0) {
      return createSuccessResult(
        {
          lineId: input.lineId,
          page: input.page,
          pageSize: DATASET_QUALITY_REVIEW_PAGE_SIZE,
          totalRows,
          rows: [],
        },
        context,
      );
    }
    try {
      const storage =
        line.kind === "ready"
          ? pending.reviewStorage
          : pending.evidence.outputs.local?.quarantine
            ? {
                key: String(
                  pending.evidence.outputs.local.quarantine.storage.key,
                ),
                sha256:
                  pending.evidence.outputs.local.quarantine.storage.checksum
                    ?.algorithm === "sha256"
                    ? pending.evidence.outputs.local.quarantine.storage.checksum
                        .value
                    : undefined,
              }
            : undefined;
      if (!storage) {
        throw new Error("Dataset preparation review data is unavailable.");
      }
      const retrieved = await (original ? this.originalEffect(original, () => this.storage.retrieveArtifact<Uint8Array>(
        createRetrieveArtifactRequest(storage.key),
        context,
      )) : this.storage.retrieveArtifact<Uint8Array>(
        createRetrieveArtifactRequest(storage.key),
        context,
      ));
      if (
        !retrieved.ok ||
        !(retrieved.value.content instanceof Uint8Array) ||
        retrieved.value.content.byteLength === 0 ||
        retrieved.value.content.byteLength > DATASET_QUALITY_REVIEW_MAX_BYTES
      ) {
        throw new Error("Dataset preparation review data is unavailable.");
      }
      if (
        storage.sha256 &&
        createHash("sha256").update(retrieved.value.content).digest("hex") !==
          storage.sha256
      ) {
        throw new Error(
          "Dataset preparation review data failed integrity checks.",
        );
      }
      const rows = await readDatasetQualityReviewJsonlPage(
        retrieved.value.content,
        line,
        input.page,
        totalRows,
      );
      return createSuccessResult(
        {
          lineId: input.lineId,
          page: input.page,
          pageSize: DATASET_QUALITY_REVIEW_PAGE_SIZE,
          totalRows,
          rows,
        },
        context,
      );
    } catch {
      return createFailureResult(
        createContractError(
          "unavailable",
          "Dataset preparation review data could not be read.",
        ),
        context,
      );
    }
  }

  public async approvePreparedTrainingDataset(approval: DatasetQualityApprovalRequest, context?: ApplicationRequestContext): Promise<Awaited<ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["performApprovePreparedTrainingDataset"]>>> {
    if (this.originalDatasetPreparation || this.originalDatasetOwners.size > 0) {
      try {approval = captureOriginalDatasetData(approval); context = captureOriginalDatasetData(context);}
      catch {return createFailureResult(createContractError("validation", "Dataset request could not be confirmed."));}
    }
    return this.originalBusiness(approval?.requestId, context, () => this.approveOwnedPreparedTrainingDataset(approval, context));
  }

  private async approveOwnedPreparedTrainingDataset(
    approval: DatasetQualityApprovalRequest, context?: ApplicationRequestContext,
  ): Promise<Awaited<ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["performApprovePreparedTrainingDataset"]>>> {
    const scope = this.taskScopeByRequestId.get(approval?.requestId);
    if (!scope || !context || !this.isRecordedScopeOwned(scope, context)) return this.performApprovePreparedTrainingDataset(approval, context);
    const saving = this.admittedLocalDatasetSaves.get(approval?.requestId);
    if (saving && saving.phase !== "complete")
      return createFailureResult(createContractError("unavailable", "The approved dataset save could not be confirmed."), context);
    const signature = JSON.stringify([approval.reportFingerprint, approval.outputBaseName ?? null]);
    const current = this.approvals.get(approval.requestId);
    if (current) {
      if (current.signature === signature) return current.operation;
      return createFailureResult(createContractError("conflict", "A different dataset review action is already in progress."), context);
    }
    const operation = this.serialize(approval.requestId, () => this.performApprovePreparedTrainingDataset(approval, context));
    this.approvals.set(approval.requestId, { signature, operation });
    try { return await operation; } finally { this.approvals.delete(approval.requestId); }
  }

  private async performApprovePreparedTrainingDataset(
    approval: DatasetQualityApprovalRequest,
    context?: ApplicationRequestContext,
    admission?: DatasetVersionCommitAdmission,
  ): Promise<
    ContractResult<{
      requestId: string;
      taskType: "prepare-training-dataset";
      status: "succeeded";
      result: PrepareTrainingDatasetFromArtifactsValue;
    }>
  > {
    const original = this.originalDatasetOwners.get(approval?.requestId);
    if (
      !isWorkspaceId(context?.workspaceId) ||
      !isRecord(approval) ||
      typeof approval.requestId !== "string" ||
      approval.requestId.trim().length === 0 ||
      typeof approval.reportFingerprint !== "string" ||
      !DATASET_QUALITY_REPORT_FINGERPRINT_PATTERN.test(
        approval.reportFingerprint,
      )
    ) {
      return createFailureResult(
        createContractError(
          "validation",
          "A valid workspace, task, and review fingerprint are required.",
        ),
        context,
      );
    }
    const saveNameError = validateDatasetPreparationSaveName(
      approval.outputBaseName,
    );
    if (saveNameError) {
      return createFailureResult(
        createContractError("validation", saveNameError),
        context,
      );
    }
    // Ordinary approval may have queued before an admitted save installed its
    // attempt. Recheck inside the serialized owner, immediately before effects.
    const saving = this.admittedLocalDatasetSaves.get(approval.requestId);
    const savingScope = this.taskScopeByRequestId.get(approval.requestId);
    if (!admission && saving && saving.phase !== "complete" && savingScope && this.isRecordedScopeOwned(savingScope, context))
      return createFailureResult(createContractError("unavailable", "The approved dataset save could not be confirmed."), context);
    const receipt = this.materializedResultsByRequestId.get(approval.requestId);
    const receiptScope = this.taskScopeByRequestId.get(approval.requestId);
    if (receipt && receiptScope && this.isRecordedScopeOwned(receiptScope, context)) {
      if (this.approvedSignatures.get(approval.requestId) !== JSON.stringify([approval.reportFingerprint, approval.outputBaseName ?? null])) return createFailureResult(createContractError("conflict", "Dataset review has already been resolved."), context);
      await this.cleanupRuntimeWorkingDir(approval.requestId);
      return createSuccessResult({ requestId: approval.requestId, taskType: "prepare-training-dataset" as const, status: "succeeded" as const, result: receipt }, context);
    }
    const pending = this.pendingQualityReviewsByRequestId.get(
      approval.requestId,
    );
    if (!pending || !this.isRecordedScopeOwned(pending.scope, context)) {
      return createFailureResult(
        createContractError(
          "not-found",
          "Dataset preparation review was not found.",
        ),
        context,
      );
    }
    const qualityReport = pending.runtimeResult.qualityReport;
    if (
      !isDatasetQualityReport(qualityReport) ||
      !fingerprintsMatch(
        approval.reportFingerprint,
        qualityReport.reportFingerprint,
      )
    ) {
      return createFailureResult(
        createContractError(
          "conflict",
          "The data review changed. Review the latest results before approving.",
        ),
        context,
      );
    }
    if (!qualityReport.approvalAllowed || qualityReport.status === "blocked") {
      return createFailureResult(
        createContractError(
          "conflict",
          "This dataset is blocked. Correct the data issues before approval.",
        ),
        context,
      );
    }

    try {
      const outputNameWasProvided = approval.outputBaseName !== undefined;
      const approvedOutputBaseName = outputNameWasProvided
        ? approval.outputBaseName!.trim() || undefined
        : pending.command.output.naming?.baseName;
      const approvedCommand = outputNameWasProvided
        ? {
            ...pending.command,
            output: {
              ...pending.command.output,
              naming: {
                ...pending.command.output.naming,
                baseName: approvedOutputBaseName,
              },
            },
          }
        : pending.command;
      const approvedRuntimeResult = outputNameWasProvided
        ? applyApprovedDatasetSaveName(
            pending.runtimeResult,
            approval.outputBaseName!,
          )
        : pending.runtimeResult;
      const materialized = await this.materializeRuntimeResult(
        approvedCommand,
        approvedRuntimeResult,
        pending.runtimeWorkingDirectory,
        context, this.originalDatasetOwners.get(approval.requestId),
      );
      const approved: PrepareTrainingDatasetFromArtifactsValue = {
        ...materialized,
        outputs: {
          ...materialized.outputs,
          local: {
            ...pending.evidence.outputs.local,
            ...materialized.outputs.local,
          },
        },
        qualityReport,
        review: {
          state: "approved",
          reportFingerprint: qualityReport.reportFingerprint,
          approvalAllowed: true,
        },
      };
      const finalized = await this.finalizeDatasetVersion(
        approval.requestId,
        approvedCommand,
        approvedRuntimeResult,
        approved,
        context,
        admission,
      );
      if (pending.reviewStorage) {
        await this.deleteStoredArtifacts([pending.reviewStorage.key], context);
      }
      this.materializedResultsByRequestId.set(approval.requestId, finalized);
      this.approvedSignatures.set(approval.requestId, JSON.stringify([approval.reportFingerprint, approval.outputBaseName ?? null]));
      this.pendingQualityReviewsByRequestId.delete(approval.requestId);
      await this.taskPowerLifecycle.completeTask(
        approval.requestId,
        "succeeded",
      );
      await this.cleanupRuntimeWorkingDir(approval.requestId);
      return createSuccessResult(
        {
          requestId: approval.requestId,
          taskType: "prepare-training-dataset",
          status: "succeeded",
          result: finalized,
        },
        context,
      );
    } catch {
      return createFailureResult(
        createContractError(
          "internal",
          "The reviewed dataset could not be saved. Try again.",
        ),
        context,
      );
    }
  }

  private async materializeReviewEvidence(
    command: PrepareTrainingDatasetFromArtifactsCommand,
    runtimeResult: PrepareTrainingDatasetResult,
    runtimeWorkingDirectory: string,
    quality: DatasetQualityRuntimeConfig,
    context?: ApplicationRequestContext,
    original?: OriginalDatasetPreparationSession,
  ): Promise<{
    value: PrepareTrainingDatasetFromArtifactsValue;
    storageKeys: string[];
    reviewStorage?: { key: string; sha256: string };
  }> {
    validateRuntimeSplitOutputs(runtimeResult);
    const report = runtimeResult.qualityReport;
    if (
      !isDatasetQualityReport(report) ||
      !report.reviewRequired ||
      !isDeepStrictEqual(report.policy, quality.effectivePolicy) ||
      report.counts.acceptedRows !== runtimeResult.summary.datasetRowCount ||
      report.counts.quarantinedRows !==
        (runtimeResult.summary.quarantinedRowCount ?? 0) ||
      report.counts.inputRows >
        quality.effectivePolicy.maxRowsPerSource *
          command.sourceArtifactIds.length ||
      report.approvalAllowed !== report.counts.acceptedRows > 0 ||
      (report.status === "blocked") !== (report.counts.acceptedRows === 0)
    ) {
      throw new Error(
        "Dataset preparation returned invalid or mismatched quality evidence.",
      );
    }
    const reportOutputs = runtimeResult.outputs.filter(
      (output) => output.role === "report",
    );
    const quarantineOutputs = runtimeResult.outputs.filter(
      (output) => output.role === "quarantine",
    );
    const reviewOutputs = runtimeResult.outputs.filter(
      (output) => output.role === "review",
    );
    if (
      reportOutputs.length !== 1 ||
      quarantineOutputs.length > 1 ||
      reviewOutputs.length !== (report.counts.acceptedRows > 0 ? 1 : 0) ||
      report.counts.quarantinedRows > 0 !== (quarantineOutputs.length === 1)
    ) {
      throw new Error(
        "Dataset preparation quality evidence outputs are incomplete.",
      );
    }
    const reviewOutput = reviewOutputs[0];
    if (
      reviewOutput &&
      (reviewOutput.mediaType !== "application/x-ndjson" ||
        !isRecord(reviewOutput.metadata) ||
        reviewOutput.metadata.rowCount !== report.counts.acceptedRows ||
        reviewOutput.metadata.reportFingerprint !== report.reportFingerprint)
    ) {
      throw new Error(
        "Dataset preparation review rows do not match the quality report.",
      );
    }

    const storageKeys: string[] = [];
    let reviewStorage: { key: string; sha256: string } | undefined;
    const local: NonNullable<
      PrepareTrainingDatasetFromArtifactsValue["outputs"]["local"]
    > = {};
    try {
      const reportPath = await (original ? this.originalEffect(original, () => resolveRuntimeOutputPath(
        runtimeWorkingDirectory,
        reportOutputs[0].outputHandle,
      )) : resolveRuntimeOutputPath(
        runtimeWorkingDirectory,
        reportOutputs[0].outputHandle,
      ));
      const reportBytes = await (original ? this.originalEffect(original, () => readBoundedOutput(
        reportPath,
        DATASET_QUALITY_REPORT_MAX_BYTES,
        "quality report",
      )) : readBoundedOutput(
        reportPath,
        DATASET_QUALITY_REPORT_MAX_BYTES,
        "quality report",
      ));
      let parsedReport: unknown;
      try {
        parsedReport = JSON.parse(Buffer.from(reportBytes).toString("utf8"));
      } catch {
        throw new Error("Dataset preparation quality report is invalid.");
      }
      if (
        !isDatasetQualityReport(parsedReport) ||
        !fingerprintsMatch(
          parsedReport.reportFingerprint,
          report.reportFingerprint,
        )
      ) {
        throw new Error(
          "Dataset preparation quality report does not match runtime evidence.",
        );
      }
      const reportName = reportOutputs[0].name + ".json";
      const reportStore = await (original ? this.originalEffect(original, () => this.storage.storeArtifact(
        createStoreArtifactRequest(reportBytes, {
          descriptor: {
            key: buildGeneratedDatasetStorageKey(
              reportOutputs[0].name,
              "json",
              this.now(),
            ),
            mediaType: "application/json",
            metadata: {
              workspaceId: context?.workspaceId,
              originalFileName: reportName,
              runtimeRole: "report",
              reportFingerprint: report.reportFingerprint,
            },
          },
        }),
        context,
      )) : this.storage.storeArtifact(
        createStoreArtifactRequest(reportBytes, {
          descriptor: {
            key: buildGeneratedDatasetStorageKey(
              reportOutputs[0].name,
              "json",
              this.now(),
            ),
            mediaType: "application/json",
            metadata: {
              workspaceId: context?.workspaceId,
              originalFileName: reportName,
              runtimeRole: "report",
              reportFingerprint: report.reportFingerprint,
            },
          },
        }),
        context,
      ));
      if (!reportStore.ok) {
        throw new Error(reportStore.error.message);
      }
      storageKeys.push(String(reportStore.value.key));
      local.report = createStagedArtifactDescriptorFromStorageObjectDescriptor(
        reportStore.value,
        { sourceKind: "runtime", originalName: reportName },
      );
      await rm(reportPath, { force: true });

      const quarantineOutput = quarantineOutputs[0];
      if (quarantineOutput) {
        const quarantinePath = await (original ? this.originalEffect(original, () => resolveRuntimeOutputPath(
          runtimeWorkingDirectory,
          quarantineOutput.outputHandle,
        )) : resolveRuntimeOutputPath(
          runtimeWorkingDirectory,
          quarantineOutput.outputHandle,
        ));
        const quarantineBytes = await (original ? this.originalEffect(original, () => readBoundedOutput(
          quarantinePath,
          DATASET_QUALITY_QUARANTINE_MAX_BYTES,
          "quality quarantine",
        )) : readBoundedOutput(
          quarantinePath,
          DATASET_QUALITY_QUARANTINE_MAX_BYTES,
          "quality quarantine",
        ));
        validateQuarantineOutput(
          quarantineBytes,
          report,
          command.sourceArtifactIds,
        );
        const quarantineName = quarantineOutput.name + ".jsonl";
        const quarantineSha256 = createHash("sha256")
          .update(quarantineBytes)
          .digest("hex");
        const quarantineStore = await (original ? this.originalEffect(original, () => this.storage.storeArtifact(
          createStoreArtifactRequest(quarantineBytes, {
            descriptor: {
              key: buildGeneratedDatasetStorageKey(
                quarantineOutput.name,
                "jsonl",
                this.now(),
              ),
              mediaType: "application/x-ndjson",
              checksum: { algorithm: "sha256", value: quarantineSha256 },
              metadata: {
                workspaceId: context?.workspaceId,
                originalFileName: quarantineName,
                runtimeRole: "quarantine",
                reportFingerprint: report.reportFingerprint,
                rowCount: report.counts.quarantinedRows,
              },
            },
          }),
          context,
        )) : this.storage.storeArtifact(
          createStoreArtifactRequest(quarantineBytes, {
            descriptor: {
              key: buildGeneratedDatasetStorageKey(
                quarantineOutput.name,
                "jsonl",
                this.now(),
              ),
              mediaType: "application/x-ndjson",
              checksum: { algorithm: "sha256", value: quarantineSha256 },
              metadata: {
                workspaceId: context?.workspaceId,
                originalFileName: quarantineName,
                runtimeRole: "quarantine",
                reportFingerprint: report.reportFingerprint,
                rowCount: report.counts.quarantinedRows,
              },
            },
          }),
          context,
        ));
        if (!quarantineStore.ok) {
          throw new Error(quarantineStore.error.message);
        }
        storageKeys.push(String(quarantineStore.value.key));
        local.quarantine =
          createStagedArtifactDescriptorFromStorageObjectDescriptor(
            quarantineStore.value,
            { sourceKind: "runtime", originalName: quarantineName },
          );
      }

      if (reviewOutput) {
        const reviewPath = await (original ? this.originalEffect(original, () => resolveRuntimeOutputPath(
          runtimeWorkingDirectory,
          reviewOutput.outputHandle,
        )) : resolveRuntimeOutputPath(
          runtimeWorkingDirectory,
          reviewOutput.outputHandle,
        ));
        const reviewBytes = await (original ? this.originalEffect(original, () => readBoundedOutput(
          reviewPath,
          DATASET_QUALITY_REVIEW_MAX_BYTES,
          "review rows",
        )) : readBoundedOutput(
          reviewPath,
          DATASET_QUALITY_REVIEW_MAX_BYTES,
          "review rows",
        ));
        validateDatasetQualityReviewJsonl(
          reviewBytes,
          report.counts.acceptedRows,
        );
        const reviewName = reviewOutput.name + ".jsonl";
        const reviewSha256 = createHash("sha256")
          .update(reviewBytes)
          .digest("hex");
        const reviewStore = await (original ? this.originalEffect(original, () => this.storage.storeArtifact(
          createStoreArtifactRequest(reviewBytes, {
            descriptor: {
              key: buildGeneratedDatasetStorageKey(
                reviewOutput.name,
                "jsonl",
                this.now(),
              ),
              mediaType: "application/x-ndjson",
              checksum: { algorithm: "sha256", value: reviewSha256 },
              metadata: {
                workspaceId: context?.workspaceId,
                originalFileName: reviewName,
                runtimeRole: "review",
                reportFingerprint: report.reportFingerprint,
                rowCount: report.counts.acceptedRows,
              },
            },
          }),
          context,
        )) : this.storage.storeArtifact(
          createStoreArtifactRequest(reviewBytes, {
            descriptor: {
              key: buildGeneratedDatasetStorageKey(
                reviewOutput.name,
                "jsonl",
                this.now(),
              ),
              mediaType: "application/x-ndjson",
              checksum: { algorithm: "sha256", value: reviewSha256 },
              metadata: {
                workspaceId: context?.workspaceId,
                originalFileName: reviewName,
                runtimeRole: "review",
                reportFingerprint: report.reportFingerprint,
                rowCount: report.counts.acceptedRows,
              },
            },
          }),
          context,
        ));
        if (!reviewStore.ok) {
          throw new Error(reviewStore.error.message);
        }
        reviewStorage = {
          key: String(reviewStore.value.key),
          sha256: reviewSha256,
        };
        await rm(reviewPath, { force: true });
      }

      return {
        value: this.buildResultValue(
          command,
          runtimeResult,
          { local },
          {
            state: "review-required",
            reportFingerprint: report.reportFingerprint,
            approvalAllowed: report.approvalAllowed,
          },
        ),
        storageKeys,
        ...(reviewStorage ? { reviewStorage } : {}),
      };
    } catch (error) {
      await this.deleteStoredArtifacts(
        [...storageKeys, ...(reviewStorage ? [reviewStorage.key] : [])],
        context,
      );
      throw error;
    }
  }

  private async materializeRuntimeResult(
    command: PrepareTrainingDatasetFromArtifactsCommand,
    runtimeResult: PrepareTrainingDatasetResult,
    runtimeWorkingDirectory: string,
    context?: ApplicationRequestContext,
    original?: OriginalDatasetPreparationSession,
  ): Promise<PrepareTrainingDatasetFromArtifactsValue> {
    validateRuntimeSplitOutputs(runtimeResult);
    const datasetOutput = runtimeResult.outputs.find(
      (output) => output.role === "dataset" || output.role === "artifact",
    );
    if (!datasetOutput) {
      throw new Error(
        "Dataset preparation runtime result is missing a dataset output.",
      );
    }

    const datasetOutputPath = await (original ? this.originalEffect(original, () => resolveRuntimeOutputPath(
      runtimeWorkingDirectory,
      datasetOutput.outputHandle,
    )) : resolveRuntimeOutputPath(
      runtimeWorkingDirectory,
      datasetOutput.outputHandle,
    ));
    await (original ? this.originalEffect(original, () => validateDatasetOutput(datasetOutputPath, command.output.format)) : validateDatasetOutput(datasetOutputPath, command.output.format));
    const datasetBytes = new Uint8Array(await (original ? this.originalEffect(original, () => readFile(datasetOutputPath)) : readFile(datasetOutputPath)));
    const outputDestinations = resolveOutputDestinations(command.output);
    const huggingFaceDestination = outputDestinations.huggingFace;
    const resultOutputs: PrepareTrainingDatasetFromArtifactsValue["outputs"] =
      {};
    const storedLocalKeys: string[] = [];

    try {
      if (outputDestinations.local || this.datasetVersionFinalizer) {
        const storageKey = buildGeneratedDatasetStorageKey(
          datasetOutput.name,
          command.output.format,
          this.now(),
        );
        const originalFileName = `${datasetOutput.name}.${command.output.format}`;
        const storeDataset = await (original ? this.originalEffect(original, () => this.storage.storeArtifact(
          createStoreArtifactRequest(datasetBytes, {
            descriptor: {
              key: storageKey,
              mediaType: datasetOutput.mediaType,
              metadata: {
                workspaceId: context?.workspaceId,
                originalFileName,
                runtimeRole: "dataset",
                ...buildDatasetMetadata(
                  command,
                  runtimeResult.summary,
                  { provider: "local" },
                  datasetOutput.metadata,
                ),
              },
            },
          }),
          context,
        )) : this.storage.storeArtifact(
          createStoreArtifactRequest(datasetBytes, {
            descriptor: {
              key: storageKey,
              mediaType: datasetOutput.mediaType,
              metadata: {
                workspaceId: context?.workspaceId,
                originalFileName,
                runtimeRole: "dataset",
                ...buildDatasetMetadata(
                  command,
                  runtimeResult.summary,
                  { provider: "local" },
                  datasetOutput.metadata,
                ),
              },
            },
          }),
          context,
        ));
        if (!storeDataset.ok) {
          throw new Error(storeDataset.error.message);
        }
        storedLocalKeys.push(String(storeDataset.value.key));
        resultOutputs.local = {
          dataset: createStagedArtifactDescriptorFromStorageObjectDescriptor(
            storeDataset.value,
            {
              sourceKind: "runtime",
              originalName: originalFileName,
            },
          ),
        };
      }

      if (huggingFaceDestination && !this.datasetVersionFinalizer) {
        const artifactRepoStorage = this.artifactRepoStorage;
        if (!artifactRepoStorage) {
          throw new Error(
            "Hugging Face output requested but artifact repository storage is unavailable.",
          );
        }
        const datasetPath = joinRepoPath(
          huggingFaceDestination.pathPrefix,
          `${datasetOutput.name}.${command.output.format}`,
        );
        const publishDataset = await (original ? this.originalEffect(original, () => artifactRepoStorage.storeArtifactInRepo(
          createStoreArtifactInRepoRequest(datasetBytes, {
            target: {
              provider: huggingFaceDestination.provider,
              repository: huggingFaceDestination.repository,
              revision: huggingFaceDestination.revision,
              path: datasetPath,
            },
            mediaType: datasetOutput.mediaType,
            metadata: buildDatasetMetadata(
              command,
              runtimeResult.summary,
              {
                provider: "huggingface",
                publication: {
                  repository: huggingFaceDestination.repository,
                  path: datasetPath,
                  revision: huggingFaceDestination.revision,
                },
              },
              datasetOutput.metadata,
            ),
          }),
          context,
        )) : artifactRepoStorage.storeArtifactInRepo(
          createStoreArtifactInRepoRequest(datasetBytes, {
            target: {
              provider: huggingFaceDestination.provider,
              repository: huggingFaceDestination.repository,
              revision: huggingFaceDestination.revision,
              path: datasetPath,
            },
            mediaType: datasetOutput.mediaType,
            metadata: buildDatasetMetadata(
              command,
              runtimeResult.summary,
              {
                provider: "huggingface",
                publication: {
                  repository: huggingFaceDestination.repository,
                  path: datasetPath,
                  revision: huggingFaceDestination.revision,
                },
              },
              datasetOutput.metadata,
            ),
          }),
          context,
        ));
        if (!publishDataset.ok) {
          throw new Error(publishDataset.error.message);
        }
        const publishDatasetTarget = publishDataset.value.descriptor.target;
        const verifyPublishedDataset =
          await (original ? this.originalEffect(original, () => artifactRepoStorage.hasArtifactInRepo(
            createHasArtifactInRepoRequest(publishDatasetTarget),
            context,
          )) : artifactRepoStorage.hasArtifactInRepo(
            createHasArtifactInRepoRequest(publishDatasetTarget),
            context,
          ));
        if (!verifyPublishedDataset.ok) {
          throw new Error(verifyPublishedDataset.error.message);
        }
        resultOutputs.huggingFace = {
          dataset: {
            provider: "huggingface",
            repository: publishDatasetTarget.repository,
            path: publishDatasetTarget.path ?? datasetPath,
            revision: publishDatasetTarget.revision,
            exists: verifyPublishedDataset.value.exists,
            verifiedAt: this.now(),
          },
        };
      }

      const splitOutputs = runtimeResult.outputs.filter(
        (output): output is typeof output & { role: DatasetSplitOutputRole } =>
          output.role === "train" ||
          output.role === "validation" ||
          output.role === "test",
      );
      for (const splitOutput of splitOutputs) {
        const splitOutputPath = await (original ? this.originalEffect(original, () => resolveRuntimeOutputPath(
          runtimeWorkingDirectory,
          splitOutput.outputHandle,
        )) : resolveRuntimeOutputPath(
          runtimeWorkingDirectory,
          splitOutput.outputHandle,
        ));
        await (original ? this.originalEffect(original, () => validateDatasetOutput(splitOutputPath, command.output.format)) : validateDatasetOutput(splitOutputPath, command.output.format));
        const splitBytes = new Uint8Array(await (original ? this.originalEffect(original, () => readFile(splitOutputPath)) : readFile(splitOutputPath)));

        if (
          (outputDestinations.local || this.datasetVersionFinalizer) &&
          resultOutputs.local
        ) {
          const storageKey = buildGeneratedDatasetStorageKey(
            splitOutput.name,
            command.output.format,
            this.now(),
          );
          const originalFileName =
            splitOutput.name + "." + command.output.format;
          const storeSplit = await (original ? this.originalEffect(original, () => this.storage.storeArtifact(
            createStoreArtifactRequest(splitBytes, {
              descriptor: {
                key: storageKey,
                mediaType: splitOutput.mediaType,
                metadata: {
                  workspaceId: context?.workspaceId,
                  originalFileName,
                  runtimeRole: splitOutput.role,
                  ...buildDatasetMetadata(
                    command,
                    runtimeResult.summary,
                    { provider: "local" },
                    splitOutput.metadata,
                  ),
                },
              },
            }),
            context,
          )) : this.storage.storeArtifact(
            createStoreArtifactRequest(splitBytes, {
              descriptor: {
                key: storageKey,
                mediaType: splitOutput.mediaType,
                metadata: {
                  workspaceId: context?.workspaceId,
                  originalFileName,
                  runtimeRole: splitOutput.role,
                  ...buildDatasetMetadata(
                    command,
                    runtimeResult.summary,
                    { provider: "local" },
                    splitOutput.metadata,
                  ),
                },
              },
            }),
            context,
          ));
          if (!storeSplit.ok) {
            throw new Error(storeSplit.error.message);
          }
          storedLocalKeys.push(String(storeSplit.value.key));
          resultOutputs.local[splitOutput.role] =
            createStagedArtifactDescriptorFromStorageObjectDescriptor(
              storeSplit.value,
              {
                sourceKind: "runtime",
                originalName: originalFileName,
              },
            );
        }

        if (
          huggingFaceDestination &&
          !this.datasetVersionFinalizer &&
          resultOutputs.huggingFace
        ) {
          const artifactRepoStorage = this.artifactRepoStorage;
          if (!artifactRepoStorage) {
            throw new Error(
              "Hugging Face output requested but artifact repository storage is unavailable.",
            );
          }
          const splitPath = joinRepoPath(
            huggingFaceDestination.pathPrefix,
            splitOutput.name + "." + command.output.format,
          );
          const publishSplit = await (original ? this.originalEffect(original, () => artifactRepoStorage.storeArtifactInRepo(
            createStoreArtifactInRepoRequest(splitBytes, {
              target: {
                provider: huggingFaceDestination.provider,
                repository: huggingFaceDestination.repository,
                revision: huggingFaceDestination.revision,
                path: splitPath,
              },
              mediaType: splitOutput.mediaType,
              metadata: buildDatasetMetadata(
                command,
                runtimeResult.summary,
                {
                  provider: "huggingface",
                  publication: {
                    repository: huggingFaceDestination.repository,
                    path: splitPath,
                    revision: huggingFaceDestination.revision,
                  },
                },
                splitOutput.metadata,
              ),
            }),
            context,
          )) : artifactRepoStorage.storeArtifactInRepo(
            createStoreArtifactInRepoRequest(splitBytes, {
              target: {
                provider: huggingFaceDestination.provider,
                repository: huggingFaceDestination.repository,
                revision: huggingFaceDestination.revision,
                path: splitPath,
              },
              mediaType: splitOutput.mediaType,
              metadata: buildDatasetMetadata(
                command,
                runtimeResult.summary,
                {
                  provider: "huggingface",
                  publication: {
                    repository: huggingFaceDestination.repository,
                    path: splitPath,
                    revision: huggingFaceDestination.revision,
                  },
                },
                splitOutput.metadata,
              ),
            }),
            context,
          ));
          if (!publishSplit.ok) {
            throw new Error(publishSplit.error.message);
          }
          const publishedTarget = publishSplit.value.descriptor.target;
          const verified = await (original ? this.originalEffect(original, () => artifactRepoStorage.hasArtifactInRepo(
            createHasArtifactInRepoRequest(publishedTarget),
            context,
          )) : artifactRepoStorage.hasArtifactInRepo(
            createHasArtifactInRepoRequest(publishedTarget),
            context,
          ));
          if (!verified.ok) {
            throw new Error(verified.error.message);
          }
          resultOutputs.huggingFace[splitOutput.role] = {
            provider: "huggingface",
            repository: publishedTarget.repository,
            path: publishedTarget.path ?? splitPath,
            revision: publishedTarget.revision,
            exists: verified.value.exists,
            verifiedAt: this.now(),
          };
        }
      }

      return this.buildResultValue(command, runtimeResult, resultOutputs);
    } catch (error) {
      await this.deleteStoredArtifacts(storedLocalKeys, context);
      throw error;
    }
  }

  private buildResultValue(
    command: PrepareTrainingDatasetFromArtifactsCommand,
    runtimeResult: PrepareTrainingDatasetResult,
    outputs: PrepareTrainingDatasetFromArtifactsValue["outputs"],
    review?: PrepareTrainingDatasetFromArtifactsValue["review"],
  ): PrepareTrainingDatasetFromArtifactsValue {
    const taskRecipe =
      command.recipe.task ?? createDefaultDatasetPreparationTaskRecipe();
    const taskProfile = resolveDatasetPreparationTaskProfileDefinition(
      taskRecipe.taskType,
    );
    return {
      outputs,
      provenance: {
        sourceArtifactIds: command.sourceArtifactIds,
        ...(command.preparation ? { preparation: command.preparation } : {}),
        recipe: command.recipe,
        split: command.split,
        output: command.output,
        datasetPreparationTask: {
          taskType: taskProfile.taskType,
          modelFamily: taskProfile.modelFamily,
          outputSchema: taskProfile.outputSchema,
          runtimeSupport: taskProfile.runtimeSupport,
          compatibleTrainingMethods: [...taskProfile.compatibleTrainingMethods],
          recipe: taskRecipe,
        },
        ...(command.recipe.generation
          ? { generationModelId: command.recipe.generation.model.modelId }
          : {}),
        summary: runtimeResult.summary,
      },
      summary: runtimeResult.summary,
      ...(runtimeResult.qualityReport
        ? { qualityReport: runtimeResult.qualityReport }
        : {}),
      ...(runtimeResult.advancedReport
        ? { advancedReport: runtimeResult.advancedReport }
        : {}),
      ...(review ? { review } : {}),
      warnings: runtimeResult.warnings,
    };
  }

  private async finalizeDatasetVersion(
    requestId: string,
    command: PrepareTrainingDatasetFromArtifactsCommand,
    runtimeResult: PrepareTrainingDatasetResult,
    value: PrepareTrainingDatasetFromArtifactsValue,
    context?: ApplicationRequestContext,
    admission?: DatasetVersionCommitAdmission,
  ): Promise<PrepareTrainingDatasetFromArtifactsValue> {
    const finalizer = this.datasetVersionFinalizer;
    const hasher = this.datasetVersionHasher;
    if (!finalizer || !hasher) return value;
    const original = this.originalDatasetOwners.get(requestId);
    if (!context?.workspaceId) {
      throw new Error(
        "Workspace scope is required to finalize a dataset version.",
      );
    }
    const local = value.outputs.local;
    if (!local?.dataset) {
      throw new Error(
        "A complete local dataset artifact is required to create a version.",
      );
    }
    const rowCounts: Partial<
      Record<"dataset" | "train" | "validation" | "test" | "quarantine", number>
    > = {
      dataset: runtimeResult.summary.datasetRowCount,
      train: runtimeResult.summary.trainRowCount,
      validation: runtimeResult.summary.validationRowCount ?? 0,
      test: runtimeResult.summary.testRowCount,
      quarantine: runtimeResult.summary.quarantinedRowCount ?? 0,
    };
    const artifacts = (
      Object.entries(local) as Array<
        [
          "dataset" | "train" | "validation" | "test" | "report" | "quarantine",
          StagedArtifactDescriptor | undefined,
        ]
      >
    )
      .filter((entry): entry is [(typeof entry)[0], StagedArtifactDescriptor] =>
        Boolean(entry[1]),
      )
      .map(([role, descriptor]) => ({
        role,
        artifactKey: descriptor.storage.key,
        mediaType: descriptor.storage.mediaType ?? "application/octet-stream",
        sizeBytes: descriptor.storage.sizeBytes,
        checksum: descriptor.storage.checksum,
        ...(role in rowCounts
          ? { rowCount: rowCounts[role as keyof typeof rowCounts] }
          : {}),
      }));
    const qualityReport = runtimeResult.qualityReport;
    const effectivePolicy = qualityReport?.policy;
    const baselineFingerprint = hasher.digest("dataset-quality:baseline:1");
    const taskType =
      command.recipe.task?.taskType ?? DEFAULT_DATASET_PREPARATION_TASK_TYPE;
    const datasetName =
      command.output.naming?.baseName?.trim() || `${taskType}-dataset`;
    let result: Awaited<
      ReturnType<DatasetVersionFinalizationService["finalize"]>
    >;
    try {
      if (original) await original.assertAllowed();
      result = await finalizer.finalize(
        {
          workspaceId: context.workspaceId,
          ...(context.organizationId
            ? { organizationId: context.organizationId }
            : {}),
          createdBy: context.principalId?.trim() || "local-user",
          datasetName,
          recipeSnapshot: {
            recipe: command.recipe,
            ...(command.advanced ? { advanced: command.advanced } : {}),
            split: command.split,
            output: {
              format: command.output.format,
              naming: command.output.naming,
            },
            ...(effectivePolicy
              ? { effectiveQualityPolicy: effectivePolicy }
              : {}),
          },
          recipeImplementation: {
            id: "builtin.dataset-preparation",
            version: "1.0.0",
          },
          sources: this.sourceVersionLineageByRequestId.get(requestId) ?? [],
          artifacts,
          split: {
            strategy:
              command.split.shuffle === false ? "ordered" : "source-group",
            seed: command.split.seed ?? 42,
          },
          quality: effectivePolicy
            ? {
                policyId: effectivePolicy.policyId,
                policyVersion: effectivePolicy.revision,
                policyFingerprint: hasher.digest(
                  JSON.stringify(effectivePolicy),
                ),
                reportFingerprint: normalizeDatasetVersionDigest(
                  `sha256:${qualityReport!.reportFingerprint}`,
                ),
              }
            : {
                policyId: "baseline",
                policyVersion: "1",
                policyFingerprint: baselineFingerprint,
                reportFingerprint: baselineFingerprint,
              },
          documentation: {
            name: datasetName,
            summary: `Prepared ${taskType.replaceAll("-", " ")} training dataset.`,
            intendedUses: ["Model training and evaluation."],
            limitations: ["Review source rights and suitability before use."],
          },
          totalRows: runtimeResult.summary.datasetRowCount,
          createdAt: this.now(),
        },
        context,
        admission,
        original ? Object.freeze({assertAllowed: () => original.assertAllowed()}) : undefined,
      );
    } catch (error) {
      if (error instanceof DatasetVersionCommitUnconfirmedError) throw error;
      await this.deleteStoredArtifacts(
        artifacts
          .filter((artifact) =>
            ["dataset", "train", "validation", "test"].includes(artifact.role),
          )
          .map((artifact) => artifact.artifactKey),
        context,
      );
      throw error;
    }
    // A completed version may already reference these artifacts. Withholding a
    // later reply must not enter precommit compensation and delete its bytes.
    if (original) await original.assertAllowed();
    return {
      ...value,
      datasetVersion: {
        versionId: result.version.versionId,
        datasetId: result.version.datasetId,
        versionDigest: result.version.versionDigest,
        createdAt: result.version.createdAt,
      },
    };
  }

  private async deleteStoredArtifacts(
    storageKeys: string[],
    context?: ApplicationRequestContext,
  ): Promise<void> {
    for (const storageKey of [...storageKeys].reverse()) {
      try {
        await this.storage.deleteArtifact(
          createDeleteArtifactRequest(storageKey),
          context,
        );
      } catch {
        // Best-effort rollback. The storage adapter owns any retry/audit policy.
      }
    }
  }

  private async cleanupRuntimeWorkingDir(requestId: string): Promise<void> {
    const original = this.originalDatasetOwners.get(requestId);
    if (original) {
      if (!original.cleanupPending) return;
      await original.refreshExecution();
      if (!original.safeToClean) throw new Error("Original Dataset cleanup is pending.");
    }
    const runtimeWorkingDir = this.runtimeWorkingDirsByRequestId.get(requestId) ?? original?.root;
    if (original && runtimeWorkingDir !== original.root) throw new Error("Original Dataset staging identity is unavailable.");
    const ocrOwner = this.runtimeOcrStageOwnersByRequestId.get(requestId);
    if (ocrOwner) {
      if (!await retireOcrStage(ocrOwner)) throw new Error(OCR_CLEANUP_UNCONFIRMED);
    } else if (runtimeWorkingDir) {
      await rm(runtimeWorkingDir, { recursive: true, force: true });
    }
    if (original && runtimeWorkingDir) original.afterStagingCleanup(runtimeWorkingDir);
    this.runtimeWorkingDirsByRequestId.delete(requestId);
    this.runtimeOcrStageOwnersByRequestId.delete(requestId);
    this.commandByRequestId.delete(requestId);
    this.runtimeQualityByRequestId.delete(requestId);
    this.sourceVersionLineageByRequestId.delete(requestId);
    const localStart = this.localDatasetStartsByTask.get(requestId);
    if (localStart) this.localDatasetStarts.delete(localStart);
    this.localDatasetStartsByTask.delete(requestId);

  }

  private isTaskOwnedByScope(
    statusRecord: RuntimeTaskStatusRecord,
    context: ApplicationRequestContext,
  ): boolean {
    const recordedScope = this.taskScopeByRequestId.get(statusRecord.requestId);
    if (recordedScope !== undefined) {
      return this.isRecordedScopeOwned(recordedScope, context);
    }
    if ("recordType" in statusRecord) {
      return false;
    }
    const metadataWorkspaceId = statusRecord.metadata?.workspaceId;
    const workspaceOwned =
      statusRecord.workspaceId === context.workspaceId ||
      metadataWorkspaceId === context.workspaceId;
    if (!workspaceOwned) {
      return false;
    }
    const metadataOrganizationId = statusRecord.metadata?.organizationId;
    return typeof metadataOrganizationId === "string"
      ? metadataOrganizationId === String(context.organizationId ?? "")
      : true;
  }

  private isRecordedScopeOwned(
    recordedScope: {
      workspaceId: string;
      organizationId?: string;
      principalId?: string;
    },
    context: ApplicationRequestContext,
  ): boolean {
    return (
      recordedScope.workspaceId === context.workspaceId &&
      (recordedScope.organizationId === undefined ||
        recordedScope.organizationId ===
          String(context.organizationId ?? "")) &&
      (recordedScope.principalId === undefined ||
        recordedScope.principalId === String(context.principalId ?? ""))
    );
  }

  private async stageRuntimeInputs(
    command: PrepareTrainingDatasetFromArtifactsCommand,
    context?: ApplicationRequestContext,
    localStart?: LocalDatasetStart,
    original?: OriginalDatasetPreparationSession,
  ): Promise<
    ContractResult<{
      runtimeWorkingDir: string;
      sourceInputs: PrepareTrainingDatasetRequest["sourceInputs"];
      sourceVersionLineage: readonly DatasetVersionSource[];
      ocrSources?: DatasetPreparationRuntimeOcrSources;
      ocrOwner?: OcrTaskStageOwner;
    }>
  > {
    if (!isWorkspaceId(context?.workspaceId)) {
      return createFailureResult(createContractError("validation", "Workspace context is required for source staging."), context);
    }
    await original?.assertAllowed();
    const workspaceId = createWorkspaceId(context.workspaceId);
    const admission = localStart?.admission;
    if (admission && !await localAdmissionCurrent(admission))
      return createFailureResult(createContractError("forbidden", "Dataset processing permission changed."), context);
    const ocrEnabled = command.advanced?.content?.ocrEnabled === true;
    let ocrOwner: OcrTaskStageOwner | undefined;
    let runtimeWorkingDir: string;
    if (ocrEnabled) {
      if (UNCONFIRMED_OCR_STAGES.size) {
        return createFailureResult(createContractError("unavailable", OCR_STAGE_UNCONFIRMED), context);
      }
      ocrOwner = { allocationPrefix: join(tmpdir(), "ai-system-builder-runtime-") };
      UNCONFIRMED_OCR_STAGES.add(ocrOwner);
      try {
        original?.beforeStagingAllocation();
        ocrOwner.allocationOperation = mkdtemp(ocrOwner.allocationPrefix);
        runtimeWorkingDir = await ocrOwner.allocationOperation;
        ocrOwner.root = runtimeWorkingDir;
        UNCONFIRMED_OCR_STAGES.delete(ocrOwner);
      } catch {
        return createFailureResult(createContractError("unavailable",
          "Scanned-PDF preparation could not create temporary files safely."), context);
      }
    } else {
      original?.beforeStagingAllocation();
      runtimeWorkingDir = await mkdtemp(join(tmpdir(), "ai-system-builder-runtime-"));
    }
    original?.stagingCreated(runtimeWorkingDir);
    if (localStart) localStart.root = runtimeWorkingDir;
    const sourceInputs: PrepareTrainingDatasetRequest["sourceInputs"] = [];
    const sourceVersionLineage: DatasetVersionSource[] = [];
    const ocrSources: DatasetPreparationRuntimeOcrSources = {
      protocol: DATASET_PREPARATION_OCR_PROTOCOL,
      sources: [],
    };
    try {
      await original?.assertAllowed();
      const failAndCleanup = async (
        error: ReturnType<typeof createContractError>,
      ) => {
        if (ocrOwner) {
          if (!await retireOcrStage(ocrOwner)) {
            return createFailureResult(createContractError("unavailable", OCR_CLEANUP_UNCONFIRMED), context);
          }
        } else {
          await rm(runtimeWorkingDir, { recursive: true, force: true });
          if (localStart) localStart.root = undefined;
        }
        original?.afterStagingCleanup(runtimeWorkingDir);
        return createFailureResult(error, context);
      };
      for (const [
        sourceIndex,
        artifactId,
      ] of command.sourceArtifactIds.entries()) {
        if (admission && !await localAdmissionCurrent(admission))
          return failAndCleanup(createContractError("forbidden", "Dataset processing permission changed."));
        const bindingsResult = resolveArtifactBindingsReadFailureAsEmpty(
          await (original ? this.originalEffect(original, () => this.storageBindings.readArtifactStorageBindings(
            { artifactId, workspaceId },
            context,
          )) : this.storageBindings.readArtifactStorageBindings(
            { artifactId, workspaceId },
            context,
          )),
        );
        if (!bindingsResult.ok) {
          return failAndCleanup(bindingsResult.error);
        }
        if (admission && !await localAdmissionCurrent(admission))
          return failAndCleanup(createContractError("forbidden", "Dataset processing permission changed."));
        const bindings = bindingsResult.value.bindings;
        if (bindings.some((binding) => binding.workspaceId !== workspaceId || binding.artifactId !== artifactId)) {
          return failAndCleanup(createContractError("not-found", "Source is not available in this workspace."));
        }
        let storageKey = resolveLocalStorageKeyForArtifact(bindings);
        const importedSource = resolveImportedSourceBinding(bindings);
        const expected = admission?.sources[sourceIndex];
        if (admission && (!expected || expected.artifactId !== artifactId || storageKey !== expected.storageKey ||
            !bindings.some(binding => binding.workspaceId === workspaceId && binding.artifactId === artifactId &&
              binding.role === "primary" && binding.backing.kind === "artifact-object" &&
              binding.backing.provider === "local-filesystem" && binding.backing.locator === expected.storageKey)))
          return failAndCleanup(createContractError("validation", "The selected local source changed."));
        if (!storageKey.trim() && !importedSource) {
          return failAndCleanup(
            createContractError(
              "not-found",
              `Storage locator missing for artifact '${artifactId}'.`,
            ),
          );
        }
        // Remote-only bindings authorize provider localization, never a guessed
        // local storage key. Every denied/missing binding exits before I/O.
        let retrieveResult = storageKey
          ? await (original ? this.originalEffect(original, () => this.storage.retrieveArtifact(createRetrieveArtifactRequest(storageKey,
              expected ? {maximumBytes: expected.sizeBytes} : undefined), context)) : this.storage.retrieveArtifact(createRetrieveArtifactRequest(storageKey,
              expected ? {maximumBytes: expected.sizeBytes} : undefined), context))
          : createFailureResult(createContractError("not-found", "Source requires localization."), context);
        if (!retrieveResult.ok) {
          if (admission) return failAndCleanup(createContractError("unavailable", "The selected local source is unavailable."));
          const importedTarget = importedSource?.backing.target;
          if (retrieveResult.error.code !== "not-found" || !importedTarget) {
            return failAndCleanup(retrieveResult.error);
          }
          const artifactRepoStorage = this.artifactRepoStorage;
          if (!artifactRepoStorage) {
            return failAndCleanup(
              createContractError(
                "unavailable",
                "This repository source must be downloaded before it can be prepared.",
              ),
            );
          }
          const remoteResult =
            await (original ? this.originalEffect(original, () => artifactRepoStorage.retrieveArtifactFromRepo(
              createRetrieveArtifactFromRepoRequest(importedTarget),
              context,
            )) : artifactRepoStorage.retrieveArtifactFromRepo(
              createRetrieveArtifactFromRepoRequest(importedTarget),
              context,
            ));
          if (!remoteResult.ok) {
            return failAndCleanup(
              createContractError(
                remoteResult.error.code,
                "The repository source could not be downloaded for preparation.",
                { details: remoteResult.error.details },
              ),
            );
          }
          const remotePathSegments =
            importedTarget.path?.split("/").filter(Boolean) ?? [];
          const remoteOriginalName =
            remotePathSegments[remotePathSegments.length - 1];
          const localizedResult = await (original ? this.originalEffect(original, () => this.storage.storeArtifact(
            createStoreArtifactRequest(remoteResult.value.content, {
              descriptor: {
                mediaType: remoteResult.value.descriptor.mediaType,
                metadata: {
                  originalName: remoteOriginalName,
                  originalFileName: remoteOriginalName,
                  sourceProvider: importedTarget.provider,
                  sourceRepository: importedTarget.repository,
                  sourcePath: importedTarget.path,
                  sourceRevision: importedTarget.revision,
                },
              },
              overwrite: false,
            }),
            context,
          )) : this.storage.storeArtifact(
            createStoreArtifactRequest(remoteResult.value.content, {
              descriptor: {
                mediaType: remoteResult.value.descriptor.mediaType,
                metadata: {
                  originalName: remoteOriginalName,
                  originalFileName: remoteOriginalName,
                  sourceProvider: importedTarget.provider,
                  sourceRepository: importedTarget.repository,
                  sourcePath: importedTarget.path,
                  sourceRevision: importedTarget.revision,
                },
              },
              overwrite: false,
            }),
            context,
          ));
          if (!localizedResult.ok) {
            return failAndCleanup(localizedResult.error);
          }
          const bindingResult =
            await (original ? this.originalEffect(original, () => this.storageBindings.upsertArtifactStorageBinding(
              {
                binding: {
                  workspaceId,
                  artifactId,
                  backing: {
                    kind: "artifact-object",
                    provider: "local-filesystem",
                    locator: localizedResult.value.key,
                  },
                  role: "primary",
                  createdAt: this.now(),
                },
              },
              context,
            )) : this.storageBindings.upsertArtifactStorageBinding(
              {
                binding: {
                  workspaceId,
                  artifactId,
                  backing: {
                    kind: "artifact-object",
                    provider: "local-filesystem",
                    locator: localizedResult.value.key,
                  },
                  role: "primary",
                  createdAt: this.now(),
                },
              },
              context,
            ));
          if (!bindingResult.ok) {
            return failAndCleanup(bindingResult.error);
          }
          storageKey = localizedResult.value.key;
          retrieveResult = await (original ? this.originalEffect(original, () => this.storage.retrieveArtifact(
            createRetrieveArtifactRequest(storageKey),
            context,
          )) : this.storage.retrieveArtifact(
            createRetrieveArtifactRequest(storageKey),
            context,
          ));
          if (!retrieveResult.ok) {
            return failAndCleanup(retrieveResult.error);
          }
        }
        if (original && retrieveResult.ok) {
          const content = retrieveResult.value.content;
          if (!(content instanceof Uint8Array)) return failAndCleanup(createContractError("validation", "The selected source bytes are unavailable."));
          retrieveResult = {...retrieveResult, value: {...retrieveResult.value,
            descriptor: captureOriginalDatasetData(retrieveResult.value.descriptor), content: Buffer.from(content)}};
        }
        // Own the exact authorized bytes before any further awaited metadata
        // operation. The storage-returned buffer may be reused by its adapter.
        let ocrBytes: Buffer | undefined;
        let admittedBytes: Buffer | undefined;
        if (expected) {
          const content = retrieveResult.value.content;
          if (!(content instanceof Uint8Array) || content.byteLength !== expected.sizeBytes ||
              retrieveResult.value.descriptor.key !== expected.storageKey ||
              (retrieveResult.value.descriptor.mediaType !== undefined && retrieveResult.value.descriptor.mediaType !== expected.mediaType))
            return failAndCleanup(createContractError("validation", "The selected local source changed."));
          admittedBytes = Buffer.from(content);
          if (this.sourceIntegrityHasher?.digest(admittedBytes) !== expected.digest)
            return failAndCleanup(createContractError("validation", "The selected local source changed."));
          if (!await localAdmissionCurrent(admission!))
            return failAndCleanup(createContractError("forbidden", "Dataset processing permission changed."));
        }
        if (ocrEnabled) {
          const content = retrieveResult.value.content;
          if (!(content instanceof Uint8Array) || content.byteLength < 1 ||
              content.byteLength > DATASET_PREPARATION_OCR_MAX_SOURCE_BYTES) {
            return failAndCleanup(createContractError(
              "validation", "Each scanned PDF must contain between 1 byte and 16 MiB.",
            ));
          }
          ocrBytes = Buffer.from(content);
        }
        // The admitted snapshot fixes format and media. Adapter-owned descriptor
        // objects and private filename/metadata cannot retarget worker parsing.
        const descriptorMediaType = expected?.mediaType ?? retrieveResult.value.descriptor.mediaType;
        const descriptorMetadata = expected ? undefined : retrieveResult.value.descriptor.metadata;
        const metadataOriginalName =
          descriptorMetadata &&
          typeof descriptorMetadata === "object" &&
          !Array.isArray(descriptorMetadata) &&
          typeof (descriptorMetadata as { originalName?: unknown })
            .originalName === "string"
            ? (descriptorMetadata as { originalName: string }).originalName
            : undefined;
        const artifactCatalog = this.artifactCatalog;
        const catalogRecord = artifactCatalog
          ? await (original ? this.originalEffect(original, () => artifactCatalog
              .readArtifactCatalogRecord({ workspaceId, storageKey }, context)
              .then((result) => (result.ok ? result.value.record : undefined))) : artifactCatalog
              .readArtifactCatalogRecord({ workspaceId, storageKey }, context)
              .then((result) => (result.ok ? result.value.record : undefined)))
          : undefined;
        if (admission && !await localAdmissionCurrent(admission))
          return failAndCleanup(createContractError("forbidden", "Dataset processing permission changed."));
        if (catalogRecord && (catalogRecord.workspaceId !== workspaceId || catalogRecord.storageKey !== storageKey)) {
          return failAndCleanup(createContractError("validation", "Source catalog metadata does not match the selected workspace artifact."));
        }
        const resolvedOriginalName = expected ? "source." + expected.format :
          metadataOriginalName ?? catalogRecord?.originalName;
        const sourceMediaType = descriptorMediaType ?? catalogRecord?.mediaType;
        const taskType =
          command.recipe.task?.taskType ??
          DEFAULT_DATASET_PREPARATION_TASK_TYPE;
        const sourceReadiness = evaluateDatasetPreparationSourceReadiness({
          fileName: resolvedOriginalName ?? storageKey,
          mediaType: sourceMediaType,
          taskType,
        });
        if (!sourceReadiness.ready) {
          return failAndCleanup(
            createContractError(
              "validation",
              [sourceReadiness.message, sourceReadiness.action]
                .filter(Boolean)
                .join(" "),
              {
                details: {
                  code: sourceReadiness.code,
                  sourceFormat: sourceReadiness.capability?.format,
                  taskType,
                },
              },
            ),
          );
        }
        if (ocrEnabled && sourceReadiness.capability?.format !== "pdf") {
          return failAndCleanup(createContractError(
            "validation", "Text recognition requires PDF sources only.",
          ));
        }
        const mediaType = ocrEnabled ? "application/pdf" :
          sourceMediaType ??
          sourceReadiness.capability?.mediaTypes[0] ??
          "application/octet-stream";
        if (this.datasetVersionHasher) {
          sourceVersionLineage.push({
            sourceArtifactId: artifactId,
            artifactKey: storageKey,
            digest: this.datasetVersionHasher.digest(
              admittedBytes ?? ocrBytes ?? retrieveResult.value.content as Uint8Array,
            ),
            mediaType,
          });
        }
        const localPath = expected ? join(runtimeWorkingDir, `${sourceIndex + 1}-source.${expected.format}`) : buildRuntimeSourceInputPath(
          runtimeWorkingDir,
          artifactId,
          mediaType,
          resolvedOriginalName,
          sourceIndex,
          ocrEnabled,
        );
        if (ocrBytes) {
          let digest: unknown;
          try {
            digest = this.sourceIntegrityHasher?.digest(ocrBytes);
          } catch {
            // Adapter exceptions may contain private input or local paths.
          }
          if (typeof digest !== "string" || !/^sha256:[a-f0-9]{64}$/.test(digest)) {
            return failAndCleanup(createContractError(
              "unavailable", "The scanned PDF could not be verified safely.",
            ));
          }
          ocrSources.sources.push({
            artifactId, fileName: basename(localPath), byteLength: ocrBytes.byteLength,
            sha256: digest.slice(7),
          });
        }
        await (original ? this.originalEffect(original, () => writeFile(
          localPath,
          admittedBytes ?? ocrBytes ?? Buffer.from(retrieveResult.value.content as Uint8Array),
        )) : writeFile(
          localPath,
          admittedBytes ?? ocrBytes ?? Buffer.from(retrieveResult.value.content as Uint8Array),
        ));
        sourceInputs.push({
          artifactId,
          localPath,
          mediaType,
          originalName: resolvedOriginalName,
          metadata:
            descriptorMetadata &&
            typeof descriptorMetadata === "object" &&
            !Array.isArray(descriptorMetadata)
              ? (descriptorMetadata as Record<string, unknown>)
              : undefined,
        });
      }
      return createSuccessResult(
        { runtimeWorkingDir, sourceInputs, sourceVersionLineage,
          ...(ocrEnabled ? { ocrSources, ocrOwner } : {}) },
        context,
      );
    } catch (error) {
      if (ocrOwner) {
        if (!await retireOcrStage(ocrOwner)) {
          return createFailureResult(createContractError("unavailable", OCR_CLEANUP_UNCONFIRMED), context);
        }
      } else {
        await rm(runtimeWorkingDir, { recursive: true, force: true });
        if (localStart) localStart.root = undefined;
      }
      original?.afterStagingCleanup(runtimeWorkingDir);
      return createFailureResult(
        createContractError(
          "internal",
          ocrEnabled ? "The scanned PDF could not be staged safely." : error instanceof Error
            ? error.message
            : "Failed to stage runtime dataset preparation source inputs.",
        ),
        context,
      );
    }
  }
}
