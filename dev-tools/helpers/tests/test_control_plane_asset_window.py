"""Private Asset preparation has bounded feature checks, not UI qualification."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class AssetWindowPreparationRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("architecture",), root=None):
        return {c["id"]: c for c in catalog.plan(root or self.root, list(paths), list(required), "b" * 64)["selected"]}

    def test_each_new_source_selects_whole_files_and_strict_types(self):
        for source in catalog.ASSET_WINDOW_PREPARATION_CODE + catalog.ASSET_WINDOW_PREPARATION_TESTS[:2] + (catalog.ASSET_WINDOW_CONTENTS_TEST,) + catalog.ASSET_WINDOW_DELIVERY_TESTS:
            checks = self.select([source])
            unit = checks["headless-asset-window-preparation-unit"]["argv"]
            for path in catalog.ASSET_WINDOW_PREPARATION_TESTS:
                self.assertIn(path, unit)
            self.assertIn("--strict", checks["headless-asset-window-preparation-types"]["argv"])
            for path in catalog.ASSET_WINDOW_CONTENTS_CODE + (catalog.ASSET_WINDOW_CONTENTS_TEST,):
                self.assertIn(path, checks["headless-asset-window-preparation-types"]["argv"])
            for path in catalog.ASSET_WINDOW_DELIVERY_CODE + catalog.ASSET_WINDOW_DELIVERY_TESTS:
                self.assertIn(path, checks["headless-asset-window-preparation-types"]["argv"])
            for name in ("focused-tests", "completion-all", "headless-bounded-text-feature"):
                if name == "focused-tests" and source == catalog.ASSET_WINDOW_DELIVERY_CODE[5]:
                    self.assertIn(name, checks, "A Root-only edit keeps conservative coverage.")
                else:
                    self.assertNotIn(name, checks, source)

    def test_desktop_delivery_keeps_original_ipc_contract_owner_and_related_preview_files(self):
        checks = self.select([catalog.ASSET_WINDOW_DELIVERY_CODE[2], catalog.ASSET_WINDOW_DELIVERY_CODE[4],
                              catalog.ASSET_WINDOW_DELIVERY_CODE[6]])
        unit = checks["headless-asset-window-preparation-unit"]["argv"]
        self.assertEqual(unit.count("--test-concurrency=1"), 1)
        for name in catalog.ASSET_WINDOW_DELIVERY_TESTS + catalog.ASSET_WINDOW_PREPARATION_TESTS[:2]:
            self.assertIn(name, unit)
        self.assertIn("--strict", checks["headless-asset-window-preparation-types"]["argv"])
        for name in ("completion-all", "headless-model-window-desktop-journey", "headless-bounded-text-feature"):
            self.assertNotIn(name, checks)

    def test_complete_private_root_cohort_keeps_actual_owners_and_explicit_or_mixed_fallback(self):
        cohort = catalog.ASSET_WINDOW_DESKTOP_COHORT
        checks = self.select(cohort)
        for name in catalog.ASSET_WINDOW_DESKTOP_CHECKS:
            self.assertIn(name, checks)
        for name in ("headless-training-public-desktop-unit", "headless-model-download-public-unit",
                     "headless-asset-plan-public-thin-build", "headless-asset-public-server-build"):
            self.assertNotIn(name, checks)
        explicit = self.select(cohort, ("architecture", "headless-model-download-public-unit"))
        self.assertIn("headless-model-download-public-unit", explicit)
        for paths in ([*cohort, "modules/hosts/shared/composition/unknown.ts"],
                      [*cohort, "modules/contracts/headless/index.ts"],
                      [path for path in cohort if path != "modules/hosts/shared/composition/composeAssetWindowContents.ts"]):
            mixed = self.select(paths)
            self.assertIn("headless-training-public-desktop-unit", mixed)
            self.assertIn("headless-model-download-public-unit", mixed)

    def test_root_source_guard_refuses_other_changes_missing_duplicate_or_oversized_blocks(self):
        name = catalog.ASSET_WINDOW_DELIVERY_CODE[5]
        source = (self.root / name).read_text(encoding="utf-8")
        self.assertTrue(catalog._private_asset_delivery_host_only(self.root))
        self.assertTrue(catalog._saved_studio_host_read_only(self.root))
        with tempfile.TemporaryDirectory(prefix="private-asset-root-") as temporary:
            root = Path(temporary)
            target = root / name
            target.parent.mkdir(parents=True)
            target.write_text(source, encoding="utf-8")
            self.assertTrue(catalog._private_asset_delivery_host_only(root))
            for changed in (source + "\n// unrelated training/download edit\n",
                            source.replace(catalog.ASSET_WINDOW_DESKTOP_BLOCK, "", 1),
                            source + catalog.ASSET_WINDOW_DESKTOP_BLOCK, "x" * (2 * 1024 * 1024 + 1)):
                target.write_text(changed, encoding="utf-8")
                self.assertFalse(catalog._private_asset_delivery_host_only(root))
        with mock.patch.object(catalog, "_private_asset_delivery_host_only", return_value=False):
            checks = self.select(catalog.ASSET_WINDOW_DESKTOP_COHORT)
        for name in ("focused-tests", "headless-training-public-desktop-unit", "headless-model-download-public-unit"):
            self.assertIn(name, checks)
        self.assertNotIn("-k", checks["control-plane"]["argv"])

    def test_exact_controller_scope_preserves_unknown_and_explicit_fallback(self):
        checks = self.select(catalog.ASSET_WINDOW_PREPARATION_SCOPE)
        self.assertIn("test_control_plane_asset_window.", checks["control-plane"]["argv"])
        self.assertIn("test_control_plane_focused.", checks["control-plane"]["argv"])
        # The complete scope includes the shared family barrel. Its other
        # consumers still need generic discovery beside the private checks.
        self.assertEqual(checks["focused-tests"]["argv"],
                         [sys.executable, "-B", "dev-tools/helpers/run_focused_checks.py"])
        private_scope = [path for path in catalog.ASSET_WINDOW_PREPARATION_SCOPE
                         if path != "modules/contracts/headless/index.ts"]
        private = self.select(private_scope)
        self.assertIn("test_control_plane_asset_window.", private["control-plane"]["argv"])
        self.assertNotIn("focused-tests", private)
        for paths, required in [([*catalog.ASSET_WINDOW_PREPARATION_SCOPE, "modules/hosts/shared/composition/unknown.ts"], ("architecture",)),
                                (catalog.ASSET_WINDOW_PREPARATION_SCOPE, ("focused-tests",))]:
            checks = self.select(paths, required)
            self.assertIn("focused-tests", checks)
            self.assertNotIn("-k", checks["control-plane"]["argv"])

    def test_every_missing_or_directory_dependency_denies_the_complete_profile(self):
        with tempfile.TemporaryDirectory(prefix="asset-window-routing-") as temporary:
            root = Path(temporary)
            for name in catalog.ASSET_WINDOW_PREPARATION_REQUIRED:
                target = root / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text("// inert\n", encoding="utf-8")

            for name in catalog.ASSET_WINDOW_PREPARATION_REQUIRED:
                target = root / name
                target.unlink()
                for directory in (False, True):
                    if directory:
                        target.mkdir()
                    # This inert routing fixture deliberately replaces real policy
                    # files with missing paths/directories. Production hashing and
                    # admission are exercised separately and remain unchanged.
                    with mock.patch.object(catalog, "policy_digest", return_value="c" * 64):
                        checks = self.select(catalog.ASSET_WINDOW_PREPARATION_SCOPE, root=root)
                    self.assertNotIn("headless-asset-window-preparation-unit", checks)
                    self.assertNotIn("headless-asset-window-preparation-types", checks)
                    self.assertNotIn("-k", checks["control-plane"]["argv"])
                    if directory:
                        target.rmdir()
                target.write_text("// inert\n", encoding="utf-8")

    def test_family_barrel_change_retains_original_public_reads_and_private_preparation_checks(self):
        checks = self.select([
            "modules/contracts/headless/index.ts", catalog.ASSET_WINDOW_PREPARATION_CODE[1],
            "dev-tools/helpers/control_plane/catalog.py", catalog.ASSET_WINDOW_PREPARATION_CONTROLLER,
        ], ("contract-family-surface-unit", "architecture"))
        for name in ("contract-family-surface-unit", "headless-asset-window-preparation-unit",
                     "headless-asset-window-preparation-types", "headless-asset-public-reads-unit"):
            self.assertIn(name, checks)
        self.assertIn("test_control_plane_asset_window.", checks["control-plane"]["argv"])
        self.assertEqual(checks["focused-tests"]["argv"],
                         [sys.executable, "-B", "dev-tools/helpers/run_focused_checks.py"])


if __name__ == "__main__":
    unittest.main()
