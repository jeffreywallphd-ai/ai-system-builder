"""Local configuration checks run real synthetic file adapters, never a model."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class LocalTrainingConfigurationRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("headless-training-runtime-unit", "control-plane")):
        return {row["id"]: row for row in catalog.plan(self.root, list(paths), list(required), "a" * 64)["selected"]}

    def test_complete_scope_runs_configuration_real_adapters_and_original_runtime_checks(self):
        rows = self.select(catalog.LOCAL_TRAINING_CONFIGURATION_SCOPE, ("architecture", "headless-training-local-configuration-unit", "headless-training-runtime-unit"))
        for name in ("headless-training-local-configuration-unit", "headless-training-local-configuration-types",
                     "headless-training-runtime-unit"):
            self.assertIn(name, rows)
        actual = rows["headless-training-local-configuration-unit"]["argv"]
        self.assertIn(catalog.LOCAL_TRAINING_CONFIGURATION_TEST, actual)
        self.assertIn(catalog.LOCAL_TRAINING_CONFIGURATION_ADAPTER_TEST, actual)
        for name in ("test_control_plane_training_local_configuration.", "test_control_plane_headless_training_runtime.",
                     "test_control_plane_focused."):
            self.assertIn(name, rows["control-plane"]["argv"])
        for name in ("focused-tests", "headless-training-bounded-feature", "headless-bounded-text-feature", "completion-all"):
            self.assertNotIn(name, rows)

    def test_missing_support_and_unknown_or_explicit_scope_keep_fallback(self):
        original = catalog._automatic_files_available
        required = catalog.LOCAL_TRAINING_CONFIGURATION_REQUIRED + catalog.LOCAL_TRAINING_CONFIGURATION_SCOPE
        for missing in set(required):
            with self.subTest(missing=missing), patch.object(catalog, "_automatic_files_available",
                    side_effect=lambda root, check: False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                rows = self.select(catalog.LOCAL_TRAINING_CONFIGURATION_SCOPE)
                self.assertNotIn("test_control_plane_training_local_configuration.", rows["control-plane"]["argv"])
        for paths, requested in (([*catalog.LOCAL_TRAINING_CONFIGURATION_SCOPE, "modules/unknown.ts"], ("control-plane",)),
                (catalog.LOCAL_TRAINING_CONFIGURATION_SCOPE[1:], ("control-plane",)),
                (catalog.LOCAL_TRAINING_CONFIGURATION_SCOPE, ("control-plane", "focused-tests"))):
            rows = self.select(paths, requested)
            self.assertNotIn("test_control_plane_training_local_configuration.", rows["control-plane"]["argv"])

    def test_shared_barrel_alone_cannot_replace_generic_behavioral_checks(self):
        rows = self.select([catalog.LOCAL_TRAINING_CONFIGURATION_REQUIRED[2]], ("architecture",))
        self.assertIn("focused-tests", rows)
        self.assertNotIn("headless-training-local-configuration-unit", rows)


if __name__ == "__main__":
    unittest.main()
