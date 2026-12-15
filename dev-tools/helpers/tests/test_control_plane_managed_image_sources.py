"""Private Managed image-source scope keeps complete feature checks and fallback."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT=Path(__file__).resolve().parents[3]
GATES=["documentation","agent-support","architecture"]

def selected(paths=None,required=GATES):
    return {row["id"]:row for row in catalog.plan(ROOT,list(catalog.MANAGED_IMAGE_SOURCES_SCOPE if paths is None else paths),required,"a"*64)["selected"]}

class ManagedImageSourcesTests(unittest.TestCase):
    def test_complete_outcome_keeps_real_root_normal_sources_types_build_and_controller(self):
        rows=selected();self.assertEqual(set(rows),catalog.MANAGED_IMAGE_SOURCES_CHECKS)
        for name in catalog.MANAGED_IMAGE_SOURCES_NODE_TESTS:self.assertIn(name,rows["headless-managed-image-sources-unit"]["argv"])
        for name in catalog.MANAGED_IMAGE_SOURCES_TYPES:self.assertIn(name,rows["headless-managed-image-sources-types"]["argv"])
        for name in catalog.MANAGED_IMAGE_SOURCES_VITEST_TESTS:self.assertIn(name,rows["headless-managed-image-sources-vitest"]["argv"])
        for identity in ("normal-image-generation-node","normal-image-generation-types","normal-image-generation-server-build",
          "headless-image-tool-actions-unit","headless-image-tool-actions-types","headless-image-plan-approval-server-types"):
            self.assertIn(identity,rows)
        self.assertIn("test_control_plane_managed_image_sources.",rows["control-plane"]["argv"])
        self.assertIn("test_control_plane_focused.",rows["control-plane"]["argv"])
        self.assertFalse(any("--test-name-pattern"in arg or "test:all"in arg for row in rows.values()for arg in row["argv"]))

    def test_each_source_subset_runs_the_same_whole_feature_programs(self):
        baseline=selected()
        for name in catalog.MANAGED_IMAGE_SOURCES_TRIGGER:
            with self.subTest(name=name):
                rows=selected([name]);self.assertEqual(set(rows),set(baseline))
                for identity in ("headless-managed-image-sources-unit","headless-managed-image-sources-types","headless-managed-image-sources-vitest"):
                    self.assertEqual(rows[identity]["argv"],baseline[identity]["argv"])

    def test_central_root_alone_requires_explicit_image_intent_to_narrow(self):
        root=["modules/hosts/server/composition/composeServerHost.ts"]
        unscoped=selected(root)
        self.assertNotEqual(set(unscoped),catalog.MANAGED_IMAGE_SOURCES_CHECKS)
        self.assertIn("headless-managed-conversation-root-runtime",unscoped)
        self.assertIn("normal-context-generation-admission-node",unscoped)
        requested=selected(root,GATES+["headless-managed-image-sources-unit"])
        self.assertEqual(set(requested),catalog.MANAGED_IMAGE_SOURCES_CHECKS)
        self.assertEqual(requested["headless-managed-image-sources-unit"]["argv"],selected()["headless-managed-image-sources-unit"]["argv"])

    def test_unknown_duplicate_and_explicit_broader_checks_keep_generic_fallback(self):
        scope=list(catalog.MANAGED_IMAGE_SOURCES_SCOPE)
        for paths,required in ((scope+["apps/server/src/server.ts"],GATES),(scope+[scope[0]],GATES),
          (scope,GATES+["control-plane"]),(scope,GATES+["focused-tests"])):
            with self.subTest(paths=paths[-1],required=required):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py",selected(paths,required)["control-plane"]["argv"])

    def test_unavailable_complete_regular_support_cannot_narrow(self):
        with patch.object(catalog,"_DeferredSupport",return_value=False):
            rows=selected()
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py",rows["control-plane"]["argv"])

if __name__=="__main__":unittest.main()
