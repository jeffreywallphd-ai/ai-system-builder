"""Closed optional PyTorch manual-loop facts, independent of whole job closure."""
from collections import OrderedDict
from importlib import import_module
from importlib.metadata import version
from types import FunctionType, GeneratorType, MethodType


def _fields(value):
    fields = object.__getattribute__(value, '__dict__')
    if type(fields) is not dict:
        raise ValueError('Original manual-loop fields are unavailable.')
    return fields


def _sdk():
    if version('torch') != '2.6.0+cu126':
        raise ValueError('Original manual-loop SDK is unsupported.')
    torch = import_module('torch')
    data, loaders = import_module('torch.utils.data'), import_module('torch.utils.data.dataloader')
    samplers, fetch = import_module('torch.utils.data.sampler'), import_module('torch.utils.data._utils.fetch')
    collate = import_module('torch.utils.data._utils.collate')
    optim, adamw = import_module('torch.optim'), import_module('torch.optim.adamw')
    optimizer = import_module('torch.optim.optimizer')
    tensor, parameter = import_module('torch._tensor'), import_module('torch.nn.parameter')
    types = dict(loader=loaders.DataLoader, optimizer=adamw.AdamW, tensor=tensor.Tensor,
        parameter=parameter.Parameter, iterator=loaders._SingleProcessDataLoaderIter,
        sampler=samplers.RandomSampler, batch_sampler=samplers.BatchSampler, fetcher=fetch._MapDatasetFetcher)
    bindings = ((data, 'DataLoader', types['loader']), (loaders, 'DataLoader', types['loader']),
        (optim, 'AdamW', types['optimizer']), (adamw, 'AdamW', types['optimizer']),
        (torch, 'Tensor', types['tensor']), (tensor, 'Tensor', types['tensor']),
        (parameter, 'Parameter', types['parameter']),
        (loaders, '_SingleProcessDataLoaderIter', types['iterator']),
        (samplers, 'RandomSampler', types['sampler']), (samplers, 'BatchSampler', types['batch_sampler']),
        (fetch, '_MapDatasetFetcher', types['fetcher']), (loaders, '_utils', loaders._utils),
        (collate, 'default_collate', collate.default_collate),
        (optimizer, '_global_optimizer_pre_hooks', optimizer._global_optimizer_pre_hooks),
        (optimizer, '_global_optimizer_post_hooks', optimizer._global_optimizer_post_hooks))
    for cls, names in ((types['loader'], ('__init__', '__iter__', '_get_iterator')),
            (types['iterator'], ('__init__', '__iter__', '__next__', '_next_data', '_next_index')),
            (types['sampler'], ('__iter__',)), (types['batch_sampler'], ('__iter__',)),
            (types['fetcher'], ('fetch',)), (optimizer.Optimizer, ('profile_hook_step', '_patch_step_function')),
            (types['optimizer'], ('__init__', 'zero_grad', '_optimizer_step_code', '_init_group')),
            (types['tensor'], ('backward',))):
        for name in names:
            method = getattr(cls, name)
            if type(method) is not FunctionType:
                raise ValueError('Original manual-loop methods are unsupported.')
            bindings += ((cls, name, method),)
    return dict(types, bindings=bindings, collate=collate.default_collate,
        pre=optimizer._global_optimizer_pre_hooks, post=optimizer._global_optimizer_post_hooks,
        step=types['optimizer'].step, wrapper=optimizer.Optimizer.profile_hook_step)


def _empty_hooks(value):
    return type(value) in (dict, OrderedDict) and not value


def _method(receiver, name, original):
    actual = getattr(receiver, name)
    if type(actual) is not MethodType or actual.__self__ is not receiver or actual.__func__ is not original:
        raise ValueError('Original manual-loop receiver changed.')


def _step_matches(actual, original, wrapper):
    if actual is original:
        return True
    # Optimizer.__init__ wraps AdamW.step once. Accept only that SDK closure,
    # not an arbitrary function that copies __wrapped__ or the hooked marker.
    codes = [code for code in wrapper.__code__.co_consts
        if type(code) is type(wrapper.__code__) and code.co_name == 'wrapper']
    return (type(actual) is FunctionType and len(codes) == 1 and actual.__code__ is codes[0] and
        actual.__globals__ is wrapper.__globals__ and getattr(actual, '__wrapped__', None) is original and
        getattr(actual, 'hooked', None) is True and type(actual.__closure__) is tuple and
        len(actual.__closure__) == 1 and actual.__closure__[0].cell_contents is original)


