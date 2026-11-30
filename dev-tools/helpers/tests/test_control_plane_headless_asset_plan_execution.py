"""Private original-ledger Asset changes retain defaults and whole consumer tests."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'dev-tools/helpers'))
from control_plane import catalog


class HeadlessAssetPlanExecutionRoutingTests(unittest.TestCase):
    def selected(self, paths, required=('control-plane',)):
        return {row['id']: row for row in catalog.plan(ROOT, paths, list(required), 'a' * 64)['selected']}

    def test_exact_private_closure_runs_actual_transaction_and_whole_existing_consumers(self):
        rows = self.selected(list(catalog.ASSET_PLAN_EXECUTION_SCOPE), ("architecture", "headless-asset-plan-execution-unit"))
        self.assertNotIn('focused-tests', rows)
        for check in ('headless-asset-plan-execution-unit', 'headless-asset-plan-execution-types',
                      'headless-asset-plan-change-unit', 'headless-asset-composition-preview-unit',
                      'headless-asset-composition-public-unit', 'headless-asset-public-reads-unit'):
            self.assertIn(check, rows)
        self.assertEqual(rows['headless-asset-plan-execution-unit']['argv'][-len(catalog.ASSET_PLAN_EXECUTION_TESTS):], list(catalog.ASSET_PLAN_EXECUTION_TESTS))
        self.assertIn('--strict', rows['headless-asset-plan-execution-types']['argv'])
        self.assertIn('test_control_plane_headless_asset_plan_execution.', rows['control-plane']['argv'])
        self.assertIn('test_control_plane_supporting_work.', rows['control-plane']['argv'])
        for row in rows.values():
            self.assertFalse(any(value in ('test:all', 'test:ai', 'test:standardande2e') or 'public-training-feature' in value for value in row['argv']))

    def test_each_new_owner_selects_transaction_types_and_old_preview_regressions(self):
        for path in catalog.ASSET_PLAN_EXECUTION_CODE + catalog.ASSET_PLAN_EXECUTION_TESTS[:3]:
            rows = self.selected([path], ('architecture',))
            self.assertIn('headless-asset-plan-execution-unit', rows, path)
            self.assertIn('headless-asset-plan-execution-types', rows, path)

    def test_unknown_partial_explicit_and_missing_support_do_not_narrow(self):
        full = list(catalog.ASSET_PLAN_EXECUTION_SCOPE)
        for paths, required in ((full + ['modules/unknown.ts'], ('control-plane',)),
                                (full, ('control-plane', 'focused-tests')), ([catalog.ASSET_PLAN_EXECUTION_CODE[0]], ('control-plane',))):
            self.assertNotIn('test_control_plane_headless_asset_plan_execution.', self.selected(paths, required)['control-plane']['argv'])
        for missing in catalog.ASSET_PLAN_EXECUTION_REQUIRED:
            original = catalog._automatic_files_available
            with patch.object(catalog, '_automatic_files_available', side_effect=lambda root, check:
                    False if missing in check.get('automatic_required_files', ()) else original(root, check)):
                rows = self.selected(full)
            self.assertNotIn('headless-asset-plan-execution-unit', rows, missing)
            self.assertNotIn('test_control_plane_headless_asset_plan_execution.', rows['control-plane']['argv'], missing)

    def test_explicit_runtime_check_is_preserved(self):
        full = list(catalog.ASSET_PLAN_EXECUTION_SCOPE); check = 'headless-model-window-desktop-journey'
        self.assertNotIn(check, self.selected(full))
        self.assertIn(check, self.selected(full, ('control-plane', check)))


if __name__ == '__main__': unittest.main()
