import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {setTimeout as pause} from "node:timers/promises";
import type {Client} from "@modelcontextprotocol/client";
import type {Page} from "@playwright/test";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, readHeadlessAssetInventory,
  readHeadlessAssetRecord, readHeadlessAssetPlanInputs, readHeadlessPreparedAssetDraftChange,
  readHeadlessPreparedAssetDraftTransition, readHeadlessPreparedAssetPlanChange,
  readHeadlessPlanReviewAgentResult, readHeadlessPlanStepResult, readUiPresentationIntent,
  type HeadlessAssetDraftChange, type HeadlessAssetDraftTransition, type HeadlessAssetPlanChange,
  type HeadlessHostIncarnationId} from "../../../../modules/contracts/headless";
import {isWorkspaceId, type WorkspaceId} from "../../../../modules/contracts/workspace";
import {normalizeAssetId} from "../../../../modules/contracts/asset";

export type AssetToolCall = (name: string, input?: Record<string, unknown>) => Promise<Record<string, unknown>>;
export type AssetScope = {hostIncarnationId: HeadlessHostIncarnationId; workspaceId: WorkspaceId};
export type AssetApprovalUi = {approve(fingerprint: string): Promise<void>; withdraw(): Promise<void>; close(): Promise<void>};
const capabilities = {allowLocalFileSave: false, allowAssetPlanChanges: true,
  allowAssetDraftChanges: true, allowAssetDraftTransitions: true} as const;

export function assetObject(value: unknown): Record<string, unknown> {
  assert.ok(value && typeof value === "object" && !Array.isArray(value));
  assert.equal(Object.getPrototypeOf(value), Object.prototype);
  return value as Record<string, unknown>;
}
export function assetValue(result: Record<string, unknown>) {
  assert.equal(result.ok, true, "The original Asset operation did not succeed.");
  return assetObject(result.value);
}
/** One bounded SDK call. Never print a provider reply, semantic body or token. */
export async function callAssetFeatureTool(client: Pick<Client, "callTool">, name: string, input: Record<string, unknown> = {}) {
  const result = await client.callTool({name, arguments: input}, {timeout: 8_000});
  assert.notEqual(result.isError, true);
  assert.ok(result.content?.length === 1 && result.content[0].type === "text");
  assert.ok(Buffer.byteLength(result.content[0].text, "utf8") <= 64 * 1024);
  return assetObject(JSON.parse(result.content[0].text));
}
export function assertAssetDenied(result: Record<string, unknown>, codes: readonly string[]) {
  assert.deepEqual(Object.keys(result).sort(), ["code", "ok"]);
  assert.equal(result.ok, false);
  assert.ok(typeof result.code === "string" && codes.includes(result.code), "The expected denial did not occur.");
}
export async function observeAssetState<T>(read: () => Promise<T | undefined>): Promise<T> {
  for (let attempt = 0; attempt < 30; attempt++) {
    const value = await read();
    if (value !== undefined) return value;
    await pause(200);
  }
  throw new Error("The bounded Asset observation did not become ready.");
}

/** Original popup, real controls. An answer is not synthesized in storage. */
export function assetApprovalUi(page: Page): AssetApprovalUi {
  const dialog = page.getByRole("dialog", {name: "Review plan requests", exact: true});
  return {
    async approve(fingerprint) {
      await page.locator('button.ui-shell__settings-button[aria-label="Settings"]').click();
      await page.getByRole("heading", {name: "Settings", exact: true}).waitFor();
      await page.getByRole("button", {name: "Review plan requests", exact: true}).click();
      await dialog.getByRole("button", {name: new RegExp("^Review request " + fingerprint.slice(0, 8) + " from Client ")}).click();
      await dialog.getByRole("list", {name: "Requested changes"}).waitFor();
      await dialog.getByRole("list", {name: "Permissions and limits"})
        .getByText("Limit of 1 saved change for this plan.", {exact: true}).waitFor();
      await dialog.getByRole("radio", {name: "Approve all listed changes"}).check();
      await dialog.getByRole("button", {name: "Approve all changes", exact: true}).click();
    },
    async withdraw() {await dialog.getByRole("button", {name: "Withdraw approval", exact: true}).click();},
    async close() {await page.keyboard.press("Escape"); await dialog.waitFor({state: "hidden"});},
  };
}

/** Every mutation gets its own exact proposal, original popup approval, replay
 * and revocation check. An unconfirmed write never starts a new mutation. */
