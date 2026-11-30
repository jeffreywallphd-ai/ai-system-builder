"""Private transition coverage retains whole owners and conservative fallback."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'dev-tools/helpers'))
from control_plane import catalog


class HeadlessDraftTransitionRoutingTests(unittest.TestCase):
    def setUp(self):
        self.support = patch.object(catalog, '_automatic_files_available', return_value=True)
        self.support.start()
        self.addCleanup(self.support.stop)

    def selected(self, paths, required=('architecture',)):
        # Vary routing support, not the original filesystem and policy validators.
        with patch.object(catalog, 'policy_digest', return_value='b' * 64):
            return {row['id']: row for row in catalog.plan(ROOT, paths, list(required), 'a' * 64)['selected']}

    def test_exact_scope_executes_whole_new_and_original_files_without_effect_trials(self):
        rows = self.selected(list(catalog.ASSET_DRAFT_TRANSITION_EXECUTION_SCOPE))
        for name in ('headless-asset-draft-transition-unit', 'headless-asset-draft-transition-types',
                     'headless-asset-draft-change-unit', 'headless-asset-draft-change-types', 'contract-family-surface-unit'):
            self.assertIn(name, rows)
        self.assertEqual(rows['headless-asset-draft-transition-unit']['argv'][-len(catalog.ASSET_DRAFT_TRANSITION_TESTS):], list(catalog.ASSET_DRAFT_TRANSITION_TESTS))
        self.assertEqual(rows['headless-asset-draft-change-unit']['argv'][-len(catalog.ASSET_DRAFT_CHANGE_TESTS):], list(catalog.ASSET_DRAFT_CHANGE_TESTS))
        for name in ('headless_asset_draft_transition', 'headless_asset_draft_change', 'contract_family_compatibility', 'supporting_work', 'focused'):
            self.assertIn('test_control_plane_' + name + '.', rows['control-plane']['argv'])
        self.assertNotIn('focused-tests', rows)
        self.assertIn('--strict', rows['headless-asset-draft-transition-types']['argv'])
        self.assertIn('modules/adapters/persistence/system-builder/tests/structured-headless-asset-draft-transition.unit.test.ts', catalog.ASSET_DRAFT_TRANSITION_TESTS)
        self.assertIn('modules/hosts/shared/composition/tests/headless-asset-draft-transition-owners.unit.test.ts', catalog.ASSET_DRAFT_TRANSITION_TESTS)
        for row in rows.values():
            self.assertNotIn('--test-name-pattern', row['argv'])
            self.assertFalse(any(arg in ('test:all', 'test:ai', 'test:standardande2e') or 'public-training-feature' in arg for arg in row['argv']))

    def test_preparation_scope_keeps_the_complete_extended_effect_profile(self):
        rows = self.selected(list(catalog.ASSET_DRAFT_TRANSITION_SCOPE))
        self.assertIn('headless-asset-draft-transition-unit', rows)
        self.assertIn('test_control_plane_headless_asset_draft_transition.', rows['control-plane']['argv'])
        self.assertEqual(rows['headless-asset-draft-transition-unit']['argv'][-len(catalog.ASSET_DRAFT_TRANSITION_TESTS):], list(catalog.ASSET_DRAFT_TRANSITION_TESTS))
        for path in catalog.ASSET_DRAFT_TRANSITION_CODE + catalog.ASSET_DRAFT_TRANSITION_TESTS:
            self.assertIn(path, rows['headless-asset-draft-transition-types']['argv'])

    def test_dedicated_sources_alone_claim_automatic_coverage(self):
        for name in ('headless-asset-draft-transition-unit', 'headless-asset-draft-transition-types'):
            sources = catalog.PUBLISHED_FORM_CHECKS[name]['sources']
            self.assertEqual(set(sources), set(catalog.ASSET_DRAFT_TRANSITION_COVERAGE))
            self.assertNotIn('modules/contracts/headless/index.ts', sources)
            self.assertNotIn(catalog.ASSET_DRAFT_CHANGE_FIXTURE, sources)
        for path in catalog.ASSET_DRAFT_TRANSITION_COVERAGE:
            self.assertIn('headless-asset-draft-transition-unit', self.selected([path]), path)

    def test_unknown_partial_and_explicit_generic_keep_whole_controller_selection(self):
        full = list(catalog.ASSET_DRAFT_TRANSITION_SCOPE)
        for paths, required in ((full + ['modules/unknown.ts'], ('architecture',)),
                                ([catalog.ASSET_DRAFT_TRANSITION_CODE[0]], ('control-plane',)),
                                (full, ('control-plane',)), (full, ('focused-tests',))):
            rows = self.selected(paths, required)
            self.assertNotIn('test_control_plane_headless_asset_draft_transition.', rows['control-plane']['argv'])
            if 'focused-tests' in required or 'modules/unknown.ts' in paths:
                self.assertIn('focused-tests', rows)

    def test_each_missing_support_refuses_automatic_narrowing(self):
        for missing in catalog.ASSET_DRAFT_TRANSITION_REQUIRED:
            with patch.object(catalog, '_automatic_files_available', side_effect=lambda root, check:
                    missing not in check.get('automatic_required_files', ())):
                rows = self.selected(list(catalog.ASSET_DRAFT_TRANSITION_SCOPE))
            self.assertNotIn('headless-asset-draft-transition-unit', rows, missing)
            self.assertNotIn('test_control_plane_headless_asset_draft_transition.', rows['control-plane']['argv'], missing)


if __name__ == '__main__':
    unittest.main()
