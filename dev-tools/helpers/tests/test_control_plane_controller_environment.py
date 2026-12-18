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

    def test_desktop_asset_assistant_timing_profile_is_explicit_and_preserves_ordinary_limit(self):
        timed = "desktop-assistant-asset-portfolio-actual"
        ordinary = "desktop-assistant-journey-packaged"
        fixture = "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-frontier-assistant.e2e.spec.ts"
        original = self.selected([], (ordinary,))
        extended = self.selected([], (timed,))
        self.assertIn(ordinary, original)
        self.assertNotIn(timed, original)
        self.assertIn(timed, extended)
        self.assertNotIn(ordinary, extended)
        self.assertIn("packaged-desktop-frontier-assistant.e2e.spec.ts", original[ordinary]["argv"])
        self.assertEqual(extended[timed]["argv"], ["node", "--import", "tsx", catalog.DESKTOP_ASSET_ASSISTANT_TIMING_ENTRY])
        self.assertEqual(original[ordinary]["timeout"], 900)
        self.assertEqual(extended[timed]["timeout"], 1560)
        self.assertNotIn(timed, self.selected([fixture]))

    def test_source_only_desktop_asset_timing_keeps_native_checks_for_other_requests(self):
        files = [catalog.DESKTOP_ASSET_ASSISTANT_TIMING_CASE, catalog.DESKTOP_ASSET_ASSISTANT_TIMING_TEST,
                 catalog.DESKTOP_ASSET_ASSISTANT_TIMING_HELPER]
        native = "desktop-assistant-journey-packaged"
        source = ("desktop-assistant-journey-protocol", "desktop-assistant-journey-types")
        self.assertIn(native, self.selected(files, ("desktop-assistant-journey-protocol",)))
        scoped = self.selected(files, source)
        self.assertNotIn(native, scoped)
        self.assertTrue(set(source) <= set(scoped))
        self.assertIn(catalog.DESKTOP_ASSET_ASSISTANT_TIMING_SOURCE, scoped)
        self.assertEqual(scoped["desktop-assistant-journey-types"]["argv"][-1], catalog.DESKTOP_ASSET_ASSISTANT_TIMING_ENTRY)
        with_entry = self.selected([*files, catalog.DESKTOP_ASSET_ASSISTANT_TIMING_ENTRY], source)
        self.assertNotIn("focused-tests", with_entry)
        self.assertNotIn(native, with_entry)
        self.assertIn(native, self.selected(files, (*source, native)))
        catalog_path = "dev-tools/helpers/control_plane/catalog.py"
        with patch.object(catalog, "_desktop_asset_assistant_timing_catalog_only", return_value=False):
            unowned = self.selected([*files, catalog_path], source)
            self.assertIn(native, unowned)
            self.assertNotIn("test_control_plane_controller_environment.", unowned["control-plane"]["argv"])
        existing = catalog._DeferredSupport

        def without_entry(root, names):
            if catalog.DESKTOP_ASSET_ASSISTANT_TIMING_ENTRY in names:
                return False
            return existing(root, names)

        with patch.object(catalog, "_DeferredSupport", side_effect=without_entry):
            missing_entry = self.selected(files, source)
            self.assertIn(native, missing_entry)
        self.assertIn(native, self.selected([*files, "apps/desktop/src/main.ts"], source))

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
