import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {setTimeout as pause} from "node:timers/promises";
import {HEADLESS_CONTRACT_VERSION, parseHeadlessBuildPlanProposal, readHeadlessPlanReviewAgentResult,
  readHeadlessPlanStepResult, readHeadlessSystemLifecycleInputs, readHeadlessSystemLifecycleInputsRequest,
  readHeadlessPreparedSystemRelease, readHeadlessSystemReleasePreparationRequest,
  readHeadlessPreparedSystemBuild, readHeadlessSystemBuildPreparationRequest,
  HEADLESS_SYSTEM_TEST_PROFILE, readHeadlessSystemTestTaskRequest, readHeadlessSystemTestTaskResult,
  isHeadlessHostIncarnationId, readHeadlessPublishedSystemLifecycleReply,
  readHeadlessPublishedSystemLifecycleRequest, type HeadlessPublishedSystemLifecycle,
  type HeadlessPlanStepResult, type HeadlessSystemLifecycleSelection, type HeadlessSystemTestTaskRequest} from "../../../../modules/contracts/headless";
import type {SystemBuilderRevision} from "../../../../modules/contracts/system-builder";
import {readSystemBuilderModelBinding, SYSTEM_BUILDER_MODEL_BINDING_FIELD_ID} from "../../../../modules/contracts/system-builder";
import {readStrictPassiveRecord} from "../../../../modules/contracts/shared";
import {copyHeadlessAssetPlanningData} from "../../../../modules/application/use-cases/asset/headless-asset-planning-data";
import {assetObject, assetValue, assertAssetDenied, AssetWorkflowDiagnosticError, saveApprovedAssetStep,
  type AssetToolCall, type AssetScope, type AssetApprovalUi} from "./headless-asset-workflow-journey";
import {assertPortfolioAssetReuse, assertPortfolioReleaseDestinationDenied, PORTFOLIO_FORM_FIELD, PORTFOLIO_FORM_NAME,
  readSelectedPortfolioAssets} from "./headless-system-portfolio";

import {HEADLESS_QUESTION_TOOL_NAME} from "../../../../modules/application/services/headless-user-input/headless-question-tool-broker";
import {createPortfolioObservationClock} from "./headless-portfolio-observations";
import policy from "../../../../docs/operations/headless-portfolio-qualification-policy.json";

export const SYSTEM_WORKFLOW_CAPABILITIES = Object.freeze({allowLocalFileSave: false, allowSystemDesignChanges: true,
  allowSystemBuilds: true, allowSystemTests: true, allowSystemReleases: true, allowSystemOperations: true});
const systemOperations = ["systems.apply-edits", "systems.request-build", "systems.test-build", "systems.approve-release", "systems.invoke-lifecycle"] as const;
export const SYSTEM_WORKFLOW_OBSERVATION_ATTEMPTS = 180;
// The composition preview contains its existing local demo form's “Save” button.
// Assert the real System editor/deployment controls, not unrelated preview text.
export const SYSTEM_MUTATION_BUTTON_NAME = /^(?:Save and validate revision|Build & test|Approve release|Publish release|Install(?: and activate)?|Activate|Deactivate|Start|Stop|Uninstall|Run tests)$/;
// Fixed request/oracle pairs qualify software orchestration. They are not an
// evaluation of a frontier model's planning accuracy.
export const SYSTEM_WORKFLOW_REQUESTS = Object.freeze({
  form: Object.freeze({templateId: "reference.secured-data-entry@1.0.0", name: "Synthetic service-request System",
    description: "Build a secured service-request form with typed fields, record views, role rules, protected notes and an audit trail."}),
  conversation: Object.freeze({templateId: "reference.controlled-chatbot@1.0.0", name: "Synthetic Model-bound assistant System",
    description: "Build a private text assistant using this exact saved Model, a message composer, protected instructions and persisted conversation history."}),
});
export class SystemWorkflowObservationError extends Error {
  readonly code = "qualification.state-not-ready";
  constructor() {super("The original System state did not become ready within the fixed observation budget."); this.name = "SystemWorkflowObservationError";}
}

/** A bounded read loop, never an automatic retry of an uncertain mutation.
 * 45 seconds covers the original 30-second fixed test profile plus overhead. */
export async function observeSystemState<T>(read: () => Promise<T | undefined>, wait: (ms: number) => Promise<unknown> = pause): Promise<T> {
  for (let attempt = 0; attempt < SYSTEM_WORKFLOW_OBSERVATION_ATTEMPTS; attempt++) {
    const value = await read(); if (value !== undefined) return value;
    if (attempt + 1 < SYSTEM_WORKFLOW_OBSERVATION_ATTEMPTS) await wait(250);
  }
  throw new SystemWorkflowObservationError();
}

/** Only an exact explicit unavailable reply permits a fresh status observation.
 * Decoder failures, denials and uncertain operations stop the journey. */
export function readSystemTaskObservation(value: unknown, request: HeadlessSystemTestTaskRequest) {
  const captured = copyHeadlessAssetPlanningData(value);
  try {
    const failure = readStrictPassiveRecord(captured, ["ok", "code"]);
    if (Object.keys(failure).length === 2 && failure.ok === false && failure.code === "headless.unavailable") return undefined;
  } catch { /* A success or malformed reply must pass the original task codec. */ }
  const result = readHeadlessSystemTestTaskResult(captured, request);
  if (!result.ok) throw new AssetWorkflowDiagnosticError(result.code);
  return result.value.state === "queued" || result.value.state === "running" ? undefined : result.value;
}

/** Copy only the original preparation's descriptive fields into its original
 * plan descriptor. The original finite codec reproduces scope and effects. */
