import { useId, useReducer, type ComponentType } from "react";
import { useWindowTakeover } from "../../../../../modules/ui/shared/takeover/WindowTakeoverContext";
import { SectionErrorState } from "../components/ui/SectionErrorState";
import type { AssistantSettingsFocusRequest } from "../../../../../modules/ui/shared/settings/useAssistantSettingsFocus";

import { recordRendererMemorySnapshot } from "../diagnostics/rendererMemoryDiagnostics";
import type { ActiveWorkspaceReadinessStatus } from "../features/workspace";
import type { DesktopPageKey } from "./desktopPages";

export interface WorkspaceScopedPageProps {
  readonly workspaceId: string;
  readonly workspaceName: string;
}

export interface ArtifactsLazyPageProps extends WorkspaceScopedPageProps {
  readonly refreshToken: number;
  readonly onUploaded: () => void;
  readonly initialSelectedStorageKey?: string;
  readonly onInitialSelectionHandled?: () => void;
  readonly onConvertToRag?: (artifactId: string) => void;
}

export interface ContextLazyPageProps extends WorkspaceScopedPageProps {
  readonly initialArtifactId?: string;
  readonly onInitialArtifactHandled?: () => void;
  readonly onViewSource?: (artifactId: string) => void;
}

export interface HomeLazyPageProps {
  readonly onNavigate: (nextPage: DesktopPageKey) => void;
}

export type DesktopLazyPagePropsByKey = {
  readonly home: HomeLazyPageProps;
  readonly artifacts: ArtifactsLazyPageProps;
  readonly context: ContextLazyPageProps;
  readonly assets: WorkspaceScopedPageProps;
  readonly models: WorkspaceScopedPageProps;
  readonly "image-generation": WorkspaceScopedPageProps;
  readonly settings: {readonly assistantSettingsFocus?: AssistantSettingsFocusRequest};
  readonly systems: WorkspaceScopedPageProps;
};

export type DesktopLazyPageDiagnosticContext = {
  readonly activePage: DesktopPageKey;
  readonly visibleActivePage?: DesktopPageKey;
  readonly workspaceStatus?: ActiveWorkspaceReadinessStatus;
  readonly routeRequiresWorkspace?: boolean;
};

export type DesktopLazyPageComponent<TKey extends DesktopPageKey> =
  ComponentType<
    DesktopLazyPagePropsByKey[TKey] & {
      readonly __lazyLoadContext?: DesktopLazyPageDiagnosticContext;
    }
  >;

export type DesktopLazyPageModule<TKey extends DesktopPageKey> = {
  readonly default: ComponentType<DesktopLazyPagePropsByKey[TKey]>;
};

export type DesktopLazyPageLoader<TKey extends DesktopPageKey> = () => Promise<
  DesktopLazyPageModule<TKey>
>;

export type DesktopLazyPageRegistry = {
  readonly [TKey in DesktopPageKey]: DesktopLazyPageComponent<TKey>;
};

function createLazyPageDiagnosticDetail(
  pageKey: DesktopPageKey,
  context?: DesktopLazyPageDiagnosticContext,
): Record<string, unknown> {
  return {
    activePage: context?.activePage ?? pageKey,
    visibleActivePage: context?.visibleActivePage,
    workspaceStatus: context?.workspaceStatus,
    routeRequiresWorkspace: context?.routeRequiresWorkspace,
  };
}

function PageLoadRecovery({ repeated, retry }: { repeated: boolean; retry: () => void }) {
  const { controller, state } = useWindowTakeover();
  const manual = state.status === "manual";
  const stillManual = () => manual && (!controller || controller.getSnapshot().status === "manual");
  const warning = useId();

  return (
    <section className="ui-stack ui-stack--sm" aria-label="Page recovery">
      <SectionErrorState
        title="Page could not load"
        message={manual ? "Try loading this page again." : "Return to manual control to retry."}
        onRetry={manual ? () => { if (stillManual()) retry(); } : undefined}
      />
      {manual && repeated && (
        <div className="ui-cluster">
          <p id={warning}>If retrying does not work, reload the app. Unsaved changes will be lost.</p>
          <button
            type="button"
            className="ui-button ui-button--outline"
            aria-describedby={warning}
            onClick={() => { if (stillManual()) window.location.reload(); }}
          >
            Reload app
          </button>
        </div>
      )}
    </section>
  );
}

