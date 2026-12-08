"""Original Desktop validation admission registration stays source-complete and focused."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_desktop_validation_admission"


def selected(paths=None, required=GATES, root=ROOT):
    paths = list(catalog.DESKTOP_VALIDATION_ADMISSION_SCOPE if paths is None else paths)
    return {row["id"]: row for row in catalog.plan(root, paths, required, "a" * 64)["selected"]}


class DesktopValidationAdmissionRoutingTests(unittest.TestCase):
    def test_new_profile_preserves_the_existing_legacy_validation_type_profile(self):
        legacy = catalog.PUBLISHED_FORM_CHECKS["desktop-validation-admission-types"]
        self.assertEqual(legacy["companion_to"], "desktop-validation-admission-unit")
        self.assertEqual(legacy["sources"], catalog.DESKTOP_LEGACY_VALIDATION_SCOPE)
        current = catalog.PUBLISHED_FORM_CHECKS["desktop-original-validation-admission-types"]
        self.assertEqual(current["companion_to"], "desktop-original-validation-admission-node")
        self.assertEqual(current["sources"], catalog.DESKTOP_VALIDATION_ADMISSION_SCOPE)

    def test_exact_registration_scope_covers_desktop_validation_and_unchanged_training(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", "desktop-original-validation-admission-node", "desktop-original-validation-admission-types"})
        self.assertEqual(len(catalog.DESKTOP_VALIDATION_ADMISSION_SCOPE), 12)
        self.assertEqual(len(catalog.DESKTOP_VALIDATION_ADMISSION_NODE_TESTS), 8)
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        self.assertIn("--strict", checks["desktop-original-validation-admission-types"]["argv"])
        for name in catalog.DESKTOP_VALIDATION_ADMISSION_NODE_TESTS:
            self.assertIn(name, checks["desktop-original-validation-admission-node"]["argv"])
        for name in catalog.DESKTOP_VALIDATION_ADMISSION_SCOPE:
            if name.endswith(".ts"):
                self.assertIn(name, checks["desktop-original-validation-admission-types"]["argv"])

    def test_partial_mixed_and_explicit_broad_changes_keep_normal_controller(self):
        scope = list(catalog.DESKTOP_VALIDATION_ADMISSION_SCOPE)
        for paths, gates in [(scope[:-1], GATES), (scope + ["apps/server/src/server.ts"], GATES),
                             (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, gates)["control-plane"]["argv"])

    def test_complete_regular_support_sources_are_required(self):
        parent = ROOT / ".local-codex/t"
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.DESKTOP_VALIDATION_ADMISSION_REQUIRED:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, path)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            required = catalog.DESKTOP_VALIDATION_ADMISSION_REQUIRED
            names = list(dict.fromkeys((*catalog.DESKTOP_VALIDATION_ADMISSION_SCOPE, *required[::16], required[-1])))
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
