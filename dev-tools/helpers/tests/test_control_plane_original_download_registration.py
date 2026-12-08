"""Exact original Model metadata checks never narrow unrelated work."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from control_plane.contracts import ControlError

ROOT = Path(__file__).resolve().parents[3]
REQUIRED = ['documentation', 'agent-support', 'architecture']
IDS = {'download-registration-unit', 'download-registration-types', 'download-registration-server-build', 'download-registration-desktop-types'}
CONTROLLER = 'dev-tools.helpers.tests.test_control_plane_original_download_registration'


def selected(paths=None, required=REQUIRED, root=ROOT):
    return {value['id']: value for value in catalog.plan(root, list(catalog.DOWNLOAD_REGISTRATION_SCOPE if paths is None else paths), required, 'a' * 64)['selected']}


class OriginalDownloadRegistrationRoutingTests(unittest.TestCase):
    def test_exact_cohort_keeps_whole_legacy_validation_and_transaction_files(self):
        checks = selected()
        self.assertEqual(set(checks), {*REQUIRED, *IDS, 'control-plane'})
        self.assertEqual(checks['download-registration-unit']['argv'],
                         ['node', '--import', 'tsx', '--test', '--test-reporter=tap', '--test-concurrency=1', '--', *catalog.DOWNLOAD_REGISTRATION_NODE_TESTS])
        self.assertEqual(len(catalog.DOWNLOAD_REGISTRATION_NODE_TESTS), 12)
        for name in catalog.DOWNLOAD_REGISTRATION_NODE_TESTS:
            self.assertTrue((ROOT / name).is_file())
        self.assertTrue(set(catalog.DOWNLOAD_REGISTRATION_TYPES) <= set(checks['download-registration-types']['argv']))
        self.assertIn('apps/server/tsconfig.json', checks['download-registration-server-build']['argv'])
        self.assertIn('apps/desktop/tsconfig.desktop.json', checks['download-registration-desktop-types']['argv'])
        self.assertTrue(set(catalog.DESKTOP_VALIDATION_CONTROLLERS) <= set(checks['control-plane']['argv']))
        self.assertTrue(set(catalog.DOWNLOAD_ROUTING_CONTROLLERS) <= set(checks['control-plane']['argv']))
        self.assertIn(CONTROLLER, checks['control-plane']['argv'])

    def test_partial_mixed_and_explicit_broad_work_keeps_the_normal_controller(self):
        scope = list(catalog.DOWNLOAD_REGISTRATION_SCOPE)
        for paths, required in [(scope[:-1], REQUIRED), (scope + ['modules/adapters/runtime/python/worker/app.py'], REQUIRED),
                                (scope, REQUIRED + ['control-plane']), (scope, REQUIRED + ['focused-tests']), (scope, REQUIRED + ['evaluation'])]:
            self.assertIn('dev-tools/helpers/run_control_plane_tests.py', selected(paths, required)['control-plane']['argv'])
        for name in scope:
            checks = selected([name])
            if name == scope[9]:
                self.assertIn('download-registration-unit', checks)
                self.assertIn('dev-tools/helpers/run_control_plane_tests.py', checks['control-plane']['argv'])
            else:
                self.assertNotIn('download-registration-unit', checks)

    def test_missing_and_nonregular_support_cannot_grant_a_narrowed_controller(self):
        parent = ROOT / '.local-codex/t'
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.DOWNLOAD_REGISTRATION_REQUIRED:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, path)
            self.assertIn(CONTROLLER, selected(root=root)['control-plane']['argv'])
            offsets = set(range(0, len(catalog.DOWNLOAD_REGISTRATION_REQUIRED), 7)) | {0, 1, 2, 3, 4, 9, len(catalog.DOWNLOAD_REGISTRATION_REQUIRED) - 1}
            for offset in offsets:
                path = root / catalog.DOWNLOAD_REGISTRATION_REQUIRED[offset]
                saved = path.read_bytes()
                path.unlink()
                try:
                    self.assert_normal_or_refused(root)
                finally:
                    path.write_bytes(saved)
            path = root / catalog.DOWNLOAD_REGISTRATION_REQUIRED[-1]
            saved = path.read_bytes()
            path.unlink()
            path.mkdir()
            try:
                self.assert_normal_or_refused(root)
            finally:
                path.rmdir()
                path.write_bytes(saved)

    def assert_normal_or_refused(self, root):
        try:
            checks = selected(root=root)
        except (ControlError, OSError):
            return
        self.assertIn('dev-tools/helpers/run_control_plane_tests.py', checks['control-plane']['argv'])


if __name__ == '__main__':
    unittest.main()
