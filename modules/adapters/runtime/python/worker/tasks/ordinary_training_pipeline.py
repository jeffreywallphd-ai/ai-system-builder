"""Original ordinary execution facts; independent of results and storage custody."""
from contextlib import ExitStack, contextmanager
from contextvars import ContextVar
from importlib import import_module
from threading import Lock, get_ident
from types import FunctionType

from .ordinary_training_device import ordinary_training_device_scope, OrdinaryTrainingDeviceScope
from .ordinary_training_driver import ordinary_training_driver_scope, OrdinaryTrainingDriverScope
from .ordinary_training_source import ordinary_training_source_scope, OrdinaryTrainingSourceScope
from .ordinary_training_output import ordinary_training_output_scope, OrdinaryTrainingOutputScope
from .original_validation_task import validation_resource_scope, validation_frame, _ValidationResources

_CURRENT = ContextVar("original_ordinary_training_pipeline", default=None)
_MODULE = "modules.adapters.runtime.python.worker.tasks.train_model"
_FACTS = ((OrdinaryTrainingDeviceScope, "device_confirmed", OrdinaryTrainingDeviceScope.device_confirmed),
    (OrdinaryTrainingDriverScope, "driver_confirmed", OrdinaryTrainingDriverScope.driver_confirmed),
    (OrdinaryTrainingSourceScope, "source_confirmed", OrdinaryTrainingSourceScope.source_confirmed),
    (OrdinaryTrainingOutputScope, "output_confirmed", OrdinaryTrainingOutputScope.output_confirmed))
_VALIDATION_SEAL = _ValidationResources.seal


class OrdinaryTrainingPipeline:
    def __init__(self, backend):
        self._lock, self._thread = Lock(), get_ident()
        self._backend = backend
        self._module = self._helpers = None
        self._entered = self._returned = self._active = False
        self._unknown = self._closed = self._confirmed = False

    def fail(self):
        with self._lock:
            self._unknown = True

    def prepare(self):
        try:
            module = import_module(_MODULE)
            entry, helpers = module._ORDINARY_TRAINING_ENTRY, module._ORDINARY_TRAINING_HELPERS
            if (type(self._backend) is not FunctionType or self._backend is not entry or
                    module.train_model is not entry or entry.__globals__ is not vars(module) or
                    type(helpers) is not tuple or not 1 <= len(helpers) <= 64 or
                    any(type(row) is not tuple or len(row) != 2 or type(row[0]) is not str for row in helpers)):
                raise ValueError("Original ordinary training entry is unavailable.")
            self._module, self._helpers = module, helpers
            self.stable()
        except Exception:
            self.fail()

    def stable(self):
        module, helpers = self._module, self._helpers
        if (module is None or module.train_model is not self._backend or
                module._ORDINARY_TRAINING_ENTRY is not self._backend or
                module._ORDINARY_TRAINING_HELPERS is not helpers or
                any(vars(module).get(name) is not original for name, original in helpers)):
            raise ValueError("Original ordinary training pipeline changed.")

    def enter(self, backend):
        with self._lock:
            eligible = (not self._closed and not self._unknown and not self._entered and
                self._thread == get_ident() and backend is self._backend)
            if eligible:
                self._entered = self._active = True
            else:
                self._unknown = True
        if eligible:
            try: self.stable()
            except Exception: self.fail()

    def returned(self, failed):
        try:
            self.stable()
        except Exception:
            self.fail()
        with self._lock:
            if (failed is not False or self._closed or self._unknown or self._thread != get_ident() or
                    not self._entered or not self._active or self._returned):
                self._unknown = True
            else:
                self._returned = True
            self._active = False

    def close(self, failed, scopes):
        try:
            self.stable()
            confirmed = (failed is False and self._thread == get_ident() and not self._unknown and
                self._entered and self._returned and not self._active and len(scopes) == 5)
            if confirmed:
                for scope, (cls, name, descriptor) in zip(scopes[:4], _FACTS):
                    if (type(scope) is not cls or getattr(cls, name) is not descriptor or
                            descriptor.fget(scope) is not True):
                        confirmed = False
                validation = scopes[4]
                if (type(validation) is not _ValidationResources or _ValidationResources.seal is not _VALIDATION_SEAL or
                        validation.confirmed is not True or validation._sealed is not True or
                        validation._entered is not True or validation._exited is not True or
                        validation._pending or validation._unknown):
                    confirmed = False
        except Exception:
            confirmed = False
        with self._lock:
            if not self._closed:
                self._confirmed = confirmed and not self._unknown and not self._active
                self._closed = True
                self._module = self._helpers = self._backend = None

    @property
    def confirmed(self):
        with self._lock:
            return self._closed and self._confirmed


@contextmanager
def ordinary_training_resource_scope(backend):
    owner, parent = OrdinaryTrainingPipeline(backend), _CURRENT.get()
    if parent is not None:
        parent.fail(); owner.fail()
    token, failed, scopes = _CURRENT.set(owner), True, []
    try:
        owner.prepare()
        with ExitStack() as stack:
            for factory in (ordinary_training_device_scope, ordinary_training_driver_scope,
                    ordinary_training_source_scope, ordinary_training_output_scope, validation_resource_scope):
                scopes.append(stack.enter_context(factory()))
            yield owner
        failed = False
    finally:
        owner.close(failed, scopes)
        _CURRENT.reset(token)


@contextmanager
def original_ordinary_training_frame(backend):
    owner = _CURRENT.get()
    if owner is None:
        yield
        return
    owner.enter(backend)
    failed = True
    try:
        yield
        failed = False
    finally:
        owner.returned(failed)


def ordinary_training_validation_skipped():
    # Called only by the original pipeline's actual disabled-validation branch.
    # No request field or empty context can independently supply this fact.
    owner = _CURRENT.get()
    if owner is None:
        return
    with owner._lock:
        current = (not owner._closed and not owner._unknown and owner._active and
            owner._thread == get_ident())
    if not current:
        owner.fail()
        return
    try:
        owner.stable()
        with validation_frame():
            pass
    except Exception:
        owner.fail()
