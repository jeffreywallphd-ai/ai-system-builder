"""Model cancellation keeps original owners and separate native proof."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
FEATURE = {"model-cancellation-node", "model-cancellation-owners", "model-cancellation-types", "model-cancellation-server-build"}
CHECKS = {*GATES, "control-plane", *FEATURE}


def selected(root=ROOT, paths=None, required=GATES):
    return {row["id"]: row for row in catalog.plan(root,
        list(catalog.MODEL_CANCELLATION_SCOPE if paths is None else paths), list(required), "a" * 64)["selected"]}


class ModelCancellationRoutingTests(unittest.TestCase):
    def test_exact_scope_retains_whole_original_owners_types_server_build_and_bounds(self):
        checks = selected()
        self.assertEqual(set(checks), CHECKS)
        self.assertEqual(set(selected(paths=list(catalog.MODEL_CANCELLATION_CORRECTION_SCOPE))), CHECKS)
        for name in catalog.MODEL_CANCELLATION_NODE_TESTS:
            self.assertIn(name, checks["model-cancellation-node"]["argv"])
            self.assertIn(name, checks["model-cancellation-types"]["argv"])
        for name in catalog.MODEL_CANCELLATION_OWNER_TESTS:
            self.assertIn(name, checks["model-cancellation-owners"]["argv"])
            self.assertIn(name, checks["model-cancellation-types"]["argv"])
        for name in catalog.MODEL_CANCELLATION_SCOPE[:4]:
            self.assertIn(name, checks["model-cancellation-types"]["argv"])
        self.assertEqual(checks["model-cancellation-server-build"]["argv"][1:],
            ["node_modules/typescript/bin/tsc", "-p", "apps/server/tsconfig.json"])
        self.assertEqual([checks[name]["timeout"] for name in ("model-cancellation-node", "model-cancellation-owners", "model-cancellation-types", "model-cancellation-server-build")], [120, 240, 180, 180])
        self.assertFalse(any("packaged" in name or name.startswith("completion-") for name in checks))

    def test_partial_unknown_duplicate_and_explicit_generic_scopes_do_not_narrow(self):
        scope = list(catalog.MODEL_CANCELLATION_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + [scope[0]], GATES),
            (scope + ["modules/hosts/server/composition/composeServerHost.ts"], GATES),
            (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(paths=len(paths), required=required):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_metadata_only_does_not_select_managed_runtime_or_installed_host_checks(self):
        for path in ("dev-tools/helpers/control_plane/catalog.py", "dev-tools/README.md", "docs/diagnostics/ai-development-control-plane.md"):
            checks = selected(paths=[path])
            self.assertNotIn("model-cancellation-owners", checks)
            self.assertNotIn("desktop-assistant-journey-packaged", checks)

    def test_every_guard_and_regular_support_remains_mandatory(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="model-cancellation-routing-", dir=parent) as folder:
            copy = Path(folder)
            for name in catalog.MODEL_CANCELLATION_REQUIRED:
                target = copy / name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, target)
            self.assertEqual(set(selected(copy)), CHECKS)
            for name in catalog.MODEL_CANCELLATION_GUARDS:
                target = copy / name
                raw = target.read_bytes()
                target.write_bytes(raw + b"\n// source drift\n")
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy, paths=list(catalog.MODEL_CANCELLATION_CORRECTION_SCOPE))["control-plane"]["argv"])
                target.write_bytes(raw)
            target = copy / "node_modules/typescript/bin/tsc"
            raw = target.read_bytes()
            target.unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
            target.mkdir()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
            target.rmdir()
            target.write_bytes(raw)
            self.assertEqual(set(selected(copy)), CHECKS)


if __name__ == "__main__":
    unittest.main()
