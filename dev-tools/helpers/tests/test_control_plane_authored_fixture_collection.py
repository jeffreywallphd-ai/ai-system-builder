"""Exact authored-fixture collection retains conservative verification fallback."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "dev-tools/helpers"))
from control_plane import catalog


class AuthoredFixtureCollectionRoutingTests(unittest.TestCase):
    def selected(self, paths, required=()):
        checks = ["documentation", *required]
        return {row["id"]: row for row in catalog.plan(ROOT, paths, checks, "a" * 64)["selected"]}

    def test_exact_known_collection_executes_complete_fixtures_and_related_routing(self):
        rows = self.selected(list(catalog.AUTHORED_FIXTURE_COLLECTION_SCOPE))
        self.assertNotIn("focused-tests", rows)
        profile = rows["authored-fixture-collection"]
        self.assertEqual(profile["argv"][-4:], list(catalog.AUTHORED_FIXTURE_COLLECTION_TESTS))
        self.assertIn("--test-concurrency=1", profile["argv"])
        self.assertEqual(profile["timeout"], 120)
        self.assertIn("test_control_plane_authored_fixture_collection.", rows["control-plane"]["argv"])
        self.assertIn("test_control_plane_focused.", rows["control-plane"]["argv"])
        for row in rows.values():
            self.assertNotIn("--native-abi", row["argv"])
            self.assertNotIn("--native-feature-child", row["argv"])
            self.assertFalse(row["id"].startswith("completion-"))

    def test_each_fixture_admission_owner_selects_the_complete_profile(self):
        for source in catalog.AUTHORED_FIXTURE_COLLECTION_SCOPE[:3]:
            rows = self.selected([source])
            self.assertIn("authored-fixture-collection", rows, source)
            self.assertNotIn("focused-tests", rows, source)

    def test_unknown_mixed_and_explicit_generic_requests_keep_conservative_checks(self):
        full = list(catalog.AUTHORED_FIXTURE_COLLECTION_SCOPE)
        for paths, required in ((full + ["modules/unknown.ts"], ()),
                (full, ("focused-tests",)), (full, ("control-plane",))):
            rows = self.selected(paths, required)
            if required != ("control-plane",):
                self.assertIn("focused-tests", rows)
            self.assertNotIn("-k", rows["control-plane"]["argv"])
        rows = self.selected(["dev-tools/helpers/control_plane/catalog.py"])
        self.assertNotIn("authored-fixture-collection", rows)
        self.assertNotIn("test_control_plane_authored_fixture_collection.", rows["control-plane"]["argv"])

    def test_every_missing_support_file_refuses_narrowing(self):
        original = catalog._automatic_files_available
        for missing in catalog.AUTHORED_FIXTURE_COLLECTION_REQUIRED:
            with patch.object(catalog, "_automatic_files_available", side_effect=lambda root, check:
                    False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                rows = self.selected(list(catalog.AUTHORED_FIXTURE_COLLECTION_SCOPE))
            self.assertNotIn("authored-fixture-collection", rows, missing)
            self.assertIn("focused-tests", rows, missing)
            self.assertNotIn("-k", rows["control-plane"]["argv"], missing)


if __name__ == "__main__":
    unittest.main()
