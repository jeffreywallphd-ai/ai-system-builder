"""Approved-step timing checks cover only the actual changed transports."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class PlanStepStartupProfileTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("control-plane",)):
        return {row["id"]: row for row in catalog.plan(self.root, list(paths), list(required), "a" * 64)["selected"]}

    def test_complete_scope_selects_real_transport_tests_types_and_server_build_without_a_model(self):
        rows = self.select(catalog.PLAN_STEP_STARTUP_SCOPE, ("architecture", "headless-plan-step-startup-unit"))
        for name in ("headless-plan-step-startup-unit", "headless-plan-step-startup-types",
                "headless-plan-step-startup-mcp-types", "headless-plan-step-startup-server-build"):
            self.assertIn(name, rows)
        for name in catalog.PLAN_STEP_STARTUP_TESTS:
            self.assertIn(name, rows["headless-plan-step-startup-unit"]["argv"])
            self.assertNotIn(name, rows["headless-plan-step-startup-types"]["argv"])
        for name in catalog.PLAN_STEP_STARTUP_CODE:
            if name.endswith(".ts"):
                self.assertIn(name, rows["headless-plan-step-startup-types"]["argv"])
        self.assertIn("test_control_plane_plan_step_startup.", rows["control-plane"]["argv"])
        for name in ("focused-tests", "headless-public-model-host-desktop", "headless-training-bounded-feature",
                "completion-all", "completion-standardande2e", "headless-managed-conversation-unit", "headless-desktop-pinned-mcp"):
            self.assertNotIn(name, rows)

    def test_unknown_paths_explicit_generic_and_partial_controller_changes_keep_fallback(self):
        scope = catalog.PLAN_STEP_STARTUP_SCOPE
        self.assertIn("focused-tests", self.select([*scope, "modules/unrelated-source.ts"]))
        self.assertIn("focused-tests", self.select(scope, ("control-plane", "focused-tests")))
        self.assertIn("headless-desktop-pinned-mcp", self.select(scope, ("control-plane", "headless-desktop-pinned-mcp")))
        self.assertNotIn("test_control_plane_plan_step_startup.", self.select(["dev-tools/helpers/control_plane/catalog.py"])["control-plane"]["argv"])

    def test_missing_actual_required_files_never_supply_narrow_coverage(self):
        original = catalog._automatic_files_available
        for missing in catalog.PLAN_STEP_STARTUP_REQUIRED:
            with self.subTest(missing=missing), patch.object(catalog, "_automatic_files_available",
                    side_effect=lambda root, check: False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                rows = self.select(catalog.PLAN_STEP_STARTUP_SCOPE)
                self.assertNotIn("headless-plan-step-startup-unit", rows)
                self.assertIn("focused-tests", rows)
                self.assertNotIn("test_control_plane_plan_step_startup.", rows["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
