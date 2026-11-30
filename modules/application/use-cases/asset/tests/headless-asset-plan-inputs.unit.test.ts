import assert from "node:assert/strict";
import test from "node:test";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createLocalAssetCompositionPlanRepositoryAdapter} from "../../../../adapters/persistence/asset-composition";
import {createLocalEffectiveAssetProjectionRepositoryAdapter} from "../../../../adapters/persistence/effective-asset-projections";
import {CreateAssetCompositionPlanUseCase, AddProjectionToCompositionPlanUseCase, ListAssetCompositionPlansUseCase,
  ReadAssetCompositionPlanUseCase} from "../../asset-composition";
import {PrepareHeadlessAssetPlanChangeUseCase} from "../headless-asset-plan-change.use-case";
import {ReadHeadlessAssetPlanInputsUseCase} from "../headless-asset-plan-inputs.use-case";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeEffectiveAssetProjectionRecord} from "../../../../contracts/effective-asset-projections";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessHostIncarnationId} from "../../../../contracts/headless";
import type {HeadlessAssetPlanInputSelection} from "../../../../contracts/headless";

const organizationId = createOrganizationId("inputs-org"), workspaceId = createWorkspaceId("inputs-workspace"), at = "2026-11-30T00:00:00.000Z";
const hostIncarnationId = "a19268c1-5938-4fb0-a61f-9c38c9824d64" as HeadlessHostIncarnationId;
const nonce = "2bf65111-160a-4ab6-93f2-d7f4c8c83277";
const query = (selection: HeadlessAssetPlanInputSelection = {kind: "plans"}) => ({version, operation: "assets.plan-inputs", input: {hostIncarnationId, workspaceId, selection}});
const prepare = () => ({version, operation: "assets.prepare-plan-change", input: {hostIncarnationId, workspaceId, idempotencyKey: nonce, change: {kind: "create", name: "Data report"}}});
async function fixture() {
  const native = createInMemoryStructuredDocumentStore().forOrganization(organizationId), rootDir = "synthetic-plan-inputs-root";
  const plans = createLocalAssetCompositionPlanRepositoryAdapter({documents: native, rootDir}),
    projections = createLocalEffectiveAssetProjectionRepositoryAdapter({documents: native, rootDir});
  const access = {async authorize() {}};
  for (let index = 1; index <= 3; index++) {
    const ref = {kind: "asset-definition-version" as const, id: `example.asset${index}` as never, version: "1.0.0", label: "PRIVATE REFERENCE LABEL"};
    await projections.saveEffectiveAssetProjectionRecord(normalizeEffectiveAssetProjectionRecord({projectionId: `projection.${index}` as never,
      targetWorkspaceId: workspaceId, source: {sourceKind: "workspace-authored", targetWorkspaceId: workspaceId, effectiveAssetReference: ref, sourceLabel: "PRIVATE SOURCE"},
      target: {targetWorkspaceId: workspaceId, effectiveAssetReference: ref, intendedPolicy: "safe-fields-only", targetLabel: "PRIVATE TARGET"}, effectiveAssetReference: ref,
      sourceKind: "workspace-authored", status: "ready", policy: "safe-fields-only", projectedFields: {}, diagnostics: [], blockers: [],
      provenance: {kind: "projected-from-authored-asset-revision", targetWorkspaceId: workspaceId, operationAt: at}, createdAt: at, updatedAt: at}));
  }
  for (let index = 1; index <= 2; index++) {
    const created = await new CreateAssetCompositionPlanUseCase({repository: plans, workspaceAccess: access,
      generatePlanId: () => `plan.${index}`, now: () => at}).execute({targetWorkspaceId: workspaceId, name: "PRIVATE PLAN", description: "PRIVATE DESCRIPTION"});
    assert.equal(created.status, "success");
  }
  await new AddProjectionToCompositionPlanUseCase({repository: plans, projectionRepository: projections, workspaceAccess: access,
    generateNodeId: () => "node.1", now: () => at}).execute({targetWorkspaceId: workspaceId, planId: "plan.1" as never, projectionId: "projection.1" as never});
  const state = {live: true, allowed: true, write: true, reads: 0, writes: 0, scopes: [] as string[], onPolicy: () => {}, afterRead: false,
    last: undefined as unknown, onRead: (_value: unknown) => {}};
  const noWrite = async (): Promise<never> => {state.writes++; assert.fail("Plan input readers cannot write.");};
  function readonly(store: StructuredDocumentStore): StructuredDocumentStore {return {organizationId: store.organizationId,
    forOrganization: id => readonly(store.forOrganization(id)), listDocuments: store.listDocuments.bind(store), listNamespaces: store.listNamespaces.bind(store),
    readDocument: store.readDocument.bind(store), writeDocument: noWrite, deleteDocument: noWrite,
    runInTransaction: work => store.runInTransaction(owner => work(readonly(owner)))};}
  const documents = readonly(native), readPlans = createLocalAssetCompositionPlanRepositoryAdapter({documents, rootDir}),
    readProjections = createLocalEffectiveAssetProjectionRepositoryAdapter({documents, rootDir});
  const workspaceAccess = {async authorize(_id: unknown, _op: unknown, scope: string) {
    assert.equal(_id, workspaceId); state.scopes.push(scope); if (!state.allowed || scope === "asset:write" && !state.write) throw new Error("PRIVATE policy refusal");
  }};
  const listUseCase = new ListAssetCompositionPlansUseCase({repository: readPlans, workspaceAccess});
  const readUseCase = new ReadAssetCompositionPlanUseCase({repository: readPlans, workspaceAccess});
  const listPlans = {async execute(...args: Parameters<typeof listUseCase.execute>) {
    assert.equal(this, listPlans); state.reads++; const result = await listUseCase.execute(...args); state.last = result; state.onRead(result); state.afterRead = true; return result;
  }};
  const readPlan = {async execute(...args: Parameters<typeof readUseCase.execute>) {
    state.reads++; const result = await readUseCase.execute(...args); state.last = result; state.onRead(result); state.afterRead = true; return result;
  }};
  const projectionReader = {async listEffectiveAssetProjectionRecords(...args: Parameters<typeof readProjections.listEffectiveAssetProjectionRecords>) {
    state.reads++; const result = await readProjections.listEffectiveAssetProjectionRecords(...args); state.last = result; state.onRead(result); state.afterRead = true; return result;
  }};
  const prepareChange = new PrepareHeadlessAssetPlanChangeUseCase({organizationId, workspaceAccess, plans: readPlans, projections: readProjections});
  const dependencies = {organizationId, workspaceAccess, listPlans, readPlan, projections: projectionReader, prepareChange};
  const authority = {hostIncarnationId, clientId: "41a96fc3-d2b8-4414-bd29-00059badc72d", context: {organizationId, workspaceId, principalId: "principal.inputs"},
    isCurrent: () => state.live, async stillAllowed() {state.onPolicy(); return state.allowed;}};
  return {state, dependencies, authority, owner: new ReadHeadlessAssetPlanInputsUseCase(dependencies)};
}
test("original metadata queries expose useful references and structure without private content or writes", async () => {
  const f = await fixture();
  for (const selection of [{kind: "plans"}, {kind: "projections"}, {kind: "plan", planId: "plan.1"}] as HeadlessAssetPlanInputSelection[]) {
    const result = await f.owner.execute(query(selection), f.authority); assert.ok(result.ok, JSON.stringify(result));
    assert.equal(result.operation, "assets.plan-inputs"); assert.equal(result.value.effects, "none"); assert.equal(result.value.executionReadiness, "not-checked");
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE|description|projectedFields|provenance|configuration|sourceLabel|targetLabel/);
    if ("kind" in result.value && result.value.kind === "plan") assert.equal(result.value.plan.nodes[0]?.projectionId, "projection.1");
  }
  assert.equal(f.state.writes, 0);
});
test("pagination binds host, actor, client, workspace, query kind and limit before using original cursor", async () => {
  const f = await fixture(), first = await f.owner.execute(query({kind: "plans", limit: 1}), f.authority); assert.ok(first.ok && "kind" in first.value && first.value.kind === "plans");
  assert.equal(first.value.plans.length, 1); assert.ok(first.value.nextCursor);
  const nextCursor = first.value.nextCursor, next = await f.owner.execute(query({kind: "plans", limit: 1, cursor: nextCursor}), f.authority);
  assert.ok(next.ok && "kind" in next.value && next.value.kind === "plans"); assert.notEqual(next.value.plans[0].planId, first.value.plans[0].planId);
  for (const selection of [{kind: "plans", limit: 2, cursor: nextCursor}, {kind: "projections", limit: 1, cursor: nextCursor}] as HeadlessAssetPlanInputSelection[]) {
    const reads = f.state.reads; assert.equal((await f.owner.execute(query(selection), f.authority)).ok, false); assert.equal(f.state.reads, reads);
  }
  const reads = f.state.reads; f.authority.clientId = "51a96fc3-d2b8-4414-bd29-00059badc72d";
  assert.equal((await f.owner.execute(query({kind: "plans", limit: 1, cursor: nextCursor}), f.authority)).ok, false); assert.equal(f.state.reads, reads);
});
test("preparation returns exact proposal data and a source tag with no approval or saved effect", async () => {
  const f = await fixture(), result = await f.owner.execute(prepare(), f.authority); assert.ok(result.ok && result.operation === "assets.prepare-plan-change", JSON.stringify(result));
  assert.equal(result.value.proposal.operation, "assets.change-plan"); assert.equal(result.value.proposal.change.kind, "create");
  assert.match(result.value.proposal.sourceFingerprint, /^sha256:[a-f0-9]{64}$/); assert.equal(result.value.approval, "required");
  assert.equal(result.value.effects, "none"); assert.ok(f.state.scopes.includes("asset:write")); assert.equal(f.state.writes, 0);
  f.state.write = false; assert.deepEqual(await f.owner.execute(prepare(), f.authority), {ok: false, code: "headless.forbidden"});
  assert.ok((await f.owner.execute(query(), f.authority)).ok);
});
test("foreign records, changed identity and withdrawn authority never return metadata", async () => {
  for (const mode of ["record", "identity", "policy", "current"] as const) {
    const f = await fixture();
    f.state.onRead = value => {
      if (mode === "record") (value as {value: {records: {targetWorkspaceId: string}[]}}).value.records[0].targetWorkspaceId = "foreign-workspace";
      if (mode === "identity") f.authority.context.principalId = "other-principal";
      if (mode === "policy") f.state.allowed = false;
      if (mode === "current") f.state.live = false;
    };
    assert.equal((await f.owner.execute(query(), f.authority)).ok, false, mode); assert.equal(f.state.writes, 0);
  }
});
test("original methods are captured before policy awaits and replies are detached before later policy mutation", async () => {
  const f = await fixture(); let replacements = 0;
  f.state.onPolicy = () => {
    f.dependencies.listPlans.execute = async () => {replacements++; throw new Error("Replacement must not run");};
    if (f.state.afterRead) (f.state.last as {value: {records: {status: string}[]}}).value.records[0].status = "archived";
  };
  const result = await f.owner.execute(query(), f.authority); assert.ok(result.ok && "kind" in result.value && result.value.kind === "plans");
  assert.equal(result.value.plans[0].planStatus, "draft"); assert.equal(replacements, 0); assert.equal(f.state.writes, 0);
});
test("active inputs and accessors are refused without evaluation or effects", async () => {
  const f = await fixture(); let traps = 0;
  const proxy = new Proxy(query(), {ownKeys() {traps++; throw new Error("Proxy must not execute");}});
  assert.equal((await f.owner.execute(proxy, f.authority)).ok, false);
  const accessor = {...query(), input: Object.defineProperty({}, "workspaceId", {enumerable: true, get() {traps++; throw new Error("Getter must not execute");}})};
  assert.equal((await f.owner.execute(accessor, f.authority)).ok, false); assert.equal(traps, 0); assert.equal(f.state.reads, 0); assert.equal(f.state.writes, 0);
});
