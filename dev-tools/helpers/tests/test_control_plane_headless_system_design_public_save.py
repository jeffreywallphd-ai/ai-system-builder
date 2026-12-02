"""Approved public design Save requires original owners and conservative routing."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class SystemDesignPublicSaveRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("architecture",), root=None):
        return {row["id"]: row for row in catalog.plan(root or self.root, list(paths), list(required), "d" * 64)["selected"]}

    def fixture(self, root):
        for name in set(catalog.SYSTEM_DESIGN_PUBLIC_SAVE_REQUIRED + catalog.SYSTEM_DESIGN_PUBLIC_SAVE_CONTROLLERS +
                        ("dev-tools/config/contributor-check-profiles.json",)):
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((self.root / name).read_bytes())

    def test_complete_scope_runs_public_boundaries_related_owners_types_and_server_build(self):
        checks = self.select(catalog.SYSTEM_DESIGN_PUBLIC_SAVE_SCOPE)
        self.assertEqual(checks["headless-system-design-public-save-unit"]["argv"][1:],
            ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.SYSTEM_DESIGN_PUBLIC_SAVE_TESTS])
        for name in catalog.SYSTEM_DESIGN_PUBLIC_SAVE_NEW_TESTS:
            self.assertIn(name, checks["headless-system-design-public-save-types"]["argv"])
        self.assertIn("--strict", checks["headless-system-design-public-save-types"]["argv"])
        self.assertIn("--strict", checks["headless-system-design-public-mcp-types"]["argv"])
        self.assertIn("apps/server/tsconfig.json", checks["headless-system-design-public-server-build"]["argv"])
        self.assertIn("apps/thin-client/tsconfig.json", checks["headless-system-design-public-save-thin-client-types"]["argv"])
        bootstrap = "modules/hosts/shared/composition/tests/headless-context-result-bootstrap.unit.test.ts"
        self.assertNotIn(bootstrap, checks["headless-system-design-public-save-unit"]["argv"])
        self.assertEqual(checks["headless-system-design-public-save-bootstrap"]["argv"][1:],
            ["dev-tools/helpers/run_vitest_checks.mjs", "--", bootstrap])
        compatibility = checks["headless-system-design-public-save-compatibility"]["argv"]
        self.assertIn("modules/hosts/shared/composition/tests/headless-model-training-host-review.unit.test.ts", compatibility)
        self.assertIn("modules/hosts/shared/composition/tests/headless-context-result-execution.unit.test.ts", compatibility)
        self.assertIn("modules/hosts/shared/composition/tests/headless-asset-plan-public-owners.unit.test.ts", compatibility)
        self.assertEqual(checks["control-plane"]["argv"][1:], ["-B", "-m", "unittest", *catalog.SYSTEM_DESIGN_PUBLIC_SAVE_CONTROLLERS])
        for name in ("focused-tests", "completion-all", "completion-standardande2e", "headless-bounded-text-feature",
                     "headless-desktop-asset-workflow-journey", "headless-managed-asset-workflow-journey"):
            self.assertNotIn(name, checks)

    def test_sources_and_own_controller_require_public_family_checks(self):
        for name in catalog.SYSTEM_DESIGN_PUBLIC_SAVE_CODE + catalog.SYSTEM_DESIGN_PUBLIC_SAVE_NEW_TESTS + (catalog.SYSTEM_DESIGN_PUBLIC_SAVE_CONTROLLER,):
            checks = self.select([name])
            for identity in ("headless-system-design-public-save-unit", "headless-system-design-public-save-types",
                             "headless-system-design-public-save-thin-client-build"):
                self.assertIn(identity, checks)

    def test_legacy_colocated_profiles_cannot_discard_new_public_coverage(self):
        for paths in (catalog.SYSTEM_DESIGN_PUBLIC_SCOPE, catalog.SYSTEM_DESIGN_OWNER_SCOPE, catalog.SYSTEM_DESIGN_PREPARATION_SCOPE, catalog.SYSTEM_LIFECYCLE_PUBLIC_SCOPE):
            checks = self.select(paths)
            for identity in ("headless-system-design-public-save-unit", "headless-system-design-public-save-types",
                             "headless-system-design-public-save-thin-client-build"):
                self.assertIn(identity, checks)

    def test_unknown_and_explicit_generic_requests_keep_original_checks(self):
        for required in (("control-plane",), ("focused-tests",)):
            checks = self.select(catalog.SYSTEM_DESIGN_PUBLIC_SAVE_SCOPE, required)
            self.assertNotIn(catalog.SYSTEM_DESIGN_PUBLIC_SAVE_CONTROLLER, checks["control-plane"]["argv"])
        checks = self.select((*catalog.SYSTEM_DESIGN_PUBLIC_SAVE_SCOPE, "modules/domain/synthetic-unrelated.ts"))
        self.assertNotIn(catalog.SYSTEM_DESIGN_PUBLIC_SAVE_CONTROLLER, checks["control-plane"]["argv"])

    def test_unrelated_shared_source_changes_refuse_narrowing(self):
        with tempfile.TemporaryDirectory(prefix="system-design-public-guards-") as temporary:
            root = Path(temporary)
            self.fixture(root)
            self.assertIn(catalog.SYSTEM_DESIGN_PUBLIC_SAVE_CONTROLLER,
                self.select(catalog.SYSTEM_DESIGN_PUBLIC_SAVE_SCOPE, root=root)["control-plane"]["argv"])
            for name in catalog.SYSTEM_DESIGN_PUBLIC_SAVE_GUARDS:
                target = root / name
                original = target.read_bytes()
                target.write_bytes(original + b"\n// unrelated change outside the reviewed design preparation\n")
                self.assertNotIn(catalog.SYSTEM_DESIGN_PUBLIC_SAVE_CONTROLLER,
                    self.select(catalog.SYSTEM_DESIGN_PUBLIC_SAVE_SCOPE, root=root)["control-plane"]["argv"], name)
                target.write_bytes(original)

    def test_missing_or_nonregular_support_keeps_fallback_or_rejects_policy_plan(self):
        with tempfile.TemporaryDirectory(prefix="system-design-public-support-") as temporary:
            root = Path(temporary)
            self.fixture(root)
            for name in set(catalog.SYSTEM_DESIGN_PUBLIC_SAVE_REQUIRED + catalog.SYSTEM_DESIGN_PUBLIC_SAVE_CONTROLLERS):
                target = root / name
                original = target.read_bytes()
                target.unlink()
                for directory in (False, True):
                    if directory:
                        target.mkdir()
                    if directory and name in catalog.SYSTEM_DESIGN_PUBLIC_SAVE_CONTROLLERS:
                        with self.assertRaises(OSError):
                            self.select(catalog.SYSTEM_DESIGN_PUBLIC_SAVE_SCOPE, root=root)
                    else:
                        checks = self.select(catalog.SYSTEM_DESIGN_PUBLIC_SAVE_SCOPE, root=root)
                        self.assertNotIn(catalog.SYSTEM_DESIGN_PUBLIC_SAVE_CONTROLLER, checks["control-plane"]["argv"], name)
                    if directory:
                        target.rmdir()
                target.write_bytes(original)


if __name__ == "__main__":
    unittest.main()
