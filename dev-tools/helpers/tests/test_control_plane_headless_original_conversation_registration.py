"""Original delegated conversation completion requires the complete guarded app/host cohort."""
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
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_headless_original_conversation_registration"

def selected(root=ROOT, paths=None, required=GATES):
    return {check["id"]: check for check in catalog.plan(root,
        list(catalog.HEADLESS_ORIGINAL_CONVERSATION_REGISTRATION_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}

class OriginalConversationRegistrationRoutingTests(unittest.TestCase):
    def test_complete_original_provided_scope_runs_actual_app_and_both_hosts(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", "headless-original-conversation-public", "headless-original-conversation-node",
            "headless-original-conversation-types", "headless-original-conversation-desktop-types", "headless-original-conversation-server-build"})
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        self.assertEqual(checks["headless-original-conversation-node"]["argv"][-len(catalog.HEADLESS_ORIGINAL_CONVERSATION_REGISTRATION_NODE):],
            list(catalog.HEADLESS_ORIGINAL_CONVERSATION_REGISTRATION_NODE))
        for fragment in ("original-delegated-conversation", "headless-original-conversation-registration", "conversation-turn-phase13",
                "conversational-execution-services", "headless-turn-reservation", "desktop-headless-conversation", "managed-headless-conversation",
                "ordinary-conversation-admission", "lazy-original-conversation", "original-conversation-invocation", "original-conversation-retention",
                "original-model-invocation-scope", "durable-automation-admission"):
            self.assertTrue(any(fragment in name for name in catalog.HEADLESS_ORIGINAL_CONVERSATION_REGISTRATION_NODE), fragment)
        self.assertIn("dev-tools/helpers/run_vitest_checks.mjs", checks["headless-original-conversation-public"]["argv"])
        self.assertIn("--strict", checks["headless-original-conversation-types"]["argv"])
        self.assertEqual(set(catalog.HEADLESS_ORIGINAL_CONVERSATION_REGISTRATION_GUARDS), {
            catalog.HEADLESS_ORIGINAL_CONVERSATION_REGISTRATION_SCOPE[i] for i in (0, 1, 2, 5, 6, 7)})
        self.assertIn("apps/desktop/tsconfig.desktop.json", checks["headless-original-conversation-desktop-types"]["argv"])
        self.assertIn("apps/server/tsconfig.json", checks["headless-original-conversation-server-build"]["argv"])

    def test_partial_mixed_and_explicit_generic_work_keeps_broad_checks(self):
        scope = list(catalog.HEADLESS_ORIGINAL_CONVERSATION_REGISTRATION_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + ["apps/desktop/src/main.ts"], GATES),
                                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_unrelated_original_edits_and_missing_or_nonregular_support_cannot_narrow(self):
        parent = ROOT / ".local-codex/t"; parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory); self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.HEADLESS_ORIGINAL_CONVERSATION_REGISTRATION_REQUIRED:
                path = root / name; path.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(ROOT / name, path)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for name in catalog.HEADLESS_ORIGINAL_CONVERSATION_REGISTRATION_GUARDS:
                path = root / name; original = path.read_bytes()
                try:
                    path.write_bytes(original + b"\n// unrelated producer edit\n")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"])
                finally: path.write_bytes(original)
            for name in catalog.HEADLESS_ORIGINAL_CONVERSATION_REGISTRATION_REQUIRED:
                path = root / name; original = path.read_bytes(); path.unlink()
                try:
                    for directory_instead in (False, True):
                        if directory_instead: path.mkdir()
                        try:
                            try: checks = selected(root=root)
                            except (ControlError, OSError): checks = None
                            if checks is not None: self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"], name)
                        finally:
                            if directory_instead: path.rmdir()
                finally: path.write_bytes(original)

if __name__ == "__main__": unittest.main()
