"""Exact origin component routing keeps explicit generic and unrelated coverage."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'dev-tools/helpers'))
from control_plane import catalog


class DerivedAuthorshipRoutingTests(unittest.TestCase):
    def selected(self, paths, required=('architecture',)):
        return {row['id']: row for row in catalog.plan(ROOT, paths, list(required), 'a' * 64)['selected']}

    def complete_borrowed_owners(self):
        customization = ('saved-customization-view', catalog.SAVED_CUSTOMIZATION_VIEW_TESTS,
                         catalog.SAVED_CUSTOMIZATION_VIEW_TESTS, catalog.SAVED_CUSTOMIZATION_VIEW_REQUIRED)
        studio = ('saved-studio-view', catalog.SAVED_STUDIO_VIEW_TESTS,
                  catalog.SAVED_STUDIO_VIEW_CODE + catalog.SAVED_STUDIO_VIEW_TESTS[:2], catalog.SAVED_STUDIO_VIEW_REQUIRED)
        return {
            'modules/application/use-cases/asset-authoring/asset-derived-customization-workflow.use-case.ts': customization,
            'modules/application/use-cases/asset-authoring/tests/asset-derived-customization-workflow.unit.test.ts': customization,
            'modules/application/use-cases/asset-studio/asset-studio-asset-draft-workflow.use-case.ts': studio,
        }

    def assert_complete_owner(self, path, rows, owner):
        prefix, tests, type_entries, support = owner
        unit, types = prefix + '-unit', prefix + '-types'
        self.assertIn(path, catalog.PUBLISHED_FORM_CHECKS[unit]['sources'])
        self.assertEqual(catalog.PUBLISHED_FORM_CHECKS[unit]['automatic_required_files'], support)
        self.assertEqual(rows[unit]['argv'], ['node', '--import', 'tsx', '--test', '--test-concurrency=1', '--', *tests])
        for source in type_entries:
            self.assertIn(source, rows[types]['argv'])
        self.assertIn('--strict', rows[types]['argv'])
        self.assertIn('--noEmit', rows[types]['argv'])
        self.assertNotIn('focused-tests', rows)

    def test_whole_scope_and_preserved_code_baseline_keep_all_original_consumers(self):
        for paths in (list(catalog.DERIVED_AUTHORSHIP_SCOPE),
                      ['dev-tools/helpers/control_plane/catalog.py', catalog.DERIVED_AUTHORSHIP_ROUTING]):
            rows = self.selected(paths)
            self.assertEqual(rows['derived-asset-authorship-unit']['argv'][-8:], list(catalog.DERIVED_AUTHORSHIP_TESTS))
            self.assertIn('--strict', rows['derived-asset-authorship-types']['argv'])
            self.assertNotIn('focused-tests', rows)
            for name in ('derived_asset_authorship', 'asset_studio_authorship', 'focused'):
                self.assertIn('test_control_plane_' + name + '.', rows['control-plane']['argv'])
            for row in rows.values():
                self.assertFalse(any(value in ('test:all', 'test:ai', 'test:standardande2e') for value in row['argv']))

    def test_shared_producers_select_both_commands_without_claiming_owner_coverage(self):
        for path in catalog.DERIVED_AUTHORSHIP_CODE + catalog.DERIVED_AUTHORSHIP_TESTS[1:5]:
            rows = self.selected([path])
            for name in ('derived-asset-authorship-unit', 'derived-asset-authorship-types'):
                self.assertIn(name, rows, path)
                self.assertEqual(catalog.PUBLISHED_FORM_CHECKS[name]['sources'], catalog.DERIVED_AUTHORSHIP_COVERAGE)
            if path not in catalog.DERIVED_AUTHORSHIP_COVERAGE:
                owner = self.complete_borrowed_owners().get(path)
                if owner:
                    self.assert_complete_owner(path, rows, owner)
                else:
                    self.assertIn('focused-tests', rows, path)
            self.assertNotIn('test_control_plane_derived_asset_authorship.', rows.get('control-plane', {}).get('argv', []))

    def test_new_complete_owner_keeps_explicit_and_missing_support_fallback(self):
        original = catalog._automatic_files_available
        for path, owner in self.complete_borrowed_owners().items():
            self.assert_complete_owner(path, self.selected([path]), owner)
            rows = self.selected([path], ('architecture', 'focused-tests'))
            self.assertEqual(rows['focused-tests']['argv'],
                             [sys.executable, '-B', 'dev-tools/helpers/run_focused_checks.py'])
            whole = self.selected([path], ('architecture', 'control-plane'))['control-plane']
            self.assertEqual(whole['argv'], [sys.executable, '-B', 'dev-tools/helpers/run_control_plane_tests.py'])
            self.assertEqual(whole['timeout'], 1500)
            for missing in owner[3]:
                with patch.object(catalog, '_automatic_files_available', side_effect=lambda root, check:
                        False if missing in check.get('automatic_required_files', ()) else original(root, check)):
                    rows = self.selected([path])
                self.assertNotIn(owner[0] + '-unit', rows, missing)
                self.assertEqual(rows['focused-tests']['argv'],
                                 [sys.executable, '-B', 'dev-tools/helpers/run_focused_checks.py'], missing)

    def test_explicit_generic_unknown_and_missing_each_support_keep_full_fallback(self):
        full = list(catalog.DERIVED_AUTHORSHIP_SCOPE)
        for paths, required in ((full + ['modules/unrelated.ts'], ('architecture',)),
                                ([catalog.DERIVED_AUTHORSHIP_CODE[3]], ('architecture',)),
                                (full, ('architecture', 'control-plane')), (full, ('architecture', 'focused-tests'))):
            rows = self.selected(paths, required)
            self.assertIn('focused-tests', rows)
            self.assertNotIn('test_control_plane_derived_asset_authorship.', rows.get('control-plane', {}).get('argv', []))
        original = catalog._automatic_files_available
        for missing in catalog.DERIVED_AUTHORSHIP_REQUIRED:
            with patch.object(catalog, '_automatic_files_available', side_effect=lambda root, check:
                    False if missing in check.get('automatic_required_files', ()) else original(root, check)):
                rows = self.selected(full)
            self.assertNotIn('derived-asset-authorship-unit', rows, missing)
            self.assertIn('focused-tests', rows, missing)
            self.assertNotIn('test_control_plane_derived_asset_authorship.', rows['control-plane']['argv'], missing)


if __name__ == '__main__':
    unittest.main()
