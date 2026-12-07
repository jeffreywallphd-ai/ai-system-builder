from __future__ import annotations

from typing import Annotated, Any, Literal
import hashlib
import json
import re

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, field_validator, model_validator


class PythonRuntimeError(BaseModel):
    code: str
    errorCode: str | None = None
    stage: Literal["normalization", "chunking", "generation", "split"] | None = None
    message: str
    details: dict[str, Any] | None = None
    retryable: bool | None = None


class PythonRuntimeHealthStatus(BaseModel):
    runtimeId: str
    status: str
    version: str | None = None
    pythonVersion: str | None = None
    workerStartedAt: str | None = None
    lastHeartbeatAt: str | None = None


class PythonRuntimeHealthCheckResult(BaseModel):
    healthy: bool
    status: PythonRuntimeHealthStatus
    error: PythonRuntimeError | None = None
    message: str | None = None


class PythonRuntimeCapabilitiesResult(BaseModel):
    runtimeId: str
    capabilities: list[str]
    totalAcceleratorMemoryBytes: StrictInt | None = Field(default=None, gt=0, le=2 ** 53 - 1)


MAX_MODEL_DOWNLOAD_SOURCE_BYTES = 20 * 1024 ** 3
MAX_MODEL_DOWNLOAD_SOURCE_FILES = 64
MODEL_DOWNLOAD_ANCILLARY_FILES = frozenset(("config.json", "generation_config.json", "tokenizer.json", "tokenizer_config.json",
    "special_tokens_map.json", "added_tokens.json", "tokenizer.model", "vocab.json", "vocab.txt", "merges.txt",
    "model.safetensors.index.json", "chat_template.jinja", "LICENSE", "LICENSE.txt", "LICENSE.md"))
_MODEL_SOURCE_CREDENTIAL = re.compile(r"\b(?:AKIA[A-Z0-9]{16}|(?:sk[-_](?:proj-)?|gh[pousr]_|github_pat_|hf_|xox[baprs]-)[A-Za-z0-9_-]{16,})\b")

class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)


class _Integrity(_Strict):
    algorithm: Literal["sha256", "git-blob-sha1"]
    digest: str

    @model_validator(mode="after")
    def exact_digest(self):
        length = 64 if self.algorithm == "sha256" else 40
        if re.fullmatch(r"[a-f0-9]{" + str(length) + "}", self.digest) is None:
            raise ValueError("Invalid model source digest.")
        return self


class _File(_Strict):
    path: str
    sizeBytes: Annotated[StrictInt, Field(ge=1, le=MAX_MODEL_DOWNLOAD_SOURCE_BYTES)]
    integrity: _Integrity

    @model_validator(mode="after")
    def exact_file(self):
        if (re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}", self.path) is None or
                ".." in self.path or self.path.endswith((".", " ")) or _MODEL_SOURCE_CREDENTIAL.search(self.path) or
                re.match(r"^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)", self.path, re.I) or
                self.path not in MODEL_DOWNLOAD_ANCILLARY_FILES and not self.path.endswith(".safetensors") or
                self.path.endswith(".safetensors") and self.integrity.algorithm != "sha256"):
            raise ValueError("Invalid model source file.")
        return self


class _DeclaredLicense(_Strict):
    kind: Literal["provider-declared"]
    identifier: str

    @field_validator("identifier")
    @classmethod
    def bounded_identifier(cls, value: str) -> str:
        if re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9+._-]{0,79}", value) is None or _MODEL_SOURCE_CREDENTIAL.search(value):
            raise ValueError("Invalid model license declaration.")
        return value


class _UnknownLicense(_Strict):
    kind: Literal["unknown"]


