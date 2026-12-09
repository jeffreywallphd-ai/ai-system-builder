"""Manual diffusion lifecycle with inert tensors; no model, Torch or GPU load."""
from collections import OrderedDict
from contextlib import contextmanager, ExitStack
from concurrent.futures import Future
import gc
from pathlib import Path
import sys
import tempfile
from threading import Event, Thread
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import patch
import weakref

from ..tasks import ordinary_training_driver as scopes


def fixture():
    api = ModuleType('synthetic_manual_torch')
    api.calls = []
    api.pre, api.post = OrderedDict(), OrderedDict()
    class Tensor:
        def backward(self): api.calls.append('backward')
    class Parameter(Tensor): pass
    class RandomSampler:
        def __init__(self, dataset): self.data_source = dataset; self.generator = None; self.replacement = False
        def __iter__(self): return iter(range(len(self.data_source)))
    class BatchSampler:
        def __init__(self, sampler): self.sampler = sampler; self.drop_last = False; self.batch_size = 1
        def __iter__(self):
            for i in self.sampler: yield [i]
    def collate(batch): return batch
    class Fetcher:
        def __init__(self, loader): self.dataset = loader.dataset; self.collate_fn = loader.collate_fn; self.auto_collation = True; self.drop_last = False
        def fetch(self, index): return self.collate_fn([self.dataset[i] for i in index])
    class Iterator:
        def __init__(self, loader):
            self._dataset = loader.dataset; self._num_workers = 0; self._pin_memory = False
            self._timeout = 0; self._collate_fn = loader.collate_fn; self._drop_last = False
            self._world_size = 1; self._rank = 0
            self._index_sampler = loader.batch_sampler; self._sampler_iter = iter(loader.batch_sampler)
            self._dataset_fetcher = Fetcher(loader); self._num_yielded = 0
        def __iter__(self): return self
        def __next__(self):
            value = self._next_data(); self._num_yielded += 1; return value
        def _next_index(self): return next(self._sampler_iter)
        def _next_data(self): return self._dataset_fetcher.fetch(self._next_index())
    class DataLoader:
        def __init__(self, dataset, *, batch_size=1, shuffle=True):
            if batch_size != 1 or shuffle is not True: raise AssertionError('Changed loader options')
            self.dataset = dataset; self.num_workers = 0; self.persistent_workers = self.pin_memory = False
            self.prefetch_factor = self.worker_init_fn = self.generator = self.multiprocessing_context = None
            self.timeout = 0; self.drop_last = False; self.collate_fn = collate; self.batch_size = 1
            self.sampler = RandomSampler(dataset); self.batch_sampler = BatchSampler(self.sampler)
        def _get_iterator(self): return Iterator(self)
        def __iter__(self): return self._get_iterator()
    class Optimizer:
        @staticmethod
        def profile_hook_step(operation):
            def wrapper(self):
                result = operation(self); self._optimizer_step_code(); return result
            wrapper.__wrapped__ = operation
            return wrapper
        def _patch_step_function(self):
            if not getattr(type(self).step, 'hooked', False):
                type(self).step = self.profile_hook_step(type(self).step)
                type(self).step.hooked = True
        def _optimizer_step_code(self): pass
    class AdamW(Optimizer):
        def __init__(self, parameters, *, lr=1e-4):
            self._patch_step_function()
            self.param_groups = [{'params': list(parameters), 'differentiable': False, 'capturable': False,
                'maximize': False, 'foreach': None, 'fused': None}]
            self._optimizer_step_pre_hooks = OrderedDict(); self._optimizer_step_post_hooks = OrderedDict()
        def _init_group(self): pass
        def step(self): self._init_group(); api.calls.append('step')
        def zero_grad(self, *, set_to_none=True):
            if set_to_none is not True: raise AssertionError('Changed zero-grad option')
            api.calls.append('zero')
    types = dict(loader=DataLoader, optimizer=AdamW, tensor=Tensor, parameter=Parameter,
        iterator=Iterator, sampler=RandomSampler, batch_sampler=BatchSampler, fetcher=Fetcher)
    for name, cls in types.items(): setattr(api, name, cls)
    bindings = tuple((api, name, cls) for name, cls in types.items())
    for cls, names in ((DataLoader, ('__init__', '__iter__', '_get_iterator')),
            (Iterator, ('__init__', '__iter__', '__next__', '_next_data', '_next_index')),
            (RandomSampler, ('__iter__',)), (BatchSampler, ('__iter__',)), (Fetcher, ('fetch',)),
            (Optimizer, ('profile_hook_step', '_patch_step_function')),
            (AdamW, ('__init__', 'zero_grad', '_optimizer_step_code', '_init_group')),
            (Tensor, ('backward',))):
        bindings += tuple((cls, name, getattr(cls, name)) for name in names)
    sdk = dict(types, bindings=bindings, collate=collate, pre=api.pre, post=api.post,
        step=AdamW.step, wrapper=Optimizer.profile_hook_step)
    return api, sdk


