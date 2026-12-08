"""Actual ordinary pipeline with inert SDKs and owned synthetic files only."""
from concurrent.futures import Future
from contextlib import ExitStack, contextmanager
from importlib import import_module
import json
from pathlib import Path
import sys
import tempfile
from threading import Thread
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import patch

from ..models import TrainModelTaskRequest
from ..tasks import ordinary_training_pipeline as pipeline
from ..tasks import ordinary_training_driver as drivers
from ..tasks import ordinary_training_source as sources
from ..tasks import ordinary_training_output as outputs
from .test_ordinary_training_driver import fixture as driver_fixture
from .test_model_device_completion import fixture as device_fixture
from .test_original_training_task import fixture as owner_fixture

training = import_module("modules.adapters.runtime.python.worker.tasks.train_model")


@contextmanager
def sdk_fixture(directory):
    """Keep all production pipeline helpers; replace only external SDKs."""
    sdk, driver_api = driver_fixture()
    _, _, torch, fences = device_fixture()
    torch.cuda.is_available = lambda: False
    namespace = ModuleType("transformers.synthetic_ordinary_pipeline")
    calls = []

    class Dataset:
        column_names = ["text"]
        def __init__(self): self._format_type, self._format_kwargs = None, {}
        def __len__(self): return 1
        def map(self, function, **kwargs):
            function({"text": ["Synthetic training text"]})
            return Dataset()
    class DatasetDict(dict):
        def map(self, function, **kwargs):
            calls.append("map")
            return DatasetDict({name: split.map(function, **kwargs) for name, split in dict.items(self)})
    def load_dataset(*args, **kwargs):
        calls.append("dataset")
        return DatasetDict(train=Dataset())
    class Config:
        def __init__(self, reference): self._name_or_path = reference
    class Model(torch.nn.Module):
        def __init__(self, reference):
            super().__init__()
            self.device, self.hf_device_map = torch.device("cpu"), None
            self.config = Config(reference)
        def save_pretrained(self, directory, **kwargs):
            calls.append("model-save")
            target = Path(directory)
            header = json.dumps({"synthetic.weight": {"dtype": "F32", "shape": [1], "data_offsets": [0, 4]}}).encode()
            header += b" " * (-len(header) % 8)
            (target / "model.safetensors").write_bytes(len(header).to_bytes(8, "little") + header + b"\0" * 4)
            (target / "config.json").write_text('{"model_type":"synthetic"}', encoding="utf-8")
    class Tokenizer:
        pad_token = "<pad>"
        def __init__(self, reference): self.name_or_path = reference
        def __len__(self): return 8
        def __call__(self, texts, **kwargs): return {"input_ids": [[1] for _ in texts]}
        def save_pretrained(self, directory):
            calls.append("tokenizer-save")
            path = Path(directory) / "tokenizer.json"; path.write_text("{}", encoding="utf-8")
            return (str(path),)
    class AutoTokenizer:
        @classmethod
        def from_pretrained(cls, reference, **kwargs): calls.append("tokenizer"); return Tokenizer(reference)
    class BaseAutoModel:
        @classmethod
        def from_pretrained(cls, reference, **kwargs): calls.append("model"); return Model(reference)
    class AutoModel(BaseAutoModel): pass
    for cls in (Model, Tokenizer, Config):
        cls.__module__ = namespace.__name__; setattr(namespace, cls.__name__, cls)
    namespace.AutoTokenizer, namespace.AutoModel = AutoTokenizer, AutoModel
    namespace.load_dataset = load_dataset
    sdk.AutoTokenizer, sdk.AutoModelForCausalLM = AutoTokenizer, AutoModel
    initial_arguments = sdk.TrainingArguments.__init__
    def arguments(self, **kwargs):
        initial_arguments(self)
        self.__dict__.update(kwargs)
    sdk.TrainingArguments.__init__ = arguments

    def source_api(kind):
        if kind in ("dataset-load", "dataset-map"):
            return ((namespace, "load_dataset", load_dataset), (DatasetDict, "map", DatasetDict.map),
                (Dataset, "map", Dataset.map)), (load_dataset, DatasetDict, Dataset)
        bindings = ((namespace, "AutoTokenizer", AutoTokenizer), (namespace, "AutoModel", AutoModel),
            (namespace, "Tokenizer", Tokenizer), (namespace, "Model", Model),
            (BaseAutoModel, "from_pretrained", BaseAutoModel.from_pretrained),
            (AutoTokenizer, "from_pretrained", AutoTokenizer.from_pretrained))
        return bindings, (AutoTokenizer, AutoModel, Tokenizer, Model)
    def output_api(kind, operation):
        receiver = operation.__self__; function = type(receiver).save_pretrained
        return receiver, function, ((type(receiver), "save_pretrained", function),)
    with ExitStack() as stack:
        stack.enter_context(patch.dict(sys.modules, {"torch": torch, "transformers": sdk,
            "datasets": SimpleNamespace(load_dataset=load_dataset), namespace.__name__: namespace}))
        stack.enter_context(patch.object(drivers, "_sdk", return_value=driver_api))
        stack.enter_context(patch.object(sources, "_sdk", source_api))
        stack.enter_context(patch.object(outputs, "_sdk", output_api))
        yield SimpleNamespace(calls=calls, sdk=sdk, torch=torch, fences=fences, Model=Model,
            source_api=source_api, output_api=output_api)


