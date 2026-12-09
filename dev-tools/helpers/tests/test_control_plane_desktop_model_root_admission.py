"""The historical Model-only cohort cannot qualify the broader normal Root."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]


def selected(paths, required=GATES):
    return {check["id"]: check for check in catalog.plan(ROOT, list(paths), required, "a" * 64)["selected"]}


class DesktopModelRootAdmissionRoutingTests(unittest.TestCase):
    def test_broader_normal_root_cannot_use_the_historical_model_only_cohort(self):
        checks = selected(catalog.DESKTOP_MODEL_ROOT_ADMISSION_SCOPE)
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
        self.assertFalse(catalog._asset_bridge_only(ROOT, list(catalog.DESKTOP_MODEL_ROOT_ADMISSION_SCOPE),
                                                   catalog.DESKTOP_MODEL_ROOT_ADMISSION_GUARDS))

    def test_current_complete_cohort_retains_the_original_model_regressions(self):
        self.assertTrue(set(catalog.DESKTOP_MODEL_ROOT_ADMISSION_NODE) <= set(catalog.DESKTOP_NORMAL_HOST_ADMISSION_NODE))
        root = "modules/hosts/desktop/composition/composeDesktopHost.ts"
        self.assertEqual(catalog.DESKTOP_MODEL_ROOT_ADMISSION_GUARDS[root][0],
                         "45d0c201c68a15fd4db9a7f5310833c89b9f25ad0337501021d662985a0f3562")
        checks = selected(catalog.DESKTOP_NORMAL_HOST_ADMISSION_SCOPE)
        self.assertIn("dev-tools.helpers.tests.test_control_plane_desktop_model_root_admission", checks["control-plane"]["argv"])
        self.assertEqual(checks["desktop-normal-host-admission-node"]["argv"][-len(catalog.DESKTOP_NORMAL_HOST_ADMISSION_NODE):],
                         list(catalog.DESKTOP_NORMAL_HOST_ADMISSION_NODE))

    def test_partial_mixed_and_explicit_generic_work_stays_conservative(self):
        scope = list(catalog.DESKTOP_MODEL_ROOT_ADMISSION_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + ["apps/desktop/src/main/index.ts"], GATES),
                                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, required)["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
