from __future__ import annotations

import json
import hashlib
import hmac
import platform
import secrets
from concurrent.futures import Future, ThreadPoolExecutor, TimeoutError as FutureTimeoutError
from datetime import datetime, timezone
from os import getenv
from pathlib import Path
from threading import Lock
import time
from typing import Any, Callable, Literal
import re

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler

from .models import (
    CancelPythonRuntimeTaskResult,
    ContextArtifactOperationTaskRequest,
    ContextGenerationTaskRequest,
    EnsureModelDownloadRequest,
    EnsureModelDownloadResult,
    LocalModelConfig,
    LoadedModelDescriptor,
    ModelStatusResult,
    PrepareTrainingDatasetRequest,
    ReviewDatasetRequest,
    PythonRuntimeCapabilitiesResult,
    PythonRuntimeError,
    PythonRuntimeHealthCheckResult,
    PythonRuntimeHealthStatus,
    PythonRuntimeTaskStatusResult,
    StartPythonRuntimeTaskRequest,
    StartPythonRuntimeTaskResult,
    TrainModelTaskRequest,
    UnloadModelsResult,
    ValidateModelTaskRequest,
    ExampleGenerationConfig,
    GenerationParams,
    ValidateModelTaskResult,
)
from .tasks.example_generation import ensure_generation_model_downloaded
from .tasks.constrained_json_decoder import get_constrained_json_decoder_runtime_status
from .generation_capacity import read_local_accelerator_memory_bytes
from .tasks.local_text_generation import (
    GenerationModelAvailability,
    GenerationModelDownloadRevisionError,
    describe_loaded_generation_models,
    ensure_generation_adapter_is_available,
    ensure_generation_model_is_available,
    get_or_create_local_text_generator,
    unload_generation_models, capture_standard_generation_completion,
)
from .tasks.model_validation import validate_model_output
from .tasks.context_generation import (
    ContextGenerationCancellationRequested,
    generate_context_artifact,
)
from .tasks.context_artifact_operation import (
    ContextArtifactOperationCancellationRequested,
    operate_on_context_artifact,
)
from .tasks.prepare_training_dataset import DatasetPreparationCancellationRequested, prepare_training_dataset
from .ocr.protocol import OcrContractError, OcrUnavailable
from .ocr.task_sources import CAPABILITY as OCR_TASK_CAPABILITY, task_ocr_sources
from .tasks.review_dataset import review_dataset
from .tasks.train_model import TrainingCancellationRequested, train_model
from .tasks.approved_local_training_session import (
    CAPABILITY as ORIGINAL_TRAINING_CAPABILITY, MAX_BODY_BYTES as TRAINING_BODY_LIMIT,
    MAX_SESSIONS as TRAINING_SESSION_LIMIT, NativeTrainingProducer, NativeTrainingProfile,
    BoundedLocalTrainingProducer, BoundedLocalTrainingProfile,
    OriginalTrainingSession, TrainingSessionError, capture_definition,
    _copy as _capture_training_stage_input,
)
from .tasks import original_training_session_exit as _training_exit_ready
from .tasks.model_source_task import (
    CAPABILITY as MODEL_SOURCE_TASK_CAPABILITY, SESSION_CAPABILITY as MODEL_SOURCE_SESSION_CAPABILITY,
    COMPLETION_CAPABILITY as MODEL_SOURCE_COMPLETION_CAPABILITY,
    ModelSourceTaskError, ModelSourceTaskOwner,
    captured_selection as capture_model_source_selection, has_source_transfer,
    read_acknowledgement as read_model_source_acknowledgement, read_source_binding, read_source_completion,
    valid_task_id as valid_model_source_task_id,
)
from .tasks.model_source_identity import (
    CAPABILITY as MODEL_SOURCE_IDENTITY_CAPABILITY, ModelSourceIdentityError,
    read_identity_request, inspect_model_source_identity,
)

from .tasks.original_conversation_task import (
    CAPABILITY as CONVERSATION_COMPLETION_CAPABILITY, ConversationCompletionError,
    ConversationCompletionSelection, OriginalConversationTask, read_request as read_conversation_request,
)

from .tasks.original_context_task import (
    CAPABILITY as CONTEXT_COMPLETION_CAPABILITY, ContextCompletionError,
    ContextCompletionSelection, OriginalContextTask, read_request as read_context_request,
)
from .tasks.original_validation_task import (
    CAPABILITY as VALIDATION_COMPLETION_CAPABILITY, ValidationCompletionError,
    ValidationCompletionSelection, OriginalValidationTask, read_request as read_validation_request,
    validation_resource_scope,
)
from .tasks.original_model_download_task import (
    CAPABILITY as MODEL_DOWNLOAD_COMPLETION_CAPABILITY, ModelDownloadCompletionError,
    ModelDownloadCompletionSelection, OriginalModelDownloadTask, read_request as read_model_download_request,
    model_download_resource_scope, model_download_frame,
)
from .tasks.context_resource_completion import context_resource_scope
from .tasks.original_training_task import (
    CAPABILITY as ORDINARY_TRAINING_COMPLETION_CAPABILITY,
    TrainingCompletionError, TrainingCompletionSelection, OriginalTrainingTask,
    read_request as read_ordinary_training_request,
)
from .tasks.original_dataset_task import (
    CAPABILITY as DATASET_COMPLETION_CAPABILITY,
    DatasetCompletionError, DatasetCompletionSelection, OriginalDatasetTask,
    read_request as read_dataset_request,
)
from .tasks.dataset_preparation_resource_completion import dataset_preparation_resource_scope
from .tasks.ordinary_training_pipeline import ordinary_training_resource_scope
from .tasks.model_device_completion import OriginalGeneratorSetup

RUNTIME_ID = getenv("PYTHON_RUNTIME_ID", "python-sidecar")
WORKER_VERSION = getenv("PYTHON_RUNTIME_WORKER_VERSION", "0.1.0")
WORKER_STARTED_AT = datetime.now(timezone.utc).isoformat()
PYTHON_VERSION = platform.python_version()
RUNTIME_AUTH_TOKEN = getenv("PYTHON_RUNTIME_AUTH_TOKEN", "").strip()

_TASK_ERROR_CODE_PATTERN = re.compile(r"^[a-z][a-z0-9_]{0,95}$")
_TASK_ERROR_STAGES = {"normalization", "chunking", "generation", "split"}


def _safe_task_error_code(error: Exception) -> str:
    if isinstance(error, OcrUnavailable):
        return "ocr_unavailable"
    if isinstance(error, OcrContractError):
        return "ocr_input_invalid"
    candidate = getattr(error, "error_code", None)
    return (
        candidate
        if isinstance(candidate, str) and _TASK_ERROR_CODE_PATTERN.fullmatch(candidate)
        else "task_failed"
    )


def _safe_task_error_stage(error: Exception) -> str | None:
    if isinstance(error, (OcrUnavailable, OcrContractError)):
        return "normalization"
    candidate = getattr(error, "stage", None)
    return candidate if candidate in _TASK_ERROR_STAGES else None


def _safe_task_error_details(error: Exception) -> dict:
    details = {"diagnosticClass": type(error).__name__}
    # Notification history is a public diagnostic sink. Copy no arbitrary details.
    if _safe_task_error_code(error) != "generation_insufficient_resources":
        return details
    raw = getattr(error, "details", None)
    value = raw.get("memoryShortfall") if isinstance(raw, dict) else None
    if not isinstance(value, dict):
        return details
    resource = value.get("resource")
    fields = ("requiredBytes", "availableBytes", "allowedOverflowBytes")
    if type(resource) is not str or resource not in {"ram", "vram", "combined"} or not all(
        type(value.get(key)) is int and 0 <= value[key] <= 1024 ** 5 for key in fields
    ):
        return details
    required, available, overflow = (value[key] for key in fields)
    if required <= available + overflow or resource == "vram" and overflow != 0:
        return details
    details["memoryShortfall"] = {"resource": resource, **{key: value[key] for key in fields}}
    return details


def _safe_task_error_message(error: Exception) -> str:
    if isinstance(error, OcrUnavailable):
        return "Text recognition is unavailable. Choose an installed Windows recognition language, or turn off scanned-PDF recognition."
    if isinstance(error, OcrContractError):
        return "The scanned PDF or its settings could not be verified. Select the source again and check the recognition language."
    if getattr(error, "error_code", None) == "model_download_invalid_snapshot":
        return "Downloaded files did not form a complete model. Retry to resume and verify the saved files."
    if getattr(error, "error_code", None) == "model_download_interrupted":
        return "Model download was interrupted. Retry to resume the saved partial download."
    return "Runtime task failed. Review host diagnostics and retry."

app = FastAPI(title="ai-system-builder python runtime worker", version=WORKER_VERSION)
TASK_EXECUTOR = ThreadPoolExecutor(max_workers=1)
TASK_REGISTRY_LOCK = Lock()
TASK_REGISTRY: dict[str, dict[str, Any]] = {}
MODEL_UNLOAD_IN_PROGRESS = False
MODEL_DOWNLOAD_OPERATIONS = 0
TASK_WAIT_POLL_SECONDS = 1.0
TASK_REQUEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9._:-]{1,128}$")


def _bounded_env_int(name: str, default: int, minimum: int, maximum: int) -> int:
    try:
        value = int(getenv(name, str(default)))
    except ValueError:
        return default
    return min(max(value, minimum), maximum)


TASK_MAX_ACTIVE = _bounded_env_int("PYTHON_RUNTIME_MAX_ACTIVE_TASKS", 8, 1, 32)
TASK_MAX_RETAINED = _bounded_env_int("PYTHON_RUNTIME_MAX_RETAINED_TASKS", 256, 1, 1024)


