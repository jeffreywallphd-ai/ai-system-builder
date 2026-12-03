"""Focused Cancel uses original public build programs and preserves fallback."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class OwnedBuildCancellationRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    identities = {"headless-owned-build-cancel-" + suffix for suffix in ("unit", "types", "mcp-types")}
    original = {"headless-public-approved-build-" + suffix for suffix in
                ("unit", "transport", "types", "mcp-types", "server-build", "thin-build")}

    def select(self, paths=None, required=("architecture",), root=None):
        plan = catalog.plan(root or self.root,
            list(catalog.HEADLESS_OWNED_BUILD_CANCEL_SCOPE if paths is None else paths), list(required), "a" * 64)
        return {check["id"]: check for check in plan["selected"]}

    def copy_support(self, root):
        names = (*catalog.HEADLESS_OWNED_BUILD_CANCEL_REQUIRED,
                 "dev-tools/config/contributor-check-profiles.json", "dev-tools/helpers/control_plane/catalog.py")
        for name in names:
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((self.root / name).read_bytes())

    def test_complete_scope_keeps_original_public_transport_and_app_build_coverage(self):
        checks = self.select()
        self.assertTrue(self.identities | self.original <= checks.keys())
        self.assertEqual(checks["headless-owned-build-cancel-unit"]["argv"][1:],
            ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.HEADLESS_OWNED_BUILD_CANCEL_TESTS])
        for name in catalog.HEADLESS_OWNED_BUILD_CANCEL_CODE:
            key = "mcp-types" if name.endswith(".mts") else "types"
            self.assertIn(name, checks["headless-owned-build-cancel-" + key]["argv"])
        self.assertIn("--strict", checks["headless-owned-build-cancel-types"]["argv"])
        for host, config in (("server", "server"), ("thin", "thin-client")):
            self.assertIn(f"apps/{config}/tsconfig.json", checks[f"headless-public-approved-build-{host}-build"]["argv"])
        self.assertEqual(checks["control-plane"]["argv"][1:],
            ["-B", "-m", "unittest", "dev-tools.helpers.tests.test_control_plane_headless_owned_build_cancel"])

    def test_each_owned_source_test_and_controller_keeps_cancel_companions(self):
        for name in (*catalog.HEADLESS_OWNED_BUILD_CANCEL_CODE, *catalog.HEADLESS_OWNED_BUILD_CANCEL_OWNED_TESTS,
                     catalog.HEADLESS_OWNED_BUILD_CANCEL_CONTROLLER):
            with self.subTest(name=name):
                self.assertTrue(self.identities <= self.select([name]).keys())

    def test_missing_controller_broader_scope_and_explicit_generic_keep_fallback(self):
        examples = [(None, ("control-plane",)), (None, ("focused-tests",)),
            ([*catalog.HEADLESS_OWNED_BUILD_CANCEL_SCOPE, "modules/domain/unrelated.ts"], ("architecture",)),
            ([p for p in catalog.HEADLESS_OWNED_BUILD_CANCEL_SCOPE if p != catalog.HEADLESS_OWNED_BUILD_CANCEL_CONTROLLER], ("architecture",))]
        for paths, required in examples:
            with self.subTest(required=required, paths=paths is not None):
                checks = self.select(paths, required)
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
                if "focused-tests" in required:
                    self.assertIn("focused-tests", checks)

    def test_missing_or_nonregular_support_cannot_narrow_coverage(self):
        with mock.patch.object(catalog, "_automatic_files_available", return_value=False):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select()["control-plane"]["argv"])
        with tempfile.TemporaryDirectory(prefix="cancel-routing-") as directory:
            root = Path(directory).resolve()
            self.assertTrue(root.is_relative_to(Path(tempfile.gettempdir()).resolve()))
            self.copy_support(root)
            target = root / catalog.HEADLESS_OWNED_BUILD_CANCEL_CODE[0]
            target.unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            target.mkdir()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])

    def test_unrelated_original_owner_or_contract_changes_cannot_borrow_guard(self):
        with tempfile.TemporaryDirectory(prefix="cancel-preimage-") as directory:
            root = Path(directory).resolve()
            self.assertTrue(root.is_relative_to(Path(tempfile.gettempdir()).resolve()))
            self.copy_support(root)
            self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            for name in ("modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts", "modules/contracts/headless/index.ts"):
                target = root / name
                original = target.read_bytes()
                try:
                    target.write_bytes(original + b"\n// unrelated behavior change\n")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
                finally:
                    target.write_bytes(original)

    def test_support_batches_are_complete_and_no_model_or_full_suite_is_selected(self):
        with mock.patch.object(catalog, "_automatic_files_available", wraps=catalog._automatic_files_available) as available:
            self.assertTrue(catalog._DeferredSupport(self.root, catalog.HEADLESS_OWNED_BUILD_CANCEL_REQUIRED))
        batches = [call.args[1]["automatic_required_files"] for call in available.call_args_list]
        self.assertTrue(all(0 < len(batch) <= 16 for batch in batches))
        self.assertEqual(tuple(name for batch in batches for name in batch), catalog.HEADLESS_OWNED_BUILD_CANCEL_REQUIRED)
        self.assertLessEqual(len(catalog.HEADLESS_OWNED_BUILD_CANCEL_MINIMUM), 16)
        checks = self.select()
        self.assertFalse(any(identity.startswith("completion-") for identity in checks))
        commands = " ".join(str(check["argv"]) for check in checks.values())
        for unwanted in ("test:all", "test:ai", "headless-real-tiny-training"):
            self.assertNotIn(unwanted, commands)


if __name__ == "__main__":
    unittest.main()
