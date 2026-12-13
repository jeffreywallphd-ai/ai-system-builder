"""Closed I11 whole-file cohorts; registration never grants product readiness."""
from __future__ import annotations

import hashlib
import stat
import sys

from .contracts import ControlError
from .storage import confined_path

CATALOG = "dev-tools/helpers/control_plane/catalog.py"
SELF = "dev-tools/helpers/control_plane/user_input_checks.py"
CONTROLLER_TEST = "dev-tools/helpers/tests/test_control_plane_user_input_checks.py"
HELPER_README = "dev-tools/helpers/README.md"
CONTRACT = "modules/contracts/headless/headless-user-input.ts"
CONTRACT_TEST = "modules/contracts/headless/tests/headless-user-input.unit.test.ts"
CONTRACT_SCOPE = (CONTRACT, CONTRACT_TEST, "modules/contracts/headless/index.ts", "modules/contracts/README.md",
    "docs/adr/ADR-0047-headless-system-builder-delegation.md", "docs/security/headless-system-builder-threat-model.md")
SUPPORT_SCOPE = (CATALOG, SELF, CONTROLLER_TEST, HELPER_README)
QUESTION_AREA_READMES = (
    "modules/application/services/headless-user-input/README.md",
    "modules/application/ports/headless-user-input/README.md",
    "modules/hosts/shared/composition/README.md",
    "modules/ui/shared/assistant/README.md",
    "modules/ui/shared/assistant/a2ui/README.md")
OWNER_FILES = ("modules/application/ports/headless-user-input/headless-user-input.port.ts",
    "modules/application/ports/headless-user-input/index.ts", "modules/application/ports/headless-user-input/README.md",
    "modules/application/services/headless-user-input/headless-user-input.service.ts",
    "modules/application/services/headless-user-input/tests/headless-user-input.service.unit.test.ts",
    "modules/application/services/headless-user-input/README.md",
    "modules/application/services/headless-user-input/headless-user-input-data.ts")
OWNER_DOC_SECTIONS = {"docs/adr/ADR-0047-headless-system-builder-delegation.md": "## Original question owner\n",
    "docs/security/headless-system-builder-threat-model.md": "## Original question ownership\n"}
OWNER_SCOPE = (*OWNER_FILES, *OWNER_DOC_SECTIONS)
TRANSPORT_DOC_SECTIONS = {"docs/adr/ADR-0047-headless-system-builder-delegation.md": "## App question delivery\n",
    "docs/security/headless-system-builder-threat-model.md": "## App question transport boundary\n"}
TRANSPORT_FILES = ("modules/contracts/frontier-assistant/frontier-assistant.ts",
    "modules/contracts/frontier-assistant/tests/frontier-assistant.unit.test.ts", "modules/contracts/frontier-assistant/README.md",
    "modules/application/ports/frontier-assistant/in-app-assistant.port.ts", "modules/application/ports/frontier-assistant/README.md",
    "modules/application/services/frontier-assistant/in-app-assistant.service.ts",
    "modules/application/services/frontier-assistant/tests/in-app-assistant.service.unit.test.ts",
    "modules/application/services/frontier-assistant/tests/in-app-assistant-questions.unit.test.ts",
    "modules/application/services/frontier-assistant/README.md",
    "modules/adapters/transport/ipc-electron/frontier-assistant/registerFrontierAssistantIpc.ts",
    "modules/adapters/transport/ipc-electron/frontier-assistant/tests/frontier-assistant-ipc.unit.test.ts",
    "modules/adapters/transport/ipc-electron/frontier-assistant/README.md",
    "modules/adapters/transport/api-express/frontier-assistant/registerFrontierAssistantApiRoutes.ts",
    "modules/adapters/transport/api-express/frontier-assistant/tests/frontier-assistant-api.unit.test.ts",
    "modules/adapters/transport/api-express/frontier-assistant/README.md",
    "modules/adapters/transport/shared/headless-user-input-boundary.ts",
    "modules/adapters/transport/shared/tests/headless-user-input-boundary.unit.test.ts",
    "modules/adapters/transport/shared/README.md")
TRANSPORT_SCOPE = (*CONTRACT_SCOPE, *OWNER_SCOPE, *TRANSPORT_FILES, *SUPPORT_SCOPE)
TRANSPORT_BUILDS = {"assistant-managed-settings-server-build", "assistant-managed-settings-thin-types",
    "assistant-managed-settings-thin-build"}
RENDERER_DOC_SECTIONS = {"docs/adr/ADR-0047-headless-system-builder-delegation.md": "## Drawer question delivery\n",
    "docs/security/headless-system-builder-threat-model.md": "## Drawer question controls\n"}
A2UI_DOC_SECTIONS = {"docs/adr/ADR-0047-headless-system-builder-delegation.md": "## Pinned A2UI question adapter\n",
    "docs/security/headless-system-builder-threat-model.md": "## A2UI question adapter boundary\n"}
BROKER_DOC_SECTIONS = {"docs/adr/ADR-0047-headless-system-builder-delegation.md": "## Finite host question tools\n",
    "docs/security/headless-system-builder-threat-model.md": "## Host question template boundary\n"}
BROKER_FILES = ("modules/application/services/headless-user-input/headless-question-tool-broker.ts",
    "modules/application/services/headless-user-input/tests/headless-question-tool-broker.unit.test.ts",
    "modules/application/ports/headless-tools/headless-tool-broker.port.ts", "modules/application/ports/headless-tools/index.ts",
    "modules/application/ports/headless-tools/README.md",
    "modules/application/services/frontier-assistant/bounded-frontier-assistant.service.ts",
    "modules/application/services/frontier-assistant/tests/bounded-frontier-assistant.service.unit.test.ts",
    "modules/application/services/frontier-assistant/README.md", "skills/control-ai-system-builder/SKILL.md",
    "skills/control-ai-system-builder/references/user-input.md", "dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts")
BROKER_SCOPE = (*CONTRACT_SCOPE, *OWNER_SCOPE, *SUPPORT_SCOPE, *BROKER_FILES, *BROKER_DOC_SECTIONS)
WAIT_DOC_SECTIONS = {"docs/adr/ADR-0047-headless-system-builder-delegation.md": "## Original question wait\n",
    "docs/security/headless-system-builder-threat-model.md": "## Original question wait boundary\n"}