export type SystemPreparationObservation = {operation: typeof systemOperations[number]; plan_bytes: number; codec_accepted: boolean};
export function preparedSystemPlanStep(raw: unknown, scope: AssetScope,
  observe?: (value: SystemPreparationObservation) => void): Record<string, unknown> {
  const prepared = assetObject(copyHeadlessAssetPlanningData(raw));
  assert.equal(prepared.workspaceId, scope.workspaceId); assert.equal(prepared.effects, "none");
  assert.equal(prepared.approval, "required"); assert.equal(prepared.executionReadiness, "not-checked");
  const proposal = readStrictPassiveRecord(prepared.proposal, ["request", "sourceFingerprint"]);
  const request = readStrictPassiveRecord(proposal.request, ["version", "operation", "input"]);
  assert.equal(request.version, HEADLESS_CONTRACT_VERSION);
  assert.ok(systemOperations.includes(request.operation as typeof systemOperations[number]));
  const source = assetObject(request.input);
  assert.equal(source.hostIncarnationId, scope.hostIncarnationId); assert.equal(source.workspaceId, scope.workspaceId);
  let input = {...source};
  if (request.operation === "systems.apply-edits") input = {...input, requiredScopes: prepared.requiredScopes, summary: prepared.summary};
  if (request.operation === "systems.request-build") input = {...input, profile: prepared.profile, requiredScopes: prepared.requiredScopes, summary: prepared.summary};
  if (request.operation === "systems.approve-release") {
    assert.equal(prepared.artifactIntegrity, "not-checked");
    input = {...input, destination: prepared.destination, compatibility: prepared.compatibility,
      requiredScopes: prepared.requiredScopes, summary: prepared.summary, recordedTest: prepared.recordedTest};
  }
  const {hostIncarnationId: _host, workspaceId: _workspace, ...fields} = input;
  const step = {operation: request.operation, ...fields};
  const parsed = parseHeadlessBuildPlanProposal({...scope, steps: [step]}, scope.hostIncarnationId, SYSTEM_WORKFLOW_CAPABILITIES);
  const bytes = Buffer.byteLength(JSON.stringify({...scope, steps: [step]}), "utf8");
  observe?.({operation: request.operation as typeof systemOperations[number], plan_bytes: Math.min(bytes, 65_537), codec_accepted: parsed.ok});
  assert.ok(parsed.ok, "Original preparation must satisfy the original approved-plan codec.");
  assert.ok(bytes <= 8 * 1024, "Prepared plan exceeds the qualification helper's existing 8 KiB assertion.");
  return step;
}

export async function readSystemLifecycle(call: AssetToolCall, scope: AssetScope, selection: HeadlessSystemLifecycleSelection) {
  const request = readHeadlessSystemLifecycleInputsRequest({version: HEADLESS_CONTRACT_VERSION, operation: "systems.lifecycle-inputs",
    input: {...scope, selection}}, scope.hostIncarnationId); assert.ok(request.ok);
  const result = await call("aisb_read_system", {...scope, lifecycle: selection});
  const value = assetValue(result);
  assert.equal(result.operation, "systems.lifecycle-inputs");
  return readHeadlessSystemLifecycleInputs(value, request.request);
}

/** One original standalone plan, interactive decision and exact effect. Only
 * a confirmed first result permits the deliberate idempotency probe. */
