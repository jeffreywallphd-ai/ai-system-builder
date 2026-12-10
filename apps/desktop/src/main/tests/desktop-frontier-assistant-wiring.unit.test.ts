import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {createOrganizationId} from "../../../../../modules/contracts/organization";
import {createWorkspaceId} from "../../../../../modules/contracts/workspace";
import type {HeadlessHostIncarnationId} from "../../../../../modules/contracts/headless";
import {createFrontierAssistantRequest, createFrontierAssistantFailure, FRONTIER_ASSISTANT_VERSION as version} from "../../../../../modules/contracts/frontier-assistant";
import {createDesktopFrontierAssistantResponse, DESKTOP_FRONTIER_ASSISTANT_CHANNELS, createDesktopFrontierAssistantRequest, readDesktopFrontierAssistantResponse, type DesktopFrontierAssistantRequest} from "../../../../../modules/contracts/ipc";
import type {InAppAssistantSourceFactory} from "../../../../../modules/application/ports/frontier-assistant";
import type {IpcMainHandleListener} from "../../../../../modules/adapters/transport/ipc-electron/ipcMainHandlePort";
import {composeDesktopFrontierAssistant, type DesktopAssistantDocument} from "../../../../../modules/hosts/desktop/composition/composeDesktopFrontierAssistant";
import {registerDesktopFrontierAssistantIpc} from "../desktopFrontierAssistantIpc";

function fixture() {
  const workspaceId = createWorkspaceId("main-assistant"), organizationId = createOrganizationId("main-assistant");
  const state = {trusted: true, current: true, focused: true, visible: true, enabled: true,
    frame: {} as object, prepares: 0, submits: 0, stops: 0};
  const window = {}, event = {}, documents: DesktopAssistantDocument[] = [];
  const factory: InAppAssistantSourceFactory = {async prepare() {state.prepares++;
    return {kind: "prepared", source: {selection: {provider: "openai", modelId: "fixture-model"},
      async submit() {state.submits++; return {kind: "message", text: "Synthetic main-process answer."};},
      async observeOriginalSettlement() {return true;}, stop() {state.stops++;}, isPublicText: () => true,
      async decide() {return {kind: "decided"};}}};
  }};
  const owner = composeDesktopFrontierAssistant({hostIncarnationId: randomUUID() as HeadlessHostIncarnationId,
    identity: {organizationId, principalId: "synthetic-operator"}, factory, isOpen: () => state.current,
    workspaces: {async readWorkspace(id) {return {workspaceId: id, organizationId, displayName: "Synthetic workspace", status: "active",
      createdAt: "2026-12-10T00:00:00Z", updatedAt: "2026-12-10T00:00:00Z"};}},
    authorization: {async authorizeWorkspaceOperation() {}}});
  const assistant: typeof owner = {...owner, async resolveCaller(document, id) {
    documents.push(document); return owner.resolveCaller(document, id);
  }};
  let handle!: IpcMainHandleListener;
  const wiring = registerDesktopFrontierAssistantIpc({
    ipcMain: {handle<TRequest, TResponse>(_channel: string, listener: IpcMainHandleListener<TRequest, TResponse>) {handle = listener as IpcMainHandleListener;}},
    getAssistant: () => state.enabled ? assistant : undefined,
    resolve(incoming) {
      if (incoming !== event || !state.trusted) return;
      const frame = state.frame;
      return {window, frame, isCurrent: () => state.current && state.frame === frame,
        canDecide: () => state.current && state.focused && state.visible && state.frame === frame};
    },
  });
  const request = (command: Record<string, unknown>) => createDesktopFrontierAssistantRequest(
    {version, workspaceId, ...command} as DesktopFrontierAssistantRequest["payload"], randomUUID(), randomUUID());
  const call = async (command: Record<string, unknown>, incoming = event) => {
    const input = request(command); return readDesktopFrontierAssistantResponse(await handle(incoming, input), input);
  };
  return {state, owner, wiring, documents, window, call};
}
test("main-process chat trusts its original document without requiring visibility or focus", async t => {
  const f = fixture(); t.after(() => {f.wiring.closeDelivery(); f.owner.port.close();});
  f.state.focused = f.state.visible = false;
  const opened = await f.call({kind: "open"}); assert.ok(opened?.ok); assert.equal(f.state.prepares, 1);
  const original = f.documents[0]; assert.equal(original.isCurrent(), true); assert.equal(original.canDecide(), false);
  const read = await f.call({kind: "read", sessionId: opened.value.sessionId}); assert.ok(read?.ok);
  assert.equal(f.documents.at(-1), original); assert.equal(f.state.stops, 0);
  f.state.focused = f.state.visible = true; assert.equal(original.canDecide(), true);
});
test("explicit document retirement fences reload even when Electron reuses the main-frame object", async t => {
  const f = fixture(); t.after(() => {f.wiring.closeDelivery(); f.owner.port.close();});
  const first = await f.call({kind: "open"}); assert.ok(first?.ok); const original = f.documents[0];
  f.wiring.retire(f.window); assert.equal(original.isCurrent(), false);
  const second = await f.call({kind: "open"}); assert.ok(second?.ok);
  assert.notEqual(f.documents.at(-1)?.key, original.key); assert.notEqual(second.value.sessionId, first.value.sessionId);
  assert.equal((await f.call({kind: "read", sessionId: first.value.sessionId}))?.ok, false);
  assert.equal(f.state.prepares, 2); assert.equal(f.state.stops, 1);
});
test("untrusted senders, lost frames and unavailable Roots cannot open an assistant", async t => {
  const f = fixture(); t.after(() => {f.wiring.closeDelivery(); f.owner.port.close();});
  assert.equal((await f.call({kind: "open"}, {}))?.ok, false); assert.equal(f.state.prepares, 0);
  f.state.trusted = false; assert.equal((await f.call({kind: "open"}))?.ok, false);
  f.state.trusted = true; f.state.current = false; assert.equal((await f.call({kind: "open"}))?.ok, false);
  f.state.current = true; f.state.enabled = false; assert.equal((await f.call({kind: "open"}))?.ok, false);
  assert.equal(f.state.prepares, 0);
});

