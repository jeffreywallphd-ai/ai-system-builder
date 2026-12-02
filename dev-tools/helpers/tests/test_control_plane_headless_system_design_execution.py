"""Private approved System Save needs original effects and bounded UI checks."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class SystemDesignExecutionRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def plan(self, paths, required=("architecture",), root=None):
        return catalog.plan(root or self.root, list(paths), list(required), "d" * 64)

    def checks(self, paths, required=("architecture",), root=None):
        return {row["id"]: row for row in self.plan(paths, required, root)["selected"]}

    def fixture(self, root):
        names = set(catalog.SYSTEM_DESIGN_EXECUTION_REQUIRED + catalog.SYSTEM_DESIGN_EXECUTION_TESTS +
                    catalog.SYSTEM_DESIGN_EXECUTION_CONTROLLERS + ("dev-tools/config/contributor-check-profiles.json",))
        for name in names:
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((self.root / name).read_bytes())

    def test_exact_scope_executes_new_original_save_ui_legacy_regressions_and_types(self):
        plan = self.plan(catalog.SYSTEM_DESIGN_EXECUTION_SCOPE)
        checks = {row["id"]: row for row in plan["selected"]}
        self.assertEqual(checks["headless-system-design-execution-unit"]["argv"][1:],
            ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.SYSTEM_DESIGN_EXECUTION_TESTS])
        types = checks["headless-system-design-execution-types"]["argv"]
        self.assertIn("--strict", types)
        self.assertIn("react-jsx", types)
        for name in catalog.SYSTEM_DESIGN_EXECUTION_CODE + catalog.SYSTEM_DESIGN_EXECUTION_NEW_TESTS:
            self.assertIn(name, types)
        for name in catalog.SYSTEM_DESIGN_EXECUTION_CODE:
            self.assertIn("headless-system-design-execution-unit", plan["coverage"][name])
            self.assertIn("headless-system-design-execution-types", plan["coverage"][name])
        for controller in catalog.SYSTEM_DESIGN_EXECUTION_CONTROLLERS:
            self.assertIn(controller, checks["control-plane"]["argv"])
        self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
        for identity in ("completion-all", "completion-standardande2e", "headless-desktop-asset-workflow-journey",
                         "headless-managed-asset-workflow-journey", "headless-bounded-text-feature"):
            self.assertNotIn(identity, checks)

    def test_every_new_source_and_controller_selects_feature_checks_without_public_activation(self):
        for name in catalog.SYSTEM_DESIGN_EXECUTION_CODE + catalog.SYSTEM_DESIGN_EXECUTION_NEW_TESTS + (
                catalog.SYSTEM_DESIGN_EXECUTION_FIXTURE, catalog.SYSTEM_DESIGN_EXECUTION_CONTROLLER):
            checks = self.checks([name])
            self.assertIn("headless-system-design-execution-unit", checks, name)
            self.assertIn("headless-system-design-execution-types", checks, name)
            self.assertNotIn("completion-all", checks)
        checks = self.checks(["dev-tools/helpers/control_plane/catalog.py", catalog.SYSTEM_DESIGN_EXECUTION_CONTROLLER,
                              "docs/diagnostics/ai-development-control-plane.md"])
        self.assertIn(catalog.SYSTEM_DESIGN_EXECUTION_CONTROLLER, checks["control-plane"]["argv"])

    def test_explicit_generic_requests_and_unrelated_scope_keep_normal_coverage(self):
        for required in (("control-plane",), ("focused-tests",)):
            self.assertNotIn(catalog.SYSTEM_DESIGN_EXECUTION_CONTROLLER,
                self.checks(catalog.SYSTEM_DESIGN_EXECUTION_SCOPE, required)["control-plane"]["argv"])
        self.assertNotIn(catalog.SYSTEM_DESIGN_EXECUTION_CONTROLLER,
            self.checks((*catalog.SYSTEM_DESIGN_EXECUTION_SCOPE, "modules/domain/synthetic-unrelated.ts"))["control-plane"]["argv"])

    def test_other_shared_source_edits_cannot_borrow_the_exact_cohort(self):
        with tempfile.TemporaryDirectory(prefix="system-design-shared-guard-") as temporary:
            root = Path(temporary)
            self.fixture(root)
            self.assertIn(catalog.SYSTEM_DESIGN_EXECUTION_CONTROLLER,
                self.checks(catalog.SYSTEM_DESIGN_EXECUTION_SCOPE, root=root)["control-plane"]["argv"])
            for name in catalog.SYSTEM_DESIGN_EXECUTION_GUARDS:
                target = root / name
                original = target.read_bytes()
                target.write_bytes(original + b"\n// unrelated source change\n")
                self.assertNotIn(catalog.SYSTEM_DESIGN_EXECUTION_CONTROLLER,
                    self.checks(catalog.SYSTEM_DESIGN_EXECUTION_SCOPE, root=root)["control-plane"]["argv"], name)
                target.write_bytes(original)

    def test_missing_and_nonregular_support_cannot_narrow_the_controller(self):
        with tempfile.TemporaryDirectory(prefix="system-design-support-") as temporary:
            root = Path(temporary)
            self.fixture(root)
            for name in set(catalog.SYSTEM_DESIGN_EXECUTION_REQUIRED + catalog.SYSTEM_DESIGN_EXECUTION_TESTS + catalog.SYSTEM_DESIGN_EXECUTION_CONTROLLERS):
                target = root / name
                original = target.read_bytes()
                target.unlink()
                for directory in (False, True):
                    if directory:
                        target.mkdir()
                    if directory and name in catalog.SYSTEM_DESIGN_EXECUTION_CONTROLLERS:
                        # A directory masquerading as policy code cannot be
                        # hashed at all; refusing the plan is fail-closed too.
                        with self.assertRaises(OSError):
                            self.checks(catalog.SYSTEM_DESIGN_EXECUTION_SCOPE, root=root)
                    else:
                        self.assertNotIn(catalog.SYSTEM_DESIGN_EXECUTION_CONTROLLER,
                            self.checks(catalog.SYSTEM_DESIGN_EXECUTION_SCOPE, root=root)["control-plane"]["argv"], name)
                    if directory:
                        target.rmdir()
                target.write_bytes(original)


if __name__ == "__main__":
    unittest.main()
