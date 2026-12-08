"""Exact private admission component checks never activate or qualify hosts."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
ROOT=Path(__file__).resolve().parents[3]
REQUIRED=["documentation","agent-support","architecture"]
CONTROLLER="dev-tools.helpers.tests.test_control_plane_automation_admission"


def selected(paths=None,required=REQUIRED,root=ROOT):
    return {r["id"]:r for r in catalog.plan(root,list(catalog.AUTOMATION_ADMISSION_SCOPE if paths is None else paths),required,"a"*64)["selected"]}


class AutomationAdmissionRoutingTests(unittest.TestCase):
    def test_fixed_component_original_lifecycle_and_all_changed_types(self):
        checks=selected()
        self.assertEqual(set(checks),{*REQUIRED,"control-plane","headless-automation-admission-unit","headless-automation-admission-types"})
        self.assertEqual(checks["headless-automation-admission-unit"]["argv"],["node","--import","tsx","--test","--test-concurrency=1","--",*catalog.AUTOMATION_ADMISSION_TESTS])
        self.assertEqual(len(catalog.AUTOMATION_ADMISSION_TESTS),6)
        for name in catalog.AUTOMATION_ADMISSION_TYPES:self.assertIn(name,checks["headless-automation-admission-types"]["argv"])
        self.assertIn("--strict",checks["headless-automation-admission-types"]["argv"])
        self.assertIn(CONTROLLER,checks["control-plane"]["argv"])

    def test_original_local_retirement_delta_reuses_complete_related_checks(self):
        scope=list(catalog.ORIGINAL_LOCAL_RETIREMENT_SCOPE)
        checks=selected(scope)
        self.assertEqual(len(scope),10)
        self.assertEqual(set(checks),{*REQUIRED,"control-plane","headless-automation-admission-unit","headless-automation-admission-types"})
        self.assertIn(CONTROLLER,checks["control-plane"]["argv"])
        for name in catalog.AUTOMATION_ADMISSION_TESTS:self.assertIn(name,checks["headless-automation-admission-unit"]["argv"])
        for paths,required in [(scope[:-1],REQUIRED),(scope+["apps/server/src/server.ts"],REQUIRED),(scope,REQUIRED+["focused-tests"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(paths,required)["control-plane"]["argv"])

    def test_unknown_partial_and_explicit_broad_keep_normal_controller(self):
        scope=list(catalog.AUTOMATION_ADMISSION_SCOPE)
        for paths,required in [(scope[:-1],REQUIRED),(scope+["modules/hosts/server/composition/composeServerHost.ts"],REQUIRED),
                               (scope,REQUIRED+["control-plane"]),(scope,REQUIRED+["focused-tests"]),(scope,REQUIRED+["evaluation"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(paths,required)["control-plane"]["argv"])

    def test_every_support_batch_and_regular_file_is_required(self):
        parent=ROOT/".local-codex/t";parent.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root=Path(directory);self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.AUTOMATION_ADMISSION_REQUIRED:
                path=root/name;path.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,path)
            self.assertIn(CONTROLLER,selected(root=root)["control-plane"]["argv"])
            for offset in (*range(0,len(catalog.AUTOMATION_ADMISSION_REQUIRED),16),len(catalog.AUTOMATION_ADMISSION_REQUIRED)-1):
                path=root/catalog.AUTOMATION_ADMISSION_REQUIRED[offset];original=path.read_bytes();path.unlink()
                try:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(root=root)["control-plane"]["argv"])
                finally:path.write_bytes(original)
            path=root/catalog.AUTOMATION_ADMISSION_REQUIRED[-1];original=path.read_bytes();path.unlink();path.mkdir()
            try:
                try:checks=selected(root=root)
                except OSError:checks=None
                if checks is not None:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",checks["control-plane"]["argv"])
            finally:path.rmdir();path.write_bytes(original)


if __name__=="__main__":unittest.main()
