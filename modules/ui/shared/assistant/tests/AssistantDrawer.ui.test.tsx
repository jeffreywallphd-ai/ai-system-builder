// @vitest-environment jsdom
import {act, StrictMode, useEffect} from "react";
import {createRoot, type Root} from "react-dom/client";
import {afterEach, beforeEach, expect, test, vi} from "vitest";
import {AssistantDrawer, type AssistantDrawerProps} from "../AssistantDrawer";
import {NotificationProvider, useNotificationCenter, type NotificationCenterApi} from "../../notifications/NotificationProvider";
import {createFrontierAssistantSuccess, createFrontierAssistantFailure, createFrontierAssistantRequest, FRONTIER_ASSISTANT_VERSION,
  readAssistantOwnedTask, type FrontierAssistantRequest, type FrontierAssistantView} from "../../../../contracts/frontier-assistant";
import {isHeadlessHostIncarnationId, HEADLESS_USER_INPUT_VERSION, type HeadlessUserInputQuestion} from "../../../../contracts/headless";
import type {AssistantClient} from "../assistantClient";
import type {ConnectedQuestionClient} from "../connectedQuestionClient";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_EXTERNAL_USER_INPUT_OPERATION, type HeadlessAppUserInputResult,
  type HeadlessUserInputAnswer, type HeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createHash, randomUUID} from "node:crypto";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {parseHeadlessBuildPlanProposal, readDesktopPlanApprovalView} from "../../../../contracts/headless";
