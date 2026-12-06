"""The private organization credential cohort retains original host owners."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
SCOPE = list(catalog.ASSISTANT_ORGANIZATION_CREDENTIAL_SCOPE)
REQUIRED = ["documentation", "agent-support", "architecture"]
NATIVE = "assistant-organization-credential-unit"
TYPES = "assistant-organization-credential-types"
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_assistant_organization_credentials"


def selected(paths=SCOPE, required=REQUIRED, root=ROOT):
    return {row["id"]: row for row in catalog.plan(root, paths, required, "a" * 64)["selected"]}


class AssistantOrganizationCredentialRoutingTests(unittest.TestCase):
    def test_exact_component_uses_fixed_commands_and_preserves_original_host_coverage(self):
        checks = selected()
        self.assertEqual(set(checks), {NATIVE, TYPES, "documentation", "agent-support", "architecture", "control-plane"})
        self.assertEqual(checks[NATIVE]["argv"], ["node", "--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.ASSISTANT_ORGANIZATION_CREDENTIAL_TESTS])
        for path in ("modules/adapters/security/credentials/tests/organization-assistant-credentials.unit.test.ts",
                     "modules/adapters/security/credentials/tests/assistant-secrets-store.unit.test.ts",
                     "modules/hosts/server/composition/tests/composeServerProviderCredentials.unit.test.ts",
                     "modules/hosts/desktop/composition/tests/desktop-assistant-settings.unit.test.ts",
                     "modules/adapters/transport/ipc-electron/tests/application-settings-stack.integration.test.ts"):
            self.assertIn(path, checks[NATIVE]["argv"])
        self.assertIn("--strict", checks[TYPES]["argv"])
        for path in SCOPE:
            if path.endswith(".ts"): self.assertIn(path, checks[TYPES]["argv"])
        for path in catalog.ASSISTANT_ORGANIZATION_CREDENTIAL_TYPES: self.assertIn(path, checks[TYPES]["argv"])
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        self.assertIn("dev-tools.helpers.tests.test_control_plane_assistant_desktop_settings", checks["control-plane"]["argv"])
        self.assertIn("dev-tools.helpers.tests.test_control_plane_focused", checks["control-plane"]["argv"])
        plan = catalog.plan(ROOT, SCOPE, REQUIRED, "a" * 64)
        self.assertTrue(all(plan["coverage"][path] for path in SCOPE))
        self.assertFalse(any("composeDesktopHost.ts" == Path(path).name or "composeServerHost.ts" == Path(path).name for path in SCOPE))
        self.assertFalse(any(key.startswith("completion-") for key in checks))

    def test_unknown_partial_shared_root_and_explicit_broad_requests_keep_generic_controller(self):
        for paths, required in ((SCOPE[:-1], REQUIRED), (SCOPE + ["modules/domain/unrelated.ts"], REQUIRED),
                                (["dev-tools/helpers/control_plane/catalog.py"], REQUIRED),
                                (SCOPE + ["modules/hosts/server/composition/composeServerHost.ts"], REQUIRED),
                                (SCOPE, REQUIRED + ["focused-tests"]), (SCOPE, REQUIRED + ["control-plane"]),
                                (SCOPE, REQUIRED + ["evaluation"])):
            with self.subTest(paths=len(paths), required=required):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, required)["control-plane"]["argv"])

    def test_all_support_batches_are_required_and_nonregular_support_never_gets_narrow_coverage(self):
        parent = ROOT / ".local-codex/t"; parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.ASSISTANT_ORGANIZATION_CREDENTIAL_REQUIRED:
                path = root/name; path.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(ROOT/name, path)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            self.assertGreater(len(catalog.ASSISTANT_ORGANIZATION_CREDENTIAL_REQUIRED), 16)
            path = root/catalog.ASSISTANT_ORGANIZATION_CREDENTIAL_REQUIRED[-1]
            original = path.read_bytes(); path.unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"])
            path.mkdir()
            try:
                try: checks = selected(root=root)
                except OSError: checks = None
                if checks is not None:
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
            finally: path.rmdir(); path.write_bytes(original)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])


if __name__ == "__main__": unittest.main()
