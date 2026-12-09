"""Closed original vision source/input observations, never source authority."""
from contextlib import contextmanager
from importlib import import_module
from importlib.metadata import version
import io
from pathlib import Path
from threading import get_ident
from types import FunctionType, MethodType

from .ordinary_training_source import _CURRENT, _fields, _key, _same

_PATH_TYPE, _PATH_OPEN, _IO_OPEN = type(Path()), Path.open, io.open
ORDER = ("vision-manifest-load", "vision-processor-load", "vision-model-load")


def _sdk():
    if version("transformers") != "4.51.3":
        raise ValueError("Original vision source SDK is unsupported.")
    api = import_module("transformers")
    images = import_module("transformers.models.auto.image_processing_auto")
    models = import_module("transformers.models.auto.modeling_auto")
    auto = import_module("transformers.models.auto.auto_factory")
    image_base = import_module("transformers.image_processing_base").ImageProcessingMixin
    model_base = import_module("transformers.modeling_utils").PreTrainedModel
    names = ("AutoModelForImageClassification", "AutoModelForObjectDetection", "AutoModelForSemanticSegmentation")
    factories = tuple(getattr(models, name) for name in names)
    bindings = ((api, "AutoImageProcessor", images.AutoImageProcessor),
        (images, "AutoImageProcessor", images.AutoImageProcessor),
        (images.AutoImageProcessor, "from_pretrained", images.AutoImageProcessor.from_pretrained),
        (auto._BaseAutoModelClass, "from_pretrained", auto._BaseAutoModelClass.from_pretrained))
    bindings += tuple(row for name, factory in zip(names, factories)
        for row in ((api, name, factory), (models, name, factory)))
    return bindings, (images.AutoImageProcessor, factories, image_base, model_base)


def _original_instance(value, base):
    cls = type(value)
    if (not isinstance(value, base) or not cls.__module__.startswith("transformers.") or
            getattr(import_module(cls.__module__), cls.__name__, None) is not cls or
            getattr(value, "_auto_class", None) is not None):
        raise ValueError("Custom vision source is unsupported.")


def _pillow():
    if version("pillow") != "10.4.0":
        raise ValueError("Original image decoder SDK is unsupported.")
    module = import_module("PIL.Image")
    operation = module.open
    if (type(operation) is not FunctionType or operation.__globals__ is not vars(module) or
            operation.__name__ != "open"):
        raise ValueError("Original image decoder changed.")
    if any(type(getattr(module.Image, name)) is not FunctionType or
            getattr(module.Image, name).__globals__ is not vars(module) for name in ("close", "convert", "resize")):
        raise ValueError("Original image lifecycle changed.")
    return ((module, "open", operation), *tuple((module.Image, name, getattr(module.Image, name))
        for name in ("close", "convert", "resize")))