def _opaque_task_resource_ref(request_id: str, role: str) -> str:
    digest = hmac.new(
        RUNTIME_AUTH_TOKEN.encode("utf-8"),
        f"{request_id}:{role}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return f"{role}:{digest}"


def _runtime_output_directory(payload: PrepareTrainingDatasetRequest) -> Path:
    runtime = payload.runtime
    configured = (
        runtime.get("runtimeWorkingDirectory")
        if isinstance(runtime, dict)
        else None
    )
    if not isinstance(configured, str) or not configured.strip():
        raise ValueError("Runtime output root is required.")
    candidate = Path(configured)
    if not candidate.is_absolute() or candidate.is_symlink():
        raise ValueError("Runtime output root is invalid.")
    canonical = candidate.resolve(strict=True)
    if not canonical.is_dir():
        raise ValueError("Runtime output root is invalid.")
    return canonical


def _request_has_valid_launch_token(authorization_header: str | None) -> bool:
    if not RUNTIME_AUTH_TOKEN or not authorization_header:
        return False
    scheme, separator, supplied_token = authorization_header.partition(" ")
    if not separator or scheme.lower() != "bearer" or not supplied_token:
        return False
    try:
        return secrets.compare_digest(supplied_token, RUNTIME_AUTH_TOKEN)
    except (TypeError, ValueError):
        return False


@app.middleware("http")
async def require_launch_authentication(request: Request, call_next):
    if not RUNTIME_AUTH_TOKEN:
        return JSONResponse(
            status_code=503,
            content={"error": {"code": "runtime_auth_unconfigured", "message": "Runtime authentication is unavailable."}},
        )
    if not _request_has_valid_launch_token(request.headers.get("authorization")):
        return JSONResponse(
            status_code=401,
            headers={"www-authenticate": "Bearer"},
            content={"error": {"code": "runtime_auth_required", "message": "Runtime authentication is required."}},
        )
    return await call_next(request)


def _model_source_error(status_code=409):
    return JSONResponse(status_code=status_code, content={"error": {
        "code": "model_source_task_unconfirmed", "message": "The model file transfer could not be confirmed.", "retryable": False}})


def _conversation_error(status_code=409):
    return JSONResponse(status_code=status_code, content={"error": {
        "code": "original_conversation_unconfirmed", "message": "The original generation operation could not be confirmed.", "retryable": False}})


def _context_error(status_code=409):
    return JSONResponse(status_code=status_code, content={"error": {
        "code": "original_context_unconfirmed", "message": "The original Context operation could not be confirmed.", "retryable": False}})


def _dataset_completion_error(status_code=409):
    return JSONResponse(status_code=status_code, content={"error": {
        "code": "original_dataset_unconfirmed", "message": "The original dataset operation could not be confirmed.", "retryable": False}})


def _validation_error(status_code=409):
    return JSONResponse(status_code=status_code, content={"error": {
        "code": "original_validation_unconfirmed", "message": "The original validation operation could not be confirmed.", "retryable": False}})


def _model_download_completion_error(status_code=409):
    return JSONResponse(status_code=status_code, content={"error": {
        "code": "original_model_download_unconfirmed", "message": "The original Model download operation could not be confirmed.", "retryable": False}})


def _ordinary_training_completion_error(status_code=409):
    return JSONResponse(status_code=status_code, content={"error": {
        "code": "original_training_completion_unconfirmed", "message": "The original training operation could not be confirmed.", "retryable": False}})




@app.exception_handler(RequestValidationError)
async def sanitize_model_source_validation(request: Request, error: RequestValidationError):
    body = error.body
    if type(body) is dict and "originalCompletion" in body:
        return _conversation_error(422)
    if has_source_transfer(body) or type(body) is dict and has_source_transfer(body.get("payload")):
        return _model_source_error(422)
    return await request_validation_exception_handler(request, error)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _task_retains_custody(task) -> bool:
    owner = task.get("_modelSourceOwner")
    training = task.get("_originalTrainingOwner")
    conversation = task.get("_originalConversationOwner")
    context = task.get("_originalContextOwner")
    validation = task.get("_originalValidationOwner")
    download = task.get("_originalModelDownloadOwner")
    ordinary_training = task.get("_originalOrdinaryTrainingOwner")
    dataset = task.get("_originalDatasetOwner")
    return (task.get("status") in {"queued", "running"} or
            isinstance(owner, ModelSourceTaskOwner) and owner.retains_record or
            isinstance(training, OriginalTrainingSession) and training.retains_record or
            isinstance(conversation, OriginalConversationTask) and conversation.retains_record or
            type(context) is OriginalContextTask and context.retains_record or
            type(validation) is OriginalValidationTask and validation.retains_record or
            type(download) is OriginalModelDownloadTask and download.retains_record or
            type(ordinary_training) is OriginalTrainingTask and ordinary_training.retains_record or
            type(dataset) is OriginalDatasetTask and dataset.retains_record)


def _task_execution_active(task) -> bool:
    training = task.get("_originalTrainingOwner")
    # Remote session settlement cannot reopen a resource-bearing original
    # worker while its supervisor is still confirming process/Job retirement.
    return training.blocks_recovery if isinstance(training, OriginalTrainingSession) else _task_retains_custody(task)


def _source_record_current_locked(record, owner) -> bool:
    return (isinstance(owner, ModelSourceTaskOwner) and TASK_REGISTRY.get(owner.task_id) is record and
            record.get("_modelSourceOwner") is owner and
            record.get("_modelSourceIncarnation") == (RUNTIME_ID, WORKER_STARTED_AT))


def _publish_source_task(record, owner, **updates) -> bool:
    with TASK_REGISTRY_LOCK:
        if not _source_record_current_locked(record, owner):
            return False
        record.update(updates)
        record["updatedAt"] = _now_iso()
        return True


def _active_task_count() -> int:
    with TASK_REGISTRY_LOCK:
        return sum(_task_execution_active(task) for task in TASK_REGISTRY.values())


def _prune_terminal_tasks_locked() -> None:
    terminal_ids = [
        request_id
        for request_id, task in TASK_REGISTRY.items()
        if task.get("status") in {"succeeded", "failed", "cancelled"} and not _task_retains_custody(task)
    ]
    while len(terminal_ids) > TASK_MAX_RETAINED:
        TASK_REGISTRY.pop(terminal_ids.pop(0), None)


def _safe_task_metadata(metadata: dict[str, Any] | None) -> dict[str, Any]:
    safe: dict[str, Any] = {"runtimeId": RUNTIME_ID}
    workspace_id = metadata.get("workspaceId") if isinstance(metadata, dict) else None
    if isinstance(workspace_id, str) and 0 < len(workspace_id) <= 128:
        safe["workspaceId"] = workspace_id
    return safe


def _resolve_dataset_preparation_inactivity_timeout_ms(request: StartPythonRuntimeTaskRequest) -> int | None:
    if request.metadata and isinstance(request.metadata.get("datasetPreparationInactivityTimeoutMs"), int):
        timeout_ms = int(request.metadata["datasetPreparationInactivityTimeoutMs"])
        if timeout_ms > 0:
            return timeout_ms
    if request.timeoutMs and request.timeoutMs > 0:
        return int(request.timeoutMs)
    return None


def _create_task_record(request_id: str, task_type: str, metadata: dict[str, Any] | None = None) -> dict[str, Any]:
    now = _now_iso()
    return {
        "requestId": request_id,
        "taskType": task_type,
        "status": "queued",
        "progress": None,
        "data": None,
        "error": None,
        "startedAt": now,
        "updatedAt": now,
        "completedAt": None,
        "metadata": _safe_task_metadata(metadata),
        "future": None,
        "cancellationRequested": False,
    }


def _update_task(request_id: str, **updates: Any) -> None:
    with TASK_REGISTRY_LOCK:
        task = TASK_REGISTRY.get(request_id)
        if task is None:
            return
        # Legacy ID-only continuations cannot write a private successor record.
        if (isinstance(task.get("_modelSourceOwner"), ModelSourceTaskOwner) or isinstance(task.get("_originalTrainingOwner"), OriginalTrainingSession) or
                isinstance(task.get("_originalConversationOwner"), OriginalConversationTask) or
                type(task.get("_originalDatasetOwner")) is OriginalDatasetTask or
                type(task.get("_originalContextOwner")) is OriginalContextTask or
                type(task.get("_originalValidationOwner")) is OriginalValidationTask or
                type(task.get("_originalModelDownloadOwner")) is OriginalModelDownloadTask or
                type(task.get("_originalOrdinaryTrainingOwner")) is OriginalTrainingTask):
            return
        task.update(updates)
        task["updatedAt"] = _now_iso()


def _build_task_status_result(record: dict[str, Any]) -> PythonRuntimeTaskStatusResult:
    owner = record.get("_modelSourceOwner")
    data = owner.generic_result() if isinstance(owner, ModelSourceTaskOwner) and record.get("data") is not None else record.get("data")
    return PythonRuntimeTaskStatusResult(
        requestId=record["requestId"],
        taskType=record.get("taskType"),
        status=record["status"],
        progress=record.get("progress"),
        data=data,
        error=record.get("error"),
        startedAt=record.get("startedAt"),
        updatedAt=record.get("updatedAt"),
        completedAt=record.get("completedAt"),
        metadata=record.get("metadata"),
    )


def _run_task(request: StartPythonRuntimeTaskRequest, *, original_conversation=None, original_context=None, original_context_record=None,
        original_training=None, original_training_record=None, original_training_backend=None,
        original_dataset=None, original_dataset_record=None, original_dataset_backend=None) -> Any:
    if request.taskType == "ensure-model-download":
        payload = EnsureModelDownloadRequest.model_validate(request.payload)
        if payload.sourceTransfer is not None:
            raise ModelSourceTaskError()
        def on_model_download_progress(progress: dict[str, Any]) -> None:
            _update_task(request.requestId, progress=progress)

        return _ensure_model_download_data(payload, on_progress=on_model_download_progress)

    if request.taskType == "train-model":
        payload = TrainModelTaskRequest.model_validate(request.payload)
        def on_training_progress(progress: dict[str, Any]) -> None:
            if type(original_training) is OriginalTrainingTask:
                with TASK_REGISTRY_LOCK:
                    if (not _ordinary_training_record_current_locked(original_training_record, original_training) or
                            original_training_record.get("cancellationRequested") is True):
                        raise TrainingCancellationRequested("Original training is no longer current.")
                    original_training_record.update(progress=progress, updatedAt=_now_iso())
                print(json.dumps({"event": "runtime.train_model.progress"}), flush=True)
                return
            with TASK_REGISTRY_LOCK:
                cancellation_requested = TASK_REGISTRY.get(
                    request.requestId,
                    {},
                ).get("cancellationRequested") is True
            if cancellation_requested:
                raise TrainingCancellationRequested(
                    "Model training cancellation requested."
                )
            _update_task(request.requestId, progress=progress)
            print(json.dumps({"event": "runtime.train_model.progress"}), flush=True)

        print(json.dumps({"event": "runtime.train_model.started"}), flush=True)
        backend = original_training_backend if type(original_training) is OriginalTrainingTask else train_model
        result = backend(payload, on_progress=on_training_progress).model_dump(mode="json")
        print(
            json.dumps(
                {"event": "runtime.train_model.completed", "status": result.get("status")},
                ensure_ascii=False,
            ),
            flush=True,
        )
        return result

    if request.taskType == "prepare-training-dataset":
        payload = PrepareTrainingDatasetRequest.model_validate(request.payload)
        # Validate the complete source map before resolving even the output root.
        task_ocr_sources(payload)

        def preparation_cancelled() -> bool:
            with TASK_REGISTRY_LOCK:
                if type(original_dataset) is OriginalDatasetTask:
                    return (not _dataset_record_current_locked(original_dataset_record, original_dataset) or
                        original_dataset_record.get("cancellationRequested") is True)
                return TASK_REGISTRY.get(request.requestId, {}).get("cancellationRequested") is True

        def publish_preparation_progress(_request_id, *, progress):
            if type(original_dataset) is OriginalDatasetTask:
                with TASK_REGISTRY_LOCK:
                    if (not _dataset_record_current_locked(original_dataset_record, original_dataset) or
                            original_dataset_record.get("cancellationRequested") is True):
                        raise DatasetPreparationCancellationRequested("Original dataset work is no longer current.")
                    original_dataset_record.update(progress=progress, updatedAt=_now_iso())
            else:
                _update_task(_request_id, progress=progress)

        def on_generation_progress(progress: dict[str, Any]) -> None:
            processed = progress.get("processedChunkCount") or 0
            total = progress.get("totalChunkCount") or 0
            explicit_message = progress.get("message")
            message = (
                explicit_message
                if isinstance(explicit_message, str) and explicit_message.strip()
                else f"Processing chunk {min(processed + 1, total)}/{total}..."
            )
            publish_preparation_progress(
                request.requestId,
                progress={
                    "totalChunkCount": total,
                    "processedChunkCount": processed,
                    "generatedRowCount": progress.get("generatedRowCount") or 0,
                    "message": message,
                    **(
                        {"phase": progress["phase"]}
                        if isinstance(progress.get("phase"), str)
                        else {}
                    ),
                    **(
                        {"memoryOverflowActive": True}
                        if progress.get("memoryOverflowActive") is True
                        else {}
                    ),
                    **(
                        {
                            "estimatedMemoryOverflowBytes": progress[
                                "estimatedMemoryOverflowBytes"
                            ]
                        }
                        if isinstance(
                            progress.get("estimatedMemoryOverflowBytes"), int
                        )
                        else {}
                    ),
                    **(
                        {
                            "memoryOverflowLimitBytes": progress[
                                "memoryOverflowLimitBytes"
                            ]
                        }
                        if isinstance(progress.get("memoryOverflowLimitBytes"), int)
                        else {}
                    ),
                },
            )
            print(json.dumps({"event": "runtime.dataset_preparation.generation.progress"}), flush=True)

        backend = original_dataset_backend if type(original_dataset) is OriginalDatasetTask else prepare_training_dataset
        return backend(
            payload,
            on_generation_progress=on_generation_progress,
            output_directory=_runtime_output_directory(payload),
            cancelled=preparation_cancelled,
        ).model_dump(mode="json")

    if request.taskType == "generate-context-artifact":
        payload = ContextGenerationTaskRequest.model_validate(request.payload)

        def check_context_cancellation() -> None:
            if type(original_context) is OriginalContextTask:
                with TASK_REGISTRY_LOCK:
                    if (not _context_record_current_locked(original_context_record, original_context) or
                            original_context_record.get("cancellationRequested") is True):
                        raise ContextGenerationCancellationRequested("Original Context operation is no longer current.")
                return
            with TASK_REGISTRY_LOCK:
                cancellation_requested = TASK_REGISTRY.get(
                    request.requestId,
                    {},
                ).get("cancellationRequested") is True
            if cancellation_requested:
                raise ContextGenerationCancellationRequested(
                    "Context generation cancellation requested."
                )

        def on_context_progress(progress: dict[str, Any]) -> None:
            check_context_cancellation()
            if type(original_context) is OriginalContextTask:
                with TASK_REGISTRY_LOCK:
                    if not _context_record_current_locked(original_context_record, original_context):
                        raise ContextGenerationCancellationRequested("Original Context operation is no longer current.")
                    original_context_record.update(progress=progress, updatedAt=_now_iso())
            else:
                _update_task(request.requestId, progress=progress)
            print(
                json.dumps({"event": "runtime.context_generation.progress"}),
                flush=True,
            )

        return generate_context_artifact(
            payload,
            on_progress=on_context_progress,
            cancellation_check=check_context_cancellation,
        )

    if request.taskType == "context-artifact-operation":
        payload = ContextArtifactOperationTaskRequest.model_validate(
            request.payload
        )

        def check_context_operation_cancellation() -> None:
            if type(original_context) is OriginalContextTask:
                with TASK_REGISTRY_LOCK:
                    if (not _context_record_current_locked(original_context_record, original_context) or
                            original_context_record.get("cancellationRequested") is True):
                        raise ContextArtifactOperationCancellationRequested("Original Context operation is no longer current.")
                return
            with TASK_REGISTRY_LOCK:
                cancellation_requested = TASK_REGISTRY.get(
                    request.requestId,
                    {},
                ).get("cancellationRequested") is True
            if cancellation_requested:
                raise ContextArtifactOperationCancellationRequested(
                    "Context artifact operation cancellation requested."
                )

        return operate_on_context_artifact(
            payload,
            cancellation_check=check_context_operation_cancellation,
        )

    if request.taskType == "review-dataset":
        payload = ReviewDatasetRequest.model_validate(request.payload)
        return review_dataset(payload)


    if request.taskType == "conversation-text-generation":
        payload = request.payload if isinstance(request.payload, dict) else {}
        messages = payload.get("messages") if isinstance(payload.get("messages"), list) else []
        if not messages:
            raise RuntimeError("Conversation text generation requires at least one message.")
        selected_model_id = payload.get("selectedModelId")
        if not isinstance(selected_model_id, str) or not selected_model_id.strip():
            raise RuntimeError("Conversation text generation requires an approved selected model reference.")
        base_model_id = payload.get("baseModelId")
        if base_model_id is not None and (
            not isinstance(base_model_id, str) or not base_model_id.strip()
        ):
            raise RuntimeError("Conversation text generation base model reference is invalid.")
        adapter_revision = payload.get("adapterRevision")
        if adapter_revision is not None and not isinstance(adapter_revision, str):
            raise RuntimeError("Conversation text generation adapter revision is invalid.")
        runtime_model_id = base_model_id.strip() if base_model_id else selected_model_id
        adapter_model_id = selected_model_id if base_model_id else None
        loaded_model_data = next(
            (
                model
                for model in describe_loaded_generation_models()
                if model.get("modelId") == runtime_model_id
                and model.get("memoryMode", "standard") == "standard"
                and model.get("adapterModelId") == adapter_model_id
                and model.get("adapterRevision") == adapter_revision
            ),
            None,
        )
        selected_model = (
            LoadedModelDescriptor.model_validate(loaded_model_data)
            if loaded_model_data is not None
            else None
        )
        generation_payload = payload.get("generation") if isinstance(payload.get("generation"), dict) else {}
        params = GenerationParams(
            temperature=generation_payload.get("temperature") if isinstance(generation_payload.get("temperature"), (int, float)) else None,
            maxNewTokens=generation_payload.get("maxOutputTokens") if isinstance(generation_payload.get("maxOutputTokens"), int) else None,
        )
        config = ExampleGenerationConfig(
            mode="qa",
            model=LocalModelConfig(
                provider="transformers",
                modelId=runtime_model_id,
                inferenceMode=(
                    selected_model.inferenceMode if selected_model else "auto"
                ),
                device=selected_model.device if selected_model else "auto",
                torchDtype=selected_model.torchDtype if selected_model else "auto",
                adapterModelId=adapter_model_id,
                adapterRevision=adapter_revision,
            ),
            generationParams=params,
        )
        setup = OriginalGeneratorSetup() if type(original_conversation) is OriginalConversationTask else None
        if selected_model is None:
            if setup is not None:
                setup.source_attempted()
            ensure_generation_model_is_available(config)
            if adapter_model_id:
                ensure_generation_adapter_is_available(config)
        generator = get_or_create_local_text_generator(config, **({"_original_setup": setup} if setup is not None else {}))
        source_confirmed = setup.is_resident(generator) if setup is not None else False
        if setup is not None:
            setup.release()
        prompt = _build_conversation_prompt(messages)
        if type(original_conversation) is OriginalConversationTask:
            completion = capture_standard_generation_completion(generator)
            try:
                assistant_response_text = generator.generate_text(prompt).strip()
            finally:
                original_conversation.backend_finished(completion() and source_confirmed)
        else:
            assistant_response_text = generator.generate_text(prompt).strip()
        if not assistant_response_text:
            raise RuntimeError("Conversation text generation returned empty assistant text.")
        return {"assistantResponseText": assistant_response_text}

    if request.taskType == "validate-model":
        payload = ValidateModelTaskRequest.model_validate(request.payload)
        result = validate_model_output(
            Path(payload.modelPath),
            expected_lora=bool(payload.expectedLoRA),
            expected_recurrent_additions=bool(payload.expectedRecurrentAdditions),
            validation_strictness=payload.validationStrictness or "normal",
        )
        return ValidateModelTaskResult(
            modelRecordId=payload.modelRecordId,
            status=result["status"],
            validationReportPath=(
                _opaque_task_resource_ref(request.requestId, "validation-report")
                if result.get("validationReportPath")
                else None
            ),
            validationDiffPath=(
                _opaque_task_resource_ref(request.requestId, "validation-diff")
                if result.get("validationDiffPath")
                else None
            ),
            serializationFormat=result.get("serializationFormat"),
            shardCount=result.get("shardCount"),
            detectedLoRA=result.get("detectedLoRA"),
            detectedRecurrentAdditions=result.get("detectedRecurrentAdditions"),
            validatedAt=result.get("validatedAt"),
            validationStrictness=result.get("validationStrictness"),
            tensorChecksCompleted=result.get("tensorChecksCompleted"),
            warnings=result.get("warnings"),
            errors=result.get("errors"),
        ).model_dump(mode="json")

    raise RuntimeError(f"Task type '{request.taskType}' is not implemented yet.")




def _build_conversation_prompt(messages: list[dict[str, Any]]) -> str:
    parts: list[str] = []
    for message in messages:
        if not isinstance(message, dict):
            continue
        role = message.get("role")
        content = message.get("content")
        if role not in {"system", "user", "assistant"} or not isinstance(content, str):
            continue
        cleaned = content.strip()
        if not cleaned:
            continue
        parts.append(f"{role.upper()}: {cleaned}")
    parts.append("ASSISTANT:")
    return "\n\n".join(parts)


def _ensure_model_download_data(
    request: EnsureModelDownloadRequest,
    on_progress: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, Any]:
    if request.sourceTransfer is not None:
        raise ModelSourceTaskError()
    provider, model_id, revision = request.provider, request.modelId, request.revision
    source_manifest = request.sourceManifest.model_dump(mode="json") if request.sourceManifest is not None else None
    with model_download_frame(ensure_generation_model_downloaded) as original_frame:
        availability = ensure_generation_model_downloaded(
            LocalModelConfig(provider=provider, modelId=model_id),
            on_progress=on_progress,
            download_context={
                "inferenceMode": request.inferenceMode,
                "taskTags": request.taskTags,
                "artifactForm": request.artifactForm,
                **({"revision": revision} if revision is not None else {}),
                **({"sourceManifest": source_manifest} if source_manifest is not None else {}),
            },
        )
        if original_frame and (type(availability) is not GenerationModelAvailability or
                availability.provider != provider or availability.model_id != model_id):
            raise ModelDownloadCompletionError()
    if revision is not None and getattr(availability, "revision", None) != revision:
        raise GenerationModelDownloadRevisionError("Pinned model download revision could not be confirmed.")
    if source_manifest is not None and getattr(availability, "verified_manifest_digest", None) != source_manifest["manifestDigest"]:
        from .tasks.model_download_manifest import ModelDownloadManifestError
        raise ModelDownloadManifestError()
    result = EnsureModelDownloadResult(
        provider=provider,
        modelId=model_id,
        revision=revision,
        downloaded=availability.downloaded,
        fromCache=availability.from_cache,
        modelHandle=availability.cache_handle,
    ).model_dump(mode="json")
    if revision is None:
        result.pop("revision", None)
    if source_manifest is not None:
        result["verifiedManifestDigest"] = source_manifest["manifestDigest"]
    else:
        result.pop("verifiedManifestDigest", None)
    return result


def _start_async_task(request: StartPythonRuntimeTaskRequest) -> StartPythonRuntimeTaskResult:
    conversation_selection = context_selection = validation_selection = download_selection = training_selection = dataset_selection = None
    if "originalCompletion" in request.model_fields_set:
        if request.taskType == "prepare-training-dataset":
            try:
                dataset_selection = DatasetCompletionSelection.model_validate(request.originalCompletion)
                captured_payload = PrepareTrainingDatasetRequest.model_validate(request.payload)
                workspace = request.metadata.get("workspaceId") if type(request.metadata) is dict else None
                if (type(workspace) is not str or not 1 <= len(workspace) <= 128 or
                        workspace != captured_payload.workspaceId or dataset_selection.runtimeId != RUNTIME_ID or
                        dataset_selection.workerStartedAt != WORKER_STARTED_AT):
                    raise DatasetCompletionError()
                dataset_backend = prepare_training_dataset
                request = StartPythonRuntimeTaskRequest(requestId=request.requestId, taskType=request.taskType,
                    payload=captured_payload.model_dump(mode="json", exclude_none=True), metadata=_safe_task_metadata(request.metadata),
                    timeoutMs=request.timeoutMs, originalCompletion=dataset_selection.model_dump(mode="json"))
            except Exception:
                raise DatasetCompletionError() from None
        elif request.taskType == "train-model":
            try:
                training_selection = TrainingCompletionSelection.model_validate(request.originalCompletion)
                training_payload = TrainModelTaskRequest.model_validate(request.payload)
                workspace = request.metadata.get("workspaceId") if type(request.metadata) is dict else None
                if (request.requestId in {".", ".."} or type(workspace) is not str or not 1 <= len(workspace) <= 128 or
                        training_selection.runtimeId != RUNTIME_ID or training_selection.workerStartedAt != WORKER_STARTED_AT):
                    raise TrainingCompletionError()
                training_backend = train_model
                request = StartPythonRuntimeTaskRequest(requestId=request.requestId, taskType=request.taskType,
                    payload=training_payload.model_dump(mode="json", exclude_none=True), metadata=_safe_task_metadata(request.metadata),
                    timeoutMs=request.timeoutMs, originalCompletion=training_selection.model_dump(mode="json"))
            except Exception:
                raise TrainingCompletionError() from None
        elif request.taskType == "ensure-model-download":
            try:
                download_selection = ModelDownloadCompletionSelection.model_validate(request.originalCompletion)
                if type(request.payload) is not dict or any(key in request.payload for key in ("sourceTransfer", "sourceManifest")):
                    raise ModelDownloadCompletionError()
                download_payload = EnsureModelDownloadRequest.model_validate(request.payload)
                workspace = request.metadata.get("workspaceId") if type(request.metadata) is dict else None
                if (type(workspace) is not str or not 1 <= len(workspace) <= 128 or
                        download_selection.runtimeId != RUNTIME_ID or download_selection.workerStartedAt != WORKER_STARTED_AT):
                    raise ModelDownloadCompletionError()
                download_backend = ensure_generation_model_downloaded
                download_operation = _ensure_model_download_data
                request = StartPythonRuntimeTaskRequest(requestId=request.requestId, taskType=request.taskType,
                    payload=download_payload.model_dump(mode="json", exclude_none=True), metadata=_safe_task_metadata(request.metadata),
                    timeoutMs=request.timeoutMs, originalCompletion=download_selection.model_dump(mode="json"))
            except Exception:
                raise ModelDownloadCompletionError() from None
        elif request.taskType == "validate-model":
            try:
                validation_selection = ValidationCompletionSelection.model_validate(request.originalCompletion)
                payload = ValidateModelTaskRequest.model_validate(request.payload)
                workspace = request.metadata.get("workspaceId") if type(request.metadata) is dict else None
                if (type(workspace) is not str or not 1 <= len(workspace) <= 128 or
                        validation_selection.runtimeId != RUNTIME_ID or validation_selection.workerStartedAt != WORKER_STARTED_AT):
                    raise ValidationCompletionError()
                request = StartPythonRuntimeTaskRequest(requestId=request.requestId, taskType=request.taskType,
                    payload=payload.model_dump(mode="json", exclude_none=True), metadata=_safe_task_metadata(request.metadata),
                    timeoutMs=request.timeoutMs, originalCompletion=validation_selection.model_dump(mode="json"))
            except Exception:
                raise ValidationCompletionError() from None
        elif request.taskType in {"generate-context-artifact", "context-artifact-operation"}:
            try:
                context_selection = ContextCompletionSelection.model_validate(request.originalCompletion)
                payload_type = ContextGenerationTaskRequest if request.taskType == "generate-context-artifact" else ContextArtifactOperationTaskRequest
                captured_payload = payload_type.model_validate(request.payload)
                workspace = request.metadata.get("workspaceId") if type(request.metadata) is dict else None
                operation = "generate" if request.taskType == "generate-context-artifact" else captured_payload.operation
                if (context_selection.taskType != request.taskType or context_selection.operation != operation or
                        workspace != captured_payload.workspaceId or context_selection.runtimeId != RUNTIME_ID or
                        context_selection.workerStartedAt != WORKER_STARTED_AT):
                    raise ContextCompletionError()
                request = StartPythonRuntimeTaskRequest(requestId=request.requestId, taskType=request.taskType,
                    payload=captured_payload.model_dump(mode="json", exclude_none=True), metadata=_safe_task_metadata(request.metadata),
                    timeoutMs=request.timeoutMs, originalCompletion=context_selection.model_dump(mode="json"))
            except Exception:
                raise ContextCompletionError() from None
        else:
            try:
                conversation_selection = ConversationCompletionSelection.model_validate(request.originalCompletion)
                workspace = request.metadata.get("workspaceId") if type(request.metadata) is dict else None
                if (request.taskType != "conversation-text-generation" or type(workspace) is not str or
                        not 1 <= len(workspace) <= 128 or conversation_selection.runtimeId != RUNTIME_ID or
                        conversation_selection.workerStartedAt != WORKER_STARTED_AT):
                    raise ConversationCompletionError()
            except Exception:
                raise ConversationCompletionError() from None
    selection = capture_model_source_selection(request.payload)
    if selection is not None:
        if request.taskType != "ensure-model-download" or not valid_model_source_task_id(request.requestId):
            raise ModelSourceTaskError()
        # Capture the supported immutable selection/metadata before queueing.
        request = StartPythonRuntimeTaskRequest(requestId=request.requestId, taskType=request.taskType,
            payload=selection.model_dump(mode="json", exclude_none=True), metadata=_safe_task_metadata(request.metadata),
            timeoutMs=request.timeoutMs)
    with TASK_REGISTRY_LOCK:
        if any(isinstance(row.get("_originalTrainingOwner"), OriginalTrainingSession) and
               row["_originalTrainingOwner"].blocks_recovery for row in TASK_REGISTRY.values()):
            raise RuntimeError("Original training custody must be settled before another task.")
        if MODEL_UNLOAD_IN_PROGRESS:
            raise RuntimeError("Generation model cleanup is in progress. Retry after completion.")
        if not TASK_REQUEST_ID_PATTERN.fullmatch(request.requestId):
            raise RuntimeError("Runtime task request identifier is invalid.")
        _prune_terminal_tasks_locked()
        existing = TASK_REGISTRY.get(request.requestId)
        if existing and (_task_retains_custody(existing) or isinstance(existing.get("_modelSourceOwner"), ModelSourceTaskOwner) or
                         isinstance(existing.get("_originalConversationOwner"), OriginalConversationTask) or
                         type(existing.get("_originalDatasetOwner")) is OriginalDatasetTask or
                         type(existing.get("_originalContextOwner")) is OriginalContextTask or
                         type(existing.get("_originalValidationOwner")) is OriginalValidationTask or
                         type(existing.get("_originalModelDownloadOwner")) is OriginalModelDownloadTask or
                         type(existing.get("_originalOrdinaryTrainingOwner")) is OriginalTrainingTask):
            if dataset_selection is not None:
                raise DatasetCompletionError()
            if training_selection is not None:
                raise TrainingCompletionError()
            if download_selection is not None:
                raise ModelDownloadCompletionError()
            raise RuntimeError("Runtime task request identifier is already active.")
        active_count = sum(
            1
            for task in TASK_REGISTRY.values()
            if _task_execution_active(task)
        )
        if active_count >= TASK_MAX_ACTIVE:
            raise RuntimeError("Python runtime task queue is at capacity.")
        record = _create_task_record(
            request.requestId,
            request.taskType,
            request.metadata,
        )
        original_id = request.requestId
        incarnation = (RUNTIME_ID, WORKER_STARTED_AT)
        if selection is not None:
            def original_record_current():
                with TASK_REGISTRY_LOCK:
                    return _source_record_current_locked(record, owner)
            owner = ModelSourceTaskOwner(original_id, selection, record_current=original_record_current)
            record["_modelSourceOwner"] = owner
            record["_modelSourceIncarnation"] = incarnation
        if conversation_selection is not None:
            conversation = OriginalConversationTask(original_id, workspace, conversation_selection)
            record["_originalConversationOwner"] = conversation
            record["_originalConversationIncarnation"] = incarnation
        if dataset_selection is not None:
            dataset = OriginalDatasetTask(original_id, workspace, dataset_selection, record)
            record["_originalDatasetOwner"] = dataset
            record["_originalDatasetIncarnation"] = incarnation
        if context_selection is not None:
            context = OriginalContextTask(original_id, workspace, context_selection)
            record["_originalContextOwner"] = context
            record["_originalContextIncarnation"] = incarnation
        if download_selection is not None:
            download = OriginalModelDownloadTask(original_id, workspace, download_selection, record)
            record["_originalModelDownloadOwner"] = download
            record["_originalModelDownloadIncarnation"] = incarnation
        if validation_selection is not None:
            validation = OriginalValidationTask(original_id, workspace, validation_selection)
            record["_originalValidationOwner"] = validation
            record["_originalValidationIncarnation"] = incarnation
        if training_selection is not None:
            ordinary_training = OriginalTrainingTask(original_id, workspace, training_selection, record)
            record["_originalOrdinaryTrainingOwner"] = ordinary_training
            record["_originalOrdinaryTrainingIncarnation"] = incarnation
        TASK_REGISTRY[request.requestId] = record

    def record_is_current_locked():
        if dataset_selection is not None:
            return _dataset_record_current_locked(record, dataset)
        if training_selection is not None:
            return _ordinary_training_record_current_locked(record, ordinary_training)
        if download_selection is not None:
            return _model_download_record_current_locked(record, download)
        if validation_selection is not None:
            return _validation_record_current_locked(record, validation)
        if context_selection is not None:
            return _context_record_current_locked(record, context)
        if selection is not None:
            return _source_record_current_locked(record, owner)
        if conversation_selection is not None:
            return _conversation_record_current_locked(record, conversation)
        return (TASK_REGISTRY.get(original_id) is record and
                incarnation == (RUNTIME_ID, WORKER_STARTED_AT) and
                not isinstance(record.get("_modelSourceOwner"), ModelSourceTaskOwner))

    def publish(**updates):
        if selection is not None:
            return _publish_source_task(record, owner, **updates)
        with TASK_REGISTRY_LOCK:
            if not record_is_current_locked():
                return False
            record.update(updates)
            record["updatedAt"] = _now_iso()
            return True

    def task_wrapper() -> None:
        try:
            if not publish(status="running"):
                return
            if dataset_selection is not None:
                dataset.enter()
                resources = None
                try:
                    with dataset_preparation_resource_scope(dataset_backend) as resources:
                        data = _run_task(request, original_dataset=dataset,
                            original_dataset_record=record, original_dataset_backend=dataset_backend)
                finally:
                    dataset.backend_finished(resources is not None and resources.confirmed is True)
            elif training_selection is not None:
                ordinary_training.enter()
                resources = None
                try:
                    with ordinary_training_resource_scope(training_backend) as resources:
                        data = _run_task(request, original_training=ordinary_training,
                            original_training_record=record, original_training_backend=training_backend)
                finally:
                    ordinary_training.backend_finished(resources is not None and resources.confirmed is True)
            elif download_selection is not None:
                download.enter()
                resources = None
                try:
                    with model_download_resource_scope(download_backend) as resources:
                        download.bind_resources(resources)
                        data = download_operation(download_payload, on_progress=lambda value: publish(progress=value))
                finally:
                    download.backend_finished(resources is not None and resources.confirmed is True)
            elif validation_selection is not None:
                validation.enter()
                resources = None
                try:
                    with validation_resource_scope() as resources:
                        data = _run_task(request)
                finally:
                    validation.backend_finished(resources is not None and resources.confirmed is True)
            elif context_selection is not None:
                context.enter()
                resources = None
                try:
                    with context_resource_scope() as resources:
                        data = _run_task(request, original_context=context, original_context_record=record)
                finally:
                    context.backend_finished(resources is not None and resources.confirmed is True)
            elif conversation_selection is not None:
                conversation.enter()
                data = _run_task(request, original_conversation=conversation)
            else:
                data = owner.execute() if selection is not None else _run_task(request)
            with TASK_REGISTRY_LOCK:
                if not record_is_current_locked():
                    return
                cancellation_requested = record.get("cancellationRequested") is True
            if cancellation_requested:
                publish(
                    status="cancelled",
                    data=None,
                    completedAt=_now_iso(),
                )
            else:
                publish(
                    status="succeeded",
                    data=data,
                    completedAt=_now_iso(),
                )
        except (
            DatasetPreparationCancellationRequested,
            TrainingCancellationRequested,
            ContextGenerationCancellationRequested,
            ContextArtifactOperationCancellationRequested,
        ):
            publish(
                status="cancelled",
                data=None,
                error=None,
                completedAt=_now_iso(),
            )
        except Exception as error:
            with TASK_REGISTRY_LOCK:
                if not record_is_current_locked():
                    return
            error_code = _safe_task_error_code(error)
            error_stage = _safe_task_error_stage(error)
            print(
                json.dumps(
                    {
                        "event": "runtime.task.failed",
                        "taskType": request.taskType,
                        "diagnosticClass": type(error).__name__,
                        "errorCode": error_code,
                        **({"stage": error_stage} if error_stage else {}),
                    },
                    ensure_ascii=False,
                ),
                flush=True,
            )
            publish(
                status="failed",
                error=PythonRuntimeError(
                    code=error_code,
                    errorCode=error_code,
                    stage=error_stage,
                    message=_safe_task_error_message(error),
                    details=_safe_task_error_details(error),
                    retryable=getattr(error, "retryable", False) is True,
                ),
                completedAt=_now_iso(),
            )
        finally:
            with TASK_REGISTRY_LOCK:
                if record_is_current_locked():
                    _prune_terminal_tasks_locked()

    try:
        future = TASK_EXECUTOR.submit(task_wrapper)
        if selection is not None:
            # Bind the returned original job before publishing metadata/ACK.
            # Completion callbacks must run outside the task-registry lock.
            owner.bind_original_future(future)
        elif dataset_selection is not None:
            dataset.bind_original_future(future)
        elif training_selection is not None:
            ordinary_training.bind_original_future(future)
        elif download_selection is not None:
            download.bind_original_future(future)
        elif validation_selection is not None:
            validation.bind_original_future(future)
        elif context_selection is not None:
            context.bind_original_future(future)
        elif conversation_selection is not None:
            conversation.bind_original_future(future)
    except Exception:
        if dataset_selection is not None:
            dataset.issue_unconfirmed()
            raise DatasetCompletionError() from None
        if training_selection is not None:
            ordinary_training.issue_unconfirmed()
            raise TrainingCompletionError() from None
        if download_selection is not None:
            download.issue_unconfirmed()
            raise ModelDownloadCompletionError() from None
        if validation_selection is not None:
            validation.issue_unconfirmed()
            raise ValidationCompletionError() from None
        if context_selection is not None:
            context.issue_unconfirmed()
            raise ContextCompletionError() from None
        if conversation_selection is not None:
            conversation.issue_unconfirmed()
            raise ConversationCompletionError() from None
        if selection is not None:
            owner.issue_unconfirmed()
            raise ModelSourceTaskError() from None
        raise
    if not publish(future=future):
        if selection is not None:
            raise ModelSourceTaskError()
        raise RuntimeError("The original runtime task could not be confirmed.")
    with TASK_REGISTRY_LOCK:
        if not record_is_current_locked():
            if selection is not None:
                raise ModelSourceTaskError()
            raise RuntimeError("The original runtime task could not be confirmed.")
        reply_record = record
    accepted_status = (
        reply_record["status"]
        if reply_record["status"] in {"queued", "running"}
        else "running"
    )
    return StartPythonRuntimeTaskResult(requestId=original_id, taskType=reply_record["taskType"], accepted=True, status=accepted_status, startedAt=reply_record["startedAt"], updatedAt=reply_record["updatedAt"], metadata=reply_record["metadata"])


_ORIGINAL_TRAINING_PRODUCER = None
_ORIGINAL_TRAINING_PROFILE = None
_ORIGINAL_TRAINING_PROTOCOL = "settled-v1"
_ORIGINAL_TRAINING_STAGES = {}


def configure_original_training(producer: NativeTrainingProducer, *, retirement_protocol="settled-v1"):
    """Trusted boot composition only. No request/env flag can supply custody.

    Actual host composition must provide the independently qualified native
    producer/profile. This source mechanism deliberately supplies no producer.
    """
    global _ORIGINAL_TRAINING_PRODUCER, _ORIGINAL_TRAINING_PROFILE, _ORIGINAL_TRAINING_PROTOCOL
    if type(retirement_protocol) is not str or retirement_protocol not in ("settled-v1", _training_exit_ready.PROTOCOL):
        raise TrainingSessionError()
    if not isinstance(producer, NativeTrainingProducer):
        raise TrainingSessionError()
    profile = producer.profile
    if type(profile) is not NativeTrainingProfile:
        raise TrainingSessionError()
    with TASK_REGISTRY_LOCK:
        if _ORIGINAL_TRAINING_PRODUCER is not None or TASK_REGISTRY:
            raise TrainingSessionError()
        _ORIGINAL_TRAINING_PRODUCER, _ORIGINAL_TRAINING_PROFILE = producer, profile
        _ORIGINAL_TRAINING_PROTOCOL = retirement_protocol


def configure_bounded_local_training(producer: BoundedLocalTrainingProducer):
    """Explicit trusted boot selection; neither JSON nor an env flag enables it.

    The local guarantee is cooperative. The original parent still owns process
    limits, worker retirement, task-owned directories, result review and Save.
    """
    global _ORIGINAL_TRAINING_PRODUCER, _ORIGINAL_TRAINING_PROFILE, _ORIGINAL_TRAINING_PROTOCOL
    if type(producer) is not BoundedLocalTrainingProducer or type(producer.profile) is not BoundedLocalTrainingProfile:
        raise TrainingSessionError()
    with TASK_REGISTRY_LOCK:
        if _ORIGINAL_TRAINING_PRODUCER is not None or TASK_REGISTRY:
            raise TrainingSessionError()
        _ORIGINAL_TRAINING_PRODUCER, _ORIGINAL_TRAINING_PROFILE = producer, producer.profile
        _ORIGINAL_TRAINING_PROTOCOL = "settled-v1"


def _capture_original_training_stages(owner, record, submit_original, current, timeout):
    """Closed operations on the same captured executor, never HTTP callbacks."""
    methods = {"prepare": OriginalTrainingSession.prepare, "seal": OriginalTrainingSession.seal,
               "exit-ready": OriginalTrainingSession.finish_exit_ready}
    direct = {"start": OriginalTrainingSession.start, "cancel": OriginalTrainingSession.cancel,
              "settle": OriginalTrainingSession.settle, "output-read": OriginalTrainingSession.read_output,
              "output-ack": OriginalTrainingSession.acknowledge_output,
              "begin": OriginalTrainingSession.begin_exit_ready, "lost": OriginalTrainingSession.mark_exit_ready_lost}
    futures = {}
    def invoke(action, supplied=None):
        if action not in methods:
            raise TrainingSessionError()
        selected = methods[action]
        captured = _capture_training_stage_input(supplied) if action == "seal" else None
        with TASK_REGISTRY_LOCK:
            # No wait or callback while holding the registry's nonreentrant lock.
            if TASK_REGISTRY.get(record["requestId"]) is not record or record.get("_originalTrainingOwner") is not owner or action in futures:
                raise TrainingSessionError()
            futures[action] = None  # Latch before submit, including a lost reply.
        def perform():
            if not current():
                raise TrainingSessionError()
            return selected(owner, captured) if action == "seal" else selected(owner)
        future = submit_original(perform)
        if type(future) is not Future:
            raise TrainingSessionError()
        futures[action] = future  # Retain original pending work across wait timeout.
        return future.result(timeout=timeout)
    return {"owner": owner, "record": record, "invoke": invoke, "futures": futures, "direct": direct}


def _training_identity():
    profile = _ORIGINAL_TRAINING_PROFILE
    if profile is None or _ORIGINAL_TRAINING_PRODUCER is None:
        raise TrainingSessionError()
    return {"runtimeId": RUNTIME_ID, "workerStartedAt": WORKER_STARTED_AT,
            "profileId": profile.profile_id, "profileFingerprint": profile.fingerprint}


async def _training_body(request: Request):
    # Stream bound before JSON parsing; errors never echo private input or paths.
    content = bytearray()
    async for chunk in request.stream():
        if len(content) + len(chunk) > TRAINING_BODY_LIMIT:
            raise TrainingSessionError()
        content.extend(chunk)
    body = json.loads(bytes(content))
    if type(body) is not dict:
        raise TrainingSessionError()
    return body


def _prepare_original_training(body):
    local = type(_ORIGINAL_TRAINING_PROFILE) is BoundedLocalTrainingProfile
    keys = {"identity", "definition", "localModelCopy"} if local else {"identity", "definition"}
    deliver_output = (local and type(body) is dict and type(body.get("outputDelivery")) is str
                      and body["outputDelivery"] == "bounded-local-v1")
    if deliver_output: keys = keys | {"outputDelivery"}
    if type(body) is not dict or set(body) != keys or body["identity"] != _training_identity():
        raise TrainingSessionError()
    definition = capture_definition(body["definition"])
    task_id = definition["requestId"]
    incarnation = (RUNTIME_ID, WORKER_STARTED_AT)
    with TASK_REGISTRY_LOCK:
        # This explicit profile reserves the existing executor exclusively.
        if (MODEL_UNLOAD_IN_PROGRESS or MODEL_DOWNLOAD_OPERATIONS or task_id in TASK_REGISTRY or
                any(_task_retains_custody(row) and not (isinstance(row.get("_originalTrainingOwner"), OriginalTrainingSession)
                    and not row["_originalTrainingOwner"].blocks_recovery) for row in TASK_REGISTRY.values()) or
                sum(isinstance(row.get("_originalTrainingOwner"), OriginalTrainingSession)
                    for row in TASK_REGISTRY.values()) >= TRAINING_SESSION_LIMIT):
            raise TrainingSessionError()
        record = _create_task_record(task_id, "train-model", {"workspaceId": definition["workspaceId"]})
        binding = {**_training_identity(), "requestId": task_id, "workspaceId": definition["workspaceId"],
                   "sessionId": secrets.token_hex(32)}
        def current():
            with TASK_REGISTRY_LOCK:
                return (TASK_REGISTRY.get(task_id) is record and record.get("_originalTrainingOwner") is owner and
                        record.get("_trainingIncarnation") == incarnation == (RUNTIME_ID, WORKER_STARTED_AT))
        def publish(**updates):
            with TASK_REGISTRY_LOCK:
                if not (TASK_REGISTRY.get(task_id) is record and record.get("_originalTrainingOwner") is owner and
                        incarnation == (RUNTIME_ID, WORKER_STARTED_AT)):
                    return False
                record.update(updates); record["updatedAt"] = _now_iso()
                if record["status"] in {"succeeded", "failed", "cancelled"}:
                    record["completedAt"] = _now_iso()
                return True
        # Capture this executor/method/receiver now, not after awaited preparation.
        submit_original = TASK_EXECUTOR.submit
        run_original = OriginalTrainingSession.run
        def submit(session):
            if session is not owner or not current():
                raise TrainingSessionError()
            future = submit_original((lambda: run_original(owner)) if protocol == _training_exit_ready.PROTOCOL else owner.run)
            publish(future=future)
            return future
        protocol = _ORIGINAL_TRAINING_PROTOCOL
        owner = OriginalTrainingSession(definition, _ORIGINAL_TRAINING_PRODUCER, current, publish, submit, _ORIGINAL_TRAINING_PROFILE,
            retirement_protocol=protocol, local_model=body["localModelCopy"] if local else None,
            local_output_delivery=bool(deliver_output))
        record.update(_originalTrainingOwner=owner, _trainingBinding=binding, _trainingIncarnation=incarnation)
        if protocol == _training_exit_ready.PROTOCOL:
            if len(_ORIGINAL_TRAINING_STAGES) >= TRAINING_SESSION_LIMIT:
                raise TrainingSessionError()
            _ORIGINAL_TRAINING_STAGES[task_id] = _capture_original_training_stages(owner, record, submit_original,
                current, _ORIGINAL_TRAINING_PROFILE.maximum_duration_seconds)
        TASK_REGISTRY[task_id] = record  # Reserve original record BEFORE native IO.
    stage = _ORIGINAL_TRAINING_STAGES.get(task_id) if protocol == _training_exit_ready.PROTOCOL else None
    phase = stage["invoke"]("prepare") if stage else owner.prepare()
    if phase == "unconfirmed" and owner.known_not_run and owner.settle():
        phase = "unavailable"
    return {"binding": binding, "phase": "ready" if phase == "prepared" else phase}


def _operate_original_training(task_id, action, body):
    expected_keys = {"binding", "input"} if action == "seal" else {"binding", "sequence"} if action == "output-ack" else {"binding"}
    if type(body) is not dict or set(body) != expected_keys:
        raise TrainingSessionError()
    with TASK_REGISTRY_LOCK:
        record = TASK_REGISTRY.get(task_id)
        if record is None or not isinstance(record.get("_originalTrainingOwner"), OriginalTrainingSession):
            raise TrainingSessionError()
        owner = record["_originalTrainingOwner"]
        if (body["binding"] != record["_trainingBinding"] or
                record["_trainingIncarnation"] != (RUNTIME_ID, WORKER_STARTED_AT)):
            raise TrainingSessionError()
    _training_exit_ready.assert_wire(owner, action)
    stages = _ORIGINAL_TRAINING_STAGES.get(task_id)
    if stages is not None and (stages["owner"] is not owner or stages["record"] is not record):
        raise TrainingSessionError()
    if action == "seal":
        result = {"phase": stages["invoke"]("seal", body["input"]) if stages else owner.seal(body["input"])}
    elif action == "start":
        result = stages["direct"]["start"](owner) if stages else owner.start()
    elif action == "cancel":
        result = {"cancelled": stages["direct"]["cancel"](owner) if stages else owner.cancel()}
    elif action == "settle":
        settled = stages["direct"]["settle"](owner) if stages else owner.settle()
        with owner.lock:
            result = {"settled": settled, "retirement": "settled" if settled else "unconfirmed" if owner.close_attempted else "pending"}
    elif action == "read":
        with TASK_REGISTRY_LOCK:
            # The same pointer must still own the original publication.
            if TASK_REGISTRY.get(task_id) is not record:
                raise TrainingSessionError()
            result = {"record": _build_task_status_result(record).model_dump(mode="json", exclude_none=True)}
    elif action == "output-read":
        result = {"output": stages["direct"]["output-read"](owner) if stages else owner.read_output()}
    elif action == "output-ack":
        result = {"acknowledged": stages["direct"]["output-ack"](owner, body["sequence"]) if stages else owner.acknowledge_output(body["sequence"])}
    elif action == "exit-ready":
        if stages is None or not _training_exit_ready.enabled(owner):
            raise TrainingSessionError()
        readiness = stages["direct"]["begin"](owner)
        if readiness == "queued":
            try: readiness = stages["invoke"]("exit-ready")
            except Exception:
                stages["direct"]["lost"](owner); readiness = "unconfirmed"
        result = {"schema": "original-training-exit-ready-v1", "ready": readiness == "ready", "retirement": readiness}
    else:
        raise TrainingSessionError()
    response = {"binding": record["_trainingBinding"], **result}
    if action in ("output-read", "output-ack"):
        if len(json.dumps(response, allow_nan=False, separators=(",", ":")).encode("utf8")) > TRAINING_BODY_LIMIT:
            raise TrainingSessionError()
    return response


@app.post("/training/original/prepare")
async def prepare_original_training(request: Request):
    try:
        return await run_in_threadpool(_prepare_original_training, await _training_body(request))
    except Exception:
        return JSONResponse(status_code=409, content={"error": "original_training_unavailable"})


@app.post("/training/original/{request_id}/{action}")
async def operate_original_training(request_id: str, action: str, request: Request):
    try:
        return await run_in_threadpool(_operate_original_training, request_id, action, await _training_body(request))
    except Exception:
        return JSONResponse(status_code=409, content={"error": "original_training_unavailable"})


@app.get("/health", response_model=PythonRuntimeHealthCheckResult)
def health() -> PythonRuntimeHealthCheckResult:
    return PythonRuntimeHealthCheckResult(healthy=True, status=PythonRuntimeHealthStatus(runtimeId=RUNTIME_ID, status="ready", version=WORKER_VERSION, pythonVersion=PYTHON_VERSION, workerStartedAt=WORKER_STARTED_AT, lastHeartbeatAt=_now_iso()))


@app.get("/capabilities", response_model=PythonRuntimeCapabilitiesResult)
def capabilities() -> PythonRuntimeCapabilitiesResult:
    from .tasks.bounded_model_loader import offload_runtime_available
    supported = [
        "prepare-training-dataset",
        "review-dataset",
        "generate-context-artifact",
        "context-artifact-operation",
        "ensure-model-download",
        "ensure-model-download.exact-revision-v1",
        "ensure-model-download.source-manifest-v1",
        MODEL_SOURCE_TASK_CAPABILITY,
        MODEL_SOURCE_SESSION_CAPABILITY,
        MODEL_SOURCE_COMPLETION_CAPABILITY,
        MODEL_SOURCE_IDENTITY_CAPABILITY,
        "model-status",
        "unload-model",
        "dataset-preparation.auto-inference-mode",
        "train-model",
        "validate-model",
        "conversation-text-generation",
        CONVERSATION_COMPLETION_CAPABILITY,
        CONTEXT_COMPLETION_CAPABILITY,
        VALIDATION_COMPLETION_CAPABILITY,
        MODEL_DOWNLOAD_COMPLETION_CAPABILITY,
        ORDINARY_TRAINING_COMPLETION_CAPABILITY,
        DATASET_COMPLETION_CAPABILITY,
    ]
    decoder_available = get_constrained_json_decoder_runtime_status().available
    if decoder_available:
        supported.append("dataset-preparation.constrained-json")
    if offload_runtime_available():
        supported.append("dataset-preparation.offload-v1")
    if platform.system() == "Windows":
        # Protocol support only; no engine/process/language probe at startup.
        supported.append(OCR_TASK_CAPABILITY)
    if _ORIGINAL_TRAINING_PRODUCER is not None:
        supported.append(_training_exit_ready.CAPABILITY if _ORIGINAL_TRAINING_PROTOCOL == _training_exit_ready.PROTOCOL
                         else ORIGINAL_TRAINING_CAPABILITY)
    return PythonRuntimeCapabilitiesResult(
        runtimeId=RUNTIME_ID, capabilities=supported,
        totalAcceleratorMemoryBytes=read_local_accelerator_memory_bytes() if decoder_available else None,
    )


@app.post("/tasks/start", response_model=StartPythonRuntimeTaskResult)
def start_task(request: StartPythonRuntimeTaskRequest) -> StartPythonRuntimeTaskResult | JSONResponse:
    try:
        return _start_async_task(request)
    except DatasetCompletionError:
        return _dataset_completion_error(400)
    except TrainingCompletionError:
        return _ordinary_training_completion_error(400)
    except ModelSourceTaskError:
        return _model_source_error(400)
    except ModelDownloadCompletionError:
        return _model_download_completion_error(400)
    except ValidationCompletionError:
        return _validation_error(400)
    except ContextCompletionError:
        return _context_error(400)
    except ConversationCompletionError:
        return _conversation_error(400)


def _conversation_record_current_locked(record, owner):
    return (type(owner) is OriginalConversationTask and TASK_REGISTRY.get(owner.request_id) is record and
            record.get("_originalConversationOwner") is owner and
            record.get("_originalConversationIncarnation") == (RUNTIME_ID, WORKER_STARTED_AT))


@app.post("/tasks/{request_id}/conversation/{operation}")
async def original_conversation_operation(request_id: str, operation: str, request: Request):
    if operation not in {"completion", "read", "cancel"}:
        return _conversation_error(404)
    try:
        incoming = await read_conversation_request(request)
        if (incoming.requestId != request_id or incoming.runtimeId != RUNTIME_ID or
                incoming.workerStartedAt != WORKER_STARTED_AT or operation != "completion" and incoming.release):
            raise ConversationCompletionError()
        with TASK_REGISTRY_LOCK:
            record = TASK_REGISTRY.get(request_id)
            owner = record.get("_originalConversationOwner") if record is not None else None
            if not _conversation_record_current_locked(record, owner) or not owner.matches(incoming):
                raise ConversationCompletionError()
            future = record.get("future")
            if future is not owner.original_future:
                raise ConversationCompletionError()
            if operation == "read":
                return _build_task_status_result(record)
        if operation == "cancel":
            # Only original queued work can be cancelled. A running blocking
            # call cannot be interrupted by a cancellation/status assertion.
            original_future = owner.original_future
            if future is not original_future:
                raise ConversationCompletionError()
            cancelled = Future.cancel(original_future) is True
            with TASK_REGISTRY_LOCK:
                if not _conversation_record_current_locked(record, owner) or record.get("future") is not original_future:
                    raise ConversationCompletionError()
                if cancelled:
                    record.update(status="cancelled", completedAt=_now_iso(), updatedAt=_now_iso())
                return CancelPythonRuntimeTaskResult(requestId=request_id, status=record["status"],
                    cancelled=cancelled, message="Queued generation cancelled." if cancelled else "Generation is still owned.",
                    metadata={"runtimeId": RUNTIME_ID})
        result = await run_in_threadpool(owner.completion, incoming)
        with TASK_REGISTRY_LOCK:
            if (not _conversation_record_current_locked(record, owner) or
                    record.get("future") is not owner.original_future or record.get("future") is not future):
                raise ConversationCompletionError()
            if incoming.release and result["settled"] is True:
                owner.release(incoming)
                result = {**result, "released": True}
            return result
    except ConversationCompletionError:
        return _conversation_error()


def _context_record_current_locked(record, owner, *, require_future=False):
    current = (type(owner) is OriginalContextTask and TASK_REGISTRY.get(owner.request_id) is record and
        record.get("_originalContextOwner") is owner and
        record.get("_originalContextIncarnation") == (RUNTIME_ID, WORKER_STARTED_AT))
    if not current or not require_future:
        return current
    try:
        return record.get("future") is owner.original_future
    except ConversationCompletionError:
        return False


@app.post("/tasks/{request_id}/context/{operation}")
async def original_context_operation(request_id: str, operation: str, request: Request):
    if operation not in {"completion", "read", "cancel"}:
        return _context_error(404)
    try:
        incoming = await read_context_request(request)
        if (incoming.requestId != request_id or incoming.runtimeId != RUNTIME_ID or
                incoming.workerStartedAt != WORKER_STARTED_AT or operation != "completion" and incoming.release):
            raise ContextCompletionError()
        with TASK_REGISTRY_LOCK:
            record = TASK_REGISTRY.get(request_id)
            owner = record.get("_originalContextOwner") if record is not None else None
            if not _context_record_current_locked(record, owner, require_future=True) or not owner.matches(incoming):
                raise ContextCompletionError()
            original_future = owner.original_future
            if operation == "read":
                return _build_task_status_result(record)
        if operation == "cancel":
            cancelled = Future.cancel(original_future) is True
            with TASK_REGISTRY_LOCK:
                if not _context_record_current_locked(record, owner, require_future=True):
                    raise ContextCompletionError()
                if cancelled:
                    record.update(status="cancelled", completedAt=_now_iso(), updatedAt=_now_iso())
                elif record.get("status") in {"queued", "running"}:
                    record.update(cancellationRequested=True, updatedAt=_now_iso())
                return CancelPythonRuntimeTaskResult(requestId=request_id, taskType=record["taskType"], status=record["status"],
                    cancelled=cancelled, message="Queued Context task cancelled." if cancelled else "Context task is still owned.",
                    metadata={"runtimeId": RUNTIME_ID})
        result = await run_in_threadpool(owner.completion, incoming)
        with TASK_REGISTRY_LOCK:
            if not _context_record_current_locked(record, owner, require_future=True):
                raise ContextCompletionError()
            if incoming.release and result["settled"] is True:
                owner.release(incoming)
                result = {**result, "released": True}
            return result
    except ConversationCompletionError:
        return _context_error()


def _dataset_record_current_locked(record, owner, *, require_future=False):
    current = (type(owner) is OriginalDatasetTask and owner.owns_record(record) and TASK_REGISTRY.get(owner.request_id) is record and
        record.get("_originalDatasetOwner") is owner and
        record.get("_originalDatasetIncarnation") == (RUNTIME_ID, WORKER_STARTED_AT))
    if not current or not require_future:
        return current
    try:
        return record.get("future") is owner.original_future
    except ConversationCompletionError:
        return False


@app.post("/tasks/{request_id}/dataset/{operation}")
async def original_dataset_operation(request_id: str, operation: str, request: Request):
    if operation not in {"completion", "read", "cancel"}:
        return _dataset_completion_error(404)
    try:
        incoming = await read_dataset_request(request)
        if (incoming.requestId != request_id or incoming.runtimeId != RUNTIME_ID or
                incoming.workerStartedAt != WORKER_STARTED_AT or operation != "completion" and incoming.release):
            raise DatasetCompletionError()
        with TASK_REGISTRY_LOCK:
            record = TASK_REGISTRY.get(request_id)
            owner = record.get("_originalDatasetOwner") if record is not None else None
            if not _dataset_record_current_locked(record, owner, require_future=True) or not owner.matches(incoming):
                raise DatasetCompletionError()
            original_future = owner.original_future
            if operation == "read":
                return _build_task_status_result(record)
        if operation == "cancel":
            cancelled = Future.cancel(original_future) is True
            with TASK_REGISTRY_LOCK:
                if not _dataset_record_current_locked(record, owner, require_future=True):
                    raise DatasetCompletionError()
                if cancelled:
                    record.update(status="cancelled", completedAt=_now_iso(), updatedAt=_now_iso())
                elif record.get("status") in {"queued", "running"}:
                    record.update(cancellationRequested=True, updatedAt=_now_iso())
                return CancelPythonRuntimeTaskResult(requestId=request_id, taskType=record["taskType"], status=record["status"],
                    cancelled=cancelled, message="Queued Dataset task cancelled." if cancelled else "Dataset task is still owned.",
                    metadata={"runtimeId": RUNTIME_ID})
        result = await run_in_threadpool(owner.completion, incoming)
        with TASK_REGISTRY_LOCK:
            if not _dataset_record_current_locked(record, owner, require_future=True):
                raise DatasetCompletionError()
            if incoming.release and result["settled"] is True:
                owner.release(incoming)
                result = {**result, "released": True}
            return result
    except ConversationCompletionError:
        return _dataset_completion_error()


def _validation_record_current_locked(record, owner, *, require_future=False):
    current = (type(owner) is OriginalValidationTask and TASK_REGISTRY.get(owner.request_id) is record and
        record.get("_originalValidationOwner") is owner and
        record.get("_originalValidationIncarnation") == (RUNTIME_ID, WORKER_STARTED_AT))
    if not current or not require_future:
        return current
    try:
        return record.get("future") is owner.original_future
    except ConversationCompletionError:
        return False


@app.post("/tasks/{request_id}/validation/{operation}")
async def original_validation_operation(request_id: str, operation: str, request: Request):
    if operation not in {"completion", "read", "cancel"}:
        return _validation_error(404)
    try:
        incoming = await read_validation_request(request)
        if (incoming.requestId != request_id or incoming.runtimeId != RUNTIME_ID or
                incoming.workerStartedAt != WORKER_STARTED_AT or operation != "completion" and incoming.release):
            raise ValidationCompletionError()
        with TASK_REGISTRY_LOCK:
            record = TASK_REGISTRY.get(request_id)
            owner = record.get("_originalValidationOwner") if record is not None else None
            if not _validation_record_current_locked(record, owner, require_future=True) or not owner.matches(incoming):
                raise ValidationCompletionError()
            original_future = owner.original_future
            if operation == "read":
                return _build_task_status_result(record)
        if operation == "cancel":
            cancelled = Future.cancel(original_future) is True
            with TASK_REGISTRY_LOCK:
                if not _validation_record_current_locked(record, owner, require_future=True):
                    raise ValidationCompletionError()
                if cancelled:
                    record.update(status="cancelled", completedAt=_now_iso(), updatedAt=_now_iso())
                elif record.get("status") in {"queued", "running"}:
                    record.update(cancellationRequested=True, updatedAt=_now_iso())
                return CancelPythonRuntimeTaskResult(requestId=request_id, taskType=record["taskType"], status=record["status"],
                    cancelled=cancelled, message="Queued Validation task cancelled." if cancelled else "Validation task is still owned.",
                    metadata={"runtimeId": RUNTIME_ID})
        result = await run_in_threadpool(owner.completion, incoming)
        with TASK_REGISTRY_LOCK:
            if not _validation_record_current_locked(record, owner, require_future=True):
                raise ValidationCompletionError()
            if incoming.release and result["settled"] is True:
                owner.release(incoming)
                result = {**result, "released": True}
            return result
    except ConversationCompletionError:
        return _validation_error()


def _model_download_record_current_locked(record, owner, *, require_future=False):
    current = (type(owner) is OriginalModelDownloadTask and owner.owns_record(record) and TASK_REGISTRY.get(owner.request_id) is record and
        record.get("_originalModelDownloadOwner") is owner and
        record.get("_originalModelDownloadIncarnation") == (RUNTIME_ID, WORKER_STARTED_AT))
    if not current or not require_future:
        return current
    try:
        return record.get("future") is owner.original_future
    except ConversationCompletionError:
        return False


def _ordinary_training_record_current_locked(record, owner, *, require_future=False):
    current = (type(owner) is OriginalTrainingTask and owner.owns_record(record) and
        TASK_REGISTRY.get(owner.request_id) is record and record.get("taskType") == "train-model" and
        record.get("_originalOrdinaryTrainingOwner") is owner and
        record.get("_originalOrdinaryTrainingIncarnation") == (RUNTIME_ID, WORKER_STARTED_AT))
    if not current or not require_future:
        return current
    try:
        return record.get("future") is owner.original_future
    except ConversationCompletionError:
        return False


@app.post("/tasks/{request_id}/training/{operation}")
async def original_ordinary_training_operation(request_id: str, operation: str, request: Request):
    if operation not in {"completion", "read", "cancel"}:
        return _ordinary_training_completion_error(404)
    try:
        incoming = await read_ordinary_training_request(request)
        if (incoming.requestId != request_id or incoming.runtimeId != RUNTIME_ID or
                incoming.workerStartedAt != WORKER_STARTED_AT or operation != "completion" and incoming.release):
            raise TrainingCompletionError()
        with TASK_REGISTRY_LOCK:
            record = TASK_REGISTRY.get(request_id)
            owner = record.get("_originalOrdinaryTrainingOwner") if record is not None else None
            if not _ordinary_training_record_current_locked(record, owner, require_future=True) or not owner.matches(incoming):
                raise TrainingCompletionError()
            original_future = owner.original_future
            if operation == "read":
                return _build_task_status_result(record)
        if operation == "cancel":
            cancelled = Future.cancel(original_future) is True
            with TASK_REGISTRY_LOCK:
                if not _ordinary_training_record_current_locked(record, owner, require_future=True):
                    raise TrainingCompletionError()
                if cancelled:
                    record.update(status="cancelled", completedAt=_now_iso(), updatedAt=_now_iso())
                elif record.get("status") in {"queued", "running"}:
                    record.update(cancellationRequested=True, updatedAt=_now_iso())
                return CancelPythonRuntimeTaskResult(requestId=request_id, taskType=record["taskType"], status=record["status"],
                    cancelled=cancelled, message="Queued training task cancelled." if cancelled else "Training task is still owned.",
                    metadata={"runtimeId": RUNTIME_ID})
        result = await run_in_threadpool(owner.completion, incoming)
        with TASK_REGISTRY_LOCK:
            if not _ordinary_training_record_current_locked(record, owner, require_future=True):
                raise TrainingCompletionError()
            if incoming.release and result["settled"] is True:
                owner.release(incoming)
                result = {**result, "released": True}
            return result
    except ConversationCompletionError:
        return _ordinary_training_completion_error()


@app.post("/tasks/{request_id}/download/{operation}")
async def original_model_download_operation(request_id: str, operation: str, request: Request):
    if operation not in {"completion", "read", "cancel"}:
        return _model_download_completion_error(404)
    try:
        incoming = await read_model_download_request(request)
        if (incoming.requestId != request_id or incoming.runtimeId != RUNTIME_ID or
                incoming.workerStartedAt != WORKER_STARTED_AT or operation != "completion" and incoming.release):
            raise ModelDownloadCompletionError()
        with TASK_REGISTRY_LOCK:
            record = TASK_REGISTRY.get(request_id)
            owner = record.get("_originalModelDownloadOwner") if record is not None else None
            if not _model_download_record_current_locked(record, owner, require_future=True) or not owner.matches(incoming):
                raise ModelDownloadCompletionError()
            original_future = owner.original_future
            if operation == "read":
                return _build_task_status_result(record)
        if operation == "cancel":
            cancelled = Future.cancel(original_future) is True
            with TASK_REGISTRY_LOCK:
                if not _model_download_record_current_locked(record, owner, require_future=True):
                    raise ModelDownloadCompletionError()
                if cancelled:
                    record.update(status="cancelled", completedAt=_now_iso(), updatedAt=_now_iso())
                elif record.get("status") in {"queued", "running"}:
                    record.update(cancellationRequested=True, updatedAt=_now_iso())
                return CancelPythonRuntimeTaskResult(requestId=request_id, taskType=record["taskType"], status=record["status"],
                    cancelled=cancelled, message="Queued Model download task cancelled." if cancelled else "Model download task is still owned.",
                    metadata={"runtimeId": RUNTIME_ID})
        result = await run_in_threadpool(owner.completion, incoming)
        with TASK_REGISTRY_LOCK:
            if not _model_download_record_current_locked(record, owner, require_future=True):
                raise ModelDownloadCompletionError()
            if incoming.release and result["settled"] is True:
                owner.release(incoming)
                result = {**result, "released": True}
            return result
    except ConversationCompletionError:
        return _model_download_completion_error()


def _model_source_task_owner(request_id):
    if not valid_model_source_task_id(request_id):
        return None
    with TASK_REGISTRY_LOCK:
        record = TASK_REGISTRY.get(request_id)
        owner = record.get("_modelSourceOwner") if record is not None else None
    return owner if isinstance(owner, ModelSourceTaskOwner) else None


@app.post("/models/source-identity")
async def read_model_source_identity(request: Request):
    def denied(status):
        return JSONResponse(status_code=status, content={"error": {"code": "model_source_identity_unconfirmed",
            "message": "The model receiver identity could not be confirmed.", "retryable": False}})
    try:
        incoming = await read_identity_request(request)
    except ModelSourceIdentityError:
        return denied(400)
    runtime_id, started_at = RUNTIME_ID, WORKER_STARTED_AT
    if incoming.runtimeId != runtime_id or incoming.workerStartedAt != started_at:
        return denied(409)
    try:
        scope = None
        if incoming.phase == "snapshot":
            owner = _model_source_task_owner(incoming.taskId)
            if owner is None:
                return denied(404)
            scope = owner.identity_probe_scope()
        from starlette.concurrency import run_in_threadpool
        return await run_in_threadpool(inspect_model_source_identity, incoming,
            runtime_id=runtime_id, worker_started_at=started_at,
            is_current=lambda: RUNTIME_ID == runtime_id and WORKER_STARTED_AT == started_at,
            scope=scope)
    except (ModelSourceIdentityError, ModelSourceTaskError):
        return denied(409)


@app.get("/tasks/{request_id}/model-source")
def read_model_source_status(request_id: str):
    owner = _model_source_task_owner(request_id)
    if owner is None:
        return _model_source_error(404)
    try:
        return owner.status()
    except ModelSourceTaskError:
        return _model_source_error(409)


@app.post("/tasks/{request_id}/model-source/acknowledgement")
async def acknowledge_model_source(request_id: str, request: Request):
    owner = _model_source_task_owner(request_id)
    if owner is None:
        return _model_source_error(404)
    try:
        incoming = await read_model_source_acknowledgement(request)
    except ModelSourceTaskError:
        return _model_source_error(400)
    try:
        # Registry locks are released before hashes, links or context cleanup.
        from starlette.concurrency import run_in_threadpool
        return await run_in_threadpool(owner.acknowledge, incoming)
    except ModelSourceTaskError:
        return _model_source_error(409)


@app.post("/tasks/{request_id}/model-source/completion")
async def read_model_source_completion(request_id: str, request: Request):
    try:
        incoming = await read_source_completion(request)
    except ModelSourceTaskError:
        return _model_source_error(400)
    runtime_id, started_at = RUNTIME_ID, WORKER_STARTED_AT
    if (incoming.binding.taskId != request_id or incoming.runtimeId != runtime_id or
            incoming.workerStartedAt != started_at):
        return _model_source_error(409)
    with TASK_REGISTRY_LOCK:
        record = TASK_REGISTRY.get(request_id)
        owner = record.get("_modelSourceOwner") if record is not None else None
    if not isinstance(owner, ModelSourceTaskOwner):
        return _model_source_error(404)
    try:
        from starlette.concurrency import run_in_threadpool
        result = await run_in_threadpool(owner.completion, incoming)
        if incoming.release and result["settled"] is True:
            # Physical proof was read outside the registry lock. Retire only
            # the completion hold of this exact original row and incarnation.
            with TASK_REGISTRY_LOCK:
                if not _source_record_current_locked(record, owner):
                    return _model_source_error(409)
                owner._release_completion(incoming)
            result = await run_in_threadpool(owner.completion, incoming)
        with TASK_REGISTRY_LOCK:
            if (not _source_record_current_locked(record, owner) or
                    RUNTIME_ID != runtime_id or WORKER_STARTED_AT != started_at):
                return _model_source_error(409)
            return result
    except ModelSourceTaskError:
        return _model_source_error(409)


def _cancel_bound_model_source(record, owner, binding):
    if not owner.matches_binding(binding):
        raise ModelSourceTaskError()
    with TASK_REGISTRY_LOCK:
        if not _source_record_current_locked(record, owner):
            raise ModelSourceTaskError()
        future, status = record.get("future"), record.get("status")
    cancelled = False
    # Future callbacks may acquire the registry lock. Cancel only the captured
    # original Future, outside that lock, then publish by exact row/owner CAS.
    if status == "queued" and isinstance(future, Future) and future.cancel():
        owner.cancel_before_start()
        if not _publish_source_task(record, owner, status="cancelled", completedAt=_now_iso()):
            raise ModelSourceTaskError()
        cancelled = True
    elif status == "cancelled":
        cancelled = True
    return {"cancelled": cancelled, "source": owner.status()}


@app.post("/tasks/{request_id}/model-source/cancel")
async def cancel_bound_model_source(request_id: str, request: Request):
    try:
        binding = await read_source_binding(request)
    except ModelSourceTaskError:
        return _model_source_error(400)
    if binding["taskId"] != request_id:
        return _model_source_error(409)
    with TASK_REGISTRY_LOCK:
        record = TASK_REGISTRY.get(request_id)
        owner = record.get("_modelSourceOwner") if record is not None else None
    if not isinstance(owner, ModelSourceTaskOwner):
        return _model_source_error(404)
    try:
        from starlette.concurrency import run_in_threadpool
        return await run_in_threadpool(_cancel_bound_model_source, record, owner, binding)
    except ModelSourceTaskError:
        return _model_source_error(409)


@app.get("/tasks/{request_id}", response_model=PythonRuntimeTaskStatusResult)
def read_task_status(request_id: str) -> PythonRuntimeTaskStatusResult:
    with TASK_REGISTRY_LOCK:
        record = TASK_REGISTRY.get(request_id)
    if not record:
        return PythonRuntimeTaskStatusResult(requestId=request_id, status="unknown", metadata={"runtimeId": RUNTIME_ID})
    if isinstance(record.get("_originalTrainingOwner"), OriginalTrainingSession):
        raise HTTPException(status_code=409, detail="original-training-session-required")
    if ((type(record.get("_originalDatasetOwner")) is OriginalDatasetTask or
             type(record.get("_originalContextOwner")) is OriginalContextTask or
             type(record.get("_originalValidationOwner")) is OriginalValidationTask or
             type(record.get("_originalModelDownloadOwner")) is OriginalModelDownloadTask or
             type(record.get("_originalOrdinaryTrainingOwner")) is OriginalTrainingTask) or
            type(record.get("_originalConversationOwner")) is OriginalConversationTask):
        raise HTTPException(status_code=409, detail="original-task-bound-read-required")
    return _build_task_status_result(record)


@app.post("/tasks/{request_id}/cancel", response_model=CancelPythonRuntimeTaskResult)
def cancel_task(request_id: str) -> CancelPythonRuntimeTaskResult:
    with TASK_REGISTRY_LOCK:
        record = TASK_REGISTRY.get(request_id)
    if not record:
        return CancelPythonRuntimeTaskResult(requestId=request_id, status="unknown", cancelled=False, message="Task not found.", metadata={"runtimeId": RUNTIME_ID})
    if isinstance(record.get("_originalTrainingOwner"), OriginalTrainingSession):
        raise HTTPException(status_code=409, detail="original-training-session-required")
    if isinstance(record.get("_modelSourceOwner"), ModelSourceTaskOwner):
        # An old generic request may arrive after this ID belongs to a source.
        # Only the exact bound source route can touch its queued Future.
        raise HTTPException(status_code=409, detail="model-source-bound-cancellation-required")
    if isinstance(record.get("_originalConversationOwner"), OriginalConversationTask):
        raise HTTPException(status_code=409, detail="original-conversation-bound-cancellation-required")
    if type(record.get("_originalDatasetOwner")) is OriginalDatasetTask:
        raise HTTPException(status_code=409, detail="original-dataset-bound-cancellation-required")
    if type(record.get("_originalContextOwner")) is OriginalContextTask:
        raise HTTPException(status_code=409, detail="original-context-bound-cancellation-required")
    if type(record.get("_originalValidationOwner")) is OriginalValidationTask:
        raise HTTPException(status_code=409, detail="original-validation-bound-cancellation-required")
    if type(record.get("_originalModelDownloadOwner")) is OriginalModelDownloadTask:
        raise HTTPException(status_code=409, detail="original-model-download-bound-cancellation-required")
    if type(record.get("_originalOrdinaryTrainingOwner")) is OriginalTrainingTask:
        raise HTTPException(status_code=409, detail="original-training-bound-cancellation-required")
    future = record.get("future")
    if record["status"] == "queued" and isinstance(future, Future) and future.cancel():
        owner = record.get("_modelSourceOwner")
        if isinstance(owner, ModelSourceTaskOwner):
            owner.cancel_before_start()
            if not _publish_source_task(record, owner, status="cancelled", completedAt=_now_iso()):
                return CancelPythonRuntimeTaskResult(requestId=request_id, status="unknown", cancelled=False,
                    message="Task is no longer available.", metadata={"runtimeId": RUNTIME_ID})
        else:
            _update_task(request_id, status="cancelled", completedAt=_now_iso())
        return CancelPythonRuntimeTaskResult(requestId=request_id, taskType=record.get("taskType"), status="cancelled", cancelled=True, message="Cancelled queued task.", metadata=record.get("metadata"))
    if record["status"] == "cancelled":
        return CancelPythonRuntimeTaskResult(requestId=request_id, taskType=record.get("taskType"), status="cancelled", cancelled=True, message="Task is already cancelled.", metadata=record.get("metadata"))
    if record["status"] == "running":
        if record.get("taskType") in {
            "train-model",
            "generate-context-artifact",
            "context-artifact-operation",
            "prepare-training-dataset",
        }:
            with TASK_REGISTRY_LOCK:
                current = TASK_REGISTRY.get(request_id)
                if current is not record:
                    return CancelPythonRuntimeTaskResult(requestId=request_id, status="unknown", cancelled=False,
                        message="Task is no longer available.", metadata={"runtimeId": RUNTIME_ID})
                if current is not None:
                    current["cancellationRequested"] = True
                    current["progress"] = {
                        "stage": "cancelling",
                        "message": (
                            "Stopping dataset preparation after the current bounded operation."
                            if record.get("taskType") == "prepare-training-dataset"
                            else
                            "Stopping context generation after the current chunk."
                            if record.get("taskType") == "generate-context-artifact"
                            else "Stopping context retrieval."
                            if record.get("taskType") == "context-artifact-operation"
                            else "Stopping model training after the current batch."
                        ),
                    }
                    current["updatedAt"] = _now_iso()
            message = (
                "Dataset preparation cancellation requested."
                if record.get("taskType") == "prepare-training-dataset"
                else
                "Context generation cancellation requested."
                if record.get("taskType") == "generate-context-artifact"
                else "Context retrieval cancellation requested."
                if record.get("taskType") == "context-artifact-operation"
                else "Model training cancellation requested."
            )
            return CancelPythonRuntimeTaskResult(requestId=request_id, taskType=record.get("taskType"), status="running", cancelled=False, message=message, metadata=record.get("metadata"))
        return CancelPythonRuntimeTaskResult(requestId=request_id, taskType=record.get("taskType"), status="running", cancelled=False, message="Task is already running and cannot be force-cancelled.", metadata=record.get("metadata"))
    return CancelPythonRuntimeTaskResult(requestId=request_id, taskType=record.get("taskType"), status=record["status"], cancelled=False, message="Task is no longer cancellable.", metadata=record.get("metadata"))


@app.post("/models/ensure-downloaded", response_model=EnsureModelDownloadResult, response_model_exclude_unset=True)
def ensure_model_download(request: EnsureModelDownloadRequest) -> EnsureModelDownloadResult | JSONResponse:
    global MODEL_DOWNLOAD_OPERATIONS
    with TASK_REGISTRY_LOCK:
        if any(isinstance(row.get("_originalTrainingOwner"), OriginalTrainingSession) and
               row["_originalTrainingOwner"].blocks_recovery for row in TASK_REGISTRY.values()):
            return JSONResponse(status_code=409, content={"error": "original_training_custody_pending"})
        MODEL_DOWNLOAD_OPERATIONS += 1
    try:
        return _ensure_model_download_reserved(request)
    finally:
        with TASK_REGISTRY_LOCK:
            MODEL_DOWNLOAD_OPERATIONS -= 1


def _ensure_model_download_reserved(request: EnsureModelDownloadRequest) -> EnsureModelDownloadResult | JSONResponse:
    if request.sourceTransfer is not None:
        return _model_source_error(409)
    started_at = time.monotonic()
    print(
        json.dumps(
            {
                "event": "runtime.model_download.started",
                "provider": request.provider,
            },
            ensure_ascii=False,
        ),
        flush=True,
    )
    try:
        result = _ensure_model_download_data(request)
    except Exception as error:
        print(
            json.dumps(
                {
                    "event": "runtime.model_download.failed",
                    "provider": request.provider,
                    "elapsedMs": round((time.monotonic() - started_at) * 1000),
                    "diagnosticClass": type(error).__name__,
                },
                ensure_ascii=False,
            ),
            flush=True,
        )
        safe_error_code = _safe_task_error_code(error)
        return JSONResponse(
            status_code=502,
            content={
                "error": PythonRuntimeError(
                    code="model_download_failed",
                    errorCode=(
                        safe_error_code
                        if safe_error_code != "task_failed"
                        else "generation_model_not_available"
                    ),
                    stage=_safe_task_error_stage(error) or "generation",
                    message=(
                        _safe_task_error_message(error)
                        if safe_error_code != "task_failed"
                        else "Model download failed. Review host diagnostics and retry."
                    ),
                    details={"provider": request.provider},
                    retryable=getattr(error, "retryable", True) is True,
                ).model_dump(mode="json")
            },
        )
    print(
        json.dumps(
            {
                "event": "runtime.model_download.succeeded",
                "provider": request.provider,
                "downloaded": result.get("downloaded") is True,
                "fromCache": result.get("fromCache") is True,
                "hasModelHandle": bool(result.get("modelHandle")),
                "elapsedMs": round((time.monotonic() - started_at) * 1000),
            },
            ensure_ascii=False,
        ),
        flush=True,
    )
    return EnsureModelDownloadResult.model_validate(result)


@app.get("/models/status", response_model=ModelStatusResult)
def model_status() -> ModelStatusResult:
    return ModelStatusResult(loadedModels=[LoadedModelDescriptor.model_validate(model) for model in describe_loaded_generation_models()], activeTaskCount=_active_task_count())


@app.post("/models/unload", response_model=UnloadModelsResult)
def unload_models() -> UnloadModelsResult | JSONResponse:
    global MODEL_UNLOAD_IN_PROGRESS
    from .tasks.local_model_offload import OffloadAdmissionError
    with TASK_REGISTRY_LOCK:
        active_task_count = sum(_task_execution_active(task) for task in TASK_REGISTRY.values())
        if active_task_count > 0 or MODEL_UNLOAD_IN_PROGRESS:
            return JSONResponse(status_code=409, content={"error": PythonRuntimeError(code="model_unload_blocked", message="Cannot unload generation model while a runtime task or cleanup is active.", details={"activeTaskCount": active_task_count}, retryable=True).model_dump(mode="json")})
        MODEL_UNLOAD_IN_PROGRESS = True
    try:
        unloaded = unload_generation_models()
        return UnloadModelsResult(unloadedModels=[LoadedModelDescriptor.model_validate(model) for model in unloaded], activeTaskCount=0)
    except OffloadAdmissionError:
        return JSONResponse(status_code=409, content={"error": PythonRuntimeError(code="model_cleanup_pending", message="Model cleanup could not be confirmed. Ownership is retained; retry unloading after completion.", retryable=True).model_dump(mode="json")})
    finally:
        with TASK_REGISTRY_LOCK:
            MODEL_UNLOAD_IN_PROGRESS = False
