"""Optional original Trainer invocation facts, not whole-backend completion.

Only a known synchronous, single-process SDK profile can qualify. Unknown
profiles still follow existing training behavior, with no completion fact.
"""
from contextlib import contextmanager
from contextvars import ContextVar
from importlib import import_module
from importlib.metadata import version
from threading import Lock, get_ident
from types import FunctionType, MethodType

_CURRENT = ContextVar("ordinary_training_driver_scope", default=None)
_EVENTS = ("on_init_end", "on_train_begin", "on_train_end", "on_epoch_begin", "on_epoch_end",
    "on_step_begin", "on_pre_optimizer_step", "on_optimizer_step", "on_substep_end", "on_step_end",
    "on_evaluate", "on_predict", "on_save", "on_log", "on_prediction_step")
_SAMPLER_METHODS = ("start", "stop", "stop_and_update_metrics", "update_metrics", "derive_stage",
    "cpu_mem_used", "peak_monitor_func")


def _fields(value):
    fields = object.__getattribute__(value, "__dict__")
    if type(fields) is not dict:
        raise ValueError("Original Trainer facts are unavailable.")
    return fields


def _sdk():
    if version("transformers") != "4.51.3" or version("accelerate") != "1.14.0":
        raise ValueError("Original Trainer version is unsupported.")
    trainer = import_module("transformers.trainer")
    callbacks = import_module("transformers.trainer_callback")
    arguments = import_module("transformers.training_args")
    utils = import_module("transformers.trainer_utils")
    accelerator = import_module("accelerate")
    accelerator_state = import_module("accelerate.state")
    accelerator_utils = import_module("accelerate.utils")
    bindings = ((trainer, "Trainer", trainer.Trainer),
        (callbacks, "CallbackHandler", callbacks.CallbackHandler),
        (callbacks, "DefaultFlowCallback", callbacks.DefaultFlowCallback),
        (callbacks, "ProgressCallback", callbacks.ProgressCallback),
        (callbacks, "PrinterCallback", callbacks.PrinterCallback),
        (arguments, "TrainingArguments", arguments.TrainingArguments),
        (utils, "TrainOutput", utils.TrainOutput),
        (utils, "TrainerMemoryTracker", utils.TrainerMemoryTracker),
        (accelerator, "Accelerator", accelerator.Accelerator),
        (accelerator_state, "AcceleratorState", accelerator_state.AcceleratorState),
        (accelerator_utils, "DistributedType", accelerator_utils.DistributedType))
    operation = trainer.Trainer.train
    if type(operation) is not FunctionType:
        raise ValueError("Original Trainer operation is unsupported.")
    for cls, names in ((callbacks.CallbackHandler, ("call_event",) + _EVENTS),
            (callbacks.DefaultFlowCallback, _EVENTS), (callbacks.ProgressCallback, _EVENTS),
            (callbacks.PrinterCallback, _EVENTS), (utils.TrainerMemoryTracker, _SAMPLER_METHODS)):
        for name in names:
            method = getattr(cls, name)
            if type(method) is not FunctionType:
                raise ValueError("Original Trainer lifecycle is unsupported.")
            bindings += ((cls, name, method),)
    return bindings, operation


def _arguments(args):
    fields = _fields(args)
    if (type(fields.get("dataloader_num_workers")) is not int or fields["dataloader_num_workers"] != 0 or
            fields.get("dataloader_persistent_workers") is not False or
            fields.get("dataloader_prefetch_factor", object()) is not None or
            fields.get("skip_memory_metrics") is not True or fields.get("push_to_hub") is not False or
            fields.get("torch_compile") is not False or fields.get("deepspeed", object()) is not None or
            type(fields.get("report_to")) is not list or fields["report_to"] or
            type(fields.get("fsdp")) is not list or fields["fsdp"]):
        raise ValueError("Original Trainer resource profile is unsupported.")


