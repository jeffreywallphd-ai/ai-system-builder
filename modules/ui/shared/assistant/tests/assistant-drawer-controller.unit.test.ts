import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createFrontierAssistantSuccess, createFrontierAssistantFailure, FRONTIER_ASSISTANT_VERSION,
  type FrontierAssistantRequest, type FrontierAssistantView, type FrontierAssistantCode} from "../../../../contracts/frontier-assistant";
import type {WorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createAssistantDrawerController} from "../assistantDrawerController";
import {readAssistantOwnedTask, type AssistantOwnedTask} from "../../../../contracts/frontier-assistant";

const workspaceId = "workspace.fixture" as WorkspaceId;
function fixture() {
  const hostIncarnationId = randomUUID();
  assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
  let view: FrontierAssistantView = {version: FRONTIER_ASSISTANT_VERSION, workspaceId, hostIncarnationId,
    sessionId: randomUUID(), provider: "openai", modelId: "gpt-4.1-mini", revision: 1, phase: "idle"};
  const calls: FrontierAssistantRequest[] = [], notices: FrontierAssistantCode[] = [];
  let current = true;
  let reply = async (request: FrontierAssistantRequest): Promise<unknown> => createFrontierAssistantSuccess(request, view);
  const client = {isCurrent: () => current, execute: async (request: FrontierAssistantRequest) => {calls.push(request); return reply(request);}};
  const controller = createAssistantDrawerController({workspaceId, client, newId: randomUUID, notify: code => notices.push(code)});
  return {controller, calls, notices, client, get view() {return view;}, set view(value) {view = value;},
    reply(value: typeof reply) {reply = value;}, revoke() {current = false;}};
}
function held<T>() {let resolve!: (value: T) => void; const promise = new Promise<T>(done => {resolve = done;}); return {promise, resolve};}

test("a draft stays local and UTF8 bounds are enforced before dispatch", async () => {
  const f = fixture();
  assert.equal(f.controller.setDraft("😀".repeat(8192)), true);
  const before = f.controller.getSnapshot().draft;
  assert.equal(f.controller.setDraft(before + "😀"), false);
  assert.equal(f.controller.getSnapshot().draft, before);
  assert.equal(f.calls.length, 0);
  assert.equal(await f.controller.submit(), false);
  assert.equal(f.notices.length, 0);
});

test("one same-turn submission is dispatched and newer draft edits survive its acknowledgment", async () => {
  const f = fixture(); assert.equal(await f.controller.open(), true);
  f.controller.setDraft("Build a small two-component system.");
  const wait = held<unknown>(); f.reply(async () => wait.promise);
  const first = f.controller.submit();
  assert.equal(await f.controller.submit(), false);
  const input = f.calls.at(-1)!; assert.equal(input.payload.kind, "submit");
  assert.equal(input.payload.workspaceId, workspaceId);
  f.controller.setDraft("A draft for my next request.");
  if (input.payload.kind !== "submit") throw new Error("Expected exact submit.");
  f.view = {...f.view, revision: 2, phase: "running", turn: {turnId: input.payload.turnId, phase: "running"}};
  wait.resolve(createFrontierAssistantSuccess(input, f.view)); assert.equal(await first, true);
  assert.equal(f.controller.getSnapshot().draft, "A draft for my next request.");
  assert.equal(f.controller.getSnapshot().messages[0]?.text, "Build a small two-component system.");
  assert.equal(f.calls.filter(call => call.payload.kind === "submit").length, 1);
});

test("a late running read cannot undo a newer confirmed Stop", async () => {
  const f = fixture(); await f.controller.open();
  const wait = held<unknown>(); let read: FrontierAssistantRequest | undefined;
  f.reply(async input => {
    if (input.payload.kind === "read") {read = input; return wait.promise;}
    f.view = {...f.view, revision: 3, phase: "closed"}; return createFrontierAssistantSuccess(input, f.view);
  });
  const refresh = f.controller.refresh();
  assert.equal(await f.controller.stop(), true);
  assert.equal(f.controller.getSnapshot().view?.phase, "closed");
  assert.ok(read); wait.resolve(createFrontierAssistantSuccess(read, {...f.view, revision: 2, phase: "idle"}));
  assert.equal(await refresh, false);
  assert.equal(f.controller.getSnapshot().view?.phase, "closed");
});

