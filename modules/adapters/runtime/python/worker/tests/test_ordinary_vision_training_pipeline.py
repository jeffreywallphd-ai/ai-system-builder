"""Real tiny image/file paths, original pipeline, inert model and Trainer SDKs."""
from concurrent.futures import Future
from contextlib import ExitStack, contextmanager
from importlib import import_module
import json
from pathlib import Path
import sys
import tempfile
from threading import Event, Thread
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image, PngImagePlugin  # Keep the real codec in the pre-mock module snapshot.

from ..models import TrainModelTaskRequest
from ..tasks import ordinary_training_pipeline as pipeline
from ..tasks import ordinary_training_driver as drivers
from ..tasks import ordinary_training_output as outputs
from ..tasks import ordinary_vision_training_source as sources
from ..tasks import train_model_multimodal as vision
from .test_ordinary_training_driver import fixture as driver_fixture
from .test_model_device_completion import fixture as device_fixture
from .test_original_training_task import fixture as owner_fixture

training = import_module("modules.adapters.runtime.python.worker.tasks.train_model")
TASKS = ("vision-classification", "vision-detection", "vision-segmentation")


@contextmanager
def sdk_fixture(*, before_batch=None, after_train=None, processor_failure=False, fast_processor=False):
    sdk, driver_api = driver_fixture()
    _, _, torch, fences = device_fixture()
    torch.cuda.is_available = lambda: False
    namespace = ModuleType("transformers.synthetic_original_vision")
    calls, images, batches = [], [], []

    class Tensor(torch.Tensor):
        def __init__(self, value): super().__init__("cpu"); self.value = np.asarray(value)
        def squeeze(self, axis):
            result = Tensor(np.squeeze(self.value, axis)); result.device = self.device; return result
    torch.Tensor = Tensor
    torch.tensor = lambda value, **kwargs: Tensor(value)
    torch.long = "long"
    class Config:
        def __init__(self, reference): self._name_or_path = reference
    class Model(torch.nn.Module):
        def __init__(self, reference):
            super().__init__(); self.device, self.hf_device_map = torch.device("cpu"), None
            self.config, self.adapter = Config(reference), False
        def named_modules(self): return [("", self), ("query", self), ("classifier", self)]
        def save_pretrained(self, directory, **kwargs):
            calls.append("model-save")
            root = Path(directory)
            header = json.dumps({"synthetic.weight": {"dtype": "F32", "shape": [1], "data_offsets": [0, 4]}}).encode()
            header += b" " * (-len(header) % 8)
            name = "adapter_model.safetensors" if self.adapter else "model.safetensors"
            (root / name).write_bytes(len(header).to_bytes(8, "little") + header + b"\0" * 4)
            config = {"base_model_name_or_path": self.config._name_or_path} if self.adapter else {"model_type": "synthetic"}
            (root / ("adapter_config.json" if self.adapter else "config.json")).write_text(json.dumps(config), encoding="utf-8")
    processor_base = type("BaseImageProcessorFast", (), {"__module__": "transformers.image_processing_utils_fast"}) if fast_processor else object
    class Processor(processor_base):
        _auto_class = None
        def __call__(self, **kwargs): return self.preprocess(**kwargs)
        def preprocess(self, *, images: object, segmentation_maps=None, annotations=None, **kwargs):
            image = images
            images_seen.append(image)
            if segmentation_maps is not None: images_seen.append(segmentation_maps)
            if processor_failure: raise RuntimeError("Synthetic image processing failure")
            value = {"pixel_values": Tensor(np.asarray(image)[None, ...].copy())}
            if segmentation_maps is not None: value["labels"] = Tensor(np.asarray(segmentation_maps)[None, ...].copy())
            if annotations is not None: value["labels"] = [{"class_labels": Tensor([0])}]
            return value
        def save_pretrained(self, directory):
            calls.append("processor-save")
            path = Path(directory) / "preprocessor_config.json"; path.write_text("{}", encoding="utf-8")
            return [str(path)]
    images_seen = images
    class AutoProcessor:
        @classmethod
        def from_pretrained(cls, reference): calls.append("processor-load"); return Processor()
    class BaseAutoModel:
        @classmethod
        def from_pretrained(cls, reference, **kwargs): calls.append("model-load"); return Model(reference)
    factories = tuple(type(name, (BaseAutoModel,), {}) for name in
        ("AutoModelForImageClassification", "AutoModelForObjectDetection", "AutoModelForSemanticSegmentation"))
    for cls in (Config, Model, Processor):
        cls.__module__ = namespace.__name__; setattr(namespace, cls.__name__, cls)
    sdk.AutoImageProcessor, namespace.AutoImageProcessor = AutoProcessor, AutoProcessor
    for factory in factories: setattr(sdk, factory.__name__, factory); setattr(namespace, factory.__name__, factory)
    initial_args = sdk.TrainingArguments.__init__
    def arguments(self, **kwargs): initial_args(self); self.__dict__.update(kwargs)
    sdk.TrainingArguments.__init__ = arguments
    initial_init, initial_train = sdk.Trainer.__init__, sdk.Trainer.train
    def trainer_init(self, **kwargs): initial_init(self, **kwargs); self.training_data = kwargs["train_dataset"]
    def train(self):
        if before_batch is not None: before_batch()
        batches.append(self.training_data[0])
        result = initial_train(self)
        if after_train is not None: after_train()
        return result
    sdk.Trainer.__init__, sdk.Trainer.train = trainer_init, train
    bindings = ((namespace, "AutoImageProcessor", AutoProcessor), (AutoProcessor, "from_pretrained", AutoProcessor.from_pretrained),
        (namespace, "Processor", Processor), (BaseAutoModel, "from_pretrained", BaseAutoModel.from_pretrained))
    bindings += tuple((namespace, factory.__name__, factory) for factory in factories)
    def source_api(): return bindings, (AutoProcessor, factories, Processor, Model)
    def output_api(kind, operation):
        receiver, function = operation.__self__, type(operation.__self__).save_pretrained
        return receiver, function, ((type(receiver), "save_pretrained", function),)
    def get_peft_model(model, config): model.adapter = True; return model
    peft = SimpleNamespace(LoraConfig=lambda **kwargs: kwargs, get_peft_model=get_peft_model)
    with ExitStack() as stack:
        stack.enter_context(patch.dict(sys.modules, {"torch": torch, "transformers": sdk, "peft": peft, namespace.__name__: namespace}))
        stack.enter_context(patch.object(drivers, "_sdk", return_value=(driver_api[0], train)))
        stack.enter_context(patch.object(sources, "_sdk", source_api))
        stack.enter_context(patch.object(outputs, "_sdk", output_api))
        yield SimpleNamespace(calls=calls, images=images, batches=batches, sdk=sdk, torch=torch, fences=fences,
            source_api=source_api, Model=Model, Processor=Processor, namespace=namespace, factories=factories, BaseAutoModel=BaseAutoModel)