export async function saveApprovedAssetStep(call: AssetToolCall, scope: AssetScope,
  proposal: Record<string, unknown>, ui: AssetApprovalUi) {
  const steps = [proposal];
  const preview = assetValue(await call("aisb_preview_build_plan", {...scope, steps}));
  assert.ok(typeof preview.fingerprint === "string" && /^[a-f0-9]{64}$/.test(preview.fingerprint));
  const fingerprint = preview.fingerprint;
  const submitted = readHeadlessPlanReviewAgentResult(await call("aisb_request_build_plan_approval", {...scope, steps, fingerprint}), fingerprint, 1);
  assert.ok(submitted.ok && submitted.value.status === "pending");
  const run = (approvalRevision: number) => call("aisb_run_approved_build_step", {...scope, fingerprint, approvalRevision, step: 1});
  assertAssetDenied(await run(submitted.value.revision), ["headless.operation-unconfirmed"]);
  await ui.approve(fingerprint);
  const status = readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status", {...scope, fingerprint}), fingerprint, 1);
  assert.ok(status.ok && status.value.status === "approved" && status.value.approvedSteps === 1);
  const target = {...scope, fingerprint, approvalRevision: status.value.revision, step: 1};
  const saved = readHeadlessPlanStepResult(await run(status.value.revision), target, capabilities);
  assert.ok(saved.ok && saved.value.kind === "committed" && "operation" in saved.value);
  const replay = readHeadlessPlanStepResult(await run(status.value.revision), target, capabilities);
  assert.ok(replay.ok && replay.value.kind === "replayed");
  assert.deepEqual(replay.value.reference, saved.value.reference);
  await ui.withdraw();
  const withdrawn = readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status", {...scope, fingerprint}), fingerprint, 1);
  assert.ok(withdrawn.ok && withdrawn.value.status === "revoked");
  assertAssetDenied(await run(status.value.revision), ["headless.operation-unconfirmed"]);
  await ui.close();
  return saved.value;
}

