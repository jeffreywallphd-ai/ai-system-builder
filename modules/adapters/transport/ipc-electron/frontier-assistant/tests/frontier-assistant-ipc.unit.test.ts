import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {createOrganizationId} from "../../../../../contracts/organization";
import {createWorkspaceId} from "../../../../../contracts/workspace";
import type {HeadlessHostIncarnationId} from "../../../../../contracts/headless";
import {FRONTIER_ASSISTANT_VERSION as version, createFrontierAssistantSuccess} from "../../../../../contracts/frontier-assistant";
import {DESKTOP_FRONTIER_ASSISTANT_CHANNELS as channels, createDesktopFrontierAssistantRequest, readDesktopFrontierAssistantResponse} from "../../../../../contracts/ipc";
import type {InAppAssistantHostPort, InAppAssistantCaller} from "../../../../../application/ports/frontier-assistant";
import type {IpcMainHandleListener} from "../../ipcMainHandlePort";
import {registerFrontierAssistantIpc} from "../registerFrontierAssistantIpc";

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