class VisionSource:
    def __init__(self, owner):
        self.owner, self.pending = owner, set()
        self.manifests = self.images = 0
        self.batches = 0
        self.bindings = []
        self.tensor_bindings = ()

    def prepare(self, kind, operation, args, kwargs, records):
        module = import_module("modules.adapters.runtime.python.worker.tasks.train_model_multimodal")
        receiver, function = _key(operation)
        record = {"kind": kind, "result": None, "bindings": ()}
        if kind == ORDER[0]:
            if (receiver is not None or function is not module.load_manifest_bundle or
                    function.__globals__ is not vars(module) or len(args) != 1 or kwargs or
                    type(args[0]) is not module.TrainModelTaskRequest):
                raise ValueError("Original vision manifest call is unsupported.")
            selected = tuple((item.path, item.splitRole) for item in args[0].datasets if item.splitRole != "test")
            if (not 1 <= len(selected) <= 1024 or not any(role == "train" for _, role in selected) or
                    any(type(path) is not str or not 1 <= len(path) <= 32768 or
                        not Path(path).is_absolute() or role not in ("train", "validation") for path, role in selected)):
                raise ValueError("Original vision manifest references are unsupported.")
            record.update(selected=selected, reads=self.manifests, bundle=module.ManifestBundle,
                bindings=((module, "load_manifest_bundle", function), (module, "ManifestBundle", module.ManifestBundle)) + _pillow())
            return record
        bindings, types = _sdk()
        if any(not _same(getattr(owner, name), original) for owner, name, original in bindings):
            raise ValueError("Original vision SDK bindings changed.")
        if (len(args) != 1 or type(args[0]) is not str or not 1 <= len(args[0]) <= 32768 or
                not Path(args[0]).is_absolute()):
            raise ValueError("Original local vision reference is unsupported.")
        if kind == ORDER[1]:
            factory = types[0]
            if kwargs:
                raise ValueError("Custom image processor loading is unsupported.")
        else:
            factory = next((candidate for candidate in types[1] if receiver is candidate), None)
            if (factory is None or set(kwargs) != {"num_labels", "id2label", "label2id", "ignore_mismatched_sizes"} or
                    kwargs["ignore_mismatched_sizes"] is not True or type(kwargs["num_labels"]) is not int or
                    kwargs["num_labels"] < 1 or type(kwargs["id2label"]) is not dict or
                    type(kwargs["label2id"]) is not dict or len(kwargs["id2label"]) != kwargs["num_labels"] or
                    len(kwargs["label2id"]) != kwargs["num_labels"] or
                    any(type(i) is not int or not 0 <= i < kwargs["num_labels"] or type(label) is not str or
                        type(kwargs["label2id"].get(label)) is not int or
                        kwargs["label2id"].get(label) != i for i, label in kwargs["id2label"].items()) or
                    records[1].get("reference") != args[0] or
                    _key(factory.from_pretrained)[1] is not _key(bindings[3][2])[1]):
                raise ValueError("Original vision model options are unsupported.")
        if receiver is not factory or function is not _key(factory.from_pretrained)[1]:
            raise ValueError("Original vision factory changed.")
        record.update(bindings=bindings, types=types, reference=args[0])
        return record

    def validate(self, record):
        kind, value = record["kind"], record["result"]
        if kind == ORDER[0]:
            if (type(value) is not record["bundle"] or type(value.train_rows) is not list or
                    not value.train_rows or type(value.validation_rows) is not list or
                    self.manifests - record["reads"] != len(record["selected"])):
                raise ValueError("Original eager vision manifest is unavailable.")
            selected = {path for path, _ in record["selected"]}
            for rows in (value.train_rows, value.validation_rows):
                if any(type(row) is not dict or row.get("_datasetPath") not in selected for row in rows):
                    raise ValueError("Original vision rows are unsupported.")
        elif kind == ORDER[1]:
            _original_instance(value, record["types"][2])
            if any(cls.__name__ == "BaseImageProcessorFast" and cls.__module__ == "transformers.image_processing_utils_fast"
                    for cls in type(value).__mro__):
                raise ValueError("Accelerated image preprocessing is not qualified by the CPU input profile.")
            bindings = list(record["bindings"])
            for name in ("__call__", "preprocess"):
                expected, current = getattr(type(value), name), getattr(value, name)
                if (type(expected) is not FunctionType or type(current) is not MethodType or
                        current.__self__ is not value or current.__func__ is not expected):
                    raise ValueError("Original image processing changed.")
                bindings.extend(((type(value), name, expected), (value, name, current)))
            record["bindings"] = tuple(bindings)
        else:
            _original_instance(value, record["types"][3])
            fields = _fields(value)
            if (_fields(fields.get("config")).get("_name_or_path") != record["reference"] or
                    "peft_config" in fields or fields.get("_hf_peft_config_loaded") is True):
                raise ValueError("Redirected vision model source is unsupported.")

    def input(self, kind):
        owner = self.owner
        with owner._lock:
            if (owner._closed or owner._unknown or owner._thread != get_ident() or len(self.pending) >= 64 or
                    type(kind) is not str or kind not in ("manifest", "image")):
                owner._unknown = True
                return None
            result = _Input(self, kind)
            self.pending.add(result)
            return result

    def close(self):
        confirmed = (not self.pending and self.manifests > 0 and self.images > 0 and self.batches > 0 and
            bool(self.tensor_bindings) and
            all(_same(getattr(target, name), original) for target, name, original in (*self.bindings, *self.tensor_bindings)))
        self.pending.clear()
        self.bindings.clear()
        self.tensor_bindings = ()
        return confirmed


