import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {createDesktopPreloadApi} from "../exposedApi";
import {DESKTOP_UI_CONTROL_CHANNELS, readUiControlLeaseTarget} from "../../../../../modules/contracts/headless";

function input() {
  return {target: readUiControlLeaseTarget({hostIncarnationId: randomUUID(), windowId: randomUUID(), uiIncarnationId: randomUUID(),
    workspaceId: "workspace-a", requestId: randomUUID(), attemptId: randomUUID(), leaseId: randomUUID(), generation: 1})!,
    sequence: 1, commandId: randomUUID()};
}
test("the private Asset preload exposes only the finite exact delivered-position channel", async () => {
  const seen: unknown[] = [], reply = {syntheticPrivateContents: "must not enter broker data"};
  const api = createDesktopPreloadApi({ipcRenderer: {async invoke(channel, request) {seen.push([channel, request]); return reply;}}});
  const request = input(); assert.equal(await api.readWindowAssetContents(request), reply);
  assert.deepEqual(seen, [[DESKTOP_UI_CONTROL_CHANNELS.assetContents, request]]);
  assert.notEqual((seen[0] as unknown[])[1], request);
});
for (const invalid of ["sequence", "command", "extra", "asset-selection", "workspace", "getter"] as const) {
  test(`the private Asset preload refuses ${invalid} input without IPC`, async () => {
    let calls = 0; const api = createDesktopPreloadApi({ipcRenderer: {async invoke() {calls++; return {};}}});
    const request = input();
    if (invalid === "sequence") Reflect.set(request, "sequence", 0);
    if (invalid === "command") Reflect.set(request, "commandId", "not-a-uuid");
    if (invalid === "extra") Reflect.set(request, "channel", "arbitrary");
    if (invalid === "asset-selection") Reflect.set(request, "assetTarget", {kind: "catalog"});
    if (invalid === "workspace") Reflect.set(request.target, "workspaceId", "../foreign");
    if (invalid === "getter") Object.defineProperty(request, "sequence", {get() {throw new Error("must not execute");}});
    assert.equal(await api.readWindowAssetContents(request), undefined); assert.equal(calls, 0);
  });
}
test("private Asset IPC failures return unavailable without exposing error details", async () => {
  const api = createDesktopPreloadApi({ipcRenderer: {async invoke() {throw new Error("Synthetic private source");}}});
  assert.equal(await api.readWindowAssetContents(input()), undefined);
});

test("private System preload sends only the original exact delivered-position envelope", async () => {
  const seen: unknown[] = [], reply = {syntheticPrivateContents: "saved System body stays in this app"};
  const api = createDesktopPreloadApi({ipcRenderer: {async invoke(channel, request) {seen.push([channel, request]); return reply;}}});
  const request = input(); assert.equal(await api.readWindowSystemContents(request), reply);
  assert.deepEqual(seen, [[DESKTOP_UI_CONTROL_CHANNELS.systemContents, request]]); assert.notEqual((seen[0] as unknown[])[1], request);
  for (const value of [{...request, sequence: 0}, {...request, commandId: "bad"}, {...request, systemId: "system.caller"},
    {...request, revisionId: "revision.caller"}, {...request, channel: "arbitrary"}, {...request, target: {...request.target, workspaceId: "../foreign"}},
    Object.defineProperty({...request}, "sequence", {get() {throw Error("Getter must not run.");}})]) {
    assert.equal(await api.readWindowSystemContents(value), undefined);
  }
  assert.equal(seen.length, 1);
  const failed = createDesktopPreloadApi({ipcRenderer: {async invoke() {throw Error("Synthetic private failure");}}});
  assert.equal(await failed.readWindowSystemContents(request), undefined);
});
