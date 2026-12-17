"""The Workspace review cohort retains the shared approval regressions."""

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


class WorkspacePlanReviewRoutingTests(unittest.TestCase):
    def test_exact_review_slice_checks_original_owners_and_both_hosts(self):
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            selected = checks(catalog.WORKSPACE_PLAN_REVIEW_SCOPE)
        self.assertEqual(set(selected), catalog.WORKSPACE_PLAN_REVIEW_CHECKS)
        expected = catalog.WORKSPACE_PLAN_REVIEW_TESTS
        self.assertEqual(tuple(selected["headless-workspace-plan-review-test"]["argv"][-len(expected):]), expected)
        self.assertIn("apps/server/tsconfig.json", selected["headless-workspace-plan-review-server-types"]["argv"])
        self.assertIn("apps/desktop/tsconfig.desktop.json", selected["headless-workspace-plan-review-desktop-types"]["argv"])
        self.assertIn(catalog.WORKSPACE_PLAN_REVIEW_CONTROLLER, selected["control-plane"]["argv"])

    def test_changed_shared_source_or_broader_request_keeps_normal_routing(self):
        scope = catalog.WORKSPACE_PLAN_REVIEW_SCOPE
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=False):
            self.assertGreater(len(checks(scope)), len(catalog.WORKSPACE_PLAN_REVIEW_CHECKS))
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            self.assertGreater(len(checks(scope, (*REQUIRED, "control-plane"))), len(catalog.WORKSPACE_PLAN_REVIEW_CHECKS))
            self.assertGreater(len(checks((*scope, "modules/hosts/desktop/composition/composeDesktopHost.ts"))),
                               len(catalog.WORKSPACE_PLAN_REVIEW_CHECKS))
