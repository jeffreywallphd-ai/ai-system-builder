"""Finite Managed conversation software evidence never starts model qualification."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from control_plane.projection import project
from control_plane.records import Records
from control_plane.supporting_work import load_support_registry
from control_plane.user_presentation import user_project


class ManagedConversationRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, requested=("control-plane",)):
        return {row["id"]: row for row in catalog.plan(self.root, list(paths), list(requested), "a" * 64)["selected"]}

    def test_original_port_root_transports_types_and_server_build_are_executed(self):
        rows = self.select(catalog.MANAGED_CONVERSATION_SCOPE, ("architecture", "headless-managed-conversation-unit"))
        for name in ("unit", "root-runtime", "types", "mcp-types", "server-build"):
            self.assertIn("headless-managed-conversation-" + name, rows)
        for path in catalog.MANAGED_CONVERSATION_NODE_TESTS:
            self.assertIn(path, rows["headless-managed-conversation-unit"]["argv"])
        for path in catalog.MANAGED_CONVERSATION_UI_TESTS:
            self.assertIn(path, rows["headless-managed-conversation-root-runtime"]["argv"])
        for path in catalog.MANAGED_CONVERSATION_CODE:
            name = "mcp-types" if path.endswith(".mts") else "types"
            self.assertIn(path, rows["headless-managed-conversation-" + name]["argv"])
        self.assertIn("test_control_plane_conversations_managed.", rows["control-plane"]["argv"])
        self.assertIn("test_control_plane_focused.", rows["control-plane"]["argv"])
        for check in ("focused-tests", "completion-all", "completion-standardande2e",
                      "headless-training-bounded-feature", "headless-bounded-text-feature"):
            self.assertNotIn(check, rows)

    def test_unknown_explicit_generic_and_incomplete_scopes_keep_controller_fallback(self):
        scope = catalog.MANAGED_CONVERSATION_SCOPE
        self.assertIn("focused-tests", self.select([*scope, "modules/unrelated-unknown.ts"]))
        explicit = self.select(scope, ("control-plane", "focused-tests"))
        self.assertIn("focused-tests", explicit)
        self.assertNotIn("test_control_plane_conversations_managed.", explicit["control-plane"]["argv"])
        for missing in ("modules/hosts/server/composition/composeManagedHeadlessConversation.ts",
                        "modules/hosts/server/composition/composeServerHost.ts"):
            self.assertNotIn("test_control_plane_conversations_managed.",
                             self.select([p for p in scope if p != missing])["control-plane"]["argv"])
        self.assertNotIn("test_control_plane_conversations_managed.",
                         self.select(["dev-tools/helpers/control_plane/catalog.py"])["control-plane"]["argv"])

    def test_every_required_file_in_every_bounded_batch_is_checked(self):
        original = catalog._automatic_files_available
        for missing in catalog.MANAGED_CONVERSATION_REQUIRED:
            with self.subTest(missing=missing), patch.object(catalog, "_automatic_files_available",
                side_effect=lambda root, check: False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                rows = self.select(catalog.MANAGED_CONVERSATION_SCOPE)
                self.assertNotIn("headless-managed-conversation-unit", rows)
                self.assertIn("focused-tests", rows)
                self.assertNotIn("test_control_plane_conversations_managed.", rows["control-plane"]["argv"])

    def test_completed_key_component_keeps_exact_proof_and_bounded_plain_copy_views(self):
        registry = load_support_registry(self.root)
        rows = [row for row in registry["links"] if row.get("work_id") == "headless-managed-message-key-20261128-r1"]
        self.assertEqual(len(rows), 3)
        for row in rows:
            self.assertEqual(row["receipt_digest"], "96977684a7738b5792c3e0a79e145cebe9c714c2463b6ec0e7544d9d32cbb70c")
            self.assertEqual(row["review_digest"], "48cd21dc5fc57654898752dcd943dca4c51e48bfbe83f9b15d3e4b2a67c2f1c2")
        page = {"view": "roadmaps", "page": 1, "roadmap": "headless-skills-ui-takeover"}
        with patch.object(Records, "load", return_value=Records.empty()):
            technical = project(self.root, page=page)
            user = user_project(self.root, page=page)
        self.assertEqual(technical["diagnostics"], [])
        self.assertEqual(user["diagnostics"], [])
        self.assertEqual(len(user["roadmaps"]), 1)


if __name__ == "__main__":
    unittest.main()
