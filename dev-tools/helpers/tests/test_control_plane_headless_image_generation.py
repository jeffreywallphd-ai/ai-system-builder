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
    approval_profiles = {"headless-image-plan-approval-unit", "headless-image-plan-approval-types",
                         "headless-image-plan-approval-legacy-unit", "headless-image-plan-approval-server-types",
                         "headless-image-plan-approval-desktop-types"}
    execution_profiles = {"headless-image-execution-unit", "headless-image-execution-types", "headless-image-execution-legacy-unit"}
    control_profiles = {"headless-image-task-controls-unit", "headless-image-task-controls-types"}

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
            for name in set(required + catalog.IMAGE_TASK_CONTROL_SUPPORT):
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
        self.assertEqual(set(rows), expected | self.approval_profiles)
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
        public = catalog.IMAGE_PLAN_APPROVAL_SUPPORT
        legacy = catalog.IMAGE_PLAN_APPROVAL_LEGACY_SUPPORT
        self.assertLessEqual(len(owner), 16); self.assertLessEqual(len(contract), 16)
        self.assertLessEqual(len(public), 16); self.assertLessEqual(len(legacy), 16)
        with tempfile.TemporaryDirectory(prefix="image-contract-routing-") as directory:
            root = Path(directory)
            for name in set(owner + contract + public + legacy):
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); target.write_text("// inert\n", encoding="utf8")
            self.assertNotIn("control-plane", self.select(catalog.IMAGE_APPROVAL_CONTRACT_SCOPE, root))
            for name in set(owner + contract + public + legacy):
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

    def public_approval_selection(self, paths=None, root=None, extra=()):
        required = ("architecture", *self.profiles, "headless-image-approval-contract-unit",
                    "headless-image-approval-contract-types", "headless-image-approval-controller", *extra)
        return self.select(catalog.IMAGE_PLAN_APPROVAL_SCOPE if paths is None else paths, root, required)

    def test_public_image_approval_scope_keeps_actual_ui_storage_legacy_and_host_type_coverage(self):
        rows = self.public_approval_selection()
        expected = {*self.profiles, "headless-image-approval-contract-unit", "headless-image-approval-contract-types",
                    "headless-image-approval-controller", "documentation", "agent-support", "architecture", *self.approval_profiles}
        # The original shared public owners retain their regression/build checks
        # after feature narrowing. A new image branch cannot discard consumers.
        expected.update({"headless-build-plan-owner-unit", "headless-build-plan-owner-types",
                         "headless-build-plan-owner-mcp-types", "headless-build-plan-owner-server-build",
                         "headless-build-plan-owner-thin-build", "headless-approved-build-execution-unit",
                         "headless-approved-build-execution-types", "headless-approved-build-execution-server-build",
                         "headless-approved-build-execution-thin-build"})
        expected.update(self.execution_profiles)
        self.assertEqual(set(rows), expected)
        for name in catalog.IMAGE_PLAN_APPROVAL_TESTS:
            self.assertIn(name, rows["headless-image-plan-approval-unit"]["argv"])
        for name in catalog.IMAGE_PLAN_APPROVAL_LEGACY_TESTS:
            self.assertIn(name, rows["headless-image-plan-approval-legacy-unit"]["argv"])
        self.assertIn("--strict", rows["headless-image-plan-approval-types"]["argv"])
        self.assertIn("--jsx", rows["headless-image-plan-approval-types"]["argv"])
        for profile in ("server", "desktop"):
            self.assertIn("--noEmit", rows[f"headless-image-plan-approval-{profile}-types"]["argv"])
        for paths, extra in (([*catalog.IMAGE_PLAN_APPROVAL_SCOPE, "modules/hosts/shared/composition/unknown-image.ts"], ()),
                             (list(catalog.IMAGE_PLAN_APPROVAL_SCOPE) * 2, ()),
                             (catalog.IMAGE_PLAN_APPROVAL_SCOPE, ("focused-tests",)),
                             (catalog.IMAGE_PLAN_APPROVAL_SCOPE, ("control-plane",)),
                             (catalog.IMAGE_PLAN_APPROVAL_SCOPE, ("repository-policy",))):
            fallback = self.public_approval_selection(paths, extra=extra)
            self.assertIn("control-plane", fallback); self.assertNotIn("-k", fallback["control-plane"]["argv"])
            for name in extra: self.assertIn(name, fallback)

    def test_public_approval_profiles_require_separately_bounded_complete_regular_support(self):
        cohorts = (catalog.IMAGE_PLAN_APPROVAL_SUPPORT + (catalog.IMAGE_GENERATION_OWNER_CONTROLLER,),
                   catalog.IMAGE_PLAN_APPROVAL_LEGACY_SUPPORT, catalog.IMAGE_GENERATION_OWNER_SUPPORT,
                   catalog.IMAGE_APPROVAL_CONTRACT_SUPPORT, catalog.IMAGE_EXECUTION_SUPPORT, catalog.IMAGE_EXECUTION_LEGACY_TESTS,
                   catalog.IMAGE_TASK_CONTROL_SUPPORT)
        for cohort in cohorts: self.assertLessEqual(len(cohort), 16)
        required = set().union(*cohorts)
        with tempfile.TemporaryDirectory(prefix="image-public-approval-routing-") as directory:
            root = Path(directory)
            for name in required:
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); target.write_text("// inert\n", encoding="utf8")
            self.assertNotIn("control-plane", self.public_approval_selection(root=root))
            for name in required:
                target = root / name; target.unlink()
                for nonregular in (False, True):
                    with self.subTest(path=name, directory=nonregular):
                        if nonregular: target.mkdir()
                        if nonregular and name == catalog.IMAGE_GENERATION_OWNER_CONTROLLER:
                            with self.assertRaises(OSError): self.public_approval_selection(root=root)
                        else:
                            rows = self.public_approval_selection(root=root)
                            self.assertIn("control-plane", rows); self.assertNotIn("-k", rows["control-plane"]["argv"])
                        if nonregular: target.rmdir()
                target.write_text("// inert\n", encoding="utf8")

    def output_review_selection(self, paths=None, root=None, extra=()):
        return self.select(catalog.IMAGE_OUTPUT_REVIEW_SCOPE if paths is None else paths, root,
            ("architecture", *self.profiles, "normal-image-generation-node", "normal-image-generation-types",
             "headless-image-approval-controller", *extra))

    def test_output_review_profiles_keep_original_image_regressions_and_generic_fallback(self):
        rows = self.output_review_selection()
        expected = {*self.profiles, "normal-image-generation-node", "normal-image-generation-types",
            "normal-image-generation-server-build", "normal-image-generation-desktop-types", "headless-image-output-review-unit",
            "headless-image-output-review-types", "headless-image-approval-controller", "documentation", "agent-support", "architecture"}
        expected.update(self.control_profiles)
        self.assertEqual(set(rows), expected)
        for name in catalog.IMAGE_OUTPUT_REVIEW_TESTS: self.assertIn(name, rows["headless-image-output-review-unit"]["argv"])
        self.assertIn("--strict", rows["headless-image-output-review-types"]["argv"])
        for paths, extra in (([*catalog.IMAGE_OUTPUT_REVIEW_SCOPE, "modules/application/services/image/unknown.ts"], ()),
            ([*catalog.IMAGE_OUTPUT_REVIEW_SCOPE, catalog.IMAGE_OUTPUT_REVIEW_REQUIRED[-1]], ()),
            ([*catalog.IMAGE_OUTPUT_REVIEW_SCOPE, catalog.IMAGE_OUTPUT_REVIEW_TESTS[-1]], ()),
            (list(catalog.IMAGE_OUTPUT_REVIEW_SCOPE) * 2, ()), (catalog.IMAGE_OUTPUT_REVIEW_SCOPE, ("control-plane",)),
            (catalog.IMAGE_OUTPUT_REVIEW_SCOPE, ("focused-tests",))):
            fallback = self.output_review_selection(paths, extra=extra)
            self.assertIn("control-plane", fallback); self.assertNotIn("-k", fallback["control-plane"]["argv"])
        cohorts = (catalog.IMAGE_OUTPUT_REVIEW_REQUIRED + (catalog.IMAGE_GENERATION_OWNER_CONTROLLER,), catalog.IMAGE_GENERATION_OWNER_SUPPORT,
            catalog.IMAGE_TASK_CONTROL_SUPPORT)
        for cohort in cohorts: self.assertLessEqual(len(cohort), 16)
        required = set().union(*cohorts)
        with tempfile.TemporaryDirectory(prefix="image-output-review-routing-") as directory:
            root = Path(directory)
            for name in required:
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); target.write_text("// inert\n", encoding="utf8")
            self.assertNotIn("control-plane", self.output_review_selection(root=root))
            for name in required:
                target = root / name; target.unlink()
                for nonregular in (False, True):
                    with self.subTest(path=name, directory=nonregular):
                        if nonregular: target.mkdir()
                        try:
                            if nonregular and name == catalog.IMAGE_GENERATION_OWNER_CONTROLLER:
                                with self.assertRaises(OSError): self.output_review_selection(root=root)
                            else:
                                fallback = self.output_review_selection(root=root)
                                self.assertIn("control-plane", fallback); self.assertNotIn("-k", fallback["control-plane"]["argv"])
                        finally:
                            if nonregular: target.rmdir()
                target.write_text("// inert\n", encoding="utf8")

    def test_output_review_fixed_commands_execute_actual_custody_and_finalization_checks(self):
        rows = self.output_review_selection()
        environment = dict(os.environ); environment.pop("NODE_TEST_CONTEXT", None)
        environment.pop("AISB_RUN_FIXED_NATIVE_QUALIFICATION", None)
        environment.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1")
        for profile in ("headless-image-output-review-unit", "headless-image-output-review-types"):
            result = subprocess.run(rows[profile]["argv"], cwd=self.root, env=environment, text=True, capture_output=True,
                timeout=120, **_background_process_options())
            self.assertEqual(result.returncode, 0, result.stdout[-6000:] + result.stderr[-3000:])
            if profile.endswith("-unit"):
                counts = {key: int(value) for key, value in re.findall(r"^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$", result.stdout, re.MULTILINE)}
                self.assertGreaterEqual(counts.get("tests", 0), 66); self.assertEqual(counts.get("tests"), counts.get("pass"))
                for key in ("fail", "cancelled", "skipped", "todo"): self.assertEqual(counts.get(key), 0)
                self.assertIn("original output-review custody", result.stdout)
                self.assertIn("delegated image outputs remain", result.stdout)
                self.assertIn("only the original delegated image invocation", result.stdout)

    def installed_runtime_selection(self, paths=None, root=None, extra=()):
        return self.select(catalog.IMAGE_INSTALLED_RUNTIME_SCOPE if paths is None else paths, root,
            ("architecture", *self.profiles, "original-image-runtime-node", "original-image-runtime-types",
             "normal-image-generation-node", "normal-image-generation-types", "headless-image-approval-controller", *extra))

    def test_installed_runtime_profiles_keep_original_consumers_and_conservative_fallback(self):
        rows = self.installed_runtime_selection()
        profiles = {"headless-image-installed-runtime-unit", "headless-image-installed-runtime-types"}
        self.assertTrue(profiles <= set(rows)); self.assertNotIn("control-plane", rows); self.assertNotIn("focused-tests", rows)
        self.assertFalse(any(name.startswith("context-") for name in rows))
        self.assertTrue({"normal-image-generation-server-build", "normal-image-generation-desktop-types", *self.profiles,
            "original-image-runtime-node", "original-image-runtime-types", "headless-image-approval-controller"} <= set(rows))
        for path in catalog.IMAGE_INSTALLED_RUNTIME_TESTS: self.assertIn(path, rows["headless-image-installed-runtime-unit"]["argv"])
        self.assertIn("--strict", rows["headless-image-installed-runtime-types"]["argv"])
        for path in catalog.IMAGE_INSTALLED_RUNTIME_TYPES: self.assertIn(path, rows["headless-image-installed-runtime-types"]["argv"])
        for paths, extra in (([*catalog.IMAGE_INSTALLED_RUNTIME_SCOPE, "modules/adapters/runtime/comfyui/unknown.ts"], ()),
            (list(catalog.IMAGE_INSTALLED_RUNTIME_SCOPE) * 2, ()), (catalog.IMAGE_INSTALLED_RUNTIME_SCOPE, ("control-plane",)),
            (catalog.IMAGE_INSTALLED_RUNTIME_SCOPE, ("focused-tests",)), (catalog.IMAGE_INSTALLED_RUNTIME_SCOPE, ("repository-policy",))):
            fallback = self.installed_runtime_selection(paths, extra=extra)
            self.assertIn("control-plane", fallback); self.assertNotIn("-k", fallback["control-plane"]["argv"])
        cohorts = (catalog.IMAGE_INSTALLED_RUNTIME_REQUIRED + (catalog.IMAGE_GENERATION_OWNER_CONTROLLER,), catalog.IMAGE_GENERATION_OWNER_SUPPORT,
                   catalog.ORIGINAL_IMAGE_RUNTIME_SCOPE, catalog.NORMAL_IMAGE_GENERATION_SCOPE[:16], catalog.IMAGE_TASK_CONTROL_SUPPORT)
        for cohort in cohorts: self.assertLessEqual(len(cohort), 16)
        required = set().union(*cohorts)
        with tempfile.TemporaryDirectory(prefix="image-installed-runtime-routing-") as directory:
            root = Path(directory)
            for name in required:
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); target.write_text("// inert\n", encoding="utf8")
            config = root / "dev-tools/config/contributor-check-profiles.json"
            config.parent.mkdir(parents=True, exist_ok=True)
            config.write_bytes((self.root / "dev-tools/config/contributor-check-profiles.json").read_bytes())
            self.assertNotIn("control-plane", self.installed_runtime_selection(root=root))
            for name in set(catalog.IMAGE_INSTALLED_RUNTIME_REQUIRED + (catalog.IMAGE_GENERATION_OWNER_CONTROLLER,)):
                target = root / name; target.unlink()
                for nonregular in (False, True):
                    with self.subTest(path=name, directory=nonregular):
                        if nonregular: target.mkdir()
                        try:
                            if nonregular and name == catalog.IMAGE_GENERATION_OWNER_CONTROLLER:
                                with self.assertRaises(OSError): self.installed_runtime_selection(root=root)
                            else:
                                fallback = self.installed_runtime_selection(root=root)
                                self.assertIn("control-plane", fallback); self.assertNotIn("-k", fallback["control-plane"]["argv"])
                        finally:
                            if nonregular: target.rmdir()
                target.write_text("// inert\n", encoding="utf8")

    def test_installed_runtime_fixed_commands_execute_actual_native_owner_and_denial_tests(self):
        rows = self.installed_runtime_selection()
        environment = dict(os.environ); environment.pop("NODE_TEST_CONTEXT", None)
        environment.pop("AISB_RUN_FIXED_NATIVE_QUALIFICATION", None)
        environment.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1")
        for profile in ("headless-image-installed-runtime-unit", "headless-image-installed-runtime-types"):
            result = subprocess.run(rows[profile]["argv"], cwd=self.root, env=environment, text=True, capture_output=True,
                timeout=120, **_background_process_options())
            self.assertEqual(result.returncode, 0, result.stdout[-6000:] + result.stderr[-3000:])
            if profile.endswith("-unit"):
                counts = {key: int(value) for key, value in re.findall(r"^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$", result.stdout, re.MULTILINE)}
                self.assertGreaterEqual(counts.get("tests", 0), 47); self.assertEqual(counts.get("tests"), counts.get("pass"))
                for key in ("fail", "cancelled", "skipped", "todo"): self.assertEqual(counts.get(key), 0)
                self.assertIn("exact folder and shares original Stop", result.stdout)
                self.assertIn("actual installed supervisor and original adapter compose", result.stdout)
                self.assertIn("unknown installed-start returns", result.stdout)

    def execution_selection(self, paths=None, root=None, extra=()):
        return self.select(catalog.IMAGE_EXECUTION_SCOPE if paths is None else paths, root,
            ("architecture", *self.profiles, "headless-image-plan-approval-unit", "headless-image-plan-approval-types",
             "headless-image-plan-approval-legacy-unit", "headless-image-approval-controller", "original-image-runtime-node",
             "original-image-runtime-types", "normal-image-generation-node", "normal-image-generation-types", *extra))

    def test_image_execution_profiles_retain_original_approval_and_runtime_consumers(self):
        rows = self.execution_selection()
        self.assertTrue(self.execution_profiles <= set(rows)); self.assertNotIn("control-plane", rows); self.assertNotIn("focused-tests", rows)
        self.assertTrue({*self.profiles, *self.approval_profiles, "original-image-runtime-node", "original-image-runtime-types",
            "normal-image-generation-node", "normal-image-generation-types", "normal-image-generation-server-build",
            "normal-image-generation-desktop-types", "headless-image-approval-controller"} <= set(rows))
        for path in catalog.IMAGE_EXECUTION_TESTS: self.assertIn(path, rows["headless-image-execution-unit"]["argv"])
        for path in catalog.IMAGE_EXECUTION_LEGACY_TESTS: self.assertIn(path, rows["headless-image-execution-legacy-unit"]["argv"])
        self.assertIn("--strict", rows["headless-image-execution-types"]["argv"])
        for path in catalog.IMAGE_EXECUTION_REQUIRED: self.assertIn(path, rows["headless-image-execution-types"]["argv"])
        self.assertFalse(any("test:all" in arg for row in rows.values() for arg in row["argv"]))
        for paths, extra in (([*catalog.IMAGE_EXECUTION_SCOPE, "modules/hosts/shared/composition/unknown-image.ts"], ()),
            (list(catalog.IMAGE_EXECUTION_SCOPE) * 2, ()), (catalog.IMAGE_EXECUTION_SCOPE, ("control-plane",)),
            (catalog.IMAGE_EXECUTION_SCOPE, ("focused-tests",)), (catalog.IMAGE_EXECUTION_SCOPE, ("repository-policy",))):
            fallback = self.execution_selection(paths, extra=extra)
            self.assertIn("control-plane", fallback); self.assertNotIn("-k", fallback["control-plane"]["argv"])

    def test_image_execution_missing_or_nonregular_support_keeps_conservative_checks(self):
        cohorts = (catalog.IMAGE_EXECUTION_SUPPORT + (catalog.IMAGE_GENERATION_OWNER_CONTROLLER,), catalog.IMAGE_EXECUTION_LEGACY_TESTS,
            catalog.IMAGE_GENERATION_OWNER_SUPPORT, catalog.IMAGE_PLAN_APPROVAL_SUPPORT, catalog.IMAGE_PLAN_APPROVAL_LEGACY_SUPPORT,
            catalog.IMAGE_APPROVAL_CONTRACT_SUPPORT, catalog.ORIGINAL_IMAGE_RUNTIME_SCOPE, catalog.NORMAL_IMAGE_GENERATION_SCOPE[:16],
            catalog.IMAGE_TASK_CONTROL_SUPPORT)
        for cohort in cohorts: self.assertLessEqual(len(cohort), 16)
        required = set().union(*cohorts)
        with tempfile.TemporaryDirectory(prefix="image-execution-routing-") as directory:
            root = Path(directory)
            for name in required:
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); target.write_text("// inert\n", encoding="utf8")
            self.assertNotIn("control-plane", self.execution_selection(root=root))
            for name in set(catalog.IMAGE_EXECUTION_SUPPORT + catalog.IMAGE_EXECUTION_LEGACY_TESTS + (catalog.IMAGE_GENERATION_OWNER_CONTROLLER,)):
                target = root / name; target.unlink()
                for nonregular in (False, True):
                    with self.subTest(path=name, directory=nonregular):
                        if nonregular: target.mkdir()
                        try:
                            if nonregular and name == catalog.IMAGE_GENERATION_OWNER_CONTROLLER:
                                with self.assertRaises(OSError): self.execution_selection(root=root)
                            else:
                                fallback = self.execution_selection(root=root)
                                self.assertIn("control-plane", fallback); self.assertNotIn("-k", fallback["control-plane"]["argv"])
                        finally:
                            if nonregular: target.rmdir()
                target.write_text("// inert\n", encoding="utf8")

    def test_image_execution_fixed_commands_run_actual_original_issue_admission_and_strict_evidence(self):
        rows = self.execution_selection()
        environment = dict(os.environ); environment.pop("NODE_TEST_CONTEXT", None)
        environment.pop("AISB_RUN_FIXED_NATIVE_QUALIFICATION", None)
        environment.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1")
        for profile in ("headless-image-execution-unit", "headless-image-execution-types", "headless-image-execution-legacy-unit"):
            result = subprocess.run(rows[profile]["argv"], cwd=self.root, env=environment, text=True, capture_output=True,
                timeout=180, **_background_process_options())
            self.assertEqual(result.returncode, 0, result.stdout[-6000:] + result.stderr[-3000:])
            if profile.endswith("-unit"):
                counts = {key: int(value) for key, value in re.findall(r"^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$", result.stdout, re.MULTILINE)}
                self.assertGreaterEqual(counts.get("tests", 0), 31); self.assertEqual(counts.get("tests"), counts.get("pass"))
                for key in ("fail", "cancelled", "skipped", "todo"): self.assertEqual(counts.get(key), 0)
                if profile == "headless-image-execution-unit":
                    self.assertIn("actual original model scope and shared admission", result.stdout)
                    self.assertIn("original stored approval revocation", result.stdout)
                    self.assertIn("unknown checkpoint returns", result.stdout)

    def test_public_image_approval_fixed_commands_execute_actual_modes_channels_and_denials(self):
        rows = self.public_approval_selection()
        environment = dict(os.environ)
        environment.pop("NODE_TEST_CONTEXT", None); environment.pop("AISB_RUN_FIXED_NATIVE_QUALIFICATION", None)
        environment.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1")
        for profile in ("headless-image-plan-approval-unit", "headless-image-plan-approval-types"):
            result = subprocess.run(rows[profile]["argv"], cwd=self.root, env=environment, text=True, capture_output=True,
                                    timeout=120, **_background_process_options())
            self.assertEqual(result.returncode, 0, result.stdout[-6000:] + result.stderr[-3000:])
            if profile.endswith("-unit"):
                counts = {key: int(value) for key, value in re.findall(r"^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$", result.stdout, re.MULTILINE)}
                self.assertGreaterEqual(counts.get("tests", 0), 21); self.assertEqual(counts.get("tests"), counts.get("pass"))
                for key in ("fail", "cancelled", "skipped", "todo"): self.assertEqual(counts.get(key), 0)
                self.assertIn("SQLite exact image approval uses original authenticated-chat/each-change", result.stdout)
                self.assertIn("image approval popup/whole-plan", result.stdout)
                self.assertIn("safe revocation", result.stdout)


    def task_control_selection(self, paths=None, root=None, extra=()):
        return self.select(catalog.IMAGE_TASK_CONTROL_SCOPE if paths is None else paths, root,
            ("architecture", *self.profiles, *self.execution_profiles, "headless-image-approval-controller",
             "original-image-runtime-node", "original-image-runtime-types", "normal-image-generation-node", "normal-image-generation-types", *extra))

    def test_image_task_control_scope_retains_original_image_and_execution_consumers(self):
        rows = self.task_control_selection()
        self.assertTrue(self.control_profiles | self.execution_profiles | set(self.profiles) <= set(rows))
        self.assertNotIn("control-plane", rows); self.assertNotIn("focused-tests", rows)
        self.assertTrue({"normal-image-generation-node", "normal-image-generation-types", "normal-image-generation-server-build",
            "normal-image-generation-desktop-types", "original-image-runtime-node", "original-image-runtime-types",
            "headless-image-approval-controller", "documentation", "agent-support", "architecture"} <= set(rows))
        for path in catalog.IMAGE_TASK_CONTROL_TESTS: self.assertIn(path, rows["headless-image-task-controls-unit"]["argv"])
        self.assertIn("--strict", rows["headless-image-task-controls-types"]["argv"])
        for path in catalog.IMAGE_TASK_CONTROL_REQUIRED: self.assertIn(path, rows["headless-image-task-controls-types"]["argv"])
        for path in catalog.IMAGE_TASK_CONTROL_AUTO_SOURCES:
            selected = self.select([path]); self.assertTrue(self.control_profiles <= set(selected)); self.assertNotIn("focused-tests", selected)
        for paths, extra in (([*catalog.IMAGE_TASK_CONTROL_SCOPE, "modules/hosts/shared/composition/unknown-image-control.ts"], ()),
            (list(catalog.IMAGE_TASK_CONTROL_SCOPE) * 2, ()), (catalog.IMAGE_TASK_CONTROL_SCOPE, ("control-plane",)),
            (catalog.IMAGE_TASK_CONTROL_SCOPE, ("focused-tests",)), (catalog.IMAGE_TASK_CONTROL_SCOPE, ("repository-policy",))):
            fallback = self.task_control_selection(paths, extra=extra)
            self.assertIn("control-plane", fallback); self.assertNotIn("-k", fallback["control-plane"]["argv"])
            for name in extra: self.assertIn(name, fallback)
        self.assertTrue(self.control_profiles <= set(self.execution_selection()))
        self.assertFalse(any("test:all" in arg for row in rows.values() for arg in row["argv"]))

    def test_image_task_control_missing_or_nonregular_support_keeps_conservative_fallback(self):
        cohorts = (catalog.IMAGE_TASK_CONTROL_SUPPORT + (catalog.IMAGE_GENERATION_OWNER_CONTROLLER,),
            catalog.IMAGE_EXECUTION_SUPPORT, catalog.IMAGE_EXECUTION_LEGACY_TESTS, catalog.IMAGE_GENERATION_OWNER_SUPPORT,
            catalog.IMAGE_OUTPUT_REVIEW_REQUIRED, catalog.ORIGINAL_IMAGE_RUNTIME_SCOPE, catalog.NORMAL_IMAGE_GENERATION_SCOPE[:16])
        for cohort in cohorts: self.assertLessEqual(len(cohort), 16)
        required = set().union(*cohorts)
        with tempfile.TemporaryDirectory(prefix="image-task-control-routing-") as directory:
            root = Path(directory)
            for name in required:
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); target.write_text("// inert\n", encoding="utf8")
            self.assertNotIn("control-plane", self.task_control_selection(root=root))
            for name in set().union(*cohorts[:4]):
                target = root / name; target.unlink()
                for nonregular in (False, True):
                    with self.subTest(path=name, directory=nonregular):
                        if nonregular: target.mkdir()
                        try:
                            if nonregular and name == catalog.IMAGE_GENERATION_OWNER_CONTROLLER:
                                with self.assertRaises(OSError): self.task_control_selection(root=root)
                            else:
                                fallback = self.task_control_selection(root=root)
                                self.assertIn("control-plane", fallback); self.assertNotIn("-k", fallback["control-plane"]["argv"])
                        finally:
                            if nonregular: target.rmdir()
                target.write_text("// inert\n", encoding="utf8")

    def test_image_task_control_fixed_commands_execute_original_io_and_strict_whole_files(self):
        rows = self.task_control_selection()
        environment = dict(os.environ); environment.pop("NODE_TEST_CONTEXT", None)
        environment.pop("AISB_RUN_FIXED_NATIVE_QUALIFICATION", None)
        environment.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1")
        for profile in ("headless-image-task-controls-unit", "headless-image-task-controls-types"):
            result = subprocess.run(rows[profile]["argv"], cwd=self.root, env=environment, text=True, capture_output=True,
                timeout=120, **_background_process_options())
            self.assertEqual(result.returncode, 0, result.stdout[-6000:] + result.stderr[-3000:])
            if profile.endswith("-unit"):
                counts = {key: int(value) for key, value in re.findall(r"^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$", result.stdout, re.MULTILINE)}
                self.assertGreaterEqual(counts.get("tests", 0), 44); self.assertEqual(counts.get("tests"), counts.get("pass"))
                for key in ("fail", "cancelled", "skipped", "todo"): self.assertEqual(counts.get(key), 0)
                for text in ("original image observation is inert", "cancellation replay never repeats native cancellation",
                    "actual original model scope and shared admission", "busy readers cannot clear another control",
                    "last original IO-closure observation", "fresh task authority can observe"):
                    self.assertIn(text, result.stdout)


if __name__ == "__main__": unittest.main()
