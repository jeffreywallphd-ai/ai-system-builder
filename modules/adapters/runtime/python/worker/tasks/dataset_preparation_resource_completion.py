"""Optional original Dataset resource facts, independent of task/result status.

This cooperative, same-process witness grants no authority. Unobserved source
loading, offload and foreign generators remain unknown. Worker/Future ownership
and host input/output cleanup must be composed separately.
"""
from contextlib import contextmanager
from contextvars import ContextVar
from importlib import import_module
from threading import Lock, get_ident
from types import FunctionType, MethodType

from . import local_text_generation as generation
from .model_device_completion import OriginalGeneratorSetup
from .dataset_generation_source import dataset_generation_source_scope

_CURRENT = ContextVar("original_dataset_preparation_resources", default=None)
_FACTORY = generation.get_or_create_local_text_generator
_COMPLETION = generation.capture_standard_generation_completion
_AVAILABILITY = generation.ensure_generation_model_is_available
_CONSTRUCTORS = (("text2text-constructor", generation.TransformersText2TextGenerator),
                 ("causal-constructor", generation.TransformersCausalGenerator),
                 ("chat-constructor", generation.TransformersChatGenerator))
_CONSTRUCTOR_BINDINGS = tuple((kind, name, getattr(kind, name)) for _label, kind in _CONSTRUCTORS
    for name in ("__init__", "_build_pipeline" if kind is generation.TransformersText2TextGenerator else "_load_model"))
_GENERATOR_ALIASES = tuple((name, getattr(generation, name)) for name in
    ("TransformersText2TextGenerator", "TransformersCausalGenerator", "TransformersChatGenerator",
     "GenerationModelAvailability"))

_GENERATORS = tuple((kind, kind.generate_text) for kind in (
    generation.TransformersText2TextGenerator, generation.TransformersCausalGenerator,
    generation.TransformersChatGenerator,
))
_GENERATION_FUNCTIONS = tuple((name, value) for name, value in tuple(vars(generation).items())
    if type(value) is FunctionType and value.__globals__ is vars(generation))


class DatasetPreparationResourceError(RuntimeError):
    pass


class DatasetPreparationResources:
    def __init__(self, backend):
        self._thread, self._lock = get_ident(), Lock()
        self._backend = backend
        self._bindings = ()
        self._pending = set()
        self._entered = self._exited = self._unknown = self._sealed = False
        self._prepared = False
        self._confirmed = False

    def prepare(self):
        if self._prepared or self._sealed:
            self.unknown()
            raise DatasetPreparationResourceError("Original Dataset resources cannot be prepared twice.")
        self._prepared = True
        module = import_module(__package__ + ".prepare_training_dataset")
        examples = import_module(__package__ + ".example_generation")
        if (type(self._backend) is not FunctionType or
                self._backend is not module._ORIGINAL_DATASET_ENTRY or
                module.prepare_training_dataset is not self._backend):
            raise DatasetPreparationResourceError("Original Dataset producer is unavailable.")
        bindings = []
        for owner, name in ((module, "_ORIGINAL_DATASET_HELPERS"),
                            (examples, "_ORIGINAL_DATASET_GENERATION_HELPERS")):
            pairs = vars(owner).get(name)
            if type(pairs) is not tuple or not 1 <= len(pairs) <= 256:
                raise DatasetPreparationResourceError("Original Dataset helpers are unavailable.")
            bindings.append((owner, name, pairs))
            for row in pairs:
                if (type(row) is not tuple or len(row) != 2 or type(row[0]) is not str or
                        type(row[1]) is not FunctionType):
                    raise DatasetPreparationResourceError("Original Dataset helper is unsupported.")
                bindings.append((owner, row[0], row[1]))
        self._bindings = tuple(bindings)
        self.assert_current()

    def assert_current(self):
        if (self._sealed or get_ident() != self._thread or
                any(vars(owner).get(name) is not original for owner, name, original in self._bindings) or
                generation.get_or_create_local_text_generator is not _FACTORY or
                generation.capture_standard_generation_completion is not _COMPLETION or
                generation.ensure_generation_model_is_available is not _AVAILABILITY or
                any(getattr(kind, name) is not original for kind, name, original in _CONSTRUCTOR_BINDINGS) or
                any(vars(generation).get(name) is not original for name, original in _GENERATOR_ALIASES) or
                any(vars(generation).get(name) is not method for name, method in _GENERATION_FUNCTIONS) or
                any(vars(kind).get("generate_text") is not method for kind, method in _GENERATORS)):
            self._unknown = True
            raise DatasetPreparationResourceError("Original Dataset resource bindings changed.")

    def unknown(self):
        with self._lock:
            self._unknown = True

    def enter(self, backend, custom):
        self.assert_current()
        if self._entered or backend is not self._backend:
            self.unknown()
            raise DatasetPreparationResourceError("Original Dataset producer cannot reenter.")
        self._entered = True
        if custom:
            self.unknown()

    def reserve(self):
        self.assert_current()
        if not self._entered or self._exited:
            self.unknown()
            raise DatasetPreparationResourceError("Original Dataset frame is not active.")
        resource = object()
        with self._lock:
            self._pending.add(resource)
        return resource

    def finish(self, resource, confirmed):
        with self._lock:
            if self._sealed or resource not in self._pending:
                self._unknown = True
                return
            self._unknown = self._unknown or confirmed is not True
            self._pending.remove(resource)

    def seal(self):
        with self._lock:
            if self._sealed:
                return self._confirmed
        try:
            self.assert_current()
        except DatasetPreparationResourceError:
            self.unknown()
        with self._lock:
            self._confirmed = self._entered and self._exited and not self._pending and not self._unknown
            self._sealed = True
            self._bindings = ()
            self._backend = None
            return self._confirmed

    @property
    def confirmed(self):
        with self._lock:
            return self._sealed and self._confirmed


