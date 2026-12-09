"""Closed original diffusion source calls; no byte custody or model authority."""
from collections import OrderedDict
from importlib import import_module
from importlib.metadata import version
from pathlib import Path
from types import FunctionType, MethodType

from .ordinary_training_source import _fields, _key, _same
from .ordinary_vision_training_source import VisionSource, ORDER as VISION_ORDER

ORDER = ('diffusion-manifest-load', 'diffusion-tokenizer-load', 'diffusion-text-encoder-load',
    'diffusion-vae-load', 'diffusion-unet-load', 'diffusion-scheduler-load')
_SUBFOLDERS = ('tokenizer', 'text_encoder', 'vae', 'unet', 'scheduler')


def _sdk():
    if version('transformers') != '4.51.3' or version('diffusers') != '0.30.0':
        raise ValueError('Original diffusion source SDK is unsupported.')
    transformers, diffusion = import_module('transformers'), import_module('diffusers')
    tokenizers = import_module('transformers.models.clip.tokenization_clip')
    text = import_module('transformers.models.clip.modeling_clip')
    vae = import_module('diffusers.models.autoencoders.autoencoder_kl')
    unet = import_module('diffusers.models.unets.unet_2d_condition')
    scheduler = import_module('diffusers.schedulers.scheduling_ddpm')
    configuration = import_module('diffusers.configuration_utils')
    factories = (tokenizers.CLIPTokenizer, text.CLIPTextModel, vae.AutoencoderKL,
        unet.UNet2DConditionModel, scheduler.DDPMScheduler)
    parents = (import_module('transformers.tokenization_utils_base').PreTrainedTokenizerBase,
        import_module('transformers.modeling_utils').PreTrainedModel,
        import_module('diffusers.models.modeling_utils').ModelMixin,
        import_module('diffusers.models.modeling_utils').ModelMixin,
        import_module('diffusers.schedulers.scheduling_utils').SchedulerMixin)
    bindings = tuple(row for factory, canonical, public in zip(factories,
        (tokenizers, text, vae, unet, scheduler), (transformers, transformers, diffusion, diffusion, diffusion))
        for row in ((canonical, factory.__name__, factory), (public, factory.__name__, factory),
            (factory, 'from_pretrained', factory.from_pretrained)))
    bindings += tuple((parent, 'from_pretrained', parent.from_pretrained) for parent in parents)
    bindings += ((configuration, 'FrozenDict', configuration.FrozenDict),)
    return bindings, factories, tuple(_key(parent.from_pretrained)[1] for parent in parents), configuration.FrozenDict


class DiffusionSource(VisionSource):
    def prepare(self, kind, operation, args, kwargs, records):
        if kind == ORDER[0]:
            # Reuse the exact existing manifest validator and its private record
            # shape. The owning source scope separately enforces diffusion order.
            return super().prepare(VISION_ORDER[0], operation, args, kwargs, records)
        index = ORDER.index(kind) - 1
        bindings, factories, loaders, frozen = _sdk()
        if any(not _same(getattr(target, name), original) for target, name, original in bindings):
            raise ValueError('Original diffusion source aliases changed.')
        receiver, function = _key(operation)
        if (receiver is not factories[index] or function is not loaders[index] or
                len(args) != 1 or type(args[0]) is not str or not 1 <= len(args[0]) <= 32768 or
                not Path(args[0]).is_absolute() or set(kwargs) != {'subfolder'} or
                type(kwargs['subfolder']) is not str or kwargs['subfolder'] != _SUBFOLDERS[index] or
                (index > 0 and records[1].get('reference') != args[0])):
            raise ValueError('Original local diffusion factory is unsupported.')
        return dict(kind=kind, result=None, bindings=bindings, factory=factories[index],
            reference=args[0], index=index, frozen=frozen)

    def validate(self, record):
        if record['kind'] == VISION_ORDER[0]:
            super().validate(record)
            return
        value, index = record['result'], record['index']
        if type(value) is not record['factory'] or getattr(value, '_auto_class', None) is not None:
            raise ValueError('Custom diffusion source is unsupported.')
        fields = _fields(value)
        if 'peft_config' in fields or fields.get('_hf_peft_config_loaded') is True:
            raise ValueError('Preloaded diffusion adapters are unsupported.')
        if index == 0:
            if fields.get('name_or_path') != record['reference']:
                raise ValueError('Redirected diffusion tokenizer is unsupported.')
            methods = ('__call__',)
        elif index == 1:
            if _fields(fields.get('config')).get('_name_or_path') != record['reference']:
                raise ValueError('Redirected diffusion text model is unsupported.')
            methods = ('forward',)
        else:
            config = fields.get('_internal_dict')
            if type(config) is not record['frozen']:
                raise ValueError('Original diffusion configuration is unavailable.')
            if index in (2, 3) and OrderedDict.get(config, '_name_or_path') != record['reference']:
                raise ValueError('Redirected diffusion model is unsupported.')
            if index == 4 and (type(OrderedDict.get(config, 'num_train_timesteps')) is not int or
                    OrderedDict.get(config, 'num_train_timesteps') < 1):
                raise ValueError('Original scheduler configuration is unavailable.')
            methods = ('encode', 'forward') if index == 2 else ('forward',) if index == 3 else ('add_noise',)
        bindings = list(record['bindings'])
        for name in methods:
            original, actual = getattr(type(value), name), getattr(value, name)
            if (type(original) is not FunctionType or type(actual) is not MethodType or
                    actual.__self__ is not value or actual.__func__ is not original):
                raise ValueError('Original diffusion source method changed.')
            bindings.extend(((type(value), name, original), (value, name, actual)))
        record['bindings'] = tuple(bindings)
