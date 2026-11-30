"""Actual host journeys are explicit; Source preparation is inert and bounded."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

HELPERS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HELPERS))
from control_plane import catalog

ROOT = HELPERS.parents[1]


class PublicTextHostRoutingTests(unittest.TestCase):
    def plan(self, paths, required=("control-plane",)):
        return {row["id"]: row for row in catalog.plan(ROOT, list(paths), list(required), "a" * 64)["selected"]}

    def test_complete_scope_selects_only_inert_preparation_and_original_regressions(self):
        rows = self.plan(catalog.PUBLIC_TEXT_HOST_SCOPE, ("architecture",))
        self.assertEqual(rows["headless-public-text-host-fixture-unit"]["argv"][-2:], [catalog.PUBLIC_TEXT_HOST_TEST, catalog.PUBLIC_TEXT_SAVED_LINEAGE_TEST])
        self.assertIn("headless-public-text-host-fixture-types", rows)
        self.assertIn("headless-managed-conversation-unit", rows)
        self.assertIn("test_control_plane_public_text_hosts.", rows["control-plane"]["argv"])
        self.assertNotIn("focused-tests", rows)
        for name in ("headless-public-text-desktop", "headless-public-text-managed", "headless-public-text-desktop-corrected",
                "headless-public-text-managed-corrected", "headless-public-text-desktop-lineage", "completion-all", "completion-standardande2e"):
            self.assertNotIn(name, rows)
        self.assertEqual(len(catalog.PUBLIC_TEXT_HOST_REQUIRED), 22)
        self.assertFalse(catalog._automatic_files_available(ROOT, {"automatic_required_files": catalog.PUBLIC_TEXT_HOST_REQUIRED}))

    def test_actual_checks_require_explicit_selection_and_fixed_separate_configs(self):
        cases = [("headless-public-text-" + mode, config)
            for mode, config in zip(("desktop", "managed"), catalog.PUBLIC_TEXT_HOST_CONFIGS)]
        cases += [("headless-public-text-" + mode + "-corrected", config)
            for mode, config in zip(("desktop", "managed"), catalog.PUBLIC_TEXT_CORRECTION_CONFIGS)]
        cases += [("headless-public-text-desktop-lineage", catalog.PUBLIC_TEXT_LINEAGE_CONFIG)]
        for identity, config in cases:
            rows = self.plan([], (identity,))
            self.assertEqual(rows[identity]["argv"], ["node", "node_modules/vitest/vitest.mjs", "run", "--config", config])
            self.assertEqual([name for name in rows if name.startswith("headless-public-text-")], [identity])
            self.assertNotIn("automatic_sources", catalog.PUBLISHED_FORM_CHECKS[identity])
            self.assertNotIn("ASB_RUN_PUBLIC_TEXT_HOSTS", (ROOT / config).read_text())

    def test_exact_owner_startup_fix_keeps_inert_checks_and_explicit_root_regression(self):
        rows = self.plan(catalog.PUBLIC_TEXT_HOST_STARTUP_SCOPE,
            ("architecture", "headless-managed-conversation-root-runtime"))
        for name in ("headless-public-text-host-fixture-unit", "headless-public-text-host-fixture-types",
                "headless-managed-conversation-root-runtime"):
            self.assertIn(name, rows)
        self.assertIn("test_control_plane_public_text_hosts.", rows["control-plane"]["argv"])
        self.assertNotIn("focused-tests", rows)
        self.assertNotIn("headless-public-text-desktop", rows)
        self.assertNotIn("headless-public-text-managed", rows)
        for paths, required in [(list(catalog.PUBLIC_TEXT_HOST_STARTUP_SCOPE) + ["modules/unrelated.ts"], ("control-plane",)),
                (catalog.PUBLIC_TEXT_HOST_STARTUP_SCOPE, ("control-plane", "focused-tests"))]:
            other = self.plan(paths, required)
            self.assertIn("focused-tests", other)
            self.assertNotIn("test_control_plane_public_text_hosts.", other["control-plane"]["argv"])

    def test_partial_unknown_mixed_and_explicit_generic_keep_normal_controller_coverage(self):
        for paths, required in [([catalog.PUBLIC_TEXT_HOST_PROFILE], ("control-plane",)),
                (list(catalog.PUBLIC_TEXT_HOST_SCOPE) + ["modules/unrelated.ts"], ("control-plane",)),
                (catalog.PUBLIC_TEXT_HOST_SCOPE, ("control-plane", "focused-tests"))]:
            with self.subTest(paths=paths, required=required):
                rows = self.plan(paths, required)
                self.assertNotIn("test_control_plane_public_text_hosts.", rows["control-plane"]["argv"])
                if len(paths) > 1:
                    self.assertIn("focused-tests", rows)
                self.assertNotIn("headless-public-text-desktop", rows)
                self.assertNotIn("headless-public-text-managed", rows)

    def test_missing_support_and_empty_scope_never_start_actual_work(self):
        with patch.object(catalog, "_automatic_files_available", return_value=False):
            rows = self.plan(catalog.PUBLIC_TEXT_HOST_SCOPE)
        self.assertNotIn("headless-public-text-host-fixture-unit", rows)
        self.assertNotIn("test_control_plane_public_text_hosts.", rows["control-plane"]["argv"])
        self.assertIn("focused-tests", rows)
        self.assertNotIn("headless-public-text-host-fixture-unit", self.plan([]))

    def test_complete_correction_scope_is_inert_and_final_support_batch_is_mandatory(self):
        rows = self.plan(catalog.PUBLIC_TEXT_CORRECTION_SCOPE, ("architecture",))
        self.assertIn("headless-public-text-host-fixture-unit", rows)
        self.assertIn("headless-public-text-host-fixture-types", rows)
        self.assertIn("test_control_plane_public_text_hosts.", rows["control-plane"]["argv"])
        self.assertNotIn("focused-tests", rows)
        self.assertNotIn("headless-public-text-desktop-corrected", rows)
        self.assertNotIn("headless-public-text-managed-corrected", rows)
        original = catalog._automatic_files_available
        seen = []
        last = catalog.PUBLIC_TEXT_HOST_REQUIRED[-1]
        def available(root, check):
            files = tuple(check.get("automatic_required_files", ()))
            seen.append(files)
            return False if last in files else original(root, check)
        with patch.object(catalog, "_automatic_files_available", side_effect=available):
            denied = self.plan(catalog.PUBLIC_TEXT_CORRECTION_SCOPE, ("architecture",))
        self.assertIn(catalog.PUBLIC_TEXT_HOST_REQUIRED[:16], seen)
        self.assertIn(catalog.PUBLIC_TEXT_HOST_REQUIRED[16:], seen)
        self.assertNotIn("headless-public-text-host-fixture-unit", denied)
        self.assertNotIn("test_control_plane_public_text_hosts.", denied["control-plane"]["argv"])
        self.assertIn("focused-tests", denied)

    def test_saved_lineage_source_scope_selects_original_producer_regression_without_actual_effects(self):
        rows = self.plan(catalog.PUBLIC_TEXT_SAVED_LINEAGE_SCOPE, ("architecture",))
        self.assertIn(catalog.PUBLIC_TEXT_SAVED_LINEAGE_TEST, rows["headless-public-text-host-fixture-unit"]["argv"])
        self.assertIn(catalog.PUBLIC_TEXT_SAVED_LINEAGE_TEST, rows["headless-public-text-host-fixture-types"]["argv"])
        self.assertIn("test_control_plane_public_text_hosts.", rows["control-plane"]["argv"])
        self.assertNotIn("focused-tests", rows)
        for name in ("headless-public-text-desktop", "headless-public-text-managed",
                "headless-public-text-desktop-corrected", "headless-public-text-managed-corrected"):
            self.assertNotIn(name, rows)

    def test_lineage_ticket_scope_is_inert_complete_and_cannot_broaden_narrowing(self):
        scope = catalog.PUBLIC_TEXT_LINEAGE_CORRECTION_SCOPE
        rows = self.plan(scope, ("architecture",))
        for name in ("headless-public-text-host-fixture-unit", "headless-public-text-host-fixture-types"):
            self.assertIn(name, rows)
        self.assertNotIn("headless-public-text-desktop-lineage", rows)
        self.assertNotIn("focused-tests", rows)
        self.assertIn("test_control_plane_public_text_hosts.", rows["control-plane"]["argv"])
        original = catalog._automatic_files_available
        final = catalog.PUBLIC_TEXT_HOST_REQUIRED[-1]
        seen = []
        def available(root, check):
            files = tuple(check.get("automatic_required_files", ()))
            seen.append(files)
            return False if final in files else original(root, check)
        with patch.object(catalog, "_automatic_files_available", side_effect=available):
            denied = self.plan(scope, ("architecture",))
        self.assertIn(catalog.PUBLIC_TEXT_HOST_REQUIRED[:16], seen)
        self.assertIn(catalog.PUBLIC_TEXT_HOST_REQUIRED[16:], seen)
        self.assertNotIn("headless-public-text-host-fixture-unit", denied)
        self.assertNotIn("test_control_plane_public_text_hosts.", denied["control-plane"]["argv"])
        for paths, required in [(list(scope) + ["modules/unrelated.ts"], ("control-plane",)),
                               (scope, ("control-plane", "focused-tests"))]:
            other = self.plan(paths, required)
            self.assertNotIn("test_control_plane_public_text_hosts.", other["control-plane"]["argv"])


if __name__ == "__main__": unittest.main()