@contextmanager
def dataset_preparation_resource_scope(backend):
    owner, parent = DatasetPreparationResources(backend), _CURRENT.get()
    if parent is not None:
        parent.unknown()
        owner.unknown()
    token = _CURRENT.set(owner)
    try:
        owner.prepare()
        yield owner
    finally:
        owner.seal()
        _CURRENT.reset(token)


@contextmanager
def original_dataset_preparation_frame(backend, *, custom=False):
    owner = _CURRENT.get()
    if owner is None:
        yield
        return
    owner.enter(backend, custom)
    try:
        yield
    finally:
        try:
            owner.assert_current()
        finally:
            owner._exited = True


def dataset_model_source_attempted():
    # The current local-cache/source helper has no original source-lifetime
    # proof. Its result must not erase that missing fact, even on a cache hit.
    owner = _CURRENT.get()
    if owner is not None:
        owner.assert_current()
        owner.unknown()


def dataset_model_availability(factory, config):
    owner = _CURRENT.get()
    if owner is None:
        return factory(config)
    owner.assert_current()
    if factory is not _AVAILABILITY:
        owner.unknown()
        raise DatasetPreparationResourceError("Original Dataset availability helper changed.")
    resource, confirmed = owner.reserve(), False
    try:
        with dataset_generation_source_scope("availability", config) as source:
            result = _AVAILABILITY(config)
            source.availability_result(result)
            owner.assert_current()
        confirmed = source.confirmed
        return result
    finally:
        owner.finish(resource, confirmed)


class _DatasetGenerator:
    def __init__(self, owner, original):
        self._owner, self._original = owner, original
        self._method = next((method for kind, method in _GENERATORS if type(original) is kind), None)
        if self._method is None or "generate_text" in vars(original):
            raise DatasetPreparationResourceError("Original Dataset generator is unsupported.")
        method = original.generate_text
        if type(method) is not MethodType or method.__self__ is not original or method.__func__ is not self._method:
            raise DatasetPreparationResourceError("Original Dataset generation method changed.")

    def _same(self):
        self._owner.assert_current()
        if ("generate_text" in vars(self._original) or
                vars(type(self._original)).get("generate_text") is not self._method):
            raise DatasetPreparationResourceError("Original Dataset generation method changed.")

    def generate_text(self, *args, **kwargs):
        self._same()
        resource, completion = self._owner.reserve(), None
        confirmed = False
        try:
            completion = _COMPLETION(self._original)
            return self._method(self._original, *args, **kwargs)
        finally:
            try:
                self._same()
                if completion is not None:
                    confirmed = completion() is True
                self._same()
            finally:
                self._owner.finish(resource, confirmed)


def dataset_local_generator(factory, config, **kwargs):
    owner = _CURRENT.get()
    if owner is None:
        return factory(config, **kwargs)
    owner.assert_current()
    if factory is not _FACTORY:
        owner.unknown()
        raise DatasetPreparationResourceError("Original Dataset generator factory changed.")
    resource, setup, completion = owner.reserve(), OriginalGeneratorSetup(), None
    confirmed = False
    try:
        with dataset_generation_source_scope("generator", config, _CONSTRUCTORS) as source:
            original = _FACTORY(config, **kwargs, _original_setup=setup)
            source.generator_result(original)
            owner.assert_current()
        # A resident hit and separately observed source closure are different
        # facts. Never rewrite the setup's source_attempted history.
        if setup.is_resident(original) or source.confirmed:
            completion = _COMPLETION(original)
        borrowed = _DatasetGenerator(owner, original)
        if completion is not None:
            confirmed = completion() is True
        owner.assert_current()
        return borrowed
    finally:
        setup.release()
        owner.finish(resource, confirmed)
