import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {createWorkspaceId} from "../../workspace";
import {isHeadlessHostIncarnationId, HEADLESS_USER_INPUT_VERSION, type HeadlessUserInputQuestion} from "../../headless";
import {createFrontierAssistantApiRequest, readFrontierAssistantApiRequest, FRONTIER_ASSISTANT_API_PATH} from "../../api";
import {createDesktopFrontierAssistantRequest, readDesktopFrontierAssistantRequest, DESKTOP_FRONTIER_ASSISTANT_CHANNELS,
  createDesktopFrontierAssistantResponse, readDesktopFrontierAssistantResponse} from "../../ipc";
import {FRONTIER_ASSISTANT_VERSION as version, FRONTIER_ASSISTANT_OPERATION as operation,
  FRONTIER_ASSISTANT_WIRE_LIMITS as C, createFrontierAssistantRequest, readFrontierAssistantRequest,
  readFrontierAssistantView, createFrontierAssistantSuccess, createFrontierAssistantFailure, readFrontierAssistantResponse,
  type FrontierAssistantCommand, type FrontierAssistantView} from "..";

const workspaceId = createWorkspaceId("assistant-wire-workspace"), sessionId = randomUUID(), turnId = randomUUID();
const hostIncarnationId = randomUUID(); assert(isHeadlessHostIncarnationId(hostIncarnationId));
const base = {version, workspaceId}, selected = {...base, sessionId};
const open = () => createFrontierAssistantRequest({...base, kind: "open"}, randomUUID(), randomUUID());
const view = (): FrontierAssistantView => ({...base, hostIncarnationId, sessionId, provider: "openai", modelId: "fixture-model", revision: 1, phase: "idle"});
const serialize = (value: unknown) => JSON.parse(JSON.stringify(value));

const originalQuestion = (): HeadlessUserInputQuestion => ({version: HEADLESS_USER_INPUT_VERSION,
  target: {hostIncarnationId, workspaceId, clientId: randomUUID(), sessionId, turnId, requestId: randomUUID(), revision: 1},
  kind: "form", purpose: "configuration", title: "Choose a name", explanation: "This prepares a draft only.",
  expiresAt: 1000, fields: [{id: "name", label: "System name", required: true, kind: "text", minLength: 1, maxLength: 80}]});

test("questions and values-free receipts correlate one original turn without granting approvals", () => {
  const question = originalQuestion(), running = {...view(), phase: "input-required", turn: {turnId, phase: "running"},
    question: {state: "pending", question}};
  const read = createFrontierAssistantRequest({...selected, kind: "read"}, randomUUID());
  assert.ok(readFrontierAssistantView(running, read));
  const answer = {version: HEADLESS_USER_INPUT_VERSION, target: question.target, kind: "answer" as const,
    values: [{fieldId: "name", value: "Reference system"}]};
  const request = createFrontierAssistantRequest({...selected, kind: "answer-question", answer}, randomUUID());
  assert.deepEqual(readFrontierAssistantRequest(serialize(request)), request);
  const replied = {...running, phase: "running", question: {state: "answered", question},
    questionReceipt: {kind: "recorded", target: question.target, status: "answered"}};
  const response = createFrontierAssistantSuccess(request, replied);
  assert.ok(readFrontierAssistantResponse(serialize(response), request));
  const newer = {...question, target: {...question.target, requestId: randomUUID(), revision: 2}};
  assert.ok(readFrontierAssistantView({...replied, phase: "input-required", question: {state: "pending", question: newer}}, request));
  assert.equal(readFrontierAssistantView(replied, read), undefined);
  for (const bad of [{...replied, questionReceipt: undefined}, {...replied, questionReceipt: {...replied.questionReceipt, status: "cancelled"}},
    {...replied, questionReceipt: {...replied.questionReceipt, target: {...question.target, requestId: randomUUID()}}},
    {...running, phase: "running"}, {...running, phase: "unconfirmed"}, {...running, question: {...running.question, permission: true}},
    {...running, question: {...running.question, question: {...question, target: {...question.target, turnId: randomUUID()}}}}])
    assert.equal(readFrontierAssistantView(bad, request), undefined);
  assert.equal(readFrontierAssistantRequest({...request, payload: {...request.payload, answer: {...answer,
    target: {...question.target, sessionId: randomUUID()}}}}), undefined);
  let getters = 0;
  assert.equal(readFrontierAssistantView({...running, question: Object.defineProperty({}, "question", {enumerable: true,
    get() {getters++; return question;}})}), undefined); assert.equal(getters, 0);
});

