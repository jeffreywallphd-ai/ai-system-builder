"""Current Desktop image consumer programs and conservative scope selection."""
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
PROFILE = "headless-desktop-image-assistant-unit"


def selected(paths=None, required=GATES, root=ROOT):
    return {row["id"]: row for row in catalog.plan(root,
        list(catalog.DESKTOP_IMAGE_ASSISTANT_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class DesktopImageAssistantTests(unittest.TestCase):
    def test_complete_contribution_keeps_actual_root_ui_original_sources_and_host_checks(self):
        rows = selected()
        self.assertEqual(set(rows), catalog.DESKTOP_IMAGE_ASSISTANT_CHECKS)
        for name in catalog.DESKTOP_IMAGE_ASSISTANT_NODE_TESTS: self.assertIn(name, rows[PROFILE]["argv"])
        for name in catalog.DESKTOP_IMAGE_ASSISTANT_VITEST_TESTS:
            self.assertIn(name, rows["headless-desktop-image-assistant-vitest"]["argv"])
            self.assertNotIn(name, rows[PROFILE]["argv"])
        for name in catalog.DESKTOP_IMAGE_SOURCES_NODE_TESTS: self.assertIn(name, rows["headless-desktop-image-sources-unit"]["argv"])
        for name in catalog.IMAGE_TOOL_ACTIONS_TESTS: self.assertIn(name, rows["headless-image-tool-actions-unit"]["argv"])
        for name in catalog.DESKTOP_IMAGE_ASSISTANT_TYPES: self.assertIn(name, rows["headless-desktop-image-assistant-types"]["argv"])
        self.assertIn("apps/desktop/tsconfig.desktop.json", rows["headless-image-plan-approval-desktop-types"]["argv"])
        self.assertIn("apps/server/tsconfig.json", rows["headless-image-plan-approval-server-types"]["argv"])
        self.assertIn("test_control_plane_desktop_image_assistant.py", rows["control-plane"]["argv"])
        self.assertFalse(any("--test-name-pattern" in value or "test:all" in value for row in rows.values() for value in row["argv"]))

    def test_current_subset_runs_the_same_complete_feature_programs(self):
        baseline = selected()
        for name in ("modules/hosts/desktop/composition/composeDesktopHost.ts",
                     "modules/contracts/headless/headless-image-actions.ts",
                     "apps/desktop/src/main/desktopHeadlessPlanApprovalIpc.ts",
                     "modules/ui/shared/headless/README.md"):
            with self.subTest(name=name):
                rows = selected([name])
                self.assertEqual(set(rows), set(baseline))
                for identity in (PROFILE, "headless-desktop-image-assistant-vitest", "headless-image-tool-actions-unit"):
                    self.assertEqual(rows[identity]["argv"], baseline[identity]["argv"])

    def test_unknown_duplicate_and_explicit_broader_requests_keep_generic_fallback(self):
        scope = list(catalog.DESKTOP_IMAGE_ASSISTANT_SCOPE)
        for paths, required in ((scope + ["apps/server/src/server.ts"], GATES),
                (scope + [scope[0]], GATES), (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(paths=paths[-1], required=required):
                rows = selected(paths, required)
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", rows["control-plane"]["argv"])
                for identity in required: self.assertIn(identity, rows)

    def test_missing_or_nonregular_required_support_cannot_select_feature_route(self):
        boundary = (ROOT / ".local-codex/t").resolve()
        with tempfile.TemporaryDirectory(prefix="image-app-route-", dir=boundary) as directory:
            root = Path(directory).resolve(); self.assertTrue(root.is_relative_to(boundary))
            for name in catalog.DESKTOP_IMAGE_ASSISTANT_REQUIRED:
                path = root / name; path.parent.mkdir(parents=True, exist_ok=True); path.write_bytes((ROOT / name).read_bytes())
            self.assertEqual(set(selected(root=root)), catalog.DESKTOP_IMAGE_ASSISTANT_CHECKS)
            representatives = ["modules/hosts/desktop/composition/composeDesktopHost.ts",
                "modules/hosts/desktop/composition/tests/desktop-image-assistant.fixture.ts",
                catalog.DESKTOP_IMAGE_ASSISTANT_NODE_TESTS[0], catalog.DESKTOP_IMAGE_ASSISTANT_VITEST_TESTS[0],
                "dev-tools/helpers/run_vitest_checks.mjs", "modules/hosts/shared/composition/originalModelInvocationScope.ts"]
            for name in representatives:
                path = root / name; raw = path.read_bytes(); path.unlink()
                try:
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"], name)
                    path.mkdir()
                    try:
                        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"], name)
                    finally: path.rmdir()
                finally: path.write_bytes(raw)

    def test_fixed_node_feature_program_really_executes(self):
        row = selected()[PROFILE]
        environment = dict(os.environ); environment.pop("NODE_TEST_CONTEXT", None)
        result = subprocess.run(row["argv"], cwd=ROOT, env=environment, capture_output=True,
            timeout=row["timeout"], **background_process_options())
        output = (result.stdout + result.stderr).decode("utf8", errors="replace")
        self.assertEqual(result.returncode, 0, output[-7000:])
        self.assertIn(b"# fail 0", result.stdout); self.assertNotIn(b"# tests 0", result.stdout)


if __name__ == "__main__": unittest.main()
