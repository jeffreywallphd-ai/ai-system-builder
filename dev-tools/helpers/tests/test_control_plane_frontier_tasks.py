"""Owned-task routing never narrows incomplete, drifted or unsupported scopes."""
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog
from control_plane.contracts import ControlError

ROOT = Path(__file__).resolve().parents[3]
GATES = ["documentation", "agent-support", "architecture"]
CONTROLLER = "dev-tools.helpers.tests.test_control_plane_frontier_tasks"


def selected(root=ROOT, paths=None, required=GATES):
    return {row["id"]: row for row in catalog.plan(root,
        list(catalog.FRONTIER_TASKS_SCOPE if paths is None else paths), list(required), "a" * 64)["selected"]}


class FrontierTaskRoutingTests(unittest.TestCase):
    def test_exact_transport_correction_runs_full_feature_and_both_original_boundaries(self):
        checks = selected(paths=catalog.FRONTIER_TASKS_TRANSPORT_DELTA)
        self.assertEqual(set(checks), {*GATES, "control-plane", *catalog.FRONTIER_TASKS_CHECKS})
        node = checks["frontier-tasks-node"]["argv"]
        for path in ("modules/adapters/transport/api-express/frontier-assistant/tests/frontier-assistant-api.unit.test.ts",
                     "modules/hosts/server/composition/tests/managed-frontier-assistant.unit.test.ts"):
            self.assertIn(path, node)

    def test_exact_predecessor_adoption_keeps_full_current_feature_checks(self):
        delta = sorted(set(catalog.FRONTIER_TASKS_SCOPE) - set(catalog.FRONTIER_TASKS_ADOPTED))
        self.assertEqual(set(selected(paths=delta)), set(selected()))
        self.assertTrue(set(catalog.FRONTIER_TASKS_ADOPTED) <= set(catalog.FRONTIER_TASKS_GUARDS))

    def test_complete_scope_keeps_original_consumers_and_current_host_builds(self):
        checks = selected()
        self.assertEqual(set(checks), {*GATES, "control-plane", *catalog.FRONTIER_TASKS_CHECKS})
        node = checks["frontier-tasks-node"]["argv"]
        for name in catalog.FRONTIER_TASKS_NODE_TESTS:
            self.assertIn(name, node)
        self.assertIn("--test-concurrency=1", node)
        self.assertIn("original-headless-read-lifetime.unit.test.ts", " ".join(node))
        for name in catalog.FRONTIER_TASKS_UI_TESTS:
            self.assertIn(name, checks["frontier-tasks-ui"]["argv"])
        types = checks["frontier-tasks-types"]["argv"]
        self.assertIn("--strict", types)
        self.assertIn("ES2024,DOM,DOM.Iterable", types)
        for path in ("apps/desktop/src/renderer/App.tsx", "apps/thin-client/src/App.tsx"):
            self.assertIn(path, types)
        self.assertIn("apps/server/tsconfig.json", checks["frontier-tasks-server-build"]["argv"])
        self.assertIn("apps/thin-client/vite.config.ts", checks["frontier-tasks-thin-build"]["argv"])
        self.assertIn(CONTROLLER, checks["control-plane"]["argv"])
        self.assertFalse(any(name.startswith("completion-") for name in checks))

    def test_partial_unknown_and_explicit_generic_keep_conservative_checks(self):
        scope = list(catalog.FRONTIER_TASKS_SCOPE)
        for paths, required in ((scope[:-1], GATES), (scope + ["modules/ui/shared/takeover/WindowTakeoverControls.tsx"], GATES),
                                (scope, GATES + ["control-plane"]), (scope, GATES + ["focused-tests"])):
            with self.subTest(paths=len(paths), required=required):
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(paths=paths, required=required)["control-plane"]["argv"])

    def test_code_drift_and_missing_or_nonregular_support_refuse_narrow_routing(self):
        parent = ROOT / ".local-codex/t"
        parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=parent) as directory:
            root = Path(directory)
            for name in catalog.FRONTIER_TASKS_REQUIRED:
                target = root / name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, target)
            self.assertIn(CONTROLLER, selected(root=root)["control-plane"]["argv"])
            for name in catalog.FRONTIER_TASKS_GUARDS:
                target = root / name
                original = target.read_bytes()
                try:
                    target.write_bytes(original + b"\n/* unrelated source change */\n")
                    self.assertIn("dev-tools/helpers/run_control_plane_tests.py", selected(root=root)["control-plane"]["argv"], name)
                finally:
                    target.write_bytes(original)
            for name in (catalog.FRONTIER_TASKS_NODE_TESTS[0], catalog.FRONTIER_TASKS_UI_TESTS[0],
                         "modules/hosts/shared/composition/composeOriginalHeadlessReadLifetime.ts",
                         "node_modules/typescript/bin/tsc", "modules/ui/shared/assistant/README.md"):
                target = root / name
                original = target.read_bytes()
                target.unlink()
                try:
                    for directory_instead in (False, True):
                        if directory_instead:
                            target.mkdir()
                        try:
                            try:
                                checks = selected(root=root)
                            except (ControlError, OSError):
                                checks = None
                            if checks is not None:
                                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"], name)
                        finally:
                            if directory_instead:
                                target.rmdir()
                finally:
                    target.write_bytes(original)


