"""Inert SDK writers and owned temporary files; no models or accuracy checks."""
from contextlib import ExitStack
import gc
from pathlib import Path
import sys
import tempfile
from threading import Thread, Event
from types import ModuleType, SimpleNamespace
from types import MethodType
import unittest
from unittest.mock import patch
import weakref

from ..tasks import ordinary_training_output as output


class Config:
    def save_pretrained(self, directory):
        (Path(directory) / "config.json").write_text("{}", encoding="utf-8")


class Model:
    def __init__(self): self.config = Config()
    def save_pretrained(self, directory, **kwargs):
        self.calls.append(("model", kwargs))
        self.config.save_pretrained(directory)
        (Path(directory) / "model.safetensors").write_bytes(b"Synthetic weights")
        return self.result


class Tokenizer:
    def save_pretrained(self, directory, **kwargs):
        self.calls.append(("tokenizer", kwargs))
        path = Path(directory) / "tokenizer.json"
        path.write_text("{}", encoding="utf-8")
        return (str(path),)

    def _save_pretrained(self, *args, **kwargs): return ()
    def save_vocabulary(self, *args, **kwargs): return ()


class ImageProcessor:
    _auto_class = None
    def save_pretrained(self, directory, **kwargs):
        self.calls.append(("image-processor", kwargs))
        path = Path(directory) / "preprocessor_config.json"
        self.to_json_file(path)
        return [str(path)]
    def to_json_file(self, path): Path(path).write_text(self.to_json_string(), encoding="utf-8")
    def to_json_string(self): return "{}"
    def to_dict(self): return {}


def sdk(kind, operation):
    receiver = operation.__self__
    cls = Model if kind == "model-save" else ImageProcessor if kind == "image-processor-save" else Tokenizer
    return receiver, cls.save_pretrained, ((cls, "save_pretrained", cls.save_pretrained),)


