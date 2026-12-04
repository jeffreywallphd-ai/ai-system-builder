"""Keep the private System reader's checks focused without hiding broader changes."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class SystemWindowIntegrationRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    identities = {"system-window-integration-unit", "system-window-integration-types", "system-window-integration-ui", "system-window-integration-server-build", "system-window-integration-thin-build", "system-window-integration-nodenext"}

    def select(self, paths=None, required=("architecture",), root=None):
        plan = catalog.plan(root or self.root,
            list(catalog.SYSTEM_WINDOW_INTEGRATION_SCOPE if paths is None else paths), list(required), "a" * 64)
        return {check["id"]: check for check in plan["selected"]}

    def copy_support(self, root):
        for name in catalog.SYSTEM_WINDOW_INTEGRATION_REQUIRED:
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((self.root / name).read_bytes())

    def assert_generic(self, checks):
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_exact_transport_scope_runs_private_boundary_regressions_exact_client_tests_types_and_builds(self):
        checks = self.select()
        self.assertEqual(set(checks), self.identities | {"documentation", "agent-support", "architecture", "control-plane"})
        for name in catalog.SYSTEM_WINDOW_INTEGRATION_TESTS:
            self.assertIn(name, checks["system-window-integration-unit"]["argv"])
        self.assertIn("--strict", checks["system-window-integration-types"]["argv"])
        self.assertIn("--target", checks["system-window-integration-types"]["argv"])
        self.assertIn("NodeNext", checks["system-window-integration-nodenext"]["argv"])
        self.assertIn("Bundler", checks["system-window-integration-types"]["argv"])
        for name in ("apps/desktop/src/renderer/types/assets.d.ts", "apps/thin-client/src/vite-env.d.ts", "modules/ui/shared/artifact-preview/pdf-worker-url.d.ts"):
            self.assertIn(name, checks["system-window-integration-types"]["argv"])
            self.assertIn(name, catalog.SYSTEM_WINDOW_INTEGRATION_REQUIRED)
        self.assertIn("modules/hosts/shared/composition/tests/native-system-host-roots.unit.test.ts", checks["system-window-integration-unit"]["argv"])
        self.assertIn("dev-tools/helpers/run_vitest_checks.mjs", checks["system-window-integration-ui"]["argv"])
        self.assertIn("apps/server/tsconfig.json", checks["system-window-integration-server-build"]["argv"])
        self.assertIn("apps/thin-client/tsconfig.json", checks["system-window-integration-thin-build"]["argv"])
        self.assertIn("dev-tools.helpers.tests.test_control_plane_system_window_integration", checks["control-plane"]["argv"])
        self.assertIn("dev-tools.helpers.tests.test_control_plane_supporting_work", checks["control-plane"]["argv"])

    def test_each_owned_source_or_test_selects_the_feature_and_original_regressions(self):
        for name in (*catalog.SYSTEM_WINDOW_INTEGRATION_CODE, *catalog.SYSTEM_WINDOW_INTEGRATION_OWNED_TESTS,
                     catalog.SYSTEM_WINDOW_INTEGRATION_CONTROLLER):
            with self.subTest(name=name):
                self.assertTrue(self.identities <= self.select([name]).keys())

    def test_unknown_scope_missing_controller_and_explicit_broad_checks_keep_fallback(self):
        for paths, required in ((None, ("control-plane",)), (None, ("focused-tests",)),
            ([*catalog.SYSTEM_WINDOW_INTEGRATION_SCOPE, "modules/domain/unrelated.ts"], ("architecture",)),
            ([name for name in catalog.SYSTEM_WINDOW_INTEGRATION_SCOPE
              if name != catalog.SYSTEM_WINDOW_INTEGRATION_CONTROLLER], ("architecture",))):
            with self.subTest(required=required):
                checks = self.select(paths, required)
                self.assert_generic(checks)
                if "focused-tests" in required:
                    self.assertIn("focused-tests", checks)

    def test_missing_or_nonregular_prerequisites_keep_conservative_checks(self):
        with mock.patch.object(catalog, "_automatic_files_available", return_value=False):
            self.assert_generic(self.select())
        with tempfile.TemporaryDirectory(prefix="system-window-routing-") as directory:
            root = Path(directory).resolve()
            self.copy_support(root)
            self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            target = root / catalog.SYSTEM_WINDOW_INTEGRATION_RELATED_TESTS[0]
            target.unlink()
            self.assert_generic(self.select(root=root))
            target.mkdir()
            self.assert_generic(self.select(root=root))

    def test_changed_original_authority_or_data_capture_keeps_conservative_checks(self):
        with tempfile.TemporaryDirectory(prefix="system-window-originals-") as directory:
            root = Path(directory).resolve()
            self.copy_support(root)
            for name in catalog.SYSTEM_WINDOW_INTEGRATION_GUARDS:
                with self.subTest(name=name):
                    target = root / name
                    original = target.read_bytes()
                    target.write_bytes(original + b"\n// Changed original policy.\n")
                    self.assert_generic(self.select(root=root))
                    target.write_bytes(original)

    def test_source_profile_bounds_and_no_full_or_model_qualification(self):
        profile = catalog.PUBLISHED_FORM_CHECKS["system-window-integration-unit"]
        self.assertLessEqual(len(catalog.SYSTEM_WINDOW_INTEGRATION_REQUIRED), 64)
        self.assertLessEqual(len(profile["automatic_required_files"]), 16)
        self.assertTrue(set(profile["automatic_coverage_sources"]) <= set(profile["sources"]))
        checks = self.select()
        self.assertFalse(any(name.startswith("completion-") for name in checks))
        commands = " ".join(str(check["argv"]) for check in checks.values())
        for unwanted in ("test:all", "test:ai", "runFixedNativeQualification", "headless-real-tiny-training"):
            self.assertNotIn(unwanted, commands)


if __name__ == "__main__":
    unittest.main()
