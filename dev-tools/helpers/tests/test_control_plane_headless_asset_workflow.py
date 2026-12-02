"""Real-host Asset infrastructure cannot silently stand in for a host run."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class AssetWorkflowRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("architecture",), root=None):
        return {check["id"]: check for check in catalog.plan(root or self.root, list(paths), list(required), "c" * 64)["selected"]}

    def test_infrastructure_runs_helpers_types_and_original_cleanup_tests_only(self):
        for name in catalog.ASSET_WORKFLOW_REQUIRED[:3]:
            checks = self.select([name])
            unit = checks["headless-asset-workflow-journey-unit"]
            self.assertEqual(unit["argv"][1:], ["--import", "tsx", "--test", "--test-concurrency=1", "--",
                catalog.ASSET_WORKFLOW_REQUIRED[2], *catalog.ASSET_WORKFLOW_REQUIRED[-2:]])
            self.assertIn("headless-asset-workflow-journey-types", checks)
            self.assertNotIn("headless-managed-asset-workflow-journey", checks)
            for broad in ("completion-all", "headless-model-window-desktop-journey", "headless-bounded-text-feature"):
                self.assertNotIn(broad, checks)

    def test_actual_host_case_requires_explicit_selection_and_keeps_deadline(self):
        case = self.select(catalog.ASSET_WORKFLOW_SCOPE, ("headless-managed-asset-workflow-journey",))["headless-managed-asset-workflow-journey"]
        self.assertEqual(case["argv"][1:], ["--import", "tsx", catalog.ASSET_WORKFLOW_REQUIRED[1]])
        self.assertEqual(case["timeout"], 900)

    def test_controller_narrowing_requires_the_exact_known_complete_scope(self):
        self.assertIn("-k", self.select(catalog.ASSET_WORKFLOW_SCOPE)["control-plane"]["argv"])
        for paths, required in (([*catalog.ASSET_WORKFLOW_SCOPE, "modules/ui/shared/unknown.ts"], ("architecture",)),
                                (catalog.ASSET_WORKFLOW_SCOPE, ("focused-tests",)),
                                (catalog.ASSET_WORKFLOW_SCOPE, ("control-plane",))):
            checks = self.select(paths, required)
            self.assertNotIn("-k", checks["control-plane"]["argv"])

    def test_missing_nonregular_dependencies_keep_conservative_coverage(self):
        with tempfile.TemporaryDirectory(prefix="asset-workflow-routing-") as temporary:
            root = Path(temporary)
            configuration = "dev-tools/config/contributor-check-profiles.json"
            target = root / configuration; target.parent.mkdir(parents=True)
            target.write_bytes((self.root / configuration).read_bytes())
            for name in (*catalog.ASSET_WORKFLOW_REQUIRED, catalog.ASSET_WORKFLOW_CONTROLLER,
                         "dev-tools/helpers/tests/test_control_plane_focused.py"):
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); target.write_text("// inert\n")
            for name in catalog.ASSET_WORKFLOW_REQUIRED:
                target = root / name; target.unlink()
                for directory in (False, True):
                    if directory: target.mkdir()
                    checks = self.select(catalog.ASSET_WORKFLOW_SCOPE, root=root)
                    self.assertNotIn("headless-asset-workflow-journey-unit", checks)
                    self.assertNotIn("-k", checks["control-plane"]["argv"])
                    if directory: target.rmdir()
                target.write_text("// inert\n")


if __name__ == "__main__":
    unittest.main()
