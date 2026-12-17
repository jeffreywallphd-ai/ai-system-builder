import {act} from "react";
import {createRoot, type Root} from "react-dom/client";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {SettingsPage} from "../SettingsPage";
import {ASSISTANT_DEFAULT_MODEL_SETTING, ASSISTANT_SETTING_DEFINITIONS, ASSISTANT_PROVIDER_KEY_SETTINGS} from "../../../../../modules/contracts/settings";
import type {ApplicationSettingPrimitiveValue, ApplicationSettingValue} from "../../../../../modules/contracts/settings";
import type {ApplicationSettingsApiClient} from "../../features/settings/api/apiApplicationSettingsClient";
import {NotificationTestHarness, readNotificationMessages} from "../../../../../modules/ui/shared/notifications/tests/NotificationTestHarness";
import type {AssistantSettingsFocusRequest} from "../../../../../modules/ui/shared/settings/useAssistantSettingsFocus";

let client: ApplicationSettingsApiClient, root: Root | undefined, container: HTMLDivElement | undefined;
let previousAct: PropertyDescriptor | undefined;
const stored = new Map<string, ApplicationSettingPrimitiveValue>();
vi.mock("../../features/settings/api/apiApplicationSettingsClient", async original => ({
  ...await original<typeof import("../../features/settings/api/apiApplicationSettingsClient")>(), createApiApplicationSettingsClient: () => client,
}));
vi.mock("../../features/page-dashboard/ThinClientPageDashboard", () => ({ThinClientPageDashboard: () => null}));
beforeEach(() => {
  stored.clear();
  const definitions = [...ASSISTANT_SETTING_DEFINITIONS, {key: "huggingface.defaultNamespace", category: "huggingface" as const, label: "Namespace", valueKind: "string" as const}];
  const read = (): ApplicationSettingValue[] => definitions.map(definition => definition.valueKind === "secret"
    ? {key: definition.key, configured: stored.has(definition.key), masked: stored.has(definition.key), maskedValue: stored.has(definition.key) ? "********" : undefined}
    : {key: definition.key, configured: stored.has(definition.key), value: stored.get(definition.key)});
  client = {
    listDefinitions: vi.fn(async () => ({definitions})), readSettings: vi.fn(async () => ({values: read()})),
    updateSetting: vi.fn(async request => {stored.set(request.key, request.value); return {value: read().find(row => row.key === request.key)!};}),
    clearSetting: vi.fn(async request => {stored.delete(request.key); return {value: read().find(row => row.key === request.key)!};}),
    restartServer: vi.fn(async () => ({restartRequested: true})),
  };
});
afterEach(async () => {
  try {if (root) await act(async () => root!.unmount());}
  finally {
    container?.remove(); root = undefined; container = undefined; vi.restoreAllMocks();
    if (previousAct) Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", previousAct);
    else Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  }
});
async function mount(assistantSettingsFocus?: AssistantSettingsFocusRequest) {
  previousAct = Object.getOwnPropertyDescriptor(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {configurable: true, writable: true, value: true});
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  await act(async () => root!.render(<NotificationTestHarness><SettingsPage assistantSettingsFocus={assistantSettingsFocus}/></NotificationTestHarness>));
}
function labelInput<T extends HTMLInputElement | HTMLSelectElement>(text: string): T {
  const label = [...container!.querySelectorAll("label")].find(row => row.textContent?.trim() === text)!;
  expect(label).toBeDefined(); return container!.querySelector<T>(`[id="${label.htmlFor}"]`)!;
}
async function change(input: HTMLInputElement | HTMLSelectElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", {bubbles: true})); input.dispatchEvent(new Event("change", {bubbles: true}));
  });
}
function button(container: Element, text: string) {const found = [...container.querySelectorAll("button")].find(row => row.textContent?.trim() === text); expect(found).toBeDefined(); return found!;}

