"""Exact private application composition preserves original ownership evidence."""
from pathlib import Path
import hashlib
import shutil
import sys
import tempfile
import unittest
from unittest import mock
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
ROOT=Path(__file__).resolve().parents[3]
REQUIRED=["documentation","agent-support","architecture"]
CONTROLLER="dev-tools.helpers.tests.test_control_plane_durable_automation_coordinator"


def selected(paths=None,required=REQUIRED,root=ROOT):
    return {r["id"]:r for r in catalog.plan(root,list(catalog.COORDINATOR_ADMISSION_SCOPE if paths is None else paths),required,"a"*64)["selected"]}


def copy_historical_fixture(root):
    for name in catalog.COORDINATOR_ADMISSION_REQUIRED:
        path=root/name;path.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,path)
    # The older cohort intentionally does not accept the later original-group
    # barrel addition. Exercise its recognized historical shape in this fixture;
    # the real current barrel must retain its conservative fallback.
    path=root/"modules/application/ports/headless-automation/index.ts"
    added='export type {OriginalModelSettlementWitness, OriginalModelSettlementGroupPort} from "./original-model-settlement.port";\n'
    text=path.read_text(encoding="utf-8");assert text.count(added)==1
    path.write_text(text.replace(added,""),encoding="utf-8")


class DurableCoordinatorRoutingTests(unittest.TestCase):
    def test_original_task_controls_reuse_complete_coordinator_checks_and_exact_source_guards(self):
        scope=list(catalog.ORIGINAL_TASK_CONTROL_SCOPE);checks=selected(scope)
        self.assertEqual(set(checks),{*REQUIRED,"control-plane","headless-durable-coordinator-unit","headless-durable-coordinator-types"})
        self.assertIn(CONTROLLER,checks["control-plane"]["argv"])
        self.assertEqual(checks["headless-durable-coordinator-unit"]["argv"][-6:],list(catalog.COORDINATOR_ADMISSION_TESTS))
        self.assertTrue(set(catalog.ORIGINAL_TASK_CONTROL_CODE)<=set(checks["headless-durable-coordinator-types"]["argv"]))
        self.assertEqual(set(catalog.ORIGINAL_TASK_CONTROL_CODE),set(catalog.ORIGINAL_TASK_CONTROL_GUARDS))
        for name,(expected,replacements) in catalog.ORIGINAL_TASK_CONTROL_GUARDS.items():
            self.assertEqual(replacements,())
            self.assertEqual(hashlib.sha256((ROOT/name).read_text(encoding="utf-8").replace("\r\n","\n").encode("utf-8")).hexdigest(),expected)

    def test_partial_mixed_or_explicit_generic_original_task_controls_keep_normal_coverage(self):
        scope=list(catalog.ORIGINAL_TASK_CONTROL_SCOPE)
        for paths,required in [(scope[:-1],REQUIRED),(scope+["apps/server/src/server.ts"],REQUIRED),
                               (scope,REQUIRED+["focused-tests"]),(scope,REQUIRED+["control-plane"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(paths,required)["control-plane"]["argv"])

    def test_original_task_controls_require_every_source_and_known_support_batch(self):
        parent=ROOT/".local-codex/t";parent.mkdir(parents=True,exist_ok=True)
        scope=list(catalog.ORIGINAL_TASK_CONTROL_SCOPE)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root=Path(directory);self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            required=tuple(dict.fromkeys((*catalog.COORDINATOR_ADMISSION_REQUIRED,*scope)))
            for name in required:
                path=root/name;path.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,path)
            self.assertIn(CONTROLLER,selected(scope,root=root)["control-plane"]["argv"])
            for name in catalog.ORIGINAL_TASK_CONTROL_CODE:
                path=root/name;original=path.read_bytes();path.write_bytes(original+b"\n// unexpected change\n")
                try:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(scope,root=root)["control-plane"]["argv"],name)
                finally:path.write_bytes(original)
            for name in dict.fromkeys((*scope,*(required[at] for at in range(0,len(required),16)),required[-1])):
                path=root/name;original=path.read_bytes();path.unlink()
                try:
                    for as_directory in (False,True):
                        if as_directory:path.mkdir()
                        try:
                            try:checks=selected(scope,root=root)
                            except OSError:checks=None
                            if checks is not None:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",checks["control-plane"]["argv"],name)
                        finally:
                            if as_directory:path.rmdir()
                finally:path.write_bytes(original)

    def test_commands_preserve_original_components_native_state_and_transactions(self):
        parent=ROOT/".local-codex/t";parent.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root=Path(directory);copy_historical_fixture(root);checks=selected(root=root)
        self.assertEqual(set(checks),{*REQUIRED,"control-plane","headless-durable-coordinator-unit","headless-durable-coordinator-types"})
        self.assertEqual(checks["headless-durable-coordinator-unit"]["argv"],["node","--import","tsx","--test","--test-concurrency=1","--",*catalog.COORDINATOR_ADMISSION_TESTS])
        self.assertEqual(len(catalog.COORDINATOR_ADMISSION_TESTS),6)
        self.assertTrue(set(catalog.DURABLE_ADMISSION_TESTS)<=set(catalog.COORDINATOR_ADMISSION_TESTS))
        for name in catalog.COORDINATOR_ADMISSION_TYPES:self.assertIn(name,checks["headless-durable-coordinator-types"]["argv"])
        self.assertIn("--strict",checks["headless-durable-coordinator-types"]["argv"])
        for name in [CONTROLLER,"dev-tools.helpers.tests.test_control_plane_durable_automation_admission","dev-tools.helpers.tests.test_control_plane_automation_admission"]:
            self.assertIn(name,checks["control-plane"]["argv"])

    def test_partial_mixed_broad_or_changed_original_barrel_retains_normal_controller(self):
        scope=list(catalog.COORDINATOR_ADMISSION_SCOPE)
        for paths,required in [(scope[:-1],REQUIRED),(scope+["modules/hosts/server/composition/composeServerHost.ts"],REQUIRED),
                               (scope,REQUIRED+["control-plane"]),(scope,REQUIRED+["focused-tests"]),(scope,REQUIRED+["evaluation"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(paths,required)["control-plane"]["argv"])
        with mock.patch.object(catalog,"_asset_bridge_only",return_value=False):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected()["control-plane"]["argv"])

    def test_every_support_batch_regular_file_and_exact_barrel_reversal_is_required(self):
        parent=ROOT/".local-codex/t";parent.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root=Path(directory);self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            copy_historical_fixture(root)
            self.assertIn(CONTROLLER,selected(root=root)["control-plane"]["argv"])
            for offset in (*range(0,len(catalog.COORDINATOR_ADMISSION_REQUIRED),16),len(catalog.COORDINATOR_ADMISSION_REQUIRED)-1):
                path=root/catalog.COORDINATOR_ADMISSION_REQUIRED[offset];original=path.read_bytes();path.unlink()
                try:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(root=root)["control-plane"]["argv"])
                finally:path.write_bytes(original)
            path=root/catalog.COORDINATOR_ADMISSION_REQUIRED[-1];original=path.read_bytes();path.unlink();path.mkdir()
            try:
                try:checks=selected(root=root)
                except OSError:checks=None
                if checks is not None:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",checks["control-plane"]["argv"])
            finally:path.rmdir();path.write_bytes(original)
            for name in catalog.COORDINATOR_ADMISSION_GUARDS:
                path=root/name;original=path.read_bytes();path.write_bytes(original+b"\n")
                try:self.assertFalse(catalog._asset_bridge_only(root,list(catalog.COORDINATOR_ADMISSION_SCOPE),catalog.COORDINATOR_ADMISSION_GUARDS))
                finally:path.write_bytes(original)

    def test_previous_durable_component_guard_requires_all_reviewed_port_additions(self):
        self.assertTrue(catalog._asset_bridge_only(ROOT,list(catalog.DURABLE_ADMISSION_SCOPE),catalog.DURABLE_ADMISSION_GUARDS))
        required="modules/application/ports/headless-automation/durable-automation-admission.port.ts"
        self.assertIn(required,catalog.DURABLE_ADMISSION_REQUIRED)
        replacements=next(iter(catalog.DURABLE_ADMISSION_GUARDS.values()))[1]
        self.assertEqual(len(replacements),3)
        self.assertTrue(any('from "./durable-automation-admission.port"' in new for new,_ in replacements))
        self.assertTrue(any('from "./original-model-settlement.port"' in new for new,_ in replacements))

    def test_current_legacy_barrel_keeps_fallback_and_exact_retirement_delta_is_focused(self):
        self.assertFalse(catalog._asset_bridge_only(ROOT,list(catalog.COORDINATOR_ADMISSION_SCOPE),catalog.COORDINATOR_ADMISSION_GUARDS))
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected()["control-plane"]["argv"])
        scope=list(catalog.ORIGINAL_DURABLE_RETIREMENT_SCOPE);checks=selected(scope)
        self.assertEqual(len(scope),13)
        self.assertEqual(set(checks),{*REQUIRED,"control-plane","headless-durable-coordinator-unit","headless-durable-coordinator-types"})
        for name in scope:
            if name.endswith(".ts"):self.assertIn(name,checks["headless-durable-coordinator-types"]["argv"])
        for paths,required in [(scope[:-1],REQUIRED),(scope+["apps/server/src/server.ts"],REQUIRED),(scope,REQUIRED+["focused-tests"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(paths,required)["control-plane"]["argv"])

    def test_retirement_delta_requires_each_regular_support_source(self):
        parent=ROOT/".local-codex/t";parent.mkdir(parents=True,exist_ok=True)
        scope=list(catalog.ORIGINAL_DURABLE_RETIREMENT_SCOPE)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root=Path(directory);self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in dict.fromkeys((*catalog.COORDINATOR_ADMISSION_REQUIRED,*scope)):
                path=root/name;path.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,path)
            self.assertIn(CONTROLLER,selected(scope,root=root)["control-plane"]["argv"])
            for name in scope:
                path=root/name;original=path.read_bytes();path.unlink()
                try:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(scope,root=root)["control-plane"]["argv"])
                finally:path.write_bytes(original)
            path=root/scope[-1];original=path.read_bytes();path.unlink();path.mkdir()
            try:
                try:checks=selected(scope,root=root)
                except OSError:checks=None
                if checks is not None:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",checks["control-plane"]["argv"])
            finally:path.rmdir();path.write_bytes(original)


if __name__=="__main__":unittest.main()
