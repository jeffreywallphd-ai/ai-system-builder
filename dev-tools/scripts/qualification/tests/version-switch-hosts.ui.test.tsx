// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { readUiControlAttempt } from "../../../../modules/contracts/headless";
import { WindowTakeoverProvider, WindowTakeoverControls } from "../../../../modules/ui/shared/takeover/WindowTakeoverControls";
import { createWindowTakeoverController } from "../../../../modules/ui/shared/takeover/windowTakeoverController";
import { createWorkspaceId } from "../../../../modules/contracts/workspace";
import { AppShell as DesktopShell } from "../../../../apps/desktop/src/renderer/components/layout/AppShell";
import { ActiveWorkspaceProvider as DesktopProvider, WorkspaceGate as DesktopGate } from "../../../../apps/desktop/src/renderer/features/workspace";
import { desktopPageDefinitions } from "../../../../apps/desktop/src/renderer/routes/desktopPages";
import { AppShell as ManagedShell } from "../../../../apps/thin-client/src/components/layout/AppShell";
import { ActiveWorkspaceProvider as ManagedProvider, WorkspaceGate as ManagedGate } from "../../../../apps/thin-client/src/features/workspace";
import { thinClientPageDefinitions } from "../../../../apps/thin-client/src/routes/thinClientPages";
import { NotificationProvider } from "../../../../modules/ui/shared/notifications/NotificationProvider";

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

function selectVersion(label: "Classic" | "Redesigned") {
  const triggers = host.querySelectorAll<HTMLButtonElement>('header button[aria-label^="UI version,"]');
  expect(triggers).toHaveLength(1);
  const trigger = triggers[0]!;
  trigger.focus();
  act(() => trigger.click());
  const controls = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'));
  act(() => controls.find(item => item.textContent === label)!.click());
  expect(host.querySelector("main")?.dataset.uiVersion).toBe(label.toLowerCase());
  act(() => controls.find(item => item.textContent === "Done")!.click());
  expect(document.activeElement).toBe(trigger);
  expect(trigger.textContent).toBe(label);
}

