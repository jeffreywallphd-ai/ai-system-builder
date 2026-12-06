import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {types} from "node:util";
import {setTimeout as pause} from "node:timers/promises";
import type {Client} from "@modelcontextprotocol/client";
import type {Page} from "@playwright/test";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_PLAN_STEP_CLIENT_TIMEOUT_MS, isHeadlessHostIncarnationId, readHeadlessAssetInventory,
  readHeadlessAssetRecord, readHeadlessPreparedAssetDraftChange,
  readHeadlessPreparedAssetDraftTransition, readHeadlessAssetCompositionPreview, readHeadlessAssetCompositionPreviewRequest,
  readHeadlessPlanReviewAgentResult, readHeadlessPlanStepResult, readHeadlessAuthoringWireResult, readUiPresentationIntent,
  type HeadlessAssetDraftChange, type HeadlessAssetDraftTransition, type HeadlessAssetCandidate,
  type HeadlessHostIncarnationId} from "../../../../modules/contracts/headless";
import {isWorkspaceId, type WorkspaceId} from "../../../../modules/contracts/workspace";
import {normalizeAssetId, normalizeAssetVersion, ASSET_VALIDATION_ISSUE_CATEGORIES, type AssetReference} from "../../../../modules/contracts/asset";
import type {SystemBuilderRevision} from "../../../../modules/contracts/system-builder";

export type AssetToolCall = (name: string, input?: Record<string, unknown>) => Promise<Record<string, unknown>>;
export type AssetScope = {hostIncarnationId: HeadlessHostIncarnationId; workspaceId: WorkspaceId};
export type AssetApprovalUi = {approve(fingerprint: string): Promise<void>; withdraw(): Promise<void>; close(): Promise<void>};
/** System references may include labels/private metadata. Headless exact
 * selectors admit only identity and version, never the entire saved reference. */
export function exactAssetDefinitionReference(value: AssetReference) {
  assert.ok((value.kind === "asset-definition" || value.kind === "asset-definition-version") && value.version);
  return {kind: "asset-definition-version" as const, id: normalizeAssetId(value.id), version: normalizeAssetVersion(value.version)};
}
/** Preview the insertion in a complete, bounded visual wrapper. The separate
 * original semantic-edit preview validates the entire persisted System. Never
 * send a large saved System through the metadata tool's 8 KiB body boundary. */
