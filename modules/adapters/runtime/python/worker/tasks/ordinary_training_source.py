"""Optional original source-call facts, not byte custody or job completion."""
from contextlib import contextmanager
from contextvars import ContextVar
from importlib import import_module
from importlib.metadata import version
from pathlib import Path
from threading import Lock, get_ident
from types import FunctionType, MethodType

_CURRENT = ContextVar("ordinary_training_source_scope", default=None)
_ORDER = ("dataset-load", "tokenizer-load", "model-load", "dataset-map")
_VISION_ORDER = ("vision-manifest-load", "vision-processor-load", "vision-model-load")
_DIFFUSION_ORDER = ('diffusion-manifest-load', 'diffusion-tokenizer-load', 'diffusion-text-encoder-load',
    'diffusion-vae-load', 'diffusion-unet-load', 'diffusion-scheduler-load')


def _key(operation):
    if type(operation) is MethodType:
        return operation.__self__, operation.__func__
    if type(operation) is FunctionType:
        return None, operation
    raise ValueError("Original source operation is unsupported.")


def _sdk(kind):
    if kind in ("dataset-load", "dataset-map"):
        if version("datasets") != "5.0.1":
            raise ValueError("Original dataset SDK is unsupported.")
        api, loader = import_module("datasets"), import_module("datasets.load")
        dictionaries, datasets = import_module("datasets.dataset_dict"), import_module("datasets.arrow_dataset")
        bindings = ((api, "load_dataset", loader.load_dataset),
            (loader, "load_dataset", loader.load_dataset),
            (api, "DatasetDict", dictionaries.DatasetDict), (api, "Dataset", datasets.Dataset),
            (dictionaries.DatasetDict, "map", dictionaries.DatasetDict.map),
            (datasets.Dataset, "map", datasets.Dataset.map))
        return bindings, (loader.load_dataset, dictionaries.DatasetDict, datasets.Dataset)
    if version("transformers") != "4.51.3":
        raise ValueError("Original model SDK is unsupported.")
    api = import_module("transformers")
    auto = import_module("transformers.models.auto.auto_factory")
    tokenizers = import_module("transformers.models.auto.tokenization_auto")
    models = import_module("transformers.models.auto.modeling_auto")
    base_model = import_module("transformers.modeling_utils").PreTrainedModel
    base_tokenizer = import_module("transformers.tokenization_utils_base").PreTrainedTokenizerBase
    bindings = ((api, "AutoTokenizer", tokenizers.AutoTokenizer),
        (api, "AutoModelForCausalLM", models.AutoModelForCausalLM),
        (tokenizers, "AutoTokenizer", tokenizers.AutoTokenizer),
        (models, "AutoModelForCausalLM", models.AutoModelForCausalLM),
        (auto._BaseAutoModelClass, "from_pretrained", auto._BaseAutoModelClass.from_pretrained),
        (tokenizers.AutoTokenizer, "from_pretrained", tokenizers.AutoTokenizer.from_pretrained))
    return bindings, (tokenizers.AutoTokenizer, models.AutoModelForCausalLM, base_tokenizer, base_model)


def _same(left, right):
    if type(right) is MethodType:
        try:
            a, b = _key(left), _key(right)
            return a[0] is b[0] and a[1] is b[1]
        except Exception:
            return False
    return left is right


def _fields(value):
    result = object.__getattribute__(value, "__dict__")
    if type(result) is not dict:
        raise ValueError("Original source fields are unavailable.")
    return result


def _datasets(value, dictionary, dataset):
    if (type(value) is not dictionary or dict.__len__(value) not in (1, 2) or
            set(dict.keys(value)) not in ({"train"}, {"train", "validation"})):
        raise ValueError("Original eager datasets are unavailable.")
    for key, split in dict.items(value):
        if type(key) is not str or type(split) is not dataset:
            raise ValueError("Original eager dataset type is unsupported.")
        fields = _fields(split)
        if fields.get("_format_type") is not None or type(fields.get("_format_kwargs", {})) is not dict or fields.get("_format_kwargs", {}):
            raise ValueError("Custom dataset formatting is unsupported.")


