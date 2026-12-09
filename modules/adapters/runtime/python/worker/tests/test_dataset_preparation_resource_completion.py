"""Original Dataset software lifetime tests; no weights or runtime processes."""
from concurrent.futures import ThreadPoolExecutor
import csv
from importlib import import_module
import json
from pathlib import Path
import sys
import tempfile
from threading import Event
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from ..models import ExampleGenerationConfig, PrepareTrainingDatasetRequest
from ..tasks import dataset_preparation_resource_completion as resources
from ..tasks import example_generation as examples
from ..tasks import local_text_generation as generation
from ..tasks.markdown_chunking import MarkdownChunk
from .test_model_device_completion import fixture

preparation = import_module("modules.adapters.runtime.python.worker.tasks.prepare_training_dataset")


class DatasetPreparationResourceTests(unittest.TestCase):
    def config(self):
        return ExampleGenerationConfig(mode="qa", model={"provider": "transformers",
            "modelId": "synthetic/dataset", "inferenceMode": "text2text", "device": "cpu"})

    def generator(self, operation=lambda: "synthetic output"):
        original, model, torch, calls = fixture("cuda:0", pipeline=True)
        class Pipeline:
            def __init__(self):
                self.model, self.device, self._execution_device = model, model.device, model.device
            def __call__(self, *_args, **_kwargs):
                return [{"generated_text": operation()}]
        original._pipeline, original._generation_params = Pipeline(), {}
        return original, torch, calls

    def scope(self):
        return resources.dataset_preparation_resource_scope(preparation.prepare_training_dataset)

    def frame(self, **kwargs):
        return resources.original_dataset_preparation_frame(preparation.prepare_training_dataset, **kwargs)

    def resident(self, original):
        return patch.dict(generation._GENERATOR_CACHE,
            {generation._generator_cache_key(self.config().model): original}, clear=True)

    def test_actual_provided_rows_producer_keeps_outputs_and_closes_original_frame(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); source = root / "source.csv"
            with source.open("w", encoding="utf-8", newline="") as stream:
                writer = csv.DictWriter(stream, fieldnames=["instruction", "output"])
                writer.writeheader(); writer.writerows([{"instruction": "First?", "output": "First answer"},
                    {"instruction": "Second?", "output": "Second answer"}])
            output = root / "output"; output.mkdir()
            payload = PrepareTrainingDatasetRequest.model_validate({"sourceInputs": [{"artifactId": "synthetic.rows",
                "localPath": str(source), "mediaType": "text/csv"}], "recipe": {"task": {
                "taskType": "llm-instruction", "textInputMode": "provided", "sourceContextPolicy": "omit",
                "providedRowMapping": {"instructionColumn": "instruction", "outputColumn": "output"}}},
                "split": {"trainRatio": 0.8, "testRatio": 0.2, "seed": 42},
                "output": {"format": "jsonl", "destinations": {"local": {"enabled": True}}}})
            with self.scope() as owner:
                self.assertFalse(owner.confirmed)
                result = preparation.prepare_training_dataset(payload, output_directory=output)
                self.assertFalse(owner.confirmed, "The surrounding original scope is still open.")
            self.assertTrue(owner.confirmed)
            rows = [json.loads(line) for item in result.outputs if item.role == "dataset"
                for line in Path(item.tempPath).read_text(encoding="utf-8").splitlines()]
            self.assertEqual({row["instruction"]: row["output"] for row in rows},
                {"First?": "First answer", "Second?": "Second answer"})
            self.assertTrue(all(Path(item.tempPath).is_relative_to(output) for item in result.outputs))

    def test_real_example_entry_and_original_generator_method_use_device_fence(self):
        original, torch, calls = self.generator()
        with patch.dict(sys.modules, {"torch": torch}), self.resident(original), self.scope() as owner:
            with self.frame():
                self.assertEqual(examples.generate_text_value("synthetic prompt", self.config()), "synthetic output")
                self.assertFalse(owner.confirmed)
        self.assertTrue(owner.confirmed)
        self.assertEqual(calls, [0, 0], "Original resident setup and original inference each fence once.")

    def test_held_original_inference_cannot_confirm_before_its_return(self):
        entered, finish = Event(), Event(); seen = []
        def action():
            entered.set(); self.assertTrue(finish.wait(5)); return "synthetic output"
        original, torch, calls = self.generator(action)
        def run():
            with self.scope() as owner:
                seen.append(owner)
                with self.frame():
                    value = examples.generate_text_value("synthetic prompt", self.config())
            return value, owner.confirmed
        with patch.dict(sys.modules, {"torch": torch}), self.resident(original), ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(run)
            try:
                self.assertTrue(entered.wait(3)); self.assertFalse(seen[0].confirmed)
                self.assertEqual(calls, [0], "Inference has not yet supplied its device fence.")
            finally:
                finish.set()
            self.assertEqual(future.result(timeout=3), ("synthetic output", True))

    def test_qa_and_structured_example_routes_keep_original_generation_contracts(self):
        for mode in ("qa", "structured"):
            with self.subTest(mode=mode):
                text = "Refund requests are accepted within 30 days."
                outputs = iter(["What is the refund period?", text] if mode == "qa" else [json.dumps({
                    "schemaVersion": "1", "taskType": "llm-instruction", "status": "ok", "example": {
                        "instruction": "Answer the input using only the provided context.",
                        "input": "When are refund requests accepted?", "output": text}})])
                original, torch, calls = self.generator(lambda: next(outputs))
                chunks = [MarkdownChunk(artifact_id="synthetic", chunk_index=0, text=text)]
                with patch.dict(sys.modules, {"torch": torch}), self.resident(original), self.scope() as owner:
                    with self.frame():
                        rows = (examples.generate_qa_examples_for_chunks(chunks, self.config()) if mode == "qa" else
                            examples.generate_task_examples_for_chunks(chunks, self.config(), "llm-instruction", {}))
                self.assertTrue(owner.confirmed); self.assertEqual(len(rows), 1)
                self.assertEqual(rows[0].answer, text)
                self.assertEqual(calls, [0, 0, 0] if mode == "qa" else [0, 0])

    def test_unknown_device_or_failed_fence_stays_unknown_after_valid_result(self):
        for mode in ("device", "fence"):
            with self.subTest(mode=mode):
                original, torch, _calls = self.generator()
                if mode == "device": original._pipeline.model.device = torch.device("meta")
                else: torch.cuda.synchronize = lambda _index: (_ for _ in ()).throw(RuntimeError("Synthetic fence failure"))
                with patch.dict(sys.modules, {"torch": torch}), self.resident(original), self.scope() as owner:
                    with self.frame():
                        self.assertEqual(examples.generate_text_value("synthetic prompt", self.config()), "synthetic output")
                self.assertFalse(owner.confirmed)

    def test_borrowed_generator_cannot_start_work_after_the_original_frame_closes(self):
        effects = []
        original, torch, _calls = self.generator(lambda: effects.append(True) or "synthetic output")
        with patch.dict(sys.modules, {"torch": torch}), self.resident(original), self.scope() as owner:
            with self.frame():
                borrowed = resources.dataset_local_generator(generation.get_or_create_local_text_generator,
                    self.config(), allow_offload=True)
            with self.assertRaises(resources.DatasetPreparationResourceError): borrowed.generate_text("late")
        self.assertFalse(owner.confirmed); self.assertEqual(effects, [])

    def test_failed_original_inference_still_fences_before_resource_retirement(self):
        def failed():
            raise ValueError("Synthetic inference refusal")
        original, torch, calls = self.generator(failed)
        with patch.dict(sys.modules, {"torch": torch}), self.resident(original), self.scope() as owner:
            with self.assertRaisesRegex(ValueError, "Synthetic inference refusal"), self.frame():
                examples.generate_text_value("synthetic prompt", self.config())
        self.assertTrue(owner.confirmed, "Business failure is separate from known physical completion.")
        self.assertEqual(calls, [0, 0])

    def test_source_attempt_custom_delegate_and_missing_entry_never_confirm(self):
        for mode in ("source", "custom", "missing"):
            with self.subTest(mode=mode), self.scope() as owner:
                if mode != "missing":
                    with self.frame(custom=mode == "custom"):
                        if mode == "source": resources.dataset_model_source_attempted()
            self.assertFalse(owner.confirmed)

    def test_changed_helper_or_generation_method_refuses_without_substitute_dispatch(self):
        original, torch, _calls = self.generator(); invoked = []
        for mode in ("helper", "method", "instance"):
            with self.subTest(mode=mode), patch.dict(sys.modules, {"torch": torch}), self.resident(original), self.scope() as owner:
                with self.assertRaises(resources.DatasetPreparationResourceError), self.frame():
                    if mode == "helper":
                        with patch.object(examples, "_strip_reasoning_blocks", lambda value: invoked.append(value)):
                            examples.generate_text_value("synthetic prompt", self.config())
                    elif mode == "method":
                        with patch.object(type(original), "generate_text", lambda *_a, **_k: invoked.append(True)):
                            examples.generate_text_value("synthetic prompt", self.config())
                    else:
                        with patch.object(original, "generate_text", lambda *_a, **_k: invoked.append(True)):
                            examples.generate_text_value("synthetic prompt", self.config())
            self.assertFalse(owner.confirmed)
        self.assertEqual(invoked, [])

    def test_nested_or_reentered_original_frames_remain_unknown(self):
        with self.scope() as parent:
            with self.frame():
                with self.scope() as child:
                    with self.frame(): pass
        self.assertFalse(parent.confirmed); self.assertFalse(child.confirmed)
        with self.scope() as owner:
            with self.frame(): pass
            with self.assertRaises(resources.DatasetPreparationResourceError), self.frame(): pass
        self.assertFalse(owner.confirmed)

    def test_foreign_source_or_factory_return_cannot_supply_original_proof(self):
        effects = []
        with self.assertRaises(resources.DatasetPreparationResourceError):
            with resources.dataset_preparation_resource_scope(lambda: effects.append(True)) as owner:
                self.fail("A foreign entry must not be admitted.")
        self.assertEqual(effects, [])
        with self.scope() as owner:
            with self.assertRaises(resources.DatasetPreparationResourceError), self.frame():
                resources.dataset_local_generator(lambda *_a, **_k: effects.append(True), self.config())
        self.assertFalse(owner.confirmed); self.assertEqual(effects, [])

    def test_inactive_generation_keeps_the_exact_existing_factory_contract(self):
        calls = []
        def factory(config, **kwargs):
            calls.append((config, kwargs)); return SimpleNamespace(generate_text=lambda *_a, **_k: "synthetic")
        with patch.object(examples, "get_or_create_local_text_generator", factory):
            config = self.config()
            self.assertEqual(examples.generate_text_value("prompt", config), "synthetic")
        self.assertEqual(calls, [(config, {"allow_offload": True})])

    def test_replaced_availability_or_constructor_cannot_borrow_original_source_facts(self):
        effects = []
        with self.scope() as owner:
            with self.assertRaises(resources.DatasetPreparationResourceError), self.frame():
                resources.dataset_model_availability(lambda _config: effects.append("source"), self.config())
        self.assertFalse(owner.confirmed)
        original, torch, _calls = self.generator()
        with patch.dict(sys.modules, {"torch": torch}), self.resident(original), self.scope() as owner:
            with self.assertRaises(resources.DatasetPreparationResourceError), self.frame():
                with patch.object(type(original), "__init__", lambda *_a, **_k: effects.append("constructor")):
                    examples.generate_text_value("prompt", self.config())
        self.assertFalse(owner.confirmed)
        self.assertEqual(effects, [])
        with self.scope() as owner:
            with self.assertRaises(resources.DatasetPreparationResourceError), self.frame():
                with patch.object(generation, "GenerationModelAvailability", lambda *_a, **_k: effects.append("type")):
                    resources.dataset_model_availability(generation.ensure_generation_model_is_available, self.config())
        self.assertFalse(owner.confirmed)
        self.assertEqual(effects, [])


if __name__ == "__main__":
    unittest.main()