test("all finite app commands round-trip without owner, credential or executor selection", () => {
  const commands: FrontierAssistantCommand[] = [{...base, kind: "open"}, {...selected, kind: "read"}, {...selected, kind: "stop"},
    {...selected, kind: "task", control: {taskId: randomUUID(), expectedTaskRevision: 1, action: "read"}},
    {...selected, kind: "task", control: {taskId: randomUUID(), expectedTaskRevision: 2, action: "stop"}},
    {...selected, kind: "submit", turnId, text: "Create an approved system."},
    {...selected, kind: "decide", fingerprint: "a".repeat(64), expectedRevision: 1, decision: {kind: "approve", mode: "whole-plan"}},
    {...selected, kind: "decide", fingerprint: "a".repeat(64), expectedRevision: 2, decision: {kind: "approve", mode: "each-change", step: 1}},
    {...selected, kind: "decide", fingerprint: "a".repeat(64), expectedRevision: 3, decision: {kind: "deny"}}];
  for (const command of commands) {
    const request = createFrontierAssistantRequest(command, randomUUID());
    assert.equal(request.operation, operation); assert(Object.isFrozen(request)); assert(Object.isFrozen(request.payload));
    assert.deepEqual(readFrontierAssistantRequest(serialize(request)), request);
    for (const key of ["owner", "grant", "apiKey", "provider", "fetch", "executor", "isSettled"]) {
      assert.equal(readFrontierAssistantRequest({...request, payload: {...command, [key]: "untrusted"}}), undefined, key);
    }
  }
});

test("API and IPC specialize one operation and reject crossed channels or error envelopes", () => {
  const command: FrontierAssistantCommand = {...selected, kind: "read"}, requestId = randomUUID(), correlationId = randomUUID();
  const api = createFrontierAssistantApiRequest(command, requestId, correlationId);
  const desktop = createDesktopFrontierAssistantRequest(command, requestId, correlationId);
  assert.equal(FRONTIER_ASSISTANT_API_PATH, "/api/assistant");
  assert.deepEqual(readFrontierAssistantApiRequest(serialize(api)), readDesktopFrontierAssistantRequest(serialize(desktop)));
  assert.equal(desktop.channel, `ipc.${operation}.request`);
  assert.equal(readFrontierAssistantApiRequest(desktop), undefined);
  assert.equal(readDesktopFrontierAssistantRequest({...desktop, channel: DESKTOP_FRONTIER_ASSISTANT_CHANNELS.response.value}), undefined);
  assert.equal(readDesktopFrontierAssistantRequest({...desktop, owner: "untrusted"}), undefined);
  for (const neutral of [createFrontierAssistantSuccess(api, view()), createFrontierAssistantFailure("assistant.unavailable", api)]) {
    const response = createDesktopFrontierAssistantResponse(neutral);
    assert.deepEqual(readDesktopFrontierAssistantResponse(serialize(response), api), neutral);
    assert.equal(readDesktopFrontierAssistantResponse({...response, channel: desktop.channel}, api), undefined);
    assert.equal(readDesktopFrontierAssistantResponse({...response, requestId: randomUUID()}, api), undefined);
    if (!response.ok) assert.equal(readDesktopFrontierAssistantResponse({...response, error: {...response.error, channel: desktop.channel}}, api), undefined);
  }
});

test("ordinary record accessors, prototype data and contradictory command fields deny without reading getters", () => {
  let hooks = 0;
  const request = open();
  for (const raw of [Object.create(request), {...request, payload: Object.create(request.payload)},
    {...request, payload: {...base, kind: "open", sessionId}}, {...request, payload: {...selected, kind: "read", text: "extra"}},
    {...request, metadata: {owner: "untrusted"}}, {...request, requestId: "invalid"}, {...request, correlationId: "private detail"},
    {...request, payload: {...base, kind: "open", version: "2.0"}},
    {...request, payload: Object.defineProperty({...selected, kind: "submit", turnId}, "text", {enumerable: true, get() {hooks++; return "private";}})},
    Object.defineProperty({...request}, "payload", {enumerable: true, get() {hooks++; return request.payload;}})]) {
    assert.equal(readFrontierAssistantRequest(raw), undefined);
  }
  assert.equal(hooks, 0);
});

