import assert from "node:assert/strict";
import test from "node:test";
import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION} from "../../../../contracts/headless";
import {createStructuredHeadlessPlanReviewRepository, createStructuredHeadlessStoredPlanReviewRepository,
  readStructuredHeadlessPlanModelPermission} from "../createStructuredHeadlessPlanReviewRepository";
import {prepareStructuredHeadlessPlanStep, prepareStructuredHeadlessPlanStepWithModels, prepareStructuredHeadlessPlanStepWithTraining,
  prepareStructuredHeadlessPlanStepWithTrainingSave, prepareStructuredHeadlessPlanStepWithAssetPlans,
  prepareStructuredHeadlessPlanStepWithAssetDrafts, prepareStructuredHeadlessPlanStepWithAssetDraftTransitions,
  prepareStructuredHeadlessPlanStepWithSystemDesigns} from "../createStructuredHeadlessPlanStepOperationStore";
import {systemDesignPlanFixture} from "./headless-system-design-plan.fixture";
import {createStructuredHeadlessOperationStore} from "../createStructuredHeadlessOperationStore";

for (const storage of ["Core", "SQLite"] as const) test(`${storage} original approved design Save creates one exact revision and replays without revalidating its historical base`, async t => {
  const f = await systemDesignPlanFixture(t, storage); assert.ok((await f.propose()).ok);
  assert.equal(await f.open(), undefined, "No approval means no effect owner.");
  assert.ok((await f.decide(1, {kind: "approve", mode: "whole-plan"})).ok);
  const saved = await f.execute(); assert.ok(saved?.ok && saved.value.kind === "committed", JSON.stringify(saved));
  const record = await f.repository.readRecord(f.scope.workspaceId, f.record.systemId); assert.equal(record?.revision, f.record.revision + 1);
  assert.ok(record?.currentRevisionId); const revised = await f.repository.readRevision(f.scope.workspaceId, f.record.systemId, record.currentRevisionId); assert.ok(revised);
  assert.equal(revised.instances.find(v => v.instanceId === "node.first")?.selectedConfiguration?.label, "Reviewed area");
  assert.deepEqual(await f.repository.readRevision(f.scope.workspaceId, f.record.systemId, f.base.revisionId), f.base);
  const compilations = f.flags.compilations; f.flags.sourceAllowed = false;
  const replayed = await f.execute(); assert.ok(replayed?.ok && replayed.value.kind === "replayed", JSON.stringify(replayed));
  assert.deepEqual(replayed.value.reference, saved.value.reference); assert.equal(f.flags.compilations, compilations);
  assert.equal((await f.repository.listRevisions(f.scope.workspaceId, f.record.systemId)).length, 2);
  assert.ok((await f.decide(2, {kind: "revoke"})).ok); assert.equal(await f.open(3), undefined);
});

for (const storage of ["Core", "SQLite"] as const) test(`${storage} permission withdrawal during the mutation-transaction compiler leaves no revision or receipt`, async t => {
  const f = await systemDesignPlanFixture(t, storage); assert.ok((await f.propose()).ok);
  assert.ok((await f.decide(1, {kind: "approve", mode: "whole-plan"})).ok);
  const prepared = await f.open(); assert.ok(prepared?.kind === "system");
  const before = f.flags.compilations;
  // The next compilation happens inside the original operation transaction,
  // after the already prepared author has staged its exact Save.
  f.flags.mutateReply = value => {f.flags.allowed = false; return value;};
  const result = await f.author(f.platform, prepared.operations).execute(prepared.request, f.host, f.grant);
  assert.equal(result.ok, false); assert.equal(f.flags.compilations, before + 1);
  assert.deepEqual(await f.repository.readRecord(f.scope.workspaceId, f.record.systemId), f.record);
  assert.deepEqual(await f.repository.listRevisions(f.scope.workspaceId, f.record.systemId), [f.base]);
  assert.equal((await f.partition.listDocuments("headless/system-builder/receipts")).length, 0);
});

test("original child removal counts are bound before approval and remove the complete selected subtree", async t => {
  const f = await systemDesignPlanFixture(t, "Core", true); assert.equal(f.first.summary.removeCount, 1); assert.equal(f.first.summary.removedInstanceCount, 2);
  assert.ok((await f.propose()).ok); assert.ok((await f.decide(1, {kind: "approve", mode: "each-change", step: 1}, "authenticated-chat")).ok);
  const result = await f.execute(); assert.ok(result?.ok);
  const saved = await f.repository.readRevision(f.scope.workspaceId, f.record.systemId, result.value.kind === "preview" ? "never" as never : result.value.reference.revisionId); assert.ok(saved);
  assert.ok(!saved.instances.some(v => v.instanceId === "node.parent" || v.instanceId === "node.child"));
  assert.equal(saved.instances.some(v => v.definitionRef.id === "builtin.layout.page.single"), true);
});

