"""Original Managed queued download admission registration stays source-complete and focused."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_managed_queued_download_admission"


def selected(paths=None, required=GATES, root=ROOT):
    paths = list(catalog.MANAGED_QUEUED_DOWNLOAD_ADMISSION_SCOPE if paths is None else paths)
    return {row["id"]: row for row in catalog.plan(root, paths, required, "a" * 64)["selected"]}


class ManagedQueuedDownloadAdmissionRoutingTests(unittest.TestCase):
    def test_exact_registration_scope_covers_original_desktop_managed_and_default_downloads(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", "managed-original-queued-download-admission-node", "managed-original-queued-download-admission-types", "managed-original-queued-download-admission-server-build", "managed-original-queued-download-admission-public"})
        self.assertEqual(len(catalog.MANAGED_QUEUED_DOWNLOAD_ADMISSION_SCOPE), 8)
        self.assertEqual(len(catalog.MANAGED_QUEUED_DOWNLOAD_ADMISSION_NODE_TESTS), 8)
        self.assertEqual(checks["managed-original-queued-download-admission-server-build"]["argv"][-2:], ["-p", "apps/server/tsconfig.json"])
        self.assertEqual(checks["managed-original-queued-download-admission-public"]["argv"][-3:], ["dev-tools/helpers/run_vitest_checks.mjs", "--", "modules/hosts/server/composition/tests/managed-original-model-download-public.unit.test.ts"])
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        self.assertIn("--strict", checks["managed-original-queued-download-admission-types"]["argv"])
        for name in catalog.MANAGED_QUEUED_DOWNLOAD_ADMISSION_NODE_TESTS:
            self.assertIn(name, checks["managed-original-queued-download-admission-node"]["argv"])
        for name in catalog.MANAGED_QUEUED_DOWNLOAD_ADMISSION_SCOPE:
            if name.endswith(".ts"):
                self.assertIn(name, checks["managed-original-queued-download-admission-types"]["argv"])

    def test_partial_mixed_and_explicit_broad_changes_keep_normal_controller(self):
        scope = list(catalog.MANAGED_QUEUED_DOWNLOAD_ADMISSION_SCOPE)
        for paths, gates in [(scope[:-1], GATES), (scope + ["apps/server/src/server.ts"], GATES),
                             (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, gates)["control-plane"]["argv"])

    def test_complete_regular_support_sources_are_required(self):
        parent = ROOT / ".local-codex/t"
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.MANAGED_QUEUED_DOWNLOAD_ADMISSION_REQUIRED:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, path)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            required = catalog.MANAGED_QUEUED_DOWNLOAD_ADMISSION_REQUIRED
            names = list(dict.fromkeys((*catalog.MANAGED_QUEUED_DOWNLOAD_ADMISSION_SCOPE, *required[::16], required[-1])))
            for name in names:
                path = root / name
                original = path.read_bytes()
                path.unlink()
                try:
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"])
                finally:
                    path.write_bytes(original)
            path = root / required[-1]
            original = path.read_bytes()
            path.unlink()
            path.mkdir()
            try:
                try:
                    checks = selected(root=root)
                except OSError:
                    checks = None  # Refusing nonregular support is fail-closed.
                if checks is not None:
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
            finally:
                path.rmdir()
                path.write_bytes(original)


if __name__ == "__main__":
    unittest.main()
