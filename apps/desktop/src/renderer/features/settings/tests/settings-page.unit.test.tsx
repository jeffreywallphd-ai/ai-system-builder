import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

import { SettingsPage } from "../../../pages/SettingsPage";
import type { DesktopApplicationSettingsClient } from "../api/desktopApplicationSettingsClient";
import type { ApplicationSettingDefinition, ApplicationSettingValue } from "../../../../../../../modules/contracts/settings";
import { readUiControlAttempt, type UiControlRequestView } from "../../../../../../../modules/contracts/headless";
import { createWorkspaceId } from "../../../../../../../modules/contracts/workspace";
import { NotificationProvider } from "../../../../../../../modules/ui/shared";
import { ActiveWorkspaceProvider, type WorkspaceClient } from "../../workspace";
import { createLazyDesktopPageRegistry, type DesktopLazyPageModule } from "../../../routes/lazyDesktopPages";

const definitions: ApplicationSettingDefinition[] = [
  { key: "huggingface.token", category: "huggingface", label: "HF token", valueKind: "secret", sensitive: true },
  { key: "huggingface.defaultNamespace", category: "huggingface", label: "Namespace", valueKind: "string" },
  { key: "models.default", category: "models", label: "Global model", valueKind: "object" },
  { key: "runtime.python.defaultDevice", category: "runtime", label: "Device", valueKind: "select", options: [{ value: "auto" }, { value: "cpu" }] },
  { key: "features.datasetPreparation.qaGeneration.default", category: "datasetPreparation", label: "DP QA default", valueKind: "object" },
];

const values: ApplicationSettingValue[] = [
  { key: "huggingface.token", configured: true, masked: true, maskedValue: "********" },
  { key: "huggingface.defaultNamespace", configured: true, value: "openai" },
  { key: "models.default", configured: true, value: { provider: "transformers", modelId: "google/flan-t5-base", inferenceMode: "text2text" } },
  { key: "runtime.python.defaultDevice", configured: true, value: "auto" },
  { key: "features.datasetPreparation.qaGeneration.default", configured: false },
];

let container: HTMLDivElement | undefined;
let root: Root | undefined;
let listDefinitions: ReturnType<typeof vi.fn<DesktopApplicationSettingsClient["listDefinitions"]>>;
let readSettings: ReturnType<typeof vi.fn<DesktopApplicationSettingsClient["readSettings"]>>;
let updateSetting: ReturnType<typeof vi.fn<DesktopApplicationSettingsClient["updateSetting"]>>;
let clearSetting: ReturnType<typeof vi.fn<DesktopApplicationSettingsClient["clearSetting"]>>;
let resolveModelDefault: ReturnType<typeof vi.fn<DesktopApplicationSettingsClient["resolveModelDefault"]>>;
let selectFolder: ReturnType<typeof vi.fn<DesktopApplicationSettingsClient["selectFolder"]>>;

vi.mock("../api/desktopApplicationSettingsClient", () => ({
  createDesktopApplicationSettingsClient: () => mockClient,
}));

const mockClient: DesktopApplicationSettingsClient = {
  listDefinitions: (...args) => listDefinitions(...args),
  readSettings: (...args) => readSettings(...args),
  updateSetting: (...args) => updateSetting(...args),
  clearSetting: (...args) => clearSetting(...args),
  resolveModelDefault: (...args) => resolveModelDefault(...args),
  selectFolder: (...args) => selectFolder(...args),
};

beforeEach(() => {
  listDefinitions = vi.fn<DesktopApplicationSettingsClient["listDefinitions"]>().mockResolvedValue({ definitions });
  readSettings = vi.fn<DesktopApplicationSettingsClient["readSettings"]>().mockResolvedValue({ values });
  updateSetting = vi.fn<DesktopApplicationSettingsClient["updateSetting"]>().mockResolvedValue({ value: { key: "x", configured: true } });
  clearSetting = vi.fn<DesktopApplicationSettingsClient["clearSetting"]>().mockResolvedValue({ value: { key: "x", configured: false } });
  resolveModelDefault = vi.fn<DesktopApplicationSettingsClient["resolveModelDefault"]>().mockResolvedValue({ resolved: { provider: "transformers", modelId: "google/flan-t5-base", inferenceMode: "text2text", source: "global" } });
  selectFolder = vi.fn<DesktopApplicationSettingsClient["selectFolder"]>().mockResolvedValue({ canceled: true });
});

afterEach(async () => {
  if (root) {
    await act(async () => root?.unmount());
  }
  container?.remove();
  container = undefined;
  root = undefined;
});

function setNativeValue(element: HTMLInputElement | HTMLSelectElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value");
  descriptor?.set?.call(element, value);
}