export function systemAssetPlacementCandidate(base: Parameters<typeof systemAssetCandidate>[0], parentNodeId: string): HeadlessAssetCandidate {
  const complete = systemAssetCandidate(base);
  assert.equal(complete.roots.length, 1);
  const root = complete.roots[0]!;
  const included = new Set<string>();
  let current = parentNodeId;
  for (;;) {
    assert.ok(!included.has(current) && complete.nodes.some(node => node.nodeId === current));
    included.add(current);
    if (current === root) break;
    const parents = complete.placements.filter(edge => edge.childNodeId === current);
    assert.equal(parents.length, 1);
    current = parents[0]!.parentNodeId;
  }
  return {...complete, nodes: complete.nodes.filter(node => included.has(node.nodeId)),
    placements: complete.placements.filter(edge => included.has(edge.parentNodeId) && included.has(edge.childNodeId)),
    bindings: complete.bindings.filter(edge => included.has(edge.sourceNodeId) && included.has(edge.targetNodeId))};
}
export async function previewAssetPlacement(call: AssetToolCall, scope: AssetScope, candidate: HeadlessAssetCandidate) {
  const selection = {kind: "candidate" as const, candidate};
  const request = {version: HEADLESS_CONTRACT_VERSION, operation: "assets.preview-composition" as const,
    input: {...scope, selection}};
  assert.ok(readHeadlessAssetCompositionPreviewRequest(request, scope.hostIncarnationId).ok,
    "The compatibility fixture must satisfy the original request contract.");
  assert.ok(Buffer.byteLength(JSON.stringify(request), "utf8") <= 8 * 1024,
    "The compatibility fixture must fit the original 8 KiB request limit.");
  return call("aisb_asset_metadata", {...scope, selection: {kind: "composition-preview", preview: selection}});
}
export function systemAssetCandidate(base: Pick<SystemBuilderRevision, "structure" | "instances" | "composition" | "placements" | "bindings">): HeadlessAssetCandidate {
  assert.ok(base.structure);
  return {profile: base.structure.profile,
    ...(base.structure.layoutPresetRef ? {layoutPresetRef: exactAssetDefinitionReference(base.structure.layoutPresetRef)} : {}),
    nodes: base.instances.map(instance => ({nodeId: String(instance.instanceId),
      definitionRef: exactAssetDefinitionReference(instance.definitionRef), configuration: instance.selectedConfiguration})),
    roots: base.composition.rootInstanceRefs.map(reference => String(reference.id)),
    placements: (base.placements ?? []).map(placement => ({parentNodeId: String(placement.parentInstanceRef.id),
      childNodeId: String(placement.childInstanceRef.id), slotId: String(placement.slotId), order: placement.order})),
    bindings: base.bindings.map(binding => ({bindingId: String(binding.bindingId), bindingKind: binding.bindingKind,
      sourceNodeId: String(binding.sourceRef.id), targetNodeId: String(binding.targetRef.id),
      ...(binding.sourcePortRef ? {sourcePortId: String(binding.sourcePortRef.id)} : {}),
      ...(binding.targetPortRef ? {targetPortId: String(binding.targetPortRef.id)} : {})}))};
}
const capabilities = {allowLocalFileSave: false, allowAssetPlanChanges: true,
  allowAssetDraftChanges: true, allowAssetDraftTransitions: true} as const;
const diagnosticCodes = ["headless.invalid-request", "headless.forbidden", "headless.unavailable", "headless.not-found",
  "headless.stale", "headless.stale-revision", "headless.host-changed", "headless.operation-unconfirmed",
  "headless.idempotency-conflict", "headless.idempotency-expired", "headless.invalid-edit-batch",
  "headless.plan-expired", "headless.operation-capacity", "headless.unsupported-version", "headless.unsupported-operation",
  "headless.result-too-large", "headless.source-not-ready"] as const;
const sdkDiagnosticCodes = ["NOT_CONNECTED","ALREADY_CONNECTED","NOT_INITIALIZED","CAPABILITY_NOT_SUPPORTED",
  "REQUEST_TIMEOUT","CONNECTION_CLOSED","SEND_FAILED","INVALID_RESULT","UNSUPPORTED_RESULT_TYPE"] as const;
type AssetWorkflowFailureFacts = Readonly<{code: string; toolCode: number | string | null}>;
const diagnosticFacts = new WeakMap<object, AssetWorkflowFailureFacts>();
/** Constructor-owned finite facts only. Never inspect a caught value's fields,
 * prototype, getters or serialized body; modified/forged errors grant no facts. */
export function assetWorkflowFailureFacts(error: unknown): AssetWorkflowFailureFacts | undefined {
  return error && typeof error === "object" && !types.isProxy(error) ? diagnosticFacts.get(error) : undefined;
}
export class AssetWorkflowDiagnosticError extends Error {
  readonly code: string;
  readonly receivedOk: boolean | null;
  readonly denialShapeValid: boolean | null;
  readonly toolCode: number | string | null;
  constructor(code: unknown, metadata: {receivedOk?: boolean; denialShapeValid?: boolean; toolCode?: number | string} = {}) {
    super("The original Asset operation did not succeed.");
    this.name = "AssetWorkflowDiagnosticError";
    const normalizedCode = typeof code === "string" && ((diagnosticCodes as readonly string[]).includes(code) ||
      ["qualification.tool-failure","qualification.reply-not-json","qualification.tool-type-error"].includes(code)) ? code : "unexpected-reply";
    this.code = normalizedCode;
    this.receivedOk = typeof metadata.receivedOk === "boolean" ? metadata.receivedOk : null;
    this.denialShapeValid = typeof metadata.denialShapeValid === "boolean" ? metadata.denialShapeValid : null;
    const normalizedToolCode = typeof metadata.toolCode === "number" && Number.isInteger(metadata.toolCode) && Math.abs(metadata.toolCode) <= 32768 ? metadata.toolCode :
      typeof metadata.toolCode === "string" && (sdkDiagnosticCodes as readonly string[]).includes(metadata.toolCode) ? metadata.toolCode : null;
    this.toolCode = normalizedToolCode;
    diagnosticFacts.set(this, Object.freeze({code: normalizedCode, toolCode: normalizedToolCode}));
  }
}

