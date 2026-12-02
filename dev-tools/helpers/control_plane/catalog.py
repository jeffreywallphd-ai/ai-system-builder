"""Trusted command identities and complete per-path impact selection."""
from __future__ import annotations

import fnmatch
import hashlib
import re
import stat
import sys
from pathlib import Path

from .common import digest, fields, read_json, relative, refuse
from .storage import confined_path
from .contracts import ControlError

# The exact regression executor already admits only a tracked test. Keep these
# two form checks separate so one host does not select the other application's tests.
IMAGE_FORM_CHECKS = {
    "thin-image-form-ui": (
        "apps/thin-client/src/features/image-generation/components/ImageGenerationFeature.tsx",
        "apps/thin-client/src/features/image-generation/tests/image-generation-feature.unit.test.tsx",
    ),
    "desktop-image-form-ui": (
        "apps/desktop/src/renderer/features/image-generation/components/ImageGenerationForm.tsx",
        "apps/desktop/src/renderer/features/image-generation/tests/image-generation-feature.unit.test.tsx",
    ),
}

# Opt in only for scoped work with this existing Dataset Preparation suite.
# Ordinary edits to the worker driver still receive generic test selection.
OPT_IN_REGRESSION_CHECKS = {
    "desktop-image-storage-labels": (
        "apps/desktop/src/renderer/features/image-generation/tests/desktop-image-ipc-storage.ui.test.tsx",
        "apps/desktop/src/renderer/features/image-generation/tests/desktop-image-ipc-storage.ui.test.tsx",
    ),
    "dataset-preparation-core-unit": (
        "modules/adapters/runtime/python/worker/tasks/prepare_training_dataset.py",
        "modules/adapters/runtime/python/worker/tests/test_prepare_training_dataset_task.py",
    ),
}

ASSET_DEFENSIVE_TESTS = (
    "modules/application/use-cases/asset-package/tests/asset-package-lifecycle.unit.test.ts",
    "modules/application/use-cases/asset-package/tests/asset-package-workspace-authorization.unit.test.ts",
    "modules/application/use-cases/asset-studio/tests/asset-studio-workflow.unit.test.ts",
    "modules/application/use-cases/asset-authoring/tests/asset-derived-customization-workflow.unit.test.ts",
    "modules/application/services/asset/tests/workspace-asset-registry-read-facade.service.unit.test.ts",
    "modules/adapters/persistence/asset-publication/tests/asset-definition-publication.unit.test.ts",
    "modules/adapters/transport/api-express/asset-package/tests/asset-package-transport-parity.unit.test.ts",
    "modules/adapters/transport/api-express/asset-studio/tests/asset-studio-transport-parity.unit.test.ts",
    "dev-tools/scripts/architecture/tests/asset-system-fitness.unit.test.mjs",
)

STANDARD_RUNNER_CORE_TEST = "dev-tools/scripts/testing/tests/non-browser-test-runner-core.unit.test.ts"
STANDARD_RUNNER_SOURCES = (
    "dev-tools/scripts/testing/run-non-browser-tests.mjs",
    "dev-tools/scripts/testing/non-browser-test-runner-core.mjs",
    STANDARD_RUNNER_CORE_TEST,
)
AUTHORED_FIXTURE_COLLECTION_TESTS = (
    "dev-tools/scripts/testing/source-tree-contamination-guard.test.mjs",
    STANDARD_RUNNER_CORE_TEST,
    "modules/adapters/runtime/python/tests/windows-training-result-store.unit.test.mjs",
    "modules/adapters/runtime/python/tests/windows-training-result-store.native.integration.test.mjs",
)
AUTHORED_FIXTURE_COLLECTION_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_authored_fixture_collection.py"
AUTHORED_FIXTURE_COLLECTION_SCOPE = (
    "dev-tools/scripts/testing/source-tree-contamination-guard.mjs",
    AUTHORED_FIXTURE_COLLECTION_TESTS[0],
    STANDARD_RUNNER_SOURCES[0],
    "dev-tools/README.md",
    "dev-tools/helpers/control_plane/catalog.py",
    AUTHORED_FIXTURE_COLLECTION_CONTROLLER,
)
AUTHORED_FIXTURE_COLLECTION_REQUIRED = tuple(dict.fromkeys(
    AUTHORED_FIXTURE_COLLECTION_SCOPE + AUTHORED_FIXTURE_COLLECTION_TESTS + (
        STANDARD_RUNNER_SOURCES[1],
        "modules/adapters/filesystem-security/windowsTrainingResultStore.cc",
        "dev-tools/helpers/tests/test_control_plane_focused.py",
    )
))
CONTRACT_FAMILY_COMPATIBILITY_CODE = (
    "modules/application/use-cases/asset/headless-asset-composition-preview.use-case.ts",
    "modules/application/use-cases/asset/headless-asset-metadata.use-case.ts",
    "modules/application/use-cases/asset/headless-asset-plan-change.use-case.ts",
    "modules/application/use-cases/asset/tests/headless-asset-composition-preview.unit.test.ts",
    "modules/application/use-cases/asset/tests/headless-asset-metadata.unit.test.ts",
    "modules/application/use-cases/asset/tests/headless-asset-plan-change.unit.test.ts",
    "modules/application/use-cases/context-management/context-generation.use-case.ts",
    "modules/application/use-cases/ingestion-acquisition/tests/headless-dataset-preparation.unit.test.ts",
    "modules/adapters/persistence/ingestion/createStructuredHeadlessDatasetResultStore.ts",
    "modules/adapters/persistence/system-builder/createStructuredHeadlessAssetPlanChangeStore.ts",
    "modules/adapters/persistence/system-builder/createStructuredHeadlessContextResultStore.ts",
    "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts",
    "modules/hosts/shared/composition/headlessAssetPlanChanges.ts",
    "modules/hosts/shared/composition/tests/headless-asset-plan-change-owners.unit.test.ts",
)
CONTRACT_FAMILY_COMPATIBILITY_TESTS = (
    "modules/contracts/settings/tests/settings-family-invariants.unit.test.ts",
    "modules/contracts/storage/tests/storage-family-invariants.unit.test.ts",
    "modules/contracts/tests/contracts-public-surface-discipline.unit.test.ts",
)
CONTRACT_FAMILY_COMPATIBILITY_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_contract_family_compatibility.py"
CONTRACT_FAMILY_COMPATIBILITY_SCOPE = CONTRACT_FAMILY_COMPATIBILITY_CODE + CONTRACT_FAMILY_COMPATIBILITY_TESTS[:2] + (
    "dev-tools/README.md", "dev-tools/helpers/control_plane/catalog.py", CONTRACT_FAMILY_COMPATIBILITY_CONTROLLER,
)
CONTRACT_FAMILY_COMPATIBILITY_REQUIRED = tuple(dict.fromkeys(
    CONTRACT_FAMILY_COMPATIBILITY_SCOPE + CONTRACT_FAMILY_COMPATIBILITY_TESTS + (
        "dev-tools/helpers/tests/test_control_plane_focused.py",
    )
))
SOURCE_BOUND_FIXTURE_TESTS = (
    "dev-tools/scripts/qualification/headless-model-download/public-model-download-inputs.unit.test.ts",
    "dev-tools/scripts/qualification/headless-model-hosts/managed-owned-training-feature.unit.test.ts",
    "dev-tools/scripts/qualification/headless-model-hosts/managed-postgres-feature.unit.test.ts",
    "dev-tools/scripts/qualification/headless-model-hosts/native-controller-ack-diagnostic.unit.test.ts",
    "dev-tools/scripts/qualification/headless-model-hosts/public-model-host-inputs.unit.test.ts",
    "dev-tools/scripts/qualification/tests/headless-context-default-port.unit.test.mjs",
    "dev-tools/scripts/qualification/tests/headless-model-window-profile.unit.test.ts",
    "dev-tools/scripts/qualification/tests/managed-headless-model-window.unit.test.ts",
    "dev-tools/scripts/qualification/tests/roadmap-record-storage.unit.test.mjs",
    "modules/adapters/runtime/python/tests/approved-training-runtime-session.unit.test.ts",
    "modules/adapters/runtime/python/tests/createPythonRuntimeSupervisor.unit.test.ts",
    "modules/adapters/transport/headless-loopback/tests/desktop-headless-loopback.unit.test.ts",
    "modules/adapters/transport/headless-mcp/tests/headless-asset-composition-public-reads.unit.test.ts",
    "modules/adapters/transport/headless-mcp/tests/headless-asset-public-reads.unit.test.ts",
    "modules/adapters/transport/headless-mcp/tests/headless-asset-plan-inputs.unit.test.ts",
    "modules/adapters/transport/headless-mcp/tests/headless-managed-conversation-public.unit.test.ts",
    "modules/application/use-cases/model/tests/headless-approved-training-owner.unit.test.ts",
)
SOURCE_BOUND_FIXTURE_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_source_bound_fixtures.py"
SOURCE_BOUND_FIXTURE_CONTEXT_TEST = "dev-tools/scripts/qualification/tests/headless-context-fixture.unit.test.ts"
SOURCE_BOUND_FIXTURE_SCOPE = STANDARD_RUNNER_SOURCES + (
    SOURCE_BOUND_FIXTURE_CONTEXT_TEST, "dev-tools/helpers/control_plane/catalog.py",
    SOURCE_BOUND_FIXTURE_CONTROLLER, "dev-tools/README.md",
)
SOURCE_BOUND_FIXTURE_REQUIRED = tuple(dict.fromkeys(SOURCE_BOUND_FIXTURE_SCOPE + SOURCE_BOUND_FIXTURE_TESTS + (
    "dev-tools/helpers/tests/test_control_plane_focused.py",
)))
CONTROLLER_ENVIRONMENT_SCOPE = (
    "dev-tools/scripts/testing/control-plane-guard.unit.test.mjs",
    "dev-tools/scripts/testing/control-plane-test-environment.mjs",
    "dev-tools/scripts/testing/control-plane-test-environment.unit.test.mjs",
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_controller_environment.py",
    "dev-tools/README.md",
)
AUTOMATIC_COVERAGE_REPAIR_SCOPE = (
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_automatic_coverage.py",
    "dev-tools/helpers/run_focused_checks.py",
    "dev-tools/helpers/run_control_plane_tests.py",
    "dev-tools/helpers/tests/test_control_plane_runner.py",
    "dev-tools/scripts/testing/control-plane-guard.unit.test.mjs",
    "dev-tools/README.md",
    "docs/diagnostics/ai-development-control-plane.md",
)
AUTOMATIC_COVERAGE_REPAIR_SUPPORT = AUTOMATIC_COVERAGE_REPAIR_SCOPE + (
    "dev-tools/scripts/testing/control-plane-test-environment.mjs",
    "dev-tools/scripts/testing/control-plane-test-environment.unit.test.mjs",
    "dev-tools/helpers/tests/test_control_plane_focused.py",
    "dev-tools/helpers/tests/test_control_plane_headless_context_execution.py",
    "dev-tools/helpers/tests/test_control_plane_headless_training_execution.py",
    "dev-tools/helpers/tests/test_control_plane_archives.py",
    "dev-tools/helpers/tests/test_control_plane_journal_capacity.py",
)
CONTROLLER_REPAIR_MODULES = (
    'test_control_plane',
    'test_control_plane_activity',
    'test_control_plane_archives',
    'test_control_plane_automatic_coverage',
    'test_control_plane_capture',
    'test_control_plane_checkpoint_copy',
    'test_control_plane_controller_environment',
    'test_control_plane_conversations_managed',
    'test_control_plane_focused',
    'test_control_plane_headless_asset_composition_preview',
    'test_control_plane_headless_asset_composition_public',
    'test_control_plane_headless_asset_metadata',
    'test_control_plane_headless_asset_plan_change',
    'test_control_plane_headless_asset_plan_execution',
    'test_control_plane_headless_asset_plan_inputs',
    'test_control_plane_headless_asset_public_reads',
    'test_control_plane_headless_boundary',
    'test_control_plane_headless_context_execution',
    'test_control_plane_headless_context_preview',
    'test_control_plane_headless_dataset_preview',
    'test_control_plane_headless_model_inventory',
    'test_control_plane_headless_training_approval',
    'test_control_plane_headless_training_execution',
    'test_control_plane_headless_training_host_approval',
    'test_control_plane_headless_training_review',
    'test_control_plane_headless_training_runtime',
    'test_control_plane_headless_training_save',
    'test_control_plane_headless_training_step',
    'test_control_plane_installed_startup_admission',
    'test_control_plane_journal_capacity',
    'test_control_plane_local_usage',
    'test_control_plane_managed_model_persistence',
    'test_control_plane_managed_workflow_reads',
    'test_control_plane_managed_workflow_transport',
    'test_control_plane_message_keys',
    'test_control_plane_model_download_public_roots',
    'test_control_plane_model_presentation',
    'test_control_plane_model_window_journey',
    'test_control_plane_native_controller_diagnostic',
    'test_control_plane_operational_ui_profile',
    'test_control_plane_original_training_files',
    'test_control_plane_phases',
    'test_control_plane_plan_step_startup',
    'test_control_plane_planning_scopes',
    'test_control_plane_protected_training_workflow',
    'test_control_plane_public_model_continuation',
    'test_control_plane_public_model_download_journeys',
    'test_control_plane_public_model_host_profile',
    'test_control_plane_public_model_managed',
    'test_control_plane_public_model_recheck',
    'test_control_plane_public_text_bridge',
    'test_control_plane_public_text_hosts',
    'test_control_plane_roadmap_storage',
    'test_control_plane_runner',
    'test_control_plane_scoped_metrics',
    'test_control_plane_security_status_profile',
    'test_control_plane_source_bound_fixtures',
    'test_control_plane_support_registry',
    'test_control_plane_training_exit_barrier',
    'test_control_plane_training_io_retirement',
    'test_control_plane_training_local_configuration',
    'test_control_plane_training_local_loader_fixture',
    'test_control_plane_training_output_channel',
    'test_control_plane_training_output_delivery',
    'test_control_plane_training_output_receiver',
    'test_control_plane_training_output_retirement',
    'test_control_plane_training_public_desktop',
    'test_control_plane_training_public_managed',
    'test_control_plane_training_resource_approval',
    'test_control_plane_training_resource_settings',
    'test_control_plane_training_result_validation',
    'test_control_plane_training_scoped_staging',
    'test_control_plane_training_session_exit',
    'test_control_plane_training_storage_boundary',
    'test_control_plane_training_storage_budget',
    'test_control_plane_usage',
    'test_control_plane_usage_scopes',
    'test_control_plane_user_presentation',
    'test_control_plane_valid_model_transfer',
    'test_control_plane_windows_training_result_store',
)
CONTROLLER_REPAIR_SCOPE = tuple(dict.fromkeys(AUTOMATIC_COVERAGE_REPAIR_SCOPE + (
    "dev-tools/helpers/control_plane/storage.py", "dev-tools/helpers/control_plane/usage_local.py",
) + tuple(
    "dev-tools/helpers/tests/" + name + ".py" for name in CONTROLLER_REPAIR_MODULES)))
CONTROLLER_REPAIR_REQUIRED = tuple(dict.fromkeys(CONTROLLER_REPAIR_SCOPE + AUTOMATIC_COVERAGE_REPAIR_SUPPORT))
ASSET_BROWSER_SOURCES = (
    "dev-tools/scripts/qualification/visual-composer/e2e/thin-client-visual-composer.e2e.spec.ts",
    "dev-tools/scripts/qualification/tests/functionality-qualification.unit.test.mjs",
    "modules/ui/shared/styles/components/home.css",
)

# Keep Form-specific paths exact so unrelated Desktop and host work still needs evidence.
FORM_HOST_DEFINITIONS = (
    "dev-tools/scripts/qualification/visual-composer/e2e/form-composer-authoring-journey.ts",
    "dev-tools/scripts/qualification/visual-composer/e2e/form-composer-desktop-profile.ts",
    "dev-tools/scripts/qualification/visual-composer/e2e/form-composer-publication-journey.ts",
    "dev-tools/scripts/qualification/visual-composer/e2e/form-composer-native-observation.ts",
    "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-form-composer.e2e.spec.ts",
    "dev-tools/scripts/qualification/visual-composer/e2e/managed-reference-form-composer.e2e.spec.ts",
    "dev-tools/scripts/qualification/tests/form-composer-host-definitions.unit.test.mjs",
)

MANAGED_ASSETS_RESTART_LOADER_FILES = (
    "dev-tools/scripts/qualification/visual-composer/visual-composer-host-lifecycle.mjs",
    "dev-tools/scripts/qualification/visual-composer/visual-composer-owned-process.mjs",
    "dev-tools/scripts/qualification/visual-composer/managed-reference-host.ts",
    "dev-tools/scripts/qualification/tests/managed-assets-restart-loader.unit.test.mjs",
)

HEADLESS_DESKTOP_READ_SOURCES = (
    "modules/contracts/README.md",
    "modules/contracts/headless/index.ts",
    "modules/contracts/headless/headless-read-request.ts",
    "modules/contracts/headless/tests/headless-read-request.unit.test.ts",
    "modules/contracts/headless/headless-read-result.ts",
    "modules/hosts/shared/composition/composeSystemBuilder.ts",
    "modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts",
    "modules/hosts/desktop/composition/composeDesktopHost.ts",
    "modules/hosts/desktop/composition/README.md",
    "modules/hosts/desktop/composition/tests/desktop-headless-reads.unit.test.ts",
)
HEADLESS_DESKTOP_READ_CHECK = "headless-desktop-read-provider"
HEADLESS_DESKTOP_READ_AUTOMATIC_SOURCES = (
    "modules/contracts/headless/headless-read-request.ts",
    "modules/contracts/headless/tests/headless-read-request.unit.test.ts",
    "modules/contracts/headless/headless-read-result.ts",
    "modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts",
    "modules/hosts/desktop/composition/tests/desktop-headless-reads.unit.test.ts",
)
HEADLESS_DESKTOP_ACTIVATION_CHECK = "headless-desktop-activation"
HEADLESS_DESKTOP_ACTIVATION_AUTOMATIC_SOURCES = (
    "apps/desktop/src/main/desktopHeadlessPairingIpc.ts",
    "apps/desktop/src/main/tests/desktop-headless-pairing-ipc.unit.test.ts",
    "apps/desktop/src/renderer/features/settings/components/HeadlessClientSettings.tsx",
    "modules/contracts/headless/desktop-headless-pairing.ts",
    "modules/hosts/desktop/composition/composeDesktopHeadlessConnection.ts",
    "modules/hosts/desktop/composition/tests/desktop-headless-connection.unit.test.ts",
)
HEADLESS_DESKTOP_ACTIVATION_SCOPED_SOURCES = HEADLESS_DESKTOP_ACTIVATION_AUTOMATIC_SOURCES + (
    "apps/desktop/src/renderer/features/system-builder/api/observeDesktopSavedSystems.ts",
    "apps/desktop/src/renderer/features/system-builder/api/observeDesktopSavedSystems.unit.test.ts",
    "apps/desktop/src/renderer/pages/SystemBuilderPage.tsx",
    "modules/contracts/headless/desktop-system-change-poll.ts",
    "modules/hosts/desktop/composition/registerDesktopSystemChangePoll.ts",
    "modules/hosts/desktop/composition/tests/desktop-system-change-poll.unit.test.ts",
    "modules/ui/shared/system-builder/SystemManagementWorkspace.tsx",
    "modules/ui/shared/system-builder/tests/SystemManagementWorkspace.interaction.ui.test.tsx",
    "modules/adapters/persistence/system-builder/createStructuredSystemBuilderRepository.ts",
    "modules/adapters/persistence/system-builder/structuredSystemChangeJournal.ts",
    "modules/adapters/persistence/system-builder/tests/structured-headless-operation-store.unit.test.ts",
    "modules/adapters/persistence/system-builder/createStructuredHeadlessOperationStore.ts",
    "modules/hosts/desktop/composition/composeDesktopHeadlessAuthoring.ts",
    "modules/hosts/desktop/composition/composeDesktopHost.ts",
    "modules/hosts/desktop/composition/registerDesktopHeadlessTaskList.ts",
    "modules/hosts/desktop/composition/tests/desktop-headless-task-list.unit.test.ts",
    "modules/contracts/headless/desktop-headless-chat-tasks.ts",
    "modules/hosts/desktop/composition/tests/desktop-headless-authoring.unit.test.ts",
    "modules/hosts/desktop/composition/composeDesktopHeadlessConversation.ts",
    "modules/hosts/desktop/composition/tests/desktop-headless-conversation.unit.test.ts",
    "modules/contracts/headless/index.ts",
    "apps/desktop/src/main/index.ts",
    "apps/desktop/src/preload/exposedApi.ts",
    "apps/desktop/src/renderer/lib/desktopApi.ts",
    "apps/desktop/src/renderer/pages/SettingsPage.tsx",
    "modules/adapters/security/headless/createDesktopHeadlessClientAuthority.ts",
    "modules/adapters/security/headless/tests/desktop-headless-client-authority.unit.test.ts",
    "modules/adapters/security/headless/README.md",
    "modules/adapters/transport/headless-loopback/startDesktopHeadlessLoopback.ts",
    "modules/adapters/transport/headless-loopback/createDesktopPinnedLoopbackAgent.ts",
    "modules/adapters/transport/headless-loopback/index.ts",
    "modules/adapters/transport/headless-loopback/README.md",
    "modules/adapters/transport/headless-loopback/tests/desktop-headless-loopback.unit.test.ts",
)
HEADLESS_MCP_CHECK = "headless-desktop-pinned-mcp"
HEADLESS_PACKAGED_CHECK = "headless-packaged-desktop-journey"
HEADLESS_PACKAGED_SOURCES = (
    "dev-tools/scripts/qualification/visual-composer/e2e/headless-desktop-fixture.ts",
    "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-headless.e2e.spec.ts",
    "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-ui-takeover.e2e.spec.ts",
    "dev-tools/scripts/qualification/visual-composer/headless-approved-conversation-seed.ts",
    "dev-tools/scripts/qualification/visual-composer/controlled-conversation-runtime-worker.mjs",
)
HEADLESS_MCP_SOURCES = (
    "modules/contracts/headless/headless-approved-turn.ts",
    "modules/contracts/headless/headless-data-local-file.ts",
    "modules/contracts/headless/headless-data-provider-file.ts",
    "modules/adapters/transport/headless-loopback/startDesktopHeadlessLoopback.ts",
    "modules/adapters/transport/headless-loopback/tests/desktop-headless-loopback.unit.test.ts",
    "modules/adapters/transport/headless-mcp/README.md",
    "modules/adapters/transport/headless-mcp/boundHeadlessMcpStdio.mts",
    "modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts",
    "modules/adapters/transport/headless-mcp/generateHeadlessMcpToolReference.mts",
    "modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts",
    "modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts",
    "dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts",
    "skills/control-ai-system-builder/references/mcp-tools.json",
)

TRAINING_LOCAL_MODEL_TESTS = (
    "modules/application/use-cases/model/tests/headless-model-training-model.unit.test.ts",
    "modules/application/use-cases/model/tests/headless-model-training-local-files.unit.test.ts",
    "modules/adapters/model/local/tests/context-embedding-model-files.unit.test.ts",
    "modules/adapters/model/local/tests/local-training-model-files.unit.test.ts",
)
TRAINING_LOCAL_MODEL_CODE = (
    "modules/application/ports/model/model-training-files.port.ts",
    "modules/application/ports/model/index.ts",
    "modules/application/use-cases/model/headless-model-training-local-files.use-case.ts",
    "modules/adapters/model/local/localSafeModelDirectoryInspector.ts",
    "modules/adapters/model/local/createLocalContextEmbeddingModelFilesAdapter.ts",
    "modules/adapters/model/local/createLocalTrainingModelFilesAdapter.ts",
    "modules/adapters/model/local/index.ts",
)

TRAINING_HOST_REVIEW_TEST = "modules/hosts/shared/composition/tests/headless-model-training-host-review.unit.test.ts"
TRAINING_START_OWNER = "modules/hosts/shared/composition/composeHeadlessModelTrainingStart.ts"
TRAINING_START_TEST = "modules/hosts/shared/composition/tests/headless-model-training-start.unit.test.ts"
TRAINING_READERS_OWNER = "modules/hosts/shared/composition/composeHeadlessModelTrainingReaders.ts"
TRAINING_READERS_TEST = "modules/hosts/shared/composition/tests/headless-model-training-readers.unit.test.ts"
TRAINING_SHARED_FIXTURE = "modules/hosts/shared/composition/tests/headless-model-training-fixture.ts"
TRAINING_BOUNDED_FEATURE = "dev-tools/scripts/qualification/headless-training/bounded-training-feature.ts"
TRAINING_FRESH_GUARD = "dev-tools/scripts/qualification/headless-training/fresh_training_trial.py"
TRAINING_FRESH_GUARD_TEST = "dev-tools/helpers/tests/test_control_plane_headless_training_trial.py"
TRAINING_FRESH_DIAGNOSTIC_PRODUCERS = ("modules/contracts/headless/headless-authoring-result.ts",
    "modules/contracts/headless/headless-plan-step-wire.ts")
TRAINING_FRESH_REVIEW_PRODUCER = "dev-tools/helpers/control_plane/work.py"
TRAINING_EVALUATION_TEST = "modules/hosts/shared/composition/tests/headless-model-training-evaluation.unit.test.ts"
TRAINING_EVALUATION_REQUIRED = (TRAINING_EVALUATION_TEST, TRAINING_SHARED_FIXTURE,
    "modules/hosts/shared/composition/headlessModelTrainingTasks.ts",
    "modules/application/use-cases/model/train-model.use-case.ts",
    "modules/contracts/headless/headless-model-training-task.ts",
    "modules/application/use-cases/model/tests/headless-approved-training-owner.unit.test.ts",
    "modules/contracts/headless/tests/headless-model-training-task.unit.test.ts")
TRAINING_HOST_REVIEW_CODE = (
    "modules/hosts/shared/composition/headlessTrainingPlanInputs.ts",
    "modules/hosts/shared/composition/headlessPlanReview.ts",
    "modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts",
    "modules/hosts/desktop/composition/composeDesktopHeadlessPlanApprovals.ts",
    "modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts",
    "modules/hosts/server/composition/composeManagedHeadlessPlanApprovals.ts",
    "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository.ts",
    TRAINING_START_OWNER,
    TRAINING_READERS_OWNER,
    TRAINING_SHARED_FIXTURE,
)
TRAINING_HOST_REVIEW_TESTS = (
    TRAINING_HOST_REVIEW_TEST,
    "modules/hosts/shared/composition/tests/headless-model-download-host-review.unit.test.ts",
    "modules/hosts/shared/composition/tests/headless-model-training-review.unit.test.ts",
    "modules/adapters/persistence/system-builder/tests/structured-headless-model-training-review.unit.test.ts",
    TRAINING_START_TEST,
    TRAINING_READERS_TEST,
    "modules/hosts/shared/composition/tests/headless-model-training-execution.unit.test.ts",
)
TRAINING_HOST_REVIEW_SOURCES = TRAINING_HOST_REVIEW_CODE + TRAINING_HOST_REVIEW_TESTS + (
    "modules/hosts/README.md",
    "docs/security/headless-system-builder-threat-model.md",
    "modules/hosts/desktop/composition/README.md",
    "modules/hosts/server/composition/README.md",
    "modules/adapters/persistence/system-builder/README.md",
)
TRAINING_START_CONTROLLER_TEST = "dev-tools/helpers/tests/test_control_plane_headless_training_host_approval.py"
TRAINING_READERS_SCOPE = (TRAINING_READERS_OWNER, TRAINING_READERS_TEST, TRAINING_HOST_REVIEW_TEST,
    TRAINING_START_CONTROLLER_TEST, "dev-tools/helpers/control_plane/catalog.py", "modules/hosts/README.md",
    "docs/security/headless-system-builder-threat-model.md")
TRAINING_READER_SCOPE_BINDING = ("modules/hosts/shared/composition/headlessModelTrainingExecution.ts",
    "modules/hosts/shared/composition/tests/headless-model-training-execution.unit.test.ts", TRAINING_HOST_REVIEW_TEST,
    TRAINING_START_CONTROLLER_TEST, "dev-tools/helpers/control_plane/catalog.py", "modules/hosts/README.md",
    "docs/security/headless-system-builder-threat-model.md")
TRAINING_STAGING_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_training_scoped_staging.py"
TRAINING_STAGING_SCOPE = ("modules/application/use-cases/model/train-model.use-case.ts",
    "modules/application/use-cases/model/tests/headless-approved-training-owner.unit.test.ts", TRAINING_START_OWNER, TRAINING_START_TEST,
    "dev-tools/helpers/control_plane/catalog.py", TRAINING_STAGING_CONTROLLER,
    "modules/application/README.md", "modules/hosts/README.md", "docs/security/headless-system-builder-threat-model.md")
TRAINING_START_SCOPE = (TRAINING_START_OWNER, TRAINING_START_TEST, TRAINING_START_CONTROLLER_TEST,
    "modules/hosts/shared/composition/tests/headless-model-training-execution.unit.test.ts",
    "dev-tools/helpers/control_plane/catalog.py", "docs/diagnostics/ai-development-control-plane.md",
    "modules/hosts/README.md", "docs/architecture/runtime-model.md", "docs/security/headless-system-builder-threat-model.md",
    "docs/operations/roadmap-supporting-work/links-0010.json")
TRAINING_BOUNDED_SOURCE_REPAIR = (
    "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
    "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
    "modules/adapters/runtime/python/worker/README.md",
)
TRAINING_BOUNDED_SCOPE = TRAINING_START_SCOPE + (TRAINING_SHARED_FIXTURE, TRAINING_BOUNDED_FEATURE,
    "dev-tools/scripts/qualification/headless-training/README.md", "docs/operations/headless-bounded-training-feature.json") + TRAINING_BOUNDED_SOURCE_REPAIR
TRAINING_BOUNDED_PROFILE = "dev-tools/scripts/qualification/headless-training/bounded-training-feature-profile.ts"
TRAINING_OBSERVATION = "dev-tools/scripts/qualification/headless-training/bounded-training-observation.ts"
TRAINING_OBSERVATION_TEST = "dev-tools/scripts/qualification/headless-training/bounded-training-observation.unit.test.ts"
TRAINING_FRESH_GUARD_SCOPE = (TRAINING_BOUNDED_PROFILE, TRAINING_OBSERVATION, TRAINING_OBSERVATION_TEST,TRAINING_FRESH_GUARD, TRAINING_FRESH_GUARD_TEST, TRAINING_BOUNDED_FEATURE,
    TRAINING_START_CONTROLLER_TEST, "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/scripts/qualification/headless-training/README.md", "docs/operations/headless-bounded-training-feature.json",
    "docs/architecture/runtime-model.md", "docs/security/headless-system-builder-threat-model.md",
    "docs/diagnostics/ai-development-control-plane.md", "docs/operations/roadmap-supporting-work/links-0010.json")
TRAINING_FAILURE_SOURCE_SCOPE = TRAINING_FRESH_GUARD_SCOPE + (
    "modules/application/use-cases/model/train-model.use-case.ts",
    "modules/application/use-cases/model/tests/headless-approved-training-owner.unit.test.ts", "modules/application/README.md")
TRAINING_EVALUATION_SCOPE = (TRAINING_EVALUATION_TEST, TRAINING_SHARED_FIXTURE, TRAINING_START_CONTROLLER_TEST,
    "dev-tools/helpers/control_plane/catalog.py", "docs/operations/headless-training-evaluation-feature.json",
    "docs/operations/headless-bounded-training-feature.json", "docs/operations/roadmap-supporting-work/links-0010.json",
    "modules/hosts/README.md", "docs/architecture/runtime-model.md", "docs/security/headless-system-builder-threat-model.md",
    "docs/diagnostics/ai-development-control-plane.md")

IMAGE_GENERATION_OWNER_REQUIRED = (
    "modules/application/use-cases/image-generation/generate-image.use-case.ts",
    "modules/application/use-cases/image-generation/tests/generate-image.use-case.unit.test.ts",
    "modules/application/services/image/image-generation-task-authority.service.ts",
    "modules/application/services/image/tests/image-generation-task-authority.service.unit.test.ts",
    "modules/application/services/runtime/owned-task-reconciler.service.ts",
    "modules/application/services/runtime/tests/owned-task-reconciler.service.unit.test.ts",
    "modules/contracts/image-generation/image-generation-request-validation.ts",
    "modules/contracts/image-generation/tests/image-generation-contracts.unit.test.ts",
    "modules/application/use-cases/image-generation/prepare-headless-image-request.ts",
    "modules/application/use-cases/image-generation/tests/prepare-headless-image-request.unit.test.ts",
)
IMAGE_GENERATION_ADMISSION_PORT = "modules/application/ports/image/approved-image-generation.port.ts"
IMAGE_CHECKPOINT_REQUIRED = (
    "modules/adapters/model/local/createLocalModelCheckpointResolverAdapter.ts",
    "modules/adapters/model/local/tests/createLocalModelCheckpointResolverAdapter.unit.test.ts",
    "modules/adapters/model/local/createApprovedImageCheckpointResolverAdapter.ts",
    "modules/adapters/model/local/tests/createApprovedImageCheckpointResolverAdapter.unit.test.ts",
)
IMAGE_GENERATION_OWNER_SUPPORT = IMAGE_GENERATION_OWNER_REQUIRED + (IMAGE_GENERATION_ADMISSION_PORT,) + IMAGE_CHECKPOINT_REQUIRED
TEXT_WORKFLOW_TEST = "modules/hosts/desktop/composition/tests/desktop-headless-conversation.unit.test.ts"
TEXT_WORKFLOW_FIXTURE = "modules/hosts/desktop/composition/tests/headless-text-workflow.fixture.ts"
TEXT_WORKFLOW_FEATURE = "dev-tools/scripts/qualification/headless-training/bounded-text-generation-feature.ts"
TEXT_WORKFLOW_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_headless_text_generation.py"
TEXT_WORKFLOW_REQUIRED = (TEXT_WORKFLOW_TEST, TEXT_WORKFLOW_FIXTURE, TEXT_WORKFLOW_FEATURE,
    "dev-tools/scripts/qualification/headless-training/bounded-training-feature-profile.ts")
TEXT_TOKENIZATION_REQUIRED = (
    "modules/adapters/runtime/python/worker/tasks/local_text_generation.py",
    "modules/adapters/runtime/python/worker/tests/test_local_text_generation.py")
TEXT_WORKFLOW_SCOPE = TEXT_WORKFLOW_REQUIRED + (TEXT_WORKFLOW_CONTROLLER,
    "dev-tools/helpers/control_plane/catalog.py", "docs/operations/headless-text-generation-feature.json",
    "dev-tools/scripts/qualification/headless-training/README.md", "docs/diagnostics/ai-development-control-plane.md")
TEXT_TOKENIZATION_SCOPE = TEXT_TOKENIZATION_REQUIRED + (TEXT_WORKFLOW_CONTROLLER,
    "dev-tools/helpers/control_plane/catalog.py", "docs/operations/headless-text-generation-feature.json",
    "modules/adapters/runtime/python/worker/README.md", "docs/diagnostics/ai-development-control-plane.md")
MANAGED_WORKFLOW_READ_REQUIRED = (
    "modules/hosts/server/composition/composeManagedAgentReads.ts",
    "modules/hosts/server/composition/tests/managed-workflow-reads.unit.test.ts",
    "modules/application/use-cases/system-run-workflow/headless-workflow-metadata.use-case.ts",
    "modules/application/use-cases/system-run-workflow/headless-conversation-status.use-case.ts")
MANAGED_WORKFLOW_READ_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_managed_workflow_reads.py"
MANAGED_WORKFLOW_READ_SCOPE = MANAGED_WORKFLOW_READ_REQUIRED + (MANAGED_WORKFLOW_READ_CONTROLLER,
    "dev-tools/helpers/control_plane/catalog.py", "modules/hosts/server/composition/README.md",
    "docs/operations/headless-text-generation-feature.json", "docs/diagnostics/ai-development-control-plane.md")
MANAGED_WORKFLOW_TRANSPORT_TESTS = (
    "modules/contracts/headless/tests/headless-workflow-read-result.unit.test.ts",
    "modules/adapters/transport/api-express/headless/tests/managed-workflow-read-routes.integration.test.ts",
    "modules/hosts/server/composition/tests/managed-workflow-host-wiring.unit.test.ts")
MANAGED_WORKFLOW_TRANSPORT_REQUIRED = MANAGED_WORKFLOW_TRANSPORT_TESTS + (
    "modules/contracts/headless/headless-workflow-read-result.ts", "modules/contracts/headless/index.ts",
    "modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts",
    "modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts",
    "modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts",
    "modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts",
    "modules/hosts/server/composition/composeServerHost.ts", "apps/server/src/createServer.ts")
MANAGED_WORKFLOW_TRANSPORT_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_managed_workflow_transport.py"
MANAGED_WORKFLOW_TRANSPORT_SCOPE = MANAGED_WORKFLOW_TRANSPORT_REQUIRED + (
    "modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts",
    MANAGED_WORKFLOW_TRANSPORT_CONTROLLER, "dev-tools/helpers/control_plane/catalog.py",
    "modules/adapters/transport/headless-mcp/README.md", "modules/hosts/server/composition/README.md",
    "modules/adapters/transport/api-express/README.md", "docs/security/headless-system-builder-threat-model.md",
    "docs/operations/headless-text-generation-feature.json", "docs/diagnostics/ai-development-control-plane.md")
SAVED_CUSTOMIZATION_TRANSPORT_CODE = (
    'modules/contracts/asset-authoring/asset-derived-customization-view.ts',
    'modules/contracts/asset-authoring/asset-derived-customization-operations.ts',
    'modules/contracts/ipc/desktop-asset-authoring-contract.ts',
    'modules/contracts/api/asset-authoring-api-contract.ts',
    'modules/hosts/shared/composition/composeAssetSavedCustomizationView.ts',
    'modules/hosts/shared/composition/composeAssetDerivedCustomization.ts',
    'modules/hosts/desktop/composition/composeDesktopHost.ts',
    'modules/hosts/server/composition/composeServerHost.ts',
    'modules/adapters/transport/ipc-electron/asset-authoring/registerAssetAuthoringIpc.ts',
    'modules/adapters/transport/api-express/asset-authoring/registerAssetAuthoringApiRoutes.ts',
    'modules/adapters/transport/api-express/security/apiRouteSecurityPolicy.ts',
    'apps/desktop/src/preload/exposedApi.ts',
    'apps/desktop/src/renderer/features/asset-authoring/api/desktopAssetAuthoringClient.ts',
    'apps/thin-client/src/features/asset-authoring/api/thinClientAssetAuthoringClient.ts',
)
SAVED_CUSTOMIZATION_TRANSPORT_NODE_TESTS = (
    'modules/hosts/shared/composition/tests/saved-customization-view-owner.unit.test.ts',
    'modules/adapters/transport/ipc-electron/asset-authoring/tests/saved-customization-view-transport.unit.test.ts',
    'modules/adapters/transport/api-express/tests/saved-customization-view-transport.unit.test.ts',
    'modules/adapters/transport/ipc-electron/asset-authoring/tests/register-asset-authoring-ipc.unit.test.ts',
    'modules/adapters/transport/api-express/tests/register-asset-authoring-api-routes.unit.test.ts',
    'modules/contracts/tests/asset-authoring-transport-parity.unit.test.ts',
    'modules/contracts/ipc/tests/desktop-asset-authoring-contract.unit.test.ts',
    'modules/contracts/api/tests/asset-authoring-api-contract.unit.test.ts',
    'modules/adapters/transport/ipc-electron/tests/guarded-ipc-main-handle-port.unit.test.ts',
)
SAVED_CUSTOMIZATION_TRANSPORT_UI_TESTS = (
    'apps/desktop/src/renderer/features/asset-authoring/tests/desktop-asset-authoring-client.unit.test.ts',
    'apps/thin-client/src/features/asset-authoring/tests/thin-client-asset-authoring-client.unit.test.ts',
)
SAVED_CUSTOMIZATION_TRANSPORT_REQUIRED = (
    'modules/contracts/asset-authoring/asset-derived-customization-view.ts',
    'modules/contracts/asset-authoring/asset-derived-customization-operations.ts',
    'modules/contracts/ipc/desktop-asset-authoring-contract.ts',
    'modules/contracts/api/asset-authoring-api-contract.ts',
    'modules/hosts/shared/composition/composeAssetSavedCustomizationView.ts',
    'modules/hosts/shared/composition/composeAssetDerivedCustomization.ts',
    'modules/hosts/desktop/composition/composeDesktopHost.ts',
    'modules/hosts/server/composition/composeServerHost.ts',
    'modules/adapters/transport/ipc-electron/asset-authoring/registerAssetAuthoringIpc.ts',
    'modules/adapters/transport/api-express/asset-authoring/registerAssetAuthoringApiRoutes.ts',
    'modules/adapters/transport/api-express/security/apiRouteSecurityPolicy.ts',
    'apps/desktop/src/preload/exposedApi.ts',
    'apps/desktop/src/renderer/features/asset-authoring/api/desktopAssetAuthoringClient.ts',
    'apps/thin-client/src/features/asset-authoring/api/thinClientAssetAuthoringClient.ts',
    'modules/hosts/shared/composition/tests/saved-customization-view-owner.unit.test.ts',
    'modules/adapters/transport/ipc-electron/asset-authoring/tests/saved-customization-view-transport.unit.test.ts',
    'modules/adapters/transport/api-express/tests/saved-customization-view-transport.unit.test.ts',
    'modules/adapters/transport/ipc-electron/asset-authoring/tests/register-asset-authoring-ipc.unit.test.ts',
    'modules/adapters/transport/api-express/tests/register-asset-authoring-api-routes.unit.test.ts',
    'modules/contracts/tests/asset-authoring-transport-parity.unit.test.ts',
    'modules/contracts/ipc/tests/desktop-asset-authoring-contract.unit.test.ts',
    'modules/contracts/api/tests/asset-authoring-api-contract.unit.test.ts',
    'apps/desktop/src/renderer/features/asset-authoring/tests/desktop-asset-authoring-client.unit.test.ts',
    'apps/thin-client/src/features/asset-authoring/tests/thin-client-asset-authoring-client.unit.test.ts',
    'modules/application/use-cases/asset-authoring/tests/asset-derived-customization-fixture.ts',
    'dev-tools/helpers/run_vitest_checks.mjs',
    'dev-tools/helpers/tests/test_control_plane_saved_customization_transport.py',
    'dev-tools/helpers/tests/test_control_plane_focused.py',
    'modules/adapters/transport/ipc-electron/tests/guarded-ipc-main-handle-port.unit.test.ts',
)
SAVED_CUSTOMIZATION_TRANSPORT_SCOPE = (
    'modules/contracts/asset-authoring/asset-derived-customization-view.ts',
    'modules/contracts/asset-authoring/asset-derived-customization-operations.ts',
    'modules/contracts/ipc/desktop-asset-authoring-contract.ts',
    'modules/contracts/api/asset-authoring-api-contract.ts',
    'modules/hosts/shared/composition/composeAssetSavedCustomizationView.ts',
    'modules/hosts/shared/composition/composeAssetDerivedCustomization.ts',
    'modules/hosts/desktop/composition/composeDesktopHost.ts',
    'modules/hosts/server/composition/composeServerHost.ts',
    'modules/adapters/transport/ipc-electron/asset-authoring/registerAssetAuthoringIpc.ts',
    'modules/adapters/transport/api-express/asset-authoring/registerAssetAuthoringApiRoutes.ts',
    'modules/adapters/transport/api-express/security/apiRouteSecurityPolicy.ts',
    'apps/desktop/src/preload/exposedApi.ts',
    'apps/desktop/src/renderer/features/asset-authoring/api/desktopAssetAuthoringClient.ts',
    'apps/thin-client/src/features/asset-authoring/api/thinClientAssetAuthoringClient.ts',
    'modules/contracts/tests/asset-authoring-transport-parity.unit.test.ts',
    'apps/desktop/src/renderer/features/asset-authoring/tests/desktop-asset-authoring-client.unit.test.ts',
    'apps/thin-client/src/features/asset-authoring/tests/thin-client-asset-authoring-client.unit.test.ts',
    'modules/adapters/transport/ipc-electron/asset-authoring/tests/saved-customization-view-transport.unit.test.ts',
    'modules/adapters/transport/api-express/tests/saved-customization-view-transport.unit.test.ts',
    'modules/hosts/shared/composition/tests/saved-customization-view-owner.unit.test.ts',
    'modules/hosts/shared/README.md',
    'docs/architecture/asset-authoring-customization-and-overrides.md',
    'docs/security/headless-system-builder-threat-model.md',
    'dev-tools/helpers/control_plane/catalog.py',
    'dev-tools/helpers/tests/test_control_plane_saved_customization_transport.py',
    'docs/diagnostics/ai-development-control-plane.md',
    'modules/adapters/transport/api-express/tests/register-asset-authoring-api-routes.unit.test.ts',
)

SAVED_STUDIO_VIEW_CODE = (
    "modules/application/use-cases/asset-studio/asset-studio-asset-draft-workflow.use-case.ts",
    "modules/application/use-cases/asset-studio/read-saved-studio-draft.use-case.ts",
    "modules/application/use-cases/asset-studio/read-studio-resources.ts", "modules/application/use-cases/asset-studio/index.ts",
    "modules/hosts/shared/composition/composeAssetSavedStudioView.ts", "modules/hosts/desktop/composition/composeDesktopHost.ts",
)
SAVED_STUDIO_VIEW_TESTS = (
    "modules/application/use-cases/asset-studio/tests/read-saved-studio-draft.unit.test.ts",
    "modules/hosts/shared/composition/tests/saved-studio-view-owner.unit.test.ts",
    "modules/application/use-cases/asset-studio/tests/asset-studio-asset-draft-workflow.unit.test.ts",
    "modules/application/use-cases/asset-studio/tests/studio-workspace-authorization-and-capture.unit.test.ts",
    "modules/adapters/storage/asset-implementation/tests/asset-implementation-artifact-adapter.unit.test.ts",
    "modules/ui/shared/asset-studio/tests/UnifiedAssetStudio.unit.test.tsx",
)
SAVED_STUDIO_VIEW_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_saved_studio_view.py"
SAVED_STUDIO_VIEW_SCOPE = SAVED_STUDIO_VIEW_CODE + SAVED_STUDIO_VIEW_TESTS[:2] + (
    "modules/application/use-cases/asset-studio/README.md", "modules/hosts/shared/README.md",
    "docs/architecture/asset-authoring-customization-and-overrides.md", "docs/security/headless-system-builder-threat-model.md",
    "docs/context/packs/asset-authoring.pack.md", "docs/diagnostics/ai-development-control-plane.md",
    "dev-tools/helpers/control_plane/catalog.py", SAVED_STUDIO_VIEW_CONTROLLER,
    "dev-tools/helpers/tests/test_control_plane_saved_customization_transport.py",
)
SAVED_STUDIO_VIEW_REQUIRED = SAVED_STUDIO_VIEW_CODE + SAVED_STUDIO_VIEW_TESTS + (
    SAVED_STUDIO_VIEW_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_focused.py",
    "dev-tools/helpers/tests/test_control_plane_saved_customization_transport.py",
)

# This exact host slice changes only the saved Studio point-read callback.
# Any other host byte change keeps the original broader impact plan.
SAVED_STUDIO_HOST_READ_BLOCK = '            read: async (query) => {\n              query = captureStudioDraftRead(query);\n              await requireWorkspaceAssetAccess(assetWorkspaceAccess, query.workspaceId, "asset-studio.asset-draft.read", "asset:read");\n              if (!organizationDocuments || !platformDocuments) throw new Error("Asset Studio storage is unavailable.");\n              const {composeAssetSavedStudioView} = await import("../../shared/composition/composeAssetSavedStudioView");\n              const {createAssetImplementationArtifactAdapter} = await import("../../../adapters/storage/asset-implementation");\n              return composeAssetSavedStudioView({documents: platformDocuments, organizationId: organizationDocuments.organizationId!,\n                workspaceAccess: assetWorkspaceAccess, artifacts: createAssetImplementationArtifactAdapter((await getArtifactFeatures()).storage)}).execute(query);\n            },\n'
SAVED_STUDIO_HOST_OUTSIDE_SHA256 = '641b729e4eaafa0a7997cd2a1c89b28f3fc4148b2eeb0b94e3e973a389dcb729'


def _saved_studio_host_read_only(root: Path):
    try:
        with confined_path(root, SAVED_STUDIO_VIEW_CODE[-1]).open("rb") as stream:
            raw = stream.read(2 * 1024 * 1024 + 1)
        if len(raw) > 2 * 1024 * 1024:
            return False
        source = raw.decode("utf-8").replace("\r\n", "\n")
        if source.count(SAVED_STUDIO_HOST_READ_BLOCK) != 1:
            return False
        outside = source.replace(SAVED_STUDIO_HOST_READ_BLOCK, "<saved-studio-point-read>\n", 1)
        return hashlib.sha256(outside.encode("utf-8")).hexdigest() == SAVED_STUDIO_HOST_OUTSIDE_SHA256
    except (OSError, UnicodeError, ControlError):
        return False


NATIVE_ASSET_EDITOR_CODE = (
    "modules/ui/shared/asset-studio/UnifiedAssetStudio.tsx",
    "modules/ui/shared/asset-authoring/AssetDerivedCustomizationEditor.tsx",
    "modules/ui/shared/asset-authoring/assetDerivedCustomizationEditorModel.ts",
    "modules/ui/shared/takeover/assetWindowStaging.ts",
    "modules/ui/shared/takeover/NativeAssetWindow.tsx",
    "modules/ui/shared/takeover/AssetWindowSurface.tsx",
)
NATIVE_ASSET_EDITOR_NODE_TESTS = (
    "modules/ui/shared/asset-studio/tests/UnifiedAssetStudio.unit.test.tsx",
    "modules/ui/shared/asset-authoring/tests/AssetDerivedCustomizationEditor.unit.test.tsx",
    "modules/ui/shared/takeover/tests/asset-window-staging.unit.test.ts",
    "modules/ui/shared/takeover/tests/native-asset-window.unit.test.tsx",
    "modules/ui/shared/takeover/tests/asset-window-surface.unit.test.tsx",
    "modules/ui/shared/takeover/tests/presentation-queue.unit.test.ts",
    "apps/desktop/src/preload/tests/asset-window-bridge.unit.test.ts",
    "apps/desktop/src/preload/tests/exposedApi.unit.test.ts",
)
# Retain the entire existing preload suite at runtime. It was not previously
# strict-typed; new bridge tests already strict-check the same production API.
NATIVE_ASSET_EDITOR_TYPED_TESTS = tuple(name for name in NATIVE_ASSET_EDITOR_NODE_TESTS
    if name != "apps/desktop/src/preload/tests/exposedApi.unit.test.ts")
NATIVE_ASSET_EDITOR_UI_TESTS = (
    "modules/ui/shared/asset-authoring/tests/AssetDerivedCustomizationEditor.interaction.ui.test.tsx",
)
NATIVE_ASSET_EDITOR_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_native_asset_editor_presentation.py"
NATIVE_ASSET_EDITOR_SCOPE = NATIVE_ASSET_EDITOR_CODE + NATIVE_ASSET_EDITOR_NODE_TESTS + NATIVE_ASSET_EDITOR_UI_TESTS + (
    NATIVE_ASSET_EDITOR_CONTROLLER, "dev-tools/helpers/control_plane/catalog.py",
    "modules/ui/shared/asset-studio/README.md", "docs/architecture/asset-authoring-customization-and-overrides.md",
    "docs/security/headless-system-builder-threat-model.md", "docs/diagnostics/ai-development-control-plane.md",
    "docs/operations/roadmap-supporting-work.json", "docs/operations/roadmap-supporting-work/links-0013.json",
    "modules/ui/shared/README.md",
    "modules/application/use-cases/asset/tests/asset-window-contents-fixture.ts",
    "modules/application/use-cases/asset/tests/read-asset-window-contents.unit.test.ts",
    "modules/ui/shared/takeover/presentationQueue.ts",
    "apps/desktop/src/preload/exposedApi.ts",
    "apps/desktop/src/preload/tests/asset-window-bridge.unit.test.ts",
    "apps/desktop/src/renderer/lib/desktopApi.ts",
    "apps/desktop/src/renderer/features/workspace/hooks/useActiveWorkspaceTakeover.ts",
    "apps/desktop/src/renderer/tests/desktop-window-takeover.ui.test.tsx",
    "apps/desktop/src/renderer/App.tsx",
    "modules/hosts/desktop/composition/composeDesktopUiControl.ts",
    "modules/hosts/desktop/composition/tests/desktop-ui-control.unit.test.ts",
    "apps/desktop/src/renderer/README.md",
    "modules/hosts/desktop/composition/README.md",
)
NATIVE_ASSET_EDITOR_REQUIRED = NATIVE_ASSET_EDITOR_CODE + NATIVE_ASSET_EDITOR_NODE_TESTS + NATIVE_ASSET_EDITOR_UI_TESTS + (
    NATIVE_ASSET_EDITOR_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_focused.py",
    "dev-tools/helpers/tests/test_control_plane_support_registry.py", "dev-tools/helpers/tests/test_control_plane_supporting_work.py",
    "dev-tools/helpers/run_vitest_checks.mjs", "node_modules/typescript/bin/tsc",
    "modules/application/use-cases/asset-authoring/tests/asset-derived-customization-fixture.ts",
    "modules/application/use-cases/asset/tests/asset-window-contents-fixture.ts",
    "modules/application/use-cases/asset/tests/read-asset-window-contents.unit.test.ts",
    "modules/application/ports/asset/asset-window-contents-read.port.ts",
    "modules/ui/shared/asset-library/assetLibraryDetailPanels.tsx",
    "modules/ui/shared/asset-library/assetLibraryMappers.ts",
    "modules/ui/shared/takeover/presentationQueue.ts",
    "apps/desktop/src/preload/exposedApi.ts",
    "apps/desktop/src/renderer/lib/desktopApi.ts",
    "apps/desktop/src/renderer/features/workspace/hooks/useActiveWorkspaceTakeover.ts",
    "apps/desktop/src/renderer/tests/desktop-window-takeover.ui.test.tsx",
    "apps/desktop/src/renderer/App.tsx",
    "modules/hosts/desktop/composition/composeDesktopUiControl.ts",
    "modules/hosts/desktop/composition/tests/desktop-ui-control.unit.test.ts",
    "apps/desktop/src/renderer/types/assets.d.ts",
    "apps/desktop/src/main/forge-env.d.ts",
)

# These three broad entry points change only the private bridge or mounted
# surface. Reversing those exact additions must restore their reviewed baseline.
# Unknown edits retain the full impact plan; whole original feature tests remain.
NATIVE_ASSET_DESKTOP_BRIDGE_GUARDS = {
    "apps/desktop/src/preload/exposedApi.ts": (
        "af06ad1074f7116b496660dfe896defe7774fc7df938cda3bac166abc8ef7c34",
        (("  readUiPresentationPull, readUiPresentationPullResult, readUiPresentationAcknowledgment, readUiPresentationPublication, readUiAssetWindowContentsRequest,\n",
          "  readUiPresentationPull, readUiPresentationPullResult, readUiPresentationAcknowledgment, readUiPresentationPublication,\n"),
         ("  readWindowAssetContents: (input: unknown) => Promise<unknown>;\n", ""),
         ("    },\n    async readWindowAssetContents(value) {\n      const input = readUiAssetWindowContentsRequest(value);\n      if (!input) return undefined;\n      try {return await dependencies.ipcRenderer.invoke(DESKTOP_UI_CONTROL_CHANNELS.assetContents, input);}\n      catch {return undefined;}\n", ""))),
    "apps/desktop/src/renderer/lib/desktopApi.ts": (
        "86b9a443827a958aeea24252ec4b7cbb32e4519ca6d924f81a647cc0e8148672",
        (("  readWindowAssetContents?: (input: unknown) => Promise<unknown>;\n", ""),)),
    "apps/desktop/src/renderer/App.tsx": (
        "a28d0561820b4b0c13c3433bd2a19e1b4f88e50d96b30b58d9b4453cb236acfa",
        (("import {AssetWindowSurface} from \"../../../../modules/ui/shared/takeover/AssetWindowSurface\";\n", ""),
         ("          <AssetWindowSurface staging={takeover.assetStaging}>\n            <Suspense fallback={lazyPageFallback}>{content}</Suspense>\n          </AssetWindowSurface>\n",
          "          <Suspense fallback={lazyPageFallback}>{content}</Suspense>\n"))),
}
NATIVE_ASSET_DESKTOP_BRIDGE_SOURCES = tuple(NATIVE_ASSET_DESKTOP_BRIDGE_GUARDS)


def _native_asset_desktop_bridge_only(root: Path, paths: list[str]) -> bool:
    return _asset_bridge_only(root, paths, NATIVE_ASSET_DESKTOP_BRIDGE_GUARDS)


def _asset_bridge_only(root: Path, paths: list[str], guards: dict) -> bool:
    try:
        for name in set(paths).intersection(guards):
            target = root
            for part in name.split("/"):
                target = target / part
                entry = target.lstat()
                if stat.S_ISLNK(entry.st_mode) or getattr(entry, "st_file_attributes", 0) & 0x400:
                    return False
            target = confined_path(root, name)
            info = target.lstat()
            if not stat.S_ISREG(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400:
                return False
            with target.open("rb") as stream:
                raw = stream.read(2 * 1024 * 1024 + 1)
            if len(raw) > 2 * 1024 * 1024:
                return False
            source = raw.decode("utf-8").replace("\r\n", "\n")
            expected, replacements = guards[name]
            for new, old in replacements:
                if source.count(new) != 1:
                    return False
                source = source.replace(new, old, 1)
            if hashlib.sha256(source.encode("utf-8")).hexdigest() != expected:
                return False
        return True
    except (OSError, UnicodeError, ControlError):
        return False


# Closed Managed private-delivery cohort; unknown entry-point edits keep broad checks.
MANAGED_NATIVE_ASSET_SCOPE = ('modules/contracts/headless/managed-browser-presentation.ts',
 'modules/contracts/headless/index.ts',
 'modules/contracts/headless/tests/managed-browser-asset-contents.unit.test.ts',
 'modules/hosts/server/composition/createManagedBrowserPresentation.ts',
 'modules/hosts/server/composition/tests/managed-browser-presentation.unit.test.ts',
 'modules/hosts/server/composition/composeManagedBrowserConsent.ts',
 'modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts',
 'modules/adapters/transport/api-express/headless/registerManagedBrowserConsentRoute.ts',
 'modules/adapters/transport/api-express/headless/tests/managed-browser-consent-route.integration.test.ts',
 'apps/thin-client/src/features/workspace/api/managedBrowserConsentClient.ts',
 'apps/thin-client/src/features/workspace/tests/managed-browser-consent-client.unit.test.ts',
 'apps/thin-client/src/features/workspace/hooks/useManagedBrowserTakeover.ts',
 'apps/thin-client/src/features/workspace/hooks/tests/managed-browser-takeover.ui.test.tsx',
 'apps/thin-client/src/App.tsx',
 'dev-tools/helpers/control_plane/catalog.py',
 'dev-tools/helpers/tests/test_control_plane_managed_native_asset.py',
 'modules/contracts/README.md',
 'modules/hosts/server/composition/README.md',
 'modules/adapters/transport/api-express/README.md',
 'apps/thin-client/README.md',
 'modules/ui/shared/README.md',
 'docs/security/headless-system-builder-threat-model.md',
 'docs/diagnostics/ai-development-control-plane.md',
 'modules/adapters/transport/api-express/security/apiRouteSecurityPolicy.ts')
MANAGED_NATIVE_ASSET_NODE_TESTS = ('modules/contracts/headless/tests/managed-browser-asset-contents.unit.test.ts',)
MANAGED_NATIVE_ASSET_UI_TESTS = ('apps/thin-client/src/features/workspace/hooks/tests/managed-browser-takeover.ui.test.tsx',
 'apps/thin-client/src/features/workspace/tests/managed-browser-consent-client.unit.test.ts',
 'apps/thin-client/src/features/workspace/tests/workspace-gate.unit.test.tsx',
 'apps/thin-client/src/tests/app-shell-visible-page.ui.test.tsx',
 'apps/desktop/src/renderer/tests/desktop-window-takeover.ui.test.tsx',
 'apps/thin-client/src/features/workspace/api/tests/managed-browser-plan-approval.unit.test.ts',
 'apps/desktop/src/renderer/features/settings/tests/recent-headless-chat-tasks.ui.test.tsx')
MANAGED_NATIVE_ASSET_TYPED = ('modules/contracts/headless/managed-browser-presentation.ts',
 'modules/contracts/headless/index.ts',
 'modules/contracts/headless/tests/managed-browser-asset-contents.unit.test.ts',
 'modules/hosts/server/composition/createManagedBrowserPresentation.ts',
 'modules/hosts/server/composition/tests/managed-browser-presentation.unit.test.ts',
 'modules/hosts/server/composition/composeManagedBrowserConsent.ts',
 'modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts',
 'modules/adapters/transport/api-express/headless/registerManagedBrowserConsentRoute.ts',
 'modules/adapters/transport/api-express/headless/tests/managed-browser-consent-route.integration.test.ts',
 'apps/thin-client/src/features/workspace/api/managedBrowserConsentClient.ts',
 'apps/thin-client/src/features/workspace/tests/managed-browser-consent-client.unit.test.ts',
 'apps/thin-client/src/features/workspace/hooks/useManagedBrowserTakeover.ts',
 'apps/thin-client/src/features/workspace/hooks/tests/managed-browser-takeover.ui.test.tsx',
 'apps/thin-client/src/App.tsx',
 'modules/adapters/transport/api-express/security/apiRouteSecurityPolicy.ts')
MANAGED_NATIVE_ASSET_BRIDGE_GUARDS = {'apps/thin-client/src/App.tsx': ('8d9e33bbecc3eccf3d6624893e407bcedbf639f9c9c2448818704228a7064f35',
                                  (('import { AssetWindowSurface } from '
                                    '"../../../modules/ui/shared/takeover/AssetWindowSurface";\n',
                                    ''),
                                   ('          <AssetWindowSurface '
                                    'staging={takeover.assetStaging}>{content}</AssetWindowSurface>\n',
                                    '          {content}\n'))),
 'modules/contracts/headless/index.ts': ('549735ccce41d2984a656ad89e181cf801dc826d95f9be1061f2601788da5a6c',
                                         (('  MANAGED_BROWSER_ASSET_CONTENTS_PATH,\n'
                                           '  MANAGED_BROWSER_ASSET_CONTENTS_MAX_RESULT_BYTES,\n',
                                           ''),)),
 'modules/adapters/transport/api-express/security/apiRouteSecurityPolicy.ts': ('12e404ef80a4be016b81934ba3c2af1cd1f581c3c51fa2a150a5cf2f6590d168',
                                                                               (('  '
                                                                                 'MANAGED_BROWSER_PUBLISH_CONTEXT_PATH, '
                                                                                 'MANAGED_BROWSER_ASSET_CONTENTS_PATH '
                                                                                 '} from '
                                                                                 '"../../../../contracts/headless";\n',
                                                                                 '  '
                                                                                 'MANAGED_BROWSER_PUBLISH_CONTEXT_PATH '
                                                                                 '} from '
                                                                                 '"../../../../contracts/headless";\n'),
                                                                                ('  [`POST '
                                                                                 '${MANAGED_BROWSER_ASSET_CONTENTS_PATH}`, '
                                                                                 '{ public: false, scopes: '
                                                                                 '["workspace:read", '
                                                                                 '"asset:read"] }],\n',
                                                                                 '')))}
MANAGED_NATIVE_ASSET_REQUIRED = MANAGED_NATIVE_ASSET_SCOPE + MANAGED_NATIVE_ASSET_UI_TESTS + NATIVE_ASSET_EDITOR_REQUIRED + (
    "modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts",
    "modules/hosts/server/composition/tests/managed-browser-presentation.unit.test.ts",
    "modules/adapters/transport/api-express/security/security-enforcement.unit.test.ts",
    "node_modules/vite/bin/vite.js", "apps/thin-client/vite.config.ts", "apps/server/tsconfig.json")

def _managed_native_asset_bridge_only(root: Path, paths: list[str]) -> bool:
    return _asset_bridge_only(root, paths, MANAGED_NATIVE_ASSET_BRIDGE_GUARDS)


# Manual editor handoff retains complete editor, portal and both-host consumers.
MANUAL_ASSET_HANDOFF_SCOPE = ('modules/ui/shared/takeover/windowDraftHandoffRegistry.ts',
 'modules/ui/shared/takeover/tests/window-draft-handoff-registry.unit.test.ts',
 'modules/ui/shared/takeover/ManualWindowSurfaceContext.tsx',
 'modules/ui/shared/takeover/AssetWindowSurface.tsx',
 'modules/ui/shared/takeover/tests/asset-window-surface.unit.test.tsx',
 'modules/ui/shared/components/ModalDialog.tsx',
 'modules/ui/shared/components/tests/ModalDialog.unit.test.tsx',
 'modules/ui/shared/asset-studio/UnifiedAssetStudio.tsx',
 'modules/ui/shared/asset-studio/tests/UnifiedAssetStudio.unit.test.tsx',
 'modules/ui/shared/asset-authoring/AssetDerivedCustomizationEditor.tsx',
 'modules/ui/shared/asset-authoring/tests/AssetDerivedCustomizationEditor.interaction.ui.test.tsx',
 'apps/desktop/src/renderer/features/workspace/hooks/useActiveWorkspaceTakeover.ts',
 'apps/desktop/src/renderer/tests/desktop-window-takeover.ui.test.tsx',
 'apps/thin-client/src/features/workspace/hooks/useManagedBrowserTakeover.ts',
 'apps/thin-client/src/features/workspace/hooks/tests/managed-browser-takeover.ui.test.tsx',
 'dev-tools/helpers/control_plane/catalog.py',
 'dev-tools/helpers/tests/test_control_plane_manual_asset_handoff.py',
 'modules/ui/shared/README.md',
 'apps/desktop/src/renderer/README.md',
 'apps/thin-client/README.md',
 'docs/security/headless-system-builder-threat-model.md',
 'docs/diagnostics/ai-development-control-plane.md')
MANUAL_ASSET_HANDOFF_NODE_TESTS = ('modules/ui/shared/takeover/tests/window-draft-handoff-registry.unit.test.ts',
 'modules/ui/shared/components/tests/ModalDialog.unit.test.tsx',
 'modules/ui/shared/takeover/tests/window-takeover-controller.unit.test.ts')
MANUAL_ASSET_HANDOFF_TYPED = ('modules/ui/shared/takeover/windowDraftHandoffRegistry.ts',
 'modules/ui/shared/takeover/tests/window-draft-handoff-registry.unit.test.ts',
 'modules/ui/shared/takeover/ManualWindowSurfaceContext.tsx',
 'modules/ui/shared/takeover/AssetWindowSurface.tsx',
 'modules/ui/shared/takeover/tests/asset-window-surface.unit.test.tsx',
 'modules/ui/shared/components/ModalDialog.tsx',
 'modules/ui/shared/components/tests/ModalDialog.unit.test.tsx',
 'modules/ui/shared/asset-studio/UnifiedAssetStudio.tsx',
 'modules/ui/shared/asset-studio/tests/UnifiedAssetStudio.unit.test.tsx',
 'modules/ui/shared/asset-authoring/AssetDerivedCustomizationEditor.tsx',
 'modules/ui/shared/asset-authoring/tests/AssetDerivedCustomizationEditor.interaction.ui.test.tsx',
 'apps/desktop/src/renderer/features/workspace/hooks/useActiveWorkspaceTakeover.ts',
 'apps/desktop/src/renderer/tests/desktop-window-takeover.ui.test.tsx',
 'apps/thin-client/src/features/workspace/hooks/useManagedBrowserTakeover.ts',
 'apps/thin-client/src/features/workspace/hooks/tests/managed-browser-takeover.ui.test.tsx')
MANUAL_ASSET_HANDOFF_REQUIRED = MANUAL_ASSET_HANDOFF_SCOPE + MANUAL_ASSET_HANDOFF_NODE_TESTS + NATIVE_ASSET_EDITOR_REQUIRED + (
    "apps/thin-client/src/features/workspace/tests/managed-browser-consent-client.unit.test.ts",
    "dev-tools/helpers/tests/test_control_plane_managed_native_asset.py", "node_modules/vite/bin/vite.js",
    "apps/thin-client/vite.config.ts")


# Saved Asset activation: original Roots, finite SDK and current consent only.
ASSET_NATIVE_ACTIVATION_SCOPE = ('modules/contracts/headless/ui-control-authority.ts',
 'modules/contracts/headless/tests/ui-control-authority-contract.unit.test.ts',
 'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
 'modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts',
 'modules/hosts/desktop/composition/composeDesktopHost.ts',
 'modules/hosts/server/composition/composeServerHost.ts',
 'modules/hosts/shared/composition/tests/native-asset-host-roots.unit.test.ts',
 'modules/ui/shared/takeover/WindowTakeoverControls.tsx',
 'modules/ui/shared/takeover/tests/window-takeover-controls.interaction.test.tsx',
 'dev-tools/helpers/control_plane/catalog.py',
 'dev-tools/helpers/tests/test_control_plane_asset_native_activation.py',
 'modules/contracts/README.md',
 'modules/hosts/desktop/composition/README.md',
 'modules/hosts/server/composition/README.md',
 'modules/adapters/transport/headless-mcp/README.md',
 'apps/thin-client/README.md',
 'apps/desktop/src/renderer/README.md',
 'modules/ui/shared/README.md',
 'docs/adr/ADR-0047-headless-system-builder-delegation.md',
 'docs/security/headless-system-builder-threat-model.md',
 'docs/diagnostics/ai-development-control-plane.md',
 'skills/control-ai-system-builder/references/mcp-tools.json')
ASSET_NATIVE_ACTIVATION_NODE_TESTS = ('modules/hosts/shared/composition/tests/native-asset-host-roots.unit.test.ts',
 'modules/contracts/headless/tests/ui-control-authority-contract.unit.test.ts')
ASSET_NATIVE_ACTIVATION_SDK_TESTS = ('modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts',)
ASSET_NATIVE_ACTIVATION_TYPED = ('modules/contracts/headless/ui-control-authority.ts',
 'modules/contracts/headless/tests/ui-control-authority-contract.unit.test.ts',
 'modules/hosts/desktop/composition/composeDesktopHost.ts',
 'modules/hosts/server/composition/composeServerHost.ts',
 'modules/hosts/shared/composition/tests/native-asset-host-roots.unit.test.ts',
 'modules/ui/shared/takeover/WindowTakeoverControls.tsx')
ASSET_NATIVE_ACTIVATION_BRIDGE_GUARDS = {'modules/hosts/desktop/composition/composeDesktopHost.ts': ('4e86ca545c93b937c7bb28a6cb17aeaae64aa3b2bbe85f729121a991c36c63ba',
                                                             (('              nativeAssetPresentation: '
                                                               'true,\n',
                                                               ''),)),
 'modules/hosts/server/composition/composeServerHost.ts': ('0a610f82f40e53fe9a92ad73c0c875d56fa068de1ec4bacb431a8a6041285613',
                                                           (('import {isUiContextPresentationIntent, '
                                                             'isUiDataPresentationIntent, '
                                                             'isUiModelPresentationIntent, '
                                                             'readHeadlessAssetWindowTarget} from '
                                                             '"../../../contracts/headless";\n',
                                                             'import {isUiContextPresentationIntent, '
                                                             'isUiDataPresentationIntent, '
                                                             'isUiModelPresentationIntent} from '
                                                             '"../../../contracts/headless";\n'),
                                                            ('          const assetWindowContents: '
                                                             'NonNullable<Parameters<typeof '
                                                             'composeManagedBrowserConsent>[0]["assetWindowContents"]> '
                                                             '= {\n'
                                                             '            async execute(selection, '
                                                             'authority) {\n'
                                                             '              const context = '
                                                             'authority.context, target = authority.target, '
                                                             'isCurrent = authority.isCurrent, stillAllowed '
                                                             '= authority.stillAllowed;\n'
                                                             '              const {organizationId, '
                                                             'principalId} = context, workspaceId = '
                                                             'target.workspaceId;\n'
                                                             '              if (!organizationId || '
                                                             '!principalId || organizationId !== '
                                                             'organizationDocuments?.organizationId || '
                                                             'context.workspaceId !== workspaceId) return;\n'
                                                             '              const principal = '
                                                             'Object.freeze({organizationId, principalId});\n'
                                                             '              const current = () => {\n'
                                                             '                const active = '
                                                             'contexts.getCurrentOrganizationContext();\n'
                                                             '                return authority.context === '
                                                             'context && authority.target === target && '
                                                             'authority.isCurrent === isCurrent && '
                                                             'authority.stillAllowed === stillAllowed &&\n'
                                                             '                  context.organizationId === '
                                                             'organizationId && context.principalId === '
                                                             'principalId && context.workspaceId === '
                                                             'workspaceId &&\n'
                                                             '                  active?.organizationId === '
                                                             'organizationId && active.principalId === '
                                                             'principalId && isCurrent.call(authority) === '
                                                             'true;\n'
                                                             '              };\n'
                                                             '              // Reuse the original caller '
                                                             'policy; the saved owner also retains\n'
                                                             '              // its own Workspace/Asset read '
                                                             'checks around original data reads.\n'
                                                             '              const allowed = async () => '
                                                             'current() && await '
                                                             'stillAllowed.call(authority) === true && '
                                                             'current();\n'
                                                             '              if (!await allowed()) return;\n'
                                                             '              const '
                                                             '{composeAssetWindowContents} = await '
                                                             'import("../../shared/composition/composeAssetWindowContents");\n'
                                                             '              if (!current()) return;\n'
                                                             '              const value = await '
                                                             'composeAssetWindowContents({documents: '
                                                             'managedDocuments, organizationId, '
                                                             'definitionScope: "platform",\n'
                                                             '                rootDirectory: '
                                                             'registerOptions.storageRootDirectory, '
                                                             'workspaceAccess: assetWorkspaceAccess,\n'
                                                             '                getArtifacts: async () => '
                                                             'createAssetImplementationArtifactAdapter(storage),\n'
                                                             '                async '
                                                             'authorizeRecordedModelRead(selectedWorkspace) '
                                                             '{\n'
                                                             '                  return selectedWorkspace === '
                                                             'workspaceId && current() &&\n'
                                                             '                    await '
                                                             'authorize(workspaceAuthorization, '
                                                             '[...readScopes, "model:read"])(principal, '
                                                             'workspaceId) && current();\n'
                                                             '                }}).execute(selection, '
                                                             '{target, context: Object.freeze({...principal, '
                                                             'workspaceId}),\n'
                                                             '                  isCurrent: current, '
                                                             'stillAllowed: allowed});\n'
                                                             '              return current() ? value : '
                                                             'undefined;\n'
                                                             '            },\n'
                                                             '          };\n',
                                                             ''),
                                                            ('            nativeAssetPresentation: true, '
                                                             'assetWindowContents,\n',
                                                             ''),
                                                            ('            async '
                                                             'resolvePresentation(principal, workspaceId, '
                                                             'intent, {passive, target, isCurrent}) {\n'
                                                             '              if (intent.action === '
                                                             '"show-asset") {\n'
                                                             '                const actor = '
                                                             'Object.freeze({organizationId: '
                                                             'principal.organizationId, principalId: '
                                                             'principal.principalId});\n'
                                                             '                const current = () => '
                                                             'isCurrent() && principal.organizationId === '
                                                             'actor.organizationId && principal.principalId '
                                                             '=== actor.principalId;\n'
                                                             '                const mayRead = '
                                                             'authorize(passive ? observation : '
                                                             'workspaceAuthorization);\n'
                                                             '                const allowed = async () => '
                                                             'current() && await mayRead(actor, workspaceId) '
                                                             '&& current();\n'
                                                             '                if (!await allowed()) return;\n'
                                                             '                const contents = await '
                                                             'assetWindowContents.execute(intent.assetTarget,\n'
                                                             '                  {target, context: '
                                                             'Object.freeze({...actor, workspaceId}), '
                                                             'isCurrent: current, stillAllowed: allowed});\n'
                                                             '                if (!contents || !await '
                                                             'allowed() || contents.workspaceId !== '
                                                             'workspaceId || contents.effects !== "none" ||\n'
                                                             '                    '
                                                             'contents.executionReadiness !== "not-checked" '
                                                             '|| '
                                                             'JSON.stringify(readHeadlessAssetWindowTarget(contents.target)) '
                                                             '!== JSON.stringify(intent.assetTarget)) '
                                                             'return;\n'
                                                             '                return {title: "Saved Asset", '
                                                             'summary: "Read-only saved view. Execution '
                                                             'readiness has not been checked."};\n'
                                                             '              }\n',
                                                             '            async '
                                                             'resolvePresentation(principal, workspaceId, '
                                                             'intent, {passive}) {\n'
                                                             '              // The native Asset owner must '
                                                             'be wired before admitting this view.\n'
                                                             '              if (intent.action === '
                                                             '"show-asset") return;\n'))),
 'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts': ('b2fc07735fbe29ee9ae59589fd92d3d5ae8866568b087d9d8867d39de1210f0b',
                                                                             (('  const assetRevision = '
                                                                               'z.number().int().positive().max(Number.MAX_SAFE_INTEGER);\n'
                                                                               '  const assetIdentity = '
                                                                               'z.string().min(1).max(200);\n'
                                                                               '  const assetRecordId = '
                                                                               'z.string().min(1).max(96);\n'
                                                                               '  const assetDefinition = '
                                                                               'z.strictObject({kind: '
                                                                               'z.enum(["asset-definition", '
                                                                               '"asset-definition-version"]), '
                                                                               'id: assetIdentity, version: '
                                                                               'z.string().min(1).max(128)});\n'
                                                                               '  const assetTarget = '
                                                                               'z.discriminatedUnion("kind", '
                                                                               '[\n'
                                                                               '    z.strictObject({kind: '
                                                                               'z.literal("catalog"), '
                                                                               'definitionRef: '
                                                                               'assetDefinition}),\n'
                                                                               '    z.strictObject({kind: '
                                                                               'z.literal("user-library"), '
                                                                               'definitionRef: '
                                                                               'assetDefinition}),\n'
                                                                               '    z.strictObject({kind: '
                                                                               'z.literal("studio-draft"), '
                                                                               'draftId: assetIdentity, '
                                                                               'expectedRevision: '
                                                                               'assetRevision}),\n'
                                                                               '    z.strictObject({kind: '
                                                                               'z.literal("derived-draft"), '
                                                                               'customizationId: '
                                                                               'assetRecordId, '
                                                                               'expectedRevision: '
                                                                               'assetRevision}),\n'
                                                                               '    z.strictObject({kind: '
                                                                               'z.literal("composition-plan"), '
                                                                               'planId: assetRecordId, '
                                                                               'planUpdatedAt: '
                                                                               'z.string().length(24)}),\n'
                                                                               '    z.strictObject({kind: '
                                                                               'z.literal("setup"), planId: '
                                                                               'assetRecordId, '
                                                                               'planUpdatedAt: '
                                                                               'z.string().length(24)}),\n'
                                                                               '    z.strictObject({kind: '
                                                                               'z.literal("validation"), '
                                                                               'planId: assetRecordId, '
                                                                               'planUpdatedAt: '
                                                                               'z.string().length(24)}),\n'
                                                                               '  ]).refine(value => {try '
                                                                               '{headless.readHeadlessAssetWindowTarget(value); '
                                                                               'return true;} catch {return '
                                                                               'false;}});\n',
                                                                               ''),
                                                                              ('    z.strictObject({action: '
                                                                               'z.literal("show-asset"), '
                                                                               'assetTarget}),\n',
                                                                               '')))}
ASSET_NATIVE_ACTIVATION_REQUIRED = ASSET_NATIVE_ACTIVATION_SCOPE + ASSET_NATIVE_ACTIVATION_NODE_TESTS + ASSET_NATIVE_ACTIVATION_SDK_TESTS + NATIVE_ASSET_EDITOR_REQUIRED + (
    "modules/adapters/transport/headless-mcp/generateHeadlessMcpToolReference.mts",
    "modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts",
    "modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts",
    "modules/hosts/server/composition/tests/managed-browser-presentation.unit.test.ts",
    "modules/adapters/transport/api-express/security/security-enforcement.unit.test.ts",
    "node_modules/vite/bin/vite.js", "apps/thin-client/vite.config.ts", "apps/server/tsconfig.json")

def _asset_native_activation_bridge_only(root: Path, paths: list[str]) -> bool:
    return _asset_bridge_only(root, paths, ASSET_NATIVE_ACTIVATION_BRIDGE_GUARDS)

SAVED_CUSTOMIZATION_VIEW_CODE = (
    "modules/contracts/asset-authoring/asset-derived-customization-view.ts", "modules/contracts/asset-authoring/index.ts",
    "modules/application/services/asset/materialize-derived-customization.ts",
    "modules/application/use-cases/asset-authoring/read-asset-derived-customization-view.use-case.ts",
    "modules/application/use-cases/asset-authoring/asset-derived-customization-workflow.use-case.ts",
    "modules/application/use-cases/asset-authoring/index.ts",
)
SAVED_CUSTOMIZATION_VIEW_TESTS = (
    "modules/application/use-cases/asset-authoring/tests/read-asset-derived-customization-view.unit.test.ts",
    "modules/application/use-cases/asset-authoring/tests/asset-derived-customization-workflow.unit.test.ts",
    "modules/application/use-cases/asset-authoring/tests/derived-workspace-authorization-and-capture.unit.test.ts",
)
SAVED_CUSTOMIZATION_VIEW_FIXTURE = "modules/application/use-cases/asset-authoring/tests/asset-derived-customization-fixture.ts"
SAVED_CUSTOMIZATION_VIEW_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_saved_customization_view.py"
SAVED_CUSTOMIZATION_VIEW_SCOPE = SAVED_CUSTOMIZATION_VIEW_CODE + SAVED_CUSTOMIZATION_VIEW_TESTS[:2] + (
    "modules/application/services/asset/private-asset-view-data.ts",
    SAVED_CUSTOMIZATION_VIEW_FIXTURE, SAVED_CUSTOMIZATION_VIEW_CONTROLLER, "dev-tools/helpers/control_plane/catalog.py",
    "modules/application/use-cases/asset-authoring/README.md", "docs/architecture/asset-authoring-customization-and-overrides.md",
    "docs/security/headless-system-builder-threat-model.md", "docs/context/packs/asset-authoring.pack.md",
    "docs/diagnostics/ai-development-control-plane.md",
)
SAVED_CUSTOMIZATION_VIEW_REQUIRED = SAVED_CUSTOMIZATION_VIEW_CODE + SAVED_CUSTOMIZATION_VIEW_TESTS + (
    "modules/application/services/asset/private-asset-view-data.ts",
    SAVED_CUSTOMIZATION_VIEW_FIXTURE, SAVED_CUSTOMIZATION_VIEW_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_focused.py",
)
ASSET_WINDOW_CONTENTS_CODE = (
    "modules/application/ports/asset/asset-window-contents-read.port.ts",
    "modules/application/services/asset/private-asset-view-data.ts",
    "modules/application/use-cases/asset/read-asset-window-contents.use-case.ts",
)
ASSET_WINDOW_CONTENTS_TEST = "modules/application/use-cases/asset/tests/read-asset-window-contents.unit.test.ts"
ASSET_WINDOW_DELIVERY_CODE = (
    "modules/contracts/headless/ui-control-delivery.ts", "modules/contracts/headless/ui-control-authority.ts",
    "modules/hosts/shared/composition/composeAssetWindowContents.ts",
    "modules/hosts/shared/composition/headlessAssetCompositionPreview.ts",
    "modules/hosts/desktop/composition/composeDesktopUiControl.ts",
    "modules/hosts/desktop/composition/composeDesktopHost.ts", "apps/desktop/src/main/desktopUiControlIpc.ts",
)
ASSET_WINDOW_DELIVERY_TESTS = (
    "modules/contracts/headless/tests/ui-control-delivery.unit.test.ts",
    "modules/hosts/shared/composition/tests/asset-window-contents-owner.unit.test.ts",
    "modules/hosts/shared/composition/tests/headless-asset-composition-preview.unit.test.ts",
    "modules/hosts/desktop/composition/tests/desktop-ui-control.unit.test.ts",
    "apps/desktop/src/main/tests/desktop-ui-control-ipc.unit.test.ts",
)
ASSET_WINDOW_PREPARATION_CODE = (
    "modules/contracts/headless/headless-asset-window.ts", "modules/hosts/shared/composition/headlessAssetWindow.ts",
) + ASSET_WINDOW_CONTENTS_CODE + ASSET_WINDOW_DELIVERY_CODE
ASSET_WINDOW_PREPARATION_TESTS = (
    "modules/contracts/headless/tests/headless-asset-window.unit.test.ts",
    "modules/hosts/shared/composition/tests/headless-asset-window.unit.test.ts",
    "modules/contracts/headless/tests/headless-asset-metadata.unit.test.ts",
    "modules/contracts/headless/tests/headless-asset-plan-inputs.unit.test.ts",
    "modules/contracts/headless/tests/headless-asset-composition-preview.unit.test.ts",
    ASSET_WINDOW_CONTENTS_TEST,
    SAVED_CUSTOMIZATION_VIEW_TESTS[0],
    "modules/application/use-cases/asset-studio/tests/read-saved-studio-draft.unit.test.ts",
) + ASSET_WINDOW_DELIVERY_TESTS
ASSET_WINDOW_PREPARATION_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_asset_window.py"
ASSET_WINDOW_PREPARATION_SCOPE = ASSET_WINDOW_PREPARATION_CODE + ASSET_WINDOW_PREPARATION_TESTS[:2] + (
    ASSET_WINDOW_CONTENTS_TEST, SAVED_CUSTOMIZATION_VIEW_CODE[3], "modules/application/use-cases/README.md",
    "modules/contracts/headless/index.ts",
    "modules/hosts/shared/README.md", "docs/security/headless-system-builder-threat-model.md",
    "modules/hosts/shared/composition/README.md", "modules/hosts/desktop/composition/README.md",
    "docs/diagnostics/ai-development-control-plane.md", "dev-tools/helpers/control_plane/catalog.py",
    ASSET_WINDOW_PREPARATION_CONTROLLER,
) + ASSET_WINDOW_DELIVERY_TESTS
ASSET_WINDOW_PREPARATION_REQUIRED = ASSET_WINDOW_PREPARATION_CODE + ASSET_WINDOW_PREPARATION_TESTS + (
    SAVED_CUSTOMIZATION_VIEW_CODE[3], SAVED_CUSTOMIZATION_VIEW_FIXTURE,
    "modules/application/use-cases/asset-studio/read-saved-studio-draft.use-case.ts",
    "modules/application/use-cases/asset-studio/read-studio-resources.ts",
    "modules/contracts/headless/index.ts",
    "modules/hosts/shared/composition/tests/headless-asset-composition-fixture.ts",
    SAVED_STUDIO_VIEW_CONTROLLER,
    ASSET_WINDOW_PREPARATION_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_focused.py",
)
ASSET_WINDOW_DESKTOP_COHORT = ASSET_WINDOW_DELIVERY_CODE + ASSET_WINDOW_DELIVERY_TESTS + (
    "modules/hosts/shared/composition/headlessAssetWindow.ts",
    "modules/hosts/shared/composition/tests/headless-asset-window.unit.test.ts",
    "dev-tools/helpers/control_plane/catalog.py", ASSET_WINDOW_PREPARATION_CONTROLLER,
)
ASSET_WINDOW_DESKTOP_CHECKS = (
    "headless-asset-window-preparation-unit", "headless-asset-window-preparation-types",
    "headless-ui-control-authority", "headless-desktop-takeover-controls", "contract-family-surface-unit",
    "headless-asset-composition-public-unit", "headless-asset-composition-public-types",
    "headless-asset-public-reads-unit", "headless-asset-public-reads-types",
)
ASSET_WINDOW_DESKTOP_BLOCK = '''              async readAssetContents(selection, authority, authorizeRecordedModelRead) {
                if (!organizationDocuments || organizationDocuments.organizationId !== identity.organizationId) return;
                const {composeAssetWindowContents} = await import("../../shared/composition/composeAssetWindowContents");
                const {createAssetImplementationArtifactAdapter} = await import("../../../adapters/storage/asset-implementation");
                return composeAssetWindowContents({documents: platformDocuments!, organizationId: identity.organizationId,
                  definitionScope: "organization", rootDirectory: registerOptions.storageRootDirectory,
                  workspaceAccess: assetWorkspaceAccess, authorizeRecordedModelRead,
                  getArtifacts: async () => createAssetImplementationArtifactAdapter((await getArtifactFeatures()).storage)}).execute(selection, authority);
              },
'''
ASSET_WINDOW_DESKTOP_OUTSIDE_SHA256 = "ba857b13006ea02a02010d74f7e0c33a19e46b792edef50f4f8ad943ffa3d734"


def _private_asset_delivery_host_only(root: Path):
    try:
        with confined_path(root, ASSET_WINDOW_DELIVERY_CODE[5]).open("rb") as stream:
            raw = stream.read(2 * 1024 * 1024 + 1)
        if len(raw) > 2 * 1024 * 1024:
            return False
        source = raw.decode("utf-8").replace("\r\n", "\n")
        if source.count(ASSET_WINDOW_DESKTOP_BLOCK) != 1:
            return False
        outside = source.replace(ASSET_WINDOW_DESKTOP_BLOCK, "<desktop-private-asset-contents>\n", 1)
        return hashlib.sha256(outside.encode("utf-8")).hexdigest() == ASSET_WINDOW_DESKTOP_OUTSIDE_SHA256
    except (OSError, UnicodeError, ControlError):
        return False
MODEL_PRESENTATION_REQUIRED = (
    "modules/hosts/shared/composition/headlessModelPresentation.ts",
    "modules/hosts/shared/composition/tests/headless-model-presentation.unit.test.ts",
    "modules/contracts/headless/ui-control-authority.ts", "modules/contracts/headless/ui-control-delivery.ts",
    "modules/contracts/headless/tests/ui-control-delivery.unit.test.ts",
    "modules/ui/shared/takeover/PresentedWindowResource.tsx",
    "modules/ui/shared/takeover/tests/window-takeover-controls.interaction.test.tsx",
    "modules/hosts/desktop/composition/composeDesktopUiControl.ts",
    "modules/hosts/desktop/composition/composeDesktopHost.ts",
    "modules/hosts/server/composition/composeServerHost.ts",
    "modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts",
    "modules/hosts/desktop/composition/tests/desktop-ui-control.unit.test.ts",
    "modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts")
MODEL_PRESENTATION_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_model_presentation.py"
MODEL_PRESENTATION_SCOPE = MODEL_PRESENTATION_REQUIRED + (MODEL_PRESENTATION_CONTROLLER,
    "modules/hosts/desktop/composition/tests/desktop-ui-control.unit.test.ts",
    "modules/hosts/server/composition/composeManagedBrowserPresentationResources.ts",
    "modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts",
    "modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts",
    "skills/control-ai-system-builder/references/mcp-tools.json", "skills/control-ai-system-builder/references/models.md",
    "skills/control-ai-system-builder/SKILL.md", "dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts",
    "docs/context/prompt-routing.md", "modules/hosts/desktop/composition/README.md",
    "modules/hosts/server/composition/README.md", "modules/hosts/shared/README.md", "modules/ui/shared/README.md",
    "modules/adapters/transport/headless-mcp/README.md", "docs/security/headless-system-builder-threat-model.md",
    "docs/operations/headless-text-generation-feature.json", "dev-tools/helpers/control_plane/catalog.py",
    "docs/diagnostics/ai-development-control-plane.md")
MODEL_WINDOW_JOURNEY_REQUIRED = (
    "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-headless.e2e.spec.ts",
    "dev-tools/scripts/qualification/visual-composer/e2e/headless-desktop-fixture.ts",
    "dev-tools/scripts/qualification/visual-composer/headless-model-window-profile.ts",
    "dev-tools/scripts/qualification/tests/headless-model-window-profile.unit.test.ts",
    "dev-tools/scripts/qualification/visual-composer/visual-composer-global-setup.mjs",
    "dev-tools/scripts/qualification/tests/visual-composer-host-lifecycle.unit.test.mjs",
    "dev-tools/scripts/qualification/visual-composer/controlled-conversation-runtime-worker.mjs",
    "dev-tools/scripts/qualification/visual-composer/owned-native-process-exit.mjs",
    "dev-tools/scripts/qualification/visual-composer/owned-native-process-exit.d.mts",
    "dev-tools/scripts/qualification/observe_windows_process_exit.py",
    "dev-tools/scripts/qualification/tests/owned-native-process-exit.unit.test.mjs")
MODEL_WINDOW_JOURNEY_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_model_window_journey.py"
MODEL_WINDOW_JOURNEY_SCOPE = MODEL_WINDOW_JOURNEY_REQUIRED + (MODEL_WINDOW_JOURNEY_CONTROLLER,
    "dev-tools/helpers/control_plane/catalog.py", "dev-tools/scripts/qualification/headless-training/README.md",
    "docs/diagnostics/ai-development-control-plane.md", "docs/operations/headless-text-generation-feature.json")
MANAGED_MODEL_WINDOW_REQUIRED = (
    "dev-tools/scripts/qualification/visual-composer/managed-headless-model-window.ts",
    "dev-tools/scripts/qualification/tests/managed-headless-model-window.unit.test.ts",
    "dev-tools/scripts/qualification/visual-composer/managed-reference-host.ts",
    "dev-tools/scripts/qualification/visual-composer/managed-reference-database.mjs",
    "dev-tools/scripts/qualification/visual-composer/managed-reference-lifecycle.mjs",
    "dev-tools/scripts/qualification/visual-composer/managed-reference-server-entry.ts",
    "dev-tools/scripts/qualification/tests/managed-reference-lifecycle.unit.test.mjs",
    "dev-tools/scripts/qualification/tests/managed-reference-database.unit.test.mjs")
MANAGED_MODEL_WINDOW_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_managed_model_window.py"
MANAGED_MODEL_WINDOW_SCOPE = MANAGED_MODEL_WINDOW_REQUIRED + (MANAGED_MODEL_WINDOW_CONTROLLER,
    "dev-tools/helpers/control_plane/catalog.py", "dev-tools/scripts/qualification/headless-training/README.md",
    "docs/diagnostics/ai-development-control-plane.md", "docs/operations/headless-text-generation-feature.json")
ASSET_WORKFLOW_REQUIRED = (
    "dev-tools/scripts/qualification/visual-composer/headless-asset-workflow-journey.ts",
    "dev-tools/scripts/qualification/visual-composer/managed-headless-asset-workflow.ts",
    "dev-tools/scripts/qualification/tests/headless-asset-workflow-journey.unit.test.ts",
    "dev-tools/scripts/qualification/visual-composer/managed-reference-host.ts",
    "dev-tools/scripts/qualification/visual-composer/managed-reference-database.mjs",
    "dev-tools/scripts/qualification/visual-composer/managed-reference-lifecycle.mjs",
    "dev-tools/scripts/qualification/visual-composer/managed-reference-server-entry.ts",
    "dev-tools/scripts/qualification/visual-composer/e2e/functional-host-common.ts",
    "dev-tools/scripts/qualification/tests/managed-reference-lifecycle.unit.test.mjs",
    "dev-tools/scripts/qualification/tests/managed-reference-database.unit.test.mjs")
ASSET_WORKFLOW_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_headless_asset_workflow.py"
ASSET_DESKTOP_WORKFLOW_REQUIRED = (
    "dev-tools/scripts/qualification/visual-composer/desktop-headless-asset-workflow.ts",
    "dev-tools/scripts/qualification/visual-composer/desktop-asset-workflow-profile.ts",
    "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-headless-assets.e2e.spec.ts",
    "dev-tools/scripts/qualification/tests/desktop-asset-workflow-profile.unit.test.ts",
    ASSET_WORKFLOW_REQUIRED[0],
    "dev-tools/scripts/qualification/visual-composer/e2e/headless-desktop-fixture.ts",
    "dev-tools/scripts/qualification/visual-composer/headless-model-window-profile.ts",
    "dev-tools/scripts/qualification/tests/headless-model-window-profile.unit.test.ts",
    "dev-tools/scripts/qualification/asset-system-source-identity.mjs",
    "dev-tools/scripts/qualification/visual-composer/visual-composer-global-setup.mjs",
    "dev-tools/scripts/qualification/visual-composer/owned-native-process-exit.mjs",
    "dev-tools/scripts/qualification/visual-composer/e2e/functional-host-common.ts",
    "dev-tools/scripts/qualification/visual-composer/e2e/form-composer-authoring-journey.ts",
    "dev-tools/config/playwright.visual-composer.config.ts")
ASSET_DESKTOP_WORKFLOW_SCOPE = ASSET_DESKTOP_WORKFLOW_REQUIRED[:4] + (ASSET_WORKFLOW_CONTROLLER,
    "dev-tools/helpers/control_plane/catalog.py", "dev-tools/README.md", "docs/diagnostics/ai-development-control-plane.md")
ASSET_WORKFLOW_SCOPE = ASSET_WORKFLOW_REQUIRED[:4] + (ASSET_WORKFLOW_CONTROLLER,
    "dev-tools/helpers/control_plane/catalog.py", "dev-tools/README.md", "docs/diagnostics/ai-development-control-plane.md")
ASSET_WORKFLOW_FIXTURE_GUARDS = {
    ASSET_WORKFLOW_REQUIRED[3]: ("c981bac44a735065a1c9b11a0f6f7c2acdae941a68e3be625fd0bb04a100b983", (
        ("    const base: NodeJS.ProcessEnv = {...process.env, NODE_EXTRA_CA_CERTS: ca};\n",
         "    const base = {...process.env, NODE_EXTRA_CA_CERTS: ca};\n"),
        ('      const launchOptions = {execArgv: ["--import", "tsx"], env, silent: true, windowsHide: true};\n'
         '      const child = fork(path.join(root, "dev-tools/scripts/qualification/visual-composer/managed-reference-server-entry.ts"), [], launchOptions);\n',
         '      const child = fork(path.join(root, "dev-tools/scripts/qualification/visual-composer/managed-reference-server-entry.ts"), [], {execArgv: ["--import", "tsx"], env, silent: true, windowsHide: true});\n'),
        ("    readonly headlessAssetWorkflow?: boolean;\n", ""),
        ("  assert.ok(!options.headlessAssetWorkflow || options.headlessPlanReview && options.headlessBrowserPresentation && !options.headlessRollback && !options.headlessProvidedDatasets);\n", ""),
        ('    let assetClientRevocationUsed = false;\n'
         '    const revokeSyntheticAssetPlanClient = options.headlessAssetWorkflow ? () => {\n'
         '      assert.ok(!assetClientRevocationUsed, "The isolated Asset client withdrawal is one-use.");\n'
         '      assetClientRevocationUsed = true;\n'
         '      const successorEnvironment = {...environment, AI_SYSTEM_BUILDER_MANAGED_HEADLESS_PLAN_REVIEW_CLIENT_ID: undefined};\n'
         '      return restartOwnedServer(successorEnvironment,\n'
         '        () => {checks.synthetic_asset_plan_client_revoked = true;});\n'
         '    } : undefined;\n', ""),
        ("      revokeSyntheticAssetPlanClient,\n", ""),
    )),
}
ASSET_REVIEW_ORDER_REQUIRED = (
    "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository.ts",
    "modules/adapters/persistence/system-builder/tests/structured-headless-asset-plan-order.unit.test.ts",
    "modules/adapters/persistence/system-builder/tests/structured-headless-operation-store.unit.test.ts",
    "modules/adapters/persistence/system-builder/tests/structured-headless-model-training-review.unit.test.ts",
    "modules/adapters/persistence/system-builder/tests/structured-headless-asset-plan-change.unit.test.ts",
    "modules/adapters/persistence/system-builder/tests/structured-headless-asset-draft-change.unit.test.ts",
    "modules/adapters/persistence/system-builder/tests/structured-headless-asset-draft-transition.unit.test.ts",
    "modules/adapters/transport/headless-mcp/tests/headless-asset-draft-public.unit.test.ts",
    "modules/adapters/transport/headless-mcp/tests/headless-asset-draft-transition-public.unit.test.ts")
ASSET_REVIEW_ORDER_SCOPE = ASSET_WORKFLOW_SCOPE + ASSET_REVIEW_ORDER_REQUIRED[:2] + (
    "modules/adapters/persistence/system-builder/README.md", "docs/adr/ADR-0047-headless-system-builder-delegation.md",
    "modules/hosts/server/composition/composeManagedHeadlessPlanApprovals.ts",
    "modules/hosts/server/composition/tests/managed-headless-authoring.unit.test.ts", "modules/hosts/server/composition/README.md")
ASSET_APPROVAL_PUBLICATION_REQUIRED = ASSET_REVIEW_ORDER_SCOPE[-3:-1]
ASSET_APPROVAL_PUBLICATION_GUARDS = {
    ASSET_APPROVAL_PUBLICATION_REQUIRED[0]: ("b53f79ffdab456005844f73e591b7a83e7036874bae31c6d17c8b6a734834f73", (
        ("  assetPlan?: boolean;\n", ""),
        ('        const assetPlan = ready.preview.steps.some(step => step.operation === "assets.change-plan" ||\n'
         '          step.operation === "assets.change-draft" || step.operation === "assets.transition-draft");\n', ""),
        ("        view.assetPlan = assetPlan;\n", ""),
        ("fileSave || usesModel || writesModel || training || assetPlan ?", "fileSave || usesModel || writesModel || training ?"),
        ("view.fileSave || view.usesModel || view.writesModel || view.training || view.assetPlan ?",
         "view.fileSave || view.usesModel || view.writesModel || view.training ?"),
    )),
}
ASSET_OWNED_ARTIFACT_TESTS = (
    "modules/hosts/shared/composition/tests/headless-owned-asset-artifacts.unit.test.ts",
    "modules/hosts/server/composition/tests/managed-headless-owned-asset-artifacts.unit.test.ts",
    "modules/hosts/shared/composition/tests/headless-asset-draft-change-owners.unit.test.ts",
    "modules/hosts/shared/composition/tests/headless-asset-draft-transition-owners.unit.test.ts",
    "modules/hosts/shared/composition/tests/headless-asset-metadata.unit.test.ts",
    "modules/adapters/storage/asset-implementation/tests/asset-implementation-artifact-adapter.unit.test.ts",
    "modules/hosts/desktop/composition/tests/desktop-headless-owned-asset-artifacts.unit.test.ts")
ASSET_OWNED_ARTIFACT_CODE = (
    "modules/hosts/shared/composition/headlessAssetDraftArtifacts.ts",
    "modules/hosts/shared/composition/headlessAssetDraftChanges.ts",
    "modules/hosts/shared/composition/headlessAssetDraftTransitions.ts",
    "modules/hosts/shared/composition/headlessAssetMetadata.ts",
    "modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts",
    "modules/hosts/server/composition/composeManagedHeadlessAssetDraftArtifacts.ts",
    "modules/hosts/server/composition/composeServerHost.ts",
    "modules/hosts/desktop/composition/composeDesktopHeadlessAssetDraftArtifacts.ts",
    "modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts",
    "modules/hosts/desktop/composition/composeDesktopHost.ts")
ASSET_OWNED_ARTIFACT_SCOPE = ASSET_OWNED_ARTIFACT_CODE + ASSET_OWNED_ARTIFACT_TESTS[:2] + ASSET_OWNED_ARTIFACT_TESTS[4:5] + ASSET_OWNED_ARTIFACT_TESTS[-1:] + (
    "modules/hosts/desktop/composition/README.md",
    "modules/hosts/shared/composition/README.md", "modules/hosts/server/composition/README.md",
    "docs/adr/ADR-0047-headless-system-builder-delegation.md", "dev-tools/helpers/control_plane/catalog.py", ASSET_WORKFLOW_CONTROLLER,
    "dev-tools/README.md", "docs/diagnostics/ai-development-control-plane.md") + ASSET_WORKFLOW_REQUIRED[:3]
ASSET_OWNED_ARTIFACT_GUARDS = {
    'modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts': ('fa54cfb19606cbc536600f880600ab715ce3779fb5d00ce25f7b5700a89c9404', (('import type {OwnedHeadlessAssetArtifactFactory} from "../../shared/composition/headlessAssetDraftArtifacts";\n', ''), ('  readonly assetDraftArtifactsForOwner?: OwnedHeadlessAssetArtifactFactory;\n', ''))),
    'modules/hosts/desktop/composition/composeDesktopHost.ts': ('fd085fc7f012f36afc58752e4fefdc07a3c111064806b63e9fbeebc0d1da0fae', (('              const {composeDesktopHeadlessAssetDraftArtifacts} = await import("./composeDesktopHeadlessAssetDraftArtifacts");\n', '              const {createAssetImplementationArtifactAdapter} = await import("../../../adapters/storage/asset-implementation");\n              const draftArtifacts = createAssetImplementationArtifactAdapter((await getArtifactFeatures()).storage);\n'), ('                allowAssetPlanChanges: true, allowAssetDraftChanges: true, allowAssetDraftTransitions: true, assetDraftDefinitionScope: "organization",\n                assetDraftArtifactsForOwner: composeDesktopHeadlessAssetDraftArtifacts({rootDirectory: registerOptions.storageRootDirectory,\n                  logging: loggingPort, now: options.now}),\n', '                allowAssetPlanChanges: true, allowAssetDraftChanges: true, allowAssetDraftTransitions: true, assetDraftArtifacts: draftArtifacts, assetDraftDefinitionScope: "organization",\n'))),

    ASSET_OWNED_ARTIFACT_CODE[6]: ("d3826628988a2af71ad78f5a1a08b7b8a6ae43cfc6b3fba41e776a6c3580a6ef", (
        ('import {composeManagedHeadlessAssetDraftArtifacts} from "./composeManagedHeadlessAssetDraftArtifacts";\n', ""),
        ('            assetDraftArtifactsForOwner: composeManagedHeadlessAssetDraftArtifacts({rootDirectory: registerOptions.storageRootDirectory,\n'
         '              logging: loggingPort, now: options.now, organizationContextProvider: options.organizationContextProvider}),\n', ""),
        ('              return composeHeadlessAssetMetadata(organizationDocuments, registerOptions.storageRootDirectory, assetWorkspaceAccess,\n'
         '                {definitionDocuments: managedDocuments});\n',
         '              return composeHeadlessAssetMetadata(organizationDocuments, registerOptions.storageRootDirectory, assetWorkspaceAccess);\n'),
        ('              return composeHeadlessAssetCompositionPreview(organizationDocuments, registerOptions.storageRootDirectory, assetWorkspaceAccess,\n'
         '                {definitionDocuments: managedDocuments});\n',
         '              return composeHeadlessAssetCompositionPreview(organizationDocuments, registerOptions.storageRootDirectory, assetWorkspaceAccess);\n'),
    )),
    ASSET_OWNED_ARTIFACT_CODE[4]: ("8e92856acb75896d0cae1be914e586cc16c370ccf307d55213125be8bf2af4e1", (
        ('import type {OwnedHeadlessAssetArtifactFactory} from "../../shared/composition/headlessAssetDraftArtifacts";\n', ""),
        ('  readonly assetDraftArtifactsForOwner?: OwnedHeadlessAssetArtifactFactory;\n', ""),
    )),
    ASSET_OWNED_ARTIFACT_CODE[3]: ("9648b79b4db882bfab1ee32db134040a729cfc65ce7072c2b8a8ede210c9457b", (
        ('  workspaceAccess: WorkspaceAssetAccessPort, options: {readonly definitionDocuments?: StructuredDocumentStore} = {}) {\n',
         '  workspaceAccess: WorkspaceAssetAccessPort) {\n'),
        ('  const definitionDocuments = options.definitionDocuments;\n', ""),
        ('rootDirectory, definitionDocuments});', 'rootDirectory});'),
    )),
}






# Private original System design approval/Save cohort. Public Roots stay disabled.
SYSTEM_DESIGN_PUBLIC_CODE = ('modules/contracts/headless/headless-system-design-preparation.ts', 'modules/contracts/headless/headless-read-request.ts', 'modules/contracts/headless/headless-read-result.ts', 'modules/hosts/shared/composition/headlessSystemDesignChanges.ts', 'modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts', 'modules/hosts/desktop/composition/composeDesktopHost.ts', 'modules/hosts/server/composition/composeManagedAgentReads.ts', 'modules/hosts/server/composition/composeServerHost.ts', 'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts', 'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts', 'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts')
SYSTEM_DESIGN_PUBLIC_NEW_TESTS = ('modules/contracts/headless/tests/headless-system-design-public-read.unit.test.ts', 'modules/hosts/shared/composition/tests/headless-system-design-public-read.unit.test.ts', 'modules/adapters/transport/api-express/headless/tests/managed-headless-system-design-routes.integration.test.ts', 'modules/adapters/transport/headless-mcp/tests/headless-system-design-preparation.unit.test.ts')
SYSTEM_DESIGN_PUBLIC_TESTS = ('modules/contracts/headless/tests/headless-system-design-public-read.unit.test.ts', 'modules/hosts/shared/composition/tests/headless-system-design-public-read.unit.test.ts', 'modules/adapters/transport/api-express/headless/tests/managed-headless-system-design-routes.integration.test.ts', 'modules/adapters/transport/headless-mcp/tests/headless-system-design-preparation.unit.test.ts', 'modules/hosts/shared/composition/tests/headless-system-design-changes.unit.test.ts', 'modules/contracts/headless/tests/headless-system-lifecycle-public-read.unit.test.ts', 'modules/hosts/shared/composition/tests/headless-system-lifecycle-inputs.unit.test.ts', 'modules/adapters/transport/api-express/headless/tests/managed-headless-system-lifecycle-routes.integration.test.ts', 'modules/adapters/transport/headless-mcp/tests/headless-system-lifecycle-inputs.unit.test.ts', 'modules/application/use-cases/system-builder/tests/headless-system-design-preparation.unit.test.ts', 'modules/contracts/headless/tests/headless-read-request.unit.test.ts', 'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts')
SYSTEM_DESIGN_PUBLIC_CONTROLLER = 'dev-tools/helpers/tests/test_control_plane_headless_system_design_public.py'
SYSTEM_DESIGN_PUBLIC_CONTROLLERS = ('dev-tools/helpers/tests/test_control_plane_headless_system_design_public.py', 'dev-tools/helpers/tests/test_control_plane_headless_system_design_owner.py', 'dev-tools/helpers/tests/test_control_plane_headless_system_design_preparation.py', 'dev-tools/helpers/tests/test_control_plane_headless_system_design_execution.py', 'dev-tools/helpers/tests/test_control_plane_headless_system_lifecycle.py', 'dev-tools/helpers/tests/test_control_plane_headless_system_lifecycle_public.py', 'dev-tools/helpers/tests/test_control_plane_focused.py')
SYSTEM_DESIGN_PUBLIC_REQUIRED = ('modules/contracts/headless/headless-system-design-preparation.ts', 'modules/contracts/headless/headless-read-request.ts', 'modules/contracts/headless/headless-read-result.ts', 'modules/hosts/shared/composition/headlessSystemDesignChanges.ts', 'modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts', 'modules/hosts/desktop/composition/composeDesktopHost.ts', 'modules/hosts/server/composition/composeManagedAgentReads.ts', 'modules/hosts/server/composition/composeServerHost.ts', 'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts', 'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts', 'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts', 'modules/contracts/headless/tests/headless-system-design-public-read.unit.test.ts', 'modules/hosts/shared/composition/tests/headless-system-design-public-read.unit.test.ts', 'modules/adapters/transport/api-express/headless/tests/managed-headless-system-design-routes.integration.test.ts', 'modules/adapters/transport/headless-mcp/tests/headless-system-design-preparation.unit.test.ts', 'modules/hosts/shared/composition/tests/headless-system-design-changes.unit.test.ts', 'modules/contracts/headless/tests/headless-system-lifecycle-public-read.unit.test.ts', 'modules/hosts/shared/composition/tests/headless-system-lifecycle-inputs.unit.test.ts', 'modules/adapters/transport/api-express/headless/tests/managed-headless-system-lifecycle-routes.integration.test.ts', 'modules/adapters/transport/headless-mcp/tests/headless-system-lifecycle-inputs.unit.test.ts', 'modules/application/use-cases/system-builder/tests/headless-system-design-preparation.unit.test.ts', 'modules/contracts/headless/tests/headless-read-request.unit.test.ts', 'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts', 'modules/adapters/persistence/system-builder/tests/headless-system-design-plan.fixture.ts', 'modules/application/use-cases/system-builder/tests/headless-system-design-preparation.fixture.ts', 'skills/control-ai-system-builder/references/build-plans.md', 'skills/control-ai-system-builder/references/mcp-tools.json')
SYSTEM_DESIGN_PUBLIC_SCOPE = ('modules/contracts/headless/headless-system-design-preparation.ts', 'modules/contracts/headless/headless-read-request.ts', 'modules/contracts/headless/headless-read-result.ts', 'modules/contracts/headless/tests/headless-system-design-public-read.unit.test.ts', 'modules/contracts/headless/tests/headless-read-request.unit.test.ts', 'modules/hosts/shared/composition/headlessSystemDesignChanges.ts', 'modules/hosts/shared/composition/tests/headless-system-design-public-read.unit.test.ts', 'modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts', 'modules/hosts/desktop/composition/composeDesktopHost.ts', 'modules/hosts/server/composition/composeManagedAgentReads.ts', 'modules/hosts/server/composition/composeServerHost.ts', 'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts', 'modules/adapters/transport/api-express/headless/tests/managed-headless-system-design-routes.integration.test.ts', 'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts', 'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts', 'modules/adapters/transport/headless-mcp/tests/headless-system-design-preparation.unit.test.ts', 'modules/contracts/README.md', 'modules/hosts/shared/composition/README.md', 'modules/hosts/desktop/README.md', 'modules/hosts/server/README.md', 'modules/adapters/transport/headless-mcp/README.md', 'modules/adapters/transport/api-express/README.md', 'skills/control-ai-system-builder/references/build-plans.md', 'skills/control-ai-system-builder/references/mcp-tools.json', 'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts', 'docs/adr/ADR-0047-headless-system-builder-delegation.md', 'docs/security/headless-system-builder-threat-model.md', 'docs/diagnostics/ai-development-control-plane.md', 'dev-tools/README.md', 'dev-tools/helpers/control_plane/catalog.py', 'dev-tools/helpers/tests/test_control_plane_headless_system_design_public.py')
SYSTEM_DESIGN_PUBLIC_GUARDS = {'modules/contracts/headless/headless-system-design-preparation.ts': ('0f70d744e10f565058f645e60e7da2be7d361ccc336f3cc872c3639dba98d32f', (('export type HeadlessSystemDesignResource =\n  | {readonly kind: "model-record"; readonly modelRecordId: string}\n  | {readonly kind: "asset-reference"; readonly reference: HeadlessAssetReference};\n/** Read-only preparation. Its proposal is data, never an approval or Save. */\nexport interface HeadlessSystemDesignPreparationRequest {\n  readonly version: typeof HEADLESS_CONTRACT_VERSION;\n  readonly operation: "systems.prepare-design-change";\n', 'export type HeadlessSystemDesignResource =\n  | {readonly kind: "model-record"; readonly modelRecordId: string}\n  | {readonly kind: "asset-reference"; readonly reference: HeadlessAssetReference};\n/** Private preparation only. Shared read/plan parsers do not advertise it. */\nexport interface HeadlessSystemDesignPreparationRequest {\n  readonly version: typeof HEADLESS_CONTRACT_VERSION;\n  readonly operation: "systems.prepare-design-change";\n'), ('  budget(result, HEADLESS_SYSTEM_DESIGN_REPLY_BYTES);\n  return result;\n}\n\n/** Independent public reply correlation; private failures never cross the wire. */\nexport function readHeadlessSystemDesignPreparationReply(raw: unknown, request: HeadlessSystemDesignPreparationRequest) {\n  const unavailable = {ok: false, code: "headless.unavailable"} as const;\n  try {\n    const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["ok", "code", "operation", "value"]);\n    if (row.ok === false) {\n      if (Object.keys(row).length !== 2) return unavailable;\n      switch (row.code) {\n        case "headless.forbidden": case "headless.stale": case "headless.invalid-request": return {ok: false, code: row.code} as const;\n        default: return unavailable;\n      }\n    }\n    if (row.ok !== true || Object.keys(row).length !== 3 || row.operation !== request.operation) return unavailable;\n    return {ok: true, operation: request.operation, value: readHeadlessPreparedSystemDesignChange(row.value, request)} as const;\n  } catch {return unavailable;}\n}\n', '  budget(result, HEADLESS_SYSTEM_DESIGN_REPLY_BYTES);\n  return result;\n}\n'))), 'modules/contracts/headless/headless-read-request.ts': ('df834b5d97b3f0db7bc5c9f10b897415c6fd6fc02eb47935aba9dfabcaf79a8e', (('  HEADLESS_MODEL_TASK_READ_OPERATIONS, readHeadlessModelDownloadReviewRequest, type HeadlessModelDownloadReviewRequest} from "./headless-model-task";\nimport {readHeadlessTrainingTaskReadRequest, type HeadlessTrainingTaskReadRequest, readHeadlessTrainingCompletionRequest, type HeadlessTrainingCompletionRequest} from "./headless-model-training-task";\nimport {readHeadlessSystemLifecycleInputsRequest, type HeadlessSystemLifecycleInputsRequest} from "./headless-system-lifecycle-inputs";\nimport {readHeadlessSystemDesignPreparationRequest, type HeadlessSystemDesignPreparationRequest} from "./headless-system-design-preparation";\n\nexport const HEADLESS_DATA_READ_OPERATIONS = Object.freeze([\n  "data.ingestion-status", "data.dataset-versions", "data.compare-dataset-versions", "data.preview-dataset-preparation", "data.dataset-task-status", "data.dataset-task-review",\n', '  HEADLESS_MODEL_TASK_READ_OPERATIONS, readHeadlessModelDownloadReviewRequest, type HeadlessModelDownloadReviewRequest} from "./headless-model-task";\nimport {readHeadlessTrainingTaskReadRequest, type HeadlessTrainingTaskReadRequest, readHeadlessTrainingCompletionRequest, type HeadlessTrainingCompletionRequest} from "./headless-model-training-task";\nimport {readHeadlessSystemLifecycleInputsRequest, type HeadlessSystemLifecycleInputsRequest} from "./headless-system-lifecycle-inputs";\n\nexport const HEADLESS_DATA_READ_OPERATIONS = Object.freeze([\n  "data.ingestion-status", "data.dataset-versions", "data.compare-dataset-versions", "data.preview-dataset-preparation", "data.dataset-task-status", "data.dataset-task-review",\n'), ('  "systems.list",\n  "systems.read",\n  "systems.lifecycle-inputs",\n  "systems.prepare-design-change",\n  "templates.list",\n  "systems.snapshot",\n  "systems.changes",\n', '  "systems.list",\n  "systems.read",\n  "systems.lifecycle-inputs",\n  "templates.list",\n  "systems.snapshot",\n  "systems.changes",\n'), ('};\n\nexport type HeadlessReadRequest =\n  | HeadlessSystemDesignPreparationRequest\n  | HeadlessSystemLifecycleInputsRequest\n  | HeadlessAssetDraftReadRequest\n  | HeadlessAssetTrustRequest\n', '};\n\nexport type HeadlessReadRequest =\n  | HeadlessSystemLifecycleInputsRequest\n  | HeadlessAssetDraftReadRequest\n  | HeadlessAssetTrustRequest\n'), ('\n  const version = HEADLESS_CONTRACT_VERSION;\n  if (operation === "systems.lifecycle-inputs") return readHeadlessSystemLifecycleInputsRequest(value, currentHost);\n  if (operation === "systems.prepare-design-change") return readHeadlessSystemDesignPreparationRequest(value, currentHost);\n  if (operation === HEADLESS_ASSET_TRUST_OPERATION) return readHeadlessAssetTrustRequest(value, currentHost);\n  if (operation === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION) return readHeadlessAssetCompositionPreviewRequest(value, currentHost);\n  if (isHeadlessAssetDraftInputOperation(operation)) return readHeadlessAssetDraftReadRequest(value, currentHost);\n', '\n  const version = HEADLESS_CONTRACT_VERSION;\n  if (operation === "systems.lifecycle-inputs") return readHeadlessSystemLifecycleInputsRequest(value, currentHost);\n  if (operation === HEADLESS_ASSET_TRUST_OPERATION) return readHeadlessAssetTrustRequest(value, currentHost);\n  if (operation === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION) return readHeadlessAssetCompositionPreviewRequest(value, currentHost);\n  if (isHeadlessAssetDraftInputOperation(operation)) return readHeadlessAssetDraftReadRequest(value, currentHost);\n'))), 'modules/contracts/headless/headless-read-result.ts': ('b325e72619ba9b34b8d73c5594398f39a24a16971eaf496125e489a0c187216f', (('import type {HeadlessAssetTrustValue} from "./headless-asset-trust";\nimport type {HeadlessSystemLifecycleInputs} from "./headless-system-lifecycle-inputs";\nimport type {HeadlessPreparedSystemDesignChange} from "./headless-system-design-preparation";\nimport type {HeadlessAssetDraftInputs, HeadlessPreparedAssetDraftChange, HeadlessPreparedAssetDraftTransition} from "./headless-asset-draft-inputs";\nimport type {HeadlessModelTrainingInputsValue} from "./headless-model-training-inputs";\nimport type { SystemBuilderRecord, SystemBuilderRevisionId, SystemBuilderSystemId, SystemBuilderTemplateId } from "../system-builder";\n', 'import type {HeadlessAssetTrustValue} from "./headless-asset-trust";\nimport type {HeadlessSystemLifecycleInputs} from "./headless-system-lifecycle-inputs";\nimport type {HeadlessAssetDraftInputs, HeadlessPreparedAssetDraftChange, HeadlessPreparedAssetDraftTransition} from "./headless-asset-draft-inputs";\nimport type {HeadlessModelTrainingInputsValue} from "./headless-model-training-inputs";\nimport type { SystemBuilderRecord, SystemBuilderRevisionId, SystemBuilderSystemId, SystemBuilderTemplateId } from "../system-builder";\n'), ('import type {HeadlessTrainingTaskValue, HeadlessTrainingCompletionValue} from "./headless-model-training-task";\n\nexport type HeadlessReadResult =\n  | {readonly ok: true; readonly operation: "systems.prepare-design-change"; readonly value: HeadlessPreparedSystemDesignChange}\n  | {readonly ok: true; readonly operation: "systems.lifecycle-inputs"; readonly value: HeadlessSystemLifecycleInputs}\n  | {readonly ok: true; readonly operation: "assets.inspect-trust"; readonly value: HeadlessAssetTrustValue}\n  | {readonly ok: true; readonly operation: "assets.prepare-draft-transition"; readonly value: HeadlessPreparedAssetDraftTransition}\n', 'import type {HeadlessTrainingTaskValue, HeadlessTrainingCompletionValue} from "./headless-model-training-task";\n\nexport type HeadlessReadResult =\n  | {readonly ok: true; readonly operation: "systems.lifecycle-inputs"; readonly value: HeadlessSystemLifecycleInputs}\n  | {readonly ok: true; readonly operation: "assets.inspect-trust"; readonly value: HeadlessAssetTrustValue}\n  | {readonly ok: true; readonly operation: "assets.prepare-draft-transition"; readonly value: HeadlessPreparedAssetDraftTransition}\n'))), 'modules/hosts/shared/composition/headlessSystemDesignChanges.ts': ('f63b8e1e5cb9913ec1b1a7ac7c16402a3cb645ed211a88af6acb40550b4bfb4f', (('import {captureHeadlessAssetPlanningMethod as capture, copyHeadlessAssetPlanningData as copy,\n  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";\nimport {headlessOriginalSystemDesignRequest, headlessSystemDesignResourceScope, readHeadlessSystemDesignPlanRequest,\n  readHeadlessPreparedSystemDesignChange, readHeadlessSystemDesignPreparationRequest, readHeadlessSystemDesignPreparationReply, serializeHeadlessMutationInput,\n  type HeadlessSystemDesignPlanRequest, type HeadlessSystemDesignPreparationRequest, type HeadlessSystemDesignResource,\n  type HeadlessHostIncarnationId, type HeadlessReadResult} from "../../../contracts/headless";\nimport type {HeadlessSystemLifecycleAuthority} from "../../../application/use-cases/system-builder/headless-system-lifecycle-inputs.use-case";\nimport type {WorkspaceRepository} from "../../../application/ports/workspace";\nimport type {WorkspaceOperationAuthorizationPort} from "../../../application/ports/security";\nimport {readStrictPassiveRecord} from "../../../contracts/shared";\nimport {isOrganizationId} from "../../../contracts/organization";\nimport type {AssetReference} from "../../../contracts/asset";\nimport type {WorkspaceId} from "../../../contracts/workspace";\n', 'import {captureHeadlessAssetPlanningMethod as capture, copyHeadlessAssetPlanningData as copy,\n  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";\nimport {headlessOriginalSystemDesignRequest, headlessSystemDesignResourceScope, readHeadlessSystemDesignPlanRequest,\n  readHeadlessPreparedSystemDesignChange, serializeHeadlessMutationInput,\n  type HeadlessSystemDesignPlanRequest, type HeadlessSystemDesignPreparationRequest, type HeadlessSystemDesignResource} from "../../../contracts/headless";\nimport {isOrganizationId} from "../../../contracts/organization";\nimport type {AssetReference} from "../../../contracts/asset";\nimport type {WorkspaceId} from "../../../contracts/workspace";\n'), ('    } catch {return false;}\n  };\n}\n\nexport type GetHeadlessSystemDesignPreparation = (authorizeResource: HeadlessSystemDesignResourceObserver) => Promise<Pick<PrepareHeadlessSystemDesignChangeUseCase, "execute">>;\nexport function captureHeadlessSystemDesignPreparationRequest(raw: unknown, host: HeadlessHostIncarnationId) {\n  try {\n    const parsed = readHeadlessSystemDesignPreparationRequest(copy(raw), host);\n    if (parsed.ok) freeze(parsed.request);\n    return parsed;\n  } catch {return {ok: false, code: "headless.invalid-request"} as const;}\n}\nfunction captureDesignOwnerReply(raw: unknown, request: HeadlessSystemDesignPreparationRequest) {\n  try {\n    const original = readStrictPassiveRecord(copy(raw), ["ok", "value", "code"]);\n    if (Object.keys(original).length !== 2) return {ok: false, code: "headless.unavailable"} as const;\n    const code = original.code === "headless.stale-revision" ? "headless.stale"\n      : original.code === "headless.invalid-edit-batch" ? "headless.invalid-request" : original.code;\n    return readHeadlessSystemDesignPreparationReply(original.ok === true ? {ok: true, operation: request.operation, value: original.value}\n      : {ok: original.ok, code}, request);\n  } catch {return {ok: false, code: "headless.unavailable"} as const;}\n}\n\n/** Read-only public bridge. Retain the original request/actor/methods, authorize\n * each resource before its original read, and own the reply before later waits. */\nexport function composeHeadlessSystemDesignRead(dependencies: {\n  readonly hostIncarnationId: HeadlessHostIncarnationId;\n  readonly getPreparation?: GetHeadlessSystemDesignPreparation;\n  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">;\n  readonly authorization: WorkspaceOperationAuthorizationPort;\n}) {\n  const host = dependencies.hostIncarnationId;\n  const factory = capture<GetHeadlessSystemDesignPreparation>(dependencies, "getPreparation"),\n    readWorkspace = capture<WorkspaceRepository["readWorkspace"]>(dependencies.workspaces, "readWorkspace"),\n    authorize = capture<WorkspaceOperationAuthorizationPort["authorizeWorkspaceOperation"]>(dependencies.authorization, "authorizeWorkspaceOperation");\n  return async (raw: HeadlessSystemDesignPreparationRequest, authority: HeadlessSystemLifecycleAuthority): Promise<HeadlessReadResult> => {\n    const forbidden = {ok: false, code: "headless.forbidden"} as const, unavailable = {ok: false, code: "headless.unavailable"} as const;\n    const parsed = captureHeadlessSystemDesignPreparationRequest(raw, host);\n    if (!parsed.ok) return parsed;\n    if (!factory) return {ok: false, code: "headless.unsupported-operation"};\n    if (!readWorkspace || !authorize) return unavailable;\n    const request = parsed.request, target = request.input.workspaceId, context = Object.freeze({...authority.context}), clientId = authority.clientId;\n    const check = capture<HeadlessSystemLifecycleAuthority["isCurrent"]>(authority, "isCurrent"),\n      registrationAllowed = capture<HeadlessSystemLifecycleAuthority["stillAllowed"]>(authority, "stillAllowed");\n    let live = true;\n    const current = () => live = live && authority.hostIncarnationId === host && authority.clientId === clientId &&\n      authority.context.organizationId === context.organizationId && authority.context.principalId === context.principalId &&\n      authority.context.workspaceId === target && isHeadlessReadCurrent(check);\n    const allowed = async (resource?: HeadlessSystemDesignResource) => {\n      try {\n        if (!current() || !registrationAllowed || await registrationAllowed() !== true || !current()) return live = false;\n        const original = await readWorkspace(target);\n        if (!current() || !original) return live = false;\n        const workspace = copy(original) as typeof original;\n        if (workspace.workspaceId !== target || workspace.organizationId !== context.organizationId || workspace.status !== "active") return live = false;\n        const resourceScope = resource ? headlessSystemDesignResourceScope(resource) : undefined;\n        const requiredScopes = ["workspace:read", "asset:read", "asset:write",\n          ...(resourceScope && resourceScope !== "asset:read" ? [resourceScope] : [])] as const;\n        await authorize({workspace, operation: "headless.systems.prepare-design-change", requiredScopes});\n        return current() && await registrationAllowed() === true && current() || (live = false);\n      } catch {return live = false;}\n    };\n    try {\n      if (!await allowed()) return forbidden;\n      const owner = await factory(async (workspaceId, resource) => {\n        if (workspaceId !== target || !await allowed(resource)) throw new Error("System design resource is unavailable.");\n      });\n      const execute = capture<PrepareHeadlessSystemDesignChangeUseCase["execute"]>(owner, "execute");\n      if (!await allowed()) return forbidden;\n      if (!execute) return unavailable;\n      const original = await execute(request, {hostIncarnationId: host, clientId, context, isCurrent: current, stillAllowed: allowed});\n      if (!current()) return forbidden;\n      const result = captureDesignOwnerReply(original, request);\n      return await allowed() && current() ? result : forbidden;\n    } catch {return current() ? unavailable : forbidden;}\n  };\n}\n', '    } catch {return false;}\n  };\n}\n'))), 'modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts': ('924c9763dfa31e8f5e550f445c9339b13c5a37bbeb8344a6ac076452785ee721', (('import {captureHeadlessSystemDesignPreparationRequest, composeHeadlessSystemDesignRead, type GetHeadlessSystemDesignPreparation} from "../../shared/composition/headlessSystemDesignChanges";\nimport {captureHeadlessSystemLifecycleInputsRequest, composeHeadlessSystemLifecycleRead, type GetHeadlessSystemLifecycleInputs} from "../../shared/composition/headlessSystemLifecycleInputs";\nimport {captureHeadlessAssetTrustRequest, type ReadHeadlessAssetTrustUseCase} from "../../../application/use-cases/asset/headless-asset-trust.use-case";\nimport {HEADLESS_ASSET_TRUST_OPERATION} from "../../../contracts/headless";\n', 'import {captureHeadlessSystemLifecycleInputsRequest, composeHeadlessSystemLifecycleRead, type GetHeadlessSystemLifecycleInputs} from "../../shared/composition/headlessSystemLifecycleInputs";\nimport {captureHeadlessAssetTrustRequest, type ReadHeadlessAssetTrustUseCase} from "../../../application/use-cases/asset/headless-asset-trust.use-case";\nimport {HEADLESS_ASSET_TRUST_OPERATION} from "../../../contracts/headless";\n'), ('  readonly getTrainingInputs?: GetHeadlessModelTrainingInputs;\n  readonly getModelMetadata?: () => Promise<Pick<ReadHeadlessModelMetadataUseCase, "execute">>;\n  readonly getSystemLifecycleInputs?: GetHeadlessSystemLifecycleInputs;\n  readonly getSystemDesignPreparation?: GetHeadlessSystemDesignPreparation;\n  readonly getAssetMetadata?: () => Promise<Pick<ReadHeadlessAssetMetadataUseCase, "execute">>;\n  readonly getAssetCompositionPreview?: () => Promise<Pick<PreviewHeadlessAssetCompositionUseCase, "execute">>;\n  readonly getAssetPlanInputs?: () => Promise<Pick<ReadHeadlessAssetPlanInputsUseCase, "execute">>;\n', '  readonly getTrainingInputs?: GetHeadlessModelTrainingInputs;\n  readonly getModelMetadata?: () => Promise<Pick<ReadHeadlessModelMetadataUseCase, "execute">>;\n  readonly getSystemLifecycleInputs?: GetHeadlessSystemLifecycleInputs;\n  readonly getAssetMetadata?: () => Promise<Pick<ReadHeadlessAssetMetadataUseCase, "execute">>;\n  readonly getAssetCompositionPreview?: () => Promise<Pick<PreviewHeadlessAssetCompositionUseCase, "execute">>;\n  readonly getAssetPlanInputs?: () => Promise<Pick<ReadHeadlessAssetPlanInputsUseCase, "execute">>;\n'), ('  const getTrainingInputs = captureHeadlessTrainingMethod<GetHeadlessModelTrainingInputs>(dependencies, "getTrainingInputs");\n  const getSystemLifecycleInputs = captureHeadlessTrainingMethod<GetHeadlessSystemLifecycleInputs>(dependencies, "getSystemLifecycleInputs");\n  const readSystemLifecycle = composeHeadlessSystemLifecycleRead({hostIncarnationId, getInputs: getSystemLifecycleInputs, workspaces: workspaceRepository, authorization});\n  const getSystemDesignPreparation = captureHeadlessTrainingMethod<GetHeadlessSystemDesignPreparation>(dependencies, "getSystemDesignPreparation");\n  const readSystemDesign = composeHeadlessSystemDesignRead({hostIncarnationId, getPreparation: getSystemDesignPreparation, workspaces: workspaceRepository, authorization});\n  const getAssetMetadata = captureHeadlessTrainingMethod<NonNullable<typeof dependencies.getAssetMetadata>>(dependencies, "getAssetMetadata");\n  const getAssetCompositionPreview = captureHeadlessTrainingMethod<NonNullable<typeof dependencies.getAssetCompositionPreview>>(dependencies, "getAssetCompositionPreview");\n  const getAssetPlanInputs = captureHeadlessTrainingMethod<NonNullable<typeof dependencies.getAssetPlanInputs>>(dependencies, "getAssetPlanInputs");\n', '  const getTrainingInputs = captureHeadlessTrainingMethod<GetHeadlessModelTrainingInputs>(dependencies, "getTrainingInputs");\n  const getSystemLifecycleInputs = captureHeadlessTrainingMethod<GetHeadlessSystemLifecycleInputs>(dependencies, "getSystemLifecycleInputs");\n  const readSystemLifecycle = composeHeadlessSystemLifecycleRead({hostIncarnationId, getInputs: getSystemLifecycleInputs, workspaces: workspaceRepository, authorization});\n  const getAssetMetadata = captureHeadlessTrainingMethod<NonNullable<typeof dependencies.getAssetMetadata>>(dependencies, "getAssetMetadata");\n  const getAssetCompositionPreview = captureHeadlessTrainingMethod<NonNullable<typeof dependencies.getAssetCompositionPreview>>(dependencies, "getAssetCompositionPreview");\n  const getAssetPlanInputs = captureHeadlessTrainingMethod<NonNullable<typeof dependencies.getAssetPlanInputs>>(dependencies, "getAssetPlanInputs");\n'), ('\n  const supports = (operation: HeadlessReadOperation) => {\n    if (operation === "systems.lifecycle-inputs") return Boolean(getSystemLifecycleInputs);\n    if (operation === "systems.prepare-design-change") return Boolean(getSystemDesignPreparation);\n    if (operation === HEADLESS_ASSET_TRUST_OPERATION) return Boolean(getAssetTrust);\n    if (isHeadlessAssetDraftInputOperation(operation)) return Boolean(getAssetDraftInputs);\n    if (isHeadlessAssetPlanInputOperation(operation)) return Boolean(getAssetPlanInputs);\n', '\n  const supports = (operation: HeadlessReadOperation) => {\n    if (operation === "systems.lifecycle-inputs") return Boolean(getSystemLifecycleInputs);\n    if (operation === HEADLESS_ASSET_TRUST_OPERATION) return Boolean(getAssetTrust);\n    if (isHeadlessAssetDraftInputOperation(operation)) return Boolean(getAssetDraftInputs);\n    if (isHeadlessAssetPlanInputOperation(operation)) return Boolean(getAssetPlanInputs);\n'), ('    try {\n      if (types.isProxy(request)) return {ok: false, code: "headless.invalid-request"};\n      const requestedOperation = request && typeof request === "object" ? Object.getOwnPropertyDescriptor(request, "operation")?.value : undefined;\n      const parsed = requestedOperation === "systems.prepare-design-change" ? captureHeadlessSystemDesignPreparationRequest(request, hostIncarnationId) : requestedOperation === "systems.lifecycle-inputs" ? captureHeadlessSystemLifecycleInputsRequest(request, hostIncarnationId) : requestedOperation === HEADLESS_ASSET_TRUST_OPERATION ? captureHeadlessAssetTrustRequest(request, hostIncarnationId) : isHeadlessAssetDraftInputOperation(requestedOperation) ? captureHeadlessAssetDraftReadRequest(request, hostIncarnationId) : isHeadlessAssetPlanInputOperation(requestedOperation) ? captureHeadlessAssetPlanningReadRequest(request, hostIncarnationId) : requestedOperation === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION ? captureHeadlessAssetCompositionPreviewRequest(request, hostIncarnationId) : isHeadlessAssetReadOperation(requestedOperation)\n        ? captureHeadlessAssetMetadataRequest(request, hostIncarnationId) : parseHeadlessReadRequest(request, hostIncarnationId);\n      const trainingTarget = parsed.ok && (parsed.request.operation === "models.preview-training-inputs" || parsed.request.operation === "models.training-task" || parsed.request.operation === "models.review-training") ? parsed.request.input : undefined;\n      // Input review performs Model/Dataset/Model metadata reads and their nested\n', '    try {\n      if (types.isProxy(request)) return {ok: false, code: "headless.invalid-request"};\n      const requestedOperation = request && typeof request === "object" ? Object.getOwnPropertyDescriptor(request, "operation")?.value : undefined;\n      const parsed = requestedOperation === "systems.lifecycle-inputs" ? captureHeadlessSystemLifecycleInputsRequest(request, hostIncarnationId) : requestedOperation === HEADLESS_ASSET_TRUST_OPERATION ? captureHeadlessAssetTrustRequest(request, hostIncarnationId) : isHeadlessAssetDraftInputOperation(requestedOperation) ? captureHeadlessAssetDraftReadRequest(request, hostIncarnationId) : isHeadlessAssetPlanInputOperation(requestedOperation) ? captureHeadlessAssetPlanningReadRequest(request, hostIncarnationId) : requestedOperation === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION ? captureHeadlessAssetCompositionPreviewRequest(request, hostIncarnationId) : isHeadlessAssetReadOperation(requestedOperation)\n        ? captureHeadlessAssetMetadataRequest(request, hostIncarnationId) : parseHeadlessReadRequest(request, hostIncarnationId);\n      const trainingTarget = parsed.ok && (parsed.request.operation === "models.preview-training-inputs" || parsed.request.operation === "models.training-task" || parsed.request.operation === "models.review-training") ? parsed.request.input : undefined;\n      // Input review performs Model/Dataset/Model metadata reads and their nested\n'), ('      if (!parsed.ok) return parsed;\n      const { operation, input } = parsed.request;\n      const modelRead = (isHeadlessModelReadOperation(operation) || operation === "models.preview-training-inputs") || operation === "models.preview-source" || isHeadlessModelTaskReadOperation(operation), modelFence = grant.isCurrent;\n      const assetRead = operation === "systems.prepare-design-change" || operation === "systems.lifecycle-inputs" || operation === HEADLESS_ASSET_TRUST_OPERATION || isHeadlessAssetDraftInputOperation(operation) || isHeadlessAssetReadOperation(operation) || operation === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION || isHeadlessAssetPlanInputOperation(operation);\n      const sourceFence = grant.isReadCurrent;\n      if (operation === "models.preview-source" && (grant.modelSourceRead !== true || !isHeadlessReadCurrent(sourceFence))) return forbidden;\n      if (isHeadlessModelTaskReadOperation(operation) && !(trainingTarget ? trainingGrantsLive() : isHeadlessReadCurrent(sourceFence))) return forbidden;\n', '      if (!parsed.ok) return parsed;\n      const { operation, input } = parsed.request;\n      const modelRead = (isHeadlessModelReadOperation(operation) || operation === "models.preview-training-inputs") || operation === "models.preview-source" || isHeadlessModelTaskReadOperation(operation), modelFence = grant.isCurrent;\n      const assetRead = operation === "systems.lifecycle-inputs" || operation === HEADLESS_ASSET_TRUST_OPERATION || isHeadlessAssetDraftInputOperation(operation) || isHeadlessAssetReadOperation(operation) || operation === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION || isHeadlessAssetPlanInputOperation(operation);\n      const sourceFence = grant.isReadCurrent;\n      if (operation === "models.preview-source" && (grant.modelSourceRead !== true || !isHeadlessReadCurrent(sourceFence))) return forbidden;\n      if (isHeadlessModelTaskReadOperation(operation) && !(trainingTarget ? trainingGrantsLive() : isHeadlessReadCurrent(sourceFence))) return forbidden;\n'), ('          const result = readHeadlessAssetDraftInputsResult(raw, parsed.request);\n          if (!await allowed() || !currentAsset()) return forbidden;\n          return currentAsset() ? result : forbidden;\n        }\n        case "systems.prepare-design-change": {\n          return readSystemDesign(parsed.request, {hostIncarnationId, clientId, context: Object.freeze({...identity, workspaceId}),\n            isCurrent: () => isOpen() && sameIdentity() && isHeadlessReadCurrent(modelFence),\n            stillAllowed: async () => Boolean(await currentScopedGrant([workspaceId]))});\n        }\n        case "systems.lifecycle-inputs": {\n          return readSystemLifecycle(parsed.request, {hostIncarnationId, clientId, context: Object.freeze({...identity, workspaceId}),\n', '          const result = readHeadlessAssetDraftInputsResult(raw, parsed.request);\n          if (!await allowed() || !currentAsset()) return forbidden;\n          return currentAsset() ? result : forbidden;\n        }\n        case "systems.lifecycle-inputs": {\n          return readSystemLifecycle(parsed.request, {hostIncarnationId, clientId, context: Object.freeze({...identity, workspaceId}),\n'))), 'modules/hosts/desktop/composition/composeDesktopHost.ts': ('a021a17e7d63d1877aa515c74bfccfaa65a2e07879f543c8735b28eb49cd6e5e', (('              const {composeHeadlessModelMetadata} = await import("../../shared/composition/headlessModelMetadata");\n              return composeHeadlessModelMetadata(organizationDocuments, registerOptions.storageRootDirectory);\n            } : undefined,\n            getSystemDesignPreparation: organizationDocuments ? async authorizeResource => {\n              const {composeHeadlessSystemDesignPreparation} = await import("../../shared/composition/headlessSystemDesignChanges");\n              return composeHeadlessSystemDesignPreparation({documents: organizationDocuments, rootDirectory: registerOptions.storageRootDirectory,\n                workspaceAccess: assetWorkspaceAccess, authorizeResource});\n            } : undefined,\n            getSystemLifecycleInputs: organizationDocuments ? async authorizeResource => {\n              const {composeHeadlessSystemLifecycleInputs} = await import("../../shared/composition/headlessSystemLifecycleInputs");\n              return composeHeadlessSystemLifecycleInputs({documents: organizationDocuments, rootDirectory: registerOptions.storageRootDirectory,\n', '              const {composeHeadlessModelMetadata} = await import("../../shared/composition/headlessModelMetadata");\n              return composeHeadlessModelMetadata(organizationDocuments, registerOptions.storageRootDirectory);\n            } : undefined,\n            getSystemLifecycleInputs: organizationDocuments ? async authorizeResource => {\n              const {composeHeadlessSystemLifecycleInputs} = await import("../../shared/composition/headlessSystemLifecycleInputs");\n              return composeHeadlessSystemLifecycleInputs({documents: organizationDocuments, rootDirectory: registerOptions.storageRootDirectory,\n'),)), 'modules/hosts/server/composition/composeManagedAgentReads.ts': ('23746ad95db36ff99bee3c665d981b842ee842ec5321ff51a91fdf42bfc7f458', (('import {captureHeadlessSystemDesignPreparationRequest, composeHeadlessSystemDesignRead, type GetHeadlessSystemDesignPreparation} from "../../shared/composition/headlessSystemDesignChanges";\nimport {captureHeadlessSystemLifecycleInputsRequest, composeHeadlessSystemLifecycleRead, type GetHeadlessSystemLifecycleInputs} from "../../shared/composition/headlessSystemLifecycleInputs";\nimport {captureHeadlessAssetTrustRequest, type ReadHeadlessAssetTrustUseCase} from "../../../application/use-cases/asset/headless-asset-trust.use-case";\nimport {HEADLESS_ASSET_TRUST_OPERATION} from "../../../contracts/headless";\n', 'import {captureHeadlessSystemLifecycleInputsRequest, composeHeadlessSystemLifecycleRead, type GetHeadlessSystemLifecycleInputs} from "../../shared/composition/headlessSystemLifecycleInputs";\nimport {captureHeadlessAssetTrustRequest, type ReadHeadlessAssetTrustUseCase} from "../../../application/use-cases/asset/headless-asset-trust.use-case";\nimport {HEADLESS_ASSET_TRUST_OPERATION} from "../../../contracts/headless";\n'), ('  readonly getContextInputs?: () => Promise<Pick<PreviewHeadlessContextInputsUseCase, "execute">>;\n  readonly getModelMetadata?: () => Promise<Pick<ReadHeadlessModelMetadataUseCase, "execute">>;\n  readonly getSystemLifecycleInputs?: GetHeadlessSystemLifecycleInputs;\n  readonly getSystemDesignPreparation?: GetHeadlessSystemDesignPreparation;\n  readonly getAssetMetadata?: () => Promise<Pick<ReadHeadlessAssetMetadataUseCase, "execute">>;\n  readonly getAssetCompositionPreview?: () => Promise<Pick<PreviewHeadlessAssetCompositionUseCase, "execute">>;\n  readonly getAssetPlanInputs?: () => Promise<Pick<ReadHeadlessAssetPlanInputsUseCase, "execute">>;\n', '  readonly getContextInputs?: () => Promise<Pick<PreviewHeadlessContextInputsUseCase, "execute">>;\n  readonly getModelMetadata?: () => Promise<Pick<ReadHeadlessModelMetadataUseCase, "execute">>;\n  readonly getSystemLifecycleInputs?: GetHeadlessSystemLifecycleInputs;\n  readonly getAssetMetadata?: () => Promise<Pick<ReadHeadlessAssetMetadataUseCase, "execute">>;\n  readonly getAssetCompositionPreview?: () => Promise<Pick<PreviewHeadlessAssetCompositionUseCase, "execute">>;\n  readonly getAssetPlanInputs?: () => Promise<Pick<ReadHeadlessAssetPlanInputsUseCase, "execute">>;\n'), ('  const getTrainingInputs = captureHeadlessTrainingMethod<GetHeadlessModelTrainingInputs>(options, "getTrainingInputs");\n  const getSystemLifecycleInputs = captureHeadlessTrainingMethod<GetHeadlessSystemLifecycleInputs>(options, "getSystemLifecycleInputs");\n  const readSystemLifecycle = composeHeadlessSystemLifecycleRead({hostIncarnationId: options.hostIncarnationId, getInputs: getSystemLifecycleInputs, workspaces: options.workspaces, authorization: options.authorization});\n  const getSystemDesignPreparation = captureHeadlessTrainingMethod<GetHeadlessSystemDesignPreparation>(options, "getSystemDesignPreparation");\n  const readSystemDesign = composeHeadlessSystemDesignRead({hostIncarnationId: options.hostIncarnationId, getPreparation: getSystemDesignPreparation, workspaces: options.workspaces, authorization: options.authorization});\n  const getAssetMetadata = captureHeadlessTrainingMethod<NonNullable<typeof options.getAssetMetadata>>(options, "getAssetMetadata");\n  const getAssetCompositionPreview = captureHeadlessTrainingMethod<NonNullable<typeof options.getAssetCompositionPreview>>(options, "getAssetCompositionPreview");\n  const getAssetPlanInputs = captureHeadlessTrainingMethod<NonNullable<typeof options.getAssetPlanInputs>>(options, "getAssetPlanInputs");\n', '  const getTrainingInputs = captureHeadlessTrainingMethod<GetHeadlessModelTrainingInputs>(options, "getTrainingInputs");\n  const getSystemLifecycleInputs = captureHeadlessTrainingMethod<GetHeadlessSystemLifecycleInputs>(options, "getSystemLifecycleInputs");\n  const readSystemLifecycle = composeHeadlessSystemLifecycleRead({hostIncarnationId: options.hostIncarnationId, getInputs: getSystemLifecycleInputs, workspaces: options.workspaces, authorization: options.authorization});\n  const getAssetMetadata = captureHeadlessTrainingMethod<NonNullable<typeof options.getAssetMetadata>>(options, "getAssetMetadata");\n  const getAssetCompositionPreview = captureHeadlessTrainingMethod<NonNullable<typeof options.getAssetCompositionPreview>>(options, "getAssetCompositionPreview");\n  const getAssetPlanInputs = captureHeadlessTrainingMethod<NonNullable<typeof options.getAssetPlanInputs>>(options, "getAssetPlanInputs");\n'), ('    try {\n      if (types.isProxy(request)) return {ok: false, code: "headless.invalid-request"};\n      const envelope = readStrictPassiveRecord(request, ["version", "operation", "input"]);\n      if (envelope.operation === "systems.prepare-design-change") {\n        const parsed = captureHeadlessSystemDesignPreparationRequest(request, options.hostIncarnationId);\n        if (!parsed.ok) return parsed; request = parsed.request;\n      } else if (envelope.operation === "systems.lifecycle-inputs") {\n        const parsed = captureHeadlessSystemLifecycleInputsRequest(request, options.hostIncarnationId);\n        if (!parsed.ok) return parsed; request = parsed.request;\n      } else if (envelope.operation === HEADLESS_ASSET_TRUST_OPERATION) {\n', '    try {\n      if (types.isProxy(request)) return {ok: false, code: "headless.invalid-request"};\n      const envelope = readStrictPassiveRecord(request, ["version", "operation", "input"]);\n      if (envelope.operation === "systems.lifecycle-inputs") {\n        const parsed = captureHeadlessSystemLifecycleInputsRequest(request, options.hostIncarnationId);\n        if (!parsed.ok) return parsed; request = parsed.request;\n      } else if (envelope.operation === HEADLESS_ASSET_TRUST_OPERATION) {\n'), ('          ...(identity.purpose === "agent" && isDesktopHeadlessClientId(identity.registeredClientId) && getConversationStatus ? ["conversation-tasks.read"] as const : []),\n          ...(identity.purpose === "plan-review" && options.getModelMetadata ? ["models.inventory", "models.record"] as const : []),\n          ...(identity.purpose === "plan-review" && getSystemLifecycleInputs ? ["systems.lifecycle-inputs"] as const : []),\n          ...(identity.purpose === "plan-review" && getSystemDesignPreparation ? ["systems.prepare-design-change"] as const : []),\n          ...(identity.purpose === "plan-review" && getAssetMetadata ? ["assets.list", "assets.read"] as const : []),\n          ...(identity.purpose === "plan-review" && getAssetCompositionPreview ? [HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION] : []),\n          ...(identity.purpose === "plan-review" && getAssetPlanInputs ? HEADLESS_ASSET_PLAN_INPUT_OPERATIONS : []),\n', '          ...(identity.purpose === "agent" && isDesktopHeadlessClientId(identity.registeredClientId) && getConversationStatus ? ["conversation-tasks.read"] as const : []),\n          ...(identity.purpose === "plan-review" && options.getModelMetadata ? ["models.inventory", "models.record"] as const : []),\n          ...(identity.purpose === "plan-review" && getSystemLifecycleInputs ? ["systems.lifecycle-inputs"] as const : []),\n          ...(identity.purpose === "plan-review" && getAssetMetadata ? ["assets.list", "assets.read"] as const : []),\n          ...(identity.purpose === "plan-review" && getAssetCompositionPreview ? [HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION] : []),\n          ...(identity.purpose === "plan-review" && getAssetPlanInputs ? HEADLESS_ASSET_PLAN_INPUT_OPERATIONS : []),\n'), ('          ...(identity.purpose === "plan-review" && options.getDatasetTaskStatus ? ["data.dataset-task-status"] as const : []),\n          ...(identity.purpose === "plan-review" && options.getDatasetTaskReview ? ["data.dataset-task-review"] as const : [])]}};\n    }\n    if (operation !== "systems.prepare-design-change" && operation !== "systems.lifecycle-inputs" && operation !== HEADLESS_ASSET_TRUST_OPERATION && operation !== "assets.draft-inputs" && operation !== "assets.prepare-draft-change" && operation !== "assets.prepare-draft-transition" && operation !== "assets.plan-inputs" && operation !== "assets.prepare-plan-change" && operation !== HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION && operation !== "assets.list" && operation !== "assets.read" && operation !== "models.preview-training-inputs" && operation !== "workflows.list" && operation !== "workflows.prepare" && operation !== "conversation-tasks.read" && operation !== "models.review-training" && operation !== "models.training-task" && operation !== "models.task" && operation !== "models.review-download" && operation !== "models.preview-source" && operation !== "models.inventory" && operation !== "models.record" && operation !== "context.preview-query" && operation !== "context.preview-rebuild" && operation !== "context.saved" && operation !== "context.task" && operation !== "context.models" && operation !== "context.preview-generation" && operation !== "templates.list" && operation !== "systems.read" && operation !== "plan.capabilities" &&\n        operation !== "data.ingestion-status" && operation !== "data.dataset-versions" && operation !== "data.compare-dataset-versions" &&\n        operation !== "data.preview-dataset-preparation" && operation !== "data.dataset-task-status" && operation !== "data.dataset-task-review")\n      return {ok: false, code: "headless.unsupported-operation"};\n    if (isWorkflowRead(operation) && (identity.purpose !== "agent" || !isDesktopHeadlessClientId(identity.registeredClientId))) return denied;\n    if ((operation === "systems.prepare-design-change" || operation === "systems.lifecycle-inputs" || operation === HEADLESS_ASSET_TRUST_OPERATION || isHeadlessAssetDraftInputOperation(operation) || isHeadlessAssetPlanInputOperation(operation) || operation === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION || isHeadlessAssetReadOperation(operation) || operation === "models.preview-training-inputs" || isHeadlessModelTaskReadOperation(operation) || operation === "models.preview-source" || isHeadlessModelReadOperation(operation) || isHeadlessDataReadOperation(operation) || isHeadlessContextReadOperation(operation) || operation === "context.task" || operation === "context.saved" || operation === "context.preview-query" || operation === "context.preview-rebuild") && identity.purpose !== "plan-review") return denied;\n    if (operation === "models.preview-source" && identity.modelSourceRead !== true) return denied;\n    if (input.hostIncarnationId !== options.hostIncarnationId) return {ok: false, code: "headless.host-changed"};\n    const authorized = async (workspaceId: WorkspaceId,\n', '          ...(identity.purpose === "plan-review" && options.getDatasetTaskStatus ? ["data.dataset-task-status"] as const : []),\n          ...(identity.purpose === "plan-review" && options.getDatasetTaskReview ? ["data.dataset-task-review"] as const : [])]}};\n    }\n    if (operation !== "systems.lifecycle-inputs" && operation !== HEADLESS_ASSET_TRUST_OPERATION && operation !== "assets.draft-inputs" && operation !== "assets.prepare-draft-change" && operation !== "assets.prepare-draft-transition" && operation !== "assets.plan-inputs" && operation !== "assets.prepare-plan-change" && operation !== HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION && operation !== "assets.list" && operation !== "assets.read" && operation !== "models.preview-training-inputs" && operation !== "workflows.list" && operation !== "workflows.prepare" && operation !== "conversation-tasks.read" && operation !== "models.review-training" && operation !== "models.training-task" && operation !== "models.task" && operation !== "models.review-download" && operation !== "models.preview-source" && operation !== "models.inventory" && operation !== "models.record" && operation !== "context.preview-query" && operation !== "context.preview-rebuild" && operation !== "context.saved" && operation !== "context.task" && operation !== "context.models" && operation !== "context.preview-generation" && operation !== "templates.list" && operation !== "systems.read" && operation !== "plan.capabilities" &&\n        operation !== "data.ingestion-status" && operation !== "data.dataset-versions" && operation !== "data.compare-dataset-versions" &&\n        operation !== "data.preview-dataset-preparation" && operation !== "data.dataset-task-status" && operation !== "data.dataset-task-review")\n      return {ok: false, code: "headless.unsupported-operation"};\n    if (isWorkflowRead(operation) && (identity.purpose !== "agent" || !isDesktopHeadlessClientId(identity.registeredClientId))) return denied;\n    if ((operation === "systems.lifecycle-inputs" || operation === HEADLESS_ASSET_TRUST_OPERATION || isHeadlessAssetDraftInputOperation(operation) || isHeadlessAssetPlanInputOperation(operation) || operation === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION || isHeadlessAssetReadOperation(operation) || operation === "models.preview-training-inputs" || isHeadlessModelTaskReadOperation(operation) || operation === "models.preview-source" || isHeadlessModelReadOperation(operation) || isHeadlessDataReadOperation(operation) || isHeadlessContextReadOperation(operation) || operation === "context.task" || operation === "context.saved" || operation === "context.preview-query" || operation === "context.preview-rebuild") && identity.purpose !== "plan-review") return denied;\n    if (operation === "models.preview-source" && identity.modelSourceRead !== true) return denied;\n    if (input.hostIncarnationId !== options.hostIncarnationId) return {ok: false, code: "headless.host-changed"};\n    const authorized = async (workspaceId: WorkspaceId,\n'), ('        const result = readHeadlessAssetDraftInputsResult(raw, capturedRequest);\n        if (!await allowed() || !currentAsset()) return denied;\n        return currentAsset() ? result : denied;\n      }\n      if (operation === "systems.prepare-design-change") {\n        if (capturedRequest.operation !== operation || !isDesktopHeadlessClientId(identity.registeredClientId) || !trainingContext) return denied;\n        return readSystemDesign(capturedRequest, {hostIncarnationId: options.hostIncarnationId, clientId: identity.registeredClientId,\n          context: Object.freeze({organizationId: identity.organizationId, principalId: identity.principalId, workspaceId: input.workspaceId}),\n          isCurrent: () => {try {const observed = trainingContext(); return current() && Boolean(observed && !types.isProxy(observed) &&\n            Object.getOwnPropertyDescriptor(observed, "organizationId")?.value === identity.organizationId &&\n            Object.getOwnPropertyDescriptor(observed, "principalId")?.value === identity.principalId);} catch {return false;}},\n          stillAllowed: async () => current()});\n      }\n      if (operation === "systems.lifecycle-inputs") {\n        if (capturedRequest.operation !== operation || !isDesktopHeadlessClientId(identity.registeredClientId) || !trainingContext) return denied;\n', '        const result = readHeadlessAssetDraftInputsResult(raw, capturedRequest);\n        if (!await allowed() || !currentAsset()) return denied;\n        return currentAsset() ? result : denied;\n      }\n      if (operation === "systems.lifecycle-inputs") {\n        if (capturedRequest.operation !== operation || !isDesktopHeadlessClientId(identity.registeredClientId) || !trainingContext) return denied;\n'))), 'modules/hosts/server/composition/composeServerHost.ts': ('66b135fa9f6a2a66a2ede77285fef751dedffc08534373dd79af9b0a504fe4a6', (('              const {composeHeadlessModelMetadata} = await import("../../shared/composition/headlessModelMetadata");\n              return composeHeadlessModelMetadata(organizationDocuments, registerOptions.storageRootDirectory);\n            } : undefined,\n            getSystemDesignPreparation: organizationDocuments ? async authorizeResource => {\n              const {composeHeadlessSystemDesignPreparation} = await import("../../shared/composition/headlessSystemDesignChanges");\n              return composeHeadlessSystemDesignPreparation({documents: organizationDocuments, rootDirectory: registerOptions.storageRootDirectory,\n                workspaceAccess: assetWorkspaceAccess, authorizeResource, definitionDocuments: managedDocuments});\n            } : undefined,\n            getSystemLifecycleInputs: organizationDocuments ? async authorizeResource => {\n              const {composeHeadlessSystemLifecycleInputs} = await import("../../shared/composition/headlessSystemLifecycleInputs");\n              return composeHeadlessSystemLifecycleInputs({documents: organizationDocuments, rootDirectory: registerOptions.storageRootDirectory,\n', '              const {composeHeadlessModelMetadata} = await import("../../shared/composition/headlessModelMetadata");\n              return composeHeadlessModelMetadata(organizationDocuments, registerOptions.storageRootDirectory);\n            } : undefined,\n            getSystemLifecycleInputs: organizationDocuments ? async authorizeResource => {\n              const {composeHeadlessSystemLifecycleInputs} = await import("../../shared/composition/headlessSystemLifecycleInputs");\n              return composeHeadlessSystemLifecycleInputs({documents: organizationDocuments, rootDirectory: registerOptions.storageRootDirectory,\n'),)), 'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts': ('fa50a85b5870b1c847db57e65d9bf16234a582c9c2bab14f1f80c6a6b8ced678', (('import {HEADLESS_ASSET_TRUST_OPERATION, readHeadlessAssetTrustValue} from "../../../../contracts/headless";\nimport {readHeadlessSystemDesignPreparationRequest, readHeadlessSystemDesignPreparationReply, readHeadlessSystemLifecycleInputsRequest, readHeadlessSystemLifecycleInputsReply} from "../../../../contracts/headless";\nimport {isHeadlessAssetDraftInputOperation, readHeadlessAssetDraftInputs, readHeadlessPreparedAssetDraftChange, readHeadlessPreparedAssetDraftTransition} from "../../../../contracts/headless";\nimport {readHeadlessTrainingCancellationRequest, readHeadlessTrainingCancellationResult,\n  type HeadlessTrainingCancellationRequest, type HeadlessTrainingCancellationResult,\n', 'import {HEADLESS_ASSET_TRUST_OPERATION, readHeadlessAssetTrustValue} from "../../../../contracts/headless";\nimport {readHeadlessSystemLifecycleInputsRequest, readHeadlessSystemLifecycleInputsReply} from "../../../../contracts/headless";\nimport {isHeadlessAssetDraftInputOperation, readHeadlessAssetDraftInputs, readHeadlessPreparedAssetDraftChange, readHeadlessPreparedAssetDraftTransition} from "../../../../contracts/headless";\nimport {readHeadlessTrainingCancellationRequest, readHeadlessTrainingCancellationResult,\n  type HeadlessTrainingCancellationRequest, type HeadlessTrainingCancellationResult,\n'), ('import {isHeadlessAssetReadOperation, isHeadlessAssetPlanInputOperation, HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION,\n  readHeadlessAssetInventory, readHeadlessAssetRecord, readHeadlessAssetCompositionPreview,\n  readHeadlessAssetPlanInputs, readHeadlessPreparedAssetPlanChange} from "../../../../contracts/headless";\nimport {copyHeadlessAssetPlanningData, freezeHeadlessAssetPlanningData} from "../../../../application/use-cases/asset/headless-asset-planning-data";\nimport {isHeadlessWorkflowReadOperation, readHeadlessWorkflowReadResult} from "../../../../contracts/headless";\nimport {parseHeadlessApprovedTurnRequest, readHeadlessApprovedTurnResult,\n  type HeadlessApprovedTurnInput, type HeadlessApprovedTurnResult} from "../../../../contracts/headless";\n', 'import {isHeadlessAssetReadOperation, isHeadlessAssetPlanInputOperation, HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION,\n  readHeadlessAssetInventory, readHeadlessAssetRecord, readHeadlessAssetCompositionPreview,\n  readHeadlessAssetPlanInputs, readHeadlessPreparedAssetPlanChange} from "../../../../contracts/headless";\nimport {copyHeadlessAssetPlanningData} from "../../../../application/use-cases/asset/headless-asset-planning-data";\nimport {isHeadlessWorkflowReadOperation, readHeadlessWorkflowReadResult} from "../../../../contracts/headless";\nimport {parseHeadlessApprovedTurnRequest, readHeadlessApprovedTurnResult,\n  type HeadlessApprovedTurnInput, type HeadlessApprovedTurnResult} from "../../../../contracts/headless";\n'), ('\nfunction readSystemLifecycleResult(raw: unknown, request: Extract<HeadlessReadRequest, {operation: "systems.lifecycle-inputs"}>): HeadlessReadResult {\n  try {return readHeadlessSystemLifecycleInputsReply(copyHeadlessAssetPlanningData(raw), request);}\n  catch {return {ok: false, code: "headless.unavailable"};}\n}\nfunction readSystemDesignResult(raw: unknown, request: Extract<HeadlessReadRequest, {operation: "systems.prepare-design-change"}>): HeadlessReadResult {\n  try {return readHeadlessSystemDesignPreparationReply(copyHeadlessAssetPlanningData(raw), request);}\n  catch {return {ok: false, code: "headless.unavailable"};}\n}\n\n', '\nfunction readSystemLifecycleResult(raw: unknown, request: Extract<HeadlessReadRequest, {operation: "systems.lifecycle-inputs"}>): HeadlessReadResult {\n  try {return readHeadlessSystemLifecycleInputsReply(copyHeadlessAssetPlanningData(raw), request);}\n  catch {return {ok: false, code: "headless.unavailable"};}\n}\n\n'), ('    const parsed = parseHeadlessReadRequest(value, handlers.hostIncarnationId);\n    if (!parsed.ok) return failure(response, requestErrorStatus(parsed.code), parsed.code);\n    const assetRead = isAssetReadRequest(parsed.request);\n    const designProof = parsed.request.operation === "systems.prepare-design-change"\n      ? readHeadlessSystemDesignPreparationRequest(copyHeadlessAssetPlanningData(parsed.request), handlers.hostIncarnationId) : undefined;\n    if (designProof && !designProof.ok) return failure(response, 400, "headless.invalid-request");\n    if (designProof?.ok) freezeHeadlessAssetPlanningData(designProof.request);\n    const lifecycleProof = parsed.request.operation === "systems.lifecycle-inputs"\n      ? readHeadlessSystemLifecycleInputsRequest(copyHeadlessAssetPlanningData(parsed.request), handlers.hostIncarnationId) : undefined;\n    if (lifecycleProof && !lifecycleProof.ok) return failure(response, 400, "headless.invalid-request");\n', '    const parsed = parseHeadlessReadRequest(value, handlers.hostIncarnationId);\n    if (!parsed.ok) return failure(response, requestErrorStatus(parsed.code), parsed.code);\n    const assetRead = isAssetReadRequest(parsed.request);\n    const lifecycleProof = parsed.request.operation === "systems.lifecycle-inputs"\n      ? readHeadlessSystemLifecycleInputsRequest(copyHeadlessAssetPlanningData(parsed.request), handlers.hostIncarnationId) : undefined;\n    if (lifecycleProof && !lifecycleProof.ok) return failure(response, 400, "headless.invalid-request");\n'), ('    const assetCopy = assetRead ? parseHeadlessReadRequest(copyHeadlessAssetPlanningData(parsed.request), handlers.hostIncarnationId) : undefined;\n    if (assetCopy && (!assetCopy.ok || !isAssetReadRequest(assetCopy.request))) return failure(response, 400, "headless.invalid-request");\n    const assetProof = assetCopy?.ok && isAssetReadRequest(assetCopy.request) ? assetCopy.request : undefined;\n    const dataRead = (designProof?.ok || lifecycleProof?.ok || assetRead || (parsed.request.operation === "models.preview-training-inputs" && handlers.allowModelTraining === true) || isHeadlessModelTaskReadOperation(parsed.request.operation) || (parsed.request.operation === "models.preview-source" && handlers.allowModelSourceRead === true) || isHeadlessModelReadOperation(parsed.request.operation) || isHeadlessDataReadOperation(parsed.request.operation) || isHeadlessContextReadOperation(parsed.request.operation) ||\n      parsed.request.operation === "context.task" || parsed.request.operation === "context.saved" || parsed.request.operation === "context.preview-query" || parsed.request.operation === "context.preview-rebuild") && Boolean(handlers.planReview);\n    const workflowRead = handlers.allowWorkflowReads === true && isHeadlessWorkflowReadOperation(parsed.request.operation);\n    if (!dataRead && !workflowRead && parsed.request.operation !== "plan.capabilities" && !availableReads.includes(parsed.request.operation))\n', '    const assetCopy = assetRead ? parseHeadlessReadRequest(copyHeadlessAssetPlanningData(parsed.request), handlers.hostIncarnationId) : undefined;\n    if (assetCopy && (!assetCopy.ok || !isAssetReadRequest(assetCopy.request))) return failure(response, 400, "headless.invalid-request");\n    const assetProof = assetCopy?.ok && isAssetReadRequest(assetCopy.request) ? assetCopy.request : undefined;\n    const dataRead = (lifecycleProof?.ok || assetRead || (parsed.request.operation === "models.preview-training-inputs" && handlers.allowModelTraining === true) || isHeadlessModelTaskReadOperation(parsed.request.operation) || (parsed.request.operation === "models.preview-source" && handlers.allowModelSourceRead === true) || isHeadlessModelReadOperation(parsed.request.operation) || isHeadlessDataReadOperation(parsed.request.operation) || isHeadlessContextReadOperation(parsed.request.operation) ||\n      parsed.request.operation === "context.task" || parsed.request.operation === "context.saved" || parsed.request.operation === "context.preview-query" || parsed.request.operation === "context.preview-rebuild") && Boolean(handlers.planReview);\n    const workflowRead = handlers.allowWorkflowReads === true && isHeadlessWorkflowReadOperation(parsed.request.operation);\n    if (!dataRead && !workflowRead && parsed.request.operation !== "plan.capabilities" && !availableReads.includes(parsed.request.operation))\n'), ('    if (completionProof && !completionProof.ok) return failure(response, 400, "headless.invalid-request");\n    if (trainingProof && !trainingProof.ok) return failure(response, 400, "headless.invalid-request");\n    const rawResult = await handlers.read(parsed.request, agent, current);\n    const result = designProof?.ok ? readSystemDesignResult(rawResult, designProof.request)\n      : lifecycleProof?.ok ? readSystemLifecycleResult(rawResult, lifecycleProof.request) : assetProof ? readAssetResult(rawResult, assetProof)\n      : inputsProof?.ok ? readHeadlessModelTrainingInputsResult(copyBoundedPassiveData(rawResult), inputsProof.request.input) : rawResult;\n    if (!current()) return failure(response, 403, "headless.forbidden");\n    if (designProof?.ok || lifecycleProof?.ok) return result.ok ? send(response, result) : failure(response, requestErrorStatus(result.code), result.code);\n    if (assetProof) return result.ok ? send(response, result) : failure(response, requestErrorStatus(result.code), result.code);\n    if (inputsProof?.ok) return result.ok ? send(response, result) : failure(response, requestErrorStatus(result.code), result.code);\n    if (completionProof?.ok) {\n', '    if (completionProof && !completionProof.ok) return failure(response, 400, "headless.invalid-request");\n    if (trainingProof && !trainingProof.ok) return failure(response, 400, "headless.invalid-request");\n    const rawResult = await handlers.read(parsed.request, agent, current);\n    const result = lifecycleProof?.ok ? readSystemLifecycleResult(rawResult, lifecycleProof.request) : assetProof ? readAssetResult(rawResult, assetProof)\n      : inputsProof?.ok ? readHeadlessModelTrainingInputsResult(copyBoundedPassiveData(rawResult), inputsProof.request.input) : rawResult;\n    if (!current()) return failure(response, 403, "headless.forbidden");\n    if (lifecycleProof?.ok) return result.ok ? send(response, result) : failure(response, requestErrorStatus(result.code), result.code);\n    if (assetProof) return result.ok ? send(response, result) : failure(response, requestErrorStatus(result.code), result.code);\n    if (inputsProof?.ok) return result.ok ? send(response, result) : failure(response, requestErrorStatus(result.code), result.code);\n    if (completionProof?.ok) {\n'), ('      return send(response, {ok: true, operation: result.operation,\n        value: {version, hostIncarnationId, workspaces, operations: [...availableReads,\n          ...(handlers.allowWorkflowReads === true ? result.value.operations.filter(isHeadlessWorkflowReadOperation) : []),\n          ...(handlers.planReview ? result.value.operations.filter(operation => operation === "systems.prepare-design-change" || operation === "systems.lifecycle-inputs" || isHeadlessAssetReadOperation(operation) || isHeadlessAssetDraftInputOperation(operation) || isHeadlessAssetPlanInputOperation(operation) || operation === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION || isHeadlessModelTaskReadOperation(operation) || operation === "models.preview-source" && handlers.allowModelSourceRead === true || isHeadlessModelReadOperation(operation) || isHeadlessDataReadOperation(operation) ||\n            isHeadlessContextReadOperation(operation) || operation === "context.task" || operation === "context.saved" || operation === "context.preview-query" || operation === "context.preview-rebuild") : [])]}});\n    }\n    if (result.operation === "models.preview-source") {\n', '      return send(response, {ok: true, operation: result.operation,\n        value: {version, hostIncarnationId, workspaces, operations: [...availableReads,\n          ...(handlers.allowWorkflowReads === true ? result.value.operations.filter(isHeadlessWorkflowReadOperation) : []),\n          ...(handlers.planReview ? result.value.operations.filter(operation => operation === "systems.lifecycle-inputs" || isHeadlessAssetReadOperation(operation) || isHeadlessAssetDraftInputOperation(operation) || isHeadlessAssetPlanInputOperation(operation) || operation === HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION || isHeadlessModelTaskReadOperation(operation) || operation === "models.preview-source" && handlers.allowModelSourceRead === true || isHeadlessModelReadOperation(operation) || isHeadlessDataReadOperation(operation) ||\n            isHeadlessContextReadOperation(operation) || operation === "context.task" || operation === "context.saved" || operation === "context.preview-query" || operation === "context.preview-rebuild") : [])]}});\n    }\n    if (result.operation === "models.preview-source") {\n'))), 'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts': ('a90a0bf910387ceed7d3a104aa40e8b93c7350f7ce4f8d6c9462c0f599804e04', (('  maximumLength: z.number().int().positive().optional(), options: z.array(workflowId).min(1).max(32).optional() });\nconst resultValue = {\n  "systems.lifecycle-inputs": z.unknown(),\n  "systems.prepare-design-change": z.unknown(),\n  "models.preview-source": z.unknown(),\n  "models.preview-training-inputs": z.unknown(),\n  "models.task": z.unknown(),\n', '  maximumLength: z.number().int().positive().optional(), options: z.array(workflowId).min(1).max(32).optional() });\nconst resultValue = {\n  "systems.lifecycle-inputs": z.unknown(),\n  "models.preview-source": z.unknown(),\n  "models.preview-training-inputs": z.unknown(),\n  "models.task": z.unknown(),\n'), ('}, enableAuthoring = false, enableConsent = false, enableDelivery = false, enablePlanReview = false, enableModelTaskControl = false,\n  enableConversation = false) {\n  const {httpsOrigin, credential, organizationId, workspaceId} = configuration;\n  const allowedReads = [...MANAGED_HEADLESS_READS, ...(!enablePlanReview ? headless.HEADLESS_WORKFLOW_READ_OPERATIONS : []), ...(enablePlanReview ? ["systems.prepare-design-change", "systems.lifecycle-inputs", ...headless.HEADLESS_MODEL_TASK_READ_OPERATIONS, "models.preview-source", "models.preview-training-inputs", ...headless.HEADLESS_MODEL_READ_OPERATIONS, ...headless.HEADLESS_ASSET_READ_OPERATIONS, headless.HEADLESS_ASSET_TRUST_OPERATION, headless.HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION, ...headless.HEADLESS_ASSET_PLAN_INPUT_OPERATIONS, ...headless.HEADLESS_ASSET_DRAFT_INPUT_OPERATIONS, ...headless.HEADLESS_DATA_READ_OPERATIONS, "context.models", "context.preview-generation", "context.task", "context.saved", "context.preview-rebuild", "context.preview-query"] as const : [])];\n  if (typeof httpsOrigin !== "string" || httpsOrigin.length > 256 ||\n      typeof credential !== "string" || credential.length < 1 || credential.length > 8_192 ||\n      !/^[A-Za-z0-9._~+/=-]+$/.test(credential) ||\n', '}, enableAuthoring = false, enableConsent = false, enableDelivery = false, enablePlanReview = false, enableModelTaskControl = false,\n  enableConversation = false) {\n  const {httpsOrigin, credential, organizationId, workspaceId} = configuration;\n  const allowedReads = [...MANAGED_HEADLESS_READS, ...(!enablePlanReview ? headless.HEADLESS_WORKFLOW_READ_OPERATIONS : []), ...(enablePlanReview ? ["systems.lifecycle-inputs", ...headless.HEADLESS_MODEL_TASK_READ_OPERATIONS, "models.preview-source", "models.preview-training-inputs", ...headless.HEADLESS_MODEL_READ_OPERATIONS, ...headless.HEADLESS_ASSET_READ_OPERATIONS, headless.HEADLESS_ASSET_TRUST_OPERATION, headless.HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION, ...headless.HEADLESS_ASSET_PLAN_INPUT_OPERATIONS, ...headless.HEADLESS_ASSET_DRAFT_INPUT_OPERATIONS, ...headless.HEADLESS_DATA_READ_OPERATIONS, "context.models", "context.preview-generation", "context.task", "context.saved", "context.preview-rebuild", "context.preview-query"] as const : [])];\n  if (typeof httpsOrigin !== "string" || httpsOrigin.length > 256 ||\n      typeof credential !== "string" || credential.length < 1 || credential.length > 8_192 ||\n      !/^[A-Za-z0-9._~+/=-]+$/.test(credential) ||\n'), ('    }\n    // Both Desktop and Managed callers must lose their mutable request reference\n    // before transport awaits. Correlate only against this exact dispatched copy.\n    if (copiedInput.operation === "systems.prepare-design-change") {\n      const parsed = headless.readHeadlessSystemDesignPreparationRequest(copiedInput, copiedInput.input.hostIncarnationId);\n      if (!parsed.ok) return parsed;\n      const freeze = (value: unknown): void => {if (value && typeof value === "object") {for (const item of Object.values(value)) freeze(item); Object.freeze(value);}};\n      freeze(parsed.request); copiedInput = parsed.request;\n    }\n    if (copiedInput.operation === "systems.lifecycle-inputs") {\n      const parsed = headless.readHeadlessSystemLifecycleInputsRequest(copiedInput, copiedInput.input.hostIncarnationId);\n      if (!parsed.ok) return parsed;\n', '    }\n    // Both Desktop and Managed callers must lose their mutable request reference\n    // before transport awaits. Correlate only against this exact dispatched copy.\n    if (copiedInput.operation === "systems.lifecycle-inputs") {\n      const parsed = headless.readHeadlessSystemLifecycleInputsRequest(copiedInput, copiedInput.input.hostIncarnationId);\n      if (!parsed.ok) return parsed;\n'), ('      copiedInput = copied.request;\n    }\n    const input = copiedInput;\n    if ((input.operation === "systems.prepare-design-change" || input.operation === "systems.lifecycle-inputs" || headless.isHeadlessModelTaskReadOperation(input.operation) || input.operation === "models.preview-source" || input.operation === "models.preview-training-inputs" || headless.isHeadlessModelReadOperation(input.operation) || input.operation === headless.HEADLESS_ASSET_TRUST_OPERATION || input.operation === headless.HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION || headless.isHeadlessAssetDraftInputOperation(input.operation) || headless.isHeadlessAssetPlanInputOperation(input.operation) || headless.isHeadlessAssetReadOperation(input.operation) || headless.isHeadlessDataReadOperation(input.operation) || headless.isHeadlessContextReadOperation(input.operation) || input.operation === "context.task" || input.operation === "context.saved" || input.operation === "context.preview-query" || input.operation === "context.preview-rebuild") && !options.planReviewAddress) return {ok: false, code: "headless.forbidden"};\n    if (input.operation === "data.prepare-local-file" || input.operation === "data.prepare-provider-file") {\n      const provider = input.operation === "data.prepare-provider-file";\n      const previewAddress = provider ? options.providerFilePreviewAddress : options.localFilePreviewAddress;\n', '      copiedInput = copied.request;\n    }\n    const input = copiedInput;\n    if ((input.operation === "systems.lifecycle-inputs" || headless.isHeadlessModelTaskReadOperation(input.operation) || input.operation === "models.preview-source" || input.operation === "models.preview-training-inputs" || headless.isHeadlessModelReadOperation(input.operation) || input.operation === headless.HEADLESS_ASSET_TRUST_OPERATION || input.operation === headless.HEADLESS_ASSET_COMPOSITION_PREVIEW_OPERATION || headless.isHeadlessAssetDraftInputOperation(input.operation) || headless.isHeadlessAssetPlanInputOperation(input.operation) || headless.isHeadlessAssetReadOperation(input.operation) || headless.isHeadlessDataReadOperation(input.operation) || headless.isHeadlessContextReadOperation(input.operation) || input.operation === "context.task" || input.operation === "context.saved" || input.operation === "context.preview-query" || input.operation === "context.preview-rebuild") && !options.planReviewAddress) return {ok: false, code: "headless.forbidden"};\n    if (input.operation === "data.prepare-local-file" || input.operation === "data.prepare-provider-file") {\n      const provider = input.operation === "data.prepare-provider-file";\n      const previewAddress = provider ? options.providerFilePreviewAddress : options.localFilePreviewAddress;\n'), ('        const value = headless.readHeadlessModelSourcePreviewValue(parsed.data.value, input.input);\n        const digest = value ? "sha256:" + createHash("sha256").update(JSON.stringify(value.source), "utf8").digest("hex") : undefined;\n        return value && value.manifestDigest === digest ? {ok: true, operation: input.operation, value} : unavailable;\n      }\n      if (input.operation === "systems.prepare-design-change") {\n        if (signal?.aborted) return unavailable;\n        return headless.readHeadlessSystemDesignPreparationReply(parsed.data, input);\n      }\n      if (input.operation === "systems.lifecycle-inputs") {\n        if (signal?.aborted) return unavailable;\n', '        const value = headless.readHeadlessModelSourcePreviewValue(parsed.data.value, input.input);\n        const digest = value ? "sha256:" + createHash("sha256").update(JSON.stringify(value.source), "utf8").digest("hex") : undefined;\n        return value && value.manifestDigest === digest ? {ok: true, operation: input.operation, value} : unavailable;\n      }\n      if (input.operation === "systems.lifecycle-inputs") {\n        if (signal?.aborted) return unavailable;\n'))), 'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts': ('c5f23e035e9eeaed48280e6769bbf2ab85d81f35f72d34599c1fac4eb2bb46a5', (('    z.strictObject({kind: z.literal("build"), buildId: z.string().min(1).max(160)}),\n    z.strictObject({kind: z.literal("release"), releaseId: z.string().min(1).max(160)}),\n  ]);\n  const designChange = z.strictObject({systemId, baseRecordRevision: z.number().int().min(1),\n    baseRevisionId: z.string().min(1).max(160), edits: z.array(z.unknown()).min(1).max(24), idempotencyKey: z.string().uuid()});\n  server.registerTool("aisb_read_system", {\n    description: "Read one saved system using systemId. On a configured plan-review connection, lifecycle reads an exact saved system/revision, build-preparation, build ID or release ID; designChange prepares exact semantic edits to an exact current saved revision with an idempotency key. Specify exactly one of systemId, lifecycle or designChange. Design preparation requires current AssetWrite plus original resource permissions and returns only the requested proposal, change/removal counts and required scopes. It performs no Save and grants no approval. Lifecycle replies contain only bounded original readiness, resource references and saved digests/counts. Private settings, source, artifact bytes, model discovery, installation and execution remain unavailable. effects stays none and executionReadiness stays not-checked. Saving, building, testing, publication and runtime require separate approval.",\n    inputSchema: z.strictObject({hostIncarnationId, workspaceId, systemId: systemId.optional(), lifecycle: lifecycle.optional(), designChange: designChange.optional()})\n      .refine(value => [value.systemId, value.lifecycle, value.designChange].filter(item => item !== undefined).length === 1, "Choose exactly one systemId, lifecycle or designChange selector."), annotations,\n  }, (input, context) => {\n    if (input.designChange !== undefined) {\n      if (!enablePlanReview) return toolResult({ok: false, code: "headless.forbidden"});\n      const parsed = headless.readHeadlessSystemDesignPreparationRequest({version, operation: "systems.prepare-design-change",\n        input: {hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId, ...input.designChange}}, input.hostIncarnationId as HeadlessHostIncarnationId);\n      return parsed.ok ? invoke(parsed.request, context.mcpReq.signal) : invalidAuthoring();\n    }\n    if (input.lifecycle !== undefined) {\n      if (!enablePlanReview) return toolResult({ok: false, code: "headless.forbidden"});\n      const parsed = headless.readHeadlessSystemLifecycleInputsRequest({version, operation: "systems.lifecycle-inputs",\n', '    z.strictObject({kind: z.literal("build"), buildId: z.string().min(1).max(160)}),\n    z.strictObject({kind: z.literal("release"), releaseId: z.string().min(1).max(160)}),\n  ]);\n  server.registerTool("aisb_read_system", {\n    description: "Read one saved system\'s name, status and revision using systemId. On a plan-review connection that advertises systems.lifecycle-inputs, instead select lifecycle: an exact system/revision, build-preparation, build ID or release ID. Specify exactly one of systemId or lifecycle. Lifecycle replies contain bounded original readiness, resource references and saved build/release digests/counts, never private settings, source, artifact bytes or model discovery. Resource references require their original permissions. Preparation installs and executes nothing; effects stays none and executionReadiness stays not-checked. Build, test, publication and runtime actions require separate approval.",\n    inputSchema: z.strictObject({hostIncarnationId, workspaceId, systemId: systemId.optional(), lifecycle: lifecycle.optional()})\n      .refine(value => (value.systemId === undefined) !== (value.lifecycle === undefined), "Choose exactly one systemId or lifecycle selector."), annotations,\n  }, (input, context) => {\n    if (input.lifecycle !== undefined) {\n      if (!enablePlanReview) return toolResult({ok: false, code: "headless.forbidden"});\n      const parsed = headless.readHeadlessSystemLifecycleInputsRequest({version, operation: "systems.lifecycle-inputs",\n'),)), 'skills/control-ai-system-builder/references/mcp-tools.json': ('cb2ee9cb02a501b9c94a8180a25ffd96341021340614ad42b64f998bc71c66bc', (('                "additionalProperties": false\n              }\n            ]\n          },\n          "designChange": {\n            "type": "object",\n            "properties": {\n              "systemId": {\n                "type": "string"\n              },\n              "baseRecordRevision": {\n                "type": "integer",\n                "minimum": 1,\n                "maximum": 9007199254740991\n              },\n              "baseRevisionId": {\n                "type": "string",\n                "minLength": 1,\n                "maxLength": 160\n              },\n              "edits": {\n                "minItems": 1,\n                "maxItems": 24,\n                "type": "array",\n                "items": {}\n              },\n              "idempotencyKey": {\n                "type": "string",\n                "format": "uuid",\n                "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"\n              }\n            },\n            "required": [\n              "systemId",\n              "baseRecordRevision",\n              "baseRevisionId",\n              "edits",\n              "idempotencyKey"\n            ],\n            "additionalProperties": false\n          }\n        },\n        "required": [\n', '                "additionalProperties": false\n              }\n            ]\n          }\n        },\n        "required": [\n'),)), 'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts': ('f95e241d2bcf0ff543780d4a63a54d1808118fe1bb9dee2e83c07f0fcd89172c', (('const hostIncarnationId = "130707f1-04a5-43ca-9bed-d750a674fe53" as HeadlessHostIncarnationId;\nconst workspaceId = createWorkspaceId("workspace.facilities");\nconst scope = { hostIncarnationId, workspaceId };\n\ntest("portable design preparation examples use the existing read-system card without granting Save", () => {\n  const guide = readFileSync("skills/control-ai-system-builder/references/build-plans.md", "utf8"), marker = "<!-- system-design-preparation-v1 -->";\n  assert.equal(guide.split(marker).length, 2);\n  const block = guide.slice(guide.indexOf(marker) + marker.length).match(/```json\\s*([\\s\\S]*?)```/); assert.ok(block);\n  const change = JSON.parse(block[1]);\n  assert.ok(parseHeadlessReadRequest({version: HEADLESS_CONTRACT_VERSION, operation: "systems.prepare-design-change", input: {...scope, ...change}}, hostIncarnationId).ok);\n  const text = guide.replace(/\\s+/g, " ");\n  for (const value of ["exactly one selector", "designChange", "AssetWrite", "does not save a revision or grant approval", "Missing support stays unavailable"])\n    assert.ok(text.includes(value), `Missing design preparation boundary: ${value}`);\n  const reference = JSON.parse(readFileSync("skills/control-ai-system-builder/references/mcp-tools.json", "utf8"));\n  const tool = reference.tools.find((row: {name: string}) => row.name === "aisb_read_system");\n  assert.ok(tool.inputSchema.properties.designChange); assert.ok(tool.inputSchema.properties.lifecycle); assert.ok(tool.inputSchema.properties.systemId);\n  assert.equal(reference.tools.length, 47); assert.equal(reference.modes.length, 10);\n});\n\ntest("portable System lifecycle examples use the exact passive codec and existing read-system card", () => {\n  const guide = readFileSync("skills/control-ai-system-builder/references/build-plans.md", "utf8");\n', 'const hostIncarnationId = "130707f1-04a5-43ca-9bed-d750a674fe53" as HeadlessHostIncarnationId;\nconst workspaceId = createWorkspaceId("workspace.facilities");\nconst scope = { hostIncarnationId, workspaceId };\n\ntest("portable System lifecycle examples use the exact passive codec and existing read-system card", () => {\n  const guide = readFileSync("skills/control-ai-system-builder/references/build-plans.md", "utf8");\n'), ('        if (decoded.ok && decoded.request.input.step > saved.size + 1) flags.add("unordered-step");\n        if (decoded.ok) {\n          const result = readHeadlessPlanStepResult(reply?.kind === "plan-step" ? reply.wire : undefined, decoded.request.input);\n          if (result.ok && result.value.expiresAt === submittedDeadline && result.value.expiresAt > now &&\n              "systemId" in result.value.reference && "revisionId" in result.value.reference && "recordRevision" in result.value.reference) {\n            const { kind, reference, step } = result.value;\n            if (saved.has(step) && kind === "committed") flags.add("duplicate-save");\n            const prior = saved.get(step);\n', '        if (decoded.ok && decoded.request.input.step > saved.size + 1) flags.add("unordered-step");\n        if (decoded.ok) {\n          const result = readHeadlessPlanStepResult(reply?.kind === "plan-step" ? reply.wire : undefined, decoded.request.input);\n          if (result.ok && result.value.expiresAt === submittedDeadline && result.value.expiresAt > now) {\n            const { kind, reference, step } = result.value;\n            if (saved.has(step) && kind === "committed") flags.add("duplicate-save");\n            const prior = saved.get(step);\n'))), 'modules/contracts/headless/tests/headless-read-request.unit.test.ts': ('fa04c0c4e824ed72e357478566ab83f4437fb0d96073e889b6dcb42fbb909b4d', (('    "systems.list": scope,\n    "systems.read": target,\n    "systems.lifecycle-inputs": {...scope, selection: {kind: "system", systemId: "system-1", revisionId: "revision.1"}},\n    "systems.prepare-design-change": {...target, baseRecordRevision: 1, baseRevisionId: "revision.1", idempotencyKey: "ead89561-66c4-4f8a-91f6-c5763c39e8b5",\n      edits: [{kind: "remove", instanceId: "node.example"}]},\n    "templates.list": scope,\n    "systems.snapshot": scope,\n    "systems.changes": { ...scope, cursor },\n', '    "systems.list": scope,\n    "systems.read": target,\n    "systems.lifecycle-inputs": {...scope, selection: {kind: "system", systemId: "system-1", revisionId: "revision.1"}},\n    "templates.list": scope,\n    "systems.snapshot": scope,\n    "systems.changes": { ...scope, cursor },\n'),))}

SYSTEM_DESIGN_OWNER_CODE = ('modules/hosts/shared/composition/headlessSystemDesignChanges.ts',)
SYSTEM_DESIGN_OWNER_TESTS = ('modules/hosts/shared/composition/tests/headless-system-design-changes.unit.test.ts', 'modules/adapters/persistence/system-builder/tests/structured-headless-system-design.unit.test.ts', 'modules/application/use-cases/system-builder/tests/headless-system-design-preparation.unit.test.ts', 'modules/application/use-cases/system-builder/tests/headless-semantic-edit.unit.test.ts')
SYSTEM_DESIGN_OWNER_CONTROLLER = 'dev-tools/helpers/tests/test_control_plane_headless_system_design_owner.py'
SYSTEM_DESIGN_OWNER_CONTROLLERS = ('dev-tools/helpers/tests/test_control_plane_headless_system_design_owner.py', 'dev-tools/helpers/tests/test_control_plane_headless_system_design_execution.py', 'dev-tools/helpers/tests/test_control_plane_headless_system_design_preparation.py', 'dev-tools/helpers/tests/test_control_plane_focused.py')
SYSTEM_DESIGN_OWNER_REQUIRED = ('modules/hosts/shared/composition/headlessSystemDesignChanges.ts', 'modules/hosts/shared/composition/tests/headless-system-design-changes.unit.test.ts', 'modules/adapters/persistence/system-builder/tests/structured-headless-system-design.unit.test.ts', 'modules/application/use-cases/system-builder/tests/headless-system-design-preparation.unit.test.ts', 'modules/application/use-cases/system-builder/tests/headless-semantic-edit.unit.test.ts', 'modules/adapters/persistence/system-builder/tests/headless-system-design-plan.fixture.ts', 'modules/application/use-cases/system-builder/tests/headless-system-design-preparation.fixture.ts')
SYSTEM_DESIGN_OWNER_SCOPE = ('modules/hosts/shared/composition/headlessSystemDesignChanges.ts', 'modules/hosts/shared/composition/tests/headless-system-design-changes.unit.test.ts', 'modules/hosts/shared/composition/README.md', 'docs/adr/ADR-0047-headless-system-builder-delegation.md', 'docs/security/headless-system-builder-threat-model.md', 'docs/diagnostics/ai-development-control-plane.md', 'dev-tools/README.md', 'dev-tools/helpers/control_plane/catalog.py', 'dev-tools/helpers/tests/test_control_plane_headless_system_design_owner.py')

SYSTEM_DESIGN_EXECUTION_CODE = ('modules/contracts/headless/headless-system-design-plan.ts', 'modules/contracts/headless/headless-system-management.ts', 'modules/contracts/headless/headless-plan-review-wire.ts', 'modules/contracts/headless/desktop-headless-plan-approval.ts', 'modules/contracts/headless/managed-browser-plan-approval.ts', 'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository.ts', 'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts', 'modules/hosts/shared/composition/headlessPlanReview.ts', 'modules/ui/shared/headless/HeadlessPlanApprovalDialog.tsx')
SYSTEM_DESIGN_EXECUTION_NEW_TESTS = ('modules/contracts/headless/tests/headless-system-design-plan.unit.test.ts', 'modules/adapters/persistence/system-builder/tests/structured-headless-system-design.unit.test.ts', 'modules/ui/shared/headless/tests/HeadlessSystemDesignApproval.interaction.ui.test.tsx')
SYSTEM_DESIGN_EXECUTION_TESTS = ('modules/contracts/headless/tests/headless-system-design-plan.unit.test.ts', 'modules/adapters/persistence/system-builder/tests/structured-headless-system-design.unit.test.ts', 'modules/ui/shared/headless/tests/HeadlessSystemDesignApproval.interaction.ui.test.tsx', 'modules/application/use-cases/system-builder/tests/headless-semantic-edit.unit.test.ts', 'modules/application/use-cases/system-builder/tests/headless-system-authoring.unit.test.ts', 'modules/contracts/headless/tests/headless-system-management.unit.test.ts', 'modules/adapters/persistence/system-builder/tests/structured-headless-asset-plan-order.unit.test.ts', 'modules/contracts/headless/tests/headless-asset-draft-transition-public-wire.unit.test.ts', 'modules/ui/shared/headless/tests/HeadlessPlanApprovalDialog.interaction.ui.test.tsx', 'modules/ui/shared/headless/tests/HeadlessAssetDraftApproval.interaction.ui.test.tsx', 'modules/ui/shared/headless/tests/HeadlessAssetDraftTransitionApproval.interaction.ui.test.tsx')
SYSTEM_DESIGN_EXECUTION_FIXTURE = 'modules/adapters/persistence/system-builder/tests/headless-system-design-plan.fixture.ts'
SYSTEM_DESIGN_EXECUTION_INDEX = 'modules/contracts/headless/index.ts'
SYSTEM_DESIGN_EXECUTION_CONTROLLER = 'dev-tools/helpers/tests/test_control_plane_headless_system_design_execution.py'
SYSTEM_DESIGN_EXECUTION_CONTROLLERS = ('dev-tools/helpers/tests/test_control_plane_headless_system_design_execution.py', 'dev-tools/helpers/tests/test_control_plane_headless_system_lifecycle.py', 'dev-tools/helpers/tests/test_control_plane_headless_system_lifecycle_public.py', 'dev-tools/helpers/tests/test_control_plane_headless_system_design_preparation.py', 'dev-tools/helpers/tests/test_control_plane_focused.py')
SYSTEM_DESIGN_EXECUTION_REQUIRED = ('modules/contracts/headless/headless-system-design-plan.ts', 'modules/contracts/headless/headless-system-management.ts', 'modules/contracts/headless/headless-plan-review-wire.ts', 'modules/contracts/headless/desktop-headless-plan-approval.ts', 'modules/contracts/headless/managed-browser-plan-approval.ts', 'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository.ts', 'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts', 'modules/hosts/shared/composition/headlessPlanReview.ts', 'modules/ui/shared/headless/HeadlessPlanApprovalDialog.tsx', 'modules/contracts/headless/tests/headless-system-design-plan.unit.test.ts', 'modules/adapters/persistence/system-builder/tests/structured-headless-system-design.unit.test.ts', 'modules/ui/shared/headless/tests/HeadlessSystemDesignApproval.interaction.ui.test.tsx', 'modules/adapters/persistence/system-builder/tests/headless-system-design-plan.fixture.ts', 'modules/contracts/headless/index.ts')
SYSTEM_DESIGN_EXECUTION_SCOPE = ('modules/contracts/headless/headless-system-design-plan.ts', 'modules/contracts/headless/tests/headless-system-design-plan.unit.test.ts', 'modules/contracts/headless/headless-system-management.ts', 'modules/contracts/headless/headless-plan-review-wire.ts', 'modules/contracts/headless/desktop-headless-plan-approval.ts', 'modules/contracts/headless/managed-browser-plan-approval.ts', 'modules/contracts/headless/index.ts', 'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository.ts', 'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts', 'modules/adapters/persistence/system-builder/tests/structured-headless-system-design.unit.test.ts', 'modules/adapters/persistence/system-builder/tests/headless-system-design-plan.fixture.ts', 'modules/adapters/persistence/system-builder/README.md', 'modules/hosts/shared/composition/headlessPlanReview.ts', 'modules/contracts/README.md', 'docs/adr/ADR-0047-headless-system-builder-delegation.md', 'docs/security/headless-system-builder-threat-model.md', 'docs/diagnostics/ai-development-control-plane.md', 'dev-tools/README.md', 'dev-tools/helpers/control_plane/catalog.py', 'dev-tools/helpers/tests/test_control_plane_headless_system_design_execution.py', 'modules/ui/shared/headless/HeadlessPlanApprovalDialog.tsx', 'modules/ui/shared/headless/tests/HeadlessSystemDesignApproval.interaction.ui.test.tsx', 'modules/ui/shared/headless/README.md')
SYSTEM_DESIGN_EXECUTION_GUARDS = {'modules/contracts/headless/headless-system-management.ts': ('11b9e227eac38ff2e326f1b3e90eb36c036ad9388dee003d404fd7b6527eb653', (('import {readHeadlessModelTrainingPlanRequest, readHeadlessModelTrainingSavePlanRequest,\n  type HeadlessModelTrainingPlanRequest, type HeadlessModelTrainingSavePlanRequest} from "./headless-model-training-plan";\nimport {projectHeadlessModelTrainingBuildPlanStep, projectHeadlessModelTrainingSaveBuildPlanStep} from "./headless-model-training-build-plan";\nimport {readHeadlessAssetPlanChangeRequest, headlessAssetPlanChangeTarget, type HeadlessAssetPlanChangeRequest} from "./headless-asset-plan-change";\nimport {readHeadlessSystemDesignPlanRequest, headlessOriginalSystemDesignRequest, projectHeadlessSystemDesignPlanStep,\n  type HeadlessSystemDesignPlanRequest} from "./headless-system-design-plan";\n\ninterface ManagementTarget {\n  readonly hostIncarnationId: HeadlessHostIncarnationId;\n  readonly workspaceId: WorkspaceId;\n', 'import {readHeadlessModelTrainingPlanRequest, readHeadlessModelTrainingSavePlanRequest,\n  type HeadlessModelTrainingPlanRequest, type HeadlessModelTrainingSavePlanRequest} from "./headless-model-training-plan";\nimport {projectHeadlessModelTrainingBuildPlanStep, projectHeadlessModelTrainingSaveBuildPlanStep} from "./headless-model-training-build-plan";\nimport {readHeadlessAssetPlanChangeRequest, headlessAssetPlanChangeTarget, type HeadlessAssetPlanChangeRequest} from "./headless-asset-plan-change";\n\ninterface ManagementTarget {\n  readonly hostIncarnationId: HeadlessHostIncarnationId;\n  readonly workspaceId: WorkspaceId;\n'), ('type PreTrainingSaveBuildPlanRequest = PreTrainingBuildPlanRequest | HeadlessModelTrainingPlanRequest;\ntype PreAssetBuildPlanRequest = PreTrainingSaveBuildPlanRequest | HeadlessModelTrainingSavePlanRequest;\ntype PreDraftBuildPlanRequest = PreAssetBuildPlanRequest | HeadlessAssetPlanChangeRequest;\ntype PreTransitionBuildPlanRequest = PreDraftBuildPlanRequest | HeadlessAssetDraftChangeRequest;\ntype PreSystemDesignBuildPlanRequest = PreTransitionBuildPlanRequest | HeadlessAssetDraftTransitionRequest;\nexport type HeadlessBuildPlanRequest = PreSystemDesignBuildPlanRequest | HeadlessSystemDesignPlanRequest;\ntype PreContextResultBuildPlanRequest = Exclude<PreQueryBuildPlanRequest, HeadlessContextResultSavePlanRequest>;\ntype LegacyBuildPlanRequest = Exclude<PreContextResultBuildPlanRequest, HeadlessContextGenerationPlanRequest>;\nexport interface HeadlessBuildPlanCapabilities {\n  readonly allowLocalFileSave: boolean;\n', 'type PreTrainingSaveBuildPlanRequest = PreTrainingBuildPlanRequest | HeadlessModelTrainingPlanRequest;\ntype PreAssetBuildPlanRequest = PreTrainingSaveBuildPlanRequest | HeadlessModelTrainingSavePlanRequest;\ntype PreDraftBuildPlanRequest = PreAssetBuildPlanRequest | HeadlessAssetPlanChangeRequest;\ntype PreTransitionBuildPlanRequest = PreDraftBuildPlanRequest | HeadlessAssetDraftChangeRequest;\nexport type HeadlessBuildPlanRequest = PreTransitionBuildPlanRequest | HeadlessAssetDraftTransitionRequest;\ntype PreContextResultBuildPlanRequest = Exclude<PreQueryBuildPlanRequest, HeadlessContextResultSavePlanRequest>;\ntype LegacyBuildPlanRequest = Exclude<PreContextResultBuildPlanRequest, HeadlessContextGenerationPlanRequest>;\nexport interface HeadlessBuildPlanCapabilities {\n  readonly allowLocalFileSave: boolean;\n'), ('  /** Separate original authoring owner; composition-plan permission does not enable drafts. */\n  readonly allowAssetDraftChanges?: boolean;\n  /** Original review/publication owner; draft Save cannot enable transitions. */\n  readonly allowAssetDraftTransitions?: boolean;\n  /** Separate original preview/Save owner; existing System/Asset gates cannot enable it. */\n  readonly allowSystemDesignChanges?: boolean;\n}\n\n/** Serialize the saved effect without the connection identity or its receipt key. */\nexport function serializeHeadlessMutationInput(\n  request: HeadlessBuildPlanRequest | Extract<HeadlessSemanticBatchRequest, { operation: "systems.apply-edits" }>,\n): string {\n  const original = request.operation === "systems.apply-edits" && Object.prototype.hasOwnProperty.call(request.input, "requiredScopes")\n    ? headlessOriginalSystemDesignRequest(request as HeadlessSystemDesignPlanRequest) : request;\n  const { hostIncarnationId: _host, idempotencyKey: _key, ...input } = original.input;\n  return JSON.stringify({ version: request.version, operation: request.operation, input }, (_name, item: unknown) => {\n    if (!item || typeof item !== "object" || Array.isArray(item)) return item;\n    return Object.fromEntries(Object.entries(item).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0));\n  });\n', '  /** Separate original authoring owner; composition-plan permission does not enable drafts. */\n  readonly allowAssetDraftChanges?: boolean;\n  /** Original review/publication owner; draft Save cannot enable transitions. */\n  readonly allowAssetDraftTransitions?: boolean;\n}\n\n/** Serialize the saved effect without the connection identity or its receipt key. */\nexport function serializeHeadlessMutationInput(\n  request: HeadlessBuildPlanRequest | Extract<HeadlessSemanticBatchRequest, { operation: "systems.apply-edits" }>,\n): string {\n  const { hostIncarnationId: _host, idempotencyKey: _key, ...input } = request.input;\n  return JSON.stringify({ version: request.version, operation: request.operation, input }, (_name, item: unknown) => {\n    if (!item || typeof item !== "object" || Array.isArray(item)) return item;\n    return Object.fromEntries(Object.entries(item).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0));\n  });\n'), ('const ASSET_DRAFT_PREVIEW_VERSION = "aisb-build-plan-preview-v17";\nconst proposalFields = ["operation", "idempotencyKey", "name", "templateId", "systemId",\n  "baseRecordRevision", "baseRevisionId", "description", "taskId", "fileId", "taskRevision", "sources", "recipe", "split", "qualityPreset",\n  "reportFingerprint", "outputBaseName", "settings", "rebuildOf", "reference", "queryDigest", "modelRecordId", "modelUpdatedAt", "maximumResults", "embeddingDevice",\n  "sourceManifest", "allowedOrigins", "maximumDurationSeconds", "inferenceMode", "model", "dataset", "training", "candidateDigest", "resourcePolicy", "change", "sourceFingerprint", "previewDigest", "edits", "requiredScopes", "summary"];\n\n/** A decoded request carries data only. The running host supplies and checks identity. */\nexport function parseHeadlessSystemManagementRequest(value: unknown, host: HeadlessHostIncarnationId):\n  { readonly ok: true; readonly request: HeadlessSystemManagementRequest } |\n', 'const ASSET_DRAFT_PREVIEW_VERSION = "aisb-build-plan-preview-v17";\nconst proposalFields = ["operation", "idempotencyKey", "name", "templateId", "systemId",\n  "baseRecordRevision", "baseRevisionId", "description", "taskId", "fileId", "taskRevision", "sources", "recipe", "split", "qualityPreset",\n  "reportFingerprint", "outputBaseName", "settings", "rebuildOf", "reference", "queryDigest", "modelRecordId", "modelUpdatedAt", "maximumResults", "embeddingDevice",\n  "sourceManifest", "allowedOrigins", "maximumDurationSeconds", "inferenceMode", "model", "dataset", "training", "candidateDigest", "resourcePolicy", "change", "sourceFingerprint"];\n\n/** A decoded request carries data only. The running host supplies and checks identity. */\nexport function parseHeadlessSystemManagementRequest(value: unknown, host: HeadlessHostIncarnationId):\n  { readonly ok: true; readonly request: HeadlessSystemManagementRequest } |\n'), ('    requiredScopes: ["workspace:read", "asset:read", "asset:write"] as const, executionReadiness: "not-checked" as const};\n}\n\nconst ASSET_DRAFT_TRANSITION_PREVIEW_VERSION = "aisb-build-plan-preview-v18" as const;\nfunction projectTransitionOrExistingPlanStep(request: PreSystemDesignBuildPlanRequest) {\n  if (request.operation !== "assets.transition-draft") return projectDraftOrExistingPlanStep(request);\n  const {hostIncarnationId: _host, workspaceId: _workspace, ...input} = request.input;\n  return {operation: request.operation, input, effect: "custom-asset-transition" as const, externalProviderCalls: 0 as const, modelCalls: 0 as const,\n    requiredScopes: ["workspace:read", "asset:read", "asset:write"] as const, executionReadiness: "not-checked" as const};\n}\nconst SYSTEM_DESIGN_PREVIEW_VERSION = "aisb-build-plan-preview-v19" as const;\nfunction projectSystemDesignOrExistingPlanStep(request: HeadlessBuildPlanRequest) {\n  return request.operation === "systems.apply-edits" ? projectHeadlessSystemDesignPlanStep(request) : projectTransitionOrExistingPlanStep(request);\n}\n\ntype PlanScope = { readonly hostIncarnationId: HeadlessHostIncarnationId; readonly workspaceId: WorkspaceId };\ntype PlanPreview<V, Step> = PlanScope & {\n', '    requiredScopes: ["workspace:read", "asset:read", "asset:write"] as const, executionReadiness: "not-checked" as const};\n}\n\nconst ASSET_DRAFT_TRANSITION_PREVIEW_VERSION = "aisb-build-plan-preview-v18" as const;\nfunction projectTransitionOrExistingPlanStep(request: HeadlessBuildPlanRequest) {\n  if (request.operation !== "assets.transition-draft") return projectDraftOrExistingPlanStep(request);\n  const {hostIncarnationId: _host, workspaceId: _workspace, ...input} = request.input;\n  return {operation: request.operation, input, effect: "custom-asset-transition" as const, externalProviderCalls: 0 as const, modelCalls: 0 as const,\n    requiredScopes: ["workspace:read", "asset:read", "asset:write"] as const, executionReadiness: "not-checked" as const};\n}\n\ntype PlanScope = { readonly hostIncarnationId: HeadlessHostIncarnationId; readonly workspaceId: WorkspaceId };\ntype PlanPreview<V, Step> = PlanScope & {\n'), ('  PlanPreview<typeof MODEL_TRAINING_SAVE_PLAN_PREVIEW_VERSION, ReturnType<typeof projectTrainingSaveOrExistingPlanStep>> |\n  PlanPreview<typeof MODEL_TRAINING_RESOURCE_PLAN_PREVIEW_VERSION, ReturnType<typeof projectTrainingSaveOrExistingPlanStep>> |\n  PlanPreview<typeof ASSET_PLAN_PREVIEW_VERSION, ReturnType<typeof projectAssetOrExistingPlanStep>> |\n  PlanPreview<typeof ASSET_DRAFT_PREVIEW_VERSION, ReturnType<typeof projectDraftOrExistingPlanStep>> |\n  PlanPreview<typeof ASSET_DRAFT_TRANSITION_PREVIEW_VERSION, ReturnType<typeof projectTransitionOrExistingPlanStep>> |\n  PlanPreview<typeof SYSTEM_DESIGN_PREVIEW_VERSION, ReturnType<typeof projectSystemDesignOrExistingPlanStep>>;\ntype PlanSuccess<Request, Preview> = { readonly ok: true; readonly scope: PlanScope; readonly requests: readonly Request[];\n  readonly preview: Preview };\ntype PlanFailure = typeof invalid | { readonly ok: false; readonly code: "headless.host-changed" };\ntype SystemProposal = PlanSuccess<HeadlessSystemManagementRequest, SystemPreview>;\n', '  PlanPreview<typeof MODEL_TRAINING_SAVE_PLAN_PREVIEW_VERSION, ReturnType<typeof projectTrainingSaveOrExistingPlanStep>> |\n  PlanPreview<typeof MODEL_TRAINING_RESOURCE_PLAN_PREVIEW_VERSION, ReturnType<typeof projectTrainingSaveOrExistingPlanStep>> |\n  PlanPreview<typeof ASSET_PLAN_PREVIEW_VERSION, ReturnType<typeof projectAssetOrExistingPlanStep>> |\n  PlanPreview<typeof ASSET_DRAFT_PREVIEW_VERSION, ReturnType<typeof projectDraftOrExistingPlanStep>> |\n  PlanPreview<typeof ASSET_DRAFT_TRANSITION_PREVIEW_VERSION, ReturnType<typeof projectTransitionOrExistingPlanStep>>;\ntype PlanSuccess<Request, Preview> = { readonly ok: true; readonly scope: PlanScope; readonly requests: readonly Request[];\n  readonly preview: Preview };\ntype PlanFailure = typeof invalid | { readonly ok: false; readonly code: "headless.host-changed" };\ntype SystemProposal = PlanSuccess<HeadlessSystemManagementRequest, SystemPreview>;\n'), ('    let hasAssetDraftTransition = false;\n    for (const step of steps) {\n      const { operation, ...fields } = readStrictPassiveRecord(step, proposalFields);\n      const input = { version: HEADLESS_CONTRACT_VERSION, operation, input: { ...scope, ...fields } };\n      const decoded = operation === "systems.apply-edits" && options?.allowSystemDesignChanges === true\n        ? readHeadlessSystemDesignPlanRequest(input, host)\n        : operation === "assets.transition-draft" && options?.allowAssetDraftTransitions === true\n        ? readHeadlessAssetDraftTransitionRequest(input, host)\n        : operation === "assets.change-draft" && options?.allowAssetDraftChanges === true\n        ? readHeadlessAssetDraftChangeRequest(input, host)\n        : operation === "assets.change-plan" && options?.allowAssetPlanChanges === true\n', '    let hasAssetDraftTransition = false;\n    for (const step of steps) {\n      const { operation, ...fields } = readStrictPassiveRecord(step, proposalFields);\n      const input = { version: HEADLESS_CONTRACT_VERSION, operation, input: { ...scope, ...fields } };\n      const decoded = operation === "assets.transition-draft" && options?.allowAssetDraftTransitions === true\n        ? readHeadlessAssetDraftTransitionRequest(input, host)\n        : operation === "assets.change-draft" && options?.allowAssetDraftChanges === true\n        ? readHeadlessAssetDraftChangeRequest(input, host)\n        : operation === "assets.change-plan" && options?.allowAssetPlanChanges === true\n'), ('        changedAssetPlans.add(target);\n      } else if (request.operation !== "systems.create" && request.operation !== "context.query" && request.operation !== "models.train") {\n        // A saved revision cannot be reused after a previous change to that system.\n        if (renamedSystems.has(request.input.systemId)) return invalid;\n        if (request.operation === "systems.rename" || request.operation === "systems.apply-edits") renamedSystems.add(request.input.systemId);\n      }\n      proposed.push(request);\n    }\n    const previewScope = { ...scope, approval: "required" as const };\n    if (proposed.some(request => request.operation === "systems.apply-edits")) return {ok: true, scope, requests: proposed,\n      preview: {version: SYSTEM_DESIGN_PREVIEW_VERSION, ...previewScope, steps: proposed.map(projectSystemDesignOrExistingPlanStep)}};\n    const preSystemDesign = proposed.filter((request): request is PreSystemDesignBuildPlanRequest => request.operation !== "systems.apply-edits");\n    if (hasAssetDraftTransition) return {ok: true, scope, requests: preSystemDesign,\n      preview: {version: ASSET_DRAFT_TRANSITION_PREVIEW_VERSION, ...previewScope, steps: preSystemDesign.map(projectTransitionOrExistingPlanStep)}};\n    const preTransition = preSystemDesign.filter((request): request is PreTransitionBuildPlanRequest => request.operation !== "assets.transition-draft");\n    if (changedAssetDrafts.size) return {ok: true, scope, requests: proposed,\n      preview: {version: ASSET_DRAFT_PREVIEW_VERSION, ...previewScope, steps: preTransition.map(projectDraftOrExistingPlanStep)}};\n    const preDraft = preTransition.filter((request): request is PreDraftBuildPlanRequest => request.operation !== "assets.change-draft");\n    if (changedAssetPlans.size) return {ok: true, scope, requests: preDraft,\n', '        changedAssetPlans.add(target);\n      } else if (request.operation !== "systems.create" && request.operation !== "context.query" && request.operation !== "models.train") {\n        // A saved revision cannot be reused after a previous change to that system.\n        if (renamedSystems.has(request.input.systemId)) return invalid;\n        if (request.operation === "systems.rename") renamedSystems.add(request.input.systemId);\n      }\n      proposed.push(request);\n    }\n    const previewScope = { ...scope, approval: "required" as const };\n    if (hasAssetDraftTransition) return {ok: true, scope, requests: proposed,\n      preview: {version: ASSET_DRAFT_TRANSITION_PREVIEW_VERSION, ...previewScope, steps: proposed.map(projectTransitionOrExistingPlanStep)}};\n    const preTransition = proposed.filter((request): request is PreTransitionBuildPlanRequest => request.operation !== "assets.transition-draft");\n    if (changedAssetDrafts.size) return {ok: true, scope, requests: proposed,\n      preview: {version: ASSET_DRAFT_PREVIEW_VERSION, ...previewScope, steps: preTransition.map(projectDraftOrExistingPlanStep)}};\n    const preDraft = preTransition.filter((request): request is PreDraftBuildPlanRequest => request.operation !== "assets.change-draft");\n    if (changedAssetPlans.size) return {ok: true, scope, requests: preDraft,\n'))), 'modules/contracts/headless/headless-plan-review-wire.ts': ('1bd08c0c6026128ed7d953ad59d1f767b319a53e3f059f484c959d29ed8b79d0', (('        allowContextResultSave: options?.allowContextResultSave === true,\n        allowContextQuery: options?.allowContextQuery === true,\n        allowModelDownload: options?.allowModelDownload === true, allowModelReferenceSave: options?.allowModelReferenceSave === true,\n        allowModelTraining: options?.allowModelTraining === true, allowModelTrainingSave: options?.allowModelTrainingSave === true,\n        allowAssetPlanChanges: options?.allowAssetPlanChanges === true, allowAssetDraftChanges: options?.allowAssetDraftChanges === true, allowAssetDraftTransitions: options?.allowAssetDraftTransitions === true,\n        allowSystemDesignChanges: options?.allowSystemDesignChanges === true });\n    return proposal.ok ? { ok: true, request: { operation, target, proposal } } : invalid;\n  } catch { return invalid; }\n}\n\n', '        allowContextResultSave: options?.allowContextResultSave === true,\n        allowContextQuery: options?.allowContextQuery === true,\n        allowModelDownload: options?.allowModelDownload === true, allowModelReferenceSave: options?.allowModelReferenceSave === true,\n        allowModelTraining: options?.allowModelTraining === true, allowModelTrainingSave: options?.allowModelTrainingSave === true,\n        allowAssetPlanChanges: options?.allowAssetPlanChanges === true, allowAssetDraftChanges: options?.allowAssetDraftChanges === true, allowAssetDraftTransitions: options?.allowAssetDraftTransitions === true });\n    return proposal.ok ? { ok: true, request: { operation, target, proposal } } : invalid;\n  } catch { return invalid; }\n}\n\n'),)), 'modules/contracts/headless/desktop-headless-plan-approval.ts': ('ccf9366b573ed9f0d0fbd95b13b19840408a31a228fb2c9b0841d4bba52bf797', (('    if (workspaceId !== selection.workspaceId || approval !== "required" ||\n        !isHeadlessHostIncarnationId(hostIncarnationId) || !Array.isArray(steps) ||\n        steps.length < 1 || steps.length > HEADLESS_MAX_BUILD_PLAN_STEPS) return;\n    const decoded = parseHeadlessBuildPlanProposal({ hostIncarnationId, workspaceId, steps: steps.map(step => {\n      if (step && typeof step === "object" && !Array.isArray(step) && Object.getOwnPropertyDescriptor(step, "operation")?.value === "systems.apply-edits") {\n        const design = readStrictPassiveRecord(step, ["operation", "input", "effect", "externalProviderCalls", "modelCalls", "requiredScopes", "executionReadiness"]);\n        const input = readStrictPassiveRecord(design.input, ["idempotencyKey", "systemId", "baseRecordRevision", "baseRevisionId", "edits", "previewDigest", "requiredScopes", "summary"]);\n        if (design.effect !== "saved-system-design-write" || design.externalProviderCalls !== 0 || design.modelCalls !== 0 ||\n            design.executionReadiness !== "not-checked" || JSON.stringify(design.requiredScopes) !== JSON.stringify(input.requiredScopes))\n          throw new Error("Invalid System design approval.");\n        return {operation: design.operation, ...input};\n      }\n      // A separately enabled asset owner supplies this exact metadata-only\n      // effect. Keep every older family\'s allowed fields unchanged below.\n      if (step && typeof step === "object" && !Array.isArray(step) &&\n          ["assets.change-plan", "assets.change-draft", "assets.transition-draft"].includes(Object.getOwnPropertyDescriptor(step, "operation")?.value)) {\n', '    if (workspaceId !== selection.workspaceId || approval !== "required" ||\n        !isHeadlessHostIncarnationId(hostIncarnationId) || !Array.isArray(steps) ||\n        steps.length < 1 || steps.length > HEADLESS_MAX_BUILD_PLAN_STEPS) return;\n    const decoded = parseHeadlessBuildPlanProposal({ hostIncarnationId, workspaceId, steps: steps.map(step => {\n      // A separately enabled asset owner supplies this exact metadata-only\n      // effect. Keep every older family\'s allowed fields unchanged below.\n      if (step && typeof step === "object" && !Array.isArray(step) &&\n          ["assets.change-plan", "assets.change-draft", "assets.transition-draft"].includes(Object.getOwnPropertyDescriptor(step, "operation")?.value)) {\n'),)), 'modules/contracts/headless/managed-browser-plan-approval.ts': ('bbd03cd91b36b0b2e9b0ffab4acf8dcbf745d098fd4a3d6d542bce728f1c4724', (('        allowModelTraining: options?.allowModelTraining === true,\n        allowModelTrainingSave: options?.allowModelTrainingSave === true,\n        allowAssetPlanChanges: options?.allowAssetPlanChanges === true,\n        allowAssetDraftChanges: options?.allowAssetDraftChanges === true, allowAssetDraftTransitions: options?.allowAssetDraftTransitions === true,\n        allowSystemDesignChanges: options?.allowSystemDesignChanges === true,\n      });\n      return view?.preview.hostIncarnationId === request.document.hostIncarnationId ? view : undefined;\n    }\n    case "decide": {\n', '        allowModelTraining: options?.allowModelTraining === true,\n        allowModelTrainingSave: options?.allowModelTrainingSave === true,\n        allowAssetPlanChanges: options?.allowAssetPlanChanges === true,\n        allowAssetDraftChanges: options?.allowAssetDraftChanges === true, allowAssetDraftTransitions: options?.allowAssetDraftTransitions === true,\n      });\n      return view?.preview.hostIncarnationId === request.document.hostIncarnationId ? view : undefined;\n    }\n    case "decide": {\n'),)), 'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository.ts': ('010ce835ec97d8973093565ec235f46d7e934e7b572ad112236ecbf5f2360fda', (('}\n\nexport type AssetDraftChangeReviewOptions = AssetPlanChangeReviewOptions;\nexport type AssetDraftTransitionReviewOptions = AssetPlanChangeReviewOptions;\nexport type SystemDesignChangeReviewOptions = AssetPlanChangeReviewOptions;\n\nexport function createStructuredHeadlessPlanReviewRepository(\n  documents: StructuredDocumentStore,\n  policy: (owner: StructuredDocumentStore, target: HeadlessPlanReviewTarget, action: Action) => Promise<boolean>,\n', '}\n\nexport type AssetDraftChangeReviewOptions = AssetPlanChangeReviewOptions;\nexport type AssetDraftTransitionReviewOptions = AssetPlanChangeReviewOptions;\n\nexport function createStructuredHeadlessPlanReviewRepository(\n  documents: StructuredDocumentStore,\n  policy: (owner: StructuredDocumentStore, target: HeadlessPlanReviewTarget, action: Action) => Promise<boolean>,\n'), ('  trainingSave?: ModelTrainingSaveReviewOptions,\n  assets?: AssetPlanChangeReviewOptions,\n  drafts?: AssetDraftChangeReviewOptions,\n  transitions?: AssetDraftTransitionReviewOptions,\n  designs?: SystemDesignChangeReviewOptions,\n): HeadlessPlanReviewRepository {\n  const proposedTrainingBinder = training?.bind;\n  const bindModelTrainings = typeof proposedTrainingBinder === "function" ? proposedTrainingBinder : undefined;\n  const allowStoredModelTraining = training?.allowStored === true;\n', '  trainingSave?: ModelTrainingSaveReviewOptions,\n  assets?: AssetPlanChangeReviewOptions,\n  drafts?: AssetDraftChangeReviewOptions,\n  transitions?: AssetDraftTransitionReviewOptions,\n): HeadlessPlanReviewRepository {\n  const proposedTrainingBinder = training?.bind;\n  const bindModelTrainings = typeof proposedTrainingBinder === "function" ? proposedTrainingBinder : undefined;\n  const allowStoredModelTraining = training?.allowStored === true;\n'), ('      allowNewAssetTransitions = values.allowNew === true && Boolean(validateAssetTransitions);\n      allowStoredAssetTransitions = values.allowStored === true;\n    }\n  } catch {allowNewAssetTransitions = false; allowStoredAssetTransitions = false; validateAssetTransitions = undefined;}\n  let allowNewSystemDesigns = false, allowStoredSystemDesigns = false;\n  let validateSystemDesigns: SystemDesignChangeReviewOptions["validate"];\n  try {\n    if (designs && !types.isProxy(designs)) {\n      const values = readStrictPassiveRecord(designs, ["allowNew", "allowStored", "validate"]);\n      validateSystemDesigns = captureHeadlessAssetPlanningMethod<NonNullable<SystemDesignChangeReviewOptions["validate"]>>(designs, "validate");\n      allowNewSystemDesigns = values.allowNew === true && Boolean(validateSystemDesigns);\n      allowStoredSystemDesigns = values.allowStored === true;\n    }\n  } catch {allowNewSystemDesigns = false; allowStoredSystemDesigns = false; validateSystemDesigns = undefined;}\n  if (documents.organizationId !== undefined || !documents.runInOwnedTransaction)\n    throw new Error("Headless plan reviews require the platform transaction owner.");\n  const runInOwnedTransaction = documents.runInOwnedTransaction.bind(documents);\n\n', '      allowNewAssetTransitions = values.allowNew === true && Boolean(validateAssetTransitions);\n      allowStoredAssetTransitions = values.allowStored === true;\n    }\n  } catch {allowNewAssetTransitions = false; allowStoredAssetTransitions = false; validateAssetTransitions = undefined;}\n  if (documents.organizationId !== undefined || !documents.runInOwnedTransaction)\n    throw new Error("Headless plan reviews require the platform transaction owner.");\n  const runInOwnedTransaction = documents.runInOwnedTransaction.bind(documents);\n\n'), ('        allowDatasetResultSave && Boolean(validateNewProposal), allowContextPackGeneration && Boolean(validateNewProposal),\n        allowContextRagGeneration && Boolean(validateNewProposal), allowContextResultSave && Boolean(validateNewProposal),\n        allowContextQuery && Boolean(validateNewProposal), Boolean(bindModelDownloads && validateNewProposal),\n        allowModelReferenceSave && Boolean(validateNewProposal), Boolean(bindModelTrainings && validateNewProposal),\n        allowNewTrainingSave && Boolean(validateNewProposal), allowNewAssetPlans, allowNewAssetDrafts, allowNewAssetTransitions, allowNewSystemDesigns);\n      if (!proposal) return { ok: false, code: "invalid" };\n      return run(input, "propose", async (store, target, key, requireFresh, owningTransaction) => {\n        const existing = await readReview(store, target, key);\n        if (existing?.requests.some(request => request.operation === "systems.apply-edits") && !allowNewSystemDesigns) return denied;\n        if (existing?.requests.some(request => request.operation === "models.download") && !bindModelDownloads) return denied;\n        if (existing?.requests.some(request => request.operation === "models.train") && !bindModelTrainings) return denied;\n        if (existing?.requests.some(request => request.operation === "models.save-download") && !allowModelReferenceSave) return denied;\n        if (existing?.requests.some(request => request.operation === "models.save-training") && !allowNewTrainingSave) return denied;\n        if (existing?.requests.some(request => request.operation === "assets.transition-draft") && !allowNewAssetTransitions) return denied;\n        if (existing?.requests.some(request => request.operation === "assets.change-draft") && !allowNewAssetDrafts) return denied;\n        if (existing?.requests.some(request => request.operation === "assets.change-plan") && !allowNewAssetPlans) return denied;\n        if (existing) return requireFresh(existing.state.expiresAt) ? snapshot(existing) : expired;\n        if (proposal.requests.some(request => request.operation === "systems.apply-edits")) {\n          if (!validateSystemDesigns || !allowNewSystemDesigns) return denied;\n          const eligible = await validateSystemDesigns(store, structuredClone(target), structuredClone(proposal.requests), owningTransaction);\n          if (eligible === "stale") return {ok: false, code: "stale"} as const;\n          if (eligible !== true || !input.isCurrent()) return denied;\n        }\n        if (proposal.requests.some(request => request.operation === "assets.change-plan")) {\n          if (!validateAssetPlans || !allowNewAssetPlans) return denied;\n          const eligible = await validateAssetPlans(store, structuredClone(target), structuredClone(proposal.requests), owningTransaction);\n          if (eligible === "stale") return {ok: false, code: "stale"} as const;\n', '        allowDatasetResultSave && Boolean(validateNewProposal), allowContextPackGeneration && Boolean(validateNewProposal),\n        allowContextRagGeneration && Boolean(validateNewProposal), allowContextResultSave && Boolean(validateNewProposal),\n        allowContextQuery && Boolean(validateNewProposal), Boolean(bindModelDownloads && validateNewProposal),\n        allowModelReferenceSave && Boolean(validateNewProposal), Boolean(bindModelTrainings && validateNewProposal),\n        allowNewTrainingSave && Boolean(validateNewProposal), allowNewAssetPlans, allowNewAssetDrafts, allowNewAssetTransitions);\n      if (!proposal) return { ok: false, code: "invalid" };\n      return run(input, "propose", async (store, target, key, requireFresh, owningTransaction) => {\n        const existing = await readReview(store, target, key);\n        if (existing?.requests.some(request => request.operation === "models.download") && !bindModelDownloads) return denied;\n        if (existing?.requests.some(request => request.operation === "models.train") && !bindModelTrainings) return denied;\n        if (existing?.requests.some(request => request.operation === "models.save-download") && !allowModelReferenceSave) return denied;\n        if (existing?.requests.some(request => request.operation === "models.save-training") && !allowNewTrainingSave) return denied;\n        if (existing?.requests.some(request => request.operation === "assets.transition-draft") && !allowNewAssetTransitions) return denied;\n        if (existing?.requests.some(request => request.operation === "assets.change-draft") && !allowNewAssetDrafts) return denied;\n        if (existing?.requests.some(request => request.operation === "assets.change-plan") && !allowNewAssetPlans) return denied;\n        if (existing) return requireFresh(existing.state.expiresAt) ? snapshot(existing) : expired;\n        if (proposal.requests.some(request => request.operation === "assets.change-plan")) {\n          if (!validateAssetPlans || !allowNewAssetPlans) return denied;\n          const eligible = await validateAssetPlans(store, structuredClone(target), structuredClone(proposal.requests), owningTransaction);\n          if (eligible === "stale") return {ok: false, code: "stale"} as const;\n'), ('          ...(modelTrainings ? {modelTrainings} : {}), ...(modelDownloads ? {modelDownloads} : {}), ...(contextModels ? {contextModels} : {})}\n          : modelTrainings ? {version: 4, proposal: raw, state, modelTrainings,\n          ...(modelDownloads ? {modelDownloads} : {}), ...(contextModels ? {contextModels} : {})} : modelDownloads ? {version: 3, proposal: raw, state, modelDownloads,\n          ...(contextModels ? {contextModels} : {})} : contextModels ? {version: 2, proposal: raw, state, contextModels} : {version: 1, proposal: raw, state};\n        const stored: StoredRecordValue = proposal.requests.some(request => request.operation === "assets.change-draft" || request.operation === "systems.apply-edits")\n          ? encodeAssetReview(record) : record;\n        await store.writeDocument(REVIEWS, key, stored, { expectedRevision: 0 });\n        await store.writeDocument(COUNTS, countKey, { value: used + 1 }, { expectedRevision: count?.revision ?? 0 });\n        await store.writeDocument(APPROVAL_LIST, list.key, { requests: [{\n', '          ...(modelTrainings ? {modelTrainings} : {}), ...(modelDownloads ? {modelDownloads} : {}), ...(contextModels ? {contextModels} : {})}\n          : modelTrainings ? {version: 4, proposal: raw, state, modelTrainings,\n          ...(modelDownloads ? {modelDownloads} : {}), ...(contextModels ? {contextModels} : {})} : modelDownloads ? {version: 3, proposal: raw, state, modelDownloads,\n          ...(contextModels ? {contextModels} : {})} : contextModels ? {version: 2, proposal: raw, state, contextModels} : {version: 1, proposal: raw, state};\n        const stored: StoredRecordValue = proposal.requests.some(request => request.operation === "assets.change-draft")\n          ? encodeAssetReview(record) : record;\n        await store.writeDocument(REVIEWS, key, stored, { expectedRevision: 0 });\n        await store.writeDocument(COUNTS, countKey, { value: used + 1 }, { expectedRevision: count?.revision ?? 0 });\n        await store.writeDocument(APPROVAL_LIST, list.key, { requests: [{\n'), ('    async read(input) {\n      return run(input, "read", async (store, target, key, requireFresh) => {\n        const review = await readReview(store, target, key);\n        if (!review) return denied;\n        if (review.requests.some(request => request.operation === "systems.apply-edits") && !allowStoredSystemDesigns) return denied;\n        if (review.requests.some(request => request.operation === "assets.change-draft") && !allowStoredAssetDrafts) return denied;\n        if (review.requests.some(request => request.operation === "assets.transition-draft") && !allowStoredAssetTransitions) return denied;\n        if (review.requests.some(request => request.operation === "assets.change-plan") && !allowStoredAssetPlans) return denied;\n        if (review.requests.some(request => request.operation === "models.download") && !bindModelDownloads && allowStoredModelDownloads !== true) return denied;\n', '    async read(input) {\n      return run(input, "read", async (store, target, key, requireFresh) => {\n        const review = await readReview(store, target, key);\n        if (!review) return denied;\n        if (review.requests.some(request => request.operation === "assets.change-draft") && !allowStoredAssetDrafts) return denied;\n        if (review.requests.some(request => request.operation === "assets.transition-draft") && !allowStoredAssetTransitions) return denied;\n        if (review.requests.some(request => request.operation === "assets.change-plan") && !allowStoredAssetPlans) return denied;\n        if (review.requests.some(request => request.operation === "models.download") && !bindModelDownloads && allowStoredModelDownloads !== true) return denied;\n'), ('    async decide(input) {\n      return run(input, "decide", async (store, target, key, requireFresh) => {\n        const review = await readReview(store, target, key);\n        if (!review) return denied;\n        if (review.requests.some(request => request.operation === "systems.apply-edits") && !allowStoredSystemDesigns) return denied;\n        if (review.requests.some(request => request.operation === "assets.change-draft") && !allowStoredAssetDrafts) return denied;\n        if (review.requests.some(request => request.operation === "assets.transition-draft") && !allowStoredAssetTransitions) return denied;\n        if (review.requests.some(request => request.operation === "assets.change-plan") && !allowStoredAssetPlans) return denied;\n        if (review.requests.some(request => request.operation === "models.download") && !bindModelDownloads && allowStoredModelDownloads !== true) return denied;\n', '    async decide(input) {\n      return run(input, "decide", async (store, target, key, requireFresh) => {\n        const review = await readReview(store, target, key);\n        if (!review) return denied;\n        if (review.requests.some(request => request.operation === "assets.change-draft") && !allowStoredAssetDrafts) return denied;\n        if (review.requests.some(request => request.operation === "assets.transition-draft") && !allowStoredAssetTransitions) return denied;\n        if (review.requests.some(request => request.operation === "assets.change-plan") && !allowStoredAssetPlans) return denied;\n        if (review.requests.some(request => request.operation === "models.download") && !bindModelDownloads && allowStoredModelDownloads !== true) return denied;\n'), ('  allowModelTrainingSave = false,\n  allowAssetPlanChanges = false,\n  allowAssetDraftChanges = false,\n  allowAssetDraftTransitions = false,\n  allowSystemDesignChanges = false,\n): Pick<HeadlessPlanReviewRepository, "read" | "decide"> {\n  const store = createStructuredHeadlessPlanReviewRepository(documents, policy, now, undefined,\n    false, false, false, false, false, false, undefined, false, false, undefined, allowModelDownloads === true, allowModelReferenceSave === true,\n    {allowStored: allowModelTraining === true}, {allowStored: allowModelTrainingSave === true}, {allowStored: allowAssetPlanChanges === true}, {allowStored: allowAssetDraftChanges === true}, {allowStored: allowAssetDraftTransitions === true}, {allowStored: allowSystemDesignChanges === true});\n  return {read: store.read, decide: store.decide};\n}\n\nfunction validTarget(target: HeadlessPlanReviewTarget) {\n', '  allowModelTrainingSave = false,\n  allowAssetPlanChanges = false,\n  allowAssetDraftChanges = false,\n  allowAssetDraftTransitions = false,\n): Pick<HeadlessPlanReviewRepository, "read" | "decide"> {\n  const store = createStructuredHeadlessPlanReviewRepository(documents, policy, now, undefined,\n    false, false, false, false, false, false, undefined, false, false, undefined, allowModelDownloads === true, allowModelReferenceSave === true,\n    {allowStored: allowModelTraining === true}, {allowStored: allowModelTrainingSave === true}, {allowStored: allowAssetPlanChanges === true}, {allowStored: allowAssetDraftChanges === true}, {allowStored: allowAssetDraftTransitions === true});\n  return {read: store.read, decide: store.decide};\n}\n\nfunction validTarget(target: HeadlessPlanReviewTarget) {\n'), ('\nfunction decodeProposal(value: unknown, target: HeadlessPlanReviewTarget, allowLocalFileSave: boolean, allowProviderFileSave = false,\n  allowLocalDatasetPreparation = false, allowDatasetResultSave = false, allowContextPackGeneration = false, allowContextRagGeneration = false,\n  allowContextResultSave = false, allowContextQuery = false, allowModelDownload = false, allowModelReferenceSave = false, allowModelTraining = false,\n  allowModelTrainingSave = false, allowAssetPlanChanges = false, allowAssetDraftChanges = false, allowAssetDraftTransitions = false, allowSystemDesignChanges = false) {\n  const proposal = parseHeadlessBuildPlanProposal(value, target.hostIncarnationId,\n    { allowLocalFileSave, allowProviderFileSave, allowLocalDatasetPreparation, allowDatasetResultSave, allowContextPackGeneration, allowContextRagGeneration,\n      allowContextResultSave, allowContextQuery, allowModelDownload, allowModelReferenceSave, allowModelTraining, allowModelTrainingSave, allowAssetPlanChanges, allowAssetDraftChanges, allowAssetDraftTransitions, allowSystemDesignChanges });\n  if (proposal.ok && proposal.scope.workspaceId === target.scope.workspaceId &&\n      sha256(JSON.stringify(proposal.preview)) === target.fingerprint) return proposal;\n}\n\n', '\nfunction decodeProposal(value: unknown, target: HeadlessPlanReviewTarget, allowLocalFileSave: boolean, allowProviderFileSave = false,\n  allowLocalDatasetPreparation = false, allowDatasetResultSave = false, allowContextPackGeneration = false, allowContextRagGeneration = false,\n  allowContextResultSave = false, allowContextQuery = false, allowModelDownload = false, allowModelReferenceSave = false, allowModelTraining = false,\n  allowModelTrainingSave = false, allowAssetPlanChanges = false, allowAssetDraftChanges = false, allowAssetDraftTransitions = false) {\n  const proposal = parseHeadlessBuildPlanProposal(value, target.hostIncarnationId,\n    { allowLocalFileSave, allowProviderFileSave, allowLocalDatasetPreparation, allowDatasetResultSave, allowContextPackGeneration, allowContextRagGeneration,\n      allowContextResultSave, allowContextQuery, allowModelDownload, allowModelReferenceSave, allowModelTraining, allowModelTrainingSave, allowAssetPlanChanges, allowAssetDraftChanges, allowAssetDraftTransitions });\n  if (proposal.ok && proposal.scope.workspaceId === target.scope.workspaceId &&\n      sha256(JSON.stringify(proposal.preview)) === target.fingerprint) return proposal;\n}\n\n'), ('  const document = await store.readDocument(REVIEWS, key);\n  if (!document) return;\n  const {raw, encoded, version, proposal, state} = decodeStoredAssetReview(document.value);\n  const parsed = decodeProposal(proposal, target, true, true, true, true, true, true, true, true,\n    version === 3 || version === 4 || version === 5, true, version === 4 || version === 5, version === 5, true, true, true, true);\n  if (!parsed) throw new Error("Stored plan review is unavailable.");\n  if (encoded && !parsed.requests.some(request => request.operation === "assets.change-draft" || request.operation === "systems.apply-edits"))\n    throw new Error("Stored Asset review encoding is unavailable.");\n  const normalizedState = readState(state, document.revision, parsed.requests.length);\n  const hasRag = parsed.requests.some(request => request.operation === "context.generate-rag");\n  const hasDownloads = parsed.requests.some(request => request.operation === "models.download");\n', '  const document = await store.readDocument(REVIEWS, key);\n  if (!document) return;\n  const {raw, encoded, version, proposal, state} = decodeStoredAssetReview(document.value);\n  const parsed = decodeProposal(proposal, target, true, true, true, true, true, true, true, true,\n    version === 3 || version === 4 || version === 5, true, version === 4 || version === 5, version === 5, true, true, true);\n  if (!parsed) throw new Error("Stored plan review is unavailable.");\n  if (encoded && !parsed.requests.some(request => request.operation === "assets.change-draft"))\n    throw new Error("Stored Asset review encoding is unavailable.");\n  const normalizedState = readState(state, document.revision, parsed.requests.length);\n  const hasRag = parsed.requests.some(request => request.operation === "context.generate-rag");\n  const hasDownloads = parsed.requests.some(request => request.operation === "models.download");\n'), ('    state: normalizedState, record, persistedRecord: encoded ? encodeAssetReview(record) : record };\n}\n\n/** Finite permission facts only; the caller must authorize this exact owner/target first. */\nexport async function readStructuredHeadlessPlanModelPermission(partition: StructuredDocumentStore, target: HeadlessPlanReviewTarget, allowAssetDraftChanges = false, allowAssetDraftTransitions = false, allowSystemDesignChanges = false) {\n  if (!validTarget(target) || partition.organizationId !== target.scope.organizationId) return;\n  const review = await readReview(partition, target, planKey(target));\n  if (review?.requests.some(request => request.operation === "systems.apply-edits") && allowSystemDesignChanges !== true) return;\n  if (review?.requests.some(request => request.operation === "assets.change-draft") && allowAssetDraftChanges !== true) return;\n  if (review?.requests.some(request => request.operation === "assets.transition-draft") && allowAssetDraftTransitions !== true) return;\n  // Existing public approval compositions have no training permission owner.\n  // A stored private preview cannot silently activate that missing policy.\n  if (review?.requests.some(request => request.operation === "models.train" || request.operation === "models.save-training")) return;\n  return review ? {requiresModelRead: review.requests.some(request => request.operation === "context.generate-rag" || request.operation === "context.query" ||\n      request.operation === "systems.apply-edits" && request.input.requiredScopes.includes("model:read")),\n    requiresArtifactWrite: review.requests.some(request => request.operation === "context.save-result"),\n    ...(review.requests.some(request => request.operation === "systems.apply-edits" && request.input.requiredScopes.includes("artifact:read")) ? {requiresArtifactRead: true as const} : {}),\n    ...(review.requests.some(request => request.operation === "models.download" || request.operation === "models.save-download") ? {requiresModelWrite: true as const} : {})} : undefined;\n}\n\n/** Private owning-transaction metadata only. The host must supply current exact\n', '    state: normalizedState, record, persistedRecord: encoded ? encodeAssetReview(record) : record };\n}\n\n/** Finite permission facts only; the caller must authorize this exact owner/target first. */\nexport async function readStructuredHeadlessPlanModelPermission(partition: StructuredDocumentStore, target: HeadlessPlanReviewTarget, allowAssetDraftChanges = false, allowAssetDraftTransitions = false) {\n  if (!validTarget(target) || partition.organizationId !== target.scope.organizationId) return;\n  const review = await readReview(partition, target, planKey(target));\n  if (review?.requests.some(request => request.operation === "assets.change-draft") && allowAssetDraftChanges !== true) return;\n  if (review?.requests.some(request => request.operation === "assets.transition-draft") && allowAssetDraftTransitions !== true) return;\n  // Existing public approval compositions have no training permission owner.\n  // A stored private preview cannot silently activate that missing policy.\n  if (review?.requests.some(request => request.operation === "models.train" || request.operation === "models.save-training")) return;\n  return review ? {requiresModelRead: review.requests.some(request => request.operation === "context.generate-rag" || request.operation === "context.query"),\n    requiresArtifactWrite: review.requests.some(request => request.operation === "context.save-result"),\n    ...(review.requests.some(request => request.operation === "models.download" || request.operation === "models.save-download") ? {requiresModelWrite: true as const} : {})} : undefined;\n}\n\n/** Private owning-transaction metadata only. The host must supply current exact\n'))), 'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts': ('50b86e02d345fb86918931ded13c6ccc3b7dfaea185579c7bc1c262d88557f8b', (('import {readStrictPassiveRecord} from "../../../contracts/shared";\nimport {createStructuredHeadlessAssetPlanChangeStore, inspectStructuredHeadlessAssetPlanChange,\n  type OwnedAssetPlanChanges, type AssetPlanChangeEffect} from "./createStructuredHeadlessAssetPlanChangeStore";\nimport type {HeadlessAssetPlanChangeRequest} from "../../../contracts/headless";\nimport {readHeadlessSystemDesignPlanRequest, headlessOriginalSystemDesignRequest, readHeadlessSystemDesignPreparationRequest,\n  readHeadlessPreparedSystemDesignChange, type HeadlessSystemDesignPlanRequest, type HeadlessPreparedSystemDesignChange} from "../../../contracts/headless";\nimport {copyHeadlessAssetPlanningData, captureHeadlessAssetPlanningMethod, freezeHeadlessAssetPlanningData} from "../../../application/use-cases/asset/headless-asset-planning-data";\n\nconst denied = { kind: "denied" } as const;\n\ntype Authorize = (owner: StructuredDocumentStore, scope: HeadlessOperationScope, request?: HeadlessBuildPlanRequest) => Promise<boolean>;\n', 'import {readStrictPassiveRecord} from "../../../contracts/shared";\nimport {createStructuredHeadlessAssetPlanChangeStore, inspectStructuredHeadlessAssetPlanChange,\n  type OwnedAssetPlanChanges, type AssetPlanChangeEffect} from "./createStructuredHeadlessAssetPlanChangeStore";\nimport type {HeadlessAssetPlanChangeRequest} from "../../../contracts/headless";\n\nconst denied = { kind: "denied" } as const;\n\ntype Authorize = (owner: StructuredDocumentStore, scope: HeadlessOperationScope, request?: HeadlessBuildPlanRequest) => Promise<boolean>;\n'), ('type StepQuery = HeadlessPlanReviewQuery & {\n  readonly approvalRevision: number;\n  readonly step: number;\n};\n/** Original metadata preparation through the supplied platform transaction only.\n * This owner has no mutation method; the original System author commits Save. */\nexport interface OwnedSystemDesignChanges {\n  prepare(owner: StructuredDocumentStore, request: HeadlessSystemDesignPlanRequest, scope: HeadlessOperationScope,\n    isCurrent: () => boolean): Promise<HeadlessPreparedSystemDesignChange | undefined>;\n}\ntype CompiledDataset = Extract<Awaited<ReturnType<PrepareHeadlessDatasetInputsUseCase["execute"]>>, {ok: true}>["prepared"];\nexport type CompileApprovedDataset = (owner: StructuredDocumentStore, request: HeadlessLocalDatasetPlanRequest,\n  scope: HeadlessOperationScope) => Promise<CompiledDataset | undefined>;\nexport type CompileApprovedDatasetResult = (owner: StructuredDocumentStore, request: HeadlessDatasetResultSavePlanRequest,\n', 'type StepQuery = HeadlessPlanReviewQuery & {\n  readonly approvalRevision: number;\n  readonly step: number;\n};\ntype CompiledDataset = Extract<Awaited<ReturnType<PrepareHeadlessDatasetInputsUseCase["execute"]>>, {ok: true}>["prepared"];\nexport type CompileApprovedDataset = (owner: StructuredDocumentStore, request: HeadlessLocalDatasetPlanRequest,\n  scope: HeadlessOperationScope) => Promise<CompiledDataset | undefined>;\nexport type CompileApprovedDatasetResult = (owner: StructuredDocumentStore, request: HeadlessDatasetResultSavePlanRequest,\n'), ('  scope: HeadlessOperationScope) => Promise<CompiledTraining | undefined>;\n\n/** Legacy hosts remain explicitly unable to execute Model-containing plans. */\nexport async function prepareStructuredHeadlessPlanStep(...input: Parameters<typeof prepareStoredPlanStep>) {\n  input[19] = undefined;\n  input[18] = undefined;\n  input[12] = false;\n  input[13] = false;\n  input[14] = undefined;\n', '  scope: HeadlessOperationScope) => Promise<CompiledTraining | undefined>;\n\n/** Legacy hosts remain explicitly unable to execute Model-containing plans. */\nexport async function prepareStructuredHeadlessPlanStep(...input: Parameters<typeof prepareStoredPlanStep>) {\n  input[18] = undefined;\n  input[12] = false;\n  input[13] = false;\n  input[14] = undefined;\n'), ("\n/** Internal opt-in owner; public hosts must not select it before their exact\n * Model admission/status/save composition is qualified. */\nexport async function prepareStructuredHeadlessPlanStepWithModels(...input: Parameters<typeof prepareStoredPlanStep>) {\n  input[19] = undefined;\n  input[18] = undefined;\n  // Preserve the original download-only wrapper's omitted gate. A caller which\n  // opts into reference saving must still be able to explicitly disable downloads.\n  if (input[12] === undefined) input[12] = true;\n", "\n/** Internal opt-in owner; public hosts must not select it before their exact\n * Model admission/status/save composition is qualified. */\nexport async function prepareStructuredHeadlessPlanStepWithModels(...input: Parameters<typeof prepareStoredPlanStep>) {\n  input[18] = undefined;\n  // Preserve the original download-only wrapper's omitted gate. A caller which\n  // opts into reference saving must still be able to explicitly disable downloads.\n  if (input[12] === undefined) input[12] = true;\n"), ('\n/** Internal metadata protocol only. This advertises no route or runtime support.\n * Both older wrappers discard this compiler and refuse the whole training plan. */\nexport async function prepareStructuredHeadlessPlanStepWithTraining(...input: Parameters<typeof prepareStoredPlanStep>) {\n  input[19] = undefined;\n  input[18] = undefined;\n  if (typeof input[14] !== "function" || types.isProxy(input[14])) return;\n  input[15] = false;\n  input[16] = undefined;\n', '\n/** Internal metadata protocol only. This advertises no route or runtime support.\n * Both older wrappers discard this compiler and refuse the whole training plan. */\nexport async function prepareStructuredHeadlessPlanStepWithTraining(...input: Parameters<typeof prepareStoredPlanStep>) {\n  input[18] = undefined;\n  if (typeof input[14] !== "function" || types.isProxy(input[14])) return;\n  input[15] = false;\n  input[16] = undefined;\n'), ('}\n\n/** Separate trusted Save opt-in. Original App publication remains a host duty. */\nexport async function prepareStructuredHeadlessPlanStepWithTrainingSave(...input: Parameters<typeof prepareStoredPlanStep>) {\n  input[19] = undefined;\n  input[18] = undefined;\n  if (input[15] !== true || input[14] !== undefined && (typeof input[14] !== "function" || types.isProxy(input[14]))) return;\n  input[16] = undefined;\n  input[17] = undefined;\n', '}\n\n/** Separate trusted Save opt-in. Original App publication remains a host duty. */\nexport async function prepareStructuredHeadlessPlanStepWithTrainingSave(...input: Parameters<typeof prepareStoredPlanStep>) {\n  input[18] = undefined;\n  if (input[15] !== true || input[14] !== undefined && (typeof input[14] !== "function" || types.isProxy(input[14]))) return;\n  input[16] = undefined;\n  input[17] = undefined;\n'), ('}\n\n/** Private asset owner only. Existing public and Model wrappers stay disabled. */\nexport async function prepareStructuredHeadlessPlanStepWithAssetPlans(...input: Parameters<typeof prepareStoredPlanStep>) {\n  input[19] = undefined;\n  input[18] = undefined;\n  if (!input[16] || types.isProxy(input[16])) return;\n  input[17] = undefined;\n  const prepared = await prepareStoredPlanStep(...input);\n', '}\n\n/** Private asset owner only. Existing public and Model wrappers stay disabled. */\nexport async function prepareStructuredHeadlessPlanStepWithAssetPlans(...input: Parameters<typeof prepareStoredPlanStep>) {\n  input[18] = undefined;\n  if (!input[16] || types.isProxy(input[16])) return;\n  input[17] = undefined;\n  const prepared = await prepareStoredPlanStep(...input);\n'), ('}\n\n/** Separate original authoring capability; older wrappers refuse the whole draft plan. */\nexport async function prepareStructuredHeadlessPlanStepWithAssetDrafts(...input: Parameters<typeof prepareStoredPlanStep>) {\n  input[19] = undefined;\n  input[18] = undefined;\n  if (!input[17] || types.isProxy(input[17])) return;\n  return prepareStoredPlanStep(...input);\n}\n\n/** Separate trusted original review/publication owner; every older wrapper strips it. */\nexport async function prepareStructuredHeadlessPlanStepWithAssetDraftTransitions(...input: Parameters<typeof prepareStoredPlanStep>) {\n  input[19] = undefined;\n  if (!input[18] || types.isProxy(input[18])) return;\n  return prepareStoredPlanStep(...input);\n}\n\n/** Separate opt-in. Every older wrapper discards this owner and refuses the\n * entire new-effect plan, including attempts to execute a different step. */\nexport async function prepareStructuredHeadlessPlanStepWithSystemDesigns(...input: Parameters<typeof prepareStoredPlanStep>) {\n  try {\n    const owner = input[19], prepare = captureHeadlessAssetPlanningMethod<OwnedSystemDesignChanges["prepare"]>(owner, "prepare");\n    if (!prepare || types.isProxy(input[1]) || types.isProxy(input[2]) || typeof input[2] !== "function") return;\n    const query = readStrictPassiveRecord(input[1], ["target", "isCurrent", "approvalRevision", "step"]);\n    const gate = captureHeadlessAssetPlanningMethod<StepQuery["isCurrent"]>(input[1], "isCurrent");\n    if (!gate) return;\n    const target = copyHeadlessAssetPlanningData(query.target) as StepQuery["target"]; freezeHeadlessAssetPlanningData(target);\n    let live = true;\n    const current = () => {try {if (!live) return false; const result: unknown = gate();\n      if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});\n      return live = result === true;} catch {return live = false;}};\n    const authorize = input[2];\n    input[2] = async (...args) => {\n      try {if (!current()) return false;\n        if (await authorize(...args) !== true || !current()) return live = false;\n        return true;\n      } catch {return live = false;}\n    };\n    input[1] = {target, isCurrent: current, approvalRevision: query.approvalRevision as number, step: query.step as number};\n    input[19] = Object.freeze({prepare});\n    return prepareStoredPlanStep(...input);\n  } catch {return;}\n}\n\n/** Prepare the stored request, then independently enforce the same exact plan inside the mutation transaction. */\nasync function prepareStoredPlanStep(\n', '}\n\n/** Separate original authoring capability; older wrappers refuse the whole draft plan. */\nexport async function prepareStructuredHeadlessPlanStepWithAssetDrafts(...input: Parameters<typeof prepareStoredPlanStep>) {\n  input[18] = undefined;\n  if (!input[17] || types.isProxy(input[17])) return;\n  return prepareStoredPlanStep(...input);\n}\n\n/** Separate trusted original review/publication owner; every older wrapper strips it. */\nexport async function prepareStructuredHeadlessPlanStepWithAssetDraftTransitions(...input: Parameters<typeof prepareStoredPlanStep>) {\n  if (!input[18] || types.isProxy(input[18])) return;\n  return prepareStoredPlanStep(...input);\n}\n\n/** Prepare the stored request, then independently enforce the same exact plan inside the mutation transaction. */\nasync function prepareStoredPlanStep(\n'), ('  allowModelTrainingSave = false,\n  assetChanges?: OwnedAssetPlanChanges,\n  assetDraftChanges?: OwnedAssetDraftChanges,\n  assetDraftTransitions?: OwnedAssetDraftTransitions,\n  systemDesigns?: OwnedSystemDesignChanges,\n) {\n  const { approvalRevision, step, isCurrent } = query;\n  const target: HeadlessPlanReviewTarget = { ...query.target, scope: { ...query.target.scope } };\n  const compileSystemDesign = captureHeadlessAssetPlanningMethod<OwnedSystemDesignChanges["prepare"]>(systemDesigns, "prepare");\n  if (compileSystemDesign) freezeHeadlessAssetPlanningData(target);\n  const ownedTransaction = documents.runInOwnedTransaction?.bind(documents);\n  const stableReads = documents.publishWithStableReads?.bind(documents);\n  if (!ownedTransaction || documents.organizationId !== undefined || !isCurrent() ||\n      (publication === "stable-reads" && !stableReads) ||\n', '  allowModelTrainingSave = false,\n  assetChanges?: OwnedAssetPlanChanges,\n  assetDraftChanges?: OwnedAssetDraftChanges,\n  assetDraftTransitions?: OwnedAssetDraftTransitions,\n) {\n  const { approvalRevision, step, isCurrent } = query;\n  const target: HeadlessPlanReviewTarget = { ...query.target, scope: { ...query.target.scope } };\n  const ownedTransaction = documents.runInOwnedTransaction?.bind(documents);\n  const stableReads = documents.publishWithStableReads?.bind(documents);\n  if (!ownedTransaction || documents.organizationId !== undefined || !isCurrent() ||\n      (publication === "stable-reads" && !stableReads) ||\n'), ('    if (!isCurrent() || !await authorize(owner, target.scope) || !isCurrent()) return;\n    const partition = owner.forOrganization(target.scope.organizationId);\n    const approved = await readStructuredApprovedPlan(partition, target, approvalRevision, step);\n    if (!approved || !isCurrent() || !timestampBefore(approved.expiresAt)) return;\n    if (!compileSystemDesign && approved.requests.some(candidate => candidate.operation === "systems.apply-edits")) return;\n    // Asset writes require their separately qualified private owner. Legacy\n    // preparation must never treat a new asset intent as a System operation.\n    if (!assetDraftTransitions && approved.requests.some(candidate => candidate.operation === "assets.transition-draft")) return;\n    if (!assetDraftChanges && approved.requests.some(candidate => candidate.operation === "assets.change-draft")) return;\n', '    if (!isCurrent() || !await authorize(owner, target.scope) || !isCurrent()) return;\n    const partition = owner.forOrganization(target.scope.organizationId);\n    const approved = await readStructuredApprovedPlan(partition, target, approvalRevision, step);\n    if (!approved || !isCurrent() || !timestampBefore(approved.expiresAt)) return;\n    // Asset writes require their separately qualified private owner. Legacy\n    // preparation must never treat a new asset intent as a System operation.\n    if (!assetDraftTransitions && approved.requests.some(candidate => candidate.operation === "assets.transition-draft")) return;\n    if (!assetDraftChanges && approved.requests.some(candidate => candidate.operation === "assets.change-draft")) return;\n'), ('    if (!allowModelTrainingSave && approved.requests.some(candidate => candidate.operation === "models.save-training")) return;\n    if (!compileTraining && approved.requests.some(candidate => candidate.operation === "models.train")) return;\n    if (allowModelDownload !== true && approved.requests.some(candidate => candidate.operation === "models.download")) return;\n    if ((allowModelReferenceSave !== true || !contextResultRootDirectory) && approved.requests.some(candidate => candidate.operation === "models.save-download")) return;\n    let request = approved.requests[step - 1];\n    if (request?.operation === "systems.apply-edits") {\n      const captured = readHeadlessSystemDesignPlanRequest(copyHeadlessAssetPlanningData(request), target.hostIncarnationId);\n      if (!captured.ok) return;\n      request = captured.request; freezeHeadlessAssetPlanningData(request);\n    }\n    if (!request || (!allowLocalFileSave && approved.requests.some(candidate => candidate.operation === "data.save-local-source")) ||\n        (!publishProvider && approved.requests.some(candidate => candidate.operation === "data.save-provider-source")) ||\n        (!compileDataset && approved.requests.some(candidate => candidate.operation === "data.prepare-local-dataset")) ||\n        (!compileResult && approved.requests.some(candidate => candidate.operation === "data.save-prepared-dataset")) ||\n', '    if (!allowModelTrainingSave && approved.requests.some(candidate => candidate.operation === "models.save-training")) return;\n    if (!compileTraining && approved.requests.some(candidate => candidate.operation === "models.train")) return;\n    if (allowModelDownload !== true && approved.requests.some(candidate => candidate.operation === "models.download")) return;\n    if ((allowModelReferenceSave !== true || !contextResultRootDirectory) && approved.requests.some(candidate => candidate.operation === "models.save-download")) return;\n    const request = approved.requests[step - 1];\n    if (!request || (!allowLocalFileSave && approved.requests.some(candidate => candidate.operation === "data.save-local-source")) ||\n        (!publishProvider && approved.requests.some(candidate => candidate.operation === "data.save-provider-source")) ||\n        (!compileDataset && approved.requests.some(candidate => candidate.operation === "data.prepare-local-dataset")) ||\n        (!compileResult && approved.requests.some(candidate => candidate.operation === "data.save-prepared-dataset")) ||\n'), ('        (!contextResultRootDirectory && approved.requests.some(candidate => candidate.operation === "context.save-result")) ||\n        (!compileQuery && approved.requests.some(candidate => candidate.operation === "context.query")) ||\n        ((request.operation === "data.save-local-source" || request.operation === "data.save-provider-source" ||\n          request.operation === "data.prepare-local-dataset" || request.operation === "data.save-prepared-dataset" ||\n          request.operation === "context.generate-pack" || request.operation === "context.generate-rag" || request.operation === "context.save-result" || request.operation === "context.query" || request.operation === "models.download" || request.operation === "models.save-download" || request.operation === "models.train" || request.operation === "models.save-training" || request.operation === "assets.change-plan" || request.operation === "assets.change-draft" || request.operation === "assets.transition-draft" || request.operation === "systems.apply-edits") &&\n          !await authorize(owner, target.scope, request))) return;\n    for (let index = 0; index < step - 1; index++) {\n      const previous = approved.requests[index];\n      if (!previous) return;\n', '        (!contextResultRootDirectory && approved.requests.some(candidate => candidate.operation === "context.save-result")) ||\n        (!compileQuery && approved.requests.some(candidate => candidate.operation === "context.query")) ||\n        ((request.operation === "data.save-local-source" || request.operation === "data.save-provider-source" ||\n          request.operation === "data.prepare-local-dataset" || request.operation === "data.save-prepared-dataset" ||\n          request.operation === "context.generate-pack" || request.operation === "context.generate-rag" || request.operation === "context.save-result" || request.operation === "context.query" || request.operation === "models.download" || request.operation === "models.save-download" || request.operation === "models.train" || request.operation === "models.save-training" || request.operation === "assets.change-plan" || request.operation === "assets.change-draft" || request.operation === "assets.transition-draft") &&\n          !await authorize(owner, target.scope, request))) return;\n    for (let index = 0; index < step - 1; index++) {\n      const previous = approved.requests[index];\n      if (!previous) return;\n'), ('          : await hasStructuredHeadlessOperationReceipt(partition, target.scope, previous.operation,\n          stepKey(target, previous, index + 1), sum(serializeHeadlessMutationInput(previous)));\n      if (!received) return;\n      if (!isCurrent() || !timestampBefore(approved.expiresAt)) return;\n    }\n    if (request.operation === "systems.apply-edits") {\n      if (!compileSystemDesign) return;\n      const original = headlessOriginalSystemDesignRequest(request);\n      const received = await hasStructuredHeadlessOperationReceipt(partition, target.scope, request.operation,\n        stepKey(target, request, step), sum(serializeHeadlessMutationInput(original)));\n      if (!isCurrent() || !timestampBefore(approved.expiresAt)) return;\n      // Successful Save advances the source. Its exact causal receipt replays\n      // under current permission without requiring the old base to exist again.\n      if (!received) {\n        const {previewDigest: _digest, ...input} = original.input;\n        const expected = readHeadlessSystemDesignPreparationRequest({version: original.version, operation: "systems.prepare-design-change", input}, target.hostIncarnationId);\n        if (!expected.ok) return;\n        const raw = await compileSystemDesign(owner, request, target.scope, isCurrent);\n        if (!isCurrent()) return;\n        // Capture before any later policy wait can substitute the original result.\n        const prepared = readHeadlessPreparedSystemDesignChange(copyHeadlessAssetPlanningData(raw), expected.request);\n        if (serializeHeadlessMutationInput(prepared.proposal.request) !== serializeHeadlessMutationInput(original) ||\n            !isDeepStrictEqual(prepared.requiredScopes, request.input.requiredScopes) || !isDeepStrictEqual(prepared.summary, request.input.summary) ||\n            !isCurrent() || !timestampBefore(approved.expiresAt)) return;\n      }\n      // Compilation and receipt lookup both await original owners. Permission\n      // loss there must deny before the mutation, not only its later response.\n      if (!await authorize(owner, target.scope, request) || !isCurrent() || !timestampBefore(approved.expiresAt)) return;\n    }\n    const contextModel = approved.contextModels.find(binding => binding.step === step)?.model;\n    if (request.operation === "context.generate-rag" && !contextModel) return;\n    if (request.operation === "models.download" && approved.modelDownloads.find(binding => binding.step === step)?.manifestDigest !==\n', '          : await hasStructuredHeadlessOperationReceipt(partition, target.scope, previous.operation,\n          stepKey(target, previous, index + 1), sum(serializeHeadlessMutationInput(previous)));\n      if (!received) return;\n      if (!isCurrent() || !timestampBefore(approved.expiresAt)) return;\n    }\n    const contextModel = approved.contextModels.find(binding => binding.step === step)?.model;\n    if (request.operation === "context.generate-rag" && !contextModel) return;\n    if (request.operation === "models.download" && approved.modelDownloads.find(binding => binding.step === step)?.manifestDigest !==\n'), ('    },\n  };\n  return {\n    kind: "system" as const,\n    request: structuredClone(request.operation === "systems.apply-edits" ? headlessOriginalSystemDesignRequest(request) : request), isCurrent: current, operations, expiresAt: prepared.expiresAt,\n    publishIfCurrent: (publish: () => boolean) => publishIfCurrent(publish),\n  };\n}\n\n', '    },\n  };\n  return {\n    kind: "system" as const,\n    request: structuredClone(request), isCurrent: current, operations, expiresAt: prepared.expiresAt,\n    publishIfCurrent: (publish: () => boolean) => publishIfCurrent(publish),\n  };\n}\n\n'))), 'modules/hosts/shared/composition/headlessPlanReview.ts': ('28c86295ce748510dc0226b21c48b4cb1d0af657a406284a4a3934aaccb8b0f4', (('  for (const request of requests) {\n    const { operation, input } = request;\n    if (!isCurrent() || input.workspaceId !== workspaceId) return false;\n    // Private asset ownership is not enabled by any existing public validator.\n    if (operation === "systems.apply-edits" || operation === "assets.change-plan" || operation === "assets.change-draft" || operation === "assets.transition-draft") return false;\n    if (operation === "models.save-training") {\n      if (typeof validateTrainingSave !== "function") return false;\n      const eligible = await validateTrainingSave(request);\n      if (!isCurrent() || eligible !== true) return isCurrent() ? eligible : false;\n', '  for (const request of requests) {\n    const { operation, input } = request;\n    if (!isCurrent() || input.workspaceId !== workspaceId) return false;\n    // Private asset ownership is not enabled by any existing public validator.\n    if (operation === "assets.change-plan" || operation === "assets.change-draft" || operation === "assets.transition-draft") return false;\n    if (operation === "models.save-training") {\n      if (typeof validateTrainingSave !== "function") return false;\n      const eligible = await validateTrainingSave(request);\n      if (!isCurrent() || eligible !== true) return isCurrent() ? eligible : false;\n'),)), 'modules/ui/shared/headless/HeadlessPlanApprovalDialog.tsx': ('31a0ac0052bc3d313000c8206b93c6b87079a9e06829875a3e283d94f48201bd', (('  const trainedModelSaving = view.preview.steps.some(step => step.operation === "models.save-training");\n  const assetPlanChanges = view.preview.steps.some(step => step.operation === "assets.change-plan");\n  const assetDraftTransitions = view.preview.steps.some(step => step.operation === "assets.transition-draft");\n  const assetDraftChanges = view.preview.steps.some(step => step.operation === "assets.change-draft");\n  const systemDesignChanges = view.preview.steps.some(step => step.operation === "systems.apply-edits");\n  const systemModelRead = view.preview.steps.some(step => step.operation === "systems.apply-edits" && step.requiredScopes.includes("model:read"));\n  const systemArtifactRead = view.preview.steps.some(step => step.operation === "systems.apply-edits" && step.requiredScopes.includes("artifact:read"));\n  const processing = datasetProcessing || contextProcessing || ragProcessing || contextQuerying || modelDownloading || modelTraining;\n  const approval = mode === "whole-plan" ? { kind: "approve", mode } as const\n    : { kind: "approve", mode, step: state.approvedSteps + 1 } as const;\n  return <>\n    <p>Requested by Client {view.selection.registeredClientId.slice(0, 8)}</p>\n    <ul aria-label="Permissions and limits">\n      <li>{contextQuerying ? "Run only the work shown below in this workspace." : `${processing || assetDraftTransitions ? "Perform" : "Save"} only the changes shown below in this workspace.`}</li>\n      {systemDesignChanges ? <>\n        <li>Read the selected saved system and asset definitions. Save only the exact design changes listed below.</li>\n        <li>Each listed batch is one saved revision. Check the saved source and your permissions again before saving. A repeated request returns its existing saved result.</li>\n        {systemModelRead ? <li>Read the selected Model records to check the design. No model is loaded, trained or run.</li> : null}\n        {systemArtifactRead ? <li>Read the saved Data and Context references needed to check the design. Do not return file contents or source text.</li> : null}\n        <li>Removing an asset also removes its child assets and connected bindings. The total removal counts are shown for each change.</li>\n        <li>Building, testing, running, publication, downloads and window control need separate permission.</li>\n      </> : null}\n      {assetPlanChanges ? <>\n        <li>Read the selected assets and saved composition plan in this workspace. Save only the listed plan changes.</li>\n        <li>Recheck your permissions and the exact source before each new save. Repeating a saved change returns its existing result.</li>\n        <li>Validation checks the plan structure. Building, running, publishing and changing asset definitions need separate permission.</li>\n', '  const trainedModelSaving = view.preview.steps.some(step => step.operation === "models.save-training");\n  const assetPlanChanges = view.preview.steps.some(step => step.operation === "assets.change-plan");\n  const assetDraftTransitions = view.preview.steps.some(step => step.operation === "assets.transition-draft");\n  const assetDraftChanges = view.preview.steps.some(step => step.operation === "assets.change-draft");\n  const processing = datasetProcessing || contextProcessing || ragProcessing || contextQuerying || modelDownloading || modelTraining;\n  const approval = mode === "whole-plan" ? { kind: "approve", mode } as const\n    : { kind: "approve", mode, step: state.approvedSteps + 1 } as const;\n  return <>\n    <p>Requested by Client {view.selection.registeredClientId.slice(0, 8)}</p>\n    <ul aria-label="Permissions and limits">\n      <li>{contextQuerying ? "Run only the work shown below in this workspace." : `${processing || assetDraftTransitions ? "Perform" : "Save"} only the changes shown below in this workspace.`}</li>\n      {assetPlanChanges ? <>\n        <li>Read the selected assets and saved composition plan in this workspace. Save only the listed plan changes.</li>\n        <li>Recheck your permissions and the exact source before each new save. Repeating a saved change returns its existing result.</li>\n        <li>Validation checks the plan structure. Building, running, publishing and changing asset definitions need separate permission.</li>\n'), ('            Chunk size: {step.input.settings.chunkCharacters} characters.\n            {" "}Overlap: {step.input.settings.overlapCharacters} characters. Maximum chunks: {step.input.settings.maximumChunks}.</div>\n          <div>{step.operation === "context.generate-rag" ? "Use local embeddings." : "No summarization or model calls."}\n            {" "}Result review and a separate save request are required.</div>\n        </> : step.operation === "systems.apply-edits" ? <>\n          <strong>Save system design changes</strong>\n          <div>Saved system: {step.input.systemId}. Saved revision: {step.input.baseRevisionId}. Record version: {step.input.baseRecordRevision}.</div>\n          <div>{step.input.summary.editCount} edits. {step.input.summary.removedInstanceCount || step.input.summary.removedBindingCount\n            ? <>Remove {step.input.summary.removedInstanceCount} assets in total, including child assets, and {step.input.summary.removedBindingCount} connected bindings.</>\n            : <>No assets or bindings will be removed.</>}</div>\n          <div>Validation: {step.input.summary.validation === "valid" ? "Passed" : "Passed with warnings"}. Execution has not been checked.</div>\n          <ul aria-label="System design edits">{step.input.edits.map((edit, editIndex) => <li key={editIndex}>\n            {edit.kind === "add" ? <>Add asset {edit.instanceId}: {edit.definitionId}@{edit.version}.\n              Parent: {edit.parentInstanceId}. Section: {edit.slotId}. Position: {edit.order}.\n              <pre>{JSON.stringify(edit.configuration, null, 2)}</pre></>\n              : edit.kind === "configure" ? <>Update asset {edit.instanceId}. <pre>{JSON.stringify(edit.values, null, 2)}</pre></>\n              : edit.kind === "connect" ? <>Connect {edit.sourceInstanceId}/{edit.sourcePortId} to {edit.targetInstanceId}/{edit.targetPortId}.\n                Connection: {edit.bindingId}. Type: {edit.bindingKind}.</>\n              : edit.kind === "move" ? <>Move asset {edit.instanceId} into {edit.parentInstanceId}, section {edit.slotId}, position {edit.order}.</>\n              : <>Remove asset {edit.instanceId} and all its child assets.</>}\n          </li>)}</ul>\n        </> : <>\n          <strong>{step.operation === "systems.create" ? "Create " : step.operation === "systems.clone" ? "Copy as " : "Rename to "}\n            {step.input.name}</strong>\n          {"templateId" in step.input ? <div>Template: {step.input.templateId}</div>\n', '            Chunk size: {step.input.settings.chunkCharacters} characters.\n            {" "}Overlap: {step.input.settings.overlapCharacters} characters. Maximum chunks: {step.input.settings.maximumChunks}.</div>\n          <div>{step.operation === "context.generate-rag" ? "Use local embeddings." : "No summarization or model calls."}\n            {" "}Result review and a separate save request are required.</div>\n        </> : <>\n          <strong>{step.operation === "systems.create" ? "Create " : step.operation === "systems.clone" ? "Copy as " : "Rename to "}\n            {step.input.name}</strong>\n          {"templateId" in step.input ? <div>Template: {step.input.templateId}</div>\n'))), 'modules/contracts/headless/index.ts': ('3e121574c8aa0db65de42df7e7d9ce8a99ce1b46afcec11af33655ca5065c7d8', (('export * from "./headless-asset-draft-transition";\nexport * from "./headless-asset-window";\nexport * from "./headless-system-lifecycle-inputs";\nexport * from "./headless-system-design-preparation";\nexport * from "./headless-system-design-plan";\n', 'export * from "./headless-asset-draft-transition";\nexport * from "./headless-asset-window";\nexport * from "./headless-system-lifecycle-inputs";\nexport * from "./headless-system-design-preparation";\n'),))}

# Private exact System design preparation; no public advertisement or effects.
SYSTEM_DESIGN_PREPARATION_CODE = ('modules/contracts/headless/headless-system-design-preparation.ts', 'modules/application/use-cases/system-builder/headless-system-design-preparation.use-case.ts')
SYSTEM_DESIGN_PREPARATION_TESTS = ('modules/contracts/headless/tests/headless-system-design-preparation.unit.test.ts', 'modules/application/use-cases/system-builder/tests/headless-system-design-preparation.unit.test.ts', 'modules/application/use-cases/system-builder/tests/headless-semantic-edit.unit.test.ts', 'modules/application/use-cases/system-builder/tests/headless-system-authoring.unit.test.ts', 'modules/contracts/headless/tests/headless-semantic-batch.unit.test.ts', 'modules/contracts/shared/passive-data.unit.test.ts')
SYSTEM_DESIGN_PREPARATION_FIXTURE = 'modules/application/use-cases/system-builder/tests/headless-system-design-preparation.fixture.ts'
SYSTEM_DESIGN_PREPARATION_INDEXES = ('modules/contracts/headless/index.ts', 'modules/application/use-cases/system-builder/index.ts')
SYSTEM_DESIGN_PREPARATION_CONTROLLER = 'dev-tools/helpers/tests/test_control_plane_headless_system_design_preparation.py'
SYSTEM_DESIGN_PREPARATION_REQUIRED = ('modules/contracts/headless/headless-system-design-preparation.ts', 'modules/application/use-cases/system-builder/headless-system-design-preparation.use-case.ts', 'modules/contracts/headless/tests/headless-system-design-preparation.unit.test.ts', 'modules/application/use-cases/system-builder/tests/headless-system-design-preparation.unit.test.ts', 'modules/application/use-cases/system-builder/tests/headless-semantic-edit.unit.test.ts', 'modules/application/use-cases/system-builder/tests/headless-system-authoring.unit.test.ts', 'modules/contracts/headless/tests/headless-semantic-batch.unit.test.ts', 'modules/contracts/shared/passive-data.unit.test.ts', 'modules/contracts/headless/index.ts', 'modules/application/use-cases/system-builder/index.ts', 'modules/application/use-cases/system-builder/tests/headless-system-design-preparation.fixture.ts')
SYSTEM_DESIGN_PREPARATION_SCOPE = ('modules/contracts/headless/headless-system-design-preparation.ts', 'modules/contracts/headless/tests/headless-system-design-preparation.unit.test.ts', 'modules/contracts/headless/index.ts', 'modules/application/use-cases/system-builder/headless-system-design-preparation.use-case.ts', 'modules/application/use-cases/system-builder/tests/headless-system-design-preparation.unit.test.ts', 'modules/application/use-cases/system-builder/tests/headless-system-design-preparation.fixture.ts', 'modules/application/use-cases/system-builder/index.ts', 'modules/application/use-cases/README.md', 'modules/contracts/README.md', 'docs/adr/ADR-0047-headless-system-builder-delegation.md', 'docs/security/headless-system-builder-threat-model.md', 'dev-tools/README.md', 'docs/diagnostics/ai-development-control-plane.md', 'dev-tools/helpers/control_plane/catalog.py', 'dev-tools/helpers/tests/test_control_plane_headless_system_design_preparation.py')
SYSTEM_DESIGN_PREPARATION_GUARDS = {'modules/contracts/headless/index.ts': ('679c262291ef40d13bd7419ce9ee8219661476a3fabce4d21ad6180ea121bdf3', (('export * from "./headless-system-design-preparation";\n', ''),)), 'modules/application/use-cases/system-builder/index.ts': ('6f5baa08a8eff40c7d8ead1b9bbd246c8fc1c0bd772ad69ce27d09f413eea08a', (('export * from "./headless-system-design-preparation.use-case";\n', ''),))}

# Read-only System lifecycle input cohort; broader barrel changes retain normal coverage.
SYSTEM_LIFECYCLE_INPUTS_CODE = ('modules/contracts/headless/headless-system-lifecycle-inputs.ts', 'modules/application/use-cases/system-builder/headless-system-lifecycle-inputs.use-case.ts')
SYSTEM_LIFECYCLE_INPUTS_TESTS = ('modules/contracts/headless/tests/headless-system-lifecycle-inputs.unit.test.ts', 'modules/application/use-cases/system-builder/tests/headless-system-lifecycle-inputs.unit.test.ts', 'modules/application/use-cases/system-build/tests/system-build-use-cases.unit.test.ts', 'modules/application/use-cases/system-build/tests/guided-system-build.use-cases.unit.test.ts', 'modules/application/use-cases/system-builder/tests/headless-system-authoring.unit.test.ts', 'modules/contracts/shared/passive-data.unit.test.ts')
SYSTEM_LIFECYCLE_INPUTS_INDEXES = ('modules/contracts/headless/index.ts', 'modules/application/use-cases/system-builder/index.ts')
SYSTEM_LIFECYCLE_INPUTS_CONTROLLER = 'dev-tools/helpers/tests/test_control_plane_headless_system_lifecycle.py'
SYSTEM_LIFECYCLE_INPUTS_REQUIRED = SYSTEM_LIFECYCLE_INPUTS_CODE + SYSTEM_LIFECYCLE_INPUTS_TESTS + SYSTEM_LIFECYCLE_INPUTS_INDEXES
SYSTEM_LIFECYCLE_INPUTS_SCOPE = ('modules/contracts/headless/headless-system-lifecycle-inputs.ts', 'modules/application/use-cases/system-builder/headless-system-lifecycle-inputs.use-case.ts', 'modules/contracts/headless/tests/headless-system-lifecycle-inputs.unit.test.ts', 'modules/application/use-cases/system-builder/tests/headless-system-lifecycle-inputs.unit.test.ts', 'modules/contracts/headless/index.ts', 'modules/application/use-cases/system-builder/index.ts', 'modules/application/use-cases/README.md', 'dev-tools/README.md', 'docs/diagnostics/ai-development-control-plane.md', 'docs/adr/ADR-0047-headless-system-builder-delegation.md', 'dev-tools/helpers/control_plane/catalog.py', 'dev-tools/helpers/tests/test_control_plane_headless_system_lifecycle.py')
SYSTEM_LIFECYCLE_INPUTS_GUARDS = {
    'modules/contracts/headless/index.ts': ('afdc2bffab013eb43ae4a5cb8fdd6fc7edcc89d08b51764ac422ae85e76a7247', (('export * from "./headless-system-lifecycle-inputs";\n', ""),)),
    'modules/application/use-cases/system-builder/index.ts': ('7c33e00e051f3099d1d1f8cf4260c74fa36960c3fc97f534ec7cdbd45e79fe42', (('export * from "./headless-system-lifecycle-inputs.use-case";\n', ""),)),
}



# Exact passive System lifecycle public bridge; unrelated edits keep normal coverage.
SYSTEM_LIFECYCLE_PUBLIC_CODE = ('modules/contracts/headless/headless-system-lifecycle-inputs.ts',
 'modules/contracts/headless/headless-read-request.ts',
 'modules/contracts/headless/headless-read-result.ts',
 'modules/hosts/shared/composition/headlessSystemLifecycleInputs.ts',
 'modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts',
 'modules/hosts/desktop/composition/composeDesktopHost.ts',
 'modules/hosts/server/composition/composeManagedAgentReads.ts',
 'modules/hosts/server/composition/composeServerHost.ts',
 'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
 'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
 'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts')
SYSTEM_LIFECYCLE_PUBLIC_NEW_TESTS = ('modules/contracts/headless/tests/headless-system-lifecycle-public-read.unit.test.ts',
 'modules/hosts/shared/composition/tests/headless-system-lifecycle-inputs.unit.test.ts',
 'modules/adapters/transport/api-express/headless/tests/managed-headless-system-lifecycle-routes.integration.test.ts',
 'modules/adapters/transport/headless-mcp/tests/headless-system-lifecycle-inputs.unit.test.ts')
SYSTEM_LIFECYCLE_PUBLIC_TESTS = ('modules/contracts/headless/tests/headless-system-lifecycle-public-read.unit.test.ts',
 'modules/hosts/shared/composition/tests/headless-system-lifecycle-inputs.unit.test.ts',
 'modules/adapters/transport/api-express/headless/tests/managed-headless-system-lifecycle-routes.integration.test.ts',
 'modules/adapters/transport/headless-mcp/tests/headless-system-lifecycle-inputs.unit.test.ts',
 'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts',
 'modules/contracts/headless/tests/headless-read-request.unit.test.ts',
 'modules/hosts/desktop/composition/tests/desktop-headless-reads.unit.test.ts',
 'modules/hosts/server/composition/tests/managed-headless-agent-reads.unit.test.ts',
 'modules/contracts/headless/tests/headless-system-lifecycle-inputs.unit.test.ts',
 'modules/application/use-cases/system-builder/tests/headless-system-lifecycle-inputs.unit.test.ts',
 'modules/application/use-cases/system-build/tests/guided-system-build.use-cases.unit.test.ts',
 'modules/adapters/transport/headless-mcp/tests/headless-asset-plan-inputs.unit.test.ts')
SYSTEM_LIFECYCLE_PUBLIC_CONTROLLER = 'dev-tools/helpers/tests/test_control_plane_headless_system_lifecycle_public.py'
SYSTEM_LIFECYCLE_PUBLIC_REQUIRED = ('modules/contracts/headless/headless-system-lifecycle-inputs.ts',
 'modules/contracts/headless/headless-read-request.ts',
 'modules/contracts/headless/headless-read-result.ts',
 'modules/hosts/shared/composition/headlessSystemLifecycleInputs.ts',
 'modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts',
 'modules/hosts/desktop/composition/composeDesktopHost.ts',
 'modules/hosts/server/composition/composeManagedAgentReads.ts',
 'modules/hosts/server/composition/composeServerHost.ts',
 'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
 'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
 'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
 'modules/contracts/headless/tests/headless-system-lifecycle-public-read.unit.test.ts',
 'modules/hosts/shared/composition/tests/headless-system-lifecycle-inputs.unit.test.ts',
 'modules/adapters/transport/api-express/headless/tests/managed-headless-system-lifecycle-routes.integration.test.ts',
 'modules/adapters/transport/headless-mcp/tests/headless-system-lifecycle-inputs.unit.test.ts',
 'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts')
SYSTEM_LIFECYCLE_PUBLIC_SCOPE = ('modules/contracts/headless/headless-system-lifecycle-inputs.ts',
 'modules/contracts/headless/headless-read-request.ts',
 'modules/contracts/headless/headless-read-result.ts',
 'modules/contracts/headless/tests/headless-system-lifecycle-public-read.unit.test.ts',
 'modules/hosts/shared/composition/headlessSystemLifecycleInputs.ts',
 'modules/hosts/shared/composition/tests/headless-system-lifecycle-inputs.unit.test.ts',
 'modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts',
 'modules/hosts/desktop/composition/composeDesktopHost.ts',
 'modules/hosts/server/composition/composeManagedAgentReads.ts',
 'modules/hosts/server/composition/composeServerHost.ts',
 'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
 'modules/adapters/transport/api-express/headless/tests/managed-headless-system-lifecycle-routes.integration.test.ts',
 'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
 'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
 'modules/adapters/transport/headless-mcp/tests/headless-system-lifecycle-inputs.unit.test.ts',
 'modules/hosts/shared/composition/README.md',
 'modules/hosts/desktop/README.md',
 'modules/hosts/server/README.md',
 'modules/adapters/transport/headless-mcp/README.md',
 'modules/adapters/transport/api-express/README.md',
 'skills/control-ai-system-builder/references/build-plans.md',
 'skills/control-ai-system-builder/references/mcp-tools.json',
 'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts',
 'docs/adr/ADR-0047-headless-system-builder-delegation.md',
 'docs/security/headless-system-builder-threat-model.md',
 'docs/diagnostics/ai-development-control-plane.md',
 'dev-tools/README.md',
 'dev-tools/helpers/control_plane/catalog.py',
 'dev-tools/helpers/tests/test_control_plane_headless_system_lifecycle_public.py',
 'modules/contracts/headless/tests/headless-read-request.unit.test.ts')
SYSTEM_LIFECYCLE_PUBLIC_GUARDS = {'modules/contracts/headless/headless-system-lifecycle-inputs.ts': ('6ab5f967b3ad7fb0b6e1957dae17e286ead9784bfcfe51af01b021e1a0dbe841', (('  if (new TextEncoder().encode(JSON.stringify(result)).length > HEADLESS_SYSTEM_LIFECYCLE_REPLY_BYTES) fail();\n  return result;\n}\n\n/** Decode and detach the entire reply before another authority callback. Node\n * entry points must reject proxies before invoking the portable passive codec. */\nexport function readHeadlessSystemLifecycleInputsReply(raw: unknown, request: HeadlessSystemLifecycleInputsRequest) {\n  const unavailable = {ok: false, code: "headless.unavailable"} as const;\n  try {\n    const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["ok", "code", "operation", "value"]);\n    if (row.ok === false) {\n      if (Object.keys(row).length !== 2) return unavailable;\n      if (row.code === "headless.forbidden" || row.code === "headless.not-found") return {ok: false, code: row.code} as const;\n      return unavailable;\n    }\n    if (row.ok !== true || Object.keys(row).length !== 3 || row.operation !== request.operation) return unavailable;\n    return {ok: true, operation: request.operation, value: readHeadlessSystemLifecycleInputs(row.value, request)} as const;\n  } catch {return unavailable;}\n}\n', '  if (new TextEncoder().encode(JSON.stringify(result)).length > HEADLESS_SYSTEM_LIFECYCLE_REPLY_BYTES) fail();\n  return result;\n}\n'),)), 'modules/contracts/headless/headless-read-request.ts': ('4b6e3b820ae7a8b1974bddad9d8794d43e40dfa4ebf20d867c9ca0beb78248a4', ()), 'modules/contracts/headless/headless-read-result.ts': ('e3222a8bf5df0e5446d2214be3c894e74737a094c98a746b03e3670211004ab4', ()), 'modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts': ('ed0b8eff18f78d754c8667da685c5e0983c11741dd6f12aa468adf9ba3bb2016', ()), 'modules/hosts/desktop/composition/composeDesktopHost.ts': ('fe8fd4c865c571b091451f9dc99cde9511395a0865c6bff9d2ec616fa9fce90f', ()), 'modules/hosts/server/composition/composeManagedAgentReads.ts': ('62799f5987abccac94b088e7f972ea24be2b611c1dadae2ae5cbd2461e541527', ()), 'modules/hosts/server/composition/composeServerHost.ts': ('adf221488515c7cc62695b56e7f6349722742a6704590a7225c9237fddfb21a0', ()), 'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts': ('75adb2c041e905140625d2c411bd7902460168bab88b38624594d8ad883f6fb3', ()), 'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts': ('752aaef477c1a0d457cb88d8645ced20de25f9c8cff13c158e208c1677220440', ()), 'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts': ('460178d8f87dd99983fe59a22dc07b10b7cffd12fa1c6a8403b6353b6b540dbe', ())}


def _asset_review_order_only(root: Path, paths: list[str]) -> bool:
    """Permit the new codec to evolve; protect every unrelated original gate."""
    name = ASSET_REVIEW_ORDER_REQUIRED[0]
    if name not in paths:
        return True
    try:
        target = root
        for part in name.split("/"):
            target = target / part
            facts = target.lstat()
            if stat.S_ISLNK(facts.st_mode) or getattr(facts, "st_file_attributes", 0) & 0x400:
                return False
        with confined_path(root, name).open("rb") as stream:
            payload = stream.read(2 * 1024 * 1024 + 1)
        if len(payload) > 2 * 1024 * 1024:
            return False
        source = payload.decode("utf-8").replace("\r\n", "\n")
        begin, end = "/** JSONB can reorder nested objects.", "/** Metadata only inside the owned transaction."
        if source.count(begin) != 1 or source.count(end) != 1:
            return False
        start, stop = source.index(begin), source.index(end)
        if not 0 < stop - start <= 64 * 1024:
            return False
        guards = {name: ("dee3ef8df82c301581afbcac3e9ab74318c5fc25b189c71f9df0cfa2ef007af5", (
            (source[start:stop], ""),
            ("parseHeadlessBuildPlanProposal, HEADLESS_PLAN_REVIEW_MAX_REQUEST_BYTES, type HeadlessBuildPlanRequest",
             "parseHeadlessBuildPlanProposal, type HeadlessBuildPlanRequest"),
            ('        const stored: StoredRecordValue = proposal.requests.some(request => request.operation === "assets.change-draft")\n'
             '          ? encodeAssetReview(record) : record;\n'
             '        await store.writeDocument(REVIEWS, key, stored, { expectedRevision: 0 });\n',
             '        await store.writeDocument(REVIEWS, key, record, { expectedRevision: 0 });\n'),
            ('{...review.persistedRecord, state} satisfies StoredRecordValue', '{...review.record, state} satisfies RecordValue'),
            ('  const {raw, encoded, version, proposal, state} = decodeStoredAssetReview(document.value);\n',
             '  const raw = readStrictPassiveRecord(document.value, ["version", "proposal", "state", "contextModels", "modelDownloads", "modelTrainings"]);\n'
             '  const {version, proposal, state} = raw;\n'),
            ('  if (encoded && !parsed.requests.some(request => request.operation === "assets.change-draft"))\n'
             '    throw new Error("Stored Asset review encoding is unavailable.");\n', ""),
            ('state: normalizedState, record, persistedRecord: encoded ? encodeAssetReview(record) : record };',
             'state: normalizedState, record };'),
        ))}
        return _asset_bridge_only(root, paths, guards)
    except (OSError, UnicodeError, ValueError, ControlError):
        return False
IMAGE_GENERATION_OWNER_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_headless_image_generation.py"
IMAGE_GENERATION_OWNER_SCOPE = IMAGE_GENERATION_OWNER_REQUIRED[:2] + IMAGE_GENERATION_OWNER_REQUIRED[-2:] + (IMAGE_GENERATION_OWNER_CONTROLLER,
    IMAGE_GENERATION_ADMISSION_PORT, "dev-tools/helpers/control_plane/catalog.py", "modules/application/README.md", "docs/architecture/runtime-model.md",
    "docs/security/headless-system-builder-threat-model.md", "docs/operations/headless-generation-feature.json",
    "docs/operations/roadmap-supporting-work/links-0010.json", "docs/diagnostics/ai-development-control-plane.md", "modules/adapters/README.md") + IMAGE_CHECKPOINT_REQUIRED

STORY_TASK_SCOPE = (
    "dev-tools/helpers/control_plane/candidate.py", "dev-tools/helpers/control_plane/work.py",
    "dev-tools/helpers/control_plane/deterministic_support.py", "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_story_tasks.py",
    "dev-tools/helpers/tests/test_control_plane_deterministic_support.py",
    "dev-tools/helpers/tests/test_control_plane_roadmap.py",
    "dev-tools/helpers/README.md", "dev-tools/helpers/development_control_plane.py",
    "skills/manage-implementation-roadmaps/scripts/roadmap.py",
    "skills/manage-implementation-roadmaps/tests/test_story_task_tracking.py",
    "skills/manage-implementation-roadmaps/tests/test_roadmap.py",
    "skills/manage-implementation-roadmaps/SKILL.md",
    "skills/manage-implementation-roadmaps/references/workflow.md",
    "skills/manage-implementation-roadmaps/references/events.md",
    "skills/manage-implementation-roadmaps/references/installation.md",
    "docs/diagnostics/implementation-roadmap-skill.md", "docs/diagnostics/ai-development-control-plane.md",
    "docs/diagnostics/deterministic-contributor-support.md", "docs/architecture/ai-development-control-plane.md",
    "docs/security/ai-development-control-plane-threat-model.md", "docs/context/prompt-routing.md",
    "docs/context/packs/docs-standards.pack.md", "docs/operations/roadmap-user-descriptions.json",
)
STORY_TASK_REQUIRED = (
    "dev-tools/helpers/control_plane/candidate.py", "dev-tools/helpers/control_plane/work.py",
    "dev-tools/helpers/control_plane/deterministic_support.py", "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_story_tasks.py",
    "skills/manage-implementation-roadmaps/scripts/roadmap.py",
    "skills/manage-implementation-roadmaps/tests/test_story_task_tracking.py",
    "dev-tools/helpers/tests/test_control_plane_roadmap.py",
    "dev-tools/helpers/tests/test_control_plane_deterministic_support.py",
    "dev-tools/helpers/tests/test_control_plane_delivery.py",
)
STORY_VIEW_SCOPE = STORY_TASK_SCOPE + (
    "dev-tools/helpers/control_plane/projection.py", "dev-tools/helpers/control_plane/story_views.py",
    "dev-tools/helpers/control_plane/user_presentation.py", "dev-tools/helpers/tests/test_control_plane_story_view.py",
    "dev-tools/helpers/tests/test_control_plane_user_presentation.py", "dev-tools/helpers/tests/test_control_plane_review_wire.py",
    "dev-tools/review-site/app.js", "dev-tools/review-site/style.css", "dev-tools/review-site/README.md",
    "dev-tools/scripts/testing/control-plane-guard.unit.test.mjs", "docs/operations/roadmap-user-task-descriptions.json",
    "docs/operations/roadmap-user-support-descriptions.json",
)
STORY_VIEW_REQUIRED = (
    "dev-tools/helpers/control_plane/projection.py", "dev-tools/helpers/control_plane/story_views.py",
    "dev-tools/helpers/control_plane/user_presentation.py", "dev-tools/helpers/tests/test_control_plane_story_view.py",
    "dev-tools/helpers/tests/test_control_plane_user_presentation.py", "dev-tools/helpers/tests/test_control_plane_review_wire.py",
    "dev-tools/helpers/tests/test_control_plane_story_tasks.py", "dev-tools/helpers/tests/test_control_plane_delivery.py",
    "skills/manage-implementation-roadmaps/scripts/roadmap.py", "dev-tools/review-site/app.js",
    "dev-tools/scripts/testing/control-plane-guard.unit.test.mjs",
)

ROADMAP_STORAGE_SCOPE = (
    "skills/manage-implementation-roadmaps/SKILL.md",
    "skills/manage-implementation-roadmaps/scripts/roadmap.py",
    "skills/manage-implementation-roadmaps/scripts/roadmap_storage.py",
    "skills/manage-implementation-roadmaps/tests/test_roadmap.py",
    "skills/manage-implementation-roadmaps/tests/test_roadmap_storage.py",
    "skills/manage-implementation-roadmaps/tests/test_state_publication_bounds.py",
    "skills/manage-implementation-roadmaps/tests/fixtures/roadmap-storage-vectors.json",
    "skills/manage-implementation-roadmaps/references/workflow.md",
    "skills/manage-implementation-roadmaps/references/events.md",
    "skills/manage-implementation-roadmaps/references/installation.md",
    "docs/diagnostics/implementation-roadmap-skill.md",
    "docs/architecture/ai-development-control-plane.md",
    "docs/diagnostics/ai-development-control-plane.md",
    "dev-tools/helpers/README.md",
    "dev-tools/helpers/control_plane/roadmap_state.py",
    "dev-tools/helpers/control_plane/candidate.py",
    "dev-tools/helpers/control_plane/work.py",
    "dev-tools/helpers/control_plane/projection.py",
    "dev-tools/helpers/control_plane/user_presentation.py",
    "dev-tools/helpers/control_plane/supporting_work.py",
    "dev-tools/helpers/tests/test_control_plane_roadmap_storage.py",
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/scripts/qualification/run_model_blocker_tests.py",
    "dev-tools/scripts/qualification/functionality-qualification-core.mjs",
    "dev-tools/scripts/qualification/roadmap-record-storage.mjs",
    "dev-tools/scripts/qualification/tests/roadmap-record-storage.unit.test.mjs",
    "dev-tools/scripts/qualification/tests/test_model_blocker_tests.py",
)
# Actual changed authority/Work/read/projection boundaries. Product-specific
# training, UI and Native routing profiles are not storage tests.
ROADMAP_STORAGE_CONTROLLER_TESTS = tuple("dev-tools/helpers/tests/" + name for name in (
    "test_control_plane.py", "test_control_plane_roadmap_storage.py",
    "test_control_plane_roadmap.py", "test_control_plane_support.py",
    "test_control_plane_snapshots.py", "test_control_plane_supporting_work.py",
    "test_control_plane_user_presentation.py", "test_control_plane_criterion_presentation.py",
    "test_control_plane_site.py", "test_control_plane_pagination.py",
    "test_control_plane_review_wire.py", "test_control_plane_focused.py",
    "test_control_plane_published_form_feature_checks.py",
    "test_control_plane_journal_capacity.py", "test_control_plane_delivery.py",
))

SUPPORT_REGISTRY_SCOPE = (
    "dev-tools/helpers/control_plane/supporting_work.py",
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_supporting_work.py",
    "dev-tools/helpers/tests/test_control_plane_support_registry.py",
    "docs/operations/roadmap-supporting-work.json",
    "docs/diagnostics/ai-development-control-plane.md",
    "dev-tools/helpers/README.md",
    "docs/operations/roadmap-user-support-descriptions.json",
    "dev-tools/helpers/tests/test_control_plane_pagination.py",
    "dev-tools/helpers/tests/test_control_plane_user_presentation.py",
) + tuple(f"docs/operations/roadmap-supporting-work/links-{i:04d}.json" for i in range(1, 17))
SUPPORT_REGISTRY_TESTS = (
    "test_control_plane_supporting_work.", "test_control_plane_support.",
    "test_control_plane_user_presentation.", "test_control_plane_story_tasks.",
    "test_control_plane_site.", "test_control_plane_pagination.",
    "test_control_plane_support_registry.",
)
SUPPORT_REGISTRY_REQUIRED = SUPPORT_REGISTRY_SCOPE[:4] + tuple(
    "dev-tools/helpers/tests/" + name[:-1] + ".py" for name in SUPPORT_REGISTRY_TESTS)

DETERMINISTIC_SUPPORT_SCOPE = (
    "dev-tools/helpers/control_plane/deterministic_support.py",
    "dev-tools/helpers/tests/test_control_plane_deterministic_support.py",
    "docs/diagnostics/deterministic-contributor-support.md",
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_focused.py",
)
STARTUP_DIAGNOSTIC_CODE = (
    "modules/adapters/runtime/python/pythonRuntimeStartupDiagnostics.ts",
    "modules/adapters/runtime/python/supervisor/createPythonRuntimeSupervisor.ts",
)
STARTUP_DIAGNOSTIC_ROUTING = (
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_headless_training_runtime.py",
)
STARTUP_DIAGNOSTIC_SCOPE = STARTUP_DIAGNOSTIC_CODE + STARTUP_DIAGNOSTIC_ROUTING + (
    "modules/adapters/runtime/python/tests/createPythonRuntimeSupervisor.unit.test.ts",
    "modules/adapters/runtime/python/tests/pythonRuntimeStartupDiagnostics.unit.test.ts",
    "modules/adapters/runtime/python/README.md",
)

FOCUSED_PACKAGE_CONTEXT_CORE = (
    "dev-tools/helpers/run_focused_checks.py",
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_focused.py",
)
FOCUSED_PACKAGE_CONTEXT_SCOPE = FOCUSED_PACKAGE_CONTEXT_CORE + (
    "dev-tools/helpers/README.md", "docs/diagnostics/contributor-helper-loops.md",
)
FOCUSED_PACKAGE_CONTEXT_TESTS = (
    "test_control_plane_focused.", "test_control_plane_model_training_worker.",
    "test_control_plane_public_model_host_profile.", "test_control_plane_headless_training_runtime.",
)
FOCUSED_PACKAGE_CONTEXT_REQUIRED = FOCUSED_PACKAGE_CONTEXT_CORE + tuple(
    "dev-tools/helpers/tests/" + name[:-1] + ".py" for name in FOCUSED_PACKAGE_CONTEXT_TESTS)

MODEL_TRAINING_BOUND_SCOPE = (
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_focused.py",
    "dev-tools/helpers/tests/test_control_plane_model_training_worker.py",
    "dev-tools/helpers/README.md",
    "docs/diagnostics/ai-development-control-plane.md",
    "dev-tools/helpers/tests/test_control_plane_training_result_validation.py",
    "dev-tools/helpers/run_focused_checks.py",
)
MODEL_TRAINING_ROUTING_SCOPE = (
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_focused.py",
    "dev-tools/helpers/README.md",
    "docs/diagnostics/ai-development-control-plane.md",
)
MODEL_TRAINING_OWNER_SCOPE = (
    "modules/adapters/runtime/python/worker/tasks/train_model.py",
    "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
    "modules/adapters/runtime/python/README.md",
    "modules/adapters/runtime/python/worker/README.md",
    "docs/architecture/runtime-model.md",
    "docs/security/headless-system-builder-threat-model.md",
)
MODEL_TRAINING_BOUND_REQUIRED = MODEL_TRAINING_BOUND_SCOPE + (
    "dev-tools/helpers/run_focused_checks.py",
    "modules/adapters/runtime/python/worker/tasks/train_model.py",
    "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
    "modules/adapters/runtime/python/worker/tasks/train_model_multimodal.py",
    "modules/adapters/runtime/python/worker/tests/test_train_model_multimodal_task.py",
    "modules/adapters/runtime/python/README.md",
    "modules/adapters/runtime/python/worker/README.md",
    "docs/architecture/runtime-model.md",
    "docs/security/headless-system-builder-threat-model.md",
    "modules/adapters/runtime/python/client/approvedTrainingTaskSession.ts",
    "modules/adapters/runtime/python/tests/approved-training-runtime-session.unit.test.ts",
)
TRAINING_RESULT_ROUTING_SCOPE = (
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_training_result_validation.py",
)
TRAINING_RESULT_OWNER_SCOPE = (
    "modules/adapters/runtime/python/worker/tasks/model_validation.py",
    "modules/adapters/runtime/python/worker/tests/test_model_validation.py",
    "modules/adapters/runtime/python/README.md",
    "modules/adapters/runtime/python/worker/README.md",
    "docs/architecture/runtime-model.md",
    "docs/security/headless-system-builder-threat-model.md",
)
TRAINING_RESULT_CONTROLLER_FILTERS = (
    "test_control_plane_training_result_validation.",
    "test_control_plane_focused.",
    "test_control_plane_published_form_feature_checks.",
    "test_control_plane_model_training_worker.",
    "test_control_plane_headless_native_model_graph.",
    "test_control_plane_headless_training_runtime.",
    "test_control_plane_delivery.CatalogTests.",
)
TRAINING_RESULT_CONTROLLER_TESTS = tuple(
    "dev-tools/helpers/tests/" + name.split(".")[0] + ".py"
    for name in TRAINING_RESULT_CONTROLLER_FILTERS
)
TRAINING_OUTPUT_RETIREMENT_SCOPE = (
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_training_output_retirement.py",
)
TRAINING_OUTPUT_RETIREMENT_OWNER_SCOPE = (
    "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
    "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
    "modules/adapters/runtime/python/worker/tests/test_original_training_output_retirement.py",
    "dev-tools/helpers/run_focused_checks.py",
    "dev-tools/helpers/tests/test_control_plane_focused.py",
    "dev-tools/helpers/README.md",
    "docs/diagnostics/ai-development-control-plane.md",
    "modules/adapters/runtime/python/README.md",
    "modules/adapters/runtime/python/worker/README.md",
    "docs/architecture/runtime-model.md",
    "docs/security/headless-system-builder-threat-model.md",
)
TRAINING_OUTPUT_RETIREMENT_CONTROLLER_FILTERS = (
    "test_control_plane_training_output_retirement.",
    "test_control_plane_focused.",
    "test_control_plane_headless_training_runtime.",
    "test_control_plane_headless_native_model_graph.",
    "test_control_plane_training_result_validation.",
)
PROTECTED_TRAINING_WORKFLOW_SCOPE = (
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_protected_training_workflow.py",
)
PROTECTED_TRAINING_WORKFLOW_OWNER_SCOPE = (
    "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
    "modules/adapters/runtime/python/worker/tasks/train_model.py",
    "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
    "modules/adapters/runtime/python/worker/tests/test_protected_training_workflow.py",
    "dev-tools/helpers/run_focused_checks.py",
    "dev-tools/helpers/tests/test_control_plane_focused.py",
    "dev-tools/helpers/README.md",
    "docs/diagnostics/ai-development-control-plane.md",
    "modules/adapters/runtime/python/README.md",
    "modules/adapters/runtime/python/worker/README.md",
    "docs/architecture/runtime-model.md",
    "docs/security/headless-system-builder-threat-model.md",
)
PROTECTED_TRAINING_WORKFLOW_CONTROLLER_FILTERS = (
    "test_control_plane_protected_training_workflow.",
    "test_control_plane_focused.",
    "test_control_plane_training_output_retirement.",
    "test_control_plane_headless_training_runtime.",
    "test_control_plane_headless_native_model_graph.",
    "test_control_plane_training_result_validation.",
)
ORIGINAL_TRAINING_FILES_SCOPE = (
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_original_training_files.py",
)
ORIGINAL_TRAINING_FILES_OWNER_SCOPE = (
    "modules/adapters/runtime/python/worker/tasks/original_training_files.py",
    "modules/adapters/runtime/python/worker/tests/test_original_training_files.py",
    "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
    "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
    "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
    "dev-tools/helpers/run_focused_checks.py",
    "dev-tools/helpers/tests/test_control_plane_focused.py",
    "dev-tools/helpers/README.md",
    "docs/diagnostics/ai-development-control-plane.md",
    "modules/adapters/runtime/python/README.md",
    "modules/adapters/runtime/python/worker/README.md",
    "docs/architecture/runtime-model.md",
    "docs/security/headless-system-builder-threat-model.md",
)
ORIGINAL_TRAINING_FILES_CONTROLLER_FILTERS = (
    "test_control_plane_original_training_files.",
    *PROTECTED_TRAINING_WORKFLOW_CONTROLLER_FILTERS,
)
TRAINING_OUTPUT_DELIVERY_SCOPE = (
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_training_output_delivery.py",
)
TRAINING_OUTPUT_DELIVERY_OWNER_SCOPE = (
    "modules/adapters/runtime/python/worker/tasks/original_training_output_delivery.py",
    "modules/adapters/runtime/python/worker/tests/test_original_training_output_delivery.py",
    "modules/adapters/runtime/python/worker/tasks/train_model.py",
    "modules/adapters/runtime/python/worker/tasks/original_training_files.py",
    "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
    "modules/adapters/runtime/python/worker/tests/test_original_training_files.py",
    "dev-tools/helpers/README.md",
    "docs/diagnostics/ai-development-control-plane.md",
    "modules/adapters/runtime/python/README.md",
    "modules/adapters/runtime/python/worker/README.md",
    "docs/architecture/runtime-model.md",
    "docs/adr/ADR-0047-headless-system-builder-delegation.md",
    "docs/security/headless-system-builder-threat-model.md",
    "docs/context/packs/runtime.pack.md",
)
TRAINING_OUTPUT_DELIVERY_CONTROLLER_FILTERS = (
    "test_control_plane_training_output_delivery.",
    *ORIGINAL_TRAINING_FILES_CONTROLLER_FILTERS,
)
TRAINING_OUTPUT_CHANNEL_SCOPE = (
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_training_output_channel.py",
)
TRAINING_OUTPUT_CHANNEL_OWNER_SCOPE = (
    "modules/adapters/runtime/python/worker/tasks/approved_local_training_session.py",
    "modules/adapters/runtime/python/worker/app.py",
    "modules/adapters/runtime/python/worker/tests/test_original_training_output_channel.py",
    "dev-tools/helpers/README.md",
    "docs/diagnostics/ai-development-control-plane.md",
    "modules/adapters/runtime/python/README.md",
    "modules/adapters/runtime/python/worker/README.md",
    "docs/architecture/runtime-model.md",
    "docs/adr/ADR-0047-headless-system-builder-delegation.md",
    "docs/security/headless-system-builder-threat-model.md",
    "docs/context/packs/runtime.pack.md",
)
TRAINING_OUTPUT_CHANNEL_CONTROLLER_FILTERS = (
    "test_control_plane_training_output_channel.",
    "test_control_plane_headless_training_runtime.",
    "test_control_plane_training_output_delivery.",
    "test_control_plane_focused.",
)
TRAINING_OUTPUT_RECEIVER_SCOPE = (
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_training_output_receiver.py",
)
TRAINING_OUTPUT_RECEIVER_OWNER_SCOPE = (
    "modules/adapters/runtime/python/client/originalTrainingOutputReceiver.ts",
    "modules/adapters/runtime/python/client/approvedTrainingTaskSession.ts",
    "modules/adapters/runtime/python/client/createPythonRuntimeHttpClient.ts",
    "modules/adapters/runtime/python/tests/original-training-output-receiver.integration.test.ts",
    "dev-tools/helpers/README.md", "docs/diagnostics/ai-development-control-plane.md",
    "modules/adapters/runtime/python/README.md", "modules/adapters/runtime/python/worker/README.md",
    "docs/architecture/runtime-model.md", "docs/adr/ADR-0047-headless-system-builder-delegation.md",
    "docs/security/headless-system-builder-threat-model.md", "docs/context/packs/runtime.pack.md",
)
TRAINING_OUTPUT_RECEIVER_CONTROLLER_FILTERS = (
    "test_control_plane_training_output_receiver.", "test_control_plane_headless_training_runtime.",
    "test_control_plane_training_output_channel.", "test_control_plane_focused.",
)
TRAINING_EXIT_BARRIER_SCOPE = (
    "dev-tools/helpers/control_plane/catalog.py", "dev-tools/helpers/tests/test_control_plane_training_exit_barrier.py",
)
TRAINING_EXIT_BARRIER_OWNER_SCOPE = (
    "modules/adapters/runtime/python/worker/tasks/original_training_files.py",
    "modules/adapters/runtime/python/worker/tasks/original_training_exit_barrier.py",
    "modules/adapters/runtime/python/worker/tests/test_original_training_exit_barrier.py",
    "dev-tools/helpers/README.md", "docs/diagnostics/ai-development-control-plane.md",
    "modules/adapters/runtime/python/README.md", "modules/adapters/runtime/python/worker/README.md",
    "docs/architecture/runtime-model.md", "docs/adr/ADR-0047-headless-system-builder-delegation.md",
    "docs/security/headless-system-builder-threat-model.md", "docs/context/packs/runtime.pack.md",
)
TRAINING_EXIT_BARRIER_CONTROLLER_FILTERS = (
    "test_control_plane_training_exit_barrier.", "test_control_plane_original_training_files.",
    "test_control_plane_training_output_channel.", "test_control_plane_focused.",
)
TRAINING_IO_RETIREMENT_SCOPE = (
    "dev-tools/helpers/control_plane/catalog.py", "dev-tools/helpers/tests/test_control_plane_training_io_retirement.py",
)
TRAINING_IO_RETIREMENT_OWNER_SCOPE = (
    "modules/adapters/filesystem-security/containedFilesystem.ts",
    "modules/application/ports/model/training-result-file-byte-storage.port.ts",
    "modules/adapters/storage/filesystem/artifact-store/createFilesystemTrainingResultFileByteStorageAdapter.ts",
    "modules/adapters/storage/filesystem/artifact-store/tests/training-result-file-byte-storage.integration.test.ts",
    "modules/adapters/storage/filesystem/artifact-store/tests/contained-stream-retirement.integration.test.ts",
    "modules/adapters/runtime/python/client/originalTrainingOutputReceiver.ts",
    "modules/adapters/runtime/python/tests/original-training-output-receiver.integration.test.ts",
    "dev-tools/helpers/README.md", "docs/diagnostics/ai-development-control-plane.md",
    "modules/adapters/storage/filesystem/README.md", "modules/adapters/runtime/python/README.md",
    "docs/architecture/runtime-model.md", "docs/adr/ADR-0047-headless-system-builder-delegation.md",
    "docs/security/headless-system-builder-threat-model.md", "docs/context/packs/runtime.pack.md",
)
TRAINING_IO_RETIREMENT_CONTROLLER_FILTERS = (
    "test_control_plane_training_io_retirement.", "test_control_plane_training_output_receiver.",
    "test_control_plane_headless_training_runtime.", "test_control_plane_focused.",
)
TRAINING_SESSION_EXIT_SCOPE = (
    "dev-tools/helpers/control_plane/catalog.py", "dev-tools/helpers/tests/test_control_plane_training_session_exit.py",
)
TRAINING_SESSION_EXIT_OWNER_SCOPE = (
    "modules/adapters/runtime/python/worker/tasks/approved_local_training_session.py",
    "modules/adapters/runtime/python/worker/tasks/original_training_session_exit.py",
    "modules/adapters/runtime/python/worker/app.py",
    "modules/adapters/runtime/python/worker/tests/test_original_training_session_exit.py",
    "modules/adapters/runtime/python/worker/tests/test_approved_local_training_session.py",
    "modules/adapters/runtime/python/client/createPythonRuntimeHttpClient.ts",
    "modules/adapters/runtime/python/tests/approved-training-runtime-session.unit.test.ts",
    "dev-tools/helpers/README.md", "docs/diagnostics/ai-development-control-plane.md",
    "modules/adapters/runtime/python/README.md", "modules/adapters/runtime/python/worker/README.md",
    "docs/architecture/runtime-model.md", "docs/adr/ADR-0047-headless-system-builder-delegation.md",
    "docs/security/headless-system-builder-threat-model.md", "docs/context/packs/runtime.pack.md",
)
TRAINING_SESSION_EXIT_CONTROLLER_FILTERS = (
    "test_control_plane_training_session_exit.", "test_control_plane_headless_training_runtime.",
    "test_control_plane_training_exit_barrier.", "test_control_plane_focused.",
)
TOKEN_USAGE_SCOPE = (
    "dev-tools/helpers/control_plane/usage.py", "dev-tools/helpers/development_control_plane.py",
    "dev-tools/helpers/control_plane/projection.py", "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_usage.py", "dev-tools/helpers/tests/test_control_plane_focused.py",
    "dev-tools/review-site/app.js", "dev-tools/scripts/testing/control-plane-guard.unit.test.mjs",
    "dev-tools/helpers/README.md", "dev-tools/review-site/README.md", "docs/diagnostics/token-usage-tracking.md",
    "docs/diagnostics/ai-development-control-plane.md", "docs/architecture/ai-development-control-plane.md",
    "docs/security/ai-development-control-plane-threat-model.md", "docs/context/packs/docs-standards.pack.md",
)
TOKEN_USAGE_TEST_MODULES = ("usage", "focused", "site", "pagination", "review_wire", "delivery", "evaluations")
TOKEN_USAGE_REQUIRED = TOKEN_USAGE_SCOPE + tuple(
    "dev-tools/helpers/tests/test_control_plane_" + name + ".py" for name in TOKEN_USAGE_TEST_MODULES
) + ("dev-tools/helpers/control_plane/common.py", "dev-tools/helpers/control_plane/storage.py",
     "dev-tools/helpers/control_plane/records.py", "dev-tools/config/contributor-check-profiles.json")
TOKEN_DASHBOARD_SCOPE = (
    "dev-tools/helpers/control_plane/usage.py", "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_usage.py", "dev-tools/helpers/tests/test_control_plane_focused.py",
    "dev-tools/helpers/tests/test_control_plane_site.py", "dev-tools/review-site/index.html",
    "dev-tools/review-site/app.js", "dev-tools/review-site/style.css",
    "dev-tools/scripts/testing/control-plane-guard.unit.test.mjs", "dev-tools/review-site/README.md",
    "docs/diagnostics/token-usage-tracking.md", "docs/diagnostics/ai-development-control-plane.md",
    "docs/architecture/ai-development-control-plane.md", "docs/security/ai-development-control-plane-threat-model.md",
    "docs/context/packs/docs-standards.pack.md",
)
TOKEN_DASHBOARD_REQUIRED = TOKEN_DASHBOARD_SCOPE + TOKEN_USAGE_REQUIRED
TOKEN_CAPTURE_SCOPE = (
    "AGENTS.md", "README.md", "dev-tools/helpers/README.md",
    "dev-tools/helpers/control_plane/usage_capture.py", "dev-tools/helpers/development_control_plane.py",
    "dev-tools/helpers/control_plane/catalog.py", "dev-tools/helpers/tests/test_control_plane_capture.py",
    "dev-tools/helpers/tests/test_control_plane_focused.py", "dev-tools/review-site/app.js",
    "dev-tools/review-site/README.md", "dev-tools/scripts/testing/control-plane-guard.unit.test.mjs",
    "docs/diagnostics/token-usage-tracking.md", "docs/diagnostics/ai-development-control-plane.md",
    "docs/architecture/ai-development-control-plane.md", "docs/security/ai-development-control-plane-threat-model.md",
    "docs/context/packs/docs-standards.pack.md", "docs/context/prompt-routing.md",
)
TOKEN_CAPTURE_REQUIRED = TOKEN_CAPTURE_SCOPE + TOKEN_USAGE_REQUIRED
TOKEN_LOCAL_SCOPE = TOKEN_CAPTURE_SCOPE + (
    "dev-tools/helpers/control_plane/usage_local.py", "dev-tools/helpers/tests/test_control_plane_local_usage.py",
    "dev-tools/helpers/control_plane/work.py",
)
TOKEN_LOCAL_REQUIRED = TOKEN_LOCAL_SCOPE + TOKEN_CAPTURE_REQUIRED
TOKEN_PHASE_SCOPE = TOKEN_LOCAL_SCOPE + (
    "dev-tools/helpers/control_plane/usage.py", "dev-tools/helpers/tests/test_control_plane_usage.py",
    "dev-tools/helpers/control_plane/usage_phases.py", "dev-tools/helpers/tests/test_control_plane_phases.py",
    "skills/manage-implementation-roadmaps/SKILL.md", "skills/manage-implementation-roadmaps/references/workflow.md",
    "skills/manage-implementation-roadmaps/references/installation.md", "skills/manage-implementation-roadmaps/tests/test_roadmap.py",
)
TOKEN_PHASE_REQUIRED = TOKEN_PHASE_SCOPE + TOKEN_LOCAL_REQUIRED
SCOPED_METRICS_SCOPE = (
    "dev-tools/helpers/control_plane/planning_metrics.py", "dev-tools/helpers/control_plane/projection.py",
    "dev-tools/helpers/control_plane/user_presentation.py", "dev-tools/helpers/tests/test_control_plane_scoped_metrics.py",
    "dev-tools/review-site/app.js", "dev-tools/review-site/style.css", "dev-tools/review-site/README.md",
    "dev-tools/scripts/testing/control-plane-guard.unit.test.mjs",
    "dev-tools/helpers/control_plane/usage.py", "dev-tools/helpers/control_plane/usage_phases.py",
    "dev-tools/helpers/control_plane/usage_local.py",
    "dev-tools/helpers/control_plane/usage_scopes.py", "dev-tools/helpers/control_plane/usage_activity.py",
    "dev-tools/helpers/control_plane/planning_scopes.py", "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/development_control_plane.py",
    "dev-tools/helpers/tests/test_control_plane_usage_scopes.py",
    "dev-tools/helpers/tests/test_control_plane_planning_scopes.py",
    "dev-tools/helpers/tests/test_control_plane_activity.py",
    "dev-tools/helpers/tests/test_control_plane_usage.py", "dev-tools/helpers/tests/test_control_plane_phases.py",
    "dev-tools/helpers/README.md", "docs/diagnostics/token-usage-tracking.md",
    "docs/diagnostics/ai-development-control-plane.md", "docs/architecture/ai-development-control-plane.md",
    "docs/security/ai-development-control-plane-threat-model.md", "docs/context/packs/docs-standards.pack.md",
    "docs/context/prompt-routing.md", "skills/manage-implementation-roadmaps/SKILL.md",
    "skills/manage-implementation-roadmaps/references/workflow.md",
    "skills/manage-implementation-roadmaps/references/installation.md",
    "skills/manage-implementation-roadmaps/tests/test_roadmap.py",
)
SCOPED_METRICS_MODULES = ("scoped_metrics", "activity", "usage_scopes", "planning_scopes", "usage", "phases", "local_usage", "capture")
SCOPED_METRICS_REQUIRED = SCOPED_METRICS_SCOPE + tuple(
    "dev-tools/helpers/tests/test_control_plane_" + name + ".py" for name in SCOPED_METRICS_MODULES
) + ("dev-tools/helpers/control_plane/usage_local.py", "dev-tools/helpers/control_plane/usage_capture.py",
     "dev-tools/helpers/control_plane/work.py", "dev-tools/helpers/control_plane/records.py",
     "skills/manage-implementation-roadmaps/scripts/roadmap.py",
     "dev-tools/scripts/testing/control-plane-guard.unit.test.mjs")
DETERMINISTIC_SUPPORT_REQUIRED = DETERMINISTIC_SUPPORT_SCOPE + tuple(
    "dev-tools/helpers/control_plane/" + name for name in (
        "__init__.py", "candidate.py", "common.py", "contracts.py", "execution.py",
        "records.py", "storage.py", "work.py", "roadmap_state.py", "projection.py",
    )) + (
    "dev-tools/helpers/development_control_plane.py",
    "dev-tools/helpers/run_focused_checks.py",
    "dev-tools/helpers/tests/test_control_plane_delivery.py",
    "skills/manage-implementation-roadmaps/scripts/roadmap.py",
    "skills/manage-implementation-roadmaps/scripts/roadmap_storage.py",
    "skills/manage-implementation-roadmaps/tests/test_roadmap.py",
)

CHECKPOINT_COPY_SCOPE = (
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_checkpoint_copy.py",
    "dev-tools/helpers/README.md",
    "docs/diagnostics/ai-development-control-plane.md",
)
CHECKPOINT_COPY_OWNER_SCOPE = (
    "modules/adapters/model/local/createLocalModelCheckpointResolverAdapter.ts",
    "modules/adapters/model/local/tests/createLocalModelCheckpointResolverAdapter.unit.test.ts",
    "modules/adapters/model/local/README.md",
    "docs/architecture/runtime-model.md",
    "docs/context/packs/runtime.pack.md",
    "docs/security/headless-system-builder-threat-model.md",
)
CHECKPOINT_COPY_REQUIRED = (
    *CHECKPOINT_COPY_SCOPE,
    *CHECKPOINT_COPY_OWNER_SCOPE,
    "modules/testing/node-test.ts",
    "modules/application/ports/model/model-registry.port.ts",
    "modules/application/ports/model/index.ts",
    "dev-tools/helpers/tests/test_control_plane_focused.py",
    "dev-tools/helpers/run_focused_checks.py",
)

TRAINING_STORAGE_BUDGET_SCOPE = (
    "modules/application/ports/model/training-storage-budget.port.ts",
    "modules/application/ports/model/index.ts",
    "modules/adapters/persistence/model/createStructuredTrainingStorageBudget.ts",
    "modules/adapters/persistence/model/index.ts",
    "modules/adapters/persistence/model/README.md",
    "modules/adapters/persistence/model/tests/structured-training-storage-budget.unit.test.ts",
    "docs/architecture/persistence-and-storage.md",
    "docs/security/headless-system-builder-threat-model.md",
    "docs/context/packs/persistence-storage.pack.md",
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_training_storage_budget.py",
)
TRAINING_STORAGE_BUDGET_CORE = tuple(TRAINING_STORAGE_BUDGET_SCOPE[i] for i in (0, 2, 5))
TRAINING_STORAGE_BUDGET_NEIGHBORS = (
    "modules/adapters/persistence/sqlite/tests/structured-transaction-ownership.unit.test.ts",
    "modules/adapters/persistence/shared/tests/organization-context-structured-document-store.unit.test.ts",
    "modules/adapters/persistence/model/tests/local-model-registry.adapter.unit.test.ts",
    "modules/adapters/persistence/model/tests/model-registry-pagination.unit.test.ts",
)

NATIVE_TRAINING_RESULT_SCOPE = (
    "modules/adapters/filesystem-security/windowsTrainingResultStore.cc",
    "modules/adapters/filesystem-security/README.md",
    "modules/adapters/runtime/python/tests/windows-training-result-store.unit.test.mjs",
    "dev-tools/scripts/native/build_windows_training_result_store.py",
    "dev-tools/scripts/native/tests/test_build_windows_training_result_store.py",
    "dev-tools/config/windows-training-result-sdk.json",
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_windows_training_result_store.py",
    "dev-tools/README.md", "dev-tools/helpers/README.md",
    "docs/diagnostics/ai-development-control-plane.md",
    "docs/architecture/runtime-model.md",
    "docs/security/headless-system-builder-threat-model.md",
    "docs/context/packs/runtime.pack.md",
)
NATIVE_TRAINING_RESULT_CORE = tuple(NATIVE_TRAINING_RESULT_SCOPE[i] for i in (0, 2, 3, 4, 5))
NATIVE_TRAINING_FILE_FEATURE = (
    "modules/adapters/runtime/python/tests/windows-training-result-store.native.integration.test.mjs",
    "dev-tools/scripts/native/qualify_windows_training_result_store.py",
    "dev-tools/scripts/native/tests/test_qualify_windows_training_result_store.py",
)
NATIVE_TRAINING_FILE_SCOPE = NATIVE_TRAINING_RESULT_SCOPE + NATIVE_TRAINING_FILE_FEATURE
NATIVE_TRAINING_CONTAINER_DOCUMENTS = (
    "docs/architecture/training-result-container.md",
    "docs/adr/ADR-0043-owned-resource-effects-and-private-identities.md",
    "docs/adr/decision-readiness.md",
)
NATIVE_TRAINING_DOCUMENT_SCOPE = tuple(
    path for path in NATIVE_TRAINING_RESULT_SCOPE + NATIVE_TRAINING_CONTAINER_DOCUMENTS
    if path.endswith(".md")
)
NATIVE_TRAINING_DOCUMENT_ROUTING_CORE = tuple(NATIVE_TRAINING_RESULT_SCOPE[i] for i in (6, 7))
NATIVE_TRAINING_FILE_REQUIRED = NATIVE_TRAINING_FILE_FEATURE + tuple(NATIVE_TRAINING_RESULT_SCOPE[i] for i in (0, 1, 2, 3, 5, 6, 7, 11, 12))

BOUNDED_LOCAL_MODEL_COPY = "modules/adapters/storage/filesystem/artifact-store/createFilesystemLocalTrainingModelCopyStorage.ts"
BOUNDED_LOCAL_MODEL_COPY_PORT = "modules/application/ports/model/approved-local-model-training.port.ts"
BOUNDED_LOCAL_MODEL_COPY_SCOPE = TRAINING_IO_RETIREMENT_SCOPE + (
    BOUNDED_LOCAL_MODEL_COPY, BOUNDED_LOCAL_MODEL_COPY_PORT,
    "modules/adapters/storage/filesystem/artifact-store/tests/training-result-file-byte-storage.integration.test.ts",
    "modules/adapters/storage/filesystem/artifact-store/README.md",
    "docs/adr/ADR-0049-bounded-local-training-storage.md", "docs/adr/README.md", "docs/adr/decision-readiness.md",
    "docs/architecture/runtime-model.md", "docs/security/headless-system-builder-threat-model.md", "docs/context/packs/runtime.pack.md",
)
BOUNDED_LOCAL_COPY_CONTROLLER_FILTERS = ("test_control_plane_training_io_retirement.", "test_control_plane_focused.", "test_control_plane_support_registry.")

TRAINING_SAVE_OWNER_TESTS = (
    "modules/application/use-cases/model/tests/approved-training-save-owner.unit.test.ts",
    "modules/application/use-cases/model/tests/headless-approved-training-owner.unit.test.ts",
    "modules/hosts/shared/composition/tests/headless-model-training-execution.unit.test.ts",
    "modules/hosts/shared/composition/tests/headless-model-training-tasks.unit.test.ts",
)
TRAINING_SAVE_OWNER_REQUIRED = (
    "modules/application/use-cases/model/create-approved-training-save-owner.ts",
    "modules/application/ports/model/approved-local-model-training.port.ts",
    "modules/application/use-cases/model/train-model.use-case.ts",
    "modules/hosts/shared/composition/headlessModelTrainingExecution.ts",
    "modules/hosts/shared/composition/headlessModelTrainingTasks.ts",
    *TRAINING_SAVE_OWNER_TESTS,
)
TRAINING_SAVE_OWNER_SCOPE = TRAINING_SAVE_OWNER_REQUIRED + (
    "dev-tools/helpers/tests/test_control_plane_headless_training_save.py",
    "dev-tools/helpers/control_plane/catalog.py",
    "docs/diagnostics/ai-development-control-plane.md",
    "docs/architecture/runtime-model.md",
    "docs/security/headless-system-builder-threat-model.md",
    "modules/application/README.md",
)

SELECTIVE_STARTUP_TESTS = (
    "modules/adapters/runtime/python/tests/createPythonRuntimeSupervisor.unit.test.ts",
    "modules/adapters/runtime/python/tests/createPythonRuntimeAdapterFoundation.unit.test.ts",
    "modules/adapters/runtime/python/tests/ownedPythonRuntimeStartup.unit.test.ts",
    "modules/adapters/runtime/python/tests/runtime-start-shutdown-races.unit.test.ts",
)
SELECTIVE_STARTUP_REQUIRED = (
    "modules/adapters/runtime/python/supervisor/createPythonRuntimeSupervisor.ts",
    "modules/adapters/runtime/python/createPythonRuntimePort.ts",
    *SELECTIVE_STARTUP_TESTS,
    "modules/adapters/runtime/python/tests/approved-training-runtime-session.unit.test.ts",
)
# Strictly check the changed source/test closure. Unchanged compatibility files
# retain their full behavioral runs without silently starting a legacy TS migration.
SELECTIVE_STARTUP_TYPES = SELECTIVE_STARTUP_REQUIRED[:3] + SELECTIVE_STARTUP_REQUIRED[-1:]
SELECTIVE_STARTUP_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_training_selective_startup.py"
SELECTIVE_STARTUP_SCOPE = SELECTIVE_STARTUP_REQUIRED[:3] + (SELECTIVE_STARTUP_REQUIRED[-1], SELECTIVE_STARTUP_CONTROLLER,
    "dev-tools/helpers/control_plane/catalog.py", "modules/adapters/runtime/python/README.md",
    "docs/architecture/runtime-model.md", "docs/security/headless-system-builder-threat-model.md",
    "docs/operations/roadmap-supporting-work/links-0011.json", "docs/operations/roadmap-user-support-descriptions.json")

LOCAL_TRAINING_CONFIGURATION_OWNER = "modules/hosts/shared/composition/composeBoundedLocalHeadlessTrainingConfiguration.ts"
LOCAL_TRAINING_CONFIGURATION_TEST = "modules/hosts/shared/composition/tests/bounded-local-headless-training-configuration.unit.test.ts"
LOCAL_TRAINING_CONFIGURATION_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_training_local_configuration.py"
LOCAL_TRAINING_CONFIGURATION_ADAPTER_TEST = "modules/adapters/storage/filesystem/artifact-store/tests/training-result-file-byte-storage.integration.test.ts"
LOCAL_TRAINING_CONFIGURATION_REQUIRED = (LOCAL_TRAINING_CONFIGURATION_OWNER, LOCAL_TRAINING_CONFIGURATION_TEST,
    "modules/adapters/storage/filesystem/artifact-store/index.ts",
    "modules/adapters/storage/filesystem/artifact-store/createFilesystemLocalTrainingModelCopyStorage.ts",
    "modules/adapters/storage/filesystem/artifact-store/createFilesystemTrainingResultFileByteStorageAdapter.ts",
    "modules/adapters/runtime/python/createPythonRuntimePort.ts",
    "modules/adapters/runtime/python/supervisor/createPythonRuntimeSupervisor.ts", LOCAL_TRAINING_CONFIGURATION_ADAPTER_TEST)
LOCAL_TRAINING_CONFIGURATION_SCOPE = LOCAL_TRAINING_CONFIGURATION_REQUIRED[:3] + (
    "dev-tools/helpers/control_plane/catalog.py", LOCAL_TRAINING_CONFIGURATION_CONTROLLER,
    "modules/hosts/README.md", "modules/adapters/storage/filesystem/artifact-store/README.md",
    "docs/security/headless-system-builder-threat-model.md", "docs/diagnostics/ai-development-control-plane.md")

TRAINING_RESOURCE_SETTINGS_REQUIRED = (
    "modules/contracts/settings/training-resource-settings.ts", "modules/contracts/settings/index.ts",
    "modules/contracts/settings/settings-registry.ts", "modules/contracts/settings/tests/training-resource-settings.unit.test.ts",
    "modules/application/use-cases/settings/validate-setting-update.ts", "modules/application/use-cases/settings/validate-setting-update.unit.test.ts",
    "modules/hosts/shared/composition/resolveHeadlessTrainingResourcePolicy.ts",
    "modules/hosts/shared/composition/tests/headless-training-resource-policy.unit.test.ts",
    "modules/ui/shared/settings/tests/SettingField.unit.test.tsx",
    "modules/contracts/settings/settings-contracts.unit.test.ts", "modules/contracts/settings/tests/application-settings-guards.unit.test.ts",
    "modules/contracts/settings/tests/settings-family-invariants.unit.test.ts")
TRAINING_RESOURCE_SETTINGS_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_training_resource_settings.py"
TRAINING_RESOURCE_SETTINGS_SCOPE = TRAINING_RESOURCE_SETTINGS_REQUIRED[:10] + TRAINING_RESOURCE_SETTINGS_REQUIRED[11:] + (
    "dev-tools/helpers/control_plane/catalog.py", TRAINING_RESOURCE_SETTINGS_CONTROLLER, "modules/contracts/README.md",
    "modules/hosts/README.md", "modules/ui/shared/settings/README.md", "docs/adr/ADR-0049-bounded-local-training-storage.md",
    "docs/security/headless-system-builder-threat-model.md", "docs/diagnostics/ai-development-control-plane.md")

TRAINING_RESOURCE_APPROVAL_SCOPE = (
    'modules/contracts/headless/headless-training-resource-policy.ts',
    'modules/contracts/headless/index.ts',
    'modules/contracts/headless/headless-model-training-inputs.ts',
    'modules/contracts/headless/headless-model-training-plan.ts',
    'modules/contracts/headless/headless-system-management.ts',
    'modules/contracts/headless/desktop-headless-plan-approval.ts',
    'modules/application/use-cases/model/headless-model-training-inputs.use-case.ts',
    'modules/application/use-cases/model/headless-model-training-plan.use-case.ts',
    'modules/hosts/shared/composition/resolveHeadlessTrainingResourcePolicy.ts',
    'modules/hosts/shared/composition/tests/headless-training-resource-policy.unit.test.ts',
    'modules/contracts/headless/tests/headless-training-resource-policy.unit.test.ts',
    'modules/contracts/headless/tests/headless-model-training-inputs.unit.test.ts',
    'modules/contracts/headless/tests/headless-model-training-plan.unit.test.ts',
    'modules/contracts/headless/tests/headless-model-training-build-plan.unit.test.ts',
    'modules/application/use-cases/model/tests/headless-model-training-inputs.unit.test.ts',
    'modules/application/use-cases/model/tests/headless-model-training-plan.unit.test.ts',
    'modules/ui/shared/headless/HeadlessPlanApprovalDialog.tsx',
    'modules/ui/shared/headless/tests/HeadlessPlanApprovalDialog.interaction.ui.test.tsx',
    'dev-tools/helpers/control_plane/catalog.py',
    'dev-tools/helpers/tests/test_control_plane_training_resource_approval.py',
    'modules/contracts/README.md',
    'modules/application/README.md',
    'modules/ui/shared/headless/README.md',
    'modules/hosts/README.md',
    'docs/adr/ADR-0049-bounded-local-training-storage.md',
    'docs/security/headless-system-builder-threat-model.md',
    'docs/diagnostics/ai-development-control-plane.md',
)
TRAINING_RESOURCE_APPROVAL_CODE = (
    'modules/contracts/headless/headless-training-resource-policy.ts',
    'modules/contracts/headless/index.ts',
    'modules/contracts/headless/headless-model-training-inputs.ts',
    'modules/contracts/headless/headless-model-training-plan.ts',
    'modules/contracts/headless/headless-system-management.ts',
    'modules/contracts/headless/desktop-headless-plan-approval.ts',
    'modules/application/use-cases/model/headless-model-training-inputs.use-case.ts',
    'modules/application/use-cases/model/headless-model-training-plan.use-case.ts',
    'modules/hosts/shared/composition/resolveHeadlessTrainingResourcePolicy.ts',
    'modules/ui/shared/headless/HeadlessPlanApprovalDialog.tsx',
)
TRAINING_RESOURCE_APPROVAL_TESTS = (
    'modules/hosts/shared/composition/tests/headless-training-resource-policy.unit.test.ts',
    'modules/contracts/headless/tests/headless-training-resource-policy.unit.test.ts',
    'modules/contracts/headless/tests/headless-model-training-inputs.unit.test.ts',
    'modules/contracts/headless/tests/headless-model-training-plan.unit.test.ts',
    'modules/contracts/headless/tests/headless-model-training-build-plan.unit.test.ts',
    'modules/application/use-cases/model/tests/headless-model-training-inputs.unit.test.ts',
    'modules/application/use-cases/model/tests/headless-model-training-plan.unit.test.ts',
    'modules/ui/shared/headless/tests/HeadlessPlanApprovalDialog.interaction.ui.test.tsx',
    'modules/ui/shared/headless/tests/HeadlessModelTrainingApproval.interaction.ui.test.tsx',
)
TRAINING_RESOURCE_APPROVAL_REQUIRED = TRAINING_RESOURCE_APPROVAL_CODE + TRAINING_RESOURCE_APPROVAL_TESTS


# Finite public Desktop software checks; no physical worker or model run.
TRAINING_PUBLIC_DESKTOP_SCOPE = (
    'modules/adapters/transport/headless-mcp/generateHeadlessMcpToolReference.mts',
    'modules/hosts/desktop/composition/composeDesktopHost.ts',
    'modules/hosts/desktop/composition/composeDesktopPythonRuntimeFeature.ts',
    'modules/hosts/desktop/composition/composeDesktopModelFeature.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessTraining.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessPlanApprovals.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts',
    'modules/hosts/shared/composition/headlessTrainingPlanInputs.ts',
    'modules/contracts/headless/headless-read-request.ts',
    'modules/contracts/headless/headless-read-result.ts',
    'modules/adapters/transport/headless-loopback/startDesktopHeadlessLoopback.ts',
    'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
    'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
    'modules/hosts/desktop/composition/tests/desktop-headless-training-public.unit.test.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-training-resources.unit.test.ts',
    'modules/hosts/desktop/composition/tests/composeDesktopPythonRuntimeFeature.unit.test.ts',
    'modules/hosts/shared/composition/tests/headless-model-training-public-fixture.ts',
    'modules/hosts/shared/composition/tests/headless-model-training-host-review.unit.test.ts',
    'modules/contracts/headless/tests/headless-training-public-inputs.unit.test.ts',
    'modules/contracts/headless/tests/headless-read-request.unit.test.ts',
    'modules/adapters/transport/headless-loopback/tests/desktop-headless-loopback.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-training-public-workflow.unit.test.ts',
    'modules/contracts/README.md',
    'modules/hosts/README.md',
    'modules/adapters/runtime/python/README.md',
    'modules/adapters/transport/headless-mcp/README.md',
    'modules/adapters/transport/headless-loopback/README.md',
    'docs/adr/ADR-0049-bounded-local-training-storage.md',
    'docs/adr/ADR-0047-headless-system-builder-delegation.md',
    'docs/security/headless-system-builder-threat-model.md',
    'docs/diagnostics/ai-development-control-plane.md',
    'docs/diagnostics/headless-client-skill.md',
    'skills/control-ai-system-builder/SKILL.md',
    'skills/control-ai-system-builder/references/models.md',
    'skills/control-ai-system-builder/references/mcp-tools.json',
    'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts',
    'docs/context/packs/desktop-host.pack.md',
    'docs/context/prompt-routing.md',
    'dev-tools/helpers/control_plane/catalog.py',
    'dev-tools/helpers/tests/test_control_plane_training_public_desktop.py',
    'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
    'modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts',
    'modules/contracts/headless/headless-model-training-task.ts',
    'modules/contracts/headless/tests/headless-model-training-task.unit.test.ts',
    'modules/hosts/desktop/composition/desktopPythonRuntimeHelpers.ts',
    'modules/hosts/server/composition/composeManagedAgentReads.ts',
    'apps/desktop/src/main/desktopHeadlessPlanApprovalIpc.ts',
    'apps/desktop/src/preload/exposedApi.ts',
    'apps/desktop/src/main/tests/desktop-headless-plan-approval-ipc.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-model-download-plan.unit.test.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-reads.unit.test.ts',
)
TRAINING_PUBLIC_DESKTOP_CODE = (
    'modules/adapters/transport/headless-mcp/generateHeadlessMcpToolReference.mts',
    'modules/hosts/desktop/composition/composeDesktopHost.ts',
    'modules/hosts/desktop/composition/composeDesktopPythonRuntimeFeature.ts',
    'modules/hosts/desktop/composition/composeDesktopModelFeature.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessTraining.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessPlanApprovals.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts',
    'modules/hosts/shared/composition/headlessTrainingPlanInputs.ts',
    'modules/contracts/headless/headless-read-request.ts',
    'modules/contracts/headless/headless-read-result.ts',
    'modules/adapters/transport/headless-loopback/startDesktopHeadlessLoopback.ts',
    'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
    'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
    'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
    'modules/contracts/headless/headless-model-training-task.ts',
    'modules/hosts/desktop/composition/desktopPythonRuntimeHelpers.ts',
    'modules/hosts/server/composition/composeManagedAgentReads.ts',
    'apps/desktop/src/main/desktopHeadlessPlanApprovalIpc.ts',
    'apps/desktop/src/preload/exposedApi.ts',
)
TRAINING_PUBLIC_DESKTOP_NODE_TESTS = (
    'modules/hosts/desktop/composition/tests/desktop-headless-training-resources.unit.test.ts',
    'modules/contracts/headless/tests/headless-training-public-inputs.unit.test.ts',
    'apps/desktop/src/main/tests/desktop-headless-plan-approval-ipc.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-training-public-workflow.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-model-download-plan.unit.test.ts',
)
TRAINING_PUBLIC_DESKTOP_UI_TESTS = (
    'modules/hosts/desktop/composition/tests/desktop-headless-training-public.unit.test.ts',
    'modules/hosts/desktop/composition/tests/composeDesktopPythonRuntimeFeature.unit.test.ts',
)
TRAINING_PUBLIC_DESKTOP_REQUIRED = (
    'modules/adapters/transport/headless-mcp/generateHeadlessMcpToolReference.mts',
    'modules/hosts/desktop/composition/composeDesktopHost.ts',
    'modules/hosts/desktop/composition/composeDesktopPythonRuntimeFeature.ts',
    'modules/hosts/desktop/composition/composeDesktopModelFeature.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessTraining.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessPlanApprovals.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts',
    'modules/hosts/shared/composition/headlessTrainingPlanInputs.ts',
    'modules/contracts/headless/headless-read-request.ts',
    'modules/contracts/headless/headless-read-result.ts',
    'modules/adapters/transport/headless-loopback/startDesktopHeadlessLoopback.ts',
    'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
    'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
    'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
    'modules/contracts/headless/headless-model-training-task.ts',
    'modules/hosts/desktop/composition/desktopPythonRuntimeHelpers.ts',
    'modules/hosts/server/composition/composeManagedAgentReads.ts',
    'apps/desktop/src/main/desktopHeadlessPlanApprovalIpc.ts',
    'apps/desktop/src/preload/exposedApi.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-training-resources.unit.test.ts',
    'modules/contracts/headless/tests/headless-training-public-inputs.unit.test.ts',
    'apps/desktop/src/main/tests/desktop-headless-plan-approval-ipc.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-training-public-workflow.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-model-download-plan.unit.test.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-training-public.unit.test.ts',
    'modules/hosts/desktop/composition/tests/composeDesktopPythonRuntimeFeature.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts',
    'modules/adapters/transport/headless-loopback/tests/desktop-headless-loopback.unit.test.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-reads.unit.test.ts',
    'modules/hosts/shared/composition/tests/headless-model-training-public-fixture.ts',
    'dev-tools/helpers/tests/test_control_plane_focused.py',
    'dev-tools/helpers/run_vitest_checks.mjs',
)


# Finite Managed training software checks. No physical worker, scoring or supplier IO.
TRAINING_PUBLIC_MANAGED_SCOPE = (
    'modules/contracts/headless/tests/headless-model-training-inputs.unit.test.ts',
    'modules/hosts/shared/composition/composeHeadlessTrainingResources.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessTraining.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-training-resources.unit.test.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-training-public.unit.test.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-reads.unit.test.ts',
    'modules/hosts/shared/composition/headlessModelTrainingReview.ts',
    'modules/hosts/shared/composition/headlessTrainingPlanInputs.ts',
    'modules/hosts/shared/composition/headlessModelTrainingTasks.ts',
    'modules/hosts/shared/composition/tests/headless-model-training-host-review.unit.test.ts',
    'modules/hosts/shared/composition/tests/headless-model-training-public-fixture.ts',
    'modules/hosts/shared/composition/tests/headless-model-training-reviews.unit.test.ts',
    'modules/hosts/server/composition/composeServerHost.ts',
    'modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts',
    'modules/hosts/server/composition/composeManagedHeadlessPlanApprovals.ts',
    'modules/hosts/server/composition/composeManagedAgentReads.ts',
    'modules/hosts/server/composition/tests/managed-headless-training-public.unit.test.ts',
    'modules/hosts/server/composition/tests/managed-headless-agent-reads.unit.test.ts',
    'modules/hosts/server/composition/tests/composeServerHost.unit.test.ts',
    'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
    'modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts',
    'apps/server/src/createServer.ts',
    'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
    'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
    'modules/adapters/transport/headless-mcp/tests/headless-managed-training-public.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-training-public-workflow.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts',
    'apps/thin-client/src/features/workspace/api/managedBrowserConsentClient.ts',
    'apps/thin-client/src/features/workspace/tests/managed-browser-consent-client.unit.test.ts',
    'dev-tools/helpers/control_plane/catalog.py',
    'dev-tools/helpers/tests/test_control_plane_training_public_managed.py',
    'modules/hosts/README.md',
    'modules/hosts/server/composition/README.md',
    'modules/hosts/desktop/composition/README.md',
    'modules/adapters/transport/api-express/README.md',
    'modules/adapters/transport/headless-mcp/README.md',
    'modules/adapters/runtime/python/README.md',
    'docs/adr/ADR-0047-headless-system-builder-delegation.md',
    'docs/adr/ADR-0049-bounded-local-training-storage.md',
    'docs/security/headless-system-builder-threat-model.md',
    'docs/context/packs/server-host.pack.md',
    'docs/context/packs/desktop-host.pack.md',
    'docs/context/prompt-routing.md',
    'docs/diagnostics/headless-client-skill.md',
    'docs/diagnostics/ai-development-control-plane.md',
    'skills/control-ai-system-builder/SKILL.md',
    'skills/control-ai-system-builder/references/models.md',
    'skills/control-ai-system-builder/references/mcp-tools.json',
    'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts',
    'docs/headless-skills-ui-takeover-implementation-roadmap.md',
    'docs/operations/roadmap-supporting-work.json',
    'docs/operations/roadmap-supporting-work/links-0011.json',
    'docs/operations/roadmap-user-support-descriptions.json',
)
TRAINING_PUBLIC_MANAGED_CODE = (
    'modules/hosts/shared/composition/composeHeadlessTrainingResources.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessTraining.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts',
    'modules/hosts/shared/composition/headlessModelTrainingReview.ts',
    'modules/hosts/shared/composition/headlessTrainingPlanInputs.ts',
    'modules/hosts/shared/composition/headlessModelTrainingTasks.ts',
    'modules/hosts/server/composition/composeServerHost.ts',
    'modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts',
    'modules/hosts/server/composition/composeManagedHeadlessPlanApprovals.ts',
    'modules/hosts/server/composition/composeManagedAgentReads.ts',
    'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
    'apps/server/src/createServer.ts',
    'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
    'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
    'apps/thin-client/src/features/workspace/api/managedBrowserConsentClient.ts',
)
TRAINING_PUBLIC_MANAGED_NODE_TESTS = (
    'modules/contracts/headless/tests/headless-model-training-inputs.unit.test.ts',
    'modules/hosts/shared/composition/tests/headless-model-training-host-review.unit.test.ts',
    'modules/hosts/server/composition/tests/managed-headless-agent-reads.unit.test.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-training-resources.unit.test.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-reads.unit.test.ts',
    'modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts',
    'modules/hosts/server/composition/tests/composeServerHost.unit.test.ts',
    'modules/hosts/shared/composition/tests/headless-model-download-public-roots.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-training-public-workflow.unit.test.ts',
)
TRAINING_PUBLIC_MANAGED_UI_TESTS = (
    'apps/thin-client/src/features/workspace/tests/managed-browser-consent-client.unit.test.ts',
    'modules/hosts/server/composition/tests/managed-headless-training-public.unit.test.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-training-public.unit.test.ts',
)
TRAINING_PUBLIC_MANAGED_REQUIRED = (
    'modules/contracts/headless/tests/headless-model-training-inputs.unit.test.ts',
    'modules/hosts/shared/composition/composeHeadlessTrainingResources.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessTraining.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts',
    'modules/hosts/shared/composition/headlessModelTrainingReview.ts',
    'modules/hosts/shared/composition/headlessTrainingPlanInputs.ts',
    'modules/hosts/shared/composition/headlessModelTrainingTasks.ts',
    'modules/hosts/server/composition/composeServerHost.ts',
    'modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts',
    'modules/hosts/server/composition/composeManagedHeadlessPlanApprovals.ts',
    'modules/hosts/server/composition/composeManagedAgentReads.ts',
    'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
    'apps/server/src/createServer.ts',
    'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
    'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
    'apps/thin-client/src/features/workspace/api/managedBrowserConsentClient.ts',
    'modules/hosts/shared/composition/tests/headless-model-training-host-review.unit.test.ts',
    'modules/hosts/server/composition/tests/managed-headless-agent-reads.unit.test.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-training-resources.unit.test.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-reads.unit.test.ts',
    'modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts',
    'modules/hosts/server/composition/tests/composeServerHost.unit.test.ts',
    'modules/hosts/shared/composition/tests/headless-model-download-public-roots.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-training-public-workflow.unit.test.ts',
    'apps/thin-client/src/features/workspace/tests/managed-browser-consent-client.unit.test.ts',
    'modules/hosts/server/composition/tests/managed-headless-training-public.unit.test.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-training-public.unit.test.ts',
    'modules/hosts/shared/composition/tests/headless-model-training-public-fixture.ts',
    'dev-tools/helpers/tests/test_control_plane_training_public_managed.py',
    'dev-tools/helpers/tests/test_control_plane_focused.py',
)


MESSAGE_KEY_SCOPE = (
    'modules/application/ports/security/headless-message-fingerprint.port.ts',
    'modules/application/ports/security/index.ts',
    'modules/contracts/settings/headless-message-key.ts',
    'modules/contracts/settings/index.ts',
    'modules/adapters/security/credentials/createFilesystemHeadlessMessageKeyStore.ts',
    'modules/adapters/security/credentials/windowsCurrentUserSecretProtection.ts',
    'modules/adapters/security/credentials/tests/headless-message-key-store.unit.test.ts',
    'modules/adapters/security/credentials/README.md',
    'modules/hosts/server/composition/composeManagedMessageKeySettings.ts',
    'modules/hosts/server/composition/tests/managed-message-key-settings.unit.test.ts',
    'modules/hosts/server/composition/README.md',
    'modules/application/services/security/authorize-application-setting-mutation.service.ts',
    'modules/application/services/security/tests/authorize-application-setting-mutation.service.unit.test.ts',
    'dev-tools/helpers/control_plane/catalog.py',
    'dev-tools/helpers/tests/test_control_plane_message_keys.py',
    'docs/adr/ADR-0047-headless-system-builder-delegation.md',
    'docs/security/headless-system-builder-threat-model.md',
    'docs/diagnostics/ai-development-control-plane.md',
)
MESSAGE_KEY_CODE = (
    'modules/application/ports/security/headless-message-fingerprint.port.ts',
    'modules/application/ports/security/index.ts',
    'modules/contracts/settings/headless-message-key.ts',
    'modules/contracts/settings/index.ts',
    'modules/adapters/security/credentials/createFilesystemHeadlessMessageKeyStore.ts',
    'modules/adapters/security/credentials/windowsCurrentUserSecretProtection.ts',
    'modules/hosts/server/composition/composeManagedMessageKeySettings.ts',
    'modules/application/services/security/authorize-application-setting-mutation.service.ts',
)
MESSAGE_KEY_TESTS = (
    'modules/adapters/security/credentials/tests/headless-message-key-store.unit.test.ts',
    'modules/hosts/server/composition/tests/managed-message-key-settings.unit.test.ts',
    'modules/application/services/security/tests/authorize-application-setting-mutation.service.unit.test.ts',
)
MESSAGE_KEY_REQUIRED = (
    'modules/application/ports/security/headless-message-fingerprint.port.ts',
    'modules/application/ports/security/index.ts',
    'modules/contracts/settings/headless-message-key.ts',
    'modules/contracts/settings/index.ts',
    'modules/adapters/security/credentials/createFilesystemHeadlessMessageKeyStore.ts',
    'modules/adapters/security/credentials/windowsCurrentUserSecretProtection.ts',
    'modules/hosts/server/composition/composeManagedMessageKeySettings.ts',
    'modules/application/services/security/authorize-application-setting-mutation.service.ts',
    'modules/adapters/security/credentials/tests/headless-message-key-store.unit.test.ts',
    'modules/hosts/server/composition/tests/managed-message-key-settings.unit.test.ts',
    'modules/application/services/security/tests/authorize-application-setting-mutation.service.unit.test.ts',
    'dev-tools/helpers/tests/test_control_plane_message_keys.py',
)


# Finite Managed conversation software checks; no physical worker or model scoring.
MANAGED_CONVERSATION_SCOPE = (
    'modules/hosts/server/composition/composeManagedHeadlessConversation.ts',
    'modules/hosts/server/composition/composeServerHost.ts',
    'modules/hosts/server/composition/composeManagedAgentReads.ts',
    'modules/hosts/server/composition/composeManagedMessageKeySettings.ts',
    'modules/hosts/server/composition/tests/managed-headless-conversation.unit.test.ts',
    'modules/hosts/server/composition/tests/managed-headless-conversation-public.unit.test.ts',
    'modules/hosts/server/composition/tests/managed-headless-conversation-public.fixture.ts',
    'modules/hosts/server/composition/tests/managed-headless-agent-reads.unit.test.ts',
    'modules/hosts/server/composition/tests/composeServerHost.unit.test.ts',
    'modules/hosts/server/security/identifyManagedHeadlessRouteCaller.ts',
    'modules/hosts/server/security/tests/managed-headless-client-policy.unit.test.ts',
    'modules/contracts/headless/headless-approved-turn.ts',
    'modules/contracts/headless/tests/headless-workflow-read-result.unit.test.ts',
    'modules/contracts/settings/headless-message-key.ts',
    'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
    'modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts',
    'modules/adapters/transport/api-express/headless/tests/managed-workflow-read-routes.integration.test.ts',
    'modules/adapters/transport/api-express/security/apiRouteSecurityPolicy.ts',
    'modules/adapters/transport/api-express/security/security-enforcement.unit.test.ts',
    'apps/server/src/createServer.ts',
    'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
    'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
    'modules/adapters/transport/headless-mcp/tests/headless-managed-conversation-public.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts',
    'dev-tools/helpers/control_plane/catalog.py',
    'dev-tools/helpers/tests/test_control_plane_conversations_managed.py',
    'modules/hosts/server/composition/README.md',
    'modules/hosts/server/README.md',
    'modules/hosts/README.md',
    'modules/adapters/transport/api-express/README.md',
    'modules/adapters/transport/headless-mcp/README.md',
    'docs/adr/ADR-0047-headless-system-builder-delegation.md',
    'docs/security/headless-system-builder-threat-model.md',
    'docs/context/packs/server-host.pack.md',
    'docs/context/prompt-routing.md',
    'docs/diagnostics/headless-client-skill.md',
    'docs/diagnostics/ai-development-control-plane.md',
    'skills/control-ai-system-builder/SKILL.md',
    'skills/control-ai-system-builder/references/models.md',
    'skills/control-ai-system-builder/references/mcp-tools.json',
    'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts',
    'docs/operations/roadmap-supporting-work.json',
    'docs/operations/roadmap-supporting-work/links-0011.json',
    'docs/operations/roadmap-user-support-descriptions.json',
    'docs/headless-skills-ui-takeover-implementation-roadmap.md',
    'modules/adapters/runtime/python/createPythonRuntimePort.ts',
    'modules/adapters/runtime/python/tests/createPythonRuntimeAdapterFoundation.unit.test.ts',
    'modules/adapters/runtime/python/README.md',
    'modules/adapters/runtime/python/worker/app.py',
    'modules/adapters/runtime/python/worker/tests/test_worker_app.py',
)
MANAGED_CONVERSATION_CODE = (
    'modules/hosts/server/composition/composeManagedHeadlessConversation.ts',
    'modules/hosts/server/composition/composeServerHost.ts',
    'modules/hosts/server/composition/composeManagedAgentReads.ts',
    'modules/hosts/server/composition/composeManagedMessageKeySettings.ts',
    'modules/contracts/headless/headless-approved-turn.ts',
    'modules/contracts/settings/headless-message-key.ts',
    'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
    'modules/adapters/transport/api-express/security/apiRouteSecurityPolicy.ts',
    'apps/server/src/createServer.ts',
    'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
    'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
    'modules/adapters/runtime/python/createPythonRuntimePort.ts',
)
MANAGED_CONVERSATION_NODE_TESTS = (
    'modules/adapters/runtime/python/tests/createPythonRuntimeAdapterFoundation.unit.test.ts',
    'modules/hosts/server/composition/tests/managed-headless-conversation.unit.test.ts',
    'modules/hosts/server/composition/tests/managed-headless-agent-reads.unit.test.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-conversation.unit.test.ts',
    'modules/contracts/headless/tests/headless-workflow-read-result.unit.test.ts',
    'modules/adapters/transport/api-express/headless/tests/managed-workflow-read-routes.integration.test.ts',
    'modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts',
    'modules/adapters/transport/api-express/security/security-enforcement.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-managed-conversation-public.unit.test.ts',
    'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts',
)
MANAGED_CONVERSATION_UI_TESTS = (
    'modules/hosts/server/composition/tests/managed-headless-conversation-public.unit.test.ts',
)
MANAGED_CONVERSATION_REQUIRED = (
    'modules/hosts/server/composition/composeManagedHeadlessConversation.ts',
    'modules/hosts/server/composition/composeServerHost.ts',
    'modules/hosts/server/composition/composeManagedAgentReads.ts',
    'modules/hosts/server/composition/composeManagedMessageKeySettings.ts',
    'modules/contracts/headless/headless-approved-turn.ts',
    'modules/contracts/settings/headless-message-key.ts',
    'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
    'modules/adapters/transport/api-express/security/apiRouteSecurityPolicy.ts',
    'modules/adapters/transport/api-express/security/security-enforcement.unit.test.ts',
    'apps/server/src/createServer.ts',
    'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
    'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
    'modules/adapters/runtime/python/createPythonRuntimePort.ts',
    'modules/hosts/server/composition/tests/managed-headless-conversation.unit.test.ts',
    'modules/hosts/server/composition/tests/managed-headless-agent-reads.unit.test.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-conversation.unit.test.ts',
    'modules/contracts/headless/tests/headless-workflow-read-result.unit.test.ts',
    'modules/adapters/transport/api-express/headless/tests/managed-workflow-read-routes.integration.test.ts',
    'modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-managed-conversation-public.unit.test.ts',
    'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts',
    'modules/hosts/server/composition/tests/managed-headless-conversation-public.unit.test.ts',
    'modules/adapters/runtime/python/tests/createPythonRuntimeAdapterFoundation.unit.test.ts',
    'modules/hosts/server/composition/tests/managed-headless-conversation-public.fixture.ts',
    'dev-tools/helpers/tests/test_control_plane_conversations_managed.py',
    'dev-tools/helpers/tests/test_control_plane_focused.py',
    'dev-tools/helpers/run_vitest_checks.mjs',
)


# Source edits select inert checks. Actual public execution is explicit-only.
PUBLIC_MODEL_HOST_TRIAL_GUARD = "dev-tools/scripts/qualification/headless-model-hosts/public_model_host_trial.py"
TRAINING_STORAGE_BOUNDARY_CODE = (
    "modules/hosts/shared/composition/composeBoundedLocalHeadlessTrainingConfiguration.ts",
    "modules/hosts/desktop/composition/composeDesktopHost.ts",
)
TRAINING_STORAGE_BOUNDARY_NODE = ("modules/hosts/shared/composition/tests/bounded-local-headless-training-configuration.unit.test.ts",)
TRAINING_STORAGE_BOUNDARY_UI = (
    "modules/hosts/desktop/composition/tests/desktop-owned-shutdown.unit.test.ts",
    "modules/hosts/desktop/composition/tests/desktop-headless-training-public.unit.test.ts",
    "modules/hosts/server/composition/tests/managed-headless-training-public.unit.test.ts",
)
TRAINING_STORAGE_BOUNDARY_SCOPE = TRAINING_STORAGE_BOUNDARY_CODE + TRAINING_STORAGE_BOUNDARY_NODE + TRAINING_STORAGE_BOUNDARY_UI + (
    "modules/hosts/desktop/composition/README.md", "modules/hosts/shared/composition/README.md",
    "docs/security/headless-system-builder-threat-model.md", "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_training_storage_boundary.py",
)
TRAINING_STORAGE_BOUNDARY_REQUIRED = TRAINING_STORAGE_BOUNDARY_CODE + TRAINING_STORAGE_BOUNDARY_NODE + TRAINING_STORAGE_BOUNDARY_UI + (
    "modules/adapters/runtime/python/client/approvedTrainingTaskSession.ts",
    "modules/adapters/storage/filesystem/artifact-store/createFilesystemTrainingResultFileByteStorageAdapter.ts",
    "dev-tools/helpers/run_vitest_checks.mjs", "dev-tools/helpers/tests/test_control_plane_training_storage_boundary.py",
)
PUBLIC_MODEL_HOST_TRIAL_TEST = "dev-tools/helpers/tests/test_control_plane_public_model_host_trial.py"
PUBLIC_MODEL_VERIFICATION_GUARD = "dev-tools/scripts/qualification/headless-model-hosts/public_model_host_verification.py"
PUBLIC_MODEL_VERIFICATION_TEST = "dev-tools/helpers/tests/test_control_plane_public_model_verification.py"
PUBLIC_MODEL_CONTINUATION_GUARD = "dev-tools/scripts/qualification/headless-model-hosts/public_model_host_continuation.py"
PUBLIC_MODEL_CONTINUATION_TEST = "dev-tools/helpers/tests/test_control_plane_public_model_continuation.py"
PUBLIC_MODEL_CONTINUATION_SCOPE = (PUBLIC_MODEL_CONTINUATION_GUARD, PUBLIC_MODEL_CONTINUATION_TEST,
    "dev-tools/helpers/control_plane/catalog.py", "dev-tools/scripts/qualification/headless-model-hosts/README.md",
    "docs/diagnostics/ai-development-control-plane.md", "docs/security/headless-system-builder-threat-model.md")
PUBLIC_MODEL_CONTINUATION_REQUIRED = (PUBLIC_MODEL_CONTINUATION_GUARD, PUBLIC_MODEL_CONTINUATION_TEST,
    PUBLIC_MODEL_VERIFICATION_GUARD, PUBLIC_MODEL_VERIFICATION_TEST, PUBLIC_MODEL_HOST_TRIAL_GUARD,
    PUBLIC_MODEL_HOST_TRIAL_TEST, "dev-tools/helpers/tests/test_control_plane_public_model_host_profile.py",
    "dev-tools/helpers/tests/test_control_plane_focused.py",
    "dev-tools/scripts/qualification/headless-model-hosts/desktop-public-training-feature.ts",
    "dev-tools/scripts/qualification/headless-model-hosts/public-training-workflow.ts",
    "dev-tools/scripts/qualification/headless-model-hosts/public-model-host-inputs.ts",
    "dev-tools/scripts/qualification/headless-training/bounded-training-feature-profile.ts")
PUBLIC_MODEL_RECHECK_GUARD = "dev-tools/scripts/qualification/headless-model-hosts/public_model_host_recheck.py"
PUBLIC_MODEL_RECHECK_TEST = "dev-tools/helpers/tests/test_control_plane_public_model_recheck.py"
PUBLIC_MODEL_RECHECK_SCOPE = (PUBLIC_MODEL_RECHECK_GUARD, PUBLIC_MODEL_RECHECK_TEST) + PUBLIC_MODEL_CONTINUATION_SCOPE[2:]
PUBLIC_MODEL_RECHECK_REQUIRED = (PUBLIC_MODEL_RECHECK_GUARD, PUBLIC_MODEL_RECHECK_TEST) + PUBLIC_MODEL_CONTINUATION_REQUIRED
MANAGED_MODEL_PERSISTENCE_CODE = (
    "dev-tools/scripts/qualification/headless-model-hosts/managed-training-postgres-fixture.ts",
    "dev-tools/scripts/qualification/headless-model-hosts/managed-public-training-feature.ts",
    "modules/hosts/shared/composition/tests/headless-model-download-root-fixture.ts",
    "modules/hosts/shared/composition/tests/headless-model-training-public-fixture.ts",
    "dev-tools/scripts/qualification/visual-composer/managed-reference-database.d.mts",
)
MANAGED_MODEL_PERSISTENCE_TEST = "dev-tools/scripts/qualification/headless-model-hosts/managed-training-postgres-fixture.unit.test.ts"
MANAGED_MODEL_PERSISTENCE_ROUTING = "dev-tools/helpers/tests/test_control_plane_managed_model_persistence.py"
MANAGED_MODEL_PERSISTENCE_SCOPE = MANAGED_MODEL_PERSISTENCE_CODE + (MANAGED_MODEL_PERSISTENCE_TEST, MANAGED_MODEL_PERSISTENCE_ROUTING,
    "dev-tools/helpers/control_plane/catalog.py", "modules/hosts/shared/composition/README.md",
    "dev-tools/scripts/qualification/headless-model-hosts/README.md", "docs/diagnostics/ai-development-control-plane.md",
    "docs/security/headless-system-builder-threat-model.md")
MANAGED_MODEL_PERSISTENCE_REQUIRED = MANAGED_MODEL_PERSISTENCE_CODE + (MANAGED_MODEL_PERSISTENCE_TEST, MANAGED_MODEL_PERSISTENCE_ROUTING,
    "dev-tools/scripts/qualification/visual-composer/managed-reference-database.mjs",
    "dev-tools/scripts/qualification/visual-composer/managed-reference-lifecycle.mjs",
    "modules/adapters/persistence/postgres/postgres-database.ts", "dev-tools/helpers/tests/test_control_plane_focused.py",
    "dev-tools/helpers/tests/test_control_plane_public_model_host_profile.py",
)
MANAGED_POSTGRES_FEATURE = "dev-tools/scripts/qualification/headless-model-hosts/managed-postgres-feature.ts"
MANAGED_POSTGRES_FEATURE_TEST = "dev-tools/scripts/qualification/headless-model-hosts/managed-postgres-feature.unit.test.ts"
MANAGED_POSTGRES_FEATURE_SCOPE = (MANAGED_POSTGRES_FEATURE, MANAGED_POSTGRES_FEATURE_TEST,
    MANAGED_MODEL_PERSISTENCE_ROUTING, "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/scripts/qualification/headless-model-hosts/README.md", "docs/diagnostics/ai-development-control-plane.md",
    "docs/security/headless-system-builder-threat-model.md")
MANAGED_POSTGRES_FEATURE_REQUIRED = (MANAGED_POSTGRES_FEATURE, MANAGED_POSTGRES_FEATURE_TEST) + MANAGED_MODEL_PERSISTENCE_REQUIRED
MODEL_FIXTURE_EARLY_CLOSE_SCOPE = (MANAGED_MODEL_PERSISTENCE_CODE[3], MANAGED_POSTGRES_FEATURE_TEST,
    MANAGED_MODEL_PERSISTENCE_ROUTING, "dev-tools/helpers/control_plane/catalog.py",
    "modules/hosts/shared/composition/README.md", "dev-tools/scripts/qualification/headless-model-hosts/README.md",
    "docs/security/headless-system-builder-threat-model.md")
PUBLIC_MODEL_MANAGED_GUARD = "dev-tools/scripts/qualification/headless-model-hosts/public_model_host_managed.py"
PUBLIC_MODEL_MANAGED_TEST = "dev-tools/helpers/tests/test_control_plane_public_model_managed.py"
MANAGED_OWNED_TRAINING_CODE = "dev-tools/scripts/qualification/headless-model-hosts/managed-owned-training-feature.ts"
MANAGED_OWNED_TRAINING_TEST = "dev-tools/scripts/qualification/headless-model-hosts/managed-owned-training-feature.unit.test.ts"
PUBLIC_MODEL_MANAGED_SCOPE = (PUBLIC_MODEL_MANAGED_GUARD, PUBLIC_MODEL_MANAGED_TEST, MANAGED_OWNED_TRAINING_CODE,
    MANAGED_OWNED_TRAINING_TEST, MANAGED_MODEL_PERSISTENCE_CODE[1], "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/scripts/qualification/headless-model-hosts/README.md", "docs/diagnostics/ai-development-control-plane.md",
    "docs/security/headless-system-builder-threat-model.md")
PUBLIC_MODEL_MANAGED_REQUIRED = (PUBLIC_MODEL_MANAGED_GUARD, PUBLIC_MODEL_MANAGED_TEST, MANAGED_OWNED_TRAINING_CODE,
    MANAGED_OWNED_TRAINING_TEST, MANAGED_MODEL_PERSISTENCE_CODE[1], MANAGED_MODEL_PERSISTENCE_CODE[0],
    "dev-tools/scripts/qualification/headless-model-hosts/public-model-host-inputs.ts",
    "dev-tools/scripts/qualification/headless-model-hosts/public-training-workflow.ts",
    "dev-tools/scripts/qualification/headless-training/bounded-training-feature-profile.ts", MANAGED_MODEL_PERSISTENCE_CODE[3],
    PUBLIC_MODEL_VERIFICATION_GUARD, PUBLIC_MODEL_RECHECK_GUARD, PUBLIC_MODEL_CONTINUATION_GUARD, PUBLIC_MODEL_HOST_TRIAL_GUARD,
    "dev-tools/scripts/qualification/visual-composer/managed-reference-database.mjs",
    "dev-tools/scripts/qualification/visual-composer/managed-reference-lifecycle.mjs")
VALID_MODEL_TRANSFER_INPUT_CODE = "modules/adapters/runtime/python/worker/tests/model_source_valid_tiny_fixture.py"
VALID_MODEL_TRANSFER_INPUT_TEST = "modules/adapters/runtime/python/worker/tests/test_model_source_valid_tiny_fixture.py"
VALID_MODEL_TRANSFER_FIXTURE = "modules/adapters/runtime/python/worker/tests/model_source_identity_fixture.py"
VALID_MODEL_TRANSFER_FIXTURE_TEST = "modules/adapters/runtime/python/worker/tests/test_model_source_identity_fixture.py"
VALID_MODEL_TRANSFER_ROUTING_TEST = "dev-tools/helpers/tests/test_control_plane_valid_model_transfer.py"
VALID_MODEL_TRANSFER_INPUT_SCOPE = (VALID_MODEL_TRANSFER_INPUT_CODE, VALID_MODEL_TRANSFER_INPUT_TEST,
    VALID_MODEL_TRANSFER_FIXTURE, VALID_MODEL_TRANSFER_FIXTURE_TEST, VALID_MODEL_TRANSFER_ROUTING_TEST,
    "dev-tools/helpers/control_plane/catalog.py", "modules/adapters/runtime/python/worker/README.md",
    "dev-tools/scripts/qualification/headless-model-download/README.md", "docs/diagnostics/ai-development-control-plane.md",
    "docs/security/headless-system-builder-threat-model.md")
VALID_MODEL_TRANSFER_INPUT_REQUIRED = VALID_MODEL_TRANSFER_INPUT_SCOPE + (
    "dev-tools/scripts/qualification/headless-training/bounded-training-feature-profile.ts",
    "dev-tools/helpers/tests/test_control_plane_focused.py")
VALID_PUBLIC_DOWNLOAD_DRIVER = "dev-tools/scripts/qualification/headless-model-download/public-model-download-feature.ts"
VALID_PUBLIC_DOWNLOAD_HELPER = "dev-tools/scripts/qualification/headless-model-download/public-model-download-inputs.ts"
VALID_PUBLIC_DOWNLOAD_ENTRY = "dev-tools/scripts/qualification/headless-model-download/valid-tiny-model-download-feature.ts"
VALID_PUBLIC_DOWNLOAD_NODE_TESTS = ("dev-tools/scripts/qualification/headless-model-download/public-model-download-inputs.unit.test.ts",
    "modules/hosts/shared/composition/tests/headless-model-download-root-fixture.unit.test.ts")
VALID_PUBLIC_DOWNLOAD_SCOPE = (VALID_PUBLIC_DOWNLOAD_DRIVER, VALID_PUBLIC_DOWNLOAD_HELPER, VALID_PUBLIC_DOWNLOAD_ENTRY,
    *VALID_PUBLIC_DOWNLOAD_NODE_TESTS, "modules/hosts/shared/composition/tests/headless-model-download-root-fixture.ts",
    "dev-tools/helpers/control_plane/catalog.py", VALID_MODEL_TRANSFER_ROUTING_TEST,
    "dev-tools/scripts/qualification/headless-model-download/README.md", "docs/diagnostics/ai-development-control-plane.md",
    "docs/security/headless-system-builder-threat-model.md")
VALID_PUBLIC_DOWNLOAD_REQUIRED = VALID_PUBLIC_DOWNLOAD_SCOPE + (VALID_MODEL_TRANSFER_INPUT_CODE,
    VALID_MODEL_TRANSFER_FIXTURE, "dev-tools/scripts/qualification/headless-training/bounded-training-feature-profile.ts",
    "dev-tools/scripts/qualification/headless-model-hosts/public-model-host-inputs.ts",
    "dev-tools/helpers/tests/test_control_plane_focused.py")
MANAGED_PUBLIC_APPROVAL_CODE = "dev-tools/scripts/qualification/headless-model-hosts/managed-public-plan-approval.ts"
MANAGED_PUBLIC_APPROVAL_TEST = "dev-tools/scripts/qualification/headless-model-hosts/managed-public-plan-approval.unit.test.ts"
MANAGED_PUBLIC_APPROVAL_NODE_TESTS = (MANAGED_PUBLIC_APPROVAL_TEST,
    "modules/hosts/server/composition/tests/managed-headless-browser-documents.unit.test.ts",
    "modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts")
MANAGED_PUBLIC_APPROVAL_SCOPE = (MANAGED_PUBLIC_APPROVAL_CODE, MANAGED_PUBLIC_APPROVAL_TEST,
    MANAGED_MODEL_PERSISTENCE_CODE[1], "dev-tools/helpers/control_plane/catalog.py", PUBLIC_MODEL_MANAGED_TEST,
    "dev-tools/scripts/qualification/headless-model-hosts/README.md", "docs/diagnostics/ai-development-control-plane.md",
    "docs/security/headless-system-builder-threat-model.md")
MANAGED_PUBLIC_APPROVAL_REQUIRED = (MANAGED_PUBLIC_APPROVAL_CODE, MANAGED_MODEL_PERSISTENCE_CODE[1]) + MANAGED_PUBLIC_APPROVAL_NODE_TESTS + (
    "modules/hosts/server/composition/composeManagedBrowserConsent.ts",
    "modules/hosts/server/composition/createManagedHeadlessBrowserDocuments.ts", PUBLIC_MODEL_MANAGED_TEST,
    "dev-tools/helpers/tests/test_control_plane_focused.py", "modules/contracts/headless/desktop-headless-plan-approval.ts")
NATIVE_CONTROLLER_ACK_CODE = "dev-tools/scripts/qualification/headless-model-hosts/native-controller-ack-diagnostic.ts"
NATIVE_CONTROLLER_ACK_TEST = "dev-tools/scripts/qualification/headless-model-hosts/native-controller-ack-diagnostic.unit.test.ts"
NATIVE_CONTROLLER_ACK_ROUTING_TEST = "dev-tools/helpers/tests/test_control_plane_native_controller_diagnostic.py"
NATIVE_CONTROLLER_ACK_SCOPE = (NATIVE_CONTROLLER_ACK_CODE, NATIVE_CONTROLLER_ACK_TEST, NATIVE_CONTROLLER_ACK_ROUTING_TEST,
    "dev-tools/helpers/control_plane/catalog.py", "dev-tools/scripts/qualification/headless-model-hosts/README.md",
    "docs/security/headless-system-builder-threat-model.md")
NATIVE_CONTROLLER_ACK_REQUIRED = (NATIVE_CONTROLLER_ACK_CODE, NATIVE_CONTROLLER_ACK_TEST, NATIVE_CONTROLLER_ACK_ROUTING_TEST,
    "modules/hosts/shared/composition/composeHeadlessTrainingResources.ts",
    "modules/adapters/runtime/python/supervisor/windowsOriginalWorkerLaunch.ts",
    "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
    "dev-tools/scripts/qualification/headless-training/bounded-training-feature-profile.ts",
    "dev-tools/scripts/qualification/headless-model-hosts/public-model-host-inputs.ts")
PUBLIC_MODEL_HOST_PROFILE_SCOPE = (
    'dev-tools/scripts/qualification/headless-model-hosts/public-training-workflow.ts',
    'dev-tools/scripts/qualification/headless-model-hosts/public-training-workflow.unit.test.ts',
    'dev-tools/scripts/qualification/headless-model-hosts/managed-public-training-feature.ts',
    'dev-tools/scripts/qualification/headless-model-hosts/public-model-host-inputs.ts',
    'dev-tools/scripts/qualification/headless-model-hosts/public-model-host-inputs.unit.test.ts',
    'dev-tools/scripts/qualification/headless-model-hosts/desktop-public-training-feature.ts',
    'dev-tools/scripts/qualification/headless-model-hosts/README.md',
    'dev-tools/scripts/qualification/headless-training/bounded-training-feature-profile.ts',
    'dev-tools/scripts/qualification/headless-training/bounded-training-feature.ts',
    'dev-tools/scripts/qualification/headless-training/bounded-text-generation-feature.ts',
    'dev-tools/scripts/qualification/headless-training/README.md',
    'dev-tools/helpers/control_plane/catalog.py',
    'dev-tools/helpers/tests/test_control_plane_public_model_host_profile.py',
    'docs/diagnostics/ai-development-control-plane.md',
    'docs/security/headless-system-builder-threat-model.md',
    PUBLIC_MODEL_HOST_TRIAL_GUARD,
    PUBLIC_MODEL_HOST_TRIAL_TEST,
    PUBLIC_MODEL_VERIFICATION_GUARD,
    PUBLIC_MODEL_VERIFICATION_TEST,
)
PUBLIC_MODEL_HOST_PROFILE_CODE = (
    'dev-tools/scripts/qualification/headless-model-hosts/public-training-workflow.ts',
    'dev-tools/scripts/qualification/headless-model-hosts/managed-public-training-feature.ts',
    'dev-tools/scripts/qualification/headless-model-hosts/public-model-host-inputs.ts',
    'dev-tools/scripts/qualification/headless-model-hosts/desktop-public-training-feature.ts',
    'dev-tools/scripts/qualification/headless-training/bounded-training-feature-profile.ts',
    'dev-tools/scripts/qualification/headless-training/bounded-training-feature.ts',
    'dev-tools/scripts/qualification/headless-training/bounded-text-generation-feature.ts',
)
PUBLIC_MODEL_HOST_PROFILE_TESTS = (
    'dev-tools/scripts/qualification/headless-model-hosts/public-training-workflow.unit.test.ts',
    'dev-tools/scripts/qualification/headless-model-hosts/public-model-host-inputs.unit.test.ts',
)
PUBLIC_MODEL_HOST_PROFILE_REQUIRED = (
    PUBLIC_MODEL_VERIFICATION_GUARD,
    PUBLIC_MODEL_VERIFICATION_TEST,
    'dev-tools/scripts/qualification/headless-model-hosts/public-training-workflow.ts',
    'dev-tools/scripts/qualification/headless-model-hosts/public-training-workflow.unit.test.ts',
    'dev-tools/scripts/qualification/headless-model-hosts/managed-public-training-feature.ts',
    'dev-tools/scripts/qualification/headless-model-hosts/public-model-host-inputs.ts',
    'dev-tools/scripts/qualification/headless-model-hosts/desktop-public-training-feature.ts',
    'dev-tools/scripts/qualification/headless-training/bounded-training-feature-profile.ts',
    'dev-tools/scripts/qualification/headless-training/bounded-training-feature.ts',
    'dev-tools/scripts/qualification/headless-training/bounded-text-generation-feature.ts',
    'dev-tools/scripts/qualification/headless-model-hosts/public-model-host-inputs.unit.test.ts',
    'dev-tools/helpers/tests/test_control_plane_public_model_host_profile.py',
    'dev-tools/helpers/tests/test_control_plane_focused.py',
    PUBLIC_MODEL_HOST_TRIAL_GUARD,
    PUBLIC_MODEL_HOST_TRIAL_TEST,
)

PLAN_STEP_STARTUP_CODE = (
    "modules/contracts/headless/headless-plan-step-wire.ts",
    "modules/adapters/transport/headless-loopback/startDesktopHeadlessLoopback.ts",
    "modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts",
    "modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts",
    "dev-tools/scripts/qualification/headless-model-hosts/desktop-public-training-feature.ts",
)
PLAN_STEP_STARTUP_TESTS = (
    "modules/adapters/transport/headless-loopback/tests/desktop-headless-loopback.unit.test.ts",
    "modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts",
    "modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts",
    "modules/adapters/transport/api-express/security/security-enforcement.unit.test.ts",
)
PLAN_STEP_STARTUP_SCOPE = PLAN_STEP_STARTUP_CODE + PLAN_STEP_STARTUP_TESTS + (
    "modules/contracts/README.md",
    "modules/adapters/transport/headless-loopback/README.md",
    "modules/adapters/transport/headless-mcp/README.md",
    "modules/adapters/transport/api-express/README.md",
    "dev-tools/scripts/qualification/headless-model-hosts/README.md",
    "dev-tools/helpers/control_plane/catalog.py",
    "dev-tools/helpers/tests/test_control_plane_plan_step_startup.py",
    "docs/diagnostics/ai-development-control-plane.md",
    "docs/adr/ADR-0047-headless-system-builder-delegation.md",
    "docs/security/headless-system-builder-threat-model.md",
)
PLAN_STEP_STARTUP_REQUIRED = PLAN_STEP_STARTUP_CODE + PLAN_STEP_STARTUP_TESTS + (
    "dev-tools/helpers/tests/test_control_plane_plan_step_startup.py",
    "dev-tools/helpers/tests/test_control_plane_focused.py",
)

PUBLIC_TEXT_BRIDGE_CODE = "dev-tools/scripts/qualification/headless-model-hosts/public-conversation-workflow.ts"
PUBLIC_TEXT_BRIDGE_TEST = "dev-tools/scripts/qualification/headless-model-hosts/public-conversation-workflow.unit.test.ts"
PUBLIC_TEXT_BRIDGE_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_public_text_bridge.py"
PUBLIC_TEXT_BRIDGE_SCOPE = (PUBLIC_TEXT_BRIDGE_CODE, PUBLIC_TEXT_BRIDGE_TEST, PUBLIC_TEXT_BRIDGE_CONTROLLER,
    "dev-tools/helpers/control_plane/catalog.py", "dev-tools/scripts/qualification/headless-model-hosts/README.md",
    "docs/diagnostics/ai-development-control-plane.md", "docs/security/headless-system-builder-threat-model.md")
PUBLIC_TEXT_BRIDGE_REQUIRED = PUBLIC_TEXT_BRIDGE_SCOPE + (
    "modules/contracts/headless/headless-approved-turn.ts", "modules/contracts/headless/headless-workflow-read-result.ts",
    "modules/contracts/headless/headless-read-request.ts", "modules/contracts/headless/index.ts",
    "dev-tools/helpers/tests/test_control_plane_focused.py")

PUBLIC_TEXT_HOST_DIRECTORY = "dev-tools/scripts/qualification/headless-model-hosts/"
PUBLIC_TEXT_HOST_PROFILE = PUBLIC_TEXT_HOST_DIRECTORY + "public-conversation-host-profile.ts"
PUBLIC_TEXT_HOST_TEST = PUBLIC_TEXT_HOST_DIRECTORY + "public-conversation-host-profile.unit.test.ts"
PUBLIC_TEXT_HOST_ENTRY = PUBLIC_TEXT_HOST_DIRECTORY + "public-conversation-hosts.feature.ts"
PUBLIC_TEXT_SAVED_LINEAGE_CODE = PUBLIC_TEXT_HOST_DIRECTORY + "public-conversation-saved-lineage.ts"
PUBLIC_TEXT_SAVED_LINEAGE_TEST = PUBLIC_TEXT_HOST_DIRECTORY + "public-conversation-saved-lineage.unit.test.ts"
PUBLIC_TEXT_SAVED_LINEAGE_FIXTURE = "modules/hosts/desktop/composition/tests/headless-text-workflow.fixture.ts"
PUBLIC_TEXT_HOST_CONFIGS = tuple(PUBLIC_TEXT_HOST_DIRECTORY + "public-conversation-" + mode + ".vitest.mts"
    for mode in ("desktop", "managed"))
PUBLIC_TEXT_CORRECTION_CONFIGS = tuple(PUBLIC_TEXT_HOST_DIRECTORY + "public-conversation-" + mode + "-correction.vitest.mts"
    for mode in ("desktop", "managed"))
PUBLIC_TEXT_LINEAGE_CONFIG = PUBLIC_TEXT_HOST_DIRECTORY + "public-conversation-desktop-lineage.vitest.mts"
PUBLIC_TEXT_HOST_SEEDER = "modules/hosts/server/composition/tests/managed-headless-conversation-public.fixture.ts"
PUBLIC_TEXT_HOST_CONTROLLER = "dev-tools/helpers/tests/test_control_plane_public_text_hosts.py"
PUBLIC_TEXT_HOST_SCOPE = (PUBLIC_TEXT_HOST_PROFILE, PUBLIC_TEXT_HOST_TEST, PUBLIC_TEXT_HOST_ENTRY,
    PUBLIC_TEXT_SAVED_LINEAGE_CODE, PUBLIC_TEXT_SAVED_LINEAGE_TEST, PUBLIC_TEXT_SAVED_LINEAGE_FIXTURE,
    *PUBLIC_TEXT_HOST_CONFIGS, *PUBLIC_TEXT_CORRECTION_CONFIGS, PUBLIC_TEXT_LINEAGE_CONFIG, PUBLIC_TEXT_HOST_SEEDER, PUBLIC_TEXT_HOST_CONTROLLER,
    "dev-tools/helpers/control_plane/catalog.py", PUBLIC_TEXT_HOST_DIRECTORY + "README.md",
    "docs/diagnostics/ai-development-control-plane.md", "docs/security/headless-system-builder-threat-model.md")
PUBLIC_TEXT_HOST_REQUIRED = PUBLIC_TEXT_HOST_SCOPE + (PUBLIC_TEXT_BRIDGE_CODE,
    PUBLIC_TEXT_HOST_DIRECTORY + "public-model-host-inputs.ts",
    PUBLIC_TEXT_HOST_DIRECTORY + "managed-training-postgres-fixture.ts",
    "modules/hosts/shared/composition/tests/headless-model-training-public-fixture.ts",
    "dev-tools/helpers/tests/test_control_plane_focused.py")
PUBLIC_TEXT_HOST_STARTUP_SCOPE = (PUBLIC_TEXT_HOST_ENTRY, PUBLIC_TEXT_HOST_CONTROLLER,
    "dev-tools/helpers/control_plane/catalog.py", PUBLIC_TEXT_HOST_DIRECTORY + "README.md",
    "docs/diagnostics/ai-development-control-plane.md", "docs/security/headless-system-builder-threat-model.md")
PUBLIC_TEXT_CORRECTION_SCOPE = tuple(name for name in PUBLIC_TEXT_HOST_SCOPE if name != PUBLIC_TEXT_HOST_SEEDER)
PUBLIC_TEXT_SAVED_LINEAGE_SCOPE = tuple(name for name in PUBLIC_TEXT_HOST_SCOPE
    if name not in (*PUBLIC_TEXT_HOST_CONFIGS, *PUBLIC_TEXT_CORRECTION_CONFIGS, PUBLIC_TEXT_LINEAGE_CONFIG, PUBLIC_TEXT_HOST_SEEDER))
PUBLIC_TEXT_LINEAGE_CORRECTION_SCOPE = (PUBLIC_TEXT_HOST_PROFILE, PUBLIC_TEXT_HOST_TEST, PUBLIC_TEXT_HOST_ENTRY,
    PUBLIC_TEXT_LINEAGE_CONFIG, "dev-tools/helpers/control_plane/catalog.py", PUBLIC_TEXT_HOST_CONTROLLER,
    PUBLIC_TEXT_HOST_DIRECTORY + "README.md", "docs/diagnostics/ai-development-control-plane.md",
    "docs/security/headless-system-builder-threat-model.md")

ASSET_TRUST_READ_CODE = (
    "modules/contracts/headless/headless-asset-trust.ts",
    "modules/application/use-cases/asset/headless-asset-trust.use-case.ts",
    "modules/hosts/shared/composition/headlessAssetTrust.ts",
)
ASSET_TRUST_READ_TESTS = (
    "modules/contracts/headless/tests/headless-asset-trust.unit.test.ts",
    "modules/application/use-cases/asset/tests/headless-asset-trust.unit.test.ts",
    "modules/hosts/shared/composition/tests/headless-asset-trust.unit.test.ts",
    "modules/adapters/transport/headless-mcp/tests/headless-asset-trust.unit.test.ts",
)
ASSET_METADATA_CODE = (
    "modules/contracts/headless/headless-asset-metadata.ts",
    "modules/application/use-cases/asset/headless-asset-metadata.use-case.ts",
    "modules/application/services/asset/workspace-effective-asset-source-resolver.service.ts",
) + ASSET_TRUST_READ_CODE[:2]
ASSET_METADATA_TESTS = (
    "modules/contracts/headless/tests/headless-asset-metadata.unit.test.ts",
    "modules/application/use-cases/asset/tests/headless-asset-metadata.unit.test.ts",
    "modules/application/services/asset/tests/workspace-asset-registry-read-facade.service.unit.test.ts",
    "modules/application/services/asset/tests/asset-registry-read-facade.service.unit.test.ts",
    "modules/application/services/asset/tests/workspace-effective-asset-source-resolver.service.unit.test.ts",
) + ASSET_TRUST_READ_TESTS[:2]
ASSET_METADATA_ROUTING = "dev-tools/helpers/tests/test_control_plane_headless_asset_metadata.py"
ASSET_METADATA_SCOPE = ASSET_METADATA_CODE + ASSET_METADATA_TESTS[:2] + ASSET_TRUST_READ_TESTS[:2] + (
    ASSET_METADATA_TESTS[4],
    "modules/application/use-cases/asset/README.md", "docs/diagnostics/ai-development-control-plane.md",
    "dev-tools/helpers/control_plane/catalog.py", ASSET_METADATA_ROUTING,
)
ASSET_METADATA_REQUIRED = ASSET_METADATA_CODE + ASSET_METADATA_TESTS + (
    "modules/application/use-cases/asset/README.md", ASSET_METADATA_ROUTING,
    "dev-tools/helpers/tests/test_control_plane_focused.py",
)

ASSET_PUBLIC_READS_CODE = (
    "modules/contracts/headless/headless-read-request.ts", "modules/contracts/headless/headless-read-result.ts",
    "modules/hosts/shared/composition/headlessAssetMetadata.ts",
    "modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts",
    "modules/hosts/server/composition/composeManagedAgentReads.ts",
    "modules/hosts/desktop/composition/composeDesktopHost.ts", "modules/hosts/server/composition/composeServerHost.ts",
    "modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts",
    "modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts",
    "modules/adapters/transport/headless-mcp/generateHeadlessMcpToolReference.mts",
) + ASSET_TRUST_READ_CODE[2:] + (
    "modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts",
)
ASSET_PUBLIC_READS_TESTS = (
    "modules/contracts/headless/tests/headless-asset-public-read.unit.test.ts",
    "modules/contracts/headless/tests/headless-read-request.unit.test.ts",
    "modules/hosts/shared/composition/tests/headless-asset-metadata.unit.test.ts",
    "modules/hosts/desktop/composition/tests/desktop-headless-reads.unit.test.ts",
    "modules/hosts/server/composition/tests/managed-headless-agent-reads.unit.test.ts",
    "modules/adapters/transport/headless-mcp/tests/headless-asset-public-reads.unit.test.ts",
    "modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts",
    "dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts",
) + ASSET_TRUST_READ_TESTS[2:] + (
    "modules/application/use-cases/asset-studio/tests/asset-studio-workflow.unit.test.ts",
    "modules/application/use-cases/asset-package/tests/asset-package-lifecycle.unit.test.ts",
    "modules/application/services/asset-implementation/tests/asset-implementation-resolver.service.unit.test.ts",
    "modules/contracts/asset-implementation/tests/asset-implementation-contracts.unit.test.ts",
)
ASSET_PUBLIC_READS_ROUTING = "dev-tools/helpers/tests/test_control_plane_headless_asset_public_reads.py"
ASSET_PUBLIC_READS_SCOPE = ASSET_PUBLIC_READS_CODE + ASSET_PUBLIC_READS_TESTS + (
    "modules/contracts/headless/index.ts", "modules/contracts/headless/headless-asset-metadata.ts",
    "modules/application/use-cases/asset/headless-asset-metadata.use-case.ts",
    "modules/application/use-cases/asset/tests/headless-asset-metadata.unit.test.ts",
    "modules/application/use-cases/asset/README.md", "modules/hosts/README.md",
    "modules/adapters/transport/headless-mcp/README.md",
    "skills/control-ai-system-builder/SKILL.md", "skills/control-ai-system-builder/references/assets.md",
    "skills/control-ai-system-builder/references/mcp-tools.json", "docs/context/prompt-routing.md",
    "docs/diagnostics/headless-client-skill.md", "docs/diagnostics/ai-development-control-plane.md",
    "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-headless.e2e.spec.ts",
    "dev-tools/scripts/qualification/visual-composer/managed-headless-browser-plan-approval.ts",
    "dev-tools/helpers/control_plane/catalog.py", ASSET_PUBLIC_READS_ROUTING,
    ".implementation-roadmaps/headless-skills-ui-takeover/state.json",
    "docs/headless-skills-ui-takeover-implementation-roadmap.md",
)
ASSET_PUBLIC_READS_SCOPE += ASSET_TRUST_READ_CODE[:2] + ASSET_TRUST_READ_TESTS[:2] + (
    "modules/contracts/headless/tests/headless-read-request.unit.test.ts",
    "modules/hosts/shared/README.md", "docs/architecture/asset-implementations-and-packages.md",
    "docs/context/packs/asset-authoring.pack.md", "docs/security/headless-system-builder-threat-model.md",
    "modules/hosts/shared/composition/tests/headless-asset-draft-public-fixture.ts",
    "modules/application/use-cases/asset/tests/headless-asset-draft-fixture.ts",
    "modules/application/use-cases/asset/headless-asset-planning-data.ts",
    ASSET_METADATA_ROUTING,
)
ASSET_PUBLIC_READS_REQUIRED = ASSET_PUBLIC_READS_SCOPE + ("dev-tools/helpers/tests/test_control_plane_focused.py",)
# The exact Asset-only closure changes shared read unions and Root callbacks,
# not these execution owners. Its whole host read files, original MCP/loopback
# suite, strict Root/MCP types and server build replace overlapping automatic
# checks. Unknown/missing/mixed impact and explicitly requested checks remain.
ASSET_PUBLIC_READS_REDUNDANT = (
    "headless-plan-step-startup-unit", "headless-plan-step-startup-types", "headless-plan-step-startup-mcp-types",
    "headless-plan-step-startup-server-build", "headless-training-storage-boundary-unit",
    "headless-training-storage-boundary-ui", "headless-training-storage-boundary-types",
    "headless-managed-conversation-unit", "headless-managed-conversation-root-runtime", "headless-managed-conversation-types",
    "headless-managed-conversation-mcp-types", "headless-managed-conversation-server-build",
    "headless-training-public-managed-unit", "headless-training-public-managed-ui", "headless-training-public-managed-types",
    "headless-training-public-desktop-unit", "headless-training-public-desktop-ui", "headless-training-public-desktop-types",
    "headless-training-public-desktop-mcp-types", "headless-model-download-public-server-build",
    "headless-model-download-public-unit", "headless-model-download-public-types", "headless-model-download-public-mcp-types",
    "managed-workflow-read-unit", "managed-workflow-transport-unit", "managed-workflow-transport-types", "managed-workflow-mcp-types",
    "managed-workflow-read-types", "managed-workflow-read-server-build", "headless-model-record-presentation-unit",
    "headless-model-window-profile-unit", "headless-model-window-profile-types", "headless-model-window-desktop-journey",
    "headless-model-record-presentation-types", "managed-headless-browser-live-fixture", "headless-approved-dataset-task-wiring",
    "headless-desktop-read-provider",
)

ASSET_COMPOSITION_PREVIEW_CODE = (
    "modules/contracts/headless/headless-asset-composition-preview.ts",
    "modules/application/use-cases/asset/headless-asset-composition-preview.use-case.ts",
)
ASSET_COMPOSITION_PREVIEW_TESTS = (
    "modules/contracts/headless/tests/headless-asset-composition-preview.unit.test.ts",
    "modules/application/use-cases/asset/tests/headless-asset-composition-preview.unit.test.ts",
    "modules/application/use-cases/asset-composition/tests/asset-composition-validation.use-case.unit.test.ts",
    "modules/application/services/asset/tests/asset-validation.service.unit.test.ts",
    "modules/contracts/effective-asset-projections/tests/effective-asset-projections-contracts.unit.test.ts",
    "modules/contracts/asset-composition/tests/asset-composition-contracts.unit.test.ts",
)
ASSET_COMPOSITION_PREVIEW_ROUTING = "dev-tools/helpers/tests/test_control_plane_headless_asset_composition_preview.py"
ASSET_COMPOSITION_PREVIEW_SCOPE = ASSET_COMPOSITION_PREVIEW_CODE + ASSET_COMPOSITION_PREVIEW_TESTS[:2] + (
    "modules/application/use-cases/asset/README.md", "docs/diagnostics/ai-development-control-plane.md",
    "docs/security/headless-system-builder-threat-model.md", "dev-tools/helpers/control_plane/catalog.py", ASSET_COMPOSITION_PREVIEW_ROUTING,
)
ASSET_COMPOSITION_PREVIEW_REQUIRED = ASSET_COMPOSITION_PREVIEW_SCOPE + ASSET_COMPOSITION_PREVIEW_TESTS[2:] + (
    "dev-tools/helpers/tests/test_control_plane_focused.py",
)

ASSET_PREVIEW_PUBLIC_CODE = (
    "modules/hosts/shared/composition/headlessAssetCompositionPreview.ts",
    *ASSET_COMPOSITION_PREVIEW_CODE, *ASSET_PUBLIC_READS_CODE[:2], *ASSET_PUBLIC_READS_CODE[3:9],
)
ASSET_PREVIEW_PUBLIC_TESTS = (
    "modules/contracts/headless/tests/headless-asset-composition-public-read.unit.test.ts",
    "modules/hosts/shared/composition/tests/headless-asset-composition-preview.unit.test.ts",
    "modules/adapters/transport/headless-mcp/tests/headless-asset-composition-public-reads.unit.test.ts",
)
ASSET_PREVIEW_PUBLIC_FIXTURE = "modules/hosts/shared/composition/tests/headless-asset-composition-fixture.ts"
ASSET_PREVIEW_PUBLIC_ROUTING = "dev-tools/helpers/tests/test_control_plane_headless_asset_composition_public.py"
ASSET_PREVIEW_PUBLIC_SCOPE = tuple(dict.fromkeys(ASSET_PUBLIC_READS_SCOPE + ASSET_COMPOSITION_PREVIEW_SCOPE
    + ASSET_PREVIEW_PUBLIC_CODE + ASSET_PREVIEW_PUBLIC_TESTS + (ASSET_PREVIEW_PUBLIC_FIXTURE, ASSET_PREVIEW_PUBLIC_ROUTING,
        "docs/operations/roadmap-supporting-work.json", "docs/operations/roadmap-supporting-work/links-0012.json",
        "docs/operations/roadmap-user-support-descriptions.json")))
ASSET_PREVIEW_PUBLIC_REQUIRED = tuple(dict.fromkeys(ASSET_PREVIEW_PUBLIC_SCOPE + ASSET_COMPOSITION_PREVIEW_TESTS
    + ("dev-tools/helpers/tests/test_control_plane_focused.py", "dev-tools/helpers/tests/test_control_plane_supporting_work.py")))

ASSET_PLAN_CHANGE_CODE = (
    "modules/contracts/headless/headless-asset-plan-change.ts",
    "modules/application/use-cases/asset/headless-asset-plan-change.use-case.ts",
    "modules/application/use-cases/asset/headless-asset-planning-data.ts",
)
ASSET_PLAN_CHANGE_TESTS = (
    "modules/contracts/headless/tests/headless-asset-plan-change.unit.test.ts",
    "modules/application/use-cases/asset/tests/headless-asset-plan-change.unit.test.ts",
)
ASSET_PLAN_CHANGE_ROUTING = "dev-tools/helpers/tests/test_control_plane_headless_asset_plan_change.py"
ASSET_PLAN_CHANGE_SCOPE = ASSET_PLAN_CHANGE_CODE + ASSET_PLAN_CHANGE_TESTS + (
    ASSET_COMPOSITION_PREVIEW_CODE[1], "modules/application/use-cases/asset/README.md",
    "docs/security/headless-system-builder-threat-model.md", "docs/diagnostics/ai-development-control-plane.md",
    "dev-tools/helpers/control_plane/catalog.py", ASSET_PLAN_CHANGE_ROUTING,
)
ASSET_PLAN_CHANGE_REQUIRED = ASSET_PLAN_CHANGE_SCOPE + ASSET_COMPOSITION_PREVIEW_CODE + ASSET_COMPOSITION_PREVIEW_TESTS + (
    ASSET_COMPOSITION_PREVIEW_ROUTING, "dev-tools/helpers/tests/test_control_plane_focused.py",
)

# Private Asset approval/effect closure. No public or Model/runtime activation.
ASSET_PLAN_EXECUTION_CODE = (
    'modules/contracts/headless/index.ts',
    'modules/contracts/headless/headless-asset-plan-change.ts',
    'modules/contracts/headless/headless-system-management.ts',
    'modules/application/use-cases/asset/headless-asset-plan-change.use-case.ts',
    'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository.ts',
    'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts',
    'modules/adapters/persistence/system-builder/createStructuredHeadlessAssetPlanChangeStore.ts',
    'modules/hosts/shared/composition/headlessAssetPlanChanges.ts',
    'modules/hosts/shared/composition/headlessPlanReview.ts',
)
ASSET_PLAN_EXECUTION_TESTS = (
    'modules/contracts/headless/tests/headless-asset-plan-approval.unit.test.ts',
    'modules/adapters/persistence/system-builder/tests/structured-headless-asset-plan-change.unit.test.ts',
    'modules/hosts/shared/composition/tests/headless-asset-plan-change-owners.unit.test.ts',
    'modules/contracts/headless/tests/headless-system-management.unit.test.ts',
    'modules/adapters/persistence/system-builder/tests/structured-headless-operation-store.unit.test.ts',
    'modules/application/use-cases/asset-composition/tests/asset-composition-plan.use-cases.unit.test.ts',
    'modules/application/use-cases/asset-composition/tests/asset-composition-projection-selection.use-cases.unit.test.ts',
    'modules/application/use-cases/asset-composition/tests/asset-composition-relationship.use-cases.unit.test.ts',
)
ASSET_PLAN_EXECUTION_SCOPE = (
    'modules/contracts/headless/index.ts',
    'modules/contracts/headless/headless-asset-plan-change.ts',
    'modules/contracts/headless/headless-system-management.ts',
    'modules/contracts/headless/headless-plan-step-wire.ts',
    'modules/contracts/headless/headless-plan-review-wire.ts',
    'modules/contracts/headless/desktop-headless-plan-approval.ts',
    'modules/contracts/headless/managed-browser-plan-approval.ts',
    'modules/contracts/headless/tests/headless-asset-plan-change.unit.test.ts',
    'modules/contracts/headless/tests/headless-asset-plan-approval.unit.test.ts',
    'modules/contracts/headless/tests/headless-system-management.unit.test.ts',
    'modules/application/use-cases/asset/headless-asset-plan-change.use-case.ts',
    'modules/application/use-cases/asset/tests/headless-asset-plan-change.unit.test.ts',
    'modules/application/use-cases/asset/README.md',
    'modules/application/ports/system-builder/headless-build-plan-review.port.ts',
    'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository.ts',
    'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts',
    'modules/adapters/persistence/system-builder/createStructuredHeadlessAssetPlanChangeStore.ts',
    'modules/adapters/persistence/system-builder/tests/structured-headless-asset-plan-change.unit.test.ts',
    'modules/adapters/persistence/system-builder/tests/structured-headless-operation-store.unit.test.ts',
    'modules/adapters/persistence/system-builder/README.md',
    'modules/hosts/shared/composition/headlessAssetPlanChanges.ts',
    'modules/hosts/shared/composition/tests/headless-asset-plan-change-owners.unit.test.ts',
    'modules/hosts/shared/composition/headlessPlanReview.ts',
    'modules/hosts/shared/composition/headlessTrainingPlanInputs.ts',
    'modules/hosts/shared/composition/headlessModelTrainingReview.ts',
    'modules/hosts/shared/composition/headlessModelTrainingExecution.ts',
    'modules/hosts/shared/composition/headlessModelReferenceSave.ts',
    'modules/hosts/shared/composition/headlessModelDownloadReview.ts',
    'modules/hosts/shared/composition/headlessModelDownloadExecution.ts',
    'modules/hosts/shared/composition/headlessContextResults.ts',
    'modules/hosts/shared/composition/headlessContextQueryExecution.ts',
    'modules/hosts/shared/composition/headlessContextExecution.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts',
    'modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts',
    'modules/adapters/transport/headless-loopback/startDesktopHeadlessLoopback.ts',
    'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
    'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
    'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
    'docs/security/headless-system-builder-threat-model.md',
    'docs/diagnostics/ai-development-control-plane.md',
    'docs/architecture/asset-composition-planning.md',
    'dev-tools/helpers/control_plane/catalog.py',
    'dev-tools/helpers/tests/test_control_plane_headless_asset_plan_execution.py',
    'docs/operations/roadmap-supporting-work.json',
    'docs/operations/roadmap-supporting-work/links-0012.json',
    'docs/operations/roadmap-user-support-descriptions.json',
)
ASSET_PLAN_EXECUTION_ROUTING = "dev-tools/helpers/tests/test_control_plane_headless_asset_plan_execution.py"
ASSET_PLAN_EXECUTION_REQUIRED = tuple(dict.fromkeys(ASSET_PLAN_EXECUTION_SCOPE + ASSET_PLAN_CHANGE_REQUIRED + ASSET_PREVIEW_PUBLIC_REQUIRED + ASSET_PLAN_EXECUTION_TESTS))

# Public original metadata/preparation only; no approval or saved-step activation.
ASSET_PLAN_INPUTS_PUBLIC_CODE = (
    'modules/contracts/headless/headless-asset-plan-inputs.ts',
    'modules/contracts/headless/index.ts',
    'modules/contracts/headless/headless-read-request.ts',
    'modules/contracts/headless/headless-read-result.ts',
    'modules/application/use-cases/asset/headless-asset-plan-inputs.use-case.ts',
    'modules/hosts/shared/composition/headlessAssetPlanInputs.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts',
    'modules/hosts/server/composition/composeManagedAgentReads.ts',
    'modules/hosts/desktop/composition/composeDesktopHost.ts',
    'modules/hosts/server/composition/composeServerHost.ts',
    'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
    'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
)
ASSET_PLAN_INPUTS_PUBLIC_TESTS = (
    'modules/contracts/headless/tests/headless-asset-plan-inputs.unit.test.ts',
    'modules/application/use-cases/asset/tests/headless-asset-plan-inputs.unit.test.ts',
    'modules/hosts/shared/composition/tests/headless-asset-plan-inputs.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-asset-plan-inputs.unit.test.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-reads.unit.test.ts',
    'modules/hosts/server/composition/tests/managed-headless-agent-reads.unit.test.ts',
    'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts',
)
ASSET_PLAN_INPUTS_PUBLIC_SCOPE = (
    'modules/contracts/headless/headless-asset-plan-inputs.ts',
    'modules/contracts/headless/index.ts',
    'modules/contracts/headless/headless-read-request.ts',
    'modules/contracts/headless/headless-read-result.ts',
    'modules/contracts/headless/tests/headless-asset-plan-inputs.unit.test.ts',
    'modules/contracts/headless/tests/headless-read-request.unit.test.ts',
    'modules/contracts/headless/tests/headless-asset-public-read.unit.test.ts',
    'modules/application/use-cases/asset/headless-asset-plan-inputs.use-case.ts',
    'modules/application/use-cases/asset/tests/headless-asset-plan-inputs.unit.test.ts',
    'modules/application/use-cases/asset/README.md',
    'modules/hosts/shared/composition/headlessAssetPlanInputs.ts',
    'modules/hosts/shared/composition/tests/headless-asset-plan-inputs.unit.test.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts',
    'modules/hosts/server/composition/composeManagedAgentReads.ts',
    'modules/hosts/desktop/composition/composeDesktopHost.ts',
    'modules/hosts/server/composition/composeServerHost.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-reads.unit.test.ts',
    'modules/hosts/server/composition/tests/managed-headless-agent-reads.unit.test.ts',
    'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
    'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
    'modules/adapters/transport/headless-mcp/generateHeadlessMcpToolReference.mts',
    'modules/adapters/transport/headless-mcp/tests/headless-asset-plan-inputs.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-asset-public-reads.unit.test.ts',
    'modules/hosts/README.md',
    'modules/adapters/transport/headless-mcp/README.md',
    'skills/control-ai-system-builder/SKILL.md',
    'skills/control-ai-system-builder/references/assets.md',
    'skills/control-ai-system-builder/references/mcp-tools.json',
    'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts',
    'docs/context/prompt-routing.md',
    'docs/diagnostics/headless-client-skill.md',
    'docs/diagnostics/ai-development-control-plane.md',
    'docs/security/headless-system-builder-threat-model.md',
    'docs/architecture/asset-composition-planning.md',
    'docs/architecture/effective-asset-projections.md',
    'dev-tools/helpers/control_plane/catalog.py',
    'dev-tools/helpers/tests/test_control_plane_headless_asset_plan_inputs.py',
    'docs/operations/roadmap-supporting-work.json',
    'docs/operations/roadmap-supporting-work/links-0012.json',
    'docs/operations/roadmap-user-support-descriptions.json',
)
ASSET_PLAN_INPUTS_PUBLIC_ROUTING = "dev-tools/helpers/tests/test_control_plane_headless_asset_plan_inputs.py"
ASSET_PLAN_INPUTS_PUBLIC_REQUIRED = tuple(dict.fromkeys(ASSET_PLAN_INPUTS_PUBLIC_SCOPE + ASSET_PLAN_EXECUTION_REQUIRED + ASSET_PREVIEW_PUBLIC_REQUIRED + ASSET_PLAN_INPUTS_PUBLIC_TESTS + CONTRACT_FAMILY_COMPATIBILITY_REQUIRED))


# Approved asset metadata writes through the original consent and transaction owners.
ASSET_PLAN_PUBLIC_CODE = ('modules/contracts/headless/desktop-headless-plan-approval.ts',
 'modules/contracts/headless/managed-browser-plan-approval.ts',
 'modules/contracts/headless/headless-plan-review-wire.ts',
 'modules/contracts/headless/headless-plan-step-wire.ts',
 'modules/contracts/headless/headless-system-management.ts',
 'modules/hosts/shared/composition/headlessPlanReview.ts',
 'modules/hosts/shared/composition/headlessAssetPlanChanges.ts',
 'modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts',
 'modules/hosts/desktop/composition/composeDesktopHeadlessPlanApprovals.ts',
 'modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts',
 'modules/hosts/server/composition/composeManagedHeadlessPlanApprovals.ts',
 'modules/hosts/desktop/composition/composeDesktopHost.ts',
 'modules/hosts/server/composition/composeServerHost.ts',
 'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository.ts',
 'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts',
 'modules/adapters/transport/headless-loopback/startDesktopHeadlessLoopback.ts',
 'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
 'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
 'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
 'modules/ui/shared/headless/HeadlessPlanApprovalDialog.tsx',
 'modules/adapters/transport/api-express/headless/registerManagedBrowserConsentRoute.ts',
 'apps/desktop/src/preload/exposedApi.ts',
 'apps/desktop/src/main/desktopHeadlessPlanApprovalIpc.ts',
 'apps/thin-client/src/features/workspace/api/managedBrowserConsentClient.ts',
 'apps/server/src/createServer.ts')
ASSET_PLAN_PUBLIC_TESTS = ('modules/contracts/headless/tests/headless-asset-plan-public-wire.unit.test.ts',
 'modules/hosts/shared/composition/tests/headless-asset-plan-public-owners.unit.test.ts',
 'modules/adapters/transport/headless-mcp/tests/headless-asset-plan-public.unit.test.ts',
 'modules/ui/shared/headless/tests/HeadlessAssetPlanApproval.interaction.ui.test.tsx',
 'modules/ui/shared/headless/tests/HeadlessPlanApprovalDialog.interaction.ui.test.tsx',
 'modules/ui/shared/headless/tests/HeadlessModelTrainingApproval.interaction.ui.test.tsx',
 'apps/desktop/src/main/tests/desktop-headless-plan-approval-ipc.unit.test.ts',
 'apps/thin-client/src/features/workspace/tests/managed-browser-consent-client.unit.test.ts')
ASSET_PLAN_PUBLIC_CONSUMERS = ('modules/hosts/shared/composition/tests/headless-context-execution.unit.test.ts',
 'modules/hosts/shared/composition/tests/headless-context-result-execution.unit.test.ts',
 'modules/hosts/shared/composition/tests/headless-context-query-execution.unit.test.ts',
 'modules/hosts/shared/composition/tests/headless-model-download-host-review.unit.test.ts',
 'modules/hosts/shared/composition/tests/headless-model-training-host-review.unit.test.ts',
 'modules/hosts/desktop/composition/tests/desktop-headless-connection.unit.test.ts',
 'modules/hosts/server/composition/tests/managed-headless-authoring.unit.test.ts',
 'modules/adapters/persistence/ingestion/tests/headless-approved-dataset-hosts.integration.test.ts',
 'modules/adapters/persistence/ingestion/tests/headless-reviewed-dataset-hosts.integration.test.ts',
 'modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts',
 'modules/adapters/transport/api-express/headless/tests/managed-browser-consent-route.integration.test.ts')
ASSET_PLAN_PUBLIC_SCOPE = ('modules/contracts/headless/desktop-headless-plan-approval.ts',
 'modules/contracts/headless/managed-browser-plan-approval.ts',
 'modules/contracts/headless/headless-plan-review-wire.ts',
 'modules/contracts/headless/headless-plan-step-wire.ts',
 'modules/contracts/headless/headless-system-management.ts',
 'modules/contracts/headless/tests/headless-asset-plan-approval.unit.test.ts',
 'modules/contracts/headless/tests/headless-asset-plan-public-wire.unit.test.ts',
 'modules/contracts/headless/tests/headless-system-management.unit.test.ts',
 'modules/hosts/shared/composition/headlessPlanReview.ts',
 'modules/hosts/shared/composition/headlessAssetPlanChanges.ts',
 'modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts',
 'modules/hosts/desktop/composition/composeDesktopHeadlessPlanApprovals.ts',
 'modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts',
 'modules/hosts/server/composition/composeManagedHeadlessPlanApprovals.ts',
 'modules/hosts/desktop/composition/composeDesktopHost.ts',
 'modules/hosts/server/composition/composeServerHost.ts',
 'modules/hosts/shared/composition/tests/headless-asset-plan-public-owners.unit.test.ts',
 'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository.ts',
 'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts',
 'modules/adapters/transport/headless-loopback/startDesktopHeadlessLoopback.ts',
 'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
 'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
 'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
 'modules/adapters/transport/headless-mcp/tests/headless-asset-plan-public.unit.test.ts',
 'modules/ui/shared/headless/HeadlessPlanApprovalDialog.tsx',
 'modules/ui/shared/headless/tests/HeadlessAssetPlanApproval.interaction.ui.test.tsx',
 'modules/hosts/README.md',
 'modules/adapters/persistence/system-builder/README.md',
 'modules/adapters/transport/headless-mcp/README.md',
 'skills/control-ai-system-builder/SKILL.md',
 'skills/control-ai-system-builder/references/assets.md',
 'skills/control-ai-system-builder/references/mcp-tools.json',
 'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts',
 'docs/context/prompt-routing.md',
 'docs/diagnostics/headless-client-skill.md',
 'docs/diagnostics/ai-development-control-plane.md',
 'docs/security/headless-system-builder-threat-model.md',
 'docs/architecture/asset-composition-planning.md',
 'dev-tools/helpers/control_plane/catalog.py',
 'dev-tools/helpers/tests/test_control_plane_headless_asset_plan_public.py',
 'docs/operations/roadmap-supporting-work.json',
 'docs/operations/roadmap-supporting-work/links-0012.json',
 'docs/operations/roadmap-user-support-descriptions.json',
 'modules/adapters/transport/api-express/headless/registerManagedBrowserConsentRoute.ts',
 'apps/desktop/src/preload/exposedApi.ts',
 'apps/desktop/src/main/desktopHeadlessPlanApprovalIpc.ts',
 'apps/thin-client/src/features/workspace/api/managedBrowserConsentClient.ts',
 'apps/server/src/createServer.ts',
 'apps/desktop/src/main/tests/desktop-headless-plan-approval-ipc.unit.test.ts',
 'apps/thin-client/src/features/workspace/tests/managed-browser-consent-client.unit.test.ts')
ASSET_PLAN_PUBLIC_ROUTING = "dev-tools/helpers/tests/test_control_plane_headless_asset_plan_public.py"
ASSET_PLAN_PUBLIC_REQUIRED = tuple(dict.fromkeys(ASSET_PLAN_PUBLIC_SCOPE + ASSET_PLAN_PUBLIC_TESTS + ASSET_PLAN_PUBLIC_CONSUMERS + ASSET_PLAN_INPUTS_PUBLIC_REQUIRED + CONTRACT_FAMILY_COMPATIBILITY_REQUIRED + ("dev-tools/helpers/run_vitest_checks.mjs",)))
# Automatic related checks do not prove ownership of a whole shared Root,
# transport or barrel. Only the exact complete-scope guard below can replace
# generic coverage for those files. Explicit commands still run whole files.
ASSET_PLAN_PUBLIC_COVERAGE = ASSET_PLAN_PUBLIC_TESTS[:4] + (ASSET_PLAN_PUBLIC_ROUTING,)

# Original Studio authorship only: no public Headless or runtime activation.
STUDIO_AUTHORSHIP_SCOPE = ('modules/contracts/asset-studio/asset-studio-asset-drafts.ts',
 'modules/contracts/asset-studio/asset-studio-asset-draft-normalization.ts',
 'modules/contracts/asset-studio/tests/asset-studio-asset-drafts.unit.test.ts',
 'modules/application/use-cases/asset-studio/asset-studio-asset-draft-workflow.use-case.ts',
 'modules/application/use-cases/asset-studio/tests/asset-studio-asset-draft-workflow.unit.test.ts',
 'modules/application/use-cases/asset-studio/README.md',
 'docs/architecture/asset-authoring-customization-and-overrides.md',
 'docs/context/packs/asset-authoring.pack.md',
 'docs/security/headless-system-builder-threat-model.md',
 'docs/diagnostics/ai-development-control-plane.md',
 'dev-tools/helpers/control_plane/catalog.py',
 'dev-tools/helpers/tests/test_control_plane_asset_studio_authorship.py')
STUDIO_AUTHORSHIP_CODE = ('modules/contracts/asset-studio/asset-studio-asset-drafts.ts',
 'modules/contracts/asset-studio/asset-studio-asset-draft-normalization.ts',
 'modules/application/use-cases/asset-studio/asset-studio-asset-draft-workflow.use-case.ts')
STUDIO_AUTHORSHIP_TESTS = ('modules/contracts/asset-studio/tests/asset-studio-asset-drafts.unit.test.ts',
 'modules/application/use-cases/asset-studio/tests/asset-studio-asset-draft-workflow.unit.test.ts',
 'modules/adapters/persistence/asset-publication/tests/asset-definition-publication.unit.test.ts',
 'modules/hosts/shared/composition/tests/assets-workspace-authorization.unit.test.ts')
STUDIO_AUTHORSHIP_ROUTING = 'dev-tools/helpers/tests/test_control_plane_asset_studio_authorship.py'
STUDIO_AUTHORSHIP_REQUIRED = ('modules/contracts/asset-studio/asset-studio-asset-drafts.ts',
 'modules/contracts/asset-studio/asset-studio-asset-draft-normalization.ts',
 'modules/contracts/asset-studio/tests/asset-studio-asset-drafts.unit.test.ts',
 'modules/application/use-cases/asset-studio/asset-studio-asset-draft-workflow.use-case.ts',
 'modules/application/use-cases/asset-studio/tests/asset-studio-asset-draft-workflow.unit.test.ts',
 'modules/application/use-cases/asset-studio/README.md',
 'docs/architecture/asset-authoring-customization-and-overrides.md',
 'docs/context/packs/asset-authoring.pack.md',
 'docs/security/headless-system-builder-threat-model.md',
 'docs/diagnostics/ai-development-control-plane.md',
 'dev-tools/helpers/control_plane/catalog.py',
 'dev-tools/helpers/tests/test_control_plane_asset_studio_authorship.py',
 'modules/adapters/persistence/asset-publication/tests/asset-definition-publication.unit.test.ts',
 'modules/hosts/shared/composition/tests/assets-workspace-authorization.unit.test.ts',
 'modules/testing/node-test.ts')

# Original derived/Studio origin only; private component, no runtime activation.
DERIVED_AUTHORSHIP_SCOPE = ('modules/application/services/asset/asset-authoring-origin.service.ts',
 'modules/application/services/asset/index.ts',
 'modules/application/services/asset/tests/asset-authoring-origin.service.unit.test.ts',
 'modules/application/use-cases/asset-studio/asset-studio-asset-draft-workflow.use-case.ts',
 'modules/contracts/asset-authoring/asset-derived-customization.ts',
 'modules/contracts/asset-authoring/asset-derived-customization-normalization.ts',
 'modules/contracts/asset-authoring/tests/asset-derived-customization-contracts.unit.test.ts',
 'modules/application/use-cases/asset-authoring/asset-derived-customization-workflow.use-case.ts',
 'modules/application/use-cases/asset-authoring/tests/asset-derived-customization-workflow.unit.test.ts',
 'modules/application/use-cases/asset-authoring/README.md',
 'modules/application/use-cases/asset-studio/README.md',
 'docs/architecture/asset-authoring-customization-and-overrides.md',
 'docs/context/packs/asset-authoring.pack.md',
 'docs/security/headless-system-builder-threat-model.md',
 'docs/diagnostics/ai-development-control-plane.md',
 'dev-tools/helpers/control_plane/catalog.py',
 'dev-tools/helpers/tests/test_control_plane_derived_asset_authorship.py')
DERIVED_AUTHORSHIP_CODE = ('modules/application/services/asset/asset-authoring-origin.service.ts',
 'modules/application/services/asset/index.ts',
 'modules/application/use-cases/asset-studio/asset-studio-asset-draft-workflow.use-case.ts',
 'modules/contracts/asset-authoring/asset-derived-customization.ts',
 'modules/contracts/asset-authoring/asset-derived-customization-normalization.ts',
 'modules/application/use-cases/asset-authoring/asset-derived-customization-workflow.use-case.ts')
DERIVED_AUTHORSHIP_TESTS = ('modules/application/services/asset/tests/asset-authoring-origin.service.unit.test.ts',
 'modules/contracts/asset-studio/tests/asset-studio-asset-drafts.unit.test.ts',
 'modules/application/use-cases/asset-studio/tests/asset-studio-asset-draft-workflow.unit.test.ts',
 'modules/contracts/asset-authoring/tests/asset-derived-customization-contracts.unit.test.ts',
 'modules/application/use-cases/asset-authoring/tests/asset-derived-customization-workflow.unit.test.ts',
 'modules/application/use-cases/asset-authoring/tests/derived-workspace-authorization-and-capture.unit.test.ts',
 'modules/adapters/persistence/asset-publication/tests/asset-definition-publication.unit.test.ts',
 'modules/hosts/shared/composition/tests/assets-workspace-authorization.unit.test.ts')
DERIVED_AUTHORSHIP_ROUTING = 'dev-tools/helpers/tests/test_control_plane_derived_asset_authorship.py'
DERIVED_AUTHORSHIP_REQUIRED = ('modules/application/services/asset/asset-authoring-origin.service.ts',
 'modules/application/services/asset/index.ts',
 'modules/application/services/asset/tests/asset-authoring-origin.service.unit.test.ts',
 'modules/application/use-cases/asset-studio/asset-studio-asset-draft-workflow.use-case.ts',
 'modules/contracts/asset-authoring/asset-derived-customization.ts',
 'modules/contracts/asset-authoring/asset-derived-customization-normalization.ts',
 'modules/contracts/asset-authoring/tests/asset-derived-customization-contracts.unit.test.ts',
 'modules/application/use-cases/asset-authoring/asset-derived-customization-workflow.use-case.ts',
 'modules/application/use-cases/asset-authoring/tests/asset-derived-customization-workflow.unit.test.ts',
 'modules/application/use-cases/asset-authoring/README.md',
 'modules/application/use-cases/asset-studio/README.md',
 'docs/architecture/asset-authoring-customization-and-overrides.md',
 'docs/context/packs/asset-authoring.pack.md',
 'docs/security/headless-system-builder-threat-model.md',
 'docs/diagnostics/ai-development-control-plane.md',
 'dev-tools/helpers/control_plane/catalog.py',
 'dev-tools/helpers/tests/test_control_plane_derived_asset_authorship.py',
 'modules/contracts/asset-studio/tests/asset-studio-asset-drafts.unit.test.ts',
 'modules/application/use-cases/asset-studio/tests/asset-studio-asset-draft-workflow.unit.test.ts',
 'modules/application/use-cases/asset-authoring/tests/derived-workspace-authorization-and-capture.unit.test.ts',
 'modules/adapters/persistence/asset-publication/tests/asset-definition-publication.unit.test.ts',
 'modules/hosts/shared/composition/tests/assets-workspace-authorization.unit.test.ts',
 'modules/testing/node-test.ts')
DERIVED_AUTHORSHIP_COVERAGE = (DERIVED_AUTHORSHIP_CODE[0], DERIVED_AUTHORSHIP_TESTS[0], DERIVED_AUTHORSHIP_ROUTING)

# Private declarative custom-draft preparation; public effects remain separate.
ASSET_DRAFT_CHANGE_CODE = (
    "modules/contracts/headless/headless-asset-draft-change.ts",
    "modules/application/use-cases/asset/headless-asset-draft-change.use-case.ts",
    "modules/adapters/persistence/system-builder/createStructuredHeadlessAssetDraftChangeStore.ts",
    "modules/hosts/shared/composition/headlessAssetDraftChanges.ts",
)
ASSET_DRAFT_CHANGE_TESTS = (
    "modules/contracts/headless/tests/headless-asset-draft-change.unit.test.ts",
    "modules/application/use-cases/asset/tests/headless-asset-draft-change.unit.test.ts",
    *DERIVED_AUTHORSHIP_TESTS[1:],
    "modules/contracts/tests/contracts-public-surface-discipline.unit.test.ts",
    "modules/adapters/persistence/system-builder/tests/structured-headless-asset-draft-change.unit.test.ts",
    "modules/hosts/shared/composition/tests/headless-asset-draft-change-owners.unit.test.ts",
    "modules/adapters/persistence/system-builder/tests/structured-headless-asset-plan-change.unit.test.ts",
    "modules/contracts/headless/tests/headless-asset-plan-approval.unit.test.ts",

)
ASSET_DRAFT_CHANGE_TESTS = tuple(dict.fromkeys(ASSET_DRAFT_CHANGE_TESTS))
ASSET_DRAFT_CHANGE_NEW_TESTS = ASSET_DRAFT_CHANGE_TESTS[:2] + (
    "modules/adapters/persistence/system-builder/tests/structured-headless-asset-draft-change.unit.test.ts",
    "modules/hosts/shared/composition/tests/headless-asset-draft-change-owners.unit.test.ts",
)
ASSET_DRAFT_CHANGE_FIXTURE = "modules/application/use-cases/asset/tests/headless-asset-draft-fixture.ts"
ASSET_DRAFT_CHANGE_ROUTING = "dev-tools/helpers/tests/test_control_plane_headless_asset_draft_change.py"
ASSET_DRAFT_CHANGE_SCOPE = ASSET_DRAFT_CHANGE_CODE[:2] + ASSET_DRAFT_CHANGE_TESTS[:2] + (
    "modules/contracts/headless/index.ts", "modules/application/use-cases/asset/README.md",
    "docs/architecture/asset-authoring-customization-and-overrides.md", "docs/context/packs/asset-authoring.pack.md",
    "docs/security/headless-system-builder-threat-model.md", "docs/diagnostics/ai-development-control-plane.md",
    "dev-tools/helpers/control_plane/catalog.py", ASSET_DRAFT_CHANGE_ROUTING,
)
ASSET_DRAFT_SAVE_SCOPE = (
    'modules/contracts/headless/headless-asset-draft-change.ts',
    'modules/application/use-cases/asset/tests/headless-asset-draft-change.unit.test.ts',
    'modules/application/use-cases/asset/tests/headless-asset-draft-fixture.ts',
    'modules/adapters/persistence/system-builder/createStructuredHeadlessAssetDraftChangeStore.ts',
    'modules/adapters/persistence/system-builder/tests/structured-headless-asset-draft-change.unit.test.ts',
    'modules/hosts/shared/composition/headlessAssetDraftChanges.ts',
    'modules/hosts/shared/composition/tests/headless-asset-draft-change-owners.unit.test.ts',
    'modules/application/use-cases/asset/README.md',
    'modules/adapters/persistence/system-builder/README.md',
    'modules/hosts/shared/README.md',
    'docs/architecture/asset-authoring-customization-and-overrides.md',
    'docs/context/packs/asset-authoring.pack.md',
    'docs/security/headless-system-builder-threat-model.md',
    'docs/diagnostics/ai-development-control-plane.md',
    'dev-tools/helpers/control_plane/catalog.py',
    'dev-tools/helpers/tests/test_control_plane_headless_asset_draft_change.py',
)
ASSET_DRAFT_CHANGE_REQUIRED = tuple(dict.fromkeys(ASSET_DRAFT_CHANGE_SCOPE + ASSET_DRAFT_SAVE_SCOPE + ASSET_DRAFT_CHANGE_TESTS + (
    "modules/application/use-cases/asset/headless-asset-planning-data.ts",
    "modules/application/use-cases/asset-studio/asset-studio-asset-draft-workflow.use-case.ts",
    "modules/application/use-cases/asset-authoring/asset-derived-customization-workflow.use-case.ts",
    "modules/application/services/asset/asset-derived-customization-target-catalog.service.ts",
    "modules/testing/node-test.ts", "dev-tools/helpers/tests/test_control_plane_focused.py",
)))
ASSET_DRAFT_CHANGE_COVERAGE = ASSET_DRAFT_CHANGE_CODE + ASSET_DRAFT_CHANGE_NEW_TESTS + (ASSET_DRAFT_CHANGE_FIXTURE, ASSET_DRAFT_CHANGE_ROUTING,)

ASSET_DRAFT_PUBLIC_SCOPE = (
    'modules/contracts/headless/desktop-headless-plan-approval.ts',
    'modules/contracts/headless/managed-browser-plan-approval.ts',
    'modules/contracts/headless/headless-plan-review-wire.ts',
    'modules/contracts/headless/headless-plan-step-wire.ts',
    'modules/contracts/headless/headless-system-management.ts',
    'modules/hosts/shared/composition/headlessPlanReview.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessPlanApprovals.ts',
    'modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts',
    'modules/hosts/server/composition/composeManagedHeadlessPlanApprovals.ts',
    'modules/hosts/desktop/composition/composeDesktopHost.ts',
    'modules/hosts/server/composition/composeServerHost.ts',
    'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository.ts',
    'modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts',
    'modules/adapters/transport/headless-loopback/startDesktopHeadlessLoopback.ts',
    'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
    'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
    'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
    'modules/ui/shared/headless/HeadlessPlanApprovalDialog.tsx',
    'modules/hosts/README.md',
    'modules/adapters/persistence/system-builder/README.md',
    'modules/adapters/transport/headless-mcp/README.md',
    'skills/control-ai-system-builder/SKILL.md',
    'skills/control-ai-system-builder/references/assets.md',
    'skills/control-ai-system-builder/references/mcp-tools.json',
    'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts',
    'docs/context/prompt-routing.md',
    'docs/diagnostics/headless-client-skill.md',
    'docs/diagnostics/ai-development-control-plane.md',
    'docs/security/headless-system-builder-threat-model.md',
    'dev-tools/helpers/control_plane/catalog.py',
    'docs/operations/roadmap-supporting-work.json',
    'docs/operations/roadmap-user-support-descriptions.json',
    'modules/adapters/transport/api-express/headless/registerManagedBrowserConsentRoute.ts',
    'apps/desktop/src/preload/exposedApi.ts',
    'apps/desktop/src/main/desktopHeadlessPlanApprovalIpc.ts',
    'apps/thin-client/src/features/workspace/api/managedBrowserConsentClient.ts',
    'apps/server/src/createServer.ts',
    'apps/desktop/src/main/tests/desktop-headless-plan-approval-ipc.unit.test.ts',
    'apps/thin-client/src/features/workspace/tests/managed-browser-consent-client.unit.test.ts',
    'modules/contracts/headless/headless-asset-draft-change.ts',
    'modules/contracts/headless/headless-asset-draft-inputs.ts',
    'modules/contracts/headless/index.ts',
    'modules/contracts/headless/headless-read-request.ts',
    'modules/contracts/headless/headless-read-result.ts',
    'modules/application/use-cases/asset/headless-asset-draft-inputs.use-case.ts',
    'modules/application/use-cases/asset/README.md',
    'modules/hosts/shared/composition/headlessAssetDraftInputs.ts',
    'modules/hosts/shared/composition/headlessAssetDraftChanges.ts',
    'modules/hosts/shared/README.md',
    'modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts',
    'modules/hosts/server/composition/composeManagedAgentReads.ts',
    'modules/contracts/headless/tests/headless-asset-draft-public-wire.unit.test.ts',
    'modules/application/use-cases/asset/tests/headless-asset-draft-inputs.unit.test.ts',
    'modules/hosts/shared/composition/tests/headless-asset-draft-public-owners.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-asset-draft-public.unit.test.ts',
    'modules/ui/shared/headless/tests/HeadlessAssetDraftApproval.interaction.ui.test.tsx',
    'modules/hosts/shared/composition/tests/headless-asset-draft-public-fixture.ts',
    'dev-tools/helpers/tests/test_control_plane_headless_asset_draft_public.py',
    'docs/architecture/asset-authoring-customization-and-overrides.md',
    'docs/context/packs/asset-authoring.pack.md',
    'docs/operations/roadmap-supporting-work/links-0013.json',
    'dev-tools/helpers/tests/test_control_plane_headless_asset_plan_public.py',
    'dev-tools/helpers/tests/test_control_plane_asset_studio_authorship.py',
)
ASSET_DRAFT_PUBLIC_SCOPE = tuple(dict.fromkeys(ASSET_DRAFT_PUBLIC_SCOPE + (
    'modules/hosts/shared/composition/headlessAssetDraftTransitions.ts',
    'modules/contracts/headless/tests/headless-asset-draft-transition-public-wire.unit.test.ts',
    'modules/hosts/shared/composition/tests/headless-asset-draft-transition-public-owners.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-asset-draft-transition-public.unit.test.ts',
    'modules/ui/shared/headless/tests/HeadlessAssetDraftTransitionApproval.interaction.ui.test.tsx',
    'modules/contracts/headless/tests/headless-read-request.unit.test.ts',
)))
ASSET_DRAFT_PUBLIC_TESTS = (
    'modules/contracts/headless/tests/headless-asset-draft-transition-public-wire.unit.test.ts',
    'modules/hosts/shared/composition/tests/headless-asset-draft-transition-public-owners.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-asset-draft-transition-public.unit.test.ts',
    'modules/ui/shared/headless/tests/HeadlessAssetDraftTransitionApproval.interaction.ui.test.tsx',
    'modules/contracts/headless/tests/headless-asset-draft-public-wire.unit.test.ts',
    'modules/application/use-cases/asset/tests/headless-asset-draft-inputs.unit.test.ts',
    'modules/hosts/shared/composition/tests/headless-asset-draft-public-owners.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-asset-draft-public.unit.test.ts',
    'modules/ui/shared/headless/tests/HeadlessAssetDraftApproval.interaction.ui.test.tsx',
)
ASSET_DRAFT_PUBLIC_ROUTING = 'dev-tools/helpers/tests/test_control_plane_headless_asset_draft_public.py'
ASSET_DRAFT_PUBLIC_COVERAGE = (
    'modules/contracts/headless/tests/headless-asset-draft-transition-public-wire.unit.test.ts',
    'modules/hosts/shared/composition/tests/headless-asset-draft-transition-public-owners.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-asset-draft-transition-public.unit.test.ts',
    'modules/ui/shared/headless/tests/HeadlessAssetDraftTransitionApproval.interaction.ui.test.tsx',
    'modules/hosts/shared/composition/headlessAssetDraftTransitions.ts',
    'modules/contracts/headless/headless-asset-draft-inputs.ts',
    'modules/application/use-cases/asset/headless-asset-draft-inputs.use-case.ts',
    'modules/hosts/shared/composition/headlessAssetDraftInputs.ts',
    'modules/contracts/headless/tests/headless-asset-draft-public-wire.unit.test.ts',
    'modules/application/use-cases/asset/tests/headless-asset-draft-inputs.unit.test.ts',
    'modules/hosts/shared/composition/tests/headless-asset-draft-public-owners.unit.test.ts',
    'modules/adapters/transport/headless-mcp/tests/headless-asset-draft-public.unit.test.ts',
    'modules/ui/shared/headless/tests/HeadlessAssetDraftApproval.interaction.ui.test.tsx',
    'dev-tools/helpers/tests/test_control_plane_headless_asset_draft_public.py',
)
ASSET_DRAFT_PUBLIC_CODE = tuple(path for path in ASSET_DRAFT_PUBLIC_SCOPE if path.endswith((".ts", ".tsx")) and "/tests/" not in path)
ASSET_DRAFT_PUBLIC_REQUIRED = tuple(dict.fromkeys(ASSET_DRAFT_PUBLIC_SCOPE + ASSET_DRAFT_CHANGE_REQUIRED + ASSET_PLAN_PUBLIC_REQUIRED))

ASSET_DRAFT_TRANSITION_SCOPE = (
    'modules/contracts/headless/headless-asset-draft-transition.ts',
    'modules/contracts/headless/tests/headless-asset-draft-transition.unit.test.ts',
    'modules/contracts/headless/index.ts',
    'modules/application/use-cases/asset/headless-asset-draft-transition.use-case.ts',
    'modules/application/use-cases/asset/tests/headless-asset-draft-transition.unit.test.ts',
    'modules/application/use-cases/asset/tests/headless-asset-draft-fixture.ts',
    'modules/application/use-cases/asset/README.md',
    'docs/architecture/asset-authoring-customization-and-overrides.md',
    'docs/context/packs/asset-authoring.pack.md',
    'docs/security/headless-system-builder-threat-model.md',
    'docs/diagnostics/ai-development-control-plane.md',
    'dev-tools/helpers/control_plane/catalog.py',
    'dev-tools/helpers/tests/test_control_plane_headless_asset_draft_transition.py',
    'docs/operations/roadmap-supporting-work.json',
    'docs/operations/roadmap-supporting-work/links-0013.json',
    'docs/operations/roadmap-user-support-descriptions.json',
)
ASSET_DRAFT_TRANSITION_EXECUTION_SCOPE = (
    'modules/contracts/headless/headless-asset-draft-transition.ts',
    'modules/contracts/headless/tests/headless-asset-draft-transition.unit.test.ts',
    'modules/adapters/persistence/system-builder/createStructuredHeadlessAssetDraftTransitionStore.ts',
    'modules/adapters/persistence/system-builder/tests/structured-headless-asset-draft-transition.unit.test.ts',
    'modules/hosts/shared/composition/headlessAssetDraftTransitions.ts',
    'modules/hosts/shared/composition/tests/headless-asset-draft-transition-owners.unit.test.ts',
    'modules/adapters/persistence/system-builder/README.md',
    'modules/hosts/shared/composition/README.md',
    'docs/architecture/asset-authoring-customization-and-overrides.md',
    'docs/context/packs/asset-authoring.pack.md',
    'docs/security/headless-system-builder-threat-model.md',
    'docs/diagnostics/ai-development-control-plane.md',
    'dev-tools/helpers/control_plane/catalog.py',
    'dev-tools/helpers/tests/test_control_plane_headless_asset_draft_transition.py',
)
ASSET_DRAFT_TRANSITION_CODE = (
    'modules/adapters/persistence/system-builder/createStructuredHeadlessAssetDraftTransitionStore.ts',
    'modules/hosts/shared/composition/headlessAssetDraftTransitions.ts',
    'modules/contracts/headless/headless-asset-draft-transition.ts',
    'modules/application/use-cases/asset/headless-asset-draft-transition.use-case.ts',
)
ASSET_DRAFT_TRANSITION_TESTS = (
    'modules/adapters/persistence/system-builder/tests/structured-headless-asset-draft-transition.unit.test.ts',
    'modules/hosts/shared/composition/tests/headless-asset-draft-transition-owners.unit.test.ts',
    'modules/contracts/headless/tests/headless-asset-draft-transition.unit.test.ts',
    'modules/application/use-cases/asset/tests/headless-asset-draft-transition.unit.test.ts',
)
ASSET_DRAFT_TRANSITION_COVERAGE = (
    'modules/adapters/persistence/system-builder/createStructuredHeadlessAssetDraftTransitionStore.ts',
    'modules/hosts/shared/composition/headlessAssetDraftTransitions.ts',
    'modules/adapters/persistence/system-builder/tests/structured-headless-asset-draft-transition.unit.test.ts',
    'modules/hosts/shared/composition/tests/headless-asset-draft-transition-owners.unit.test.ts',
    'modules/contracts/headless/headless-asset-draft-transition.ts',
    'modules/application/use-cases/asset/headless-asset-draft-transition.use-case.ts',
    'modules/contracts/headless/tests/headless-asset-draft-transition.unit.test.ts',
    'modules/application/use-cases/asset/tests/headless-asset-draft-transition.unit.test.ts',
    'dev-tools/helpers/tests/test_control_plane_headless_asset_draft_transition.py',
)
ASSET_DRAFT_TRANSITION_ROUTING = 'dev-tools/helpers/tests/test_control_plane_headless_asset_draft_transition.py'
ASSET_DRAFT_TRANSITION_REQUIRED = tuple(dict.fromkeys(ASSET_DRAFT_TRANSITION_SCOPE + ASSET_DRAFT_TRANSITION_EXECUTION_SCOPE + ASSET_DRAFT_CHANGE_REQUIRED + CONTRACT_FAMILY_COMPATIBILITY_REQUIRED))

ASSET_DRAFT_PUBLIC_REQUIRED = tuple(dict.fromkeys(ASSET_DRAFT_PUBLIC_REQUIRED + ASSET_DRAFT_TRANSITION_REQUIRED))

BACKGROUND_PROCESS_VISIBILITY_SCOPE = (
    'dev-tools/helpers/tests/test_control_plane_saved_customization_transport.py',
    'dev-tools/helpers/README.md',
    'dev-tools/helpers/control_plane/candidate.py',
    'dev-tools/helpers/control_plane/catalog.py',
    'dev-tools/helpers/control_plane/execution.py',
    'dev-tools/helpers/control_plane/site.py',
    'dev-tools/helpers/control_plane/usage_local.py',
    'dev-tools/helpers/native_apply_patch.py',
    'dev-tools/helpers/repo_snapshot.py',
    'dev-tools/helpers/run_control_plane_tests.py',
    'dev-tools/helpers/run_focused_checks.py',
    'dev-tools/helpers/run_repository_checks.py',
    'dev-tools/helpers/tests/test_background_process_visibility.py',
    'dev-tools/helpers/tests/test_control_plane_activity.py',
    'dev-tools/helpers/tests/test_control_plane_archives.py',
    'dev-tools/helpers/tests/test_control_plane_asset_qualification_boundary.py',
    'dev-tools/helpers/tests/test_control_plane_capture.py',
    'dev-tools/helpers/tests/test_control_plane_checkpoint_copy.py',
    'dev-tools/helpers/tests/test_control_plane_delivery.py',
    'dev-tools/helpers/tests/test_control_plane_deterministic_support.py',
    'dev-tools/helpers/tests/test_control_plane_evaluations.py',
    'dev-tools/helpers/tests/test_control_plane_focused.py',
    'dev-tools/helpers/tests/test_control_plane_headless_image_generation.py',
    'dev-tools/helpers/tests/test_control_plane_headless_text_generation.py',
    'dev-tools/helpers/tests/test_control_plane_headless_training_approval.py',
    'dev-tools/helpers/tests/test_control_plane_headless_training_execution.py',
    'dev-tools/helpers/tests/test_control_plane_headless_training_host_approval.py',
    'dev-tools/helpers/tests/test_control_plane_headless_training_owner.py',
    'dev-tools/helpers/tests/test_control_plane_headless_training_review.py',
    'dev-tools/helpers/tests/test_control_plane_headless_training_runtime.py',
    'dev-tools/helpers/tests/test_control_plane_headless_training_step.py',
    'dev-tools/helpers/tests/test_control_plane_headless_training_tasks.py',
    'dev-tools/helpers/tests/test_control_plane_local_usage.py',
    'dev-tools/helpers/tests/test_control_plane_managed_workflow_reads.py',
    'dev-tools/helpers/tests/test_control_plane_model_training_lifecycle.py',
    'dev-tools/helpers/tests/test_control_plane_model_training_worker.py',
    'dev-tools/helpers/tests/test_control_plane_original_training_files.py',
    'dev-tools/helpers/tests/test_control_plane_protected_training_workflow.py',
    'dev-tools/helpers/tests/test_control_plane_qa_bounds.py',
    'dev-tools/helpers/tests/test_control_plane_qualification_job.py',
    'dev-tools/helpers/tests/test_control_plane_roadmap_storage.py',
    'dev-tools/helpers/tests/test_control_plane_runner.py',
    'dev-tools/helpers/tests/test_control_plane_scoped_metrics.py',
    'dev-tools/helpers/tests/test_control_plane_story_tasks.py',
    'dev-tools/helpers/tests/test_control_plane_training_exit_barrier.py',
    'dev-tools/helpers/tests/test_control_plane_training_first_phase_evidence.py',
    'dev-tools/helpers/tests/test_control_plane_training_io_retirement.py',
    'dev-tools/helpers/tests/test_control_plane_training_local_files.py',
    'dev-tools/helpers/tests/test_control_plane_training_model_record.py',
    'dev-tools/helpers/tests/test_control_plane_training_operator.py',
    'dev-tools/helpers/tests/test_control_plane_training_output_channel.py',
    'dev-tools/helpers/tests/test_control_plane_training_output_delivery.py',
    'dev-tools/helpers/tests/test_control_plane_training_output_receiver.py',
    'dev-tools/helpers/tests/test_control_plane_training_output_retirement.py',
    'dev-tools/helpers/tests/test_control_plane_training_package_evidence.py',
    'dev-tools/helpers/tests/test_control_plane_training_package_inputs.py',
    'dev-tools/helpers/tests/test_control_plane_training_result_validation.py',
    'dev-tools/helpers/tests/test_control_plane_training_session_exit.py',
    'dev-tools/helpers/tests/test_control_plane_training_ui_evidence.py',
    'dev-tools/helpers/tests/test_control_plane_ui_coverage_census.py',
    'dev-tools/helpers/tests/test_control_plane_usage.py',
    'dev-tools/helpers/tests/test_control_plane_windows_training_result_store.py',
    'dev-tools/helpers/tests/ui-coverage-census.unit.test.mjs',
    'dev-tools/helpers/windows_subprocess.py',
    'dev-tools/review-site/README.md',
    'dev-tools/review-site/app.js',
    'dev-tools/scripts/testing/agent-support-guard.test.mjs',
    'dev-tools/scripts/testing/control-plane-guard.unit.test.mjs',
    'dev-tools/scripts/testing/run-dataset-preparation-e2e.mjs',
    'dev-tools/scripts/testing/run-model-training-e2e.mjs',
    'dev-tools/scripts/testing/run-python-ai-tests.mjs',
    'dev-tools/scripts/testing/run-test-suite.mjs',
    'dev-tools/scripts/testing/tests/background-process-visibility.unit.test.mjs',
    'dev-tools/scripts/testing/tests/contributor-helpers.unit.test.ts',
    'dev-tools/scripts/testing/tests/non-browser-test-runner-core.unit.test.ts',
    'docs/diagnostics/ai-development-control-plane.md',
    'docs/diagnostics/contributor-helper-loops.md',
    'docs/standards/security-by-design-standards.md',
)

PUBLISHED_FORM_CHECKS = {
    "background-process-visibility-unit": {
        "interpreter": "python", "automatic_sources": (), "automatic_coverage_sources": (),
        "sources": BACKGROUND_PROCESS_VISIBILITY_SCOPE,
        "command": ("-B", "-m", "unittest", "dev-tools/helpers/tests/test_background_process_visibility.py"),
    },
    "background-process-visibility-node": {
        "automatic_sources": (), "automatic_coverage_sources": (),
        "sources": BACKGROUND_PROCESS_VISIBILITY_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--",
            "dev-tools/scripts/testing/tests/background-process-visibility.unit.test.mjs",
            "dev-tools/scripts/testing/tests/contributor-helpers.unit.test.ts",
            "dev-tools/scripts/testing/tests/non-browser-test-runner-core.unit.test.ts"),
    },
    "background-process-visibility-compatibility": {
        "interpreter": "python", "automatic_sources": (), "automatic_coverage_sources": (),
        "sources": BACKGROUND_PROCESS_VISIBILITY_SCOPE,
        "command": ("-B", "-m", "unittest", "dev-tools/helpers/tests/test_control_plane_runner.py",
            "dev-tools/helpers/tests/test_control_plane_local_usage.py",
            "dev-tools/helpers/tests/test_control_plane_delivery.py",
            "dev-tools/helpers/tests/test_control_plane_saved_customization_transport.py"),
    },
    "controller-qa-boundaries-unit": {
        "interpreter": "python", "automatic_sources": (), "automatic_coverage_sources": (),
        "sources": (
            "dev-tools/helpers/control_plane/catalog.py", "dev-tools/helpers/run_control_plane_tests.py",
            "dev-tools/helpers/run_focused_checks.py", "dev-tools/scripts/testing/control-plane-guard.unit.test.mjs",
            "dev-tools/helpers/tests/test_control_plane_qa_bounds.py", "dev-tools/helpers/tests/test_control_plane_runner.py",
            "dev-tools/helpers/tests/test_control_plane_focused.py", "dev-tools/helpers/tests/test_control_plane_automatic_coverage.py",
            "dev-tools/helpers/tests/test_control_plane_controller_environment.py",
            "dev-tools/helpers/tests/test_control_plane_training_storage_budget.py",
            "dev-tools/helpers/tests/test_control_plane_security_status_profile.py",
            "dev-tools/helpers/tests/test_control_plane_roadmap_storage.py",
            "dev-tools/helpers/tests/test_control_plane_headless_training_runtime.py",
            "modules/adapters/runtime/python/worker/tests/test_approved_local_training_session.py",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
        ),
        "command": ("-m", "unittest", "discover", "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
            "-k", "test_control_plane_qa_bounds.", "-k", "test_control_plane_runner.",
            "-k", "test_control_plane_focused.", "-k", "test_control_plane_automatic_coverage.",
            "-k", "test_control_plane_controller_environment.", "-k", "test_control_plane_training_storage_budget.",
            "-k", "test_control_plane_security_status_profile.", "-k", "test_control_plane_roadmap_storage.",
            "-k", "test_control_plane_headless_training_runtime."), "timeout": 300,
    },
    "controller-repair-unit": {
        "interpreter": "python", "sources": CONTROLLER_REPAIR_SCOPE, "automatic_sources": (),
        "command": ("dev-tools/helpers/run_control_plane_tests.py", "--profile", "controller-repair"), "timeout": 1200,
    },
    "controller-environment-unit": {
        "sources": CONTROLLER_ENVIRONMENT_SCOPE,
        "command": ("--test", "--", CONTROLLER_ENVIRONMENT_SCOPE[2]),
        "timeout": 120,
    },
    "headless-asset-draft-transition-unit": {
        "sources": ASSET_DRAFT_TRANSITION_COVERAGE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", *ASSET_DRAFT_TRANSITION_TESTS), "timeout": 120,
    },
    "headless-asset-draft-transition-types": {
        "companion_to": "headless-asset-draft-transition-unit", "sources": ASSET_DRAFT_TRANSITION_COVERAGE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM",
            *ASSET_DRAFT_TRANSITION_CODE, *ASSET_DRAFT_TRANSITION_TESTS), "timeout": 180,
    },
    "headless-asset-draft-public-unit": {
        "sources": ASSET_DRAFT_PUBLIC_COVERAGE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", *ASSET_DRAFT_PUBLIC_TESTS), "timeout": 180,
    },
    "headless-asset-draft-public-types": {
        "companion_to": "headless-asset-draft-public-unit", "sources": ASSET_DRAFT_PUBLIC_COVERAGE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2021,DOM",
            *ASSET_DRAFT_PUBLIC_CODE, *ASSET_DRAFT_PUBLIC_TESTS), "timeout": 180,
    },
    "headless-asset-draft-public-mcp-types": {
        "companion_to": "headless-asset-draft-public-unit", "sources": ASSET_DRAFT_PUBLIC_COVERAGE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022",
            "--module", "NodeNext", "--moduleResolution", "NodeNext", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2022,DOM",
            "modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts",
            "modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts"), "timeout": 180,
    },
    "headless-asset-draft-public-server-build": {
        "companion_to": "headless-asset-draft-public-unit", "sources": ASSET_DRAFT_PUBLIC_COVERAGE,
        "command": ("node_modules/typescript/bin/tsc", "-p", "apps/server/tsconfig.json"), "timeout": 180,
    },
    "headless-asset-draft-change-unit": {
        "sources": ASSET_DRAFT_CHANGE_COVERAGE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", *ASSET_DRAFT_CHANGE_TESTS), "timeout": 120,
    },
    "headless-asset-draft-change-types": {
        "sources": ASSET_DRAFT_CHANGE_COVERAGE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2021,DOM",
            *ASSET_DRAFT_CHANGE_CODE, *ASSET_DRAFT_CHANGE_TESTS), "timeout": 180,
    },

    "derived-asset-authorship-unit": {
        "sources": DERIVED_AUTHORSHIP_COVERAGE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", *DERIVED_AUTHORSHIP_TESTS), "timeout": 120,
    },
    "derived-asset-authorship-types": {
        "sources": DERIVED_AUTHORSHIP_COVERAGE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2021,DOM",
            *DERIVED_AUTHORSHIP_CODE, *DERIVED_AUTHORSHIP_TESTS), "timeout": 180,
    },

    "asset-studio-authorship-unit": {
        "sources": (STUDIO_AUTHORSHIP_ROUTING,),
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", *STUDIO_AUTHORSHIP_TESTS), "timeout": 120,
    },
    "asset-studio-authorship-types": {
        "sources": (STUDIO_AUTHORSHIP_ROUTING,),
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2021,DOM",
            *STUDIO_AUTHORSHIP_CODE, *STUDIO_AUTHORSHIP_TESTS), "timeout": 180,
    },
    "headless-asset-plan-public-unit": {
        "sources": ASSET_PLAN_PUBLIC_COVERAGE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", *ASSET_PLAN_PUBLIC_TESTS[:-1]), "timeout": 180,
    },
    "headless-asset-plan-public-browser-client": {
        "companion_to": "headless-asset-plan-public-unit", "sources": ASSET_PLAN_PUBLIC_COVERAGE,
        "command": ("dev-tools/helpers/run_vitest_checks.mjs", "--", ASSET_PLAN_PUBLIC_TESTS[-1]), "timeout": 120,
    },
    "headless-asset-plan-public-consumers": {
        "companion_to": "headless-asset-plan-public-unit", "sources": ASSET_PLAN_PUBLIC_COVERAGE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", *ASSET_PLAN_PUBLIC_CONSUMERS), "timeout": 180,
    },
    "headless-asset-plan-public-types": {
        "companion_to": "headless-asset-plan-public-unit", "sources": ASSET_PLAN_PUBLIC_COVERAGE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2021,DOM",
            *(name for name in ASSET_PLAN_PUBLIC_CODE if name.endswith((".ts", ".tsx"))), *ASSET_PLAN_PUBLIC_TESTS[:4]), "timeout": 180,
    },
    "headless-asset-plan-public-thin-types": {
        "companion_to": "headless-asset-plan-public-unit", "sources": ASSET_PLAN_PUBLIC_COVERAGE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "-p", "apps/thin-client/tsconfig.json"), "timeout": 180,
    },
    "headless-asset-plan-public-thin-build": {
        "companion_to": "headless-asset-plan-public-unit", "sources": ASSET_PLAN_PUBLIC_COVERAGE,
        "command": ("node_modules/vite/bin/vite.js", "build", "apps/thin-client", "--config", "apps/thin-client/vite.config.ts"), "timeout": 180,
    },
    "headless-asset-plan-inputs-public-unit": {
        "sources": ASSET_PLAN_INPUTS_PUBLIC_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", *ASSET_PLAN_INPUTS_PUBLIC_TESTS), "timeout": 180,
    },
    "headless-asset-plan-inputs-public-types": {
        "companion_to": "headless-asset-plan-inputs-public-unit", "sources": ASSET_PLAN_INPUTS_PUBLIC_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2021,DOM",
            *(name for name in ASSET_PLAN_INPUTS_PUBLIC_CODE if name.endswith(".ts")), *ASSET_PLAN_INPUTS_PUBLIC_TESTS[:4]), "timeout": 180,
    },

    "original-source-fixture-unit": {
        "sources": SOURCE_BOUND_FIXTURE_SCOPE,
        "command": ("--no-preserve-symlinks", "--no-preserve-symlinks-main", "--import", "tsx",
            "--test", "--test-concurrency=1", "--", *SOURCE_BOUND_FIXTURE_TESTS,
            STANDARD_RUNNER_CORE_TEST, SOURCE_BOUND_FIXTURE_CONTEXT_TEST),
        "timeout": 180,
    },
    "contract-family-surface-unit": {
        "sources": CONTRACT_FAMILY_COMPATIBILITY_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", *CONTRACT_FAMILY_COMPATIBILITY_TESTS),
        "timeout": 120,
    },
    "headless-asset-plan-execution-unit": {
        "sources": ASSET_PLAN_EXECUTION_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", *ASSET_PLAN_EXECUTION_TESTS), "timeout": 180,
    },
    "headless-asset-plan-execution-types": {
        "companion_to": "headless-asset-plan-execution-unit", "sources": ASSET_PLAN_EXECUTION_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2021,DOM",
            *ASSET_PLAN_EXECUTION_CODE, *ASSET_PLAN_EXECUTION_TESTS[:3]), "timeout": 180,
    },

    "authored-fixture-collection": {
        "automatic_sources": AUTHORED_FIXTURE_COLLECTION_SCOPE[:3] + (AUTHORED_FIXTURE_COLLECTION_CONTROLLER,),
        "automatic_required_files": AUTHORED_FIXTURE_COLLECTION_REQUIRED,
        "sources": AUTHORED_FIXTURE_COLLECTION_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", *AUTHORED_FIXTURE_COLLECTION_TESTS),
        "timeout": 120,
    },
    "headless-asset-plan-change-unit": {
        "sources": ASSET_PLAN_CHANGE_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", *ASSET_PLAN_CHANGE_TESTS), "timeout": 180,
    },
    "headless-asset-plan-change-types": {
        "companion_to": "headless-asset-plan-change-unit", "sources": ASSET_PLAN_CHANGE_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM",
            *ASSET_PLAN_CHANGE_CODE, ASSET_COMPOSITION_PREVIEW_CODE[1], *ASSET_PLAN_CHANGE_TESTS), "timeout": 180,
    },
    "headless-asset-composition-public-unit": {
        "sources": ASSET_PREVIEW_PUBLIC_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", *ASSET_PREVIEW_PUBLIC_TESTS), "timeout": 180,
    },
    "headless-asset-composition-public-types": {
        "companion_to": "headless-asset-composition-public-unit", "sources": ASSET_PREVIEW_PUBLIC_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2021,DOM",
            *ASSET_PREVIEW_PUBLIC_CODE[:9], ASSET_PREVIEW_PUBLIC_FIXTURE, *ASSET_PREVIEW_PUBLIC_TESTS), "timeout": 180,
    },
    "headless-asset-composition-preview-unit": {
        "automatic_sources": ASSET_COMPOSITION_PREVIEW_CODE + ASSET_COMPOSITION_PREVIEW_TESTS[:2],
        "automatic_required_files": ASSET_COMPOSITION_PREVIEW_REQUIRED, "sources": ASSET_COMPOSITION_PREVIEW_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", *ASSET_COMPOSITION_PREVIEW_TESTS), "timeout": 180,
    },
    "headless-asset-composition-preview-types": {
        "companion_to": "headless-asset-composition-preview-unit", "sources": ASSET_COMPOSITION_PREVIEW_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM",
            *ASSET_COMPOSITION_PREVIEW_CODE, *ASSET_COMPOSITION_PREVIEW_TESTS[:2]), "timeout": 180,
    },
    "headless-asset-public-reads-unit": {
        "sources": ASSET_PUBLIC_READS_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", *ASSET_PUBLIC_READS_TESTS),
        "timeout": 180,
    },
    "headless-asset-public-reads-types": {
        "companion_to": "headless-asset-public-reads-unit", "sources": ASSET_PUBLIC_READS_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck",
            "--target", "ES2021", "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop",
            "--jsx", "react-jsx", "--lib", "ES2021,DOM", *ASSET_PUBLIC_READS_CODE[:7],
            *ASSET_PUBLIC_READS_TESTS[:3], ASSET_PUBLIC_READS_TESTS[5], *ASSET_PUBLIC_READS_CODE[10:], *ASSET_TRUST_READ_TESTS),
        "timeout": 180,
    },
    "headless-asset-public-mcp-types": {
        "companion_to": "headless-asset-public-reads-unit", "sources": ASSET_PUBLIC_READS_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck",
            "--target", "ES2022", "--module", "nodenext", "--moduleResolution", "nodenext", "--esModuleInterop",
            "--lib", "ES2022,DOM", *ASSET_PUBLIC_READS_CODE[7:10]),
        "timeout": 180,
    },
    "headless-asset-public-server-build": {
        "companion_to": "headless-asset-public-reads-unit", "sources": ASSET_PUBLIC_READS_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "-p", "apps/server/tsconfig.json"), "timeout": 180,
    },
    "headless-asset-metadata-unit": {
        "automatic_sources": ASSET_METADATA_CODE + ASSET_METADATA_TESTS[:2] + ASSET_TRUST_READ_TESTS[:2],
        "automatic_required_files": ASSET_METADATA_REQUIRED,
        "sources": ASSET_METADATA_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", *ASSET_METADATA_TESTS),
        "timeout": 180,
    },
    "headless-asset-metadata-types": {
        "companion_to": "headless-asset-metadata-unit",
        "sources": ASSET_METADATA_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck",
            "--target", "ES2021", "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop",
            "--lib", "ES2021,DOM", *ASSET_METADATA_CODE, *ASSET_METADATA_TESTS[:2], ASSET_METADATA_TESTS[4], *ASSET_TRUST_READ_TESTS[:2]),
        "timeout": 180,
    },
    "headless-public-text-host-fixture-unit": {
        "automatic_sources": (PUBLIC_TEXT_HOST_PROFILE, PUBLIC_TEXT_HOST_TEST, PUBLIC_TEXT_HOST_ENTRY,
            PUBLIC_TEXT_SAVED_LINEAGE_CODE, PUBLIC_TEXT_SAVED_LINEAGE_TEST, PUBLIC_TEXT_SAVED_LINEAGE_FIXTURE,
            *PUBLIC_TEXT_HOST_CONFIGS, *PUBLIC_TEXT_CORRECTION_CONFIGS, PUBLIC_TEXT_LINEAGE_CONFIG, PUBLIC_TEXT_HOST_SEEDER),
        "automatic_required_files": PUBLIC_TEXT_HOST_REQUIRED, "sources": PUBLIC_TEXT_HOST_REQUIRED,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--", PUBLIC_TEXT_HOST_TEST, PUBLIC_TEXT_SAVED_LINEAGE_TEST),
    },
    "headless-public-text-host-fixture-types": {
        "companion_to": "headless-public-text-host-fixture-unit", "sources": PUBLIC_TEXT_HOST_REQUIRED,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "ESNext", "--moduleResolution", "bundler", "--jsx", "react-jsx", "--lib", "ES2021,DOM",
            PUBLIC_TEXT_HOST_ENTRY, PUBLIC_TEXT_HOST_TEST, PUBLIC_TEXT_SAVED_LINEAGE_CODE, PUBLIC_TEXT_SAVED_LINEAGE_TEST,
            *PUBLIC_TEXT_HOST_CONFIGS, *PUBLIC_TEXT_CORRECTION_CONFIGS, PUBLIC_TEXT_LINEAGE_CONFIG),
    },
    **{"headless-public-text-" + mode: {
        "sources": PUBLIC_TEXT_HOST_REQUIRED,
        "command": ("node_modules/vitest/vitest.mjs", "run", "--config", config), "timeout": 360,
    } for mode, config in zip(("desktop", "managed"), PUBLIC_TEXT_HOST_CONFIGS)},
    **{"headless-public-text-" + mode + "-corrected": {
        "sources": PUBLIC_TEXT_HOST_REQUIRED,
        "command": ("node_modules/vitest/vitest.mjs", "run", "--config", config), "timeout": 360,
    } for mode, config in zip(("desktop", "managed"), PUBLIC_TEXT_CORRECTION_CONFIGS)},
    "headless-public-text-desktop-lineage": {
        "sources": PUBLIC_TEXT_HOST_REQUIRED,
        "command": ("node_modules/vitest/vitest.mjs", "run", "--config", PUBLIC_TEXT_LINEAGE_CONFIG), "timeout": 360,
    },
    "headless-public-text-bridge-unit": {
        "automatic_sources": (PUBLIC_TEXT_BRIDGE_CODE, PUBLIC_TEXT_BRIDGE_TEST),
        "automatic_required_files": PUBLIC_TEXT_BRIDGE_REQUIRED, "sources": PUBLIC_TEXT_BRIDGE_REQUIRED,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--", PUBLIC_TEXT_BRIDGE_TEST),
    },
    "headless-public-text-bridge-types": {
        "companion_to": "headless-public-text-bridge-unit", "sources": PUBLIC_TEXT_BRIDGE_REQUIRED,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM",
            PUBLIC_TEXT_BRIDGE_CODE, PUBLIC_TEXT_BRIDGE_TEST),
    },
    "headless-valid-public-download-inputs-unit": {
        "automatic_sources": (VALID_PUBLIC_DOWNLOAD_DRIVER, VALID_PUBLIC_DOWNLOAD_HELPER, VALID_PUBLIC_DOWNLOAD_ENTRY,
            *VALID_PUBLIC_DOWNLOAD_NODE_TESTS, "modules/hosts/shared/composition/tests/headless-model-download-root-fixture.ts"),
        "automatic_required_files": VALID_PUBLIC_DOWNLOAD_REQUIRED, "sources": VALID_PUBLIC_DOWNLOAD_REQUIRED,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--") + VALID_PUBLIC_DOWNLOAD_NODE_TESTS,
    },
    "headless-valid-public-download-inputs-types": {
        "companion_to": "headless-valid-public-download-inputs-unit", "sources": VALID_PUBLIC_DOWNLOAD_REQUIRED,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2021,DOM",
            VALID_PUBLIC_DOWNLOAD_DRIVER, VALID_PUBLIC_DOWNLOAD_HELPER, VALID_PUBLIC_DOWNLOAD_ENTRY, *VALID_PUBLIC_DOWNLOAD_NODE_TESTS),
    },
    "headless-valid-public-download-journeys": {
        "sources": VALID_PUBLIC_DOWNLOAD_REQUIRED,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", VALID_PUBLIC_DOWNLOAD_ENTRY), "timeout": 360,
    },
    "headless-valid-model-transfer-inputs-unit": {
        "automatic_sources": (VALID_MODEL_TRANSFER_INPUT_CODE, VALID_MODEL_TRANSFER_INPUT_TEST,
            VALID_MODEL_TRANSFER_FIXTURE, VALID_MODEL_TRANSFER_FIXTURE_TEST,
            "dev-tools/scripts/qualification/headless-model-download/README.md"),
        "automatic_required_files": VALID_MODEL_TRANSFER_INPUT_REQUIRED, "sources": VALID_MODEL_TRANSFER_INPUT_REQUIRED,
        "interpreter": "python", "command": ("-m", "unittest",
            "modules.adapters.runtime.python.worker.tests.test_model_source_valid_tiny_fixture",
            "modules.adapters.runtime.python.worker.tests.test_model_source_identity_fixture"),
    },
    "headless-managed-public-approval-unit": {
        "automatic_sources": (MANAGED_PUBLIC_APPROVAL_CODE, MANAGED_PUBLIC_APPROVAL_TEST),
        "automatic_required_files": MANAGED_PUBLIC_APPROVAL_REQUIRED, "sources": MANAGED_PUBLIC_APPROVAL_REQUIRED,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--") + MANAGED_PUBLIC_APPROVAL_NODE_TESTS,
    },
    "headless-managed-public-approval-types": {
        "companion_to": "headless-managed-public-approval-unit", "sources": MANAGED_PUBLIC_APPROVAL_REQUIRED,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM",
            MANAGED_PUBLIC_APPROVAL_CODE, MANAGED_PUBLIC_APPROVAL_TEST),
    },
    **{"headless-public-model-managed-" + str(number): {
        "sources": PUBLIC_MODEL_MANAGED_REQUIRED, "interpreter": "python",
        "command": (PUBLIC_MODEL_MANAGED_GUARD, str(number)), "timeout": 720,
    } for number in range(1, 4)},
    "headless-public-model-managed-unit": {
        "automatic_sources": (PUBLIC_MODEL_MANAGED_GUARD, PUBLIC_MODEL_MANAGED_TEST),
        "automatic_required_files": PUBLIC_MODEL_MANAGED_REQUIRED, "sources": PUBLIC_MODEL_MANAGED_REQUIRED,
        "interpreter": "python", "command": (PUBLIC_MODEL_MANAGED_TEST,),
    },
    "headless-managed-owned-training-unit": {
        "automatic_sources": (MANAGED_OWNED_TRAINING_CODE, MANAGED_OWNED_TRAINING_TEST),
        "automatic_required_files": PUBLIC_MODEL_MANAGED_REQUIRED, "sources": PUBLIC_MODEL_MANAGED_REQUIRED,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--", MANAGED_OWNED_TRAINING_TEST),
    },
    "headless-managed-owned-training-types": {
        "companion_to": "headless-managed-owned-training-unit", "sources": PUBLIC_MODEL_MANAGED_REQUIRED,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM",
            MANAGED_OWNED_TRAINING_CODE, MANAGED_OWNED_TRAINING_TEST),
    },
    "headless-managed-postgres-feature": {
        "sources": MANAGED_POSTGRES_FEATURE_REQUIRED,
        "command": ("--import", "tsx", "--", MANAGED_POSTGRES_FEATURE), "timeout": 300,
    },
    "headless-managed-postgres-feature-unit": {
        "automatic_sources": (MANAGED_POSTGRES_FEATURE, MANAGED_POSTGRES_FEATURE_TEST),
        "automatic_required_files": MANAGED_POSTGRES_FEATURE_REQUIRED,
        "sources": MANAGED_POSTGRES_FEATURE_REQUIRED,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--", MANAGED_POSTGRES_FEATURE_TEST),
    },
    "headless-managed-postgres-feature-types": {
        "companion_to": "headless-managed-postgres-feature-unit", "sources": MANAGED_POSTGRES_FEATURE_REQUIRED,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM",
            MANAGED_POSTGRES_FEATURE, MANAGED_POSTGRES_FEATURE_TEST),
    },
    "headless-managed-model-persistence-unit": {
        "automatic_sources": MANAGED_MODEL_PERSISTENCE_CODE + (MANAGED_MODEL_PERSISTENCE_TEST,),
        "automatic_required_files": MANAGED_MODEL_PERSISTENCE_REQUIRED,
        "sources": MANAGED_MODEL_PERSISTENCE_REQUIRED,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--", MANAGED_MODEL_PERSISTENCE_TEST),
    },
    "headless-managed-model-persistence-types": {
        "companion_to": "headless-managed-model-persistence-unit", "sources": MANAGED_MODEL_PERSISTENCE_REQUIRED,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM")
            + MANAGED_MODEL_PERSISTENCE_CODE + (MANAGED_MODEL_PERSISTENCE_TEST,),
    },
    **{"headless-public-model-recheck-" + str(number): {
        "sources": (PUBLIC_MODEL_RECHECK_GUARD,) + PUBLIC_MODEL_HOST_PROFILE_CODE,
        "interpreter": "python", "command": (PUBLIC_MODEL_RECHECK_GUARD, str(number)), "timeout": 720,
    } for number in range(1, 4)},
    "headless-public-model-recheck-unit": {
        "automatic_sources": (PUBLIC_MODEL_RECHECK_GUARD, PUBLIC_MODEL_RECHECK_TEST),
        "automatic_required_files": PUBLIC_MODEL_RECHECK_REQUIRED,
        "sources": PUBLIC_MODEL_RECHECK_SCOPE, "interpreter": "python", "command": (PUBLIC_MODEL_RECHECK_TEST,),
    },
    **{"headless-public-model-continuation-" + str(number): {
        "sources": (PUBLIC_MODEL_CONTINUATION_GUARD,) + PUBLIC_MODEL_HOST_PROFILE_CODE,
        "interpreter": "python", "command": (PUBLIC_MODEL_CONTINUATION_GUARD, str(number)), "timeout": 720,
    } for number in range(1, 4)},
    "headless-public-model-continuation-unit": {
        "automatic_sources": (PUBLIC_MODEL_CONTINUATION_GUARD, PUBLIC_MODEL_CONTINUATION_TEST),
        "automatic_required_files": PUBLIC_MODEL_CONTINUATION_REQUIRED,
        "sources": PUBLIC_MODEL_CONTINUATION_SCOPE, "interpreter": "python", "command": (PUBLIC_MODEL_CONTINUATION_TEST,),
    },
    "headless-plan-step-startup-unit": {
        "automatic_sources": PLAN_STEP_STARTUP_CODE + PLAN_STEP_STARTUP_TESTS,
        "automatic_required_files": PLAN_STEP_STARTUP_REQUIRED,
        "sources": PLAN_STEP_STARTUP_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--") + PLAN_STEP_STARTUP_TESTS,
        "timeout": 300,
    },
    "headless-plan-step-startup-types": {
        "companion_to": "headless-plan-step-startup-unit",
        "sources": PLAN_STEP_STARTUP_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM")
            + tuple(p for p in PLAN_STEP_STARTUP_CODE if p.endswith(".ts")),
    },
    "headless-plan-step-startup-mcp-types": {
        "companion_to": "headless-plan-step-startup-unit",
        "sources": PLAN_STEP_STARTUP_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022",
            "--module", "nodenext", "--moduleResolution", "nodenext", "--esModuleInterop", "--lib", "ES2022,DOM")
            + tuple(p for p in PLAN_STEP_STARTUP_CODE if p.endswith(".mts")),
    },
    "headless-plan-step-startup-server-build": {
        "companion_to": "headless-plan-step-startup-unit", "sources": PLAN_STEP_STARTUP_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "-p", "apps/server/tsconfig.json"),
    },
    **{"headless-public-model-verification-" + str(number): {
        "sources": (PUBLIC_MODEL_VERIFICATION_GUARD,) + PUBLIC_MODEL_HOST_PROFILE_CODE,
        "interpreter": "python", "command": (PUBLIC_MODEL_VERIFICATION_GUARD, str(number)), "timeout": 720,
    } for number in range(1, 4)},
    "headless-native-controller-ack": {
        "sources": (NATIVE_CONTROLLER_ACK_CODE,), "command": ("--import", "tsx", NATIVE_CONTROLLER_ACK_CODE), "timeout": 90,
    },
    "headless-native-controller-ack-unit": {
        "automatic_sources": (NATIVE_CONTROLLER_ACK_CODE, NATIVE_CONTROLLER_ACK_TEST),
        "automatic_required_files": NATIVE_CONTROLLER_ACK_REQUIRED, "sources": NATIVE_CONTROLLER_ACK_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--", NATIVE_CONTROLLER_ACK_TEST),
    },
    "headless-native-controller-ack-types": {
        "companion_to": "headless-native-controller-ack-unit", "sources": NATIVE_CONTROLLER_ACK_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM",
            NATIVE_CONTROLLER_ACK_CODE, NATIVE_CONTROLLER_ACK_TEST),
    },
    "headless-public-model-verification-unit": {
        "automatic_sources": (PUBLIC_MODEL_VERIFICATION_GUARD, PUBLIC_MODEL_VERIFICATION_TEST),
        "automatic_required_files": tuple(dict.fromkeys((PUBLIC_MODEL_VERIFICATION_GUARD, PUBLIC_MODEL_VERIFICATION_TEST) + PUBLIC_MODEL_HOST_PROFILE_REQUIRED)),
        "sources": PUBLIC_MODEL_HOST_PROFILE_SCOPE, "interpreter": "python", "command": (PUBLIC_MODEL_VERIFICATION_TEST,),
    },
    "headless-training-storage-boundary-unit": {
        "automatic_sources": TRAINING_STORAGE_BOUNDARY_CODE + TRAINING_STORAGE_BOUNDARY_NODE + TRAINING_STORAGE_BOUNDARY_UI,
        "automatic_required_files": TRAINING_STORAGE_BOUNDARY_REQUIRED, "sources": TRAINING_STORAGE_BOUNDARY_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--") + TRAINING_STORAGE_BOUNDARY_NODE,
    },
    "headless-training-storage-boundary-ui": {
        "companion_to": "headless-training-storage-boundary-unit", "sources": TRAINING_STORAGE_BOUNDARY_SCOPE,
        "command": ("dev-tools/helpers/run_vitest_checks.mjs", "--") + TRAINING_STORAGE_BOUNDARY_UI,
    },
    "headless-training-storage-boundary-types": {
        "companion_to": "headless-training-storage-boundary-unit", "sources": TRAINING_STORAGE_BOUNDARY_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM")
            + TRAINING_STORAGE_BOUNDARY_CODE + TRAINING_STORAGE_BOUNDARY_NODE + TRAINING_STORAGE_BOUNDARY_UI[:1],
    },
    "headless-public-model-host-desktop": {
        "sources": (PUBLIC_MODEL_HOST_TRIAL_GUARD,) + PUBLIC_MODEL_HOST_PROFILE_CODE,
        "interpreter": "python",
        "command": (PUBLIC_MODEL_HOST_TRIAL_GUARD,),
        "timeout": 720,
    },
    "headless-public-model-host-trial-unit": {
        "automatic_sources": (PUBLIC_MODEL_HOST_TRIAL_GUARD, PUBLIC_MODEL_HOST_TRIAL_TEST),
        "automatic_required_files": tuple(dict.fromkeys((PUBLIC_MODEL_HOST_TRIAL_GUARD, PUBLIC_MODEL_HOST_TRIAL_TEST) + PUBLIC_MODEL_HOST_PROFILE_REQUIRED)),
        "sources": PUBLIC_MODEL_HOST_PROFILE_SCOPE,
        "interpreter": "python",
        "command": (PUBLIC_MODEL_HOST_TRIAL_TEST,),
    },
    "headless-public-model-host-inputs-unit": {
        "automatic_sources": PUBLIC_MODEL_HOST_PROFILE_CODE + PUBLIC_MODEL_HOST_PROFILE_TESTS,
        "automatic_required_files": PUBLIC_MODEL_HOST_PROFILE_REQUIRED,
        "sources": PUBLIC_MODEL_HOST_PROFILE_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--") + PUBLIC_MODEL_HOST_PROFILE_TESTS,
    },
    "headless-public-model-host-types": {
        "companion_to": "headless-public-model-host-inputs-unit",
        "sources": PUBLIC_MODEL_HOST_PROFILE_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM")
            + PUBLIC_MODEL_HOST_PROFILE_CODE + PUBLIC_MODEL_HOST_PROFILE_TESTS,
    },

    "headless-managed-conversation-unit": {
        "sources": MANAGED_CONVERSATION_SCOPE + MANAGED_CONVERSATION_REQUIRED,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--") + MANAGED_CONVERSATION_NODE_TESTS,
    },
    "headless-managed-conversation-root-runtime": {
        "companion_to": "headless-managed-conversation-unit",
        "sources": MANAGED_CONVERSATION_SCOPE + MANAGED_CONVERSATION_REQUIRED,
        "command": ("dev-tools/helpers/run_vitest_checks.mjs", "--") + MANAGED_CONVERSATION_UI_TESTS,
    },
    "headless-managed-conversation-types": {
        "companion_to": "headless-managed-conversation-unit",
        "sources": MANAGED_CONVERSATION_SCOPE + MANAGED_CONVERSATION_REQUIRED,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM")
            + tuple(p for p in MANAGED_CONVERSATION_CODE if p.endswith(".ts")) + (
                "modules/hosts/server/composition/tests/managed-headless-conversation.unit.test.ts",
                "modules/hosts/server/composition/tests/managed-headless-conversation-public.unit.test.ts",
                "modules/hosts/server/composition/tests/managed-headless-conversation-public.fixture.ts",
                "modules/adapters/transport/headless-mcp/tests/headless-managed-conversation-public.unit.test.ts",
                "modules/adapters/transport/api-express/headless/tests/managed-workflow-read-routes.integration.test.ts"),
    },
    "headless-managed-conversation-mcp-types": {
        "companion_to": "headless-managed-conversation-unit",
        "sources": MANAGED_CONVERSATION_SCOPE + MANAGED_CONVERSATION_REQUIRED,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022",
            "--module", "nodenext", "--moduleResolution", "nodenext", "--esModuleInterop", "--lib", "ES2022,DOM")
            + tuple(p for p in MANAGED_CONVERSATION_CODE if p.endswith(".mts")),
    },
    "headless-managed-conversation-server-build": {
        "companion_to": "headless-managed-conversation-unit",
        "sources": MANAGED_CONVERSATION_SCOPE + MANAGED_CONVERSATION_REQUIRED,
        "command": ("node_modules/typescript/bin/tsc", "-p", "apps/server/tsconfig.json"),
    },

    "headless-managed-message-key-unit": {
        "automatic_sources": MESSAGE_KEY_CODE + MESSAGE_KEY_TESTS,
        "automatic_required_files": MESSAGE_KEY_REQUIRED,
        "sources": MESSAGE_KEY_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--") + MESSAGE_KEY_TESTS,
    },
    "headless-managed-message-key-types": {
        "companion_to": "headless-managed-message-key-unit",
        "sources": MESSAGE_KEY_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM") + MESSAGE_KEY_CODE + MESSAGE_KEY_TESTS,
    },
    "headless-training-public-managed-unit": {
        "sources": TRAINING_PUBLIC_MANAGED_SCOPE + TRAINING_PUBLIC_MANAGED_REQUIRED,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--") + TRAINING_PUBLIC_MANAGED_NODE_TESTS,
    },
    "headless-training-public-managed-ui": {
        "companion_to": "headless-training-public-managed-unit",
        "sources": TRAINING_PUBLIC_MANAGED_SCOPE + TRAINING_PUBLIC_MANAGED_REQUIRED,
        "command": ("dev-tools/helpers/run_vitest_checks.mjs", "--") + TRAINING_PUBLIC_MANAGED_UI_TESTS,
    },
    "headless-training-public-managed-types": {
        "companion_to": "headless-training-public-managed-unit",
        "sources": TRAINING_PUBLIC_MANAGED_SCOPE + TRAINING_PUBLIC_MANAGED_REQUIRED,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM")
            + tuple(p for p in TRAINING_PUBLIC_MANAGED_CODE if p.endswith(".ts")) + TRAINING_PUBLIC_MANAGED_UI_TESTS,
    },
    "headless-training-public-desktop-unit": {
        "sources": TRAINING_PUBLIC_DESKTOP_SCOPE + TRAINING_PUBLIC_DESKTOP_REQUIRED,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--") + TRAINING_PUBLIC_DESKTOP_NODE_TESTS,
    },
    "headless-training-public-desktop-ui": {
        "companion_to": "headless-training-public-desktop-unit",
        "sources": TRAINING_PUBLIC_DESKTOP_SCOPE + TRAINING_PUBLIC_DESKTOP_REQUIRED,
        "command": ("dev-tools/helpers/run_vitest_checks.mjs", "--") + TRAINING_PUBLIC_DESKTOP_UI_TESTS,
    },
    "headless-training-public-desktop-types": {
        "companion_to": "headless-training-public-desktop-unit",
        "sources": TRAINING_PUBLIC_DESKTOP_SCOPE + TRAINING_PUBLIC_DESKTOP_REQUIRED,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM")
            # New tests and all production composition compile strictly. Older
            # Node-test fixtures keep their original executed checks; they are
            # not new strict-compiler entrypoints or a NodeNext Root migration.
            + tuple(p for p in TRAINING_PUBLIC_DESKTOP_CODE if p.endswith(".ts"))
            + TRAINING_PUBLIC_DESKTOP_NODE_TESTS + TRAINING_PUBLIC_DESKTOP_UI_TESTS
            + ("modules/hosts/shared/composition/tests/headless-model-training-public-fixture.ts",),
    },
    "headless-training-public-desktop-mcp-types": {
        "companion_to": "headless-training-public-desktop-unit",
        "sources": TRAINING_PUBLIC_DESKTOP_SCOPE + TRAINING_PUBLIC_DESKTOP_REQUIRED,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022",
            "--module", "nodenext", "--moduleResolution", "nodenext", "--esModuleInterop", "--lib", "ES2022,DOM")
            + tuple(p for p in TRAINING_PUBLIC_DESKTOP_CODE if p.endswith(".mts")),
    },
    "headless-training-resource-approval-unit": {
        "sources": TRAINING_RESOURCE_APPROVAL_SCOPE + TRAINING_RESOURCE_APPROVAL_REQUIRED,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--")
            + TRAINING_RESOURCE_APPROVAL_TESTS,
    },
    "headless-training-resource-approval-types": {
        "companion_to": "headless-training-resource-approval-unit",
        "sources": TRAINING_RESOURCE_APPROVAL_SCOPE + TRAINING_RESOURCE_APPROVAL_REQUIRED,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM", "--jsx", "react-jsx")
            + TRAINING_RESOURCE_APPROVAL_REQUIRED,
    },
    "headless-training-resource-settings-unit": {
        "automatic_sources": TRAINING_RESOURCE_SETTINGS_REQUIRED[:1] + TRAINING_RESOURCE_SETTINGS_REQUIRED[3:4]
            + TRAINING_RESOURCE_SETTINGS_REQUIRED[6:9],
        "automatic_required_files": TRAINING_RESOURCE_SETTINGS_REQUIRED,
        "sources": TRAINING_RESOURCE_SETTINGS_REQUIRED + TRAINING_RESOURCE_SETTINGS_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--")
            + tuple(TRAINING_RESOURCE_SETTINGS_REQUIRED[index] for index in (3, 5, 7, 9, 10, 11)),
    },
    "headless-training-resource-settings-types": {
        "companion_to": "headless-training-resource-settings-unit",
        "sources": TRAINING_RESOURCE_SETTINGS_REQUIRED + TRAINING_RESOURCE_SETTINGS_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM")
            + TRAINING_RESOURCE_SETTINGS_REQUIRED[:8] + TRAINING_RESOURCE_SETTINGS_REQUIRED[9:10] + TRAINING_RESOURCE_SETTINGS_REQUIRED[11:],
    },
    "headless-training-resource-settings-ui": {
        "companion_to": "headless-training-resource-settings-unit",
        "sources": TRAINING_RESOURCE_SETTINGS_REQUIRED + TRAINING_RESOURCE_SETTINGS_SCOPE,
        "command": ("dev-tools/helpers/run_vitest_checks.mjs", "--", TRAINING_RESOURCE_SETTINGS_REQUIRED[8]),
    },
    "headless-training-local-configuration-unit": {
        "automatic_sources": LOCAL_TRAINING_CONFIGURATION_REQUIRED[:2],
        "automatic_required_files": LOCAL_TRAINING_CONFIGURATION_REQUIRED,
        "sources": LOCAL_TRAINING_CONFIGURATION_REQUIRED + LOCAL_TRAINING_CONFIGURATION_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--",
            LOCAL_TRAINING_CONFIGURATION_TEST, LOCAL_TRAINING_CONFIGURATION_ADAPTER_TEST),
    },
    "headless-training-local-configuration-types": {
        "companion_to": "headless-training-local-configuration-unit",
        "sources": LOCAL_TRAINING_CONFIGURATION_REQUIRED + LOCAL_TRAINING_CONFIGURATION_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM")
            + LOCAL_TRAINING_CONFIGURATION_REQUIRED[:3],
    },
    "headless-training-selective-startup-unit": {
        # Only the complete fixed component scope opts in automatically below.
        "automatic_required_files": SELECTIVE_STARTUP_REQUIRED,
        "sources": SELECTIVE_STARTUP_SCOPE + SELECTIVE_STARTUP_REQUIRED,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--") + SELECTIVE_STARTUP_TESTS,
    },
    "headless-training-selective-startup-types": {
        "companion_to": "headless-training-selective-startup-unit",
        "sources": SELECTIVE_STARTUP_SCOPE + SELECTIVE_STARTUP_REQUIRED,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM") + SELECTIVE_STARTUP_TYPES,
    },
    "headless-installed-startup-admission-unit": {'automatic_sources': ('modules/hosts/shared/composition/guardInstalledPythonRuntimeStartup.ts',
                       'modules/hosts/shared/composition/tests/installed-python-startup-admission.unit.test.ts'),
 'automatic_required_files': ('modules/hosts/shared/composition/guardInstalledPythonRuntimeStartup.ts',
                              'modules/hosts/shared/composition/tests/installed-python-startup-admission.unit.test.ts',
                              'modules/hosts/desktop/composition/composeDesktopRuntimeTaskFeature.ts',
                              'modules/hosts/server/composition/composeServerHost.ts',
                              'modules/hosts/desktop/composition/tests/composeDesktopHost.unit.test.ts',
                              'modules/hosts/server/composition/tests/composeServerHost.unit.test.ts',
                              'modules/adapters/runtime/python/tests/createPythonRuntimeSupervisor.unit.test.ts'),
 'sources': ('modules/hosts/shared/composition/guardInstalledPythonRuntimeStartup.ts',
             'modules/hosts/shared/composition/tests/installed-python-startup-admission.unit.test.ts',
             'modules/hosts/desktop/composition/composeDesktopRuntimeTaskFeature.ts',
             'modules/hosts/server/composition/composeServerHost.ts',
             'dev-tools/helpers/control_plane/catalog.py',
             'dev-tools/helpers/tests/test_control_plane_installed_startup_admission.py',
             'modules/hosts/desktop/composition/README.md',
             'modules/hosts/server/composition/README.md',
             'docs/security/headless-system-builder-threat-model.md'),
 'command': ('--import',
             'tsx',
             '--test',
             '--test-concurrency=1',
             '--',
             'modules/hosts/shared/composition/tests/installed-python-startup-admission.unit.test.ts',
             'modules/hosts/desktop/composition/tests/composeDesktopHost.unit.test.ts',
             'modules/hosts/server/composition/tests/composeServerHost.unit.test.ts',
             'modules/adapters/runtime/python/tests/createPythonRuntimeSupervisor.unit.test.ts')},
    "headless-installed-startup-admission-types": {'companion_to': 'headless-installed-startup-admission-unit',
 'sources': ('modules/hosts/shared/composition/guardInstalledPythonRuntimeStartup.ts',
             'modules/hosts/shared/composition/tests/installed-python-startup-admission.unit.test.ts',
             'modules/hosts/desktop/composition/composeDesktopRuntimeTaskFeature.ts',
             'modules/hosts/server/composition/composeServerHost.ts',
             'dev-tools/helpers/control_plane/catalog.py',
             'dev-tools/helpers/tests/test_control_plane_installed_startup_admission.py',
             'modules/hosts/desktop/composition/README.md',
             'modules/hosts/server/composition/README.md',
             'docs/security/headless-system-builder-threat-model.md'),
 'command': ('node_modules/typescript/bin/tsc',
             '--noEmit',
             '--strict',
             '--skipLibCheck',
             '--target',
             'ES2021',
             '--module',
             'commonjs',
             '--moduleResolution',
             'node',
             '--esModuleInterop',
             '--lib',
             'ES2021,DOM',
             'modules/hosts/shared/composition/guardInstalledPythonRuntimeStartup.ts',
             'modules/hosts/shared/composition/tests/installed-python-startup-admission.unit.test.ts',
             'modules/hosts/server/composition/composeServerHost.ts')},
    'headless-public-model-download-journeys': {'automatic_sources': ('dev-tools/scripts/qualification/headless-model-download/public-model-download-feature.ts',),
     'automatic_required_files': ('dev-tools/scripts/qualification/headless-model-download/public-model-download-feature.ts',
                                  'modules/hosts/shared/composition/tests/headless-model-download-root-fixture.ts',
                                  'modules/hosts/shared/composition/tests/headless-model-download-public-roots.unit.test.ts',
                                  'modules/adapters/runtime/python/worker/tests/model_source_identity_fixture.py',
                                  'modules/adapters/runtime/python/worker/tests/test_model_source_identity_fixture.py',
                                  'modules/hosts/desktop/composition/composeDesktopHost.ts',
                                  'modules/hosts/server/composition/composeServerHost.ts'),
     'sources': ('dev-tools/scripts/qualification/headless-model-download/public-model-download-feature.ts',
                 'modules/hosts/shared/composition/tests/headless-model-download-root-fixture.ts',
                 'modules/hosts/shared/composition/tests/headless-model-download-public-roots.unit.test.ts',
                 'modules/adapters/runtime/python/worker/tests/model_source_identity_fixture.py',
                 'modules/adapters/runtime/python/worker/tests/test_model_source_identity_fixture.py',
                 'dev-tools/helpers/control_plane/catalog.py',
                 'dev-tools/helpers/tests/test_control_plane_public_model_download_journeys.py',
                 'modules/adapters/runtime/python/README.md',
                 'modules/hosts/desktop/composition/README.md',
                 'modules/hosts/server/composition/README.md',
                 'docs/diagnostics/headless-client-skill.md',
                 'docs/diagnostics/ai-development-control-plane.md',
                 'docs/security/headless-system-builder-threat-model.md',
                 'docs/operations/roadmap-supporting-work.json',
                 'docs/operations/roadmap-supporting-work/links-0011.json',
                 'docs/operations/roadmap-user-support-descriptions.json',
                 'skills/control-ai-system-builder/references/models.md',
                 'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
                 'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts'),
     'command': ('--import',
                 'tsx',
                 '--test',
                 '--test-concurrency=1',
                 '--',
                 'dev-tools/scripts/qualification/headless-model-download/public-model-download-feature.ts'),
     'timeout': 240},
    'headless-public-model-download-journeys-types': {'companion_to': 'headless-public-model-download-journeys',
     'sources': ('dev-tools/scripts/qualification/headless-model-download/public-model-download-feature.ts',
                 'modules/hosts/shared/composition/tests/headless-model-download-root-fixture.ts',
                 'modules/hosts/shared/composition/tests/headless-model-download-public-roots.unit.test.ts',
                 'modules/adapters/runtime/python/worker/tests/model_source_identity_fixture.py',
                 'modules/adapters/runtime/python/worker/tests/test_model_source_identity_fixture.py',
                 'dev-tools/helpers/control_plane/catalog.py',
                 'dev-tools/helpers/tests/test_control_plane_public_model_download_journeys.py',
                 'modules/adapters/runtime/python/README.md',
                 'modules/hosts/desktop/composition/README.md',
                 'modules/hosts/server/composition/README.md',
                 'docs/diagnostics/headless-client-skill.md',
                 'docs/diagnostics/ai-development-control-plane.md',
                 'docs/security/headless-system-builder-threat-model.md',
                 'docs/operations/roadmap-supporting-work.json',
                 'docs/operations/roadmap-supporting-work/links-0011.json',
                 'docs/operations/roadmap-user-support-descriptions.json',
                 'skills/control-ai-system-builder/references/models.md',
                 'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
                 'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts'),
     'command': ('node_modules/typescript/bin/tsc',
                 '--noEmit',
                 '--strict',
                 '--skipLibCheck',
                 '--target',
                 'ES2021',
                 '--module',
                 'commonjs',
                 '--moduleResolution',
                 'node',
                 '--esModuleInterop',
                 '--jsx',
                 'react-jsx',
                 '--lib',
                 'ES2021,DOM',
                 'dev-tools/scripts/qualification/headless-model-download/public-model-download-feature.ts')},
    'headless-public-model-download-worker-fixture-unit': {'interpreter': 'python',
     'automatic_sources': ('modules/adapters/runtime/python/worker/tests/model_source_identity_fixture.py',
                           'modules/adapters/runtime/python/worker/tests/test_model_source_identity_fixture.py'),
     'automatic_required_files': ('modules/adapters/runtime/python/worker/tests/model_source_identity_fixture.py',
                                  'modules/adapters/runtime/python/worker/tests/test_model_source_identity_fixture.py'),
     'sources': ('modules/adapters/runtime/python/worker/tests/model_source_identity_fixture.py',
                 'modules/adapters/runtime/python/worker/tests/test_model_source_identity_fixture.py'),
     'command': ('-B',
                 '-m',
                 'unittest',
                 'modules.adapters.runtime.python.worker.tests.test_model_source_identity_fixture')},
    "headless-model-download-public-server-build": {
        "companion_to": "headless-model-download-public-unit",
        "sources": ("modules/hosts/server/composition/composeServerHost.ts", "apps/server/src/createServer.ts",
            "modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts",
            "modules/adapters/transport/api-express/headless/registerManagedBrowserConsentRoute.ts"),
        "command": ("node_modules/typescript/bin/tsc", "-p", "apps/server/tsconfig.json"),
    },
    'headless-model-download-public-unit': {'automatic_sources': ('modules/hosts/shared/composition/tests/headless-model-download-public-roots.unit.test.ts',
                           'modules/adapters/transport/headless-mcp/tests/headless-model-download-plan.unit.test.ts',
                           'apps/desktop/src/main/tests/desktop-headless-plan-approval-ipc.unit.test.ts',
                           'modules/hosts/desktop/composition/composeDesktopHost.ts',
                           'modules/hosts/server/composition/composeServerHost.ts',
                           'modules/adapters/transport/headless-loopback/startDesktopHeadlessLoopback.ts',
                           'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
                           'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
                           'modules/hosts/shared/composition/tests/headless-model-source-hosts.unit.test.ts'),
     'automatic_required_files': ('modules/hosts/shared/composition/tests/headless-model-download-public-roots.unit.test.ts',
                                  'modules/adapters/transport/headless-mcp/tests/headless-model-download-plan.unit.test.ts',
                                  'apps/desktop/src/main/tests/desktop-headless-plan-approval-ipc.unit.test.ts',
                                  'modules/hosts/desktop/composition/composeDesktopHost.ts',
                                  'modules/hosts/server/composition/composeServerHost.ts',
                                  'modules/adapters/transport/headless-loopback/startDesktopHeadlessLoopback.ts',
                                  'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
                                  'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
                                  'modules/hosts/shared/composition/tests/headless-model-source-hosts.unit.test.ts'),
     'sources': ('modules/hosts/desktop/composition/composeDesktopHost.ts',
                 'modules/hosts/desktop/composition/composeDesktopHeadlessConnection.ts',
                 'modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts',
                 'modules/hosts/server/composition/composeServerHost.ts',
                 'modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts',
                 'modules/adapters/transport/headless-loopback/startDesktopHeadlessLoopback.ts',
                 'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
                 'modules/adapters/transport/api-express/headless/registerManagedBrowserConsentRoute.ts',
                 'apps/server/src/createServer.ts',
                 'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
                 'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
                 'modules/hosts/shared/composition/tests/headless-model-download-public-roots.unit.test.ts',
                 'modules/adapters/transport/headless-mcp/tests/headless-model-download-plan.unit.test.ts',
                 'modules/hosts/desktop/composition/README.md',
                 'modules/hosts/server/composition/README.md',
                 'docs/security/headless-system-builder-threat-model.md',
                 'docs/context/prompt-routing.md',
                 'skills/control-ai-system-builder/SKILL.md',
                 'skills/control-ai-system-builder/references/models.md',
                 'skills/control-ai-system-builder/references/build-plans.md',
                 'docs/diagnostics/headless-client-skill.md',
                 'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts',
                 'dev-tools/helpers/control_plane/catalog.py',
                 'dev-tools/helpers/tests/test_control_plane_model_download_public_roots.py',
                 'docs/diagnostics/ai-development-control-plane.md',
                 'apps/desktop/src/main/desktopHeadlessPlanApprovalIpc.ts',
                 'apps/desktop/src/main/tests/desktop-headless-plan-approval-ipc.unit.test.ts',
                 'apps/desktop/src/preload/exposedApi.ts',
                 'apps/desktop/src/preload/tests/desktop-headless-plan-approval.unit.test.ts',
                 'apps/thin-client/src/features/workspace/api/managedBrowserConsentClient.ts',
                 'apps/thin-client/src/features/workspace/api/managedBrowserConsentClient.unit.test.ts',
                 'skills/control-ai-system-builder/references/mcp-tools.json',
                 'modules/hosts/shared/composition/tests/headless-model-source-hosts.unit.test.ts',
                 'dev-tools/helpers/control_plane/records.py',
                 'dev-tools/helpers/tests/test_control_plane_archives.py',
                 'dev-tools/helpers/README.md'),
     'command': ('--import',
                 'tsx',
                 '--test',
                 '--',
                 'modules/hosts/shared/composition/tests/headless-model-download-public-roots.unit.test.ts',
                 'modules/adapters/transport/headless-mcp/tests/headless-model-download-plan.unit.test.ts',
                 'apps/desktop/src/main/tests/desktop-headless-plan-approval-ipc.unit.test.ts',
                 'modules/hosts/shared/composition/tests/headless-model-download-host-review.unit.test.ts',
                 'modules/hosts/shared/composition/tests/headless-model-reference-save.unit.test.ts',
                 'modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts',
                 'modules/hosts/shared/composition/tests/headless-model-source-hosts.unit.test.ts'),
     'timeout': 120},
    'headless-model-download-public-types': {'companion_to': 'headless-model-download-public-unit',
     'sources': ('modules/hosts/desktop/composition/composeDesktopHost.ts',
                 'modules/hosts/desktop/composition/composeDesktopHeadlessConnection.ts',
                 'modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts',
                 'modules/hosts/server/composition/composeServerHost.ts',
                 'modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts',
                 'modules/adapters/transport/headless-loopback/startDesktopHeadlessLoopback.ts',
                 'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
                 'modules/adapters/transport/api-express/headless/registerManagedBrowserConsentRoute.ts',
                 'apps/server/src/createServer.ts',
                 'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
                 'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
                 'modules/hosts/shared/composition/tests/headless-model-download-public-roots.unit.test.ts',
                 'modules/adapters/transport/headless-mcp/tests/headless-model-download-plan.unit.test.ts',
                 'modules/hosts/desktop/composition/README.md',
                 'modules/hosts/server/composition/README.md',
                 'docs/security/headless-system-builder-threat-model.md',
                 'docs/context/prompt-routing.md',
                 'skills/control-ai-system-builder/SKILL.md',
                 'skills/control-ai-system-builder/references/models.md',
                 'skills/control-ai-system-builder/references/build-plans.md',
                 'docs/diagnostics/headless-client-skill.md',
                 'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts',
                 'dev-tools/helpers/control_plane/catalog.py',
                 'dev-tools/helpers/tests/test_control_plane_model_download_public_roots.py',
                 'docs/diagnostics/ai-development-control-plane.md',
                 'apps/desktop/src/main/desktopHeadlessPlanApprovalIpc.ts',
                 'apps/desktop/src/main/tests/desktop-headless-plan-approval-ipc.unit.test.ts',
                 'apps/desktop/src/preload/exposedApi.ts',
                 'apps/desktop/src/preload/tests/desktop-headless-plan-approval.unit.test.ts',
                 'apps/thin-client/src/features/workspace/api/managedBrowserConsentClient.ts',
                 'apps/thin-client/src/features/workspace/api/managedBrowserConsentClient.unit.test.ts',
                 'skills/control-ai-system-builder/references/mcp-tools.json',
                 'modules/hosts/shared/composition/tests/headless-model-source-hosts.unit.test.ts'),
     'command': ('node_modules/typescript/bin/tsc',
                 '--noEmit',
                 '--strict',
                 '--skipLibCheck',
                 '--target',
                 'ES2021',
                 '--module',
                 'commonjs',
                 '--moduleResolution',
                 'node',
                 '--esModuleInterop',
                 '--jsx',
                 'react-jsx',
                 '--lib',
                 'ES2021,DOM',
                 'modules/hosts/shared/composition/tests/headless-model-download-public-roots.unit.test.ts',
                 'modules/adapters/transport/headless-mcp/tests/headless-model-download-plan.unit.test.ts',
                 'apps/desktop/src/main/tests/desktop-headless-plan-approval-ipc.unit.test.ts'),
     'timeout': 120},
    'headless-model-download-public-mcp-types': {'companion_to': 'headless-model-download-public-unit',
     'sources': ('modules/hosts/desktop/composition/composeDesktopHost.ts',
                 'modules/hosts/desktop/composition/composeDesktopHeadlessConnection.ts',
                 'modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts',
                 'modules/hosts/server/composition/composeServerHost.ts',
                 'modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts',
                 'modules/adapters/transport/headless-loopback/startDesktopHeadlessLoopback.ts',
                 'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
                 'modules/adapters/transport/api-express/headless/registerManagedBrowserConsentRoute.ts',
                 'apps/server/src/createServer.ts',
                 'modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts',
                 'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts',
                 'modules/hosts/shared/composition/tests/headless-model-download-public-roots.unit.test.ts',
                 'modules/adapters/transport/headless-mcp/tests/headless-model-download-plan.unit.test.ts',
                 'modules/hosts/desktop/composition/README.md',
                 'modules/hosts/server/composition/README.md',
                 'docs/security/headless-system-builder-threat-model.md',
                 'docs/context/prompt-routing.md',
                 'skills/control-ai-system-builder/SKILL.md',
                 'skills/control-ai-system-builder/references/models.md',
                 'skills/control-ai-system-builder/references/build-plans.md',
                 'docs/diagnostics/headless-client-skill.md',
                 'dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts',
                 'dev-tools/helpers/control_plane/catalog.py',
                 'dev-tools/helpers/tests/test_control_plane_model_download_public_roots.py',
                 'docs/diagnostics/ai-development-control-plane.md',
                 'apps/desktop/src/main/desktopHeadlessPlanApprovalIpc.ts',
                 'apps/desktop/src/main/tests/desktop-headless-plan-approval-ipc.unit.test.ts',
                 'apps/desktop/src/preload/exposedApi.ts',
                 'apps/desktop/src/preload/tests/desktop-headless-plan-approval.unit.test.ts',
                 'apps/thin-client/src/features/workspace/api/managedBrowserConsentClient.ts',
                 'apps/thin-client/src/features/workspace/api/managedBrowserConsentClient.unit.test.ts',
                 'skills/control-ai-system-builder/references/mcp-tools.json',
                 'modules/hosts/shared/composition/tests/headless-model-source-hosts.unit.test.ts'),
     'command': ('node_modules/typescript/bin/tsc',
                 '--noEmit',
                 '--strict',
                 '--skipLibCheck',
                 '--target',
                 'ES2022',
                 '--module',
                 'nodenext',
                 '--moduleResolution',
                 'nodenext',
                 '--esModuleInterop',
                 '--lib',
                 'ES2022,DOM',
                 'modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts'),
     'timeout': 120},
    "headless-training-save-owner-unit": {
        "automatic_sources": (TRAINING_SAVE_OWNER_REQUIRED[0], TRAINING_SAVE_OWNER_TESTS[0]),
        "automatic_required_files": TRAINING_SAVE_OWNER_REQUIRED,
        "sources": TRAINING_SAVE_OWNER_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--", *TRAINING_SAVE_OWNER_TESTS),
    },
    "headless-training-save-owner-types": {
        "companion_to": "headless-training-save-owner-unit",
        "sources": TRAINING_SAVE_OWNER_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2021,DOM",
            TRAINING_SAVE_OWNER_REQUIRED[0], TRAINING_SAVE_OWNER_REQUIRED[2], TRAINING_SAVE_OWNER_REQUIRED[3], TRAINING_SAVE_OWNER_REQUIRED[4], *TRAINING_SAVE_OWNER_TESTS),
    },
    "native-training-result-files-contract": {
        "automatic_sources": NATIVE_TRAINING_FILE_FEATURE,
        "automatic_required_files": NATIVE_TRAINING_FILE_REQUIRED,
        "sources": NATIVE_TRAINING_FILE_SCOPE,
        "interpreter": "python",
        "command": (NATIVE_TRAINING_FILE_FEATURE[2],),
        "timeout": 120,
    },
    "native-training-result-files": {
        # Explicit qualification only. Source edits, tests or README changes
        # cannot opt a contributor into actual native file effects.
        "sources": NATIVE_TRAINING_FILE_SCOPE,
        "interpreter": "python",
        "command": (NATIVE_TRAINING_FILE_FEATURE[1], "--run"),
        "timeout": 600,
    },
    "native-training-result-store-abi": {
        "automatic_sources": NATIVE_TRAINING_RESULT_CORE,
        "automatic_required_files": NATIVE_TRAINING_RESULT_SCOPE,
        "sources": NATIVE_TRAINING_RESULT_SCOPE,
        "command": (NATIVE_TRAINING_RESULT_SCOPE[2], "--native-abi"),
        "timeout": 240,
    },
    "native-training-result-store-build-unit": {
        "automatic_sources": NATIVE_TRAINING_RESULT_CORE,
        "automatic_required_files": NATIVE_TRAINING_RESULT_SCOPE,
        "sources": NATIVE_TRAINING_RESULT_SCOPE,
        "interpreter": "python",
        "command": (NATIVE_TRAINING_RESULT_SCOPE[4],),
        "timeout": 120,
    },
    "headless-training-storage-budget-neighbors": {
        "automatic_sources": TRAINING_STORAGE_BUDGET_CORE,
        "automatic_required_files": TRAINING_STORAGE_BUDGET_SCOPE + TRAINING_STORAGE_BUDGET_NEIGHBORS,
        "sources": TRAINING_STORAGE_BUDGET_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", *TRAINING_STORAGE_BUDGET_NEIGHBORS),
        "timeout": 120,
    },
    "headless-training-storage-budget-types": {
        "automatic_sources": TRAINING_STORAGE_BUDGET_CORE,
        "automatic_required_files": TRAINING_STORAGE_BUDGET_SCOPE + TRAINING_STORAGE_BUDGET_NEIGHBORS,
        "sources": TRAINING_STORAGE_BUDGET_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck",
            "--target", "ES2021", "--module", "commonjs", "--moduleResolution", "node",
            "--esModuleInterop", "--lib", "ES2021,DOM", TRAINING_STORAGE_BUDGET_SCOPE[1],
            TRAINING_STORAGE_BUDGET_SCOPE[2], TRAINING_STORAGE_BUDGET_SCOPE[5]),
        "timeout": 120,
    },
    "checkpoint-copy-unit": {
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--",
            CHECKPOINT_COPY_OWNER_SCOPE[1]),
        "timeout": 120,
        "sources": CHECKPOINT_COPY_SCOPE + CHECKPOINT_COPY_OWNER_SCOPE,
        "automatic_sources": (CHECKPOINT_COPY_OWNER_SCOPE[0], CHECKPOINT_COPY_OWNER_SCOPE[1], CHECKPOINT_COPY_SCOPE[1]),
        "automatic_required_files": CHECKPOINT_COPY_REQUIRED,
    },
    "checkpoint-copy-types": {
        "companion_to": "checkpoint-copy-unit",
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck",
            "--target", "ES2021", "--module", "commonjs", "--moduleResolution", "node",
            "--esModuleInterop", "--lib", "ES2021,DOM", CHECKPOINT_COPY_OWNER_SCOPE[1]),
        "timeout": 120,
        "sources": CHECKPOINT_COPY_SCOPE + CHECKPOINT_COPY_OWNER_SCOPE,
    },
    "scoped-roadmaps-view": {
        "command": ["--test", "--test-skip-pattern=^contributor control plane passes focused behavioral qualification$",
                    "--", "dev-tools/scripts/testing/control-plane-guard.unit.test.mjs"],
        "sources": SCOPED_METRICS_SCOPE,
        "automatic_sources": (),
        "automatic_required_files": ("dev-tools/review-site/app.js", "dev-tools/review-site/style.css",
                                     "dev-tools/review-site/index.html", "dev-tools/scripts/testing/control-plane-guard.unit.test.mjs"),
        "timeout": 120,
    },
    "scoped-metrics": {
        "interpreter": "python",
        "command": ["dev-tools/helpers/run_control_plane_tests.py", "--profile", "scoped-metrics"],
        "sources": SCOPED_METRICS_SCOPE,
        "automatic_sources": ("dev-tools/helpers/control_plane/usage_scopes.py", "dev-tools/helpers/control_plane/planning_scopes.py",
                              "dev-tools/helpers/control_plane/planning_metrics.py", "dev-tools/helpers/tests/test_control_plane_scoped_metrics.py",
                              "dev-tools/helpers/control_plane/usage_activity.py",
                              "dev-tools/helpers/tests/test_control_plane_usage_scopes.py",
                              "dev-tools/helpers/tests/test_control_plane_activity.py",
                              "dev-tools/helpers/tests/test_control_plane_planning_scopes.py"),
        "timeout": 300,
    },
    "story-task-view": {
        "interpreter": "python",
        "command": ["-m", "unittest", "discover", "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                    "-k", "test_control_plane_story_view.", "-k", "test_control_plane_user_presentation.",
                    "-k", "test_control_plane_review_wire.", "-k", "test_control_plane_conversations_managed.",
                    "-k", "test_control_plane_training_public_managed."],
        "sources": STORY_VIEW_SCOPE,
        "automatic_sources": ("dev-tools/helpers/control_plane/projection.py", "dev-tools/helpers/control_plane/story_views.py",
                              "dev-tools/helpers/control_plane/user_presentation.py", "dev-tools/helpers/tests/test_control_plane_story_view.py",
                              "dev-tools/review-site/app.js", "docs/operations/roadmap-user-task-descriptions.json"),
        "automatic_required_files": STORY_VIEW_REQUIRED,
        "timeout": 300,
    },
    "story-task-bindings": {
        "interpreter": "python",
        "command": ["-m", "unittest", "discover", "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                    "-k", "test_control_plane_story_tasks.", "-k", "test_control_plane_roadmap.",
                    "-k", "test_control_plane_deterministic_support.", "-k", "test_control_plane_delivery."],
        "sources": STORY_TASK_SCOPE,
        "automatic_sources": ("dev-tools/helpers/control_plane/candidate.py", "dev-tools/helpers/control_plane/work.py",
                              "dev-tools/helpers/control_plane/deterministic_support.py",
                              "dev-tools/helpers/tests/test_control_plane_story_tasks.py"),
        "automatic_required_files": STORY_TASK_REQUIRED,
        "timeout": 300,
    },
    "roadmap-storage-node": {
        "automatic_sources": (
            "dev-tools/scripts/qualification/roadmap-record-storage.mjs",
            "dev-tools/scripts/qualification/functionality-qualification-core.mjs",
            "dev-tools/scripts/qualification/tests/roadmap-record-storage.unit.test.mjs",
        ),
        "automatic_required_files": (
            "skills/manage-implementation-roadmaps/scripts/roadmap_storage.py",
            "skills/manage-implementation-roadmaps/tests/fixtures/roadmap-storage-vectors.json",
            "dev-tools/scripts/qualification/roadmap-record-storage.mjs",
            "dev-tools/scripts/qualification/functionality-qualification-core.mjs",
            "dev-tools/scripts/qualification/tests/roadmap-record-storage.unit.test.mjs",
        ),
        "sources": (
            "skills/manage-implementation-roadmaps/scripts/roadmap_storage.py",
            "skills/manage-implementation-roadmaps/tests/fixtures/roadmap-storage-vectors.json",
            "dev-tools/scripts/qualification/roadmap-record-storage.mjs",
            "dev-tools/scripts/qualification/functionality-qualification-core.mjs",
            "dev-tools/scripts/qualification/tests/roadmap-record-storage.unit.test.mjs",
        ),
        "command": ("--test", "--test-reporter=tap", "--",
            "dev-tools/scripts/qualification/tests/roadmap-record-storage.unit.test.mjs"),
    },
    "headless-training-host-review-unit": {
        "automatic_sources": (TRAINING_HOST_REVIEW_TEST, TRAINING_START_OWNER, TRAINING_START_TEST, TRAINING_SHARED_FIXTURE,
            TRAINING_READERS_OWNER, TRAINING_READERS_TEST),
        "automatic_required_files": TRAINING_HOST_REVIEW_CODE + TRAINING_HOST_REVIEW_TESTS,
        "sources": TRAINING_HOST_REVIEW_SOURCES,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--") + TRAINING_HOST_REVIEW_TESTS,
    },
    "headless-training-bounded-feature": {
        # Explicit real-worker qualification only; source edits do not select it.
        "sources": (TRAINING_BOUNDED_FEATURE, TRAINING_SHARED_FIXTURE,
            "docs/operations/headless-bounded-training-feature.json"),
        "interpreter": "python",
        "command": (TRAINING_FRESH_GUARD,),
        "timeout": 900,
    },
    "headless-training-fresh-trial-guard-unit": {
        "automatic_sources": (TRAINING_FRESH_GUARD, TRAINING_FRESH_GUARD_TEST, TRAINING_BOUNDED_FEATURE, TRAINING_FRESH_REVIEW_PRODUCER) + TRAINING_FRESH_DIAGNOSTIC_PRODUCERS,
        "automatic_required_files": (TRAINING_FRESH_GUARD, TRAINING_FRESH_GUARD_TEST, TRAINING_BOUNDED_FEATURE, TRAINING_FRESH_REVIEW_PRODUCER) + TRAINING_FRESH_DIAGNOSTIC_PRODUCERS,
        "sources": TRAINING_FRESH_GUARD_SCOPE + TRAINING_FRESH_DIAGNOSTIC_PRODUCERS + (TRAINING_FRESH_REVIEW_PRODUCER,),
        "interpreter": "python",
        "command": (TRAINING_FRESH_GUARD_TEST,),
    },
    "headless-training-observation-unit": {
        "companion_to": "headless-training-bounded-feature-types",
        "sources": (TRAINING_BOUNDED_PROFILE, TRAINING_OBSERVATION, TRAINING_OBSERVATION_TEST),
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--", TRAINING_OBSERVATION_TEST),
    },
    "headless-training-bounded-feature-types": {
        "automatic_sources": (TRAINING_BOUNDED_FEATURE, TRAINING_BOUNDED_PROFILE, TRAINING_OBSERVATION, TRAINING_OBSERVATION_TEST),
        "automatic_required_files": (TRAINING_BOUNDED_FEATURE, TRAINING_SHARED_FIXTURE, TRAINING_BOUNDED_PROFILE, TRAINING_OBSERVATION, TRAINING_OBSERVATION_TEST),
        "sources": (TRAINING_BOUNDED_FEATURE, TRAINING_SHARED_FIXTURE, TRAINING_BOUNDED_PROFILE, TRAINING_OBSERVATION, TRAINING_OBSERVATION_TEST,
            "dev-tools/scripts/qualification/headless-training/README.md", "docs/operations/headless-bounded-training-feature.json"),
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM",
            TRAINING_BOUNDED_FEATURE, TRAINING_SHARED_FIXTURE, TRAINING_OBSERVATION_TEST),
    },
    "headless-training-evaluation-unit": {
        "automatic_sources": (TRAINING_EVALUATION_TEST, TRAINING_SHARED_FIXTURE),
        "automatic_required_files": TRAINING_EVALUATION_REQUIRED,
        "sources": TRAINING_EVALUATION_REQUIRED,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--",
            TRAINING_EVALUATION_TEST, TRAINING_EVALUATION_REQUIRED[-2], TRAINING_EVALUATION_REQUIRED[-1]),
    },
    "headless-training-evaluation-types": {
        "companion_to": "headless-training-evaluation-unit",
        "sources": TRAINING_EVALUATION_REQUIRED,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM") + TRAINING_EVALUATION_REQUIRED,
    },
    "headless-text-workflow-unit": {
        "automatic_sources": TEXT_WORKFLOW_REQUIRED[:3],
        "automatic_required_files": TEXT_WORKFLOW_REQUIRED,
        "sources": TEXT_WORKFLOW_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--", TEXT_WORKFLOW_TEST),
    },
    "headless-text-workflow-types": {
        "companion_to": "headless-text-workflow-unit", "sources": TEXT_WORKFLOW_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM") + TEXT_WORKFLOW_REQUIRED[:3],
    },
    "headless-bounded-text-feature": {
        "sources": TEXT_WORKFLOW_REQUIRED,
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--", TEXT_WORKFLOW_FEATURE),
        "timeout": 300,
    },
    "headless-text-tokenization-unit": {
        "automatic_sources": TEXT_TOKENIZATION_REQUIRED,
        "automatic_required_files": TEXT_TOKENIZATION_REQUIRED,
        "sources": TEXT_TOKENIZATION_SCOPE,
        "interpreter": "python",
        "command": ("-m", "unittest", "modules.adapters.runtime.python.worker.tests.test_local_text_generation"),
    },
    "managed-workflow-read-unit": {
        "automatic_sources": MANAGED_WORKFLOW_READ_REQUIRED[:2],
        "automatic_required_files": MANAGED_WORKFLOW_READ_REQUIRED,
        "sources": MANAGED_WORKFLOW_READ_SCOPE,
        "command": ("--import", "tsx", "--test", "--", MANAGED_WORKFLOW_READ_REQUIRED[1]),
    },
    "managed-workflow-transport-unit": {
        "automatic_sources": MANAGED_WORKFLOW_TRANSPORT_REQUIRED,
        "automatic_required_files": MANAGED_WORKFLOW_TRANSPORT_REQUIRED,
        "sources": MANAGED_WORKFLOW_TRANSPORT_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--") + MANAGED_WORKFLOW_TRANSPORT_TESTS,
    },
    "saved-customization-transport-unit": {
        "sources": SAVED_CUSTOMIZATION_TRANSPORT_SCOPE + SAVED_CUSTOMIZATION_TRANSPORT_NODE_TESTS + SAVED_CUSTOMIZATION_TRANSPORT_UI_TESTS,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--") + SAVED_CUSTOMIZATION_TRANSPORT_NODE_TESTS,
    },
    "saved-customization-transport-routing": {
        "interpreter": "python", "automatic_sources": (), "automatic_coverage_sources": (),
        "sources": ("dev-tools/helpers/control_plane/catalog.py",
                    "dev-tools/helpers/tests/test_control_plane_saved_customization_transport.py"),
        "command": ("-m", "unittest", "discover", "-s", "dev-tools/helpers/tests", "-p",
                    "test_control_plane_saved_customization_transport.py"), "timeout": 120,
    },
    "asset-routing-compatibility-unit": {
        "interpreter": "python", "automatic_sources": (), "automatic_coverage_sources": (),
        "sources": ("dev-tools/helpers/control_plane/catalog.py", ASSET_WINDOW_PREPARATION_CONTROLLER,
                    DERIVED_AUTHORSHIP_ROUTING, SAVED_CUSTOMIZATION_VIEW_CONTROLLER,
                    "dev-tools/helpers/tests/test_control_plane_saved_customization_transport.py", SAVED_STUDIO_VIEW_CONTROLLER,
                    STUDIO_AUTHORSHIP_ROUTING),
        "command": ("-m", "unittest", ASSET_WINDOW_PREPARATION_CONTROLLER, DERIVED_AUTHORSHIP_ROUTING,
                    SAVED_CUSTOMIZATION_VIEW_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_saved_customization_transport.py",
                    SAVED_STUDIO_VIEW_CONTROLLER, STUDIO_AUTHORSHIP_ROUTING), "timeout": 120,
    },
    "saved-customization-transport-clients": {
        "companion_to": "saved-customization-transport-unit", "sources": SAVED_CUSTOMIZATION_TRANSPORT_SCOPE + SAVED_CUSTOMIZATION_TRANSPORT_NODE_TESTS + SAVED_CUSTOMIZATION_TRANSPORT_UI_TESTS,
        "command": ("dev-tools/helpers/run_vitest_checks.mjs", "--") + SAVED_CUSTOMIZATION_TRANSPORT_UI_TESTS,
    },
    "saved-customization-transport-types": {
        "companion_to": "saved-customization-transport-unit", "sources": SAVED_CUSTOMIZATION_TRANSPORT_SCOPE + SAVED_CUSTOMIZATION_TRANSPORT_NODE_TESTS + SAVED_CUSTOMIZATION_TRANSPORT_UI_TESTS,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2021,DOM,DOM.Iterable")
            + SAVED_CUSTOMIZATION_TRANSPORT_NODE_TESTS[:3] + SAVED_CUSTOMIZATION_TRANSPORT_CODE[6:8] + SAVED_CUSTOMIZATION_TRANSPORT_CODE[11:],
    },
    "saved-studio-view-unit": {
        "automatic_sources": SAVED_STUDIO_VIEW_CODE + SAVED_STUDIO_VIEW_TESTS[:2],
        "automatic_required_files": SAVED_STUDIO_VIEW_REQUIRED, "sources": SAVED_STUDIO_VIEW_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--") + SAVED_STUDIO_VIEW_TESTS,
    },
    "saved-studio-view-types": {
        "companion_to": "saved-studio-view-unit", "sources": SAVED_STUDIO_VIEW_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2021,DOM,DOM.Iterable")
            + SAVED_STUDIO_VIEW_CODE + SAVED_STUDIO_VIEW_TESTS[:2],
    },
    "saved-studio-view-routing": {
        "interpreter": "python", "automatic_sources": (), "automatic_coverage_sources": (),
        "sources": ("dev-tools/helpers/control_plane/catalog.py", SAVED_STUDIO_VIEW_CONTROLLER,
            "dev-tools/helpers/tests/test_control_plane_focused.py", "dev-tools/helpers/tests/test_control_plane_saved_customization_transport.py"),
        "command": ("-m", "unittest", SAVED_STUDIO_VIEW_CONTROLLER,
            "dev-tools/helpers/tests/test_control_plane_focused.py", "dev-tools/helpers/tests/test_control_plane_saved_customization_transport.py"),
        "timeout": 120,
    },
    "managed-native-asset-protocol-unit": {
        "sources": MANAGED_NATIVE_ASSET_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--") + MANAGED_NATIVE_ASSET_NODE_TESTS,
    },
    "managed-native-asset-ui": {
        "companion_to": "managed-native-asset-protocol-unit", "sources": MANAGED_NATIVE_ASSET_SCOPE,
        "command": ("dev-tools/helpers/run_vitest_checks.mjs", "--") + MANAGED_NATIVE_ASSET_UI_TESTS, "timeout": 180,
    },
    "managed-native-asset-types": {
        "companion_to": "managed-native-asset-protocol-unit", "sources": MANAGED_NATIVE_ASSET_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022",
            "--module", "esnext", "--moduleResolution", "bundler", "--esModuleInterop", "--jsx", "react-jsx",
            "--lib", "ES2024,DOM,DOM.Iterable", "--types", "node,vite/client") + MANAGED_NATIVE_ASSET_TYPED,
        "timeout": 180,
    },
    "managed-native-asset-server-build": {
        "companion_to": "managed-native-asset-protocol-unit", "sources": MANAGED_NATIVE_ASSET_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--build", "apps/server/tsconfig.json"), "timeout": 180,
    },
    "managed-native-asset-thin-build": {
        "companion_to": "managed-native-asset-protocol-unit", "sources": MANAGED_NATIVE_ASSET_SCOPE,
        "command": ("node_modules/vite/bin/vite.js", "build", "apps/thin-client", "--config", "apps/thin-client/vite.config.ts"), "timeout": 180,
    },
    "manual-asset-handoff-unit": {
        "sources": MANUAL_ASSET_HANDOFF_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--") + MANUAL_ASSET_HANDOFF_NODE_TESTS,
    },
    "manual-asset-handoff-types": {
        "companion_to": "manual-asset-handoff-unit", "sources": MANUAL_ASSET_HANDOFF_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022",
            "--module", "esnext", "--moduleResolution", "bundler", "--esModuleInterop", "--jsx", "react-jsx",
            "--lib", "ES2024,DOM,DOM.Iterable", "--types", "node,vite/client") + MANUAL_ASSET_HANDOFF_TYPED, "timeout": 180,
    },
    "manual-asset-handoff-thin-build": {
        "companion_to": "manual-asset-handoff-unit", "sources": MANUAL_ASSET_HANDOFF_SCOPE,
        "command": ("node_modules/vite/bin/vite.js", "build", "apps/thin-client", "--config", "apps/thin-client/vite.config.ts"), "timeout": 180,
    },
    "asset-native-activation-unit": {
        "sources": ASSET_NATIVE_ACTIVATION_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--") + ASSET_NATIVE_ACTIVATION_NODE_TESTS,
    },
    "asset-native-activation-sdk": {
        "companion_to": "asset-native-activation-unit", "sources": ASSET_NATIVE_ACTIVATION_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--") + ASSET_NATIVE_ACTIVATION_SDK_TESTS, "timeout": 180,
    },
    "asset-native-activation-types": {
        "companion_to": "asset-native-activation-unit", "sources": ASSET_NATIVE_ACTIVATION_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022",
            "--module", "esnext", "--moduleResolution", "bundler", "--esModuleInterop", "--jsx", "react-jsx",
            "--lib", "ES2024,DOM,DOM.Iterable", "--types", "node,vite/client") + ASSET_NATIVE_ACTIVATION_TYPED, "timeout": 180,
    },
    "asset-native-activation-mcp-types": {
        "companion_to": "asset-native-activation-unit", "sources": ASSET_NATIVE_ACTIVATION_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022",
            "--module", "NodeNext", "--moduleResolution", "NodeNext", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2022,DOM",
            "modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts",
            "modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts"), "timeout": 180,
    },
    "asset-native-activation-server-build": {
        "companion_to": "asset-native-activation-unit", "sources": ASSET_NATIVE_ACTIVATION_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--build", "apps/server/tsconfig.json"), "timeout": 180,
    },
    "asset-native-activation-thin-build": {
        "companion_to": "asset-native-activation-unit", "sources": ASSET_NATIVE_ACTIVATION_SCOPE,
        "command": ("node_modules/vite/bin/vite.js", "build", "apps/thin-client", "--config", "apps/thin-client/vite.config.ts"), "timeout": 180,
    },
    "native-asset-editor-unit": {
        "sources": NATIVE_ASSET_EDITOR_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--") + NATIVE_ASSET_EDITOR_NODE_TESTS,
    },
    "native-asset-editor-ui": {
        "companion_to": "native-asset-editor-unit", "sources": NATIVE_ASSET_EDITOR_SCOPE,
        "command": ("dev-tools/helpers/run_vitest_checks.mjs", "--") + NATIVE_ASSET_EDITOR_UI_TESTS,
    },
    "native-asset-editor-types": {
        "companion_to": "native-asset-editor-unit", "sources": NATIVE_ASSET_EDITOR_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2021,DOM,DOM.Iterable")
            + NATIVE_ASSET_EDITOR_CODE + NATIVE_ASSET_EDITOR_TYPED_TESTS + NATIVE_ASSET_EDITOR_UI_TESTS,
    },
    "native-asset-desktop-bridge-types": {
        "automatic_sources": NATIVE_ASSET_DESKTOP_BRIDGE_SOURCES,
        "automatic_required_files": NATIVE_ASSET_DESKTOP_BRIDGE_SOURCES + (
            "node_modules/typescript/bin/tsc", "apps/desktop/src/renderer/types/assets.d.ts", "apps/desktop/src/main/forge-env.d.ts"),
        "sources": NATIVE_ASSET_EDITOR_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022",
            "--module", "esnext", "--moduleResolution", "bundler", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2022,DOM,DOM.Iterable",
            "--types", "node,vite/client",
            "apps/desktop/src/renderer/App.tsx", "apps/desktop/src/preload/exposedApi.ts",
            "apps/desktop/src/renderer/types/assets.d.ts", "apps/desktop/src/main/forge-env.d.ts"),
    },
    "saved-customization-view-unit": {
        "automatic_sources": SAVED_CUSTOMIZATION_VIEW_CODE + SAVED_CUSTOMIZATION_VIEW_TESTS[:2],
        "automatic_required_files": SAVED_CUSTOMIZATION_VIEW_REQUIRED, "sources": SAVED_CUSTOMIZATION_VIEW_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--") + SAVED_CUSTOMIZATION_VIEW_TESTS,
    },
    "saved-customization-view-types": {
        "companion_to": "saved-customization-view-unit", "sources": SAVED_CUSTOMIZATION_VIEW_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM")
            + SAVED_CUSTOMIZATION_VIEW_TESTS,
    },
    "headless-asset-window-preparation-unit": {
        "automatic_sources": ASSET_WINDOW_PREPARATION_CODE + ASSET_WINDOW_PREPARATION_TESTS[:2] + (ASSET_WINDOW_CONTENTS_TEST,) + ASSET_WINDOW_DELIVERY_TESTS,
        "automatic_required_files": ASSET_WINDOW_PREPARATION_REQUIRED, "sources": ASSET_WINDOW_PREPARATION_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--") + ASSET_WINDOW_PREPARATION_TESTS,
    },
    "headless-asset-window-preparation-types": {
        "companion_to": "headless-asset-window-preparation-unit", "sources": ASSET_WINDOW_PREPARATION_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM,DOM.Iterable", "--jsx", "react-jsx")
            + ASSET_WINDOW_PREPARATION_TESTS[:2] + ASSET_WINDOW_CONTENTS_CODE + (ASSET_WINDOW_CONTENTS_TEST,)
            + ASSET_WINDOW_DELIVERY_CODE + ASSET_WINDOW_DELIVERY_TESTS,
    },
    "headless-model-record-presentation-unit": {
        "automatic_sources": MODEL_PRESENTATION_REQUIRED,
        "automatic_required_files": MODEL_PRESENTATION_REQUIRED,
        "sources": MODEL_PRESENTATION_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--")
            + (MODEL_PRESENTATION_REQUIRED[1], MODEL_PRESENTATION_REQUIRED[4], MODEL_PRESENTATION_REQUIRED[6])
            + MODEL_PRESENTATION_REQUIRED[-2:],
    },
    "headless-model-window-profile-unit": {
        "automatic_sources": MODEL_WINDOW_JOURNEY_REQUIRED,
        "automatic_required_files": MODEL_WINDOW_JOURNEY_REQUIRED,
        "sources": MODEL_WINDOW_JOURNEY_SCOPE,
        "command": ("--import", "tsx", "--test", "--", MODEL_WINDOW_JOURNEY_REQUIRED[3], MODEL_WINDOW_JOURNEY_REQUIRED[5], MODEL_WINDOW_JOURNEY_REQUIRED[-1]),
    },
    "headless-managed-model-window-unit": {
        "automatic_sources": MANAGED_MODEL_WINDOW_REQUIRED[:2],
        "automatic_required_files": MANAGED_MODEL_WINDOW_REQUIRED,
        "sources": MANAGED_MODEL_WINDOW_SCOPE,
        "command": ("--import", "tsx", "--test", "--", MANAGED_MODEL_WINDOW_REQUIRED[1], *MANAGED_MODEL_WINDOW_REQUIRED[-2:]),
    },
    "headless-asset-workflow-journey-unit": {
        "automatic_sources": ASSET_WORKFLOW_REQUIRED[:3],
        "automatic_required_files": ASSET_WORKFLOW_REQUIRED,
        "sources": ASSET_WORKFLOW_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--", ASSET_WORKFLOW_REQUIRED[2])
            + ASSET_WORKFLOW_REQUIRED[-2:],
    },
    "headless-asset-review-order-unit": {
        "automatic_sources": ASSET_REVIEW_ORDER_REQUIRED[:2] + ASSET_APPROVAL_PUBLICATION_REQUIRED,
        "automatic_required_files": ASSET_REVIEW_ORDER_REQUIRED + ASSET_APPROVAL_PUBLICATION_REQUIRED,
        "sources": ASSET_REVIEW_ORDER_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--") + ASSET_REVIEW_ORDER_REQUIRED[1:]
            + (ASSET_WORKFLOW_REQUIRED[2],) + ASSET_WORKFLOW_REQUIRED[-2:] + ASSET_APPROVAL_PUBLICATION_REQUIRED[1:],
    },
    "headless-owned-asset-artifacts-unit": {
        "automatic_sources": (),
        "automatic_required_files": (),
        "sources": ASSET_OWNED_ARTIFACT_SCOPE + ASSET_OWNED_ARTIFACT_TESTS,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--") + ASSET_OWNED_ARTIFACT_TESTS,
    },
    "headless-owned-asset-artifacts-types": {
        "companion_to": "headless-owned-asset-artifacts-unit", "sources": ASSET_OWNED_ARTIFACT_SCOPE + ASSET_OWNED_ARTIFACT_TESTS,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--allowJs",
            "--target", "ES2022", "--module", "ES2022", "--moduleResolution", "bundler", "--esModuleInterop",
            "--lib", "ES2024,DOM", "--jsx", "react-jsx") + ASSET_OWNED_ARTIFACT_CODE + ASSET_OWNED_ARTIFACT_TESTS[:2]
            + ASSET_OWNED_ARTIFACT_TESTS[-1:] + (ASSET_WORKFLOW_REQUIRED[1],),
    },
    "headless-system-lifecycle-public-unit": {
        "automatic_sources": SYSTEM_LIFECYCLE_PUBLIC_CODE + SYSTEM_LIFECYCLE_PUBLIC_NEW_TESTS,
        "automatic_coverage_sources": (SYSTEM_LIFECYCLE_PUBLIC_CODE[0], SYSTEM_LIFECYCLE_PUBLIC_CODE[3]) + SYSTEM_LIFECYCLE_PUBLIC_NEW_TESTS,
        "automatic_required_files": SYSTEM_LIFECYCLE_PUBLIC_REQUIRED, "sources": SYSTEM_LIFECYCLE_PUBLIC_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--") + SYSTEM_LIFECYCLE_PUBLIC_TESTS, "timeout": 180,
    },
    "headless-system-lifecycle-public-types": {
        "companion_to": "headless-system-lifecycle-public-unit", "sources": SYSTEM_LIFECYCLE_PUBLIC_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2021,DOM",
            *(name for name in SYSTEM_LIFECYCLE_PUBLIC_CODE if name.endswith(".ts")), *SYSTEM_LIFECYCLE_PUBLIC_NEW_TESTS), "timeout": 180,
    },
    "headless-system-lifecycle-public-mcp-types": {
        "companion_to": "headless-system-lifecycle-public-unit", "sources": SYSTEM_LIFECYCLE_PUBLIC_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022",
            "--module", "nodenext", "--moduleResolution", "nodenext", "--esModuleInterop", "--lib", "ES2022,DOM",
            *(name for name in SYSTEM_LIFECYCLE_PUBLIC_CODE if name.endswith(".mts"))), "timeout": 180,
    },
    "headless-system-lifecycle-public-server-build": {
        "companion_to": "headless-system-lifecycle-public-unit", "sources": SYSTEM_LIFECYCLE_PUBLIC_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "-p", "apps/server/tsconfig.json"), "timeout": 180,
    },
    "headless-system-design-public-unit": {
        "automatic_sources": SYSTEM_DESIGN_PUBLIC_CODE + SYSTEM_DESIGN_PUBLIC_NEW_TESTS + (SYSTEM_DESIGN_PUBLIC_CONTROLLER,),
        "automatic_coverage_sources": SYSTEM_DESIGN_PUBLIC_CODE + SYSTEM_DESIGN_PUBLIC_NEW_TESTS,
        "automatic_required_files": SYSTEM_DESIGN_PUBLIC_CODE + SYSTEM_DESIGN_PUBLIC_NEW_TESTS + (SYSTEM_DESIGN_PUBLIC_CONTROLLER,),
        "sources": SYSTEM_DESIGN_PUBLIC_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--") + SYSTEM_DESIGN_PUBLIC_TESTS, "timeout": 180,
    },
    "headless-system-design-public-types": {
        "companion_to": "headless-system-design-public-unit", "sources": SYSTEM_DESIGN_PUBLIC_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2024,DOM")
            + tuple(name for name in SYSTEM_DESIGN_PUBLIC_CODE if name.endswith(".ts")) + SYSTEM_DESIGN_PUBLIC_NEW_TESTS
            + ("modules/hosts/shared/composition/tests/headless-system-design-changes.unit.test.ts", "modules/contracts/headless/tests/headless-read-request.unit.test.ts",
                "dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts"), "timeout": 180,
    },
    "headless-system-design-public-mcp-types": {
        "companion_to": "headless-system-design-public-unit", "sources": SYSTEM_DESIGN_PUBLIC_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022",
            "--module", "nodenext", "--moduleResolution", "nodenext", "--esModuleInterop", "--lib", "ES2022,DOM")
            + tuple(name for name in SYSTEM_DESIGN_PUBLIC_CODE if name.endswith(".mts")), "timeout": 180,
    },
    "headless-system-design-public-server-build": {
        "companion_to": "headless-system-design-public-unit", "sources": SYSTEM_DESIGN_PUBLIC_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "-p", "apps/server/tsconfig.json"), "timeout": 180,
    },
    "headless-system-design-owner-unit": {
        "automatic_sources": SYSTEM_DESIGN_OWNER_CODE + SYSTEM_DESIGN_OWNER_TESTS[:1] + (SYSTEM_DESIGN_OWNER_CONTROLLER,),
        "automatic_coverage_sources": SYSTEM_DESIGN_OWNER_CODE + SYSTEM_DESIGN_OWNER_TESTS[:1],
        "automatic_required_files": SYSTEM_DESIGN_OWNER_REQUIRED + (SYSTEM_DESIGN_OWNER_CONTROLLER,), "sources": SYSTEM_DESIGN_OWNER_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--") + SYSTEM_DESIGN_OWNER_TESTS, "timeout": 180,
    },
    "headless-system-design-owner-types": {
        "companion_to": "headless-system-design-owner-unit", "sources": SYSTEM_DESIGN_OWNER_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2024,DOM")
            + SYSTEM_DESIGN_OWNER_CODE + SYSTEM_DESIGN_OWNER_TESTS[:1], "timeout": 180,
    },
    "headless-system-design-execution-unit": {
        "automatic_sources": SYSTEM_DESIGN_EXECUTION_CODE + SYSTEM_DESIGN_EXECUTION_NEW_TESTS + (SYSTEM_DESIGN_EXECUTION_FIXTURE, SYSTEM_DESIGN_EXECUTION_CONTROLLER),
        "automatic_coverage_sources": SYSTEM_DESIGN_EXECUTION_CODE + SYSTEM_DESIGN_EXECUTION_NEW_TESTS + (SYSTEM_DESIGN_EXECUTION_FIXTURE,),
        "automatic_required_files": SYSTEM_DESIGN_EXECUTION_REQUIRED + (SYSTEM_DESIGN_EXECUTION_CONTROLLER,), "sources": SYSTEM_DESIGN_EXECUTION_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--") + SYSTEM_DESIGN_EXECUTION_TESTS, "timeout": 180,
    },
    "headless-system-design-execution-types": {
        "companion_to": "headless-system-design-execution-unit", "sources": SYSTEM_DESIGN_EXECUTION_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022", "--jsx", "react-jsx",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2024,DOM")
            + SYSTEM_DESIGN_EXECUTION_CODE + SYSTEM_DESIGN_EXECUTION_NEW_TESTS, "timeout": 180,
    },
    "headless-system-design-preparation-unit": {
        "automatic_sources": SYSTEM_DESIGN_PREPARATION_CODE + SYSTEM_DESIGN_PREPARATION_TESTS[:2] + (SYSTEM_DESIGN_PREPARATION_FIXTURE,),
        "automatic_coverage_sources": SYSTEM_DESIGN_PREPARATION_CODE + SYSTEM_DESIGN_PREPARATION_TESTS[:2] + (SYSTEM_DESIGN_PREPARATION_FIXTURE,),
        "automatic_required_files": SYSTEM_DESIGN_PREPARATION_REQUIRED, "sources": SYSTEM_DESIGN_PREPARATION_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--") + SYSTEM_DESIGN_PREPARATION_TESTS, "timeout": 180,
    },
    "headless-system-design-preparation-types": {
        "companion_to": "headless-system-design-preparation-unit", "sources": SYSTEM_DESIGN_PREPARATION_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2022,DOM")
            + SYSTEM_DESIGN_PREPARATION_CODE + SYSTEM_DESIGN_PREPARATION_TESTS[:2], "timeout": 180,
    },
    "headless-system-lifecycle-inputs-unit": {
        "automatic_sources": SYSTEM_LIFECYCLE_INPUTS_CODE + SYSTEM_LIFECYCLE_INPUTS_TESTS[:2] + (SYSTEM_LIFECYCLE_INPUTS_CONTROLLER,),
        "automatic_coverage_sources": SYSTEM_LIFECYCLE_INPUTS_CODE + SYSTEM_LIFECYCLE_INPUTS_TESTS[:2],
        "automatic_required_files": SYSTEM_LIFECYCLE_INPUTS_REQUIRED + (SYSTEM_LIFECYCLE_INPUTS_CONTROLLER,), "sources": SYSTEM_LIFECYCLE_INPUTS_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--") + SYSTEM_LIFECYCLE_INPUTS_TESTS,
        "timeout": 180,
    },
    "headless-system-lifecycle-inputs-types": {
        "companion_to": "headless-system-lifecycle-inputs-unit", "sources": SYSTEM_LIFECYCLE_INPUTS_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2022,DOM")
            + SYSTEM_LIFECYCLE_INPUTS_CODE + SYSTEM_LIFECYCLE_INPUTS_TESTS[:2], "timeout": 180,
    },
    "headless-asset-workflow-control-unit": {
        "automatic_sources": (),
        "automatic_required_files": (ASSET_WORKFLOW_CONTROLLER,
            "dev-tools/helpers/tests/test_control_plane_focused.py", "dev-tools/helpers/tests/test_control_plane_managed_model_window.py"),
        "sources": ASSET_REVIEW_ORDER_SCOPE,
        "command": ("-m", "unittest", ASSET_WORKFLOW_CONTROLLER,
            "dev-tools/helpers/tests/test_control_plane_focused.py", "dev-tools/helpers/tests/test_control_plane_managed_model_window.py"),
        "interpreter": "python",
    },
    "headless-asset-review-order-types": {
        "companion_to": "headless-asset-review-order-unit", "sources": ASSET_REVIEW_ORDER_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--allowJs",
            "--target", "ES2022", "--module", "ES2022", "--moduleResolution", "bundler", "--esModuleInterop",
            "--lib", "ES2024,DOM", "--jsx", "react-jsx") + ASSET_REVIEW_ORDER_REQUIRED[:2] + ASSET_WORKFLOW_REQUIRED[:3]
            + ASSET_APPROVAL_PUBLICATION_REQUIRED,
    },
    "headless-asset-workflow-journey-types": {
        "companion_to": "headless-asset-workflow-journey-unit", "sources": ASSET_WORKFLOW_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2022,DOM",
            ASSET_WORKFLOW_REQUIRED[0], ASSET_WORKFLOW_REQUIRED[2]),
    },
    "headless-asset-workflow-runner-types": {
        "companion_to": "headless-asset-workflow-journey-unit", "sources": ASSET_WORKFLOW_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--allowJs",
            "--target", "ES2022", "--module", "ES2022", "--moduleResolution", "bundler", "--esModuleInterop",
            "--lib", "ES2022,DOM", "--jsx", "react-jsx") + ASSET_WORKFLOW_REQUIRED[:3],
    },
    "headless-managed-asset-workflow-journey": {
        "automatic_sources": (), "automatic_coverage_sources": (),
        "automatic_required_files": ASSET_WORKFLOW_REQUIRED, "sources": ASSET_WORKFLOW_SCOPE, "timeout": 900,
        "command": ("--import", "tsx", ASSET_WORKFLOW_REQUIRED[1]),
    },
    "headless-desktop-asset-workflow-profile-unit": {
        "automatic_sources": ASSET_DESKTOP_WORKFLOW_REQUIRED[:4],
        "automatic_required_files": ASSET_DESKTOP_WORKFLOW_REQUIRED, "sources": ASSET_DESKTOP_WORKFLOW_SCOPE,
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--",
            ASSET_DESKTOP_WORKFLOW_REQUIRED[3], ASSET_DESKTOP_WORKFLOW_REQUIRED[7]),
    },
    "headless-desktop-asset-workflow-profile-types": {
        "companion_to": "headless-desktop-asset-workflow-profile-unit", "sources": ASSET_DESKTOP_WORKFLOW_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--allowJs",
            "--target", "ES2022", "--module", "ES2022", "--moduleResolution", "bundler", "--esModuleInterop",
            "--lib", "ES2024,DOM", "--jsx", "react-jsx") + ASSET_DESKTOP_WORKFLOW_REQUIRED[:4],
    },
    "headless-desktop-asset-workflow-journey": {
        "automatic_sources": (), "automatic_coverage_sources": (),
        "automatic_required_files": ASSET_DESKTOP_WORKFLOW_REQUIRED, "sources": ASSET_DESKTOP_WORKFLOW_SCOPE,
        "timeout": 900, "command": ("--import", "tsx", ASSET_DESKTOP_WORKFLOW_REQUIRED[0]),
    },
    "headless-managed-model-window-journey": {
        "automatic_sources": MANAGED_MODEL_WINDOW_REQUIRED[:2],
        "automatic_required_files": MANAGED_MODEL_WINDOW_REQUIRED,
        "sources": MANAGED_MODEL_WINDOW_SCOPE, "timeout": 900,
        "command": ("--import", "tsx", MANAGED_MODEL_WINDOW_REQUIRED[0]),
    },
    "headless-model-window-profile-types": {
        "companion_to": "headless-model-window-profile-unit", "sources": MODEL_WINDOW_JOURNEY_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM")
            + MODEL_WINDOW_JOURNEY_REQUIRED[2:4],
    },
    "headless-model-window-desktop-journey": {
        "automatic_sources": MODEL_WINDOW_JOURNEY_REQUIRED,
        "automatic_required_files": MODEL_WINDOW_JOURNEY_REQUIRED,
        "sources": MODEL_WINDOW_JOURNEY_SCOPE, "timeout": 720,
        "command": ("--import", "tsx", MODEL_WINDOW_JOURNEY_REQUIRED[2]),
    },
    "headless-model-record-presentation-types": {
        "companion_to": "headless-model-record-presentation-unit", "sources": MODEL_PRESENTATION_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM,DOM.Iterable",
            "--jsx", "react-jsx") + (MODEL_PRESENTATION_REQUIRED[1], MODEL_PRESENTATION_REQUIRED[4],
                MODEL_PRESENTATION_REQUIRED[5], MODEL_PRESENTATION_REQUIRED[8]),
    },
    "managed-workflow-transport-types": {
        "companion_to": "managed-workflow-transport-unit", "sources": MANAGED_WORKFLOW_TRANSPORT_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM")
            + MANAGED_WORKFLOW_TRANSPORT_TESTS,
    },
    "managed-workflow-mcp-types": {
        "companion_to": "managed-workflow-transport-unit", "sources": MANAGED_WORKFLOW_TRANSPORT_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022",
            "--module", "nodenext", "--moduleResolution", "nodenext", "--esModuleInterop", "--lib", "ES2022,DOM")
            + MANAGED_WORKFLOW_TRANSPORT_REQUIRED[6:8],
    },
    "managed-workflow-read-types": {
        "companion_to": "managed-workflow-read-unit", "sources": MANAGED_WORKFLOW_READ_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM") + MANAGED_WORKFLOW_READ_REQUIRED[:2],
    },
    "managed-workflow-read-server-build": {
        "companion_to": "managed-workflow-read-unit", "sources": MANAGED_WORKFLOW_READ_SCOPE,
        "command": ("node_modules/typescript/bin/tsc", "-p", "apps/server/tsconfig.json"),
    },
    "headless-image-generation-owner-unit": {
        "automatic_sources": IMAGE_GENERATION_OWNER_REQUIRED[:2] + IMAGE_GENERATION_OWNER_REQUIRED[-2:] + (IMAGE_GENERATION_ADMISSION_PORT,) + IMAGE_CHECKPOINT_REQUIRED,
        "automatic_required_files": IMAGE_GENERATION_OWNER_SUPPORT,
        "sources": IMAGE_GENERATION_OWNER_SUPPORT + ("modules/application/README.md", "modules/adapters/README.md"),
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--")
            + IMAGE_GENERATION_OWNER_REQUIRED[1::2] + IMAGE_CHECKPOINT_REQUIRED[1::2],
    },
    "headless-image-generation-owner-types": {
        "companion_to": "headless-image-generation-owner-unit",
        "sources": IMAGE_GENERATION_OWNER_SUPPORT + ("modules/application/README.md", "modules/adapters/README.md"),
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM") + IMAGE_GENERATION_OWNER_SUPPORT,
    },
    "headless-training-host-review-types": {
        "companion_to": "headless-training-host-review-unit",
        "sources": TRAINING_HOST_REVIEW_SOURCES,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM") +
            TRAINING_HOST_REVIEW_CODE + TRAINING_HOST_REVIEW_TESTS,
    },
    "headless-training-host-review-server-build": {
        "companion_to": "headless-training-host-review-unit",
        "sources": TRAINING_HOST_REVIEW_SOURCES,
        "command": ("node_modules/typescript/bin/tsc", "-p", "apps/server/tsconfig.json"),
    },
    "headless-training-task-controls-unit": {
        "automatic_sources": (
            "modules/hosts/shared/composition/tests/headless-model-training-tasks.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-task.unit.test.ts",
        ),
        "automatic_required_files": (
            "modules/hosts/shared/composition/headlessModelTrainingTasks.ts",
            "modules/hosts/shared/composition/headlessModelTrainingExecution.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessTrainingPlanTaskStore.ts",
            "modules/application/use-cases/model/train-model.use-case.ts",
            "modules/contracts/headless/headless-model-training-task.ts",
            "modules/contracts/headless/index.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-tasks.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-execution.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-task.unit.test.ts",
        ),
        "sources": (
            "modules/hosts/shared/composition/headlessModelTrainingTasks.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-tasks.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-execution.unit.test.ts",
            "modules/contracts/headless/headless-model-training-task.ts",
            "modules/contracts/headless/tests/headless-model-training-task.unit.test.ts",
            "modules/contracts/headless/index.ts",
            "modules/hosts/README.md", "modules/contracts/README.md",
        ),
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--",
            "modules/hosts/shared/composition/tests/headless-model-training-tasks.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-execution.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-task.unit.test.ts"),
    },
    "headless-training-task-controls-types": {
        "companion_to": "headless-training-task-controls-unit",
        "sources": (
            "modules/hosts/shared/composition/headlessModelTrainingTasks.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-tasks.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-execution.unit.test.ts",
            "modules/contracts/headless/headless-model-training-task.ts",
            "modules/contracts/headless/tests/headless-model-training-task.unit.test.ts",
            "modules/contracts/headless/index.ts",
        ),
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM",
            "modules/hosts/shared/composition/headlessModelTrainingTasks.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-tasks.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-execution.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-task.unit.test.ts"),
    },
    "headless-training-io-retirement-unit": {
        "automatic_sources": TRAINING_IO_RETIREMENT_OWNER_SCOPE[:7] + (BOUNDED_LOCAL_MODEL_COPY,),
        "automatic_required_files": TRAINING_IO_RETIREMENT_OWNER_SCOPE[:7] + (BOUNDED_LOCAL_MODEL_COPY, BOUNDED_LOCAL_MODEL_COPY_PORT,
            "modules/adapters/storage/filesystem/artifact-store/verifiedPublicationStream.ts",
            "modules/adapters/filesystem-security/index.ts",
            "modules/adapters/storage/filesystem/artifact-store/tests/filesystem-artifact-storage.integration.test.ts",
            "modules/adapters/storage/filesystem/artifact-store/tests/context-result-byte-storage.integration.test.ts",
            "modules/adapters/storage/filesystem/artifact-store/tests/ingestion-file-byte-storage.integration.test.ts",
        ),
        "sources": TRAINING_IO_RETIREMENT_OWNER_SCOPE + (BOUNDED_LOCAL_MODEL_COPY, BOUNDED_LOCAL_MODEL_COPY_PORT, "modules/adapters/storage/filesystem/artifact-store/README.md"),
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--",
            "modules/adapters/storage/filesystem/artifact-store/tests/contained-stream-retirement.integration.test.ts",
            "modules/adapters/storage/filesystem/artifact-store/tests/training-result-file-byte-storage.integration.test.ts",
            "modules/adapters/storage/filesystem/artifact-store/tests/filesystem-artifact-storage.integration.test.ts",
            "modules/adapters/storage/filesystem/artifact-store/tests/context-result-byte-storage.integration.test.ts",
            "modules/adapters/storage/filesystem/artifact-store/tests/ingestion-file-byte-storage.integration.test.ts"),
    },
    "headless-training-io-retirement-types": {
        "companion_to": "headless-training-io-retirement-unit",
        "sources": TRAINING_IO_RETIREMENT_OWNER_SCOPE[:7] + (BOUNDED_LOCAL_MODEL_COPY, BOUNDED_LOCAL_MODEL_COPY_PORT),
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM",
            "modules/adapters/storage/filesystem/artifact-store/tests/contained-stream-retirement.integration.test.ts",
            "modules/adapters/storage/filesystem/artifact-store/tests/training-result-file-byte-storage.integration.test.ts",
            "modules/adapters/runtime/python/tests/original-training-output-receiver.integration.test.ts"),
    },
    "headless-training-runtime-unit": {
        "automatic_sources": (
            "modules/adapters/runtime/python/client/originalTrainingOutputReceiver.ts",
            "modules/adapters/runtime/python/tests/original-training-output-receiver.integration.test.ts",
            "modules/adapters/runtime/python/tests/approved-training-runtime-session.unit.test.ts",
            "modules/adapters/runtime/python/client/originalTrainingModelSource.ts",
            "modules/adapters/runtime/python/tests/original-training-model-source.unit.test.ts",
            "modules/adapters/runtime/python/supervisor/windowsOriginalWorkerLaunch.ts",
        ),
        "automatic_required_files": (
            "modules/adapters/runtime/python/client/originalTrainingOutputReceiver.ts",
            "modules/adapters/runtime/python/tests/original-training-output-receiver.integration.test.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeHttpClient.unit.test.ts",
            "modules/adapters/runtime/python/tests/pythonRuntimeHttpProtocol.unit.test.ts",
            "modules/adapters/storage/filesystem/artifact-store/createFilesystemTrainingResultFileByteStorageAdapter.ts",
            "modules/application/ports/model/training-result-file-byte-storage.port.ts",
            "modules/adapters/runtime/python/client/approvedTrainingTaskSession.ts",
            "modules/adapters/runtime/python/client/originalTrainingModelSource.ts",
            "modules/adapters/runtime/python/tests/original-training-model-source.unit.test.ts",
            "modules/adapters/runtime/python/client/createPythonRuntimeHttpClient.ts",
            "modules/adapters/runtime/python/createPythonRuntimePort.ts",
            "modules/adapters/runtime/python/tests/approved-training-runtime-session.unit.test.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeAdapterFoundation.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-task-session.unit.test.ts",
            "modules/adapters/runtime/python/supervisor/windowsOriginalWorkerLaunch.ts",
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
        ),
        "sources": (
            "modules/adapters/runtime/python/client/originalTrainingOutputReceiver.ts",
            "modules/adapters/runtime/python/tests/original-training-output-receiver.integration.test.ts",
            "modules/adapters/runtime/python/client/approvedTrainingTaskSession.ts",
            "modules/adapters/runtime/python/client/originalTrainingModelSource.ts",
            "modules/adapters/runtime/python/tests/original-training-model-source.unit.test.ts",
            "modules/adapters/runtime/python/client/createPythonRuntimeHttpClient.ts",
            "modules/adapters/runtime/python/createPythonRuntimePort.ts",
            "modules/adapters/runtime/python/tests/approved-training-runtime-session.unit.test.ts",
            "modules/adapters/runtime/python/supervisor/windowsOriginalWorkerLaunch.ts",
            "modules/adapters/runtime/python/README.md",
            "modules/adapters/runtime/python/worker/README.md",
        ),
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--",
            "modules/adapters/runtime/python/tests/original-training-output-receiver.integration.test.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeHttpClient.unit.test.ts",
            "modules/adapters/runtime/python/tests/pythonRuntimeHttpProtocol.unit.test.ts",
            "modules/adapters/runtime/python/tests/approved-training-runtime-session.unit.test.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeAdapterFoundation.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-task-session.unit.test.ts",
            "modules/adapters/runtime/python/tests/original-training-model-source.unit.test.ts"),
    },
    "headless-training-runtime-types": {
        "companion_to": "headless-training-runtime-unit",
        "sources": (
            "modules/adapters/runtime/python/client/originalTrainingOutputReceiver.ts",
            "modules/adapters/runtime/python/tests/original-training-output-receiver.integration.test.ts",
            "modules/adapters/runtime/python/client/approvedTrainingTaskSession.ts",
            "modules/adapters/runtime/python/client/originalTrainingModelSource.ts",
            "modules/adapters/runtime/python/tests/original-training-model-source.unit.test.ts",
            "modules/adapters/runtime/python/client/createPythonRuntimeHttpClient.ts",
            "modules/adapters/runtime/python/createPythonRuntimePort.ts",
            "modules/adapters/runtime/python/tests/approved-training-runtime-session.unit.test.ts",
            "modules/adapters/runtime/python/supervisor/windowsOriginalWorkerLaunch.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeSupervisor.unit.test.ts",
        ),
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM",
            "modules/adapters/runtime/python/tests/original-training-output-receiver.integration.test.ts",
            "modules/adapters/runtime/python/client/approvedTrainingTaskSession.ts",
            "modules/adapters/runtime/python/createPythonRuntimePort.ts",
            "modules/adapters/runtime/python/tests/approved-training-runtime-session.unit.test.ts",
            "modules/adapters/runtime/python/tests/original-training-model-source.unit.test.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeSupervisor.unit.test.ts"),
    },
    "headless-training-session-exit-ready-unit": {
        "interpreter": "python",
        "automatic_sources": (
            "modules/adapters/runtime/python/worker/tasks/original_training_session_exit.py",
            "modules/adapters/runtime/python/worker/tests/test_original_training_session_exit.py",
            "modules/adapters/runtime/python/worker/tasks/approved_local_training_session.py",
        ),
        "automatic_required_files": TRAINING_SESSION_EXIT_OWNER_SCOPE[:5] + (
            "modules/adapters/runtime/python/worker/tasks/original_training_files.py",
            "modules/adapters/runtime/python/worker/tasks/original_training_exit_barrier.py",
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/worker/tasks/original_training_output_delivery.py",
            "modules/adapters/runtime/python/worker/tasks/train_model.py",
            "modules/adapters/runtime/python/worker/models.py",
            "modules/adapters/runtime/python/worker/tests/fixtures/approved_training_staged_input.json",
            "modules/adapters/runtime/python/worker/tests/test_original_training_files.py",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
            "modules/adapters/runtime/python/worker/tests/fixtures/native_training_model_graph.json",
        ),
        "sources": TRAINING_SESSION_EXIT_OWNER_SCOPE,
        "command": ("-m", "unittest", "-v",
            "modules/adapters/runtime/python/worker/tests/test_original_training_session_exit.py",
            "modules/adapters/runtime/python/worker/tests/test_approved_local_training_session.py"),
    },
    "headless-training-runtime-worker-unit": {
        "interpreter": "python",
        "automatic_sources": (
            "modules/adapters/runtime/python/worker/tests/test_approved_local_training_session.py",
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/worker/tests/fixtures/approved_training_staged_input.json",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
            "modules/adapters/runtime/python/worker/tests/fixtures/native_training_model_graph.json",
        ),
        "automatic_required_files": (
            "modules/adapters/runtime/python/worker/tasks/approved_local_training_session.py",
            "modules/adapters/runtime/python/worker/app.py",
            "modules/adapters/runtime/python/worker/tests/test_approved_local_training_session.py",
            "dev-tools/helpers/run_focused_checks.py",
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/worker/tests/fixtures/approved_training_staged_input.json",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
            "modules/adapters/runtime/python/worker/tests/fixtures/native_training_model_graph.json",
        ),
        "sources": (
            "modules/adapters/runtime/python/worker/tasks/approved_local_training_session.py",
            "modules/adapters/runtime/python/worker/app.py",
            "modules/adapters/runtime/python/worker/tests/test_approved_local_training_session.py",
            "modules/adapters/runtime/python/worker/README.md",
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/worker/tests/fixtures/approved_training_staged_input.json",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
            "modules/adapters/runtime/python/worker/tests/fixtures/native_training_model_graph.json",
        ),
        "command": ("-B", "-m", "unittest", "-v",
            "modules/adapters/runtime/python/worker/tests/test_approved_local_training_session.py",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py"),
    },
    "headless-training-local-files-unit": {
        "automatic_sources": tuple(path for path in TRAINING_LOCAL_MODEL_CODE if not path.endswith("/index.ts")) + (
            "modules/application/use-cases/model/tests/headless-model-training-local-files.unit.test.ts",
            "modules/adapters/model/local/tests/local-training-model-files.unit.test.ts"),
        "automatic_required_files": TRAINING_LOCAL_MODEL_CODE + TRAINING_LOCAL_MODEL_TESTS,
        "sources": TRAINING_LOCAL_MODEL_CODE + TRAINING_LOCAL_MODEL_TESTS + (
            "modules/adapters/model/local/README.md", "modules/application/use-cases/README.md"),
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--", *TRAINING_LOCAL_MODEL_TESTS),
    },
    "headless-training-local-files-types": {
        "companion_to": "headless-training-local-files-unit",
        "sources": TRAINING_LOCAL_MODEL_CODE + TRAINING_LOCAL_MODEL_TESTS,
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck",
            "--target", "ES2021", "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop",
            "--jsx", "react-jsx", "--lib", "ES2021,DOM",
            "modules/application/use-cases/model/headless-model-training-local-files.use-case.ts",
            *TRAINING_LOCAL_MODEL_TESTS),
    },
    "headless-training-model-record-unit": {
        "automatic_sources": (
            "modules/application/use-cases/model/headless-model-training-model.use-case.ts",
            "modules/application/use-cases/model/tests/headless-model-training-model.unit.test.ts",
        ),
        "automatic_required_files": (
            "modules/application/use-cases/model/headless-model-training-model.use-case.ts",
            "modules/application/use-cases/model/tests/headless-model-training-model.unit.test.ts",
        ),
        "sources": (
            "modules/application/use-cases/model/headless-model-training-model.use-case.ts",
            "modules/application/use-cases/model/tests/headless-model-training-model.unit.test.ts",
            "modules/application/use-cases/README.md",
        ),
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--",
            "modules/application/use-cases/model/tests/headless-model-training-model.unit.test.ts"),
    },
    "headless-training-model-record-types": {
        "companion_to": "headless-training-model-record-unit",
        "sources": (
            "modules/application/use-cases/model/headless-model-training-model.use-case.ts",
            "modules/application/use-cases/model/tests/headless-model-training-model.unit.test.ts",
        ),
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck",
            "--target", "ES2021", "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop",
            "--jsx", "react-jsx", "--lib", "ES2021,DOM",
            "modules/application/use-cases/model/headless-model-training-model.use-case.ts",
            "modules/application/use-cases/model/tests/headless-model-training-model.unit.test.ts"),
    },
    "training-ui-evidence-unit": {
        "interpreter": "python",
        "automatic_sources": (
            "dev-tools/helpers/native-qualification/training_ui_evidence.py",
            "dev-tools/helpers/native-qualification/tests/test_training_ui_evidence.py",
        ),
        "automatic_required_files": (
            "dev-tools/helpers/native-qualification/training_ui_evidence.py",
            "dev-tools/helpers/native-qualification/training_package_evidence.py",
            "dev-tools/helpers/native-qualification/training_first_phase_evidence.py",
            "dev-tools/helpers/native-qualification/tests/test_training_ui_evidence.py",
            "dev-tools/helpers/native-qualification/tests/test_training_first_phase_evidence.py",
            "dev-tools/helpers/run_focused_checks.py",
        ),
        "sources": (
            "dev-tools/helpers/native-qualification/training_ui_evidence.py",
            "dev-tools/helpers/native-qualification/tests/test_training_ui_evidence.py",
            "dev-tools/helpers/native-qualification/README.md",
        ),
        "command": ("dev-tools/helpers/run_focused_checks.py", "--regression-test",
                    "dev-tools/helpers/native-qualification/tests/test_training_ui_evidence.py"),
    },
    "training-ui-retained-evidence": {
        "interpreter": "python",
        "automatic_sources": ("docs/operations/headless-local-training-ui-qualification.json",),
        "automatic_required_files": (
            "docs/operations/headless-local-training-ui-qualification.json",
            "dev-tools/helpers/native-qualification/training_ui_evidence.py",
            "dev-tools/helpers/native-qualification/training_package_evidence.py",
            "dev-tools/helpers/native-qualification/training_first_phase_evidence.py",
            "dev-tools/helpers/native-qualification/training_package_inputs.py",
            "dev-tools/helpers/native-qualification/owned_command_job.py",
        ),
        "sources": (
            "docs/operations/headless-local-training-ui-qualification.json",
            "dev-tools/helpers/native-qualification/training_ui_evidence.py",
        ),
        "command": ("dev-tools/helpers/native-qualification/training_ui_evidence.py",),
        "timeout": 180,
    },
    "training-package-evidence-unit": {
        "interpreter": "python",
        "automatic_sources": (
            "dev-tools/helpers/native-qualification/training_package_evidence.py",
            "dev-tools/helpers/native-qualification/tests/test_training_package_evidence.py",
        ),
        "automatic_required_files": (
            "dev-tools/helpers/native-qualification/training_package_evidence.py",
            "dev-tools/helpers/native-qualification/training_first_phase_evidence.py",
            "dev-tools/helpers/native-qualification/tests/test_training_package_evidence.py",
            "dev-tools/helpers/native-qualification/tests/test_training_first_phase_evidence.py",
            "dev-tools/helpers/run_focused_checks.py",
        ),
        "sources": (
            "dev-tools/helpers/native-qualification/training_package_evidence.py",
            "dev-tools/helpers/native-qualification/tests/test_training_package_evidence.py",
            "dev-tools/helpers/native-qualification/README.md",
        ),
        "command": ("dev-tools/helpers/run_focused_checks.py", "--regression-test",
                    "dev-tools/helpers/native-qualification/tests/test_training_package_evidence.py"),
    },
    "training-package-retained-evidence": {
        "interpreter": "python",
        "automatic_sources": ("docs/operations/headless-local-training-package-qualification.json",),
        "automatic_required_files": (
            "docs/operations/headless-local-training-package-qualification.json",
            "dev-tools/helpers/native-qualification/training_package_evidence.py",
            "dev-tools/helpers/native-qualification/training_first_phase_evidence.py",
            "dev-tools/helpers/native-qualification/training_package_inputs.py",
        ),
        "sources": (
            "docs/operations/headless-local-training-package-qualification.json",
            "dev-tools/helpers/native-qualification/training_package_evidence.py",
        ),
        "command": ("dev-tools/helpers/native-qualification/training_package_evidence.py",),
        "timeout": 180,
    },
    "training-first-phase-evidence-unit": {
        "interpreter": "python",
        "automatic_sources": (
            "dev-tools/helpers/native-qualification/training_first_phase_evidence.py",
            "dev-tools/helpers/native-qualification/tests/test_training_first_phase_evidence.py",
        ),
        "automatic_required_files": (
            "dev-tools/helpers/native-qualification/training_first_phase_evidence.py",
            "dev-tools/helpers/native-qualification/training_package_inputs.py",
            "dev-tools/helpers/native-qualification/tests/test_training_first_phase_evidence.py",
            "dev-tools/helpers/run_focused_checks.py",
        ),
        "sources": (
            "dev-tools/helpers/native-qualification/training_first_phase_evidence.py",
            "dev-tools/helpers/native-qualification/tests/test_training_first_phase_evidence.py",
            "dev-tools/helpers/native-qualification/README.md",
        ),
        "command": ("dev-tools/helpers/run_focused_checks.py", "--regression-test",
                    "dev-tools/helpers/native-qualification/tests/test_training_first_phase_evidence.py"),
    },
    "training-first-phase-retained-evidence": {
        "interpreter": "python",
        "automatic_sources": ("docs/operations/headless-local-training-input-qualification.json",),
        "automatic_required_files": (
            "docs/operations/headless-local-training-input-qualification.json",
            "dev-tools/helpers/native-qualification/training_first_phase_evidence.py",
            "dev-tools/helpers/native-qualification/training_package_inputs.py",
        ),
        "sources": (
            "docs/operations/headless-local-training-input-qualification.json",
            "dev-tools/helpers/native-qualification/training_first_phase_evidence.py",
        ),
        "command": ("dev-tools/helpers/native-qualification/training_first_phase_evidence.py",),
        "timeout": 120,
    },
    "training-package-inputs-unit": {
        "interpreter": "python",
        "automatic_sources": (
            "dev-tools/helpers/native-qualification/training_package_inputs.py",
            "dev-tools/helpers/native-qualification/tests/test_training_package_inputs.py",
        ),
        "automatic_required_files": (
            "dev-tools/helpers/native-qualification/training_package_inputs.py",
            "dev-tools/helpers/native-qualification/tests/test_training_package_inputs.py",
            "dev-tools/helpers/run_focused_checks.py",
        ),
        "sources": (
            "dev-tools/README.md", "dev-tools/helpers/native-qualification/README.md",
            "dev-tools/helpers/native-qualification/training_package_inputs.py",
            "dev-tools/helpers/native-qualification/tests/test_training_package_inputs.py",
        ),
        "command": ("dev-tools/helpers/run_focused_checks.py", "--regression-test",
            "dev-tools/helpers/native-qualification/tests/test_training_package_inputs.py"),
    },
    "training-local-loader-fixture-unit": {
        "interpreter": "python",
        "automatic_sources": (
            "dev-tools/scripts/qualification/visual-composer/training-qualification-worker.py",
            "dev-tools/scripts/qualification/tests/test_training_qualification_worker.py",
            "dev-tools/scripts/qualification/tests/training-request-producer.ts",
        ),
        "automatic_required_files": (
            "dev-tools/scripts/qualification/visual-composer/training-qualification-worker.py",
            "dev-tools/scripts/qualification/tests/test_training_qualification_worker.py",
            "dev-tools/scripts/qualification/tests/training-request-producer.ts",
            "dev-tools/helpers/run_focused_checks.py",
        ),
        "sources": (
            "dev-tools/README.md", "modules/adapters/runtime/python/worker/README.md",
            "dev-tools/scripts/qualification/visual-composer/training-qualification-worker.py",
            "dev-tools/scripts/qualification/tests/test_training_qualification_worker.py",
            "dev-tools/scripts/qualification/tests/training-request-producer.ts",
        ),
        "command": ("dev-tools/helpers/run_focused_checks.py", "--regression-test",
            "dev-tools/scripts/qualification/tests/test_training_qualification_worker.py"),
    },
    "model-training-image-worker-unit": {
        "interpreter": "python",
        "automatic_sources": (
            "modules/adapters/runtime/python/worker/tasks/train_model_multimodal.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_multimodal_task.py",
        ),
        "automatic_required_files": (
            "modules/adapters/runtime/python/worker/tasks/train_model_multimodal.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_multimodal_task.py",
            "dev-tools/helpers/run_focused_checks.py",
        ),
        "sources": (
            "modules/adapters/runtime/python/worker/README.md",
            "modules/adapters/runtime/python/worker/tasks/train_model_multimodal.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_multimodal_task.py",
        ),
        "command": ("dev-tools/helpers/run_focused_checks.py", "--regression-test",
            "modules/adapters/runtime/python/worker/tests/test_train_model_multimodal_task.py"),
    },
    "model-training-worker-unit": {
        "interpreter": "python",
        # The complete batch exceeded240s after new result-binding regressions.
        # This developer-check ceiling does not change model/runtime limits.
        "timeout": 600,
        "automatic_sources": (
            "modules/adapters/runtime/python/worker/tasks/train_model.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
        ),
        "automatic_required_files": (
            "modules/adapters/runtime/python/worker/tasks/train_model.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
            "dev-tools/helpers/run_focused_checks.py",
        ),
        "sources": (
            "modules/adapters/runtime/python/worker/README.md",
            "modules/adapters/runtime/python/worker/tasks/train_model.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
        ),
        "command": ("dev-tools/helpers/run_focused_checks.py", "--regression-test",
            "modules/adapters/runtime/python/worker/tests/test_train_model_task.py"),
    },
    "headless-training-result-validation-unit": {
        "interpreter": "python",
        "automatic_sources": (
            "modules/adapters/runtime/python/worker/tasks/model_validation.py",
            "modules/adapters/runtime/python/worker/tests/test_model_validation.py",
            "modules/adapters/runtime/python/worker/tasks/train_model.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
        ),
        "automatic_required_files": (
            "modules/adapters/runtime/python/worker/tasks/model_validation.py",
            "modules/adapters/runtime/python/worker/tests/test_model_validation.py",
            # Declared Native coverage must retain the original Native check
            # even when one of its inherited prerequisites is unavailable.
            "modules/adapters/runtime/python/worker/tasks/approved_local_training_session.py",
            "modules/adapters/runtime/python/worker/app.py",
            "modules/adapters/runtime/python/worker/tests/test_approved_local_training_session.py",
            "modules/adapters/runtime/python/worker/tasks/train_model.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
            "modules/adapters/runtime/python/worker/tests/fixtures/approved_training_staged_input.json",
            "modules/adapters/runtime/python/worker/tests/fixtures/native_training_model_graph.json",
            "dev-tools/helpers/run_focused_checks.py",
        ),
        "sources": (
            "modules/adapters/runtime/python/README.md",
            "modules/adapters/runtime/python/worker/README.md",
            "modules/adapters/runtime/python/worker/tasks/model_validation.py",
            "modules/adapters/runtime/python/worker/tests/test_model_validation.py",
            "modules/adapters/runtime/python/worker/tasks/train_model.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
        ),
        "command": ("dev-tools/helpers/run_focused_checks.py", "--regression-test",
            "modules/adapters/runtime/python/worker/tests/test_model_validation.py"),
    },
    "headless-training-output-retirement-unit": {
        "interpreter": "python",
        "automatic_sources": (
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
            "modules/adapters/runtime/python/worker/tests/test_original_training_output_retirement.py",
        ),
        "automatic_required_files": (
            "modules/adapters/runtime/python/worker/tasks/approved_local_training_session.py",
            "modules/adapters/runtime/python/worker/app.py",
            "modules/adapters/runtime/python/worker/tests/test_approved_local_training_session.py",
            "dev-tools/helpers/run_focused_checks.py",
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/worker/tests/fixtures/approved_training_staged_input.json",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
            "modules/adapters/runtime/python/worker/tests/fixtures/native_training_model_graph.json",
            "modules/adapters/runtime/python/worker/tests/test_original_training_output_retirement.py",
        ),
        "sources": TRAINING_OUTPUT_RETIREMENT_OWNER_SCOPE[:3] + (
            "modules/adapters/runtime/python/README.md",
            "modules/adapters/runtime/python/worker/README.md",
        ),
        "command": ("dev-tools/helpers/run_focused_checks.py", "--regression-test",
            "modules/adapters/runtime/python/worker/tests/test_original_training_output_retirement.py"),
    },
    "headless-protected-training-workflow-unit": {
        "interpreter": "python",
        "timeout": 270,
        "automatic_sources": (
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/worker/tasks/train_model.py",
            "modules/adapters/runtime/python/worker/tasks/model_validation.py",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
            "modules/adapters/runtime/python/worker/tests/test_protected_training_workflow.py",
        ),
        "automatic_required_files": (
            "modules/adapters/runtime/python/worker/tasks/approved_local_training_session.py",
            "modules/adapters/runtime/python/worker/app.py",
            "modules/adapters/runtime/python/worker/tests/test_approved_local_training_session.py",
            "dev-tools/helpers/run_focused_checks.py",
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/worker/tests/fixtures/approved_training_staged_input.json",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
            "modules/adapters/runtime/python/worker/tests/fixtures/native_training_model_graph.json",
            "modules/adapters/runtime/python/worker/tasks/train_model.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
            "modules/adapters/runtime/python/worker/tasks/train_model_multimodal.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_multimodal_task.py",
            "modules/adapters/runtime/python/worker/tasks/model_validation.py",
            "modules/adapters/runtime/python/worker/tests/test_model_validation.py",
            "modules/adapters/runtime/python/worker/tests/test_protected_training_workflow.py",
        ),
        "sources": (
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/worker/tasks/train_model.py",
            "modules/adapters/runtime/python/worker/tests/test_protected_training_workflow.py",
            "modules/adapters/runtime/python/worker/tasks/model_validation.py",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
            "modules/adapters/runtime/python/README.md",
            "modules/adapters/runtime/python/worker/README.md",
        ),
        "command": ("dev-tools/helpers/run_focused_checks.py", "--regression-test",
            "modules/adapters/runtime/python/worker/tests/test_protected_training_workflow.py"),
    },
    "headless-original-training-files-unit": {
        "interpreter": "python",
        "timeout": 120,
        "automatic_sources": (
            "modules/adapters/runtime/python/worker/tasks/original_training_files.py",
            "modules/adapters/runtime/python/worker/tests/test_original_training_files.py",
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
            "modules/adapters/runtime/python/worker/tasks/train_model.py",
            "modules/adapters/runtime/python/worker/tasks/model_validation.py",
        ),
        "automatic_required_files": (
            "modules/adapters/runtime/python/worker/tasks/original_training_files.py",
            "modules/adapters/runtime/python/worker/tests/test_original_training_files.py",
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
            "modules/adapters/runtime/python/worker/tests/fixtures/approved_training_staged_input.json",
            "modules/adapters/runtime/python/worker/tests/fixtures/native_training_model_graph.json",
            "modules/adapters/runtime/python/worker/models.py",
            "modules/adapters/runtime/python/worker/tasks/train_model.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
            "modules/adapters/runtime/python/worker/tasks/train_model_multimodal.py",
            "modules/adapters/runtime/python/worker/tasks/model_serialization.py",
            "modules/adapters/runtime/python/worker/tasks/model_validation.py",
            "modules/adapters/runtime/python/worker/tasks/__init__.py",
            "dev-tools/helpers/run_focused_checks.py",
            "dev-tools/helpers/requirements-tests.txt",
            "dev-tools/config/pytest-focused.ini",
        ),
        "sources": (
            "modules/adapters/runtime/python/worker/tasks/original_training_files.py",
            "modules/adapters/runtime/python/worker/tests/test_original_training_files.py",
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
            "modules/adapters/runtime/python/worker/tasks/train_model.py",
            "modules/adapters/runtime/python/worker/tasks/model_validation.py",
            "modules/adapters/runtime/python/README.md",
            "modules/adapters/runtime/python/worker/README.md",
        ),
        "command": ("dev-tools/helpers/run_focused_checks.py", "--regression-test",
            "modules/adapters/runtime/python/worker/tests/test_original_training_files.py"),
    },
    "headless-training-exit-barrier-unit": {
        "interpreter": "python", "timeout": 120,
        "automatic_sources": (
            "modules/adapters/runtime/python/worker/tasks/original_training_exit_barrier.py",
            "modules/adapters/runtime/python/worker/tests/test_original_training_exit_barrier.py",
            "modules/adapters/runtime/python/worker/tasks/original_training_files.py",
        ),
        "automatic_required_files": (
            "modules/adapters/runtime/python/worker/tasks/original_training_exit_barrier.py",
            "modules/adapters/runtime/python/worker/tests/test_original_training_exit_barrier.py",
            "modules/adapters/runtime/python/worker/tasks/original_training_files.py",
            "modules/adapters/runtime/python/worker/tests/test_original_training_files.py",
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
            "modules/adapters/runtime/python/worker/tests/fixtures/approved_training_staged_input.json",
            "modules/adapters/runtime/python/worker/tests/fixtures/native_training_model_graph.json",
            "modules/adapters/runtime/python/worker/tasks/train_model.py",
            "modules/adapters/runtime/python/worker/tasks/model_serialization.py",
            "modules/adapters/runtime/python/worker/models.py",
            "modules/adapters/runtime/python/worker/tasks/__init__.py",
            "dev-tools/helpers/run_focused_checks.py", "dev-tools/helpers/requirements-tests.txt",
            "dev-tools/config/pytest-focused.ini",
            "modules/adapters/runtime/python/worker/tasks/original_training_output_delivery.py",
        ),
        "sources": (
            "modules/adapters/runtime/python/worker/tasks/original_training_exit_barrier.py",
            "modules/adapters/runtime/python/worker/tests/test_original_training_exit_barrier.py",
            "modules/adapters/runtime/python/worker/tasks/original_training_files.py",
        ),
        "command": ("dev-tools/helpers/run_focused_checks.py", "--regression-test",
            "modules/adapters/runtime/python/worker/tests/test_original_training_exit_barrier.py"),
    },
    "headless-training-output-delivery-unit": {
        "interpreter": "python",
        "timeout": 300,
        "automatic_sources": (
            "modules/adapters/runtime/python/worker/tasks/original_training_output_delivery.py",
            "modules/adapters/runtime/python/worker/tests/test_original_training_output_delivery.py",
            "modules/adapters/runtime/python/worker/tasks/original_training_files.py",
            "modules/adapters/runtime/python/worker/tasks/train_model.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
            "modules/adapters/runtime/python/worker/tests/test_original_training_files.py",
        ),
        "automatic_required_files": (
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/worker/tasks/train_model.py",
            "modules/adapters/runtime/python/worker/tasks/model_serialization.py",
            "modules/adapters/runtime/python/worker/tasks/model_validation.py",
            "modules/adapters/runtime/python/worker/tasks/train_model_multimodal.py",
            "modules/adapters/runtime/python/worker/tasks/original_training_files.py",
            "modules/adapters/runtime/python/worker/tasks/original_training_output_delivery.py",
            "modules/adapters/runtime/python/worker/tests/test_original_training_output_delivery.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
            "modules/adapters/runtime/python/worker/tests/test_protected_training_workflow.py",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
            "modules/adapters/runtime/python/worker/tests/fixtures/approved_training_staged_input.json",
            "modules/adapters/runtime/python/worker/tests/fixtures/native_training_model_graph.json",
            "dev-tools/helpers/run_focused_checks.py",
            "dev-tools/helpers/requirements-tests.txt",
            "dev-tools/config/pytest-focused.ini",
        ),
        "sources": (
            "modules/adapters/runtime/python/worker/tasks/original_training_output_delivery.py",
            "modules/adapters/runtime/python/worker/tests/test_original_training_output_delivery.py",
            "modules/adapters/runtime/python/worker/tasks/original_training_files.py",
            "modules/adapters/runtime/python/worker/tasks/train_model.py",
            "modules/adapters/runtime/python/worker/tests/test_train_model_task.py",
            "modules/adapters/runtime/python/worker/tests/test_original_training_files.py",
            "modules/adapters/runtime/python/README.md",
            "modules/adapters/runtime/python/worker/README.md",
        ),
        "command": ("dev-tools/helpers/run_focused_checks.py", "--regression-test",
            "modules/adapters/runtime/python/worker/tests/test_original_training_output_delivery.py"),
    },
    "headless-training-output-channel-unit": {
        "interpreter": "python",
        "timeout": 300,
        "automatic_sources": (
            "modules/adapters/runtime/python/worker/tasks/approved_local_training_session.py",
            "modules/adapters/runtime/python/worker/app.py",
            "modules/adapters/runtime/python/worker/tests/test_original_training_output_channel.py",
            "modules/adapters/runtime/python/worker/tasks/original_training_output_delivery.py",
        ),
        "automatic_required_files": (
            "modules/adapters/runtime/python/worker/app.py",
            "modules/adapters/runtime/python/worker/models.py",
            "modules/adapters/runtime/python/worker/tasks/approved_local_training_session.py",
            "modules/adapters/runtime/python/worker/tasks/original_training_output_delivery.py",
            "modules/adapters/runtime/python/worker/tests/test_original_training_output_channel.py",
            "modules/adapters/runtime/python/worker/tests/test_approved_local_training_session.py",
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/worker/tests/test_native_training_model_graph.py",
            "modules/adapters/runtime/python/worker/tests/fixtures/native_training_model_graph.json",
            "modules/adapters/runtime/python/worker/tests/fixtures/approved_training_staged_input.json",
            "modules/adapters/runtime/python/worker/tasks/train_model.py",
            "modules/adapters/runtime/python/worker/tasks/model_serialization.py",
            "modules/adapters/runtime/python/worker/tasks/model_validation.py",
            "dev-tools/helpers/run_focused_checks.py",
            "dev-tools/helpers/requirements-tests.txt",
            "dev-tools/config/pytest-focused.ini",
        ),
        "sources": (
            "modules/adapters/runtime/python/worker/tasks/approved_local_training_session.py",
            "modules/adapters/runtime/python/worker/app.py",
            "modules/adapters/runtime/python/worker/tests/test_original_training_output_channel.py",
            "modules/adapters/runtime/python/worker/tasks/original_training_output_delivery.py",
            "modules/adapters/runtime/python/README.md",
            "modules/adapters/runtime/python/worker/README.md",
        ),
        "command": ("dev-tools/helpers/run_focused_checks.py", "--regression-test",
            "modules/adapters/runtime/python/worker/tests/test_original_training_output_channel.py"),
    },
    "headless-approved-training-owner-unit": {
        "automatic_sources": (
            "modules/application/ports/model/approved-local-model-training.port.ts",
            "modules/application/use-cases/model/train-model.use-case.ts",
            "modules/application/use-cases/model/tests/headless-approved-training-owner.unit.test.ts",
            "modules/adapters/runtime/python/worker/tests/fixtures/approved_training_staged_input.json",
        ),
        "automatic_required_files": (
            "modules/application/ports/model/approved-local-model-training.port.ts",
            "modules/application/use-cases/model/train-model.use-case.ts",
            "modules/application/use-cases/model/tests/headless-approved-training-owner.unit.test.ts",
            "modules/adapters/runtime/python/worker/tests/fixtures/approved_training_staged_input.json",
        ),
        "sources": (
            "modules/application/ports/model/approved-local-model-training.port.ts",
            "modules/application/ports/model/index.ts",
            "modules/application/README.md",
            "modules/application/use-cases/README.md",
            "modules/application/use-cases/model/train-model.use-case.ts",
            "modules/application/use-cases/model/tests/headless-approved-training-owner.unit.test.ts",
            "modules/adapters/runtime/python/worker/tests/fixtures/approved_training_staged_input.json",
        ),
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--",
            "modules/application/use-cases/model/tests/headless-approved-training-owner.unit.test.ts"),
    },
    "headless-approved-training-owner-types": {
        "companion_to": "headless-approved-training-owner-unit",
        "sources": (
            "modules/application/ports/model/approved-local-model-training.port.ts",
            "modules/application/ports/model/index.ts",
            "modules/application/use-cases/model/train-model.use-case.ts",
            "modules/application/use-cases/model/tests/headless-approved-training-owner.unit.test.ts",
            "modules/adapters/runtime/python/worker/tests/fixtures/approved_training_staged_input.json",
        ),
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM",
            "modules/application/use-cases/model/train-model.use-case.ts",
            "modules/application/use-cases/model/tests/headless-approved-training-owner.unit.test.ts"),
    },
    "model-training-lifecycle-unit": {
        "automatic_sources": (
            "modules/application/use-cases/model/train-model.use-case.ts",
            "modules/application/use-cases/tests/train-model.use-case.unit.test.ts",
        ),
        "automatic_required_files": (
            "modules/application/use-cases/model/train-model.use-case.ts",
            "modules/application/use-cases/tests/train-model.use-case.unit.test.ts",
        ),
        "sources": (
            "modules/application/use-cases/README.md",
            "modules/application/use-cases/model/train-model.use-case.ts",
            "modules/application/use-cases/tests/train-model.use-case.unit.test.ts",
        ),
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--",
            "modules/application/use-cases/tests/train-model.use-case.unit.test.ts"),
    },
    "model-training-lifecycle-types": {
        "companion_to": "model-training-lifecycle-unit",
        "sources": (
            "modules/application/use-cases/model/train-model.use-case.ts",
            "modules/application/use-cases/tests/train-model.use-case.unit.test.ts",
        ),
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM",
            "modules/application/use-cases/model/train-model.use-case.ts"),
    },
    "headless-model-manifest-worker": {
        "interpreter": "python",
        "automatic_sources": (
            "modules/adapters/runtime/python/client/modelDownloadManifest.ts",
            "modules/adapters/runtime/python/tests/model-download-manifest.unit.test.ts",
            "modules/adapters/runtime/python/client/modelSourceRecipient.ts",
            "modules/adapters/runtime/python/client/modelSourceTaskSession.ts",
            "modules/adapters/runtime/python/client/modelSourceAcquisition.ts",
            "modules/application/ports/model/approved-model-source-download.port.ts",
            "modules/adapters/runtime/python/client/modelSourceIdentity.ts",
            "modules/adapters/runtime/python/tests/model-source-recipient.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-task-session.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-acquisition.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-identity-client.unit.test.ts",
            "modules/adapters/runtime/python/worker/tasks/model_download_manifest.py",
            "modules/adapters/runtime/python/worker/tests/test_model_download_manifest.py",
            "modules/adapters/runtime/python/worker/tasks/model_source_transport.py",
            "modules/adapters/runtime/python/worker/tests/test_model_source_transport.py",
            "modules/adapters/runtime/python/worker/tasks/model_source_staging.py",
            "modules/adapters/runtime/python/worker/tests/test_model_source_staging.py",
            "modules/adapters/runtime/python/worker/tasks/model_source_handoff.py",
            "modules/adapters/runtime/python/worker/tests/test_model_source_handoff.py",
            "modules/adapters/runtime/python/worker/tasks/model_source_task.py",
            "modules/adapters/runtime/python/worker/tests/test_model_source_task.py",
            "modules/adapters/runtime/python/worker/tasks/model_source_identity.py",
            "modules/adapters/runtime/python/worker/tests/test_model_source_identity.py",
            "modules/adapters/runtime/python/worker/tests/model_source_identity_fixture.py",
        ),
        "sources": (
            "modules/application/ports/runtime/python-runtime.port.ts",
            "modules/application/ports/model/model-download-completion.port.ts",
            "modules/adapters/runtime/python/client/modelDownloadManifest.ts",
            "modules/adapters/runtime/python/client/createPythonRuntimeHttpClient.ts",
            "modules/adapters/runtime/python/tests/model-download-manifest.unit.test.ts",
            "modules/adapters/runtime/python/client/modelSourceRecipient.ts",
            "modules/adapters/runtime/python/client/modelSourceTaskSession.ts",
            "modules/adapters/runtime/python/client/modelSourceAcquisition.ts",
            "modules/application/ports/model/approved-model-source-download.port.ts",
            "modules/adapters/runtime/python/client/modelSourceIdentity.ts",
            "modules/adapters/runtime/python/tests/model-source-recipient.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-task-session.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-acquisition.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-identity-client.unit.test.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeHttpClient.unit.test.ts",
            "modules/adapters/runtime/python/worker/models.py",
            "modules/adapters/runtime/python/worker/app.py",
            "modules/adapters/runtime/python/worker/tasks/local_text_generation.py",
            "modules/adapters/runtime/python/worker/tasks/model_download_manifest.py",
            "modules/adapters/runtime/python/worker/tests/test_model_download_manifest.py",
            "modules/adapters/runtime/python/worker/tasks/model_source_transport.py",
            "modules/adapters/runtime/python/worker/tests/test_model_source_transport.py",
            "modules/adapters/runtime/python/worker/tasks/model_source_staging.py",
            "modules/adapters/runtime/python/worker/tests/test_model_source_staging.py",
            "modules/adapters/runtime/python/worker/tasks/model_source_handoff.py",
            "modules/adapters/runtime/python/worker/tests/test_model_source_handoff.py",
            "modules/adapters/runtime/python/worker/tasks/model_source_task.py",
            "modules/adapters/runtime/python/worker/tests/test_model_source_task.py",
            "modules/adapters/runtime/python/worker/tasks/model_source_identity.py",
            "modules/adapters/runtime/python/worker/tests/test_model_source_identity.py",
            "modules/adapters/runtime/python/worker/tests/model_source_identity_fixture.py",
            "modules/adapters/runtime/python/worker/tests/test_task_lifecycle.py",
            "modules/adapters/runtime/python/worker/tests/test_worker_app.py",
            "modules/adapters/runtime/python/README.md",
            "modules/adapters/runtime/python/worker/README.md",
        ),
        "command": ("-m", "unittest", "-v",
            "modules.adapters.runtime.python.worker.tests.test_model_download_manifest.ModelDownloadManifestTests",
            "modules.adapters.runtime.python.worker.tests.test_model_source_transport.ModelSourceTransportTests",
            "modules.adapters.runtime.python.worker.tests.test_model_source_staging.ModelSourceStagingTests",
            "modules.adapters.runtime.python.worker.tests.test_model_source_handoff.ModelSourceHandoffTests",
            "modules.adapters.runtime.python.worker.tests.test_model_source_task.ModelSourceTaskTests",
            "modules.adapters.runtime.python.worker.tests.test_model_source_identity.ModelSourceIdentityTests",
            "modules.adapters.runtime.python.worker.tests.test_task_lifecycle.TaskLifecycleTests",
            "modules.adapters.runtime.python.worker.tests.test_worker_app.WorkerAppTests.test_unload_fences_new_admission_and_releases_after_confirmed_completion",
            "modules.adapters.runtime.python.worker.tests.test_worker_app.WorkerAppTests.test_unload_failure_retains_safe_pending_response_and_releases_admission_fence",
            "modules.adapters.runtime.python.worker.tests.test_worker_app.WorkerAppTests.test_queued_and_running_tasks_block_unload_before_model_graph_changes",
            "modules.adapters.runtime.python.worker.tests.test_worker_app.WorkerAppTests.test_model_download_success_emits_lifecycle_logs",
            "modules.adapters.runtime.python.worker.tests.test_worker_app.WorkerAppTests.test_model_download_failure_returns_structured_json_response",
            "modules.adapters.runtime.python.worker.tests.test_worker_app.WorkerAppTests.test_model_download_interruption_returns_safe_retryable_response",
            "modules.adapters.runtime.python.worker.tests.test_worker_app.WorkerAppTests.test_async_model_download_task_returns_download_result",
            "modules.adapters.runtime.python.worker.tests.test_worker_app.WorkerAppTests.test_async_model_download_task_updates_progress",
            "modules.adapters.runtime.python.worker.tests.test_worker_app.WorkerAppTests.test_async_model_download_failure_preserves_retryable_safe_error"),
    },
    "headless-training-execution-unit": {
        "automatic_sources": (
            "modules/hosts/shared/composition/tests/headless-model-training-execution.unit.test.ts",
        ),
        "automatic_required_files": (
            "modules/hosts/shared/composition/headlessModelTrainingExecution.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-execution.unit.test.ts",
            "modules/contracts/headless/headless-plan-step-wire.ts",
            "modules/contracts/headless/tests/headless-model-step-execution.unit.test.ts",
            "modules/application/use-cases/model/train-model.use-case.ts",
            "modules/application/use-cases/model/tests/headless-approved-training-owner.unit.test.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-training-plan-step.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-download-execution.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/structured-headless-local-file-plan-step-store.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/headless-reviewed-dataset-hosts.integration.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-execution.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-result-execution.unit.test.ts",
            "modules/application/use-cases/model/headless-model-training-dataset.use-case.ts",
            "modules/application/use-cases/model/headless-model-training-model.use-case.ts",
            "modules/adapters/persistence/system-builder/headlessModelTrainingReviewBindings.ts",
        ),
        "sources": (
            TRAINING_SHARED_FIXTURE,
            "modules/hosts/shared/composition/headlessModelTrainingExecution.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-execution.unit.test.ts",
            "modules/contracts/headless/headless-plan-step-wire.ts",
            "modules/contracts/headless/tests/headless-model-step-execution.unit.test.ts",
            "modules/hosts/README.md",
        ),
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--",
            "modules/hosts/shared/composition/tests/headless-model-training-execution.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-step-execution.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-approved-training-owner.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-training-plan-step.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-download-execution.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/structured-headless-local-file-plan-step-store.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/headless-reviewed-dataset-hosts.integration.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-execution.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-result-execution.unit.test.ts"),
    },
    "headless-training-execution-types": {
        "companion_to": "headless-training-execution-unit",
        "sources": (
            TRAINING_SHARED_FIXTURE,
            "modules/hosts/shared/composition/headlessModelTrainingExecution.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-execution.unit.test.ts",
            "modules/contracts/headless/headless-plan-step-wire.ts",
            "modules/contracts/headless/tests/headless-model-step-execution.unit.test.ts",
        ),
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM",
            "modules/hosts/shared/composition/headlessModelTrainingExecution.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-execution.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-step-execution.unit.test.ts"),
    },
    "headless-training-step-unit": {
        "automatic_sources": (
            "modules/adapters/persistence/system-builder/tests/structured-headless-training-plan-step.unit.test.ts",
        ),
        "automatic_required_files": (
            "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts",
            "modules/adapters/persistence/system-builder/headlessModelTrainingReviewBindings.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessTrainingPlanTaskStore.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-training-plan-step.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-download-execution.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/structured-headless-local-file-plan-step-store.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/headless-reviewed-dataset-hosts.integration.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-execution.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-result-execution.unit.test.ts",
        ),
        "sources": (
            "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-training-plan-step.unit.test.ts",
            "modules/adapters/persistence/system-builder/README.md",
        ),
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--test-concurrency=1", "--",
            "modules/adapters/persistence/system-builder/tests/structured-headless-training-plan-step.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-download-execution.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/structured-headless-local-file-plan-step-store.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/headless-reviewed-dataset-hosts.integration.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-execution.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-result-execution.unit.test.ts"),
    },
    "headless-training-step-types": {
        "companion_to": "headless-training-step-unit",
        "sources": (
            "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-training-plan-step.unit.test.ts",
        ),
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--lib", "ES2021,DOM",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-training-plan-step.unit.test.ts"),
    },
    "headless-training-task-ledger-unit": {
        "automatic_sources": (
            "modules/adapters/persistence/system-builder/createStructuredHeadlessTrainingPlanTaskStore.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-training-plan-task-store.unit.test.ts",
        ),
        "automatic_required_files": (
            "modules/adapters/persistence/system-builder/createStructuredHeadlessTrainingPlanTaskStore.ts",
            "modules/adapters/persistence/system-builder/headlessModelTrainingReviewBindings.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-training-plan-task-store.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-plan-task-store.unit.test.ts",
        ),
        "sources": (
            "modules/adapters/persistence/system-builder/createStructuredHeadlessTrainingPlanTaskStore.ts",
            "modules/adapters/persistence/system-builder/headlessModelTrainingReviewBindings.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-training-plan-task-store.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-plan-task-store.unit.test.ts",
            "modules/adapters/persistence/system-builder/README.md",
        ),
        "command": ("--import", "tsx", "--test", "--test-reporter=tap", "--",
            "modules/adapters/persistence/system-builder/tests/structured-headless-training-plan-task-store.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-plan-task-store.unit.test.ts"),
    },
    "headless-training-task-ledger-types": {
        "companion_to": "headless-training-task-ledger-unit",
        "sources": (
            "modules/adapters/persistence/system-builder/createStructuredHeadlessTrainingPlanTaskStore.ts",
            "modules/adapters/persistence/system-builder/headlessModelTrainingReviewBindings.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-training-plan-task-store.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-plan-task-store.unit.test.ts",
        ),
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck",
            "--target", "ES2021", "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop",
            "--jsx", "react-jsx", "--lib", "ES2021,DOM",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessTrainingPlanTaskStore.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-training-plan-task-store.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-plan-task-store.unit.test.ts"),
    },
    "headless-model-metadata-owner-unit": {
        "automatic_required_files": (
            "modules/contracts/headless/headless-model-training-build-plan.ts",
            "modules/adapters/persistence/system-builder/headlessModelTrainingReviewBindings.ts",
            "modules/hosts/shared/composition/headlessModelTrainingReview.ts",
            "modules/contracts/headless/headless-system-management.ts",
            "modules/contracts/headless/desktop-headless-plan-approval.ts",
            "modules/contracts/headless/managed-browser-plan-approval.ts",
            "modules/contracts/headless/tests/headless-model-training-build-plan.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-training-review.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-review.unit.test.ts",
            "modules/ui/shared/headless/HeadlessPlanApprovalDialog.tsx",
            "modules/ui/shared/headless/tests/HeadlessModelTrainingApproval.interaction.ui.test.tsx",
            "modules/adapters/persistence/ingestion/tests/structured-headless-local-file-plan-step-store.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/headless-reviewed-dataset-hosts.integration.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-execution.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-result-execution.unit.test.ts",
        ),
        "automatic_sources": (
            "modules/hosts/shared/composition/headlessModelDownloadExecution.ts",
            "modules/hosts/shared/composition/headlessModelDownloadTasks.ts",
            "modules/contracts/headless/headless-model-task.ts",
            "modules/hosts/shared/composition/headlessModelDownloadReview.ts",
            "modules/hosts/shared/composition/headlessModelReferenceSave.ts",
            "modules/contracts/headless/headless-model-training-inputs.ts",
            "modules/application/use-cases/model/headless-model-training-inputs.use-case.ts",
            "modules/contracts/headless/headless-model-training-plan.ts",
            "modules/contracts/headless/headless-model-training-build-plan.ts",
            "modules/adapters/persistence/system-builder/headlessModelTrainingReviewBindings.ts",
            "modules/hosts/shared/composition/headlessModelTrainingReview.ts",
            "modules/application/use-cases/model/headless-model-training-plan.use-case.ts",
            "modules/application/use-cases/model/headless-model-training-dataset.use-case.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessModelReferenceStore.ts",
            "modules/hosts/shared/composition/tests/headless-model-download-execution.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-download-host-review.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-reference-save.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-inputs.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-training-inputs.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-plan.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-build-plan.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-training-review.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-review.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-training-plan.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-training-dataset.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-step-execution.unit.test.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessModelPlanTaskStore.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-plan-task-store.unit.test.ts",
            "modules/adapters/persistence/system-builder/headlessModelDownloadReviewBindings.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-download-review.unit.test.ts",
            "modules/contracts/headless/headless-model-download-plan.ts",
            "modules/contracts/headless/tests/headless-model-download-plan.unit.test.ts",
            "modules/application/use-cases/model/headless-model-download-preview.use-case.ts",
            "modules/application/use-cases/model/tests/headless-model-download-preview.unit.test.ts",
            "modules/ui/shared/headless/tests/HeadlessModelDownloadApproval.interaction.ui.test.tsx",
            "modules/ui/shared/headless/tests/HeadlessModelTrainingApproval.interaction.ui.test.tsx",
            "modules/application/use-cases/model/tests/headless-model-source-admission.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-source-hosts.unit.test.ts",
            "modules/adapters/runtime/python/client/modelDownloadManifest.ts",
            "modules/adapters/runtime/python/tests/model-download-manifest.unit.test.ts",
            "modules/adapters/runtime/python/client/modelSourceRecipient.ts",
            "modules/adapters/runtime/python/client/modelSourceTaskSession.ts",
            "modules/adapters/runtime/python/client/modelSourceAcquisition.ts",
            "modules/application/ports/model/approved-model-source-download.port.ts",
            "modules/adapters/runtime/python/client/modelSourceIdentity.ts",
            "modules/adapters/runtime/python/tests/model-source-recipient.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-task-session.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-acquisition.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-identity-client.unit.test.ts",
            "modules/adapters/runtime/python/worker/tests/model_source_identity_fixture.py",
            "modules/contracts/headless/headless-model-source-preview.ts",
            "modules/contracts/headless/tests/headless-model-source-preview.unit.test.ts",
            "modules/application/use-cases/model/headless-model-source-preview.use-case.ts",
            "modules/application/use-cases/model/tests/headless-model-source-preview.unit.test.ts",
            "modules/hosts/shared/composition/headlessModelSourcePreview.ts",
            "modules/hosts/shared/composition/tests/headless-model-source-preview.unit.test.ts",
            "modules/contracts/model/model-download-source.ts",
            "modules/contracts/model/tests/model-download-source.unit.test.ts",
            "modules/adapters/model/huggingface/createHuggingFaceModelSourceInspector.ts",
            "modules/adapters/model/huggingface/tests/model-download-source.unit.test.ts",
            "modules/contracts/headless/headless-model-metadata.ts",
            "modules/contracts/headless/tests/headless-model-metadata.unit.test.ts",
            "modules/application/use-cases/model/headless-model-metadata.use-case.ts",
            "modules/application/use-cases/model/tests/headless-model-metadata.unit.test.ts",
            "modules/adapters/persistence/model/createLocalModelRegistryAdapter.ts",
            "modules/adapters/persistence/model/tests/local-model-registry.adapter.unit.test.ts",
            "modules/adapters/persistence/model/tests/model-registry-pagination.unit.test.ts",
            "modules/hosts/shared/composition/headlessModelMetadata.ts",
            "modules/hosts/shared/composition/headlessReadCurrent.ts",
            "modules/hosts/shared/composition/tests/headless-model-metadata.unit.test.ts",
            "modules/application/use-cases/model/download-model.use-case.ts",
            "modules/application/use-cases/model/model-download-tasks.use-case.ts",
            "modules/adapters/runtime/python/worker/tests/test_model_download_revision.py",
        ),
        "sources": (
            "modules/hosts/server/composition/composeManagedHeadlessPlanApprovals.ts",
            "modules/hosts/desktop/composition/composeDesktopHeadlessPlanApprovals.ts",
            "modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts",
            "modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts",
            "modules/hosts/shared/composition/headlessModelDownloadExecution.ts",
            "modules/hosts/shared/composition/headlessModelDownloadTasks.ts",
            "modules/contracts/headless/headless-model-task.ts",
            "modules/hosts/shared/composition/headlessModelDownloadReview.ts",
            "modules/hosts/shared/composition/headlessModelReferenceSave.ts",
            "modules/contracts/headless/headless-model-training-inputs.ts",
            "modules/application/use-cases/model/headless-model-training-inputs.use-case.ts",
            "modules/contracts/headless/headless-model-training-plan.ts",
            "modules/contracts/headless/headless-model-training-build-plan.ts",
            "modules/adapters/persistence/system-builder/headlessModelTrainingReviewBindings.ts",
            "modules/hosts/shared/composition/headlessModelTrainingReview.ts",
            "modules/application/use-cases/model/headless-model-training-plan.use-case.ts",
            "modules/application/use-cases/model/headless-model-training-dataset.use-case.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessModelReferenceStore.ts",
            "modules/hosts/shared/composition/tests/headless-model-download-execution.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-download-host-review.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-reference-save.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-inputs.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-training-inputs.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-plan.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-build-plan.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-training-review.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-review.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-training-plan.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-training-dataset.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-step-execution.unit.test.ts",
            "modules/contracts/headless/headless-plan-step-wire.ts",
            "modules/hosts/README.md",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessModelPlanTaskStore.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-plan-task-store.unit.test.ts",
            "modules/adapters/persistence/system-builder/headlessModelDownloadReviewBindings.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-download-review.unit.test.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository.ts",
            "modules/adapters/persistence/system-builder/README.md",
            "modules/contracts/headless/headless-model-download-plan.ts",
            "modules/contracts/headless/tests/headless-model-download-plan.unit.test.ts",
            "modules/application/use-cases/model/headless-model-download-preview.use-case.ts",
            "modules/application/use-cases/model/tests/headless-model-download-preview.unit.test.ts",
            "modules/ui/shared/headless/tests/HeadlessModelDownloadApproval.interaction.ui.test.tsx",
            "modules/ui/shared/headless/tests/HeadlessModelTrainingApproval.interaction.ui.test.tsx",
            "modules/ui/shared/headless/HeadlessPlanApprovalDialog.tsx",
            "modules/ui/README.md",
            "modules/hosts/shared/composition/headlessPlanReview.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts",
            "modules/contracts/headless/managed-browser-plan-approval.ts",
            "modules/application/use-cases/model/tests/headless-model-source-admission.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-source-hosts.unit.test.ts",
            "modules/hosts/desktop/composition/composeDesktopRuntimeTaskFeature.ts",
            "modules/hosts/desktop/composition/composeDesktopModelFeature.ts",
            "modules/hosts/server/composition/composeServerHost.ts",
            "modules/adapters/runtime/python/client/modelDownloadManifest.ts",
            "modules/adapters/runtime/python/tests/model-download-manifest.unit.test.ts",
            "modules/adapters/runtime/python/client/modelSourceRecipient.ts",
            "modules/adapters/runtime/python/client/modelSourceTaskSession.ts",
            "modules/adapters/runtime/python/client/modelSourceAcquisition.ts",
            "modules/application/ports/model/approved-model-source-download.port.ts",
            "modules/adapters/runtime/python/client/modelSourceIdentity.ts",
            "modules/adapters/runtime/python/tests/model-source-recipient.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-task-session.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-acquisition.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-identity-client.unit.test.ts",
            "modules/adapters/runtime/python/worker/tests/model_source_identity_fixture.py",
            "modules/contracts/headless/headless-model-source-preview.ts",
            "modules/contracts/headless/tests/headless-model-source-preview.unit.test.ts",
            "modules/application/use-cases/model/headless-model-source-preview.use-case.ts",
            "modules/application/use-cases/model/tests/headless-model-source-preview.unit.test.ts",
            "modules/hosts/shared/composition/headlessModelSourcePreview.ts",
            "modules/hosts/shared/composition/tests/headless-model-source-preview.unit.test.ts",
            "apps/desktop/src/main/index.ts",
            "apps/desktop/src/main/tests/desktop-headless-pairing-ipc.unit.test.ts",
            "modules/contracts/model/model-download-source.ts",
            "modules/contracts/model/index.ts",
            "modules/contracts/model/tests/model-download-source.unit.test.ts",
            "modules/application/ports/model/model-download-source.port.ts",
            "modules/application/ports/model/index.ts",
            "modules/adapters/model/huggingface/createHuggingFaceModelSourceInspector.ts",
            "modules/adapters/model/huggingface/createHuggingFaceModelBrowseDetailsAdapter.ts",
            "modules/adapters/model/huggingface/tests/model-download-source.unit.test.ts",
            "modules/contracts/headless/headless-model-metadata.ts",
            "modules/contracts/headless/tests/headless-model-metadata.unit.test.ts",
            "modules/contracts/headless/index.ts",
            "modules/contracts/README.md",
            "modules/application/use-cases/model/headless-model-metadata.use-case.ts",
            "modules/application/use-cases/model/tests/headless-model-metadata.unit.test.ts",
            "modules/application/use-cases/model/index.ts",
            "modules/application/use-cases/README.md",
            "modules/adapters/persistence/model/createLocalModelRegistryAdapter.ts",
            "modules/adapters/persistence/model/tests/local-model-registry.adapter.unit.test.ts",
            "modules/adapters/persistence/model/tests/model-registry-pagination.unit.test.ts",
            "modules/adapters/README.md",
            "modules/contracts/model/model-management-operations.ts",
            "modules/contracts/headless/headless-read-request.ts",
            "modules/contracts/headless/headless-read-result.ts",
            "modules/contracts/headless/tests/headless-read-request.unit.test.ts",
            "modules/hosts/shared/composition/headlessModelMetadata.ts",
            "modules/hosts/shared/composition/headlessReadCurrent.ts",
            "modules/hosts/shared/composition/tests/headless-model-metadata.unit.test.ts",
            "modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts",
            "modules/hosts/server/composition/composeManagedAgentReads.ts",
            "modules/hosts/desktop/composition/composeDesktopHost.ts",
            "modules/hosts/server/composition/composeServerHost.ts",
            "modules/hosts/desktop/composition/tests/desktop-headless-reads.unit.test.ts",
            "modules/hosts/server/composition/tests/managed-headless-agent-reads.unit.test.ts",
            "modules/hosts/README.md",
            "modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts",
            "modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts",
            "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-headless.e2e.spec.ts",
            "dev-tools/scripts/qualification/visual-composer/managed-headless-browser-plan-approval.ts",
            "modules/application/ports/model/model-download-completion.port.ts",
            "modules/application/ports/runtime/python-runtime.port.ts",
            "modules/application/use-cases/model/download-model.use-case.ts",
            "modules/application/use-cases/model/model-download-tasks.use-case.ts",
            "modules/application/use-cases/model/tests/model-download-tasks.use-case.unit.test.ts",
            "modules/contracts/model/model-contracts.unit.test.ts",
            "modules/contracts/model/tests/model-family-invariants.unit.test.ts",
            "modules/adapters/runtime/python/client/createPythonRuntimeHttpClient.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeHttpClient.unit.test.ts",
            "modules/adapters/runtime/python/worker/models.py",
            "modules/adapters/runtime/python/worker/app.py",
            "modules/adapters/runtime/python/worker/tasks/local_text_generation.py",
            "modules/adapters/runtime/python/worker/tests/test_model_download_revision.py",
            "modules/adapters/runtime/python/README.md",
            "modules/adapters/persistence/ingestion/tests/structured-headless-local-file-plan-step-store.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/headless-reviewed-dataset-hosts.integration.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-execution.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-result-execution.unit.test.ts",
        ),
        "command": ("--import", "tsx", "--test", "--test-concurrency=1", "--",
            "modules/hosts/shared/composition/tests/headless-model-download-execution.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-download-host-review.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-reference-save.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-inputs.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-training-inputs.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-plan.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-build-plan.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-training-review.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-review.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-training-plan.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-training-dataset.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-step-execution.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-plan-task-store.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-download-review.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-operation-store.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-source-admission.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-source-hosts.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-download-plan.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-download-preview.unit.test.ts",
            "modules/ui/shared/headless/tests/HeadlessModelDownloadApproval.interaction.ui.test.tsx",
            "modules/ui/shared/headless/tests/HeadlessModelTrainingApproval.interaction.ui.test.tsx",
            "modules/adapters/runtime/python/tests/model-download-manifest.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-recipient.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-task-session.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-acquisition.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-identity-client.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-source-preview.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-source-preview.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-source-preview.unit.test.ts",
            "apps/desktop/src/main/tests/desktop-headless-pairing-ipc.unit.test.ts",
            "modules/contracts/model/tests/model-download-source.unit.test.ts",
            "modules/adapters/model/huggingface/tests/model-download-source.unit.test.ts",
            "modules/adapters/model/huggingface/tests/createHuggingFaceModelBrowseDetailsAdapter.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-metadata.unit.test.ts",
            "modules/contracts/headless/tests/headless-read-request.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-metadata.unit.test.ts",
            "modules/application/use-cases/model/tests/model-download-tasks.use-case.unit.test.ts",
            "modules/application/use-cases/tests/model-browse-details.use-cases.unit.test.ts",
            "modules/application/use-cases/model/tests/list-models.use-case.unit.test.ts",
            "modules/adapters/persistence/model/tests/local-model-registry.adapter.unit.test.ts",
            "modules/adapters/persistence/model/tests/model-registry-pagination.unit.test.ts",
            "modules/contracts/model/model-contracts.unit.test.ts",
            "modules/contracts/model/tests/model-family-invariants.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-metadata.unit.test.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeHttpClient.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/structured-headless-local-file-plan-step-store.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/headless-reviewed-dataset-hosts.integration.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-execution.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-result-execution.unit.test.ts"),
    },
    "headless-model-metadata-owner-types": {
        "companion_to": "headless-model-metadata-owner-unit",
        "sources": (
            "modules/hosts/server/composition/composeManagedHeadlessPlanApprovals.ts",
            "modules/hosts/desktop/composition/composeDesktopHeadlessPlanApprovals.ts",
            "modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts",
            "modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts",
            "modules/hosts/shared/composition/headlessModelDownloadExecution.ts",
            "modules/hosts/shared/composition/headlessModelDownloadTasks.ts",
            "modules/contracts/headless/headless-model-task.ts",
            "modules/hosts/shared/composition/headlessModelDownloadReview.ts",
            "modules/hosts/shared/composition/headlessModelReferenceSave.ts",
            "modules/contracts/headless/headless-model-training-inputs.ts",
            "modules/application/use-cases/model/headless-model-training-inputs.use-case.ts",
            "modules/contracts/headless/headless-model-training-plan.ts",
            "modules/contracts/headless/headless-model-training-build-plan.ts",
            "modules/adapters/persistence/system-builder/headlessModelTrainingReviewBindings.ts",
            "modules/hosts/shared/composition/headlessModelTrainingReview.ts",
            "modules/application/use-cases/model/headless-model-training-plan.use-case.ts",
            "modules/application/use-cases/model/headless-model-training-dataset.use-case.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessModelReferenceStore.ts",
            "modules/hosts/shared/composition/tests/headless-model-download-execution.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-download-host-review.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-reference-save.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-inputs.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-training-inputs.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-plan.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-build-plan.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-training-review.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-review.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-training-plan.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-training-dataset.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-step-execution.unit.test.ts",
            "modules/contracts/headless/headless-plan-step-wire.ts",
            "modules/hosts/README.md",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessModelPlanTaskStore.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-plan-task-store.unit.test.ts",
            "modules/adapters/persistence/system-builder/headlessModelDownloadReviewBindings.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-download-review.unit.test.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository.ts",
            "modules/adapters/persistence/system-builder/README.md",
            "modules/contracts/headless/headless-model-download-plan.ts",
            "modules/contracts/headless/tests/headless-model-download-plan.unit.test.ts",
            "modules/application/use-cases/model/headless-model-download-preview.use-case.ts",
            "modules/application/use-cases/model/tests/headless-model-download-preview.unit.test.ts",
            "modules/ui/shared/headless/tests/HeadlessModelDownloadApproval.interaction.ui.test.tsx",
            "modules/ui/shared/headless/tests/HeadlessModelTrainingApproval.interaction.ui.test.tsx",
            "modules/ui/shared/headless/HeadlessPlanApprovalDialog.tsx",
            "modules/ui/README.md",
            "modules/hosts/shared/composition/headlessPlanReview.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts",
            "modules/contracts/headless/managed-browser-plan-approval.ts",
            "modules/application/use-cases/model/tests/headless-model-source-admission.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-source-hosts.unit.test.ts",
            "modules/hosts/desktop/composition/composeDesktopRuntimeTaskFeature.ts",
            "modules/hosts/desktop/composition/composeDesktopModelFeature.ts",
            "modules/hosts/server/composition/composeServerHost.ts",
            "modules/adapters/runtime/python/client/modelDownloadManifest.ts",
            "modules/adapters/runtime/python/tests/model-download-manifest.unit.test.ts",
            "modules/adapters/runtime/python/client/modelSourceRecipient.ts",
            "modules/adapters/runtime/python/client/modelSourceTaskSession.ts",
            "modules/adapters/runtime/python/client/modelSourceAcquisition.ts",
            "modules/application/ports/model/approved-model-source-download.port.ts",
            "modules/adapters/runtime/python/client/modelSourceIdentity.ts",
            "modules/adapters/runtime/python/tests/model-source-recipient.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-task-session.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-acquisition.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-identity-client.unit.test.ts",
            "modules/contracts/headless/headless-model-source-preview.ts",
            "modules/contracts/headless/tests/headless-model-source-preview.unit.test.ts",
            "modules/application/use-cases/model/headless-model-source-preview.use-case.ts",
            "modules/application/use-cases/model/tests/headless-model-source-preview.unit.test.ts",
            "modules/hosts/shared/composition/headlessModelSourcePreview.ts",
            "modules/hosts/shared/composition/tests/headless-model-source-preview.unit.test.ts",
            "modules/contracts/model/model-download-source.ts",
            "modules/contracts/model/tests/model-download-source.unit.test.ts",
            "modules/application/ports/model/model-download-source.port.ts",
            "modules/adapters/model/huggingface/createHuggingFaceModelSourceInspector.ts",
            "modules/adapters/model/huggingface/createHuggingFaceModelBrowseDetailsAdapter.ts",
            "modules/adapters/model/huggingface/tests/model-download-source.unit.test.ts",
            "modules/contracts/headless/headless-model-metadata.ts",
            "modules/contracts/headless/tests/headless-model-metadata.unit.test.ts",
            "modules/application/use-cases/model/headless-model-metadata.use-case.ts",
            "modules/application/use-cases/model/tests/headless-model-metadata.unit.test.ts",
            "modules/adapters/persistence/model/createLocalModelRegistryAdapter.ts",
            "modules/adapters/persistence/model/tests/model-registry-pagination.unit.test.ts",
            "modules/hosts/shared/composition/headlessModelMetadata.ts",
            "modules/hosts/shared/composition/headlessReadCurrent.ts",
            "modules/hosts/shared/composition/tests/headless-model-metadata.unit.test.ts",
            "modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts",
            "modules/hosts/server/composition/composeManagedAgentReads.ts",
            "modules/contracts/model/model-contracts.unit.test.ts",
            "modules/application/ports/model/model-download-completion.port.ts",
            "modules/application/ports/runtime/python-runtime.port.ts",
            "modules/application/use-cases/model/download-model.use-case.ts",
            "modules/application/use-cases/model/model-download-tasks.use-case.ts",
            "modules/application/use-cases/model/tests/model-download-tasks.use-case.unit.test.ts",
            "modules/adapters/runtime/python/client/createPythonRuntimeHttpClient.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeHttpClient.unit.test.ts",
        ),
        "command": ("node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck",
            "--target", "ES2021", "--module", "commonjs", "--moduleResolution", "node", "--esModuleInterop", "--jsx", "react-jsx", "--lib", "ES2021,DOM",
            "modules/hosts/shared/composition/headlessModelDownloadTasks.ts",
            "modules/contracts/headless/headless-model-task.ts",
            "modules/hosts/shared/composition/headlessModelDownloadReview.ts",
            "modules/hosts/shared/composition/headlessModelReferenceSave.ts",
            "modules/contracts/headless/headless-model-training-inputs.ts",
            "modules/application/use-cases/model/headless-model-training-inputs.use-case.ts",
            "modules/contracts/headless/headless-model-training-plan.ts",
            "modules/contracts/headless/headless-model-training-build-plan.ts",
            "modules/adapters/persistence/system-builder/headlessModelTrainingReviewBindings.ts",
            "modules/hosts/shared/composition/headlessModelTrainingReview.ts",
            "modules/application/use-cases/model/headless-model-training-plan.use-case.ts",
            "modules/application/use-cases/model/headless-model-training-dataset.use-case.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessModelReferenceStore.ts",
            "modules/hosts/shared/composition/tests/headless-model-download-execution.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-download-host-review.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-reference-save.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-inputs.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-training-inputs.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-plan.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-training-build-plan.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-training-review.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-training-review.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-training-plan.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-training-dataset.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-step-execution.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-plan-task-store.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-model-download-review.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-source-admission.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-source-hosts.unit.test.ts",
            "modules/contracts/headless/tests/headless-model-download-plan.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-download-preview.unit.test.ts",
            "modules/ui/shared/headless/tests/HeadlessModelDownloadApproval.interaction.ui.test.tsx",
            "modules/ui/shared/headless/tests/HeadlessModelTrainingApproval.interaction.ui.test.tsx",
            "modules/adapters/runtime/python/tests/model-download-manifest.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-recipient.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-task-session.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-acquisition.unit.test.ts",
            "modules/adapters/runtime/python/tests/model-source-identity-client.unit.test.ts",
            "modules/adapters/runtime/python/createPythonRuntimePort.ts",
            "modules/contracts/headless/tests/headless-model-source-preview.unit.test.ts",
            "modules/application/use-cases/model/tests/headless-model-source-preview.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-model-source-preview.unit.test.ts",
            "modules/contracts/model/tests/model-download-source.unit.test.ts",
            "modules/application/ports/model/model-download-source.port.ts",
            "modules/adapters/model/huggingface/tests/model-download-source.unit.test.ts",
            "modules/contracts/headless/headless-model-metadata.ts",
            "modules/contracts/headless/tests/headless-model-metadata.unit.test.ts",
            "modules/application/use-cases/model/headless-model-metadata.use-case.ts",
            "modules/application/use-cases/model/tests/headless-model-metadata.unit.test.ts",
            "modules/adapters/persistence/model/createLocalModelRegistryAdapter.ts",
            "modules/adapters/persistence/model/tests/model-registry-pagination.unit.test.ts",
            "modules/hosts/shared/composition/headlessModelMetadata.ts",
            "modules/hosts/shared/composition/headlessReadCurrent.ts",
            "modules/hosts/shared/composition/tests/headless-model-metadata.unit.test.ts",
            "modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts",
            "modules/hosts/server/composition/composeManagedAgentReads.ts",
            "modules/contracts/model/model-contracts.unit.test.ts",
            "modules/application/ports/model/model-download-completion.port.ts",
            "modules/application/ports/runtime/python-runtime.port.ts",
            "modules/application/use-cases/model/download-model.use-case.ts",
            "modules/application/use-cases/model/model-download-tasks.use-case.ts",
            "modules/application/use-cases/model/tests/model-download-tasks.use-case.unit.test.ts",
            "modules/adapters/runtime/python/client/createPythonRuntimeHttpClient.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeHttpClient.unit.test.ts"),
    },
    "headless-context-current-evidence": {
        "interpreter": "python",
        "automatic_sources": (
            "dev-tools/scripts/qualification/check_headless_context_evidence.py",
            "docs/operations/headless-context-increment-qualification.json",
        ),
        "sources": (
            "dev-tools/scripts/qualification/check_headless_context_evidence.py",
            "docs/operations/headless-context-increment-qualification.json",
        ),
        "command": ("dev-tools/scripts/qualification/check_headless_context_evidence.py",),
    },
    "headless-context-evidence-unit": {
        "interpreter": "python",
        "automatic_sources": (
            "dev-tools/scripts/qualification/check_headless_context_evidence.py",
            "dev-tools/scripts/qualification/tests/test_headless_context_evidence.py",
        ),
        "sources": (
            "dev-tools/scripts/qualification/check_headless_context_evidence.py",
            "dev-tools/scripts/qualification/tests/test_headless_context_evidence.py",
        ),
        "command": ("-m", "unittest", "-v", "dev-tools/scripts/qualification/tests/test_headless_context_evidence.py"),
    },
    "headless-context-failure-oracles": {
        "automatic_sources": (
            "dev-tools/scripts/qualification/visual-composer/e2e/headless-context-failure-oracles.ts",
            "dev-tools/scripts/qualification/tests/headless-context-failure-oracles.unit.test.ts",
        ),
        "sources": (
            "dev-tools/scripts/qualification/visual-composer/e2e/headless-context-failure-oracles.ts",
            "dev-tools/scripts/qualification/tests/headless-context-failure-oracles.unit.test.ts",
        ),
        "command": ("--import", "tsx", "--test", "--", "dev-tools/scripts/qualification/tests/headless-context-failure-oracles.unit.test.ts"),
    },
    "headless-context-failure-types": {
        "automatic_sources": (),
        "companion_to": "headless-context-failure-oracles",
        "sources": (
            "dev-tools/scripts/qualification/visual-composer/e2e/headless-context-failure-oracles.ts",
            "dev-tools/scripts/qualification/tests/headless-context-failure-oracles.unit.test.ts",
        ),
        "command": ("node_modules/typescript/lib/tsc.js", "--noEmit", "--pretty", "false", "--strict", "--target", "ES2021", "--module", "CommonJS",
            "--moduleResolution", "node", "--skipLibCheck", "--esModuleInterop",
            "dev-tools/scripts/qualification/visual-composer/e2e/headless-context-failure-oracles.ts",
            "dev-tools/scripts/qualification/tests/headless-context-failure-oracles.unit.test.ts"),
    },
    "headless-context-native-cleanup": {
        "automatic_sources": (
            "dev-tools/scripts/qualification/tests/desktop-owned-cleanup-failures.unit.test.ts",
        ),
        "sources": (
            "dev-tools/scripts/qualification/visual-composer/e2e/desktop-task-cleanup.ts",
            "dev-tools/scripts/qualification/tests/desktop-owned-cleanup-failures.unit.test.ts",
            "dev-tools/scripts/qualification/visual-composer/managed-reference-lifecycle.mjs",
        ),
        "command": ("dev-tools/helpers/run_vitest_checks.mjs", "--",
            "dev-tools/scripts/qualification/tests/desktop-owned-cleanup-failures.unit.test.ts"),
    },
    "headless-context-native-cleanup-node": {
        "automatic_sources": (
            "dev-tools/scripts/qualification/tests/desktop-owned-cleanup.unit.test.ts",
            "dev-tools/scripts/qualification/tests/desktop-restart-cleanup.unit.test.ts",
        ),
        "sources": (
            "dev-tools/scripts/qualification/visual-composer/e2e/desktop-task-cleanup.ts",
            "dev-tools/scripts/qualification/tests/desktop-owned-cleanup.unit.test.ts",
            "dev-tools/scripts/qualification/tests/desktop-restart-cleanup.unit.test.ts",
        ),
        "command": ("--import", "tsx", "--test", "--",
            "dev-tools/scripts/qualification/tests/desktop-owned-cleanup.unit.test.ts",
            "dev-tools/scripts/qualification/tests/desktop-restart-cleanup.unit.test.ts",
            "dev-tools/scripts/qualification/tests/qualification-report-wiring.unit.test.ts"),
    },
    "headless-context-managed-journey": {
        "automatic_sources": (
            "dev-tools/scripts/qualification/visual-composer/managed-headless-context.ts",
            "dev-tools/scripts/qualification/visual-composer/e2e/headless-context-workflow.ts",
        ),
        "sources": (
            "dev-tools/scripts/qualification/visual-composer/managed-headless-context.ts",
            "dev-tools/scripts/qualification/visual-composer/e2e/headless-context-workflow.ts",
            "dev-tools/scripts/qualification/visual-composer/managed-reference-host.ts",
            "dev-tools/scripts/qualification/visual-composer/headless-context-fixture.ts",
        ),
        "command": ("--preserve-symlinks", "--preserve-symlinks-main", "--import", "tsx",
            "dev-tools/scripts/qualification/visual-composer/managed-headless-context.ts"),
        "timeout": 600,
    },
    "headless-context-managed-fixture": {
        "automatic_sources": (
            "dev-tools/scripts/qualification/tests/managed-headless-context.unit.test.ts",
        ),
        "sources": (
            "dev-tools/scripts/qualification/tests/managed-headless-context.unit.test.ts",
            "dev-tools/scripts/qualification/visual-composer/managed-reference-host.ts",
        ),
        "command": ("--import", "tsx", "--test", "--", "dev-tools/scripts/qualification/tests/managed-headless-context.unit.test.ts",
            "dev-tools/scripts/qualification/tests/managed-reference-lifecycle.unit.test.mjs"),
    },
    "python-runtime-owned-startup": {
        "automatic_sources": (
            "modules/adapters/runtime/python/supervisor/ownedPythonRuntimeProof.ts",
            "modules/adapters/runtime/python/tests/ownedPythonRuntimeProof.unit.test.ts",
            "modules/adapters/runtime/python/tests/ownedPythonRuntimeStartup.unit.test.ts",
        ),
        "sources": (
            "modules/adapters/runtime/python/supervisor/ownedPythonRuntimeProof.ts",
            "modules/adapters/runtime/python/supervisor/createPythonRuntimeSupervisor.ts",
            "modules/adapters/runtime/python/createPythonRuntimePort.ts",
            "modules/adapters/runtime/python/client/createPythonRuntimeHttpClient.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeHttpClient.unit.test.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeAdapterFoundation.unit.test.ts",
            "modules/adapters/runtime/python/tests/ownedPythonRuntimeProof.unit.test.ts",
            "modules/adapters/runtime/python/tests/ownedPythonRuntimeStartup.unit.test.ts",
        ),
        "command": ("--import", "tsx", "--test", "--",
            "modules/adapters/runtime/python/tests/ownedPythonRuntimeProof.unit.test.ts",
            "modules/adapters/runtime/python/tests/ownedPythonRuntimeStartup.unit.test.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeHttpClient.unit.test.ts"),
    },
    "python-runtime-owned-worker": {
        "automatic_sources": (
            "modules/adapters/runtime/python/worker/main.py",
            "modules/adapters/runtime/python/worker/tests/test_owned_startup.py",
        ),
        "sources": (
            "modules/adapters/runtime/python/worker/main.py",
            "modules/adapters/runtime/python/worker/tests/test_main.py",
            "modules/adapters/runtime/python/worker/tests/test_owned_startup.py",
            "modules/adapters/runtime/python/worker/README.md",
        ),
        "interpreter": "python",
        "command": ("-B", "-m", "unittest",
            "modules.adapters.runtime.python.worker.tests.test_owned_startup",
            "modules.adapters.runtime.python.worker.tests.test_main",
            "modules.adapters.runtime.python.worker.tests.test_worker_authentication"),
    },
    "headless-context-default-port": {
        "automatic_sources": (
            "dev-tools/scripts/qualification/visual-composer/headless-context-default-port.mjs",
        ),
        "sources": (
            "dev-tools/scripts/qualification/visual-composer/headless-context-default-port.mjs",
            "dev-tools/scripts/qualification/visual-composer/e2e/headless-context-journey.ts",
        ),
        "command": ("--preserve-symlinks", "--preserve-symlinks-main", "dev-tools/scripts/qualification/visual-composer/headless-context-default-port.mjs"),
        "timeout": 720,
    },
    "python-runtime-port-node": {
        "automatic_sources": (
            "modules/adapters/runtime/python/network/selectPythonRuntimeEndpoint.ts",
            "modules/adapters/runtime/python/tests/selectPythonRuntimeEndpoint.socket.unit.test.ts",
            "dev-tools/scripts/qualification/tests/headless-context-default-port.unit.test.mjs",
        ),
        "sources": (
            "modules/adapters/runtime/python/network/selectPythonRuntimeEndpoint.ts",
            "modules/adapters/runtime/python/index.ts",
            "modules/hosts/desktop/composition/composeDesktopPythonRuntimeFeature.ts",
            "modules/hosts/desktop/composition/composeDesktopHost.ts",
            "modules/hosts/desktop/composition/tests/desktopPythonStartupDiagnostics.unit.test.ts",
            "modules/adapters/runtime/python/tests/selectPythonRuntimeEndpoint.socket.unit.test.ts",
            "dev-tools/scripts/qualification/tests/headless-context-default-port.unit.test.mjs",
        ),
        "command": ("--import", "tsx", "--test", "--",
            "modules/adapters/runtime/python/tests/selectPythonRuntimeEndpoint.socket.unit.test.ts",
            "modules/adapters/runtime/python/tests/pythonRuntimeEndpoint.unit.test.ts",
            "modules/hosts/desktop/composition/tests/desktopPythonRuntimeHelpers.unit.test.ts",
            "modules/hosts/desktop/composition/tests/desktopPythonStartupDiagnostics.unit.test.ts",
            "dev-tools/scripts/qualification/tests/headless-context-default-port.unit.test.mjs"),
    },
    "python-runtime-port-composition": {
        "automatic_sources": (
            "modules/adapters/runtime/python/tests/selectPythonRuntimeEndpoint.unit.test.ts",
            "modules/hosts/desktop/composition/tests/composeDesktopPythonRuntimeFeature.unit.test.ts",
        ),
        "sources": (
            "modules/adapters/runtime/python/network/selectPythonRuntimeEndpoint.ts",
            "modules/adapters/runtime/python/index.ts",
            "modules/hosts/desktop/composition/composeDesktopPythonRuntimeFeature.ts",
            "modules/adapters/runtime/python/tests/selectPythonRuntimeEndpoint.unit.test.ts",
            "modules/hosts/desktop/composition/tests/composeDesktopPythonRuntimeFeature.unit.test.ts",
        ),
        "command": ("dev-tools/helpers/run_vitest_checks.mjs", "--",
            "modules/adapters/runtime/python/tests/selectPythonRuntimeEndpoint.unit.test.ts",
            "modules/hosts/desktop/composition/tests/composeDesktopPythonRuntimeFeature.unit.test.ts"),
    },
    "headless-context-desktop-journey": {
        "automatic_sources": (
            "dev-tools/scripts/qualification/visual-composer/e2e/headless-context-journey.ts",
            "dev-tools/scripts/qualification/visual-composer/e2e/headless-context-workflow.ts",
        ),
        "sources": (
            "dev-tools/scripts/qualification/visual-composer/e2e/headless-context-journey.ts",
            "dev-tools/scripts/qualification/visual-composer/e2e/headless-context-workflow.ts",
            "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-headless.e2e.spec.ts",
            # The former standalone registration is removed by this same move.
            "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-headless-context.e2e.spec.ts",
            "dev-tools/scripts/qualification/visual-composer/headless-context-fixture.ts",
            "dev-tools/scripts/qualification/visual-composer/headless-context-model-seed.ts",
        ),
        "command": ("--preserve-symlinks", "--preserve-symlinks-main", "node_modules/@playwright/test/cli.js", "test",
            "--config=dev-tools/config/playwright.visual-composer.config.ts", "--project=packaged-desktop", "--workers=1",
            "--grep", "approves saves queries rebuilds and reveals real Context through MCP", "packaged-desktop-headless.e2e.spec.ts"),
        "timeout": 720,
    },
    "headless-context-desktop-fixture": {
        "automatic_sources": (
            "dev-tools/scripts/qualification/visual-composer/headless-context-fixture.ts",
            "dev-tools/scripts/qualification/visual-composer/headless-context-model-seed.ts",
            "dev-tools/scripts/qualification/tests/headless-context-fixture.unit.test.ts",
        ),
        "sources": (
            "dev-tools/scripts/qualification/visual-composer/headless-context-fixture.ts",
            "dev-tools/scripts/qualification/visual-composer/headless-context-model-seed.ts",
            "dev-tools/scripts/qualification/tests/headless-context-fixture.unit.test.ts",
            "dev-tools/scripts/qualification/visual-composer/e2e/headless-desktop-fixture.ts",
        ),
        "command": ("--import", "tsx", "--test", "--", "dev-tools/scripts/qualification/tests/headless-context-fixture.unit.test.ts"),
    },
    "headless-context-model-reference": {
        "automatic_sources": (
            "modules/application/ports/context-management/approved-context-embedding-model.port.ts",
            "modules/application/use-cases/context-management/approved-context-embedding-model.ts",
            "modules/application/use-cases/context-management/resolve-approved-context-embedding-model.use-case.ts",
            "modules/application/use-cases/context-management/tests/approved-context-model-reference.unit.test.ts",
            "modules/adapters/model/local/createLocalContextEmbeddingModelFilesAdapter.ts",
            "modules/adapters/model/local/tests/context-embedding-model-files.unit.test.ts",
        ),
        "sources": (
            "modules/application/ports/context-management/approved-context-embedding-model.port.ts",
            "modules/application/ports/context-management/approved-context-generation-admission.port.ts",
            "modules/application/ports/context-management/index.ts",
            "modules/application/ports/context-management/README.md",
            "modules/application/use-cases/context-management/approved-context-embedding-model.ts",
            "modules/application/use-cases/context-management/resolve-approved-context-embedding-model.use-case.ts",
            "modules/application/use-cases/context-management/approved-context-generation-admission.ts",
            "modules/application/use-cases/context-management/context-generation.use-case.ts",
            "modules/application/use-cases/context-management/headless-context-preview.use-case.ts",
            "modules/application/use-cases/context-management/index.ts",
            "modules/application/use-cases/context-management/README.md",
            "modules/application/use-cases/context-management/tests/approved-context-model-reference.unit.test.ts",
            "modules/application/use-cases/context-management/tests/context-approved-start.unit.test.ts",
            "modules/contracts/runtime/context-generation.ts",
            "modules/adapters/model/local/createLocalContextEmbeddingModelFilesAdapter.ts",
            "modules/adapters/model/local/index.ts",
            "modules/adapters/model/local/README.md",
            "modules/adapters/model/local/tests/context-embedding-model-files.unit.test.ts",
            "modules/adapters/runtime/python/worker/models.py",
            "modules/adapters/runtime/python/worker/tasks/context_generation.py",
            "modules/adapters/runtime/python/worker/tests/test_context_generation.py",
            "modules/adapters/runtime/python/worker/README.md",
            "modules/hosts/desktop/composition/composeDesktopContextManagementFeature.ts",
            "modules/hosts/desktop/composition/composeDesktopModelFeature.ts",
            "modules/hosts/desktop/composition/composeDesktopHost.ts",
            "modules/hosts/desktop/composition/README.md",
            "modules/hosts/server/composition/composeServerHost.ts",
            "modules/hosts/server/composition/README.md",
        ),
        "command": ("--import", "tsx", "--test", "--",
            "modules/application/use-cases/context-management/tests/approved-context-model-reference.unit.test.ts",
            "modules/application/use-cases/context-management/tests/context-approved-start.unit.test.ts",
            "modules/application/use-cases/context-management/tests/headless-context-preview.unit.test.ts",
            "modules/application/use-cases/context-management/tests/context-generation.use-case.unit.test.ts",
            "modules/application/use-cases/context-management/tests/context-browser.use-cases.unit.test.ts",
            "modules/adapters/model/local/tests/context-embedding-model-files.unit.test.ts",
            "modules/adapters/model/local/tests/createLocalModelFileListerAdapter.unit.test.ts"),
    },
    "headless-context-pack-contract": {
        "automatic_sources": (
            "modules/contracts/headless/headless-context-plan.ts",
            "modules/contracts/headless/headless-context-task.ts",
            "modules/contracts/headless/tests/headless-context-plan.unit.test.ts",
            "modules/contracts/headless/tests/headless-context-task.unit.test.ts",
        ),
        "sources": (
            "modules/contracts/headless/headless-context-plan.ts",
            "modules/contracts/headless/headless-context-task.ts",
            "modules/contracts/headless/headless-system-management.ts",
            "modules/contracts/headless/headless-plan-review-wire.ts",
            "modules/contracts/headless/headless-plan-step-wire.ts",
            "modules/contracts/headless/desktop-headless-plan-approval.ts",
            "modules/contracts/headless/managed-browser-plan-approval.ts",
            "modules/contracts/headless/index.ts",
            "modules/contracts/headless/headless-read-request.ts",
            "modules/contracts/headless/headless-read-result.ts",
            "modules/contracts/headless/tests/headless-read-request.unit.test.ts",
            "modules/contracts/headless/tests/headless-dataset-result-plan.unit.test.ts",
            "modules/application/ports/context-management/approved-context-generation-admission.port.ts",
            "modules/application/use-cases/context-management/approved-context-generation-admission.ts",
            "modules/application/use-cases/context-management/context-generation.use-case.ts",
            "modules/application/use-cases/context-management/headless-context-task.use-case.ts",
            "modules/application/use-cases/context-management/index.ts",
            "modules/application/use-cases/context-management/tests/headless-context-task.unit.test.ts",
            "modules/application/use-cases/context-management/tests/context-approved-start.unit.test.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessContextPlanTaskStore.ts",
            "modules/adapters/persistence/system-builder/README.md",
            "modules/adapters/runtime/python/worker/tasks/context_generation.py",
            "modules/adapters/runtime/python/worker/tests/test_context_generation.py",
            "modules/adapters/runtime/python/worker/README.md",
            "modules/adapters/persistence/system-builder/tests/structured-headless-context-plan-task-store.unit.test.ts",
            "modules/hosts/shared/composition/headlessContextExecution.ts",
            "modules/hosts/shared/composition/headlessPlanReview.ts",
            "modules/hosts/shared/composition/tests/headless-context-execution.unit.test.ts",
            "modules/ui/shared/headless/HeadlessPlanApprovalDialog.tsx",
            "modules/ui/shared/headless/tests/HeadlessPlanApprovalDialog.interaction.ui.test.tsx",
            "modules/contracts/headless/tests/headless-context-plan.unit.test.ts",
            "modules/contracts/headless/tests/headless-context-task.unit.test.ts",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/contracts/headless/tests/headless-context-plan.unit.test.ts",
            "modules/contracts/headless/tests/headless-context-task.unit.test.ts",
            "modules/contracts/headless/tests/headless-dataset-plan.unit.test.ts",
            "modules/contracts/headless/tests/headless-dataset-result-plan.unit.test.ts",
            "modules/contracts/headless/tests/headless-read-request.unit.test.ts",
            "modules/application/use-cases/context-management/tests/headless-context-task.unit.test.ts",
            "modules/application/use-cases/context-management/tests/context-approved-start.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-context-plan-task-store.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-execution.unit.test.ts",
            "modules/ui/shared/headless/tests/HeadlessPlanApprovalDialog.interaction.ui.test.tsx",
        ),
    },
    "headless-context-pack-browser": {
        "automatic_sources": (),
        "companion_to": "headless-context-pack-contract",
        "sources": (
            "apps/thin-client/src/features/workspace/api/managedBrowserConsentClient.ts",
            "apps/thin-client/src/features/workspace/api/tests/managed-browser-plan-approval.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-execution.unit.test.ts",
        ),
        "command": ("dev-tools/helpers/run_vitest_checks.mjs", "--",
            "apps/thin-client/src/features/workspace/api/tests/managed-browser-plan-approval.unit.test.ts"),
    },
    "headless-context-existing-runtime": {
        # Registry-only edits retain the primary ownership profile's coverage
        # contract, including fallback when its declared source map is damaged.
        "automatic_sources": (
            "modules/adapters/runtime/python/pythonRuntimeStartupDiagnostics.ts",
            "modules/adapters/runtime/python/tests/pythonRuntimeStartupDiagnostics.unit.test.ts",
            "modules/application/ports/runtime/runtime-task-registry.port.ts",
            "modules/application/ports/runtime/python-runtime.port.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeAdapterFoundation.unit.test.ts",
            "modules/adapters/runtime/createRuntimeTaskRegistryRouter.ts",
            "modules/adapters/runtime/tests/createRuntimeTaskRegistryRouter.unit.test.ts",
            "modules/adapters/runtime/python/checkPythonRuntimeInstallation.ts",
            "modules/adapters/runtime/python/tests/checkPythonRuntimeInstallation.unit.test.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeTaskRegistryAdapter.unit.test.ts",
            "modules/adapters/runtime/python/supervisor/createPythonRuntimeSupervisor.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeSupervisor.unit.test.ts",
            "modules/adapters/runtime/python/supervisor/windowsOriginalWorkerLaunch.ts",
        ),
        "automatic_required_files": (
            "modules/adapters/runtime/python/pythonRuntimeStartupDiagnostics.ts",
            "modules/adapters/runtime/python/tests/pythonRuntimeStartupDiagnostics.unit.test.ts",
            "modules/adapters/runtime/python/supervisor/windowsOriginalWorkerLaunch.ts",
            "modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py",
            "modules/adapters/runtime/python/tests/checkPythonRuntimeInstallation.unit.test.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeSupervisor.unit.test.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeTaskRegistryAdapter.unit.test.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeAdapterFoundation.unit.test.ts",
            "modules/adapters/runtime/tests/createRuntimeTaskRegistryRouter.unit.test.ts",
        ),
        "sources": (
            "modules/adapters/runtime/python/pythonRuntimeStartupDiagnostics.ts",
            "modules/adapters/runtime/python/tests/pythonRuntimeStartupDiagnostics.unit.test.ts",
            "modules/application/ports/runtime/runtime-task-registry.port.ts",
            "modules/application/ports/runtime/python-runtime.port.ts",
            "modules/adapters/runtime/python/createPythonRuntimePort.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeAdapterFoundation.unit.test.ts",
            "modules/adapters/runtime/python/index.ts",
            "modules/application/ports/runtime/README.md",
            "modules/adapters/runtime/createRuntimeTaskRegistryRouter.ts",
            "modules/adapters/runtime/tests/createRuntimeTaskRegistryRouter.unit.test.ts",
            "modules/adapters/runtime/python/checkPythonRuntimeInstallation.ts",
            "modules/adapters/runtime/python/tests/checkPythonRuntimeInstallation.unit.test.ts",
            "modules/adapters/runtime/python/createPythonRuntimeTaskRegistryAdapter.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeTaskRegistryAdapter.unit.test.ts",
            "modules/adapters/runtime/python/supervisor/createPythonRuntimeSupervisor.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeSupervisor.unit.test.ts",
            "modules/adapters/runtime/python/supervisor/windowsOriginalWorkerLaunch.ts",
            "modules/adapters/runtime/python/README.md",
        ),
        "command": (
            "--import", "tsx", "--test", "--test-reporter=tap", "--",
            "modules/adapters/runtime/python/tests/pythonRuntimeStartupDiagnostics.unit.test.ts",
            "modules/adapters/runtime/python/tests/checkPythonRuntimeInstallation.unit.test.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeSupervisor.unit.test.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeTaskRegistryAdapter.unit.test.ts",
            "modules/adapters/runtime/python/tests/createPythonRuntimeAdapterFoundation.unit.test.ts",
            "modules/adapters/runtime/tests/createRuntimeTaskRegistryRouter.unit.test.ts",
        ),
    },
    "headless-context-installed-host": {
        # Pair exact host wiring with the restrictive runtime change. Generic
        # root tests alone must not mask unrelated primary-profile fallback.
        "automatic_sources": (),
        "companion_to": "headless-context-existing-runtime",
        "sources": (
            "modules/hosts/desktop/composition/composeDesktopPythonRuntimeFeature.ts",
            "modules/hosts/desktop/composition/composeDesktopRuntimeTaskFeature.ts",
            "modules/hosts/desktop/composition/desktopPythonRuntimeHelpers.ts",
            "modules/hosts/desktop/composition/tests/composeDesktopHost.unit.test.ts",
            "modules/hosts/desktop/composition/README.md",
            "modules/hosts/server/composition/composeServerHost.ts",
            "modules/hosts/server/composition/tests/composeServerHost.unit.test.ts",
            "modules/hosts/server/composition/README.md",
        ),
        "command": (
            "--import", "tsx", "--test",
            "--test-name-pattern", "installed-only|prepares Context dependencies|prepares text-training dependencies|starts the lazy Python runtime",
            "--",
            "modules/hosts/desktop/composition/tests/composeDesktopHost.unit.test.ts",
            "modules/hosts/server/composition/tests/composeServerHost.unit.test.ts",
        ),
    },
    "headless-context-rebuild-inputs": {
        "automatic_sources": (
            "modules/contracts/headless/headless-context-query-plan.ts",
            "modules/contracts/headless/tests/headless-context-query-contract.unit.test.ts",
            "modules/hosts/shared/composition/headlessContextQueryExecution.ts",
            "modules/hosts/shared/composition/tests/headless-context-query-execution.unit.test.ts",
            "modules/application/use-cases/context-management/headless-context-task.use-case.ts",
            "modules/application/use-cases/context-management/tests/headless-context-task.unit.test.ts",
            "modules/contracts/headless/headless-context-query-preview.ts",
            "modules/contracts/headless/tests/headless-context-query-preview.unit.test.ts",
            "modules/application/use-cases/context-management/headless-context-query-preview.use-case.ts",
            "modules/application/use-cases/context-management/tests/headless-context-query-preview.unit.test.ts",
            "modules/hosts/shared/composition/headlessContextQueryPreview.ts",
            "modules/contracts/headless/headless-context-rebuild.ts",
            "modules/contracts/headless/tests/headless-context-rebuild.unit.test.ts",
            "modules/application/use-cases/context-management/headless-context-rebuild.use-case.ts",
            "modules/application/use-cases/context-management/tests/headless-context-rebuild.unit.test.ts",
            "modules/hosts/shared/composition/headlessContextRebuild.ts",
        ),
        "sources": (
            "modules/contracts/headless/headless-context-query-plan.ts",
            "modules/contracts/headless/tests/headless-context-query-contract.unit.test.ts",
            "modules/hosts/shared/composition/headlessContextQueryExecution.ts",
            "modules/hosts/shared/composition/tests/headless-context-query-execution.unit.test.ts",
            "modules/application/use-cases/context-management/headless-context-task.use-case.ts",
            "modules/application/use-cases/context-management/tests/headless-context-task.unit.test.ts",
            "modules/contracts/headless/headless-context-query-preview.ts",
            "modules/contracts/headless/tests/headless-context-query-preview.unit.test.ts",
            "modules/application/use-cases/context-management/headless-context-query-preview.use-case.ts",
            "modules/application/use-cases/context-management/tests/headless-context-query-preview.unit.test.ts",
            "modules/hosts/shared/composition/headlessContextQueryPreview.ts",
            "modules/hosts/desktop/composition/tests/desktop-headless-reads.unit.test.ts",
            "modules/hosts/server/composition/tests/managed-headless-agent-reads.unit.test.ts",
            "modules/contracts/headless/headless-context-rebuild.ts",
            "modules/contracts/headless/tests/headless-context-rebuild.unit.test.ts",
            "modules/contracts/headless/headless-read-request.ts",
            "modules/contracts/headless/headless-read-result.ts",
            "modules/contracts/headless/index.ts",
            "modules/contracts/README.md",
            "modules/application/use-cases/context-management/headless-context-rebuild.use-case.ts",
            "modules/application/use-cases/context-management/tests/headless-context-rebuild.unit.test.ts",
            "modules/application/use-cases/context-management/index.ts",
            "modules/application/use-cases/context-management/README.md",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessContextPlanTaskStore.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-context-plan-task-store.unit.test.ts",
            "modules/adapters/persistence/system-builder/README.md",
            "modules/hosts/shared/composition/headlessContextRebuild.ts",
            "modules/hosts/shared/composition/tests/headless-context-result-execution.unit.test.ts",
            "modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts",
            "modules/hosts/desktop/composition/composeDesktopHost.ts",
            "modules/hosts/desktop/composition/README.md",
            "modules/hosts/server/composition/composeManagedAgentReads.ts",
            "modules/hosts/server/composition/composeServerHost.ts",
            "modules/hosts/server/README.md",
            "modules/hosts/server/composition/README.md",
            "dev-tools/scripts/qualification/visual-composer/managed-headless-browser-plan-approval.ts",
            "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-headless.e2e.spec.ts",
            "dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/contracts/headless/tests/headless-context-query-contract.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-query-execution.unit.test.ts",
            "modules/application/use-cases/context-management/tests/headless-context-task.unit.test.ts",
            "modules/contracts/headless/tests/headless-context-query-preview.unit.test.ts",
            "modules/application/use-cases/context-management/tests/headless-context-query-preview.unit.test.ts",
            "modules/contracts/headless/tests/headless-context-rebuild.unit.test.ts",
            "modules/application/use-cases/context-management/tests/headless-context-rebuild.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-context-plan-task-store.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-result-execution.unit.test.ts",
            "modules/hosts/desktop/composition/tests/desktop-headless-reads.unit.test.ts",
            "modules/hosts/server/composition/tests/managed-headless-agent-reads.unit.test.ts",
            "dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts",
        ),
    },
    "headless-context-installed-query-worker": {
        "interpreter": "python",
        "automatic_sources": (
            "modules/adapters/runtime/python/worker/tasks/context_artifact_operation.py",
            "modules/adapters/runtime/python/worker/tests/test_context_artifact_operation.py",
            "dev-tools/scripts/qualification/run_trained_context_qualification.py",
            "dev-tools/scripts/qualification/tests/test_trained_context_qualification.py",
            "dev-tools/scripts/qualification/trained_context_fixture.py",
            "docs/operations/headless-context-query-runtime-evidence.json",
        ),
        "sources": (
            "modules/adapters/runtime/python/worker/models.py",
            "modules/adapters/runtime/python/worker/tasks/context_artifact_operation.py",
            "modules/adapters/runtime/python/worker/tests/test_context_artifact_operation.py",
            "modules/adapters/runtime/python/worker/tests/test_context_generation.py",
            "modules/adapters/runtime/python/worker/README.md",
            "dev-tools/scripts/qualification/run_trained_context_qualification.py",
            "dev-tools/scripts/qualification/tests/test_trained_context_qualification.py",
            "dev-tools/scripts/qualification/trained_context_fixture.py",
            "docs/operations/headless-context-query-runtime-evidence.json",
        ),
        "command": ("-u", "-m", "unittest", "-v",
            "modules.adapters.runtime.python.worker.tests.test_context_artifact_operation",
            "modules.adapters.runtime.python.worker.tests.test_context_generation",
            "dev-tools/scripts/qualification/tests/test_trained_context_qualification.py"),
    },
    "headless-context-artifact-lifecycle": {
        "automatic_sources": (
            "modules/application/use-cases/context-management/approved-context-query-owner.ts",
            "modules/application/use-cases/context-management/context-browser.use-cases.ts",
            "modules/application/use-cases/context-management/tests/context-approved-query.unit.test.ts",
            "modules/application/ports/context-management/approved-context-query-owner.port.ts",
            "modules/adapters/runtime/python/context-management/createPythonContextArtifactRuntimeAdapter.ts",
            "modules/adapters/runtime/python/context-management/tests/createPythonContextArtifactRuntimeAdapter.unit.test.ts",
        ),
        "sources": (
            "modules/application/use-cases/context-management/approved-context-query-owner.ts",
            "modules/application/use-cases/context-management/context-browser.use-cases.ts",
            "modules/application/use-cases/context-management/tests/context-approved-query.unit.test.ts",
            "modules/application/use-cases/context-management/tests/context-browser.use-cases.unit.test.ts",
            "modules/application/use-cases/context-management/README.md",
            "modules/application/ports/context-management/approved-context-query-owner.port.ts",
            "modules/application/ports/context-management/index.ts",
            "modules/application/ports/context-management/context-artifact-runtime.port.ts",
            "modules/application/ports/context-management/README.md",
            "modules/contracts/runtime/context-retrieval.ts",
            "modules/contracts/runtime/README.md",
            "modules/adapters/runtime/python/context-management/createPythonContextArtifactRuntimeAdapter.ts",
            "modules/adapters/runtime/python/context-management/tests/createPythonContextArtifactRuntimeAdapter.unit.test.ts",
            "modules/adapters/runtime/python/README.md",
            "modules/hosts/desktop/composition/composeDesktopContextManagementFeature.ts",
            "modules/hosts/desktop/composition/README.md",
            "modules/hosts/server/composition/composeServerHost.ts",
            "modules/hosts/server/README.md",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/application/use-cases/context-management/tests/context-approved-query.unit.test.ts",
            "modules/adapters/runtime/python/context-management/tests/createPythonContextArtifactRuntimeAdapter.unit.test.ts",
            "modules/application/services/runtime/tests/owned-task-reconciler.service.unit.test.ts",
            "modules/application/use-cases/context-management/tests/context-browser.use-cases.unit.test.ts",
        ),
    },
    "headless-context-result-bytes": {
        "automatic_sources": (
            "modules/application/ports/context-management/context-result-byte-storage.port.ts",
            "modules/adapters/storage/filesystem/artifact-store/verifiedPublicationStream.ts",
            "modules/adapters/storage/filesystem/artifact-store/createFilesystemContextResultByteStorageAdapter.ts",
            "modules/adapters/storage/filesystem/artifact-store/createFilesystemIngestionFileByteStorageAdapter.ts",
            "modules/adapters/storage/filesystem/artifact-store/tests/context-result-byte-storage.integration.test.ts",
            "modules/adapters/storage/filesystem/artifact-store/createFilesystemContextResultOutputSourceAdapter.ts",
        ),
        "sources": (
            "modules/application/ports/context-management/context-result-byte-storage.port.ts",
            "modules/application/ports/context-management/README.md",
            "modules/adapters/storage/filesystem/artifact-store/verifiedPublicationStream.ts",
            "modules/adapters/storage/filesystem/artifact-store/createFilesystemContextResultOutputSourceAdapter.ts",
            "modules/adapters/storage/filesystem/artifact-store/createFilesystemContextResultByteStorageAdapter.ts",
            "modules/adapters/storage/filesystem/artifact-store/createFilesystemIngestionFileByteStorageAdapter.ts",
            "modules/adapters/storage/filesystem/artifact-store/tests/context-result-byte-storage.integration.test.ts",
            "modules/adapters/storage/filesystem/artifact-store/tests/ingestion-file-byte-storage.integration.test.ts",
            "modules/adapters/storage/filesystem/artifact-store/index.ts",
            "modules/adapters/storage/filesystem/artifact-store/README.md",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/adapters/storage/filesystem/artifact-store/tests/context-result-byte-storage.integration.test.ts",
            "modules/adapters/storage/filesystem/artifact-store/tests/ingestion-file-byte-storage.integration.test.ts",
        ),
    },
    "headless-context-result-save-contract": {
        "automatic_sources": (
            "modules/contracts/headless/headless-context-result-plan.ts",
            "modules/contracts/headless/tests/headless-context-result-plan.unit.test.ts",
            "modules/application/use-cases/context-management/headless-context-saved.use-case.ts",
            "modules/application/use-cases/context-management/tests/headless-context-saved.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-result-execution.unit.test.ts",
        ),
        "sources": (
            "modules/contracts/headless/headless-context-result-plan.ts",
            "modules/contracts/headless/tests/headless-context-result-plan.unit.test.ts",
            "modules/application/use-cases/context-management/headless-context-saved.use-case.ts",
            "modules/application/use-cases/context-management/tests/headless-context-saved.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-result-execution.unit.test.ts",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/contracts/headless/tests/headless-context-result-plan.unit.test.ts",
            "modules/application/use-cases/context-management/tests/headless-context-saved.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-result-execution.unit.test.ts",
        ),
    },
    "headless-context-result-save-bootstrap": {
        "automatic_sources": (
            "modules/hosts/shared/composition/tests/headless-context-result-bootstrap.unit.test.ts",
        ),
        "sources": (
            "apps/server/src/createServer.ts",
            "modules/hosts/shared/composition/tests/headless-context-result-bootstrap.unit.test.ts",
        ),
        "command": (
            "dev-tools/helpers/run_vitest_checks.mjs", "--",
            "modules/hosts/shared/composition/tests/headless-context-result-bootstrap.unit.test.ts",
        ),
    },
    "headless-context-result-save-owner": {
        "automatic_sources": (
            "modules/application/ports/context-management/context-result-save-admission.port.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessContextResultStore.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-context-result-store.unit.test.ts",
            "modules/hosts/shared/composition/headlessContextResults.ts",
        ),
        "sources": (
            "modules/application/ports/context-management/context-result-save-admission.port.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessContextResultStore.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-context-result-store.unit.test.ts",
            "modules/hosts/shared/composition/headlessContextResults.ts",
            "modules/hosts/desktop/composition/composeDesktopArtifactFeature.ts",
            "modules/hosts/desktop/composition/composeDesktopContextManagementFeature.ts",
            "modules/hosts/desktop/composition/composeDesktopHost.ts",
            "modules/hosts/desktop/composition/README.md",
            "modules/hosts/server/composition/composeServerHost.ts",
            "modules/hosts/server/composition/README.md",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/application/use-cases/context-management/tests/context-approved-start.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-context-result-store.unit.test.ts",
            "modules/adapters/storage/filesystem/artifact-store/tests/context-result-byte-storage.integration.test.ts",
        ),
    },
    "headless-context-owned-start": {
        "automatic_sources": (
            "modules/application/use-cases/context-management/context-generation.use-case.ts",
            "modules/application/use-cases/context-management/approved-context-generation-admission.ts",
            "modules/application/use-cases/context-management/tests/context-approved-start.unit.test.ts",
            "modules/application/ports/context-management/approved-context-generation-admission.port.ts",
            "modules/application/ports/context-management/index.ts",
        ),
        "sources": (
            "modules/application/use-cases/context-management/context-generation.use-case.ts",
            "modules/application/use-cases/context-management/approved-context-generation-admission.ts",
            "modules/application/use-cases/context-management/tests/context-approved-start.unit.test.ts",
            "modules/application/use-cases/context-management/tests/context-generation.use-case.unit.test.ts",
            "modules/application/use-cases/context-management/tests/context-browser.use-cases.unit.test.ts",
            "modules/application/use-cases/context-management/README.md",
            "modules/application/ports/context-management/approved-context-generation-admission.port.ts",
            "modules/application/ports/context-management/index.ts",
            "modules/application/ports/context-management/README.md",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/application/use-cases/context-management/tests/context-approved-start.unit.test.ts",
            "modules/application/use-cases/context-management/tests/context-generation.use-case.unit.test.ts",
            "modules/application/use-cases/context-management/tests/context-browser.use-cases.unit.test.ts",
            "modules/application/services/runtime/tests/owned-task-reconciler.service.unit.test.ts",
            "modules/application/services/runtime/tests/task-power-lifecycle.service.unit.test.ts",
        ),
    },
    "headless-context-input-preview": {
        "automatic_sources": (
            "modules/contracts/headless/headless-context-preview.ts",
            "modules/contracts/headless/tests/headless-context-preview.unit.test.ts",
            "modules/application/use-cases/context-management/headless-context-preview.use-case.ts",
            "modules/application/use-cases/context-management/tests/headless-context-preview.unit.test.ts",
            "modules/application/ports/model/model-registry.port.ts",
            "modules/adapters/persistence/model/createLocalModelRegistryAdapter.ts",
            "modules/adapters/persistence/model/tests/local-model-registry.adapter.unit.test.ts",
            "modules/hosts/shared/composition/headlessContextPreview.ts",
            "modules/hosts/shared/composition/tests/headless-context-preview.unit.test.ts",
        ),
        "sources": (
            "modules/contracts/headless/headless-context-preview.ts",
            "modules/contracts/headless/tests/headless-context-preview.unit.test.ts",
            "modules/contracts/headless/headless-read-request.ts",
            "modules/contracts/headless/headless-read-result.ts",
            "modules/contracts/headless/index.ts",
            "modules/application/use-cases/context-management/headless-context-preview.use-case.ts",
            "modules/application/use-cases/context-management/tests/headless-context-preview.unit.test.ts",
            "modules/application/ports/model/model-registry.port.ts",
            "modules/adapters/persistence/model/createLocalModelRegistryAdapter.ts",
            "modules/adapters/persistence/model/tests/local-model-registry.adapter.unit.test.ts",
            "modules/hosts/shared/composition/headlessContextPreview.ts",
            "modules/hosts/shared/composition/tests/headless-context-preview.unit.test.ts",
            "modules/hosts/server/composition/README.md",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/contracts/headless/tests/headless-context-preview.unit.test.ts",
            "modules/application/use-cases/context-management/tests/headless-context-preview.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-preview.unit.test.ts",
            "modules/adapters/persistence/model/tests/local-model-registry.adapter.unit.test.ts",
        ),
    },
    "managed-headless-browser-live-fixture": {
        "automatic_sources": (
            "dev-tools/scripts/qualification/visual-composer/headless-dataset-runtime-worker.py",
            "dev-tools/scripts/qualification/tests/test_headless_dataset_runtime_worker.py",
            "dev-tools/scripts/qualification/visual-composer/managed-headless-browser-consent.ts",
            "dev-tools/scripts/qualification/visual-composer/managed-headless-browser-plan-approval.ts",
        ),
        "sources": (
            "dev-tools/scripts/qualification/visual-composer/headless-dataset-runtime-worker.py",
            "dev-tools/scripts/qualification/tests/test_headless_dataset_runtime_worker.py",
            "dev-tools/scripts/qualification/tests/managed-reference-lifecycle.unit.test.mjs",
            "dev-tools/scripts/qualification/visual-composer/managed-reference-lifecycle.mjs",
            "dev-tools/scripts/qualification/visual-composer/managed-headless-browser-consent.ts",
            "dev-tools/scripts/qualification/visual-composer/managed-headless-browser-plan-approval.ts",
            "dev-tools/scripts/qualification/visual-composer/managed-reference-host.ts",
            "dev-tools/scripts/qualification/visual-composer/managed-reference-server-entry.ts",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "dev-tools/scripts/qualification/tests/managed-reference-lifecycle.unit.test.mjs",
            "modules/adapters/transport/api-express/headless/tests/managed-browser-consent-route.integration.test.ts",
        ),
    },
    "managed-headless-live-fixture": {
        "automatic_sources": (
            "dev-tools/scripts/qualification/visual-composer/managed-headless-agent.ts",
        ),
        "sources": (
            "dev-tools/scripts/qualification/visual-composer/managed-headless-agent.ts",
            "dev-tools/scripts/qualification/visual-composer/managed-headless-plan-staging.ts",
            "dev-tools/scripts/qualification/visual-composer/managed-reference-host.ts",
            "apps/server/src/createServer.ts",
            "apps/server/README.md",
            "modules/hosts/server/composition/composeServerHost.ts",
            "modules/hosts/server/composition/composeManagedSavedState.ts",
            "modules/hosts/server/composition/composeManagedAgentReads.ts",
            "modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts",
            "modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "dev-tools/scripts/qualification/tests/managed-reference-lifecycle.unit.test.mjs",
            "modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts",
        ),
    },
    "managed-headless-browser-documents": {
        "automatic_sources": (
            "modules/hosts/server/composition/createManagedHeadlessBrowserDocuments.ts",
        ),
        "sources": (
            "modules/hosts/server/composition/createManagedHeadlessBrowserDocuments.ts",
            "modules/hosts/server/composition/tests/managed-headless-browser-documents.unit.test.ts",
            "modules/hosts/server/composition/README.md",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/hosts/server/composition/tests/managed-headless-browser-documents.unit.test.ts",
            "modules/application/services/ui-control/tests/ui-control-authority.unit.test.ts",
        ),
    },
    "managed-headless-browser-consent": {
        "automatic_sources": (
            "modules/hosts/server/composition/composeManagedBrowserConsent.ts",
        ),
        "sources": (
            "modules/application/services/ui-control/ui-control-authority.service.ts",
            "modules/hosts/server/composition/composeManagedBrowserConsent.ts",
            "modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts",
            "modules/application/services/ui-control/tests/ui-control-authority.unit.test.ts",
        ),
    },
    "managed-headless-browser-consent-http": {
        "automatic_sources": (
            "modules/adapters/transport/api-express/headless/registerManagedBrowserConsentRoute.ts",
        ),
        "sources": (
            "modules/contracts/headless/managed-browser-consent.ts",
            "modules/contracts/headless/managed-browser-plan-approval.ts",
            "modules/contracts/headless/managed-browser-presentation.ts",
            "modules/contracts/headless/index.ts",
            "modules/adapters/transport/api-express/headless/registerManagedBrowserConsentRoute.ts",
            "modules/adapters/transport/api-express/headless/tests/managed-browser-consent-route.integration.test.ts",
            "modules/adapters/transport/api-express/security/apiRouteSecurityPolicy.ts",
            "modules/adapters/transport/api-express/README.md",
            "modules/hosts/server/composition/composeServerHost.ts",
            "modules/hosts/server/composition/composeManagedBrowserConsent.ts",
            "apps/server/src/createServer.ts",
            "apps/server/README.md",
            "modules/adapters/transport/api-express/security/createExpressOrganizationAuthorizationMiddleware.ts",
            "modules/adapters/transport/api-express/security/createExpressOrganizationAuthorizationMiddleware.unit.test.ts",
            "modules/hosts/server/security/createManagedSavedStateAuthorizationAudit.ts",
            "modules/hosts/server/security/tests/managed-saved-state-authorization-audit.unit.test.ts",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/adapters/transport/api-express/headless/tests/managed-browser-consent-route.integration.test.ts",
            "modules/adapters/transport/api-express/security/security-enforcement.unit.test.ts",
            "apps/server/src/tests/server-postgres-selection.unit.test.ts",
            "modules/adapters/transport/api-express/security/createExpressOrganizationAuthorizationMiddleware.unit.test.ts",
            "modules/hosts/server/security/tests/managed-saved-state-authorization-audit.unit.test.ts",
            "modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts",
        ),
    },
    "managed-headless-browser-consent-ui": {
        "automatic_sources": (
            "apps/thin-client/src/features/workspace/hooks/useManagedBrowserTakeover.ts",
        ),
        "sources": (
            "apps/thin-client/src/App.tsx",
            "apps/thin-client/src/pages/SettingsPage.tsx",
            "apps/thin-client/src/components/layout/AppShell.tsx",
            "apps/thin-client/src/pages/SystemBuilderPage.tsx",
            "apps/thin-client/src/tests/app-shell-visible-page.ui.test.tsx",
            "apps/thin-client/src/features/workspace/hooks/useActiveWorkspace.tsx",
            "apps/thin-client/src/features/workspace/hooks/useManagedBrowserTakeover.ts",
            "apps/thin-client/src/features/workspace/hooks/tests/managed-browser-takeover.ui.test.tsx",
            "apps/thin-client/src/features/workspace/api/managedBrowserConsentClient.ts",
            "apps/thin-client/src/features/workspace/api/tests/managed-browser-plan-approval.unit.test.ts",
            "apps/thin-client/src/pages/ArtifactsPage.tsx",
            "apps/thin-client/src/features/artifact-upload/components/ArtifactIngestionFeature.tsx",
            "apps/thin-client/README.md",
            "apps/desktop/src/renderer/App.tsx",
            "apps/desktop/src/renderer/features/settings/components/HeadlessPlanApprovals.tsx",
            "apps/desktop/src/renderer/features/settings/tests/recent-headless-chat-tasks.ui.test.tsx",
            "modules/ui/shared/headless/HeadlessPlanApprovalDialog.tsx",
            "modules/ui/shared/takeover/PresentedWindowResource.tsx",
        ),
        "command": (
            "dev-tools/helpers/run_vitest_checks.mjs", "--",
            "apps/thin-client/src/features/workspace/hooks/tests/managed-browser-takeover.ui.test.tsx",
            "apps/thin-client/src/features/workspace/tests/workspace-gate.unit.test.tsx",
            "apps/thin-client/src/tests/app-shell-visible-page.ui.test.tsx",
            "apps/desktop/src/renderer/tests/desktop-window-takeover.ui.test.tsx",
            "apps/thin-client/src/features/workspace/api/tests/managed-browser-plan-approval.unit.test.ts",
            "apps/desktop/src/renderer/features/settings/tests/recent-headless-chat-tasks.ui.test.tsx",
        ),
    },
    "managed-headless-agent-window": {
        "automatic_sources": (
            "modules/contracts/headless/managed-headless-window.ts",
        ),
        "sources": (
            "modules/contracts/headless/managed-headless-window.ts",
            "modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts",
            "modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts",
            "modules/adapters/transport/api-express/security/apiRouteSecurityPolicy.ts",
            "modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts",
            "modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts",
            "modules/adapters/transport/headless-mcp/README.md",
            "apps/server/src/createServer.ts",
            "apps/server/README.md",
            "modules/hosts/server/composition/composeManagedBrowserConsent.ts",
            "modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts",
            "modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts",
            "modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts",
            "modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts",
        ),
    },
    "managed-headless-browser-presentation": {
        "automatic_sources": (
            "modules/hosts/server/composition/createManagedBrowserPresentation.ts",
        ),
        "sources": (
            "modules/hosts/server/composition/createManagedBrowserPresentation.ts",
            "modules/hosts/server/composition/tests/managed-browser-presentation.unit.test.ts",
            "modules/hosts/server/composition/README.md",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/hosts/server/composition/tests/managed-browser-presentation.unit.test.ts",
            "modules/application/services/ui-control/tests/ui-control-delivery.unit.test.ts",
        ),
    },
    "managed-headless-browser-presentation-host": {
        "automatic_sources": (
            "modules/hosts/server/composition/composeManagedBrowserPresentationResources.ts",
        ),
        "sources": (
            "modules/hosts/server/composition/composeManagedBrowserPresentationResources.ts",
            "modules/hosts/server/composition/composeManagedBrowserConsent.ts",
            "modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts",
            "modules/hosts/server/composition/composeServerHost.ts",
            "modules/hosts/server/composition/README.md",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts",
            "apps/server/src/tests/server-postgres-selection.unit.test.ts",
        ),
    },
    "managed-headless-agent-server": {
        "automatic_sources": (
            "modules/hosts/server/composition/composeManagedAgentReads.ts",
        ),
        "sources": (
            "apps/server/src/createServer.ts",
            "apps/server/src/tests/server-postgres-selection.unit.test.ts",
            "apps/server/README.md",
            "modules/hosts/server/composition/composeServerHost.ts",
            "modules/hosts/server/composition/composeManagedSavedState.ts",
            "modules/hosts/server/composition/composeManagedAgentReads.ts",
            "modules/hosts/server/composition/tests/managed-headless-agent-reads.unit.test.ts",
            "modules/hosts/server/composition/composeManagedHeadlessAuthoring.ts",
            "modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts",
            "modules/adapters/transport/api-express/security/apiRouteSecurityPolicy.ts",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "apps/server/src/tests/server-postgres-selection.unit.test.ts",
            "modules/hosts/server/composition/tests/managed-headless-agent-reads.unit.test.ts",
            "modules/adapters/transport/api-express/headless/tests/managed-saved-state-routes.integration.test.ts",
        ),
    },
    "managed-saved-state-browser": {
        "automatic_sources": (
            "apps/thin-client/src/features/system-builder/api/observeManagedSavedSystems.ts",
            "apps/thin-client/src/features/system-builder/api/observeManagedSavedSystems.unit.test.ts",
        ),
        "sources": (
            "apps/thin-client/src/features/system-builder/api/observeManagedSavedSystems.ts",
            "apps/thin-client/src/features/system-builder/api/observeManagedSavedSystems.unit.test.ts",
            "apps/thin-client/src/pages/SystemBuilderPage.tsx",
            "apps/thin-client/README.md",
            "apps/thin-client/src/features/model-management/api/apiModelManagementClient.ts",
            "dev-tools/helpers/tests/test_control_plane.py",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "apps/thin-client/src/features/system-builder/api/observeManagedSavedSystems.unit.test.ts",
            "apps/thin-client/tests/api-model-management-client-timeout.unit.test.ts",
        ),
    },
    "managed-saved-state-browser-ui": {
        "automatic_sources": (
            "apps/thin-client/src/features/system-builder/api/observeManagedSavedSystems.ts",
        ),
        "sources": (
            "apps/thin-client/src/security/pairedDeviceTokenStore.ts",
            "apps/thin-client/src/security/tests/paired-device-token-store.unit.test.ts",
            "modules/ui/shared/system-builder/SystemBuilderWorkspace.tsx",
            "modules/ui/shared/system-builder/SystemManagementWorkspace.tsx",
            "modules/ui/shared/system-builder/tests/SystemBuilderWorkspace.interaction.ui.test.tsx",
            "modules/ui/shared/system-builder/tests/SystemManagementWorkspace.interaction.ui.test.tsx",
        ),
        "command": (
            "dev-tools/helpers/run_vitest_checks.mjs", "--",
            "apps/thin-client/src/security/tests/paired-device-token-store.unit.test.ts",
            "modules/ui/shared/system-builder/tests/SystemBuilderWorkspace.interaction.ui.test.tsx",
            "modules/ui/shared/system-builder/tests/SystemManagementWorkspace.interaction.ui.test.tsx",
        ),
    },
    "managed-headless-client-policy": {
        "automatic_sources": (
            "modules/hosts/server/security/resolveManagedHeadlessClientPolicy.ts",
        ),
        "sources": (
            "modules/hosts/server/security/resolveManagedHeadlessClientPolicy.ts",
            "modules/hosts/server/security/tests/managed-headless-client-policy.unit.test.ts",
            "modules/adapters/security/oidc/createOidcBearerTokenVerifierAdapter.ts",
            "modules/adapters/security/oidc/tests/oidc-bearer-token-verifier.unit.test.ts",
            "modules/hosts/server/README.md",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/hosts/server/security/tests/managed-headless-client-policy.unit.test.ts",
            "modules/adapters/security/oidc/tests/oidc-bearer-token-verifier.unit.test.ts",
        ),
    },
    "managed-headless-transactional-authoring": {
        "automatic_sources": (
            "modules/hosts/server/composition/composeManagedHeadlessAuthoring.ts",
        ),
        "sources": (
            "modules/hosts/server/composition/composeManagedHeadlessAuthoring.ts",
            "modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts",
            "modules/hosts/server/composition/composeManagedHeadlessPlanApprovals.ts",
            "modules/hosts/shared/composition/headlessPlanReview.ts",
            "modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts",
            "modules/hosts/server/composition/tests/managed-headless-authoring.unit.test.ts",
            "modules/hosts/server/composition/README.md",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/hosts/server/composition/tests/managed-headless-authoring.unit.test.ts",
            "modules/application/use-cases/system-builder/tests/headless-system-authoring.unit.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-operation-store.unit.test.ts",
            "modules/hosts/desktop/composition/tests/desktop-headless-connection.unit.test.ts",
        ),
    },
    "managed-headless-agent-routes": {
        "automatic_sources": (
            "modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts",
        ),
        "sources": (
            "modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts",
            "modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts",
            "modules/adapters/transport/api-express/security/apiRouteSecurityPolicy.ts",
            "modules/adapters/transport/api-express/README.md",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts",
            "modules/adapters/transport/api-express/security/security-enforcement.unit.test.ts",
        ),
    },
    "managed-saved-state-replay": {
        "automatic_sources": (
            "modules/adapters/transport/api-express/headless/registerManagedSavedStateRoutes.ts",
            "modules/hosts/server/composition/composeManagedSavedState.ts",
            "modules/hosts/server/security/createManagedSavedStateAuthorizationAudit.ts",
        ),
        "sources": (
            "apps/server/src/createServer.ts",
            "apps/server/src/tests/server-postgres-selection.unit.test.ts",
            "modules/adapters/transport/api-express/security/apiRouteSecurityPolicy.ts",
            "modules/adapters/transport/api-express/security/createExpressOrganizationAuthorizationMiddleware.ts",
            "modules/adapters/transport/api-express/headless/registerManagedSavedStateRoutes.ts",
            "modules/adapters/transport/api-express/headless/tests/managed-saved-state-routes.integration.test.ts",
            "modules/hosts/server/composition/composeServerHost.ts",
            "modules/hosts/server/composition/composeManagedSavedState.ts",
            "modules/hosts/server/composition/README.md",
            "modules/hosts/server/security/createManagedSavedStateAuthorizationAudit.ts",
            "modules/hosts/server/security/tests/managed-saved-state-authorization-audit.unit.test.ts",
            "modules/adapters/persistence/postgres/postgres-database.ts",
            "modules/adapters/persistence/postgres/tests/postgres-database.unit.test.ts",
            "modules/adapters/persistence/postgres/tests/postgres-database.live.integration.test.ts",
            "modules/adapters/persistence/postgres/README.md",
            "modules/adapters/persistence/system-builder/createStructuredSystemBuilderRepository.ts",
            "modules/application/use-cases/system-builder/headless-committed-changes.use-case.ts",
            "dev-tools/helpers/tests/test_control_plane.py",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "apps/server/src/tests/server-postgres-selection.unit.test.ts",
            "modules/adapters/transport/api-express/headless/tests/managed-saved-state-routes.integration.test.ts",
            "modules/hosts/server/security/tests/managed-saved-state-authorization-audit.unit.test.ts",
            "modules/adapters/persistence/postgres/tests/postgres-database.unit.test.ts",
            "modules/adapters/persistence/postgres/tests/postgres-database.live.integration.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-system-builder-repository.unit.test.ts",
            "modules/application/use-cases/system-builder/tests/headless-committed-changes.unit.test.ts",
        ),
    },
    "managed-headless-delivery-fixture": {
        "automatic_sources": (
            "dev-tools/scripts/qualification/visual-composer/managed-headless-delivery.ts",
        ),
        "sources": (
            "dev-tools/scripts/qualification/visual-composer/managed-headless-delivery.ts",
            "dev-tools/scripts/qualification/visual-composer/managed-reference-host.ts",
        ),
        "command": (
            "--test", "--",
            "dev-tools/scripts/qualification/tests/managed-reference-lifecycle.unit.test.mjs",
            "dev-tools/scripts/qualification/tests/managed-assets-restart-loader.unit.test.mjs",
        ),
    },
    "headless-desktop-window-renderer": {
        "companion_to": "headless-desktop-takeover-controls",
        "sources": (
            "apps/desktop/src/renderer/tests/desktop-window-takeover.ui.test.tsx",
            "apps/desktop/src/renderer/features/workspace/hooks/useActiveWorkspaceTakeover.ts",
            "apps/desktop/src/renderer/App.tsx",
        ),
        "command": (
            "dev-tools/helpers/run_vitest_checks.mjs", "--",
            "apps/desktop/src/renderer/tests/desktop-window-takeover.ui.test.tsx",
        ),
    },
    "headless-desktop-takeover-controls": {
        "automatic_sources": (
            "modules/ui/shared/takeover/PresentedWindowResource.tsx",
            "modules/hosts/desktop/composition/tests/desktop-ui-control.unit.test.ts",
            "modules/hosts/desktop/composition/composeDesktopUiControl.ts",
            "modules/ui/shared/takeover/WindowTakeoverControls.tsx",
            "apps/desktop/src/main/desktopUiControlIpc.ts",
            "apps/desktop/src/main/tests/desktop-ui-control-ipc.unit.test.ts",
            "modules/ui/shared/takeover/windowTakeoverController.ts",
            "modules/ui/shared/takeover/tests/window-takeover-controller.unit.test.ts",
        ),
        "sources": (
            "modules/hosts/desktop/composition/README.md",
            "modules/ui/shared/README.md",
            "modules/ui/shared/takeover/PresentedWindowResource.tsx",
            "modules/hosts/desktop/composition/tests/desktop-ui-control.unit.test.ts",
            "apps/desktop/src/main/desktopUiControlIpc.ts",
            "apps/desktop/src/main/tests/desktop-ui-control-ipc.unit.test.ts",
            "apps/desktop/src/renderer/App.tsx",
            "apps/desktop/src/renderer/components/layout/AppShell.tsx",
            "apps/desktop/src/renderer/pages/SystemBuilderPage.tsx",
            "apps/desktop/src/renderer/features/workspace/hooks/useActiveWorkspaceTakeover.ts",
            "modules/hosts/desktop/composition/composeDesktopUiControl.ts",
            "modules/hosts/desktop/composition/desktopHeadlessAudit.ts",
            "modules/hosts/desktop/composition/tests/desktop-headless-audit.unit.test.ts",
            "modules/application/services/ui-control/ui-control-delivery.service.ts",
            "modules/ui/shared/components/ModalDialog.tsx",
            "modules/ui/shared/styles/components/shell.css",
            "modules/ui/shared/system-builder/SystemBuilderWorkspace.tsx",
            "modules/ui/shared/takeover/windowTakeoverController.ts",
            "modules/ui/shared/takeover/WindowTakeoverControls.tsx",
            "modules/ui/shared/takeover/WindowTakeoverContext.tsx",
            "modules/ui/shared/takeover/tests/window-takeover-controller.unit.test.ts",
            "modules/ui/shared/takeover/tests/window-takeover-controls.interaction.test.tsx",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/hosts/desktop/composition/tests/desktop-ui-control.unit.test.ts",
            "apps/desktop/src/main/tests/desktop-ui-control-ipc.unit.test.ts",
            "modules/ui/shared/takeover/tests/window-takeover-controller.unit.test.ts",
            "modules/ui/shared/takeover/tests/window-takeover-controls.interaction.test.tsx",
            "modules/ui/shared/components/tests/ModalDialog.unit.test.tsx",
            "modules/hosts/desktop/composition/tests/desktop-headless-audit.unit.test.ts",
        ),
    },
    "headless-desktop-takeover-startup": {
        "companion_to": "headless-desktop-takeover-controls",
        "sources": (
            "apps/desktop/tests/forge-packaging-boundaries.unit.test.ts",
            "apps/desktop/src/main/index.ts",
            "apps/desktop/src/main/desktopMainWindowMenu.ts",
            "apps/desktop/src/main/tests/desktop-main-window-menu.unit.test.ts",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "apps/desktop/tests/forge-packaging-boundaries.unit.test.ts",
            "apps/desktop/src/main/tests/desktop-main-window-menu.unit.test.ts",
        ),
    },
    "headless-desktop-takeover-draft": {
        "companion_to": "headless-desktop-takeover-controls",
        "sources": (
            "modules/ui/shared/system-builder/SystemBuilderWorkspace.tsx",
            "modules/ui/shared/system-builder/tests/SystemBuilderWorkspace.interaction.ui.test.tsx",
            "apps/desktop/src/renderer/pages/SystemBuilderPage.tsx",
        ),
        "command": (
            "dev-tools/helpers/run_vitest_checks.mjs", "--",
            "modules/ui/shared/system-builder/tests/SystemBuilderWorkspace.interaction.ui.test.tsx",
        ),
    },
    "headless-ui-control-authority": {
        "sources": (
            "modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts",
            "modules/hosts/server/composition/composeServerHost.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessContextPlanTaskStore.ts",
            "modules/hosts/desktop/composition/composeDesktopHost.ts",
            "modules/application/use-cases/context-management/README.md",
            "modules/application/use-cases/context-management/headless-context-presentation.use-case.ts",
            "modules/application/use-cases/context-management/tests/headless-context-presentation.unit.test.ts",
            "modules/application/use-cases/context-management/index.ts",
            "modules/hosts/shared/composition/headlessContextPresentation.ts",
            "modules/hosts/shared/composition/tests/headless-context-presentation.unit.test.ts",
            "modules/contracts/headless/ui-control-delivery.ts",
            "modules/contracts/headless/tests/ui-control-delivery.unit.test.ts",
            "modules/application/use-cases/ingestion-acquisition/headless-data-presentation.use-case.ts",
            "modules/hosts/shared/composition/headlessDataPresentation.ts",
            "modules/hosts/shared/composition/tests/headless-data-presentation.unit.test.ts",
            "modules/adapters/persistence/ingestion/createStructuredHeadlessDatasetPlanTaskStore.ts",
            "modules/adapters/persistence/ingestion/tests/structured-headless-dataset-plan-task-store.unit.test.ts",
            "modules/contracts/headless/ui-control-authority.ts",
            "modules/contracts/headless/index.ts",
            "modules/contracts/headless/tests/ui-control-authority-contract.unit.test.ts",
            "modules/application/services/ui-control/ui-control-authority.service.ts",
            "modules/application/services/ui-control/tests/ui-control-authority.unit.test.ts",
        ),
        "automatic_sources": (
            "modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts",
            "modules/application/use-cases/context-management/headless-context-presentation.use-case.ts",
            "modules/application/use-cases/context-management/tests/headless-context-presentation.unit.test.ts",
            "modules/hosts/shared/composition/headlessContextPresentation.ts",
            "modules/hosts/shared/composition/tests/headless-context-presentation.unit.test.ts",
            "modules/application/use-cases/ingestion-acquisition/headless-data-presentation.use-case.ts",
            "modules/hosts/shared/composition/headlessDataPresentation.ts",
            "modules/hosts/shared/composition/tests/headless-data-presentation.unit.test.ts",
            "modules/contracts/headless/ui-control-authority.ts",
            "modules/contracts/headless/tests/ui-control-authority-contract.unit.test.ts",
            "modules/application/services/ui-control/ui-control-authority.service.ts",
            "modules/application/services/ui-control/tests/ui-control-authority.unit.test.ts",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts",
            "modules/contracts/headless/tests/ui-control-delivery.unit.test.ts",
            "modules/application/use-cases/context-management/tests/headless-context-presentation.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-context-presentation.unit.test.ts",
            "modules/hosts/shared/composition/tests/headless-data-presentation.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/structured-headless-dataset-plan-task-store.unit.test.ts",
            "modules/contracts/headless/tests/ui-control-authority-contract.unit.test.ts",
            "modules/application/services/ui-control/tests/ui-control-authority.unit.test.ts",
        ),
    },
    "desktop-headless-chat-task-settings": {
        "sources": (
            "apps/desktop/src/renderer/features/settings/components/RecentHeadlessChatTasks.tsx",
            "apps/desktop/src/renderer/features/settings/tests/recent-headless-chat-tasks.ui.test.tsx",
        ),
        "automatic_sources": (
            "apps/desktop/src/renderer/features/settings/components/RecentHeadlessChatTasks.tsx",
            "apps/desktop/src/renderer/features/settings/tests/recent-headless-chat-tasks.ui.test.tsx",
        ),
        "command": ("dev-tools/helpers/run_vitest_checks.mjs", "--",
                    "apps/desktop/src/renderer/features/settings/tests/recent-headless-chat-tasks.ui.test.tsx"),
    },
    "headless-workflow-metadata": {
        "sources": (
            "modules/application/services/system-run-workflow/conversation-workflow-handler.service.ts",
            "modules/application/services/system-run-workflow/tests/conversation-workflow-handler.unit.test.ts",
            "modules/application/ports/system-run-workflow/headless-turn-reservation.port.ts",
            "modules/application/use-cases/system-run-workflow/headless-approved-conversation-dispatch.use-case.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessTurnReservation.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-turn-reservation.unit.test.ts",
            "modules/application/ports/conversations/conversation-operation-repository.port.ts",
            "modules/application/ports/execution-runs/execution-run-repository.port.ts",
            "modules/adapters/persistence/execution-runs/createLocalExecutionRunRepositoryAdapters.ts",
            "modules/contracts/execution-runs/execution-run-normalization.ts",
            "modules/contracts/execution-runs/execution-run-provenance.ts",
            "modules/application/ports/conversations/delegated-conversation-turn-admission.port.ts",
            "modules/application/ports/conversations/conversation-session-repository.port.ts",
            "modules/application/ports/conversational-execution/conversation-turn-invocation.port.ts",
            "modules/adapters/persistence/conversations/createLocalDelegatedConversationTurnAdmission.ts",
            "modules/adapters/persistence/conversations/createLocalConversationRepositoryAdapters.ts",
            "modules/adapters/persistence/conversations/local-conversation-record-store.ts",
            "modules/adapters/persistence/conversations/tests/local-conversation-repositories.unit.test.ts",
            "modules/adapters/persistence/conversations/tests/local-delegated-turn-admission.unit.test.ts",
            "modules/adapters/runtime/conversational-text-generation/python-conversational-text-generation.adapter.ts",
            "modules/adapters/runtime/conversational-text-generation/tests/python-conversational-text-generation.adapter.unit.test.ts",
            "modules/application/use-cases/conversations/submit-conversation-turn.use-case.ts",
            "modules/application/use-cases/conversations/tests/conversation-turn-phase13-prompt7.unit.test.ts",
            "modules/application/services/conversational-execution/conversation-turn-invocation-orchestrator.service.ts",
            "modules/application/services/conversational-execution/tests/conversational-execution-services.unit.test.ts",
            "modules/application/use-cases/system-run-workflow/headless-workflow-metadata.use-case.ts",
            "modules/application/use-cases/system-run-workflow/tests/headless-workflow-metadata.unit.test.ts",
            "modules/application/use-cases/system-run-workflow/headless-conversation-status.use-case.ts",
            "modules/application/use-cases/system-run-workflow/tests/headless-conversation-status.unit.test.ts",
        ),
        "automatic_sources": (
            "modules/application/services/system-run-workflow/conversation-workflow-handler.service.ts",
            "modules/application/services/system-run-workflow/tests/conversation-workflow-handler.unit.test.ts",
            "modules/application/use-cases/system-run-workflow/headless-workflow-metadata.use-case.ts",
            "modules/application/use-cases/system-run-workflow/tests/headless-workflow-metadata.unit.test.ts",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/adapters/persistence/system-builder/tests/structured-headless-turn-reservation.unit.test.ts",
            "modules/application/services/system-run-workflow/tests/conversation-workflow-handler.unit.test.ts",
            "modules/adapters/persistence/conversations/tests/local-conversation-repositories.unit.test.ts",
            "modules/adapters/persistence/conversations/tests/local-delegated-turn-admission.unit.test.ts",
            "modules/adapters/runtime/conversational-text-generation/tests/python-conversational-text-generation.adapter.unit.test.ts",
            "modules/application/use-cases/conversations/tests/conversation-turn-phase13-prompt7.unit.test.ts",
            "modules/application/services/conversational-execution/tests/conversational-execution-services.unit.test.ts",
            "modules/application/use-cases/system-run-workflow/tests/headless-workflow-metadata.unit.test.ts",
            "modules/application/use-cases/system-run-workflow/tests/headless-conversation-status.unit.test.ts",
            "modules/application/use-cases/system-run-workflow/tests/system-run-workflow-use-cases.unit.test.ts",
        ),
    },
    "headless-data-task-status": {
        "automatic_sources": (
            "modules/contracts/headless/headless-data-task-status.ts",
            "modules/contracts/headless/headless-data-local-file.ts",
            "modules/contracts/headless/headless-data-provider-file.ts",
            "modules/contracts/headless/headless-data-app-selection.ts",
            "modules/hosts/desktop/composition/composeDesktopHeadlessLocalFileSelection.ts",
            "apps/desktop/src/main/desktopHeadlessLocalFileSelectionIpc.ts",
            "apps/desktop/src/renderer/features/artifact-upload/components/ArtifactIngestionFeature.tsx",
            "apps/desktop/src/renderer/features/artifact-upload/api/desktopIngestionTaskClient.ts",
            "modules/ui/shared/data-management/GuidedIngestionTaskPanel.tsx",
            "modules/application/use-cases/ingestion-acquisition/headless-ingestion-status.use-case.ts",
            "modules/application/use-cases/ingestion-acquisition/headless-local-file-selection.use-case.ts",
            "modules/adapters/persistence/ingestion/createStructuredHeadlessLocalFileSelectionRepository.ts",
            "modules/application/use-cases/ingestion-acquisition/governed-ingestion-tasks.use-case.ts",
            "modules/application/use-cases/ingestion-acquisition/ingestion-file-publication.service.ts",
            "modules/adapters/persistence/ingestion/createStructuredHeadlessLocalFilePlanStepStore.ts",
            "modules/application/use-cases/register-artifact-from-repo.use-case.ts",
            "modules/application/ports/ingestion/ingestion-acquisition-repository.port.ts",
            "modules/adapters/persistence/ingestion/createStructuredIngestionAcquisitionRepository.ts",
            "modules/hosts/shared/composition/composeIngestionAcquisitionRepository.ts",
            "modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts",
            "modules/hosts/server/composition/composeManagedHeadlessPlanApprovals.ts",
            "modules/contracts/headless/managed-browser-plan-approval.ts",
        ),
        "sources": (
            "modules/contracts/headless/headless-data-task-status.ts",
            "modules/contracts/headless/headless-data-local-file.ts",
            "modules/contracts/headless/headless-data-provider-file.ts",
            "modules/contracts/headless/headless-data-app-selection.ts",
            "modules/contracts/headless/index.ts",
            "modules/contracts/headless/tests/headless-data-task-status.unit.test.ts",
            "modules/contracts/headless/tests/headless-data-local-file.unit.test.ts",
            "modules/application/use-cases/ingestion-acquisition/headless-ingestion-status.use-case.ts",
            "modules/application/use-cases/ingestion-acquisition/tests/headless-ingestion-status.unit.test.ts",
            "modules/application/ports/ingestion/headless-local-file-selection.port.ts",
            "modules/application/use-cases/ingestion-acquisition/headless-local-file-selection.use-case.ts",
            "modules/application/use-cases/ingestion-acquisition/tests/headless-local-file-selection.unit.test.ts",
            "modules/adapters/persistence/ingestion/createStructuredHeadlessLocalFileSelectionRepository.ts",
            "modules/application/use-cases/ingestion-acquisition/governed-ingestion-tasks.use-case.ts",
            "modules/application/use-cases/ingestion-acquisition/tests/governed-ingestion-tasks.unit.test.ts",
            "modules/application/use-cases/register-artifact-from-repo.use-case.ts",
            "modules/application/use-cases/tests/register-artifact-from-repo.use-case.unit.test.ts",
            "modules/application/ports/ingestion/ingestion-acquisition-repository.port.ts",
            "modules/application/ports/ingestion/README.md",
            "modules/adapters/persistence/ingestion/createStructuredIngestionAcquisitionRepository.ts",
            "modules/adapters/persistence/ingestion/tests/structured-ingestion-acquisition-repository.unit.test.ts",
            "modules/hosts/shared/composition/composeIngestionAcquisitionRepository.ts",
            "modules/application/use-cases/ingestion-acquisition/ingestion-file-publication.service.ts",
            "modules/application/ports/ingestion/ingestion-file-publication.port.ts",
            "modules/hosts/desktop/composition/composeDesktopHeadlessLocalFileSelection.ts",
            "modules/hosts/desktop/composition/composeDesktopIngestionFeature.ts",
            "modules/hosts/desktop/composition/tests/composeDesktopIngestionFeature.unit.test.ts",
            "modules/hosts/desktop/composition/composeDesktopHost.ts",
            "modules/hosts/desktop/composition/composeDesktopHeadlessConnection.ts",
            "modules/hosts/desktop/composition/tests/desktop-headless-local-file-selection.unit.test.ts",
            "apps/desktop/src/main/desktopHeadlessLocalFileSelectionIpc.ts",
            "apps/desktop/src/main/tests/desktop-headless-local-file-selection-ipc.unit.test.ts",
            "apps/desktop/src/main/index.ts",
            "apps/desktop/src/preload/exposedApi.ts",
            "apps/desktop/src/renderer/lib/desktopApi.ts",
            "apps/desktop/src/renderer/features/artifact-upload/components/ArtifactIngestionFeature.tsx",
            "apps/desktop/src/renderer/features/artifact-upload/api/desktopIngestionTaskClient.ts",
            "modules/ui/shared/data-management/GuidedIngestionTaskPanel.tsx",
            "modules/ui/shared/data-management/tests/GuidedIngestionTaskPanel.interaction.ui.test.tsx",
            "modules/adapters/persistence/ingestion/createStructuredHeadlessLocalFilePlanStepStore.ts",
            "modules/adapters/persistence/ingestion/tests/structured-headless-local-file-plan-step-store.unit.test.ts",
            "modules/contracts/headless/headless-system-management.ts",
            "modules/contracts/headless/headless-plan-review-wire.ts",
            "modules/contracts/headless/headless-plan-step-wire.ts",
            "modules/contracts/headless/desktop-headless-plan-approval.ts",
            "modules/contracts/headless/managed-browser-plan-approval.ts",
            "modules/contracts/headless/tests/headless-system-management.unit.test.ts",
            "modules/ui/shared/headless/HeadlessPlanApprovalDialog.tsx",
            "modules/ui/shared/headless/tests/HeadlessPlanApprovalDialog.interaction.ui.test.tsx",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-operation-store.unit.test.ts",
            "modules/adapters/persistence/ingestion/createStructuredIngestionFilePublicationRepository.ts",
            "modules/adapters/persistence/ingestion/tests/structured-ingestion-file-publication-repository.unit.test.ts",
            "modules/hosts/shared/composition/headlessPlanReview.ts",
            "modules/hosts/desktop/composition/composeDesktopHeadlessPlanReview.ts",
            "modules/hosts/desktop/composition/composeDesktopHeadlessPlanApprovals.ts",
            "modules/hosts/desktop/composition/desktopHeadlessAudit.ts",
            "modules/hosts/desktop/composition/tests/desktop-headless-audit.unit.test.ts",
            "modules/hosts/desktop/composition/tests/desktop-headless-connection.unit.test.ts",
            "modules/hosts/server/composition/composeManagedHeadlessPlanReview.ts",
            "modules/hosts/server/composition/composeManagedHeadlessPlanApprovals.ts",
            "modules/hosts/server/composition/composeServerHost.ts",
            "modules/hosts/server/composition/tests/managed-headless-authoring.unit.test.ts",
            "modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts",
            "modules/adapters/transport/api-express/headless/tests/managed-browser-consent-route.integration.test.ts",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/contracts/headless/tests/headless-data-task-status.unit.test.ts",
            "modules/contracts/headless/tests/headless-data-local-file.unit.test.ts",
            "modules/application/use-cases/ingestion-acquisition/tests/headless-ingestion-status.unit.test.ts",
            "modules/application/use-cases/ingestion-acquisition/tests/headless-local-file-selection.unit.test.ts",
            "modules/application/use-cases/ingestion-acquisition/tests/governed-ingestion-tasks.unit.test.ts",
            "modules/application/use-cases/tests/register-artifact-from-repo.use-case.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/structured-ingestion-acquisition-repository.unit.test.ts",
            "modules/hosts/desktop/composition/tests/desktop-headless-local-file-selection.unit.test.ts",
            "modules/hosts/desktop/composition/tests/composeDesktopIngestionFeature.unit.test.ts",
            "modules/hosts/desktop/composition/tests/desktopStartupLazyComposition.unit.test.ts",
            "apps/desktop/src/main/tests/desktop-headless-local-file-selection-ipc.unit.test.ts",
            "modules/ui/shared/data-management/tests/GuidedIngestionTaskPanel.interaction.ui.test.tsx",
            "modules/adapters/persistence/ingestion/tests/structured-headless-local-file-plan-step-store.unit.test.ts",
            "modules/contracts/headless/tests/headless-system-management.unit.test.ts",
            "modules/ui/shared/headless/tests/HeadlessPlanApprovalDialog.interaction.ui.test.tsx",
            "modules/adapters/persistence/system-builder/tests/structured-headless-operation-store.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/structured-ingestion-file-publication-repository.unit.test.ts",
            "modules/hosts/desktop/composition/tests/desktop-headless-audit.unit.test.ts",
            "modules/hosts/desktop/composition/tests/desktop-headless-connection.unit.test.ts",
            "modules/hosts/server/composition/tests/managed-headless-authoring.unit.test.ts",
            "modules/adapters/transport/api-express/headless/tests/managed-headless-agent-routes.integration.test.ts",
            "modules/adapters/transport/api-express/headless/tests/managed-browser-consent-route.integration.test.ts",
        ),
    },
    "headless-approved-dataset-task-wiring": {
        "automatic_sources": (
            "modules/contracts/headless/headless-dataset-result-plan.ts",
            "modules/contracts/headless/headless-dataset-task-review.ts",
            "modules/contracts/runtime/dataset-preparation.ts",
            "modules/application/use-cases/ingestion-acquisition/headless-dataset-task-review.use-case.ts",
            "modules/application/ports/dataset-version/dataset-version-commit-admission.port.ts",
            "modules/application/services/dataset-version/dataset-version-finalization.service.ts",
            "modules/adapters/persistence/ingestion/createStructuredHeadlessDatasetResultStore.ts",
            "modules/adapters/persistence/dataset-version/createStructuredDatasetVersionRepository.ts",
            "dev-tools/scripts/qualification/visual-composer/managed-reference-host.ts",
            "dev-tools/scripts/qualification/visual-composer/managed-headless-browser-plan-approval.ts",
            "dev-tools/scripts/qualification/visual-composer/managed-reference-server-entry.ts",
            "modules/contracts/headless/headless-dataset-plan.ts",
            "modules/contracts/headless/headless-dataset-task-status.ts",
            "modules/adapters/persistence/ingestion/createStructuredHeadlessDatasetPlanTaskStore.ts",
            "modules/application/use-cases/ingestion-acquisition/headless-dataset-task-status.use-case.ts",
            "modules/hosts/shared/composition/headlessPlanReview.ts",
        ),
        "sources": (
            "modules/contracts/headless/headless-dataset-result-plan.ts",
            "modules/contracts/headless/headless-dataset-task-review.ts",
            "modules/contracts/headless/tests/headless-dataset-result-plan.unit.test.ts",
            "modules/contracts/headless/tests/headless-dataset-task-review.unit.test.ts",
            "modules/contracts/runtime/dataset-preparation.ts",
            "modules/adapters/runtime/python/worker/README.md",
            "modules/application/use-cases/ingestion-acquisition/headless-dataset-task-review.use-case.ts",
            "modules/application/use-cases/ingestion-acquisition/tests/headless-dataset-task-review.unit.test.ts",
            "modules/application/ports/dataset-version/dataset-version-commit-admission.port.ts",
            "modules/application/ports/dataset-version/index.ts",
            "modules/application/ports/dataset-version/README.md",
            "modules/application/services/dataset-version/dataset-version-finalization.service.ts",
            "modules/application/services/dataset-version/tests/dataset-version-finalization.service.unit.test.ts",
            "modules/adapters/persistence/ingestion/createStructuredHeadlessDatasetResultStore.ts",
            "modules/adapters/persistence/ingestion/tests/structured-headless-dataset-result-store.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/headless-reviewed-dataset-hosts.integration.test.ts",
            "modules/adapters/persistence/dataset-version/createStructuredDatasetVersionRepository.ts",
            "dev-tools/scripts/qualification/visual-composer/managed-reference-host.ts",
            "dev-tools/scripts/qualification/visual-composer/managed-headless-browser-plan-approval.ts",
            "dev-tools/scripts/qualification/visual-composer/managed-reference-server-entry.ts",
            "modules/contracts/headless/headless-dataset-plan.ts",
            "modules/contracts/headless/headless-dataset-task-status.ts",
            "modules/contracts/headless/tests/headless-dataset-plan.unit.test.ts",
            "modules/contracts/headless/tests/headless-dataset-task-status.unit.test.ts",
            "modules/contracts/headless/headless-system-management.ts",
            "modules/contracts/headless/headless-plan-step-wire.ts",
            "modules/contracts/headless/headless-plan-review-wire.ts",
            "modules/contracts/headless/desktop-headless-plan-approval.ts",
            "modules/contracts/headless/managed-browser-plan-approval.ts",
            "modules/adapters/persistence/ingestion/createStructuredHeadlessDatasetPlanTaskStore.ts",
            "modules/adapters/persistence/ingestion/tests/structured-headless-dataset-plan-task-store.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/headless-approved-dataset-hosts.integration.test.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts",
            "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-operation-store.unit.test.ts",
            "modules/application/use-cases/ingestion-acquisition/headless-dataset-task-status.use-case.ts",
            "modules/application/use-cases/ingestion-acquisition/tests/headless-dataset-task-status.unit.test.ts",
            "modules/hosts/shared/composition/headlessPlanReview.ts",
            "modules/ui/shared/headless/HeadlessPlanApprovalDialog.tsx",
            "modules/ui/shared/headless/tests/HeadlessPlanApprovalDialog.interaction.ui.test.tsx",
            "apps/server/src/createServer.ts",
            "apps/thin-client/src/features/workspace/api/managedBrowserConsentClient.ts",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/contracts/headless/tests/headless-dataset-result-plan.unit.test.ts",
            "modules/contracts/headless/tests/headless-dataset-task-review.unit.test.ts",
            "modules/application/use-cases/ingestion-acquisition/tests/headless-dataset-task-review.unit.test.ts",
            "modules/application/services/dataset-version/tests/dataset-version-finalization.service.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/structured-headless-dataset-result-store.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/headless-reviewed-dataset-hosts.integration.test.ts",
            "modules/adapters/persistence/dataset-version/tests/structured-dataset-version-repository.unit.test.ts",
            "modules/contracts/headless/tests/headless-dataset-plan.unit.test.ts",
            "modules/contracts/headless/tests/headless-dataset-task-status.unit.test.ts",
            "modules/contracts/headless/tests/headless-system-management.unit.test.ts",
            "modules/application/use-cases/ingestion-acquisition/tests/headless-dataset-task-status.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/structured-headless-dataset-plan-task-store.unit.test.ts",
            "modules/adapters/persistence/ingestion/tests/headless-approved-dataset-hosts.integration.test.ts",
            "modules/adapters/persistence/system-builder/tests/structured-headless-operation-store.unit.test.ts",
            "modules/ui/shared/headless/tests/HeadlessPlanApprovalDialog.interaction.ui.test.tsx",
        ),
    },
    "headless-dataset-preview-contract": {
        "automatic_sources": (
            "modules/contracts/headless/headless-dataset-preparation.ts",
            "modules/contracts/headless/headless-protocol.ts",
            "modules/contracts/headless/tests/headless-dataset-preparation.unit.test.ts",
            "modules/application/use-cases/ingestion-acquisition/headless-dataset-preparation.use-case.ts",
        ),
        "sources": (
            "modules/contracts/headless/headless-dataset-preparation.ts",
            "modules/contracts/headless/headless-protocol.ts",
            "modules/contracts/headless/tests/headless-dataset-preparation.unit.test.ts",
            "modules/contracts/headless/headless-read-request.ts",
            "modules/contracts/headless/tests/headless-read-request.unit.test.ts",
            "modules/application/use-cases/ingestion-acquisition/headless-dataset-preparation.use-case.ts",
            "modules/application/use-cases/ingestion-acquisition/tests/headless-dataset-preparation.unit.test.ts",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/contracts/headless/tests/headless-dataset-preparation.unit.test.ts",
            "modules/contracts/headless/tests/headless-read-request.unit.test.ts",
            "modules/application/use-cases/ingestion-acquisition/tests/headless-dataset-preparation.unit.test.ts",
        ),
    },
    "headless-dataset-owned-start": {
        "automatic_sources": (
            "modules/application/use-cases/prepare-training-dataset-from-artifacts.use-case.ts",
            "modules/application/use-cases/tests/prepare-training-dataset-local-admission.unit.test.ts",
            "modules/application/ports/runtime/local-dataset-preparation-admission.port.ts",
        ),
        "sources": (
            "modules/application/use-cases/prepare-training-dataset-from-artifacts.use-case.ts",
            "modules/application/use-cases/tests/prepare-training-dataset-local-admission.unit.test.ts",
            "modules/application/use-cases/tests/prepare-training-dataset-from-artifacts.use-case.unit.test.ts",
            "modules/application/use-cases/tests/prepare-training-dataset-quality-policy.unit.test.ts",
            "modules/application/use-cases/tests/prepare-training-dataset-source-isolation.integration.test.ts",
            "modules/application/use-cases/tests/prepare-training-dataset-version-finalization.unit.test.ts",
            "modules/application/ports/runtime/local-dataset-preparation-admission.port.ts",
            "modules/application/ports/runtime/index.ts",
            "modules/application/ports/runtime/README.md",
            "modules/application/use-cases/README.md",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/application/use-cases/tests/prepare-training-dataset-local-admission.unit.test.ts",
            "modules/application/use-cases/tests/prepare-training-dataset-from-artifacts.use-case.unit.test.ts",
            "modules/application/use-cases/tests/prepare-training-dataset-quality-policy.unit.test.ts",
            "modules/application/use-cases/tests/prepare-training-dataset-source-isolation.integration.test.ts",
            "modules/application/use-cases/tests/prepare-training-dataset-version-finalization.unit.test.ts",
        ),
    },
    "headless-data-definition-witnesses": {
        "automatic_sources": ("dev-tools/scripts/qualification/tests/meaningful-journey-reporting.unit.test.ts",),
        "sources": (
            "dev-tools/scripts/qualification/tests/meaningful-journey-reporting.unit.test.ts",
            "docs/operations/comprehensive-ui-automation-current-census.json",
            "docs/operations/headless-dataset-preparation-preview-census-history.json",
            "docs/operations/headless-dataset-task-census-history.json",
        ),
        "command": ("dev-tools/helpers/run_vitest_checks.mjs", "--",
                    "dev-tools/scripts/qualification/tests/meaningful-journey-reporting.unit.test.ts"),
    },
    "headless-data-desktop-plan-qualification": {
        "companion_to": "headless-data-task-status",
        "sources": ("dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-headless.e2e.spec.ts",),
        # Existing joint Data-source + host-file admission owns this exact case;
        # the host file alone cannot select the primary Data check or companion.
        "automatic_coverage_sources": ("dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-headless.e2e.spec.ts",),
        "command": (
            "--preserve-symlinks", "--preserve-symlinks-main", "node_modules/@playwright/test/cli.js", "test",
            "--config=dev-tools/config/playwright.visual-composer.config.ts", "--project=packaged-desktop",
            "--workers=1", "--grep", "reviews an MCP plan in the app popup and reports the exact decision",
            "packaged-desktop-headless.e2e.spec.ts",
        ),
        "timeout": 420,
    },
    "headless-system-builder-semantic-edits": {
        "sources": (
            "modules/application/ports/system-builder/headless-operation-store.port.ts",
            "modules/application/use-cases/system-builder/headless-system-authoring.use-case.ts",
            "modules/application/use-cases/system-builder/tests/headless-system-authoring.unit.test.ts",
            "modules/hosts/shared/composition/composeSystemBuilder.ts",
            "modules/application/use-cases/system-builder/headless-committed-changes.use-case.ts",
            "modules/application/use-cases/system-builder/tests/headless-committed-changes.unit.test.ts",
            "modules/application/use-cases/system-builder/headless-semantic-edit-draft.ts",
            "modules/application/use-cases/system-builder/headless-semantic-edit.use-case.ts",
            "modules/application/use-cases/system-builder/index.ts",
            "modules/application/use-cases/system-builder/system-builder-use-cases.ts",
            "modules/application/use-cases/system-builder/tests/headless-semantic-edit.unit.test.ts",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/contracts/headless/tests/headless-semantic-batch.unit.test.ts",
            "modules/contracts/headless/tests/headless-system-management.unit.test.ts",
            "modules/application/use-cases/system-builder/tests/headless-committed-changes.unit.test.ts",
            "modules/application/use-cases/system-builder/tests/headless-semantic-edit.unit.test.ts",
            "modules/application/use-cases/system-builder/tests/headless-system-authoring.unit.test.ts",
            "modules/application/use-cases/system-builder/tests/system-builder-use-cases.unit.test.ts",
        ),
    },
    "managed-assets-restart-loader": {
        "automatic_sources": MANAGED_ASSETS_RESTART_LOADER_FILES,
        "sources": MANAGED_ASSETS_RESTART_LOADER_FILES,
        "command": (
            "--test", "--",
            "dev-tools/scripts/qualification/tests/managed-assets-restart-loader.unit.test.mjs",
            "dev-tools/scripts/qualification/tests/managed-reference-lifecycle.unit.test.mjs",
            "dev-tools/scripts/qualification/tests/visual-composer-host-lifecycle.unit.test.mjs",
        ),
    },
    "published-form-host-definitions": {
        "automatic_sources": FORM_HOST_DEFINITIONS,
        "sources": FORM_HOST_DEFINITIONS,
        "command": (
            "--import", "tsx", "--test", "--",
            "dev-tools/scripts/qualification/tests/form-composer-host-definitions.unit.test.mjs",
        ),
    },
    "published-form-desktop-bridge": {
        "sources": (
            "apps/desktop/src/preload/exposedApi.ts",
            "apps/desktop/src/preload/tests/publishedSystemFormBridge.unit.test.ts",
            "apps/desktop/src/renderer/features/system-builder/api/desktopSystemPublishedFormClient.ts",
            "apps/desktop/src/renderer/lib/desktopApi.ts",
            "apps/desktop/src/renderer/pages/SystemBuilderPage.tsx",
            "modules/ui/shared/system-builder/SystemPublishedFormClient.ts",
            "modules/ui/shared/system-builder/index.ts",
        ),
        "command": (
            "--import", "tsx", "--test", "--test-concurrency=1", "--",
            "apps/desktop/src/preload/tests/publishedSystemFormBridge.unit.test.ts",
            "apps/desktop/tests/desktop-webpack-tsconfig.unit.test.ts",
        ),
    },
    "published-form-editor-interactions": {
        "sources": (
            "modules/ui/shared/system-builder/SystemBuilderWorkspace.tsx",
            "modules/ui/shared/system-builder/SystemFormComposerView.tsx",
            "modules/ui/shared/system-builder/SystemComposerClickEditor.tsx",
            "modules/ui/shared/system-builder/tests/SystemFormComposerStyling.interaction.ui.test.tsx",
            "modules/ui/shared/system-builder/tests/SystemBuilderWorkspace.interaction.ui.test.tsx",
        ),
        "command": (
            "dev-tools/helpers/run_vitest_checks.mjs", "--",
            "modules/ui/shared/system-builder/tests/SystemComposerStructureEditor.interaction.ui.test.tsx",
            "modules/ui/shared/system-builder/tests/SystemFormComposerStyling.interaction.ui.test.tsx",
            "modules/ui/shared/system-builder/tests/SystemBuilderWorkspace.interaction.ui.test.tsx",
        ),
    },
    "headless-composer-draft-witnesses": {
        "automatic_sources": (
            "dev-tools/helpers/tests/ui-coverage-census.unit.test.mjs",
        ),
        "sources": (
            "modules/ui/shared/notifications/tests/notificationMigrationInventory.ts",
            "modules/ui/shared/notifications/tests/notificationMigrationGuard.unit.test.ts",
            "docs/operations/comprehensive-ui-automation-current-census.json",
            "dev-tools/helpers/tests/ui-coverage-census.unit.test.mjs",
            "dev-tools/helpers/ui_coverage_census.mjs",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/ui/shared/notifications/tests/notificationMigrationGuard.unit.test.ts",
            "dev-tools/helpers/tests/ui-coverage-census.unit.test.mjs",
        ),
    },
    "published-form-editor-styles": {
        "companion_to": "published-form-editor-interactions",
        "sources": (
            "modules/ui/shared/styles/components/system-composer.css",
            "modules/ui/shared/styles/components/feature-surfaces.css",
            "modules/ui/shared/styles/tests/system-builder-style-tokens.unit.test.ts",
        ),
        "command": ("--import", "tsx", "--test", "--", "modules/ui/shared/styles/tests/system-builder-style-tokens.unit.test.ts"),
    },
    "system-composition-preview-management-interaction": {
        "automatic_sources": (
            "modules/ui/shared/system-builder/SystemCompositionPreview.tsx",
            "modules/ui/shared/system-builder/tests/SystemCompositionPreview.unit.test.tsx",
        ),
        "sources": (
            "modules/ui/shared/system-builder/SystemCompositionPreview.tsx",
            "modules/ui/shared/system-builder/tests/SystemCompositionPreview.unit.test.tsx",
        ),
        "command": (
            "dev-tools/helpers/run_vitest_checks.mjs", "--",
            "modules/ui/shared/system-builder/tests/SystemManagementWorkspace.interaction.ui.test.tsx",
        ),
    },
    "system-composition-preview-model": {
        "companion_to": "system-composition-preview-management-interaction",
        "sources": (
            "modules/ui/shared/system-builder/SystemCompositionPreview.tsx",
            "modules/ui/shared/system-builder/tests/SystemCompositionPreview.unit.test.tsx",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "modules/ui/shared/system-builder/tests/SystemCompositionPreview.unit.test.tsx",
        ),
    },
    "asset-library-definition-dialog": {
        "companion_to": "asset-authoring-ui",
        "sources": (
            "apps/desktop/src/renderer/features/asset-library/components/AssetLibraryFeature.tsx",
            "apps/thin-client/src/features/asset-library/components/AssetLibraryFeature.tsx",
            "apps/desktop/src/renderer/features/asset-library/tests/asset-library-feature.unit.test.tsx",
            "apps/thin-client/src/features/asset-library/tests/asset-library-feature.unit.test.tsx",
            "modules/ui/shared/asset-library/assetLibraryDetailPanels.tsx",
            "modules/ui/shared/asset-library/tests/assetLibraryDetailPanels.unit.test.tsx",
        ),
        "command": (
            "--import", "tsx", "--test", "--",
            "apps/desktop/src/renderer/features/asset-library/tests/asset-library-feature.unit.test.tsx",
            "apps/thin-client/src/features/asset-library/tests/asset-library-feature.unit.test.tsx",
            "modules/ui/shared/asset-library/tests/assetLibraryDetailPanels.unit.test.tsx",
        ),
    },
    "published-form-browser-client": {
        "sources": (
            "apps/thin-client/src/features/system-builder/api/thinClientSystemPublishedFormClient.ts",
            "apps/thin-client/src/features/system-builder/api/thinClientSystemPublishedFormClient.unit.test.ts",
            "apps/thin-client/src/pages/SystemBuilderPage.tsx",
        ),
        "command": (
            "--import", "tsx", "--test", "--test-concurrency=1", "--",
            "apps/thin-client/src/features/system-builder/api/thinClientSystemPublishedFormClient.unit.test.ts",
        ),
    },
    "published-form-host-composition": {
        "sources": (
            "modules/hosts/shared/composition/composePublishedSystemForms.ts",
            "modules/hosts/shared/composition/tests/compose-published-system-forms.unit.test.ts",
            "modules/hosts/shared/composition/tests/form-submission-recovery.unit.test.ts",
            "modules/hosts/shared/composition/tests/fixtures/form-submission-recovery-child.ts",
        ),
        "command": (
            "--import", "tsx", "--test", "--test-concurrency=1", "--",
            "modules/hosts/shared/composition/tests/compose-published-system-forms.unit.test.ts",
            "modules/adapters/transport/api-express/system-builder/tests/published-form-transport.unit.test.ts",
            "modules/hosts/shared/composition/tests/form-submission-recovery.unit.test.ts",
            "modules/application/use-cases/system-builder/tests/submit-released-system-form.use-case.unit.test.ts",
        ),
    },
    "published-form-host-registration": {
        "sources": (
            "modules/hosts/desktop/composition/composeDesktopHost.ts",
            "modules/hosts/server/composition/composeServerHost.ts",
            "modules/application/ports/system-build/system-build-services.port.ts",
            "modules/application/use-cases/system-build/guided-system-build.use-cases.ts",
            "modules/application/use-cases/system-build/system-build-use-cases.ts",
            "modules/application/use-cases/system-build/tests/guided-system-build.use-cases.unit.test.ts",
            "modules/application/use-cases/system-build/tests/system-build-use-cases.unit.test.ts",
            "modules/adapters/transport/api-express/system-data/registerSystemDataApiRoutes.ts",
            "modules/adapters/transport/api-express/system-data/tests/system-data-transport-parity.unit.test.ts",
            "modules/hosts/shared/composition/composeSystemData.ts",
            "modules/hosts/shared/composition/tests/managed-system-data-principal.unit.test.ts",
            "modules/hosts/desktop/composition/tests/published-form-host-registration.unit.test.ts",
            "modules/hosts/server/composition/tests/published-form-host-registration.unit.test.ts",
        ),
        "command": (
            "--import", "tsx", "--test", "--test-concurrency=1", "--",
            "modules/application/use-cases/system-build/tests/guided-system-build.use-cases.unit.test.ts",
            "modules/application/use-cases/system-build/tests/system-build-use-cases.unit.test.ts",
            "modules/adapters/transport/api-express/system-data/tests/system-data-transport-parity.unit.test.ts",
            "modules/hosts/shared/composition/tests/managed-system-data-principal.unit.test.ts",
            "modules/hosts/desktop/composition/tests/published-form-host-registration.unit.test.ts",
            "modules/hosts/server/composition/tests/published-form-host-registration.unit.test.ts",
        ),
    },
}

# A feature's support list is not complete ownership of a shared host, barrel,
# transport or multi-feature journey. Explicit profiles and the existing exact
# closed-scope guards retain their full registered sources.
_SHARED_HEADLESS_SUPPORT_SOURCES = frozenset((
    "modules/contracts/settings/index.ts",
    "apps/desktop/src/preload/exposedApi.ts",
    "modules/hosts/shared/composition/headlessTrainingPlanInputs.ts",
    "modules/hosts/shared/composition/composeHeadlessTrainingResources.ts",
    "modules/adapters/runtime/python/worker/app.py",
    "modules/adapters/runtime/python/worker/models.py",
    "modules/contracts/headless/index.ts",
    "modules/contracts/headless/headless-read-request.ts",
    "modules/contracts/headless/headless-read-result.ts",
    "modules/contracts/headless/headless-system-management.ts",
    "modules/hosts/desktop/composition/composeDesktopHost.ts",
    "modules/hosts/server/composition/composeServerHost.ts",
    "modules/hosts/desktop/composition/composeDesktopHeadlessReads.ts",
    "modules/hosts/server/composition/composeManagedAgentReads.ts",
    "modules/hosts/shared/composition/headlessPlanReview.ts",
    "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository.ts",
    "modules/adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore.ts",
    "modules/hosts/shared/composition/headlessModelTrainingExecution.ts",
    "modules/contracts/headless/headless-plan-step-wire.ts",
    "modules/hosts/README.md",
    "modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts",
    "modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts",
    "modules/adapters/transport/headless-mcp/generateHeadlessMcpToolReference.mts",
    "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-headless.e2e.spec.ts",
))
for _identity, _profile in PUBLISHED_FORM_CHECKS.items():
    _support = set(_profile.get("sources", ()))
    if _SHARED_HEADLESS_SUPPORT_SOURCES.intersection(_support):
        _profile.setdefault("automatic_coverage_sources", tuple(dict.fromkeys(name for name in _profile["sources"]
            if name not in _SHARED_HEADLESS_SUPPORT_SOURCES)))

QUALIFICATION_PROFILES = (
    "artifact-confirmation-ui",
    "shared-forced-colors",
    "offload-resource-lifecycle",
    "model-qualification-scheduling",
    "windows-guarded-tree-probe",
    "windows-guarded-inventory-probe",
    "windows-owned-job-probe",
    "windows-file-protection-probe",
    "windows-staging-protection-probe",
    "windows-file-identity",
    "offload-restart-readiness",
    "model-file-listing",
    "model-file-delete-ack",
    "model-download-ownership",
    "notification-dismiss-focus",
    "desktop-prerequisite-bootstrap",
    "headless-data-license-discovery",
    "headless-data-license-provenance",
    "security-authority", "security-runtime", "security-records", "security-tooling",
    "functionality-browse", "functionality-tasks", "functionality-context", "functionality-outcomes",
    "functional-host-ui", "review-site", "settings-ui", "security-status-ui", "operational-ui", "asset-authoring-ui", "system-management-ui", "system-build-publication-ui", "system-runtime-conversation-ui", "system-canvas-authoring-ui", "desktop-startup-ui", "host-memory-fixture", "ingestion-publication", "ocr-provider-contract", "dataset-version-replay", "dataset-version-browser", "dataset-semantic-curation", "native-host-policy", "host-setup-policy", "comfyui-host-policy",
)


QUALIFICATION_PROFILE_PATTERNS = {
    "headless-data-license-discovery": [
        "modules/contracts/storage/huggingface-dataset-license.ts",
    ],
    "desktop-prerequisite-bootstrap": [
        "dev-tools/scripts/bootstrap/desktop-dev.mjs",
        "dev-tools/scripts/bootstrap/desktop-python.mjs",
        "dev-tools/scripts/bootstrap/desktop-python-artifact.json",
        "dev-tools/scripts/bootstrap/desktop-prerequisites.unit.test.mjs",
        "modules/hosts/desktop/composition/desktopPythonRuntimeInstallation.ts",
        "modules/adapters/runtime/python/checkPythonRuntimeInstallation.ts",
    ],
    "artifact-confirmation-ui": [
        "apps/desktop/src/renderer/features/artifact-browser/components/ArtifactBrowserFeature.tsx",
        "apps/thin-client/src/features/artifact-browser/components/ArtifactBrowserFeature.tsx",
        "apps/desktop/src/renderer/features/artifact-browser/tests/use-artifact-browser-feature.unit.test.tsx",
        "apps/thin-client/src/features/artifact-browser/tests/use-artifact-browser-feature.unit.test.tsx",
        "apps/thin-client/tests/thin-client-shell-css.unit.test.ts",
        "dev-tools/helpers/tests/test_control_plane_artifact_confirmation_profile.py"
    ],
    "shared-forced-colors": [
        "modules/ui/shared/styles/forced-colors.css",
        "modules/ui/shared/styles/tests/forced-colors-theme.unit.test.mjs",
        "dev-tools/helpers/tests/test_control_plane_forced_colors_profile.py",
        "apps/desktop/src/renderer/styles/app.css",
        "apps/thin-client/src/styles/app.css"
    ],
    "notification-dismiss-focus": [
        "modules/ui/shared/notifications/NotificationCenter.tsx",
        "modules/ui/shared/notifications/tests/notification-dismiss-focus.ui.test.tsx",
    ],
    "model-file-listing": [
        "modules/adapters/model/local/createLocalModelFileListerAdapter.ts",
        "modules/application/use-cases/model/list-model-files.use-case.ts",
        "modules/adapters/model/local/tests/createLocalModelFileListerAdapter.unit.test.ts",
        "modules/application/use-cases/model/tests/list-model-files.use-case.unit.test.ts",
    ],
    "model-file-delete-ack": [
        "modules/application/use-cases/model/delete-model-record.use-case.ts",
        "modules/application/use-cases/model/tests/delete-model-record.use-case.unit.test.ts",
        "dev-tools/helpers/tests/test_control_plane_model_file_delete_ack_profile.py",
    ],
    "model-download-ownership": [
        "modules/adapters/runtime/python/createPythonRuntimeTaskRegistryAdapter.ts",
        "modules/adapters/runtime/python/tests/createPythonRuntimeTaskRegistryAdapter.unit.test.ts",
    ],
    "offload-resource-lifecycle": ['modules/adapters/runtime/python/worker/tasks/bounded_model_inputs.py', 'modules/adapters/runtime/python/worker/tests/test_bounded_model_inputs.py', 'modules/adapters/runtime/python/worker/tasks/windows_offload_sources.py', 'modules/adapters/runtime/python/worker/tests/test_windows_offload_sources.py', 'modules/adapters/runtime/python/worker/tasks/local_model_offload.py', 'modules/adapters/runtime/python/worker/tasks/bounded_model_loader.py', 'modules/adapters/runtime/python/worker/tasks/local_text_generation.py', 'modules/adapters/runtime/python/worker/tasks/offload_recovery.py', 'modules/adapters/runtime/python/worker/tests/test_offload_recovery.py', 'dev-tools/scripts/qualification/run_offload_resource_qualification.py', 'dev-tools/scripts/qualification/tests/test_offload_resource_qualification.py', 'dev-tools/helpers/tests/test_control_plane_offload_lifecycle_profile.py', 'modules/adapters/runtime/python/worker/tasks/windows_offload_core.py', 'modules/adapters/runtime/python/worker/tasks/windows_offload_backend.py', 'modules/adapters/runtime/python/worker/tests/test_windows_offload_core.py', 'modules/adapters/runtime/python/worker/tests/test_windows_offload_backend.py', 'dev-tools/scripts/qualification/qualify_windows_offload_core.py', 'dev-tools/scripts/qualification/tests/test_windows_offload_core_qualification.py', 'dev-tools/scripts/qualification/windows_offload_core_fixture.py', 'dev-tools/scripts/qualification/tests/test_windows_offload_core_fixture.py', 'modules/adapters/runtime/python/worker/tasks/windows_offload_journal.py', 'modules/adapters/runtime/python/worker/tests/test_windows_offload_journal.py', 'dev-tools/scripts/qualification/qualify_windows_offload_journal.py', 'dev-tools/scripts/qualification/windows_offload_journal_fixture.py', 'dev-tools/scripts/qualification/tests/test_windows_offload_journal_fixture.py', 'dev-tools/scripts/qualification/tests/test_windows_offload_journal_qualification.py', 'dev-tools/scripts/qualification/qualify_windows_offload_read_binding.py', 'dev-tools/scripts/qualification/windows_offload_read_binding_fixture.py', 'dev-tools/scripts/qualification/tests/test_windows_offload_read_binding_fixture.py', 'dev-tools/scripts/qualification/tests/test_windows_offload_read_binding_qualification.py', 'modules/adapters/runtime/python/worker/tasks/windows_offload_execution.py', 'modules/adapters/runtime/python/worker/tasks/windows_offload_execution_child.py', 'modules/adapters/runtime/python/worker/tests/test_windows_offload_execution.py', 'modules/adapters/runtime/python/worker/tests/test_windows_offload_execution_child.py', 'dev-tools/scripts/qualification/qualify_windows_offload_read_session.py', 'dev-tools/scripts/qualification/windows_offload_read_session_fixture.py', 'dev-tools/scripts/qualification/tests/test_windows_offload_read_session_fixture.py', 'dev-tools/scripts/qualification/tests/test_windows_offload_read_session_qualification.py', 'dev-tools/scripts/qualification/tests/test_offload_supplier_boundary.py', 'modules/adapters/runtime/python/worker/tests/test_bounded_model_loader_native.py', 'dev-tools/scripts/qualification/qualify_windows_offload_sources.py', 'dev-tools/scripts/qualification/windows_offload_sources_fixture.py', 'dev-tools/scripts/qualification/tests/test_windows_offload_sources_fixture.py', 'modules/adapters/runtime/python/worker/tasks/windows_offload_source_ledger.py', 'modules/adapters/runtime/python/worker/tasks/windows_offload_native_session.py', 'modules/adapters/runtime/python/worker/tasks/windows_offload_source_session.py', 'modules/adapters/runtime/python/worker/tasks/windows_offload_source_session_child.py', 'dev-tools/scripts/qualification/qualify_windows_offload_source_session.py', 'dev-tools/scripts/qualification/windows_offload_source_session_fixture.py', 'modules/adapters/runtime/python/worker/tests/test_windows_offload_source_session.py', 'modules/adapters/runtime/python/worker/tests/test_windows_offload_source_session_child.py', 'dev-tools/scripts/qualification/tests/test_windows_offload_source_session_qualification.py', 'dev-tools/scripts/qualification/tests/test_windows_offload_source_session_fixture.py'],
    "model-qualification-scheduling": ['dev-tools/scripts/qualification/run_model_blocker_tests.py', 'dev-tools/scripts/qualification/tests/test_model_blocker_tests.py', 'dev-tools/helpers/tests/test_control_plane_model_scheduling_profile.py'],
    "windows-guarded-tree-probe": ['dev-tools/scripts/native/probe_windows_guarded_tree.py', 'dev-tools/scripts/native/tests/test_windows_guarded_tree_probe.py', 'dev-tools/helpers/tests/test_control_plane_tree_probe_profile.py'],
    "windows-guarded-inventory-probe": ['dev-tools/scripts/native/probe_windows_guarded_inventory.py', 'dev-tools/scripts/native/tests/test_windows_guarded_inventory_probe.py', 'dev-tools/helpers/tests/test_control_plane_inventory_probe_profile.py'],
    "windows-owned-job-probe": ['dev-tools/scripts/native/probe_windows_owned_job.py', 'dev-tools/scripts/native/tests/test_windows_owned_job_probe.py', 'dev-tools/helpers/tests/test_control_plane_owned_job_probe_profile.py'],
    "windows-file-protection-probe": ['dev-tools/scripts/native/probe_windows_file_protection.py', 'dev-tools/scripts/native/tests/test_windows_file_protection_probe.py', 'dev-tools/helpers/tests/test_control_plane_file_probe_profile.py'],
    "windows-staging-protection-probe": ['dev-tools/scripts/native/probe_windows_staging_protection.py', 'dev-tools/scripts/native/tests/test_windows_staging_protection_probe.py', 'dev-tools/helpers/tests/test_control_plane_staging_probe_profile.py'],
    "windows-file-identity": ['modules/adapters/model/local/native/windows/model_file_identity.cc', 'modules/adapters/model/local/windowsModelFileIdentityProtocol.ts', 'modules/adapters/model/local/createWindowsModelFileIdentityAdapter.ts', 'modules/adapters/model/local/tests/windows-model-file-identity.unit.test.ts', 'modules/adapters/model/local/tests/windows-model-file-identity.native.integration.test.ts', 'dev-tools/scripts/native/build_windows_model_file_identity.py', 'dev-tools/scripts/native/tests/test_build_windows_model_file_identity.py', 'dev-tools/helpers/tests/test_control_plane_windows_identity_profile.py'],
    "offload-restart-readiness": ['dev-tools/scripts/qualification/offload_guarded_restart.py', 'dev-tools/scripts/qualification/tests/test_offload_guarded_restart.py', 'dev-tools/helpers/tests/test_control_plane_offload_restart_readiness_profile.py'],
    "functional-host-ui": ['dev-tools/scripts/qualification/visual-composer/functional-host-oracles.ts', 'dev-tools/scripts/qualification/visual-composer/functional-host-launch-plan.mjs', 'dev-tools/scripts/qualification/visual-composer/functional-host-global-setup.mjs', 'dev-tools/scripts/qualification/visual-composer/functional-host-server-entry.ts', 'dev-tools/scripts/qualification/visual-composer/e2e/functional-host-common.ts', 'dev-tools/scripts/qualification/visual-composer/e2e/model-reference-host-journey.ts', 'dev-tools/scripts/qualification/tests/functional-host-oracles.unit.test.ts', 'dev-tools/scripts/qualification/tests/functional-host-launch-plan.unit.test.mjs', 'dev-tools/scripts/qualification/tests/functional-host-wiring.unit.test.mjs', 'dev-tools/config/playwright.functional-host-desktop.config.ts', 'dev-tools/config/playwright.functional-host-thin.config.ts', 'dev-tools/helpers/tests/test_control_plane_functional_host_ui_profile.py', 'dev-tools/scripts/qualification/visual-composer/functional-artifact-oracles.ts', 'dev-tools/scripts/qualification/visual-composer/e2e/artifact-lifecycle-host-journey.ts', 'dev-tools/scripts/qualification/visual-composer/e2e/artifact-host-browser-reads.ts', 'dev-tools/scripts/qualification/visual-composer/functional-artifact-read-identity.mjs', 'dev-tools/scripts/qualification/tests/functional-artifact-oracles.unit.test.ts', 'dev-tools/scripts/qualification/tests/functional-artifact-read-identity.unit.test.mjs', 'dev-tools/scripts/qualification/tests/functional-artifact-wiring.unit.test.mjs', 'dev-tools/scripts/qualification/tests/functional-publication-denial.unit.test.ts', 'dev-tools/config/playwright.functional-artifact-desktop.config.ts', 'dev-tools/config/playwright.functional-artifact-thin.config.ts', 'dev-tools/scripts/qualification/visual-composer/functional-provider-plan.mjs', 'dev-tools/scripts/qualification/visual-composer/functional-private-provider-fixture.ts', 'dev-tools/scripts/qualification/visual-composer/functional-provider-oracles.ts', 'dev-tools/scripts/qualification/visual-composer/e2e/provider-source-host-journey.ts', 'dev-tools/scripts/qualification/visual-composer/e2e/private-publication-host-journey.ts', 'dev-tools/scripts/qualification/tests/functional-provider-plan.unit.test.mjs', 'dev-tools/scripts/qualification/tests/functional-private-provider-fixture.unit.test.ts', 'dev-tools/scripts/qualification/tests/functional-provider-witness.unit.test.ts', 'dev-tools/scripts/qualification/tests/functional-provider-oracles.unit.test.ts', 'dev-tools/scripts/qualification/tests/functional-provider-wiring.unit.test.mjs', 'dev-tools/scripts/qualification/tests/fixtures/functional-provider-loader-proof.mjs', 'dev-tools/config/playwright.functional-provider-desktop.config.ts', 'dev-tools/config/playwright.functional-provider-thin.config.ts', 'dev-tools/scripts/qualification/visual-composer/private-provider-artifact-boundary.mjs', 'dev-tools/scripts/qualification/visual-composer/private-provider-test.mjs', 'dev-tools/scripts/qualification/visual-composer/private-provider-test.d.mts', 'dev-tools/scripts/qualification/visual-composer/fixed-private-provider-reporter.mjs', 'dev-tools/scripts/qualification/tests/private-provider-ui-privacy.unit.test.mjs', 'dev-tools/scripts/qualification/tests/fixtures/private-provider-failure-probe.config.mjs', 'dev-tools/scripts/qualification/tests/fixtures/private-provider-failure-probe.spec.mjs', 'dev-tools/scripts/qualification/tests/fixtures/private-provider-failure-probe-reporter.mjs'],
    "comfyui-host-policy": [
        "modules/hosts/shared/resolveComfyUiAutoInstall.ts",
        "modules/hosts/shared/resolveComfyUiAutoInstall.unit.test.ts",
    ],
    "operational-ui": [
        "apps/desktop/src/renderer/features/python-runtime/hooks/usePythonRuntimeFooter.ts",
        "apps/desktop/src/renderer/features/python-runtime/components/PythonRuntimeFooter.tsx",
        "apps/desktop/src/renderer/features/python-runtime/api/desktopPythonRuntimeClient.ts",
        "apps/desktop/src/renderer/features/python-runtime/tests/python-runtime-controls.recovery.ui.test.tsx",
        "apps/desktop/src/renderer/features/python-runtime/tests/desktop-python-runtime-client.unit.test.ts",
        "modules/ui/shared/notifications/tests/notification-center-actions.ui.test.tsx",
        "modules/ui/shared/notifications/tests/notificationMigrationInventory.ts",
        "modules/ui/shared/notifications/tests/notificationMigrationGuard.unit.test.ts",
        "dev-tools/scripts/qualification/visual-composer/e2e/operational-ui-journey.ts",
        "dev-tools/scripts/qualification/visual-composer/operational-ui-oracles.ts",
        "dev-tools/scripts/qualification/tests/operational-ui-oracles.unit.test.ts",
        "dev-tools/scripts/qualification/tests/operational-desktop-case.unit.test.ts",
        "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-operational-ui.e2e.spec.ts",
        "dev-tools/scripts/qualification/visual-composer/e2e/thin-client-operational-ui.e2e.spec.ts",
        "dev-tools/scripts/qualification/visual-composer/technical-accessibility-observation.ts",
        "dev-tools/scripts/qualification/tests/technical-accessibility-observation.unit.test.ts",
        "dev-tools/scripts/qualification/visual-composer/e2e/technical-accessibility.ts",
        "dev-tools/scripts/qualification/visual-composer/e2e/critical-surface-accessibility.ts",
        "dev-tools/scripts/qualification/tests/critical-surface-accessibility.unit.test.ts",
        "modules/ui/shared/hooks/useNavigationMenu.ts",
        "apps/desktop/src/renderer/components/layout/AppShell.tsx",
        "apps/thin-client/src/components/layout/AppShell.tsx",
        "dev-tools/config/playwright.review-site.config.ts",
        "dev-tools/scripts/qualification/visual-composer/e2e/website-acquisition-journey.ts",
        "dev-tools/scripts/qualification/visual-composer/website-acquisition-oracles.ts",
        "dev-tools/scripts/qualification/tests/website-acquisition-oracles.unit.test.ts",
        "dev-tools/scripts/qualification/visual-composer/e2e/model-training-journey.ts",
        "dev-tools/scripts/qualification/visual-composer/model-training-oracles.ts",
        "dev-tools/scripts/qualification/visual-composer/training-host-launch-plan.mjs",
        "dev-tools/scripts/qualification/visual-composer/training-host-prerequisites.py",
        "dev-tools/scripts/qualification/visual-composer/training-host-fixture.ts",
        "dev-tools/scripts/qualification/visual-composer/training-qualification-worker.py",
        "dev-tools/scripts/qualification/visual-composer/training-host-global-setup.mjs",
        "dev-tools/scripts/qualification/tests/model-training-oracles.unit.test.ts",
        "dev-tools/scripts/qualification/tests/training-host-launch-plan.unit.test.mjs",
        "dev-tools/scripts/qualification/tests/test_training_host_prerequisites.py",
        "dev-tools/scripts/qualification/tests/test_training_qualification_worker.py",
        "dev-tools/config/playwright.training-host.config.ts",
        "apps/desktop/src/renderer/features/image-generation/hooks/image-generation-draft-state.ts",
        "apps/desktop/src/renderer/features/image-generation/tests/image-generation-draft-state.unit.test.ts",
        "apps/desktop/src/renderer/features/image-generation/hooks/useImageGenerationFeature.ts",
        "dev-tools/scripts/qualification/tests/owned-native-process-exit.unit.test.mjs",
        "dev-tools/scripts/qualification/tests/test_observe_windows_process_exit.py",
        "dev-tools/scripts/qualification/visual-composer/image-generation-host-oracles.ts",
        "dev-tools/scripts/qualification/tests/image-generation-host-oracles.unit.test.ts",
        "dev-tools/scripts/qualification/visual-composer/e2e/image-generation-host-journey.ts",
        "dev-tools/scripts/qualification/visual-composer/image-host-launch-plan.mjs",
        "dev-tools/scripts/qualification/tests/image-host-launch-plan.unit.test.mjs",
        "dev-tools/scripts/qualification/visual-composer/image-host-inputs.mjs",
        "dev-tools/scripts/qualification/tests/image-host-inputs.unit.test.mjs",
        "dev-tools/scripts/qualification/visual-composer/image-host-fixture.ts",
        "dev-tools/scripts/qualification/visual-composer/image-host-input-records.ts",
        "dev-tools/scripts/qualification/tests/image-host-input-records.unit.test.ts",
        "dev-tools/scripts/qualification/visual-composer/image-host-shutdown.mjs",
        "dev-tools/scripts/qualification/tests/image-host-shutdown.unit.test.mjs",
        "dev-tools/scripts/qualification/visual-composer/image-host-server-entry.ts",
        "dev-tools/scripts/qualification/visual-composer/image-host-global-setup.mjs",
        "dev-tools/scripts/qualification/tests/image-host-wiring.unit.test.mjs",
        "dev-tools/config/playwright.image-host-desktop.config.ts",
        "dev-tools/config/playwright.image-host-thin.config.ts",
        "dev-tools/scripts/qualification/tests/image-host-preview.unit.test.ts",
        "dev-tools/scripts/qualification/visual-composer/owned-host-shutdown.mjs",
        "dev-tools/scripts/qualification/visual-composer/settings-host-launch-plan.mjs",
        "dev-tools/scripts/qualification/visual-composer/settings-host-global-setup.mjs",
        "dev-tools/scripts/qualification/visual-composer/settings-host-oracles.ts",
        "dev-tools/scripts/qualification/visual-composer/e2e/settings-host-journey.ts",
        "dev-tools/config/playwright.settings-host-desktop.config.ts",
        "dev-tools/config/playwright.settings-host-thin.config.ts",
        "dev-tools/scripts/qualification/tests/settings-host-launch-plan.unit.test.mjs",
        "dev-tools/scripts/qualification/tests/owned-host-shutdown.unit.test.mjs",
        "dev-tools/scripts/qualification/tests/settings-host-oracles.unit.test.ts",
        "dev-tools/scripts/qualification/tests/settings-host-wiring.unit.test.mjs",
        "modules/ui/shared/styles/components/home.css",
        "modules/ui/shared/styles/components/notifications.css",
        "dev-tools/scripts/qualification/visual-composer/e2e/functional-host-common.ts",
    ],
    "security-status-ui": [
        "apps/thin-client/src/features/security/hooks/useThinClientSecurity.ts",
        "apps/thin-client/src/features/security/components/SecurityStatusPanel.tsx",
        "apps/thin-client/src/features/security/hooks/tests/useThinClientSecurity.unit.test.ts",
        "apps/thin-client/src/features/security/components/SecurityStatusPanel.unit.test.tsx",
        "apps/thin-client/src/features/security/hooks/tests/useThinClientSecurity.recovery.ui.test.tsx",
        "apps/thin-client/src/security/pairedDeviceTokenStore.ts",
        "apps/thin-client/src/security/tests/paired-device-token-store.unit.test.ts",
        "apps/thin-client/src/security/securityApiClient.ts",
        "apps/thin-client/src/security/tests/securityApiClient.unit.test.ts",
        "apps/thin-client/src/security/securityErrors.ts",
        "apps/thin-client/src/security/tests/security-errors.unit.test.ts",
        "apps/thin-client/README.md",
    ],
    "settings-ui": [
        "apps/desktop/src/renderer/features/settings/hooks/useApplicationSettings.ts",
        "apps/desktop/src/renderer/features/settings/components/SettingsPanel.tsx",
        "apps/desktop/src/renderer/features/settings/components/SettingsStatusMessage.tsx",
        "apps/desktop/src/renderer/features/settings/components/SettingField.tsx",
        "apps/desktop/src/renderer/features/settings/components/SecretSettingField.tsx",
        "apps/desktop/src/renderer/features/settings/components/ModelDefaultSettingField.tsx",
        "apps/desktop/src/renderer/features/settings/api/desktopApplicationSettingsClient.ts",
        "apps/desktop/src/renderer/features/settings/tests/settings-panel.unit.test.tsx",
        "apps/desktop/src/renderer/features/settings/tests/settings-page.unit.test.tsx",
        "apps/desktop/src/renderer/features/settings/tests/settings-recovery.ui.test.tsx",
        "apps/desktop/src/renderer/features/settings/README.md",
        "apps/desktop/src/renderer/lib/applicationSettingsApi.ts",
        "apps/desktop/src/renderer/lib/application-settings-api.unit.test.ts",
        "modules/ui/shared/settings/SettingField.tsx",
        "modules/ui/shared/settings/SecretSettingField.tsx",
        "modules/ui/shared/settings/ModelDefaultSettingField.tsx",
        "modules/ui/shared/settings/index.ts",
        "apps/thin-client/src/pages/SettingsPage.tsx",
        "apps/thin-client/src/features/settings/hooks/useThinClientSettings.ts",
        "apps/thin-client/src/features/settings/api/apiApplicationSettingsClient.ts",
        "apps/thin-client/src/pages/tests/settings-recovery.ui.test.tsx",
        "apps/thin-client/src/features/settings/tests/api-application-settings-client.unit.test.ts",
        "modules/ui/shared/settings/tests/SettingField.unit.test.tsx",
    ],
    "host-setup-policy": [
        "dev-tools/scripts/qualification/visual-composer/visual-composer-qualification-environment.mjs",
        "dev-tools/scripts/qualification/visual-composer/visual-composer-global-setup.mjs",
        "dev-tools/scripts/qualification/tests/visual-composer-host-lifecycle.unit.test.mjs",
        "dev-tools/scripts/qualification/tests/settings-public-identity.unit.test.mjs",
        "dev-tools/helpers/tests/test_control_plane_settings_public_identity_profile.py",
        "dev-tools/scripts/qualification/visual-composer/settings-host-server-entry.ts",
        "dev-tools/scripts/qualification/visual-composer/settings-host-listener.mjs",
        "dev-tools/scripts/qualification/visual-composer/settings-host-listener.d.mts",
        "dev-tools/scripts/qualification/tests/settings-host-listener.unit.test.mjs",
    ],
    "native-host-policy": [
        "dev-tools/helpers/native-qualification/training_operator.py",
        "dev-tools/helpers/native-qualification/tests/test_training_operator.py",
        "dev-tools/helpers/native-qualification/training-operator/global-setup.mjs",
        "dev-tools/helpers/native-qualification/training-operator/offline-package.mjs",
        "dev-tools/helpers/native-qualification/training-operator/package-tree.mjs",
        "dev-tools/helpers/native-qualification/training-operator/playwright.config.mjs",
        "dev-tools/helpers/native-qualification/owned_command_job.py",
        "dev-tools/helpers/native-qualification/tests/test_owned_command_job.py",
        "dev-tools/helpers/native-qualification/serial_provided_coordinator.py",
        "dev-tools/helpers/native-qualification/tests/test_serial_provided_coordinator.py",
        "dev-tools/helpers/native-qualification/README.md",
    ],
    "dataset-semantic-curation": [
        "modules/adapters/runtime/python/worker/tasks/semantic_curation.py",
        "modules/adapters/runtime/python/worker/tests/test_semantic_curation.py",
    ],
    "dataset-version-browser": ['modules/ui/shared/dataset-version/DatasetVersionPanel.tsx', 'modules/ui/shared/dataset-version/tests/DatasetVersionPanel.interaction.ui.test.tsx', 'apps/desktop/src/renderer/pages/ArtifactsPage.tsx', 'apps/thin-client/src/pages/ArtifactsPage.tsx', 'apps/desktop/src/renderer/features/artifact-browser/components/ArtifactBrowserFeature.tsx', 'apps/thin-client/src/features/artifact-browser/components/ArtifactBrowserFeature.tsx', 'apps/desktop/src/renderer/pages/tests/artifacts-page-saved-versions.ui.test.tsx', 'apps/thin-client/src/pages/tests/artifacts-page-saved-versions.ui.test.tsx', 'apps/desktop/src/renderer/features/dataset-preparation/hooks/useDatasetPreparationFeature.ts', 'apps/desktop/src/renderer/features/dataset-preparation/components/DatasetPreparationFeature.tsx', 'apps/thin-client/src/features/dataset-preparation/components/DatasetPreparationFeature.tsx', 'apps/desktop/src/renderer/features/dataset-preparation/api/desktopDatasetPreparationClient.ts', 'apps/desktop/src/renderer/features/dataset-preparation/tests/desktop-dataset-preparation-client.unit.test.ts', 'apps/desktop/src/renderer/features/dataset-preparation/tests/dataset-preparation-sources.ui.test.tsx', 'apps/thin-client/src/features/dataset-preparation/tests/dataset-preparation-sources.ui.test.tsx', 'apps/thin-client/src/features/artifact-browser/api/apiArtifactBrowserClient.ts', 'apps/thin-client/src/features/artifact-browser/tests/api-artifact-browser-client.unit.test.ts', 'apps/desktop/src/renderer/features/dataset-preparation/tests/datasetVersionReplayFixture.ts', 'apps/desktop/src/renderer/features/dataset-preparation/tests/dataset-version-replay.ui.test.tsx', 'apps/desktop/src/renderer/features/dataset-preparation/tests/dataset-preparation-feature.unit.test.tsx', 'apps/desktop/src/renderer/features/dataset-preparation/tests/dataset-preparation-ocr.ui.test.tsx', 'modules/ui/shared/dataset-version/useDatasetVersionReplayHandoff.ts', 'modules/ui/shared/dataset-version/tests/datasetVersionReplayHandoff.ui.test.tsx', 'apps/desktop/src/renderer/pages/tests/artifacts-page-reuse.ui.test.tsx', 'modules/ui/shared/dataset-version/datasetVersionReplay.ts', 'modules/ui/shared/dataset-version/tests/datasetVersionReplay.unit.test.ts', 'modules/ui/shared/dataset-version/readDatasetVersionReplaySources.ts', 'modules/ui/shared/dataset-version/tests/readDatasetVersionReplaySources.unit.test.ts', 'apps/thin-client/src/features/dataset-preparation/tests/dataset-version-replay.ui.test.tsx', 'apps/thin-client/src/pages/tests/artifacts-page-reuse.ui.test.tsx', 'apps/thin-client/src/features/dataset-preparation/tests/datasetVersionReplayFixture.ts', 'dev-tools/scripts/qualification/visual-composer/provided-dataset-qualification-worker.py', 'dev-tools/scripts/qualification/visual-composer/provided-dataset-host-launch-plan.mjs', 'dev-tools/scripts/qualification/visual-composer/provided-dataset-server-entry.ts', 'dev-tools/scripts/qualification/visual-composer/provided-dataset-server-lifecycle.ts', 'dev-tools/scripts/qualification/visual-composer/provided-dataset-qualification.md', 'dev-tools/scripts/qualification/visual-composer/e2e/provided-dataset-version-journey.ts', 'dev-tools/scripts/qualification/visual-composer/e2e/thin-client-dataset-versions.e2e.spec.ts', 'dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-dataset-versions.e2e.spec.ts', 'dev-tools/scripts/qualification/visual-composer/e2e/desktop-task-cleanup.ts', 'dev-tools/scripts/qualification/tests/provided-dataset-host-launch-plan.unit.test.mjs', 'dev-tools/scripts/qualification/tests/test_provided_dataset_qualification_worker.py', 'dev-tools/scripts/qualification/tests/provided-dataset-server-lifecycle.unit.test.ts', 'dev-tools/scripts/qualification/tests/desktop-restart-cleanup.unit.test.ts'],
    "dataset-version-replay": [
        "modules/ui/shared/dataset-version/datasetVersionReplay.ts",
        "modules/ui/shared/dataset-version/tests/datasetVersionReplay.unit.test.ts",
        "modules/ui/shared/dataset-version/index.ts",
    ],
    "system-management-ui": ['modules/ui/shared/system-builder/SystemManagementWorkspace.tsx', 'modules/ui/shared/system-builder/tests/SystemManagementWorkspace.interaction.ui.test.tsx'],
    "system-build-publication-ui": ['modules/ui/shared/system-builder/SystemBuildTestModal.tsx', 'modules/ui/shared/system-builder/SystemPublishWorkspace.tsx', 'modules/ui/shared/system-builder/tests/SystemBuildPublish.interaction.ui.test.tsx', 'modules/ui/shared/system-builder/SystemPublishedLifecycleCard.tsx', 'modules/ui/shared/system-builder/tests/SystemPublishedLifecycle.interaction.ui.test.tsx'],
    "system-canvas-authoring-ui": ['dev-tools/scripts/qualification/visual-composer/e2e/meaningful-system-journeys.ts', 'dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-meaningful-systems.e2e.spec.ts', 'dev-tools/scripts/qualification/visual-composer/e2e/thin-client-meaningful-systems.e2e.spec.ts', 'dev-tools/scripts/qualification/visual-composer/meaningful-system-oracles.ts', 'dev-tools/scripts/qualification/tests/meaningful-system-oracles.unit.test.ts'],
    "review-site": ["dev-tools/review-site/index.html", "dev-tools/review-site/app.js", "dev-tools/review-site/style.css", "dev-tools/scripts/testing/control-plane-guard.unit.test.mjs",
                    "dev-tools/scripts/qualification/visual-composer/e2e/review-site-journey.ts",
                    "dev-tools/scripts/qualification/visual-composer/review-site-oracles.ts",
                    "dev-tools/scripts/qualification/tests/review-site-oracles.unit.test.ts"],
    "ocr-provider-contract": ["modules/adapters/runtime/python/worker/ocr/*", "modules/adapters/runtime/python/worker/tests/test_ocr_protocol.py", "modules/adapters/runtime/python/worker/tests/test_ocr_wire.py", "modules/adapters/runtime/python/worker/tests/test_ocr_resource.py", "modules/adapters/runtime/python/worker/tests/test_ocr_process.py", "modules/adapters/runtime/python/worker/tests/test_ocr_provider.py", "modules/adapters/runtime/python/worker/tests/qualification_ocr_windows.py", "modules/adapters/runtime/python/worker/tests/qualification_ocr_documents.py",
"modules/adapters/runtime/python/worker/tests/qualification_ocr_source_snapshot.py",
"modules/adapters/runtime/python/worker/tests/test_ocr_source_snapshot.py", "dev-tools/scripts/native/build_windows_ocr.py", "dev-tools/scripts/native/build_windows_ocr.cjs", "dev-tools/scripts/native/tests/test_build_windows_ocr.py", "dev-tools/scripts/native/tests/windows-ocr-build.unit.test.mjs", "apps/desktop/forge.config.js", "modules/adapters/runtime/python/worker/tasks/document_normalization.py", "modules/adapters/runtime/python/worker/tests/test_ocr_recognition.py", "modules/adapters/runtime/python/worker/tests/test_document_normalization_ocr.py", "modules/adapters/runtime/python/worker/tests/test_document_normalization.py",
        "modules/contracts/runtime/dataset-preparation-ocr.ts",
        "modules/contracts/runtime/tests/dataset-preparation-ocr.unit.test.ts",
        "modules/application/ports/runtime/dataset-preparation-source-hasher.port.ts",
        "modules/application/use-cases/tests/prepare-training-dataset-ocr-source.integration.test.ts",
        "modules/adapters/runtime/python/worker/ocr/task_sources.py",
        "modules/adapters/runtime/python/worker/tests/test_ocr_task_sources.py",
        "modules/adapters/runtime/python/worker/tests/test_prepare_training_dataset_ocr.py",
        "modules/ui/shared/data-management/DatasetPreparationOcrSettings.tsx",
        "modules/ui/shared/data-management/tests/DatasetPreparationOcrSettings.ui.test.tsx",
        "apps/desktop/src/renderer/features/dataset-preparation/tests/dataset-preparation-ocr.ui.test.tsx",
        "apps/desktop/src/renderer/features/dataset-preparation/api/desktopDatasetPreparationClient.ts",
        "apps/desktop/src/renderer/features/dataset-preparation/tests/desktop-dataset-preparation-client.unit.test.ts",
        "apps/desktop/src/renderer/features/artifact-browser/hooks/useArtifactBrowserFeature.ts",
        "apps/desktop/src/renderer/features/artifact-browser/tests/use-artifact-browser-feature-composition.unit.test.tsx",
        "apps/desktop/README.md",
        "apps/thin-client/src/features/dataset-preparation/tests/dataset-preparation-ocr.ui.test.tsx",
        "dev-tools/scripts/qualification/visual-composer/ocr-qualification-worker.py",
        "dev-tools/scripts/qualification/visual-composer/ocr-host-launch-plan.mjs",
        "dev-tools/scripts/qualification/tests/test_ocr_qualification_worker.py",
        "dev-tools/scripts/qualification/tests/ocr-host-launch-plan.unit.test.mjs",
        "dev-tools/scripts/qualification/visual-composer/e2e/ocr-dataset-journey.ts",
        "dev-tools/scripts/qualification/visual-composer/e2e/thin-client-ocr.e2e.spec.ts",
        "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-ocr.e2e.spec.ts"],
    "system-runtime-conversation-ui": ['apps/desktop/src/system-runtime/SystemRuntimeApp.tsx', 'apps/desktop/src/system-runtime-preload/systemRuntimePreloadApi.ts', 'apps/desktop/src/system-runtime/tests/SystemRuntimeApp.interaction.ui.test.tsx', 'apps/desktop/src/system-runtime-preload/tests/systemRuntimePreloadApi.unit.test.ts'],
    "asset-authoring-ui": [
        "dev-tools/scripts/qualification/visual-composer/e2e/asset-experience-journey.ts",
        "dev-tools/scripts/qualification/visual-composer/e2e/managed-reference-asset-experience.e2e.spec.ts",
        "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-asset-experience.e2e.spec.ts",
        "dev-tools/scripts/qualification/visual-composer/asset-experience-oracles.ts",
        "dev-tools/scripts/qualification/tests/asset-experience-oracles.unit.test.ts",
    ],
}


def definitions(root: Path) -> list[dict]:
    node = "node"
    py = sys.executable
    return [
        {"id": "completion-standardande2e", "patterns": [], "argv": [node, "dev-tools/scripts/testing/run-test-suite.mjs", "--suite=standardande2e"], "timeout": 2100},
        {"id": "completion-all", "patterns": [], "argv": [node, "dev-tools/scripts/testing/run-test-suite.mjs", "--suite=all"], "timeout": 1800},
        {"id": "headless-context-pack-worker", "patterns": [
            "modules/adapters/runtime/python/worker/tasks/context_generation.py",
            "modules/adapters/runtime/python/worker/tests/test_context_generation.py",
            "modules/adapters/runtime/python/worker/README.md"],
         "argv": [py, "-B", "-m", "unittest", "-v",
            "modules.adapters.runtime.python.worker.tests.test_context_generation.ContextGenerationTests.test_source_pack_preserves_recorded_terms_in_inspection_and_archive_without_models",
            "modules.adapters.runtime.python.worker.tests.test_context_generation.ContextGenerationTests.test_recorded_rag_terms_respect_attribution_selection_before_embedding"], "timeout": 120},
        {"id": "headless-context-model-worker", "patterns": [
            "modules/adapters/runtime/python/worker/models.py",
            "modules/adapters/runtime/python/worker/tasks/context_generation.py",
            "modules/adapters/runtime/python/worker/tests/test_context_generation.py",
            "modules/adapters/runtime/python/worker/tests/test_model_download_revision.py"],
         "argv": [py, "-B", "-m", "unittest", "-v",
            "modules.adapters.runtime.python.worker.tests.test_context_generation.ContextGenerationTests",
            "modules.adapters.runtime.python.worker.tests.test_model_download_revision.ModelDownloadRevisionTests"], "timeout": 120},
        *[{"id": name, "patterns": list(QUALIFICATION_PROFILE_PATTERNS.get(name, [])), "argv": [py, "-B", "dev-tools/helpers/run_focused_checks.py", "--profile", name], "timeout": 1560 if name == "review-site" else 300} for name in QUALIFICATION_PROFILES],
        *[{"id": name, "patterns": [form, test],
           "argv": [py, "-B", "dev-tools/helpers/run_focused_checks.py", "--regression-test", test],
           "timeout": 120} for name, (form, test) in IMAGE_FORM_CHECKS.items()],
        *[{"id": name, "patterns": [],
           "argv": [py, "-B", "dev-tools/helpers/run_focused_checks.py", "--regression-test", test],
           "timeout": 120} for name, (_, test) in OPT_IN_REGRESSION_CHECKS.items()],
        *[{"id": name, "patterns": [], "argv": [*([py, "-B"] if check.get("interpreter") == "python" else [node]), *check["command"]], "timeout": check.get("timeout", 120)}
          for name, check in PUBLISHED_FORM_CHECKS.items()],
        {"id": HEADLESS_DESKTOP_READ_CHECK, "patterns": [],
         "argv": [node, "--import", "tsx", "--test", "--",
                  "modules/hosts/desktop/composition/tests/desktop-headless-reads.unit.test.ts",
                  "modules/contracts/headless/tests/headless-read-request.unit.test.ts"],
         "timeout": 120},
        {"id": HEADLESS_DESKTOP_ACTIVATION_CHECK, "patterns": [],
         "argv": [node, "--import", "tsx", "--test", "--",
                  "apps/desktop/src/main/tests/desktop-headless-pairing-ipc.unit.test.ts",
                  "modules/hosts/desktop/composition/tests/desktop-headless-connection.unit.test.ts",
                  "modules/hosts/desktop/composition/tests/desktop-headless-task-list.unit.test.ts",
                  "modules/hosts/desktop/composition/tests/desktop-headless-authoring.unit.test.ts",
                  "modules/hosts/desktop/composition/tests/desktop-headless-conversation.unit.test.ts",
                  "modules/hosts/desktop/composition/tests/desktop-system-change-poll.unit.test.ts",
                  "apps/desktop/src/renderer/features/system-builder/api/observeDesktopSavedSystems.unit.test.ts",
                  "modules/adapters/persistence/system-builder/tests/structured-headless-operation-store.unit.test.ts",
                  "modules/adapters/persistence/system-builder/tests/structured-system-builder-repository.unit.test.ts",
                  "modules/adapters/security/headless/tests/desktop-headless-client-authority.unit.test.ts",
                  "modules/adapters/transport/headless-loopback/tests/desktop-headless-loopback.unit.test.ts"],
         "timeout": 120},
        {"id": HEADLESS_MCP_CHECK, "patterns": list(HEADLESS_MCP_SOURCES),
         "argv": [node, "--import", "tsx", "--test", "--",
                  "modules/adapters/transport/headless-loopback/tests/desktop-headless-loopback.unit.test.ts",
                  "modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts",
                  "dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts"],
         "timeout": 120},
        {"id": HEADLESS_PACKAGED_CHECK, "patterns": [],
         "argv": [node, "node_modules/@playwright/test/cli.js", "test",
                  "--config=dev-tools/config/playwright.visual-composer.config.ts", "--project=packaged-desktop",
                  "packaged-desktop-headless.e2e.spec.ts", "packaged-desktop-ui-takeover.e2e.spec.ts"],
         "timeout": 720},
        {"id": "asset-defensive-acceptance", "patterns": [],
         "argv": [node, "--import", "tsx", "--test", "--test-concurrency=1", "--", *ASSET_DEFENSIVE_TESTS],
         "timeout": 180},
        {"id": "standard-source-fixture-runner", "patterns": [],
         "argv": [node, "--import", "tsx", "--test", "--", STANDARD_RUNNER_CORE_TEST], "timeout": 120},
        {"id": "asset-browser-qualification-contract", "patterns": [],
         "argv": [node, "--import", "tsx", "--test", "--", ASSET_BROWSER_SOURCES[1],
                  "modules/ui/shared/styles/tests/page-dashboard-layout.unit.test.ts"], "timeout": 120},
        {"id": "documentation", "patterns": ["docs/*", "*.md", "skills/*/*.md", "dev-tools/*/*.md"], "argv": [node, "dev-tools/scripts/docs/check-doc-drift.mjs"], "timeout": 120},
        {"id": "agent-support", "patterns": ["AGENTS.md", "skills/*", "docs/context/*", "dev-tools/agent-evals/*", "dev-tools/helpers/*", "dev-tools/review-site/*"], "argv": [node, "dev-tools/scripts/agent-support/check-agent-support.mjs"], "timeout": 120},
        {"id": "control-plane", "patterns": [*SUPPORT_REGISTRY_SCOPE, "dev-tools/helpers/control_plane/*", "dev-tools/helpers/development_control_plane.py", "dev-tools/helpers/run_control_plane_tests.py", "dev-tools/helpers/run_focused_checks.py", "dev-tools/helpers/requirements-tests.txt", "dev-tools/config/pytest-focused.ini", "dev-tools/config/contributor-check-profiles.json", "dev-tools/helpers/tests/*", "dev-tools/review-site/*"], "argv": [py, "-B", "dev-tools/helpers/run_control_plane_tests.py"], "timeout": 1500},
        {"id": "roadmap", "patterns": ["skills/manage-implementation-roadmaps/*"], "argv": [py, "-B", "skills/manage-implementation-roadmaps/tests/test_roadmap.py"], "timeout": 120},
        {"id": "architecture", "patterns": ["modules/*", "apps/*", "dev-tools/scripts/architecture/*"], "argv": [node, "dev-tools/scripts/architecture/check-module-dependencies.mjs"], "timeout": 120},
        {"id": "focused-tests", "patterns": ["modules/*", "apps/*", "dev-tools/scripts/*", "dev-tools/config/*"], "argv": [py, "-B", "dev-tools/helpers/run_focused_checks.py"], "timeout": 300},
        {"id": "dependencies", "patterns": ["package.json", "package-lock.json", "apps/*/package.json", ".github/workflows/*", "deployments/*", "dev-tools/vendor/*", "dev-tools/helpers/requirements-tests.txt", "*webpack*", "*tsconfig*", "dev-tools/scripts/native/build_windows_ocr.py", "dev-tools/scripts/native/build_windows_ocr.cjs", "dev-tools/scripts/native/build_windows_model_file_identity.py", "dev-tools/scripts/native/build_windows_training_result_store.py", "dev-tools/config/windows-training-result-sdk.json", "apps/desktop/forge.config.js"], "argv": [node, "dev-tools/scripts/security/check-dependency-security.mjs"], "timeout": 300},
        {"id": "evaluation", "patterns": ["dev-tools/agent-evals/*"], "argv": [py, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests", "-p", "test_control_plane_evaluations.py"], "timeout": 120},
        {"id": "repository-policy", "patterns": [".gitignore", ".gitattributes", "dev-tools/helpers/*.json"], "argv": [node, "dev-tools/scripts/agent-support/check-agent-support.mjs"], "timeout": 120},
        {"id": "managed-saved-state-postgres-migration", "patterns": ["migrations/postgres/0003-index-workspace-saved-state.sql"],
         "argv": [node, "--import", "tsx", "--test", "--", "modules/adapters/persistence/postgres/tests/postgres-database.unit.test.ts"],
         "timeout": 120},
    ]


def policy_digest(root: Path, checks: list[dict]) -> str:
    sources = {}
    # The executor, catalog and adapters are part of the verification policy.
    for directory in (root / "dev-tools/helpers/control_plane", root / "dev-tools/helpers/tests"):
        if directory.is_dir():
            for p in sorted(directory.glob("*.py")):
                sources[p.relative_to(root).as_posix()] = hashlib.sha256(p.read_bytes()).hexdigest()
    for p in (root / "dev-tools/helpers/development_control_plane.py", root / "dev-tools/helpers/run_focused_checks.py", root / "dev-tools/helpers/run_vitest_checks.mjs", root / "dev-tools/config/contributor-check-profiles.json"):
        if p.is_file():
            sources[p.relative_to(root).as_posix()] = hashlib.sha256(p.read_bytes()).hexdigest()
    return digest({"schema_version": "check-catalog-v1", "checks": checks, "sources": sources})


def _automatic_files_available(root: Path, check: dict) -> bool:
    """An opted-in automatic profile cannot cover files absent from this root.

    Presence is not passing evidence; its fixed commands must still execute.
    Missing files/aliases retain generic fallback in incomplete source roots.
    """
    names = check.get("automatic_required_files", ())
    if not isinstance(names, (tuple, list)) or len(names) > 16:
        return False
    try:
        for name in names:
            parts = relative(name).split("/")
            if len(parts) > 32:
                return False
            confined_path(root, name)
            cursor = root
            for index, part in enumerate(parts):
                cursor = cursor / part
                facts = cursor.lstat()
                if stat.S_ISLNK(facts.st_mode) or getattr(facts, "st_file_attributes", 0) & 0x400:
                    return False
                if not (stat.S_ISREG(facts.st_mode) if index == len(parts) - 1 else stat.S_ISDIR(facts.st_mode)):
                    return False
        return True
    except (OSError, ControlError, ValueError, TypeError):
        return False


class _DeferredSupport:
    """Check the same original files only when a guarded branch needs them.

    No availability or filesystem facts are cached. Every truth test rechecks
    every required batch using the existing confinement and non-reparse rules.
    """
    def __init__(self, root: Path, names):
        self.root = root
        self.names = tuple(names)

    def __bool__(self):
        return all(_automatic_files_available(self.root, {"automatic_required_files": self.names[index:index+16]})
                   for index in range(0, len(self.names), 16))


def _profile_coverage_sources(identity: str, explicit_required: set[str]):
    profile = PUBLISHED_FORM_CHECKS.get(identity, {})
    sources = profile.get("sources", ())
    if "automatic_coverage_sources" not in profile:
        return sources
    automatic = profile["automatic_coverage_sources"]
    if (not isinstance(automatic, (tuple, list)) or len(automatic) > 200
            or any(not isinstance(name, str) or name not in sources for name in automatic)
            or len(set(automatic)) != len(automatic)):
        refuse("verification.profile-coverage", "Automatic coverage requires bounded distinct sources from its registered profile.")
    return sources if identity in explicit_required else automatic


def plan(root: Path, paths: list[str], required: list[str], candidate: str) -> dict:
    checks = definitions(root)
    generic_controller = next(check for check in checks if check["id"] == "control-plane")
    generic_argv = list(generic_controller["argv"])
    generic_timeout = generic_controller["timeout"]
    generic_review_argv = list(next(check for check in checks if check["id"] == "review-site")["argv"])
    ids = {c["id"] for c in checks}
    if not required or set(required) - ids:
        refuse("verification.check-id", "Acceptance references an unavailable check identity.")
    # A form-only UI check never claims coverage of the shared Canvas CSS.
    # Include its existing stylesheet contracts only for the explicit Form slice.
    required = set(required)
    explicit_required = set(required)
    headless_explicit = HEADLESS_DESKTOP_READ_CHECK in required
    headless_sources = HEADLESS_DESKTOP_READ_SOURCES if headless_explicit else HEADLESS_DESKTOP_READ_AUTOMATIC_SOURCES
    activation_explicit = HEADLESS_DESKTOP_ACTIVATION_CHECK in required
    activation_sources = HEADLESS_DESKTOP_ACTIVATION_SCOPED_SOURCES if activation_explicit else HEADLESS_DESKTOP_ACTIVATION_AUTOMATIC_SOURCES
    if set(paths).intersection(HEADLESS_DESKTOP_READ_AUTOMATIC_SOURCES):
        required.add(HEADLESS_DESKTOP_READ_CHECK)
    if set(paths).intersection(HEADLESS_DESKTOP_ACTIVATION_AUTOMATIC_SOURCES):
        required.add(HEADLESS_DESKTOP_ACTIVATION_CHECK)
    saved_view_transport_available = _DeferredSupport(root, SAVED_CUSTOMIZATION_TRANSPORT_REQUIRED)
    if set(paths).intersection(SAVED_CUSTOMIZATION_TRANSPORT_CODE +
            SAVED_CUSTOMIZATION_TRANSPORT_NODE_TESTS + SAVED_CUSTOMIZATION_TRANSPORT_UI_TESTS) and saved_view_transport_available:
        required.add("saved-customization-transport-unit")
    owned_asset_artifacts_available = _DeferredSupport(root, ASSET_OWNED_ARTIFACT_CODE + ASSET_OWNED_ARTIFACT_TESTS)
    if set(paths).intersection(ASSET_OWNED_ARTIFACT_CODE[:4] + ASSET_OWNED_ARTIFACT_CODE[7:] +
            ASSET_OWNED_ARTIFACT_TESTS[:2] + ASSET_OWNED_ARTIFACT_TESTS[-1:]) and owned_asset_artifacts_available:
        required.add("headless-owned-asset-artifacts-unit")
    asset_native_activation_available = _DeferredSupport(root, ASSET_NATIVE_ACTIVATION_REQUIRED)
    if set(paths).intersection(ASSET_NATIVE_ACTIVATION_TYPED) and asset_native_activation_available:
        required.update({"asset-native-activation-unit", "managed-headless-browser-consent-http"})
    manual_asset_handoff_available = _DeferredSupport(root, MANUAL_ASSET_HANDOFF_REQUIRED)
    if set(paths).intersection(MANUAL_ASSET_HANDOFF_TYPED) and manual_asset_handoff_available:
        required.add("manual-asset-handoff-unit")
    managed_native_asset_available = _DeferredSupport(root, MANAGED_NATIVE_ASSET_REQUIRED)
    if set(paths).intersection(MANAGED_NATIVE_ASSET_TYPED) and managed_native_asset_available:
        required.add("managed-native-asset-protocol-unit")
    native_asset_editor_available = _DeferredSupport(root, NATIVE_ASSET_EDITOR_REQUIRED)
    if set(paths).intersection(NATIVE_ASSET_EDITOR_CODE + NATIVE_ASSET_EDITOR_NODE_TESTS + NATIVE_ASSET_EDITOR_UI_TESTS) and native_asset_editor_available:
        required.add("native-asset-editor-unit")
    if set(paths).intersection(NATIVE_ASSET_DESKTOP_BRIDGE_SOURCES) and native_asset_editor_available:
        required.add("headless-ui-control-authority")
    # The fixed native-contents/delivery cohort spans existing bounded batches.
    # Every support file is still required; the shared per-call cap stays16.
    asset_window_available = _DeferredSupport(root, ASSET_WINDOW_PREPARATION_REQUIRED)
    if set(paths).intersection(ASSET_WINDOW_PREPARATION_CODE + ASSET_WINDOW_PREPARATION_TESTS[:2] +
            (ASSET_WINDOW_CONTENTS_TEST,) + ASSET_WINDOW_DELIVERY_TESTS) and asset_window_available:
        required.add("headless-asset-window-preparation-unit")
    managed_conversation_available = _DeferredSupport(root, MANAGED_CONVERSATION_REQUIRED)
    if set(paths).intersection(MANAGED_CONVERSATION_CODE + MANAGED_CONVERSATION_NODE_TESTS + MANAGED_CONVERSATION_UI_TESTS
            + (PUBLIC_TEXT_HOST_SEEDER,)) and managed_conversation_available:
        required.add("headless-managed-conversation-unit")
    managed_training_available = _DeferredSupport(root, TRAINING_PUBLIC_MANAGED_REQUIRED)
    if set(paths).intersection((MODEL_FIXTURE_EARLY_CLOSE_SCOPE[0],) + TRAINING_PUBLIC_MANAGED_CODE + TRAINING_PUBLIC_MANAGED_NODE_TESTS + TRAINING_PUBLIC_MANAGED_UI_TESTS) and managed_training_available:
        required.add("headless-training-public-managed-unit")
    public_training_available = _DeferredSupport(root, TRAINING_PUBLIC_DESKTOP_REQUIRED)
    if set(paths).intersection((MODEL_FIXTURE_EARLY_CLOSE_SCOPE[0],) + TRAINING_PUBLIC_DESKTOP_CODE + TRAINING_PUBLIC_DESKTOP_NODE_TESTS + TRAINING_PUBLIC_DESKTOP_UI_TESTS) and public_training_available:
        required.add("headless-training-public-desktop-unit")
    # This fixed support set now has 22 files. Keep the shared 16-file per-call
    # limit and require EVERY finite batch for both admission and narrowing.
    public_text_check = PUBLISHED_FORM_CHECKS["headless-public-text-host-fixture-unit"]
    public_text_support = public_text_check["automatic_required_files"]
    public_text_available = _DeferredSupport(root, public_text_support)
    if set(paths).intersection(public_text_check["automatic_sources"]) and public_text_available:
        required.add("headless-public-text-host-fixture-unit")
    asset_public_available = _DeferredSupport(root, ASSET_PUBLIC_READS_REQUIRED)
    if set(paths).intersection(ASSET_PUBLIC_READS_CODE + ASSET_PUBLIC_READS_TESTS[:3] + ASSET_PUBLIC_READS_TESTS[5:6] + ASSET_TRUST_READ_TESTS[2:]) and asset_public_available:
        required.add("headless-asset-public-reads-unit")
    asset_preview_public_available = _DeferredSupport(root, ASSET_PREVIEW_PUBLIC_REQUIRED)
    if set(paths).intersection(ASSET_PREVIEW_PUBLIC_CODE + ASSET_PREVIEW_PUBLIC_TESTS + (ASSET_PREVIEW_PUBLIC_FIXTURE,)) and asset_preview_public_available:
        required.add("headless-asset-composition-public-unit")
        if asset_public_available:
            required.add("headless-asset-public-reads-unit")
    asset_plan_change_available = _DeferredSupport(root, ASSET_PLAN_CHANGE_REQUIRED)
    if set(paths).intersection(ASSET_PLAN_CHANGE_CODE + ASSET_PLAN_CHANGE_TESTS) and asset_plan_change_available:
        required.update(("headless-asset-plan-change-unit", "headless-asset-composition-preview-unit"))
    asset_plan_execution_available = _DeferredSupport(root, ASSET_PLAN_EXECUTION_REQUIRED)
    if set(paths).intersection(ASSET_PLAN_EXECUTION_CODE + ASSET_PLAN_EXECUTION_TESTS[:3]) and asset_plan_execution_available:
        required.update(("headless-asset-plan-execution-unit", "headless-asset-plan-change-unit", "headless-asset-composition-preview-unit", "headless-asset-composition-public-unit", "headless-asset-public-reads-unit"))
    controller_environment_required = CONTROLLER_ENVIRONMENT_SCOPE + CHECKPOINT_COPY_REQUIRED + (
        "dev-tools/helpers/tests/test_control_plane_checkpoint_copy.py", "dev-tools/helpers/tests/test_control_plane_focused.py",
    )
    controller_environment_available = _DeferredSupport(root, controller_environment_required)
    if (set(paths).intersection(CONTROLLER_ENVIRONMENT_SCOPE[:3] +
            (CONTROLLER_ENVIRONMENT_SCOPE[4],)) and controller_environment_available):
        required.update(("controller-environment-unit", "scoped-roadmaps-view"))
    source_bound_fixture_available = _DeferredSupport(root, SOURCE_BOUND_FIXTURE_REQUIRED)
    if (set(paths).intersection(STANDARD_RUNNER_SOURCES +
            (SOURCE_BOUND_FIXTURE_CONTEXT_TEST, SOURCE_BOUND_FIXTURE_CONTROLLER)) and source_bound_fixture_available):
        required.add("original-source-fixture-unit")
    contract_family_available = _DeferredSupport(root, CONTRACT_FAMILY_COMPATIBILITY_REQUIRED)
    if (set(paths).intersection(CONTRACT_FAMILY_COMPATIBILITY_CODE +
            CONTRACT_FAMILY_COMPATIBILITY_TESTS + (CONTRACT_FAMILY_COMPATIBILITY_CONTROLLER,)) and contract_family_available):
        required.add("contract-family-surface-unit")
    asset_draft_transition_available = bool(set(paths).intersection(ASSET_DRAFT_TRANSITION_COVERAGE)) and all(
        _automatic_files_available(root, {"automatic_required_files": ASSET_DRAFT_TRANSITION_REQUIRED[index:index+16]})
        for index in range(0, len(ASSET_DRAFT_TRANSITION_REQUIRED), 16))
    if asset_draft_transition_available:
        required.update(("headless-asset-draft-transition-unit", "headless-asset-draft-transition-types",
            "headless-asset-draft-change-unit", "headless-asset-draft-change-types", "contract-family-surface-unit"))
    asset_draft_public_available = bool(set(paths).intersection(ASSET_DRAFT_PUBLIC_COVERAGE)) and all(
        _automatic_files_available(root, {"automatic_required_files": ASSET_DRAFT_PUBLIC_REQUIRED[index:index+16]})
        for index in range(0, len(ASSET_DRAFT_PUBLIC_REQUIRED), 16))
    if asset_draft_public_available:
        required.update(("headless-asset-draft-public-unit", "headless-asset-draft-public-types",
            "headless-asset-draft-public-mcp-types", "headless-asset-draft-public-server-build",
            "headless-asset-plan-public-unit", "headless-asset-plan-public-browser-client", "headless-asset-plan-public-consumers",
            "headless-asset-plan-public-thin-types", "headless-asset-plan-public-thin-build",
            "headless-asset-draft-change-unit", "headless-asset-draft-change-types",
            "headless-asset-draft-transition-unit", "headless-asset-draft-transition-types"))
    asset_draft_change_available = bool(set(paths).intersection(ASSET_DRAFT_CHANGE_COVERAGE)) and all(
        _automatic_files_available(root, {"automatic_required_files": ASSET_DRAFT_CHANGE_REQUIRED[index:index+16]})
        for index in range(0, len(ASSET_DRAFT_CHANGE_REQUIRED), 16))
    if asset_draft_change_available:
        required.update(("headless-asset-draft-change-unit", "headless-asset-draft-change-types"))
    derived_authorship_available = bool(set(paths).intersection(DERIVED_AUTHORSHIP_CODE + DERIVED_AUTHORSHIP_TESTS[:5] + (DERIVED_AUTHORSHIP_ROUTING,))) and all(
        _automatic_files_available(root, {"automatic_required_files": DERIVED_AUTHORSHIP_REQUIRED[index:index+16]})
        for index in range(0, len(DERIVED_AUTHORSHIP_REQUIRED), 16))
    if derived_authorship_available:
        required.update(("derived-asset-authorship-unit", "derived-asset-authorship-types"))
    studio_authorship_available = bool(set(paths).intersection(STUDIO_AUTHORSHIP_CODE + STUDIO_AUTHORSHIP_TESTS[:2] + (STUDIO_AUTHORSHIP_ROUTING,))) and all(
        _automatic_files_available(root, {"automatic_required_files": STUDIO_AUTHORSHIP_REQUIRED[index:index+16]})
        for index in range(0, len(STUDIO_AUTHORSHIP_REQUIRED), 16))
    if set(paths).intersection(STUDIO_AUTHORSHIP_CODE + STUDIO_AUTHORSHIP_TESTS[:2] + (STUDIO_AUTHORSHIP_ROUTING,)) and studio_authorship_available:
        required.update(("asset-studio-authorship-unit", "asset-studio-authorship-types"))
    asset_plan_inputs_public_available = _DeferredSupport(root, ASSET_PLAN_INPUTS_PUBLIC_REQUIRED)
    if set(paths).intersection(ASSET_PLAN_INPUTS_PUBLIC_CODE + ASSET_PLAN_INPUTS_PUBLIC_TESTS + (ASSET_PLAN_INPUTS_PUBLIC_ROUTING,)) and asset_plan_inputs_public_available:
        required.update(("headless-asset-plan-inputs-public-unit", "headless-asset-plan-execution-unit", "headless-asset-plan-change-unit", "headless-asset-composition-preview-unit", "headless-asset-composition-public-unit", "headless-asset-public-reads-unit", "contract-family-surface-unit"))
    asset_plan_public_available = _DeferredSupport(root, ASSET_PLAN_PUBLIC_REQUIRED)
    if set(paths).intersection(ASSET_PLAN_PUBLIC_CODE + ASSET_PLAN_PUBLIC_TESTS[:4] + (ASSET_PLAN_PUBLIC_ROUTING,)) and asset_plan_public_available:
        required.update(("headless-asset-plan-public-unit", "headless-asset-plan-public-browser-client",
            "headless-asset-plan-public-consumers", "headless-asset-plan-public-types",
            "headless-asset-plan-public-thin-types", "headless-asset-plan-public-thin-build",
            "headless-asset-plan-inputs-public-unit", "headless-asset-plan-execution-unit", "headless-asset-plan-change-unit",
            "headless-asset-composition-preview-unit", "headless-asset-composition-public-unit", "headless-asset-public-reads-unit", "contract-family-surface-unit"))
    required.update(name for name, check in PUBLISHED_FORM_CHECKS.items()
                    if set(paths).intersection(check.get("automatic_sources", ())) and _automatic_files_available(root, check))
    selective_support = (SELECTIVE_STARTUP_REQUIRED
        + PUBLISHED_FORM_CHECKS["headless-training-runtime-unit"]["automatic_required_files"]
        + (SELECTIVE_STARTUP_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_headless_training_runtime.py",
            "dev-tools/helpers/tests/test_control_plane_support_registry.py", "dev-tools/helpers/tests/test_control_plane_supporting_work.py",
            "dev-tools/helpers/tests/test_control_plane_focused.py"))
    selective_startup = (set(paths) == set(SELECTIVE_STARTUP_SCOPE) and "focused-tests" not in explicit_required
        and all(_automatic_files_available(root, {"automatic_required_files": selective_support[index:index+16]})
            for index in range(0, len(selective_support), 16)))
    if selective_startup:
        required.add("headless-training-selective-startup-unit")
    private_staging_support = (TRAINING_HOST_REVIEW_CODE + TRAINING_HOST_REVIEW_TESTS
        + PUBLISHED_FORM_CHECKS["headless-approved-training-owner-unit"]["automatic_required_files"]
        + PUBLISHED_FORM_CHECKS["model-training-lifecycle-unit"]["automatic_required_files"]
        + (TRAINING_STAGING_CONTROLLER, TRAINING_START_CONTROLLER_TEST,
            "dev-tools/helpers/tests/test_control_plane_headless_training_owner.py",
            "dev-tools/helpers/tests/test_control_plane_headless_training_execution.py",
            TRAINING_FRESH_GUARD_TEST, "dev-tools/helpers/tests/test_control_plane_focused.py"))
    private_staging_routing = (set(paths) == set(TRAINING_STAGING_SCOPE) and "focused-tests" not in explicit_required
        and all(_automatic_files_available(root, {"automatic_required_files": private_staging_support[index:index+16]})
            for index in range(0, len(private_staging_support), 16)))
    training_review = PUBLISHED_FORM_CHECKS["headless-training-host-review-unit"]
    training_review_support = training_review["automatic_required_files"]
    # The fixed closure now spans 17 files. Keep the per-call 16-file safety
    # limit and require EVERY finite batch, as with other larger profiles.
    if (set(paths).intersection(training_review["automatic_sources"])
            and all(_automatic_files_available(root, {"automatic_required_files": training_review_support[index:index+16]})
                for index in range(0, len(training_review_support), 16))):
        required.add("headless-training-host-review-unit")
    resource_approval_available = _DeferredSupport(root, TRAINING_RESOURCE_APPROVAL_REQUIRED)
    if (set(paths).intersection(set(TRAINING_RESOURCE_APPROVAL_CODE) - {"modules/contracts/headless/index.ts"})
            and resource_approval_available):
        required.add("headless-training-resource-approval-unit")
    required.update(name for name, check in PUBLISHED_FORM_CHECKS.items()
                    if check.get("companion_to") in required and set(paths).intersection(check["sources"]))
    local_copy_support = (BOUNDED_LOCAL_MODEL_COPY_SCOPE + ("dev-tools/helpers/tests/test_control_plane_focused.py", "dev-tools/helpers/tests/test_control_plane_support_registry.py")
        + tuple(name for identity in ("headless-training-io-retirement-unit", "headless-approved-training-owner-unit")
            for name in PUBLISHED_FORM_CHECKS[identity]["automatic_required_files"]))
    local_copy_routing = (set(TRAINING_IO_RETIREMENT_SCOPE) <= set(paths) <= set(BOUNDED_LOCAL_MODEL_COPY_SCOPE)
        and (BOUNDED_LOCAL_MODEL_COPY in paths or "headless-training-io-retirement-unit" in explicit_required)
        and all(_automatic_files_available(root, {"automatic_required_files": local_copy_support[index:index+16]})
                for index in range(0, len(local_copy_support), 16)))
    if local_copy_routing:
        # Mapping edits exercise the complete importing feature and owner,
        # including a source slice explicitly adopted before the mapping fix.
        required.update(("headless-training-io-retirement-unit", "headless-training-io-retirement-types",
                         "headless-approved-training-owner-unit", "headless-approved-training-owner-types"))
    # Exact training fixture/producer files have their own executed regression
    # profile. They do not require unrelated operational UI fixtures. Preserve
    # explicit operational coverage, unavailable-file and every other-path rule.
    training_fixture = PUBLISHED_FORM_CHECKS["training-local-loader-fixture-unit"]
    isolated_training_fixture = ("training-local-loader-fixture-unit" in required and
                                 _automatic_files_available(root, training_fixture))
    if (set(ASSET_WINDOW_DESKTOP_COHORT) <= set(paths) <= set(ASSET_WINDOW_PREPARATION_SCOPE)
            and "modules/contracts/headless/index.ts" not in paths
            and not {"focused-tests", "control-plane"}.intersection(explicit_required)
            and asset_window_available and _private_asset_delivery_host_only(root)):
        # This complete private delivery cohort owns its exact Root callback,
        # contract/IPC/authority consumers and original public Asset regressions.
        # Root membership in unrelated training/download/server profiles must
        # not start those batches. Explicit checks, mixed or missing support
        # retain conservative coverage; this is never final qualification.
        required.difference_update(set(PUBLISHED_FORM_CHECKS) - set(ASSET_WINDOW_DESKTOP_CHECKS) - explicit_required)
        required.update(ASSET_WINDOW_DESKTOP_CHECKS)
    profile_sources = {name: _profile_coverage_sources(name, explicit_required) for name in required if name in PUBLISHED_FORM_CHECKS}
    covered = {p: [c["id"] for c in checks
                   if (any(fnmatch.fnmatchcase(p, pat) for pat in c["patterns"]) and not (
                       c["id"] == "operational-ui" and c["id"] not in explicit_required and
                       isolated_training_fixture and p in training_fixture["automatic_sources"]))
                   or (c["id"] in required and (
                       p in OPT_IN_REGRESSION_CHECKS.get(c["id"], ()) or
                       (c["id"] == HEADLESS_DESKTOP_READ_CHECK and p in headless_sources) or
                       (c["id"] == HEADLESS_DESKTOP_ACTIVATION_CHECK and p in activation_sources) or
                       (c["id"] == HEADLESS_PACKAGED_CHECK and p in HEADLESS_PACKAGED_SOURCES) or
                       p in profile_sources.get(c["id"], ()) or
                       (c["id"] == "standard-source-fixture-runner" and p in STANDARD_RUNNER_SOURCES) or
                       (c["id"] == "asset-browser-qualification-contract" and p in ASSET_BROWSER_SOURCES)
                   ))]
               for p in paths}
    # The fixed controller config is exercised by controller routing/isolation
    # tests. Generic config ownership has no runnable test files for this INI.
    if "dev-tools/config/pytest-focused.ini" in covered:
        covered["dev-tools/config/pytest-focused.ini"] = [name for name in covered["dev-tools/config/pytest-focused.ini"] if name != "focused-tests"]
    if any(not matches for matches in covered.values()):
        refuse("verification.unclassified-impact", "Every changed path must have a tracked verification rule.", "Add a bounded catalog rule and a regression test for the uncovered impact.")
    selected = [c for c in checks if c["id"] in required or any(c["id"] in matches for matches in covered.values())]
    selected_ids = {c["id"] for c in selected}
    if (paths and all(path in AUTOMATIC_COVERAGE_REPAIR_SCOPE or
                     re.fullmatch(r"dev-tools/helpers/tests/test_control_plane[A-Za-z0-9_]*\.py", path)
                     for path in paths)
            and set(AUTOMATIC_COVERAGE_REPAIR_SCOPE[:2]) <= set(paths)
            and {"control-plane", "scoped-roadmaps-view"} <= selected_ids
            and "focused-tests" not in explicit_required
            and _DeferredSupport(root, AUTOMATIC_COVERAGE_REPAIR_SUPPORT)):
        # Run the ENTIRE original controller and DOM suites. Only the redundant
        # directory owner and duplicate wrapper are removed in this exact scope.
        # No controller filter, test omission or changed time budget is used.
        selected = [check for check in selected if check["id"] != "focused-tests"
            and not (check["id"] == "review-site" and "review-site" not in explicit_required)]
    if ("controller-environment-unit" in selected_ids and paths
            and set(paths) <= set(CONTROLLER_ENVIRONMENT_SCOPE)
            and not {"focused-tests", "control-plane"}.intersection(explicit_required)
            and controller_environment_available):
        selected = [check for check in selected if check["id"] != "focused-tests"
            and not (check["id"] == "review-site" and "review-site" not in explicit_required
                     and "scoped-roadmaps-view" in selected_ids)]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_controller_environment.", "-k", "test_control_plane_focused."]
    if ("original-source-fixture-unit" in selected_ids and paths
            and set(paths) <= set(SOURCE_BOUND_FIXTURE_SCOPE)
            and not {"focused-tests", "control-plane"}.intersection(explicit_required)
            and source_bound_fixture_available):
        selected = [check for check in selected if check["id"] != "focused-tests"]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_source_bound_fixtures.", "-k", "test_control_plane_focused."]
    if ("contract-family-surface-unit" in selected_ids and paths
            and set(paths) <= set(CONTRACT_FAMILY_COMPATIBILITY_SCOPE)
            and (not set(paths) <= _SHARED_HEADLESS_SUPPORT_SOURCES
                 or "contract-family-surface-unit" in explicit_required)
            and not {"focused-tests", "control-plane"}.intersection(explicit_required)
            and contract_family_available):
        # Keep every selected feature regression/type check. Only the generic
        # directory expansion is replaced by the complete contract surfaces.
        selected = [check for check in selected if check["id"] != "focused-tests"]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_contract_family_compatibility.", "-k", "test_control_plane_focused."]
    # Exact authored-fixture collection runs the complete guard/core fixtures.
    # Keep explicit generic coverage, missing support and every unknown neighbor.
    authored = PUBLISHED_FORM_CHECKS["authored-fixture-collection"]
    if ("authored-fixture-collection" in selected_ids and paths
            and set(paths) <= set(AUTHORED_FIXTURE_COLLECTION_SCOPE)
            and not {"focused-tests", "control-plane"}.intersection(explicit_required)
            and _automatic_files_available(root, authored)):
        selected = [check for check in selected if check["id"] != "focused-tests"]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_authored_fixture_collection.", "-k", "test_control_plane_focused."]
    declared_sources = {path for check, paths in IMAGE_FORM_CHECKS.items() if check in selected_ids for path in paths}
    declared_sources.update(path for check in required for path in OPT_IN_REGRESSION_CHECKS.get(check, ()))
    declared_sources.update(path for check in required for path in profile_sources.get(check, ())
        if check != "headless-training-fresh-trial-guard-unit" or path not in TRAINING_FRESH_DIAGNOSTIC_PRODUCERS)
    if "standard-source-fixture-runner" in required:
        declared_sources.update(STANDARD_RUNNER_SOURCES)
    if "asset-browser-qualification-contract" in required:
        declared_sources.update(ASSET_BROWSER_SOURCES)
    if HEADLESS_DESKTOP_READ_CHECK in required:
        declared_sources.update(headless_sources)
    if HEADLESS_DESKTOP_ACTIVATION_CHECK in required:
        declared_sources.update(activation_sources)
    if HEADLESS_MCP_CHECK in selected_ids:
        declared_sources.update(HEADLESS_MCP_SOURCES)
    if HEADLESS_PACKAGED_CHECK in required:
        declared_sources.update(HEADLESS_PACKAGED_SOURCES)
    selected_profiles = [name for name in QUALIFICATION_PROFILES if name in selected_ids]
    if selected_profiles:
        data = read_json(confined_path(root, "dev-tools/config/contributor-check-profiles.json"))
        fields(data, {"schema_version", "profiles"}, {"schema_version", "profiles"})
        if data["schema_version"] != "contributor-check-profiles-v1" or not isinstance(data["profiles"], dict):
            refuse("verification.profile-schema", "Use the versioned source-owned profile schema.")
    for profile_id in selected_profiles:
        profile = data.get("profiles", {}).get(profile_id)
        fields(profile, {"test_paths", "source_paths"}, {"test_paths", "source_paths"})
        source_paths = profile["source_paths"]
        if not isinstance(source_paths, list) or not 1 <= len(source_paths) <= 200 or not all(isinstance(p, str) for p in source_paths):
            refuse("verification.profile-coverage", "Use bounded explicit source coverage for a registered profile.")
        test_paths = profile["test_paths"]
        if (not isinstance(test_paths, list) or not 1 <= len(test_paths) <= 100
                or not all(isinstance(p, str) for p in test_paths)
                or len(set(test_paths)) != len(test_paths)):
            refuse("verification.profile-coverage", "Use bounded explicit tests for a registered profile.")
        declared_sources.update(relative(p) for p in source_paths + test_paths)
    # Joint ownership comes only from selected, individually valid profiles and exact checks.
    # Unknown paths and an explicitly requested generic check retain fallback.
    focused = [p for p, matches in covered.items() if "focused-tests" in matches]
    if "focused-tests" not in required and all(p in declared_sources for p in focused):
        selected = [c for c in selected if c["id"] != "focused-tests"]
    if (set(CHECKPOINT_COPY_SCOPE) <= set(paths) <= set(CHECKPOINT_COPY_SCOPE + CHECKPOINT_COPY_OWNER_SCOPE)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": CHECKPOINT_COPY_REQUIRED})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            # Keep the actual feature unit/types separate from the exact routing
            # suites; never admit unrelated physical Native integration tests.
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_checkpoint_copy.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(TEXT_WORKFLOW_SCOPE + TEXT_TOKENIZATION_SCOPE)
            and ("dev-tools/helpers/control_plane/catalog.py" in paths or TEXT_WORKFLOW_CONTROLLER in paths)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": TEXT_WORKFLOW_REQUIRED + TEXT_TOKENIZATION_REQUIRED +
                (TEXT_WORKFLOW_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_focused.py")})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_headless_text_generation.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(MANAGED_WORKFLOW_READ_SCOPE)
            and ("dev-tools/helpers/control_plane/catalog.py" in paths or MANAGED_WORKFLOW_READ_CONTROLLER in paths)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": MANAGED_WORKFLOW_READ_REQUIRED +
                (MANAGED_WORKFLOW_READ_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_focused.py")})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_managed_workflow_reads.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(MANAGED_WORKFLOW_TRANSPORT_SCOPE)
            and ("dev-tools/helpers/control_plane/catalog.py" in paths or MANAGED_WORKFLOW_TRANSPORT_CONTROLLER in paths)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": MANAGED_WORKFLOW_TRANSPORT_REQUIRED +
                (MANAGED_WORKFLOW_TRANSPORT_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_focused.py")})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_managed_workflow_transport.", "-k", "test_control_plane_managed_workflow_reads.",
                "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(MODEL_PRESENTATION_SCOPE)
            and ("dev-tools/helpers/control_plane/catalog.py" in paths or MODEL_PRESENTATION_CONTROLLER in paths)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": MODEL_PRESENTATION_REQUIRED +
                (MODEL_PRESENTATION_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_focused.py")})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_model_presentation.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(SAVED_CUSTOMIZATION_TRANSPORT_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", "dev-tools/helpers/tests/test_control_plane_saved_customization_transport.py"} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and saved_view_transport_available and "saved-customization-transport-unit" in selected_ids):
        selected = [check for check in selected if check["id"] != "focused-tests"]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_saved_customization_transport.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(SAVED_STUDIO_VIEW_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", SAVED_STUDIO_VIEW_CONTROLLER} <= set(paths)
            and explicit_required <= {"architecture", "documentation", "agent-support", "saved-studio-view-unit", "saved-studio-view-types"}
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and "saved-studio-view-unit" in selected_ids
            and _DeferredSupport(root, SAVED_STUDIO_VIEW_REQUIRED) and _saved_studio_host_read_only(root)):
        # Whole lifecycle, authorization, verified artifacts, native UI and actual
        # host types cover this proven single-callback change. Keep broad discovery
        # for every unknown path, unavailable support file or unrelated host edit.
        owned_checks = {"saved-studio-view-unit", "saved-studio-view-types", "documentation", "agent-support", "architecture", "control-plane"}
        selected = [check for check in selected if check["id"] in owned_checks]
        for name in paths:
            covered[name] = [identity for identity in covered[name] if identity in owned_checks]
            if name in SAVED_STUDIO_VIEW_CODE + SAVED_STUDIO_VIEW_TESTS[:2]:
                covered[name] = list(dict.fromkeys(covered[name] + ["saved-studio-view-unit", "saved-studio-view-types"]))
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_saved_studio_view.", "-k", "test_control_plane_focused.",
                "-k", "test_control_plane_saved_customization_transport."]
    if (paths and set(paths) <= set(ASSET_NATIVE_ACTIVATION_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", "dev-tools/helpers/tests/test_control_plane_asset_native_activation.py"} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and asset_native_activation_available and _asset_native_activation_bridge_only(root, paths)):
        owned_checks = set(explicit_required) | {"asset-native-activation-unit", "asset-native-activation-sdk", "asset-native-activation-types",
            "asset-native-activation-server-build", "asset-native-activation-thin-build", "asset-native-activation-mcp-types",
            "headless-asset-window-preparation-unit", "headless-asset-window-preparation-types", "headless-desktop-takeover-controls",
            "managed-headless-browser-presentation-host", "managed-headless-browser-consent-http", "managed-native-asset-ui",
            "native-asset-editor-unit", "native-asset-editor-ui", "native-asset-editor-types", "contract-family-surface-unit",
            "documentation", "agent-support", "architecture", "control-plane"}
        selected = [check for check in selected if check["id"] in owned_checks]
        for name in paths:
            covered[name] = [identity for identity in covered[name] if identity in owned_checks]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests",
                "-p", "test_control_plane*.py", "-k", "test_control_plane_asset_native_activation.",
                "-k", "test_control_plane_native_asset_editor_presentation.", "-k", "test_control_plane_managed_native_asset.",
                "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(MANUAL_ASSET_HANDOFF_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", "dev-tools/helpers/tests/test_control_plane_manual_asset_handoff.py"} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required) and manual_asset_handoff_available):
        owned_checks = set(explicit_required) | {"manual-asset-handoff-unit", "manual-asset-handoff-types", "manual-asset-handoff-thin-build",
            "native-asset-editor-unit", "native-asset-editor-ui", "native-asset-editor-types", "headless-desktop-window-renderer",
            "headless-desktop-takeover-controls", "managed-native-asset-ui", "documentation", "agent-support", "architecture", "control-plane"}
        selected = [check for check in selected if check["id"] in owned_checks]
        for name in paths:
            covered[name] = [identity for identity in covered[name] if identity in owned_checks]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests",
                "-p", "test_control_plane*.py", "-k", "test_control_plane_manual_asset_handoff.",
                "-k", "test_control_plane_native_asset_editor_presentation.", "-k", "test_control_plane_managed_native_asset.",
                "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(MANAGED_NATIVE_ASSET_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", "dev-tools/helpers/tests/test_control_plane_managed_native_asset.py"} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and managed_native_asset_available and _managed_native_asset_bridge_only(root, paths)):
        owned_checks = set(explicit_required) | {"managed-native-asset-protocol-unit", "managed-native-asset-ui", "managed-native-asset-types",
            "managed-native-asset-server-build", "managed-native-asset-thin-build", "managed-headless-browser-presentation",
            "managed-headless-browser-presentation-host", "managed-headless-browser-consent-http", "managed-workflow-transport-types",
            "native-asset-editor-unit", "native-asset-editor-ui", "native-asset-editor-types", "contract-family-surface-unit",
            "documentation", "agent-support", "architecture", "control-plane"}
        selected = [check for check in selected if check["id"] in owned_checks]
        for name in paths:
            covered[name] = [identity for identity in covered[name] if identity in owned_checks]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests",
                "-p", "test_control_plane*.py", "-k", "test_control_plane_managed_native_asset.",
                "-k", "test_control_plane_native_asset_editor_presentation.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(NATIVE_ASSET_EDITOR_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", NATIVE_ASSET_EDITOR_CONTROLLER} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and "native-asset-editor-unit" in selected_ids and native_asset_editor_available
            and _native_asset_desktop_bridge_only(root, paths)):
        selected = [check for check in selected if check["id"] != "focused-tests"]
        if set(paths).intersection(NATIVE_ASSET_DESKTOP_BRIDGE_SOURCES):
            owned_checks = set(explicit_required) | {"native-asset-editor-unit", "native-asset-editor-ui", "native-asset-editor-types",
                "native-asset-desktop-bridge-types", "headless-asset-window-preparation-unit", "headless-asset-window-preparation-types",
                "headless-model-record-presentation-unit", "headless-model-record-presentation-types", "headless-desktop-window-renderer",
                "headless-desktop-takeover-controls", "headless-ui-control-authority", "contract-family-surface-unit",
                "documentation", "agent-support", "architecture", "control-plane"}
            selected = [check for check in selected if check["id"] in owned_checks]
            for name in paths:
                covered[name] = [identity for identity in covered[name] if identity in owned_checks]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_native_asset_editor_presentation.", "-k", "test_control_plane_focused.",
                "-k", "test_control_plane_support_registry.", "-k", "test_control_plane_supporting_work."]
    if (paths and set(paths) <= set(SAVED_CUSTOMIZATION_VIEW_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", SAVED_CUSTOMIZATION_VIEW_CONTROLLER} <= set(paths)
            and "focused-tests" not in explicit_required and "saved-customization-view-unit" in selected_ids
            and _automatic_files_available(root, {"automatic_required_files": SAVED_CUSTOMIZATION_VIEW_REQUIRED})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_saved_customization_view.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(ASSET_WINDOW_PREPARATION_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", ASSET_WINDOW_PREPARATION_CONTROLLER} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and "headless-asset-window-preparation-unit" in selected_ids
            and asset_window_available
            and (ASSET_WINDOW_DELIVERY_CODE[5] not in paths or _private_asset_delivery_host_only(root))):
        if (set(ASSET_WINDOW_DESKTOP_COHORT) <= set(paths)
                and "modules/contracts/headless/index.ts" not in paths):
            selected = [check for check in selected if check["id"] != "focused-tests"]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_asset_window.", "-k", "test_control_plane_focused.",
                "-k", "test_control_plane_saved_studio_view."]
    if (paths and set(paths) <= set(MODEL_WINDOW_JOURNEY_SCOPE)
            and ("dev-tools/helpers/control_plane/catalog.py" in paths or MODEL_WINDOW_JOURNEY_CONTROLLER in paths)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": MODEL_WINDOW_JOURNEY_REQUIRED +
                (MODEL_WINDOW_JOURNEY_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_focused.py")})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_model_window_journey.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(MANAGED_MODEL_WINDOW_SCOPE)
            and ("dev-tools/helpers/control_plane/catalog.py" in paths or MANAGED_MODEL_WINDOW_CONTROLLER in paths)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": MANAGED_MODEL_WINDOW_REQUIRED +
                (MANAGED_MODEL_WINDOW_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_focused.py")})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_managed_model_window.", "-k", "test_control_plane_focused."]
    # Preparing a Desktop fixture never starts its focus-dependent actual case.
    if (paths and set(paths) <= set(ASSET_DESKTOP_WORKFLOW_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", ASSET_WORKFLOW_CONTROLLER} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and "headless-desktop-asset-workflow-profile-unit" in selected_ids
            and _DeferredSupport(root, ASSET_DESKTOP_WORKFLOW_REQUIRED + (ASSET_WORKFLOW_CONTROLLER,
                "dev-tools/helpers/tests/test_control_plane_focused.py", "dev-tools/helpers/tests/test_control_plane_managed_model_window.py"))):
        owned_checks = set(explicit_required) | {"headless-desktop-asset-workflow-profile-unit", "headless-desktop-asset-workflow-profile-types",
            "headless-asset-workflow-journey-unit", "headless-asset-workflow-journey-types", "headless-asset-workflow-runner-types",
            "headless-asset-workflow-control-unit", "documentation", "agent-support", "architecture", "control-plane"}
        selected = [check for check in selected if check["id"] in owned_checks]
        for name in paths:
            covered[name] = [identity for identity in covered[name] if identity in owned_checks]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", ASSET_WORKFLOW_CONTROLLER,
                "dev-tools/helpers/tests/test_control_plane_focused.py", "dev-tools/helpers/tests/test_control_plane_managed_model_window.py"]
    # Only a complete known storage scope can use the related framework suites.
    if (paths and set(paths) <= set(ASSET_WORKFLOW_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", ASSET_WORKFLOW_CONTROLLER} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and "headless-asset-workflow-journey-unit" in selected_ids
            and _asset_bridge_only(root, paths, ASSET_WORKFLOW_FIXTURE_GUARDS)
            and _automatic_files_available(root, {"automatic_required_files": ASSET_WORKFLOW_REQUIRED +
                (ASSET_WORKFLOW_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_focused.py")})):
        owned_checks = set(explicit_required) | {"headless-asset-workflow-journey-unit", "headless-asset-workflow-journey-types",
            "headless-asset-workflow-runner-types", "headless-approved-dataset-task-wiring", "managed-assets-restart-loader",
            "documentation", "agent-support", "architecture", "control-plane"}
        selected = [check for check in selected if check["id"] in owned_checks]
        for name in paths:
            covered[name] = [identity for identity in covered[name] if identity in owned_checks]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests",
                "-p", "test_control_plane*.py", "-k", "test_control_plane_headless_asset_workflow.",
                "-k", "test_control_plane_focused.", "-k", "test_control_plane_managed_model_window."]
    # Exact story/task sources have complete related controller coverage. Unknown
    if (paths and set(paths) <= set(ASSET_REVIEW_ORDER_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", ASSET_WORKFLOW_CONTROLLER} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and "headless-asset-review-order-unit" in selected_ids
            and _asset_review_order_only(root, paths) and _asset_bridge_only(root, paths, ASSET_WORKFLOW_FIXTURE_GUARDS)
            and _asset_bridge_only(root, paths, ASSET_APPROVAL_PUBLICATION_GUARDS)
            and _DeferredSupport(root, ASSET_REVIEW_ORDER_REQUIRED + ASSET_WORKFLOW_REQUIRED + ASSET_APPROVAL_PUBLICATION_REQUIRED +
                (ASSET_WORKFLOW_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_focused.py"))):
        owned_checks = set(explicit_required) | {"headless-asset-review-order-unit", "headless-asset-review-order-types",
            "headless-asset-workflow-journey-unit", "headless-asset-workflow-journey-types", "headless-asset-workflow-runner-types",
            "headless-approved-dataset-task-wiring", "managed-assets-restart-loader", "documentation", "agent-support", "architecture", "control-plane"}
        selected = [check for check in selected if check["id"] in owned_checks]
        for name in paths:
            covered[name] = [identity for identity in covered[name] if identity in owned_checks]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests",
                "-p", "test_control_plane*.py", "-k", "test_control_plane_headless_asset_workflow.",
                "-k", "test_control_plane_focused.", "-k", "test_control_plane_managed_model_window."]
    if (paths and set(paths) <= set(ASSET_OWNED_ARTIFACT_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", ASSET_WORKFLOW_CONTROLLER} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and "headless-owned-asset-artifacts-unit" in selected_ids
            and _asset_bridge_only(root, paths, ASSET_OWNED_ARTIFACT_GUARDS)
            and _DeferredSupport(root, ASSET_OWNED_ARTIFACT_CODE + ASSET_OWNED_ARTIFACT_TESTS + ASSET_WORKFLOW_REQUIRED +
                (ASSET_WORKFLOW_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_focused.py", "dev-tools/helpers/tests/test_control_plane_managed_model_window.py"))):
        owned_checks = set(explicit_required) | {"headless-owned-asset-artifacts-unit", "headless-owned-asset-artifacts-types",
            "headless-asset-draft-change-unit", "headless-asset-draft-change-types", "headless-asset-draft-transition-unit", "headless-asset-draft-transition-types",
            "headless-asset-draft-public-unit", "headless-asset-draft-public-types", "headless-asset-draft-public-mcp-types", "headless-asset-draft-public-server-build",
            "headless-asset-metadata-unit", "headless-asset-metadata-types", "headless-asset-workflow-journey-unit", "headless-asset-workflow-journey-types",
            "headless-asset-workflow-runner-types", "documentation", "agent-support", "architecture", "control-plane"}
        selected = [check for check in selected if check["id"] in owned_checks]
        for name in paths:
            covered[name] = [identity for identity in covered[name] if identity in owned_checks]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", ASSET_WORKFLOW_CONTROLLER,
                "dev-tools/helpers/tests/test_control_plane_focused.py", "dev-tools/helpers/tests/test_control_plane_managed_model_window.py"]
    if (paths and set(paths) <= set(SYSTEM_LIFECYCLE_INPUTS_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", SYSTEM_LIFECYCLE_INPUTS_CONTROLLER} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and "headless-system-lifecycle-inputs-unit" in selected_ids
            and _asset_bridge_only(root, paths, SYSTEM_LIFECYCLE_INPUTS_GUARDS)
            and _DeferredSupport(root, SYSTEM_LIFECYCLE_INPUTS_REQUIRED + (SYSTEM_LIFECYCLE_INPUTS_CONTROLLER,
                "dev-tools/helpers/tests/test_control_plane_focused.py"))):
        lifecycle_checks = set(explicit_required) | {"headless-system-lifecycle-public-unit", "headless-system-lifecycle-public-types",
            "headless-system-lifecycle-public-mcp-types", "headless-system-lifecycle-public-server-build", "headless-system-lifecycle-inputs-unit", "headless-system-lifecycle-inputs-types",
            "contract-family-surface-unit", "documentation", "agent-support", "architecture", "control-plane"}
        selected = [check for check in selected if check["id"] in lifecycle_checks]
        for name in paths:
            covered[name] = [identity for identity in covered[name] if identity in lifecycle_checks]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", SYSTEM_LIFECYCLE_INPUTS_CONTROLLER,
                "dev-tools/helpers/tests/test_control_plane_focused.py"]
    if (paths and set(paths) <= set(SYSTEM_LIFECYCLE_PUBLIC_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", SYSTEM_LIFECYCLE_PUBLIC_CONTROLLER} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and "headless-system-lifecycle-public-unit" in selected_ids
            and _asset_bridge_only(root, paths, SYSTEM_LIFECYCLE_PUBLIC_GUARDS)
            and _DeferredSupport(root, SYSTEM_LIFECYCLE_PUBLIC_REQUIRED + SYSTEM_LIFECYCLE_PUBLIC_TESTS + (SYSTEM_LIFECYCLE_PUBLIC_CONTROLLER,
                SYSTEM_LIFECYCLE_INPUTS_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_focused.py"))):
        lifecycle_public_checks = set(explicit_required) | {"headless-system-lifecycle-public-unit", "headless-system-lifecycle-public-types",
            "headless-system-lifecycle-public-mcp-types", "headless-system-lifecycle-public-server-build",
            "headless-system-lifecycle-inputs-unit", "headless-system-lifecycle-inputs-types", "contract-family-surface-unit",
            "documentation", "agent-support", "architecture", "control-plane"} | {'headless-system-design-public-mcp-types', 'headless-system-design-public-unit', 'headless-system-design-public-server-build', 'headless-system-design-public-types'}
        selected = [check for check in selected if check["id"] in lifecycle_public_checks]
        for name in paths:
            covered[name] = [identity for identity in covered[name] if identity in lifecycle_public_checks]
            if name in SYSTEM_LIFECYCLE_PUBLIC_CODE:
                covered[name] = sorted(set(covered[name]) | {"headless-system-lifecycle-public-unit", "headless-system-lifecycle-public-types"})
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", SYSTEM_LIFECYCLE_PUBLIC_CONTROLLER,
                SYSTEM_LIFECYCLE_INPUTS_CONTROLLER, "dev-tools/helpers/tests/test_control_plane_focused.py"]
    if (paths and set(paths) <= set(SYSTEM_DESIGN_PREPARATION_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", SYSTEM_DESIGN_PREPARATION_CONTROLLER} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and "headless-system-design-preparation-unit" in selected_ids
            and _asset_bridge_only(root, paths, SYSTEM_DESIGN_PREPARATION_GUARDS)
            and _DeferredSupport(root, SYSTEM_DESIGN_PREPARATION_REQUIRED + (SYSTEM_DESIGN_PREPARATION_CONTROLLER,
                "dev-tools/helpers/tests/test_control_plane_focused.py"))):
        preparation_checks = set(explicit_required) | {"headless-system-design-preparation-unit", "headless-system-design-preparation-types",
            "contract-family-surface-unit", "documentation", "agent-support", "architecture", "control-plane"} | {'headless-system-design-public-mcp-types', 'headless-system-design-public-unit', 'headless-system-design-public-server-build', 'headless-system-design-public-types'}
        selected = [check for check in selected if check["id"] in preparation_checks]
        for name in paths:
            covered[name] = [identity for identity in covered[name] if identity in preparation_checks]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", SYSTEM_DESIGN_PREPARATION_CONTROLLER,
                "dev-tools/helpers/tests/test_control_plane_focused.py"]
    if (paths and set(paths) <= set(SYSTEM_DESIGN_PUBLIC_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", SYSTEM_DESIGN_PUBLIC_CONTROLLER} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and "headless-system-design-public-unit" in selected_ids
            and _asset_bridge_only(root, paths, SYSTEM_DESIGN_PUBLIC_GUARDS)
            and _DeferredSupport(root, SYSTEM_DESIGN_PUBLIC_REQUIRED + SYSTEM_DESIGN_PUBLIC_CONTROLLERS)):
        design_public_checks = set(explicit_required) | {"headless-system-design-public-unit", "headless-system-design-public-types",
            "headless-system-design-public-mcp-types", "headless-system-design-public-server-build",
            "contract-family-surface-unit", "documentation", "agent-support", "architecture", "control-plane"}
        selected = [check for check in selected if check["id"] in design_public_checks]
        for name in paths:
            covered[name] = [identity for identity in covered[name] if identity in design_public_checks]
            if name in SYSTEM_DESIGN_PUBLIC_CODE:
                covered[name] = sorted(set(covered[name]) | {"headless-system-design-public-unit", "headless-system-design-public-types"})
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", *SYSTEM_DESIGN_PUBLIC_CONTROLLERS]
    if (paths and set(paths) <= set(SYSTEM_DESIGN_OWNER_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", SYSTEM_DESIGN_OWNER_CONTROLLER} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and "headless-system-design-owner-unit" in selected_ids
            and _DeferredSupport(root, SYSTEM_DESIGN_OWNER_REQUIRED + SYSTEM_DESIGN_OWNER_CONTROLLERS)):
        owner_checks = set(explicit_required) | {"headless-system-design-owner-unit", "headless-system-design-owner-types",
            "documentation", "agent-support", "architecture", "control-plane"} | {'headless-system-design-public-mcp-types', 'headless-system-design-public-unit', 'headless-system-design-public-server-build', 'headless-system-design-public-types'}
        selected = [check for check in selected if check["id"] in owner_checks]
        for name in paths:
            covered[name] = [identity for identity in covered[name] if identity in owner_checks]
            if name in SYSTEM_DESIGN_OWNER_CODE:
                covered[name] = sorted(set(covered[name]) | {"headless-system-design-owner-unit", "headless-system-design-owner-types"})
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", *SYSTEM_DESIGN_OWNER_CONTROLLERS]
    if (paths and set(paths) <= set(SYSTEM_DESIGN_EXECUTION_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", SYSTEM_DESIGN_EXECUTION_CONTROLLER} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and "headless-system-design-execution-unit" in selected_ids
            and _asset_bridge_only(root, paths, SYSTEM_DESIGN_EXECUTION_GUARDS)
            and _DeferredSupport(root, SYSTEM_DESIGN_EXECUTION_REQUIRED + SYSTEM_DESIGN_EXECUTION_TESTS + SYSTEM_DESIGN_EXECUTION_CONTROLLERS)):
        execution_checks = set(explicit_required) | {"headless-system-design-execution-unit", "headless-system-design-execution-types",
            "contract-family-surface-unit", "documentation", "agent-support", "architecture", "control-plane"}
        selected = [check for check in selected if check["id"] in execution_checks]
        for name in paths:
            covered[name] = [identity for identity in covered[name] if identity in execution_checks]
            if name in SYSTEM_DESIGN_EXECUTION_CODE:
                covered[name] = sorted(set(covered[name]) | {"headless-system-design-execution-unit", "headless-system-design-execution-types"})
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", *SYSTEM_DESIGN_EXECUTION_CONTROLLERS]
    # paths, missing support and an explicit generic request retain the fallback.
    if ("scoped-metrics" in selected_ids and paths and set(paths) <= set(SCOPED_METRICS_SCOPE) | {
            ".implementation-roadmaps/stories-tasks-control-plane/state.json", "docs/stories-tasks-control-plane-implementation-roadmap.md",
            "docs/operations/roadmap-user-task-descriptions.json"}
            and all(_automatic_files_available(root, {"automatic_required_files": SCOPED_METRICS_REQUIRED[index:index+16]})
                    for index in range(0, len(SCOPED_METRICS_REQUIRED), 16))):
        if "control-plane" not in explicit_required:
            selected = [check for check in selected if check["id"] != "control-plane"]
        if "focused-tests" not in explicit_required:
            selected = [check for check in selected if check["id"] != "focused-tests"]
            browser = next((check for check in selected if check["id"] == "review-site"), None)
            if browser is not None:
                browser["argv"] = ["node", "--test", "--test-skip-pattern=^contributor control plane passes focused behavioral qualification$",
                                   "--", "dev-tools/scripts/testing/control-plane-guard.unit.test.mjs"]
    story_check = PUBLISHED_FORM_CHECKS["story-task-bindings"]
    if ("story-task-bindings" in selected_ids and paths and set(paths) <= set(STORY_TASK_SCOPE)
            and "control-plane" not in explicit_required and _automatic_files_available(root, story_check)):
        selected = [check for check in selected if check["id"] != "control-plane"]
    view_check = PUBLISHED_FORM_CHECKS["story-task-view"]
    if ("story-task-view" in selected_ids and paths and set(paths) <= set(STORY_VIEW_SCOPE)
            and _automatic_files_available(root, view_check)):
        if "control-plane" not in explicit_required:
            selected = [check for check in selected if check["id"] != "control-plane"]
        if "focused-tests" not in explicit_required:
            selected = [check for check in selected if check["id"] != "focused-tests"]
            browser = next((check for check in selected if check["id"] == "review-site"), None)
            if browser is not None:
                # Related real Python suites run separately. Keep every DOM
                # case, skipping only its duplicate complete-controller wrapper.
                browser["argv"] = ["node", "--test", "--test-skip-pattern=^contributor control plane passes focused behavioral qualification$",
                                   "--", "dev-tools/scripts/testing/control-plane-guard.unit.test.mjs"]
    # Empty/mixed/unknown scope or missing/nonregular support retains the ordinary
    # complete controller command. The actual argv is bound to plan and receipt.
    if (paths and set(paths) <= set(SUPPORT_REGISTRY_SCOPE) and set(paths) != {"dev-tools/helpers/control_plane/catalog.py"}
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": SUPPORT_REGISTRY_REQUIRED})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            # The complete registry and its actual projection consumers. No
            # product, model or Native suite is needed for this closed format.
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py"]
            for test in SUPPORT_REGISTRY_TESTS:
                controller["argv"].extend(["-k", test])
    storage_files = ROADMAP_STORAGE_SCOPE + ROADMAP_STORAGE_CONTROLLER_TESTS
    if (set(paths) == set(ROADMAP_STORAGE_SCOPE) and
            all(_automatic_files_available(root, {"automatic_required_files": storage_files[index:index+16]})
                for index in range(0, len(storage_files), 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "dev-tools/helpers/tests/test_control_plane_roadmap_storage.py", "--related"]
    if (set(paths) == set(DETERMINISTIC_SUPPORT_SCOPE) and "focused-tests" not in explicit_required and
            all(_automatic_files_available(root, {"automatic_required_files": DETERMINISTIC_SUPPORT_REQUIRED[index:index+16]})
                for index in range(0, len(DETERMINISTIC_SUPPORT_REQUIRED), 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            # Discovery preserves sibling imports; repeated native unittest -k
            # filters execute only these two existing regression modules.
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                                  "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                                  "-k", "test_control_plane_deterministic_support.",
                                  "-k", "test_control_plane_focused."]
    model_training_support = (MODEL_TRAINING_BOUND_REQUIRED
                             + PUBLISHED_FORM_CHECKS["headless-training-result-validation-unit"]["automatic_required_files"])
    if (set(MODEL_TRAINING_ROUTING_SCOPE) <= set(paths) <= set(MODEL_TRAINING_BOUND_SCOPE + MODEL_TRAINING_OWNER_SCOPE)
            and "focused-tests" not in explicit_required and
            all(_automatic_files_available(root, {"automatic_required_files": model_training_support[index:index+16]})
                for index in range(0, len(model_training_support), 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            # All related modules run, including their actual complete text/
            # image/parser commands and environment/negative routing cases. This does
            # not trim the model regression file or relax another check limit.
            # Known owner edits remain covered by their independent automatic/
            # required checks; unknown mixed work keeps the broad fallback.
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                                  "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                                  "-k", "test_control_plane_model_training_worker.",
                                  "-k", "test_control_plane_focused.",
                                  "-k", "test_control_plane_training_result_validation."]
    result_support = (TRAINING_RESULT_ROUTING_SCOPE + TRAINING_RESULT_OWNER_SCOPE + TRAINING_RESULT_CONTROLLER_TESTS
                      + PUBLISHED_FORM_CHECKS["headless-training-result-validation-unit"]["automatic_required_files"])
    if (set(TRAINING_RESULT_ROUTING_SCOPE) <= set(paths) <= set(TRAINING_RESULT_ROUTING_SCOPE + TRAINING_RESULT_OWNER_SCOPE)
            and "focused-tests" not in explicit_required and
            all(_automatic_files_available(root, {"automatic_required_files": result_support[index:index+16]})
                for index in range(0, len(result_support), 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            # Reuse the closed-scope mechanism for the result parser and its
            # routing. Run complete related suites, including actual fixed
            # model/Native commands, under the unchanged controller limit.
            # Unknown, mixed, incomplete or explicitly generic work retains
            # full controller discovery; this is not final suite qualification.
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                                  "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                                  *[item for name in TRAINING_RESULT_CONTROLLER_FILTERS for item in ("-k", name)]]
    retirement_support = (TRAINING_OUTPUT_RETIREMENT_SCOPE + TRAINING_OUTPUT_RETIREMENT_OWNER_SCOPE
        + tuple("dev-tools/helpers/tests/" + name.split(".")[0] + ".py" for name in TRAINING_OUTPUT_RETIREMENT_CONTROLLER_FILTERS)
        + PUBLISHED_FORM_CHECKS["headless-training-runtime-unit"]["automatic_required_files"]
        + PUBLISHED_FORM_CHECKS["headless-training-runtime-worker-unit"]["automatic_required_files"]
        + PUBLISHED_FORM_CHECKS["headless-training-result-validation-unit"]["automatic_required_files"]
        + PUBLISHED_FORM_CHECKS["headless-training-output-retirement-unit"]["automatic_required_files"])
    if (set(TRAINING_OUTPUT_RETIREMENT_SCOPE) <= set(paths) <= set(TRAINING_OUTPUT_RETIREMENT_SCOPE + TRAINING_OUTPUT_RETIREMENT_OWNER_SCOPE)
            and "focused-tests" not in explicit_required and
            all(_automatic_files_available(root, {"automatic_required_files": retirement_support[index:index+16]})
                for index in range(0, len(retirement_support), 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            # Whole related routing modules retain actual Native/session/parser
            # execution. This closed owner scope is no final suite qualification.
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[item for name in TRAINING_OUTPUT_RETIREMENT_CONTROLLER_FILTERS for item in ("-k", name)]]
    workflow_support = (PROTECTED_TRAINING_WORKFLOW_SCOPE + PROTECTED_TRAINING_WORKFLOW_OWNER_SCOPE
        + tuple("dev-tools/helpers/tests/" + name.split(".")[0] + ".py" for name in PROTECTED_TRAINING_WORKFLOW_CONTROLLER_FILTERS)
        + PUBLISHED_FORM_CHECKS["headless-protected-training-workflow-unit"]["automatic_required_files"]
        + PUBLISHED_FORM_CHECKS["headless-training-runtime-unit"]["automatic_required_files"]
        + PUBLISHED_FORM_CHECKS["headless-training-output-retirement-unit"]["automatic_required_files"])
    if (set(PROTECTED_TRAINING_WORKFLOW_SCOPE) <= set(paths) <= set(PROTECTED_TRAINING_WORKFLOW_SCOPE + PROTECTED_TRAINING_WORKFLOW_OWNER_SCOPE)
            and "focused-tests" not in explicit_required and
            all(_automatic_files_available(root, {"automatic_required_files": workflow_support[index:index+16]})
                for index in range(0, len(workflow_support), 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            # Whole related routing suites execute their actual fixed feature
            # commands. The full existing text-worker regression remains an
            # independently selected required check for this source Work; do
            # not repeat that long unchanged command inside its routing suite.
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[item for name in PROTECTED_TRAINING_WORKFLOW_CONTROLLER_FILTERS for item in ("-k", name)]]
    files_support = (ORIGINAL_TRAINING_FILES_SCOPE + ORIGINAL_TRAINING_FILES_OWNER_SCOPE
        + tuple("dev-tools/helpers/tests/" + name.split(".")[0] + ".py" for name in ORIGINAL_TRAINING_FILES_CONTROLLER_FILTERS)
        + PUBLISHED_FORM_CHECKS["headless-original-training-files-unit"]["automatic_required_files"]
        + PUBLISHED_FORM_CHECKS["headless-training-runtime-unit"]["automatic_required_files"]
        + PUBLISHED_FORM_CHECKS["headless-training-runtime-worker-unit"]["automatic_required_files"]
        + PUBLISHED_FORM_CHECKS["headless-protected-training-workflow-unit"]["automatic_required_files"]
        + PUBLISHED_FORM_CHECKS["headless-training-output-retirement-unit"]["automatic_required_files"])
    if (set(ORIGINAL_TRAINING_FILES_SCOPE) <= set(paths) <= set(ORIGINAL_TRAINING_FILES_SCOPE + ORIGINAL_TRAINING_FILES_OWNER_SCOPE)
            and "focused-tests" not in explicit_required and
            all(_automatic_files_available(root, {"automatic_required_files": files_support[index:index+16]})
                for index in range(0, len(files_support), 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[item for name in ORIGINAL_TRAINING_FILES_CONTROLLER_FILTERS for item in ("-k", name)]]
    delivery_support = (TRAINING_OUTPUT_DELIVERY_SCOPE + TRAINING_OUTPUT_DELIVERY_OWNER_SCOPE
        + tuple("dev-tools/helpers/tests/" + name.split(".")[0] + ".py" for name in TRAINING_OUTPUT_DELIVERY_CONTROLLER_FILTERS)
        + tuple(name for identity in ("headless-training-output-delivery-unit","headless-original-training-files-unit",
            "headless-training-runtime-unit","headless-training-runtime-worker-unit",
            "headless-protected-training-workflow-unit","headless-training-output-retirement-unit")
            for name in PUBLISHED_FORM_CHECKS[identity]["automatic_required_files"]))
    if (set(TRAINING_OUTPUT_DELIVERY_SCOPE) <= set(paths) <= set(TRAINING_OUTPUT_DELIVERY_SCOPE + TRAINING_OUTPUT_DELIVERY_OWNER_SCOPE)
            and "focused-tests" not in explicit_required and
            all(_automatic_files_available(root, {"automatic_required_files": delivery_support[index:index+16]})
                for index in range(0, len(delivery_support), 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[item for name in TRAINING_OUTPUT_DELIVERY_CONTROLLER_FILTERS for item in ("-k", name)]]
    channel_support = (TRAINING_OUTPUT_CHANNEL_SCOPE + TRAINING_OUTPUT_CHANNEL_OWNER_SCOPE
        + tuple("dev-tools/helpers/tests/" + name.split(".")[0] + ".py" for name in TRAINING_OUTPUT_CHANNEL_CONTROLLER_FILTERS)
        + tuple(name for identity in ("headless-training-output-channel-unit","headless-training-output-delivery-unit",
            "headless-training-runtime-unit","headless-training-runtime-worker-unit")
            for name in PUBLISHED_FORM_CHECKS[identity]["automatic_required_files"]))
    if (set(TRAINING_OUTPUT_CHANNEL_SCOPE) <= set(paths) <= set(TRAINING_OUTPUT_CHANNEL_SCOPE + TRAINING_OUTPUT_CHANNEL_OWNER_SCOPE)
            and "focused-tests" not in explicit_required and
            all(_automatic_files_available(root, {"automatic_required_files": channel_support[index:index+16]})
                for index in range(0, len(channel_support), 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[item for name in TRAINING_OUTPUT_CHANNEL_CONTROLLER_FILTERS for item in ("-k", name)]]
    receiver_support = (TRAINING_OUTPUT_RECEIVER_SCOPE + TRAINING_OUTPUT_RECEIVER_OWNER_SCOPE
        + tuple("dev-tools/helpers/tests/" + name.split(".")[0] + ".py" for name in TRAINING_OUTPUT_RECEIVER_CONTROLLER_FILTERS)
        + tuple(name for identity in ("headless-training-runtime-unit", "headless-training-output-channel-unit")
            for name in PUBLISHED_FORM_CHECKS[identity]["automatic_required_files"]))
    if (set(TRAINING_OUTPUT_RECEIVER_SCOPE) <= set(paths) <= set(TRAINING_OUTPUT_RECEIVER_SCOPE + TRAINING_OUTPUT_RECEIVER_OWNER_SCOPE)
            and "focused-tests" not in explicit_required and
            all(_automatic_files_available(root, {"automatic_required_files": receiver_support[index:index+16]})
                for index in range(0, len(receiver_support), 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[item for name in TRAINING_OUTPUT_RECEIVER_CONTROLLER_FILTERS for item in ("-k", name)]]
    exit_support = (TRAINING_EXIT_BARRIER_SCOPE + TRAINING_EXIT_BARRIER_OWNER_SCOPE
        + tuple("dev-tools/helpers/tests/" + name.split(".")[0] + ".py" for name in TRAINING_EXIT_BARRIER_CONTROLLER_FILTERS)
        + tuple(name for identity in ("headless-training-exit-barrier-unit", "headless-original-training-files-unit",
            "headless-training-output-channel-unit") for name in PUBLISHED_FORM_CHECKS[identity]["automatic_required_files"]))
    if (set(TRAINING_EXIT_BARRIER_SCOPE) <= set(paths) <= set(TRAINING_EXIT_BARRIER_SCOPE + TRAINING_EXIT_BARRIER_OWNER_SCOPE)
            and "focused-tests" not in explicit_required and
            all(_automatic_files_available(root, {"automatic_required_files": exit_support[index:index+16]})
                for index in range(0, len(exit_support), 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[item for name in TRAINING_EXIT_BARRIER_CONTROLLER_FILTERS for item in ("-k", name)]]
    io_support = (TRAINING_IO_RETIREMENT_SCOPE + TRAINING_IO_RETIREMENT_OWNER_SCOPE
        + tuple("dev-tools/helpers/tests/" + name.split(".")[0] + ".py" for name in TRAINING_IO_RETIREMENT_CONTROLLER_FILTERS)
        + tuple(name for identity in ("headless-training-io-retirement-unit", "headless-training-runtime-unit")
            for name in PUBLISHED_FORM_CHECKS[identity]["automatic_required_files"]))
    if (set(TRAINING_IO_RETIREMENT_SCOPE) <= set(paths) <= set(TRAINING_IO_RETIREMENT_SCOPE + TRAINING_IO_RETIREMENT_OWNER_SCOPE)
            and "focused-tests" not in explicit_required and
            all(_automatic_files_available(root, {"automatic_required_files": io_support[index:index+16]})
                for index in range(0, len(io_support), 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[item for name in TRAINING_IO_RETIREMENT_CONTROLLER_FILTERS for item in ("-k", name)]]
    if local_copy_routing and "focused-tests" not in explicit_required:
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[part for name in BOUNDED_LOCAL_COPY_CONTROLLER_FILTERS for part in ("-k", name)]]
    if ({"dev-tools/helpers/control_plane/catalog.py", TRAINING_SAVE_OWNER_REQUIRED[0], "dev-tools/helpers/tests/test_control_plane_headless_training_save.py"} <= set(paths)
            <= set(TRAINING_SAVE_OWNER_SCOPE) and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": TRAINING_SAVE_OWNER_REQUIRED + ("dev-tools/helpers/tests/test_control_plane_headless_training_save.py",)})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[part for name in ("test_control_plane_headless_training_save.", "test_control_plane_headless_training_owner.",
                    "test_control_plane_headless_training_tasks.", "test_control_plane_headless_training_execution.",
                    "test_control_plane_focused.") for part in ("-k", name)]]
    if ({"dev-tools/helpers/control_plane/catalog.py", TRAINING_START_OWNER, TRAINING_START_CONTROLLER_TEST} <= set(paths)
            <= set(TRAINING_START_SCOPE) and "focused-tests" not in explicit_required
            and all(_automatic_files_available(root, {"automatic_required_files": (training_review_support + (TRAINING_START_CONTROLLER_TEST,))[index:index+16]})
                for index in range(0, len(training_review_support) + 1, 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[part for name in ("test_control_plane_headless_training_host_approval.", "test_control_plane_headless_training_execution.",
                    "test_control_plane_headless_training_owner.", "test_control_plane_focused.") for part in ("-k", name)]]
    if (any(set(scope) == set(paths) for scope in (TRAINING_READERS_SCOPE, TRAINING_READER_SCOPE_BINDING))
            and "focused-tests" not in explicit_required
            and all(_automatic_files_available(root, {"automatic_required_files": (training_review_support + (TRAINING_START_CONTROLLER_TEST,))[index:index+16]})
                for index in range(0, len(training_review_support) + 1, 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[part for name in ("test_control_plane_headless_training_host_approval.", "test_control_plane_headless_training_execution.",
                    "test_control_plane_headless_training_owner.", "test_control_plane_headless_training_trial.",
                    "test_control_plane_focused.") for part in ("-k", name)]]
    if ({"dev-tools/helpers/control_plane/catalog.py", TRAINING_SHARED_FIXTURE, TRAINING_START_CONTROLLER_TEST} <= set(paths)
            <= set(TRAINING_BOUNDED_SCOPE) and "focused-tests" not in explicit_required
            and _automatic_files_available(root, PUBLISHED_FORM_CHECKS["headless-training-execution-unit"])
            and _automatic_files_available(root, {"automatic_required_files": (TRAINING_SHARED_FIXTURE, TRAINING_BOUNDED_FEATURE, TRAINING_START_CONTROLLER_TEST) + TRAINING_BOUNDED_SOURCE_REPAIR})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[part for name in ("test_control_plane_headless_training_host_approval.", "test_control_plane_headless_training_execution.",
                    "test_control_plane_headless_training_owner.", "test_control_plane_headless_training_runtime.",
                    "test_control_plane_headless_native_model_graph.", "test_control_plane_focused.") for part in ("-k", name)]]
    if ({"dev-tools/helpers/control_plane/catalog.py", TRAINING_EVALUATION_TEST, TRAINING_START_CONTROLLER_TEST} <= set(paths)
            <= set(TRAINING_EVALUATION_SCOPE) and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": TRAINING_EVALUATION_REQUIRED + (TRAINING_START_CONTROLLER_TEST,)})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[part for name in ("test_control_plane_headless_training_host_approval.", "test_control_plane_headless_training_execution.",
                    "test_control_plane_headless_training_owner.", "test_control_plane_focused.") for part in ("-k", name)]]
    if ({"dev-tools/helpers/control_plane/catalog.py", IMAGE_GENERATION_OWNER_CONTROLLER} <= set(paths)
            and (set(IMAGE_GENERATION_OWNER_REQUIRED[:2]) <= set(paths) or set(IMAGE_GENERATION_OWNER_REQUIRED[-2:]) <= set(paths)
                or set(IMAGE_CHECKPOINT_REQUIRED[:2]) <= set(paths) or set(IMAGE_CHECKPOINT_REQUIRED[-2:]) <= set(paths))
            and set(paths) <= set(IMAGE_GENERATION_OWNER_SCOPE) and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": IMAGE_GENERATION_OWNER_SUPPORT + (IMAGE_GENERATION_OWNER_CONTROLLER,)})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[part for name in ("test_control_plane_headless_image_generation.", "test_control_plane_focused.") for part in ("-k", name)]]
    if ({TRAINING_FRESH_GUARD, TRAINING_FRESH_GUARD_TEST} <= set(paths) <= set(TRAINING_FAILURE_SOURCE_SCOPE)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": (
                TRAINING_FRESH_GUARD, TRAINING_FRESH_GUARD_TEST, TRAINING_BOUNDED_FEATURE, TRAINING_START_CONTROLLER_TEST,
                TRAINING_FRESH_REVIEW_PRODUCER) + TRAINING_FRESH_DIAGNOSTIC_PRODUCERS + (
                    TRAINING_FAILURE_SOURCE_SCOPE[-3:-1] if TRAINING_FAILURE_SOURCE_SCOPE[-3] in paths else ())})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            filters = ("test_control_plane_headless_training_trial.", "test_control_plane_focused.") + (
                ("test_control_plane_headless_training_owner.",) if "modules/application/use-cases/model/train-model.use-case.ts" in paths else ()) + (
                ("test_control_plane_headless_training_host_approval.",) if TRAINING_START_CONTROLLER_TEST in paths else ())
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[part for name in filters for part in ("-k", name)]]
    session_exit_support = (TRAINING_SESSION_EXIT_SCOPE + TRAINING_SESSION_EXIT_OWNER_SCOPE
        + tuple("dev-tools/helpers/tests/" + name.split(".")[0] + ".py" for name in TRAINING_SESSION_EXIT_CONTROLLER_FILTERS)
        + tuple(name for identity in ("headless-training-session-exit-ready-unit", "headless-training-runtime-unit",
            "headless-training-runtime-worker-unit", "headless-training-exit-barrier-unit")
            for name in PUBLISHED_FORM_CHECKS[identity]["automatic_required_files"]))
    if (set(TRAINING_SESSION_EXIT_SCOPE) <= set(paths) <= set(TRAINING_SESSION_EXIT_SCOPE + TRAINING_SESSION_EXIT_OWNER_SCOPE)
            and "focused-tests" not in explicit_required and
            all(_automatic_files_available(root, {"automatic_required_files": session_exit_support[index:index+16]})
                for index in range(0, len(session_exit_support), 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[item for name in TRAINING_SESSION_EXIT_CONTROLLER_FILTERS for item in ("-k", name)]]
    if ("focused-tests" not in explicit_required and any(
            set(paths) == set(scope) and all(
                _automatic_files_available(root, {"automatic_required_files": support[index:index+16]})
                for index in range(0, len(support), 16))
            for scope, support in ((TOKEN_USAGE_SCOPE, TOKEN_USAGE_REQUIRED), (TOKEN_DASHBOARD_SCOPE, TOKEN_DASHBOARD_REQUIRED),
                                   (TOKEN_CAPTURE_SCOPE, TOKEN_CAPTURE_REQUIRED), (TOKEN_LOCAL_SCOPE, TOKEN_LOCAL_REQUIRED),
                                   (TOKEN_PHASE_SCOPE, TOKEN_PHASE_REQUIRED)))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        browser = next((check for check in selected if check["id"] == "review-site"), None)
        if controller is not None and browser is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests",
                                  "-p", "test_control_plane*.py", *[item for name in TOKEN_USAGE_TEST_MODULES +
                                  (("capture",) if set(paths) in (set(TOKEN_CAPTURE_SCOPE), set(TOKEN_LOCAL_SCOPE), set(TOKEN_PHASE_SCOPE)) else ()) +
                                  (("local_usage",) if set(paths) in (set(TOKEN_LOCAL_SCOPE), set(TOKEN_PHASE_SCOPE)) else ()) +
                                  (("phases",) if set(paths) == set(TOKEN_PHASE_SCOPE) else ())
                                  for item in ("-k", "test_control_plane_" + name + ".")]]
            # All DOM/controller cases still run. Its wrapper that launches the
            # complete Python controller is covered by the exact suites above.
            browser["argv"] = ["node", "--test", "--test-skip-pattern=^contributor control plane passes focused behavioral qualification$",
                               "--", "dev-tools/scripts/testing/control-plane-guard.unit.test.mjs"]
            selected = [check for check in selected if check["id"] != "focused-tests"]
            if set(paths) == set(TOKEN_PHASE_SCOPE):
                roadmap = next((check for check in selected if check["id"] == "roadmap"), None)
                if roadmap is not None:
                    roadmap["argv"] = [sys.executable, "-B", "skills/manage-implementation-roadmaps/tests/test_roadmap.py", "-k", "usage_phase"]
    budget_check = PUBLISHED_FORM_CHECKS["headless-training-storage-budget-types"]
    if (paths and set(paths) <= set(TRAINING_STORAGE_BUDGET_SCOPE)
            and set(paths).intersection(TRAINING_STORAGE_BUDGET_CORE)
            and _automatic_files_available(root, budget_check)):
        # This complete fixed feature and its actual transaction neighbors are
        # the focused suite, including when acceptance requests focused-tests.
        # Unknown/mixed/incomplete roots retain generic owner discovery.
        focused_check = next((check for check in selected if check["id"] == "focused-tests"), None)
        if focused_check is not None:
            # The executor appends --affected metadata to this identity. A
            # fixed Node test program accepts that as program arguments; a
            # node --test command would mistake those paths for test files.
            # node:test still reports failures through its process exit code.
            focused_check["argv"] = ["node", "--import", "tsx", TRAINING_STORAGE_BUDGET_SCOPE[5]]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None and "control-plane" not in explicit_required:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_training_storage_budget.", "-k", "test_control_plane_focused."]
    native_store = PUBLISHED_FORM_CHECKS["native-training-result-store-abi"]
    native_feature = PUBLISHED_FORM_CHECKS["native-training-result-files-contract"]
    closed_native = (set(paths) <= set(NATIVE_TRAINING_RESULT_SCOPE)
        or set(paths) <= set(NATIVE_TRAINING_FILE_SCOPE) and _automatic_files_available(root, native_feature)
        or set(paths) <= set(NATIVE_TRAINING_FILE_SCOPE + NATIVE_TRAINING_CONTAINER_DOCUMENTS)
            and _automatic_files_available(root, native_feature)
            and _automatic_files_available(root, {"automatic_required_files": NATIVE_TRAINING_CONTAINER_DOCUMENTS}))
    if (paths and closed_native
            and set(paths).intersection(NATIVE_TRAINING_RESULT_CORE + NATIVE_TRAINING_FILE_FEATURE)
            and _automatic_files_available(root, native_store)):
        focused_check = next((check for check in selected if check["id"] == "focused-tests"), None)
        if focused_check is not None:
            # Real compiled ABI has its own selected check above. The program
            # accepts executor --affected metadata; no node --test CLI confusion.
            focused_check["argv"] = ["node", NATIVE_TRAINING_RESULT_SCOPE[2]]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None and "control-plane" not in explicit_required:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_windows_training_result_store.", "-k", "test_control_plane_focused."]
    native_docs = bool(paths) and set(paths) <= set(NATIVE_TRAINING_DOCUMENT_SCOPE)
    native_doc_routing = (set(NATIVE_TRAINING_DOCUMENT_ROUTING_CORE) <= set(paths)
        <= set(NATIVE_TRAINING_DOCUMENT_SCOPE + NATIVE_TRAINING_DOCUMENT_ROUTING_CORE))
    if (native_docs or native_doc_routing) and _automatic_files_available(root, native_store):
        focused_check = next((check for check in selected if check["id"] == "focused-tests"), None)
        if focused_check is not None:
            # The native README has no tests in its own adapter directory.
            # Its existing passive contracts live with the runtime. No native
            # module is loaded and no file-effect qualification is inferred.
            focused_check["argv"] = ["node", NATIVE_TRAINING_RESULT_SCOPE[2]]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None and (native_doc_routing or "control-plane" not in explicit_required):
            # Only this exact catalog/regression pair plus known documentation
            # receives the closed routing regression set. Other code/mixed or
            # unavailable-support changes retain their previous guards.
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_windows_training_result_store.", "-k", "test_control_plane_focused."]
    # Only this complete, fixed public-download change set receives its own
    # routing/focused-executor regression collection. Keep unknown mixed source,
    # incomplete support and explicit generic requests on conservative coverage.
    public_download = PUBLISHED_FORM_CHECKS["headless-model-download-public-unit"]
    public_download_controller = "dev-tools/helpers/tests/test_control_plane_model_download_public_roots.py"
    public_download_required = set(public_download["automatic_required_files"]) | {
        "dev-tools/helpers/control_plane/catalog.py", public_download_controller}
    archive_sources = {"dev-tools/helpers/control_plane/records.py",
                       "dev-tools/helpers/tests/test_control_plane_archives.py"}
    archive_checks_available = _automatic_files_available(root, {"automatic_required_files": (
        "dev-tools/helpers/tests/test_control_plane_archives.py",
        "dev-tools/helpers/tests/test_control_plane_journal_capacity.py")})
    if (public_download_required <= set(paths) <= set(public_download["sources"])
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, public_download)
            and (not archive_sources.intersection(paths) or
                 archive_sources <= set(paths) and archive_checks_available)
            and _automatic_files_available(root, {"automatic_required_files": (public_download_controller,
                "dev-tools/helpers/tests/test_control_plane_focused.py")})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_model_download_public_roots.", "-k", "test_control_plane_focused."]
            if archive_sources.intersection(paths):
                controller["argv"] += ["-k", "test_control_plane_archives.",
                                       "-k", "test_control_plane_journal_capacity."]
    public_journeys = PUBLISHED_FORM_CHECKS["headless-public-model-download-journeys"]
    public_journey_controller = "dev-tools/helpers/tests/test_control_plane_public_model_download_journeys.py"
    journey_core = set(public_journeys["automatic_sources"]) | {
        "modules/hosts/shared/composition/tests/headless-model-download-root-fixture.ts",
        "modules/adapters/runtime/python/worker/tests/model_source_identity_fixture.py",
        "modules/adapters/runtime/python/worker/tests/test_model_source_identity_fixture.py",
        "dev-tools/helpers/control_plane/catalog.py", public_journey_controller}
    if (journey_core <= set(paths) <= set(public_journeys["sources"])
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, public_journeys)
            and _automatic_files_available(root, {"automatic_required_files": (public_journey_controller,
                "dev-tools/helpers/tests/test_control_plane_model_download_public_roots.py",
                "dev-tools/helpers/tests/test_control_plane_focused.py")})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_public_model_download_journeys.",
                "-k", "test_control_plane_model_download_public_roots.", "-k", "test_control_plane_focused."]
    installed_startup = PUBLISHED_FORM_CHECKS["headless-installed-startup-admission-unit"]
    startup_core = set(installed_startup["automatic_sources"]) | {
        "modules/hosts/desktop/composition/composeDesktopRuntimeTaskFeature.ts",
        "modules/hosts/server/composition/composeServerHost.ts",
        "dev-tools/helpers/control_plane/catalog.py",
        "dev-tools/helpers/tests/test_control_plane_installed_startup_admission.py"}
    if (startup_core <= set(paths) <= set(installed_startup["sources"])
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, installed_startup)
            and _automatic_files_available(root, {"automatic_required_files": (
                "dev-tools/helpers/tests/test_control_plane_installed_startup_admission.py",
                "dev-tools/helpers/tests/test_control_plane_headless_model_source_application.py",
                "dev-tools/helpers/tests/test_control_plane_focused.py")})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_installed_startup_admission.",
                "-k", "test_control_plane_headless_model_source_application.", "-k", "test_control_plane_focused."]
    if selective_startup:
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[part for name in ("test_control_plane_training_selective_startup.", "test_control_plane_headless_training_runtime.",
                    "test_control_plane_support_registry.", "test_control_plane_supporting_work.",
                    "test_control_plane_focused.") for part in ("-k", name)]]
    if private_staging_routing:
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[part for name in ("test_control_plane_training_scoped_staging.", "test_control_plane_headless_training_host_approval.",
                    "test_control_plane_headless_training_execution.", "test_control_plane_headless_training_owner.",
                    "test_control_plane_headless_training_trial.", "test_control_plane_focused.") for part in ("-k", name)]]
    local_configuration_support = (LOCAL_TRAINING_CONFIGURATION_REQUIRED + LOCAL_TRAINING_CONFIGURATION_SCOPE
        + PUBLISHED_FORM_CHECKS["headless-training-runtime-unit"]["automatic_required_files"]
        + ("dev-tools/helpers/tests/test_control_plane_headless_training_runtime.py", "dev-tools/helpers/tests/test_control_plane_focused.py"))
    if (set(paths) == set(LOCAL_TRAINING_CONFIGURATION_SCOPE) and "focused-tests" not in explicit_required
            and all(_automatic_files_available(root, {"automatic_required_files": local_configuration_support[index:index+16]})
                for index in range(0, len(local_configuration_support), 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[part for name in ("test_control_plane_training_local_configuration.",
                    "test_control_plane_headless_training_runtime.", "test_control_plane_focused.") for part in ("-k", name)]]
    resource_settings_support = (TRAINING_RESOURCE_SETTINGS_REQUIRED + TRAINING_RESOURCE_SETTINGS_SCOPE
        + ("dev-tools/helpers/tests/test_control_plane_focused.py", "dev-tools/helpers/run_vitest_checks.mjs"))
    if (set(paths) == set(TRAINING_RESOURCE_SETTINGS_SCOPE) and "focused-tests" not in explicit_required
            and all(_automatic_files_available(root, {"automatic_required_files": resource_settings_support[index:index+16]})
                for index in range(0, len(resource_settings_support), 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_training_resource_settings.", "-k", "test_control_plane_focused."]
    resource_approval_support = TRAINING_RESOURCE_APPROVAL_REQUIRED + TRAINING_RESOURCE_APPROVAL_SCOPE + (
        "dev-tools/helpers/tests/test_control_plane_focused.py",)
    if (set(paths) == set(TRAINING_RESOURCE_APPROVAL_SCOPE) and "focused-tests" not in explicit_required
            and all(_automatic_files_available(root, {"automatic_required_files": resource_approval_support[index:index+16]})
                for index in range(0, len(resource_approval_support), 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_training_resource_approval.", "-k", "test_control_plane_training_resource_settings.",
                "-k", "test_control_plane_focused."]
    public_training_support = TRAINING_PUBLIC_DESKTOP_REQUIRED + TRAINING_PUBLIC_DESKTOP_SCOPE
    if (paths and set(paths) <= set(TRAINING_PUBLIC_DESKTOP_SCOPE)
            and "modules/hosts/desktop/composition/composeDesktopHeadlessTraining.ts" in paths
            and "focused-tests" not in explicit_required
            and all(_automatic_files_available(root, {"automatic_required_files": public_training_support[index:index+16]})
                for index in range(0, len(public_training_support), 16))):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_training_public_desktop.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(TRAINING_PUBLIC_MANAGED_SCOPE)
            and "modules/hosts/shared/composition/composeHeadlessTrainingResources.ts" in paths
            and "modules/hosts/server/composition/composeServerHost.ts" in paths
            and "focused-tests" not in explicit_required and managed_training_available):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_training_public_managed.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(MESSAGE_KEY_SCOPE)
            and {"modules/adapters/security/credentials/createFilesystemHeadlessMessageKeyStore.ts",
                 "modules/hosts/server/composition/composeManagedMessageKeySettings.ts",
                 "dev-tools/helpers/tests/test_control_plane_message_keys.py"} <= set(paths)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": MESSAGE_KEY_REQUIRED})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_message_keys.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(MANAGED_CONVERSATION_SCOPE)
            and {"modules/hosts/server/composition/composeManagedHeadlessConversation.ts",
                 "modules/hosts/server/composition/composeServerHost.ts",
                 "dev-tools/helpers/tests/test_control_plane_conversations_managed.py"} <= set(paths)
            and "focused-tests" not in explicit_required and managed_conversation_available):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_conversations_managed.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(PUBLIC_MODEL_HOST_PROFILE_SCOPE)
            and ({"dev-tools/helpers/control_plane/catalog.py", "dev-tools/helpers/tests/test_control_plane_public_model_host_profile.py"} <= set(paths)
                 or {PUBLIC_MODEL_VERIFICATION_GUARD, PUBLIC_MODEL_VERIFICATION_TEST} <= set(paths))
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": PUBLIC_MODEL_HOST_PROFILE_REQUIRED})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_public_model_host_profile.", "-k", "test_control_plane_headless_training_trial.",
                "-k", "test_control_plane_public_model_verification.",
                "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(PUBLIC_MODEL_CONTINUATION_SCOPE)
            and {PUBLIC_MODEL_CONTINUATION_GUARD, PUBLIC_MODEL_CONTINUATION_TEST} <= set(paths)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": PUBLIC_MODEL_CONTINUATION_REQUIRED})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_public_model_continuation.",
                "-k", "test_control_plane_public_model_verification.",
                "-k", "test_control_plane_public_model_host_profile.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(PUBLIC_MODEL_RECHECK_SCOPE)
            and {PUBLIC_MODEL_RECHECK_GUARD, PUBLIC_MODEL_RECHECK_TEST} <= set(paths)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": PUBLIC_MODEL_RECHECK_REQUIRED})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_public_model_recheck.", "-k", "test_control_plane_public_model_continuation.",
                "-k", "test_control_plane_public_model_verification.",
                "-k", "test_control_plane_public_model_host_profile.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(MANAGED_MODEL_PERSISTENCE_SCOPE)
            and {MANAGED_MODEL_PERSISTENCE_CODE[0], MANAGED_MODEL_PERSISTENCE_TEST, MANAGED_MODEL_PERSISTENCE_ROUTING,
                "dev-tools/helpers/control_plane/catalog.py"} <= set(paths)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": MANAGED_MODEL_PERSISTENCE_REQUIRED})):
        # Every path has a registered code/type, documentation, architecture or
        # controller owner. The generic directory owner expands to >300 tests;
        # keep its fixed cap and fallback for unknown or explicitly broad input.
        if {"headless-managed-model-persistence-unit", "headless-managed-model-persistence-types"} <= {check["id"] for check in selected}:
            selected = [check for check in selected if check["id"] != "focused-tests"]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_managed_model_persistence.",
                "-k", "test_control_plane_public_model_host_profile.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(MANAGED_POSTGRES_FEATURE_SCOPE)
            and {MANAGED_POSTGRES_FEATURE, MANAGED_POSTGRES_FEATURE_TEST, MANAGED_MODEL_PERSISTENCE_ROUTING,
                "dev-tools/helpers/control_plane/catalog.py"} <= set(paths)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": MANAGED_POSTGRES_FEATURE_REQUIRED})):
        if {"headless-managed-postgres-feature-unit", "headless-managed-postgres-feature-types"} <= {check["id"] for check in selected}:
            selected = [check for check in selected if check["id"] != "focused-tests"]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_managed_model_persistence.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(MODEL_FIXTURE_EARLY_CLOSE_SCOPE)
            and {MANAGED_MODEL_PERSISTENCE_CODE[3], MANAGED_POSTGRES_FEATURE_TEST, MANAGED_MODEL_PERSISTENCE_ROUTING,
                "dev-tools/helpers/control_plane/catalog.py"} <= set(paths)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": MANAGED_POSTGRES_FEATURE_REQUIRED})):
        if {"headless-managed-postgres-feature-unit", "headless-managed-postgres-feature-types",
                "headless-managed-model-persistence-unit", "headless-managed-model-persistence-types"} <= {check["id"] for check in selected}:
            selected = [check for check in selected if check["id"] != "focused-tests"]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_managed_model_persistence.",
                "-k", "test_control_plane_public_model_host_profile.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(PUBLIC_MODEL_MANAGED_SCOPE)
            and {PUBLIC_MODEL_MANAGED_GUARD, PUBLIC_MODEL_MANAGED_TEST, MANAGED_OWNED_TRAINING_CODE,
                MANAGED_OWNED_TRAINING_TEST, MANAGED_MODEL_PERSISTENCE_CODE[1], "dev-tools/helpers/control_plane/catalog.py"} <= set(paths)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": PUBLIC_MODEL_MANAGED_REQUIRED})):
        if {"headless-public-model-managed-unit", "headless-managed-owned-training-unit",
                "headless-managed-owned-training-types"} <= {check["id"] for check in selected}:
            selected = [check for check in selected if check["id"] != "focused-tests"]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_public_model_managed.", "-k", "test_control_plane_public_model_recheck.",
                "-k", "test_control_plane_public_model_verification.",
                "-k", "test_control_plane_public_model_host_profile.", "-k", "test_control_plane_focused."]
    if (set(paths) in (set(PUBLIC_TEXT_HOST_SCOPE), set(PUBLIC_TEXT_HOST_STARTUP_SCOPE),
            set(PUBLIC_TEXT_CORRECTION_SCOPE), set(PUBLIC_TEXT_SAVED_LINEAGE_SCOPE), set(PUBLIC_TEXT_LINEAGE_CORRECTION_SCOPE))
            and "focused-tests" not in explicit_required
            and public_text_available):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_public_text_hosts.", "-k", "test_control_plane_public_text_bridge.",
                "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(PUBLIC_TEXT_BRIDGE_SCOPE)
            and {PUBLIC_TEXT_BRIDGE_CODE, PUBLIC_TEXT_BRIDGE_TEST, PUBLIC_TEXT_BRIDGE_CONTROLLER,
                "dev-tools/helpers/control_plane/catalog.py"} <= set(paths)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": PUBLIC_TEXT_BRIDGE_REQUIRED})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_public_text_bridge.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(VALID_PUBLIC_DOWNLOAD_SCOPE)
            and {VALID_PUBLIC_DOWNLOAD_DRIVER, VALID_PUBLIC_DOWNLOAD_HELPER, VALID_PUBLIC_DOWNLOAD_ENTRY,
                *VALID_PUBLIC_DOWNLOAD_NODE_TESTS, "dev-tools/helpers/control_plane/catalog.py",
                VALID_MODEL_TRANSFER_ROUTING_TEST} <= set(paths)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": VALID_PUBLIC_DOWNLOAD_REQUIRED})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_valid_model_transfer.", "-k", "test_control_plane_public_model_download_journeys.",
                "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(VALID_MODEL_TRANSFER_INPUT_SCOPE)
            and {VALID_MODEL_TRANSFER_INPUT_CODE, VALID_MODEL_TRANSFER_INPUT_TEST, VALID_MODEL_TRANSFER_FIXTURE,
                VALID_MODEL_TRANSFER_FIXTURE_TEST, VALID_MODEL_TRANSFER_ROUTING_TEST,
                "dev-tools/helpers/control_plane/catalog.py"} <= set(paths)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": VALID_MODEL_TRANSFER_INPUT_REQUIRED})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_valid_model_transfer.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(MANAGED_PUBLIC_APPROVAL_SCOPE)
            and {MANAGED_PUBLIC_APPROVAL_CODE, MANAGED_PUBLIC_APPROVAL_TEST, MANAGED_MODEL_PERSISTENCE_CODE[1],
                PUBLIC_MODEL_MANAGED_TEST, "dev-tools/helpers/control_plane/catalog.py"} <= set(paths)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": MANAGED_PUBLIC_APPROVAL_REQUIRED})):
        if {"headless-managed-public-approval-unit", "headless-managed-public-approval-types"} <= {check["id"] for check in selected}:
            selected = [check for check in selected if check["id"] != "focused-tests"]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_public_model_managed.",
                "-k", "test_control_plane_public_model_host_profile.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(TRAINING_STORAGE_BOUNDARY_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", "dev-tools/helpers/tests/test_control_plane_training_storage_boundary.py"} <= set(paths)
            and "focused-tests" not in explicit_required and "headless-training-public-desktop-unit" not in explicit_required
            and "headless-training-public-managed-unit" not in explicit_required
            and any(check["id"] == "headless-training-storage-boundary-unit" for check in selected)
            and _automatic_files_available(root, {"automatic_required_files": TRAINING_STORAGE_BOUNDARY_REQUIRED})):
        redundant = {"focused-tests", "headless-training-public-desktop-unit", "headless-training-public-desktop-ui",
            "headless-training-public-desktop-types", "headless-training-public-desktop-mcp-types",
            "headless-training-public-managed-unit", "headless-training-public-managed-ui",
            "headless-training-public-managed-types", "headless-training-public-managed-mcp-types", "headless-training-public-managed-server-build"}
        selected = [check for check in selected if check["id"] not in redundant or check["id"] in explicit_required]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_training_storage_boundary.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(PLAN_STEP_STARTUP_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", "dev-tools/helpers/tests/test_control_plane_plan_step_startup.py"} <= set(paths)
            and "focused-tests" not in explicit_required
            and any(check["id"] == "headless-plan-step-startup-unit" for check in selected)
            and _automatic_files_available(root, {"automatic_required_files": PLAN_STEP_STARTUP_REQUIRED})):
        # These older broad bundles select the same changed transport tests and
        # compilers repeatedly. The closed startup profile owns all affected
        # files and runs each real transport/security suite once. Unknown scope,
        # unavailable files and any explicit old-bundle request keep fallback.
        redundant = {"headless-managed-conversation-unit", "headless-managed-conversation-root-runtime",
            "headless-managed-conversation-types", "headless-managed-conversation-mcp-types", "headless-managed-conversation-server-build",
            "headless-training-public-managed-unit", "headless-training-public-managed-ui", "headless-training-public-managed-types",
            "headless-training-public-desktop-unit", "headless-training-public-desktop-ui", "headless-training-public-desktop-types",
            "headless-training-public-desktop-mcp-types", "headless-model-download-public-server-build", "headless-model-download-public-unit",
            "headless-model-download-public-types", "headless-model-download-public-mcp-types", "managed-workflow-transport-unit",
            "managed-workflow-transport-types", "managed-workflow-mcp-types", "managed-headless-agent-routes", HEADLESS_MCP_CHECK}
        if not explicit_required.intersection(redundant):
            selected = [check for check in selected if check["id"] not in redundant]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_plan_step_startup.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(NATIVE_CONTROLLER_ACK_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", NATIVE_CONTROLLER_ACK_ROUTING_TEST} <= set(paths)
            and "focused-tests" not in explicit_required
            and any(check["id"] == "headless-native-controller-ack-unit" for check in selected)
            and _automatic_files_available(root, {"automatic_required_files": NATIVE_CONTROLLER_ACK_REQUIRED})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_native_controller_diagnostic.", "-k", "test_control_plane_focused."]
    diagnostic_runtime = PUBLISHED_FORM_CHECKS["headless-context-existing-runtime"]
    if (set(STARTUP_DIAGNOSTIC_CODE + STARTUP_DIAGNOSTIC_ROUTING) <= set(paths) <= set(STARTUP_DIAGNOSTIC_SCOPE)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": diagnostic_runtime["automatic_required_files"] + (
                "dev-tools/helpers/tests/test_control_plane_headless_training_runtime.py",
                "dev-tools/helpers/tests/test_control_plane_focused.py")})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_headless_training_runtime.", "-k", "test_control_plane_focused."]
    if (set(FOCUSED_PACKAGE_CONTEXT_CORE) <= set(paths) <= set(FOCUSED_PACKAGE_CONTEXT_SCOPE)
            and "focused-tests" not in explicit_required
            and _automatic_files_available(root, {"automatic_required_files": FOCUSED_PACKAGE_CONTEXT_REQUIRED})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                *[part for name in FOCUSED_PACKAGE_CONTEXT_TESTS for part in ("-k", name)]]
    if (paths and set(paths) <= set(ASSET_METADATA_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", ASSET_METADATA_ROUTING} <= set(paths)
            and "focused-tests" not in explicit_required
            and any(check["id"] == "headless-asset-metadata-unit" for check in selected)
            and _automatic_files_available(root, {"automatic_required_files": ASSET_METADATA_REQUIRED})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_headless_asset_metadata.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(ASSET_PUBLIC_READS_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", ASSET_PUBLIC_READS_ROUTING} <= set(paths)
            and "focused-tests" not in explicit_required and asset_public_available
            and any(check["id"] == "headless-asset-public-reads-unit" for check in selected)):
        selected = [check for check in selected if check["id"] not in ASSET_PUBLIC_READS_REDUNDANT or check["id"] in explicit_required]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover",
                "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_headless_asset_public_reads.", "-k", "test_control_plane_headless_asset_metadata.",
                "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(ASSET_COMPOSITION_PREVIEW_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", ASSET_COMPOSITION_PREVIEW_ROUTING} <= set(paths)
            and "focused-tests" not in explicit_required
            and any(check["id"] == "headless-asset-composition-preview-unit" for check in selected)
            and _automatic_files_available(root, {"automatic_required_files": ASSET_COMPOSITION_PREVIEW_REQUIRED})):
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_headless_asset_composition_preview.", "-k", "test_control_plane_headless_asset_metadata.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(ASSET_PREVIEW_PUBLIC_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", ASSET_PREVIEW_PUBLIC_ROUTING} <= set(paths)
            and "focused-tests" not in explicit_required and asset_preview_public_available
            and any(check["id"] == "headless-asset-composition-public-unit" for check in selected)):
        selected = [check for check in selected if check["id"] not in ASSET_PUBLIC_READS_REDUNDANT or check["id"] in explicit_required]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_headless_asset_composition_public.", "-k", "test_control_plane_headless_asset_composition_preview.",
                "-k", "test_control_plane_headless_asset_public_reads.", "-k", "test_control_plane_headless_asset_metadata.",
                "-k", "test_control_plane_supporting_work.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(ASSET_PLAN_CHANGE_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", ASSET_PLAN_CHANGE_ROUTING} <= set(paths)
            and "focused-tests" not in explicit_required and asset_plan_change_available
            and any(check["id"] == "headless-asset-plan-change-unit" for check in selected)):
        selected = [check for check in selected if check["id"] not in ASSET_PUBLIC_READS_REDUNDANT or check["id"] in explicit_required]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_headless_asset_plan_change.", "-k", "test_control_plane_headless_asset_composition_preview.",
                "-k", "test_control_plane_headless_asset_composition_public.", "-k", "test_control_plane_headless_asset_public_reads.",
                "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(ASSET_PLAN_EXECUTION_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", ASSET_PLAN_EXECUTION_ROUTING} <= set(paths)
            and "focused-tests" not in explicit_required and asset_plan_execution_available
            and any(check["id"] == "headless-asset-plan-execution-unit" for check in selected)):
        selected = [check for check in selected if check["id"] not in ASSET_PUBLIC_READS_REDUNDANT or check["id"] in explicit_required]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_headless_asset_plan_execution.", "-k", "test_control_plane_headless_asset_plan_change.",
                "-k", "test_control_plane_headless_asset_composition_preview.", "-k", "test_control_plane_headless_asset_composition_public.",
                "-k", "test_control_plane_headless_asset_public_reads.", "-k", "test_control_plane_supporting_work.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(ASSET_PLAN_INPUTS_PUBLIC_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", ASSET_PLAN_INPUTS_PUBLIC_ROUTING} <= set(paths)
            and "focused-tests" not in explicit_required and asset_plan_inputs_public_available
            and any(check["id"] == "headless-asset-plan-inputs-public-unit" for check in selected)):
        selected = [check for check in selected if check["id"] not in ASSET_PUBLIC_READS_REDUNDANT or check["id"] in explicit_required]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_headless_asset_plan_inputs.", "-k", "test_control_plane_headless_asset_plan_execution.",
                "-k", "test_control_plane_headless_asset_plan_change.", "-k", "test_control_plane_headless_asset_composition_preview.",
                "-k", "test_control_plane_headless_asset_composition_public.", "-k", "test_control_plane_headless_asset_public_reads.",
                "-k", "test_control_plane_contract_family_compatibility.", "-k", "test_control_plane_supporting_work.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(ASSET_PLAN_PUBLIC_SCOPE)
            and {"dev-tools/helpers/control_plane/catalog.py", ASSET_PLAN_PUBLIC_ROUTING} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required) and asset_plan_public_available
            and any(check["id"] == "headless-asset-plan-public-unit" for check in selected)):
        # Original whole consent/IPC/client/Root/route consumers run above.
        # No Model worker, runtime attempt or parent qualification is selected.
        selected = [check for check in selected if check["id"] not in ("focused-tests", *ASSET_PUBLIC_READS_REDUNDANT) or check["id"] in explicit_required]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_headless_asset_plan_public.", "-k", "test_control_plane_headless_asset_plan_inputs.",
                "-k", "test_control_plane_headless_asset_plan_execution.", "-k", "test_control_plane_contract_family_compatibility.",
                "-k", "test_control_plane_supporting_work.", "-k", "test_control_plane_focused."]
    if (set(paths) == set(STUDIO_AUTHORSHIP_SCOPE) and studio_authorship_available
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and {"asset-studio-authorship-unit", "asset-studio-authorship-types"} <= {check["id"] for check in selected}):
        selected = [check for check in selected if check["id"] != "focused-tests"]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_asset_studio_authorship.", "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(DERIVED_AUTHORSHIP_SCOPE) and derived_authorship_available
            and {"dev-tools/helpers/control_plane/catalog.py", DERIVED_AUTHORSHIP_ROUTING} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and {"derived-asset-authorship-unit", "derived-asset-authorship-types"} <= {check["id"] for check in selected}):
        selected = [check for check in selected if check["id"] != "focused-tests"]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_derived_asset_authorship.", "-k", "test_control_plane_asset_studio_authorship.", "-k", "test_control_plane_focused."]
    if ((set(paths) == set(ASSET_DRAFT_CHANGE_SCOPE) or set(paths) == set(ASSET_DRAFT_SAVE_SCOPE)) and asset_draft_change_available
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and {"headless-asset-draft-change-unit", "headless-asset-draft-change-types"} <= {check["id"] for check in selected}):
        # Whole original lifecycle/access/publication and public-barrel tests run
        # above. Only the exact preparation/save closure replaces generic expansion.
        selected = [check for check in selected if check["id"] not in ("focused-tests", *ASSET_PUBLIC_READS_REDUNDANT) or check["id"] in explicit_required]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_headless_asset_draft_change.", "-k", "test_control_plane_derived_asset_authorship.",
                "-k", "test_control_plane_focused."]
    if (paths and set(paths) <= set(ASSET_DRAFT_PUBLIC_SCOPE) and asset_draft_public_available
            and {"dev-tools/helpers/control_plane/catalog.py", ASSET_DRAFT_PUBLIC_ROUTING} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and any(check["id"] == "headless-asset-draft-public-unit" for check in selected)):
        # Retain whole public/legacy consent, metadata, save, client and Root files.
        # Shared owners are exercised, never claimed as automatic exclusive coverage.
        selected = [check for check in selected if check["id"] not in ("focused-tests", *ASSET_PUBLIC_READS_REDUNDANT) or check["id"] in explicit_required]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_headless_asset_draft_public.", "-k", "test_control_plane_headless_asset_draft_transition.", "-k", "test_control_plane_headless_asset_draft_change.",
                "-k", "test_control_plane_headless_asset_plan_public.", "-k", "test_control_plane_headless_asset_plan_inputs.",
                "-k", "test_control_plane_headless_asset_plan_execution.", "-k", "test_control_plane_contract_family_compatibility.",
                "-k", "test_control_plane_supporting_work.", "-k", "test_control_plane_focused."]
    if (paths and (set(paths) <= set(ASSET_DRAFT_TRANSITION_SCOPE) or set(paths) <= set(ASSET_DRAFT_TRANSITION_EXECUTION_SCOPE)) and asset_draft_transition_available
            and {"dev-tools/helpers/control_plane/catalog.py", ASSET_DRAFT_TRANSITION_ROUTING} <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and any(check["id"] == "headless-asset-draft-transition-unit" for check in selected)):
        # This private preparation/effect boundary retains whole original
        # lifecycle/save files and contract discipline; no public route or trial.
        selected = [check for check in selected if check["id"] not in ("focused-tests", *ASSET_PUBLIC_READS_REDUNDANT) or check["id"] in explicit_required]
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is not None:
            controller["argv"] = [sys.executable, "-B", "-m", "unittest", "discover", "-s", "dev-tools/helpers/tests", "-p", "test_control_plane*.py",
                "-k", "test_control_plane_headless_asset_draft_transition.", "-k", "test_control_plane_headless_asset_draft_change.",
                "-k", "test_control_plane_contract_family_compatibility.", "-k", "test_control_plane_supporting_work.", "-k", "test_control_plane_focused."]
    # This explicitly requested checkpoint proves only the finite repair cohort.
    # Generic/full final qualification and mixed or partial scopes stay whole.
    if ("controller-repair-unit" in explicit_required and paths
            and set(paths) <= set(CONTROLLER_REPAIR_SCOPE)
            and set(AUTOMATIC_COVERAGE_REPAIR_SCOPE) <= set(paths)
            and not {"control-plane", "focused-tests"}.intersection(explicit_required)
            and _DeferredSupport(root, CONTROLLER_REPAIR_REQUIRED)):
        selected = [check for check in selected if check["id"] not in {"control-plane", "focused-tests"}
            and not (check["id"] == "review-site" and "review-site" not in explicit_required)]
    # Explicit generic requests retain their whole command after every feature
    # routing branch. Feature Work should name its actual registered checks.
    shared_controller_sources = {
        "dev-tools/helpers/control_plane/catalog.py", "dev-tools/helpers/control_plane/work.py",
        "dev-tools/helpers/control_plane/candidate.py", "dev-tools/helpers/control_plane/records.py",
        "dev-tools/helpers/control_plane/storage.py", "dev-tools/helpers/control_plane/execution.py",
        "dev-tools/helpers/development_control_plane.py", "dev-tools/helpers/run_focused_checks.py",
        "dev-tools/helpers/tests/test_control_plane_focused.py", "dev-tools/README.md",
        "docs/diagnostics/ai-development-control-plane.md",
    }
    shared_controller_only = (paths and set(paths) <= shared_controller_sources
        and any(path.startswith("dev-tools/helpers/") for path in paths)
        and not set(FOCUSED_PACKAGE_CONTEXT_CORE) <= set(paths))
    if "control-plane" in explicit_required or shared_controller_only:
        controller = next((check for check in selected if check["id"] == "control-plane"), None)
        if controller is None:
            controller = next(check for check in checks if check["id"] == "control-plane")
            selected.append(controller)
        controller["argv"] = generic_argv
        controller["timeout"] = generic_timeout
    # Only the complete canonical command receives the full QA allowance.
    # Existing filtered programs cannot inherit it from their directory owner.
    for check in selected:
        if check["id"] == "control-plane" and check["argv"] != generic_argv:
            check["timeout"] = min(check["timeout"], 1200)
        if check["id"] == "review-site" and check["argv"] != generic_review_argv:
            check["timeout"] = min(check["timeout"], 1260)
    value = {"schema_version": "check-plan-v1", "candidate": candidate, "catalog_digest": policy_digest(root, checks), "changed_paths": paths, "coverage": covered, "selected": selected, "deferred": [c["id"] for c in checks if c not in selected]}
    value["plan_digest"] = digest(value)
    return value
