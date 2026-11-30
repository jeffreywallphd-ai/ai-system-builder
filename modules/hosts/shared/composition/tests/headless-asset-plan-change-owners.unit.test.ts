import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtemp, realpath, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import test from "node:test";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createLocalAssetCompositionPlanRepositoryAdapter} from "../../../../adapters/persistence/asset-composition";
import {createLocalEffectiveAssetProjectionRepositoryAdapter} from "../../../../adapters/persistence/effective-asset-projections";
import {openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy} from "../../../../adapters/persistence/sqlite";
import {createStructuredHeadlessPlanReviewRepository} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {prepareStructuredHeadlessPlanStep, prepareStructuredHeadlessPlanStepWithAssetPlans,
  prepareStructuredHeadlessPlanStepWithModels} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {PrepareHeadlessAssetPlanChangeUseCase} from "../../../../application/use-cases/asset/headless-asset-plan-change.use-case";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeEffectiveAssetProjectionRecord} from "../../../../contracts/effective-asset-projections";
import {HEADLESS_CONTRACT_VERSION as version, parseHeadlessBuildPlanProposal, type HeadlessHostIncarnationId} from "../../../../contracts/headless";
import type {HeadlessAssetPlanChange, HeadlessAssetPlanChangeRequest} from "../../../../contracts/headless/headless-asset-plan-change";
import type {HeadlessPlanReviewTarget} from "../../../../application/ports/system-builder/headless-build-plan-review.port";
import {composeOwnedHeadlessAssetPlanChanges, createOwnedAssetPlanReviewValidation} from "../headlessAssetPlanChanges";

const scope = {organizationId: createOrganizationId("plan-org"), workspaceId: createWorkspaceId("plan-workspace"),
  principalId: "principal.plan", registeredClientId: "41a96fc3-d2b8-4414-bd29-00059badc72d"};