it("groups organization assistant settings, saves one exact default pair and clears through the supported API client", async () => {
  await mount();
  const section = container!.querySelector("#assistant-settings")!;
  expect(document.activeElement).not.toBe(section);
  expect(section.textContent).toContain("only to your organization");
  const provider = labelInput<HTMLSelectElement>("API provider"), model = labelInput<HTMLInputElement>("Model ID");
  expect(provider.value).toBe(""); expect(button(section, "Save assistant default").disabled).toBe(true);
  await change(provider, "anthropic"); await change(model, "synthetic-model");
  await act(async () => button(section, "Save assistant default").click());
  expect(client.updateSetting).toHaveBeenCalledWith({key: ASSISTANT_DEFAULT_MODEL_SETTING, value: {provider: "anthropic", modelId: "synthetic-model"}});
  const defaultSection = section.querySelector('[aria-label="Default assistant model"]')!;
  await act(async () => button(defaultSection, "Clear").click());
  expect(client.clearSetting).toHaveBeenCalledWith({key: ASSISTANT_DEFAULT_MODEL_SETTING});
  expect(provider.value).toBe(""); expect(model.value).toBe("");
  expect(labelInput<HTMLInputElement>("Namespace")).toBeDefined();
  expect(readNotificationMessages(container!)).toContain("Setting cleared.");
});

it("focuses the authorized assistant section after its settings arrive", async () => {
  const definitions = await client.listDefinitions();
  let publish!: (response: Awaited<ReturnType<ApplicationSettingsApiClient["listDefinitions"]>>) => void;
  vi.mocked(client.listDefinitions).mockImplementationOnce(() => new Promise(resolve => {publish = resolve;}));
  const focused = vi.fn();
  await mount({isCurrent: () => true, finish: focused});
  expect(container!.querySelector("#assistant-settings")).toBeNull();
  expect(focused).not.toHaveBeenCalled();
  await act(async () => {publish(definitions);});
  expect(document.activeElement).toBe(container!.querySelector("#assistant-settings"));
  expect(focused).toHaveBeenCalledOnce();
  expect(client.updateSetting).not.toHaveBeenCalled();
  expect(client.restartServer).not.toHaveBeenCalled();
});

it("does not focus another control if the assistant settings are unavailable", async () => {
  vi.mocked(client.listDefinitions).mockResolvedValue({definitions: []});
  vi.mocked(client.readSettings).mockResolvedValue({values: []});
  const focused = vi.fn();
  await mount({isCurrent: () => true, finish: focused});
  expect(container!.querySelector("#assistant-settings")).toBeNull();
  expect(focused).not.toHaveBeenCalled();
  expect(client.updateSetting).not.toHaveBeenCalled();
});

it("consumes a delayed setup action without taking focus if permission changes", async () => {
  const definitions = await client.listDefinitions();
  let publish!: (response: typeof definitions) => void;
  vi.mocked(client.listDefinitions).mockImplementationOnce(() => new Promise(resolve => {publish = resolve;}));
  let allowed = true;
  const finish = vi.fn();
  await mount({isCurrent: () => allowed, finish});
  // Use an outside focus target while the loading button is disabled.
  const other = document.createElement("button");
  document.body.appendChild(other);
  try {
    other.focus();
    allowed = false;
    await act(async () => {publish(definitions);});
    expect(finish).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(other);
    expect(container!.querySelector("#assistant-settings")).not.toBeNull();
  } finally {other.remove();}
});

it("uses password controls, clears successful secret drafts and never prefills a saved key", async () => {
  stored.set(ASSISTANT_PROVIDER_KEY_SETTINGS.openai, "synthetic-already-saved"); await mount();
  const input = labelInput<HTMLInputElement>("OpenAI API key");
  expect(input.type).toBe("password"); expect(input.value).toBe("");
  expect(container!.textContent).not.toContain("synthetic-already-saved");
  const row = container!.querySelector('[aria-label="OpenAI API key"]')!;
  await change(input, "synthetic-replacement"); await act(async () => button(row, "Save secret").click());
  expect(client.updateSetting).toHaveBeenCalledWith({key: ASSISTANT_PROVIDER_KEY_SETTINGS.openai, value: "synthetic-replacement"});
  expect(input.value).toBe(""); expect(row.textContent).toContain("********");
  await act(async () => button(row, "Clear").click());
  expect(client.clearSetting).toHaveBeenCalledWith({key: ASSISTANT_PROVIDER_KEY_SETTINGS.openai});
  expect(row.textContent).toContain("Not configured");
});
