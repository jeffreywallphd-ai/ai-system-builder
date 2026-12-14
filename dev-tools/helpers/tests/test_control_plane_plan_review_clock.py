"""Application clock guards use whole approval consumers and conservative fallback."""
from pathlib import Path
import os
import re
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from windows_subprocess import background_process_options


class PlanReviewClockRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    profiles = {"headless-plan-review-clock-unit", "headless-plan-review-clock-types", "headless-plan-review-clock-controller"}
    required = ("headless-image-plan-approval-unit", "headless-image-plan-approval-types", "architecture")
    legacy = {"headless-image-plan-approval-unit", "headless-image-plan-approval-types", "headless-image-plan-approval-legacy-unit",
              "headless-image-plan-approval-server-types", "headless-image-plan-approval-desktop-types"}

    def select(self, paths, root=None, required=None):
        return {row["id"]: row for row in catalog.plan(root or self.root, list(paths),
                list(self.required if required is None else required), "a" * 64)["selected"]}

    def test_complete_scope_retains_whole_app_import_original_approval_and_host_types(self):
        rows = self.select(catalog.PLAN_REVIEW_CLOCK_SCOPE)
        self.assertLessEqual(self.profiles | self.legacy | {"documentation", "agent-support", "architecture"}, set(rows))
        self.assertNotIn("control-plane", rows); self.assertNotIn("focused-tests", rows)
        for name in (catalog.PLAN_REVIEW_CLOCK_REQUIRED[1], *catalog.IMAGE_IMPORT_APPROVAL_REQUIRED[9:], *catalog.IMAGE_PLAN_APPROVAL_TESTS):
            self.assertIn(name, rows["headless-plan-review-clock-unit"]["argv"])
        strict = rows["headless-plan-review-clock-types"]["argv"]; self.assertIn("--strict", strict)
        for name in catalog.PLAN_REVIEW_CLOCK_REQUIRED + catalog.IMAGE_IMPORT_APPROVAL_REQUIRED + catalog.IMAGE_PLAN_APPROVAL_SUPPORT:
            self.assertIn(name, strict)
        self.assertFalse(any("test:all" in part or "completion-" in part for row in rows.values() for part in row["argv"]))

    def test_source_and_regression_edits_select_the_whole_feature_pair(self):
        for name in catalog.PLAN_REVIEW_CLOCK_REQUIRED: self.assertLessEqual(self.profiles, set(self.select([name])))

    def test_unknown_duplicate_and_explicit_generic_sources_preserve_fallback(self):
        scope = catalog.PLAN_REVIEW_CLOCK_SCOPE
        for paths, required in (([*scope, "modules/application/use-cases/system-builder/unknown.ts"], self.required),
                                ([*scope, scope[0]], self.required), (scope, (*self.required, "control-plane")),
                                (scope, (*self.required, "focused-tests"))):
            rows = self.select(paths, required=required); self.assertIn("control-plane", rows)
            for name in required: self.assertIn(name, rows)

    def test_each_missing_or_nonregular_support_file_denies_narrowing(self):
        groups = (catalog.PLAN_REVIEW_CLOCK_SUPPORT, catalog.IMAGE_IMPORT_APPROVAL_SUPPORT,
                  catalog.IMAGE_PLAN_APPROVAL_SUPPORT, catalog.IMAGE_PLAN_APPROVAL_LEGACY_SUPPORT)
        self.assertTrue(all(len(group) <= 16 for group in groups))
        support = set(name for group in groups for name in group)
        with tempfile.TemporaryDirectory(prefix="plan-review-clock-routing-") as directory:
            root = Path(directory)
            for name in support:
                p = root / name; p.parent.mkdir(parents=True, exist_ok=True); p.write_text("// inert\n", encoding="utf8")
            self.assertNotIn("control-plane", self.select(catalog.PLAN_REVIEW_CLOCK_SCOPE, root))
            for name in support:
                p = root / name; p.unlink()
                for nonregular in (False, True):
                    with self.subTest(path=name, nonregular=nonregular):
                        if nonregular: p.mkdir()
                        try:
                            if nonregular and name.startswith("dev-tools/helpers/tests/") and name.endswith(".py"):
                                with self.assertRaises(OSError): self.select(catalog.PLAN_REVIEW_CLOCK_SCOPE, root)
                            else: self.assertIn("control-plane", self.select(catalog.PLAN_REVIEW_CLOCK_SCOPE, root))
                        finally:
                            if nonregular: p.rmdir()
                p.write_text("// inert\n", encoding="utf8")

    def test_fixed_commands_execute_actual_app_and_core_sqlite_ui_consumers(self):
        rows = self.select(catalog.PLAN_REVIEW_CLOCK_SCOPE)
        environment = dict(os.environ); environment.pop("NODE_TEST_CONTEXT", None); environment.pop("AISB_RUN_FIXED_NATIVE_QUALIFICATION", None)
        for name in ("headless-plan-review-clock-unit", "headless-plan-review-clock-types"):
            run = subprocess.run(rows[name]["argv"], cwd=self.root, env=environment, capture_output=True,
                                 text=True, timeout=150, **background_process_options())
            failures = re.findall(r"(?ms)^not ok .*?(?=^# Subtest:|\Z)", run.stdout)
            self.assertEqual(run.returncode, 0, "\n".join(block[:4000] for block in failures[:8]) + run.stdout[-2000:] + run.stderr[-2000:])
            if name.endswith("-unit"):
                counts = {key: int(value) for key, value in re.findall(r"^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$", run.stdout, re.MULTILINE)}
                self.assertGreaterEqual(counts.get("tests", 0), 70); self.assertEqual(counts.get("tests"), counts.get("pass"))
                for key in ("fail", "cancelled", "skipped", "todo"): self.assertEqual(counts.get(key), 0)
                for phrase in ("application update clock", "application publication clock", "Core exact image import",
                               "SQLite final clock", "image import popup/whole-plan", "image approval chat/each-change"):
                    self.assertIn(phrase, run.stdout)


if __name__ == "__main__": unittest.main()