class _Driver:
    def __init__(self, scope, trainer_type, args, callback, model):
        self.scope, self.trainer_type, self.args, self.callback = scope, trainer_type, args, callback
        self.model = model
        self.sdk = self.operation_function = self.trainer = self.handler = None
        self.callbacks = self.accelerator = self.accelerator_state = self.operation = self.result = None
        self.tracker = self.callback_list = None
        self.stage = "preparing"

    def prepare(self):
        bindings, operation = _sdk()
        if (type(self.trainer_type) is not type or self.trainer_type is not bindings[0][2] or
                type(self.args) is not bindings[5][2]):
            raise ValueError("Original Trainer class is unavailable.")
        _arguments(self.args)
        for name in _EVENTS:
            method = getattr(type(self.callback), name)
            if type(method) is not FunctionType:
                raise ValueError("Original Trainer progress is unsupported.")
            bindings += ((type(self.callback), name, method),)
        self.sdk, self.operation_function, self.stage = bindings, operation, "prepared"

    def stable(self):
        if (self.sdk is None or any(getattr(module, name) is not original for module, name, original in self.sdk) or
                self.trainer_type.train is not self.operation_function):
            raise ValueError("Original Trainer source changed.")
        _arguments(self.args)

    def profile(self, *, ended=False):
        self.stable()
        trainer, args = _fields(self.trainer), _fields(self.args)
        if (type(self.trainer) is not self.trainer_type or trainer.get("args") is not self.args or
                trainer.get("callback_handler") is not self.handler or type(self.handler) is not self.sdk[1][2] or
                trainer.get("accelerator") is not self.accelerator or
                type(self.accelerator) is not self.sdk[8][2] or
                _fields(self.accelerator).get("state") is not self.accelerator_state or
                type(self.accelerator_state) is not self.sdk[9][2] or
                _fields(self.accelerator_state).get("distributed_type") is not self.sdk[10][2].NO or
                type(_fields(self.accelerator_state).get("num_processes")) is not int or
                _fields(self.accelerator_state)["num_processes"] != 1 or
                type(args.get("_n_gpu")) is not int or not 0 <= args["_n_gpu"] <= 1 or
                trainer.get("is_deepspeed_enabled") is not False or trainer.get("is_fsdp_enabled") is not False or
                trainer.get("model") is not self.model or trainer.get("model_wrapped") is not self.model or
                trainer.get("push_in_progress") is not None):
            raise ValueError("Original Trainer resources changed.")
        tracker = trainer.get("_memory_tracker")
        if tracker is not self.tracker or type(tracker) is not self.sdk[7][2] or _fields(tracker).get("skip_memory_metrics") is not True:
            raise ValueError("Original Trainer sampler is unsupported.")
        callbacks = _fields(self.handler).get("callbacks")
        if (callbacks is not self.callback_list or type(callbacks) is not list or len(callbacks) != 3 or
                any(left is not right for left, right in zip(callbacks, self.callbacks)) or
                callbacks[1] is not self.callback or type(callbacks[0]) is not self.sdk[2][2] or
                type(callbacks[2]) not in (self.sdk[3][2], self.sdk[4][2])):
            raise ValueError("Original Trainer callbacks changed.")
        for owner, names in ((self.handler, ("call_event",) + _EVENTS),
                (self.tracker, _SAMPLER_METHODS), *((callback, _EVENTS) for callback in self.callbacks)):
            if type(owner).__getattribute__ is not object.__getattribute__:
                raise ValueError("Original Trainer lifecycle lookup is unsupported.")
            for name in names:
                expected = next((original for target, field, original in self.sdk
                    if target is type(owner) and field == name), None)
                actual = getattr(owner, name)
                if (type(actual) is not MethodType or actual.__self__ is not owner or
                        type(expected) is not FunctionType or actual.__func__ is not expected):
                    raise ValueError("Original Trainer lifecycle instance changed.")
        if ended:
            if trainer.get("is_in_train") is not False:
                raise ValueError("Original Trainer has not ended.")
            if type(callbacks[2]) is self.sdk[3][2]:
                bars = _fields(callbacks[2])
                if bars.get("training_bar", object()) is not None or bars.get("prediction_bar", object()) is not None:
                    raise ValueError("Original Trainer progress is still active.")

    def bind(self, trainer):
        if self.stage != "prepared":
            raise ValueError("Original Trainer receiver is already bound.")
        self.trainer = trainer
        fields = _fields(trainer)
        self.handler, self.accelerator = fields.get("callback_handler"), fields.get("accelerator")
        self.tracker = fields.get("_memory_tracker")
        self.accelerator_state = _fields(self.accelerator).get("state")
        callbacks = _fields(self.handler).get("callbacks")
        if type(callbacks) is not list or len(callbacks) != 3:
            raise ValueError("Original Trainer callbacks are unsupported.")
        self.callbacks = tuple(callbacks)
        self.callback_list = callbacks
        self.profile()
        self.stage = "bound"

    def begin(self, trainer, operation):
        if (self.stage != "bound" or trainer is not self.trainer or type(operation) is not MethodType or
                operation.__self__ is not trainer or operation.__func__ is not self.operation_function):
            raise ValueError("Original Trainer invocation is unavailable.")
        self.profile()
        self.operation, self.stage = operation, "running"

    def returned(self, result):
        if self.stage != "running" or type(result) is not self.sdk[6][2]:
            raise ValueError("Original Trainer return is unavailable.")
        self.profile(ended=True)
        self.result, self.stage = result, "returned"

    def extracted(self, trainer, result):
        if self.stage != "returned" or trainer is not self.trainer or result is not self.result:
            raise ValueError("Original Trainer extraction is unavailable.")
        self.profile(ended=True)
        self.stage = "complete"

    def release(self):
        # The scope retains only a bool after exit, not callbacks/closures,
        # Trainer datasets, optimizer, result, argument or receiver references.
        self.__dict__.clear()
        self.scope = None


_OBSERVATIONS = {name: getattr(_Driver, name) for name in ("prepare", "bind", "begin", "returned", "extracted")}


