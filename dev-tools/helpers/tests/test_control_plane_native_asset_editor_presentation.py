"""Native saved editors require whole editor files, strict types and support guards."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class NativeAssetEditorPresentationRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("architecture",), root=None):
        return {c["id"]: c for c in catalog.plan(root or self.root, list(paths), list(required), "b" * 64)["selected"]}

    def test_every_changed_editor_and_test_selects_whole_native_files_and_strict_types(self):
        for name in catalog.NATIVE_ASSET_EDITOR_CODE + catalog.NATIVE_ASSET_EDITOR_NODE_TESTS + catalog.NATIVE_ASSET_EDITOR_UI_TESTS:
            selected = self.select([name])
            for path in catalog.NATIVE_ASSET_EDITOR_NODE_TESTS:
                self.assertIn(path, selected["native-asset-editor-unit"]["argv"])
            for path in catalog.NATIVE_ASSET_EDITOR_UI_TESTS:
                self.assertIn(path, selected["native-asset-editor-ui"]["argv"])
            self.assertIn("--strict", selected["native-asset-editor-types"]["argv"])
            self.assertIn("--noEmit", selected["native-asset-editor-types"]["argv"])
            self.assertNotIn("completion-all", selected)
            self.assertNotIn("focused-tests", selected)

    def test_exact_scope_includes_support_guards_and_preserves_generic_fallback(self):
        selected = self.select(catalog.NATIVE_ASSET_EDITOR_SCOPE)
        for module in ("native_asset_editor_presentation", "focused", "support_registry", "supporting_work"):
            self.assertIn(f"test_control_plane_{module}.", selected["control-plane"]["argv"])
        self.assertNotIn("focused-tests", selected)
        for paths, required in [([*catalog.NATIVE_ASSET_EDITOR_SCOPE, "modules/ui/shared/asset-authoring/unknown.ts"], ("architecture",)),
                                (catalog.NATIVE_ASSET_EDITOR_SCOPE, ("focused-tests",)),
                                (catalog.NATIVE_ASSET_EDITOR_SCOPE, ("control-plane",))]:
            selected = self.select(paths, required)
            if required != ("control-plane",):
                self.assertIn("focused-tests", selected)
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected["control-plane"]["argv"])
            self.assertNotIn("-k", selected["control-plane"]["argv"])

    def test_native_staging_uses_real_dom_original_editors_and_saved_read_fixtures(self):
        selected = self.select(catalog.NATIVE_ASSET_EDITOR_SCOPE)
        for name in ("asset-window-staging.unit.test.ts", "native-asset-window.unit.test.tsx", "asset-window-surface.unit.test.tsx", "presentation-queue.unit.test.ts"):
            path = "modules/ui/shared/takeover/tests/" + name
            self.assertIn(path, selected["native-asset-editor-unit"]["argv"])
            self.assertIn(path, selected["native-asset-editor-types"]["argv"])
        self.assertIn("modules/application/use-cases/asset/tests/asset-window-contents-fixture.ts", catalog.NATIVE_ASSET_EDITOR_REQUIRED)
        self.assertIn("modules/ui/shared/asset-library/assetLibraryDetailPanels.tsx", catalog.NATIVE_ASSET_EDITOR_REQUIRED)
        self.assertIn("apps/desktop/src/preload/tests/asset-window-bridge.unit.test.ts", selected["native-asset-editor-unit"]["argv"])
        self.assertIn("apps/desktop/src/preload/tests/exposedApi.unit.test.ts", selected["native-asset-editor-unit"]["argv"])
        self.assertNotIn("apps/desktop/src/preload/tests/exposedApi.unit.test.ts", selected["native-asset-editor-types"]["argv"])
        self.assertIn("apps/desktop/src/preload/tests/asset-window-bridge.unit.test.ts", selected["native-asset-editor-types"]["argv"])
        self.assertNotIn("completion-all", selected)
        self.assertNotIn("headless-real-tiny-training-journey", selected)

    def test_missing_or_non_file_dependency_denies_narrow_controller_admission(self):
        with tempfile.TemporaryDirectory(prefix="na-") as temporary:
            root = Path(temporary)
            for name in catalog.NATIVE_ASSET_EDITOR_REQUIRED:
                target = root / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text("// inert\n", encoding="utf-8")
            for name in catalog.NATIVE_ASSET_EDITOR_REQUIRED:
                target = root / name
                target.unlink()
                for directory in (False, True):
                    if directory:
                        target.mkdir()
                    with mock.patch.object(catalog, "policy_digest", return_value="c" * 64):
                        selected = self.select(catalog.NATIVE_ASSET_EDITOR_SCOPE, root=root)
                    self.assertNotIn("native-asset-editor-unit", selected)
                    self.assertNotIn("native-asset-editor-types", selected)
                    self.assertNotIn("-k", selected["control-plane"]["argv"])
                    if directory:
                        target.rmdir()
                target.write_text("// inert\n", encoding="utf-8")

    def test_exact_desktop_bridge_keeps_whole_features_and_strict_app_types_without_unrelated_runs(self):
        self.assertTrue(catalog._native_asset_desktop_bridge_only(self.root, list(catalog.NATIVE_ASSET_DESKTOP_BRIDGE_SOURCES)))
        selected = self.select(catalog.NATIVE_ASSET_EDITOR_SCOPE)
        for name in ("native-asset-desktop-bridge-types", "headless-ui-control-authority", "headless-desktop-window-renderer",
                     "headless-desktop-takeover-controls", "headless-asset-window-preparation-unit"):
            self.assertIn(name, selected)
        self.assertIn("apps/desktop/src/renderer/App.tsx", selected["native-asset-desktop-bridge-types"]["argv"])
        self.assertIn("--strict", selected["native-asset-desktop-bridge-types"]["argv"])
        for unrelated in ("headless-training-public-desktop-ui", "headless-asset-public-server-build", "headless-asset-plan-public-thin-build"):
            self.assertNotIn(unrelated, selected)
        required = "headless-training-public-desktop-ui"
        self.assertIn(required, self.select(catalog.NATIVE_ASSET_EDITOR_SCOPE, ("architecture", required)))

    def test_bridge_guard_refuses_unknown_missing_duplicate_oversized_and_non_file_changes(self):
        paths = list(catalog.NATIVE_ASSET_DESKTOP_BRIDGE_SOURCES)
        with tempfile.TemporaryDirectory(prefix="nb-") as temporary:
            root = Path(temporary)
            for name in paths:
                target = root / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((self.root / name).read_bytes())
            self.assertTrue(catalog._native_asset_desktop_bridge_only(root, paths))
            for name in paths:
                target = root / name
                original = target.read_text(encoding="utf-8")
                fragment = catalog.NATIVE_ASSET_DESKTOP_BRIDGE_GUARDS[name][1][0][0]
                for failure, value in (("outside", original + "\n// unknown edit\n"),
                                       ("missing-block", original.replace(fragment, "", 1)),
                                       ("duplicate-block", original + fragment),
                                       ("oversized", "x" * (2 * 1024 * 1024 + 1))):
                    with self.subTest(path=name, failure=failure):
                        target.write_text(value, encoding="utf-8")
                        self.assertFalse(catalog._native_asset_desktop_bridge_only(root, paths))
                target.unlink()
                self.assertFalse(catalog._native_asset_desktop_bridge_only(root, paths))
                target.mkdir()
                self.assertFalse(catalog._native_asset_desktop_bridge_only(root, paths))
                target.rmdir()
                target.write_text(original, encoding="utf-8")
            with mock.patch.object(Path, "lstat", return_value=mock.Mock(st_mode=0o040755, st_file_attributes=0x400)):
                self.assertFalse(catalog._native_asset_desktop_bridge_only(root, paths))

    def test_failed_bridge_proof_retains_generic_controller_and_full_discovery(self):
        with mock.patch.object(catalog, "_native_asset_desktop_bridge_only", return_value=False):
            selected = self.select(catalog.NATIVE_ASSET_EDITOR_SCOPE)
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected["control-plane"]["argv"])
        self.assertNotIn("-k", selected["control-plane"]["argv"])
        self.assertIn("headless-training-public-desktop-ui", selected)


if __name__ == "__main__":
    unittest.main()
