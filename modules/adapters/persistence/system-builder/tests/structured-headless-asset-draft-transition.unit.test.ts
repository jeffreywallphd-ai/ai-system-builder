import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../shared";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION, readHeadlessAssetDraftTransitionRequest, type HeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createStructuredHeadlessAssetDraftTransitionStore, inspectStructuredHeadlessAssetDraftTransition,
  type AssetDraftTransitionEffect, type OwnedAssetDraftTransitions} from "../createStructuredHeadlessAssetDraftTransitionStore";
import {HEADLESS_RECEIPT_TTL_MS, HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE} from "../createStructuredHeadlessOperationStore";
import {normalizeAssetSourceSnapshotId, normalizeSha256Digest} from "../../../../contracts/asset-implementation";
const scope = {organizationId: createOrganizationId("draft-store-org"), workspaceId: createWorkspaceId("draft-store-workspace"),
  principalId: "principal.draft", registeredClientId: "41a96fc3-d2b8-4414-bd29-00059badc72d"};
const host = "a19268c1-5938-4fb0-a61f-9c38c9824d64" as HeadlessHostIncarnationId, nonce = "2bf65111-160a-4ab6-93f2-d7f4c8c83277";
const definitionRef = {kind: "asset-definition-version" as const, id: "asset.report" as never, version: "1.0.0"};
const rawEffect: AssetDraftTransitionEffect = {target: {hostIncarnationId: host, scope, fingerprint: "a".repeat(64)}, step: 1, approvalRevision: 2,
  request: {version: HEADLESS_CONTRACT_VERSION, operation: "assets.transition-draft", input: {hostIncarnationId: host, workspaceId: scope.workspaceId, idempotencyKey: nonce,
    sourceFingerprint: "sha256:" + "b".repeat(64), change: {kind: "review-studio", draftId: "studio.existing", expectedRevision: 1}}}};

