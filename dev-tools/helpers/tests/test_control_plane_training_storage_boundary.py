"""Closed no-model training storage/shutdown regression profile."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class TrainingStorageBoundaryTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    def select(self, paths, required=("control-plane",)):
        return {r["id"]: r for r in catalog.plan(self.root, list(paths), list(required), "a" * 64)["selected"]}
    def test_complete_scope_runs_original_boundary_both_roots_and_types_without_actual_model(self):
        rows = self.select(catalog.TRAINING_STORAGE_BOUNDARY_SCOPE, ("architecture",))
        for name in ("unit", "ui", "types"): self.assertIn("headless-training-storage-boundary-" + name, rows)
        for path in catalog.TRAINING_STORAGE_BOUNDARY_UI: self.assertIn(path, rows["headless-training-storage-boundary-ui"]["argv"])
        for path in catalog.TRAINING_STORAGE_BOUNDARY_CODE: self.assertIn(path, rows["headless-training-storage-boundary-types"]["argv"])
        self.assertIn("test_control_plane_training_storage_boundary.", rows["control-plane"]["argv"])
        for name in ("focused-tests", "completion-all", "headless-training-bounded-feature", "headless-public-model-host-desktop"):
            self.assertNotIn(name, rows)
        for number in range(1, 4): self.assertNotIn("headless-public-model-verification-" + str(number), rows)
    def test_unknown_and_explicit_generic_scopes_preserve_fallback(self):
        scope = catalog.TRAINING_STORAGE_BOUNDARY_SCOPE
        self.assertIn("focused-tests", self.select([*scope, "modules/unknown.ts"]))
        self.assertIn("focused-tests", self.select(scope, ("control-plane", "focused-tests")))
    def test_missing_required_file_retains_fallback(self):
        original = catalog._automatic_files_available
        for missing in catalog.TRAINING_STORAGE_BOUNDARY_REQUIRED:
            with self.subTest(missing=missing), patch.object(catalog, "_automatic_files_available",
                side_effect=lambda root, check: False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                rows = self.select(catalog.TRAINING_STORAGE_BOUNDARY_SCOPE)
                self.assertNotIn("headless-training-storage-boundary-unit", rows); self.assertIn("focused-tests", rows)


if __name__ == "__main__": unittest.main()