import {HeadlessPlanApprovalDialog, type HeadlessPlanApprovalClient, type HeadlessPlanApprovalReference} from "../../headless/HeadlessPlanApprovalDialog";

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
  const render = async (workspace = "workspace.a", strict = false,
    permissions: Pick<AssistantDrawerProps, "planApprovals" | "planControls"> = {}) => {
    const content = <NotificationProvider><NoticeProbe workspaceId={workspace}/><input aria-label="Original editor" defaultValue="keep my edits"/>
      <AssistantDrawer client={client} workspaceId={workspace} workspaceName={workspace} onOpenSettings={settings} {...permissions}/></NotificationProvider>;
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

function connectedQuestionFixture() {
  const workspaceId = createWorkspaceId("workspace.a"), hostIncarnationId = randomUUID() as HeadlessHostIncarnationId;
  const question: Extract<HeadlessUserInputQuestion, {kind: "form"}> = {version: HEADLESS_USER_INPUT_VERSION,
    target: {hostIncarnationId, workspaceId, clientId: randomUUID(), sessionId: randomUUID(), turnId: randomUUID(), requestId: randomUUID(), revision: 1},
    kind: "form", purpose: "configuration", title: "Name the connected assistant's system", explanation: "This ordinary answer grants no permission.",
    expiresAt: Date.now() + 60_000, fields: [{id: "name", kind: "text", label: "System name", required: true, minLength: 1, maxLength: 40}]};
  const state = {live: true, lostList: false, disposed: 0, sent: [] as HeadlessUserInputAnswer[],
    status: "pending" as "pending" | "answered" | "cancelled"};
  const result = (value: unknown) => ({ok: true, version: HEADLESS_CONTRACT_VERSION,
    operation: HEADLESS_EXTERNAL_USER_INPUT_OPERATION, value}) as HeadlessAppUserInputResult;
  const questionClient: ConnectedQuestionClient = {isCurrent: () => state.live,
    async list(id) {if (state.lostList) return; return {version: HEADLESS_CONTRACT_VERSION, hostIncarnationId, workspaceId: id,
      result: result({kind: "questions", questions: id === workspaceId ? [question] : []})};},
    async read() {return result({kind: state.status, question});},
    async submit(answer) {state.sent.push(structuredClone(answer)); state.status = answer.kind === "answer" ? "answered" : "cancelled";
      return result({kind: "acknowledged", receipt: {kind: "recorded", target: answer.target, status: state.status}});},
    dispose() {state.disposed++; state.live = false;},
  };
  const execute = vi.fn<AssistantClient["execute"]>(async request => createFrontierAssistantFailure("assistant.key-required", request));
  const chat: AssistantClient = {isCurrent: () => true, execute};
  return {question, state, execute, async render(id = "workspace.a", strict = false) {
    await act(async () => {
      const content = <NotificationProvider><NoticeProbe workspaceId={id}/><input aria-label="Preserved canvas draft" defaultValue="Keep the canvas"/>
        <AssistantDrawer client={chat} questionClient={questionClient} workspaceId={id} onOpenSettings={() => true}/></NotificationProvider>;
      root.render(strict ? <StrictMode>{content}</StrictMode> : content);
    });
  }};
}

test("the drawer answers a connected assistant without a key, focus permission or internal assistant request", async () => {
  vi.spyOn(document, "hasFocus").mockReturnValue(false); vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const f = connectedQuestionFixture(); await f.render("workspace.a", true);
  expect(f.state.disposed).toBe(0); expect(notifications.records.some(record => record.title === "Assistant needs an answer")).toBe(true);
  const manual = container.querySelector('[aria-label="Preserved canvas draft"]');
  await act(async () => (document.querySelector('[aria-label="Open AI assistant"]') as HTMLButtonElement).click());
  const section = document.querySelector('[aria-label="Questions from a connected assistant"]')!;
  expect(section).not.toBeNull(); expect(document.body.textContent).toContain("without setting up in-app chat");
  expect(document.body.textContent).not.toContain("Set up API keys in Settings"); expect(f.execute).not.toHaveBeenCalled();
  await act(async () => {
    const input = section.querySelector<HTMLInputElement>('input[type="text"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Invoice helper");
    input.dispatchEvent(new Event("input", {bubbles: true}));
  });
  await act(async () => section.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
  expect(f.state.sent).toEqual([{version: HEADLESS_USER_INPUT_VERSION, target: f.question.target, kind: "answer",
    values: [{fieldId: "name", value: "Invoice helper"}]}]);
  expect(f.execute).not.toHaveBeenCalled(); expect(document.body.textContent).toContain("The app recorded an answer");
  expect(container.querySelector('[aria-label="Preserved canvas draft"]')).toBe(manual);
  expect((manual as HTMLInputElement).value).toBe("Keep the canvas");
});

test("switching workspace removes connected question drafts and retires old controls", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const f = connectedQuestionFixture(); await f.render();
  await act(async () => (document.querySelector('[aria-label="Open AI assistant"]') as HTMLButtonElement).click());
  const oldButton = document.querySelector<HTMLButtonElement>('[aria-label="Questions from a connected assistant"] button[type="submit"]')!;
  expect(oldButton).not.toBeNull(); await f.render("workspace.b");
  expect(document.querySelector('[aria-label="Questions from a connected assistant"]')).toBeNull();
  await act(async () => oldButton.click()); expect(f.state.sent).toHaveLength(0); expect(f.state.disposed).toBe(0);
  expect(container.querySelector<HTMLInputElement>('[aria-label="Preserved canvas draft"]')?.value).toBe("Keep the canvas");
});

test("unavailable background question discovery stays quiet and preserves normal internal chat setup", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const f = connectedQuestionFixture(); f.state.lostList = true; await f.render();
  expect(notifications.records.some(record => record.source === "Connected assistant")).toBe(false);
  await act(async () => (document.querySelector('[aria-label="Open AI assistant"]') as HTMLButtonElement).click());
  expect(f.execute).toHaveBeenCalledTimes(1); expect(document.body.textContent).toContain("Set up API keys in Settings");
  expect(notifications.records.some(record => record.message.includes("Add an API key"))).toBe(true);
});

function fixtureWithQuestion() {
  const f = fixture(), request = createFrontierAssistantRequest({version: FRONTIER_ASSISTANT_VERSION,
    workspaceId: createWorkspaceId("workspace.a"), kind: "open"}, randomUUID());
  const base = f.state(request), question: HeadlessUserInputQuestion = {version: HEADLESS_USER_INPUT_VERSION,
    target: {hostIncarnationId: base.hostIncarnationId, workspaceId: base.workspaceId, clientId: randomUUID(), sessionId: base.sessionId,
      turnId: randomUUID(), requestId: randomUUID(), revision: 1}, expiresAt: Date.now() + 60000,
    kind: "form", purpose: "configuration", title: "Name the reference system",
    explanation: "This answer prepares a draft only.", fields: [{id: "name", label: "System name", kind: "text",
      required: true, minLength: 1, maxLength: 80}]};
  f.states.set(base.workspaceId, {...base, revision: 2, phase: "input-required", turn: {turnId: question.target.turnId, phase: "running"},
    question: {state: "pending", question}});
  return Object.assign(f, {base, question});
}

function fixtureWithPermissionReference() {
  const f = fixtureWithQuestion(), {base} = f;
  const proposal = parseHeadlessBuildPlanProposal({hostIncarnationId: base.hostIncarnationId, workspaceId: base.workspaceId, steps: [
    {operation: "data.save-local-source", taskId: "ingestion.synthetic", fileId: "file.synthetic", taskRevision: 1, idempotencyKey: randomUUID()},
  ]}, base.hostIncarnationId, {allowLocalFileSave: true});
  if (!proposal.ok) throw Error("Invalid controlled permission plan.");
  const selection = {workspaceId: base.workspaceId, fingerprint: createHash("sha256").update(JSON.stringify(proposal.preview)).digest("hex"),
    registeredClientId: randomUUID()}, expiresAt = Date.now() + 60000;
  const permissionView = readDesktopPlanApprovalView({selection, preview: proposal.preview, viewId: randomUUID(),
    state: {fingerprint: selection.fingerprint, revision: 1, status: "pending", stepCount: 1, approvedSteps: 0, expiresAt}}, selection);
  if (!permissionView) throw Error("Invalid controlled permission view.");
  const question: HeadlessUserInputQuestion = {version: HEADLESS_USER_INPUT_VERSION,
    target: {...f.question.target, clientId: selection.registeredClientId}, kind: "approval-reference", title: "Review the saved-source plan",
    explanation: "Review the app permissions before deciding. This question cannot approve a change.", expiresAt,
    reference: {kind: "plan-review", fingerprint: selection.fingerprint, revision: 1}};
  f.states.set(base.workspaceId, {...f.states.get(base.workspaceId)!, question: {state: "pending", question}});
  const native = {
    list: vi.fn(async (workspace: Parameters<HeadlessPlanApprovalClient["list"]>[0]) => {
      expect(workspace).toBe(base.workspaceId); return [{...selection, expiresAt}];}),
    open: vi.fn(async (request: Parameters<HeadlessPlanApprovalClient["open"]>[0]): Promise<typeof permissionView | undefined> => {
      expect(request).toEqual(selection); return permissionView;}),
    decide: vi.fn(async (decision: Parameters<HeadlessPlanApprovalClient["decide"]>[0], displayed: Parameters<HeadlessPlanApprovalClient["decide"]>[1]) => {
      expect(displayed).toBe(permissionView.state);
      if (decision.decision.kind !== "approve") return;
      return {...permissionView.state, revision: 2, status: "approved" as const, mode: decision.decision.mode, approvedSteps: 1};}),
    dismiss: vi.fn(async (_viewId: string) => {}),
  } satisfies HeadlessPlanApprovalClient;
  const permissions = (host: "managed" | "desktop"): Pick<AssistantDrawerProps, "planApprovals" | "planControls"> => host === "managed" ?
    {planApprovals: {workspaceId: base.workspaceId, client: native, chatClient: native, isCurrent: () => true}} :
    {planControls: (reference?: HeadlessPlanApprovalReference) => <>
      <HeadlessPlanApprovalDialog client={native} workspaceId={base.workspaceId} workspaceName="Reference workspace" reference={reference}/>
      <HeadlessPlanApprovalDialog client={native} workspaceId={base.workspaceId} workspaceName="Reference workspace" reference={reference} surface="chat"/>
    </>};
  return {...f, question, native, permissionView, selection, permissions};
}

for (const host of ["managed", "desktop"] as const) for (const surface of ["popup", "chat"] as const)
  test(`${host} drawer references use the original ${surface} permission controls without submitting a form answer`, async () => {
    const f = fixtureWithPermissionReference(); await f.render("workspace.a", false, f.permissions(host)); await click("Open AI assistant");
    const card = document.querySelector(".ui-assistant-question")!;
    expect(card.querySelector("form")).toBeNull(); expect(card.textContent).toContain("A form answer cannot approve");
    expect(f.native.open).not.toHaveBeenCalled(); expect(f.native.decide).not.toHaveBeenCalled();
    const trigger = Array.from(card.querySelectorAll<HTMLButtonElement>("button")).find(button =>
      button.textContent === (surface === "popup" ? "Review this plan" : "Open plan approval chat"))!;
    await act(async () => trigger.click());
    expect(document.querySelector('[aria-label="Permissions and limits"]')!.textContent).toContain("Save only the changes shown below");
    expect(f.native.open).toHaveBeenCalledOnce(); expect(f.native.open).toHaveBeenCalledWith(f.selection); expect(f.native.decide).not.toHaveBeenCalled();
    await click("Approve change 1");
    expect(f.native.decide.mock.calls[0][0]).toEqual({selection: f.selection, viewId: f.permissionView.viewId,
      expectedRevision: 1, decision: {kind: "approve", mode: "each-change", step: 1}});
    expect(document.body.textContent).toContain("Your decision was recorded");
    expect(f.execute.mock.calls.some(([input]) => ["answer-question", "decide", "stop", "submit"].includes(input.payload.kind))).toBe(false);
  });

test("a drawer reference cannot use another client's authorized plan even with its fingerprint", async () => {
  const f = fixtureWithPermissionReference();
  const foreign = {...f.question, target: {...f.question.target, clientId: randomUUID()}};
  f.states.set(f.base.workspaceId, {...f.states.get(f.base.workspaceId)!, question: {state: "pending", question: foreign}});
  await f.render("workspace.a", false, f.permissions("managed")); await click("Open AI assistant"); await click("Review this plan");
  expect(document.body.textContent).toContain("request is unavailable");
  expect(f.native.open).not.toHaveBeenCalled(); expect(f.native.decide).not.toHaveBeenCalled();
  expect(document.querySelector('[aria-label="Permissions and limits"]')).toBeNull();
});

test("a workspace change retires an in-flight reference view without adopting its result or stopping work", async () => {
  const f = fixtureWithPermissionReference(), wait = held<typeof f.permissionView>();
  f.native.open.mockImplementation(async () => wait.promise);
  await f.render("workspace.a", false, f.permissions("managed")); await click("Open AI assistant"); await click("Review this plan");
  expect(f.native.open).toHaveBeenCalledOnce();
  await f.render("workspace.b", false, f.permissions("managed"));
  await act(async () => wait.resolve(f.permissionView));
  expect(document.querySelector(".ui-assistant-question")).toBeNull();
  expect(document.querySelector('[aria-label="Permissions and limits"]')).toBeNull();
  expect(f.native.dismiss).toHaveBeenCalledOnce(); expect(f.native.dismiss).toHaveBeenCalledWith(f.permissionView.viewId); expect(f.native.decide).not.toHaveBeenCalled();
  expect(f.execute.mock.calls.some(([input]) => ["answer-question", "decide", "stop", "submit"].includes(input.payload.kind))).toBe(false);
});

test("cancelling a reference dismisses its view without denying the plan or stopping accepted work", async () => {
  const f = fixtureWithPermissionReference(); await f.render("workspace.a", false, f.permissions("managed")); await click("Open AI assistant");
  const card = document.querySelector(".ui-assistant-question")!;
  const trigger = Array.from(card.querySelectorAll<HTMLButtonElement>("button")).find(button => button.textContent === "Open plan approval chat")!;
  await act(async () => trigger.click()); expect(f.native.open).toHaveBeenCalledOnce();
  f.reply(async input => {
    if (input.payload.kind !== "answer-question") return createFrontierAssistantSuccess(input, f.state(input));
    expect(input.payload.answer.kind).toBe("cancel"); expect(input.payload.answer.target).toEqual(f.question.target);
    const next: FrontierAssistantView = {...f.state(input), revision: 3, phase: "running", question: {state: "cancelled", question: f.question}};
    f.states.set(f.base.workspaceId, next);
    return createFrontierAssistantSuccess(input, {...next, questionReceipt: {kind: "recorded", target: f.question.target, status: "cancelled"}});
  });
  await click("Cancel question");
  expect(document.querySelector('[aria-label="Permissions and limits"]')).toBeNull();
  expect(f.native.dismiss).toHaveBeenCalledOnce(); expect(f.native.dismiss).toHaveBeenCalledWith(f.permissionView.viewId);
  expect(f.native.decide).not.toHaveBeenCalled(); expect(f.permissionView.state.status).toBe("pending");
  expect(f.execute.mock.calls.filter(([input]) => input.payload.kind === "answer-question")).toHaveLength(1);
  expect(f.execute.mock.calls.some(([input]) => ["decide", "stop", "submit"].includes(input.payload.kind))).toBe(false);
});

test("drawer questions preserve private input and chat draft across hide/reopen and current status before exact submission", async () => {
  const f = fixtureWithQuestion(), {base, question} = f;
  await f.render(); await click("Open AI assistant"); await draft("Preserve this later chat message");
  const name = () => document.querySelector<HTMLInputElement>('input[id$="-name"]')!;
  await act(async () => {Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name(), "Private system choice");
    name().dispatchEvent(new Event("input", {bubbles: true}));});
  name().focus(); const node = name();
  await act(async () => vi.advanceTimersByTimeAsync(2000)); expect(name()).toBe(node); expect(document.activeElement).toBe(node);
  await click("Close assistant drawer"); expect(document.querySelector(".ui-assistant-question")).toBeNull();
  await click("Open AI assistant"); expect(name().value).toBe("Private system choice");
  expect(document.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe("Preserve this later chat message");
  expect(f.execute.mock.calls.some(([call]) => call.payload.kind === "stop")).toBe(false);
  f.reply(async input => {
    if (input.payload.kind !== "answer-question") return createFrontierAssistantSuccess(input, f.state(input));
    expect(input.payload.answer.target).toEqual(question.target); expect(input.payload.answer.kind).toBe("answer");
    if (input.payload.answer.kind === "answer") expect(input.payload.answer.values).toEqual([{fieldId: "name", value: "Private system choice"}]);
    const next: FrontierAssistantView = {...f.state(input), revision: 3, phase: "running", question: {state: "answered", question}};
    f.states.set(base.workspaceId, next);
    return createFrontierAssistantSuccess(input, {...next, questionReceipt: {kind: "recorded", target: question.target, status: "answered"}});
  });
  await act(async () => document.querySelector<HTMLFormElement>(".ui-assistant-question form")!.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true})));
  expect(document.querySelector(".ui-assistant-question")!.textContent).toContain("Your answer was received");
  expect(document.querySelector(".ui-assistant-drawer__connection [role='status']")!.textContent).toContain("Your answer was received");
  expect(document.querySelectorAll(".ui-assistant-question [role='status'],.ui-assistant-question [role='alert'],.ui-assistant-question [aria-live]")).toHaveLength(0);
  expect(document.querySelector('[role="log"]')!.textContent).not.toContain("Private system choice");
  expect(document.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe("Preserve this later chat message");
  expect(f.execute.mock.calls.filter(([call]) => call.payload.kind === "answer-question")).toHaveLength(1);
  expect(f.execute.mock.calls.some(([call]) => ["submit", "decide", "stop"].includes(call.payload.kind))).toBe(false);
});