WAIT_FILES = ("modules/application/services/headless-user-input/headless-user-input-wait.ts",
    "modules/application/services/headless-user-input/tests/headless-user-input-wait.unit.test.ts",
    "modules/hosts/shared/composition/composeInAppQuestionTurn.ts",
    "modules/hosts/shared/composition/tests/in-app-original-question-wait.unit.test.ts",
    "modules/hosts/shared/composition/composeInAppFrontierAssistant.ts",
    "modules/hosts/shared/composition/tests/in-app-frontier-assistant.unit.test.ts",
    "modules/hosts/shared/composition/composeHeadlessHostAutomation.ts",
    "modules/hosts/shared/composition/tests/headless-host-automation.unit.test.ts",
    "modules/hosts/shared/composition/originalModelInvocationScope.ts",
    "modules/hosts/shared/composition/tests/original-model-invocation-scope.unit.test.ts",
    "modules/hosts/shared/composition/README.md", "modules/application/ports/frontier-assistant/README.md")
WAIT_SCOPE = (*BROKER_SCOPE, *WAIT_FILES, *WAIT_DOC_SECTIONS)
CODEX_DOC_SECTIONS = {"docs/adr/ADR-0047-headless-system-builder-delegation.md": "## Codex question form codec\n",
    "docs/security/headless-system-builder-threat-model.md": "## External question form codec boundary\n"}
CODEX_FILES = ("modules/adapters/transport/headless-mcp/codexQuestionForm.ts",
    "modules/adapters/transport/headless-mcp/tests/codex-question-form.unit.test.ts",
    "modules/adapters/transport/headless-mcp/README.md",
    "modules/adapters/transport/shared/headless-user-input-boundary.ts",
    "modules/adapters/transport/shared/tests/headless-user-input-boundary.unit.test.ts",
    "modules/adapters/transport/shared/README.md")
CODEX_SCOPE = (*CODEX_FILES, *CONTRACT_SCOPE, *SUPPORT_SCOPE, *CODEX_DOC_SECTIONS)
EXTERNAL_DOC_SECTIONS = {"docs/adr/ADR-0047-headless-system-builder-delegation.md": "## External original question channel\n",
    "docs/security/headless-system-builder-threat-model.md": "## External original question boundary\n",
    "modules/contracts/README.md": "## External original question protocol\n"}
EXTERNAL_FILES = (
    'modules/contracts/headless/headless-external-user-input.ts',
    'modules/contracts/headless/tests/headless-external-user-input.unit.test.ts',
    'modules/contracts/headless/index.ts',
    'modules/contracts/README.md',
    'modules/application/ports/headless-user-input/headless-user-input.port.ts',
    'modules/application/ports/headless-user-input/index.ts',
    'modules/application/ports/headless-user-input/README.md',
    'modules/application/services/headless-user-input/headless-external-question-channel.ts',
    'modules/application/services/headless-user-input/tests/headless-external-question-channel.unit.test.ts',
    'modules/application/services/headless-user-input/README.md',
    'modules/hosts/shared/composition/composeExternalHeadlessQuestionChannel.ts',
    'modules/hosts/shared/composition/tests/external-original-question-channel.unit.test.ts',
    'modules/hosts/shared/composition/composeHeadlessHostAutomation.ts',
    'modules/hosts/shared/composition/originalModelInvocationScope.ts',
    'modules/hosts/shared/composition/tests/headless-host-automation.unit.test.ts',
    'modules/hosts/shared/composition/tests/original-model-invocation-scope.unit.test.ts',
    'modules/hosts/shared/composition/README.md',
    'modules/hosts/desktop/composition/composeDesktopHeadlessUserInput.ts',
    'modules/hosts/desktop/composition/tests/desktop-headless-user-input.unit.test.ts',
    'modules/hosts/desktop/composition/composeDesktopHeadlessConnection.ts',
    'modules/hosts/desktop/composition/composeDesktopHost.ts',
    'modules/hosts/desktop/composition/README.md',
    'modules/hosts/server/composition/composeManagedHeadlessUserInput.ts',
    'modules/hosts/server/composition/tests/managed-headless-user-input.unit.test.ts',
    'modules/hosts/server/composition/composeManagedBrowserConsent.ts',
    'modules/hosts/server/composition/tests/managed-browser-consent.unit.test.ts',
    'modules/hosts/server/composition/composeServerHost.ts',
    'modules/hosts/server/composition/README.md',
    'modules/adapters/transport/headless-loopback/startDesktopHeadlessLoopback.ts',
    'modules/adapters/transport/headless-loopback/tests/desktop-headless-user-input.integration.test.ts',
    'modules/adapters/transport/headless-loopback/README.md',
    'modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes.ts',
    'modules/adapters/transport/api-express/headless/tests/managed-headless-user-input-routes.integration.test.ts',
    'modules/adapters/transport/api-express/headless/registerManagedBrowserConsentRoute.ts',
    'modules/adapters/transport/api-express/headless/tests/managed-browser-user-input.integration.test.ts',
    'modules/adapters/transport/api-express/security/apiRouteSecurityPolicy.ts',
    'modules/adapters/transport/api-express/README.md',
    'apps/desktop/src/main/desktopHeadlessUserInputIpc.ts',
    'apps/desktop/src/main/tests/desktop-headless-user-input-ipc.unit.test.ts',
    'apps/desktop/src/main/index.ts',
    'apps/desktop/src/preload/exposedApi.ts',
    'apps/server/src/createServer.ts',
    'docs/adr/ADR-0047-headless-system-builder-delegation.md',
    'docs/security/headless-system-builder-threat-model.md',
    'docs/context/packs/desktop-implementation.pack.md',
    'docs/context/packs/server-host.pack.md',
)
EXTERNAL_SCOPE = (*EXTERNAL_FILES, *CONTRACT_SCOPE, *SUPPORT_SCOPE)
EXTERNAL_BUILDS = {"headless-original-system-desktop-types", "assistant-managed-settings-server-build"}
EXTERNAL_TRIGGERS = ("modules/contracts/headless/headless-external-user-input.ts",
    "modules/application/services/headless-user-input/headless-external-question-channel.ts",
    "modules/hosts/shared/composition/composeExternalHeadlessQuestionChannel.ts",
    "modules/hosts/desktop/composition/composeDesktopHeadlessUserInput.ts",
    "modules/hosts/server/composition/composeManagedHeadlessUserInput.ts",
    "apps/desktop/src/main/desktopHeadlessUserInputIpc.ts")
MCP_DOC_SECTIONS = {"docs/adr/ADR-0047-headless-system-builder-delegation.md": "## External question MCP continuation\n",
    "docs/security/headless-system-builder-threat-model.md": "## External MCP continuation boundary\n"}
