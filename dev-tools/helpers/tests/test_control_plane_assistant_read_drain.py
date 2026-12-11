"""Keep the original app-read shutdown fix in its exact related check scope."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
CHECKS = {*GATES, "control-plane", "assistant-read-drain-node", "assistant-read-drain-vitest", "assistant-read-drain-types"}


def selected(root=ROOT, paths=None, required=GATES):
    return {row["id"]: row for row in catalog.plan(root,
        list(catalog.ASSISTANT_READ_DRAIN_SCOPE if paths is None else paths), list(required), "a" * 64)["selected"]}


class AssistantReadDrainRoutingTests(unittest.TestCase):
    def test_exact_scope_keeps_original_whole_files_strict_roots_and_bounds(self):
        checks = selected()
        self.assertEqual(set(checks), CHECKS)
        for name in catalog.ASSISTANT_READ_DRAIN_NODE_TESTS:
            self.assertIn(name, checks["assistant-read-drain-node"]["argv"])
        for name in catalog.ASSISTANT_READ_DRAIN_VITEST_TESTS:
            self.assertIn(name, checks["assistant-read-drain-vitest"]["argv"])
        for name in (*catalog.ASSISTANT_READ_DRAIN_SCOPE[:4], *catalog.ASSISTANT_READ_DRAIN_NODE_TESTS,
                     *catalog.ASSISTANT_READ_DRAIN_VITEST_TESTS):
            self.assertIn(name, checks["assistant-read-drain-types"]["argv"])
        self.assertEqual([checks[name]["timeout"] for name in
            ("assistant-read-drain-node", "assistant-read-drain-vitest", "assistant-read-drain-types")], [120, 180, 180])
        self.assertFalse(any("packaged" in name or name.startswith("completion-") for name in checks))

    def test_partial_unknown_duplicate_and_explicit_generic_do_not_narrow(self):
        scope = list(catalog.ASSISTANT_READ_DRAIN_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + [scope[0]], GATES),
                (scope + ["modules/hosts/server/composition/composeServerHost.ts"], GATES),
                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(paths=len(paths), required=required):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_shared_metadata_alone_does_not_select_component_or_real_host(self):
        for name in ("dev-tools/helpers/control_plane/catalog.py", "dev-tools/README.md", "docs/diagnostics/ai-development-control-plane.md"):
            with self.subTest(path=name):
                self.assertNotIn("assistant-read-drain-vitest", selected(paths=[name]))
                self.assertNotIn("desktop-assistant-journey-packaged", selected(paths=[name]))

    def test_every_guard_and_regular_support_remains_mandatory(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="assistant-read-drain-", dir=parent) as folder:
            copy = Path(folder)
            for name in catalog.ASSISTANT_READ_DRAIN_REQUIRED:
                target = copy / name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, target)
            self.assertEqual(set(selected(copy)), CHECKS)
            for name in catalog.ASSISTANT_READ_DRAIN_GUARDS:
                target = copy / name
                original = target.read_bytes()
                target.write_bytes(original + b"\n// source drift\n")
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
                target.write_bytes(original)
            target = copy / "dev-tools/helpers/run_vitest_checks.mjs"
            original = target.read_bytes()
            target.unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
            target.mkdir()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
            target.rmdir()
            target.write_bytes(original)
            self.assertEqual(set(selected(copy)), CHECKS)


if __name__ == "__main__":
    unittest.main()
