"""Explicit private staging uses original owner/host checks, not a real trial."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class ScopedTrainingStagingRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("architecture",)):
        return {row["id"]: row for row in catalog.plan(self.root, list(paths), list(required), "a" * 64)["selected"]}

    def test_exact_scope_selects_actual_staging_factory_ordinary_and_both_host_regressions(self):
        rows = self.select(catalog.TRAINING_STAGING_SCOPE, ("architecture", "headless-approved-training-owner-unit", "headless-training-host-review-unit"))
        for name in ("headless-approved-training-owner-unit", "headless-approved-training-owner-types",
                     "headless-training-host-review-unit", "headless-training-host-review-types",
                     "model-training-lifecycle-unit", "model-training-lifecycle-types"):
            self.assertIn(name, rows)
        self.assertIn(catalog.TRAINING_START_TEST, rows["headless-training-host-review-unit"]["argv"])
        for pattern in ("test_control_plane_training_scoped_staging.", "test_control_plane_headless_training_host_approval.",
                        "test_control_plane_headless_training_owner.", "test_control_plane_headless_training_trial.", "test_control_plane_focused."):
            self.assertIn(pattern, rows["control-plane"]["argv"])
        for name in ("focused-tests", "headless-training-bounded-feature", "headless-bounded-text-feature", "completion-all"):
            self.assertNotIn(name, rows)

    def test_unknown_incomplete_and_explicit_generic_scope_cannot_select_the_new_controller_filter(self):
        scope = catalog.TRAINING_STAGING_SCOPE
        for paths, required in (([*scope, "modules/unknown.ts"], ("architecture",)),
                                (scope[1:], ("architecture",)), (scope, ("focused-tests",))):
            rows = self.select(paths, required)
            self.assertNotIn("test_control_plane_training_scoped_staging.", rows["control-plane"]["argv"])

    def test_unavailable_original_owner_host_or_controller_preserves_unnarrowed_checks(self):
        original = catalog._automatic_files_available
        support = (*catalog.TRAINING_HOST_REVIEW_CODE, *catalog.TRAINING_HOST_REVIEW_TESTS,
            *catalog.PUBLISHED_FORM_CHECKS["headless-approved-training-owner-unit"]["automatic_required_files"],
            *catalog.PUBLISHED_FORM_CHECKS["model-training-lifecycle-unit"]["automatic_required_files"], catalog.TRAINING_STAGING_CONTROLLER)
        for missing in set(support):
            with self.subTest(missing=missing), patch.object(catalog, "_automatic_files_available",
                    side_effect=lambda root, check: False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                rows = self.select(catalog.TRAINING_STAGING_SCOPE)
                self.assertNotIn("test_control_plane_training_scoped_staging.", rows["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