test("missing submit delivery stays uncertain and is never automatically repeated", async () => {
  const f = fixture(); await f.controller.open(); f.controller.setDraft("Create the requested system.");
  f.reply(async () => {throw new Error("private transport body must not escape");});
  assert.equal(await f.controller.submit(), false);
  assert.equal(f.controller.getSnapshot().uncertain, true);
  assert.equal(f.controller.getSnapshot().draft, "Create the requested system.");
  assert.equal(await f.controller.submit(), false);
  assert.deepEqual(f.notices, ["assistant.unavailable"]);
  assert.equal(f.calls.filter(call => call.payload.kind === "submit").length, 1);
});

test("a correlated status read can settle an unknown delivery without repeating its effect", async () => {
  const f = fixture(); await f.controller.open(); f.controller.setDraft("Save one component.");
  f.reply(async () => undefined); await f.controller.submit();
  const input = f.calls.at(-1)!; assert.equal(input.payload.kind, "submit");
  if (input.payload.kind !== "submit") throw new Error("Expected exact submit.");
  f.view = {...f.view, revision: 3, phase: "idle", turn: {turnId: input.payload.turnId, phase: "completed", text: "Saved."}};
  f.reply(async request => createFrontierAssistantSuccess(request, f.view));
  assert.equal(await f.controller.refresh(), true);
  assert.equal(f.controller.getSnapshot().uncertain, false);
  assert.deepEqual(f.controller.getSnapshot().messages.map(message => message.text), ["Save one component.", "Saved."]);
  await f.controller.refresh(); assert.equal(f.controller.getSnapshot().messages.length, 2);
  assert.equal(f.calls.filter(call => call.payload.kind === "submit").length, 1);
});

test("current caller loss and malformed or foreign replies do not replace the original view", async () => {
  for (const kind of ["caller", "foreign", "shape"] as const) {
    const f = fixture(); await f.controller.open(); const original = f.controller.getSnapshot().view;
    f.reply(async input => {
      if (kind === "caller") {f.revoke(); return createFrontierAssistantSuccess(input, f.view);}
      if (kind === "shape") return {ok: true, privatePayload: "do not render"};
      const result = createFrontierAssistantSuccess(input, f.view);
      return {...result, value: {...f.view, sessionId: randomUUID()}};
    });
    assert.equal(await f.controller.refresh(), false, kind);
    assert.equal(f.controller.getSnapshot().view, original, kind);
    assert.equal(f.controller.getSnapshot().uncertain, true, kind);
    assert.deepEqual(f.notices, ["assistant.unavailable"], kind);
  }
});

test("a definite busy denial permits later status recovery without inventing accepted work", async () => {
  const f = fixture(); await f.controller.open(); f.controller.setDraft("Try an action.");
  f.reply(async input => createFrontierAssistantFailure("assistant.busy", input));
  assert.equal(await f.controller.submit(), false);
  assert.equal(f.controller.getSnapshot().uncertain, false);
  f.reply(async input => createFrontierAssistantSuccess(input, f.view));
  assert.equal(await f.controller.refresh(), true);
  assert.equal(f.controller.getSnapshot().draft, "Try an action.");
});

test("retiring a document clears private presentation and never sends Stop", async () => {
  const f = fixture(); await f.controller.open(); f.controller.setDraft("A private draft.");
  const before = f.calls.length; f.controller.retire();
  assert.equal(f.calls.length, before);
  assert.equal(f.controller.getSnapshot().draft, "");
  assert.equal(f.controller.getSnapshot().retired, true);
  assert.equal(await f.controller.open(), false);
  assert.equal(await f.controller.stop(), false);
});

test("status reads coalesce without preventing the original Stop control", async () => {
  const f = fixture(); await f.controller.open(); const wait = held<unknown>();
  f.reply(async () => wait.promise);
  const one = f.controller.refresh(), two = f.controller.refresh();
  assert.equal(f.calls.filter(call => call.payload.kind === "read").length, 1);
  wait.resolve(createFrontierAssistantSuccess(f.calls.at(-1)!, f.view));
  assert.equal(await one, true); assert.equal(await two, true);
});

test("same-revision contradictions and replacement methods cannot refresh authority", async () => {
  const f = fixture(); await f.controller.open(); const original = f.controller.getSnapshot().view;
  f.reply(async input => createFrontierAssistantSuccess(input, {...f.view, phase: "closed"}));
  assert.equal(await f.controller.refresh(), false);
  assert.equal(f.controller.getSnapshot().view, original);
  assert.deepEqual(f.notices, ["assistant.invalid-response"]);
  const before = f.calls.length;
  f.client.execute = async () => {throw new Error("replacement must not execute");};
  assert.equal(await f.controller.refresh(), false); assert.equal(f.calls.length, before);
});

