"""Private build-attempt acceptance has bounded coverage, not execution authority."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class HeadlessBuildAttemptRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    identities = {"headless-build-attempt-unit", "headless-build-attempt-types",
                  "headless-build-attempt-server-build", "headless-build-attempt-thin-build"}

    def select(self, paths=None, required=("architecture",), root=None):
        return {row["id"]: row for row in catalog.plan(root or self.root,
            list(catalog.HEADLESS_BUILD_ATTEMPT_SCOPE if paths is None else paths), list(required), "a" * 64)["selected"]}

    def test_complete_scope_keeps_original_persistence_transaction_and_host_checks(self):
        checks = self.select()
        self.assertTrue(self.identities <= checks.keys())
        self.assertEqual(checks["headless-build-attempt-unit"]["argv"][1:],
            ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.HEADLESS_BUILD_ATTEMPT_TESTS])
        for name in catalog.HEADLESS_BUILD_ATTEMPT_CODE + catalog.HEADLESS_BUILD_ATTEMPT_TESTS:
            if name.endswith("/structured-headless-operation-store.unit.test.ts"):
                self.assertNotIn(name, checks["headless-build-attempt-types"]["argv"])
                self.assertIn(name, checks["headless-build-attempt-unit"]["argv"])
            else:
                self.assertIn(name, checks["headless-build-attempt-types"]["argv"])
        self.assertIn("--strict", checks["headless-build-attempt-types"]["argv"])
        for host in ("server", "thin"):
            expected = "thin-client" if host == "thin" else host
            self.assertIn(f"apps/{expected}/tsconfig.json", checks[f"headless-build-attempt-{host}-build"]["argv"])
        self.assertEqual(checks["control-plane"]["argv"][1:],
            ["-B", "-m", "unittest", "dev-tools.helpers.tests.test_control_plane_headless_build_attempt"])
        for identity in ("focused-tests", "completion-all", "completion-standardande2e", "headless-real-tiny-training-journey"):
            self.assertNotIn(identity, checks)

    def test_every_owned_source_test_and_controller_selects_all_preparation_companions(self):
        for name in catalog.HEADLESS_BUILD_ATTEMPT_CODE + catalog.HEADLESS_BUILD_ATTEMPT_OWNED_TESTS + (catalog.HEADLESS_BUILD_ATTEMPT_CONTROLLER,):
            with self.subTest(name=name): self.assertTrue(self.identities <= self.select([name]).keys())

    def test_missing_own_controller_or_explicit_generic_and_broader_requests_keep_normal_coverage(self):
        for required in (("control-plane",), ("focused-tests",)):
            checks = self.select(required=required)
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
            if required == ("focused-tests",): self.assertIn("focused-tests", checks)
        for paths in ([*catalog.HEADLESS_BUILD_ATTEMPT_SCOPE, "modules/domain/unrelated.ts"],
                      [p for p in catalog.HEADLESS_BUILD_ATTEMPT_SCOPE if p != catalog.HEADLESS_BUILD_ATTEMPT_CONTROLLER]):
            checks = self.select(paths)
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_missing_nonregular_or_unsupported_support_refuses_closed_narrowing(self):
        with mock.patch.object(catalog, "_automatic_files_available", return_value=False):
            checks = self.select(); self.assertNotIn("headless-build-attempt-unit", checks)
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
        with tempfile.TemporaryDirectory(prefix="headless-build-attempt-routing-") as directory:
            root = Path(directory).resolve(); self.assertTrue(root.is_relative_to(Path(tempfile.gettempdir()).resolve()))
            for name in (*catalog.HEADLESS_BUILD_ATTEMPT_REQUIRED, "dev-tools/config/contributor-check-profiles.json", "dev-tools/helpers/control_plane/catalog.py"):
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); target.write_bytes((self.root / name).read_bytes())
            missing = root / catalog.HEADLESS_BUILD_ATTEMPT_CODE[0]; missing.unlink()
            for nonregular in (False, True):
                if nonregular: missing.mkdir()
                checks = self.select(root=root); self.assertNotIn("headless-build-attempt-unit", checks)
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_private_attempts_do_not_claim_actual_execution_or_model_qualification(self):
        checks = self.select()
        for identity in ("headless-system-design-context-unit", "managed-saved-state-browser-ui", "headless-bounded-text-feature", "completion-all"):
            self.assertNotIn(identity, checks)
        self.assertLessEqual(len(catalog.HEADLESS_BUILD_ATTEMPT_REQUIRED), 16)
        for original in ("structured-system-build-repository.unit.test.ts", "structured-headless-operation-store.unit.test.ts"):
            self.assertTrue(any(p.endswith(original) for p in catalog.HEADLESS_BUILD_ATTEMPT_TESTS))

    def test_unrelated_barrel_changes_cannot_borrow_the_closed_controller(self):
        with tempfile.TemporaryDirectory(prefix="headless-build-barrel-routing-") as directory:
            root = Path(directory).resolve(); self.assertTrue(root.is_relative_to(Path(tempfile.gettempdir()).resolve()))
            for name in (*catalog.HEADLESS_BUILD_ATTEMPT_REQUIRED, "dev-tools/config/contributor-check-profiles.json", "dev-tools/helpers/control_plane/catalog.py"):
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); target.write_bytes((self.root / name).read_bytes())
            self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            barrel = root / "modules/contracts/headless/index.ts"
            original = barrel.read_bytes()
            for mutation in (original + b"\n// Unrelated barrel change\n", original.replace(b"headless-system-design-plan", b"headless-unknown-plan"),
                             original + b'export * from "./headless-system-build-plan";\n'):
                barrel.write_bytes(mutation)
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
