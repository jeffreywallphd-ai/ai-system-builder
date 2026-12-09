"""Approved-source download narrowing requires complete original application and host coverage."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from control_plane.contracts import ControlError

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_headless_original_download"


def selected(root=ROOT, paths=None, required=GATES):
    return {check["id"]: check for check in catalog.plan(root,
        list(catalog.HEADLESS_ORIGINAL_DOWNLOAD_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class HeadlessOriginalDownloadRoutingTests(unittest.TestCase):
    def test_complete_root_model_ipc_and_lifecycle_coverage(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", "headless-original-download-node",
            "headless-original-download-types", "headless-original-download-desktop-types", "headless-original-download-server-build"})
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        self.assertEqual(checks["headless-original-download-node"]["argv"][-len(catalog.HEADLESS_ORIGINAL_DOWNLOAD_NODE):],
            list(catalog.HEADLESS_ORIGINAL_DOWNLOAD_NODE))
        for fragment in ("original-approved-source-download-invocation", "headless-model-download-execution",
                         "headless-model-download-host-review", "headless-model-source-admission", "model-download-tasks.use-case",
                         "original-model-invocation-scope", "headless-model-training-host-review", "original-model-download-invocation",
                         "ordinary-model-direct-download", "host-automation-admission", "durable-automation-admission"):
            self.assertTrue(any(fragment in name for name in catalog.HEADLESS_ORIGINAL_DOWNLOAD_NODE), fragment)
        self.assertIn("apps/server/tsconfig.json", checks["headless-original-download-server-build"]["argv"])
        self.assertEqual(set(catalog.HEADLESS_ORIGINAL_DOWNLOAD_GUARDS), {
            catalog.HEADLESS_ORIGINAL_DOWNLOAD_SCOPE[index] for index in (0, 1, 3, 5, 6)})
        self.assertIn("--strict", checks["headless-original-download-types"]["argv"])
        self.assertIn("apps/desktop/tsconfig.desktop.json", checks["headless-original-download-desktop-types"]["argv"])

    def test_partial_mixed_and_explicit_generic_work_retains_broad_checks(self):
        scope = list(catalog.HEADLESS_ORIGINAL_DOWNLOAD_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + ["apps/desktop/src/main/index.ts"], GATES),
                                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_unrelated_root_edits_and_missing_or_nonregular_support_cannot_narrow(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.HEADLESS_ORIGINAL_DOWNLOAD_REQUIRED:
                destination = root / name
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, destination)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for name in catalog.HEADLESS_ORIGINAL_DOWNLOAD_GUARDS:
                source = root / name
                raw = source.read_bytes()
                try:
                    source.write_bytes(raw + b"\n// unrelated original-owner edit\n")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"])
                finally:
                    source.write_bytes(raw)
            for name in catalog.HEADLESS_ORIGINAL_DOWNLOAD_REQUIRED:
                path = root / name
                original = path.read_bytes()
                path.unlink()
                try:
                    for directory_instead in (False, True):
                        if directory_instead:
                            path.mkdir()
                        try:
                            try:
                                checks = selected(root=root)
                            except (ControlError, OSError):
                                checks = None
                            if checks is not None:
                                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"], name)
                        finally:
                            if directory_instead:
                                path.rmdir()
                finally:
                    path.write_bytes(original)


if __name__ == "__main__":
    unittest.main()
