"""Original driver control flow using inert SDK objects, never model training."""
from collections import namedtuple
from concurrent.futures import Future
from enum import Enum
import gc
import sys
from threading import Thread, Event
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import patch
import weakref

from ..tasks import ordinary_training_driver as drivers


def fixture():
    module = ModuleType("synthetic_original_trainer_sdk")
    module.calls = []
    module.DistributedType = Enum("DistributedType", {"NO": "NO", "OTHER": "OTHER"})
    module.TrainOutput = namedtuple("TrainOutput", "global_step training_loss metrics")
    class TrainingArguments:
        def __init__(self):
            self.dataloader_num_workers = 0; self.dataloader_persistent_workers = False
            self.dataloader_prefetch_factor = None; self.skip_memory_metrics = True
            self.push_to_hub = self.torch_compile = False
            self.deepspeed = None; self.report_to = []; self.fsdp = []; self._n_gpu = 0
            self.output_dir = "synthetic-not-accessed"; self.num_train_epochs = 1
            self.max_steps = self.gradient_accumulation_steps = self.per_device_train_batch_size = 1
    class TrainerCallback:
        def on_train_begin(self, *args, **kwargs): pass
        def on_train_end(self, *args, **kwargs): pass
        def on_evaluate(self, *args, **kwargs): pass
        def on_predict(self, *args, **kwargs): pass
        def on_log(self, *args, **kwargs): pass
        def on_step_end(self, *args, **kwargs): pass
        def on_substep_end(self, *args, **kwargs): pass
    class DefaultFlowCallback(TrainerCallback): pass
    class ProgressCallback(TrainerCallback):
        def __init__(self): self.training_bar = self.prediction_bar = None
    class PrinterCallback(TrainerCallback): pass
    class CallbackHandler:
        def __init__(self, callbacks): self.callbacks = callbacks
        def call_event(self, *args, **kwargs): pass
        def on_train_begin(self, *args, **kwargs): pass
        def on_train_end(self, *args, **kwargs): pass
        def on_evaluate(self, *args, **kwargs): pass
        def on_predict(self, *args, **kwargs): pass
    class TrainerMemoryTracker:
        def __init__(self, skip): self.skip_memory_metrics = skip
        def start(self): pass
        def stop_and_update_metrics(self, *args, **kwargs): pass
    class AcceleratorState:
        def __init__(self): self.num_processes = 1; self.distributed_type = module.DistributedType.NO
    class Accelerator:
        def __init__(self): self.state = AcceleratorState()
    class Trainer:
        def __init__(self, *, model, args, callbacks, **options):
            self.model = self.model_wrapped = model; self.args = args
            self.callback_handler = CallbackHandler([DefaultFlowCallback(), *callbacks,
                PrinterCallback() if getattr(args, "disable_tqdm", False) else ProgressCallback()])
            self._memory_tracker = TrainerMemoryTracker(args.skip_memory_metrics)
            self.accelerator = Accelerator(); self.is_deepspeed_enabled = self.is_fsdp_enabled = False
            self.is_in_train = False
            self.state = SimpleNamespace(log_history=[{"step": 1, "loss": 0.25}])
        def train(self):
            module.calls.append("train")
            self.is_in_train = True
            self.is_in_train = False
            return module.TrainOutput(1, 0.25, {"loss": 0.25})
    for cls in (Trainer, CallbackHandler, DefaultFlowCallback, ProgressCallback, PrinterCallback,
            TrainingArguments, TrainerMemoryTracker, Accelerator, AcceleratorState, TrainerCallback):
        setattr(module, cls.__name__, cls)
    for cls, names in ((TrainerCallback, drivers._EVENTS),
            (CallbackHandler, ("call_event",) + drivers._EVENTS),
            (TrainerMemoryTracker, drivers._SAMPLER_METHODS)):
        for name in names:
            if not hasattr(cls, name): setattr(cls, name, lambda self, *args, **kwargs: None)
    module.DataCollatorForLanguageModeling = lambda **options: object()
    names = ("Trainer", "CallbackHandler", "DefaultFlowCallback", "ProgressCallback", "PrinterCallback",
        "TrainingArguments", "TrainOutput", "TrainerMemoryTracker", "Accelerator", "AcceleratorState", "DistributedType")
    bindings = tuple((module, name, getattr(module, name)) for name in names)
    for cls, names in ((CallbackHandler, ("call_event",) + drivers._EVENTS),
            (DefaultFlowCallback, drivers._EVENTS), (ProgressCallback, drivers._EVENTS),
            (PrinterCallback, drivers._EVENTS), (TrainerMemoryTracker, drivers._SAMPLER_METHODS)):
        bindings += tuple((cls, name, getattr(cls, name)) for name in names)
    return module, (bindings, Trainer.train)


