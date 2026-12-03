"""Original reference parser/runtime programs keep exact guarded coverage."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class ReferenceDataInputRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    identities = {"headless-reference-data-inputs-unit", "headless-reference-data-inputs-types"}

    def select(self, paths=None, required=("architecture",), root=None):
        plan = catalog.plan(root or self.root, list(catalog.HEADLESS_REFERENCE_DATA_INPUTS_SCOPE if paths is None else paths), list(required), "a" * 64)
        return {check["id"]: check for check in plan["selected"]}

    def copy_support(self, root):
        for name in (*catalog.HEADLESS_REFERENCE_DATA_INPUTS_REQUIRED, "dev-tools/config/contributor-check-profiles.json", "dev-tools/helpers/control_plane/catalog.py"):
            p = root / name
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes((self.root / name).read_bytes())

    def test_complete_scope_runs_original_parser_runtime_and_consumer_programs(self):
        checks = self.select()
        self.assertTrue(self.identities <= checks.keys())
        self.assertEqual(checks["headless-reference-data-inputs-unit"]["argv"][1:], ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.HEADLESS_REFERENCE_DATA_INPUTS_TESTS])
        for name in (*catalog.HEADLESS_REFERENCE_DATA_INPUTS_CODE, *catalog.HEADLESS_REFERENCE_DATA_INPUTS_OWNED_TESTS, *catalog.HEADLESS_REFERENCE_DATA_INPUTS_CONSUMERS):
            self.assertIn(name, checks["headless-reference-data-inputs-types"]["argv"])
        self.assertIn("--strict", checks["headless-reference-data-inputs-types"]["argv"])
        self.assertEqual(checks["control-plane"]["argv"][1:], ["-B", "-m", "unittest", "dev-tools.helpers.tests.test_control_plane_headless_reference_data_inputs"])

    def test_each_owned_source_and_test_keeps_both_companions(self):
        for name in (*catalog.HEADLESS_REFERENCE_DATA_INPUTS_CODE, *catalog.HEADLESS_REFERENCE_DATA_INPUTS_OWNED_TESTS, catalog.HEADLESS_REFERENCE_DATA_INPUTS_CONTROLLER):
            with self.subTest(name=name):
                self.assertTrue(self.identities <= self.select([name]).keys())

    def test_broader_missing_controller_and_explicit_generic_requests_keep_fallback(self):
        for paths, required in [(None, ("control-plane",)), (None, ("focused-tests",)), ([*catalog.HEADLESS_REFERENCE_DATA_INPUTS_SCOPE, "modules/domain/unrelated.ts"], ("architecture",)), ([n for n in catalog.HEADLESS_REFERENCE_DATA_INPUTS_SCOPE if n != catalog.HEADLESS_REFERENCE_DATA_INPUTS_CONTROLLER], ("architecture",))]:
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
            target = root / catalog.HEADLESS_REFERENCE_DATA_INPUTS_CODE[0]
            original = target.read_bytes()
            target.write_bytes(original + b"\n// unrelated behavior change\n")
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            target.unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            target.mkdir()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])

    def test_no_model_native_or_full_software_program_is_selected(self):
        checks = self.select()
        self.assertLessEqual(len(catalog.HEADLESS_REFERENCE_DATA_INPUTS_REQUIRED), 16)
        self.assertFalse(any(identity.startswith("completion-") for identity in checks))
        commands = " ".join(str(check["argv"]) for check in checks.values())
        for unwanted in ("test:all", "test:ai", "headless-real-tiny-training", "runFixedNativeQualification"):
            self.assertNotIn(unwanted, commands)


if __name__ == "__main__":
    unittest.main()
