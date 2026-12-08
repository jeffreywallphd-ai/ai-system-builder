"""Exact assistant-loop routing preserves every consumed provider/ownership suite."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
ROOT=Path(__file__).resolve().parents[3]
REQUIRED=["documentation","agent-support","architecture"]
CONTROLLER="dev-tools.helpers.tests.test_control_plane_assistant_loop"


def selected(paths=None,required=REQUIRED,root=ROOT):
    return {r["id"]:r for r in catalog.plan(root,list(catalog.ASSISTANT_LOOP_SCOPE if paths is None else paths),required,"a"*64)["selected"]}


class AssistantLoopRoutingTests(unittest.TestCase):
    def test_loop_keeps_all_provider_and_original_durable_owner_regressions(self):
        checks=selected()
        self.assertEqual(set(checks),{*REQUIRED,"control-plane","headless-assistant-loop-unit","headless-assistant-loop-types"})
        self.assertEqual(checks["headless-assistant-loop-unit"]["argv"],["node","--import","tsx","--test","--test-concurrency=1","--",*catalog.ASSISTANT_LOOP_TESTS])
        self.assertEqual(len(catalog.ASSISTANT_LOOP_TESTS),15)
        for original in [catalog.GEMINI_FRONTIER_TESTS,catalog.COORDINATOR_ADMISSION_TESTS]:self.assertTrue(set(original)<=set(catalog.ASSISTANT_LOOP_TESTS))
        for original in [catalog.GEMINI_FRONTIER_TYPES,catalog.COORDINATOR_ADMISSION_TYPES]:self.assertTrue(set(original)<=set(catalog.ASSISTANT_LOOP_TYPES))
        argv=checks["headless-assistant-loop-types"]["argv"]
        for name in catalog.ASSISTANT_LOOP_TYPES:self.assertIn(name,argv)
        self.assertIn("--strict",argv);self.assertEqual(argv[argv.index("--module")+1],"NodeNext")
        self.assertEqual(argv[argv.index("--moduleResolution")+1],"NodeNext")
        for name in [CONTROLLER,"dev-tools.helpers.tests.test_control_plane_gemini_frontier_adapter","dev-tools.helpers.tests.test_control_plane_durable_automation_coordinator"]:
            self.assertIn(name,checks["control-plane"]["argv"])

    def test_partial_unknown_mixed_or_explicit_broad_request_preserves_full_controller(self):
        scope=list(catalog.ASSISTANT_LOOP_SCOPE)
        for paths,required in [(scope[:-1],REQUIRED),(scope+["modules/hosts/server/composition/composeServerHost.ts"],REQUIRED),
                               (scope,REQUIRED+["control-plane"]),(scope,REQUIRED+["focused-tests"]),(scope,REQUIRED+["evaluation"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(paths,required)["control-plane"]["argv"])

    def test_every_support_batch_and_regular_file_is_required(self):
        parent=ROOT/".local-codex/t";parent.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root=Path(directory);self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.ASSISTANT_LOOP_REQUIRED:
                path=root/name;path.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,path)
            self.assertIn(CONTROLLER,selected(root=root)["control-plane"]["argv"])
            for offset in (*range(0,len(catalog.ASSISTANT_LOOP_REQUIRED),16),len(catalog.ASSISTANT_LOOP_REQUIRED)-1):
                path=root/catalog.ASSISTANT_LOOP_REQUIRED[offset];original=path.read_bytes();path.unlink()
                try:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(root=root)["control-plane"]["argv"])
                finally:path.write_bytes(original)
            path=root/catalog.ASSISTANT_LOOP_REQUIRED[-1];original=path.read_bytes();path.unlink();path.mkdir()
            try:
                try:checks=selected(root=root)
                except OSError:checks=None
                if checks is not None:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",checks["control-plane"]["argv"])
            finally:path.rmdir();path.write_bytes(original)

    def test_previous_provider_cohorts_require_the_new_type_barrel_dependency(self):
        for required in [catalog.OPENAI_FRONTIER_REQUIRED,catalog.ANTHROPIC_FRONTIER_REQUIRED,catalog.GEMINI_FRONTIER_REQUIRED]:
            self.assertIn("modules/application/ports/frontier-assistant/frontier-assistant-session.port.ts",required)

    def test_original_retirement_delta_keeps_the_same_related_checks_and_full_support(self):
        scope=list(catalog.ASSISTANT_ORIGINAL_RETIREMENT_SCOPE);checks=selected(scope)
        self.assertEqual(len(scope),9)
        self.assertEqual(set(checks),{*REQUIRED,"control-plane","headless-assistant-loop-unit","headless-assistant-loop-types"})
        self.assertIn(CONTROLLER,checks["control-plane"]["argv"])
        for name in catalog.ASSISTANT_LOOP_TESTS:self.assertIn(name,checks["headless-assistant-loop-unit"]["argv"])
        for paths,required in [(scope[:-1],REQUIRED),(scope+["apps/server/src/server.ts"],REQUIRED),(scope,REQUIRED+["focused-tests"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(paths,required)["control-plane"]["argv"])
        parent=ROOT/".local-codex/t";parent.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root=Path(directory)
            for name in catalog.ASSISTANT_LOOP_REQUIRED:
                path=root/name;path.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,path)
            self.assertIn(CONTROLLER,selected(scope,root=root)["control-plane"]["argv"])
            for name in catalog.ORIGINAL_ASYNC_COMPLETION_REQUIRED:
                self.assertIn(name,catalog.COORDINATOR_ADMISSION_REQUIRED)
                path=root/name;original=path.read_bytes();path.unlink()
                try:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(scope,root=root)["control-plane"]["argv"])
                finally:path.write_bytes(original)


if __name__=="__main__":unittest.main()
