"""Closed settings feature coverage never borrows unrelated Root authority."""
from pathlib import Path
import hashlib
import shutil
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
SCOPE = list(catalog.ASSISTANT_DESKTOP_SETTINGS_SCOPE)
REQUIRED = ["settings-ui", "documentation", "agent-support", "architecture"]
NATIVE = "assistant-desktop-settings-unit"
TYPES = "assistant-desktop-settings-types"
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_assistant_desktop_settings"


def selected(paths=SCOPE, required=REQUIRED, root=ROOT):
    return {row["id"]: row for row in catalog.plan(root, paths, required, "a" * 64)["selected"]}


class AssistantSettingsRoutingTests(unittest.TestCase):
    def test_complete_registered_commands_preserve_native_original_settings_and_strict_types(self):
        checks = selected()
        self.assertEqual(checks[NATIVE]["argv"], ["node", "--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.ASSISTANT_DESKTOP_SETTINGS_TESTS])
        for path in ("modules/adapters/security/credentials/tests/assistant-secrets-store.unit.test.ts",
                     "modules/hosts/desktop/composition/tests/desktop-assistant-settings.unit.test.ts",
                     "modules/hosts/desktop/composition/tests/composeDesktopHost.unit.test.ts",
                     "modules/adapters/transport/ipc-electron/tests/application-settings-stack.integration.test.ts"):
            self.assertIn(path, checks[NATIVE]["argv"])
        self.assertIn("--strict", checks[TYPES]["argv"])
        for path in catalog.ASSISTANT_DESKTOP_SETTINGS_TYPES: self.assertIn(path, checks[TYPES]["argv"])
        # A later legitimate Root change makes this OLD cohort inapplicable.
        # It must fall back, rather than make historical positive tests stale.
        supported = (catalog._asset_bridge_only(ROOT, SCOPE, catalog.ASSISTANT_DESKTOP_SETTINGS_GUARDS)
                     and bool(catalog._DeferredSupport(ROOT, catalog.ASSISTANT_DESKTOP_SETTINGS_REQUIRED)))
        if supported:
            self.assertNotIn("focused-tests", checks)
            self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
            self.assertIn("dev-tools.helpers.tests.test_control_plane_focused", checks["control-plane"]["argv"])
            plan = catalog.plan(ROOT, SCOPE, REQUIRED, "a" * 64)
            self.assertTrue(all(plan["coverage"][name] for name in SCOPE))
        else:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
        self.assertNotIn("completion-all", checks)
        self.assertNotIn("headless-real-tiny-training-journey", checks)

    def test_unknown_partial_shared_only_and_explicit_broad_requests_keep_generic_controller(self):
        for paths, required in ((SCOPE[:-1], REQUIRED), (SCOPE + ["modules/domain/unrelated.ts"], REQUIRED),
                                (["dev-tools/helpers/control_plane/catalog.py"], REQUIRED),
                                (SCOPE, REQUIRED + ["focused-tests"]), (SCOPE, REQUIRED + ["control-plane"]),
                                (SCOPE, REQUIRED + ["evaluation"])):
            with self.subTest(paths=len(paths), required=required):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, required)["control-plane"]["argv"])
        with mock.patch.object(catalog, "_asset_bridge_only", return_value=False):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected()["control-plane"]["argv"])

    def test_exact_otherwise_matching_cohort_requires_later_support_batches(self):
        parent = ROOT / ".local-codex/t"; parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.ASSISTANT_DESKTOP_SETTINGS_REQUIRED:
                path = root / name; path.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(ROOT/name, path)
            with mock.patch.object(catalog, "_asset_bridge_only", return_value=True):
                self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
                # Original support beyond the first sixteen entries is mandatory.
                path = root / catalog.ASSISTANT_DESKTOP_SETTINGS_REQUIRED[-1]
                original = path.read_bytes(); path.unlink()
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"])
                path.mkdir()
                try:
                    try: checks = selected(root=root)
                    except OSError: checks = None  # Malformed code root can refuse before planning.
                    if checks is not None:
                        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
                finally: path.rmdir(); path.write_bytes(original)
                self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])

    def test_root_guard_reverses_only_exact_changes_and_rejects_other_edits_duplicates_or_oversize(self):
        with tempfile.TemporaryDirectory(dir=ROOT/".local-codex/t") as directory:
            root = Path(directory); name = next(iter(catalog.ASSISTANT_DESKTOP_SETTINGS_GUARDS))
            path = root/name; path.parent.mkdir(parents=True)
            before, new = "const unchanged = 1;\n", "import {known} from './known';\n"
            guards = {name: (hashlib.sha256(before.encode()).hexdigest(), ((new, ""),))}
            for content, expected in ((new+before, True), ((new+before).replace("\n", "\r\n"), True),
                                      (before, False), (new+new+before, False), (new+before+"const other=2;\n", False),
                                      (new+before+"x"*(2*1024*1024), False)):
                path.write_bytes(content.encode())
                self.assertEqual(catalog._asset_bridge_only(root, [name], guards), expected)


if __name__ == "__main__": unittest.main()
