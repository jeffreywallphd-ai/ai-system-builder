"""Original Context lifetime registration stays source-complete and focused."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_context_start_invocation"


def selected(paths=None, required=GATES, root=ROOT):
    paths = list(catalog.CONTEXT_START_INVOCATION_SCOPE if paths is None else paths)
    return {row["id"]: row for row in catalog.plan(root, paths, required, "a" * 64)["selected"]}


class ContextStartInvocationRoutingTests(unittest.TestCase):
    def test_exact_registration_scope_covers_actual_validation_and_default_training(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", "context-start-invocation-node", "context-start-invocation-types"})
        self.assertEqual(len(catalog.CONTEXT_START_INVOCATION_SCOPE), 9)
        self.assertEqual(len(catalog.CONTEXT_START_INVOCATION_NODE_TESTS), 5)
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        self.assertIn("--strict", checks["context-start-invocation-types"]["argv"])
        self.assertEqual(len(catalog.CONTEXT_START_INVOCATION_RUNTIME_ONLY), 2)
        for name in catalog.CONTEXT_START_INVOCATION_RUNTIME_ONLY:
            self.assertIn(name, checks["context-start-invocation-node"]["argv"])
            self.assertNotIn(name, checks["context-start-invocation-types"]["argv"])
            self.assertIn(name, catalog.CONTEXT_START_INVOCATION_REQUIRED)
        for name in catalog.CONTEXT_START_INVOCATION_NODE_TESTS:
            self.assertIn(name, checks["context-start-invocation-node"]["argv"])
        for name in catalog.CONTEXT_START_INVOCATION_SCOPE:
            if name.endswith(".ts"):
                self.assertIn(name, checks["context-start-invocation-types"]["argv"])

    def test_partial_mixed_and_explicit_broad_changes_keep_normal_controller(self):
        scope = list(catalog.CONTEXT_START_INVOCATION_SCOPE)
        for paths, gates in [(scope[:-1], GATES), (scope + ["apps/server/src/server.ts"], GATES),
                             (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, gates)["control-plane"]["argv"])

    def test_complete_regular_support_sources_are_required(self):
        parent = ROOT / ".local-codex/t"
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.CONTEXT_START_INVOCATION_REQUIRED:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, path)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            required = catalog.CONTEXT_START_INVOCATION_REQUIRED
            names = list(dict.fromkeys((*catalog.CONTEXT_START_INVOCATION_SCOPE, *required[::16], required[-1])))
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
