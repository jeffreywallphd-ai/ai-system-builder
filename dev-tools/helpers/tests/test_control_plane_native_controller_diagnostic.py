"""No-resume diagnostic preparation must never select physical execution."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class NativeControllerDiagnosticRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]

    def select(self, paths, required=("control-plane",)):
        return {row["id"]: row for row in catalog.plan(self.root, list(paths), list(required), "a" * 64)["selected"]}

    def test_complete_scope_executes_only_inert_units_types_and_closed_routing_tests(self):
        rows = self.select(catalog.NATIVE_CONTROLLER_ACK_SCOPE, ("architecture",))
        self.assertIn(catalog.NATIVE_CONTROLLER_ACK_TEST, rows["headless-native-controller-ack-unit"]["argv"])
        for name in (catalog.NATIVE_CONTROLLER_ACK_CODE, catalog.NATIVE_CONTROLLER_ACK_TEST):
            self.assertIn(name, rows["headless-native-controller-ack-types"]["argv"])
        self.assertIn("test_control_plane_native_controller_diagnostic.", rows["control-plane"]["argv"])
        for name in ("headless-native-controller-ack", "focused-tests", "completion-all", "completion-standardande2e"):
            self.assertNotIn(name, rows)
        self.assertFalse(any("headless-public-model-verification-" + str(n) in rows for n in range(1, 4)))

    def test_physical_entry_exists_but_requires_an_explicit_request(self):
        definitions = {row["id"]: row for row in catalog.definitions(self.root)}
        self.assertEqual(definitions["headless-native-controller-ack"]["argv"],
            ["node", "--import", "tsx", catalog.NATIVE_CONTROLLER_ACK_CODE])
        self.assertEqual(definitions["headless-native-controller-ack"]["timeout"], 90)
        self.assertIn("headless-native-controller-ack", self.select([], ("headless-native-controller-ack",)))
        self.assertNotIn("headless-native-controller-ack", self.select([catalog.NATIVE_CONTROLLER_ACK_CODE]))

    def test_unknown_scope_explicit_generic_and_incomplete_controller_pair_keep_fallback(self):
        scope = catalog.NATIVE_CONTROLLER_ACK_SCOPE
        self.assertIn("focused-tests", self.select([*scope, "modules/unknown.ts"]))
        explicit = self.select(scope, ("control-plane", "focused-tests"))
        self.assertIn("focused-tests", explicit)
        self.assertNotIn("test_control_plane_native_controller_diagnostic.", explicit["control-plane"]["argv"])
        self.assertNotIn("test_control_plane_native_controller_diagnostic.",
            self.select([catalog.NATIVE_CONTROLLER_ACK_CODE])["control-plane"]["argv"])

    def test_missing_required_dependency_retains_conservative_generic_coverage(self):
        original = catalog._automatic_files_available
        for missing in catalog.NATIVE_CONTROLLER_ACK_REQUIRED:
            with self.subTest(missing=missing), patch.object(catalog, "_automatic_files_available",
                side_effect=lambda root, check: False if missing in check.get("automatic_required_files", ()) else original(root, check)):
                rows = self.select(catalog.NATIVE_CONTROLLER_ACK_SCOPE)
                self.assertNotIn("headless-native-controller-ack-unit", rows)
                self.assertIn("focused-tests", rows)
                self.assertNotIn("test_control_plane_native_controller_diagnostic.", rows["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
