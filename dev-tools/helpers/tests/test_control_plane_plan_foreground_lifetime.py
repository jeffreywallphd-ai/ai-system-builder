"""Original plan foreground routing keeps native custody and conservative fallback."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
CHECKS = {*GATES, "control-plane", "plan-foreground-node", "plan-foreground-native-node", "plan-foreground-owner-node", "plan-foreground-types"}


def selected(root=ROOT, paths=None, required=GATES):
    scope = catalog.PLAN_FOREGROUND_SCOPE if paths is None else paths
    return {row["id"]: row for row in catalog.plan(root, list(scope), list(required), "a" * 64)["selected"]}


class PlanForegroundRoutingTests(unittest.TestCase):
    def test_exact_scope_keeps_whole_owner_suite_and_original_plan_cases(self):
        checks = selected()
        self.assertEqual(set(checks), CHECKS)
        original = list(catalog.PUBLISHED_FORM_CHECKS["desktop-frontier-owner-node"]["command"])
        self.assertEqual(checks["plan-foreground-owner-node"]["argv"][1:], original)
        for name in catalog.PLAN_FOREGROUND_TESTS:
            self.assertIn(name, checks["plan-foreground-node"]["argv"] + checks["plan-foreground-native-node"]["argv"])
        actual = [arg for key in ("plan-foreground-node", "plan-foreground-native-node", "plan-foreground-owner-node")
                  for arg in checks[key]["argv"] if arg.endswith(".test.ts")]
        expected = [arg for arg in original if arg.endswith(".test.ts")] + list(catalog.PLAN_FOREGROUND_TESTS)
        self.assertCountEqual(actual, expected)
        self.assertEqual(len(actual), len(set(actual)))
        for key in ("plan-foreground-node", "plan-foreground-native-node", "plan-foreground-owner-node"):
            self.assertEqual(checks[key]["timeout"], 300)
        for name in catalog.PLAN_FOREGROUND_CODE:
            self.assertIn(name, checks["plan-foreground-types"]["argv"])
        self.assertIn("--test-concurrency=1", checks["plan-foreground-node"]["argv"])
        self.assertFalse(any(name.startswith("completion-") for name in checks))
        self.assertFalse(any("playwright" in arg for row in checks.values() for arg in row["argv"]))

    def test_exact_correction_keeps_checks_for_every_adopted_source(self):
        checks = selected(paths=catalog.PLAN_FOREGROUND_CORRECTION_SCOPE)
        self.assertEqual(set(checks), CHECKS)
        for name in catalog.PLAN_FOREGROUND_CODE:
            self.assertIn(name, checks["plan-foreground-types"]["argv"])
        self.assertEqual(checks["plan-foreground-owner-node"]["argv"][1:],
                         list(catalog.PUBLISHED_FORM_CHECKS["desktop-frontier-owner-node"]["command"]))

    def test_partial_duplicate_unknown_and_explicit_generic_scopes_keep_normal_plan(self):
        scope = list(catalog.PLAN_FOREGROUND_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + [scope[0]], GATES),
                                (scope + ["modules/hosts/server/composition/composeServerHost.ts"], GATES),
                                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(paths=len(paths), required=required):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_every_original_guard_is_checked_even_outside_the_changed_scope(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="plan-foreground-", dir=parent) as directory:
            copy = Path(directory)
            for name in catalog.PLAN_FOREGROUND_REQUIRED:
                target = copy / name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, target)
            self.assertEqual(set(selected(copy)), CHECKS)
            self.assertTrue(set(catalog.DESKTOP_FRONTIER_OWNER_GUARDS) <= set(catalog.PLAN_FOREGROUND_GUARDS))
            self.assertTrue(set(catalog.DESKTOP_ASSISTANT_ACTIVATION_GUARDS) <= set(catalog.PLAN_FOREGROUND_GUARDS))
            for name in catalog.PLAN_FOREGROUND_GUARDS:
                target = copy / name
                original = target.read_bytes()
                target.write_bytes(original + b"\n// unrelated source\n")
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
                if name in catalog.PLAN_FOREGROUND_CODE[:2]:
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py",
                                  selected(copy, paths=catalog.PLAN_FOREGROUND_CORRECTION_SCOPE)["control-plane"]["argv"])
                target.write_bytes(original)
            support = copy / catalog.PLAN_FOREGROUND_TESTS[0]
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
