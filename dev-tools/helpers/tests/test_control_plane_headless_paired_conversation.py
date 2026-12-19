"""The paired conversation checkpoint cannot narrow other shared host work."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch


HELPERS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HELPERS))
from control_plane import catalog


class PairedConversationRoutingTests(unittest.TestCase):
    def plan(self, paths, *checks):
        return catalog.plan(HELPERS.parents[1], list(paths), list(checks), "a" * 64)

    def test_exact_scope_keeps_both_hosts_and_common_owners(self):
        paths = list(catalog.HEADLESS_PAIRED_CONVERSATION_GUARDS)
        with patch.object(catalog, "_asset_bridge_only", return_value=True) as guard:
            plan = self.plan(paths, "headless-host-assembly-node", "architecture")
        self.assertEqual({check["id"] for check in plan["selected"]}, catalog.HEADLESS_PAIRED_CONVERSATION_CHECKS)
        self.assertEqual(set(plan["coverage"]), set(paths))
        self.assertTrue(set(plan["deferred"]).isdisjoint(check["id"] for check in plan["selected"]))
        self.assertTrue(all(covered for covered in plan["coverage"].values()))
        self.assertIn("headless-root-image-entry-unit", {check["id"] for check in plan["selected"]})
        self.assertTrue(any(call.args[2] is catalog.HEADLESS_PAIRED_CONVERSATION_GUARDS for call in guard.call_args_list))

    def test_source_drift_partial_scope_and_explicit_full_request_use_default_routing(self):
        paths = list(catalog.HEADLESS_PAIRED_CONVERSATION_GUARDS)
        for scope, checks, matching in (
            (paths, ["headless-host-assembly-node"], False),
            (paths[:-1], ["headless-host-assembly-node"], True),
            (paths, ["headless-host-assembly-node", "completion-all"], True),
            (paths, ["headless-host-assembly-node", "control-plane"], True),
        ):
            with self.subTest(paths=len(scope), checks=checks, matching=matching), \
                 patch.object(catalog, "_asset_bridge_only", return_value=matching):
                selected = {check["id"]: check for check in self.plan(scope, *checks)["selected"]}
            if "control-plane" in checks:
                original = next(check for check in catalog.definitions(HELPERS.parents[1]) if check["id"] == "control-plane")
                self.assertEqual(selected["control-plane"]["argv"], original["argv"])
            self.assertIn("focused-tests", selected)
            if "completion-all" in checks:
                self.assertIn("completion-all", selected)


if __name__ == "__main__":
    unittest.main()
