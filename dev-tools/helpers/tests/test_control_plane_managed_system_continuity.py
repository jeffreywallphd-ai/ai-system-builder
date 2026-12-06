"""Fixed continuity coordination retains original tests and conservative fallback."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class ManagedSystemContinuityRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    required = ("managed-headless-browser-consent", "managed-headless-browser-presentation",
                "headless-managed-system-workflow-types", "architecture")

    def select(self, root=None, paths=None, required=None):
        plan = catalog.plan(root or self.root,
            list(catalog.MANAGED_CONTINUITY_SCOPE if paths is None else paths),
            list(self.required if required is None else required), "a" * 64)
        return {check["id"]: check for check in plan["selected"]}

    def test_known_case_keeps_original_authority_presentation_and_types_without_native_launch(self):
        checks = self.select()
        self.assertEqual(set(checks), set(self.required) | {"documentation", "agent-support", "control-plane"})
        for name in catalog.MANAGED_CONTINUITY_REQUIRED[:2]:
            self.assertIn(name, checks["managed-headless-browser-consent"]["argv"])
        for name in catalog.MANAGED_CONTINUITY_REQUIRED[2:4]:
            self.assertIn(name, checks["managed-headless-browser-presentation"]["argv"])
        self.assertIn(catalog.MANAGED_CONTINUITY_SCOPE[2], checks["managed-headless-browser-consent"]["argv"])
        for name in catalog.MANAGED_CONTINUITY_SCOPE[:3]:
            self.assertIn(name, checks["headless-managed-system-workflow-types"]["argv"])
        self.assertIn("dev-tools/scripts/qualification/visual-composer/managed-headless-system-workflow.ts",
                      checks["headless-managed-system-workflow-types"]["argv"])
        self.assertIn("dev-tools.helpers.tests.test_control_plane_managed_system_continuity", checks["control-plane"]["argv"])
        self.assertNotIn("headless-managed-window-backend-continuity-journey", checks)
        self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_broad_requests_and_unknown_changes_keep_full_controller(self):
        checks = self.select(required=(*self.required, "control-plane"))
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_small_known_fix_does_not_require_touching_the_routing_test(self):
        paths = [name for name in catalog.MANAGED_CONTINUITY_SCOPE if name not in
                 (catalog.MANAGED_CONTINUITY_SCOPE[0], catalog.MANAGED_CONTINUITY_SCOPE[-1])]
        checks = self.select(paths=paths)
        self.assertEqual(set(checks), set(self.required) | {"documentation", "agent-support", "control-plane"})
        self.assertIn("dev-tools.helpers.tests.test_control_plane_managed_system_continuity", checks["control-plane"]["argv"])
        self.assertIn(catalog.MANAGED_CONTINUITY_SCOPE[2], checks["managed-headless-browser-consent"]["argv"])
        checks = self.select(paths=[*catalog.MANAGED_CONTINUITY_SCOPE, "modules/domain/unrelated.ts"])
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_unknown_nonregular_or_incomplete_sources_cannot_borrow_the_focused_case(self):
        support = tuple(dict.fromkeys(catalog.MANAGED_CONTINUITY_SCOPE + catalog.MANAGED_CONTINUITY_REQUIRED + catalog.MANAGED_SYSTEM_WORKFLOW_REQUIRED))
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            for name in (*support, "dev-tools/config/contributor-check-profiles.json"):
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((self.root / name).read_bytes())
            self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root)["control-plane"]["argv"])
            for name in catalog.MANAGED_CONTINUITY_GUARDS:
                target = root / name; retained = target.read_bytes(); target.write_bytes(retained + b"\n// Unknown change\n")
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root)["control-plane"]["argv"])
                target.write_bytes(retained)
            helper = root / catalog.MANAGED_CONTINUITY_SCOPE[1]
            retained = helper.read_bytes(); helper.unlink(); helper.mkdir()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root)["control-plane"]["argv"])
            helper.rmdir(); helper.write_bytes(retained)
            (root / catalog.MANAGED_CONTINUITY_REQUIRED[-1]).unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root)["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
