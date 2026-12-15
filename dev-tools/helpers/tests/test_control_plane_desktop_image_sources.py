"""Private original Desktop image-source checks retain complete support and fallback."""
from pathlib import Path
import os
import subprocess
import sys
import tempfile
import unittest
import hashlib
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from windows_subprocess import background_process_options

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
PROFILE = "headless-desktop-image-sources-unit"
CONTROLLER = "test_control_plane_desktop_image_sources."


def selected(paths=None, required=GATES, root=ROOT):
    return {row["id"]: row for row in catalog.plan(root,
        list(catalog.DESKTOP_IMAGE_SOURCES_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class DesktopImageSourcesTests(unittest.TestCase):
    def test_complete_scope_retains_original_approval_consumers_types_and_build(self):
        rows = selected()
        self.assertEqual(set(rows), catalog.DESKTOP_IMAGE_SOURCES_CHECKS)
        self.assertEqual(len(catalog.DESKTOP_IMAGE_SOURCES_SCOPE), 24)
        self.assertIn(CONTROLLER, rows["control-plane"]["argv"])
        self.assertIn("test_control_plane_focused.", rows["control-plane"]["argv"])
        self.assertLessEqual(len(catalog.PUBLISHED_FORM_CHECKS[PROFILE]["automatic_required_files"]), 16)
        for name in catalog.DESKTOP_IMAGE_SOURCES_NODE_TESTS: self.assertIn(name, rows[PROFILE]["argv"])
        for name in catalog.DESKTOP_IMAGE_SOURCES_VITEST_TESTS:
            self.assertIn(name, rows["headless-desktop-image-sources-vitest"]["argv"])
            self.assertNotIn(name, rows[PROFILE]["argv"])
        for name in catalog.DESKTOP_IMAGE_SOURCES_SCOPE[:6]: self.assertIn(name, rows["headless-desktop-image-sources-types"]["argv"])
        for name in catalog.IMAGE_TOOL_ACTIONS_TESTS: self.assertIn(name, rows["headless-image-tool-actions-unit"]["argv"])
        self.assertIn("apps/desktop/tsconfig.desktop.json", rows["headless-image-plan-approval-desktop-types"]["argv"])
        self.assertIn("apps/server/tsconfig.json", rows["headless-image-plan-approval-server-types"]["argv"])
        self.assertNotIn("focused-tests", rows)
        self.assertFalse(any("--test-name-pattern" in value or "test:all" in value for row in rows.values() for value in row["argv"]))

    def test_partial_unknown_duplicate_and_explicit_broader_scope_keeps_fallback(self):
        scope = list(catalog.DESKTOP_IMAGE_SOURCES_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + ["apps/server/src/server.ts"], GATES),
                (scope + [scope[0]], GATES), (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(paths=paths[-1], required=required):
                rows = selected(paths, required)
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", rows["control-plane"]["argv"])
                for identity in required: self.assertIn(identity, rows)

    def test_exact_successor_keeps_full_programs_and_requires_every_inherited_source(self):
        scope = list(catalog.DESKTOP_IMAGE_SOURCES_CORRECTION_SCOPE)
        guards=catalog.DESKTOP_IMAGE_SOURCES_ADOPTED_GUARDS
        current=catalog._asset_bridge_only(ROOT,list(guards),guards)
        checkout_rows=selected(scope)
        if set(checkout_rows)==catalog.DESKTOP_IMAGE_ASSISTANT_CHECKS:
            # Current complete connector programs may supersede the old slice;
            # they grant no inherited-source or historical correction pass.
            self.assertIn("headless-desktop-image-connector-unit",checkout_rows)
            for name in catalog.DESKTOP_IMAGE_SOURCES_NODE_TESTS:
                self.assertIn(name,checkout_rows[PROFILE]["argv"])
        elif current:
            self.assertEqual(set(checkout_rows), catalog.DESKTOP_IMAGE_SOURCES_CHECKS)
        else:
            # Legitimate later source work must invalidate the historical
            # successor. Never replace production guards to make it qualify.
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py",checkout_rows["control-plane"]["argv"])
        boundary = ROOT / ".local-codex/t"
        with tempfile.TemporaryDirectory(prefix="dis-adopt-", dir=boundary) as directory:
            root = Path(directory)
            for name in catalog.DESKTOP_IMAGE_SOURCES_REQUIRED:
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); target.write_bytes((ROOT / name).read_bytes())
            # A controlled, exact routing snapshot proves both the happy path
            # and every drift refusal without claiming that current source is
            # the old baseline. Restore the real immutable guard table afterward.
            fixture_guards={name:(hashlib.sha256((root/name).read_text(encoding="utf8").replace("\r\n","\n").encode()).hexdigest(),()) for name in guards}
            with patch.dict(guards,fixture_guards,clear=True):
                self.assertEqual(set(selected(scope, root=root)), catalog.DESKTOP_IMAGE_SOURCES_CHECKS)
                for name in guards:
                    target = root / name; raw = target.read_bytes(); target.write_bytes(raw + b"\n// changed source\n")
                    try: self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(scope, root=root)["control-plane"]["argv"], name)
                    finally: target.write_bytes(raw)
                for paths in (scope[:-1], scope + [scope[0]], scope + ["apps/server/src/server.ts"]):
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, root=root)["control-plane"]["argv"])
            self.assertTrue(root.resolve().is_relative_to(boundary.resolve()))

    def test_missing_nonregular_support_cannot_narrow_scope(self):
        boundary = ROOT / ".local-codex/t"
        with tempfile.TemporaryDirectory(prefix="dis-", dir=boundary) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(boundary.resolve()))
            for name in catalog.DESKTOP_IMAGE_SOURCES_REQUIRED:
                path = root / name; path.parent.mkdir(parents=True, exist_ok=True); path.write_text("// controlled routing fixture\n")
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for name in catalog.DESKTOP_IMAGE_SOURCES_REQUIRED:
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
        lines = output.splitlines(); failures = []
        for index, line in enumerate(lines):
            if line.strip().startswith("not ok") and len(failures) < 84:
                failures.extend(detail[:600] for detail in lines[index:index + 24])
        diagnostic = "\n".join(failures) + "\n" + output[-1200:] + result.stderr.decode("utf8", errors="replace")[-1200:]
        self.assertEqual(result.returncode, 0, diagnostic)
        self.assertIn(b"# fail 0", result.stdout)
        self.assertNotIn(b"# tests 0", result.stdout)

    def test_fixed_shutdown_vitest_program_really_executes(self):
        row = selected()["headless-desktop-image-sources-vitest"]
        result = subprocess.run(row["argv"], cwd=ROOT, env=dict(os.environ), capture_output=True, timeout=row["timeout"], **background_process_options())
        self.assertEqual(result.returncode, 0, (result.stdout + result.stderr).decode("utf8", errors="replace")[-6000:])
        self.assertIn(b"Test Files", result.stdout)
        self.assertIn(b"passed", result.stdout)


if __name__ == "__main__": unittest.main()
