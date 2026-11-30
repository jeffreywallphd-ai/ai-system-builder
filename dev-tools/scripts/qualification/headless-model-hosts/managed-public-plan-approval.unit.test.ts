import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {parseHeadlessBuildPlanProposal, readDesktopPlanApprovalView, type HeadlessHostIncarnationId} from "../../../../modules/contracts/headless";
import {createOrganizationId} from "../../../../modules/contracts/organization";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {composeManagedBrowserConsent} from "../../../../modules/hosts/server/composition/composeManagedBrowserConsent";
import {approveManagedPublicPlan} from "./managed-public-plan-approval";

function fixture() {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("approval.fixture");
  const registeredClientId = randomUUID(), organizationId = createOrganizationId("approval.organization");
  const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId, workspaceId,
    steps: [{operation: "systems.create", name: "Synthetic approval", templateId: "reference.secured-data-review@1.0.0", idempotencyKey: randomUUID()}]}, hostIncarnationId);
  assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
  const state = {time: 1_000, current: true, allowed: true, revision: 7, malformed: false, failPublication: false,
    failDecision: false, withdrawDuringOpen: false, decisions: 0, plans: 0, publications: 0, expectedRevisions: [] as number[]};
  const service = composeManagedBrowserConsent({hostIncarnationId, now: () => state.time, authorize: async () => state.allowed,
    // Controlled plan replies; the document/credential/lifetime owner is real.
    planApprovals: async (request, _identity, documentCurrent, requestCurrent, channel) => {
      assert.equal(channel, "app-popup"); state.plans++;
      const current = () => state.current && documentCurrent() && requestCurrent();
      const publishIfCurrent = async (publish: () => boolean) => {
        if (!current() || state.failPublication) return false; state.publications++; return publish();
      };
      if (request.operation === "open") {
        const view = readDesktopPlanApprovalView({selection: request.selection, viewId: randomUUID(), preview: parsed.preview,
          state: {fingerprint, revision: state.revision, stepCount: 1, expiresAt: 1_000_000, status: "pending", approvedSteps: 0}}, request.selection);
        assert.ok(view);
        if (state.withdrawDuringOpen) state.current = false;
        return {ok: true, value: state.malformed ? {...view, viewId: "invalid"} : view, canPublish: current, publishIfCurrent};
      }
      if (request.operation === "decide") {
        state.decisions++; state.expectedRevisions.push(request.decision.expectedRevision);
        if (state.failDecision) return {ok: false, code: "forbidden"};
        assert.equal(request.decision.expectedRevision, state.revision);
        return {ok: true, value: {fingerprint, revision: state.revision + 1, stepCount: 1, expiresAt: 1_000_000,
          status: "approved", approvedSteps: 1, mode: "whole-plan"}, canPublish: current, publishIfCurrent};
      }
      return {ok: false, code: "forbidden"};
    },
  });
  const binding = {sameCredential(value: unknown) {return value === binding;}};
  const browser = {purpose: "browser" as const, organizationId, principalId: "synthetic-owner", registeredClientId: randomUUID(),
    credentialBinding: binding, isCurrent: () => state.current};
  const documents: {identity: typeof browser; target: unknown; proof: unknown}[] = [];
  const consent = {...service, async register(...args: Parameters<typeof service.register>) {
    const registered = await service.register(...args);
    if (registered?.target && registered.proof) documents.push({identity: args[0] as typeof browser, target: registered.target, proof: registered.proof});
    return registered;
  }};
  const approve = () => approveManagedPublicPlan({consent, browser, workspaceId, registeredClientId, fingerprint, isCurrent: () => state.current});
  return {state, service, consent, browser, workspaceId, registeredClientId, fingerprint, documents, approve};
}

test("expired original document is refused; each separate approval obtains and retires a fresh original document", async () => {
  const f = fixture();
  try {
    const old = await f.service.register(f.browser, f.workspaceId, () => true); assert.ok(old?.target && old.proof);
    const tab = {identity: f.browser, target: old.target, proof: old.proof};
    f.state.time += 12_001;
    assert.equal(await f.service.planApproval!(tab, {operation: "open", document: old.target,
      selection: {workspaceId: f.workspaceId, registeredClientId: f.registeredClientId, fingerprint: f.fingerprint}}, () => true), undefined);
    assert.equal(f.state.plans, 0, "Expired proof must not reach plan authorization.");
    await f.approve(); f.state.time += 30_000; await f.approve();
    assert.equal(f.state.decisions, 2); assert.deepEqual(f.state.expectedRevisions, [7, 7]);
    assert.equal(f.documents.length, 2); assert.notDeepEqual(f.documents[0]!.target, f.documents[1]!.target);
    for (const document of f.documents) assert.deepEqual(await f.service.observe(document, () => true), {status: "unavailable"});
  } finally {f.service.close();}
});

test("malformed views, refused reply publication and denied decisions retire only the new document", async () => {
  for (const mode of ["malformed", "failPublication", "failDecision"] as const) {
    const f = fixture(); f.state[mode] = true;
    try {
      await assert.rejects(f.approve()); assert.equal(f.documents.length, 1);
      assert.deepEqual(await f.service.observe(f.documents[0]!, () => true), {status: "unavailable"});
      assert.equal(f.state.decisions, mode === "failDecision" ? 1 : 0);
    } finally {f.service.close();}
  }
});

test("original currentness and role refusal cannot be replaced by a new registration", async () => {
  for (const mode of ["current", "allowed", "withdrawDuringOpen"] as const) {
    const f = fixture(); if (mode === "withdrawDuringOpen") f.state.withdrawDuringOpen = true; else f.state[mode] = false;
    try {await assert.rejects(f.approve()); assert.equal(f.state.decisions, 0);}
    finally {f.service.close();}
  }
});
