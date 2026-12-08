"""Inert source SDK fixtures; no Torch, weights, downloads or accuracy checks."""
from contextlib import ExitStack
import gc
from pathlib import Path
import sys
from threading import Thread
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import patch
import weakref

from ..tasks import ordinary_training_source as source


def fixture():
    module = ModuleType("transformers.synthetic_source")
    calls = []
    class Dataset:
        def __init__(self):
            self._format_type, self._format_kwargs = None, {}
            self.column_names = ["text"]
        def __len__(self): return 1
        def map(self, function, **kwargs):
            function({"text": ["Synthetic source"]})
            return Dataset()
    class DatasetDict(dict):
        def map(self, callback, **kwargs):
            calls.append("dataset-map")
            return DatasetDict({name: split.map(callback, **kwargs) for name, split in dict.items(self)})
    def load_dataset(*args, **kwargs):
        calls.append("dataset-load")
        return DatasetDict(train=Dataset())
    class Tokenizer:
        def __init__(self, reference):
            self.name_or_path, self.pad_token = reference, "<pad>"
        def __len__(self): return 8
        def __call__(self, texts, **kwargs): return {"input_ids": [[1] for _ in texts]}
    class Model:
        def __init__(self, reference): self.config = SimpleNamespace(_name_or_path=reference)
    class AutoTokenizer:
        @classmethod
        def from_pretrained(cls, reference, **kwargs):
            calls.append("tokenizer-load")
            return Tokenizer(reference)
    class BaseAutoModel:
        @classmethod
        def from_pretrained(cls, reference, **kwargs):
            calls.append("model-load")
            result = Model(reference)
            return module.model_return(result)
    class AutoModel(BaseAutoModel): pass
    for cls in (Tokenizer, Model):
        cls.__module__ = module.__name__
        setattr(module, cls.__name__, cls)
    module.AutoTokenizer, module.AutoModel = AutoTokenizer, AutoModel
    module.DatasetDict, module.Dataset, module.load_dataset = DatasetDict, Dataset, load_dataset
    module.model_return = lambda result: result
    model_bindings = ((module, "AutoTokenizer", AutoTokenizer), (module, "AutoModel", AutoModel),
        (module, "Tokenizer", Tokenizer), (module, "Model", Model),
        (BaseAutoModel, "from_pretrained", BaseAutoModel.from_pretrained),
        (AutoTokenizer, "from_pretrained", AutoTokenizer.from_pretrained))
    def sdk(kind):
        if kind in ("dataset-load", "dataset-map"):
            return ((module, "load_dataset", load_dataset), (DatasetDict, "map", DatasetDict.map),
                (Dataset, "map", Dataset.map)), (load_dataset, DatasetDict, Dataset)
        return model_bindings, (AutoTokenizer, AutoModel, Tokenizer, Model)
    module.sdk, module.calls = sdk, calls
    return module


