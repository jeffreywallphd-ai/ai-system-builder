"""Manual Asset handoff keeps original whole consumers without broad model suites."""
from pathlib import Path
import sys
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class ManualAssetHandoffRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths=None, required=("native-asset-editor-unit", "native-asset-editor-ui", "native-asset-editor-types",
                                           "headless-desktop-window-renderer", "managed-native-asset-ui", "architecture")):
        return {c["id"]: c for c in catalog.plan(self.root,
            list(catalog.MANUAL_ASSET_HANDOFF_SCOPE if paths is None else paths), list(required), "b" * 64)["selected"]}

    def test_exact_scope_runs_registry_modals_original_editors_both_hosts_and_strict_types(self):
        selected = self.select()
        for name in catalog.MANUAL_ASSET_HANDOFF_NODE_TESTS:
            self.assertIn(name, selected["manual-asset-handoff-unit"]["argv"])
        for name in catalog.NATIVE_ASSET_EDITOR_UI_TESTS:
            self.assertIn(name, selected["native-asset-editor-ui"]["argv"])
        for name in catalog.MANUAL_ASSET_HANDOFF_TYPED:
            self.assertIn(name, selected["manual-asset-handoff-types"]["argv"])
        self.assertIn("manual-asset-handoff-thin-build", selected)
        self.assertIn("--strict", selected["manual-asset-handoff-types"]["argv"])
        for module in ("manual_asset_handoff", "native_asset_editor_presentation", "managed_native_asset", "focused"):
            self.assertIn(f"test_control_plane_{module}.", selected["control-plane"]["argv"])
        for omitted in ("focused-tests", "completion-all", "headless-real-tiny-training-journey", "headless-training-public-managed-ui"):
            self.assertNotIn(omitted, selected)

    def test_unknown_broad_entrypoint_and_explicit_generic_checks_keep_full_fallback(self):
        for paths, required in [([*catalog.MANUAL_ASSET_HANDOFF_SCOPE, "apps/thin-client/src/App.tsx"], ("architecture",)),
                                ([*catalog.MANUAL_ASSET_HANDOFF_SCOPE, "modules/ui/shared/unknown.ts"], ("architecture",)),
                                (None, ("control-plane",)), (None, ("focused-tests",))]:
            selected = self.select(paths, required)
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected["control-plane"]["argv"])
            self.assertNotIn("-k", selected["control-plane"]["argv"])
            if paths is not None and "apps/thin-client/src/App.tsx" in paths:
                # The existing App cohort supplies broader whole feature checks.
                self.assertIn("managed-headless-browser-consent-ui", selected)
            elif required != ("control-plane",): self.assertIn("focused-tests", selected)

    def test_missing_support_cannot_enable_narrowing(self):
        with mock.patch.object(catalog, "_automatic_files_available", return_value=False):
            selected = self.select(required=("architecture",))
            self.assertNotIn("manual-asset-handoff-unit", selected)
            self.assertNotIn("-k", selected["control-plane"]["argv"])


if __name__ == "__main__": unittest.main()
