"""Exact Managed Settings source, Root and support-append feature checks."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
SCOPE = list(catalog.ASSISTANT_MANAGED_SETTINGS_SCOPE)
REQUIRED = ["documentation", "agent-support", "architecture"]
NATIVE = "assistant-managed-settings-unit"
TYPES = "assistant-managed-settings-types"
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_assistant_managed_settings"
FEATURES = {"assistant-managed-settings-" + name for name in ("unit", "types", "ui", "server-build", "thin-types", "thin-build")}


def selected(paths=SCOPE, required=REQUIRED, root=ROOT):
    return {row["id"]: row for row in catalog.plan(root, paths, required, "a" * 64)["selected"]}


class AssistantManagedSettingsRoutingTests(unittest.TestCase):
    def test_registered_fixed_commands_keep_original_owners_and_changed_strict_types(self):
        checks = selected()
        self.assertTrue(FEATURES <= set(checks))
        self.assertEqual(checks[NATIVE]["argv"], ["node", "--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.ASSISTANT_MANAGED_SETTINGS_TESTS])
        for name in ("modules/application/use-cases/settings/settings-request-context.unit.test.ts",
                     "modules/hosts/server/composition/tests/managed-assistant-settings.unit.test.ts",
                     "modules/hosts/server/composition/tests/composeServerHost.unit.test.ts",
                     "modules/adapters/transport/ipc-electron/tests/application-settings-stack.integration.test.ts",
                     "modules/adapters/security/credentials/tests/organization-assistant-credentials.unit.test.ts"):
            self.assertIn(name, checks[NATIVE]["argv"])
        self.assertIn("--strict", checks[TYPES]["argv"])
        for name in SCOPE:
            if name.endswith((".ts", ".tsx")): self.assertIn(name, checks[TYPES]["argv"])
        self.assertEqual(checks["assistant-managed-settings-ui"]["argv"], ["node", "dev-tools/helpers/run_vitest_checks.mjs", "--", *catalog.ASSISTANT_MANAGED_SETTINGS_UI])
        self.assertEqual(checks["assistant-managed-settings-server-build"]["argv"], ["node", "node_modules/typescript/bin/tsc", "-p", "apps/server/tsconfig.json"])
        self.assertEqual(checks["assistant-managed-settings-thin-types"]["argv"], ["node", "node_modules/typescript/bin/tsc", "-p", "apps/thin-client/tsconfig.json"])
        self.assertEqual(checks["assistant-managed-settings-thin-build"]["argv"], ["node", "node_modules/vite/bin/vite.js", "build", "apps/thin-client", "--config", "apps/thin-client/vite.config.ts"])
        supported = (catalog._asset_bridge_only(ROOT, SCOPE, catalog.ASSISTANT_MANAGED_SETTINGS_GUARDS)
                     and bool(catalog._DeferredSupport(ROOT, catalog.ASSISTANT_MANAGED_SETTINGS_REQUIRED)))
        if supported:
            self.assertEqual(set(checks), FEATURES | {"documentation", "agent-support", "architecture", "control-plane"})
            for module in (CONTROLLER, "dev-tools.helpers.tests.test_control_plane_assistant_organization_credentials",
                           "dev-tools.helpers.tests.test_control_plane_assistant_desktop_settings",
                           "dev-tools.helpers.tests.test_control_plane_supporting_work", "dev-tools.helpers.tests.test_control_plane_focused"):
                self.assertIn(module, checks["control-plane"]["argv"])
            self.assertTrue(all(catalog.plan(ROOT, SCOPE, REQUIRED, "a" * 64)["coverage"][name] for name in SCOPE))
        else:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
        self.assertFalse(any(identity.startswith("completion-") for identity in checks))

    def test_unknown_partial_explicit_broad_or_changed_guards_keep_generic_controller(self):
        for paths, required in ((SCOPE[:-1], REQUIRED), (SCOPE + ["modules/domain/unrelated.ts"], REQUIRED),
                                (["dev-tools/helpers/control_plane/catalog.py"], REQUIRED),
                                (SCOPE, REQUIRED + ["control-plane"]), (SCOPE, REQUIRED + ["focused-tests"]),
                                (SCOPE, REQUIRED + ["evaluation"])):
            with self.subTest(paths=len(paths), required=required):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, required)["control-plane"]["argv"])
        with mock.patch.object(catalog, "_asset_bridge_only", return_value=False):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected()["control-plane"]["argv"])

    def test_all_sixty_support_entries_and_original_root_registry_guards_are_mandatory(self):
        parent = ROOT/".local-codex/t"; parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory); self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.ASSISTANT_MANAGED_SETTINGS_REQUIRED:
                path = root/name; path.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(ROOT/name, path)
            with mock.patch.object(catalog, "_asset_bridge_only", return_value=True):
                self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
                for offset in (16, 32, 48, len(catalog.ASSISTANT_MANAGED_SETTINGS_REQUIRED)-1):
                    path = root/catalog.ASSISTANT_MANAGED_SETTINGS_REQUIRED[offset]
                    original = path.read_bytes(); path.unlink()
                    try: self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"])
                    finally: path.write_bytes(original)
                path = root/catalog.ASSISTANT_MANAGED_SETTINGS_REQUIRED[-1]; original = path.read_bytes(); path.unlink(); path.mkdir()
                try:
                    try: checks = selected(root=root)
                    except OSError: checks = None
                    if checks is not None: self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
                finally: path.rmdir(); path.write_bytes(original)
            for name in catalog.ASSISTANT_MANAGED_SETTINGS_GUARDS:
                path = root/name; original = path.read_bytes(); path.write_bytes(original+b"\n")
                try: self.assertFalse(catalog._asset_bridge_only(root, SCOPE, catalog.ASSISTANT_MANAGED_SETTINGS_GUARDS))
                finally: path.write_bytes(original)


if __name__ == "__main__": unittest.main()