describe.each(["Desktop", "Managed"] as const)("%s version control", clientName => {
  function setup(listWorkspaces = vi.fn(async (): Promise<readonly never[]> => []), unavailable = false) {
    const client = {
      listWorkspaces,
      readActiveWorkspaceSelection: vi.fn(async () => unavailable
        ? { workspaceId: createWorkspaceId("workspace.unavailable") }
        : {}),
      saveActiveWorkspaceSelection: vi.fn(async () => undefined),
      clearActiveWorkspaceSelection: vi.fn(async () => undefined),
      createWorkspace: vi.fn(async () => { throw new Error("unexpected creation"); }),
    };
    const navigate = vi.fn();
    const port = {
      accept: vi.fn(async () => undefined),
      ready: vi.fn(async () => undefined),
      revoke: vi.fn(async () => true),
    };
    const controller = createWindowTakeoverController({
      now: () => 0,
      readDraft: () => ({ status: "clean" }),
      port,
    });
    const control = { controller, registerDraft: () => () => {} };
    const show = async (page: "home" | "settings" | "systems") => {
      const Gate = clientName === "Desktop" ? DesktopGate : ManagedGate;
      const content = page === "systems"
        ? <Gate pageLabel="Systems"><p>Protected content</p></Gate>
        : <input aria-label="Draft" defaultValue="unsaved" />;
      await act(async () => root.render(
        <NotificationProvider>
          <WindowTakeoverProvider control={control}>
            {clientName === "Desktop" ? (
              <DesktopProvider client={client}>
                <DesktopShell activePage={page} pages={desktopPageDefinitions} onNavigate={navigate}>
                  {content}
                </DesktopShell>
              </DesktopProvider>
            ) : (
              <ManagedProvider client={client}>
                <ManagedShell activePage={page} pages={thinClientPageDefinitions} onNavigate={navigate}>
                  {content}
                  <WindowTakeoverControls workspaceLabel="Example" />
                </ManagedShell>
              </ManagedProvider>
            )}
          </WindowTakeoverProvider>
        </NotificationProvider>,
      ));
    };
    function unchanged() {
      expect(navigate).not.toHaveBeenCalled();
      expect(client.listWorkspaces).toHaveBeenCalledTimes(1);
      expect(client.readActiveWorkspaceSelection).toHaveBeenCalledTimes(1);
      expect(client.createWorkspace).not.toHaveBeenCalled();
      expect(client.saveActiveWorkspaceSelection).not.toHaveBeenCalled();
      expect(client.clearActiveWorkspaceSelection).not.toHaveBeenCalled();
    }
    return { show, unchanged, controller, port };
  }

  test("Light and Dark scope to Redesigned, leaving the current page and stored version in place", async () => {
    localStorage.setItem("ai-system-builder.ui.appearance", "light");
    const { show, unchanged } = setup();
    await show("settings");
    const shell = host.querySelector("main")!;
    const draft = host.querySelector('[aria-label="Draft"]')!;
    expect(shell.hasAttribute("data-ui-theme")).toBe(false);
    selectVersion("Redesigned");
    expect(shell.dataset.uiTheme).toBe("light");
    const trigger = host.querySelector<HTMLButtonElement>(".ui-shell__version")!;
    act(() => trigger.click());
    const button = (label: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'))
      .find(item => item.textContent === label)!;
    act(() => button("Dark").click());
    expect(shell.dataset.uiTheme).toBe("dark");
    expect(localStorage.getItem("ai-system-builder.ui.version")).toBe("redesigned");
    act(() => button("Done").click());
    selectVersion("Classic");
    expect(shell.hasAttribute("data-ui-theme")).toBe(false);
    expect(localStorage.getItem("ai-system-builder.ui.appearance")).toBe("dark");
    expect(host.querySelector('[aria-label="Draft"]')).toBe(draft);
    unchanged();
  });

  test("a real automation request dismisses the chooser until control returns", async () => {
    const { show, unchanged, controller, port } = setup();
    await show("home");
    const id = (index: number) => `e38b2781-e605-4de3-83e1-${String(index).padStart(12, "0")}`;
    const target = readUiControlAttempt({
      hostIncarnationId: id(1), windowId: id(2), uiIncarnationId: id(3),
      workspaceId: "example", requestId: id(4), attemptId: id(5),
    })!;
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label^="UI version,"]')!;
    const write = vi.spyOn(Storage.prototype, "setItem");
    const remove = vi.spyOn(Storage.prototype, "removeItem");
    trigger.focus();
    act(() => trigger.click());
    const chooser = document.querySelector(".ui-version-dialog")!;
    expect(chooser.isConnected).toBe(true);
    act(() => controller.update({
      target, status: "pending", agentSessionId: id(6), taskId: id(7), expiresAt: 1000,
    }));
    expect(controller.getSnapshot().status).toBe("pending");
    expect(chooser.isConnected).toBe(false);
    expect(trigger.disabled).toBe(true);
    act(() => trigger.click());
    expect(document.querySelector(".ui-version-dialog")).toBeNull();
    const decline = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'))
      .find(button => button.textContent === "Decline")!;
    expect(document.activeElement).toBe(decline);
    await act(async () => decline.click());
    expect(controller.getSnapshot().status).toBe("manual");
    expect(trigger.disabled).toBe(false);
    expect(port.accept).not.toHaveBeenCalled();
    expect(port.ready).not.toHaveBeenCalled();
    expect(port.revoke).toHaveBeenCalledWith(target);
    expect(write).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(document.querySelector(".ui-version-dialog")).toBeNull();
    selectVersion("Redesigned");
    unchanged();
  });

  test("Home and Settings can switch while collapsed without remounting the page", async () => {
    localStorage.setItem("ai-system-builder.ui.sidebar-collapsed", "true");
    const { show, unchanged } = setup();
    for (const page of ["home", "settings"] as const) {
      await show(page);
      expect(host.querySelector(".ui-shell--sidebar-collapsed")).toBeTruthy();
      const input = host.querySelector<HTMLInputElement>('[aria-label="Draft"]')!;
      input.value = "edited text";
      selectVersion("Redesigned");
      selectVersion("Classic");
      expect(host.querySelector('[aria-label="Draft"]')).toBe(input);
      expect(input.value).toBe("edited text");
      expect(localStorage.getItem("ai-system-builder.ui.sidebar-collapsed")).toBe("true");
      unchanged();
    }
  });

  test.each(["empty", "unavailable", "denied"])("workspace loading and %s gates retain access to recovery", async result => {
    let settle!: () => void;
    const pending = new Promise<readonly never[]>((resolve, reject) => {
      settle = () => result === "denied" ? reject(new Error("private refusal")) : resolve([]);
    });
    const { show, unchanged } = setup(vi.fn(() => pending), result === "unavailable");
    await show("systems");
    expect(host.querySelector('[aria-label="Workspace loading"]')).toBeTruthy();
    selectVersion("Redesigned");
    await act(async () => settle());
    expect(host.querySelector('[aria-label="Workspace required"]')).toBeTruthy();
    if (result === "denied") expect(host.querySelector('[role="alert"]')).toBeTruthy();
    if (result === "unavailable") expect(host.textContent).toContain("This workspace is unavailable.");
    selectVersion("Classic");
    expect(host.textContent).not.toContain("Protected content");
    expect(host.textContent).not.toContain("private refusal");
    unchanged();
  });
});
