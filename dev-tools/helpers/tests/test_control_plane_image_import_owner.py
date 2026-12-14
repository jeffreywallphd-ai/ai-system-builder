"""Exact image import keeps executable feature and original-owner coverage."""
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


class ImageImportOwnerRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    profiles = {"headless-image-import-owner-unit", "headless-image-import-owner-types", "headless-image-import-owner-controller"}
    required = ("headless-image-plan-approval-unit", "headless-image-plan-approval-types", "architecture")
    retained = {"headless-image-plan-approval-unit", "headless-image-plan-approval-types", "headless-image-plan-approval-legacy-unit",
                "headless-image-plan-approval-server-types", "headless-image-plan-approval-desktop-types",
                "headless-build-plan-owner-unit", "headless-build-plan-owner-types", "headless-build-plan-owner-mcp-types",
                "headless-build-plan-owner-server-build", "headless-build-plan-owner-thin-build", "headless-approved-build-execution-unit",
                "headless-approved-build-execution-types", "headless-approved-build-execution-server-build", "headless-approved-build-execution-thin-build"}

    def select(self, paths, root=None, required=None):
        return {row["id"]: row for row in catalog.plan(root or self.root, list(paths),
                list(self.required if required is None else required), "a" * 64)["selected"]}

    def test_complete_scope_preserves_actual_import_and_original_approval_build_owners(self):
        rows = self.select(catalog.IMAGE_IMPORT_OWNER_SCOPE)
        self.assertLessEqual(self.profiles | self.retained | {"documentation", "agent-support", "architecture"}, set(rows))
        self.assertNotIn("control-plane", rows); self.assertNotIn("focused-tests", rows)
        for path in catalog.IMAGE_IMPORT_OWNER_TESTS: self.assertIn(path, rows["headless-image-import-owner-unit"]["argv"])
        strict = rows["headless-image-import-owner-types"]["argv"]; self.assertIn("--strict", strict)
        for path in (catalog.IMAGE_IMPORT_OWNER_REQUIRED + catalog.IMAGE_IMPORT_APPROVAL_REQUIRED + catalog.IMAGE_IMPORT_OWNER_ORIGINALS[:-1]
                     + catalog.GENERATED_IMAGE_PUBLICATION_REQUIRED + catalog.IMAGE_CREATE_ONLY_SUPPORT[:-1]): self.assertIn(path, strict)
        self.assertFalse(any(part.endswith(".py") for part in strict))
        self.assertFalse(any("test:all" in part or "completion-" in part for row in rows.values() for part in row["argv"]))

    def test_every_owned_source_and_regression_selects_the_whole_feature_pair(self):
        for name in catalog.IMAGE_IMPORT_OWNER_REQUIRED:
            with self.subTest(path=name): self.assertLessEqual(self.profiles, set(self.select([name])))

    def test_unknown_duplicate_and_explicit_generic_requests_keep_fallback(self):
        scope = catalog.IMAGE_IMPORT_OWNER_SCOPE
        for paths, required in (([*scope, "modules/hosts/shared/composition/unknown.ts"], self.required),
                                ([*scope, scope[0]], self.required), (scope, (*self.required, "control-plane")),
                                (scope, (*self.required, "focused-tests"))):
            rows = self.select(paths, required=required); self.assertIn("control-plane", rows)
            for name in required: self.assertIn(name, rows)

    def test_each_missing_or_nonregular_original_denies_narrowing(self):
        groups = (catalog.IMAGE_IMPORT_OWNER_SUPPORT, catalog.IMAGE_IMPORT_OWNER_ORIGINALS, catalog.IMAGE_IMPORT_APPROVAL_SUPPORT,
                  catalog.IMAGE_PLAN_APPROVAL_SUPPORT, catalog.IMAGE_PLAN_APPROVAL_LEGACY_SUPPORT,
                  catalog.GENERATED_IMAGE_PUBLICATION_SUPPORT, catalog.IMAGE_CREATE_ONLY_SUPPORT)
        self.assertTrue(all(len(group) <= 16 for group in groups))
        support = {name for group in (*groups, catalog.HEADLESS_BUILD_PLAN_OWNER_REQUIRED, catalog.HEADLESS_APPROVED_BUILD_EXECUTION_REQUIRED) for name in group}
        with tempfile.TemporaryDirectory(prefix="image-import-owner-routing-") as directory:
            root = Path(directory)
            for name in support:
                p = root / name; p.parent.mkdir(parents=True, exist_ok=True); p.write_text("// inert\n", encoding="utf8")
            self.assertNotIn("control-plane", self.select(catalog.IMAGE_IMPORT_OWNER_SCOPE, root))
            for name in support:
                p = root / name; p.unlink()
                for nonregular in (False, True):
                    with self.subTest(path=name, nonregular=nonregular):
                        if nonregular: p.mkdir()
                        try:
                            if nonregular and name.startswith("dev-tools/helpers/tests/") and name.endswith(".py"):
                                with self.assertRaises(OSError): self.select(catalog.IMAGE_IMPORT_OWNER_SCOPE, root)
                            else: self.assertIn("control-plane", self.select(catalog.IMAGE_IMPORT_OWNER_SCOPE, root))
                        finally:
                            if nonregular: p.rmdir()
                p.write_text("// inert\n", encoding="utf8")

    def test_fixed_commands_execute_real_import_storage_and_original_consumers(self):
        rows = self.select(catalog.IMAGE_IMPORT_OWNER_SCOPE)
        environment = dict(os.environ); environment.pop("NODE_TEST_CONTEXT", None); environment.pop("AISB_RUN_FIXED_NATIVE_QUALIFICATION", None)
        for name in ("headless-image-import-owner-unit", "headless-image-import-owner-types"):
            run = subprocess.run(rows[name]["argv"], cwd=self.root, env=environment, capture_output=True,
                                 text=True, timeout=210, **background_process_options())
            failures = re.findall(r"(?ms)^not ok .*?(?=^# Subtest:|\Z)", run.stdout)
            self.assertEqual(run.returncode, 0, "\n".join(block[:4000] for block in failures[:8]) + run.stdout[-2000:] + run.stderr[-2000:])
            if name.endswith("-unit"):
                counts = {key: int(value) for key, value in re.findall(r"^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$", run.stdout, re.MULTILINE)}
                self.assertGreaterEqual(counts.get("tests", 0), 130); self.assertEqual(counts.get("tests"), counts.get("pass"))
                for key in ("fail", "cancelled", "skipped", "todo"): self.assertEqual(counts.get(key), 0)
                for phrase in ("Core original image import", "SQLite original image import", "lost image-assets.json", "known artifact acknowledgement",
                               "original import metadata", "image import popup/whole-plan", "modified original metadata Promise",
                               "withdrawal after original image IO registration"):
                    self.assertIn(phrase, run.stdout)
                print(f"{name}: {counts['tests']} passed; no failed, skipped, cancelled or todo cases", flush=True)


if __name__ == "__main__": unittest.main()