test("resource questions use fixed workspace guidance and submit only the original workspace choice", async () => {
  const f = fixtureWithQuestion(), {base} = f;
  const question: HeadlessUserInputQuestion = {...f.question, purpose: "resource-selection", fields: [
    {id: "source", label: "Saved source", kind: "resource", required: true,
      choices: [{id: "source-a", label: "Research notes"}, {id: "source-other", label: "Use another workspace"}]}]};
  f.states.set(base.workspaceId, {...f.states.get(base.workspaceId)!, question: {state: "pending", question}});
  await f.render(); await click("Open AI assistant");
  const guidance = document.querySelector('[aria-label="Workspace for this question"]')!;
  expect(guidance.textContent).toContain("This question belongs to workspace.a");
  expect(guidance.textContent).toContain("select it in the app header");
  expect(guidance.textContent).toContain("Changing workspace does not stop it");
  expect(guidance.querySelector("a,button")).toBeNull();
  const field = document.querySelector<HTMLSelectElement>('.ui-assistant-question select')!;
  await act(async () => {field.value = "source-other"; field.dispatchEvent(new Event("change", {bubbles: true}));});
  f.reply(async input => {
    if (input.payload.kind !== "answer-question") return createFrontierAssistantSuccess(input, f.state(input));
    expect(input.payload.workspaceId).toBe(base.workspaceId); expect(input.payload.sessionId).toBe(base.sessionId);
    expect(input.payload.answer.target).toEqual(question.target);
    if (input.payload.answer.kind !== "answer") throw new Error("Expected ordinary source data.");
    expect(input.payload.answer.values).toEqual([{fieldId: "source", value: "source-other"}]);
    const next: FrontierAssistantView = {...f.state(input), revision: 3, phase: "running", question: {state: "answered", question}};
    f.states.set(base.workspaceId, next);
    return createFrontierAssistantSuccess(input, {...next, questionReceipt: {kind: "recorded", target: question.target, status: "answered"}});
  });
  await act(async () => document.querySelector<HTMLFormElement>(".ui-assistant-question form")!.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true})));
  expect(document.querySelector('[aria-label="Workspace for this question"]')).toBeNull();
  expect(f.execute.mock.calls.every(([input]) => input.payload.workspaceId === base.workspaceId)).toBe(true);
  expect(f.execute.mock.calls.filter(([input]) => input.payload.kind === "answer-question")).toHaveLength(1);
  expect(f.execute.mock.calls.some(([input]) => ["submit", "decide", "stop"].includes(input.payload.kind))).toBe(false);
  expect(f.states.has("workspace.b")).toBe(false);
});

