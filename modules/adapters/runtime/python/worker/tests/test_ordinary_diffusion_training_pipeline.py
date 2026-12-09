"""Complete original diffusion control flow with real tiny files and inert SDKs."""
from collections import OrderedDict
from concurrent.futures import Future
from contextlib import contextmanager
from importlib import import_module
from pathlib import Path
import sys
import tempfile
import json
from threading import Event, Thread
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np

from ..tasks import ordinary_training_pipeline as pipeline
from ..tasks import ordinary_training_driver as drivers
from .test_ordinary_diffusion_training_source import fixture as source_fixture, payload
from .test_ordinary_diffusion_training_output import fixture as output_fixture
from .test_ordinary_diffusion_training_driver import fixture as driver_fixture
from .test_original_training_task import fixture as owner_fixture

training = import_module('modules.adapters.runtime.python.worker.tasks.train_model')


@contextmanager
def fixture():
    with source_fixture() as source, output_fixture() as output:
        torch = source.shared.torch; tensor = torch.Tensor; module = torch.nn.Module
        calls = []
        tensor.shape = property(lambda self: self.value.shape)
        tensor.float = tensor.detach = tensor.cpu = tensor.long = lambda self: self
        tensor.to = lambda self, *args, **kwargs: self
        tensor.__mul__ = lambda self, value: self
        tensor.__float__ = lambda self: float(self.value)
        tensor.backward = lambda self: calls.append('backward')
        class Parameter(tensor):
            def __init__(self, value): super().__init__(value); self.requires_grad = False
        class Parameters(list):
            def __call__(self): return (value for _name,value in self)
        def named_modules(self): yield '', self
        def state_dict(self): return {name: tensor(value.value.copy()) for name,value in self.parameters}
        module.named_modules, module.state_dict = named_modules, state_dict
        module._save_to_state_dict = lambda *args: None
        module.get_extra_state = lambda self: None
        def to(self, device):
            self.device = device
            for _name, value in self.parameters: value.device = device
            return self
        def grad(self, enabled):
            for _name,value in self.parameters: value.requires_grad = enabled
            return self
        def init_with_parameters(original):
            def initialize(self, reference):
                original(self,reference)
                self.parameters = Parameters([('base',Parameter([1]))])
                self._modules = {}
                self._state_dict_hooks = OrderedDict(); self._state_dict_pre_hooks = OrderedDict()
            return initialize
        for cls in source.factories[1:4]:
            cls.__init__ = init_with_parameters(cls.__init__)
            cls.to, cls.requires_grad_ = to, grad
            cls.named_modules, cls.state_dict = named_modules,state_dict
            cls._save_to_state_dict,cls.get_extra_state = module._save_to_state_dict,module.get_extra_state
            cls.dtype = 'synthetic-float'
        encoder,vae,unet = source.factories[1:4]
        encoder.__call__ = lambda self, ids: [tensor([0])]
        vae.encode = lambda self, pixels: SimpleNamespace(latent_dist=SimpleNamespace(sample=lambda: tensor([0])))
        unet.__call__ = lambda self, *args: SimpleNamespace(sample=tensor([0]))
        unet.train = lambda self: None
        def adapter(self, config):
            value = Parameter([0]); value.requires_grad = True
            self.parameters.append(('synthetic.lora_A.default.weight',value))
            self.peft_config = {'default':config}; self._hf_peft_config_loaded = True
        unet.add_adapter = adapter
        scheduler = source.factories[4]
        scheduler.config = property(lambda self: SimpleNamespace(**self._internal_dict))
        torch.randn_like = lambda value: tensor(np.zeros_like(value.value))
        torch.randint = lambda low,high,shape,**kwargs: tensor(np.zeros(shape,dtype='int64'))
        functional = ModuleType('torch.nn.functional'); functional.mse_loss = lambda *args,**kwargs: tensor(np.asarray(0.25))
        torch.nn.functional = functional
        api, driver_sdk = driver_fixture()
        original_init = api.loader.__init__
        collate = lambda batch: batch[0]
        def loader_init(self,*args,**kwargs):
            original_init(self,*args,**kwargs); self.collate_fn = collate
        api.loader.__init__ = loader_init; api.loader.__len__ = lambda self: len(self.dataset)
        driver_sdk.update(tensor=tensor,parameter=Parameter,collate=collate)
        driver_sdk['bindings'] = tuple((owner,name,loader_init if owner is api.loader and name=='__init__' else original)
            for owner,name,original in driver_sdk['bindings'] if not (name=='backward')) + ((tensor,'backward',tensor.backward),)
        torch.optim = SimpleNamespace(AdamW=api.optimizer)
        data = ModuleType('torch.utils.data'); data.DataLoader = api.loader
        utils = ModuleType('torch.utils'); utils.data = data; torch.utils = utils
        peft = ModuleType('peft')
        def config(**kwargs):
            value = output.sdk['config'](); value.target_modules = set(kwargs['target_modules']); return value
        peft.LoraConfig = config
        public = sys.modules['diffusers']; public.AutoencoderKL,public.UNet2DConditionModel,public.DDPMScheduler = source.factories[2:]
        transformers = source.shared.sdk
        transformers.CLIPTokenizer,transformers.CLIPTextModel = source.factories[:2]
        namespace = sys.modules[output.sdk['unet'].__module__]
        unet.__module__ = namespace.__name__; namespace.UNet2DConditionModel = unet
        output_sdk = dict(output.sdk,tensor=tensor,module=module,unet=unet)
        output_sdk['bindings'] = tuple((owner,name,unet if name=='UNet2DConditionModel' else original)
            for owner,name,original in output_sdk['bindings']) + tuple((module,name,getattr(module,name))
                for name in ('state_dict','modules','named_modules'))
        with patch.dict(sys.modules, {'torch':torch,'torch.nn':torch.nn,'torch.nn.functional':functional,
                'torch.utils':utils,'torch.utils.data':data,'peft':peft}), \
                patch.object(drivers,'_sdk',side_effect=AssertionError('Diffusion must not use Trainer')), \
                patch('modules.adapters.runtime.python.worker.tasks.ordinary_diffusion_training_driver._sdk',return_value=driver_sdk), \
                patch.object(output.diffusion,'_sdk',return_value=output_sdk):
            yield SimpleNamespace(source=source,output=output,torch=torch,api=api,calls=calls,unet=unet)