class ModelDownloadSource(_Strict):
    # Field order matches the normalized TypeScript source codec, not caller order.
    provider: Literal["huggingface"]
    modelId: str
    revision: str
    format: Literal["transformers-safetensors"]
    license: _DeclaredLicense | _UnknownLicense
    files: tuple[_File, ...]
    totalBytes: Annotated[StrictInt, Field(ge=1, le=MAX_MODEL_DOWNLOAD_SOURCE_BYTES)]
    excludedFileCount: Annotated[StrictInt, Field(ge=0, le=256)]
    sourceVerification: Literal["provider-metadata"]
    bytesVerification: Literal["not-checked"]
    runtimeReadiness: Literal["not-checked"]

    @field_validator("files", mode="before")
    @classmethod
    def finite_array(cls, value: Any):
        if type(value) is not list or not 3 <= len(value) <= MAX_MODEL_DOWNLOAD_SOURCE_FILES:
            raise ValueError("Invalid model source files.")
        return tuple(value)

    @model_validator(mode="after")
    def exact_source(self):
        if (re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,95}/[A-Za-z0-9][A-Za-z0-9._-]{0,95}", self.modelId) is None or
                ".." in self.modelId or _MODEL_SOURCE_CREDENTIAL.search(self.modelId) or re.fullmatch(r"[a-f0-9]{40}", self.revision) is None):
            raise ValueError("Invalid model source target.")
        names = [file.path.lower() for file in self.files]
        if (len(set(names)) != len(names) or "config.json" not in names or
                not any(name in names for name in ("tokenizer.json", "tokenizer.model", "vocab.txt")) or
                not any(name.endswith(".safetensors") for name in names) or
                sum(file.sizeBytes for file in self.files) != self.totalBytes):
            raise ValueError("Invalid model source selection.")
        object.__setattr__(self, "files", tuple(sorted(self.files, key=lambda file: file.path)))
        return self


