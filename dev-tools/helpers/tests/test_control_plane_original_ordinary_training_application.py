"""Exact client cohort retains original worker, transport and host regressions."""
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
IDS = {'ordinary-training-application-' + suffix for suffix in
       ('worker-unit', 'node-regression', 'types', 'server-build', 'desktop-types')}
CONTROLLER = 'dev-tools.helpers.tests.test_control_plane_original_ordinary_training_application'


def selected(paths=None, required=REQUIRED, root=ROOT):
    return {c['id']: c for c in catalog.plan(root, list(catalog.ORDINARY_TRAINING_APPLICATION_SCOPE
        if paths is None else paths), required, 'a' * 64)['selected']}


class OrdinaryTrainingApplicationRoutingTests(unittest.TestCase):
    def assert_normal_or_refused(self, root):
        try:
            checks = selected(root=root)
        except (ControlError, OSError):
            return
        self.assertIn('dev-tools/helpers/run_control_plane_tests.py', checks['control-plane']['argv'])

    def test_exact_cohort_preserves_whole_original_worker_and_transport_files(self):
        checks = selected()
        self.assertEqual(set(checks), {*REQUIRED, *IDS, 'control-plane'})
        self.assertEqual(checks['ordinary-training-application-worker-unit']['argv'],
            [sys.executable, '-B', '-m', 'unittest', '-v', *catalog.ORDINARY_TRAINING_PIPELINE_WORKERS])
        self.assertEqual(checks['ordinary-training-application-node-regression']['argv'],
            ['node', '--import', 'tsx', '--test', '--test-reporter=tap', '--test-concurrency=1', '--',
             *catalog.ORDINARY_TRAINING_APPLICATION_NODE_TESTS])
        self.assertTrue(set(catalog.ORDINARY_TRAINING_ROUTING_NODE_TESTS) <= set(catalog.ORDINARY_TRAINING_APPLICATION_NODE_TESTS))
        self.assertTrue(set(catalog.ORDINARY_TRAINING_ROUTING_TYPES) <= set(catalog.ORDINARY_TRAINING_APPLICATION_TYPES))
        for path in catalog.ORDINARY_TRAINING_APPLICATION_TYPES:
            self.assertIn(path, checks['ordinary-training-application-types']['argv'])
        self.assertIn('apps/server/tsconfig.json', checks['ordinary-training-application-server-build']['argv'])
        self.assertIn('apps/desktop/tsconfig.desktop.json', checks['ordinary-training-application-desktop-types']['argv'])
        for name in catalog.ORDINARY_TRAINING_APPLICATION_CONTROLLERS:
            self.assertIn(name, checks['control-plane']['argv'])
        self.assertIn(CONTROLLER, checks['control-plane']['argv'])
        self.assertTrue(all((ROOT / path).is_file() for path in catalog.ORDINARY_TRAINING_APPLICATION_REQUIRED))

    def test_partial_mixed_and_explicit_requests_keep_normal_controller(self):
        scope = list(catalog.ORDINARY_TRAINING_APPLICATION_SCOPE)
        foreign = 'modules/adapters/runtime/python/worker/tasks/model_source_transport.py'
        self.assertNotIn(foreign, scope)
        for paths, required in [(scope[:-1], REQUIRED), (scope + [foreign], REQUIRED),
                (scope, REQUIRED + ['control-plane']), (scope, REQUIRED + ['focused-tests']),
                (scope, REQUIRED + ['evaluation'])]:
            self.assertIn('dev-tools/helpers/run_control_plane_tests.py', selected(paths, required)['control-plane']['argv'])

    def test_source_alone_never_selects_the_exact_cohort(self):
        for at, path in enumerate(catalog.ORDINARY_TRAINING_APPLICATION_SCOPE):
            checks = selected([path])
            if at != 8:
                self.assertNotIn('ordinary-training-application-worker-unit', checks)
            else:
                self.assertIn('ordinary-training-application-worker-unit', checks)
            if 'control-plane' in checks:
                self.assertIn('dev-tools/helpers/run_control_plane_tests.py', checks['control-plane']['argv'])

    def test_missing_or_nonregular_support_cannot_select_a_narrowed_pass(self):
        parent = ROOT / '.local-codex/t'
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            required = catalog.ORDINARY_TRAINING_APPLICATION_REQUIRED
            for name in required:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, path)
            self.assertIn(CONTROLLER, selected(root=root)['control-plane']['argv'])
            for offset in (*range(0, len(required), 11), len(required) - 1,
                    required.index('modules/contracts/context-management/context-limits.ts')):
                path = root / required[offset]
                data = path.read_bytes()
                path.unlink()
                try:
                    self.assert_normal_or_refused(root)
                finally:
                    path.write_bytes(data)
            path = root / required[-1]
            data = path.read_bytes()
            path.unlink()
            path.mkdir()
            try:
                self.assert_normal_or_refused(root)
            finally:
                path.rmdir()
                path.write_bytes(data)


if __name__ == '__main__':
    unittest.main()