function lazyDesktopPage<TKey extends DesktopPageKey>(
  pageKey: TKey,
  loadPage: DesktopLazyPageLoader<TKey>,
): DesktopLazyPageComponent<TKey> {
  let loadedPage: DesktopLazyPageModule<TKey> | undefined;
  let failures = 0;
  let failed = false;
  let loadPromise: Promise<void> | undefined;

  return function DesktopLazyPage(
    props: DesktopLazyPagePropsByKey[TKey] & {
      readonly __lazyLoadContext?: DesktopLazyPageDiagnosticContext;
    },
  ) {
    const [, retryPage] = useReducer((attempt: number) => attempt + 1, 0);
    if (failed) {
      return (
        <PageLoadRecovery
          repeated={failures > 1}
          retry={() => {
            if (!failed) return;
            failed = false;
            loadPromise = undefined;
            retryPage();
          }}
        />
      );
    }

    if (loadedPage) {
      const Page = loadedPage.default;
      const { __lazyLoadContext: _context, ...pageProps } = props;
      return <Page {...(pageProps as DesktopLazyPagePropsByKey[TKey])} />;
    }

    if (!loadPromise) {
      const context = props.__lazyLoadContext;
      recordRendererMemorySnapshot({
        milestone: "renderer.page.lazy-load.start",
        component: "desktop-renderer",
        detail: createLazyPageDiagnosticDetail(pageKey, context),
      });

      // Settle Suspense locally for a rejected page import. Keep errors from a
      // loaded page under the existing uncaught-error handling.
      loadPromise = (async () => {
        try {
          loadedPage = await loadPage();
        } catch {
          failed = true;
          failures += 1;
          recordRendererMemorySnapshot({
            milestone: "renderer.page.lazy-load.failed",
            component: "desktop-renderer",
            detail: { ...createLazyPageDiagnosticDetail(pageKey, context), error: "Page could not load" },
          });
          return;
        }
        recordRendererMemorySnapshot({
          milestone: "renderer.page.lazy-load.resolved",
          component: "desktop-renderer",
          detail: createLazyPageDiagnosticDetail(pageKey, context),
        });
      })();
    }

    throw loadPromise;
  };
}

export function createLazyDesktopPageRegistry(loaders: {
  readonly [TKey in DesktopPageKey]: DesktopLazyPageLoader<TKey>;
}): DesktopLazyPageRegistry {
  return {
    home: lazyDesktopPage("home", loaders.home),
    artifacts: lazyDesktopPage("artifacts", loaders.artifacts),
    context: lazyDesktopPage("context", loaders.context),
    assets: lazyDesktopPage("assets", loaders.assets),
    models: lazyDesktopPage("models", loaders.models),
    "image-generation": lazyDesktopPage(
      "image-generation",
      loaders["image-generation"],
    ),
    settings: lazyDesktopPage("settings", loaders.settings),
    systems: lazyDesktopPage("systems", loaders.systems),
  };
}

export const desktopLazyPages = createLazyDesktopPageRegistry({
  home: async () => {
    const module = await import("../pages/HomePage");
    return { default: module.HomePage };
  },
  artifacts: async () => {
    const module = await import("../pages/ArtifactsPage");
    return { default: module.ArtifactsPage };
  },
  assets: async () => {
    const module = await import("../pages/AssetLibraryPage");
    return { default: module.AssetLibraryPage };
  },
  models: async () => {
    const module = await import("../pages/ModelsPage");
    return { default: module.ModelsPage };
  },
  "image-generation": async () => {
    const module = await import("../pages/ImageGenerationPage");
    return { default: module.ImageGenerationPage };
  },
  settings: async () => {
    const module = await import("../pages/SettingsPage");
    return { default: module.SettingsPage };
  },
  systems: async () => {
    const module = await import("../pages/SystemBuilderPage");
    return { default: module.SystemBuilderPage };
  },
  context: async () => {
    const module = await import("../pages/ContextPage");
    return { default: module.ContextPage };
  },
});