test("legacy proposal, stored approval, permission and every execution wrapper remain disabled", async t => {
  const f = await systemDesignPlanFixture(t);
  const legacy = createStructuredHeadlessPlanReviewRepository(f.platform, async () => true, () => f.flags.now);
  assert.equal((await legacy.propose({...f.query, proposal: f.proposal})).ok, false);
  assert.ok((await f.propose()).ok);
  const oldStored = createStructuredHeadlessStoredPlanReviewRepository(f.platform, async () => true, () => f.flags.now, true, true, true, true, true, true, true);
  assert.equal((await oldStored.read(f.query)).ok, false);
  assert.equal(await readStructuredHeadlessPlanModelPermission(f.partition, f.target, true, true), undefined);
  assert.ok((await f.decide(1, {kind: "approve", mode: "whole-plan"})).ok);
  const before = f.flags.compilations;
  for (const open of [prepareStructuredHeadlessPlanStep, prepareStructuredHeadlessPlanStepWithModels, prepareStructuredHeadlessPlanStepWithTraining,
    prepareStructuredHeadlessPlanStepWithTrainingSave, prepareStructuredHeadlessPlanStepWithAssetPlans,
    prepareStructuredHeadlessPlanStepWithAssetDrafts, prepareStructuredHeadlessPlanStepWithAssetDraftTransitions]) {
    const input = f.stepOptions(); input[14] = async () => undefined; input[15] = true;
    input[16] = {} as never; input[17] = {} as never; input[18] = {} as never;
    assert.equal(await open(...input), undefined);
  }
  assert.equal(f.flags.compilations, before); assert.equal((await f.repository.listRevisions(f.scope.workspaceId, f.record.systemId)).length, 1);
});

test("a separately configured stored approval owner reads/decides without being able to propose", async t => {
  const f = await systemDesignPlanFixture(t); assert.ok((await f.propose()).ok);
  const stored = createStructuredHeadlessStoredPlanReviewRepository(f.platform, async () => true, () => f.flags.now,
    false, false, false, false, false, false, false, true);
  assert.ok((await stored.read(f.query)).ok); assert.equal("propose" in stored, false);
  assert.deepEqual(await readStructuredHeadlessPlanModelPermission(f.partition, f.target, false, false, true), {requiresModelRead: false, requiresArtifactWrite: false});
});

test("current denied access, expired approval and retired lifetime never create another revision", async t => {
  for (const kind of ["denied", "expired", "retired"] as const) {
    const f = await systemDesignPlanFixture(t); assert.ok((await f.propose()).ok); assert.ok((await f.decide(1, {kind: "approve", mode: "whole-plan"})).ok);
    if (kind === "denied") f.flags.allowed = false;
    if (kind === "expired") f.flags.now += 15 * 60 * 1000;
    if (kind === "retired") f.flags.current = false;
    assert.equal(await f.open(), undefined, kind); assert.equal((await f.repository.listRevisions(f.scope.workspaceId, f.record.systemId)).length, 1);
  }
});

test("compiler output cannot change digest, requirements, counts, private fields or workspace", async t => {
  for (const kind of ["digest", "scope", "summary", "private", "workspace", "proxy"] as const) {
    const f = await systemDesignPlanFixture(t); assert.ok((await f.propose()).ok); assert.ok((await f.decide(1, {kind: "approve", mode: "whole-plan"})).ok);
    let traps = 0;
    f.flags.mutateReply = value => {
      const copy = structuredClone(value);
      if (kind === "digest") return {...copy, proposal: {...copy.proposal, sourceFingerprint: "sha256:" + "b".repeat(64), request: {...copy.proposal.request, input: {...copy.proposal.request.input, previewDigest: "b".repeat(64)}}}};
      if (kind === "scope") return {...copy, requiredScopes: [...copy.requiredScopes, "model:read"]};
      if (kind === "summary") return {...copy, summary: {...copy.summary, removedInstanceCount: 1}};
      if (kind === "private") return {...copy, settings: "PRIVATE"};
      if (kind === "workspace") return {...copy, workspaceId: createWorkspaceId("workspace.foreign")};
      return new Proxy(copy, {ownKeys() {traps++; return [];}});
    };
    assert.equal(await f.open(), undefined, kind); assert.equal(traps, 0);
    assert.equal((await f.repository.listRevisions(f.scope.workspaceId, f.record.systemId)).length, 1);
  }
});

test("original compile method/receiver is captured before policy waits and authority cannot revive", async t => {
  const f = await systemDesignPlanFixture(t); assert.ok((await f.propose()).ok); assert.ok((await f.decide(1, {kind: "approve", mode: "whole-plan"})).ok);
  const original = f.owner.prepare; let swapped = false;
  f.flags.onAuthorize = () => {if (!swapped) {swapped = true; f.owner.prepare = async () => {throw new Error("Replacement compiler must not run.");};}};
  assert.ok(await f.open()); f.owner.prepare = original; f.flags.onAuthorize = undefined;
  const options = f.stepOptions(); let calls = 0;
  options[1] = {...options[1], isCurrent() {return ++calls !== 2;}};
  assert.equal(await prepareStructuredHeadlessPlanStepWithSystemDesigns(...options), undefined);
  const invalidPolicy = f.stepOptions(); invalidPolicy[2] = async () => ({allowed: true}) as never;
  assert.equal(await prepareStructuredHeadlessPlanStepWithSystemDesigns(...invalidPolicy), undefined);
});

