"""Optional original serialization/closed-stream facts, not job completion."""
from contextlib import contextmanager
from contextvars import ContextVar
from importlib import import_module
from importlib.metadata import version
import io
from io import BufferedReader, BufferedWriter, FileIO, TextIOWrapper
from pathlib import Path
from threading import Lock, get_ident
from types import BuiltinMethodType, FunctionType, MethodType

_CURRENT = ContextVar("ordinary_training_output_scope", default=None)
_PATH_TYPE = type(Path())
_PATH_OPEN = Path.open
_IO_OPEN = io.open
_MISSING = object()


def _bound(operation, receiver, function):
    return (type(operation) is MethodType and operation.__self__ is receiver and
        operation.__func__ is function and type(function) is FunctionType)


def _same(value, original):
    if type(original) is MethodType:
        return (type(value) is MethodType and value.__self__ is original.__self__ and
            value.__func__ is original.__func__)
    if type(original) is BuiltinMethodType:
        return type(value) is BuiltinMethodType and value.__self__ is original.__self__ and value == original
    return value is original


def _known(value, prefixes):
    cls = type(value)
    if (not cls.__module__.startswith(prefixes) or
            getattr(import_module(cls.__module__), cls.__name__, None) is not cls):
        raise ValueError("Original delegated writer class is unsupported.")


def _methods(value, names, bindings, *, required=()):
    for name in names:
        original = getattr(type(value), name, None)
        if original is None and name not in required:
            continue
        current = getattr(value, name)
        if type(original) is FunctionType:
            valid = _bound(current, value, original)
        else:
            valid = type(original) is MethodType and type(original.__func__) is FunctionType and _same(current, original)
        if not valid:
            raise ValueError("Original delegated writer method changed.")
        bindings.extend(((type(value), name, original), (value, name, current)))


def _configuration(value, base, prefixes, bindings, seen):
    if id(value) in seen:
        return
    if len(seen) >= 32 or not isinstance(value, base):
        raise ValueError("Original configuration writer is unsupported.")
    seen.add(id(value))
    _known(value, prefixes)
    if getattr(value, "_auto_class", None) is not None:
        raise ValueError("Custom configuration export is unsupported.")
    _methods(value, ("save_pretrained", "to_json_file", "to_json_string", "to_dict", "to_diff_dict",
        "_get_non_default_generation_parameters"), bindings, required=("save_pretrained",))
    fields = object.__getattribute__(value, "__dict__")
    if type(fields) is not dict or len(fields) > 256:
        raise ValueError("Original configuration shape is unsupported.")
    for name, child in fields.items():
        if isinstance(child, base):
            bindings.append((value, name, child))
            _configuration(child, base, prefixes, bindings, seen)


def _adapter_configurations(receiver, bindings):
    config_module = import_module("peft.config")
    base = config_module.PeftConfigMixin
    bindings.append((config_module, "PeftConfigMixin", base))
    configurations = receiver.peft_config
    if (type(configurations) is not dict or not 1 <= len(configurations) <= 16 or
            any(type(key) is not str or not 1 <= len(key) <= 128 for key in configurations)):
        raise ValueError("Original adapter configurations are unsupported.")
    bindings.extend(((receiver, "peft_config", configurations),
        (configurations, "#entries", tuple(configurations.items()))))
    seen = set()
    for configuration in configurations.values():
        _configuration(configuration, base, ("peft.",), bindings, seen)


