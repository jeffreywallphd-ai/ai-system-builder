"""Original metadata-owner coverage cannot enable public design tools."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class SystemDesignOwnerRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("architecture",), root=None):
        return {row["id"]: row for row in catalog.plan(root or self.root, list(paths), list(required), "c" * 64)["selected"]}

    def fixture(self, root):
        for name in set(catalog.SYSTEM_DESIGN_OWNER_REQUIRED + catalog.SYSTEM_DESIGN_OWNER_CONTROLLERS +
                        ("dev-tools/config/contributor-check-profiles.json",)):
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((self.root / name).read_bytes())

    def test_complete_scope_runs_original_owner_regressions_types_and_controllers(self):
        checks = self.select(catalog.SYSTEM_DESIGN_OWNER_SCOPE)
        self.assertEqual(checks["headless-system-design-owner-unit"]["argv"][1:],
            ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.SYSTEM_DESIGN_OWNER_TESTS])
        for name in catalog.SYSTEM_DESIGN_OWNER_CODE + catalog.SYSTEM_DESIGN_OWNER_TESTS[:1]:
            self.assertIn(name, checks["headless-system-design-owner-types"]["argv"])
        self.assertIn("--strict", checks["headless-system-design-owner-types"]["argv"])
        self.assertEqual(checks["control-plane"]["argv"][1:], ["-B", "-m", "unittest", *catalog.SYSTEM_DESIGN_OWNER_CONTROLLERS])
        self.assertNotIn("focused-tests", checks)
        for name in ("completion-all", "completion-standardande2e", "headless-desktop-asset-workflow-journey",
                     "headless-managed-asset-workflow-journey", "headless-bounded-text-feature"):
            self.assertNotIn(name, checks)

    def test_original_owner_and_own_controller_changes_require_feature_checks(self):
        for name in catalog.SYSTEM_DESIGN_OWNER_CODE + catalog.SYSTEM_DESIGN_OWNER_TESTS[:1] + (catalog.SYSTEM_DESIGN_OWNER_CONTROLLER,):
            checks = self.select([name])
            self.assertIn("headless-system-design-owner-unit", checks)
            self.assertIn("headless-system-design-owner-types", checks)

    def test_explicit_generic_and_unrelated_sources_retain_original_coverage(self):
        for required in (("control-plane",), ("focused-tests",)):
            checks = self.select(catalog.SYSTEM_DESIGN_OWNER_SCOPE, required)
            self.assertNotIn(catalog.SYSTEM_DESIGN_OWNER_CONTROLLER, checks["control-plane"]["argv"])
        checks = self.select((*catalog.SYSTEM_DESIGN_OWNER_SCOPE, "modules/domain/synthetic-unrelated.ts"))
        self.assertNotIn(catalog.SYSTEM_DESIGN_OWNER_CONTROLLER, checks["control-plane"]["argv"])

    def test_missing_and_nonregular_support_refuse_focused_narrowing(self):
        with tempfile.TemporaryDirectory(prefix="system-design-owner-routing-") as temporary:
            root = Path(temporary)
            self.fixture(root)
            self.assertIn(catalog.SYSTEM_DESIGN_OWNER_CONTROLLER,
                self.select(catalog.SYSTEM_DESIGN_OWNER_SCOPE, root=root)["control-plane"]["argv"])
            for name in set(catalog.SYSTEM_DESIGN_OWNER_REQUIRED + catalog.SYSTEM_DESIGN_OWNER_CONTROLLERS):
                target = root / name
                original = target.read_bytes()
                target.unlink()
                for directory in (False, True):
                    if directory:
                        target.mkdir()
                    if directory and name in catalog.SYSTEM_DESIGN_OWNER_CONTROLLERS:
                        # Policy code cannot be hashed when replaced by a
                        # directory. Rejecting the plan is fail-closed too.
                        with self.assertRaises(OSError):
                            self.select(catalog.SYSTEM_DESIGN_OWNER_SCOPE, root=root)
                    else:
                        checks = self.select(catalog.SYSTEM_DESIGN_OWNER_SCOPE, root=root)
                        self.assertNotIn(catalog.SYSTEM_DESIGN_OWNER_CONTROLLER, checks["control-plane"]["argv"])
                    if directory:
                        target.rmdir()
                target.write_bytes(original)


if __name__ == "__main__":
    unittest.main()
