"""Keep Workspace ownership and the original host regression tests together."""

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


class ManagedWorkspaceOwnerRoutingTests(unittest.TestCase):
    def test_private_owner_and_original_consumers_are_checked_together(self):
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            selected = checks(catalog.MANAGED_WORKSPACE_OWNER_SCOPE)
        self.assertEqual(set(selected), catalog.MANAGED_WORKSPACE_OWNER_CHECKS)
        expected = catalog.MANAGED_WORKSPACE_OWNER_TESTS
        self.assertEqual(tuple(selected["headless-managed-workspace-owner-test"]["argv"][-len(expected):]), expected)
        self.assertIn(catalog.MANAGED_WORKSPACE_OWNER_CONTROLLER, selected["control-plane"]["argv"])

    def test_unavailable_support_changed_owner_and_explicit_generic_keep_regular_checks(self):
        scope = catalog.MANAGED_WORKSPACE_OWNER_SCOPE
        for guard in ("_DeferredSupport", "_asset_bridge_only"):
            with self.subTest(guard=guard), patch.object(catalog, guard, return_value=False):
                self.assertIn("focused-tests", checks(scope))
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            self.assertIn("focused-tests", checks(scope, (*REQUIRED, "control-plane")))
            self.assertIn("focused-tests", checks((*scope, "modules/hosts/server/composition/composeServerHost.ts")))
