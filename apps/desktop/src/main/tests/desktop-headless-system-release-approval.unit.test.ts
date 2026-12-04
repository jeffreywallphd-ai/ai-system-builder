import assert from "node:assert/strict";
import test from "node:test";
import {registerDesktopHeadlessPlanApprovalIpc} from "../desktopHeadlessPlanApprovalIpc";
import {createDesktopPreloadApi} from "../../preload/exposedApi";
import {publicSystemReleaseFixture} from "../../../../../modules/hosts/shared/composition/tests/headless-system-release-public.fixture";

for (const chat of [false, true]) test(`original standalone release ${chat ? "chat" : "popup"} approval crosses main and preload with exact v22 scope`, async t => {
  const f = await publicSystemReleaseFixture(t, "Desktop", "Core"), r = await f.review(); let usable = true;
  try {
    assert.ok((await r.submit()).ok); const handlers = new Map<string, (event: unknown, payload: unknown) => unknown>();
    registerDesktopHeadlessPlanApprovalIpc({ipcMain: {handle(channel, listener) {handlers.set(channel, listener as never);}}, getApprovals: () => f.popup,
      resolveWindow: () => usable ? {key: f, isUsable: () => usable} : undefined});
    const api = createDesktopPreloadApi({ipcRenderer: {async invoke(channel, payload) {const handle = handlers.get(channel); assert.ok(handle); return handle({}, payload);}}});
    const open = () => chat ? api.openHeadlessPlanChat(r.selection) : api.openHeadlessPlanApproval(r.selection), view = await open(); assert.ok(view);
    assert.deepEqual(view.preview, r.parsed.preview); assert.equal(view.preview.version, "aisb-build-plan-preview-v22");
    const step = view.preview.steps[0]; assert.equal(step.operation, "systems.approve-release"); if (step.operation !== "systems.approve-release") assert.fail("Exact release preview required.");
    assert.equal(step.input.recordedTest?.passed, 8); assert.equal(step.artifactIntegrity, "not-checked"); assert.equal(step.modelCalls, 0);
    const decision = {selection: r.selection, viewId: view.viewId, expectedRevision: view.state.revision,
      decision: chat ? {kind: "approve" as const, mode: "each-change" as const, step: 1} : {kind: "approve" as const, mode: "whole-plan" as const}};
    const approved = await (chat ? api.decideHeadlessPlanChat(decision) : api.decideHeadlessPlanApproval(decision)); assert.ok(approved);
    const result = await r.runAt(approved.revision); assert.ok(result?.result.ok); assert.equal(result.result.value.kind, "committed");
    usable = false; assert.equal(await open(), undefined);
  } finally {await f.cleanup();}
});
