"""Conservative routing for the exact original MCP extraction and direct broker."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
REQUIRED = ["documentation", "agent-support", "architecture"]
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_headless_shared_catalog"


def selected(paths=None, required=REQUIRED, root=ROOT):
    return {row["id"]: row for row in catalog.plan(root, list(catalog.HEADLESS_SHARED_CATALOG_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class SharedCatalogRoutingTests(unittest.TestCase):
    def test_fixed_checks_retain_all_original_mcp_fixtures_and_changed_strict_types(self):
        checks = selected()
        self.assertEqual(set(checks), {*REQUIRED, "control-plane", "headless-shared-catalog-unit", "headless-shared-catalog-compatibility", "headless-shared-catalog-types"})
        unit=checks["headless-shared-catalog-unit"]; compatibility=checks["headless-shared-catalog-compatibility"]
        prefix=["node", "--import", "tsx", "--test", "--test-concurrency=1", "--"]
        self.assertEqual(unit["argv"], [*prefix, *catalog.HEADLESS_SHARED_CATALOG_TESTS[:12]])
        self.assertEqual(compatibility["argv"], [*prefix, *catalog.HEADLESS_SHARED_CATALOG_TESTS[12:]])
        self.assertEqual(unit["timeout"],300); self.assertEqual(compatibility["timeout"],300)
        actual = {p.relative_to(ROOT).as_posix() for p in (ROOT/"modules/adapters/transport/headless-mcp/tests").glob("*.unit.test.ts")}
        self.assertEqual(set(catalog.HEADLESS_SHARED_CATALOG_TESTS), actual)
        self.assertGreaterEqual(len(actual), 24)
        for name in catalog.HEADLESS_SHARED_CATALOG_TYPES:
            self.assertIn(name, checks["headless-shared-catalog-types"]["argv"])
        for flag in ("--strict", "--noEmit", "NodeNext"):
            self.assertIn(flag, checks["headless-shared-catalog-types"]["argv"])
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])

    def test_mixed_partial_broad_and_changed_transport_sources_retain_normal_controller(self):
        scope = list(catalog.HEADLESS_SHARED_CATALOG_SCOPE)
        for paths, required in [(scope+["modules/hosts/server/composition/composeServerHost.ts"], REQUIRED),
                                (scope[:-1], REQUIRED), (scope, REQUIRED+["focused-tests"]),
                                (scope, REQUIRED+["control-plane"]), (scope, REQUIRED+["evaluation"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, required)["control-plane"]["argv"])
        with mock.patch.object(catalog, "_asset_bridge_only", return_value=False):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected()["control-plane"]["argv"])

    def test_complete_support_batches_and_guarded_extraction_are_required(self):
        parent = ROOT/".local-codex/t"; parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.HEADLESS_SHARED_CATALOG_REQUIRED:
                path = root/name; path.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(ROOT/name, path)
            with mock.patch.object(catalog, "_asset_bridge_only", return_value=True):
                self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
                for offset in (*range(0,len(catalog.HEADLESS_SHARED_CATALOG_REQUIRED),16),len(catalog.HEADLESS_SHARED_CATALOG_REQUIRED)-1):
                    path=root/catalog.HEADLESS_SHARED_CATALOG_REQUIRED[offset]; original=path.read_bytes(); path.unlink()
                    try: self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"])
                    finally: path.write_bytes(original)
                path=root/catalog.HEADLESS_SHARED_CATALOG_REQUIRED[-1]; original=path.read_bytes(); path.unlink(); path.mkdir()
                try:
                    try: checks=selected(root=root)
                    except OSError: checks=None
                    if checks is not None: self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
                finally: path.rmdir(); path.write_bytes(original)
            for name in catalog.HEADLESS_SHARED_CATALOG_GUARDS:
                path=root/name; original=path.read_bytes(); path.write_bytes(original+b"\n")
                try: self.assertFalse(catalog._asset_bridge_only(root,list(catalog.HEADLESS_SHARED_CATALOG_SCOPE),catalog.HEADLESS_SHARED_CATALOG_GUARDS))
                finally: path.write_bytes(original)


if __name__ == "__main__": unittest.main()
