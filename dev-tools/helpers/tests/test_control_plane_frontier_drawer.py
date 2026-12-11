"""Drawer feature routing retains original consumers and conservative fallback."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from control_plane.contracts import ControlError

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_frontier_drawer"


def selected(root=ROOT, paths=None, required=GATES):
    return {row["id"]: row for row in catalog.plan(root,
        list(catalog.FRONTIER_DRAWER_SCOPE if paths is None else paths), list(required), "a" * 64)["selected"]}


class FrontierDrawerRoutingTests(unittest.TestCase):
    def test_recovery_full_and_adopted_delta_keep_whole_feature_commands(self):
        required = [*GATES, "frontier-drawer-controller", *catalog.FRONTIER_DRAWER_CHECKS]
        for paths in (catalog.FRONTIER_RECOVERY_SCOPE, catalog.FRONTIER_RECOVERY_DELTA):
            with self.subTest(paths=len(paths)):
                checks = selected(paths=paths, required=required)
                self.assertEqual(set(checks), set(required))
                for identity in catalog.FRONTIER_DRAWER_CHECKS:
                    original = catalog.PUBLISHED_FORM_CHECKS[identity]
                    self.assertEqual(checks[identity]["argv"][1:], list(original["command"]))
                    self.assertEqual(checks[identity]["timeout"], original["timeout"])
                self.assertFalse(any("playwright" in value for check in checks.values() for value in check["argv"]))

    def test_recovery_partial_duplicate_unknown_and_explicit_generic_cannot_narrow(self):
        required = [*GATES, "frontier-drawer-controller", *catalog.FRONTIER_DRAWER_CHECKS]
        for scope in (catalog.FRONTIER_RECOVERY_SCOPE, catalog.FRONTIER_RECOVERY_DELTA):
            scope = list(scope)
            for paths, requested in ((scope[:-1], required), (scope + [scope[0]], required),
                                     (scope + ["modules/hosts/server/composition/composeServerHost.ts"], required),
                                     (scope, required + ["control-plane"]), (scope, required + ["focused-tests"])):
                with self.subTest(paths=len(paths), requested=requested[-1]):
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py",
                                  selected(paths=paths, required=requested)["control-plane"]["argv"])

    def test_recovery_delta_checks_all_adopted_sources_and_missing_support(self):
        parent = ROOT / ".local-codex/t"; parent.mkdir(parents=True, exist_ok=True)
        required = [*GATES, "frontier-drawer-controller", *catalog.FRONTIER_DRAWER_CHECKS]
        with tempfile.TemporaryDirectory(prefix="assistant-recovery-", dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.FRONTIER_RECOVERY_REQUIRED:
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, target)
            paths = list(catalog.FRONTIER_RECOVERY_DELTA)
            self.assertEqual(set(selected(root, paths, required)), set(required))
            for name in catalog.FRONTIER_DRAWER_GUARDS:
                target = root / name; original = target.read_bytes()
                try:
                    target.write_bytes(original + b"\n/* unreviewed adopted change */\n")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py",
                                  selected(root, paths, required)["control-plane"]["argv"], name)
                finally: target.write_bytes(original)
            for name in (catalog.FRONTIER_DRAWER_NODE_TESTS[0], "node_modules/typescript/bin/tsc",
                         "modules/ui/shared/assistant/README.md"):
                target = root / name; original = target.read_bytes(); target.unlink()
                try:
                    for directory_instead in (False, True):
                        if directory_instead: target.mkdir()
                        try:
                            try: checks = selected(root, paths, required)
                            except (ControlError, OSError): checks = None
                            if checks is not None:
                                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"], name)
                        finally:
                            if directory_instead: target.rmdir()
                finally: target.write_bytes(original)

    def test_explicit_successor_controller_check_keeps_real_focused_suites(self):
        checks = selected(paths=[], required=["frontier-drawer-controller"])
        self.assertEqual(set(checks), {"frontier-drawer-controller"})
        self.assertEqual(checks["frontier-drawer-controller"]["argv"][2:], ["-m", "unittest", CONTROLLER,
            "dev-tools.helpers.tests.test_control_plane_focused"])

    def test_complete_scope_runs_original_consumers_both_shells_types_and_build(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", *catalog.FRONTIER_DRAWER_CHECKS})
        node = checks["frontier-drawer-node"]["argv"]
        for name in catalog.FRONTIER_DRAWER_NODE_TESTS: self.assertIn(name, node)
        self.assertIn("--test-concurrency=1", node)
        ui = checks["frontier-drawer-ui"]["argv"]
        self.assertIn("dev-tools/helpers/run_vitest_checks.mjs", ui)
        for name in catalog.FRONTIER_DRAWER_UI_TESTS: self.assertIn(name, ui)
        self.assertIn("--strict", checks["frontier-drawer-types"]["argv"])
        self.assertIn("ES2024,DOM,DOM.Iterable", checks["frontier-drawer-types"]["argv"])
        for name in ("apps/desktop/src/renderer/App.tsx", "apps/thin-client/src/App.tsx"):
            self.assertIn(name, checks["frontier-drawer-types"]["argv"])
        self.assertIn("apps/thin-client/vite.config.ts", checks["frontier-drawer-thin-build"]["argv"])
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        self.assertFalse(any(name.startswith("completion-") for name in checks))

    def test_partial_unknown_and_explicit_generic_never_narrow_controller(self):
        scope = list(catalog.FRONTIER_DRAWER_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + ["modules/ui/shared/takeover/WindowTakeoverControls.tsx"], GATES),
                                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(paths=len(paths), required=required):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_code_drift_and_missing_or_nonregular_support_keep_conservative_checks(self):
        parent = ROOT / ".local-codex/t"; parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            config = root / "dev-tools/config/contributor-check-profiles.json"
            config.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / "dev-tools/config/contributor-check-profiles.json", config)
            for name in catalog.FRONTIER_DRAWER_REQUIRED:
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, target)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for name in catalog.FRONTIER_DRAWER_GUARDS:
                target = root / name; original = target.read_bytes()
                try:
                    target.write_bytes(original + b"\n/* unrelated source change */\n")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"], name)
                finally: target.write_bytes(original)
            representatives = [catalog.FRONTIER_DRAWER_NODE_TESTS[0], catalog.FRONTIER_DRAWER_UI_TESTS[0],
                "dev-tools/helpers/run_vitest_checks.mjs", "node_modules/typescript/bin/tsc",
                "apps/desktop/src/renderer/features/settings/components/HeadlessPlanApprovals.tsx",
                "modules/ui/shared/assistant/README.md"]
            for name in representatives:
                target = root / name; original = target.read_bytes(); target.unlink()
                try:
                    for directory_instead in (False, True):
                        if directory_instead: target.mkdir()
                        try:
                            try: checks = selected(root=root)
                            except (ControlError, OSError): checks = None
                            if checks is not None:
                                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"], name)
                        finally:
                            if directory_instead: target.rmdir()
                finally: target.write_bytes(original)


if __name__ == "__main__": unittest.main()