test("a new workspace uses its own session and cannot adopt a pending question or delayed answer", async () => {
  const f = fixtureWithQuestion(), {base, question} = f, wait = held<unknown>();
  await f.render(); await click("Open AI assistant");
  await act(async () => {const field = document.querySelector<HTMLInputElement>('input[id$="-name"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "Private answer for A");
    field.dispatchEvent(new Event("input", {bubbles: true}));});
  let original: FrontierAssistantRequest | undefined;
  f.reply(async input => {if (input.payload.kind === "answer-question") {original = input; return wait.promise;}
    return createFrontierAssistantSuccess(input, f.state(input));});
  await act(async () => document.querySelector<HTMLFormElement>(".ui-assistant-question form")!.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true})));
  expect(original?.payload.kind).toBe("answer-question");
  await f.render("workspace.b");
  expect(document.querySelector(".ui-assistant-question")).toBeNull();
  expect(f.execute.mock.calls.some(([input]) => input.payload.workspaceId === "workspace.b")).toBe(false);
  await click("Connect assistant"); await draft("Keep B's draft");
  const destination = f.states.get("workspace.b")!;
  expect(destination.sessionId).not.toBe(base.sessionId); expect(destination.question).toBeUndefined(); expect(destination.approval).toBeUndefined();
  expect(f.execute.mock.calls.filter(([input]) => input.payload.workspaceId === "workspace.b" && input.payload.kind === "open")).toHaveLength(1);
  const answered: FrontierAssistantView = {...f.states.get(base.workspaceId)!, revision: 3, phase: "running", question: {state: "answered", question}};
  f.states.set(base.workspaceId, answered);
  await act(async () => wait.resolve(createFrontierAssistantSuccess(original!, {...answered,
    questionReceipt: {kind: "recorded", target: question.target, status: "answered"}})));
  expect(document.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe("Keep B's draft");
  expect(document.querySelector('[role="log"]')!.textContent).not.toContain("Private answer for A");
  expect(document.querySelector(".ui-assistant-question")).toBeNull();
  expect(f.execute.mock.calls.some(([input]) => input.payload.workspaceId === "workspace.b" && input.payload.kind === "answer-question")).toBe(false);
  f.reply(async input => createFrontierAssistantSuccess(input, f.state(input)));
  await f.render("workspace.a"); await click("Check status");
  expect(document.querySelector(".ui-assistant-question")!.textContent).toContain("Your answer was received");
  expect(document.querySelector('.ui-assistant-question input')).toBeNull();
  expect(f.execute.mock.calls.filter(([input]) => input.payload.kind === "answer-question")).toHaveLength(1);
  expect(f.execute.mock.calls.some(([input]) => ["submit", "decide", "stop"].includes(input.payload.kind))).toBe(false);
});