def prepare(module, model, *, printer=False):
    args, callback = module.TrainingArguments(), module.TrainerCallback()
    args.disable_tqdm = printer
    driver = drivers.prepare_ordinary_training_driver(module.Trainer, args, callback, model)
    trainer = module.Trainer(model=model, args=args, callbacks=[callback])
    drivers.observe_ordinary_training_driver(driver, "bind", trainer)
    return driver, trainer, args, callback


def execute(driver, trainer):
    operation = trainer.train
    drivers.observe_ordinary_training_driver(driver, "begin", trainer, operation)
    result = operation()
    drivers.observe_ordinary_training_driver(driver, "returned", result)
    drivers.observe_ordinary_training_driver(driver, "extracted", trainer, result)
    return result


class OrdinaryTrainingDriverTests(unittest.TestCase):
    def test_actual_vision_helper_preserves_metrics_progress_and_original_driver_completion(self):
        from ..tasks.train_model_multimodal import _run_vision_trainer
        module, sdk = fixture()
        progress = []
        with patch.dict(sys.modules, {"transformers": module}), patch.object(drivers, "_sdk", return_value=sdk):
            with drivers.ordinary_training_driver_scope() as scope:
                metrics, checkpoints = _run_vision_trainer(object(), object(), [{}], None,
                    module.TrainingArguments(), on_progress=progress.append)
                self.assertFalse(scope.driver_confirmed)
            self.assertTrue(scope.driver_confirmed)
        self.assertEqual(module.calls, ["train"])
        self.assertEqual(metrics, {"loss": 0.25})
        self.assertEqual(checkpoints, [{"path": "synthetic-not-accessed", "step": 1, "metric": "loss", "value": 0.25}])
        self.assertEqual(progress, [{"epoch": 0, "totalEpochs": 1, "batch": 0, "totalBatches": 1}])

    def test_vision_original_frame_stays_pending_during_train_and_extracts_only_after_return(self):
        from ..tasks.train_model_multimodal import _run_vision_trainer
        module, sdk = fixture()
        entered, release, scopes, failures = Event(), Event(), [], []
        original = module.Trainer.train
        def held(trainer):
            entered.set()
            if not release.wait(3): raise RuntimeError("Synthetic bounded wait expired")
            return original(trainer)
        module.Trainer.train = held
        def run():
            try:
                with drivers.ordinary_training_driver_scope() as scope:
                    scopes.append(scope)
                    _run_vision_trainer(object(), object(), [{}], None, module.TrainingArguments())
            except BaseException as error: failures.append(type(error).__name__)
        with patch.dict(sys.modules, {"transformers": module}), patch.object(drivers, "_sdk", return_value=(sdk[0], held)):
            worker = Thread(target=run)
            worker.start()
            try:
                self.assertTrue(entered.wait(3)); self.assertFalse(scopes[0].driver_confirmed)
            finally:
                release.set(); worker.join(timeout=3)
            self.assertFalse(worker.is_alive()); self.assertEqual(failures, [])
            self.assertTrue(scopes[0].driver_confirmed)

    def test_vision_exceptions_changed_workers_or_methods_never_qualify_driver(self):
        from ..tasks.train_model_multimodal import _run_vision_trainer
        for mode in ("train-failure", "extract-failure", "worker-change", "method-change"):
            module, sdk = fixture()
            original = module.Trainer.train
            class BrokenMetrics:
                def items(self): raise RuntimeError("Synthetic extraction failure")
            def operation(trainer):
                if mode == "train-failure": raise RuntimeError("Synthetic training failure")
                result = original(trainer)
                return module.TrainOutput(1, 0.25, BrokenMetrics()) if mode == "extract-failure" else result
            module.Trainer.train = operation
            args = module.TrainingArguments()
            def progress(_value):
                if mode == "worker-change": args.dataloader_num_workers = 1
                if mode == "method-change": module.Trainer.train = lambda _trainer: module.TrainOutput(1, 0.25, {})
            with self.subTest(mode=mode), patch.dict(sys.modules, {"transformers": module}), patch.object(drivers, "_sdk", return_value=(sdk[0], operation)):
                try:
                    with drivers.ordinary_training_driver_scope() as scope:
                        _run_vision_trainer(object(), object(), [{}], None, args, on_progress=progress)
                except RuntimeError:
                    self.assertIn(mode, ("train-failure", "extract-failure"))
                self.assertFalse(scope.driver_confirmed)

    def test_vision_helper_without_scope_preserves_default_behavior_and_never_loads_driver_sdk(self):
        from ..tasks.train_model_multimodal import _run_vision_trainer
        module, _sdk = fixture()
        with patch.dict(sys.modules, {"transformers": module}), patch.object(drivers, "_sdk", side_effect=AssertionError("Unexpected driver SDK")):
            metrics, _checkpoints = _run_vision_trainer(object(), object(), [{}], None, module.TrainingArguments())
        self.assertEqual(module.calls, ["train"]); self.assertEqual(metrics, {"loss": 0.25})

    def test_event_policy_covers_the_pinned_sdk_finite_events(self):
        self.assertEqual(drivers._EVENTS, ("on_init_end", "on_train_begin", "on_train_end", "on_epoch_begin", "on_epoch_end",
            "on_step_begin", "on_pre_optimizer_step", "on_optimizer_step", "on_substep_end", "on_step_end",
            "on_evaluate", "on_predict", "on_save", "on_log", "on_prediction_step"))

    def test_actual_instance_method_shadows_are_denied_for_every_owned_lifecycle_event(self):
        for role in ("handler", "default", "progress", "printer", "custom", "sampler"):
            names = drivers._SAMPLER_METHODS if role == "sampler" else ("call_event",) + drivers._EVENTS if role == "handler" else drivers._EVENTS
            for name in names:
                module, sdk = fixture()
                with self.subTest(role=role, name=name), patch.object(drivers, "_sdk", return_value=sdk):
                    with drivers.ordinary_training_driver_scope() as scope:
                        driver, trainer, _, callback = prepare(module, object(), printer=role == "printer")
                        owners = {"handler": trainer.callback_handler, "sampler": trainer._memory_tracker,
                            "default": trainer.callback_handler.callbacks[0], "progress": trainer.callback_handler.callbacks[2],
                            "printer": trainer.callback_handler.callbacks[2], "custom": callback}
                        setattr(owners[role], name, lambda *args, **kwargs: None)
                        execute(driver, trainer)
                    self.assertFalse(scope.driver_confirmed)

    def test_original_method_rebinding_is_allowed_but_a_foreign_receiver_is_not(self):
        for foreign in (False, True):
            module, sdk = fixture()
            with self.subTest(foreign=foreign), patch.object(drivers, "_sdk", return_value=sdk):
                with drivers.ordinary_training_driver_scope() as scope:
                    driver, trainer, _, _ = prepare(module, object(), printer=True)
                    handler = trainer.callback_handler
                    owner = module.CallbackHandler([]) if foreign else handler
                    handler.on_train_end = owner.on_train_end
                    execute(driver, trainer)
                self.assertEqual(scope.driver_confirmed, not foreign)

    def test_original_receiver_operation_return_and_extraction_are_required_before_frozen_fact(self):
        module, sdk = fixture()
        with patch.object(drivers, "_sdk", return_value=sdk), drivers.ordinary_training_driver_scope() as scope:
            driver, trainer, _, _ = prepare(module, object())
            result = execute(driver, trainer)
            self.assertEqual(result.metrics, {"loss": 0.25}); self.assertFalse(scope.driver_confirmed)
        self.assertTrue(scope.driver_confirmed); self.assertEqual(module.calls, ["train"])
        self.assertFalse(hasattr(scope, "confirmed"))
        self.assertEqual(driver.__dict__, {"scope": None})

    def test_empty_partial_duplicate_and_late_failure_are_not_successful_driver_completion(self):
        for mode in ("empty", "partial", "duplicate", "exception"):
            module, sdk = fixture()
            with self.subTest(mode=mode), patch.object(drivers, "_sdk", return_value=sdk):
                try:
                    with drivers.ordinary_training_driver_scope() as scope:
                        if mode == "empty": continue
                        driver, trainer, _, _ = prepare(module, object())
                        if mode == "partial": continue
                        execute(driver, trainer)
                        if mode == "duplicate": execute(driver, trainer)
                        if mode == "exception": raise RuntimeError("Synthetic late failure")
                except RuntimeError: pass
                finally: self.assertFalse(scope.driver_confirmed)

    def test_background_or_unknown_argument_profiles_remain_unconfirmed_without_changing_calls(self):
        for name, value in (("dataloader_num_workers", 1), ("dataloader_num_workers", False),
                ("dataloader_persistent_workers", True), ("dataloader_prefetch_factor", 2),
                ("skip_memory_metrics", False), ("push_to_hub", True), ("torch_compile", True),
                ("deepspeed", {}), ("report_to", ["synthetic-reporting"]), ("fsdp", ["synthetic-shard"])):
            module, sdk = fixture(); args = module.TrainingArguments(); setattr(args, name, value)
            with self.subTest(name=name, value=value), patch.object(drivers, "_sdk", return_value=sdk):
                with drivers.ordinary_training_driver_scope() as scope:
                    model, callback = object(), module.TrainerCallback()
                    driver = drivers.prepare_ordinary_training_driver(module.Trainer, args, callback, model)
                    trainer = module.Trainer(model=model, args=args, callbacks=[callback])
                    drivers.observe_ordinary_training_driver(driver, "bind", trainer); execute(driver, trainer)
                self.assertFalse(scope.driver_confirmed); self.assertEqual(module.calls, ["train"])

    def test_foreign_receiver_changed_method_or_async_result_cannot_supply_the_original_fact(self):
        for mode in ("receiver", "method", "future", "result-replay"):
            module, sdk = fixture()
            with self.subTest(mode=mode), patch.object(drivers, "_sdk", return_value=sdk):
                with drivers.ordinary_training_driver_scope() as scope:
                    driver, trainer, args, callback = prepare(module, object())
                    operation = trainer.train
                    if mode == "receiver": operation = module.Trainer(model=trainer.model, args=args, callbacks=[callback]).train
                    if mode == "method": module.Trainer.train = lambda self: module.TrainOutput(1, 0.25, {})
                    drivers.observe_ordinary_training_driver(driver, "begin", trainer, operation)
                    result = operation()
                    drivers.observe_ordinary_training_driver(driver, "returned", Future() if mode == "future" else result)
                    drivers.observe_ordinary_training_driver(driver, "extracted", trainer,
                        module.TrainOutput(*result) if mode == "result-replay" else result)
                self.assertFalse(scope.driver_confirmed)

    def test_live_sampler_progress_wrapping_or_parallelism_cannot_hide_behind_a_return(self):
        for mode in ("sampler", "sampler-replacement", "progress", "callback", "callback-list", "wrapped", "parallel", "distributed", "push", "descriptor"):
            module, sdk = fixture()
            with self.subTest(mode=mode), patch.object(drivers, "_sdk", return_value=sdk):
                with drivers.ordinary_training_driver_scope() as scope:
                    driver, trainer, _, _ = prepare(module, object())
                    drivers.observe_ordinary_training_driver(driver, "begin", trainer, trainer.train)
                    result = trainer.train()
                    if mode == "sampler": trainer._memory_tracker.skip_memory_metrics = False
                    if mode == "sampler-replacement": trainer._memory_tracker = module.TrainerMemoryTracker(True)
                    if mode == "progress": trainer.callback_handler.callbacks[-1].training_bar = object()
                    if mode == "callback": trainer.callback_handler.callbacks.append(object())
                    if mode == "callback-list": trainer.callback_handler.callbacks = list(trainer.callback_handler.callbacks)
                    if mode == "wrapped": trainer.model_wrapped = object()
                    if mode == "parallel": trainer.accelerator.state.num_processes = 2
                    if mode == "distributed": trainer.accelerator.state.distributed_type = module.DistributedType.OTHER
                    if mode == "push": trainer.push_in_progress = Future()
                    if mode == "descriptor": module.ProgressCallback.on_train_end = lambda *a, **kw: None
                    drivers.observe_ordinary_training_driver(driver, "returned", result)
                    drivers.observe_ordinary_training_driver(driver, "extracted", trainer, result)
                self.assertFalse(scope.driver_confirmed)

    def test_nested_foreign_thread_and_unknown_observations_cannot_borrow_an_owner(self):
        module, sdk = fixture()
        with patch.object(drivers, "_sdk", return_value=sdk):
            with drivers.ordinary_training_driver_scope() as parent:
                driver, trainer, _, _ = prepare(module, object())
                with drivers.ordinary_training_driver_scope() as child:
                    inner, other, _, _ = prepare(module, object()); execute(inner, other)
                execute(driver, trainer)
            self.assertFalse(parent.driver_confirmed); self.assertFalse(child.driver_confirmed)
            for mode in ("thread", "unknown"):
                with drivers.ordinary_training_driver_scope() as scope:
                    driver, trainer, _, _ = prepare(module, object())
                    if mode == "thread":
                        worker = Thread(target=lambda: scope.observe(driver, "begin", trainer, trainer.train))
                        worker.start(); worker.join(timeout=3); self.assertFalse(worker.is_alive())
                    else: drivers.observe_ordinary_training_driver(driver, "release")
                    execute(driver, trainer)
                self.assertFalse(scope.driver_confirmed)

    def test_scope_releases_trainer_arguments_callbacks_and_result_references(self):
        module, sdk = fixture()
        with patch.object(drivers, "_sdk", return_value=sdk):
            with drivers.ordinary_training_driver_scope() as scope:
                driver, trainer, args, _ = prepare(module, object())
                reference, args_reference = weakref.ref(trainer), weakref.ref(args)
                execute(driver, trainer)
            self.assertTrue(scope.driver_confirmed)
        del trainer, args; gc.collect()
        self.assertIsNone(reference()); self.assertIsNone(args_reference())

    def test_late_resource_change_after_extraction_is_checked_before_scope_freezes(self):
        module, sdk = fixture()
        with patch.object(drivers, "_sdk", return_value=sdk), drivers.ordinary_training_driver_scope() as scope:
            driver, trainer, _, _ = prepare(module, object()); execute(driver, trainer)
            trainer.callback_handler.callbacks[-1].training_bar = object()
        self.assertFalse(scope.driver_confirmed)

    def test_sdk_versions_and_symbols_are_checked_and_helpers_without_scope_are_inactive(self):
        module, sdk = fixture()
        with patch.object(drivers, "version", side_effect=lambda name: "4.51.3" if name == "transformers" else "1.14.0"), \
                patch.object(drivers, "import_module", return_value=module):
            self.assertEqual(drivers._sdk(), sdk)
        with patch.object(drivers, "version", return_value="unsupported"), patch.object(drivers, "import_module") as loader:
            with self.assertRaises(ValueError): drivers._sdk()
            loader.assert_not_called()
        with patch.object(drivers, "_sdk", side_effect=AssertionError("No SDK work outside a scope")):
            self.assertIsNone(drivers.prepare_ordinary_training_driver(object(), object(), object(), object()))
            self.assertIsNone(drivers.observe_ordinary_training_driver(None, "unknown"))


if __name__ == "__main__": unittest.main()