MCP_FILES = ("modules/adapters/transport/headless-mcp/registerHeadlessQuestionTool.mts",
    "modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts",
    "modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts",
    "modules/adapters/transport/headless-mcp/generateHeadlessMcpToolReference.mts",
    "modules/adapters/transport/headless-mcp/README.md",
    "modules/hosts/shared/composition/composeExternalHeadlessQuestionChannel.ts",
    "modules/hosts/shared/composition/tests/external-original-question-channel.unit.test.ts",
    "skills/control-ai-system-builder/SKILL.md", "skills/control-ai-system-builder/references/user-input.md",
    "skills/control-ai-system-builder/references/mcp-tools.json",
    "dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts",
    "docs/diagnostics/headless-client-skill.md", "docs/context/prompt-routing.md")
MCP_TRIGGERS = MCP_FILES[:4]
RENDERER_FILES = ("modules/ui/shared/assistant/AssistantQuestionCard.tsx",
    "modules/ui/shared/assistant/assistantQuestionDraft.ts", "modules/ui/shared/assistant/AssistantDrawer.tsx",
    "modules/ui/shared/assistant/assistantDrawerController.ts", "modules/ui/shared/assistant/tests/assistant-user-input.ui.test.tsx",
    "modules/ui/shared/assistant/tests/AssistantDrawer.ui.test.tsx",
    "modules/ui/shared/assistant/tests/assistant-drawer-controller.unit.test.ts", "modules/ui/shared/assistant/README.md",
    "modules/ui/shared/styles/components/assistant-drawer.css",
    "modules/ui/shared/assistant/assistantQuestionDraft.ts", "modules/ui/shared/assistant/AssistantQuestionSurface.tsx",
    "modules/ui/shared/assistant/a2ui/assistantA2uiProtocol.ts", "modules/ui/shared/assistant/a2ui/assistantA2uiProjection.ts",
    "modules/ui/shared/assistant/a2ui/assistantA2uiEvents.ts", "modules/ui/shared/assistant/a2ui/source.json",
    "modules/ui/shared/assistant/a2ui/README.md", "modules/ui/shared/assistant/tests/assistant-a2ui-protocol.unit.test.ts",
    "modules/ui/shared/assistant/tests/assistant-a2ui-renderer.ui.test.tsx")
PERMISSION_FILES = ("modules/ui/shared/headless/HeadlessPlanApprovalDialog.tsx",
    "modules/ui/shared/headless/tests/HeadlessPlanApprovalDialog.interaction.ui.test.tsx",
    "modules/ui/shared/headless/README.md", "apps/desktop/src/renderer/App.tsx",
    "apps/desktop/src/renderer/features/settings/components/HeadlessPlanApprovals.tsx",
    "apps/desktop/src/renderer/features/assistant/README.md",
    "apps/desktop/src/renderer/features/assistant/tests/assistant-shell.ui.test.tsx",
    "apps/thin-client/src/features/assistant/tests/assistant-shell.ui.test.tsx")
# Reuse the complete original native type command. Its name refers to software
# resource-policy types, not a training run, model score or native qualification.
PERMISSION_CHECKS = {"headless-training-resource-approval-types"}
PERMISSION_OPT_IN = {*PERMISSION_CHECKS, "user-input-renderer-unit", "user-input-renderer-types"}
RENDERER_SCOPE = (*RENDERER_FILES, *PERMISSION_FILES, *SUPPORT_SCOPE, *RENDERER_DOC_SECTIONS)
DRAWER_CHECKS = {"frontier-drawer-node", "frontier-drawer-ui", "frontier-drawer-types", "frontier-drawer-thin-build"}
REGIONS = ("IMPORT", "COMPATIBILITY", "DEFINITIONS", "ROUTING")
BASE_CATALOG_SHA256 = "eb7628d96d43e5d42b849c1dec78d02043b626f88778101dd1790a5dbf9b3a26"
# Future test names are a finite inventory, not a claim those features exist.
COHORTS = {
    "contract": (CONTRACT_TEST,),
    "owner": ("modules/application/services/headless-user-input/tests/headless-user-input.service.unit.test.ts",),
    "transport": (CONTRACT_TEST, OWNER_FILES[4], TRANSPORT_FILES[1], TRANSPORT_FILES[6], TRANSPORT_FILES[7],
        TRANSPORT_FILES[10], TRANSPORT_FILES[13], TRANSPORT_FILES[16]),
    "renderer": ("modules/ui/shared/assistant/tests/assistant-user-input.ui.test.tsx",
        "modules/ui/shared/assistant/tests/assistant-a2ui-protocol.unit.test.ts", "modules/ui/shared/assistant/tests/assistant-a2ui-renderer.ui.test.tsx"),
    "broker": ("modules/application/services/headless-user-input/tests/headless-question-tool-broker.unit.test.ts", OWNER_FILES[4],
        "modules/application/services/frontier-assistant/tests/bounded-frontier-assistant.service.unit.test.ts",
        "modules/hosts/shared/composition/tests/frontier-assistant-controller.unit.test.ts",
        "modules/adapters/transport/headless-mcp/tests/headless-tool-broker.unit.test.ts",
        "dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts"),
    "wait": (WAIT_FILES[1], WAIT_FILES[3], WAIT_FILES[5], WAIT_FILES[7], WAIT_FILES[9], TRANSPORT_FILES[7]),
    "codex": (CODEX_FILES[1], CONTRACT_TEST, CODEX_FILES[4]),
    "external": (
        'modules/contracts/headless/tests/headless-external-user-input.unit.test.ts',
        'modules/application/services/headless-user-input/tests/headless-external-question-channel.unit.test.ts',
        'modules/hosts/shared/composition/tests/external-original-question-channel.unit.test.ts',
        'modules/hosts/desktop/composition/tests/desktop-headless-user-input.unit.test.ts',
        'modules/hosts/server/composition/tests/managed-headless-user-input.unit.test.ts',
        'modules/adapters/transport/headless-loopback/tests/desktop-headless-user-input.integration.test.ts',
        'modules/adapters/transport/api-express/headless/tests/managed-headless-user-input-routes.integration.test.ts',
        'modules/adapters/transport/api-express/headless/tests/managed-browser-user-input.integration.test.ts',
        'apps/desktop/src/main/tests/desktop-headless-user-input-ipc.unit.test.ts',
    ),
    "mcp": ("modules/adapters/transport/headless-mcp/tests/headless-question-mcp-continuation.integration.test.mts",
        "modules/adapters/transport/headless-mcp/tests/headless-mcp-stdio.unit.test.ts",
        "modules/hosts/shared/composition/tests/external-original-question-channel.unit.test.ts",
        "dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts"),
}
MCP_SCOPE = tuple(dict.fromkeys((*MCP_FILES, *COHORTS["mcp"], *MCP_DOC_SECTIONS, *SUPPORT_SCOPE)))
# Keep the complete historical stdio module in runtime coverage. Strict roots
# cover the new SDK connection, actual entry/generator and original native/skill
# fixtures; the older stdio fixture has no pre-existing strict-type gate.
MCP_TYPE_ROOTS = (COHORTS["mcp"][0], *COHORTS["mcp"][2:], MCP_FILES[2], MCP_FILES[3])
TEMPLATE_DOC_SECTIONS = {"docs/adr/ADR-0047-headless-system-builder-delegation.md": "## Current host question choices\n",
    "docs/security/headless-system-builder-threat-model.md": "## Current question metadata boundary\n"}
