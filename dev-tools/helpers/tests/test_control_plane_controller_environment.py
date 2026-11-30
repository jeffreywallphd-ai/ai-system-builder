"""Nested test environment repair keeps whole checks and conservative fallback."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "dev-tools/helpers"))
from control_plane import catalog


class ControllerEnvironmentRoutingTests(unittest.TestCase):
    def selected(self, paths, required=()):
        checks = ["documentation", "scoped-roadmaps-view", *required]
        return {row["id"]: row for row in catalog.plan(ROOT, paths, checks, "a" * 64)["selected"]}

    def test_exact_scope_runs_complete_causal_tests_and_all_existing_dom_cases(self):
        rows = self.selected(list(catalog.CONTROLLER_ENVIRONMENT_SCOPE))
        self.assertNotIn("focused-tests", rows)
        self.assertNotIn("review-site", rows)
        self.assertEqual(rows["controller-environment-unit"]["argv"], ["node", "--test", "--", catalog.CONTROLLER_ENVIRONMENT_SCOPE[2]])
        self.assertEqual(rows["controller-environment-unit"]["timeout"], 120)
        self.assertIn("dev-tools/scripts/testing/control-plane-guard.unit.test.mjs", rows["scoped-roadmaps-view"]["argv"])
        self.assertIn("test_control_plane_controller_environment.", rows["control-plane"]["argv"])
        self.assertIn("test_control_plane_focused.", rows["control-plane"]["argv"])
        for row in rows.values():
            self.assertFalse(row["id"].startswith("completion-"))
            self.assertNotIn("--native-abi", row["argv"])
            self.assertNotIn("--native-feature-child", row["argv"])

    def test_each_environment_owner_selects_the_complete_causal_profile(self):
        for source in catalog.CONTROLLER_ENVIRONMENT_SCOPE[:3]:
            self.assertIn("controller-environment-unit", self.selected([source]), source)

    def test_unknown_mixed_and_explicit_generic_requests_keep_their_checks(self):
        full = list(catalog.CONTROLLER_ENVIRONMENT_SCOPE)
        for paths, required in ((full + ["modules/unknown.ts"], ()),
                (full, ("focused-tests",)), (full, ("control-plane",))):
            rows = self.selected(paths, required)
            if required != ("control-plane",):
                self.assertIn("focused-tests", rows)
            self.assertNotIn("-k", rows["control-plane"]["argv"])
        self.assertIn("review-site", self.selected(full, ("review-site",)))

    def test_every_causal_source_and_support_batch_is_required(self):
        required = catalog.CONTROLLER_ENVIRONMENT_SCOPE + catalog.CHECKPOINT_COPY_REQUIRED + (
            "dev-tools/helpers/tests/test_control_plane_checkpoint_copy.py", "dev-tools/helpers/tests/test_control_plane_focused.py")
        original = catalog._automatic_files_available
        for missing in dict.fromkeys(required):
            with patch.object(catalog, "_automatic_files_available", side_effect=lambda root, check:
                    False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                rows = self.selected(list(catalog.CONTROLLER_ENVIRONMENT_SCOPE))
            self.assertNotIn("controller-environment-unit", rows, missing)
            self.assertIn("focused-tests", rows, missing)
            self.assertNotIn("test_control_plane_controller_environment.", rows["control-plane"]["argv"], missing)


if __name__ == "__main__":
    unittest.main()