test("wire text limits use UTF-8 bytes and accept the actual 32 KiB user boundary", () => {
  const request = (text: string) => ({operation, requestId: randomUUID(), payload: {...selected, kind: "submit", turnId, text}});
  assert.ok(readFrontierAssistantRequest(request("x".repeat(C.userBytes))));
  assert.equal(readFrontierAssistantRequest(request("x".repeat(C.userBytes+1))), undefined);
  assert.ok(readFrontierAssistantRequest(request("🙂".repeat(C.userBytes/4))));
  assert.equal(readFrontierAssistantRequest(request("🙂".repeat(C.userBytes/4+1))), undefined);
  assert.equal(readFrontierAssistantRequest(request("")), undefined);
});

test("public replies use exact request correlation, fixed errors and closed display values", () => {
  const request = open(), result = createFrontierAssistantSuccess(request, view());
  assert.deepEqual(readFrontierAssistantResponse(serialize(result), request), result);
  const failure = createFrontierAssistantFailure("assistant.busy", request);
  assert.deepEqual(readFrontierAssistantResponse(serialize(failure), request), failure);
  assert.equal(readFrontierAssistantResponse({...result, requestId: randomUUID()}, request), undefined);
  assert.equal(readFrontierAssistantResponse({...result, correlationId: randomUUID()}, request), undefined);
  assert.equal(readFrontierAssistantResponse({...result, operation: "another.operation"}, request), undefined);
  assert.equal(readFrontierAssistantResponse({...result, error: undefined}, request), undefined);
  assert.equal(readFrontierAssistantResponse({...failure, value: undefined}, request), undefined);
  assert(!failure.ok);
  for (const bad of [{...failure.error, message: "Synthetic private provider error"}, {...failure.error, details: {private: "body"}},
    {...failure.error, code: "provider.raw-error"}, {...failure.error, requestId: randomUUID()}]) {
    assert.equal(readFrontierAssistantResponse({...failure, error: bad}, request), undefined);
  }
  for (const key of ["apiKey", "rawProviderBody", "protectedSource", "isSettled", "owner", "toJSON"]) {
    assert.equal(readFrontierAssistantView({...view(), [key]: "private"}, request), undefined, key);
  }
});

test("HTTP wire bounds cover JSON escaping of every otherwise valid text boundary", () => {
  const request = createFrontierAssistantRequest({...selected, kind: "submit", turnId, text: "\u0000".repeat(C.userBytes)}, randomUUID());
  const result = createFrontierAssistantSuccess(request, {...view(), turn: {turnId, phase: "completed", text: "\u0000".repeat(C.textBytes)}});
  assert.ok(new TextEncoder().encode(JSON.stringify(request)).length <= C.requestBytes);
  assert.ok(new TextEncoder().encode(JSON.stringify(result)).length <= C.responseBytes);
  assert.ok(readFrontierAssistantRequest(serialize(request)));
  assert.ok(readFrontierAssistantResponse(serialize(result), request));
});

test("session and turn facts are correlated and cannot claim contradictory ready states", () => {
  const submit = createFrontierAssistantRequest({...selected, kind: "submit", turnId, text: "Inspect."}, randomUUID());
  const running = {...view(), phase: "running", turn: {turnId, phase: "running"}};
  assert.ok(readFrontierAssistantView(running, submit));
  assert.equal(readFrontierAssistantView({...running, sessionId: randomUUID()}, submit), undefined);
  assert.equal(readFrontierAssistantView({...running, workspaceId: createWorkspaceId("another")}, submit), undefined);
  assert.equal(readFrontierAssistantView({...running, turn: {...running.turn, turnId: randomUUID()}}, submit), undefined);
  for (const phase of ["idle", "closed", "unconfirmed"]) assert.equal(readFrontierAssistantView({...running, phase}, submit), undefined, phase);
  assert.equal(readFrontierAssistantView({...running, turn: {turnId, phase: "completed", text: "Done"}}, submit), undefined);
  assert.equal(readFrontierAssistantView({...running, phase: "unconfirmed", turn: {turnId, phase: "unconfirmed", code: "assistant.unavailable"}}, submit)?.phase, "unconfirmed");
  const completed = {...running, phase: "idle", turn: {turnId, phase: "completed", text: "x".repeat(C.textBytes)}};
  assert.ok(readFrontierAssistantView(completed, submit));
  assert.equal(readFrontierAssistantView({...completed, turn: {...completed.turn, text: completed.turn.text+"x"}}, submit), undefined);
});

