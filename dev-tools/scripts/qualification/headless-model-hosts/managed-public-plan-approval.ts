/** Source-owned test approval: each independent action uses a new document. */
import assert from "node:assert/strict";
import {readDesktopPlanApprovalView, readHeadlessPlanReviewAgentResult} from "../../../../modules/contracts/headless";
import type {composeManagedBrowserConsent} from "../../../../modules/hosts/server/composition/composeManagedBrowserConsent";

type Consent = ReturnType<typeof composeManagedBrowserConsent>;
export async function approveManagedPublicPlan(options: {
  consent: Pick<Consent, "register" | "planApproval" | "disconnect">;
  browser: Parameters<Consent["register"]>[0]; workspaceId: Parameters<Consent["register"]>[1];
  registeredClientId: string; fingerprint: string; isCurrent: () => boolean;
}) {
  const {consent, browser, workspaceId, registeredClientId, fingerprint, isCurrent} = options;
  assert.ok(consent.planApproval && isCurrent());
  const registered = await consent.register(browser, workspaceId, isCurrent);
  assert.ok(registered?.target && registered.proof);
  const tab = {identity: browser, target: registered.target, proof: registered.proof};
  try {
    const selection = {workspaceId, registeredClientId, fingerprint};
    const opened = await consent.planApproval(tab, {operation: "open", document: tab.target, selection}, isCurrent, "app-popup");
    assert.ok(opened && opened.canPublish());
    const view = readDesktopPlanApprovalView(opened.value, selection,
      {allowLocalFileSave: false, allowModelTraining: true, allowModelTrainingSave: true});
    assert.ok(view && view.state.status === "pending");
    if (opened.publishIfCurrent) assert.equal(await opened.publishIfCurrent(() => true), true);
    const decision = await consent.planApproval(tab, {operation: "decide", document: tab.target,
      decision: {selection, viewId: view.viewId, expectedRevision: view.state.revision,
        decision: {kind: "approve", mode: "whole-plan"}}}, isCurrent, "app-popup");
    assert.ok(decision && decision.canPublish());
    const receipt = readHeadlessPlanReviewAgentResult({ok: true, value: decision.value}, fingerprint, view.state.stepCount);
    assert.ok(receipt.ok && receipt.value.status === "approved" && receipt.value.mode === "whole-plan"
      && receipt.value.revision === view.state.revision + 1);
    if (decision.publishIfCurrent) assert.equal(await decision.publishIfCurrent(() => true), true);
  } finally {
    // This retires only the newly registered document, never a previous proof.
    consent.disconnect(tab);
  }
}
