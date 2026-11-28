"""Bounded-only boot checks run actual inert owners, never a real model trial."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class SelectiveStartupRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    unit = "headless-training-selective-startup-unit"
    types = "headless-training-selective-startup-types"

    def select(self, paths, required=("architecture",)):
        return {row["id"]: row for row in catalog.plan(self.root, list(paths), list(required), "a" * 64)["selected"]}

    def test_complete_known_scope_runs_ordinary_start_original_sessions_and_strict_types(self):
        rows = self.select(catalog.SELECTIVE_STARTUP_SCOPE)
        for name in (self.unit, self.types, "headless-training-runtime-unit", "headless-training-runtime-types"):
            self.assertIn(name, rows)
        for path in catalog.SELECTIVE_STARTUP_TESTS:
            self.assertIn(path, rows[self.unit]["argv"])
        for path in catalog.SELECTIVE_STARTUP_TYPES:
            self.assertIn(path, rows[self.types]["argv"])
        self.assertIn("--strict", rows[self.types]["argv"])
        for name in ("focused-tests", "headless-training-bounded-feature", "completion-all", "completion-standardande2e"):
            self.assertNotIn(name, rows)
        for pattern in ("test_control_plane_training_selective_startup.", "test_control_plane_headless_training_runtime.",
                        "test_control_plane_supporting_work.", "test_control_plane_support_registry.", "test_control_plane_focused."):
            self.assertIn(pattern, rows["control-plane"]["argv"])

    def test_shared_unknown_incomplete_and_explicit_generic_changes_keep_conservative_routing(self):
        for path in catalog.SELECTIVE_STARTUP_REQUIRED:
            self.assertNotIn(self.unit, self.select([path]))
        scope = catalog.SELECTIVE_STARTUP_SCOPE
        for paths, required in (([*scope, "modules/unknown.ts"], ("architecture",)),
                                (scope, ("focused-tests",)), (scope[1:], ("architecture",))):
            rows = self.select(paths, required)
            self.assertNotIn(self.unit, rows)
            self.assertNotIn("test_control_plane_training_selective_startup.", rows["control-plane"]["argv"])

    def test_unavailable_support_cannot_select_the_profile_or_narrow_controller(self):
        original = catalog._automatic_files_available
        support = (*catalog.SELECTIVE_STARTUP_REQUIRED, catalog.SELECTIVE_STARTUP_CONTROLLER,
            *catalog.PUBLISHED_FORM_CHECKS["headless-training-runtime-unit"]["automatic_required_files"])
        for missing in set(support):
            with self.subTest(missing=missing), patch.object(catalog, "_automatic_files_available",
                    side_effect=lambda root, check: False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                rows = self.select(catalog.SELECTIVE_STARTUP_SCOPE)
                self.assertNotIn(self.unit, rows); self.assertNotIn(self.types, rows)
                self.assertNotIn("test_control_plane_training_selective_startup.", rows["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
