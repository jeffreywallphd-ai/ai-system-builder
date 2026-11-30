"""Private plan preparation retains original preview consumers and fallback."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'dev-tools/helpers'))
from control_plane import catalog


class HeadlessAssetPlanChangeRoutingTests(unittest.TestCase):
    def selected(self, paths, required=('control-plane',)):
        return {row['id']: row for row in catalog.plan(ROOT, paths, list(required), 'a' * 64)['selected']}

    def test_exact_component_executes_actual_intents_and_original_helper_consumers(self):
        rows = self.selected(list(catalog.ASSET_PLAN_CHANGE_SCOPE), ("architecture",))
        self.assertNotIn('focused-tests', rows)
        self.assertEqual(rows['headless-asset-plan-change-unit']['argv'][-2:], list(catalog.ASSET_PLAN_CHANGE_TESTS))
        self.assertIn('--strict', rows['headless-asset-plan-change-types']['argv'])
        self.assertIn('headless-asset-composition-preview-unit', rows)
        self.assertIn('headless-asset-composition-public-unit', rows)
        for name in ('headless_asset_plan_change', 'headless_asset_composition_preview', 'headless_asset_composition_public', 'headless_asset_public_reads', 'focused'):
            self.assertIn('test_control_plane_' + name + '.', rows['control-plane']['argv'])
        for row in rows.values():
            self.assertFalse(any(value in ('test:all', 'test:ai', 'test:standardande2e') or 'public-training-feature' in value for value in row['argv']))

    def test_each_new_owner_requires_shared_helper_regression_and_types(self):
        for name in catalog.ASSET_PLAN_CHANGE_CODE + catalog.ASSET_PLAN_CHANGE_TESTS:
            rows = self.selected([name], ('architecture',))
            for check in ('headless-asset-plan-change-unit', 'headless-asset-plan-change-types', 'headless-asset-composition-preview-unit'):
                self.assertIn(check, rows, name)
            self.assertIn(catalog.ASSET_COMPOSITION_PREVIEW_CODE[1], rows['headless-asset-plan-change-types']['argv'])

    def test_partial_unknown_explicit_and_missing_support_cannot_narrow(self):
        full = list(catalog.ASSET_PLAN_CHANGE_SCOPE)
        for paths, required in ((full + ['modules/unknown.ts'], ('control-plane',)), (full, ('control-plane', 'focused-tests')),
                ([catalog.ASSET_PLAN_CHANGE_CODE[0]], ('control-plane',))):
            rows = self.selected(paths, required)
            self.assertNotIn('test_control_plane_headless_asset_plan_change.', rows['control-plane']['argv'])
        for missing in catalog.ASSET_PLAN_CHANGE_REQUIRED:
            original = catalog._automatic_files_available
            with patch.object(catalog, '_automatic_files_available', side_effect=lambda root, check:
                    False if missing in check.get('automatic_required_files', ()) else original(root, check)):
                rows = self.selected(full)
            self.assertNotIn('headless-asset-plan-change-unit', rows, missing)
            self.assertIn('focused-tests', rows, missing)

    def test_explicit_execution_regression_is_preserved(self):
        full = list(catalog.ASSET_PLAN_CHANGE_SCOPE); check = 'headless-model-window-desktop-journey'
        self.assertNotIn(check, self.selected(full))
        self.assertIn(check, self.selected(full, ('control-plane', check)))


if __name__ == '__main__': unittest.main()
