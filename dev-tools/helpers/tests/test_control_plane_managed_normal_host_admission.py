"""Managed normal Root narrowing requires its complete original-family scope."""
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
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_managed_normal_host_admission"


def selected(root=ROOT, paths=None, required=GATES):
    return {check["id"]: check for check in catalog.plan(root,
        list(catalog.MANAGED_NORMAL_HOST_ADMISSION_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class ManagedNormalHostAdmissionRoutingTests(unittest.TestCase):
    def test_complete_root_model_ipc_and_lifecycle_coverage(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", "managed-normal-host-admission-node",
            "managed-normal-host-admission-types", "managed-normal-host-admission-server-build", "managed-normal-host-admission-api"})
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        self.assertEqual(checks["managed-normal-host-admission-node"]["argv"][-len(catalog.MANAGED_NORMAL_HOST_ADMISSION_NODE):],
            list(catalog.MANAGED_NORMAL_HOST_ADMISSION_NODE))
        for fragment in ("managed-normal-model-admission", "composeServerHost", "managed-original-queued-download",
                         "managed-original-direct-download", "managed-original-dataset", "managed-headless-conversation",
                         "ordinary-context-generation", "ordinary-context-operation", "ordinary-conversation",
                         "ordinary-image-generation", "host-automation-admission", "context-management-transport-parity"):
            self.assertTrue(any(fragment in name for name in catalog.MANAGED_NORMAL_HOST_ADMISSION_NODE), fragment)
        self.assertEqual(checks["managed-normal-host-admission-api"]["argv"][-len(catalog.MANAGED_NORMAL_HOST_ADMISSION_VITEST):],
            list(catalog.MANAGED_NORMAL_HOST_ADMISSION_VITEST))
        self.assertIn("dev-tools/helpers/run_vitest_checks.mjs", checks["managed-normal-host-admission-api"]["argv"])
        self.assertIn("--strict", checks["managed-normal-host-admission-types"]["argv"])
        self.assertIn("apps/server/tsconfig.json", checks["managed-normal-host-admission-server-build"]["argv"])

    def test_partial_mixed_and_explicit_generic_work_retains_broad_checks(self):
        scope = list(catalog.MANAGED_NORMAL_HOST_ADMISSION_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + ["apps/desktop/src/main/index.ts"], GATES),
                                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_unrelated_root_edits_and_missing_or_nonregular_support_cannot_narrow(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.MANAGED_NORMAL_HOST_ADMISSION_REQUIRED:
                destination = root / name
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, destination)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            root_source = root / catalog.MANAGED_NORMAL_HOST_ADMISSION_SCOPE[0]
            raw = root_source.read_bytes()
            try:
                root_source.write_bytes(raw + b"\n// unrelated Root edit\n")
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"])
            finally:
                root_source.write_bytes(raw)
            for name in catalog.MANAGED_NORMAL_HOST_ADMISSION_REQUIRED:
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
