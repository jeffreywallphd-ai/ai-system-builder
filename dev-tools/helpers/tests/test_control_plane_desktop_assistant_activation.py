"""Desktop bootstrap narrowing preserves the original whole feature checks."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture", "desktop-frontier-owner-node", "desktop-frontier-owner-types"]
CHECKS = {*GATES, "control-plane", "desktop-assistant-activation-node", "desktop-assistant-activation-types"}


def selected(root=ROOT, paths=None, required=GATES):
    return {row["id"]: row for row in catalog.plan(root,
        list(catalog.DESKTOP_ASSISTANT_ACTIVATION_SCOPE if paths is None else paths), list(required), "a" * 64)["selected"]}


class DesktopAssistantActivationRoutingTests(unittest.TestCase):
    def test_complete_scope_retains_the_entire_original_root_ipc_and_lifecycle_suites(self):
        checks = selected()
        self.assertEqual(set(checks), CHECKS)
        self.assertEqual(checks["desktop-frontier-owner-node"]["argv"][1:],
                         list(catalog.PUBLISHED_FORM_CHECKS["desktop-frontier-owner-node"]["command"]))
        self.assertEqual(checks["desktop-frontier-owner-types"]["argv"][1:],
                         list(catalog.PUBLISHED_FORM_CHECKS["desktop-frontier-owner-types"]["command"]))
        self.assertIn(catalog.DESKTOP_ASSISTANT_ACTIVATION_SCOPE[1], checks["desktop-assistant-activation-node"]["argv"])
        for name in ("desktop-assistant-entries.unit.test.ts", "desktop-headless-reads.unit.test.ts", "original-headless-read-lifetime.unit.test.ts"):
            self.assertTrue(any(path.endswith(name) for path in checks["desktop-assistant-activation-node"]["argv"]))
        for name in ("frozen-source-record.unit.test.ts", "headless-model-training-tasks.unit.test.ts",
                     "headless-model-training-invocation.unit.test.ts", "headless-model-training-execution.unit.test.ts"):
            for identity in ("desktop-assistant-activation-node", "desktop-assistant-activation-types"):
                self.assertTrue(any(path.endswith(name) for path in checks[identity]["argv"]))
        for name in ("composeDesktopHost.ts", "composeDesktopHeadlessPlanReview.ts", "frozenSourceRecord.ts",
                     "composeHeadlessHostAutomation.ts", "originalModelInvocationScope.ts",
                     "composeFrontierAssistantController.ts", "headlessModelTrainingTasks.ts"):
            self.assertTrue(any(path.endswith(name) for path in catalog.DESKTOP_ASSISTANT_ACTIVATION_GUARDS))
        self.assertIn("apps/desktop/src/main/index.ts", checks["desktop-frontier-owner-types"]["argv"])
        self.assertIn("dev-tools.helpers.tests.test_control_plane_desktop_assistant_activation", checks["control-plane"]["argv"])
        self.assertFalse(any(name.startswith("completion-") for name in checks))
        self.assertEqual(set(selected(paths=list(catalog.DESKTOP_ASSISTANT_ACTIVATION_CORRECTION))), CHECKS)

    def test_partial_unknown_duplicate_and_explicit_generic_keep_conservative_routing(self):
        scope = list(catalog.DESKTOP_ASSISTANT_ACTIVATION_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + [scope[0]], GATES),
                                (scope + ["modules/hosts/server/composition/composeServerHost.ts"], GATES),
                                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(paths=len(paths), required=required):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_unrelated_bootstrap_edits_and_missing_or_nonregular_support_refuse_the_shortcut(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="desktop-assistant-routing-", dir=parent) as directory:
            copy = Path(directory)
            for name in catalog.DESKTOP_ASSISTANT_ACTIVATION_REQUIRED:
                target = copy / name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, target)
            self.assertEqual(set(selected(copy)), CHECKS)
            self.assertEqual(set(selected(copy, paths=list(catalog.DESKTOP_ASSISTANT_ACTIVATION_CORRECTION))), CHECKS)
            for name in catalog.DESKTOP_ASSISTANT_ACTIVATION_GUARDS:
                entry = copy / name
                original = entry.read_bytes()
                entry.write_bytes(original + b"\n// unrelated source change\n")
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
                entry.write_bytes(original)
            support = copy / "modules/hosts/desktop/composition/composeDesktopHost.ts"
            source = support.read_bytes()
            support.unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
            support.mkdir()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
            support.rmdir()
            support.write_bytes(source)
            self.assertEqual(set(selected(copy)), CHECKS)


if __name__ == "__main__":
    unittest.main()
