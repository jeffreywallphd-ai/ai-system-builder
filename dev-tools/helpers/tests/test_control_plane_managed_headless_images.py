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


if __name__ == "__main__":
    unittest.main()
