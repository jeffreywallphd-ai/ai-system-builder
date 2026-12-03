"""Focused public build routing preserves original checks and generic fallback."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class PublicApprovedBuildRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    identities = {"headless-public-approved-build-" + suffix for suffix in
                  ("unit", "transport", "types", "mcp-types", "server-build", "thin-build")}

    def select(self, paths=None, required=("architecture",), root=None):
        plan = catalog.plan(root or self.root,
            list(catalog.HEADLESS_PUBLIC_APPROVED_BUILD_SCOPE if paths is None else paths), list(required), "a" * 64)
        return {check["id"]: check for check in plan["selected"]}

    def copy_support(self, root):
        names = (*catalog.HEADLESS_PUBLIC_APPROVED_BUILD_REQUIRED,
                 "dev-tools/config/contributor-check-profiles.json", "dev-tools/helpers/control_plane/catalog.py")
        for name in names:
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((self.root / name).read_bytes())

    def test_complete_scope_keeps_original_domain_transport_types_and_app_builds(self):
        checks = self.select()
        self.assertTrue(self.identities <= checks.keys())
        for kind, tests in (("unit", catalog.HEADLESS_PUBLIC_APPROVED_BUILD_TESTS),
                            ("transport", catalog.HEADLESS_PUBLIC_APPROVED_BUILD_TRANSPORT_TESTS)):
            self.assertEqual(checks["headless-public-approved-build-" + kind]["argv"][1:],
                ["--import", "tsx", "--test", "--test-concurrency=1", "--", *tests])
        self.assertIn("--strict", checks["headless-public-approved-build-types"]["argv"])
        for name in catalog.HEADLESS_PUBLIC_APPROVED_BUILD_CODE:
            key = "mcp-types" if name.endswith(".mts") else "types"
            self.assertIn(name, checks["headless-public-approved-build-" + key]["argv"])
        self.assertIn("nodenext", checks["headless-public-approved-build-mcp-types"]["argv"])
        for host, config in (("server", "server"), ("thin", "thin-client")):
            self.assertIn(f"apps/{config}/tsconfig.json", checks[f"headless-public-approved-build-{host}-build"]["argv"])
        self.assertEqual(checks["control-plane"]["argv"][1:],
            ["-B", "-m", "unittest", "dev-tools.helpers.tests.test_control_plane_headless_public_approved_build"])
        for identity in ("focused-tests", "completion-all", "completion-standardande2e", "headless-real-tiny-training-journey"):
            self.assertNotIn(identity, checks)

    def test_each_owned_source_test_and_controller_keeps_every_feature_companion(self):
        for name in (*catalog.HEADLESS_PUBLIC_APPROVED_BUILD_CODE, *catalog.HEADLESS_PUBLIC_APPROVED_BUILD_OWNED_TESTS,
                     catalog.HEADLESS_PUBLIC_APPROVED_BUILD_CONTROLLER):
            with self.subTest(name=name):
                self.assertTrue(self.identities <= self.select([name]).keys())

    def test_missing_controller_broader_scope_and_explicit_generic_requests_keep_original_coverage(self):
        examples = [(None, ("control-plane",)), (None, ("focused-tests",)),
            ([*catalog.HEADLESS_PUBLIC_APPROVED_BUILD_SCOPE, "modules/domain/unrelated.ts"], ("architecture",)),
            ([p for p in catalog.HEADLESS_PUBLIC_APPROVED_BUILD_SCOPE if p != catalog.HEADLESS_PUBLIC_APPROVED_BUILD_CONTROLLER], ("architecture",))]
        for paths, required in examples:
            with self.subTest(required=required, paths=paths is not None):
                checks = self.select(paths, required)
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
                if "focused-tests" in required:
                    self.assertIn("focused-tests", checks)

    def test_missing_or_nonregular_support_cannot_claim_closed_controller_coverage(self):
        with mock.patch.object(catalog, "_automatic_files_available", return_value=False):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select()["control-plane"]["argv"])
        with tempfile.TemporaryDirectory(prefix="public-build-routing-") as directory:
            root = Path(directory).resolve()
            self.assertTrue(root.is_relative_to(Path(tempfile.gettempdir()).resolve()))
            self.copy_support(root)
            target = root / catalog.HEADLESS_PUBLIC_APPROVED_BUILD_CODE[0]
            target.unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            target.mkdir()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])

    def test_unrelated_original_root_or_contract_edits_cannot_borrow_the_guarded_profile(self):
        with tempfile.TemporaryDirectory(prefix="public-build-preimage-") as directory:
            root = Path(directory).resolve()
            self.assertTrue(root.is_relative_to(Path(tempfile.gettempdir()).resolve()))
            self.copy_support(root)
            self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            for name in ("modules/hosts/desktop/composition/composeDesktopHost.ts", "modules/contracts/headless/headless-plan-step-wire.ts"):
                target = root / name
                original = target.read_bytes()
                try:
                    target.write_bytes(original + b"\n// unrelated original behavior change\n")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
                finally:
                    target.write_bytes(original)

    def test_regular_support_is_checked_in_complete_bounded_batches_without_model_or_full_suites(self):
        with mock.patch.object(catalog, "_automatic_files_available", wraps=catalog._automatic_files_available) as available:
            self.assertTrue(catalog._DeferredSupport(self.root, catalog.HEADLESS_PUBLIC_APPROVED_BUILD_REQUIRED))
        batches = [call.args[1]["automatic_required_files"] for call in available.call_args_list]
        self.assertTrue(all(0 < len(batch) <= 16 for batch in batches))
        self.assertEqual(tuple(name for batch in batches for name in batch), catalog.HEADLESS_PUBLIC_APPROVED_BUILD_REQUIRED)
        self.assertLessEqual(len(catalog.HEADLESS_PUBLIC_APPROVED_BUILD_MINIMUM), 16)
        checks = self.select()
        for identity in checks:
            self.assertFalse(identity.startswith("completion-"))
        commands = " ".join(str(check["argv"]) for check in checks.values())
        self.assertNotIn("test:ai", commands)
        self.assertNotIn("test:all", commands)


if __name__ == "__main__":
    unittest.main()
