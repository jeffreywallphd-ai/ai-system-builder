"""Fixed image owner checks with conservative unknown/missing-source fallback."""
from pathlib import Path
import os
import re
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from windows_subprocess import background_process_options as _background_process_options


class ImageGenerationOwnerRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    profiles = ("headless-image-generation-owner-unit", "headless-image-generation-owner-types")

    def select(self, paths, root=None, required=("architecture",)):
        return {row["id"]: row for row in catalog.plan(root or self.root, list(paths), list(required), "a" * 64)["selected"]}

    def test_original_owner_edits_select_related_authority_lifecycle_contract_and_strict_checks(self):
        for path in catalog.IMAGE_GENERATION_OWNER_REQUIRED[:2] + catalog.IMAGE_GENERATION_OWNER_REQUIRED[-2:] + (catalog.IMAGE_GENERATION_ADMISSION_PORT,) + catalog.IMAGE_CHECKPOINT_REQUIRED:
            rows = self.select([path])
            for name in self.profiles: self.assertIn(name, rows)
            self.assertNotIn("focused-tests", rows)
            for test in catalog.IMAGE_GENERATION_OWNER_REQUIRED[1::2]: self.assertIn(test, rows[self.profiles[0]]["argv"])
            for test in catalog.IMAGE_CHECKPOINT_REQUIRED[1::2]: self.assertIn(test, rows[self.profiles[0]]["argv"])
            self.assertIn("--strict", rows[self.profiles[1]]["argv"])
            self.assertIn(catalog.IMAGE_GENERATION_ADMISSION_PORT, rows[self.profiles[1]]["argv"])
            self.assertNotIn("headless-training-bounded-feature", rows)
            self.assertFalse(any("test:all" in arg for row in rows.values() for arg in row["argv"]))

    def test_shared_unknown_and_explicit_generic_changes_do_not_borrow_the_narrow_scope(self):
        rows = self.select(catalog.IMAGE_GENERATION_OWNER_SCOPE)
        self.assertIn("-k", rows["control-plane"]["argv"])
        new_scope = [p for p in catalog.IMAGE_GENERATION_OWNER_SCOPE if p not in catalog.IMAGE_GENERATION_OWNER_REQUIRED[:2]]
        self.assertIn("-k", self.select(new_scope)["control-plane"]["argv"])
        self.assertNotIn("focused-tests", self.select(new_scope))
        self.assertNotIn("focused-tests", rows)
        # The shared authority now has its own complete ordinary-image profile.
        shared = self.select([catalog.IMAGE_GENERATION_OWNER_REQUIRED[2]])
        self.assertIn("normal-image-generation-node", shared)
        self.assertNotIn(self.profiles[0], shared)
        for paths, required in (([*catalog.IMAGE_GENERATION_OWNER_SCOPE, "modules/application/use-cases/unknown-image.ts"], ("architecture",)),
                                (catalog.IMAGE_GENERATION_OWNER_SCOPE, ("focused-tests",))):
            rows = self.select(paths, required=required)
            self.assertIn("focused-tests", rows); self.assertNotIn("-k", rows["control-plane"]["argv"])

    def test_missing_and_nonregular_inputs_disable_controller_narrowing_and_preserve_coverage(self):
        required = catalog.IMAGE_GENERATION_OWNER_SUPPORT + (catalog.IMAGE_GENERATION_OWNER_CONTROLLER,)
        self.assertLessEqual(len(required), 16)
        with tempfile.TemporaryDirectory(prefix="image-owner-routing-") as directory:
            root = Path(directory)
            for name in required:
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); target.write_text("// inert\n", encoding="utf8")
            self.assertIn("-k", self.select(catalog.IMAGE_GENERATION_OWNER_SCOPE, root)["control-plane"]["argv"])
            for name in required:
                target = root / name; target.unlink()
                for nonregular in (False, True):
                    with self.subTest(path=name, directory=nonregular):
                        if nonregular: target.mkdir()
                        if nonregular and name == catalog.IMAGE_GENERATION_OWNER_CONTROLLER:
                            with self.assertRaises(OSError): self.select(catalog.IMAGE_GENERATION_OWNER_SCOPE, root)
                        else:
                            rows = self.select(catalog.IMAGE_GENERATION_OWNER_SCOPE, root)
                            self.assertNotIn("-k", rows["control-plane"]["argv"])
                            if name != catalog.IMAGE_GENERATION_OWNER_CONTROLLER:
                                self.assertIn("focused-tests", rows)
                                for profile in self.profiles: self.assertNotIn(profile, rows)
                            else: self.assertIn(self.profiles[0], rows)
                        if nonregular: target.rmdir()
                target.write_text("// inert\n", encoding="utf8")

    def test_fixed_commands_execute_actual_regressions_and_strict_consumers(self):
        rows = self.select(catalog.IMAGE_GENERATION_OWNER_REQUIRED[:2])
        environment = dict(os.environ)
        environment.pop("NODE_TEST_CONTEXT", None); environment.pop("AISB_RUN_FIXED_NATIVE_QUALIFICATION", None)
        environment.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1")
        for profile in self.profiles:
            result = subprocess.run(rows[profile]["argv"], cwd=self.root, env=environment, text=True, capture_output=True, timeout=120, **_background_process_options())
            self.assertEqual(result.returncode, 0, result.stdout[-6000:] + result.stderr[-3000:])
            if profile.endswith("-unit"):
                counts = {key: int(value) for key, value in re.findall(r"^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$", result.stdout, re.MULTILINE)}
                self.assertGreaterEqual(counts.get("tests", 0), 22); self.assertEqual(counts.get("tests"), counts.get("pass"))
                for key in ("fail", "cancelled", "skipped", "todo"): self.assertEqual(counts.get(key), 0)
                self.assertIn("image caller scope", result.stdout); self.assertIn("accepted-reply mutation", result.stdout)

    def test_exact_contract_scope_keeps_both_whole_families_and_repository_gates(self):
        rows = self.select(catalog.IMAGE_APPROVAL_CONTRACT_SCOPE, required=("architecture", *self.profiles))
        expected = {*self.profiles, "headless-image-approval-contract-unit", "headless-image-approval-contract-types",
                    "headless-image-approval-controller", "documentation", "agent-support", "architecture"}
        self.assertEqual(set(rows), expected)
        self.assertIn("test_control_plane_headless_image_generation.", rows["headless-image-approval-controller"]["argv"])
        for name in catalog.IMAGE_APPROVAL_CONTRACT_REQUIRED[1::2]:
            self.assertIn(name, rows["headless-image-approval-contract-unit"]["argv"])
        self.assertIn("--strict", rows["headless-image-approval-contract-types"]["argv"])
        for name in catalog.IMAGE_GENERATION_OWNER_REQUIRED[1::2] + catalog.IMAGE_CHECKPOINT_REQUIRED[1::2]:
            self.assertIn(name, rows[self.profiles[0]]["argv"])
        for paths, required in (([*catalog.IMAGE_APPROVAL_CONTRACT_SCOPE, "modules/contracts/headless/unknown-image.ts"], ("architecture",)),
                                (catalog.IMAGE_APPROVAL_CONTRACT_SCOPE, ("focused-tests",)),
                                (catalog.IMAGE_APPROVAL_CONTRACT_SCOPE, ("repository-policy",)),
                                (catalog.IMAGE_APPROVAL_CONTRACT_SCOPE, ("control-plane",)),
                                (list(catalog.IMAGE_APPROVAL_CONTRACT_SCOPE) * 2, ("architecture",))):
            rows = self.select(paths, required=required)
            self.assertNotIn("-k", rows["control-plane"]["argv"])
            for name in required: self.assertIn(name, rows)

    def test_contract_missing_or_nonregular_support_cannot_borrow_the_closed_profile(self):
        owner = catalog.IMAGE_GENERATION_OWNER_SUPPORT + (catalog.IMAGE_GENERATION_OWNER_CONTROLLER,)
        contract = catalog.IMAGE_APPROVAL_CONTRACT_SUPPORT
        self.assertLessEqual(len(owner), 16); self.assertLessEqual(len(contract), 16)
        with tempfile.TemporaryDirectory(prefix="image-contract-routing-") as directory:
            root = Path(directory)
            for name in set(owner + contract):
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); target.write_text("// inert\n", encoding="utf8")
            self.assertNotIn("control-plane", self.select(catalog.IMAGE_APPROVAL_CONTRACT_SCOPE, root))
            for name in set(owner + contract):
                target = root / name; target.unlink()
                for nonregular in (False, True):
                    with self.subTest(path=name, directory=nonregular):
                        if nonregular: target.mkdir()
                        if nonregular and name == catalog.IMAGE_GENERATION_OWNER_CONTROLLER:
                            with self.assertRaises(OSError): self.select(catalog.IMAGE_APPROVAL_CONTRACT_SCOPE, root)
                        else:
                            rows = self.select(catalog.IMAGE_APPROVAL_CONTRACT_SCOPE, root)
                            self.assertNotIn("-k", rows["control-plane"]["argv"])
                            if name in contract: self.assertNotIn("headless-image-approval-contract-unit", rows)
                        if nonregular: target.rmdir()
                target.write_text("// inert\n", encoding="utf8")

    def test_fixed_exact_contract_commands_execute_compatibility_denial_and_strict_checks(self):
        rows = self.select(catalog.IMAGE_APPROVAL_CONTRACT_SCOPE)
        environment = dict(os.environ)
        environment.pop("NODE_TEST_CONTEXT", None); environment.pop("AISB_RUN_FIXED_NATIVE_QUALIFICATION", None)
        environment.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1")
        for profile in ("headless-image-approval-contract-unit", "headless-image-approval-contract-types"):
            result = subprocess.run(rows[profile]["argv"], cwd=self.root, env=environment, text=True, capture_output=True,
                                    timeout=120, **_background_process_options())
            self.assertEqual(result.returncode, 0, result.stdout[-6000:] + result.stderr[-3000:])
            if profile.endswith("-unit"):
                counts = {key: int(value) for key, value in re.findall(r"^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$", result.stdout, re.MULTILINE)}
                self.assertGreaterEqual(counts.get("tests", 0), 50); self.assertEqual(counts.get("tests"), counts.get("pass"))
                for key in ("fail", "cancelled", "skipped", "todo"): self.assertEqual(counts.get(key), 0)
                self.assertIn("exact image approval data projects honest effects", result.stdout)
                self.assertIn("preserves legacy intent and public plan compatibility", result.stdout)


if __name__ == "__main__": unittest.main()
