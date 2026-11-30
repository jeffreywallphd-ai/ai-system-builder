"""Installed-only host startup checks preserve authority and focused coverage."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class InstalledStartupAdmissionRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    identity = "headless-installed-startup-admission-unit"

    def selected(self, root, paths, required=("architecture",)):
        return {row["id"]: row for row in catalog.plan(root, list(paths), list(required), "a" * 64)["selected"]}

    def test_exact_new_sources_run_original_host_supervisor_regressions_and_strict_types(self):
        profile = catalog.PUBLISHED_FORM_CHECKS[self.identity]
        for source in profile["automatic_sources"]:
            selected = self.selected(self.root, [source])
            self.assertIn(self.identity, selected)
            self.assertIn(self.identity.replace("-unit", "-types"), selected)
            self.assertIn("--strict", selected[self.identity.replace("-unit", "-types")]["argv"])
            self.assertIn("--test-concurrency=1", selected[self.identity]["argv"])
            for name in profile["automatic_required_files"][-3:]:
                self.assertIn(name, selected[self.identity]["argv"])
            for forbidden in ("completion-all", "completion-standard-and-e2e", "headless-training-bounded-feature",
                              "headless-bounded-training-feature", "headless-bounded-text-feature", "headless-public-model-download-journeys"):
                self.assertNotIn(forbidden, selected)

    def test_shared_root_only_changes_cannot_claim_the_new_helper_profile(self):
        for name in ("modules/hosts/desktop/composition/composeDesktopRuntimeTaskFeature.ts",
                     "modules/hosts/server/composition/composeServerHost.ts"):
            self.assertNotIn(self.identity, self.selected(self.root, [name]))
        profile = catalog.PUBLISHED_FORM_CHECKS[self.identity]
        selected = self.selected(self.root, [*profile["automatic_sources"], "modules/hosts/shared/unknown.ts"])
        self.assertIn("focused-tests", selected)

    def test_only_complete_known_scope_selects_related_controller_modules(self):
        paths = list(catalog.PUBLISHED_FORM_CHECKS[self.identity]["sources"])
        selected = self.selected(self.root, paths, ["architecture"])
        argv = selected["control-plane"]["argv"]
        for pattern in ("test_control_plane_installed_startup_admission.",
                        "test_control_plane_headless_model_source_application.", "test_control_plane_focused."):
            self.assertIn(pattern, argv)
        for changed, required in (
            (paths + ['modules/hosts/shared/unknown.ts'], ['control-plane']),
            (paths, ['focused-tests']),
            (paths[1:], ['control-plane']),
            (paths + ['modules/hosts/shared/unknown.ts'], ('architecture',)),
            (paths[1:], ('architecture',)),
            (paths + ['modules/hosts/shared/unknown.ts'], ['architecture']),
            (paths[1:], ['architecture']),
        ):
            self.assertNotIn("-k", self.selected(self.root, changed, required)["control-plane"]["argv"])

    def test_missing_or_directory_support_refuses_automatic_profile(self):
        profile = catalog.PUBLISHED_FORM_CHECKS[self.identity]
        with tempfile.TemporaryDirectory(prefix="installed-startup-routing-") as temporary:
            root = Path(temporary)
            config = "dev-tools/config/contributor-check-profiles.json"
            (root / config).parent.mkdir(parents=True)
            (root / config).write_bytes((self.root / config).read_bytes())
            for name in profile["automatic_required_files"]:
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text("// inert support, never executed\n")
            source = profile["automatic_sources"][0]
            self.assertIn(self.identity, self.selected(root, [source]))
            for name in profile["automatic_required_files"]:
                target = root / name; target.unlink()
                self.assertNotIn(self.identity, self.selected(root, [source]))
                target.mkdir(); self.assertNotIn(self.identity, self.selected(root, [source])); target.rmdir()
                target.write_text("// inert support, never executed\n")


if __name__ == "__main__":
    unittest.main()
