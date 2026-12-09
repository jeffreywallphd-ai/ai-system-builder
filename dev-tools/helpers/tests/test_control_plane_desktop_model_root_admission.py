"""Desktop Model Root narrowing requires its exact complete reversible change."""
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
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_desktop_model_root_admission"


def selected(root=ROOT, paths=None, required=GATES):
    return {check["id"]: check for check in catalog.plan(root,
        list(catalog.DESKTOP_MODEL_ROOT_ADMISSION_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class DesktopModelRootAdmissionRoutingTests(unittest.TestCase):
    def test_complete_root_model_ipc_and_lifecycle_coverage(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", "desktop-model-root-admission-node",
            "desktop-model-root-admission-types", "desktop-model-root-admission-desktop-types"})
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        self.assertEqual(checks["desktop-model-root-admission-node"]["argv"][-len(catalog.DESKTOP_MODEL_ROOT_ADMISSION_NODE):],
            list(catalog.DESKTOP_MODEL_ROOT_ADMISSION_NODE))
        for fragment in ("composeDesktopHost.unit", "desktopStartupLazyComposition", "desktop-original-ordinary-training",
                         "desktop-original-model-validation", "desktop-original-model-download", "ordinary-model-direct-download",
                         "host-automation-admission", "register-model-management-ipc", "desktop-model-management-contract"):
            self.assertTrue(any(fragment in name for name in catalog.DESKTOP_MODEL_ROOT_ADMISSION_NODE), fragment)
        self.assertIn("--strict", checks["desktop-model-root-admission-types"]["argv"])
        self.assertIn("apps/desktop/tsconfig.desktop.json", checks["desktop-model-root-admission-desktop-types"]["argv"])

    def test_partial_mixed_and_explicit_generic_work_retains_broad_checks(self):
        scope = list(catalog.DESKTOP_MODEL_ROOT_ADMISSION_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + ["apps/desktop/src/main/index.ts"], GATES),
                                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_unrelated_root_edits_and_missing_or_nonregular_support_cannot_narrow(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.DESKTOP_MODEL_ROOT_ADMISSION_REQUIRED:
                destination = root / name
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, destination)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            root_source = root / catalog.DESKTOP_MODEL_ROOT_ADMISSION_SCOPE[0]
            raw = root_source.read_bytes()
            try:
                root_source.write_bytes(raw + b"\n// unrelated Root edit\n")
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"])
            finally:
                root_source.write_bytes(raw)
            for name in catalog.DESKTOP_MODEL_ROOT_ADMISSION_REQUIRED:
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