class CurrentTaskPublicationRoutingTests(unittest.TestCase):
    def test_current_task_projection_checks_the_original_owner_and_both_clients(self):
        scope = catalog.CURRENT_TASK_PUBLICATION_SCOPE
        checks = selected(paths=scope)
        self.assertEqual(set(checks), catalog.CURRENT_TASK_PUBLICATION_CHECKS)
        for check, paths in (("frontier-tasks-node", catalog.FRONTIER_TASKS_NODE_TESTS),
                             ("frontier-tasks-ui", catalog.FRONTIER_TASKS_UI_TESTS)):
            self.assertTrue(set(paths) <= set(checks[check]["argv"]))
        self.assertIn(catalog.CURRENT_TASK_PUBLICATION_CONTROLLER, checks["control-plane"]["argv"])

    def test_nearby_unowned_source_and_unverified_owner_do_not_take_the_exact_profile(self):
        scope = catalog.CURRENT_TASK_PUBLICATION_SCOPE
        for extra in ("modules/ui/shared/takeover/WindowTakeoverControls.tsx", "modules/ui/shared/assistant/AssistantDrawer.tsx"):
            self.assertNotIn(catalog.CURRENT_TASK_PUBLICATION_CONTROLLER, selected(paths=(*scope, extra))["control-plane"]["argv"])
        with patch.object(catalog, "_asset_bridge_only", return_value=False):
            self.assertNotIn(catalog.CURRENT_TASK_PUBLICATION_CONTROLLER, selected(paths=scope)["control-plane"]["argv"])


class SetupHandoffRoutingTests(unittest.TestCase):
    def test_setup_handoff_uses_existing_ui_checks_builds_and_closed_scope(self):
        scope = catalog.SETUP_HANDOFF_SCOPE
        checks = selected(paths=scope)
        self.assertEqual(set(checks), catalog.SETUP_HANDOFF_CHECKS)
        self.assertIn(catalog.SETUP_HANDOFF_CONTROLLER, checks["control-plane"]["argv"])
        self.assertTrue(set(catalog.SETUP_HANDOFF_UI_TESTS) <= set(checks["headless-setup-handoff-ui"]["argv"]))
        wider = selected(paths=(*scope, "apps/thin-client/src/pages/SecurityPage.tsx"))
        self.assertNotIn(catalog.SETUP_HANDOFF_CONTROLLER, wider["control-plane"]["argv"])

    def test_portable_guide_keeps_host_controls_and_the_responsible_person(self):
        guide_path = "skills/control-ai-system-builder/references/models.md"
        guide = (ROOT / guide_path).read_text(encoding="utf-8").split("## Help the user set up the app\n", 1)[1].split("\n## ", 1)[0]
        for phrase in ("app header", "**AI assistant**", "**Software status**", "**Runtime settings**", "**Local chat clients**",
                       "**Security**", "server administrator", "Keep keys, tokens and pairing codes out of chat"):
            self.assertIn(phrase, guide)
        routing = (ROOT / "docs/context/prompt-routing.md").read_text(encoding="utf-8")
        self.assertIn(guide_path, routing)


class CapabilityMapRoutingTests(unittest.TestCase):
    def test_capability_map_runs_only_fixed_documentation_and_discovery_checks(self):
        scope = catalog.HEADLESS_CAPABILITY_MAP_SCOPE
        required = ["documentation", "agent-support"]
        checks = selected(paths=scope, required=required)
        self.assertEqual(set(checks), catalog.HEADLESS_CAPABILITY_MAP_CHECKS)
        self.assertEqual(checks["headless-capability-map-contract"]["argv"][-2:],
                         [catalog.HEADLESS_CAPABILITY_MAP_TEST, catalog.HEADLESS_CAPABILITY_DISCOVERY_TEST])
        self.assertIn(catalog.HEADLESS_CAPABILITY_MAP_CONTROLLER, checks["control-plane"]["argv"])
        wider = selected(paths=(*scope, "apps/thin-client/src/App.tsx"), required=required)
        self.assertNotIn(catalog.HEADLESS_CAPABILITY_MAP_CONTROLLER, wider["control-plane"]["argv"])
        with patch.object(catalog, "_asset_bridge_only", return_value=False):
            fallback = selected(paths=scope, required=required)
        self.assertNotIn(catalog.HEADLESS_CAPABILITY_MAP_CONTROLLER, fallback["control-plane"]["argv"])


