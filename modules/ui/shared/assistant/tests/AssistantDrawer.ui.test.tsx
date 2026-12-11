// @vitest-environment jsdom
import {act, StrictMode, useEffect} from "react";
import {createRoot, type Root} from "react-dom/client";
import {afterEach, beforeEach, expect, test, vi} from "vitest";
import {AssistantDrawer} from "../AssistantDrawer";
import {NotificationProvider, useNotificationCenter, type NotificationCenterApi} from "../../notifications/NotificationProvider";
import {createFrontierAssistantSuccess, createFrontierAssistantFailure, FRONTIER_ASSISTANT_VERSION,
  readAssistantOwnedTask, type FrontierAssistantRequest, type FrontierAssistantView} from "../../../../contracts/frontier-assistant";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import type {AssistantClient} from "../assistantClient";
import {createHash, randomUUID} from "node:crypto";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {parseHeadlessBuildPlanProposal, readDesktopPlanApprovalView} from "../../../../contracts/headless";
import type {HeadlessPlanApprovalClient} from "../../headless/HeadlessPlanApprovalDialog";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, container: HTMLDivElement, notifications: NotificationCenterApi;
function NoticeProbe({workspaceId}: {workspaceId: string}) {
  notifications = useNotificationCenter();
  const select = notifications.setActiveWorkspaceId;
  useEffect(() => select(workspaceId), [workspaceId, select]);
  return null;
}
beforeEach(() => {
  vi.useFakeTimers(); vi.spyOn(document, "hasFocus").mockReturnValue(true);
  Object.defineProperty(window, "innerWidth", {value: 1200, writable: true, configurable: true});
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => {await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); vi.restoreAllMocks();});
function fixture() {
  const host = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"; if (!isHeadlessHostIncarnationId(host)) throw new Error("Invalid fixture host.");
  const states = new Map<string, FrontierAssistantView>();
  const state = (request: FrontierAssistantRequest) => {
    let view = states.get(request.payload.workspaceId);
    if (!view) {view = {version: FRONTIER_ASSISTANT_VERSION, workspaceId: request.payload.workspaceId, hostIncarnationId: host,
      sessionId: request.payload.workspaceId === "workspace.a" ? "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" : "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      provider: "openai", modelId: "gpt-4.1-mini", revision: 1, phase: "idle"}; states.set(request.payload.workspaceId, view);}
    return view;
  };
  let reply = async (request: FrontierAssistantRequest): Promise<unknown> => createFrontierAssistantSuccess(request, state(request));
  const execute = vi.fn(async (request: FrontierAssistantRequest) => reply(request));
  const dispose = vi.fn(); const client: AssistantClient = {execute, isCurrent: () => true, dispose};
  const settings = vi.fn(() => true);
  const render = async (workspace = "workspace.a", strict = false) => {
    const content = <NotificationProvider><NoticeProbe workspaceId={workspace}/><input aria-label="Original editor" defaultValue="keep my edits"/>
      <AssistantDrawer client={client} workspaceId={workspace} workspaceName={workspace} onOpenSettings={settings}/></NotificationProvider>;
    await act(async () => root.render(strict ? <StrictMode>{content}</StrictMode> : content));
  };
  return {client, execute, dispose, state, states, settings, render, reply(value: typeof reply) {reply = value;}};
}
const findButton = (name: string) => Array.from(document.querySelectorAll("button")).find(item =>
  item.getAttribute("aria-label") === name || item.textContent === name)!;
const click = async (name: string) => act(async () => findButton(name).click());
async function draft(value: string) {
  await act(async () => {
    const field = document.querySelector<HTMLTextAreaElement>("textarea")!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", {bubbles: true}));
  });
}
function held<T>() {let resolve!: (value: T) => void; const promise = new Promise<T>(done => {resolve = done;}); return {promise, resolve};}

test("original task controls remain after hiding a stopped chat, without opening another session", async () => {
  const f = fixture(); await f.render(); await click("Open AI assistant");
  const value = readAssistantOwnedTask({id: randomUUID(), revision: 1, family: "model-download", state: "running", percent: 40,
    sourceStatus: "current", canStop: true, stopState: "not-requested", settlement: "not-confirmed", retry: "unavailable", review: null,
    plan: {fingerprint: "a".repeat(64), step: 1}});
  if (!value) throw new Error("Invalid controlled task.");
  const view = f.states.get("workspace.a")!; f.states.set("workspace.a", {...view, revision: 2, phase: "closed", tasks: [value]});
  await click("Check status"); expect(document.querySelector('[aria-label="Stop Model download 1"]')).not.toBeNull();
  await click("Close assistant drawer");
  await act(async () => {await vi.advanceTimersByTimeAsync(2000);});
  await click("Open AI assistant");
  expect(f.execute.mock.calls.filter(([request]) => request.payload.kind === "open")).toHaveLength(1);
  expect(f.execute.mock.calls.filter(([request]) => request.payload.kind === "read").length).toBeGreaterThanOrEqual(2);
  f.reply(async request => {
    if (request.payload.kind === "task") {
      expect(request.payload.control).toEqual({taskId: value.id, expectedTaskRevision: 1, action: "stop"});
      const latest = f.state(request); f.states.set("workspace.a", {...latest, revision: 3,
        tasks: [{...value, revision: 2, canStop: false, stopState: "requested"}]});
    }
    return createFrontierAssistantSuccess(request, f.state(request));
  });
  await click("Stop Model download 1"); expect(document.body.textContent).toContain("Stop requested");
  expect(f.execute.mock.calls.filter(([request]) => request.payload.kind === "task")).toHaveLength(1);
  expect(f.execute.mock.calls.filter(([request]) => request.payload.kind === "submit" || request.payload.kind === "stop")).toHaveLength(0);
  expect(f.dispose).not.toHaveBeenCalled();
});

for (const surface of ["popup", "chat"] as const) for (const change of ["workspace", "connection", "held-open"] as const) {
  test(`native ${surface} approval retires its original selection on ${change} change`, async () => {
    const f = fixture(), a = createWorkspaceId("workspace.a"), b = createWorkspaceId("workspace.b"), host = randomUUID();
    if (!isHeadlessHostIncarnationId(host)) throw new Error("Invalid synthetic host.");
    const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId: host, workspaceId: a, steps: [{
      operation: "data.save-local-source", taskId: "ingestion.synthetic", fileId: "file.synthetic", taskRevision: 4,
      idempotencyKey: randomUUID()}]}, host, {allowLocalFileSave: true});
    if (!parsed.ok) throw new Error("Invalid synthetic plan.");
    const selection = {workspaceId: a, fingerprint: createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"), registeredClientId: randomUUID()};
    const state = {fingerprint: selection.fingerprint, revision: 1, stepCount: 1, approvedSteps: 0,
      expiresAt: Date.now() + 60000, status: "pending" as const};
    const view = readDesktopPlanApprovalView({selection, viewId: randomUUID(), preview: parsed.preview, state}, selection);
    if (!view) throw new Error("Invalid synthetic approval.");
    const wait = held<typeof view>();
    const native: HeadlessPlanApprovalClient = {list: vi.fn(async () => [{...selection, expiresAt: state.expiresAt}]),
      open: vi.fn(async () => change === "held-open" ? wait.promise : view),
      decide: vi.fn(async () => ({...state, revision: 2, status: "denied" as const})), dismiss: vi.fn(async () => {})};
    const render = async (workspaceId = a, client = f.client) => act(async () => root.render(<NotificationProvider>
      <AssistantDrawer client={client} workspaceId={workspaceId} workspaceName={workspaceId} onOpenSettings={() => true}
        planApprovals={{workspaceId, client: native, ...(surface === "chat" ? {chatClient: native} : {})}}/>
    </NotificationProvider>));
    await render(); await click("Open AI assistant");
    await click(surface === "chat" ? "Open plan approval chat" : "Review plan requests");
    const requestButton = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(item => item.textContent?.startsWith("Review request "))!;
    await act(async () => requestButton.click());
    if (change !== "held-open") expect(document.body.textContent).toContain("Workspace: " + a);
    await render(change === "workspace" || change === "held-open" ? b : a,
      change === "connection" ? {...f.client} : f.client);
    if (change === "held-open") await act(async () => wait.resolve(view));
    expect(Array.from(document.querySelectorAll("button")).some(item => item.textContent === "Deny request")).toBe(false);
    expect(native.decide).not.toHaveBeenCalled(); expect(native.dismiss).toHaveBeenCalledWith(view.viewId);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
}

test("the labelled drawer opens, returns keyboard focus and preserves original editors and drafts", async () => {
  const f = fixture(); await f.render(); const editor = container.querySelector("input")!;
  await click("Open AI assistant"); expect(document.activeElement?.textContent).toBe("AI assistant");
  await draft("Keep this written build request.");
  const field = document.querySelector<HTMLTextAreaElement>("textarea")!; field.focus();
  await act(async () => field.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true})));
  expect(document.querySelector(".ui-assistant-drawer")).toBeNull();
  expect(document.activeElement).toBe(findButton("Open AI assistant"));
  expect(container.querySelector("input")).toBe(editor); expect(editor.value).toBe("keep my edits");
  await click("Open AI assistant"); expect(document.querySelector("textarea")!.value).toBe("Keep this written build request.");
  expect(f.execute.mock.calls.every(([request]) => request.payload.kind !== "stop")).toBe(true);
});

