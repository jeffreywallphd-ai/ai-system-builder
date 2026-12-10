"""Exact read-lifetime scope retains source, Root and generic fallback evidence."""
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
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_headless_read_lifetime"


def selected(root=ROOT, paths=None, required=GATES):
    plan = catalog.plan(root, list(catalog.HEADLESS_READ_LIFETIME_SCOPE if paths is None else paths),
                        list(required), "a" * 64)
    return {check["id"]: check for check in plan["selected"]}


class HeadlessReadLifetimeRoutingTests(unittest.TestCase):
    def test_complete_scope_covers_original_sources_actual_roots_and_all_changed_types(self):
        checks = selected()
        features = {"headless-read-lifetime-node", "headless-read-lifetime-types", *catalog.HEADLESS_READ_LIFETIME_PEERS}
        self.assertEqual(set(checks), {*GATES, "control-plane", *features})
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        node = checks["headless-read-lifetime-node"]["argv"]
        for name in ("original-headless-read-lifetime.unit.test.ts", "desktop-headless-reads.unit.test.ts",
                     "managed-headless-agent-reads.unit.test.ts", "original-model-invocation-scope.unit.test.ts"):
            self.assertTrue(any(value.endswith(name) for value in node))
        self.assertTrue(set(catalog.HEADLESS_READ_LIFETIME_CODE).issubset(checks["headless-read-lifetime-types"]["argv"]))
        self.assertEqual(set(catalog.HEADLESS_READ_LIFETIME_GUARDS), set(catalog.HEADLESS_READ_LIFETIME_CODE))

    def test_partial_mixed_and_explicit_generic_requests_keep_generic_controller(self):
        scope = list(catalog.HEADLESS_READ_LIFETIME_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + ["modules/hosts/shared/composition/originalModelInvocationScope.ts"], GATES),
                                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_source_drift_and_each_missing_or_nonregular_support_file_cannot_narrow(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.HEADLESS_READ_LIFETIME_REQUIRED:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, path)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for name in catalog.HEADLESS_READ_LIFETIME_CODE:
                path = root / name
                original = path.read_bytes()
                try:
                    path.write_bytes(original + b"\n// unrelated source change\n")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"], name)
                finally:
                    path.write_bytes(original)
            for name in catalog.HEADLESS_READ_LIFETIME_REQUIRED:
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
