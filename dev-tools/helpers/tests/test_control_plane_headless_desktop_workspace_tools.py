"""Keep the Desktop Workspace tool checks and existing schemas together."""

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


class DesktopWorkspaceToolsRoutingTests(unittest.TestCase):
    def test_original_clients_and_generated_reference_run_together(self):
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            selected = checks(catalog.DESKTOP_WORKSPACE_TOOLS_SCOPE)
        self.assertEqual(set(selected), catalog.DESKTOP_WORKSPACE_TOOLS_CHECKS)
        expected = catalog.DESKTOP_WORKSPACE_TOOLS_TESTS
        self.assertEqual(tuple(selected["headless-desktop-workspace-tools-test"]["argv"][-len(expected):]), expected)
        self.assertIn(catalog.DESKTOP_WORKSPACE_TOOLS_REFERENCE_TEST, selected["headless-desktop-workspace-tools-reference"]["argv"])
        self.assertIn(catalog.DESKTOP_WORKSPACE_TOOLS_CONTROLLER, selected["control-plane"]["argv"])

    def test_unavailable_reference_or_edited_shared_sources_keep_existing_routing(self):
        scope = catalog.DESKTOP_WORKSPACE_TOOLS_SCOPE
        for failed_check in ("_DeferredSupport", "_asset_bridge_only"):
            with self.subTest(check=failed_check), patch.object(catalog, failed_check, return_value=False):
                self.assertGreater(len(checks(scope)), len(catalog.DESKTOP_WORKSPACE_TOOLS_CHECKS))
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            self.assertGreater(len(checks(scope, (*REQUIRED, "control-plane"))), len(catalog.DESKTOP_WORKSPACE_TOOLS_CHECKS))