test("displayed sharing permissions must match the exact current host request", async () => {
  const f = fixture(); await f.controller.open();
  const turnId = randomUUID();
  f.view = {...f.view, revision: 2, phase: "approval-required", turn: {turnId, phase: "running"},
    approval: {fingerprint: "a".repeat(64), revision: 1, step: 1, inputKind: "user", inputBytes: 32,
      permissions: {provider: "openai", modelId: "gpt-4.1-mini", workspaceId, messages: true,
        toolNames: ["aisb_list_systems"], maximumProviderCalls: 4, maximumAllocatedOutputTokens: 4096,
        maximumInputBytes: 8192, maximumTurnDurationMs: 60000, expiresAt: Date.now() + 60000}}};
  await f.controller.refresh();
  const original = f.controller.getSnapshot().view!;
  const displayed = {hostIncarnationId: original.hostIncarnationId, sessionId: original.sessionId, approval: original.approval!};
  const before = f.calls.length;
  assert.equal(await f.controller.decide({...displayed, approval: {...displayed.approval,
    permissions: {...displayed.approval.permissions, maximumProviderCalls: 1}}}, {kind: "deny"}), false);
  assert.equal(await f.controller.decide({...displayed, sessionId: randomUUID()}, {kind: "deny"}), false);
  assert.equal(f.calls.length, before);
  f.reply(async input => {
    const {approval: _priorApproval, ...original} = f.view;
    f.view = {...original, revision: 3, phase: "closed", turn: {turnId, phase: "stopped", code: "assistant.refused"}};
    return createFrontierAssistantSuccess(input, f.view);
  });
  assert.equal(await f.controller.decide(displayed, {kind: "deny"}), true);
  const decision = f.calls.at(-1)!.payload;
  assert.equal(decision.kind, "decide");
  if (decision.kind !== "decide") throw new Error("Expected exact decision.");
  assert.equal(decision.expectedRevision, 1); assert.equal(decision.fingerprint, "a".repeat(64));
});

test("transcript display remains bounded without dropping the current response", async () => {
  const f = fixture(); await f.controller.open();
  f.reply(async input => {
    if (input.payload.kind === "submit") {
      f.view = {...f.view, revision: f.view.revision + 1, phase: "idle",
        turn: {turnId: input.payload.turnId, phase: "completed", text: "x".repeat(65536)}};
    }
    return createFrontierAssistantSuccess(input, f.view);
  });
  for (let i = 0; i < 12; i++) {f.controller.setDraft(`Request ${i}`); assert.equal(await f.controller.submit(), true);}
  const state = f.controller.getSnapshot();
  assert.equal(state.earlierMessagesHidden, true);
  assert.ok(state.messages.reduce((size, message) => size + new TextEncoder().encode(message.text).length, 0) <= 512 * 1024);
  assert.equal(state.messages.at(-1)?.text.length, 65536);
  assert.equal(state.messages.at(-2)?.text, "Request 11");
});

function task(): AssistantOwnedTask {
  const value = readAssistantOwnedTask({id: randomUUID(), revision: 1, family: "model-training", state: "running", percent: 25,
    sourceStatus: "current", canStop: true, stopState: "not-requested", settlement: "not-confirmed", retry: "unavailable", review: null,
    plan: {fingerprint: "a".repeat(64), step: 1}});
  assert.ok(value); return value;
}
test("reopening a stopped drawer only reads; a new chat requires an explicit request", async () => {
  const f = fixture(); f.view = {...f.view, phase: "closed", tasks: [task()]};
  await f.controller.open(); const before = f.calls.length;
  assert.equal(await f.controller.open(), true); assert.equal(f.calls[before].payload.kind, "read");
  f.reply(async input => {
    if (input.payload.kind === "stop") {
      assert.equal(input.payload.sessionId, f.view.sessionId);
      f.view = {...f.view, revision: f.view.revision + 1}; return createFrontierAssistantSuccess(input, f.view);
    }
    assert.equal(input.payload.kind, "open");
    f.view = {...f.view, sessionId: randomUUID(), revision: 1, phase: "idle", tasks: []}; return createFrontierAssistantSuccess(input, f.view);});
  assert.equal(await f.controller.startNewChat(), true);
  assert.equal(f.controller.getSnapshot().view?.phase, "idle");
});
test("known unconfirmed recovery asks the backend and ignores a late old-session read", async () => {
  const f = fixture(); f.view = {...f.view, phase: "unconfirmed"}; await f.controller.open();
  const old = f.view, wait = held<unknown>(); let read!: FrontierAssistantRequest;
  f.reply(async input => {if (input.payload.kind === "read") {read = input; return wait.promise;}
    if (input.payload.kind === "stop") {
      assert.equal(input.payload.sessionId, old.sessionId);
      f.view = {...f.view, revision: f.view.revision + 1}; return createFrontierAssistantSuccess(input, f.view);
    }
    f.view = {...f.view, sessionId: randomUUID(), revision: 1, phase: "idle"}; return createFrontierAssistantSuccess(input, f.view);});
  const pendingRead = f.controller.refresh(); assert.equal(await f.controller.startNewChat(), true);
  wait.resolve(createFrontierAssistantSuccess(read, old)); assert.equal(await pendingRead, false);
  assert.equal(f.controller.getSnapshot().uncertain, false); assert.equal(f.notices.length, 0);
  assert.equal(f.controller.getSnapshot().view?.sessionId, f.view.sessionId);
});

