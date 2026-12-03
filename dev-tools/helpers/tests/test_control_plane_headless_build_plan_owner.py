"""Exact original-owner build approval uses bounded checks without bypassing fallback."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class SystemBuildPlanOwnerRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("architecture",), root=None):
        return {row["id"]: row for row in catalog.plan(root or self.root, list(paths), list(required), "d" * 64)["selected"]}

    def fixture(self, root):
        for name in set(catalog.HEADLESS_BUILD_PLAN_OWNER_REQUIRED + tuple(catalog.HEADLESS_BUILD_PLAN_OWNER_GUARDS) +
                        ("dev-tools/config/contributor-check-profiles.json",)):
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((self.root / name).read_bytes())

    def test_complete_scope_runs_original_owners_transports_types_and_host_builds(self):
        checks = self.select(catalog.HEADLESS_BUILD_PLAN_OWNER_SCOPE)
        self.assertEqual(checks["headless-build-plan-owner-unit"]["argv"][1:],
            ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.HEADLESS_BUILD_PLAN_OWNER_TESTS])
        for name in catalog.HEADLESS_BUILD_PLAN_OWNER_OWNED_TESTS:
            self.assertIn(name, checks["headless-build-plan-owner-types"]["argv"])
        self.assertIn("--strict", checks["headless-build-plan-owner-types"]["argv"])
        self.assertIn("modules/adapters/persistence/system-builder/tests/structured-headless-operation-store.unit.test.ts", checks["headless-build-plan-owner-unit"]["argv"])
        self.assertNotIn("modules/adapters/persistence/system-builder/tests/structured-headless-operation-store.unit.test.ts", checks["headless-build-plan-owner-types"]["argv"])
        self.assertIn("nodenext", checks["headless-build-plan-owner-mcp-types"]["argv"])
        self.assertIn("apps/server/tsconfig.json", checks["headless-build-plan-owner-server-build"]["argv"])
        self.assertIn("apps/thin-client/tsconfig.json", checks["headless-build-plan-owner-thin-build"]["argv"])
        self.assertEqual(checks["control-plane"]["argv"][1:], ["-B", "-m", "unittest", "dev-tools.helpers.tests.test_control_plane_headless_build_plan_owner"])
        self.assertEqual(set(checks), {"headless-build-plan-owner-unit", "headless-build-plan-owner-types",
            "headless-build-plan-owner-mcp-types", "headless-build-plan-owner-server-build", "headless-build-plan-owner-thin-build",
            "contract-family-surface-unit", "architecture", "documentation", "agent-support", "control-plane"})

    def test_source_and_own_controller_require_focused_feature_coverage(self):
        for name in catalog.HEADLESS_BUILD_PLAN_OWNER_CODE + catalog.HEADLESS_BUILD_PLAN_OWNER_OWNED_TESTS + (catalog.HEADLESS_BUILD_PLAN_OWNER_CONTROLLER,):
            checks = self.select([name])
            for identity in ("headless-build-plan-owner-unit", "headless-build-plan-owner-types", "headless-build-plan-owner-mcp-types",
                             "headless-build-plan-owner-server-build", "headless-build-plan-owner-thin-build"):
                self.assertIn(identity, checks, name)

    def test_related_original_metadata_and_legacy_selectors_remain_covered(self):
        tests = catalog.HEADLESS_BUILD_PLAN_OWNER_TESTS
        for suffix in ("headless-system-build-plan.unit.test.ts", "headless-system-management.unit.test.ts",
                       "structured-headless-system-design.unit.test.ts", "structured-headless-operation-store.unit.test.ts"):
            self.assertTrue(any(name.endswith(suffix) for name in tests), suffix)

    def test_unknown_and_explicit_generic_requests_keep_original_controller(self):
        for required in (("control-plane",), ("focused-tests",)):
            checks = self.select(catalog.HEADLESS_BUILD_PLAN_OWNER_SCOPE, required)
            self.assertNotIn("dev-tools.helpers.tests.test_control_plane_headless_build_plan_owner", checks["control-plane"]["argv"])
        checks = self.select((*catalog.HEADLESS_BUILD_PLAN_OWNER_SCOPE, "modules/domain/synthetic-unrelated.ts"))
        self.assertNotIn("dev-tools.helpers.tests.test_control_plane_headless_build_plan_owner", checks["control-plane"]["argv"])

    def test_shared_source_guards_refuse_unrelated_postimages(self):
        with tempfile.TemporaryDirectory(prefix="headless-public-build-guards-") as temporary:
            root = Path(temporary)
            self.fixture(root)
            self.assertIn("dev-tools.helpers.tests.test_control_plane_headless_build_plan_owner",
                self.select(catalog.HEADLESS_BUILD_PLAN_OWNER_SCOPE, root=root)["control-plane"]["argv"])
            for name in catalog.HEADLESS_BUILD_PLAN_OWNER_GUARDS:
                target = root / name
                original = target.read_bytes()
                target.write_bytes(original + b"\n// unrelated source or catalog modification\n")
                self.assertNotIn("dev-tools.helpers.tests.test_control_plane_headless_build_plan_owner",
                    self.select(catalog.HEADLESS_BUILD_PLAN_OWNER_SCOPE, root=root)["control-plane"]["argv"], name)
                target.write_bytes(original)

    def test_missing_or_nonregular_required_files_cannot_narrow(self):
        with tempfile.TemporaryDirectory(prefix="headless-public-build-support-") as temporary:
            root = Path(temporary)
            self.fixture(root)
            for name in catalog.HEADLESS_BUILD_PLAN_OWNER_REQUIRED:
                target = root / name
                original = target.read_bytes()
                target.unlink()
                for directory in (False, True):
                    if directory:
                        target.mkdir()
                    if directory and name == catalog.HEADLESS_BUILD_PLAN_OWNER_CONTROLLER:
                        with self.assertRaises(OSError):
                            self.select(catalog.HEADLESS_BUILD_PLAN_OWNER_SCOPE, root=root)
                    else:
                        checks = self.select(catalog.HEADLESS_BUILD_PLAN_OWNER_SCOPE, root=root)
                        self.assertNotIn("dev-tools.helpers.tests.test_control_plane_headless_build_plan_owner", checks["control-plane"]["argv"], name)
                    if directory:
                        target.rmdir()
                target.write_bytes(original)


if __name__ == "__main__":
    unittest.main()