describe("SettingsPage", () => {
  it("renders grouped settings sections", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root?.render(<SettingsPage />));

    expect(container.textContent).toContain("Hugging Face");
    expect(container.textContent).toContain("AI assistant");
    expect(container.querySelector("#assistant-settings")).not.toBeNull();
    expect(document.activeElement).not.toBe(container.querySelector("#assistant-settings"));
    expect(container.textContent).toContain("Models");
    expect(container.textContent).toContain("Runtime");
    expect(container.textContent).toContain("Publishing");
    expect(container.textContent).toContain("Software status");
  });

  it("focuses the existing assistant section for an explicit setup handoff", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const focused = vi.fn();
    await act(async () => root?.render(<SettingsPage assistantSettingsFocus={{isCurrent: () => true, finish: focused}} />));
    const section = container.querySelector("#assistant-settings");
    expect(document.activeElement).toBe(section);
    expect(focused).toHaveBeenCalledOnce();
    expect(updateSetting).not.toHaveBeenCalled();
    expect(clearSetting).not.toHaveBeenCalled();
  });

  it("keeps takeover consent focus when Settings mounts after the assistant's click", async () => {
    const originalBridge = window.desktopApi;
    const originalHidden = Object.getOwnPropertyDescriptor(document, "hidden");
    let request: UiControlRequestView | undefined;
    window.desktopApi = {memoryDiagnosticsEnabled: false,
      readWindowTakeover: async () => ({status: "ready", ...(request ? {request} : {})}),
      revokeWindowTakeover: async () => true} as Window["desktopApi"];
    Object.defineProperty(document, "hidden", {configurable: true, value: false});
    try {
      const { WorkspaceAwareDesktopApp } = await import("../../../App");
      let loadSettings!: (page: DesktopLazyPageModule<"settings">) => void;
      const pending = new Promise<DesktopLazyPageModule<"settings">>(resolve => {loadSettings = resolve;});
      const blank = async () => ({default: () => null});
      const pages = createLazyDesktopPageRegistry({home: blank, artifacts: blank, context: blank, assets: blank,
        models: blank, "image-generation": blank, systems: blank, settings: () => pending});
      const workspaceId = createWorkspaceId("workspace.settings-handoff");
      const client: WorkspaceClient = {listWorkspaces: async () => [{id: workspaceId, displayName: "Fixture workspace",
        status: "active", createdAt: "2026-12-17T00:00:00Z"}], readActiveWorkspaceSelection: async () => ({workspaceId}),
        saveActiveWorkspaceSelection: async () => {}, clearActiveWorkspaceSelection: async () => {}, createWorkspace: async () => {throw Error("Unused fixture operation.");}};
      container = document.createElement("div");
      document.body.appendChild(container);
      root = createRoot(container);
      await act(async () => root?.render(<ActiveWorkspaceProvider client={client}><NotificationProvider>
        <WorkspaceAwareDesktopApp lazyPages={pages} />
      </NotificationProvider></ActiveWorkspaceProvider>));
      await act(async () => container?.querySelector<HTMLButtonElement>('[aria-label="Open AI assistant"]')?.click());
      const setup = [...document.querySelectorAll("button")].find(button => button.textContent === "Set up API keys in Settings")!;
      expect(setup).toBeDefined();
      await act(async () => setup.click());
      expect(container.querySelector("#assistant-settings")).toBeNull();

      const target = readUiControlAttempt({hostIncarnationId: randomUUID(), windowId: randomUUID(), uiIncarnationId: randomUUID(),
        workspaceId, requestId: randomUUID(), attemptId: randomUUID()})!;
      expect(target).toBeDefined();
      request = {target, status: "pending", agentSessionId: randomUUID(), taskId: randomUUID(), expiresAt: Math.ceil(performance.now() + 5000)};
      await act(async () => {document.dispatchEvent(new Event("visibilitychange"));});
      const dialog = document.querySelector('[aria-modal="true"]')!;
      expect(dialog).not.toBeNull();
      expect(dialog.contains(document.activeElement)).toBe(true);

      await act(async () => loadSettings({default: SettingsPage}));
      expect(container.querySelector("#assistant-settings")).not.toBeNull();
      expect(dialog.contains(document.activeElement)).toBe(true);
      request = undefined;
      await act(async () => {document.dispatchEvent(new Event("visibilitychange"));});
      expect(document.activeElement).not.toBe(container.querySelector("#assistant-settings"));
      expect(updateSetting).not.toHaveBeenCalled();
    } finally {
      if (root) await act(async () => root?.unmount());
      root = undefined;
      window.desktopApi = originalBridge;
      if (originalHidden) Object.defineProperty(document, "hidden", originalHidden);
      else Reflect.deleteProperty(document, "hidden");
    }
  });

  it("updates non-secret and masks secret set/clear", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root?.render(<SettingsPage />));

    const input = container.querySelector('[data-testid="setting-huggingface.defaultNamespace-input"]') as HTMLInputElement;
    await act(async () => {
      setNativeValue(input, "acme");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      (container?.querySelector('[data-testid="setting-huggingface.defaultNamespace-save"]') as HTMLButtonElement).click();
    });

    const secretInput = container.querySelector('[data-testid="secret-input"]') as HTMLInputElement;
    await act(async () => {
      setNativeValue(secretInput, "hf_secret_value");
      secretInput.dispatchEvent(new Event("input", { bubbles: true }));
      (container?.querySelector('[data-testid="secret-save"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container?.querySelector('[data-testid="secret-clear"]') as HTMLButtonElement).click();
    });

    expect(updateSetting).toHaveBeenCalledWith({ key: "huggingface.defaultNamespace", value: "acme" });
    expect(updateSetting).toHaveBeenCalledWith({ key: "huggingface.token", value: "hf_secret_value" });
    expect(clearSetting).toHaveBeenCalledWith({ key: "huggingface.token" });
    expect(container.textContent).toContain("********");
    expect(container.textContent).not.toContain("hf_secret_value");
  });
});