test("exact encoded review survives JSONB member reordering and retains original fingerprint", async t => {
  const f = await systemDesignPlanFixture(t); assert.ok((await f.propose()).ok);
  const [row] = await f.partition.listDocuments<Record<string, unknown>>("headless/system-builder/plan-reviews"); assert.ok(row);
  assert.equal(row.value.version, 6); assert.equal(typeof row.value.proposalJson, "string");
  const reordered = Object.fromEntries(Object.entries(row.value).reverse());
  // Reordering storage keys is not a new decision, so retain the saved row revision.
  const fakePartition = {...f.partition, async readDocument<T>(namespace: string, key: string) {
    const found = await f.partition.readDocument<T>(namespace, key);
    return found && namespace === row.namespace && key === row.key ? {...found, value: reordered as T} : found;
  }};
  const {readStructuredApprovedPlan} = await import("../createStructuredHeadlessPlanReviewRepository");
  assert.ok((await f.decide(1, {kind: "approve", mode: "whole-plan"})).ok);
  // Refresh the state after the real decision while retaining the exact proposal string.
  const [latest] = await f.partition.listDocuments<Record<string, unknown>>(row.namespace);
  Object.assign(reordered, latest.value);
  const approved = await readStructuredApprovedPlan(fakePartition, f.target, 2, 1); assert.ok(approved);
  assert.ok(isDeepStrictEqual(approved.requests, f.parsed.requests));
});

test("withdrawal after preparation denies the original admitted Save and retains the saved source", async t => {
  const f = await systemDesignPlanFixture(t); assert.ok((await f.propose()).ok); assert.ok((await f.decide(1, {kind: "approve", mode: "whole-plan"})).ok);
  const prepared = await f.open(); assert.ok(prepared?.kind === "system");
  assert.ok((await f.decide(2, {kind: "revoke"})).ok);
  const result = await f.author(f.platform, prepared.operations).execute(prepared.request, f.host, f.grant);
  assert.equal(result.ok, false); assert.deepEqual(await f.repository.readRecord(f.scope.workspaceId, f.record.systemId), f.record);
});

test("an ordinary concurrent rename invalidates the approved saved base before a new design write", async t => {
  const f = await systemDesignPlanFixture(t); assert.ok((await f.propose()).ok); assert.ok((await f.decide(1, {kind: "approve", mode: "whole-plan"})).ok);
  const original = f.author(f.platform, createStructuredHeadlessOperationStore(f.platform, () => f.flags.now, {authorize: async () => true}));
  const result = await original.execute({version: HEADLESS_CONTRACT_VERSION, operation: "systems.rename", input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
    systemId: f.record.systemId, baseRecordRevision: f.record.revision, baseRevisionId: f.base.revisionId,
    idempotencyKey: "24aaa01a-1104-4d75-81cc-4d1baa530002", name: "Concurrent rename"}}, f.host, f.grant);
  assert.ok(result.ok, JSON.stringify(result)); assert.equal(await f.open(), undefined);
  assert.equal((await f.repository.listRevisions(f.scope.workspaceId, f.record.systemId)).length, 1);
});

test("a corrupt original shared quota rolls back the new revision and its causal receipt", async t => {
  const f = await systemDesignPlanFixture(t); assert.ok((await f.propose()).ok); assert.ok((await f.decide(1, {kind: "approve", mode: "whole-plan"})).ok);
  const key = createHash("sha256").update(JSON.stringify([f.scope.organizationId, f.scope.workspaceId, f.scope.principalId, f.scope.registeredClientId])).digest("hex");
  await f.partition.writeDocument("headless/system-builder/counts", key, {value: -1});
  const result = await f.execute(); assert.equal(result?.ok, false);
  assert.deepEqual(await f.repository.readRecord(f.scope.workspaceId, f.record.systemId), f.record);
  assert.equal((await f.partition.listDocuments("headless/system-builder/receipts")).length, 0);
});

test("invalid asynchronous lifetime gates deny and an issued gate stays retired after access returns", async t => {
  const f = await systemDesignPlanFixture(t); assert.ok((await f.propose()).ok); assert.ok((await f.decide(1, {kind: "approve", mode: "whole-plan"})).ok);
  const invalid = f.stepOptions(); invalid[1] = {...invalid[1], isCurrent: (() => Promise.resolve(true)) as never};
  assert.equal(await prepareStructuredHeadlessPlanStepWithSystemDesigns(...invalid), undefined);
  const prepared = await f.open(); assert.ok(prepared);
  f.flags.current = false; assert.equal(prepared.isCurrent(), false);
  f.flags.current = true; assert.equal(prepared.isCurrent(), false);
});