test("an asynchronous busy result notifies once and stale or stopped views do not repeat it", async () => {
  const f = fixture(); await f.controller.open();
  f.controller.setDraft("Describe the workspace.");
  f.reply(async input => {
    if (input.payload.kind === "submit") f.view = {...f.view, revision: 2, phase: "running",
      turn: {turnId: input.payload.turnId, phase: "running"}};
    return createFrontierAssistantSuccess(input, f.view);
  });
  await f.controller.submit();
  const turnId = f.view.turn!.turnId;
  f.view = {...f.view, revision: 3, phase: "closed", turn: {turnId, phase: "failed", code: "assistant.busy"}};
  await f.controller.refresh(); await f.controller.refresh();
  assert.deepEqual(f.notices, ["assistant.busy"]);
  assert.equal(f.controller.getSnapshot().code, "assistant.busy");
  f.view = {...f.view, revision: 4}; await f.controller.refresh();
  f.view = {...f.view, revision: 2, turn: {turnId, phase: "failed", code: "assistant.authentication"}};
  assert.equal(await f.controller.refresh(), false);
  f.view = {...f.view, revision: 5, turn: {turnId, phase: "stopped", code: "assistant.unavailable"}};
  await f.controller.refresh(); assert.deepEqual(f.notices, ["assistant.busy"]);
});

