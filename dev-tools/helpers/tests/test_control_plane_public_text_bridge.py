"""Public conversation preparation stays inert and retains unknown-path coverage."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

HELPERS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HELPERS))
from control_plane import catalog

ROOT = HELPERS.parents[1]


class PublicTextBridgeRoutingTests(unittest.TestCase):
    def plan(self, paths, required=("control-plane",)):
        return {row["id"]: row for row in catalog.plan(ROOT, list(paths), list(required), "a" * 64)["selected"]}

    def test_complete_scope_selects_inert_unit_types_and_related_controller_only(self):
        rows = self.plan(catalog.PUBLIC_TEXT_BRIDGE_SCOPE, ("architecture",))
        self.assertEqual(rows["headless-public-text-bridge-unit"]["argv"][-1], catalog.PUBLIC_TEXT_BRIDGE_TEST)
        self.assertIn("headless-public-text-bridge-types", rows)
        self.assertNotIn("focused-tests", rows)
        self.assertIn("test_control_plane_public_text_bridge.", rows["control-plane"]["argv"])
        self.assertNotIn("headless-bounded-text-feature", rows)
        self.assertFalse(any(name.startswith(("completion-", "headless-public-model-managed-"))
            and name not in {"headless-public-model-managed-unit"} for name in rows))
        self.assertLessEqual(len(catalog.PUBLIC_TEXT_BRIDGE_REQUIRED), 16)

    def test_source_alone_keeps_units_but_not_complete_scope_controller_shortcut(self):
        rows = self.plan([catalog.PUBLIC_TEXT_BRIDGE_CODE])
        self.assertIn("headless-public-text-bridge-unit", rows)
        self.assertNotIn("test_control_plane_public_text_bridge.", rows["control-plane"]["argv"])

    def test_unknown_mixed_and_explicit_generic_paths_preserve_fallback(self):
        for paths, required in [(list(catalog.PUBLIC_TEXT_BRIDGE_SCOPE) + ["modules/unrelated.ts"], ("control-plane",)),
                (catalog.PUBLIC_TEXT_BRIDGE_SCOPE, ("control-plane", "focused-tests"))]:
            with self.subTest(required=required):
                rows = self.plan(paths, required)
                self.assertIn("focused-tests", rows)
                self.assertNotIn("test_control_plane_public_text_bridge.", rows["control-plane"]["argv"])

    def test_missing_support_and_empty_scope_never_auto_start_the_bridge(self):
        with patch.object(catalog, "_automatic_files_available", return_value=False):
            rows = self.plan(catalog.PUBLIC_TEXT_BRIDGE_SCOPE)
        self.assertNotIn("headless-public-text-bridge-unit", rows)
        self.assertIn("focused-tests", rows)
        self.assertNotIn("test_control_plane_public_text_bridge.", rows["control-plane"]["argv"])
        self.assertNotIn("headless-public-text-bridge-unit", self.plan([]))


if __name__ == "__main__": unittest.main()
