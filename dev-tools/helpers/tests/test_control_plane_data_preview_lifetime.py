"""Fixed app file-preview checks preserve original owners and Root boundaries."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
FEATURE = {"data-preview-node", "data-preview-owners", "data-preview-vitest", "data-preview-types", "data-preview-server-build"}
CHECKS = {*GATES, "control-plane", *FEATURE}


def selected(root=ROOT, paths=None, required=GATES):
    return {row["id"]: row for row in catalog.plan(root,
        list(catalog.DATA_PREVIEW_SCOPE if paths is None else paths), list(required), "a" * 64)["selected"]}


class DataPreviewLifetimeRoutingTests(unittest.TestCase):
    def test_full_and_actual_scopes_keep_whole_original_feature_files_types_and_bounds(self):
        checks = selected()
        self.assertEqual(set(checks), CHECKS)
        self.assertEqual(set(selected(paths=list(catalog.DATA_PREVIEW_ACTIVE_SCOPE))), CHECKS)
        for constant, identity in ((catalog.DATA_PREVIEW_NODE_TESTS, "data-preview-node"),
            (catalog.DATA_PREVIEW_OWNER_TESTS, "data-preview-owners"), (catalog.DATA_PREVIEW_VITEST_TESTS, "data-preview-vitest")):
            for name in constant:
                self.assertIn(name, checks[identity]["argv"])
                self.assertIn(name, checks["data-preview-types"]["argv"])
        for name in catalog.DATA_PREVIEW_SCOPE[:8]:
            self.assertIn(name, checks["data-preview-types"]["argv"])
        self.assertEqual(checks["data-preview-server-build"]["argv"][1:],
            ["node_modules/typescript/bin/tsc", "-p", "apps/server/tsconfig.json"])
        self.assertEqual([checks[name]["timeout"] for name in
            ("data-preview-node", "data-preview-owners", "data-preview-vitest", "data-preview-types", "data-preview-server-build")],
            [120, 240, 240, 180, 180])
        self.assertFalse(any("packaged" in name or name.startswith("completion-") for name in checks))

    def test_partial_unknown_duplicate_and_explicit_generic_scopes_do_not_narrow(self):
        scope = list(catalog.DATA_PREVIEW_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + [scope[0]], GATES),
            (scope + ["modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts"], GATES),
            (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(paths=len(paths), required=required):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_metadata_alone_does_not_select_the_component_or_installed_host(self):
        for name in ("dev-tools/helpers/control_plane/catalog.py", "dev-tools/README.md", "docs/diagnostics/ai-development-control-plane.md"):
            checks = selected(paths=[name])
            self.assertNotIn("data-preview-vitest", checks)
            self.assertNotIn("desktop-assistant-journey-packaged", checks)

    def test_every_current_guard_and_regular_support_is_required_for_both_scopes(self):
        parent = ROOT / ".local-codex/t"; parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="data-preview-routing-", dir=parent) as folder:
            copy = Path(folder)
            for name in catalog.DATA_PREVIEW_REQUIRED:
                target = copy / name; target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, target)
            self.assertEqual(set(selected(copy)), CHECKS)
            self.assertEqual(set(selected(copy, paths=list(catalog.DATA_PREVIEW_ACTIVE_SCOPE))), CHECKS)
            for name in catalog.DATA_PREVIEW_GUARDS:
                target = copy / name; raw = target.read_bytes()
                target.write_bytes(raw + b"\n// source drift\n")
                for scope in (catalog.DATA_PREVIEW_SCOPE, catalog.DATA_PREVIEW_ACTIVE_SCOPE):
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy, paths=list(scope))["control-plane"]["argv"])
                target.write_bytes(raw)
            target = copy / "dev-tools/helpers/run_vitest_checks.mjs"; raw = target.read_bytes()
            target.unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
            target.mkdir()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(copy)["control-plane"]["argv"])
            target.rmdir(); target.write_bytes(raw)
            self.assertEqual(set(selected(copy)), CHECKS)


if __name__ == "__main__":
    unittest.main()
