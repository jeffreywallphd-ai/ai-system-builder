"""Public metadata/preparation keeps exact consumer and conservative fallback checks."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'dev-tools/helpers'))
from control_plane import catalog


class HeadlessAssetPlanInputsRoutingTests(unittest.TestCase):
    def selected(self, paths, required=('control-plane',)):
        return {row['id']: row for row in catalog.plan(ROOT, paths, list(required), 'a' * 64)['selected']}

    def test_full_and_adopted_source_closures_require_new_actual_owners_and_original_consumers(self):
        for paths in (list(catalog.ASSET_PLAN_INPUTS_PUBLIC_SCOPE),
                      ['dev-tools/helpers/control_plane/catalog.py', catalog.ASSET_PLAN_INPUTS_PUBLIC_ROUTING]):
            rows = self.selected(paths, ("architecture", "headless-asset-plan-inputs-public-unit"))
            self.assertNotIn('focused-tests', rows)
            for name in ('headless-asset-plan-inputs-public-unit', 'headless-asset-plan-inputs-public-types',
                         'headless-asset-plan-execution-unit', 'headless-asset-composition-preview-unit',
                         'headless-asset-composition-public-unit', 'headless-asset-public-reads-unit', 'contract-family-surface-unit'):
                self.assertIn(name, rows)
            self.assertEqual(rows['headless-asset-plan-inputs-public-unit']['argv'][-len(catalog.ASSET_PLAN_INPUTS_PUBLIC_TESTS):], list(catalog.ASSET_PLAN_INPUTS_PUBLIC_TESTS))
            self.assertIn('--strict', rows['headless-asset-plan-inputs-public-types']['argv'])
            for test in ('headless_asset_plan_inputs', 'headless_asset_plan_execution', 'contract_family_compatibility', 'supporting_work', 'focused'):
                self.assertIn('test_control_plane_' + test + '.', rows['control-plane']['argv'])
            for row in rows.values():
                self.assertFalse(any(value in ('test:all', 'test:ai', 'test:standardande2e') or 'public-training-feature' in value for value in row['argv']))

    def test_each_new_owner_retains_feature_types_and_original_contract_surface(self):
        for path in catalog.ASSET_PLAN_INPUTS_PUBLIC_CODE + catalog.ASSET_PLAN_INPUTS_PUBLIC_TESTS:
            rows = self.selected([path], ('architecture',))
            self.assertIn('headless-asset-plan-inputs-public-unit', rows, path)
            self.assertIn('headless-asset-plan-inputs-public-types', rows, path)
            self.assertIn('contract-family-surface-unit', rows, path)

    def test_unknown_partial_explicit_or_missing_support_does_not_narrow(self):
        full = list(catalog.ASSET_PLAN_INPUTS_PUBLIC_SCOPE)
        for paths, required in ((full + ['modules/unknown.ts'], ('control-plane',)), (full, ('control-plane', 'focused-tests')),
                                ([catalog.ASSET_PLAN_INPUTS_PUBLIC_CODE[0]], ('control-plane',))):
            self.assertNotIn('test_control_plane_headless_asset_plan_inputs.', self.selected(paths, required)['control-plane']['argv'])
        for missing in catalog.ASSET_PLAN_INPUTS_PUBLIC_REQUIRED:
            original = catalog._automatic_files_available
            with patch.object(catalog, '_automatic_files_available', side_effect=lambda root, check:
                    False if missing in check.get('automatic_required_files', ()) else original(root, check)):
                rows = self.selected(full)
            self.assertNotIn('headless-asset-plan-inputs-public-unit', rows, missing)
            self.assertNotIn('test_control_plane_headless_asset_plan_inputs.', rows['control-plane']['argv'], missing)

    def test_explicit_runtime_check_remains_explicit(self):
        paths = list(catalog.ASSET_PLAN_INPUTS_PUBLIC_SCOPE); name = 'headless-model-window-desktop-journey'
        self.assertNotIn(name, self.selected(paths))
        self.assertIn(name, self.selected(paths, ('control-plane', name)))


if __name__ == '__main__': unittest.main()
