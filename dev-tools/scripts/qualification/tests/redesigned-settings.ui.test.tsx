// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { AppShell as DesktopShell } from "../../../../apps/desktop/src/renderer/components/layout/AppShell";
import { desktopPageDashboardSource } from "../../../../apps/desktop/src/renderer/features/page-dashboard/desktopPageDashboardSource";
import { ActiveWorkspaceProvider as DesktopProvider } from "../../../../apps/desktop/src/renderer/features/workspace";
import { SettingsPage as DesktopSettings } from "../../../../apps/desktop/src/renderer/pages/SettingsPage";
import { desktopPageDefinitions } from "../../../../apps/desktop/src/renderer/routes/desktopPages";
import { AppShell as ManagedShell } from "../../../../apps/thin-client/src/components/layout/AppShell";
import { thinClientPageDashboardSource } from "../../../../apps/thin-client/src/features/page-dashboard/thinClientPageDashboardSource";
import { ActiveWorkspaceProvider as ManagedProvider } from "../../../../apps/thin-client/src/features/workspace";
import { SettingsPage as ManagedSettings } from "../../../../apps/thin-client/src/pages/SettingsPage";
import { thinClientPageDefinitions } from "../../../../apps/thin-client/src/routes/thinClientPages";
import { SavedWindowSurface } from "../../../../modules/ui/shared/takeover/SavedWindowSurface";
import { NotificationProvider } from "../../../../modules/ui/shared/notifications/NotificationProvider";

import type { ApplicationSettingDefinition } from "../../../../modules/contracts/settings";

vi.mock("../../../../apps/desktop/src/renderer/features/settings/api/desktopApplicationSettingsClient", () => ({
  createDesktopApplicationSettingsClient: () => client,
}));
vi.mock("../../../../apps/thin-client/src/features/settings/api/apiApplicationSettingsClient", async original => ({
  ...await original<typeof import("../../../../apps/thin-client/src/features/settings/api/apiApplicationSettingsClient")>(),
  createApiApplicationSettingsClient: () => client,
}));

const key = "huggingface.token";
const definition: ApplicationSettingDefinition = {
  key, category: "huggingface", label: "Repository access", valueKind: "secret", sensitive: true,
};
const unsupported: ApplicationSettingDefinition = {
  key: "example.object", category: "huggingface", label: "Unsupported preference", valueKind: "object",
};

function fixture() {
  let configured = true;
  const value = () => ({ key, configured, masked: true, maskedValue: configured ? "********" : undefined });
  const relevant = (query?: { category?: string }) => !query?.category || query.category === definition.category;
  return {
    listDefinitions: vi.fn(async (q?: { category?: string }) => ({ definitions: relevant(q) ? [definition, unsupported] : [] })),
    readSettings: vi.fn(async (q?: { category?: string }) => ({ values: relevant(q) ? [value()] : [] })),
    updateSetting: vi.fn(async () => {
      configured = true;
      return { value: value() };
    }),
    clearSetting: vi.fn(async () => {
      configured = false;
      return { value: value() };
    }),
    selectFolder: vi.fn(),
    restartServer: vi.fn(),
  };
}

let client: ReturnType<typeof fixture>;
let root: Root;
let host: HTMLElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  client = fixture();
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

