"""Bounded read-only image producer checks; unknown scope keeps broad checks."""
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


class GeneratedImageInspectionRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    profiles = {"headless-generated-image-inspection-unit", "headless-generated-image-inspection-types",
                "headless-generated-image-inspection-controller"}
    required = ("architecture", "headless-image-output-review-unit", "headless-image-output-review-types", "headless-image-approval-controller")

    def select(self, paths, root=None, required=None):
        return {row["id"]: row for row in catalog.plan(root or self.root, list(paths), list(self.required if required is None else required), "a" * 64)["selected"]}

    def test_complete_scope_selects_codec_filesystem_strict_legacy_and_repository_gates(self):
        rows = self.select(catalog.GENERATED_IMAGE_INSPECTION_SCOPE)
        self.assertEqual(set(rows), self.profiles | set(self.required) | {"documentation", "agent-support"})
        unit = rows["headless-generated-image-inspection-unit"]["argv"]
        for name in catalog.GENERATED_IMAGE_INSPECTION_REQUIRED[3:] + catalog.GENERATED_IMAGE_INSPECTION_LEGACY[1:]:
            self.assertIn(name, unit)
        self.assertIn("--test-timeout=15000", unit)
        strict = rows["headless-generated-image-inspection-types"]["argv"]
        self.assertIn("--strict", strict)
        for name in catalog.GENERATED_IMAGE_INSPECTION_REQUIRED + catalog.GENERATED_IMAGE_INSPECTION_LEGACY[:1]: self.assertIn(name, strict)
        self.assertFalse(any("test:all" in arg for row in rows.values() for arg in row["argv"]))

    def test_single_producer_edits_select_whole_component_and_ordinary_persistence(self):
        for path in catalog.GENERATED_IMAGE_INSPECTION_REQUIRED[:3]:
            rows = self.select([path], required=("architecture",))
            self.assertLessEqual(self.profiles, set(rows))
            self.assertNotIn("focused-tests", rows)

    def test_unknown_duplicate_explicit_generic_and_legacy_edits_do_not_borrow_closed_scope(self):
        for paths, required in (([*catalog.GENERATED_IMAGE_INSPECTION_SCOPE, "modules/adapters/storage/filesystem/unknown.ts"], self.required),
                                ([*catalog.GENERATED_IMAGE_INSPECTION_SCOPE, catalog.GENERATED_IMAGE_INSPECTION_SCOPE[0]], self.required),
                                (catalog.GENERATED_IMAGE_INSPECTION_SCOPE, (*self.required, "control-plane")),
                                (catalog.GENERATED_IMAGE_INSPECTION_SCOPE, (*self.required, "focused-tests")),
                                ([*catalog.GENERATED_IMAGE_INSPECTION_SCOPE, catalog.GENERATED_IMAGE_INSPECTION_LEGACY[0]], self.required)):
            rows = self.select(paths, required=required)
            self.assertIn("control-plane", rows)
            for name in required: self.assertIn(name, rows)
        self.assertNotIn("headless-generated-image-inspection-unit", self.select([catalog.GENERATED_IMAGE_INSPECTION_LEGACY[0]], required=("architecture",)))

    def test_missing_or_nonregular_support_disables_narrowing(self):
        support = set(catalog.GENERATED_IMAGE_INSPECTION_SUPPORT + catalog.IMAGE_OUTPUT_REVIEW_REQUIRED + (catalog.IMAGE_GENERATION_OWNER_CONTROLLER,))
        self.assertLessEqual(len(catalog.GENERATED_IMAGE_INSPECTION_SUPPORT), 16)
        with tempfile.TemporaryDirectory(prefix="image-file-routing-") as directory:
            root = Path(directory)
            for name in support:
                p = root / name; p.parent.mkdir(parents=True, exist_ok=True); p.write_text("// inert\n", encoding="utf8")
            self.assertNotIn("control-plane", self.select(catalog.GENERATED_IMAGE_INSPECTION_SCOPE, root))
            for name in support:
                p = root / name; p.unlink()
                for nonregular in (False, True):
                    with self.subTest(path=name, nonregular=nonregular):
                        if nonregular: p.mkdir()
                        if nonregular and name in {catalog.GENERATED_IMAGE_INSPECTION_CONTROLLER, catalog.IMAGE_GENERATION_OWNER_CONTROLLER}:
                            with self.assertRaises(OSError): self.select(catalog.GENERATED_IMAGE_INSPECTION_SCOPE, root)
                        else: self.assertIn("control-plane", self.select(catalog.GENERATED_IMAGE_INSPECTION_SCOPE, root))
                        if nonregular: p.rmdir()
                p.write_text("// inert\n", encoding="utf8")

    def test_actual_profile_commands_execute_all_cases_and_strict_types(self):
        rows = self.select(catalog.GENERATED_IMAGE_INSPECTION_REQUIRED[:3], required=("architecture",))
        environment = dict(os.environ); environment.pop("NODE_TEST_CONTEXT", None)
        environment.pop("AISB_RUN_FIXED_NATIVE_QUALIFICATION", None)
        for name in ("headless-generated-image-inspection-unit", "headless-generated-image-inspection-types"):
            run = subprocess.run(rows[name]["argv"], cwd=self.root, env=environment, capture_output=True, text=True,
                                 timeout=120, **background_process_options())
            self.assertEqual(run.returncode, 0, run.stdout[-7000:] + run.stderr[-3000:])
            if name.endswith("-unit"):
                counts = dict((key, int(value)) for key, value in re.findall(r"^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$", run.stdout, re.MULTILINE))
                self.assertGreaterEqual(counts.get("tests", 0), 23)
                self.assertEqual(counts.get("tests"), counts.get("pass"))
                for key in ("fail", "cancelled", "skipped", "todo"): self.assertEqual(counts.get(key), 0)
                self.assertIn("failed original close", run.stdout); self.assertIn("moves comfy output", run.stdout)


if __name__ == "__main__": unittest.main()
