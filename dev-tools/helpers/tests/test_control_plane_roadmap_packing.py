"""Complete bounded-record verification retains conservative routing fallbacks."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from control_plane.contracts import ControlError
import test_control_plane_roadmap_storage as storage_consumers
import test_roadmap_storage as portable_storage

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "roadmap", "roadmap-storage-node"]
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_roadmap_packing"

def selected(root=ROOT, paths=None, required=GATES):
    return {check["id"]: check for check in catalog.plan(root,
        list(catalog.ROADMAP_RECORD_PACKING_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}

class RoadmapPackingRoutingTests(unittest.TestCase):
    def test_complete_packing_scope_runs_codec_both_consumers_and_canonical_engine(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane"})
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        self.assertIn("dev-tools/scripts/qualification/tests/roadmap-record-storage.unit.test.mjs", checks["roadmap-storage-node"]["argv"])
        self.assertIn("dev-tools/scripts/qualification/tests/roadmap-record-storage.unit.test.mjs", catalog.ROADMAP_RECORD_PACKING_SCOPE)
        self.assertEqual(set(catalog.ROADMAP_RECORD_PACKING_GUARDS), {
            "skills/manage-implementation-roadmaps/scripts/roadmap_storage.py",
            "skills/manage-implementation-roadmaps/scripts/roadmap.py",
            "dev-tools/helpers/control_plane/roadmap_state.py",
            "dev-tools/scripts/qualification/roadmap-record-storage.mjs",
            "dev-tools/scripts/qualification/functionality-qualification-core.mjs"})
        self.assertIn("skills/manage-implementation-roadmaps/tests/test_state_publication_bounds.py", catalog.ROADMAP_RECORD_PACKING_REQUIRED)
        self.assertIn("dev-tools/helpers/control_plane/roadmap_state.py", catalog.ROADMAP_RECORD_PACKING_SCOPE)

    def test_partial_mixed_or_explicit_generic_work_cannot_narrow(self):
        scope = list(catalog.ROADMAP_RECORD_PACKING_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + ["README.md"], GATES),
                                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_unrelated_codec_changes_and_missing_or_nonregular_support_cannot_narrow(self):
        parent = ROOT / ".local-codex/t"; parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory); self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.ROADMAP_RECORD_PACKING_REQUIRED:
                path = root / name; path.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(ROOT / name, path)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for name in catalog.ROADMAP_RECORD_PACKING_GUARDS:
                path = root / name; original = path.read_bytes()
                try:
                    path.write_bytes(original + b"\n# unrelated reader change\n")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"], name)
                finally: path.write_bytes(original)
            for name in catalog.ROADMAP_RECORD_PACKING_REQUIRED:
                path = root / name; original = path.read_bytes(); path.unlink()
                try:
                    for directory_instead in (False, True):
                        if directory_instead: path.mkdir()
                        try:
                            try: checks = selected(root=root)
                            except (ControlError, OSError): checks = None
                            if checks is not None: self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"], name)
                        finally:
                            if directory_instead: path.rmdir()
                finally: path.write_bytes(original)

def load_tests(loader, tests, pattern):
    tests.addTests(loader.loadTestsFromModule(storage_consumers))
    tests.addTests(loader.loadTestsFromModule(portable_storage))
    return tests

if __name__ == "__main__": unittest.main()
