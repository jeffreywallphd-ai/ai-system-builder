import { useEffect, useMemo, useState, type ReactNode } from "react";
import {AssistantDrawer} from "../../../modules/ui/shared/assistant/AssistantDrawer";
import {createManagedAssistantClient} from "./features/assistant/api/managedAssistantClient";
import {pairedDeviceTokenStore} from "./security/pairedDeviceTokenStore";
import {
  ContextTaskNotificationBridge,
  ModelDownloadNotificationBridge,
  NotificationProvider,
  useNotificationCenter,
} from "../../../modules/ui/shared";
import { WindowTakeoverControls, WindowTakeoverProvider } from "../../../modules/ui/shared/takeover/WindowTakeoverControls";
import { PresentedWindowResource } from "../../../modules/ui/shared/takeover/PresentedWindowResource";
import { SavedWindowSurface } from "../../../modules/ui/shared/takeover/SavedWindowSurface";

import { AppShell } from "./components/layout/AppShell";
import { AssetLibraryPage } from "./pages/AssetLibraryPage";
import { ArtifactsPage } from "./pages/ArtifactsPage";
import { HomePage } from "./pages/HomePage";
import { ImageGenerationPage } from "./pages/ImageGenerationPage";
import { ModelsPage } from "./pages/ModelsPage";
import {
  ActiveWorkspaceProvider,
  WorkspaceGate,
  WorkspaceRequiredSurface,
  useActiveWorkspace,
  type WorkspaceUiRecord,
} from "./features/workspace";
import { SecurityPage } from "./pages/SecurityPage";
import { SettingsPage } from "./pages/SettingsPage";
import { SystemBuilderPage } from "./pages/SystemBuilderPage";
import { ContextPage } from "./pages/ContextPage";
import {
  resolveThinClientPage,
  thinClientPageDefinitions,
  thinClientPageRequiresWorkspace,
  type ThinClientPageKey,
} from "./routes/thinClientPages";
import { resolveThinClientWorkspaceRouteBoundary } from "./routes/workspaceRouteBoundary";
import { createApiModelManagementClient } from "./features/model-management/api/apiModelManagementClient";
import { createContextManagementPageClient } from "./features/context-management/api/contextManagementPageClient";
import { useManagedBrowserTakeover } from "./features/workspace/hooks/useManagedBrowserTakeover";

type ThinClientWorkspacePageKey = Extract<
  ThinClientPageKey,
  "systems" | "artifacts" | "context" | "assets" | "models" | "image-generation"
>;
const modelDownloadNotificationClient = createApiModelManagementClient();
const thinClientDownloadNotificationBridgeClient = {
  completeModelDownload: modelDownloadNotificationClient.completeModelDownload!,
  listModelDownloads: modelDownloadNotificationClient.listModelDownloads!,
};
const thinClientContextNotificationClient = createContextManagementPageClient();

function navigateToPage(page: ThinClientPageKey): void {
  const path =
    page === "systems"
      ? "/systems"
      : page === "artifacts"
        ? "/artifacts"
        : page === "context"
          ? "/context"
          : page === "assets"
            ? "/assets"
            : page === "image-generation"
              ? "/image-generation"
              : page === "models"
                ? "/models"
                : page === "security"
                  ? "/security"
                  : page === "settings"
                    ? "/settings"
                    : "/";
  window.history.pushState({}, "", path);
}

export function App() {
  return (
    <ActiveWorkspaceProvider>
      <NotificationProvider>
        <WorkspaceAwareThinClientApp />
      </NotificationProvider>
    </ActiveWorkspaceProvider>
  );
}

