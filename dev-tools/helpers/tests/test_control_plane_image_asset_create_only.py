"""Create-only image records keep original guard evidence and unknown-scope fallback."""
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


class ImageAssetCreateOnlyRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    profiles = {"headless-image-create-only-unit", "headless-image-create-only-types",
                "headless-image-create-only-controller"}
    required = ("headless-image-output-review-unit", "headless-image-output-review-types", "architecture")

    def select(self, paths, root=None, required=None):
        return {row["id"]: row for row in catalog.plan(root or self.root, list(paths),
                list(self.required if required is None else required), "a" * 64)["selected"]}

    def test_complete_cohort_executes_image_metadata_and_original_consumers(self):
        rows = self.select(catalog.IMAGE_CREATE_ONLY_SCOPE)
        self.assertLessEqual(self.profiles | set(self.required) | {"documentation", "agent-support"}, set(rows))
        self.assertNotIn("control-plane", rows); self.assertNotIn("focused-tests", rows)
        unit = rows["headless-image-create-only-unit"]["argv"]
        for name in (*catalog.IMAGE_CREATE_ONLY_REQUIRED[2:], catalog.IMAGE_CREATE_ONLY_LEGACY[0], catalog.IMAGE_CREATE_ONLY_LEGACY[2]):
            self.assertIn(name, unit)
        strict = rows["headless-image-create-only-types"]["argv"]; self.assertIn("--strict", strict)
        for name in catalog.IMAGE_CREATE_ONLY_REQUIRED + catalog.IMAGE_CREATE_ONLY_LEGACY:
            self.assertIn(name, strict)
        self.assertFalse(any("test:all" in part or "completion-" in part for row in rows.values() for part in row["argv"]))

    def test_original_registry_port_and_test_edits_select_the_complete_profile(self):
        for name in tuple(catalog.IMAGE_CREATE_ONLY_REQUIRED[i] for i in (0, 1, 3)):
            self.assertLessEqual(self.profiles, set(self.select([name])))

    def test_unknown_duplicate_and_explicit_generic_sources_keep_broad_fallback(self):
        scope = catalog.IMAGE_CREATE_ONLY_SCOPE
        for paths, required in (([*scope, "modules/adapters/persistence/image/unknown.ts"], self.required),
                                ([*scope, scope[0]], self.required), (scope, (*self.required, "control-plane")),
                                (scope, (*self.required, "focused-tests"))):
            rows = self.select(paths, required=required); self.assertIn("control-plane", rows)
            for name in required: self.assertIn(name, rows)

    def test_each_missing_or_nonregular_original_support_file_refuses_narrowing(self):
        groups = (catalog.IMAGE_CREATE_ONLY_SUPPORT, catalog.IMAGE_OUTPUT_REVIEW_REQUIRED)
        self.assertTrue(all(len(group) <= 16 for group in groups))
        support = set(name for group in groups for name in group)
        with tempfile.TemporaryDirectory(prefix="image-create-routing-") as directory:
            root = Path(directory)
            for name in support:
                p = root / name; p.parent.mkdir(parents=True, exist_ok=True); p.write_text("// inert\n", encoding="utf8")
            self.assertNotIn("control-plane", self.select(catalog.IMAGE_CREATE_ONLY_SCOPE, root))
            for name in support:
                p = root / name; p.unlink()
                for nonregular in (False, True):
                    with self.subTest(path=name, nonregular=nonregular):
                        if nonregular: p.mkdir()
                        if nonregular and name == catalog.IMAGE_CREATE_ONLY_CONTROLLER:
                            with self.assertRaises(OSError): self.select(catalog.IMAGE_CREATE_ONLY_SCOPE, root)
                        else: self.assertIn("control-plane", self.select(catalog.IMAGE_CREATE_ONLY_SCOPE, root))
                        if nonregular: p.rmdir()
                p.write_text("// inert\n", encoding="utf8")

    def test_fixed_commands_execute_original_core_sqlite_guard_and_compatibility_cases(self):
        rows = self.select(catalog.IMAGE_CREATE_ONLY_SCOPE)
        environment = dict(os.environ); environment.pop("NODE_TEST_CONTEXT", None); environment.pop("AISB_RUN_FIXED_NATIVE_QUALIFICATION", None)
        for name in ("headless-image-create-only-unit", "headless-image-create-only-types"):
            run = subprocess.run(rows[name]["argv"], cwd=self.root, env=environment, capture_output=True,
                                 text=True, timeout=120, **background_process_options())
            self.assertEqual(run.returncode, 0, run.stdout[-7000:] + run.stderr[-3000:])
            if name.endswith("-unit"):
                counts = {key: int(value) for key, value in re.findall(r"^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$", run.stdout, re.MULTILINE)}
                self.assertGreaterEqual(counts.get("tests", 0), 57); self.assertEqual(counts.get("tests"), counts.get("pass"))
                for key in ("fail", "cancelled", "skipped", "todo"): self.assertEqual(counts.get(key), 0)
                for phrase in ("Core original create-only image", "SQLite original create-only image", "actual precommit withdrawal",
                               "missing, scoped-wrapper", "permission results stay boxed"):
                    self.assertIn(phrase, run.stdout)


if __name__ == "__main__": unittest.main()