import {createDesktopPreloadApi} from "../../preload/exposedApi";
import {isDesktopAssistantAppDocument} from "../desktopFrontierAssistantIpc";

test("assistant ownership requires the exact original app document, not just an owned main frame", () => {
  const entry = "http://127.0.0.1:5173/";
  assert.equal(isDesktopAssistantAppDocument(entry + "?mode=app#compose", entry), true);
  for (const url of ["https://foreign.invalid/", "http://127.0.0.1:5174/", "http://localhost:5173/",
    "http://127.0.0.1:5173/foreign.html", "https://127.0.0.1:5173/", "http://user@127.0.0.1:5173/", "about:blank", "data:text/html,test"])
    assert.equal(isDesktopAssistantAppDocument(url, entry), false, url);
  const file = "file:///C:/app/renderer/main/index.html";
  assert.equal(isDesktopAssistantAppDocument(file + "#form", file), true);
  assert.equal(isDesktopAssistantAppDocument("file:///C:/app/renderer/other/index.html", file), false);
  assert.equal(isDesktopAssistantAppDocument("file://foreign/C:/app/renderer/main/index.html", file), false);
});

test("preload uses finite assistant IPC and rejects malformed or mismatched replies", async () => {
  const request = createFrontierAssistantRequest({version, kind: "open", workspaceId: createWorkspaceId("assistant-preload")}, randomUUID());
  let calls = 0;
  const api = createDesktopPreloadApi({ipcRenderer: {async invoke(channel, wire) {
    calls++; assert.equal(channel, DESKTOP_FRONTIER_ASSISTANT_CHANNELS.request.value);
    assert.deepEqual(wire, {...request, channel});
    return createDesktopFrontierAssistantResponse(createFrontierAssistantFailure("assistant.key-required", request));
  }}});
  const result = await api.executeAssistant(request); assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.details?.assistantCode, "assistant.key-required");
  const invalid = await api.executeAssistant({...request, payload: {...request.payload, owner: "forged"}} as never);
  assert.equal(invalid.ok, false); assert.equal(calls, 1);
  const wrong = createDesktopPreloadApi({ipcRenderer: {async invoke() {
    return createDesktopFrontierAssistantResponse(createFrontierAssistantFailure("assistant.key-required", {...request, requestId: randomUUID()}));
  }}});
  const mismatch = await wrong.executeAssistant(request); assert.equal(mismatch.ok, false);
  if (!mismatch.ok) assert.equal(mismatch.error.details?.assistantCode, "assistant.unavailable");
});
