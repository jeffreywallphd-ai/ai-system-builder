"""Check bounded routing for the workspace preparation owner and contract."""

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


class WorkspaceIntentRoutingTests(unittest.TestCase):
    def test_exact_slice_covers_new_preparation_and_original_workspace_creation(self):
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            selected = checks(catalog.WORKSPACE_INTENT_SCOPE)
        self.assertEqual(set(selected), catalog.WORKSPACE_INTENT_CHECKS)
        self.assertIn(catalog.WORKSPACE_INTENT_CONTROLLER, selected["control-plane"]["argv"])
        for path in catalog.WORKSPACE_INTENT_TESTS:
            self.assertIn(path, selected["headless-workspace-intent-test"]["argv"])
        for path in catalog.WORKSPACE_INTENT_TESTS[:2]:
            self.assertIn(path, selected["headless-workspace-intent-types"]["argv"])

    def test_broader_or_changed_boundary_retains_normal_routing(self):
        scope = catalog.WORKSPACE_INTENT_SCOPE
        for paths, required in (
            ((*scope, "modules/contracts/headless/headless-read-request.ts"), REQUIRED),
            (scope[1:], REQUIRED),
            (scope, (*REQUIRED, "focused-tests")),
            (scope, (*REQUIRED, "control-plane")),
        ):
            with self.subTest(paths=len(paths), required=required):
                self.assertGreater(len(checks(paths, required)), len(catalog.WORKSPACE_INTENT_CHECKS))
        with patch.object(catalog, "_asset_bridge_only", return_value=False):
            self.assertGreater(len(checks(scope)), len(catalog.WORKSPACE_INTENT_CHECKS))