def request(directory, task=TASKS[0], method="full-finetune", *, validation=False):
    root = Path(directory)
    model = root / "model"; model.mkdir(exist_ok=True)
    for name, mode, color in (("image.png", "RGB", (17, 34, 51)), ("mask.png", "P", 0)):
        image = Image.new(mode, (2, 2), color)
        try: image.save(root / name)
        finally: image.close()
    row = {"image": "image.png", "mask": "mask.png", "label": "cat", "boxes": [{"label": "cat", "bbox": [0, 0, 2, 2]}]}
    data = root / "manifest.jsonl"; data.write_text(json.dumps(row) + "\n", encoding="utf-8")
    return TrainModelTaskRequest.model_validate({"trainingTask": task, "method": method,
        "baseModel": {"modelId": "synthetic/vision", "localPath": str(model)},
        "datasets": [{"artifactId": "synthetic-images", "splitRole": "train", "path": str(data), "format": "jsonl"}],
        "commonParameters": {"numEpochs": 1, "batchSize": 1, "maxSteps": 1},
        "output": {"outputModelName": "Synthetic vision", "outputDirectory": str(root / "output")},
        "validation": {"enabled": validation}})


class OriginalVisionPipelineTests(unittest.TestCase):
    def setUp(self):
        parent = (Path.cwd() / ".local-codex/t").resolve(); parent.mkdir(parents=True, exist_ok=True)
        self.temporary = tempfile.TemporaryDirectory(dir=parent)
        self.root = Path(self.temporary.name).resolve()
        self.assertTrue(self.root.is_relative_to(parent))
        def cleanup():
            self.assertEqual(self.root.resolve(strict=True), self.root)
            self.assertTrue(self.root.is_relative_to(parent)); self.temporary.cleanup()
        self.addCleanup(cleanup)

    def test_all_three_original_recipes_and_both_existing_methods_compose_after_full_return(self):
        for task in TASKS:
            for method in ("full-finetune", "lora"):
                with self.subTest(task=task, method=method), sdk_fixture() as sdk:
                    payload = request(self.root, task, method)
                    with pipeline.ordinary_training_resource_scope(training.train_model) as resources:
                        result = training.train_model(payload)
                        self.assertFalse(resources.confirmed)
                    self.assertEqual(result.status, "succeeded", result.error)
                    self.assertTrue(resources.confirmed)
                    self.assertEqual(sdk.calls, ["processor-load", "model-load", "model-save", "processor-save"])
                    self.assertEqual(sdk.sdk.calls, ["train"])
                    self.assertEqual(result.metrics, {"loss": 0.25})
                    self.assertEqual(result.generatedModelCandidate["artifactForm"], "adapter" if method == "lora" else "full-model")
                    self.assertTrue((self.root / "output/training-run.json").is_file())
                    for image in sdk.images:
                        with self.assertRaises(ValueError): image.getpixel((0, 0))
                    self.assertTrue(sdk.batches)

    def test_original_future_is_required_after_vision_resources_and_result_exist(self):
        owner, record, incoming = owner_fixture()
        future = Future(); owner.bind_original_future(future); owner.enter()
        with sdk_fixture(), pipeline.ordinary_training_resource_scope(training.train_model) as resources:
            result = training.train_model(request(self.root))
        self.assertEqual(result.status, "succeeded", result.error); self.assertTrue(resources.confirmed)
        owner.backend_finished(resources.confirmed); record["status"] = "succeeded"
        self.assertFalse(owner.completion(incoming)["settled"])
        future.set_result(None); self.assertTrue(owner.completion(incoming)["settled"])

    def test_processor_failure_or_final_progress_failure_cannot_become_resource_completion(self):
        for stage in ("processor", "completed"):
            with self.subTest(stage=stage), sdk_fixture(processor_failure=stage == "processor") as sdk:
                def progress(value):
                    if stage == "completed" and value.get("stage") == "completed":
                        raise RuntimeError("Synthetic final progress failure")
                with pipeline.ordinary_training_resource_scope(training.train_model) as resources:
                    result = training.train_model(request(self.root), on_progress=progress)
                self.assertEqual(result.status, "failed"); self.assertFalse(resources.confirmed)
                for image in sdk.images:
                    with self.assertRaises(ValueError): image.getpixel((0, 0))

    def test_original_job_stays_pending_while_processor_holds_the_owned_decoder_frame(self):
        entered, release, scopes, outcomes = Event(), Event(), [], []
        payload = request(self.root)
        with sdk_fixture() as sdk:
            original = sdk.Processor.preprocess
            def held(self, **kwargs):
                entered.set()
                if not release.wait(4): raise RuntimeError("Synthetic bounded processor wait expired")
                return original(self, **kwargs)
            sdk.Processor.preprocess = held
            def run():
                try:
                    with pipeline.ordinary_training_resource_scope(training.train_model) as resources:
                        scopes.append(resources)
                        outcomes.append(training.train_model(payload))
                except BaseException as error: outcomes.append(type(error).__name__)
            worker = Thread(target=run); worker.start()
            try:
                self.assertTrue(entered.wait(3)); self.assertFalse(scopes[0].confirmed)
            finally:
                release.set(); worker.join(4)
            self.assertFalse(worker.is_alive()); self.assertEqual(len(outcomes), 1)
            self.assertEqual(outcomes[0].status, "succeeded", outcomes[0].error)
            self.assertTrue(scopes[0].confirmed)

    def test_enabled_validation_uses_real_output_reads_and_closes_before_whole_job_confirmation(self):
        closed = []
        class safe_open:
            def __init__(self, path, **kwargs): self.path = path
            def __enter__(self):
                self.stream = Path(self.path).open("rb")
                size = int.from_bytes(self.stream.read(8), "little")
                self.header = json.loads(self.stream.read(size)); return self
            def keys(self): return self.header.keys()
            def get_slice(self, key): return SimpleNamespace(get_shape=lambda: self.header[key]["shape"])
            def __exit__(self, *args): self.stream.close(); closed.append(self.stream.closed)
        safe_open.__module__ = "builtins"
        payload = request(self.root, validation=True)
        with sdk_fixture(), patch.dict(sys.modules, {"safetensors": SimpleNamespace(safe_open=safe_open, __version__="0.5.2")}):
            with pipeline.ordinary_training_resource_scope(training.train_model) as resources:
                result = training.train_model(payload)
        self.assertEqual(result.status, "succeeded", result.error)
        self.assertTrue(closed and all(closed)); self.assertTrue(resources.confirmed)

    def test_unknown_components_or_changed_vision_helpers_never_qualify_from_successful_results(self):
        payload = request(self.root)
        for mode in ("source", "driver", "output", "helper", "dataset", "device"):
            with self.subTest(mode=mode), sdk_fixture() as sdk, ExitStack() as stack:
                if mode == "source": stack.enter_context(patch.object(sources, "_sdk", side_effect=ValueError("Unknown source")))
                elif mode == "driver": stack.enter_context(patch.object(drivers, "_sdk", side_effect=ValueError("Unknown driver")))
                elif mode == "output": stack.enter_context(patch.object(outputs, "_sdk", side_effect=ValueError("Unknown output")))
                elif mode == "helper": stack.enter_context(patch.object(vision, "_candidate", wraps=vision._candidate))
                elif mode == "dataset": stack.enter_context(patch.object(vision._ClassificationImageDataset, "__getitem__",
                    wraps=vision._ClassificationImageDataset.__getitem__, autospec=True))
                else:
                    sdk.torch.nn.Module.modules = lambda self: iter((self, SimpleNamespace(_hf_hook=object())))
                with pipeline.ordinary_training_resource_scope(training.train_model) as resources:
                    result = training.train_model(payload)
                # Dataset replacement can produce its own ordinary failure; neither status grants settlement.
                if mode != "dataset": self.assertEqual(result.status, "succeeded", result.error)
                self.assertFalse(resources.confirmed)

    def test_standalone_or_duplicate_vision_delegate_cannot_borrow_the_original_outer_job(self):
        payload = request(self.root)
        with sdk_fixture(), pipeline.ordinary_training_resource_scope(training.train_model) as resources:
            standalone = vision.train_vision_model(payload, training_task=TASKS[0], run_id="synthetic-standalone",
                output_path=self.root / "output", output_model_name="Synthetic")
        self.assertEqual(standalone.status, "succeeded", standalone.error); self.assertFalse(resources.confirmed)
        with sdk_fixture(), pipeline.ordinary_training_resource_scope(training.train_model) as duplicate:
            result = training.train_model(payload)
            training.train_model(payload)
        self.assertEqual(result.status, "succeeded", result.error); self.assertFalse(duplicate.confirmed)

    def test_cpu_model_fence_cannot_cover_a_processor_batch_on_a_different_device(self):
        payload = request(self.root)
        with sdk_fixture() as sdk:
            original = sdk.Processor.preprocess
            def other_device(self, **kwargs):
                result = original(self, **kwargs)
                result["pixel_values"].device = sdk.torch.device("cuda:1")  # Metadata only, no GPU is used.
                return result
            sdk.Processor.preprocess = other_device
            with pipeline.ordinary_training_resource_scope(training.train_model) as resources:
                result = training.train_model(payload)
            self.assertEqual(result.status, "succeeded", result.error)
            self.assertEqual(sdk.batches[0]["pixel_values"].device.type, "cuda")
            self.assertFalse(resources.confirmed)

    def test_accelerated_processor_needs_its_own_profile_without_breaking_default_execution(self):
        payload = request(self.root)
        with sdk_fixture(fast_processor=True), pipeline.ordinary_training_resource_scope(training.train_model) as resources:
            result = training.train_model(payload)
        self.assertEqual(result.status, "succeeded", result.error); self.assertFalse(resources.confirmed)
        with sdk_fixture(fast_processor=True):
            result = training.train_model(payload)
        self.assertEqual(result.status, "succeeded", result.error)

    def test_each_dataset_alias_and_transient_constructor_replacement_remain_unconfirmed(self):
        aliases = ("_ClassificationImageDataset", "_DetectionImageDataset", "_SegmentationImageDataset")
        for task, alias in zip(TASKS, aliases):
            for mode in ("before-start", "during-start-restore"):
                with self.subTest(task=task, mode=mode), sdk_fixture():
                    payload, original = request(self.root, task), getattr(vision, alias)
                    entered = []
                    class Foreign(original):
                        def __init__(self, *args, **kwargs):
                            super().__init__(*args, **kwargs)
                            if mode == "during-start-restore": setattr(vision, alias, original)
                        def __getitem__(self, index):
                            entered.append(alias)
                            return super().__getitem__(index)
                    def progress(value):
                        if mode == "during-start-restore" and value.get("stage") == "initializing":
                            setattr(vision, alias, Foreign)
                    with patch.object(vision, alias, Foreign if mode == "before-start" else original):
                        with pipeline.ordinary_training_resource_scope(training.train_model) as resources:
                            result = training.train_model(payload, on_progress=progress)
                    self.assertEqual(result.status, "succeeded", result.error)
                    self.assertEqual(entered, [alias])
                    self.assertFalse(resources.confirmed)


if __name__ == "__main__": unittest.main()
