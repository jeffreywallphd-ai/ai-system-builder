"""Focused original-component controller integration with conservative fallback."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog

ROOT = Path(__file__).resolve().parents[3]
REQUIRED = ["documentation", "agent-support", "architecture"]
IDS = {"assistant-controller-unit", "assistant-controller-host-types", "assistant-controller-provider-types", "assistant-controller-server-build"}
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_frontier_assistant_controller"
PROOF = "modules/adapters/transport/headless-mcp/tests/headless-catalog-forwarding.unit.test.ts"


def selected(paths=None, required=REQUIRED, root=ROOT):
    return {c["id"]: c for c in catalog.plan(root, list(catalog.ASSISTANT_CONTROLLER_SCOPE if paths is None else paths), required, "a" * 64)["selected"]}


class FrontierAssistantControllerRoutingTests(unittest.TestCase):
    def test_exact_cohort_keeps_original_component_fixtures_types_and_server_build(self):
        checks = selected()
        self.assertEqual(set(checks), {*REQUIRED, *IDS, "control-plane"})
        unit = checks["assistant-controller-unit"]
        self.assertEqual(unit["argv"], ["node", "--import", "tsx", "--test", "--test-concurrency=1", "--", *catalog.ASSISTANT_CONTROLLER_TESTS])
        self.assertEqual(len(catalog.ASSISTANT_CONTROLLER_TESTS), 38)
        self.assertEqual(len(set(catalog.ASSISTANT_CONTROLLER_TESTS)), 38)
        self.assertTrue(set(catalog.ASSISTANT_CREDENTIAL_OWNER_TESTS) <= set(catalog.ASSISTANT_CONTROLLER_TESTS))
        self.assertIn(PROOF, unit["argv"])
        for identity, mode, roots in [("assistant-controller-host-types", "Bundler", catalog.ASSISTANT_CONTROLLER_HOST_TYPES),
                                      ("assistant-controller-provider-types", "NodeNext", catalog.ASSISTANT_CONTROLLER_PROVIDER_TYPES)]:
            argv = checks[identity]["argv"]
            self.assertEqual(argv[argv.index("--moduleResolution") + 1], mode)
            self.assertIn("--strict", argv)
            for name in roots: self.assertIn(name, argv)
        self.assertIn(PROOF, checks["assistant-controller-provider-types"]["argv"])
        self.assertEqual(checks["assistant-controller-server-build"]["argv"], ["node", "node_modules/typescript/bin/tsc", "-p", "apps/server/tsconfig.json"])
        for name in [CONTROLLER, "dev-tools.helpers.tests.test_control_plane_assistant_credential_owner",
                     "dev-tools.helpers.tests.test_control_plane_headless_shared_catalog", "dev-tools.helpers.tests.test_control_plane_frontier_outbound_approval",
                     "dev-tools.helpers.tests.test_control_plane_assistant_loop", "dev-tools.helpers.tests.test_control_plane_durable_automation_coordinator"]:
            self.assertIn(name, checks["control-plane"]["argv"])

    def test_partial_mixed_and_explicit_broad_requests_keep_normal_controller(self):
        scope = list(catalog.ASSISTANT_CONTROLLER_SCOPE)
        for paths, required in [(scope[:-1], REQUIRED), (scope + ["modules/hosts/server/composition/composeServerHost.ts"], REQUIRED),
                                (scope, REQUIRED + ["control-plane"]), (scope, REQUIRED + ["focused-tests"]), (scope, REQUIRED + ["evaluation"])]:
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths, required)["control-plane"]["argv"])

    def test_all_batched_support_and_current_metadata_must_be_available_and_regular(self):
        self.assertTrue(set(catalog.ASSISTANT_CREDENTIAL_BROKER_DELTA_REQUIRED) <= set(catalog.ASSISTANT_CONTROLLER_REQUIRED))
        self.assertIn("docs/operations/roadmap-supporting-work/links-0016.json", catalog.ASSISTANT_CONTROLLER_REQUIRED)
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            self.assertTrue(root.resolve().is_relative_to(parent.resolve()))
            for name in catalog.ASSISTANT_CONTROLLER_REQUIRED:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, path)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for offset in (*range(0, len(catalog.ASSISTANT_CONTROLLER_REQUIRED), 16), len(catalog.ASSISTANT_CONTROLLER_REQUIRED) - 1):
                path = root / catalog.ASSISTANT_CONTROLLER_REQUIRED[offset]
                data = path.read_bytes()
                path.unlink()
                try: self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"])
                finally: path.write_bytes(data)
            path = root / catalog.ASSISTANT_CONTROLLER_REQUIRED[-1]
            data = path.read_bytes()
            path.unlink()
            path.mkdir()
            try:
                try: checks = selected(root=root)
                except OSError: checks = None
                if checks is not None: self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
            finally:
                path.rmdir()
                path.write_bytes(data)


if __name__ == "__main__": unittest.main()
