"""Gemini protocol routing keeps every previous provider and lifecycle fixture."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
ROOT=Path(__file__).resolve().parents[3]
REQUIRED=["documentation","agent-support","architecture"]
CONTROLLER="dev-tools.helpers.tests.test_control_plane_gemini_frontier_adapter"


def selected(paths=None,required=REQUIRED,root=ROOT):
    return {r["id"]:r for r in catalog.plan(root,list(catalog.GEMINI_FRONTIER_SCOPE if paths is None else paths),required,"a"*64)["selected"]}


class GeminiFrontierRoutingTests(unittest.TestCase):
    def test_protocol_checks_keep_all_previous_provider_and_broker_fixtures(self):
        checks=selected()
        self.assertEqual(set(checks),{*REQUIRED,"control-plane","headless-gemini-frontier-unit","headless-gemini-frontier-types"})
        self.assertEqual(checks["headless-gemini-frontier-unit"]["argv"],["node","--import","tsx","--test","--test-concurrency=1","--",*catalog.GEMINI_FRONTIER_TESTS])
        self.assertEqual(len(catalog.GEMINI_FRONTIER_TESTS),8)
        self.assertTrue(set(catalog.ANTHROPIC_FRONTIER_TESTS)<=set(catalog.GEMINI_FRONTIER_TESTS))
        self.assertTrue(set(catalog.ANTHROPIC_FRONTIER_TYPES)<=set(catalog.GEMINI_FRONTIER_TYPES))
        argv=checks["headless-gemini-frontier-types"]["argv"]
        for name in catalog.GEMINI_FRONTIER_TYPES:self.assertIn(name,argv)
        self.assertIn("--strict",argv);self.assertEqual(argv[argv.index("--module")+1],"NodeNext")
        self.assertEqual(argv[argv.index("--moduleResolution")+1],"NodeNext")
        for controller in [CONTROLLER,"dev-tools.helpers.tests.test_control_plane_anthropic_frontier_adapter","dev-tools.helpers.tests.test_control_plane_openai_frontier_adapter"]:
            self.assertIn(controller,checks["control-plane"]["argv"])

    def test_partial_unknown_mixed_or_explicit_broad_request_preserves_full_controller(self):
        scope=list(catalog.GEMINI_FRONTIER_SCOPE)
        for paths,required in [(scope[:-1],REQUIRED),(scope+["modules/hosts/server/composition/composeServerHost.ts"],REQUIRED),
                               (scope,REQUIRED+["control-plane"]),(scope,REQUIRED+["focused-tests"]),(scope,REQUIRED+["evaluation"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(paths,required)["control-plane"]["argv"])

    def test_every_support_batch_and_regular_file_is_required(self):
        parent=ROOT/".local-codex/t";parent.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root=Path(directory);self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.GEMINI_FRONTIER_REQUIRED:
                path=root/name;path.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,path)
            self.assertIn(CONTROLLER,selected(root=root)["control-plane"]["argv"])
            for offset in (*range(0,len(catalog.GEMINI_FRONTIER_REQUIRED),16),len(catalog.GEMINI_FRONTIER_REQUIRED)-1):
                path=root/catalog.GEMINI_FRONTIER_REQUIRED[offset];original=path.read_bytes();path.unlink()
                try:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(root=root)["control-plane"]["argv"])
                finally:path.write_bytes(original)
            path=root/catalog.GEMINI_FRONTIER_REQUIRED[-1];original=path.read_bytes();path.unlink();path.mkdir()
            try:
                try:checks=selected(root=root)
                except OSError:checks=None
                if checks is not None:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",checks["control-plane"]["argv"])
            finally:path.rmdir();path.write_bytes(original)

    def test_older_cohorts_require_the_new_index_and_shared_matrix_dependency(self):
        for required in [catalog.OPENAI_FRONTIER_REQUIRED,catalog.ANTHROPIC_FRONTIER_REQUIRED]:
            self.assertIn("modules/adapters/model/frontier/createGeminiFrontierAssistantAdapter.ts",required)


if __name__=="__main__":unittest.main()
