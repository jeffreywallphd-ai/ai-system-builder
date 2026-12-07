"""Application validation selection preserves original and persistence coverage."""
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
IDS = {'desktop-validation-worker-unit', 'desktop-validation-node-regression', 'desktop-validation-types',
       'desktop-validation-server-build', 'desktop-validation-desktop-types'}
CONTROLLER = 'dev-tools.helpers.tests.test_control_plane_desktop_original_validation'


def selected(paths=None, required=REQUIRED, root=ROOT):
    return {c['id']: c for c in catalog.plan(root, list(catalog.DESKTOP_VALIDATION_SCOPE if paths is None else paths), required, 'a' * 64)['selected']}


class DesktopOriginalValidationTests(unittest.TestCase):
    def test_exact_scope_preserves_whole_original_model_and_persistence_coverage(self):
        checks = selected()
        self.assertEqual(set(checks), {*REQUIRED, *IDS, 'control-plane'})
        self.assertEqual(len(catalog.DESKTOP_VALIDATION_SCOPE), 16)
        self.assertEqual(checks['desktop-validation-worker-unit']['argv'],
                         [sys.executable, '-B', '-m', 'unittest', '-v', *catalog.VALIDATION_APPLICATION_WORKERS])
        nodes = checks['desktop-validation-node-regression']['argv']
        self.assertEqual(nodes[:7], ['node', '--import', 'tsx', '--test', '--test-reporter=tap', '--test-concurrency=1', '--'])
        self.assertTrue(set(catalog.VALIDATION_APPLICATION_NODE_TESTS) <= set(nodes))
        for name in [catalog.DESKTOP_VALIDATION_SCOPE[9], catalog.DESKTOP_VALIDATION_SCOPE[1], catalog.DESKTOP_VALIDATION_SCOPE[4]]:
            self.assertIn(name, nodes)
            self.assertTrue((ROOT / name).is_file())
        types = checks['desktop-validation-types']['argv']
        self.assertTrue(set(catalog.VALIDATION_APPLICATION_TYPES) <= set(types))
        self.assertTrue(set(catalog.DESKTOP_VALIDATION_SCOPE[6:10]) <= set(types))
        self.assertIn('apps/server/tsconfig.json', checks['desktop-validation-server-build']['argv'])
        self.assertIn('apps/desktop/tsconfig.desktop.json', checks['desktop-validation-desktop-types']['argv'])
        self.assertTrue(set(selected(catalog.VALIDATION_APPLICATION_SCOPE)['control-plane']['argv'][4:]) <= set(checks['control-plane']['argv']))
        self.assertIn(CONTROLLER, checks['control-plane']['argv'])

    def test_partial_mixed_and_explicit_broad_scopes_keep_normal_controller(self):
        scope = list(catalog.DESKTOP_VALIDATION_SCOPE)
        for paths, required in [(scope[:-1], REQUIRED), (scope + ['modules/adapters/runtime/python/worker/app.py'], REQUIRED),
                                (scope, REQUIRED + ['control-plane']), (scope, REQUIRED + ['focused-tests']), (scope, REQUIRED + ['evaluation'])]:
            self.assertIn('dev-tools/helpers/run_control_plane_tests.py', selected(paths, required)['control-plane']['argv'])
        for offset, name in enumerate(scope):
            checks = selected([name])
            if offset != 14:
                self.assertNotIn('desktop-validation-worker-unit', checks)
            elif 'control-plane' in checks:
                self.assertIn('dev-tools/helpers/run_control_plane_tests.py', checks['control-plane']['argv'])

    def test_missing_or_nonregular_support_never_grants_narrowed_coverage(self):
        parent = ROOT / '.local-codex/t'; parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory); self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.DESKTOP_VALIDATION_REQUIRED:
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(ROOT / name, target)
            self.assertIn(CONTROLLER, selected(root=root)['control-plane']['argv'])
            offsets = set(range(0, len(catalog.DESKTOP_VALIDATION_REQUIRED), 7)) | {1, 2, 6, 9, 14, 15, len(catalog.DESKTOP_VALIDATION_REQUIRED) - 1}
            for offset in sorted(offsets):
                path = root / catalog.DESKTOP_VALIDATION_REQUIRED[offset]; data = path.read_bytes(); path.unlink()
                try:
                    try: checks = selected(root=root)
                    except (ControlError, OSError): continue
                    self.assertIn('dev-tools/helpers/run_control_plane_tests.py', checks['control-plane']['argv'])
                finally: path.write_bytes(data)
            path = root / catalog.DESKTOP_VALIDATION_SCOPE[8]; data = path.read_bytes(); path.unlink(); path.mkdir()
            try:
                try: checks = selected(root=root)
                except (ControlError, OSError): return
                self.assertIn('dev-tools/helpers/run_control_plane_tests.py', checks['control-plane']['argv'])
            finally: path.rmdir(); path.write_bytes(data)


if __name__ == '__main__': unittest.main()
