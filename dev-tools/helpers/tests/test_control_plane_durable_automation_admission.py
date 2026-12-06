"""Exact private durable-state component retains original transaction coverage."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest import mock
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
ROOT=Path(__file__).resolve().parents[3]
REQUIRED=["documentation","agent-support","architecture"]
CONTROLLER="dev-tools.helpers.tests.test_control_plane_durable_automation_admission"


def selected(paths=None,required=REQUIRED,root=ROOT):
    return {r["id"]:r for r in catalog.plan(root,list(catalog.DURABLE_ADMISSION_SCOPE if paths is None else paths),required,"a"*64)["selected"]}


class DurableAdmissionRoutingTests(unittest.TestCase):
    def test_fixed_commands_preserve_native_transaction_and_private_admission_evidence(self):
        checks=selected()
        self.assertEqual(set(checks),{*REQUIRED,"control-plane","headless-durable-admission-unit","headless-durable-admission-types"})
        self.assertEqual(checks["headless-durable-admission-unit"]["argv"],["node","--import","tsx","--test","--test-concurrency=1","--",*catalog.DURABLE_ADMISSION_TESTS])
        self.assertEqual(len(catalog.DURABLE_ADMISSION_TESTS),5)
        for name in catalog.DURABLE_ADMISSION_TYPES:self.assertIn(name,checks["headless-durable-admission-types"]["argv"])
        self.assertIn("--strict",checks["headless-durable-admission-types"]["argv"])
        self.assertIn(CONTROLLER,checks["control-plane"]["argv"])
        self.assertIn("dev-tools.helpers.tests.test_control_plane_automation_admission",checks["control-plane"]["argv"])

    def test_unknown_partial_broad_or_changed_original_barrel_retains_normal_controller(self):
        scope=list(catalog.DURABLE_ADMISSION_SCOPE)
        for paths,required in [(scope[:-1],REQUIRED),(scope+["modules/hosts/server/composition/composeServerHost.ts"],REQUIRED),
                               (scope,REQUIRED+["control-plane"]),(scope,REQUIRED+["focused-tests"]),(scope,REQUIRED+["evaluation"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(paths,required)["control-plane"]["argv"])
        with mock.patch.object(catalog,"_asset_bridge_only",return_value=False):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected()["control-plane"]["argv"])

    def test_all_support_batches_regular_files_and_barrel_reversal_are_required(self):
        parent=ROOT/".local-codex/t";parent.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root=Path(directory);self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.DURABLE_ADMISSION_REQUIRED:
                path=root/name;path.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,path)
            self.assertIn(CONTROLLER,selected(root=root)["control-plane"]["argv"])
            for offset in (*range(0,len(catalog.DURABLE_ADMISSION_REQUIRED),16),len(catalog.DURABLE_ADMISSION_REQUIRED)-1):
                path=root/catalog.DURABLE_ADMISSION_REQUIRED[offset];original=path.read_bytes();path.unlink()
                try:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(root=root)["control-plane"]["argv"])
                finally:path.write_bytes(original)
            path=root/catalog.DURABLE_ADMISSION_REQUIRED[-1];original=path.read_bytes();path.unlink();path.mkdir()
            try:
                try:checks=selected(root=root)
                except OSError:checks=None
                if checks is not None:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",checks["control-plane"]["argv"])
            finally:path.rmdir();path.write_bytes(original)
            for name in catalog.DURABLE_ADMISSION_GUARDS:
                path=root/name;original=path.read_bytes();path.write_bytes(original+b"\n")
                try:self.assertFalse(catalog._asset_bridge_only(root,list(catalog.DURABLE_ADMISSION_SCOPE),catalog.DURABLE_ADMISSION_GUARDS))
                finally:path.write_bytes(original)


if __name__=="__main__":unittest.main()
