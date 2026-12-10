"""Exact private host composition keeps focused checks and conservative fallback."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from control_plane.contracts import ControlError

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_headless_host_assembly"
PROFILE = {"headless-host-assembly-node", "headless-host-assembly-roots-node", "headless-host-assembly-managed",
           "headless-host-assembly-types", "headless-host-assembly-desktop-types", "headless-host-assembly-server-build"}


def selected(root=ROOT, paths=None, required=GATES):
    return {row["id"]: row for row in catalog.plan(root,
        list(catalog.HEADLESS_HOST_ASSEMBLY_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class HostAssemblyRoutingTests(unittest.TestCase):
    def test_complete_scope_runs_original_sources_actual_roots_and_correct_runners(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", *PROFILE})
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        for identity, paths in (("headless-host-assembly-node", catalog.HEADLESS_HOST_ASSEMBLY_NODE),
                                ("headless-host-assembly-roots-node", catalog.HEADLESS_HOST_ASSEMBLY_ROOT_NODE),
                                ("headless-host-assembly-managed", catalog.HEADLESS_HOST_ASSEMBLY_MANAGED)):
            self.assertEqual(checks[identity]["argv"][-len(paths):], list(paths))
        self.assertIn("--test-concurrency=1", checks["headless-host-assembly-node"]["argv"])
        self.assertIn("dev-tools/helpers/run_vitest_checks.mjs", checks["headless-host-assembly-managed"]["argv"])
        self.assertIn("--strict", checks["headless-host-assembly-types"]["argv"])
        self.assertIn("apps/desktop/tsconfig.desktop.json", checks["headless-host-assembly-desktop-types"]["argv"])
        self.assertIn("apps/server/tsconfig.json", checks["headless-host-assembly-server-build"]["argv"])

    def test_partial_broader_or_explicit_generic_work_cannot_narrow_controller(self):
        scope = list(catalog.HEADLESS_HOST_ASSEMBLY_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + ["apps/desktop/src/main.ts"], GATES),
                                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(paths=len(paths), required=required):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_source_drift_missing_or_nonregular_support_cannot_narrow(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.HEADLESS_HOST_ASSEMBLY_REQUIRED:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, path)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for name in catalog.HEADLESS_HOST_ASSEMBLY_GUARDS:
                path = root / name
                original = path.read_bytes()
                try:
                    path.write_bytes(original + b"\n// unrelated source drift\n")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"])
                finally:
                    path.write_bytes(original)
            for name in catalog.HEADLESS_HOST_ASSEMBLY_REQUIRED:
                path = root / name
                original = path.read_bytes()
                path.unlink()
                try:
                    for directory_instead in (False, True):
                        if directory_instead:
                            path.mkdir()
                        try:
                            try:
                                checks = selected(root=root)
                            except (ControlError, OSError):
                                checks = None
                            if checks is not None:
                                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"], name)
                        finally:
                            if directory_instead:
                                path.rmdir()
                finally:
                    path.write_bytes(original)


if __name__ == "__main__":
    unittest.main()
