"""Managed assistant image outcome keeps whole consumers and conservative fallback."""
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
        list(catalog.MANAGED_IMAGE_ASSISTANT_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}

class ManagedImageAssistantTests(unittest.TestCase):
    def test_complete_outcome_retains_original_sources_apps_approvals_types_builds_and_controller(self):
        rows = selected()
        self.assertEqual(set(rows), catalog.MANAGED_IMAGE_ASSISTANT_CHECKS)
        for identity, programs in (("headless-managed-image-assistant-unit", catalog.MANAGED_IMAGE_ASSISTANT_NODE_TESTS),
                ("headless-managed-image-assistant-types", catalog.MANAGED_IMAGE_ASSISTANT_TYPES),
                ("headless-managed-image-assistant-vitest", catalog.MANAGED_IMAGE_ASSISTANT_VITEST_TESTS)):
            for name in programs:
                self.assertIn(name, rows[identity]["argv"])
        for identity in catalog.MANAGED_IMAGE_SOURCES_CHECKS | {
                "headless-image-app-forward-unit", "headless-image-app-forward-types",
                "headless-image-host-approval-unit", "headless-image-host-approval-types"}:
            self.assertIn(identity, rows)
        self.assertIn("apps/thin-client", rows["headless-managed-image-assistant-thin-build"]["argv"])
        self.assertEqual(rows["headless-managed-image-assistant-vitest"]["timeout"], 600)
        for cohort in ("test_control_plane_managed_image_assistant.", "test_control_plane_managed_image_sources.", "test_control_plane_focused."):
            self.assertIn(cohort, rows["control-plane"]["argv"])
        self.assertFalse(any("--test-name-pattern" in arg or "test:all" in arg for row in rows.values() for arg in row["argv"]))

    def test_each_explicit_feature_trigger_runs_the_same_whole_programs(self):
        baseline = selected()
        for name in catalog.MANAGED_IMAGE_ASSISTANT_TRIGGER:
            with self.subTest(name=name):
                rows = selected([name])
                self.assertEqual(set(rows), set(baseline))
                for identity in ("headless-managed-image-assistant-unit", "headless-managed-image-assistant-types", "headless-managed-image-assistant-vitest"):
                    self.assertEqual(rows[identity]["argv"], baseline[identity]["argv"])

    def test_central_root_alone_needs_explicit_image_assistant_intent(self):
        root = ["modules/hosts/server/composition/composeServerHost.ts"]
        rows = selected(root)
        self.assertNotEqual(set(rows), catalog.MANAGED_IMAGE_ASSISTANT_CHECKS)
        self.assertIn("headless-managed-conversation-root-runtime", rows)
        self.assertEqual(set(selected(root, GATES + ["headless-managed-image-assistant-unit"])), catalog.MANAGED_IMAGE_ASSISTANT_CHECKS)

    def test_unknown_duplicate_and_explicit_broader_requests_retain_generic_controller(self):
        scope = list(catalog.MANAGED_IMAGE_ASSISTANT_SCOPE)
        for paths, required in ((scope + ["apps/server/src/server.ts"], GATES), (scope + [scope[0]], GATES),
                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(required=required, last=paths[-1]):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, required)["control-plane"]["argv"])

    def test_missing_or_nonregular_original_support_refuses_narrowing(self):
        with patch.object(catalog, "_DeferredSupport", return_value=False):
            rows = selected()
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", rows["control-plane"]["argv"])

if __name__ == "__main__":
    unittest.main()