class ManualDiffusionDriver:
    def __init__(self, scope, loader_type, optimizer_type, parameters):
        self.scope, self.loader_type, self.optimizer_type = scope, loader_type, optimizer_type
        self.parameters = parameters
        self.sdk = self.parameter_refs = self.loader = self.optimizer = self.step = None
        self.iterator = self.fetcher = self.sampler = self.batch_sampler = self.group = self.group_params = None
        self.stage, self.steps, self.epoch_steps = 'preparing', 0, 0

    def prepare(self):
        sdk = _sdk()
        if (self.loader_type is not sdk['loader'] or self.optimizer_type is not sdk['optimizer'] or
                type(self.parameters) is not list or not 1 <= len(self.parameters) <= 65536 or
                any(type(parameter) is not sdk['parameter'] for parameter in self.parameters) or
                len({id(parameter) for parameter in self.parameters}) != len(self.parameters) or
                type(sdk['step']) is not FunctionType):
            raise ValueError('Original manual-loop constructors are unavailable.')
        self.sdk, self.parameter_refs = sdk, tuple(self.parameters)
        self.stable(); self.stage = 'prepared'

    def stable(self):
        sdk = self.sdk
        if (sdk is None or any(getattr(target, name) is not original for target, name, original in sdk['bindings']) or
                not _empty_hooks(sdk['pre']) or not _empty_hooks(sdk['post']) or
                len(self.parameters) != len(self.parameter_refs) or
                any(left is not right for left, right in zip(self.parameters, self.parameter_refs))):
            raise ValueError('Original manual-loop source changed.')
        if self.step is not None and self.optimizer_type.step is not self.step:
            raise ValueError('Original optimizer step changed.')

    def profile(self):
        self.stable(); sdk = self.sdk
        loader, optimizer = _fields(self.loader), _fields(self.optimizer)
        if (type(self.loader) is not self.loader_type or type(self.optimizer) is not self.optimizer_type or
                type(loader.get('num_workers')) is not int or loader['num_workers'] != 0 or
                loader.get('persistent_workers') is not False or loader.get('pin_memory') is not False or
                loader.get('prefetch_factor', object()) is not None or loader.get('worker_init_fn', object()) is not None or
                loader.get('generator', object()) is not None or getattr(self.loader, 'multiprocessing_context') is not None or
                type(loader.get('timeout')) not in (int, float) or loader['timeout'] != 0 or
                loader.get('drop_last') is not False or loader.get('collate_fn') is not sdk['collate'] or
                loader.get('sampler') is not self.sampler or loader.get('batch_sampler') is not self.batch_sampler):
            raise ValueError('Original single-process loader profile is unavailable.')
        sampler, batches = _fields(self.sampler), _fields(self.batch_sampler)
        if (type(self.sampler) is not sdk['sampler'] or type(self.batch_sampler) is not sdk['batch_sampler'] or
                sampler.get('data_source') is not loader.get('dataset') or sampler.get('generator', object()) is not None or
                sampler.get('replacement') is not False or batches.get('sampler') is not self.sampler or
                batches.get('drop_last') is not False or batches.get('batch_size') != loader.get('batch_size') or
                type(loader.get('batch_size')) is not int or loader['batch_size'] < 1):
            raise ValueError('Original loader sampler changed.')
        groups = optimizer.get('param_groups')
        if (type(groups) is not list or len(groups) != 1 or groups[0] is not self.group or
                type(self.group) is not dict or self.group.get('params') is not self.group_params or
                type(self.group_params) is not list or len(self.group_params) != len(self.parameter_refs) or
                any(left is not right for left, right in zip(self.group_params, self.parameter_refs)) or
                any(self.group.get(name) is not False for name in ('differentiable', 'capturable', 'maximize')) or
                any(self.group.get(name, object()) is not None for name in ('foreach', 'fused')) or
                not _empty_hooks(optimizer.get('_optimizer_step_pre_hooks')) or
                not _empty_hooks(optimizer.get('_optimizer_step_post_hooks'))):
            raise ValueError('Original synchronous optimizer profile is unavailable.')
        for receiver, names in ((self.loader, ('__iter__', '_get_iterator')), (self.sampler, ('__iter__',)),
                (self.batch_sampler, ('__iter__',)),
                (self.optimizer, ('step', 'zero_grad', '_optimizer_step_code', '_init_group'))):
            if type(receiver).__getattribute__ is not object.__getattribute__:
                raise ValueError('Custom manual-loop lookup is unsupported.')
            for name in names: _method(receiver, name, getattr(type(receiver), name))
        for parameter in self.parameter_refs: self.tensor_hooks(parameter)

    def tensor_hooks(self, tensor):
        for name in ('_backward_hooks', '_post_accumulate_grad_hooks'):
            value = getattr(tensor, name, None)
            if value is not None and not _empty_hooks(value):
                raise ValueError('Custom backward hooks are unsupported.')

    def bind(self, loader, optimizer):
        if self.stage != 'prepared': raise ValueError('Manual-loop receiver is already bound.')
        self.stable()
        actual = self.optimizer_type.step
        if not _step_matches(actual, self.sdk['step'], self.sdk['wrapper']):
            raise ValueError('Original optimizer constructor wrapper changed.')
        self.step, self.loader, self.optimizer = actual, loader, optimizer
        self.sampler, self.batch_sampler = _fields(loader).get('sampler'), _fields(loader).get('batch_sampler')
        groups = _fields(optimizer).get('param_groups')
        if type(groups) is not list or len(groups) != 1 or type(groups[0]) is not dict:
            raise ValueError('Original optimizer parameters are unavailable.')
        self.group, self.group_params = groups[0], groups[0].get('params')
        self.profile(); self.stage = 'bound'

    def epoch_prepare(self, loader):
        if self.stage != 'bound' or loader is not self.loader:
            raise ValueError('Original loader epoch is unavailable.')
        self.profile(); self.stage = 'epoch-preparing'

    def iterator_profile(self, *, yielded):
        self.profile(); fields = _fields(self.iterator)
        if (type(self.iterator) is not self.sdk['iterator'] or fields.get('_dataset') is not self.loader.dataset or
                type(fields.get('_num_workers')) is not int or fields['_num_workers'] != 0 or
                fields.get('_pin_memory') is not False or fields.get('_timeout') != 0 or
                type(fields.get('_world_size')) is not int or fields['_world_size'] != 1 or
                type(fields.get('_rank')) is not int or fields['_rank'] != 0 or
                fields.get('_collate_fn') is not self.sdk['collate'] or fields.get('_drop_last') is not False or
                fields.get('_index_sampler') is not self.batch_sampler or
                type(fields.get('_num_yielded')) is not int or fields['_num_yielded'] != yielded or
                fields.get('_dataset_fetcher') is not self.fetcher or type(self.fetcher) is not self.sdk['fetcher']):
            raise ValueError('Original single-process iterator changed.')
        fetched = _fields(self.fetcher)
        if (fetched.get('dataset') is not self.loader.dataset or fetched.get('collate_fn') is not self.sdk['collate'] or
                fetched.get('auto_collation') is not True or fetched.get('drop_last') is not False):
            raise ValueError('Original eager fetcher changed.')
        for receiver, names in ((self.iterator, ('__iter__', '__next__', '_next_data', '_next_index')), (self.fetcher, ('fetch',))):
            for name in names: _method(receiver, name, getattr(type(receiver), name))
        sampler_iter = fields.get('_sampler_iter')
        operation = type(self.batch_sampler).__iter__
        if (type(sampler_iter) is not GeneratorType or sampler_iter.gi_code is not operation.__code__ or
                sampler_iter.gi_running or (sampler_iter.gi_frame is not None and
                (sampler_iter.gi_frame.f_globals is not operation.__globals__ or
                 sampler_iter.gi_frame.f_locals.get('self') is not self.batch_sampler))):
            raise ValueError('Original batch iterator is unsupported.')

    def epoch_begin(self, iterator):
        if self.stage != 'epoch-preparing': raise ValueError('Original loader epoch was not prepared.')
        self.iterator, self.fetcher = iterator, _fields(iterator).get('_dataset_fetcher')
        self.epoch_steps = 0
        self.iterator_profile(yielded=0); self.stage = 'epoch'

    def epoch_end(self, succeeded):
        if succeeded is not True or self.stage != 'epoch': raise ValueError('Original loader epoch did not return.')
        self.iterator_profile(yielded=self.epoch_steps)
        self.iterator = self.fetcher = None; self.stage = 'bound'

    def begin(self, kind, receiver, operation):
        expected = {'backward': ('epoch', self.sdk['tensor'].backward),
            'step': ('backward-returned', self.step), 'zero': ('step-returned', self.optimizer_type.zero_grad)}[kind]
        if self.stage != expected[0]: raise ValueError('Original manual-loop order changed.')
        self.iterator_profile(yielded=self.epoch_steps + 1)
        if (kind == 'backward' and type(receiver) is not self.sdk['tensor']) or (kind != 'backward' and receiver is not self.optimizer):
            raise ValueError('Original manual-loop receiver changed.')
        _method(receiver, 'zero_grad' if kind == 'zero' else kind, expected[1])
        if kind == 'backward': self.tensor_hooks(receiver)
        if type(operation) is not MethodType or operation.__self__ is not receiver or operation.__func__ is not expected[1]:
            raise ValueError('Original manual-loop invocation changed.')
        self.stage = kind + '-running'

    def returned(self, kind, result):
        if self.stage != kind + '-running' or result is not None:
            raise ValueError('Original manual-loop operation did not return synchronously.')
        self.iterator_profile(yielded=self.epoch_steps + 1)
        if kind == 'zero':
            self.steps += 1; self.epoch_steps += 1; self.stage = 'epoch'
        else: self.stage = kind + '-returned'

    def finished(self):
        if self.stage != 'bound' or self.steps < 1: raise ValueError('Original manual loop is incomplete.')
        self.profile(); self.stage = 'complete'

    def release(self):
        self.__dict__.clear(); self.scope = None


OBSERVATIONS = {name.replace('_', '-'): getattr(ManualDiffusionDriver, name) for name in
    ('prepare', 'bind', 'epoch_prepare', 'epoch_begin', 'epoch_end', 'begin', 'returned', 'finished')}
