"""Asset activation retains original Root/SDK consumers and conservative routing."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class AssetNativeActivationRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths=None, required=("architecture",), root=None):
        return {check["id"]: check for check in catalog.plan(root or self.root,
            list(catalog.ASSET_NATIVE_ACTIVATION_SCOPE if paths is None else paths),
            list(required), "b" * 64)["selected"]}

    def test_known_scope_keeps_roots_sdk_types_builds_and_security_consumers(self):
        selected = self.select()
        for identity in ("asset-native-activation-unit", "asset-native-activation-sdk", "asset-native-activation-types",
                "asset-native-activation-server-build", "asset-native-activation-thin-build",
                "asset-native-activation-mcp-types", "managed-headless-browser-consent-http"):
            self.assertIn(identity, selected)
        for name in catalog.ASSET_NATIVE_ACTIVATION_NODE_TESTS:
            self.assertIn(name, selected["asset-native-activation-unit"]["argv"])
        self.assertIn("modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts",
            selected["asset-native-activation-sdk"]["argv"])
        for name in catalog.ASSET_NATIVE_ACTIVATION_TYPED:
            self.assertIn(name, selected["asset-native-activation-types"]["argv"])
        self.assertIn("--strict", selected["asset-native-activation-types"]["argv"])
        self.assertIn("test_control_plane_asset_native_activation.", selected["control-plane"]["argv"])
        for forbidden in ("focused-tests", "completion-all", "headless-real-tiny-training-journey",
                "headless-training-public-managed-ui"):
            self.assertNotIn(forbidden, selected)

    def test_unknown_scope_explicit_generic_and_changed_bridges_keep_original_checks(self):
        for paths, required in (([*catalog.ASSET_NATIVE_ACTIVATION_SCOPE, "modules/contracts/headless/unknown.ts"], ("architecture",)),
                (None, ("control-plane",)), (None, ("focused-tests",))):
            selected = self.select(paths, required)
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected["control-plane"]["argv"])
            self.assertNotIn("-k", selected["control-plane"]["argv"])
            if required != ("control-plane",):
                self.assertIn("focused-tests", selected)
        with mock.patch.object(catalog, "_asset_native_activation_bridge_only", return_value=False):
            selected = self.select()
            self.assertIn("focused-tests", selected)
            self.assertNotIn("-k", selected["control-plane"]["argv"])

    def test_missing_support_or_non_files_never_select_the_closed_cohort(self):
        with mock.patch.object(catalog, "_automatic_files_available", return_value=False):
            selected = self.select()
            self.assertNotIn("asset-native-activation-unit", selected)
            self.assertNotIn("-k", selected["control-plane"]["argv"])
        with tempfile.TemporaryDirectory(prefix="asset-activation-") as temporary:
            root = Path(temporary)
            name = catalog.ASSET_NATIVE_ACTIVATION_REQUIRED[0]
            target = root / name
            target.parent.mkdir(parents=True)
            self.assertFalse(catalog._automatic_files_available(root, {"automatic_required_files": (name,)}))
            target.mkdir()
            self.assertFalse(catalog._automatic_files_available(root, {"automatic_required_files": (name,)}))

    def test_exact_root_and_sdk_reversal_rejects_other_edits_aliases_and_oversize(self):
        names = list(catalog.ASSET_NATIVE_ACTIVATION_BRIDGE_GUARDS)
        self.assertEqual(len(names), 3)
        self.assertTrue(catalog._asset_native_activation_bridge_only(self.root, names))
        with tempfile.TemporaryDirectory(prefix="asset-activation-bridge-") as temporary:
            root = Path(temporary)
            for name in names:
                target = root / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((self.root / name).read_bytes())
            self.assertTrue(catalog._asset_native_activation_bridge_only(root, names))
            for name in names:
                target = root / name
                original = target.read_text(encoding="utf-8")
                fragment = catalog.ASSET_NATIVE_ACTIVATION_BRIDGE_GUARDS[name][1][0][0]
                for bad in (original + "\n// unrelated source\n", original.replace(fragment, "", 1),
                        original + fragment, "x" * (2 * 1024 * 1024 + 1)):
                    target.write_text(bad, encoding="utf-8")
                    self.assertFalse(catalog._asset_native_activation_bridge_only(root, names))
                target.unlink()
                self.assertFalse(catalog._asset_native_activation_bridge_only(root, names))
                target.mkdir()
                self.assertFalse(catalog._asset_native_activation_bridge_only(root, names))
                target.rmdir()
                target.write_text(original, encoding="utf-8")
            with mock.patch.object(Path, "lstat", return_value=mock.Mock(st_mode=0o100644, st_file_attributes=0x400)):
                self.assertFalse(catalog._asset_native_activation_bridge_only(root, names))


if __name__ == "__main__":
    unittest.main()
