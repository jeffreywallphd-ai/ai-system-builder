"""Canonical family-import repairs retain complete contract and feature checks."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "dev-tools/helpers"))
from control_plane import catalog


class ContractFamilyCompatibilityRoutingTests(unittest.TestCase):
    def selected(self, paths, required=()):
        return {row["id"]: row for row in catalog.plan(ROOT, paths, ["documentation", *required], "a" * 64)["selected"]}

    def test_exact_scope_runs_all_contract_files_and_retains_feature_checks(self):
        rows = self.selected(list(catalog.CONTRACT_FAMILY_COMPATIBILITY_SCOPE))
        self.assertNotIn("focused-tests", rows)
        self.assertEqual(rows["contract-family-surface-unit"]["argv"][-3:], list(catalog.CONTRACT_FAMILY_COMPATIBILITY_TESTS))
        for check in ("headless-asset-metadata-unit", "headless-asset-plan-change-unit",
                "headless-asset-composition-preview-unit", "headless-asset-plan-execution-unit",
                "headless-asset-plan-execution-types", "headless-approved-dataset-task-wiring"):
            self.assertIn(check, rows)
        self.assertIn("test_control_plane_contract_family_compatibility.", rows["control-plane"]["argv"])
        self.assertIn("test_control_plane_focused.", rows["control-plane"]["argv"])
        for row in rows.values():
            self.assertFalse(row["id"].startswith("completion-"))
            self.assertNotIn("--native-abi", row["argv"])
            self.assertNotIn("--native-feature-child", row["argv"])

    def test_each_known_source_requires_the_complete_contract_surface(self):
        for source in catalog.CONTRACT_FAMILY_COMPATIBILITY_CODE + catalog.CONTRACT_FAMILY_COMPATIBILITY_TESTS:
            rows = self.selected([source])
            self.assertIn("contract-family-surface-unit", rows, source)

    def test_unknown_and_explicit_generic_requests_preserve_fallback(self):
        full = list(catalog.CONTRACT_FAMILY_COMPATIBILITY_SCOPE)
        for paths, required in ((full + ["modules/unknown.ts"], ()),
                (full, ("focused-tests",)), (full, ("control-plane",))):
            rows = self.selected(paths, required)
            if required != ("control-plane",):
                self.assertIn("focused-tests", rows)
            self.assertNotIn("-k", rows["control-plane"]["argv"])

    def test_each_missing_support_file_refuses_automatic_profile_and_narrowing(self):
        original = catalog._automatic_files_available
        for missing in catalog.CONTRACT_FAMILY_COMPATIBILITY_REQUIRED:
            with patch.object(catalog, "_automatic_files_available", side_effect=lambda root, check:
                    False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                rows = self.selected(list(catalog.CONTRACT_FAMILY_COMPATIBILITY_SCOPE))
            self.assertNotIn("contract-family-surface-unit", rows, missing)
            self.assertIn("focused-tests", rows, missing)
            self.assertNotIn("test_control_plane_contract_family_compatibility.", rows["control-plane"]["argv"], missing)


if __name__ == "__main__":
    unittest.main()
