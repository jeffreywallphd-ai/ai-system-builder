"""Original normal invocation checks remain scoped and source-complete."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
ROOT=Path(__file__).resolve().parents[3]
REQUIRED=["documentation","agent-support","architecture"]
CONTROLLER="dev-tools.helpers.tests.test_control_plane_ordinary_training_admission"


def selected(paths=None,required=REQUIRED,root=ROOT):
    return {r["id"]:r for r in catalog.plan(root,list(catalog.ORDINARY_TRAINING_ADMISSION_SCOPE if paths is None else paths),required,"a"*64)["selected"]}


class OrdinaryTrainingAdmissionRoutingTests(unittest.TestCase):
    def test_exact_delta_covers_normal_default_desktop_and_original_background_owners(self):
        checks=selected()
        self.assertEqual(set(checks),{*REQUIRED,"control-plane","ordinary-training-admission-node","ordinary-training-admission-types"})
        self.assertEqual(len(catalog.ORDINARY_TRAINING_ADMISSION_SCOPE),15)
        self.assertEqual(len(catalog.ORDINARY_TRAINING_ADMISSION_NODE_TESTS),9)
        self.assertEqual(catalog.PUBLISHED_FORM_CHECKS["ordinary-training-admission-node"]["automatic_required_files"],catalog.ORDINARY_TRAINING_ADMISSION_SCOPE)
        self.assertIn(CONTROLLER,checks["control-plane"]["argv"])
        for name in catalog.ORDINARY_TRAINING_ADMISSION_NODE_TESTS:self.assertIn(name,checks["ordinary-training-admission-node"]["argv"])
        for name in catalog.ORDINARY_TRAINING_ADMISSION_SCOPE:
            if name.endswith(".ts"):self.assertIn(name,checks["ordinary-training-admission-types"]["argv"])
        self.assertIn("--strict",checks["ordinary-training-admission-types"]["argv"])
        self.assertEqual(len(catalog.NORMAL_TRAINING_INVOCATION_RUNTIME_ONLY),1)
        legacy=catalog.NORMAL_TRAINING_INVOCATION_RUNTIME_ONLY[0]
        self.assertIn(legacy,checks["ordinary-training-admission-node"]["argv"])
        self.assertNotIn(legacy,checks["ordinary-training-admission-types"]["argv"])
        for name in ("modules/hosts/desktop/composition/composeDesktopModelValidation.ts","modules/hosts/desktop/composition/composeDesktopModelFeature.ts"):
            self.assertIn(name,checks["ordinary-training-admission-types"]["argv"])
            self.assertIn(name,catalog.ORDINARY_TRAINING_ADMISSION_REQUIRED)

    def test_partial_mixed_and_explicit_broad_changes_retain_normal_controller(self):
        scope=list(catalog.ORDINARY_TRAINING_ADMISSION_SCOPE)
        for paths,required in [(scope[:-1],REQUIRED),(scope+["apps/server/src/server.ts"],REQUIRED),
                               (scope,REQUIRED+["control-plane"]),(scope,REQUIRED+["focused-tests"]),(scope,REQUIRED+["evaluation"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(paths,required)["control-plane"]["argv"])

    def test_complete_regular_support_sources_are_required(self):
        parent=ROOT/".local-codex/t";parent.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root=Path(directory);self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.ORDINARY_TRAINING_ADMISSION_REQUIRED:
                path=root/name;path.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,path)
            self.assertIn(CONTROLLER,selected(root=root)["control-plane"]["argv"])
            names=list(dict.fromkeys((*catalog.ORDINARY_TRAINING_ADMISSION_SCOPE,
                *(catalog.ORDINARY_TRAINING_ADMISSION_REQUIRED[i] for i in range(0,len(catalog.ORDINARY_TRAINING_ADMISSION_REQUIRED),16)),
                catalog.ORDINARY_TRAINING_ADMISSION_REQUIRED[-1])))
            for name in names:
                path=root/name;original=path.read_bytes();path.unlink()
                try:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(root=root)["control-plane"]["argv"])
                finally:path.write_bytes(original)
            path=root/catalog.ORDINARY_TRAINING_ADMISSION_REQUIRED[-1];original=path.read_bytes();path.unlink();path.mkdir()
            try:
                try:checks=selected(root=root)
                except OSError:checks=None
                if checks is not None:self.assertIn("dev-tools/helpers/run_control_plane_tests.py",checks["control-plane"]["argv"])
            finally:path.rmdir();path.write_bytes(original)


if __name__=="__main__":unittest.main()
