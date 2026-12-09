"""Diffusion serialization lifecycle with inert weights and tiny owned files."""
from collections import OrderedDict
from contextlib import contextmanager
from enum import Enum
import gc
import json
from importlib import import_module
from pathlib import Path
import sys
import tempfile
from threading import Event, Thread
from types import MethodType, ModuleType, SimpleNamespace
import unittest
from unittest.mock import patch
import weakref

from ..tasks import ordinary_training_output as outputs
from ..tasks import ordinary_diffusion_training_output as diffusion
from ..tasks import train_model_multimodal as recipe


@contextmanager
def fixture():
    api = SimpleNamespace(calls=[], failure=None, held=None, before_extract=None)
    types = ModuleType('diffusers.synthetic_original_output')
    peft_type = Enum('PeftType', {'LORA': 'LORA'})
    class Tensor: pass
    class Config:
        def __init__(self):
            self.peft_type = peft_type.LORA; self.base_model_name_or_path = None; self.bias = 'none'
            self.use_dora = False; self.modules_to_save = self.task_type = None
            self.target_modules = {'to_q'}
    class Module:
        def __init__(self):
            self._state_dict_hooks = OrderedDict(); self._state_dict_pre_hooks = OrderedDict()
            self._modules = {}
            self.weight = Tensor()
        @property
        def children(self): return list(self._modules.values())
        @children.setter
        def children(self, values): self._modules = {str(index):child for index,child in enumerate(values)}
        def named_modules(self):
            yield '', self
            for child in self._modules.values():
                if child is not None: yield from child.named_modules()
        def modules(self):
            for _name, module in self.named_modules(): yield module
        def _save_to_state_dict(self, *args): pass
        def get_extra_state(self): return None
        def state_dict(self): return {'synthetic.lora_A.default.weight': self.weight}
    class UNet2DConditionModel(Module):
        def __init__(self):
            super().__init__(); self.peft_config = {'default': Config()}; self._hf_peft_config_loaded = True
        def save_pretrained(self, directory, *, safe_serialization):
            api.calls.append('fallback'); root = Path(directory); root.mkdir(parents=True, exist_ok=True)
            (root/'adapter_model.safetensors').write_bytes(b'synthetic-fallback')
    def extract(model):
        api.calls.append('extract')
        if api.before_extract is not None: api.before_extract(model)
        if api.failure == 'extract': raise RuntimeError('Synthetic extraction failure')
        return model.state_dict()
    def convert(state):
        api.calls.append('convert')
        if api.failure == 'convert': raise RuntimeError('Synthetic conversion failure')
        return {key.replace('.default', ''): value for key, value in state.items()}
    def pack(state, prefix): return {prefix+'.'+key: value for key, value in state.items()}
    def write(state_dict, save_directory, **kwargs):
        if api.held is not None:
            entered, release = api.held; entered.set()
            if not release.wait(3): raise RuntimeError('Synthetic bounded write wait expired')
        if api.failure == 'save': raise RuntimeError('Synthetic writer failure')
        root = Path(save_directory); root.mkdir(parents=True, exist_ok=True)
        header = json.dumps({'unet.synthetic.lora.weight': {'dtype': 'F32', 'shape': [1], 'data_offsets': [0, 4]}}).encode()
        header += b' '*(-len(header)%8)
        (root/'pytorch_lora_weights.safetensors').write_bytes(len(header).to_bytes(8,'little')+header+b'\0'*4)
    class Pipeline:
        unet_name = 'unet'
        pack_weights, write_lora_layers = staticmethod(pack), staticmethod(write)
        @classmethod
        def save_lora_weights(cls, directory, *, unet_lora_layers, safe_serialization):
            api.calls.append('save')
            if safe_serialization is not True: raise AssertionError('Changed safe writer option')
            cls.write_lora_layers(cls.pack_weights(unet_lora_layers, cls.unet_name), directory)
    for cls in (Tensor, Config, Module, UNet2DConditionModel, Pipeline):
        cls.__module__ = types.__name__; setattr(types, cls.__name__, cls)
    bindings = tuple((types, cls.__name__, cls) for cls in (Tensor, Config, Module, UNet2DConditionModel, Pipeline))
    bindings += ((Module,'state_dict',Module.state_dict), (Module,'modules',Module.modules),
        (Module,'named_modules',Module.named_modules), (Pipeline,'pack_weights',pack),
        (Pipeline,'save_lora_weights',Pipeline.save_lora_weights),
        (Pipeline,'write_lora_layers',write), (Pipeline,'unet_name','unet'))
    sdk = dict(bindings=bindings, tensor=Tensor, unet=UNet2DConditionModel, config=Config,
        peft_type=peft_type.LORA, module=Module, extract=extract, convert=convert,
        pipeline=Pipeline, save=Pipeline.save_lora_weights.__func__)
    public = ModuleType('diffusers'); public.StableDiffusionPipeline = Pipeline
    utilities = ModuleType('diffusers.utils'); utilities.convert_state_dict_to_diffusers = convert
    peft_utils = ModuleType('peft.utils'); peft_utils.get_peft_model_state_dict = extract
    actual_sdk = diffusion._sdk
    with patch.dict(sys.modules, {'diffusers': public, 'diffusers.utils': utilities,
            'peft.utils': peft_utils, types.__name__: types}), patch.object(diffusion, '_sdk', return_value=sdk):
        yield SimpleNamespace(api=api, sdk=sdk, Model=UNet2DConditionModel, Pipeline=Pipeline,
            extract=extract, convert=convert, Tensor=Tensor, diffusion=diffusion, actual_sdk=actual_sdk)


