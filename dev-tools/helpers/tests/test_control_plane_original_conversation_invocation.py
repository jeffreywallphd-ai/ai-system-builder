"""Original conversation lifetime registration stays source-complete and focused."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_original_conversation_invocation"


def selected(paths=None, required=GATES, root=ROOT):
    paths = list(catalog.ORIGINAL_CONVERSATION_INVOCATION_SCOPE if paths is None else paths)
    return {row["id"]: row for row in catalog.plan(root, paths, required, "a" * 64)["selected"]}


class OriginalConversationInvocationRoutingTests(unittest.TestCase):
    def test_exact_registration_scope_covers_original_and_default_conversation(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", "original-conversation-invocation-node", "original-conversation-invocation-types"})
        self.assertEqual(len(catalog.ORIGINAL_CONVERSATION_INVOCATION_SCOPE), 10)
        self.assertEqual(len(catalog.ORIGINAL_CONVERSATION_INVOCATION_NODE_TESTS), 8)
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        self.assertIn("--strict", checks["original-conversation-invocation-types"]["argv"])
        for name in catalog.ORIGINAL_CONVERSATION_INVOCATION_NODE_TESTS:
            self.assertIn(name, checks["original-conversation-invocation-node"]["argv"])
        for name in catalog.ORIGINAL_CONVERSATION_INVOCATION_SCOPE:
            if name.endswith(".ts"):
                self.assertIn(name, checks["original-conversation-invocation-types"]["argv"])

    def test_partial_mixed_and_explicit_broad_changes_keep_normal_controller(self):
        scope = list(catalog.ORIGINAL_CONVERSATION_INVOCATION_SCOPE)
        for paths, gates in [(scope[:-1], GATES), (scope + ["apps/server/src/server.ts"], GATES),
                             (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, gates)["control-plane"]["argv"])

    def test_complete_regular_support_sources_are_required(self):
        parent = ROOT / ".local-codex/t"
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.ORIGINAL_CONVERSATION_INVOCATION_REQUIRED:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, path)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            required = catalog.ORIGINAL_CONVERSATION_INVOCATION_REQUIRED
            names = list(dict.fromkeys((*catalog.ORIGINAL_CONVERSATION_INVOCATION_SCOPE, *required[::16], required[-1])))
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
