"""Managed source preparation never implies installed-host qualification."""
from pathlib import Path
import hashlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control_plane import catalog


class ManagedSystemWorkflowRoutingTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[3]
    features = {"headless-managed-system-workflow-unit", "headless-managed-system-workflow-types"}

    def select(self, paths=None, required=("architecture",), root=None):
        return {item["id"]: item for item in catalog.plan(root or self.root,
            list(catalog.MANAGED_SYSTEM_WORKFLOW_SCOPE if paths is None else paths), list(required), "a" * 64)["selected"]}

    def test_exact_scope_uses_shared_journey_original_adapter_and_focused_framework_checks(self):
        checks = self.select()
        self.assertEqual(set(checks), self.features | {"architecture", "documentation", "agent-support", "control-plane",
            "headless-asset-workflow-journey-unit", "headless-asset-workflow-journey-types", "headless-asset-workflow-runner-types",
            "headless-desktop-system-workflow-nodenext", "headless-desktop-system-workflow-unit", "headless-desktop-system-workflow-types",
            "headless-desktop-system-workflow-thin-types", "headless-desktop-system-workflow-thin-build", "headless-desktop-system-worker-unit",
            "managed-headless-browser-consent-ui", catalog.HEADLESS_MCP_CHECK})
        for name in catalog.MANAGED_SYSTEM_WORKFLOW_TESTS:
            self.assertIn(name, checks["headless-managed-system-workflow-unit"]["argv"])
        self.assertIn("--strict", checks["headless-managed-system-workflow-types"]["argv"])
        self.assertNotIn(catalog.MANAGED_SYSTEM_TRANSPORT_CODE[0], checks["headless-managed-system-workflow-types"]["argv"])
        self.assertIn("NodeNext", checks["headless-desktop-system-workflow-nodenext"]["argv"])
        self.assertIn("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts",
                      checks["headless-desktop-system-workflow-nodenext"]["argv"])
        self.assertIn("dev-tools.helpers.tests.test_control_plane_headless_managed_system_workflow", checks["control-plane"]["argv"])
        self.assertLessEqual(len(catalog.MANAGED_SYSTEM_WORKFLOW_AUTOMATIC_REQUIRED), 16)
        self.assertIn("modules/adapters/transport/headless-mcp/tests/headless-system-build-preparation.unit.test.ts",
                      checks["headless-managed-system-workflow-types"]["argv"])

    def test_shared_driver_keeps_related_desktop_checks_without_native_execution(self):
        shared = "dev-tools/scripts/qualification/visual-composer/headless-system-workflow-journey.ts"
        checks = self.select([shared, catalog.MANAGED_SYSTEM_WORKFLOW_CONTROLLER])
        self.assertTrue(self.features <= checks.keys())
        for check in ("headless-desktop-system-workflow-unit", "headless-desktop-system-workflow-types",
                      "headless-desktop-system-workflow-nodenext", "headless-desktop-system-workflow-thin-types",
                      "headless-desktop-system-workflow-thin-build", "headless-desktop-system-worker-unit"):
            self.assertIn(check, checks)
        self.assertNotIn("headless-managed-system-workflow-journey", checks)
        self.assertNotIn("headless-desktop-system-workflow-journey", checks)

    def test_synthetic_form_policy_and_finite_data_diagnostics_keep_both_host_consumers(self):
        paths = [catalog.MANAGED_SYSTEM_WORKFLOW_CODE[0],
                 "dev-tools/scripts/qualification/visual-composer/headless-system-workflow-journey.ts",
                 "dev-tools/scripts/qualification/tests/headless-system-workflow-journey.unit.test.ts",
                 "dev-tools/scripts/qualification/tests/managed-headless-system-workflow.unit.test.ts",
                 catalog.MANAGED_SYSTEM_WORKFLOW_CONTROLLER]
        checks = self.select(paths)
        for name in paths[2:4]:
            self.assertIn(name, checks["headless-managed-system-workflow-unit"]["argv"])
            self.assertIn(name, checks["headless-managed-system-workflow-types"]["argv"])
        for identity in ("headless-desktop-system-workflow-unit", "headless-desktop-system-workflow-types",
                         "headless-desktop-system-workflow-nodenext"):
            self.assertIn(identity, checks)
        self.assertNotIn("headless-managed-system-workflow-journey", checks)
        self.assertNotIn("headless-desktop-system-workflow-journey", checks)

    def test_private_delivery_ui_and_explicit_original_server_lock_checks_survive(self):
        checks = self.select(list(catalog.MANAGED_SYSTEM_DELIVERY_SUPPORT) + [catalog.MANAGED_SYSTEM_WORKFLOW_CONTROLLER],
                             required=("managed-headless-browser-presentation-host",))
        self.assertIn("managed-headless-browser-consent-ui", checks)
        self.assertIn("managed-headless-browser-presentation-host", checks)
        self.assertIn("headless-desktop-system-workflow-thin-types", checks)
        self.assertIn("headless-desktop-system-workflow-thin-build", checks)
        self.assertNotIn("headless-managed-system-workflow-journey", checks)

    def test_known_source_only_work_needs_no_gratuitous_controller_edit_but_policy_edits_do(self):
        source = catalog.MANAGED_SYSTEM_WORKFLOW_CODE[0]
        checks = self.select([source, "docs/diagnostics/ai-development-control-plane.md"])
        self.assertTrue(self.features <= checks.keys())
        self.assertIn("dev-tools.helpers.tests.test_control_plane_headless_managed_system_workflow", checks["control-plane"]["argv"])
        policy = self.select([source, "dev-tools/helpers/control_plane/catalog.py"])
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", policy["control-plane"]["argv"])

    def test_feature_sources_never_launch_a_browser_database_model_or_whole_suite_automatically(self):
        for name in catalog.MANAGED_SYSTEM_WORKFLOW_CODE[:2]:
            checks = self.select([name])
            self.assertTrue(self.features <= checks.keys())
            self.assertNotIn("headless-managed-system-workflow-journey", checks)
            self.assertFalse(any(identity.startswith("completion-") for identity in checks))
            for check in checks.values():
                for unwanted in ("test:all", "test:ai", "headless-real-tiny-training"):
                    self.assertNotIn(unwanted, " ".join(check["argv"]))

    def test_real_host_is_separate_explicit_fixed_command(self):
        checks = self.select(required=("headless-managed-system-workflow-journey",))
        self.assertEqual(checks["headless-managed-system-workflow-journey"]["argv"][1:],
            ["--import", "tsx", catalog.MANAGED_SYSTEM_WORKFLOW_CODE[0]])
        self.assertEqual(checks["headless-managed-system-workflow-journey"]["timeout"], 900)

    def test_explicit_generic_or_broader_work_cannot_borrow_the_feature_shortcut(self):
        for checks in (self.select(required=("control-plane",)), self.select(list(catalog.MANAGED_SYSTEM_WORKFLOW_SCOPE) + ["AGENTS.md"])):
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])

    def test_shared_original_host_changes_or_missing_support_restore_conservative_checks(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            for name in (*catalog.MANAGED_SYSTEM_WORKFLOW_REQUIRED, "dev-tools/config/contributor-check-profiles.json"):
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((self.root / name).read_bytes())
            self.assertTrue(catalog._asset_bridge_only(root, list(catalog.MANAGED_SYSTEM_WORKFLOW_GUARDS), catalog.MANAGED_SYSTEM_WORKFLOW_GUARDS))
            guarded = root / catalog.MANAGED_SYSTEM_WORKFLOW_CODE[2]
            original = guarded.read_bytes(); guarded.write_bytes(original + b"\n// Unreviewed shared-host edit\n")
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            guarded.write_bytes(original)
            for shared in catalog.MANAGED_SYSTEM_TRANSPORT_GUARDS:
                target = root / shared; retained_shared = target.read_bytes()
                target.write_bytes(retained_shared + b"\n// Unknown shared transport/helper change\n")
                self.assertFalse(catalog._asset_bridge_only(root, list(catalog.MANAGED_SYSTEM_WORKFLOW_GUARDS), catalog.MANAGED_SYSTEM_WORKFLOW_GUARDS))
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
                target.write_bytes(retained_shared)
            extra = next(name for name in catalog.MANAGED_SYSTEM_WORKFLOW_REQUIRED
                         if name not in catalog.MANAGED_SYSTEM_WORKFLOW_AUTOMATIC_REQUIRED)
            retained = (root / extra).read_bytes(); (root / extra).unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])
            (root / extra).write_bytes(retained)
            (root / catalog.MANAGED_SYSTEM_WORKFLOW_TESTS[0]).unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])

    def test_credential_fixture_delta_preserves_old_guards_and_rejects_other_lifetimes(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            for name in (*catalog.MANAGED_SYSTEM_WORKFLOW_REQUIRED, "dev-tools/config/contributor-check-profiles.json"):
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((self.root / name).read_bytes())
            name = catalog.MANAGED_SYSTEM_WORKFLOW_CODE[2]
            guarded = root / name; current = guarded.read_text()
            original_guard = catalog.MANAGED_SYSTEM_WORKFLOW_GUARDS[name]
            reversals = catalog.MANAGED_SYSTEM_CREDENTIAL_FIXTURE_REVERSALS
            self.assertEqual(len(reversals), 2)
            raw_original = current
            for exact, prior in original_guard[1]:
                self.assertEqual(raw_original.count(exact), 1); raw_original = raw_original.replace(exact, prior, 1)
            self.assertNotEqual(hashlib.sha256(raw_original.encode()).hexdigest(), original_guard[0])
            self.assertTrue(catalog._asset_bridge_only(root, list(catalog.MANAGED_SYSTEM_WORKFLOW_GUARDS), catalog.MANAGED_SYSTEM_WORKFLOW_GUARDS))
            previous = current
            for exact, prior in reversals:
                self.assertEqual(previous.count(exact), 1); previous = previous.replace(exact, prior, 1)
            guarded.write_text(previous)
            self.assertTrue(catalog._asset_bridge_only(root, list(catalog.MANAGED_SYSTEM_WORKFLOW_GUARDS), catalog.MANAGED_SYSTEM_WORKFLOW_GUARDS))
            self.assertIn("input.systemWorkflow === true ? 1200 : 600", current)
            guarded.write_text(current.replace("input.systemWorkflow === true ? 1200 : 600", "input.systemWorkflow === true ? 1201 : 600", 1))
            self.assertFalse(catalog._asset_bridge_only(root, list(catalog.MANAGED_SYSTEM_WORKFLOW_GUARDS), catalog.MANAGED_SYSTEM_WORKFLOW_GUARDS))
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(root=root)["control-plane"]["argv"])

    def test_task_availability_cohort_keeps_original_feature_and_database_checks(self):
        scope = list(catalog.SYSTEM_TASK_READ_AVAILABILITY_SCOPE)
        required = ("architecture",)
        checks = self.select(scope, required)
        expected = self.features | {"headless-system-test-publication-unit", "headless-system-test-publication-types",
            "headless-system-test-api-unit", "headless-system-test-api-types", "headless-desktop-system-workflow-unit",
            "headless-desktop-system-workflow-types", "headless-desktop-system-workflow-nodenext",
            "managed-saved-state-postgres-migration", "documentation", "agent-support", "architecture", "control-plane"}
        self.assertEqual(set(checks), expected)
        self.assertIn("modules/adapters/persistence/postgres/tests/postgres-database.unit.test.ts",
                      checks["managed-saved-state-postgres-migration"]["argv"])
        self.assertIn("dev-tools.helpers.tests.test_control_plane_headless_managed_system_workflow", checks["control-plane"]["argv"])
        self.assertNotIn("headless-managed-system-workflow-journey", checks)
        self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", checks["control-plane"]["argv"])
        broad = self.select(scope, (*required, "control-plane"))
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", broad["control-plane"]["argv"])
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py",
                      self.select(scope + ["modules/hosts/server/composition/unknown.ts"], required)["control-plane"]["argv"])

    def test_bounded_progress_changes_use_managed_runner_checks_without_native_execution(self):
        scope = list(catalog.MANAGED_SYSTEM_PROGRESS_SCOPE)
        checks = self.select(scope)
        self.assertEqual(set(checks), self.features | {"architecture", "documentation", "agent-support", "control-plane"})
        helper = "dev-tools/scripts/qualification/visual-composer/managed-system-progress.ts"
        self.assertIn(helper, checks["headless-managed-system-workflow-types"]["argv"])
        self.assertIn(helper, catalog.MANAGED_SYSTEM_WORKFLOW_REQUIRED)
        self.assertNotIn(helper, catalog.MANAGED_SYSTEM_WORKFLOW_AUTOMATIC_REQUIRED)
        self.assertLessEqual(len(catalog.MANAGED_SYSTEM_WORKFLOW_AUTOMATIC_REQUIRED), 16)
        self.assertIn("dev-tools.helpers.tests.test_control_plane_headless_managed_system_workflow", checks["control-plane"]["argv"])
        self.assertNotIn("headless-managed-system-workflow-journey", checks)
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(scope, ("control-plane",))["control-plane"]["argv"])
        self.assertIn("dev-tools/helpers/run_control_plane_tests.py",
                      self.select(scope + ["modules/domain/unrelated.ts"])["control-plane"]["argv"])
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            for name in (*catalog.MANAGED_SYSTEM_WORKFLOW_REQUIRED, "dev-tools/config/contributor-check-profiles.json"):
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True); target.write_bytes((self.root / name).read_bytes())
            self.assertNotIn("dev-tools/helpers/run_control_plane_tests.py", self.select(scope, root=root)["control-plane"]["argv"])
            beyond_cap = next(name for name in catalog.MANAGED_SYSTEM_WORKFLOW_REQUIRED
                              if name not in catalog.MANAGED_SYSTEM_WORKFLOW_AUTOMATIC_REQUIRED)
            retained = (root / beyond_cap).read_bytes(); (root / beyond_cap).unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(scope, root=root)["control-plane"]["argv"])
            (root / beyond_cap).write_bytes(retained); (root / helper).unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py", self.select(scope, root=root)["control-plane"]["argv"])

    def test_task_availability_cohort_rejects_unknown_guarded_bytes_and_missing_support(self):
        required = ("architecture", "managed-saved-state-postgres-migration")
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            support = tuple(dict.fromkeys(catalog.SYSTEM_TASK_READ_AVAILABILITY_SCOPE +
                catalog.HEADLESS_SYSTEM_TEST_PUBLICATION_REQUIRED + catalog.HEADLESS_SYSTEM_TEST_API_REQUIRED +
                catalog.MANAGED_SYSTEM_WORKFLOW_REQUIRED + catalog.DESKTOP_SYSTEM_WORKFLOW_REQUIRED))
            for name in support:
                target = root / name; target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((self.root / name).read_bytes())
            self.assertTrue(catalog._asset_bridge_only(root, list(catalog.SYSTEM_TASK_READ_AVAILABILITY_GUARDS),
                                                      catalog.SYSTEM_TASK_READ_AVAILABILITY_GUARDS))
            for name in catalog.SYSTEM_TASK_READ_AVAILABILITY_GUARDS:
                target = root / name; original = target.read_bytes()
                target.write_bytes(original + b"\n// Unknown production change\n")
                self.assertIn("dev-tools/helpers/run_control_plane_tests.py",
                    self.select(list(catalog.SYSTEM_TASK_READ_AVAILABILITY_SCOPE), required, root)["control-plane"]["argv"])
                target.write_bytes(original)
            missing = root / "modules/adapters/persistence/postgres/tests/postgres-database.unit.test.ts"
            missing.unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py",
                self.select(list(catalog.SYSTEM_TASK_READ_AVAILABILITY_SCOPE), required, root)["control-plane"]["argv"])
            missing.write_bytes((self.root / missing.relative_to(root)).read_bytes())
            beyond_cap = next(name for name in catalog.HEADLESS_SYSTEM_TEST_API_REQUIRED[16:]
                              if name not in catalog.SYSTEM_TASK_READ_AVAILABILITY_SCOPE)
            (root / beyond_cap).unlink()
            self.assertIn("dev-tools/helpers/run_control_plane_tests.py",
                self.select(list(catalog.SYSTEM_TASK_READ_AVAILABILITY_SCOPE), required, root)["control-plane"]["argv"])
