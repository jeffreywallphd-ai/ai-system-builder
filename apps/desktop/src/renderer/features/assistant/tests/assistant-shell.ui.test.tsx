// @vitest-environment jsdom
import {act, useEffect} from "react";
import {createRoot, type Root} from "react-dom/client";
import {afterEach, beforeEach, expect, test, vi} from "vitest";
import {AppShell} from "../../../components/layout/AppShell";
import {AssistantDrawer} from "../../../../../../../modules/ui/shared/assistant/AssistantDrawer";
import {NotificationProvider, useNotificationCenter} from "../../../../../../../modules/ui/shared/notifications/NotificationProvider";
import {createFrontierAssistantFailure} from "../../../../../../../modules/contracts/frontier-assistant";
import type {AssistantClient} from "../../../../../../../modules/ui/shared/assistant/assistantClient";

vi.mock("../../workspace", () => ({WorkspaceSwitcher: () => <button type="button">Choose workspace</button>}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, container: HTMLDivElement;
function Scope() {
  const select = useNotificationCenter().setActiveWorkspaceId;
  useEffect(() => select("workspace.a"), [select]);
  return null;
}
beforeEach(() => {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => {await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks();});

test("Desktop shell keeps its editor and bell/Settings order while the assistant uses the original notification system", async () => {
  const navigate = vi.fn();
  const client: AssistantClient = {isCurrent: () => true,
    execute: async request => createFrontierAssistantFailure("assistant.key-required", request)};
  await act(async () => root.render(<NotificationProvider><Scope/><AppShell pages={[]} onNavigate={navigate}
    assistantControls={<AssistantDrawer client={client} workspaceId="workspace.a" workspaceName="Test workspace"
      onOpenSettings={() => {navigate("settings"); return true;}}/>}>
    <input aria-label="Original editor" defaultValue="keep unsaved work"/>
  </AppShell></NotificationProvider>));
  const editor = container.querySelector<HTMLInputElement>('input[aria-label="Original editor"]')!;
  const assistant = container.querySelector<HTMLButtonElement>('button[aria-label="Open AI assistant"]')!;
  const bell = container.querySelector('#application-notification-bell')!;
  const settings = container.querySelector('button[aria-label="Settings"]')!;
  expect(assistant.compareDocumentPosition(bell) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(bell.compareDocumentPosition(settings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await act(async () => assistant.click());
  expect(container.querySelector('input[aria-label="Original editor"]')).toBe(editor);
  expect(editor.value).toBe("keep unsaved work");
  expect(document.querySelector('.ui-assistant-drawer [role="alert"]')).toBeNull();
  expect(document.body.textContent).toContain("Add an API key in Settings");
  const configure = Array.from(document.querySelectorAll("button")).find(item => item.textContent === "Set up API keys in Settings")!;
  await act(async () => configure.click());
  expect(navigate).toHaveBeenCalledWith("settings");
  expect(document.querySelector(".ui-assistant-drawer")).toBeNull();
  expect(container.querySelector('input[aria-label="Original editor"]')).toBe(editor);
});