class _Input:
    def __init__(self, scope, kind):
        self.scope, self.kind, self.done = scope, kind, False
        self.stream = None
        self.original = False
        self.images, self.bindings = [], []

    def stream_opened(self, path, stream, mode):
        try:
            expected = io.TextIOWrapper if mode == "r" else io.BufferedReader
            self.original = (self.stream is None and type(path) is _PATH_TYPE and Path.open is _PATH_OPEN and
                io.open is _IO_OPEN and type(stream) is expected and type(path.open) is MethodType and
                path.open.__self__ is path and path.open.__func__ is _PATH_OPEN)
            self.stream = stream
            if not self.original:
                self.scope.owner.fail()
        except Exception:
            self.scope.owner.fail()

    def image_opened(self, image):
        try:
            if version("pillow") != "10.4.0" or len(self.images) >= 8:
                raise ValueError("Original image input is unsupported.")
            module, cls = import_module("PIL.Image"), type(image)
            if (not isinstance(image, module.Image) or not cls.__module__.startswith("PIL.") or
                    getattr(import_module(cls.__module__), cls.__name__, None) is not cls or
                    getattr(image, "n_frames", 1) != 1):
                raise ValueError("Original image decoder is unsupported.")
            fields = _fields(image)
            if any(pointer is not None and pointer is not self.stream for pointer in
                    (fields.get("fp"), fields.get("_fp"))):
                raise ValueError("Redirected image input is unsupported.")
            for name in ("close", "convert", "resize"):
                original, current = getattr(cls, name), getattr(image, name)
                if (type(original) is not FunctionType or type(current) is not MethodType or
                        current.__self__ is not image or current.__func__ is not original):
                    raise ValueError("Original image method changed.")
                self.bindings.extend(((cls, name, original), (image, name, current)))
            self.images.append(image)
        except Exception:
            self.scope.owner.fail()

    def finish(self, failed):
        owner = self.scope.owner
        try:
            stream = self.stream
            buffer = stream.buffer if type(stream) is io.TextIOWrapper else stream
            confirmed = (failed is False and self.original and Path.open is _PATH_OPEN and io.open is _IO_OPEN and
                stream.closed is True and type(buffer) is io.BufferedReader and buffer.closed is True and
                type(buffer.raw) is io.FileIO and buffer.raw.closed is True)
            if self.kind == "image":
                deferred = import_module("PIL._util").DeferredError
                confirmed = confirmed and bool(self.images) and all(
                    type(_fields(image).get("im")) is deferred and _fields(image).get("map") is None and
                    all(pointer is None or type(pointer) is deferred or pointer is stream and pointer.closed is True for pointer in
                        (_fields(image).get("fp"), _fields(image).get("_fp"))) for image in self.images)
            confirmed = confirmed and all(_same(getattr(target, name), original) for target, name, original in self.bindings)
        except Exception:
            confirmed = False
        with owner._lock:
            if self.done or owner._closed or owner._thread != get_ident() or self not in self.scope.pending:
                owner._unknown = True
            else:
                self.scope.pending.remove(self)
                owner._unknown = owner._unknown or not confirmed
                if confirmed:
                    if self.kind == "image": self.scope.images += 1
                    else: self.scope.manifests += 1
            self.done = True
        self.stream = None
        self.images.clear(); self.bindings.clear()


def image_input():
    scope = _CURRENT.get()
    if scope is None:
        return None
    if scope._profile not in ("vision", "diffusion") or scope._vision is None:
        scope.fail()
        return None
    return scope._vision.input("image")


