from __future__ import annotations

from collections.abc import Mapping
from contextlib import contextmanager
from dataclasses import dataclass
import gc
import hashlib
import importlib.metadata as importlib_metadata
import importlib.util
import inspect
import json
import math
import os
from os import environ
from pathlib import Path
import re
import shutil
import stat
from threading import Event, Lock, Thread
import time
from typing import Any, Callable

from ..models import ExampleGenerationConfig, LocalModelConfig
from .constrained_json_decoder import (
    ConstrainedJsonDecoder,
    ConstrainedJsonDecoderError,
)
from .bounded_model_loader import (
    load_bounded_local_model,
    release_offload_lease,
    retry_retained_offload_cleanup,
    validate_generation_limits,
    validate_offload_config,
)
from .local_model_offload import ORDINARY_OFFLOAD, OffloadAdmissionError
from .offload_recovery import require_fresh_guarded_context, require_guarded_context
from .dataset_generation_source import observe_dataset_generation_source

DEFAULT_MAX_NEW_TOKENS = 256
DEFAULT_HUGGINGFACE_DOWNLOAD_TIMEOUT_SECONDS = "60"
DEFAULT_HUGGINGFACE_ETAG_TIMEOUT_SECONDS = "30"
DEFAULT_HUGGINGFACE_DOWNLOAD_ATTEMPTS = 3
DEFAULT_HUGGINGFACE_DOWNLOAD_RETRY_DELAY_SECONDS = 1.0
DEFAULT_HUGGINGFACE_CACHE_PROGRESS_INTERVAL_SECONDS = 5.0
MIN_STRUCTURED_DOWNLOAD_PROGRESS_INTERVAL_SECONDS = 0.5
DEFAULT_HUGGINGFACE_CHECKPOINT_MIN_BYTES = 100 * 1024 * 1024
DEFAULT_HUGGINGFACE_MAX_MODEL_BYTES = 20 * 1024 * 1024 * 1024
DEFAULT_HUGGINGFACE_MAX_CACHE_FILES = 100_000
MAX_TRANSFORMERS_WEIGHT_INDEX_BYTES = 16 * 1024 * 1024
GIBIBYTE = 1024 * 1024 * 1024
MEMORY_OVERFLOW_POLICY_BYTES = {
    "none": 0,
    "limited": GIBIBYTE,
    "extended": 4 * GIBIBYTE,
}
HUGGINGFACE_MODEL_ID_PATTERN = re.compile(
    r"^[A-Za-z0-9][A-Za-z0-9._-]{0,95}/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$"
)
HUGGINGFACE_SNAPSHOT_REVISION_PATTERN = re.compile(
    r"^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$"
)
MAX_ADAPTER_CONFIG_BYTES = 1024 * 1024


def configure_huggingface_download_environment() -> None:
    environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
    environ.setdefault("HF_HUB_DOWNLOAD_TIMEOUT", DEFAULT_HUGGINGFACE_DOWNLOAD_TIMEOUT_SECONDS)
    environ.setdefault("HF_HUB_ETAG_TIMEOUT", DEFAULT_HUGGINGFACE_ETAG_TIMEOUT_SECONDS)
    environ.setdefault("HF_HUB_DISABLE_XET", "1")

    hf_home = environ.get("HF_HOME")
    if hf_home and not environ.get("HF_XET_CACHE"):
        environ["HF_XET_CACHE"] = str(Path(hf_home) / "xet")


@dataclass
class GenerationModelAvailability:
    provider: str
    model_id: str
    downloaded: bool
    from_cache: bool
    local_path: str | None = None
    cache_handle: str | None = None
    revision: str | None = None
    verified_manifest_digest: str | None = None


class GenerationRuntimeDependencyError(RuntimeError):
    """Raised when managed components required to run a model are unavailable."""


class GenerationModelDownloadIncompleteError(RuntimeError):
    """Raised when a local model snapshot exists but is not complete."""


class GenerationModelDownloadError(RuntimeError):
    """Raised when a resumable model download cannot finish."""

    error_code = "model_download_interrupted"
    stage = "generation"
    retryable = True


class GenerationModelDownloadInvalidError(RuntimeError):
    """Raised when downloaded files do not form a complete model snapshot."""

    error_code = "model_download_invalid_snapshot"
    stage = "generation"
    retryable = True


class GenerationModelDownloadRevisionError(RuntimeError):
    """A requested exact source was not confirmed; retained bytes stay intact."""

    error_code = "model_download_revision_mismatch"
    stage = "generation"
    retryable = False


class GenerationModelLoadError(RuntimeError):
    """Raised when a validated local model snapshot cannot be loaded."""


class GenerationInsufficientResourcesError(RuntimeError):
    """Admission denial with optional numeric facts, never private model details."""

    def __init__(self, message: str, *, memory_shortfall: dict | None = None):
        super().__init__(message)
        self.memory_shortfall = memory_shortfall



@dataclass(frozen=True)
class HuggingFaceSnapshotDownloadProfile:
    name: str
    allow_patterns: tuple[str, ...] | None
    ignore_patterns: tuple[str, ...]


GENERIC_TRANSFORMERS_SNAPSHOT_PROFILE = HuggingFaceSnapshotDownloadProfile(
    name="transformers",
    allow_patterns=None,
    ignore_patterns=(
        "*.h5",
        "*.msgpack",
        "*.onnx",
        "*.ot",
        "*.tflite",
        "flax_model.*",
        "model.onnx*",
        "openvino_model.*",
        "tf_model.*",
    ),
)

CHECKPOINT_SNAPSHOT_PROFILE = HuggingFaceSnapshotDownloadProfile(
    name="checkpoint",
    allow_patterns=("*.ckpt", "*.safetensors"),
    ignore_patterns=("*/*", "*lora*", "*LoRA*", "*adapter*", "*Adapter*"),
)


def _snapshot_file_stats(path: str | Path | None) -> dict[str, int]:
    if not path:
        return {"fileCount": 0, "totalBytes": 0}

    snapshot_path = Path(path)
    if not snapshot_path.exists():
        return {"fileCount": 0, "totalBytes": 0}

    file_count = 0
    total_bytes = 0
    for child in snapshot_path.rglob("*"):
        if not child.is_file():
            continue
        file_count += 1
        if file_count > DEFAULT_HUGGINGFACE_MAX_CACHE_FILES:
            raise RuntimeError("Hugging Face snapshot exceeded the configured file-count limit.")
        try:
            total_bytes += child.stat().st_size
            if total_bytes > _parse_huggingface_max_model_bytes():
                raise RuntimeError("Hugging Face snapshot exceeded the configured byte limit.")
        except OSError:
            continue
    return {"fileCount": file_count, "totalBytes": total_bytes}


def _resolve_package_version(package_names: tuple[str, ...]) -> str | None:
    for package_name in package_names:
        try:
            return importlib_metadata.version(package_name)
        except importlib_metadata.PackageNotFoundError:
            continue
    return None


def _is_module_available(module_name: str) -> bool:
    return importlib.util.find_spec(module_name) is not None


def _resolve_huggingface_cache_root() -> Path | None:
    configured_cache = environ.get("HF_HUB_CACHE") or environ.get("TRANSFORMERS_CACHE")
    if configured_cache:
        configured_path = Path(configured_cache).expanduser()
        return configured_path.resolve(strict=False) if configured_path.is_absolute() else None

    hf_home = environ.get("HF_HOME")
    if hf_home:
        home_path = Path(hf_home).expanduser()
        return (home_path / "hub").resolve(strict=False) if home_path.is_absolute() else None

    try:
        from huggingface_hub import constants

        cache_path = Path(constants.HF_HUB_CACHE).expanduser()
        return cache_path.resolve(strict=False) if cache_path.is_absolute() else None
    except Exception:
        return None


def _resolve_huggingface_repo_cache_directory(model_id: str) -> Path | None:
    _assert_huggingface_model_id(model_id)
    cache_root = _resolve_huggingface_cache_root()
    if cache_root is None:
        return None
    candidate = (cache_root / f"models--{model_id.replace('/', '--')}").resolve(strict=False)
    try:
        candidate.relative_to(cache_root)
    except ValueError as error:
        raise RuntimeError("Hugging Face cache path is outside the host-owned cache root.") from error
    return candidate


def _resolve_huggingface_xet_cache_root() -> Path | None:
    configured_cache = environ.get("HF_XET_CACHE")
    if configured_cache:
        return Path(configured_cache)

    hf_home = environ.get("HF_HOME")
    if hf_home:
        return Path(hf_home) / "xet"

    return None


def _resolve_huggingface_environment_diagnostics() -> dict[str, Any]:
    hf_xet_available = _is_module_available("hf_xet")
    diagnostics: dict[str, Any] = {
        "hfHomeConfigured": bool(environ.get("HF_HOME")),
        "hfHubCacheConfigured": _resolve_huggingface_cache_root() is not None,
        "hfXetCacheConfigured": bool(environ.get("HF_XET_CACHE")),
        "transformersCacheConfigured": bool(environ.get("TRANSFORMERS_CACHE")),
        "hfHubDisableXet": environ.get("HF_HUB_DISABLE_XET"),
        "hfHubDownloadTimeoutSeconds": environ.get("HF_HUB_DOWNLOAD_TIMEOUT"),
        "hfHubEtagTimeoutSeconds": environ.get("HF_HUB_ETAG_TIMEOUT"),
        "huggingfaceHubVersion": _resolve_package_version(("huggingface_hub", "huggingface-hub")),
        "hfXetAvailable": hf_xet_available,
        "hfXetVersion": _resolve_package_version(("hf_xet", "hf-xet")) if hf_xet_available else None,
    }
    return {key: value for key, value in diagnostics.items() if value is not None}


def _error_chain_summary(error: BaseException, max_depth: int = 4, max_message_length: int = 500) -> list[dict[str, str]]:
    del max_message_length
    entries: list[dict[str, str]] = []
    seen: set[int] = set()
    current: BaseException | None = error
    while current is not None and len(entries) < max_depth and id(current) not in seen:
        seen.add(id(current))
        entries.append({"errorType": type(current).__name__})
        current = current.__cause__ or current.__context__
    return entries


def _format_error_summary(error: BaseException) -> str:
    chain = _error_chain_summary(error, max_depth=1, max_message_length=300)
    if not chain:
        return type(error).__name__
    entry = chain[0]
    return entry["errorType"]


def _safe_download_diagnostic_data(data: Mapping[str, Any]) -> dict[str, Any]:
    allowed_keys = {
        "profile", "stage", "errorType", "elapsedMs", "fileCount", "totalBytes",
        "cachedFileCount", "cachedTotalBytes", "observedFileCount", "observedTotalBytes",
        "observedHubFileCount", "observedHubTotalBytes", "observedXetFileCount",
        "observedXetTotalBytes", "downloadedBytes", "downloadPercent", "progressUnit",
        "completedFileCount", "totalFileCount", "downloadBackend", "downloadedMissingFiles",
        "cacheDirectoryObserved", "xetCacheDirectoryObserved", "allowPatterns", "ignorePatterns",
        "hfHomeConfigured", "hfHubCacheConfigured", "hfXetCacheConfigured",
        "transformersCacheConfigured", "hfHubDisableXet", "hfHubDownloadTimeoutSeconds",
        "hfHubEtagTimeoutSeconds", "huggingfaceHubVersion", "hfXetAvailable", "hfXetVersion",
        "attemptNumber", "maximumAttempts", "cachePreserved",
    }
    return {key: value for key, value in data.items() if key in allowed_keys}


