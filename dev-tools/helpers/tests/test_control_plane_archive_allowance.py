"""Approved bounded count/aggregate delta keeps conservative routing."""
from pathlib import Path
from contextlib import contextmanager
import hashlib
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from control_plane.contracts import ControlError

ROOT = Path(__file__).resolve().parents[3]
RECORDS = 'dev-tools/helpers/control_plane/records.py'


def selected(paths=None, required=('documentation', 'agent-support'), root=ROOT):
    return {check['id']: check for check in catalog.plan(root,
        list(catalog.ARCHIVE_ALLOWANCE_SCOPE if paths is None else paths),
        list(required), 'a' * 64)['selected']}


@contextmanager
def exact_synthetic_capacity_fixture():
    """Test a pinned capacity-only delta without blessing evolving live code."""
    parent = ROOT / '.local-codex/t'
    parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=parent, prefix='archive-routing-') as folder:
        root = Path(folder)
        for name in catalog.ARCHIVE_ALLOWANCE_REQUIRED:
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, target)
        current = ('"""Synthetic source for routing only; never executed.\n'
            '        72 MiB does not increase any individual JSON,\n"""\n'
            'MAX_ARCHIVES = 2048\nMAX_ARCHIVE_INPUT_BYTES = 64 * 1024 * 1024\n'
            'MAX_ARCHIVE_BATCH = 128\nMAX_ARCHIVE_EVENTS = MAX_ARCHIVES\n')
        replacements = catalog.ARCHIVE_ALLOWANCE_GUARDS[RECORDS][1]
        previous = current
        for new, old in replacements:
            assert previous.count(new) == 1
            previous = previous.replace(new, old, 1)
        (root / RECORDS).write_text(current, encoding='utf8')
        test_guard = (hashlib.sha256(previous.encode('utf8')).hexdigest(), replacements)
        with patch.dict(catalog.ARCHIVE_ALLOWANCE_GUARDS, {RECORDS: test_guard}):
            yield root


class ArchiveAllowanceRoutingTests(unittest.TestCase):
    def normal_or_refused(self, root):
        try:
            self.assertIn('dev-tools/helpers/run_control_plane_tests.py',
                selected(root=root)['control-plane']['argv'])
        except (ControlError, OSError):
            pass

    def test_exact_capacity_delta_preserves_archives_recovery_delivery_and_old_routing(self):
        with exact_synthetic_capacity_fixture() as root:
            checks = selected(root=root)
            self.assertTrue(catalog._asset_bridge_only(root, [RECORDS], catalog.ARCHIVE_ALLOWANCE_GUARDS))
        self.assertEqual(set(checks), {'documentation', 'agent-support', 'control-plane'})
        expected = [sys.executable, '-B', '-m', 'unittest', 'discover',
            '-s', 'dev-tools/helpers/tests', '-p', 'test_control_plane*.py']
        for name in catalog.ARCHIVE_ALLOWANCE_CONTROLLERS:
            expected += ['-k', name.rsplit('.', 1)[-1] + '.']
        self.assertEqual(checks['control-plane']['argv'], expected)
        # Preserve the older release guard; this new capacity policy must not
        # silently authorize its old source cohort or broaden its exemptions.
        self.assertEqual(catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_GUARDS[RECORDS],
            ('8c708ce42563d8ce6f9535558900fb5d34f5297697c3de8f071d60ffdb9aade4',
             (('MAX_ARCHIVE_EVENTS = MAX_ARCHIVES', 'MAX_ARCHIVE_EVENTS = 64'),)))
        self.assertFalse(catalog._asset_bridge_only(ROOT, [RECORDS],
            catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_GUARDS))
        # Later receipt-storage behavior must not inherit this old exemption.
        self.assertFalse(catalog._asset_bridge_only(ROOT, [RECORDS],
            catalog.ARCHIVE_ALLOWANCE_GUARDS))
        self.assertEqual(catalog.ARCHIVE_ALLOWANCE_GUARDS[RECORDS][0],
            '24bbe8700342178d3a5525fa4f202a5fece1432b88964a391d6f731191f7bfb1')

    def test_partial_mixed_and_explicit_broad_requests_keep_normal_checks(self):
        scope = list(catalog.ARCHIVE_ALLOWANCE_SCOPE)
        for paths, required in [(scope[:-1], ('documentation', 'agent-support')),
                (scope + ['modules/domain/unrelated.ts'], ('documentation', 'agent-support')),
                (scope, ('control-plane',)), (scope, ('focused-tests',)),
                (scope, ('evaluation',))]:
            with self.subTest(paths=paths, required=required):
                self.assertIn('dev-tools/helpers/run_control_plane_tests.py',
                    selected(paths, required)['control-plane']['argv'])

    def test_missing_nonregular_or_unrecognized_delta_cannot_borrow_the_profile(self):
        with exact_synthetic_capacity_fixture() as root:
            self.assertTrue(root.resolve().is_relative_to((ROOT / '.local-codex/t').resolve()))
            self.assertIn('test_control_plane_archives.',
                selected(root=root)['control-plane']['argv'])
            for name in catalog.ARCHIVE_ALLOWANCE_REQUIRED:
                target = root / name
                original = target.read_bytes()
                target.unlink()
                try:
                    self.normal_or_refused(root)
                    target.mkdir()
                    self.normal_or_refused(root)
                finally:
                    if target.is_dir():
                        target.rmdir()
                    target.write_bytes(original)
            target = root / RECORDS
            original = target.read_bytes()
            for old, replacement in ((b'MAX_ARCHIVE_BATCH = 128', b'MAX_ARCHIVE_BATCH = 129'),
                    (b'MAX_ARCHIVES = 2048', b'MAX_ARCHIVES = 4096'),
                    (b'MAX_ARCHIVES = 2048', b'MAX_ARCHIVES = 1024')):
                self.assertIn(old, original)
                target.write_bytes(original.replace(old, replacement))
                self.normal_or_refused(root)
            target.write_bytes(original)


if __name__ == '__main__':
    unittest.main()
