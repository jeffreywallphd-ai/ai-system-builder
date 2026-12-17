"""Focused receipt routing for selected workspace confirmation."""

import hashlib
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
FEATURE = "headless-workspace-status-test"


def checks(paths, required=(FEATURE,)):
    plan = catalog.plan(ROOT, list(paths), list(required), "a" * 64)
    return {check["id"]: check for check in plan["selected"]}


class WorkspaceStatusRoutingTests(unittest.TestCase):
    def test_exact_feature_runs_both_owners_transport_and_strict_types(self):
        with patch.object(catalog, "_DeferredSupport", return_value=True), patch.object(catalog, "_asset_bridge_only", return_value=True):
            selected = checks(catalog.WORKSPACE_STATUS_SCOPE)
        self.assertEqual(set(selected), catalog.WORKSPACE_STATUS_CHECKS)
        self.assertIn(catalog.WORKSPACE_STATUS_CONTROLLER, selected["control-plane"]["argv"])
        for path in catalog.WORKSPACE_STATUS_TESTS:
            self.assertIn(path, selected[FEATURE]["argv"])
        for host in ("desktop", "server"):
            self.assertIn("--noEmit", selected[f"headless-workspace-status-{host}-types"]["argv"])

    def test_changed_missing_and_explicitly_broader_work_keeps_existing_coverage(self):
        scope = catalog.WORKSPACE_STATUS_SCOPE
        for paths, required in (
            (scope[1:], (FEATURE,)),
            ((*scope, "modules/hosts/server/composition/composeServerHost.ts"), (FEATURE,)),
            (scope, (FEATURE, "focused-tests")),
            (scope, (FEATURE, "control-plane")),
        ):
            with self.subTest(paths=len(paths), required=required):
                selected = checks(paths, required)
                self.assertGreater(len(selected), len(catalog.WORKSPACE_STATUS_CHECKS))
        with patch.object(catalog, "_asset_bridge_only", return_value=False):
            self.assertGreater(len(checks(scope)), len(catalog.WORKSPACE_STATUS_CHECKS))
        with patch.object(catalog, "_DeferredSupport", return_value=False):
            self.assertGreater(len(checks(scope)), len(catalog.WORKSPACE_STATUS_CHECKS))

    def test_candidate_guard_rejects_a_changed_or_missing_regular_file(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            name = "workspace-status.ts"
            source = root / name
            excerpt = b'export const status = "active";\n'
            guards = {name: (hashlib.sha256(excerpt).hexdigest(), ())}
            self.assertFalse(catalog._asset_bridge_only(root, [name], guards))
            source.write_bytes(excerpt.replace(b"\n", b"\r\n"))
            self.assertTrue(catalog._asset_bridge_only(root, [name], guards))
            source.write_bytes(excerpt + b"// Changed\n")
            self.assertFalse(catalog._asset_bridge_only(root, [name], guards))
