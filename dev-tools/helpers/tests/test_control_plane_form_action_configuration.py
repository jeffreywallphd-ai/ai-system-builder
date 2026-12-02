"""Shared Form policy uses a bounded related Node/UI/type cohort."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class FormActionConfigurationRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    identities = {"form-action-configuration-unit", "form-action-configuration-ui", "form-action-configuration-types"}

    def select(self, paths=None, required=("architecture",), root=None):
        return {row["id"]: row for row in catalog.plan(root or self.root,
            list(catalog.FORM_ACTION_CONFIGURATION_SCOPE if paths is None else paths), list(required), "c" * 64)["selected"]}

    def test_complete_scope_keeps_original_form_rules_native_ui_and_strict_types(self):
        checks = self.select()
        self.assertTrue(self.identities <= checks.keys())
        self.assertEqual(checks["form-action-configuration-unit"]["argv"][1:],
            ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.FORM_ACTION_CONFIGURATION_UNIT_TESTS])
        self.assertEqual(checks["form-action-configuration-ui"]["argv"][1:],
            ["dev-tools/helpers/run_vitest_checks.mjs", "--", catalog.FORM_ACTION_CONFIGURATION_UI_TEST])
        for name in catalog.FORM_ACTION_CONFIGURATION_CODE + catalog.FORM_ACTION_CONFIGURATION_OWNED_TESTS:
            self.assertIn(name, checks["form-action-configuration-types"]["argv"])
        self.assertIn("--strict", checks["form-action-configuration-types"]["argv"])
        self.assertEqual(checks["control-plane"]["argv"][1:],
            ["-B", "-m", "unittest", "dev-tools.helpers.tests.test_control_plane_form_action_configuration"])
        for identity in ("focused-tests", "completion-all", "completion-standardande2e", "headless-real-tiny-training-journey"):
            self.assertNotIn(identity, checks)

    def test_each_owned_source_and_new_test_selects_complete_feature_companions(self):
        for name in catalog.FORM_ACTION_CONFIGURATION_CODE + catalog.FORM_ACTION_CONFIGURATION_OWNED_TESTS:
            with self.subTest(name=name): self.assertTrue(self.identities <= self.select([name]).keys())

    def test_own_controller_keeps_product_checks_and_related_controller_coverage(self):
        checks = self.select([catalog.FORM_ACTION_CONFIGURATION_CONTROLLER])
        self.assertTrue(self.identities <= checks.keys())
        self.assertIn("dev-tools.helpers.tests.test_control_plane_form_action_configuration", checks["control-plane"]["argv"])

    def test_unknown_broader_and_explicit_generic_requests_preserve_original_fallback(self):
        for required in (("control-plane",), ("focused-tests",)):
            checks = self.select(required=required)
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
            if required == ("focused-tests",): self.assertIn("focused-tests", checks)
        checks = self.select([*catalog.FORM_ACTION_CONFIGURATION_SCOPE, "modules/ui/shared/system-builder/unrelated.ts"])
        self.assertIn("focused-tests", checks)
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
        self.assertNotIn("dev-tools.helpers.tests.test_control_plane_form_action_configuration", checks["control-plane"]["argv"])

    def test_missing_or_nonregular_required_support_refuses_closed_narrowing(self):
        with mock.patch.object(catalog, "_automatic_files_available", return_value=False):
            checks = self.select()
            self.assertNotIn("form-action-configuration-unit", checks)
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
        with tempfile.TemporaryDirectory(prefix="form-configuration-routing-") as directory:
            root = Path(directory).resolve()
            self.assertTrue(root.is_relative_to(Path(tempfile.gettempdir()).resolve()))
            for name in (*catalog.FORM_ACTION_CONFIGURATION_REQUIRED, "dev-tools/config/contributor-check-profiles.json",
                         "dev-tools/helpers/control_plane/catalog.py"):
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((self.root / name).read_bytes())
            missing = root / catalog.FORM_ACTION_CONFIGURATION_CODE[0]
            missing.unlink()
            for nonregular in (False, True):
                if nonregular: missing.mkdir()
                checks = self.select(root=root)
                self.assertNotIn("form-action-configuration-unit", checks)
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_types_and_ui_cannot_be_claimed_as_source_only_publication_or_model_qualification(self):
        checks = self.select([catalog.FORM_ACTION_CONFIGURATION_CODE[0]])
        self.assertTrue(self.identities <= checks.keys())
        self.assertNotIn("headless-system-design-public-save-unit", checks)
        self.assertNotIn("headless-conversation-design-unit", checks)
        self.assertNotIn("completion-all", checks)
        self.assertNotIn("headless-training-public-managed-ui", checks)


if __name__ == "__main__":
    unittest.main()
