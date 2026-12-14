"""Original task/file review profiles with conservative unknown-scope fallback."""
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


class ImageTaskOutputReviewRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    profiles = {"headless-image-task-output-review-unit", "headless-image-task-output-review-types", "headless-image-task-output-review-controller"}
    required = ("architecture", "headless-image-generation-owner-unit", "headless-image-generation-owner-types",
                "headless-image-task-controls-unit", "headless-image-task-controls-types", "headless-image-execution-unit",
                "headless-image-execution-types", "headless-image-execution-legacy-unit", "headless-image-approval-controller")

    def select(self, paths, root=None, required=None):
        return {row["id"]: row for row in catalog.plan(root or self.root, list(paths), list(self.required if required is None else required), "a" * 64)["selected"]}

    def test_complete_review_cohort_keeps_whole_original_consumers_and_gates(self):
        rows = self.select(catalog.IMAGE_TASK_OUTPUT_REVIEW_SCOPE)
        self.assertLessEqual(self.profiles | set(self.required) | {"documentation", "agent-support"}, set(rows))
        self.assertNotIn("control-plane", rows); self.assertNotIn("focused-tests", rows)
        for name in catalog.IMAGE_TASK_OUTPUT_REVIEW_TESTS: self.assertIn(name, rows["headless-image-task-output-review-unit"]["argv"])
        strict = rows["headless-image-task-output-review-types"]["argv"]; self.assertIn("--strict", strict)
        for name in catalog.IMAGE_TASK_OUTPUT_REVIEW_REQUIRED + catalog.GENERATED_IMAGE_INSPECTION_REQUIRED[:3]: self.assertIn(name, strict)
        self.assertFalse(any("test:all" in arg or "completion-" in arg for row in rows.values() for arg in row["argv"]))

    def test_each_original_new_owner_edit_selects_the_complete_review_profile(self):
        for path in tuple(catalog.IMAGE_TASK_OUTPUT_REVIEW_REQUIRED[i] for i in (0, 1, 2, 4)):
            self.assertLessEqual(self.profiles, set(self.select([path], required=("architecture",))))

    def test_unknown_duplicate_or_explicit_generic_scope_preserves_broad_coverage(self):
        for paths, required in (([*catalog.IMAGE_TASK_OUTPUT_REVIEW_SCOPE, "modules/hosts/shared/composition/unknown.ts"], self.required),
                                ([*catalog.IMAGE_TASK_OUTPUT_REVIEW_SCOPE, catalog.IMAGE_TASK_OUTPUT_REVIEW_SCOPE[0]], self.required),
                                (catalog.IMAGE_TASK_OUTPUT_REVIEW_SCOPE, (*self.required, "focused-tests")),
                                (catalog.IMAGE_TASK_OUTPUT_REVIEW_SCOPE, (*self.required, "control-plane"))):
            rows = self.select(paths, required=required); self.assertIn("control-plane", rows)
            for name in required: self.assertIn(name, rows)

    def test_missing_or_nonregular_support_cannot_narrow_checks(self):
        groups = (catalog.IMAGE_TASK_OUTPUT_REVIEW_SUPPORT, catalog.IMAGE_GENERATION_OWNER_SUPPORT + (catalog.IMAGE_GENERATION_OWNER_CONTROLLER,),
                  catalog.IMAGE_TASK_CONTROL_SUPPORT, catalog.IMAGE_EXECUTION_SUPPORT, catalog.IMAGE_EXECUTION_LEGACY_TESTS)
        self.assertTrue(all(len(group) <= 16 for group in groups))
        support = set(name for group in groups for name in group)
        with tempfile.TemporaryDirectory(prefix="image-output-routing-") as directory:
            root = Path(directory)
            for name in support:
                p = root / name; p.parent.mkdir(parents=True, exist_ok=True); p.write_text("// inert\n", encoding="utf8")
            self.assertNotIn("control-plane", self.select(catalog.IMAGE_TASK_OUTPUT_REVIEW_SCOPE, root))
            for name in support:
                p = root / name; p.unlink()
                for nonregular in (False, True):
                    with self.subTest(path=name, nonregular=nonregular):
                        if nonregular: p.mkdir()
                        if nonregular and name in {catalog.IMAGE_TASK_OUTPUT_REVIEW_CONTROLLER, catalog.IMAGE_GENERATION_OWNER_CONTROLLER}:
                            with self.assertRaises(OSError): self.select(catalog.IMAGE_TASK_OUTPUT_REVIEW_SCOPE, root)
                        else: self.assertIn("control-plane", self.select(catalog.IMAGE_TASK_OUTPUT_REVIEW_SCOPE, root))
                        if nonregular: p.rmdir()
                p.write_text("// inert\n", encoding="utf8")

    def test_fixed_commands_run_actual_joined_cases_and_strict_affected_types(self):
        rows = self.select(catalog.IMAGE_TASK_OUTPUT_REVIEW_REQUIRED[:3], required=("architecture",))
        environment = dict(os.environ); environment.pop("NODE_TEST_CONTEXT", None); environment.pop("AISB_RUN_FIXED_NATIVE_QUALIFICATION", None)
        for name in ("headless-image-task-output-review-unit", "headless-image-task-output-review-types"):
            run = subprocess.run(rows[name]["argv"], cwd=self.root, env=environment, capture_output=True, text=True, timeout=120, **background_process_options())
            self.assertEqual(run.returncode, 0, run.stdout[-7000:] + run.stderr[-3000:])
            if name.endswith("-unit"):
                counts = dict((key, int(value)) for key, value in re.findall(r"^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$", run.stdout, re.MULTILINE))
                self.assertGreaterEqual(counts.get("tests", 0), 23); self.assertEqual(counts.get("tests"), counts.get("pass"))
                for key in ("fail", "cancelled", "skipped", "todo"): self.assertEqual(counts.get(key), 0)
                for phrase in ("Core original image review", "SQLite original image review", "stale byte reviews", "current original authority"):
                    self.assertIn(phrase, run.stdout)


if __name__ == "__main__": unittest.main()
