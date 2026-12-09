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
_VISION_MODULE = "modules.adapters.runtime.python.worker.tasks.train_model_multimodal"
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
        self._vision_module = self._vision_helpers = self._vision_classes = self._vision_entry = None
        self._vision_entered = self._vision_returned = self._vision_active = False
        self._diffusion_module = self._diffusion_helpers = self._diffusion_classes = self._diffusion_entry = None
        self._diffusion_entered = self._diffusion_returned = self._diffusion_active = False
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
            vision = import_module(_VISION_MODULE)
            entry, helpers, classes = vision._ORDINARY_VISION_ENTRY, vision._ORDINARY_VISION_HELPERS, vision._ORDINARY_VISION_CLASSES
            if (type(entry) is not FunctionType or vision.train_vision_model is not entry or
                    entry.__globals__ is not vars(vision) or type(helpers) is not tuple or not 1 <= len(helpers) <= 64 or
                    any(type(row) is not tuple or len(row) != 2 or type(row[0]) is not str for row in helpers) or
                    type(classes) is not tuple or not 1 <= len(classes) <= 32 or
                    any(type(row) is not tuple or len(row) != 3 or type(row[0]) is not type or type(row[1]) is not str for row in classes)):
                raise ValueError("Original vision training entry is unavailable.")
            self._vision_module, self._vision_helpers, self._vision_classes, self._vision_entry = vision, helpers, classes, entry
            diffusion = import_module(_VISION_MODULE)
            entry, helpers, classes = diffusion._ORDINARY_DIFFUSION_ENTRY, diffusion._ORDINARY_DIFFUSION_HELPERS, diffusion._ORDINARY_DIFFUSION_CLASSES
            if (type(entry) is not FunctionType or diffusion.train_diffusion_lora_model is not entry or
                    entry.__globals__ is not vars(diffusion) or type(helpers) is not tuple or not 1 <= len(helpers) <= 64 or
                    any(type(row) is not tuple or len(row) != 2 or type(row[0]) is not str for row in helpers) or
                    type(classes) is not tuple or not 1 <= len(classes) <= 32 or
                    any(type(row) is not tuple or len(row) != 3 or type(row[0]) is not type or type(row[1]) is not str for row in classes)):
                raise ValueError("Original diffusion training entry is unavailable.")
            self._diffusion_module, self._diffusion_helpers, self._diffusion_classes, self._diffusion_entry = diffusion, helpers, classes, entry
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
        vision = self._vision_module
        if (vision is None or vision.train_vision_model is not self._vision_entry or
                vision._ORDINARY_VISION_ENTRY is not self._vision_entry or
                vision._ORDINARY_VISION_HELPERS is not self._vision_helpers or
                vision._ORDINARY_VISION_CLASSES is not self._vision_classes or
                any(vars(vision).get(name) is not original for name, original in self._vision_helpers) or
                any(getattr(cls, name) is not original for cls, name, original in self._vision_classes)):
            raise ValueError("Original vision training pipeline changed.")
        diffusion = self._diffusion_module
        if (diffusion is None or diffusion.train_diffusion_lora_model is not self._diffusion_entry or
                diffusion._ORDINARY_DIFFUSION_ENTRY is not self._diffusion_entry or
                diffusion._ORDINARY_DIFFUSION_HELPERS is not self._diffusion_helpers or
                diffusion._ORDINARY_DIFFUSION_CLASSES is not self._diffusion_classes or
                any(vars(diffusion).get(name) is not original for name, original in self._diffusion_helpers) or
                any(getattr(cls, name) is not original for cls, name, original in self._diffusion_classes)):
            raise ValueError("Original diffusion training pipeline changed.")

    def vision_enter(self, backend):
        with self._lock:
            eligible = (not self._closed and not self._unknown and self._active and self._entered and
                not self._vision_entered and self._thread == get_ident() and backend is self._vision_entry)
            if eligible:
                self._vision_entered = self._vision_active = True
            else:
                self._unknown = True
        if eligible:
            try: self.stable()
            except Exception: self.fail()

    def vision_returned(self, failed):
        try: self.stable()
        except Exception: self.fail()
        with self._lock:
            if (failed is not False or self._closed or self._unknown or not self._active or
                    self._thread != get_ident() or not self._vision_entered or not self._vision_active or self._vision_returned):
                self._unknown = True
            else:
                self._vision_returned = True
            self._vision_active = False

    def vision_dataset(self, operation):
        with self._lock:
            eligible = (not self._closed and not self._unknown and self._active and self._vision_active and
                self._thread == get_ident() and type(self._vision_classes) is tuple and
                any(operation is cls for cls, name, _original in self._vision_classes if name == "__getitem__"))
            if not eligible:
                self._unknown = True
        if eligible:
            try: self.stable()
            except Exception: self.fail()

    def diffusion_enter(self, backend):
        with self._lock:
            eligible = (not self._closed and not self._unknown and self._active and self._entered and
                not self._diffusion_entered and self._thread == get_ident() and backend is self._diffusion_entry)
            if eligible:
                self._diffusion_entered = self._diffusion_active = True
            else:
                self._unknown = True
        if eligible:
            try: self.stable()
            except Exception: self.fail()

    def diffusion_returned(self, failed):
        try: self.stable()
        except Exception: self.fail()
        with self._lock:
            if (failed is not False or self._closed or self._unknown or not self._active or
                    self._thread != get_ident() or not self._diffusion_entered or not self._diffusion_active or self._diffusion_returned):
                self._unknown = True
            else:
                self._diffusion_returned = True
            self._diffusion_active = False

    def diffusion_dataset(self, operation):
        with self._lock:
            eligible = (not self._closed and not self._unknown and self._active and self._diffusion_active and
                self._thread == get_ident() and type(self._diffusion_classes) is tuple and
                any(operation is cls for cls, name, _original in self._diffusion_classes if name == "__getitem__"))
            if not eligible:
                self._unknown = True
        if eligible:
            try: self.stable()
            except Exception: self.fail()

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
                self._entered and self._returned and not self._active and not self._vision_active and not self._diffusion_active and len(scopes) == 5)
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
                if scopes[2]._profile == "vision":
                    confirmed = confirmed and self._vision_entered and self._vision_returned and not self._diffusion_entered
                elif scopes[2]._profile == 'diffusion':
                    confirmed = confirmed and self._diffusion_entered and self._diffusion_returned and not self._vision_entered
                elif scopes[2]._profile == 'text':
                    confirmed = confirmed and not self._vision_entered and not self._diffusion_entered
                else:
                    # A source component cannot borrow text closure before its
                    # own complete original delegate has been composed.
                    confirmed = False
        except Exception:
            confirmed = False
        with self._lock:
            if not self._closed:
                self._confirmed = confirmed and not self._unknown and not self._active
                self._closed = True
                self._module = self._helpers = self._backend = None
                self._vision_module = self._vision_helpers = self._vision_classes = self._vision_entry = None
                self._diffusion_module = self._diffusion_helpers = self._diffusion_classes = self._diffusion_entry = None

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


@contextmanager
def original_ordinary_vision_training_frame(backend):
    owner = _CURRENT.get()
    if owner is None:
        yield
        return
    owner.vision_enter(backend)
    failed = True
    try:
        yield
        failed = False
    finally:
        owner.vision_returned(failed)


def original_ordinary_vision_dataset(operation, *args, **kwargs):
    owner = _CURRENT.get()
    if owner is not None:
        # Bind the actual constructor before entry. A foreign constructor can
        # restore its module alias before return, but cannot erase this fact.
        owner.vision_dataset(operation)
    return operation(*args, **kwargs)


@contextmanager
def original_ordinary_diffusion_training_frame(backend):
    owner = _CURRENT.get()
    if owner is None:
        yield
        return
    owner.diffusion_enter(backend)
    failed = True
    try:
        yield
        failed = False
    finally:
        owner.diffusion_returned(failed)


def original_ordinary_diffusion_dataset(operation, *args, **kwargs):
    owner = _CURRENT.get()
    if owner is not None:
        # Bind the actual constructor before entry. A foreign constructor can
        # restore its module alias before return, but cannot erase this fact.
        owner.diffusion_dataset(operation)
    return operation(*args, **kwargs)