test("a new chat needs an acknowledged exact-session Stop and a different returned session", async () => {
  for (const stopResult of ["lost", "refused", "accepted-old"] as const) {
    const f = fixture(); f.view = {...f.view, phase: "closed"}; await f.controller.open();
    const original = f.view;
    f.controller.setDraft("Keep this unsent draft.");
    const before = f.calls.length;
    f.reply(async input => {
      if (input.payload.kind === "stop") {
        assert.equal(input.payload.sessionId, original.sessionId);
        if (stopResult === "lost") throw Error("Synthetic lost response.");
        if (stopResult === "refused") return createFrontierAssistantFailure("assistant.refused", input);
      }
      return createFrontierAssistantSuccess(input, f.view);
    });
    assert.equal(await f.controller.startNewChat(), false);
    assert.deepEqual(f.calls.slice(before).map(input => input.payload.kind), stopResult === "accepted-old" ? ["stop", "open"] : ["stop"]);
    assert.equal(f.controller.getSnapshot().view?.sessionId, original.sessionId);
    assert.equal(f.controller.getSnapshot().draft, "Keep this unsent draft.");
  }
});
test("task Stop uses the exact displayed host, session, ID and revision without provider submission", async () => {
  const f = fixture(); f.view = {...f.view, phase: "closed", tasks: [task()]}; await f.controller.open();
  const displayed = {hostIncarnationId: f.view.hostIncarnationId, sessionId: f.view.sessionId, task: f.view.tasks![0]}, before = f.calls.length;
  assert.equal(await f.controller.controlTask({...displayed, sessionId: randomUUID()}, "stop"), false);
  assert.equal(await f.controller.controlTask({...displayed, task: {...displayed.task, revision: 2}}, "stop"), false);
  assert.equal(f.calls.length, before);
  f.reply(async input => {f.view = {...f.view, revision: 2, tasks: [{...displayed.task, revision: 2, canStop: false, stopState: "requested"}]};
    return createFrontierAssistantSuccess(input, f.view);});
  assert.equal(await f.controller.controlTask(displayed, "stop"), true);
  assert.deepEqual(f.calls.at(-1)!.payload, {version: FRONTIER_ASSISTANT_VERSION, workspaceId, sessionId: f.view.sessionId, kind: "task",
    control: {taskId: displayed.task.id, expectedTaskRevision: 1, action: "stop"}});
  assert.equal(f.calls.filter(call => call.payload.kind === "submit").length, 0);
});
test("retry prepares an editable message only for a current settled failure and preserves existing drafts", async () => {
  const f = fixture(); const failed = {...task(), state: "failed" as const, canStop: false, settlement: "confirmed" as const, retry: "new-plan-required" as const};
  f.view = {...f.view, tasks: [failed]}; await f.controller.open();
  const shown = {hostIncarnationId: f.view.hostIncarnationId, sessionId: f.view.sessionId, task: failed}, before = f.calls.length;
  assert.equal(f.controller.prepareRetry({...shown, task: {...failed, settlement: "not-confirmed"}}), false);
  assert.equal(f.controller.prepareRetry(shown), true); assert.match(f.controller.getSnapshot().draft, /Ask for approval/);
  assert.equal(f.calls.length, before); assert.equal(f.controller.prepareRetry(shown), false);
  f.controller.setDraft("My existing message."); assert.equal(f.controller.prepareRetry(shown), false);
  assert.equal(f.controller.getSnapshot().draft, "My existing message.");
});
test("a held task control fences repeated clicks and Send without swallowing newer draft edits", async () => {
  const f = fixture(); f.view = {...f.view, tasks: [task()]}; await f.controller.open();
  const wait = held<unknown>(); f.reply(async () => wait.promise);
  const displayed = {hostIncarnationId: f.view.hostIncarnationId, sessionId: f.view.sessionId, task: f.view.tasks![0]};
  const pending = f.controller.controlTask(displayed, "read");
  assert.equal(f.controller.getSnapshot().taskBusyId, displayed.task.id);
  assert.equal(await f.controller.controlTask(displayed, "read"), false);
  f.controller.setDraft("Keep this edit."); assert.equal(await f.controller.submit(), false);
  wait.resolve(createFrontierAssistantSuccess(f.calls.at(-1)!, f.view)); assert.equal(await pending, true);
  assert.equal(f.controller.getSnapshot().taskBusyId, undefined); assert.equal(f.controller.getSnapshot().draft, "Keep this edit.");
});

test("lost task Stop delivery requires a later authoritative status read before another Stop", async () => {
  const f = fixture(); f.view = {...f.view, tasks: [task()]}; await f.controller.open();
  const displayed = {hostIncarnationId: f.view.hostIncarnationId, sessionId: f.view.sessionId, task: f.view.tasks![0]};
  f.reply(async () => undefined); assert.equal(await f.controller.controlTask(displayed, "stop"), false);
  assert.deepEqual(f.controller.getSnapshot().unconfirmedStopIds, [displayed.task.id]);
  const before = f.calls.length; assert.equal(await f.controller.controlTask(displayed, "stop"), false); assert.equal(f.calls.length, before);
  f.reply(async request => createFrontierAssistantSuccess(request, f.view));
  assert.equal(await f.controller.refresh(), true); assert.deepEqual(f.controller.getSnapshot().unconfirmedStopIds, []);
  assert.equal(await f.controller.controlTask(displayed, "stop"), true);
});
test("a status reply issued before the lost task Stop cannot clear its delivery marker", async () => {
  const f = fixture(); f.view = {...f.view, tasks: [task()]}; await f.controller.open();
  const wait = held<unknown>(); let read!: FrontierAssistantRequest;
  f.reply(async request => {if (request.payload.kind === "read") {read = request; return wait.promise;} return undefined;});
  const refresh = f.controller.refresh(), displayed = {hostIncarnationId: f.view.hostIncarnationId, sessionId: f.view.sessionId, task: f.view.tasks![0]};
  assert.equal(await f.controller.controlTask(displayed, "stop"), false);
  wait.resolve(createFrontierAssistantSuccess(read, f.view)); assert.equal(await refresh, true);
  assert.deepEqual(f.controller.getSnapshot().unconfirmedStopIds, [displayed.task.id]);
  const before = f.calls.length; assert.equal(await f.controller.controlTask(displayed, "stop"), false); assert.equal(f.calls.length, before);
});
