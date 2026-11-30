"""Original-source fixture checks preserve all tests and generic fallback."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "dev-tools/helpers"))
from control_plane import catalog


class SourceBoundFixtureRoutingTests(unittest.TestCase):
    def selected(self, paths, required=()):
        return {row["id"]: row for row in catalog.plan(ROOT, paths, ["documentation", *required], "a" * 64)["selected"]}

    def test_known_scope_executes_all_affected_files_using_actual_source_lane_options(self):
        rows = self.selected(list(catalog.SOURCE_BOUND_FIXTURE_SCOPE))
        self.assertNotIn("focused-tests", rows)
        command = rows["original-source-fixture-unit"]["argv"]
        self.assertEqual(command[1:5], ["--no-preserve-symlinks", "--no-preserve-symlinks-main", "--import", "tsx"])
        self.assertEqual(len(catalog.SOURCE_BOUND_FIXTURE_TESTS), 17)
        self.assertIn("modules/adapters/transport/headless-mcp/tests/headless-asset-plan-inputs.unit.test.ts", catalog.SOURCE_BOUND_FIXTURE_TESTS)
        self.assertEqual(command[-19:], [*catalog.SOURCE_BOUND_FIXTURE_TESTS,
            catalog.STANDARD_RUNNER_CORE_TEST, catalog.SOURCE_BOUND_FIXTURE_CONTEXT_TEST])
        self.assertIn("standard-source-fixture-runner", self.selected(
            list(catalog.SOURCE_BOUND_FIXTURE_SCOPE), ("standard-source-fixture-runner",)))
        self.assertIn("authored-fixture-collection", rows)
        self.assertIn("test_control_plane_source_bound_fixtures.", rows["control-plane"]["argv"])
        self.assertIn("test_control_plane_focused.", rows["control-plane"]["argv"])
        for row in rows.values():
            self.assertFalse(row["id"].startswith("completion-"))
            self.assertNotIn("--native-abi", row["argv"])
            self.assertNotIn("--native-feature-child", row["argv"])

    def test_each_runner_source_requires_the_full_source_fixture_profile(self):
        for source in catalog.STANDARD_RUNNER_SOURCES + (catalog.SOURCE_BOUND_FIXTURE_CONTEXT_TEST,):
            self.assertIn("original-source-fixture-unit", self.selected([source]), source)

    def test_unknown_mixed_and_explicit_generic_checks_retain_fallback(self):
        full = list(catalog.SOURCE_BOUND_FIXTURE_SCOPE)
        for paths, required in ((full + ["modules/unknown.ts"], ()),
                (full, ("focused-tests",)), (full, ("control-plane",))):
            rows = self.selected(paths, required)
            if required != ("control-plane",):
                self.assertIn("focused-tests", rows)
            self.assertNotIn("-k", rows["control-plane"]["argv"])

    def test_every_bounded_support_batch_is_required_before_narrowing(self):
        original = catalog._automatic_files_available
        for missing in catalog.SOURCE_BOUND_FIXTURE_REQUIRED:
            with patch.object(catalog, "_automatic_files_available", side_effect=lambda root, check:
                    False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                rows = self.selected(list(catalog.SOURCE_BOUND_FIXTURE_SCOPE))
            self.assertNotIn("original-source-fixture-unit", rows, missing)
            self.assertIn("focused-tests", rows, missing)
            self.assertNotIn("test_control_plane_source_bound_fixtures.", rows["control-plane"]["argv"], missing)


if __name__ == "__main__":
    unittest.main()
