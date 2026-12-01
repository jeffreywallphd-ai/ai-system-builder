"""Background visibility preserves process arguments, streams and lifecycle."""
from __future__ import annotations

import ast
import json
import os
from pathlib import Path
import subprocess
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

HELPERS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HELPERS))
import windows_subprocess as visibility


class BackgroundProcessVisibilityTests(unittest.TestCase):
    def test_windows_hides_console_and_inherited_startup_without_changing_original_flags(self):
        class Startup:
            def __init__(self): self.dwFlags = 8; self.wShowWindow = 3
        fake = SimpleNamespace(STARTUPINFO=Startup, STARTF_USESHOWWINDOW=1, SW_HIDE=0, CREATE_NO_WINDOW=0x08000000)
        with patch.object(visibility, "os", SimpleNamespace(name="nt")), patch.object(visibility, "subprocess", fake):
            for original in (None, 0, 0x200, 0x8000008):
                value = visibility.background_process_options(original)
                self.assertEqual(value["creationflags"], (original or 0) | 0x08000000)
                self.assertEqual(value["startupinfo"].dwFlags, 9)
                self.assertEqual(value["startupinfo"].wShowWindow, 0)
                self.assertEqual(set(value), {"creationflags", "startupinfo"})

    def test_posix_keeps_original_default_and_explicit_zero_without_windows_objects(self):
        with patch.object(visibility, "os", SimpleNamespace(name="posix")), patch.object(visibility, "subprocess", SimpleNamespace()):
            self.assertEqual(visibility.background_process_options(), {})
            self.assertEqual(visibility.background_process_options(0), {"creationflags": 0})
            self.assertEqual(visibility.background_process_options(inherit_standard_streams=True),
                             {"stdin": 0, "stdout": 1, "stderr": 2})

    def test_sync_child_keeps_stdout_stderr_nonzero_exit_and_argument_boundaries(self):
        command = [sys.executable, "-B", "-c", "import json,sys;print(json.dumps(sys.argv[1:]));print('synthetic failure',file=sys.stderr);sys.exit(7)", "one two", "literal;$value"]
        result = subprocess.run(command, capture_output=True, text=True, timeout=10,
                                **visibility.background_process_options())
        self.assertEqual(result.returncode, 7)
        self.assertEqual(json.loads(result.stdout), ["one two", "literal;$value"])
        self.assertEqual(result.stderr.strip(), "synthetic failure")

    def test_venv_parent_and_nested_python_keep_output_and_have_no_visible_console(self):
        child = r'''import ctypes,json,os
visible=False
if os.name=='nt':
 k=ctypes.WinDLL('kernel32');u=ctypes.WinDLL('user32')
 k.GetConsoleWindow.restype=ctypes.c_void_p;u.IsWindowVisible.argtypes=[ctypes.c_void_p]
 visible=bool(u.IsWindowVisible(k.GetConsoleWindow()))
print(json.dumps({'console_visible':visible,'value':'nested output'}))'''
        parent = "import subprocess,sys;result=subprocess.run([sys.executable,'-B','-c',sys.argv[1]],capture_output=True,text=True,timeout=10);print(result.stdout,end='');sys.exit(result.returncode)"
        process = subprocess.Popen([sys.executable, "-B", "-c", parent, child], stdin=subprocess.DEVNULL,
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                                   **visibility.background_process_options())
        try:
            stdout, stderr = process.communicate(timeout=15)
            self.assertEqual(process.returncode, 0, stderr)
            self.assertEqual(json.loads(stdout), {"console_visible": False, "value": "nested output"})
        finally:
            if process.poll() is None:
                process.kill(); process.communicate(timeout=5)

    def test_controller_and_fixture_subprocesses_cannot_silently_omit_visibility(self):
        seen = 0
        for path in HELPERS.rglob("*.py"):
            if "native-qualification" in path.parts or path.name == "qualification_job.py":
                continue  # Existing detached native fixtures keep their separate process owner.
            tree = ast.parse(path.read_text(encoding="utf-8-sig"))
            for node in ast.walk(tree):
                if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
                        and isinstance(node.func.value, ast.Name) and node.func.value.id == "subprocess"
                        and node.func.attr in {"run", "Popen", "call", "check_call", "check_output"}):
                    continue
                seen += 1
                kwargs = [keyword for keyword in node.keywords if keyword.arg is None]
                explicit = {keyword.arg for keyword in node.keywords}
                safe = "creationflags" in explicit and "startupinfo" in explicit
                for keyword in kwargs:
                    value = keyword.value
                    if not isinstance(value, ast.Call): continue
                    if isinstance(value.func, ast.Name):
                        safe |= value.func.id in {"_background_process_options", "background_process_options"} or (
                            path.name == "run_control_plane_tests.py" and value.func.id == "_options")
                    elif isinstance(value.func, ast.Attribute):
                        safe |= value.func.attr == "background_process_options"
                self.assertTrue(safe, f"Background launch needs visibility settings: {path.name}:{node.lineno}")
        self.assertGreaterEqual(seen, 80)

    def test_visibility_profiles_are_explicit_and_never_replace_requested_generic_checks(self):
        from control_plane import catalog
        root = HELPERS.parents[1]
        required = ["background-process-visibility-unit", "background-process-visibility-node", "background-process-visibility-compatibility"]
        selected = catalog.plan(root, [], required, "a" * 64)["selected"]
        self.assertEqual({row["id"] for row in selected}, set(required))
        for name in required:
            profile = catalog.PUBLISHED_FORM_CHECKS[name]
            self.assertEqual(profile["automatic_sources"], ())
            self.assertEqual(profile["automatic_coverage_sources"], ())
        mixed = catalog.plan(root, ["modules/unknown.ts"], required + ["focused-tests"], "a" * 64)["selected"]
        self.assertIn("focused-tests", {row["id"] for row in mixed})
        self.assertFalse(any(row["id"].startswith("completion-") for row in selected))


if __name__ == "__main__":
    unittest.main()
