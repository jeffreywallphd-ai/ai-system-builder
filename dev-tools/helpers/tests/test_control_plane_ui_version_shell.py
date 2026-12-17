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
        with patch.object(catalog._DeferredSupport, "__bool__", return_value=True):
            selected, coverage = self.selection(scope)
        self.assertNotIn("focused-tests", selected)
        self.assertEqual(set(baseline) - {"focused-tests"}, set(selected) -
                         {catalog.UI_VERSION_SHELL_VITEST, catalog.UI_VERSION_SHELL_NODE})
        self.assertEqual(selected[catalog.UI_VERSION_SHELL_VITEST]["argv"][-len(catalog.UI_VERSION_SHELL_VITEST_FILES):],
                         list(catalog.UI_VERSION_SHELL_VITEST_FILES))
        self.assertEqual(selected[catalog.UI_VERSION_SHELL_NODE]["argv"][-len(catalog.UI_VERSION_SHELL_NODE_FILES):],
                         list(catalog.UI_VERSION_SHELL_NODE_FILES))
        for check_ids in coverage.values():
            self.assertIn(catalog.UI_VERSION_SHELL_VITEST, check_ids)

    def test_unknown_source_or_explicit_generic_request_keeps_general_coverage(self):
        with patch.object(catalog._DeferredSupport, "__bool__", return_value=True):
            for paths, check_ids in (
                ((*catalog.UI_VERSION_SHELL_SCOPE, "apps/thin-client/src/App.tsx"), self.required),
                (catalog.UI_VERSION_SHELL_SCOPE, (*self.required, "focused-tests")),
            ):
                selected, _ = self.selection(paths, check_ids)
                self.assertTrue("focused-tests" in selected, tuple(selected))

    def test_missing_fixture_keeps_generic_coverage(self):
        with patch.object(catalog._DeferredSupport, "__bool__", return_value=False):
            selected, _ = self.selection(catalog.UI_VERSION_SHELL_SCOPE)
        self.assertTrue("focused-tests" in selected, tuple(selected))

    def test_controller_only_route_refuses_a_wider_catalog_delta(self):
        scope = catalog.UI_VERSION_SHELL_ROUTING_SCOPE
        with patch.object(catalog, "_ui_version_shell_routing_only", return_value=True):
            selected, _ = self.selection(scope, ("documentation", "agent-support"))
        self.assertEqual(set(selected), {"control-plane", "documentation", "agent-support"})
        self.assertIn(catalog.UI_VERSION_SHELL_CONTROLLER, selected["control-plane"]["argv"])
        with patch.object(catalog, "_ui_version_shell_routing_only", return_value=False):
            selected, _ = self.selection(scope, ("documentation", "agent-support"))
        self.assertNotIn(catalog.UI_VERSION_SHELL_CONTROLLER, selected["control-plane"]["argv"])