def unsupported_input():
    scope = _CURRENT.get()
    if scope is not None:
        scope.fail()


def observe_vision_batch(value):
    """Observe existing CPU inputs without moving, copying or rewriting them."""
    scope = _CURRENT.get()
    if scope is None:
        return value
    try:
        if scope._profile not in ("vision", "diffusion") or scope._vision is None or scope._thread != get_ident():
            raise ValueError("Original vision input scope is unavailable.")
        torch = import_module("torch")
        pending, seen, tensors, visited = [value], set(), 0, 0
        while pending:
            item = pending.pop(); visited += 1
            if visited > 4096:
                raise ValueError("Original vision input structure is unsupported.")
            if type(item) is torch.Tensor:
                device = item.device
                if type(device) is not torch.device or device.type != "cpu":
                    raise ValueError("Non-CPU image preprocessing requires a separate device fence.")
                tensors += 1
            elif type(item) in (dict, list, tuple):
                if id(item) in seen or len(item) > 256 or visited + len(pending) + len(item) > 4096:
                    raise ValueError("Original vision input container is unsupported.")
                seen.add(id(item))
                if type(item) is dict and any(type(key) is not str for key in item):
                    raise ValueError("Original vision input keys are unsupported.")
                pending.extend(item.values() if type(item) is dict else item)
            elif type(item) not in (str, int, float, bool, type(None)):
                raise ValueError("Original vision input value is unsupported.")
        if not tensors:
            raise ValueError("Original vision tensor inputs are unavailable.")
        bindings = ((torch, "Tensor", torch.Tensor), (torch, "device", torch.device))
        with scope._lock:
            if scope._closed or scope._unknown or scope._thread != get_ident():
                scope._unknown = True
            else:
                # Keep one constant-size identity snapshot, not batch/tensor references.
                previous = scope._vision.tensor_bindings
                if previous and any(not _same(getattr(owner, name), original) for owner, name, original in previous):
                    scope._unknown = True
                elif not previous:
                    scope._vision.tensor_bindings = bindings
                scope._vision.batches += 1
    except Exception:
        scope.fail()
    return value


@contextmanager
def manifest_input(path, mode="r", **options):
    scope, resource = _CURRENT.get(), None
    if scope is not None:
        if scope._profile in ("vision", "diffusion") and scope._vision is not None:
            resource = scope._vision.input("manifest")
        else:
            scope.fail()
    failed = True
    try:
        with path.open(mode, **options) as stream:
            if resource is not None:
                resource.stream_opened(path, stream, mode)
            yield stream
        failed = False
    finally:
        if resource is not None:
            resource.finish(failed)


def read_manifest_text(path):
    if _CURRENT.get() is None:
        return path.read_text(encoding="utf-8")
    with manifest_input(path, encoding="utf-8") as stream:
        return stream.read()


def parquet_rows(parquet, stream):
    scope = _CURRENT.get()
    known, arrow = False, None
    if scope is not None:
        try:
            arrow = import_module("pyarrow")
            canonical, native = import_module("pyarrow.parquet.core"), import_module("pyarrow.lib")
            operation = parquet.read_table
            if (scope._profile not in ("vision", "diffusion") or scope._vision is None or version("pyarrow") != "25.0.0" or
                    type(operation) is not FunctionType or operation is not canonical.read_table or
                    operation.__globals__ is not vars(canonical) or arrow.Table is not native.Table):
                raise ValueError("Original Parquet reader is unsupported.")
            scope._vision.bindings.extend(((parquet, "read_table", operation), (canonical, "read_table", operation),
                (arrow, "Table", arrow.Table), (native, "Table", native.Table),
                (arrow.Table, "to_pylist", arrow.Table.to_pylist)))
            known = True
        except Exception:
            scope.fail()
    table = parquet.read_table(stream)
    if scope is not None and known and type(table) is not arrow.Table:
        scope.fail()
    return table.to_pylist()
