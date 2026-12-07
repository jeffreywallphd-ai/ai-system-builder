"""Original conversation app integration checks preserve full focused and legacy coverage."""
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
IDS={'conversation-integration-worker-unit','conversation-integration-node-regression','conversation-integration-types','conversation-integration-server-build','conversation-integration-desktop-types'}
CONTROLLER='dev-tools.helpers.tests.test_control_plane_original_conversation_integration'


def selected(paths=None,required=REQUIRED,root=ROOT):
    return {c['id']:c for c in catalog.plan(root,list(catalog.CONVERSATION_INTEGRATION_SCOPE if paths is None else paths),required,'a'*64)['selected']}


class OriginalConversationIntegrationRoutingTests(unittest.TestCase):
    def assert_normal_or_refused(self,root):
        try:checks=selected(root=root)
        except ControlError:return  # Refusal cannot grant a narrowed pass.
        self.assertIn('dev-tools/helpers/run_control_plane_tests.py',checks['control-plane']['argv'])

    def test_exact_cohort_keeps_all_native_classes_and_whole_source_client_files(self):
        checks=selected();self.assertEqual(set(checks),{*REQUIRED,*IDS,'control-plane'})
        self.assertEqual(checks['conversation-integration-worker-unit']['argv'],[sys.executable,'-B','-m','unittest','-v',*catalog.CONVERSATION_INTEGRATION_WORKERS])
        self.assertEqual(len(set(catalog.CONVERSATION_INTEGRATION_WORKERS)),1)
        self.assertEqual(len(set(catalog.CONVERSATION_INTEGRATION_NODE_TESTS)),12)
        self.assertEqual(checks['conversation-integration-node-regression']['argv'],
            ['node','--import','tsx','--test','--test-reporter=tap','--test-concurrency=1','--',*catalog.CONVERSATION_INTEGRATION_NODE_TESTS])
        for name in (*catalog.CONVERSATION_INTEGRATION_WORKER_PATHS,*catalog.CONVERSATION_INTEGRATION_NODE_TESTS):self.assertTrue((ROOT/name).is_file())
        self.assertIn('apps/server/tsconfig.json',checks['conversation-integration-server-build']['argv'])
        self.assertTrue(all(p in checks['conversation-integration-types']['argv'] for p in catalog.CONVERSATION_INTEGRATION_TYPES))
        self.assertEqual(len(catalog.CONVERSATION_INTEGRATION_TYPES),11)
        self.assertIn('apps/desktop/tsconfig.desktop.json',checks['conversation-integration-desktop-types']['argv'])
        for name in [CONTROLLER,'dev-tools.helpers.tests.test_control_plane_headless_model_manifest',
                     'dev-tools.helpers.tests.test_control_plane_headless_model_source_application',
                     'dev-tools.helpers.tests.test_control_plane_download_settlement','dev-tools.helpers.tests.test_control_plane_focused']:
            self.assertIn(name,checks['control-plane']['argv'])

    def test_partial_mixed_and_explicit_broad_requests_keep_normal_controller(self):
        scope=list(catalog.CONVERSATION_INTEGRATION_SCOPE)
        for paths,required in [(scope[:-1],REQUIRED),(scope+['modules/adapters/runtime/python/worker/tasks/model_source_transport.py'],REQUIRED),
                               (scope,REQUIRED+['control-plane']),(scope,REQUIRED+['focused-tests']),(scope,REQUIRED+['evaluation'])]:
            self.assertIn('dev-tools/helpers/run_control_plane_tests.py',selected(paths,required)['control-plane']['argv'])

    def test_native_source_alone_never_borrows_this_cohort(self):
        for name in catalog.CONVERSATION_INTEGRATION_SCOPE[:8]:
            self.assertNotIn('conversation-integration-worker-unit',selected([name]))

    def test_missing_or_nonregular_support_cannot_narrow_controller(self):
        parent=ROOT/'.local-codex/t';parent.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root=Path(directory);self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.CONVERSATION_INTEGRATION_REQUIRED:
                p=root/name;p.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,p)
            self.assertIn(CONTROLLER,selected(root=root)['control-plane']['argv'])
            for offset in (*range(0,len(catalog.CONVERSATION_INTEGRATION_REQUIRED),5),len(catalog.CONVERSATION_INTEGRATION_REQUIRED)-1):
                p=root/catalog.CONVERSATION_INTEGRATION_REQUIRED[offset];data=p.read_bytes();p.unlink()
                try:self.assert_normal_or_refused(root)
                finally:p.write_bytes(data)
            p=root/catalog.CONVERSATION_INTEGRATION_REQUIRED[-1];data=p.read_bytes();p.unlink();p.mkdir()
            try:self.assert_normal_or_refused(root)
            finally:p.rmdir();p.write_bytes(data)


if __name__=='__main__':unittest.main()
