"""Private saved-view transports need complete host, adapter, client and denial cases."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class SavedCustomizationTransportRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("architecture",), root=None):
        return {c["id"]: c for c in catalog.plan(root or self.root, list(paths), list(required), "b" * 64)["selected"]}

    def test_every_owned_code_and_test_selects_complete_lifecycle_read_files_and_strict_types(self):
        for name in catalog.SAVED_CUSTOMIZATION_TRANSPORT_CODE + catalog.SAVED_CUSTOMIZATION_TRANSPORT_NODE_TESTS + catalog.SAVED_CUSTOMIZATION_TRANSPORT_UI_TESTS:
            selected = self.select([name])
            for path in catalog.SAVED_CUSTOMIZATION_TRANSPORT_NODE_TESTS:
                self.assertIn(path, selected["saved-customization-transport-unit"]["argv"])
            self.assertIn("--strict", selected["saved-customization-transport-types"]["argv"])
            self.assertIn("--noEmit", selected["saved-customization-transport-types"]["argv"])
            for unrelated in ("focused-tests", "completion-all", "headless-bounded-text-feature"):
                self.assertNotIn(unrelated, selected)

    def test_exact_scope_preserves_unknown_and_explicit_generic_fallback(self):
        selected = self.select(catalog.SAVED_CUSTOMIZATION_TRANSPORT_SCOPE)
        self.assertIn("test_control_plane_saved_customization_transport.", selected["control-plane"]["argv"])
        self.assertIn("test_control_plane_focused.", selected["control-plane"]["argv"])
        self.assertNotIn("focused-tests", selected)
        for paths, required in [([*catalog.SAVED_CUSTOMIZATION_TRANSPORT_SCOPE, "modules/application/use-cases/asset-authoring/unknown.ts"], ("architecture",)),
                                (catalog.SAVED_CUSTOMIZATION_TRANSPORT_SCOPE, ("focused-tests",))]:
            selected = self.select(paths, required)
            self.assertIn("focused-tests", selected)
            self.assertNotIn("-k", selected["control-plane"]["argv"])

    def test_every_missing_or_directory_dependency_denies_complete_admission(self):
        with tempfile.TemporaryDirectory(prefix="sv-") as temporary:
            root = Path(temporary)
            for name in catalog.SAVED_CUSTOMIZATION_TRANSPORT_REQUIRED:
                target = root / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text("// inert\n", encoding="utf-8")
            for name in catalog.SAVED_CUSTOMIZATION_TRANSPORT_REQUIRED:
                target = root / name
                target.unlink()
                for directory in (False, True):
                    if directory:
                        target.mkdir()
                    # Only this inert routing fixture substitutes policy hashing.
                    # Real production hashing and fresh admission remain intact.
                    with mock.patch.object(catalog, "policy_digest", return_value="c" * 64):
                        selected = self.select(catalog.SAVED_CUSTOMIZATION_TRANSPORT_SCOPE, root=root)
                    self.assertNotIn("saved-customization-transport-unit", selected)
                    self.assertNotIn("saved-customization-transport-types", selected)
                    self.assertNotIn("-k", selected["control-plane"]["argv"])
                    if directory:
                        target.rmdir()
                target.write_text("// inert\n", encoding="utf-8")


if __name__ == "__main__":
    unittest.main()
