"""Custom-draft preparation selects whole feature files, never a model trial."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'dev-tools/helpers'))
from control_plane import catalog


class AssetDraftChangeRoutingTests(unittest.TestCase):
    def selected(self, paths, required=('architecture',)):
        return {row['id']: row for row in catalog.plan(ROOT, paths, list(required), 'a' * 64)['selected']}

    def test_closed_component_runs_all_original_lifecycles_and_strict_types(self):
        rows = self.selected(list(catalog.ASSET_DRAFT_CHANGE_SCOPE))
        self.assertEqual(rows['headless-asset-draft-change-unit']['argv'][-len(catalog.ASSET_DRAFT_CHANGE_TESTS):], list(catalog.ASSET_DRAFT_CHANGE_TESTS))
        self.assertIn('--strict', rows['headless-asset-draft-change-types']['argv'])
        self.assertNotIn('focused-tests', rows)
        for name in ('headless_asset_draft_change', 'derived_asset_authorship', 'focused'):
            self.assertIn('test_control_plane_' + name + '.', rows['control-plane']['argv'])
        for row in rows.values():
            self.assertFalse(any(value in ('test:all', 'test:ai', 'test:standardande2e') for value in row['argv']))
        self.assertEqual(catalog.PUBLISHED_FORM_CHECKS['headless-asset-draft-change-unit']['sources'], catalog.ASSET_DRAFT_CHANGE_COVERAGE)
        self.assertNotIn('modules/contracts/headless/index.ts', catalog.ASSET_DRAFT_CHANGE_COVERAGE)

    def test_new_owner_is_covered_but_shared_only_does_not_admit_profile(self):
        rows = self.selected([catalog.ASSET_DRAFT_CHANGE_CODE[0]])
        self.assertIn('headless-asset-draft-change-unit', rows)
        self.assertNotIn('test_control_plane_headless_asset_draft_change.', rows.get('control-plane', {}).get('argv', []))
        rows = self.selected(['modules/contracts/headless/index.ts'])
        self.assertNotIn('headless-asset-draft-change-unit', rows)

    def test_original_save_and_store_are_whole_files_with_shared_fixture_and_no_public_admission(self):
        rows = self.selected(list(catalog.ASSET_DRAFT_SAVE_SCOPE))
        self.assertNotIn("focused-tests", rows)
        for filename in catalog.ASSET_DRAFT_CHANGE_NEW_TESTS:
            self.assertIn(filename, rows['headless-asset-draft-change-unit']['argv'])
        self.assertEqual(len(catalog.ASSET_DRAFT_CHANGE_TESTS), len(set(catalog.ASSET_DRAFT_CHANGE_TESTS)))
        self.assertIn(catalog.ASSET_DRAFT_CHANGE_FIXTURE, catalog.ASSET_DRAFT_CHANGE_REQUIRED)
        for filename in catalog.ASSET_DRAFT_CHANGE_CODE[2:] + (catalog.ASSET_DRAFT_CHANGE_FIXTURE,):
            owner = self.selected([filename])
            self.assertIn('headless-asset-draft-change-unit', owner)
        self.assertNotIn('--test-name-pattern', rows['headless-asset-draft-change-unit']['argv'])

    def test_explicit_generic_unknown_partial_and_each_missing_support_keep_fallback(self):
        full = list(catalog.ASSET_DRAFT_CHANGE_SCOPE)
        for paths, required in ((full, ('architecture', 'control-plane')), (full, ('architecture', 'focused-tests')),
                                (full + ['modules/unrelated.ts'], ('architecture',)), (full[:-1], ('architecture',))):
            rows = self.selected(paths, required)
            # Existing adjacent profiles may already cover a shared barrel.
            # This new component must not remove any of their fallback checks.
            with patch.object(catalog, 'ASSET_DRAFT_CHANGE_SCOPE', ()):
                fallback = self.selected(paths, required)
            self.assertEqual(rows, fallback)
            if 'focused-tests' in required or paths[-1] == 'modules/unrelated.ts':
                self.assertIn('focused-tests', rows)
            self.assertNotIn('test_control_plane_headless_asset_draft_change.', rows['control-plane']['argv'])
        save = list(catalog.ASSET_DRAFT_SAVE_SCOPE)
        for paths, required in ((save, ('architecture', 'control-plane')), (save, ('architecture', 'focused-tests')),
                                (save + ['modules/unrelated.ts'], ('architecture',)), (save[:-1], ('architecture',))):
            rows = self.selected(paths, required)
            with patch.object(catalog, 'ASSET_DRAFT_SAVE_SCOPE', ()):
                fallback = self.selected(paths, required)
            self.assertEqual(rows, fallback)
            self.assertNotIn('test_control_plane_headless_asset_draft_change.', rows['control-plane']['argv'])
        original = catalog._automatic_files_available
        for missing in catalog.ASSET_DRAFT_CHANGE_REQUIRED:
            with patch.object(catalog, '_automatic_files_available', side_effect=lambda root, check:
                    False if missing in check.get('automatic_required_files', ()) else original(root, check)):
                rows = self.selected(full)
            self.assertNotIn('headless-asset-draft-change-unit', rows, missing)
            self.assertIn('focused-tests', rows, missing)
            self.assertNotIn('test_control_plane_headless_asset_draft_change.', rows['control-plane']['argv'], missing)


if __name__ == '__main__':
    unittest.main()