describe.each(["Desktop", "Managed"] as const)("%s settings appearance", platform => {
  const source = platform === "Desktop" ? desktopPageDashboardSource : thinClientPageDashboardSource;
  async function mount() {
    const defaults = vi.spyOn(source, "readSettingsDefaults").mockResolvedValue({
      runtimeDevice: "cpu", globalModel: "None configured",
    });
    const workspace = {
      listWorkspaces: vi.fn(async () => []),
      readActiveWorkspaceSelection: vi.fn(async () => ({})),
      createWorkspace: vi.fn(async () => { throw new Error("unexpected creation"); }),
      saveActiveWorkspaceSelection: vi.fn(async () => undefined),
      clearActiveWorkspaceSelection: vi.fn(async () => undefined),
    };
    const navigate = vi.fn();
    await act(async () => root.render(
      <NotificationProvider>
        {platform === "Desktop" ? (
          <DesktopProvider client={workspace}>
            <DesktopShell activePage="settings" pages={desktopPageDefinitions} onNavigate={navigate}>
              <SavedWindowSurface><DesktopSettings /></SavedWindowSurface>
            </DesktopShell>
          </DesktopProvider>
        ) : (
          <ManagedProvider client={workspace}>
            <ManagedShell activePage="settings" pages={thinClientPageDefinitions} onNavigate={navigate}>
              <SavedWindowSurface><ManagedSettings /></SavedWindowSurface>
            </ManagedShell>
          </ManagedProvider>
        )}
      </NotificationProvider>,
    ));
    return { navigate, defaults };
  }

  function switchTo(appearance: "Light" | "Dark" | "Classic") {
    const trigger = host.querySelector<HTMLButtonElement>(".ui-shell__version")!;
    const choose = (label: string) => {
      const button = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'))
        .find(node => node.textContent === label)!;
      act(() => button.click());
    };
    act(() => trigger.click());
    choose(appearance === "Classic" ? "Classic" : "Redesigned");
    if (appearance !== "Classic") choose(appearance);
    choose("Done");
  }

  test("masked values and drafts retain their original owners without passive changes", async () => {
    const { navigate, defaults } = await mount();
    const initial = platform === "Desktop" ? 3 : 1;
    const page = host.querySelector(".settings-page")!;
    const input = page.querySelector<HTMLInputElement>('[data-testid="secret-input"]')!;
    const save = page.querySelector<HTMLButtonElement>('[data-testid="secret-save"]')!;
    const clear = page.querySelector<HTMLButtonElement>('[data-testid="secret-clear"]')!;
    expect(input.type).toBe("password");
    expect(input.value).toBe("");
    expect(save.disabled).toBe(true);
    expect(clear.disabled).toBe(false);
    expect(page.textContent).toContain("********");
    const draft = "renderer-only example";
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, draft);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const writes = vi.spyOn(Storage.prototype, "setItem");
    for (const mode of ["Light", "Dark", "Classic"] as const) {
      switchTo(mode);
      expect(host.querySelector(".settings-page")).toBe(page);
      expect(page.querySelector('[data-testid="secret-input"]')).toBe(input);
      expect(input.type).toBe("password");
      expect(input.value === draft).toBe(true);
      expect(page.textContent?.includes(draft)).toBe(false);
      expect(save.disabled).toBe(false);
    }
    expect(writes.mock.calls.some(([, value]) => value.includes(draft))).toBe(false);
    expect(defaults).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
    expect(client.listDefinitions).toHaveBeenCalledTimes(initial);
    expect(client.readSettings).toHaveBeenCalledTimes(initial);
    expect(client.clearSetting).not.toHaveBeenCalled();
    expect(client.updateSetting).not.toHaveBeenCalled();
    expect(client.restartServer).not.toHaveBeenCalled();
    expect(client.selectFolder).not.toHaveBeenCalled();
    switchTo("Light");
    expect(page.textContent).toContain("Object setting UI is not yet supported for this key.");
    expect(page.querySelector('[data-testid="setting-example.object-save"]')).toBeNull();

    client.updateSetting.mockRejectedValueOnce(Object.assign(new Error("private refusal"), {
      status: 403, code: "security.forbidden",
    }));
    await act(async () => save.click());
    expect(client.updateSetting).toHaveBeenCalledTimes(1);
    expect(client.readSettings).toHaveBeenCalledTimes(initial);
    expect(input.value === draft).toBe(true);
    expect(save.disabled).toBe(false);
    expect(document.body.textContent?.includes(draft)).toBe(false);
    expect(document.body.textContent).not.toContain("private refusal");
    expect(document.body.textContent).toContain(platform === "Desktop"
      ? "Could not save setting. Try again."
      : "This paired device does not have permission for this action.");
    expect(document.body.textContent).not.toContain("Setting saved.");
    switchTo("Dark");
    await act(async () => save.click());
    expect(client.updateSetting).toHaveBeenCalledTimes(2);
    expect(input.value).toBe("");
    expect(client.readSettings).toHaveBeenCalledTimes(initial + 1);
    await act(async () => clear.click());
    expect(client.clearSetting).toHaveBeenCalledTimes(1);
    expect(clear.disabled).toBe(true);
    expect(client.readSettings).toHaveBeenCalledTimes(initial + 2);
    expect(client.restartServer).not.toHaveBeenCalled();
  });
});
