"""Original source observations with inert SDKs; no model weights or networking."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, contextmanager
from importlib import import_module
from pathlib import Path
import sys
import tempfile
from threading import Event
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from ..models import ExampleGenerationConfig
from ..tasks import dataset_generation_source as source
from ..tasks import dataset_preparation_resource_completion as resources
from ..tasks import example_generation as examples
from ..tasks import local_text_generation as generation
from ..tasks.model_device_completion import OriginalGeneratorSetup
from .test_model_device_completion import fixture

preparation = import_module("modules.adapters.runtime.python.worker.tasks.prepare_training_dataset")


class DatasetGenerationSourceTests(unittest.TestCase):
    def config(self, mode="causal", **updates):
        return ExampleGenerationConfig(mode="qa", model={"provider": "transformers", "modelId": "synthetic/dataset",
            "inferenceMode": mode, "device": "cpu", **updates})

    @contextmanager
    def sdk(self, *, encoder=False, chat=False):
        _generator, model, torch, fences = fixture()
        calls = []
        class Config:
            def __init__(self, reference):
                self._name_or_path, self.is_encoder_decoder = reference, encoder
        class Tokenizer:
            def __init__(self, reference):
                self.name_or_path, self.chat_template = reference, "synthetic chat" if chat else None
                self.pad_token_id, self.eos_token_id = 1, 1
        class AutoConfig:
            @classmethod
            def from_pretrained(cls, reference):
                calls.append(("config", reference)); return Config(reference)
        class AutoTokenizer:
            @classmethod
            def from_pretrained(cls, reference):
                calls.append(("tokenizer", reference)); return Tokenizer(reference)
        class AutoModel:
            @classmethod
            def from_pretrained(cls, reference, **kwargs):
                calls.append(("model", reference, kwargs)); model.config = Config(reference); return model
        class Pipeline:
            def __init__(self, reference):
                model.config = Config(reference)
                self.model, self.tokenizer = model, Tokenizer(reference)
                self.device = self._execution_device = model.device
            def __call__(self, *_args, **_kwargs):
                return [{"generated_text": "synthetic output"}]
        def pipeline(task, **kwargs):
            calls.append(("pipeline", task, kwargs)); return Pipeline(kwargs["model"])
        def snapshot_download(**kwargs):
            calls.append(("snapshot", kwargs)); return reference
        model.to = lambda *_args: model
        api = SimpleNamespace(AutoConfig=AutoConfig, AutoTokenizer=AutoTokenizer, AutoModelForCausalLM=AutoModel, pipeline=pipeline)
        hub = SimpleNamespace(snapshot_download=snapshot_download)
        with tempfile.TemporaryDirectory(prefix="dataset-source-") as directory:
            reference = str(Path(directory))
            modules = {"transformers": api, "torch": torch,
                "transformers.models.auto.configuration_auto": SimpleNamespace(AutoConfig=AutoConfig),
                "transformers.models.auto.tokenization_auto": SimpleNamespace(AutoTokenizer=AutoTokenizer),
                "transformers.models.auto.modeling_auto": SimpleNamespace(AutoModelForCausalLM=AutoModel),
                "transformers.configuration_utils": SimpleNamespace(PretrainedConfig=Config),
                "transformers.tokenization_utils_base": SimpleNamespace(PreTrainedTokenizerBase=Tokenizer),
                "transformers.modeling_utils": SimpleNamespace(PreTrainedModel=type(model)),
                "transformers.pipelines": SimpleNamespace(pipeline=pipeline),
                "transformers.pipelines.text2text_generation": SimpleNamespace(Text2TextGenerationPipeline=Pipeline),
                "huggingface_hub": hub, "huggingface_hub._snapshot_download": hub}
            with ExitStack() as stack:
                stack.enter_context(patch.dict(sys.modules, modules))
                stack.enter_context(patch.object(source, "version", side_effect=lambda name: "0.31.4" if name == "huggingface-hub" else "4.51.3"))
                stack.enter_context(patch.dict(generation._RESOLVED_MODEL_REFERENCES, {"synthetic/dataset": reference}, clear=True))
                stack.enter_context(patch.dict(generation._GENERATOR_CACHE, {}, clear=True))
                yield SimpleNamespace(api=api, hub=hub, reference=reference, calls=calls, model=model,
                    torch=torch, fences=fences, modules=modules, Pipeline=Pipeline)

    def construct(self, config, sdk):
        # Source-only test: model math and the resource estimate are inert. The
        # separate resource-composition test below uses no patched product helper.
        with patch.object(generation, "_ensure_model_load_resources", return_value=None):
            with source.dataset_generation_source_scope("generator", config, resources._CONSTRUCTORS) as observed:
                setup = OriginalGeneratorSetup()
                original = generation.get_or_create_local_text_generator(config, _original_setup=setup)
                observed.generator_result(original)
                self.assertFalse(observed.confirmed)
            self.assertFalse(setup.is_resident(original), "Cold/auto source history must never become resident.")
            setup.release()
        return original, observed

    def test_original_causal_chat_and_text2text_constructors_keep_original_arguments(self):
        for mode in ("causal", "chat", "text2text"):
            with self.subTest(mode=mode), self.sdk() as sdk:
                original, observed = self.construct(self.config(mode), sdk)
                self.assertTrue(observed.confirmed)
                self.assertIs(type(original), dict(resources._CONSTRUCTORS)[mode+"-constructor"])
                if mode == "text2text":
                    self.assertEqual(sdk.calls, [("pipeline", "text2text-generation", {"model": sdk.reference,
                        "tokenizer": sdk.reference, "model_kwargs": {"torch_dtype": "auto"}})])
                else:
                    self.assertEqual(sdk.calls, [("tokenizer", sdk.reference), ("model", sdk.reference, {"torch_dtype": "auto"})])

    def test_auto_resolution_qualifies_each_actual_original_source_order(self):
        for encoder, chat in ((True, False), (False, False), (False, True)):
            with self.subTest(encoder=encoder, chat=chat), self.sdk(encoder=encoder, chat=chat) as sdk:
                original, observed = self.construct(self.config("auto"), sdk)
                self.assertTrue(observed.confirmed)
                self.assertEqual(sdk.calls[0], ("config", sdk.reference))
                self.assertIs(type(original), generation.TransformersText2TextGenerator if encoder else
                    generation.TransformersChatGenerator if chat else generation.TransformersCausalGenerator)

    def test_cache_only_availability_requires_original_sdk_call_and_typed_result(self):
        with self.sdk() as sdk:
            config = self.config()
            with patch.object(generation, "_validate_huggingface_snapshot_path"), patch.object(generation, "_validate_snapshot_profile_result"), patch.object(
                    generation, "_to_huggingface_snapshot_handle", return_value="synthetic-handle"):
                with source.dataset_generation_source_scope("availability", config) as observed:
                    value = generation.ensure_generation_model_is_available(config)
                    observed.availability_result(value)
                self.assertTrue(observed.confirmed)
                self.assertIs(sdk.calls[0][1]["local_files_only"], True)
                self.assertEqual(value.local_path, sdk.reference)
            with source.dataset_generation_source_scope("availability", config) as missing:
                source.observe_dataset_generation_source("snapshot-local", sdk.hub.snapshot_download,
                    repo_id="synthetic/dataset", local_files_only=True)
            self.assertFalse(missing.confirmed, "An SDK return alone is not the original validated availability result.")

    def test_wrong_sdk_version_or_replaced_export_preserves_call_but_withholds_proof(self):
        for mode in ("version", "export"):
            with self.subTest(mode=mode), self.sdk() as sdk:
                if mode == "version":
                    with patch.object(source, "version", return_value="unsupported"):
                        _original, observed = self.construct(self.config(), sdk)
                else:
                    api = SimpleNamespace(**vars(sdk.api)); api.AutoTokenizer = object()
                    with patch.dict(sys.modules, {"transformers": api}):
                        # Keep the original operation reference, while its public
                        # export is different. Observation never adopts either.
                        with source.dataset_generation_source_scope("generator", self.config(), resources._CONSTRUCTORS) as observed:
                            source.observe_dataset_generation_source("tokenizer-load",
                                sdk.api.AutoTokenizer.from_pretrained, sdk.reference)
                self.assertFalse(observed.confirmed)

    def test_missing_wrong_order_or_wrong_source_result_cannot_confirm(self):
        for mode in ("missing", "order", "result"):
            with self.subTest(mode=mode), self.sdk() as sdk:
                with source.dataset_generation_source_scope("generator", self.config(), resources._CONSTRUCTORS) as observed:
                    if mode == "order":
                        source.observe_dataset_generation_source("model-load", sdk.api.AutoModelForCausalLM.from_pretrained, sdk.reference)
                    elif mode == "result":
                        source.observe_dataset_generation_source("tokenizer-load", sdk.api.AutoTokenizer.from_pretrained, sdk.reference+"-wrong")
                    observed.generator_result(generation.TransformersCausalGenerator.__new__(generation.TransformersCausalGenerator))
                self.assertFalse(observed.confirmed)

    def test_complete_constructor_with_wrong_tokenizer_reference_still_withholds_source_proof(self):
        with self.sdk() as sdk:
            original = sdk.api.AutoTokenizer.from_pretrained
            @classmethod
            def wrong(cls, reference):return original(reference+"-other")
            with patch.object(sdk.api.AutoTokenizer, "from_pretrained", wrong):
                generator, observed = self.construct(self.config(), sdk)
            self.assertIs(type(generator), generation.TransformersCausalGenerator)
            self.assertFalse(observed.confirmed)

    def test_export_change_during_original_constructor_does_not_erase_source_history(self):
        with self.sdk() as sdk:
            original, tokenizer_type = sdk.api.AutoTokenizer.from_pretrained, sdk.api.AutoTokenizer
            @classmethod
            def changed(cls, reference):
                result = original(reference)
                sdk.api.AutoTokenizer = object()
                return result
            with patch.object(tokenizer_type, "from_pretrained", changed):
                generator, observed = self.construct(self.config(), sdk)
            self.assertIs(type(generator), generation.TransformersCausalGenerator)
            self.assertFalse(observed.confirmed)

    def test_failed_original_source_call_keeps_failure_and_never_confirms(self):
        with self.sdk() as sdk:
            def failed(**_kwargs): raise RuntimeError("Synthetic source failure")
            sdk.hub.snapshot_download = failed
            with self.assertRaisesRegex(RuntimeError, "Synthetic source failure"):
                with source.dataset_generation_source_scope("availability", self.config()) as observed:
                    source.observe_dataset_generation_source("snapshot-local", failed, repo_id="synthetic/dataset", local_files_only=True)
            self.assertFalse(observed.confirmed)

    def test_held_source_call_cannot_close_while_its_original_frame_is_running(self):
        entered, finish, seen = Event(), Event(), []
        with self.sdk() as sdk:
            def held(**_kwargs):
                entered.set(); self.assertTrue(finish.wait(5)); return sdk.reference
            sdk.hub.snapshot_download = held
            def run():
                with source.dataset_generation_source_scope("availability", self.config()) as observed:
                    seen.append(observed)
                    value = source.observe_dataset_generation_source("snapshot-local", held, repo_id="synthetic/dataset", local_files_only=True)
                    observed.availability_result(generation.GenerationModelAvailability("transformers", "synthetic/dataset", False, True, value))
                return observed.confirmed
            with ThreadPoolExecutor(max_workers=1) as pool:
                future = pool.submit(run)
                try:self.assertTrue(entered.wait(3));self.assertFalse(seen[0].confirmed)
                finally:finish.set()
                self.assertTrue(future.result(5))

    def test_original_resource_scope_composes_auto_source_lookup_and_resident_device_completion(self):
        with self.sdk(encoder=True) as sdk:
            config = self.config("auto")
            original = generation.TransformersText2TextGenerator.__new__(generation.TransformersText2TextGenerator)
            original._pipeline, original._generation_params = sdk.Pipeline(sdk.reference), {}
            selected = config.model.model_copy(update={"inferenceMode": "text2text"})
            generation._GENERATOR_CACHE[generation._generator_cache_key(selected)] = original
            with resources.dataset_preparation_resource_scope(preparation.prepare_training_dataset) as owner:
                with resources.original_dataset_preparation_frame(preparation.prepare_training_dataset):
                    self.assertEqual(examples.generate_text_value("synthetic prompt", config), "synthetic output")
                    self.assertFalse(owner.confirmed)
            self.assertTrue(owner.confirmed)
            self.assertEqual(sdk.calls, [("config", sdk.reference)])

    def test_unsupported_adapter_offload_and_nested_profiles_never_borrow_standard_proof(self):
        with self.sdk() as sdk:
            for updates in ({"adapterModelId": "synthetic/adapter"}, {"memoryMode": "offload-v1"}):
                with source.dataset_generation_source_scope("availability", self.config(**updates)) as observed:
                    path = source.observe_dataset_generation_source("snapshot-local", sdk.hub.snapshot_download,
                        repo_id="synthetic/dataset", local_files_only=True)
                    observed.availability_result(generation.GenerationModelAvailability("transformers", "synthetic/dataset", False, True, path))
                self.assertFalse(observed.confirmed)
            with source.dataset_generation_source_scope("availability", self.config()) as parent:
                with source.dataset_generation_source_scope("availability", self.config()) as child: pass
            self.assertFalse(parent.confirmed); self.assertFalse(child.confirmed)

    def test_inactive_hook_keeps_the_exact_original_call_and_error_contract(self):
        calls = []
        def operation(*args, **kwargs):calls.append((args, kwargs));return "same"
        self.assertEqual(source.observe_dataset_generation_source("unknown", operation, 1, setting="same"), "same")
        self.assertEqual(calls, [((1,), {"setting": "same"})])


if __name__ == "__main__": unittest.main()
