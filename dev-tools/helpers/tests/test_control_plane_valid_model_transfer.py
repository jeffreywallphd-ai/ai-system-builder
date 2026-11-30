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
        rows = self.plan(catalog.VALID_MODEL_TRANSFER_INPUT_SCOPE, ("architecture",))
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

    def test_known_readme_uses_its_input_owner_without_the_broad_qualification_folder(self):
        rows = self.plan(['dev-tools/scripts/qualification/headless-model-download/README.md'], ('documentation',))
        self.assertIn('headless-valid-model-transfer-inputs-unit', rows)
        self.assertNotIn('focused-tests', rows)
        self.assertNotIn('headless-valid-public-download-journeys', rows)

    def test_public_valid_fixture_preparation_selects_inert_coverage_and_legacy_regression_only(self):
        rows = self.plan(catalog.VALID_PUBLIC_DOWNLOAD_SCOPE, ("architecture",))
        self.assertIn('headless-valid-public-download-inputs-unit', rows)
        self.assertIn('headless-valid-public-download-inputs-types', rows)
        self.assertIn('headless-public-model-download-journeys', rows)
        self.assertNotIn('headless-valid-public-download-journeys', rows)
        self.assertNotIn('focused-tests', rows)
        self.assertEqual(len(catalog.VALID_PUBLIC_DOWNLOAD_REQUIRED), 16)
        self.assertIn('test_control_plane_valid_model_transfer.', rows['control-plane']['argv'])
        self.assertEqual(rows['headless-valid-public-download-inputs-unit']['argv'][-2:], list(catalog.VALID_PUBLIC_DOWNLOAD_NODE_TESTS))
        explicit = self.plan([], ('headless-valid-public-download-journeys',))
        self.assertEqual(explicit['headless-valid-public-download-journeys']['argv'][-1], catalog.VALID_PUBLIC_DOWNLOAD_ENTRY)

    def test_public_fixture_shortcuts_do_not_cover_partial_mixed_missing_or_generic_changes(self):
        scope = list(catalog.VALID_PUBLIC_DOWNLOAD_SCOPE)
        for paths, required in [([catalog.VALID_PUBLIC_DOWNLOAD_HELPER], ('control-plane',)),
                (scope + ['modules/unrelated.ts'], ('control-plane',)), (scope, ('control-plane', 'focused-tests'))]:
            with self.subTest(partial=len(paths) == 1):
                self.assertNotIn('test_control_plane_valid_model_transfer.', self.plan(paths, required)['control-plane']['argv'])
        with patch.object(catalog, '_automatic_files_available', return_value=False):
            rows = self.plan(scope)
        self.assertNotIn('headless-valid-public-download-inputs-unit', rows)
        self.assertNotIn('test_control_plane_valid_model_transfer.', rows['control-plane']['argv'])


if __name__ == '__main__': unittest.main()