test("the original drawer live status announces sending, unknown answer, cancellation and expiry", async () => {
  const f = fixtureWithQuestion(), {question, base} = f, wait = held<unknown>();
  await f.render(); await click("Open AI assistant");
  const status = () => document.querySelector(".ui-assistant-drawer__connection [role='status']")!.textContent;
  expect(status()).toContain("Waiting for your answer");
  await act(async () => {const field = document.querySelector<HTMLInputElement>('input[id$="-name"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "Synthetic choice");
    field.dispatchEvent(new Event("input", {bubbles: true}));});
  f.reply(async input => input.payload.kind === "answer-question" ? wait.promise : createFrontierAssistantSuccess(input, f.state(input)));
  await act(async () => document.querySelector<HTMLFormElement>(".ui-assistant-question form")!.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true})));
  expect(status()).toContain("Sending your answer"); await act(async () => wait.resolve(undefined));
  expect(status()).toContain("answer was not confirmed");
  f.reply(async input => {
    if (input.payload.kind !== "answer-question") return createFrontierAssistantSuccess(input, f.state(input));
    expect(input.payload.answer.kind).toBe("cancel");
    const next: FrontierAssistantView = {...f.state(input), revision: 3, phase: "running", question: {state: "cancelled", question}};
    f.states.set(base.workspaceId, next);
    return createFrontierAssistantSuccess(input, {...next, questionReceipt: {kind: "recorded", target: question.target, status: "cancelled"}});
  });
  await click("Check status"); expect(status()).toContain("Waiting for your answer"); await click("Cancel question");
  expect(status()).toContain("This question was cancelled");
  const next = {...question, expiresAt: Date.now() + 1000, target: {...question.target, requestId: randomUUID(), revision: 2}};
  f.states.set(base.workspaceId, {...f.states.get(base.workspaceId)!, revision: 4, phase: "input-required", question: {state: "pending", question: next}});
  await click("Check status"); await act(async () => vi.advanceTimersByTimeAsync(2000));
  expect(status()).toContain("This question has expired");
  expect(Array.from(document.querySelectorAll<HTMLButtonElement>(".ui-assistant-question button")).every(button => button.disabled)).toBe(true);
  expect(f.execute.mock.calls.filter(([call]) => call.payload.kind === "answer-question")).toHaveLength(2);
  expect(f.execute.mock.calls.some(([call]) => ["submit", "decide", "stop"].includes(call.payload.kind))).toBe(false);
});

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
    const popup = document.querySelector(".ui-assistant-plan-review");
    if (surface === "chat") {
      expect(popup).toBeNull();
      expect(document.querySelector(".ui-assistant-plan-chat")?.getAttribute("aria-label")).toBe("Plan approval chat");
    } else {
      expect(popup?.getAttribute("role")).toBe("dialog");
      expect(popup?.getAttribute("aria-modal")).toBe("true");
    }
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