def _sdk(kind, operation):
    if type(operation) is not MethodType or version("transformers") != "4.51.3":
        raise ValueError("Original serialization SDK is unsupported.")
    receiver = operation.__self__
    if kind == "tokenizer-save":
        base = import_module("transformers.tokenization_utils_base").PreTrainedTokenizerBase
        if not isinstance(receiver, base):
            raise ValueError("Original tokenizer writer is unsupported.")
        bindings = [(base, "save_pretrained", base.save_pretrained)]
        for name in ("_save_pretrained", "save_vocabulary"):
            method = getattr(receiver, name)
            if type(method) is not MethodType or method.__self__ is not receiver:
                raise ValueError("Original tokenizer writer is unsupported.")
            bindings.append((type(receiver), name, method.__func__))
        # Fast tokenizers delegate the actual write to their original native
        # backend. Slow SDK tokenizers use the bound vocabulary writer above.
        fast = next((cls for cls in type(receiver).__mro__ if cls.__name__ == "PreTrainedTokenizerFast" and
            cls.__module__ == "transformers.tokenization_utils_fast"), None)
        if fast is not None:
            if version("tokenizers") != "0.21.4":
                raise ValueError("Original native tokenizer SDK is unsupported.")
            fast_module, package = import_module("transformers.tokenization_utils_fast"), import_module("tokenizers")
            native_module = import_module("tokenizers.tokenizers")
            native_type, backend = package.Tokenizer, receiver.backend_tokenizer
            descriptor = fast.backend_tokenizer
            if (fast_module.PreTrainedTokenizerFast is not fast or native_module.Tokenizer is not native_type or
                    type(backend) is not native_type or
                    type(backend.save) is not BuiltinMethodType or backend.save.__self__ is not backend):
                raise ValueError("Original native tokenizer writer is unsupported.")
            bindings.extend(((fast_module, "PreTrainedTokenizerFast", fast), (fast, "backend_tokenizer", descriptor),
                (package, "Tokenizer", native_type), (receiver, "backend_tokenizer", backend),
                (native_module, "Tokenizer", native_type),
                (native_type, "save", native_type.save), (backend, "save", backend.save)))
        expected = base.save_pretrained
    elif kind == "image-processor-save":
        image_module = import_module("transformers.image_processing_base")
        base = image_module.ImageProcessingMixin
        if not isinstance(receiver, base):
            raise ValueError("Original image processor writer is unsupported.")
        bindings = [(image_module, "ImageProcessingMixin", base), (base, "save_pretrained", base.save_pretrained)]
        _methods(receiver, ("to_json_file", "to_json_string", "to_dict"), bindings,
            required=("to_json_file", "to_json_string", "to_dict"))
        expected = base.save_pretrained
    else:
        if version("safetensors") != "0.5.2":
            raise ValueError("Original safe-weight writer is unsupported.")
        model_module = import_module("transformers.modeling_utils")
        base = model_module.PreTrainedModel
        if not isinstance(receiver, base):
            if version("peft") != "0.15.2":
                raise ValueError("Original adapter writer is unsupported.")
            model_module = import_module("peft.peft_model")
            base = model_module.PeftModel
            if not isinstance(receiver, base):
                raise ValueError("Original model writer is unsupported.")
            adapter = True
        else:
            adapter = False
        safe = import_module("safetensors.torch")
        bindings = [(base, "save_pretrained", base.save_pretrained),
            (model_module, "safe_save_file", safe.save_file), (safe, "save_file", safe.save_file),
            (safe, "serialize_file", safe.serialize_file)]
        expected = base.save_pretrained
        if adapter:
            _adapter_configurations(receiver, bindings)
        else:
            config_module = import_module("transformers.configuration_utils")
            config_base, configuration = config_module.PretrainedConfig, receiver.config
            bindings.extend(((config_module, "PretrainedConfig", config_base), (receiver, "config", configuration)))
            _configuration(configuration, config_base, ("transformers.",), bindings, set())
            generation = getattr(receiver, "generation_config", _MISSING)
            if generation is not _MISSING:
                bindings.append((receiver, "generation_config", generation))
            if generation is not _MISSING and generation is not None:
                generation_module = import_module("transformers.generation.configuration_utils")
                generation_base = generation_module.GenerationConfig
                bindings.append((generation_module, "GenerationConfig", generation_base))
                _configuration(generation, generation_base, ("transformers.",), bindings, set())
            if getattr(receiver, "_hf_peft_config_loaded", False) is True:
                if version("peft") != "0.15.2":
                    raise ValueError("Original adapter configuration SDK is unsupported.")
                _adapter_configurations(receiver, bindings)
        _methods(receiver, ("state_dict", "can_generate", "_fix_state_dict_keys_on_save",
            "get_adapter_state_dict", "active_adapters"), bindings)
    if (not _bound(operation, receiver, expected) or
            not type(receiver).__module__.startswith(("transformers.", "peft.")) or
            getattr(import_module(type(receiver).__module__), type(receiver).__name__, None) is not type(receiver) or
            getattr(receiver, "_auto_class", None) is not None):
        raise ValueError("Custom serialization is unsupported.")
    return receiver, expected, tuple(bindings)