class OrdinaryTrainingDriverScope:
    def __init__(self):
        self._lock, self._thread = Lock(), get_ident()
        self._driver = None
        self._manual = self._busy = False
        self._unknown = self._closed = self._confirmed = False

    def fail(self):
        with self._lock:
            self._unknown = True

    def prepare(self, trainer_type, args, callback, model):
        with self._lock:
            if self._closed or self._unknown or self._driver is not None or self._thread != get_ident():
                self._unknown = True
                return None
            driver = _Driver(self, trainer_type, args, callback, model)
            self._driver = driver  # Reserve before imports/SDK observations.
        self.observe(driver, "prepare")
        return driver

    def observe(self, driver, operation, *args):
        with self._lock:
            if self._closed or self._unknown or self._manual or self._thread != get_ident() or self._driver is not driver:
                self._unknown = True
                return
        try:
            if type(operation) is not str or operation not in _OBSERVATIONS:
                raise ValueError("Original Trainer observation is unsupported.")
            _OBSERVATIONS[operation](driver, *args)
        except Exception:
            self.fail()

    def prepare_manual(self, loader_type, optimizer_type, parameters):
        from .ordinary_diffusion_training_driver import ManualDiffusionDriver
        with self._lock:
            if self._closed or self._unknown or self._driver is not None or self._thread != get_ident():
                self._unknown = True
                return None
            driver = ManualDiffusionDriver(self, loader_type, optimizer_type, parameters)
            self._driver, self._manual = driver, True
        self.observe_manual(driver, 'prepare')
        return driver

    def observe_manual(self, driver, operation, *args):
        from .ordinary_diffusion_training_driver import OBSERVATIONS
        with self._lock:
            if (self._closed or self._unknown or not self._manual or self._busy or
                    self._thread != get_ident() or self._driver is not driver):
                self._unknown = True
                return
            self._busy = True
        try:
            if type(operation) is not str or operation not in OBSERVATIONS:
                raise ValueError('Original manual-loop observation is unsupported.')
            OBSERVATIONS[operation](driver, *args)
        except Exception:
            self.fail()
        finally:
            with self._lock: self._busy = False

    def _close(self, failed):
        from .ordinary_diffusion_training_driver import ManualDiffusionDriver
        with self._lock:
            if self._closed:
                return
            driver = self._driver
            eligible = (failed is False and self._thread == get_ident() and not self._unknown and
                not self._busy and type(driver) is (ManualDiffusionDriver if self._manual else _Driver) and
                _fields(driver).get("stage") == "complete")
            self._closed = True  # Reentry cannot extend the completed scope.
        if eligible:
            try:
                if self._manual: driver.profile()
                else: driver.profile(ended=True)
            except Exception: eligible = False
        with self._lock:
            self._confirmed = eligible and not self._unknown
            self._driver = None
        if driver is not None:
            driver.release()

    @property
    def driver_confirmed(self):
        with self._lock:
            return self._closed and self._confirmed


@contextmanager
def ordinary_training_driver_scope():
    scope, parent = OrdinaryTrainingDriverScope(), _CURRENT.get()
    if parent is not None:
        parent.fail(); scope.fail()
    token, failed = _CURRENT.set(scope), True
    try:
        yield scope
        failed = False
    finally:
        scope._close(failed)
        _CURRENT.reset(token)


def prepare_ordinary_training_driver(trainer_type, args, callback, model):
    scope = _CURRENT.get()
    return scope.prepare(trainer_type, args, callback, model) if scope is not None else None


def observe_ordinary_training_driver(driver, operation, *args):
    scope = _CURRENT.get()
    if scope is not None:
        scope.observe(driver, operation, *args)


def prepare_ordinary_diffusion_driver(loader_type, optimizer_type, parameters):
    scope = _CURRENT.get()
    return scope.prepare_manual(loader_type, optimizer_type, parameters) if scope is not None else None


def observe_ordinary_diffusion_driver(driver, operation, *args):
    scope = _CURRENT.get()
    if scope is not None: scope.observe_manual(driver, operation, *args)


@contextmanager
def ordinary_diffusion_epoch(driver, loader):
    observe_ordinary_diffusion_driver(driver, 'epoch-prepare', loader)
    iterator = iter(loader)
    observe_ordinary_diffusion_driver(driver, 'epoch-begin', iterator)
    succeeded = False
    try:
        yield iterator
        succeeded = True
    finally:
        observe_ordinary_diffusion_driver(driver, 'epoch-end', succeeded)


def run_ordinary_diffusion_step(driver, loss, optimizer):
    for kind, receiver, name, options in (('backward', loss, 'backward', {}),
            ('step', optimizer, 'step', {}), ('zero', optimizer, 'zero_grad', {'set_to_none': True})):
        operation = getattr(receiver, name)
        observe_ordinary_diffusion_driver(driver, 'begin', kind, receiver, operation)
        result = operation(**options)
        observe_ordinary_diffusion_driver(driver, 'returned', kind, result)