def _emit_model_download_event(event: str, model_id: str, **data: Any) -> None:
    del model_id
    print(
        json.dumps(
            {
                "event": event,
                "provider": "transformers",
                **_safe_download_diagnostic_data(data),
            },
            ensure_ascii=False,
        ),
        flush=True,
    )


def _parse_cache_progress_interval_seconds() -> float:
    configured = environ.get("AI_SYSTEM_BUILDER_HF_DOWNLOAD_PROGRESS_INTERVAL_SECONDS")
    if not configured:
        return DEFAULT_HUGGINGFACE_CACHE_PROGRESS_INTERVAL_SECONDS
    try:
        parsed = float(configured)
    except ValueError:
        return DEFAULT_HUGGINGFACE_CACHE_PROGRESS_INTERVAL_SECONDS
    return parsed if parsed > 0 else DEFAULT_HUGGINGFACE_CACHE_PROGRESS_INTERVAL_SECONDS


def _start_snapshot_cache_progress_monitor(
    model_id: str,
    profile_name: str,
    on_progress: Callable[[dict[str, Any]], None] | None,
) -> Callable[[], None]:
    cache_directory = _resolve_huggingface_repo_cache_directory(model_id)
    if cache_directory is None:
        return lambda: None

    stop_event = Event()
    started_at = time.monotonic()
    interval_seconds = _parse_cache_progress_interval_seconds()
    last_signature: tuple[int, int] | None = None

    def emit_if_changed(force: bool = False) -> None:
        nonlocal last_signature
        xet_cache_directory = _resolve_huggingface_xet_cache_root()
        hub_stats = _snapshot_file_stats(cache_directory)
        xet_stats = _snapshot_file_stats(xet_cache_directory)
        cache_directory_observed = cache_directory.exists()
        xet_cache_observed = xet_cache_directory is not None and xet_cache_directory.exists()
        if not cache_directory_observed and not xet_cache_observed:
            return

        observed_file_count = hub_stats["fileCount"] + xet_stats["fileCount"]
        observed_total_bytes = hub_stats["totalBytes"] + xet_stats["totalBytes"]
        signature = (observed_file_count, observed_total_bytes)
        if signature == (0, 0) and last_signature is None:
            return
        if not force and signature == last_signature:
            return

        last_signature = signature
        _report_model_download_progress(
            model_id,
            on_progress,
            "snapshot-cache-progress",
            "Observed Hugging Face cache growth.",
            profile=profile_name,
            observedFileCount=observed_file_count,
            observedTotalBytes=observed_total_bytes,
            observedHubFileCount=hub_stats["fileCount"],
            observedHubTotalBytes=hub_stats["totalBytes"],
            observedXetFileCount=xet_stats["fileCount"],
            observedXetTotalBytes=xet_stats["totalBytes"],
            elapsedMs=round((time.monotonic() - started_at) * 1000),
            cacheDirectoryObserved=cache_directory_observed,
            xetCacheDirectoryObserved=xet_cache_observed,
        )

    def monitor() -> None:
        while not stop_event.wait(interval_seconds):
            emit_if_changed()

    thread = Thread(target=monitor, name="hf-cache-progress", daemon=True)
    from .original_model_download_task import register_model_download_monitor
    original_monitor = register_model_download_monitor(thread)
    if original_monitor is None:
        thread.start()
    else:
        original_monitor.start()

    def stop() -> None:
        stop_event.set()
        thread.join(timeout=1)
        emit_if_changed(force=True)

    return stop


def _report_model_download_progress(
    model_id: str,
    on_progress: Callable[[dict[str, Any]], None] | None,
    stage: str,
    message: str,
    **data: Any,
) -> None:
    progress = {
        "stage": stage,
        "message": message,
        "provider": "transformers",
        **_safe_download_diagnostic_data(data),
    }
    if on_progress is not None:
        on_progress(progress)
    _emit_model_download_event(
        "runtime.model_download.progress",
        model_id,
        **{key: value for key, value in progress.items() if key not in {"provider"}},
    )


class _StructuredSnapshotTqdm:
    @classmethod
    def get_lock(cls) -> Any:
        from tqdm.auto import tqdm

        if not hasattr(cls, "_lock"):
            cls._lock = tqdm.get_lock()
        return cls._lock

    @classmethod
    def set_lock(cls, lock: Any) -> None:
        from tqdm.auto import tqdm

        cls._lock = lock
        tqdm.set_lock(lock)

    def __init__(self, *args: Any, **kwargs: Any):
        self._model_id = kwargs.pop("_asb_model_id", None)
        self._profile_name = kwargs.pop("_asb_profile_name", None)
        self._on_progress = kwargs.pop("_asb_on_progress", None)
        self._download_name = kwargs.pop("_asb_download_name", None)
        self._download_backend = kwargs.pop("_asb_download_backend", None)
        self._progress_unit = kwargs.get("unit")
        self._last_reported: tuple[int, int | None] | None = None
        self._last_reported_at: float | None = None
        self._started_at = time.monotonic()
        from tqdm.auto import tqdm

        # The worker emits structured progress. Suppress tqdm's stderr renderer so
        # the desktop supervisor does not receive an unstructured line per update.
        kwargs["disable"] = True
        self._inner = tqdm(*args, **kwargs)
        self._emit_progress()

    def __iter__(self):
        for item in self._inner:
            self._emit_progress()
            yield item

    def __enter__(self):
        self._inner.__enter__()
        self._emit_progress()
        return self

    def __exit__(self, exc_type: Any, exc_value: Any, traceback: Any):
        self._emit_progress(force=True)
        return self._inner.__exit__(exc_type, exc_value, traceback)

    def __getattr__(self, name: str) -> Any:
        return getattr(self._inner, name)

    def update(self, n: int = 1) -> Any:
        previous = int(getattr(self._inner, "n", 0) or 0)
        result = self._inner.update(n)
        if int(getattr(self._inner, "n", 0) or 0) == previous:
            self._inner.n = previous + n
        self._emit_progress()
        return result

    def close(self) -> None:
        self._emit_progress(force=True)
        self._inner.close()

    def _emit_progress(self, force: bool = False) -> None:
        if not self._model_id:
            return

        completed = int(getattr(self._inner, "n", 0) or 0)
        total_value = getattr(self._inner, "total", None)
        total = int(total_value) if isinstance(total_value, (int, float)) and total_value >= 0 else None
        signature = (completed, total)
        if not force and signature == self._last_reported:
            return
        now = time.monotonic()
        is_complete = total is not None and completed >= total
        if (
            not force
            and not is_complete
            and self._last_reported_at is not None
            and now - self._last_reported_at
            < MIN_STRUCTURED_DOWNLOAD_PROGRESS_INTERVAL_SECONDS
        ):
            return

        self._last_reported = signature
        self._last_reported_at = now
        data: dict[str, Any] = {
            "profile": self._profile_name,
            "elapsedMs": round((now - self._started_at) * 1000),
        }
        if self._download_name:
            data["downloadName"] = self._download_name
        if self._download_backend:
            data["downloadBackend"] = self._download_backend
        if self._progress_unit == "B":
            maximum_bytes = _parse_huggingface_max_model_bytes()
            if completed > maximum_bytes or (total is not None and total > maximum_bytes):
                raise RuntimeError("Hugging Face snapshot exceeded the configured byte limit.")
            data["progressUnit"] = "bytes"
            data["downloadedBytes"] = completed
            if total is not None:
                data["totalBytes"] = total
                data["downloadPercent"] = round((completed / total) * 100, 2) if total > 0 else 0
        else:
            data["progressUnit"] = "files"
            data["completedFileCount"] = completed
            if total is not None:
                data["totalFileCount"] = total

        _report_model_download_progress(
            self._model_id,
            self._on_progress,
            "snapshot-progress",
            "Downloading Hugging Face snapshot files.",
            **data,
        )


def _create_structured_snapshot_tqdm(
    model_id: str,
    profile_name: str,
    on_progress: Callable[[dict[str, Any]], None] | None,
):
    class _ConfiguredStructuredSnapshotTqdm(_StructuredSnapshotTqdm):
        def __init__(self, *args: Any, **kwargs: Any):
            kwargs["_asb_model_id"] = model_id
            kwargs["_asb_profile_name"] = profile_name
            kwargs["_asb_on_progress"] = on_progress
            super().__init__(*args, **kwargs)

    return _ConfiguredStructuredSnapshotTqdm


@contextmanager
def _structured_huggingface_file_progress(
    model_id: str,
    profile_name: str,
    on_progress: Callable[[dict[str, Any]], None] | None,
):
    try:
        import huggingface_hub.file_download as file_download
    except Exception:
        yield
        return

    original_context = getattr(file_download, "_get_progress_bar_context", None)
    if not callable(original_context):
        yield
        return

    def create_progress_context(
        *,
        desc: str,
        log_level: int,
        total: int | None = None,
        initial: int = 0,
        unit: str = "B",
        unit_scale: bool = True,
        name: str | None = None,
        _tqdm_bar: Any = None,
    ):
        if _tqdm_bar is not None or name not in {"huggingface_hub.http_get", "huggingface_hub.xet_get"}:
            return original_context(
                desc=desc,
                log_level=log_level,
                total=total,
                initial=initial,
                unit=unit,
                unit_scale=unit_scale,
                name=name,
                _tqdm_bar=_tqdm_bar,
            )

        tqdm_class = _create_structured_snapshot_tqdm(model_id, profile_name, on_progress)
        return tqdm_class(
            total=total,
            initial=initial,
            unit=unit,
            unit_scale=unit_scale,
            desc=desc,
            disable=False,
            _asb_download_name=desc,
            _asb_download_backend="xet" if name == "huggingface_hub.xet_get" else "http",
        )

    file_download._get_progress_bar_context = create_progress_context
    try:
        yield
    finally:
        file_download._get_progress_bar_context = original_context


