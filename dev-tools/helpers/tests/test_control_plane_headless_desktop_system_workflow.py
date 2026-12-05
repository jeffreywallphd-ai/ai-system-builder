"""Focused Desktop System routing never substitutes fixtures for installed evidence."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class DesktopSystemWorkflowRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    features = {"headless-desktop-system-workflow-unit", "headless-desktop-system-workflow-types",
                "headless-desktop-system-workflow-nodenext", "headless-desktop-system-workflow-thin-types", "headless-desktop-system-workflow-thin-build",
                "headless-desktop-system-worker-unit"}

    def select(self, paths=None, required=("architecture",), root=None):
        return {item["id"]: item for item in catalog.plan(root or self.root,
            list(catalog.DESKTOP_SYSTEM_WORKFLOW_SCOPE if paths is None else paths), list(required), "a" * 64)["selected"]}

    def copy_support(self, root):
        for name in (*catalog.DESKTOP_SYSTEM_WORKFLOW_REQUIRED, "dev-tools/config/contributor-check-profiles.json"):
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((self.root / name).read_bytes())

    def assert_generic(self, checks):
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_exact_scope_uses_original_driver_sdk_and_proof_regressions(self):
        checks = self.select()
        self.assertEqual(set(checks), self.features | {"architecture", "documentation", "agent-support", "control-plane", "managed-headless-browser-live-fixture"})
        for name in catalog.DESKTOP_SYSTEM_WORKFLOW_TESTS:
            self.assertIn(name, checks["headless-desktop-system-workflow-unit"]["argv"])
        self.assertIn("--strict", checks["headless-desktop-system-workflow-types"]["argv"])
        self.assertIn("--allowJs", checks["headless-desktop-system-workflow-types"]["argv"])
        self.assertIn("NodeNext", checks["headless-desktop-system-workflow-nodenext"]["argv"])
        self.assertIn("apps/thin-client/tsconfig.json", checks["headless-desktop-system-workflow-thin-types"]["argv"])
        self.assertIn("node_modules/vite/bin/vite.js", checks["headless-desktop-system-workflow-thin-build"]["argv"])
        self.assertIn("dev-tools.helpers.tests.test_control_plane_headless_desktop_system_workflow", checks["control-plane"]["argv"])

    def test_each_owned_source_selects_feature_checks_but_never_launches_native_apps(self):
        for name in catalog.DESKTOP_SYSTEM_WORKFLOW_CODE:
            checks = self.select([name])
            self.assertTrue(self.features <= checks.keys())
            self.assertNotIn("headless-desktop-system-workflow-journey", checks)
            self.assertFalse(any(identity.startswith("completion-") for identity in checks))

    def test_native_case_is_explicit_fixed_and_retains_its_original_focus_guard(self):
        checks = self.select(required=("headless-desktop-system-workflow-journey",))
        self.assertEqual(checks["headless-desktop-system-workflow-journey"]["argv"][1:],
            ["--import", "tsx", "dev-tools/scripts/qualification/visual-composer/desktop-headless-system-workflow.ts"])
        self.assertIn("headless-desktop-asset-workflow-journey", self.select(required=("headless-desktop-asset-workflow-journey",)))
        real = self.select(required=("headless-desktop-pretrained-system-workflow-journey",))
        self.assertEqual(real["headless-desktop-pretrained-system-workflow-journey"]["argv"][1:],
            ["--import", "tsx", "dev-tools/scripts/qualification/visual-composer/desktop-headless-pretrained-system-workflow.ts"])
        self.assertEqual(real["headless-desktop-system-worker-unit"]["argv"][1:], ["-B", "-m", "unittest", "discover", "-s",
            "dev-tools/scripts/qualification/tests", "-p", "test_headless_dataset_runtime_worker.py"])
        for command in checks.values():
            for unwanted in ("test:all", "test:ai", "headless-real-tiny-training"):
                self.assertNotIn(unwanted, " ".join(command["argv"]))

    def test_explicit_task_outcome_journeys_survive_the_known_correction_scope(self):
        paths = ["dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-headless-systems.e2e.spec.ts",
                 catalog.DESKTOP_SYSTEM_WORKFLOW_CONTROLLER, "apps/desktop/README.md", "dev-tools/README.md",
                 "docs/diagnostics/ai-development-control-plane.md", "docs/security/headless-system-builder-threat-model.md",
                 "dev-tools/scripts/qualification/visual-composer/headless-pretrained-system-fixture.ts",
                 "dev-tools/scripts/qualification/visual-composer/headless-pretrained-system-model-seed.ts",
                 "dev-tools/scripts/qualification/tests/headless-pretrained-system-fixture.unit.test.ts",
                 "dev-tools/scripts/qualification/visual-composer/headless-system-workflow-journey.ts",
                 "dev-tools/scripts/qualification/tests/headless-system-workflow-journey.unit.test.ts"]
        native = {"headless-desktop-pretrained-system-workflow-journey", "headless-desktop-system-workflow-journey",
                  "headless-context-desktop-journey"}
        checks = self.select(paths, required=tuple(sorted(native | {"documentation", "agent-support", "architecture"})))
        self.assertTrue(native <= checks.keys())
        self.assertTrue(self.features <= checks.keys())
        self.assertIn("dev-tools.helpers.tests.test_control_plane_headless_desktop_system_workflow", checks["control-plane"]["argv"])
        self.assertFalse(any(identity.startswith("completion-") for identity in checks))
        source_only = self.select(paths)
        self.assertTrue(self.features <= source_only.keys())
        self.assertFalse(native.intersection(source_only))

    def test_unknown_missing_controller_and_explicit_framework_requests_keep_fallback(self):
        for paths, required in (([*catalog.DESKTOP_SYSTEM_WORKFLOW_SCOPE, "modules/domain/unrelated.ts"], ("architecture",)),
            ([p for p in catalog.DESKTOP_SYSTEM_WORKFLOW_SCOPE if p != catalog.DESKTOP_SYSTEM_WORKFLOW_CONTROLLER], ("architecture",)),
            (None, ("control-plane",)), (None, ("focused-tests",))):
            self.assert_generic(self.select(paths, required))

    def test_diagnostic_source_scope_keeps_file_and_privacy_tests_without_model_execution(self):
        paths = ["dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-headless-systems.e2e.spec.ts",
                 "dev-tools/scripts/qualification/visual-composer/headless-pretrained-system-fixture.ts",
                 "dev-tools/scripts/qualification/tests/headless-pretrained-system-fixture.unit.test.ts",
                 catalog.DESKTOP_SYSTEM_WORKFLOW_CONTROLLER, "docs/diagnostics/ai-development-control-plane.md",
                 "docs/security/headless-system-builder-threat-model.md"]
        checks = self.select(paths)
        self.assertTrue(self.features <= checks.keys())
        for native in ("headless-desktop-pretrained-system-workflow-journey", "headless-desktop-system-workflow-journey",
                       "headless-context-desktop-journey"):
            self.assertNotIn(native, checks)
        self.assertIn("dev-tools.helpers.tests.test_control_plane_headless_desktop_system_workflow", checks["control-plane"]["argv"])

    def test_short_model_profile_keeps_exact_old_source_conservation_and_focused_feature_coverage(self):
        paths = ["dev-tools/scripts/qualification/visual-composer/headless-model-window-profile.ts",
                 "dev-tools/scripts/qualification/tests/headless-model-window-profile.unit.test.ts",
                 "dev-tools/scripts/qualification/visual-composer/e2e/headless-desktop-fixture.ts",
                 "dev-tools/scripts/qualification/visual-composer/headless-pretrained-system-fixture.ts",
                 "dev-tools/scripts/qualification/tests/headless-pretrained-system-fixture.unit.test.ts",
                 "dev-tools/scripts/qualification/visual-composer/headless-dataset-runtime-worker.py",
                 "dev-tools/scripts/qualification/tests/test_headless_dataset_runtime_worker.py",
                 "dev-tools/helpers/control_plane/catalog.py", catalog.DESKTOP_SYSTEM_WORKFLOW_CONTROLLER,
                 "docs/diagnostics/ai-development-control-plane.md", "docs/security/headless-system-builder-threat-model.md"]
        checks = self.select(paths)
        self.assertTrue(self.features <= checks.keys())
        self.assertIn("dev-tools.helpers.tests.test_control_plane_headless_desktop_system_workflow", checks["control-plane"]["argv"])
        self.assertNotIn("headless-desktop-pretrained-system-workflow-journey", checks)
        for path in (paths[0], paths[2]):
            expected, replacements = catalog.DESKTOP_SYSTEM_WORKFLOW_GUARDS[path]
            self.assertTrue(replacements)
            self.assertTrue(catalog._asset_bridge_only(self.root, [path], {path: (expected, replacements)}))
            self.assertFalse(catalog._asset_bridge_only(self.root, [path], {path: ("0" * 64, replacements)}))
        self.assert_generic(self.select([*paths, "modules/domain/unknown.ts"]))
        self.assert_generic(self.select(paths, required=("control-plane",)))

    def test_missing_or_nonregular_support_and_changed_original_policy_keep_fallback(self):
        with tempfile.TemporaryDirectory(prefix="desktop-system-routing-") as directory:
            root = Path(directory).resolve()
            self.copy_support(root)
            self.assertFalse("dev-tools/helpers/run_control_plane_tests.py" in self.select(root=root)["control-plane"]["argv"])
            name = catalog.DESKTOP_SYSTEM_WORKFLOW_TESTS[-1]
            target = root / name
            original = target.read_bytes()
            target.unlink()
            self.assert_generic(self.select(root=root))
            target.mkdir()
            self.assert_generic(self.select(root=root))
            target.rmdir()
            target.write_bytes(original)
            for name in catalog.DESKTOP_SYSTEM_WORKFLOW_GUARDS:
                target = root / name
                original = target.read_bytes()
                target.write_bytes(original + b"\n// Changed original security or ownership policy.\n")
                self.assert_generic(self.select(root=root))
                target.write_bytes(original)

    def test_prerequisites_and_coverage_stay_bounded(self):
        profile = catalog.PUBLISHED_FORM_CHECKS["headless-desktop-system-workflow-unit"]
        worker = catalog.PUBLISHED_FORM_CHECKS["headless-desktop-system-worker-unit"]
        self.assertLessEqual(len(catalog.DESKTOP_SYSTEM_WORKFLOW_REQUIRED), 64)
        self.assertLessEqual(len(profile["automatic_required_files"]), 16)
        self.assertLessEqual(len(worker["automatic_required_files"]), 16)
        self.assertEqual(set(worker["automatic_required_files"]),
                         set(catalog.DESKTOP_PRETRAINED_SYSTEM_CODE + catalog.DESKTOP_SYSTEM_WORKER_FIXTURE))
        self.assertTrue(set(profile["automatic_coverage_sources"]) <= set(profile["sources"]))

    def test_every_new_prerequisite_still_withholds_focused_framework_narrowing_when_missing(self):
        with tempfile.TemporaryDirectory(prefix="pretrained-system-routing-") as directory:
            root = Path(directory)
            self.copy_support(root)
            for name in catalog.DESKTOP_PRETRAINED_SYSTEM_REQUIRED:
                target = root / name
                original = target.read_bytes()
                target.unlink()
                self.assert_generic(self.select(root=root))
                target.write_bytes(original)

    def test_unavailable_automatic_prerequisites_keep_generic_framework_checks(self):
        with mock.patch.object(catalog, "_automatic_files_available", return_value=False):
            self.assert_generic(self.select())


if __name__ == "__main__":
    unittest.main()
