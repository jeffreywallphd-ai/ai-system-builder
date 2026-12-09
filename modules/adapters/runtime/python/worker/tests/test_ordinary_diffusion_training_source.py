"""Real tiny input files and inert diffusion factories, never model loading."""
from collections import OrderedDict
from concurrent.futures import Future
from contextlib import contextmanager
import gc
from importlib import import_module
import json
from pathlib import Path
import tempfile
from threading import Thread
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import patch
import weakref

import pyarrow as arrow
import pyarrow.parquet as parquet

from ..tasks import ordinary_training_source as source
from ..tasks import ordinary_vision_training_source as inputs
from ..tasks import ordinary_training_pipeline as pipeline
from ..tasks import train_model_multimodal as recipe
from .test_ordinary_vision_training_pipeline import sdk_fixture as vision_fixture, request
from .test_ordinary_training_pipeline import sdk_fixture as text_fixture, request as text_request, training


@contextmanager
def fixture():
    from ..tasks import ordinary_diffusion_training_source as diffusion
    with vision_fixture() as shared:
        calls, behavior = [], {}
        class FrozenDict(OrderedDict): pass
        class Loader:
            @classmethod
            def from_pretrained(cls, reference, **kwargs):
                calls.append((cls.__name__, kwargs.get('subfolder')))
                if cls.__name__ == 'DDPMScheduler' and behavior.get('future'): return Future()
                result = cls(reference)
                if cls.__name__ == 'AutoencoderKL' and behavior.get('reference'):
                    result._internal_dict['_name_or_path'] = reference+'.other'
                if cls.__name__ == 'DDPMScheduler' and behavior.get('method'):
                    result.add_noise = lambda *args: None
                return result
        class CLIPTokenizer(Loader):
            model_max_length = 4
            def __init__(self, reference): self.name_or_path = reference
            def __call__(self, caption, **kwargs):
                return SimpleNamespace(input_ids=shared.torch.Tensor([[1, 2, 3, 4]]))
        class CLIPTextModel(Loader, shared.Model):
            def forward(self, *args): pass
        class DiffusionModel(Loader, shared.Model):
            def __init__(self, reference):
                super().__init__(reference)
                self._internal_dict = FrozenDict(_name_or_path=reference)
            def forward(self, *args): pass
        class AutoencoderKL(DiffusionModel):
            def encode(self, *args): pass
        class UNet2DConditionModel(DiffusionModel): pass
        class DDPMScheduler(Loader):
            def __init__(self, reference): self._internal_dict = FrozenDict(num_train_timesteps=1000)
            def add_noise(self, samples, noise, steps): return samples
        factories = (CLIPTokenizer, CLIPTextModel, AutoencoderKL, UNet2DConditionModel, DDPMScheduler)
        namespace = ModuleType('synthetic_original_diffusion_sources')
        for cls in factories: setattr(namespace, cls.__name__, cls)
        namespace.FrozenDict = FrozenDict
        bindings = tuple((namespace, cls.__name__, cls) for cls in factories) + ((namespace, 'FrozenDict', FrozenDict),)
        loaders = tuple(Loader.from_pretrained.__func__ for _ in factories)
        sdk = (bindings, factories, loaders, FrozenDict)
        shared.torch.from_numpy = lambda array: shared.torch.Tensor(array)
        shared.torch.Tensor.permute = lambda tensor, *axes: shared.torch.Tensor(tensor.value.transpose(axes))
        actual_sdk = diffusion._sdk
        with patch.object(diffusion, '_sdk', return_value=sdk):
            yield SimpleNamespace(shared=shared, calls=calls, factories=factories, sdk=sdk, namespace=namespace,
                diffusion=diffusion, Loader=Loader, FrozenDict=FrozenDict, behavior=behavior, actual_sdk=actual_sdk)


def payload(root):
    value = request(root)
    value.trainingTask, value.method = 'diffusion-lora', 'lora'
    Path(value.datasets[0].path).write_text(json.dumps({'image': 'image.png', 'caption': 'Synthetic caption'})+'\n', encoding='utf-8')
    return value


def journey(value, sdk, *, reference=None, skip_image=False, subfolder=None):
    bundle = source.observe_ordinary_training_source('diffusion-manifest-load', recipe.load_manifest_bundle, value)
    reference = reference or value.baseModel.localPath
    results = []
    for index, (kind, folder) in enumerate(zip(('tokenizer', 'text-encoder', 'vae', 'unet', 'scheduler'),
            ('tokenizer', 'text_encoder', 'vae', 'unet', 'scheduler'))):
        result = source.observe_ordinary_training_source('diffusion-'+kind+'-load',
            sdk.factories[index].from_pretrained, reference, subfolder=subfolder or folder)
        results.append(result)
    if not skip_image:
        batch = recipe._DiffusionLoraDataset(bundle.train_rows, results[0], 2, {})[0]
        assert batch['pixel_values'].value.shape == (3, 2, 2)
        assert batch['input_ids'].value.tolist() == [1, 2, 3, 4]
    return bundle, *results