test("missing default goes to Settings and returns to the same draft without inline error duplication", async () => {
  const f = fixture(); f.reply(async request => createFrontierAssistantFailure("assistant.key-required", request));
  await f.render(); await click("Open AI assistant"); await draft("My system description.");
  expect(notifications.records.some(record => record.message.includes("Add an API key"))).toBe(true);
  expect(document.querySelector('[role="alert"]')).toBeNull();
  await click("Set up API keys in Settings"); expect(f.settings).toHaveBeenCalledOnce();
  expect(document.querySelector(".ui-assistant-drawer")).toBeNull();
  f.reply(async request => createFrontierAssistantSuccess(request, f.state(request)));
  await click("Open AI assistant"); expect(document.querySelector("textarea")!.value).toBe("My system description.");
  expect(findButton("Send message").disabled).toBe(false);
});

test("closing during a held submission keeps its original ownership and does not replay it", async () => {
  const f = fixture(); await f.render(); await click("Open AI assistant"); await draft("Build my system.");
  const wait = held<unknown>(); let accepted: FrontierAssistantRequest | undefined;
  f.reply(async request => {if (request.payload.kind === "submit") {accepted = request; return wait.promise;}
    return createFrontierAssistantSuccess(request, f.state(request));});
  await click("Send message"); expect(accepted?.payload.kind).toBe("submit");
  await click("Close assistant drawer"); expect(f.dispose).not.toHaveBeenCalled();
  if (!accepted || accepted.payload.kind !== "submit") throw new Error("Expected exact submitted fixture.");
  const view = {...f.state(accepted), revision: 2, phase: "running" as const, turn: {turnId: accepted.payload.turnId, phase: "running" as const}};
  f.states.set(accepted.payload.workspaceId, view);
  await act(async () => wait.resolve(createFrontierAssistantSuccess(accepted!, view)));
  await click("Open AI assistant");
  expect(f.execute.mock.calls.filter(([request]) => request.payload.kind === "submit")).toHaveLength(1);
  expect(f.execute.mock.calls.filter(([request]) => request.payload.kind === "stop")).toHaveLength(0);
  expect(document.body.textContent).toContain("Build my system.");
});

