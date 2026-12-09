"""Optional original Dataset source-call facts, not byte custody or authority.

Preserve every existing call and option. Only pinned, synchronous standard SDK
calls with original receivers and eager results can contribute a completion fact.
Unknown observations never relabel an attempted source load as a resident hit.
"""
from contextlib import contextmanager
from contextvars import ContextVar
from importlib import import_module
from importlib.metadata import version
from pathlib import Path
from threading import get_ident
from types import MethodType

from ..models import ExampleGenerationConfig

_CURRENT = ContextVar("original_dataset_generation_source", default=None)


def _same(left, right):
    if type(right) is MethodType:
        return (type(left) is MethodType and left.__self__ is right.__self__ and
                left.__func__ is right.__func__)
    return left is right


def _sdk(kind):
    if kind == "snapshot-local":
        if version("huggingface-hub") != "0.31.4":
            raise ValueError("Unsupported original snapshot SDK.")
        api, source = import_module("huggingface_hub"), import_module("huggingface_hub._snapshot_download")
        original = source.snapshot_download
        return ((api, "snapshot_download", original), (source, "snapshot_download", original)), original, str
    if version("transformers") != "4.51.3":
        raise ValueError("Unsupported original generation SDK.")
    api = import_module("transformers")
    if kind == "auto-config":
        source = import_module("transformers.models.auto.configuration_auto")
        cls = source.AutoConfig
        result = import_module("transformers.configuration_utils").PretrainedConfig
        name = "AutoConfig"
    elif kind in ("auto-tokenizer", "tokenizer-load"):
        source = import_module("transformers.models.auto.tokenization_auto")
        cls = source.AutoTokenizer
        result = import_module("transformers.tokenization_utils_base").PreTrainedTokenizerBase
        name = "AutoTokenizer"
    elif kind == "model-load":
        source = import_module("transformers.models.auto.modeling_auto")
        cls = source.AutoModelForCausalLM
        result = import_module("transformers.modeling_utils").PreTrainedModel
        name = "AutoModelForCausalLM"
    elif kind == "pipeline-load":
        source = import_module("transformers.pipelines")
        result = import_module("transformers.pipelines.text2text_generation").Text2TextGenerationPipeline
        return ((api, "pipeline", source.pipeline), (source, "pipeline", source.pipeline)), source.pipeline, result
    else:
        raise ValueError("Unsupported original generation source call.")
    operation = cls.from_pretrained
    return ((api, name, cls), (source, name, cls), (cls, "from_pretrained", operation)), operation, result