class OriginalDiffusionSourceTests(unittest.TestCase):
    def setUp(self):
        parent = Path.cwd()/'.local-codex/t'; parent.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=parent); self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()

    def test_all_six_original_sources_and_closed_inputs_confirm_only_after_exit(self):
        value = payload(self.root)
        with fixture() as sdk:
            with source.ordinary_training_source_scope() as scope:
                result = journey(value, sdk)
                references = [weakref.ref(item) for item in result]
                self.assertFalse(scope.source_confirmed)
            self.assertTrue(scope.source_confirmed)
            self.assertEqual(len(sdk.calls), 5)
            self.assertEqual(scope._records, [])
            self.assertFalse(scope._vision.pending)
            del result; gc.collect()
            self.assertTrue(all(reference() is None for reference in references))

    def test_real_json_csv_and_parquet_inputs_keep_original_eager_rows(self):
        value = payload(self.root)
        for fmt in ('jsonl', 'json', 'csv', 'parquet'):
            target = self.root/('manifest.'+fmt)
            row = {'image': 'image.png', 'caption': 'Synthetic caption'}
            if fmt == 'parquet': parquet.write_table(arrow.Table.from_pylist([row]), target)
            else: target.write_text('image,caption\nimage.png,Synthetic caption\n' if fmt == 'csv' else
                json.dumps([row]) if fmt == 'json' else json.dumps(row)+'\n', encoding='utf-8')
            value.datasets[0].path, value.datasets[0].format = str(target), fmt
            with self.subTest(fmt=fmt), fixture() as sdk, source.ordinary_training_source_scope() as scope:
                journey(value, sdk)
            self.assertTrue(scope.source_confirmed)

    def test_remote_wrong_subfolder_or_missing_images_do_not_change_original_calls_or_qualify(self):
        value = payload(self.root)
        for options in ({'reference': 'synthetic/remote'}, {'subfolder': 'wrong'}, {'skip_image': True}):
            with self.subTest(options=options), fixture() as sdk, source.ordinary_training_source_scope() as scope:
                journey(value, sdk, **options)
            self.assertFalse(scope.source_confirmed); self.assertEqual(len(sdk.calls), 5)

    def test_changed_alias_reference_future_or_scheduler_method_is_unknown(self):
        value = payload(self.root)
        for mode in ('alias', 'reference', 'future', 'method', 'unknown-sdk'):
            with self.subTest(mode=mode), fixture() as sdk:
                sdk.behavior[mode] = True
                with patch.object(sdk.diffusion, '_sdk', side_effect=ValueError('Unknown profile')) if mode == 'unknown-sdk' else patch.object(sdk.diffusion, '_sdk', return_value=sdk.sdk):
                    with source.ordinary_training_source_scope() as scope:
                        result = journey(value, sdk)
                        if mode == 'alias': sdk.namespace.AutoencoderKL = object()
                self.assertFalse(scope.source_confirmed)

    def test_input_failure_changed_decoder_and_non_cpu_batches_remain_unknown(self):
        value = payload(self.root)
        for mode in ('non-cpu', 'cyclic', 'no-image'):
            with self.subTest(mode=mode), fixture() as sdk, source.ordinary_training_source_scope() as scope:
                journey(value, sdk, skip_image=mode == 'no-image')
                batch = {'pixels': sdk.shared.torch.Tensor([1])}
                if mode == 'non-cpu': batch['pixels'].device = sdk.shared.torch.device('cuda:0')
                if mode == 'cyclic': batch['cycle'] = batch
                inputs.observe_vision_batch(batch)
            self.assertFalse(scope.source_confirmed)

    def test_missing_image_and_held_original_input_never_qualify(self):
        value = payload(self.root)
        with fixture() as sdk:
            image = self.root/'image.png'
            original = image.read_bytes(); image.unlink()
            try:
                with self.assertRaises(ValueError):
                    with source.ordinary_training_source_scope() as scope: journey(value, sdk)
                self.assertFalse(scope.source_confirmed)
            finally: image.write_bytes(original)
            for relabel in (False, True):
                with source.ordinary_training_source_scope() as scope:
                    journey(value, sdk, skip_image=True)
                    held = recipe._open_training_image(image)
                    held.__enter__()
                    inputs.observe_vision_batch({'pixels': sdk.shared.torch.Tensor([1])})
                    if relabel: scope._profile = 'text'
                try:
                    self.assertFalse(scope.source_confirmed)
                    self.assertFalse(scope._vision.pending)
                finally: held.__exit__(None, None, None)
                self.assertFalse(scope.source_confirmed)

    def test_actual_sdk_resolver_keeps_canonical_factories_and_closed_versions(self):
        value = payload(self.root)
        with fixture() as sdk:
            tokenizer, text, vae, unet, scheduler = sdk.factories
            public = SimpleNamespace(AutoencoderKL=vae, UNet2DConditionModel=unet, DDPMScheduler=scheduler)
            modules = {
                'transformers': SimpleNamespace(CLIPTokenizer=tokenizer, CLIPTextModel=text),
                'diffusers': public,
                'transformers.models.clip.tokenization_clip': SimpleNamespace(CLIPTokenizer=tokenizer),
                'transformers.models.clip.modeling_clip': SimpleNamespace(CLIPTextModel=text),
                'diffusers.models.autoencoders.autoencoder_kl': SimpleNamespace(AutoencoderKL=vae),
                'diffusers.models.unets.unet_2d_condition': SimpleNamespace(UNet2DConditionModel=unet),
                'diffusers.schedulers.scheduling_ddpm': SimpleNamespace(DDPMScheduler=scheduler),
                'diffusers.configuration_utils': SimpleNamespace(FrozenDict=sdk.FrozenDict),
                'transformers.tokenization_utils_base': SimpleNamespace(PreTrainedTokenizerBase=sdk.Loader),
                'transformers.modeling_utils': SimpleNamespace(PreTrainedModel=sdk.Loader),
                'diffusers.models.modeling_utils': SimpleNamespace(ModelMixin=sdk.Loader),
                'diffusers.schedulers.scheduling_utils': SimpleNamespace(SchedulerMixin=sdk.Loader)}
            for mode in ('valid', 'alias', 'version'):
                with self.subTest(mode=mode), patch.object(sdk.diffusion, '_sdk', sdk.actual_sdk), \
                        patch.object(sdk.diffusion, 'import_module', side_effect=lambda name: modules[name]), \
                        patch.object(sdk.diffusion, 'version', side_effect=lambda name:
                            'unknown' if mode == 'version' else '4.51.3' if name == 'transformers' else '0.30.0'):
                    if mode == 'alias': public.AutoencoderKL = object()
                    else: public.AutoencoderKL = vae
                    with source.ordinary_training_source_scope() as scope: journey(value, sdk)
                    self.assertEqual(scope.source_confirmed, mode == 'valid')

    def test_duplicate_foreign_thread_and_partial_sources_cannot_supply_status_proof(self):
        value = payload(self.root)
        for mode in ('duplicate', 'thread', 'partial'):
            with self.subTest(mode=mode), fixture() as sdk, source.ordinary_training_source_scope() as scope:
                if mode == 'partial': source.observe_ordinary_training_source('diffusion-manifest-load', recipe.load_manifest_bundle, value)
                else:
                    journey(value, sdk)
                    if mode == 'duplicate': journey(value, sdk)
                    else:
                        worker = Thread(target=lambda: scope.call('diffusion-manifest-load', recipe.load_manifest_bundle, value))
                        worker.start(); worker.join(3); self.assertFalse(worker.is_alive())
            self.assertFalse(scope.source_confirmed)

    def test_inactive_diffusion_helpers_perform_no_source_sdk_probe(self):
        value = payload(self.root)
        with fixture() as sdk, patch.object(sdk.diffusion, '_sdk', side_effect=AssertionError('Unexpected source SDK')):
            result = journey(value, sdk)
        self.assertEqual(len(result), 6); self.assertEqual(len(sdk.calls), 5)

    def test_source_profile_and_original_order_cannot_be_relabelled(self):
        value = payload(self.root)
        for mode in ('text', 'unknown', 'rebuilt'):
            with self.subTest(mode=mode), fixture() as sdk, source.ordinary_training_source_scope() as scope:
                journey(value, sdk)
                if mode == 'rebuilt': scope._order = tuple(list(scope._order))
                else: scope._profile = mode
            self.assertFalse(scope.source_confirmed)

    def test_unknown_source_profile_cannot_borrow_complete_text_pipeline_facts(self):
        value = text_request(self.root)
        original = source.OrdinaryTrainingSourceScope.close
        def future_profile(scope, failed):
            original(scope, failed)
            self.assertTrue(scope.source_confirmed)
            # Simulate a future qualified source component, after its own close.
            # The parent must still require that component's original delegate.
            scope._profile = 'uncomposed-profile'
        with text_fixture(self.root), patch.object(source.OrdinaryTrainingSourceScope, 'close', future_profile):
            with pipeline.ordinary_training_resource_scope(training.train_model) as resources:
                result = training.train_model(value)
        self.assertEqual(result.status, 'succeeded', result.error)
        self.assertFalse(resources.confirmed)


if __name__ == '__main__': unittest.main()
