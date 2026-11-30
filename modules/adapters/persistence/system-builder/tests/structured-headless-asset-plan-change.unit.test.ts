import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../shared";
import {createLocalAssetCompositionPlanRepositoryAdapter} from "../../asset-composition";
import {CreateAssetCompositionPlanUseCase} from "../../../../application/use-cases/asset-composition";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION, type HeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createStructuredHeadlessAssetPlanChangeStore, inspectStructuredHeadlessAssetPlanChange,
  type AssetPlanChangeEffect, type OwnedAssetPlanChanges} from "../createStructuredHeadlessAssetPlanChangeStore";
import {HEADLESS_RECEIPT_TTL_MS, HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE} from "../createStructuredHeadlessOperationStore";
const scope = {organizationId: createOrganizationId("plan-store-org"), workspaceId: createWorkspaceId("plan-store-workspace"),
  principalId: "principal.plan", registeredClientId: "41a96fc3-d2b8-4414-bd29-00059badc72d"};
const host = "a19268c1-5938-4fb0-a61f-9c38c9824d64" as HeadlessHostIncarnationId, nonce = "2bf65111-160a-4ab6-93f2-d7f4c8c83277";
const effect: AssetPlanChangeEffect = {target: {hostIncarnationId: host, scope, fingerprint: "a".repeat(64)}, step: 1, approvalRevision: 2,
  request: {version: HEADLESS_CONTRACT_VERSION, operation: "assets.change-plan", input: {hostIncarnationId: host, workspaceId: scope.workspaceId, idempotencyKey: nonce,
    sourceFingerprint: `sha256:${"b".repeat(64)}`, change: {kind: "create", name: "Report"}}}};
