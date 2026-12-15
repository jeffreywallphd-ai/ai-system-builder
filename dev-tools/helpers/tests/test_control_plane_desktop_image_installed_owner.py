"""Bounded original Desktop image producer checks preserve generic fallback."""
from pathlib import Path
import os
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from windows_subprocess import background_process_options

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
NORMAL = {"normal-image-generation-node", "normal-image-generation-types",
          "normal-image-generation-server-build", "normal-image-generation-desktop-types"}
PROFILE = "desktop-installed-image-owner-node"
CONTROLLER = "test_control_plane_desktop_image_installed_owner."


def selected(paths=None, required=GATES, root=ROOT):
    return {row["id"]: row for row in catalog.plan(root,
        list(catalog.DESKTOP_INSTALLED_IMAGE_OWNER_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class DesktopInstalledImageOwnerTests(unittest.TestCase):
    def test_complete_scope_keeps_whole_producer_original_consumers_and_integrated_types(self):
        rows = selected()
        self.assertEqual(set(rows), {*GATES, *NORMAL, PROFILE, "control-plane"})
        self.assertEqual(len(catalog.DESKTOP_INSTALLED_IMAGE_OWNER_SCOPE), 9)
        self.assertIn(CONTROLLER, rows["control-plane"]["argv"])
        self.assertIn("test_control_plane_normal_image_generation.", rows["control-plane"]["argv"])
        self.assertIn("test_control_plane_focused.", rows["control-plane"]["argv"])
        self.assertIn("test_control_plane_support_registry.", rows["control-plane"]["argv"])
        for path in catalog.DESKTOP_INSTALLED_IMAGE_OWNER_NODE_TESTS: self.assertIn(path, rows[PROFILE]["argv"])
        for path in catalog.NORMAL_IMAGE_GENERATION_NODE_TESTS: self.assertIn(path, rows["normal-image-generation-node"]["argv"])
        self.assertIn("apps/desktop/tsconfig.desktop.json", rows["normal-image-generation-desktop-types"]["argv"])
        self.assertIn("apps/server/tsconfig.json", rows["normal-image-generation-server-build"]["argv"])
        self.assertNotIn("focused-tests", rows)
        self.assertFalse(any("--test-name-pattern" in argument or "test:all" in argument for row in rows.values() for argument in row["argv"]))

    def test_partial_unknown_duplicate_and_explicit_broader_requests_keep_fallback(self):
        scope = list(catalog.DESKTOP_INSTALLED_IMAGE_OWNER_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + ["apps/server/src/server.ts"], GATES),
                (scope + [scope[0]], GATES), (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(paths=paths[-1], required=required):
                rows = selected(paths, required)
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", rows["control-plane"]["argv"])
                for identity in required: self.assertIn(identity, rows)

    def test_missing_or_nonregular_original_support_cannot_narrow(self):
        boundary = ROOT / ".local-codex/t"
        with tempfile.TemporaryDirectory(prefix="dii-", dir=boundary) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(boundary.resolve()))
            for name in catalog.DESKTOP_INSTALLED_IMAGE_OWNER_REQUIRED:
                path = root / name; path.parent.mkdir(parents=True, exist_ok=True); path.write_text("// controlled routing fixture\n")
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for name in catalog.DESKTOP_INSTALLED_IMAGE_OWNER_REQUIRED:
                path = root / name; path.unlink()
                try:
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"], name)
                    path.mkdir()
                    try:
                        try: rows = selected(root=root)
                        except OSError: rows = None
                        if rows is not None: self.assertIn("dev-tools/helpers/run_control_plane_tests.py", rows["control-plane"]["argv"], name)
                    finally: path.rmdir()
                finally: path.write_text("// controlled routing fixture\n")
            self.assertTrue(root.resolve().is_relative_to(boundary.resolve()))

    def test_fixed_whole_file_command_really_executes(self):
        row = selected()[PROFILE]
        environment = dict(os.environ); environment.pop("NODE_TEST_CONTEXT", None)
        result = subprocess.run(row["argv"], cwd=ROOT, env=environment, capture_output=True, timeout=row["timeout"], **background_process_options())
        output = result.stdout.decode("utf8", errors="replace")
        markers = []
        for line in output.splitlines():
            if line.strip().startswith(("not ok", "error:", "location:", "operator:", "at ")):
                markers.append(line if len(line) <= 600 else line[:200] + " ... " + line[-400:])
        diagnostic = "\n".join(markers[:24]) + "\n" + output[-1200:] + result.stderr.decode("utf8", errors="replace")[-1200:]
        self.assertEqual(result.returncode, 0, diagnostic)
        self.assertIn(b"# fail 0", result.stdout)
        self.assertNotIn(b"# tests 0", result.stdout)


if __name__ == "__main__": unittest.main()
