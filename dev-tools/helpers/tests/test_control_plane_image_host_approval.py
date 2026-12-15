"""Original image-host approval checks retain complete support and fallback."""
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
PROFILE = "headless-image-host-approval-unit"
CONTROLLER = "test_control_plane_image_host_approval."


def selected(paths=None, required=GATES, root=ROOT):
    return {row["id"]: row for row in catalog.plan(root,
        list(catalog.IMAGE_HOST_APPROVAL_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class ImageHostApprovalTests(unittest.TestCase):
    def test_complete_scope_retains_original_approval_consumers_types_and_build(self):
        rows = selected()
        self.assertEqual(set(rows), catalog.IMAGE_HOST_APPROVAL_CHECKS)
        self.assertEqual(len(catalog.IMAGE_HOST_APPROVAL_SCOPE), 17)
        self.assertIn(CONTROLLER, rows["control-plane"]["argv"])
        self.assertIn("test_control_plane_focused.", rows["control-plane"]["argv"])
        self.assertLessEqual(len(catalog.PUBLISHED_FORM_CHECKS[PROFILE]["automatic_required_files"]), 16)
        for name in catalog.IMAGE_HOST_APPROVAL_NODE_TESTS: self.assertIn(name, rows[PROFILE]["argv"])
        for name in catalog.IMAGE_HOST_APPROVAL_SCOPE[:9]: self.assertIn(name, rows["headless-image-host-approval-types"]["argv"])
        for name in catalog.IMAGE_PLAN_APPROVAL_TESTS: self.assertIn(name, rows["headless-image-plan-approval-unit"]["argv"])
        self.assertIn("apps/desktop/tsconfig.desktop.json", rows["headless-image-plan-approval-desktop-types"]["argv"])
        self.assertIn("apps/server/tsconfig.json", rows["headless-image-plan-approval-server-types"]["argv"])
        self.assertNotIn("focused-tests", rows)
        self.assertFalse(any("--test-name-pattern" in value or "test:all" in value for row in rows.values() for value in row["argv"]))

    def test_partial_unknown_duplicate_and_explicit_broader_scope_keeps_fallback(self):
        scope = list(catalog.IMAGE_HOST_APPROVAL_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + ["apps/server/src/server.ts"], GATES),
                (scope + [scope[0]], GATES), (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(paths=paths[-1], required=required):
                rows = selected(paths, required)
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", rows["control-plane"]["argv"])
                for identity in required: self.assertIn(identity, rows)

    def test_missing_nonregular_support_cannot_narrow_scope(self):
        boundary = ROOT / ".local-codex/t"
        with tempfile.TemporaryDirectory(prefix="iha-", dir=boundary) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(boundary.resolve()))
            for name in catalog.IMAGE_HOST_APPROVAL_REQUIRED:
                path = root / name; path.parent.mkdir(parents=True, exist_ok=True); path.write_text("// controlled routing fixture\n")
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for name in catalog.IMAGE_HOST_APPROVAL_REQUIRED:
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


if __name__ == "__main__": unittest.main()
