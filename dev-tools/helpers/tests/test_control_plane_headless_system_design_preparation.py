"""Private System design preparation needs original previews, never effects."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class SystemDesignPreparationRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("architecture",), root=None):
        return {row["id"]: row for row in catalog.plan(root or self.root, list(paths), list(required), "b" * 64)["selected"]}

    def fixture(self, root):
        names = set(catalog.SYSTEM_DESIGN_PREPARATION_REQUIRED + (catalog.SYSTEM_DESIGN_PREPARATION_CONTROLLER,
            "dev-tools/helpers/tests/test_control_plane_focused.py", "dev-tools/config/contributor-check-profiles.json"))
        for name in names:
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((self.root / name).read_bytes())

    def test_complete_scope_runs_new_original_owner_tests_and_strict_types(self):
        checks = self.select(catalog.SYSTEM_DESIGN_PREPARATION_SCOPE)
        self.assertEqual(checks["headless-system-design-preparation-unit"]["argv"][1:],
            ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.SYSTEM_DESIGN_PREPARATION_TESTS])
        types = checks["headless-system-design-preparation-types"]["argv"]
        self.assertIn("--strict", types)
        for name in catalog.SYSTEM_DESIGN_PREPARATION_CODE + catalog.SYSTEM_DESIGN_PREPARATION_TESTS[:2]:
            self.assertIn(name, types)
        self.assertIn(catalog.SYSTEM_DESIGN_PREPARATION_CONTROLLER, checks["control-plane"]["argv"])
        self.assertNotIn("discover", checks["control-plane"]["argv"])
        for name in ("completion-all", "completion-standard", "headless-desktop-asset-workflow-journey",
                     "headless-managed-asset-workflow-journey", "headless-bounded-text-feature"):
            self.assertNotIn(name, checks)

    def test_new_sources_require_feature_checks_without_public_activation(self):
        for name in catalog.SYSTEM_DESIGN_PREPARATION_CODE + catalog.SYSTEM_DESIGN_PREPARATION_TESTS[:2]:
            checks = self.select([name])
            self.assertIn("headless-system-design-preparation-unit", checks)
            self.assertIn("headless-system-design-preparation-types", checks)
            self.assertNotIn("completion-all", checks)

    def test_explicit_generic_requests_and_unknown_sources_keep_normal_coverage(self):
        paths = catalog.SYSTEM_DESIGN_PREPARATION_SCOPE
        for required in (("control-plane",), ("focused-tests",)):
            checks = self.select(paths, required)
            self.assertNotIn(catalog.SYSTEM_DESIGN_PREPARATION_CONTROLLER, checks["control-plane"]["argv"])
        checks = self.select((*paths, "modules/domain/synthetic-unrelated.ts"))
        self.assertNotIn(catalog.SYSTEM_DESIGN_PREPARATION_CONTROLLER, checks["control-plane"]["argv"])

    def test_both_barrels_retain_normal_coverage_for_unrelated_changes(self):
        with tempfile.TemporaryDirectory(prefix="system-lifecycle-routing-") as temporary:
            root = Path(temporary)
            self.fixture(root)
            self.assertIn(catalog.SYSTEM_DESIGN_PREPARATION_CONTROLLER,
                self.select(catalog.SYSTEM_DESIGN_PREPARATION_SCOPE, root=root)["control-plane"]["argv"])
            for name in catalog.SYSTEM_DESIGN_PREPARATION_INDEXES:
                target = root / name
                original = target.read_bytes()
                target.write_bytes(original + b"\n// unrelated family export change\n")
                self.assertNotIn(catalog.SYSTEM_DESIGN_PREPARATION_CONTROLLER,
                    self.select(catalog.SYSTEM_DESIGN_PREPARATION_SCOPE, root=root)["control-plane"]["argv"])
                target.write_bytes(original)

    def test_missing_or_nonregular_support_refuses_narrowing(self):
        with tempfile.TemporaryDirectory(prefix="system-lifecycle-support-") as temporary:
            root = Path(temporary)
            self.fixture(root)
            for name in catalog.SYSTEM_DESIGN_PREPARATION_REQUIRED:
                target = root / name
                original = target.read_bytes()
                target.unlink()
                for directory in (False, True):
                    if directory:
                        target.mkdir()
                    checks = self.select(catalog.SYSTEM_DESIGN_PREPARATION_SCOPE, root=root)
                    self.assertNotIn(catalog.SYSTEM_DESIGN_PREPARATION_CONTROLLER, checks["control-plane"]["argv"])
                    if directory:
                        target.rmdir()
                target.write_bytes(original)


if __name__ == "__main__":
    unittest.main()
