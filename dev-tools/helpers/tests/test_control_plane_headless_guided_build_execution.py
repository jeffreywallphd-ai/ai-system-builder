"""Private build-attempt acceptance has bounded coverage, not execution authority."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class HeadlessGuidedBuildRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    identities = {"headless-guided-build-execution-unit", "headless-guided-build-execution-types",
                  "headless-guided-build-execution-server-build", "headless-guided-build-execution-thin-build"}

    def select(self, paths=None, required=("architecture",), root=None):
        return {row["id"]: row for row in catalog.plan(root or self.root,
            list(catalog.HEADLESS_GUIDED_BUILD_SCOPE if paths is None else paths), list(required), "a" * 64)["selected"]}

    def test_complete_scope_keeps_original_persistence_transaction_and_host_checks(self):
        checks = self.select()
        self.assertTrue(self.identities <= checks.keys())
        self.assertEqual(checks["headless-guided-build-execution-unit"]["argv"][1:],
            ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.HEADLESS_GUIDED_BUILD_TESTS])
        for name in catalog.HEADLESS_GUIDED_BUILD_CODE + catalog.HEADLESS_GUIDED_BUILD_TESTS:
            self.assertIn(name, checks["headless-guided-build-execution-types"]["argv"])
        self.assertIn("--strict", checks["headless-guided-build-execution-types"]["argv"])
        for host in ("server", "thin"):
            expected = "thin-client" if host == "thin" else host
            self.assertIn(f"apps/{expected}/tsconfig.json", checks[f"headless-guided-build-execution-{host}-build"]["argv"])
        self.assertEqual(checks["control-plane"]["argv"][1:],
            ["-B", "-m", "unittest", "dev-tools.helpers.tests.test_control_plane_headless_guided_build_execution"])
        for identity in ("focused-tests", "completion-all", "completion-standardande2e", "headless-real-tiny-training-journey"):
            self.assertNotIn(identity, checks)

    def test_every_owned_source_test_and_controller_selects_all_preparation_companions(self):
        for name in catalog.HEADLESS_GUIDED_BUILD_CODE + catalog.HEADLESS_GUIDED_BUILD_OWNED_TESTS + (catalog.HEADLESS_GUIDED_BUILD_CONTROLLER,):
            with self.subTest(name=name): self.assertTrue(self.identities <= self.select([name]).keys())

    def test_missing_own_controller_or_explicit_generic_and_broader_requests_keep_normal_coverage(self):
        for required in (("control-plane",), ("focused-tests",)):
            checks = self.select(required=required)
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
            if required == ("focused-tests",): self.assertIn("focused-tests", checks)
        for paths in ([*catalog.HEADLESS_GUIDED_BUILD_SCOPE, "modules/domain/unrelated.ts"],
                      [p for p in catalog.HEADLESS_GUIDED_BUILD_SCOPE if p != catalog.HEADLESS_GUIDED_BUILD_CONTROLLER]):
            checks = self.select(paths)
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_missing_nonregular_or_unsupported_support_refuses_closed_narrowing(self):
        with mock.patch.object(catalog, "_automatic_files_available", return_value=False):
            checks = self.select(); self.assertNotIn("headless-guided-build-execution-unit", checks)
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
        with tempfile.TemporaryDirectory(prefix="headless-guided-build-execution-routing-") as directory:
            root = Path(directory).resolve(); self.assertTrue(root.is_relative_to(Path(tempfile.gettempdir()).resolve()))
            for name in (*catalog.HEADLESS_GUIDED_BUILD_REQUIRED, "dev-tools/config/contributor-check-profiles.json", "dev-tools/helpers/control_plane/catalog.py"):
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); target.write_bytes((self.root / name).read_bytes())
            missing = root / catalog.HEADLESS_GUIDED_BUILD_CODE[0]; missing.unlink()
            for nonregular in (False, True):
                if nonregular: missing.mkdir()
                checks = self.select(root=root); self.assertNotIn("headless-guided-build-execution-unit", checks)
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_private_attempts_do_not_claim_actual_execution_or_model_qualification(self):
        checks = self.select()
        for identity in ("headless-system-design-context-unit", "managed-saved-state-browser-ui", "headless-bounded-text-feature", "completion-all"):
            self.assertNotIn(identity, checks)
        self.assertLessEqual(len(catalog.HEADLESS_GUIDED_BUILD_REQUIRED), 16)
        for original in ("system-build-use-cases.unit.test.ts", "guided-system-build.use-cases.unit.test.ts"):
            self.assertTrue(any(p.endswith(original) for p in catalog.HEADLESS_GUIDED_BUILD_TESTS))

    def test_unrelated_original_composer_changes_cannot_borrow_the_closed_controller(self):
        with tempfile.TemporaryDirectory(prefix="headless-build-composer-routing-") as directory:
            root = Path(directory).resolve(); self.assertTrue(root.is_relative_to(Path(tempfile.gettempdir()).resolve()))
            for name in (*catalog.HEADLESS_GUIDED_BUILD_REQUIRED, "dev-tools/config/contributor-check-profiles.json", "dev-tools/helpers/control_plane/catalog.py"):
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); target.write_bytes((self.root / name).read_bytes())
            self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            barrel = root / "modules/hosts/shared/composition/composeSystemBuild.ts"
            original = barrel.read_bytes()
            for mutation in (original + b"\n// Unrelated barrel change\n", original.replace(b"createStructuredSystemBuildRepository", b"unknownRepository"),
                             original + b'export function composeSystemBuild(options: ComposeSystemBuildOptions) {\n'):
                barrel.write_bytes(mutation)
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
