"""Source inventory maintenance owns a whole program, not all qualification."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from control_plane.execution import execute

ROOT = Path(__file__).resolve().parents[3]
SCOPE = (
    "dev-tools/scripts/qualification/asset-system-source-identity.mjs",
    "dev-tools/scripts/qualification/tests/asset-system-source-identity.unit.test.mjs",
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_source_identity.py",
    "dev-tools/README.md", "dev-tools/helpers/README.md",
)
GATES = ["documentation", "architecture", "agent-support", "source-identity-unit", "source-identity-controller"]


def selected(paths=SCOPE, required=GATES):
    return {row["id"]: row for row in catalog.plan(ROOT, list(paths), required, "a" * 64)["selected"]}


class SourceIdentityTests(unittest.TestCase):
    def test_dedicated_unit_executes_with_changed_paths_without_generic_argument_injection(self):
        row = selected()["source-identity-unit"]
        result = execute(ROOT, row, paths=list(SCOPE))
        self.assertEqual(result["status"], "passed", result)

    def test_whole_source_program_and_related_controller_are_selected_without_host_work(self):
        rows = selected()
        self.assertEqual(set(rows), set(GATES))
        self.assertEqual(rows["source-identity-unit"]["argv"][-3:], ["--test", "--", SCOPE[1]])
        self.assertIn("test_control_plane_source_identity.", rows["source-identity-controller"]["argv"])
        self.assertIn("test_control_plane_focused.", rows["source-identity-controller"]["argv"])
        for row in rows.values():
            self.assertFalse(any(value in row["argv"] for value in
                ("--run-managed", "--run-desktop", "--test-name-pattern", "test:all", "test:ai")))

    def test_each_unique_trigger_keeps_the_complete_owner_checks(self):
        expected = selected()
        for name in SCOPE[:2] + SCOPE[3:4]:
            rows = selected([name])
            self.assertEqual(set(rows), set(expected))
            self.assertEqual(rows["source-identity-unit"]["argv"], expected["source-identity-unit"]["argv"])
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected([SCOPE[2]])["control-plane"]["argv"])

    def test_missing_or_nonregular_support_keeps_conservative_fallback(self):
        with patch.object(catalog, "_DeferredSupport", return_value=False):
            rows = selected()
        self.assertIn("dev-tools/helpers/run_focused_checks.py", rows["focused-tests"]["argv"])
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", rows["control-plane"]["argv"])

    def test_duplicate_or_foreign_scope_cannot_borrow_the_closed_owner(self):
        for paths in (SCOPE + (SCOPE[0],), SCOPE + ("apps/server/src/server.ts",)):
            rows = selected(paths)
            self.assertIn("dev-tools/helpers/run_focused_checks.py", rows["focused-tests"]["argv"])
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", rows["control-plane"]["argv"])

    def test_explicit_whole_controller_stays_whole(self):
        rows = selected(required=GATES + ["control-plane"])
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", rows["control-plane"]["argv"])
        self.assertEqual(rows["source-identity-unit"]["argv"][-3:], ["--test", "--", SCOPE[1]])

    def test_explicit_actual_intent_is_retained_and_not_replaced_by_component_checks(self):
        rows = selected(required=GATES + ["managed-image-host-actual"])
        self.assertIn("managed-image-host-actual", rows)
        self.assertIn("dev-tools/helpers/run_focused_checks.py", rows["focused-tests"]["argv"])

    def test_explicit_generic_focused_request_is_not_silently_replaced(self):
        rows = selected(required=GATES + ["focused-tests"])
        self.assertIn("dev-tools/helpers/run_focused_checks.py", rows["focused-tests"]["argv"])
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", rows["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
