"""Exact validation-native cohort preserves original and whole parser tests."""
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
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_original_model_download_native"


def selected(paths=None, required=REQUIRED, root=ROOT):
    return {c["id"]: c for c in catalog.plan(root, list(catalog.ORIGINAL_MODEL_DOWNLOAD_NATIVE_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class OriginalModelDownloadNativeRoutingTests(unittest.TestCase):
    def test_exact_scope_preserves_three_native_families_and_whole_validation_file(self):
        checks = selected()
        self.assertEqual(set(checks), {*REQUIRED, "control-plane", "original-model-download-native-unit", "original-model-download-validation-regression"})
        self.assertEqual(checks["original-model-download-native-unit"]["argv"], [sys.executable, "-B", "-m", "unittest", "-v", *catalog.ORIGINAL_MODEL_DOWNLOAD_NATIVE_WORKERS, *catalog.ORIGINAL_MODEL_DOWNLOAD_PROGRESS_CHECKS])
        self.assertEqual(len(catalog.ORIGINAL_MODEL_DOWNLOAD_NATIVE_WORKERS), 7)
        self.assertEqual(len(catalog.ORIGINAL_MODEL_DOWNLOAD_PROGRESS_CHECKS), 6)
        self.assertEqual(len(catalog.ORIGINAL_MODEL_DOWNLOAD_NATIVE_SCOPE), 10)
        self.assertEqual(checks["original-model-download-validation-regression"]["argv"][-2:], ["--regression-test", "modules/adapters/runtime/python/worker/tests/test_model_validation.py"])
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        self.assertIn("dev-tools.helpers.tests.test_control_plane_focused", checks["control-plane"]["argv"])

    def test_partial_mixed_and_explicit_broad_scopes_keep_normal_controller(self):
        scope = list(catalog.ORIGINAL_MODEL_DOWNLOAD_NATIVE_SCOPE)
        for paths, required in ((scope[:-1], REQUIRED), (scope + ["modules/adapters/runtime/python/worker/tasks/model_source_transport.py"], REQUIRED), (scope, REQUIRED + ["focused-tests"]), (scope, REQUIRED + ["control-plane"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, required)["control-plane"]["argv"])

    def test_runtime_source_alone_does_not_select_this_exact_cohort(self):
        for name in catalog.ORIGINAL_MODEL_DOWNLOAD_NATIVE_SCOPE[:6] + catalog.ORIGINAL_MODEL_DOWNLOAD_NATIVE_SCOPE[9:]:
            self.assertNotIn("original-model-download-native-unit", selected([name]))

    def test_missing_or_nonregular_support_refuses_or_keeps_normal_coverage(self):
        parent = ROOT / ".local-codex/t"; parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            for name in catalog.ORIGINAL_MODEL_DOWNLOAD_NATIVE_REQUIRED:
                p = root / name; p.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(ROOT / name, p)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for name in catalog.ORIGINAL_MODEL_DOWNLOAD_NATIVE_REQUIRED:
                p = root / name; raw = p.read_bytes(); p.unlink()
                try:
                    try: checks = selected(root=root)
                    except (ControlError, OSError): continue
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
                finally: p.write_bytes(raw)
            p = root / catalog.ORIGINAL_MODEL_DOWNLOAD_NATIVE_REQUIRED[0]; raw = p.read_bytes(); p.unlink(); p.mkdir()
            try:
                try: checks = selected(root=root)
                except (ControlError, OSError): return
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
            finally: p.rmdir(); p.write_bytes(raw)


if __name__ == "__main__": unittest.main()