/** Only synthetic declarative content; no executable source or provider work. */
export async function runAssetAuthoringJourney(input: {call: AssetToolCall; workspaceId: string; ui: AssetApprovalUi;
  stage(value: string): void; evidence: Record<string, boolean>}) {
  const {call, ui, evidence, stage} = input;
  const described = assetValue(await call("aisb_host_describe"));
  assert.ok(isHeadlessHostIncarnationId(described.hostIncarnationId) && isWorkspaceId(input.workspaceId));
  const scope: AssetScope = {hostIncarnationId: described.hostIncarnationId, workspaceId: input.workspaceId};
  const metadata = (selection: Record<string, unknown>) => call("aisb_asset_metadata", {...scope, selection});
  stage("versioned-catalog");
  const inventory = readHeadlessAssetInventory(assetValue(await metadata({kind: "list", limit: 32})), {...scope, limit: 32});
  assert.ok(inventory && inventory.assets.length > 0);
  const definitionRef = inventory.assets[0].definitionRef;
  assert.ok(readHeadlessAssetRecord(assetValue(await metadata({kind: "definition", definitionRef})), {...scope, definitionRef}));
  evidence.exact_catalog_version_read = true;
  stage("create-custom-draft");
  const customRef = {kind: "asset-definition-version" as const, id: normalizeAssetId(`qualification.notice.${randomUUID()}`), version: "1.0.0"};
  const change: HeadlessAssetDraftChange = {kind: "create-studio", definitionRef: customRef,
    semanticDefinition: {assetType: "tool", assetFamily: "behavioral", displayName: "Synthetic review notice",
      description: "Declarative review notice for a synthetic source and report workflow."}};
  const inputChange = {...scope, idempotencyKey: randomUUID(), change};
  const prepared = readHeadlessPreparedAssetDraftChange(assetValue(await metadata({kind: "prepare-draft-change", idempotencyKey: inputChange.idempotencyKey, change})),
    {version: HEADLESS_CONTRACT_VERSION, operation: "assets.prepare-draft-change", input: inputChange});
  const created = await saveApprovedAssetStep(call, scope, prepared.proposal, ui);
  assert.ok(created.operation === "assets.change-draft" && created.reference.kind === "studio");
  assert.deepEqual(created.reference.definitionRef, customRef);
  evidence.custom_draft_saved_with_own_approval = true;
  let reference = created.reference;
  for (const kind of ["review-studio", "publish-studio"] as const) {
    stage(kind);
    const change: HeadlessAssetDraftTransition = {kind, draftId: reference.draftId, expectedRevision: reference.revision};
    const transitionInput = {...scope, idempotencyKey: randomUUID(), change};
    const transition = readHeadlessPreparedAssetDraftTransition(assetValue(await metadata({kind: "prepare-draft-transition",
      idempotencyKey: transitionInput.idempotencyKey, change})),
      {version: HEADLESS_CONTRACT_VERSION, operation: "assets.prepare-draft-transition", input: transitionInput});
    const saved = await saveApprovedAssetStep(call, scope, transition.proposal, ui);
    assert.ok(saved.operation === "assets.transition-draft" && saved.reference.kind === "studio");
    assert.deepEqual(saved.reference.definitionRef, customRef);
    assert.equal(saved.reference.draftStatus, kind === "review-studio" ? "reviewed" : "published");
    reference = {...reference, revision: saved.reference.revision, updatedAt: saved.reference.updatedAt};
    evidence[kind === "review-studio" ? "separate_review_approved" : "separate_publication_approved"] = true;
  }
  stage("published-definition");
  assert.ok(readHeadlessAssetRecord(assetValue(await metadata({kind: "definition", definitionRef: customRef})), {...scope, definitionRef: customRef}));
  evidence.published_exact_definition_read = true;
  stage("plan-projections");
  const projectionQuery = {kind: "projections" as const, limit: 32};
  const projections = readHeadlessAssetPlanInputs(assetValue(await metadata({kind: "plan-inputs", query: projectionQuery})),
    {version: HEADLESS_CONTRACT_VERSION, operation: "assets.plan-inputs", input: {...scope, selection: projectionQuery}});
  assert.ok(projections.kind === "projections");
  const custom = projections.projections.find(p => p.effectiveAssetReference?.id === customRef.id && p.effectiveAssetReference.version === customRef.version);
  const existing = projections.projections.find(p => p.projectionId !== custom?.projectionId && p.status === "ready");
  assert.ok(custom && existing, "The original host must expose selectable custom and existing projections.");
  stage("compose-custom-plan");
  const build: HeadlessAssetPlanChange = {kind: "build", name: "Synthetic source and review notice", assets: [
    {projectionId: existing.projectionId, role: "data-source"}, {projectionId: custom.projectionId, role: "processor"}],
    connections: [{sourceProjectionId: existing.projectionId, targetProjectionId: custom.projectionId, relationshipKind: "feeds-into"}]};
  const planInput = {...scope, idempotencyKey: randomUUID(), change: build};
  const planProposal = readHeadlessPreparedAssetPlanChange(assetValue(await metadata({kind: "prepare-plan-change",
    idempotencyKey: planInput.idempotencyKey, change: build})),
    {version: HEADLESS_CONTRACT_VERSION, operation: "assets.prepare-plan-change", input: planInput});
  const savedPlan = await saveApprovedAssetStep(call, scope, planProposal.proposal, ui);
  assert.ok(savedPlan.operation === "assets.change-plan");
  const query = {kind: "plan" as const, planId: savedPlan.reference.planId};
  const readback = readHeadlessAssetPlanInputs(assetValue(await metadata({kind: "plan-inputs", query})),
    {version: HEADLESS_CONTRACT_VERSION, operation: "assets.plan-inputs", input: {...scope, selection: query}});
  assert.ok(readback.kind === "plan" && readback.plan.nodes.length === 2 && readback.plan.relationships.length === 1);
  assert.ok(readback.plan.nodes.some(node => node.projectionId === custom.projectionId));
  evidence.custom_asset_used_in_saved_plan = true;
  const validate: HeadlessAssetPlanChange = {kind: "validate", planId: savedPlan.reference.planId};
  const validateInput = {...scope, idempotencyKey: randomUUID(), change: validate};
  const validationProposal = readHeadlessPreparedAssetPlanChange(assetValue(await metadata({kind: "prepare-plan-change",
    idempotencyKey: validateInput.idempotencyKey, change: validate})),
    {version: HEADLESS_CONTRACT_VERSION, operation: "assets.prepare-plan-change", input: validateInput});
  const validated = await saveApprovedAssetStep(call, scope, validationProposal.proposal, ui);
  assert.ok(validated.operation === "assets.change-plan");
  evidence.saved_plan_validated_without_execution = true;
  const draftIntent = readUiPresentationIntent({action: "show-asset", assetTarget: {kind: "studio-draft", draftId: reference.draftId,
    expectedRevision: reference.revision}});
  const planIntent = readUiPresentationIntent({action: "show-asset", assetTarget: {kind: "validation", planId: validated.reference.planId,
    planUpdatedAt: validated.reference.updatedAt}});
  assert.ok(draftIntent?.action === "show-asset" && planIntent?.action === "show-asset");
  return {scope, draftIntent, planIntent, customRef, draftReference: reference, planReference: validated.reference};
}