class DatasetGenerationSource:
    def __init__(self, purpose, config, constructors):
        self.purpose, self._config, self._constructors = purpose, config, constructors
        self._thread, self._pending = get_ident(), 0
        self._unknown = self._closed = self._confirmed = False
        self._records, self._bindings = [], []
        self._snapshot = self._configuration()
        self._mode = self._snapshot[2] if self._snapshot else None
        generation = import_module(__package__ + ".local_text_generation")
        reference = generation._RESOLVED_MODEL_REFERENCES.get(config.model.modelId)
        self._reference = reference if type(reference) is str and Path(reference).is_absolute() else None
        self._snapshot_path = None
        self._availability_validated = False
        self._generator_validated = False
        self._constructor_identity = None
        self._availability = generation.GenerationModelAvailability
        if (purpose not in ("availability", "generator") or not self._snapshot or
                self._snapshot[0] != "transformers" or self._snapshot[-1] != "standard" or
                self._snapshot[4] is not None):
            self._unknown = True

    def _configuration(self):
        if type(self._config) is not ExampleGenerationConfig:
            return None
        model = self._config.model
        return (model.provider, model.modelId, model.inferenceMode, model.device,
                model.adapterModelId, model.adapterRevision, model.torchDtype, model.memoryMode)

    def fail(self):
        self._unknown = True

    def _current(self):
        return (not self._closed and self._thread == get_ident() and self._snapshot == self._configuration() and
                all(_same(getattr(owner, name), original) for owner, name, original in self._bindings))

    def _prepare(self, kind, operation, args, kwargs):
        if not self._current() or len(self._records) >= 8:
            raise ValueError("Original source frame changed.")
        if kind.endswith("-constructor"):
            expected = next((cls for name, cls in self._constructors if name == kind), None)
            if (self.purpose != "generator" or operation is not expected or len(args) != 2 or kwargs or
                    args[0].modelId != self._snapshot[1] or args[0].inferenceMode != self._mode):
                raise ValueError("Original generator constructor changed.")
            return (), expected
        bindings, expected, result_type = _sdk(kind)
        if not _same(operation, expected) or not all(_same(getattr(owner, name), original) for owner, name, original in bindings):
            raise ValueError("Original SDK receiver changed.")
        self._bindings.extend(bindings)
        if kind == "snapshot-local":
            if (self.purpose != "availability" or args or kwargs.get("repo_id") != self._snapshot[1] or
                    kwargs.get("local_files_only") is not True or
                    set(kwargs) - {"repo_id", "local_files_only", "allow_patterns", "ignore_patterns"}):
                raise ValueError("Original local-only source profile changed.")
        elif kind == "pipeline-load":
            if (args != ("text2text-generation",) or kwargs.get("model") != self._reference or
                    kwargs.get("tokenizer") != self._reference or set(kwargs) != {"model", "tokenizer", "model_kwargs"}):
                raise ValueError("Original pipeline reference changed.")
        elif not self._reference or args != (self._reference,) or (kind != "model-load" and kwargs):
            raise ValueError("Original generation source reference changed.")
        elif set(kwargs) - {"torch_dtype", "device_map"}:
            raise ValueError("Original generation loading profile changed.")
        return bindings, result_type

    def _validate(self, kind, result, result_type):
        if kind == "snapshot-local":
            if type(result) is not str or not Path(result).is_absolute():
                raise ValueError("Original cache lookup is not eager.")
            self._snapshot_path = result
        elif kind.endswith("-constructor"):
            if type(result) is not result_type:
                raise ValueError("Original generator type changed.")
            self._constructor_identity = id(result)
        else:
            if not isinstance(result, result_type):
                raise ValueError("Original SDK result is not eager.")
            fields = vars(result)
            if kind == "auto-config":
                if fields.get("_name_or_path") != self._reference:
                    raise ValueError("Original configuration reference changed.")
                self._mode = "text2text" if fields.get("is_encoder_decoder") is True else "causal"
            elif kind in ("auto-tokenizer", "tokenizer-load"):
                if fields.get("name_or_path") != self._reference:
                    raise ValueError("Original tokenizer reference changed.")
                if kind == "auto-tokenizer":
                    template = fields.get("chat_template")
                    self._mode = "chat" if type(template) is str and template.strip() else "causal"
            elif kind == "model-load":
                if vars(fields.get("config")).get("_name_or_path") != self._reference:
                    raise ValueError("Original model reference changed.")
            elif kind == "pipeline-load":
                if (vars(fields.get("tokenizer")).get("name_or_path") != self._reference or
                        vars(vars(fields.get("model")).get("config")).get("_name_or_path") != self._reference):
                    raise ValueError("Original pipeline sources changed.")

    def call(self, kind, operation, args, kwargs):
        record, result_type = None, None
        self._pending += 1
        try:
            try:
                if self._unknown:
                    raise ValueError("Original source profile is uncertain.")
                _bindings, result_type = self._prepare(kind, operation, args, kwargs)
                record = [kind, False]
                self._records.append(record)  # Constructor encloses its nested source calls.
            except Exception:
                self.fail()
            try:
                result = operation(*args, **kwargs)  # Original behavior and errors, exactly once.
            except BaseException:
                self.fail()
                raise
            if record is not None:
                try:
                    self._validate(kind, result, result_type)
                    if not self._current():
                        raise ValueError("Original source binding changed during loading.")
                    record[1] = True
                except Exception:
                    self.fail()
            return result
        finally:
            self._pending -= 1

    def availability_result(self, result):
        try:
            fields = vars(result)
            if (type(result) is not self._availability or fields.get("provider") != "transformers" or
                    fields.get("model_id") != self._snapshot[1] or fields.get("local_path") != self._snapshot_path or
                    fields.get("downloaded") is not False or fields.get("from_cache") is not True):
                self.fail()
            else:
                self._availability_validated = True
        except Exception:
            self.fail()

    def generator_result(self, result):
        expected = next((cls for name, cls in self._constructors if name == self._mode + "-constructor"), None)
        if (type(result) is not expected or
                self._constructor_identity is not None and self._constructor_identity != id(result)):
            self.fail()
        else:
            self._generator_validated = True

    def close(self, failed):
        if self._closed:
            return
        try:
            sequence = tuple(record[0] for record in self._records)
            if self.purpose == "availability":
                expected = ("snapshot-local",)
                if not self._availability_validated:
                    self.fail()
            else:
                if not self._generator_validated:
                    self.fail()
                prefix = () if self._snapshot[2] != "auto" else (("auto-config",) if self._mode == "text2text" else ("auto-config", "auto-tokenizer"))
                tail = (("text2text-constructor", "pipeline-load") if self._mode == "text2text" else
                        (self._mode + "-constructor", "tokenizer-load", "model-load"))
                # After auto resolution the original cache may already contain
                # the selected generator. This is source closure, not residency.
                expected = prefix if prefix and sequence == prefix else prefix + tail
            self._confirmed = (failed is False and not self._unknown and self._pending == 0 and self._current() and
                               sequence == expected and all(record[1] is True for record in self._records))
        except Exception:
            self._confirmed = False
        finally:
            self._closed = True
            self._records.clear()
            self._bindings.clear()
            self._config = self._constructors = self._availability = None

    @property
    def confirmed(self):
        return self._closed and self._confirmed


@contextmanager
def dataset_generation_source_scope(purpose, config, constructors=()):
    scope, parent = DatasetGenerationSource(purpose, config, constructors), _CURRENT.get()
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


def observe_dataset_generation_source(kind, operation, *args, **kwargs):
    scope = _CURRENT.get()
    return operation(*args, **kwargs) if scope is None else scope.call(kind, operation, args, kwargs)
