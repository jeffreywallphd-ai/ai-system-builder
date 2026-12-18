"""Keep the delegated provider check exact and retain fallback for other host changes."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

HELPERS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HELPERS))
from control_plane import catalog


class HeadlessReadRoutingTests(unittest.TestCase):
    def plan(self, paths, *required):
        return {row["id"]: row for row in catalog.plan(HELPERS.parents[1], paths, ["architecture", *required], "a" * 64)["selected"]}

    def test_data_task_status_check_covers_exact_contract_and_application_service(self):
        check = "headless-data-task-status"
        owner = "modules/application/use-cases/ingestion-acquisition/headless-ingestion-status.use-case.ts"
        barrel = "modules/contracts/headless/index.ts"
        self.assertIn(check, self.plan([owner]))
        selected = self.plan([owner, barrel], check)
        self.assertNotIn("focused-tests", selected)
        self.assertIn("modules/contracts/headless/tests/headless-data-task-status.unit.test.ts", selected[check]["argv"])
        local_source = "modules/contracts/headless/headless-data-local-file.ts"
        local_test = "modules/contracts/headless/tests/headless-data-local-file.unit.test.ts"
        self.assertIn(local_test, self.plan([local_source])[check]["argv"])
        provider_source = "modules/contracts/headless/headless-data-provider-file.ts"
        provider_checks = self.plan([provider_source])
        self.assertIn(local_test, provider_checks[check]["argv"])
        self.assertIn("headless-desktop-pinned-mcp", provider_checks)
        self.assertNotIn("focused-tests", provider_checks)
        packaged = "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-headless.e2e.spec.ts"
        desktop_plan = "headless-data-desktop-plan-qualification"
        exact_provider = self.plan([provider_source, packaged])
        self.assertIn(desktop_plan, exact_provider)
        self.assertIn("reviews an MCP plan in the app popup and reports the exact decision", exact_provider[desktop_plan]["argv"])
        self.assertIn("--project=packaged-desktop", exact_provider[desktop_plan]["argv"])
        self.assertEqual(exact_provider[desktop_plan]["argv"][1:3], ["--preserve-symlinks", "--preserve-symlinks-main"])
        self.assertNotIn("focused-tests", exact_provider)
        self.assertNotIn(desktop_plan, self.plan([packaged]))
        self.assertIn("focused-tests", self.plan([packaged]))
        self.assertIn("modules/application/use-cases/ingestion-acquisition/tests/headless-ingestion-status.unit.test.ts", selected[check]["argv"])
        file_owner = "modules/application/use-cases/ingestion-acquisition/governed-ingestion-tasks.use-case.ts"
        file_test = "modules/application/use-cases/ingestion-acquisition/tests/governed-ingestion-tasks.unit.test.ts"
        self.assertIn(file_test, self.plan([file_owner])[check]["argv"])
        self.assertNotIn("focused-tests", self.plan([file_owner, file_test], check))
        selection_owner = "modules/adapters/persistence/ingestion/createStructuredHeadlessLocalFileSelectionRepository.ts"
        selection_test = "modules/application/use-cases/ingestion-acquisition/tests/headless-local-file-selection.unit.test.ts"
        self.assertIn(selection_test, self.plan([selection_owner])[check]["argv"])
        self.assertNotIn("focused-tests", self.plan([selection_owner, selection_test], check))
        desktop_selection = "apps/desktop/src/main/desktopHeadlessLocalFileSelectionIpc.ts"
        desktop_selection_test = "apps/desktop/src/main/tests/desktop-headless-local-file-selection-ipc.unit.test.ts"
        self.assertIn(desktop_selection_test, self.plan([desktop_selection])[check]["argv"])
        file_plan = "modules/adapters/persistence/ingestion/createStructuredHeadlessLocalFilePlanStepStore.ts"
        file_plan_test = "modules/adapters/persistence/ingestion/tests/structured-headless-local-file-plan-step-store.unit.test.ts"
        self.assertIn(file_plan_test, self.plan([file_plan])[check]["argv"])
        self.assertNotIn("focused-tests", self.plan([file_plan, file_plan_test], check))
        self.assertNotIn("focused-tests", self.plan([desktop_selection, desktop_selection_test], check))
        panel = "modules/ui/shared/data-management/GuidedIngestionTaskPanel.tsx"
        panel_test = "modules/ui/shared/data-management/tests/GuidedIngestionTaskPanel.interaction.ui.test.tsx"
        self.assertIn(panel_test, self.plan([panel])[check]["argv"])
        self.assertNotIn("focused-tests", self.plan([panel, panel_test], check))
        data_transport_reference = "skills/control-ai-system-builder/references/mcp-tools.json"
        data_transport_test = "modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts"
        self.assertIn(data_transport_test, self.plan([data_transport_reference])["headless-desktop-pinned-mcp"]["argv"])
        managed_selection = "modules/hosts/server/composition/composeManagedHeadlessPlanApprovals.ts"
        managed_preview = "modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts"
        selected_managed = self.plan([managed_selection, managed_preview])
        managed_routes = "modules/adapters/transport/api-express/headless/tests/"
        self.assertIn(managed_routes + "managed-headless-agent-routes.integration.test.ts", selected_managed[check]["argv"])
        self.assertIn(managed_routes + "managed-browser-consent-route.integration.test.ts", selected_managed[check]["argv"])
        browser = "apps/thin-client/src/features/workspace/hooks/useManagedBrowserTakeover.ts"
        browser_data = "apps/thin-client/src/pages/ArtifactsPage.tsx"
        browser_check = self.plan([browser, browser_data])["managed-headless-browser-consent-ui"]
        self.assertIn("apps/thin-client/src/features/workspace/api/tests/managed-browser-plan-approval.unit.test.ts", browser_check["argv"])
        provider_host = "modules/hosts/shared/composition/composeIngestionAcquisitionRepository.ts"
        provider_registry_test = "modules/application/use-cases/tests/register-artifact-from-repo.use-case.unit.test.ts"
        provider_storage_test = "modules/adapters/persistence/ingestion/tests/structured-ingestion-acquisition-repository.unit.test.ts"
        provider_checks = self.plan([provider_host, provider_registry_test, provider_storage_test])
        self.assertNotIn("focused-tests", provider_checks)
        self.assertIn(provider_registry_test, provider_checks[check]["argv"])
        self.assertIn(provider_storage_test, provider_checks[check]["argv"])
        self.assertIn("focused-tests", self.plan([owner, "modules/contracts/headless/unrelated.ts"], check))

    def test_window_authority_check_covers_the_exact_core_and_keeps_neighbor_fallback(self):
        check = "headless-ui-control-authority"
        source = "modules/application/services/ui-control/ui-control-authority.service.ts"
        selected = self.plan([source])
        self.assertEqual(set(selected), {"architecture", check})
        self.assertIn("modules/application/services/ui-control/tests/ui-control-authority.unit.test.ts", selected[check]["argv"])
        other = "modules/application/services/ui-control/other-service.ts"
        self.assertIn("focused-tests", self.plan([source, other]))

    def test_composer_witness_routing_is_opt_in_and_exact(self):
        check = "headless-composer-draft-witnesses"
        inventory = "modules/ui/shared/notifications/tests/notificationMigrationInventory.ts"
        unrelated = "modules/ui/shared/system-builder/SystemFormComposerView.tsx"
        self.assertNotIn(check, self.plan([inventory]))
        scoped = self.plan([inventory], check)
        self.assertIn("operational-ui", scoped)
        self.assertNotIn("focused-tests", scoped)
        self.assertEqual(scoped[check]["argv"][-2:], [
            "modules/ui/shared/notifications/tests/notificationMigrationGuard.unit.test.ts",
            "dev-tools/helpers/tests/ui-coverage-census.unit.test.mjs",
        ])
        self.assertIn("focused-tests", self.plan([inventory, unrelated], check))

    def test_semantic_edit_check_is_exact_and_preserves_unrelated_fallback(self):
        source = "modules/application/use-cases/system-builder/headless-semantic-edit.use-case.ts"
        unrelated = "modules/application/use-cases/system-builder/published-system-form-runtime.use-case.ts"
        check = "headless-system-builder-semantic-edits"
        self.assertIn("focused-tests", self.plan([source]))
        self.assertEqual(set(self.plan([source], check)), {"architecture", check})
        self.assertIn("focused-tests", self.plan([source, unrelated], check))
        shared = "modules/hosts/shared/composition/composeSystemBuilder.ts"
        self.assertIn("focused-tests", self.plan([shared]))
        self.assertNotIn("focused-tests", self.plan([shared, source], check))

    def test_scoped_committed_change_check_has_exact_ownership(self):
        source = "modules/application/use-cases/system-builder/headless-committed-changes.use-case.ts"
        check = "headless-system-builder-semantic-edits"
        self.assertIn("focused-tests", self.plan([source]))
        self.assertEqual(set(self.plan([source], check)), {"architecture", check})
        self.assertIn("modules/application/use-cases/system-builder/tests/headless-committed-changes.unit.test.ts",
                      self.plan([source], check)[check]["argv"])

    def test_journal_check_runs_ordinary_and_delegated_storage_fixtures(self):
        source = "modules/adapters/persistence/system-builder/structuredSystemChangeJournal.ts"
        check = "headless-desktop-activation"
        selected = self.plan([source], check)
        self.assertNotIn("focused-tests", selected)
        self.assertIn("modules/adapters/persistence/system-builder/tests/structured-headless-operation-store.unit.test.ts", selected[check]["argv"])
        self.assertIn("modules/adapters/persistence/system-builder/tests/structured-system-builder-repository.unit.test.ts", selected[check]["argv"])
        port = "modules/application/ports/system-builder/headless-operation-store.port.ts"
        semantic = "headless-system-builder-semantic-edits"
        self.assertIn("focused-tests", self.plan([port], check))
        semantic_plan = self.plan([port], semantic)
        self.assertNotIn("focused-tests", semantic_plan)
        self.assertIn("modules/application/use-cases/system-builder/tests/headless-committed-changes.unit.test.ts", semantic_plan[semantic]["argv"])

    def test_owned_provider_and_contract_use_the_exact_check(self):
        host_test = "modules/hosts/desktop/composition/tests/desktop-headless-reads.unit.test.ts"
        checks = self.plan([host_test, "modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts"])
        # Shared readers now also require the feature regressions they compose.
        self.assertTrue({"headless-desktop-read-provider", "architecture"} <= set(checks))
        self.assertNotIn("focused-tests", checks)
        self.assertEqual(checks["headless-desktop-read-provider"]["argv"], [
            "node", "--import", "tsx", "--test", "--", host_test,
            "modules/contracts/headless/tests/headless-read-request.unit.test.ts",
        ])

    def test_broad_composition_and_unrelated_changes_keep_existing_tests(self):
        other = "modules/hosts/desktop/composition/composeDesktopArtifactFeature.ts"
        check = "headless-desktop-read-provider"
        auto = "modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts"
        self.assertNotIn(check, self.plan([other]))
        for root in ("modules/hosts/desktop/composition/composeDesktopHost.ts",
                     "modules/hosts/shared/composition/composeSystemBuilder.ts"):
            with self.subTest(root=root):
                self.assertIn("focused-tests", self.plan([root]))
                self.assertIn(check, self.plan([root, auto]))
                self.assertIn("focused-tests", self.plan([root, auto]))
                self.assertNotIn("focused-tests", self.plan([root, auto], check))
                self.assertIn("focused-tests", self.plan([other, root, auto], check))

    def test_activation_keeps_generic_for_broad_or_unrelated_desktop_changes_without_opt_in(self):
        check = "headless-desktop-activation"
        activation = "apps/desktop/src/main/desktopHeadlessPairingIpc.ts"
        main = "apps/desktop/src/main/index.ts"
        other = "apps/desktop/src/main/revealModelPath.ts"
        self.assertEqual(set(self.plan([activation])), {check, "architecture"})
        self.assertIn("focused-tests", self.plan([activation, main]))
        self.assertIn("focused-tests", self.plan([activation, main], "headless-desktop-read-provider"))
        self.assertNotIn("focused-tests", self.plan([activation, main], check))
        self.assertIn("focused-tests", self.plan([activation, main, other], check))
        host = "modules/hosts/desktop/composition/composeDesktopHost.ts"
        self.assertIn("focused-tests", self.plan([activation, host]))
        self.assertNotIn("focused-tests", self.plan([activation, host], check))
        feed = "modules/hosts/desktop/composition/registerDesktopSystemChangePoll.ts"
        self.assertIn("focused-tests", self.plan([feed]))
        self.assertNotIn("focused-tests", self.plan([feed], check))
        self.assertIn("modules/hosts/desktop/composition/tests/desktop-system-change-poll.unit.test.ts", self.plan([feed], check)[check]["argv"])

    def test_desktop_authoring_batch_activation_covers_only_the_complete_guarded_cohort(self):
        check = "headless-desktop-activation"
        paths = list(catalog.HEADLESS_DESKTOP_AUTHORING_BATCH_SOURCES)
        actual_guard = catalog._asset_bridge_only

        def scoped_guard(root, names, guards):
            return (set(names) == set(paths) if guards is catalog.HEADLESS_DESKTOP_AUTHORING_BATCH_GUARDS
                    else actual_guard(root, names, guards))

        with patch.object(catalog, "_asset_bridge_only", side_effect=scoped_guard):
            selected = self.plan(paths, check)
            self.assertEqual(set(selected), {"architecture", check})
            self.assertEqual(selected[check]["argv"].count(catalog.HEADLESS_DESKTOP_AUTHORING_BATCH_VALIDATOR), 1)
            routine = self.plan(paths, check, "documentation", "agent-support")
            self.assertEqual(set(routine), {"architecture", "documentation", "agent-support", check})
            unrelated_alias = self.plan(paths, check, "operational-ui")
            self.assertIn("operational-ui", unrelated_alias)
            self.assertIn("focused-tests", unrelated_alias)
            self.assertIn("focused-tests", self.plan(paths))
            self.assertIn("focused-tests", self.plan(paths[:-1], check))
            self.assertIn("focused-tests", self.plan([catalog.HEADLESS_DESKTOP_AUTHORING_BATCH_COMPOSITION], check))
            self.assertIn("focused-tests", self.plan(paths, check, "focused-tests"))
            whole = self.plan(paths, check, "control-plane")
            self.assertIn("focused-tests", whole)
            self.assertEqual(whole["control-plane"]["argv"],
                             [sys.executable, "-B", "dev-tools/helpers/run_control_plane_tests.py"])
            fixture = "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-ui-takeover.e2e.spec.ts"
            self.assertIn("focused-tests", self.plan([*paths, fixture], check))
            self.assertIn("focused-tests", self.plan([*paths, "modules/unknown.ts"], check))

        def rejected_guard(root, names, guards):
            return guards is not catalog.HEADLESS_DESKTOP_AUTHORING_BATCH_GUARDS and actual_guard(root, names, guards)

        with patch.object(catalog, "_asset_bridge_only", side_effect=rejected_guard):
            self.assertIn("focused-tests", self.plan(paths, check))

    def test_desktop_authoring_router_registration_keeps_explicit_and_unknown_checks(self):
        paths = list(catalog.HEADLESS_DESKTOP_AUTHORING_ROUTING_SCOPE)
        actual_guard = catalog._asset_bridge_only

        def routing_guard(root, names, guards, **limits):
            return (set(names) == set(paths) if guards is catalog.HEADLESS_DESKTOP_AUTHORING_ROUTING_GUARDS
                    else actual_guard(root, names, guards, **limits))

        original = [sys.executable, "-B", "dev-tools/helpers/run_control_plane_tests.py"]
        with patch.object(catalog, "_asset_bridge_only", side_effect=routing_guard):
            scoped = self.plan(paths, "documentation", "agent-support")
            self.assertEqual(set(scoped), {"architecture", "documentation", "agent-support", "control-plane"})
            self.assertEqual(scoped["control-plane"]["argv"], [sys.executable, "-B", "-m", "unittest",
                *catalog.HEADLESS_DESKTOP_AUTHORING_ROUTING_TESTS])
            for changed, required in ((paths, ("control-plane",)), (paths, ("focused-tests",)),
                    (paths[:-1], ()), ([*paths, "modules/unknown.ts"], ())):
                with self.subTest(paths=changed, required=required):
                    self.assertEqual(self.plan(changed, *required)["control-plane"]["argv"], original)

        def rejected_guard(root, names, guards, **limits):
            return guards is not catalog.HEADLESS_DESKTOP_AUTHORING_ROUTING_GUARDS and actual_guard(root, names, guards, **limits)

        with patch.object(catalog, "_asset_bridge_only", side_effect=rejected_guard):
            self.assertEqual(self.plan(paths, "documentation")["control-plane"]["argv"], original)

    def test_mcp_checks_are_exact_and_preserve_other_transport_coverage(self):
        mcp = "modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts"
        # Keep the original transport owner while allowing related feature checks.
        checks = self.plan([mcp])
        self.assertTrue({"architecture", "headless-desktop-pinned-mcp"} <= set(checks))
        self.assertNotIn("focused-tests", checks)
        other = "modules/adapters/transport/headless-loopback/other-source.ts"
        self.assertIn("focused-tests", self.plan([mcp, other], "headless-desktop-activation"))
        barrel = "modules/contracts/headless/index.ts"
        self.assertIn("focused-tests", self.plan([mcp, barrel]))
        self.assertNotIn("focused-tests", self.plan([mcp, barrel], "headless-desktop-activation"))

    def test_plan_skill_grade_runs_only_in_its_exact_mcp_profile(self):
        check = "headless-desktop-pinned-mcp"
        grade = "dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts"
        other = "dev-tools/scripts/agent-support/tests/unrelated.unit.test.ts"
        selected = self.plan([grade], check)
        self.assertIn(grade, selected[check]["argv"])
        self.assertNotIn("focused-tests", selected)
        self.assertIn("focused-tests", self.plan([grade, other], check))

    def test_packaged_headless_check_is_opt_in_and_exact(self):
        fixture = "dev-tools/scripts/qualification/visual-composer/e2e/headless-desktop-fixture.ts"
        unrelated = "modules/contracts/headless/some-other-source.ts"
        check = "headless-packaged-desktop-journey"
        self.assertNotIn(check, self.plan([fixture]))
        selected = self.plan([fixture], check)
        self.assertNotIn("focused-tests", selected)
        self.assertEqual(selected[check]["argv"][-3:], [
            "--project=packaged-desktop", "packaged-desktop-headless.e2e.spec.ts",
            "packaged-desktop-ui-takeover.e2e.spec.ts",
        ])
        self.assertIn("focused-tests", self.plan([fixture, unrelated], check))

    def test_managed_plan_staging_uses_exact_checks_and_keeps_neighbor_fallback(self):
        sources = [
            "apps/server/src/createServer.ts",
            "modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts",
            "modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts",
            "modules/hosts/shared/composition/headlessPlanReview.ts",
            "modules/adapters/security/oidc/createOidcBearerTokenVerifierAdapter.ts",
            "dev-tools/scripts/qualification/visual-composer/managed-headless-plan-staging.ts",
        ]
        checks = ("managed-headless-live-fixture", "managed-headless-client-policy", "managed-headless-transactional-authoring")
        self.assertIn("focused-tests", self.plan(sources))
        selected = self.plan(sources, *checks)
        self.assertNotIn("focused-tests", selected)
        self.assertIn("modules/adapters/security/oidc/tests/oidc-bearer-token-verifier.unit.test.ts",
                      selected["managed-headless-client-policy"]["argv"])
        self.assertIn("modules/hosts/desktop/composition/tests/desktop-headless-connection.unit.test.ts",
                      selected["managed-headless-transactional-authoring"]["argv"])
        self.assertIn("focused-tests", self.plan(sources + ["apps/server/src/unrelated-route.ts"], *checks))

    def test_browser_plan_approval_checks_the_http_and_transaction_boundaries(self):
        route = "modules/adapters/transport/api-express/headless/registerManagedBrowserConsentRoute.ts"
        contract = "modules/contracts/headless/managed-browser-plan-approval.ts"
        service = "modules/hosts/server/composition/composeManagedHeadlessPlanApprovals.ts"
        http = "managed-headless-browser-consent-http"
        transaction = "managed-headless-transactional-authoring"
        automatic = self.plan([route, contract, service])
        self.assertNotIn("focused-tests", automatic)
        self.assertIn("modules/hosts/server/composition/tests/managed-headless-authoring.unit.test.ts",
                      automatic["headless-data-task-status"]["argv"])
        scoped = self.plan([route, contract, service], http, transaction)
        self.assertNotIn("focused-tests", scoped)
        self.assertIn("modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts", scoped[http]["argv"])
        self.assertIn("modules/hosts/server/composition/tests/managed-headless-authoring.unit.test.ts", scoped[transaction]["argv"])
        self.assertIn("focused-tests", self.plan([route, contract, service, "modules/contracts/headless/unrelated.ts"], http, transaction))

    def test_browser_plan_popup_checks_the_shared_desktop_and_browser_views(self):
        popup = "modules/ui/shared/headless/HeadlessPlanApprovalDialog.tsx"
        workspace = "apps/thin-client/src/features/workspace/hooks/useManagedBrowserTakeover.ts"
        browser_fixture = "dev-tools/scripts/qualification/visual-composer/managed-headless-browser-plan-approval.ts"
        ui = "managed-headless-browser-consent-ui"
        live = "managed-headless-browser-live-fixture"
        automatic_live = self.plan([browser_fixture])
        self.assertNotIn("focused-tests", automatic_live)
        self.assertIn("dev-tools/scripts/qualification/tests/managed-reference-lifecycle.unit.test.mjs",
                      automatic_live[live]["argv"])
        selected = self.plan([popup, workspace, browser_fixture], ui, live)
        self.assertNotIn("focused-tests", selected)
        self.assertIn("apps/desktop/src/renderer/features/settings/tests/recent-headless-chat-tasks.ui.test.tsx", selected[ui]["argv"])
        self.assertIn("apps/thin-client/src/features/workspace/api/tests/managed-browser-plan-approval.unit.test.ts", selected[ui]["argv"])
        self.assertIn("focused-tests", self.plan([popup, workspace, browser_fixture, "modules/ui/shared/headless/unrelated.tsx"], ui, live))
