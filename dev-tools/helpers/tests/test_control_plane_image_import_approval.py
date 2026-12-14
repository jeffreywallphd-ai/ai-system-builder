"""Import approval evidence retains original approval, UI and host type consumers."""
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


class ImageImportApprovalRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    profiles = {"headless-image-import-approval-unit", "headless-image-import-approval-types", "headless-image-import-approval-controller"}
    required = ("headless-image-plan-approval-unit", "headless-image-plan-approval-types", "architecture")
    legacy = {"headless-image-plan-approval-unit", "headless-image-plan-approval-types", "headless-image-plan-approval-legacy-unit",
              "headless-image-plan-approval-server-types", "headless-image-plan-approval-desktop-types",
              "headless-build-plan-owner-unit", "headless-build-plan-owner-types", "headless-build-plan-owner-mcp-types",
              "headless-build-plan-owner-server-build", "headless-build-plan-owner-thin-build",
              "headless-approved-build-execution-unit", "headless-approved-build-execution-types",
              "headless-approved-build-execution-server-build", "headless-approved-build-execution-thin-build"}

    def select(self, paths, root=None, required=None):
        return {row["id"]: row for row in catalog.plan(root or self.root, list(paths),
                list(self.required if required is None else required), "a" * 64)["selected"]}

    def test_complete_scope_retains_original_approval_ui_and_both_host_types(self):
        rows = self.select(catalog.IMAGE_IMPORT_APPROVAL_SCOPE)
        self.assertEqual(self.profiles | self.legacy | {"documentation", "agent-support", "architecture"}, set(rows))
        unit = rows["headless-image-import-approval-unit"]["argv"]
        for name in (*catalog.IMAGE_IMPORT_APPROVAL_REQUIRED[9:], catalog.IMAGE_IMPORT_CONTRACT_REQUIRED[1],
                     *catalog.IMAGE_APPROVAL_CONTRACT_REQUIRED[1::2], *catalog.IMAGE_PLAN_APPROVAL_TESTS): self.assertIn(name, unit)
        strict = rows["headless-image-import-approval-types"]["argv"]; self.assertIn("--strict", strict)
        for name in catalog.IMAGE_IMPORT_APPROVAL_REQUIRED + catalog.IMAGE_PLAN_APPROVAL_SUPPORT + catalog.IMAGE_IMPORT_APPROVAL_LEGACY:
            self.assertIn(name, strict)
        self.assertFalse(any("test:all" in part or "completion-" in part for row in rows.values() for part in row["argv"]))

    def test_each_changed_import_boundary_selects_complete_feature_profiles(self):
        for name in catalog.IMAGE_IMPORT_APPROVAL_REQUIRED: self.assertLessEqual(self.profiles, set(self.select([name])))

    def test_unknown_duplicate_or_explicit_generic_sources_keep_broad_fallback(self):
        scope = catalog.IMAGE_IMPORT_APPROVAL_SCOPE
        for paths, required in (([*scope, "modules/contracts/headless/unknown.ts"], self.required),
                                ([*scope, scope[0]], self.required), (scope, (*self.required, "control-plane")),
                                (scope, (*self.required, "focused-tests"))):
            rows = self.select(paths, required=required); self.assertIn("control-plane", rows)
            for name in required: self.assertIn(name, rows)

    def test_each_missing_or_nonregular_original_support_file_refuses_narrowing(self):
        build_support = catalog.HEADLESS_BUILD_PLAN_OWNER_REQUIRED + catalog.HEADLESS_APPROVED_BUILD_EXECUTION_REQUIRED
        groups = (catalog.IMAGE_IMPORT_APPROVAL_SUPPORT, catalog.IMAGE_PLAN_APPROVAL_SUPPORT,
                  catalog.IMAGE_PLAN_APPROVAL_LEGACY_SUPPORT, catalog.IMAGE_IMPORT_APPROVAL_LEGACY,
                  *(build_support[index:index+16] for index in range(0, len(build_support), 16)))
        self.assertTrue(all(len(group) <= 16 for group in groups))
        support = set(name for group in groups for name in group)
        with tempfile.TemporaryDirectory(prefix="image-import-approval-routing-") as directory:
            root = Path(directory)
            for name in support:
                p = root / name; p.parent.mkdir(parents=True, exist_ok=True); p.write_text("// inert\n", encoding="utf8")
            self.assertNotIn("control-plane", self.select(catalog.IMAGE_IMPORT_APPROVAL_SCOPE, root))
            for name in support:
                p = root / name; p.unlink()
                for nonregular in (False, True):
                    with self.subTest(path=name, nonregular=nonregular):
                        if nonregular: p.mkdir()
                        try:
                            if nonregular and name.startswith("dev-tools/helpers/tests/") and name.endswith(".py"):
                                with self.assertRaises(OSError): self.select(catalog.IMAGE_IMPORT_APPROVAL_SCOPE, root)
                            else: self.assertIn("control-plane", self.select(catalog.IMAGE_IMPORT_APPROVAL_SCOPE, root))
                        finally:
                            if nonregular: p.rmdir()
                p.write_text("// inert\n", encoding="utf8")

    def test_fixed_commands_execute_actual_contract_core_sqlite_and_ui_approval_cases(self):
        rows = self.select(catalog.IMAGE_IMPORT_APPROVAL_SCOPE)
        environment = dict(os.environ); environment.pop("NODE_TEST_CONTEXT", None); environment.pop("AISB_RUN_FIXED_NATIVE_QUALIFICATION", None)
        for name in ("headless-image-import-approval-unit", "headless-image-import-approval-types"):
            run = subprocess.run(rows[name]["argv"], cwd=self.root, env=environment, capture_output=True,
                                 text=True, timeout=180, **background_process_options())
            failures = re.findall(r"(?ms)^not ok .*?(?=^# Subtest:|\Z)", run.stdout)
            details = "\n".join(block[:4000] for block in failures[:8])
            self.assertEqual(run.returncode, 0, details + run.stdout[-2500:] + run.stderr[-3000:])
            if name.endswith("-unit"):
                counts = {key: int(value) for key, value in re.findall(r"^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$", run.stdout, re.MULTILINE)}
                self.assertGreaterEqual(counts.get("tests", 0), 100); self.assertEqual(counts.get("tests"), counts.get("pass"))
                for key in ("fail", "cancelled", "skipped", "todo"): self.assertEqual(counts.get(key), 0)
                for phrase in ("Core exact image import", "SQLite exact image import", "actual precommit source withdrawal",
                               "image import popup/whole-plan", "image import chat/each-change", "both app approval channels",
                               "Core final clock precommit/caller", "SQLite final clock postawait/configuration"):
                    self.assertIn(phrase, run.stdout)


if __name__ == "__main__": unittest.main()
