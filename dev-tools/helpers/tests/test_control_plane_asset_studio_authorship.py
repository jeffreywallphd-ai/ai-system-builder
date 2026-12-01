"""Finite original Studio origin tests never replace unrelated shared coverage."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'dev-tools/helpers'))
from control_plane import catalog


class StudioAuthorshipRoutingTests(unittest.TestCase):
    def selected(self, paths, required=('architecture',)):
        return {row['id']: row for row in catalog.plan(ROOT, paths, list(required), 'a' * 64)['selected']}

    def test_exact_scope_keeps_whole_original_workflow_publication_and_access_tests(self):
        rows = self.selected(list(catalog.STUDIO_AUTHORSHIP_SCOPE))
        self.assertEqual(rows['asset-studio-authorship-unit']['argv'][-4:], list(catalog.STUDIO_AUTHORSHIP_TESTS))
        self.assertIn('--strict', rows['asset-studio-authorship-types']['argv'])
        self.assertNotIn('focused-tests', rows)
        for name in ('asset_studio_authorship', 'focused'):
            self.assertIn('test_control_plane_' + name + '.', rows['control-plane']['argv'])
        for row in rows.values():
            self.assertFalse(any(value in ('test:all', 'test:ai', 'test:standardande2e') for value in row['argv']))

    def test_shared_producer_edits_keep_both_origin_commands_without_ownership_credit(self):
        generic = next(row for row in catalog.definitions(ROOT) if row['id'] == 'control-plane')
        for path in catalog.STUDIO_AUTHORSHIP_CODE + catalog.STUDIO_AUTHORSHIP_TESTS[:2]:
            rows = self.selected([path])
            for name in ('asset-studio-authorship-unit', 'asset-studio-authorship-types'):
                self.assertIn(name, rows, path)
                self.assertEqual(catalog.PUBLISHED_FORM_CHECKS[name]['sources'], (catalog.STUDIO_AUTHORSHIP_ROUTING,))
            self.assertIn('focused-tests', rows, path)
            # Shared product edits need related checks, not automatic ownership
            # of an unchanged controller. An explicit generic request stays whole.
            if 'control-plane' in rows:
                self.assertNotIn('test_control_plane_asset_studio_authorship.', rows['control-plane']['argv'])
            explicit = self.selected([path], ('control-plane',))
            self.assertIn('focused-tests', explicit, path)
            self.assertNotIn('test_control_plane_asset_studio_authorship.', explicit['control-plane']['argv'])
            self.assertEqual(explicit['control-plane']['argv'], generic['argv'], path)
            self.assertEqual(explicit['control-plane']['timeout'], generic['timeout'], path)

    def test_unknown_partial_explicit_and_every_missing_support_keep_fallback(self):
        full = list(catalog.STUDIO_AUTHORSHIP_SCOPE)
        for paths, required in ((full + ['modules/unrelated.ts'], ('control-plane',)),
                                (full[:-1], ('control-plane',)), (full, ('control-plane', 'focused-tests'))):
            rows = self.selected(paths, required)
            self.assertIn('focused-tests', rows)
            self.assertNotIn('test_control_plane_asset_studio_authorship.', rows['control-plane']['argv'])
        original = catalog._automatic_files_available
        for missing in catalog.STUDIO_AUTHORSHIP_REQUIRED:
            with patch.object(catalog, '_automatic_files_available', side_effect=lambda root, check:
                    False if missing in check.get('automatic_required_files', ()) else original(root, check)):
                rows = self.selected(full)
            self.assertNotIn('asset-studio-authorship-unit', rows, missing)
            self.assertIn('focused-tests', rows, missing)
            self.assertNotIn('test_control_plane_asset_studio_authorship.', rows['control-plane']['argv'], missing)


if __name__ == '__main__':
    unittest.main()
