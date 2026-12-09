"""Three original model/device observations; inert metadata, no GPU or weights."""
import gc
import sys
from threading import Thread
import unittest
from unittest.mock import patch
import weakref

from ..tasks import ordinary_training_device as devices
from .test_model_device_completion import fixture as device_fixture


def fixture(cuda=False):
    _generator, _sample, torch, calls = device_fixture()
    models = tuple(torch.nn.Module() for _ in range(3))
    for index, model in enumerate(models):
        model.device = torch.device(f"cuda:{index}" if cuda else "cpu")
        model.hf_device_map = None
        model.parameters.append(("synthetic.weight", torch.Tensor(f"cuda:{index}" if cuda else "cpu")))
    return models, torch, calls


class OriginalTrainingDeviceGroupTests(unittest.TestCase):
    def test_all_three_original_models_finish_before_scope_exit_without_claiming_a_whole_job(self):
        for cuda in (False, True):
            models, torch, calls = fixture(cuda)
            with self.subTest(cuda=cuda), patch.dict(sys.modules, {"torch": torch}):
                with devices.ordinary_training_device_scope() as scope:
                    devices.reserve_ordinary_training_device_group(models)
                    self.assertEqual(calls, []); self.assertFalse(scope.device_confirmed)
                    devices.finish_ordinary_training_device_group(models)
                    self.assertEqual(calls, [0, 1, 2] if cuda else [])
                    self.assertFalse(scope.device_confirmed)
                self.assertTrue(scope.device_confirmed)
                self.assertFalse(hasattr(scope, "confirmed"))
                self.assertIsNone(scope._model); self.assertIsNone(scope._observer)

    def test_missing_aliased_wrong_size_and_non_original_container_cannot_confirm(self):
        models, torch, calls = fixture(True)
        values = [(), models[:1], models[:2], (*models, models[0]), (models[0], models[1], models[0]), list(models)]
        for value in values:
            with self.subTest(kind=type(value).__name__, count=len(value)), patch.dict(sys.modules, {"torch": torch}):
                with devices.ordinary_training_device_scope() as scope:
                    devices.reserve_ordinary_training_device_group(value)
                    devices.finish_ordinary_training_device_group(value)
                self.assertFalse(scope.device_confirmed)
        self.assertEqual(calls, [])

    def test_reordered_rebuilt_or_replaced_group_cannot_borrow_original_identity(self):
        for mode in ("reordered", "rebuilt", "replaced"):
            models, torch, calls = fixture(True)
            with self.subTest(mode=mode), patch.dict(sys.modules, {"torch": torch}):
                with devices.ordinary_training_device_scope() as scope:
                    devices.reserve_ordinary_training_device_group(models)
                    changed = tuple(reversed(models)) if mode == "reordered" else tuple(list(models)) if mode == "rebuilt" else (models[0], models[1], object())
                    devices.finish_ordinary_training_device_group(changed)
                self.assertFalse(scope.device_confirmed)
            self.assertEqual(calls, [])

    def test_one_sync_failure_does_not_skip_other_original_observers_or_grant_completion(self):
        models, torch, calls = fixture(True)
        def synchronize(index):
            calls.append(index)
            if index == 1: raise RuntimeError("Synthetic second model synchronization failure")
        torch.cuda.synchronize = synchronize
        with patch.dict(sys.modules, {"torch": torch}), devices.ordinary_training_device_scope() as scope:
            devices.reserve_ordinary_training_device_group(models)
            observers = scope._observer
            devices.finish_ordinary_training_device_group(models)
        self.assertEqual(calls, [0, 1, 2]); self.assertFalse(scope.device_confirmed)
        self.assertTrue(all(observer._finished for observer in observers))
        self.assertTrue(all(observer._model is None and observer._before is None for observer in observers))

    def test_single_group_mixing_duplicate_reservation_and_duplicate_finish_stay_unknown(self):
        for mode in ("single-first", "group-first", "duplicate-reserve", "duplicate-finish"):
            models, torch, calls = fixture()
            with self.subTest(mode=mode), patch.dict(sys.modules, {"torch": torch}):
                with devices.ordinary_training_device_scope() as scope:
                    if mode == "single-first": devices.reserve_ordinary_training_device(models[0])
                    devices.reserve_ordinary_training_device_group(models)
                    if mode == "group-first": devices.finish_ordinary_training_device(models[0])
                    if mode == "duplicate-reserve": devices.reserve_ordinary_training_device_group(models)
                    devices.finish_ordinary_training_device_group(models)
                    if mode == "duplicate-finish": devices.finish_ordinary_training_device_group(models)
                self.assertFalse(scope.device_confirmed)

    def test_changed_graph_hook_descriptor_or_foreign_thread_cannot_confirm_three_models(self):
        for mode in ("graph", "hook", "descriptor", "foreign"):
            models, torch, calls = fixture(True)
            with self.subTest(mode=mode), patch.dict(sys.modules, {"torch": torch}):
                with devices.ordinary_training_device_scope() as scope:
                    devices.reserve_ordinary_training_device_group(models)
                    if mode == "graph": models[1].parameters.append(("late", torch.Tensor("cuda:3")))
                    elif mode == "hook": models[1]._hf_hook = object()
                    elif mode == "foreign":
                        worker = Thread(target=lambda: scope.group_complete(models))
                        worker.start(); worker.join(3); self.assertFalse(worker.is_alive())
                    if mode == "descriptor":
                        with patch.object(devices.ModelDeviceCompletion, "finish", return_value=True):
                            devices.finish_ordinary_training_device_group(models)
                    else: devices.finish_ordinary_training_device_group(models)
                self.assertFalse(scope.device_confirmed)

    def test_group_source_callbacks_cannot_reenter_and_self_confirm(self):
        for action in ("reserve", "finish"):
            models, torch, calls = fixture()
            original, entered = torch.nn.Module.modules, []
            with self.subTest(action=action), patch.dict(sys.modules, {"torch": torch}):
                with devices.ordinary_training_device_scope() as scope:
                    def modules(model):
                        if not entered:
                            entered.append(True)
                            operation = devices.reserve_ordinary_training_device_group if action == "reserve" else devices.finish_ordinary_training_device_group
                            operation(models)
                        return original(model)
                    with patch.object(torch.nn.Module, "modules", modules):
                        devices.reserve_ordinary_training_device_group(models)
                        devices.finish_ordinary_training_device_group(models)
                self.assertTrue(entered); self.assertFalse(scope.device_confirmed)

    def test_group_releases_all_model_references_after_success_missing_finish_or_exception(self):
        for mode in ("success", "missing", "exception"):
            models, torch, calls = fixture(); references = [weakref.ref(model) for model in models]
            with self.subTest(mode=mode), patch.dict(sys.modules, {"torch": torch}):
                try:
                    with devices.ordinary_training_device_scope() as scope:
                        devices.reserve_ordinary_training_device_group(models)
                        if mode != "missing": devices.finish_ordinary_training_device_group(models)
                        if mode == "exception": raise RuntimeError("Synthetic final pipeline failure")
                except RuntimeError: pass
                self.assertEqual(scope.device_confirmed, mode == "success")
                self.assertIsNone(scope._model); self.assertIsNone(scope._observer)
            del models; gc.collect(); self.assertTrue(all(reference() is None for reference in references))

    def test_inactive_group_helpers_probe_nothing_and_preserve_callers_models(self):
        models = (object(), object(), object())
        with patch.dict(sys.modules, {"torch": None}):
            self.assertIsNone(devices.reserve_ordinary_training_device_group(models))
            self.assertIsNone(devices.finish_ordinary_training_device_group(models))


if __name__ == "__main__": unittest.main()
