"""Closed message-key software checks cannot select a physical model trial."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class MessageKeyRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, requested=("control-plane",)):
        return {row["id"]: row for row in catalog.plan(self.root, list(paths), list(requested), "a" * 64)["selected"]}

    def test_complete_software_scope_runs_all_key_settings_authorization_and_type_files(self):
        rows = self.select(catalog.MESSAGE_KEY_SCOPE, ("architecture", "headless-managed-message-key-unit"))
        self.assertIn("headless-managed-message-key-unit", rows)
        self.assertIn("headless-managed-message-key-types", rows)
        for path in catalog.MESSAGE_KEY_TESTS:
            self.assertIn(path, rows["headless-managed-message-key-unit"]["argv"])
            self.assertIn(path, rows["headless-managed-message-key-types"]["argv"])
        for path in catalog.MESSAGE_KEY_CODE:
            self.assertIn(path, rows["headless-managed-message-key-types"]["argv"])
        self.assertIn("test_control_plane_message_keys.", rows["control-plane"]["argv"])
        self.assertIn("test_control_plane_focused.", rows["control-plane"]["argv"])
        for check in ("focused-tests", "completion-all", "completion-standardande2e", "headless-training-bounded-feature", "headless-bounded-text-feature"):
            self.assertNotIn(check, rows)

    def test_unknown_explicit_generic_and_incomplete_controller_scopes_keep_fallback(self):
        scope = catalog.MESSAGE_KEY_SCOPE
        self.assertIn("focused-tests", self.select([*scope, "modules/unrelated-unknown.ts"]))
        explicit = self.select(scope, ("control-plane", "focused-tests"))
        self.assertIn("focused-tests", explicit)
        self.assertNotIn("test_control_plane_message_keys.", explicit["control-plane"]["argv"])
        for path in ("dev-tools/helpers/control_plane/catalog.py", "modules/hosts/server/composition/composeManagedMessageKeySettings.ts"):
            rows = self.select([p for p in scope if p != path])
            # Removing a core source cannot narrow the generic controller.
            if path.endswith("composeManagedMessageKeySettings.ts"):
                self.assertNotIn("test_control_plane_message_keys.", rows["control-plane"]["argv"])
        self.assertNotIn("test_control_plane_message_keys.", self.select(["dev-tools/helpers/control_plane/catalog.py"])["control-plane"]["argv"])

    def test_each_unavailable_required_file_disables_the_profile_and_focused_controller(self):
        original = catalog._automatic_files_available
        for missing in catalog.MESSAGE_KEY_REQUIRED:
            with self.subTest(missing=missing), patch.object(catalog, "_automatic_files_available",
                side_effect=lambda root, check: False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                rows = self.select(catalog.MESSAGE_KEY_SCOPE)
                self.assertNotIn("headless-managed-message-key-unit", rows)
                self.assertNotIn("headless-managed-message-key-types", rows)
                self.assertIn("focused-tests", rows)
                self.assertNotIn("test_control_plane_message_keys.", rows["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
