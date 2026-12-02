import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {registerDesktopHeadlessPlanApprovalIpc} from "../desktopHeadlessPlanApprovalIpc";
import {createDesktopPreloadApi} from "../../preload/exposedApi";
import {createManagedBrowserConsentClient} from "../../../../thin-client/src/features/workspace/api/managedBrowserConsentClient";
import {publicSystemDesignFixture} from "../../../../../modules/hosts/shared/composition/tests/headless-system-design-public-save.fixture";

for (const chat of [false, true]) test(`original System design ${chat ? "chat" : "popup"} approval survives main, preload and Managed client codecs`, async t => {
  const f = await publicSystemDesignFixture(t, "Desktop", "Core", true, true), p = await f.propose(); assert.ok(p.submitted.ok);
  let usable = true;
  const handlers = new Map<string, (event: unknown, payload: unknown) => unknown>();
  registerDesktopHeadlessPlanApprovalIpc({ipcMain: {handle(channel, listener) {handlers.set(channel, listener as never);}},
    getApprovals: () => f.popup, resolveWindow: () => usable ? {key: f, isUsable: () => usable} : undefined});
  const api = createDesktopPreloadApi({ipcRenderer: {async invoke(channel, payload) {
    const handle = handlers.get(channel); assert.ok(handle); return handle({}, payload);
  }}});
  const open = () => chat ? api.openHeadlessPlanChat(p.selection) : api.openHeadlessPlanApproval(p.selection);
  const view = await open(); assert.ok(view); assert.deepEqual(view.preview, p.parsed.preview);
  assert.equal(view.preview.steps[0].operation, "systems.apply-edits");
  if (view.preview.steps[0].operation !== "systems.apply-edits") assert.fail("Expected design preview");
  assert.equal(view.preview.steps[0].input.summary.removedInstanceCount, 2);
  assert.deepEqual(view.preview.steps[0].requiredScopes, ["workspace:read", "asset:read", "asset:write"]);
  const tab = {target: {...f.document, windowId: randomUUID()}, proof: "a".repeat(43)};
  const browser = createManagedBrowserConsentClient("org.synthetic", async () => Response.json(view));
  assert.deepEqual(await browser.openPlanApproval(tab, p.selection, new AbortController().signal, chat), view);
  const changed = createManagedBrowserConsentClient("org.synthetic", async () => Response.json({...view, preview: {...view.preview, steps: []}}));
  assert.equal(await changed.openPlanApproval(tab, p.selection, new AbortController().signal, chat), undefined);
  const decision = {selection: p.selection, viewId: view.viewId, expectedRevision: view.state.revision,
    decision: chat ? {kind: "approve" as const, mode: "each-change" as const, step: 1} : {kind: "approve" as const, mode: "whole-plan" as const}};
  const approved = await (chat ? api.decideHeadlessPlanChat(decision) : api.decideHeadlessPlanApproval(decision)); assert.ok(approved);
  assert.ok((await p.runAt(approved.revision))?.result.ok);
  usable = false; assert.equal(await open(), undefined);
});
