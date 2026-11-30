"""Public model driver preparation never selects actual inference/training."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class PublicModelHostProfileTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("control-plane",)):
        return {c["id"]: c for c in catalog.plan(self.root, list(paths), list(required), "a" * 64)["selected"]}

    def test_complete_scope_runs_inert_input_tests_types_and_guard_compatibility(self):
        rows = self.select(catalog.PUBLIC_MODEL_HOST_PROFILE_SCOPE, ("architecture",))
        self.assertIn("headless-public-model-host-inputs-unit", rows)
        self.assertIn("headless-public-model-host-types", rows)
        self.assertIn("headless-public-model-host-trial-unit", rows)
        for path in catalog.PUBLIC_MODEL_HOST_PROFILE_TESTS:
            self.assertIn(path, rows["headless-public-model-host-inputs-unit"]["argv"])
        for path in catalog.PUBLIC_MODEL_HOST_PROFILE_CODE + catalog.PUBLIC_MODEL_HOST_PROFILE_TESTS:
            self.assertIn(path, rows["headless-public-model-host-types"]["argv"])
        self.assertIn("test_control_plane_public_model_host_profile.", rows["control-plane"]["argv"])
        self.assertIn("test_control_plane_headless_training_trial.", rows["control-plane"]["argv"])
        for name in ("focused-tests", "headless-training-bounded-feature", "headless-bounded-text-feature", "completion-all", "completion-standardande2e"):
            self.assertNotIn(name, rows)
        self.assertNotIn("headless-public-model-host-desktop", rows)
        for number in range(1, 4): self.assertNotIn("headless-public-model-verification-" + str(number), rows)
        self.assertFalse(any("managed-public-training-feature.ts" in row["argv"]
            for name, row in rows.items() if name != "headless-public-model-host-types"))
        self.assertIn("headless-public-model-host-desktop", {c["id"] for c in catalog.definitions(self.root)})

    def test_unknown_explicit_generic_and_partial_controller_scopes_keep_fallback(self):
        scope = catalog.PUBLIC_MODEL_HOST_PROFILE_SCOPE
        self.assertIn("focused-tests", self.select([*scope, "modules/unknown-source.ts"]))
        explicit = self.select(scope, ("control-plane", "focused-tests"))
        self.assertIn("focused-tests", explicit)
        self.assertNotIn("test_control_plane_public_model_host_profile.", explicit["control-plane"]["argv"])
        self.assertNotIn("test_control_plane_public_model_host_profile.", self.select(["dev-tools/helpers/control_plane/catalog.py"])["control-plane"]["argv"])
        self.assertIn("focused-tests", self.select([*scope, "modules/unknown-source.ts"], ("architecture",)))
        self.assertNotIn("test_control_plane_public_model_host_profile.", self.select(["dev-tools/helpers/control_plane/catalog.py"], ("architecture",))["control-plane"]["argv"])

    def test_missing_required_file_retains_generic_coverage(self):
        original = catalog._automatic_files_available
        for missing in catalog.PUBLIC_MODEL_HOST_PROFILE_REQUIRED:
            with self.subTest(missing=missing), patch.object(catalog, "_automatic_files_available",
                side_effect=lambda root, check: False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                rows = self.select(catalog.PUBLIC_MODEL_HOST_PROFILE_SCOPE)
                self.assertNotIn("headless-public-model-host-inputs-unit", rows)
                self.assertIn("focused-tests", rows)
                self.assertNotIn("test_control_plane_public_model_host_profile.", rows["control-plane"]["argv"])

        for missing in catalog.PUBLIC_MODEL_HOST_PROFILE_REQUIRED:
            with self.subTest(missing=missing), patch.object(catalog, '_automatic_files_available', side_effect=lambda root, check: False if missing in check.get('automatic_required_files', ()) else original(root, check)):
                rows = self.select(catalog.PUBLIC_MODEL_HOST_PROFILE_SCOPE, required=('architecture',))
                self.assertNotIn('headless-public-model-host-inputs-unit', rows)
                self.assertIn('focused-tests', rows)
                self.assertNotIn('test_control_plane_public_model_host_profile.', rows['control-plane']['argv'])

    def test_exact_verification_pair_selects_inert_guard_and_bounded_controller_only(self):
        rows = self.select([catalog.PUBLIC_MODEL_VERIFICATION_GUARD, catalog.PUBLIC_MODEL_VERIFICATION_TEST], ("architecture",))
        self.assertIn("headless-public-model-verification-unit", rows)
        self.assertIn("test_control_plane_public_model_verification.", rows["control-plane"]["argv"])
        for number in range(1, 4): self.assertNotIn("headless-public-model-verification-" + str(number), rows)
        self.assertNotIn("test_control_plane_public_model_verification.", self.select([catalog.PUBLIC_MODEL_VERIFICATION_GUARD], ("control-plane",))["control-plane"]["argv"])
        automatic=self.select([catalog.PUBLIC_MODEL_VERIFICATION_GUARD],("architecture",))
        self.assertNotIn("control-plane",automatic)
        self.assertIn("headless-public-model-verification-unit",automatic)


if __name__ == "__main__":
    unittest.main()