TEMPLATE_FILES = (
    "modules/hosts/shared/composition/composeHeadlessQuestionTemplates.ts",
    "modules/hosts/shared/composition/composeInAppQuestionTurn.ts",
    "modules/hosts/shared/composition/composeInAppFrontierAssistant.ts",
    "modules/hosts/shared/composition/composeHeadlessHostAutomation.ts",
    "modules/hosts/shared/composition/README.md",
    "modules/hosts/desktop/composition/composeDesktopHeadlessUserInput.ts",
    "modules/hosts/desktop/composition/composeDesktopHost.ts", "modules/hosts/desktop/composition/README.md",
    "modules/hosts/server/composition/composeManagedHeadlessUserInput.ts",
    "modules/hosts/server/composition/composeServerHost.ts", "modules/hosts/server/composition/README.md",
    "modules/application/services/headless-user-input/headless-question-tool-broker.ts",
    "modules/application/services/headless-user-input/README.md",
    "docs/context/packs/desktop-implementation.pack.md", "docs/context/packs/server-host.pack.md",
    "docs/diagnostics/headless-client-skill.md", "skills/control-ai-system-builder/references/user-input.md",
    "dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts")
COHORTS["templates"] = (
    "modules/hosts/shared/composition/tests/headless-question-templates.unit.test.ts",
    "modules/hosts/desktop/composition/tests/desktop-headless-user-input.unit.test.ts",
    "modules/hosts/server/composition/tests/managed-headless-user-input.unit.test.ts",
    "modules/hosts/shared/composition/tests/in-app-original-question-wait.unit.test.ts",
    "modules/hosts/shared/composition/tests/headless-host-automation.unit.test.ts",
    "modules/hosts/shared/composition/tests/in-app-frontier-assistant.unit.test.ts",
    "modules/application/services/headless-user-input/tests/headless-question-tool-broker.unit.test.ts")
TEMPLATE_SCOPE = tuple(dict.fromkeys((*TEMPLATE_FILES, *COHORTS["templates"], *TEMPLATE_DOC_SECTIONS, *SUPPORT_SCOPE)))
TEMPLATE_BUILDS = {"headless-original-system-desktop-types", "assistant-managed-settings-server-build"}
APP_DOC_SECTIONS = {"docs/adr/ADR-0047-headless-system-builder-delegation.md": "## Connected assistant questions in the app\n",
    "docs/security/headless-system-builder-threat-model.md": "## Connected app question boundary\n",
    "modules/contracts/README.md": "## Current app question snapshot\n"}
APP_FILES = (
    "modules/contracts/headless/headless-external-user-input.ts",
    "modules/contracts/headless/tests/headless-external-user-input.unit.test.ts",
    "modules/contracts/README.md", "apps/desktop/README.md", "apps/thin-client/README.md",
    "apps/desktop/src/main/desktopHeadlessUserInputIpc.ts",
    "apps/desktop/src/main/tests/desktop-headless-user-input-ipc.unit.test.ts",
    "apps/desktop/src/preload/exposedApi.ts", "apps/desktop/src/preload/tests/exposedApi.unit.test.ts",
    "apps/desktop/src/renderer/lib/desktopApi.ts", "apps/desktop/src/renderer/App.tsx",
    "apps/desktop/src/renderer/features/assistant/api/desktopQuestionClient.ts",
    "apps/desktop/src/renderer/features/assistant/tests/desktop-question-client.unit.test.ts",
    "apps/desktop/src/renderer/features/assistant/tests/assistant-shell.ui.test.tsx",
    "apps/desktop/src/renderer/features/assistant/README.md", "apps/thin-client/src/App.tsx",
    "apps/thin-client/src/features/workspace/api/managedBrowserConsentClient.ts",
    "apps/thin-client/src/features/workspace/tests/managed-browser-consent-client.unit.test.ts",
    "apps/thin-client/src/features/workspace/api/tests/managed-browser-user-input.unit.test.ts",
    "apps/thin-client/src/features/workspace/hooks/useManagedBrowserTakeover.ts",
    "apps/thin-client/src/features/workspace/hooks/tests/managed-browser-takeover.ui.test.tsx",
    "apps/thin-client/src/features/assistant/tests/assistant-shell.ui.test.tsx",
    "apps/thin-client/src/features/assistant/README.md",
    "modules/ui/shared/assistant/connectedQuestionClient.ts", "modules/ui/shared/assistant/connectedQuestionController.ts",
    "modules/ui/shared/assistant/ConnectedQuestionPanel.tsx",
    "modules/ui/shared/assistant/tests/connected-question-controller.unit.test.ts",
    "modules/ui/shared/assistant/tests/connected-question-panel.ui.test.tsx",
    "modules/ui/shared/assistant/AssistantDrawer.tsx", "modules/ui/shared/assistant/tests/AssistantDrawer.ui.test.tsx",
    "modules/ui/shared/assistant/README.md", "docs/diagnostics/headless-client-skill.md",
    "skills/control-ai-system-builder/references/user-input.md",
    "dev-tools/scripts/agent-support/tests/headless-plan-skill.unit.test.ts",
    "docs/context/packs/desktop-implementation.pack.md", "docs/context/packs/server-host.pack.md")
COHORTS["app-node"] = (
    "apps/desktop/src/renderer/features/assistant/tests/desktop-question-client.unit.test.ts",
    "apps/desktop/src/main/tests/desktop-headless-user-input-ipc.unit.test.ts",
    "apps/desktop/src/preload/tests/exposedApi.unit.test.ts",
    "modules/ui/shared/assistant/tests/connected-question-controller.unit.test.ts")
