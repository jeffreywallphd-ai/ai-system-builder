import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {registerDesktopHeadlessPlanApprovalIpc} from "../desktopHeadlessPlanApprovalIpc";
import {createDesktopPreloadApi} from "../../preload/exposedApi";
import {createWorkspaceId} from "../../../../../modules/contracts/workspace";
import {isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal,
  type DesktopPlanApprovalDecision} from "../../../../../modules/contracts/headless";

function fixture(operation: "models.generate-image" | "models.import-images") {
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const workspaceId = createWorkspaceId("workspace.image-ipc"), updatedAt = "2026-11-27T00:00:00.000Z";
  const step = operation === "models.generate-image" ? {operation, idempotencyKey: randomUUID(), name: "Synthetic image",
    model: {modelRecordId: "model.image", updatedAt}, checkpointReference: {workspaceId, modelRecordId: "model.image", updatedAt,
      fileName: "image.safetensors", byteLength: 1024, sha256: "a".repeat(64)}, promptDigest: "sha256:" + "b".repeat(64),
    settings: {width: 64, height: 64, steps: 1, cfg: 1, seed: 0, numImages: 1, sampler: "euler", scheduler: "normal", denoise: 1}}
    : {operation, idempotencyKey: randomUUID(), name: "Synthetic saved image", taskId: randomUUID(), reviewDigest: "sha256:" + "b".repeat(64),
      images: [{index: 0, mediaType: "image/png", width: 64, height: 64, byteLength: 1024, sha256: "a".repeat(64)}]};
  const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId: host, workspaceId, steps: [step]}, host,
    {allowLocalFileSave: false, allowModelImageGeneration: true, allowModelImageImport: true}); assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"),
    selection = {workspaceId, registeredClientId: randomUUID(), fingerprint};
  const state = {fingerprint, revision: 1, stepCount: 1, approvedSteps: 0, expiresAt: Date.now() + 60_000, status: "pending" as const};
  let live = true, changed = false, deciderAllowed = true, expire = false, late = false, decisions = 0, opens = 0;
  const channels: string[] = [];
  const service = {async open(actual: unknown, caller: any) {
    assert.deepEqual(actual, selection); assert.equal(caller.isCurrent(), true); opens++;
    if (late) live = false;
    return {ok: true, snapshot: {preview: changed ? {...parsed.preview, steps: []} : parsed.preview,
      state: expire ? {...state, expiresAt: Date.now() - 1} : state}};
  }, async decide(_selection: unknown, request: any, caller: any) {
    decisions++; channels.push(caller.channel);
    return deciderAllowed ? {ok: true, state: {...state, revision: request.expectedRevision + 1,
      approvedSteps: request.decision.kind === "approve" ? 1 : 0,
      status: request.decision.kind === "approve" ? "approved" : request.decision.kind === "deny" ? "denied" : "revoked",
      ...(request.decision.kind === "approve" ? {mode: request.decision.mode} : {})}} : {ok: false, code: "forbidden"};
  }};
  let selectedService = service;
  const key = {}, handlers = new Map<string, (event: unknown, payload: any) => any>();
  registerDesktopHeadlessPlanApprovalIpc({ipcMain: {handle(channel, listener) {handlers.set(channel, listener as any);}},
    getApprovals: () => selectedService as never, resolveWindow: () => live ? {key, isUsable: () => live} : undefined});
  const api = createDesktopPreloadApi({ipcRenderer: {async invoke(channel, payload) {const handler = handlers.get(channel); assert.ok(handler); return handler({}, payload);}}});
  return {api, selection, state, channels, service, get counts() {return {decisions, opens};},
    setLive(value: boolean) {live = value;}, setChanged(value: boolean) {changed = value;}, setAllowed(value: boolean) {deciderAllowed = value;},
    setExpired(value: boolean) {expire = value;}, setLate(value: boolean) {late = value;},
    replaceService() {selectedService = {...service};}};
}

for (const operation of ["models.generate-image", "models.import-images"] as const)
for (const chat of [false, true]) test(`${operation} ${chat ? "chat" : "popup"} bridge refuses stale, cross-channel and unavailable image decisions`, async () => {
  const f = fixture(operation), open = chat ? f.api.openHeadlessPlanChat : f.api.openHeadlessPlanApproval,
    decide = chat ? f.api.decideHeadlessPlanChat : f.api.decideHeadlessPlanApproval,
    otherDecide = chat ? f.api.decideHeadlessPlanApproval : f.api.decideHeadlessPlanChat;
  const view = await open(f.selection); assert.ok(view);
  const request: DesktopPlanApprovalDecision = {selection: f.selection, viewId: view.viewId, expectedRevision: 1,
    decision: {kind: "approve", mode: "whole-plan"}};
  assert.equal(await otherDecide(request), undefined);
  assert.equal(await decide({...request, expectedRevision: 2}), undefined);
  assert.equal(await decide({...request, viewId: randomUUID()}), undefined);
  assert.equal(await decide({...request, selection: {...f.selection, registeredClientId: randomUUID()}}), undefined);
  assert.equal(f.counts.decisions, 0);
  const replacement = await open(f.selection); assert.ok(replacement);
  assert.equal(await decide(request), undefined, "An earlier view cannot borrow its replacement.");
  const fresh = {...request, viewId: replacement.viewId};
  f.setAllowed(false); assert.equal(await decide(fresh), undefined); assert.equal(f.counts.decisions, 1);
  f.setAllowed(true);
  const negative = await open(f.selection); assert.ok(negative);
  assert.ok(await decide({...request, viewId: negative.viewId, decision: {kind: "deny"}}));
  assert.deepEqual(f.channels, [chat ? "authenticated-chat" : "app-popup", chat ? "authenticated-chat" : "app-popup"]);
  f.setLive(false); assert.equal(await open(f.selection), undefined); assert.equal(await decide(fresh), undefined);
});

for (const operation of ["models.generate-image", "models.import-images"] as const)
test(`${operation} bridge refuses changed, expired and late image views without a decision`, async () => {
  const f = fixture(operation);
  f.setChanged(true); assert.equal(await f.api.openHeadlessPlanApproval(f.selection), undefined);
  f.setChanged(false); f.setExpired(true); assert.equal(await f.api.openHeadlessPlanChat(f.selection), undefined);
  f.setExpired(false); f.setLate(true); assert.equal(await f.api.openHeadlessPlanApproval(f.selection), undefined);
  f.setLate(false); f.setLive(true);
  const view = await f.api.openHeadlessPlanChat(f.selection); assert.ok(view);
  f.replaceService(); assert.equal(await f.api.decideHeadlessPlanChat({selection: f.selection, viewId: view.viewId,
    expectedRevision: 1, decision: {kind: "approve", mode: "each-change", step: 1}}), undefined);
  assert.equal(f.counts.decisions, 0);
  let hooks = 0;
  const active = Object.defineProperty({...f.selection}, "fingerprint", {enumerable: true, get() {hooks++; return f.selection.fingerprint;}});
  assert.equal(await f.api.openHeadlessPlanChat(active), undefined); assert.equal(hooks, 0);
});
