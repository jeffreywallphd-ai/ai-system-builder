import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {createOrganizationId} from "../../../../../contracts/organization";
import {createWorkspaceId} from "../../../../../contracts/workspace";
import {HEADLESS_USER_INPUT_VERSION, type HeadlessHostIncarnationId} from "../../../../../contracts/headless";
import {FRONTIER_ASSISTANT_VERSION as version, createFrontierAssistantSuccess} from "../../../../../contracts/frontier-assistant";
import {DESKTOP_FRONTIER_ASSISTANT_CHANNELS as channels, createDesktopFrontierAssistantRequest, readDesktopFrontierAssistantResponse} from "../../../../../contracts/ipc";
import type {InAppAssistantHostPort, InAppAssistantCaller} from "../../../../../application/ports/frontier-assistant";
import type {IpcMainHandleListener} from "../../ipcMainHandlePort";
import {registerFrontierAssistantIpc} from "../registerFrontierAssistantIpc";
import {createInAppAssistantService} from "../../../../../application/services/frontier-assistant/in-app-assistant.service";
import {createHeadlessUserInputService} from "../../../../../application/services/headless-user-input/headless-user-input.service";
import type {HeadlessUserInputTurnPort} from "../../../../../application/ports/headless-user-input";

test("actual IPC and original app/question owners round-trip answers only for the current main frame", async t => {
  const workspaceId = createWorkspaceId("ipc-question"), hostIncarnationId = randomUUID() as HeadlessHostIncarnationId,
    organizationId = createOrganizationId("ipc-question"), event = {}, wait = Promise.withResolvers<void>();
  const state = {current: true, allowed: true, submits: 0, stops: 0};
  const caller: InAppAssistantCaller = {key: {}, hostIncarnationId, workspaceId, organizationId,
    principalId: "synthetic-operator", registeredClientId: randomUUID(), isCurrent: () => state.current, authorize: async () => state.allowed};
  const store = createHeadlessUserInputService({now: () => 1000, issueId: randomUUID}); let port!: HeadlessUserInputTurnPort;
  const service = createInAppAssistantService({hostIncarnationId, issueId: randomUUID, factory: {async prepare(original, control) {
    assert.equal(original, caller); assert.ok(control.sessionId);
    return {kind: "prepared", source: {selection: {provider: "openai", modelId: "synthetic-no-provider"},
      async submit(turn, active) {state.submits++; const bound = store.bind({key: {}, hostIncarnationId, organizationId, workspaceId,
        principalId: caller.principalId, registeredClientId: caller.registeredClientId, sessionId: control.sessionId!,
        turnId: turn.turnId, deadline: 5000, isCurrent: active.isCurrent}); assert.ok(bound); port = bound;
        assert.equal(port.publish({kind: "form", purpose: "configuration", title: "Name the system",
          explanation: "This answer prepares a draft only.", fields: [{id: "name", kind: "text", label: "System name",
            required: true, minLength: 1, maxLength: 80}]}).kind, "pending");
        await wait.promise; return {kind: "message", text: "Prepared."};},
      stop() {state.stops++; wait.resolve();}, async observeOriginalSettlement() {return true;}, isPublicText: () => true,
      async decide() {assert.fail("A question cannot approve.");}, async readQuestion() {return port.read();},
      async submitQuestion(answer) {return port.submit(answer);}}};
  }}});
  let handler!: IpcMainHandleListener;
  const retire = registerFrontierAssistantIpc({ipcMain: {handle(_channel, callback) {handler = callback as IpcMainHandleListener;}},
    getService: () => service, async resolveCaller(actual, selected) {return actual === event && selected === workspaceId ? caller : undefined;}});
  t.after(async () => {retire(); service.close(); wait.resolve(); await new Promise<void>(done => setImmediate(done)); store.close();});
  const invoke = async (command: Record<string, unknown>, actual = event) => {
    const request = createDesktopFrontierAssistantRequest({version, workspaceId, ...command} as never, randomUUID());
    return readDesktopFrontierAssistantResponse(await handler(actual, request), request);
  };
  const opened = await invoke({kind: "open"}); assert.ok(opened?.ok); const sessionId = opened.value.sessionId;
  assert.ok((await invoke({kind: "submit", sessionId, turnId: randomUUID(), text: "Prepare a system."}))?.ok);
  const read = await invoke({kind: "read", sessionId}); assert.ok(read?.ok && read.value.question);
  const answer = {version: HEADLESS_USER_INPUT_VERSION, target: read.value.question.question.target,
    kind: "answer", values: [{fieldId: "name", value: "Synthetic private choice"}]};
  assert.equal((await invoke({kind: "answer-question", sessionId, answer}, {}))?.ok, false);
  const accepted = await invoke({kind: "answer-question", sessionId, answer}); assert.ok(accepted?.ok);
  assert.equal(accepted.value.questionReceipt?.kind, "recorded"); assert.equal(accepted.value.question?.state, "answered");
  assert.doesNotMatch(JSON.stringify(accepted), /Synthetic private choice/);
  const replay = await invoke({kind: "answer-question", sessionId, answer}); assert.ok(replay?.ok);
  assert.equal(replay.value.questionReceipt?.kind, "replayed");
  let traps = 0; const proxy = new Proxy({}, {ownKeys() {traps++; return [];}, getPrototypeOf() {traps++; return null;}});
  const request = createDesktopFrontierAssistantRequest({version, workspaceId, kind: "answer-question", sessionId, answer} as never, randomUUID());
  assert.equal((await handler(event, {...request, payload: {...request.payload, answer: {...answer, target: proxy}}}) as any).ok, false);
  assert.equal(traps, 0); state.allowed = false; assert.equal((await invoke({kind: "answer-question", sessionId, answer}))?.ok, false);
  assert.equal(state.submits, 1); assert.equal(state.stops, 0); assert.equal(await service.observeOriginalSettlement(), false);
});

