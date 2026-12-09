"""Original Dataset application checks retain related policy and cleanup coverage."""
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
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_original_dataset_application"


def selected(paths=None, required=GATES, root=ROOT):
    paths = list(catalog.ORIGINAL_DATASET_APPLICATION_SCOPE if paths is None else paths)
    return {row["id"]: row for row in catalog.plan(root, paths, required, "a" * 64)["selected"]}


class OriginalDatasetApplicationRoutingTests(unittest.TestCase):
    def test_complete_application_policy_and_cleanup_cohort(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", "original-dataset-application-node", "original-dataset-application-types"})
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        tests = checks["original-dataset-application-node"]["argv"]
        for name in ("original-dataset-preparation-session.unit.test.ts", "original-dataset-preparation-application.unit.test.ts",
                     "prepare-training-dataset-local-admission.unit.test.ts", "prepare-training-dataset-quality-policy.unit.test.ts",
                     "prepare-training-dataset-source-isolation.integration.test.ts", "prepare-training-dataset-ocr-source.integration.test.ts",
                     "prepare-training-dataset-version-finalization.unit.test.ts", "prepare-training-dataset-from-artifacts.use-case.unit.test.ts",
                     "owned-task-reconciler.service.unit.test.ts", "dataset-version-finalization.service.unit.test.ts",
                     "dataset-version-documentation.service.unit.test.ts"):
            self.assertTrue(any(path.endswith("/" + name) for path in tests), name)
        self.assertIn("--strict", checks["original-dataset-application-types"]["argv"])
        self.assertIn("modules/application/use-cases/tests/prepare-training-dataset-from-artifacts.use-case-typecheck.unit.test.ts",
                      checks["original-dataset-application-types"]["argv"])

    def test_partial_mixed_and_explicit_broad_work_keep_normal_checks(self):
        scope = list(catalog.ORIGINAL_DATASET_APPLICATION_SCOPE)
        for paths, gates in [(scope[:-1], GATES), (scope + ["apps/server/src/server.ts"], GATES),
                             (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, gates)["control-plane"]["argv"])

    def test_missing_or_nonregular_support_refuses_narrowing(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.ORIGINAL_DATASET_APPLICATION_REQUIRED:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, path)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for name in catalog.ORIGINAL_DATASET_APPLICATION_REQUIRED:
                path = root / name
                original = path.read_bytes()
                path.unlink()
                try:
                    try:
                        checks = selected(root=root)
                    except (ControlError, OSError):
                        checks = None
                    if checks is not None:
                        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
                finally:
                    path.write_bytes(original)
            path = root / "dev-tools/helpers/tests/test_control_plane_focused.py"
            original = path.read_bytes()
            path.unlink()
            path.mkdir()
            try:
                try:
                    checks = selected(root=root)
                except OSError:
                    checks = None
                if checks is not None:
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
            finally:
                path.rmdir()
                path.write_bytes(original)


if __name__ == "__main__":
    unittest.main()
