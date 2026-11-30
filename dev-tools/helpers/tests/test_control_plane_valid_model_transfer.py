"""Closed inert input-fixture routing; never start a runtime or model."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

HELPERS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HELPERS))
from control_plane import catalog

ROOT = HELPERS.parents[1]


class ValidModelTransferRoutingTests(unittest.TestCase):
    def plan(self, paths, required=("control-plane",)):
        return {row['id']: row for row in catalog.plan(ROOT, list(paths), list(required), 'a' * 64)['selected']}

    def test_complete_scope_runs_original_related_modules_without_a_model_or_generic_loop(self):
        rows = self.plan(catalog.VALID_MODEL_TRANSFER_INPUT_SCOPE)
        check = rows['headless-valid-model-transfer-inputs-unit']
        self.assertEqual(check['argv'][2:], ['-m', 'unittest',
            'modules.adapters.runtime.python.worker.tests.test_model_source_valid_tiny_fixture',
            'modules.adapters.runtime.python.worker.tests.test_model_source_identity_fixture'])
        self.assertNotIn('focused-tests', rows)
        self.assertIn('test_control_plane_valid_model_transfer.', rows['control-plane']['argv'])
        self.assertNotIn('headless-public-model-managed-1', rows)
        self.assertNotIn('headless-public-model-managed-2', rows)
        self.assertNotIn('headless-public-model-managed-3', rows)
        self.assertFalse(any(row['id'].startswith('completion-') for row in rows.values()))

    def test_core_input_alone_retains_related_unit_coverage_but_not_full_scope_controller_shortcut(self):
        rows = self.plan([catalog.VALID_MODEL_TRANSFER_INPUT_CODE])
        self.assertIn('headless-valid-model-transfer-inputs-unit', rows)
        self.assertNotIn('test_control_plane_valid_model_transfer.', rows['control-plane']['argv'])

    def test_mixed_unknown_or_explicit_generic_changes_retain_fallback(self):
        scope = list(catalog.VALID_MODEL_TRANSFER_INPUT_SCOPE)
        for paths, required in [(scope + ['modules/unrelated.ts'], ('control-plane',)),
                (scope, ('control-plane', 'focused-tests'))]:
            with self.subTest(required=required):
                rows = self.plan(paths, required)
                self.assertIn('focused-tests', rows)
                self.assertNotIn('test_control_plane_valid_model_transfer.', rows['control-plane']['argv'])

    def test_missing_required_support_denies_automatic_shortcuts(self):
        with patch.object(catalog, '_automatic_files_available', return_value=False):
            rows = self.plan(catalog.VALID_MODEL_TRANSFER_INPUT_SCOPE)
        self.assertNotIn('headless-valid-model-transfer-inputs-unit', rows)
        self.assertIn('focused-tests', rows)
        self.assertNotIn('test_control_plane_valid_model_transfer.', rows['control-plane']['argv'])

    def test_empty_scope_selects_no_input_test_or_shortcut(self):
        rows = self.plan([])
        self.assertNotIn('headless-valid-model-transfer-inputs-unit', rows)
        self.assertNotIn('test_control_plane_valid_model_transfer.', rows['control-plane']['argv'])


if __name__ == '__main__': unittest.main()
