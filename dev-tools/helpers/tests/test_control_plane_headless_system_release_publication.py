"""Private Headless release metadata preserves original owners and focused check plans."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class HeadlessSystemReleasePublicationRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    identities = {"headless-system-release-publication-unit", "headless-system-release-publication-types",
                  "headless-system-release-publication-server-build", "headless-system-release-publication-thin-build"}

    def select(self, paths=None, required=("architecture",), root=None):
        plan = catalog.plan(root or self.root, list(catalog.HEADLESS_SYSTEM_RELEASE_PUBLICATION_SCOPE if paths is None else paths), list(required), "a" * 64)
        return {check["id"]: check for check in plan["selected"]}

    def copy_support(self, root):
        for name in (*catalog.HEADLESS_SYSTEM_RELEASE_PUBLICATION_REQUIRED, "dev-tools/config/contributor-check-profiles.json", "dev-tools/helpers/control_plane/catalog.py"):
            p = root / name
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes((self.root / name).read_bytes())

    def test_complete_scope_runs_protocol_compatibility_and_consumer_programs(self):
        checks = self.select()
        self.assertTrue(self.identities <= checks.keys())
        self.assertEqual(checks["headless-system-release-publication-unit"]["argv"][1:], ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.HEADLESS_SYSTEM_RELEASE_PUBLICATION_TESTS])
        for name in (*catalog.HEADLESS_SYSTEM_RELEASE_PUBLICATION_CODE, *catalog.HEADLESS_SYSTEM_RELEASE_PUBLICATION_OWNED_TESTS, *catalog.HEADLESS_SYSTEM_RELEASE_PUBLICATION_CONSUMERS):
            self.assertIn(name, checks["headless-system-release-publication-types"]["argv"])
        self.assertIn("--strict", checks["headless-system-release-publication-types"]["argv"])
        for suffix, config in (("server-build", "apps/server/tsconfig.json"), ("thin-build", "apps/thin-client/tsconfig.json")):
            self.assertEqual(checks["headless-system-release-publication-" + suffix]["argv"][1:], ["node_modules/typescript/bin/tsc", "-p", config])

        self.assertEqual(checks["control-plane"]["argv"][1:], ["-B", "-m", "unittest", "dev-tools.helpers.tests.test_control_plane_headless_system_release_publication", "dev-tools.helpers.tests.test_control_plane_supporting_work"])

    def test_each_owned_source_and_test_keeps_every_feature_companion(self):
        for name in (*catalog.HEADLESS_SYSTEM_RELEASE_PUBLICATION_CODE, *catalog.HEADLESS_SYSTEM_RELEASE_PUBLICATION_OWNED_TESTS, catalog.HEADLESS_SYSTEM_RELEASE_PUBLICATION_CONTROLLER):
            with self.subTest(name=name):
                self.assertTrue(self.identities <= self.select([name]).keys())

    def test_broader_missing_controller_and_explicit_generic_requests_keep_fallback(self):
        for paths, required in [(None, ("control-plane",)), (None, ("focused-tests",)), ([*catalog.HEADLESS_SYSTEM_RELEASE_PUBLICATION_SCOPE, "modules/domain/unrelated.ts"], ("architecture",)), ([n for n in catalog.HEADLESS_SYSTEM_RELEASE_PUBLICATION_SCOPE if n != catalog.HEADLESS_SYSTEM_RELEASE_PUBLICATION_CONTROLLER], ("architecture",))]:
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
            target = root / next(iter(catalog.HEADLESS_SYSTEM_RELEASE_PUBLICATION_GUARDS))
            original = target.read_bytes()
            target.write_bytes(original + b"\n// unrelated behavior change\n")
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            target.unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            target.mkdir()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])

    def test_original_codecs_serializer_and_declared_project_profiles_remain_pinned(self):
        dependencies = ("modules/contracts/headless/headless-asset-metadata.ts", "apps/server/tsconfig.json", "apps/thin-client/tsconfig.json", "tsconfig.json",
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
        shared = set(catalog.HEADLESS_SYSTEM_RELEASE_PUBLICATION_CODE).intersection(catalog.HEADLESS_SYSTEM_RELEASE_PUBLICATION_GUARDS)
        self.assertEqual(len(shared), 3)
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
        metadata = [name for name in catalog.HEADLESS_SYSTEM_RELEASE_PUBLICATION_SCOPE if name.endswith(".json")]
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

    def test_no_model_native_or_full_software_program_is_selected(self):
        checks = self.select()
        self.assertLessEqual(len(catalog.HEADLESS_SYSTEM_RELEASE_PUBLICATION_REQUIRED), 64)
        self.assertFalse(any(identity.startswith("completion-") for identity in checks))
        commands = " ".join(str(check["argv"]) for check in checks.values())
        for unwanted in ("test:all", "test:ai", "headless-real-tiny-training", "runFixedNativeQualification"):
            self.assertNotIn(unwanted, commands)


if __name__ == "__main__":
    unittest.main()
