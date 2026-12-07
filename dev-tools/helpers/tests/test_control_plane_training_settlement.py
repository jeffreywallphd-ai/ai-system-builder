"""Focused original training settlement and conservative routing fallbacks."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
REQUIRED = ["documentation", "agent-support", "architecture"]
IDS = {"training-settlement-unit", "training-settlement-types", "training-settlement-server-build"}
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_training_settlement"


def selected(paths=None, required=REQUIRED, root=ROOT):
    return {c["id"]: c for c in catalog.plan(root, list(catalog.TRAINING_SETTLEMENT_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class TrainingSettlementRoutingTests(unittest.TestCase):
    def test_exact_cohort_keeps_original_owners_consumers_types_and_server_build(self):
        checks = selected()
        self.assertEqual(set(checks), {*REQUIRED, *IDS, "control-plane"})
        self.assertEqual(checks["training-settlement-unit"]["argv"],
            ["node", "--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--", *catalog.TRAINING_SETTLEMENT_TESTS])
        self.assertEqual(len(set(catalog.TRAINING_SETTLEMENT_TESTS)), 10)
        self.assertTrue(set(catalog.TRAINING_SAVE_OWNER_TESTS) <= set(catalog.TRAINING_SETTLEMENT_TESTS))
        for name in catalog.TRAINING_SETTLEMENT_TESTS: self.assertTrue((ROOT / name).is_file())
        argv = checks["training-settlement-types"]["argv"]
        self.assertIn("--strict", argv)
        self.assertEqual(argv[argv.index("--moduleResolution") + 1], "node")
        for name in catalog.TRAINING_SETTLEMENT_TYPES: self.assertIn(name, argv)
        self.assertEqual(checks["training-settlement-server-build"]["argv"],
            ["node", "node_modules/typescript/bin/tsc", "-p", "apps/server/tsconfig.json"])
        for name in [CONTROLLER, "dev-tools.helpers.tests.test_control_plane_headless_training_owner",
                     "dev-tools.helpers.tests.test_control_plane_headless_training_tasks",
                     "dev-tools.helpers.tests.test_control_plane_headless_training_save",
                     "dev-tools.helpers.tests.test_control_plane_headless_training_execution",
                     "dev-tools.helpers.tests.test_control_plane_focused"]:
            self.assertIn(name, checks["control-plane"]["argv"])

    def test_partial_mixed_and_explicit_broad_requests_keep_normal_controller(self):
        scope = list(catalog.TRAINING_SETTLEMENT_SCOPE)
        for paths, required in [(scope[:-1], REQUIRED), (scope + ["modules/hosts/server/composition/composeServerHost.ts"], REQUIRED),
                                (scope, REQUIRED + ["control-plane"]), (scope, REQUIRED + ["focused-tests"]),
                                (scope, REQUIRED + ["evaluation"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, required)["control-plane"]["argv"])

    def test_shared_source_alone_keeps_its_existing_conservative_profile(self):
        for name in [catalog.TRAINING_SETTLEMENT_SCOPE[i] for i in (0, 1, 3, 5)]:
            checks = selected([name])
            self.assertNotIn("training-settlement-unit", checks)
        execution = selected([catalog.TRAINING_SETTLEMENT_SCOPE[3]])
        self.assertIn("focused-tests", execution)

    def test_missing_and_nonregular_support_cannot_narrow_controller(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.TRAINING_SETTLEMENT_REQUIRED:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, path)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for offset in (*range(0, len(catalog.TRAINING_SETTLEMENT_REQUIRED), 7), len(catalog.TRAINING_SETTLEMENT_REQUIRED) - 1):
                path = root / catalog.TRAINING_SETTLEMENT_REQUIRED[offset]
                data = path.read_bytes()
                path.unlink()
                try: self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"])
                finally: path.write_bytes(data)
            path = root / catalog.TRAINING_SETTLEMENT_REQUIRED[-1]
            data = path.read_bytes(); path.unlink(); path.mkdir()
            try:
                try: checks = selected(root=root)
                except OSError: checks = None
                if checks is not None: self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
            finally:
                path.rmdir(); path.write_bytes(data)


if __name__ == "__main__": unittest.main()
