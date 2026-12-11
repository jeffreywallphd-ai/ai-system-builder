"""The System control correction uses exact sources and whole feature files."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
NODE_CHECKS = ["system-control-foreground-node", "system-control-foreground-test-node", "system-control-foreground-native-node"]
CHECKS = {*GATES, "control-plane", *NODE_CHECKS, "system-control-foreground-types"}


def selected(root=ROOT, paths=None, required=GATES):
    return {row["id"]: row for row in catalog.plan(root,
        list(catalog.SYSTEM_CONTROL_FOREGROUND_SCOPE if paths is None else paths), list(required), "a" * 64)["selected"]}


class SystemControlForegroundRoutingTests(unittest.TestCase):
    def test_complete_scope_runs_whole_original_files_and_strict_source_roots(self):
        checks = selected()
        self.assertEqual(set(checks), CHECKS)
        actual = []
        for identity in NODE_CHECKS:
            node = checks[identity]
            self.assertEqual(node["argv"][1:7], ["--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--"])
            self.assertEqual(node["timeout"], 360)
            actual.extend(node["argv"][7:])
        self.assertEqual(actual, list(catalog.SYSTEM_CONTROL_FOREGROUND_TESTS))
        self.assertEqual(len(catalog.SYSTEM_CONTROL_FOREGROUND_TESTS), 8)
        self.assertEqual(len(set(catalog.SYSTEM_CONTROL_FOREGROUND_TESTS)), 8)
        types = checks["system-control-foreground-types"]["argv"]
        self.assertIn("--strict", types)
        self.assertEqual(types[-4:], list(catalog.SYSTEM_CONTROL_FOREGROUND_SCOPE[:4]))
        self.assertFalse(any("packaged" in name or name.startswith("completion-") for name in checks))

    def test_partial_duplicate_foreign_or_explicit_generic_scope_keeps_generic_controller(self):
        scope = list(catalog.SYSTEM_CONTROL_FOREGROUND_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + [scope[0]], GATES),
                               (scope + ["modules/hosts/server/composition/composeServerHost.ts"], GATES),
                               (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(paths=len(paths), required=required):
                checks = selected(paths=paths, required=required)
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_shared_document_or_catalog_alone_does_not_select_the_component_program(self):
        for name in ("dev-tools/README.md", "docs/diagnostics/ai-development-control-plane.md", "dev-tools/helpers/control_plane/catalog.py"):
            with self.subTest(path=name):
                self.assertNotIn("system-control-foreground-node", selected(paths=[name]))

    def test_every_guard_and_support_file_is_required_before_narrowing(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="system-control-foreground-", dir=parent) as directory:
            copy = Path(directory)
            for name in catalog.SYSTEM_CONTROL_FOREGROUND_REQUIRED:
                target = copy / name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, target)
            self.assertEqual(set(selected(copy)), CHECKS)
            for name in catalog.SYSTEM_CONTROL_FOREGROUND_GUARDS:
                target = copy / name
                original = target.read_bytes()
                target.write_bytes(original + b"\n// source drift\n")
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
                target.write_bytes(original)
            support = copy / "modules/hosts/desktop/composition/tests/desktop-system-control-io.unit.test.ts"
            original = support.read_bytes()
            support.unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
            support.mkdir()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
            support.rmdir()
            support.write_bytes(original)
            self.assertEqual(set(selected(copy)), CHECKS)


if __name__ == "__main__":
    unittest.main()
