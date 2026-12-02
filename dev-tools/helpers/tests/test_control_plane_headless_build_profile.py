"""Trusted profile support retains no-effects lifecycle and broad fallback."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class HeadlessBuildProfileRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    identities = {"headless-build-profile-unit", "headless-build-profile-types", "headless-build-profile-server-build"}

    def select(self, paths=None, required=("architecture",), root=None):
        return {row["id"]: row for row in catalog.plan(root or self.root,
            list(catalog.HEADLESS_BUILD_PROFILE_SCOPE if paths is None else paths), list(required), "a" * 64)["selected"]}

    def test_complete_scope_keeps_original_lifecycle_checks_types_and_server_build(self):
        checks = self.select()
        self.assertTrue(self.identities <= checks.keys())
        self.assertEqual(checks["headless-build-profile-unit"]["argv"][1:],
            ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.HEADLESS_BUILD_PROFILE_TESTS])
        for name in catalog.HEADLESS_BUILD_PROFILE_CODE + catalog.HEADLESS_BUILD_PROFILE_TESTS:
            self.assertIn(name, checks["headless-build-profile-types"]["argv"])
        self.assertIn("--strict", checks["headless-build-profile-types"]["argv"])
        self.assertIn("apps/server/tsconfig.json", checks["headless-build-profile-server-build"]["argv"])
        self.assertEqual(checks["control-plane"]["argv"][1:],
            ["-B", "-m", "unittest", "dev-tools.helpers.tests.test_control_plane_headless_build_profile"])
        for identity in ("focused-tests", "completion-all", "completion-standardande2e", "headless-real-tiny-training-journey"):
            self.assertNotIn(identity, checks)

    def test_sources_tests_and_own_controller_select_complete_profile_companions(self):
        for name in catalog.HEADLESS_BUILD_PROFILE_CODE + catalog.HEADLESS_BUILD_PROFILE_OWNED_TESTS + (catalog.HEADLESS_BUILD_PROFILE_CONTROLLER,):
            with self.subTest(name=name): self.assertTrue(self.identities <= self.select([name]).keys())

    def test_unknown_broader_and_explicit_generic_requests_keep_original_fallback(self):
        for required in (("control-plane",), ("focused-tests",)):
            checks = self.select(required=required)
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
            if required == ("focused-tests",): self.assertIn("focused-tests", checks)
        checks = self.select([*catalog.HEADLESS_BUILD_PROFILE_SCOPE, "modules/domain/unrelated.ts"])
        self.assertIn("focused-tests", checks)
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_missing_or_nonregular_support_refuses_closed_narrowing(self):
        with mock.patch.object(catalog, "_automatic_files_available", return_value=False):
            checks = self.select(); self.assertNotIn("headless-build-profile-unit", checks)
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
        with tempfile.TemporaryDirectory(prefix="headless-build-profile-routing-") as directory:
            root = Path(directory).resolve(); self.assertTrue(root.is_relative_to(Path(tempfile.gettempdir()).resolve()))
            for name in (*catalog.HEADLESS_BUILD_PROFILE_REQUIRED, "dev-tools/config/contributor-check-profiles.json", "dev-tools/helpers/control_plane/catalog.py"):
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); target.write_bytes((self.root / name).read_bytes())
            missing = root / catalog.HEADLESS_BUILD_PROFILE_CODE[0]; missing.unlink()
            for nonregular in (False, True):
                if nonregular: missing.mkdir()
                checks = self.select(root=root); self.assertNotIn("headless-build-profile-unit", checks)
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_metadata_profile_support_never_claims_build_or_model_execution(self):
        checks = self.select([catalog.HEADLESS_BUILD_PROFILE_CODE[0]])
        for identity in ("headless-system-design-context-unit", "managed-saved-state-browser-ui", "headless-bounded-text-feature", "completion-all"):
            self.assertNotIn(identity, checks)
        self.assertLessEqual(len(catalog.HEADLESS_BUILD_PROFILE_REQUIRED), 16)


if __name__ == "__main__":
    unittest.main()
