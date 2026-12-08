"""Optional original-model device observation, never whole-job cleanup proof.

Normal calls without this internal scope are unchanged. Loader, SDK, optimizer,
data-loader, file and original Future obligations must be qualified separately.
"""
from contextlib import contextmanager
from contextvars import ContextVar
from threading import Lock, get_ident

from .model_device_completion import ModelDeviceCompletion

_CURRENT = ContextVar("ordinary_training_device_scope", default=None)
_DEVICE_TYPE = ModelDeviceCompletion
_DEVICE_FINISH = ModelDeviceCompletion.finish


class OrdinaryTrainingDeviceScope:
    def __init__(self):
        self._lock, self._thread = Lock(), get_ident()
        self._state = "empty"
        self._model = self._observer = None
        self._unknown = self._closed = self._device = self._confirmed = False

    def _fail(self):
        with self._lock:
            self._unknown = True

    def reserve(self, model):
        with self._lock:
            if self._closed or self._unknown or self._thread != get_ident() or self._state != "empty":
                self._unknown = True
                return
            # Reserve before graph/device callbacks. Reentry cannot replace it.
            self._state, self._model = "reserving", model
        try:
            observer = _DEVICE_TYPE(model)
        except Exception:
            self._fail()
            return
        with self._lock:
            self._observer, self._state = observer, "reserved"

    def pipeline_complete(self, model):
        with self._lock:
            if (self._closed or self._unknown or self._thread != get_ident() or self._state != "reserved"
                    or self._model is not model):
                self._unknown = True
                return
            self._state, observer = "finishing", self._observer
        try:
            # Call the original descriptor, not a later instance replacement.
            confirmed = (type(observer) is _DEVICE_TYPE and
                _DEVICE_TYPE.finish is _DEVICE_FINISH and _DEVICE_FINISH(observer) is True)
        except Exception:
            confirmed = False
        with self._lock:
            self._device = confirmed
            self._unknown = self._unknown or not confirmed
            self._state = "complete"

    def _close(self, failed):
        with self._lock:
            if not self._closed:
                self._confirmed = (failed is False and self._thread == get_ident() and not self._unknown and
                    self._state == "complete" and self._device is True)
                self._closed, self._state = True, "closed"
                self._model = self._observer = None

    @property
    def device_confirmed(self):
        with self._lock:
            return self._closed and self._confirmed


@contextmanager
def ordinary_training_device_scope():
    scope, parent = OrdinaryTrainingDeviceScope(), _CURRENT.get()
    if parent is not None:
        parent._fail()
        scope._fail()
    token = _CURRENT.set(scope)
    failed = True
    try:
        yield scope
        failed = False
    finally:
        scope._close(failed)
        _CURRENT.reset(token)


def reserve_ordinary_training_device(model):
    scope = _CURRENT.get()
    if scope is not None:
        scope.reserve(model)


def finish_ordinary_training_device(model):
    scope = _CURRENT.get()
    if scope is not None:
        scope.pipeline_complete(model)