export async function runApprovedSystemStep(input: {call: AssetToolCall; scope: AssetScope; step: Record<string, unknown>;
  ui: AssetApprovalUi; stage: (value: string) => void; prefix: string; poll?: AssetToolCall;
  observeReleaseRefusal?: (phase: "pending" | "withdrawn") => Promise<void>}) {
  const {call, scope, step, ui, stage, prefix} = input;
  const poll = input.poll ?? call;
  assert.match(prefix, /^[a-z0-9-]{1,40}$/);
  const proposal = {...scope, steps: [step]}, parsed = parseHeadlessBuildPlanProposal(proposal, scope.hostIncarnationId, SYSTEM_WORKFLOW_CAPABILITIES);
  assert.ok(parsed.ok); assert.ok(systemOperations.includes(step.operation as typeof systemOperations[number]));
  stage(`${prefix}-preview`);
  const preview = assetValue(await call("aisb_preview_build_plan", proposal));
  const {fingerprint, ...shown} = preview;
  assert.deepEqual(shown, parsed.preview); assert.equal(typeof fingerprint, "string");
  assert.equal(fingerprint, createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"));
  const target = {...scope, fingerprint: fingerprint as string};
  stage(`${prefix}-submit`);
  const submitted = readHeadlessPlanReviewAgentResult(await call("aisb_request_build_plan_approval", {...proposal, fingerprint}), target.fingerprint, 1);
  assert.ok(submitted.ok && submitted.value.status === "pending");
  const run = (approvalRevision: number) => call("aisb_run_approved_build_step", {...target, approvalRevision, step: 1});
  stage(`${prefix}-preapproval`);
  assertAssetDenied(await run(submitted.value.revision), ["headless.forbidden", "headless.operation-unconfirmed"]);
  if (input.observeReleaseRefusal) {
    const current = readHeadlessPlanReviewAgentResult(await poll("aisb_build_plan_approval_status", target), target.fingerprint, 1);
    assert.ok(current.ok && current.value.status === "pending" && current.value.revision === submitted.value.revision);
    await input.observeReleaseRefusal("pending");
  }
  stage(`${prefix}-approve`); await ui.approve(target.fingerprint);
  const decision = await observeSystemState(async () => {
    const result = readHeadlessPlanReviewAgentResult(await poll("aisb_build_plan_approval_status", target), target.fingerprint, 1);
    if (!result.ok) throw new AssetWorkflowDiagnosticError(result.code);
    return result.value.status === "pending" ? undefined : result;
  });
  assert.ok(decision.ok && decision.value.status === "approved" && decision.value.approvedSteps === 1);
  const exact = {...target, approvalRevision: decision.value.revision, step: 1};
  stage(`${prefix}-run`);
  const result = readHeadlessPlanStepResult(await run(exact.approvalRevision), exact, SYSTEM_WORKFLOW_CAPABILITIES);
  if (!result.ok) throw new AssetWorkflowDiagnosticError(result.code);
  assert.ok(["committed", "started", "completed"].includes(result.value.kind));
  stage(`${prefix}-replay`);
  const replay = readHeadlessPlanStepResult(await run(exact.approvalRevision), exact, SYSTEM_WORKFLOW_CAPABILITIES);
  if (!replay.ok) throw new AssetWorkflowDiagnosticError(replay.code);
  assert.equal(replay.value.kind, "replayed");
  const {kind: _first, ...accepted} = result.value, {kind: _again, ...repeated} = replay.value; assert.deepEqual(repeated, accepted);
  stage(`${prefix}-withdraw`); await ui.withdraw();
  const withdrawn = await observeSystemState(async () => {
    const state = readHeadlessPlanReviewAgentResult(await poll("aisb_build_plan_approval_status", target), target.fingerprint, 1);
    if (!state.ok) throw new AssetWorkflowDiagnosticError(state.code);
    return state.value.status === "approved" || state.value.status === "pending" ? undefined : state;
  });
  assert.ok(withdrawn.ok && withdrawn.value.status === "revoked" && withdrawn.value.revision > exact.approvalRevision);
  stage(`${prefix}-withdrawn-denial`);
  assertAssetDenied(await run(exact.approvalRevision), ["headless.forbidden", "headless.operation-unconfirmed"]);
  await input.observeReleaseRefusal?.("withdrawn");
  await ui.close();
  return {value: result.value, exact};
}

export function savedSystemReference(raw: unknown) {
  const value = assetObject(raw);
  assert.equal(typeof value.systemId, "string"); assert.equal(typeof value.revisionId, "string");
  assert.ok(Number.isSafeInteger(value.recordRevision) && Number(value.recordRevision) > 0);
  return {systemId: value.systemId as string, revisionId: value.revisionId as string, recordRevision: value.recordRevision as number};
}

/** Real clients and native decisions are supplied by each original host case.
 * This driver invokes original owners only; fixtures never manufacture consent. */
export type SystemWorkflowInput = {call: AssetToolCall; scope: AssetScope; ui: AssetApprovalUi; modelRecordId: string;
  readonly formDataRole?: "operator";
  readonly portfolio?: {foreignWorkspaceId: string; poll: AssetToolCall;
    readReleaseInventory(workspaceId: string): Promise<unknown>};
  readRevision(reference: {systemId: string; revisionId: string}): Promise<SystemBuilderRevision>;
  exerciseRetainedData(phase: "create" | "verify", releaseId: string): Promise<void>;
  observePreparation?(value: SystemPreparationObservation): void;
  inspectBuildReadiness?(reference: Readonly<ReturnType<typeof savedSystemReference>>): Promise<void>;
  stage(value: string): void; evidence: Record<string, boolean>};

/** Test intent only. These edits still require the original saved-source design
 * approval, rebuild and release. Production templates and role mapping stay put. */
export function managedFormOperatorPolicyEdits(instances: SystemBuilderRevision["instances"]) {
  const captured = copyHeadlessAssetPlanningData(instances); assert.ok(Array.isArray(captured));
  return (["create", "read"] as const).map(action => {
    const matches = captured.filter(raw => {
      const value = assetObject(raw);
      return assetObject(value.definitionRef).id === "builtin.security.authorization-policy" &&
        assetObject(value.selectedConfiguration).action === action;
    });
    assert.equal(matches.length, 1, "The exact synthetic policy must be unambiguous.");
    const policy = assetObject(matches[0]), roles = assetObject(policy.selectedConfiguration).allowedRoles;
    assert.equal(typeof policy.instanceId, "string");
    assert.ok(Array.isArray(roles) && roles.length > 0 && roles.length < 16 &&
      roles.every(role => typeof role === "string" && /^[a-z][a-z0-9-]{0,31}$/.test(role)) && new Set(roles).size === roles.length);
    assert.ok(!roles.includes("operator"), "The fixture must explicitly approve its new role grant.");
    return {kind: "configure" as const, instanceId: policy.instanceId as string, values: {allowedRoles: [...roles, "operator"]}};
  });
}
async function systemJourneyOperations(input: Omit<SystemWorkflowInput, "exerciseRetainedData" | "modelRecordId">) {
  const {call, scope, ui, stage, portfolio} = input;
  const poll = portfolio?.poll ?? call;
  const templates = await call("aisb_list_templates", scope); assert.ok(templates.ok && Array.isArray(templates.value));
  for (const id of ["reference.secured-data-entry@1.0.0", "reference.controlled-chatbot@1.0.0"])
    assert.ok(templates.value.some(value => assetObject(value).templateId === id));
  const create = async (templateId: string, name: string, prefix: string) => {
    const createCall: AssetToolCall = (tool, args) => (tool === "aisb_build_plan_approval_status" ? poll : call)(tool, args);
    const value = await saveApprovedAssetStep(createCall, scope, {operation: "systems.create", templateId, name, idempotencyKey: randomUUID()}, ui,
      phase => stage(`${prefix}-${phase}`));
    assert.ok("reference" in value); return savedSystemReference(value.reference);
  };
  const execute = async (step: Record<string, unknown>, prefix: string,
    observeReleaseRefusal?: Parameters<typeof runApprovedSystemStep>[0]["observeReleaseRefusal"]) =>
    runApprovedSystemStep({call, poll, scope, ui, step, stage, prefix, observeReleaseRefusal});
  const prepare = async (selector: string, target: object) => assetValue(await call("aisb_read_system", {...scope, [selector]: target}));
  const preparedStep = (value: unknown) => preparedSystemPlanStep(value, scope, input.observePreparation);
  const design = async (base: ReturnType<typeof savedSystemReference>, edits: object[], prefix: string) => {
    const request = {systemId: base.systemId, baseRecordRevision: base.recordRevision, baseRevisionId: base.revisionId, edits, idempotencyKey: randomUUID()};
    stage(`${prefix}-prepare`); const prepared = await prepare("designChange", request);
    stage(`${prefix}-decode-step`); const step = preparedStep(prepared);
    const saved = await execute(step, prefix); assert.ok("reference" in saved.value);
    const reference = savedSystemReference(saved.value.reference);
    assert.equal(reference.systemId, base.systemId); assert.ok(reference.recordRevision > base.recordRevision); assert.notEqual(reference.revisionId, base.revisionId);
    assertAssetDenied(await call("aisb_read_system", {...scope, designChange: {...request, idempotencyKey: randomUUID()}}),
      ["headless.stale-revision", "headless.stale", "headless.unavailable", "headless.invalid-edit-batch"]);
    return reference;
  };
  const build = async (base: ReturnType<typeof savedSystemReference>, prefix: string) => {
    if (input.inspectBuildReadiness) {
      stage(`${prefix}-readiness`); await input.inspectBuildReadiness(Object.freeze({...base}));
    }
    stage(`${prefix}-prepare`);
    const target = {systemId: base.systemId, baseRecordRevision: base.recordRevision,
      baseRevisionId: base.revisionId, idempotencyKey: randomUUID()};
    const prepared = await prepare("buildRequest", target);
    let checked: ReturnType<typeof readHeadlessPreparedSystemBuild> | undefined;
    if (portfolio) {
      const request = readHeadlessSystemBuildPreparationRequest({version: HEADLESS_CONTRACT_VERSION,
        operation: "systems.prepare-build", input: {...scope, ...target}}, scope.hostIncarnationId);
      assert.ok(request.ok);
      checked = readHeadlessPreparedSystemBuild(prepared, request.request);
      input.evidence.portfolio_build_preparation_bound_to_exact_revision = true;
    }
    stage(`${prefix}-decode-step`);
    const started = await execute(preparedStep(checked ?? prepared), prefix); assert.ok("reference" in started.value);
    const accepted = assetObject(started.value.reference); assert.equal(typeof accepted.buildId, "string");
    const result = await observeSystemState(async () => {
      const value = await readSystemLifecycle(poll, scope, {kind: "build", buildId: accepted.buildId as never});
      assert.ok(value.kind === "build"); return value.buildStatus === "queued" || value.buildStatus === "running" ? undefined : value;
    });
    assert.equal(result.buildStatus, "succeeded"); assert.equal(result.systemId, base.systemId); assert.equal(result.revisionId, base.revisionId);
    assert.ok(result.manifestDigest && result.lockDigest && result.outputCount > 0);
    return result;
  };
  const publish = async (built: Awaited<ReturnType<typeof build>>, testTaskId: string | undefined, prefix: string,
    testEvidenceDigest?: string) => {
    const target = {systemId: built.systemId, revisionId: built.revisionId, buildId: built.buildId, buildRevision: built.buildRevision,
      lockDigest: built.lockDigest!, idempotencyKey: randomUUID(), ...(testTaskId ? {testTaskId} : {})};
    stage(`${prefix}-prepare`); const prepared = await prepare("releaseRequest", target);
    let checked: ReturnType<typeof readHeadlessPreparedSystemRelease> | undefined;
    if (portfolio) {
      const request = readHeadlessSystemReleasePreparationRequest({version: HEADLESS_CONTRACT_VERSION,
        operation: "systems.prepare-release", input: {...scope, ...target}}, scope.hostIncarnationId);
      assert.ok(request.ok);
      checked = readHeadlessPreparedSystemRelease(prepared, request.request);
      if (testTaskId) {
        assert.ok(testEvidenceDigest);
        assert.equal(checked.recordedTest?.manifestDigest, built.manifestDigest);
        assert.equal(checked.recordedTest?.evidenceDigest, testEvidenceDigest);
        assert.equal(checked.recordedTest?.passed, 8);
      }
    }
    const exactRelease = checked?.proposal.request.input;
    const observeReleaseRefusal = portfolio && exactRelease ? async (phase: "pending" | "withdrawn") => {
      stage(`${prefix}-${phase}-inventory`);
      const inventory = await portfolio.readReleaseInventory(scope.workspaceId);
      if (phase === "pending") {
        assert.ok(Array.isArray(inventory) && inventory.length === 0,
          "A denied publication must not save a release before approval.");
        input.evidence.portfolio_pending_release_has_no_saved_effect = true;
      } else {
        assert.ok(Array.isArray(inventory) && inventory.length === 1,
          "The isolated workspace must have exactly one release after the withdrawn retry.");
        const release = assetObject(inventory[0]);
        assert.equal(release.releaseId, exactRelease.releaseId);
        assert.equal(release.targetWorkspaceId, scope.workspaceId);
        assert.equal(release.systemId, built.systemId);
        assert.equal(release.systemRevisionId, built.revisionId);
        assert.equal(release.sourceBuildId, built.buildId);
        assert.equal(release.lockDigest, built.lockDigest);
        assert.equal(release.releaseDigest, exactRelease.releaseDigest);
        input.evidence.portfolio_withdrawn_release_has_no_duplicate_effect = true;
      }
    } : undefined;
    stage(`${prefix}-decode-step`);
    const result = await execute(preparedStep(checked ?? prepared), prefix, observeReleaseRefusal); assert.ok("reference" in result.value);
    const reference = assetObject(result.value.reference); assert.equal(typeof reference.releaseId, "string");
    const release = await readSystemLifecycle(call, scope, {kind: "release", releaseId: reference.releaseId as never}); assert.ok(release.kind === "release");
    assert.equal(release.sourceBuildId, built.buildId); assert.equal(release.revisionId, built.revisionId);
    if (checked) {
      assert.equal(release.releaseId, checked.proposal.request.input.releaseId);
      assert.equal(release.releaseDigest, checked.proposal.request.input.releaseDigest);
      assert.equal(release.lockDigest, built.lockDigest);
    }
    return release;
  };

  const lifecycle = async (releaseId: string, prefix: "operation" | "model-operation", evidencePrefix: "original" | "model",
    afterOperation?: (index: number) => Promise<void>) => {
    const actions = portfolio ? ["install", "start", "stop", "uninstall", "install", "uninstall"] as const :
      ["install", "start", "stop", "deactivate", "activate", "uninstall", "install", "uninstall"] as const;
    for (const [index, action] of actions.entries()) {
      stage(`${prefix}-${action}-status`);
      const state = assetValue(await call("aisb_read_system", {...scope, publishedStatus: {releaseId}}));
      assert.ok(Array.isArray(state.eligibleActions) && state.eligibleActions.includes(action));
      stage(`${prefix}-${action}-prepare`);
      const prepared = await prepare("operationRequest", {releaseId, action, expectedRevision: state.revision, idempotencyKey: randomUUID()});
      stage(`${prefix}-${action}-decode-step`);
      const performed = await execute(preparedStep(prepared), `${prefix}-${action}`);
      assert.ok("reference" in performed.value); const reference = assetObject(performed.value.reference);
      assert.equal(reference.action, action); assert.equal(reference.releaseId, releaseId);
      assert.equal(reference.observation, "at-operation-completion");
      const observed = assetObject(reference.lifecycle);
      assert.equal(observed.state, {install: "active-stopped", start: "running", stop: "active-stopped",
        deactivate: "inactive-stopped", activate: "active-stopped", uninstall: "not-installed"}[action]);
      assert.equal(observed.operationalAuthority, "not-granted");
      input.evidence[`${evidencePrefix}_${action}_completed`] = true;
      await afterOperation?.(index);
    }
  };
  return {create, execute, prepare, design, build, publish, lifecycle};
}

async function buildModelJourney(input: Omit<SystemWorkflowInput, "exerciseRetainedData">,
  operations: Awaited<ReturnType<typeof systemJourneyOperations>>) {
  const {call, scope, stage, evidence} = input, {create, design, build} = operations;
  stage("model-request");
  assert.ok(input.modelRecordId.length > 0);
  const observed = assetValue(await call("aisb_model_metadata", {...scope, selection: {kind: "record", modelRecordId: input.modelRecordId}}));
  assert.equal(assetObject(observed.model).modelRecordId, input.modelRecordId);
  let conversation = await create(SYSTEM_WORKFLOW_REQUESTS.conversation.templateId, SYSTEM_WORKFLOW_REQUESTS.conversation.name, "model-create");
  const conversationRevision = await input.readRevision(conversation);
  const composer = conversationRevision.instances.find(value => value.definitionRef.id.endsWith("message-composer")); assert.ok(composer);
  conversation = await design(conversation, [{kind: "select-model", instanceId: composer.instanceId, modelRecordId: input.modelRecordId}], "model-bind");
  const bound = await input.readRevision(conversation);
  assert.equal(readSystemBuilderModelBinding(bound.instances.find(value => value.instanceId === composer.instanceId)?.selectedConfiguration?.[SYSTEM_BUILDER_MODEL_BINDING_FIELD_ID])?.modelRecordId, input.modelRecordId);
  const modelBuild = await build(conversation, "model-build");
  assert.ok(modelBuild.resources.some(value => value.kind === "model-record" && value.modelRecordId === input.modelRecordId));
  evidence.exact_saved_model_binding_without_fallback = true; evidence.model_system_software_build_only = true;
  return {conversation, modelBuild};
}

/** The real Model case reuses the original design/build owners without repeating
 * the companion Form/native-view case in its model-bearing profile. */
export async function runModelSystemBuildingJourney(input: Omit<SystemWorkflowInput, "exerciseRetainedData">) {
  return buildModelJourney(input, await systemJourneyOperations(input));
}

/** Publish the already-built exact Model System through original owners. This
 * exercises supported backend lifecycle, never an inference/session transport. */
export async function runModelSystemLifecycleJourney(input: Omit<SystemWorkflowInput, "exerciseRetainedData">,
  model: Awaited<ReturnType<typeof runModelSystemBuildingJourney>>) {
  assert.equal(model.modelBuild.systemId, model.conversation.systemId);
  assert.equal(model.modelBuild.revisionId, model.conversation.revisionId);
  assert.ok(model.modelBuild.resources.some(value => value.kind === "model-record" && value.modelRecordId === input.modelRecordId));
  const operations = await systemJourneyOperations(input);
  const release = await operations.publish(model.modelBuild, undefined, "model-release");
  await operations.lifecycle(release.releaseId, "model-operation", "model");
  input.evidence.model_published_and_backend_lifecycle_qualified_without_inference = true;
  return release;
}

export type FormSystemWorkflowInput = Omit<SystemWorkflowInput, "modelRecordId">;

async function buildFormJourney(input: FormSystemWorkflowInput,
  operations: Awaited<ReturnType<typeof systemJourneyOperations>>) {
  assert.ok(input.formDataRole === undefined || input.formDataRole === "operator");
  const {call, scope, stage, evidence, portfolio} = input;
  const {create, execute, design, build, publish, lifecycle} = operations;
  const poll = portfolio?.poll ?? call;
  stage("form-request");
  let form = await create(SYSTEM_WORKFLOW_REQUESTS.form.templateId, portfolio ? PORTFOLIO_FORM_NAME : SYSTEM_WORKFLOW_REQUESTS.form.name, "form-create");
  let original = await input.readRevision(form);
  if (input.formDataRole === "operator") {
    const template = original, previous = {...form}, edits = managedFormOperatorPolicyEdits(original.instances);
    form = await design(form, edits, "form-operator-policy"); original = await input.readRevision(form);
    for (const edit of edits) assert.deepEqual(original.instances.find(value => value.instanceId === edit.instanceId)?.selectedConfiguration?.allowedRoles, edit.values.allowedRoles);
    assert.deepEqual(await input.readRevision(previous), template);
    evidence.exact_synthetic_operator_create_read_policy_approved = true;
  }
  assert.ok(original.instances.length >= 6 && original.bindings.length >= 3);
  assert.ok(new Set(original.instances.map(value => value.definitionRef.id)).size >= 5);
  for (const prefix of ["builtin.form.", "builtin.data.", "builtin.security.", "builtin.workflow."])
    assert.ok(original.instances.some(value => value.definitionRef.id.startsWith(prefix)), `Missing requested component family: ${prefix}`);
  const field = original.instances.find(value => value.definitionRef.id === "builtin.form.text-field"); assert.ok(field);
  let selected: Awaited<ReturnType<typeof readSelectedPortfolioAssets>> | undefined;
  if (portfolio) {
    stage("portfolio-asset-selection");
    const entity = original.instances.find(value => value.definitionRef.id === "builtin.data.entity");
    assert.ok(entity);
    selected = await readSelectedPortfolioAssets(call, scope, [field, entity]);
    assert.deepEqual(await input.readRevision(form), original);
    evidence.portfolio_missing_asset_has_no_saved_effect = true;
  }
  stage("invalid-form-change");
  const invalid = await call("aisb_read_system", {...scope, designChange: {systemId: form.systemId, baseRecordRevision: form.recordRevision,
    baseRevisionId: form.revisionId, idempotencyKey: randomUUID(), edits: [{kind: "configure", instanceId: field.instanceId,
      values: {undeclaredQualificationField: "Synthetic invalid input"}}]}});
  assertAssetDenied(invalid, ["headless.invalid-edit-batch", "headless.unavailable", "headless.invalid-request"]);
  assert.deepEqual(await input.readRevision(form), original);
  const label = portfolio ? PORTFOLIO_FORM_FIELD : "Request summary";
  form = await design(form, [{kind: "configure", instanceId: field.instanceId, values: {label}}], "form-repair");
  const repaired = await input.readRevision(form);
  assert.equal(repaired.instances.find(value => value.instanceId === field.instanceId)?.selectedConfiguration?.label, label);
  if (selected) {
    assertPortfolioAssetReuse(repaired, selected);
    evidence.portfolio_exact_asset_versions_reused = true;
  }
  assert.deepEqual(await input.readRevision({systemId: original.systemId, revisionId: original.revisionId}), original);
  evidence.form_multiple_component_types_and_behavior = true; evidence.invalid_change_repaired_without_lost_history = true;

  const firstBuild = await build(form, "form-build"), source = {workspaceId: scope.workspaceId, systemId: firstBuild.systemId,
    revisionId: firstBuild.revisionId, buildId: firstBuild.buildId, lockDigest: firstBuild.lockDigest!, manifestDigest: firstBuild.manifestDigest!, entityType: "service-request"};
  const {workspaceId: _sourceWorkspace, ...testSource} = source;
  const tested = await execute({operation: "systems.test-build", ...testSource,
    idempotencyKey: randomUUID(), profileId: HEADLESS_SYSTEM_TEST_PROFILE.id}, "form-test");
  assert.ok("reference" in tested.value); const testReference = assetObject(tested.value.reference);
  assert.ok(isHeadlessHostIncarnationId(testReference.taskId));
  const selection = {kind: "task" as const, taskId: testReference.taskId};
  const taskRequest = readHeadlessSystemTestTaskRequest({version: HEADLESS_CONTRACT_VERSION, operation: "systems.test-task", input: {...scope, selection}}, scope.hostIncarnationId);
  assert.ok(taskRequest.ok);
  const report = await observeSystemState(async () => {
    return readSystemTaskObservation(await poll("aisb_read_system", {...scope, systemTest: selection}), taskRequest.request);
  });
  assert.equal(report.state, "succeeded"); assert.equal(report.cleanup, "confirmed");
  assert.equal(report.report?.counts.passed, 8); assert.equal(report.report.counts.failed, 0); assert.ok(report.evidence);
  if (portfolio) {
    assert.deepEqual(report.source, source);
    stage("portfolio-unapproved-destination");
    await assertPortfolioReleaseDestinationDenied(call, scope, portfolio.foreignWorkspaceId, {
      systemId: firstBuild.systemId, revisionId: firstBuild.revisionId, buildId: firstBuild.buildId,
      buildRevision: firstBuild.buildRevision, lockDigest: firstBuild.lockDigest!, testTaskId: report.taskId,
    });
    assert.deepEqual(await input.readRevision(form), repaired);
    const foreignInventory = await portfolio.readReleaseInventory(portfolio.foreignWorkspaceId);
    assert.ok(Array.isArray(foreignInventory) && foreignInventory.length === 0,
      "The other workspace must not receive a release from denied preparation.");
    evidence.portfolio_foreign_release_destination_refused = true;
  }
  const firstRelease = await publish(firstBuild, report.taskId, "form-release", report.evidence.digest);
  evidence.fixed_data_tests_and_report_cleanup = true;
  if (portfolio) evidence.portfolio_test_report_bound_to_release = true;

  form = await design(form, [{kind: "configure", instanceId: field.instanceId, values: {label: portfolio ? "Updated inventory request" : "Updated request summary"}}], "form-revise");
  let secondRelease: Awaited<ReturnType<typeof publish>> | undefined;
  if (!portfolio) {
    const secondBuild = await build(form, "revised-build");
    secondRelease = await publish(secondBuild, undefined, "revised-release");
    assert.notEqual(firstRelease.releaseId, secondRelease.releaseId);
    const comparison = assetValue(await call("aisb_read_system", {...scope, releaseComparison: {leftReleaseId: firstRelease.releaseId, rightReleaseId: secondRelease.releaseId}}));
    assert.equal(assetObject(comparison.left).releaseId, firstRelease.releaseId); assert.equal(assetObject(comparison.right).releaseId, secondRelease.releaseId);
    evidence.original_and_revised_release_sources_preserved = true;
  }

  await lifecycle(firstRelease.releaseId, "operation", "original", async index => {
    // The host's original user API seeds/checks its own synthetic record. This
    // does not grant the MCP client a new generic runtime-data write operation.
    if (index === 0) await input.exerciseRetainedData("create", firstRelease.releaseId);
    if (index === (portfolio ? 4 : 6)) {
      await input.exerciseRetainedData("verify", firstRelease.releaseId);
      evidence.original_data_retained_through_uninstall_and_reinstall = true;
    }
  });

  return {form, original, repaired, firstBuild, report, firstRelease, secondRelease, fieldId: String(field.instanceId)};
}

/** Complete original Form behavior, with no Model input or Model authority. */
export async function runFormSystemBuildingJourney(input: FormSystemWorkflowInput) {
  assert.ok(input.formDataRole === undefined || input.formDataRole === "operator");
  return buildFormJourney(input, await systemJourneyOperations(input));
}

/** Existing combined entry remains compatible with Desktop and other callers. */
export async function runSystemBuildingJourney(input: SystemWorkflowInput) {
  assert.ok(input.formDataRole === undefined || input.formDataRole === "operator");
  const operations = await systemJourneyOperations(input);
  const {fieldId, ...form} = await buildFormJourney(input, operations);
  const model = await buildModelJourney(input, operations);
  return {...form, ...model, fieldId};
}

const assetJourney = policy.journeys.find(journey => journey.id === "asset-to-workspace-release");
assert.ok(assetJourney);
export const assistantAssetPortfolioGoal = assetJourney.goal;

export async function configureAssistantInventoryField(input: {
  call: AssetToolCall;
  scope: AssetScope;
  form: ReturnType<typeof savedSystemReference>;
  fieldId: string;
  approveAndRun(step: Record<string, unknown>): Promise<Extract<HeadlessPlanStepResult, {ok: true}>["value"]>;
}) {
  const {call, scope, form, fieldId} = input;
  const prepared = assetValue(await call("aisb_read_system", {...scope, designChange: {
    systemId: form.systemId, baseRecordRevision: form.recordRevision, baseRevisionId: form.revisionId,
    edits: [{kind: "configure", instanceId: fieldId, values: {label: PORTFOLIO_FORM_FIELD}}], idempotencyKey: randomUUID(),
  }}));
  const result = await input.approveAndRun(preparedSystemPlanStep(prepared, scope));
  assert.ok(result.kind === "committed" && "reference" in result);
  const saved = savedSystemReference(result.reference);
  assert.equal(saved.systemId, form.systemId);
  assert.equal(saved.recordRevision, form.recordRevision + 1);
  assert.notEqual(saved.revisionId, form.revisionId);
  return saved;
}

export function checkAssistantInventoryField(source: SystemBuilderRevision, updated: SystemBuilderRevision,
  selected: Awaited<ReturnType<typeof readSelectedPortfolioAssets>>) {
  assert.equal(updated.systemId, source.systemId);
  assert.equal(updated.targetWorkspaceId, source.targetWorkspaceId);
  assertPortfolioAssetReuse(updated, selected);
  const field = updated.instances.find(instance => instance.instanceId === selected[0]?.instanceId);
  assert.equal(field?.selectedConfiguration?.label, PORTFOLIO_FORM_FIELD);
}

export function createAssistantAssetObservation(host: "desktop" | "managed", now = () => performance.now(), extendedManagedTiming = false) {
  const clock = createPortfolioObservationClock(now);
  const statusReads = new Set<string>();
  const elapsedLimit = extendedManagedTiming && host === "managed"
    ? assetJourney!.managed_assistant_maximum_elapsed_ms ?? assetJourney!.maximum_elapsed_ms.managed
    : assetJourney!.maximum_elapsed_ms[host];
  let calls = 0;
  let clarificationCount = 0;
  return {
    maximumElapsedMs: elapsedLimit,
    action: clock.action,
    poll: clock.poll,
    countCall(call: AssetToolCall): AssetToolCall {
      return (name, input) => {
        calls++;
        if (name === HEADLESS_QUESTION_TOOL_NAME) clarificationCount++;
        const statusTarget = name === "aisb_build_plan_approval_status" && typeof input?.fingerprint === "string"
          ? `plan:${input.fingerprint}` : name === "aisb_read_system" && input?.systemTest !== undefined
            ? `test:${JSON.stringify(input.systemTest)}` : undefined;
        if (statusTarget && statusReads.has(statusTarget)) clock.poll();
        else {
          clock.action();
          if (statusTarget) statusReads.add(statusTarget);
        }
        return call(name, input);
      };
    },
    finish(record: (value: Readonly<ReturnType<typeof clock.finish> & {clarificationCount: number}>) => void) {
      const observed = clock.finish();
      record(Object.freeze({...observed, clarificationCount}));
      assert.ok(calls > 0);
      assert.ok(observed.actionCalls > 0 && observed.actionCalls <= assetJourney!.maximum_action_calls);
      assert.ok(observed.statusPolls <= policy.maximum_status_polls);
      assert.equal(clarificationCount, 0);
      return observed.elapsedMs !== null && observed.elapsedMs <= elapsedLimit;
    },
  };
}

interface TestedFormBuild {
  readonly systemId: string;
  readonly revisionId: string;
  readonly buildId: string;
  readonly buildRevision: number;
  readonly lockDigest: string;
  readonly manifestDigest: string;
}

/** Use the provider's original tool session and the host-owned approval UI. */
export async function publishAssistantAssetRelease(input: {
  call: AssetToolCall;
  scope: AssetScope;
  build: TestedFormBuild;
  test: {taskId: string; evidenceDigest: string};
  foreignWorkspaceId: string;
  startPublicationTurn(): Promise<void>;
  approveAndRun(step: Record<string, unknown>): Promise<Extract<HeadlessPlanStepResult, {ok: true}>["value"]>;
}) {
  const {call, scope, build, test, foreignWorkspaceId} = input;
  const {manifestDigest, ...buildTarget} = build;
  const releaseRequest = {...buildTarget, testTaskId: test.taskId, idempotencyKey: randomUUID()};
  await assertPortfolioReleaseDestinationDenied(call, scope, foreignWorkspaceId, releaseRequest);
  await input.startPublicationTurn();
  const originalRequest = readHeadlessSystemReleasePreparationRequest({version: HEADLESS_CONTRACT_VERSION,
    operation: "systems.prepare-release", input: {...scope, ...releaseRequest}}, scope.hostIncarnationId);
  assert.ok(originalRequest.ok);
  const prepared = readHeadlessPreparedSystemRelease(
    assetValue(await call("aisb_read_system", {...scope, releaseRequest})), originalRequest.request);
  assert.equal(prepared.recordedTest?.manifestDigest, manifestDigest);
  assert.equal(prepared.recordedTest?.evidenceDigest, test.evidenceDigest);
  assert.equal(prepared.recordedTest?.passed, 8);

  const approved = await input.approveAndRun(preparedSystemPlanStep(prepared, scope));
  assert.ok(approved.kind === "committed" && "operation" in approved && approved.operation === "systems.approve-release");
  const expected = prepared.proposal.request.input;
  assert.equal(assetObject(approved.reference).releaseId, expected.releaseId);
  const saved = await readSystemLifecycle(call, scope, {kind: "release", releaseId: expected.releaseId});
  assert.ok(saved.kind === "release");
  assert.equal(saved.systemId, build.systemId);
  assert.equal(saved.revisionId, build.revisionId);
  assert.equal(saved.sourceBuildId, build.buildId);
  assert.equal(saved.lockDigest, build.lockDigest);
  assert.equal(saved.releaseDigest, expected.releaseDigest);
  return saved;
}

export function checkAssistantAssetReleaseInventory(raw: unknown, expected?: {
  workspaceId: string; releaseId: string; systemId: string; revisionId: string;
  sourceBuildId: string; lockDigest: string; releaseDigest: string;
}) {
  assert.ok(Array.isArray(raw));
  if (!expected) {
    assert.equal(raw.length, 0, "The fresh workspace must still have no saved release.");
    return;
  }
  assert.equal(raw.length, 1, "The fresh workspace must retain one exact release.");
  const saved = assetObject(raw[0]);
  assert.equal(saved.targetWorkspaceId, expected.workspaceId);
  assert.equal(saved.releaseId, expected.releaseId);
  assert.equal(saved.systemId, expected.systemId);
  assert.equal(saved.systemRevisionId, expected.revisionId);
  assert.equal(saved.sourceBuildId, expected.sourceBuildId);
  assert.equal(saved.lockDigest, expected.lockDigest);
  assert.equal(saved.releaseDigest, expected.releaseDigest);
}

/** Run each short request within its original consent and provider-call limit. */
export async function verifyAssistantAssetRuntime(input: {
  call: AssetToolCall;
  scope: AssetScope;
  releaseId: string;
  startTurn(action: "install" | "start" | "stop" | "uninstall"): Promise<void>;
  endTurn(): Promise<void>;
  approveAndRun(step: Record<string, unknown>): Promise<Extract<HeadlessPlanStepResult, {ok: true}>["value"]>;
}) {
  const {call, scope, releaseId} = input;
  let lastOutcome: HeadlessPublishedSystemLifecycle | undefined;
  for (const [action, expectedState] of [["install", "active-stopped"], ["start", "running"],
    ["stop", "active-stopped"], ["uninstall", "not-installed"]] as const) {
    await input.startTurn(action);
    if (!lastOutcome) {
      const query = readHeadlessPublishedSystemLifecycleRequest({version: HEADLESS_CONTRACT_VERSION,
        operation: "systems.read-lifecycle", input: {...scope, releaseId}}, scope.hostIncarnationId);
      assert.ok(query.ok);
      const raw = await call("aisb_read_system", {...scope, publishedStatus: {releaseId}});
      const status = readHeadlessPublishedSystemLifecycleReply(raw, query.request);
      if (!status.ok) throw new AssetWorkflowDiagnosticError(status.code);
      lastOutcome = status.value;
    }
    // Carry only the original prior revision. The existing preparation owner
    // reads current lifecycle state again and rejects an intervening change.
    assert.ok(lastOutcome.eligibleActions.includes(action));
    const prepared = assetValue(await call("aisb_read_system", {...scope, operationRequest: {
      releaseId, action, expectedRevision: lastOutcome.revision, idempotencyKey: randomUUID(),
    }}));
    const result = await input.approveAndRun(preparedSystemPlanStep(prepared, scope));
    assert.ok(result.kind === "completed" && result.operation === "systems.invoke-lifecycle");
    assert.equal(result.reference.releaseId, releaseId);
    assert.equal(result.reference.action, action);
    assert.equal(result.reference.observation, "at-operation-completion");
    assert.equal(result.reference.lifecycle.state, expectedState);
    assert.equal(result.reference.lifecycle.operationalAuthority, "not-granted");
    assert.equal(result.outcome, "succeeded");
    lastOutcome = result.reference.lifecycle;
    await input.endTurn();
  }
}