const planId = `plan.headless-${nonce}` as never, rootDir = "synthetic-store-root";
function fixture(documents = createInMemoryStructuredDocumentStore()) {
  const state = {current: true, allowed: true, valid: true, fence: true, now: 1, validations: 0, mutations: 0,
    afterMutate: () => {}, afterFence: () => {}};
  const partition = documents.forOrganization(scope.organizationId);
  const changes: OwnedAssetPlanChanges = {
    async validate(owner) {assert.equal(owner.organizationId, undefined); state.validations++; return state.valid;},
    async mutate(owner) {
      assert.equal(owner.organizationId, undefined); state.mutations++;
      const repository = createLocalAssetCompositionPlanRepositoryAdapter({documents: owner.forOrganization(scope.organizationId), rootDir});
      const result = await new CreateAssetCompositionPlanUseCase({repository, workspaceAccess: {async authorize() {}},
        generatePlanId: () => planId, now: () => "2026-11-30T00:00:00.000Z"}).execute({targetWorkspaceId: scope.workspaceId, name: "Private plan"});
      if (result.status !== "success") throw new Error("Original create failed");
      state.afterMutate();
      return {workspaceId: scope.workspaceId, planId, updatedAt: result.value.updatedAt, planStatus: result.value.status, executionReadiness: "not-checked"};
    },
  };
  const policy = {async authorize() {return state.allowed;}, async fence() {state.afterFence(); return state.fence;}, isCurrent: () => state.current};
  const open = (input = effect) => createStructuredHeadlessAssetPlanChangeStore(documents, input, changes, policy, () => state.now);
  const read = () => createLocalAssetCompositionPlanRepositoryAdapter({documents: partition, rootDir}).readAssetCompositionPlanRecord(scope.workspaceId, planId);
  return {state, changes, documents, partition, policy, open, read};
}
test("concurrent exact retries produce one original mutation and one durable causal replay", async () => {
  const f = fixture(), results = await Promise.all([f.open().run(), f.open().run()]);
  assert.deepEqual(results.map(result => result.kind).sort(), ["committed", "replayed"]);
  assert.equal(f.state.mutations, 1); assert.equal(f.state.validations, 1); assert.ok(await f.read());
  assert.equal((await f.partition.listDocuments("headless/asset-composition/plan-receipts")).length, 1);
  const counts = await f.partition.listDocuments<{value: number}>("headless/system-builder/counts"); assert.equal(counts[0]?.value.value, 1);
});
test("authority or fresh-source denial produces no business record, receipt or count", async () => {
  for (const field of ["current", "allowed", "valid", "fence"] as const) {
    const f = fixture(); f.state[field] = false;
    assert.notEqual((await f.open().run()).kind, "committed", field); assert.equal(await f.read(), undefined);
    assert.equal((await f.partition.listDocuments("headless/system-builder/counts")).length, 0);
  }
});
test("withdrawal after the original write rolls back business data and both receipt records", async () => {
  for (const field of ["current", "allowed", "fence"] as const) {
    const f = fixture(); f.state.afterMutate = () => {f.state[field] = false;};
    assert.equal((await f.open().run()).kind, "unconfirmed"); assert.equal(await f.read(), undefined);
    assert.equal((await f.partition.listDocuments("headless/asset-composition/plan-receipts")).length, 0);
    assert.equal((await f.partition.listDocuments("headless/system-builder/counts")).length, 0);
  }
});
test("receipt/count persistence failure rolls back an already performed original plan command", async () => {
  for (const failNamespace of ["headless/asset-composition/plan-receipts", "headless/system-builder/counts"]) {
    const base = createInMemoryStructuredDocumentStore();
    function wrap(store: StructuredDocumentStore): StructuredDocumentStore {return {...store,
      forOrganization: id => wrap(store.forOrganization(id)),
      async writeDocument<T>(namespace: string, key: string, value: T, options?: Parameters<StructuredDocumentStore["writeDocument"]>[3]) {
        if (namespace === failNamespace) throw new Error("Synthetic store failure"); return store.writeDocument(namespace, key, value, options);
      }, runInTransaction: work => store.runInTransaction(owner => work(wrap(owner)))};}
    const root: StructuredDocumentStore = {...wrap(base), runInOwnedTransaction: (work, beforeCommit) => base.runInOwnedTransaction!(owner => work(wrap(owner)), beforeCommit)};
    const f = fixture(root); assert.equal((await f.open().run()).kind, "unconfirmed"); assert.equal(await f.read(), undefined);
    assert.equal((await base.forOrganization(scope.organizationId).listDocuments("headless/asset-composition/plan-receipts")).length, 0);
  }
});
test("the original System Builder quota is shared, not bypassed by the asset namespace", async () => {
  const f = fixture(), countKey = createHash("sha256").update(JSON.stringify([scope.organizationId, scope.workspaceId, scope.principalId, scope.registeredClientId])).digest("hex");
  await f.partition.writeDocument("headless/system-builder/counts", countKey, {value: HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE});
  assert.equal((await f.open().run()).kind, "capacity"); assert.equal(f.state.mutations, 0); assert.equal(await f.read(), undefined);
});
test("expired and malformed receipts are never replaced or interpreted as successful writes", async () => {
  const f = fixture(); assert.equal((await f.open().run()).kind, "committed");
  f.state.now += HEADLESS_RECEIPT_TTL_MS; assert.equal((await f.open().run()).kind, "key-expired"); assert.equal(f.state.mutations, 1);
  const [row] = await f.partition.listDocuments<Record<string, unknown>>("headless/asset-composition/plan-receipts");
  await f.partition.writeDocument(row.namespace, row.key, {...row.value, privatePayload: "No disclosure"});
  assert.deepEqual(await f.open().run(), {kind: "unconfirmed"}); assert.equal(f.state.mutations, 1);
});
test("a later each-change revision can verify its predecessor; wrong scope or future revision cannot", async () => {
  const f = fixture(); assert.equal((await f.open().run()).kind, "committed");
  assert.equal((await inspectStructuredHeadlessAssetPlanChange(f.partition, {...effect, approvalRevision: 3}, 2)).kind, "committed");
  await assert.rejects(inspectStructuredHeadlessAssetPlanChange(f.partition, {...effect, approvalRevision: 1}, 2));
  await assert.rejects(inspectStructuredHeadlessAssetPlanChange(f.documents.forOrganization(createOrganizationId("other-org")), effect, 2));
});
test("passive effect capture rejects a Proxy without invoking its traps", () => {
  const f = fixture(); let traps = 0;
  const active = new Proxy(effect, {ownKeys() {traps++; throw new Error("No traps");}});
  assert.throws(() => f.open(active)); assert.equal(traps, 0);
});
