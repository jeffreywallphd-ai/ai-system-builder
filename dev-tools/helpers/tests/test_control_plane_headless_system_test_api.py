"""Original System-test Root and HTTP integration retains original ownership and generic fallback coverage."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class SystemTestApiRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    identities = {"headless-system-test-api-unit", "headless-system-test-api-types"}

    def select(self, paths=None, required=("architecture",), root=None):
        plan = catalog.plan(root or self.root, list(catalog.HEADLESS_SYSTEM_TEST_CURRENT_STATUS_SCOPE if paths is None else paths), list(required), "a" * 64)
        return {check["id"]: check for check in plan["selected"]}

    def copy_support(self, root):
        for name in (*catalog.HEADLESS_SYSTEM_TEST_API_REQUIRED, "dev-tools/config/contributor-check-profiles.json", "dev-tools/helpers/control_plane/catalog.py"):
            p = root / name
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes((self.root / name).read_bytes())

    def test_complete_scope_runs_protocol_compatibility_and_consumer_programs(self):
        checks = self.select()
        self.assertTrue(self.identities <= checks.keys())
        self.assertEqual(checks["headless-system-test-api-unit"]["argv"][1:], ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.HEADLESS_SYSTEM_TEST_API_TESTS])
        for name in (*catalog.HEADLESS_SYSTEM_TEST_API_CODE, *catalog.HEADLESS_SYSTEM_TEST_API_TYPE_TESTS, *catalog.HEADLESS_SYSTEM_TEST_API_CONSUMERS):
            self.assertIn(name, checks["headless-system-test-api-types"]["argv"])
        self.assertIn("--strict", checks["headless-system-test-api-types"]["argv"])
        legacy = "apps/desktop/src/preload/tests/exposedApi.unit.test.ts"
        self.assertIn(legacy, checks["headless-system-test-api-unit"]["argv"])
        self.assertNotIn(legacy, checks["headless-system-test-api-types"]["argv"])
        self.assertEqual(catalog.HEADLESS_SYSTEM_TEST_API_GUARDS[legacy][1], ())
        self.assertIn("apps/desktop/src/preload/exposedApi.ts", checks["headless-system-test-api-types"]["argv"])
        self.assertEqual(checks["control-plane"]["argv"][1:], ["-B", "-m", "unittest", "dev-tools.helpers.tests.test_control_plane_headless_system_test_api"])
        for identity in ("headless-public-approved-build-unit", "headless-public-approved-build-types", "headless-public-approved-build-mcp-types",
                         "headless-public-approved-build-transport", "headless-public-approved-build-server-build", "headless-public-approved-build-thin-build"):
            self.assertIn(identity, checks, "Original build and downstream consumers remain required.")

    def test_each_owned_source_and_test_keeps_both_companions(self):
        for name in (*catalog.HEADLESS_SYSTEM_TEST_API_CODE, *catalog.HEADLESS_SYSTEM_TEST_API_OWNED_TESTS, catalog.HEADLESS_SYSTEM_TEST_API_CONTROLLER):
            with self.subTest(name=name):
                self.assertTrue(self.identities <= self.select([name]).keys())

    def test_current_task_publication_keeps_original_owner_and_both_real_http_sinks(self):
        paths = ["modules/hosts/shared/composition/headlessSystemTestStep.ts",
                 "modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts",
                 "modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts",
                 "modules/adapters/transport/headless-loopback/startDesktopHeadlessLoopback.ts",
                 "modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts",
                 "modules/hosts/shared/composition/tests/headless-system-test-publication.unit.test.ts",
                 "modules/adapters/transport/headless-loopback/tests/desktop-headless-system-test.unit.test.ts",
                 "modules/adapters/transport/api-express/headless/tests/managed-headless-system-test-routes.integration.test.ts",
                 catalog.HEADLESS_SYSTEM_TEST_API_CONTROLLER]
        checks = self.select(paths)
        self.assertEqual(checks["control-plane"]["argv"][1:], ["-B", "-m", "unittest", "dev-tools.helpers.tests.test_control_plane_headless_system_test_api"])
        for name in paths[5:8]:
            self.assertIn(name, checks["headless-system-test-api-unit"]["argv"])
            self.assertIn(name, checks["headless-system-test-api-types"]["argv"])
        self.assertTrue(catalog._asset_bridge_only(self.root, list(catalog.HEADLESS_SYSTEM_TEST_CURRENT_STATUS_GUARDS), catalog.HEADLESS_SYSTEM_TEST_CURRENT_STATUS_GUARDS))
        original = "modules/hosts/shared/composition/headlessSystemTestStep.ts"
        self.assertEqual(catalog.HEADLESS_SYSTEM_TEST_API_GUARDS[original][0], "c94e3cb8f70c1f59b27a416280a2aa3bc8883068542cd8f379637acf2ae33fe4")
        self.assertNotEqual(catalog.HEADLESS_SYSTEM_TEST_CURRENT_STATUS_GUARDS[original][0], catalog.HEADLESS_SYSTEM_TEST_API_GUARDS[original][0])

    def test_broader_missing_controller_and_explicit_generic_requests_keep_fallback(self):
        for paths, required in [(None, ("control-plane",)), (None, ("focused-tests",)), ([*catalog.HEADLESS_SYSTEM_TEST_API_SCOPE, "modules/domain/unrelated.ts"], ("architecture",)), ([n for n in catalog.HEADLESS_SYSTEM_TEST_API_SCOPE if n != catalog.HEADLESS_SYSTEM_TEST_API_CONTROLLER], ("architecture",))]:
            with self.subTest(required=required):
                checks = self.select(paths, required)
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
                if "focused-tests" in required:
                    self.assertIn("focused-tests", checks)

    def test_missing_nonregular_or_changed_original_support_cannot_borrow_guard(self):
        with mock.patch.object(catalog, "_automatic_files_available", return_value=False):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select()["control-plane"]["argv"])
        with tempfile.TemporaryDirectory(prefix="sta-") as directory:
            root = Path(directory).resolve()
            self.assertTrue(root.is_relative_to(Path(tempfile.gettempdir()).resolve()))
            self.copy_support(root)
            self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            target = root / next(name for name in catalog.HEADLESS_SYSTEM_TEST_API_GUARDS if name in catalog.HEADLESS_SYSTEM_TEST_API_SCOPE)
            original = target.read_bytes()
            target.write_bytes(original + b"\n// unrelated behavior change\n")
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            target.unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            target.mkdir()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])

    def test_no_model_native_or_full_software_program_is_selected(self):
        checks = self.select()
        self.assertLessEqual(len(catalog.HEADLESS_SYSTEM_TEST_API_REQUIRED), 64)
        self.assertFalse(any(identity.startswith("completion-") for identity in checks))
        commands = " ".join(str(check["argv"]) for check in checks.values())
        for unwanted in ("test:all", "test:ai", "headless-real-tiny-training", "runFixedNativeQualification"):
            self.assertNotIn(unwanted, commands)

    def test_unchanged_reserved_sources_tests_and_consumers_cannot_borrow_scope(self):
        with tempfile.TemporaryDirectory(prefix="sta-r-") as directory:
            root = Path(directory).resolve()
            self.copy_support(root)
            for name, (_, reversals) in catalog.HEADLESS_SYSTEM_TEST_API_GUARDS.items():
                if reversals or name not in catalog.HEADLESS_SYSTEM_TEST_API_SCOPE:
                    continue
                with self.subTest(name=name):
                    self.assertEqual(catalog.HEADLESS_SYSTEM_TEST_API_GUARDS[name][1], ())
                    target = root / name
                    original = target.read_bytes()
                    target.write_bytes(original + b"\n// unrelated host behavior\n")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
                    target.write_bytes(original)


if __name__ == "__main__":
    unittest.main()
