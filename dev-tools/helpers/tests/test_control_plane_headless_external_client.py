"""Exact external-client scope preserves original custody and generic fallback."""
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
CONTROLLER = "test_control_plane_headless_external_client."


def selected(root=ROOT, paths=None, required=GATES):
    plan = catalog.plan(root, list(catalog.HEADLESS_EXTERNAL_CLIENT_SCOPE if paths is None else paths),
                        list(required), "a" * 64)
    return {check["id"]: check for check in plan["selected"]}


class HeadlessExternalClientRoutingTests(unittest.TestCase):
    def test_complete_scope_covers_original_sources_actual_roots_and_all_changed_types(self):
        checks = selected()
        features = {"headless-external-client-node", "headless-external-client-types", *catalog.HEADLESS_EXTERNAL_CLIENT_PEERS}
        self.assertEqual(set(checks), {*GATES, "control-plane", *features})
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        argv = checks["control-plane"]["argv"]
        self.assertIn("discover", argv)
        self.assertEqual(argv[argv.index("-s") + 1], "dev-tools/helpers/tests")
        self.assertEqual(argv[argv.index("-p") + 1], "test_control_plane*.py")
        patterns = [argv[at + 1] for at, value in enumerate(argv) if value == "-k"]
        self.assertEqual(set(patterns), {CONTROLLER, "test_control_plane_focused."})
        self.assertEqual(len(patterns), 2)
        node = checks["headless-external-client-node"]["argv"]
        for name in ("headless-automation-client.unit.test.ts", "retained-headless-automation.unit.test.ts", "original-headless-read-lifetime.unit.test.ts",
                     "frontier-assistant-controller.unit.test.ts", "bounded-frontier-assistant.service.unit.test.ts",
                     "original-model-invocation-scope.unit.test.ts", "original-headless-task-control-selection.unit.test.ts",
                     "headless-chat-task-controls.unit.test.ts", "headless-context-execution.unit.test.ts",
                     "headless-context-result-execution.unit.test.ts", "headless-model-download-host-review.unit.test.ts",
                     "headless-model-training-host-review.unit.test.ts", "headless-provided-dataset-execution.unit.test.ts",
                     "original-admitted-dataset-preparation.unit.test.ts", "original-dataset-preparation-application.unit.test.ts",
                     "ordinary-training-automation.unit.test.ts", "ordinary-model-validation-automation.unit.test.ts",
                     "ordinary-model-download-automation.unit.test.ts", "ordinary-model-direct-download-automation.unit.test.ts",
                     "ordinary-conversation-admission.unit.test.ts", "ordinary-context-generation-admission.unit.test.ts",
                     "ordinary-context-operation-admission.unit.test.ts", "ordinary-image-generation-admission.unit.test.ts",
                     "ordinary-dataset-preparation-admission.unit.test.ts"):
            self.assertTrue(any(value.endswith(name) for value in node))
        # An explicitly carried unfinished baseline is still verified in full.
        self.assertEqual(len(catalog.HEADLESS_EXTERNAL_CLIENT_CODE), 14)
        self.assertEqual(len([value for value in node if value.endswith(".test.ts")]), 29)
        self.assertTrue(set(catalog.HEADLESS_EXTERNAL_CLIENT_CODE).issubset(checks["headless-external-client-types"]["argv"]))
        self.assertEqual(set(catalog.HEADLESS_EXTERNAL_CLIENT_GUARDS), set(catalog.HEADLESS_EXTERNAL_CLIENT_CODE))
        for name, (expected, replacements) in catalog.HEADLESS_EXTERNAL_CLIENT_GUARDS.items():
            self.assertEqual(replacements, ())
            actual = hashlib.sha256((ROOT / name).read_text(encoding="utf-8").replace("\r\n", "\n").encode("utf-8")).hexdigest()
            self.assertEqual(expected, actual)

    def test_partial_mixed_and_explicit_generic_requests_keep_generic_controller(self):
        scope = list(catalog.HEADLESS_EXTERNAL_CLIENT_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + ["modules/hosts/shared/composition/ordinaryTrainingAutomation.ts"], GATES),
                                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_source_drift_and_each_missing_or_nonregular_support_file_cannot_narrow(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.HEADLESS_EXTERNAL_CLIENT_REQUIRED:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, path)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for name in catalog.HEADLESS_EXTERNAL_CLIENT_CODE:
                path = root / name
                original = path.read_bytes()
                try:
                    path.write_bytes(original + b"\n// unrelated source change\n")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"], name)
                finally:
                    path.write_bytes(original)
            for name in catalog.HEADLESS_EXTERNAL_CLIENT_REQUIRED:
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
