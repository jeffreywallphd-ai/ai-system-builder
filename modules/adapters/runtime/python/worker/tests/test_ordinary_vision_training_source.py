"""Source/data ownership checks with actual tiny files and inert model factories."""
from contextlib import ExitStack
import gc
from importlib import import_module
import json
from pathlib import Path
import tempfile
from threading import Thread
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import weakref

import pyarrow as arrow
import pyarrow.parquet as parquet
from PIL import Image

from ..tasks import ordinary_training_source as source
from ..tasks import ordinary_vision_training_source as vision_source
from ..tasks import train_model_multimodal as vision
from .test_ordinary_vision_training_pipeline import sdk_fixture, request


def journey(payload, sdk, *, reference=None, other_model=False, skip_image=False):
    bundle = source.observe_ordinary_training_source("vision-manifest-load", vision.load_manifest_bundle, payload)
    reference = reference or payload.baseModel.localPath
    processor = source.observe_ordinary_training_source("vision-processor-load", sdk.sdk.AutoImageProcessor.from_pretrained, reference)
    model = source.observe_ordinary_training_source("vision-model-load", sdk.factories[0].from_pretrained,
        reference + ".other" if other_model else reference,
        num_labels=1, id2label={0: "cat"}, label2id={"cat": 0}, ignore_mismatched_sizes=True)
    if not skip_image:
        dataset = vision._ClassificationImageDataset(bundle.train_rows, processor, {"cat": 0}, {})
        batch = dataset[0]
        assert batch["labels"].value == 0
    return bundle, processor, model


