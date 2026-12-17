import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {test} from "node:test";

import {isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal,
  type DesktopPlanApprovalDecision} from "../../../../../modules/contracts/headless";
import {createWorkspaceId} from "../../../../../modules/contracts/workspace";
import type {composeDesktopHeadlessPlanApprovals} from "../../../../../modules/hosts/desktop/composition/composeDesktopHeadlessPlanApprovals";
import {createDesktopPreloadApi} from "../../preload/exposedApi";
import {registerDesktopHeadlessPlanApprovalIpc} from "../desktopHeadlessPlanApprovalIpc";

test("Desktop main and preload preserve the scoped Workspace review and its decision channel", async () => {
  const hostIncarnationId = randomUUID();
  assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
  const workspaceId = createWorkspaceId("workspace.current");
  const plan = parseHeadlessBuildPlanProposal({hostIncarnationId, workspaceId, steps: [{operation: "workspaces.apply-action",
    idempotencyKey: randomUUID(), kind: "select", targetWorkspaceId: "workspace.next", foundation: null}]}, hostIncarnationId,
  {allowLocalFileSave: false, allowWorkspaceActions: true});
  assert.ok(plan.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(plan.preview)).digest("hex");
  const selection = {workspaceId, registeredClientId: randomUUID(), fingerprint};
  const state = {revision: 1, stepCount: 1, approvedSteps: 0, expiresAt: Date.now() + 60_000, status: "pending"} as const;
  const handlers = new Map<string, (event: unknown, body: unknown) => unknown>();
  let current = true, changed = false;
  const decisions: unknown[] = [];
  const service: ReturnType<typeof composeDesktopHeadlessPlanApprovals> = {
    async list() {return {ok: true, requests: []};},
    async open(selected, caller) {
      assert.deepEqual(selected, selection);
      assert.equal(caller.isCurrent(), true);
      const preview = changed ? {...plan.preview, steps: plan.preview.steps.map(step => ({...step,
        input: {...step.input, targetWorkspaceId: "workspace.different"}}))} as typeof plan.preview : plan.preview;
      return {ok: true, snapshot: {preview, state}};
    },
    async decide(selected, raw, caller) {
      assert.deepEqual(selected, selection);
      decisions.push([caller.channel, raw]);
      return {ok: true, state: {...state, revision: 2, status: "approved", approvedSteps: 1, mode: "each-change", lastChannel: caller.channel}};
    },
  };
  const key = {};
  registerDesktopHeadlessPlanApprovalIpc({ipcMain: {handle(channel, listener) {handlers.set(channel, listener as never);}},
    getApprovals: () => service, resolveWindow: () => current ? {key, isUsable: () => current} : undefined});
  const api = createDesktopPreloadApi({ipcRenderer: {async invoke(channel, payload) {
    const handler = handlers.get(channel);
    assert.ok(handler);
    return handler({}, payload);
  }}});
  changed = true;
  assert.equal(await api.openHeadlessPlanApproval(selection), undefined);
  changed = false;
  const view = await api.openHeadlessPlanApproval(selection);
  assert.ok(view);
  assert.deepEqual(view.preview, plan.preview);
  const decision: DesktopPlanApprovalDecision = {selection, viewId: view.viewId, expectedRevision: 1,
    decision: {kind: "approve", mode: "each-change", step: 1}};
  assert.equal(await api.decideHeadlessPlanChat(decision), undefined);
  assert.deepEqual(decisions, []);
  assert.ok(await api.decideHeadlessPlanApproval(decision));
  assert.deepEqual(decisions, [["app-popup", {fingerprint, expectedRevision: 1, decision: decision.decision}]]);
  current = false;
  assert.equal(await api.openHeadlessPlanApproval(selection), undefined);
});
