import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createLocalAssetCompositionPlanRepositoryAdapter} from "../../../../adapters/persistence/asset-composition";
import {createLocalEffectiveAssetProjectionRepositoryAdapter} from "../../../../adapters/persistence/effective-asset-projections";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeAssetCompositionPlan, type AssetCompositionPlan} from "../../../../contracts/asset-composition";
import {normalizeEffectiveAssetProjectionRecord} from "../../../../contracts/effective-asset-projections";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessHostIncarnationId} from "../../../../contracts/headless/headless-protocol";
import type {HeadlessAssetPlanChange} from "../../../../contracts/headless/headless-asset-plan-change";
import {PrepareHeadlessAssetPlanChangeUseCase} from "../headless-asset-plan-change.use-case";

const organizationId = createOrganizationId("plan-org"), workspaceId = createWorkspaceId("plan-workspace"), planId = "plan.report" as never;
const hostIncarnationId = "a19268c1-5938-4fb0-a61f-9c38c9824d64" as HeadlessHostIncarnationId;
const idempotencyKey = "2bf65111-160a-4ab6-93f2-d7f4c8c83277", at = "2026-11-30T00:00:00.000Z";
const forbidden = {ok: false, code: "headless.forbidden"}, unavailable = {ok: false, code: "headless.unavailable"}, stale = {ok: false, code: "headless.stale"};
const request = (change: HeadlessAssetPlanChange = {kind: "validate", planId}) => ({version, operation: "assets.change-plan", input: {hostIncarnationId, workspaceId, idempotencyKey, change}});
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
async function fixture() {
  const documents = createInMemoryStructuredDocumentStore().forOrganization(organizationId), options = {documents, rootDir: "synthetic-plan-root"};
  const nativePlans = createLocalAssetCompositionPlanRepositoryAdapter(options), nativeProjections = createLocalEffectiveAssetProjectionRepositoryAdapter(options);
  const projection = (id: string) => {
    const effectiveAssetReference = {kind: "asset-definition-version" as const, id: `example.${id}` as never, version: "1.0.0", label: "PRIVATE REFERENCE LABEL"};
    return normalizeEffectiveAssetProjectionRecord({projectionId: `projection.${id}` as never, targetWorkspaceId: workspaceId,
      source: {sourceKind: "workspace-authored", targetWorkspaceId: workspaceId, effectiveAssetReference, sourceLabel: "PRIVATE PROVENANCE"},
      target: {targetWorkspaceId: workspaceId, effectiveAssetReference, intendedPolicy: "safe-fields-only"}, effectiveAssetReference, sourceKind: "workspace-authored",
      status: "ready", policy: "safe-fields-only", projectedFields: {}, diagnostics: [], blockers: [],
      provenance: {kind: "projected-from-authored-asset-revision", targetWorkspaceId: workspaceId, operationAt: at}, createdAt: at, updatedAt: at});
  };
  const projected = [projection("data"), projection("report"), projection("extra")];
  for (const value of projected) await nativeProjections.saveEffectiveAssetProjectionRecord(value);
  const saved = normalizeAssetCompositionPlan({planId, targetWorkspaceId: workspaceId, name: "PRIVATE EXISTING PLAN", status: "draft",
    selectedProjections: projected.slice(0, 2).map(value => ({targetWorkspaceId: workspaceId, projectionId: value.projectionId, effectiveAssetReference: value.effectiveAssetReference})),
    nodes: projected.slice(0, 2).map((value, index) => ({nodeId: index === 0 ? "node.data" as never : "node.report" as never, targetWorkspaceId: workspaceId,
      selectedProjection: {targetWorkspaceId: workspaceId, projectionId: value.projectionId}, effectiveAssetReference: value.effectiveAssetReference,
      role: index === 0 ? "data-source" : "output", status: "planned", requiredCapabilities: [], providedCapabilities: [], diagnostics: [], blockers: [], createdAt: at, updatedAt: at})),
    relationships: [], compatibilityDiagnostics: [], blockers: [], provenance: [], createdAt: at, updatedAt: at,
    planningSummary: {totalNodes: 2, compatibleNodeCount: 0, blockedNodeCount: 0, conflictedNodeCount: 0, missingDependencyCount: 0, staleProjectionCount: 0, unsupportedCount: 0,
      totalRelationships: 0, compatibleRelationshipCount: 0, blockedRelationshipCount: 0, planningReadiness: "draft-not-yet-validated"}});
  await nativePlans.saveAssetCompositionPlanRecord(saved);
  const state = {live: true, readAllowed: true, writeAllowed: true, policy: true as unknown, planReads: 0, projectionReads: 0, policies: 0, writes: 0,
    scopes: [] as string[], onPolicy: () => {}, onPlanRead: (async (_raw: unknown) => {}) as (raw: unknown) => Promise<void>,
    onProjectionRead: (async (_raw: unknown) => {}) as (raw: unknown) => Promise<void>,
    overridePlan: false, planReply: undefined as unknown, overrideProjection: false, projectionReply: undefined as unknown, lastPlan: undefined as AssetCompositionPlan | undefined};
  const noWrite = async (): Promise<never> => {state.writes++; assert.fail("Passive preparation must not write.");};
  function readOnly(store: StructuredDocumentStore): StructuredDocumentStore {
    return {organizationId: store.organizationId, forOrganization: id => readOnly(store.forOrganization(id)), readDocument: store.readDocument.bind(store),
      listDocuments: store.listDocuments.bind(store), listNamespaces: store.listNamespaces.bind(store), writeDocument: noWrite, deleteDocument: noWrite,
      runInTransaction: work => store.runInTransaction(transaction => work(readOnly(transaction)))};
  }
  const readPlans = createLocalAssetCompositionPlanRepositoryAdapter({...options, documents: readOnly(documents)});
  const readProjections = createLocalEffectiveAssetProjectionRepositoryAdapter({...options, documents: readOnly(documents)});
  const plans = {async readAssetCompositionPlanRecord(...args: Parameters<typeof readPlans.readAssetCompositionPlanRecord>) {
    assert.equal(this, plans); state.planReads++; const raw = state.overridePlan ? state.planReply : await readPlans.readAssetCompositionPlanRecord(...args);
    state.lastPlan = raw as AssetCompositionPlan | undefined; await state.onPlanRead(raw); return raw as AssetCompositionPlan | undefined;
  }};
  const projections = {async readEffectiveAssetProjectionRecord(...args: Parameters<typeof readProjections.readEffectiveAssetProjectionRecord>) {
    assert.equal(this, projections); state.projectionReads++; const raw = state.overrideProjection ? state.projectionReply : await readProjections.readEffectiveAssetProjectionRecord(...args);
    await state.onProjectionRead(raw); return raw as Awaited<ReturnType<typeof readProjections.readEffectiveAssetProjectionRecord>>;
  }};
  const workspaceAccess = {async authorize(id: unknown, _operation: string, scope: unknown) {
    assert.equal(this, workspaceAccess); assert.equal(id, workspaceId); state.scopes.push(String(scope));
    if (!state.readAllowed || scope === "asset:write" && !state.writeAllowed) throw new Error("PRIVATE policy denial.");
  }};
  const dependencies = {organizationId, plans, projections, workspaceAccess};
  const authority = {hostIncarnationId, clientId: randomUUID() as string, context: {organizationId, workspaceId, principalId: "principal.plan"},
    isCurrent: () => state.live, async stillAllowed() {state.policies++; state.onPolicy(); return state.policy as boolean;}};
  return {state, dependencies, authority, saved, projected, nativePlans, nativeProjections, owner: new PrepareHeadlessAssetPlanChangeUseCase(dependencies)};
}

