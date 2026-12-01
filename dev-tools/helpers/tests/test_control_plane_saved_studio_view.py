"""Readonly Studio reads preserve whole lifecycle, artifact, UI and host evidence."""
from pathlib import Path
import sys
import unittest
import tempfile
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class SavedStudioViewRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("architecture",)):
        return {c["id"]: c for c in catalog.plan(self.root, list(paths), list(required), "b" * 64)["selected"]}

    def test_original_source_and_new_tests_select_whole_lifecycle_artifact_ui_and_host_types(self):
        for path in catalog.SAVED_STUDIO_VIEW_CODE + catalog.SAVED_STUDIO_VIEW_TESTS[:2]:
            selected = self.select([path])
            for name in catalog.SAVED_STUDIO_VIEW_TESTS:
                self.assertIn(name, selected["saved-studio-view-unit"]["argv"])
            self.assertIn("--strict", selected["saved-studio-view-types"]["argv"])
            self.assertIn(catalog.SAVED_STUDIO_VIEW_CODE[-1], selected["saved-studio-view-types"]["argv"])
            self.assertNotIn("completion-all", selected)

    def test_exact_closed_scope_keeps_related_controller_and_generic_fallback(self):
        selected = self.select(catalog.SAVED_STUDIO_VIEW_SCOPE)
        for module in ("saved_studio_view", "focused", "saved_customization_transport"):
            self.assertIn(f"test_control_plane_{module}.", selected["control-plane"]["argv"])
        self.assertNotIn("focused-tests", selected)
        self.assertEqual(set(selected), {"saved-studio-view-unit", "saved-studio-view-types", "documentation", "agent-support", "control-plane", "architecture"})
        plan = catalog.plan(self.root, list(catalog.SAVED_STUDIO_VIEW_SCOPE), ["architecture"], "b" * 64)
        for name, identities in plan["coverage"].items():
            self.assertTrue(identities, name)
            self.assertLessEqual(set(identities), set(selected), name)
        self.assertIn("saved-studio-view-types", plan["coverage"][catalog.SAVED_STUDIO_VIEW_CODE[-1]])
        for paths, required in [([*catalog.SAVED_STUDIO_VIEW_SCOPE, "modules/application/use-cases/asset-studio/unknown.ts"], ("architecture",)),
                                (catalog.SAVED_STUDIO_VIEW_SCOPE, ("focused-tests",)),
                                (catalog.SAVED_STUDIO_VIEW_SCOPE, ("control-plane",))]:
            selected = self.select(paths, required)
            if required != ("control-plane",):
                self.assertIn("focused-tests", selected)
            self.assertNotIn("-k", selected["control-plane"]["argv"])

    def test_host_bytes_outside_the_exact_point_read_cannot_borrow_the_closed_slice(self):
        name = catalog.SAVED_STUDIO_VIEW_CODE[-1]
        source = (self.root / name).read_text(encoding="utf-8")
        with tempfile.TemporaryDirectory(prefix="ss-") as temporary:
            root = Path(temporary); target = root / name; target.parent.mkdir(parents=True)
            target.write_text(source, encoding="utf-8")
            self.assertTrue(catalog._saved_studio_host_read_only(root))
            for changed in (source.replace(catalog.SAVED_STUDIO_HOST_READ_BLOCK, "            read: async () => undefined,\n", 1),
                            source + "\n// unrelated host edit\n"):
                target.write_text(changed, encoding="utf-8")
                self.assertFalse(catalog._saved_studio_host_read_only(root))
        with mock.patch.object(catalog, "_saved_studio_host_read_only", return_value=False):
            selected = self.select(catalog.SAVED_STUDIO_VIEW_SCOPE)
        self.assertIn("focused-tests", selected)
        self.assertNotIn("-k", selected["control-plane"]["argv"])

    def test_a_separately_requested_check_is_never_discarded_by_the_closed_slice(self):
        requested = "headless-model-record-presentation-unit"
        selected = self.select(catalog.SAVED_STUDIO_VIEW_SCOPE, ("architecture", requested))
        self.assertIn(requested, selected)
        self.assertNotIn("-k", selected["control-plane"]["argv"])

    def test_adopted_source_can_explicitly_require_the_complete_six_check_feature_program(self):
        required = ("saved-studio-view-unit", "saved-studio-view-types", "saved-studio-view-routing", "architecture", "documentation", "agent-support")
        selected = self.select([], required)
        self.assertEqual(set(selected), set(required))
        self.assertEqual(selected["saved-studio-view-routing"]["argv"], [sys.executable, "-B", "-m", "unittest",
            catalog.SAVED_STUDIO_VIEW_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_focused.py",
            "dev-tools/helpers/tests/test_control_plane_saved_customization_transport.py"])
        self.assertEqual(selected["saved-studio-view-routing"]["timeout"], 120)
        self.assertEqual(catalog.PUBLISHED_FORM_CHECKS["saved-studio-view-routing"]["automatic_sources"], ())
        self.assertEqual(catalog.PUBLISHED_FORM_CHECKS["saved-studio-view-routing"]["automatic_coverage_sources"], ())

    def test_missing_original_support_cannot_borrow_narrow_admission(self):
        original = catalog._automatic_files_available
        for absent in catalog.SAVED_STUDIO_VIEW_REQUIRED:
            def available(root, profile):
                return absent not in profile.get("automatic_required_files", ()) and original(root, profile)
            with mock.patch.object(catalog, "_automatic_files_available", side_effect=available):
                selected = self.select(catalog.SAVED_STUDIO_VIEW_SCOPE)
            self.assertNotIn("saved-studio-view-unit", selected)
            self.assertNotIn("-k", selected["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