def request(directory, *, validation=False):
    directory = Path(directory)
    data = directory / "data.jsonl"; data.write_text('{"text":"Synthetic training text"}\n', encoding="utf-8")
    model = directory / "model"; model.mkdir(exist_ok=True)
    return TrainModelTaskRequest.model_validate({"trainingTask": "llm-instruction", "method": "full-finetune",
        "baseModel": {"modelId": "synthetic/model", "localPath": str(model), "inferenceMode": "causal"},
        "datasets": [{"artifactId": "synthetic-data", "splitRole": "train", "path": str(data), "format": "jsonl"}],
        "commonParameters": {"numEpochs": 1, "batchSize": 1, "maxSequenceLength": 8},
        "output": {"outputModelName": "Synthetic", "outputDirectory": str(directory / "output")},
        "validation": {"enabled": validation}})


class OriginalPipelineTests(unittest.TestCase):
    def setUp(self):
        parent = Path.cwd() / ".local-codex/t"; parent.mkdir(parents=True, exist_ok=True)
        self.directory = tempfile.TemporaryDirectory(dir=parent)
        self.addCleanup(self.directory.cleanup)

    def test_actual_original_pipeline_and_explicit_no_validation_io_compose_after_exit(self):
        payload = request(self.directory.name)
        with sdk_fixture(self.directory.name) as sdk:
            with pipeline.ordinary_training_resource_scope(training.train_model) as resources:
                result = training.train_model(payload)
                self.assertFalse(resources.confirmed)
            self.assertEqual(result.status, "succeeded", result.error)
            self.assertTrue(resources.confirmed)
            self.assertEqual(sdk.calls, ["dataset", "tokenizer", "model", "map", "model-save", "tokenizer-save"])
            self.assertEqual(sdk.sdk.calls, ["train"])
            self.assertTrue((Path(result.outputDirectory) / "training-run.json").is_file())
            self.assertIsNone(resources._module); self.assertIsNone(resources._backend)

    def test_original_future_is_still_required_after_supported_backend_completion(self):
        payload = request(self.directory.name)
        owner, _, incoming = owner_fixture(); future = Future(); owner.bind_original_future(future); owner.enter()
        with sdk_fixture(self.directory.name), pipeline.ordinary_training_resource_scope(training.train_model) as resources:
            result = training.train_model(payload)
        self.assertEqual(result.status, "succeeded", result.error)
        self.assertTrue(resources.confirmed)
        owner.backend_finished(resources.confirmed)
        self.assertFalse(owner.completion(incoming)["settled"])
        future.set_result(None)
        self.assertTrue(owner.completion(incoming)["settled"])

    def test_empty_context_and_validation_skip_without_original_frame_do_not_qualify(self):
        with pipeline.ordinary_training_resource_scope(training.train_model) as resources:
            pipeline.ordinary_training_validation_skipped()
        self.assertFalse(resources.confirmed)

    def test_changed_pipeline_helper_cannot_borrow_original_backend_proof(self):
        payload = request(self.directory.name)
        original = training._write_run_metadata
        with sdk_fixture(self.directory.name), patch.object(training, "_write_run_metadata", side_effect=original):
            with pipeline.ordinary_training_resource_scope(training.train_model) as resources:
                result = training.train_model(payload)
        self.assertEqual(result.status, "succeeded", result.error)
        self.assertFalse(resources.confirmed)

    def test_private_local_entry_is_not_silently_adopted_as_normal_training(self):
        payload = request(self.directory.name)
        with sdk_fixture(self.directory.name), pipeline.ordinary_training_resource_scope(training.train_model) as resources:
            result = training.train_model_from_local_files(payload)
        self.assertEqual(result.status, "succeeded", result.error)
        self.assertFalse(resources.confirmed)

    def test_validation_reader_context_and_real_synthetic_file_io_are_required(self):
        closed = []
        class safe_open:
            def __init__(self, path, **kwargs): self.path = path
            def __enter__(self):
                self.stream = Path(self.path).open("rb")
                size = int.from_bytes(self.stream.read(8), "little")
                self.header = json.loads(self.stream.read(size))
                return self
            def keys(self): return self.header.keys()
            def get_slice(self, key): return SimpleNamespace(get_shape=lambda: self.header[key]["shape"])
            def __exit__(self, *args):
                self.stream.close(); closed.append(self.stream.closed)
        safe_open.__module__ = "builtins"
        payload = request(self.directory.name, validation=True)
        with sdk_fixture(self.directory.name), patch.dict(sys.modules,
                {"safetensors": SimpleNamespace(safe_open=safe_open, __version__="0.5.2")}):
            with pipeline.ordinary_training_resource_scope(training.train_model) as resources:
                result = training.train_model(payload)
        self.assertEqual(result.status, "succeeded", result.error)
        self.assertTrue(closed and all(closed))
        self.assertTrue(resources.confirmed)

    def test_missing_component_or_unsupported_backend_never_becomes_a_terminal_status_proof(self):
        payload = request(self.directory.name)
        for mode in ("source", "driver", "output", "backend"):
            with self.subTest(mode=mode), sdk_fixture(self.directory.name), ExitStack() as stack:
                if mode == "source": stack.enter_context(patch.object(sources, "_sdk", side_effect=ValueError("Unknown source")))
                elif mode == "driver": stack.enter_context(patch.object(drivers, "_sdk", side_effect=ValueError("Unknown driver")))
                elif mode == "output": stack.enter_context(patch.object(outputs, "_sdk", side_effect=ValueError("Unknown output")))
                backend = (lambda *a, **kw: training.train_model(*a, **kw)) if mode == "backend" else training.train_model
                with pipeline.ordinary_training_resource_scope(backend) as resources:
                    result = backend(payload)
                self.assertEqual(result.status, "succeeded", result.error)
                self.assertFalse(resources.confirmed)

    def test_final_progress_failure_cannot_be_erased_by_returned_failure_result(self):
        payload = request(self.directory.name)
        def progress(value):
            if value.get("stage") == "completed": raise RuntimeError("Synthetic final progress failure")
        with sdk_fixture(self.directory.name), pipeline.ordinary_training_resource_scope(training.train_model) as resources:
            result = training.train_model(payload, on_progress=progress)
        self.assertEqual(result.status, "failed")
        self.assertFalse(resources.confirmed)

    def test_nested_duplicate_or_foreign_root_frame_cannot_qualify_original_job(self):
        payload = request(self.directory.name)
        for mode in ("nested", "duplicate", "foreign"):
            with self.subTest(mode=mode), sdk_fixture(self.directory.name):
                with pipeline.ordinary_training_resource_scope(training.train_model) as resources:
                    result = training.train_model(payload)
                    if mode == "nested":
                        with pipeline.ordinary_training_resource_scope(training.train_model) as inner:
                            training.train_model(payload)
                    elif mode == "duplicate": training.train_model(payload)
                    else:
                        thread = Thread(target=lambda: resources.enter(training.train_model))
                        thread.start(); thread.join(5); self.assertFalse(thread.is_alive())
                self.assertEqual(result.status, "succeeded", result.error)
                self.assertFalse(resources.confirmed)
                if mode == "nested": self.assertFalse(inner.confirmed)


if __name__ == "__main__": unittest.main()