const host = "a19268c1-5938-4fb0-a61f-9c38c9824d64" as HeadlessHostIncarnationId, at = "2026-11-30T00:00:00.000Z";
const key = (index: number) => `a6f56324-2051-462c-b45b-${index.toString(16).padStart(12, "0")}`;
async function fixture(documents = createInMemoryStructuredDocumentStore()) {
  const rootDirectory = "synthetic-plan-write-root", partition = documents.forOrganization(scope.organizationId);
  await createLocalWorkspaceRepository({documents: partition, rootDirectory}).saveWorkspace({workspaceId: scope.workspaceId,
    organizationId: scope.organizationId, displayName: "Plan fixture", status: "active", createdAt: at, updatedAt: at});
  const projections = createLocalEffectiveAssetProjectionRepositoryAdapter({documents: partition, rootDir: rootDirectory});
  for (const id of ["data", "output", "other"]) {
    const reference = {kind: "asset-definition-version" as const, id: `example.${id}` as never, version: "1.0.0"};
    await projections.saveEffectiveAssetProjectionRecord(normalizeEffectiveAssetProjectionRecord({projectionId: `projection.${id}` as never,
      targetWorkspaceId: scope.workspaceId, source: {sourceKind: "workspace-authored", targetWorkspaceId: scope.workspaceId, effectiveAssetReference: reference},
      target: {targetWorkspaceId: scope.workspaceId, effectiveAssetReference: reference, intendedPolicy: "safe-fields-only"}, effectiveAssetReference: reference,
      sourceKind: "workspace-authored", status: "ready", policy: "safe-fields-only", projectedFields: {}, diagnostics: [], blockers: [],
      provenance: {kind: "projected-from-authored-asset-revision", targetWorkspaceId: scope.workspaceId, operationAt: at}, createdAt: at, updatedAt: at}));
  }
  const plans = createLocalAssetCompositionPlanRepositoryAdapter({documents: partition, rootDir: rootDirectory});
  const state = {current: true, allowed: true, now: Date.parse(at), validations: 0, mutations: 0};
  const isCurrent = () => state.current;
  const policy = async (owner: StructuredDocumentStore, target: HeadlessPlanReviewTarget) => owner.organizationId === undefined && state.allowed && state.current &&
    target.hostIncarnationId === host && JSON.stringify(target.scope) === JSON.stringify(scope);
  const original = composeOwnedHeadlessAssetPlanChanges(rootDirectory, policy, () => state.now);
  const changes = {async validate(...args: Parameters<typeof original.validate>) {state.validations++; return original.validate(...args);},
    async mutate(...args: Parameters<typeof original.mutate>) {state.mutations++; return original.mutate(...args);}};
  const reviews = createStructuredHeadlessPlanReviewRepository(documents, policy, () => state.now, undefined,
    false, false, false, false, false, false, undefined, false, false, undefined, false, false, undefined, undefined,
    {allowNew: true, allowStored: true, validate: createOwnedAssetPlanReviewValidation(changes, isCurrent)});
  const app = new HeadlessBuildPlanReviewUseCase(reviews, () => state.now);
  async function prepareRequest(change: HeadlessAssetPlanChange, index: number) {
    const raw: HeadlessAssetPlanChangeRequest = {version, operation: "assets.change-plan", input: {hostIncarnationId: host,
      workspaceId: scope.workspaceId, idempotencyKey: key(index), change}};
    const compiler = new PrepareHeadlessAssetPlanChangeUseCase({organizationId: scope.organizationId, plans, projections,
      workspaceAccess: {async authorize() {if (!state.allowed) throw new Error("Denied");}}});
    const compiled = await compiler.execute(raw, {hostIncarnationId: host, context: {organizationId: scope.organizationId,
      principalId: scope.principalId, workspaceId: scope.workspaceId}, clientId: scope.registeredClientId, isCurrent, stillAllowed: async () => state.allowed});
    assert.ok(compiled.ok, JSON.stringify(compiled));
    return {...raw, input: {...raw.input, sourceFingerprint: compiled.prepared.sourceFingerprint}};
  }
  async function propose(requests: readonly HeadlessAssetPlanChangeRequest[]) {
    const proposal = {hostIncarnationId: host, workspaceId: scope.workspaceId, steps: requests.map(request => {
      const {hostIncarnationId: _host, workspaceId: _workspace, ...fields} = request.input; return {operation: request.operation, ...fields};})};
    const parsed = parseHeadlessBuildPlanProposal(proposal, host, {allowLocalFileSave: false, allowAssetPlanChanges: true}); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    const target: HeadlessPlanReviewTarget = {hostIncarnationId: host, scope, fingerprint};
    const staged = await reviews.propose({target, isCurrent, proposal}); assert.ok(staged.ok, JSON.stringify(staged));
    return {proposal, target,
      decide: (expectedRevision: number, decision: {kind: "approve"; mode: "whole-plan" | "each-change"; step?: number} | {kind: "revoke"}) =>
        app.decide({fingerprint, expectedRevision, decision}, host, scope, {organizationId: scope.organizationId, principalId: scope.principalId,
          channel: "app-popup", isCurrent, canDecide: async () => state.allowed}),
      prepare: (step = 1, approvalRevision = 2) => prepareStructuredHeadlessPlanStepWithAssetPlans(documents,
        {target, isCurrent, step, approvalRevision}, async (owner, actual) => policy(owner, {...target, scope: actual}), () => state.now,
        "serialized-owner", false, undefined, undefined, undefined, undefined, undefined, undefined, false, false, undefined, false, changes)};
  }
  return {documents, partition, rootDirectory, state, changes, reviews, plans, projections, prepareRequest, propose, isCurrent, policy};
}
const build: HeadlessAssetPlanChange = {kind: "build", name: "Data report", assets: [{projectionId: "projection.data" as never, role: "data-source"},
  {projectionId: "projection.output" as never, role: "output"}], connections: [{sourceProjectionId: "projection.data" as never,
    targetProjectionId: "projection.output" as never, relationshipKind: "feeds-into"}]};
