"""The fixed receipt cohort adds evidence without narrowing automatic checks."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'dev-tools/helpers'))
from control_plane import catalog

CHECK = 'control-plane-receipt-storage'
MODULES = ('receipt_storage', 'archives', 'journal_capacity', 'snapshots',
    'delivery', 'archive_allowance', 'local_usage', 'user_presentation',
    'criterion_presentation', 'review_wire', 'receipt_check')


class ReceiptCheckRegistrationTests(unittest.TestCase):
    def plan(self, paths=(), required=(CHECK,)):
        return catalog.plan(ROOT, list(paths), list(required), 'a' * 64)

    def test_fixed_whole_module_command_has_finite_limits_and_no_filters(self):
        definition = next(c for c in catalog.definitions(ROOT) if c['id'] == CHECK)
        self.assertEqual(definition, {'id': CHECK, 'patterns': [], 'argv':
            [sys.executable, '-B', '-m', 'unittest',
             *('dev-tools.helpers.tests.test_control_plane_' + name for name in MODULES)], 'timeout': 600})

    def test_adopted_candidate_still_executes_the_explicit_whole_cohort(self):
        value = self.plan()
        self.assertEqual(value['changed_paths'], [])
        self.assertEqual([c['id'] for c in value['selected']], [CHECK])

    def test_ordinary_selection_and_global_definition_are_unchanged(self):
        definitions = catalog.definitions(ROOT)
        before = self.plan(('dev-tools/helpers/control_plane/records.py',), ('documentation',))
        with patch.object(catalog, 'definitions', return_value=[c for c in definitions if c['id'] != CHECK]):
            after = self.plan(('dev-tools/helpers/control_plane/records.py',), ('documentation',))
        self.assertEqual(before['selected'], after['selected'])
        self.assertEqual(before['coverage'], after['coverage'])
        self.assertNotIn(CHECK, {c['id'] for c in before['selected']})
        self.assertIn('control-plane', {c['id'] for c in before['selected']})

    def test_mixed_changes_keep_every_automatic_gate_and_add_the_named_check(self):
        paths = ('dev-tools/helpers/control_plane/records.py', 'modules/domain/unrelated.ts')
        before = self.plan(paths, ('documentation',))
        after = self.plan(paths, ('documentation', CHECK))
        self.assertEqual(before['coverage'], after['coverage'])
        self.assertEqual({c['id'] for c in after['selected']}, {c['id'] for c in before['selected']} | {CHECK})

    def test_explicit_broad_request_keeps_the_exact_original_command(self):
        broad = next(c for c in catalog.definitions(ROOT) if c['id'] == 'control-plane')
        selected = {c['id']: c for c in self.plan(required=(CHECK, 'control-plane'))['selected']}
        self.assertEqual(selected['control-plane'], broad)
        self.assertIn(CHECK, selected)


if __name__ == '__main__':
    unittest.main()
