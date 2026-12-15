"""The complete Managed image outcome keeps whole feature checks and safe fallback."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]


def selected(paths=None, required=GATES):
    return {row["id"]: row for row in catalog.plan(ROOT,
        list(catalog.MANAGED_IMAGE_CONNECTOR_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class ManagedImageConnectorTests(unittest.TestCase):
    def test_complete_outcome_keeps_sources_normal_app_approvals_server_sdk_types_and_controller(self):
        rows = selected()
        self.assertEqual(set(rows), catalog.MANAGED_IMAGE_CONNECTOR_CHECKS)
        for identity, programs in (
                ("headless-managed-image-connector-unit", catalog.MANAGED_IMAGE_CONNECTOR_NODE_TESTS),
                ("headless-managed-image-connector-types", catalog.MANAGED_IMAGE_CONNECTOR_TYPES),
                ("headless-managed-image-connector-mcp", catalog.MANAGED_IMAGE_CONNECTOR_MCP_TESTS),
                ("headless-managed-image-connector-esm-types", catalog.MANAGED_IMAGE_CONNECTOR_MTS_TYPES),
                ("headless-managed-image-connector-vitest", catalog.MANAGED_IMAGE_CONNECTOR_VITEST_TESTS),
                ("headless-managed-image-sources-vitest", catalog.MANAGED_IMAGE_SOURCES_VITEST_TESTS)):
            for name in programs:
                self.assertIn(name, rows[identity]["argv"])
        self.assertTrue(catalog.MANAGED_IMAGE_SOURCES_CHECKS <= rows.keys())
        self.assertEqual(rows["headless-managed-image-connector-mcp"]["timeout"], 240)
        self.assertEqual(rows["headless-managed-image-connector-vitest"]["timeout"], 600)
        legacy = "modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts"
        self.assertIn(legacy, rows["headless-managed-image-connector-mcp"]["argv"])
        self.assertNotIn(legacy, rows["headless-managed-image-connector-types"]["argv"])
        server = "apps/server/src/tests/create-server.unit.test.ts"
        self.assertIn(server, rows["headless-managed-image-connector-unit"]["argv"])
        self.assertNotIn(server, rows["headless-managed-image-connector-vitest"]["argv"])
        for name in ("modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts",
                "modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts"):
            self.assertIn(name, rows["headless-managed-image-connector-esm-types"]["argv"])
        for cohort in ("test_control_plane_managed_image_connector.", "test_control_plane_managed_image_sources.", "test_control_plane_focused."):
            self.assertIn(cohort, rows["control-plane"]["argv"])
        self.assertFalse(any("--test-name-pattern" in arg or "test:all" in arg for row in rows.values() for arg in row["argv"]))
        # Root's actual external image journey belongs to the inherited source
        # program, once. The original in-app regression stays a separate program.
        root = "modules/hosts/server/composition/tests/managed-image-sources-connection.unit.test.ts"
        self.assertEqual(sum(row["argv"].count(root) for row in rows.values() if "vitest" in row["id"]), 1)

    def test_each_explicit_trigger_runs_the_same_whole_feature_programs(self):
        baseline = selected()
        for name in catalog.MANAGED_IMAGE_CONNECTOR_TRIGGER:
            with self.subTest(name=name):
                rows = selected([name])
                self.assertEqual(set(rows), set(baseline))
                for identity in ("headless-managed-image-connector-unit", "headless-managed-image-connector-mcp", "headless-managed-image-connector-vitest"):
                    self.assertEqual(rows[identity]["argv"], baseline[identity]["argv"])

    def test_central_root_alone_needs_explicit_image_connection_intent(self):
        root = ["modules/hosts/server/composition/composeServerHost.ts"]
        self.assertNotEqual(set(selected(root)), catalog.MANAGED_IMAGE_CONNECTOR_CHECKS)
        self.assertEqual(set(selected(root, GATES + ["headless-managed-image-connector-unit"])), catalog.MANAGED_IMAGE_CONNECTOR_CHECKS)

    def test_unknown_duplicate_and_explicit_broader_requests_keep_the_generic_controller(self):
        scope = list(catalog.MANAGED_IMAGE_CONNECTOR_SCOPE)
        for paths, required in ((scope + ["apps/server/src/server.ts"], GATES), (scope + [scope[0]], GATES),
                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(required=required, last=paths[-1]):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, required)["control-plane"]["argv"])

    def test_missing_original_support_cannot_enable_narrowing(self):
        with patch.object(catalog, "_DeferredSupport", return_value=False):
            rows = selected()
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", rows["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