class ModelDownloadManifest(_Strict):
    source: ModelDownloadSource
    manifestDigest: str

    @model_validator(mode="after")
    def exact_manifest_digest(self):
        normalized = json.dumps(self.source.model_dump(mode="json"), separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        if self.manifestDigest != "sha256:" + hashlib.sha256(normalized).hexdigest():
            raise ValueError("Invalid model source manifest digest.")
        return self


_SOURCE_UUID = r"^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$"


class ModelSourceDirectoryIdentity(_Strict):
    device: str = Field(pattern=r"^(?:0|[1-9][0-9]{0,38})$")
    inode: str = Field(pattern=r"^[1-9][0-9]{0,38}$")


class ModelSourcePreparedRoots(_Strict):
    acquisition: ModelSourceDirectoryIdentity
    source: ModelSourceDirectoryIdentity
    receiver: ModelSourceDirectoryIdentity


class ModelSourceTransferSelection(_Strict):
    version: Literal["model-source-transfer-v1"]
    acquisitionId: str = Field(pattern=_SOURCE_UUID)
    handoffId: str = Field(pattern=_SOURCE_UUID)
    roots: ModelSourcePreparedRoots
    maximumDurationSeconds: Annotated[StrictInt, Field(ge=1, le=3600)]
    allowedOrigins: tuple[str, ...]
    # Private original-issue binding, not business permission. Legacy callers
    # omit it and retain their existing wire/retention behavior.
    completionToken: str | None = Field(default=None, pattern=_SOURCE_UUID)

    @field_validator("allowedOrigins", mode="before")
    @classmethod
    def fixed_exact_origins(cls, value: Any):
        from urllib.parse import urlsplit
        if type(value) is not list or not 1 <= len(value) <= 4:
            raise ValueError("Invalid model transfer destinations.")
        selected = []
        for origin in value:
            if type(origin) is not str or len(origin) > 300 or re.fullmatch(
                    r"https://[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::443)?/?", origin) is None:
                raise ValueError("Invalid model transfer destinations.")
            host = urlsplit(origin).hostname
            if not host or len(host) > 253 or ".." in host or host.endswith("."):
                raise ValueError("Invalid model transfer destinations.")
            selected.append("https://" + host)
        if len(set(selected)) != len(selected) or "https://huggingface.co" not in selected:
            raise ValueError("Invalid model transfer destinations.")
        return tuple(selected)


class ModelSourceTaskBinding(_Strict):
    version: Literal["model-source-task-binding-v1"]
    taskId: str = Field(pattern=_SOURCE_UUID)
    acquisitionId: str = Field(pattern=_SOURCE_UUID)
    handoffId: str = Field(pattern=_SOURCE_UUID)
    modelId: str = Field(min_length=1, max_length=193)
    revision: str = Field(pattern=r"^[a-f0-9]{40}$")
    manifestDigest: str = Field(pattern=r"^sha256:[a-f0-9]{64}$")


class ModelSourceCompletionRequest(_Strict):
    version: Literal["model-source-completion-v1"]
    binding: ModelSourceTaskBinding
    completionToken: str = Field(pattern=_SOURCE_UUID)
    runtimeId: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
    workerStartedAt: str = Field(min_length=20, max_length=48)
    release: StrictBool


class ModelSourceAcknowledgement(_Strict):
    phase: Literal["receiver-observed", "receiver-settled"]
    acquisitionId: str = Field(pattern=_SOURCE_UUID)
    handoffId: str = Field(pattern=_SOURCE_UUID)
    receiptDigest: str = Field(pattern=r"^sha256:[a-f0-9]{64}$")
    recipientWitness: str = Field(pattern=r"^sha256:[a-f0-9]{64}$")


class ModelSourceIdentityProbeRequest(_Strict):
    phase: Literal["roots", "snapshot"]
    taskId: str = Field(pattern=_SOURCE_UUID)
    acquisitionId: str = Field(pattern=_SOURCE_UUID)
    handoffId: str = Field(pattern=_SOURCE_UUID)
    challenge: str = Field(pattern=r"^[a-f0-9]{64}$")
    runtimeId: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
    workerStartedAt: str = Field(min_length=20, max_length=48)


class EnsureModelDownloadRequest(BaseModel):
    provider: Literal["transformers"]
    modelId: str
    revision: str | None = Field(default=None, strict=True, min_length=40, max_length=40, pattern=r"^[a-f0-9]{40}$")
    inferenceMode: str | None = None
    taskTags: list[str] | None = None
    artifactForm: str | None = None
    sourceManifest: ModelDownloadManifest | None = None
    sourceTransfer: ModelSourceTransferSelection | None = None

    @field_validator("sourceTransfer", mode="before")
    @classmethod
    def reject_explicit_null_transfer(cls, value: Any) -> Any:
        if value is None:
            raise ValueError("Model transfer selection must be explicit and exact.")
        return value

    @field_validator("sourceManifest", mode="before")
    @classmethod
    def reject_explicit_null_source(cls, value: Any) -> Any:
        if value is None:
            raise ValueError("Model source manifest must be explicit and exact.")
        return value

    @model_validator(mode="after")
    def exact_manifest_target(self):
        if self.sourceManifest is not None and (self.sourceManifest.source.modelId != self.modelId or
                self.sourceManifest.source.revision != self.revision or self.artifactForm not in (None, "full-model")):
            raise ValueError("Model source manifest does not match the request.")
        if self.sourceTransfer is not None and (self.sourceManifest is None or self.revision is None or
                self.inferenceMode is not None or self.taskTags is not None or self.artifactForm not in (None, "full-model")):
            raise ValueError("Model transfer requires the exact supported manifest task.")
        return self

    @field_validator("revision", mode="before")
    @classmethod
    def reject_explicit_null_revision(cls, value: Any) -> Any:
        # Defaults are not validated: omission preserves the old request, while
        # an explicit malformed pin must not become a floating acquisition.
        if value is None:
            raise ValueError("Model download revision must be an exact repository commit.")
        return value


class EnsureModelDownloadResult(BaseModel):
    provider: Literal["transformers"]
    modelId: str
    revision: str | None = Field(default=None, strict=True, min_length=40, max_length=40, pattern=r"^[a-f0-9]{40}$")
    downloaded: bool
    fromCache: bool
    modelHandle: str | None = None
    verifiedManifestDigest: str | None = Field(default=None, strict=True, pattern=r"^sha256:[a-f0-9]{64}$")


class LoadedModelDescriptor(BaseModel):
    provider: Literal["transformers"]
    modelId: str
    inferenceMode: Literal["text2text", "causal", "chat"]
    device: Literal["cpu", "cuda", "auto"] | None = None
    torchDtype: Literal["auto", "float16", "bfloat16", "float32"] | None = None
    adapterModelId: str | None = None
    adapterRevision: str | None = None
    localPath: str | None = None
    memoryMode: Literal["standard", "offload-v1"] = "standard"


class ModelStatusResult(BaseModel):
    loadedModels: list[LoadedModelDescriptor]
    activeTaskCount: int


class UnloadModelsResult(BaseModel):
    unloadedModels: list[LoadedModelDescriptor]
    activeTaskCount: int


class PythonRuntimeTaskRequest(BaseModel):
    requestId: str
    taskType: str
    payload: Any
    timeoutMs: int | None = None
    metadata: dict[str, Any] | None = None


class PythonRuntimeTaskResult(BaseModel):
    requestId: str
    taskType: str
    success: bool
    data: Any | None = None
    error: PythonRuntimeError | None = None
    metadata: dict[str, Any] | None = None


PythonRuntimeTaskStatus = Literal[
    "queued",
    "running",
    "succeeded",
    "failed",
    "cancelled",
    "unknown",
]


class StartPythonRuntimeTaskRequest(BaseModel):
    requestId: str
    taskType: str
    payload: Any
    timeoutMs: int | None = None
    metadata: dict[str, Any] | None = None
    # Internal opt-in protocol; ordinary callers keep their existing shape.
    originalCompletion: Any = None


class StartPythonRuntimeTaskResult(BaseModel):
    requestId: str
    taskType: str
    accepted: bool
    status: Literal["queued", "running"]
    startedAt: str | None = None
    updatedAt: str | None = None
    metadata: dict[str, Any] | None = None


class PythonRuntimeTaskStatusResult(BaseModel):
    requestId: str
    taskType: str | None = None
    status: PythonRuntimeTaskStatus
    progress: dict[str, Any] | None = None
    data: Any | None = None
    error: PythonRuntimeError | None = None
    startedAt: str | None = None
    updatedAt: str | None = None
    completedAt: str | None = None
    metadata: dict[str, Any] | None = None


class CancelPythonRuntimeTaskResult(BaseModel):
    requestId: str
    taskType: str | None = None
    status: PythonRuntimeTaskStatus
    cancelled: bool
    message: str | None = None
    metadata: dict[str, Any] | None = None


class DatasetPreparationSourceInput(BaseModel):
    artifactId: str
    localPath: str
    mediaType: str | None = None
    originalName: str | None = None
    metadata: dict[str, Any] | None = None


class DocumentNormalizationConfig(BaseModel):
    targetFormat: Literal["markdown"]
    unsupportedDocumentPolicy: Literal["fail", "skip"] | None = None
    normalizationMode: Literal["best-effort", "strict"] | None = None


class MarkdownChunkingConfig(BaseModel):
    strategy: Literal["character"]
    chunkSize: int = Field(gt=0)
    chunkOverlap: int = Field(ge=0)
    preserveDocumentBoundaries: bool | None = None
    maxChunkCount: int | None = Field(default=None, gt=0)


class GenerationParams(BaseModel):
    temperature: float | None = None
    topP: float | None = None
    maxNewTokens: int | None = None


class LocalModelConfig(BaseModel):
    provider: Literal["transformers"]
    modelId: str
    inferenceMode: Literal["auto", "text2text", "causal", "chat"] = "auto"
    device: Literal["cpu", "cuda", "auto"] | None = None
    torchDtype: Literal["auto", "float16", "bfloat16", "float32"] | None = None
    adapterModelId: str | None = None
    adapterRevision: str | None = None
    memoryOverflowPolicy: Literal["none", "limited", "extended"] = "none"
    memoryMode: Literal["standard", "offload-v1"] = "standard"


class ExampleGenerationConfig(BaseModel):
    mode: Literal["qa"]
    model: LocalModelConfig
    promptTemplate: str | None = Field(default=None, max_length=8_000)
    maxExamplesPerChunk: int | None = None
    batchSize: int | None = Field(default=None, gt=0)
    generationParams: GenerationParams | None = None
    failurePolicy: Literal["fail", "skip"] | None = None


class DatasetPreparationRecipe(BaseModel):
    task: dict[str, Any] | None = None
    normalization: DocumentNormalizationConfig | None = None
    chunking: MarkdownChunkingConfig | None = None
    generation: ExampleGenerationConfig | None = None


class DatasetPreparationExecutionPlan(BaseModel):
    schemaVersion: Literal["1"]
    inputIntent: Literal[
        "use-existing-dataset",
        "combine-existing-datasets",
        "create-from-source-material",
    ]
    method: Literal[
        "validate-and-split",
        "combine-and-split",
        "fixed-length",
        "topic-aware",
        "structure-aware",
        "use-source-metadata",
        "model-assisted-metadata",
        "use-existing-annotations",
    ]
    sourceKinds: list[Literal["structured", "document", "image"]]
    generationMode: Literal["none", "task-examples", "metadata-text"]


class DatasetSplitConfig(BaseModel):
    trainRatio: float
    validationRatio: float | None = None
    testRatio: float
    seed: int | None = None
    shuffle: bool | None = None


# Mirror validateDatasetPreparationSaveName in contracts/runtime. ECMAScript
# trim and UTF-16 length are deliberate: Python strip/codepoint length differ.
_DATASET_NAME_TRIM = "\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def normalize_dataset_output_base_name(value: object) -> str | None:
    if value is None:
        return None
    if type(value) is not str:
        raise ValueError("Dataset output name is invalid.")
    name = value.strip(_DATASET_NAME_TRIM)
    if not name:
        return None
    if (len(name) > 128 or len(name.encode("utf-16-le", errors="surrogatepass")) // 2 > 128
            or name in (".", "..") or name.endswith((".", " "))
            or any(character in '<>:"/\\|?*' or ord(character) < 32 for character in name)):
        raise ValueError("Dataset output name is invalid.")
    return name


class DatasetOutputConfigNaming(BaseModel):
    baseName: str | None = None

    @field_validator("baseName", mode="before")
    @classmethod
    def validate_base_name(cls, value: object) -> str | None:
        return normalize_dataset_output_base_name(value)


class DatasetOutputConfig(BaseModel):
    format: Literal["jsonl", "json", "csv", "parquet"]
    naming: DatasetOutputConfigNaming | None = None
    destinations: dict[str, Any] | None = None


class DatasetQualityRequestedPolicy(BaseModel):
    preset: Literal["recommended", "strict"]
    allowedLanguages: list[str] | None = None
    requireLicenseMetadata: bool | None = None
    requireConsentMetadata: bool | None = None
    includeSourceAttribution: bool | None = None
    excludedBenchmarkIds: list[str] | None = None
    maxRowsPerSource: int | None = Field(default=None, ge=1, le=1_000_000)


class DatasetQualityMandatoryChecks(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    sourceAssociation: Literal[True]

    schemaCheck: Literal[True] = Field(alias="schema")
    exactDuplicates: Literal[True]
    fuzzyDuplicates: Literal[True]
    sensitivePersonalData: Literal[True]
    secretLikeContent: Literal[True]
    splitLeakage: Literal[True]


class DatasetQualityEffectivePolicy(BaseModel):
    policyId: str
    revision: str
    scope: Literal["workspace", "organization"]
    preset: Literal["recommended", "strict"]
    allowedLanguages: list[str]
    requireLicenseMetadata: bool
    requireConsentMetadata: bool
    includeSourceAttribution: bool = False
    excludedBenchmarkIds: list[str]
    maxRowsPerSource: int = Field(ge=1, le=1_000_000)
    minimumTextCharacters: int = Field(ge=0, le=1_000_000)
    maximumTextCharacters: int = Field(ge=1, le=1_000_000)
    fuzzyDuplicateSimilarity: float = Field(ge=0.0, le=1.0)
    maxFuzzyCandidatesPerRow: int = Field(ge=1, le=1024)
    maxReportSamplesPerReason: int = Field(ge=0, le=100)
    mandatoryChecks: DatasetQualityMandatoryChecks


class DatasetQualityRuntimeConfig(BaseModel):
    requestedPolicy: DatasetQualityRequestedPolicy
    effectivePolicy: DatasetQualityEffectivePolicy
    reviewRequired: bool


class AdvancedContentProcessingConfig(BaseModel):
    strategy: Literal["token", "sentence", "section", "table", "semantic", "layout"]
    maxTokensPerChunk: int | None = Field(default=None, ge=32, le=4096)
    maxSourceSpans: int | None = Field(default=None, ge=1, le=100_000)
    semanticBoundaryThreshold: float | None = Field(default=None, ge=0.0, le=1.0)
    layoutEnabled: StrictBool | None = None
    ocrEnabled: StrictBool | None = None
    ocrLanguage: str | None = Field(default=None, strict=True, max_length=35,
                                   pattern=r"^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$")


class AdvancedSemanticCurationConfig(BaseModel):
    enabled: bool
    embeddingAlgorithm: Literal["hashed-token-v1"] | None = None
    similarityThreshold: float | None = Field(default=None, ge=0.0, le=1.0)
    maxComparisonsPerRow: int | None = Field(default=None, ge=1, le=1024)
    maxRowsPerSource: int | None = Field(default=None, ge=1, le=1_000_000)
    balanceField: str | None = Field(default=None, max_length=128)
    hardNegativeMining: bool | None = None


class AdvancedSyntheticVerificationConfig(BaseModel):
    enabled: bool
    candidatesPerChunk: int | None = Field(default=None, ge=1, le=4)
    minimumGroundingScore: float | None = Field(default=None, ge=0.0, le=1.0)
    minimumCriticScore: float | None = Field(default=None, ge=0.0, le=1.0)
    minimumDiversityScore: float | None = Field(default=None, ge=0.0, le=1.0)
    requireReview: bool | None = None


class DatasetPreparationAdvancedConfig(BaseModel):
    preset: Literal[
        "standard",
        "better-document-understanding",
        "generate-examples",
        "topic-aware",
        "structure-aware",
    ]
    content: AdvancedContentProcessingConfig | None = None
    semantic: AdvancedSemanticCurationConfig | None = None
    synthetic: AdvancedSyntheticVerificationConfig | None = None


class PrepareTrainingDatasetRequest(BaseModel):
    workspaceId: str | None = None
    sourceInputs: list[DatasetPreparationSourceInput]
    preparation: DatasetPreparationExecutionPlan | None = None
    recipe: DatasetPreparationRecipe
    split: DatasetSplitConfig
    output: DatasetOutputConfig
    quality: DatasetQualityRuntimeConfig | None = None
    advanced: DatasetPreparationAdvancedConfig | None = None
    runtime: dict[str, Any] | None = None


class ReviewDatasetRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    operation: Literal["read", "reject", "replace"]
    inputPath: str
    outputHandle: str = "reviewed.parquet"
    page: int = Field(default=0, ge=0)
    pageSize: Literal[10, 25, 50] = 10
    rowIndex: int = Field(default=0, ge=0)
    rowFingerprint: str = Field(
        default="sha256:" + ("0" * 64),
        pattern=r"^sha256:[a-f0-9]{64}$",
    )
    replacementRow: dict[str, Any] | None = None
    runtime: dict[str, Any]


class ContextSourceInformation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    author: str | None = Field(default=None, max_length=512)
    license: str | None = Field(default=None, max_length=512)
    consent: str | None = Field(default=None, max_length=512)
    sourceUrl: str | None = Field(default=None, max_length=2_048)
    language: str | None = Field(default=None, max_length=16)


class ContextSourceCheckSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    preset: Literal["recommended", "strict"]
    allowedLanguages: list[str] = Field(min_length=1, max_length=16)
    requireLicenseMetadata: bool
    requireConsentMetadata: bool
    includeSourceAttribution: bool


class ContextGenerationSourceInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    artifactId: str = Field(min_length=1, max_length=512)
    localPath: str = Field(min_length=1)
    mediaType: str = Field(min_length=1, max_length=200)
    originalName: str | None = Field(default=None, max_length=512)
    sourceDigest: str = Field(pattern=r"^sha256:[a-f0-9]{64}$")
    sizeBytes: int = Field(ge=0, le=64 * 1024 * 1024)
    sourceInformation: ContextSourceInformation | None = None


class ContextGenerationManualInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(min_length=1, max_length=128)
    title: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1, max_length=200_000)
    digest: str = Field(pattern=r"^sha256:[a-f0-9]{64}$")


class ContextChunkingSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    strategy: Literal[
        "fixed-length",
        "topic-aware",
        "sentence",
        "section",
        "structure-aware",
    ]
    chunkCharacters: int = Field(ge=64, le=32_000)
    overlapCharacters: int = Field(ge=0, le=8_000)
    maximumTokensPerChunk: int | None = Field(default=None, ge=32, le=4_096)
    topicBoundarySensitivity: float | None = Field(default=None, ge=0.0, le=1.0)
    textFields: list[str] | None = Field(default=None, max_length=32)
    maximumChunks: int | None = Field(default=None, ge=1, le=100_000)


class ContextEmbeddingSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    provider: Literal["transformers"]
    modelId: str = Field(min_length=3, max_length=193)
    # Runtime-only host reference. Public commands and portable manifests omit it.
    localModelReference: str | None = Field(default=None, min_length=1, max_length=4096)
    dimensions: int | None = Field(default=None, ge=1, le=8_192)
    batchSize: int = Field(default=16, ge=1, le=128)
    device: Literal["cpu", "cuda", "auto"] = "cpu"

    @field_validator("localModelReference")
    @classmethod
    def validate_local_model_reference(cls, value: str | None) -> str | None:
        if value is not None:
            from pathlib import Path
            if (value != value.strip() or not Path(value).is_absolute()
                    or value.startswith(("\\\\", "//"))
                    or any(ord(character) < 32 or ord(character) == 127 for character in value)):
                raise ValueError("The existing local embedding model reference is invalid.")
        return value


class ContextPackLocalModelSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    provider: Literal["transformers"]
    modelId: str = Field(min_length=3, max_length=193)
    inferenceMode: Literal["auto", "causal", "chat"] = "auto"
    device: Literal["auto", "cpu", "cuda"] = "auto"
    torchDtype: Literal["auto", "float16", "bfloat16", "float32"] = "auto"
    maximumOutputTokens: int = Field(default=1_024, ge=64, le=8_192)


class ContextPackSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    inputMode: Literal["manual", "source-materials"]
    method: Literal["none", "local-model"]
    cleaningPreset: Literal["standard", "strict"] | None = None
    maximumSummaryLines: int | None = Field(default=None, ge=1, le=1_000)
    model: ContextPackLocalModelSettings | None = None


class ContextGenerationRuntimeSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    runtimeWorkingDirectory: str = Field(min_length=1)


class ContextGenerationTaskRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    workspaceId: str = Field(min_length=1, max_length=128)
    kind: Literal["rag-database", "markdown-context-pack"]
    name: str = Field(min_length=1, max_length=120)
    sources: list[ContextGenerationSourceInput] = Field(max_length=32)
    manualEntries: list[ContextGenerationManualInput] = Field(max_length=32)
    chunking: ContextChunkingSettings
    sourceChecks: ContextSourceCheckSettings | None = None
    embedding: ContextEmbeddingSettings | None = None
    contextPack: ContextPackSettings | None = None
    runtime: ContextGenerationRuntimeSettings


class ContextArtifactOperationTaskRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    workspaceId: str = Field(min_length=1, max_length=128)
    operation: Literal["inspect-source", "inspect-artifact", "query"]
    artifactId: str = Field(min_length=1, max_length=512)
    localPath: str = Field(min_length=1)
    mediaType: str = Field(min_length=1, max_length=200)
    digest: str = Field(pattern=r"^sha256:[a-f0-9]{64}$")
    sizeBytes: int = Field(ge=1, le=64 * 1024 * 1024)
    originalName: str | None = Field(default=None, max_length=512)
    chunking: ContextChunkingSettings | None = None
    sourceInformation: ContextSourceInformation | None = None
    sourceChecks: ContextSourceCheckSettings | None = None
    query: str | None = Field(default=None, min_length=1, max_length=4_000)
    maximumResults: int | None = Field(default=None, ge=1, le=20)
    embeddingDevice: Literal["cpu", "cuda", "auto"] | None = None
    # Runtime-only capability data from the owning host; never read from ZIP metadata.
    approvedEmbedding: ContextEmbeddingSettings | None = None
    runtime: ContextGenerationRuntimeSettings

    @field_validator("approvedEmbedding", mode="before")
    @classmethod
    def validate_approved_query_fields(cls, value):
        if value is not None and (
            not isinstance(value, dict)
            or set(value) != {"provider", "modelId", "localModelReference", "batchSize", "device"}
            or type(value.get("batchSize")) is not int or value["batchSize"] != 1
        ):
            raise ValueError("The approved query model fields are invalid.")
        return value

    @model_validator(mode="after")
    def validate_approved_query_model(self):
        model = self.approvedEmbedding
        if model is not None and (
            self.operation != "query" or model.localModelReference is None
            or model.device not in {"cpu", "cuda"}
            or self.embeddingDevice != model.device or model.batchSize != 1
            or model.dimensions is not None
        ):
            raise ValueError("The approved query model is invalid.")
        return self


class PythonRuntimeOutputDescriptor(BaseModel):
    name: str
    role: Literal["dataset", "train", "validation", "test", "metrics", "report", "quarantine", "review", "artifact"] | None = None
    outputHandle: str
    tempPath: str = Field(exclude=True)
    mediaType: str
    sizeBytes: int | None = None
    metadata: dict[str, Any] | None = None


class DatasetPreparationSummary(BaseModel):
    sourceDocumentCount: int
    normalizedDocumentCount: int
    skippedDocumentCount: int
    chunkCount: int
    generatedExampleCount: int
    datasetRowCount: int
    trainRowCount: int
    validationRowCount: int
    testRowCount: int
    acceptedRowCount: int | None = None
    quarantinedRowCount: int | None = None


class DatasetPreparationWarning(BaseModel):
    code: str
    message: str
    sourceArtifactId: str | None = None


class PrepareTrainingDatasetResult(BaseModel):
    outputs: list[PythonRuntimeOutputDescriptor]
    summary: DatasetPreparationSummary
    qualityReport: dict[str, Any] | None = None
    advancedReport: dict[str, Any] | None = None
    warnings: list[DatasetPreparationWarning] | None = None


class TrainModelBaseModelInput(BaseModel):
    modelRecordId: str | None = None
    provider: str | None = None
    modelId: str | None = None
    localPath: str | None = None
    inferenceMode: Literal["text2text", "causal", "chat"] | None = None


class TrainModelDatasetInput(BaseModel):
    artifactId: str
    splitRole: Literal["train", "validation", "test"]
    format: str | None = None
    path: str | None = None
    metadata: dict[str, Any] | None = None


class TrainModelTaskRequest(BaseModel):
    trainingTask: str | None = None
    baseModel: TrainModelBaseModelInput
    datasets: list[TrainModelDatasetInput]
    method: Literal["lora", "qlora", "full-finetune"]
    commonParameters: dict[str, Any] | None = None
    advancedParameters: dict[str, Any] | None = None
    output: dict[str, Any]
    validation: dict[str, Any] | None = None
    runMetadata: dict[str, Any] | None = None


class TrainModelTaskResult(BaseModel):
    runId: str
    status: Literal["queued", "running", "succeeded", "failed", "cancelled"]
    outputDirectory: str | None = None
    outputModelName: str | None = None
    checkpoints: list[dict[str, Any]] | None = None
    metrics: dict[str, float] | None = None
    logs: list[str] | None = None
    warnings: list[str] | None = None
    validationReportPath: str | None = None
    generatedModelCandidate: dict[str, Any] | None = None
    error: dict[str, Any] | None = None


class ValidateModelTaskRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    modelRecordId: str
    modelPath: str
    expectedLoRA: bool | None = None
    expectedRecurrentAdditions: bool | None = None
    validationStrictness: Literal["normal", "publish"] | None = None


class ValidateModelTaskResult(BaseModel):
    modelRecordId: str
    status: Literal["unknown", "valid", "invalid", "warning"]
    validationReportPath: str | None = None
    validationDiffPath: str | None = None
    serializationFormat: str | None = None
    shardCount: int | None = None
    detectedLoRA: bool | None = None
    detectedRecurrentAdditions: bool | None = None
    validatedModelPath: str | None = None
    validatedAt: str | None = None
    validationStrictness: Literal["normal", "publish"] | None = None
    tensorChecksCompleted: bool | None = None
    warnings: list[str] | None = None
    errors: list[str] | None = None
