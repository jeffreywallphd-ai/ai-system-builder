"""Keep form feature verification bounded to the files named by the check."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane.catalog import plan


ROOT = Path(__file__).resolve().parents[3]
DESKTOP = "published-form-desktop-bridge"
EDITOR = "published-form-editor-interactions"
BROWSER = "published-form-browser-client"
BROWSER_PAGE = "apps/thin-client/src/pages/SystemBuilderPage.tsx"
HOST = "published-form-host-composition"
HOST_REGISTRATION = "published-form-host-registration"
HOST_DEFINITIONS = "published-form-host-definitions"
FORM_PUBLICATION_JOURNEY = "dev-tools/scripts/qualification/visual-composer/e2e/form-composer-publication-journey.ts"
FORM_DESKTOP_PROFILE = "dev-tools/scripts/qualification/visual-composer/e2e/form-composer-desktop-profile.ts"
SHARED_DESKTOP_CASE = "dev-tools/scripts/qualification/visual-composer/e2e/isolated-desktop-case.ts"
PRELOAD = "apps/desktop/src/preload/exposedApi.ts"
FORM_VIEW = "modules/ui/shared/system-builder/SystemFormComposerView.tsx"
DESKTOP_HOST = "modules/hosts/desktop/composition/composeDesktopHost.ts"
SERVER_HOST = "modules/hosts/server/composition/composeServerHost.ts"
UNRELATED = "apps/desktop/src/renderer/features/image-generation/Unrelated.tsx"
BRIDGE_TEST = "apps/desktop/src/preload/tests/publishedSystemFormBridge.unit.test.ts"
BUILD_TEST = "apps/desktop/tests/desktop-webpack-tsconfig.unit.test.ts"
REGISTRATION_TESTS = [
    "modules/hosts/desktop/composition/tests/published-form-host-registration.unit.test.ts",
    "modules/hosts/server/composition/tests/published-form-host-registration.unit.test.ts",
]


def chosen(paths, required):
    return {check["id"]: check for check in plan(ROOT, paths, required, "candidate")["selected"]}


class PublishedFormFeatureChecksTest(unittest.TestCase):
    def assert_generic_or_window_coverage(self, selected, path, family):
        if "focused-tests" in selected:
            return
        # Later installed window profiles own these transport/root sources.
        # Require their COMPLETE current evidence, not any selected check.
        for suffix in ("unit", "ui", "types", "server-build", "thin-build"):
            self.assertIn(f"{family}-{suffix}", selected)
        self.assertIn(path, selected[f"{family}-types"]["argv"])
        self.assertIn("--strict", selected[f"{family}-types"]["argv"])
        if family == "system-window-integration":
            self.assertIn(f"{family}-nodenext", selected)
            self.assertIn(HOST, selected)
            self.assertTrue(selected[HOST]["argv"][-1].endswith("submit-released-system-form.use-case.unit.test.ts"))

    def test_desktop_opt_in_runs_bridge_and_actual_desktop_target(self):
        selected = chosen([PRELOAD, FORM_VIEW], [DESKTOP, EDITOR])
        self.assertNotIn("focused-tests", selected)
        self.assertEqual(selected[DESKTOP]["argv"][-2:], [BRIDGE_TEST, BUILD_TEST])
        self.assertTrue(selected[EDITOR]["argv"][-1].endswith("SystemBuilderWorkspace.interaction.ui.test.tsx"))
        self.assertNotIn(HOST, selected)
        self.assertNotIn(BROWSER, selected)
        self.assertNotIn("completion-standardande2e", selected)
        self.assertNotIn("completion-all", selected)

    def test_generic_coverage_is_preserved_for_unowned_and_explicit_paths(self):
        selected = chosen([PRELOAD], ["architecture"])
        self.assert_generic_or_window_coverage(selected, PRELOAD, "system-window-transport")
        self.assertNotIn(DESKTOP, selected)
        self.assertIn("focused-tests", chosen([PRELOAD, UNRELATED], [DESKTOP]))
        self.assertIn("focused-tests", chosen([PRELOAD, FORM_VIEW], [DESKTOP]))
        self.assertIn("focused-tests", chosen([PRELOAD], [DESKTOP, "focused-tests"]))

    def test_browser_and_host_require_their_own_exact_checks(self):
        browser = "apps/thin-client/src/features/system-builder/api/thinClientSystemPublishedFormClient.ts"
        host = "modules/hosts/shared/composition/composePublishedSystemForms.ts"
        selected = chosen([browser, host], [BROWSER, HOST])
        self.assertNotIn("focused-tests", selected)
        self.assertTrue(selected[BROWSER]["argv"][-1].endswith("thinClientSystemPublishedFormClient.unit.test.ts"))
        self.assertTrue(selected[HOST]["argv"][-1].endswith("submit-released-system-form.use-case.unit.test.ts"))
        self.assertIn("focused-tests", chosen([browser, host], [BROWSER]))
        self.assert_generic_or_window_coverage(chosen([DESKTOP_HOST, host], [HOST]), DESKTOP_HOST, "system-window-integration")
        self.assert_generic_or_window_coverage(chosen([SERVER_HOST, host], [HOST]), SERVER_HOST, "system-window-integration")
        self.assertNotIn("focused-tests", chosen([browser, BROWSER_PAGE], [BROWSER]))
        self.assertIn("focused-tests", chosen([browser, BROWSER_PAGE, "apps/thin-client/src/pages/UnrelatedPage.tsx"], [BROWSER]))

    def test_host_roots_need_actual_registration_coverage(self):
        selected = chosen([DESKTOP_HOST, SERVER_HOST, *REGISTRATION_TESTS], [HOST_REGISTRATION])
        self.assertNotIn("focused-tests", selected)
        self.assertEqual(selected[HOST_REGISTRATION]["argv"][-2:], REGISTRATION_TESTS)
        self.assertNotIn(HOST, selected)
        self.assertNotIn(HOST_REGISTRATION, chosen([DESKTOP_HOST], ["architecture"]))
        self.assertIn("focused-tests", chosen([DESKTOP_HOST, UNRELATED], [HOST_REGISTRATION]))

    def test_form_host_definition_changes_automatically_select_bounded_discovery(self):
        paths = [FORM_PUBLICATION_JOURNEY, FORM_DESKTOP_PROFILE]
        selected = chosen(paths, ["documentation"])
        self.assertNotIn("focused-tests", selected)
        self.assertTrue(selected[HOST_DEFINITIONS]["argv"][-1].endswith("form-composer-host-definitions.unit.test.mjs"))
        self.assertNotIn(HOST_DEFINITIONS, chosen([SHARED_DESKTOP_CASE], ["documentation"]))
        self.assertIn("focused-tests", chosen([*paths, SHARED_DESKTOP_CASE], ["documentation"]))
        self.assertIn("focused-tests", chosen([*paths, UNRELATED], ["documentation"]))
        self.assertIn("focused-tests", chosen(paths, ["documentation", "focused-tests"]))


if __name__ == "__main__":
    unittest.main()
