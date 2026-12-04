"""Keep original lifecycle transports in their exact focused regression cohort."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class SystemOperationPublicTransportRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    prefix = "system-operation-public-transport-"
    identities = {"system-operation-public-transport-" + suffix
                  for suffix in ("unit", "types", "nodenext", "server-build", "thin-build")}

    def select(self, paths=None, required=("architecture",), root=None):
        result = catalog.plan(root or self.root,
            list(catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_SCOPE if paths is None else paths), list(required), "a" * 64)
        return {check["id"]: check for check in result["selected"]}

    def copy_support(self, root):
        for name in catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_REQUIRED:
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((self.root / name).read_bytes())

    def assert_generic(self, checks):
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_complete_scope_keeps_exact_original_readers_and_production_consumers(self):
        checks = self.select()
        self.assertEqual(set(checks), self.identities | {"documentation", "agent-support", "architecture", "control-plane"})
        self.assertEqual(checks[self.prefix + "unit"]["argv"][1:],
            ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_TESTS])
        types = checks[self.prefix + "types"]["argv"]
        for name in (*catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_CODE,
                     *catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_OWNED_TESTS,
                     *catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_CONSUMERS):
            self.assertIn(name, types)
        for name in catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_RELATED_TESTS:
            self.assertIn(name, checks[self.prefix + "unit"]["argv"])
        self.assertEqual(len(catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_SCOPE), 27)
        self.assertLessEqual(len(catalog.PUBLISHED_FORM_CHECKS[self.prefix + "unit"]["automatic_required_files"]), 16)
        self.assertIn("modules/adapters/transport/headless-loopback/startDesktopHeadlessLoopback.ts", types)
        self.assertIn("modules/adapters/transport/headless-loopback/tests/desktop-headless-system-operation.unit.test.ts", checks[self.prefix + "unit"]["argv"])
        self.assertEqual(checks[self.prefix + "unit"]["timeout"], 480)
        self.assertIn("--strict", types)
        self.assertIn("ES2021", types)
        nodenext = checks[self.prefix + "nodenext"]["argv"]
        self.assertIn("NodeNext", nodenext)
        self.assertNotIn("modules/hosts/desktop/composition/composeDesktopHost.ts", nodenext)
        for name in catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_NODE_NEXT_CONSUMERS:
            self.assertIn(name, nodenext)
        for suffix, config in (("server-build", "apps/server/tsconfig.json"), ("thin-build", "apps/thin-client/tsconfig.json")):
            self.assertEqual(checks[self.prefix + suffix]["argv"][1:], ["node_modules/typescript/bin/tsc", "-p", config])
        self.assertEqual(checks["control-plane"]["argv"][1:],
            ["-B", "-m", "unittest", "dev-tools.helpers.tests.test_control_plane_system_operation_public_transport", "dev-tools.helpers.tests.test_control_plane_supporting_work"])

    def test_each_owned_source_test_and_controller_retains_all_companions(self):
        for name in (*catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_CODE, *catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_NODE_NEXT_CONSUMERS,
                     *catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_OWNED_TESTS,
                     catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_CONTROLLER):
            with self.subTest(name=name):
                self.assertTrue(self.identities <= self.select([name]).keys())

    def test_broader_missing_controller_and_explicit_generic_requests_keep_fallback(self):
        for paths, required in ((None, ("control-plane",)), (None, ("focused-tests",)),
            ([*catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_SCOPE, "modules/domain/unrelated.ts"], ("architecture",)),
            ([name for name in catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_SCOPE
              if name != catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_CONTROLLER], ("architecture",))):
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
            target = root / catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_RELATED_TESTS[0]
            target.unlink()
            self.assert_generic(self.select(root=root))
            target.mkdir()
            self.assert_generic(self.select(root=root))

    def test_original_authority_readers_and_command_contracts_remain_unchanged(self):
        with tempfile.TemporaryDirectory(prefix="lifecycle-read-originals-") as directory:
            root = Path(directory).resolve()
            self.copy_support(root)
            for name in catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_GUARDS:
                with self.subTest(name=name):
                    target = root / name
                    original = target.read_bytes()
                    target.write_bytes(original + b"\n// Unrelated original behavior change.\n")
                    self.assert_generic(self.select(root=root))
                    target.write_bytes(original)

    def test_changed_public_host_keeps_original_public_execution_cohorts(self):
        checks = self.select([*catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_SCOPE, "modules/hosts/desktop/composition/composeDesktopHost.ts"])
        self.assert_generic(checks)
        self.assertIn("headless-public-approved-build-unit", checks)

    def test_only_focused_software_programs_are_selected(self):
        self.assertLessEqual(len(catalog.SYSTEM_OPERATION_PUBLIC_TRANSPORT_REQUIRED), 64)
        checks = self.select()
        self.assertFalse(any(name.startswith("completion-") for name in checks))
        commands = " ".join(str(check["argv"]) for check in checks.values())
        for unwanted in ("test:all", "test:ai", "runFixedNativeQualification", "headless-real-tiny-training"):
            self.assertNotIn(unwanted, commands)


if __name__ == "__main__":
    unittest.main()
