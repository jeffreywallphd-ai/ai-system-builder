"""Desktop app ownership keeps exact focused coverage and conservative fallback."""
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
CONTROLLER = "test_control_plane_desktop_frontier."
def selected(root=ROOT, paths=None, required=GATES):
    return {row["id"]: row for row in catalog.plan(root, list(catalog.DESKTOP_FRONTIER_OWNER_SCOPE if paths is None else paths), list(required), "a"*64)["selected"]}
class DesktopFrontierRoutingTests(unittest.TestCase):
    def test_complete_scope_keeps_original_app_admission_and_root_peers(self):
        checks=selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", "desktop-frontier-owner-node", "desktop-frontier-owner-types", *catalog.FRONTIER_APP_REQUEST_PEERS})
        command=checks["desktop-frontier-owner-node"]["argv"]
        for name in catalog.DESKTOP_FRONTIER_OWNER_TESTS:
            self.assertIn(name, command)
        self.assertIn("--test-concurrency=1", command)
        self.assertEqual(checks["desktop-frontier-owner-node"]["timeout"], 300)
        self.assertEqual(checks["desktop-frontier-owner-types"]["timeout"], 180)
        self.assertIn("--strict", checks["desktop-frontier-owner-types"]["argv"])
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
    def test_partial_unknown_and_explicit_generic_keep_normal_controller(self):
        scope=list(catalog.DESKTOP_FRONTIER_OWNER_SCOPE)
        for paths,required in ((scope[:-1],GATES),(scope+["modules/hosts/shared/composition/ordinaryModelAutomationAdmission.ts"],GATES),
                               (scope,GATES+["control-plane"]),(scope,GATES+["focused-tests"])):
            with self.subTest(paths=len(paths),required=required):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(paths=paths,required=required)["control-plane"]["argv"])
    def test_pinned_code_drift_missing_and_nonregular_support_keep_normal_checks(self):
        parent=ROOT/".local-codex/t";parent.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root=Path(directory)
            for name in catalog.DESKTOP_FRONTIER_OWNER_REQUIRED:
                p=root/name;p.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,p)
            self.assertIn(CONTROLLER,selected(root=root)["control-plane"]["argv"])
            for name in catalog.DESKTOP_FRONTIER_OWNER_CODE:
                p=root/name;original=p.read_bytes()
                try:
                    p.write_bytes(original+b"\n// unexpected source drift\n")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(root=root)["control-plane"]["argv"],name)
                finally:p.write_bytes(original)
            for name in catalog.DESKTOP_FRONTIER_OWNER_REQUIRED:
                p=root/name;original=p.read_bytes();p.unlink()
                try:
                    for directory_instead in (False,True):
                        if directory_instead:p.mkdir()
                        try:
                            try:checks=selected(root=root)
                            except (ControlError,OSError):checks=None
                            if checks is not None:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",checks["control-plane"]["argv"],name)
                        finally:
                            if directory_instead:p.rmdir()
                finally:p.write_bytes(original)
if __name__=="__main__":unittest.main()
