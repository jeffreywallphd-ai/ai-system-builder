"""Require Settings policy, wire validation, and original host regressions."""

from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
REQUIRED = ("documentation", "architecture", "agent-support")


def checks(paths, required=REQUIRED):
    plan = catalog.plan(ROOT, list(paths), list(required), "a" * 64)
    return {check["id"]: check for check in plan["selected"]}


class SettingsReadinessRoutingTests(unittest.TestCase):
    def test_the_original_policy_and_finite_wire_checks_stay_together(self):
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            selected = checks(catalog.HEADLESS_SETTINGS_READINESS_SCOPE)
        self.assertEqual(set(selected), catalog.HEADLESS_SETTINGS_READINESS_CHECKS)
        expected = catalog.HEADLESS_SETTINGS_READINESS_TESTS
        self.assertEqual(tuple(selected["headless-settings-readiness-test"]["argv"][-len(expected):]), expected)
        self.assertIn(catalog.HEADLESS_SETTINGS_READINESS_CONTROLLER, selected["control-plane"]["argv"])

    def test_a_broader_scope_or_different_owner_uses_normal_routing(self):
        scope = catalog.HEADLESS_SETTINGS_READINESS_SCOPE
        for guard in ("_DeferredSupport", "_asset_bridge_only"):
            with self.subTest(guard=guard), patch.object(catalog, guard, return_value=False):
                self.assertIn("focused-tests", checks(scope))
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            self.assertIn("focused-tests", checks(scope, (*REQUIRED, "control-plane")))
            self.assertIn("focused-tests", checks((*scope, "modules/hosts/server/composition/composeManagedAgentReads.ts")))

    def test_the_managed_owner_adds_tenant_policy_regression_and_server_build(self):
        scope = catalog.MANAGED_SETTINGS_READINESS_SCOPE
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            selected = checks(scope)
            broader = checks((*scope, "modules/hosts/desktop/composition/composeDesktopHost.ts"))
        self.assertNotIn(catalog.HEADLESS_SETTINGS_READINESS_CONTROLLER, broader["control-plane"]["argv"])
        self.assertEqual(set(selected), catalog.MANAGED_SETTINGS_READINESS_CHECKS)
        self.assertEqual(selected["headless-managed-settings-readiness-test"]["argv"][-1], catalog.MANAGED_SETTINGS_READINESS_TEST)
        self.assertIn("headless-public-approved-build-server-build", selected)
        self.assertIn(catalog.HEADLESS_SETTINGS_READINESS_CONTROLLER, selected["control-plane"]["argv"])

    def test_the_app_tool_requires_scope_and_keeps_both_hosts_and_sdk_reference(self):
        scope = catalog.APP_SETTINGS_READINESS_SCOPE
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            selected = checks(scope)
        self.assertEqual(set(selected), catalog.APP_SETTINGS_READINESS_CHECKS)
        expected = catalog.APP_SETTINGS_READINESS_TESTS
        self.assertEqual(tuple(selected["headless-app-settings-readiness-test"]["argv"][-len(expected):]), expected)
        self.assertIn("headless-desktop-workspace-tools-reference", selected)
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=False):
            self.assertNotIn(catalog.HEADLESS_SETTINGS_READINESS_CONTROLLER, checks(scope)["control-plane"]["argv"])

    def test_exact_external_refusal_keeps_runtime_and_strict_wire_checks(self):
        scope = catalog.EXTERNAL_SETTINGS_SCOPE
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            selected = checks(scope, (*REQUIRED, catalog.EXTERNAL_SETTINGS_BOUNDARY))
        self.assertEqual(set(selected), catalog.EXTERNAL_SETTINGS_CHECKS)
        self.assertIn(catalog.APP_SETTINGS_READINESS_CHANGED_TESTS[1], selected[catalog.EXTERNAL_SETTINGS_BOUNDARY]["argv"])
        self.assertIn(catalog.EXTERNAL_SETTINGS_FORWARDER, selected["headless-training-public-desktop-mcp-types"]["argv"])
        self.assertIn(catalog.HEADLESS_SETTINGS_READINESS_CONTROLLER, selected["control-plane"]["argv"])

    def test_external_refusal_never_narrows_other_forwarder_or_explicit_full_checks(self):
        scope = catalog.EXTERNAL_SETTINGS_SCOPE
        required = (*REQUIRED, catalog.EXTERNAL_SETTINGS_BOUNDARY)
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            for paths, requested in ((scope, REQUIRED), (scope, (*required, "control-plane")),
                                     ((*scope, "modules/hosts/server/composition/composeServerHost.ts"), required)):
                self.assertNotEqual(set(checks(paths, requested)), catalog.EXTERNAL_SETTINGS_CHECKS)
        for guard in ("_DeferredSupport", "_asset_bridge_only"):
            with self.subTest(guard=guard), patch.object(catalog, guard, return_value=False):
                self.assertNotEqual(set(checks(scope, required)), catalog.EXTERNAL_SETTINGS_CHECKS)
