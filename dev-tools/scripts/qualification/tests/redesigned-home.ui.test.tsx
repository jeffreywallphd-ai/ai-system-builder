// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { AppShell as DesktopShell } from "../../../../apps/desktop/src/renderer/components/layout/AppShell";
import { desktopPageDashboardSource } from "../../../../apps/desktop/src/renderer/features/page-dashboard/desktopPageDashboardSource";
import { ActiveWorkspaceProvider as DesktopProvider } from "../../../../apps/desktop/src/renderer/features/workspace";
import { HomePage as DesktopHome } from "../../../../apps/desktop/src/renderer/pages/HomePage";
import { desktopPageDefinitions } from "../../../../apps/desktop/src/renderer/routes/desktopPages";
import { AppShell as ManagedShell } from "../../../../apps/thin-client/src/components/layout/AppShell";
import { thinClientPageDashboardSource } from "../../../../apps/thin-client/src/features/page-dashboard/thinClientPageDashboardSource";
import { ActiveWorkspaceProvider as ManagedProvider } from "../../../../apps/thin-client/src/features/workspace";
import { HomePage as ManagedHome } from "../../../../apps/thin-client/src/pages/HomePage";
import { thinClientPageDefinitions } from "../../../../apps/thin-client/src/routes/thinClientPages";
import { createWorkspaceId, type WorkspaceSummary } from "../../../../modules/contracts/workspace";
import { SavedWindowSurface } from "../../../../modules/ui/shared/takeover/SavedWindowSurface";
import { NotificationProvider } from "../../../../modules/ui/shared/notifications/NotificationProvider";