test("one original approval atomically builds a meaningful saved plan; reconnection replays without recompilation", async () => {
  const f = await fixture(), request = await f.prepareRequest(build, 1), p = await f.propose([request]);
  assert.equal(await p.prepare(), undefined); assert.ok((await p.decide(1, {kind: "approve", mode: "whole-plan"})).ok);
  const step = await p.prepare(); assert.ok(step?.kind === "asset-plan");
  const result = await step.run(); assert.equal(result.kind, "committed");
  const saved = await f.plans.readAssetCompositionPlanRecord(scope.workspaceId, `plan.headless-${key(1)}` as never);
  assert.equal(saved?.nodes.length, 2); assert.equal(saved?.relationships.length, 1); assert.notEqual(saved?.status, "draft");
  assert.doesNotMatch(JSON.stringify(result), /Data report|projectedFields|provenance|nodes/);
  const validations = f.state.validations;
  const reopened = await p.prepare(); assert.ok(reopened?.kind === "asset-plan");
  const repeated = await reopened.run(); assert.equal(repeated.kind, "replayed");
  assert.equal(f.state.validations, validations); assert.equal(f.state.mutations, 1);
  assert.equal(await step.publishIfCurrent(() => true), true);
  assert.ok((await p.decide(2, {kind: "revoke"})).ok);
  assert.equal((await reopened.run()).kind, "denied"); assert.equal(await step.publishIfCurrent(() => assert.fail("No egress")), false);
});
test("source changes with an unchanged timestamp refuse both a new proposal and a fresh approved write", async () => {
  const f = await fixture(), create = await f.prepareRequest({kind: "create", name: "Original"}, 2), p = await f.propose([create]);
  assert.ok((await p.decide(1, {kind: "approve", mode: "whole-plan"})).ok);
  const first = await p.prepare(); assert.ok(first?.kind === "asset-plan"); assert.equal((await first.run()).kind, "committed");
  const planId = `plan.headless-${key(2)}` as never, rename = await f.prepareRequest({kind: "rename", planId, name: "New"}, 3);
  const r = await f.propose([rename]); assert.ok((await r.decide(1, {kind: "approve", mode: "whole-plan"})).ok);
  const ready = await r.prepare(); assert.ok(ready?.kind === "asset-plan");
  const saved = await f.plans.readAssetCompositionPlanRecord(scope.workspaceId, planId); assert.ok(saved);
  await f.plans.updateAssetCompositionPlanRecord({...saved, description: "Changed without timestamp"});
  assert.equal((await ready.run()).kind, "stale");
  // Reading the old immutable proposal remains allowed. A new proposal must be validated.
  const proposal = {...r.proposal, steps: r.proposal.steps.map(step => ({...step, idempotencyKey: key(30)}))};
  const parsed = parseHeadlessBuildPlanProposal(proposal, host, {allowLocalFileSave: false, allowAssetPlanChanges: true}); assert.ok(parsed.ok);
  const target = {...r.target, fingerprint: createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex")};
  const stale = await f.reviews.propose({target, proposal, isCurrent: f.isCurrent});
  assert.equal(stale.ok, false);
  assert.equal((await f.plans.readAssetCompositionPlanRecord(scope.workspaceId, planId))?.name, "Original");
});
test("each-change order uses prior causal receipts after the approval revision advances", async () => {
  const f = await fixture(), p = await f.propose([await f.prepareRequest({kind: "create", name: "First"}, 4), await f.prepareRequest({kind: "create", name: "Second"}, 5)]);
  assert.ok((await p.decide(1, {kind: "approve", mode: "each-change", step: 1})).ok);
  assert.equal(await p.prepare(2, 2), undefined);
  const first = await p.prepare(1, 2); assert.ok(first?.kind === "asset-plan"); assert.equal((await first.run()).kind, "committed");
  assert.ok((await p.decide(2, {kind: "approve", mode: "each-change", step: 2})).ok);
  assert.equal((await first.run()).kind, "denied");
  const second = await p.prepare(2, 3); assert.ok(second?.kind === "asset-plan"); assert.equal((await second.run()).kind, "committed");
});
test("old execution wrappers and an omitted proposal validator never activate asset writes", async () => {
  const f = await fixture(), request = await f.prepareRequest({kind: "create", name: "Private"}, 6), p = await f.propose([request]);
  assert.ok((await p.decide(1, {kind: "approve", mode: "whole-plan"})).ok);
  const query = {target: p.target, isCurrent: f.isCurrent, step: 1, approvalRevision: 2};
  assert.equal(await prepareStructuredHeadlessPlanStep(f.documents, query, async () => true), undefined);
  assert.equal(await prepareStructuredHeadlessPlanStepWithModels(f.documents, query, async () => true), undefined);
  const plain = createStructuredHeadlessPlanReviewRepository(f.documents, async () => true, () => f.state.now);
  assert.equal((await plain.read({target: p.target, isCurrent: f.isCurrent})).ok, false);
  const notValidated = createStructuredHeadlessPlanReviewRepository(f.documents, async () => true, () => f.state.now, undefined,
    false, false, false, false, false, false, undefined, false, false, undefined, false, false, undefined, undefined, {allowNew: true, allowStored: true});
  assert.equal((await notValidated.propose({target: p.target, proposal: p.proposal, isCurrent: f.isCurrent})).ok, false);
});
test("actual SQLite records and causal receipts survive reopen without another mutation", async () => {
  const directory = await realpath(await mkdtemp(path.join(await realpath(tmpdir()), "asset-plan-write-")));
  const policy = resolveLocalSqliteDatabasePolicy({dataRootDirectory: directory}); let db = await openLocalSqliteDatabase({policy});
  try {
    const f = await fixture(db.documents), request = await f.prepareRequest(build, 7), p = await f.propose([request]);
    assert.ok((await p.decide(1, {kind: "approve", mode: "whole-plan"})).ok);
    const first = await p.prepare(); assert.ok(first?.kind === "asset-plan"); const result = await first.run(); assert.equal(result.kind, "committed");
    await db.close(); db = await openLocalSqliteDatabase({policy});
    const reopened = await fixture(db.documents), retry = await reopened.propose([request]);
    const step = await retry.prepare(); assert.ok(step?.kind === "asset-plan");
    const replay = await step.run(); assert.equal(replay.kind, "replayed");
    assert.ok("reference" in replay && "reference" in result); assert.deepEqual(replay.reference, result.reference);
    assert.equal(reopened.state.mutations, 0);
  } finally {await db.close(); await rm(directory, {recursive: true, force: true});}
});

test("original edit commands preserve relationship guards, selected roles and finite results", async () => {
  const f = await fixture(); let index = 40;
  async function apply(change: HeadlessAssetPlanChange) {
    const p = await f.propose([await f.prepareRequest(change, index++)]);
    assert.ok((await p.decide(1, {kind: "approve", mode: "whole-plan"})).ok);
    const step = await p.prepare(); assert.ok(step?.kind === "asset-plan");
    const result = await step.run(); assert.equal(result.kind, "committed", change.kind); return result;
  }
  const planId = `plan.headless-${key(40)}` as never;
  await apply({kind: "create", name: "Plan"});
  await apply({kind: "select-projection", planId, projectionId: "projection.data" as never, role: "data-source"});
  await apply({kind: "select-projection", planId, projectionId: "projection.output" as never, role: "output"});
  let saved = await f.plans.readAssetCompositionPlanRecord(scope.workspaceId, planId); assert.ok(saved);
  const [source, target] = saved.nodes; assert.ok(source && target);
  await apply({kind: "set-role", planId, nodeId: target.nodeId, role: "supporting-asset"});
  await apply({kind: "connect", planId, sourceNodeId: source.nodeId, targetNodeId: target.nodeId, relationshipKind: "feeds-into"});
  const remove = await f.propose([await f.prepareRequest({kind: "remove-projection", planId, projectionId: "projection.data" as never}, index++)]);
  assert.ok((await remove.decide(1, {kind: "approve", mode: "whole-plan"})).ok);
  const guarded = await remove.prepare(); assert.ok(guarded?.kind === "asset-plan"); assert.equal((await guarded.run()).kind, "unconfirmed");
  saved = await f.plans.readAssetCompositionPlanRecord(scope.workspaceId, planId); assert.ok(saved); assert.equal(saved.nodes.length, 2);
  assert.equal(saved.nodes[1].role, "supporting-asset");
  await apply({kind: "disconnect", planId, relationshipId: saved.relationships[0].relationshipId});
  await apply({kind: "remove-projection", planId, projectionId: "projection.data" as never});
  await apply({kind: "rename", planId, name: "Edited", description: ""});
  await apply({kind: "validate", planId});
  saved = await f.plans.readAssetCompositionPlanRecord(scope.workspaceId, planId); assert.ok(saved);
  assert.equal(saved.name, "Edited"); assert.equal(saved.description, ""); assert.equal(saved.nodes.length, 1); assert.equal(saved.relationships.length, 0);
});
