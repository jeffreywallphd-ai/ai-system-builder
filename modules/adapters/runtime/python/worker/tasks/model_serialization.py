from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .ordinary_training_output import (observe_ordinary_training_save, read_ordinary_training_text,
    write_ordinary_training_text, read_ordinary_training_bytes, write_ordinary_training_bytes)

DEFAULT_MAX_SHARD_SIZE = "2GB"


def _processor_save_kind(kind: str) -> str:
    # Trusted worker call-site selection only. Validate before any file/model IO.
    if type(kind) is not str or kind not in ("tokenizer", "image"):
        raise ValueError("Unsupported local training processor serializer.")
    return "tokenizer-save" if kind == "tokenizer" else "image-processor-save"


def _copy_text_file(source: Path, destination: Path) -> None:
    if source.exists() and source.is_file():
        write_ordinary_training_text(destination, read_ordinary_training_text(source))


def _copy_if_exists(source_dir: Path, destination_dir: Path, file_name: str) -> None:
    source = source_dir / file_name
    if source.exists() and source.is_file():
        destination = destination_dir / file_name
        write_ordinary_training_bytes(destination, read_ordinary_training_bytes(source))


def save_full_model_pretrained(model: Any, tokenizer: Any, output_dir: Path, max_shard_size: str | None = None, *, processor_kind: str = "tokenizer") -> dict[str, Any]:
    processor_save = _processor_save_kind(processor_kind)
    output_dir.mkdir(parents=True, exist_ok=True)
    shard_size = max_shard_size or DEFAULT_MAX_SHARD_SIZE

    observe_ordinary_training_save("model-save", model.save_pretrained, str(output_dir), safe_serialization=True, max_shard_size=shard_size)
    if tokenizer is not None:
        observe_ordinary_training_save(processor_save, tokenizer.save_pretrained, str(output_dir))

    index_file = output_dir / "model.safetensors.index.json"
    safetensors_files = sorted(path.name for path in output_dir.glob("*.safetensors"))
    serialization_format = "sharded-safetensors" if index_file.exists() else "safetensors"

    return {
        "serializationFormat": serialization_format,
        "safetensorsFiles": safetensors_files,
        "indexFile": str(index_file) if index_file.exists() else None,
        "maxShardSize": shard_size,
    }


def _write_adapter_base_model_association(
    output_dir: Path,
    base_model_id: str,
) -> None:
    root = output_dir.resolve(strict=True)
    config_path = (root / "adapter_config.json").resolve(strict=True)
    try:
        config_path.relative_to(root)
    except ValueError as error:
        raise RuntimeError("Adapter configuration escaped its output directory.") from error
    config_payload = json.loads(read_ordinary_training_text(config_path))
    if not isinstance(config_payload, dict):
        raise RuntimeError("Adapter configuration must be a JSON object.")
    config_payload["base_model_name_or_path"] = base_model_id
    write_ordinary_training_text(config_path, json.dumps(config_payload, indent=2, ensure_ascii=False))


def save_adapter_pretrained(
    peft_model: Any,
    tokenizer: Any,
    output_dir: Path,
    *,
    base_model_id: str | None = None,
    processor_kind: str = "tokenizer",
) -> dict[str, Any]:
    processor_save = _processor_save_kind(processor_kind)
    output_dir.mkdir(parents=True, exist_ok=True)
    observe_ordinary_training_save("model-save", peft_model.save_pretrained, str(output_dir), safe_serialization=True)
    if tokenizer is not None:
        observe_ordinary_training_save(processor_save, tokenizer.save_pretrained, str(output_dir))

    _copy_if_exists(output_dir, output_dir, "adapter_config.json")
    _copy_if_exists(output_dir, output_dir, "adapter_model.safetensors")
    if base_model_id:
        _write_adapter_base_model_association(output_dir, base_model_id)

    return {
        "serializationFormat": "adapter-safetensors",
        "adapterConfigPath": str(output_dir / "adapter_config.json") if (output_dir / "adapter_config.json").exists() else None,
        "adapterModelPath": str(output_dir / "adapter_model.safetensors") if (output_dir / "adapter_model.safetensors").exists() else None,
    }


def write_serialization_manifest(output_dir: Path, payload: dict[str, Any]) -> str:
    path = output_dir / "serialization_manifest.json"
    write_ordinary_training_text(path, json.dumps(payload, indent=2, ensure_ascii=False))
    return str(path)
