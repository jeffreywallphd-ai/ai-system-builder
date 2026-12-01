"""Managed private native views retain exact feature coverage and conservative fallbacks."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class ManagedNativeAssetRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths=None, required=("architecture",), root=None):
        return {c["id"]: c for c in catalog.plan(root or self.root,
            list(catalog.MANAGED_NATIVE_ASSET_SCOPE if paths is None else paths), list(required), "b" * 64)["selected"]}

    def test_known_scope_runs_complete_features_types_builds_and_original_security_consumers(self):
        selected = self.select()
        for name in ("managed-native-asset-protocol-unit", "managed-native-asset-ui", "managed-native-asset-types",
                "managed-native-asset-server-build", "managed-native-asset-thin-build", "managed-headless-browser-consent-http"):
            self.assertIn(name, selected)
        for name in catalog.MANAGED_NATIVE_ASSET_UI_TESTS:
            self.assertIn(name, selected["managed-native-asset-ui"]["argv"])
        for name in catalog.MANAGED_NATIVE_ASSET_TYPED:
            self.assertIn(name, selected["managed-native-asset-types"]["argv"])
        self.assertIn("--strict", selected["managed-native-asset-types"]["argv"])
        self.assertIn("modules/adapters/transport/api-express/security/security-enforcement.unit.test.ts",
            selected["managed-headless-browser-consent-http"]["argv"])
        for suffix in ("managed_native_asset", "native_asset_editor_presentation", "focused"):
            self.assertIn(f"test_control_plane_{suffix}.", selected["control-plane"]["argv"])
        for forbidden in ("focused-tests", "completion-all", "headless-real-tiny-training-journey", "headless-training-public-managed-ui"):
            self.assertNotIn(forbidden, selected)

    def test_unknown_scope_explicit_generic_and_failed_bridge_keep_original_fallback(self):
        cases = [([*catalog.MANAGED_NATIVE_ASSET_SCOPE, "modules/contracts/headless/unknown.ts"], ("architecture",)),
            (None, ("control-plane",)), (None, ("focused-tests",))]
        for paths, required in cases:
            selected = self.select(paths, required)
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected["control-plane"]["argv"])
            self.assertNotIn("-k", selected["control-plane"]["argv"])
            if required != ("control-plane",):
                self.assertIn("focused-tests", selected)
        with mock.patch.object(catalog, "_managed_native_asset_bridge_only", return_value=False):
            selected = self.select()
            self.assertIn("focused-tests", selected)
            self.assertNotIn("-k", selected["control-plane"]["argv"])

    def test_missing_and_non_file_support_do_not_enable_narrow_controller(self):
        with mock.patch.object(catalog, "_automatic_files_available", return_value=False):
            selected = self.select()
            self.assertNotIn("managed-native-asset-protocol-unit", selected)
            self.assertNotIn("-k", selected["control-plane"]["argv"])
        with tempfile.TemporaryDirectory(prefix="mn-") as temporary:
            root = Path(temporary)
            name = catalog.MANAGED_NATIVE_ASSET_REQUIRED[0]
            target = root / name
            target.parent.mkdir(parents=True)
            self.assertFalse(catalog._automatic_files_available(root, {"automatic_required_files": (name,)}))
            target.mkdir()
            self.assertFalse(catalog._automatic_files_available(root, {"automatic_required_files": (name,)}))

    def test_bridge_reversal_proves_only_the_finite_surface_barrel_and_policy_additions(self):
        names = list(catalog.MANAGED_NATIVE_ASSET_BRIDGE_GUARDS)
        self.assertTrue(catalog._managed_native_asset_bridge_only(self.root, names))
        with tempfile.TemporaryDirectory(prefix="mb-") as temporary:
            root = Path(temporary)
            for name in names:
                target = root / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((self.root / name).read_bytes())
            self.assertTrue(catalog._managed_native_asset_bridge_only(root, names))
            for name in names:
                target = root / name
                original = target.read_text(encoding="utf-8")
                fragment = catalog.MANAGED_NATIVE_ASSET_BRIDGE_GUARDS[name][1][0][0]
                for bad in (original + "\n// unrelated source\n", original.replace(fragment, "", 1), original + fragment,
                            "x" * (2 * 1024 * 1024 + 1)):
                    target.write_text(bad, encoding="utf-8")
                    self.assertFalse(catalog._managed_native_asset_bridge_only(root, names))
                target.unlink()
                self.assertFalse(catalog._managed_native_asset_bridge_only(root, names))
                target.mkdir()
                self.assertFalse(catalog._managed_native_asset_bridge_only(root, names))
                target.rmdir()
                target.write_text(original, encoding="utf-8")
            with mock.patch.object(Path, "lstat", return_value=mock.Mock(st_mode=0o100644, st_file_attributes=0x400)):
                self.assertFalse(catalog._managed_native_asset_bridge_only(root, names))


if __name__ == "__main__":
    unittest.main()
