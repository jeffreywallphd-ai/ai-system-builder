"""Finite public Asset reads retain real host/SDK regression coverage and fallback."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'dev-tools/helpers'))
from control_plane import catalog


class HeadlessAssetPublicReadsRoutingTests(unittest.TestCase):
    def selected(self, paths, required=('control-plane',)):
        return {row['id']: row for row in catalog.plan(ROOT, paths, list(required), 'a' * 64)['selected']}

    def test_known_closure_executes_complete_public_feature_and_original_host_regressions(self):
        rows = self.selected(list(catalog.ASSET_PUBLIC_READS_SCOPE), ("architecture", "headless-asset-public-reads-unit"))
        self.assertNotIn('focused-tests', rows)
        self.assertEqual(rows['headless-asset-public-reads-unit']['argv'][-len(catalog.ASSET_PUBLIC_READS_TESTS):], list(catalog.ASSET_PUBLIC_READS_TESTS))
        self.assertIn('test_control_plane_headless_asset_public_reads.', rows['control-plane']['argv'])
        self.assertIn('test_control_plane_headless_asset_metadata.', rows['control-plane']['argv'])
        self.assertIn('test_control_plane_focused.', rows['control-plane']['argv'])
        self.assertIn('--strict', rows['headless-asset-public-reads-types']['argv'])
        self.assertIn('nodenext', rows['headless-asset-public-mcp-types']['argv'])
        self.assertEqual(rows['headless-asset-public-server-build']['argv'][-2:], ['-p', 'apps/server/tsconfig.json'])
        for row in rows.values():
            self.assertFalse(any(part in ('test:all', 'test:ai', 'test:standardande2e') or 'public-training-feature' in part
                for part in row['argv']))

    def test_each_public_owner_selects_units_and_both_strict_type_companions(self):
        for name in catalog.ASSET_PUBLIC_READS_CODE:
            rows = self.selected([name], ('architecture', 'headless-asset-public-reads-unit'))
            for check in ('headless-asset-public-reads-unit', 'headless-asset-public-reads-types',
                          'headless-asset-public-mcp-types', 'headless-asset-public-server-build'):
                self.assertIn(check, rows, name)
            self.assertNotIn('focused-tests', rows)

    def test_unknown_partial_or_explicit_generic_scope_keeps_controller_fallback(self):
        full = list(catalog.ASSET_PUBLIC_READS_SCOPE)
        for paths, required in ((full + ['modules/unknown.ts'], ('control-plane',)),
            ([catalog.ASSET_PUBLIC_READS_CODE[0]], ('control-plane',)), (full, ('control-plane', 'focused-tests'))):
            rows = self.selected(paths, required)
            self.assertNotIn('test_control_plane_headless_asset_public_reads.', rows['control-plane']['argv'])
            if paths != [catalog.ASSET_PUBLIC_READS_CODE[0]]:
                self.assertIn('focused-tests', rows)

    def test_every_support_batch_is_required_and_missing_sources_keep_fallback(self):
        paths = [name for name in catalog.ASSET_PUBLIC_READS_SCOPE if not name.startswith('.implementation-roadmaps/')]
        for missing in catalog.ASSET_PUBLIC_READS_REQUIRED:
            original = catalog._automatic_files_available
            with patch.object(catalog, '_automatic_files_available', side_effect=lambda root, check:
                    False if missing in check.get('automatic_required_files', ()) else original(root, check)):
                rows = self.selected(paths)
            self.assertNotIn('headless-asset-public-reads-unit', rows, missing)
            self.assertIn('focused-tests', rows, missing)
            self.assertNotIn('test_control_plane_headless_asset_public_reads.', rows['control-plane']['argv'])

    def test_exact_scope_keeps_explicit_regressions_and_unknown_scope_keeps_automatic_owners(self):
        full = list(catalog.ASSET_PUBLIC_READS_SCOPE)
        check = 'headless-model-window-desktop-journey'
        self.assertNotIn(check, self.selected(full))
        self.assertIn(check, self.selected(full, ('control-plane', check)))
        self.assertIn(check, self.selected(full + ['modules/unknown.ts']))

    def test_trust_inspection_runs_whole_new_files_and_original_trust_regressions(self):
        rows = self.selected(list(catalog.ASSET_PUBLIC_READS_SCOPE), ('control-plane', 'headless-asset-metadata-unit'))
        self.assertTrue(set(catalog.ASSET_TRUST_READ_TESTS[:2]).issubset(rows['headless-asset-metadata-unit']['argv']))
        self.assertTrue(set(catalog.ASSET_TRUST_READ_TESTS[2:]).issubset(rows['headless-asset-public-reads-unit']['argv']))
        self.assertTrue(set(catalog.ASSET_TRUST_READ_TESTS).issubset(rows['headless-asset-public-reads-types']['argv']))
        for path in ('modules/application/use-cases/asset-package/tests/asset-package-lifecycle.unit.test.ts',
                     'modules/application/services/asset-implementation/tests/asset-implementation-resolver.service.unit.test.ts',
                     'modules/application/use-cases/asset-studio/tests/asset-studio-workflow.unit.test.ts',
                     'modules/contracts/asset-implementation/tests/asset-implementation-contracts.unit.test.ts'):
            self.assertIn(path, rows['headless-asset-public-reads-unit']['argv'])
        self.assertIn('modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
                      rows['headless-asset-public-reads-types']['argv'])
        # The SDK host fixture is CommonJS. Only production MCP modules belong
        # in the NodeNext lane; keep existing CJS host imports in their own lane.
        for path in catalog.ASSET_PUBLIC_READS_CODE[10:] + catalog.ASSET_TRUST_READ_TESTS:
            self.assertNotIn(path, rows['headless-asset-public-mcp-types']['argv'])
        self.assertTrue(all(path.endswith('.mts') for path in catalog.ASSET_PUBLIC_READS_CODE[7:10]))


if __name__ == '__main__':
    unittest.main()