class PortfolioPolicyRoutingTests(unittest.TestCase):
    def test_portfolio_policy_runs_the_pinned_scorer_without_selecting_host_journeys(self):
        scope = catalog.HEADLESS_PORTFOLIO_POLICY_SCOPE
        required = ["documentation", "agent-support"]
        checks = selected(paths=scope, required=required)
        self.assertEqual(set(checks), catalog.HEADLESS_PORTFOLIO_POLICY_CHECKS)
        self.assertEqual(checks["headless-portfolio-policy"]["argv"][-1], catalog.HEADLESS_PORTFOLIO_POLICY_TEST)
        self.assertIn(catalog.HEADLESS_PORTFOLIO_POLICY_CONTROLLER, checks["control-plane"]["argv"])

        wider = selected(paths=(*scope, "apps/thin-client/src/App.tsx"), required=required)
        self.assertNotIn(catalog.HEADLESS_PORTFOLIO_POLICY_CONTROLLER, wider["control-plane"]["argv"])
        with patch.object(catalog, "_asset_bridge_only", return_value=False):
            fallback = selected(paths=scope, required=required)
        self.assertNotIn(catalog.HEADLESS_PORTFOLIO_POLICY_CONTROLLER, fallback["control-plane"]["argv"])

    def test_managed_asset_timing_check_requires_explicit_host_selection(self):
        scope = catalog.MANAGED_ASSET_ASSISTANT_TIMING_SCOPE
        actual = "managed-assistant-asset-portfolio-actual"
        ordinary = "managed-assistant-journey-actual"
        checks = selected(paths=scope, required=[*GATES, "managed-assistant-asset-timing-unit", "managed-assistant-journey-types"])
        self.assertEqual(set(checks), catalog.MANAGED_ASSET_ASSISTANT_TIMING_CHECKS)
        self.assertIn(catalog.HEADLESS_PORTFOLIO_POLICY_CONTROLLER, checks["control-plane"]["argv"])
        self.assertEqual(checks["managed-assistant-asset-timing-unit"]["argv"][-1], catalog.MANAGED_ASSET_ASSISTANT_TIMING_TEST)
        self.assertNotIn(actual, checks)
        self.assertNotIn(ordinary, checks)

        host_checks = selected(paths=(), required=[actual])
        self.assertEqual(set(host_checks), {actual})
        self.assertEqual(host_checks[actual]["timeout"], 1200)
        self.assertEqual(host_checks[actual]["argv"][-2:], [catalog.MANAGED_ASSET_ASSISTANT_RUNNER, "--asset-portfolio"])
        default = selected(paths=(), required=[ordinary])
        self.assertEqual(set(default), {ordinary})
        self.assertEqual(default[ordinary]["timeout"], 900)
        self.assertEqual(default[ordinary]["argv"][-1], catalog.MANAGED_ASSET_ASSISTANT_RUNNER)
        ordinary_source = selected(paths=(catalog.MANAGED_ASSET_ASSISTANT_RUNNER,), required=["managed-assistant-journey-node"])
        self.assertNotIn(actual, ordinary_source)
        with patch.object(catalog, "_asset_bridge_only", return_value=True):
            original_cohort = selected(paths=catalog.MANAGED_ASSISTANT_JOURNEY_SCOPE, required=GATES)
        self.assertIn(ordinary, original_cohort)
        self.assertNotIn(actual, original_cohort)

        wider = selected(paths=(*scope, "apps/thin-client/src/App.tsx"), required=GATES)
        self.assertNotIn(catalog.HEADLESS_PORTFOLIO_POLICY_CONTROLLER, wider["control-plane"]["argv"])


