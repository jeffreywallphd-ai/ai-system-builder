// @vitest-environment jsdom
import { act, useContext, useEffect, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { readUiControlAttempt } from "../../../../modules/contracts/headless";
import { WindowTakeoverProvider, WindowTakeoverControls } from "../../../../modules/ui/shared/takeover/WindowTakeoverControls";
import { createWindowTakeoverController } from "../../../../modules/ui/shared/takeover/windowTakeoverController";
import { InterfaceVersionContext } from "../../../../modules/ui/shared/components/InterfaceVersionControl";
import { ModalDialog } from "../../../../modules/ui/shared/components/ModalDialog";
import { SavedWindowSurface } from "../../../../modules/ui/shared/takeover/SavedWindowSurface";
import { createWorkspaceId } from "../../../../modules/contracts/workspace";
import { AppShell as DesktopShell } from "../../../../apps/desktop/src/renderer/components/layout/AppShell";
import { ActiveWorkspaceProvider as DesktopProvider, WorkspaceGate as DesktopGate, useActiveWorkspace as useDesktopWorkspace, type WorkspaceClient } from "../../../../apps/desktop/src/renderer/features/workspace";
import { desktopPageDefinitions } from "../../../../apps/desktop/src/renderer/routes/desktopPages";
import { AppShell as ManagedShell } from "../../../../apps/thin-client/src/components/layout/AppShell";
import { ActiveWorkspaceProvider as ManagedProvider, WorkspaceGate as ManagedGate, useActiveWorkspace as useManagedWorkspace } from "../../../../apps/thin-client/src/features/workspace";
import { thinClientPageDefinitions } from "../../../../apps/thin-client/src/routes/thinClientPages";
import { TabbedPanel } from "../../../../modules/ui/shared/components/TabbedPanel";
import { useTaskObservationManager } from "../../../../modules/ui/shared/notifications/TaskObservationProvider";
import { NotificationProvider, useNotificationCenter } from "../../../../modules/ui/shared/notifications/NotificationProvider";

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

function selectVersion(label: "Classic" | "Redesigned", appearance?: "Light" | "Dark") {
  const triggers = host.querySelectorAll<HTMLButtonElement>('header button[aria-label^="UI version,"]');
  expect(triggers).toHaveLength(1);
  const trigger = triggers[0]!;
  trigger.focus();
  act(() => trigger.click());
  const controls = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'));
  act(() => controls.find(item => item.textContent === label)!.click());
  expect(host.querySelector("main")?.dataset.uiVersion).toBe(label.toLowerCase());
  if (appearance) {
    const options = Array.from(document.querySelectorAll<HTMLButtonElement>('[aria-label="Appearance"] button'));
    act(() => options.find(item => item.textContent === appearance)!.click());
    expect(host.querySelector("main")?.dataset.uiTheme).toBe(appearance.toLowerCase());
  }
  act(() => controls.find(item => item.textContent === "Done")!.click());
  expect(document.activeElement).toBe(trigger);
  expect(trigger.textContent).toBe(label);
}

describe.each(["Desktop", "Managed"] as const)("%s version control", clientName => {
  function setup(
    listWorkspaces = vi.fn<WorkspaceClient["listWorkspaces"]>(async () => []),
    unavailable = false,
    activeId?: string,
  ) {
    const client = {
      listWorkspaces,
      readActiveWorkspaceSelection: vi.fn(async () => unavailable
        ? { workspaceId: createWorkspaceId("workspace.unavailable") }
        : activeId ? { workspaceId: createWorkspaceId(activeId) } : {}),
      saveActiveWorkspaceSelection: vi.fn<WorkspaceClient["saveActiveWorkspaceSelection"]>(async () => undefined),
      clearActiveWorkspaceSelection: vi.fn(async () => undefined),
      createWorkspace: vi.fn<WorkspaceClient["createWorkspace"]>(async () => { throw new Error("unexpected creation"); }),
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
    const show = async (page: "home" | "settings" | "systems", dialog = false, feature?: ReactNode) => {
      const Gate = clientName === "Desktop" ? DesktopGate : ManagedGate;
      const content = page === "systems"
        ? <Gate pageLabel="Systems">{feature ?? <p>Protected content</p>}</Gate>
        : <>
            <input aria-label="Draft" defaultValue="unsaved" />
            <ModalDialog open={dialog} title="Unsaved edits" onClose={() => {}}>
              <button type="button" data-modal-initial-focus="">Keep editing</button>
            </ModalDialog>
          </>;
      await act(async () => root.render(
        <NotificationProvider>
          <WindowTakeoverProvider control={control}>
            {clientName === "Desktop" ? (
              <DesktopProvider client={client}>
                <DesktopShell activePage={page} pages={desktopPageDefinitions} onNavigate={navigate}>
                  <SavedWindowSurface>{content}</SavedWindowSurface>
                </DesktopShell>
              </DesktopProvider>
            ) : (
              <ManagedProvider client={client}>
                <ManagedShell activePage={page} pages={thinClientPageDefinitions} onNavigate={navigate}>
                  <SavedWindowSurface>{content}</SavedWindowSurface>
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
    return { show, unchanged, controller, port, client, navigate };
  }

  test("separates page tools from the workspace without duplicating controls or navigation", async () => {
    const { show, navigate, unchanged } = setup();
    await show("home");
    const brand = host.querySelector<HTMLButtonElement>('[aria-label="Go to Home"]')!;
    const selector = host.querySelector<HTMLSelectElement>('header select[aria-label="Select current workspace"]')!;
    const switcher = host.querySelector<HTMLButtonElement>("header .ui-shell__version")!;
    const bell = host.querySelector<HTMLButtonElement>("#application-notification-bell")!;
    const settings = host.querySelector<HTMLButtonElement>('header [aria-label="Settings"]')!;
    const navigation = host.querySelector<HTMLElement>('[aria-label="Application areas"]')!;
    const entries = Array.from(navigation.querySelectorAll<HTMLButtonElement>(".ui-shell__sidebar-item"));
    const labels = ["Home", "Systems", "Models", "Image Generation",
      clientName === "Desktop" ? "Data" : "Artifacts", "Context", "Assets",
      ...(clientName === "Managed" ? ["Security"] : []), "Settings"];
    expect(entries.map(item => item.textContent)).toEqual(labels);
    expect(host.querySelector(".ui-shell__current-page")).toBeNull();

    for (const appearance of ["Light", "Dark"] as const) {
      selectVersion("Redesigned", appearance);
      const workspace = host.querySelector('[role="region"][aria-label="Brand and workspace"]')!;
      const tools = host.querySelector('[role="region"][aria-label="Page tools"]')!;
      expect(workspace.contains(brand) && workspace.contains(selector)).toBe(true);
      expect(tools.contains(brand) || tools.contains(selector)).toBe(false);
      expect(tools.contains(switcher) && tools.contains(bell) && tools.contains(settings)).toBe(true);
      expect(bell.compareDocumentPosition(settings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(tools.querySelector(".ui-shell__current-page")?.textContent).toBe("Home");
      expect(host.querySelectorAll('header [aria-label="Current workspace"]')).toHaveLength(1);
      expect(host.querySelectorAll("#application-notification-bell")).toHaveLength(1);
      expect(host.querySelectorAll('header [aria-label="Settings"]')).toHaveLength(1);
      expect(host.querySelector('[aria-label="Application areas"]')).toBe(navigation);
    }

    const menu = host.querySelector<HTMLDetailsElement>("header details")!;
    const trigger = menu.querySelector("summary")!;
    const key = (node: Element, key: string) =>
      act(() => { node.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
    trigger.focus();
    key(trigger, "Enter");
    expect(menu.open).toBe(true);
    expect(document.activeElement?.textContent).toBe("Home");
    key(document.activeElement!, "End");
    expect(document.activeElement?.getAttribute("role")).toBe("menuitem");
    key(document.activeElement!, "Escape");
    expect(document.activeElement).toBe(trigger);
    expect(menu.open).toBe(false);
    await show("settings");
    expect(host.querySelector(".ui-shell__current-page")?.textContent).toBe("Settings");
    expect(settings.getAttribute("aria-current")).toBe("page");
    unchanged();
    act(() => brand.click());
    expect(navigate.mock.calls).toEqual([["home"]]);
    selectVersion("Classic");
    expect(host.querySelector(".ui-shell__current-page")).toBeNull();
    expect(host.querySelector("header select")).toBe(selector);
    expect(host.querySelector(".ui-shell__version")).toBe(switcher);
  });

  test("tabs, selection, scroll, notifications and the existing task subscription survive switching", async () => {
    const workspace = {
      id: "workspace.sample", displayName: "Sample", status: "active", createdAt: "2026-01-01T00:00:00Z",
    } as const;
    const { show, unchanged } = setup(vi.fn(async () => [workspace]), false, workspace.id);
    const scope = { workspaceId: workspace.id, family: "context", requestId: "request.sample" };
    let finish!: () => void;
    const result = { activity: "terminal", value: { id: scope.requestId } } as const;
    const read = vi.fn(() => new Promise<typeof result>(resolve => { finish = () => resolve(result); }));
    const received = vi.fn();
    const subscribed = vi.fn();
    const tabChanged = vi.fn();
    function PendingTask() {
      const version = useContext(InterfaceVersionContext);
      const manager = useTaskObservationManager();
      const notifications = useNotificationCenter();
      useEffect(() => {
        subscribed(scope);
        return manager.subscribe(scope, read, received);
      }, [manager]);
      return <TabbedPanel onTabChange={tabChanged} tabs={[
        { id: "first", label: "First", content: "First" },
        { id: "details", label: "Details", content: <>
          <input aria-label="Draft title" data-version={version} defaultValue="Sample title" />
          <button type="button" onClick={() => notifications.publish({
            title: "Completed", message: "One earlier result.", tone: "success",
          })}>Show result</button>
        </> },
      ]} />;
    }
    await show("systems", false, <PendingTask />);
    const details = host.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1]!;
    act(() => details.click());
    const field = host.querySelector<HTMLInputElement>('[aria-label="Draft title"]')!;
    const panel = field.closest<HTMLElement>('[role="tabpanel"]')!;
    act(() => panel.querySelector("button")!.click());
    const notification = host.querySelector(".ui-notification__toast")!;
    expect(notification.textContent).toContain("One earlier result.");
    field.setSelectionRange(1, 5);
    panel.scrollTop = 40;
    expect(field.dataset.version).toBe("classic");
    const written = vi.spyOn(Storage.prototype, "setItem");
    const readPreference = vi.spyOn(Storage.prototype, "getItem");
    selectVersion("Redesigned", "Light");
    expect(field.dataset.version).toBe("redesigned");
    selectVersion("Classic");
    expect(field.dataset.version).toBe("classic");
    expect(readPreference).not.toHaveBeenCalledWith("ai-system-builder.ui.version");
    expect(readPreference).not.toHaveBeenCalledWith("ai-system-builder.ui.appearance");
    expect(written.mock.calls).toEqual([
      ["ai-system-builder.ui.version", "redesigned"],
      ["ai-system-builder.ui.appearance", "light"],
      ["ai-system-builder.ui.version", "classic"],
    ]);
    expect(details.getAttribute("aria-selected")).toBe("true");
    expect(tabChanged.mock.calls).toEqual([["details"]]);
    expect(host.querySelector('[aria-label="Draft title"]')).toBe(field);
    expect([field.selectionStart, field.selectionEnd, panel.scrollTop]).toEqual([1, 5, 40]);
    expect(host.querySelector(".ui-notification__toast")).toBe(notification);
    expect(subscribed.mock.calls).toEqual([[scope]]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(received).not.toHaveBeenCalled();
    await act(async () => finish());
    expect(received.mock.calls).toEqual([[result]]);
    expect(read).toHaveBeenCalledTimes(1);
    unchanged();

    // A later subscription belongs to its own explicitly opened page.
    await show("home");
    await show("systems", false, <PendingTask />);
    expect(read).toHaveBeenCalledTimes(2);
    selectVersion("Redesigned", "Dark");
    await show("home");
    await act(async () => finish());
    expect(received.mock.calls).toEqual([[result]]);
    expect(subscribed.mock.calls).toEqual([[scope], [scope]]);
    expect(read).toHaveBeenCalledTimes(2);
    unchanged();
  });

  test("a dirty workspace form, one pending submission, refusal and retry keep the same owner", async () => {
    const { show, client, navigate } = setup();
    let refuse!: () => void;
    client.createWorkspace.mockImplementationOnce(() => new Promise((_, reject) => {
      refuse = () => reject(new Error("private refusal"));
    }));
    await show("systems");
    const form = host.querySelector<HTMLFormElement>(".workspace-create-form")!;
    const name = form.querySelector<HTMLInputElement>('[name="workspaceName"]')!;
    const include = form.querySelector<HTMLInputElement>('[type="checkbox"]')!;
    const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
    act(() => submit.click());
    const validation = form.querySelector<HTMLElement>('[role="alert"]')!;
    expect(validation.textContent).toBe("Enter a workspace name.");
    selectVersion("Redesigned");
    selectVersion("Classic");
    expect(form.querySelector('[role="alert"]')).toBe(validation);
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(name.getAttribute("aria-describedby")).toBe(validation.id);
    expect(client.createWorkspace).not.toHaveBeenCalled();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Sample project");
      name.dispatchEvent(new Event("input", { bubbles: true }));
      include.click();
    });
    expect(validation.isConnected).toBe(false);
    expect(name.hasAttribute("aria-invalid")).toBe(false);

    selectVersion("Redesigned");
    expect(host.querySelector(".workspace-create-form")).toBe(form);
    expect(name.value).toBe("Sample project");
    expect(include.checked).toBe(false);
    expect(client.createWorkspace).not.toHaveBeenCalled();
    act(() => submit.click());
    selectVersion("Classic");
    expect(form.getAttribute("aria-busy")).toBe("true");
    expect(name.disabled && include.disabled && submit.disabled).toBe(true);
    act(() => submit.click());
    const request = { name: "Sample project", includeSystemFoundationAssets: false };
    expect(client.createWorkspace.mock.calls).toEqual([[request]]);
    await act(async () => refuse());
    selectVersion("Redesigned");
    expect(form.getAttribute("aria-busy")).toBe("false");
    expect(form.querySelector('[role="alert"]')?.textContent).toBe("Workspace could not be created.");
    expect(host.textContent).not.toContain("private refusal");
    expect(name.value).toBe(request.name);
    expect(include.checked).toBe(false);
    expect(client.listWorkspaces).toHaveBeenCalledTimes(1);
    expect(client.createWorkspace).toHaveBeenCalledTimes(1);
    expect(host.textContent).not.toContain("Protected content");

    const workspace = {
      id: "workspace.sample", displayName: request.name, status: "active", createdAt: "2026-01-01T00:00:00Z",
    } as const;
    client.createWorkspace.mockResolvedValueOnce(workspace);
    client.listWorkspaces.mockResolvedValueOnce([workspace]);
    await act(async () => submit.click());
    selectVersion("Classic");
    expect(client.createWorkspace.mock.calls).toEqual([[request], [request]]);
    expect(client.listWorkspaces).toHaveBeenCalledTimes(2);
    expect(client.readActiveWorkspaceSelection).toHaveBeenCalledTimes(1);
    expect(client.saveActiveWorkspaceSelection).not.toHaveBeenCalled();
    expect(client.clearActiveWorkspaceSelection).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Protected content");
  });

  test("an open feature dialog keeps focus until dismissed before the next switch", async () => {
    const { show, unchanged } = setup();
    await show("settings", true);
    const trigger = host.querySelector<HTMLButtonElement>(".ui-shell__version")!;
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(document.activeElement?.textContent).toBe("Keep editing");
    act(() => trigger.focus());
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(localStorage.getItem("ai-system-builder.ui.version")).toBeNull();
    expect(document.querySelector(".ui-version-dialog")).toBeNull();
    await show("settings");
    expect(dialog.isConnected).toBe(false);
    selectVersion("Redesigned");
    unchanged();
  });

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

  test.each(["Classic", "Light", "Dark"] as const)("automation dismisses the %s chooser until manual control returns", async mode => {
    const { show, unchanged, controller, port } = setup();
    await show("home");
    if (mode !== "Classic") selectVersion("Redesigned", mode);
    const tools = host.querySelector(".ui-shell__header-actions");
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
    expect(host.querySelector(".ui-shell__header-actions")).toBe(tools);
    expect(tools?.contains(trigger)).toBe(true);
    expect(host.querySelector("main")?.dataset.uiTheme).toBe(mode === "Classic" ? undefined : mode.toLowerCase());
    selectVersion(mode === "Classic" ? "Redesigned" : "Classic");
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
    expect(host.querySelector('[aria-label="Manual workspace"] .workspace-gate[aria-label="Workspace required"]')).toBeTruthy();
    if (result === "denied") expect(host.querySelector('[role="alert"]')).toBeTruthy();
    if (result === "unavailable") {
      expect(host.textContent).toContain("This workspace is unavailable.");
      expect(host.querySelectorAll(".workspace-switcher--header [role=alert]")).toHaveLength(1);
    }
    selectVersion("Classic");
    expect(host.textContent).not.toContain("Protected content");
    expect(host.textContent).not.toContain("private refusal");
    unchanged();
  });

  test("selection stays pending until Change succeeds and clearing retains the gate", async () => {
    const alpha = {
      id: "workspace.alpha", displayName: "Alpha", status: "active", createdAt: "2026-01-01T00:00:00Z",
    } as const;
    const beta = { ...alpha, id: "workspace.beta", displayName: "Beta" };
    const retired = { ...alpha, id: "workspace.former", displayName: "Former", status: "archived" } as const;
    const { client, show, navigate } = setup(vi.fn(async () => [alpha, beta, retired]), false, alpha.id);
    let release!: () => void;
    client.saveActiveWorkspaceSelection
      .mockRejectedValueOnce(new Error("private refusal"))
      .mockImplementationOnce(() => new Promise(resolve => { release = () => resolve(undefined); }));
    const useWorkspace = clientName === "Desktop" ? useDesktopWorkspace : useManagedWorkspace;
    let clear!: () => Promise<void>;
    function Selection() {
      const workspace = useWorkspace();
      clear = workspace.clearActiveWorkspace;
      return <output data-selection="">{workspace.activeWorkspace?.displayName}</output>;
    }
    await show("systems", false, <Selection />);
    selectVersion("Redesigned", "Light");
    const selector = host.querySelector<HTMLSelectElement>(".workspace-switcher__select")!;
    const change = host.querySelector<HTMLButtonElement>(".workspace-switcher__change")!;
    expect(change.disabled).toBe(true);
    expect(Array.from(selector.options, option => option.value)).toEqual(["", alpha.id, beta.id]);
    act(() => {
      selector.value = beta.id;
      selector.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(host.querySelector(".workspace-switcher__active")?.textContent).toContain("Alpha");
    expect(client.saveActiveWorkspaceSelection).not.toHaveBeenCalled();
    await act(async () => change.click());
    expect(host.textContent).toContain("Workspace selection could not be saved.");
    expect(host.textContent).not.toContain("private refusal");
    expect(host.querySelector("[data-selection]")?.textContent).toBe("Alpha");
    await act(async () => change.click());
    selectVersion("Classic");
    selectVersion("Redesigned", "Dark");
    expect(selector.value).toBe(beta.id);
    expect(host.querySelector("[data-selection]")?.textContent).toBe("Alpha");
    await act(async () => release());
    expect(host.querySelector("[data-selection]")?.textContent).toBe("Beta");
    expect(change.disabled).toBe(true);
    expect(host.querySelector(".workspace-switcher__active")).toBeNull();
    expect(client.saveActiveWorkspaceSelection.mock.calls).toEqual([[beta.id], [beta.id]]);
    await act(async () => clear());
    expect(client.clearActiveWorkspaceSelection).toHaveBeenCalledTimes(1);
    expect(host.querySelector("[data-selection]")).toBeNull();
    expect(host.querySelector(".workspace-gate")?.textContent).not.toContain("Former");
    const choose = host.querySelector<HTMLButtonElement>(".workspace-gate .ui-cluster button")!;
    await act(async () => choose.click());
    expect(client.saveActiveWorkspaceSelection.mock.calls).toEqual([[beta.id], [beta.id], [alpha.id]]);
    expect(host.querySelector("[data-selection]")?.textContent).toBe("Alpha");
    expect(navigate).not.toHaveBeenCalled();
  });

  test("workspace creation keeps validation, drafts, single submission and safe failure handling", async () => {
    const created = {
      id: "workspace.created", displayName: "New project", status: "active", createdAt: "2026-01-01T00:00:00Z",
    } as const;
    const list = vi.fn<WorkspaceClient["listWorkspaces"]>(async () => [created]).mockResolvedValueOnce([]);
    const { client, show } = setup(list);
    let refuse!: () => void;
    client.createWorkspace.mockImplementationOnce(() => new Promise((_resolve, reject) => {
      refuse = () => reject(new Error("private rejection"));
    })).mockResolvedValueOnce(created);
    await show("systems");
    selectVersion("Redesigned", "Dark");
    const form = host.querySelector<HTMLFormElement>(".workspace-create-form")!;
    const input = form.querySelector<HTMLInputElement>('[name="workspaceName"]')!;
    const include = form.querySelector<HTMLInputElement>('[type="checkbox"]')!;
    expect(include.checked).toBe(true);
    const submit = () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); };
    act(submit);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(input.getAttribute("aria-describedby")!)?.textContent).toBe("Enter a workspace name.");
    expect(client.createWorkspace).not.toHaveBeenCalled();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "  New project  ");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      include.click();
    });
    act(() => { submit(); submit(); });
    expect(form.getAttribute("aria-busy")).toBe("true");
    expect(input.disabled && include.disabled).toBe(true);
    const expected = { name: "New project", includeSystemFoundationAssets: false };
    expect(client.createWorkspace.mock.calls).toEqual([[expected]]);
    selectVersion("Classic");
    selectVersion("Redesigned", "Light");
    await act(async () => refuse());
    expect(host.querySelector(".workspace-create-form")).toBe(form);
    expect(form.textContent).toContain("Workspace could not be created.");
    expect(form.textContent).not.toContain("private rejection");
    expect(input.value).toBe("  New project  ");
    expect(input.disabled || include.checked).toBe(false);
    expect(host.textContent).not.toContain("Protected content");
    await act(async () => submit());
    expect(client.createWorkspace.mock.calls).toEqual([[expected], [expected]]);
    expect(client.listWorkspaces).toHaveBeenCalledTimes(2);
    expect(client.saveActiveWorkspaceSelection).not.toHaveBeenCalled();
    expect(host.querySelector(".workspace-gate")).toBeNull();
    expect(host.textContent).toContain("Protected content");
  });
});
