"""Complete host admission support narrows only the exact source-owned cohort."""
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
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_host_automation_admission"


def selected(root=ROOT, paths=None, required=GATES):
    return {check["id"]: check for check in catalog.plan(
        root, list(catalog.HOST_AUTOMATION_ASSEMBLY_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class HostAutomationAssemblyRoutingTests(unittest.TestCase):
    def test_exact_scope_retains_complete_original_consumers_and_strict_types(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", "host-automation-assembly-node", "host-automation-assembly-types"})
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        node = checks["host-automation-assembly-node"]["argv"]
        self.assertEqual(node[-len(catalog.HOST_AUTOMATION_ASSEMBLY_NODE):], list(catalog.HOST_AUTOMATION_ASSEMBLY_NODE))
        for fragment in ("exclusive-automation-admission", "durable-automation-admission", "structured-automation-admission",
                         "original-model-invocation-scope", "frontier-assistant-controller", "bounded-frontier-assistant",
                         "ordinary-training", "ordinary-model-download", "ordinary-context-generation", "ordinary-image", "ordinary-dataset"):
            self.assertTrue(any(fragment in name for name in node), fragment)
        types = checks["host-automation-assembly-types"]["argv"]
        self.assertIn("--strict", types)
        self.assertEqual(types[-2:], list(catalog.HOST_AUTOMATION_ASSEMBLY_TYPES))

    def test_partial_mixed_and_explicit_generic_requests_keep_standard_controller(self):
        scope = list(catalog.HOST_AUTOMATION_ASSEMBLY_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + ["modules/hosts/server/composition/composeServerHost.ts"], GATES),
                                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_every_scoped_and_required_support_file_is_regular_and_present(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.HOST_AUTOMATION_ASSEMBLY_REQUIRED:
                destination = root / name
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, destination)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for name in catalog.HOST_AUTOMATION_ASSEMBLY_REQUIRED:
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
