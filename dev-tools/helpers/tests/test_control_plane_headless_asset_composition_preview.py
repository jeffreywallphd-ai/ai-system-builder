"""Read-only composition preview uses original rules, never physical/model trials."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'dev-tools/helpers'))
from control_plane import catalog


class HeadlessAssetCompositionPreviewRoutingTests(unittest.TestCase):
    def selected(self, paths, required=('control-plane',)):
        return {row['id']: row for row in catalog.plan(ROOT, paths, list(required), 'a' * 64)['selected']}

    def test_known_scope_runs_whole_feature_and_original_rules_with_strict_types(self):
        rows = self.selected(list(catalog.ASSET_COMPOSITION_PREVIEW_SCOPE), ("architecture",))
        self.assertNotIn('focused-tests', rows)
        self.assertEqual(rows['headless-asset-composition-preview-unit']['argv'][-6:], list(catalog.ASSET_COMPOSITION_PREVIEW_TESTS))
        self.assertIn('--strict', rows['headless-asset-composition-preview-types']['argv'])
        for name in ('test_control_plane_headless_asset_composition_preview.', 'test_control_plane_headless_asset_metadata.', 'test_control_plane_focused.'):
            self.assertIn(name, rows['control-plane']['argv'])
        for row in rows.values():
            self.assertFalse(any(value in ('test:all', 'test:ai', 'test:standardande2e') or 'public-training-feature' in value for value in row['argv']))

    def test_each_component_source_requires_complete_feature_and_types(self):
        for path in catalog.ASSET_COMPOSITION_PREVIEW_CODE + catalog.ASSET_COMPOSITION_PREVIEW_TESTS[:2]:
            rows = self.selected([path], ('architecture',))
            self.assertIn('headless-asset-composition-preview-unit', rows)
            self.assertIn('headless-asset-composition-preview-types', rows)
            self.assertNotIn('focused-tests', rows)

    def test_unknown_partial_explicit_and_missing_support_retain_fallback(self):
        full = list(catalog.ASSET_COMPOSITION_PREVIEW_SCOPE)
        for paths, required in ((full + ['modules/unknown.ts'], ('control-plane',)),
                ([catalog.ASSET_COMPOSITION_PREVIEW_CODE[0]], ('control-plane',)), (full, ('control-plane', 'focused-tests'))):
            rows = self.selected(paths, required)
            self.assertNotIn('test_control_plane_headless_asset_composition_preview.', rows['control-plane']['argv'])
            if paths != [catalog.ASSET_COMPOSITION_PREVIEW_CODE[0]]: self.assertIn('focused-tests', rows)
        with patch.object(catalog, '_automatic_files_available', return_value=False):
            rows = self.selected(full)
        self.assertNotIn('headless-asset-composition-preview-unit', rows)
        self.assertIn('focused-tests', rows)
        self.assertNotIn('test_control_plane_headless_asset_composition_preview.', rows['control-plane']['argv'])


if __name__ == '__main__':
    unittest.main()
