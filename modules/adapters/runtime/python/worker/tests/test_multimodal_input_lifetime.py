"""Tiny real codecs/files, inert tensor/model interfaces; no model execution."""
import io
from pathlib import Path
import sys
import tempfile
from threading import Event, Thread
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image
import pyarrow as arrow
import pyarrow.parquet as parquet

from ..tasks import train_model_multimodal as vision
from ..models import TrainModelTaskRequest


class Tensor:
    def __init__(self, value): self.value = np.asarray(value)
    def squeeze(self, axis): return Tensor(np.squeeze(self.value, axis))
    def permute(self, *axes): return Tensor(np.transpose(self.value, axes))


class MultimodalInputLifetimeTests(unittest.TestCase):
    def setUp(self):
        parent = (Path.cwd() / ".local-codex/t").resolve()
        self.assertTrue(parent.is_relative_to(Path.cwd().resolve()))
        parent.mkdir(parents=True, exist_ok=True)
        temporary = tempfile.TemporaryDirectory(dir=parent)
        self.root = Path(temporary.name).resolve()
        self.assertTrue(self.root.is_relative_to(parent))
        def cleanup():
            self.assertEqual(self.root.resolve(strict=True), self.root)
            self.assertTrue(self.root.is_relative_to(parent)); temporary.cleanup()
        self.addCleanup(cleanup)
        self.image_path, self.mask_path = self.root / "image.png", self.root / "mask.png"
        image = Image.new("RGB", (2, 2), (17, 34, 51))
        try: image.save(self.image_path)
        finally: image.close()
        mask = Image.new("P", (2, 2)); mask.putdata([0, 1, 1, 0])
        try: mask.save(self.mask_path)
        finally: mask.close()
        self.paths = {"image.synthetic": self.image_path, "mask.synthetic": self.mask_path}
        self.row = {"_datasetPath": str(self.root / "manifest.jsonl"), "imageArtifactId": "image.synthetic",
            "maskArtifactId": "mask.synthetic", "label": "cat", "caption": "Synthetic caption",
            "boxes": [{"label": "cat", "bbox": [0, 0, 2, 2]}]}
        self.streams, self.decoded, self.images, self.masks = [], [], [], []
        self.torch = ModuleType("torch")
        self.torch.long = "long"
        self.torch.tensor = lambda value, **options: Tensor(value)
        self.torch.from_numpy = Tensor

    def tracked_decoder(self, original):
        def decode(stream, *args, **kwargs):
            self.assertIsInstance(stream, io.IOBase, "The getter must own the original binary input stream")
            self.streams.append(stream)
            image = original(stream, *args, **kwargs); self.decoded.append(image)
            return image
        return decode

    def processor(self, *, images, segmentation_maps=None, annotations=None, **options):
        self.images.append(images)
        self.assertEqual(images.mode, "RGB")
        result = {"pixel_values": Tensor(np.asarray(images)[None, ...].copy())}
        if segmentation_maps is not None:
            self.masks.append(segmentation_maps); self.assertEqual(segmentation_maps.mode, "P")
            result["labels"] = Tensor(np.asarray(segmentation_maps)[None, ...].copy())
        if annotations is not None:
            self.assertEqual(annotations["annotations"][0]["category_id"], 0)
            result["labels"] = [Tensor([0])]
        return result

    def dataset(self, kind, processor=None, tokenizer=None):
        processor = processor or self.processor
        if kind == "classification": return vision._ClassificationImageDataset([self.row], processor, {"cat": 0}, self.paths)
        if kind == "detection": return vision._DetectionImageDataset([self.row], processor, {"cat": 0}, self.paths)
        if kind == "segmentation": return vision._SegmentationImageDataset([self.row], processor, {"cat": 0}, self.paths)
        return vision._DiffusionLoraDataset([self.row], tokenizer or self.tokenizer(), 4, self.paths)

    def tokenizer(self, fail=False):
        def encode(text, **options):
            self.assertEqual(text, "Synthetic caption"); self.assertEqual(options["max_length"], 3)
            if fail: raise RuntimeError("Synthetic tokenizer failure")
            return SimpleNamespace(input_ids=Tensor([[1, 2, 0]]))
        class Tokenizer:
            model_max_length = 3
            def __call__(self, text, **options): return encode(text, **options)
        return Tokenizer()

    def assert_owned_inputs_closed(self):
        self.assertTrue(self.streams)
        self.assertTrue(all(stream.closed for stream in self.streams))
        for image in self.decoded + self.images + self.masks:
            with self.assertRaises(ValueError): image.getpixel((0, 0))

    def test_all_recipes_preserve_pixels_masks_labels_and_eager_tensors_after_inputs_close(self):
        for kind in ("classification", "detection", "segmentation", "diffusion"):
            with self.subTest(kind=kind), patch.dict(sys.modules, {"torch": self.torch}), patch.object(Image, "open", self.tracked_decoder(Image.open)):
                value = self.dataset(kind)[0]
                if kind == "diffusion":
                    self.assertEqual(value["pixel_values"].value.shape, (3, 4, 4))
                    self.assertAlmostEqual(float(value["pixel_values"].value[0, 0, 0]), 17 / 127.5 - 1, places=6)
                    np.testing.assert_array_equal(value["input_ids"].value, [1, 2, 0])
                else:
                    np.testing.assert_array_equal(value["pixel_values"].value[0, 0], [17, 34, 51])
                    if kind == "classification": self.assertEqual(value["labels"].value, 0)
                    if kind == "segmentation": np.testing.assert_array_equal(value["labels"].value, [[0, 1], [1, 0]])
                self.assert_owned_inputs_closed()

    def test_processor_and_tokenizer_failures_close_every_input_and_decoded_copy(self):
        def fail(**options):
            self.images.append(options["images"])
            if "segmentation_maps" in options: self.masks.append(options["segmentation_maps"])
            raise RuntimeError("Synthetic processor failure")
        for kind in ("classification", "detection", "segmentation", "diffusion"):
            with self.subTest(kind=kind), patch.dict(sys.modules, {"torch": self.torch}), patch.object(Image, "open", self.tracked_decoder(Image.open)):
                with self.assertRaises(RuntimeError): self.dataset(kind, processor=fail, tokenizer=self.tokenizer(True))[0]
                self.assert_owned_inputs_closed()

    def test_decoder_convert_and_resize_failures_close_owned_streams_and_prior_images(self):
        for stage in ("decode", "convert", "resize"):
            original_open, original_convert = Image.open, Image.Image.convert
            def decode(stream, *args, **options):
                self.assertIsInstance(stream, io.IOBase); self.streams.append(stream)
                if stage == "decode": raise RuntimeError("Synthetic decoder failure")
                image = original_open(stream, *args, **options); self.decoded.append(image); return image
            def convert(image, *args, **options):
                if stage == "convert": raise RuntimeError("Synthetic conversion failure")
                value = original_convert(image, *args, **options); self.images.append(value); return value
            with self.subTest(stage=stage), patch.dict(sys.modules, {"torch": self.torch}), patch.object(Image, "open", decode), patch.object(Image.Image, "convert", convert), patch.object(Image.Image, "resize", side_effect=RuntimeError("Synthetic resize failure")):
                with self.assertRaises(RuntimeError): self.dataset("diffusion")[0]
                self.assert_owned_inputs_closed()

    def test_a_held_processor_keeps_its_image_alive_and_closes_before_publishing_the_batch(self):
        entered, release, values, failures = Event(), Event(), [], []
        def process(**options):
            self.images.append(options["images"]); entered.set()
            if not release.wait(3): raise RuntimeError("Synthetic bounded wait expired")
            return self.processor(**options)
        def run():
            try: values.append(self.dataset("classification", processor=process)[0])
            except BaseException as error: failures.append(type(error).__name__)
        with patch.dict(sys.modules, {"torch": self.torch}), patch.object(Image, "open", self.tracked_decoder(Image.open)):
            worker = Thread(target=run); worker.start()
            try:
                self.assertTrue(entered.wait(3)); self.assertEqual(values, [])
                self.assertEqual(self.images[-1].getpixel((0, 0)), (17, 34, 51))
            finally: release.set(); worker.join(timeout=3)
            self.assertFalse(worker.is_alive()); self.assertEqual(failures, []); self.assertEqual(len(values), 1)
            self.assert_owned_inputs_closed()

    def test_copy_close_failure_propagates_and_still_closes_decoder_and_original_file(self):
        closed = []
        class Copy:
            def close(self): closed.append("copy"); raise RuntimeError("Synthetic copy closure failure")
        class Decoder:
            def convert(self, mode): return Copy()
            def close(self): closed.append("decoder")
        def decode(stream): self.streams.append(stream); return Decoder()
        with patch.object(Image, "open", decode):
            with self.assertRaises(RuntimeError):
                with vision._open_training_image(self.image_path): pass
        self.assertEqual(closed, ["copy", "decoder"])
        self.assertTrue(all(stream.closed for stream in self.streams))

    def test_diffusion_closes_both_rgb_and_resized_copies_and_aliases_close_once(self):
        original_convert, original_resize = Image.Image.convert, Image.Image.resize
        copies = []
        def convert(image, *args, **options):
            value = original_convert(image, *args, **options); copies.append(value); return value
        def resize(image, *args, **options):
            value = original_resize(image, *args, **options); copies.append(value); return value
        with patch.dict(sys.modules, {"torch": self.torch}), patch.object(Image, "open", self.tracked_decoder(Image.open)), patch.object(Image.Image, "convert", convert), patch.object(Image.Image, "resize", resize):
            self.dataset("diffusion")[0]
        self.assertGreaterEqual(len(copies), 2)
        for image in copies:
            with self.assertRaises(ValueError): image.getpixel((0, 0))
        self.assert_owned_inputs_closed()
        class Alias:
            closes = 0
            def convert(self, mode): return self
            def resize(self, size): return self
            def close(self): self.closes += 1
        alias, streams = Alias(), []
        def decode(stream): streams.append(stream); return alias
        with patch.object(Image, "open", decode):
            with vision._open_training_image(self.image_path, size=(4, 4)) as result: self.assertIs(result, alias)
        self.assertEqual(alias.closes, 1); self.assertTrue(streams[0].closed)

    def test_failed_mask_open_closes_the_already_opened_image_and_both_files(self):
        original = Image.open
        def decode(stream, *args, **options):
            self.assertIsInstance(stream, io.IOBase); self.streams.append(stream)
            if Path(stream.name) == self.mask_path: raise RuntimeError("Synthetic mask failure")
            image = original(stream, *args, **options); self.decoded.append(image); return image
        with patch.object(Image, "open", decode):
            with self.assertRaises(RuntimeError): self.dataset("segmentation")[0]
        self.assertEqual(len(self.streams), 2); self.assert_owned_inputs_closed()

    def test_parquet_rows_are_eagerly_copied_before_the_owned_stream_closes(self):
        path = self.root / "manifest.parquet"
        expected = [{"imageArtifactId": "image.synthetic", "label": "cat"}, {"imageArtifactId": "image.synthetic", "label": "dog"}]
        parquet.write_table(arrow.Table.from_pylist(expected), path)
        original_open, streams = Path.open, []
        def opened(current, *args, **options):
            stream = original_open(current, *args, **options)
            if current == path: streams.append(stream)
            return stream
        with patch.object(Path, "open", opened): self.assertEqual(vision._read_rows(path, "parquet"), expected)
        self.assertEqual(len(streams), 1); self.assertTrue(streams[0].closed)

    def test_parquet_read_and_conversion_failures_close_the_original_stream(self):
        path = self.root / "failed.parquet"; path.write_bytes(b"Synthetic")
        for stage in ("read", "convert"):
            streams = []
            class Table:
                def to_pylist(self):
                    self_stream = streams[0]
                    if self_stream.closed: raise AssertionError("Rows must be decoded inside the original frame")
                    raise RuntimeError("Synthetic conversion failure")
            def read(stream):
                self.assertIsInstance(stream, io.IOBase); streams.append(stream)
                self.assertFalse(stream.closed)
                if stage == "read": raise RuntimeError("Synthetic Parquet failure")
                return Table()
            with self.subTest(stage=stage), patch.object(parquet, "read_table", read):
                with self.assertRaises(RuntimeError): vision._read_rows(path, "parquet")
            self.assertEqual(len(streams), 1); self.assertTrue(streams[0].closed)

    def test_existing_parquet_directory_rows_and_manifest_loading_remain_supported(self):
        directory = self.root / "dataset"
        directory.mkdir()
        for number, label in enumerate(("cat", "dog")):
            parquet.write_table(arrow.Table.from_pylist([{"imageArtifactId": "image.synthetic", "label": label}]), directory / f"part-{number}.parquet")
        expected = parquet.read_table(directory).to_pylist()
        self.assertEqual(vision._read_rows(directory, "parquet"), expected)
        request = TrainModelTaskRequest.model_validate({"trainingTask": "vision-classification", "baseModel": {"modelId": "synthetic/base"},
            "datasets": [{"artifactId": "dataset.synthetic", "splitRole": "train", "path": str(directory), "format": "parquet"}],
            "method": "full-finetune", "commonParameters": {}, "advancedParameters": {}, "output": {"outputModelName": "Synthetic"}})
        bundle = vision.load_manifest_bundle(request)
        self.assertEqual(bundle.train_rows, [{**row, "_datasetPath": str(directory)} for row in expected])
        self.assertEqual(bundle.validation_rows, [])

    def test_partition_style_paths_keep_original_sdk_path_semantics(self):
        directory = self.root / "split=test"
        directory.mkdir(); path = directory / "part.parquet"
        parquet.write_table(arrow.Table.from_pylist([{"imageArtifactId": "image.synthetic", "label": "cat"}]), path)
        expected = parquet.read_table(path).to_pylist()
        with patch.object(parquet, "read_table", wraps=parquet.read_table) as reader:
            self.assertEqual(vision._read_rows(path, "parquet"), expected)
        # Preserve native path-based partition discovery on other supported OSes
        # even when this installed reader does not infer partition fields.
        self.assertEqual(reader.call_args.args, (path,))


if __name__ == "__main__": unittest.main()
