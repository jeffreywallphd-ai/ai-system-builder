"""Fixed Desktop journey retains original host arbitration and real UI checks."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
CHECKS = {*GATES, "control-plane", "desktop-assistant-journey-protocol", "desktop-assistant-journey-owners",
          "desktop-assistant-journey-types", "desktop-assistant-journey-packaged"}


def selected(root=ROOT, paths=None, required=GATES):
    return {row["id"]: row for row in catalog.plan(root,
        list(catalog.DESKTOP_ASSISTANT_JOURNEY_SCOPE if paths is None else paths), list(required), "a" * 64)["selected"]}


class DesktopAssistantJourneyRoutingTests(unittest.TestCase):
    def test_current_exact_scope_keeps_whole_original_suites_and_one_real_case(self):
        checks = selected()
        self.assertEqual(set(checks), CHECKS)
        owner = checks["desktop-assistant-journey-owners"]["argv"][1:]
        original = list(catalog.PUBLISHED_FORM_CHECKS["desktop-frontier-owner-node"]["command"])
        self.assertEqual(owner[:len(original)], original)
        for suffix in ("headless-chat-task-controls.unit.test.ts", "desktop-model-root-admission.unit.test.ts",
                       "desktop-shared-chat-assembly.unit.test.ts", "original-headless-read-lifetime.unit.test.ts",
                       "desktop-assistant-plan-io.unit.test.ts", "desktop-system-control-io.unit.test.ts"):
            self.assertTrue(any(name.endswith(suffix) for name in owner))
        self.assertEqual(len(owner), len(set(owner)))
        self.assertEqual(checks["desktop-assistant-journey-owners"]["timeout"], 360)
        for name in catalog.DESKTOP_ASSISTANT_JOURNEY_IO_TESTS:
            self.assertIn(name, checks["desktop-assistant-journey-types"]["argv"])
        for name in catalog.DESKTOP_ASSISTANT_JOURNEY_SCOPE[:5]:
            self.assertIn(name, checks["desktop-assistant-journey-types"]["argv"])
        ui = checks["desktop-assistant-journey-packaged"]["argv"]
        self.assertIn("--project=packaged-desktop", ui)
        self.assertIn("--workers=1", ui)
        self.assertIn("--retries=0", ui)
        self.assertIn("--forbid-only", ui)
        self.assertEqual(ui[-1], "packaged-desktop-frontier-assistant.e2e.spec.ts")
        self.assertEqual(sum(value.startswith("--grep=") for value in ui), 1)
        self.assertFalse(any(name.startswith("completion-") for name in checks))

    def test_exact_correction_still_runs_adopted_transport_and_original_owner_sources(self):
        self.assertEqual(len(catalog.DESKTOP_ASSISTANT_JOURNEY_CORRECTION_SCOPE), 7)
        checks = selected(paths=catalog.DESKTOP_ASSISTANT_JOURNEY_CORRECTION_SCOPE)
        self.assertEqual(set(checks), CHECKS)
        self.assertIn("modules/hosts/shared/composition/tests/headless-chat-task-controls.unit.test.ts",
                      checks["desktop-assistant-journey-types"]["argv"])
        self.assertTrue(set(catalog.PLAN_FOREGROUND_GUARDS) <= set(catalog.DESKTOP_ASSISTANT_JOURNEY_GUARDS))
        self.assertTrue(set(catalog.SYSTEM_CONTROL_FOREGROUND_GUARDS) <= set(catalog.DESKTOP_ASSISTANT_JOURNEY_GUARDS))
        for name, guard in {**catalog.SYSTEM_CONTROL_FOREGROUND_GUARDS, **catalog.DESKTOP_SHUTDOWN_DIAGNOSTICS_GUARDS,
                **catalog.DESKTOP_ASSISTANT_ADMITTED_READ_GUARDS}.items():
            self.assertEqual(catalog.DESKTOP_ASSISTANT_JOURNEY_GUARDS[name], guard)
        for name in catalog.DESKTOP_ASSISTANT_JOURNEY_SCOPE[:5]:
            self.assertIn(name, catalog.DESKTOP_ASSISTANT_JOURNEY_GUARDS)

    def test_exact_four_path_adoption_keeps_the_complete_guarded_journey(self):
        adoption = ("dev-tools/helpers/control_plane/catalog.py",
            "dev-tools/helpers/tests/test_control_plane_desktop_assistant_journey.py",
            "dev-tools/README.md", "docs/diagnostics/ai-development-control-plane.md")
        self.assertEqual(set(selected(paths=adoption)), CHECKS)
        self.assertEqual(tuple(catalog.DESKTOP_ASSISTANT_JOURNEY_ADOPTION_SCOPE), adoption)
        for paths, required in ((adoption[:-1], GATES), ((*adoption, adoption[0]), GATES),
                (adoption, [*GATES, "focused-tests"]), (adoption, [*GATES, "control-plane"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_unknown_partial_duplicate_or_explicit_generic_scope_stays_conservative(self):
        scope = list(catalog.DESKTOP_ASSISTANT_JOURNEY_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + [scope[0]], GATES),
                                (scope + ["modules/hosts/server/composition/composeServerHost.ts"], GATES),
                                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(paths=len(paths), required=required):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_shared_documentation_or_catalog_alone_does_not_launch_packaged_ui(self):
        for name in ("dev-tools/README.md", "docs/diagnostics/ai-development-control-plane.md",
                     "dev-tools/helpers/control_plane/catalog.py"):
            with self.subTest(path=name):
                self.assertNotIn("desktop-assistant-journey-packaged", selected(paths=[name]))

    def test_changed_original_root_or_missing_support_cannot_borrow_the_shortcut(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="desktop-assistant-journey-", dir=parent) as directory:
            copy = Path(directory)
            for name in catalog.DESKTOP_ASSISTANT_JOURNEY_REQUIRED:
                target = copy / name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, target)
            self.assertEqual(set(selected(copy)), CHECKS)
            for name in catalog.DESKTOP_ASSISTANT_JOURNEY_GUARDS:
                target = copy / name
                original = target.read_bytes()
                target.write_bytes(original + b"\n// unrelated source\n")
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
                if name in catalog.DESKTOP_ASSISTANT_JOURNEY_SCOPE[:5]:
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py",
                        selected(copy, paths=catalog.DESKTOP_ASSISTANT_JOURNEY_CORRECTION_SCOPE)["control-plane"]["argv"])
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py",
                    selected(copy, paths=("dev-tools/helpers/control_plane/catalog.py",
                        "dev-tools/helpers/tests/test_control_plane_desktop_assistant_journey.py",
                        "dev-tools/README.md", "docs/diagnostics/ai-development-control-plane.md"))["control-plane"]["argv"])
                target.write_bytes(original)
            support = copy / "dev-tools/scripts/qualification/visual-composer/assistant-workflow-protocol.ts"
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
