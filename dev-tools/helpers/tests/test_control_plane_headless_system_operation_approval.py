"""Keep private standalone operation consent bounded to their exact focused regression cohort."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class HeadlessSystemOperationApprovalRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    prefix = "headless-system-operation-approval-"
    identities = {"headless-system-operation-approval-" + suffix
                  for suffix in ("unit", "types", "nodenext", "server-build", "thin-build")}

    def select(self, paths=None, required=("architecture",), root=None):
        result = catalog.plan(root or self.root,
            list(catalog.HEADLESS_SYSTEM_OPERATION_APPROVAL_SCOPE if paths is None else paths), list(required), "a" * 64)
        return {check["id"]: check for check in result["selected"]}

    def copy_support(self, root):
        for name in catalog.HEADLESS_SYSTEM_OPERATION_APPROVAL_REQUIRED:
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((self.root / name).read_bytes())

    def assert_generic(self, checks):
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_complete_scope_keeps_exact_original_readers_and_production_consumers(self):
        checks = self.select()
        compatibility = {name for name in catalog.PUBLISHED_FORM_CHECKS
            if name.startswith(("headless-build-plan-owner-", "headless-approved-build-execution-", "headless-public-approved-build-"))}
        self.assertEqual(set(checks), self.identities | compatibility | {"documentation", "agent-support", "architecture", "control-plane"})
        # Shared ledger/host edits retain the original preparation/execution
        # feature programs; this private cohort cannot discard their coverage.
        for name in compatibility:
            self.assertEqual(checks[name]["argv"][1:], list(catalog.PUBLISHED_FORM_CHECKS[name]["command"]))
        self.assertEqual(checks[self.prefix + "unit"]["argv"][1:],
            ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.HEADLESS_SYSTEM_OPERATION_APPROVAL_TESTS])
        types = checks[self.prefix + "types"]["argv"]
        for name in (*catalog.HEADLESS_SYSTEM_OPERATION_APPROVAL_CODE,
                     *catalog.HEADLESS_SYSTEM_OPERATION_APPROVAL_OWNED_TESTS,
                     *catalog.HEADLESS_SYSTEM_OPERATION_APPROVAL_CONSUMERS):
            self.assertIn(name, types)
        self.assertIn("--strict", types)
        self.assertIn("ES2021", types)
        nodenext = checks[self.prefix + "nodenext"]["argv"]
        self.assertIn("NodeNext", nodenext)
        for name in catalog.HEADLESS_SYSTEM_OPERATION_APPROVAL_NODE_NEXT_CONSUMERS:
            self.assertIn(name, nodenext)
        for suffix, config in (("server-build", "apps/server/tsconfig.json"), ("thin-build", "apps/thin-client/tsconfig.json")):
            self.assertEqual(checks[self.prefix + suffix]["argv"][1:], ["node_modules/typescript/bin/tsc", "-p", config])
        self.assertEqual(checks["control-plane"]["argv"][1:],
            ["-B", "-m", "unittest", "dev-tools.helpers.tests.test_control_plane_headless_system_operation_approval"])

    def test_each_owned_source_test_and_controller_retains_all_companions(self):
        for name in (*catalog.HEADLESS_SYSTEM_OPERATION_APPROVAL_CODE,
                     *catalog.HEADLESS_SYSTEM_OPERATION_APPROVAL_OWNED_TESTS,
                     catalog.HEADLESS_SYSTEM_OPERATION_APPROVAL_CONTROLLER):
            with self.subTest(name=name):
                self.assertTrue(self.identities <= self.select([name]).keys())

    def test_broader_missing_controller_and_explicit_generic_requests_keep_fallback(self):
        for paths, required in ((None, ("control-plane",)), (None, ("focused-tests",)),
            ([*catalog.HEADLESS_SYSTEM_OPERATION_APPROVAL_SCOPE, "modules/domain/unrelated.ts"], ("architecture",)),
            ([name for name in catalog.HEADLESS_SYSTEM_OPERATION_APPROVAL_SCOPE
              if name != catalog.HEADLESS_SYSTEM_OPERATION_APPROVAL_CONTROLLER], ("architecture",))):
            with self.subTest(required=required):
                checks = self.select(paths, required)
                self.assert_generic(checks)
                if "focused-tests" in required:
                    self.assertIn("focused-tests", checks)

    def test_missing_or_nonregular_required_support_preserves_conservative_checks(self):
        with mock.patch.object(catalog, "_automatic_files_available", return_value=False):
            self.assert_generic(self.select())
        with tempfile.TemporaryDirectory(prefix="lifecycle-read-routing-") as directory:
            root = Path(directory).resolve()
            self.copy_support(root)
            self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            target = root / catalog.HEADLESS_SYSTEM_OPERATION_APPROVAL_RELATED_TESTS[0]
            target.unlink()
            self.assert_generic(self.select(root=root))
            target.mkdir()
            self.assert_generic(self.select(root=root))

    def test_original_authority_readers_and_command_contracts_remain_unchanged(self):
        with tempfile.TemporaryDirectory(prefix="lifecycle-read-originals-") as directory:
            root = Path(directory).resolve()
            self.copy_support(root)
            for name in catalog.HEADLESS_SYSTEM_OPERATION_APPROVAL_GUARDS:
                with self.subTest(name=name):
                    target = root / name
                    original = target.read_bytes()
                    target.write_bytes(original + b"\n// Unrelated original behavior change.\n")
                    self.assert_generic(self.select(root=root))
                    target.write_bytes(original)
            target = root / "modules/contracts/headless/index.ts"
            original = target.read_bytes()
            existing = b'export * from "./headless-system-build-control";'
            self.assertEqual(original.count(existing), 1)
            target.write_bytes(original.replace(existing, b"// Existing export removed."))
            self.assert_generic(self.select(root=root))
            target.write_bytes(original)
            self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])

    def test_only_focused_software_programs_are_selected(self):
        self.assertLessEqual(len(catalog.HEADLESS_SYSTEM_OPERATION_APPROVAL_REQUIRED), 96)
        checks = self.select()
        self.assertFalse(any(name.startswith("completion-") for name in checks))
        commands = " ".join(str(check["argv"]) for check in checks.values())
        for unwanted in ("test:all", "test:ai", "runFixedNativeQualification", "headless-real-tiny-training"):
            self.assertNotIn(unwanted, commands)


if __name__ == "__main__":
    unittest.main()
