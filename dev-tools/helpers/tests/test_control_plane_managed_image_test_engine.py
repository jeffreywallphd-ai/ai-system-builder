"""The trusted image fixture cannot narrow unrelated server-root changes."""
from pathlib import Path
import tempfile
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture",
    "managed-image-host-definition-unit", "managed-image-host-definition-types"]


def selected(paths=None, required=GATES):
    return {row["id"]: row for row in catalog.plan(ROOT,
        list(catalog.MANAGED_IMAGE_TEST_ENGINE_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class ManagedImageTestEngineTests(unittest.TestCase):
    def test_exact_source_preserves_whole_related_programs_types_build_and_no_actual(self):
        rows = selected()
        self.assertEqual(set(rows), catalog.MANAGED_IMAGE_TEST_ENGINE_CHECKS)
        for name in catalog.MANAGED_IMAGE_TEST_ENGINE_TESTS:
            self.assertIn(name, rows["managed-image-test-engine-unit"]["argv"])
        for name in catalog.MANAGED_IMAGE_TEST_ENGINE_TYPES:
            self.assertIn(name, rows["managed-image-test-engine-types"]["argv"])
        self.assertIn("--strict", rows["managed-image-test-engine-types"]["argv"])
        typed = rows["managed-image-test-engine-types"]["argv"]
        self.assertEqual(typed[typed.index("--module") + 1], "ESNext")
        self.assertEqual(typed[typed.index("--moduleResolution") + 1], "bundler")
        production = rows["headless-managed-image-sources-types"]["argv"]
        self.assertEqual(production[production.index("--module") + 1], "commonjs")
        for name in catalog.MANAGED_IMAGE_SOURCES_NODE_TESTS:
            self.assertIn(name, rows["headless-managed-image-sources-unit"]["argv"])
        for name in catalog.MANAGED_IMAGE_HOST_DEFINITION_TESTS:
            self.assertIn(name, rows["managed-image-host-definition-unit"]["argv"])
        for name in catalog.MANAGED_IMAGE_INPUT_PROFILE_TESTS:
            self.assertIn(name, rows["managed-image-profile-unit"]["argv"])
        self.assertIn("managed-assistant-journey-server-build", rows)
        for name in catalog.MANAGED_IMAGE_TEST_ENGINE_CONTROLLERS:
            self.assertIn(name, rows["control-plane"]["argv"])
        for row in rows.values():
            self.assertFalse(any(arg in {"--run-managed", "--run-desktop", "test:all", "--test-name-pattern"}
                for arg in row["argv"]))

    def test_partial_duplicate_foreign_and_explicit_broader_intent_stay_conservative(self):
        scope = list(catalog.MANAGED_IMAGE_TEST_ENGINE_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + [scope[0]], GATES),
            (scope + ["apps/server/src/server.ts"], GATES), (scope, GATES + ["control-plane"]),
            (scope, GATES + ["focused-tests"])):
            with self.subTest(paths=paths[-1], required=required):
                rows = selected(paths, required)
                self.assertNotEqual(set(rows), catalog.MANAGED_IMAGE_TEST_ENGINE_CHECKS)
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", rows["control-plane"]["argv"])

    def test_every_support_file_is_required_after_bounded_automatic_presence(self):
        entry = catalog.PUBLISHED_FORM_CHECKS["managed-image-test-engine-unit"]
        self.assertLessEqual(len(entry["automatic_required_files"]), 16)
        self.assertTrue(catalog._automatic_files_available(ROOT, entry))
        original = catalog._automatic_files_available
        # A file outside the automatic 16 still has to pass the full guard.
        last = catalog.MANAGED_IMAGE_TEST_ENGINE_REQUIRED[-1]
        self.assertNotIn(last, entry["automatic_required_files"])
        def available(root, check):
            return last not in check.get("automatic_required_files", ()) and original(root, check)
        with patch.object(catalog, "_automatic_files_available", side_effect=available):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected()["control-plane"]["argv"])
        with patch.object(catalog, "_DeferredSupport", return_value=False):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected()["control-plane"]["argv"])

    def test_reversible_original_roots_reject_any_unrelated_delta_or_missing_source(self):
        guards = catalog.MANAGED_IMAGE_TEST_ENGINE_GUARDS
        self.assertEqual(set(guards), {"apps/server/src/createServer.ts", "modules/hosts/server/composition/composeServerHost.ts"})
        self.assertTrue(catalog._asset_bridge_only(ROOT, list(guards), guards))
        with tempfile.TemporaryDirectory(prefix="image-root-guard-") as directory:
            root = Path(directory)
            for name in guards:
                target = root / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text((ROOT / name).read_text(encoding="utf-8"), encoding="utf-8")
            self.assertTrue(catalog._asset_bridge_only(root, list(guards), guards))
            for name in guards:
                target = root / name
                original = target.read_text(encoding="utf-8")
                target.write_text(original + "\n// unrelated authorization change\n", encoding="utf-8")
                self.assertFalse(catalog._asset_bridge_only(root, list(guards), guards))
                target.write_text(original, encoding="utf-8")
            target.unlink()
            self.assertFalse(catalog._asset_bridge_only(root, list(guards), guards))
        with patch.object(catalog, "_asset_bridge_only", return_value=False):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected()["control-plane"]["argv"])

    def test_explicit_actual_execution_is_never_discarded_or_automatically_selected(self):
        self.assertNotIn("managed-image-host-actual", selected())
        rows = selected(required=GATES + ["managed-image-host-actual"])
        self.assertIn("managed-image-host-actual", rows)
        self.assertEqual(rows["managed-image-host-actual"]["argv"][-1], "--run-managed")
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", rows["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
