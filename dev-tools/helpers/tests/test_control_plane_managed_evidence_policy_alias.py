"""Exact saved-view observations retain conservative qualification routing."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class ManagedEvidencePolicyAliasRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    required = ("headless-managed-system-workflow-unit", "headless-managed-system-workflow-types",
                "system-window-integration-server-build", "architecture")

    def select(self, root=None, paths=None, required=None):
        plan = catalog.plan(root or self.root,
            list(catalog.MANAGED_EVIDENCE_POLICY_ALIAS_SCOPE if paths is None else paths),
            list(self.required if required is None else required), "a" * 64)
        return {check["id"]: check for check in plan["selected"]}

    def test_known_diagnostics_check_original_tests_types_and_no_native_case(self):
        checks = self.select()
        self.assertEqual(set(checks), set(self.required) | {"documentation", "agent-support", "control-plane"})
        self.assertIn("dev-tools/scripts/qualification/tests/headless-system-workflow-journey.unit.test.ts",
                      checks["headless-managed-system-workflow-unit"]["argv"])
        self.assertIn("dev-tools/scripts/qualification/visual-composer/managed-headless-system-workflow.ts",
                      checks["headless-managed-system-workflow-types"]["argv"])
        self.assertIn("dev-tools.helpers.tests.test_control_plane_managed_evidence_policy_alias", checks["control-plane"]["argv"])
        for name in catalog.MANAGED_EVIDENCE_POLICY_ALIAS_TESTS:
            self.assertIn(name, checks["headless-managed-system-workflow-unit"]["argv"])
        for name in catalog.MANAGED_SYSTEM_WORKFLOW_TESTS:
            self.assertIn(name, checks["headless-managed-system-workflow-unit"]["argv"])
        for name in catalog.MANAGED_EVIDENCE_POLICY_ALIAS_SCOPE[:4]:
            self.assertIn(name, checks["headless-managed-system-workflow-types"]["argv"])
        self.assertNotIn("headless-managed-system-workflow-journey", checks)
        self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_explicit_broad_or_unrelated_changes_keep_full_controller(self):
        checks = self.select(required=(*self.required, "control-plane"))
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
        checks = self.select(paths=[*catalog.MANAGED_EVIDENCE_POLICY_ALIAS_SCOPE, "modules/domain/unrelated.ts"])
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_unknown_nonregular_or_incomplete_support_cannot_borrow_diagnostics(self):
        support = tuple(dict.fromkeys(catalog.MANAGED_EVIDENCE_POLICY_ALIAS_SCOPE + catalog.MANAGED_SYSTEM_WORKFLOW_REQUIRED + catalog.SYSTEM_WINDOW_INTEGRATION_REQUIRED))
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            for name in (*support, "dev-tools/config/contributor-check-profiles.json"):
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((self.root / name).read_bytes())
            self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root)["control-plane"]["argv"])
            for name in catalog.MANAGED_EVIDENCE_POLICY_ALIAS_GUARDS:
                target = root / name; retained = target.read_bytes()
                target.write_bytes(retained + b"\n// Unknown change\n")
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root)["control-plane"]["argv"])
                target.write_bytes(retained)
            helper = root / "modules/hosts/server/composition/createManagedSystemWindowReadPermission.ts"
            retained = helper.read_bytes(); helper.unlink(); helper.mkdir()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root)["control-plane"]["argv"])
            helper.rmdir(); helper.write_bytes(retained)
            beyond_cap = next(name for name in catalog.MANAGED_SYSTEM_WORKFLOW_REQUIRED
                              if name not in catalog.MANAGED_SYSTEM_WORKFLOW_AUTOMATIC_REQUIRED)
            (root / beyond_cap).unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root)["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
