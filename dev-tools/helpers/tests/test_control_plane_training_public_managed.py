"""Managed training coverage stays focused and preserves genuine host qualification."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from control_plane.common import read_json
from control_plane.projection import project
from control_plane.records import Records
from control_plane.supporting_work import load_support_registry
from control_plane.user_presentation import user_project
from control_plane.roadmap_state import read_roadmap_state


class ManagedTrainingPublicRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, requested=("control-plane",)):
        return {row["id"]: row for row in catalog.plan(self.root, list(paths), list(requested), "a" * 64)["selected"]}

    def test_real_root_authenticated_sdk_and_original_compatibility_are_executed(self):
        rows = self.select(catalog.TRAINING_PUBLIC_MANAGED_SCOPE, ("architecture", "headless-training-public-managed-unit"))
        for name in ("headless-training-public-managed-unit", "headless-training-public-managed-ui", "headless-training-public-managed-types"):
            self.assertIn(name, rows)
        for path in catalog.TRAINING_PUBLIC_MANAGED_NODE_TESTS:
            self.assertIn(path, rows["headless-training-public-managed-unit"]["argv"])
        for path in catalog.TRAINING_PUBLIC_MANAGED_UI_TESTS:
            self.assertIn(path, rows["headless-training-public-managed-ui"]["argv"])
            self.assertIn(path, rows["headless-training-public-managed-types"]["argv"])
        for path in catalog.TRAINING_PUBLIC_MANAGED_CODE:
            if path.endswith(".ts"):
                self.assertIn(path, rows["headless-training-public-managed-types"]["argv"])
        self.assertIn("test_control_plane_training_public_managed.", rows["control-plane"]["argv"])
        for check in ("focused-tests", "completion-all", "completion-standardande2e", "headless-training-bounded-feature"):
            self.assertNotIn(check, rows)

    def test_unknown_explicit_generic_and_incomplete_scopes_keep_fallback(self):
        scope = catalog.TRAINING_PUBLIC_MANAGED_SCOPE
        self.assertIn("focused-tests", self.select([*scope, "modules/unrelated-unknown.ts"]))
        self.assertIn("focused-tests", self.select(scope, ("control-plane", "focused-tests")))
        for paths in (["dev-tools/helpers/control_plane/catalog.py"], [p for p in scope if p != "modules/hosts/server/composition/composeServerHost.ts"]):
            self.assertNotIn("test_control_plane_training_public_managed.", self.select(paths)["control-plane"]["argv"])

    def test_every_required_batch_and_missing_file_is_checked(self):
        original = catalog._automatic_files_available
        for missing in set(catalog.TRAINING_PUBLIC_MANAGED_REQUIRED):
            with self.subTest(missing=missing), patch.object(catalog, "_automatic_files_available",
                side_effect=lambda root, check: False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                rows = self.select(catalog.TRAINING_PUBLIC_MANAGED_SCOPE)
                self.assertNotIn("headless-training-public-managed-unit", rows)
                self.assertNotIn("test_control_plane_training_public_managed.", rows["control-plane"]["argv"])

    def test_retained_task76_support_bindings_plain_copy_and_bounded_views_load(self):
        # Validate actual versioned root/part digests, not just file presence.
        registry = load_support_registry(self.root)
        matches = [row for row in registry["links"] if row.get("work_id") == "headless-desktop-approved-training-20261128-r5"]
        self.assertGreaterEqual(len(registry["links"]), 1009)
        self.assertEqual(len(matches), 3)
        state = read_roadmap_state(self.root, ".implementation-roadmaps/headless-skills-ui-takeover/state.json")
        completed = [row for row in state["chunks"] if row["chunkId"] == "connect-desktop-approved-training"]
        self.assertEqual(len(completed), 1)
        self.assertEqual(completed[0]["workProof"]["workId"], "headless-desktop-approved-training-20261128-r5")
        page = {"view": "roadmaps", "page": 1, "roadmap": "headless-skills-ui-takeover"}
        # Local receipt availability is independent of portable declaration/copy
        # integrity. These views grant no qualification and need no private store.
        with patch.object(Records, "load", return_value=Records.empty()):
            technical = project(self.root, page=page)
            user = user_project(self.root, page=page)
        self.assertEqual(technical["diagnostics"], [])
        self.assertEqual(user["diagnostics"], [])
        self.assertEqual(len(user["roadmaps"]), 1)


if __name__ == "__main__":
    unittest.main()