test("actual readonly preparation binds saved plans/projections and leaves original records unchanged", async () => {
  const f = await fixture(), result = await f.owner.execute(request(), f.authority); assert.ok(result.ok, JSON.stringify(result));
  assert.equal(result.prepared.approval, "required"); assert.equal(result.prepared.effects, "none"); assert.equal(result.prepared.executionReadiness, "not-checked");
  assert.equal(result.prepared.targetPlanId, planId); assert.equal(result.prepared.planStatus, "draft"); assert.equal(result.prepared.projections.length, 2);
  assert.match(result.prepared.sourceFingerprint, /^sha256:[a-f0-9]{64}$/); assert.match(result.prepared.proposalDigest, /^sha256:[a-f0-9]{64}$/);
  assert.ok(Object.isFrozen(result.prepared) && Object.isFrozen(result.prepared.request.input.change));
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE|sourceLabel|sourceWorkspaceId|projectedFields/);
  assert.deepEqual(result.prepared.requiredScopes, ["workspace:read", "asset:read", "asset:write"]);
  assert.deepEqual(await f.nativePlans.readAssetCompositionPlanRecord(workspaceId, planId), f.saved); assert.equal(f.state.writes, 0);
});

test("specific create, rename, projection, role and connection intents retain original lookup rules", async () => {
  const f = await fixture();
  for (const change of [{kind: "create", name: "New report"}, {kind: "rename", planId, name: "Updated report"},
    {kind: "select-projection", planId, projectionId: "projection.extra", role: "supporting-asset"}, {kind: "remove-projection", planId, projectionId: "projection.data"},
    {kind: "set-role", planId, nodeId: "node.data", role: "input"}, {kind: "connect", planId, sourceNodeId: "node.data", targetNodeId: "node.report", relationshipKind: "feeds-into"}]) {
    const result = await f.owner.execute(request(change as HeadlessAssetPlanChange), f.authority); assert.ok(result.ok, JSON.stringify(change));
  }
  const collision = {...f.saved, planId: `plan.headless-${idempotencyKey}` as never}; await f.nativePlans.saveAssetCompositionPlanRecord(collision);
  assert.deepEqual(await f.owner.execute(request({kind: "create", name: "New report"}), f.authority), stale);
  assert.deepEqual(await f.owner.execute(request({kind: "select-projection", planId, projectionId: "projection.data" as never}), f.authority), stale);
  assert.deepEqual(await f.owner.execute(request({kind: "set-role", planId, nodeId: "node.absent" as never, role: "output"}), f.authority), {ok: false, code: "headless.not-found"});
  const withEdge = {...f.saved, relationships: [{relationshipId: "edge.report" as never, targetWorkspaceId: workspaceId, sourceNodeId: "node.data" as never, targetNodeId: "node.report" as never,
    kind: "feeds-into" as const, compatibilityStatus: "unknown" as const, diagnostics: [], blockers: [], createdAt: at, updatedAt: at}]};
  await f.nativePlans.updateAssetCompositionPlanRecord(withEdge);
  assert.ok((await f.owner.execute(request({kind: "disconnect", planId, relationshipId: "edge.report" as never}), f.authority)).ok);
  assert.deepEqual(await f.owner.execute(request({kind: "connect", planId, sourceNodeId: "node.data" as never, targetNodeId: "node.report" as never, relationshipKind: "feeds-into"}), f.authority), stale);
  const unavailableProjection = {...f.projected[2]!, status: "stale" as const}; await f.nativeProjections.updateEffectiveAssetProjectionRecord(unavailableProjection);
  assert.deepEqual(await f.owner.execute(request({kind: "select-projection", planId, projectionId: unavailableProjection.projectionId}), f.authority), stale);
  await f.nativePlans.updateAssetCompositionPlanRecord({...f.saved, status: "archived"}); assert.deepEqual(await f.owner.execute(request(), f.authority), stale);
  assert.equal(f.state.writes, 0);
});