class OriginalDiffusionOutputTests(unittest.TestCase):
    def setUp(self):
        parent = Path.cwd()/'.local-codex/t'; parent.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=parent); self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()

    def test_actual_serializer_observes_primary_state_and_safe_write_only_after_exit(self):
        with fixture() as f:
            model = f.Model(); reference = weakref.ref(model)
            with outputs.ordinary_training_output_scope() as scope:
                result = recipe._save_diffusion_lora_weights(self.root, model, {'r': 1})
                self.assertFalse(scope.output_confirmed)
            self.assertTrue(scope.output_confirmed)
            self.assertEqual(result['serializationFormat'], 'diffusers-lora-safetensors')
            self.assertEqual(f.api.calls, ['extract','convert','save'])
            self.assertEqual(json.loads((self.root/'adapter_config.json').read_text()), {'r': 1})
            del model; gc.collect(); self.assertIsNone(reference())

    def test_primary_failure_preserves_original_fallback_but_never_supplies_output_closure(self):
        for stage in ('extract','convert','save'):
            with self.subTest(stage=stage), fixture() as f, outputs.ordinary_training_output_scope() as scope:
                f.api.failure = stage
                result = recipe._save_diffusion_lora_weights(self.root/stage, f.Model(), {'r': 1})
            self.assertFalse(scope.output_confirmed)
            self.assertEqual(f.api.calls[-1], 'fallback')
            self.assertEqual(result['serializationFormat'], 'adapter-safetensors')

    def test_inactive_serializer_keeps_primary_and_fallback_without_sdk_probe(self):
        for stage in (None, 'save'):
            with self.subTest(stage=stage), fixture() as f, patch.object(f.diffusion, '_sdk', side_effect=AssertionError('Unexpected SDK')):
                f.api.failure = stage
                result = recipe._save_diffusion_lora_weights(self.root/str(stage), f.Model(), {'r': 1})
            self.assertEqual(result['serializationFormat'], 'adapter-safetensors' if stage else 'diffusers-lora-safetensors')

    def test_changed_config_hook_or_static_writer_does_not_qualify(self):
        for mode in ('config','hook','static','receiver','map'):
            with self.subTest(mode=mode), fixture() as f, outputs.ordinary_training_output_scope() as scope:
                model = f.Model()
                if mode == 'config': model.peft_config['default'].base_model_name_or_path = 'synthetic-unknown'
                if mode == 'hook': model._state_dict_hooks[1] = lambda *args: None
                state = outputs.observe_ordinary_diffusion_state(model, f.extract, f.convert)
                if mode == 'static': f.Pipeline.pack_weights = staticmethod(lambda state, prefix: state)
                if mode == 'map': state = dict(state)
                operation = f.Pipeline.save_lora_weights if mode != 'receiver' else lambda *a, **kw: None
                outputs.observe_ordinary_training_save('diffusion-lora-save', operation, str(self.root),
                    unet_lora_layers=state, safe_serialization=True)
            self.assertFalse(scope.output_confirmed)

    def test_incomplete_duplicate_and_mixed_save_profiles_remain_unknown(self):
        for mode in ('partial','duplicate','mixed'):
            with self.subTest(mode=mode), fixture() as f, outputs.ordinary_training_output_scope() as scope:
                state = outputs.observe_ordinary_diffusion_state(f.Model(), f.extract, f.convert)
                if mode != 'partial':
                    outputs.observe_ordinary_training_save('diffusion-lora-save', f.Pipeline.save_lora_weights,
                        str(self.root), unet_lora_layers=state, safe_serialization=True)
                if mode == 'duplicate': outputs.observe_ordinary_diffusion_state(f.Model(), f.extract, f.convert)
                if mode == 'mixed': outputs.observe_ordinary_training_save('model-save', lambda *a, **kw: None,
                    str(self.root), safe_serialization=True)
            self.assertFalse(scope.output_confirmed)

    def test_writer_alias_drift_after_original_return_remains_unqualified(self):
        with fixture() as f, outputs.ordinary_training_output_scope() as scope:
            recipe._save_diffusion_lora_weights(self.root, f.Model(), {'r': 1})
            f.Pipeline.save_lora_weights = classmethod(lambda cls, *args, **kwargs: None)
        self.assertFalse(scope.output_confirmed)

    def test_child_traversal_shadows_are_refused_before_entry_even_when_they_restore_the_method(self):
        for mode in ('persistent','restoring','during-extract'):
            with self.subTest(mode=mode),fixture() as f:
                model,child=f.Model(),f.sdk['module']();model.children=[child];entries=[]
                original=type(child).named_modules
                def foreign(self):
                    entries.append(True)
                    if mode=='restoring':self.named_modules=MethodType(original,self)
                    yield from original(self)
                if mode=='during-extract': f.api.before_extract=lambda model:setattr(child,'named_modules',MethodType(foreign,child))
                else:child.named_modules=MethodType(foreign,child)
                with outputs.ordinary_training_output_scope() as scope:
                    result=recipe._save_diffusion_lora_weights(self.root/mode,model,{'r':1})
                self.assertEqual(result['serializationFormat'],'diffusers-lora-safetensors')
                self.assertFalse(scope.output_confirmed)
                self.assertEqual(entries,[])

    def test_original_child_registries_are_checked_without_changing_valid_aliases_or_empty_slots(self):
        for mode in ('valid','replaced','renamed','nonregular'):
            with self.subTest(mode=mode),fixture() as f:
                model,child=f.Model(),f.sdk['module']();model._modules={'first':child,'alias':child,'empty':None}
                if mode=='replaced': f.api.before_extract=lambda model:setattr(model,'_modules',dict(model._modules))
                if mode=='renamed': f.api.before_extract=lambda model:setattr(model,'_modules',{'changed':child})
                if mode=='nonregular':model._modules=[]
                with outputs.ordinary_training_output_scope() as scope:
                    result=recipe._save_diffusion_lora_weights(self.root/mode,model,{'r':1})
                self.assertEqual(result['serializationFormat'],'diffusers-lora-safetensors')
                self.assertEqual(scope.output_confirmed,mode=='valid')

    def test_actual_sdk_resolver_binds_class_writer_static_helpers_and_native_aliases(self):
        with fixture() as f:
            safe=SimpleNamespace(save_file=lambda *a,**kw:None,serialize_file=lambda *a,**kw:None)
            safetensors=SimpleNamespace(torch=safe)
            lora=SimpleNamespace(StableDiffusionLoraLoaderMixin=f.Pipeline,
                LORA_WEIGHT_NAME_SAFE=''.join(['pytorch_lora_weights','.safetensors']))
            public=SimpleNamespace(StableDiffusionPipeline=f.Pipeline,UNet2DConditionModel=f.Model)
            modules={
                'diffusers':public,
                'diffusers.pipelines.stable_diffusion.pipeline_stable_diffusion':SimpleNamespace(StableDiffusionPipeline=f.Pipeline),
                'diffusers.loaders.lora_pipeline':lora,
                'diffusers.loaders.lora_base':SimpleNamespace(LoraBaseMixin=f.Pipeline,safetensors=safetensors),
                'diffusers.utils':SimpleNamespace(convert_state_dict_to_diffusers=f.convert),
                'diffusers.utils.state_dict_utils':SimpleNamespace(convert_state_dict_to_diffusers=f.convert),
                'peft.utils':SimpleNamespace(get_peft_model_state_dict=f.extract),
                'peft.utils.save_and_load':SimpleNamespace(get_peft_model_state_dict=f.extract),
                'peft':SimpleNamespace(LoraConfig=f.sdk['config']),
                'peft.tuners.lora.config':SimpleNamespace(LoraConfig=f.sdk['config']),
                'peft.utils.peft_types':SimpleNamespace(PeftType=type(f.sdk['peft_type'])),
                'diffusers.models.unets.unet_2d_condition':SimpleNamespace(UNet2DConditionModel=f.Model),
                'torch':SimpleNamespace(Tensor=f.Tensor,nn=SimpleNamespace(Module=f.sdk['module'])),
                'torch.nn.modules.module':SimpleNamespace(Module=f.sdk['module']),
                'safetensors.torch':safe,'safetensors':safetensors}
            versions={'diffusers':'0.30.0','peft':'0.15.2','torch':'2.6.0+cu126','safetensors':'0.5.2'}
            for mode in ('valid','alias','version'):
                with self.subTest(mode=mode),patch.object(f.diffusion,'_sdk',f.actual_sdk), \
                        patch.object(f.diffusion,'import_module',side_effect=lambda name: modules[name] if name in modules else import_module(name)), \
                        patch.object(f.diffusion,'version',side_effect=lambda name:'unknown' if mode=='version' else versions[name]):
                    public.UNet2DConditionModel=object() if mode=='alias' else f.Model
                    with outputs.ordinary_training_output_scope() as scope:
                        recipe._save_diffusion_lora_weights(self.root/mode,f.Model(),{'r':1})
                    self.assertEqual(scope.output_confirmed,mode=='valid')

    def test_held_original_writer_cannot_supply_output_completion(self):
        with fixture() as f:
            entered, release = Event(), Event(); f.api.held = entered, release
            seen, failures = [], []
            def run():
                try:
                    with outputs.ordinary_training_output_scope() as scope:
                        seen.append(scope); recipe._save_diffusion_lora_weights(self.root, f.Model(), {'r': 1})
                except BaseException as error: failures.append(type(error).__name__)
            worker = Thread(target=run); worker.start()
            try:
                self.assertTrue(entered.wait(3)); self.assertFalse(seen[0].output_confirmed)
            finally: release.set(); worker.join(3)
            self.assertFalse(worker.is_alive()); self.assertEqual(failures, [])
            self.assertTrue(seen[0].output_confirmed)


if __name__ == '__main__': unittest.main()