class RagPortfolioRoutingTests(unittest.TestCase):
    def test_context_portfolio_reuses_only_its_two_bounded_host_repetitions_and_protocol_case(self):
        scope = catalog.HEADLESS_RAG_PORTFOLIO_SCOPE
        required = ["documentation", "agent-support"]
        checks = selected(paths=scope, required=required)
        self.assertEqual(set(checks), catalog.HEADLESS_RAG_PORTFOLIO_CHECKS)
        self.assertIn(catalog.HEADLESS_RAG_MANAGED_COMPATIBILITY_TEST, checks["headless-context-portfolio-replies"]["argv"])
        for host in ("desktop", "managed"):
            self.assertEqual(checks[f"headless-context-portfolio-{host}"]["argv"][-3:],
                             [catalog.HEADLESS_RAG_PORTFOLIO_RUNNER, host, "--repeat"])
        self.assertIn(catalog.HEADLESS_RAG_PORTFOLIO_CONTROLLER, checks["control-plane"]["argv"])
        with patch.object(catalog, "_asset_bridge_only", return_value=False):
            fallback = selected(paths=scope, required=required)
        self.assertNotIn(catalog.HEADLESS_RAG_PORTFOLIO_CONTROLLER, fallback["control-plane"]["argv"])


    def test_exact_context_egress_stage_preserves_opt_in_host_checks_and_full_fallback(self):
        scope = tuple(catalog.HEADLESS_RAG_EGRESS_GUARDS)
        required = ["headless-context-portfolio-replies", *GATES]
        with patch.object(catalog, "_asset_bridge_only", return_value=True) as guard:
            planned = catalog.plan(ROOT, list(scope), required, "a" * 64)
            checks = {row["id"]: row for row in planned["selected"]}
            self.assertEqual(set(checks), catalog.HEADLESS_RAG_EGRESS_CHECKS)
            self.assertTrue(set(checks).isdisjoint(planned["deferred"]))
            self.assertTrue(any(call.args[2] is catalog.HEADLESS_RAG_EGRESS_GUARDS for call in guard.call_args_list))
            self.assertEqual(checks["headless-context-portfolio-replies"]["argv"][-len(catalog.HEADLESS_RAG_EGRESS_UNIT_FILES):],
                             list(catalog.HEADLESS_RAG_EGRESS_UNIT_FILES))
            self.assertEqual(checks["headless-context-portfolio-egress-types"]["argv"][-len(catalog.HEADLESS_RAG_EGRESS_TYPE_FILES):],
                             list(catalog.HEADLESS_RAG_EGRESS_TYPE_FILES))
            self.assertIn(catalog.HEADLESS_RAG_PORTFOLIO_CONTROLLER, checks["control-plane"]["argv"])
            for host in ("desktop", "managed"):
                name = "headless-context-portfolio-" + host
                paired = selected(paths=scope, required=[*required, name])
                self.assertEqual(set(paired), catalog.HEADLESS_RAG_EGRESS_CHECKS | {name})
                self.assertEqual(paired[name]["argv"][-3:], [catalog.HEADLESS_RAG_PORTFOLIO_RUNNER, host, "--repeat"])
            for paths, aliases in ((scope[:-1], required), (scope + ("apps/thin-client/src/App.tsx",), required),
                                   (scope, [*required, "focused-tests"]), (scope, [*required, "control-plane"])):
                baseline = selected(paths=paths, required=aliases)
                self.assertNotIn(catalog.HEADLESS_RAG_PORTFOLIO_CONTROLLER, baseline.get("control-plane", {}).get("argv", ()))
        with patch.object(catalog, "_asset_bridge_only", return_value=False):
            baseline = selected(paths=scope, required=required)
        self.assertNotIn(catalog.HEADLESS_RAG_PORTFOLIO_CONTROLLER, baseline["control-plane"]["argv"])


