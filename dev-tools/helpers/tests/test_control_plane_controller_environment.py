"""Nested test environment repair keeps whole checks and conservative fallback."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "dev-tools/helpers"))
from control_plane import catalog


class ControllerEnvironmentRoutingTests(unittest.TestCase):
    def selected(self, paths, required=()):
        checks = ["documentation", "scoped-roadmaps-view", *required]
        return {row["id"]: row for row in catalog.plan(ROOT, paths, checks, "a" * 64)["selected"]}

    def test_exact_scope_runs_complete_causal_tests_and_all_existing_dom_cases(self):
        rows = self.selected(list(catalog.CONTROLLER_ENVIRONMENT_SCOPE))
        self.assertNotIn("focused-tests", rows)
        self.assertNotIn("review-site", rows)
        self.assertEqual(rows["controller-environment-unit"]["argv"], ["node", "--test", "--", catalog.CONTROLLER_ENVIRONMENT_SCOPE[2]])
        self.assertEqual(rows["controller-environment-unit"]["timeout"], 120)
        self.assertIn("dev-tools/scripts/testing/control-plane-guard.unit.test.mjs", rows["scoped-roadmaps-view"]["argv"])
        self.assertIn("test_control_plane_controller_environment.", rows["control-plane"]["argv"])
        self.assertIn("test_control_plane_focused.", rows["control-plane"]["argv"])
        for row in rows.values():
            self.assertFalse(row["id"].startswith("completion-"))
            self.assertNotIn("--native-abi", row["argv"])
            self.assertNotIn("--native-feature-child", row["argv"])

    def test_census_node_sources_run_through_the_node_owner(self):
        sources = [
            "dev-tools/helpers/ui_coverage_census.mjs",
            "dev-tools/helpers/tests/ui-coverage-census.unit.test.mjs",
        ]
        owner = "headless-composer-draft-witnesses"
        for source in sources:
            rows = self.selected([source], (owner,))
            self.assertIn(owner, rows)
            self.assertIn(sources[1], rows[owner]["argv"])
            self.assertNotIn("control-plane", rows)
        ordinary = self.selected([sources[1]])
        self.assertIn(owner, ordinary)
        self.assertNotIn("control-plane", ordinary)
        self.assertIn("control-plane", self.selected(sources, ("control-plane",)))
        self.assertIn("control-plane", self.selected([
            sources[1], "dev-tools/helpers/tests/test_control_plane_approved_system_operation_owner.py",
        ]))

    def test_packaged_saved_system_runs_only_when_explicitly_selected(self):
        spec = "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-ui-takeover.e2e.spec.ts"
        exact = "headless-packaged-desktop-saved-view"
        default = "headless-packaged-desktop-journey"
        root = ROOT
        plan = catalog.plan(root, [], [exact], "a" * 64)
        self.assertEqual([row["id"] for row in plan["selected"]], [exact])
        row = plan["selected"][0]
        self.assertEqual(row["timeout"], 720)
        self.assertEqual(row["argv"][1:], [
            "node_modules/@playwright/test/cli.js", "test",
            "--config=dev-tools/config/playwright.visual-composer.config.ts", "--project=packaged-desktop",
            "--workers=1", "--retries=0", "--forbid-only",
            "--grep=a real paired client presents a saved Windows resource and the user revokes before continuing saved work$", "packaged-desktop-ui-takeover.e2e.spec.ts",
        ])
        self.assertNotIn(exact, self.selected([spec]))
        self.assertIn("focused-tests", self.selected([spec], (exact,)))
        self.assertIn("focused-tests", self.selected([spec, "modules/contracts/headless/unrelated.ts"], (exact,)))
        legacy = catalog.plan(root, [], [default], "a" * 64)["selected"]
        self.assertEqual([entry["id"] for entry in legacy], [default])
        self.assertEqual(legacy[0]["timeout"], 720)
        self.assertEqual(legacy[0]["argv"][1:], [
            "node_modules/@playwright/test/cli.js", "test",
            "--config=dev-tools/config/playwright.visual-composer.config.ts", "--project=packaged-desktop",
            "packaged-desktop-headless.e2e.spec.ts", "packaged-desktop-ui-takeover.e2e.spec.ts",
        ])

    def test_can_explicitly_check_types_for_the_entire_packaged_takeover_fixture(self):
        path = "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-ui-takeover.e2e.spec.ts"
        types = "headless-packaged-desktop-takeover-fixture-types"
        view = "headless-packaged-desktop-saved-view"
        self.assertNotIn(types, self.selected([path]))
        self.assertIn("focused-tests", self.selected([path], (view,)))
        scoped = self.selected([path], (types,))
        self.assertNotIn("focused-tests", scoped)
        self.assertNotIn(view, scoped)
        self.assertEqual(scoped[types]["timeout"], 120)
        self.assertEqual(scoped[types]["argv"][1:], [
            "node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck",
            "--target", "ES2022", "--module", "ES2022", "--moduleResolution", "node",
            "--esModuleInterop", "--resolveJsonModule", "--jsx", "react-jsx",
            "--lib", "ES2024,DOM,DOM.Iterable", path,
        ])
        other = "dev-tools/scripts/qualification/visual-composer/e2e/unrelated.e2e.spec.ts"
        self.assertIn("focused-tests", self.selected([path, other], (types,)))

    def test_each_environment_owner_selects_the_complete_causal_profile(self):
        for source in catalog.CONTROLLER_ENVIRONMENT_SCOPE[:3]:
            self.assertIn("controller-environment-unit", self.selected([source]), source)

    def test_unknown_mixed_and_explicit_generic_requests_keep_their_checks(self):
        full = list(catalog.CONTROLLER_ENVIRONMENT_SCOPE)
        for paths, required in ((full + ["modules/unknown.ts"], ()),
                (full, ("focused-tests",)), (full, ("control-plane",))):
            rows = self.selected(paths, required)
            if required != ("control-plane",):
                self.assertIn("focused-tests", rows)
            self.assertNotIn("-k", rows["control-plane"]["argv"])
        self.assertIn("review-site", self.selected(full, ("review-site",)))

    def test_every_causal_source_and_support_batch_is_required(self):
        required = catalog.CONTROLLER_ENVIRONMENT_SCOPE + catalog.CHECKPOINT_COPY_REQUIRED + (
            "dev-tools/helpers/tests/test_control_plane_checkpoint_copy.py", "dev-tools/helpers/tests/test_control_plane_focused.py")
        original = catalog._automatic_files_available
        for missing in dict.fromkeys(required):
            with patch.object(catalog, "_automatic_files_available", side_effect=lambda root, check:
                    False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                rows = self.selected(list(catalog.CONTROLLER_ENVIRONMENT_SCOPE))
            self.assertNotIn("controller-environment-unit", rows, missing)
            self.assertIn("focused-tests", rows, missing)
            self.assertNotIn("test_control_plane_controller_environment.", rows["control-plane"]["argv"], missing)


if __name__ == "__main__":
    unittest.main()
