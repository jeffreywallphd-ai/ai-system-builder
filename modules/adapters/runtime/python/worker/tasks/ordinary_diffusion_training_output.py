"""Closed original diffusion adapter extraction and serialization observations."""
from collections import OrderedDict
from importlib import import_module
from importlib.metadata import version
from pathlib import Path
from types import FunctionType, MethodType


def _sdk():
    if any(version(name) != expected for name, expected in
            (('diffusers','0.30.0'), ('peft','0.15.2'), ('torch','2.6.0+cu126'), ('safetensors','0.5.2'))):
        raise ValueError('Original diffusion output SDK is unsupported.')
    public, pipelines = import_module('diffusers'), import_module('diffusers.pipelines.stable_diffusion.pipeline_stable_diffusion')
    lora, base = import_module('diffusers.loaders.lora_pipeline'), import_module('diffusers.loaders.lora_base')
    utils, states = import_module('diffusers.utils'), import_module('diffusers.utils.state_dict_utils')
    peft_utils, peft_states = import_module('peft.utils'), import_module('peft.utils.save_and_load')
    configs, config = import_module('peft'), import_module('peft.tuners.lora.config')
    peft_types = import_module('peft.utils.peft_types')
    models = import_module('diffusers.models.unets.unet_2d_condition')
    torch, module = import_module('torch'), import_module('torch.nn.modules.module')
    safe, safetensors = import_module('safetensors.torch'), import_module('safetensors')
    pipeline, unet = pipelines.StableDiffusionPipeline, models.UNet2DConditionModel
    if (type(pipeline.unet_name) is not str or pipeline.unet_name != 'unet' or
            type(lora.LORA_WEIGHT_NAME_SAFE) is not str or lora.LORA_WEIGHT_NAME_SAFE != 'pytorch_lora_weights.safetensors'):
        raise ValueError('Original diffusion output names are unsupported.')
    save = lora.StableDiffusionLoraLoaderMixin.save_lora_weights
    if type(save) is not MethodType or type(save.__func__) is not FunctionType:
        raise ValueError('Original diffusion class writer is unavailable.')
    actual = pipeline.save_lora_weights
    if type(actual) is not MethodType or actual.__self__ is not pipeline or actual.__func__ is not save.__func__:
        raise ValueError('Original diffusion pipeline writer changed.')
    bindings = ((public,'StableDiffusionPipeline',pipeline), (pipelines,'StableDiffusionPipeline',pipeline),
        (public,'UNet2DConditionModel',unet), (models,'UNet2DConditionModel',unet),
        (lora.StableDiffusionLoraLoaderMixin,'save_lora_weights',save),
        (pipeline,'save_lora_weights',actual),
        (base.LoraBaseMixin,'pack_weights',base.LoraBaseMixin.pack_weights),
        (base.LoraBaseMixin,'write_lora_layers',base.LoraBaseMixin.write_lora_layers),
        (pipeline,'pack_weights',base.LoraBaseMixin.pack_weights),
        (pipeline,'write_lora_layers',base.LoraBaseMixin.write_lora_layers), (pipeline,'unet_name',pipeline.unet_name),
        (utils,'convert_state_dict_to_diffusers',states.convert_state_dict_to_diffusers),
        (states,'convert_state_dict_to_diffusers',states.convert_state_dict_to_diffusers),
        (peft_utils,'get_peft_model_state_dict',peft_states.get_peft_model_state_dict),
        (peft_states,'get_peft_model_state_dict',peft_states.get_peft_model_state_dict),
        (configs,'LoraConfig',config.LoraConfig), (config,'LoraConfig',config.LoraConfig),
        (peft_types,'PeftType',peft_types.PeftType), (torch,'Tensor',torch.Tensor),
        (torch.nn,'Module',module.Module), (module,'Module',module.Module),
        (module.Module,'state_dict',module.Module.state_dict), (module.Module,'modules',module.Module.modules),
        (module.Module,'named_modules',module.Module.named_modules),
        (base,'safetensors',safetensors), (safetensors,'torch',safe),
        (safe,'save_file',safe.save_file), (safe,'serialize_file',safe.serialize_file),
        (lora,'LORA_WEIGHT_NAME_SAFE',lora.LORA_WEIGHT_NAME_SAFE))
    return dict(bindings=bindings, tensor=torch.Tensor, module=module.Module, unet=unet, config=config.LoraConfig,
        peft_type=peft_types.PeftType.LORA, pipeline=pipeline, save=save.__func__,
        extract=peft_states.get_peft_model_state_dict, convert=states.convert_state_dict_to_diffusers)


def _same(actual, original):
    if type(original) is MethodType:
        return type(actual) is MethodType and actual.__self__ is original.__self__ and actual.__func__ is original.__func__
    return actual is original


def _method(value, name, original):
    actual = getattr(value, name)
    if type(original) is not FunctionType or type(actual) is not MethodType or actual.__self__ is not value or actual.__func__ is not original:
        raise ValueError('Original diffusion state method changed.')


def _fields(value):
    fields = object.__getattribute__(value, '__dict__')
    if type(fields) is not dict: raise ValueError('Original adapter fields are unavailable.')
    return fields


def _tensor_map(value, tensor):
    if (type(value) is not dict or not 1 <= len(value) <= 65536 or
            any(type(key) is not str or not 1 <= len(key) <= 1024 or type(item) is not tensor for key,item in value.items())):
        raise ValueError('Original adapter state is unsupported.')
    return tuple(value.items())


