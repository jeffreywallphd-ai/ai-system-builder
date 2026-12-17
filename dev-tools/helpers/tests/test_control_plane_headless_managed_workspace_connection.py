"""Verify the Managed connector with the exact route, SDK and older profiles."""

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


class ManagedWorkspaceConnectionRoutingTests(unittest.TestCase):
    def test_independent_connector_requires_original_profiles_and_transport_tests(self):
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            selected = checks(catalog.MANAGED_WORKSPACE_CONNECTION_SCOPE)
        self.assertEqual(set(selected), catalog.MANAGED_WORKSPACE_CONNECTION_CHECKS)
        expected = catalog.MANAGED_WORKSPACE_CONNECTION_TESTS
        self.assertEqual(tuple(selected["headless-managed-workspace-connection-test"]["argv"][-len(expected):]), expected)
        self.assertIn(catalog.DESKTOP_WORKSPACE_TOOLS_REFERENCE_TEST, selected["headless-desktop-workspace-tools-reference"]["argv"])
        self.assertIn(catalog.MANAGED_WORKSPACE_CONNECTION_CONTROLLER, selected["control-plane"]["argv"])

    def test_scope_change_or_generic_request_retains_ordinary_routing(self):
        scope = catalog.MANAGED_WORKSPACE_CONNECTION_SCOPE
        for guard in ("_DeferredSupport", "_asset_bridge_only"):
            with self.subTest(guard=guard), patch.object(catalog, guard, return_value=False):
                self.assertIn("focused-tests", checks(scope))
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            self.assertIn("focused-tests", checks(scope, (*REQUIRED, "control-plane")))
            self.assertIn("focused-tests", checks((*scope, "modules/contracts/headless/headless-read-request.ts")))
