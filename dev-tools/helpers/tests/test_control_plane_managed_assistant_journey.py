"""Managed assistant feature routing keeps real hosts and original owners."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
FEATURE = {"managed-assistant-journey-" + name for name in ("node", "owners", "vitest", "types", "server-build", "actual")}
CHECKS = {*GATES, "control-plane", *FEATURE}


def selected(root=ROOT, paths=None, required=GATES):
    return {row["id"]: row for row in catalog.plan(root,
        list(catalog.MANAGED_ASSISTANT_JOURNEY_SCOPE if paths is None else paths), list(required), "a" * 64)["selected"]}


class ManagedAssistantJourneyRoutingTests(unittest.TestCase):
    def test_complete_scope_keeps_whole_owners_strict_types_real_journey_and_bounds(self):
        checks = selected()
        self.assertEqual(set(checks), CHECKS)
        for constant, identity in ((catalog.MANAGED_ASSISTANT_JOURNEY_NODE_TESTS, "node"),
            (catalog.MANAGED_ASSISTANT_JOURNEY_OWNER_TESTS, "owners"), (catalog.MANAGED_ASSISTANT_JOURNEY_VITEST_TESTS, "vitest")):
            for name in constant:
                self.assertIn(name, checks["managed-assistant-journey-" + identity]["argv"])
                self.assertIn(name, checks["managed-assistant-journey-types"]["argv"])
        for name in catalog.MANAGED_ASSISTANT_JOURNEY_SCOPE[:7]:
            self.assertIn(name, checks["managed-assistant-journey-types"]["argv"])
        self.assertIn("--strict", checks["managed-assistant-journey-types"]["argv"])
        self.assertIn("--jsx", checks["managed-assistant-journey-types"]["argv"])
        self.assertIn("react-jsx", checks["managed-assistant-journey-types"]["argv"])
        self.assertEqual(checks["managed-assistant-journey-server-build"]["argv"][1:],
            ["node_modules/typescript/bin/tsc", "-p", "apps/server/tsconfig.json"])
        self.assertEqual(checks["managed-assistant-journey-actual"]["argv"][1:],
            ["--import", "tsx", "dev-tools/scripts/qualification/visual-composer/managed-assistant-workflow.ts"])
        self.assertEqual([checks["managed-assistant-journey-" + name]["timeout"] for name in
            ("node", "owners", "vitest", "types", "server-build", "actual")], [180, 360, 240, 180, 180, 900])
        self.assertFalse(any(name.startswith("completion-") for name in checks))

    def test_exact_adopted_correction_keeps_the_same_ten_checks(self):
        scope = list(catalog.MANAGED_ASSISTANT_JOURNEY_CORRECTION_SCOPE)
        self.assertEqual(len(scope), 8)
        self.assertEqual(len(catalog.MANAGED_ASSISTANT_JOURNEY_SCOPE), 20)
        self.assertEqual(selected(paths=scope), selected())
        for paths in (scope[:-1], scope + [scope[0]]):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths)["control-plane"]["argv"])

    def test_partial_unknown_duplicate_and_explicit_generic_scopes_do_not_narrow(self):
        scope = list(catalog.MANAGED_ASSISTANT_JOURNEY_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + [scope[0]], GATES),
            (scope + ["modules/hosts/desktop/composition/composeDesktopHost.ts"], GATES),
            (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(paths=len(paths), required=required):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_exact_guard_adoption_runs_the_whole_feature(self):
        scope = list(catalog.MANAGED_ASSISTANT_JOURNEY_ADOPTION_SCOPE)
        self.assertEqual(len(scope), 4)
        self.assertEqual(selected(paths=scope), selected())
        for paths, required in ((scope[:-1], GATES), (scope + [scope[0]], GATES),
                (scope + ["modules/domain/unrelated.ts"], GATES), (scope, GATES + ["control-plane"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_metadata_alone_cannot_admit_the_actual_feature_journey(self):
        for name in ("dev-tools/helpers/control_plane/catalog.py", "dev-tools/README.md", "docs/diagnostics/ai-development-control-plane.md"):
            self.assertNotIn("managed-assistant-journey-actual", selected(paths=[name]))

    def test_every_whole_source_guard_and_regular_support_is_required(self):
        parent = ROOT / ".local-codex/t"; parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="managed-assistant-routing-", dir=parent) as folder:
            copy = Path(folder)
            for name in catalog.MANAGED_ASSISTANT_JOURNEY_REQUIRED:
                target = copy / name; target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, target)
            self.assertEqual(set(selected(copy)), CHECKS)
            for name in catalog.MANAGED_ASSISTANT_JOURNEY_GUARDS:
                target = copy / name; raw = target.read_bytes(); target.write_bytes(raw + b"\n// source drift\n")
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy,
                    paths=list(catalog.MANAGED_ASSISTANT_JOURNEY_CORRECTION_SCOPE))["control-plane"]["argv"])
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy,
                    paths=list(catalog.MANAGED_ASSISTANT_JOURNEY_ADOPTION_SCOPE))["control-plane"]["argv"])
                target.write_bytes(raw)
            target = copy / "dev-tools/helpers/run_vitest_checks.mjs"; raw = target.read_bytes(); target.unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy,
                paths=list(catalog.MANAGED_ASSISTANT_JOURNEY_ADOPTION_SCOPE))["control-plane"]["argv"])
            target.mkdir()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy,
                paths=list(catalog.MANAGED_ASSISTANT_JOURNEY_ADOPTION_SCOPE))["control-plane"]["argv"])
            target.rmdir(); target.write_bytes(raw)
            self.assertEqual(set(selected(copy)), CHECKS)


if __name__ == "__main__":
    unittest.main()
