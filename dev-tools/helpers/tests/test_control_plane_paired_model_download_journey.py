"""A source definition is not actual Model/provider/UI/native qualification."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "architecture", "agent-support"]


def selected(paths=None, required=GATES):
    return {row["id"]: row for row in catalog.plan(ROOT,
        list(catalog.PAIRED_MODEL_DOWNLOAD_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class PairedModelDownloadJourneyTests(unittest.TestCase):
    def test_automatic_entry_fits_the_original_bounded_presence_reader(self):
        entry = catalog.PUBLISHED_FORM_CHECKS["paired-model-download-journey-unit"]
        self.assertLessEqual(len(entry["automatic_required_files"]), 16)
        self.assertTrue(catalog._automatic_files_available(ROOT, entry))

    def test_complete_cohort_retains_whole_original_programs_strict_types_and_no_actual_or_scoring(self):
        rows = selected()
        self.assertEqual(set(rows), catalog.PAIRED_MODEL_DOWNLOAD_CHECKS)
        self.assertIn(catalog.PAIRED_MODEL_DOWNLOAD_SCOPE[1], rows["paired-model-download-journey-unit"]["argv"])
        for name in catalog.PAIRED_MODEL_DOWNLOAD_TESTS:
            self.assertIn(name, rows["paired-model-download-original-compatibility"]["argv"])
        types = rows["paired-model-download-journey-types"]["argv"]
        self.assertIn("--strict", types)
        for name in catalog.PAIRED_MODEL_DOWNLOAD_SCOPE[:2]:
            self.assertIn(name, types)
        self.assertIn("test_control_plane_paired_model_download_journey.", rows["control-plane"]["argv"])
        for row in rows.values():
            self.assertFalse(any(value in row["argv"] for value in ("--run-managed", "--run-desktop", "--test-name-pattern", "test:all", "test:ai")))

    def test_unique_triggers_and_explicit_catalog_intent_keep_the_complete_cohort(self):
        baseline = set(selected())
        for name in catalog.PAIRED_MODEL_DOWNLOAD_SCOPE[:2] + catalog.PAIRED_MODEL_DOWNLOAD_SCOPE[3:4]:
            self.assertEqual(set(selected([name])), baseline)
        self.assertNotEqual(set(selected([catalog.PAIRED_MODEL_DOWNLOAD_SCOPE[2]])), baseline)
        self.assertEqual(set(selected([catalog.PAIRED_MODEL_DOWNLOAD_SCOPE[2]], GATES + ["paired-model-download-journey-unit"])), baseline)

    def test_missing_foreign_duplicate_or_broader_intent_remains_conservative(self):
        scope = list(catalog.PAIRED_MODEL_DOWNLOAD_SCOPE)
        for paths, required in ((scope + [scope[0]], GATES), (scope + ["apps/server/src/server.ts"], GATES),
                                (scope, GATES + ["focused-tests"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, required)["control-plane"]["argv"])
        with patch.object(catalog, "_DeferredSupport", return_value=False):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected()["control-plane"]["argv"])

    def test_explicit_full_controller_or_actual_intent_is_not_discarded(self):
        whole = selected(required=GATES + ["control-plane"])
        self.assertEqual(set(whole), catalog.PAIRED_MODEL_DOWNLOAD_CHECKS)
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", whole["control-plane"]["argv"])
        actual = selected(required=GATES + ["managed-image-host-actual"])
        self.assertIn("managed-image-host-actual", actual)
        self.assertNotEqual(set(actual), catalog.PAIRED_MODEL_DOWNLOAD_CHECKS)

    def test_missing_last_full_cohort_support_cannot_borrow_the_short_automatic_entry(self):
        original = catalog._automatic_files_available
        last = catalog.PAIRED_MODEL_DOWNLOAD_REQUIRED[-1]
        def available(root, check):
            return last not in check.get("automatic_required_files", ()) and original(root, check)
        with patch.object(catalog, "_automatic_files_available", side_effect=available):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected()["control-plane"]["argv"])
