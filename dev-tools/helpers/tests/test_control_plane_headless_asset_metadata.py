"""The exact read-only Asset component uses focused checks, never model trials."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'dev-tools/helpers'))
from control_plane import catalog


class HeadlessAssetMetadataRoutingTests(unittest.TestCase):
    def selected(self, paths, required=('control-plane',)):
        return {row['id']: row for row in catalog.plan(ROOT, paths, list(required), 'a' * 64)['selected']}

    def test_complete_closure_runs_actual_contract_application_and_original_registry_tests(self):
        rows = self.selected(list(catalog.ASSET_METADATA_SCOPE), ("architecture",))
        self.assertIn('headless-asset-metadata-unit', rows)
        self.assertIn('headless-asset-metadata-types', rows)
        self.assertNotIn('focused-tests', rows)
        self.assertEqual(rows['headless-asset-metadata-unit']['argv'][-len(catalog.ASSET_METADATA_TESTS):], list(catalog.ASSET_METADATA_TESTS))
        self.assertIn('test_control_plane_headless_asset_metadata.', rows['control-plane']['argv'])
        self.assertIn('test_control_plane_focused.', rows['control-plane']['argv'])
        self.assertIn('--strict', rows['headless-asset-metadata-types']['argv'])
        for row in rows.values():
            self.assertFalse(any('public-training-feature' in part or 'model-download-feature' in part
                                 or part in ('test:all', 'test:ai', 'test:standardande2e') for part in row['argv']))

    def test_each_new_source_automatically_selects_whole_component_and_types(self):
        for path in catalog.ASSET_METADATA_CODE + catalog.ASSET_METADATA_TESTS[:2]:
            rows = self.selected([path], ('architecture',))
            self.assertIn('headless-asset-metadata-unit', rows)
            self.assertIn('headless-asset-metadata-types', rows)
            self.assertNotIn('focused-tests', rows)

    def test_partial_unknown_and_explicit_generic_scope_keeps_controller_fallback(self):
        paths = list(catalog.ASSET_METADATA_SCOPE)
        for changed, required in ((paths + ['modules/unknown.ts'], ('control-plane',)),
            ([catalog.ASSET_METADATA_CODE[0]], ('control-plane',)),
            (paths, ('control-plane', 'focused-tests'))):
            rows = self.selected(changed, required)
            self.assertNotIn('test_control_plane_headless_asset_metadata.', rows['control-plane']['argv'])
            if changed != [catalog.ASSET_METADATA_CODE[0]]:
                self.assertIn('focused-tests', rows)

    def test_missing_support_does_not_claim_component_coverage(self):
        with patch.object(catalog, '_automatic_files_available', return_value=False):
            rows = self.selected(list(catalog.ASSET_METADATA_SCOPE))
        self.assertNotIn('headless-asset-metadata-unit', rows)
        self.assertIn('focused-tests', rows)
        self.assertNotIn('test_control_plane_headless_asset_metadata.', rows['control-plane']['argv'])

    def test_private_trust_sources_keep_whole_tests_and_the_existing_support_bound(self):
        self.assertLessEqual(len(catalog.ASSET_METADATA_REQUIRED), 16)
        rows = self.selected(list(catalog.ASSET_METADATA_SCOPE))
        self.assertTrue(set(catalog.ASSET_TRUST_READ_TESTS[:2]).issubset(rows['headless-asset-metadata-unit']['argv']))
        self.assertTrue(set(catalog.ASSET_TRUST_READ_CODE[:2]).issubset(rows['headless-asset-metadata-types']['argv']))
        self.assertTrue(set(catalog.ASSET_TRUST_READ_TESTS[:2]).issubset(rows['headless-asset-metadata-types']['argv']))
        self.assertIn(catalog.ASSET_METADATA_TESTS[4], rows['headless-asset-metadata-types']['argv'])


if __name__ == '__main__':
    unittest.main()
