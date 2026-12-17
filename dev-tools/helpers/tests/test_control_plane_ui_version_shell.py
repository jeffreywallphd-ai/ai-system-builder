import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class UIVersionShellRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    required = ("documentation", "architecture", catalog.UI_VERSION_SHELL_VITEST)

    def selection(self, paths, required=None):
        plan = catalog.plan(self.root, list(paths), list(required or self.required), "1" * 64)
        return {row["id"]: row for row in plan["selected"]}, plan["coverage"]

    def test_complete_shell_slice_keeps_current_companions_and_runs_both_host_and_shared_tests(self):
        scope = catalog.UI_VERSION_SHELL_SCOPE
        baseline, _ = self.selection(scope, ("documentation", "architecture"))
        self.assertIn("focused-tests", baseline)
        self.assertIn("operational-ui", baseline)
        with patch.object(catalog._DeferredSupport, "__bool__", return_value=True):
            selected, coverage = self.selection(scope)
        self.assertNotIn("focused-tests", selected)
        self.assertNotIn("operational-ui", selected)
        self.assertEqual(set(baseline) - {"focused-tests", "operational-ui"}, set(selected) -
                         {catalog.UI_VERSION_SHELL_VITEST, catalog.UI_VERSION_SHELL_NODE})
        self.assertEqual(selected[catalog.UI_VERSION_SHELL_VITEST]["argv"][-len(catalog.UI_VERSION_SHELL_VITEST_FILES):],
                         list(catalog.UI_VERSION_SHELL_VITEST_FILES))
        self.assertEqual(selected[catalog.UI_VERSION_SHELL_NODE]["argv"][-len(catalog.UI_VERSION_SHELL_NODE_FILES):],
                         list(catalog.UI_VERSION_SHELL_NODE_FILES))
        for check_ids in coverage.values():
            self.assertIn(catalog.UI_VERSION_SHELL_VITEST, check_ids)
            self.assertNotIn("operational-ui", check_ids)

    def test_settings_test_has_independent_focused_coverage_before_switch_files_exist(self):
        scope = catalog.UI_SETTINGS_SECTION_SCOPE
        required = ("architecture", catalog.UI_SETTINGS_SECTION_LOADING)
        selected, coverage = self.selection(scope, required)
        self.assertTrue({catalog.UI_SETTINGS_SECTION_LOADING, catalog.UI_SETTINGS_SECTION_BROWSER,
                         "architecture"} <= set(selected))
        self.assertNotIn("operational-ui", selected)
        self.assertNotIn("focused-tests", selected)
        self.assertIn(scope[0], selected[catalog.UI_SETTINGS_SECTION_LOADING]["argv"])
        self.assertIn(catalog.UI_SETTINGS_SECTION_LOADING, coverage[scope[0]])

    def test_explicit_operational_check_remains_for_either_scope(self):
        with patch.object(catalog._DeferredSupport, "__bool__", return_value=True):
            for scope, check in ((catalog.UI_VERSION_SHELL_SCOPE, catalog.UI_VERSION_SHELL_VITEST),
                                 (catalog.UI_SETTINGS_SECTION_SCOPE, catalog.UI_SETTINGS_SECTION_LOADING)):
                selected, _ = self.selection(scope, ("architecture", check, "operational-ui"))
                self.assertIn("operational-ui", selected)
                self.assertIn("focused-tests", selected)

    def test_settings_does_not_narrow_mixed_changes_or_an_incomplete_cohort(self):
        scope = catalog.UI_SETTINGS_SECTION_SCOPE
        required = ("architecture", catalog.UI_SETTINGS_SECTION_LOADING)
        selected, _ = self.selection((*scope, "apps/desktop/src/renderer/components/layout/AppShell.tsx"), required)
        self.assertIn("operational-ui", selected)
        self.assertNotIn(catalog.UI_SETTINGS_SECTION_BROWSER, selected)
        with patch.object(catalog._DeferredSupport, "__bool__", return_value=False):
            selected, _ = self.selection(scope, required)
            broad, _ = self.selection(scope, ("architecture",))
        self.assertIn("focused-tests", selected)
        self.assertEqual(set(selected) - {catalog.UI_SETTINGS_SECTION_LOADING}, set(broad))

    def test_unknown_source_or_explicit_generic_request_keeps_general_coverage(self):
        with patch.object(catalog._DeferredSupport, "__bool__", return_value=True):
            for paths, check_ids in (
                ((*catalog.UI_VERSION_SHELL_SCOPE, "apps/thin-client/src/App.tsx"), self.required),
                (catalog.UI_VERSION_SHELL_SCOPE, (*self.required, "focused-tests")),
            ):
                selected, _ = self.selection(paths, check_ids)
                self.assertTrue("focused-tests" in selected, tuple(selected))
                self.assertIn("operational-ui", selected)

    def test_missing_fixture_keeps_generic_coverage(self):
        with patch.object(catalog._DeferredSupport, "__bool__", return_value=False):
            selected, _ = self.selection(catalog.UI_VERSION_SHELL_SCOPE)
        self.assertTrue("focused-tests" in selected, tuple(selected))

    def test_no_change_qualification_selects_both_shells_and_current_inventory(self):
        required = (*self.required, "agent-support", catalog.UI_VERSION_SWITCH_INVENTORY)
        with patch.object(catalog._DeferredSupport, "__bool__", return_value=True):
            selected, coverage = self.selection((), required)
        self.assertEqual(set(selected), set(required) | {catalog.UI_VERSION_SHELL_NODE})
        self.assertEqual(coverage, {})
        self.assertEqual(selected[catalog.UI_VERSION_SWITCH_INVENTORY]["argv"][-1],
                         catalog.UI_VERSION_SWITCH_INVENTORY_TEST)

    def test_no_change_qualification_requires_its_inventory_and_shell_fixtures(self):
        required = (*self.required, catalog.UI_VERSION_SWITCH_INVENTORY)
        with patch.object(catalog._DeferredSupport, "__bool__", return_value=False):
            with self.assertRaises(catalog.ControlError) as refusal:
                self.selection((), required)
        self.assertEqual(refusal.exception.code, "verification.missing-support")
        with patch.object(catalog._DeferredSupport, "__bool__", return_value=True):
            selected, _ = self.selection((), (*required, "operational-ui"))
        self.assertIn("operational-ui", selected)
        self.assertIn("focused-tests", selected)

    def test_desktop_recovery_uses_original_startup_and_inventory_checks(self):
        required = ("documentation", "architecture", catalog.UI_DESKTOP_RECOVERY_STARTUP, catalog.UI_VERSION_SWITCH_INVENTORY)
        self.assertTrue(catalog._ui_desktop_recovery_support(self.root))
        selected, coverage = self.selection(catalog.UI_DESKTOP_RECOVERY_SCOPE, required)
        self.assertEqual(set(selected), set(required))
        self.assertIn(catalog.UI_DESKTOP_RECOVERY_STARTUP, coverage[catalog.UI_DESKTOP_RECOVERY_SCOPE[0]])

    def test_desktop_recovery_retains_fallback_for_changed_tests_or_other_changes(self):
        scope = catalog.UI_DESKTOP_RECOVERY_SCOPE
        required = ("documentation", "architecture", catalog.UI_DESKTOP_RECOVERY_STARTUP, catalog.UI_VERSION_SWITCH_INVENTORY)
        for tests in [list(catalog.UI_DESKTOP_RECOVERY_TESTS[:1]), dict.fromkeys(catalog.UI_DESKTOP_RECOVERY_TESTS)]:
            profile = {"profiles": {catalog.UI_DESKTOP_RECOVERY_STARTUP: {"test_paths": tests}}}
            with patch.object(catalog, "read_json", return_value=profile):
                self.assertFalse(catalog._ui_desktop_recovery_support(self.root))
        with patch.object(catalog, "_ui_desktop_recovery_support", return_value=False):
            selected, _ = self.selection(scope, required)
        self.assertIn("focused-tests", selected)
        for paths, explicit in [(scope, (*required, "focused-tests")), (scope, (*required, "operational-ui")),
                                (scope, (*required, catalog.UI_VERSION_SHELL_VITEST)),
                                (scope, (*required, catalog.UI_SETTINGS_SECTION_LOADING)),
                                (scope, required[:-1]), ((*scope, "apps/desktop/src/main/index.ts"), required)]:
            selected, _ = self.selection(paths, explicit)
            self.assertIn("focused-tests", selected)

    def test_workspace_gate_slice_routes_each_regression_to_its_original_test_runner(self):
        required = (*self.required, catalog.UI_VERSION_SWITCH_INVENTORY)
        with patch.object(catalog._DeferredSupport, "__bool__", return_value=True):
            selected, coverage = self.selection(catalog.UI_WORKSPACE_GATE_SCOPE, required)
        self.assertNotIn("focused-tests", selected)
        self.assertNotIn("operational-ui", selected)
        self.assertIn(catalog.UI_VERSION_SWITCH_INVENTORY, selected)
        self.assertIn(catalog.UI_VERSION_SWITCH_INVENTORY, coverage[catalog.UI_VERSION_SWITCH_INVENTORY_DATA])
        self.assertEqual(selected[catalog.UI_VERSION_SHELL_NODE]["argv"][-1], catalog.UI_WORKSPACE_GATE_NODE)
        self.assertEqual(selected[catalog.UI_VERSION_SHELL_VITEST]["argv"][-len(catalog.UI_WORKSPACE_GATE_VITEST):],
                         list(catalog.UI_WORKSPACE_GATE_VITEST))
        for path in catalog.UI_WORKSPACE_SWITCHERS:
            self.assertTrue({catalog.UI_VERSION_SHELL_VITEST, catalog.UI_VERSION_SHELL_NODE} <= set(coverage[path]))

    def test_workspace_gate_slice_retains_coverage_for_missing_support_and_other_requests(self):
        scope = catalog.UI_WORKSPACE_GATE_SCOPE
        exact = (*self.required, catalog.UI_VERSION_SWITCH_INVENTORY)
        with patch.object(catalog._DeferredSupport, "__bool__", return_value=False):
            selected, _ = self.selection(scope, exact)
        self.assertIn("focused-tests", selected)
        with patch.object(catalog._DeferredSupport, "__bool__", return_value=True):
            for paths, required in [(scope, (*exact, "focused-tests")),
                                    (scope, (*exact, catalog.UI_SETTINGS_SECTION_LOADING)),
                                    (scope, self.required), (scope[:-1], exact),
                                    ((*scope, "apps/desktop/src/main/index.ts"), exact)]:
                selected, _ = self.selection(paths, required)
                self.assertIn("focused-tests", selected)
                self.assertNotIn(catalog.UI_WORKSPACE_GATE_NODE, selected.get(catalog.UI_VERSION_SHELL_NODE, {}).get("argv", []))

    def test_home_scope_keeps_both_clients_and_original_dashboard_runners(self):
        exact = (*self.required, catalog.UI_VERSION_SWITCH_INVENTORY, "agent-support")
        scope = catalog.UI_HOME_SCOPE
        with patch.object(catalog._DeferredSupport, "__bool__", return_value=True):
            selected, coverage = self.selection(tuple(reversed(scope)), exact)
        self.assertEqual(set(selected), {*exact, catalog.UI_VERSION_SHELL_NODE})
        for identity, original, extra in (
            (catalog.UI_VERSION_SHELL_VITEST, catalog.UI_VERSION_SHELL_VITEST_FILES, catalog.UI_HOME_VITEST),
            (catalog.UI_VERSION_SHELL_NODE, catalog.UI_VERSION_SHELL_NODE_FILES, catalog.UI_HOME_NODE),
        ):
            tests = [*original, *extra]
            self.assertEqual(selected[identity]["argv"][-len(tests):], tests)
            self.assertEqual(len(tests), len(set(tests)))
            for path in scope:
                self.assertIn(identity, coverage[path])
                self.assertNotIn("focused-tests", coverage[path])
        self.assertIn("dev-tools/scripts/qualification/tests/redesigned-home.ui.test.tsx", catalog.UI_HOME_VITEST)
        self.assertIn("modules/ui/shared/styles/tests/page-dashboard-layout.unit.test.ts", catalog.UI_HOME_NODE)
        self.assertEqual(len([p for p in scope if p.endswith(".webp")]), 6)

    def test_home_gate_never_admits_unrelated_or_missing_support(self):
        exact = (*self.required, catalog.UI_VERSION_SWITCH_INVENTORY)
        scope = catalog.UI_HOME_SCOPE
        for paths, required, support in (
            (scope, exact, False), (scope, self.required, True),
            (scope, ("documentation", "architecture", catalog.UI_VERSION_SWITCH_INVENTORY), True),
            (scope[:-1], exact, True), ((*scope, "apps/desktop/src/main/index.ts"), exact, True),
            ((*scope, "modules/ui/shared/assets/illustrations/home-other.webp"), exact, True),
            (scope, (*exact, "focused-tests"), True), (scope, (*exact, "operational-ui"), True),
            (scope, (*exact, catalog.UI_SETTINGS_SECTION_LOADING), True),
        ):
            with self.subTest(files=len(paths), checks=required, support=support), \
                    patch.object(catalog._DeferredSupport, "__bool__", return_value=support):
                selected, _ = self.selection(paths, required)
                self.assertIn("focused-tests", selected)
                if "operational-ui" in required:
                    self.assertIn("operational-ui", selected)
                self.assertNotIn(catalog.UI_HOME_VITEST[0], selected.get(catalog.UI_VERSION_SHELL_VITEST, {}).get("argv", []))

    def test_preferences_scope_preserves_both_drawer_and_settings_coverage(self):
        exact = (*self.required, catalog.UI_VERSION_SWITCH_INVENTORY, "agent-support")
        scope = catalog.UI_PREFERENCES_SCOPE
        with patch.object(catalog._DeferredSupport, "__bool__", return_value=True):
            selected, coverage = self.selection(tuple(reversed(scope)), exact)
        self.assertEqual(set(selected), {*exact, catalog.UI_VERSION_SHELL_NODE, "frontier-drawer-ui",
                                         "frontier-drawer-types", "frontier-drawer-node", "frontier-drawer-thin-build"})
        tests = [*catalog.UI_VERSION_SHELL_VITEST_FILES, *catalog.UI_PREFERENCES_VITEST]
        self.assertEqual(selected[catalog.UI_VERSION_SHELL_VITEST]["argv"][-len(tests):], tests)
        self.assertEqual(len(tests), len(set(tests)))
        for path in scope:
            self.assertIn(catalog.UI_VERSION_SHELL_VITEST, coverage[path])
            self.assertNotIn("focused-tests", coverage[path])
        self.assertIn("dev-tools/scripts/qualification/tests/redesigned-settings.ui.test.tsx", tests)
        self.assertIn("apps/thin-client/src/pages/tests/assistant-settings.ui.test.tsx", tests)
        self.assertIn("apps/desktop/src/renderer/features/settings/tests/settings-panel.unit.test.tsx", tests)

    def test_preferences_gate_never_admits_unrelated_or_missing_support(self):
        exact = (*self.required, catalog.UI_VERSION_SWITCH_INVENTORY)
        scope = catalog.UI_PREFERENCES_SCOPE
        for paths, required, support in (
            (scope, exact, False), (scope, self.required, True),
            (scope, ("documentation", "architecture", catalog.UI_VERSION_SWITCH_INVENTORY), True),
            (scope[:-1], exact, True), ((*scope, "apps/desktop/src/main/index.ts"), exact, True),
            ((*scope, "modules/ui/shared/settings/SettingField.tsx"), exact, True),
            (scope, (*exact, "focused-tests"), True), (scope, (*exact, "operational-ui"), True),
            (scope, (*exact, catalog.UI_SETTINGS_SECTION_LOADING), True),
        ):
            with self.subTest(files=len(paths), checks=required, support=support), \
                    patch.object(catalog._DeferredSupport, "__bool__", return_value=support):
                selected, _ = self.selection(paths, required)
                self.assertIn("focused-tests", selected)
                if "operational-ui" in required:
                    self.assertIn("operational-ui", selected)
                self.assertNotIn(catalog.UI_PREFERENCES_VITEST[0], selected.get(catalog.UI_VERSION_SHELL_VITEST, {}).get("argv", []))

    def test_settings_scope_does_not_extend_the_controller_allowance(self):
        source = (self.root / catalog.UI_VERSION_SHELL_CATALOG).read_bytes()
        with patch.object(catalog._DeferredSupport, "__bool__", return_value=True), patch.object(catalog, "confined_path") as owner:
            stream = owner.return_value.open.return_value.__enter__.return_value
            stream.read.return_value = source + b"\n# unrelated catalog change\n"
            self.assertFalse(catalog._ui_version_shell_routing_only(self.root))

    def test_controller_only_route_refuses_a_wider_catalog_delta(self):
        scope = catalog.UI_VERSION_SHELL_ROUTING_SCOPE
        with patch.object(catalog, "_ui_version_shell_routing_only", return_value=True):
            selected, _ = self.selection(scope, ("documentation", "agent-support"))
        self.assertEqual(set(selected), {"control-plane", "documentation", "agent-support"})
        self.assertIn(catalog.UI_VERSION_SHELL_CONTROLLER, selected["control-plane"]["argv"])
        with patch.object(catalog, "_ui_version_shell_routing_only", return_value=False):
            selected, _ = self.selection(scope, ("documentation", "agent-support"))
        self.assertNotIn(catalog.UI_VERSION_SHELL_CONTROLLER, selected["control-plane"]["argv"])
