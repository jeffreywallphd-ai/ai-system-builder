import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {registerDesktopHeadlessUserInputIpc} from "../desktopHeadlessUserInputIpc";
import {createDesktopPreloadApi} from "../../preload/exposedApi";
import {DESKTOP_HEADLESS_USER_INPUT_CHANNELS, DESKTOP_CURRENT_QUESTIONS_CHANNEL, HEADLESS_CONTRACT_VERSION as version,
  HEADLESS_EXTERNAL_USER_INPUT_OPERATION as operation, type HeadlessHostIncarnationId} from "../../../../../modules/contracts/headless";
import {createWorkspaceId} from "../../../../../modules/contracts/workspace";

test("ordinary main/preload question IPC is narrow, providerless and requires the original trusted document through delivery", async () => {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("ipc-question-workspace");
  const handlers = new Map<string, (event: unknown, raw: unknown) => Promise<unknown>>();
  let current = true, publish = true, calls = 0, duringCall: (() => void) | undefined, badResult: unknown;
  const key = {}, service = {async executeApp(request: any, document: any) {
    calls++; assert.equal(document.key, key); assert(document.isCurrent()); duringCall?.();
    return {result: badResult ?? {ok: true, version, operation, value: {kind: "questions", questions: []}}, canPublish: () => publish};
  }};
  registerDesktopHeadlessUserInputIpc({ipcMain: {handle(channel, listener) {handlers.set(channel, listener as (event: unknown, raw: unknown) => Promise<unknown>);}},
    getQuestions: () => service as never, resolveDocument: event => event === key ? {key, isCurrent: () => current} : undefined});
  const api = createDesktopPreloadApi({ipcRenderer: {async invoke(channel, raw) {return handlers.get(channel)!(key, raw);}}});
  const request = {version, operation, input: {action: "list", hostIncarnationId, workspaceId}} as const;
  let traps = 0;
  const proxy = new Proxy({}, {getPrototypeOf() {traps++; return Object.prototype;}, ownKeys() {traps++; return [];}});
  const getter = Object.defineProperty({}, "version", {enumerable: true, get() {traps++; return version;}});
  for (const raw of [proxy, getter]) assert.deepEqual(await handlers.get(DESKTOP_HEADLESS_USER_INPUT_CHANNELS.list)!(key, raw),
    {ok: false, code: "headless.unavailable"});
  assert.equal(traps, 0); assert.equal(calls, 0);
  assert(api.headlessUserInput); assert((await api.headlessUserInput(request))?.ok); assert.equal(calls, 1);
  const failure = {ok: false, code: "headless.unavailable"};
  assert.deepEqual(await handlers.get(DESKTOP_HEADLESS_USER_INPUT_CHANNELS.answer)!(key, request), failure);
  assert.deepEqual(await handlers.get(DESKTOP_HEADLESS_USER_INPUT_CHANNELS.list)!({}, request), failure); assert.equal(calls, 1);
  duringCall = () => {current = false;}; assert.equal((await api.headlessUserInput(request))?.ok, false);
  current = true; duringCall = undefined; publish = false; assert.equal((await api.headlessUserInput(request))?.ok, false);
  publish = true; badResult = proxy; assert.equal((await api.headlessUserInput(request))?.ok, false); assert.equal(traps, 0);
  assert.equal(await api.headlessUserInput({...request, input: {...request.input, action: "result"}} as never), undefined);
});

test("current-question discovery reuses original document/workspace authorization and pins the actual service through publication", async () => {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("current-question-workspace");
  const handlers = new Map<string, (event: unknown, raw: unknown) => Promise<unknown>>(), key = {};
  let current = true, publish = true, calls = 0, change: (() => void) | undefined;
  const service = {hostIncarnationId, async executeApp(request: any, document: any) {
    calls++; assert.deepEqual(request, {version, operation, input: {action: "list", hostIncarnationId, workspaceId}});
    assert.equal(document.key, key); assert(document.isCurrent()); change?.();
    return {result: {ok: true, version, operation, value: {kind: "questions", questions: []}}, canPublish: () => publish};
  }};
  let selected: typeof service | undefined = service;
  registerDesktopHeadlessUserInputIpc({ipcMain: {handle(channel, listener) {handlers.set(channel, listener as never);}},
    getQuestions: () => selected as never, resolveDocument: event => event === key ? {key, isCurrent: () => current} : undefined});
  const api = createDesktopPreloadApi({ipcRenderer: {async invoke(channel, raw) {return handlers.get(channel)!(key, raw);}}});
  assert(api.readCurrentHeadlessQuestions);
  const snapshot = await api.readCurrentHeadlessQuestions(workspaceId); assert(snapshot?.result.ok);
  assert.equal(snapshot.hostIncarnationId, hostIncarnationId); assert.equal(snapshot.workspaceId, workspaceId); assert.equal(calls, 1);
  const failure = {ok: false, code: "headless.unavailable"}, handler = handlers.get(DESKTOP_CURRENT_QUESTIONS_CHANNEL)!;
  let traps = 0; const active = Object.defineProperty({}, "workspaceId", {enumerable: true, get() {traps++; return workspaceId;}});
  const proxy = new Proxy({}, {ownKeys() {traps++; return [];}});
  for (const raw of [active, proxy, {workspaceId, hostIncarnationId}, {workspaceId, permission: "approve"}])
    assert.deepEqual(await handler(key, raw), failure);
  assert.equal(traps, 0); assert.equal(calls, 1); assert.deepEqual(await handler({}, {workspaceId}), failure);
  change = () => {current = false;}; assert.equal(await api.readCurrentHeadlessQuestions(workspaceId), undefined);
  current = true; change = () => {selected = {...service, hostIncarnationId: randomUUID() as HeadlessHostIncarnationId};};
  assert.equal(await api.readCurrentHeadlessQuestions(workspaceId), undefined);
  selected = service; change = () => {service.hostIncarnationId = randomUUID() as HeadlessHostIncarnationId;};
  assert.equal(await api.readCurrentHeadlessQuestions(workspaceId), undefined);
  service.hostIncarnationId = hostIncarnationId; change = undefined; publish = false;
  assert.equal(await api.readCurrentHeadlessQuestions(workspaceId), undefined);
});
