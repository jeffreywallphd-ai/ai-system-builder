"""Whole image definition programs; genuine Desktop execution is explicit."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "architecture", "agent-support", "headless-image-tool-actions-unit", "headless-image-tool-actions-types"]


def selected(paths=None, required=GATES):
    return {row["id"]: row for row in catalog.plan(ROOT,
        list(catalog.DESKTOP_HEADLESS_IMAGE_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class DesktopHeadlessImageTests(unittest.TestCase):
    def test_definition_keeps_whole_feature_programs_strict_types_stdio_legacy_and_ui_collection(self):
        rows = selected()
        self.assertEqual(set(rows), catalog.DESKTOP_HEADLESS_IMAGE_CHECKS)
        for identity, programs in (("desktop-headless-image-unit", catalog.DESKTOP_HEADLESS_IMAGE_TESTS),
                ("desktop-headless-image-types", catalog.DESKTOP_HEADLESS_IMAGE_TYPES),
                ("desktop-headless-image-mcp", catalog.DESKTOP_HEADLESS_IMAGE_MCP_TESTS),
                ("desktop-headless-image-collect", catalog.DESKTOP_HEADLESS_IMAGE_COLLECT)):
            for name in programs:
                self.assertIn(name, rows[identity]["argv"])
        self.assertIn("--strict", rows["desktop-headless-image-types"]["argv"])
        self.assertIn("--list", rows["desktop-headless-image-collect"]["argv"])
        self.assertIn("--reporter=list", rows["desktop-headless-image-collect"]["argv"])
        self.assertIn("test_control_plane_headless_image_inputs.", rows["control-plane"]["argv"])
        self.assertIn("test_control_plane_focused.", rows["control-plane"]["argv"])
        legacy = "modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts"
        self.assertIn(legacy, rows["desktop-headless-image-mcp"]["argv"])
        self.assertNotIn(legacy, rows["desktop-headless-image-types"]["argv"])
        systems = "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-headless-systems.e2e.spec.ts"
        self.assertIn(systems, rows["desktop-headless-image-collect"]["argv"])
        self.assertNotIn(systems, rows["desktop-headless-image-types"]["argv"])
        self.assertFalse(any("--test-name-pattern" in arg or "test:all" in arg or "--run-desktop" in arg for row in rows.values() for arg in row["argv"]))

    def test_actual_feature_is_never_implied_by_definitions(self):
        self.assertNotIn(catalog.DESKTOP_HEADLESS_IMAGE_ACTUAL, selected())
        rows = selected(required=GATES + [catalog.DESKTOP_HEADLESS_IMAGE_ACTUAL])
        self.assertEqual(set(rows), catalog.DESKTOP_HEADLESS_IMAGE_CHECKS | {catalog.DESKTOP_HEADLESS_IMAGE_ACTUAL})
        self.assertEqual(rows[catalog.DESKTOP_HEADLESS_IMAGE_ACTUAL]["argv"][-2:], [catalog.DESKTOP_HEADLESS_IMAGE_SCOPE[2], "--run-desktop"])
        self.assertEqual(rows[catalog.DESKTOP_HEADLESS_IMAGE_ACTUAL]["timeout"], 960)
        self.assertFalse(any(arg.startswith("--reporter") or arg == "--list"
            for arg in rows[catalog.DESKTOP_HEADLESS_IMAGE_ACTUAL]["argv"]))

    def test_shared_identity_seed_keeps_general_coverage_without_explicit_image_intent(self):
        seed = catalog.DESKTOP_QUALIFICATION_IDENTITY_SEED
        ordinary = selected([seed], ["documentation"])
        self.assertIn("focused-tests", ordinary)
        self.assertNotIn(catalog.DESKTOP_HEADLESS_IMAGE_ACTUAL, ordinary)

        checks = selected([seed], ["desktop-headless-image-unit"])
        self.assertEqual(set(checks), catalog.DESKTOP_HEADLESS_IMAGE_CHECKS)
        self.assertIn(seed, checks["desktop-headless-image-types"]["argv"])

        both_hosts = selected(
            [seed, "dev-tools/scripts/qualification/visual-composer/headless-managed-image-workflow.ts",
             "modules/hosts/server/composition/tests/managed-image-assistant-connection.unit.test.ts"],
            ["desktop-headless-image-unit", "managed-image-host-definition-unit"],
        )
        self.assertEqual(set(both_hosts),
            catalog.DESKTOP_HEADLESS_IMAGE_CHECKS | catalog.MANAGED_IMAGE_HOST_DEFINITION_CHECKS)
        self.assertNotIn("managed-image-host-actual", both_hosts)

    def test_each_explicit_trigger_preserves_whole_programs_and_shared_catalog_needs_intent(self):
        baseline = selected()
        for name in catalog.DESKTOP_HEADLESS_IMAGE_TRIGGER:
            with self.subTest(name=name):
                rows = selected([name])
                self.assertEqual(set(rows), set(baseline))
                self.assertEqual(rows["desktop-headless-image-unit"]["argv"], baseline["desktop-headless-image-unit"]["argv"])
        path = ["dev-tools/helpers/control_plane/catalog.py"]
        self.assertNotEqual(set(selected(path)), catalog.DESKTOP_HEADLESS_IMAGE_CHECKS)
        self.assertEqual(set(selected(path, GATES + ["desktop-headless-image-unit"])), catalog.DESKTOP_HEADLESS_IMAGE_CHECKS)

    def test_unknown_duplicate_broader_and_missing_support_keep_the_generic_controller(self):
        scope = list(catalog.DESKTOP_HEADLESS_IMAGE_SCOPE)
        for paths, required in ((scope + ["apps/server/src/server.ts"], GATES), (scope + [scope[0]], GATES),
                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(required=required, last=paths[-1]):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, required)["control-plane"]["argv"])
        with patch.object(catalog, "_DeferredSupport", return_value=False):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected()["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
