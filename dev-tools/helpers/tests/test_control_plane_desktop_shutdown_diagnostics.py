"""Narrow only the complete guarded Desktop shutdown diagnostic component."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
CHECKS = {*GATES, "control-plane", "desktop-shutdown-diagnostics-node",
          "desktop-shutdown-diagnostics-vitest", "desktop-shutdown-diagnostics-types"}


def selected(root=ROOT, paths=None, required=GATES):
    return {row["id"]: row for row in catalog.plan(root,
        list(catalog.DESKTOP_SHUTDOWN_DIAGNOSTICS_SCOPE if paths is None else paths), list(required), "a" * 64)["selected"]}


class DesktopShutdownDiagnosticsRoutingTests(unittest.TestCase):
    def test_exact_scope_retains_original_whole_files_strict_roots_and_caps(self):
        checks = selected()
        self.assertEqual(set(checks), CHECKS)
        self.assertEqual(checks["desktop-shutdown-diagnostics-node"]["argv"][-1], catalog.DESKTOP_SHUTDOWN_DIAGNOSTICS_SCOPE[3])
        self.assertEqual(checks["desktop-shutdown-diagnostics-vitest"]["argv"][-1], catalog.DESKTOP_SHUTDOWN_DIAGNOSTICS_SCOPE[1])
        self.assertIn("dev-tools/helpers/run_vitest_checks.mjs", checks["desktop-shutdown-diagnostics-vitest"]["argv"])
        for name in catalog.DESKTOP_SHUTDOWN_DIAGNOSTICS_SCOPE[:5]:
            self.assertIn(name, checks["desktop-shutdown-diagnostics-types"]["argv"])
        self.assertEqual([checks[name]["timeout"] for name in
            ("desktop-shutdown-diagnostics-node", "desktop-shutdown-diagnostics-vitest", "desktop-shutdown-diagnostics-types")], [120, 180, 180])
        self.assertFalse(any("packaged" in name or name.startswith("completion-") for name in checks))

    def test_partial_duplicate_unknown_or_explicit_generic_does_not_narrow(self):
        scope = list(catalog.DESKTOP_SHUTDOWN_DIAGNOSTICS_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + [scope[0]], GATES),
                (scope + ["modules/hosts/server/composition/composeServerHost.ts"], GATES),
                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(paths=len(paths), required=required):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_common_metadata_alone_selects_no_component_or_installed_check(self):
        for name in ("dev-tools/README.md", "docs/diagnostics/ai-development-control-plane.md", "dev-tools/helpers/control_plane/catalog.py"):
            with self.subTest(path=name):
                checks = selected(paths=[name])
                self.assertNotIn("desktop-shutdown-diagnostics-node", checks)
                self.assertNotIn("desktop-assistant-journey-packaged", checks)

    def test_every_guard_and_regular_support_is_required(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="shutdown-diagnostics-", dir=parent) as directory:
            copy = Path(directory)
            for name in catalog.DESKTOP_SHUTDOWN_DIAGNOSTICS_REQUIRED:
                target = copy / name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, target)
            self.assertEqual(set(selected(copy)), CHECKS)
            for name in catalog.DESKTOP_SHUTDOWN_DIAGNOSTICS_GUARDS:
                target = copy / name
                original = target.read_bytes()
                target.write_bytes(original + b"\n// source changed\n")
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