test("source fingerprints are order-stable and bind real changes even when timestamps do not change", async () => {
  const f = await fixture(), first = await f.owner.execute(request(), f.authority); assert.ok(first.ok);
  f.state.overridePlan = true; f.state.planReply = Object.fromEntries(Object.entries(clone(f.saved)).reverse());
  const reordered = await f.owner.execute(request(), f.authority); assert.ok(reordered.ok); assert.equal(reordered.prepared.proposalDigest, first.prepared.proposalDigest);
  f.state.overridePlan = false;
  await f.nativePlans.updateAssetCompositionPlanRecord({...f.saved, name: "Changed private name"});
  const changed = await f.owner.execute(request(), f.authority); assert.ok(changed.ok); assert.notEqual(changed.prepared.sourceFingerprint, first.prepared.sourceFingerprint);
  assert.equal(changed.prepared.planUpdatedAt, first.prepared.planUpdatedAt);
  const otherClient = {...f.authority, clientId: randomUUID()}; const other = await f.owner.execute(request(), otherClient); assert.ok(other.ok);
  assert.notEqual(other.prepared.sourceFingerprint, changed.prepared.sourceFingerprint);
});

test("permission, identity, callback and currentness loss stop before reads or before output", async () => {
  for (const kind of ["read", "write", "policy", "workspace", "organization", "client"] as const) {
    const f = await fixture();
    if (kind === "read") f.state.readAllowed = false; if (kind === "write") f.state.writeAllowed = false; if (kind === "policy") f.state.policy = false;
    if (kind === "workspace") f.authority.context.workspaceId = createWorkspaceId("foreign"); if (kind === "organization") f.authority.context.organizationId = createOrganizationId("foreign");
    if (kind === "client") f.authority.clientId = "invalid";
    assert.deepEqual(await f.owner.execute(request(), f.authority), forbidden); assert.equal(f.state.planReads + f.state.projectionReads, 0);
  }
  for (const boundary of ["onPolicy", "onPlanRead", "onProjectionRead"] as const) {
    const f = await fixture(); const revoke = async () => {if (boundary === "onPolicy" && !f.state.planReads) return; f.state.live = false;};
    f.state[boundary] = revoke;
    assert.deepEqual(await f.owner.execute(request(), f.authority), forbidden);
  }
  for (const fence of [() => undefined, () => Promise.resolve(true), () => Promise.reject(new Error("PRIVATE")), () => {throw new Error("PRIVATE");}]) {
    const f = await fixture(); f.authority.isCurrent = fence as never;
    assert.deepEqual(await f.owner.execute(request(), f.authority), forbidden); assert.equal(f.state.planReads, 0);
  }
  const f = await fixture(); f.state.onPolicy = () => {f.authority.stillAllowed = async () => true;};
  assert.deepEqual(await f.owner.execute(request(), f.authority), forbidden); assert.equal(f.state.planReads, 0);
});

