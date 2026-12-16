"""Approved byte-only history maintenance keeps complete conservative checks."""
from pathlib import Path
from contextlib import contextmanager
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(ROOT / 'dev-tools/helpers'), str(Path(__file__).resolve().parent)]
from control_plane import catalog
from control_plane.contracts import ControlError
from control_plane.records import MAX_ARCHIVE_INPUT_BYTES, MAX_ARCHIVES, MAX_ARCHIVE_BATCH, MAX_ARCHIVE_EVENTS, MAX_JSON

RECORDS = 'dev-tools/helpers/control_plane/records.py'
GATES = ['documentation', 'agent-support']


def selected(paths=None, required=None, root=ROOT):
    return {row['id']: row for row in catalog.plan(root,
        list(catalog.HISTORY_BYTE_ALLOWANCE_SCOPE if paths is None else paths),
        GATES if required is None else required, 'a' * 64)['selected']}


@contextmanager
def owned_source_fixture():
    with tempfile.TemporaryDirectory(dir=ROOT / '.local-codex/t', prefix='history-byte-routing-') as folder:
        root = Path(folder)
        for name in catalog.HISTORY_BYTE_ALLOWANCE_REQUIRED:
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, target)
        yield root


class HistoryByteAllowanceTests(unittest.TestCase):
    def test_only_the_approved_combined_bytes_increase(self):
        self.assertEqual(MAX_ARCHIVE_INPUT_BYTES, 128 * 1024 * 1024)
        self.assertEqual(MAX_JSON, 8 * 1024 * 1024)
        self.assertEqual((MAX_ARCHIVES, MAX_ARCHIVE_BATCH, MAX_ARCHIVE_EVENTS), (2048, 128, 2048))

    def test_complete_current_delta_runs_whole_owning_programs_and_gates(self):
        rows = selected()
        self.assertEqual(set(rows), {'documentation', 'agent-support', 'control-plane'})
        self.assertEqual(rows['control-plane']['argv'],
            [sys.executable, '-B', '-m', 'unittest', *catalog.HISTORY_BYTE_ALLOWANCE_CONTROLLERS])
        self.assertLessEqual(rows['control-plane']['timeout'], 600)
        self.assertTrue(catalog._asset_bridge_only(ROOT, [RECORDS], catalog.HISTORY_BYTE_ALLOWANCE_GUARDS))
        self.assertFalse(catalog._asset_bridge_only(ROOT, [RECORDS], catalog.ARCHIVE_ALLOWANCE_GUARDS))
        self.assertEqual(catalog.ARCHIVE_ALLOWANCE_GUARDS[RECORDS][0],
            '24bbe8700342178d3a5525fa4f202a5fece1432b88964a391d6f731191f7bfb1')
        self.assertEqual(catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_GUARDS[RECORDS],
            ('8c708ce42563d8ce6f9535558900fb5d34f5297697c3de8f071d60ffdb9aade4',
             (('MAX_ARCHIVE_EVENTS = MAX_ARCHIVES', 'MAX_ARCHIVE_EVENTS = 64'),)))

    def assert_conservative(self, root=ROOT, paths=None, required=None):
        try:
            rows = selected(root=root, paths=paths, required=required)
            self.assertIn('dev-tools/helpers/run_control_plane_tests.py', rows['control-plane']['argv'])
        except (ControlError, OSError):
            pass  # Refusal also cannot borrow a smaller cohort.

    def test_partial_foreign_duplicate_and_explicit_broad_intent_stay_conservative(self):
        scope = list(catalog.HISTORY_BYTE_ALLOWANCE_SCOPE)
        for paths in (scope[:-1], scope + [scope[0]], scope + ['modules/domain/unrelated.ts']):
            self.assert_conservative(paths=paths)
        for extra in ('control-plane', 'focused-tests', 'evaluation'):
            self.assert_conservative(required=GATES + [extra])

    def test_missing_or_nonregular_support_cannot_borrow_the_byte_delta(self):
        with owned_source_fixture() as root:
            self.assertEqual(set(selected(root=root)), {'documentation', 'agent-support', 'control-plane'})
            for name in (catalog.HISTORY_BYTE_ALLOWANCE_SCOPE[4], catalog.HISTORY_BYTE_ALLOWANCE_REQUIRED[-1]):
                target = root / name
                original = target.read_bytes()
                target.unlink()
                try:
                    self.assert_conservative(root)
                    target.mkdir()
                    self.assert_conservative(root)
                finally:
                    if target.is_dir():
                        target.rmdir()
                    target.write_bytes(original)

    def test_unguarded_record_policy_edits_cannot_inherit_the_approved_delta(self):
        with owned_source_fixture() as root:
            target = root / RECORDS
            raw = target.read_bytes()
            for old, new in ((b'MAX_ARCHIVE_BATCH = 128', b'MAX_ARCHIVE_BATCH = 129'),
                             (b'MAX_ARCHIVES = 2048', b'MAX_ARCHIVES = 4096'),
                             (b'MAX_ARCHIVE_INPUT_BYTES = 128', b'MAX_ARCHIVE_INPUT_BYTES = 256'),
                             (b'136 MiB does not increase', b'72 MiB does not increase')):
                self.assertIn(old, raw)
                target.write_bytes(raw.replace(old, new))
                self.assert_conservative(root)
            target.write_bytes(raw + b'\nUNREVIEWED_POLICY = True\n')
            self.assert_conservative(root)


if __name__ == '__main__':
    unittest.main()