const parsed = readHeadlessAssetDraftTransitionRequest(rawEffect.request, host); assert.ok(parsed.ok);
const effect: AssetDraftTransitionEffect = {...rawEffect, request: parsed.request};
const draftId = "studio.existing" as never, receipts = "headless/asset-authoring/transition-receipts";
function fixture(documents = createInMemoryStructuredDocumentStore()) {
  const state = {current: true, allowed: true, valid: true, fence: true, now: 1, validations: 0, mutations: 0, afterMutate: () => {}, reference: {}};
  const partition = documents.forOrganization(scope.organizationId);
  const changes: OwnedAssetDraftTransitions = {
    async validate(owner) {assert.equal(owner.organizationId, undefined); state.validations++; return state.valid;},
    async mutate(owner) {
      state.mutations++;
      await owner.forOrganization(scope.organizationId).writeDocument("synthetic/drafts", draftId, {revision: 1});
      state.afterMutate();
      return {workspaceId: scope.workspaceId, kind: "studio", draftId, definitionRef, revision: 2, updatedAt: "2026-11-30T00:00:00.000Z",
        draftStatus: "reviewed", sourceSnapshotId: normalizeAssetSourceSnapshotId("source-snapshot.reviewed"), reviewDigest: normalizeSha256Digest("sha256:" + "c".repeat(64)), executionReadiness: "not-checked", ...state.reference};
    },
  };
  const policy = {async authorize() {return state.allowed;}, async fence() {return state.fence;}, isCurrent: () => state.current};
  const open = (input = effect) => createStructuredHeadlessAssetDraftTransitionStore(documents, input, changes, policy, () => state.now);
  const read = () => partition.readDocument("synthetic/drafts", draftId);
  return {state, changes, documents, partition, policy, open, read};
}
test("private concurrent retries commit one metadata mutation, causal receipt and shared quota charge", async () => {
  const f = fixture(), outcomes = await Promise.all([f.open().run(), f.open().run()]);
  assert.deepEqual(outcomes.map(x => x.kind).sort(), ["committed", "replayed"]);
  assert.equal(f.state.mutations, 1); assert.equal(f.state.validations, 1); assert.ok(await f.read());
  assert.equal((await f.partition.listDocuments(receipts)).length, 1);
  assert.equal((await f.partition.listDocuments<{value: number}>("headless/system-builder/counts"))[0]?.value.value, 1);
});
test("authority/source denial never writes metadata or a receipt", async () => {
  for (const field of ["current", "allowed", "valid", "fence"] as const) {
    const f = fixture(); f.state[field] = false;
    assert.notEqual((await f.open().run()).kind, "committed", field); assert.equal(await f.read(), undefined);
    assert.equal((await f.partition.listDocuments(receipts)).length, 0);
  }
});
test("post-mutation currentness, policy or approval withdrawal rolls back all owned metadata", async () => {
  for (const field of ["current", "allowed", "fence"] as const) {
    const f = fixture(); f.state.afterMutate = () => {f.state[field] = false;};
    assert.deepEqual(await f.open().run(), {kind: "unconfirmed"}); assert.equal(await f.read(), undefined);
    assert.equal((await f.partition.listDocuments(receipts)).length, 0);
    assert.equal((await f.partition.listDocuments("headless/system-builder/counts")).length, 0);
  }
});
test("either receipt or shared count failure rolls back original owned metadata", async () => {
  for (const failNamespace of [receipts, "headless/system-builder/counts"]) {
    const base = createInMemoryStructuredDocumentStore();
    function wrap(store: StructuredDocumentStore): StructuredDocumentStore {return {...store,
      forOrganization: id => wrap(store.forOrganization(id)),
      async writeDocument<T>(namespace: string, key: string, value: T, options?: Parameters<StructuredDocumentStore["writeDocument"]>[3]) {
        if (namespace === failNamespace) throw new Error("Synthetic persistence failure"); return store.writeDocument(namespace, key, value, options);
      }, runInTransaction: work => store.runInTransaction(owner => work(wrap(owner)))};}
    const root: StructuredDocumentStore = {...wrap(base), runInOwnedTransaction: (work, beforeCommit) => base.runInOwnedTransaction!(owner => work(wrap(owner)), beforeCommit)};
    const f = fixture(root); assert.deepEqual(await f.open().run(), {kind: "unconfirmed"}); assert.equal(await f.read(), undefined);
    assert.equal((await base.forOrganization(scope.organizationId).listDocuments(receipts)).length, 0);
  }
});
test("draft receipts share the existing System Builder quota and refuse corrupt count rows", async () => {
  for (const value of [HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE, -1, 0, "1"]) {
    const f = fixture(), key = createHash("sha256").update(JSON.stringify([scope.organizationId, scope.workspaceId, scope.principalId, scope.registeredClientId])).digest("hex");
    await f.partition.writeDocument("headless/system-builder/counts", key, {value});
    assert.equal((await f.open().run()).kind, value === HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE ? "capacity" : "unconfirmed");
    assert.equal(f.state.mutations, 0); assert.equal(await f.read(), undefined);
  }
});
test("expired/malformed/mismatched receipts do not authorize a replacement write", async () => {
  const f = fixture(); assert.equal((await f.open().run()).kind, "committed");
  f.state.now += HEADLESS_RECEIPT_TTL_MS; assert.equal((await f.open().run()).kind, "key-expired");
  const [row] = await f.partition.listDocuments<Record<string, unknown>>(receipts);
  await f.partition.writeDocument(row.namespace, row.key, {...row.value, privatePayload: "Private synthetic value"});
  assert.deepEqual(await f.open().run(), {kind: "unconfirmed"}); assert.equal(f.state.mutations, 1);
});
test("saved references must match exact target, scope, revision, definition and finite non-authority schema", async () => {
  for (const reference of [{draftId: "studio.other"}, {workspaceId: createWorkspaceId("other-workspace")}, {revision: 3},
    {definitionRef: {...definitionRef, version: ""}}, {draftStatus: "published"}, {publication: "published"},
    {updatedAt: "2026-02-31T00:00:00.000Z"}, {customizationId: undefined}, {privateSource: "Private"}]) {
    const f = fixture(); f.state.reference = reference;
    assert.deepEqual(await f.open().run(), {kind: "unconfirmed"}, JSON.stringify(reference)); assert.equal(await f.read(), undefined);
  }
});
test("later approval revision can inspect causal predecessor, but future receipt and wrong tenant cannot", async () => {
  const f = fixture(); assert.equal((await f.open().run()).kind, "committed");
  assert.equal((await inspectStructuredHeadlessAssetDraftTransition(f.partition, {...effect, approvalRevision: 3}, 2)).kind, "committed");
  await assert.rejects(inspectStructuredHeadlessAssetDraftTransition(f.partition, {...effect, approvalRevision: 1}, 2));
  await assert.rejects(inspectStructuredHeadlessAssetDraftTransition(f.documents.forOrganization(createOrganizationId("other-org")), effect, 2));
  const altered = {...effect, request: {...effect.request, input: {...effect.request.input,
    change: {...effect.request.input.change, expectedRevision: 2}}}};

  await assert.rejects(inspectStructuredHeadlessAssetDraftTransition(f.partition, altered as AssetDraftTransitionEffect, 2));
});
test("passive capture rejects active effects and captures callbacks before later changes", async () => {
  const f = fixture(); let traps = 0;
  assert.throws(() => f.open(new Proxy(effect, {ownKeys() {traps++; throw new Error("No traps");}}))); assert.equal(traps, 0);
  const prepared = f.open(); f.changes.mutate = async () => assert.fail("Replacement callback must not run");
  assert.equal((await prepared.run()).kind, "committed");
});

test("the Node effect boundary rejects a Proxy result before invoking its traps and rolls back metadata", async () => {
  const f = fixture(), original = f.changes.mutate; let traps = 0;
  f.changes.mutate = async (...args) => {
    const reference = await original(...args); assert.ok(reference);
    return new Proxy(reference, {ownKeys() {traps++; return [];}});
  };
  assert.deepEqual(await f.open().run(), {kind: "unconfirmed"}); assert.equal(traps, 0); assert.equal(await f.read(), undefined);
});
