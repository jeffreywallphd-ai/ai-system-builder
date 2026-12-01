"""Exact public asset consent/Save keeps original consumers and conservative fallback."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'dev-tools/helpers'))
from control_plane import catalog


class HeadlessAssetPlanPublicRoutingTests(unittest.TestCase):
    def selected(self, paths, required=('architecture',)):
        # Route selection keeps all real support walks; policy mutation and
        # receipt invalidation have their own unmocked integration coverage.
        with patch.object(catalog, 'policy_digest', return_value='b' * 64):
            return {row['id']: row for row in catalog.plan(ROOT, paths, list(required), 'a' * 64)['selected']}

    def test_closed_scope_executes_whole_consent_clients_routes_and_original_root_consumers(self):
        rows = self.selected(list(catalog.ASSET_PLAN_PUBLIC_SCOPE))
        for name in ('headless-asset-plan-public-unit', 'headless-asset-plan-public-browser-client', 'headless-asset-plan-public-consumers', 'headless-asset-plan-public-types',
                     'headless-asset-plan-public-thin-types', 'headless-asset-plan-public-thin-build',
                     'headless-asset-plan-inputs-public-unit', 'headless-asset-plan-execution-unit', 'contract-family-surface-unit'):
            self.assertIn(name, rows)
        self.assertEqual(rows['headless-asset-plan-public-unit']['argv'][-7:], list(catalog.ASSET_PLAN_PUBLIC_TESTS[:-1]))
        self.assertEqual(rows['headless-asset-plan-public-browser-client']['argv'],
                         ['node', 'dev-tools/helpers/run_vitest_checks.mjs', '--', catalog.ASSET_PLAN_PUBLIC_TESTS[-1]])
        self.assertNotIn(catalog.ASSET_PLAN_PUBLIC_TESTS[-1], rows['headless-asset-plan-public-unit']['argv'])
        self.assertEqual(rows['headless-asset-plan-public-consumers']['argv'][-11:], list(catalog.ASSET_PLAN_PUBLIC_CONSUMERS))
        self.assertIn('--strict', rows['headless-asset-plan-public-types']['argv'])
        self.assertIn('apps/desktop/src/preload/exposedApi.ts', rows['headless-asset-plan-public-types']['argv'])
        self.assertIn('apps/thin-client/tsconfig.json', rows['headless-asset-plan-public-thin-types']['argv'])
        for module in ('headless_asset_plan_public', 'headless_asset_plan_inputs', 'headless_asset_plan_execution', 'contract_family_compatibility', 'supporting_work', 'focused'):
            self.assertIn('test_control_plane_' + module + '.', rows['control-plane']['argv'])
        self.assertNotIn('focused-tests', rows)
        for row in rows.values():
            self.assertFalse(any(value in ('test:all', 'test:ai', 'test:standardande2e') or 'public-training-feature' in value for value in row['argv']))

    def test_every_new_owner_and_feature_test_keeps_current_types_and_original_asset_consumers(self):
        for path in catalog.ASSET_PLAN_PUBLIC_CODE + catalog.ASSET_PLAN_PUBLIC_TESTS[:4]:
            rows = self.selected([path], ('architecture',))
            for name in ('headless-asset-plan-public-unit', 'headless-asset-plan-public-browser-client',
                         'headless-asset-plan-public-consumers', 'headless-asset-plan-public-types',
                         'headless-asset-plan-public-thin-types', 'headless-asset-plan-public-thin-build'):
                self.assertIn(name, rows, path)
            self.assertIn('headless-asset-plan-execution-unit', rows, path)

    def test_related_public_profiles_do_not_claim_shared_root_or_transport_ownership(self):
        expected = set(catalog.ASSET_PLAN_PUBLIC_TESTS[:4]) | {catalog.ASSET_PLAN_PUBLIC_ROUTING}
        for name, profile in catalog.PUBLISHED_FORM_CHECKS.items():
            if not name.startswith('headless-asset-plan-public-'):
                continue
            self.assertEqual(set(profile['sources']), expected, name)
            for shared in ('modules/hosts/desktop/composition/composeDesktopHost.ts',
                           'modules/hosts/server/composition/composeServerHost.ts',
                           'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
                           'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts'):
                self.assertNotIn(shared, profile['sources'], name)

    def test_unknown_partial_explicit_and_each_missing_support_keep_conservative_fallback(self):
        full = list(catalog.ASSET_PLAN_PUBLIC_SCOPE)
        for paths, required in ((full + ['modules/unknown.ts'], ('control-plane',)), (full, ('control-plane', 'focused-tests')),
                                ([catalog.ASSET_PLAN_PUBLIC_CODE[0]], ('control-plane',))):
            self.assertNotIn('test_control_plane_headless_asset_plan_public.', self.selected(paths, required)['control-plane']['argv'])
        self.assertIn('focused-tests', self.selected(full, ('focused-tests',)))
        original = catalog._automatic_files_available
        for missing in catalog.ASSET_PLAN_PUBLIC_REQUIRED:
            with patch.object(catalog, '_automatic_files_available', side_effect=lambda root, check:
                    False if missing in check.get('automatic_required_files', ()) else original(root, check)):
                rows = self.selected(full)
            self.assertNotIn('headless-asset-plan-public-unit', rows, missing)
            self.assertNotIn('test_control_plane_headless_asset_plan_public.', rows['control-plane']['argv'], missing)

    def test_explicit_runtime_check_is_not_silently_removed(self):
        paths = list(catalog.ASSET_PLAN_PUBLIC_SCOPE); name = 'headless-model-window-desktop-journey'
        self.assertNotIn(name, self.selected(paths))
        self.assertIn(name, self.selected(paths, ('control-plane', name)))


if __name__ == '__main__':
    unittest.main()