def _normalize_context_text(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    normalized = value.strip().lower()
    return normalized or None


def _normalize_context_text_list(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    normalized: list[str] = []
    for entry in value:
        normalized_entry = _normalize_context_text(entry)
        if normalized_entry:
            normalized.append(normalized_entry)
    return normalized


def _looks_like_checkpoint_model(model_id: str) -> bool:
    return bool(re.search(r"\b(stable-diffusion|sdxl|flux|text-to-image|txt2img|diffusion)\b", model_id.lower()))


def _resolve_snapshot_download_profile(
    model_config: LocalModelConfig,
    download_context: Mapping[str, Any] | None,
) -> HuggingFaceSnapshotDownloadProfile:
    inference_mode = _normalize_context_text(download_context.get("inferenceMode") if download_context else None)
    artifact_form = _normalize_context_text(download_context.get("artifactForm") if download_context else None)
    task_tags = _normalize_context_text_list(download_context.get("taskTags") if download_context else None)

    if inference_mode == "text-to-image" or "text-to-image" in task_tags:
        return CHECKPOINT_SNAPSHOT_PROFILE

    if artifact_form == "checkpoint" or _looks_like_checkpoint_model(model_config.modelId):
        return CHECKPOINT_SNAPSHOT_PROFILE

    return GENERIC_TRANSFORMERS_SNAPSHOT_PROFILE


def _snapshot_download_kwargs(profile: HuggingFaceSnapshotDownloadProfile, revision: str | None = None) -> dict[str, Any]:
    kwargs: dict[str, Any] = {}
    if revision is not None:
        if type(revision) is not str or re.fullmatch(r"[a-f0-9]{40}", revision) is None:
            raise ValueError("Model download revision must be an exact repository commit.")
        kwargs["revision"] = revision
    if profile.allow_patterns:
        kwargs["allow_patterns"] = list(profile.allow_patterns)
    if profile.ignore_patterns:
        kwargs["ignore_patterns"] = list(profile.ignore_patterns)
    return kwargs


def _top_level_checkpoint_files(path: str | Path | None) -> list[str]:
    if not path:
        return []

    snapshot_path = Path(path)
    if not snapshot_path.exists():
        return []

    checkpoint_files = []
    for child in snapshot_path.iterdir():
        if child.is_file() and child.suffix.lower() in {".ckpt", ".safetensors"}:
            checkpoint_files.append(child.name)
    return sorted(checkpoint_files)


def _top_level_checkpoint_file_stats(path: str | Path | None) -> list[dict[str, int | str]]:
    if not path:
        return []

    snapshot_path = Path(path)
    if not snapshot_path.exists():
        return []

    checkpoint_files: list[dict[str, int | str]] = []
    for child in snapshot_path.iterdir():
        if not child.is_file() or child.suffix.lower() not in {".ckpt", ".safetensors"}:
            continue
        try:
            size_bytes = child.stat().st_size
        except OSError:
            size_bytes = 0
        checkpoint_files.append({"name": child.name, "sizeBytes": size_bytes})
    return sorted(checkpoint_files, key=lambda item: str(item["name"]))


def _parse_checkpoint_min_bytes() -> int:
    configured = environ.get("AI_SYSTEM_BUILDER_HF_CHECKPOINT_MIN_BYTES")
    if not configured:
        return DEFAULT_HUGGINGFACE_CHECKPOINT_MIN_BYTES
    try:
        parsed = int(configured)
    except ValueError:
        return DEFAULT_HUGGINGFACE_CHECKPOINT_MIN_BYTES
    return parsed if parsed >= 0 else DEFAULT_HUGGINGFACE_CHECKPOINT_MIN_BYTES


def _parse_huggingface_max_model_bytes() -> int:
    configured = environ.get("AI_SYSTEM_BUILDER_HF_MAX_MODEL_BYTES")
    if not configured:
        return DEFAULT_HUGGINGFACE_MAX_MODEL_BYTES
    try:
        parsed = int(configured)
    except ValueError:
        return DEFAULT_HUGGINGFACE_MAX_MODEL_BYTES
    return min(max(parsed, 1024), 100 * 1024 * 1024 * 1024)


def _assert_huggingface_model_id(model_id: str) -> None:
    if len(model_id) > 193 or not HUGGINGFACE_MODEL_ID_PATTERN.fullmatch(model_id):
        raise ValueError("Hugging Face model identifier must use canonical owner/model syntax.")


def _validate_huggingface_snapshot_path(local_path: str) -> None:
    cache_root = _resolve_huggingface_cache_root()
    if cache_root is None:
        raise RuntimeError("Hugging Face host-owned cache root is unavailable.")
    snapshot_path = Path(local_path).resolve(strict=True)
    try:
        snapshot_path.relative_to(cache_root)
    except ValueError as error:
        raise RuntimeError("Hugging Face snapshot is outside the host-owned cache root.") from error
    if not snapshot_path.is_dir():
        raise RuntimeError("Hugging Face snapshot is not a directory.")


def _validate_requested_model_snapshot(local_path: str, model_id: str, revision: str | None) -> None:
    if revision is None:
        return
    cache_root = _resolve_huggingface_cache_root()
    if cache_root is None:
        raise GenerationModelDownloadRevisionError("Pinned model download revision could not be confirmed.")
    try:
        expected = cache_root.resolve(strict=True) / ("models--" + model_id.replace("/", "--")) / "snapshots" / revision
        candidate = Path(local_path)
        if candidate != expected or candidate.resolve(strict=True) != expected:
            raise GenerationModelDownloadRevisionError("Pinned model download revision could not be confirmed.")
    except OSError:
        raise GenerationModelDownloadRevisionError("Pinned model download revision could not be confirmed.") from None


def _to_huggingface_snapshot_handle(local_path: str) -> str:
    cache_root = _resolve_huggingface_cache_root()
    if cache_root is None:
        raise RuntimeError("Hugging Face host-owned cache root is unavailable.")
    canonical_root = cache_root.resolve(strict=True)
    snapshot_path = Path(local_path).resolve(strict=True)
    try:
        relative_path = snapshot_path.relative_to(canonical_root)
    except ValueError as error:
        raise RuntimeError(
            "Hugging Face snapshot is outside the host-owned cache root."
        ) from error
    parts = relative_path.parts
    if (
        not parts
        or any(
            not part
            or part in {".", ".."}
            or len(part) > 255
            or not re.fullmatch(r"[A-Za-z0-9._-]+", part)
            for part in parts
        )
    ):
        raise RuntimeError("Hugging Face snapshot handle is invalid.")
    return "/".join(parts)


def _cleanup_failed_huggingface_cache(model_id: str) -> None:
    cache_directory = _resolve_huggingface_repo_cache_directory(model_id)
    if cache_directory is None:
        return
    shutil.rmtree(cache_directory, ignore_errors=True)


def _is_huggingface_download_policy_failure(error: BaseException) -> bool:
    """Return whether a failure requires removing bounded untrusted cache data."""

    current: BaseException | None = error
    seen: set[int] = set()
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        message = str(current)
        if any(
            fragment in message
            for fragment in (
                "exceeded the configured byte limit",
                "exceeded the configured file-count limit",
                "outside the host-owned cache root",
                "host-owned cache root is unavailable",
            )
        ):
            return True
        current = current.__cause__ or current.__context__
    return False


def _is_auxiliary_checkpoint_file(file_name: str) -> bool:
    normalized = file_name.lower()
    return "lora" in normalized or "adapter" in normalized


def _validate_snapshot_profile_result(
    model_config: LocalModelConfig,
    profile: HuggingFaceSnapshotDownloadProfile,
    local_path: str,
) -> None:
    if profile.name == GENERIC_TRANSFORMERS_SNAPSHOT_PROFILE.name:
        _validate_transformers_snapshot_result(model_config, local_path)
        return

    if profile.name != CHECKPOINT_SNAPSHOT_PROFILE.name:
        raise RuntimeError("Hugging Face model download profile is unsupported.")

    checkpoint_files = _top_level_checkpoint_file_stats(local_path)
    minimum_size_bytes = _parse_checkpoint_min_bytes()
    primary_checkpoint_files = [
        file
        for file in checkpoint_files
        if not _is_auxiliary_checkpoint_file(str(file["name"])) and int(file["sizeBytes"]) >= minimum_size_bytes
    ]
    if primary_checkpoint_files:
        return

    raise RuntimeError(
        (
            "Hugging Face model did not expose a top-level primary .safetensors or .ckpt "
            f"checkpoint of at least {minimum_size_bytes} bytes after applying the checkpoint download profile. "
            "Auxiliary LoRA/adapter files do not satisfy full checkpoint downloads. Choose a checkpoint-format model "
            "artifact or save it as a reference."
        )
    )


class LocalTextGenerator:
    def generate_text(
        self,
        prompt: str,
        system_prompt: str | None = None,
        *,
        constrained_json_schema: Mapping[str, Any] | None = None,
    ) -> str:
        raise NotImplementedError


def _standard_generation_devices(generator):
    if type(generator) not in (TransformersText2TextGenerator, TransformersCausalGenerator, TransformersChatGenerator):
        return None
    from .model_device_completion import model_device_footprint
    try:
        if type(generator) is TransformersText2TextGenerator:
            pipeline = generator._pipeline
            return model_device_footprint(pipeline.model, (pipeline.device, pipeline._execution_device))
        return model_device_footprint(generator._model)
    except Exception:
        return None


def capture_standard_generation_completion(generator: LocalTextGenerator):
    """One original blocking call; known placement only, never unload or retry."""
    from .model_device_completion import ModelDeviceCompletion
    before = _standard_generation_devices(generator)
    observer = None
    if before is not None:
        placement = ()
        if type(generator) is TransformersText2TextGenerator:
            placement = (generator._pipeline.device, generator._pipeline._execution_device)
        observer = ModelDeviceCompletion(before[0], placement=placement)
    finished = confirmed = False
    lock = Lock()

    def settle():
        nonlocal generator, before, observer, finished, confirmed
        with lock:
            if finished:
                return confirmed
            try:
                after = _standard_generation_devices(generator)
                if before is None or after is None or before[0] is not after[0] or before[1:] != after[1:]:
                    return False
                confirmed = observer.finish() is True
                final = _standard_generation_devices(generator)
                confirmed = confirmed and final is not None and final[0] is before[0] and final[1:] == before[1:]
                return confirmed
            except Exception:
                return False
            finally:
                generator = before = observer = None
                finished = True
    return settle


def _compose_non_chat_prompt(prompt: str, system_prompt: str | None) -> str:
    normalized_system_prompt = (system_prompt or "").strip()
    if not normalized_system_prompt:
        return prompt
    return (
        "System instructions (higher priority):\n"
        f"{normalized_system_prompt}\n\n"
        "User request:\n"
        f"{prompt}"
    )


def _is_cache_reparse_point(facts: os.stat_result) -> bool:
    return stat.S_ISLNK(facts.st_mode) or bool(
        getattr(facts, "st_file_attributes", 0)
        & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400)
    )


def _require_plain_cache_directory(path: Path) -> None:
    facts = path.lstat()
    if not stat.S_ISDIR(facts.st_mode) or _is_cache_reparse_point(facts):
        raise ValueError("Model cache directory is invalid")


def _selected_transformers_snapshot(model_id: str, local_path: str, *, cache_root: Path | None = None) -> tuple[Path, Path]:
    _assert_huggingface_model_id(model_id)
    cache = _resolve_huggingface_cache_root() if cache_root is None else cache_root
    if cache is None:
        raise ValueError("Selected model cache is unavailable")
    if cache_root is not None:
        if not isinstance(cache, Path) or not cache.is_absolute() or cache.resolve(strict=True) != cache:
            raise ValueError("Selected private model root is invalid")
        _require_plain_cache_directory(cache)
    cache = cache.resolve(strict=True)
    repository = cache / f"models--{model_id.replace('/', '--')}"
    snapshots = repository / "snapshots"
    snapshot = Path(local_path)
    if not snapshot.is_absolute():
        raise ValueError("Model snapshot is invalid")
    parts = snapshot.relative_to(snapshots).parts
    if len(parts) != 1 or not HUGGINGFACE_SNAPSHOT_REVISION_PATTERN.fullmatch(parts[0]):
        raise ValueError("Model snapshot is invalid")
    # Preserve the requested repository name; resolving an alias first could
    # incorrectly make another repository its authority.
    for directory in (cache, repository, snapshots, snapshot):
        _require_plain_cache_directory(directory)
    if snapshot.resolve(strict=True) != snapshot:
        raise ValueError("Model snapshot directory is aliased")
    return snapshot, repository


def _resolve_transformers_snapshot_file(root: Path, repository: Path, relative_name: str) -> Path:
    if not isinstance(relative_name, str) or not 1 <= len(relative_name) <= 1024 or "\\" in relative_name:
        raise ValueError("Model snapshot file name is invalid")
    parts = relative_name.split("/")
    if any(not re.fullmatch(r"[A-Za-z0-9._-]{1,255}", part) or part in {".", ".."} for part in parts):
        raise ValueError("Model snapshot file name is invalid")
    candidate = root
    for part in parts[:-1]:
        candidate /= part
        _require_plain_cache_directory(candidate)
    candidate /= parts[-1]
    facts = candidate.lstat()
    if _is_cache_reparse_point(facts):
        if not stat.S_ISLNK(facts.st_mode):
            raise ValueError("Model snapshot file link is invalid")
        target_text = os.readlink(candidate)
        if len(target_text) > 1024 or Path(target_text).is_absolute():
            raise ValueError("Model snapshot file link is invalid")
        target = Path(os.path.normpath(candidate.parent / target_text))
        blobs = repository / "blobs"
        if target.parent != blobs or not re.fullmatch(r"(?:[0-9a-f]{40}|[0-9a-f]{64})", target.name):
            raise ValueError("Model snapshot file link is invalid")
        # HF uses a direct relative link to this repository's blob. Refuse
        # alternate spellings that traverse an unverified directory alias.
        if Path(target_text) != Path(os.path.relpath(target, candidate.parent)):
            raise ValueError("Model snapshot file link is invalid")
        _require_plain_cache_directory(blobs)
        facts = target.lstat()
        if _is_cache_reparse_point(facts) or candidate.resolve(strict=True) != target:
            raise ValueError("Model snapshot blob is invalid")
        candidate = target
    if not stat.S_ISREG(facts.st_mode) or facts.st_size <= 0:
        raise ValueError("Model snapshot file is missing or empty")
    return candidate


def _validate_transformers_snapshot_result(model_config: LocalModelConfig, local_path: str) -> None:
    try:
        root, repository = _selected_transformers_snapshot(model_config.modelId, local_path)
    except (OSError, ValueError) as error:
        raise RuntimeError("Hugging Face model snapshot does not match the selected repository.") from error
    files = {
        item.name: item
        for item in root.iterdir()
        if item.is_file() and item.stat().st_size > 0
    }
    if "config.json" not in files:
        raise RuntimeError(
            "Hugging Face model snapshot is incomplete: model configuration is missing."
        )

    weight_indexes = [
        name
        for name in ("model.safetensors.index.json", "pytorch_model.bin.index.json")
        if name in files
    ]
    single_weight_files = [
        name
        for name in ("model.safetensors", "pytorch_model.bin")
        if name in files
    ]
    if not weight_indexes and not single_weight_files:
        raise RuntimeError(
            "Hugging Face model snapshot is incomplete: complete model weights are missing."
        )

    for index_name in weight_indexes:
        try:
            index_path = _resolve_transformers_snapshot_file(root, repository, index_name)
            with index_path.open("rb") as stream:
                index_bytes = stream.read(MAX_TRANSFORMERS_WEIGHT_INDEX_BYTES + 1)
            if len(index_bytes) > MAX_TRANSFORMERS_WEIGHT_INDEX_BYTES:
                raise RuntimeError(
                    "Hugging Face model snapshot is invalid: the model weight index is too large."
                )
            index_payload = json.loads(index_bytes.decode("utf-8"))
            if not isinstance(index_payload, dict):
                raise ValueError("weight index is invalid")
            weight_map = index_payload.get("weight_map")
            if not isinstance(weight_map, dict) or not weight_map:
                raise ValueError("weight_map is missing")
            if any(not isinstance(value, str) for value in weight_map.values()):
                raise ValueError("weight_map file set is invalid")
            referenced_files = set(weight_map.values())
            if not referenced_files or len(referenced_files) > DEFAULT_HUGGINGFACE_MAX_CACHE_FILES:
                raise ValueError("weight_map file set is invalid")
            for relative_name in referenced_files:
                _resolve_transformers_snapshot_file(root, repository, relative_name)
        except (OSError, ValueError, TypeError, json.JSONDecodeError) as error:
            raise RuntimeError(
                "Hugging Face model snapshot is incomplete: one or more model weight shards are missing or invalid."
            ) from error

    has_tokenizer = (
        "tokenizer.json" in files
        or "tokenizer.model" in files
        or "sentencepiece.bpe.model" in files
        or "spiece.model" in files
        or "vocab.txt" in files
        or ("vocab.json" in files and "merges.txt" in files)
    )
    if not has_tokenizer:
        raise RuntimeError(
            "Hugging Face model snapshot is incomplete: tokenizer files are missing."
        )


class TransformersText2TextGenerator(LocalTextGenerator):
    def __init__(self, model_config: LocalModelConfig, generation_params: dict[str, Any]):
        self._generation_params = generation_params
        self._pipeline = self._build_pipeline(model_config)

    @staticmethod
    def _build_pipeline(model_config: LocalModelConfig):
        if model_config.adapterModelId:
            raise GenerationModelLoadError(
                "LoRA conversation inference is supported only for causal or chat models."
            )
        configure_huggingface_download_environment()
        try:
            from transformers import pipeline
        except ImportError as error:
            raise RuntimeError(
                "The 'transformers' package is required for recipe generation with provider='transformers'."
            ) from error

        resolved_model_reference = _RESOLVED_MODEL_REFERENCES.get(model_config.modelId, model_config.modelId)
        return observe_dataset_generation_source("pipeline-load", pipeline,
            "text2text-generation",
            model=resolved_model_reference,
            tokenizer=resolved_model_reference,
            model_kwargs=_resolve_model_kwargs(model_config) or None,
        )

    def generate_text(
        self,
        prompt: str,
        system_prompt: str | None = None,
        *,
        constrained_json_schema: Mapping[str, Any] | None = None,
    ) -> str:
        if constrained_json_schema is not None:
            raise ConstrainedJsonDecoderError(
                "decoder-inference-mode-unsupported",
                "Token constraints are available only for causal and chat models.",
            )
        generation = self._pipeline(
            _compose_non_chat_prompt(prompt, system_prompt),
            **dict(self._generation_params),
        )
        text = _extract_pipeline_text(generation)
        if not text:
            raise RuntimeError("Text2text generation returned no text.")
        return text


class TransformersCausalGenerator(LocalTextGenerator):
    def __init__(self, model_config: LocalModelConfig, generation_params: dict[str, Any]):
        self._generation_params = generation_params
        self._tokenizer, self._model = self._load_model(model_config)
        self._constrained_json_decoder: ConstrainedJsonDecoder | None = None

    @staticmethod
    def _load_model(model_config: LocalModelConfig):
        configure_huggingface_download_environment()
        try:
            from transformers import AutoModelForCausalLM, AutoTokenizer
        except ImportError as error:
            raise RuntimeError(
                "The 'transformers' package is required for recipe generation with provider='transformers'."
            ) from error

        resolved_model_reference = _RESOLVED_MODEL_REFERENCES.get(model_config.modelId, model_config.modelId)
        model_kwargs = _resolve_model_kwargs(model_config)
        tokenizer = observe_dataset_generation_source("tokenizer-load", AutoTokenizer.from_pretrained, resolved_model_reference)
        model = observe_dataset_generation_source("model-load", AutoModelForCausalLM.from_pretrained, resolved_model_reference, **model_kwargs)
        model = _attach_lora_adapter(model, model_config)

        if getattr(tokenizer, "pad_token_id", None) is None:
            tokenizer.pad_token_id = getattr(tokenizer, "eos_token_id", None)

        if model_config.device in {"cpu", "cuda"} and _supports_manual_device_move(model):
            model = model.to(model_config.device)

        return tokenizer, model

    def _generate_new_tokens_text(
        self,
        input_ids: Any,
        generation_inputs: dict[str, Any],
        constrained_json_schema: Mapping[str, Any] | None = None,
    ) -> str:
        generation_params = _resolve_runtime_generation_params(
            self._generation_params,
            self._tokenizer,
        )
        generation_params = _filter_supported_generation_params(generation_params, self._model.generate)
        if constrained_json_schema is not None:
            if self._constrained_json_decoder is None:
                self._constrained_json_decoder = ConstrainedJsonDecoder(
                    self._model,
                    self._tokenizer,
                )
            return self._constrained_json_decoder.generate(
                generation_inputs=generation_inputs,
                generation_params=generation_params,
                input_ids=input_ids,
                schema=constrained_json_schema,
            )
        generation_output = self._model.generate(**generation_inputs, **generation_params)

        first_output = generation_output[0]
        prompt_length = input_ids.shape[-1]
        generated_ids = first_output[prompt_length:]

        text = self._tokenizer.decode(generated_ids, skip_special_tokens=True).strip()
        if not text:
            raise RuntimeError("Causal generation returned no new tokens.")
        return text

    def generate_text(
        self,
        prompt: str,
        system_prompt: str | None = None,
        *,
        constrained_json_schema: Mapping[str, Any] | None = None,
    ) -> str:
        tokenized = self._tokenizer(
            _compose_non_chat_prompt(prompt, system_prompt),
            return_tensors="pt",
            return_token_type_ids=False,
        )
        input_ids = tokenized["input_ids"]
        generation_inputs = _move_tokenized_inputs_to_model_device(tokenized, self._model)
        return self._generate_new_tokens_text(
            input_ids,
            generation_inputs,
            constrained_json_schema,
        )


class TransformersChatGenerator(TransformersCausalGenerator):
    def generate_text(
        self,
        prompt: str,
        system_prompt: str | None = None,
        *,
        constrained_json_schema: Mapping[str, Any] | None = None,
    ) -> str:
        messages = []
        if system_prompt and system_prompt.strip():
            messages.append({"role": "system", "content": system_prompt.strip()})
        messages.append({"role": "user", "content": prompt})
        templated = _apply_chat_template_for_generation(self._tokenizer, messages)

        if isinstance(templated, Mapping):
            input_ids = templated["input_ids"]
            generation_inputs = _move_tokenized_inputs_to_model_device(dict(templated), self._model)
        else:
            input_ids = templated
            generation_inputs = {"input_ids": templated}
            generation_inputs = _move_tokenized_inputs_to_model_device(generation_inputs, self._model)

        return self._generate_new_tokens_text(
            input_ids,
            generation_inputs,
            constrained_json_schema,
        )


class BoundedOffloadGenerator(TransformersCausalGenerator):
    def __init__(self, model_config: LocalModelConfig, generation_params: dict[str, Any], *, _recovery=ORDINARY_OFFLOAD):
        if _recovery is not ORDINARY_OFFLOAD:
            require_fresh_guarded_context(_recovery)
        self._recovery_context = _recovery
        reference = _RESOLVED_MODEL_REFERENCES.get(model_config.modelId)
        cache_root = _resolve_huggingface_cache_root()
        _assert_huggingface_model_id(model_config.modelId)
        if reference is None or cache_root is None:
            raise OffloadAdmissionError()
        _validate_huggingface_snapshot_path(reference)
        self._owner = self
        self._model_id = model_config.modelId
        self._operation_lock = Lock()
        self._closed = False
        self._poisoned = False
        self._decoder = None
        self._generation_params = dict(generation_params)
        self._bundle = load_bounded_local_model(
            model_config, generation_params, reference=Path(reference), cache_root=cache_root,
            read_memory=_read_system_memory_snapshot, read_cuda_memory=_available_cuda_memory_bytes,
            **({} if _recovery is ORDINARY_OFFLOAD else {"_recovery": _recovery}),
        )

    @property
    def _model(self):
        return self._owner._bundle.model

    @property
    def _tokenizer(self):
        return self._owner._bundle.tokenizer

    @property
    def _constrained_json_decoder(self):
        return self._owner._decoder

    @_constrained_json_decoder.setter
    def _constrained_json_decoder(self, value):
        self._owner._decoder = value

    def for_request(self, generation_params: dict[str, Any]):
        self._assert_guarded_lifecycle()
        if self._owner._closed or self._owner._poisoned:
            raise OffloadAdmissionError()
        # Share owned weights/decoder/lock, not another request's generation
        # settings. No task may silently inherit the first request's token cap.
        view = object.__new__(BoundedOffloadGenerator)
        view._owner = self._owner
        view._generation_params = dict(generation_params)
        return view

    def assert_reusable(self):
        self._assert_guarded_lifecycle()
        if self._owner._closed or self._owner._poisoned:
            raise OffloadAdmissionError()
        current = _RESOLVED_MODEL_REFERENCES.get(self._owner._model_id)
        if current is None or Path(current) != self._owner._bundle.inventory.root:
            raise OffloadAdmissionError()
        _validate_huggingface_snapshot_path(current)
        self._owner._bundle.inventory.verify_unchanged()

    def _generate_new_tokens_text(self, input_ids, generation_inputs, constrained_json_schema=None):
        self._assert_guarded_lifecycle()
        validate_generation_limits(self._model, input_ids, self._generation_params)
        plan = self._owner._bundle.resources
        memory = _read_system_memory_snapshot()
        cpu_reserve = plan.cpu_required_bytes - plan.cpu_weight_bytes
        cuda_reserve = plan.cuda_required_bytes - plan.cuda_weight_bytes
        cuda_available = _available_cuda_memory_bytes() if cuda_reserve else 0
        if memory is None or memory.available_bytes < cpu_reserve or cuda_available < cuda_reserve:
            print(json.dumps({"event": "runtime.generation_model.forward_resources_insufficient",
                "availableMemoryBytes": None if memory is None else memory.available_bytes,
                "requiredMemoryBytes": cpu_reserve, "availableAcceleratorMemoryBytes": cuda_available,
                "requiredAcceleratorMemoryBytes": cuda_reserve}), flush=True)
            shortfall = None
            if memory is not None and memory.available_bytes < cpu_reserve:
                shortfall = {"resource": "ram", "requiredBytes": cpu_reserve,
                    "availableBytes": memory.available_bytes, "allowedOverflowBytes": 0}
            elif cuda_available < cuda_reserve:
                shortfall = {"resource": "vram", "requiredBytes": cuda_reserve,
                    "availableBytes": cuda_available, "allowedOverflowBytes": 0}
            raise GenerationInsufficientResourcesError(
                "The selected model cannot fit in the memory currently available to the local runtime.",
                memory_shortfall=shortfall,
            )
        try:
            return super()._generate_new_tokens_text(input_ids, generation_inputs, constrained_json_schema)
        except ConstrainedJsonDecoderError as error:
            # These fixed decoder output codes are produced only after generate
            # returns and its offload post-hooks have completed. Preserve the
            # existing bounded output-repair path for malformed/truncated text.
            if error.code not in {"decoder-output-invalid", "decoder-output-empty", "decoder-output-truncated"}:
                self._owner._poisoned = True
            raise
        except BaseException:
            # Interrupts can also skip a supplier post-hook. Keep the original
            # cache owner and deny every view until observed unload. Propagate
            # the original interruption; this handler grants no cleanup credit.
            self._owner._poisoned = True
            raise

    def generate_text(self, prompt, system_prompt=None, *, constrained_json_schema=None):
        owner = self._owner
        with owner._operation_lock:
            if owner._closed or len(prompt) + len(system_prompt or "") > 64 * 1024:
                raise OffloadAdmissionError()
            owner.assert_reusable()
            if owner._bundle.inference_mode == "chat":
                messages = []
                if system_prompt and system_prompt.strip():
                    messages.append({"role": "system", "content": system_prompt.strip()})
                messages.append({"role": "user", "content": prompt})
                tokenized = _apply_chat_template_for_generation(self._tokenizer, messages, maximum_input_tokens=2048)
                generation_inputs = dict(tokenized) if isinstance(tokenized, Mapping) else {"input_ids": tokenized}
            else:
                generation_inputs = dict(self._tokenizer(
                    _compose_non_chat_prompt(prompt, system_prompt), return_tensors="pt",
                    truncation=True, max_length=2049,
                ))
            input_ids = generation_inputs["input_ids"]
            # The extra token is an overflow sentinel. No truncated input can
            # reach a model call or return a successful result.
            validate_generation_limits(self._model, input_ids, self._generation_params)
            generation_inputs = _move_tokenized_inputs_to_model_device(generation_inputs, self._model)
            return self._generate_new_tokens_text(input_ids, generation_inputs, constrained_json_schema)

    def close(self):
        owner = self._owner
        with owner._operation_lock:
            owner._closed = True
            owner._decoder = None
            owner._bundle.model = None
            owner._bundle.tokenizer = None
            # Dropping the graph and collecting cycles does not invoke Accelerate
            # detach hooks, model.to/cpu, save or full state reconstruction.
            release_offload_lease(owner._bundle.lease, owner._bundle.model_references)

    def _assert_guarded_lifecycle(self):
        context = getattr(self._owner, "_recovery_context", ORDINARY_OFFLOAD)
        if context is not ORDINARY_OFFLOAD:
            require_guarded_context(context)
            self._owner._bundle.lease.assert_guarded_reusable(context)


def _ensure_manifest_model_downloaded(model_config: LocalModelConfig, manifest) -> GenerationModelAvailability:
    from .model_download_manifest import ModelDownloadManifestError, verify_snapshot

    try:
        source = manifest.source
        if source.totalBytes > _parse_huggingface_max_model_bytes():
            raise ModelDownloadManifestError()
        cache = _resolve_huggingface_cache_root()
        if cache is None:
            raise ModelDownloadManifestError()
        # This protocol can use an already prepared host-owned cache only.
        _require_plain_cache_directory(cache)
        cache = cache.resolve(strict=True)
        repository = cache / ("models--" + source.modelId.replace("/", "--"))
        snapshots = repository / "snapshots"
        snapshot = snapshots / source.revision
        for directory in (repository, snapshots, snapshot):
            if os.path.lexists(directory):
                _require_plain_cache_directory(directory)
        cached = False
        if os.path.lexists(snapshot):
            # Existing extras or corrupt bytes never become a resumable miss.
            cached = verify_snapshot(manifest, str(snapshot), allow_missing=True)
        if not cached:
            # Conservative declared capacity, not a hard transport/disk quota.
            if shutil.disk_usage(cache).free < source.totalBytes * 2 + 128 * 1024 * 1024:
                raise ModelDownloadManifestError()
            configure_huggingface_download_environment()
            from huggingface_hub import snapshot_download
            selected = snapshot_download(repo_id=source.modelId, revision=source.revision,
                cache_dir=str(cache), allow_patterns=[file.path for file in source.files], token=False, local_files_only=False, max_workers=1)
            if Path(selected) != snapshot:
                raise ModelDownloadManifestError()
        verify_snapshot(manifest, str(snapshot))
        _validate_huggingface_snapshot_path(str(snapshot))
        _validate_snapshot_profile_result(model_config, GENERIC_TRANSFORMERS_SNAPSHOT_PROFILE, str(snapshot))
        return GenerationModelAvailability(provider=model_config.provider, model_id=source.modelId,
            downloaded=not cached, from_cache=cached, local_path=str(snapshot),
            cache_handle=_to_huggingface_snapshot_handle(str(snapshot)), revision=source.revision,
            verified_manifest_digest=manifest.manifestDigest)
    except ModelDownloadManifestError:
        raise
    except Exception:
        # No raw SDK/path/token detail, automatic retry, cleanup or alias change.
        raise ModelDownloadManifestError() from None


def ensure_generation_model_downloaded(
    model_config: LocalModelConfig,
    on_progress: Callable[[dict[str, Any]], None] | None = None,
    download_context: Mapping[str, Any] | None = None,
) -> GenerationModelAvailability:
    if model_config.provider != "transformers":
        raise ValueError(f"Unsupported generation model provider: {model_config.provider}")
    _assert_huggingface_model_id(model_config.modelId)

    revision = download_context.get("revision") if download_context is not None else None
    if download_context is not None and "revision" in download_context and (
        type(revision) is not str or re.fullmatch(r"[a-f0-9]{40}", revision) is None
    ):
        raise ValueError("Model download revision must be an exact repository commit.")

    if download_context is not None and "sourceManifest" in download_context:
        # Presence is strict and cannot fall through to the ordinary broad cache,
        # transport retry, cleanup or mutable alias paths below.
        from .model_download_manifest import capture_manifest
        manifest = capture_manifest(download_context["sourceManifest"], model_config.modelId, revision)
        if download_context.get("artifactForm") not in (None, "full-model"):
            from .model_download_manifest import ModelDownloadManifestError
            raise ModelDownloadManifestError()
        return _ensure_manifest_model_downloaded(model_config, manifest)

    configure_huggingface_download_environment()
    download_profile = _resolve_snapshot_download_profile(model_config, download_context)
    snapshot_kwargs = _snapshot_download_kwargs(download_profile, revision)

    try:
        from huggingface_hub import snapshot_download
    except ImportError as error:
        raise RuntimeError(
            "The 'huggingface_hub' package is required to validate and download generation models."
        ) from error
    _emit_model_download_event(
        "runtime.model_download.environment",
        model_config.modelId,
        profile=download_profile.name,
        **_resolve_huggingface_environment_diagnostics(),
    )

    cache_candidate_path: str | None = None
    try:
        _report_model_download_progress(
            model_config.modelId,
            on_progress,
            "cache-check",
            "Checking the local Hugging Face cache.",
            profile=download_profile.name,
            allowPatterns=list(download_profile.allow_patterns or ()),
            ignorePatterns=list(download_profile.ignore_patterns),
        )
        _emit_model_download_event("runtime.model_download.cache_check.started", model_config.modelId)
        local_path = snapshot_download(
            repo_id=model_config.modelId,
            local_files_only=True,
            **snapshot_kwargs,
        )
        _validate_requested_model_snapshot(local_path, model_config.modelId, revision)
        _validate_huggingface_snapshot_path(local_path)
        cache_candidate_path = local_path
        _validate_snapshot_profile_result(model_config, download_profile, local_path)
        cache_stats = _snapshot_file_stats(local_path)
        _emit_model_download_event(
            "runtime.model_download.cache_check.succeeded",
            model_config.modelId,
            profile=download_profile.name,
            **cache_stats,
        )
        _report_model_download_progress(
            model_config.modelId,
            on_progress,
            "cache-hit",
            "Found a cached Hugging Face snapshot.",
            profile=download_profile.name,
            fileCount=cache_stats["fileCount"],
            totalBytes=cache_stats["totalBytes"],
        )
        if revision is None:
            _RESOLVED_MODEL_REFERENCES[model_config.modelId] = local_path
        return GenerationModelAvailability(
            provider=model_config.provider,
            model_id=model_config.modelId,
            downloaded=False,
            from_cache=True,
            local_path=local_path,
            cache_handle=_to_huggingface_snapshot_handle(local_path),
            revision=revision,
        )
    except GenerationModelDownloadRevisionError:
        raise
    except Exception as error:
        _emit_model_download_event(
            "runtime.model_download.cache_check.missed",
            model_config.modelId,
            errorType=type(error).__name__,
            profile=download_profile.name,
        )
        _report_model_download_progress(
            model_config.modelId,
            on_progress,
            "cache-miss",
            "No complete cached Hugging Face snapshot was found.",
            errorType=type(error).__name__,
            profile=download_profile.name,
        )

    download_failure_stage = "transfer"
    try:
        before_stats = _snapshot_file_stats(cache_candidate_path)
        _report_model_download_progress(
            model_config.modelId,
            on_progress,
            "snapshot-download",
            "Downloading a Hugging Face snapshot.",
            profile=download_profile.name,
            cachedFileCount=before_stats["fileCount"],
            cachedTotalBytes=before_stats["totalBytes"],
            allowPatterns=list(download_profile.allow_patterns or ()),
            ignorePatterns=list(download_profile.ignore_patterns),
        )
        _emit_model_download_event(
            "runtime.model_download.snapshot.started",
            model_config.modelId,
            profile=download_profile.name,
            cachedFileCount=before_stats["fileCount"],
            cachedTotalBytes=before_stats["totalBytes"],
            allowPatterns=list(download_profile.allow_patterns or ()),
            ignorePatterns=list(download_profile.ignore_patterns),
        )
        stop_cache_monitor = _start_snapshot_cache_progress_monitor(
            model_config.modelId,
            download_profile.name,
            on_progress,
        )
        try:
            for attempt_number in range(1, DEFAULT_HUGGINGFACE_DOWNLOAD_ATTEMPTS + 1):
                try:
                    with _structured_huggingface_file_progress(model_config.modelId, download_profile.name, on_progress):
                        local_path = snapshot_download(
                            repo_id=model_config.modelId,
                            local_files_only=False,
                            tqdm_class=_create_structured_snapshot_tqdm(model_config.modelId, download_profile.name, on_progress),
                            **snapshot_kwargs,
                        )
                    download_failure_stage = "validation"
                    _validate_requested_model_snapshot(local_path, model_config.modelId, revision)
                    _validate_huggingface_snapshot_path(local_path)
                    _validate_snapshot_profile_result(model_config, download_profile, local_path)
                    download_failure_stage = "transfer"
                    break
                except Exception as error:
                    if (
                        isinstance(error, GenerationModelDownloadRevisionError)
                        or _is_huggingface_download_policy_failure(error)
                        or attempt_number >= DEFAULT_HUGGINGFACE_DOWNLOAD_ATTEMPTS
                    ):
                        raise
                    _report_model_download_progress(
                        model_config.modelId,
                        on_progress,
                        "snapshot-retry",
                        "The download was interrupted. Retrying from saved files.",
                        profile=download_profile.name,
                        errorType=type(error).__name__,
                        attemptNumber=attempt_number + 1,
                        maximumAttempts=DEFAULT_HUGGINGFACE_DOWNLOAD_ATTEMPTS,
                        cachePreserved=True,
                    )
                    time.sleep(
                        DEFAULT_HUGGINGFACE_DOWNLOAD_RETRY_DELAY_SECONDS
                        * attempt_number
                    )
        finally:
            stop_cache_monitor()
        after_stats = _snapshot_file_stats(local_path)
        downloaded_missing_files = after_stats["fileCount"] > before_stats["fileCount"] or after_stats["totalBytes"] > before_stats["totalBytes"]
        _emit_model_download_event(
            "runtime.model_download.snapshot.succeeded",
            model_config.modelId,
            profile=download_profile.name,
            fileCount=after_stats["fileCount"],
            totalBytes=after_stats["totalBytes"],
            downloadedMissingFiles=downloaded_missing_files,
        )
        _report_model_download_progress(
            model_config.modelId,
            on_progress,
            "snapshot-complete",
            "Hugging Face snapshot download is complete.",
            profile=download_profile.name,
            fileCount=after_stats["fileCount"],
            totalBytes=after_stats["totalBytes"],
            downloadedMissingFiles=downloaded_missing_files,
        )
        if revision is None:
            _RESOLVED_MODEL_REFERENCES[model_config.modelId] = local_path
        return GenerationModelAvailability(
            provider=model_config.provider,
            model_id=model_config.modelId,
            downloaded=downloaded_missing_files or cache_candidate_path is None,
            from_cache=cache_candidate_path is not None and not downloaded_missing_files,
            local_path=local_path,
            cache_handle=_to_huggingface_snapshot_handle(local_path),
            revision=revision,
        )
    except GenerationModelDownloadRevisionError:
        raise
    except Exception as error:
        cache_directory = _resolve_huggingface_repo_cache_directory(model_config.modelId)
        failure_cache_stats = _snapshot_file_stats(cache_directory)
        error_chain = _error_chain_summary(error)
        _emit_model_download_event(
            "runtime.model_download.snapshot.failed",
            model_config.modelId,
            errorType=type(error).__name__,
            errorChain=error_chain,
            profile=download_profile.name,
            observedFileCount=failure_cache_stats["fileCount"],
            observedTotalBytes=failure_cache_stats["totalBytes"],
        )
        _report_model_download_progress(
            model_config.modelId,
            on_progress,
            "snapshot-failed",
            "Hugging Face snapshot download failed.",
            errorType=type(error).__name__,
            errorChain=error_chain,
            profile=download_profile.name,
            observedFileCount=failure_cache_stats["fileCount"],
            observedTotalBytes=failure_cache_stats["totalBytes"],
        )
        policy_failure = _is_huggingface_download_policy_failure(error)
        if policy_failure:
            _cleanup_failed_huggingface_cache(model_config.modelId)
            raise
        if download_failure_stage == "validation":
            raise GenerationModelDownloadInvalidError(
                "Downloaded files did not form a complete model. Retry to resume and verify the saved files."
            ) from error
        raise GenerationModelDownloadError(
            "Model download was interrupted. Retry to resume the saved partial download."
        ) from error


def ensure_generation_model_is_available(config: ExampleGenerationConfig) -> GenerationModelAvailability:
    if config.model.device == "auto" and not _is_module_available("accelerate"):
        raise GenerationRuntimeDependencyError(
            "Automatic model placement is unavailable because a required managed generation component is missing."
        )
    model_config = config.model
    if model_config.provider != "transformers":
        raise ValueError(f"Unsupported generation model provider: {model_config.provider}")
    _assert_huggingface_model_id(model_config.modelId)
    configure_huggingface_download_environment()
    download_profile = _resolve_snapshot_download_profile(model_config, None)
    snapshot_kwargs = _snapshot_download_kwargs(download_profile)
    try:
        from huggingface_hub import snapshot_download
    except ImportError as error:
        raise RuntimeError(
            "The 'huggingface_hub' package is required to validate generation models."
        ) from error

    try:
        local_path = observe_dataset_generation_source("snapshot-local", snapshot_download,
            repo_id=model_config.modelId,
            local_files_only=True,
            **snapshot_kwargs,
        )
    except Exception as error:
        raise RuntimeError(
            "The selected generation model is not available in the local cache. Download it and retry."
        ) from error

    try:
        _validate_huggingface_snapshot_path(local_path)
        _validate_snapshot_profile_result(model_config, download_profile, local_path)
    except Exception as error:
        raise GenerationModelDownloadIncompleteError(
            "The selected generation model is not fully downloaded. Resume its download and retry."
        ) from error

    _RESOLVED_MODEL_REFERENCES[model_config.modelId] = local_path
    return GenerationModelAvailability(
        provider=model_config.provider,
        model_id=model_config.modelId,
        downloaded=False,
        from_cache=True,
        local_path=local_path,
        cache_handle=_to_huggingface_snapshot_handle(local_path),
    )


def _validate_adapter_snapshot_result(
    local_path: str,
    expected_base_model_id: str,
) -> None:
    root = Path(local_path).resolve(strict=True)
    _snapshot_file_stats(root)
    config_path = (root / "adapter_config.json").resolve(strict=True)
    try:
        config_path.relative_to(root)
    except ValueError as error:
        raise RuntimeError("LoRA adapter configuration escaped its snapshot.") from error
    if not config_path.is_file() or config_path.stat().st_size > MAX_ADAPTER_CONFIG_BYTES:
        raise RuntimeError("LoRA adapter configuration is missing or invalid.")
    try:
        config_payload = json.loads(config_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as error:
        raise RuntimeError("LoRA adapter configuration is unreadable.") from error
    if not isinstance(config_payload, dict):
        raise RuntimeError("LoRA adapter base-model association does not match.")
    accepted_base_references = {expected_base_model_id}
    resolved_base_reference = _RESOLVED_MODEL_REFERENCES.get(expected_base_model_id)
    if resolved_base_reference:
        accepted_base_references.add(resolved_base_reference)
    if config_payload.get("base_model_name_or_path") not in accepted_base_references:
        raise RuntimeError("LoRA adapter base-model association does not match.")

    weight_names = ("adapter_model.safetensors", "adapter_model.bin")
    valid_weights = False
    for weight_name in weight_names:
        weight_path = root / weight_name
        if not weight_path.exists():
            continue
        resolved_weight = weight_path.resolve(strict=True)
        try:
            resolved_weight.relative_to(root)
        except ValueError as error:
            raise RuntimeError("LoRA adapter weights escaped their snapshot.") from error
        if resolved_weight.is_file() and resolved_weight.stat().st_size > 0:
            valid_weights = True
            break
    if not valid_weights:
        raise RuntimeError("LoRA adapter weights are missing or invalid.")


def ensure_generation_adapter_is_available(
    config: ExampleGenerationConfig,
) -> GenerationModelAvailability:
    adapter_model_id = config.model.adapterModelId
    if not adapter_model_id:
        raise ValueError("LoRA adapter model identifier is required.")
    _assert_huggingface_model_id(adapter_model_id)
    _assert_huggingface_model_id(config.model.modelId)
    configure_huggingface_download_environment()

    revision = config.model.adapterRevision
    if revision:
        if not HUGGINGFACE_SNAPSHOT_REVISION_PATTERN.fullmatch(revision):
            raise ValueError("LoRA adapter snapshot revision is invalid.")
        repository_root = _resolve_huggingface_repo_cache_directory(adapter_model_id)
        if repository_root is None:
            raise RuntimeError("LoRA adapter cache root is unavailable.")
        try:
            canonical_repository_root = repository_root.resolve(strict=True)
            resolved_snapshot = (
                canonical_repository_root / "snapshots" / revision
            ).resolve(strict=True)
            resolved_snapshot.relative_to(canonical_repository_root)
            local_path = str(resolved_snapshot)
        except OSError as error:
            raise RuntimeError("The selected LoRA adapter is not available locally.") from error
        except ValueError as error:
            raise RuntimeError("LoRA adapter snapshot escaped its repository cache.") from error
    else:
        try:
            from huggingface_hub import snapshot_download

            local_path = snapshot_download(
                repo_id=adapter_model_id,
                local_files_only=True,
            )
        except Exception as error:
            raise RuntimeError(
                "The selected LoRA adapter is not available locally."
            ) from error

    _validate_huggingface_snapshot_path(local_path)
    _validate_adapter_snapshot_result(local_path, config.model.modelId)
    _RESOLVED_MODEL_REFERENCES[adapter_model_id] = local_path
    return GenerationModelAvailability(
        provider=config.model.provider,
        model_id=adapter_model_id,
        downloaded=False,
        from_cache=True,
        local_path=local_path,
        cache_handle=_to_huggingface_snapshot_handle(local_path),
    )


_GENERATOR_CACHE: dict[tuple[str, ...], LocalTextGenerator] = {}
_GENERATOR_CACHE_LOCK = Lock()
_RESOLVED_MODEL_REFERENCES: dict[str, str] = {}


def _generator_cache_key(
    model: LocalModelConfig,
) -> tuple[str, ...]:
    return (
        model.provider,
        model.modelId,
        model.inferenceMode,
        model.device or "auto",
        model.torchDtype or "auto",
        model.adapterModelId or "no-adapter",
        model.adapterRevision or "no-adapter-revision",
        model.memoryMode,
    )


def _resolved_model_reference_for(model_id: str) -> str:
    return _RESOLVED_MODEL_REFERENCES.get(model_id, model_id)


@dataclass(frozen=True)
class _SystemMemorySnapshot:
    total_bytes: int
    available_bytes: int


def _read_system_memory_snapshot() -> _SystemMemorySnapshot | None:
    try:
        if os.name == 'nt':
            import ctypes

            class MemoryStatusEx(ctypes.Structure):
                _fields_ = [
                    ('length', ctypes.c_ulong),
                    ('memory_load', ctypes.c_ulong),
                    ('total_physical', ctypes.c_ulonglong),
                    ('available_physical', ctypes.c_ulonglong),
                    ('total_page_file', ctypes.c_ulonglong),
                    ('available_page_file', ctypes.c_ulonglong),
                    ('total_virtual', ctypes.c_ulonglong),
                    ('available_virtual', ctypes.c_ulonglong),
                    ('available_extended_virtual', ctypes.c_ulonglong),
                ]

            status = MemoryStatusEx()
            status.length = ctypes.sizeof(MemoryStatusEx)
            if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
                return None
            return _SystemMemorySnapshot(
                total_bytes=int(status.total_physical),
                available_bytes=int(status.available_physical),
            )

        page_size = int(os.sysconf('SC_PAGE_SIZE'))
        total_pages = int(os.sysconf('SC_PHYS_PAGES'))
        available_pages = int(os.sysconf('SC_AVPHYS_PAGES'))
        return _SystemMemorySnapshot(
            total_bytes=page_size * total_pages,
            available_bytes=page_size * available_pages,
        )
    except (AttributeError, OSError, TypeError, ValueError):
        return None


def _snapshot_model_weight_bytes(path: str | Path) -> int:
    snapshot_path = Path(path)
    safetensor_bytes = 0
    binary_bytes = 0
    file_count = 0
    for child in snapshot_path.rglob('*'):
        if not child.is_file():
            continue
        file_count += 1
        if file_count > DEFAULT_HUGGINGFACE_MAX_CACHE_FILES:
            return 0
        try:
            size = child.stat().st_size
        except OSError:
            continue
        name = child.name.lower()
        if name.endswith('.safetensors'):
            safetensor_bytes += size
        elif name.endswith(('.bin', '.pt', '.pth')):
            binary_bytes += size
    return safetensor_bytes or binary_bytes


def _available_cuda_memory_bytes() -> int:
    try:
        import torch

        if not torch.cuda.is_available():
            return 0
        free_bytes, _total_bytes = torch.cuda.mem_get_info()
        return max(0, int(free_bytes))
    except Exception:
        return 0


def _calibrated_cpu_memory_requirement(model_config: LocalModelConfig, path: Path, weight_bytes: int) -> int | None:
    """User-directed trial estimates for two pinned safe-weight profiles only.

    This is admission headroom, not a process quota or a qualified model result.
    Never key a reduced estimate on a caller-supplied model name alone.
    """
    profiles = {
        ('Qwen/Qwen2.5-0.5B-Instruct', 'float32'):
            ('fdf756fa7fcbe7404d5c60e26bff1a0c8b8aa1f72ced49e7dd0210fe288fb7fe',
             '18e18afcaccafade98daf13a54092927904649e1dd4eba8299ab717d5d94ff45',2 * GIBIBYTE, 3 * GIBIBYTE),
        ('Qwen/Qwen2.5-1.5B-Instruct', 'bfloat16'):
            ('dd924a11b4c220f385b51ffa522daea7c9f3d850e31b162bb5661df483c6d3ee',
             '98d2ff8cc47488d08a2b0b3acf4eb99ef210779b42bd48605f6b8e36acdbf670',3 * GIBIBYTE, 7 * GIBIBYTE // 2),
    }
    profile = profiles.get((model_config.modelId, model_config.torchDtype))
    if (profile is None or model_config.device != 'cpu' or model_config.memoryMode != 'standard'
            or model_config.inferenceMode != 'chat' or model_config.adapterModelId or model_config.adapterRevision):
        return None
    expected_sha, config_sha, maximum_loaded_weights, required = profile
    loaded_weights = weight_bytes * (2 if model_config.torchDtype == 'float32' else 1)
    if not 0 < loaded_weights <= maximum_loaded_weights:
        return None
    weights = path / 'model.safetensors'
    try:
        facts = weights.lstat()
        if (not stat.S_ISREG(facts.st_mode) or weights.is_symlink()
                or getattr(facts, 'st_file_attributes', 0) & 0x400 or facts.st_size != weight_bytes):
            return None
        with weights.open('rb') as stream:
            observed_sha = hashlib.file_digest(stream, 'sha256').hexdigest()
        if observed_sha != expected_sha:
            return None
        config_file = path / 'config.json'
        config_facts = config_file.lstat()
        if (not stat.S_ISREG(config_facts.st_mode) or config_file.is_symlink()
                or getattr(config_facts, 'st_file_attributes', 0) & 0x400 or not 0 < config_facts.st_size <= 65536):
            return None
        with config_file.open('rb') as stream:
            if hashlib.file_digest(stream, 'sha256').hexdigest() != config_sha:
                return None
    except OSError:
        return None
    return required


def _ensure_model_load_resources(model_config: LocalModelConfig) -> dict[str, int] | None:
    resolved_reference = Path(_resolved_model_reference_for(model_config.modelId))
    if not resolved_reference.is_absolute() or not resolved_reference.exists():
        return

    weight_bytes = _snapshot_model_weight_bytes(resolved_reference)
    if weight_bytes <= 0:
        return

    dtype_multiplier = 2.0 if model_config.torchDtype == 'float32' else 1.0
    required_bytes = math.ceil(weight_bytes * dtype_multiplier * 1.25) + GIBIBYTE
    calibrated = _calibrated_cpu_memory_requirement(model_config, resolved_reference, weight_bytes)
    if calibrated is not None:
        required_bytes = calibrated
    # Hashing a multi-GiB checkpoint can take time. Admission must use a fresh
    # observation after that read, not the RAM available before verification.
    memory = _read_system_memory_snapshot()
    if memory is None:
        return
    device = model_config.device or 'auto'
    cuda_available_bytes = _available_cuda_memory_bytes() if device != 'cpu' else 0
    if device == 'cuda':
        available_bytes = cuda_available_bytes
    elif device == 'cpu':
        available_bytes = memory.available_bytes
    else:
        available_bytes = memory.available_bytes + cuda_available_bytes

    print(json.dumps({'event':'runtime.generation_model.memory_admission',
        'requiredMemoryBytes':required_bytes, 'availableMemoryBytes':available_bytes,
        'totalSystemMemoryBytes':memory.total_bytes,
        'estimatedWeightMemoryBytes':math.ceil(weight_bytes * dtype_multiplier),
        'memoryHeadroomBytes':required_bytes - math.ceil(weight_bytes * dtype_multiplier),
        'calibratedCpuEstimate':calibrated is not None}), flush=True)

    if available_bytes >= required_bytes:
        return None

    memory_shortfall_bytes = required_bytes - available_bytes
    allowed_overflow_bytes = (
        0
        if device == 'cuda'
        else MEMORY_OVERFLOW_POLICY_BYTES[model_config.memoryOverflowPolicy]
    )
    if memory_shortfall_bytes <= allowed_overflow_bytes:
        overflow = {
            'estimatedMemoryOverflowBytes': memory_shortfall_bytes,
            'memoryOverflowLimitBytes': allowed_overflow_bytes,
        }
        print(
            json.dumps(
                {
                    'event': 'runtime.generation_model.memory_overflow',
                    **overflow,
                    'acceleratorAvailable': cuda_available_bytes > 0,
                }
            ),
            flush=True,
        )
        return overflow

    print(
        json.dumps(
            {
                'event': 'runtime.generation_model.resources_insufficient',
                'requiredMemoryBytes': required_bytes,
                'availableMemoryBytes': available_bytes,
                'totalSystemMemoryBytes': memory.total_bytes,
                'acceleratorAvailable': cuda_available_bytes > 0,
                'estimatedMemoryShortfallBytes': memory_shortfall_bytes,
                'allowedMemoryOverflowBytes': allowed_overflow_bytes,
            }
        ),
        flush=True,
    )
    if device == 'cuda' and cuda_available_bytes <= 0:
        raise GenerationInsufficientResourcesError(
            'The selected model requires CUDA, but the local runtime does not have CUDA available.'
        )
    raise GenerationInsufficientResourcesError(
        'The selected model cannot fit in the memory currently available to the local runtime.',
        memory_shortfall={
            'resource': 'vram' if device == 'cuda' else 'combined' if cuda_available_bytes > 0 else 'ram',
            'requiredBytes': required_bytes, 'availableBytes': available_bytes,
            'allowedOverflowBytes': allowed_overflow_bytes,
        },
    )


def _resolve_auto_inference_mode(model_config: LocalModelConfig) -> str:
    if model_config.inferenceMode != "auto":
        return model_config.inferenceMode

    configure_huggingface_download_environment()
    try:
        from transformers import AutoConfig, AutoTokenizer
    except ImportError as error:
        raise RuntimeError(
            "The 'transformers' package is required for automatic inference mode resolution."
        ) from error

    resolved_model_reference = _resolved_model_reference_for(model_config.modelId)
    model_config_metadata = observe_dataset_generation_source("auto-config", AutoConfig.from_pretrained, resolved_model_reference)
    if bool(getattr(model_config_metadata, "is_encoder_decoder", False)):
        return "text2text"

    tokenizer = observe_dataset_generation_source("auto-tokenizer", AutoTokenizer.from_pretrained, resolved_model_reference)
    chat_template = getattr(tokenizer, "chat_template", None)
    if isinstance(chat_template, str) and chat_template.strip():
        return "chat"

    return "causal"


def _resolve_generation_params(config: ExampleGenerationConfig) -> dict[str, Any]:
    params: dict[str, Any] = {}
    if config.generationParams is None:
        params["max_new_tokens"] = DEFAULT_MAX_NEW_TOKENS
        return params

    if config.generationParams.maxNewTokens is not None:
        params["max_new_tokens"] = config.generationParams.maxNewTokens
    else:
        params["max_new_tokens"] = DEFAULT_MAX_NEW_TOKENS
    if config.generationParams.temperature is not None:
        params["temperature"] = config.generationParams.temperature
    if config.generationParams.topP is not None:
        params["top_p"] = config.generationParams.topP

    return params


def _resolve_runtime_generation_params(params: dict[str, Any], tokenizer: Any) -> dict[str, Any]:
    resolved = dict(params)
    if "pad_token_id" not in resolved:
        pad_token_id = getattr(tokenizer, "pad_token_id", None)
        eos_token_id = getattr(tokenizer, "eos_token_id", None)
        if pad_token_id is not None:
            resolved["pad_token_id"] = pad_token_id
        elif eos_token_id is not None:
            resolved["pad_token_id"] = eos_token_id
    return resolved


def _filter_supported_generation_params(params: dict[str, Any], generate_callable: Any) -> dict[str, Any]:
    try:
        signature = inspect.signature(generate_callable)
    except (TypeError, ValueError):
        return params

    if any(parameter.kind == inspect.Parameter.VAR_KEYWORD for parameter in signature.parameters.values()):
        return params

    supported = set(signature.parameters.keys())
    return {key: value for key, value in params.items() if key in supported}


def _apply_chat_template_for_generation(tokenizer: Any, messages: list[dict[str, str]], *, maximum_input_tokens: int | None = None) -> Any:
    apply_chat_template = getattr(tokenizer, "apply_chat_template", None)
    if not callable(apply_chat_template):
        raise RuntimeError(
            "Chat inference mode requires a tokenizer with apply_chat_template support."
        )

    base_kwargs: dict[str, Any] = {
        "tokenize": True,
        "add_generation_prompt": True,
        "return_tensors": "pt",
    }
    if maximum_input_tokens is not None:
        base_kwargs.update(truncation=True, max_length=maximum_input_tokens + 1)
    accepts_enable_thinking = _callable_accepts_keyword(apply_chat_template, "enable_thinking")
    attempts = (
        [
            {**base_kwargs, "return_dict": True, "enable_thinking": False},
            {**base_kwargs, "return_dict": True},
            {**base_kwargs, "enable_thinking": False},
            base_kwargs,
        ]
        if accepts_enable_thinking is not False
        else [
            {**base_kwargs, "return_dict": True},
            base_kwargs,
        ]
    )
    last_type_error: TypeError | None = None
    for kwargs in attempts:
        try:
            return apply_chat_template(messages, **kwargs)
        except TypeError as error:
            last_type_error = error

    if last_type_error is not None:
        raise last_type_error
    raise RuntimeError("Chat inference mode could not apply the tokenizer chat template.")


def _callable_accepts_keyword(callable_value: Any, keyword: str) -> bool | None:
    try:
        signature = inspect.signature(callable_value)
    except (TypeError, ValueError):
        return None

    if any(parameter.kind == inspect.Parameter.VAR_KEYWORD for parameter in signature.parameters.values()):
        return True
    return keyword in signature.parameters


def _resolve_model_kwargs(model_config: LocalModelConfig) -> dict[str, Any]:
    model_kwargs: dict[str, Any] = {}
    if model_config.device == "auto":
        model_kwargs["device_map"] = "auto"

    if not model_config.torchDtype or model_config.torchDtype == "auto":
        model_kwargs["torch_dtype"] = "auto"
    elif model_config.torchDtype:
        import torch

        dtype_mapping = {
            "float16": torch.float16,
            "bfloat16": torch.bfloat16,
            "float32": torch.float32,
        }
        model_kwargs["torch_dtype"] = dtype_mapping[model_config.torchDtype]

    return model_kwargs


def _attach_lora_adapter(model: Any, model_config: LocalModelConfig) -> Any:
    adapter_model_id = model_config.adapterModelId
    if not adapter_model_id:
        return model
    if not _is_module_available("peft"):
        raise GenerationRuntimeDependencyError(
            "LoRA inference is unavailable because the managed PEFT component is missing."
        )
    adapter_reference = _resolved_model_reference_for(adapter_model_id)
    try:
        from peft import PeftModel

        return PeftModel.from_pretrained(
            model,
            adapter_reference,
            is_trainable=False,
        )
    except GenerationRuntimeDependencyError:
        raise
    except Exception as error:
        raise GenerationModelLoadError(
            "The selected LoRA adapter could not be attached to its base model."
        ) from error


def _supports_manual_device_move(model: Any) -> bool:
    if getattr(model, "hf_device_map", None) is not None:
        return False
    if getattr(model, "quantization_config", None) is not None:
        return False
    return True


def _extract_pipeline_text(generation: Any) -> str:
    if not generation:
        raise RuntimeError("Model returned no generated text.")

    first = generation[0] if isinstance(generation, list) else generation
    if isinstance(first, dict):
        generated_text = str(first.get("generated_text", "")).strip()
        summary_text = str(first.get("summary_text", "")).strip()
        if generated_text:
            return generated_text
        if summary_text:
            return summary_text
    raise RuntimeError("Model returned an empty generation.")


def _is_usable_tensor_device(device: Any) -> bool:
    if device is None:
        return False

    normalized = str(device).strip().lower()
    if not normalized:
        return False

    return normalized not in {"disk", "meta"} and not normalized.startswith(("disk:", "meta:"))


def _select_device_map_input_device(device_map: Any) -> Any | None:
    if not isinstance(device_map, dict):
        return None

    usable_devices = [device for device in device_map.values() if _is_usable_tensor_device(device)]
    if not usable_devices:
        return None

    non_cpu_device = next((device for device in usable_devices if str(device).strip().lower() != "cpu"), None)
    return non_cpu_device if non_cpu_device is not None else usable_devices[0]


def _resolve_tokenized_input_device(model: Any) -> Any | None:
    device_map = getattr(model, "hf_device_map", None)
    if device_map is not None:
        return _select_device_map_input_device(device_map)

    model_device = getattr(model, "device", None)
    if _is_usable_tensor_device(model_device):
        return model_device

    return None


def _move_tokenized_inputs_to_model_device(tokenized: dict[str, Any], model: Any) -> dict[str, Any]:
    target_device = _resolve_tokenized_input_device(model)
    if target_device is None:
        return tokenized

    moved: dict[str, Any] = {}
    for key, value in tokenized.items():
        moved[key] = value.to(target_device) if hasattr(value, "to") else value
    return moved


def get_or_create_local_text_generator(
    config: ExampleGenerationConfig,
    on_memory_overflow: Callable[[dict[str, int]], None] | None = None,
    *,
    allow_offload: bool = False,
    _offload_recovery=ORDINARY_OFFLOAD,
    _original_setup=None,
) -> LocalTextGenerator:
    from .model_device_completion import OriginalGeneratorSetup
    if _original_setup is not None and type(_original_setup) is not OriginalGeneratorSetup:
        raise ValueError("The original generator setup receiver is invalid.")
    if _offload_recovery is not ORDINARY_OFFLOAD:
        try:
            if config.model.memoryMode != "offload-v1" or not allow_offload:
                raise OffloadAdmissionError()
            require_guarded_context(_offload_recovery)
        except OffloadAdmissionError:
            raise GenerationInsufficientResourcesError(
                "The optional low-memory profile has no qualified recovery owner."
            ) from None
    key = _generator_cache_key(config.model)

    with _GENERATOR_CACHE_LOCK:
        if config.model.memoryMode == "offload-v1":
            if _original_setup is not None:
                _original_setup.source_attempted()
            try:
                if not allow_offload:
                    raise OffloadAdmissionError()
                params = _resolve_generation_params(config)
                validate_offload_config(config.model, params)
                for cached_key, generator in _GENERATOR_CACHE.items():
                    if isinstance(generator, BoundedOffloadGenerator):
                        if cached_key[:8] != key or getattr(generator, "_recovery_context", ORDINARY_OFFLOAD) is not _offload_recovery:
                            raise OffloadAdmissionError()
                        generator.assert_reusable()
                        return generator.for_request(params)
                created = (BoundedOffloadGenerator(config.model, params) if _offload_recovery is ORDINARY_OFFLOAD
                           else BoundedOffloadGenerator(config.model, params, _recovery=_offload_recovery))
                _GENERATOR_CACHE[(*key, created._bundle.inventory.source_digest)] = created
                return created.for_request(params)
            except OffloadAdmissionError:
                raise GenerationInsufficientResourcesError(
                    "The optional low-memory profile could not be admitted. Check supported model settings and available resources; unload the model before retrying uncertain cleanup."
                ) from None
            except Exception:
                raise GenerationModelLoadError(
                    "The optional low-memory model could not be loaded safely."
                ) from None
        existing = _GENERATOR_CACHE.get(key)
        if existing:
            if _original_setup is not None:
                _original_setup.resident_return(existing)
            return existing

        if _original_setup is not None:
            # Before auto resolution, constructor, source or secondary lookup.
            _original_setup.source_attempted()
        if config.model.provider != "transformers":
            raise ValueError(f"Unsupported generation model provider: {config.model.provider}")

        try:
            generation_params = _resolve_generation_params(config)
            resolved_inference_mode = _resolve_auto_inference_mode(config.model)
            resolved_model_config = config.model.model_copy(update={"inferenceMode": resolved_inference_mode})
            key = _generator_cache_key(resolved_model_config)
            existing_after_resolution = _GENERATOR_CACHE.get(key)
            if existing_after_resolution:
                return existing_after_resolution

            memory_overflow = _ensure_model_load_resources(resolved_model_config)
            if memory_overflow is not None and on_memory_overflow is not None:
                on_memory_overflow(memory_overflow)
            print(
                json.dumps(
                    {
                        "event": "runtime.generation_model.loading",
                        "provider": "transformers",
                        "inferenceMode": resolved_inference_mode,
                    }
                ),
                flush=True,
            )
            if resolved_inference_mode == "text2text":
                created: LocalTextGenerator = observe_dataset_generation_source("text2text-constructor", TransformersText2TextGenerator,
                    resolved_model_config,
                    generation_params,
                )
            elif resolved_inference_mode == "causal":
                created = observe_dataset_generation_source("causal-constructor", TransformersCausalGenerator, resolved_model_config, generation_params)
            elif resolved_inference_mode == "chat":
                created = observe_dataset_generation_source("chat-constructor", TransformersChatGenerator, resolved_model_config, generation_params)
            else:
                raise ValueError(f"Unsupported inference mode: {resolved_inference_mode}")
        except (
            GenerationModelLoadError,
            GenerationInsufficientResourcesError,
            GenerationRuntimeDependencyError,
        ):
            raise
        except Exception as error:
            raise GenerationModelLoadError(
                "The selected generation model could not be loaded by the local runtime."
            ) from error

        _GENERATOR_CACHE[key] = created
        return created


def _describe_loaded_generation_models_unlocked() -> list[dict[str, str | None]]:
    return [
        {
            "provider": provider,
            "modelId": model_id,
            "inferenceMode": generator._bundle.inference_mode if isinstance(generator, BoundedOffloadGenerator) else inference_mode,
            "device": device,
            "torchDtype": torch_dtype,
            "adapterModelId": adapter_model_id,
            "adapterRevision": adapter_revision,
            **({"memoryMode": "offload-v1"} if key[7] == "offload-v1" else {}),
        }
        for key, generator in _GENERATOR_CACHE.items()
        for (
            provider,
            model_id,
            inference_mode,
            device,
            torch_dtype,
            adapter_model_id,
            adapter_revision,
        ) in (key[:7],)
        if not isinstance(generator, BoundedOffloadGenerator) or not generator._closed
    ]


def describe_loaded_generation_models() -> list[dict[str, str | None]]:
    if not _GENERATOR_CACHE_LOCK.acquire(blocking=False):
        # Model construction holds this lock to prevent duplicate multi-gigabyte
        # loads. Runtime status must remain responsive while that work proceeds.
        return []
    try:
        return _describe_loaded_generation_models_unlocked()
    finally:
        _GENERATOR_CACHE_LOCK.release()


def unload_generation_models() -> list[dict[str, str | None]]:
    with _GENERATOR_CACHE_LOCK:
        unloaded = _describe_loaded_generation_models_unlocked()
        for generator in _GENERATOR_CACHE.values():
            if isinstance(generator, BoundedOffloadGenerator):
                generator.close()
        # Release the loop's last Standard owner before collection/cache release.
        generator = None
        retry_retained_offload_cleanup()
        _GENERATOR_CACHE.clear()
    gc.collect()
    try:
        import torch

        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:
        pass
    return unloaded
