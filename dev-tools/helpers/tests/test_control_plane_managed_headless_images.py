"""Input/process-identity checks cannot imply actual model/native execution."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["headless-image-inputs-unit", "headless-image-inputs-types", "documentation", "architecture", "agent-support"]


def selected(paths=None, required=GATES):
    return {row["id"]: row for row in catalog.plan(ROOT,
        list(catalog.MANAGED_IMAGE_INPUT_PROFILE_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class ManagedImageProfileTests(unittest.TestCase):
    def test_whole_profile_original_inputs_and_desktop_compatibility_are_preserved(self):
        rows = selected()
        self.assertEqual(set(rows), catalog.MANAGED_IMAGE_INPUT_PROFILE_CHECKS)
        for name in catalog.MANAGED_IMAGE_INPUT_PROFILE_TESTS:
            self.assertIn(name, rows["managed-image-profile-unit"]["argv"])
        for name in catalog.HEADLESS_IMAGE_INPUTS_TESTS:
            self.assertIn(name, rows["headless-image-inputs-unit"]["argv"])
        self.assertIn("--strict", rows["managed-image-profile-types"]["argv"])
        self.assertIn("dev-tools/scripts/qualification/visual-composer/managed-image-native-observation.ts", rows["managed-image-profile-types"]["argv"])
        self.assertIn("dev-tools/scripts/qualification/tests/managed-image-native-observation.unit.test.ts", rows["managed-image-profile-types"]["argv"])
        self.assertIn("dev-tools/scripts/qualification/tests/managed-image-native-observation.unit.test.ts", rows["managed-image-profile-unit"]["argv"])
        self.assertIn("test_control_plane_desktop_headless_images.", rows["control-plane"]["argv"])
        self.assertIn("test_control_plane_headless_image_inputs.", rows["control-plane"]["argv"])
        self.assertNotIn("headless-image-inputs-actual", rows)
        self.assertFalse(any("--run-desktop" in row["argv"] or "--test-name-pattern" in row["argv"] or "test:all" in row["argv"] for row in rows.values()))

    def test_each_trigger_and_the_exact_shared_catalog_opt_in_preserve_whole_programs(self):
        baseline = selected()
        for name in catalog.MANAGED_IMAGE_INPUT_PROFILE_TRIGGER:
            self.assertEqual(set(selected([name])), set(baseline))
        self.assertNotEqual(set(selected(["dev-tools/helpers/control_plane/catalog.py"])), set(baseline))
        self.assertEqual(set(selected(["dev-tools/helpers/control_plane/catalog.py"], GATES + ["managed-image-profile-unit"])), set(baseline))

    def test_unknown_duplicate_broader_or_missing_support_preserve_conservative_fallback(self):
        scope = list(catalog.MANAGED_IMAGE_INPUT_PROFILE_SCOPE)
        for paths, gates in ((scope + [scope[0]], GATES), (scope + ["apps/server/src/server.ts"], GATES),
                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, gates)["control-plane"]["argv"])
        with patch.object(catalog, "_DeferredSupport", return_value=False):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected()["control-plane"]["argv"])

    def test_explicit_actual_input_read_is_not_discarded_or_mistaken_for_host_execution(self):
        rows = selected(required=GATES + ["headless-image-inputs-actual"])
        self.assertIn("headless-image-inputs-actual", rows)
        self.assertNotEqual(set(rows), catalog.MANAGED_IMAGE_INPUT_PROFILE_CHECKS)


HOST_GATES = GATES + ["headless-image-tool-actions-unit", "headless-image-tool-actions-types",
    "headless-managed-image-connector-unit", "headless-managed-image-connector-types",
    "headless-managed-image-connector-mcp", "headless-managed-image-connector-esm-types",
    "managed-image-profile-unit", "managed-image-profile-types",
    "managed-assistant-journey-server-build", "frontier-drawer-thin-build"]


def host_selected(paths=None, required=HOST_GATES):
    return {row["id"]: row for row in catalog.plan(ROOT,
        list(catalog.MANAGED_IMAGE_HOST_DEFINITION_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class ManagedImageHostDefinitionTests(unittest.TestCase):
    def test_whole_related_programs_strict_consumers_and_builds_are_retained_without_actual(self):
        rows = host_selected()
        self.assertEqual(set(rows), catalog.MANAGED_IMAGE_HOST_DEFINITION_CHECKS)
        for program in catalog.MANAGED_IMAGE_HOST_DEFINITION_TESTS:
            self.assertIn(program, rows["managed-image-host-definition-unit"]["argv"])
        for program in catalog.MANAGED_IMAGE_INPUT_PROFILE_TESTS:
            self.assertIn(program, rows["managed-image-profile-unit"]["argv"])
        for program in catalog.MANAGED_IMAGE_CONNECTOR_MCP_TESTS:
            self.assertIn(program, rows["headless-managed-image-connector-mcp"]["argv"])
        for program in catalog.MANAGED_IMAGE_HOST_DEFINITION_TYPES:
            self.assertIn(program, rows["managed-image-host-definition-types"]["argv"])
        self.assertIn("--strict", rows["managed-image-host-definition-types"]["argv"])
        self.assertIn("--allowJs", rows["managed-image-host-definition-types"]["argv"])
        self.assertIn("headless-managed-image-connector-vitest", rows)
        self.assertIn("frontier-drawer-thin-build", rows)
        self.assertIn("managed-assistant-journey-server-build", rows)
        self.assertFalse(any("--run-managed" in row["argv"] or "--run-desktop" in row["argv"] or "--test-name-pattern" in row["argv"] or "test:all" in row["argv"] for row in rows.values()))

    def test_unique_host_triggers_keep_the_cohort_and_input_only_work_stays_narrow(self):
        for name in catalog.MANAGED_IMAGE_HOST_DEFINITION_TRIGGER:
            self.assertEqual(set(host_selected([name])), catalog.MANAGED_IMAGE_HOST_DEFINITION_CHECKS)
        self.assertEqual(set(selected()), catalog.MANAGED_IMAGE_INPUT_PROFILE_CHECKS)
        self.assertNotIn("managed-image-host-definition-unit", host_selected(["dev-tools/helpers/control_plane/catalog.py"], GATES))

    def test_duplicate_unknown_broader_and_missing_support_keep_conservative_controller(self):
        scope = list(catalog.MANAGED_IMAGE_HOST_DEFINITION_SCOPE)
        for paths, required in ((scope+[scope[0]], HOST_GATES), (scope+["apps/server/src/server.ts"], HOST_GATES),
                (scope, HOST_GATES+["control-plane"]), (scope, HOST_GATES+["focused-tests"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", host_selected(paths, required)["control-plane"]["argv"])
        with patch.object(catalog, "_DeferredSupport", return_value=False):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", host_selected()["control-plane"]["argv"])

    def test_explicit_actual_check_is_never_silently_discarded_or_run_by_maintenance(self):
        self.assertNotIn("managed-image-host-actual", host_selected())
        rows = host_selected(required=HOST_GATES+["managed-image-host-actual"])
        self.assertIn("managed-image-host-actual", rows)
        self.assertEqual(rows["managed-image-host-actual"]["argv"][-1], "--run-managed")
        self.assertEqual(rows["managed-image-host-actual"]["timeout"], 900)


if __name__ == "__main__":
    unittest.main()