class _File:
    def __init__(self, scope): self.scope, self.done = scope, False

    def finish(self, confirmed):
        with self.scope._lock:
            if self.done or self.scope._closed or self not in self.scope._pending:
                self.scope._unknown = True
                return
            self.done = True
            self.scope._pending.remove(self)
            self.scope._unknown = self.scope._unknown or confirmed is not True


class OrdinaryTrainingOutputScope:
    def __init__(self):
        self._lock, self._thread = Lock(), get_ident()
        self._saves, self._pending = [], set()
        self._files = 0
        self._profile = self._diffusion = None
        self._active = self._unknown = self._closed = self._confirmed = False

    def fail(self):
        with self._lock: self._unknown = True

    def file(self):
        with self._lock:
            if self._closed or self._thread != get_ident() or self._files >= 64:
                self._unknown = True
                return None
            self._files += 1
            result = _File(self)
            self._pending.add(result)
            return result

    def save(self, kind, operation, *args, **kwargs):
        if kind == 'diffusion-lora-save' or self._profile == 'diffusion':
            return self.save_diffusion(kind,operation,args,kwargs)
        record = None
        with self._lock:
            eligible = (not self._closed and not self._unknown and not self._active and
                self._thread == get_ident() and len(self._saves) < 2 and
                type(kind) is str and (kind == "model-save" if not self._saves else
                    kind in ("tokenizer-save", "image-processor-save")))
            if eligible: self._active, self._profile = True, 'standard'
            else: self._unknown = True
        if eligible:
            try:
                receiver, function, bindings = _sdk(kind, operation)
                if (len(args) != 1 or type(args[0]) is not str or not 1 <= len(args[0]) <= 32768 or
                        (kind == "model-save" and (kwargs.get("safe_serialization") is not True or
                            set(kwargs) - {"safe_serialization", "max_shard_size"})) or
                        (kind in ("tokenizer-save", "image-processor-save") and kwargs)):
                    raise ValueError("Original serialization call is unsupported.")
                record = (receiver, function, bindings)
                self._stable(record)
            except Exception: self.fail()
        try:
            result = operation(*args, **kwargs)
        except BaseException:
            self.fail()
            raise
        if record is not None:
            try:
                self._stable(record)
                if (kind == "model-save" and result is not None or kind in ("tokenizer-save", "image-processor-save") and
                        (type(result) is not (tuple if kind == "tokenizer-save" else list) or not 1 <= len(result) <= 32 or
                            any(type(p) is not str or not 1 <= len(p) <= 32768 for p in result))):
                    raise ValueError("Original serialization return is unsupported.")
            except Exception: self.fail()
        with self._lock:
            if eligible:
                self._saves.append(record)
                self._active = False
        return result

    def diffusion_state(self, model, extract, convert):
        from .ordinary_diffusion_training_output import DiffusionOutput
        child = None
        with self._lock:
            eligible = (not self._closed and not self._unknown and not self._active and
                self._thread == get_ident() and self._profile is None and not self._saves and self._diffusion is None)
            if eligible:
                self._active, self._profile = True, 'diffusion'
                child = self._diffusion = DiffusionOutput(model,extract,convert)
            else: self._unknown = True
        def observe(name, *args):
            if child is not None:
                try: getattr(DiffusionOutput,name)(child,*args)
                except Exception: self.fail()
        try:
            observe('prepare')
            state = extract(model)
            observe('extracted',state)
            result = convert(state)
            observe('converted_state',result)
            return result
        except BaseException:
            self.fail(); raise
        finally:
            if eligible:
                with self._lock: self._active = False

    def save_diffusion(self, kind, operation, args, kwargs):
        from .ordinary_diffusion_training_output import DiffusionOutput
        with self._lock:
            child = self._diffusion
            eligible = (not self._closed and not self._unknown and not self._active and
                self._thread == get_ident() and kind == 'diffusion-lora-save' and
                self._profile == 'diffusion' and type(child) is DiffusionOutput)
            if eligible: self._active = True
            else: self._unknown = True
        if eligible:
            try: DiffusionOutput.saving(child,operation,args,kwargs)
            except Exception: self.fail()
        try:
            result = operation(*args,**kwargs)
            if eligible:
                try: DiffusionOutput.saved(child,result)
                except Exception: self.fail()
            return result
        except BaseException:
            self.fail(); raise
        finally:
            if eligible:
                with self._lock: self._active = False

    def _stable(self, record):
        receiver, function, bindings = record
        if (not _bound(receiver.save_pretrained, receiver, function) or
                any(not self._binding(owner, name, original) for owner, name, original in bindings)):
            raise ValueError("Original serialization binding changed.")
        for owner, name, original in bindings:
            if owner is type(receiver) and name in ("_save_pretrained", "save_vocabulary"):
                if not _bound(getattr(receiver, name), receiver, original):
                    raise ValueError("Original tokenizer writer changed.")

    @staticmethod
    def _binding(owner, name, original):
        if type(owner) is dict and name == "#entries":
            return (len(owner) == len(original) and
                all(key in owner and owner[key] is value for key, value in original))
        return _same(getattr(owner, name), original)

    def close(self, failed):
        child = None
        try:
            confirmed = (failed is False and self._thread == get_ident() and not self._unknown and
                not self._active and not self._pending)
            if self._profile == 'diffusion':
                from .ordinary_diffusion_training_output import DiffusionOutput
                confirmed = confirmed and type(self._diffusion) is DiffusionOutput and self._diffusion.stage == 'complete' and not self._saves
                if confirmed: DiffusionOutput.stable(self._diffusion)
            else: confirmed = confirmed and self._profile == 'standard' and len(self._saves) == 2
            if confirmed:
                for record in self._saves: self._stable(record)
        except Exception: confirmed = False
        with self._lock:
            if not self._closed:
                self._confirmed = confirmed and not self._unknown and not self._active and not self._pending
                self._closed = True
                self._saves.clear()
                self._pending.clear()
                child, self._diffusion = self._diffusion, None
        if child is not None: child.release()

    @property
    def output_confirmed(self):
        with self._lock: return self._closed and self._confirmed