function WorkspaceAwareThinClientApp() {
  const [activePage, setActivePage] = useState<ThinClientPageKey>(
    resolveThinClientPage(window.location.pathname),
  );
  const workspace = useActiveWorkspace();
  const notifications = useNotificationCenter();
  const [assistantConnection, setAssistantConnection] = useState(0);
  useEffect(() => pairedDeviceTokenStore.subscribe(() => setAssistantConnection(value => value + 1)), []);
  const assistantClient = useMemo(() => createManagedAssistantClient(workspace.activeWorkspace?.organizationId, {
    onAccessDenied: status => notifications.publish({source: "AI assistant", title: "Assistant access",
      tone: "error", dedupeKey: `assistant-access:${status}`, message: status === 401 ?
        "Open Security to check this browser's connection. Sign in through your organization, or ask your server administrator how to connect." :
        "Ask your server administrator to check your role and access to the selected workspace."}),
  }), [workspace.activeWorkspace?.organizationId, assistantConnection, notifications.publish]);
  const [assistantSettingsRequest, setAssistantSettingsRequest] = useState<{workspaceId?: string; client: typeof assistantClient}>();
  const setNotificationWorkspace = notifications.setActiveWorkspaceId;
  const [contextLaunchArtifactId, setContextLaunchArtifactId] =
    useState<string>();
  const [artifactDetailIntent, setArtifactDetailIntent] = useState<string>();
  const notificationWorkspaceId =
    workspace.status === "ready" ? workspace.activeWorkspace?.id : undefined;
  const takeover = useManagedBrowserTakeover(notificationWorkspaceId, workspace.activeWorkspace?.organizationId, activePage === "systems");
  useEffect(() => {
    setNotificationWorkspace(notificationWorkspaceId);
    setContextLaunchArtifactId(undefined);
    setArtifactDetailIntent(undefined);
  }, [notificationWorkspaceId, setNotificationWorkspace]);
  const activePageDefinition = thinClientPageDefinitions.find(
    (page) => page.key === activePage,
  );
  const routeRequiresWorkspace = thinClientPageRequiresWorkspace(activePage);
  const routeBoundary = resolveThinClientWorkspaceRouteBoundary(
    activePage,
    workspace.status,
  );

  const setRoute = (nextPage: ThinClientPageKey) => {
    const status = takeover.controller.getSnapshot().status;
    if (status === "active" || status === "activating") return;
    setAssistantSettingsRequest(undefined);
    navigateToPage(nextPage);
    setActivePage(nextPage);
  };

  const renderWorkspacePageContent = (
    page: ThinClientWorkspacePageKey,
    activeWorkspace: WorkspaceUiRecord,
  ): ReactNode => {
    switch (page) {
      case "systems":
        return (
          <SystemBuilderPage
            workspaceId={activeWorkspace.id}
            workspaceName={activeWorkspace.displayName}
          />
        );
      case "artifacts":
        return (
          <ArtifactsPage
            workspaceId={activeWorkspace.id}
            workspaceName={activeWorkspace.displayName}
            headlessFileClient={takeover.planApprovals?.fileClient}
            initialSelectedStorageKey={artifactDetailIntent}
            onInitialSelectionHandled={() => setArtifactDetailIntent(undefined)}
            onConvertToRag={(artifactId) => {
              setContextLaunchArtifactId(artifactId);
              setArtifactDetailIntent(undefined);
              setRoute("context");
            }}
          />
        );
      case "context":
        return (
          <ContextPage
            workspaceId={activeWorkspace.id}
            workspaceName={activeWorkspace.displayName}
            initialArtifactId={contextLaunchArtifactId}
            onInitialArtifactHandled={() =>
              setContextLaunchArtifactId(undefined)
            }
            onViewSource={(artifactId) => {
              setArtifactDetailIntent(artifactId);
              setContextLaunchArtifactId(undefined);
              setRoute("artifacts");
            }}
          />
        );
      case "image-generation":
        return (
          <ImageGenerationPage
            workspaceId={activeWorkspace.id}
            workspaceName={activeWorkspace.displayName}
            onNavigateToArtifacts={() => setRoute("artifacts")}
            onNavigateToModels={() => setRoute("models")}
          />
        );
      case "assets":
        return (
          <AssetLibraryPage
            workspaceId={activeWorkspace.id}
            workspaceName={activeWorkspace.displayName}
          />
        );
      case "models":
        return (
          <ModelsPage
            workspaceId={activeWorkspace.id}
            workspaceName={activeWorkspace.displayName}
          />
        );
    }
  };

  const renderGlobalPageContent = (page: ThinClientPageKey): ReactNode => {
    switch (page) {
      case "security":
        return <SecurityPage />;
      case "settings":
        return <SettingsPage assistantSettingsFocus={assistantSettingsRequest ? {
          isCurrent: () => takeover.controller.getSnapshot().status === "manual" &&
            assistantSettingsRequest.workspaceId === notificationWorkspaceId && assistantSettingsRequest.client === assistantClient,
          finish: () => setAssistantSettingsRequest(undefined),
        } : undefined}
          planApprovals={takeover.planApprovals && workspace.activeWorkspace ? {
          ...takeover.planApprovals, workspaceName:workspace.activeWorkspace.displayName,
        } : undefined} />;
      case "home":
        return <HomePage onNavigate={setRoute} />;
      default:
        return <WorkspaceRequiredSurface />;
    }
  };

  const content = routeBoundary.blocked ? (
    <WorkspaceRequiredSurface />
  ) : routeRequiresWorkspace ? (
    <WorkspaceGate pageLabel={activePageDefinition?.label ?? activePage}>
      {(activeWorkspace) =>
        renderWorkspacePageContent(
          activePage as ThinClientWorkspacePageKey,
          activeWorkspace,
        )
      }
    </WorkspaceGate>
  ) : (
    renderGlobalPageContent(activePage)
  );

  return (
    <>
      <ModelDownloadNotificationBridge
        client={thinClientDownloadNotificationBridgeClient}
        workspaceId={notificationWorkspaceId}
      />
      <ContextTaskNotificationBridge
        client={thinClientContextNotificationClient}
        workspaceId={notificationWorkspaceId}
      />
      <WindowTakeoverProvider control={takeover}>
        <AppShell
          activePage={routeBoundary.visibleActivePage}
          pages={thinClientPageDefinitions}
          onNavigate={setRoute}
          assistantControls={<AssistantDrawer client={assistantClient} questionClient={takeover.questions} workspaceId={notificationWorkspaceId}
            workspaceName={workspace.activeWorkspace?.displayName} planApprovals={takeover.planApprovals}
            onOpenSettings={() => {
              if (takeover.controller.getSnapshot().status !== "manual") return false;
              setRoute("settings");
              setAssistantSettingsRequest({workspaceId: notificationWorkspaceId, client: assistantClient});
              return true;
            }} />}
        >
          {takeover.presented ? (
            <PresentedWindowResource intent={takeover.presented.intent} detail={takeover.presented.detail}
              elementRef={takeover.presentedElement} />
          ) : null}
          <SavedWindowSurface staging={takeover.assetStaging}>{content}</SavedWindowSurface>
          <WindowTakeoverControls workspaceLabel={workspace.activeWorkspace?.displayName} />
        </AppShell>
      </WindowTakeoverProvider>
    </>
  );
}

export default App;
