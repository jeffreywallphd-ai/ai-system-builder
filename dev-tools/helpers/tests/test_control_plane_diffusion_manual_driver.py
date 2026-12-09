"""Diffusion manual-loop registration stays source-complete and focused."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_diffusion_manual_driver"


def selected(paths=None, required=GATES, root=ROOT):
    paths = list(catalog.DIFFUSION_MANUAL_DRIVER_SCOPE if paths is None else paths)
    return {row["id"]: row for row in catalog.plan(root, paths, required, "a" * 64)["selected"]}


class DiffusionManualDriverRoutingTests(unittest.TestCase):
    def test_exact_scope_runs_whole_original_manual_and_related_recipe_modules(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", "diffusion-manual-driver-python"})
        self.assertEqual(len(catalog.DIFFUSION_MANUAL_DRIVER_SCOPE), 10)
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        self.assertEqual(checks["diffusion-manual-driver-python"]["argv"], [sys.executable, "-B", "-m", "unittest", *catalog.DIFFUSION_MANUAL_DRIVER_MODULES])
        self.assertEqual(len(catalog.DIFFUSION_MANUAL_DRIVER_MODULES), 6)

    def test_partial_mixed_and_explicit_broad_changes_keep_normal_controller(self):
        scope = list(catalog.DIFFUSION_MANUAL_DRIVER_SCOPE)
        for paths, gates in [(scope[:-1], GATES), (scope + ["apps/server/src/server.ts"], GATES),
                             (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, gates)["control-plane"]["argv"])

    def test_complete_regular_support_sources_are_required(self):
        parent = ROOT / ".local-codex/t"
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.DIFFUSION_MANUAL_DRIVER_REQUIRED:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, path)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            required = catalog.DIFFUSION_MANUAL_DRIVER_REQUIRED
            names = list(dict.fromkeys((*catalog.DIFFUSION_MANUAL_DRIVER_SCOPE, *required[::16], required[-1])))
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
