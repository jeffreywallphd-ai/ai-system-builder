"""Public training is feature-scoped software verification, never model scoring."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class DesktopTrainingPublicRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, requested=("control-plane",)):
        return {row["id"]: row for row in catalog.plan(self.root, list(paths), list(requested), "a" * 64)["selected"]}

    def test_public_scope_selects_real_root_sdk_contracts_and_original_compatibility(self):
        rows = self.select(catalog.TRAINING_PUBLIC_DESKTOP_SCOPE, ("architecture", "headless-training-public-desktop-unit"))
        for name in ("headless-training-public-desktop-unit", "headless-training-public-desktop-ui", "headless-training-public-desktop-types"):
            self.assertIn(name, rows)
        for path in catalog.TRAINING_PUBLIC_DESKTOP_NODE_TESTS:
            self.assertIn(path, rows["headless-training-public-desktop-unit"]["argv"])
            self.assertIn(path, rows["headless-training-public-desktop-types"]["argv"])
        for path in catalog.TRAINING_PUBLIC_DESKTOP_UI_TESTS:
            self.assertIn(path, rows["headless-training-public-desktop-ui"]["argv"])
        self.assertIn("test_control_plane_training_public_desktop.", rows["control-plane"]["argv"])
        self.assertNotIn("focused-tests", rows)
        self.assertNotIn("completion-all", rows)
        self.assertNotIn("headless-training-bounded-feature", rows)
        for path in catalog.TRAINING_PUBLIC_DESKTOP_CODE:
            types = "headless-training-public-desktop-mcp-types" if path.endswith(".mts") else "headless-training-public-desktop-types"
            self.assertIn(path, rows[types]["argv"])
        self.assertIn("headless-desktop-pinned-mcp", rows, "Legacy protocol fixtures still execute through their established profile.")

    def test_unknown_paths_explicit_generic_and_unrelated_edits_keep_fallback(self):
        scope = catalog.TRAINING_PUBLIC_DESKTOP_SCOPE
        self.assertIn("focused-tests", self.select([*scope, "modules/unrelated-new.ts"]))
        self.assertIn("focused-tests", self.select(scope, ("control-plane", "focused-tests")))
        for paths in (["dev-tools/helpers/control_plane/catalog.py"], [*scope, "modules/unrelated-new.ts"]):
            self.assertNotIn("test_control_plane_training_public_desktop.", self.select(paths)["control-plane"]["argv"])

    def test_every_required_finite_batch_is_checked_and_missing_support_has_no_special_routing(self):
        original = catalog._automatic_files_available
        for missing in set(catalog.TRAINING_PUBLIC_DESKTOP_REQUIRED):
            with self.subTest(missing=missing), patch.object(catalog, "_automatic_files_available",
                side_effect=lambda root, check: False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                rows = self.select(catalog.TRAINING_PUBLIC_DESKTOP_SCOPE)
                self.assertNotIn("headless-training-public-desktop-unit", rows)
                self.assertNotIn("test_control_plane_training_public_desktop.", rows["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
