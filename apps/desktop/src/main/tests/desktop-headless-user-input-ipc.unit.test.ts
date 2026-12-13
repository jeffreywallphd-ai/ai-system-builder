import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {registerDesktopHeadlessUserInputIpc} from "../desktopHeadlessUserInputIpc";
import {createDesktopPreloadApi} from "../../preload/exposedApi";
import {DESKTOP_HEADLESS_USER_INPUT_CHANNELS, HEADLESS_CONTRACT_VERSION as version,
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
