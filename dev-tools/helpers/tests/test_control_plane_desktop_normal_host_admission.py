"""Desktop normal Root narrowing requires its complete original-family scope."""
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
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_desktop_normal_host_admission"


def selected(root=ROOT, paths=None, required=GATES):
    return {check["id"]: check for check in catalog.plan(root,
        list(catalog.DESKTOP_NORMAL_HOST_ADMISSION_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class DesktopNormalHostAdmissionRoutingTests(unittest.TestCase):
    def test_complete_root_model_ipc_and_lifecycle_coverage(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", "desktop-normal-host-admission-node",
            "desktop-normal-host-admission-types", "desktop-normal-host-admission-desktop-types"})
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        self.assertEqual(checks["desktop-normal-host-admission-node"]["argv"][-len(catalog.DESKTOP_NORMAL_HOST_ADMISSION_NODE):],
            list(catalog.DESKTOP_NORMAL_HOST_ADMISSION_NODE))
        for fragment in ("composeDesktopHost.unit", "desktopStartupLazyComposition", "desktop-original-ordinary-training",
                         "desktop-original-model-validation", "desktop-original-model-download", "ordinary-model-direct-download",
                         "host-automation-admission", "register-model-management-ipc", "desktop-model-management-contract",
                         "ordinary-context-generation-admission", "ordinary-context-operation-admission",
                         "ordinary-dataset-preparation-admission", "ordinary-image-generation-admission",
                         "ordinary-conversation-admission", "composeSystemPublishedConversationRuntime"):
            self.assertTrue(any(fragment in name for name in catalog.DESKTOP_NORMAL_HOST_ADMISSION_NODE), fragment)
        self.assertIn("--strict", checks["desktop-normal-host-admission-types"]["argv"])
        self.assertIn("apps/desktop/tsconfig.desktop.json", checks["desktop-normal-host-admission-desktop-types"]["argv"])

    def test_partial_mixed_and_explicit_generic_work_retains_broad_checks(self):
        scope = list(catalog.DESKTOP_NORMAL_HOST_ADMISSION_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + ["apps/desktop/src/main/index.ts"], GATES),
                                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_unrelated_root_edits_and_missing_or_nonregular_support_cannot_narrow(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.DESKTOP_NORMAL_HOST_ADMISSION_REQUIRED:
                destination = root / name
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, destination)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            root_source = root / catalog.DESKTOP_NORMAL_HOST_ADMISSION_SCOPE[0]
            raw = root_source.read_bytes()
            try:
                root_source.write_bytes(raw + b"\n// unrelated Root edit\n")
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"])
            finally:
                root_source.write_bytes(raw)
            for name in catalog.DESKTOP_NORMAL_HOST_ADMISSION_REQUIRED:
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