class OriginalVisionSourceTests(unittest.TestCase):
    def setUp(self):
        parent = (Path.cwd() / ".local-codex/t").resolve(); parent.mkdir(parents=True, exist_ok=True)
        self.temporary = tempfile.TemporaryDirectory(dir=parent)
        self.root = Path(self.temporary.name).resolve(); self.assertTrue(self.root.is_relative_to(parent))
        def cleanup():
            self.assertEqual(self.root.resolve(strict=True), self.root)
            self.assertTrue(self.root.is_relative_to(parent)); self.temporary.cleanup()
        self.addCleanup(cleanup)

    def test_original_local_source_and_closed_png_marker_confirm_only_after_exit_and_release_receivers(self):
        payload = request(self.root)
        with sdk_fixture() as sdk:
            with source.ordinary_training_source_scope() as scope:
                values = journey(payload, sdk)
                references = [weakref.ref(value) for value in values]
                self.assertFalse(scope.source_confirmed)
                self.assertEqual(scope._vision.images, 1)
            self.assertTrue(scope.source_confirmed)
            self.assertEqual(scope._records, []); self.assertFalse(scope._vision.pending)
            del values; gc.collect()
            self.assertTrue(all(reference() is None for reference in references))
            for image in sdk.images:
                with self.assertRaises(ValueError): image.getpixel((0, 0))

    def test_original_manifest_formats_preserve_eager_rows_with_real_json_csv_and_parquet(self):
        payload = request(self.root)
        row = {"image": "image.png", "label": "cat"}
        for fmt in ("jsonl", "json", "csv", "parquet"):
            with self.subTest(fmt=fmt):
                target = self.root / ("manifest." + fmt)
                if fmt == "parquet": parquet.write_table(arrow.Table.from_pylist([row]), target)
                else: target.write_text("image,label\nimage.png,cat\n" if fmt == "csv" else
                    json.dumps([row]) if fmt == "json" else json.dumps(row) + "\n", encoding="utf-8")
                payload.datasets[0].path, payload.datasets[0].format = str(target), fmt
                with sdk_fixture() as sdk, source.ordinary_training_source_scope() as scope:
                    values = journey(payload, sdk)
                self.assertTrue(scope.source_confirmed)
                self.assertEqual(values[0].train_rows[0]["label"], "cat")

    def test_directory_and_partition_parquet_keep_legacy_rows_but_no_owned_manifest_fact(self):
        payload = request(self.root)
        for dirname in ("dataset", "category=cat"):
            directory = self.root / dirname; directory.mkdir()
            target = directory / "part.parquet"
            parquet.write_table(arrow.table({"image": ["image.png"], "label": ["cat"]}), target)
            payload.datasets[0].format = "parquet"
            payload.datasets[0].path = str(directory if dirname == "dataset" else target)
            with sdk_fixture() as sdk, source.ordinary_training_source_scope() as scope:
                values = journey(payload, sdk, skip_image=True)
            self.assertEqual(values[0].train_rows[0]["label"], "cat")
            self.assertFalse(scope.source_confirmed)

    def test_remote_mismatched_and_missing_image_profiles_preserve_calls_but_remain_unknown(self):
        payload = request(self.root)
        for changes in ({"reference": "synthetic/remote"}, {"other_model": True}, {"skip_image": True}):
            with self.subTest(changes=changes), sdk_fixture() as sdk, source.ordinary_training_source_scope() as scope:
                journey(payload, sdk, **changes)
            self.assertFalse(scope.source_confirmed)
            self.assertEqual(sdk.calls, ["processor-load", "model-load"])

    def test_changed_processor_sdk_and_decoder_methods_do_not_gain_source_confirmation(self):
        payload = request(self.root)
        for mode in ("processor", "sdk", "decoder", "copy-close"):
            with self.subTest(mode=mode), sdk_fixture() as sdk, ExitStack() as stack:
                if mode == "sdk": stack.enter_context(patch.object(vision_source, "_sdk", side_effect=ValueError("Unknown SDK")))
                elif mode == "decoder": stack.enter_context(patch.object(Image, "open", wraps=Image.open))
                elif mode == "copy-close": stack.enter_context(patch.object(Image.Image, "close", lambda image: None))
                with source.ordinary_training_source_scope() as scope:
                    journey(payload, sdk)
                    if mode == "processor":
                        sdk.Processor.preprocess = lambda self, **kwargs: {}
                self.assertFalse(scope.source_confirmed)
                # The deliberately broken closer exists only in this tiny fixture.
                if mode == "copy-close":
                    stack.close()
                    for image in sdk.images: Image.Image.close(image)

    def test_unknown_image_pointer_and_shadow_method_do_not_qualify_even_when_original_closer_runs(self):
        payload = request(self.root)
        for mode in ("pointer", "shadow"):
            with self.subTest(mode=mode), sdk_fixture() as sdk:
                original = sdk.Processor.preprocess
                def preprocess(self, **kwargs):
                    result = original(self, **kwargs)
                    if mode == "pointer": kwargs["images"]._fp = object()
                    else: kwargs["images"].close = lambda: None
                    return result
                sdk.Processor.preprocess = preprocess
                with source.ordinary_training_source_scope() as scope: journey(payload, sdk)
                self.assertFalse(scope.source_confirmed)

    def test_original_source_order_pending_bound_foreign_entry_and_duplicate_are_not_status_proof(self):
        payload = request(self.root)
        with sdk_fixture() as sdk, source.ordinary_training_source_scope() as empty:
            pass
        self.assertFalse(empty.source_confirmed)
        for mode in ("duplicate", "foreign", "pending-bound"):
            with self.subTest(mode=mode), sdk_fixture() as sdk, source.ordinary_training_source_scope() as scope:
                journey(payload, sdk)
                if mode == "duplicate": journey(payload, sdk)
                elif mode == "foreign":
                    worker = Thread(target=lambda: scope.call("vision-manifest-load", vision.load_manifest_bundle, payload))
                    worker.start(); worker.join(3); self.assertFalse(worker.is_alive())
                else:
                    resources = [scope._vision.input("image") for _ in range(65)]
                    self.assertTrue(all(value is not None for value in resources[:64])); self.assertIsNone(resources[-1])
            self.assertFalse(scope.source_confirmed)

    def test_batch_inspection_is_bounded_passive_and_never_copies_or_moves_cpu_results(self):
        payload = request(self.root)
        for kind in ("valid", "cyclic", "large", "unknown", "alias-drift"):
            with self.subTest(kind=kind), sdk_fixture() as sdk, source.ordinary_training_source_scope() as scope:
                journey(payload, sdk)
                batch = {"pixels": sdk.torch.Tensor([1, 2])}
                if kind == "cyclic": batch["cycle"] = batch
                elif kind == "large": batch["too_many"] = [None] * 257
                elif kind == "unknown": batch["unknown"] = object()
                self.assertIs(vision_source.observe_vision_batch(batch), batch)
                self.assertEqual(batch["pixels"].device.type, "cpu")
                if kind == "alias-drift": sdk.torch.Tensor = object
            self.assertEqual(scope.source_confirmed, kind == "valid")

    def test_actual_closed_sdk_resolver_binds_all_three_factories_and_rejects_alias_or_version_changes(self):
        payload = request(self.root)
        with sdk_fixture() as sdk:
            modules = {"transformers": sdk.sdk,
                "transformers.models.auto.image_processing_auto": SimpleNamespace(AutoImageProcessor=sdk.sdk.AutoImageProcessor),
                "transformers.models.auto.modeling_auto": SimpleNamespace(**{factory.__name__: factory for factory in sdk.factories}),
                "transformers.models.auto.auto_factory": SimpleNamespace(_BaseAutoModelClass=sdk.BaseAutoModel),
                "transformers.image_processing_base": SimpleNamespace(ImageProcessingMixin=sdk.Processor),
                "transformers.modeling_utils": SimpleNamespace(PreTrainedModel=sdk.Model)}
            # Keep the real finite resolver; only supplier module boundaries are inert.
            with patch.object(vision_source, "_sdk", _ACTUAL_SDK), patch.object(vision_source, "import_module",
                    side_effect=lambda name: modules[name] if name in modules else import_module(name)):
                with source.ordinary_training_source_scope() as scope: journey(payload, sdk)
                self.assertTrue(scope.source_confirmed)
                modules["transformers.models.auto.modeling_auto"].AutoModelForImageClassification = object()
                with source.ordinary_training_source_scope() as changed: journey(payload, sdk)
                self.assertFalse(changed.source_confirmed)
                with patch.object(vision_source, "version", return_value="unknown"):
                    with source.ordinary_training_source_scope() as unsupported: journey(payload, sdk)
                self.assertFalse(unsupported.source_confirmed)


_ACTUAL_SDK = vision_source._sdk

if __name__ == "__main__": unittest.main()