# The complete legacy preload runtime fixture still runs; production preload
# types are checked directly and by the unchanged original Desktop type gate.
APP_NODE_TYPE_ROOTS = (*COHORTS["app-node"][:2], COHORTS["app-node"][3], "apps/desktop/src/preload/exposedApi.ts")
COHORTS["app-ui"] = (
    "modules/ui/shared/assistant/tests/connected-question-panel.ui.test.tsx",
    "modules/ui/shared/assistant/tests/AssistantDrawer.ui.test.tsx",
    "apps/thin-client/src/features/workspace/hooks/tests/managed-browser-takeover.ui.test.tsx",
    "apps/thin-client/src/features/workspace/api/tests/managed-browser-user-input.unit.test.ts",
    "apps/thin-client/src/features/workspace/tests/managed-browser-consent-client.unit.test.ts",
    "apps/thin-client/src/features/workspace/api/tests/managed-browser-plan-approval.unit.test.ts",
    "apps/desktop/src/renderer/features/assistant/tests/assistant-shell.ui.test.tsx",
    "apps/thin-client/src/features/assistant/tests/assistant-shell.ui.test.tsx")
APP_SCOPE = tuple(dict.fromkeys((*APP_FILES, *APP_DOC_SECTIONS, *SUPPORT_SCOPE)))
APP_CHECKS = {"user-input-app-node-unit", "user-input-app-node-types", "user-input-app-ui-unit", "user-input-app-ui-types",
    "user-input-renderer-unit", "user-input-renderer-types", "user-input-external-unit", "user-input-external-types",
    *DRAWER_CHECKS, *PERMISSION_CHECKS, *EXTERNAL_BUILDS, *TRANSPORT_BUILDS}
DESKTOP_QUESTION_FILES = (
    "dev-tools/scripts/qualification/visual-composer/desktop-question-workflow-profile.ts",
    "dev-tools/scripts/qualification/visual-composer/e2e/desktop-question-journey.ts",
    "dev-tools/scripts/qualification/visual-composer/e2e/packaged-desktop-questions.e2e.spec.ts",
    "dev-tools/scripts/qualification/tests/desktop-question-workflow-profile.unit.test.ts",
    "dev-tools/scripts/qualification/visual-composer/e2e/headless-desktop-fixture.ts")
COHORTS["desktop-host"] = (DESKTOP_QUESTION_FILES[3],
    "dev-tools/scripts/qualification/tests/desktop-asset-workflow-profile.unit.test.ts",
    "dev-tools/scripts/qualification/tests/desktop-assistant-workflow-profile.unit.test.ts")
DESKTOP_QUESTION_TYPE_ROOTS = tuple(dict.fromkeys((*COHORTS["desktop-host"], *DESKTOP_QUESTION_FILES)))
DESKTOP_QUESTION_SCOPE = (*APP_SCOPE, *DESKTOP_QUESTION_FILES)
DESKTOP_QUESTION_CHECKS = {"user-input-desktop-host-unit", "user-input-desktop-host-types", "user-input-desktop-host-journey",
    "user-input-mcp-unit", "user-input-mcp-types", "user-input-codex-unit", "user-input-codex-types"}
MANAGED_QUESTION_FILES = (
    "dev-tools/scripts/qualification/visual-composer/managed-question-workflow.ts",
    "dev-tools/scripts/qualification/visual-composer/managed-question-workflow-profile.ts",
    "dev-tools/scripts/qualification/visual-composer/headless-question-workflow-codec.ts",
    "dev-tools/scripts/qualification/visual-composer/headless-question-approval-journey.ts",
    "dev-tools/scripts/qualification/tests/managed-question-workflow-profile.unit.test.ts")
MANAGED_QUESTION_GUARDS = {
    "dev-tools/scripts/qualification/visual-composer/managed-reference-host.ts": "80ac0bba7d5d770dbf5a5c0b33a58b60a167e25572b20d7cf52874569cf264c5",
    "dev-tools/scripts/qualification/visual-composer/managed-reference-lifecycle.mjs": "59f1d528b66eb4220f4619e3903c8ba43d6e391b3efe40ee3ad72f02e059c7b1",
    "dev-tools/scripts/qualification/visual-composer/managed-reference-database.mjs": "5266514e660e58b0bec2574124624b4aee052a5417bdb011775052b38dc3e233",
    "dev-tools/scripts/qualification/visual-composer/visual-composer-owned-process.mjs": "4548c0d9b1db7aa2a71c7c9fc68f00403b27c10489f18d992d458a9861396452",
    "dev-tools/scripts/qualification/visual-composer/owned-native-process-exit.mjs": "cb914748e02dde82aacff3eb10e67ef9b47c94092260a1e865dd28257cf47d55"}
COHORTS["managed-host"] = (MANAGED_QUESTION_FILES[4], DESKTOP_QUESTION_FILES[3],
    "dev-tools/scripts/qualification/tests/managed-reference-lifecycle.unit.test.mjs",
    "dev-tools/scripts/qualification/tests/managed-reference-database.unit.test.mjs")
MANAGED_QUESTION_TYPE_ROOTS = tuple(dict.fromkeys((*COHORTS["managed-host"], *MANAGED_QUESTION_FILES,
    *DESKTOP_QUESTION_FILES, *MANAGED_QUESTION_GUARDS)))
MANAGED_QUESTION_SCOPE = (*DESKTOP_QUESTION_SCOPE, *MANAGED_QUESTION_FILES, *MANAGED_QUESTION_GUARDS,
    "dev-tools/scripts/qualification/tests/managed-reference-lifecycle.unit.test.mjs")
MANAGED_QUESTION_CHECKS = {"user-input-managed-host-unit", "user-input-managed-host-types", "user-input-managed-host-journey"}
MANAGED_QUESTION_SUPPLEMENTS = {
    "user-input-owner-unit", "user-input-owner-types", "user-input-broker-unit", "user-input-broker-types",
    "user-input-wait-unit", "user-input-wait-types", "user-input-transport-unit", "user-input-transport-types",
    "original-source-fixture-unit", "headless-context-desktop-fixture"}
ORIGINAL_CONTROLLERS = ("dev-tools/helpers/tests/test_control_plane_focused.py",
    "dev-tools/helpers/tests/test_control_plane_collector_support.py")