def _split_maps(value, dataset, bindings):
    expected = next((original for owner, name, original in bindings if owner is dataset and name == "map"), None)
    if type(expected) is not FunctionType:
        raise ValueError("Original split mapper is unavailable.")
    for split in dict.values(value):
        if type(split).__getattribute__ is not object.__getattribute__:
            raise ValueError("Custom split lookup is unsupported.")
        receiver, operation = _key(split.map)
        if receiver is not split or operation is not expected:
            raise ValueError("Original split mapper changed.")


class OrdinaryTrainingSourceScope:
    def __init__(self):
        self._lock, self._thread = Lock(), get_ident()
        self._records = []
        self._profile, self._order, self._vision = None, _ORDER, None
        self._active = False
        self._unknown = self._closed = self._confirmed = False

    def fail(self):
        with self._lock:
            self._unknown = True

    def _prepare(self, kind, operation, args, kwargs):
        if self._profile in ("vision", "diffusion"):
            if self._vision is None:
                if self._profile == 'diffusion':
                    from .ordinary_diffusion_training_source import DiffusionSource
                    self._vision = DiffusionSource(self)
                else:
                    from .ordinary_vision_training_source import VisionSource
                    self._vision = VisionSource(self)
            return self._vision.prepare(kind, operation, args, kwargs, self._records)
        bindings, types = _sdk(kind)
        if any(not _same(getattr(target, name), original) for target, name, original in bindings):
            raise ValueError("Original source bindings changed.")
        receiver, function = _key(operation)
        record = {"kind": kind, "bindings": bindings, "types": types, "result": None}
        if kind == "dataset-load":
            if (receiver is not None or function is not types[0] or len(args) != 1 or
                    args[0] not in ("json", "csv", "parquet") or set(kwargs) != {"data_files"}):
                raise ValueError("Original local eager dataset call is unsupported.")
            files = kwargs["data_files"]
            if type(files) is not dict or not files or set(files) - {"train", "validation"}:
                raise ValueError("Original local dataset selections are unavailable.")
            if any(type(paths) is not list or not 1 <= len(paths) <= 1024 or any(type(p) is not str or
                    not 1 <= len(p) <= 32768 or not Path(p).is_absolute()
                    for p in paths) for paths in files.values()):
                raise ValueError("Original local dataset references are unsupported.")
        elif kind == "dataset-map":
            source = self._records[0]["result"]
            if (receiver is not source or type(receiver) is not types[1] or
                    function is not types[1].map or len(args) != 1 or not callable(args[0]) or
                    set(kwargs) != {"batched", "remove_columns"} or kwargs["batched"] is not True):
                raise ValueError("Original single-process dataset map is unsupported.")
            _datasets(source, types[1], types[2])
            _split_maps(source, types[2], self._records[0]["bindings"])
        else:
            factory = types[0 if kind == "tokenizer-load" else 1]
            expected = factory.from_pretrained
            if kind == "model-load" and _key(expected)[1] is not _key(bindings[4][2])[1]:
                raise ValueError("The original AutoModel factory changed.")
            if (receiver is not factory or function is not _key(expected)[1] or len(args) != 1 or
                    type(args[0]) is not str or not 1 <= len(args[0]) <= 32768 or not Path(args[0]).is_absolute()):
                raise ValueError("Original local model factory is unsupported.")
            allowed = {"use_fast", "local_files_only", "trust_remote_code", "token"} if kind == "tokenizer-load" else {
                "local_files_only", "trust_remote_code", "token", "use_safetensors", "weights_only"}
            if set(kwargs) - allowed or (kind == "tokenizer-load" and kwargs.get("use_fast") is not True):
                raise ValueError("Original model factory options are unsupported.")
            if kwargs.get("trust_remote_code", False) is not False or kwargs.get("token", False) is not False:
                raise ValueError("Custom model loading is unsupported.")
            record["reference"] = args[0]
        return record

    def _validate(self, record):
        if any(not _same(getattr(target, name), original) for target, name, original in record["bindings"]):
            raise ValueError("Original source binding changed.")
        if self._profile in ("vision", "diffusion"):
            self._vision.validate(record)
            return
        kind, result, types = record["kind"], record["result"], record["types"]
        if kind in ("dataset-load", "dataset-map"):
            _datasets(result, types[1], types[2])
            _split_maps(result, types[2], record["bindings"])
        else:
            base = types[2 if kind == "tokenizer-load" else 3]
            if not isinstance(result, base) or not type(result).__module__.startswith("transformers."):
                raise ValueError("Custom model source is unsupported.")
            # Bind the actual returned class to its original SDK module too.
            if getattr(import_module(type(result).__module__), type(result).__name__, None) is not type(result):
                raise ValueError("Original model source class changed.")
            fields = _fields(result)
            reference = fields.get("name_or_path") if kind == "tokenizer-load" else _fields(fields.get("config")).get("_name_or_path")
            if type(reference) is not str or reference != record["reference"] or "peft_config" in fields or fields.get("_hf_peft_config_loaded") is True:
                raise ValueError("Redirected model source is unsupported.")

    def call(self, kind, operation, *args, **kwargs):
        record = None
        with self._lock:
            if not self._records and not self._active and self._profile is None:
                self._profile = ('diffusion' if type(kind) is str and kind == _DIFFUSION_ORDER[0] else
                    "vision" if type(kind) is str and kind == _VISION_ORDER[0] else "text")
                self._order = _DIFFUSION_ORDER if self._profile == 'diffusion' else _VISION_ORDER if self._profile == "vision" else _ORDER
            admissible = (not self._closed and not self._unknown and not self._active and
                self._thread == get_ident() and len(self._records) < len(self._order) and
                type(kind) is str and kind == self._order[len(self._records)])
            if admissible:
                self._active = True  # Reserve before imports, callbacks or SDK effects.
            else:
                self._unknown = True
        if admissible:
            try:
                record = self._prepare(kind, operation, args, kwargs)
            except Exception:
                self.fail()
        try:
            result = operation(*args, **kwargs)  # Existing operation, exactly once.
        except BaseException:
            self.fail()
            raise
        if record is not None:
            try:
                record["result"] = result
                self._validate(record)
                record["validated"] = True  # Historical fact at this exact call return.
                if kind != "dataset-load":
                    record["result"] = None
            except Exception:
                self.fail()
        with self._lock:
            if admissible:
                self._records.append(record)
                if kind == "dataset-map":
                    # The only later source consumer was the original map receiver.
                    # Downstream PEFT/model mutation cannot reinterpret past loading.
                    for item in self._records:
                        if type(item) is dict:
                            item["result"] = None
                self._active = False
        return result

    def close(self, failed):
        try:
            confirmed = failed is False and self._thread == get_ident() and not self._unknown and not self._active
            orders = {'text': _ORDER, 'vision': _VISION_ORDER, 'diffusion': _DIFFUSION_ORDER}
            confirmed = (confirmed and type(self._profile) is str and self._profile in orders and
                self._order is orders[self._profile])
            confirmed = confirmed and len(self._records) == len(self._order)
            if confirmed:
                for record in self._records:
                    if (type(record) is not dict or record.get("validated") is not True or
                            any(not _same(getattr(target, name), original)
                                for target, name, original in record["bindings"])):
                        raise ValueError("Original source call evidence is unavailable.")
            if self._vision is not None:
                inputs_confirmed = self._vision.close()
                confirmed = confirmed and inputs_confirmed and self._profile in ("vision", "diffusion")
            elif self._profile in ("vision", "diffusion"):
                confirmed = False
        except Exception:
            confirmed = False
        with self._lock:
            if not self._closed:
                self._confirmed = confirmed and not self._unknown and not self._active
                self._closed = True
                self._records.clear()  # No model, dataset, callback or SDK receiver retention.

    @property
    def source_confirmed(self):
        with self._lock:
            return self._closed and self._confirmed


@contextmanager
def ordinary_training_source_scope():
    scope, parent = OrdinaryTrainingSourceScope(), _CURRENT.get()
    if parent is not None:
        parent.fail()
        scope.fail()
    token, failed = _CURRENT.set(scope), True
    try:
        yield scope
        failed = False
    finally:
        scope.close(failed)
        _CURRENT.reset(token)


def observe_ordinary_training_source(kind, operation, *args, **kwargs):
    scope = _CURRENT.get()
    if scope is None:
        return operation(*args, **kwargs)
    return scope.call(kind, operation, *args, **kwargs)
