from __future__ import annotations

import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from modules.adapters.runtime.python.worker.tasks.model_serialization import save_adapter_pretrained, save_full_model_pretrained, write_serialization_manifest
from modules.adapters.runtime.python.worker.tasks import ordinary_training_output as output


class _FakeModel:
    def save_pretrained(self, output: str, safe_serialization: bool = True, max_shard_size: str | None = None):
        out = Path(output)
        out.mkdir(parents=True, exist_ok=True)
        if max_shard_size == "1KB":
            (out / "model-00001-of-00002.safetensors").write_bytes(b"a")
            (out / "model-00002-of-00002.safetensors").write_bytes(b"b")
            (out / "model.safetensors.index.json").write_text('{"weight_map": {"x": "model-00001-of-00002.safetensors"}}', encoding="utf-8")
        else:
            (out / "model.safetensors").write_bytes(b"a")
        (out / "config.json").write_text("{}", encoding="utf-8")


class _FakeAdapterModel:
    def save_pretrained(self, output: str, safe_serialization: bool = True):
        out = Path(output)
        out.mkdir(parents=True, exist_ok=True)
        (out / "adapter_model.safetensors").write_bytes(b"adapter")
        (out / "adapter_config.json").write_text(
            '{"base_model_name_or_path":"C:/private/cache/snapshot"}',
            encoding="utf-8",
        )


class _FakeTokenizer:
    def save_pretrained(self, output: str):
        out = Path(output)
        out.mkdir(parents=True, exist_ok=True)
        (out / "tokenizer.json").write_text("{}", encoding="utf-8")


class _FakeImageProcessor:
    def save_pretrained(self, directory):
        path = Path(directory) / "preprocessor_config.json"
        path.write_text("{}", encoding="utf-8")
        return [str(path)]


class ModelSerializationTests(unittest.TestCase):
    def test_original_image_processor_profile_preserves_full_and_adapter_files(self):
        def sdk(kind, operation):
            receiver = operation.__self__; function = type(receiver).save_pretrained
            return receiver, function, ((type(receiver), "save_pretrained", function),)
        for adapter in (False, True):
            with self.subTest(adapter=adapter), tempfile.TemporaryDirectory() as directory, patch.object(output, "_sdk", sdk):
                root = Path(directory)
                with output.ordinary_training_output_scope() as scope:
                    if adapter:
                        result = save_adapter_pretrained(_FakeAdapterModel(), _FakeImageProcessor(), root, base_model_id="org/base", processor_kind="image")
                    else:
                        result = save_full_model_pretrained(_FakeModel(), _FakeImageProcessor(), root, processor_kind="image")
                    self.assertTrue((root / "preprocessor_config.json").is_file()); self.assertFalse(scope.output_confirmed)
                self.assertTrue(scope.output_confirmed)
                self.assertEqual(result["serializationFormat"], "adapter-safetensors" if adapter else "safetensors")
                if adapter: self.assertEqual(json.loads((root / "adapter_config.json").read_text())["base_model_name_or_path"], "org/base")

    def test_unknown_processor_kind_refuses_before_creating_files_or_calling_model(self):
        class Active:
            def __eq__(self, other): raise AssertionError("Do not inspect active kind")
        for kind in ("unknown", False, [], Active()):
            with self.subTest(kind=type(kind).__name__), tempfile.TemporaryDirectory() as directory:
                destination = Path(directory) / "not-created"
                with patch.object(_FakeModel, "save_pretrained", side_effect=AssertionError("No model effect")):
                    with self.assertRaises(ValueError): save_full_model_pretrained(_FakeModel(), _FakeTokenizer(), destination, processor_kind=kind)
                with patch.object(_FakeAdapterModel, "save_pretrained", side_effect=AssertionError("No adapter effect")):
                    with self.assertRaises(ValueError): save_adapter_pretrained(_FakeAdapterModel(), _FakeTokenizer(), destination, processor_kind=kind)
                self.assertFalse(destination.exists())

    def test_optional_output_scope_spans_full_and_adapter_serialization_and_manifest(self):
        class ReturningTokenizer(_FakeTokenizer):
            def save_pretrained(self, directory):
                super().save_pretrained(directory)
                return (str(Path(directory) / "tokenizer.json"),)
        def sdk(kind, operation):
            receiver = operation.__self__; function = type(receiver).save_pretrained
            return receiver, function, ((type(receiver), "save_pretrained", function),)
        for adapter in (False, True):
            with self.subTest(adapter=adapter), tempfile.TemporaryDirectory() as directory, patch.object(output, "_sdk", sdk):
                path = Path(directory)
                with output.ordinary_training_output_scope() as scope:
                    result = (save_adapter_pretrained(_FakeAdapterModel(), ReturningTokenizer(), path, base_model_id="org/base")
                        if adapter else save_full_model_pretrained(_FakeModel(), ReturningTokenizer(), path, max_shard_size="1KB"))
                    manifest = write_serialization_manifest(path, {"serialization": result})
                    self.assertTrue(Path(manifest).is_file())
                    self.assertEqual(scope._pending, set())
                    self.assertFalse(scope.output_confirmed)
                self.assertTrue(scope.output_confirmed)
                if adapter:
                    self.assertEqual(json.loads((path / "adapter_config.json").read_text())["base_model_name_or_path"], "org/base")
                    self.assertEqual(scope._files, 7)
                else:
                    self.assertTrue((path / "model.safetensors.index.json").is_file())
                    self.assertEqual(scope._files, 1)

    def test_save_full_model_writes_sharded_index(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            tmp_path = Path(directory)
            result = save_full_model_pretrained(_FakeModel(), _FakeTokenizer(), tmp_path, max_shard_size="1KB")
            self.assertEqual(result["serializationFormat"], "sharded-safetensors")
            self.assertTrue((tmp_path / "model.safetensors.index.json").exists())

    def test_save_adapter_writes_adapter_files(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            tmp_path = Path(directory)
            result = save_adapter_pretrained(
                _FakeAdapterModel(), _FakeTokenizer(), tmp_path, base_model_id="org/base",
            )
            self.assertEqual(result["serializationFormat"], "adapter-safetensors")
            self.assertTrue((tmp_path / "adapter_model.safetensors").exists())
            self.assertTrue((tmp_path / "adapter_config.json").exists())
            config = json.loads((tmp_path / "adapter_config.json").read_text(encoding="utf-8"))
            self.assertEqual(config["base_model_name_or_path"], "org/base")
            self.assertNotIn("private", json.dumps(config))


if __name__ == "__main__":
    unittest.main()
