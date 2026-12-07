"""Original source-download settlement checks keep legacy and broad fallbacks."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from control_plane.contracts import ControlError

ROOT=Path(__file__).resolve().parents[3]
REQUIRED=['documentation','agent-support','architecture']
IDS={'download-settlement-unit','download-settlement-types','download-settlement-server-build'}
CONTROLLER='dev-tools.helpers.tests.test_control_plane_download_settlement'


def selected(paths=None,required=REQUIRED,root=ROOT):
    return {c['id']:c for c in catalog.plan(root,list(catalog.DOWNLOAD_SETTLEMENT_SCOPE if paths is None else paths),required,'a'*64)['selected']}


class DownloadSettlementRoutingTests(unittest.TestCase):
    def assert_normal_or_refused(self,root):
        try:checks=selected(root=root)
        except ControlError as error:
            self.assertIn(error.code,{'input.unreadable','verification.profile-schema'})
            return
        self.assertIn('dev-tools/helpers/run_control_plane_tests.py',checks['control-plane']['argv'])

    def test_exact_cohort_keeps_original_protocol_ordinary_download_types_and_server_build(self):
        checks=selected();self.assertEqual(set(checks),{*REQUIRED,*IDS,'control-plane'})
        self.assertEqual(checks['download-settlement-unit']['argv'],
            ['node','--import','tsx','--test','--test-reporter=tap','--test-concurrency=1','--',*catalog.DOWNLOAD_SETTLEMENT_TESTS])
        self.assertEqual(len(set(catalog.DOWNLOAD_SETTLEMENT_TESTS)),11)
        self.assertEqual(len(set(catalog.DOWNLOAD_SETTLEMENT_TYPES)),8)
        for name in catalog.DOWNLOAD_SETTLEMENT_TESTS:self.assertTrue((ROOT/name).is_file())
        argv=checks['download-settlement-types']['argv'];self.assertIn('--strict',argv)
        for name in catalog.DOWNLOAD_SETTLEMENT_TYPES:self.assertIn(name,argv)
        self.assertEqual(checks['download-settlement-server-build']['argv'],
            ['node','node_modules/typescript/bin/tsc','-p','apps/server/tsconfig.json'])
        for name in [CONTROLLER,'dev-tools.helpers.tests.test_control_plane_headless_model_source_application',
                     'dev-tools.helpers.tests.test_control_plane_headless_model_manifest',
                     'dev-tools.helpers.tests.test_control_plane_model_source_inspection']:
            self.assertIn(name,checks['control-plane']['argv'])

    def test_partial_mixed_and_explicit_broad_requests_keep_normal_controller(self):
        scope=list(catalog.DOWNLOAD_SETTLEMENT_SCOPE)
        for paths,required in [(scope[:-1],REQUIRED),(scope+['modules/hosts/server/composition/composeServerHost.ts'],REQUIRED),
                               (scope,REQUIRED+['control-plane']),(scope,REQUIRED+['focused-tests']),(scope,REQUIRED+['evaluation'])]:
            self.assertIn('dev-tools/helpers/run_control_plane_tests.py',selected(paths,required)['control-plane']['argv'])

    def test_shared_source_alone_never_borrows_this_cohort(self):
        for name in catalog.DOWNLOAD_SETTLEMENT_SCOPE[:7]:
            self.assertNotIn('download-settlement-unit',selected([name]))

    def test_missing_or_nonregular_support_cannot_narrow_controller(self):
        parent=ROOT/'.local-codex/t';parent.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root=Path(directory);self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.DOWNLOAD_SETTLEMENT_REQUIRED:
                p=root/name;p.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,p)
            self.assertIn(CONTROLLER,selected(root=root)['control-plane']['argv'])
            for offset in (*range(0,len(catalog.DOWNLOAD_SETTLEMENT_REQUIRED),6),len(catalog.DOWNLOAD_SETTLEMENT_REQUIRED)-1):
                p=root/catalog.DOWNLOAD_SETTLEMENT_REQUIRED[offset];data=p.read_bytes();p.unlink()
                try:self.assert_normal_or_refused(root)
                finally:p.write_bytes(data)
            p=root/catalog.DOWNLOAD_SETTLEMENT_REQUIRED[-1];data=p.read_bytes();p.unlink();p.mkdir()
            try:
                self.assert_normal_or_refused(root)
            finally:p.rmdir();p.write_bytes(data)


if __name__=='__main__':unittest.main()