function fixture() {
  const workspaceId = createWorkspaceId("ipc-assistant"), hostIncarnationId = randomUUID() as HeadlessHostIncarnationId;
  const state = {current: true, allowed: true, calls: 0, closes: 0, resolves: 0, onCall: async () => {}, onResolve: async () => {}, onAuthorize: async () => {}};
  const event = {}, caller: InAppAssistantCaller = {key: {}, hostIncarnationId, workspaceId,
    organizationId: createOrganizationId("ipc-assistant"), principalId: "synthetic-operator", registeredClientId: randomUUID(),
    isCurrent: () => state.current, authorize: async () => {await state.onAuthorize(); return state.allowed;}};
  const source: InAppAssistantHostPort = {async execute(request, actual) {
    state.calls++; assert.equal(actual, caller); await state.onCall();
    return createFrontierAssistantSuccess(request, {version, hostIncarnationId, workspaceId, sessionId: randomUUID(),
      provider: "openai", modelId: "fixture-model", revision: 1, phase: "idle"});
  }, stopAdmission() {}, close() {state.closes++;}, async observeOriginalSettlement() {return true;}};
  let service: InAppAssistantHostPort | undefined = source, handler!: IpcMainHandleListener;
  const options = {ipcMain: {handle<TRequest, TResponse>(channel: string, listener: IpcMainHandleListener<TRequest, TResponse>) {
    assert.equal(channel, channels.request.value); handler = listener as IpcMainHandleListener;}},
    getService: () => service, async resolveCaller(actual: unknown, actualWorkspace: unknown) {
      state.resolves++; await state.onResolve(); return actual === event && actualWorkspace === workspaceId ? caller : undefined;
    }};
  const retire = registerFrontierAssistantIpc(options);
  const request = () => createDesktopFrontierAssistantRequest({version, kind: "open", workspaceId}, randomUUID(), randomUUID());
  return {state, event, caller, options, request, retire, call: (raw: unknown = request(), actual = event) => handler(actual, raw),
    replace() {service = {...source};}};
}
test("IPC correlates a trusted current frame reply and denies wrong frames or malformed requests", async () => {
  const f = fixture(), request = f.request();
  assert.equal(readDesktopFrontierAssistantResponse(await f.call(request), request)?.ok, true);
  assert.equal((await f.call(request, {}) as any).ok, false); assert.equal(f.state.calls, 1);
  for (const raw of [{...request, channel: channels.response.value}, {...request, owner: "chosen"}, {...request, payload: {...request.payload, apiKey: "private"}}])
    assert.equal((await f.call(raw) as any).ok, false);
  assert.equal(f.state.calls, 1); f.retire(); assert.equal((await f.call() as any).ok, false); assert.equal(f.state.closes, 0);
});
test("IPC refuses stale publication, permission withdrawal and replaced service across a wait", async () => {
  for (const change of ["frame", "permission", "service"] as const) {
    const f = fixture(); f.state.onCall = async () => {if (change === "frame") f.state.current = false;
      else if (change === "permission") f.state.allowed = false; else f.replace();};
    const result = await f.call() as any; assert.equal(result.ok, false); assert.equal(result.error.details.assistantCode, "assistant.unavailable");
    assert.equal(f.state.closes, 0); f.retire();
  }
});
test("IPC capacity is bounded while original requests wait and failed errors reveal no private text", async () => {
  const f = fixture(), release = Promise.withResolvers<void>(); f.state.onCall = () => release.promise;
  const calls = Array.from({length: 8}, () => f.call()); await new Promise<void>(r => setImmediate(r));
  assert.equal((await f.call() as any).ok, false); assert.equal(f.state.calls, 8);
  release.resolve(); await Promise.all(calls); f.state.onCall = async () => {throw new Error("synthetic-private-error");};
  assert.doesNotMatch(JSON.stringify(await f.call()), /synthetic-private-error/); f.retire();
});
test("IPC rejects Proxy payloads and decisions without executing traps", async () => {
  const f = fixture(); let traps = 0;
  const active = new Proxy({}, {getPrototypeOf() {traps++; throw new Error("private");}, ownKeys() {traps++; return [];}});
  for (const raw of [active, {...f.request(), payload: active}, {...f.request(), payload: {...f.request().payload, decision: active}}])
    assert.equal((await f.call(raw) as any).ok, false);
  assert.equal(traps, 0); assert.equal(f.state.calls, 0); f.retire();
});
test("IPC retains every original caller field through the final permission wait", async () => {
  for (const [key, value] of Object.entries({key: {}, hostIncarnationId: randomUUID(), organizationId: createOrganizationId("different"),
    principalId: "different-operator", workspaceId: createWorkspaceId("different"), registeredClientId: randomUUID(),
    isCurrent: () => true, authorize: async () => true})) {
    const f = fixture(); f.state.onAuthorize = async () => {Object.assign(f.caller, {[key]: value});};
    assert.equal((await f.call() as any).ok, false, key); assert.equal(f.state.calls, 1); assert.equal(f.state.closes, 0); f.retire();
  }
  const f = fixture(); let reads = 0;
  f.state.onAuthorize = async () => {Object.defineProperty(f.caller, "principalId", {get() {reads++; return "synthetic-operator";}});};
  assert.equal((await f.call() as any).ok, false); assert.equal(reads, 0); f.retire();
});
test("IPC refuses every self-restoring caller accessor without running it", async () => {
  for (const key of ["key", "hostIncarnationId", "organizationId", "principalId", "workspaceId", "registeredClientId", "isCurrent", "authorize"] as const) {
    const f = fixture(), original = Object.getOwnPropertyDescriptor(f.caller, key)!; let hooks = 0;
    f.state.onAuthorize = async () => {Object.defineProperty(f.caller, key, {configurable: true, enumerable: true, get() {
        hooks++; Object.defineProperty(f.caller, key, original); return original.value;
      }});};
    assert.equal((await f.call() as any).ok, false, key); assert.equal(hooks, 0, key); assert.equal(f.state.closes, 0); f.retire();
  }
});
