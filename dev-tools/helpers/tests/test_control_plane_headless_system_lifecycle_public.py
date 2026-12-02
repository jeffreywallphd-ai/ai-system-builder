"""The exact public metadata bridge uses focused tests and preserves fallback."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class PublicSystemLifecycleInputsRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("architecture",), root=None):
        return catalog.plan(root or self.root, list(paths), list(required), "c" * 64)

    def checks(self, paths, required=("architecture",), root=None):
        return {row["id"]: row for row in self.select(paths, required, root)["selected"]}

    def fixture(self, root):
        names = set(catalog.SYSTEM_LIFECYCLE_PUBLIC_REQUIRED + catalog.SYSTEM_LIFECYCLE_PUBLIC_TESTS + (
            catalog.SYSTEM_LIFECYCLE_PUBLIC_CONTROLLER, catalog.SYSTEM_LIFECYCLE_INPUTS_CONTROLLER,
            "dev-tools/helpers/tests/test_control_plane_focused.py", "dev-tools/config/contributor-check-profiles.json"))
        for name in names:
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((self.root / name).read_bytes())

    def test_exact_bridge_runs_real_host_transport_sdk_cases_types_and_server_build(self):
        plan = self.select(catalog.SYSTEM_LIFECYCLE_PUBLIC_SCOPE)
        checks = {row["id"]: row for row in plan["selected"]}
        self.assertEqual(checks["headless-system-lifecycle-public-unit"]["argv"][1:],
            ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.SYSTEM_LIFECYCLE_PUBLIC_TESTS])
        for suffix in ("types", "mcp-types", "server-build"):
            self.assertIn("headless-system-lifecycle-public-" + suffix, checks)
        self.assertIn("--strict", checks["headless-system-lifecycle-public-types"]["argv"])
        self.assertIn("apps/server/tsconfig.json", checks["headless-system-lifecycle-public-server-build"]["argv"])
        self.assertIn(catalog.SYSTEM_LIFECYCLE_PUBLIC_CONTROLLER, checks["control-plane"]["argv"])
        self.assertIn(catalog.SYSTEM_LIFECYCLE_INPUTS_CONTROLLER, checks["control-plane"]["argv"])
        self.assertNotIn("discover", checks["control-plane"]["argv"])
        for name in catalog.SYSTEM_LIFECYCLE_PUBLIC_CODE:
            self.assertIn("headless-system-lifecycle-public-unit", plan["coverage"][name])
        for identity in ("completion-all", "completion-standardande2e", "headless-desktop-asset-workflow-journey",
                         "headless-managed-asset-workflow-journey", "headless-bounded-text-feature"):
            self.assertNotIn(identity, checks)

    def test_new_sources_always_require_feature_checks_without_actual_host_or_model_work(self):
        for name in catalog.SYSTEM_LIFECYCLE_PUBLIC_CODE + catalog.SYSTEM_LIFECYCLE_PUBLIC_NEW_TESTS:
            checks = self.checks([name])
            self.assertIn("headless-system-lifecycle-public-unit", checks)
            self.assertIn("headless-system-lifecycle-public-types", checks)
            self.assertNotIn("completion-all", checks)

    def test_explicit_generic_or_unknown_paths_keep_conservative_controller(self):
        for required in (("control-plane",), ("focused-tests",)):
            checks = self.checks(catalog.SYSTEM_LIFECYCLE_PUBLIC_SCOPE, required)
            self.assertNotIn(catalog.SYSTEM_LIFECYCLE_PUBLIC_CONTROLLER, checks["control-plane"]["argv"])
        checks = self.checks((*catalog.SYSTEM_LIFECYCLE_PUBLIC_SCOPE, "modules/domain/synthetic-unrelated.ts"))
        self.assertNotIn(catalog.SYSTEM_LIFECYCLE_PUBLIC_CONTROLLER, checks["control-plane"]["argv"])

    def test_every_original_entry_point_has_an_exact_reversal_and_unknown_edits_keep_fallback(self):
        self.assertEqual(len(catalog.SYSTEM_LIFECYCLE_PUBLIC_GUARDS), 10)
        with tempfile.TemporaryDirectory(prefix="public-system-bridge-") as temporary:
            root = Path(temporary)
            self.fixture(root)
            self.assertIn(catalog.SYSTEM_LIFECYCLE_PUBLIC_CONTROLLER,
                self.checks(catalog.SYSTEM_LIFECYCLE_PUBLIC_SCOPE, root=root)["control-plane"]["argv"])
            for name in catalog.SYSTEM_LIFECYCLE_PUBLIC_GUARDS:
                target = root / name
                original = target.read_bytes()
                target.write_bytes(original + b"\n// unrelated original boundary change\n")
                self.assertNotIn(catalog.SYSTEM_LIFECYCLE_PUBLIC_CONTROLLER,
                    self.checks(catalog.SYSTEM_LIFECYCLE_PUBLIC_SCOPE, root=root)["control-plane"]["argv"])
                target.write_bytes(original)

    def test_missing_or_nonregular_required_support_never_claims_the_bridge(self):
        with tempfile.TemporaryDirectory(prefix="public-system-support-") as temporary:
            root = Path(temporary)
            self.fixture(root)
            for name in catalog.SYSTEM_LIFECYCLE_PUBLIC_REQUIRED:
                target = root / name
                original = target.read_bytes()
                target.unlink()
                for directory in (False, True):
                    if directory:
                        target.mkdir()
                    checks = self.checks(catalog.SYSTEM_LIFECYCLE_PUBLIC_SCOPE, root=root)
                    self.assertNotIn(catalog.SYSTEM_LIFECYCLE_PUBLIC_CONTROLLER, checks["control-plane"]["argv"])
                    if directory:
                        target.rmdir()
                target.write_bytes(original)

    def test_private_contract_cohort_cannot_drop_new_public_reply_regressions(self):
        checks = self.checks(catalog.SYSTEM_LIFECYCLE_INPUTS_SCOPE)
        for suffix in ("unit", "types", "mcp-types", "server-build"):
            self.assertIn("headless-system-lifecycle-public-" + suffix, checks)

    def test_existing_closed_operation_fixture_is_covered_without_a_weaker_assertion(self):
        name = "modules/contracts/headless/tests/headless-read-request.unit.test.ts"
        self.assertIn(name, catalog.SYSTEM_LIFECYCLE_PUBLIC_SCOPE)
        self.assertIn(name, catalog.SYSTEM_LIFECYCLE_PUBLIC_TESTS)
        checks = self.checks(catalog.SYSTEM_LIFECYCLE_PUBLIC_SCOPE)
        self.assertIn(name, checks["headless-system-lifecycle-public-unit"]["argv"])


if __name__ == "__main__":
    unittest.main()
