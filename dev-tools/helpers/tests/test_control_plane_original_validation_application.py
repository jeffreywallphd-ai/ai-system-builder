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
IDS = {'validation-application-worker-unit', 'validation-application-node-regression', 'validation-application-types',
       'validation-application-server-build', 'validation-application-desktop-types'}
CONTROLLER = 'dev-tools.helpers.tests.test_control_plane_original_validation_application'


def selected(paths=None, required=REQUIRED, root=ROOT):
    return {c['id']: c for c in catalog.plan(root, list(catalog.VALIDATION_APPLICATION_SCOPE if paths is None else paths), required, 'a' * 64)['selected']}


class OriginalValidationApplicationTests(unittest.TestCase):
    def test_exact_scope_preserves_whole_original_model_and_persistence_coverage(self):
        checks = selected()
        self.assertEqual(set(checks), {*REQUIRED, *IDS, 'control-plane'})
        self.assertEqual(len(catalog.VALIDATION_APPLICATION_SCOPE), 17)
        self.assertEqual(checks['validation-application-worker-unit']['argv'],
                         [sys.executable, '-B', '-m', 'unittest', '-v', *catalog.VALIDATION_ROUTING_WORKERS])
        nodes = checks['validation-application-node-regression']['argv']
        self.assertEqual(nodes[:7], ['node', '--import', 'tsx', '--test', '--test-reporter=tap', '--test-concurrency=1', '--'])
        self.assertTrue(set(catalog.VALIDATION_ROUTING_NODE_TESTS) <= set(nodes))
        for name in [catalog.VALIDATION_APPLICATION_SCOPE[2], catalog.VALIDATION_APPLICATION_SCOPE[3], catalog.VALIDATION_APPLICATION_SCOPE[6],
                     catalog.VALIDATION_APPLICATION_SCOPE[15], 'modules/adapters/persistence/model/tests/local-model-registry.adapter.unit.test.ts',
                     'modules/adapters/persistence/model/tests/model-registry-pagination.unit.test.ts',
                     'modules/adapters/persistence/shared/tests/organization-context-structured-document-store.unit.test.ts',
                     'modules/adapters/persistence/shared/tests/in-memory-organization-isolation.unit.test.ts']:
            self.assertIn(name, nodes)
            self.assertTrue((ROOT / name).is_file())
        types = checks['validation-application-types']['argv']
        self.assertTrue(set(catalog.VALIDATION_ROUTING_TYPES) <= set(types))
        self.assertTrue(set(catalog.VALIDATION_APPLICATION_SCOPE[:7] + catalog.VALIDATION_APPLICATION_SCOPE[14:16]) <= set(types))
        self.assertIn('apps/server/tsconfig.json', checks['validation-application-server-build']['argv'])
        self.assertIn('apps/desktop/tsconfig.desktop.json', checks['validation-application-desktop-types']['argv'])
        self.assertTrue(set(selected(catalog.VALIDATION_ROUTING_SCOPE)['control-plane']['argv'][4:]) <= set(checks['control-plane']['argv']))
        self.assertIn(CONTROLLER, checks['control-plane']['argv'])

    def test_partial_mixed_and_explicit_broad_scopes_keep_normal_controller(self):
        scope = list(catalog.VALIDATION_APPLICATION_SCOPE)
        for paths, required in [(scope[:-1], REQUIRED), (scope + ['modules/adapters/runtime/python/worker/app.py'], REQUIRED),
                                (scope, REQUIRED + ['control-plane']), (scope, REQUIRED + ['focused-tests']), (scope, REQUIRED + ['evaluation'])]:
            self.assertIn('dev-tools/helpers/run_control_plane_tests.py', selected(paths, required)['control-plane']['argv'])
        for offset, name in enumerate(scope):
            checks = selected([name])
            if offset != 12:
                self.assertNotIn('validation-application-worker-unit', checks)
            elif 'control-plane' in checks:
                self.assertIn('dev-tools/helpers/run_control_plane_tests.py', checks['control-plane']['argv'])

    def test_missing_or_nonregular_support_never_grants_narrowed_coverage(self):
        parent = ROOT / '.local-codex/t'; parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory); self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.VALIDATION_APPLICATION_REQUIRED:
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(ROOT / name, target)
            self.assertIn(CONTROLLER, selected(root=root)['control-plane']['argv'])
            offsets = set(range(0, len(catalog.VALIDATION_APPLICATION_REQUIRED), 7)) | {1, 2, 6, 12, 14, 15, 16, len(catalog.VALIDATION_APPLICATION_REQUIRED) - 1}
            for offset in sorted(offsets):
                path = root / catalog.VALIDATION_APPLICATION_REQUIRED[offset]; data = path.read_bytes(); path.unlink()
                try:
                    try: checks = selected(root=root)
                    except (ControlError, OSError): continue
                    self.assertIn('dev-tools/helpers/run_control_plane_tests.py', checks['control-plane']['argv'])
                finally: path.write_bytes(data)
            path = root / catalog.VALIDATION_APPLICATION_SCOPE[14]; data = path.read_bytes(); path.unlink(); path.mkdir()
            try:
                try: checks = selected(root=root)
                except (ControlError, OSError): return
                self.assertIn('dev-tools/helpers/run_control_plane_tests.py', checks['control-plane']['argv'])
            finally: path.rmdir(); path.write_bytes(data)


if __name__ == '__main__': unittest.main()
