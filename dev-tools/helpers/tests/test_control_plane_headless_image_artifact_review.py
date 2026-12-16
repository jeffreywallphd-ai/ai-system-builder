"""Saved-image source checks cannot qualify either actual image host."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["headless-image-tool-actions-unit", "headless-image-tool-actions-types",
    "documentation", "architecture", "agent-support"]


def selected(paths=None, required=GATES):
    return {row["id"]: row for row in catalog.plan(ROOT,
        list(catalog.HEADLESS_IMAGE_ARTIFACT_REVIEW_SCOPE if paths is None else paths),
        required, "a" * 64)["selected"]}


class HeadlessImageArtifactReviewTests(unittest.TestCase):
    def test_whole_original_programs_real_ui_and_strict_host_consumers_are_selected(self):
        rows = selected()
        self.assertEqual(set(rows), catalog.HEADLESS_IMAGE_ARTIFACT_REVIEW_CHECKS)
        for name in catalog.HEADLESS_IMAGE_ARTIFACT_REVIEW_TESTS:
            self.assertIn(name, rows["headless-image-artifact-review-unit"]["argv"])
        for name in catalog.HEADLESS_IMAGE_ARTIFACT_REVIEW_UI:
            self.assertIn(name, rows["headless-image-artifact-review-ui"]["argv"])
        preview = "modules/ui/shared/artifact-preview/tests/ArtifactPreviewPanel.unit.test.tsx"
        self.assertIn(preview, rows["headless-image-artifact-review-unit"]["argv"])
        self.assertNotIn(preview, rows["headless-image-artifact-review-ui"]["argv"],
            "This whole SSR program uses the repository Node test bridge, not Vitest.")
        for name in catalog.HEADLESS_IMAGE_ARTIFACT_REVIEW_SCOPE[:6]:
            self.assertIn(name, rows["headless-image-artifact-review-types"]["argv"])
        self.assertIn("--strict", rows["headless-image-artifact-review-types"]["argv"])
        self.assertIn("test_control_plane_headless_image_artifact_review.", rows["control-plane"]["argv"])
        self.assertFalse(any("--run-managed" in row["argv"] or "--run-desktop" in row["argv"] or "test:all" in row["argv"] or "--test-name-pattern" in row["argv"] for row in rows.values()))

    def test_unique_source_trigger_narrows_but_guides_alone_do_not(self):
        self.assertEqual(set(selected([catalog.HEADLESS_IMAGE_ARTIFACT_REVIEW_SCOPE[0]])), catalog.HEADLESS_IMAGE_ARTIFACT_REVIEW_CHECKS)
        self.assertNotEqual(set(selected(["dev-tools/README.md"])), catalog.HEADLESS_IMAGE_ARTIFACT_REVIEW_CHECKS)
        entry = catalog.PUBLISHED_FORM_CHECKS["headless-image-artifact-review-unit"]
        self.assertLessEqual(len(entry["automatic_required_files"]), 16)
        self.assertTrue(catalog._automatic_files_available(ROOT, entry))

    def test_existing_host_only_intent_retains_its_complete_original_profile(self):
        desktop = catalog.DESKTOP_HEADLESS_IMAGE_SCOPE[4]
        self.assertEqual(set(selected([desktop])), catalog.DESKTOP_HEADLESS_IMAGE_CHECKS)
        self.assertEqual(set(selected([desktop], GATES + ["headless-image-artifact-review-unit"])), catalog.HEADLESS_IMAGE_ARTIFACT_REVIEW_CHECKS)

    def test_duplicate_foreign_missing_and_explicit_broader_intent_keep_conservative_checks(self):
        scope = list(catalog.HEADLESS_IMAGE_ARTIFACT_REVIEW_SCOPE)
        for paths, gates in ((scope + [scope[0]], GATES), (scope + ["apps/server/src/server.ts"], GATES),
                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, gates)["control-plane"]["argv"])
        with patch.object(catalog, "_DeferredSupport", return_value=False):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected()["control-plane"]["argv"])

    def test_explicit_actual_requests_remain_explicit_and_are_not_silently_removed(self):
        rows = selected(required=GATES + ["desktop-headless-image-actual", "managed-image-host-actual"])
        self.assertIn("desktop-headless-image-actual", set(rows))
        self.assertIn("managed-image-host-actual", set(rows))


if __name__ == "__main__":
    unittest.main()
