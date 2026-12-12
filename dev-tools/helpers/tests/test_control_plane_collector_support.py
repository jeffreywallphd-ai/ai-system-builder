"""Finite collector verification cannot stand in for shared or final coverage."""
from pathlib import Path
import copy
import json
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
                    original.replace("# END COLLECTOR SUPPORT CHECK\n", "", 1),
                    original + "# BEGIN COLLECTOR SUPPORT PROFILE METADATA\n",
                    original.replace("# END COLLECTOR SUPPORT PROFILE METADATA\n", "", 1))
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

    metadata_required = ("collector-support-unit", "host-setup-policy", "documentation", "agent-support", "architecture")

    def test_exact_metadata_alias_reuses_original_runner_and_whole_host_setup_consumers(self):
        rows = self.selected(catalog.COLLECTOR_METADATA_SCOPE, self.metadata_required)
        self.assertEqual(rows["collector-support-unit"]["argv"], [sys.executable, "-B",
            "dev-tools/helpers/run_control_plane_tests.py", "--profile", "collector-support"])
        self.assertEqual(rows["collector-support-unit"]["timeout"], 600)
        self.assertEqual(rows["host-setup-policy"]["argv"], [sys.executable, "-B",
            "dev-tools/helpers/run_focused_checks.py", "--profile", "host-setup-policy"])
        self.assertTrue(catalog._collector_metadata_only(ROOT))
        self.assertTrue(catalog._collector_catalog_only(ROOT))
        for name in ("control-plane", "focused-tests", "review-site"):
            self.assertNotIn(name, rows)
        original = self.selected(catalog.COLLECTOR_SUPPORT_SCOPE)
        self.assertNotIn("control-plane", original)
        self.assertEqual(original["collector-support-unit"]["argv"], rows["collector-support-unit"]["argv"])

    def test_metadata_partial_config_readme_unknown_duplicate_and_explicit_full_keep_original_coverage(self):
        scope = list(catalog.COLLECTOR_METADATA_SCOPE)
        variants = [[path] for path in scope]
        variants += [[path for path in scope if path != omitted] for omitted in scope]
        variants += [scope + [scope[0]], scope + ["modules/unknown.ts"],
                     scope + ["dev-tools/helpers/control_plane/work.py"]]
        for paths in variants:
            with self.subTest(paths=paths):
                self.assert_full(paths, self.metadata_required)
        for checks in (("collector-support-unit", "documentation"), ("host-setup-policy", "documentation"),
                       (*self.metadata_required, "control-plane"), (*self.metadata_required, "focused-tests")):
            with self.subTest(checks=checks):
                rows = self.assert_full(scope, checks)
                if "focused-tests" in checks:
                    self.assertIn("focused-tests", rows)

    def test_metadata_alias_rechecks_all_supports_and_the_original_catalog_proof(self):
        original = catalog._automatic_files_available
        for missing in catalog.COLLECTOR_METADATA_REQUIRED:
            with self.subTest(missing=missing), patch.object(catalog, "_automatic_files_available",
                    side_effect=lambda root, check, missing=missing:
                        False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                self.assert_full(catalog.COLLECTOR_METADATA_SCOPE, self.metadata_required)
        for guard in ("_collector_catalog_only", "_collector_metadata_only"):
            with self.subTest(guard=guard), patch.object(catalog, guard, return_value=False):
                self.assert_full(catalog.COLLECTOR_METADATA_SCOPE, self.metadata_required)

    def test_changed_deleted_or_reordered_profile_records_cannot_borrow_metadata_admission(self):
        config = ROOT / "dev-tools/config/contributor-check-profiles.json"
        current = json.loads(config.read_text())
        other = next(key for key, value in current["profiles"].items()
                     if key != "host-setup-policy" and len(value["test_paths"]) > 1)
        variants = []
        deleted = copy.deepcopy(current)
        del deleted["profiles"][other]
        variants.append(deleted)
        reordered = copy.deepcopy(current)
        reordered["profiles"][other]["test_paths"].reverse()
        variants.append(reordered)
        changed = copy.deepcopy(current)
        changed["profiles"][other]["source_paths"].append("modules/unknown.ts")
        variants.append(changed)
        for key in ("test_paths", "source_paths"):
            reordered = copy.deepcopy(current)
            reordered["profiles"]["host-setup-policy"][key].reverse()
            variants.append(reordered)
        dropped = copy.deepcopy(current)
        dropped["profiles"]["host-setup-policy"]["test_paths"].pop(0)
        variants.append(dropped)
        read = catalog.read_json
        for index, value in enumerate(variants):
            with self.subTest(index=index), patch.object(catalog, "read_json", side_effect=lambda path, *args,
                    value=value, **kwargs: copy.deepcopy(value) if Path(path) == config else read(path, *args, **kwargs)):
                self.assertFalse(catalog._collector_metadata_only(ROOT))
                self.assert_full(catalog.COLLECTOR_METADATA_SCOPE, self.metadata_required)

    def test_invalid_or_missing_profile_shapes_refuse_without_qualifying(self):
        config = ROOT / "dev-tools/config/contributor-check-profiles.json"
        current = json.loads(config.read_text())
        missing = copy.deepcopy(current)
        del missing["profiles"]["host-setup-policy"]
        unknown = copy.deepcopy(current)
        unknown["schema_version"] = "unknown"
        extra = copy.deepcopy(current)
        extra["unknown"] = True
        read = catalog.read_json
        for index, value in enumerate((missing, unknown, extra)):
            with self.subTest(index=index), patch.object(catalog, "read_json", side_effect=lambda path, *args,
                    value=value, **kwargs: copy.deepcopy(value) if Path(path) == config else read(path, *args, **kwargs)):
                self.assertFalse(catalog._collector_metadata_only(ROOT))
                with self.assertRaises(ControlError):
                    self.selected(catalog.COLLECTOR_METADATA_SCOPE, self.metadata_required)


if __name__ == "__main__":
    unittest.main()