SHARED_ADDITIONS = {
    "modules/contracts/headless/index.ts": ("export * from \"./headless-user-input\";\n", None,
        "7bf1a2be59067af5c2f9c0f4284cd7f9eb3833ef80564e1b72b6d52b02ba5fa3"),
    "modules/contracts/README.md": ("## Neutral questions and answers\n", "The security provider-credential family",
        "ab70155a165e41c06c811c12ea3c5e5c835c4785a1f0f9963fd40dcaece52c6f"),
    "docs/adr/ADR-0047-headless-system-builder-delegation.md": ("## Neutral bounded input data\n", None,
        "d0cc8af22c08967e665ecd8b09376db04d9bfcdf7d2ea2e1a80e2313a77e7adc"),
    "docs/security/headless-system-builder-threat-model.md": ("## Neutral input schema boundary\n", None,
        "5d59872a0f2b17d05fd4d035c11e35f477d81c6f98b40660596b8c6440ea0233"),
    HELPER_README: ("## Structured question check cohorts\n", None,
        "b3ade98ee640aa894befb40de209235e1401e0897b8e4218ff1431949c5cf29f"),
}


def legacy_catalog_lines(lines):
    """Remove only unique complete owned regions; preserve all older routing."""
    lines = list(lines)
    for region in REGIONS:
        first = "# BEGIN USER INPUT PROFILE " + region + "\n"
        last = "# END USER INPUT PROFILE " + region + "\n"
        if lines.count(first) != 1 or lines.count(last) != 1:
            raise ValueError("Question profile markers are invalid.")
        start, end = lines.index(first), lines.index(last)
        if start >= end:
            raise ValueError("Question profile markers are invalid.")
        del lines[start:end + 1]
    return lines


def _text(root, name):
    # Exact regular files only, including every parent. No aliases/reparse nodes.
    path = confined_path(root, name)
    current = root
    for index, part in enumerate(name.split("/")):
        current = current / part
        facts = current.lstat()
        if stat.S_ISLNK(facts.st_mode) or getattr(facts, "st_file_attributes", 0) & 0x400:
            raise ValueError("Question profile support is unavailable.")
        if not (stat.S_ISREG(facts.st_mode) if index == len(name.split("/")) - 1 else stat.S_ISDIR(facts.st_mode)):
            raise ValueError("Question profile support is unavailable.")
    if path.stat().st_size > 8 * 1024 * 1024:
        raise ValueError("Question profile support is unavailable.")
    return path.read_text(encoding="utf-8")


def _shared_only(root):
    catalog = "".join(legacy_catalog_lines(_text(root, CATALOG).splitlines(keepends=True)))
    if hashlib.sha256(catalog.encode()).hexdigest() != BASE_CATALOG_SHA256:
        return False
    for name, (start, end, expected) in SHARED_ADDITIONS.items():
        text = _text(root, name)
        # The installed private owner may append its one known section. Keep all
        # earlier schema/base text exact and reject unrelated later headings.
        for headings in (APP_DOC_SECTIONS, TEMPLATE_DOC_SECTIONS, MCP_DOC_SECTIONS, EXTERNAL_DOC_SECTIONS, CODEX_DOC_SECTIONS, WAIT_DOC_SECTIONS, BROKER_DOC_SECTIONS, A2UI_DOC_SECTIONS, RENDERER_DOC_SECTIONS, TRANSPORT_DOC_SECTIONS, OWNER_DOC_SECTIONS):
            heading = headings.get(name)
            if heading and heading in text:
                if text.count(heading) != 1:
                    return False
                first_owner = text.index(heading)
                if any(line.startswith("## ") for line in text[first_owner + len(heading):].splitlines()):
                    return False
                text = text[:first_owner]
                if text.endswith("\n\n"):
                    text = text[:-1]
        if name == "modules/contracts/headless/index.ts":
            external = 'export * from "./headless-external-user-input";\n'
            if text.count(external) != 1:
                return False
            text = text.replace(external, "", 1)
        if text.count(start) != 1:
            return False
        first = text.index(start)
        if name.endswith("index.ts"):
            restored = text.replace(start, "", 1)
        elif end:
            if text.count(end) != 1 or text.index(end) <= first:
                return False
            restored = text[:first] + text[text.index(end):]
        else:
            # Markdown append adds one separating blank line.
            if any(line.startswith("## ") for line in text[first + len(start):].splitlines()):
                return False
            restored = text[:first]
            if restored.endswith("\n\n"):
                restored = restored[:-1]
        if hashlib.sha256(restored.encode()).hexdigest() != expected:
            return False
    return True


def definitions(root):
    result = []
    for family, tests in COHORTS.items():
        type_roots = (MCP_TYPE_ROOTS if family == "mcp" else APP_NODE_TYPE_ROOTS if family == "app-node" else
            DESKTOP_QUESTION_TYPE_ROOTS if family == "desktop-host" else MANAGED_QUESTION_TYPE_ROOTS if family == "managed-host" else tests)
        module = "NodeNext" if family == "mcp" else "commonjs"
        resolution = "NodeNext" if family == "mcp" else "node"
        unit = (["node", "dev-tools/helpers/run_vitest_checks.mjs", "--", *tests] if family in {"renderer", "app-ui"} else
            ["node", "--import", "tsx", "--test", "--test-concurrency=1", "--", *tests])
        types = ["node", "node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2021",
            "--module", module, "--moduleResolution", resolution, "--esModuleInterop", "--lib", "ES2024,DOM" if family in {"transport", "renderer", "broker", "wait", "codex", "external", "mcp", "templates"} else "ES2021,DOM",
            *(["--jsx", "react-jsx"] if family == "renderer" else []), *type_roots]
        if family == "app-node":
            types[types.index("--lib") + 1] = "ES2024,DOM"
        if family in {"app-ui", "desktop-host", "managed-host"}:
            types = ["node", "node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022",
                "--module", "ES2022", "--moduleResolution", "Bundler", "--jsx", "react-jsx", "--lib", "ES2024,DOM,DOM.Iterable",
                "--types", "node,vite/client", *type_roots]
            if family == "managed-host":
                types.insert(3, "--allowJs")
        for suffix, argv in (("unit", unit), ("types", types)):
            result.append({"id": "user-input-" + family + "-" + suffix, "patterns": [], "argv": argv,
                "timeout": 180, "automatic_required_files": list(type_roots if suffix == "types" else tests)})
    result.append({"id": "user-input-desktop-host-journey", "patterns": [], "argv": ["node",
        "node_modules/@playwright/test/cli.js", "test", "--config=dev-tools/config/playwright.visual-composer.config.ts",
        "--project=packaged-desktop", "--workers=1", "--retries=0", "--forbid-only",
        "--grep=packaged Desktop answers connected questions through original app controls$", "packaged-desktop-questions.e2e.spec.ts"],
        "timeout": 900, "automatic_required_files": list(DESKTOP_QUESTION_TYPE_ROOTS)})
    result.append({"id": "user-input-managed-host-journey", "patterns": [], "argv": ["node", "--import", "tsx", MANAGED_QUESTION_FILES[0]],
        "timeout": 900, "automatic_required_files": list(MANAGED_QUESTION_TYPE_ROOTS)})
    result.append({"id": "user-input-controller-unit", "patterns": [], "argv": [sys.executable, "-B", "-m", "unittest",
        "dev-tools.helpers.tests.test_control_plane_user_input_checks", "dev-tools.helpers.tests.test_control_plane_focused",
        "dev-tools.helpers.tests.test_control_plane_collector_support"], "timeout": 300,
        "automatic_required_files": [SELF, CONTROLLER_TEST, *ORIGINAL_CONTROLLERS]})
    return result