@contextmanager
def ordinary_training_output_scope():
    scope, parent = OrdinaryTrainingOutputScope(), _CURRENT.get()
    if parent is not None: parent.fail(); scope.fail()
    token, failed = _CURRENT.set(scope), True
    try:
        yield scope
        failed = False
    finally:
        scope.close(failed)
        _CURRENT.reset(token)


def observe_ordinary_training_save(kind, operation, *args, **kwargs):
    scope = _CURRENT.get()
    return operation(*args, **kwargs) if scope is None else scope.save(kind, operation, *args, **kwargs)


def observe_ordinary_diffusion_state(model, extract, convert):
    scope = _CURRENT.get()
    return convert(extract(model)) if scope is None else scope.diffusion_state(model,extract,convert)


def _file(kind, path, value=None):
    scope = _CURRENT.get()
    if scope is None:
        if kind == "read-text": return path.read_text(encoding="utf-8")
        if kind == "write-text": return path.write_text(value, encoding="utf-8")
        if kind == "read-bytes": return path.read_bytes()
        return path.write_bytes(value)
    resource = scope.file()
    expected, mode = {"read-text": (TextIOWrapper, "r"), "write-text": (TextIOWrapper, "w"),
        "read-bytes": (BufferedReader, "rb"), "write-bytes": (BufferedWriter, "wb")}[kind]
    try:
        options = {"encoding": "utf-8"} if "text" in kind else {}
        original_open = (type(path) is _PATH_TYPE and Path.open is _PATH_OPEN and
            io.open is _IO_OPEN and _bound(path.open, path, _PATH_OPEN))
        # Match Path.write_bytes' validation before opening the destination.
        data = memoryview(value) if kind == "write-bytes" else value
        with path.open(mode, **options) as stream:
            result = stream.read() if kind.startswith("read-") else stream.write(data)
        if resource is not None:
            buffer = stream.buffer if type(stream) is TextIOWrapper else stream
            buffer_type = BufferedReader if kind.startswith("read-") else BufferedWriter
            raw = buffer.raw if type(buffer) is buffer_type else None
            resource.finish(original_open and Path.open is _PATH_OPEN and io.open is _IO_OPEN and
                _bound(path.open, path, _PATH_OPEN) and type(stream) is expected and stream.closed is True and
                type(buffer) is buffer_type and buffer.closed is True and type(raw) is FileIO and raw.closed is True)
        return result
    except BaseException:
        scope.fail()
        raise


def read_ordinary_training_text(path): return _file("read-text", path)
def write_ordinary_training_text(path, value): return _file("write-text", path, value)
def read_ordinary_training_bytes(path): return _file("read-bytes", path)
def write_ordinary_training_bytes(path, value): return _file("write-bytes", path, value)