const alpha = {
  id: createWorkspaceId("workspace.alpha"), displayName: "Example <b>project</b>",
  status: "active", createdAt: "2026-01-01T00:00:00Z",
} as const;
const beta = { ...alpha, id: createWorkspaceId("workspace.beta"), displayName: "Second project" };
const summary = (id: typeof alpha.id, count: number): WorkspaceSummary => ({
  schemaVersion: "workspace-summary-v1",
  workspaceId: id,
  page: "home",
  metrics: {
    systemsPublished: { status: "available", value: count },
    datasetsCreated: { status: "available", value: 0 },
    modelsTrained: { status: "unavailable" },
    customAssets: { status: "available", value: 12 },
  },
});

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe.each(["Desktop", "Managed"] as const)("%s Home", client => {
  const source = client === "Desktop" ? desktopPageDashboardSource : thinClientPageDashboardSource;
  const destinations = [
    "systems", "artifacts", "context", "assets", "models", "image-generation",
    ...(client === "Managed" ? ["security"] : []),
  ];

  function setup(selected = true) {
    const navigate = vi.fn();
    const read = vi.spyOn(source, "readWorkspaceSummary").mockResolvedValue(summary(alpha.id, 7));
    const workspace = {
      listWorkspaces: vi.fn(async () => [alpha, beta]),
      readActiveWorkspaceSelection: vi.fn(async () => selected ? { workspaceId: alpha.id } : {}),
      createWorkspace: vi.fn(async () => { throw new Error("unexpected creation"); }),
      saveActiveWorkspaceSelection: vi.fn(async () => undefined),
      clearActiveWorkspaceSelection: vi.fn(async () => undefined),
    };
    const render = () => act(async () => root.render(
      <NotificationProvider>
        {client === "Desktop" ? (
          <DesktopProvider client={workspace}>
            <DesktopShell activePage="home" pages={desktopPageDefinitions} onNavigate={navigate}>
              <SavedWindowSurface><DesktopHome onNavigate={navigate} /></SavedWindowSurface>
            </DesktopShell>
          </DesktopProvider>
        ) : (
          <ManagedProvider client={workspace}>
            <ManagedShell activePage="home" pages={thinClientPageDefinitions} onNavigate={navigate}>
              <SavedWindowSurface><ManagedHome onNavigate={navigate} /></SavedWindowSurface>
            </ManagedShell>
          </ManagedProvider>
        )}
      </NotificationProvider>,
    ));
    return { read, navigate, workspace, render };
  }

  function choose(label: string) {
    const button = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'))
      .find(item => item.textContent === label)!;
    act(() => button.click());
  }

  test("each original destination runs once per request while display changes keep the summary and draft", async () => {
    const { read, navigate, workspace, render } = setup();
    await render();
    const home = host.querySelector(".home-page")!;
    expect(home.querySelector("#home-title")?.textContent).toBe(alpha.displayName);
    expect(home.querySelector("#home-title b")).toBeNull();
    const counts = home.querySelector('[aria-label="Page summary"]')!;
    expect(Array.from(counts.querySelectorAll("dd"), node => node.textContent)).toEqual(["7", "0", "—", "12"]);
    expect(counts.querySelector('[role="status"]')?.textContent).toBe("Some summary counts are unavailable.");
    const cards = home.querySelectorAll(".home-area-card");
    expect(cards).toHaveLength(destinations.length);
    const create = home.querySelector<HTMLButtonElement>(".workspace-switcher__card-section--create button")!;
    act(() => create.click());
    const draft = home.querySelector<HTMLInputElement>('[name="workspaceName"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(draft, "Draft");
      draft.dispatchEvent(new Event("input", { bubbles: true }));
    });
    for (const appearance of ["Light", "Dark", "Classic"]) {
      const trigger = host.querySelector<HTMLButtonElement>(".ui-shell__version")!;
      act(() => trigger.click());
      choose(appearance === "Classic" ? "Classic" : "Redesigned");
      if (appearance !== "Classic") choose(appearance);
      choose("Done");
      expect(host.querySelector(".home-page")).toBe(home);
      expect(home.querySelector('[aria-label="Page summary"]')).toBe(counts);
      expect(home.querySelector('[name="workspaceName"]')).toBe(draft);
      expect(draft.value).toBe("Draft");
      expect(navigate).not.toHaveBeenCalled();
      for (const card of cards) {
        expect(card.querySelector("svg.home-card-illustration")?.getAttribute("aria-hidden")).toBe("true");
        act(() => card.querySelector("button")!.click());
      }
      expect(navigate.mock.calls).toEqual(destinations.map(key => [key]));
      navigate.mockClear();
    }
    expect(read.mock.calls).toEqual([[alpha.id, "home"]]);
    expect(workspace.createWorkspace).not.toHaveBeenCalled();
    expect(workspace.saveActiveWorkspaceSelection).not.toHaveBeenCalled();
    expect(workspace.clearActiveWorkspaceSelection).not.toHaveBeenCalled();
  });

  test("a pending summary cannot replace the next workspace after Change", async () => {
    const { read, render, workspace } = setup();
    let release!: (result: WorkspaceSummary) => void;
    read.mockImplementationOnce(() => new Promise<WorkspaceSummary>(resolve => { release = resolve; }))
      .mockResolvedValueOnce(summary(beta.id, 3));
    await render();
    const counts = host.querySelector('[aria-label="Page summary"]')!;
    expect(counts.getAttribute("aria-busy")).toBe("true");
    expect(counts.querySelector("dd")?.textContent).toBe("—");
    const selector = host.querySelector<HTMLSelectElement>('.home-page [aria-label="Select workspace"]')!;
    act(() => {
      selector.value = beta.id;
      selector.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(workspace.saveActiveWorkspaceSelection).not.toHaveBeenCalled();
    const change = selector.closest(".ui-cluster")!.querySelector("button")!;
    await act(async () => change.click());
    expect(read.mock.calls).toEqual([[alpha.id, "home"], [beta.id, "home"]]);
    expect(workspace.saveActiveWorkspaceSelection.mock.calls).toEqual([[beta.id]]);
    expect(host.querySelector("#home-title")?.textContent).toBe(beta.displayName);
    expect(counts.querySelector("dd")?.textContent).toBe("3");
    await act(async () => release(summary(alpha.id, 999)));
    expect(counts.querySelector("dd")?.textContent).toBe("3");
    expect(counts.textContent).not.toContain("999");
    expect(counts.getAttribute("aria-busy")).toBeNull();
  });

  test("a rejected summary keeps the current destinations and omits failure details", async () => {
    const { read, render } = setup();
    read.mockRejectedValue(new Error("private refusal"));
    await render();
    const summary = host.querySelector('[aria-label="Page summary"]')!;
    expect(summary.querySelector('[role="status"]')?.textContent?.trim()).toBe("Summary unavailable.");
    expect(Array.from(summary.querySelectorAll("dd"), node => node.textContent)).toEqual(["—", "—", "—", "—"]);
    expect(host.textContent).not.toContain("private refusal");
    expect(host.querySelectorAll(".home-area-card button")).toHaveLength(destinations.length);
  });

  test("without an active workspace the dashboard issues no request", async () => {
    const { read, navigate, render } = setup(false);
    await render();
    expect(read).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(host.querySelector('[aria-label="Page summary"]')).toBeNull();
    expect(host.querySelector('#home-title')?.textContent).toBe("Choose a Workspace");
  });
});