def refine(root, paths, explicit_required, checks, selected, covered):
    """Narrow installed slices only; explicit broad requests keep normal gates."""
    core = {"user-input-contract-unit", "user-input-contract-types"}
    support = {"user-input-controller-unit"}
    scope = set(paths)
    documentation_scope = bool(scope.intersection(QUESTION_AREA_READMES)) and scope <= set(QUESTION_AREA_READMES + SUPPORT_SCOPE)
    documentation_checks = {"documentation", "agent-support", "architecture", *support}
    if documentation_scope and len(paths) == len(scope) and explicit_required <= documentation_checks:
        # These exact area documents describe the already composed feature.
        # Preserve whole controller coverage for supporting helper changes,
        # without starting unrelated module-owner or installed-app programs.
        chosen = documentation_checks if scope.intersection(SUPPORT_SCOPE) or support.intersection(explicit_required) else documentation_checks - support
        try:
            for name in (*QUESTION_AREA_READMES, *SUPPORT_SCOPE, *ORIGINAL_CONTROLLERS):
                _text(root, name)
            if not _shared_only(root) or not chosen <= {c["id"] for c in checks}:
                return selected, covered
        except (OSError, ValueError, UnicodeError, ControlError):
            return selected, covered
        return ([c for c in checks if c["id"] in chosen],
            {name: sorted(support if name.endswith(".py") else {"documentation"}) for name in paths})
    owner_scope = bool(scope.intersection(OWNER_FILES)) and scope <= set(OWNER_SCOPE + SUPPORT_SCOPE)
    transport_scope = bool(scope.intersection(TRANSPORT_FILES)) and scope <= set(TRANSPORT_SCOPE)
    permission_scope = bool(scope.intersection(PERMISSION_FILES))
    renderer_scope = bool(scope.intersection((*RENDERER_FILES, *PERMISSION_FILES))) and scope <= set(RENDERER_SCOPE) and (
        not permission_scope or PERMISSION_OPT_IN <= explicit_required)
    broker_scope = bool(scope.intersection(BROKER_FILES)) and scope <= set(BROKER_SCOPE)
    wait_scope = bool(scope.intersection(WAIT_FILES)) and scope <= set(WAIT_SCOPE)
    codex_scope = bool(scope.intersection(CODEX_FILES)) and scope <= set(CODEX_SCOPE)
    external_scope = bool(scope.intersection(EXTERNAL_TRIGGERS)) and scope <= set(EXTERNAL_SCOPE)
    mcp_scope = bool(scope.intersection(MCP_TRIGGERS)) and scope <= set(MCP_SCOPE)
    template_scope = TEMPLATE_FILES[0] in scope and scope <= set(TEMPLATE_SCOPE)
    app_scope = "modules/ui/shared/assistant/connectedQuestionController.ts" in scope and scope <= set(APP_SCOPE)
    desktop_question_scope = DESKTOP_QUESTION_FILES[1] in scope and scope <= set(DESKTOP_QUESTION_SCOPE)
    managed_support_opt_in = bool(scope) and scope <= set(SUPPORT_SCOPE) and MANAGED_QUESTION_CHECKS <= explicit_required
    managed_question_scope = (bool(scope.intersection(MANAGED_QUESTION_FILES)) or managed_support_opt_in) and scope <= set(MANAGED_QUESTION_SCOPE)
    if managed_question_scope:
        # Shared test helpers affect both real hosts. Preserve every Desktop
        # and original app/module check, not just the newly added browser case.
        desktop_question_scope = True
    if transport_scope:
        core = {"user-input-transport-unit", "user-input-transport-types", *TRANSPORT_BUILDS}
    if renderer_scope:
        core = {"user-input-renderer-unit", "user-input-renderer-types", *DRAWER_CHECKS}
        if permission_scope:
            core |= PERMISSION_CHECKS
    if owner_scope:
        core |= {"user-input-owner-unit", "user-input-owner-types"}
    if broker_scope or wait_scope:
        core |= {"user-input-owner-unit", "user-input-owner-types", "user-input-broker-unit", "user-input-broker-types"}
    if wait_scope:
        core |= {"user-input-wait-unit", "user-input-wait-types"}
    if codex_scope:
        core |= {"user-input-codex-unit", "user-input-codex-types"}
    if external_scope:
        core |= {"user-input-external-unit", "user-input-external-types", "user-input-owner-unit", "user-input-owner-types",
            "user-input-broker-unit", "user-input-broker-types", "user-input-wait-unit", "user-input-wait-types", *EXTERNAL_BUILDS}
    if mcp_scope:
        core |= {"user-input-codex-unit", "user-input-codex-types", "user-input-mcp-unit", "user-input-mcp-types"}
    if template_scope:
        core |= {"user-input-templates-unit", "user-input-templates-types", "user-input-owner-unit", "user-input-owner-types",
            "user-input-broker-unit", "user-input-broker-types", "user-input-wait-unit", "user-input-wait-types",
            "user-input-codex-unit", "user-input-codex-types", "user-input-external-unit", "user-input-external-types", *TEMPLATE_BUILDS}
    if app_scope or desktop_question_scope:
        core |= APP_CHECKS
    if desktop_question_scope:
        core |= DESKTOP_QUESTION_CHECKS
    if managed_question_scope:
        core |= MANAGED_QUESTION_CHECKS
        # Extra exact foundation/fixture commands are additive requests, not a
        # request for the generic qualification-tools batch. No other explicit
        # gate can borrow this opt-in or be removed by it.
        core |= explicit_required.intersection(MANAGED_QUESTION_SUPPLEMENTS)
    allowed = {"documentation", "agent-support", "architecture", *core, *support}
    if (not paths or len(paths) != len(scope) or not (desktop_question_scope or app_scope or template_scope or mcp_scope or external_scope or codex_scope or wait_scope or broker_scope or renderer_scope or transport_scope or owner_scope or scope <= set(CONTRACT_SCOPE + SUPPORT_SCOPE))
            or not explicit_required <= allowed):
        return selected, covered
    try:
        for name in (*CONTRACT_SCOPE, *SUPPORT_SCOPE, *ORIGINAL_CONTROLLERS):
            _text(root, name)
        if desktop_question_scope:
            for name in (*DESKTOP_QUESTION_FILES, *DESKTOP_QUESTION_TYPE_ROOTS, *COHORTS["mcp"], *MCP_TYPE_ROOTS, *COHORTS["codex"]):
                _text(root, name)
        if managed_question_scope:
            for name in MANAGED_QUESTION_TYPE_ROOTS:
                _text(root, name)
            if any(hashlib.sha256(_text(root, name).encode()).hexdigest() != expected for name, expected in MANAGED_QUESTION_GUARDS.items()):
                return selected, covered
            # The original catalog guard below pins these trusted definitions.
            # Every selected whole command must also keep its regular sources.
            for check in checks:
                if check["id"] in explicit_required.intersection(MANAGED_QUESTION_SUPPLEMENTS):
                    for name in (*check.get("automatic_required_files", ()), *check["argv"]):
                        if name.startswith(("modules/", "apps/", "dev-tools/")) and name.endswith((".ts", ".tsx", ".json", ".js", ".mjs", ".cjs", ".py")):
                            _text(root, name)
        if app_scope or desktop_question_scope:
            for name in (*APP_FILES, *COHORTS["app-node"], *APP_NODE_TYPE_ROOTS, *COHORTS["app-ui"], *COHORTS["renderer"], *COHORTS["external"]):
                _text(root, name)
            if any(_text(root, name).count(heading) != 1 for name, heading in APP_DOC_SECTIONS.items()):
                return selected, covered
            # Retain complete pre-existing drawer and native permission gates.
            # No training, model download, physical focus or provider run occurs.
            for check in checks:
                if check["id"] in DRAWER_CHECKS | PERMISSION_CHECKS:
                    for name in (*check.get("automatic_required_files", ()), *check["argv"]):
                        if name.startswith(("modules/", "apps/")) and name.endswith((".ts", ".tsx", ".json", ".js", ".mjs", ".cjs")):
                            _text(root, name)
        if template_scope:
            for name in (*TEMPLATE_FILES, *COHORTS["templates"], *COHORTS["external"], *COHORTS["wait"], *COHORTS["broker"], *COHORTS["codex"], *OWNER_FILES):
                _text(root, name)
            if any(_text(root, name).count(heading) != 1 for name, heading in TEMPLATE_DOC_SECTIONS.items()):
                return selected, covered
        if mcp_scope:
            for name in (*MCP_FILES, *MCP_TYPE_ROOTS, *CODEX_FILES, *COHORTS["codex"]):
                _text(root, name)
            if any(_text(root, name).count(heading) != 1 for name, heading in MCP_DOC_SECTIONS.items()):
                return selected, covered
        if external_scope:
            for name in (*EXTERNAL_FILES, *COHORTS["external"], *COHORTS["wait"], *COHORTS["broker"], *OWNER_FILES):
                _text(root, name)
            if any(_text(root, name).count(heading) != 1 for name, heading in EXTERNAL_DOC_SECTIONS.items()):
                return selected, covered
        if codex_scope:
            for name in (*CODEX_FILES, *COHORTS["codex"]):
                _text(root, name)
            if any(_text(root, name).count(heading) != 1 for name, heading in CODEX_DOC_SECTIONS.items()):
                return selected, covered
        if owner_scope:
            for name in OWNER_FILES:
                _text(root, name)
            if any(_text(root, name).count(heading) != 1 for name, heading in OWNER_DOC_SECTIONS.items()):
                return selected, covered
        if broker_scope or wait_scope:
            for name in (*OWNER_FILES, *BROKER_FILES, *COHORTS["broker"]):
                _text(root, name)
            if any(_text(root, name).count(heading) != 1 for name, heading in BROKER_DOC_SECTIONS.items()):
                return selected, covered
        if wait_scope:
            for name in (*WAIT_FILES, *COHORTS["wait"]):
                _text(root, name)
            if any(_text(root, name).count(heading) != 1 for name, heading in WAIT_DOC_SECTIONS.items()):
                return selected, covered
        if transport_scope:
            for name in (*OWNER_FILES, *TRANSPORT_FILES):
                _text(root, name)
            if any(_text(root, name).count(heading) != 1 for name, heading in TRANSPORT_DOC_SECTIONS.items()):
                return selected, covered
        if renderer_scope:
            for name in RENDERER_FILES:
                _text(root, name)
            if permission_scope:
                for name in PERMISSION_FILES:
                    _text(root, name)
            if any(_text(root, name).count(heading) != 1 for name, heading in RENDERER_DOC_SECTIONS.items()):
                return selected, covered
            if any(_text(root, name).count(heading) != 1 for name, heading in A2UI_DOC_SECTIONS.items()):
                return selected, covered
            # Require the complete installed legacy drawer check dependencies;
            # changing a profile never substitutes a filtered/smaller command.
            for check in checks:
                if check["id"] in DRAWER_CHECKS | (PERMISSION_CHECKS if permission_scope else set()):
                    for name in (*check.get("automatic_required_files", ()), *check["argv"]):
                        if name.startswith(("modules/", "apps/")) and name.endswith((".ts", ".tsx", ".json", ".js", ".mjs", ".cjs")):
                            _text(root, name)
        if not _shared_only(root):
            return selected, covered
    except (OSError, ValueError, UnicodeError, ControlError):
        return selected, covered
    chosen = allowed if scope.intersection(SUPPORT_SCOPE) or support.intersection(explicit_required) else allowed - support
    by_id = {c["id"]: c for c in checks}
    if not chosen <= set(by_id):
        return selected, covered
    result = [c for c in checks if c["id"] in chosen]
    coverage = {}
    for name in paths:
        relevant = {"documentation"} if name.endswith(".md") else support if name.endswith(".py") else core
        coverage[name] = sorted((set(covered.get(name, ())) & chosen) | relevant)
    return result, coverage
