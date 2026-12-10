"""Only the complete guarded System producer family may narrow controller checks."""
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
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_headless_original_system_tasks"
PROFILE = {"headless-original-system-owners-node", "headless-original-system-hosts-node",
           "headless-original-system-types", "headless-original-system-desktop-types",
           "headless-original-system-server-build"}


def selected(root=ROOT, paths=None, required=GATES):
    return {check["id"]: check for check in catalog.plan(root,
        list(catalog.HEADLESS_ORIGINAL_SYSTEM_TASKS_SCOPE if paths is None else paths),
        required, "a" * 64)["selected"]}


class OriginalSystemTaskRoutingTests(unittest.TestCase):
    def test_complete_scope_runs_original_owners_hosts_and_runtime(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", *PROFILE})
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        for identity, paths in (("headless-original-system-owners-node", catalog.HEADLESS_ORIGINAL_SYSTEM_TASKS_NODE),
                                ("headless-original-system-hosts-node", catalog.HEADLESS_ORIGINAL_SYSTEM_TASKS_HOST_NODE)):
            self.assertEqual(checks[identity]["argv"][-len(paths):], list(paths))
            self.assertIn("--test-concurrency=1", checks[identity]["argv"])
        for fragment in ("original-system-task-invocation", "original-system-runtime-invocation",
                         "headless-original-system-task-registration", "headless-system-build-execution",
                         "headless-system-test-execution", "headless-system-operation-custody",
                         "headless-approved-system-operations", "original-model-invocation-scope"):
            self.assertTrue(any(fragment in path for path in catalog.HEADLESS_ORIGINAL_SYSTEM_TASKS_NODE), fragment)
        self.assertIn("--strict", checks["headless-original-system-types"]["argv"])
        self.assertIn("apps/desktop/tsconfig.desktop.json", checks["headless-original-system-desktop-types"]["argv"])
        self.assertIn("apps/server/tsconfig.json", checks["headless-original-system-server-build"]["argv"])

    def test_partial_broader_and_explicit_generic_scope_retains_controller_coverage(self):
        scope = list(catalog.HEADLESS_ORIGINAL_SYSTEM_TASKS_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + ["apps/desktop/src/main.ts"], GATES),
                                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(paths=len(paths), required=required):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_source_drift_missing_and_nonregular_support_cannot_narrow(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.HEADLESS_ORIGINAL_SYSTEM_TASKS_REQUIRED:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, path)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for name in catalog.HEADLESS_ORIGINAL_SYSTEM_TASKS_GUARDS:
                path = root / name
                original = path.read_bytes()
                try:
                    path.write_bytes(original + b"\n// unrelated source edit\n")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"])
                finally:
                    path.write_bytes(original)
            for name in catalog.HEADLESS_ORIGINAL_SYSTEM_TASKS_REQUIRED:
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