export function assetObject(value: unknown): Record<string, unknown> {
  assert.ok(value && typeof value === "object" && !Array.isArray(value));
  assert.equal(Object.getPrototypeOf(value), Object.prototype);
  return value as Record<string, unknown>;
}
export function assetValue(result: Record<string, unknown>) {
  if (result.ok !== true) throw new AssetWorkflowDiagnosticError(result.code);
  return assetObject(result.value);
}
/** One bounded SDK call. Never print a provider reply, semantic body or token. */
export async function callAssetFeatureTool(client: Pick<Client, "callTool">, name: string, input: Record<string, unknown> = {}, timeoutMs: 8_000 | 14_000 = 8_000) {
  assert.ok(timeoutMs === 8_000 || timeoutMs === 14_000, "Use one fixed feature-test request envelope.");
  const effectiveTimeout = name === "aisb_run_approved_build_step" ? HEADLESS_PLAN_STEP_CLIENT_TIMEOUT_MS : timeoutMs;
  let result: Awaited<ReturnType<Client["callTool"]>>;
  try {result = await client.callTool({name, arguments: input}, {timeout: effectiveTimeout});}
  catch (error) {
    const code = error && typeof error === "object" && !types.isProxy(error) ? Object.getOwnPropertyDescriptor(error,"code")?.value : undefined;
    if (typeof code === "number" && Number.isInteger(code) && Math.abs(code) <= 32768)
      throw new AssetWorkflowDiagnosticError("qualification.tool-failure", {toolCode: code});
    if (typeof code === "string" && (sdkDiagnosticCodes as readonly string[]).includes(code))
      throw new AssetWorkflowDiagnosticError("qualification.tool-failure", {toolCode: code});
    if (error instanceof TypeError) throw new AssetWorkflowDiagnosticError("qualification.tool-type-error");
    throw error;
  }
  assert.ok(result.content?.length === 1 && result.content[0].type === "text");
  assert.ok(Buffer.byteLength(result.content[0].text, "utf8") <= 64 * 1024);
  let parsed: unknown;
  try {parsed = JSON.parse(result.content[0].text);}
  catch (error) {if (error instanceof SyntaxError) throw new AssetWorkflowDiagnosticError("qualification.reply-not-json");throw error;}
  const decoded = assetObject(parsed);
  if (result.isError === true) {
    // The original adapter deliberately sets isError for every domain denial.
    // Preserve only its closed failure envelope, never an arbitrary tool error.
    assert.deepEqual(Object.keys(decoded).sort(), ["code", "ok"]);
    assert.equal(decoded.ok, false);
    assert.ok(typeof decoded.code === "string" && (diagnosticCodes as readonly string[]).includes(decoded.code));
  }
  return decoded;
}
/** The official SDK rejects an unknown discriminator before the application
 * handler. This one deliberate schema-denial probe must not use the JSON domain
 * reply decoder, or accept a timeout/disconnection/arbitrary tool failure. */
