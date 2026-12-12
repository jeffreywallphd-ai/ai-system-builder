"""Finite collector verification cannot stand in for shared or final coverage."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "dev-tools/helpers"))
from control_plane import catalog
from control_plane.contracts import ControlError


class CollectorSupportRoutingTests(unittest.TestCase):
    required = ("controller-environment-unit", "scoped-roadmaps-view", "documentation", "agent-support", "architecture")

    def selected(self, paths, required=None):
        return {row["id"]: row for row in catalog.plan(ROOT, list(paths),
            list(self.required if required is None else required), "a" * 64)["selected"]}

    def assert_full(self, paths, required=None):
        original = next(row for row in catalog.definitions(ROOT) if row["id"] == "control-plane")
        rows = self.selected(paths, required)
        self.assertEqual(rows["control-plane"]["argv"], original["argv"])
        self.assertEqual(rows["control-plane"]["timeout"], original["timeout"])
        return rows

    def test_complete_explicit_feature_scope_runs_fixed_profile_and_all_requested_consumers(self):
        rows = self.selected(catalog.COLLECTOR_SUPPORT_SCOPE)
        self.assertEqual(rows["collector-support-unit"]["argv"], [sys.executable, "-B",
            "dev-tools/helpers/run_control_plane_tests.py", "--profile", "collector-support"])
        self.assertEqual(rows["collector-support-unit"]["timeout"], 600)
        for check in self.required:
            self.assertIn(check, rows)
        for check in ("control-plane", "focused-tests", "review-site"):
            self.assertNotIn(check, rows)
        self.assertEqual(catalog.PUBLISHED_FORM_CHECKS["collector-support-unit"]["automatic_sources"], ())
        explicit = self.selected(catalog.COLLECTOR_SUPPORT_SCOPE, ("collector-support-unit", "documentation"))
        self.assertIn("collector-support-unit", explicit)
        self.assertNotIn("control-plane", explicit)

    def test_each_partial_shared_unknown_mixed_and_duplicate_scope_keeps_original_full_command(self):
        scope = list(catalog.COLLECTOR_SUPPORT_SCOPE)
        for omitted in scope:
            with self.subTest(omitted=omitted):
                self.assert_full([p for p in scope if p != omitted])
        for paths in ([scope[3]], [scope[0]], scope + [scope[0]], scope + ["modules/unknown.ts"],
                      scope + ["dev-tools/helpers/control_plane/work.py"]):
            with self.subTest(paths=paths):
                self.assert_full(paths)

    def test_no_opt_in_or_explicit_generic_full_never_borrows_feature_coverage(self):
        scope = catalog.COLLECTOR_SUPPORT_SCOPE
        for required in (("documentation",), ("controller-environment-unit",),
                         ("scoped-roadmaps-view",), (*self.required, "control-plane"),
                         (*self.required, "focused-tests")):
            with self.subTest(required=required):
                rows = self.assert_full(scope, required)
                self.assertNotIn("collector-support-unit", rows)
        self.assertIn("review-site", self.selected(scope, (*self.required, "review-site")))

    def test_every_required_support_file_is_fresh_and_mandatory(self):
        original = catalog._automatic_files_available
        for missing in catalog.COLLECTOR_SUPPORT_REQUIRED:
            with self.subTest(missing=missing), patch.object(catalog, "_automatic_files_available",
                    side_effect=lambda root, check, missing=missing:
                        False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                self.assert_full(catalog.COLLECTOR_SUPPORT_SCOPE)
        with patch.object(catalog, "_collector_catalog_only", return_value=False):
            self.assert_full(catalog.COLLECTOR_SUPPORT_SCOPE)

    def test_catalog_guard_rejects_other_legacy_changes_duplicate_or_missing_regions(self):
        self.assertTrue(catalog._collector_catalog_only(ROOT))
        original = (ROOT / "dev-tools/helpers/control_plane/catalog.py").read_text(encoding="utf-8")
        variants = (original.replace('"Trusted command identities', '"Changed command identities', 1),
                    original + "# BEGIN COLLECTOR SUPPORT CHECK\n",
                    original.replace("# END COLLECTOR SUPPORT CHECK\n", "", 1))
        with tempfile.TemporaryDirectory(prefix="collector-routing-") as directory:
            root = Path(directory)
            target = root / "dev-tools/helpers/control_plane/catalog.py"
            target.parent.mkdir(parents=True)
            for text in variants:
                self.assertNotEqual(text, original)
                target.write_text(text, encoding="utf-8", newline="\n")
                self.assertFalse(catalog._collector_catalog_only(root))
            target.unlink()
            target.mkdir()
            self.assertFalse(catalog._collector_catalog_only(root))

    def test_nonregular_and_noncanonical_sources_do_not_receive_feature_credit(self):
        with tempfile.TemporaryDirectory(prefix="collector-routing-") as directory:
            root = Path(directory)
            for name in catalog.COLLECTOR_SUPPORT_REQUIRED:
                target = root / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text("fixture", encoding="utf-8")
            support = catalog._DeferredSupport(root, catalog.COLLECTOR_SUPPORT_REQUIRED)
            self.assertTrue(support)
            target = root / catalog.COLLECTOR_SUPPORT_SCOPE[0]
            target.unlink()
            target.mkdir()
            self.assertFalse(support)
            target.rmdir()
            self.assertFalse(support)
        for unsafe in ("../catalog.py", "dev-tools/helpers/../catalog.py"):
            try:
                self.assert_full([*catalog.COLLECTOR_SUPPORT_SCOPE, unsafe])
            except ControlError as error:
                self.assertIn(error.code, ("verification.unclassified-impact", "input.path"))


if __name__ == "__main__":
    unittest.main()
