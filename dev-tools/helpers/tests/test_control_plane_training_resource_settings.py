"""Resource preference work runs settings/policy/UI tests, never a model."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class TrainingResourceSettingsRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("control-plane",)):
        return {row["id"]: row for row in catalog.plan(self.root, list(paths), list(required), "a" * 64)["selected"]}

    def test_complete_scope_executes_settings_policy_shared_ui_and_types_without_models(self):
        rows = self.select(catalog.TRAINING_RESOURCE_SETTINGS_SCOPE, ("architecture", "headless-training-resource-settings-unit"))
        for name in ("headless-training-resource-settings-unit", "headless-training-resource-settings-types", "headless-training-resource-settings-ui"):
            self.assertIn(name, rows)
        for index in (3, 5, 7, 9, 10, 11):
            self.assertIn(catalog.TRAINING_RESOURCE_SETTINGS_REQUIRED[index], rows["headless-training-resource-settings-unit"]["argv"])
        self.assertIn(catalog.TRAINING_RESOURCE_SETTINGS_REQUIRED[8], rows["headless-training-resource-settings-ui"]["argv"])
        self.assertIn("test_control_plane_training_resource_settings.", rows["control-plane"]["argv"])
        for name in ("focused-tests", "headless-training-bounded-feature", "completion-all"):
            self.assertNotIn(name, rows)

    def test_unknown_incomplete_or_explicit_generic_scopes_preserve_fallback(self):
        scope = catalog.TRAINING_RESOURCE_SETTINGS_SCOPE
        for paths, requested in (([*scope, "modules/unknown.ts"], ("control-plane",)),
                (scope[1:], ("control-plane",)), (scope, ("control-plane", "focused-tests"))):
            rows = self.select(paths, requested)
            self.assertNotIn("test_control_plane_training_resource_settings.", rows["control-plane"]["argv"])
        rows = self.select([catalog.TRAINING_RESOURCE_SETTINGS_REQUIRED[1]], ("architecture",))
        self.assertIn("focused-tests", rows)
        self.assertNotIn("headless-training-resource-settings-unit", rows)

    def test_every_original_required_file_remains_mandatory(self):
        original = catalog._automatic_files_available
        for missing in set(catalog.TRAINING_RESOURCE_SETTINGS_REQUIRED + catalog.TRAINING_RESOURCE_SETTINGS_SCOPE):
            with self.subTest(missing=missing), patch.object(catalog, "_automatic_files_available",
                    side_effect=lambda root, check: False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                rows = self.select(catalog.TRAINING_RESOURCE_SETTINGS_SCOPE)
                self.assertNotIn("test_control_plane_training_resource_settings.", rows["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