export async function assertUnsupportedAssetExecutionRejected(client: Pick<Client, "callTool">, scope: AssetScope,
  definitionRef: HeadlessAssetCandidate["nodes"][number]["definitionRef"]) {
  const result = await client.callTool({name: "aisb_asset_metadata", arguments: {...scope,
    selection: {kind: "prepare-draft-change", idempotencyKey: randomUUID(),
      change: {kind: "install-executable", definitionRef}}}}, {timeout: 8_000});
  assert.equal(result.isError, true);
  assert.ok(result.content?.length === 1 && result.content[0].type === "text");
  const text = result.content[0].text;
  assert.ok(Buffer.byteLength(text, "utf8") <= 64 * 1024);
  assert.ok(/^(?:MCP error -32602: )?Input validation error: Invalid arguments for tool aisb_asset_metadata: /.test(text),
    "The unsupported action must fail at the original SDK input schema.");
}
export function assertAssetDenied(result: Record<string, unknown>, codes: readonly string[]) {
  const keys = Object.keys(result).sort(), shape = keys.length === 2 && keys[0] === "code" && keys[1] === "ok";
  if (!shape || result.ok !== false || typeof result.code !== "string" || !codes.includes(result.code))
    throw new AssetWorkflowDiagnosticError(result.code, {denialShapeValid: shape,
      ...(typeof result.ok === "boolean" ? {receivedOk: result.ok} : {})});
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
export function assetApprovalUi(page: Page, report: (phase: "settings" | "requests" | "select" | "details" | "permissions" | "approve") => void = () => {}): AssetApprovalUi {
  const dialog = page.getByRole("dialog", {name: "Review plan requests", exact: true});
  return {
    async approve(fingerprint) {
      report("settings");
      await page.locator('button.ui-shell__settings-button[aria-label="Settings"]').click();
      await page.getByRole("heading", {name: "Settings", exact: true}).waitFor();
      report("requests"); await page.getByRole("button", {name: "Review plan requests", exact: true}).click();
      report("select");
      await dialog.getByRole("button", {name: new RegExp("^Review request " + fingerprint.slice(0, 8) + " from Client ")}).click();
      report("details");
      await dialog.getByRole("list", {name: "Requested changes"}).waitFor();
      report("permissions");
      await dialog.getByRole("list", {name: "Permissions and limits"})
        .getByText(/^Limit of 1 (?:saved )?change for this plan\.$/).waitFor();
      report("approve");
      await dialog.getByRole("radio", {name: "Approve all listed changes"}).check();
      await dialog.getByRole("button", {name: "Approve all changes", exact: true}).click();
    },
    async withdraw() {await dialog.getByRole("button", {name: "Withdraw approval", exact: true}).click();},
    async close() {
      if (await dialog.isVisible()) {
        try {await dialog.getByRole("button", {name: "Close plan review", exact: true}).click({timeout: 1000});}
        catch (error) {if (await dialog.isVisible()) throw error;}
      }
      await dialog.waitFor({state: "hidden"});
    },
  };
}

/** Every mutation gets its own exact proposal, original popup approval, replay
 * and revocation check. An unconfirmed write never starts a new mutation. */
export async function saveApprovedAssetStep(call: AssetToolCall, scope: AssetScope,
  proposal: Record<string, unknown>, ui: AssetApprovalUi,
  report: (phase: "preview" | "submit" | "preapproval-denial" | "popup" | "status" | "save" | "replay" | "withdraw" | "withdrawn-denial" | "close") => void = () => {}) {
  const steps = [proposal];
  report("preview");
  const preview = assetValue(await call("aisb_preview_build_plan", {...scope, steps}));
  assert.ok(typeof preview.fingerprint === "string" && /^[a-f0-9]{64}$/.test(preview.fingerprint));
  const fingerprint = preview.fingerprint;
  report("submit");
  const submitted = readHeadlessPlanReviewAgentResult(await call("aisb_request_build_plan_approval", {...scope, steps, fingerprint}), fingerprint, 1);
  assert.ok(submitted.ok && submitted.value.status === "pending");
  const run = (approvalRevision: number) => call("aisb_run_approved_build_step", {...scope, fingerprint, approvalRevision, step: 1});
  report("preapproval-denial");
  assertAssetDenied(await run(submitted.value.revision), ["headless.operation-unconfirmed", "headless.forbidden"]);
  report("popup");
  await ui.approve(fingerprint);
  report("status");
  const status = await observeAssetState(async () => {
    const state = readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status", {...scope, fingerprint}), fingerprint, 1);
    if (!state.ok) throw new AssetWorkflowDiagnosticError(state.code);
    return state.value.status === "pending" ? undefined : state;
  });
  assert.ok(status.ok && status.value.status === "approved" && status.value.approvedSteps === 1);
  const target = {...scope, fingerprint, approvalRevision: status.value.revision, step: 1};
  report("save");
  const saved = readHeadlessPlanStepResult(await run(status.value.revision), target, capabilities);
  if (!saved.ok) throw new AssetWorkflowDiagnosticError(saved.code);
  assert.ok(saved.ok && saved.value.kind === "committed");
  report("replay");
  const replay = readHeadlessPlanStepResult(await run(status.value.revision), target, capabilities);
  if (!replay.ok) throw new AssetWorkflowDiagnosticError(replay.code);
  assert.ok(replay.ok && replay.value.kind === "replayed");
  assert.deepEqual(replay.value.reference, saved.value.reference);
  report("withdraw"); await ui.withdraw();
  const withdrawn = await observeAssetState(async () => {
    const state = readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status", {...scope, fingerprint}), fingerprint, 1);
    if (!state.ok) throw new AssetWorkflowDiagnosticError(state.code);
    return state.value.status === "approved" || state.value.status === "pending" ? undefined : state;
  });
  assert.ok(withdrawn.ok && withdrawn.value.status === "revoked");
  report("withdrawn-denial");
  assertAssetDenied(await run(status.value.revision), ["headless.operation-unconfirmed", "headless.forbidden"]);
  report("close"); await ui.close();
  return saved.value;
}

/** Only synthetic declarative content; no executable source or provider work. */
export async function runAssetAuthoringJourney(input: {call: AssetToolCall; authorCall: AssetToolCall; workspaceId: string; ui: AssetApprovalUi;
  readRevision(reference: {systemId: string; revisionId: string}): Promise<SystemBuilderRevision>;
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
    semanticDefinition: {assetType: "ui-component", assetFamily: "structural", displayName: "Synthetic review notice",
      description: "Declarative review notice for the secured data review page.",
      configurationSchema: {strict: true, fields: [{fieldId: "text", valueKind: "string", label: "Review notice", required: true}]},
      defaultConfiguration: {text: "Review source details before accepting this record."}}};
  const inputChange = {...scope, idempotencyKey: randomUUID(), change};
  stage("prepare-custom-draft");
  const prepared = readHeadlessPreparedAssetDraftChange(assetValue(await metadata({kind: "prepare-draft-change", idempotencyKey: inputChange.idempotencyKey, change})),
    {version: HEADLESS_CONTRACT_VERSION, operation: "assets.prepare-draft-change", input: inputChange});
  stage("approve-create-draft");
  const created = await saveApprovedAssetStep(call, scope, prepared.proposal, ui, phase => stage(`create-draft.${phase}`));
  assert.ok("operation" in created && created.operation === "assets.change-draft" && created.reference.kind === "studio");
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
    const saved = await saveApprovedAssetStep(call, scope, transition.proposal, ui, phase => stage(`${kind}.${phase}`));
    assert.ok("operation" in saved && saved.operation === "assets.transition-draft" && saved.reference.kind === "studio");
    assert.deepEqual(saved.reference.definitionRef, customRef);
    assert.equal(saved.reference.draftStatus, kind === "review-studio" ? "reviewed" : "published");
    reference = {...reference, revision: saved.reference.revision, updatedAt: saved.reference.updatedAt};
    evidence[kind === "review-studio" ? "separate_review_approved" : "separate_publication_approved"] = true;
  }
  stage("published-definition");
  assert.ok(readHeadlessAssetRecord(assetValue(await metadata({kind: "definition", definitionRef: customRef})), {...scope, definitionRef: customRef}));
  evidence.published_exact_definition_read = true;
  stage("unavailable-implementation");
  assertAssetDenied(await metadata({kind: "prepare-draft-change", idempotencyKey: randomUUID(), change: {
    kind: "create-derived", baseDefinitionRef: customRef, baseImplementationReleaseId: "qualification.missing-release",
    derivedDefinitionRef: {...customRef, id: normalizeAssetId(`${customRef.id}.derived`)}, semanticPatch: {"display-name": "Unavailable derived notice"},
  }}), ["headless.stale"]);
  evidence.unavailable_implementation_cannot_be_used_as_base = true;
  stage("system-template");
  const templates = await call("aisb_list_templates", scope);
  assert.ok(templates.ok && Array.isArray(templates.value));
  const template = templates.value.map(assetObject).find(row => row.templateId === "reference.secured-data-review@1.0.0");
  assert.ok(template);
  const system = await saveApprovedAssetStep(call, scope, {operation: "systems.create", idempotencyKey: randomUUID(),
    templateId: template.templateId, name: "Synthetic source and review notice"}, ui, phase => stage(`create-system.${phase}`));
  assert.ok(!("operation" in system));
  stage("read-created-system");
  const base = await input.readRevision(system.reference);
  const parent = base.instances.find(instance => String(instance.instanceId) === `${system.reference.systemId}.page`);
  assert.ok(parent && parent.definitionRef.version);
  const parentRef = exactAssetDefinitionReference(parent.definitionRef);
  stage("read-parent-definition");
  const parentDetail = readHeadlessAssetRecord(assetValue(await metadata({kind: "definition", definitionRef: parentRef})), {...scope, definitionRef: parentRef});
  assert.ok(parentDetail?.asset.slots.some(slot => slot.slotId === "content"));
  const instanceId = `${system.reference.systemId}.review-notice`, text = "Review source details before accepting this record.";
  stage("candidate-graph-capture");
  evidence.saved_system_structure_present = Boolean(base.structure);
  const original = systemAssetPlacementCandidate(base, String(parent.instanceId));
  evidence.saved_system_graph_captured = true;
  const order = original.placements.filter(placement => placement.parentNodeId === String(parent.instanceId) && placement.slotId === "content")
    .reduce((maximum, placement) => Math.max(maximum, placement.order + 1), 0);
  const candidate: HeadlessAssetCandidate = {...original, nodes: [...original.nodes,
    {nodeId: instanceId, definitionRef: customRef, configuration: {text}}],
    placements: [...original.placements, {parentNodeId: String(parent.instanceId), childNodeId: instanceId, slotId: "content", order}]};
  const selection = {kind: "candidate" as const, candidate};
  stage("candidate-composition-request");
  const returned = await previewAssetPlacement(call, scope, candidate);
  evidence.candidate_request_returned = true;
  stage("candidate-composition-value");
  const reply = assetValue(returned);
  stage("candidate-composition-decode");
  const compatibility = readHeadlessAssetCompositionPreview(reply,
    {version: HEADLESS_CONTRACT_VERSION, operation: "assets.preview-composition", input: {...scope, selection}});
  evidence.candidate_reply_decoded = Boolean(compatibility);
  stage("candidate-composition-checks");
  if (!compatibility) {
    evidence.candidate_reply_workspace_matches = reply.workspaceId === scope.workspaceId;
    evidence.candidate_reply_kind_matches = reply.kind === "candidate";
    evidence.candidate_reply_effects_none = reply.effects === "none";
    evidence.candidate_reply_readiness_unchecked = reply.executionReadiness === "not-checked";
    const nodes = Array.isArray(reply.nodes) ? reply.nodes : [];
    evidence.candidate_reply_node_count_matches = nodes.length === candidate.nodes.length;
    evidence.candidate_reply_node_identities_match = nodes.length === candidate.nodes.length && nodes.every((raw, index) => {
      const node = assetObject(raw), reference = node.assetRef ? assetObject(node.assetRef) : undefined, expected = candidate.nodes[index]!;
      return node.nodeId === expected.nodeId && reference && reference.kind === expected.definitionRef.kind &&
        reference.id === expected.definitionRef.id && reference.version === expected.definitionRef.version;
    });
  }
  if (compatibility) for (const category of ASSET_VALIDATION_ISSUE_CATEGORIES)
    if (compatibility.issues.some(issue => issue.severity === "error" && issue.category === category)) evidence[`candidate_error_${category}`] = true;
  assert.ok(compatibility && !compatibility.issues.some(issue => issue.severity === "error"));
  evidence.custom_definition_compatibility_checked = true;
  stage("persist-composed-system");
  const editInput = {...scope, systemId: system.reference.systemId, baseRecordRevision: system.reference.recordRevision,
    baseRevisionId: system.reference.revisionId, edits: [{kind: "add", instanceId, definitionId: customRef.id, version: customRef.version,
      configuration: {text}, parentInstanceId: String(parent.instanceId), slotId: "content", order}]};
  const preview = readHeadlessAuthoringWireResult(await input.authorCall("aisb_preview_edits", editInput));
  assert.ok(preview.ok && preview.value.kind === "preview");
  const exact = {...editInput, previewDigest: preview.value.previewDigest, idempotencyKey: randomUUID()};
  const applied = readHeadlessAuthoringWireResult(await input.authorCall("aisb_apply_edits", exact));
  assert.ok(applied.ok && applied.value.kind === "committed");
  const replay = readHeadlessAuthoringWireResult(await input.authorCall("aisb_apply_edits", exact));
  assert.ok(replay.ok && replay.value.kind === "replayed"); assert.deepEqual(replay.value.reference, applied.value.reference);
  assertAssetDenied(await input.authorCall("aisb_apply_edits", {...exact, idempotencyKey: randomUUID()}), ["headless.stale-revision"]);
  const persisted = await input.readRevision(applied.value.reference);
  const savedSummary = assetValue(await call("aisb_read_system", {...scope, systemId: applied.value.reference.systemId}));
  assert.equal(savedSummary.currentRevisionId, applied.value.reference.revisionId);
  assert.equal(savedSummary.revision, applied.value.reference.recordRevision);
  const notice = persisted.instances.find(instance => String(instance.instanceId) === instanceId);
  assert.ok(notice && notice.definitionRef.id === customRef.id && notice.definitionRef.version === customRef.version && notice.selectedConfiguration?.text === text);
  assert.ok(persisted.instances.length === base.instances.length + 1 && persisted.bindings.length === base.bindings.length);
  assert.ok(persisted.placements?.some(placement => placement.childInstanceRef.id === instanceId && placement.parentInstanceRef.id === parent.instanceId));
  evidence.custom_asset_used_in_real_saved_system = true;
  evidence.exact_semantic_preview_save_replay_and_stale_denial = true;
  const draftIntent = readUiPresentationIntent({action: "show-asset", assetTarget: {kind: "studio-draft", draftId: reference.draftId,
    expectedRevision: reference.revision}});
  const planIntent = readUiPresentationIntent({action: "show-validation", systemId: applied.value.reference.systemId,
    revisionId: applied.value.reference.revisionId});
  assert.ok(draftIntent?.action === "show-asset" && planIntent?.action === "show-validation");
  return {scope, draftIntent, planIntent, customRef, draftReference: reference, systemReference: applied.value.reference};
}