test("the key setup handoff respects a refused app navigation", async () => {
  const f = fixture();
  f.settings.mockReturnValue(false);
  f.reply(async request => createFrontierAssistantFailure("assistant.key-required", request));
  await f.render();
  await click("Open AI assistant");
  await click("Set up API keys in Settings");
  expect(f.settings).toHaveBeenCalledOnce();
  expect(document.querySelector(".ui-assistant-drawer")).not.toBeNull();
  expect(f.execute.mock.calls.every(([request]) => request.payload.kind === "open")).toBe(true);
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

test("changing appearance preserves the portal, draft, editor and current request owner", async () => {
  const f = fixture();
  const render = async (theme?: "light" | "dark") => act(async () => root.render(
    <NotificationProvider>
      <main className="ui-shell" data-ui-theme={theme}>
        <input aria-label="Original editor" defaultValue="Unsent" />
        <AssistantDrawer client={f.client} workspaceId="workspace.a" workspaceName="Studio" onOpenSettings={f.settings} />
      </main>
    </NotificationProvider>,
  ));
  await render();
  const editor = container.querySelector("input")!;
  await click("Open AI assistant");
  const drawer = document.querySelector(".ui-assistant-drawer")!;
  const field = drawer.querySelector("textarea")!;
  await draft("Keep the current draft");
  const count = f.execute.mock.calls.length;
  field.focus();

  for (const theme of ["light", "dark", undefined] as const) {
    await render(theme);
    expect(document.querySelector(".ui-assistant-drawer")).toBe(drawer);
    expect(drawer.parentElement).toBe(document.body);
    expect(container.querySelector("input")).toBe(editor);
    expect(editor.value).toBe("Unsent");
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe("Keep the current draft");
    expect(f.execute).toHaveBeenCalledTimes(count);
    expect(f.dispose).not.toHaveBeenCalled();
    expect(f.settings).not.toHaveBeenCalled();
  }
});
