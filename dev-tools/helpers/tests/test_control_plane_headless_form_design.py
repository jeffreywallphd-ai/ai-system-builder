"""Closed Form design work preserves original owners and conservative fallback."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class HeadlessFormDesignRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    identities = {"headless-form-design-" + name for name in (
        "unit", "types", "mcp-types", "server-build", "thin-types", "thin-build")}

    def select(self, paths=None, required=("architecture",), root=None):
        return {row["id"]: row for row in catalog.plan(root or self.root,
            list(catalog.HEADLESS_FORM_DESIGN_SCOPE if paths is None else paths), list(required), "f" * 64)["selected"]}

    def test_complete_scope_keeps_exact_public_form_and_related_regressions(self):
        checks = self.select()
        self.assertTrue(self.identities <= checks.keys())
        self.assertEqual(checks["headless-form-design-unit"]["argv"][1:],
            ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.HEADLESS_FORM_DESIGN_TESTS])
        self.assertIn("modules/hosts/shared/composition/tests/headless-conversation-design-public.unit.test.ts", checks["headless-form-design-unit"]["argv"])
        for name in catalog.HEADLESS_FORM_DESIGN_NEW_TESTS:
            self.assertIn(name, checks["headless-form-design-types"]["argv"])
        for identity in ("headless-form-design-types", "headless-form-design-mcp-types"):
            self.assertIn("--strict", checks[identity]["argv"])
        self.assertIn("apps/server/tsconfig.json", checks["headless-form-design-server-build"]["argv"])
        self.assertIn("apps/thin-client/tsconfig.json", checks["headless-form-design-thin-types"]["argv"])
        self.assertEqual(checks["control-plane"]["argv"][1:], ["-B", "-m", "unittest", "dev-tools.helpers.tests.test_control_plane_headless_form_design"])
        for identity in ("focused-tests", "completion-all", "completion-standardande2e", "headless-real-tiny-training-journey"):
            self.assertNotIn(identity, checks)

    def test_sources_tests_fixture_and_own_controller_select_form_companions(self):
        for name in catalog.HEADLESS_FORM_DESIGN_CODE + catalog.HEADLESS_FORM_DESIGN_NEW_TESTS + (catalog.HEADLESS_FORM_DESIGN_CONTROLLER,):
            with self.subTest(name=name): self.assertTrue(self.identities <= self.select([name]).keys())

    def test_explicit_generic_and_unknown_broader_work_keeps_original_fallback(self):
        for required in (("control-plane",), ("focused-tests",)):
            checks = self.select(required=required)
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
            if required == ("focused-tests",): self.assertIn("focused-tests", checks)
        checks = self.select([*catalog.HEADLESS_FORM_DESIGN_SCOPE, "modules/domain/unrelated.ts"])
        self.assertIn("focused-tests", checks)
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_missing_or_nonregular_required_support_cannot_narrow_controller(self):
        with mock.patch.object(catalog, "_automatic_files_available", return_value=False):
            checks = self.select()
            self.assertNotIn("headless-form-design-unit", checks)
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
        with tempfile.TemporaryDirectory(prefix="headless-form-design-routing-") as directory:
            root = Path(directory).resolve()
            self.assertTrue(root.is_relative_to(Path(tempfile.gettempdir()).resolve()))
            for name in (*catalog.HEADLESS_FORM_DESIGN_REQUIRED, "dev-tools/config/contributor-check-profiles.json", "dev-tools/helpers/control_plane/catalog.py"):
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((self.root / name).read_bytes())
            target = root / catalog.HEADLESS_FORM_DESIGN_CODE[0]; target.unlink()
            for nonregular in (False, True):
                if nonregular: target.mkdir()
                checks = self.select(root=root)
                self.assertNotIn("headless-form-design-unit", checks)
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_own_cohort_never_claims_model_or_runtime_qualification(self):
        checks = self.select([catalog.HEADLESS_FORM_DESIGN_CODE[0]])
        for identity in ("headless-training-public-managed-ui", "headless-bounded-text-feature", "completion-all"):
            self.assertNotIn(identity, checks)
        self.assertEqual(len(catalog.PUBLISHED_FORM_CHECKS["headless-form-design-unit"]["automatic_required_files"]), 16)


if __name__ == "__main__":
    unittest.main()
