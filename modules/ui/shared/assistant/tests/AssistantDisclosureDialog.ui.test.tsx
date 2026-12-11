// @vitest-environment jsdom
import {act} from "react";
import {createRoot, type Root} from "react-dom/client";
import {afterEach, beforeEach, expect, test, vi} from "vitest";
import {AssistantDisclosureDialog, type AssistantDisclosureSelection} from "../AssistantDisclosureDialog";
import {FRONTIER_ASSISTANT_VERSION, type FrontierAssistantView} from "../../../../contracts/frontier-assistant";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import type {WorkspaceId} from "../../../../contracts/workspace";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, container: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-10T12:00:00Z"));
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => {await act(async () => root.unmount()); container.remove(); vi.useRealTimers();});
function fixture() {
  const host = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  if (!isHeadlessHostIncarnationId(host)) throw new Error("Invalid synthetic host.");
  const workspaceId = "workspace.fixture" as WorkspaceId;
  const view: FrontierAssistantView = {version: FRONTIER_ASSISTANT_VERSION, workspaceId, hostIncarnationId: host,
    sessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", provider: "openai", modelId: "gpt-4.1-mini", revision: 2,
    phase: "approval-required", turn: {turnId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", phase: "running"},
    approval: {fingerprint: "a".repeat(64), revision: 1, step: 2, inputKind: "tool-result", inputBytes: 128,
      permissions: {provider: "openai", modelId: "gpt-4.1-mini", workspaceId, messages: true,
        toolNames: ["aisb_list_systems", "aisb_run_step"], maximumProviderCalls: 4, maximumAllocatedOutputTokens: 4096,
        maximumInputBytes: 8192, maximumTurnDurationMs: 60000, expiresAt: Date.now() + 10000}}};
  const selection: AssistantDisclosureSelection = {hostIncarnationId: view.hostIncarnationId, sessionId: view.sessionId, approval: view.approval!};
  return {view, selection};
}
const button = (name: string) => Array.from(document.querySelectorAll("button")).find(item => item.textContent === name)!;

test("the original modal lists transfer facts and only explicit user choices produce decisions", async () => {
  const {view, selection} = fixture(), decide = vi.fn(), close = vi.fn();
  await act(async () => root.render(<AssistantDisclosureDialog view={view} selection={selection} workspaceName="Test workspace"
    busy={false} onClose={close} onDecision={decide}/>));
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("approved app results"); expect(dialog.textContent).toContain("OpenAI");
  for (const fact of ["gpt-4.1-mini", "128 bytes", "4,096", "8,192", "60 seconds", "list systems", "run step"])
    expect(dialog.textContent).toContain(fact);
  expect(decide).not.toHaveBeenCalled();
  await act(async () => button("Approve within these limits").click());
  expect(decide).toHaveBeenLastCalledWith(selection, {kind: "approve", mode: "whole-plan"});
  await act(async () => button("Approve this message only").click());
  expect(decide).toHaveBeenLastCalledWith(selection, {kind: "approve", mode: "each-change", step: 2});
  await act(async () => button("Do not send").click()); expect(decide).toHaveBeenLastCalledWith(selection, {kind: "deny"});
  await act(async () => button("Review later").click()); expect(close).toHaveBeenCalledOnce();
  expect(decide).toHaveBeenCalledTimes(3);
});

test("expired or replaced host requests disable approval without replay or automatic decisions", async () => {
  const {view, selection} = fixture(), decide = vi.fn();
  const render = async (current: FrontierAssistantView) => act(async () => root.render(<AssistantDisclosureDialog
    view={current} selection={selection} workspaceName="Workspace" busy={false} onClose={() => {}} onDecision={decide}/>));
  await render(view);
  await act(async () => vi.advanceTimersByTime(11000));
  expect(button("Approve within these limits").disabled).toBe(true);
  expect(document.body.textContent).toContain("This request expired");
  await act(async () => button("Approve within these limits").click()); expect(decide).not.toHaveBeenCalled();
  await render({...view, approval: {...view.approval!, fingerprint: "b".repeat(64)}});
  expect(button("Approve this message only").disabled).toBe(true);
  expect(document.body.textContent).toContain("This request changed"); expect(decide).not.toHaveBeenCalled();
});

test("untrusted labels stay text and recording a decision cannot be double-clicked", async () => {
  const {view, selection} = fixture(), decide = vi.fn();
  await act(async () => root.render(<AssistantDisclosureDialog view={view} selection={selection}
    workspaceName={'<img src=x onerror="alert(1)">'} busy={true} onClose={() => {}} onDecision={decide}/>));
  expect(document.querySelector("img")).toBeNull(); expect(document.body.textContent).toContain("<img src=x");
  expect(button("Approve within these limits").disabled).toBe(true);
  await act(async () => button("Approve within these limits").click()); expect(decide).not.toHaveBeenCalled();
  expect(button("Review later").disabled).toBe(false);
});
