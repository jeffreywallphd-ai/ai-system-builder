"""No weights: original graph/input identities, device fences and ref cleanup."""
import gc
import sys
import unittest
import weakref
from unittest.mock import patch

from ..tasks.model_device_completion import ModelDeviceCompletion
from ..tasks import local_text_generation as generation


def fixture(*args, **kwargs):
    from .test_original_conversation_task import StandardGenerationCompletionTests
    return StandardGenerationCompletionTests().fixture(*args, **kwargs)


class ModelDeviceCompletionTests(unittest.TestCase):
    def test_captures_original_input_and_all_model_devices_and_syncs_once(self):
        _generator, model, torch, calls = fixture("cuda:0", {"secondary": "cuda:2"})
        inputs = [torch.Tensor("cuda:1")]
        with patch.dict(sys.modules, {"torch": torch}):
            completion = ModelDeviceCompletion(model, inputs=inputs)
            self.assertEqual(calls, [])
            self.assertTrue(completion.finish())
            self.assertEqual(calls, [0, 1, 2])
            model.device = torch.device("meta")
            self.assertTrue(completion.finish())
            self.assertEqual(calls, [0, 1, 2])

    def test_finish_releases_original_model_and_input_references(self):
        generator, model, torch, _calls = fixture()
        tensor = torch.Tensor("cpu")
        model_ref, input_ref = weakref.ref(model), weakref.ref(tensor)
        with patch.dict(sys.modules, {"torch": torch}):
            completion = ModelDeviceCompletion(model, inputs=(tensor,))
            self.assertTrue(completion.finish())
        del generator, model, tensor
        gc.collect()
        self.assertIsNone(model_ref())
        self.assertIsNone(input_ref())

    def test_failed_finish_also_drops_references_and_never_retries(self):
        generator, model, torch, calls = fixture("cuda:0")
        model_ref = weakref.ref(model)
        with patch.dict(sys.modules, {"torch": torch}):
            completion = ModelDeviceCompletion(model)
            torch.cuda.synchronize = lambda _index: (_ for _ in ()).throw(RuntimeError("synthetic"))
            self.assertFalse(completion.finish())
            torch.cuda.synchronize = calls.append
            self.assertFalse(completion.finish())
        del generator, model
        gc.collect()
        self.assertIsNone(model_ref())
        self.assertEqual(calls, [])

    def test_unknown_input_or_input_placement_drift_cannot_confirm(self):
        for kind in ("unknown", "drift"):
            _generator, model, torch, calls = fixture()
            tensor = object() if kind == "unknown" else torch.Tensor("cpu")
            with patch.dict(sys.modules, {"torch": torch}):
                completion = ModelDeviceCompletion(model, inputs=(tensor,))
                if kind == "drift":
                    tensor.device = torch.device("cuda:1")
                self.assertFalse(completion.finish())
            self.assertEqual(calls, [])

    def test_new_hook_tensor_or_module_graph_drift_cannot_confirm(self):
        for change in ("hook", "parameter", "graph"):
            _generator, model, torch, calls = fixture()
            with patch.dict(sys.modules, {"torch": torch}):
                completion = ModelDeviceCompletion(model)
                if change == "hook":
                    model._forward_hooks = {1: object()}
                elif change == "parameter":
                    model.parameters.append(("late", torch.Tensor("cuda:1")))
                else:
                    torch.nn.Module.modules = lambda self: iter((self, object()))
                self.assertFalse(completion.finish())
            self.assertEqual(calls, [])

    def test_conversation_observer_keeps_generator_identity_and_drops_it(self):
        generator, model, torch, calls = fixture("cuda:0", pipeline=True)
        generator_ref, model_ref = weakref.ref(generator), weakref.ref(model)
        with patch.dict(sys.modules, {"torch": torch}):
            completion = generation.capture_standard_generation_completion(generator)
            self.assertTrue(completion())
            self.assertTrue(completion())
        del generator, model
        gc.collect()
        self.assertIsNone(generator_ref())
        self.assertIsNone(model_ref())
        self.assertEqual(calls, [0])


if __name__ == "__main__":
    unittest.main()