class OutputScopeTests(unittest.TestCase):
    def test_held_image_processor_writer_cannot_finish_output_before_its_original_frame(self):
        entered, release, scopes, failures = Event(), Event(), [], []
        original = ImageProcessor.save_pretrained
        def held(processor, directory):
            entered.set()
            if not release.wait(3): raise RuntimeError("Synthetic bounded writer wait expired")
            return original(processor, directory)
        def run():
            try:
                model, processor = Model(), ImageProcessor()
                model.calls = processor.calls = self.calls; model.result = None
                with output.ordinary_training_output_scope() as scope:
                    scopes.append(scope)
                    output.observe_ordinary_training_save("model-save", model.save_pretrained, str(self.directory), safe_serialization=True)
                    output.observe_ordinary_training_save("image-processor-save", processor.save_pretrained, str(self.directory))
            except BaseException as error: failures.append(type(error).__name__)
        with patch.object(ImageProcessor, "save_pretrained", held):
            worker = Thread(target=run); worker.start()
            try:
                self.assertTrue(entered.wait(3)); self.assertFalse(scopes[0].output_confirmed)
            finally:
                release.set(); worker.join(timeout=3)
            self.assertFalse(worker.is_alive()); self.assertEqual(failures, [])
            self.assertTrue(scopes[0].output_confirmed)

    def test_original_image_processor_saves_close_only_after_model_and_processor_frames(self):
        model, processor = Model(), ImageProcessor()
        model.calls = processor.calls = self.calls; model.result = None
        with output.ordinary_training_output_scope() as scope:
            output.observe_ordinary_training_save("model-save", model.save_pretrained, str(self.directory), safe_serialization=True)
            result = output.observe_ordinary_training_save("image-processor-save", processor.save_pretrained, str(self.directory))
            self.assertEqual(result, [str(self.directory / "preprocessor_config.json")])
            self.assertFalse(scope.output_confirmed)
        self.assertTrue(scope.output_confirmed)
        self.assertEqual([name for name, _ in self.calls], ["model", "image-processor"])

    def test_image_processor_return_contract_does_not_accept_tokenizer_tuples_or_empty_lists(self):
        for mode in ("tuple", "empty", "invalid"):
            model, processor = Model(), ImageProcessor()
            model.calls = processor.calls = self.calls; model.result = None
            def save(receiver, directory):
                path = str(Path(directory) / "preprocessor_config.json")
                return (path,) if mode == "tuple" else [] if mode == "empty" else [object()]
            with self.subTest(mode=mode), patch.object(ImageProcessor, "save_pretrained", save):
                with output.ordinary_training_output_scope() as scope:
                    output.observe_ordinary_training_save("model-save", model.save_pretrained, str(self.directory), safe_serialization=True)
                    output.observe_ordinary_training_save("image-processor-save", processor.save_pretrained, str(self.directory))
                self.assertFalse(scope.output_confirmed)

    def test_actual_image_processor_resolver_pins_delegates_and_refuses_custom_export(self):
        self.stack.close()
        namespace = ModuleType("transformers.synthetic_image_output")
        namespace.ImageProcessor = ImageProcessor
        image_module = SimpleNamespace(ImageProcessingMixin=ImageProcessor)
        modules = {namespace.__name__: namespace, "transformers.image_processing_base": image_module}
        processor = ImageProcessor(); processor.calls = []
        with patch.object(ImageProcessor, "__module__", namespace.__name__), patch.object(output, "import_module", side_effect=lambda name: modules[name]), patch.object(output, "version", return_value="4.51.3"):
            record = output._sdk("image-processor-save", processor.save_pretrained)
            state = output.OrdinaryTrainingOutputScope()
            state._stable(record)
            processor.to_json_file = lambda path: None
            with self.assertRaises(ValueError): state._stable(record)
            with self.assertRaises(ValueError): output._sdk("image-processor-save", processor.save_pretrained)
            del processor.to_json_file
            processor._auto_class = "CustomImageProcessor"
            with self.assertRaises(ValueError): output._sdk("image-processor-save", processor.save_pretrained)
            processor._auto_class = None
            image_module.ImageProcessingMixin = object
            with self.assertRaises((TypeError, ValueError)): state._stable(record)

    def setUp(self):
        self.stack = ExitStack(); self.addCleanup(self.stack.close)
        parent = Path.cwd() / ".local-codex/t"; parent.mkdir(parents=True, exist_ok=True)
        self.directory = Path(self.stack.enter_context(tempfile.TemporaryDirectory(dir=parent)))
        self.stack.enter_context(patch.object(output, "_sdk", sdk))
        self.calls = []

    def saves(self, *, result=None):
        model, tokenizer = Model(), Tokenizer()
        model.calls = tokenizer.calls = self.calls
        model.result = result
        output.observe_ordinary_training_save("model-save", model.save_pretrained,
            str(self.directory), safe_serialization=True, max_shard_size="1KB")
        output.observe_ordinary_training_save("tokenizer-save", tokenizer.save_pretrained, str(self.directory))
        return model, tokenizer

    def test_original_saves_and_real_closed_streams_confirm_only_on_exit(self):
        with output.ordinary_training_output_scope() as scope:
            values = self.saves()
            refs = [weakref.ref(value) for value in values]
            text, binary = self.directory / "run.json", self.directory / "copy.bin"
            self.assertEqual(output.write_ordinary_training_text(text, '{"run":"synthetic"}'), 19)
            self.assertEqual(output.read_ordinary_training_text(text), '{"run":"synthetic"}')
            self.assertEqual(output.write_ordinary_training_bytes(binary, b"Synthetic"), 9)
            self.assertEqual(output.read_ordinary_training_bytes(binary), b"Synthetic")
            self.assertFalse(scope.output_confirmed)
            self.assertEqual(scope._pending, set())
        self.assertTrue(scope.output_confirmed)
        self.assertFalse(hasattr(scope, "confirmed"))
        del values; gc.collect()
        self.assertTrue(all(ref() is None for ref in refs))
        self.assertEqual([name for name, _ in self.calls], ["model", "tokenizer"])

    def test_inactive_helpers_preserve_sdk_calls_and_path_methods_without_probes(self):
        with patch.object(output, "_sdk", side_effect=AssertionError("Inactive SDK inspection")):
            self.saves()
            path = self.directory / "inactive.json"
            self.assertEqual(output.write_ordinary_training_text(path, "{}"), 2)
            self.assertEqual(output.read_ordinary_training_text(path), "{}")
        self.assertEqual([name for name, _ in self.calls], ["model", "tokenizer"])

    def test_failed_or_unknown_sdk_does_not_rewrite_or_repeat_calls(self):
        for mode in ("return", "unsupported"):
            with self.subTest(mode=mode):
                self.calls.clear()
                with patch.object(output, "_sdk", side_effect=ValueError("Synthetic unknown SDK")) if mode == "unsupported" else ExitStack():
                    with output.ordinary_training_output_scope() as scope: self.saves(result=True if mode == "return" else None)
                self.assertFalse(scope.output_confirmed)
                self.assertEqual([name for name, _ in self.calls], ["model", "tokenizer"])

    def test_open_or_unconfirmed_file_obligation_prevents_confirmation(self):
        for finished in (False, None):
            with self.subTest(finished=finished), output.ordinary_training_output_scope() as scope:
                self.saves()
                resource = scope.file()
                if finished is False: resource.finish(False)
            self.assertFalse(scope.output_confirmed)

    def test_file_observation_budget_keeps_underlying_writes_unchanged(self):
        for count in (64, 65):
            with self.subTest(count=count), output.ordinary_training_output_scope() as scope:
                self.saves()
                for index in range(count):
                    path = self.directory / (str(index) + ".txt")
                    self.assertEqual(output.write_ordinary_training_text(path, "synthetic"), 9)
            self.assertEqual(scope.output_confirmed, count == 64)
            self.assertEqual(len(list(self.directory.glob("*.txt"))), count)

    def test_empty_partial_nested_duplicate_or_foreign_calls_do_not_qualify(self):
        with output.ordinary_training_output_scope() as empty: pass
        self.assertFalse(empty.output_confirmed)
        with output.ordinary_training_output_scope() as outer:
            self.saves()
            with output.ordinary_training_output_scope() as inner: self.saves()
        self.assertFalse(outer.output_confirmed); self.assertFalse(inner.output_confirmed)
        with output.ordinary_training_output_scope() as duplicate:
            values = self.saves(); self.saves()
        self.assertFalse(duplicate.output_confirmed)
        with output.ordinary_training_output_scope() as foreign:
            model, tokenizer = self.saves()
            thread = Thread(target=lambda: foreign.save("model-save", model.save_pretrained,
                str(self.directory), safe_serialization=True))
            thread.start(); thread.join(5); self.assertFalse(thread.is_alive())
        self.assertFalse(foreign.output_confirmed)

    def test_file_and_sdk_errors_preserve_exception_and_unknown_state(self):
        with output.ordinary_training_output_scope() as scope:
            self.saves()
            with self.assertRaises(FileNotFoundError):
                output.read_ordinary_training_text(self.directory / "missing.txt")
        self.assertFalse(scope.output_confirmed)
        def failure(*args, **kwargs): raise RuntimeError("Synthetic writer failure")
        with output.ordinary_training_output_scope() as failed:
            with self.assertRaisesRegex(RuntimeError, "Synthetic writer failure"):
                output.observe_ordinary_training_save("model-save", failure,
                    str(self.directory), safe_serialization=True)
        self.assertFalse(failed.output_confirmed)

    def test_actual_resolver_checks_sdk_writer_alias_and_bound_methods(self):
        safe = SimpleNamespace(save_file=lambda *a, **kw: None, serialize_file=lambda *a, **kw: None)
        namespace = ModuleType("transformers.synthetic_output")
        namespace.Model, namespace.Tokenizer, namespace.Config = Model, Tokenizer, Config
        model_module = SimpleNamespace(PreTrainedModel=Model, safe_save_file=safe.save_file)
        modules = {namespace.__name__: namespace, "transformers.modeling_utils": model_module,
            "transformers.configuration_utils": SimpleNamespace(PretrainedConfig=Config),
            "transformers.tokenization_utils_base": SimpleNamespace(PreTrainedTokenizerBase=Tokenizer),
            "safetensors.torch": safe}
        self.stack.close()
        # The directory's cleanup ran with the fixture stack. This test owns a
        # new temporary directory while exercising the real finite resolver.
        parent = Path.cwd() / ".local-codex/t"
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            self.directory = Path(directory)
            with patch.object(Model, "__module__", namespace.__name__), patch.object(Config, "__module__", namespace.__name__), patch.object(Tokenizer, "__module__", namespace.__name__), patch.object(output, "import_module", side_effect=lambda name: modules[name]), patch.object(output, "version", side_effect=lambda name: {"transformers": "4.51.3", "safetensors": "0.5.2"}[name]):
                with output.ordinary_training_output_scope() as scope: self.saves()
                self.assertTrue(scope.output_confirmed)
                model_module.safe_save_file = lambda *a, **kw: None
                with output.ordinary_training_output_scope() as changed: self.saves()
                self.assertFalse(changed.output_confirmed)
                model_module.safe_save_file = safe.save_file
                with patch.object(output, "version", return_value="unsupported"):
                    with output.ordinary_training_output_scope() as unknown: self.saves()
                self.assertFalse(unknown.output_confirmed)

    def test_custom_stream_and_unexpected_close_do_not_supply_closed_file_fact(self):
        class Stream:
            closed = False
            def __enter__(self): return self
            def __exit__(self, *args): return None
            def write(self, value): return len(value)
        with output.ordinary_training_output_scope() as scope:
            self.saves()
            with patch.object(type(self.directory), "open", return_value=Stream()):
                self.assertEqual(output.write_ordinary_training_text(self.directory / "synthetic.txt", "synthetic"), 9)
        self.assertFalse(scope.output_confirmed)

    def test_actual_resolver_supports_pinned_adapter_and_denies_foreign_writer(self):
        class AdapterConfig(Config): pass
        class Adapter:
            def save_pretrained(self, directory, **kwargs):
                for configuration in self.peft_config.values(): configuration.save_pretrained(directory)
                (Path(directory) / "adapter_model.safetensors").write_bytes(b"Synthetic adapter")
        safe = SimpleNamespace(save_file=lambda *a, **kw: None, serialize_file=lambda *a, **kw: None)
        namespace = ModuleType("peft.synthetic_output"); namespace.Adapter, namespace.AdapterConfig = Adapter, AdapterConfig
        model_module = SimpleNamespace(PeftModel=Adapter, safe_save_file=safe.save_file)
        modules = {namespace.__name__: namespace, "peft.peft_model": model_module,
            "peft.config": SimpleNamespace(PeftConfigMixin=AdapterConfig),
            "transformers.modeling_utils": SimpleNamespace(PreTrainedModel=Model), "safetensors.torch": safe}
        self.stack.close()
        with tempfile.TemporaryDirectory(dir=Path.cwd() / ".local-codex/t") as directory:
            self.directory = Path(directory)
            adapter = Adapter(); adapter.calls, adapter.result = [], None
            adapter.peft_config = {"default": AdapterConfig()}
            with patch.object(Adapter, "__module__", namespace.__name__), patch.object(AdapterConfig, "__module__", namespace.__name__), patch.object(output, "import_module", side_effect=lambda name: modules[name]), patch.object(output, "version", side_effect=lambda name: {"transformers": "4.51.3", "safetensors": "0.5.2", "peft": "0.15.2"}[name]):
                receiver, operation, bindings = output._sdk("model-save", adapter.save_pretrained)
                self.assertIs(receiver, adapter)
                self.assertIs(operation, Adapter.save_pretrained)
                scope = output.OrdinaryTrainingOutputScope()
                scope._stable((receiver, operation, bindings))
                configuration = adapter.peft_config["default"]
                with patch.object(configuration, "save_pretrained", MethodType(lambda self, *a: None, configuration)):
                    with self.assertRaises(ValueError): scope._stable((receiver, operation, bindings))
                adapter.peft_config["extra"] = AdapterConfig()
                with self.assertRaises(ValueError): scope._stable((receiver, operation, bindings))
                del adapter.peft_config["extra"]
                foreign = Adapter(); foreign.calls, foreign.result = [], None
                with patch.object(adapter, "save_pretrained", foreign.save_pretrained):
                    with self.assertRaises(ValueError): scope._stable((receiver, operation, bindings))

    def test_invalid_byte_input_does_not_open_or_truncate_destination(self):
        path = self.directory / "existing.bin"; path.write_bytes(b"keep")
        with output.ordinary_training_output_scope() as scope:
            self.saves()
            with self.assertRaises(TypeError): output.write_ordinary_training_bytes(path, "wrong-type")
        self.assertFalse(scope.output_confirmed)
        self.assertEqual(path.read_bytes(), b"keep")

    def test_async_return_is_not_awaited_or_accepted_as_finished_output(self):
        calls = []
        async def deferred(): calls.append("executed")
        result = deferred()
        try:
            with output.ordinary_training_output_scope() as scope: self.saves(result=result)
            self.assertFalse(scope.output_confirmed)
            self.assertEqual(calls, [])
        finally:
            result.close()

    def test_reentry_and_later_method_substitution_cannot_supply_output_fact(self):
        with output.ordinary_training_output_scope() as reentered:
            entered = []
            def profile(kind, operation):
                if not entered:
                    entered.append(True)
                    tokenizer = Tokenizer(); tokenizer.calls = self.calls
                    reentered.save("tokenizer-save", tokenizer.save_pretrained, str(self.directory))
                return sdk(kind, operation)
            with patch.object(output, "_sdk", profile): self.saves()
        self.assertFalse(reentered.output_confirmed)
        with output.ordinary_training_output_scope() as changed:
            model, _ = self.saves()
            model.save_pretrained = MethodType(lambda self, *a, **kw: None, model)
        self.assertFalse(changed.output_confirmed)

    def test_real_resolver_binds_config_and_generation_delegates_without_freezing_data_fields(self):
        class Generation(Config): pass
        namespace = ModuleType("transformers.synthetic_delegates")
        namespace.Model, namespace.Config, namespace.Generation = Model, Config, Generation
        safe = SimpleNamespace(save_file=lambda *a, **kw: None, serialize_file=lambda *a, **kw: None)
        modules = {namespace.__name__: namespace,
            "transformers.modeling_utils": SimpleNamespace(PreTrainedModel=Model, safe_save_file=safe.save_file),
            "transformers.configuration_utils": SimpleNamespace(PretrainedConfig=Config),
            "transformers.generation.configuration_utils": SimpleNamespace(GenerationConfig=Generation),
            "safetensors.torch": safe}
        self.stack.close()
        with patch.object(Model, "__module__", namespace.__name__), patch.object(Config, "__module__", namespace.__name__), patch.object(Generation, "__module__", namespace.__name__), patch.object(output, "import_module", side_effect=lambda name: modules[name]), patch.object(output, "version", side_effect=lambda name: {"transformers": "4.51.3", "safetensors": "0.5.2"}[name]):
            for changed in ("data", "config-method", "generation-method", "config-object", "generation-object"):
                with self.subTest(changed=changed):
                    model = Model(); model.generation_config = Generation()
                    record = output._sdk("model-save", model.save_pretrained)
                    scope = output.OrdinaryTrainingOutputScope(); scope._stable(record)
                    if changed == "data":
                        model.config.architectures = ["Synthetic"]
                        model.config.torch_dtype = "float32"
                        model.generation_config.max_length = 20
                        scope._stable(record)
                    else:
                        if changed == "config-method": model.config.save_pretrained = MethodType(lambda self, *a: None, model.config)
                        elif changed == "generation-method": model.generation_config.save_pretrained = MethodType(lambda self, *a: None, model.generation_config)
                        elif changed == "config-object": model.config = Config()
                        else: model.generation_config = Generation()
                        with self.assertRaises(ValueError): scope._stable(record)

    def test_real_resolver_binds_native_fast_tokenizer_backend_and_descriptor(self):
        # A built-in list operation stands in for the native synchronous save
        # descriptor. This checks receiver/binding mechanics, not Rust IO.
        class Backend(list): save = list.append
        class PreTrainedTokenizerFast(Tokenizer):
            def __init__(self): self._tokenizer = Backend()
            @property
            def backend_tokenizer(self): return self._tokenizer
        module = ModuleType("transformers.tokenization_utils_fast")
        module.PreTrainedTokenizerFast = PreTrainedTokenizerFast
        package = SimpleNamespace(Tokenizer=Backend)
        modules = {module.__name__: module, "tokenizers": package, "tokenizers.tokenizers": package,
            "transformers.tokenization_utils_base": SimpleNamespace(PreTrainedTokenizerBase=Tokenizer)}
        self.stack.close()
        with patch.object(PreTrainedTokenizerFast, "__module__", module.__name__), patch.object(output, "import_module", side_effect=lambda name: modules[name]), patch.object(output, "version", side_effect=lambda name: {"transformers": "4.51.3", "tokenizers": "0.21.4"}[name]):
            for changed in ("none", "backend", "method", "alias"):
                with self.subTest(changed=changed):
                    package.Tokenizer = Backend
                    tokenizer = PreTrainedTokenizerFast()
                    record = output._sdk("tokenizer-save", tokenizer.save_pretrained)
                    scope = output.OrdinaryTrainingOutputScope(); scope._stable(record)
                    if changed == "backend": tokenizer._tokenizer = Backend()
                    elif changed == "method": tokenizer._tokenizer.save = lambda path: None
                    elif changed == "alias": package.Tokenizer = list
                    if changed == "none":
                        scope._stable(record)
                    else:
                        with self.assertRaises(ValueError): scope._stable(record)

    def test_configuration_observation_is_bounded_and_retains_no_arbitrary_export(self):
        namespace = ModuleType("transformers.synthetic_config_bounds"); namespace.Config = Config
        with patch.object(Config, "__module__", namespace.__name__), patch.object(output, "import_module", return_value=namespace):
            for count in (32, 33):
                root = current = Config()
                for _ in range(count - 1):
                    current.child = Config(); current = current.child
                bindings = []
                if count == 32:
                    output._configuration(root, Config, ("transformers.",), bindings, set())
                    self.assertTrue(bindings)
                else:
                    with self.assertRaises(ValueError): output._configuration(root, Config, ("transformers.",), bindings, set())


if __name__ == "__main__": unittest.main()
