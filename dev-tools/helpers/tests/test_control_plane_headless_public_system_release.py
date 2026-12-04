"""Private Headless release metadata preserves original owners and focused check plans."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class HeadlessPublicSystemReleaseRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    identities = {"headless-public-system-release-unit", "headless-public-system-release-types",
                  "headless-public-system-release-server-build", "headless-public-system-release-thin-build", "headless-public-system-release-transport", "headless-public-system-release-browser", "headless-public-system-release-mcp-types"}

    def select(self, paths=None, required=("architecture",), root=None):
        plan = catalog.plan(root or self.root, list(catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_SCOPE if paths is None else paths), list(required), "a" * 64)
        return {check["id"]: check for check in plan["selected"]}

    def copy_support(self, root):
        for name in (*catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_REQUIRED, "dev-tools/config/contributor-check-profiles.json", "dev-tools/helpers/control_plane/catalog.py"):
            p = root / name
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes((self.root / name).read_bytes())

    def test_complete_scope_runs_protocol_compatibility_and_consumer_programs(self):
        checks = self.select()
        self.assertTrue(self.identities <= checks.keys())
        self.assertEqual(checks["headless-public-system-release-unit"]["argv"][1:], ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_TESTS])
        for name in (*(n for n in catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_CODE if n.endswith(".ts")), *catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_OWNED_TESTS, *catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_CONSUMERS):
            self.assertIn(name, checks["headless-public-system-release-types"]["argv"])
        self.assertIn("--strict", checks["headless-public-system-release-types"]["argv"])
        for suffix, config in (("server-build", "apps/server/tsconfig.json"), ("thin-build", "apps/thin-client/tsconfig.json")):
            self.assertEqual(checks["headless-public-system-release-" + suffix]["argv"][1:], ["node_modules/typescript/bin/tsc", "-p", config])

        self.assertEqual(checks["control-plane"]["argv"][1:], ['-B', '-m', 'unittest', 'discover', '-s', 'dev-tools/helpers/tests', '-p', 'test_control_plane*.py', '-k', 'test_control_plane_headless_public_system_release.', '-k', 'test_control_plane_supporting_work.', '-k', 'test_control_plane_archives.', '-k', 'test_control_plane_journal_capacity.'])

    def test_each_owned_source_and_test_keeps_every_feature_companion(self):
        for name in (*catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_CODE, *catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_OWNED_TESTS, catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_CONTROLLER):
            with self.subTest(name=name):
                self.assertTrue(self.identities <= self.select([name]).keys())

    def test_broader_missing_controller_and_explicit_generic_requests_keep_fallback(self):
        for paths, required in [(None, ("control-plane",)), (None, ("focused-tests",)), ([*catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_SCOPE, "modules/domain/unrelated.ts"], ("architecture",)), ([n for n in catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_SCOPE if n != catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_CONTROLLER], ("architecture",))]:
            with self.subTest(required=required):
                checks = self.select(paths, required)
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
                if "focused-tests" in required:
                    self.assertIn("focused-tests", checks)

    def test_missing_nonregular_or_changed_original_support_cannot_borrow_guard(self):
        with mock.patch.object(catalog, "_automatic_files_available", return_value=False):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select()["control-plane"]["argv"])
        with tempfile.TemporaryDirectory(prefix="reference-data-routing-") as directory:
            root = Path(directory).resolve()
            self.assertTrue(root.is_relative_to(Path(tempfile.gettempdir()).resolve()))
            self.copy_support(root)
            self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            target = root / next(iter(catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_GUARDS))
            original = target.read_bytes()
            target.write_bytes(original + b"\n// unrelated behavior change\n")
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            target.unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            target.mkdir()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])

    def test_original_codecs_serializer_and_declared_project_profiles_remain_pinned(self):
        dependencies = ("modules/contracts/headless/index.ts", "apps/server/tsconfig.json", "apps/thin-client/tsconfig.json", "tsconfig.json",
                        "modules/application/services/system-build/canonical-system-build-json.ts", "modules/application/services/system-build/index.ts")
        with tempfile.TemporaryDirectory(prefix="release-profile-routing-") as directory:
            root = Path(directory).resolve()
            self.copy_support(root)
            for name in dependencies:
                with self.subTest(name=name):
                    target = root / name
                    original = target.read_bytes()
                    target.write_bytes(original + b"\n ")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
                    target.write_bytes(original)
            (root / dependencies[0]).unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])

    def test_unrelated_shared_file_edits_cannot_borrow_local_controller(self):
        shared = set(catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_CODE).intersection(catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_GUARDS)
        self.assertEqual(len(shared), 24)
        with tempfile.TemporaryDirectory(prefix="release-shared-routing-") as directory:
            root = Path(directory).resolve()
            self.copy_support(root)
            for name in sorted(shared):
                with self.subTest(name=name):
                    target = root / name
                    original = target.read_bytes()
                    target.write_bytes(original + b"\nexport const unrelatedControllerProbe = true;\n")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
                    target.write_bytes(original)
            target = root / "modules/contracts/headless/index.ts"
            original = target.read_bytes()
            legacy = b'export * from "./headless-system-build-control";'
            self.assertEqual(original.count(legacy), 1)
            target.write_bytes(original.replace(legacy, b"// Old export removed."))
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            target.write_bytes(original)
            self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])

    def test_support_history_changes_cannot_borrow_exact_append_coverage(self):
        metadata = [name for name in catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_SCOPE if name.startswith("docs/operations/") and name.endswith(".json")]
        self.assertEqual(len(metadata), 3)
        with tempfile.TemporaryDirectory(prefix="release-support-routing-") as directory:
            root = Path(directory).resolve()
            self.copy_support(root)
            for name in metadata:
                with self.subTest(name=name):
                    target = root / name
                    original = target.read_bytes()
                    target.write_bytes(original + b"\n ")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
                    target.write_bytes(original)

    def test_original_compatibility_consumers_are_retained_without_duplicate_program_runs(self):
        checks = self.select()
        self.assertIn("headless-public-system-release-compatibility-unit", checks)
        self.assertIn("headless-public-system-release-compatibility-types", checks)
        expected = []
        types = []
        for family in ("headless-system-build-public", "headless-build-plan-owner", "headless-public-approved-build"):
            expected.extend(catalog.PUBLISHED_FORM_CHECKS[family + "-unit"]["command"][5:])
            types.extend(value for value in catalog.PUBLISHED_FORM_CHECKS[family + "-types"]["command"][1:] if value.endswith((".ts", ".tsx")))
        expected.extend(catalog.PUBLISHED_FORM_CHECKS["headless-public-approved-build-transport"]["command"][5:])
        self.assertEqual(catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_COMPAT_TESTS, tuple(dict.fromkeys(expected)))
        self.assertEqual(catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_COMPAT_TYPES, tuple(dict.fromkeys(types)))
        self.assertEqual(len(catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_COMPAT_TYPES), 58)
        self.assertIn("modules/ui/shared/headless/tests/HeadlessSystemBuildApproval.interaction.ui.test.tsx", catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_COMPAT_TYPES)
        self.assertIn("modules/ui/shared/headless/tests/HeadlessSystemDesignApproval.interaction.ui.test.tsx", catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_COMPAT_TYPES)
        self.assertEqual(checks["headless-public-system-release-compatibility-unit"]["argv"][1:],
                         ["--import", "tsx", "--test", "--test-concurrency=1", "--", *dict.fromkeys(expected)])

    def test_finite_read_protocol_companion_is_part_of_the_closed_feature_scope(self):
        name = "modules/contracts/headless/tests/headless-read-request.unit.test.ts"
        for values in (catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_SCOPE, catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_OWNED_TESTS,
                       catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_TESTS, catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_REQUIRED):
            self.assertIn(name, values)
        self.assertTrue(catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_GUARDS[name][1])
        self.assertTrue(self.identities <= self.select([name]).keys())

    def test_archive_repair_retains_exact_history_and_journal_coverage(self):
        records = "dev-tools/helpers/control_plane/records.py"
        archives = "dev-tools/helpers/tests/test_control_plane_archives.py"
        journal = "dev-tools/helpers/tests/test_control_plane_journal_capacity.py"
        self.assertIn(records, catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_SCOPE)
        self.assertIn(archives, catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_SCOPE)
        for name in (records, archives, journal):
            self.assertIn(name, catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_REQUIRED)
        self.assertEqual(catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_GUARDS[records][1],
                         (("MAX_ARCHIVE_EVENTS = MAX_ARCHIVES", "MAX_ARCHIVE_EVENTS = 64"),))
        checks = self.select(["dev-tools/helpers/control_plane/catalog.py", catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_CONTROLLER])
        for family in ("test_control_plane_archives.", "test_control_plane_journal_capacity."):
            self.assertIn(family, checks["control-plane"]["argv"])
        self.assertTrue(self.identities <= checks.keys())

    def test_unrelated_record_storage_changes_cannot_use_release_only_coverage(self):
        with tempfile.TemporaryDirectory(prefix="release-archive-routing-") as directory:
            root = Path(directory).resolve()
            self.copy_support(root)
            target = root / "dev-tools/helpers/control_plane/records.py"
            original = target.read_bytes()
            self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            for changed in (original + b"\n# Unrelated storage change.\n",
                            original.replace(b"MAX_ARCHIVES = 1024", b"MAX_ARCHIVES = 2048"),
                            original.replace(b"MAX_ARCHIVE_INPUT_BYTES = 32", b"MAX_ARCHIVE_INPUT_BYTES = 64")):
                target.write_bytes(changed)
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            target.write_bytes(original)

    def test_no_model_native_or_full_software_program_is_selected(self):
        checks = self.select()
        self.assertLessEqual(len(catalog.HEADLESS_PUBLIC_SYSTEM_RELEASE_REQUIRED), 64)
        self.assertFalse(any(identity.startswith("completion-") for identity in checks))
        commands = " ".join(str(check["argv"]) for check in checks.values())
        for unwanted in ("test:all", "test:ai", "headless-real-tiny-training", "runFixedNativeQualification"):
            self.assertNotIn(unwanted, commands)


if __name__ == "__main__":
    unittest.main()