class OriginalDiffusionPipelineTests(unittest.TestCase):
    def setUp(self):
        parent=Path.cwd()/'.local-codex/t'; parent.mkdir(parents=True,exist_ok=True)
        self.temp=tempfile.TemporaryDirectory(dir=parent); self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name).resolve()

    def test_actual_original_diffusion_producer_closes_only_after_all_scopes(self):
        value=payload(self.root)
        with fixture() as f:
            with pipeline.ordinary_training_resource_scope(training.train_model) as resources:
                result=training.train_model(value)
                self.assertFalse(resources.confirmed)
            self.assertEqual(result.status,'succeeded',result.error)
            self.assertTrue(resources.confirmed)
            self.assertEqual(result.metrics,{'train_loss':0.25})
            self.assertEqual(result.generatedModelCandidate['artifactForm'],'adapter')
            self.assertEqual(f.output.api.calls,['extract','convert','save'])
            self.assertTrue((self.root/'output/training-run.json').is_file())

    def test_original_future_remains_required_after_complete_producer(self):
        value=payload(self.root)
        owner,_state,incoming=owner_fixture(); future=Future();owner.bind_original_future(future);owner.enter()
        with fixture(),pipeline.ordinary_training_resource_scope(training.train_model) as resources:
            result=training.train_model(value)
        self.assertEqual(result.status,'succeeded',result.error);self.assertTrue(resources.confirmed)
        owner.backend_finished(resources.confirmed)
        self.assertFalse(owner.completion(incoming)['settled'])
        future.set_result(None)
        self.assertTrue(owner.completion(incoming)['settled'])

    def test_enabled_structural_validation_uses_and_closes_original_weight_reads(self):
        closed=[]
        class safe_open:
            def __init__(self,path,**kwargs):self.path=path
            def __enter__(self):
                self.stream=Path(self.path).open('rb')
                size=int.from_bytes(self.stream.read(8),'little');self.header=json.loads(self.stream.read(size));return self
            def keys(self):return self.header.keys()
            def get_slice(self,key):return SimpleNamespace(get_shape=lambda:self.header[key]['shape'])
            def __exit__(self,*args):self.stream.close();closed.append(self.stream.closed)
        safe_open.__module__='builtins'
        value=payload(self.root);value.validation={'enabled':True}
        with fixture(),patch.dict(sys.modules,{'safetensors':SimpleNamespace(safe_open=safe_open,__version__='0.5.2')}):
            with pipeline.ordinary_training_resource_scope(training.train_model) as resources:
                result=training.train_model(value)
        self.assertEqual(result.status,'succeeded',result.error)
        self.assertTrue(closed and all(closed));self.assertTrue(resources.confirmed)

    def test_source_output_and_device_failures_cannot_supply_whole_completion(self):
        for mode in ('source', 'output', 'device'):
            value=payload(self.root)
            with self.subTest(mode=mode), fixture() as f:
                if mode=='source': f.source.behavior['future']=True
                if mode=='output': f.output.api.failure='save'
                if mode=='device': f.output.api.before_extract=lambda model: setattr(model,'device',f.torch.device('meta'))
                with pipeline.ordinary_training_resource_scope(training.train_model) as resources:
                    result=training.train_model(value)
                self.assertFalse(resources.confirmed)
                if mode=='source': self.assertEqual(result.status,'failed')

    def test_persistent_and_restoring_dataset_aliases_never_borrow_original_proof(self):
        from ..tasks import train_model_multimodal as recipe
        original=recipe._DiffusionLoraDataset
        for restoring in (False,True):
            value=payload(self.root); entered=[]
            class Foreign(original):
                def __init__(self,*args,**kwargs):
                    entered.append(True)
                    if restoring: recipe._DiffusionLoraDataset=original
                    super().__init__(*args,**kwargs)
            def progress(value):
                if value['stage']=='initializing': recipe._DiffusionLoraDataset=Foreign
            with self.subTest(restoring=restoring), fixture(), patch.object(recipe,'_DiffusionLoraDataset',original):
                with pipeline.ordinary_training_resource_scope(training.train_model) as resources:
                    result=training.train_model(value,on_progress=progress)
                self.assertEqual(result.status,'succeeded',result.error)
                self.assertEqual(entered,[True]);self.assertFalse(resources.confirmed)

    def test_original_producer_remains_pending_while_safe_writer_is_held(self):
        value=payload(self.root); entered,release=Event(),Event(); seen,results,errors=[],[],[]
        with fixture() as f:
            f.output.api.held=entered,release
            def run():
                try:
                    with pipeline.ordinary_training_resource_scope(training.train_model) as resources:
                        seen.append(resources);results.append(training.train_model(value))
                except BaseException as error: errors.append(type(error).__name__)
            worker=Thread(target=run);worker.start()
            try:
                self.assertTrue(entered.wait(3));self.assertFalse(seen[0].confirmed)
            finally:release.set();worker.join(3)
            self.assertFalse(worker.is_alive());self.assertEqual(errors,[])
            self.assertEqual(results[0].status,'succeeded',results[0].error);self.assertTrue(seen[0].confirmed)


if __name__=='__main__':unittest.main()
