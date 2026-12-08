"""Controlled original-model device facts; no weights, training or GPU use."""
import gc
import sys
from threading import Thread
import unittest
from unittest.mock import patch
import weakref

from ..tasks import ordinary_training_device as devices
from .test_model_device_completion import fixture


class OrdinaryTrainingDeviceTests(unittest.TestCase):
    def test_cpu_and_known_cuda_observation_waits_for_final_pipeline_boundary(self):
        for device, mapping, expected in (("cpu", None, []), ("cuda:0", {"other": "cuda:2"}, [0, 2])):
            with self.subTest(device=device):
                _, model, torch, calls = fixture(device, mapping)
                with patch.dict(sys.modules, {"torch": torch}):
                    with devices.ordinary_training_device_scope() as scope:
                        devices.reserve_ordinary_training_device(model)
                        # A Trainer return/terminal result alone is insufficient.
                        self.assertEqual(calls, []); self.assertFalse(scope.device_confirmed)
                        devices.finish_ordinary_training_device(model)
                        self.assertEqual(calls, expected); self.assertFalse(scope.device_confirmed)
                    self.assertTrue(scope.device_confirmed)
                    self.assertFalse(hasattr(scope, "confirmed"), "A device fact is not a whole-job proof.")

    def test_empty_partial_exception_and_duplicate_observations_remain_unknown(self):
        _, model, torch, _ = fixture()
        for mode in ("empty", "partial", "duplicate-reserve", "duplicate-finish", "exception"):
            with self.subTest(mode=mode), patch.dict(sys.modules, {"torch": torch}):
                try:
                    with devices.ordinary_training_device_scope() as scope:
                        if mode == "empty": continue
                        devices.reserve_ordinary_training_device(model)
                        if mode == "partial": continue
                        if mode == "duplicate-reserve": devices.reserve_ordinary_training_device(model)
                        devices.finish_ordinary_training_device(model)
                        if mode == "duplicate-finish": devices.finish_ordinary_training_device(model)
                        if mode == "exception": raise RuntimeError("Synthetic late failure")
                except RuntimeError:
                    pass
                finally:
                    self.assertFalse(scope.device_confirmed)

    def test_different_model_graph_drift_hooks_or_device_error_do_not_qualify(self):
        for mode in ("replacement", "graph", "hook", "sync"):
            _, model, torch, _ = fixture("cuda:0")
            with self.subTest(mode=mode), patch.dict(sys.modules, {"torch": torch}):
                with devices.ordinary_training_device_scope() as scope:
                    devices.reserve_ordinary_training_device(model)
                    if mode == "replacement": model = object()
                    if mode == "graph": model.parameters.append(("new", torch.Tensor("cuda:0")))
                    if mode == "hook": model._hf_hook = object()
                    if mode == "sync": torch.cuda.synchronize = lambda _: (_ for _ in ()).throw(RuntimeError("Synthetic sync failure"))
                    devices.finish_ordinary_training_device(model)
                self.assertFalse(scope.device_confirmed)

    def test_existing_parameter_values_can_change_without_replacing_the_original_graph(self):
        _, model, torch, _ = fixture()
        tensor = torch.Tensor("cpu"); model.parameters.append(("weight", tensor))
        with patch.dict(sys.modules, {"torch": torch}), devices.ordinary_training_device_scope() as scope:
            devices.reserve_ordinary_training_device(model)
            tensor.value = 42  # Ordinary training updates values, not ownership.
            devices.finish_ordinary_training_device(model)
        self.assertTrue(scope.device_confirmed)

    def test_nested_or_foreign_thread_work_cannot_borrow_the_original_scope(self):
        _, model, torch, _ = fixture()
        with patch.dict(sys.modules, {"torch": torch}):
            with devices.ordinary_training_device_scope() as parent:
                devices.reserve_ordinary_training_device(model)
                with devices.ordinary_training_device_scope() as child:
                    devices.reserve_ordinary_training_device(model)
                    devices.finish_ordinary_training_device(model)
                devices.finish_ordinary_training_device(model)
            self.assertFalse(parent.device_confirmed); self.assertFalse(child.device_confirmed)
            with devices.ordinary_training_device_scope() as scope:
                devices.reserve_ordinary_training_device(model)
                worker = Thread(target=lambda: scope.pipeline_complete(model))
                worker.start(); worker.join(timeout=3)
                self.assertFalse(worker.is_alive())
                devices.finish_ordinary_training_device(model)
            self.assertFalse(scope.device_confirmed)

    def test_scope_drops_observer_model_references_on_success_and_failure(self):
        for finish in (True, False):
            generator, model, torch, _ = fixture(); model_ref = weakref.ref(model)
            with patch.dict(sys.modules, {"torch": torch}):
                with devices.ordinary_training_device_scope() as scope:
                    devices.reserve_ordinary_training_device(model)
                    if finish: devices.finish_ordinary_training_device(model)
                self.assertEqual(scope.device_confirmed, finish)
            del generator, model; gc.collect()
            self.assertIsNone(model_ref())

    def test_helpers_outside_a_scope_do_not_load_torch_or_change_training(self):
        with patch.dict(sys.modules, {"torch": None}):
            self.assertIsNone(devices.reserve_ordinary_training_device(object()))
            self.assertIsNone(devices.finish_ordinary_training_device(object()))

    def test_replaced_observer_finish_descriptor_cannot_supply_a_device_fact(self):
        _, model, torch, _ = fixture()
        with patch.dict(sys.modules, {"torch": torch}), devices.ordinary_training_device_scope() as scope:
            devices.reserve_ordinary_training_device(model)
            with patch.object(devices._DEVICE_TYPE, "finish", return_value=True) as replacement:
                devices.finish_ordinary_training_device(model)
                replacement.assert_not_called()
        self.assertFalse(scope.device_confirmed)

    def test_graph_callbacks_cannot_reenter_reservation_or_finish_and_self_confirm(self):
        for phase in ("reserve", "finish"):
            _, model, torch, _ = fixture()
            original_modules = torch.nn.Module.modules
            def modules(value):
                if phase == "reserve": devices.reserve_ordinary_training_device(value)
                else: devices.finish_ordinary_training_device(value)
                return original_modules(value)
            with self.subTest(phase=phase), patch.dict(sys.modules, {"torch": torch}):
                with devices.ordinary_training_device_scope() as scope:
                    if phase == "reserve":
                        with patch.object(torch.nn.Module, "modules", modules):
                            devices.reserve_ordinary_training_device(model)
                        devices.finish_ordinary_training_device(model)
                    else:
                        devices.reserve_ordinary_training_device(model)
                        with patch.object(torch.nn.Module, "modules", modules):
                            devices.finish_ordinary_training_device(model)
                self.assertFalse(scope.device_confirmed)


if __name__ == "__main__": unittest.main()
