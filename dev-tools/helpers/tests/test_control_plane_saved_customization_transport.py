"""Private saved-view transports need complete host, adapter, client and denial cases."""
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from windows_subprocess import background_process_options


class SavedCustomizationTransportRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("architecture",), root=None):
        return {c["id"]: c for c in catalog.plan(root or self.root, list(paths), list(required), "b" * 64)["selected"]}

    def test_every_owned_code_and_test_selects_complete_lifecycle_read_files_and_strict_types(self):
        for name in catalog.SAVED_CUSTOMIZATION_TRANSPORT_CODE + catalog.SAVED_CUSTOMIZATION_TRANSPORT_NODE_TESTS + catalog.SAVED_CUSTOMIZATION_TRANSPORT_UI_TESTS:
            selected = self.select([name])
            for path in catalog.SAVED_CUSTOMIZATION_TRANSPORT_NODE_TESTS:
                self.assertIn(path, selected["saved-customization-transport-unit"]["argv"])
            self.assertIn("--strict", selected["saved-customization-transport-types"]["argv"])
            self.assertIn("--noEmit", selected["saved-customization-transport-types"]["argv"])
            # These composition roots and the shared preload expose other
            # features too. Their generic discovery must remain available.
            shared = name in ("modules/hosts/desktop/composition/composeDesktopHost.ts",
                              "modules/hosts/server/composition/composeServerHost.ts",
                              "apps/desktop/src/preload/exposedApi.ts")
            if shared:
                self.assertIn("focused-tests", selected)
                self.assertEqual(selected["focused-tests"]["argv"],
                                 [sys.executable, "-B", "dev-tools/helpers/run_focused_checks.py"])
            else:
                self.assertNotIn("focused-tests", selected)
            for unrelated in ("completion-all", "headless-bounded-text-feature"):
                self.assertNotIn(unrelated, selected)

    def test_exact_scope_preserves_unknown_and_explicit_generic_fallback(self):
        selected = self.select(catalog.SAVED_CUSTOMIZATION_TRANSPORT_SCOPE)
        self.assertIn("test_control_plane_saved_customization_transport.", selected["control-plane"]["argv"])
        self.assertIn("test_control_plane_focused.", selected["control-plane"]["argv"])
        self.assertNotIn("focused-tests", selected)
        for paths, required in [([*catalog.SAVED_CUSTOMIZATION_TRANSPORT_SCOPE, "modules/application/use-cases/asset-authoring/unknown.ts"], ("architecture",)),
                                (catalog.SAVED_CUSTOMIZATION_TRANSPORT_SCOPE, ("focused-tests",))]:
            selected = self.select(paths, required)
            self.assertIn("focused-tests", selected)
            self.assertNotIn("-k", selected["control-plane"]["argv"])

    def test_every_missing_or_directory_dependency_denies_complete_admission(self):
        with tempfile.TemporaryDirectory(prefix="sv-") as temporary:
            root = Path(temporary)
            for name in catalog.SAVED_CUSTOMIZATION_TRANSPORT_REQUIRED:
                target = root / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text("// inert\n", encoding="utf-8")
            for name in catalog.SAVED_CUSTOMIZATION_TRANSPORT_REQUIRED:
                target = root / name
                target.unlink()
                for directory in (False, True):
                    if directory:
                        target.mkdir()
                    # Only this inert routing fixture substitutes policy hashing.
                    # Real production hashing and fresh admission remain intact.
                    with mock.patch.object(catalog, "policy_digest", return_value="c" * 64):
                        selected = self.select(catalog.SAVED_CUSTOMIZATION_TRANSPORT_SCOPE, root=root)
                    self.assertNotIn("saved-customization-transport-unit", selected)
                    self.assertNotIn("saved-customization-transport-types", selected)
                    self.assertNotIn("-k", selected["control-plane"]["argv"])
                    if directory:
                        target.rmdir()
                target.write_text("// inert\n", encoding="utf-8")

    def test_unrelated_plans_do_not_probe_transport_and_owned_calls_use_fresh_complete_batches(self):
        required = catalog.SAVED_CUSTOMIZATION_TRANSPORT_REQUIRED
        batches = [tuple(required[index:index + 16]) for index in range(0, len(required), 16)]
        observed = []
        original = catalog._automatic_files_available
        def inspect(root, check):
            batch = tuple(check.get("automatic_required_files", ()))
            if batch in batches:
                observed.append(batch)
            return original(root, check)
        with mock.patch.object(catalog, "_automatic_files_available", side_effect=inspect):
            for paths in (["docs/unrelated.md"], ["dev-tools/helpers/control_plane/catalog.py"]):
                self.select(paths)
                self.assertEqual(observed, [])
            for count in (1, 2):
                selected = self.select([catalog.SAVED_CUSTOMIZATION_TRANSPORT_CODE[0]])
                self.assertIn("saved-customization-transport-unit", selected)
                self.assertEqual(observed, batches * count)

    def test_explicit_whole_controller_keeps_its_exact_command_and_bound(self):
        selected = self.select(catalog.SAVED_CUSTOMIZATION_TRANSPORT_SCOPE, ("control-plane",))
        row = selected["control-plane"]
        self.assertEqual(row["argv"], [sys.executable, "-B", "dev-tools/helpers/run_control_plane_tests.py"])
        self.assertEqual(row["timeout"], 1500)
        routing = self.select([], ("saved-customization-transport-routing",))["saved-customization-transport-routing"]
        self.assertEqual(routing["argv"], [sys.executable, "-B", "-m", "unittest", "discover", "-s",
                                          "dev-tools/helpers/tests", "-p", "test_control_plane_saved_customization_transport.py"])
        self.assertEqual(routing["timeout"], 120)
        self.assertEqual(catalog.PUBLISHED_FORM_CHECKS["saved-customization-transport-routing"]["automatic_sources"], ())

    def test_saved_view_edits_select_the_whole_original_sender_denial_file(self):
        guard = "modules/adapters/transport/ipc-electron/tests/guarded-ipc-main-handle-port.unit.test.ts"
        self.assertEqual(catalog.SAVED_CUSTOMIZATION_TRANSPORT_NODE_TESTS[-1], guard)
        self.assertIn(guard, catalog.SAVED_CUSTOMIZATION_TRANSPORT_REQUIRED)
        for source in (catalog.SAVED_CUSTOMIZATION_TRANSPORT_CODE[0], guard):
            selected = self.select([source])
            self.assertEqual(selected["saved-customization-transport-unit"]["argv"][-len(catalog.SAVED_CUSTOMIZATION_TRANSPORT_NODE_TESTS):],
                             list(catalog.SAVED_CUSTOMIZATION_TRANSPORT_NODE_TESTS))
        check = self.select([], ("asset-routing-compatibility-unit",))["asset-routing-compatibility-unit"]
        self.assertEqual(check["argv"], [sys.executable, "-B", "-m", "unittest", catalog.ASSET_WINDOW_PREPARATION_CONTROLLER,
            catalog.DERIVED_AUTHORSHIP_ROUTING, catalog.SAVED_CUSTOMIZATION_VIEW_CONTROLLER,
            "dev-tools/helpers/tests/test_control_plane_saved_customization_transport.py", catalog.SAVED_STUDIO_VIEW_CONTROLLER,
            catalog.STUDIO_AUTHORSHIP_ROUTING])
        self.assertEqual(check["timeout"], 120)
        definition = catalog.PUBLISHED_FORM_CHECKS["asset-routing-compatibility-unit"]
        self.assertEqual(definition["automatic_sources"], ())
        self.assertEqual(definition["automatic_coverage_sources"], ())

    def test_fixed_compatibility_program_refuses_each_missing_whole_target(self):
        check = self.select([], ("asset-routing-compatibility-unit",))["asset-routing-compatibility-unit"]
        targets = check["argv"][4:]
        self.assertEqual(len(targets), 6)
        fixture = 'import unittest\nclass InertTarget(unittest.TestCase):\n def test_present(self): self.assertTrue(True)\n'
        with tempfile.TemporaryDirectory(prefix="asset-compat-") as temporary:
            root = Path(temporary)
            for name in targets:
                target = root / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(fixture, encoding="utf-8")
            def run():
                return subprocess.run(check["argv"], cwd=root, capture_output=True, timeout=10,
                                      **background_process_options(getattr(subprocess, "CREATE_NO_WINDOW", 0)))
            self.assertEqual(run().returncode, 0)
            for name in targets:
                target = root / name
                target.unlink()
                self.assertNotEqual(run().returncode, 0, name)
                target.write_text(fixture, encoding="utf-8")


if __name__ == "__main__":
    unittest.main()
