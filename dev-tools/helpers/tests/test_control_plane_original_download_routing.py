"""Original ordinary-download routing cannot narrow unrelated or incomplete coverage."""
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
IDS = {'download-routing-worker-unit', 'download-routing-node-regression',
       'download-routing-types', 'download-routing-server-build', 'download-routing-desktop-types'}
CONTROLLER = 'dev-tools.helpers.tests.test_control_plane_original_download_routing'


def selected(paths=None, required=REQUIRED, root=ROOT):
    return {c['id']: c for c in catalog.plan(root, list(catalog.DOWNLOAD_ROUTING_SCOPE if paths is None else paths), required, 'a' * 64)['selected']}


class OriginalDownloadRoutingTests(unittest.TestCase):
    def test_exact_scope_preserves_native_and_whole_previous_regressions(self):
        checks = selected()
        self.assertEqual(set(checks), {*REQUIRED, *IDS, 'control-plane'})
        self.assertEqual(checks['download-routing-worker-unit']['argv'],
                         [sys.executable, '-B', '-m', 'unittest', '-v', *catalog.DOWNLOAD_ROUTING_WORKERS, *catalog.ORIGINAL_MODEL_DOWNLOAD_PROGRESS_CHECKS])
        nodes = checks['download-routing-node-regression']['argv']
        self.assertEqual(nodes[:8], ['node', '--import', 'tsx', '--test', '--test-reporter=tap', '--test-concurrency=1', '--', catalog.DOWNLOAD_CLIENT_NODE_TESTS[0]])
        self.assertTrue(set(catalog.DOWNLOAD_CLIENT_NODE_TESTS) <= set(nodes))
        for name in [catalog.DOWNLOAD_ROUTING_SCOPE[3], catalog.DOWNLOAD_ROUTING_SCOPE[5],
                     'modules/adapters/runtime/python/tests/model-download-manifest.unit.test.ts']:
            self.assertIn(name, nodes)
            self.assertTrue((ROOT / name).is_file())
        self.assertTrue(set(catalog.DOWNLOAD_CLIENT_TYPES) <= set(checks['download-routing-types']['argv']))
        self.assertIn(catalog.DOWNLOAD_ROUTING_SCOPE[6], checks['download-routing-types']['argv'])
        self.assertIn('apps/server/tsconfig.json', checks['download-routing-server-build']['argv'])
        self.assertIn('apps/desktop/tsconfig.desktop.json', checks['download-routing-desktop-types']['argv'])
        prior = selected(catalog.DOWNLOAD_CLIENT_SCOPE)['control-plane']['argv'][4:]
        self.assertTrue(set(prior) <= set(checks['control-plane']['argv']))
        self.assertTrue(set(catalog.VALIDATION_ROUTING_CONTROLLERS) <= set(checks['control-plane']['argv']))
        self.assertIn(CONTROLLER, checks['control-plane']['argv'])

    def test_partial_mixed_and_explicit_broad_requests_keep_normal_controller(self):
        scope = list(catalog.DOWNLOAD_ROUTING_SCOPE)
        for paths, required in [(scope[:-1], REQUIRED), (scope + ['modules/adapters/runtime/python/worker/app.py'], REQUIRED),
                                (scope, REQUIRED + ['control-plane']), (scope, REQUIRED + ['focused-tests']),
                                (scope, REQUIRED + ['evaluation'])]:
            self.assertIn('dev-tools/helpers/run_control_plane_tests.py', selected(paths, required)['control-plane']['argv'])
        for name in (value for value in scope if value != catalog.DOWNLOAD_ROUTING_SCOPE[13]):
            self.assertNotIn('download-routing-worker-unit', selected([name]))
        self.assertIn('dev-tools/helpers/run_control_plane_tests.py', selected([catalog.DOWNLOAD_ROUTING_SCOPE[13]])['control-plane']['argv'])

    def test_missing_and_nonregular_required_support_never_grant_focused_controller(self):
        parent = ROOT / '.local-codex/t'
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.DOWNLOAD_ROUTING_REQUIRED:
                target = root / name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, target)
            self.assertIn(CONTROLLER, selected(root=root)['control-plane']['argv'])
            offsets = set(range(0, len(catalog.DOWNLOAD_ROUTING_REQUIRED), 7)) | {3, 5, 6, 7, 8, 14, len(catalog.DOWNLOAD_ROUTING_REQUIRED) - 1}
            for offset in sorted(offsets):
                path = root / catalog.DOWNLOAD_ROUTING_REQUIRED[offset]
                data = path.read_bytes()
                path.unlink()
                try:
                    try:
                        checks = selected(root=root)
                    except (ControlError, OSError):
                        continue
                    self.assertIn('dev-tools/helpers/run_control_plane_tests.py', checks['control-plane']['argv'])
                finally:
                    path.write_bytes(data)
            path = root / catalog.DOWNLOAD_ROUTING_SCOPE[6]
            data = path.read_bytes()
            path.unlink()
            path.mkdir()
            try:
                try:
                    checks = selected(root=root)
                except (ControlError, OSError):
                    return
                self.assertIn('dev-tools/helpers/run_control_plane_tests.py', checks['control-plane']['argv'])
            finally:
                path.rmdir()
                path.write_bytes(data)


if __name__ == '__main__':
    unittest.main()
