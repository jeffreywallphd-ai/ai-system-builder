"""Exact unactivated training lifetime cohort preserves whole original owner tests."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from control_plane.contracts import ControlError
ROOT = Path(__file__).resolve().parents[3]
REQUIRED = ["documentation", "agent-support", "architecture"]
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_original_training_lifetime"


def selected(paths=None, required=REQUIRED, root=ROOT):
    return {c["id"]: c for c in catalog.plan(root, list(catalog.ORIGINAL_TRAINING_LIFETIME_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class OriginalTrainingLifetimeRoutingTests(unittest.TestCase):
    def test_exact_scope_preserves_five_whole_owner_families(self):
        checks = selected()
        self.assertEqual(set(checks), {*REQUIRED, "control-plane", "original-training-lifetime-unit"})
        self.assertEqual(checks["original-training-lifetime-unit"]["argv"], [sys.executable, "-B", "-m", "unittest", "-v", *catalog.ORIGINAL_TRAINING_LIFETIME_WORKERS])
        self.assertEqual(len(catalog.ORIGINAL_TRAINING_LIFETIME_WORKERS), 5)
        self.assertEqual(len(catalog.ORIGINAL_TRAINING_LIFETIME_SCOPE), 8)
        self.assertEqual(checks["control-plane"]["argv"], [sys.executable, "-B", "-m", "unittest", *catalog.ORIGINAL_TRAINING_LIFETIME_CONTROLLERS])

    def test_partial_mixed_and_explicit_broad_scopes_keep_normal_controller(self):
        scope = list(catalog.ORIGINAL_TRAINING_LIFETIME_SCOPE)
        for paths, required in ((scope[:-1], REQUIRED), (scope + ["modules/adapters/runtime/python/worker/tasks/model_source_transport.py"], REQUIRED), (scope, REQUIRED + ["focused-tests"]), (scope, REQUIRED + ["control-plane"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, required)["control-plane"]["argv"])

    def test_runtime_source_alone_does_not_select_this_exact_cohort(self):
        for name in catalog.ORIGINAL_TRAINING_LIFETIME_SCOPE[:6] + catalog.ORIGINAL_TRAINING_LIFETIME_SCOPE[7:]:
            self.assertNotIn("original-training-lifetime-unit", selected([name]))

    def test_controller_alone_keeps_native_tests_and_normal_controller(self):
        checks = selected([catalog.ORIGINAL_TRAINING_LIFETIME_SCOPE[6]])
        self.assertIn("original-training-lifetime-unit", checks)
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_missing_or_nonregular_support_refuses_or_keeps_normal_coverage(self):
        parent = ROOT / ".local-codex/t"; parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            for name in catalog.ORIGINAL_TRAINING_LIFETIME_REQUIRED:
                p = root / name; p.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(ROOT / name, p)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for name in catalog.ORIGINAL_TRAINING_LIFETIME_REQUIRED:
                p = root / name; raw = p.read_bytes(); p.unlink()
                try:
                    try: checks = selected(root=root)
                    except (ControlError, OSError): continue
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
                finally: p.write_bytes(raw)
            p = root / catalog.ORIGINAL_TRAINING_LIFETIME_REQUIRED[0]; raw = p.read_bytes(); p.unlink(); p.mkdir()
            try:
                try: checks = selected(root=root)
                except (ControlError, OSError): return
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
            finally: p.rmdir(); p.write_bytes(raw)


if __name__ == "__main__": unittest.main()