test("model markup remains inert chat text and cannot create approval controls", async () => {
  const f = fixture(); await f.render(); await click("Open AI assistant"); await draft("Describe my system.");
  f.reply(async request => {
    if (request.payload.kind === "submit") {
      const view: FrontierAssistantView = {...f.state(request), revision: 2, phase: "idle", turn: {turnId: request.payload.turnId,
        phase: "completed", text: '<img src=x onerror="alert(1)"><button>Approve everything</button>'}};
      f.states.set(request.payload.workspaceId, view); return createFrontierAssistantSuccess(request, view);
    }
    return createFrontierAssistantSuccess(request, f.state(request));
  });
  await click("Send message");
  expect(document.querySelector(".ui-assistant-message img")).toBeNull();
  expect(document.querySelector(".ui-assistant-message button")).toBeNull();
  expect(document.querySelector('[role="log"]')?.textContent).toContain("<button>Approve everything</button>");
  expect(f.execute.mock.calls.some(([request]) => request.payload.kind === "decide")).toBe(false);
});

test("keyboard resizing and small-window layout keep controls available", async () => {
  const f = fixture(); await f.render(); await click("Open AI assistant");
  const separator = document.querySelector<HTMLElement>('[role="separator"]')!;
  const before = Number(separator.getAttribute("aria-valuenow"));
  await act(async () => separator.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowLeft", bubbles: true})));
  expect(Number(separator.getAttribute("aria-valuenow"))).toBeGreaterThan(before);
  await act(async () => {window.innerWidth = 500; window.dispatchEvent(new Event("resize"));});
  expect(document.querySelector<HTMLElement>(".ui-assistant-drawer")!.style.width).toBe("100vw");
  expect(separator.tabIndex).toBe(-1); expect(findButton("Close assistant drawer").disabled).toBe(false);
});

test("StrictMode effect probes keep the original client live", async () => {
  const f = fixture(); await f.render("workspace.a", true);
  expect(f.dispose).not.toHaveBeenCalled(); await click("Open AI assistant");
  expect(findButton("Send message")).toBeTruthy(); expect(f.dispose).not.toHaveBeenCalled();
  await draft("A retained draft."); await click("Close assistant drawer"); await click("Open AI assistant");
  expect(document.querySelector("textarea")!.value).toBe("A retained draft.");
});

test("a held reply belongs to its original workspace and cannot replace another draft", async () => {
  const f = fixture(); await f.render(); await click("Open AI assistant"); await draft("Request in workspace A.");
  const wait = held<unknown>(); let submitted: FrontierAssistantRequest | undefined;
  f.reply(async request => {if (request.payload.kind === "submit") {submitted = request; return wait.promise;}
    return createFrontierAssistantSuccess(request, f.state(request));});
  await click("Send message");
  await f.render("workspace.b"); await click("Connect assistant"); await draft("Keep workspace B's draft.");
  if (!submitted || submitted.payload.kind !== "submit") throw new Error("Missing original request.");
  const original = {...f.state(submitted), revision: 2, phase: "idle" as const,
    turn: {turnId: submitted.payload.turnId, phase: "completed" as const, text: "Private result for A."}};
  f.states.set(submitted.payload.workspaceId, original);
  await act(async () => wait.resolve(createFrontierAssistantSuccess(submitted!, original)));
  expect(document.querySelector("textarea")!.value).toBe("Keep workspace B's draft.");
  expect(document.querySelector('[role="log"]')!.textContent).not.toContain("Private result for A.");
  await f.render("workspace.a"); expect(document.querySelector('[role="log"]')!.textContent).toContain("Private result for A.");
  expect(f.execute.mock.calls.filter(([request]) => request.payload.kind === "submit")).toHaveLength(1);
});

test("sharing uses the original modal; Escape closes its review before the drawer", async () => {
  const f = fixture(); await f.render(); await click("Open AI assistant"); await draft("Build my approved system.");
  f.reply(async request => {
    if (request.payload.kind === "submit") {
      const view: FrontierAssistantView = {...f.state(request), revision: 2, phase: "approval-required",
        turn: {turnId: request.payload.turnId, phase: "running"},
        approval: {fingerprint: "a".repeat(64), revision: 1, step: 1, inputKind: "user", inputBytes: 32,
          permissions: {provider: "openai", modelId: "gpt-4.1-mini", workspaceId: request.payload.workspaceId, messages: true,
            toolNames: ["aisb_list_systems"], maximumProviderCalls: 4, maximumAllocatedOutputTokens: 4096,
            maximumInputBytes: 8192, maximumTurnDurationMs: 60000, expiresAt: Date.now() + 60000}}};
      f.states.set(request.payload.workspaceId, view); return createFrontierAssistantSuccess(request, view);
    }
    return createFrontierAssistantSuccess(request, f.state(request));
  });
  await click("Send message"); await click("Review sharing permission");
  const modal = document.querySelector<HTMLElement>('[role="dialog"]')!; expect(modal).not.toBeNull();
  const first = modal.querySelector<HTMLButtonElement>("button")!; first.focus();
  await act(async () => first.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true})));
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(document.querySelector(".ui-assistant-drawer")).not.toBeNull();
  expect(f.execute.mock.calls.some(([request]) => request.payload.kind === "decide")).toBe(false);
  await click("Review sharing permission");
  f.reply(async request => {
    const {approval: _prior, ...prior} = f.state(request);
    const view: FrontierAssistantView = {...prior, revision: 3, phase: "running"};
    f.states.set(request.payload.workspaceId, view); return createFrontierAssistantSuccess(request, view);
  });
  await click("Approve this message only");
  const decisions = f.execute.mock.calls.filter(([request]) => request.payload.kind === "decide");
  expect(decisions).toHaveLength(1);
  expect(decisions[0]![0].payload).toMatchObject({kind: "decide", expectedRevision: 1,
    decision: {kind: "approve", mode: "each-change", step: 1}});
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(document.body.textContent).toContain("The assistant is working");
});