class SourceScopeTests(unittest.TestCase):
    def setUp(self):
        self.sdk = fixture()
        self.stack = ExitStack(); self.addCleanup(self.stack.close)
        self.stack.enter_context(patch.dict(sys.modules, {self.sdk.__name__: self.sdk}))
        self.stack.enter_context(patch.object(source, "_sdk", self.sdk.sdk))
        self.reference = str(Path.cwd() / "synthetic-model")
        self.files = {"train": [str(Path.cwd() / "synthetic.jsonl")]}

    def journey(self, *, reference=None, tokenizer_kwargs=None, map_kwargs=None, dataset_operation=None):
        m = self.sdk; reference = self.reference if reference is None else reference
        loaded = source.observe_ordinary_training_source("dataset-load", dataset_operation or m.load_dataset,
            "json", data_files=self.files)
        tokenizer = source.observe_ordinary_training_source("tokenizer-load", m.AutoTokenizer.from_pretrained,
            reference, **({"use_fast": True} if tokenizer_kwargs is None else tokenizer_kwargs))
        model = source.observe_ordinary_training_source("model-load", m.AutoModel.from_pretrained, reference)
        mapped = source.observe_ordinary_training_source("dataset-map", loaded.map, lambda batch: batch,
            **({"batched": True, "remove_columns": ["text"]} if map_kwargs is None else map_kwargs))
        return loaded, tokenizer, model, mapped

    def test_complete_original_source_calls_freeze_only_after_exit_and_release_references(self):
        with source.ordinary_training_source_scope() as scope:
            values = self.journey()
            refs = [weakref.ref(value) for value in values]
            self.assertFalse(scope.source_confirmed)
        self.assertTrue(scope.source_confirmed)
        self.assertEqual(self.sdk.calls, list(source._ORDER))
        self.assertEqual(scope._records, [])
        del values; gc.collect()
        self.assertTrue(all(ref() is None for ref in refs))
        self.assertFalse(hasattr(scope, "confirmed"))

    def test_inactive_helper_does_not_import_or_observe_sdk(self):
        with patch.object(source, "_sdk", side_effect=AssertionError("Inactive SDK inspection")):
            self.journey(reference="remote/synthetic")
        self.assertEqual(self.sdk.calls, list(source._ORDER))

    def test_unsupported_inputs_run_existing_operations_once_without_a_fact(self):
        for changes in ({"reference": "remote/synthetic"}, {"tokenizer_kwargs": {"use_fast": 1}},
                {"tokenizer_kwargs": {"use_fast": True, "trust_remote_code": True}},
                {"map_kwargs": {"batched": True, "remove_columns": ["text"], "num_proc": 2}}):
            with self.subTest(changes=changes):
                self.sdk.calls.clear()
                with source.ordinary_training_source_scope() as scope: self.journey(**changes)
                self.assertFalse(scope.source_confirmed)
                self.assertEqual(self.sdk.calls, list(source._ORDER))

    def test_relative_dataset_selection_is_unconfirmed_without_rewriting_arguments(self):
        self.files = {"train": ["synthetic.jsonl"]}
        with source.ordinary_training_source_scope() as scope: self.journey()
        self.assertFalse(scope.source_confirmed)
        self.assertEqual(self.sdk.calls, list(source._ORDER))

    def test_redirected_adapter_and_custom_results_are_denied_at_actual_return(self):
        for mode in ("redirect", "adapter", "wrong-result"):
            with self.subTest(mode=mode):
                def mutate(model):
                    if mode == "redirect": model.config._name_or_path = "other/synthetic"
                    elif mode == "adapter": model._hf_peft_config_loaded = True
                    else: return object()
                    return model
                self.sdk.model_return = mutate
                with source.ordinary_training_source_scope() as scope:
                    self.journey()
                self.assertFalse(scope.source_confirmed)

    def test_completed_source_facts_are_not_reinterpreted_by_later_model_changes(self):
        with source.ordinary_training_source_scope() as scope:
            values = self.journey()
            values[2].peft_config = {"default": "synthetic-lora"}
            values[2].config._name_or_path = "later/pipeline-value"
            self.assertTrue(all(item["result"] is None for item in scope._records))
        self.assertTrue(scope.source_confirmed)

    def test_changed_actual_split_map_and_custom_format_cannot_supply_source_evidence(self):
        for mode in ("shadow", "foreign-receiver", "custom-format"):
            with self.subTest(mode=mode), source.ordinary_training_source_scope() as scope:
                m = self.sdk
                loaded = source.observe_ordinary_training_source("dataset-load", m.load_dataset, "json", data_files=self.files)
                source.observe_ordinary_training_source("tokenizer-load", m.AutoTokenizer.from_pretrained, self.reference, use_fast=True)
                source.observe_ordinary_training_source("model-load", m.AutoModel.from_pretrained, self.reference)
                split = loaded["train"]
                if mode == "shadow": split.map = lambda *a, **kw: m.Dataset()
                elif mode == "foreign-receiver": split.map = m.Dataset().map
                else: split._format_type = "custom"
                source.observe_ordinary_training_source("dataset-map", loaded.map, lambda batch: batch, batched=True, remove_columns=["text"])
            self.assertFalse(scope.source_confirmed)

    def test_probe_bounds_do_not_rewrite_or_repeat_existing_sdk_calls(self):
        for count in (1024, 1025):
            self.files = {"train": [str(Path.cwd() / "synthetic.jsonl")] * count}
            self.sdk.calls.clear()
            with source.ordinary_training_source_scope() as scope: self.journey()
            self.assertEqual(scope.source_confirmed, count == 1024)
            self.assertEqual(self.sdk.calls, list(source._ORDER))

    def test_sdk_bindings_are_checked_again_after_pipeline_work(self):
        original = self.sdk.load_dataset
        with source.ordinary_training_source_scope() as scope:
            self.journey()
            self.sdk.load_dataset = lambda *a, **kw: None
        self.sdk.load_dataset = original
        self.assertFalse(scope.source_confirmed)

    def test_empty_incomplete_wrong_order_duplicate_and_nested_never_confirm(self):
        with source.ordinary_training_source_scope() as empty: pass
        self.assertFalse(empty.source_confirmed)
        with source.ordinary_training_source_scope() as incomplete:
            source.observe_ordinary_training_source("dataset-load", self.sdk.load_dataset, "json", data_files=self.files)
        self.assertFalse(incomplete.source_confirmed)
        with source.ordinary_training_source_scope() as duplicate:
            self.journey(); self.journey()
        self.assertFalse(duplicate.source_confirmed)
        with source.ordinary_training_source_scope() as outer:
            self.journey()
            with source.ordinary_training_source_scope() as inner: self.journey()
        self.assertFalse(outer.source_confirmed); self.assertFalse(inner.source_confirmed)

    def test_failure_and_unavailable_sdk_preserve_actual_operation_semantics(self):
        def fail(*a, **kw): raise RuntimeError("Synthetic source failure")
        with source.ordinary_training_source_scope() as failed:
            with self.assertRaisesRegex(RuntimeError, "Synthetic source failure"):
                self.journey(dataset_operation=fail)
        self.assertFalse(failed.source_confirmed)
        with patch.object(source, "_sdk", side_effect=ValueError("Unsupported SDK")):
            with source.ordinary_training_source_scope() as unknown: self.journey()
        self.assertFalse(unknown.source_confirmed)

    def test_reentry_and_foreign_thread_cannot_qualify_original_scope(self):
        with source.ordinary_training_source_scope() as scope:
            self.journey()
            t = Thread(target=lambda: scope.call("dataset-load", self.sdk.load_dataset, "json", data_files=self.files))
            t.start(); t.join(5); self.assertFalse(t.is_alive())
        self.assertFalse(scope.source_confirmed)
        original = self.sdk.AutoTokenizer.from_pretrained
        def reentrant(reference, **kwargs):
            source.observe_ordinary_training_source("dataset-load", self.sdk.load_dataset, "json", data_files=self.files)
            return original(reference, **kwargs)
        with patch.object(self.sdk.AutoTokenizer, "from_pretrained", reentrant):
            with source.ordinary_training_source_scope() as nested: self.journey()
        self.assertFalse(nested.source_confirmed)

    def test_actual_sdk_resolver_binds_public_aliases_to_canonical_modules_and_versions(self):
        m = self.sdk
        base = m.AutoModel.__bases__[0]
        modules = {
            "datasets": SimpleNamespace(load_dataset=m.load_dataset, DatasetDict=m.DatasetDict, Dataset=m.Dataset),
            "datasets.load": SimpleNamespace(load_dataset=m.load_dataset),
            "datasets.dataset_dict": SimpleNamespace(DatasetDict=m.DatasetDict),
            "datasets.arrow_dataset": SimpleNamespace(Dataset=m.Dataset),
            "transformers": SimpleNamespace(AutoTokenizer=m.AutoTokenizer, AutoModelForCausalLM=m.AutoModel),
            "transformers.models.auto.auto_factory": SimpleNamespace(_BaseAutoModelClass=base),
            "transformers.models.auto.tokenization_auto": SimpleNamespace(AutoTokenizer=m.AutoTokenizer),
            "transformers.models.auto.modeling_auto": SimpleNamespace(AutoModelForCausalLM=m.AutoModel),
            "transformers.modeling_utils": SimpleNamespace(PreTrainedModel=m.Model),
            "transformers.tokenization_utils_base": SimpleNamespace(PreTrainedTokenizerBase=m.Tokenizer),
        }
        # End the fixture override: exercise the real finite SDK resolver.
        self.stack.close()
        with patch.dict(sys.modules, {m.__name__: m}), patch.object(source, "import_module", side_effect=lambda name: modules[name] if name in modules else m), patch.object(source, "version", side_effect=lambda name: {"datasets": "5.0.1", "transformers": "4.51.3"}[name]):
            with source.ordinary_training_source_scope() as scope: self.journey()
            self.assertTrue(scope.source_confirmed)
            modules["datasets"].load_dataset = lambda **kw: None
            with source.ordinary_training_source_scope() as replaced: self.journey()
            self.assertFalse(replaced.source_confirmed)
            with patch.object(source, "version", return_value="unsupported"):
                with source.ordinary_training_source_scope() as version: self.journey()
            self.assertFalse(version.source_confirmed)


if __name__ == "__main__": unittest.main()
