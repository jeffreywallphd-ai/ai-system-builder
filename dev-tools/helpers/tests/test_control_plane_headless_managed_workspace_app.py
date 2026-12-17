"""Require the original app, browser and Workspace checks for this slice."""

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


class ManagedWorkspaceAppRoutingTests(unittest.TestCase):
    def test_managed_app_and_original_browser_regressions_are_selected(self):
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            selected = checks(catalog.MANAGED_WORKSPACE_APP_SCOPE)
        self.assertEqual(set(selected), catalog.MANAGED_WORKSPACE_APP_CHECKS)
        expected = catalog.MANAGED_WORKSPACE_APP_TESTS
        self.assertEqual(tuple(selected["headless-managed-workspace-app-test"]["argv"][-len(expected):]), expected)
        self.assertIn(catalog.MANAGED_WORKSPACE_APP_BROWSER_TEST, selected["headless-managed-workspace-app-browser-client"]["argv"])
        self.assertIn(catalog.MANAGED_WORKSPACE_APP_CONTROLLER, selected["control-plane"]["argv"])

    def test_changed_or_unavailable_owner_and_explicit_generic_keep_normal_routing(self):
        scope = catalog.MANAGED_WORKSPACE_APP_SCOPE
        for guard in ("_DeferredSupport", "_asset_bridge_only"):
            with self.subTest(guard=guard), patch.object(catalog, guard, return_value=False):
                self.assertIn("focused-tests", checks(scope))
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            self.assertIn("focused-tests", checks(scope, (*REQUIRED, "control-plane")))
            self.assertIn("focused-tests", checks((*scope, "apps/server/src/createServer.ts")))
