"""Finite public draft coverage cannot replace explicit or unknown whole checks."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'dev-tools/helpers'))
from control_plane import catalog


class HeadlessAssetDraftPublicRoutingTests(unittest.TestCase):
    def selected(self, paths, required=('architecture',)):
        # These tests vary the routing support matrix, not filesystem safety or
        # policy hashing (covered by their original complete test modules).
        with patch.object(catalog, 'policy_digest', return_value='b' * 64):
            return {row['id']: row for row in catalog.plan(ROOT, paths, list(required), 'a' * 64)['selected']}

    def setUp(self):
        self.support = patch.object(catalog, '_automatic_files_available', return_value=True)
        self.support.start()
        self.addCleanup(self.support.stop)

    def test_exact_closure_keeps_whole_public_private_and_original_consumer_files(self):
        rows = self.selected(list(catalog.ASSET_DRAFT_PUBLIC_SCOPE))
        for name in ('headless-asset-draft-public-unit', 'headless-asset-draft-public-types',
                     'headless-asset-draft-public-mcp-types', 'headless-asset-draft-public-server-build',
                     'headless-asset-plan-public-unit', 'headless-asset-plan-public-browser-client',
                     'headless-asset-plan-public-consumers', 'headless-asset-plan-public-thin-types',
                     'headless-asset-plan-public-thin-build', 'headless-asset-draft-change-unit',
                     'headless-asset-draft-change-types', 'headless-asset-draft-transition-unit', 'headless-asset-draft-transition-types'):
            self.assertIn(name, rows)
        self.assertEqual(rows['headless-asset-draft-public-unit']['argv'][-len(catalog.ASSET_DRAFT_PUBLIC_TESTS):], list(catalog.ASSET_DRAFT_PUBLIC_TESTS))
        self.assertEqual(rows['headless-asset-draft-change-unit']['argv'][-len(catalog.ASSET_DRAFT_CHANGE_TESTS):],
                         list(catalog.ASSET_DRAFT_CHANGE_TESTS))
        for name in ('headless_asset_draft_public', 'headless_asset_draft_transition', 'headless_asset_draft_change', 'headless_asset_plan_public',
                     'headless_asset_plan_inputs', 'headless_asset_plan_execution', 'contract_family_compatibility',
                     'supporting_work', 'focused'):
            self.assertIn('test_control_plane_' + name + '.', rows['control-plane']['argv'])
        self.assertNotIn('focused-tests', rows)
        for row in rows.values():
            self.assertNotIn('--test-name-pattern', row['argv'])
            self.assertFalse(any(value in ('test:all', 'test:ai', 'test:standardande2e') for value in row['argv']))

    def test_only_dedicated_new_sources_claim_automatic_coverage(self):
        expected = set(catalog.ASSET_DRAFT_PUBLIC_COVERAGE)
        for name, profile in catalog.PUBLISHED_FORM_CHECKS.items():
            if name.startswith('headless-asset-draft-public-'):
                self.assertEqual(set(profile['sources']), expected, name)
                for shared in ('modules/hosts/desktop/composition/composeDesktopHost.ts',
                               'modules/hosts/server/composition/composeServerHost.ts',
                               'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
                               'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository.ts'):
                    self.assertNotIn(shared, profile['sources'], name)
        for path in catalog.ASSET_DRAFT_PUBLIC_COVERAGE:
            self.assertIn('headless-asset-draft-public-unit', self.selected([path]), path)

    def test_unknown_partial_and_explicit_generic_requests_keep_whole_coverage(self):
        full = list(catalog.ASSET_DRAFT_PUBLIC_SCOPE)
        for paths, required in ((full + ['modules/unknown.ts'], ('architecture',)),
                                ([catalog.ASSET_DRAFT_PUBLIC_COVERAGE[0]], ('control-plane',)),
                                (full, ('control-plane',)), (full, ('focused-tests',))):
            rows = self.selected(paths, required)
            self.assertNotIn('test_control_plane_headless_asset_draft_public.', rows['control-plane']['argv'])
            if 'focused-tests' in required or 'modules/unknown.ts' in paths:
                self.assertIn('focused-tests', rows)

    def test_every_missing_support_file_refuses_automatic_narrowing(self):
        for missing in catalog.ASSET_DRAFT_PUBLIC_REQUIRED:
            with patch.object(catalog, '_automatic_files_available', side_effect=lambda root, check:
                    missing not in check.get('automatic_required_files', ())):
                rows = self.selected(list(catalog.ASSET_DRAFT_PUBLIC_SCOPE))
            self.assertNotIn('headless-asset-draft-public-unit', rows, missing)
            self.assertNotIn('test_control_plane_headless_asset_draft_public.', rows['control-plane']['argv'], missing)

    def test_explicit_related_checks_are_never_discarded(self):
        rows = self.selected(list(catalog.ASSET_DRAFT_PUBLIC_SCOPE), ('architecture', 'contract-family-surface-unit'))
        self.assertIn('contract-family-surface-unit', rows)


if __name__ == '__main__':
    unittest.main()