test("original method receivers, request copies and metadata replies survive later policy changes", async () => {
  const f = await fixture(), raw = request();
  f.state.onPolicy = () => {Object.assign(f.dependencies.plans, {readAssetCompositionPlanRecord: async () => assert.fail("No replacement reader.")});
    (raw.input as {change: unknown}).change = {kind: "create", name: "Injected replacement"};
    if (f.state.lastPlan) Object.assign(f.state.lastPlan, {name: "PRIVATE MUTATION AFTER READ"});};
  const result = await f.owner.execute(raw, f.authority); assert.ok(result.ok); assert.equal(result.prepared.request.input.change.kind, "validate");
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE MUTATION/); assert.equal(f.state.writes, 0);
});

test("active input/adapter values and cross-workspace records never run traps or disclose private details", async () => {
  const f = await fixture(); let traps = 0;
  const proxy = new Proxy(request(), {getPrototypeOf() {traps++; throw new Error("PRIVATE");}});
  assert.deepEqual(await f.owner.execute(proxy, f.authority), {ok: false, code: "headless.invalid-request"}); assert.equal(traps, 0); assert.equal(f.state.planReads, 0);
  f.state.overridePlan = true; f.state.planReply = new Proxy(f.saved, {ownKeys() {traps++; return [];}});
  assert.deepEqual(await f.owner.execute(request(), f.authority), unavailable); assert.equal(traps, 0);
  f.state.planReply = {...f.saved, targetWorkspaceId: createWorkspaceId("foreign")}; assert.deepEqual(await f.owner.execute(request(), f.authority), unavailable);
  f.state.overridePlan = false; f.state.overrideProjection = true;
  f.state.projectionReply = {...f.projected[0]!, targetWorkspaceId: createWorkspaceId("foreign")}; assert.deepEqual(await f.owner.execute(request(), f.authority), unavailable);
  const g = await fixture(); Object.defineProperty(g.dependencies.plans, "readAssetCompositionPlanRecord", {get() {traps++; throw new Error("PRIVATE");}});
  assert.deepEqual(await g.owner.execute(request(), g.authority), unavailable); assert.equal(traps, 0);
});

test("mid-read changes are stale and missing validation inputs are bound without pretending to be ready", async () => {
  const f = await fixture(); f.state.onPlanRead = async () => {if (f.state.planReads === 1) await f.nativePlans.updateAssetCompositionPlanRecord({...f.saved, name: "Changed during read"});};
  assert.deepEqual(await f.owner.execute(request(), f.authority), stale);
  const g = await fixture(); g.state.onProjectionRead = async () => {if (g.state.projectionReads === 1) await g.nativeProjections.updateEffectiveAssetProjectionRecord({...g.projected[0]!, status: "stale"});};
  assert.deepEqual(await g.owner.execute(request(), g.authority), stale);
  const missing = await fixture(); missing.state.overrideProjection = true;
  const result = await missing.owner.execute(request(), missing.authority); assert.ok(result.ok);
  assert.ok(result.prepared.projections.every(value => value.status === "missing")); assert.equal(result.prepared.executionReadiness, "not-checked");
});
