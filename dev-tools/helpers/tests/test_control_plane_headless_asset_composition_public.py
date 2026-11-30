"""Finite preview checks preserve original rule coverage and safe fallback."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'dev-tools/helpers'))
from control_plane import catalog


class HeadlessAssetCompositionPublicRoutingTests(unittest.TestCase):
    def selected(self, paths, required=('control-plane',)):
        return {row['id']: row for row in catalog.plan(ROOT, paths, list(required), 'a' * 64)['selected']}

    def test_closed_scope_runs_whole_related_files_and_types(self):
        self.assertIn('docs/operations/roadmap-user-support-descriptions.json', catalog.ASSET_PREVIEW_PUBLIC_REQUIRED)
        rows = self.selected(list(catalog.ASSET_PREVIEW_PUBLIC_SCOPE), ("architecture", "headless-asset-composition-public-unit"))
        self.assertNotIn('focused-tests', rows)
        self.assertEqual(rows['headless-asset-composition-public-unit']['argv'][-3:], list(catalog.ASSET_PREVIEW_PUBLIC_TESTS))
        for check in ('headless-asset-composition-preview-unit', 'headless-asset-public-reads-unit',
                      'headless-asset-composition-public-types', 'headless-asset-public-mcp-types', 'headless-asset-public-server-build'):
            self.assertIn(check, rows)
        for name in ('headless_asset_composition_public', 'headless_asset_composition_preview', 'headless_asset_public_reads', 'headless_asset_metadata', 'supporting_work', 'focused'):
            self.assertIn('test_control_plane_' + name + '.', rows['control-plane']['argv'])
        self.assertIn('--strict', rows['headless-asset-composition-public-types']['argv'])
        for row in rows.values():
            self.assertFalse(any(part in ('test:all', 'test:ai', 'test:standardande2e') or 'public-training-feature' in part for part in row['argv']))

    def test_each_public_source_and_fixture_selects_feature_and_types(self):
        for name in catalog.ASSET_PREVIEW_PUBLIC_CODE + catalog.ASSET_PREVIEW_PUBLIC_TESTS + (catalog.ASSET_PREVIEW_PUBLIC_FIXTURE,):
            rows = self.selected([name], ('architecture',))
            self.assertIn('headless-asset-composition-public-unit', rows, name)
            self.assertIn('headless-asset-composition-public-types', rows, name)

    def test_unknown_partial_explicit_and_missing_support_retain_fallback(self):
        full = list(catalog.ASSET_PREVIEW_PUBLIC_SCOPE)
        for paths, required in ((full + ['modules/unknown.ts'], ('control-plane',)), ([catalog.ASSET_PREVIEW_PUBLIC_CODE[0]], ('control-plane',)),
                (full, ('control-plane', 'focused-tests'))):
            rows = self.selected(paths, required)
            self.assertNotIn('test_control_plane_headless_asset_composition_public.', rows['control-plane']['argv'])
        for missing in catalog.ASSET_PREVIEW_PUBLIC_REQUIRED:
            original = catalog._automatic_files_available
            with patch.object(catalog, '_automatic_files_available', side_effect=lambda root, check:
                    False if missing in check.get('automatic_required_files', ()) else original(root, check)):
                rows = self.selected([name for name in full if not name.startswith('.implementation-roadmaps/')])
            self.assertNotIn('headless-asset-composition-public-unit', rows, missing)
            self.assertIn('focused-tests', rows, missing)
            self.assertNotIn('test_control_plane_headless_asset_composition_public.', rows['control-plane']['argv'])

    def test_only_known_overlap_is_removed_and_explicit_regression_is_preserved(self):
        full = list(catalog.ASSET_PREVIEW_PUBLIC_SCOPE); check = 'headless-model-window-desktop-journey'
        self.assertNotIn(check, self.selected(full))
        self.assertIn(check, self.selected(full, ('control-plane', check)))
        self.assertIn(check, self.selected(full + ['modules/unknown.ts']))


if __name__ == '__main__': unittest.main()
