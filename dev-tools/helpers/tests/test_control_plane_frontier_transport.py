"""Source-bound app request coverage preserves original ownership and generic fallback."""
from pathlib import Path
import hashlib
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from control_plane.contracts import ControlError

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
CONTROLLER = "test_control_plane_frontier_transport."


def selected(root=ROOT, paths=None, required=GATES):
    plan = catalog.plan(root, list(catalog.FRONTIER_APP_REQUEST_SCOPE if paths is None else paths),
                        list(required), "a" * 64)
    return {check["id"]: check for check in plan["selected"]}


class FrontierAppRequestRoutingTests(unittest.TestCase):
    def test_complete_scope_keeps_actual_original_consumers_storage_and_host_peers(self):
        checks = selected()
        features = {"frontier-app-request-node", "frontier-app-request-types", *catalog.FRONTIER_APP_REQUEST_PEERS}
        self.assertEqual(set(checks), {*GATES, "control-plane", *features})
        argv = checks["control-plane"]["argv"]
        self.assertIn("discover", argv)
        self.assertEqual({argv[n+1] for n, value in enumerate(argv) if value == "-k"},
                         {CONTROLLER, "test_control_plane_headless_restart.", "test_control_plane_headless_external_client.", "test_control_plane_focused."})
        node = checks["frontier-app-request-node"]
        tests = [p for p in node["argv"] if p.endswith(".test.ts")]
        self.assertEqual(len(tests), 16)
        for name in ("headless-automation-restart.unit.test.ts", "structured-automation-admission-state.unit.test.ts",
                     "durable-automation-admission.service.unit.test.ts", "exclusive-automation-admission.service.unit.test.ts",
                     "host-automation-admission.unit.test.ts", "headless-host-automation.unit.test.ts",
                     "retained-headless-automation.unit.test.ts", "headless-automation-client.unit.test.ts",
                     "frontier-assistant-controller.unit.test.ts", "bounded-frontier-assistant.service.unit.test.ts",
                     "original-model-invocation-scope.unit.test.ts"):
            self.assertTrue(any(p.endswith(name) for p in tests), name)
        self.assertEqual(node["timeout"], 300)
        types = checks["frontier-app-request-types"]
        self.assertEqual(types["timeout"], 180)
        self.assertEqual(types["argv"][types["argv"].index("--module")+1], "ES2022")
        self.assertEqual(len(catalog.FRONTIER_APP_REQUEST_CODE), 37)
        self.assertTrue(set(catalog.FRONTIER_APP_REQUEST_CODE).issubset(types["argv"]))
        self.assertEqual(set(catalog.FRONTIER_APP_REQUEST_GUARDS), set(catalog.FRONTIER_APP_REQUEST_CODE))
        for name, (expected, replacements) in catalog.FRONTIER_APP_REQUEST_GUARDS.items():
            self.assertEqual(replacements, ())
            actual = hashlib.sha256((ROOT/name).read_text(encoding="utf-8").replace("\r\n", "\n").encode()).hexdigest()
            self.assertEqual(expected, actual)

    def test_explicit_adopted_source_checks_keep_the_complete_feature_cohort(self):
        required = [*GATES, "frontier-app-request-node", "frontier-app-request-types", *catalog.FRONTIER_APP_REQUEST_PEERS]
        for paths in ([], ["dev-tools/helpers/tests/test_control_plane_frontier_transport.py"], ["dev-tools/README.md"]):
            checks = selected(paths=paths, required=required)
            self.assertIn("frontier-app-request-node", checks)
            self.assertIn("frontier-app-request-types", checks)
            self.assertNotIn("focused-tests", checks)
            if "control-plane" in checks:
                self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_partial_unknown_and_explicit_generic_requests_keep_normal_controller(self):
        scope = list(catalog.FRONTIER_APP_REQUEST_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope+["modules/hosts/shared/composition/ordinaryTrainingAutomation.ts"], GATES),
                                (scope, GATES+["control-plane"]), (scope, GATES+["focused-tests"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_each_source_drift_missing_and_nonregular_support_cannot_narrow(self):
        parent = ROOT/".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.FRONTIER_APP_REQUEST_REQUIRED:
                target = root/name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT/name, target)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for name in catalog.FRONTIER_APP_REQUEST_CODE:
                target = root/name
                original = target.read_bytes()
                try:
                    target.write_bytes(original+b"\n// unrelated drift\n")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"], name)
                finally:
                    target.write_bytes(original)
            for name in catalog.FRONTIER_APP_REQUEST_REQUIRED:
                target = root/name
                original = target.read_bytes()
                target.unlink()
                try:
                    for as_directory in (False, True):
                        if as_directory:
                            target.mkdir()
                        try:
                            try:
                                checks = selected(root=root)
                            except (ControlError, OSError):
                                checks = None
                            if checks is not None:
                                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"], name)
                        finally:
                            if as_directory:
                                target.rmdir()
                finally:
                    target.write_bytes(original)


if __name__ == "__main__":
    unittest.main()
