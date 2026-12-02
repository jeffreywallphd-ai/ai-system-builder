"""Conversation design requires original resource policy and closed legacy admission."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class ConversationDesignRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("architecture",), root=None):
        return {row["id"]: row for row in catalog.plan(root or self.root, list(paths), list(required), "d" * 64)["selected"]}

    def fixture(self, root):
        for name in set(catalog.CONVERSATION_DESIGN_REQUIRED + catalog.CONVERSATION_DESIGN_CONTROLLERS +
                        ("dev-tools/config/contributor-check-profiles.json",)):
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((self.root / name).read_bytes())

    def test_complete_scope_runs_public_boundaries_related_owners_types_and_server_build(self):
        checks = self.select(catalog.CONVERSATION_DESIGN_SCOPE)
        self.assertEqual(checks["headless-conversation-design-unit"]["argv"][1:],
            ["--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.CONVERSATION_DESIGN_TESTS])
        for name in catalog.CONVERSATION_DESIGN_NEW_TESTS:
            self.assertIn(name, checks["headless-conversation-design-types"]["argv"])
        self.assertIn("--strict", checks["headless-conversation-design-types"]["argv"])
        self.assertIn("--strict", checks["headless-conversation-design-mcp-types"]["argv"])
        self.assertIn("apps/server/tsconfig.json", checks["headless-conversation-design-server-build"]["argv"])
        self.assertEqual(checks["control-plane"]["argv"][1:], ["-B", "-m", "unittest", *catalog.CONVERSATION_DESIGN_CONTROLLERS])
        for name in ("focused-tests", "completion-all", "completion-standardande2e", "headless-bounded-text-feature",
                     "headless-desktop-asset-workflow-journey", "headless-managed-asset-workflow-journey"):
            self.assertNotIn(name, checks)

    def test_sources_and_own_controller_require_public_family_checks(self):
        for name in catalog.CONVERSATION_DESIGN_CODE + catalog.CONVERSATION_DESIGN_NEW_TESTS + (catalog.CONVERSATION_DESIGN_CONTROLLER,):
            checks = self.select([name])
            for identity in ("headless-conversation-design-unit", "headless-conversation-design-types",
                             "headless-conversation-design-mcp-types", "headless-conversation-design-server-build", "headless-conversation-design-thin-types", "headless-conversation-design-thin-build"):
                self.assertIn(identity, checks)

    def test_legacy_colocated_profiles_cannot_discard_new_public_coverage(self):
        for paths in (catalog.SYSTEM_DESIGN_PUBLIC_SAVE_SCOPE, catalog.SYSTEM_DESIGN_PUBLIC_SCOPE, catalog.SYSTEM_DESIGN_OWNER_SCOPE, catalog.SYSTEM_DESIGN_PREPARATION_SCOPE, catalog.SYSTEM_DESIGN_EXECUTION_SCOPE, catalog.SYSTEM_LIFECYCLE_PUBLIC_SCOPE):
            checks = self.select(paths)
            for identity in ("headless-conversation-design-unit", "headless-conversation-design-types",
                             "headless-conversation-design-mcp-types", "headless-conversation-design-server-build", "headless-conversation-design-thin-types", "headless-conversation-design-thin-build"):
                self.assertIn(identity, checks)

    def test_unknown_and_explicit_generic_requests_keep_original_checks(self):
        for required in (("control-plane",), ("focused-tests",)):
            checks = self.select(catalog.CONVERSATION_DESIGN_SCOPE, required)
            self.assertNotIn(catalog.CONVERSATION_DESIGN_CONTROLLER, checks["control-plane"]["argv"])
        checks = self.select((*catalog.CONVERSATION_DESIGN_SCOPE, "modules/domain/synthetic-unrelated.ts"))
        self.assertNotIn(catalog.CONVERSATION_DESIGN_CONTROLLER, checks["control-plane"]["argv"])

    def test_unrelated_shared_source_changes_refuse_narrowing(self):
        with tempfile.TemporaryDirectory(prefix="system-design-public-guards-") as temporary:
            root = Path(temporary)
            self.fixture(root)
            self.assertIn(catalog.CONVERSATION_DESIGN_CONTROLLER,
                self.select(catalog.CONVERSATION_DESIGN_SCOPE, root=root)["control-plane"]["argv"])
            for name in catalog.CONVERSATION_DESIGN_GUARDS:
                target = root / name
                original = target.read_bytes()
                target.write_bytes(original + b"\n// unrelated change outside the reviewed design preparation\n")
                self.assertNotIn(catalog.CONVERSATION_DESIGN_CONTROLLER,
                    self.select(catalog.CONVERSATION_DESIGN_SCOPE, root=root)["control-plane"]["argv"], name)
                target.write_bytes(original)

    def test_missing_or_nonregular_support_keeps_fallback_or_rejects_policy_plan(self):
        with tempfile.TemporaryDirectory(prefix="system-design-public-support-") as temporary:
            root = Path(temporary)
            self.fixture(root)
            for name in set(catalog.CONVERSATION_DESIGN_REQUIRED + catalog.CONVERSATION_DESIGN_CONTROLLERS):
                target = root / name
                original = target.read_bytes()
                target.unlink()
                for directory in (False, True):
                    if directory:
                        target.mkdir()
                    if directory and name in catalog.CONVERSATION_DESIGN_CONTROLLERS:
                        with self.assertRaises(OSError):
                            self.select(catalog.CONVERSATION_DESIGN_SCOPE, root=root)
                    else:
                        checks = self.select(catalog.CONVERSATION_DESIGN_SCOPE, root=root)
                        self.assertNotIn(catalog.CONVERSATION_DESIGN_CONTROLLER, checks["control-plane"]["argv"], name)
                    if directory:
                        target.rmdir()
                target.write_bytes(original)


    def test_routing_preserves_resource_guard_and_legacy_authoring_regressions(self):
        checks = self.select(catalog.CONVERSATION_DESIGN_SCOPE)
        command = checks["headless-conversation-design-unit"]["argv"]
        for name in ("modules/hosts/shared/composition/tests/headless-conversation-design-public.unit.test.ts",
                     "modules/application/use-cases/system-builder/tests/headless-semantic-edit.unit.test.ts",
                     "modules/application/use-cases/system-builder/tests/headless-system-authoring.unit.test.ts",
                     "modules/hosts/desktop/composition/tests/desktop-headless-authoring.unit.test.ts",
                     "modules/hosts/server/composition/tests/managed-headless-authoring.unit.test.ts",
                     "modules/adapters/transport/headless-mcp/tests/headless-system-design-approval.unit.test.ts",
                     "modules/ui/shared/headless/tests/HeadlessSystemDesignApproval.interaction.ui.test.tsx"):
            self.assertIn(name, command)
        self.assertIn("headless-system-design-preparation-unit", checks)
        self.assertIn("headless-system-design-preparation-types", checks)
        self.assertIn("apps/thin-client/tsconfig.json", checks["headless-conversation-design-thin-types"]["argv"])
        self.assertIn("apps/thin-client", checks["headless-conversation-design-thin-build"]["argv"])


if __name__ == "__main__":
    unittest.main()
