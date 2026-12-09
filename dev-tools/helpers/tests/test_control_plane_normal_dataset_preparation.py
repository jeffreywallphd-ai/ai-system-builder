"""Normal Dataset routing retains complete feature, compatibility and metadata checks."""
from pathlib import Path
import json
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from control_plane.common import digest
from control_plane.contracts import ControlError
from control_plane.supporting_work import load_support_registry

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_normal_dataset_preparation"
CHECKS = {"normal-dataset-preparation-" + suffix for suffix in ("node", "types", "python", "server-build", "desktop-types")}


def selected(paths=None, required=GATES, root=ROOT):
    paths = list(catalog.NORMAL_DATASET_PREPARATION_SCOPE if paths is None else paths)
    return {row["id"]: row for row in catalog.plan(root, paths, required, "a" * 64)["selected"]}


class NormalDatasetPreparationRoutingTests(unittest.TestCase):
    def test_whole_related_families_hosts_and_builds(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", *CHECKS})
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        self.assertIn("dev-tools.helpers.tests.test_control_plane_supporting_work", checks["control-plane"]["argv"])
        self.assertEqual(checks["normal-dataset-preparation-node"]["argv"][-len(catalog.NORMAL_DATASET_PREPARATION_NODE):], list(catalog.NORMAL_DATASET_PREPARATION_NODE))
        for fragment in ("original-dataset-preparation-invocation", "ordinary-dataset-preparation-admission", "desktop-original-dataset", "managed-original-dataset",
                         "ordinary-context-generation-admission", "ordinary-image-generation-admission", "ordinary-training-automation",
                         "prepare-training-dataset-local-admission", "register-dataset-preparation-ipc", "register-dataset-preparation-api-routes"):
            self.assertTrue(any(fragment in arg for arg in checks["normal-dataset-preparation-node"]["argv"]), fragment)
        self.assertIn("--strict", checks["normal-dataset-preparation-types"]["argv"])
        self.assertIn("apps/server/tsconfig.json", checks["normal-dataset-preparation-server-build"]["argv"])
        self.assertIn("apps/desktop/tsconfig.desktop.json", checks["normal-dataset-preparation-desktop-types"]["argv"])
        self.assertIn("modules.adapters.runtime.python.worker.tests.test_original_dataset_task", checks["normal-dataset-preparation-python"]["argv"])
        self.assertIn("modules.adapters.runtime.python.worker.tests.test_dataset_generation_source", checks["normal-dataset-preparation-python"]["argv"])

    def test_partial_mixed_or_broad_requests_keep_standard_controller(self):
        scope = list(catalog.NORMAL_DATASET_PREPARATION_SCOPE)
        for paths, gates in [(scope[:-1], GATES), (scope + ["apps/server/src/server.ts"], GATES),
                             (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, gates)["control-plane"]["argv"])

    def test_exact_reversible_cross_feature_and_historical_metadata_guards(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.NORMAL_DATASET_PREPARATION_REQUIRED:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, path)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for name in catalog.NORMAL_DATASET_PREPARATION_GUARDS:
                path = root / name
                original = path.read_bytes()
                try:
                    path.write_bytes(original + b"\n# unrelated change\n" if name.endswith(".py") else original + b"\n// unrelated change\n")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"])
                finally:
                    path.write_bytes(original)
            rules = catalog.NORMAL_DATASET_PREPARATION_METADATA
            for name in (rules["part"], rules["root"], rules["plain"]):
                path = root / name
                original = path.read_bytes()
                value = json.loads(original)
                if name == rules["part"]:
                    value["links"][0]["scope"] += " Changed historical scope."
                elif name == rules["root"]:
                    value["agent_only_roadmaps"] = []
                else:
                    value["support"][-1]["user_description"]["sentences"].append("Changed declaration.")
                try:
                    path.write_text(json.dumps(value), encoding="utf-8")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"])
                finally:
                    path.write_bytes(original)
            missing = list(catalog.NORMAL_DATASET_PREPARATION_SCOPE) + list(catalog.NORMAL_DATASET_PREPARATION_REQUIRED[::16])
            for name in dict.fromkeys(missing):
                path = root / name
                original = path.read_bytes()
                path.unlink()
                try:
                    try:
                        checks = selected(root=root)
                    except (ControlError, OSError):
                        checks = None
                    if checks is not None:
                        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
                finally:
                    path.write_bytes(original)
            path = root / "dev-tools/helpers/tests/test_control_plane_focused.py"
            original = path.read_bytes()
            path.unlink()
            path.mkdir()
            try:
                try:
                    checks = selected(root=root)
                except OSError:
                    checks = None
                if checks is not None:
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
            finally:
                path.rmdir()
                path.write_bytes(original)

    def test_portable_component_support_is_bounded_plain_and_never_parent_qualification(self):
        rules = catalog.NORMAL_DATASET_PREPARATION_METADATA
        registry = load_support_registry(ROOT)
        rows = [row for row in registry["links"] if row["work_id"] in rules["work_ids"]]
        self.assertEqual(len(rows), 12)
        self.assertEqual(digest(rows), rules["new_rows_digest"])
        self.assertTrue(all(row["roadmap_id"] == "headless-skills-ui-takeover" and row["increment_id"] == "in-app-frontier-assistant" for row in rows))
        self.assertTrue(all(row["limitations"] and row["work_criteria"] and "qualification" not in row for row in rows))
        plain = json.loads((ROOT / rules["plain"]).read_text(encoding="utf-8"))["support"]
        copies = {(row["kind"], row["source_text_sha256"]): row["user_description"] for row in plain}
        for key in rules["plain_keys"]:
            self.assertEqual(copies[key]["owner"], "agent")
            self.assertTrue(copies[key]["sentences"])


if __name__ == "__main__":
    unittest.main()
