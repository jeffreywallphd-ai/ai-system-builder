"""Require Settings policy, wire validation, and original Desktop regressions."""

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