@contextmanager
def prepared(api, sdk):
    from ..tasks import ordinary_diffusion_training_driver as manual
    with patch.object(manual, '_sdk', return_value=sdk):
        with scopes.ordinary_training_driver_scope() as scope:
            parameters = [api.parameter()]
            driver = scopes.prepare_ordinary_diffusion_driver(api.loader, api.optimizer, parameters)
            loader, optimizer = api.loader([1, 2]), api.optimizer(parameters)
            scopes.observe_ordinary_diffusion_driver(driver, 'bind', loader, optimizer)
            yield manual, scope, driver, loader, optimizer


def run_epoch(driver, loader, optimizer, loss, *, stop_after=None):
    count = 0
    with scopes.ordinary_diffusion_epoch(driver, loader) as iterator:
        for _batch in iterator:
            scopes.run_ordinary_diffusion_step(driver, loss, optimizer)
            count += 1
            if count == stop_after: break


class OrdinaryDiffusionTrainingDriverTests(unittest.TestCase):
    def test_original_diffusion_recipe_preserves_metrics_progress_and_max_steps(self):
        from ..models import TrainModelTaskRequest
        from ..tasks import ordinary_diffusion_training_driver as manual
        from ..tasks import train_model_multimodal as recipe
        for active in (False, True):
            for steps in (1, 3):
                api, sdk = fixture(); progress = []
                # All math and model receivers are inert. Exercise the actual
                # recipe orchestration, including its exception/result handling.
                api.tensor.shape = (1,)
                api.tensor.to = lambda self, *a, **kw: self
                api.tensor.__mul__ = lambda self, value: self
                api.tensor.float = api.tensor.detach = api.tensor.cpu = api.tensor.long = lambda self: self
                api.tensor.__float__ = lambda self: 0.25
                api.loader.__len__ = lambda self: len(self.dataset)
                tensor = api.tensor()
                dataset = [{'pixel_values': tensor, 'input_ids': tensor} for _ in range(2)]
                sdk['collate'] = lambda batch: batch[0]
                # The loader's original constructor reads its closed collate binding.
                original_loader = api.loader.__init__
                def loader_init(self, *args, **kwargs):
                    original_loader(self, *args, **kwargs); self.collate_fn = sdk['collate']
                api.loader.__init__ = loader_init
                sdk['bindings'] = tuple((owner, name, loader_init if owner is api.loader and name == '__init__' else original)
                    for owner, name, original in sdk['bindings'])
                class Model:
                    dtype = 'synthetic-float'; config = SimpleNamespace(scaling_factor=1)
                    def __init__(self): self.parameter = api.parameter(); self.parameter.requires_grad = True
                    def to(self, *args, **kwargs): return self
                    def requires_grad_(self, flag): return self
                    def add_adapter(self, config): pass
                    def parameters(self): return [self.parameter]
                    def train(self): pass
                    def encode(self, value): return SimpleNamespace(latent_dist=SimpleNamespace(sample=lambda: tensor))
                    def __call__(self, *args): return SimpleNamespace(sample=tensor) if len(args) == 3 else [tensor]
                class Factory:
                    @classmethod
                    def from_pretrained(cls, *args, **kwargs): return Model()
                class Scheduler:
                    config = SimpleNamespace(num_train_timesteps=10)
                    def add_noise(self, *args): return tensor
                    @classmethod
                    def from_pretrained(cls, *args, **kwargs): return cls()
                torch = ModuleType('torch'); functional = ModuleType('torch.nn.functional')
                functional.mse_loss = lambda *args, **kwargs: tensor
                torch.nn = ModuleType('torch.nn'); torch.nn.functional = functional
                torch.optim = SimpleNamespace(AdamW=api.optimizer)
                torch.device = lambda kind: SimpleNamespace(type=kind)
                torch.cuda = SimpleNamespace(is_available=lambda: False)
                torch.randn_like = lambda value: tensor; torch.randint = lambda *args, **kwargs: tensor
                data = ModuleType('torch.utils.data'); data.DataLoader = api.loader
                utils = ModuleType('torch.utils'); utils.data = data; torch.utils = utils
                diffusion = ModuleType('diffusers')
                diffusion.AutoencoderKL = diffusion.UNet2DConditionModel = Factory; diffusion.DDPMScheduler = Scheduler
                peft = ModuleType('peft'); peft.LoraConfig = lambda **kwargs: object()
                transformers = ModuleType('transformers'); transformers.CLIPTokenizer = transformers.CLIPTextModel = Factory
                modules = {'torch': torch, 'torch.nn': torch.nn, 'torch.nn.functional': functional,
                    'torch.utils': utils, 'torch.utils.data': data, 'diffusers': diffusion, 'peft': peft, 'transformers': transformers}
                parent = Path(__file__).resolve().parents[6] / '.local-codex/t'
                with self.subTest(active=active, steps=steps), tempfile.TemporaryDirectory(dir=parent) as directory, ExitStack() as stack:
                    root = Path(directory)
                    payload = TrainModelTaskRequest(baseModel={'localPath': str(root/'base')}, datasets=[], method='lora',
                        commonParameters={'maxSteps': steps, 'numEpochs': 2}, output={}, validation={'enabled': False})
                    stack.enter_context(patch.dict(sys.modules, modules))
                    stack.enter_context(patch.object(manual, '_sdk', return_value=sdk) if active else
                        patch.object(manual, '_sdk', side_effect=AssertionError('Unexpected SDK probe')))
                    stack.enter_context(patch.object(recipe, 'load_manifest_bundle', return_value=recipe.ManifestBundle([{}], [])))
                    stack.enter_context(patch.object(recipe, '_DiffusionLoraDataset', return_value=dataset))
                    stack.enter_context(patch.object(recipe, '_save_diffusion_lora_weights', return_value={}))
                    stack.enter_context(patch.object(recipe, '_build_output_metadata', return_value=({}, None, None)))
                    stack.enter_context(patch.object(recipe, '_candidate', return_value={'synthetic': True}))
                    scope = stack.enter_context(scopes.ordinary_training_driver_scope()) if active else None
                    result = recipe.train_diffusion_lora_model(payload, training_task='diffusion-lora', run_id='synthetic',
                        output_path=root/'out', output_model_name='synthetic', on_progress=progress.append)
                    self.assertEqual(result.status, 'succeeded', result.error)
                    self.assertEqual(result.metrics, {'train_loss': 0.25})
                    self.assertEqual(len(result.logs), steps)
                    self.assertEqual([item['batch'] for item in progress if item['stage'] == 'training'], list(range(1, steps+1)))
                    if scope is not None: self.assertFalse(scope.driver_confirmed)
                if active: self.assertTrue(scope.driver_confirmed)
                self.assertEqual(api.calls, ['backward', 'step', 'zero'] * steps)

    def test_exact_manual_epochs_and_early_exit_freeze_only_after_scope_exit(self):
        for early in (None, 1):
            api, sdk = fixture()
            with prepared(api, sdk) as (_, scope, driver, loader, optimizer):
                for _ in range(2): run_epoch(driver, loader, optimizer, api.tensor(), stop_after=early)
                scopes.observe_ordinary_diffusion_driver(driver, 'finished')
                self.assertFalse(scope.driver_confirmed)
            self.assertTrue(scope.driver_confirmed)
            self.assertEqual(api.calls, ['backward', 'step', 'zero'] * (4 if early is None else 2))
            self.assertEqual(driver.__dict__, {'scope': None})

    def test_first_optimizer_wrapper_and_existing_wrapper_are_both_supported(self):
        for initialized in (False, True):
            api, sdk = fixture()
            if initialized:
                api.optimizer([api.parameter()]); sdk['step'] = api.optimizer.step
            with prepared(api, sdk) as (_, scope, driver, loader, optimizer):
                run_epoch(driver, loader, optimizer, api.tensor())
                scopes.observe_ordinary_diffusion_driver(driver, 'finished')
            self.assertTrue(scope.driver_confirmed)

    def test_copied_wrapper_markers_do_not_replace_original_constructor_closure(self):
        from ..tasks import ordinary_diffusion_training_driver as manual
        api, sdk = fixture()
        with patch.object(manual, '_sdk', return_value=sdk), scopes.ordinary_training_driver_scope() as scope:
            parameters = [api.parameter()]
            driver = scopes.prepare_ordinary_diffusion_driver(api.loader, api.optimizer, parameters)
            def substitute(self): api.calls.append('foreign-step')
            substitute.__wrapped__ = sdk['step']; substitute.hooked = True
            api.optimizer.step = substitute
            loader, optimizer = api.loader([1]), api.optimizer(parameters)
            scopes.observe_ordinary_diffusion_driver(driver, 'bind', loader, optimizer)
            run_epoch(driver, loader, optimizer, api.tensor())
            scopes.observe_ordinary_diffusion_driver(driver, 'finished')
        self.assertFalse(scope.driver_confirmed)

    def test_skipped_reordered_and_future_returned_operations_are_not_completed(self):
        for mode in ('skip', 'reorder', 'future'):
            api, sdk = fixture()
            with self.subTest(mode=mode), prepared(api, sdk) as (_, scope, driver, loader, optimizer):
                with scopes.ordinary_diffusion_epoch(driver, loader) as iterator:
                    next(iterator)
                    if mode == 'skip': pass
                    elif mode == 'reorder':
                        scopes.observe_ordinary_diffusion_driver(driver, 'begin', 'step', optimizer, optimizer.step)
                    else:
                        loss = api.tensor()
                        scopes.observe_ordinary_diffusion_driver(driver, 'begin', 'backward', loss, loss.backward)
                        loss.backward()
                        scopes.observe_ordinary_diffusion_driver(driver, 'returned', 'backward', Future())
                scopes.observe_ordinary_diffusion_driver(driver, 'finished')
            self.assertFalse(scope.driver_confirmed)

    def test_instance_shadows_of_original_iterator_and_optimizer_delegates_are_denied(self):
        for name in ('_get_iterator', '_next_index', '_optimizer_step_code', '_init_group'):
            api, sdk = fixture()
            with self.subTest(name=name), prepared(api, sdk) as (_, scope, driver, loader, optimizer):
                if name == '_get_iterator':
                    loader._get_iterator = lambda: api.iterator(loader)
                elif name in ('_optimizer_step_code', '_init_group'):
                    setattr(optimizer, name, lambda: None)
                with scopes.ordinary_diffusion_epoch(driver, loader) as iterator:
                    if name == '_next_index': iterator._next_index = lambda: next(iterator._sampler_iter)
                    for _batch in iterator: scopes.run_ordinary_diffusion_step(driver, api.tensor(), optimizer)
                scopes.observe_ordinary_diffusion_driver(driver, 'finished')
            self.assertFalse(scope.driver_confirmed)

    def test_empty_partial_duplicate_or_foreign_finish_never_qualifies(self):
        for mode in ('empty', 'partial', 'duplicate', 'thread', 'unknown', 'future'):
            api, sdk = fixture()
            with self.subTest(mode=mode), prepared(api, sdk) as (_, scope, driver, loader, optimizer):
                if mode != 'empty': run_epoch(driver, loader, optimizer, api.tensor())
                if mode == 'partial': continue
                if mode == 'thread':
                    worker = Thread(target=lambda: scopes.observe_ordinary_diffusion_driver(driver, 'finished'))
                    worker.start(); worker.join(2); self.assertFalse(worker.is_alive())
                else:
                    scopes.observe_ordinary_diffusion_driver(driver, 'finished' if mode != 'unknown' else 'invented')
                if mode == 'duplicate': scopes.observe_ordinary_diffusion_driver(driver, 'finished')
                if mode == 'future': scopes.observe_ordinary_diffusion_driver(Future(), 'finished')
            self.assertFalse(scope.driver_confirmed)

    def test_parallel_pinning_custom_callbacks_aliases_and_changed_methods_are_unknown(self):
        for mode in ('workers', 'persistent', 'pin', 'prefetch', 'worker-init', 'collate', 'sampler',
                'optimizer-pre', 'optimizer-post', 'global-pre', 'global-post', 'capturable', 'foreach',
                'params', 'parameter-hook', 'loss-hook', 'step', 'backward', 'alias', 'iterator-next', 'iterator-fetch', 'iterator-worker'):
            api, sdk = fixture()
            with self.subTest(mode=mode), prepared(api, sdk) as (_, scope, driver, loader, optimizer):
                if mode == 'workers': loader.num_workers = 1
                if mode == 'persistent': loader.persistent_workers = True
                if mode == 'pin': loader.pin_memory = True
                if mode == 'prefetch': loader.prefetch_factor = 2
                if mode == 'worker-init': loader.worker_init_fn = lambda _: None
                if mode == 'collate': loader.collate_fn = lambda batch: batch
                if mode == 'sampler': loader.sampler = object()
                if mode == 'optimizer-pre': optimizer._optimizer_step_pre_hooks[1] = lambda: None
                if mode == 'optimizer-post': optimizer._optimizer_step_post_hooks[1] = lambda: None
                if mode == 'global-pre': api.pre[1] = lambda: None
                if mode == 'global-post': api.post[1] = lambda: None
                if mode in ('capturable', 'foreach'): optimizer.param_groups[0][mode] = True
                if mode == 'params': optimizer.param_groups[0]['params'] = [api.parameter()]
                if mode == 'parameter-hook': optimizer.param_groups[0]['params'][0]._backward_hooks = {1: lambda: None}
                if mode == 'loss-hook': api.tensor._backward_hooks = {1: lambda: None}
                if mode == 'step': optimizer.step = lambda: api.calls.append('foreign-step')
                if mode == 'backward': api.tensor.backward = lambda self: api.calls.append('foreign-backward')
                if mode == 'alias': api.optimizer = type('Foreign', (), {})
                if mode == 'iterator-next': api.iterator.__next__ = lambda self: (_ for _ in ()).throw(StopIteration)
                if mode == 'iterator-fetch': api.fetcher.fetch = lambda self, index: []
                if mode == 'iterator-worker':
                    original = api.iterator.__init__
                    def changed(instance, loader): original(instance, loader); instance._num_workers = 1
                    api.iterator.__init__ = changed
                run_epoch(driver, loader, optimizer, api.tensor())
                scopes.observe_ordinary_diffusion_driver(driver, 'finished')
            self.assertFalse(scope.driver_confirmed)

    def test_backward_step_and_zero_failures_do_not_become_completed(self):
        for stage in ('backward', 'step', 'zero'):
            api, sdk = fixture()
            # A bound original operation can fail without being replaced.
            original = api.calls
            class Calls(list):
                def append(self, value):
                    if value == stage: raise RuntimeError('Synthetic original failure')
                    original.append(value)
            api.calls = Calls()
            with self.subTest(stage=stage), self.assertRaises(RuntimeError):
                with prepared(api, sdk) as (_, scope, driver, loader, optimizer):
                    run_epoch(driver, loader, optimizer, api.tensor())
                    scopes.observe_ordinary_diffusion_driver(driver, 'finished')
            self.assertFalse(scope.driver_confirmed)
            self.assertEqual(driver.__dict__, {'scope': None})

    def test_held_step_cannot_supply_a_driver_fact(self):
        api, sdk = fixture(); entered, release = Event(), Event(); seen, errors = [], []
        class Calls(list):
            def append(self, value):
                if value == 'step':
                    entered.set()
                    if not release.wait(3): raise RuntimeError('Synthetic wait timeout')
                super().append(value)
        api.calls = Calls()
        def run():
            try:
                with prepared(api, sdk) as (_, scope, driver, loader, optimizer):
                    seen.append(scope); run_epoch(driver, loader, optimizer, api.tensor())
                    scopes.observe_ordinary_diffusion_driver(driver, 'finished')
            except BaseException as error: errors.append(type(error).__name__)
        worker = Thread(target=run); worker.start()
        try:
            self.assertTrue(entered.wait(3)); self.assertFalse(seen[0].driver_confirmed)
        finally: release.set(); worker.join(3)
        self.assertFalse(worker.is_alive()); self.assertEqual(errors, []); self.assertTrue(seen[0].driver_confirmed)

    def test_nested_scopes_and_mixed_trainer_manual_profiles_cannot_share_proof(self):
        api, sdk = fixture()
        with prepared(api, sdk) as (_, scope, driver, loader, optimizer):
            with scopes.ordinary_training_driver_scope() as child: pass
            run_epoch(driver, loader, optimizer, api.tensor())
            scopes.observe_ordinary_diffusion_driver(driver, 'finished')
        self.assertFalse(scope.driver_confirmed); self.assertFalse(child.driver_confirmed)
        api, sdk = fixture()
        with prepared(api, sdk) as (_, scope, driver, loader, optimizer):
            scopes.prepare_ordinary_training_driver(object, object(), object(), object())
            run_epoch(driver, loader, optimizer, api.tensor())
            scopes.observe_ordinary_diffusion_driver(driver, 'finished')
        self.assertFalse(scope.driver_confirmed)

    def test_no_scope_preserves_operations_and_never_probes_sdk(self):
        from ..tasks import ordinary_diffusion_training_driver as manual
        api, _sdk = fixture(); params = [api.parameter()]
        with patch.object(manual, '_sdk', side_effect=AssertionError('Unexpected SDK probe')):
            driver = scopes.prepare_ordinary_diffusion_driver(api.loader, api.optimizer, params)
            loader, optimizer = api.loader([1, 2]), api.optimizer(params)
            scopes.observe_ordinary_diffusion_driver(driver, 'bind', loader, optimizer)
            run_epoch(driver, loader, optimizer, api.tensor())
            scopes.observe_ordinary_diffusion_driver(driver, 'finished')
        self.assertIsNone(driver); self.assertEqual(api.calls, ['backward', 'step', 'zero'] * 2)

    def test_retired_scope_retains_no_training_objects(self):
        api, sdk = fixture()
        with prepared(api, sdk) as (_, scope, driver, loader, optimizer):
            loss = api.tensor(); refs = [weakref.ref(x) for x in (loader, optimizer, loss)]
            run_epoch(driver, loader, optimizer, loss)
            scopes.observe_ordinary_diffusion_driver(driver, 'finished')
        del loader, optimizer, loss
        gc.collect()
        self.assertTrue(scope.driver_confirmed); self.assertTrue(all(ref() is None for ref in refs))


if __name__ == '__main__': unittest.main()
