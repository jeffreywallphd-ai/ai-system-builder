"""Exact normal image ownership checks include registry lineage and host wiring."""
from pathlib import Path
import shutil,sys,tempfile,unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
ROOT=Path(__file__).resolve().parents[3]
GATES=['documentation','agent-support','architecture']
CONTROLLER='test_control_plane_normal_image_generation.'
CHECKS={'normal-image-generation-node','normal-image-generation-types','normal-image-generation-server-build','normal-image-generation-desktop-types'}
def selected(paths=None,required=GATES,root=ROOT):
    return {row['id']:row for row in catalog.plan(root,list(catalog.NORMAL_IMAGE_GENERATION_SCOPE if paths is None else paths),required,'a'*64)['selected']}
class NormalImageGenerationRoutingTests(unittest.TestCase):
    def test_exact_scope_covers_original_family_hosts_and_support_registry(self):
        checks=selected();self.assertEqual(set(checks),{*GATES,'control-plane',*CHECKS})
        self.assertEqual(len(catalog.NORMAL_IMAGE_GENERATION_SCOPE),23)
        self.assertIn(CONTROLLER,checks['control-plane']['argv'])
        self.assertIn('test_control_plane_support_registry.',checks['control-plane']['argv'])
        self.assertIn('modules/adapters/runtime/comfyui/tests/original-image-task.unit.test.ts',checks['normal-image-generation-node']['argv'])
        self.assertIn('apps/server/tsconfig.json',checks['normal-image-generation-server-build']['argv'])
        self.assertIn('apps/desktop/tsconfig.desktop.json',checks['normal-image-generation-desktop-types']['argv'])
    def test_partial_mixed_or_explicit_broad_requests_keep_standard_controller(self):
        scope=list(catalog.NORMAL_IMAGE_GENERATION_SCOPE)
        for paths,gates in [(scope[:-1],GATES),(scope+['apps/server/src/server.ts'],GATES),(scope,GATES+['control-plane']),(scope,GATES+['focused-tests'])]:
            self.assertIn('dev-tools/helpers/run_control_plane_tests.py',selected(paths,gates)['control-plane']['argv'])
    def test_missing_or_nonregular_support_refuses_narrowing(self):
        parent=ROOT/'.local-codex/t'
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root=Path(directory);self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.NORMAL_IMAGE_GENERATION_REQUIRED:
                path=root/name;path.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,path)
            self.assertIn(CONTROLLER,selected(root=root)['control-plane']['argv'])
            required=catalog.NORMAL_IMAGE_GENERATION_REQUIRED
            for name in dict.fromkeys((*catalog.NORMAL_IMAGE_GENERATION_SCOPE,*required[::16],required[-1])):
                path=root/name;original=path.read_bytes();path.unlink()
                try:self.assertIn('dev-tools/helpers/run_control_plane_tests.py',selected(root=root)['control-plane']['argv'])
                finally:path.write_bytes(original)
            path=root/required[-1];original=path.read_bytes();path.unlink();path.mkdir()
            try:
                try:checks=selected(root=root)
                except OSError:checks=None
                if checks is not None:self.assertIn('dev-tools/helpers/run_control_plane_tests.py',checks['control-plane']['argv'])
            finally:path.rmdir();path.write_bytes(original)
if __name__=='__main__':unittest.main()
