"""Focused original Dataset client cohort preserves conservative fallback."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
ROOT=Path(__file__).resolve().parents[3]
GATES=['documentation','agent-support','architecture']
CONTROLLER='dev-tools.helpers.tests.test_control_plane_original_dataset_client'

def selected(paths=None,required=GATES,root=ROOT):
    paths=list(catalog.ORIGINAL_DATASET_CLIENT_SCOPE if paths is None else paths)
    return {row['id']:row for row in catalog.plan(root,paths,required,'a'*64)['selected']}

class OriginalDatasetClientRoutingTests(unittest.TestCase):
    def test_exact_scope_and_complete_related_modules(self):
        checks=selected()
        self.assertEqual(set(checks),{*GATES,'control-plane','original-dataset-client-node','original-dataset-client-types'})
        self.assertEqual(len(catalog.ORIGINAL_DATASET_CLIENT_SCOPE),13)
        self.assertEqual(len(catalog.ORIGINAL_DATASET_CLIENT_TESTS),13)
        self.assertIn(CONTROLLER,checks['control-plane']['argv'])
        self.assertEqual(checks['original-dataset-client-node']['argv'][-13:],list(catalog.ORIGINAL_DATASET_CLIENT_TESTS))

    def test_partial_mixed_or_explicit_broad_requests_keep_standard_controller(self):
        scope=list(catalog.ORIGINAL_DATASET_CLIENT_SCOPE)
        for paths,gates in [(scope[:-1],GATES),(scope+['apps/server/src/server.ts'],GATES),(scope,GATES+['control-plane']),(scope,GATES+['focused-tests'])]:
            self.assertIn('dev-tools/helpers/run_control_plane_tests.py',selected(paths,gates)['control-plane']['argv'])

    def test_missing_and_nonregular_support_deny_narrowing(self):
        parent=ROOT/'.local-codex/t'
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root=Path(directory);self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.ORIGINAL_DATASET_CLIENT_REQUIRED:
                path=root/name;path.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,path)
            self.assertIn(CONTROLLER,selected(root=root)['control-plane']['argv'])
            required=catalog.ORIGINAL_DATASET_CLIENT_REQUIRED
            for name in dict.fromkeys((*catalog.ORIGINAL_DATASET_CLIENT_SCOPE,*required[::16],required[-1])):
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
