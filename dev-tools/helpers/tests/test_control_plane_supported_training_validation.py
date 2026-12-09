"""Original normal Context admission registration stays source-complete and focused."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_supported_training_validation"


def selected(paths=None, required=GATES, root=ROOT):
    paths = list(catalog.SUPPORTED_TRAINING_VALIDATION_SCOPE if paths is None else paths)
    return {row["id"]: row for row in catalog.plan(root, paths, required, "a" * 64)["selected"]}


class SupportedTrainingValidationRoutingTests(unittest.TestCase):
    def test_exact_registration_scope_covers_original_desktop_managed_and_existing_context_owners(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", "supported-training-validation-node", "supported-training-validation-types", "supported-training-validation-server-build", "supported-training-validation-public"})
        self.assertEqual(len(catalog.SUPPORTED_TRAINING_VALIDATION_SCOPE), 8)
        self.assertEqual(len(catalog.SUPPORTED_TRAINING_VALIDATION_NODE_TESTS), 15)
        self.assertEqual(checks["supported-training-validation-server-build"]["argv"][-2:], ["-p", "apps/server/tsconfig.json"])
        self.assertEqual(checks["supported-training-validation-public"]["argv"][-4:], ["dev-tools/helpers/run_vitest_checks.mjs", "--", "modules/hosts/server/composition/tests/managed-original-model-download-public.unit.test.ts", "modules/hosts/server/composition/tests/managed-headless-training-public.unit.test.ts"])
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        self.assertIn("--strict", checks["supported-training-validation-types"]["argv"])
        for name in catalog.SUPPORTED_TRAINING_VALIDATION_NODE_TESTS:
            self.assertIn(name, checks["supported-training-validation-node"]["argv"])
        for name in catalog.SUPPORTED_TRAINING_VALIDATION_SCOPE:
            if name.endswith(".ts"):
                self.assertIn(name, checks["supported-training-validation-types"]["argv"])

    def test_partial_mixed_and_explicit_broad_changes_keep_normal_controller(self):
        scope = list(catalog.SUPPORTED_TRAINING_VALIDATION_SCOPE)
        for paths, gates in [(scope[:-1], GATES), (scope + ["apps/server/src/server.ts"], GATES),
                             (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, gates)["control-plane"]["argv"])

    def test_complete_regular_support_sources_are_required(self):
        parent = ROOT / ".local-codex/t"
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.SUPPORTED_TRAINING_VALIDATION_REQUIRED:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, path)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            required = catalog.SUPPORTED_TRAINING_VALIDATION_REQUIRED
            names = list(dict.fromkeys((*catalog.SUPPORTED_TRAINING_VALIDATION_SCOPE, *required[::16], required[-1])))
            for name in names:
                path = root / name
                original = path.read_bytes()
                path.unlink()
                try:
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"])
                finally:
                    path.write_bytes(original)
            path = root / required[-1]
            original = path.read_bytes()
            path.unlink()
            path.mkdir()
            try:
                try:
                    checks = selected(root=root)
                except OSError:
                    checks = None  # Refusing nonregular support is fail-closed.
                if checks is not None:
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
            finally:
                path.rmdir()
                path.write_bytes(original)


if __name__ == "__main__":
    unittest.main()
