"""Resource consent runs codecs/application/UI regressions, not models."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class TrainingResourceApprovalRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("control-plane",)):
        return {row["id"]: row for row in catalog.plan(self.root, list(paths), list(required), "a" * 64)["selected"]}

    def test_complete_scope_runs_every_original_codec_application_and_ui_file(self):
        rows = self.select(catalog.TRAINING_RESOURCE_APPROVAL_SCOPE, ("architecture", "headless-training-resource-approval-unit"))
        for name in ("headless-training-resource-approval-unit", "headless-training-resource-approval-types"):
            self.assertIn(name, rows)
        for path in catalog.TRAINING_RESOURCE_APPROVAL_TESTS:
            self.assertIn(path, rows["headless-training-resource-approval-unit"]["argv"])
            self.assertIn(path, rows["headless-training-resource-approval-types"]["argv"])
        self.assertIn("test_control_plane_training_resource_approval.", rows["control-plane"]["argv"])
        self.assertNotIn("focused-tests", rows)
        for name in ("headless-training-bounded-feature", "completion-all", "completion-standardande2e"):
            self.assertNotIn(name, rows)

    def test_unknown_incomplete_explicit_generic_and_barrel_scopes_keep_fallback(self):
        scope = catalog.TRAINING_RESOURCE_APPROVAL_SCOPE
        for paths, requested in (([*scope, "modules/unknown.ts"], ("control-plane",)),
                (scope[1:], ("control-plane",)), (scope, ("control-plane", "focused-tests"))):
            rows = self.select(paths, requested)
            self.assertNotIn("test_control_plane_training_resource_approval.", rows["control-plane"]["argv"])
        rows = self.select(["modules/contracts/headless/index.ts"], ("architecture",))
        self.assertIn("managed-workflow-transport-unit", rows)
        self.assertNotIn("headless-training-resource-approval-unit", rows)
        self.assertIn("focused-tests", self.select([*scope, "modules/unknown.ts"]))

    def test_every_finite_batch_and_required_support_file_remains_mandatory(self):
        original = catalog._automatic_files_available
        for missing in set(catalog.TRAINING_RESOURCE_APPROVAL_REQUIRED + catalog.TRAINING_RESOURCE_APPROVAL_SCOPE):
            with self.subTest(missing=missing), patch.object(catalog, "_automatic_files_available",
                    side_effect=lambda root, check: False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                rows = self.select(catalog.TRAINING_RESOURCE_APPROVAL_SCOPE)
                self.assertNotIn("test_control_plane_training_resource_approval.", rows["control-plane"]["argv"])
                if missing in catalog.TRAINING_RESOURCE_APPROVAL_REQUIRED:
                    self.assertNotIn("headless-training-resource-approval-unit", rows)


if __name__ == "__main__":
    unittest.main()