class TrainingPortfolioRoutingTests(unittest.TestCase):
    def test_training_observation_runs_existing_workflow_tests_and_types_without_a_model_host(self):
        scope = catalog.HEADLESS_TRAINING_PORTFOLIO_SCOPE
        required = ["documentation", "agent-support"]
        checks = selected(paths=scope, required=required)
        self.assertEqual(set(checks), catalog.HEADLESS_TRAINING_PORTFOLIO_CHECKS)
        self.assertEqual(checks[catalog.HEADLESS_TRAINING_PORTFOLIO_UNIT]["argv"][-2:],
                         [catalog.HEADLESS_TRAINING_PORTFOLIO_TEST, catalog.HEADLESS_TRAINING_PORTFOLIO_PROTOCOL_TEST])
        self.assertIn(catalog.HEADLESS_TRAINING_PORTFOLIO_OBSERVATION, checks[catalog.HEADLESS_TRAINING_PORTFOLIO_TYPES]["argv"])
        self.assertIn(catalog.HEADLESS_TRAINING_PORTFOLIO_CONTROLLER, checks["control-plane"]["argv"])
        unchanged_entrypoints = [path for path in scope if path not in
                                 {catalog.HEADLESS_TRAINING_PORTFOLIO_OBSERVATION, catalog.HEADLESS_TRAINING_PORTFOLIO_PROTOCOL_TEST}]
        for paths in ((*scope, "apps/thin-client/src/App.tsx"), unchanged_entrypoints):
            fallback = selected(paths=paths, required=required)
            self.assertNotIn(catalog.HEADLESS_TRAINING_PORTFOLIO_CONTROLLER, fallback["control-plane"]["argv"])

    def test_provider_fixture_has_a_focused_route_without_weakening_the_runtime_profile(self):
        required = ["documentation", "agent-support"]
        paths = [catalog.HEADLESS_TRAINING_PORTFOLIO_PROTOCOL_TEST, "dev-tools/helpers/control_plane/catalog.py"]
        checks = selected(paths=paths, required=required)
        self.assertEqual(set(checks), catalog.HEADLESS_TRAINING_PORTFOLIO_CHECKS)
        types = checks[catalog.HEADLESS_TRAINING_PORTFOLIO_TYPES]["argv"]
        self.assertEqual(types[-1], catalog.HEADLESS_TRAINING_PORTFOLIO_PROTOCOL_TEST)
        self.assertIn("ES2023,DOM", types)

class SystemPortfolioRoutingTests(unittest.TestCase):
    def test_exact_system_portfolio_selects_the_original_form_host_checks_and_no_model_profiles(self):
        scope = catalog.HEADLESS_SYSTEM_PORTFOLIO_SCOPE
        required = ["documentation", "agent-support"]
        checks = selected(paths=scope, required=required)
        desktop = catalog.HEADLESS_SYSTEM_PORTFOLIO_DESKTOP
        self.assertEqual(set(checks), catalog.HEADLESS_SYSTEM_PORTFOLIO_CHECKS - {desktop})
        self.assertIn(catalog.HEADLESS_SYSTEM_PORTFOLIO_CONTROLLER, checks["control-plane"]["argv"])
        with_desktop = selected(paths=scope, required=[*required, desktop])
        self.assertEqual(set(with_desktop), catalog.HEADLESS_SYSTEM_PORTFOLIO_CHECKS)
        for host in ("desktop", "managed"):
            self.assertEqual(with_desktop[f"headless-system-portfolio-{host}"]["argv"][-3:],
                             [catalog.HEADLESS_SYSTEM_PORTFOLIO_RUNNER, host, "--repeat"])
        wider = selected(paths=(*scope, "apps/thin-client/src/App.tsx"), required=required)
        self.assertNotIn(catalog.HEADLESS_SYSTEM_PORTFOLIO_CONTROLLER, wider["control-plane"]["argv"])
        with patch.object(catalog, "_asset_bridge_only", return_value=False):
            fallback = selected(paths=scope, required=required)
        self.assertNotIn(catalog.HEADLESS_SYSTEM_PORTFOLIO_CONTROLLER, fallback["control-plane"]["argv"])

    def test_asset_clarification_scope_selects_local_profiles_only(self):
        paths = (catalog.HEADLESS_SYSTEM_PORTFOLIO_HELPER, catalog.HEADLESS_SYSTEM_PORTFOLIO_TEST,
                 "dev-tools/helpers/control_plane/catalog.py", "dev-tools/helpers/tests/test_control_plane_frontier_tasks.py",
                 "docs/operations/headless-portfolio-qualification-policy.md")
        required = ["headless-system-portfolio-tests", "headless-system-portfolio-types", "documentation", "agent-support"]
        checks = selected(paths=paths, required=required)
        self.assertEqual(set(checks), {*required, "control-plane"})
        self.assertIn(catalog.HEADLESS_SYSTEM_PORTFOLIO_CONTROLLER, checks["control-plane"]["argv"])
        mixed = selected(paths=(*paths, "apps/thin-client/src/App.tsx"), required=required)
        self.assertIn("architecture", mixed)
        self.assertNotIn(catalog.HEADLESS_SYSTEM_PORTFOLIO_CONTROLLER, mixed["control-plane"]["argv"])
        with patch.object(catalog, "_asset_bridge_only", return_value=False):
            fallback = selected(paths=paths, required=required)
        self.assertTrue(set(required) <= set(fallback))
        self.assertNotIn(catalog.HEADLESS_SYSTEM_PORTFOLIO_CONTROLLER, fallback["control-plane"]["argv"])


if __name__ == "__main__":
    unittest.main()
