"""Routing checks for the private workspace transaction and its receipts."""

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


class WorkspaceEffectRoutingTests(unittest.TestCase):
    def test_private_component_runs_its_tests_and_the_original_owners(self):
        with patch.object(catalog, "_DeferredSupport", return_value=True):
            selected = checks(catalog.WORKSPACE_EFFECT_SCOPE)
        self.assertEqual(set(selected), catalog.WORKSPACE_EFFECT_CHECKS)
        self.assertIn(catalog.WORKSPACE_EFFECT_CONTROLLER, selected["control-plane"]["argv"])
        for path in catalog.WORKSPACE_EFFECT_TESTS:
            self.assertIn(path, selected["headless-workspace-effect-test"]["argv"])
        self.assertIn(catalog.WORKSPACE_EFFECT_TESTS[0], selected["headless-workspace-effect-types"]["argv"])

    def test_mixed_sources_or_unavailable_support_keep_existing_routing(self):
        scope = catalog.WORKSPACE_EFFECT_SCOPE
        for paths, required in (
            ((*scope, "modules/hosts/desktop/composition/composeDesktopHost.ts"), REQUIRED),
            (scope[:-1], REQUIRED),
            (scope, (*REQUIRED, "control-plane")),
        ):
            with self.subTest(paths=len(paths), required=required):
                self.assertGreater(len(checks(paths, required)), len(catalog.WORKSPACE_EFFECT_CHECKS))
        with patch.object(catalog, "_DeferredSupport", return_value=False):
            self.assertGreater(len(checks(scope)), len(catalog.WORKSPACE_EFFECT_CHECKS))

    def test_workspace_approval_contract_retains_both_owners_and_legacy_creation(self):
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            selected = checks(catalog.WORKSPACE_APPROVAL_SCOPE)
        self.assertEqual(set(selected), catalog.WORKSPACE_APPROVAL_CHECKS)
        for path in catalog.WORKSPACE_APPROVAL_TESTS:
            self.assertIn(path, selected["headless-workspace-approval-test"]["argv"])
        self.assertIn("--strict", selected["headless-workspace-approval-types"]["argv"])
        with patch.object(catalog, "_asset_bridge_only", return_value=False):
            self.assertGreater(len(checks(catalog.WORKSPACE_APPROVAL_SCOPE)), len(catalog.WORKSPACE_APPROVAL_CHECKS))
