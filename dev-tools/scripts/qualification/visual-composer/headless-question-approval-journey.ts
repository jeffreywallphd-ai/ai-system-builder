/** Original permission controls only; this fixture never dispatches publication. */
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {expect, type Page} from "@playwright/test";
import {HEADLESS_CONTRACT_VERSION, readHeadlessPreparedAssetDraftChange, readHeadlessPreparedAssetDraftTransition,
  readHeadlessPlanReviewAgentResult, readHeadlessAssetDraftInputs, type HeadlessAssetDraftChange,
  type HeadlessAssetDraftTransition} from "../../../../modules/contracts/headless";
import {normalizeAssetId} from "../../../../modules/contracts/asset";
import {assetValue, assetApprovalUi, saveApprovedAssetStep, type AssetScope, type AssetToolCall} from "./headless-asset-workflow-journey";
export type QuestionApprovalFacts = Partial<Record<"publication_popup_whole" | "publication_popup_each" |
  "publication_chat_whole" | "publication_chat_each", boolean>>;

export async function qualifyQuestionPublicationApprovals(page: Page, call: AssetToolCall, scope: AssetScope, focus: () => Promise<void>,
  checkpoint: (stage: string) => void, facts: QuestionApprovalFacts) {
  // Create/review a harmless declarative draft through the original approvals.
  // Publication itself is never dispatched: this case qualifies permission UI.
  let prefix = "asset-create";
  const popup = assetApprovalUi(page, phase => checkpoint(`${prefix}.${phase}`));
  const ui = {...popup,
    async approve(fingerprint: string) {await focus(); await popup.approve(fingerprint);},
    async withdraw() {await focus(); await popup.withdraw();},
    async close() {await focus(); await popup.close();},
  };
  const definitionRef = {kind: "asset-definition-version" as const, id: normalizeAssetId(`qualification.question.${randomUUID()}`), version: "1.0.0"};
  const change: HeadlessAssetDraftChange = {kind: "create-studio", definitionRef,
    semanticDefinition: {assetType: "ui-component", assetFamily: "structural", displayName: "Synthetic question notice",
      description: "A declarative notice used only for this permission test.",
      configurationSchema: {strict: true, fields: [{fieldId: "text", valueKind: "string", label: "Notice", required: true}]},
      defaultConfiguration: {text: "Review the requested permissions before approving."}}};
  const createInput = {...scope, idempotencyKey: randomUUID(), change};
  const prepared = readHeadlessPreparedAssetDraftChange(assetValue(await call("aisb_asset_metadata", {...scope,
    selection: {kind: "prepare-draft-change", idempotencyKey: createInput.idempotencyKey, change}})),
    {version: HEADLESS_CONTRACT_VERSION, operation: "assets.prepare-draft-change", input: createInput});
  const created = await saveApprovedAssetStep(call, scope, prepared.proposal, ui, phase => checkpoint(`${prefix}.${phase}`));
  assert("operation" in created && created.operation === "assets.change-draft" && created.reference.kind === "studio");
  prefix = "asset-review";
  const review: HeadlessAssetDraftTransition = {kind: "review-studio", draftId: created.reference.draftId, expectedRevision: created.reference.revision};
  const reviewInput = {...scope, idempotencyKey: randomUUID(), change: review};
  const reviewPlan = readHeadlessPreparedAssetDraftTransition(assetValue(await call("aisb_asset_metadata", {...scope,
    selection: {kind: "prepare-draft-transition", idempotencyKey: reviewInput.idempotencyKey, change: review}})),
    {version: HEADLESS_CONTRACT_VERSION, operation: "assets.prepare-draft-transition", input: reviewInput});
  const reviewed = await saveApprovedAssetStep(call, scope, reviewPlan.proposal, ui, phase => checkpoint(`${prefix}.${phase}`));
  assert("operation" in reviewed && reviewed.operation === "assets.transition-draft" && reviewed.reference.kind === "studio" && reviewed.reference.draftStatus === "reviewed");
  const reference = reviewed.reference;
  for (const item of [
    {surface: "popup", mode: "whole-plan", fact: "publication_popup_whole"},
    {surface: "popup", mode: "each-change", fact: "publication_popup_each"},
    {surface: "chat", mode: "whole-plan", fact: "publication_chat_whole"},
    {surface: "chat", mode: "each-change", fact: "publication_chat_each"},
  ] as const) {
    const label = `publication-${item.surface}-${item.mode}`; checkpoint(`${label}.prepare`);
    const publish: HeadlessAssetDraftTransition = {kind: "publish-studio", draftId: reference.draftId, expectedRevision: reference.revision};
    const input = {...scope, idempotencyKey: randomUUID(), change: publish};
    const prepared = readHeadlessPreparedAssetDraftTransition(assetValue(await call("aisb_asset_metadata", {...scope,
      selection: {kind: "prepare-draft-transition", idempotencyKey: input.idempotencyKey, change: publish}})),
      {version: HEADLESS_CONTRACT_VERSION, operation: "assets.prepare-draft-transition", input});
    const steps = [prepared.proposal], preview = assetValue(await call("aisb_preview_build_plan", {...scope, steps}));
    assert(typeof preview.fingerprint === "string" && /^[a-f0-9]{64}$/.test(preview.fingerprint));
    const fingerprint = preview.fingerprint;
    const pending = readHeadlessPlanReviewAgentResult(await call("aisb_request_build_plan_approval", {...scope, fingerprint, steps}), fingerprint, 1);
    assert(pending.ok && pending.value.status === "pending" && pending.value.approvedSteps === 0);
    await focus(); checkpoint(`${label}.open`);
    await page.locator('button.ui-shell__settings-button[aria-label="Settings"]').click();
    const surface = item.surface === "popup" ? page.getByRole("dialog", {name: "Review plan requests", exact: true}) :
      page.getByRole("region", {name: "Plan approval chat", exact: true});
    await page.getByRole("button", {name: item.surface === "popup" ? "Review plan requests" : "Open plan approval chat", exact: true}).click();
    await surface.getByRole("button", {name: new RegExp("^Review request " + fingerprint.slice(0, 8) + " from Client ")}).click();
    const changes = surface.getByRole("list", {name: "Requested changes", exact: true});
    await expect(changes).toContainText("Publish a reviewed asset definition"); await expect(changes).toContainText(reference.draftId);
    await expect(changes).toContainText(`Saved revision: ${reference.revision}`);
    await expect(surface.getByRole("list", {name: "Permissions and limits", exact: true})).toContainText(/Limit of 1 (?:saved )?change for this plan\./);
    checkpoint(`${label}.approve`);
    await surface.getByRole("radio", {name: item.mode === "whole-plan" ? "Approve all listed changes" : "Approve each change separately", exact: true}).check();
    await focus(); await surface.getByRole("button", {name: item.mode === "whole-plan" ? "Approve all changes" : "Approve change 1", exact: true}).click();
    await expect.poll(async () => {
      const current = readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status", {...scope, fingerprint}), fingerprint, 1);
      return current.ok ? `${current.value.status}:${current.value.mode}:${current.value.approvedSteps}` : "unavailable";
    }).toBe(`approved:${item.mode}:1`);
    // A recorded permission is not publication. The original saved draft is
    // still reviewed and has the same revision; no approved-step call is made.
    const selection = {kind: "studio-draft" as const, draftId: reference.draftId};
    const draft = readHeadlessAssetDraftInputs(assetValue(await call("aisb_asset_metadata", {...scope,
      selection: {kind: "draft-inputs", query: selection}})),
      {version: HEADLESS_CONTRACT_VERSION, operation: "assets.draft-inputs", input: {...scope, selection}});
    assert(draft.kind === "studio-draft" && draft.draft.draftStatus === "reviewed" && draft.draft.revision === reference.revision);
    checkpoint(`${label}.withdraw`); await focus(); await surface.getByRole("button", {name: "Withdraw approval", exact: true}).click();
    await expect.poll(async () => {
      const current = readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status", {...scope, fingerprint}), fingerprint, 1);
      return current.ok ? current.value.status : "unavailable";
    }).toBe("revoked");
    await surface.getByRole("button", {name: item.surface === "popup" ? "Close plan review" : "Close plan approval chat", exact: true}).click();
    await expect(surface).toBeHidden(); facts[item.fact] = true;
  }
}

