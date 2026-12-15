"""Image-input qualification preserves whole feature programs and actual reads."""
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
        list(catalog.HEADLESS_IMAGE_INPUTS_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class HeadlessImageInputsTests(unittest.TestCase):
    def test_complete_scope_preserves_whole_inputs_inspection_installers_types_and_real_verification(self):
        rows = selected()
        self.assertEqual(set(rows), catalog.HEADLESS_IMAGE_INPUTS_CHECKS)
        for name in catalog.HEADLESS_IMAGE_INPUTS_TESTS:
            self.assertIn(name, rows["headless-image-inputs-unit"]["argv"])
        for name in catalog.HEADLESS_IMAGE_INPUTS_TYPES:
            self.assertIn(name, rows["headless-image-inputs-types"]["argv"])
        self.assertIn("--strict", rows["headless-image-inputs-types"]["argv"])
        actual = rows["headless-image-inputs-actual"]
        self.assertEqual(actual["argv"][-2:], [catalog.HEADLESS_IMAGE_INPUTS_SCOPE[0], "--verify-existing-inputs"])
        self.assertEqual(actual["timeout"], 300)
        self.assertIn("test_control_plane_headless_image_inputs.", rows["control-plane"]["argv"])
        self.assertIn("test_control_plane_focused.", rows["control-plane"]["argv"])
        self.assertFalse(any(arg in {"--test-name-pattern", "--prepare-inputs", "test:all"} for row in rows.values() for arg in row["argv"]))

    def test_each_explicit_trigger_keeps_the_same_whole_programs(self):
        baseline = selected()
        for name in catalog.HEADLESS_IMAGE_INPUTS_TRIGGER:
            with self.subTest(name=name):
                rows = selected([name])
                self.assertEqual(set(rows), set(baseline))
                self.assertEqual(rows["headless-image-inputs-unit"]["argv"], baseline["headless-image-inputs-unit"]["argv"])

    def test_shared_catalog_alone_needs_explicit_input_intent(self):
        paths = ["dev-tools/helpers/control_plane/catalog.py"]
        self.assertNotEqual(set(selected(paths)), catalog.HEADLESS_IMAGE_INPUTS_CHECKS)
        self.assertEqual(set(selected(paths, GATES + ["headless-image-inputs-unit"])), catalog.HEADLESS_IMAGE_INPUTS_CHECKS)

    def test_unknown_duplicate_broader_requests_and_missing_support_keep_generic_checks(self):
        scope = list(catalog.HEADLESS_IMAGE_INPUTS_SCOPE)
        for paths, required in ((scope + ["apps/server/src/server.ts"], GATES), (scope + [scope[0]], GATES),
                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(required=required, last=paths[-1]):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, required)["control-plane"]["argv"])
        with patch.object(catalog, "_DeferredSupport", return_value=False):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected()["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
