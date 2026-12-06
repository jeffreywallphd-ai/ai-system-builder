"""Fixed private OpenAI protocol cohort, never a live-provider qualification."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
ROOT=Path(__file__).resolve().parents[3]
REQUIRED=["documentation","agent-support","architecture"]
CONTROLLER="dev-tools.helpers.tests.test_control_plane_openai_frontier_adapter"


def selected(paths=None,required=REQUIRED,root=ROOT):
    return {r["id"]:r for r in catalog.plan(root,list(catalog.OPENAI_FRONTIER_SCOPE if paths is None else paths),required,"a"*64)["selected"]}


class OpenAIFrontierRoutingTests(unittest.TestCase):
    def test_fixed_synthetic_streams_keep_original_credential_broker_and_settings_tests(self):
        checks=selected()
        self.assertEqual(set(checks),{*REQUIRED,"control-plane","headless-openai-frontier-unit","headless-openai-frontier-types"})
        self.assertEqual(checks["headless-openai-frontier-unit"]["argv"],["node","--import","tsx","--test","--test-concurrency=1","--",*catalog.OPENAI_FRONTIER_TESTS])
        self.assertEqual(len(catalog.OPENAI_FRONTIER_TESTS),5)
        for name in catalog.OPENAI_FRONTIER_TYPES:self.assertIn(name,checks["headless-openai-frontier-types"]["argv"])
        self.assertIn("--strict",checks["headless-openai-frontier-types"]["argv"])
        argv=checks["headless-openai-frontier-types"]["argv"]
        self.assertEqual(argv[argv.index("--module")+1],"NodeNext")
        self.assertEqual(argv[argv.index("--moduleResolution")+1],"NodeNext")
        self.assertIn(CONTROLLER,checks["control-plane"]["argv"])
        self.assertTrue(all("native" not in name and "journey" not in name for name in catalog.OPENAI_FRONTIER_TESTS))

    def test_unknown_partial_mixed_and_explicit_broad_requests_preserve_full_controller(self):
        scope=list(catalog.OPENAI_FRONTIER_SCOPE)
        for paths,required in [(scope[:-1],REQUIRED),(scope+["modules/hosts/server/composition/composeServerHost.ts"],REQUIRED),
                               (scope,REQUIRED+["control-plane"]),(scope,REQUIRED+["focused-tests"]),(scope,REQUIRED+["evaluation"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(paths,required)["control-plane"]["argv"])

    def test_all_support_batches_and_regular_files_are_required(self):
        parent=ROOT/".local-codex/t";parent.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root=Path(directory);self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.OPENAI_FRONTIER_REQUIRED:
                path=root/name;path.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,path)
            self.assertIn(CONTROLLER,selected(root=root)["control-plane"]["argv"])
            for offset in (*range(0,len(catalog.OPENAI_FRONTIER_REQUIRED),16),len(catalog.OPENAI_FRONTIER_REQUIRED)-1):
                path=root/catalog.OPENAI_FRONTIER_REQUIRED[offset];original=path.read_bytes();path.unlink()
                try:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(root=root)["control-plane"]["argv"])
                finally:path.write_bytes(original)
            path=root/catalog.OPENAI_FRONTIER_REQUIRED[-1];original=path.read_bytes();path.unlink();path.mkdir()
            try:
                try:checks=selected(root=root)
                except OSError:checks=None
                if checks is not None:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",checks["control-plane"]["argv"])
            finally:path.rmdir();path.write_bytes(original)


if __name__=="__main__":unittest.main()