test("approval displays preserve exact source permissions without becoming permission grants", () => {
  const request = createFrontierAssistantRequest({...selected, kind: "read"}, randomUUID());
  const permissions = {provider: "openai", modelId: "fixture-model", workspaceId, messages: true,
    toolNames: ["aisb_host_describe"], maximumProviderCalls: 4, maximumAllocatedOutputTokens: 256,
    maximumInputBytes: C.userBytes, maximumTurnDurationMs: 5000, expiresAt: 1800000000000};
  const approval = {fingerprint: "a".repeat(64), revision: 1, step: 1, inputKind: "user", inputBytes: 10, permissions};
  const pending = {...view(), phase: "approval-required", turn: {turnId, phase: "running"}, approval};
  const copied = readFrontierAssistantView(pending, request); assert.ok(copied?.approval);
  assert(Object.isFrozen(copied.approval.permissions.toolNames));
  assert.equal(readFrontierAssistantView({...pending, phase: "idle"}, request), undefined);
  assert.equal(readFrontierAssistantView({...pending, approval: {...approval, inputBytes: C.userBytes+1}}, request), undefined);
  assert.equal(readFrontierAssistantView({...pending, approval: {...approval, permissions: {...permissions, provider: "gemini"}}}, request), undefined);
  assert.equal(readFrontierAssistantView({...pending, approval: {...approval, permissions: {...permissions, maximumProviderCalls: 33}}}, request), undefined);
  assert.equal(readFrontierAssistantView({...pending, approval: {...approval, permissions: {...permissions, toolNames: ["aisb_host_describe", "aisb_host_describe"]}}}, request), undefined);
  let hooks = 0; const active = ["aisb_host_describe"];
  Object.defineProperty(active, "0", {get() {hooks++; return "aisb_host_describe";}});
  assert.equal(readFrontierAssistantView({...pending, approval: {...approval, permissions: {...permissions, toolNames: active}}}, request), undefined);
  assert.equal(hooks, 0);
});

test("approval display carries all 34 original tools plus the question tool and still refuses 36", () => {
  const request = createFrontierAssistantRequest({...selected, kind: "read"}, randomUUID());
  const toolNames = Array.from({length: 34}, (_, index) => `aisb_feature_${String.fromCharCode(97 + Math.floor(index / 26))}${String.fromCharCode(97 + index % 26)}`);
  toolNames.push("aisb_request_user_input"); assert.equal(C.tools, 35);
  const permissions = {provider: "openai", modelId: "fixture-model", workspaceId, messages: true, toolNames,
    maximumProviderCalls: 4, maximumAllocatedOutputTokens: 256, maximumInputBytes: C.userBytes, maximumTurnDurationMs: 5000, expiresAt: 1800000000000};
  const approval = {fingerprint: "a".repeat(64), revision: 1, step: 1, inputKind: "user", inputBytes: 10, permissions};
  const pending = {...view(), phase: "approval-required", turn: {turnId, phase: "running"}, approval};
  const parsed = readFrontierAssistantView(pending, request); assert.ok(parsed?.approval);
  assert.deepEqual(parsed.approval.permissions.toolNames, toolNames); assert.ok(Object.isFrozen(parsed.approval.permissions.toolNames));
  const response = createFrontierAssistantSuccess(request, parsed);
  assert.deepEqual(readFrontierAssistantResponse(serialize(response), request), response);
  assert.ok(readDesktopFrontierAssistantResponse(serialize(createDesktopFrontierAssistantResponse(response)), request));
  const withNames = (names: unknown) => ({...pending, approval: {...approval, permissions: {...permissions, toolNames: names}}});
  assert.equal(readFrontierAssistantView(withNames([...toolNames, "aisb_excess"]), request), undefined);
  assert.equal(readFrontierAssistantView(withNames([...toolNames.slice(0, -1), toolNames[0]]), request), undefined);
  const active = [...toolNames]; let hooks = 0;
  Object.defineProperty(active, "34", {enumerable: true, get() {hooks++; return "aisb_request_user_input";}});
  assert.equal(readFrontierAssistantView(withNames(active), request), undefined); assert.equal(hooks, 0);
  assert.equal(readFrontierAssistantView({...pending, sessionId: randomUUID()}, request), undefined);
});