def _passive_graph(root, module_type):
    """Read original module registries without invoking traversal delegates."""
    pending, seen, graph, registries = [root], set(), [], []
    while pending:
        module = pending.pop()
        if id(module) in seen: continue
        if len(graph) >= 65536 or not isinstance(module,module_type):
            raise ValueError('Original diffusion state graph is unsupported.')
        seen.add(id(module)); graph.append(module)
        children = _fields(module).get('_modules')
        if (type(children) is not dict or len(children) > 65536 or
                len(graph)+len(pending)+len(children) > 65536 or
                any(type(name) is not str or not 1 <= len(name) <= 1024 for name in children)):
            raise ValueError('Original diffusion child registry is unsupported.')
        entries = tuple(dict.items(children))
        registries.append((module,children,entries))
        pending.extend(child for _name,child in reversed(entries) if child is not None)
    return tuple(graph),tuple(registries)


class DiffusionOutput:
    def __init__(self, model, extract, convert):
        self.model, self.extract, self.convert = model, extract, convert
        self.sdk = self.configurations = self.config = None
        self.graph = self.registries = self.bindings = ()
        self.state = self.converted = None
        self.state_entries = self.converted_entries = ()
        self.stage = 'preparing'

    def prepare(self):
        sdk = _sdk(); self.sdk = sdk
        if type(self.model) is not sdk['unet'] or self.extract is not sdk['extract'] or self.convert is not sdk['convert']:
            raise ValueError('Original diffusion extraction is unavailable.')
        self.configurations = _fields(self.model).get('peft_config')
        if type(self.configurations) is not dict or set(self.configurations) != {'default'}:
            raise ValueError('Original diffusion adapter selection is unsupported.')
        self.config = self.configurations['default']
        _method(self.model, 'named_modules', sdk['module'].named_modules)
        graph, registries = _passive_graph(self.model,sdk['module'])
        bindings = []
        for module in graph:
            cls = type(module)
            if (not cls.__module__.startswith(('torch.','peft.','diffusers.')) or
                    getattr(import_module(cls.__module__), cls.__name__, None) is not cls):
                raise ValueError('Custom diffusion state module is unsupported.')
            for name in ('named_modules','state_dict','_save_to_state_dict','get_extra_state'):
                original = getattr(cls,name); _method(module,name,original)
                bindings.extend(((cls,name,original),(module,name,getattr(module,name))))
        self.graph, self.registries, self.bindings = graph, registries, tuple(bindings)
        self.stable(); self.stage = 'extracting'

    def stable(self):
        sdk = self.sdk
        if sdk is None or any(not _same(getattr(owner,name),original) for owner,name,original in (*sdk['bindings'],*self.bindings)):
            raise ValueError('Original diffusion output binding changed.')
        fields = _fields(self.model)
        config = _fields(self.config)
        if (fields.get('_hf_peft_config_loaded') is not True or fields.get('peft_config') is not self.configurations or
                type(self.configurations) is not dict or set(self.configurations) != {'default'} or
                self.configurations['default'] is not self.config or type(self.config) is not sdk['config'] or
                config.get('peft_type') is not sdk['peft_type'] or config.get('base_model_name_or_path', object()) is not None or
                config.get('bias') != 'none' or config.get('use_dora') is not False or
                config.get('modules_to_save',object()) is not None or config.get('task_type',object()) is not None):
            raise ValueError('Original diffusion adapter configuration changed.')
        _method(self.model,'named_modules',sdk['module'].named_modules)
        graph,registries = _passive_graph(self.model,sdk['module'])
        for module in graph:
            for name in ('_state_dict_hooks','_state_dict_pre_hooks'):
                hooks = _fields(module).get(name)
                if type(hooks) not in (dict,OrderedDict) or hooks:
                    raise ValueError('Custom diffusion state hooks are unsupported.')
        if len(graph) != len(self.graph) or any(a is not b for a,b in zip(graph,self.graph)):
            raise ValueError('Original diffusion state graph changed.')
        for old,current in zip(self.registries,registries):
            if (old[0] is not current[0] or old[1] is not current[1] or len(old[2]) != len(current[2]) or
                    any(a[0] != b[0] or a[1] is not b[1] for a,b in zip(old[2],current[2]))):
                raise ValueError('Original diffusion child registry changed.')
        for state,entries in ((self.state,self.state_entries),(self.converted,self.converted_entries)):
            if state is not None and (len(state) != len(entries) or any(key not in state or state[key] is not value for key,value in entries)):
                raise ValueError('Original diffusion adapter state changed.')

    def extracted(self, result):
        if self.stage != 'extracting': raise ValueError('Original extraction did not run.')
        self.state_entries = _tensor_map(result,self.sdk['tensor']); self.state = result
        self.stable(); self.stage = 'converting'

    def converted_state(self, result):
        if self.stage != 'converting': raise ValueError('Original conversion did not run.')
        self.converted_entries = _tensor_map(result,self.sdk['tensor']); self.converted = result
        self.stable(); self.stage = 'ready'

    def saving(self, operation, args, kwargs):
        self.stable(); sdk = self.sdk
        if (self.stage != 'ready' or type(operation) is not MethodType or operation.__self__ is not sdk['pipeline'] or
                operation.__func__ is not sdk['save'] or len(args) != 1 or type(args[0]) is not str or
                not 1 <= len(args[0]) <= 32768 or not Path(args[0]).is_absolute() or
                set(kwargs) != {'unet_lora_layers','safe_serialization'} or kwargs['safe_serialization'] is not True or
                kwargs['unet_lora_layers'] is not self.converted):
            raise ValueError('Original diffusion safe writer is unavailable.')
        self.stage = 'saving'

    def saved(self, result):
        if self.stage != 'saving' or result is not None: raise ValueError('Original diffusion writer did not return.')
        self.stable(); self.stage = 'complete'

    def release(self):
        self.__dict__.clear()
